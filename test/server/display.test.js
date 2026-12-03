// 2.0 (chantier C) : écran de table — jeton « affichage » révocable, droits au plus ceux d'un invité, aucune fuite
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, tok, ref, B, tobin, remyChar;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function upload(client, fields = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([PNG]), 'carte.png');
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(`${srv.base}${B}/assets`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return r.json();
}
const show = (t) => srv.client().get(`/api/display/${t}`);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 30, max: 35, temp: 0 }, ac: 16, conditions: [{ id: 'poisoned' }] }, shareGroup: 'full' })).body.id;
  remyChar = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: { name: 'Mass Baf', hp: { current: 31, max: 31, temp: 0 } }, shareGroup: 'name' })).body.id;
});
after(async () => { await srv.close(); });

test('jetons : création et révocation par le MJ seulement ; affiché une seule fois', async () => {
  for (const c of [P.julien, P.guest]) {
    assert.equal((await c.post(`${B}/display-tokens`, { label: 'TV' })).status, 403);
    assert.equal((await c.get(`${B}/display-tokens`)).status, 403);
  }
  assert.equal((await srv.client().post(`${B}/display-tokens`, {})).status, 401);
  const r = await P.gm.post(`${B}/display-tokens`, { label: 'Télé du salon' });
  assert.equal(r.status, 201);
  ({ token: tok, ref } = r.body);
  assert.match(r.body.url, /\/#\/tv\/[A-Za-z0-9_-]{20,}$/);
  const list = (await P.gm.get(`${B}/display-tokens`)).body.items;
  assert.equal(list.length, 1); assert.equal(list[0].ref, ref); assert.equal(list[0].label, 'Télé du salon');
  assert.ok(!JSON.stringify(list).includes(tok), 'le jeton n’est jamais relisible');
  assert.ok(!JSON.stringify(srv.ctx.db.prepare('SELECT * FROM display_tokens').all()).includes(tok), 'seul le hachage est stocké');
  const st = await show(tok);
  assert.equal(st.status, 200);
  assert.equal(st.body.campaign.name, 'Mages de Toulouse');
  assert.equal(st.body.combat, null); assert.equal(st.body.session, null);
});

test('fuites : rien de privé, « au MJ » ou « choisis » ; combattants cachés absents ; pas de PV chiffrés', async () => {
  // contenus de toutes visibilités, avec des marqueurs à chercher dans la réponse
  await P.julien.post(`${B}/entries`, { type: 'quote', title: 'Q privée', body: 'FUITE-PRIVEE', visibility: 'private' });
  await P.gm.post(`${B}/entries`, { type: 'quote', title: 'Q MJ', body: 'FUITE-MJ', visibility: 'gm' });
  await P.julien.post(`${B}/entries`, { type: 'quote', title: 'Q choisis', body: 'FUITE-CHOISIS', visibility: 'custom', acl: [P.remy.user.id] });
  await P.gm.post(`${B}/entries`, { type: 'handout', title: 'Plan secret', body: 'FUITE-DOC', visibility: 'gm' });
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 5' })).body;
  await P.remy.post(`${B}/sessions/${s.id}/feed`, { body: 'Je ne suis pas un pain, je suis un héros', kind: 'quote', visibility: 'group' });
  await P.remy.post(`${B}/sessions/${s.id}/feed`, { body: 'FUITE-FIL-MJ', kind: 'quote', visibility: 'gm' });
  const c = (await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin', init: 12, hp: 7, ac: 15 }, { name: 'FUITE-CACHE', init: 30, hp: 40, ac: 18, hidden: true }] })).body;
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: c.order.find((x) => x.name === 'Gobelin').id, note: 'FUITE-NOTE' } });
  await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobin, init: 18 } });
  await P.remy.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: remyChar, init: 3 } });
  const st = (await show(tok)).body;
  const raw = JSON.stringify(st);
  for (const m of ['FUITE-PRIVEE', 'FUITE-MJ', 'FUITE-CHOISIS', 'FUITE-DOC', 'FUITE-FIL-MJ', 'FUITE-CACHE', 'FUITE-NOTE', 'Plan secret']) assert.ok(!raw.includes(m), `fuite : ${m}`);
  assert.equal(st.session.title, 'Soirée 5');
  assert.equal(st.quote.text, 'Je ne suis pas un pain, je suis un héros');
  // combat : le combattant caché a l'initiative la plus haute → son tour n'est pas révélé
  assert.equal(st.combat.round, 1);
  assert.equal(st.combat.turn, null);
  assert.deepEqual(st.combat.order.map((x) => x.name), ['Tobin', 'Gobelin', 'Mass Baf']);
  for (const x of st.combat.order) { assert.equal(x.hp, undefined); assert.equal(x.ac, undefined); assert.equal(x.note, undefined); assert.equal(x.ownerId, undefined); }
  assert.equal(st.combat.order.find((x) => x.name === 'Tobin').hpState, 'hurt', 'état en mot, partage complet');
  assert.deepEqual(st.combat.order.find((x) => x.name === 'Tobin').conditions, ['poisoned']);
  const mb = st.combat.order.find((x) => x.name === 'Mass Baf');
  assert.equal(mb.hpState, undefined, 'partage « nom seul » : rien de plus que le nom');
  assert.deepEqual(mb.conditions, []);
  assert.equal(st.combat.log, undefined, 'pas de journal');
  // le tour passe au combattant caché puis à Tobin : seul Tobin est montré comme « à qui le tour »
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'next' });
  const st2 = (await show(tok)).body;
  assert.equal(st2.combat.turn.name, 'Tobin');
  assert.ok(!JSON.stringify(st2).includes('FUITE-CACHE'));
});

test('document révélé : seulement le dernier publié au groupe, et seulement son fichier', async () => {
  const secret = await upload(P.gm, { visibility: 'gm' });
  const pub = await upload(P.gm);
  const h = (await P.gm.post(`${B}/entries`, { type: 'handout', title: 'Carte au trésor', body: 'Le X est sous le rocher.', visibility: 'gm', data: { assetId: pub.id } })).body;
  let st = (await show(tok)).body;
  assert.equal(st.revealed, null, 'rien avant la révélation');
  assert.equal((await srv.client().get(`/api/display/${tok}/assets/${pub.id}`)).status, 404);
  await P.gm.post(`${B}/entries/${h.id}/visibility`, { visibility: 'group' });
  st = (await show(tok)).body;
  assert.equal(st.revealed.title, 'Carte au trésor');
  assert.match(st.revealed.image, new RegExp(`/api/display/.+/assets/${pub.id}$`));
  const img = await fetch(`${srv.base}${st.revealed.image}`);
  assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
  assert.match(img.headers.get('content-security-policy'), /sandbox/);
  // aucun autre fichier, même d'une autre campagne ou « au MJ »
  assert.equal((await srv.client().get(`/api/display/${tok}/assets/${secret.id}`)).status, 404);
  const other = await upload(P.julien, { visibility: 'group' });
  assert.equal((await srv.client().get(`/api/display/${tok}/assets/${other.id}`)).status, 404, 'fichier du groupe mais pas le document révélé');
});

test('le jeton n’ouvre aucune autre route ; jeton inconnu, révoqué ou d’une autre campagne → 404', async () => {
  const anon = srv.client();
  for (const url of [`${B}/entries`, `${B}/combat`, `${B}/characters`, '/api/me']) {
    assert.equal((await anon.get(url, { authorization: `Bearer ${tok}` })).status, 401, url);
    assert.equal((await anon.get(url, { cookie: `gdg_session=${tok}` })).status, 401, url);
  }
  assert.equal((await anon.post(`/api/display/${tok}`, {})).status, 404, 'aucune écriture');
  assert.equal((await show('x'.repeat(32))).status, 404);
  assert.equal((await show('court')).status, 404);
  // autre campagne : son jeton ne montre que la sienne
  const camp = (await P.gm.post('/api/campaigns', { name: 'Autre' })).body;
  const t2 = (await P.gm.post(`/api/campaigns/${camp.id}/display-tokens`, {})).body;
  const s2 = (await show(t2.token)).body;
  assert.equal(s2.campaign.name, 'Autre'); assert.equal(s2.combat, null); assert.equal(s2.quote, null);
  assert.equal((await P.gm.del(`/api/campaigns/${camp.id}/display-tokens/${ref}`)).status, 404, 'révoquer le jeton d’une autre campagne : non');
  // flux temps réel coupé à la révocation
  const ctl = new AbortController();
  const res = await fetch(`${srv.base}/api/display/${tok}/events`, { signal: ctl.signal });
  assert.equal(res.status, 200);
  const reader = res.body.getReader(); const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* */ } return 'closed'; })();
  await new Promise((r) => setTimeout(r, 60));
  await P.julien.post(`${B}/entries`, { type: 'note', title: 'note privée', visibility: 'private' });
  await P.julien.post(`${B}/entries`, { type: 'quote', title: 'publique', body: 'Bonne nuit', visibility: 'group' });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await P.julien.del(`${B}/display-tokens/${ref}`)).status, 403, 'un joueur ne révoque pas');
  assert.equal((await P.gm.del(`${B}/display-tokens/${ref}`)).status, 200);
  const end = await Promise.race([pump, new Promise((r) => setTimeout(() => r('open'), 1000))]);
  ctl.abort();
  assert.equal(end, 'closed', 'le flux est coupé à la révocation');
  const txt = got.join('');
  assert.match(txt, /event: hello/);
  const changes = txt.split('\n').filter((l) => l.startsWith('data:') && l.includes('"entry"'));
  assert.equal(changes.length, 1, `seule l’entrée publiée est annoncée : ${changes.join(' | ')}`);
  assert.equal((await show(tok)).status, 404, 'révoqué');
  assert.equal((await srv.client().get(`/api/display/${tok}/events`)).status, 404);
  assert.equal((await P.gm.del(`${B}/display-tokens/${ref}`)).status, 404, 'déjà révoqué');
  assert.equal((await P.gm.get(`${B}/display-tokens`)).body.items.length, 0);
});
