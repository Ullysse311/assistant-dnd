// Convertisseur zod → JSON Schema (draft 2020-12) des schémas du serveur (3.1, lot 7, BK6), écrit dans le dépôt et partagé :
// - l'OpenAPI 3.1 de /api/v1 (server/api-v1/openapi.js) et la partie générée de docs/API.md ;
// - les schémas de sortie des outils du connecteur (IA4, chantier outils-claude) ;
// - tout futur usage d'un schéma de domaine (BK3 : server/schemas/entrees.js, fiche.js) hors de zod.
//
// zod sait traduire ses types ordinaires (objets « lâches » → additionalProperties, listes, dictionnaires, optionnel, null…)
// mais pas les types tolérants de server/schemas/outils.js, écrits avec z.custom (un nombre peut être un texte de nombre,
// une case à cocher 0/1, une date AAAA-MM-JJ…) : sans aide, ils deviendraient `{}` (n'importe quoi). Chacun de ces
// types est donc décrit à sa création par `decrire(schema, forme)` (forme JSON Schema équivalente, ou fonction qui la
// calcule à partir des schémas qu'il contient), et le convertisseur remplace la traduction de zod par cette forme.
//
// Textes : `decrit(schema, fr, en)` pose une description dans les deux langues ; `versJsonSchema(schema, { lang })` choisit
// la langue (le français par défaut). Une description posée par zod (`.describe()`, `.meta({ description })`) reste telle
// quelle si le schéma n'a pas de description bilingue.
//
// Pur et sans effet : rien n'est enregistré dans le registre global de zod.
import { z } from 'zod';

/** @typedef {Record<string, any>} JsonSchema */
/** @typedef {JsonSchema | ((conv: (s: import('zod').ZodType) => JsonSchema) => JsonSchema)} Forme */

/** schéma zod → forme JSON Schema (ou fonction) : types que zod ne sait pas traduire (z.custom) */
const FORMES = new WeakMap();
/** schéma zod → { fr, en } : description bilingue */
const TEXTES = new WeakMap();

/**
 * Décrit en JSON Schema un schéma zod que zod ne sait pas traduire (z.custom). Rend le même schéma (chaînable).
 * @template {import('zod').ZodType} T
 * @param {T} schema
 * @param {Forme} forme objet JSON Schema, ou `(conv) => objet` quand la forme contient d'autres schémas zod (`conv(s)`)
 * @returns {T}
 */
export function decrire(schema, forme) {
  FORMES.set(schema, forme);
  return schema;
}

/**
 * Pose la description bilingue d'un schéma (OpenAPI, documentation générée, schémas de sortie). Rend le même schéma.
 * @template {import('zod').ZodType} T
 * @param {T} schema
 * @param {string} fr
 * @param {string} [en]
 * @returns {T}
 */
export function decrit(schema, fr, en) {
  TEXTES.set(schema, { fr, en: en ?? fr });
  return schema;
}

/** Forme posée par `decrire`, ou undefined. */
export const formeDe = (schema) => FORMES.get(schema);

const copie = (o) => JSON.parse(JSON.stringify(o));

/**
 * JSON Schema (draft 2020-12) d'un schéma zod.
 * @param {import('zod').ZodType} schema
 * @param {{ io?: 'input'|'output', lang?: 'fr'|'en', racine?: boolean }} [o]
 *   io : `input` (défaut : ce qu'on peut envoyer, les valeurs par défaut rendent un champ facultatif) ou `output` (ce que
 *   l'on reçoit) ; lang : langue des descriptions ; racine : garder `$schema` (vrai par défaut ; faux pour un morceau
 *   d'OpenAPI ou d'un autre schéma).
 * @returns {JsonSchema}
 */
export function versJsonSchema(schema, { io = 'input', lang = 'fr', racine = true } = {}) {
  const conv = (s) => versJsonSchema(s, { io, lang, racine: false });
  const js = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    unrepresentable: 'any',
    io,
    cycles: 'ref',
    reused: 'inline',
    override: (c) => {
      const f = FORMES.get(c.zodSchema);
      if (f !== undefined) {
        const forme = typeof f === 'function' ? f(conv) : copie(f);
        const desc = c.jsonSchema.description;
        for (const k of Object.keys(c.jsonSchema)) delete c.jsonSchema[k];
        Object.assign(c.jsonSchema, forme);
        if (desc && !c.jsonSchema.description) c.jsonSchema.description = desc;
      }
      const t = TEXTES.get(c.zodSchema);
      if (t) c.jsonSchema.description = lang === 'en' ? t.en : t.fr;
    },
  });
  if (!racine) delete js.$schema;
  return js;
}

/**
 * Plusieurs schémas nommés → `{ nom: JSON Schema }` sans `$schema` (pour `components.schemas` d'une OpenAPI ou `$defs`).
 * @param {Record<string, import('zod').ZodType>} schemas
 * @param {{ io?: 'input'|'output', lang?: 'fr'|'en' }} [o]
 */
export function versJsonSchemas(schemas, o = {}) {
  return Object.fromEntries(Object.entries(schemas).map(([k, s]) => [k, versJsonSchema(s, { ...o, racine: false })]));
}
