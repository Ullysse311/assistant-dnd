// Ambiance sonore (2.9, M11) : logique pure partagée (shared/ambiance.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sniffAudio, isAudioMime, AUDIO_TYPES, cleanTrack, cleanTracks, trackDefaults, trackCounts, cleanFade, cleanVol, cleanName, fileLabel,
  bedTracks, fxAssets, pruneFx, allowedAssets, liveExpired, fxToPlay, planBed, fadeOutOf, emptyLive, AMB, FADES,
} from '../../shared/ambiance.js';

const bytes = (...parts) => {
  const out = [];
  for (const p of parts) { if (typeof p === 'string') for (const ch of p) out.push(ch.charCodeAt(0)); else out.push(...p); }
  while (out.length < 16) out.push(0);
  return Uint8Array.from(out);
};

test('fichiers audio reconnus par leurs premiers octets', () => {
  assert.equal(sniffAudio(bytes('OggS', [0, 2])), 'audio/ogg');
  assert.equal(sniffAudio(bytes('fLaC')), 'audio/flac');
  assert.equal(sniffAudio(bytes('RIFF', [36, 0, 0, 0], 'WAVEfmt ')), 'audio/wav');
  assert.equal(sniffAudio(bytes([0, 0, 0, 32], 'ftypM4A ')), 'audio/mp4');
  assert.equal(sniffAudio(bytes([0, 0, 0, 24], 'ftypisom')), 'audio/mp4');
  assert.equal(sniffAudio(bytes('ID3', [4, 0])), 'audio/mpeg');
  assert.equal(sniffAudio(bytes([0xff, 0xfb, 0x90, 0x64])), 'audio/mpeg', 'trame MPEG-1 couche III, 128 kb/s, 44,1 kHz');
  assert.equal(sniffAudio(bytes([0xff, 0xf3, 0x48, 0xc4])), 'audio/mpeg', 'MPEG-2 couche III');
  assert.equal(sniffAudio(bytes([0xff, 0xf1, 0x50, 0x80])), 'audio/aac', 'AAC brut (ADTS)');
  // jamais une image, un PDF, ni une trame impossible
  for (const b of [
    bytes([0x89], 'PNG\r\n'), bytes([0xff, 0xd8, 0xff, 0xe0]), bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), bytes([0, 0, 0, 28], 'ftypavif'), bytes('%PDF-1.7'),
    bytes([0xff, 0xfb, 0xf0, 0x00]) /* débit 1111 */, bytes([0xff, 0xfb, 0x9c, 0x00]) /* fréquence réservée */, bytes([0xff, 0xf9 & 0xe9, 0x90, 0]) /* version réservée */,
    bytes('hello world!'),
  ]) assert.equal(sniffAudio(b), null, Array.from(b.slice(0, 8)).join(','));
  assert.equal(sniffAudio(Uint8Array.from([0x4f, 0x67, 0x67, 0x53])), null, 'trop court');
  assert.equal(sniffAudio(null), null);
  assert.ok(Object.keys(AUDIO_TYPES).every(isAudioMime));
  assert.equal(isAudioMime('image/png'), false);
  assert.equal(isAudioMime('audio/x-evil'), false);
});

test('pistes : valeurs par défaut, bornes, un bruitage ne boucle jamais', () => {
  assert.equal(cleanTrack({ role: 'bed' }), null, 'sans fichier : écartée');
  assert.equal(cleanTrack({ asset: '../etc/passwd' }), null);
  const bed = cleanTrack({ asset: 'abcdefABCDEF' });
  assert.deepEqual(bed, { id: '', asset: 'abcdefABCDEF', role: 'bed', ...trackDefaults('bed') });
  assert.equal(bed.loop, true);
  const fx = cleanTrack({ asset: 'abcdefABCDEF', role: 'fx', loop: true, vol: 140, fadeIn: -3, fadeOut: 99 });
  assert.equal(fx.loop, false, 'un bruitage ne boucle pas');
  assert.equal(fx.vol, 100);
  assert.equal(fx.fadeIn, 0);
  assert.equal(fx.fadeOut, AMB.fade);
  assert.equal(cleanTrack({ asset: 'abcdefABCDEF', role: 'weird' }).role, 'bed');
  assert.equal(cleanTrack({ asset: 'abcdefABCDEF', loop: false }).loop, false);
  assert.equal(cleanFade(1.26), 1.5);
  assert.equal(cleanFade('x', 2), 2);
  assert.equal(cleanVol(-5), 0);
  assert.equal(cleanVol(55.4), 55);
  assert.ok(FADES.every((f) => cleanFade(f) === f));
});

test('liste de pistes : identifiants uniques complétés, au plus AMB.tracks', () => {
  let seed = 0;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const list = cleanTracks([{ id: 'a1', asset: 'abcdefABCDEF' }, { id: 'a1', asset: 'abcdefABCDEG' }, { asset: 'abcdefABCDEH', role: 'fx' }, null, { id: 'BAD ID', asset: 'abcdefABCDEJ' }], rnd);
  assert.equal(list.length, 4);
  assert.equal(new Set(list.map((t) => t.id)).size, 4);
  assert.equal(list[0].id, 'a1');
  assert.ok(list.every((t) => /^[a-z0-9]{1,12}$/.test(t.id)));
  assert.deepEqual(trackCounts(list), { bed: 3, fx: 1 });
  const many = cleanTracks(Array.from({ length: 30 }, (_, i) => ({ asset: `abcdef${String(i).padStart(6, '0')}` })));
  assert.equal(many.length, AMB.tracks);
  assert.deepEqual(cleanTracks('pas une liste'), []);
});

test('noms : sans caractère de contrôle, extension retirée', () => {
  assert.equal(cleanName('  Taverne\u0007  du\n port '), 'Taverne du port');
  assert.equal(cleanName('x'.repeat(200)).length, AMB.name);
  assert.equal(fileLabel('taverne_01.mp3'), 'taverne_01');
  assert.equal(fileLabel('Orage.OGG'), 'Orage');
  assert.equal(fileLabel('sans extension'), 'sans extension');
  assert.equal(cleanName(42), '');
});

test('état diffusé : couche de fond, bruitages, fichiers permis à l’écran de table', () => {
  const tracks = [
    { id: 'a', asset: 'AAAAAAAAAAAA', role: 'bed', vol: 70, loop: true, fadeIn: 2, fadeOut: 3 },
    { id: 'b', asset: 'BBBBBBBBBBBB', role: 'bed', vol: 40, loop: true, fadeIn: 0, fadeOut: 1 },
    { id: 'c', asset: 'CCCCCCCCCCCC', role: 'fx', vol: 90, loop: false, fadeIn: 0, fadeOut: 0 },
    { id: 'd', asset: 'GONEGONEGONE', role: 'bed', vol: 50, loop: true, fadeIn: 0, fadeOut: 0 },
  ];
  const exists = (a) => a !== 'GONEGONEGONE';
  assert.deepEqual(bedTracks(tracks, exists).map((t) => t.id), ['a', 'b'], 'fichier supprimé : piste ignorée');
  assert.deepEqual(fxAssets(tracks, exists), ['CCCCCCCCCCCC']);
  const t0 = Date.parse('2026-12-07T20:00:00Z');
  const fx = [{ n: 1, asset: 'OLDOLDOLDOLD', at: new Date(t0 - AMB.fxWindowMs - 1).toISOString() }, { n: 2, asset: 'NEWNEWNEWNEW', at: new Date(t0 - 1000).toISOString() }];
  assert.deepEqual(pruneFx(fx, t0).map((x) => x.n), [2]);
  const live = { ...emptyLive(), bed: { key: 'b1', tracks: bedTracks(tracks, exists) }, pool: ['CCCCCCCCCCCC'], fx };
  assert.deepEqual([...allowedAssets(live, t0)].sort(), ['AAAAAAAAAAAA', 'BBBBBBBBBBBB', 'CCCCCCCCCCCC', 'NEWNEWNEWNEW']);
  assert.equal(allowedAssets(null, t0).size, 0);
  assert.equal(allowedAssets(emptyLive(), t0).size, 0, 'rien ne joue : aucun fichier');
  assert.equal(liveExpired({ at: new Date(t0 - (AMB.idleH * 3600000 + 1)).toISOString() }, t0), true);
  assert.equal(liveExpired({ at: new Date(t0 - 60000).toISOString() }, t0), false);
  assert.equal(liveExpired(emptyLive(), t0), false);
});

test('lecteur : bruitages joués une fois, jamais en retard ; fondu enchaîné à chaque nouvelle couche', () => {
  const fx = [{ n: 3, age: 500 }, { n: 5, age: 100 }, { n: 4, age: 30000 }];
  const a = fxToPlay(fx, -1);
  assert.deepEqual(a.play.map((x) => x.n), [3, 5], 'le bruitage arrivé trop tard est ignoré');
  assert.equal(a.last, 5);
  assert.deepEqual(fxToPlay(fx, 5).play, [], 'déjà joués');
  assert.deepEqual(fxToPlay([{ n: 6, age: 0 }], 5).play.map((x) => x.n), [6]);
  assert.deepEqual(fxToPlay(null, 2), { play: [], last: 2 });
  // couche de fond
  const bed = { key: 'b7', tracks: [{ id: 'x' }, { id: 'y' }] };
  assert.deepEqual(planBed(null, [], bed), { stop: [], start: bed.tracks, same: false });
  assert.deepEqual(planBed('b7', ['b7:x', 'b7:y'], bed), { stop: [], start: [], same: true });
  assert.deepEqual(planBed('b7', ['b7:x'], { key: 'b9', tracks: [{ id: 'z' }] }), { stop: ['b7:x'], start: [{ id: 'z' }], same: false });
  assert.deepEqual(planBed('b7', ['b7:x'], null), { stop: ['b7:x'], start: [], same: false });
  assert.deepEqual(planBed(null, [], null), { stop: [], start: [], same: true });
  assert.equal(fadeOutOf({ fadeOut: 3 }, false), 3);
  assert.equal(fadeOutOf({ fadeOut: 3 }, true), 0.2, 'tout couper : presque net, sans claquement');
});
