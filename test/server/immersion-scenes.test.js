// 4.0 (lot E, immersion-scenes) : scène illustrée. Image attachée à une scène du plan (fichier image de la campagne,
// vérifié), montrée plein écran à l'écran de table (dès son début si la campagne le veut, ou d'un geste de la régie),
// « Scène en cours » des téléphones (titre montré à la table et image, jamais le titre ni les notes du MJ), retour à la
// carte, effacée à la scène suivante ; droits (joueur, invité, écran, module éteint) ; réglages de la campagne et du
// joueur ; priorité à l'écran (combat, document montré après).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B, S, tok, sess, img, plan, s1, s2, place, placeImg;
const events = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SECRET_TITLE = 'Embuscade-secrete-du-MJ';
const SECRET_NOTES = 'Le-traitre-est-Aldric';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
async function send(client, buf, name, fields = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(`${srv.base}${B}/assets`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return r.json();
}
const mk = async (c, body) => { const r = await c.post(`${B}/entries`, body); assert.equal(r.status, 201, r.text); return r.body.id; };
const tv = async () => (await srv.client().get(`/api/display/${tok}`)).body;
const regie = (body, c = P.gm) => c.post(`${B}/regie`, body);
const op = (o, args) => P.gm.post(`${S}/${plan}/ops`, { op: o, args });
const fetchRaw = (url, cookie) => fetch(`${srv.base}${url}`, { headers: cookie ? { cookie } : {} });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  S = `${B}/scenes`;
  tok = (await P.gm.post(`${B}/display-tokens`, { label: 'Salon' })).body.token;
  sess = (await P.gm.post(`${B}/sessions`, { title: 'Soirée du gué' })).body;
  img = (await send(P.gm, PNG, 'gue.png', { visibility: 'gm' })).id;
  placeImg = (await send(P.gm, PNG, 'moulin.png', { visibility: 'group' })).id;
  place = await mk(P.gm, { type: 'place', title: 'Le moulin brûlé', body: 'Cendres.', visibility: 'group', data: { portrait: placeImg } });
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { events.push({ payload, allow }); return pub(cid, payload, allow); };
});
after(async () => { await srv.close(); });

test('image d’une scène : fichier image de la campagne lisible par le MJ ; titre montré à la table borné', async () => {
  const mine = (await send(P.julien, PNG, 'perso.png', { visibility: 'private' })).id;
  const pdf = (await send(P.gm, PDF, 'carte.pdf', { visibility: 'gm' })).id;
  assert.ok(pdf, 'PDF envoyé');
  const fogImg = (await send(P.gm, PNG, 'donjon.png', { visibility: 'gm' })).id;
  await mk(P.gm, { type: 'map', title: 'Donjon', visibility: 'gm', data: { image: fogImg, width: 10, height: 10, fog: { on: true } } });
  for (const [bad, why] of [[mine, 'fichier privé d’un joueur'], [pdf, 'un PDF'], [fogImg, 'image sous brouillard'], ['zzzzzzzzzzzz', 'inconnu']]) {
    const r = await P.gm.post(S, { title: 'Plan', scenes: [{ title: 'x', image: bad }] });
    assert.equal(r.status, 400, why);
    assert.equal(r.body.error.code, 'bad_image', why);
  }
  const r = await P.gm.post(S, {
    title: 'Soirée du gué', sessionId: sess.id,
    scenes: [
      { title: SECRET_TITLE, notes: SECRET_NOTES, image: img, caption: `  Le gué   des ${'brumes '.repeat(20)}` },
      { title: 'Sans image', minutes: 10 },
      { title: 'Au moulin', place },
    ],
  });
  assert.equal(r.status, 201, r.text);
  plan = r.body.id;
  [s1, s2] = r.body.scenes.map((x) => x.id);
  const sc = r.body.scenes[0];
  assert.equal(sc.image, img);
  assert.equal(sc.imageOk, true);
  assert.ok(sc.caption.startsWith('Le gué des brumes') && sc.caption.length <= 80, 'titre nettoyé, 80 caractères au plus');
  // un client d'avant (sans `image` ni `caption`) garde l'image et le titre
  const kept = (await P.gm.put(`${S}/${plan}`, { scenes: r.body.scenes.map(({ id, title, place: p }) => ({ id, title, place: p?.id || null })) })).body;
  assert.equal(kept.scenes[0].image, img);
  assert.equal(kept.scenes[0].caption, sc.caption);
  // le titre de la table est réduit pour la suite
  const fixed = (await P.gm.put(`${S}/${plan}`, { scenes: kept.scenes.map((x, i) => ({ id: x.id, title: x.title, notes: x.notes, place: x.place?.id || null, image: x.image, caption: i === 0 ? 'Le gué des brumes' : x.caption })) })).body;
  assert.equal(fixed.scenes[0].caption, 'Le gué des brumes');
});

test('avant tout geste : rien sur l’écran ni chez les joueurs ; la régie de la scène est au MJ seulement', async () => {
  assert.equal((await tv()).scene, null);
  for (const c of [P.julien, P.guest, P.gm]) {
    assert.deepEqual((await c.get(`${B}/regie/scene`)).body, { scene: null });
    assert.equal((await c.get(`${B}/regie/scene/image`)).status, 404);
  }
  for (const c of [P.julien, P.guest]) assert.equal((await regie({ action: 'scene' }, c)).status, 403);
  assert.equal((await srv.client().get(`${B}/regie/scene`)).status, 401);
  // aucune scène en cours : refus explicite
  const r = await regie({ action: 'scene' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'scene_not_live');
  const v = (await P.gm.get(`${B}/regie`)).body.scene;
  assert.deepEqual(v.settings, { autoScene: true, tvMouvement: true });
  assert.equal(v.shown, null);
  assert.equal(v.candidate, null);
});

test('une scène illustrée commence : montrée d’office à l’écran et chez les joueurs, jamais le titre ni les notes du MJ', async () => {
  events.length = 0;
  const r = await op('start', { scene: s1 });
  assert.equal(r.status, 200, r.text);
  const st = await tv();
  assert.ok(st.scene, 'scène à l’écran');
  assert.equal(st.scene.title, 'Le gué des brumes');
  assert.match(st.scene.image, new RegExp(`/api/display/${tok}/assets/${img}$`));
  assert.equal(st.scene.mouvement, true);
  assert.ok(st.scene.key && st.scene.at);
  const raw = JSON.stringify(st);
  assert.ok(!raw.includes(SECRET_TITLE) && !raw.includes(SECRET_NOTES), 'rien du MJ à l’écran');
  assert.ok(!raw.includes(plan), 'aucun identifiant de plan');
  // l'écran lit l'image (fichier « au MJ » : seulement parce qu'elle est montrée)
  const f = await fetchRaw(st.scene.image.replace(/^.*?\/api\//, '/api/'));
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('content-type'), 'image/png');
  // les joueurs et l'invité : la même scène, image par la route de la scène (pas par celle des fichiers)
  for (const c of [P.julien, P.guest]) {
    const m = (await c.get(`${B}/regie/scene`)).body.scene;
    assert.equal(m.title, 'Le gué des brumes');
    assert.equal(m.tv, true);
    assert.ok(!JSON.stringify(m).includes(SECRET_TITLE));
    const i = await fetchRaw(m.image, c.cookie);
    assert.equal(i.status, 200);
    assert.equal(i.headers.get('x-content-type-options'), 'nosniff');
    assert.match(i.headers.get('content-security-policy'), /sandbox/);
    assert.equal((await c.get(`${B}/assets/${img}`)).status, 404, 'le fichier reste « au MJ » hors de la scène');
  }
  // avis sans contenu aux membres (pas aux écrans, qui ont le leur)
  const ev = events.find((e) => e.payload.kind === 'tv' && e.payload.action === 'scene');
  assert.ok(ev, 'avis tv/scene publié');
  assert.equal(ev.allow({ userId: P.julien.user.id }), true);
  assert.equal(ev.allow({ display: true }), false);
  const v = (await P.gm.get(`${B}/regie`)).body.scene;
  assert.equal(v.shown.id, s1);
  assert.equal(v.shown.sceneTitle, SECRET_TITLE, 'le MJ, lui, voit son titre');
  assert.equal(v.candidate.shown, true);
});

test('« Revenir à la carte » : l’écran se libère, la scène reste celle des joueurs ; la régie la remontre', async () => {
  const before = (await tv()).scene;
  assert.equal((await regie({ action: 'scene', on: false })).status, 200);
  assert.equal((await tv()).scene, null);
  const m = (await P.julien.get(`${B}/regie/scene`)).body.scene;
  assert.equal(m.tv, false);
  assert.equal(m.title, 'Le gué des brumes');
  // l'écran ne sert plus l'image… sauf si elle est remontrée
  assert.equal((await fetchRaw(before.image.replace(/^.*?\/api\//, '/api/'))).status, 404);
  await pause(5);
  const r = await regie({ action: 'scene' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.scene.shown.tv, true);
  const st = await tv();
  assert.ok(st.scene);
  assert.notEqual(st.scene.key, before.key, 'nouvelle montée : nouvelle clé (fondu rejoué)');
});

test('priorité à l’écran : un document montré après la scène la remplace ; la scène montrée après efface le document', async () => {
  const doc = await mk(P.gm, { type: 'handout', title: 'Lettre du passeur', body: 'Attendez la nuit.', visibility: 'group' });
  await pause(5);
  await regie({ action: 'show', entryId: doc });
  let st = await tv();
  assert.equal(st.scene, null, 'le document, plus récent, prend l’écran');
  assert.equal(st.revealed?.id, doc);
  await pause(5);
  await regie({ action: 'scene' });
  st = await tv();
  assert.ok(st.scene);
  assert.equal(st.revealed, null, 'le document montré avant la scène ne revient pas');
  // « Revenir à la carte » : le vieux document ne revient pas non plus
  await regie({ action: 'scene', on: false });
  st = await tv();
  assert.equal(st.scene, null);
  assert.equal(st.revealed, null);
  await regie({ action: 'scene' });
});

test('scène suivante sans image : effacée partout ; régie : refus « pas d’image »', async () => {
  events.length = 0;
  await op('next');
  assert.equal((await tv()).scene, null);
  assert.deepEqual((await P.julien.get(`${B}/regie/scene`)).body, { scene: null });
  assert.equal((await P.julien.get(`${B}/regie/scene/image`)).status, 404);
  assert.ok(events.some((e) => e.payload.kind === 'tv' && e.payload.action === 'scene'));
  const r = await regie({ action: 'scene' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'scene_no_image');
  const v = (await P.gm.get(`${B}/regie`)).body.scene;
  assert.equal(v.candidate.id, s2);
  assert.equal(v.candidate.illustrated, false);
});

test('portrait publié du lieu : image de la scène à défaut de la sienne (d’un geste du MJ) ; titre du lieu à défaut d’un titre pour la table', async () => {
  await op('next');
  assert.equal((await tv()).scene, null, 'le portrait du lieu ne se montre pas d’office');
  const cand = (await P.gm.get(`${B}/regie`)).body.scene.candidate;
  assert.equal(cand.illustrated, true);
  assert.equal(cand.from, 'place');
  assert.equal((await regie({ action: 'scene', plan, scene: cand.id })).status, 200);
  const st = await tv();
  assert.ok(st.scene, 'scène du moulin montrée par la régie');
  assert.equal(st.scene.title, 'Le moulin brûlé');
  assert.match(st.scene.image, new RegExp(`${placeImg}$`));
  assert.equal((await P.gm.get(`${B}/regie`)).body.scene.shown.from, 'place');
  // lieu dépublié : plus d'image, plus de scène
  await P.gm.patch(`${B}/entries/${place}`, { visibility: 'gm' });
  assert.equal((await tv()).scene, null);
  assert.deepEqual((await P.julien.get(`${B}/regie/scene`)).body, { scene: null });
  await P.gm.patch(`${B}/entries/${place}`, { visibility: 'group' });
});

test('réglage de la campagne : scènes montrées seulement d’un geste ; combat lancé après : le combat prend l’écran', async () => {
  assert.equal((await P.gm.patch(B, { settings: { immersion: 'oui' } })).status, 400);
  assert.equal((await P.julien.patch(B, { settings: { immersion: { autoScene: false } } })).status, 403);
  const r = await P.gm.patch(B, { settings: { immersion: { autoScene: false, tvMouvement: false, autre: 1 } } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.settings.immersion, { autoScene: false, tvMouvement: false });
  await op('start', { scene: s1 });
  assert.equal((await tv()).scene, null, 'pas montrée d’office');
  assert.deepEqual((await P.julien.get(`${B}/regie/scene`)).body, { scene: null });
  const v = (await P.gm.get(`${B}/regie`)).body.scene;
  assert.equal(v.candidate.id, s1);
  assert.equal(v.candidate.illustrated, true);
  assert.equal(v.candidate.shown, false);
  assert.equal((await regie({ action: 'scene', plan: 'zzzzzzzzzzzz' })).status, 404);
  assert.equal((await regie({ action: 'scene', plan, scene: s2 })).body.error.code, 'scene_not_live');
  assert.equal((await regie({ action: 'scene', plan })).status, 200);
  const st = await tv();
  assert.equal(st.scene.mouvement, false, 'mouvements coupés à l’écran par la campagne');
  // un combat lancé après la scène prend l'écran
  await pause(5);
  const enc = await P.gm.post(`${B}/combats`, { name: 'Loups', combatants: [{ name: 'Loup', hp: 11, init: 12 }] });
  assert.ok([200, 201].includes(enc.status), enc.text);
  assert.equal((await tv()).scene, null);
  const end = await P.gm.post(`${B}/combats/${enc.body.id}/ops`, { action: 'end' });
  assert.equal(end.status, 200, end.text);
  assert.ok((await tv()).scene, 'combat fini : la scène revient');
});

test('module « scenes » éteint : rien ne se montre, la régie refuse ; clore le plan efface la scène', async () => {
  const off = await P.gm.patch(B, { settings: { modules: { off: ['scenes'] } } });
  assert.equal(off.status, 200, off.text);
  assert.equal((await tv()).scene, null);
  assert.deepEqual((await P.julien.get(`${B}/regie/scene`)).body, { scene: null });
  assert.equal((await regie({ action: 'scene' })).status, 403);
  await P.gm.patch(B, { settings: { modules: { off: [] } } });
  assert.ok((await tv()).scene);
  await op('close');
  assert.equal((await tv()).scene, null);
  assert.deepEqual((await P.julien.get(`${B}/regie/scene`)).body, { scene: null });
});

test('nouvelle soirée : la scène d’avant est oubliée ; image retirée de la scène : plus rien', async () => {
  await op('reopen');
  await op('start', { scene: s1 });
  await regie({ action: 'scene', plan });
  assert.ok((await tv()).scene);
  // image retirée par l'éditeur : l'écran relit et n'a plus rien à montrer
  events.length = 0;
  const cur = (await P.gm.get(`${S}/${plan}`)).body;
  await P.gm.put(`${S}/${plan}`, { scenes: cur.scenes.map((x) => ({ id: x.id, title: x.title, place: x.place?.id || null, image: x.id === s1 ? null : x.image, caption: x.caption })) });
  assert.equal((await tv()).scene, null);
  assert.ok(events.some((e) => e.payload.kind === 'tv' && e.payload.action === 'scene'), 'les téléphones relisent');
  await P.gm.put(`${S}/${plan}`, { scenes: cur.scenes.map((x) => ({ id: x.id, title: x.title, place: x.place?.id || null, image: x.image, caption: x.caption })) });
  await regie({ action: 'scene', plan });
  assert.ok((await tv()).scene);
  await P.gm.post(`${B}/sessions/${sess.id}/end`, {});
  await pause(5);
  await P.gm.post(`${B}/sessions`, { title: 'Soirée suivante' });
  assert.equal((await tv()).scene, null);
  assert.equal((await P.gm.get(`${B}/regie`)).body.scene.shown, null);
});

test('réglages du joueur : prefs.immersion de forme fixe', async () => {
  const r = await P.julien.patch('/api/me', { prefs: { immersion: { camera: false, entrees: 'non', pirate: true } } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.user.prefs.immersion, { camera: false, entrees: true });
  const r2 = await P.julien.patch('/api/me', { prefs: { immersion: 'n’importe quoi' } });
  assert.deepEqual(r2.body.user.prefs.immersion, { camera: true, entrees: true });
});
