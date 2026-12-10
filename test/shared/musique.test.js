// Musique de la table (4.0, chantier musique) : logique pure partagée (liens Spotify et YouTube, musique d'une scène,
// lecteur intégré, réduction des réponses de Spotify, codes d'erreur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpotify, parseYoutube, parseMusicLink, cleanMusic, musicLink, youtubeEmbedSrc, ytCommand, playerView, deviceView,
  playlistView, trackView, spotifyErrorCode, cleanCorner, cleanVolume, durationText, SPOTIFY_SCOPES, YT_ORIGIN,
} from '../../shared/musique.js';
import { cleanScene, mergeEdit, EDIT_FIELDS } from '../../shared/scenes.js';

const ID = '37i9dQZF1DXcBWIGoYBM5M';

test('liens Spotify : adresse web (avec ou sans langue), URI, refus du reste', () => {
  assert.deepEqual(parseSpotify(`https://open.spotify.com/playlist/${ID}?si=abc`), { kind: 'playlist', id: ID, uri: `spotify:playlist:${ID}` });
  assert.deepEqual(parseSpotify(`https://open.spotify.com/intl-fr/track/${ID}`), { kind: 'track', id: ID, uri: `spotify:track:${ID}` });
  assert.equal(parseSpotify(`spotify:album:${ID}`).kind, 'album');
  for (const bad of [`http://open.spotify.com/playlist/${ID}`, `https://open.spotify.com/artist/${ID}`, `https://evil.example/playlist/${ID}`,
    'https://open.spotify.com/playlist/court', `spotify:show:${ID}`, '', null, 'javascript:alert(1)', `https://open.spotify.com.evil.example/track/${ID}`]) {
    assert.equal(parseSpotify(bad), null, String(bad));
  }
});

test('liens YouTube : vidéo, playlist, vidéo dans une playlist, formats courts ; refus du reste', () => {
  assert.deepEqual(parseYoutube('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { video: 'dQw4w9WgXcQ', list: null });
  assert.deepEqual(parseYoutube('https://youtu.be/dQw4w9WgXcQ?t=42'), { video: 'dQw4w9WgXcQ', list: null });
  assert.deepEqual(parseYoutube('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG'), { video: null, list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
  assert.deepEqual(parseYoutube('https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG'), { video: 'dQw4w9WgXcQ', list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
  assert.equal(parseYoutube('https://www.youtube.com/shorts/dQw4w9WgXcQ').video, 'dQw4w9WgXcQ');
  assert.equal(parseYoutube('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ').video, 'dQw4w9WgXcQ');
  assert.equal(parseYoutube('https://music.youtube.com/watch?v=dQw4w9WgXcQ').video, 'dQw4w9WgXcQ');
  for (const bad of ['https://www.youtube.com/watch?v=court', 'https://vimeo.com/123', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/channel/UCabc', 'ftp://youtu.be/dQw4w9WgXcQ', 'pas un lien', '']) {
    assert.equal(parseYoutube(bad), null, bad);
  }
  assert.deepEqual(parseMusicLink(`https://open.spotify.com/album/${ID}`), { kind: 'spotify', uri: `spotify:album:${ID}` });
  assert.deepEqual(parseMusicLink('https://youtu.be/dQw4w9WgXcQ'), { kind: 'youtube', video: 'dQw4w9WgXcQ', list: null });
  assert.equal(parseMusicLink('https://example.com'), null);
});

test('musique d’une scène : normalisée, bornée, abîmée → rien ; lien rendu', () => {
  assert.deepEqual(cleanMusic({ kind: 'spotify', uri: `https://open.spotify.com/playlist/${ID}`, title: '  Thème\n de la  taverne ', auto: true, x: 1 }),
    { kind: 'spotify', uri: `spotify:playlist:${ID}`, title: 'Thème de la taverne', auto: true });
  assert.deepEqual(cleanMusic({ kind: 'youtube', video: 'dQw4w9WgXcQ', auto: 'oui' }), { kind: 'youtube', video: 'dQw4w9WgXcQ', list: null, title: '', auto: false });
  assert.equal(cleanMusic({ kind: 'youtube', video: '"><script>' }), null);
  assert.equal(cleanMusic({ kind: 'deezer', uri: 'x' }), null);
  assert.equal(cleanMusic('spotify'), null);
  assert.equal(cleanMusic({ kind: 'spotify', uri: `spotify:track:${ID}`, title: 'x'.repeat(300) }).title.length, 100);
  assert.equal(musicLink({ kind: 'spotify', uri: `spotify:track:${ID}` }), `https://open.spotify.com/track/${ID}`);
  assert.equal(musicLink({ kind: 'youtube', video: null, list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' }), 'https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
  assert.equal(musicLink(null), '');
});

test('plan de séance : la musique d’une scène est gardée, et une scène envoyée sans elle la garde', () => {
  assert.ok(!EDIT_FIELDS.includes('music'), 'champ facultatif à l’édition (clients d’avant)');
  const s = cleanScene({ id: 'sabc123', title: 'T', music: { kind: 'youtube', video: 'dQw4w9WgXcQ', auto: true } });
  assert.equal(s.music.video, 'dQw4w9WgXcQ');
  assert.equal(cleanScene({ id: 'sabc123', title: 'T' }).music, null);
  const prev = { scenes: [s] };
  assert.equal(mergeEdit(prev, { scenes: [{ id: 'sabc123', title: 'T2' }] }).scenes[0].music.video, 'dQw4w9WgXcQ');
  assert.equal(mergeEdit(prev, { scenes: [{ id: 'sabc123', title: 'T2', music: null }] }).scenes[0].music, null);
});

test('lecteur intégré : youtube-nocookie.com, API postMessage, origine ; commandes', () => {
  const src = youtubeEmbedSrc({ video: 'dQw4w9WgXcQ', list: null }, 'https://grimoire.example', { autoplay: true });
  const u = new URL(src);
  assert.equal(u.origin, YT_ORIGIN);
  assert.equal(u.pathname, '/embed/dQw4w9WgXcQ');
  assert.equal(u.searchParams.get('enablejsapi'), '1');
  assert.equal(u.searchParams.get('origin'), 'https://grimoire.example');
  assert.equal(u.searchParams.get('autoplay'), '1');
  const pl = new URL(youtubeEmbedSrc({ video: null, list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' }, ''));
  assert.equal(pl.pathname, '/embed/videoseries');
  assert.equal(pl.searchParams.get('list'), 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
  assert.equal(pl.searchParams.get('autoplay'), null);
  assert.deepEqual(JSON.parse(ytCommand('setVolume', [40])), { event: 'command', func: 'setVolume', args: [40] });
  assert.equal(cleanCorner('tl'), 'tl');
  assert.equal(cleanCorner('milieu'), 'br');
  assert.equal(cleanVolume(140), 100);
  assert.equal(cleanVolume('x', 50), 50);
});

test('réponses de Spotify réduites ; champs de 2026 (items au lieu de tracks) ; codes d’erreur', () => {
  assert.deepEqual(playerView(null), { playing: false, device: null, item: null, context: null, shuffle: false });
  const p = playerView({ is_playing: true, device: { id: 'd1', name: 'TV', type: 'TV', is_active: true, volume_percent: 30 }, item: { name: 'Air', uri: `spotify:track:${ID}`, artists: [{ name: 'A' }, { name: 'B' }] }, context: { uri: `spotify:playlist:${ID}` } });
  assert.equal(p.device.volume, 30);
  assert.deepEqual(p.item.artists, ['A', 'B']);
  assert.equal(deviceView({ id: 'x', volume_percent: null, supports_volume: false }).volume, null);
  assert.equal(playlistView({ id: ID, name: 'P', items: { total: 4 }, owner: { id: 'moi' } }, 'moi').total, 4);
  assert.equal(playlistView({ id: ID, name: 'P', tracks: { total: 2 }, owner: { id: 'autre' } }, 'moi').mine, false);
  assert.equal(playlistView({ id: ID, name: 'P' }).total, null, 'contenu absent d’une playlist d’un autre');
  assert.deepEqual(trackView({ uri: `spotify:track:${ID}`, name: 'N', artists: [{ name: 'A' }], album: { name: 'Al' }, duration_ms: 61000 }), { uri: `spotify:track:${ID}`, name: 'N', artists: ['A'], album: 'Al', ms: 61000 });
  assert.equal(durationText(61000), '1:01');
  assert.equal(spotifyErrorCode(403, { error: { reason: 'PREMIUM_REQUIRED' } }), 'spotify_premium');
  assert.equal(spotifyErrorCode(404, { error: { reason: 'NO_ACTIVE_DEVICE' } }), 'spotify_no_device');
  assert.equal(spotifyErrorCode(404, { error: { message: 'Device not found' } }), 'spotify_no_device');
  assert.equal(spotifyErrorCode(401, {}), 'spotify_relink');
  assert.equal(spotifyErrorCode(403, { error: { message: 'User not registered in the Developer Dashboard' } }), 'spotify_forbidden');
  assert.equal(spotifyErrorCode(429, null), 'spotify_rate');
  assert.equal(spotifyErrorCode(500, null), 'spotify_error');
  assert.ok(SPOTIFY_SCOPES.includes('user-modify-playback-state') && !SPOTIFY_SCOPES.includes('user-read-private'), 'aucun droit superflu');
});
