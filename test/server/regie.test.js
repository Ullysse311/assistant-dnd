// Régie de l'écran de table et ce qui réagit tout seul (3.0, lot 4, ecran-cinema : MJ1, VP7, VP25, VP35, VP37, MJ11) :
// droits, gestes, ce que voit l'écran (rien de caché), aperçu du MJ, voix éphémère, ouverture, ambiance automatique.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B, tok;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
function wav(ms = 100) {
  const n = Math.round(8 * ms);
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
async function send(client, path, buf, name, fields = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(`${srv.base}${path}`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return r.json();
}
const regie = (body, c = P.gm) => c.post(`${B}/regie`, body);
const tv = async () => (await srv.client().get(`/api/display/${tok}`)).body;
/** Écoute un flux SSE ; rend { got, stop }. */
async function listen(url, cookie) {
  const ctl = new AbortController();
  const res = await fetch(url, { signal: ctl.signal, headers: cookie ? { cookie } : {} });
  const reader = res.body.getReader(); const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* coupé */ } })();
  await pause(60);
  return { got, text: () => got.join(''), stop: async () => { ctl.abort(); await pump; } };
}

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tok = (await P.gm.post(`${B}/display-tokens`, { label: 'Salon' })).body.token;
});
after(async () => { await srv.close(); });

test('régie : MJ seulement (lecture, gestes, aperçu, voix)', async () => {
  for (const c of [P.julien, P.guest]) {
    assert.equal((await c.get(`${B}/regie`)).status, 403);
    assert.equal((await regie({ action: 'black' }, c)).status, 403);
    assert.equal((await c.get(`${B}/regie/apercu`)).status, 403);
    assert.equal((await c.post(`${B}/regie/voix`, { level: 0.5 })).status, 403);
  }
  assert.equal((await srv.client().get(`${B}/regie`)).status, 401);
  const v = (await P.gm.get(`${B}/regie`)).body;
  assert.equal(v.black, false); assert.deepEqual(v.camera, { mode: 'auto', shot: 'overview' }); assert.deepEqual(v.queue, []);
  assert.equal((await regie({ action: 'inconnu' })).status, 400);
});

test('écran noir, minuteur, caméra : gestes du MJ vus par l’écran de table', async () => {
  assert.equal((await regie({ action: 'black', on: true })).body.black, true);
  assert.equal((await tv()).regie.black, true);
  assert.equal((await regie({ action: 'black', on: false })).body.black, false);
  assert.equal((await regie({ action: 'timer', minutes: 999 })).status, 400);
  const t = (await regie({ action: 'timer', minutes: 5, label: 'Pause des héros' })).body.timer;
  assert.equal(t.label, 'Pause des héros');
  const left = (Date.parse(t.endsAt) - Date.now()) / 1000;
  assert.ok(left > 290 && left <= 300, String(left));
  assert.equal((await tv()).regie.timer.label, 'Pause des héros');
  assert.equal((await regie({ action: 'timer', minutes: 0 })).body.timer, null);
  assert.equal((await tv()).regie.timer, null);
  // choisir un plan, c'est reprendre la main
  assert.deepEqual((await regie({ action: 'camera', shot: 'active' })).body.camera, { mode: 'director', shot: 'active' });
  assert.deepEqual((await tv()).regie.camera, { mode: 'director', shot: 'active' });
  assert.deepEqual((await regie({ action: 'camera', mode: 'auto' })).body.camera, { mode: 'auto', shot: 'active' });
  assert.equal((await regie({ action: 'camera', shot: 'drone' })).status, 400);
});

test('PNJ qui parle : fiche publiée seulement, sinon nom saisi ; rien d’un PNJ caché ni de son portrait privé', async () => {
  const secret = (await P.gm.post(`${B}/entries`, { type: 'npc', title: 'FUITE-PNJ-SECRET', body: 'x', visibility: 'gm' })).body;
  const r = await regie({ action: 'npc', entryId: secret.id, line: 'Je suis le traître.' });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'not_published');
  assert.ok(!JSON.stringify(await tv()).includes('FUITE-PNJ-SECRET'));
  // portrait privé sur un PNJ publié : le nom part, pas l'image
  const priv = await send(P.gm, `${B}/assets`, PNG, 'p.png', { visibility: 'gm' });
  const pub = (await P.gm.post(`${B}/entries`, { type: 'npc', title: 'Hamlin le passeur', body: 'Passeur du gué.', visibility: 'group', data: { portrait: priv.id } })).body;
  assert.equal((await regie({ action: 'npc', entryId: pub.id, line: '' })).status, 400, 'réplique obligatoire');
  const v = (await regie({ action: 'npc', entryId: pub.id, line: 'Trois pièces pour traverser.' })).body;
  assert.equal(v.npc.ref.title, 'Hamlin le passeur');
  let s = await tv();
  assert.equal(s.regie.npc.name, 'Hamlin le passeur'); assert.equal(s.regie.npc.line, 'Trois pièces pour traverser.');
  assert.equal(s.regie.npc.image, null, 'portrait réservé au MJ : jamais à l’écran');
  assert.equal((await srv.client().get(`/api/display/${tok}/assets/${priv.id}`)).status, 404);
  // portrait publié : servi à l'écran, et seulement celui-là
  const img = await send(P.gm, `${B}/assets`, PNG, 'q.png', { visibility: 'group' });
  await P.gm.patch(`${B}/entries/${pub.id}`, { data: { portrait: img.id } });
  s = await tv();
  assert.match(s.regie.npc.image, new RegExp(`/api/display/.+/assets/${img.id}$`));
  assert.equal((await srv.client().get(`/api/display/${tok}/assets/${img.id}`)).status, 200);
  // nom saisi par le MJ (silhouette inconnue)
  s = (await regie({ action: 'npc', name: 'Une voix dans le noir', line: 'Partez.' })).body;
  assert.equal(s.npc.name, 'Une voix dans le noir'); assert.equal(s.npc.n, 2);
  // la fiche repasse au MJ : son nom disparaît de l'écran
  await regie({ action: 'npc', entryId: pub.id, line: 'Encore moi.' });
  await P.gm.patch(`${B}/entries/${pub.id}`, { visibility: 'gm' });
  assert.equal((await tv()).regie.npc, null);
  await P.gm.patch(`${B}/entries/${pub.id}`, { visibility: 'group' });
  assert.equal((await regie({ action: 'quiet' })).body.npc, null);
  assert.equal((await tv()).regie.npc, null);
});

test('file de la régie : prochaine révélation, prochain plan, prochaine réplique ; montrée d’un geste ; rien de non publié', async () => {
  const lieu = (await P.gm.post(`${B}/entries`, { type: 'place', title: 'La tour penchée', body: 'Une tour.', visibility: 'gm' })).body;
  const r1 = await regie({ action: 'queue', op: 'add', item: { kind: 'reveal', ref: lieu.id, label: 'Tour' } });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.queue[0].ref.title, 'La tour penchée'); assert.equal(r1.body.queue[0].ref.published, false);
  await regie({ action: 'queue', op: 'add', item: { kind: 'shot', shot: 'overview' } });
  await regie({ action: 'queue', op: 'add', item: { kind: 'npc', name: 'Garde', line: 'Halte !' } });
  assert.equal((await regie({ action: 'queue', op: 'add', item: { kind: 'reveal', ref: 'zzzzzzzzzzzz' } })).status, 404);
  // la file et ses titres ne sortent jamais vers l'écran de table
  assert.ok(!JSON.stringify(await tv()).includes('La tour penchée'));
  // montrer un lieu non publié : refusé, l'élément reste en tête
  const n1 = await regie({ action: 'next' });
  assert.equal(n1.status, 409);
  assert.equal((await P.gm.get(`${B}/regie`)).body.queue.length, 3);
  await P.gm.patch(`${B}/entries/${lieu.id}`, { visibility: 'group' });
  const n2 = (await regie({ action: 'next' })).body;
  assert.equal(n2.queue.length, 2); assert.equal(n2.show.ref.title, 'La tour penchée');
  const s = await tv();
  assert.equal(s.revealed.title, 'La tour penchée'); assert.equal(s.revealed.type, 'place'); assert.equal(s.revealed.regie, true);
  // l'élément voulu, pas le premier
  const id = n2.queue[1].id;
  const n3 = (await regie({ action: 'next', id })).body;
  assert.equal(n3.npc.name, 'Garde'); assert.equal(n3.queue.length, 1);
  const mv = (await regie({ action: 'queue', op: 'remove', id: n3.queue[0].id })).body;
  assert.deepEqual(mv.queue, []);
  assert.equal((await regie({ action: 'next' })).status, 400);
  assert.equal((await regie({ action: 'hide' })).body.show, null);
  // la fiche retirée du groupe disparaît de l'écran même montrée
  await regie({ action: 'show', entryId: lieu.id });
  await P.gm.patch(`${B}/entries/${lieu.id}`, { visibility: 'gm' });
  assert.ok(!JSON.stringify(await tv()).includes('La tour penchée'));
});

test('aperçu de la régie : l’état de l’écran (mêmes filtres), jamais le lien d’une invitation', async () => {
  await P.gm.post(`${B}/entries`, { type: 'quote', title: 'Q MJ', body: 'FUITE-APERCU-MJ', visibility: 'gm' });
  const c = (await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin', init: 12, hp: 7, ac: 15 }, { name: 'FUITE-APERCU-CACHE', init: 30, hp: 40, ac: 18, hidden: true }] })).body;
  const ap = (await P.gm.get(`${B}/regie/apercu`)).body;
  const raw = JSON.stringify(ap);
  for (const m of ['FUITE-APERCU-MJ', 'FUITE-APERCU-CACHE', '"hp"', '"ac"']) assert.ok(!raw.includes(m), `aperçu : ${m}`);
  assert.equal(ap.state.combat.order.length, 1);
  assert.ok(ap.dice && ap.dice.settings, 'les dés aussi');
  // invitation montrée : l'aperçu sait qu'elle est là, sans l'adresse
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  await P.gm.put(`${B}/display/invite`, { token: inv.token });
  const ap2 = (await P.gm.get(`${B}/regie/apercu`)).body;
  assert.equal(ap2.state.invite.hidden, true); assert.equal(ap2.state.invite.url, '');
  assert.ok(!JSON.stringify(ap2).includes(inv.token));
  await P.gm.del(`${B}/display/invite`);
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
});

test('voix du MJ : niveau seul, éphémère, aux seuls écrans de table, et seulement si le MJ l’a permis', async () => {
  await regie({ action: 'npc', name: 'Le passeur', line: 'Hé, vous !' });
  const ecran = await listen(`${srv.base}/api/display/${tok}/events`);
  const joueur = await listen(`${srv.base}${B}/events`, P.julien.cookie);
  const off = (await P.gm.post(`${B}/regie/voix`, { level: 0.7 })).body;
  assert.equal(off.ok, false, 'partage coupé par défaut');
  await regie({ action: 'auto', voice: true });
  const on = (await P.gm.post(`${B}/regie/voix`, { level: 3 })).body;
  assert.equal(on.ok, true); assert.equal(on.sent, 1);
  await pause(80);
  await ecran.stop(); await joueur.stop();
  assert.match(ecran.text(), /event: voix\ndata: \{"l":1,"n":\d+\}/);
  assert.ok(!joueur.text().includes('event: voix'), 'jamais chez un joueur');
  assert.ok(!/id: \d+\nevent: voix/.test(ecran.text()), 'ni numéro ni journal');
  const n = srv.ctx.db.prepare("SELECT COUNT(*) n FROM rt_events WHERE kind = 'voix'").get().n;
  assert.equal(n, 0);
  // limite : au-delà de quelques niveaux par seconde, ignoré
  let refused = 0;
  for (let i = 0; i < 20; i++) if (!(await P.gm.post(`${B}/regie/voix`, { level: 0.2 })).body.ok) refused++;
  assert.ok(refused >= 5, String(refused));
  await regie({ action: 'auto', voice: false });
  await regie({ action: 'quiet' });
});

test('ouverture de la soirée : « Précédemment… » publié seulement, lieu de départ publié, ambiance d’ouverture', async () => {
  // soirée finie avec un résumé publié au groupe, et une note privée qui ne doit pas sortir
  const s1 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 1' })).body;
  await P.gm.post(`${B}/sessions/${s1.id}/end`, { summary: 'Le groupe a **traversé** le gué avec [[Hamlin|le passeur]].' });
  await P.julien.post(`${B}/entries`, { type: 'note', title: 'FUITE-OUVERTURE', body: 'FUITE-OUVERTURE', visibility: 'private' });
  // ambiance d'ouverture
  const f = await send(P.gm, `${B}/ambiance/files`, wav(), 'ouverture.wav');
  const amb = (await P.gm.post(`${B}/ambiance/items`, { name: 'Ouverture', trigger: 'opening', tracks: [{ asset: f.id, role: 'bed' }] })).body;
  assert.equal(amb.trigger, 'opening');
  assert.equal((await P.gm.post(`${B}/ambiance/items`, { name: 'Mauvais', trigger: 'boum' })).status, 400);
  // les membres reçoivent un avis sans contenu (ils relisent l'ouverture avec leurs droits) ; l'écran, l'avis de la régie
  const sse = await listen(`${srv.base}/api/campaigns/${P.cid}/events`, P.julien.cookie);
  const s2 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 2' })).body;
  await pause(80);
  await sse.stop();
  assert.ok(/"action":"opening"/.test(sse.text()), 'avis d’ouverture aux joueurs');
  assert.ok(!sse.text().includes('Soirée 1'), 'avis sans contenu');
  const mine = (await P.julien.get(`${B}/regie/ouverture`)).body.opening;
  assert.equal(mine.title, 'Soirée 2');
  assert.equal(mine.prev.text, 'Le groupe a traversé le gué avec le passeur.');
  assert.equal((await srv.client().get(`${B}/regie/ouverture`)).status, 401);
  const st = await tv();
  assert.ok(st.regie.opening, 'ouverture annoncée');
  assert.equal(st.regie.opening.title, 'Soirée 2');
  assert.equal(st.regie.opening.prev.title, 'Soirée 1');
  assert.equal(st.regie.opening.prev.text, 'Le groupe a traversé le gué avec le passeur.');
  assert.ok(!JSON.stringify(st).includes('FUITE-OUVERTURE'));
  const live = (await P.gm.get(`${B}/ambiance/live`)).body;
  assert.equal(live.current?.id, amb.id, 'l’ambiance d’ouverture part toute seule');
  assert.equal(live.auto?.reason, 'opening');
  // bed en fondu (jamais de coupure nette)
  assert.ok(live.bed.tracks.every((t) => t.fadeIn >= 2 && t.fadeOut >= 3));
  // lieu de départ : la première scène commencée pendant l'ouverture, si son lieu est publié
  const place = (await P.gm.post(`${B}/entries`, { type: 'place', title: 'Le gué', body: 'Un gué.', visibility: 'group' })).body;
  const plan = (await P.gm.post(`${B}/scenes`, { title: 'Plan 2', scenes: [{ title: 'Au gué', place: place.id }] })).body;
  await P.gm.post(`${B}/scenes/${plan.id}/ops`, { op: 'next' });
  assert.equal((await tv()).regie.opening.place.title, 'Le gué');
  assert.equal((await P.guest.get(`${B}/regie/ouverture`)).body.opening.place.title, 'Le gué');
  // rejouer l'ouverture d'un geste
  const again = (await regie({ action: 'opening' })).body;
  assert.equal(again.opening.sessionId, s2.id); assert.equal(again.opening.fresh, true);
  await P.gm.post(`${B}/sessions/${s2.id}/end`, {});
  assert.equal((await regie({ action: 'opening' })).status, 409);
  assert.equal((await tv()).regie.opening, null, 'soirée finie : plus d’ouverture');
  assert.equal((await P.julien.get(`${B}/regie/ouverture`)).body.opening, null);
});

test('ambiance qui suit la soirée : la scène suivante lance son ambiance ; le combat la sienne, puis rend la main', async () => {
  const f = await send(P.gm, `${B}/ambiance/files`, wav(), 'foret.wav');
  const g = await send(P.gm, `${B}/ambiance/files`, wav(), 'combat.wav');
  const h = await send(P.gm, `${B}/ambiance/files`, wav(), 'tambours.wav');
  const foret = (await P.gm.post(`${B}/ambiance/items`, { name: 'Forêt', tracks: [{ asset: f.id, role: 'bed' }] })).body;
  const combat = (await P.gm.post(`${B}/ambiance/items`, { name: 'Combat', trigger: 'combat', tracks: [{ asset: g.id, role: 'bed' }, { asset: h.id, role: 'bed', tension: true, vol: 90 }] })).body;
  assert.equal(combat.tracks[1].tension, true);
  // un joueur ne relie pas d'ambiance (et une ambiance d'une autre campagne est refusée)
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 3' })).body;
  await pause(60);
  // l'ambiance d'ouverture vient de partir : le MJ la coupe
  await P.gm.post(`${B}/ambiance/live`, { action: 'cut' });
  const plan = (await P.gm.post(`${B}/scenes`, { title: 'Plan 3', scenes: [{ title: 'Lisière' }, { title: 'Sous-bois', ambiance: foret.id }] })).body;
  assert.equal(plan.scenes[1].ambiance.title, 'Forêt');
  assert.equal((await P.gm.post(`${B}/scenes`, { title: 'X', scenes: [{ title: 'Y', ambiance: plan.id }] })).status, 400);
  await P.gm.post(`${B}/scenes/${plan.id}/ops`, { op: 'next' });
  assert.equal((await P.gm.get(`${B}/ambiance/live`)).body.current, null, 'scène sans ambiance : rien');
  await P.gm.post(`${B}/scenes/${plan.id}/ops`, { op: 'next' });
  let live = (await P.gm.get(`${B}/ambiance/live`)).body;
  assert.equal(live.current?.id, foret.id); assert.equal(live.auto.reason, 'scene');
  // le combat commence : ambiance de combat ; la tension monte quand le groupe est blessé
  const tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 30, max: 30, temp: 0 } } })).body.id;
  const c = (await P.gm.post(`${B}/combats`, { name: 'Loups', combatants: [{ name: 'Loup alpha', init: 12, hp: 40, ac: 13 }] })).body;
  await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobin, init: 15 } });
  await pause(80);
  live = (await P.gm.get(`${B}/ambiance/live`)).body;
  assert.equal(live.current?.id, combat.id); assert.equal(live.auto.reason, 'combat');
  assert.equal(live.tension, 0);
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'damage', args: { amount: 25 } });
  await pause(120);
  live = (await P.gm.get(`${B}/ambiance/live`)).body;
  assert.equal(live.tension, 2, 'PV du groupe au plus bas');
  const audio = (await srv.client().get(`/api/display/${tok}/audio`)).body;
  assert.equal(audio.tension, 2);
  assert.ok(audio.bed.tracks.some((t) => t.tension === true));
  assert.ok(!JSON.stringify(audio).includes('"hp"'), 'jamais un PV vers l’écran');
  // le MJ coupe la tension : retombée tout de suite
  await regie({ action: 'auto', tension: false });
  assert.equal((await P.gm.get(`${B}/ambiance/live`)).body.tension, 0);
  await regie({ action: 'auto', tension: true });
  // fin du combat : l'ambiance d'avant revient
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
  await pause(80);
  live = (await P.gm.get(`${B}/ambiance/live`)).body;
  assert.equal(live.current?.id, foret.id); assert.equal(live.tension, 0);
  // le MJ garde la main : un geste à lui efface la marque, l'automatique coupé ne change plus rien
  await P.gm.post(`${B}/ambiance/live`, { action: 'play', ambianceId: combat.id });
  assert.equal((await P.gm.get(`${B}/ambiance/live`)).body.auto, null);
  await regie({ action: 'auto', ambiance: false });
  await P.gm.post(`${B}/scenes/${plan.id}/ops`, { op: 'start', args: { scene: plan.scenes[1].id } });
  await P.gm.post(`${B}/scenes/${plan.id}/ops`, { op: 'reset', args: { scene: plan.scenes[1].id } });
  await P.gm.post(`${B}/scenes/${plan.id}/ops`, { op: 'start', args: { scene: plan.scenes[1].id } });
  assert.equal((await P.gm.get(`${B}/ambiance/live`)).body.current?.id, combat.id, 'automatique coupé : rien ne change');
  await regie({ action: 'auto', ambiance: true });
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
});

test('générique rejoué et niveau gagné : avis à l’écran de table seulement', async () => {
  const ecran = await listen(`${srv.base}/api/display/${tok}/events`);
  const joueur = await listen(`${srv.base}${B}/events`, P.remy.cookie);
  const k = (await regie({ action: 'credits' })).body.credits;
  assert.ok(k.at);
  assert.equal((await tv()).regie.credits.at, k.at);
  const ch = (await P.remy.post(`${B}/characters`, { name: 'Mass', sheet: { name: 'Mass', level: 3, hp: { current: 20, max: 20, temp: 0 } } })).body.id;
  await P.remy.post(`${B}/characters/${ch}/actions`, { action: 'damage', args: { amount: 1 } });
  await pause(60);
  srv.ctx.db.prepare("UPDATE characters SET sheet = json_set(sheet, '$.level', 4) WHERE id = ?").run(ch);
  await P.remy.post(`${B}/characters/${ch}/actions`, { action: 'heal', args: { amount: 1 } });
  await pause(120);
  await ecran.stop(); await joueur.stop();
  assert.match(ecran.text(), /"kind":"tv","action":"regie"/);
  assert.match(ecran.text(), /"kind":"tv","action":"sting","type":"level"/);
  assert.ok(!joueur.text().includes('"sting"'));
  assert.ok(!joueur.text().includes('"regie"'), 'les joueurs ne reçoivent pas les avis de la régie');
});
