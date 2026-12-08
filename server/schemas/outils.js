// Briques des schémas de domaine (BK3) : types JSON tolérants, messages d'erreur en français fixes (traduits à la sortie
// par server/lib/i18n.js, motif « Données invalides »). Règle d'or : un schéma décrit ce qui est clairement faux (un
// nombre là où l'on attend une liste, une valeur hors d'une liste fermée…) ; les champs inconnus sont toujours gardés
// (objets « lâches ») et une valeur ancienne inchangée n'est jamais refusée (voir verifier dans ./index.js).
import { z } from 'zod';
import { decrire } from './json-schema.js';

/** Raisons possibles d'un refus (texte fixe : la traduction anglaise est dans RAISONS_EN). */
export const RAISON = Object.freeze({
  texte: 'texte attendu', nombre: 'nombre attendu', entier: 'nombre entier attendu', bool: 'oui ou non attendu', liste: 'liste attendue',
  objet: 'objet attendu', id: 'identifiant attendu', date: 'date attendue (AAAA-MM-JJ)', heure: 'heure attendue (HH:MM)', https: 'adresse https attendue',
  invalide: 'valeur invalide',
});
/** Traductions anglaises des raisons (et des formes à paramètres : valeur inconnue, bornes). */
export const RAISONS_EN = Object.freeze({
  'texte attendu': 'text expected', 'nombre attendu': 'number expected', 'nombre entier attendu': 'whole number expected', 'oui ou non attendu': 'yes or no expected',
  'liste attendue': 'list expected', 'objet attendu': 'object expected', 'identifiant attendu': 'identifier expected', 'date attendue (AAAA-MM-JJ)': 'date expected (YYYY-MM-DD)',
  'heure attendue (HH:MM)': 'time expected (HH:MM)', 'adresse https attendue': 'https address expected', 'valeur invalide': 'invalid value',
  'une source demande un crédit': 'a source needs a credit',
});
/** Raison anglaise d'une raison française (valeurs inconnues et bornes comprises). */
export function raisonEn(fr) {
  if (RAISONS_EN[fr]) return RAISONS_EN[fr];
  let m = /^valeur inconnue \((.+)\)$/.exec(fr);
  if (m) return `unknown value (${m[1]})`;
  m = /^de (-?[\d.]+) à (-?[\d.]+)$/.exec(fr);
  if (m) return `from ${m[1]} to ${m[2]}`;
  return fr;
}

const estNombre = (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));

// 3.1 (lot 7, BK6) : forme JSON Schema de chaque type tolérant (server/schemas/json-schema.js : OpenAPI de /api/v1,
// schémas de sortie du connecteur). Les motifs décrivent les écritures courantes d'un nombre en texte (« 12 », « -1.5 »,
// « 2e3 ») ; le serveur accepte aussi les rares autres formes que Number() comprend. Les bornes (minimum, maximum) ne
// valent en JSON Schema que pour un nombre : pour un texte de nombre, seul le serveur les vérifie.
const MOTIF_NOMBRE = '^$|^\\s*[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?\\s*$';
const MOTIF_ENTIER = '^$|^\\s*[+-]?\\d+(?:\\.0*)?(?:[eE]\\+?\\d+)?\\s*$';
const MOTIF_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const MOTIF_HEURE = /^\d{1,2}:\d{2}(?::\d{2})?$/;
/** Bornes JSON Schema d'un nombre (seulement les bornes finies). */
const bornes = (min, max) => ({ ...(Number.isFinite(min) ? { minimum: min } : {}), ...(Number.isFinite(max) ? { maximum: max } : {}) });

/** Texte (null et absence acceptés). */
export const texte = () => z.string({ error: RAISON.texte }).nullish();
/** Nombre fini, ou texte qui en est un (« 12 » saisi dans un champ) ; null accepté. Bornes facultatives. */
export const nombre = (min = -Infinity, max = Infinity) => decrire(z.custom((v) => v == null || v === '' || estNombre(v), { error: RAISON.nombre })
  .refine((v) => v == null || v === '' || (Number(v) >= min && Number(v) <= max), { error: `de ${min} à ${max}` }), { type: ['number', 'string', 'null'], pattern: MOTIF_NOMBRE, ...bornes(min, max) }).optional();
/** Entier (ou texte d'entier). */
export const entier = (min = -Infinity, max = Infinity) => decrire(z.custom((v) => v == null || v === '' || (estNombre(v) && Number.isInteger(Number(v))), { error: RAISON.entier })
  .refine((v) => v == null || v === '' || (Number(v) >= min && Number(v) <= max), { error: `de ${min} à ${max}` }), { type: ['integer', 'string', 'null'], pattern: MOTIF_ENTIER, ...bornes(min, max) }).optional();
/** Oui/non (booléen ; 0 et 1 des anciennes données acceptés). */
export const bool = () => decrire(z.custom((v) => v == null || typeof v === 'boolean' || v === 0 || v === 1, { error: RAISON.bool }), { anyOf: [{ type: ['boolean', 'null'] }, { enum: [0, 1] }] }).optional();
/** Identifiant (entrée, utilisateur, personnage, fichier, élément interne) : texte court sans espace. */
export const id = () => decrire(z.custom((v) => v == null || v === '' || (typeof v === 'string' && v.length <= 80 && !/\s/.test(v)), { error: RAISON.id }), { type: ['string', 'null'], maxLength: 80, pattern: '^\\S*$' }).optional();
/** Valeur d'une liste fermée. */
export const parmi = (valeurs) => decrire(z.custom((v) => v == null || v === '' || valeurs.includes(v), { error: `valeur inconnue (${valeurs.join(', ')})` }), { enum: [...valeurs, '', null] }).optional();
/** Date AAAA-MM-JJ (ou date et heure ISO). */
export const date = () => decrire(z.custom((v) => v == null || v === '' || (typeof v === 'string' && MOTIF_DATE.test(v)), { error: RAISON.date }), { type: ['string', 'null'], pattern: `^$|${MOTIF_DATE.source}` }).optional();
/** Heure HH:MM. */
export const heure = () => decrire(z.custom((v) => v == null || v === '' || (typeof v === 'string' && MOTIF_HEURE.test(v)), { error: RAISON.heure }), { type: ['string', 'null'], pattern: `^$|${MOTIF_HEURE.source}` }).optional();
/** Instant ISO (texte libre de date, ou nombre de millisecondes des anciennes données). */
export const instant = () => decrire(z.custom((v) => v == null || v === '' || typeof v === 'string' || estNombre(v), { error: RAISON.date }), { type: ['string', 'number', 'null'] }).optional();
/** Adresse https (jamais javascript:, data:, http:). */
export const https = () => decrire(z.custom((v) => v == null || v === '' || (typeof v === 'string' && /^https:\/\/[^\s]+$/i.test(v.trim())), { error: RAISON.https }), { type: ['string', 'null'], pattern: '^$|^\\s*[Hh][Tt][Tt][Pp][Ss]://\\S+\\s*$' }).optional();
/** Liste d'éléments du schéma donné (sans schéma : tout élément). */
export const liste = (el) => (el ? z.array(el, { error: RAISON.liste }) : z.array(z.unknown(), { error: RAISON.liste })).nullish();
/** Liste sans regarder ses éléments (grandes listes : grille, plateau, journal). */
export const listeBrute = () => decrire(z.custom((v) => v == null || Array.isArray(v), { error: RAISON.liste }), { type: ['array', 'null'] }).optional();
/** Objet aux champs connus vérifiés, champs inconnus gardés. */
export const objet = (champs = {}) => z.looseObject(champs, { error: RAISON.objet }).nullish();
/** Objet sans regarder son contenu. */
export const objetBrut = () => decrire(z.custom((v) => v == null || (typeof v === 'object' && !Array.isArray(v)), { error: RAISON.objet }), { type: ['object', 'null'] }).optional();
/** Dictionnaire { clé: valeur du schéma }. */
export const dico = (val) => z.record(z.string(), val, { error: RAISON.objet }).nullish();
/** L'un ou l'autre (message du premier en cas d'échec des deux). */
export const ou = (...schemas) => decrire(z.custom((v) => schemas.some((s) => s.safeParse(v).success), { error: (iss) => {
  for (const s of schemas) { const r = s.safeParse(iss.input); if (!r.success) return r.error.issues[0]?.message || RAISON.invalide; }
  return RAISON.invalide;
} }), (conv) => ({ anyOf: schemas.map(conv) })).optional();
/** Texte ou identifiant d'entrée lié (ex. lieu d'un PNJ : « entry:… » ou nom libre) : simplement du texte. */
export const lien = () => decrire(z.custom((v) => v == null || typeof v === 'string' || (typeof v === 'object' && !Array.isArray(v)), { error: RAISON.texte }), { type: ['string', 'object', 'null'] }).optional();

export { z };
