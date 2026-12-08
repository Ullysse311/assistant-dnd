// /api/v1 (3.1, lot 7, BK6) : registre des routes du contrat stable. Chaque route déclare sa portée, ses paramètres, son
// corps et sa réponse (schémas zod de ./schemas.js) et appelle les MÊMES services que l'appli et le connecteur, avec
// l'acteur du compte du jeton (jamais plus que le compte, jamais plus que les portées). Ce registre fait tout : le routeur
// (./index.js), la validation, l'OpenAPI 3.1 (./openapi.js), la partie générée de docs/API.md (./doc.js), la couche QA4
// de la Forge (chaque route y est déclarée et essayée par rôle et par portée).
//
// Une route = { methode, chemin (Express, relatif à /api/v1), portee, mj?, resume: {fr, en}, details?: {fr, en},
//   params?, query?, corps?, reponse: { statut, schema }, erreurs: [codes HTTP], donnees?: 'corps'|'reponse',
//   traiter(ctx, r) } ; r = { actor, user, token, params, query, body, req }.
// `mj` : geste de MJ (portée « gm » ET rôle de MJ dans la campagne). `donnees` : l'OpenAPI relie `data` au schéma du type.
import * as entries from '../services/entries.js';
import { removeEntry } from '../services/entryremove.js';
import * as characters from '../services/characters.js';
import * as dice from '../services/dice.js';
import * as combat from '../services/combat.js';
import * as rollrequests from '../services/rollrequests.js';
import * as campaignsSvc from '../services/campaigns.js';
import { listActivity } from '../services/activity.js';
import { search } from '../services/search.js';
import { rulesetFor } from '../services/srd.js';
import { notFound } from '../lib/errors.js';
import { GM_ONLY_TYPES } from '../lib/perms.js';
import { scopeError } from '../services/apitokens.js';
import * as S from './schemas.js';

/** Rôle du jeton dans une campagne : un MJ sans la portée « gm » est lu comme un joueur. */
export const roleDuJeton = (role, scopes) => (role === 'gm' && !scopes.includes('gm') ? 'player' : role);

/** Campagnes que le jeton voit (toutes celles du compte, ou la seule à laquelle il est limité). */
function campagnesDuJeton(ctx, user, token) {
  return campaignsSvc.listCampaigns(ctx, user).filter((c) => !token.campaignId || c.id === token.campaignId);
}
const resumeCampagne = (ctx, c, token) => ({ id: c.id, name: c.name, role: roleDuJeton(c.role, token.scopes), archived: !!c.archivedAt, ruleset: rulesetFor(ctx, c.id) });

// ------------------------------------------------------------ MJ lu comme un joueur (jeton sans la portée « gm »)
// Les services lisent un MJ réduit comme un joueur, mais un joueur lit ce qu'il a écrit lui-même : un MJ garderait ainsi
// ses propres secrets (entrées « gm », plans de séance, ambiances, suivants, entrées ou morceaux de documents donnés à
// certains joueurs seulement, jets « gm », créatures cachées qu'il a ajoutées). Sans la portée « gm », /api/v1 les retire
// aussi : un robot à qui le MJ donne un jeton de lecture ne montre rien de plus que ce que voit la table (et ses notes
// privées, comme pour tout joueur).
const reduit = (r) => !!r.actor?.mjReduit;
/** Secret de MJ pour un MJ réduit : entrée « gm », type réservé au MJ, entrée « custom » qu'il a donnée à certains joueurs. */
const secretMj = (r, e) => !!e && (e.visibility === 'gm' || GM_ONLY_TYPES.includes(e.type) || (e.visibility === 'custom' && e.ownerId === r.actor.userId));
/** Identifiants d'entrées « secrètes du MJ » parmi `ids` (une requête). */
function secretsParmi(ctx, r, ids) {
  const uniques = [...new Set(ids.filter(Boolean).map(String))];
  if (!uniques.length) return new Set();
  const rows = ctx.db.prepare(`SELECT id FROM entries WHERE campaign_id = ? AND id IN (${uniques.map(() => '?').join(', ')})
    AND (visibility = 'gm' OR type IN (${GM_ONLY_TYPES.map(() => '?').join(', ')}) OR (visibility = 'custom' AND owner_id = ?))`).all(r.actor.campaignId, ...uniques, ...GM_ONLY_TYPES, r.actor.userId);
  return new Set(rows.map((x) => x.id));
}
/** Entrée lue avec les droits du jeton : 404 pour une entrée à la corbeille (on la remet depuis l'appli) et, si le jeton
 * n'a pas « gm », pour un secret du MJ. */
function lireEntree(ctx, r, id) {
  const e = entries.get(ctx, r.actor, id);
  if (e.deletedAt || (reduit(r) && secretMj(r, e))) throw notFound();
  if (reduit(r)) {
    const cache = secretsParmi(ctx, r, [...(e.links || []), ...(e.backlinks || []), ...(e.children || [])].map((x) => x.id));
    for (const k of ['links', 'backlinks', 'children']) if (Array.isArray(e[k])) e[k] = e[k].filter((x) => !cache.has(x.id) && !GM_ONLY_TYPES.includes(x.type));
  }
  return e;
}
/** Écrire un contenu de MJ (entrée « gm » ou « custom », type réservé au MJ) demande la portée « gm ». */
function gardeEcritureMj(r, { type, visibility }) {
  if (reduit(r) && (visibility === 'gm' || visibility === 'custom' || GM_ONLY_TYPES.includes(type))) throw scopeError('gm');
}
const sansSecretsListe = (r, items) => (reduit(r) ? items.filter((e) => !secretMj(r, e)) : items);
function combatLu(r, c) {
  if (!c || !reduit(r)) return c;
  const order = (c.order || []).filter((x) => !x.hidden).map((x) => (x.kind === 'pc' ? x : { ...x, hp: undefined, ac: undefined }));
  return { ...c, order, turnId: order.some((x) => x.id === c.turnId) ? c.turnId : null };
}

const ifVersionDe = (r) => {
  const h = r.req.get('if-match');
  if (h != null && h !== '') { const v = Number.parseInt(String(h).replace(/[^\d]/g, ''), 10); if (Number.isFinite(v)) return v; }
  return r.body?.ifVersion;
};

/** @type {any[]} */
export const ROUTES = [
  {
    methode: 'GET', chemin: '/me', portee: 'read', campagne: false,
    resume: { fr: 'Le compte du jeton, ses portées et ses campagnes', en: 'The token’s account, its scopes and its campaigns' },
    reponse: { statut: 200, schema: S.Moi }, erreurs: [401, 403, 429],
    traiter: (ctx, r) => ({
      user: { id: r.user.id, username: r.user.username, displayName: r.user.displayName, lang: r.user.lang === 'en' ? 'en' : 'fr' },
      token: { id: r.token.id, name: r.token.name, scopes: r.token.scopes, campaignId: r.token.campaignId, expiresAt: r.token.expiresAt },
      campaigns: campagnesDuJeton(ctx, r.user, r.token).map((c) => resumeCampagne(ctx, c, r.token)),
    }),
  },
  {
    methode: 'GET', chemin: '/campaigns', portee: 'read', campagne: false,
    resume: { fr: 'Les campagnes du compte (ou la seule du jeton)', en: 'The account’s campaigns (or the token’s only one)' },
    reponse: { statut: 200, schema: S.CampagneResume.array() }, erreurs: [401, 403, 429],
    traiter: (ctx, r) => campagnesDuJeton(ctx, r.user, r.token).map((c) => resumeCampagne(ctx, c, r.token)),
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid', portee: 'read',
    resume: { fr: 'Une campagne et ses membres', en: 'A campaign and its members' },
    params: { cid: S.P.cid }, reponse: { statut: 200, schema: S.Campagne }, erreurs: [401, 403, 404, 429],
    traiter: (ctx, r) => {
      const c = campaignsSvc.getCampaign(ctx, r.user, r.actor.campaignId);
      return { id: c.id, name: c.name, role: r.actor.role, archived: !!c.archivedAt, ruleset: rulesetFor(ctx, c.id), createdAt: c.createdAt,
        members: c.members.map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, role: m.role })) };
    },
  },
  // ------------------------------------------------------------ entrées
  {
    methode: 'GET', chemin: '/campaigns/:cid/entries', portee: 'read',
    resume: { fr: 'Entrées lisibles, filtrées et paginées', en: 'Readable entries, filtered and paginated' },
    details: { fr: 'Plus récentes d’abord ; `next` donne le curseur de la page suivante.', en: 'Most recent first; `next` gives the next page cursor.' },
    params: { cid: S.P.cid }, query: S.Q.entries, reponse: { statut: 200, schema: S.PageEntrees }, erreurs: [400, 401, 403, 404, 429], donnees: 'reponse',
    traiter: (ctx, r) => {
      const out = entries.list(ctx, r.actor, { ...r.query, full: false });
      return { items: sansSecretsListe(r, out.items).map(S.entreeResume), next: out.next ?? null };
    },
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/entries', portee: 'entries:write',
    resume: { fr: 'Créer une entrée (privée par défaut)', en: 'Create an entry (private by default)' },
    details: { fr: '`data` suit le schéma du type (composants `Data*`) : un écart est refusé (400 `invalid_data`).', en: '`data` follows the type’s schema (`Data*` components): a mismatch is refused (400 `invalid_data`).' },
    params: { cid: S.P.cid }, corps: S.B.creerEntree, reponse: { statut: 201, schema: S.Entree }, erreurs: [400, 401, 403, 404, 429], donnees: 'corps',
    traiter: (ctx, r) => {
      gardeEcritureMj(r, r.body);
      const e = entries.create(ctx, r.actor, r.body);
      return S.entree(lireEntree(ctx, r, e.id));
    },
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid/entries/:id', portee: 'read',
    resume: { fr: 'Une entrée, ses commentaires et ses liens', en: 'An entry, its comments and its links' },
    params: { cid: S.P.cid, id: S.P.id }, reponse: { statut: 200, schema: S.Entree }, erreurs: [401, 403, 404, 429], donnees: 'reponse',
    traiter: (ctx, r) => S.entree(lireEntree(ctx, r, r.params.id)),
  },
  {
    methode: 'PATCH', chemin: '/campaigns/:cid/entries/:id', portee: 'entries:write',
    resume: { fr: 'Modifier une entrée (titre, texte, données, épinglage)', en: 'Edit an entry (title, text, data, pin)' },
    details: { fr: '`ifVersion` (ou l’en-tête `If-Match`) refuse l’écriture si l’entrée a changé entre-temps (409 avec `current`).', en: '`ifVersion` (or the `If-Match` header) refuses the write if the entry changed meanwhile (409 with `current`).' },
    params: { cid: S.P.cid, id: S.P.id }, corps: S.B.modifierEntree, reponse: { statut: 200, schema: S.Entree }, erreurs: [400, 401, 403, 404, 409, 429], donnees: 'reponse',
    traiter: (ctx, r) => {
      lireEntree(ctx, r, r.params.id);
      const { ifVersion: _v, ...input } = r.body;
      entries.update(ctx, r.actor, r.params.id, input, { ifVersion: ifVersionDe(r) });
      return S.entree(lireEntree(ctx, r, r.params.id));
    },
  },
  {
    methode: 'DELETE', chemin: '/campaigns/:cid/entries/:id', portee: 'entries:write',
    resume: { fr: 'Mettre une entrée à la corbeille (30 jours pour la remettre)', en: 'Move an entry to the bin (30 days to restore it)' },
    params: { cid: S.P.cid, id: S.P.id }, reponse: { statut: 200, schema: S.Ok }, erreurs: [401, 403, 404, 429],
    traiter: (ctx, r) => { lireEntree(ctx, r, r.params.id); removeEntry(ctx, r.actor, r.params.id); return { ok: true }; },
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/entries/:id/visibility', portee: 'entries:write',
    resume: { fr: 'Changer qui peut lire une entrée (publier, rendre privée)', en: 'Change who can read an entry (publish, make private)' },
    params: { cid: S.P.cid, id: S.P.id }, corps: S.B.visibilite, reponse: { statut: 200, schema: S.Entree }, erreurs: [400, 401, 403, 404, 429], donnees: 'reponse',
    traiter: (ctx, r) => {
      const avant = lireEntree(ctx, r, r.params.id);
      gardeEcritureMj(r, { type: avant.type, visibility: r.body.visibility });
      entries.setVisibility(ctx, r.actor, r.params.id, r.body.visibility, r.body.acl, { collab: r.body.collab });
      return S.entree(lireEntree(ctx, r, r.params.id));
    },
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/entries/:id/comments', portee: 'entries:write',
    resume: { fr: 'Commenter une entrée', en: 'Comment on an entry' },
    params: { cid: S.P.cid, id: S.P.id }, corps: S.B.commentaire, reponse: { statut: 201, schema: S.Commentaire }, erreurs: [400, 401, 403, 404, 429],
    traiter: (ctx, r) => {
      lireEntree(ctx, r, r.params.id);
      const c = entries.addComment(ctx, r.actor, r.params.id, r.body.body);
      return { id: c.id, authorId: c.authorId ?? r.user.id, authorName: String(c.authorName ?? r.user.displayName), body: String(c.body ?? ''), createdAt: c.createdAt, mine: true };
    },
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid/search', portee: 'read',
    resume: { fr: 'Recherche plein texte (entrées, commentaires, personnages)', en: 'Full-text search (entries, comments, characters)' },
    details: { fr: 'Le même index que l’appli : chaque résultat est relu avec les droits du jeton.', en: 'The same index as the app: each result is checked again with the token’s rights.' },
    params: { cid: S.P.cid }, query: S.Q.search, reponse: { statut: 200, schema: S.Recherche }, erreurs: [400, 401, 403, 404, 429], donnees: 'reponse',
    traiter: (ctx, r) => {
      const out = search(ctx, r.actor, r.query.q, { limit: r.query.limit, types: r.query.types, regles: false });
      if (reduit(r)) {
        const cache = secretsParmi(ctx, r, (out.comments || []).map((c) => c.entryId));
        out.entries = sansSecretsListe(r, out.entries || []);
        out.comments = (out.comments || []).filter((c) => !cache.has(c.entryId));
      }
      return S.recherche(out);
    },
  },
  // ------------------------------------------------------------ personnages
  {
    methode: 'GET', chemin: '/campaigns/:cid/characters', portee: 'read',
    resume: { fr: 'Personnages, vus selon leur partage', en: 'Characters, seen according to their sharing' },
    params: { cid: S.P.cid }, query: S.Q.characters, reponse: { statut: 200, schema: S.ListePersonnages }, erreurs: [400, 401, 403, 404, 429],
    traiter: (ctx, r) => ({ items: characters.list(ctx, r.actor, r.query).map(S.personnage) }),
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid/characters/:id', portee: 'read',
    resume: { fr: 'Un personnage (fiche complète si le partage le permet)', en: 'A character (full sheet when its sharing allows it)' },
    params: { cid: S.P.cid, id: S.P.id }, reponse: { statut: 200, schema: S.Personnage }, erreurs: [401, 403, 404, 429],
    traiter: (ctx, r) => S.personnage(characters.get(ctx, r.actor, r.params.id)),
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/characters/:id/actions', portee: 'characters:write',
    resume: { fr: 'Geste de jeu sur un de ses personnages', en: 'Game action on one of your characters' },
    details: { fr: 'Les mêmes gestes que la fiche et le connecteur (dégâts, soins, sorts, repos…) ; les propositions du moteur (`offer`) ne sont jamais appliquées seules.', en: 'The same actions as the sheet and the connector (damage, healing, spells, rests…); engine suggestions (`offer`) are never applied by themselves.' },
    params: { cid: S.P.cid, id: S.P.id }, corps: S.B.action, reponse: { statut: 200, schema: S.ResultatAction }, erreurs: [400, 401, 403, 404, 409, 429],
    traiter: async (ctx, r) => S.resultatAction(await characters.applyAction(ctx, r.actor, r.params.id, r.body.action, r.body.args || {})),
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/characters/:id/undo', portee: 'characters:write',
    resume: { fr: 'Annuler le dernier geste sur un de ses personnages', en: 'Undo the last action on one of your characters' },
    params: { cid: S.P.cid, id: S.P.id }, reponse: { statut: 200, schema: S.ResultatAnnuler }, erreurs: [400, 401, 403, 404, 409, 429],
    traiter: (ctx, r) => {
      const u = characters.undo(ctx, r.actor, r.params.id);
      return { undone: u.undone && typeof u.undone === 'object' ? u.undone : null, character: S.personnage(u.character) };
    },
  },
  // ------------------------------------------------------------ table
  {
    methode: 'GET', chemin: '/campaigns/:cid/dice', portee: 'read',
    resume: { fr: 'Derniers jets lisibles', en: 'Latest readable rolls' },
    params: { cid: S.P.cid }, query: S.Q.dice, reponse: { statut: 200, schema: S.ListeJets }, erreurs: [400, 401, 403, 404, 429],
    traiter: (ctx, r) => ({ items: dice.recent(ctx, r.actor, { limit: r.query.limit ?? 30, mine: r.query.mine === '1' }).filter((x) => !reduit(r) || x.visibility !== 'gm').map(S.jet) }),
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/dice', portee: 'dice',
    resume: { fr: 'Lancer des dés (jet enregistré dans la campagne)', en: 'Roll dice (roll recorded in the campaign)' },
    params: { cid: S.P.cid }, corps: S.B.jet, reponse: { statut: 201, schema: S.Jet }, erreurs: [400, 401, 403, 404, 429],
    traiter: async (ctx, r) => {
      const out = await dice.roll(ctx, r.actor, { expr: r.body.expr, label: r.body.label || '', visibility: r.body.visibility || 'private', characterId: r.body.characterId || null, adv: !!r.body.adv, dis: !!r.body.dis });
      const lu = dice.recent(ctx, r.actor, { limit: 30, mine: true }).find((x) => x.id === out.id);
      if (!lu) throw notFound();
      return S.jet(lu);
    },
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid/combat', portee: 'read',
    resume: { fr: 'Combat en cours, projeté pour le lecteur', en: 'Current combat, projected for the reader' },
    params: { cid: S.P.cid }, reponse: { statut: 200, schema: S.Combat }, erreurs: [401, 403, 404, 429],
    traiter: (ctx, r) => S.combat(combatLu(r, combat.current(ctx, r.actor))),
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid/activity', portee: 'read',
    resume: { fr: 'Fil d’activité de la campagne (ce que le jeton peut lire)', en: 'Campaign activity feed (what the token can read)' },
    params: { cid: S.P.cid }, query: S.Q.activity, reponse: { statut: 200, schema: S.ListeActivite }, erreurs: [400, 401, 403, 404, 429],
    traiter: (ctx, r) => {
      const items = listActivity(ctx, r.actor, { limit: r.query.limit ?? 50, before: r.query.before });
      const cache = reduit(r) ? secretsParmi(ctx, r, items.map((a) => a.entryId)) : new Set();
      return { items: items.filter((a) => !cache.has(a.entryId) && !(reduit(r) && GM_ONLY_TYPES.includes(a.entryType))).map(S.activite) };
    },
  },
  {
    methode: 'GET', chemin: '/campaigns/:cid/roll-requests', portee: 'read',
    resume: { fr: 'Demandes de jet du MJ (celles qui visent le compte ; toutes pour le MJ)', en: 'GM roll requests (those aimed at the account; all of them for the GM)' },
    params: { cid: S.P.cid }, reponse: { statut: 200, schema: S.ListeDemandes }, erreurs: [401, 403, 404, 429],
    traiter: (ctx, r) => ({ items: rollrequests.list(ctx, r.actor).map(S.demandeJet) }),
  },
  {
    methode: 'POST', chemin: '/campaigns/:cid/roll-requests', portee: 'gm', mj: true,
    resume: { fr: 'Demander un jet aux joueurs (MJ)', en: 'Ask the players for a roll (GM)' },
    params: { cid: S.P.cid }, corps: S.B.demandeJet, reponse: { statut: 201, schema: S.DemandeJet }, erreurs: [400, 401, 403, 404, 429],
    traiter: (ctx, r) => S.demandeJet(rollrequests.create(ctx, r.actor, r.body)),
  },
];

/** Clé d'une route, comme dans la Forge : « GET /v1/campaigns/:cid/entries » (chemin relatif à /api). */
export const cleV1 = (route) => `${route.methode} /v1${route.chemin}`;
