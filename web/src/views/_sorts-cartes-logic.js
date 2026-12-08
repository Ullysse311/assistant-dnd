/* Sorts en cartes (3.1, lot 5, chantier fiche-sac-sorts, JO2 et VP9) : logique pure, testée sans navigateur.
   - École de magie d'un sort (motif de sa carte), portée rangée en tranches (filtre « Portée »).
   - Vue retenue sur l'appareil (cartes ou liste ; la liste reste celle d'avant, par défaut).
   - Gemme d'emplacement qui vient de s'éteindre (comparaison des emplacements avant et après « Lancer »).
   - Sorts qu'on peut préparer ou retirer en glissant (mêmes règles que le bouton « Préparé » de la liste) ; le nombre
     préparable est vérifié par le moteur, sur l'appareil puis sur le serveur (spellPrepare : prepared-full). */

/** Écoles (SRD 5.2.1, SRD 5.1, A5E) dans l'ordre du motif ; « transformation » vient d'A5E ; autre : motif générique. */
export const ECOLES = Object.freeze(['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation', 'transformation']);
const plat = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const ALIAS = { invocation: 'conjuration', enchantement: 'enchantment', necromancie: 'necromancy', evocation: 'evocation' };

/** Clé d'école d'un sort (modèle spellVm : school EN, schoolFr) ; '' si inconnue. */
export function ecoleDe(v) {
  for (const s of [v?.school, v?.schoolFr]) {
    const k = plat(s);
    if (ECOLES.includes(k)) return k;
    if (ALIAS[k]) return ALIAS[k];
  }
  return '';
}

// ------------------------------------------------------------ motifs d'école (dessins originaux, 48 × 48, trait)
const MOTIFS = {
  abjuration: '<path d="M24 4L41 14V34L24 44L7 34V14Z"/><circle cx="24" cy="24" r="8"/><path d="M24 12V16M24 32V36M13.6 18L17 20M31 28L34.4 30M13.6 30L17 28M31 20L34.4 18"/>',
  conjuration: '<circle cx="24" cy="24" r="18"/><path d="M24 24c2 0 3 1.5 3 3s-1.5 4-4 4-6-2.5-6-6 3-8 8-8 10 4 10 10-5 12-12 12"/><circle cx="24" cy="6" r="1.6"/><circle cx="42" cy="24" r="1.6"/><circle cx="6" cy="24" r="1.6"/>',
  divination: '<path d="M4 26C10 16 17 12 24 12S38 16 44 26C38 36 31 40 24 40S10 36 4 26Z"/><circle cx="24" cy="26" r="6"/><path d="M24 4V8M14 6L16 10M34 6L32 10"/>',
  enchantment: '<path d="M24 41C12 32 7 25 7 18a8 8 0 0 1 15-3.5 2 2 0 0 0 4 0A8 8 0 0 1 41 18c0 7-5 14-17 23Z"/><path d="M17 22c3 4 11 4 14 0M24 26V31"/>',
  evocation: '<path d="M24 4L27.5 17.5L40 10L32 21L44 24L32 27L40 38L27.5 30.5L24 44L20.5 30.5L8 38L16 27L4 24L16 21L8 10L20.5 17.5Z"/><circle cx="24" cy="24" r="4"/>',
  illusion: '<path d="M29 5A19 19 0 1 0 43 31A15 15 0 1 1 29 5Z"/><path d="M5 42c4-3 8 3 12 0s8 3 12 0 8 3 12 0"/>',
  necromancy: '<path d="M11 22a13 13 0 0 1 26 0v7l-4 3v6H15v-6l-4-3Z"/><circle cx="19" cy="24" r="3.2"/><circle cx="29" cy="24" r="3.2"/><path d="M24 29l-2 3.5h4ZM20 38v-3M24 38v-3M28 38v-3"/>',
  transmutation: '<circle cx="24" cy="24" r="17"/><path d="M24 11L35.3 30.5H12.7Z"/><circle cx="24" cy="24.5" r="4"/><path d="M38 9l4 1-1 4M10 39l-4-1 1-4"/>',
  transformation: '<path d="M24 12V38M24 19C19 8 6 7 7 17s11 9 17 5M24 19c5-11 18-12 17-2s-11 9-17 5M24 27c-5 1-12 5-10 11s9 1 10-6M24 27c5 1 12 5 10 11s-9 1-10-6M21 9l3 3 3-3"/>',
  '': '<path d="M24 5C26 18 30 22 43 24C30 26 26 30 24 43C22 30 18 26 5 24C18 22 22 18 24 5Z"/><path d="M38 6v6M35 9h6M10 36v5M7.5 38.5h5"/>',
};
/** Motif d'une école (SVG décoratif). */
export const motifEcole = (k, cls = 'fsc-motif-svg') => `<svg class="${cls}" viewBox="0 0 48 48" focusable="false" aria-hidden="true">${MOTIFS[k] ?? MOTIFS['']}</svg>`;
export const MOTIFS_ECOLES = Object.keys(MOTIFS);

/** Tranches de portée du filtre, de la plus courte à la plus longue. */
export const PORTEES = Object.freeze(['self', 'touch', 'near', 'mid', 'far']);
const PIEDS_PAR = { foot: 1, feet: 1, ft: 1, pied: 1, pieds: 1, m: 10 / 3, metre: 10 / 3, metres: 10 / 3, meter: 10 / 3, meters: 10 / 3, mile: 5280, miles: 5280, km: 3281 };

/**
 * Tranche de portée d'un texte de portée (« Self », « Touch », « 60 feet », « 18 m », « 1 mile », « Sight »…) :
 * self (personnelle, y compris « Self (15-foot cone) »), touch (contact), near (jusqu'à 30 ft = 9 m), mid (jusqu'à
 * 120 ft = 36 m), far (au-delà, vue, illimitée) ; '' si on ne sait pas (« Special »).
 */
export function porteeDe(rng) {
  const s = plat(rng);
  if (!s) return '';
  if (/^(self|personnel|personnelle|soi|soi-meme|lanceur)\b/.test(s)) return 'self';
  if (/^(touch|contact|toucher)\b/.test(s)) return 'touch';
  if (/^(sight|vue|unlimited|illimitee?|infinie?)\b/.test(s)) return 'far';
  const m = /^(\d+(?:[.,]\d+)?)\s*-?\s*([a-z]+)/.exec(s);
  if (!m) return '';
  const k = PIEDS_PAR[m[2]];
  if (!k) return '';
  const pieds = Number(m[1].replace(',', '.')) * k;
  return pieds <= 30.5 ? 'near' : pieds <= 121 ? 'mid' : 'far';
}

/** Filtre par tranche de portée ('' ou 'all' : tout) ; les tranches ne se recouvrent pas. */
export function filtrePortee(list, k) {
  if (!k || k === 'all' || !PORTEES.includes(k)) return list || [];
  return (list || []).filter((v) => porteeDe(v.rng) === k);
}

// ------------------------------------------------------------ vue retenue
const CLE_VUE = 'gdg.sorts.vue';
/** 'liste' (par défaut, celle d'avant) ou 'cartes', retenue sur cet appareil. */
export function vueSorts(store = globalThis.localStorage) {
  try { return store?.getItem(CLE_VUE) === 'cartes' ? 'cartes' : 'liste'; } catch (e) { return 'liste'; }
}
export function retenirVueSorts(v, store = globalThis.localStorage) {
  try { store?.setItem(CLE_VUE, v === 'cartes' ? 'cartes' : 'liste'); } catch (e) { /* stockage refusé */ }
}

// ------------------------------------------------------------ préparer en glissant
/** Le sort se prépare / se retire d'un geste (même règle que le bouton « Préparé » de la liste). */
export const preparable = (v, classId) => !!classId && v.level > 0 && !v.ghost && !v.entry?.always && !v.entry?.feature;

/** Le jeu (préparés, sorts mineurs, toujours préparés) et la réserve (sorts de la fiche non préparés) d'une classe. */
export function jeuEtReserve(g) {
  if (!g) return { jeu: [], reserve: [] };
  return { jeu: [...g.cantrips, ...g.prepared], reserve: [...g.book, ...g.known] };
}

/**
 * Geste de préparation d'une carte lâchée sur une zone ('on' : jeu préparé, 'off' : réserve) : { on } à envoyer à
 * spellPrepare, ou null s'il n'y a rien à faire (carte déjà là, sort qui ne se prépare pas).
 */
export function gestePreparation(v, classId, zone) {
  if (!v || !preparable(v, classId)) return null;
  const est = !!v.entry?.prepared;
  if (zone === 'on' && !est) return { on: true };
  if (zone === 'off' && est) return { on: false };
  return null;
}

// ------------------------------------------------------------ gemmes d'emplacement
/**
 * Emplacement dépensé entre deux états dérivés (derive().slots et .pact) : { kind: 'slot', level, index, max } ou
 * { kind: 'pact', level, index, max } ; index : rang de la gemme qui vient de s'éteindre (les gemmes allumées d'abord,
 * comme `pips` de la fiche) ; null si aucun emplacement n'a été dépensé (sort mineur, rituel, aptitude).
 */
export function gemmeEteinte(avant, apres) {
  const used = (l, lv) => (l?.slots || []).find((s) => s.level === lv);
  for (const s of apres?.slots || []) {
    const a = used(avant, s.level);
    if (a && s.used > a.used) return { kind: 'slot', level: s.level, index: s.max + s.extra - s.used, max: s.max + s.extra };
  }
  if (apres?.pact?.max && avant?.pact && apres.pact.used > avant.pact.used) return { kind: 'pact', level: apres.pact.level, index: apres.pact.max - apres.pact.used, max: apres.pact.max };
  return null;
}
