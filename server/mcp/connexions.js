// Connecteur Claude (3.1, lot 7, chantier mcp-apps-ressources) : ce que le serveur MCP sans état retient d'une connexion,
// en mémoire seulement (un seul processus, comme la carte X ou les défis de la double authentification).
//
// Une « connexion » est un compte + une famille de jetons OAuth (req.mcpAuth.family : stable à travers le
// renouvellement des jetons, propre à un client relié par ce compte). Le serveur ne garde aucune session MCP ; il retient
// seulement, pour chaque connexion :
// - les capacités annoncées par le client à son `initialize` (élicitation, MCP Apps) : le serveur sans état ne les voit
//   plus aux requêtes suivantes (spécification 2025-11-25) ; une requête peut aussi les porter elle-même dans
//   `_meta["io.modelcontextprotocol/clientCapabilities"]` (forme de la spécification 2026-07-28), qui prime ;
// - les questions posées au client pendant un outil (élicitation, `elicitation/create`) qui attendent sa réponse : le
//   client répond par un nouveau POST, remis à l'appel en attente SEULEMENT s'il vient du même compte et de la même
//   famille de jetons (la réponse d'un autre est ignorée, sans rien dire de son existence) ;
// - les flux GET /mcp ouverts (avis des abonnements aux ressources, voir ressources.js), revérifiés au ping : jeton
//   révoqué ou expiré, compte désactivé → le flux se ferme.
// Après un redémarrage, tout est oublié : le client se réinitialise ou repasse au comportement sans question (repli).
import crypto from 'node:crypto';
import { SUPPORTED_PROTOCOL_VERSIONS, LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';

/** Connexions retenues au plus (les plus anciennes sont oubliées). */
export const MAX_CONNEXIONS = 5000;
/** Flux GET ouverts au plus par connexion (le plus ancien cède sa place) et en tout. */
export const MAX_FLUX_CONNEXION = 3;
export const MAX_FLUX = 1000;
/** Ping des flux (et revérification du jeton). */
export const PING_MS = 25_000;
/** Question au client : délai de réponse (une personne lit et choisit). */
export const DELAI_QUESTION_MS = 5 * 60_000;
/** Extension MCP Apps (spécification 2026-01-26). */
export const EXT_UI = 'io.modelcontextprotocol/ui';
export const MIME_APP = 'text/html;profile=mcp-app';

/**
 * @typedef {{ caps: any, version: string, at: number }} Connexion
 * @typedef {{ res: any, cle: string, userId: string, tokenHash: string, depuis: number, verifier?: () => boolean }} Flux
 * @typedef {{ transport: any, id: string|number, cle: string, at: number }} Attente
 * @typedef {{ caps: Map<string, Connexion>, attente: Map<string, Attente>, flux: Map<string, Set<Flux>>, abos: Map<string, any>, ping: any, ferme: boolean, ecouteur: any, construire?: (user: any) => any }} EtatMcp
 */

/** État du connecteur pour ce serveur (créé à la demande ; ctx.hub.closeAll le ferme). @param {any} ctx @returns {EtatMcp} */
export function etat(ctx) {
  if (ctx.mcpEtat) return ctx.mcpEtat;
  /** @type {EtatMcp} */
  const E = { caps: new Map(), attente: new Map(), flux: new Map(), abos: new Map(), ping: null, ferme: false, ecouteur: null };
  ctx.mcpEtat = E;
  // tous les arrêts (serveur, tests, relais d'une mise à jour sans coupure) passent par ctx.hub.closeAll : les flux du
  // connecteur se ferment avec ceux de l'appli (sinon server.close attendrait leur fin)
  const hub = ctx.hub;
  if (hub && typeof hub.closeAll === 'function' && !hub.__mcpFerme) {
    const avant = hub.closeAll.bind(hub);
    hub.closeAll = () => { fermerTout(ctx); avant(); };
    hub.__mcpFerme = true;
  }
  return E;
}

/** Clé d'une connexion : compte + famille de jetons OAuth. @param {string} userId @param {string|null|undefined} family */
export const cleDe = (userId, family) => `${userId}:${family || '-'}`;

/**
 * Capacités du client, normalisées comme le SDK : une élicitation `{}` vaut `{ form: {} }` (spécification 2025-11-25).
 * @param {any} caps
 */
export function normaliser(caps) {
  if (!caps || typeof caps !== 'object' || Array.isArray(caps)) return {};
  const out = { ...caps };
  const el = caps.elicitation;
  if (el && typeof el === 'object' && !Array.isArray(el)) out.elicitation = Object.keys(el).length ? { ...el } : { form: {} };
  else delete out.elicitation;
  return out;
}

/** Retient les capacités annoncées par un `initialize`. @param {any} ctx @param {string} cle @param {any} params */
export function noterInitialize(ctx, cle, params) {
  const E = etat(ctx);
  const v = typeof params?.protocolVersion === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : LATEST_PROTOCOL_VERSION;
  E.caps.delete(cle);
  E.caps.set(cle, { caps: normaliser(params?.capabilities), version: v, at: Date.now() });
  while (E.caps.size > MAX_CONNEXIONS) E.caps.delete(/** @type {string} */ (E.caps.keys().next().value));
}

/**
 * Ce que le serveur sait du client pour CETTE requête : capacités (celles de la requête d'abord, sinon celles de
 * l'initialize de la connexion) et version du protocole (en-tête Mcp-Protocol-Version, sinon celle de l'initialize).
 * @param {any} ctx @param {string} cle @param {any} message @param {string|undefined} [enTeteVersion]
 * @returns {{ caps: any, version: string|null, connue: boolean }}
 */
export function client(ctx, cle, message, enTeteVersion) {
  const E = etat(ctx);
  const rec = E.caps.get(cle);
  const meta = message?.params?._meta?.['io.modelcontextprotocol/clientCapabilities'];
  const caps = meta && typeof meta === 'object' ? normaliser(meta) : rec?.caps || null;
  const version = typeof enTeteVersion === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(enTeteVersion) ? enTeteVersion : rec?.version || null;
  return { caps: caps || {}, version, connue: !!caps };
}

/** Le client sait-il répondre à une question en formulaire ? @param {any} caps */
export const peutDemander = (caps) => !!caps?.elicitation?.form;

// ------------------------------------------------------------------------------------------------ questions en attente

/**
 * Suit les requêtes que le serveur envoie au client pendant un appel (élicitation) : chacune reçoit un identifiant
 * JSON-RPC unique au serveur (au lieu du compteur 0, 1, 2… de chaque instance), noté avec la connexion qui l'a posée.
 * @param {any} ctx @param {any} transport @param {string} cle
 */
export function suivreRequetes(ctx, transport, cle) {
  const E = etat(ctx);
  const send = transport.send.bind(transport);
  /** @type {Set<string>} */
  const miens = new Set();
  transport.send = async (/** @type {any} */ message, /** @type {any} */ options) => {
    if (message && typeof message.method === 'string' && message.id !== undefined && message.id !== null) {
      const jeton = `q_${crypto.randomBytes(15).toString('base64url')}`;
      E.attente.set(jeton, { transport, id: message.id, cle, at: Date.now() });
      miens.add(jeton);
      return send({ ...message, id: jeton }, options);
    }
    return send(message, options);
  };
  return () => { for (const j of miens) E.attente.delete(j); miens.clear(); };
}

/** Le corps n'est fait que de réponses JSON-RPC (le client répond à une question du serveur). @param {any} body */
export function queReponses(body) {
  const list = Array.isArray(body) ? body : [body];
  return list.length > 0 && list.every((m) => m && typeof m === 'object' && m.jsonrpc === '2.0' && m.method === undefined && m.id !== undefined && ('result' in m || 'error' in m));
}

/**
 * Remet les réponses du client aux appels en attente de la même connexion ; les autres sont ignorées.
 * @param {any} ctx @param {any} body @param {string} cle @returns {number} réponses remises
 */
export function remettreReponses(ctx, body, cle) {
  const E = etat(ctx);
  let n = 0;
  for (const m of Array.isArray(body) ? body : [body]) {
    const a = typeof m?.id === 'string' ? E.attente.get(m.id) : undefined;
    if (!a || a.cle !== cle) continue;
    E.attente.delete(m.id);
    try { a.transport.onmessage?.({ ...m, id: a.id }); n++; } catch { /* appel déjà fini */ }
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ flux GET (avis)

const sse = (message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`;

/**
 * Ouvre le flux d'avis d'une connexion (GET /mcp, Accept: text/event-stream). verifier() est rappelé au ping : faux →
 * le flux se ferme (jeton révoqué ou expiré, compte désactivé).
 * @param {any} ctx @param {any} req @param {any} res @param {{ cle: string, userId: string, tokenHash: string, verifier: () => boolean }} o
 */
export function ouvrirFlux(ctx, req, res, { cle, userId, tokenHash, verifier }) {
  const E = etat(ctx);
  res.status(200);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  res.write(': grimoire\n\n');
  if (!E.flux.has(cle)) E.flux.set(cle, new Set());
  const set = /** @type {Set<Flux>} */ (E.flux.get(cle));
  for (const old of [...set].slice(0, Math.max(0, set.size - MAX_FLUX_CONNEXION + 1))) fermerFlux(E, old);
  let total = 0;
  for (const s of E.flux.values()) total += s.size;
  if (total >= MAX_FLUX) { // plafond du serveur : le flux le plus ancien de tous cède sa place
    let plusVieux = null;
    for (const s of E.flux.values()) for (const f of s) if (!plusVieux || f.depuis < plusVieux.depuis) plusVieux = f;
    if (plusVieux) fermerFlux(E, plusVieux);
  }
  /** @type {Flux & { verifier: () => boolean }} */
  const f = { res, cle, userId, tokenHash, depuis: Date.now(), verifier };
  set.add(f);
  const fin = () => { const s = E.flux.get(cle); if (s) { s.delete(f); if (!s.size) E.flux.delete(cle); } };
  req.on('close', fin);
  res.on('close', fin);
  if (!E.ping) {
    E.ping = setInterval(() => pingTous(ctx), PING_MS);
    E.ping.unref?.();
  }
  return f;
}

/** @param {EtatMcp} E @param {any} f */
function fermerFlux(E, f) {
  const s = E.flux.get(f.cle);
  if (s) { s.delete(f); if (!s.size) E.flux.delete(f.cle); }
  try { f.res.end(); } catch { /* déjà fermé */ }
}

/** @param {any} ctx */
export function pingTous(ctx) {
  const E = etat(ctx);
  for (const s of [...E.flux.values()]) for (const f of [...s]) {
    let ok = false;
    try { ok = f.verifier(); } catch { ok = false; }
    if (!ok) { fermerFlux(E, f); continue; }
    try { f.res.write(': ping\n\n'); } catch { fermerFlux(E, f); }
  }
  // questions restées sans réponse (appel coupé) : oubliées après le délai
  const vieux = Date.now() - DELAI_QUESTION_MS - 60_000;
  for (const [k, a] of E.attente) if (a.at < vieux) E.attente.delete(k);
}

/** Flux ouverts d'une connexion. @param {any} ctx @param {string} cle */
export const fluxDe = (ctx, cle) => [...(etat(ctx).flux.get(cle) || [])];

/**
 * Envoie un avis JSON-RPC sur les flux de la connexion ; rend le nombre de flux atteints.
 * @param {any} ctx @param {string} cle @param {{ method: string, params?: any }} avis
 */
export function envoyer(ctx, cle, avis) {
  let n = 0;
  const data = sse({ jsonrpc: '2.0', ...avis });
  for (const f of fluxDe(ctx, cle)) { try { f.res.write(data); n++; } catch { /* fermé */ } }
  return n;
}

/** Ferme tous les flux et oublie tout (arrêt du serveur). @param {any} ctx */
export function fermerTout(ctx) {
  const E = ctx.mcpEtat;
  if (!E) return;
  E.ferme = true;
  if (E.ping) { clearInterval(E.ping); E.ping = null; }
  for (const s of [...E.flux.values()]) for (const f of [...s]) fermerFlux(E, f);
  E.flux.clear();
  E.attente.clear();
  E.abos.clear();
  try { E.ecouteur?.(); } catch { /* */ }
  E.ecouteur = null;
}
