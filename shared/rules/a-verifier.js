/* 4.2 (bilan-fiche) : ce qu'une fiche 2024 a sans doute d'incohérent, pour l'encart « À vérifier » que seul son
   propriétaire voit (views/fiche.js), et le compte des bottes d'arme (Weapon Mastery) que la section d'édition
   « Bottes d'arme » reprend (views/_bottes-logic.js). Logique pure, partagée, sans DOM. Rien n'est corrigé ici : chaque
   point dit quelle section d'édition ouvrir, et le joueur juge.
   Prudence d'abord (aucun faux positif sur les fiches de démo, de création ou importées) :
   - vitesse de base : comparée à celle de l'espèce du SRD (`speciesSpeed`) seulement pour une espèce que le moteur
     reconnaît (pas d'espèce maison « hb-… », pas d'ancien identifiant comme « wood-elf ») ; un elfe sans lignée notée
     peut avoir 30 ou 35 (Elfe des bois) ;
   - bottes d'arme : moins de choix que le nombre permis, quand la fiche en suit au moins une (comme la montée de niveau
     depuis la 4.0.2 : une fiche sans aucune botte ne les suit pas) ;
   - langues : moins de trois (le Commun et deux langues, SRD 5.2.1 p. 20, « Languages ») quand la fiche en note au moins
     une ; les langues de classe (druidique, argot des voleurs) ne comptent pas parmi les trois. */
import { getClass, getSpecies } from './classes.js';
import { speciesSpeed } from './species.js';
import { weaponMasteryCount } from './progression.js';
import { isClassicSheet } from './classic.js';
import { norm } from './util.js';

/**
 * Classes qui ont Weapon Mastery et ce qu'elles changent après un repos long (SRD 5.2.1) : Barbare p. 29 et Guerrier
 * p. 48, « one of those weapon choices » (un choix) ; Paladin p. 54, Rôdeur p. 58, Roublard p. 62, « the kinds of
 * weapons you chose » (leurs choix).
 */
export const BOTTES_CLASSES = Object.freeze({
  barbarian: { swap: 'one', page: 29 }, fighter: { swap: 'one', page: 48 },
  paladin: { swap: 'all', page: 54 }, ranger: { swap: 'all', page: 58 }, rogue: { swap: 'all', page: 62 },
});

/** Classes de la fiche qui donnent des bottes d'arme : [{ id, en, fr, level, n, swap, page }] (n : nombre de types d'armes). */
export function bottesClasses(sheet) {
  if (!sheet || typeof sheet !== 'object' || isClassicSheet(sheet)) return [];
  const out = [];
  for (const e of Array.isArray(sheet.classes) ? sheet.classes : []) {
    const c = getClass(e?.id);
    const n = c ? weaponMasteryCount(c.id, e.level) : 0;
    if (n > 0 && !out.some((x) => x.id === c.id)) out.push({ id: c.id, en: c.en, fr: c.fr, level: Math.trunc(Number(e.level) || 0), n, ...(BOTTES_CLASSES[c.id] || { swap: 'all', page: 0 }) });
  }
  return out;
}
/** Nombre de types d'armes que la fiche peut maîtriser : somme des `weaponMasteryCount` de ses classes. */
export const bottesMax = (sheet) => bottesClasses(sheet).reduce((t, c) => t + c.n, 0);
/** Nombre de bottes notées sur la fiche (clés de sheet.masteries). */
export const bottesNotees = (sheet) => (sheet?.masteries && typeof sheet.masteries === 'object' && !Array.isArray(sheet.masteries) ? Object.keys(sheet.masteries).length : 0);

/** Langues de départ d'un personnage (SRD 5.2.1 p. 20) : le Commun et deux autres. */
export const LANGUES_MIN = 3;
/** Langues données par une classe (Druidic p. 42, Thieves' Cant p. 62), en plus des trois. */
const LANGUE_DE_CLASSE = /^(druidic|druidique|langue druidique|thieves[ -]cant|argot des voleurs|jargon des voleurs)$/;
/** Langues de la fiche qui comptent parmi les trois (sans doublon, sans langue de classe). */
export function languesComptees(sheet) {
  const seen = new Set();
  for (const l of Array.isArray(sheet?.languages) ? sheet.languages : []) {
    const k = norm(typeof l === 'string' ? l : l?.name || l?.en || l?.id || '');
    if (k && !LANGUE_DE_CLASSE.test(k)) seen.add(k);
  }
  return seen.size;
}

/** Espèce du SRD de la fiche, si le moteur la reconnaît sans doute possible (ni espèce maison, ni version classique). */
function especeSrd(sheet) {
  const id = typeof sheet.species === 'string' ? sheet.species.trim() : '';
  if (!id || id.includes('/') || id.startsWith('hb-')) return null;
  return getSpecies(id);
}

/**
 * Points à vérifier d'une fiche, dans l'ordre d'affichage. [] pour une fiche hors Grimoire (`sheet.hors`), d'une version
 * classique (`isClassicSheet`) ou sans rien de suspect. Chaque point :
 * - { id: 'speed', section: 'combat', saisie, espece } (pieds) ;
 * - { id: 'masteries', section: 'masteries', n (à choisir), have, total } ;
 * - { id: 'languages', section: 'profs', have, min }.
 */
export function aVerifier(sheet) {
  const s = sheet;
  if (!s || typeof s !== 'object' || s.hors || isClassicSheet(s)) return [];
  const out = [];
  const sp = especeSrd(s);
  const saisie = s.speed === '' || s.speed == null ? NaN : Number(s.speed);
  if (sp && Number.isFinite(saisie)) {
    const origin = s.build?.origin && typeof s.build.origin === 'object' ? s.build.origin : {};
    const espece = speciesSpeed(sp.id, origin);
    // un elfe dont la lignée n'est pas notée (fiche importée, saisie libre) peut être un Elfe des bois (35, SRD p. 85)
    const ok = sp.id === 'elf' && !origin.lineage ? [espece, 35] : [espece];
    if (!ok.includes(saisie)) out.push({ id: 'speed', section: 'combat', saisie, espece });
  }
  const total = bottesMax(s), have = bottesNotees(s);
  if (total > 0 && have > 0 && have < total) out.push({ id: 'masteries', section: 'masteries', n: total - have, have, total });
  const langues = languesComptees(s);
  if (String(s.species || '').trim() && langues > 0 && langues < LANGUES_MIN) out.push({ id: 'languages', section: 'profs', have: langues, min: LANGUES_MIN });
  return out;
}
