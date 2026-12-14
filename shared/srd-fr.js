/* SRD 5.2.1 officiel en français (« Français SRD v5.2.1 », CC-BY-4.0) : textes français des fiches, à côté des données
   anglaises. Module pur, partagé par le serveur, le client et les scripts.

   - Les données anglaises (web/data/srd-*.json) restent la référence du moteur de règles (portées, durées, attaques des
     monstres sont lues en anglais) ; les textes français officiels sont dans web/data/fr/srd-*.json, produits par
     scripts/rulesets/srd-fr.mjs : { id: { n, …champs de texte } } (classes : par section).
   - Une fiche lue par un joueur en français reçoit ces textes dans `vf` (copie : la fiche anglaise n'est jamais
     modifiée) ; l'affichage prend `vf.<champ>` s'il existe (texte(lang, fiche, champ)), sinon le champ anglais.
   - Un joueur en anglais ne charge jamais ces fichiers ; seul le SRD 5.2.1 a sa version française. */

import { RULESETS } from './rulesets.js';

/** Mention exigée par la licence pour la version française (page « Informations légales » du PDF français). */
export const SRD52_ATTRIBUTION_FR = RULESETS.srd52.attributionFr;

/** Fichiers de données qui ont leur version française (dossier web/data/fr). */
export const FR_FILES = Object.freeze(['srd-sorts.json', 'srd-monstres.json', 'srd-objets.json', 'srd-regles.json', 'srd-classes.json', 'srd-equipement.json']);
/** Genre d'une fiche → fichier de données français. */
export const FR_FILE_OF = Object.freeze({
  sort: 'srd-sorts.json', monstre: 'srd-monstres.json', objet: 'srd-objets.json',
  glossaire: 'srd-regles.json', action: 'srd-regles.json', etat: 'srd-regles.json', regle: 'srd-regles.json', outil: 'srd-regles.json',
  don: 'srd-classes.json', maitrise: 'srd-classes.json', propriete: 'srd-classes.json', poison: 'srd-classes.json',
  // finitions-b : équipement, classes, aptitudes, sous-classes, espèces
  equipement: 'srd-equipement.json', classe: 'srd-classes.json', aptitude: 'srd-classes.json', sousclasse: 'srd-classes.json', espece: 'srd-classes.json',
});
/** srd-classes.json (anglais comme français) est rangé par section : genre de fiche → section. */
export const FR_SECTION_OF = Object.freeze({ don: 'feats', maitrise: 'masteries', propriete: 'wprops', poison: 'poisons', classe: 'classes', aptitude: 'aptitudes', sousclasse: 'subclasses', espece: 'species' });
/** Champs de texte français d'une fiche (les autres champs restent ceux des données anglaises). */
export const FR_FIELDS = Object.freeze({
  sort: ['n', 'ct', 'rng', 'cmp', 'mat', 'dur', 'd', 'hl'],
  monstre: ['n', 'ty', 'spd', 'sk', 'sen', 'lng', 'res', 'imm', 'vul', 'gear', 'sv', 'tr', 'ac_', 'ba', 're', 'la'],
  objet: ['n', 'ty', 'd'],
  regle: ['n', 'd'],
  don: ['n', 'ty', 'd'], maitrise: ['n', 'd'], propriete: ['n', 'd'], poison: ['n', 'ty', 'd'],
  equipement: ['n', 'd'], classe: ['n', 'f'], aptitude: ['n', 'd'], sousclasse: ['n', 'sum', 'd', 'f'], espece: ['n', 'tr'],
});

/** La version de règles a-t-elle sa version française ? (seul le SRD 5.2.1) */
export const hasFr = (ruleset) => !ruleset || ruleset === 'srd52';
/** Adresse de la version française d'un fichier de données (« /data/srd-sorts.json » → « /data/fr/srd-sorts.json »), ou null. */
export function frUrlOf(url) {
  const m = /^\/data\/(srd-[a-z]+\.json)$/.exec(String(url || ''));
  return m && FR_FILES.includes(m[1]) ? `/data/fr/${m[1]}` : null;
}

/**
 * Joint les textes français à une liste de fiches : copie de chaque fiche qui a son pendant ({ ...fiche, vf }), les autres
 * telles quelles. Les fiches anglaises ne sont jamais modifiées. Fichier rangé par section (srd-classes.json) : chaque
 * section qui a ses textes français est jointe de même.
 * @param {any} list
 * @param {Record<string, any> | null | undefined} fr
 * @returns {any}
 */
export function joinVf(list, fr) {
  if (!fr || typeof fr !== 'object') return list;
  // fichier rangé par section (srd-classes.json : { feats: [...] } ↔ { feats: { id: textes } }) : copie, sections jointes
  if (list && typeof list === 'object' && !Array.isArray(list)) {
    const out = { ...list };
    for (const k of Object.keys(fr)) if (Array.isArray(list[k])) out[k] = joinVf(list[k], k === 'classes' ? vfClasses(list[k], fr) : fr[k]);
    // historiques (finitions-b) : sans liste anglaise (noms du moteur), leurs textes officiels à part, par identifiant
    if (fr.backgrounds && typeof fr.backgrounds === 'object' && !list.backgrounds) out.vfBackgrounds = fr.backgrounds;
    return out;
  }
  if (!Array.isArray(list)) return list;
  return list.map((x) => (x && typeof x === 'object' && Object.prototype.hasOwnProperty.call(fr, x.id) ? { ...x, vf: fr[x.id] } : x));
}

/**
 * Textes français des classes (finitions-b) : { id: { n, f } }, `f` rangée comme les aptitudes anglaises de la classe
 * (classes[].f, par identifiant dans la section `aptitudes` du fichier français), null pour une aptitude sans pendant.
 * @param {any[]} classes @param {Record<string, any>} fr
 */
export function vfClasses(classes, fr) {
  const out = {};
  for (const c of Array.isArray(classes) ? classes : []) {
    const v = fr?.classes?.[c?.id];
    if (v) out[c.id] = { ...v, f: (Array.isArray(c.f) ? c.f : []).map((f) => fr.aptitudes?.[f?.id] || null) };
  }
  return out;
}
/**
 * Liste imbriquée d'une fiche dans la langue du lecteur (aptitudes d'une classe ou d'une sous-classe, traits d'une
 * espèce) : chaque élément reçoit ses textes français (`vf`) d'après sa place, quand ils existent ; telle quelle sinon.
 * @param {string} lang @param {any} parent @param {string} liste
 * @returns {any[]}
 */
export function sousListe(lang, parent, liste) {
  const items = Array.isArray(parent?.[liste]) ? parent[liste] : [];
  const v = vfOf(lang, parent)?.[liste];
  if (!Array.isArray(v)) return items;
  const cle = lang === 'en' ? 'ven' : 'vf';
  return items.map((x, i) => (v[i] && x && typeof x === 'object' ? { ...x, [cle]: v[i] } : x));
}

/**
 * Textes d'une fiche dans la langue du lecteur, ou null : `vf` (français) pour un lecteur en français ; 4.2
 * (contenu-bilingue) : `ven` (anglais) pour un lecteur en anglais, que porte seulement une fiche maison écrite en
 * français et traduite (services/homebrew.js). Une fiche anglaise du SRD n'en a jamais.
 */
export const vfOf = (lang, x) => {
  const v = x && typeof x === 'object' ? (lang === 'en' ? x.ven : x.vf) : null;
  return v && typeof v === 'object' ? v : null;
};
const filled = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
/** Champ d'une fiche dans la langue du lecteur : texte français officiel s'il existe, sinon le champ des données. */
export function texte(lang, x, k) {
  const v = vfOf(lang, x);
  return v && filled(v[k]) ? v[k] : x?.[k];
}
/** Langue réelle d'un champ affiché (attribut lang du HTML) : 'fr' quand le texte français officiel est utilisé ; 4.2 :
 *  'en' quand c'est la traduction anglaise d'une fiche maison, 'fr' pour l'original d'une fiche maison traduite en anglais. */
export const langue = (lang, x, k) => (vfOf(lang, x) && filled(vfOf(lang, x)[k]) ? (lang === 'en' ? 'en' : 'fr') : x?.ven ? 'fr' : 'en');
/**
 * Nom français d'une capacité d'un monstre (« Rend » → « Saignée ») pour l'affichage, d'après sa place dans la section
 * anglaise : seulement quand l'extraction a pu ranger la section française dans le même ordre (vf.al), sinon le nom
 * anglais. Le moteur et le serveur gardent toujours le nom anglais.
 */
export function nomCapacite(lang, x, liste, nom) {
  const vf = vfOf(lang, x);
  if (!vf || !Array.isArray(vf.al) || !vf.al.includes(liste)) return nom;
  const i = (Array.isArray(x[liste]) ? x[liste] : []).findIndex((r) => Array.isArray(r) && r[0] === nom);
  const fr = i >= 0 ? vf[liste]?.[i]?.[0] : null;
  return fr || nom;
}
/** Nom officiel français d'une fiche (vf.n, sinon le nom français des données). */
export const nomFr = (x) => (x?.vf?.n || x?.fr || '');
