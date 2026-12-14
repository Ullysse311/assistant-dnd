/* Traductions (4.2) : valeurs anglaises des données du SRD 5.2.1 rendues dans la langue du lecteur, pour l'aperçu
   (_peek.js) et la fiche de règles (regles.js) : catégorie, dégâts, propriétés, botte, prix et poids d'un équipement ;
   taille d'une espèce ; classe et résumé d'une sous-classe. Pur (sans DOM ni état) : chaque fonction reçoit la langue
   et termText(en, fr) (style de termes du compte : bilingue, français ou anglais), et dist (unités du compte) au besoin.
   Une valeur qu'on ne sait pas traduire donne null (l'appelant la montre telle quelle, marquée lang="en"). Pour du HTML,
   l'appelant passe un termText qui rend du HTML (term) et esc, appliqué au reste du texte (identité par défaut). */
import { COINS, knownTerm } from '../../../shared/i18n-terms.js';

/** Catégories d'équipement du SRD (la plus précise d'abord ; pluriels des données comprises). */
export const EQ_TYPES = Object.freeze([
  ['Simple Melee Weapons', 'Arme courante de corps à corps'], ['Simple Ranged Weapons', 'Arme courante à distance'],
  ['Martial Melee Weapons', 'Arme de guerre de corps à corps'], ['Martial Ranged Weapons', 'Arme de guerre à distance'],
  ['Light Armor', 'Armure légère'], ['Medium Armor', 'Armure intermédiaire'], ['Heavy Armor', 'Armure lourde'], ['Shields', 'Bouclier'],
  ['Ammunition', 'Munitions'], ['Arcane Foci', 'Focaliseur arcanique'], ['Arcane Focus', 'Focaliseur arcanique'],
  ['Druidic Foci', 'Focaliseur druidique'], ['Druidic Focus', 'Focaliseur druidique'], ['Holy Symbols', 'Symbole sacré'], ['Holy Symbol', 'Symbole sacré'],
  ["Artisan's Tools", 'Outils d’artisan'], ['Gaming Sets', 'Jeu'], ['Gaming Set', 'Jeu'], ['Musical Instruments', 'Instrument de musique'],
  ['Musical Instrument', 'Instrument de musique'], ['Other Tools', 'Autres outils'], ['Tools', 'Outils'], ['Equipment Packs', 'Paquetage'],
  ['Mounts and Vehicles', 'Montures et véhicules'], ['Adventuring Gear', 'Équipement d’aventurier'],
  ['Simple Weapons', 'Arme courante'], ['Martial Weapons', 'Arme de guerre'], ['Melee Weapons', 'Arme de corps à corps'], ['Ranged Weapons', 'Arme à distance'],
  ['Weapons', 'Arme'], ['Armor', 'Armure'],
]);
/** Tailles de créature (SRD 5.2.1 français). */
export const SIZES = Object.freeze({ Tiny: 'Très petite', Small: 'Petite', Medium: 'Moyenne', Large: 'Grande', Huge: 'Très grande', Gargantuan: 'Gigantesque' });
/** Munitions nommées entre parenthèses d'une propriété (« Ammunition (Range 80/320; Arrow) »). */
const AMMO = { Arrow: 'flèche', Bolt: 'carreau', Bullet: 'bille', Needle: 'aiguille' };

const isEn = (lang) => lang === 'en';
/** @param {string} s */
const id = (s) => s;
const num = (v, lang) => String(Math.round(Number(v) * 100) / 100).replace('.', isEn(lang) ? '.' : ',');

/** Catégorie la plus précise d'un équipement (liste anglaise des données), dans la langue du lecteur, ou null. */
export function equipType(cats, termText) {
  const list = (Array.isArray(cats) ? cats : [cats]).map(String);
  const hit = EQ_TYPES.find(([en]) => list.includes(en));
  return hit ? termText(hit[0], hit[1]) : null;
}
/** Terme de jeu connu (propriété, botte, type de dégâts…) dans la langue du lecteur, ou null. */
export function knownText(v, termText) {
  const k = knownTerm(String(v ?? '').trim());
  return k ? termText(k.en, k.fr) : null;
}
/** « 1d8 Slashing » → « 1d8 Slashing (tranchant) » selon le style de termes, ou null. */
export function damageText(v, termText, esc = id) {
  const m = /^(\S+)\s+(.+)$/.exec(String(v ?? '').trim());
  const k = m ? knownText(m[2], termText) : null;
  return k ? `${esc(m[1])} ${k}` : null;
}
/**
 * Propriétés d'une arme (liste, ou texte séparé par des virgules) : nom traduit ; parenthèse traduite aussi (portée
 * selon les unités du compte, munition, « sauf monté ») ; null si une propriété est inconnue.
 * @param {string[] | string} v @param {{ lang: string, termText: Function, dist?: (s: string) => string, esc?: (s: string) => string }} o
 */
export function propsText(v, { lang, termText, dist = id, esc = id }) {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/\s*,\s*(?![^()]*\))/);
  const parts = list.filter(Boolean).map((p) => {
    const m = /^([^(]+?)\s*(?:\((.*)\))?$/.exec(String(p).trim());
    const k = m ? knownText(m[1], termText) : null;
    if (!k) return null;
    if (!m[2]) return k;
    const inner = m[2].split(/\s*;\s*/).map((x) => {
      const r = /^Range\s+(.+)$/i.exec(x);
      if (r) return isEn(lang) ? `Range ${dist(r[1])}` : `portée ${dist(r[1])}`;
      if (isEn(lang)) return x;
      if (AMMO[x]) return AMMO[x];
      if (/^unless mounted$/i.test(x)) return 'sauf à dos de monture';
      return x;
    });
    return `${k} (${esc(inner.join(isEn(lang) ? '; ' : ' ; '))})`;
  });
  return parts.length && parts.every(Boolean) ? parts.join(', ') : null;
}
/** Abréviation d'une pièce (« gp » → « po » en français). */
export function coinText(u, lang) {
  const c = COINS.find((x) => x.id === String(u || 'gp').toLowerCase());
  return c ? c[isEn(lang) ? 'en' : 'fr'] : String(u || '');
}
/** Prix (« 15 gp » → « 15 po »), ou '' sans prix. */
export function costText(q, u, lang) {
  if (q == null || q === '') return '';
  return `${num(q, lang)} ${coinText(u, lang)}`;
}
/** Poids en livres (unité du moteur et de la fiche), virgule décimale en français ; '' sans poids. */
export function weightText(w, lang) {
  if (w == null || w === '' || !(Number(w) > 0)) return '';
  return `${num(w, lang)} lb`;
}
/** Taille d'une espèce (« Medium », « Medium or Small ») dans la langue du lecteur, ou null si inconnue. */
export function sizeText(sz, { lang, termText }) {
  const parts = String(sz ?? '').split(/\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
  if (!parts.length || !parts.every((s) => SIZES[s])) return null;
  return parts.map((s) => termText(s, SIZES[s])).join(isEn(lang) ? ' or ' : ' ou ');
}

/** Chapitres et étiquettes des règles du SRD (srd-regles.json : tag, src), noms du SRD 5.2.1 français. */
export const RULE_TAGS = Object.freeze({
  'Rules Glossary': 'Glossaire de règles', 'Gameplay Toolbox': 'Boîte à outils ludique', Condition: 'État', Action: 'Action',
  'Damage and Healing': 'Dégâts et soins', Combat: 'Combat', Exploration: 'Exploration', 'Create Your Character': 'Création de personnage',
  'Area of Effect': 'Zone d’effet', Hazard: 'Danger', 'D20 Tests': 'Tests d20', Proficiency: 'Maîtrise', Attitude: 'Attitude',
  'The Six Abilities': 'Les six caractéristiques', 'Social Interaction': 'Interactions sociales',
});
/**
 * Étiquette et chapitre d'une règle, sans doublon (« Gameplay Toolbox · Gameplay Toolbox » : une fois), dans la langue du
 * lecteur : [{ text, lang }] (lang 'en' pour une valeur sans nom français connu, d'une autre version de règles).
 */
export function ruleTags(x, lang) {
  const vals = [...new Set([x?.tag, x?.src].map((v) => String(v ?? '').trim()).filter(Boolean))];
  return vals.map((v) => (isEn(lang) ? { text: v, lang: 'en' } : RULE_TAGS[v] ? { text: RULE_TAGS[v], lang: 'fr' } : { text: v, lang: 'en' }));
}
