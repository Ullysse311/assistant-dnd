/* Registres personnels v2 (R7, chantier E) : logique pure (sans DOM ni réseau), testée par test/web/registres.test.js.
   - montants (« 2 pa 5 pc » ↔ pièces de cuivre), notes en demi-étoiles
   - synthèse en tête (nombre, somme, moyenne, « meilleur »), regroupement par champ (« par adresse »)
   - lien facultatif avec une réserve du personnage (R8) : POINT D'ACCROCHE documenté plus bas (stockAction)
   - suggestions (personnes, adresses déjà saisies), valeurs des liens vers la base commune
   Aucune règle de jeu : un registre est un carnet de jeu de rôle (règle d'or 3). */
import { normTitle, valueText, valueNum, isNumeric, matchOption } from './_espace-logic.js';

// ------------------------------------------------------------ montants
const UNIT_CP = { pp: 1000, gp: 100, po: 100, or: 100, ep: 50, pe: 50, sp: 10, pa: 10, cp: 1, pc: 1 };
/**
 * Montant saisi librement → pièces de cuivre (entier ≥ 0), ou null si illisible.
 * « 2 pa », « 1,5 po », « 3 gp 4 sp », « 12 » (pièces d'or par défaut), « 2po5pa ».
 */
export function parseMoney(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  if (!s) return null;
  const re = /(\d+(?:\.\d+)?)\s*(pp|gp|po|or|ep|pe|sp|pa|cp|pc)?/g;
  let cp = 0, any = false, m;
  while ((m = re.exec(s))) { any = true; cp += Number(m[1]) * UNIT_CP[m[2] || 'gp']; }
  const rest = s.replace(re, '').replace(/\b(et|and)\b/g, '').replace(/[\s,;+&]/g, '');
  if (!any || rest) return null;
  return Math.round(cp);
}
/** Pièces de cuivre → { gp, sp, cp } (sans pe ni pp). */
export function cpParts(cp) {
  let r = Math.max(0, Math.round(Number(cp) || 0));
  const gp = Math.floor(r / 100); r %= 100;
  return { gp, sp: Math.floor(r / 10), cp: r % 10 };
}
/** Pièces de cuivre → « 2 po 5 pa » / « 2 gp 5 sp ». */
export function moneyText(cp, lang = 'fr') {
  const p = cpParts(cp);
  const L = lang === 'en' ? { gp: 'gp', sp: 'sp', cp: 'cp' } : { gp: 'po', sp: 'pa', cp: 'pc' };
  const parts = ['gp', 'sp', 'cp'].filter((k) => p[k]).map((k) => `${p[k]} ${L[k]}`);
  return parts.length ? parts.join(' ') : `0 ${L.gp}`;
}

// ------------------------------------------------------------ notes
/** Arrondi au demi-point le plus proche (affichage en demi-étoiles). */
export const roundHalf = (n) => Math.round((Number(n) || 0) * 2) / 2;
/** Étoiles d'une note : ['on' | 'half' | ''] × max. */
export function stars(value, max = 5) {
  const v = roundHalf(value);
  return Array.from({ length: Math.max(1, Math.min(10, Number(max) || 5)) }, (_, i) => (v >= i + 1 ? 'on' : v >= i + 0.5 ? 'half' : ''));
}

// ------------------------------------------------------------ liens vers la base commune
/** Valeur d'un champ « fiche » : { id, title } (lien) ou { id: null, title } (texte libre), ou null. */
export function entryValue(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'object') return v.title || v.id ? { id: v.id || null, title: String(v.title || '') } : null;
  return { id: null, title: String(v) };
}
/** Saisie d'un champ « fiche » (titre tapé) → { id, title } si une fiche connue porte ce titre, sinon le texte. */
export function resolveEntry(title, entries = [], kinds = null) {
  const t = String(title ?? '').trim();
  if (!t) return '';
  const n = normTitle(t);
  const ok = (e) => !kinds || !kinds.length || kinds.includes(e.type);
  const hit = entries.find((e) => ok(e) && normTitle(e.title) === n);
  return hit ? { id: hit.id, title: hit.title } : t;
}

// ------------------------------------------------------------ synthèse et regroupement
/**
 * Réglages de synthèse d'une collection, validés contre ses champs :
 * { groupBy: clé | null, sum: clé d'un champ chiffré | null, avg: clé d'une note | null, best: clé d'une note ou d'un nombre | null }.
 * Sans réglage enregistré : somme de la première quantité, moyenne de la première note, meilleur selon cette note.
 */
export function summaryConfig(col, defs) {
  const d = col?.data || {};
  const byKey = new Map(defs.map((f) => [f.key, f]));
  const pick = (k, ok) => (k && byKey.has(k) && ok(byKey.get(k)) ? k : null);
  const s = d.summary && typeof d.summary === 'object' ? d.summary : null;
  const firstRating = defs.find((f) => f.type === 'rating')?.key || null;
  const firstQty = defs.find((f) => f.type === 'qty')?.key || null;
  return {
    groupBy: pick(d.groupBy, () => true),
    sum: s ? pick(s.sum, (f) => ['qty', 'number', 'money'].includes(f.type)) : firstQty,
    avg: s ? pick(s.avg, (f) => f.type === 'rating' || f.type === 'number') : firstRating,
    best: s ? pick(s.best, isNumeric) : firstRating,
  };
}
/** Clé de regroupement d'une valeur (sans accents ni casse) et son libellé d'origine. */
export function groupKeyOf(v) {
  const t = valueText(v).trim();
  return { key: normTitle(t), label: t };
}
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const latest = (items, dateKey) => items.map((it) => String(it.data?.[dateKey] || '')).filter(Boolean).sort().at(-1) || null;

/**
 * Regroupe les pièces par la valeur d'un champ : [{ key, label, value (valeur d'origine, ex. lien), items, count, sum, avg, last }]
 * triés par somme (sinon par nombre) décroissants, puis par nom. Les pièces sans valeur sont omises.
 */
export function groupItems(items, defs, cfg) {
  const by = cfg?.groupBy;
  if (!by) return [];
  const dateKey = defs.find((f) => f.type === 'date')?.key || null;
  const map = new Map();
  for (const it of items || []) {
    const v = it.data?.[by];
    const { key, label } = groupKeyOf(v);
    if (!key) continue;
    if (!map.has(key)) map.set(key, { key, label, value: v, items: [] });
    const g = map.get(key);
    g.items.push(it);
    if (v && typeof v === 'object' && v.id && !(g.value && typeof g.value === 'object' && g.value.id)) g.value = v;
  }
  const out = [...map.values()].map((g) => {
    const f = (k) => defs.find((x) => x.key === k);
    const nums = (k) => g.items.map((it) => valueNum(f(k), it.data?.[k])).filter((x) => x !== null);
    return {
      ...g, count: g.items.length,
      sum: cfg.sum ? nums(cfg.sum).reduce((a, b) => a + b, 0) : null,
      avg: cfg.avg ? mean(nums(cfg.avg)) : null,
      last: dateKey ? latest(g.items, dateKey) : null,
    };
  });
  return out.sort((a, b) => ((b.sum ?? b.count) - (a.sum ?? a.count)) || (b.count - a.count) || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

/**
 * Synthèse en tête : { count, sum: { key, value } | null, avg: { key, value, n } | null,
 *   best: { title, value, group: bool } | null, groups: nombre de valeurs distinctes | null }.
 * « Meilleur » : avec un regroupement, le groupe de meilleure moyenne (au moins une note) ; sinon la meilleure pièce.
 */
export function summarize(items, defs, cfg) {
  const list = items || [];
  const f = (k) => defs.find((x) => x.key === k);
  const nums = (k) => list.map((it) => valueNum(f(k), it.data?.[k])).filter((x) => x !== null);
  const out = { count: list.length, sum: null, avg: null, best: null, groups: null };
  if (cfg?.sum) out.sum = { key: cfg.sum, value: nums(cfg.sum).reduce((a, b) => a + b, 0) };
  if (cfg?.avg) { const xs = nums(cfg.avg); out.avg = xs.length ? { key: cfg.avg, value: mean(xs), n: xs.length } : null; }
  let groups = [];
  if (cfg?.groupBy) { groups = groupItems(list, defs, cfg); out.groups = groups.length; }
  if (cfg?.best) {
    if (cfg.groupBy) {
      const scored = groups.map((g) => ({ g, v: mean(g.items.map((it) => valueNum(f(cfg.best), it.data?.[cfg.best])).filter((x) => x !== null)) })).filter((x) => x.v !== null);
      scored.sort((a, b) => b.v - a.v || b.g.count - a.g.count);
      if (scored[0]) out.best = { title: scored[0].g.label, value: scored[0].v, group: true };
    } else {
      const scored = list.map((it) => ({ it, v: valueNum(f(cfg.best), it.data?.[cfg.best]) })).filter((x) => x.v !== null).sort((a, b) => b.v - a.v);
      if (scored[0]) out.best = { title: scored[0].it.title, value: scored[0].v, group: false };
    }
  }
  return out;
}

/** Valeur d'un champ à options pour le filtre (identifiant d'option, sinon le texte saisi). */
export const optionOf = (f, v) => matchOption(v, f?.options || [], {}) || (v == null ? '' : String(v));

// ------------------------------------------------------------ suggestions
/** Valeurs déjà saisies pour un champ (dans ce registre et ses registres liés), sans doublons, les plus fréquentes d'abord. */
export function knownValues(itemLists, key, limit = 40) {
  const count = new Map();
  for (const items of itemLists || []) {
    for (const it of items || []) {
      const t = valueText(it?.data?.[key]).trim();
      if (!t) continue;
      const n = normTitle(t);
      const cur = count.get(n) || { label: t, n: 0 };
      cur.n += 1;
      count.set(n, cur);
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, limit).map((x) => x.label);
}
/** Fusion de listes de noms sans doublons (sans accents ni casse), dans l'ordre. */
export function uniqNames(...lists) {
  const seen = new Set();
  const out = [];
  for (const l of lists) for (const x of l || []) { const s = String(x || '').trim(); const n = normTitle(s); if (s && !seen.has(n)) { seen.add(n); out.push(s); } }
  return out;
}

// ------------------------------------------------------------ lien avec une réserve (R8)
/**
 * Lien d'un registre avec une réserve d'un personnage : data.stock = { characterId, resource, field, sign }.
 *   characterId : personnage (à moi) ; resource : identifiant de ressource de sa fiche (sheet.resources) ;
 *   field : champ quantité du registre ; sign : +1 (une visite ajoute N) ou -1 (un don retire N).
 * Renvoie le lien normalisé, ou null s'il est incomplet.
 */
export function stockLink(col, defs) {
  const s = col?.data?.stock;
  if (!s || typeof s !== 'object' || !s.characterId || !s.resource) return null;
  const field = defs ? defs.find((f) => f.key === s.field && ['qty', 'number'].includes(f.type)) : { key: s.field };
  if (!field) return null;
  return { characterId: String(s.characterId), resource: String(s.resource), field: field.key, sign: Number(s.sign) < 0 ? -1 : 1 };
}
/** Quantité d'une pièce à reporter sur la réserve (entier ≥ 0). */
export const stockQty = (link, data) => (link ? Math.max(0, Math.floor(Number(data?.[link.field]) || 0)) : 0);

/**
 * POINT D'ACCROCHE (chantier B1, R8) : action du moteur qui ajoute (delta > 0) ou retire (delta < 0) N à une réserve.
 * Par défaut : recoverResource { id, n } / useResource { id, n } (actions existantes, annulables). B1 rend
 * recoverResource sans plafond pour une ressource `kind: 'stock'` ; si une action dédiée apparaît (par exemple
 * `stock`), il suffit d'appeler setStockAction((link, delta) => ({ action: 'stock', args: { id, delta } })).
 * Le client applique le résultat avec act() (_espace.js) : moteur local, serveur, toast et « Annuler ».
 */
let stockResolver = (link, delta) => ({ action: delta >= 0 ? 'recoverResource' : 'useResource', args: { id: link.resource, n: Math.abs(delta) } });
export function stockAction(link, delta) {
  if (!link || !Number.isFinite(Number(delta)) || !Number(delta)) return null;
  return stockResolver(link, Math.trunc(Number(delta)));
}
/** Remplace la traduction « lien de réserve → action du moteur » (voir ci-dessus). Renvoie l'ancienne. */
export function setStockAction(fn) { const prev = stockResolver; if (typeof fn === 'function') stockResolver = fn; return prev; }

/** Ressources d'une fiche proposables pour un lien : les réserves (`kind: 'stock'`) seulement (QA J-10 : pas Focus Points
    ni Relentless Endurance) ; `keep` : identifiant d'une ressource déjà liée, gardée même si ce n'est pas une réserve. */
export function stockCandidates(resources = [], { keep = null } = {}) {
  return (resources || []).filter((r) => r && r.id && (r.kind === 'stock' || r.id === keep)).slice()
    .sort((a, b) => (a.kind === 'stock' ? 0 : 1) - (b.kind === 'stock' ? 0 : 1) || String(a.name || a.id).localeCompare(String(b.name || b.id)));
}
/** Réserve à proposer à la création d'un registre (QA J-10) : la première réserve dont le nom correspond au modèle
    (`stockMatch`, ex. « Pain » pour le carnet des boulangeries), en commençant par le personnage actif. Renvoie
    { characterId, resource } ou null. chars : [{ id, sheet }]. */
export function suggestStock(tpl, chars = [], activeId = null) {
  if (!tpl?.stock || !(tpl.stockMatch instanceof RegExp)) return null;
  const list = [...chars].sort((a, b) => (b.id === activeId) - (a.id === activeId));
  for (const c of list) {
    for (const [id, r] of Object.entries(c?.sheet?.resources || {})) {
      if (r?.kind === 'stock' && (tpl.stockMatch.test(String(r.name || '')) || tpl.stockMatch.test(String(r.nameEn || '')) || tpl.stockMatch.test(id))) return { characterId: c.id, resource: id };
    }
  }
  return null;
}
