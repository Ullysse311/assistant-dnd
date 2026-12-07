// Schémas de domaine (BK3) : point d'entrée. Vérification d'une data d'entrée ou d'une fiche à chaque écriture
// (routes REST, connecteur MCP, IA, imports), mise à niveau à la lecture, messages d'erreur clairs (français ici,
// anglais à la sortie : server/lib/i18n.js, motifs « Données invalides » et « Fiche invalide »).
//
// Règle d'or : aucune donnée existante ne devient illisible ni n'est perdue.
// - Une valeur refusée n'est jamais une valeur déjà enregistrée : à la modification, ce qui n'a pas changé (même
//   valeur au même endroit, ou élément de liste déjà présent tel quel) passe, même s'il ne suit pas le schéma.
// - En mode « import » (archive de campagne, copie, ancienne révision), rien n'est refusé : la data est mise à niveau et
//   ses écarts sont seulement rapportés.
// - Les champs inconnus sont toujours gardés.
//
// Pour les futurs usages (QA4 : contrats, BK6 : API typée, IA4 : sorties d'IA validées) : SCHEMAS_DONNEES et
// SCHEMA_FICHE sont des schémas zod ordinaires (safeParse, toJSONSchema).
import { bad } from '../lib/errors.js';
import { SCHEMAS_DONNEES, VERSION_DONNEES, CLE_VERSION, monterDonnees, sansVersion, versionDe, MONTEES, licenceConnue } from './entrees.js';
import { SCHEMA_FICHE, VERSION_FICHE, monterFiche, versionFiche } from './fiche.js';
import { raisonEn, RAISON } from './outils.js';

export { SCHEMAS_DONNEES, VERSION_DONNEES, CLE_VERSION, monterDonnees, sansVersion, versionDe, MONTEES, licenceConnue, SCHEMA_FICHE, VERSION_FICHE, monterFiche, versionFiche, raisonEn };

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * L'écart à `chemin` porte-t-il sur une valeur déjà enregistrée ? Même valeur au même endroit dans `avant`, ou, en
 * passant par une liste, élément déjà présent tel quel dans la liste d'avant (liste réordonnée, élément ajouté à côté).
 * @param {(string|number)[]} chemin
 * @param {any} data
 * @param {any} avant
 */
export function dejaEnregistre(chemin, data, avant) {
  if (avant === undefined || avant === null) return false;
  let a = avant, d = data;
  for (const k of chemin) {
    if (Array.isArray(d) && typeof k === 'number' && Array.isArray(a) && a.some((x) => same(x, d[k]))) return true;
    a = a && typeof a === 'object' ? a[/** @type {any} */ (k)] : undefined;
    d = d && typeof d === 'object' ? d[/** @type {any} */ (k)] : undefined;
  }
  return a !== undefined && same(a, d);
}

/** Chemin lisible d'un écart : « items[2].qty ». */
export function cheminLisible(chemin) {
  let s = '';
  for (const k of chemin) s += typeof k === 'number' ? `[${k}]` : (s ? `.${String(k)}` : String(k));
  return s || '(data)';
}

/**
 * @typedef {{ chemin: string, raison: string, en: string }} Ecart
 */
/**
 * Écarts d'une valeur à un schéma, sans ceux qui portent sur une valeur déjà enregistrée.
 * @param {import('zod').ZodType} schema
 * @param {any} valeur
 * @param {any} [avant]
 * @returns {Ecart[]}
 */
export function ecarts(schema, valeur, avant) {
  const r = schema.safeParse(valeur);
  if (r.success) return [];
  return r.error.issues
    .filter((i) => !dejaEnregistre(/** @type {(string|number)[]} */ (i.path), valeur, avant))
    .map((i) => ({ chemin: cheminLisible(/** @type {(string|number)[]} */ (i.path)), raison: i.message || RAISON.invalide, en: raisonEn(i.message || RAISON.invalide) }));
}

/**
 * Data d'une entrée prête à écrire : mise à niveau (valeurs libres reconnues, numéro de version), puis vérifiée.
 * Mode « ecriture » (défaut) : 400 `invalid_data` au premier écart nouveau ; mode « import » : jamais de refus, les écarts
 * sont rendus dans `o.ecarts` (tableau fourni par l'appelant) pour être rapportés.
 * @param {string} type
 * @param {any} data
 * `anciennes` : données des révisions gardées de l'entrée (lues seulement s'il reste un écart), pour qu'une version
 * restaurée depuis l'historique passe elle aussi.
 * @param {{ avant?: any, anciennes?: () => any[], mode?: 'ecriture'|'import', ecarts?: Ecart[] }} [o]
 */
export function donneesPretes(type, data, { avant, anciennes, mode = 'ecriture', ecarts: sortie } = {}) {
  const schema = SCHEMAS_DONNEES[/** @type {keyof typeof SCHEMAS_DONNEES} */ (type)];
  if (!data || typeof data !== 'object' || Array.isArray(data) || !schema) return data;
  const d = monterDonnees(type, data, { toujours: true });
  const before = avant && typeof avant === 'object' ? monterDonnees(type, avant) : avant;
  let liste = ecarts(schema, d, before);
  // version restaurée depuis l'historique : ce qu'une révision gardée de l'entrée contenait n'est pas refusé non plus
  if (liste.length && anciennes) {
    const revs = anciennes().filter((x) => x && typeof x === 'object').map((x) => monterDonnees(type, x));
    const r = schema.safeParse(d);
    if (!r.success) {
      liste = r.error.issues.filter((i) => ![before, ...revs].some((a) => dejaEnregistre(/** @type {(string|number)[]} */ (i.path), d, a)))
        .map((i) => ({ chemin: cheminLisible(/** @type {(string|number)[]} */ (i.path)), raison: i.message || RAISON.invalide, en: raisonEn(i.message || RAISON.invalide) }));
    }
  }
  if (!liste.length) return d;
  if (mode === 'import') { if (sortie) sortie.push(...liste); return d; }
  const e = liste[0];
  throw bad(`Données invalides (${type}) : ${e.chemin} — ${e.raison}.`, 'invalid_data', { type, field: e.chemin, issues: liste.slice(0, 10) });
}

/**
 * Fiche de personnage prête à écrire : mise à niveau (fiche sans version), puis vérifiée comme une data d'entrée
 * (400 `invalid_sheet`, ou écarts rapportés en mode « import »).
 * @param {any} sheet
 * @param {{ avant?: any, mode?: 'ecriture'|'import', ecarts?: Ecart[] }} [o]
 */
export function fichePrete(sheet, { avant, mode = 'ecriture', ecarts: sortie } = {}) {
  if (!sheet || typeof sheet !== 'object' || Array.isArray(sheet)) return sheet;
  const s = monterFiche(sheet);
  const liste = ecarts(SCHEMA_FICHE, s, avant && typeof avant === 'object' ? monterFiche(avant) : avant);
  if (!liste.length) return s;
  if (mode === 'import') { if (sortie) sortie.push(...liste); return s; }
  const e = liste[0];
  throw bad(`Fiche invalide : ${e.chemin} — ${e.raison}.`, 'invalid_sheet', { field: e.chemin, issues: liste.slice(0, 10) });
}

/**
 * Data JSON (texte d'une colonne) mise à niveau pour une copie ou un import : texte rendu tel quel s'il n'est pas un
 * objet JSON ou s'il est déjà à la version actuelle.
 * @param {string} type
 * @param {string|null|undefined} json
 * @param {Ecart[]} [sortie]
 */
export function jsonDonneesPret(type, json, sortie) {
  if (typeof json !== 'string' || !json) return json;
  let d;
  try { d = JSON.parse(json); } catch { return json; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return json;
  const out = donneesPretes(type, d, { mode: 'import', ecarts: sortie });
  return out === d ? json : JSON.stringify(out);
}
