// Musique de la table (4.0, chantier musique) : ce que le MJ fait jouer pour sa campagne.
//
// - Spotify (le compte lié du MJ qui agit, services/spotify.js : seul le propriétaire d'un compte le pilote) : régie de
//   lecture sur ses appareils Spotify Connect (télé, enceinte : lecture, pause, suivant, précédent, volume, choix de
//   l'appareil), playlist de la campagne (créée sur son compte ou choisie parmi les siennes ; une par MJ et par
//   campagne, table music_playlists), recherche (10 résultats) et ajout de morceaux.
// - YouTube sur l'écran de table : le MJ colle un lien (vidéo ou playlist) ; l'écran l'affiche dans un cadre visible
//   (youtube-nocookie.com, coin réglable, au moins 200 × 200) et la régie le pilote (lecture, pause, volume).
// - Un seul son à la fois (règles de Spotify : pas de mélange) : quand Spotify ou YouTube part depuis le Grimoire,
//   l'ambiance sonore du Grimoire s'arrête (fondu) et l'autre source se met en pause ; quand une ambiance part (geste du
//   MJ, scène, combat), YouTube et Spotify lancés d'ici se mettent en pause (install : écoute des avis « ambiance »).
// - Scènes (shared/scenes.js, `music`) : quand une scène commence, sa musique part toute seule si le MJ l'a voulu
//   (`auto`), sur le compte Spotify du MJ qui a lancé la scène.
// État par campagne (`durable_state`, scope « musique », 12 heures après le dernier geste ; recopié en mémoire) :
// { seq, at, yt: { key, video, list, title, corner, playing, volume, at } | null, spotify: { by, playing, at } | null }.
// Rattaché au module « Ambiance sonore » (éteint : rien de tout cela). Avis temps réel { kind: 'musique' } aux MJ, et
// aux écrans de table pour YouTube (l'écran relit GET /display/:token/musique : ni nom ni titre, seulement la vidéo).
// 4.3 (table-joueurs-complete) : dans une campagne tenue par les joueurs, un organisateur (geste `son` de
// shared/tenue.js) mène la musique comme un MJ : YouTube sur l'écran de table, Spotify sur son propre compte lié (jamais
// celui d'un autre). La musique d'une scène reste au MJ (plan de session).
import { AppError, bad, forbidden } from '../lib/errors.js';
import { int, oneOf, str } from '../lib/validate.js';
import { now } from '../lib/ids.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import { isArchived } from '../lib/archived.js';
import { lireEtat, ecrireEtat } from '../lib/taches.js';
import { appel, compteDe, disponible, erreur } from './spotify.js';
import * as ambiance from './ambiance.js';
import { resolve as resolveDisplay } from './display.js';
import { assertTientTable, audienceCommeMj } from '../lib/perms.js';
import {
  MUSIC, CORNERS, SPOTIFY_ACTIONS, YT_ACTIONS, parseSpotify, parseYoutube, cleanMusic, cleanTitle, cleanCorner, cleanVolume,
  playerView, deviceView, playlistView, trackView, musicLink,
} from '../../shared/musique.js';

export const MODULE = 'ambiance';
const SCOPE = 'musique';
const IDLE_MS = 12 * 3600e3;
const DEVICE_RE = /^[A-Za-z0-9_-]{1,100}$/;
const PLAYLIST_RE = /^[A-Za-z0-9]{22}$/;

const guard = (ctx, actor) => {
  if (!actor || actor.display) throw forbidden('Réservé au MJ.');
  assertTientTable(ctx, actor, 'son'); // MJ, ou organisateur d'une campagne entre joueurs (4.3)
  assertModule(ctx, actor, MODULE);
};
const allowed = (ctx, cid) => moduleOn(ctx, cid, MODULE) && !isArchived(ctx, cid);
const noPlaylist = () => new AppError(409, 'music_no_playlist', 'Choisis d’abord la playlist de la campagne.');

// ------------------------------------------------------------ état par campagne
const lives = (ctx) => { if (!ctx.musiqueLive) ctx.musiqueLive = new Map(); return ctx.musiqueLive; };
const vide = () => ({ seq: 0, at: null, yt: null, spotify: null });
function liveOf(ctx, cid) {
  const m = lives(ctx);
  let s = m.get(cid);
  if (!s) { try { s = lireEtat(ctx, SCOPE, cid); } catch { s = null; } if (s) m.set(cid, s); }
  if (s && s.at && Date.now() - Date.parse(s.at) > IDLE_MS) { m.delete(cid); s = null; }
  return s || vide();
}
function save(ctx, cid, s) {
  const next = { ...s, seq: (s.seq || 0) + 1, at: now() };
  lives(ctx).set(cid, next);
  try { ecrireEtat(ctx, SCOPE, cid, next, { expiresAt: Date.now() + IDLE_MS }); } catch (e) { ctx.log?.warn?.('musique', e?.message); }
  return next;
}
/** Avis aux MJ et aux organisateurs (et aux écrans de table quand YouTube change). */
const publish = (ctx, cid, action, { screens = false } = {}) => { const aud = audienceCommeMj(ctx, cid, 'son'); ctx.hub?.publish(cid, { kind: 'musique', action }, (a) => (a.display ? screens : aud(a))); };

/** L'ambiance du Grimoire s'arrête (fondu) : Spotify ou YouTube prend la place, jamais de mélange. */
function silenceAmbiance(ctx, actor) {
  try { if (ambiance.currentOf(ctx, actor.campaignId).current) ambiance.command(ctx, actor, { action: 'stop' }); } catch (e) { ctx.log?.warn?.('musique', e?.message || String(e)); }
}
/** Spotify lancé d'ici se met en pause (sur le compte qui l'a lancé), sans attendre. */
function pauseSpotify(ctx, cid, s) {
  if (!s.spotify?.playing) return s;
  const by = s.spotify.by;
  appel(ctx, by, 'PUT', '/me/player/pause').catch((e) => ctx.log?.info?.('musique', `pause Spotify : ${e?.code || e?.message}`));
  return { ...s, spotify: { ...s.spotify, playing: false, at: now() } };
}

// ------------------------------------------------------------ vues
const playlistRow = (ctx, cid, uid) => ctx.db.prepare('SELECT * FROM music_playlists WHERE campaign_id = ? AND user_id = ?').get(cid, uid);
const playlistOut = (r) => (r ? { id: r.playlist_id, name: r.name, uri: `spotify:playlist:${r.playlist_id}`, url: `https://open.spotify.com/playlist/${r.playlist_id}`, createdHere: !!r.created_here } : null);
const ytOut = (y) => (y ? { key: y.key, video: y.video, list: y.list, title: y.title || '', corner: y.corner, playing: !!y.playing, volume: y.volume, link: musicLink({ kind: 'youtube', video: y.video, list: y.list }), at: y.at } : null);
const userName = (ctx, id) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '';

/**
 * Musique de la campagne vue par un MJ : son compte Spotify (lié ou non), sa playlist de campagne, ce que joue l'écran
 * de table (YouTube) et qui a lancé Spotify d'ici.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 */
export function vue(ctx, actor) {
  guard(ctx, actor);
  const cid = actor.campaignId;
  const s = liveOf(ctx, cid);
  const acc = compteDe(ctx, actor.userId);
  return {
    spotify: { available: disponible(ctx), linked: acc ? { name: acc.name } : null, playlist: acc ? playlistOut(playlistRow(ctx, cid, actor.userId)) : null },
    live: s.spotify ? { mine: s.spotify.by === actor.userId, byName: userName(ctx, s.spotify.by), playing: !!s.spotify.playing, at: s.spotify.at } : null,
    youtube: ytOut(s.yt),
    corners: CORNERS,
    limits: { search: MUSIC.search, add: MUSIC.add, title: MUSIC.title },
  };
}

// ------------------------------------------------------------ Spotify : régie
/**
 * Lecteur Spotify du MJ (son compte) : ce qui joue et ses appareils Spotify Connect.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 */
export async function lecteur(ctx, actor) {
  guard(ctx, actor);
  const [p, d] = await Promise.all([appel(ctx, actor.userId, 'GET', '/me/player'), appel(ctx, actor.userId, 'GET', '/me/player/devices')]);
  return { player: playerView(p), devices: (Array.isArray(d?.devices) ? d.devices : []).map(deviceView).filter((x) => x.id) };
}

/**
 * Commande de la régie Spotify, sur le compte du MJ qui agit : { action: play|pause|resume|next|previous|volume|device,
 * deviceId?, uri? (playlist, album ou morceau), playlist? (true : la playlist de la campagne), volume?, play? }.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {any} body
 */
export async function commande(ctx, actor, body = {}) {
  guard(ctx, actor);
  const cid = actor.campaignId;
  const action = oneOf(body.action, SPOTIFY_ACTIONS, { name: 'action' });
  const deviceId = body.deviceId == null || body.deviceId === '' ? undefined : String(body.deviceId);
  if (deviceId !== undefined && !DEVICE_RE.test(deviceId)) throw bad('Appareil Spotify inconnu.');
  const q = deviceId ? { device_id: deviceId } : undefined;
  let starts = false;
  if (action === 'play') {
    let uri = null;
    if (body.playlist === true) {
      const r = playlistRow(ctx, cid, actor.userId);
      if (!r) throw noPlaylist();
      uri = `spotify:playlist:${r.playlist_id}`;
    } else {
      const sp = parseSpotify(body.uri);
      if (!sp) throw bad('Lien Spotify invalide (playlist, album ou morceau).');
      uri = sp.uri;
    }
    await appel(ctx, actor.userId, 'PUT', '/me/player/play', { query: q, body: uri.startsWith('spotify:track:') ? { uris: [uri] } : { context_uri: uri } });
    starts = true;
  } else if (action === 'resume') { await appel(ctx, actor.userId, 'PUT', '/me/player/play', { query: q }); starts = true; }
  else if (action === 'pause') await appel(ctx, actor.userId, 'PUT', '/me/player/pause', { query: q });
  else if (action === 'next' || action === 'previous') await appel(ctx, actor.userId, 'POST', `/me/player/${action}`, { query: q });
  else if (action === 'volume') await appel(ctx, actor.userId, 'PUT', '/me/player/volume', { query: { volume_percent: int(body.volume, { name: 'volume', min: 0, max: 100 }), ...(q || {}) } });
  else if (action === 'device') {
    if (!deviceId) throw bad('Choisis un appareil Spotify.');
    await appel(ctx, actor.userId, 'PUT', '/me/player', { body: { device_ids: [deviceId], play: body.play === true } });
    starts = body.play === true;
  }
  let s = liveOf(ctx, cid);
  if (starts) {
    silenceAmbiance(ctx, actor);
    // YouTube de l'écran en pause ; Spotify lancé d'ici par un autre MJ aussi (un seul son)
    if (s.yt?.playing) s = { ...s, yt: { ...s.yt, playing: false, at: now() } };
    if (s.spotify?.playing && s.spotify.by !== actor.userId) s = pauseSpotify(ctx, cid, s);
    save(ctx, cid, { ...s, spotify: { by: actor.userId, playing: true, at: now() } });
    publish(ctx, cid, 'live', { screens: true });
  } else if (action === 'pause' && s.spotify?.by === actor.userId && s.spotify.playing) {
    save(ctx, cid, { ...s, spotify: { ...s.spotify, playing: false, at: now() } });
    publish(ctx, cid, 'live');
  }
  return { ok: true };
}

// ------------------------------------------------------------ Spotify : playlist de la campagne
/**
 * Playlists du compte Spotify du MJ (50 au plus), pour en choisir une.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 */
export async function playlists(ctx, actor) {
  guard(ctx, actor);
  const me = compteDe(ctx, actor.userId);
  const r = await appel(ctx, actor.userId, 'GET', '/me/playlists', { query: { limit: MUSIC.playlists } });
  return { items: (Array.isArray(r?.items) ? r.items : []).map((p) => playlistView(p, me?.id || '')).filter((p) => PLAYLIST_RE.test(p.id)) };
}
/**
 * Playlist de la campagne (celle du MJ qui agit) : { create: true, name? } la crée sur son compte (privée), ou { id }
 * en choisit une des siennes.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {any} body
 */
export async function choisirPlaylist(ctx, actor, body = {}) {
  guard(ctx, actor);
  const cid = actor.campaignId;
  let id, name, created = 0;
  if (body.create === true) {
    const camp = ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(cid);
    name = cleanTitle(body.name, MUSIC.name) || cleanTitle(camp?.name, MUSIC.name) || 'Grimoire';
    const p = await appel(ctx, actor.userId, 'POST', '/me/playlists', { body: { name, public: false, description: cleanTitle(`Grimoire de la Guilde · ${camp?.name || ''}`, 300) } });
    id = String(p?.id || '');
    created = 1;
  } else {
    id = str(body.id, { name: 'playlist', min: 22, max: 22 });
    if (!PLAYLIST_RE.test(id)) throw bad('Playlist Spotify inconnue.');
    const p = await appel(ctx, actor.userId, 'GET', `/playlists/${id}`);
    name = cleanTitle(p?.name, MUSIC.name);
  }
  if (!PLAYLIST_RE.test(id)) throw erreur('spotify_error');
  ctx.db.prepare(`INSERT INTO music_playlists (campaign_id, user_id, playlist_id, name, created_here, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(campaign_id, user_id) DO UPDATE SET playlist_id = excluded.playlist_id, name = excluded.name, created_here = excluded.created_here, updated_at = excluded.updated_at`)
    .run(cid, actor.userId, id, name, created, now());
  publish(ctx, cid, 'playlist');
  return vue(ctx, actor);
}
/** Oublie la playlist de la campagne (elle reste sur le compte Spotify). */
export function oublierPlaylist(ctx, actor) {
  guard(ctx, actor);
  ctx.db.prepare('DELETE FROM music_playlists WHERE campaign_id = ? AND user_id = ?').run(actor.campaignId, actor.userId);
  publish(ctx, actor.campaignId, 'playlist');
  return vue(ctx, actor);
}
/**
 * Recherche de morceaux (10 résultats au plus, la borne de Spotify).
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {any} q
 */
export async function recherche(ctx, actor, q) {
  guard(ctx, actor);
  const text = str(q, { name: 'recherche', min: 1, max: MUSIC.query });
  const r = await appel(ctx, actor.userId, 'GET', '/search', { query: { q: text, type: 'track', limit: MUSIC.search } });
  return { items: (Array.isArray(r?.tracks?.items) ? r.tracks.items : []).map(trackView).filter((t) => parseSpotify(t.uri)?.kind === 'track').slice(0, MUSIC.search) };
}
/**
 * Ajoute des morceaux à la playlist de la campagne : { uris: ['spotify:track:…'] } (10 au plus à la fois).
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {any} body
 */
export async function ajouter(ctx, actor, body = {}) {
  guard(ctx, actor);
  const r = playlistRow(ctx, actor.campaignId, actor.userId);
  if (!r) throw noPlaylist();
  const list = Array.isArray(body.uris) ? body.uris : [];
  if (!list.length || list.length > MUSIC.add) throw bad('Morceaux : de 1 à 10 à la fois.');
  const uris = list.map((u) => parseSpotify(u));
  if (uris.some((u) => !u || u.kind !== 'track')) throw bad('Lien Spotify invalide (playlist, album ou morceau).');
  await appel(ctx, actor.userId, 'POST', `/playlists/${r.playlist_id}/items`, { body: { uris: uris.map((u) => u.uri) } });
  return { ok: true, added: uris.length };
}

// ------------------------------------------------------------ YouTube sur l'écran de table
function applyYt(ctx, actor, body) {
  const cid = actor.campaignId;
  const action = oneOf(body.action, YT_ACTIONS, { name: 'action' });
  let s = liveOf(ctx, cid);
  const t = now();
  let starts = false;
  if (action === 'show') {
    let link = null;
    if (body.url != null && body.url !== '') link = parseYoutube(str(body.url, { name: 'lien', max: 500 }));
    else if (body.video || body.list) link = cleanMusic({ kind: 'youtube', video: body.video, list: body.list });
    if (!link) throw bad('Lien YouTube invalide (vidéo ou playlist).');
    const playing = body.play !== false;
    s = { ...s, yt: { key: `y${(s.seq || 0) + 1}`, video: link.video || null, list: link.list || null, title: cleanTitle(body.title), corner: cleanCorner(body.corner ?? s.yt?.corner), playing, volume: s.yt ? s.yt.volume : 60, at: t } };
    starts = playing;
  } else if (action === 'hide') s = { ...s, yt: null };
  else {
    if (!s.yt) throw new AppError(409, 'music_no_video', 'Aucune vidéo YouTube sur l’écran de table.');
    if (action === 'play') { s = { ...s, yt: { ...s.yt, playing: true, at: t } }; starts = true; }
    else if (action === 'pause') s = { ...s, yt: { ...s.yt, playing: false, at: t } };
    else if (action === 'volume') s = { ...s, yt: { ...s.yt, volume: cleanVolume(int(body.volume, { name: 'volume', min: 0, max: 100 })), at: t } };
    else if (action === 'corner') s = { ...s, yt: { ...s.yt, corner: oneOf(body.corner, CORNERS, { name: 'coin' }), at: t } };
  }
  if (starts) { silenceAmbiance(ctx, actor); s = pauseSpotify(ctx, cid, s); }
  save(ctx, cid, s);
  publish(ctx, cid, 'youtube', { screens: true });
}
/**
 * Lecteur YouTube de l'écran de table : { action: show (url | video, list ; corner?, play?, title?) | play | pause |
 * volume (volume) | corner (corner) | hide }.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {any} body
 */
export function youtube(ctx, actor, body = {}) {
  guard(ctx, actor);
  applyYt(ctx, actor, body || {});
  return vue(ctx, actor);
}

/**
 * Ce que l'écran de table doit afficher : la vidéo YouTube (identifiants, coin, lecture, volume), jamais un titre ni
 * un nom ; rien quand le module est éteint ou la campagne archivée. Spotify ne passe jamais par l'écran.
 * @param {import('../lib/types.js').Ctx} ctx @param {string} token
 */
export function pourEcran(ctx, token) {
  const row = resolveDisplay(ctx, token);
  const cid = row.campaign_id;
  if (!allowed(ctx, cid)) return { off: true, youtube: null };
  const y = liveOf(ctx, cid).yt;
  return { off: false, youtube: y ? { key: y.key, video: y.video, list: y.list, corner: y.corner, playing: !!y.playing, volume: y.volume } : null };
}

// ------------------------------------------------------------ scènes et ambiance
/**
 * Une scène commence (services/scenes.js) : sa musique part toute seule si le MJ l'a voulu (`music.auto`) ; YouTube sur
 * l'écran de table, ou Spotify sur le compte du MJ qui a lancé la scène (sans attendre : une erreur est signalée à ce
 * MJ par un avis temps réel). La musique de la scène l'emporte sur son ambiance (un seul son).
 * @param {any} ctx @param {any} actor @param {any} scene
 */
export function sceneCommence(ctx, actor, scene) {
  const m = cleanMusic(scene?.music);
  if (!m?.auto || !actor?.isGm || !allowed(ctx, actor.campaignId)) return;
  const cid = actor.campaignId;
  if (m.kind === 'youtube') { applyYt(ctx, actor, { action: 'show', video: m.video, list: m.list, title: m.title || scene.title, play: true }); return; }
  if (!compteDe(ctx, actor.userId)) return;
  silenceAmbiance(ctx, actor);
  let s = liveOf(ctx, cid);
  if (s.yt?.playing) s = { ...s, yt: { ...s.yt, playing: false, at: now() } };
  if (s.spotify?.playing && s.spotify.by !== actor.userId) s = pauseSpotify(ctx, cid, s);
  save(ctx, cid, { ...s, spotify: { by: actor.userId, playing: true, at: now() } });
  publish(ctx, cid, 'live', { screens: true });
  const body = m.uri.startsWith('spotify:track:') ? { uris: [m.uri] } : { context_uri: m.uri };
  appel(ctx, actor.userId, 'PUT', '/me/player/play', { body }).catch((e) => {
    ctx.log?.info?.('musique', `scène : ${e?.code || e?.message}`);
    ctx.hub?.publish(cid, { kind: 'musique', action: 'error', code: String(e?.code || 'spotify_error') }, (a) => a.userId === actor.userId);
  });
}

/** Une ambiance du Grimoire joue : YouTube et Spotify lancés d'ici se mettent en pause (jamais de mélange). */
function ambianceJoue(ctx, cid) {
  if (!ambiance.currentOf(ctx, cid).current) return;
  let s = liveOf(ctx, cid);
  if (!s.yt?.playing && !s.spotify?.playing) return;
  if (s.yt?.playing) s = { ...s, yt: { ...s.yt, playing: false, at: now() } };
  s = pauseSpotify(ctx, cid, s);
  save(ctx, cid, s);
  publish(ctx, cid, 'live', { screens: true });
}
/** Branche l'écoute des avis « ambiance » (une fois par serveur ; routes/musique.js). @param {any} ctx */
export function install(ctx) {
  if (ctx.musiqueInstalled || !ctx.hub?.onPublish) return;
  ctx.musiqueInstalled = true;
  ctx.hub.onPublish((cid, n) => {
    try { if (n?.kind === 'ambiance' && n.action === 'live') ambianceJoue(ctx, cid); } catch (e) { ctx.log?.warn?.('musique', e?.message || String(e)); }
  });
}
