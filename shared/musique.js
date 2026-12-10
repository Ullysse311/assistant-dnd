/* Musique de la table (4.0, chantier musique) : Spotify du MJ (compte lié par chacun, lecture sur ses appareils
   Spotify Connect), playlists de campagne, musique d'une scène et vidéo YouTube sur l'écran de table. Module pur,
   partagé par le serveur (services/spotify.js, services/musique.js), le client (views/_musique*.js) et les tests :
   aucun DOM, aucun accès à Node.

   Règles des services tiers reprises ici :
   - Spotify : rien n'est joué dans le navigateur (pas de SDK de lecture : aucun script externe) ; le Grimoire commande
     les appareils Spotify Connect du compte lié (télé, enceinte) ; jamais de mélange avec un autre son (quand Spotify
     joue, l'ambiance du Grimoire se coupe) ; pas de synchronisation avec une vidéo ; recherche bornée à 10 résultats.
   - YouTube : lecteur intégré visible (au moins 200 × 200), jamais caché ni en arrière-plan, pas de son séparé, rien
     gardé en cache ; youtube-nocookie.com, piloté par postMessage (enablejsapi=1) sans script de Google.

   Musique d'une scène (data d'un plan, shared/scenes.js) :
     music: { kind: 'spotify', uri: 'spotify:playlist:<id>' | 'spotify:track:<id>' | 'spotify:album:<id>', title, auto }
          | { kind: 'youtube', video: <11 car.> | null, list: <id de playlist> | null, title, auto }
          | null
   auto : la musique part toute seule quand la scène commence (le MJ l'a voulu). */

export const MUSIC = Object.freeze({ title: 100, search: 10, query: 100, playlists: 50, add: 10, name: 100 });
/** Droits demandés au compte Spotify (lecture et commande des appareils, playlists). */
export const SPOTIFY_SCOPES = Object.freeze([
  'user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing',
  'playlist-read-private', 'playlist-modify-private', 'playlist-modify-public',
]);
/** Coins de l'écran de table où se place le lecteur YouTube. */
export const CORNERS = Object.freeze(['br', 'bl', 'tr', 'tl']);
/** Commandes de la régie Spotify et du lecteur YouTube. */
export const SPOTIFY_ACTIONS = Object.freeze(['play', 'pause', 'resume', 'next', 'previous', 'volume', 'device']);
export const YT_ACTIONS = Object.freeze(['show', 'play', 'pause', 'volume', 'corner', 'hide']);
/** Taille minimale du lecteur YouTube (règles de YouTube : 200 × 200 au moins). */
export const YT_MIN = 200;
export const YT_ORIGIN = 'https://www.youtube-nocookie.com';

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const YT_VIDEO = /^[A-Za-z0-9_-]{11}$/;
const YT_LIST = /^[A-Za-z0-9_-]{10,64}$/;
const SP_KINDS = ['playlist', 'track', 'album'];
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Ligne de texte propre (sans caractère de contrôle, espaces réduits), bornée. */
/** Texte d'affichage nettoyé (caractères de contrôle retirés, espaces réduits), coupé à `max`.
 * @param {unknown} v
 * @param {number} [max] */
export const cleanTitle = (v, max = MUSIC.title) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Lien ou adresse Spotify → { kind: 'playlist'|'track'|'album', id, uri } ou null.
 * Accepte https://open.spotify.com/<genre>/<id>(?…), avec un préfixe de langue (intl-fr), et spotify:<genre>:<id>.
 */
export function parseSpotify(input) {
  const s = String(input ?? '').trim();
  if (!s || s.length > 300) return null;
  /** @type {Array<string|null>|null} */
  let m = /^spotify:(playlist|track|album):([A-Za-z0-9]{22})$/.exec(s);
  if (!m) {
    let u;
    try { u = new globalThis.URL(s); } catch { return null; }
    if (u.protocol !== 'https:' || u.hostname !== 'open.spotify.com') return null;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0])) parts.shift();
    if (parts.length < 2) return null;
    m = [null, parts[0], parts[1]];
  }
  const kind = m[1], id = m[2];
  if (!SP_KINDS.includes(kind) || !SPOTIFY_ID.test(id)) return null;
  return { kind, id, uri: `spotify:${kind}:${id}` };
}

/**
 * Lien YouTube → { video, list } (l'un des deux au moins) ou null. Accepte youtube.com/watch?v=…(&list=…),
 * youtu.be/<id>, youtube.com/playlist?list=…, youtube.com/embed/<id>, youtube.com/shorts/<id>, music.youtube.com,
 * youtube-nocookie.com/embed/<id>.
 */
export function parseYoutube(input) {
  const s = String(input ?? '').trim();
  if (!s || s.length > 500) return null;
  let u;
  try { u = new globalThis.URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let video = null;
  if (host === 'youtu.be') video = u.pathname.split('/').filter(Boolean)[0] || null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') video = u.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) video = parts[1] && parts[1] !== 'videoseries' ? parts[1] : null;
    else if (parts[0] !== 'playlist') return null;
  } else return null;
  const list = u.searchParams.get('list');
  const v = video && YT_VIDEO.test(video) ? video : null;
  const l = list && YT_LIST.test(list) ? list : null;
  if (!v && !l) return null;
  return { video: v, list: l };
}

/** Lien unique (Spotify ou YouTube) → musique de scène { kind, … } sans titre, ou null. */
export function parseMusicLink(input) {
  const sp = parseSpotify(input);
  if (sp) return { kind: 'spotify', uri: sp.uri };
  const yt = parseYoutube(input);
  if (yt) return { kind: 'youtube', video: yt.video, list: yt.list };
  return null;
}

/** Musique d'une scène normalisée (tolérante : une donnée abîmée donne null). */
export function cleanMusic(m) {
  if (!isObj(m)) return null;
  const title = cleanTitle(m.title);
  const auto = m.auto === true;
  if (m.kind === 'spotify') {
    const sp = parseSpotify(m.uri);
    return sp ? { kind: 'spotify', uri: sp.uri, title, auto } : null;
  }
  if (m.kind === 'youtube') {
    const video = typeof m.video === 'string' && YT_VIDEO.test(m.video) ? m.video : null;
    const list = typeof m.list === 'string' && YT_LIST.test(m.list) ? m.list : null;
    return video || list ? { kind: 'youtube', video, list, title, auto } : null;
  }
  return null;
}

/** Lien à montrer pour une musique de scène (pour la recopier ou l'ouvrir). */
export function musicLink(m) {
  const c = cleanMusic(m);
  if (!c) return '';
  if (c.kind === 'spotify') { const [, kind, id] = c.uri.split(':'); return `https://open.spotify.com/${kind}/${id}`; }
  if (c.video) return `https://www.youtube.com/watch?v=${c.video}${c.list ? `&list=${c.list}` : ''}`;
  return `https://www.youtube.com/playlist?list=${c.list}`;
}

export const cleanCorner = (v) => (CORNERS.includes(v) ? v : 'br');
export const cleanVolume = (v, dflt = 60) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : dflt; };

/**
 * Adresse du lecteur intégré (youtube-nocookie.com, API postMessage) : vidéo, vidéo dans une playlist, ou playlist.
 * origin : origine de la page qui l'intègre (l'écran de table).
 */
export function youtubeEmbedSrc({ video, list }, origin, { autoplay = false } = {}) {
  const q = new globalThis.URLSearchParams();
  q.set('enablejsapi', '1');
  q.set('playsinline', '1');
  q.set('rel', '0');
  if (autoplay) q.set('autoplay', '1');
  if (origin) q.set('origin', origin);
  if (list) q.set('list', list);
  const path = video ? `/embed/${encodeURIComponent(video)}` : '/embed/videoseries';
  return `${YT_ORIGIN}${path}?${q.toString()}`;
}
/** Message de commande du lecteur YouTube (postMessage, sans script de Google). */
export const ytCommand = (func, args = []) => JSON.stringify({ event: 'command', func, args });

/** État du lecteur Spotify réduit à ce que montre la régie. raw : réponse de GET /me/player (ou null : rien en cours). */
export function playerView(raw) {
  if (!isObj(raw)) return { playing: false, device: null, item: null, context: null, shuffle: false };
  const it = isObj(raw.item) ? raw.item : null;
  const d = isObj(raw.device) ? raw.device : null;
  return {
    playing: raw.is_playing === true,
    device: d ? deviceView(d) : null,
    item: it ? { name: cleanTitle(it.name, 200), uri: typeof it.uri === 'string' ? it.uri : '', artists: (Array.isArray(it.artists) ? it.artists : []).map((a) => cleanTitle(a?.name, 100)).filter(Boolean).slice(0, 4) } : null,
    context: isObj(raw.context) && typeof raw.context.uri === 'string' ? raw.context.uri : null,
    shuffle: raw.shuffle_state === true,
  };
}
/** Appareil Spotify Connect réduit. */
export function deviceView(d) {
  return {
    id: typeof d?.id === 'string' ? d.id : null, name: cleanTitle(d?.name, 100), type: cleanTitle(d?.type, 30).toLowerCase(),
    active: d?.is_active === true, restricted: d?.is_restricted === true,
    volume: Number.isFinite(Number(d?.volume_percent)) && d?.volume_percent !== null ? cleanVolume(d.volume_percent) : null,
    volumeOk: d?.supports_volume !== false,
  };
}
/** Playlist réduite (réponse de GET /me/playlists ; 2026 : `items` remplace `tracks`). */
export function playlistView(p, me = '') {
  const total = Number(p?.items?.total ?? p?.tracks?.total);
  return {
    id: typeof p?.id === 'string' ? p.id : '', name: cleanTitle(p?.name, MUSIC.name), uri: typeof p?.uri === 'string' ? p.uri : '',
    total: Number.isFinite(total) ? total : null, mine: !!me && p?.owner?.id === me,
  };
}
/** Morceau réduit (résultat de recherche). */
export function trackView(t) {
  return {
    uri: typeof t?.uri === 'string' ? t.uri : '', name: cleanTitle(t?.name, 200),
    artists: (Array.isArray(t?.artists) ? t.artists : []).map((a) => cleanTitle(a?.name, 100)).filter(Boolean).slice(0, 4),
    album: cleanTitle(t?.album?.name, 200), ms: Number(t?.duration_ms) || 0,
  };
}

/**
 * Erreur de l'API de Spotify → code stable du Grimoire. status : code HTTP de Spotify ; body : réponse JSON.
 * spotify_premium (compte gratuit : les commandes de lecture demandent Premium), spotify_no_device (aucun appareil
 * actif), spotify_relink (jeton refusé : lier de nouveau), spotify_forbidden (compte pas autorisé par l'application de
 * l'hébergeur, mode développement), spotify_rate (trop de requêtes), spotify_error (autre).
 */
export function spotifyErrorCode(status, body) {
  const reason = String(body?.error?.reason || '').toUpperCase();
  if (reason === 'PREMIUM_REQUIRED') return 'spotify_premium';
  if (reason === 'NO_ACTIVE_DEVICE') return 'spotify_no_device';
  if (status === 401) return 'spotify_relink';
  // 403 sans raison connue : compte que l'application (mode développement) n'autorise pas
  if (status === 403) return 'spotify_forbidden';
  if (status === 429) return 'spotify_rate';
  if (status === 404 && /device/i.test(String(body?.error?.message || ''))) return 'spotify_no_device';
  return 'spotify_error';
}

/** Durée d'un morceau (m:ss). */
export function durationText(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
