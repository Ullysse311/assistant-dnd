// Briques des schémas de domaine (BK3) : types JSON tolérants, messages d'erreur en français fixes (traduits à la sortie
// par server/lib/i18n.js, motif « Données invalides »). Règle d'or : un schéma décrit ce qui est clairement faux (un
// nombre là où l'on attend une liste, une valeur hors d'une liste fermée…) ; les champs inconnus sont toujours gardés
// (objets « lâches ») et une valeur ancienne inchangée n'est jamais refusée (voir verifier dans ./index.js).
import { z } from 'zod';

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

/** Texte (null et absence acceptés). */
export const texte = () => z.string({ error: RAISON.texte }).nullish();
/** Nombre fini, ou texte qui en est un (« 12 » saisi dans un champ) ; null accepté. Bornes facultatives. */
export const nombre = (min = -Infinity, max = Infinity) => z.custom((v) => v == null || v === '' || estNombre(v), { error: RAISON.nombre })
  .refine((v) => v == null || v === '' || (Number(v) >= min && Number(v) <= max), { error: `de ${min} à ${max}` }).optional();
/** Entier (ou texte d'entier). */
export const entier = (min = -Infinity, max = Infinity) => z.custom((v) => v == null || v === '' || (estNombre(v) && Number.isInteger(Number(v))), { error: RAISON.entier })
  .refine((v) => v == null || v === '' || (Number(v) >= min && Number(v) <= max), { error: `de ${min} à ${max}` }).optional();
/** Oui/non (booléen ; 0 et 1 des anciennes données acceptés). */
export const bool = () => z.custom((v) => v == null || typeof v === 'boolean' || v === 0 || v === 1, { error: RAISON.bool }).optional();
/** Identifiant (entrée, utilisateur, personnage, fichier, élément interne) : texte court sans espace. */
export const id = () => z.custom((v) => v == null || v === '' || (typeof v === 'string' && v.length <= 80 && !/\s/.test(v)), { error: RAISON.id }).optional();
/** Valeur d'une liste fermée. */
export const parmi = (valeurs) => z.custom((v) => v == null || v === '' || valeurs.includes(v), { error: `valeur inconnue (${valeurs.join(', ')})` }).optional();
/** Date AAAA-MM-JJ (ou date et heure ISO). */
export const date = () => z.custom((v) => v == null || v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(v)), { error: RAISON.date }).optional();
/** Heure HH:MM. */
export const heure = () => z.custom((v) => v == null || v === '' || (typeof v === 'string' && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(v)), { error: RAISON.heure }).optional();
/** Instant ISO (texte libre de date, ou nombre de millisecondes des anciennes données). */
export const instant = () => z.custom((v) => v == null || v === '' || typeof v === 'string' || estNombre(v), { error: RAISON.date }).optional();
/** Adresse https (jamais javascript:, data:, http:). */
export const https = () => z.custom((v) => v == null || v === '' || (typeof v === 'string' && /^https:\/\/[^\s]+$/i.test(v.trim())), { error: RAISON.https }).optional();
/** Liste d'éléments du schéma donné (sans schéma : tout élément). */
export const liste = (el) => (el ? z.array(el, { error: RAISON.liste }) : z.array(z.unknown(), { error: RAISON.liste })).nullish();
/** Liste sans regarder ses éléments (grandes listes : grille, plateau, journal). */
export const listeBrute = () => z.custom((v) => v == null || Array.isArray(v), { error: RAISON.liste }).optional();
/** Objet aux champs connus vérifiés, champs inconnus gardés. */
export const objet = (champs = {}) => z.looseObject(champs, { error: RAISON.objet }).nullish();
/** Objet sans regarder son contenu. */
export const objetBrut = () => z.custom((v) => v == null || (typeof v === 'object' && !Array.isArray(v)), { error: RAISON.objet }).optional();
/** Dictionnaire { clé: valeur du schéma }. */
export const dico = (val) => z.record(z.string(), val, { error: RAISON.objet }).nullish();
/** L'un ou l'autre (message du premier en cas d'échec des deux). */
export const ou = (...schemas) => z.custom((v) => schemas.some((s) => s.safeParse(v).success), { error: (iss) => {
  for (const s of schemas) { const r = s.safeParse(iss.input); if (!r.success) return r.error.issues[0]?.message || RAISON.invalide; }
  return RAISON.invalide;
} }).optional();
/** Texte ou identifiant d'entrée lié (ex. lieu d'un PNJ : « entry:… » ou nom libre) : simplement du texte. */
export const lien = () => z.custom((v) => v == null || typeof v === 'string' || (typeof v === 'object' && !Array.isArray(v)), { error: RAISON.texte }).optional();

export { z };
