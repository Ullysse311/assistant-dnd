/* Aide intégrée, logique pure (testée sans navigateur) : tutoriels pas à pas par rôle (écran et élément à montrer à
   chaque étape), lien entre les « Premiers pas » et les tutoriels, boutons « Ouvrir l'écran » d'une section de guide,
   adresses du centre d'aide, journal des versions (2.10 : adresses d'API, mots trouvés surlignés). Le découpage des
   guides et du journal, la recherche et le filtre par rôle viennent de shared/help.js. */
import { NEWS_ID, JOURNAL_ID, JOURNAL_PAGE, helpKeysOf, sectionForKeys, orderGuides, fold, tokens, rolesOfTag } from '../../../shared/help.js';

export { NEWS_ID, JOURNAL_ID, JOURNAL_PAGE, helpKeysOf, sectionForKeys, orderGuides, tokens };
export { filterBlocks, isVersion } from '../../../shared/help.js';
export { searchHelp, findSection, rewriteDocLinks, stepsProgress, newerVersion, GUIDES, guideById } from '../../../shared/help.js';

/**
 * Tutoriels : { id, role ('gm'|'player'), steps: [{ k, view, id?, params?, target?, when? }] }.
 * Textes : aide.tuto.<id>.title / .desc, aide.tuto.<id>.<k>.t / .b. view : écran où l'étape se passe (id : section ou
 * fiche de l'adresse, params : paramètres) ; target : sélecteur de l'élément entouré ; when : 'admin' | 'notAdmin'.
 */
export const TUTOS = [
  { id: 'mj-campagne', role: 'gm', steps: [
    { k: 'admin', view: 'settings', id: 'admin', target: '[data-key="ad-camp"]', when: 'admin' },
    { k: 'exists', view: 'settings', id: 'campagne', target: '#ou-h-campagne', when: 'notAdmin' },
    { k: 'invite', view: 'settings', id: 'campagne', target: '[data-key="k-inv"]' },
    { k: 'send', view: 'settings', id: 'campagne', target: '[data-key="k-inv"]' },
    { k: 'members', view: 'settings', id: 'campagne', target: '[data-key="k-members"]' },
  ] },
  { id: 'mj-regles', role: 'gm', steps: [
    { k: 'pick', view: 'settings', id: 'campagne', target: '[data-key="mh-rules"]' },
    { k: 'follow', view: 'settings', id: 'campagne', target: '[data-key="mh-rules"]' },
    { k: 'check', view: 'regles', target: '#ou-srd-q' },
  ] },
  { id: 'mj-maison', role: 'gm', steps: [
    { k: 'new', view: 'settings', id: 'campagne', target: '[data-key="k-maison"]' },
    { k: 'paste', view: 'settings', id: 'campagne', target: '[data-key="k-maison"]' },
    { k: 'publish', view: 'settings', id: 'campagne', target: '[data-key="k-maison"]' },
    { k: 'hide', view: 'regles', target: '#ou-srd-q' },
  ] },
  { id: 'mj-rencontre', role: 'gm', steps: [
    { k: 'new', view: 'rencontres', target: '[data-a="enc-new"]' },
    { k: 'pick', view: 'rencontres' },
    { k: 'random', view: 'rencontres', target: '[data-a="enc-random"]' },
    { k: 'launch', view: 'rencontres' },
  ] },
  { id: 'mj-ecran', role: 'gm', steps: [
    { k: 'link', view: 'ecran-mj', target: '[data-key="p-tv"]' },
    { k: 'tv', view: 'ecran-mj', target: '[data-key="p-tv"]' },
    { k: 'combat', view: 'combat' },
    { k: 'map', view: 'carte' },
    { k: 'info', view: 'documents', target: '[data-a="doc-reveal"]' },
  ] },
  { id: 'mj-soiree', role: 'gm', steps: [
    { k: 'start', view: 'session', target: '[data-a="so-start"]' },
    { k: 'gestures', view: 'session' },
    { k: 'time', view: 'voyage' },
    { k: 'end', view: 'session' },
  ] },
  { id: 'mj-butin', role: 'gm', steps: [
    { k: 'treasure', view: 'generateurs', params: { kind: 'hoard' }, target: '[data-a="gen-kind"][data-kind="hoard"]' },
    { k: 'share', view: 'butin' },
    { k: 'xp', view: 'ecran-mj' },
    { k: 'milestones', view: 'settings', id: 'campagne', target: '[data-key="mh-rules"]' },
  ] },
  // interface personnalisable (2.2) : écran du MJ rangé à sa façon, vues proposées aux joueurs
  { id: 'mj-vues', role: 'gm', steps: [
    { k: 'customize', view: 'ecran-mj', target: '[data-a="dash-edit"]' },
    { k: 'arrange', view: 'ecran-mj' },
    { k: 'views', view: 'ecran-mj' },
    { k: 'propose', view: 'dashboard', target: '[data-a="dash-edit"]' },
    { k: 'players', view: 'dashboard' },
  ] },
  { id: 'j-perso', role: 'player', steps: [
    { k: 'new', view: 'fiche', target: '[data-a="esp-new-char"], [data-a="f-menu"]' },
    { k: 'guided', view: 'fiche' },
    { k: 'preview', view: 'fiche' },
  ] },
  { id: 'j-soiree', role: 'player', steps: [
    { k: 'here', view: 'session', target: '[data-a="so-join"]' },
    { k: 'mode', view: 'dashboard' },
    { k: 'init', view: 'combat' },
    { k: 'turn', view: 'dashboard' },
  ] },
  { id: 'j-des', role: 'player', steps: [
    { k: 'screen', view: 'des', target: '#ds-expr' },
    { k: 'real', view: 'des' },
    { k: 'sheet', view: 'fiche' },
  ] },
  { id: 'j-sac', role: 'player', steps: [
    { k: 'add', view: 'sac', target: '#sac-name' },
    { k: 'equip', view: 'sac' },
    { k: 'spells', view: 'sorts' },
  ] },
  { id: 'j-wiki', role: 'player', steps: [
    { k: 'notebook', view: 'carnet', target: '#carnet-in' },
    { k: 'base', view: 'wiki', target: '[data-a="wk-new"]' },
    { k: 'share', view: 'wiki' },
    { k: 'links', view: 'wiki' },
  ] },
  // interface personnalisable (2.2) : Accueil en vues, fiche réorganisée
  { id: 'j-vues', role: 'player', steps: [
    { k: 'customize', view: 'dashboard', target: '[data-a="dash-edit"]' },
    { k: 'arrange', view: 'dashboard' },
    { k: 'views', view: 'dashboard' },
    { k: 'share', view: 'dashboard' },
    { k: 'sheet', view: 'fiche', target: '[data-a="f-menu"]' },
  ] },
];

export const tutoById = (id) => TUTOS.find((t) => t.id === id) || null;
const keyOf = (tuto, step) => `aide.tuto.${tuto.id}.${step.k}`;
/** Clés de texte d'un tutoriel (titre, résumé, titre et texte de chaque étape) : pour vérifier le dictionnaire. */
export const tutoKeys = (tuto) => [`aide.tuto.${tuto.id}.title`, `aide.tuto.${tuto.id}.desc`, ...tuto.steps.flatMap((s) => [keyOf(tuto, s) + '.t', keyOf(tuto, s) + '.b'])];
export const stepKey = keyOf;

/** Étapes d'un tutoriel pour ce compte (une étape « administrateur » remplace son équivalent sans droits). */
export function tutoSteps(tuto, { isAdmin = false } = {}) {
  return (tuto?.steps || []).filter((s) => !s.when || (s.when === 'admin' ? isAdmin : !isAdmin));
}

/**
 * Tutoriels proposés selon le rôle dans la campagne : le MJ voit les siens puis ceux des joueurs (pour les leur
 * expliquer), un joueur ceux des joueurs, un invité (lecture seule) aucun. Renvoie [{ role, list }].
 */
export function tutoGroups(role) {
  const by = (r) => TUTOS.filter((t) => t.role === r);
  if (role === 'gm') return [{ role: 'gm', list: by('gm') }, { role: 'player', list: by('player') }];
  if (role === 'player') return [{ role: 'player', list: by('player') }];
  return [];
}
/** Premier tutoriel du rôle qui passe par cet écran (aide contextuelle « ? »), ou null. */
export function tutoForView(viewId, role) {
  if (!viewId) return null;
  const mine = role === 'gm' ? 'gm' : role === 'player' ? 'player' : null;
  if (!mine) return null;
  return TUTOS.find((t) => t.role === mine && t.steps[0].view === viewId)
    || TUTOS.find((t) => t.role === mine && t.steps.some((s) => s.view === viewId)) || null;
}

/** Tutoriels dont le titre ou le résumé contient tous les mots cherchés ; tr(clé) traduit. */
export function searchTutos(list, q, tr) {
  const toks = tokens(q);
  if (!toks.length) return [];
  return list.filter((t) => {
    const hay = fold(`${tr(`aide.tuto.${t.id}.title`)} ${tr(`aide.tuto.${t.id}.desc`)}`);
    return toks.every((k) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(hay));
  });
}

// ------------------------------------------------------------ premiers pas
/** Étape des premiers pas → tutoriel qui la montre et écran où elle se fait. */
export const STEP_INFO = {
  gm: {
    campagne: { tuto: 'mj-regles', view: 'settings', id: 'campagne' },
    inviter: { tuto: 'mj-campagne', view: 'settings', id: 'campagne' },
    maison: { tuto: 'mj-maison', view: 'settings', id: 'campagne' },
    rencontre: { tuto: 'mj-rencontre', view: 'rencontres' },
    ecran: { tuto: 'mj-ecran', view: 'ecran-mj' },
    soiree: { tuto: 'mj-soiree', view: 'session' },
    butin: { tuto: 'mj-butin', view: 'generateurs' },
  },
  player: {
    perso: { tuto: 'j-perso', view: 'fiche' },
    des: { tuto: 'j-des', view: 'des' },
    sac: { tuto: 'j-sac', view: 'sac' },
    carnet: { tuto: 'j-wiki', view: 'carnet' },
    wiki: { tuto: 'j-wiki', view: 'wiki' },
    soiree: { tuto: 'j-soiree', view: 'session' },
  },
};
export const stepInfo = (role, id) => STEP_INFO[role === 'gm' ? 'gm' : 'player']?.[id] || null;
/** Libellé d'une étape (la soirée se dit autrement pour le MJ et pour le joueur). */
export const stepLabelKey = (role, id) => (id === 'soiree' ? `aide.step.soiree.${role === 'gm' ? 'gm' : 'player'}` : `aide.step.${id}`);

// ------------------------------------------------------------ « Ouvrir l'écran » d'une section
/** Clés d'aide qui ne désignent pas directement un écran du même nom. */
export const VIEW_OF_KEY = {
  tv: 'ecran-mj', bonus: 'ecran-mj', xp: 'ecran-mj',
  versions: 'settings/campagne', maison: 'settings/campagne', jalons: 'settings/campagne',
  'objets-maison': 'wiki', creation: 'fiche', niveau: 'fiche',
  sauvegardes: 'settings/admin', 'premier-demarrage': 'settings/admin', 'deploiement-campagne': 'settings/admin', restauration: 'settings/admin', surveillance: 'settings/admin',
  connecteur: 'settings/claude',
};
const NO_CHIP = new Set(['e', 'accueil', 'aide', 'raccourcis', 'visibilite', 'commande', 'recherche', 'imprimer']);

/**
 * Écrans à ouvrir depuis une section de guide (3 au plus, sans doublon) : [{ view, id }].
 * o : { role, isAdmin, has(viewId) → l'écran existe et le rôle peut l'ouvrir }.
 */
export function chipsFor(keys, { role = null, isAdmin = false, has = () => true, max = 3 } = {}) {
  const out = [];
  const seen = new Set();
  for (const key of keys || []) {
    if (NO_CHIP.has(key)) continue;
    const to = VIEW_OF_KEY[key] || key;
    const [view, id = null] = to.split('/');
    if (view === 'settings' && id === 'campagne' && role !== 'gm') continue;
    if (view === 'settings' && id === 'admin' && !isAdmin) continue;
    if (!has(view)) continue;
    const k = `${view}/${id || ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ view, id });
    if (out.length >= max) break;
  }
  return out;
}

// ------------------------------------------------------------ adresses
/** Adresse du centre d'aide : accueil, un guide, une section (clé stable ou identifiant), ou les nouveautés. */
export function helpHash(cid, guide = null, section = null) {
  const seg = ['c', cid, 'aide', guide, guide ? section : null].filter((x) => x != null && x !== '').map((s) => encodeURIComponent(s));
  return '#/' + seg.join('/');
}
/** Référence la plus stable d'une section pour un lien partagé : sa première clé, sinon son identifiant. */
export const sectionRef = (s) => (s?.keys?.[0] || s?.id || null);
/** Ordre des guides affichés au compte (rôle de la campagne). */
export const guideOrder = (guides, role) => {
  const ids = orderGuides((guides || []).map((g) => g.id), role);
  return ids.map((id) => guides.find((g) => g.id === id)).filter(Boolean);
};
/** Morceaux d'un extrait surligné : [{ text, hit }] (positions de snippet()). */
export function snippetParts(sn) {
  const out = [];
  let at = 0;
  for (const [a, b] of sn?.hits || []) {
    if (a > at) out.push({ text: sn.text.slice(at, a), hit: false });
    out.push({ text: sn.text.slice(a, b), hit: true });
    at = b;
  }
  if (at < (sn?.text || '').length) out.push({ text: sn.text.slice(at), hit: false });
  return out;
}

// ------------------------------------------------------------ journal de toutes les versions (2.10)
/** Adresse d'API du journal : une page (before, limit), une recherche (q) ou une version entière (version). */
export function journalKey(lang, { before = '', limit = JOURNAL_PAGE, q = '', version = '' } = {}) {
  const p = new URLSearchParams({ lang: lang === 'en' ? 'en' : 'fr' });
  if (version) p.set('version', version);
  else {
    p.set('limit', String(limit));
    if (q) p.set('q', q);
    if (before) p.set('before', before);
  }
  return `/api/help/changelog?${p}`;
}
const TAG_RE = /^(\*\*[^*\n]{2,120}?\*\*(?:\s*\([^)\n]{1,60}\))?)\s*\[([^\]\n]{1,60})\]/;
/** Étiquette de rôle retirée du texte d'une puce (« **Carte** [MJ] : … » → « **Carte** : … ») : le rôle est montré à part. */
export function stripRoleTag(md) {
  return String(md ?? '').replace(TAG_RE, (all, pre, tag) => (rolesOfTag(tag) ? pre : all));
}
const isWordCh = (c) => !!c && /[a-z0-9œæ]/.test(c);
function markText(s, toks) {
  const ft = fold(s);
  const ranges = [];
  for (const t of toks) {
    for (let i = ft.indexOf(t); i >= 0; i = ft.indexOf(t, i + 1)) if (!isWordCh(ft[i - 1])) ranges.push([i, i + t.length]);
  }
  if (!ranges.length) return s;
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const r of ranges) { const last = merged.at(-1); if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push([...r]); }
  let out = ''; let at = 0;
  for (const [a, b] of merged) { out += s.slice(at, a) + '<mark>' + s.slice(a, b) + '</mark>'; at = b; }
  return out + s.slice(at);
}
/**
 * Mots trouvés surlignés dans du HTML déjà échappé (rendu du Markdown) : seulement dans le texte, jamais dans une
 * balise ni une entité (« &amp; »), en début de mot, sans tenir compte des accents (fold garde la longueur).
 */
export function markHtml(html, toks) {
  if (!toks?.length) return String(html ?? '');
  return String(html ?? '').split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : part.split(/(&[#a-z0-9]+;)/i).map((seg, j) => (j % 2 ? seg : markText(seg, toks))).join(''))).join('');
}
