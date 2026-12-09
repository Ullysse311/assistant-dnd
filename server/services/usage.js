// Mesures d'usage anonymes (3.2, lot 8, AD9) : quels écrans servent le plus, temps de chargement réels des membres,
// erreurs par version. Agrégées par jour sur le serveur (table usage_days, migration 027) ; jamais de contenu, jamais
// d'identifiant de compte, d'entrée ou de campagne, jamais de service extérieur.
//  - Le navigateur (web/src/core/mesures.js) envoie un lot de temps en temps : { v: version, screens: { <vue>: nombre },
//    loads: [{ k: 'boot' | 'view', ms }] }. Une vue est un identifiant d'écran (« wiki », « settings »…), vérifié par sa
//    forme ; le compte qui envoie n'est pas gardé (il sert seulement à refuser un membre qui a dit non).
//  - Erreurs par version : chaque erreur notée au journal des erreurs (services/errorlog.js) compte aussi ici, par source
//    (navigateur ou serveur) et par version.
//  - Coupées par l'administrateur (auth_policy « usage.metrics » = « off ») : rien n'est plus noté, l'appli n'envoie
//    plus rien ; chaque membre peut refuser (users.prefs.usageOptOut = true, Réglages → Confidentialité) : son
//    navigateur n'envoie rien et le serveur ignore ce qui viendrait de lui.
import { lirePolitique, ecrirePolitique } from '../lib/politique.js';
import { parseJson } from '../db/index.js';
import { logAdmin } from '../lib/audit.js';
import { AppError } from '../lib/errors.js';

export const CLE_USAGE = 'usage.metrics';
/** Tranches des temps de chargement (millisecondes ; la dernière est ouverte). */
export const TRANCHES_MS = [250, 500, 1000, 2000, 4000, 8000];
export const VUE_RE = /^[a-z][a-z0-9-]{0,39}$/;
const VERSION_RE = /^[0-9A-Za-z.+\- ·]{1,40}$/;
export const MAX_ECRANS_LOT = 40;
export const MAX_CHARGEMENTS_LOT = 50;
export const MAX_ECRANS_JOUR = 300;
export const JOURS_GARDES = 400;

const horloge = (ctx) => (typeof ctx?.horloge === 'function' ? Number(ctx.horloge()) : Date.now());
const jourDe = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Mesures d'usage permises sur ce serveur ? (vrai par défaut) @param {any} ctx */
export const usageOn = (ctx) => lirePolitique(ctx, CLE_USAGE) !== 'off';

/** Le membre a-t-il refusé les mesures d'usage ? @param {any} prefs */
export const refuse = (prefs) => (typeof prefs === 'string' ? parseJson(prefs) : prefs || {})?.usageOptOut === true;

/** Tranche d'une durée. @param {number} ms */
export function tranche(ms) { let i = 0; while (i < TRANCHES_MS.length && ms > TRANCHES_MS[i]) i++; return i; }

/**
 * Lot du navigateur nettoyé (logique pure) : écrans à la forme d'un identifiant de vue, nombres bornés, chargements
 * bornés ; tout le reste est ignoré (jamais d'erreur : le navigateur n'a rien à corriger).
 * @param {any} body
 * @returns {{ version: string, screens: [string, number][], loads: { k: string, ms: number }[] }}
 */
export function nettoyerLot(body) {
  const b = body && typeof body === 'object' ? body : {};
  const version = typeof b.v === 'string' && VERSION_RE.test(b.v.trim()) ? b.v.trim() : '';
  const screens = [];
  if (b.screens && typeof b.screens === 'object' && !Array.isArray(b.screens)) {
    for (const [k, n] of Object.entries(b.screens)) {
      if (screens.length >= MAX_ECRANS_LOT) break;
      const c = Math.floor(Number(n));
      if (VUE_RE.test(k) && c >= 1) screens.push([k, Math.min(c, 500)]);
    }
  }
  const loads = [];
  if (Array.isArray(b.loads)) {
    for (const l of b.loads.slice(0, MAX_CHARGEMENTS_LOT)) {
      const ms = Math.round(Number(l?.ms));
      if ((l?.k === 'boot' || l?.k === 'view') && Number.isFinite(ms) && ms >= 0 && ms <= 120_000) loads.push({ k: l.k, ms });
    }
  }
  return { version, screens, loads };
}

/** Ajoute à une ligne du jour (n, somme, histogramme). @param {any} ctx */
function ajouterLigne(ctx, day, kind, key, version, n, sumMs = 0, trancheIdx = null) {
  const row = ctx.db.prepare('SELECT n, sum_ms, buckets FROM usage_days WHERE day = ? AND kind = ? AND key = ? AND version = ?').get(day, kind, key, version);
  let buckets = null;
  if (trancheIdx != null) {
    const b = parseJson(row?.buckets, null);
    const arr = Array.isArray(b) && b.length === TRANCHES_MS.length + 1 ? b.map((x) => Number(x) || 0) : new Array(TRANCHES_MS.length + 1).fill(0);
    arr[trancheIdx] += n;
    buckets = JSON.stringify(arr);
  }
  ctx.db.prepare(`INSERT INTO usage_days (day, kind, key, version, n, sum_ms, buckets) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(day, kind, key, version) DO UPDATE SET n = n + excluded.n, sum_ms = sum_ms + excluded.sum_ms, buckets = COALESCE(excluded.buckets, buckets)`)
    .run(day, kind, key, version, n, Math.round(sumMs), buckets);
}

/**
 * Lot d'un navigateur. user : compte connecté (seulement pour son refus ; jamais gardé). Rend { kept }.
 * @param {any} ctx @param {{ id: string, prefs?: any }} user @param {any} body
 */
export function noterLot(ctx, user, body) {
  if (!usageOn(ctx) || refuse(user?.prefs)) return { kept: false };
  const lot = nettoyerLot(body);
  if (!lot.screens.length && !lot.loads.length) return { kept: false };
  const day = jourDe(horloge(ctx));
  ctx.db.transaction(() => {
    const connus = new Set(ctx.db.prepare("SELECT DISTINCT key FROM usage_days WHERE day = ? AND kind = 'screen'").all(day).map((r) => r.key));
    for (const [k, n] of lot.screens) {
      if (!connus.has(k) && connus.size >= MAX_ECRANS_JOUR) continue;
      connus.add(k);
      ajouterLigne(ctx, day, 'screen', k, lot.version, n);
    }
    for (const l of lot.loads) ajouterLigne(ctx, day, 'load', l.k, lot.version, 1, l.ms, tranche(l.ms));
  })();
  return { kept: true };
}

/**
 * Une erreur notée au journal des erreurs compte aussi par version (source 'client' ou 'server'). Le refus du membre
 * (prefs) est respecté pour les erreurs du navigateur.
 * @param {any} ctx @param {string} source @param {string} version @param {string|null} [userId]
 */
export function noterErreur(ctx, source, version, userId = null) {
  try {
    if (!usageOn(ctx)) return;
    if (userId) { const u = ctx.db.prepare('SELECT prefs FROM users WHERE id = ?').get(userId); if (refuse(u?.prefs)) return; }
    const v = String(version || '').split(' · ')[0].slice(0, 40);
    ajouterLigne(ctx, jourDe(horloge(ctx)), 'error', source === 'server' ? 'server' : 'client', VERSION_RE.test(v) ? v : '', 1);
  } catch (e) { ctx.log?.warn?.('mesures d’usage', e?.message); /* la mesure ne gêne jamais le journal */ }
}

/** Percentile approché d'un histogramme de tranches (borne haute de la tranche). @param {number[]} b @param {number} q */
export function percentileTranches(b, q) {
  const n = (b || []).reduce((a, x) => a + (Number(x) || 0), 0);
  if (!n) return null;
  const rang = q * n; let cumul = 0;
  for (let i = 0; i < b.length; i++) { cumul += Number(b[i]) || 0; if (cumul >= rang) return i < TRANCHES_MS.length ? TRANCHES_MS[i] : TRANCHES_MS.at(-1) * 2; }
  return TRANCHES_MS.at(-1) * 2;
}

/**
 * Rapport pour l'administrateur : écrans les plus ouverts, chargements (médiane, p95, par jour), erreurs par version,
 * sur les `days` derniers jours (7 à 400).
 * @param {any} ctx @param {{ days?: any }} [o]
 */
export function rapportUsage(ctx, { days = 30 } = {}) {
  const n = Math.min(JOURS_GARDES, Math.max(7, Math.round(Number(days) || 30)));
  const since = jourDe(horloge(ctx) - (n - 1) * 86400e3);
  const screens = ctx.db.prepare("SELECT key, SUM(n) n FROM usage_days WHERE kind = 'screen' AND day >= ? GROUP BY key ORDER BY n DESC, key LIMIT 20").all(since);
  const loadRows = ctx.db.prepare("SELECT day, key, n, sum_ms, buckets FROM usage_days WHERE kind = 'load' AND day >= ? ORDER BY day").all(since);
  const parCle = {}; const parJour = new Map();
  for (const r of loadRows) {
    const b = parseJson(r.buckets, []);
    const acc = (parCle[r.key] ||= { n: 0, sum: 0, b: new Array(TRANCHES_MS.length + 1).fill(0) });
    acc.n += r.n; acc.sum += r.sum_ms; b.forEach((x, i) => { acc.b[i] += Number(x) || 0; });
    if (r.key === 'boot') {
      const j = parJour.get(r.day) || { day: r.day, n: 0, sum: 0, b: new Array(TRANCHES_MS.length + 1).fill(0) };
      j.n += r.n; j.sum += r.sum_ms; b.forEach((x, i) => { j.b[i] += Number(x) || 0; });
      parJour.set(r.day, j);
    }
  }
  const resume = (a) => (a ? { n: a.n, avg: a.n ? Math.round(a.sum / a.n) : null, p50: percentileTranches(a.b, 0.5), p95: percentileTranches(a.b, 0.95) } : { n: 0, avg: null, p50: null, p95: null });
  const errRows = ctx.db.prepare("SELECT version, key, SUM(n) n FROM usage_days WHERE kind = 'error' AND day >= ? GROUP BY version, key").all(since);
  const errs = new Map();
  for (const r of errRows) { const e = errs.get(r.version) || { version: r.version || '?', client: 0, server: 0 }; e[r.key === 'server' ? 'server' : 'client'] += r.n; errs.set(r.version, e); }
  return {
    enabled: usageOn(ctx), days: n, since,
    screens: screens.map((r) => ({ key: r.key, n: r.n })),
    loads: { boot: resume(parCle.boot), view: resume(parCle.view), byDay: [...parJour.values()].map((j) => ({ day: j.day, n: j.n, p50: percentileTranches(j.b, 0.5), p95: percentileTranches(j.b, 0.95) })) },
    errors: [...errs.values()].sort((a, b) => String(b.version).localeCompare(String(a.version), 'en', { numeric: true })).slice(0, 20),
  };
}

/**
 * Permet ou coupe les mesures d'usage (administrateur) ; confirmé, journalisé (« usage_policy ») s'il y a un changement.
 * @param {any} ctx @param {any} admin @param {{ enabled?: unknown, confirm?: unknown }} body
 */
export function changerUsage(ctx, admin, { enabled, confirm } = {}) {
  if (confirm !== true) throw new AppError(400, 'confirm_required', 'Confirmation requise.');
  if (typeof enabled !== 'boolean') throw new AppError(400, 'bad_request', 'Valeur invalide pour « valeur ».');
  const avant = usageOn(ctx);
  ecrirePolitique(ctx, CLE_USAGE, enabled ? 'on' : 'off', admin?.id);
  if (avant !== enabled) logAdmin(ctx, admin?.id || null, 'usage_policy', { detail: { enabled } });
  return { enabled };
}

/** Oublie les jours de plus de JOURS_GARDES jours. @param {any} ctx */
export function purgerUsage(ctx) {
  return ctx.db.prepare('DELETE FROM usage_days WHERE day < ?').run(jourDe(horloge(ctx) - JOURS_GARDES * 86400e3)).changes;
}
