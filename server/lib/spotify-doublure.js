// Doublure locale de Spotify (4.0, chantier musique) pour les tests : un faux `fetch` qui répond comme le serveur
// d'autorisation et l'API de Spotify (jetons, profil, appareils Spotify Connect, lecteur, playlists, recherche), sans
// aucun appel réseau. Branchée seulement par GRIMOIRE_TEST_SPOTIFY=1 hors production (config.testSpotify : scénarios de
// bout en bout, avec la page d'autorisation factice GET /api/spotify/doublure/authorize de routes/musique.js) ou
// directement par les tests unitaires (ctx.spotifyFetch = creerDoublure().fetch). Le PKCE est vérifié pour de vrai :
// le code n'est échangé que contre le vérificateur dont le défi S256 a été donné à l'autorisation.
import crypto from 'node:crypto';

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const idSp = (seed) => { const h = crypto.createHash('sha256').update(String(seed)).digest(); let s = ''; for (let i = 0; i < 22; i++) s += ALNUM[h[i] % ALNUM.length]; return s; };
const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: body === undefined ? {} : { 'content-type': 'application/json' } });
const vide = () => new Response(null, { status: 204 });
const err = (status, message, reason) => json(status, { error: { status, message, ...(reason ? { reason } : {}) } });

const TITRES = [
  ['Tavern Fireside', 'Wandering Lutes'], ['Misty Forest', 'Woodland Choir'], ['Storm on the Moor', 'Northern Drums'],
  ['City Market', 'Wandering Lutes'], ['Silent Crypt', 'Shadows and Strings'], ['Battle in the Rain', 'Northern Drums'],
  ['Cart Journey', 'Woodland Choir'], ['Royal Court', 'Shadows and Strings'], ['Harbor at Dusk', 'Wandering Lutes'],
  ['Fairy Dance', 'Woodland Choir'], ['Abandoned Mine', 'Shadows and Strings'], ['Dragon Sighted', 'Northern Drums'],
];

/** Une doublure neuve (état en mémoire : appareils, lecteur, playlists, jetons). */
export function creerDoublure({ premium = true, user = { id: 'compte-doublure', display_name: 'Test Listener' } } = {}) {
  const tracks = TITRES.map(([name, artist], i) => ({ id: idSp(`t${i}`), uri: `spotify:track:${idSp(`t${i}`)}`, name, artists: [{ name: artist }], album: { name: 'Test Album' }, duration_ms: 120000 + i * 7000 }));
  const st = {
    premium, user,
    codes: new Map(), access: new Set(), refresh: new Set(), n: 0,
    devices: [
      { id: 'dbl-tele', name: 'Living Room TV', type: 'TV', is_active: false, is_restricted: false, volume_percent: 40, supports_volume: true },
      { id: 'dbl-enceinte', name: 'Kitchen Speaker', type: 'Speaker', is_active: false, is_restricted: false, volume_percent: 55, supports_volume: true },
    ],
    player: { is_playing: false, item: null, context: null, progress_ms: 0 },
    playlists: [{ id: idSp('pl-existante'), name: 'Road Trip', uri: `spotify:playlist:${idSp('pl-existante')}`, owner: { id: user.id }, items: [tracks[6].uri, tracks[8].uri] }],
    calls: [],
    tracks,
  };
  const active = () => st.devices.find((d) => d.is_active) || null;
  const activer = (id) => { const d = st.devices.find((x) => x.id === id); if (!d) return null; for (const x of st.devices) x.is_active = x === d; return d; };
  const token = () => { st.n++; const a = `acc-${st.n}-${crypto.randomBytes(6).toString('hex')}`; const r = `ref-${st.n}-${crypto.randomBytes(6).toString('hex')}`; st.access.add(a); st.refresh.add(r); return { access_token: a, token_type: 'Bearer', scope: 'user-read-playback-state user-modify-playback-state', expires_in: 3600, refresh_token: r }; };
  const firstOf = (uri) => {
    const [, kind, id] = String(uri || '').split(':');
    if (kind === 'track') return st.tracks.find((t) => t.id === id) || null;
    if (kind === 'playlist') { const p = st.playlists.find((x) => x.id === id); return p ? st.tracks.find((t) => t.uri === p.items[0]) || st.tracks[0] : null; }
    return st.tracks[0];
  };

  /** Autorisation factice : rend un code lié au défi PKCE. */
  function autoriser({ code_challenge, code_challenge_method }) {
    const code = `doublure-${crypto.randomBytes(8).toString('hex')}`;
    st.codes.set(code, { challenge: code_challenge, method: code_challenge_method });
    return code;
  }

  async function fetchDoublure(url, opts = {}) {
    const u = new URL(String(url));
    const method = String(opts.method || 'GET').toUpperCase();
    st.calls.push({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: opts.body ? String(opts.body) : '' });
    if (`${u.origin}${u.pathname}` === `${ACCOUNTS}/api/token`) {
      const f = new URLSearchParams(String(opts.body || ''));
      if (f.get('grant_type') === 'authorization_code') {
        const c = st.codes.get(f.get('code') || '');
        st.codes.delete(f.get('code') || '');
        const ok = c && c.method === 'S256' && crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') === c.challenge;
        return ok ? json(200, token()) : json(400, { error: 'invalid_grant', error_description: 'Invalid authorization code' });
      }
      if (f.get('grant_type') === 'refresh_token') {
        const r = f.get('refresh_token') || '';
        if (!st.refresh.has(r)) return json(400, { error: 'invalid_grant', error_description: 'Refresh token revoked' });
        st.refresh.delete(r);
        return json(200, token());
      }
      return json(400, { error: 'unsupported_grant_type' });
    }
    if (!String(url).startsWith(API)) return err(404, 'Not found');
    const auth = String(opts.headers?.authorization || '').replace(/^Bearer /, '');
    if (!st.access.has(auth)) return err(401, 'The access token expired');
    const p = u.pathname.slice('/v1'.length);
    const body = opts.body ? JSON.parse(String(opts.body)) : {};
    const playerOnly = () => (st.premium ? null : err(403, 'Player command failed: Premium required', 'PREMIUM_REQUIRED'));
    if (method === 'GET' && p === '/me') return json(200, st.user);
    if (method === 'GET' && p === '/me/player/devices') return json(200, { devices: st.devices });
    if (method === 'GET' && p === '/me/player') {
      const d = active();
      return d && st.player.item ? json(200, { device: d, is_playing: st.player.is_playing, item: st.player.item, context: st.player.context, shuffle_state: false, progress_ms: st.player.progress_ms }) : vide();
    }
    if (p.startsWith('/me/player')) {
      const no = playerOnly(); if (no) return no;
      const devId = u.searchParams.get('device_id');
      if (method === 'PUT' && p === '/me/player') { const d = activer(body.device_ids?.[0]); if (!d) return err(404, 'Device not found'); if (body.play) st.player.is_playing = !!st.player.item; return vide(); }
      const d = devId ? activer(devId) : active();
      if (!d) return err(404, 'Player command failed: No active device found', 'NO_ACTIVE_DEVICE');
      if (method === 'PUT' && p === '/me/player/play') {
        if (body.context_uri || body.uris) { st.player.item = firstOf(body.context_uri || body.uris?.[0]); st.player.context = body.context_uri ? { uri: body.context_uri } : null; }
        if (!st.player.item) st.player.item = st.tracks[0];
        st.player.is_playing = true; return vide();
      }
      if (method === 'PUT' && p === '/me/player/pause') { st.player.is_playing = false; return vide(); }
      if (method === 'POST' && (p === '/me/player/next' || p === '/me/player/previous')) { const i = Math.max(0, st.tracks.findIndex((t) => t.uri === st.player.item?.uri)); st.player.item = st.tracks[(i + (p.endsWith('next') ? 1 : st.tracks.length - 1)) % st.tracks.length]; return vide(); }
      if (method === 'PUT' && p === '/me/player/volume') { const v = Number(u.searchParams.get('volume_percent')); if (!(v >= 0 && v <= 100)) return err(400, 'Invalid volume'); d.volume_percent = v; return vide(); }
      return err(404, 'Not found');
    }
    if (method === 'GET' && p === '/me/playlists') return json(200, { items: st.playlists.map((x) => ({ id: x.id, name: x.name, uri: x.uri, owner: x.owner, items: { total: x.items.length } })), total: st.playlists.length });
    if (method === 'POST' && p === '/me/playlists') {
      const id = idSp(`pl-${st.playlists.length}-${body.name}`);
      const x = { id, name: String(body.name || ''), uri: `spotify:playlist:${id}`, owner: { id: st.user.id }, items: [], public: body.public !== false };
      st.playlists.push(x);
      return json(201, { id: x.id, name: x.name, uri: x.uri, owner: x.owner, items: { total: 0 } });
    }
    let m = /^\/playlists\/([A-Za-z0-9]{22})\/items$/.exec(p);
    if (m && method === 'POST') { const x = st.playlists.find((y) => y.id === m[1]); if (!x) return err(404, 'Not found'); x.items.push(...(body.uris || [])); return json(201, { snapshot_id: `s${x.items.length}` }); }
    m = /^\/playlists\/([A-Za-z0-9]{22})$/.exec(p);
    if (m && method === 'GET') { const x = st.playlists.find((y) => y.id === m[1]); return x ? json(200, { id: x.id, name: x.name, uri: x.uri, owner: x.owner, items: { total: x.items.length } }) : err(404, 'Not found'); }
    if (method === 'GET' && p === '/search') {
      const limit = Number(u.searchParams.get('limit') || 5);
      if (limit > 10) return err(400, 'Invalid limit');
      const q = String(u.searchParams.get('q') || '').toLowerCase();
      const items = st.tracks.filter((t) => !q || t.name.toLowerCase().includes(q) || t.artists[0].name.toLowerCase().includes(q)).slice(0, limit);
      return json(200, { tracks: { items, total: items.length } });
    }
    return err(404, 'Not found');
  }
  return { fetch: fetchDoublure, autoriser, etat: st };
}

/** Doublure d'un serveur (une par contexte). @param {any} ctx */
export function doublureDe(ctx) {
  if (!ctx.spotifyDoublure) ctx.spotifyDoublure = creerDoublure();
  return ctx.spotifyDoublure;
}
