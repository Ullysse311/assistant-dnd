// Temps réel v2 (2.13, BK1) : présence (qui est là, sur quel écran, qui écrit) et gestes en direct sur la carte (jeton
// déplacé pendant le geste, curseur du MJ s'il le choisit). Rien n'est stocké : l'état vit sur les connexions du hub
// (lib/events.js, une par onglet : ?tab=) et part en événements éphémères (ni numéro ni journal), calculés pour CHAQUE
// destinataire. Règles (le filtrage par les droits est absolu ; dans le doute, rien) :
// - l'écran de table et les invités ne reçoivent ni ne donnent de présence ni de geste ;
// - un écran n'est montré que s'il est d'une liste d'écrans communs (SHARED_VIEWS) ; s'il désigne une entrée (carte,
//   page du wiki, séance…), seulement à qui peut la lire, sinon l'écran entier est tu (un MJ sur une carte secrète est
//   « là », sans écran) ; les écrans du MJ (préparation, antre, écran du MJ…) ne sont jamais montrés ;
// - « … écrit » : seulement à qui peut lire l'entrée où l'on écrit ; une ligne pour le MJ (gm) : aux MJ seulement ;
// - jeton déplacé en direct : à qui voit toute la carte (MJ, auteur) ; aux autres seulement si le jeton leur est visible
//   ET que la carte n'a ni brouillard ni vision (la position pendant le geste pourrait traverser une zone cachée : ils
//   attendent le dépôt, l'événement « board » ordinaire), sauf les jetons de personnage, toujours montrés aux joueurs
//   (même règle que la projection du plateau) ; au plus LIVE_HZ positions par seconde et par personne ;
// - curseur : celui d'un membre qui l'a choisi (3.0, VP43 : aussi les joueurs, chacun à sa couleur ; le MJ ou l'auteur
//   de la carte comme avant), à qui peut lire la carte : un joueur ne pointe que ce qu'il voit, rien de caché ne part ;
// - 3.0 (VP43) : l'écran précis d'un MJ (l'entrée ou la fiche qu'il regarde) n'est jamais montré à un joueur, seulement
//   l'écran commun (« Combat », « Soirée ») ; le MJ voit qui regarde quoi (selon ce qu'il peut lire, c'est-à-dire tout).
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { assertReadEntry, canReadEntry } from '../lib/perms.js';
import { parseJson } from '../db/index.js';
import { boardFor } from './board.js';
import { fullMapView } from './cartes.js';

/** Écrans communs : les seuls dont le nom part vers les autres (le reste : « là », sans écran). */
export const SHARED_VIEWS = Object.freeze(['dashboard', 'accueil', 'session', 'combat', 'carte', 'wiki', 'e', 'des', 'fiche', 'sac', 'sorts', 'regles', 'chronologie',
  'quetes', 'butin', 'voyage', 'rumeurs', 'citations', 'activite', 'recherche', 'dispos', 'expeditions']);
/** « … écrit » s'éteint seul après ce délai sans nouvel avis (le client le renouvelle toutes les 3 s en écrivant). */
export const TYPING_MS = 6000;
/** Regroupement des envois de présence (une rafale de changements → un envoi par destinataire). */
export const PRESENCE_DELAY_MS = 250;
/** Gestes en direct : positions par seconde et par personne (les autres sont regroupées : la dernière part ensuite). */
export const LIVE_HZ = 12;
/** Avis de présence acceptés par personne et par campagne sur 10 s (au-delà : 429). */
export const PRESENCE_BURST = 40;

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const VIEW_RE = /^[a-z][a-z0-9-]{0,23}$/;
const num = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.round(Number(v) * 10000) / 10000 : NaN);
const isGuest = (a) => !a || a.display || a.role === 'guest' || a.readOnly;

/** État par contexte (un serveur, un hub) : minuteurs de regroupement, compteurs, gestes en attente. */
const states = new WeakMap();
function stateOf(ctx) {
  let s = states.get(ctx);
  if (!s) {
    s = { timers: new Map(), hits: new Map(), live: new Map() };
    states.set(ctx, s);
    // une connexion qui s'ouvre (premier envoi) ou se ferme (départ) : la présence de la campagne est renvoyée
    ctx.hub?.onConnections?.((cid) => schedule(ctx, cid));
  }
  return s;
}
/** Branche la présence sur le hub (appelé au chargement des routes). */
export function install(ctx) { stateOf(ctx); }

/** Compteur glissant simple : au plus `max` coups sur `ms` pour la clé. */
function allowHit(map, key, max, ms, t = Date.now()) {
  const arr = (map.get(key) || []).filter((x) => t - x < ms);
  if (arr.length >= max) { map.set(key, arr); return false; }
  arr.push(t); map.set(key, arr);
  if (map.size > 5000) for (const [k, v] of map) if (!v.length || t - v[v.length - 1] > ms) map.delete(k);
  return true;
}

/** Connexions de cet onglet (même personne, même ?tab=) dans la campagne. */
function tabConns(ctx, actor, tab) {
  return (ctx.hub?.connections(actor.campaignId) || []).filter((c) => c.actor.userId === actor.userId && c.tab && c.tab === tab);
}

/**
 * POST …/presence : l'onglet dit sur quel écran il est et s'il écrit. { tab, screen?: { view, id? } | null,
 * typing?: { id, gm? } | null }. Rend { ok, tabs } (tabs : connexions de cet onglet mises à jour ; 0 si le flux n'est
 * pas encore ouvert : le client renvoie son état à chaque « hello »).
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor @param {any} [body]
 */
export function update(ctx, actor, body = {}) {
  if (isGuest(actor)) throw forbidden('Un invité n’apparaît pas dans la présence.');
  /** @type {any} */
  const b = body && typeof body === 'object' ? body : {};
  const tab = String(b.tab ?? '');
  if (!/^[A-Za-z0-9_-]{4,24}$/.test(tab)) throw bad('Onglet invalide.');
  const s = stateOf(ctx);
  if (!allowHit(s.hits, `${actor.campaignId}:${actor.userId}`, PRESENCE_BURST, 10_000)) throw new AppError(429, 'rate_limited', 'Trop de requêtes. Patiente un instant.');
  /** @type {any} */
  const patch = {};
  if ('screen' in b) {
    const sc = b.screen;
    if (sc == null) patch.screen = null;
    else {
      const view = String(sc.view ?? '');
      if (!VIEW_RE.test(view)) throw bad('Écran invalide.');
      const id = sc.id == null || sc.id === '' ? null : String(sc.id);
      if (id !== null && !ID_RE.test(id)) throw bad('Écran invalide.');
      patch.screen = { view, ...(id ? { id } : {}) };
    }
  }
  if ('typing' in b) {
    const ty = b.typing;
    if (ty == null || ty === false) patch.typing = null;
    else {
      const id = String(ty.id ?? '');
      if (!ID_RE.test(id)) throw bad('Écran invalide.');
      patch.typing = { id, gm: !!ty.gm, until: Date.now() + TYPING_MS };
    }
  }
  const conns = tabConns(ctx, actor, tab);
  for (const c of conns) c.presence = { ...(c.presence || {}), ...patch };
  if (conns.length) {
    schedule(ctx, actor.campaignId);
    if (patch.typing) setTimeout(() => schedule(ctx, actor.campaignId), TYPING_MS + 50).unref?.();
  }
  return { ok: true, tabs: conns.length };
}

/** Programme un envoi de présence regroupé pour la campagne. */
export function schedule(ctx, cid) {
  const s = stateOf(ctx);
  if (!cid || s.timers.has(cid)) return;
  const t = setTimeout(() => { s.timers.delete(cid); try { flushPresence(ctx, cid); } catch (e) { ctx.log?.warn?.('présence', e?.message); } }, PRESENCE_DELAY_MS);
  t.unref?.();
  s.timers.set(cid, t);
}

/** Lisibilité d'une entrée pour un destinataire (mémorisée le temps d'un envoi). */
function readerOf(ctx) {
  const rows = new Map();
  const memo = new Map();
  const row = (id) => {
    if (!rows.has(id)) rows.set(id, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id) || null);
    return rows.get(id);
  };
  return {
    /** 'yes' | 'no' (entrée illisible ou effacée : on tait tout) | 'none' (pas une entrée) */
    entry(actor, id) {
      const k = `${actor.userId}:${id}`;
      if (!memo.has(k)) {
        const r = row(id);
        let v = 'none';
        if (r) { v = 'no'; try { if (!r.deleted_at && r.campaign_id === actor.campaignId) { assertReadEntry(ctx, actor, r); v = 'yes'; } } catch { v = 'no'; } }
        memo.set(k, v);
      }
      return memo.get(k);
    },
    character(actor, id) {
      const k = `c:${actor.campaignId}:${id}`;
      if (!memo.has(k)) memo.set(k, !!ctx.db.prepare('SELECT 1 FROM characters WHERE id = ? AND campaign_id = ?').get(id, actor.campaignId));
      return memo.get(k);
    },
  };
}

/** L'écran d'une connexion tel que `to` peut le voir, ou null. */
function screenFor(read, to, screen) {
  if (!screen || !SHARED_VIEWS.includes(screen.view)) return null;
  if (!screen.id) return { view: screen.view };
  if (screen.view === 'fiche' || screen.view === 'sac' || screen.view === 'sorts') return read.character(to, screen.id) ? { view: screen.view, id: screen.id } : { view: screen.view };
  const r = read.entry(to, screen.id);
  if (r === 'no') return null;
  return r === 'yes' ? { view: screen.view, id: screen.id } : { view: screen.view };
}

/**
 * Présence vue par `to` : [{ id, name, gm, tabs, screens: [{ view, id? }], typing: [entryId] }], sans lui-même, triée
 * par nom. Seules les connexions de membres (ni invité ni écran de table) comptent.
 */
export function viewFor(ctx, cid, to, read = readerOf(ctx), conns = ctx.hub?.connections(cid) || []) {
  const t = Date.now();
  /** @type {Map<string, any>} */
  const users = new Map();
  for (const c of conns) {
    const a = c.actor;
    if (isGuest(a) || a.userId === to.userId) continue;
    let u = users.get(a.userId);
    if (!u) { u = { id: a.userId, name: a.user?.display_name || a.user?.displayName || '', gm: !!a.isGm, tabs: 0, screens: [], typing: [] }; users.set(a.userId, u); }
    u.tabs++;
    const p = c.presence || {};
    let sc = screenFor(read, to, p.screen);
    // 3.0 (VP43) : ce que regarde le MJ (quelle entrée, quelle fiche) ne part jamais vers un joueur
    if (sc && sc.id && a.isGm && !to.isGm) sc = { view: sc.view };
    if (sc && !u.screens.some((x) => x.view === sc.view && x.id === sc.id)) u.screens.push(sc);
    const ty = p.typing;
    if (ty && ty.until > t && (!ty.gm || to.isGm) && read.entry(to, ty.id) === 'yes' && !u.typing.includes(ty.id)) u.typing.push(ty.id);
  }
  return [...users.values()].sort((x, y) => String(x.name).localeCompare(String(y.name)) || (x.id < y.id ? -1 : 1));
}

/** Envoie à chaque connexion de la campagne la présence qu'elle peut voir, si elle a changé depuis son dernier envoi. */
export function flushPresence(ctx, cid) {
  const conns = ctx.hub?.connections(cid) || [];
  const read = readerOf(ctx);
  const byUser = new Map();
  let n = 0;
  for (const c of conns) {
    if (isGuest(c.actor)) continue;
    // même personne, mêmes droits : une vue par personne
    let data = byUser.get(c.actor.userId);
    if (!data) { data = JSON.stringify({ users: viewFor(ctx, cid, c.actor, read, conns) }); byUser.set(c.actor.userId, data); }
    if (c.sent.presence === data) continue;
    c.sent.presence = data;
    if (ctx.hub.send(c, 'presence', JSON.parse(data))) n++;
  }
  return n;
}

// ------------------------------------------------------------ gestes en direct sur la carte

function mapOf(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  assertReadEntry(ctx, actor, row);
  if (row.type !== 'map') throw notFound('Élément introuvable.');
  return row;
}

/**
 * POST …/entries/:id/board/live : geste en direct sur le plateau d'une carte. { token?: { id, x, y }, cursor?: { x, y }
 * | null, end?: true }. token : un jeton que l'acteur peut déplacer (mêmes règles que « move »), pendant le geste ;
 * cursor : le curseur du MJ (ou de l'auteur de la carte) ; null l'efface. Rend { ok, sent } (sent : destinataires ;
 * 0 aussi quand la position attend la prochaine fenêtre : seule la dernière part).
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor @param {string} mapId @param {any} [body]
 */
export function live(ctx, actor, mapId, body = {}) {
  if (isGuest(actor)) throw forbidden('Un invité ne touche pas au plateau.');
  const row = mapOf(ctx, actor, mapId);
  /** @type {any} */
  const b = body && typeof body === 'object' ? body : {};
  const full = fullMapView(actor, row);
  const data = parseJson(row.data);
  /** @type {any} */
  const ev = { mapId: row.id, by: actor.userId };
  if (b.token != null) {
    const tk = b.token;
    const id = String(tk.id ?? '');
    const x = num(tk.x), y = num(tk.y);
    if (!ID_RE.test(id) || !Number.isFinite(x) || !Number.isFinite(y)) throw bad('Jeton invalide.');
    const token = (data.board?.tokens || []).find((t) => t && t.id === id);
    if (!token) throw notFound('Jeton introuvable.');
    // mêmes règles que l'opération « move » (shared/board.js) : MJ ou auteur ; sinon le jeton qu'il contrôle, si permis
    if (!full && !(data.board?.playersMove && token.ctrl && token.ctrl === actor.userId && !token.hidden)) throw forbidden('Tu ne peux déplacer que ton propre jeton, si le MJ le permet.');
    ev.token = { id, x, y, ...(b.end ? { end: true } : {}) };
  }
  if ('cursor' in b) {
    // 3.0 (VP43) : tout membre qui lit la carte peut montrer son curseur (relayé à qui peut la lire)
    const cu = b.cursor;
    if (cu == null) ev.cursor = null;
    else {
      const x = num(cu.x), y = num(cu.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw bad('Jeton invalide.');
      ev.cursor = { x, y };
    }
  }
  if (!ev.token && !('cursor' in ev)) throw bad('Jeton invalide.');
  return { ok: true, sent: queueLive(ctx, actor, row, ev) };
}

/** Limite de fréquence : une fenêtre par personne et par carte ; un geste trop tôt attend (le dernier gagne). */
function queueLive(ctx, actor, row, ev) {
  const s = stateOf(ctx);
  const key = `${row.id}:${actor.userId}`;
  const gap = 1000 / LIVE_HZ;
  const t = Date.now();
  const cur = s.live.get(key) || { at: 0, next: null, timer: null };
  s.live.set(key, cur);
  // la fin d'un geste ou l'effacement du curseur partent toujours (sinon un fantôme resterait chez les autres)
  const urgent = ev.token?.end || ev.cursor === null;
  if (!urgent && t - cur.at < gap) {
    cur.next = cur.next ? { ...cur.next, ...ev } : ev;
    if (!cur.timer) {
      cur.timer = setTimeout(() => {
        cur.timer = null;
        const nx = cur.next; cur.next = null;
        if (nx) { cur.at = Date.now(); try { relay(ctx, row.campaign_id, row.id, nx); } catch (e) { ctx.log?.warn?.('geste en direct', e?.message); } }
      }, gap - (t - cur.at));
      cur.timer.unref?.();
    }
    return 0;
  }
  if (cur.timer) { clearTimeout(cur.timer); cur.timer = null; }
  const merged = cur.next ? { ...cur.next, ...ev } : ev;
  cur.next = null; cur.at = t;
  if (s.live.size > 2000) for (const [k, v] of s.live) if (!v.timer && t - v.at > 60_000) s.live.delete(k);
  return relay(ctx, row.campaign_id, row.id, merged);
}

/** Jeton toujours montré aux joueurs quand il n'est pas caché (même règle que projectBoard). */
function always(data, id) {
  const t = (data.board?.tokens || []).find((x) => x && x.id === id);
  return !!t && (t.k === 'pc' || !!t.cr || !!t.fl);
}
/** Relaie un geste aux connexions qui ont le droit de le voir (relu à l'envoi : la carte a pu changer). */
function relay(ctx, cid, mapId, ev) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(mapId);
  if (!row) return 0;
  const data = parseJson(row.data);
  const masked = !!(data.fog?.on || data.board?.vision?.on);
  /** @type {Set<string>|null} */
  let shown = null; // jetons visibles des joueurs (une seule projection : elle est la même pour tous ceux qui ne voient pas tout)
  let n = 0;
  for (const c of ctx.hub?.connections(cid) || []) {
    const a = c.actor;
    if (isGuest(a) || a.userId === ev.by) continue;
    if (!canReadEntry(ctx, a, row)) continue;
    const full = fullMapView(a, row);
    /** @type {any} */
    const out = { mapId, by: ev.by };
    if (ev.token) {
      let ok = full;
      // jetons de personnage (pc, créature ou suivant d'un joueur) : montrés aux joueurs même sous le brouillard
      // (shared/board.js projectBoard) ; les autres, seulement sur une carte sans brouillard ni vision
      if (!ok && (!masked || always(data, ev.token.id))) {
        if (!shown) { try { shown = new Set(boardFor(ctx, a, row, data).tokens.map((t) => t.id)); } catch { shown = new Set(); } }
        ok = shown.has(ev.token.id);
      }
      if (ok) out.token = ev.token;
    }
    if ('cursor' in ev) out.cursor = ev.cursor;
    if (!out.token && !('cursor' in out)) continue;
    if (ctx.hub.send(c, 'live', out)) n++;
  }
  return n;
}
