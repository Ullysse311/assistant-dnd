// Ambiance sonore sur l'écran de table (2.9, M11) : fichiers audio du MJ, ambiances, diffusion, écran de table
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B, tok, ref;
const events = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** WAV PCM 8 bits, mono, 8 kHz, `ms` millisecondes de silence. */
function wav(ms = 100) {
  const n = Math.round(8 * ms);
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60, 1)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, 0]), Buffer.alloc(200, 0)]);
async function send(client, path, buf, name = 'son.wav', base = srv.base) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  const r = await fetch(`${base}${path}`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  let body = null; try { body = await r.json(); } catch { /* */ }
  return { status: r.status, body };
}
const up = (client, buf, name) => send(client, `${B}/ambiance/files`, buf, name);
const display = (t = tok) => srv.client().get(`/api/display/${t}/audio`);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { events.push({ payload, allow }); return pub(cid, payload, allow); };
  const t = (await P.gm.post(`${B}/display-tokens`, { label: 'Salon' })).body;
  tok = t.token; ref = t.ref;
});
after(async () => { await srv.close(); });

let wavId, oggId, mp3Id;
test('fichiers audio : reconnus par leurs premiers octets, MJ seulement, jamais lisibles par un joueur', async () => {
  const a = await up(P.gm, wav(), 'taverne.wav');
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.mime, 'audio/wav');
  assert.equal(a.body.name, 'taverne', 'extension retirée du nom');
  wavId = a.body.id;
  oggId = (await up(P.gm, OGG, 'orage.ogg')).body.id;
  mp3Id = (await up(P.gm, MP3, 'porte.mp3')).body.id;
  const rows = srv.ctx.db.prepare('SELECT id, mime, visibility FROM assets WHERE id IN (?, ?, ?)').all(wavId, oggId, mp3Id);
  assert.deepEqual(rows.map((r) => r.visibility), ['gm', 'gm', 'gm'], 'toujours réservés aux MJ');
  assert.deepEqual(rows.map((r) => r.mime).sort(), ['audio/mpeg', 'audio/ogg', 'audio/wav']);
  // un joueur ou un invité n'envoie pas de son ; une image n'est pas un son ; le type annoncé ne compte pas
  assert.equal((await up(P.julien, wav(), 'x.wav')).status, 403);
  assert.equal((await up(P.guest, wav(), 'x.wav')).status, 403);
  const png = await up(P.gm, PNG, 'faux.mp3');
  assert.equal(png.status, 400);
  assert.match(png.body.error.message, /Fichier audio non reconnu/);
  // le son ne passe pas par l'envoi de fichiers ordinaire (ni pour le MJ ni pour un joueur)
  const gen = await send(P.gm, `${B}/assets`, wav(), 'x.wav');
  assert.equal(gen.status, 400);
  assert.match(gen.body.error.message, /écran Ambiance/);
  assert.equal((await send(P.julien, `${B}/assets`, wav(), 'x.wav')).status, 400);
  // lecture : MJ oui, joueur jamais (même avec l'identifiant)
  assert.equal((await fetch(`${srv.base}${B}/assets/${wavId}`, { headers: { cookie: P.gm.cookie } })).status, 200);
  assert.equal((await P.julien.get(`${B}/assets/${wavId}`)).status, 404);
  assert.equal((await P.guest.get(`${B}/assets/${wavId}`)).status, 404);
  // rester réservé aux MJ : impossible de le publier au groupe
  assert.equal((await P.gm.patch(`${B}/assets/${wavId}`, { visibility: 'group' })).status, 403);
  // liste : MJ seulement
  const lib = await P.gm.get(`${B}/ambiance`);
  assert.equal(lib.status, 200);
  assert.equal(lib.body.files.length, 3);
  assert.equal(lib.body.limits.maxMb, 20);
  assert.equal((await P.julien.get(`${B}/ambiance`)).status, 403);
  // renommer (tout MJ)
  const rn = await P.gm.patch(`${B}/ambiance/files/${mp3Id}`, { name: '  Porte qui grince ' });
  assert.equal(rn.status, 200);
  assert.equal(rn.body.name, 'Porte qui grince');
  assert.equal((await P.julien.patch(`${B}/ambiance/files/${mp3Id}`, { name: 'x' })).status, 403);
  assert.equal((await P.gm.patch(`${B}/ambiance/files/${mp3Id}`, { name: '' })).status, 400);
});

test('fichiers audio : taille bornée (MAX_AUDIO_MB) et place de la campagne', async () => {
  const s2 = await startServer({ MAX_AUDIO_MB: '1' });
  try {
    const gm = await s2.userClient('meneur', { isAdmin: true });
    const cid = (await gm.post('/api/campaigns', { name: 'Petite' })).body.id;
    const big = await send(gm, `/api/campaigns/${cid}/ambiance/files`, wav(140000), 'long.wav', s2.base);
    assert.equal(big.status, 413, 'au-delà de 1 Mo');
    assert.equal((await send(gm, `/api/campaigns/${cid}/ambiance/files`, wav(100000), 'ok.wav', s2.base)).status, 201);
    // quota de place de la campagne (2.6) : 1 Mo, déjà presque plein
    assert.equal((await gm.post(`/api/admin/campaigns/${cid}/quota`, { storageMb: 1, confirm: true })).status, 200);
    const full = await send(gm, `/api/campaigns/${cid}/ambiance/files`, wav(60000), 'trop.wav', s2.base);
    assert.equal(full.status, 413);
    assert.equal(full.body.error.code, 'quota_storage');
  } finally { await s2.close(); }
});

let tavern, forest;
test('ambiances : MJ seulement, pistes de la campagne, version, jamais par les routes communes', async () => {
  for (const c of [P.julien, P.guest]) assert.equal((await c.post(`${B}/ambiance/items`, { name: 'X' })).status, 403);
  assert.equal((await P.gm.post(`${B}/ambiance/items`, { name: '' })).status, 400);
  const c = await P.gm.post(`${B}/ambiance/items`, { name: 'Taverne', tracks: [{ asset: wavId, role: 'bed', vol: 60 }, { asset: oggId, role: 'bed', vol: 30, fadeIn: 5 }, { asset: mp3Id, role: 'fx', loop: true }] });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  tavern = c.body;
  assert.equal(tavern.tracks.length, 3);
  assert.equal(tavern.tracks[2].loop, false, 'un bruitage ne boucle pas');
  assert.ok(tavern.tracks.every((t) => t.id && !t.missing));
  forest = (await P.gm.post(`${B}/ambiance/items`, { name: 'Forêt la nuit', tracks: [{ asset: oggId, role: 'bed' }] })).body;
  // une piste doit citer un fichier audio de la campagne (pas une image, pas un fichier inventé)
  const img = (await (async () => { const fd = new FormData(); fd.append('file', new Blob([PNG]), 'i.png'); return (await fetch(`${srv.base}${B}/assets`, { method: 'POST', body: fd, headers: { cookie: P.gm.cookie, 'x-grimoire': '1' } })).json(); })()).id;
  assert.equal((await P.gm.post(`${B}/ambiance/items`, { name: 'Faux', tracks: [{ asset: img }] })).status, 400);
  assert.equal((await P.gm.post(`${B}/ambiance/items`, { name: 'Faux', tracks: [{ asset: 'Inconnu12345' }] })).status, 400);
  // routes communes des entrées : refusées
  assert.equal((await P.gm.post(`${B}/entries`, { type: 'ambiance', title: 'Contrebande' })).status, 403);
  assert.equal((await P.gm.patch(`${B}/entries/${tavern.id}`, { title: 'Autre' })).status, 403);
  assert.equal((await P.julien.get(`${B}/entries/${tavern.id}`)).status, 404, 'un joueur ne lit pas une ambiance');
  // modification avec version ; conflit si elle a changé entre-temps
  const u = await P.gm.patch(`${B}/ambiance/items/${tavern.id}`, { name: 'Taverne du port', ifVersion: tavern.version });
  assert.equal(u.status, 200);
  assert.equal(u.body.name, 'Taverne du port');
  assert.equal((await P.gm.patch(`${B}/ambiance/items/${tavern.id}`, { name: 'Vieille', ifVersion: tavern.version })).status, 409);
  tavern = u.body;
  assert.equal((await P.julien.patch(`${B}/ambiance/items/${tavern.id}`, { name: 'x' })).status, 403);
  const lib = (await P.gm.get(`${B}/ambiance`)).body;
  assert.deepEqual(lib.items.map((x) => x.name), ['Forêt la nuit', 'Taverne du port']);
});

test('diffusion : lancer, fondu enchaîné, bruitage, pause, volume, arrêter, tout couper ; l’écran ne lit que ce qui est diffusé', async () => {
  // rien ne joue : l'écran ne lit aucun fichier
  let d = (await display()).body;
  assert.equal(d.off, false);
  assert.equal(d.ready, true, 'la campagne a des ambiances');
  assert.equal(d.bed, null);
  assert.equal((await srv.client().get(`/api/display/${tok}/audio/${wavId}`)).status, 404);
  // un joueur ne pilote rien
  assert.equal((await P.julien.post(`${B}/ambiance/live`, { action: 'play', ambianceId: tavern.id })).status, 403);
  assert.equal((await P.julien.get(`${B}/ambiance/live`)).status, 403);
  events.length = 0;
  let live = await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: tavern.id });
  assert.equal(live.status, 200, JSON.stringify(live.body));
  assert.equal(live.body.current.name, 'Taverne du port');
  assert.equal(live.body.bed.tracks.length, 2, 'deux couches de fond superposées');
  assert.equal(live.body.playing, true);
  // avis temps réel : écrans de table et MJ, jamais un joueur
  const ev = events.find((e) => e.payload.kind === 'ambiance' && e.payload.action === 'live');
  assert.ok(ev, 'avis envoyé');
  assert.equal(ev.allow({ display: true }), true);
  assert.equal(ev.allow({ isGm: true }), true);
  assert.equal(ev.allow({ isGm: false, role: 'player' }), false);
  d = (await display()).body;
  assert.equal(d.bed.tracks.length, 2);
  assert.deepEqual(d.bed.tracks.map((t) => t.vol), [60, 30]);
  assert.equal(d.bed.tracks[1].fadeIn, 5);
  assert.ok(d.bed.tracks.every((t) => t.src.startsWith(`/api/display/${tok}/audio/`)));
  assert.equal(d.preload.length, 1, 'le bruitage de l’ambiance est préchargé');
  // ni nom d'ambiance ni nom de fichier pour l'écran
  assert.ok(!JSON.stringify(d).includes('Taverne') && !JSON.stringify(d).includes('orage') && !JSON.stringify(d).includes('Porte'), JSON.stringify(d));
  // fichiers diffusés : lisibles par l'écran ; un autre jeton ou un fichier non diffusé : non
  const f = await fetch(`${srv.base}/api/display/${tok}/audio/${wavId}`);
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('content-type'), 'audio/wav');
  assert.equal(f.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`${srv.base}/api/display/${tok}/audio/${mp3Id}`)).status, 200, 'bruitage de l’ambiance en cours');
  const lonely = (await up(P.gm, wav(50), 'secret.wav')).body.id;
  assert.equal((await fetch(`${srv.base}/api/display/${tok}/audio/${lonely}`)).status, 404, 'fichier non diffusé');
  assert.equal((await fetch(`${srv.base}/api/display/inconnu-inconnu-inconnu/audio/${wavId}`)).status, 404);
  // bruitage ponctuel
  const fx = await P.gm.post(`${B}/ambiance/live`, { action: 'fx', ambianceId: tavern.id, trackId: tavern.tracks[2].id });
  assert.equal(fx.status, 200);
  d = (await display()).body;
  assert.equal(d.fx.length, 1);
  assert.ok(d.fx[0].age < 5000);
  assert.equal(d.fx[0].vol, 90);
  assert.equal((await P.gm.post(`${B}/ambiance/live`, { action: 'fx', ambianceId: tavern.id, trackId: 'zzz' })).status, 404);
  // fondu enchaîné vers une autre ambiance : nouvelle clé de couche
  const k1 = d.bed.key;
  live = await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: forest.id });
  d = (await display()).body;
  assert.notEqual(d.bed.key, k1);
  assert.equal(d.bed.tracks.length, 1);
  assert.equal((await fetch(`${srv.base}/api/display/${tok}/audio/${wavId}`)).status, 404, 'la taverne n’est plus diffusée');
  // pause, volume général
  await P.gm.post(`${B}/ambiance/live`, { action: 'pause' });
  assert.equal((await display()).body.paused, true);
  await P.gm.post(`${B}/ambiance/live`, { action: 'resume' });
  assert.equal((await P.gm.post(`${B}/ambiance/live`, { action: 'volume', master: 101 })).status, 400);
  assert.equal((await P.gm.post(`${B}/ambiance/live`, { action: 'volume', master: 35 })).body.master, 35);
  assert.equal((await display()).body.master, 35);
  assert.equal((await P.gm.post(`${B}/ambiance/live`, { action: 'danse' })).status, 400);
  // arrêter (fondu de sortie des pistes) puis tout couper (net, bruitages compris)
  await P.gm.post(`${B}/ambiance/live`, { action: 'stop' });
  d = (await display()).body;
  assert.equal(d.bed, null);
  assert.deepEqual(d.stop, { cut: false });
  assert.equal(d.preload.length, 0);
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: tavern.id });
  await P.gm.post(`${B}/ambiance/live`, { action: 'fx', ambianceId: tavern.id, trackId: tavern.tracks[2].id });
  await P.gm.post(`${B}/ambiance/live`, { action: 'cut' });
  d = (await display()).body;
  assert.equal(d.bed, null);
  assert.deepEqual(d.stop, { cut: true });
  assert.deepEqual(d.fx, []);
  assert.equal((await fetch(`${srv.base}/api/display/${tok}/audio/${mp3Id}`)).status, 404);
});

test('2.13 (BK2) : l’ambiance en cours survit à un redémarrage du serveur (état durable), puis s’oublie à l’échéance', async () => {
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: tavern.id });
  await P.gm.post(`${B}/ambiance/live`, { action: 'volume', master: 55 });
  const before = (await display()).body;
  assert.ok(before.bed, 'une couche de fond joue');
  // redémarrage : la mémoire du processus est perdue, la base reste
  srv.ctx.ambianceLive = new Map();
  const after = (await display()).body;
  assert.equal(after.master, 55);
  assert.equal(after.bed?.key, before.bed.key, 'même couche de fond, sans fondu ni relance');
  assert.deepEqual(after.preload, before.preload);
  const row = srv.ctx.db.prepare("SELECT expires_at FROM durable_state WHERE scope = 'ambiance' AND key = ?").get(P.cid);
  assert.ok(row && Date.parse(row.expires_at) > Date.now() + 5 * 3600e3, 'échéance : dernier geste + 6 h');
  // échéance passée : oubliée (comme avant, après six heures sans geste)
  srv.ctx.db.prepare("UPDATE durable_state SET value = json_set(value, '$.at', ?) WHERE scope = 'ambiance' AND key = ?").run(new Date(Date.now() - 7 * 3600e3).toISOString(), P.cid);
  srv.ctx.ambianceLive = new Map();
  assert.equal((await display()).body.bed, null);
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM durable_state WHERE scope = 'ambiance' AND key = ?").get(P.cid).n, 0);
  await P.gm.post(`${B}/ambiance/live`, { action: 'cut' });
});

test('son de l’écran de table : bloqué puis activé, vu par le MJ ; limite de fréquence', async () => {
  let live = (await P.gm.get(`${B}/ambiance/live`)).body;
  const sc = live.screens.find((s) => s.ref === ref);
  assert.ok(sc, 'écran listé');
  assert.equal(sc.online, false);
  assert.equal(sc.sound, null);
  events.length = 0;
  const anon = srv.client();
  assert.equal((await anon.post(`/api/display/${tok}/sound`, { unlocked: false })).status, 200);
  live = (await P.gm.get(`${B}/ambiance/live`)).body;
  assert.equal(live.screens.find((s) => s.ref === ref).sound, 'blocked');
  assert.ok(events.some((e) => e.payload.kind === 'ambiance' && e.payload.action === 'screen' && e.allow({ isGm: true }) && !e.allow({ display: true, isGm: false })));
  await anon.post(`/api/display/${tok}/sound`, { unlocked: true, playing: true });
  live = (await P.gm.get(`${B}/ambiance/live`)).body;
  const on = live.screens.find((s) => s.ref === ref);
  assert.equal(on.sound, 'on');
  assert.equal(on.playing, true);
  assert.equal(on.online, true);
  // sans l'en-tête anti-CSRF : refusé ; jeton inconnu : 404
  assert.equal((await anon.post(`/api/display/${tok}/sound`, { unlocked: true }, { 'x-grimoire': null })).status, 403);
  assert.equal((await anon.post('/api/display/inconnu-inconnu-inconnu/sound', { unlocked: true })).status, 404);
  // limite par écran (30 par minute)
  let last = 200;
  for (let i = 0; i < 32 && last === 200; i++) last = (await anon.post(`/api/display/${tok}/sound`, { unlocked: true, playing: true })).status;
  assert.equal(last, 429);
});

test('module éteint : routes refusées (module_off), rien pour l’écran ; ambiance supprimée = son arrêté', async () => {
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: forest.id });
  assert.ok((await display()).body.bed);
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: ['ambiance'] } } })).status, 200);
  const r = await P.gm.get(`${B}/ambiance`);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'module_off');
  assert.equal((await P.gm.post(`${B}/ambiance/live`, { action: 'stop' })).status, 403);
  const d = (await display()).body;
  assert.equal(d.off, true);
  assert.equal(d.bed, null);
  assert.equal((await fetch(`${srv.base}/api/display/${tok}/audio/${oggId}`)).status, 404);
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: [] } } })).status, 200);
  // revue serveur (2.10) : rallumée, l'ambiance d'avant ne reprend pas toute seule sur l'écran
  assert.equal((await display()).body.bed, null, 'état diffusé oublié avec le module');
  assert.equal((await P.gm.get(`${B}/ambiance/live`)).body.current, null);
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: forest.id });
  // suppression de l'ambiance qui joue : arrêt en fondu ; un joueur ne supprime rien
  assert.equal((await P.julien.del(`${B}/ambiance/items/${forest.id}`)).status, 403);
  assert.equal((await P.gm.del(`${B}/ambiance/items/${forest.id}`)).status, 200);
  const after = (await display()).body;
  assert.equal(after.bed, null);
  assert.deepEqual(after.stop, { cut: false });
  assert.equal((await P.gm.get(`${B}/ambiance/items/${forest.id}`)).status, 404);
  // revue serveur (2.10) : supprimée par la route commune des entrées (corbeille), même effet
  assert.equal((await P.gm.post(`${B}/entries/${forest.id}/restore`)).status, 200);
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: forest.id });
  assert.ok((await display()).body.bed);
  assert.equal((await P.julien.del(`${B}/entries/${forest.id}`)).status, 404, 'un joueur ne la voit pas');
  assert.equal((await P.gm.del(`${B}/entries/${forest.id}`)).status, 200);
  assert.equal((await display()).body.bed, null, 'le son s’arrête');
  // fichier supprimé : la piste est marquée manquante (et ignorée à la lecture)
  assert.equal((await P.julien.del(`${B}/ambiance/files/${oggId}`)).status, 403);
  assert.equal((await P.gm.del(`${B}/ambiance/files/${oggId}`)).status, 200);
  const t = (await P.gm.get(`${B}/ambiance/items/${tavern.id}`)).body;
  assert.equal(t.tracks.find((x) => x.asset === oggId).missing, true);
  const live = (await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: tavern.id })).body;
  assert.equal(live.bed.tracks.length, 1, 'la piste au fichier manquant ne joue pas');
});

test('messages en anglais pour un MJ anglophone', async () => {
  await P.gm.patch('/api/me', { lang: 'en' });
  try {
    const r = await P.gm.post(`${B}/ambiance/items`, { name: 'X', tracks: [{ asset: 'Inconnu12345' }] });
    assert.equal(r.body.error.message, 'Track: audio file not found in this campaign.');
    const png = await up(P.gm, PNG, 'x.png');
    assert.equal(png.body.error.message, 'Audio file not recognized (MP3, OGG/Opus, M4A/AAC, WAV or FLAC).');
  } finally { await P.gm.patch('/api/me', { lang: 'fr' }); }
});

test('campagne archivée : lecture seule (commandes et ambiances refusées), silence sur l’écran de table', async () => {
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: tavern.id });
  assert.ok((await display()).body.bed);
  assert.equal((await P.gm.post(`${B}/lifecycle/archive`)).status, 200);
  try {
    assert.equal((await P.gm.get(`${B}/ambiance`)).status, 200, 'la bibliothèque reste lisible');
    const r = await P.gm.post(`${B}/ambiance/live`, { action: 'cut' });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'campaign_archived');
    assert.equal((await P.gm.post(`${B}/ambiance/items`, { name: 'Nouvelle' })).body.error.code, 'campaign_archived');
    assert.equal((await up(P.gm, wav(), 'x.wav')).body.error.code, 'campaign_archived');
    const d = (await display()).body;
    assert.equal(d.off, true);
    assert.equal(d.bed, null);
  } finally {
    assert.equal((await P.gm.post(`${B}/lifecycle/unarchive`)).status, 200);
  }
  // 2.10 (revue) : l'archivage a oublié l'ambiance en cours ; désarchivée, la campagne ne reprend pas l'ancien son
  const back = (await display()).body;
  assert.equal(back.bed, null, 'pas de reprise de l’ambiance d’avant l’archivage');
});
