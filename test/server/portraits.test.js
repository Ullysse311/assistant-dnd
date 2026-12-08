// 3.1 (lot 5, chantier fiche-sac-sorts, VP3) : réglage d'affichage d'une photo de portrait (recadrage, gravure) et
// portraits des personnages dans l'ordre du combat de l'écran de table (ce qu'en voit le groupe, sans identifiant).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { lookDe, lookAGarder, graineDe, couleurJoueur } from '../../shared/portrait.js';

let srv, P, B, tobin, remyChar;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function upload(client, visibility = 'group') {
  const fd = new FormData();
  fd.append('file', new Blob([PNG]), 'portrait.png');
  fd.append('visibility', visibility);
  const r = await fetch(`${srv.base}${B}/assets`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return r.json();
}

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 6 }], hp: { current: 30, max: 35, temp: 0 } }, shareGroup: 'full' })).body.id;
  remyChar = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: { name: 'Mass Baf', species: 'orc', classes: [{ id: 'monk', level: 3 }], hp: { current: 31, max: 31, temp: 0 } }, shareGroup: 'name' })).body.id;
});
after(async () => { await srv.close(); });

test('réglage borné, même calcul pour le serveur et le navigateur', () => {
  assert.deepEqual(lookDe({ x: -20, y: 140, z: 9, style: 'flou' }), { x: 0, y: 100, z: 4, style: '' });
  assert.deepEqual(lookDe(null), { x: 50, y: 50, z: 1, style: '' });
  assert.deepEqual(lookDe({ x: '33.333', y: 'abc', z: '1.234', style: 'encre' }), { x: 33.3, y: 50, z: 1.23, style: 'encre' });
  assert.equal(lookAGarder({ x: 50, y: 50, z: 1 }), null, 'rien à garder : la photo telle quelle');
  assert.equal(lookAGarder([1, 2]), null);
  assert.deepEqual(lookAGarder({ style: 'sepia' }), { x: 50, y: 50, z: 1, style: 'sepia' });
  assert.equal(graineDe('abc'), graineDe('abc'));
  assert.notEqual(graineDe('abc'), graineDe('abd'));
  assert.match(couleurJoueur('u1'), /^#[0-9a-f]{6}$/);
});

test('photo : recadrage et gravure enregistrés avec la fiche, l’original gardé ; seul le joueur les change', async () => {
  const a = await upload(P.julien);
  // sans photo, le réglage n'est pas gardé
  let r = await P.julien.patch(`${B}/characters/${tobin}`, { portraitLook: { x: 20, y: 30, z: 2, style: 'sepia' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.portraitLook, null);
  assert.equal(r.body.sheet.portraitLook, undefined);
  r = await P.julien.patch(`${B}/characters/${tobin}`, { portrait: a.id, portraitLook: { x: 20, y: 130, z: 2.5, style: 'encre', extra: '<script>' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.portrait, a.id);
  assert.deepEqual(r.body.portraitLook, { x: 20, y: 100, z: 2.5, style: 'encre' }, 'borné, sans champ inconnu');
  // le groupe le voit (le réglage est de l'affichage, comme la photo)
  const seen = (await P.remy.get(`${B}/characters/${tobin}`)).body;
  assert.deepEqual(seen.portraitLook, { x: 20, y: 100, z: 2.5, style: 'encre' });
  // ni le MJ ni un autre joueur ne le changent
  assert.equal((await P.gm.patch(`${B}/characters/${tobin}`, { portraitLook: { x: 0 } })).status, 403);
  assert.equal((await P.remy.patch(`${B}/characters/${tobin}`, { portraitLook: { x: 0 } })).status, 403);
  // une autre photo repart de l'original sans réglage ; retirer la photo retire le réglage
  const b = await upload(P.julien);
  r = await P.julien.patch(`${B}/characters/${tobin}`, { portrait: b.id });
  assert.equal(r.body.portraitLook, null);
  r = await P.julien.patch(`${B}/characters/${tobin}`, { portraitLook: { style: 'sepia' } });
  assert.deepEqual(r.body.portraitLook, { x: 50, y: 50, z: 1, style: 'sepia' });
  r = await P.julien.patch(`${B}/characters/${tobin}`, { portrait: null });
  assert.equal(r.body.portrait, null); assert.equal(r.body.portraitLook, null);
  assert.equal(r.body.sheet.portraitLook, undefined);
});

test('écran de table : portrait des personnages du combat selon le partage, sans identifiant, photo seulement publiée', async () => {
  const tok = (await P.gm.post(`${B}/display-tokens`, { label: 'TV' })).body.token;
  const pub = await upload(P.julien, 'group');
  await P.julien.patch(`${B}/characters/${tobin}`, { portrait: pub.id, portraitLook: { x: 40, y: 30, z: 1.5 } });
  const priv = await upload(P.remy, 'private');
  await P.remy.patch(`${B}/characters/${remyChar}`, { portrait: priv.id });
  const c = (await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin', init: 12, hp: 7, ac: 15 }] })).body;
  await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobin, init: 18 } });
  await P.remy.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: remyChar, init: 3 } });
  const st = (await srv.client().get(`/api/display/${tok}`)).body;
  const raw = JSON.stringify(st.combat);
  for (const id of [tobin, remyChar, P.julien.user.id, P.remy.user.id, priv.id]) assert.ok(!raw.includes(id), `aucun identifiant : ${id}`);
  const t = st.combat.order.find((x) => x.name === 'Tobin').portrait;
  assert.equal(t.couleur, couleurJoueur(P.julien.user.id));
  assert.equal(t.graine, graineDe(tobin), 'même dessin que sur les écrans des joueurs');
  assert.equal(t.species, 'halfling'); assert.deepEqual(t.classes, [{ id: 'rogue', level: 6 }]); assert.equal(t.level, 6);
  assert.deepEqual(t.portraitLook, { x: 40, y: 30, z: 1.5, style: '' });
  assert.match(t.image, new RegExp(`/api/display/.+/assets/${pub.id}$`));
  const img = await fetch(`${srv.base}${t.image}`);
  assert.equal(img.status, 200, 'la photo publiée du personnage est servie à l’écran pendant le combat');
  const m = st.combat.order.find((x) => x.name === 'Mass Baf').portrait;
  assert.equal(m.species, undefined, 'partage « nom seul » : ni espèce, ni classe, ni niveau');
  assert.equal(m.classes, undefined); assert.equal(m.level, undefined);
  assert.equal(m.image, null, 'photo privée : jamais montrée');
  assert.equal(m.portrait, null);
  assert.equal((await srv.client().get(`/api/display/${tok}/assets/${priv.id}`)).status, 404);
  assert.equal(st.combat.order.find((x) => x.name === 'Gobelin').portrait, undefined, 'pas de portrait pour un monstre');
  // combat fini : la photo n'est plus servie
  assert.equal((await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end' })).status, 200);
  const after2 = await srv.client().get(`/api/display/${tok}/assets/${pub.id}`);
  assert.equal(after2.status, 404);
});
