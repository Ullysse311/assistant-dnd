// Listes fermées des données d'entrée et lecture de leurs anciennes valeurs libres (attitude d'un PNJ, statut d'une
// créature, licence d'une image). Partagé par le client (wiki) et le serveur (schémas de domaine, mise à niveau à la
// lecture : server/schemas/entrees.js). Déplacé de web/src/views/_wikilib.js (BK3), qui le réexporte.

/* ------------------------------------------------------------ attitude d'un PNJ (liste fermée) */
/** Attitudes d'un PNJ envers le groupe (liste fermée, traduite : liens.att.<id>). */
export const NPC_ATTITUDES = Object.freeze(['ally', 'friendly', 'indifferent', 'hostile', 'family', 'unknown']);
const ATT_WORDS = {
  ally: ['ally', 'allied', 'allie', 'alliee', 'allies', 'alliees', 'allie e'],
  friendly: ['friendly', 'friend', 'amical', 'amicale', 'amicaux', 'amicales', 'ami', 'amie'],
  indifferent: ['indifferent', 'indifferente', 'neutral', 'neutre'],
  hostile: ['hostile', 'hostiles', 'enemy', 'ennemi', 'ennemie', 'ennemis'],
  family: ['family', 'famille', 'parent', 'parente'],
  unknown: ['unknown', 'inconnu', 'inconnue', 'inconnus', '?'],
  dead: ['dead', 'mort', 'morte', 'decede', 'decedee'],
};
const ATT_INDEX = new Map(Object.entries(ATT_WORDS).flatMap(([id, ws]) => ws.map((w) => [w, id])));
/**
 * Identifiant d'attitude d'une valeur enregistrée (identifiant, ou mot libre des anciennes données / de l'import
 * Tobin HQ : « amical », « Alliée », « Inconnue »…). 'dead' pour « Mort » (ce n'est pas une attitude : alive = false).
 * null si vide ou inconnu (le texte d'origine reste alors affiché tel quel).
 */
export function npcAttitude(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (NPC_ATTITUDES.includes(s)) return s;
  const n = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z?]+/g, ' ').trim();
  return ATT_INDEX.get(n) || null;
}

/** Licences proposées pour une image (crédit obligatoire dès qu'une source est donnée). */
export const IMAGE_LICENSES = Object.freeze(['pd', 'cc0', 'cc-by', 'cc-by-sa', 'own', 'permission', 'other']);

/* ------------------------------------------------------------ statut d'une créature (liste fermée, QA prod n° 3) */
/**
 * Statut d'une créature : liste fermée traduite (wiki.creature.st.<id>) ; un ancien texte libre ou importé de Tobin HQ
 * (« Vaincu », « Rumour »…) est reconnu, sinon il reste affiché tel quel. « heard » (1.x) devient « rumor ».
 */
export const CREATURE_STATUSES = Object.freeze(['met', 'defeated', 'fled', 'mystery', 'rumor', 'ally']);
const CREATURE_ST = { met: ['met', 'seen', 'encountered', 'rencontre', 'rencontree', 'rencontres', 'rencontrees', 'vu', 'vue', 'croise', 'croisee'],
  defeated: ['defeated', 'killed', 'slain', 'dead', 'vaincu', 'vaincus', 'vaincue', 'vaincues', 'tue', 'tues', 'tuee', 'mort', 'morts', 'morte'], fled: ['fled', 'escaped', 'enfui', 'enfuie', 'enfuis', 'en fuite', 'fui', 'fuite'],
  mystery: ['mystery', 'mysterious', 'unknown', 'mystere', 'mysterieux', 'mysterieuse', 'inconnu', 'inconnue', '?'],
  rumor: ['rumor', 'rumour', 'heard', 'heard of', 'rumeur', 'rumeurs', 'entendu', 'entendu parler', 'oui dire'],
  ally: ['ally', 'allied', 'allies', 'allie', 'alliee', 'allies', 'alliees'] };
const CREATURE_IDX = new Map(Object.entries(CREATURE_ST).flatMap(([k, ws]) => ws.map((w) => [w, k])));
export function creatureStatus(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (CREATURE_STATUSES.includes(s)) return s;
  const n = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z?]+/g, ' ').trim();
  return CREATURE_IDX.get(n) || null;
}
