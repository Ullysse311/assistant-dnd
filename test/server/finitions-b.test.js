// 4.0 (chantier finitions-b) : visuel d'un monstre au combat (projection de chaque lecteur, jetons du plateau) et sur
// l'écran de table (route d'image propre à l'écran, même contrôle de visibilité que pour un joueur) ; don maison pris à la
// montée de niveau ou avec « prendre un don » (nom relu par le serveur dans la fiche maison publiée, jamais celui du client).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B;
before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
async function upload(client) {
  const fd = new FormData();
  fd.append('file', new Blob([PNG], { type: 'image/png' }), 'gobelin.png');
  fd.append('visibility', 'gm');
  const r = await fetch(srv.base + `${B}/assets`, { method: 'POST', headers: { cookie: client.cookie, 'x-grimoire': '1' }, body: fd });
  assert.equal(r.status, 201, await r.clone().text());
  return (await r.json()).id;
}
const raw = (url, client = null) => fetch(srv.base + url, client ? { headers: { cookie: client.cookie } } : {});
const C = (v, name) => v.order.find((c) => c.name === name);

test('visuel d’un monstre : projection du MJ et du joueur, « montrer aux joueurs », écran de table et sa route d’image', async () => {
  await P.gm.patch(B, { settings: { srdStats: 'always' } });
  const v = await P.gm.post(`${B}/visuels`, { kind: 'monstre', ref: 'goblin-warrior', assetId: await upload(P.gm), alt: 'Un gobelin', credit: 'Moi', license: 'own' });
  assert.equal(v.status, 201, v.text);
  const cb = await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [
    { kind: 'npc', name: 'Gobelin', init: 15, hp: 10, ac: 15, srd: 'goblin-warrior' },
    { kind: 'npc', name: 'Ogre', init: 8, hp: 68, ac: 11, srd: 'ogre' },
  ] });
  assert.equal(cb.status, 201, cb.text);
  const gm = (await P.gm.get(`${B}/combat`)).body.current;
  assert.equal(C(gm, 'Gobelin').visual.id, v.body.id);
  assert.equal(C(gm, 'Ogre').visual, undefined, 'sans visuel : l’icône (client)');
  // le joueur reçoit l'adresse de l'image, jamais la référence du bloc de stats
  const pl = (await P.julien.get(`${B}/combat`)).body.current;
  const g = C(pl, 'Gobelin');
  assert.equal(g.srd, undefined);
  assert.equal(g.visual.url, `${B}/visuels/${v.body.id}/image`);
  assert.equal((await raw(g.visual.url, P.julien)).status, 200);
  // écran de table : son adresse à lui (jeton), servie sans session
  const tok = (await P.gm.post(`${B}/display-tokens`, { label: 'TV' })).body.token;
  let st = (await srv.client().get(`/api/display/${tok}`)).body;
  const url = st.combat.order.find((x) => x.name === 'Gobelin').visual;
  assert.match(url, new RegExp(`^/api/display/${tok}/visuels/${v.body.id}/image\\?v=`));
  const img = await raw(url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(st.combat.order.find((x) => x.name === 'Ogre').visual, undefined);
  // un autre visuel, ou un jeton inconnu : introuvable
  assert.equal((await raw(`/api/display/${tok}/visuels/zzzzzzzzzzzz/image`)).status, 404);
  assert.equal((await raw(`/api/display/pas-un-jeton/visuels/${v.body.id}/image`)).status, 404);
  // « montrer aux joueurs : non » : le MJ le garde, le joueur et l'écran ne le voient plus
  assert.equal((await P.gm.patch(`${B}/visuels/${v.body.id}`, { showPlayers: false })).status, 200);
  assert.ok(C((await P.gm.get(`${B}/combat`)).body.current, 'Gobelin').visual);
  assert.equal(C((await P.julien.get(`${B}/combat`)).body.current, 'Gobelin').visual, undefined);
  st = (await srv.client().get(`/api/display/${tok}`)).body;
  assert.equal(st.combat.order.find((x) => x.name === 'Gobelin').visual, undefined);
  assert.equal((await raw(url)).status, 404, 'l’écran ne lit plus l’image');
  // statistiques des monstres cachées aux joueurs : le visuel suit la fiche
  assert.equal((await P.gm.patch(`${B}/visuels/${v.body.id}`, { showPlayers: true })).status, 200);
  await P.gm.patch(B, { settings: { srdStats: 'never' } });
  assert.equal(C((await P.julien.get(`${B}/combat`)).body.current, 'Gobelin').visual, undefined);
  assert.equal((await raw(url)).status, 404);
});

// don imaginaire, inventé pour les tests (aucun texte d'un livre)
const LUCK = { n: 'Lamplighter Luck', fr: 'Chance de l’allumeur', ty: 'General', pre: 'Level 4+', d: 'Once per Long Rest, reroll a d20 near a lit lantern.' };
const fighter = (name, level) => ({ name, species: 'human', classes: [{ id: 'fighter', level }], abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, hp: { max: 10 + (level - 1) * 6, current: 10 + (level - 1) * 6 } });

test('don maison : montée de niveau et « prendre un don », nom relu par le serveur, brouillon et inconnu refusés', async () => {
  const draft = await P.gm.post(`${B}/homebrew`, { kind: 'don', published: false, data: { ...LUCK, n: 'Hidden Gift', fr: 'Don caché' } });
  assert.equal(draft.status, 201, draft.text);
  const d = await P.gm.post(`${B}/homebrew`, { kind: 'don', data: LUCK });
  assert.equal(d.status, 201, d.text);
  assert.equal(d.body.ref, 'hb-lamplighter-luck');
  const me = (await P.julien.post(`${B}/characters`, { name: 'Brisa', sheet: fighter('Brisa', 3) })).body;
  // montée au niveau 4 : le don maison remplace l'amélioration ; le nom envoyé par le client est ignoré
  const r = await P.julien.post(`${B}/characters/${me.id}/actions`, { action: 'advance', args: { classId: 'fighter', hp: 'fixed', feat: 'hb-lamplighter-luck', featHomebrew: { n: 'Forged Name' } } });
  assert.equal(r.status, 200, r.text);
  const s = r.body.character.sheet;
  assert.ok(s.feats.includes('hb-lamplighter-luck'));
  assert.deepEqual(s.build.feats['hb-lamplighter-luck'][0].hb, { n: 'Lamplighter Luck', fr: 'Chance de l’allumeur' });
  assert.match(r.body.d, /Don : Chance de l’allumeur/);
  assert.ok(r.body.msgs.some((m) => m.code === 'feat-homebrew'), 'effets à appliquer à la main');
  // déjà pris : refus du moteur
  const again = await P.julien.post(`${B}/characters/${me.id}/actions`, { action: 'featTake', args: { feat: 'hb-lamplighter-luck' } });
  assert.equal(again.status, 400, again.text);
  // don maison en brouillon ou inconnu : refusé, même avec un nom fourni par le client
  for (const feat of ['hb-hidden-gift', 'hb-nowhere']) {
    const no = await P.julien.post(`${B}/characters/${me.id}/actions`, { action: 'featTake', args: { feat, homebrew: { n: 'Forged' } } });
    assert.equal(no.status, 400, `${feat} : ${no.text}`);
    assert.match(no.text, /introuvable/);
  }
  // fiche calculée : l'espèce et les dons restent lisibles
  const got = (await P.julien.get(`${B}/characters/${me.id}`)).body;
  assert.ok(got.sheet.feats.includes('hb-lamplighter-luck'));
});
