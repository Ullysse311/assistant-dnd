// Musique de la table (4.0, chantier musique) : compte Spotify lié (PKCE, jetons chiffrés, rafraîchissement, délier),
// régie de lecture sur le compte du MJ qui agit (et lui seul), playlist de campagne, YouTube sur l'écran de table, un
// seul son à la fois, musique d'une scène, environnement d'essai. Aucun appel réel : la doublure de Spotify
// (server/lib/spotify-doublure.js) remplace fetch.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer, party } from './helpers.js';
import { creerDoublure } from '../../server/lib/spotify-doublure.js';
import { decrypt } from '../../server/lib/crypto.js';
import { pkce, defi } from '../../server/services/spotify.js';
import { SPOTIFY_SCOPES } from '../../shared/musique.js';

let srv, P, dbl, off, essai, PE;
before(async () => {
  srv = await startServer({ SPOTIFY_CLIENT_ID: 'client-de-test' });
  dbl = creerDoublure();
  srv.ctx.spotifyFetch = dbl.fetch;
  P = await party(srv);
  off = await startServer({});
  essai = await startServer({ SPOTIFY_CLIENT_ID: 'client-de-test', GRIMOIRE_ESSAI: '1' });
  essai.ctx.spotifyFetch = () => { throw new Error('aucun appel en essai'); };
  PE = await party(essai);
});
after(async () => { await srv.close(); await off.close(); await essai.close(); });
const B = () => `/api/campaigns/${P.cid}/musique`;
const tick = () => new Promise((r) => setTimeout(r, 30));

/** Lie le compte Spotify d'un client comme le ferait le navigateur (autorisation de la doublure, puis retour). */
async function lier(c, retour) {
  const r = await c.post('/api/me/spotify/link', retour ? { retour } : {});
  assert.equal(r.status, 200, r.text);
  const u = new URL(r.body.url);
  const code = dbl.autoriser({ code_challenge: u.searchParams.get('code_challenge'), code_challenge_method: u.searchParams.get('code_challenge_method') });
  const back = await c.get(`/api/spotify/retour?code=${code}&state=${encodeURIComponent(u.searchParams.get('state'))}`);
  return { url: u, back, state: u.searchParams.get('state') };
}

test('PKCE : vérificateur de 43 à 128 caractères, défi S256 en base64url', () => {
  const { verifier, challenge } = pkce();
  assert.ok(verifier.length >= 43 && verifier.length <= 128 && /^[A-Za-z0-9_-]+$/.test(verifier));
  assert.equal(challenge, crypto.createHash('sha256').update(verifier).digest('base64url'));
  // exemple de la RFC 7636 (annexe B)
  assert.equal(defi('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.notEqual(pkce().verifier, verifier);
});

test('sans SPOTIFY_CLIENT_ID : la fonction est absente', async () => {
  const c = await off.userClient('solo');
  const s = (await c.get('/api/me/spotify')).body;
  assert.equal(s.available, false);
  assert.equal(s.linked, null);
  const r = await c.post('/api/me/spotify/link', {});
  assert.equal(r.status, 404);
  assert.equal(r.body.error.code, 'spotify_off');
});

test('lier son compte : adresse d’autorisation, état à usage unique, jetons chiffrés au repos', async () => {
  const st0 = (await P.gm.get('/api/me/spotify')).body;
  assert.equal(st0.available, true);
  assert.equal(st0.linked, null);
  assert.equal(st0.redirectUri, `${srv.base}/api/spotify/retour`, 'l’administrateur voit l’adresse de retour à déclarer');
  assert.equal((await P.julien.get('/api/me/spotify')).body.redirectUri, undefined, 'un membre ne la voit pas');
  const { url, back, state } = await lier(P.gm, `#/c/${P.cid}/ecran-mj`);
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(url.searchParams.get('client_id'), 'client-de-test');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), `${srv.base}/api/spotify/retour`);
  assert.deepEqual(url.searchParams.get('scope').split(' ').sort(), [...SPOTIFY_SCOPES].sort());
  assert.equal(back.status, 303);
  assert.equal(back.headers.get('location'), `/#/c/${P.cid}/ecran-mj`);
  // l'échange a donné le vérificateur dont la doublure a vérifié le défi (sinon : invalid_grant, pas de compte)
  const tok = dbl.etat.calls.find((c) => c.path === '/api/token');
  assert.match(tok.body, /grant_type=authorization_code/);
  assert.match(tok.body, /code_verifier=[A-Za-z0-9_-]{43,128}/);
  assert.doesNotMatch(tok.body, /client_secret/);
  const st = (await P.gm.get('/api/me/spotify')).body;
  assert.deepEqual(st.linked.name, 'Test Listener');
  assert.equal(JSON.stringify(st).includes('acc-'), false, 'jamais un jeton vers le client');
  const row = srv.ctx.db.prepare('SELECT * FROM music_accounts WHERE user_id = ?').get(P.gm.user.id);
  assert.ok(!row.enc_access.includes('acc-') && !row.enc_refresh.includes('ref-'), 'chiffrés au repos');
  assert.ok(dbl.etat.access.has(decrypt(srv.ctx.config.secret, row.enc_access)));
  assert.ok(Date.parse(row.expires_at) > Date.now() + 3000e3);
  // l'état ne sert qu'une fois
  const again = await P.gm.get(`/api/spotify/retour?code=doublure-x&state=${encodeURIComponent(state)}`);
  assert.equal(again.status, 303);
  assert.equal(again.headers.get('location'), '/#/settings/musique');
});

test('l’état d’autorisation est lié au compte qui l’a demandé ; un refus est noté', async () => {
  const r = await P.julien.post('/api/me/spotify/link', { retour: 'javascript:alert(1)' });
  const u = new URL(r.body.url);
  const code = dbl.autoriser({ code_challenge: u.searchParams.get('code_challenge'), code_challenge_method: 'S256' });
  // le même état présenté par un autre compte connecté : refusé
  const x = await P.remy.get(`/api/spotify/retour?code=${code}&state=${encodeURIComponent(u.searchParams.get('state'))}`);
  assert.equal(x.headers.get('location'), '/#/settings/musique', 'retour vers l’appli seulement (adresse demandée refusée)');
  assert.equal((await P.remy.get('/api/me/spotify')).body.linked, null);
  assert.equal((await P.remy.get('/api/me/spotify')).body.lastError.code, 'spotify_state');
  assert.equal((await P.julien.get('/api/me/spotify')).body.linked, null);
  // l'utilisateur refuse chez Spotify
  const r2 = await P.julien.post('/api/me/spotify/link', {});
  const s2 = new URL(r2.body.url).searchParams.get('state');
  await P.julien.get(`/api/spotify/retour?error=access_denied&state=${encodeURIComponent(s2)}`);
  assert.equal((await P.julien.get('/api/me/spotify')).body.lastError.code, 'spotify_refused');
  // sans session : rien n'est lié
  const anon = srv.client();
  assert.equal((await anon.get(`/api/spotify/retour?code=x&state=y`)).status, 303);
});

test('régie : appareils, lecture sur l’appareil choisi, pause, suivant, volume', async () => {
  const pl = (await P.gm.get(`${B()}/spotify/player`)).body;
  assert.equal(pl.player.playing, false);
  assert.deepEqual(pl.devices.map((d) => d.name), ['Living Room TV', 'Kitchen Speaker']);
  // aucun appareil actif et aucun choisi : erreur claire
  const no = await P.gm.post(`${B()}/spotify/player`, { action: 'play', uri: `spotify:track:${dbl.etat.tracks[0].id}` });
  assert.equal(no.status, 409);
  assert.equal(no.body.error.code, 'spotify_no_device');
  assert.match(no.body.error.message, /appareil/);
  assert.equal((await P.gm.post(`${B()}/spotify/player`, { action: 'device', deviceId: 'dbl-tele' })).status, 200);
  assert.equal((await P.gm.post(`${B()}/spotify/player`, { action: 'play', uri: `https://open.spotify.com/track/${dbl.etat.tracks[1].id}?si=abc` })).status, 200);
  let p = (await P.gm.get(`${B()}/spotify/player`)).body;
  assert.equal(p.player.playing, true);
  assert.equal(p.player.device.name, 'Living Room TV');
  assert.equal(p.player.item.name, 'Misty Forest');
  await P.gm.post(`${B()}/spotify/player`, { action: 'next' });
  await P.gm.post(`${B()}/spotify/player`, { action: 'volume', volume: 25 });
  p = (await P.gm.get(`${B()}/spotify/player`)).body;
  assert.equal(p.player.item.name, 'Storm on the Moor');
  assert.equal(p.player.device.volume, 25);
  await P.gm.post(`${B()}/spotify/player`, { action: 'pause' });
  assert.equal((await P.gm.get(`${B()}/spotify/player`)).body.player.playing, false);
  assert.equal((await P.gm.post(`${B()}/spotify/player`, { action: 'play', uri: 'https://example.com/x' })).status, 400);
  assert.equal((await P.gm.post(`${B()}/spotify/player`, { action: 'volume', volume: 140 })).status, 400);
  assert.equal((await P.gm.post(`${B()}/spotify/player`, { action: 'device', deviceId: 'a b' })).status, 400);
  const en = await P.gm.post(`${B()}/spotify/player`, { action: 'dance' });
  assert.equal(en.status, 400);
});

test('permissions : seul le MJ, et seulement avec son propre compte lié', async () => {
  for (const c of [P.julien, P.guest]) {
    assert.equal((await c.get(B())).status, 403);
    assert.equal((await c.get(`${B()}/spotify/player`)).status, 403);
    assert.equal((await c.post(`${B()}/spotify/player`, { action: 'pause' })).status, 403);
    assert.equal((await c.post(`${B()}/youtube`, { action: 'show', url: 'https://youtu.be/dQw4w9WgXcQ' })).status, 403);
  }
  // rémy devient MJ : il ne pilote jamais le compte de noah
  await P.gm.patch(`/api/campaigns/${P.cid}/members/${P.remy.user.id}`, { role: 'gm' });
  const v = (await P.remy.get(B())).body;
  assert.equal(v.spotify.linked, null);
  const r = await P.remy.post(`${B()}/spotify/player`, { action: 'pause' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'spotify_unlinked');
  assert.equal((await P.remy.get(`${B()}/spotify/playlists`)).body.error.code, 'spotify_unlinked');
  await P.gm.patch(`/api/campaigns/${P.cid}/members/${P.remy.user.id}`, { role: 'player' });
  // un autre membre n'a aucune route pour lire ou délier le compte d'un autre : /me seulement
  assert.equal((await P.julien.get('/api/me/spotify')).body.linked, null);
});

test('jetons : rafraîchis avant leur fin, et sur un 401 ; jeton de rafraîchissement tourné', async () => {
  const db = srv.ctx.db;
  const before0 = db.prepare('SELECT * FROM music_accounts WHERE user_id = ?').get(P.gm.user.id);
  db.prepare('UPDATE music_accounts SET expires_at = ? WHERE user_id = ?').run(new Date(Date.now() + 10_000).toISOString(), P.gm.user.id);
  const n0 = dbl.etat.calls.filter((c) => c.path === '/api/token').length;
  assert.equal((await P.gm.get(`${B()}/spotify/player`)).status, 200);
  const refreshCalls = dbl.etat.calls.filter((c) => c.path === '/api/token').slice(n0);
  assert.equal(refreshCalls.length, 1, 'un seul rafraîchissement pour deux appels simultanés');
  assert.match(refreshCalls[0].body, /grant_type=refresh_token/);
  assert.match(refreshCalls[0].body, /client_id=client-de-test/);
  const after1 = db.prepare('SELECT * FROM music_accounts WHERE user_id = ?').get(P.gm.user.id);
  assert.notEqual(after1.enc_access, before0.enc_access);
  assert.notEqual(decrypt(srv.ctx.config.secret, after1.enc_refresh), decrypt(srv.ctx.config.secret, before0.enc_refresh), 'jeton de rafraîchissement tourné');
  assert.ok(Date.parse(after1.expires_at) > Date.now() + 3000e3);
  // jeton d'accès refusé avant sa fin (401) : rafraîchi une fois, la demande repasse
  dbl.etat.access.delete(decrypt(srv.ctx.config.secret, after1.enc_access));
  assert.equal((await P.gm.get(`${B()}/spotify/playlists`)).status, 200);
});

test('playlist de campagne : créer, chercher (10 au plus), ajouter, choisir une existante, lancer', async () => {
  const none = await P.gm.post(`${B()}/spotify/playlist/items`, { uris: [`spotify:track:${dbl.etat.tracks[0].id}`] });
  assert.equal(none.body.error.code, 'music_no_playlist');
  const v = (await P.gm.put(`${B()}/spotify/playlist`, { create: true })).body;
  assert.equal(v.spotify.playlist.name, 'Mages de Toulouse');
  const created = dbl.etat.playlists.find((x) => x.id === v.spotify.playlist.id);
  assert.equal(created.public, false, 'playlist privée');
  const s = (await P.gm.get(`${B()}/spotify/search?q=forest`)).body;
  assert.deepEqual(s.items.map((x) => x.name), ['Misty Forest']);
  assert.equal(dbl.etat.calls.filter((c) => c.path === '/v1/search').at(-1).query.limit, '10');
  assert.equal((await P.gm.get(`${B()}/spotify/search?q=`)).status, 400);
  const add = await P.gm.post(`${B()}/spotify/playlist/items`, { uris: [s.items[0].uri, `spotify:track:${dbl.etat.tracks[3].id}`] });
  assert.equal(add.body.added, 2);
  assert.equal(created.items.length, 2);
  assert.equal((await P.gm.post(`${B()}/spotify/playlist/items`, { uris: [`spotify:playlist:${created.id}`] })).status, 400);
  assert.equal((await P.gm.post(`${B()}/spotify/playlist/items`, { uris: Array(11).fill(s.items[0].uri) })).status, 400);
  const mine = (await P.gm.get(`${B()}/spotify/playlists`)).body.items;
  assert.ok(mine.some((p) => p.name === 'Road Trip' && p.mine && p.total === 2));
  // choisir une playlist existante, puis revenir à celle de la campagne
  const road = mine.find((p) => p.name === 'Road Trip');
  assert.equal((await P.gm.put(`${B()}/spotify/playlist`, { id: road.id })).body.spotify.playlist.name, 'Road Trip');
  assert.equal((await P.gm.put(`${B()}/spotify/playlist`, { id: 'pas-une-playlist' })).status, 400);
  await P.gm.put(`${B()}/spotify/playlist`, { id: created.id });
  assert.equal((await P.gm.post(`${B()}/spotify/player`, { action: 'play', playlist: true, deviceId: 'dbl-enceinte' })).status, 200);
  const play = dbl.etat.calls.filter((c) => c.path === '/v1/me/player/play').at(-1);
  assert.equal(JSON.parse(play.body).context_uri, `spotify:playlist:${created.id}`);
  assert.equal(play.query.device_id, 'dbl-enceinte');
  const vue = (await P.gm.get(B())).body;
  assert.equal(vue.live.mine, true);
  assert.equal(vue.live.playing, true);
});

test('Premium exigé : erreur claire', async () => {
  dbl.etat.premium = false;
  const r = await P.gm.post(`${B()}/spotify/player`, { action: 'resume' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'spotify_premium');
  assert.match(r.body.error.message, /Premium/);
  dbl.etat.premium = true;
});

test('YouTube sur l’écran de table : lien collé, coin, lecture, volume ; l’écran ne reçoit que la vidéo', async () => {
  const tok = (await P.gm.post(`/api/campaigns/${P.cid}/display-tokens`, { label: 'Télé' })).body.token;
  assert.ok(tok);
  assert.deepEqual((await srv.client().get(`/api/display/${tok}/musique`)).body, { off: false, youtube: null });
  assert.equal((await P.gm.post(`${B()}/youtube`, { action: 'show', url: 'https://example.com/watch?v=dQw4w9WgXcQ' })).status, 400);
  assert.equal((await P.gm.post(`${B()}/youtube`, { action: 'play' })).body.error.code, 'music_no_video');
  const v = (await P.gm.post(`${B()}/youtube`, { action: 'show', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG', corner: 'tl', title: 'Chanson secrète' })).body;
  assert.equal(v.youtube.video, 'dQw4w9WgXcQ');
  assert.equal(v.youtube.corner, 'tl');
  assert.equal(v.youtube.playing, true);
  // Spotify lancé d'ici s'est mis en pause (un seul son)
  await tick();
  assert.equal((await P.gm.get(B())).body.live.playing, false);
  const d = (await srv.client().get(`/api/display/${tok}/musique`)).body;
  assert.deepEqual(Object.keys(d.youtube).sort(), ['corner', 'key', 'list', 'playing', 'video', 'volume']);
  assert.equal(JSON.stringify(d).includes('secrète'), false, 'jamais le titre du MJ');
  await P.gm.post(`${B()}/youtube`, { action: 'volume', volume: 30 });
  await P.gm.post(`${B()}/youtube`, { action: 'corner', corner: 'br' });
  await P.gm.post(`${B()}/youtube`, { action: 'pause' });
  const d2 = (await srv.client().get(`/api/display/${tok}/musique`)).body.youtube;
  assert.deepEqual([d2.volume, d2.corner, d2.playing, d2.key], [30, 'br', false, d.youtube.key]);
  assert.equal((await P.gm.post(`${B()}/youtube`, { action: 'corner', corner: 'middle' })).status, 400);
  assert.equal((await srv.client().get('/api/display/pas-un-jeton/musique')).status, 404);
  await P.gm.post(`${B()}/youtube`, { action: 'hide' });
  assert.equal((await srv.client().get(`/api/display/${tok}/musique`)).body.youtube, null);
});

test('un seul son : Spotify coupe l’ambiance ; une ambiance met YouTube et Spotify en pause', async () => {
  const amb = (await P.gm.post(`/api/campaigns/${P.cid}/ambiance/items`, { name: 'Taverne' })).body;
  await P.gm.post(`/api/campaigns/${P.cid}/ambiance/live`, { action: 'play', ambianceId: amb.id });
  assert.equal((await P.gm.get(`/api/campaigns/${P.cid}/ambiance/live`)).body.current.id, amb.id);
  await P.gm.post(`${B()}/spotify/player`, { action: 'resume' });
  assert.equal((await P.gm.get(`/api/campaigns/${P.cid}/ambiance/live`)).body.current, null, 'Spotify joue : l’ambiance s’arrête');
  await P.gm.post(`${B()}/youtube`, { action: 'show', url: 'https://youtu.be/dQw4w9WgXcQ' });
  const n = dbl.etat.calls.filter((c) => c.path === '/v1/me/player/pause').length;
  await P.gm.post(`/api/campaigns/${P.cid}/ambiance/live`, { action: 'play', ambianceId: amb.id });
  await tick();
  const v = (await P.gm.get(B())).body;
  assert.equal(v.youtube.playing, false, 'l’ambiance part : YouTube en pause');
  await P.gm.post(`${B()}/spotify/player`, { action: 'resume' });
  await P.gm.post(`/api/campaigns/${P.cid}/ambiance/live`, { action: 'play', ambianceId: amb.id });
  await tick(); await tick();
  assert.equal((await P.gm.get(B())).body.live.playing, false);
  assert.ok(dbl.etat.calls.filter((c) => c.path === '/v1/me/player/pause').length > n, 'Spotify mis en pause');
  await P.gm.post(`/api/campaigns/${P.cid}/ambiance/live`, { action: 'stop' });
  await P.gm.post(`${B()}/youtube`, { action: 'hide' });
});

test('scènes : la musique d’une scène part toute seule si le MJ l’a voulu, et se garde à l’édition', async () => {
  const tok = (await P.gm.post(`/api/campaigns/${P.cid}/display-tokens`, { label: 'Télé 2' })).body.token;
  const S = `/api/campaigns/${P.cid}/scenes`;
  const plan = (await P.gm.post(S, { title: 'Plan musical', scenes: [
    { title: 'Arrivée', music: { kind: 'youtube', video: 'dQw4w9WgXcQ', list: null, title: 'Thème', auto: true } },
    { title: 'Marché', music: { kind: 'spotify', uri: `spotify:track:${dbl.etat.tracks[3].id}`, auto: true } },
    { title: 'Sans musique auto', music: { kind: 'spotify', uri: 'https://open.spotify.com/playlist/0000000000000000000000', auto: false } },
    { title: 'Abîmée', music: { kind: 'youtube', video: '<script>' } },
  ] })).body;
  assert.equal(plan.scenes[0].music.kind, 'youtube');
  assert.equal(plan.scenes[2].music.uri, 'spotify:playlist:0000000000000000000000');
  assert.equal(plan.scenes[3].music, null);
  // une scène réenregistrée sans `music` (client d'avant) garde la sienne
  const raw = plan.scenes.map((s) => ({ id: s.id, title: s.title, hook: '', place: null, npcs: [], encounters: [], handouts: [], clues: [], notes: '', minutes: 0, ambiance: null }));
  const saved = (await P.gm.put(`${S}/${plan.id}`, { scenes: raw, ifVersion: plan.version })).body;
  assert.equal(saved.scenes[1].music.uri, `spotify:track:${dbl.etat.tracks[3].id}`);
  await P.gm.post(`${S}/${plan.id}/ops`, { op: 'start', args: { scene: plan.scenes[0].id } });
  const y = (await srv.client().get(`/api/display/${tok}/musique`)).body.youtube;
  assert.equal(y.video, 'dQw4w9WgXcQ');
  assert.equal(y.playing, true);
  await P.gm.post(`${S}/${plan.id}/ops`, { op: 'next' });
  await tick(); await tick();
  const play = dbl.etat.calls.filter((c) => c.path === '/v1/me/player/play').at(-1);
  assert.deepEqual(JSON.parse(play.body), { uris: [`spotify:track:${dbl.etat.tracks[3].id}`] });
  assert.equal((await srv.client().get(`/api/display/${tok}/musique`)).body.youtube.playing, false, 'YouTube en pause quand Spotify part');
  const n = dbl.etat.calls.length;
  await P.gm.post(`${S}/${plan.id}/ops`, { op: 'next' });
  await tick();
  assert.equal(dbl.etat.calls.slice(n).filter((c) => c.path === '/v1/me/player/play').length, 0, 'pas de musique automatique sans « auto »');
});

test('jeton de rafraîchissement refusé : compte délié, erreur claire ; délier efface tout', async () => {
  dbl.etat.refresh.clear();
  dbl.etat.access.clear();
  const r = await P.gm.get(`${B()}/spotify/player`);
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'spotify_relink');
  const st = (await P.gm.get('/api/me/spotify')).body;
  assert.equal(st.linked, null);
  assert.equal(st.lastError.code, 'spotify_relink');
  await lier(P.gm);
  assert.ok((await P.gm.get('/api/me/spotify')).body.linked);
  assert.equal((await P.gm.get(B())).body.spotify.playlist, null, 'la playlist de campagne est oubliée avec l’ancien compte');
  await P.gm.put(`${B()}/spotify/playlist`, { create: true, name: 'Thèmes' });
  const d = await P.gm.del('/api/me/spotify');
  assert.equal(d.body.linked, null);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM music_accounts WHERE user_id = ?').get(P.gm.user.id).n, 0);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM music_playlists WHERE user_id = ?').get(P.gm.user.id).n, 0);
});

test('environnement d’essai : rien ne part vers Spotify', async () => {
  const r = await PE.gm.post('/api/me/spotify/link', {});
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'essai');
  assert.equal((await PE.gm.get('/api/me/spotify')).body.essai, true);
});

test('erreurs traduites pour un MJ anglophone', async () => {
  await P.gm.patch('/api/me', { lang: 'en' });
  const r = await P.gm.post(`${B()}/spotify/player`, { action: 'pause' });
  assert.equal(r.body.error.message, 'Link your Spotify account first (Settings → Music).');
  await P.gm.patch('/api/me', { lang: 'fr' });
});
