// 3.2 (lot 9, VP10) couverture de campagne : fond, prochaine soirée, frise et citation, seulement ce qui est publié à la
// table (même pour le MJ) ; une carte non publiée, l'image d'origine d'une carte sous brouillard, une ligne « au MJ » ou
// privée n'apparaissent jamais (QA5).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { rleEncode } from '../../shared/mapdata.js';

let srv, P, B;
before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

const CANARI = 'CANARI-couverture-91c2';
const mk = async (client, type, title, data, visibility, body) => {
  const r = await client.post(`${B}/entries`, { type, title, data, visibility, body });
  assert.ok(r.body?.id, r.text);
  return r.body;
};
async function upload(client, visibility = 'group', mime = 'image/png') {
  const buf = Buffer.alloc(256, 7);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mime }), 'carte.png');
  fd.append('visibility', visibility);
  const r = await fetch(srv.base + `${B}/assets`, { method: 'POST', headers: { cookie: client.cookie, 'x-grimoire': '1' }, body: fd });
  const j = await r.json();
  assert.equal(r.status, 201, JSON.stringify(j));
  return j.id;
}
const plusJours = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
const cover = async (c) => { const r = await c.get(`${B}/couverture`); assert.equal(r.status, 200, r.text); return r.body; };

test('couverture : campagne vide, tous les rôles (invité compris), rien d’inventé', async () => {
  for (const c of [P.gm, P.julien, P.guest]) {
    const b = await cover(c);
    assert.equal(b.name, 'Mages de Toulouse');
    assert.equal(b.fond, null);
    assert.equal(b.prochaine, null);
    assert.equal(b.enCours, null);
    assert.deepEqual(b.frise, []);
    assert.equal(b.citation, null);
  }
  // hors de la campagne : refusé
  const other = await srv.userClient('etranger');
  assert.ok([403, 404].includes((await other.get(`${B}/couverture`)).status));
});

test('fond : jamais une carte non publiée ni l’image d’origine d’une carte sous brouillard, même pour le MJ (QA5)', async () => {
  const secretImg = await upload(P.gm, 'gm');
  await mk(P.gm, 'map', `Repaire ${CANARI}`, { image: secretImg, level: 'region' }, 'gm');
  const privImg = await upload(P.julien, 'private');
  await mk(P.julien, 'map', `Brouillon ${CANARI}`, { image: privImg, level: 'world' }, 'private');
  for (const c of [P.gm, P.julien, P.guest]) assert.equal((await cover(c)).fond, null, 'aucune carte publiée : pas de fond');

  // carte publiée dont le fichier n'est pas publié : écartée aussi
  const notPub = await upload(P.gm, 'gm');
  await mk(P.gm, 'map', 'Carte au fichier caché', { image: notPub }, 'group');
  assert.equal((await cover(P.gm)).fond, null);

  // carte publiée sous brouillard : l'image d'origine (remise « MJ » par le serveur) jamais, l'image masquée oui
  const orig = await upload(P.gm, 'group');
  const masked = await upload(P.gm, 'group');
  const fog = await mk(P.gm, 'map', 'Côte embrumée', { image: orig, playerImage: masked, width: 64, height: 64, grid: { kind: 'square', cols: 2, rows: 2, cell: 32, ox: 0, oy: 0, cells: rleEncode('....') }, fog: { on: true, rev: rleEncode('rhhh') } }, 'group');
  for (const c of [P.gm, P.julien, P.guest]) {
    const f = (await cover(c)).fond;
    assert.equal(f?.entryId, fog.id);
    assert.equal(f.assetId, masked, 'image masquée seulement');
    assert.notEqual(f.assetId, orig);
  }
  // une carte de région publiée passe devant une carte quelconque, même plus ancienne
  const regImg = await upload(P.gm, 'group');
  const region = await mk(P.gm, 'map', 'Côte des Épées', { image: regImg, level: 'region' }, 'group');
  await mk(P.gm, 'map', 'Plan de la taverne', { image: await upload(P.gm, 'group'), level: 'city' }, 'group');
  const b = await cover(P.julien);
  assert.equal(b.fond.entryId, region.id);
  assert.equal(b.fond.kind, 'map');
  // le fichier choisi est bien lisible par un joueur et un invité
  for (const c of [P.julien, P.guest]) assert.equal((await c.get(`${B}/assets/${b.fond.assetId}`)).status, 200);
  // rien du canari, nulle part dans la réponse
  for (const c of [P.gm, P.julien, P.guest]) assert.ok(!JSON.stringify(await cover(c)).includes(CANARI));
});

test('prochaine soirée : séance planifiée ou sortie confirmée publiée, à venir, heure locale de la campagne', async () => {
  await P.gm.patch(B, { settings: { timezone: 'America/New_York' } });
  await mk(P.gm, 'session', 'Séance passée', { status: 'planned', date: plusJours(-3), time: '20:00' }, 'group');
  await mk(P.gm, 'session', `Séance secrète ${CANARI}`, { status: 'planned', date: plusJours(1), time: '20:00' }, 'gm');
  await mk(P.gm, 'expedition', 'Sortie proposée', { status: 'proposed', date: plusJours(1) }, 'group');
  const s = await mk(P.gm, 'session', 'Le gué de Hamlin', { status: 'planned', date: plusJours(4), time: '20:30' }, 'group');
  await mk(P.gm, 'expedition', 'Sortie lointaine', { status: 'scheduled', date: plusJours(9) }, 'group');
  for (const c of [P.gm, P.julien, P.guest]) {
    const b = await cover(c);
    assert.equal(b.tz, 'America/New_York');
    assert.equal(b.prochaine?.id, s.id, JSON.stringify(b.prochaine));
    assert.equal(b.prochaine.time, '20:30');
    // 20 h 30 à New York = 01 h 30 ou 00 h 30 UTC le lendemain (selon l'heure d'été)
    const at = new Date(b.prochaine.at);
    assert.equal(at.toISOString().slice(0, 10), new Date(Date.parse(`${plusJours(5)}T00:00:00Z`)).toISOString().slice(0, 10));
    assert.ok([0, 1].includes(at.getUTCHours()) && at.getUTCMinutes() === 30, b.prochaine.at);
    assert.ok(!JSON.stringify(b).includes(CANARI));
  }
});

test('frise et citation : lignes du fil publiées seulement (jamais « au MJ » ni privée), soirée en cours', async () => {
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Session 7 — La plage' })).body;
  assert.ok(s.id, JSON.stringify(s));
  const post = async (c, body, visibility) => {
    const r = await c.post(`${B}/sessions/${s.id}/feed`, { body, kind: 'note', ...(visibility ? { visibility } : {}) });
    assert.ok(r.status < 300, r.text);
    return r.body;
  };
  await post(P.julien, 'Mass Baf’ gifle un crabe géant.');
  await post(P.gm, `Le crabe est un espion ${CANARI}`, 'gm');
  await mk(P.julien, 'quote', `Citation privée ${CANARI}`, { author: 'Tobin' }, 'private');
  await mk(P.gm, 'quote', 'Ils ont eu un bol de bouillie, ça ira.', { author: 'Saz' }, 'group');
  for (const c of [P.gm, P.julien, P.guest]) {
    const b = await cover(c);
    assert.equal(b.enCours?.id, s.id);
    const texts = b.frise.map((x) => x.text);
    assert.ok(texts.includes('Mass Baf’ gifle un crabe géant.'), JSON.stringify(b.frise));
    assert.ok(texts.includes('Session 7 — La plage'));
    assert.ok(!texts.includes('Le gué de Hamlin'), 'une séance planifiée n’est pas un événement');
    assert.deepEqual(b.citation, { text: 'Ils ont eu un bol de bouillie, ça ira.', author: 'Saz' });
    assert.ok(!JSON.stringify(b).includes(CANARI), 'rien de non publié');
  }
});
