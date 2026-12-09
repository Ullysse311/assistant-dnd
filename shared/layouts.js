/* Vues personnalisées (2.2, « Interface personnalisable ») : modèle commun au client et au serveur (module pur, sans DOM
   ni Node). Une « surface » est un écran qui se dispose : le tableau de bord (préférence de campagne `dashboard`) et
   l'écran du MJ (`ecranMj`). Chaque membre y a ses vues, par campagne (préférences du membre, GET/PATCH …/prefs) :

   { v: 2, active: '<idVue>', start?: '<idVue>', pages: [{ id, name, def?: true,
       from?: 'tpl:<modèle>'|'gm:<idProposition>'|'import', layout: 'grid'|'columns'|'free', cols: 1|2|3,
       widgets: [{ id, type, size: 's'|'m'|'l', hidden?: true, collapsed?: true, x?, y?, w?, h? }] }] }

   - La première vue est la vue « Par défaut » (def: true) : jamais supprimée ni renommée, toujours réinitialisable.
   - active : la vue affichée (la dernière ouverte) ; start : la vue ouverte à l'arrivée sur l'écran, si le membre en a
     choisi une (sinon la dernière ouverte).
   - Un panneau masqué (hidden) n'est pas affiché ; un panneau replié (collapsed) n'en montre que le titre.
   - v1 (2.0 et 2.1 : { v: 1, active, pages: [{ id, name, widgets }] }) se relit telle quelle : sa première page devient
     « Par défaut », les autres des vues personnalisées ; rien ne bouge à l'écran.
   - « grid » : grille de six colonnes (petit = un tiers, moyen = la moitié, large = toute la largeur) ; « columns » :
     1 à 3 colonnes remplies de haut en bas, un panneau large prend toute la largeur. Au téléphone : une colonne, même ordre.
   - 3.0 (UX3) « free » (écran du MJ) : grille libre de douze colonnes, chaque panneau à sa place { x, y, w, h } en cases
     (shared/grille-libre.js) ; au téléphone et à la tablette, les panneaux suivent l'ordre de lecture de ces places.
   - Une vue s'exporte en JSON ({ kind: 'grimoire-view', v: 2, surface, name, layout, cols,
     widgets: [{ type, size, hidden?, collapsed? }] })
     et se réimporte après validation (parseView, aussi appelée par le serveur : bornes de taille et de nombre).
   Autres préférences de disposition du membre : `ficheSections` ({ order, collapsed, hidden } : sections de la fiche),
   `navPins` (écrans épinglés dans la navigation) et, 3.0, `layoutOffers` (propositions écartées). Le serveur nettoie ces clés à l'écriture (sanitizeLayoutPrefs). */

export const SURFACES = ['dashboard', 'ecranMj'];
export const SIZES = ['s', 'm', 'l'];
export const LAYOUTS = ['grid', 'columns', 'free'];
export const VIEW_KIND = 'grimoire-view';
// bornes (LIMITS), identifiant permis (TYPE_RE), liste propre et déplacement : shared/listes.js (3.0), réexportés ici
import { LIMITS, TYPE_RE, cleanIdList, moveInList } from './listes.js';
export { LIMITS, TYPE_RE, cleanIdList, moveInList };
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
/** Panneaux de l'écran du MJ, dans l'ordre de l'écran par défaut (tous en « petit » : trois colonnes au PC). */
// 3.0 (lot 4, MJ1) : « regie », régie de l'écran de table (miniature à la demande, file, écran noir, minuteur)
// 3.2 (lot 10, MJ7) : « log », le carnet de bord de la session (chronomètre, marques rapides)
export const ECRAN_MJ_PANELS = ['init', 'party', 'scene', 'rolls', 'tools', 'time', 'inbox', 'reveals', 'enc', 'prep', 'tv', 'regie', 'srd', 'log'];

/** Grille libre (3.0, UX3) : douze colonnes ; bornes d'une place (ligne de départ, hauteur, largeur minimale). La
 *  logique de placement est dans shared/grille-libre.js (chargée avec l'écran du MJ, pas avec le socle). */
export const FREE_COLS = 12;
export const FREE_LIMITS = Object.freeze({ y: 400, h: 30, wMin: 2, hMin: 1 });
const toInt = (v) => (Number.isInteger(v) ? v : Number.isFinite(v) ? Math.round(v) : NaN);
/** Place propre { x, y, w, h } (bornée à la grille), ou null si elle manque ou n'est pas faite de nombres. */
export function cleanPos(p) {
  if (!p || typeof p !== 'object') return null;
  let x = toInt(p.x), y = toInt(p.y), w = toInt(p.w), h = toInt(p.h);
  if ([x, y, w, h].some((n) => Number.isNaN(n))) return null;
  w = Math.max(FREE_LIMITS.wMin, Math.min(FREE_COLS, w));
  x = Math.max(0, Math.min(FREE_COLS - w, x));
  y = Math.max(0, Math.min(FREE_LIMITS.y, y));
  h = Math.max(FREE_LIMITS.hMin, Math.min(FREE_LIMITS.h, h));
  return { x, y, w, h };
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;
let seq = 0;
/** Identifiant court et unique (vue, panneau). */
export function layoutId(prefix = '') {
  seq = (seq + 1) % 1296;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`;
}
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const cleanName = (v) => String(v ?? '').replace(CONTROL_RE, '').trim().slice(0, LIMITS.name);
const cleanType = (v) => (typeof v === 'string' && TYPE_RE.test(v) ? v : null);
const cleanCols = (v) => { const n = Number(v); return n === 1 || n === 2 || n === 3 ? n : 2; };

/** Panneau propre : { id, type, size, hidden?, collapsed?, x?, y?, w?, h? } (un simple nom de type est accepté), ou null. */
export function cleanWidget(w) {
  if (typeof w === 'string') w = { type: w };
  if (!isObj(w)) return null;
  const type = cleanType(w.type);
  if (!type) return null;
  const out = { id: typeof w.id === 'string' && ID_RE.test(w.id) ? w.id : layoutId('w'), type, size: SIZES.includes(w.size) ? w.size : 'm' };
  if (w.hidden === true) out.hidden = true;
  if (w.collapsed === true) out.collapsed = true;
  // 3.0 (UX3) : place dans la grille libre (gardée aussi en grille ou en colonnes, pour quand la vue y revient)
  const pos = cleanPos(w);
  if (pos) Object.assign(out, pos);
  return out;
}
function cleanFrom(v) {
  if (typeof v !== 'string') return null;
  if (v === 'import' || v === 'default') return v;
  const m = /^(tpl|gm):([A-Za-z0-9_-]{1,40})$/.exec(v);
  return m ? v : null;
}
/** Vue propre (tolérante : les panneaux mal formés sont écartés, les bornes appliquées), ou null. */
export function cleanPage(p) {
  if (!isObj(p)) return null;
  const seen = new Set();
  const widgets = [];
  for (const w of Array.isArray(p.widgets) ? p.widgets : []) {
    const c = cleanWidget(w);
    if (!c) continue;
    if (seen.has(c.id)) c.id = layoutId('w');
    seen.add(c.id);
    widgets.push(c);
    if (widgets.length >= LIMITS.panels) break;
  }
  const out = { id: typeof p.id === 'string' && ID_RE.test(p.id) ? p.id : layoutId('p'), name: cleanName(p.name), layout: LAYOUTS.includes(p.layout) ? p.layout : 'grid', cols: cleanCols(p.cols), widgets };
  if (p.def === true) out.def = true;
  const from = cleanFrom(p.from);
  if (from) out.from = from;
  return out;
}

/**
 * Disposition normalisée (v2) d'une surface, ou null (jamais personnalisée). Relit la v1 : la première page devient la
 * vue « Par défaut ». Une seule vue par défaut, toujours la première.
 */
export function normalizeLayout(d) {
  if (!isObj(d) || !Array.isArray(d.pages)) return null;
  const pages = [];
  const ids = new Set();
  for (const p of d.pages) {
    const c = cleanPage(p);
    if (!c) continue;
    if (ids.has(c.id)) c.id = layoutId('p');
    ids.add(c.id);
    pages.push(c);
    if (pages.length >= LIMITS.views) break;
  }
  if (!pages.length) return null;
  let di = pages.findIndex((p) => p.def);
  if (di < 0) di = 0;
  const [def] = pages.splice(di, 1);
  def.def = true;
  for (const p of pages) delete p.def;
  pages.unshift(def);
  const out = { v: 2, active: pages.some((p) => p.id === d.active) ? d.active : pages[0].id, pages };
  if (typeof d.start === 'string' && pages.some((p) => p.id === d.start)) out.start = d.start;
  return out;
}
export const activePage = (d) => d?.pages?.find((p) => p.id === d.active) || d?.pages?.[0] || null;
export const defaultPage = (d) => d?.pages?.[0] || null;

const copy = (d) => JSON.parse(JSON.stringify(d));
/** Panneaux neufs (identifiants frais) à partir de [type, taille] ou de { type, size, hidden, collapsed }. */
export const mkWidgets = (list = []) => list.map((x) => cleanWidget(Array.isArray(x) ? { type: x[0], size: x[1] } : { type: x?.type, size: x?.size, hidden: x?.hidden, collapsed: x?.collapsed, x: x?.x, y: x?.y, w: x?.w, h: x?.h }))
  .map((w) => w && { ...w, id: layoutId('w') }).filter(Boolean).slice(0, LIMITS.panels);
/** Disposition neuve : une seule vue, « Par défaut ». */
export const newLayout = (widgets = [], extra = {}) => normalizeLayout({ pages: [{ id: layoutId('p'), name: '', ...extra, def: true, widgets }] });

function onPage(d, pid, fn) {
  const n = copy(d);
  const p = n.pages.find((x) => x.id === (pid || n.active)) || n.pages[0];
  if (p) fn(p, n);
  return n;
}
// ------------------------------------------------------------ panneaux (vue active, ou pid)
export const addWidget = (d, type, size, pid) => onPage(d, pid, (p) => { if (p.widgets.length < LIMITS.panels) { const w = cleanWidget({ type, size }); if (w) p.widgets.push({ ...w, id: layoutId('w') }); } });
export const removeWidget = (d, wid, pid) => onPage(d, pid, (p) => { p.widgets = p.widgets.filter((w) => w.id !== wid); });
export const resizeWidget = (d, wid, size, pid) => onPage(d, pid, (p) => { const w = p.widgets.find((x) => x.id === wid); if (w && SIZES.includes(size)) w.size = size; });
/** Masque ou affiche un panneau (hidden : true, false ; sans valeur : bascule). */
export const toggleWidget = (d, wid, hidden, pid) => onPage(d, pid, (p) => {
  const w = p.widgets.find((x) => x.id === wid);
  if (!w) return;
  const h = hidden === undefined ? !w.hidden : !!hidden;
  if (h) w.hidden = true; else delete w.hidden;
});
/** Replie ou déplie un panneau (seul son titre reste ; sans valeur : bascule). */
export const collapseWidget = (d, wid, collapsed, pid) => onPage(d, pid, (p) => {
  const w = p.widgets.find((x) => x.id === wid);
  if (!w) return;
  const c = collapsed === undefined ? !w.collapsed : !!collapsed;
  if (c) w.collapsed = true; else delete w.collapsed;
});
/** Déplace un panneau à l'index to (borné). */
export const moveWidget = (d, wid, to, pid) => onPage(d, pid, (p) => {
  const i = p.widgets.findIndex((w) => w.id === wid);
  if (i < 0) return;
  const [w] = p.widgets.splice(i, 1);
  p.widgets.splice(Math.max(0, Math.min(p.widgets.length, Number(to) || 0)), 0, w);
});
/** Remplace les panneaux d'une vue (Réinitialiser, modèle sur une vue vide). */
export const replaceWidgets = (d, pid, widgets, extra = {}) => onPage(d, pid, (p) => {
  p.widgets = mkWidgets(widgets);
  if (extra.from !== undefined) { const f = cleanFrom(extra.from); if (f) p.from = f; else delete p.from; }
  if (extra.layout && LAYOUTS.includes(extra.layout)) p.layout = extra.layout;
  if (extra.cols) p.cols = cleanCols(extra.cols);
});
/** Disposition d'une vue : grille ou colonnes (1 à 3). */
export const setPageLayout = (d, pid, layout, cols) => onPage(d, pid, (p) => {
  if (LAYOUTS.includes(layout)) p.layout = layout;
  if (cols !== undefined) p.cols = cleanCols(cols);
});

// ------------------------------------------------------------ vues
export const canAddPage = (d) => !d || d.pages.length < LIMITS.views;
/** Ajoute une vue (et l'ouvre). widgets : [type, taille] ou { type, size, hidden }. Sans disposition : la vue devient « Par défaut ». */
export function addPage(d, name, widgets = [], extra = {}) {
  if (!d) return newLayout(mkWidgets(widgets), { name: cleanName(name), ...extra });
  if (!canAddPage(d)) return d;
  const n = copy(d);
  const page = cleanPage({ ...extra, id: layoutId('p'), name, widgets: mkWidgets(widgets), def: false });
  delete page.def;
  n.pages.push(page);
  n.active = page.id;
  return n;
}
export const renamePage = (d, pid, name) => onPage(d, pid, (p) => { if (!p.def) p.name = cleanName(name); });
/** Supprime une vue (jamais la vue « Par défaut »). */
export function removePage(d, pid) {
  const target = d?.pages.find((p) => p.id === pid);
  if (!target || target.def) return d;
  const n = copy(d);
  n.pages = n.pages.filter((p) => p.id !== pid);
  if (n.active === pid) n.active = n.pages[0].id;
  if (n.start === pid) delete n.start;
  return n;
}
export const setActive = (d, pid) => (d?.pages.some((p) => p.id === pid) ? { ...copy(d), active: pid } : d);
/** Vue ouverte à l'arrivée sur l'écran (pid), ou la dernière ouverte (null). */
export function setStart(d, pid) {
  if (!d) return d;
  const n = copy(d);
  if (pid && n.pages.some((p) => p.id === pid)) n.start = pid; else delete n.start;
  return n;
}
/** Vue à montrer en arrivant sur l'écran : la vue de départ choisie, sinon la dernière ouverte. */
export const startPageId = (d) => (d?.start && d.pages.some((p) => p.id === d.start) ? d.start : d?.active || null);
/** Duplique une vue (panneaux, tailles, masqués, disposition) sous un nouveau nom et l'ouvre. */
export function duplicatePage(d, pid, name) {
  const src = d?.pages.find((p) => p.id === pid);
  if (!src || !canAddPage(d)) return d;
  return addPage(d, name, src.widgets, { layout: src.layout, cols: src.cols, ...(src.from && src.from !== 'default' ? { from: src.from } : {}) });
}

// ------------------------------------------------------------ export / import
/** Vue exportée (sans identifiants) : à enregistrer en .json ou à copier. */
export function exportView(page, surface = 'dashboard') {
  const free = page?.layout === 'free';
  return { kind: VIEW_KIND, v: 2, surface, name: cleanName(page?.name), layout: LAYOUTS.includes(page?.layout) ? page.layout : 'grid', cols: cleanCols(page?.cols), widgets: (page?.widgets || []).map((w) => ({ type: w.type, size: w.size, ...(w.hidden ? { hidden: true } : {}), ...(w.collapsed ? { collapsed: true } : {}), ...(free && cleanPos(w) ? cleanPos(w) : {}) })) };
}
const byteLength = (s) => (globalThis.TextEncoder ? new globalThis.TextEncoder().encode(s).length : String(s).length * 3);
/**
 * Lecture stricte d'une vue importée (texte JSON ou objet) : { view } ou { error, max? }.
 * Erreurs : json (illisible), big (plus de LIMITS.bytes octets), kind (pas une vue du Grimoire), surface (autre écran),
 * empty (aucun panneau), panels (trop de panneaux), panel (panneau mal formé). view : { name, layout, cols, widgets }.
 * @param {any} input
 * @param {{ surface?: any }} [options]
 */
export function parseView(input, { surface } = {}) {
  let o = input;
  if (typeof input === 'string') {
    if (byteLength(input) > LIMITS.bytes) return { error: 'big', max: LIMITS.bytes };
    try { o = JSON.parse(input); } catch { return { error: 'json' }; }
  } else {
    let s;
    try { s = JSON.stringify(input); } catch { return { error: 'json' }; }
    if (s === undefined) return { error: 'kind' };
    if (byteLength(s) > LIMITS.bytes) return { error: 'big', max: LIMITS.bytes };
  }
  if (!isObj(o) || o.kind !== VIEW_KIND || !Array.isArray(o.widgets)) return { error: 'kind' };
  const surf = o.surface === undefined ? 'dashboard' : o.surface;
  if (!SURFACES.includes(surf) || (surface && surf !== surface)) return { error: 'surface' };
  if (!o.widgets.length) return { error: 'empty' };
  if (o.widgets.length > LIMITS.panels) return { error: 'panels', max: LIMITS.panels };
  const widgets = [];
  for (const w of o.widgets) {
    if (!isObj(w) || !cleanType(w.type) || (w.size !== undefined && !SIZES.includes(w.size))) return { error: 'panel' };
    widgets.push({ type: w.type, size: w.size || 'm', ...(w.hidden === true ? { hidden: true } : {}), ...(w.collapsed === true ? { collapsed: true } : {}), ...(cleanPos(w) || {}) });
  }
  return { view: { surface: surf, name: cleanName(o.name), layout: LAYOUTS.includes(o.layout) ? o.layout : 'grid', cols: cleanCols(o.cols), widgets } };
}

// ------------------------------------------------------------ fiche et navigation
/** Sections de la fiche : { order: [ids], collapsed: [ids] (repliées), hidden: [ids] (masquées) }. */
export const cleanFicheSections = (v) => (isObj(v) ? { order: cleanIdList(v.order), collapsed: cleanIdList(v.collapsed), hidden: cleanIdList(v.hidden) } : null);
/** Ordre effectif des sections : celles de la préférence d'abord (si elles existent), puis les autres dans l'ordre d'origine. */
export function orderSections(all, order = []) {
  const known = new Set(all);
  const first = (order || []).filter((id) => known.has(id));
  return [...first, ...all.filter((id) => !first.includes(id))];
}

/**
 * Nettoie les clés de disposition d'un objet de préférences de membre (écriture côté serveur) : dispositions des
 * surfaces (null permis : « jamais personnalisé »), sections de la fiche, écrans épinglés. Les autres clés restent.
 */
export function sanitizeLayoutPrefs(prefs) {
  if (!isObj(prefs)) return prefs;
  const out = { ...prefs };
  for (const s of SURFACES) if (s in out && out[s] !== null) out[s] = normalizeLayout(out[s]);
  if ('ficheSections' in out && out.ficheSections !== null) out.ficheSections = cleanFicheSections(out.ficheSections);
  if ('navPins' in out && out.navPins !== null) out.navPins = cleanIdList(out.navPins, LIMITS.pins);
  // 3.0 (UX3) : propositions de disposition déjà écartées (« Scène en cours » dans l'écran du MJ)
  if ('layoutOffers' in out && out.layoutOffers !== null) out.layoutOffers = cleanIdList(out.layoutOffers, 20);
  return out;
}
