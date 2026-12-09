// Connecteur Claude (3.1, lot 7, IA3) : fiches, entrées du wiki, règles et combat exposés comme ressources MCP
// (spécification 2025-11-25 : resources/list paginée, resources/templates/list, resources/read, resources/subscribe et
// unsubscribe, notifications/resources/updated et list_changed sur le flux GET de la connexion).
//
// Contrat de sécurité :
// - LIRE une ressource, c'est appeler l'outil correspondant (get_character, get_entry, srd_get, get_combat) avec l'acteur
//   du membre : même projection (fiche masquée, PV cachés, brouillard, fiches de règles masquées), mêmes refus (module
//   éteint, campagne quittée), même balisage du texte des membres (<member_content>). Une ressource ne contient donc rien
//   que l'outil ne rendrait pas ;
// - la LISTE ne montre que ce que les services listent pour le membre (entries.list, characters.list) ; une entrée dont le
//   titre est un morceau de texte libre (ligne du fil, sondage, citation, rumeur) n'y porte pas ce texte ;
// - un ABONNEMENT n'est pris que sur une ressource lisible ; à chaque avis du temps réel (hub.onPublish), le droit est
//   revérifié avec les droits d'aujourd'hui du membre (mêmes services) avant d'envoyer « mise à jour » ; s'il a disparu,
//   l'abonnement est coupé et le client reçoit seulement « la liste a changé » (jamais le contenu, jamais de quoi deviner).
import { McpError, ErrorCode, ListResourcesRequestSchema, ListResourceTemplatesRequestSchema, ReadResourceRequestSchema, SubscribeRequestSchema, UnsubscribeRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { actorFor } from '../lib/perms.js';
import { publicUser } from '../lib/auth.js';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import * as srd from '../services/srd.js';
import { etat, envoyer, fluxDe } from './connexions.js';
import { ressourcesUi, lireUi, estUi } from './apps.js';

export const SCHEMA = 'grimoire:';
/** Code « ressource introuvable » de la spécification 2025-11-25 (-32602 à partir de 2026-07-28). */
export const RESOURCE_NOT_FOUND = -32002;
export const TAILLE_PAGE = 50;
/** Abonnements au plus par connexion ; durée de vie d'abonnements sans flux ouvert. */
export const MAX_ABOS = 200;
export const ABOS_SANS_FLUX_MS = 3600_000;
/** Regroupement des avis d'une connexion (une rafale de gestes au combat = un avis par ressource). */
export const REGROUPER_MS = 150;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const REF_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;

/**
 * URI stable d'une ressource du Grimoire.
 * @param {{ cid: string, genre: 'characters'|'entries'|'rules'|'combat', id?: string, kind?: string }} r
 */
export function uriDe({ cid, genre, id, kind }) {
  const base = `grimoire://campaigns/${encodeURIComponent(cid)}`;
  if (genre === 'combat') return `${base}/combat`;
  if (genre === 'rules') return `${base}/rules/${encodeURIComponent(String(kind))}/${encodeURIComponent(String(id))}`;
  return `${base}/${genre}/${encodeURIComponent(String(id))}`;
}

/**
 * Lit une URI grimoire:// ; null si elle n'a pas une forme connue (identifiants vérifiés, genre de règle connu).
 * @param {string} uri
 * @returns {{ cid: string, genre: 'characters'|'entries'|'rules'|'combat', id?: string, kind?: string } | null}
 */
export function lireUri(uri) {
  if (typeof uri !== 'string' || uri.length > 400) return null;
  const m = /^grimoire:\/\/campaigns\/([^/?#]+)\/(characters|entries|rules|combat)(?:\/([^?#]*))?$/.exec(uri);
  if (!m) return null;
  let cid, rest;
  try { cid = decodeURIComponent(m[1]); rest = (m[3] ?? '').split('/').map(decodeURIComponent); } catch { return null; }
  if (!ID.test(cid)) return null;
  const genre = /** @type {'characters'|'entries'|'rules'|'combat'} */ (m[2]);
  if (genre === 'combat') return m[3] === undefined ? { cid, genre } : null;
  if (genre === 'rules') {
    if (rest.length !== 2 || !srd.KINDS.includes(rest[0]) || !REF_ID.test(rest[1])) return null;
    return { cid, genre, kind: rest[0], id: rest[1] };
  }
  if (rest.length !== 1 || !ID.test(rest[0])) return null;
  return { cid, genre, id: rest[0] };
}

/** Outil qui lit chaque genre de ressource (et ses arguments). */
/** @type {Readonly<Record<'characters'|'entries'|'rules'|'combat', (r: any) => [string, Record<string, any>]>>} */
export const OUTIL_DE = Object.freeze({
  characters: (r) => ['get_character', { character_id: r.id, campaign: r.cid }],
  entries: (r) => ['get_entry', { id: r.id, campaign: r.cid }],
  rules: (r) => ['srd_get', { kind: r.kind, id: r.id, campaign: r.cid }],
  combat: (r) => ['get_combat', { campaign: r.cid }],
});

/** Fonctions des outils d'un serveur construit (posées par tools.js) : la lecture d'une ressource passe par elles. */
export const OUTILS = new WeakMap();
/** Les fonctions des outils sont reconstruites au plus tard après ce délai (préférences du compte). */
export const OUTILS_MS = 5 * 60_000;

const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const dec = (s) => { try { const o = JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8')); return o && typeof o === 'object' ? o : null; } catch { return null; } };

/**
 * Lit une ressource avec l'outil correspondant (table des fonctions des outils) ; rend le texte, ou null si l'outil
 * refuse ou n'est pas offert.
 * @param {Map<string, (args: any, extra?: any) => Promise<any>>} outils @param {{ genre: string }} r @param {any} [extra]
 */
export async function lireAvec(outils, r, extra) {
  const [nom, args] = OUTIL_DE[/** @type {'characters'|'entries'|'rules'|'combat'} */ (r.genre)](r);
  const run = outils.get(nom);
  if (!run) return null; // outil non offert (module éteint dans toutes les campagnes)
  const out = await run(args, extra);
  if (!out || out.isError) return null;
  return (out.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n\n');
}

/**
 * Le membre peut-il (toujours) lire cette ressource ? Exactement le chemin de la lecture : l'outil, avec ses droits
 * d'aujourd'hui (rôle, MJ invité, modules, campagne quittée) ; compte désactivé ou supprimé : non.
 * @param {any} ctx @param {any} abo abonnements d'une connexion @param {{ cid: string, genre: string, id?: string, kind?: string }} r
 */
export async function lisible(ctx, abo, r) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(abo.userId);
  if (!row || row.disabled || row.deleted_at) return false;
  const E = etat(ctx);
  if (!abo.outils || Date.now() - abo.outilsAt > OUTILS_MS) {
    if (!E.construire) return false;
    abo.outils = OUTILS.get(E.construire(publicUser(row))) || null;
    abo.outilsAt = Date.now();
  }
  if (!abo.outils) return false;
  try { return (await lireAvec(abo.outils, r)) != null; } catch { return false; }
}

/**
 * Enregistre les ressources sur le serveur MCP d'une requête. construire(user) : un serveur MCP pour ce compte (sa table
 * des outils sert à revérifier les droits d'un abonnement hors requête) ; libres : types dont le titre est un texte libre.
 * @param {{ ctx: any, server: any, user: any, lang: string, conn: any, outils: Map<string, (args: any, extra?: any) => Promise<any>>, myCampaigns: () => any[], typeL: (t: string) => string, visL: (v: string) => string, libres: Set<string>, construire: (user: any) => any }} B
 */
export function registerRessources(B) {
  const { ctx, server, user, lang, conn, outils, myCampaigns } = B;
  OUTILS.set(server, outils);
  const E0 = etat(ctx);
  E0.construire ??= B.construire;
  const en = lang === 'en';
  const L = (fr, eng) => (en ? eng : fr);
  const introuvable = (uri) => new McpError(RESOURCE_NOT_FOUND, L(`Ressource introuvable : ${uri}`, `Resource not found: ${uri}`), { uri });
  server.server.registerCapabilities({ resources: { subscribe: true, listChanged: true } });

  // ---------------------------------------------------------------- liste (paginée)
  /** Une page de ressources lisibles : vues MCP Apps d'abord, puis par campagne : combat, personnages, entrées. */
  function page(cursor) {
    const cur = cursor ? dec(cursor) : { c: 0, s: 'ui' };
    if (!cur || typeof cur.c !== 'number') throw new McpError(ErrorCode.InvalidParams, L('Curseur illisible.', 'Invalid cursor.'));
    const out = [];
    let { c, s, k } = cur;
    if (s === 'ui') { out.push(...ressourcesUi(lang)); s = 'combat'; c = 0; }
    const camps = myCampaigns();
    while (c < camps.length && out.length < TAILLE_PAGE) {
      const camp = camps[c];
      let actor = null;
      try { actor = actorFor(ctx, user, camp.id); } catch { actor = null; }
      if (!actor) { c++; s = 'combat'; k = undefined; continue; }
      const sur = L(` — campagne ${camp.name}`, ` — campaign ${camp.name}`);
      if (s === 'combat') {
        out.push({ uri: uriDe({ cid: camp.id, genre: 'combat' }), name: `combat-${camp.id}`, title: L(`Combat en cours — ${camp.name}`, `Current combat — ${camp.name}`), description: L('Ordre d’initiative et état des combattants tels que tu les vois (comme get_combat).', 'Initiative order and combatants as you see them (like get_combat).'), mimeType: 'text/markdown' });
        s = 'characters';
      }
      if (s === 'characters') {
        let list = [];
        try { list = characters.list(ctx, actor, {}); } catch { list = []; }
        for (const x of list) out.push({ uri: uriDe({ cid: camp.id, genre: 'characters', id: x.id }), name: `character-${x.id}`, title: x.name, description: `${L('Personnage', 'Character')}${x.mine ? L(' (à toi)', ' (yours)') : ''}${sur}`, mimeType: 'text/markdown' });
        s = 'entries'; k = undefined;
      }
      if (s === 'entries') {
        let r = { items: [], next: null };
        try { r = entries.list(ctx, actor, { sort: 'created', limit: Math.max(1, TAILLE_PAGE - out.length), cursor: k, full: false }); } catch { r = { items: [], next: null }; }
        for (const e of r.items) {
          const titre = B.libres.has(e.type) ? `${B.typeL(e.type)} ${e.id}` : (e.title || B.typeL(e.type));
          out.push({ uri: uriDe({ cid: camp.id, genre: 'entries', id: e.id }), name: `entry-${e.id}`, title: titre, description: `${B.typeL(e.type)} · ${B.visL(e.visibility)}${sur}`, mimeType: 'text/markdown', ...(e.updatedAt ? { annotations: { lastModified: e.updatedAt } } : {}) });
        }
        if (r.next) { k = r.next; break; }
        c++; s = 'combat'; k = undefined;
      }
    }
    const fini = c >= camps.length;
    return { resources: out, ...(fini ? {} : { nextCursor: enc({ c, s, k }) }) };
  }
  server.server.setRequestHandler(ListResourcesRequestSchema, async (req) => page(req.params?.cursor));

  server.server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
    resourceTemplates: [
      { uriTemplate: 'grimoire://campaigns/{campaign}/characters/{id}', name: 'character', title: L('Fiche de personnage', 'Character sheet'), description: L('Comme get_character : la fiche telle que tu la vois.', 'Like get_character: the sheet as you see it.'), mimeType: 'text/markdown' },
      { uriTemplate: 'grimoire://campaigns/{campaign}/entries/{id}', name: 'entry', title: L('Entrée du wiki', 'Wiki entry'), description: L('Comme get_entry : une entrée lisible, avec ses commentaires.', 'Like get_entry: a readable entry, with its comments.'), mimeType: 'text/markdown' },
      { uriTemplate: 'grimoire://campaigns/{campaign}/rules/{kind}/{id}', name: 'rule', title: L('Fiche de règles', 'Rules entry'), description: L(`Comme srd_get, dans la version de règles de la campagne ; genres : ${srd.KINDS.join(', ')}.`, `Like srd_get, in the campaign's rules version; kinds: ${srd.KINDS.join(', ')}.`), mimeType: 'text/markdown' },
      { uriTemplate: 'grimoire://campaigns/{campaign}/combat', name: 'combat', title: L('Combat en cours', 'Current combat'), description: L('Comme get_combat.', 'Like get_combat.'), mimeType: 'text/markdown' },
    ],
  }));

  // ---------------------------------------------------------------- lecture : l'outil lui-même
  const lire = (r, extra) => lireAvec(outils, r, extra);
  server.server.setRequestHandler(ReadResourceRequestSchema, async (req, extra) => {
    const uri = String(req.params?.uri || '');
    if (estUi(uri)) {
      const c = await lireUi(ctx, uri);
      if (!c) throw introuvable(uri);
      return { contents: [c] };
    }
    const r = lireUri(uri);
    if (!r) throw introuvable(uri);
    const text = await lire(r, extra);
    if (text == null) throw introuvable(uri);
    return { contents: [{ uri, mimeType: 'text/markdown', text }] };
  });

  // ---------------------------------------------------------------- abonnements
  server.server.setRequestHandler(SubscribeRequestSchema, async (req, extra) => {
    const uri = String(req.params?.uri || '');
    const r = lireUri(uri);
    if (!r || !conn?.cle) throw introuvable(uri);
    // seulement une ressource lisible maintenant (même chemin que la lecture)
    if ((await lire(r, extra)) == null) throw introuvable(uri);
    const E = etat(ctx);
    const abo = E.abos.get(conn.cle) || { userId: user.id, uris: new Map(), vu: Date.now(), attente: new Set(), minuterie: null, outils: null, outilsAt: 0 };
    if (!abo.uris.has(uri) && abo.uris.size >= MAX_ABOS) throw new McpError(ErrorCode.InvalidParams, L(`Trop d’abonnements (${MAX_ABOS} au plus).`, `Too many subscriptions (${MAX_ABOS} at most).`));
    abo.uris.set(uri, r);
    abo.vu = Date.now();
    E.abos.set(conn.cle, abo);
    ecouter(ctx);
    return {};
  });
  server.server.setRequestHandler(UnsubscribeRequestSchema, async (req) => {
    const uri = String(req.params?.uri || '');
    const abo = conn?.cle ? etat(ctx).abos.get(conn.cle) : null;
    if (abo) { abo.uris.delete(uri); if (!abo.uris.size) etat(ctx).abos.delete(conn.cle); }
    return {};
  });
}

// ---------------------------------------------------------------- avis du temps réel → abonnements

/** Installe (une fois par serveur) l'écoute des publications du temps réel. @param {any} ctx */
export function ecouter(ctx) {
  const E = etat(ctx);
  if (E.ecouteur || !ctx.hub?.onPublish) return;
  E.ecouteur = ctx.hub.onPublish((cid, avis) => { try { surAvis(ctx, cid, avis); } catch (e) { ctx.log?.warn?.('MCP abonnements', e?.message || e); } });
}

/**
 * Ressources touchées par un avis du temps réel, dans une campagne : (uri → genre) ; `tout` : toutes celles de la
 * campagne sont à revérifier (réglages, modules, rôle d'un membre).
 * @param {any} ctx @param {string} cid @param {{ kind?: string, id?: string, type?: string }} avis
 * @returns {{ uris: Set<string>, regles: boolean, tout: boolean, membre: string|null }}
 */
export function touchees(ctx, cid, avis) {
  const uris = new Set();
  const out = { uris, regles: false, tout: false, membre: null };
  const id = typeof avis?.id === 'string' && ID.test(avis.id) ? avis.id : null;
  switch (avis?.kind) {
    case 'entry':
      if (id) {
        uris.add(uriDe({ cid, genre: 'entries', id }));
        // une ligne du fil, un enfant ou un commentaire touche aussi sa soirée ou son parent (montrés par get_entry)
        const row = ctx.db.prepare('SELECT parent_id, session_id FROM entries WHERE id = ?').get(id);
        for (const p of [row?.parent_id, row?.session_id]) if (p && ID.test(p)) uris.add(uriDe({ cid, genre: 'entries', id: p }));
      }
      break;
    case 'character':
      if (id) uris.add(uriDe({ cid, genre: 'characters', id }));
      uris.add(uriDe({ cid, genre: 'combat' })); // PV et états d'un personnage au combat
      break;
    case 'combat': uris.add(uriDe({ cid, genre: 'combat' })); break;
    case 'homebrew': out.regles = true; break;
    case 'campaign': out.tout = true; break; // réglages : modules, fiches masquées, statistiques des monstres
    case 'member': out.membre = id; break;
    default: break;
  }
  return out;
}

/** @param {any} ctx @param {string} cid @param {any} avis */
function surAvis(ctx, cid, avis) {
  const E = etat(ctx);
  if (!E.abos.size) return;
  const t = touchees(ctx, cid, avis);
  const maintenant = Date.now();
  for (const [cle, abo] of [...E.abos]) {
    const flux = fluxDe(ctx, cle).length;
    if (flux) abo.vu = maintenant;
    else if (maintenant - abo.vu > ABOS_SANS_FLUX_MS) { E.abos.delete(cle); continue; }
    // réglages de la campagne ou rôle du membre changés : les outils offerts sont reconstruits avant de revérifier
    if (t.tout || (t.membre && t.membre === abo.userId)) abo.outils = null;
    for (const [uri, r] of abo.uris) {
      if (r.cid !== cid) continue;
      if (t.tout || (t.membre && t.membre === abo.userId) || t.uris.has(uri) || (t.regles && r.genre === 'rules')) abo.attente.add(uri);
    }
    if (abo.attente.size && !abo.minuterie) {
      abo.minuterie = setTimeout(() => { abo.minuterie = null; vider(ctx, cle, abo).catch((e) => ctx.log?.warn?.('MCP abonnements', e?.message || e)); }, REGROUPER_MS);
      abo.minuterie.unref?.();
    }
  }
}

/** Revérifie le droit puis envoie les avis en attente d'une connexion. @param {any} ctx @param {string} cle @param {any} abo */
export async function vider(ctx, cle, abo) {
  if (ctx.mcpEtat?.ferme) return;
  const uris = [...abo.attente];
  abo.attente.clear();
  let coupe = false;
  for (const uri of uris) {
    const r = abo.uris.get(uri);
    if (!r) continue;
    if (await lisible(ctx, abo, r)) envoyer(ctx, cle, { method: 'notifications/resources/updated', params: { uri } });
    else { abo.uris.delete(uri); coupe = true; }
  }
  if (coupe) envoyer(ctx, cle, { method: 'notifications/resources/list_changed' });
  if (!abo.uris.size) etat(ctx).abos.delete(cle);
}
