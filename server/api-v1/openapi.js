// /api/v1 (3.1, lot 7, BK6) : description OpenAPI 3.1 du contrat, construite depuis le registre des routes
// (./routes.js) et les schémas zod (./schemas.js, server/schemas) par le convertisseur partagé (server/schemas/json-schema.js).
// Servie par GET /api/v1/openapi.json (?lang=en) et écrite dans docs/openapi-v1.json et docs/openapi-v1.en.json par
// scripts/doc-api.mjs (un test vérifie que les fichiers sont à jour). Aucune donnée de campagne : seulement des formes.
//
// Choix : les réponses ne portent pas `additionalProperties: false` (un client doit ignorer un champ ajouté plus tard ;
// les tests, eux, vérifient les réponses avec les schémas stricts) ; `data` d'une entrée est relié au schéma de son type
// (`if type = X then data : DataX`), la fiche au composant `Fiche`.
import { versJsonSchema, versJsonSchemas } from '../schemas/json-schema.js';
import { SCHEMAS_DONNEES, SCHEMA_FICHE } from '../schemas/index.js';
import { TYPES } from '../services/entries.js';
import { PORTEES, TEXTES_PORTEES, PREFIXE } from '../../shared/jetons-api.js';
import { ROUTES } from './routes.js';
import * as S from './schemas.js';

/** Version du contrat (pas celle de l'application) : change seulement si le contrat change. */
export const VERSION_CONTRAT = '1.0.0';

/** Chemin Express → chemin OpenAPI (« :cid » → « {cid} »). */
export const cheminOpenApi = (p) => p.replace(/:([A-Za-z]+)/g, '{$1}');

/** Nom d'un composant Data* : « collection_item » → « DataCollectionItem ». */
export const nomDonnees = (t) => 'Data' + t.split('_').map((x) => x[0].toUpperCase() + x.slice(1)).join('');

const MAX = Number.MAX_SAFE_INTEGER;

/** Nettoie un JSON Schema rendu par zod : bornes « entier sûr » inutiles ; `additionalProperties: false` retiré (réponses). */
function nettoyer(js, { ouvert = false } = {}) {
  if (Array.isArray(js)) return js.map((x) => nettoyer(x, { ouvert }));
  if (!js || typeof js !== 'object') return js;
  const out = {};
  for (const [k, v] of Object.entries(js)) {
    if (k === 'minimum' && v === -MAX) continue;
    if (k === 'maximum' && v === MAX) continue;
    if (ouvert && k === 'additionalProperties' && v === false) continue;
    out[k] = nettoyer(v, { ouvert });
  }
  return out;
}

/**
 * Relie `data` au schéma de son type et `sheet` au composant Fiche, partout où un objet a `type` (liste des types
 * d'entrée) et `data`, ou `sheet` (personnages).
 */
function relier(js) {
  if (Array.isArray(js)) return js.map(relier);
  if (!js || typeof js !== 'object') return js;
  const out = Object.fromEntries(Object.entries(js).map(([k, v]) => [k, relier(v)]));
  const p = out.properties;
  if (p && p.type && Array.isArray(p.type.enum) && p.type.enum.includes('note') && p.data) {
    out.allOf = [...(out.allOf || []), ...TYPES.map((t) => ({
      if: { properties: { type: { const: t } }, required: ['type'] },
      then: { properties: { data: { $ref: `#/components/schemas/${nomDonnees(t)}` } } },
    }))];
  }
  if (p && p.sheet && p.access) {
    const description = p.sheet.description;
    p.sheet = { anyOf: [{ $ref: '#/components/schemas/Fiche' }, { type: 'null' }], ...(description ? { description } : {}) };
  }
  return out;
}

const MESSAGES = {
  200: { fr: 'Réussi', en: 'Success' },
  201: { fr: 'Créé', en: 'Created' },
  400: { fr: 'Requête invalide (`bad_request`, `invalid_data`, `invalid_sheet`…)', en: 'Invalid request (`bad_request`, `invalid_data`, `invalid_sheet`…)' },
  401: { fr: 'Jeton absent, invalide, révoqué ou expiré (`unauthorized`, `invalid_token`)', en: 'Token missing, invalid, revoked or expired (`unauthorized`, `invalid_token`)' },
  403: { fr: 'Refusé : portée manquante (`insufficient_scope`), droits du compte (`forbidden`), campagne archivée (`campaign_archived`), jetons coupés (`api_tokens_off`), double authentification à activer (`mfa_required`)', en: 'Refused: missing scope (`insufficient_scope`), account rights (`forbidden`), archived campaign (`campaign_archived`), tokens disabled (`api_tokens_off`), two-factor authentication to enable (`mfa_required`)' },
  404: { fr: 'Introuvable ou illisible pour ce jeton (`not_found`)', en: 'Not found or not readable by this token (`not_found`)' },
  409: { fr: 'Conflit de version (`conflict`, avec `current`)', en: 'Version conflict (`conflict`, with `current`)' },
  429: { fr: 'Limite de débit du jeton atteinte (`rate_limited`, en-tête `Retry-After`)', en: 'Token rate limit reached (`rate_limited`, `Retry-After` header)' },
};

const TAGS = [
  { name: 'compte', fr: 'Compte et campagnes', en: 'Account and campaigns', test: (c) => c === '/me' || /^\/campaigns(\/:cid)?$/.test(c) },
  { name: 'entrees', fr: 'Entrées (notes, wiki, quêtes…)', en: 'Entries (notes, wiki, quests…)', test: (c) => /\/(entries|search)/.test(c) },
  { name: 'personnages', fr: 'Personnages', en: 'Characters', test: (c) => /\/characters/.test(c) },
  { name: 'table', fr: 'À la table (dés, combat, demandes de jet, activité)', en: 'At the table (dice, combat, roll requests, activity)', test: () => true },
];
export const tagDe = (chemin) => TAGS.find((t) => t.test(chemin)).name;

/** operationId stable : « getCampaignsCidEntries ». */
export function operationId(route) {
  const segs = route.chemin.split('/').filter(Boolean).map((s) => s.replace(/^:/, '').replace(/-([a-z])/g, (_m, c) => c.toUpperCase()));
  return route.methode.toLowerCase() + segs.map((s) => s[0].toUpperCase() + s.slice(1)).join('');
}

/** Paramètres OpenAPI d'un objet zod (requête) ou d'un dictionnaire de schémas (chemin). */
function parametres(lieu, schemas, lang) {
  return Object.entries(schemas).map(([name, s]) => {
    const js = nettoyer(versJsonSchema(s, { io: 'input', lang, racine: false }));
    const description = js.description;
    delete js.description;
    return { name, in: lieu, required: lieu === 'path' ? true : !s.safeParse(undefined).success, ...(description ? { description } : {}), schema: js };
  });
}

/**
 * Description OpenAPI 3.1 de /api/v1.
 * @param {{ lang?: 'fr'|'en' }} [o]
 */
export function openapi({ lang = 'fr' } = {}) {
  const t = (x) => (x ? (lang === 'en' ? x.en : x.fr) : undefined);
  const conv = (schema, io) => nettoyer(versJsonSchema(schema, { io, lang, racine: false }), { ouvert: io === 'output' });
  const reponseErreur = (code) => ({
    description: t(MESSAGES[code]) || String(code),
    ...(code === 429 ? { headers: { 'Retry-After': { description: lang === 'en' ? 'Seconds to wait' : 'Secondes à attendre', schema: { type: 'integer' } } } } : {}),
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Erreur' } } },
  });
  const enTetesDebit = {
    'RateLimit-Limit': { description: lang === 'en' ? 'Requests allowed per minute for this token' : 'Requêtes permises par minute pour ce jeton', schema: { type: 'integer' } },
    'RateLimit-Remaining': { description: lang === 'en' ? 'Requests left in the current minute' : 'Requêtes restantes dans la minute', schema: { type: 'integer' } },
    'RateLimit-Reset': { description: lang === 'en' ? 'Seconds before the counter restarts' : 'Secondes avant la remise à zéro', schema: { type: 'integer' } },
  };

  const paths = {
    '/openapi.json': {
      get: {
        operationId: 'getOpenapi', tags: ['compte'], security: [],
        summary: lang === 'en' ? 'This description (OpenAPI 3.1), without a token' : 'Cette description (OpenAPI 3.1), sans jeton',
        parameters: [{ name: 'lang', in: 'query', required: false, schema: { type: 'string', enum: ['fr', 'en'] } }],
        responses: { 200: { description: t(MESSAGES[200]), content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
  };
  for (const route of ROUTES) {
    const chemin = cheminOpenApi(route.chemin);
    const portee = route.portee;
    const scopeTexte = (lang === 'en' ? 'Scope: `' : 'Portée : `') + portee + '`' + (route.mj ? (lang === 'en' ? ' and GM role in the campaign.' : ' et rôle de MJ dans la campagne.') : '.');
    const op = {
      operationId: operationId(route),
      tags: [tagDe(route.chemin)],
      summary: t(route.resume),
      description: [t(route.details), scopeTexte].filter(Boolean).join('\n\n'),
      'x-scope': portee,
      security: [{ bearerAuth: [portee] }],
    };
    const params = [...parametres('path', route.params || {}, lang)];
    if (route.query) params.push(...parametres('query', route.query.shape, lang));
    if (route.methode !== 'GET') params.push({ name: 'Idempotency-Key', in: 'header', required: false, description: lang === 'en' ? 'Safe replay of a write (same key = same answer for 48 h)' : 'Rejeu sûr d’une écriture (même clé = même réponse pendant 48 h)', schema: { type: 'string', maxLength: 200 } });
    if (route.chemin.endsWith('/entries/:id') && route.methode === 'PATCH') params.push({ name: 'If-Match', in: 'header', required: false, description: lang === 'en' ? 'Expected version (like `ifVersion`)' : 'Version attendue (comme `ifVersion`)', schema: { type: 'string' } });
    if (params.length) op.parameters = params;
    if (route.corps) {
      op.requestBody = { required: true, content: { 'application/json': { schema: relier(conv(route.corps, 'input')) } } };
    }
    const rep = relier(conv(route.reponse.schema, 'output'));
    op.responses = {
      [route.reponse.statut]: { description: t(MESSAGES[route.reponse.statut]), headers: enTetesDebit, content: { 'application/json': { schema: rep } } },
      ...Object.fromEntries([...new Set(route.erreurs)].sort((a, b) => a - b).map((c) => [c, reponseErreur(c)])),
    };
    paths[chemin] ||= {};
    paths[chemin][route.methode.toLowerCase()] = op;
  }

  const donnees = versJsonSchemas(Object.fromEntries(TYPES.map((ty) => [nomDonnees(ty), SCHEMAS_DONNEES[ty]])), { io: 'input', lang });
  const portees = PORTEES.map((p) => `- \`${p}\`${lang === 'en' ? ':' : ' :'} ${TEXTES_PORTEES[p][lang === 'en' ? 'en' : 'fr']}`).join('\n');
  return {
    openapi: '3.1.0',
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: {
      title: lang === 'en' ? 'Grimoire de la Guilde — API v1' : 'Grimoire de la Guilde — API v1',
      version: VERSION_CONTRAT,
      description: lang === 'en'
        ? `Versioned API for a group's scripts and bots. Authentication: a personal API token (\`Authorization: Bearer ${PREFIXE}…\`), created in Settings → API tokens, shown once. A token never gives more than its account nor more than its scopes; a GM token without the \`gm\` scope reads campaigns as a player. Errors: \`{ "error": { "code", "message" } }\` in the account language.\n\nScopes:\n${portees}`
        : `API versionnée pour les scripts et robots d’un groupe. Authentification : un jeton d’API personnel (\`Authorization: Bearer ${PREFIXE}…\`), créé dans Réglages → Jetons d’API, montré une seule fois. Un jeton ne donne jamais plus que son compte ni plus que ses portées ; le jeton d’un MJ sans la portée \`gm\` lit les campagnes comme un joueur. Erreurs : \`{ "error": { "code", "message" } }\` dans la langue du compte.\n\nPortées :\n${portees}`,
    },
    servers: [{ url: '/api/v1' }],
    security: [{ bearerAuth: [] }],
    tags: TAGS.map((x) => ({ name: x.name, description: lang === 'en' ? x.en : x.fr })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: `${PREFIXE}…`, description: lang === 'en' ? 'Personal API token (Settings → API tokens)' : 'Jeton d’API personnel (Réglages → Jetons d’API)' },
      },
      schemas: {
        Erreur: conv(S.Erreur, 'output'),
        Fiche: nettoyer(versJsonSchema(SCHEMA_FICHE, { io: 'input', lang, racine: false })),
        ...Object.fromEntries(Object.entries(donnees).map(([k, v]) => [k, nettoyer(v)])),
      },
    },
  };
}
