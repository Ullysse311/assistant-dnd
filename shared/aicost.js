// Suivi de l'IA dans l'appli et de son coût (2.8, lot 7, A9). Logique pure, partagée par le serveur
// (services/aiusage.js, ai.js) et le client (Réglages → IA dans l'appli, Administration). Ni DOM ni Node.
//
// Le coût est une ESTIMATION : jetons lus dans la réponse de l'API × prix par million de jetons. Les prix par défaut
// ci-dessous sont relevés sur la grille publique d'Anthropic (novembre 2026) et réglables par l'administrateur ; ils ne
// sont jamais présentés comme officiels ni tenus à jour par le Grimoire (aucune requête réseau pour les prix).
/* global Intl */

/** Mois du relevé des prix par défaut (affiché avec la table des prix). */
export const PRICES_AS_OF = '2026-11';
/** Estimations par défaut, en dollars US par million de jetons : [entrée, sortie]. */
export const DEFAULT_PRICES = Object.freeze({
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-4-6': [3, 15],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-haiku-4-5': [1, 5],
});
/** Modèle inconnu : estimation d'après sa famille, plutôt haute (mieux vaut surestimer un coût que le sous-estimer). */
/** @type {[RegExp, number[]][]} */
const FAMILIES = [[/fable|mythos/i, [10, 50]], [/opus/i, [5, 25]], [/sonnet/i, [3, 15]], [/haiku/i, [1, 5]]];
export const FALLBACK_PRICE = Object.freeze([5, 25]);
/** Jetons écrits dans le cache de l'API (× 1,25 du prix d'entrée) et lus depuis le cache (× 0,1). */
export const CACHE_WRITE = 1.25;
export const CACHE_READ = 0.1;
/** Bornes des réglages : prix (dollars par million de jetons) et plafonds mensuels (requêtes, centièmes de dollar). */
export const PRICE_MAX = 1000;
export const CAP_LIMITS = Object.freeze({ calls: 100000, costCents: 10000000 });
/** Identifiant de modèle accepté dans la table des prix. */
export const MODEL_RE = /^[a-z0-9][a-z0-9._:@-]{1,79}$/i;
/** Mois gardés dans le journal de consommation. */
export const KEEP_MONTHS = 13;
/** Clé qui a payé : celle du membre, de la campagne, du serveur. Seules les deux dernières comptent dans les plafonds. */
export const KEY_SOURCES = ['user', 'campaign', 'server'];
export const SHARED_SOURCES = ['campaign', 'server'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const tok = (v) => Math.max(0, Math.min(1e9, Math.floor(num(v))));

/** Prix par défaut d'un modèle : { input, output, known } (known : identifiant de la table, sinon famille). */
export function defaultPrice(model) {
  const id = String(model || '');
  const exact = DEFAULT_PRICES[id];
  if (exact) return { input: exact[0], output: exact[1], known: true };
  const fam = FAMILIES.find(([re]) => re.test(id));
  const p = fam ? fam[1] : FALLBACK_PRICE;
  return { input: p[0], output: p[1], known: false };
}
/**
 * Prix retenu pour un modèle : celui de l'administrateur (custom : { [modèle]: { input, output } }), sinon le défaut.
 * Rend { input, output, custom } (dollars par million de jetons).
 */
export function priceFor(model, custom = {}) {
  const c = custom && Object.prototype.hasOwnProperty.call(custom, model) ? custom[model] : null;
  if (c && Number.isFinite(Number(c.input)) && Number.isFinite(Number(c.output))) return { input: Number(c.input), output: Number(c.output), custom: true };
  const d = defaultPrice(model);
  return { input: d.input, output: d.output, custom: false };
}

/** Jetons d'une réponse de l'API (usage de messages.create ou du message final d'un flux), bornés et entiers. */
export function tokensOf(usage) {
  const u = usage && typeof usage === 'object' ? usage : {};
  return { input: tok(u.input_tokens), output: tok(u.output_tokens), cacheWrite: tok(u.cache_creation_input_tokens), cacheRead: tok(u.cache_read_input_tokens) };
}
/** Coût estimé (dollars US) de jetons { input, output, cacheWrite, cacheRead } au prix { input, output }. */
export function costUsd(t, price) {
  if (!t || !price) return 0;
  const pin = num(price.input) / 1e6, pout = num(price.output) / 1e6;
  return num(t.input) * pin + num(t.cacheWrite) * pin * CACHE_WRITE + num(t.cacheRead) * pin * CACHE_READ + num(t.output) * pout;
}
/** Somme de lignes groupées par modèle ({ model, input, output, cacheWrite, cacheRead }) : coût estimé total. */
export function costOfRows(rows, custom = {}) {
  let usd = 0;
  for (const r of rows || []) usd += costUsd(r, priceFor(r.model, custom));
  return usd;
}
/** Dollars → centièmes de dollar (entier, arrondi). */
export const centsOf = (usd) => Math.round(num(usd) * 100);

/** Montant lisible : « 0,42 $ » / « $0.42 » ; « < 0,01 $ » pour un coût presque nul mais pas nul. */
export function usdText(usd, lang = 'fr') {
  const v = Math.max(0, num(usd));
  const en = lang === 'en';
  if (v > 0 && v < 0.005) return en ? '< $0.01' : '< 0,01 $';
  const s = new Intl.NumberFormat(en ? 'en-GB' : 'fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  return en ? `$${s}` : `${s} $`;
}
/** Centièmes de dollar → montant lisible. */
export const centsText = (cents, lang = 'fr') => usdText(num(cents) / 100, lang);
/**
 * Saisie d'un montant en dollars (« 5 », « 5,50 », « 5.5 », « $5 ») → centièmes de dollar ; '' ou null → null (sans
 * plafond) ; texte illisible ou hors bornes → NaN.
 */
export function parseUsd(text) {
  if (text === null || text === undefined) return null;
  const s = String(text).trim().replace(/[$\s  ]/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const cents = Math.round(Number(s) * 100);
  return cents <= CAP_LIMITS.costCents ? cents : NaN;
}
/** Nombre de jetons lisible : « 950 », « 12,3 k », « 1,2 M » (« 12.3k » en anglais). */
export function tokensText(n, lang = 'fr') {
  const v = Math.max(0, Math.floor(num(n)));
  const fmt = (x) => (lang === 'en' ? String(x) : String(x).replace('.', ','));
  if (v < 1000) return String(v);
  if (v < 1e6) return `${fmt(Math.round(v / 100) / 10)}${lang === 'en' ? 'k' : ' k'}`;
  return `${fmt(Math.round(v / 1e5) / 10)}${lang === 'en' ? 'M' : ' M'}`;
}

/** Mois (AAAA-MM) d'une date locale AAAA-MM-JJ. */
export const monthOf = (day) => String(day || '').slice(0, 7);
/** Les n derniers mois jusqu'à `month` compris, du plus récent au plus ancien (« 2026-12 », « 2026-11 », …). */
export function lastMonths(month, n = 6) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!m) return [];
  let y = Number(m[1]), mo = Number(m[2]);
  const out = [];
  for (let i = 0; i < Math.max(0, Math.min(60, n)); i++) {
    out.push(`${y}-${String(mo).padStart(2, '0')}`);
    mo -= 1; if (mo < 1) { mo = 12; y -= 1; }
  }
  return out;
}

/**
 * Plafonds mensuels d'une campagne sur la clé de la campagne ou du serveur. used : { calls, cents } du mois ; caps :
 * { adminCents, gmCalls, gmCents } (null : pas de plafond). Rend le premier plafond atteint
 * { kind: 'calls' | 'cost', by: 'gm' | 'admin', used, max } ou null. Le plus strict s'applique : le premier atteint.
 */
export function capReached(used, caps = {}) {
  const calls = num(used?.calls), cents = num(used?.cents);
  if (caps.gmCalls != null && calls >= caps.gmCalls) return { kind: 'calls', by: 'gm', used: calls, max: caps.gmCalls };
  if (caps.adminCents != null && cents >= caps.adminCents) return { kind: 'cost', by: 'admin', used: cents, max: caps.adminCents };
  if (caps.gmCents != null && cents >= caps.gmCents) return { kind: 'cost', by: 'gm', used: cents, max: caps.gmCents };
  return null;
}
/** Plafond effectif en coût (le plus bas des deux), ou null. */
export function costCapOf(caps = {}) {
  const l = [caps.adminCents, caps.gmCents].filter((x) => x != null).map(Number);
  return l.length ? Math.min(...l) : null;
}
