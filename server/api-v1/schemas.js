// /api/v1 (3.1, lot 7, BK6) : schémas zod du contrat (paramètres, corps, réponses) et projections des sorties des
// services vers ce contrat. Les réponses sont PROJETÉES champ par champ : un champ ajouté un jour par un service ne sort
// pas tout seul par /api/v1 (contrat stable, aucune fuite par accident). Les schémas des réponses sont stricts dans les
// tests (test/server/api-v1.test.js) ; l'OpenAPI publiée laisse les clients ignorer un champ ajouté plus tard.
// Descriptions en français et en anglais (decrit, server/schemas/json-schema.js).
import { z } from 'zod';
import { decrit } from '../schemas/json-schema.js';
import { TYPES } from '../services/entries.js';
import { PORTEES } from '../../shared/jetons-api.js';
import { CHECK_TYPES } from '../../shared/rollrequest.js';

const d = decrit;
const ident = () => d(z.string().min(1).max(64), 'Identifiant (12 caractères)', 'Identifier (12 characters)');
const date = () => d(z.string(), 'Date ISO 8601 (UTC)', 'ISO 8601 date (UTC)');
const nul = (s) => s.nullable();

export const VISIBILITES = ['private', 'gm', 'group', 'custom'];
export const ROLES = ['gm', 'player', 'guest'];

// ------------------------------------------------------------ paramètres
export const P = {
  cid: d(z.string().min(1).max(64), 'Identifiant de la campagne', 'Campaign identifier'),
  id: d(z.string().min(1).max(64), 'Identifiant', 'Identifier'),
};

// ------------------------------------------------------------ objets rendus
export const Erreur = d(z.object({
  error: z.object({
    code: d(z.string(), 'Code stable (invalid_token, insufficient_scope, not_found, rate_limited…)', 'Stable code (invalid_token, insufficient_scope, not_found, rate_limited…)'),
    message: d(z.string(), 'Message dans la langue du compte', 'Message in the account language'),
  }).loose(),
}), 'Erreur', 'Error');

export const Utilisateur = z.object({
  id: ident(), username: z.string(), displayName: z.string(), lang: d(z.enum(['fr', 'en']), 'Langue du compte', 'Account language'),
});
export const JetonInfo = z.object({
  id: ident(), name: z.string(),
  scopes: d(z.array(z.enum(PORTEES)), 'Portées du jeton', 'Token scopes'),
  campaignId: d(nul(z.string()), 'Campagne à laquelle le jeton est limité (null : toutes)', 'Campaign the token is limited to (null: all)'),
  expiresAt: nul(date()),
});
export const CampagneResume = z.object({
  id: ident(), name: z.string(),
  role: d(z.enum(ROLES), 'Rôle du jeton dans la campagne (un MJ sans la portée « gm » est lu comme un joueur)', 'Role of the token in the campaign (a GM without the “gm” scope reads as a player)'),
  archived: d(z.boolean(), 'Campagne archivée : lecture seule', 'Archived campaign: read only'),
  ruleset: d(z.string(), 'Version de règles de la campagne', 'Campaign ruleset'),
});
export const Membre = z.object({ id: ident(), username: z.string(), displayName: z.string(), role: z.enum(ROLES) });
export const Campagne = CampagneResume.extend({ createdAt: date(), members: z.array(Membre) });
export const Moi = z.object({ user: Utilisateur, token: JetonInfo, campaigns: z.array(CampagneResume) });

const lien = z.object({ id: ident(), type: z.string(), title: z.string(), kind: nul(z.string()) });
const champsEntree = {
  id: ident(), campaignId: ident(),
  type: d(z.enum(TYPES), 'Type d’entrée (voir « data » par type)', 'Entry type (see “data” by type)'),
  title: z.string(),
  data: d(z.record(z.string(), z.unknown()), 'Données propres au type (schéma par type : composants Data*)', 'Type-specific data (one schema per type: Data* components)'),
  visibility: d(z.enum(VISIBILITES), 'Qui peut lire l’entrée', 'Who can read the entry'),
  collab: d(z.boolean(), 'Page commune (tout joueur peut la modifier)', 'Shared page (any player can edit it)'),
  ownerId: ident(), ownerName: z.string(),
  parentId: nul(z.string()), sessionId: nul(z.string()), characterId: nul(z.string()),
  pinned: z.boolean(),
  version: d(z.number().int(), 'Version (concurrence : ifVersion ou If-Match)', 'Version (concurrency: ifVersion or If-Match)'),
  createdAt: date(), updatedAt: date(),
  canWrite: d(z.boolean(), 'Le jeton peut-il la modifier (droits du compte)', 'Can the token edit it (account rights)'),
  mine: z.boolean(),
};
export const EntreeResume = z.object({ ...champsEntree, excerpt: d(z.string(), 'Début du texte', 'Start of the text'), commentCount: nul(z.number().int()) });
export const Commentaire = z.object({ id: ident(), authorId: ident(), authorName: z.string(), body: z.string(), createdAt: date(), mine: z.boolean() });
export const Entree = z.object({
  ...champsEntree,
  body: d(z.string(), 'Texte (Markdown ; [[entry:ID]] relie une autre entrée)', 'Text (Markdown; [[entry:ID]] links another entry)'),
  acl: d(nul(z.array(z.string())), 'Lecteurs d’une entrée « custom » (seulement pour son auteur)', 'Readers of a “custom” entry (only for its author)'),
  comments: z.array(Commentaire),
  links: z.array(lien), backlinks: z.array(lien),
  children: z.array(z.object({ id: ident(), type: z.string(), title: z.string() })),
});
export const PageEntrees = z.object({ items: z.array(EntreeResume), next: d(nul(z.string()), 'Curseur de la page suivante (null : fin)', 'Next page cursor (null: end)') });

export const Personnage = z.object({
  id: ident(), campaignId: ident(), ownerId: ident(), ownerName: z.string(), name: z.string(),
  status: d(z.string(), 'active, retired ou dead', 'active, retired or dead'),
  access: d(z.string(), 'Ce que le lecteur voit : full (fiche), status (état), name (nom seul)', 'What the reader sees: full (sheet), status (state), name (name only)'),
  mine: z.boolean(),
  level: nul(z.number()), classes: nul(z.array(z.object({ id: z.string(), level: nul(z.number()), subclass: nul(z.string()) }).loose())),
  species: nul(z.unknown()), hpState: d(nul(z.string()), 'État de santé en un mot', 'Health state in one word'),
  conditions: z.array(z.unknown()),
  version: nul(z.number().int()), updatedAt: nul(date()),
  sheet: d(nul(z.record(z.string(), z.unknown())), 'Fiche complète (accès full seulement ; schéma : composant Fiche)', 'Full sheet (full access only; schema: Fiche component)'),
});
export const ListePersonnages = z.object({ items: z.array(Personnage) });
export const ResultatAction = z.object({
  summary: d(z.string(), 'Ce que le geste a fait, en une ligne', 'What the action did, in one line'),
  detail: z.string(),
  messages: d(z.array(z.object({ text: z.string(), offer: d(z.boolean(), 'Proposition du moteur : jamais appliquée seule', 'Engine suggestion: never applied by itself') })), 'Messages du moteur de règles', 'Rules engine messages'),
  character: Personnage,
});
export const ResultatAnnuler = z.object({ undone: nul(z.record(z.string(), z.unknown())), character: Personnage });

export const Jet = z.object({
  id: ident(), userId: ident(), userName: z.string(), characterId: nul(z.string()), label: z.string(), expr: z.string(),
  visibility: z.enum(['private', 'gm', 'group']), createdAt: date(),
  result: z.object({ total: z.number(), detail: z.string(), nat: nul(z.number()), crit: z.boolean(), fumble: z.boolean() }),
});
export const ListeJets = z.object({ items: z.array(Jet) });

export const Combattant = z.object({
  id: z.string(), name: z.string(), kind: z.string(), init: nul(z.number()), characterId: nul(z.string()), ownerId: nul(z.string()),
  conditions: z.array(z.unknown()), hidden: z.boolean(), hpState: nul(z.string()),
  hp: d(nul(z.object({ current: nul(z.number()), max: nul(z.number()) })), 'PV chiffrés (seulement s’ils sont montrés au lecteur)', 'Hit points (only when shown to the reader)'),
  ac: nul(z.number()),
});
export const Combat = z.object({
  current: d(nul(z.object({
    id: ident(), status: z.string(), round: z.number().int(), turnId: nul(z.string()), name: z.string(), version: z.number().int(), updatedAt: date(),
    order: d(z.array(Combattant), 'Ordre du tour, projeté pour le lecteur (créatures cachées retirées pour un joueur)', 'Turn order, projected for the reader (hidden creatures removed for a player)'),
  })), 'Combat en cours (null : aucun)', 'Current combat (null: none)'),
});

export const Activite = z.object({
  id: z.number().int(), verb: z.string(), createdAt: date(), actorId: nul(z.string()), actorName: nul(z.string()),
  entryId: nul(z.string()), entryType: nul(z.string()), entryTitle: nul(z.string()), characterId: nul(z.string()), characterName: nul(z.string()),
});
export const ListeActivite = z.object({ items: z.array(Activite) });

export const Recherche = z.object({
  entries: z.array(EntreeResume),
  comments: z.array(z.object({ id: ident(), entryId: ident(), entryTitle: nul(z.string()), authorName: z.string(), createdAt: date(), excerpt: d(z.string(), 'Passage du commentaire où le texte a été trouvé', 'Part of the comment where the text was found') })),
  characters: z.array(z.object({ id: ident(), name: z.string() })),
});

export const DemandeJet = z.object({
  id: ident(), check: z.object({ type: z.string(), id: z.string() }), mode: nul(z.string()), secret: z.boolean(), note: z.string(),
  open: z.boolean(), createdAt: date(), closedAt: nul(date()),
  dc: d(nul(z.number()), 'DD (null s’il est caché au lecteur)', 'DC (null when hidden from the reader)'),
  targets: z.array(z.object({ characterId: z.string(), name: z.string() })),
  answers: z.array(z.object({ characterId: z.string(), total: nul(z.number()), nat: nul(z.number()), success: nul(z.boolean()), at: date() })),
});
export const ListeDemandes = z.object({ items: z.array(DemandeJet) });
export const Ok = z.object({ ok: z.literal(true) });

// ------------------------------------------------------------ requêtes (corps et paramètres de requête)
const titre = () => d(z.string().min(1).max(300), 'Titre', 'Title');
export const Q = {
  entries: z.object({
    type: d(z.enum(TYPES), 'Seulement ce type', 'Only this type').optional(),
    q: d(z.string().max(200), 'Mots cherchés dans le titre et le texte', 'Words searched in title and text').optional(),
    tag: z.string().max(60).optional(),
    status: d(z.string().max(40), 'Statut (quête, session, expédition…)', 'Status (quest, session, expedition…)').optional(),
    owner: d(z.enum(['me']), 'me : seulement les miennes', 'me: only mine').optional(),
    parent: z.string().max(64).optional(),
    session: z.string().max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    cursor: d(z.string().max(120), 'Curseur rendu par la page précédente (next)', 'Cursor returned by the previous page (next)').optional(),
  }),
  search: z.object({
    q: d(z.string().min(1).max(200), 'Texte cherché (accents et petites fautes tolérés)', 'Searched text (accents and small typos tolerated)'),
    types: d(z.string().max(400), 'Types séparés par des virgules', 'Comma-separated types').optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }),
  characters: z.object({
    owner: z.enum(['me']).optional(),
    status: z.enum(['active', 'retired', 'dead']).optional(),
  }),
  dice: z.object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    mine: d(z.enum(['1']), '1 : seulement mes jets', '1: only my rolls').optional(),
  }),
  activity: z.object({
    limit: z.coerce.number().int().min(1).max(200).optional(),
    before: d(z.coerce.number().int().min(1), 'Seulement avant cette ligne (id)', 'Only before this line (id)').optional(),
  }),
};
export const B = {
  creerEntree: z.strictObject({
    type: d(z.enum(TYPES), 'Type d’entrée', 'Entry type'),
    title: titre(),
    body: d(z.string().max(200000), 'Texte (Markdown)', 'Text (Markdown)').optional(),
    visibility: d(z.enum(VISIBILITES), 'private par défaut', 'private by default').optional(),
    acl: d(z.array(z.string().max(64)).max(50), 'Lecteurs d’une entrée « custom » (identifiants de membres)', 'Readers of a “custom” entry (member identifiers)').optional(),
    data: d(z.record(z.string(), z.unknown()), 'Données du type (schéma Data* du type ; refus 400 invalid_data)', 'Type data (the type’s Data* schema; refused with 400 invalid_data)').optional(),
    parentId: z.string().max(64).optional(), sessionId: z.string().max(64).optional(), characterId: z.string().max(64).optional(),
  }),
  modifierEntree: z.strictObject({
    title: titre().optional(),
    body: z.string().max(200000).optional(),
    data: d(z.record(z.string(), z.unknown()), 'Remplace les données du type', 'Replaces the type data').optional(),
    pinned: z.boolean().optional(),
    ifVersion: d(z.number().int().min(1), 'Refus 409 si l’entrée a changé depuis cette version (ou en-tête If-Match)', 'Refused with 409 if the entry changed since this version (or If-Match header)').optional(),
  }),
  visibilite: z.strictObject({
    visibility: z.enum(VISIBILITES),
    acl: z.array(z.string().max(64)).max(50).optional(),
    collab: d(z.boolean(), 'Page commune (entrée « group »)', 'Shared page (“group” entry)').optional(),
  }),
  commentaire: z.strictObject({ body: z.string().min(1).max(5000) }),
  action: z.strictObject({
    action: d(z.string().min(1).max(60), 'Geste du moteur de règles (damage, heal, cast, shortRest…)', 'Rules engine action (damage, heal, cast, shortRest…)'),
    args: d(z.record(z.string(), z.unknown()), 'Arguments du geste', 'Action arguments').optional(),
  }),
  jet: z.strictObject({
    expr: d(z.string().min(1).max(80), 'Expression de dés (1d20+5, 2d6…)', 'Dice expression (1d20+5, 2d6…)'),
    label: z.string().max(120).optional(),
    visibility: d(z.enum(['private', 'gm', 'group']), 'private par défaut', 'private by default').optional(),
    characterId: z.string().max(64).optional(),
    adv: d(z.boolean(), 'Avantage', 'Advantage').optional(),
    dis: d(z.boolean(), 'Désavantage', 'Disadvantage').optional(),
  }),
  demandeJet: z.strictObject({
    check: z.strictObject({ type: d(z.enum(CHECK_TYPES), 'Genre de jet', 'Kind of roll'), id: d(z.string().max(40), 'Compétence ou caractéristique (stealth, dex…)', 'Skill or ability (stealth, dex…)') }),
    targets: d(z.union([z.literal('present'), z.array(z.string().max(64)).max(30)]), 'Personnages visés, ou « present » (ceux de la session)', 'Target characters, or “present” (those of the session)').optional(),
    dc: z.number().int().min(1).max(40).optional(),
    showDc: z.boolean().optional(),
    mode: z.enum(['adv', 'dis']).optional(),
    secret: d(z.boolean(), 'Jet secret : seul le MJ voit les résultats', 'Secret roll: only the GM sees the results').optional(),
    note: z.string().max(200).optional(),
  }),
};

// ------------------------------------------------------------ projections (sortie des services → contrat)
const s = (v) => (v == null ? '' : String(v));
const n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const sOuNull = (v) => (v == null ? null : String(v));

export function entreeResume(e) {
  return {
    id: e.id, campaignId: e.campaignId, type: e.type, title: s(e.title), data: e.data && typeof e.data === 'object' ? e.data : {}, visibility: e.visibility, collab: !!e.collab,
    ownerId: e.ownerId, ownerName: s(e.ownerName), parentId: e.parentId ?? null, sessionId: e.sessionId ?? null, characterId: e.characterId ?? null, pinned: !!e.pinned,
    version: e.version, createdAt: e.createdAt, updatedAt: e.updatedAt, canWrite: !!e.canWrite, mine: !!e.mine,
    excerpt: s(e.excerpt ?? (typeof e.body === 'string' ? e.body.slice(0, 220) : '')), commentCount: e.commentCount ?? null,
  };
}
export function entree(e) {
  const { excerpt: _x, commentCount: _c, ...base } = entreeResume(e);
  const l = (x) => ({ id: x.id, type: x.type, title: s(x.title), kind: x.kind ?? null });
  return {
    ...base, body: s(e.body), acl: Array.isArray(e.acl) ? e.acl : null,
    comments: (e.comments || []).map((c) => ({ id: c.id, authorId: c.authorId, authorName: s(c.authorName), body: s(c.body), createdAt: c.createdAt, mine: !!c.mine })),
    links: (e.links || []).map(l), backlinks: (e.backlinks || []).map(l), children: (e.children || []).map((c) => ({ id: c.id, type: c.type, title: s(c.title) })),
  };
}
export function personnage(c) {
  return {
    id: c.id, campaignId: c.campaignId, ownerId: c.ownerId, ownerName: s(c.ownerName), name: s(c.name), status: s(c.status), access: s(c.access || (c.sheet ? 'full' : 'name')), mine: !!c.mine,
    level: n(c.level), classes: Array.isArray(c.classes) ? c.classes.map((k) => ({ ...k, level: n(k?.level), subclass: k?.subclass ?? null, id: s(k?.id) })) : null,
    species: c.species ?? null, hpState: sOuNull(c.hpState), conditions: Array.isArray(c.conditions) ? c.conditions : [],
    version: Number.isInteger(c.version) ? c.version : null, updatedAt: c.updatedAt ?? null,
    sheet: c.sheet && typeof c.sheet === 'object' ? c.sheet : null,
  };
}
export function jet(r) {
  const res = r.result || {};
  return {
    id: r.id, userId: r.userId, userName: s(r.userName), characterId: r.characterId ?? null, label: s(r.label), expr: s(r.expr), visibility: r.visibility, createdAt: r.createdAt,
    result: { total: Number(res.total) || 0, detail: s(res.detail), nat: n(res.nat), crit: !!res.crit, fumble: !!res.fumble },
  };
}
export function combat(c) {
  if (!c) return { current: null };
  return {
    current: {
      id: c.id, status: s(c.status), round: Number(c.round) || 0, turnId: c.turnId ?? null, name: s(c.name), version: c.version, updatedAt: c.updatedAt,
      order: (c.order || []).map((x) => ({
        id: s(x.id), name: s(x.name), kind: s(x.kind), init: n(x.init), characterId: x.characterId ?? null, ownerId: x.ownerId ?? null,
        conditions: Array.isArray(x.conditions) ? x.conditions : [], hidden: !!x.hidden, hpState: sOuNull(x.hpState),
        hp: x.hp && typeof x.hp === 'object' ? { current: n(x.hp.current), max: n(x.hp.max) } : null, ac: n(x.ac),
      })),
    },
  };
}
export function activite(a) {
  return {
    id: a.id, verb: s(a.verb), createdAt: a.createdAt, actorId: a.actorId ?? null, actorName: a.actorName ?? null, entryId: a.entryId ?? null, entryType: a.entryType ?? null,
    entryTitle: a.entryTitle ?? null, characterId: a.characterId ?? null, characterName: a.characterName ?? null,
  };
}
export function recherche(r) {
  return {
    entries: (r.entries || []).map(entreeResume),
    comments: (r.comments || []).map((c) => ({ id: c.id, entryId: c.entryId, entryTitle: c.entryTitle ?? null, authorName: s(c.authorName), createdAt: c.createdAt, excerpt: s(c.match?.extrait?.texte) })),
    characters: (r.characters || []).map((c) => ({ id: c.id, name: s(c.name) })),
  };
}
export function demandeJet(x) {
  return {
    id: x.id, check: { type: s(x.check?.type), id: s(x.check?.id) }, mode: x.mode ?? null, secret: !!x.secret, note: s(x.note), open: !!x.open, createdAt: x.createdAt, closedAt: x.closedAt ?? null,
    dc: n(x.dc), targets: (x.targets || []).map((t) => ({ characterId: s(t.characterId), name: s(t.name) })),
    answers: (x.answers || []).map((a) => ({ characterId: s(a.characterId), total: n(a.total), nat: n(a.nat), success: a.success == null ? null : !!a.success, at: a.at })),
  };
}
export function resultatAction(r) {
  const msgs = (r.msgs || []).map((m) => ({ text: s(typeof m === 'string' ? m : m?.m ?? m?.text), offer: !!m?.offer })).filter((m) => m.text);
  return { summary: s(r.q), detail: s(r.d), messages: msgs, character: personnage(r.character) };
}
