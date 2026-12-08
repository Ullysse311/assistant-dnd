// Objets non identifiés (3.1, lot 5, JO11) : le MJ donne, le joueur ne voit rien de caché (fiche, autres membres, invité,
// MJ lui-même dans la fiche, historique, frise, activité, recherche, exports, connecteur Claude, temps réel), identifier
// (moyens ouverts, décision du MJ), effets inactifs ou actifs mais cachés, annuler n'efface ni ne recache rien, objet
// donné à un autre personnage, reprendre, archive de la campagne.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { sse } from './sse.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';

let srv, P, cid, perso, autre, flux;
const C = (p = '') => `/api/campaigns/${cid}${p}`;
const fiche = (id) => JSON.parse(srv.ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(id).sheet);
const SECRET = /Lame des braises|Ember Blade|very-rare|braise/i;
const VRAI = { name: 'Lame des braises', nameEn: 'Ember Blade', cat: 'weapon', rarity: 'very-rare', attunement: true, charges: { max: 3, value: 3 }, desc: 'Lame forgée dans un cœur de braise.' };
const EFFETS = [{ target: 'attack', value: 2 }, { target: 'ac', value: 1 }];
const donner = (body, id = perso, who = P.gm) => who.post(C(`/characters/${id}/unknown-items`), body);

before(async () => {
  srv = await startServer(); P = await party(srv); cid = P.cid;
  perso = (await P.julien.post(C('/characters'), { name: 'Aldo', options: { class: 'fighter', level: 3 }, shareGroup: 'full', shareGm: 'full' })).body.id;
  // un geste du joueur avant tout don du MJ (l'annuler plus tard rend une fiche d'avant l'objet inconnu)
  await P.julien.post(C(`/characters/${perso}/actions`), { action: 'money', args: { amount: 4, unit: 'gp' } });
  autre = (await P.remy.post(C('/characters'), { name: 'Bérénice', options: { class: 'wizard', level: 3 }, shareGroup: 'full' })).body.id;
  const url = `${srv.base}/api/campaigns/${cid}/events`;
  flux = { julien: await sse(url, { cookie: P.julien.cookie }), remy: await sse(url, { cookie: P.remy.cookie }), guest: await sse(url, { cookie: P.guest.cookie }), gm: await sse(url, { cookie: P.gm.cookie }) };
});
after(async () => { for (const f of Object.values(flux)) f.close(); await srv.close(); });

test('donner : le MJ seul ; le joueur reçoit « Objet inconnu » (ce qui se voit), le secret reste au serveur', async () => {
  assert.equal((await donner({ item: VRAI }, perso, P.julien)).status, 403);
  assert.equal((await donner({ item: VRAI }, perso, P.guest)).status, 403);
  assert.equal((await donner({ look: { cat: 'misc' } })).status, 400, 'le vrai objet est obligatoire');
  assert.equal((await donner({ item: VRAI, effects: 'peut-être' })).status, 400);
  const r = await donner({ item: VRAI, bonuses: EFFETS, look: { cat: 'weapon', weight: 3, desc: 'Une lame noire, tiède au toucher', base: 'Longsword' }, allow: ['study'] });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.unknown.name, 'Lame des braises', 'le MJ voit le vrai nom');
  const s = fiche(perso);
  const ph = s.inventory.find((x) => x.unidentified);
  assert.equal(ph.name, 'Objet inconnu');
  assert.equal(ph.nameEn, 'Unknown item');
  assert.equal(ph.weight, 3);
  assert.equal(ph.weapon.srd, 'longsword', 'une épée longue se voit');
  assert.deepEqual(ph.identify, ['study']);
  assert.equal(ph.unknownId, r.body.unknown.id);
  assert.ok(!ph.rarity && !ph.charges && !ph.attunement && !ph.weapon.magic);
  assert.doesNotMatch(JSON.stringify(s), SECRET, 'rien du vrai objet dans la fiche');
  assert.ok(!s.bonuses.some((b) => b.itemId === ph.id), 'effets inactifs par défaut');
});

test('non-fuite : joueur, autre joueur, invité, MJ (fiche), historique, frise, activité, recherche, exports, temps réel', async () => {
  for (const c of [P.julien, P.remy, P.guest, P.gm]) {
    const r = await c.get(C(`/characters/${perso}`));
    assert.equal(r.status, 200);
    assert.doesNotMatch(JSON.stringify(r.body), SECRET);
    assert.doesNotMatch(JSON.stringify((await c.get(C('/characters'))).body), SECRET);
  }
  assert.doesNotMatch(JSON.stringify((await P.julien.get(C(`/characters/${perso}/history`))).body), SECRET);
  assert.doesNotMatch(JSON.stringify((await P.julien.get(C(`/characters/${perso}/timeline?tout=1`))).body), SECRET);
  assert.doesNotMatch(JSON.stringify((await P.julien.get(C('/activity'))).body), SECRET);
  assert.doesNotMatch(JSON.stringify((await P.remy.get(C('/activity'))).body), SECRET);
  for (const c of [P.julien, P.remy, P.gm]) assert.doesNotMatch(JSON.stringify((await c.get(C(`/search?q=${encodeURIComponent('braises')}`))).body), SECRET);
  for (const scope of ['mine', 'readable']) assert.doesNotMatch(JSON.stringify((await P.julien.get(C(`/export?format=json&scope=${scope}`))).body), SECRET);
  assert.doesNotMatch(JSON.stringify((await P.julien.get(C('/book'))).body), SECRET);
  // journal et révisions : jamais le secret
  const db = srv.ctx.db;
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM journal_events WHERE diff LIKE '%braises%' OR label LIKE '%braises%' OR facts LIKE '%braises%'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM character_revisions WHERE sheet LIKE '%braises%' OR label LIKE '%braises%'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activity WHERE detail LIKE '%braises%'").get().n, 0);
  // temps réel : l'avis « unknown » au joueur et au MJ seulement, jamais le secret dans un flux
  await flux.julien.wait((e) => e.data?.kind === 'unknown' && e.data.action === 'given');
  assert.ok(await flux.gm.wait((e) => e.data?.kind === 'unknown'));
  assert.equal(flux.remy.events.some((e) => e.data?.kind === 'unknown'), false);
  assert.equal(flux.guest.events.some((e) => e.data?.kind === 'unknown'), false);
  for (const f of Object.values(flux)) assert.doesNotMatch(JSON.stringify(f.events), SECRET);
  // liste : le MJ seul
  assert.equal((await P.julien.get(C('/unknown-items'))).status, 403);
  assert.equal((await P.guest.get(C('/unknown-items'))).status, 403);
  const l = (await P.gm.get(C('/unknown-items'))).body.items;
  assert.equal(l.length, 1);
  assert.equal(l[0].characterName, 'Aldo');
  assert.equal(l[0].held, true);
});

test('connecteur Claude : le joueur (et le MJ) ne voient que l’objet générique', async () => {
  for (const who of ['julien', 'noah']) {
    const { tokens } = await connectAs(srv, who);
    const mcp = await mcpClient(srv.base, tokens.access_token);
    const r = await mcp.callTool({ name: 'get_character', arguments: { character_id: perso } });
    assert.ok(!r.isError, textOf(r));
    assert.match(textOf(r), /Objet inconnu|Unknown item/);
    assert.doesNotMatch(textOf(r), SECRET);
    const s = await mcp.callTool({ name: 'search', arguments: { query: 'braises' } });
    assert.doesNotMatch(textOf(s), SECRET);
    await mcp.close();
  }
});

test('identifier : moyen ouvert seulement, joueur du personnage seulement ; annuler un geste d’avant garde l’objet', async () => {
  const uid = fiche(perso).inventory.find((x) => x.unidentified).unknownId;
  assert.equal((await P.julien.post(C(`/unknown-items/${uid}/identify`), { how: 'spell' })).status, 403, 'sort non ouvert par le MJ');
  assert.equal((await P.julien.post(C(`/unknown-items/${uid}/identify`), { how: 'gm' })).status, 403);
  assert.equal((await P.remy.post(C(`/unknown-items/${uid}/identify`), { how: 'study' })).status, 404, 'pas son personnage');
  assert.equal((await P.guest.post(C(`/unknown-items/${uid}/identify`), {})).status, 404);
  assert.equal((await P.julien.post(C('/unknown-items/inconnu000/identify'), {})).status, 404);
  // un geste du joueur fait AVANT le don : l'annuler ne retire pas l'objet du MJ
  await P.julien.post(C(`/characters/${perso}/actions`), { action: 'itemAdd', args: { name: 'Corde', qty: 1 } });
  assert.equal((await P.julien.post(C(`/characters/${perso}/undo`), {})).status, 200);
  const u = await P.julien.post(C(`/characters/${perso}/undo`), {});
  assert.equal(u.status, 200, u.text);
  const apres = fiche(perso);
  assert.ok(apres.inventory.some((x) => x.unknownId === uid && x.name === 'Objet inconnu'), 'objet inconnu gardé');
  assert.ok(!apres.money?.gp, 'le geste d’avant est bien annulé');
  // étude pendant un repos court (moyen ouvert)
  const r = await P.julien.post(C(`/unknown-items/${uid}/identify`), { how: 'study' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.item.name, 'Lame des braises');
  const s = fiche(perso);
  const it = s.inventory.find((x) => x.id === r.body.item.id);
  assert.equal(it.unidentified, undefined);
  assert.equal(it.rarity, 'very-rare');
  assert.equal(it.weight, 3);
  assert.deepEqual(s.bonuses.filter((b) => b.itemId === it.id && b.source === 'item').map((b) => [b.target, b.value]).sort(), [['ac', 1], ['attack', 2]]);
  assert.ok(await flux.julien.wait((e) => e.data?.kind === 'unknown' && e.data.action === 'identified' && e.data.itemId === it.id && e.data.how === 'study'));
  assert.equal(flux.remy.events.some((e) => e.data?.kind === 'unknown'), false);
  // jalon de la frise ; identifier ne s'annule pas (l'annulation porte sur le geste d'avant)
  const fr = (await P.julien.get(C(`/characters/${perso}/timeline`))).body.items;
  assert.equal(fr[0].kind, 'identified');
  assert.match(fr[0].q, /Lame des braises/);
  await P.julien.post(C(`/characters/${perso}/undo`), {});
  assert.ok(fiche(perso).inventory.some((x) => x.id === it.id && x.name === 'Lame des braises' && !x.unidentified), 'toujours identifié');
  assert.equal((await P.julien.post(C(`/unknown-items/${uid}/identify`), { how: 'study' })).status, 409, 'déjà identifié');
  const l = (await P.gm.get(C('/unknown-items'))).body.items.find((x) => x.id === uid);
  assert.equal(l.revealedHow, 'study');
  assert.ok(l.revealedAt);
});

test('effets actifs mais cachés : bonus au libellé générique, jamais « harmonisé » ; réglage ; le MJ révèle', async () => {
  const r = await donner({ item: { name: 'Bague de vigueur', cat: 'magic', attunement: true }, bonuses: [{ target: 'hpMax', value: 5 }], look: { cat: 'misc', desc: 'Un anneau de fer' }, effects: 'hidden', allow: [] });
  assert.equal(r.status, 201, r.text);
  const uid = r.body.unknown.id;
  let s = fiche(perso);
  const ph = s.inventory.find((x) => x.unknownId === uid);
  const masques = s.bonuses.filter((b) => b.itemId === ph.id);
  assert.equal(masques.length, 1);
  assert.equal(masques[0].label, 'Effet inconnu');
  assert.equal(masques[0].source, 'gm', 'le joueur ne peut ni le changer ni le retirer');
  assert.equal(masques[0].requires, undefined, 'ni harmonisation, ni équipé (un anneau ne se voit pas arme ou armure)');
  assert.doesNotMatch(JSON.stringify(s), /vigueur/i);
  assert.deepEqual(ph.identify, undefined, 'aucun moyen laissé au joueur');
  assert.equal((await P.julien.post(C(`/unknown-items/${uid}/identify`), { how: 'study' })).status, 403);
  // le joueur écrit sa fiche entière : les bonus masqués (du MJ) restent
  const put = await P.julien.put(C(`/characters/${perso}/sheet`), { sheet: { ...s, bonuses: s.bonuses.filter((b) => b.itemId !== ph.id) } });
  assert.equal(put.status, 200, put.text);
  assert.equal(fiche(perso).bonuses.filter((b) => b.itemId === ph.id).length, 1);
  // réglage : effets inactifs, puis l'étude ouverte
  assert.equal((await P.julien.patch(C(`/unknown-items/${uid}`), { effects: 'off' })).status, 403);
  assert.equal((await P.gm.patch(C(`/unknown-items/${uid}`), { effects: 'off', allow: ['study', 'spell'] })).status, 200);
  s = fiche(perso);
  assert.equal(s.bonuses.filter((b) => b.itemId === ph.id).length, 0);
  assert.deepEqual(s.inventory.find((x) => x.unknownId === uid).identify, ['study', 'spell']);
  // le MJ révèle (toujours permis)
  const rv = await P.gm.post(C(`/unknown-items/${uid}/identify`), {});
  assert.equal(rv.status, 200, rv.text);
  assert.equal(rv.body.how, 'gm');
  s = fiche(perso);
  const b = s.bonuses.filter((x) => x.itemId === ph.id);
  assert.deepEqual(b.map((x) => [x.target, x.value, x.source, x.requires?.attuned]), [['hpMax', 5, 'item', true]], 'vrai bonus, harmonisation demandée');
});

test('objet donné à un autre personnage : le MJ le révèle chez son nouveau porteur ; reprendre un objet', async () => {
  const r = await donner({ item: { name: 'Pierre d’orage', cat: 'magic' }, look: { cat: 'misc' } });
  const uid = r.body.unknown.id;
  const ph = fiche(perso).inventory.find((x) => x.unknownId === uid);
  const g = await P.julien.post(C('/gifts'), { characterId: perso, to: autre, itemId: ph.id, qty: 1 });
  assert.equal(g.status, 201, g.text);
  assert.equal((await P.gm.post(C(`/unknown-items/${uid}/identify`), {})).status, 409, 'en cours de don : dans aucun sac');
  assert.equal((await P.remy.post(C(`/gifts/${g.body.gift.id}/accept`), {})).status, 200);
  assert.ok(fiche(autre).inventory.some((x) => x.unknownId === uid && x.name === 'Objet inconnu'));
  assert.doesNotMatch(JSON.stringify((await P.remy.get(C(`/characters/${autre}`))).body), /orage/i);
  const rv = await P.gm.post(C(`/unknown-items/${uid}/identify`), {});
  assert.equal(rv.status, 200, rv.text);
  assert.equal(rv.body.characterId, autre);
  assert.ok(fiche(autre).inventory.some((x) => x.name === 'Pierre d’orage'));
  // reprendre (erreur de don) : l'objet générique et ses bonus masqués quittent le sac
  const r2 = await donner({ item: { name: 'Cor de brume', cat: 'magic' }, bonuses: [{ target: 'init', value: 1 }], effects: 'hidden' });
  const u2 = r2.body.unknown.id;
  assert.equal((await P.julien.del(C(`/unknown-items/${u2}`))).status, 403);
  assert.equal((await P.gm.del(C(`/unknown-items/${u2}`))).status, 200);
  const s = fiche(perso);
  assert.ok(!s.inventory.some((x) => x.unknownId === u2));
  assert.ok(!s.bonuses.some((b) => b.label === 'Effet inconnu' && b.target === 'init'));
  assert.equal((await P.gm.get(C('/unknown-items'))).body.items.some((x) => x.id === u2), false);
});

test('archive de campagne : le secret part avec la fiche (MJ seul) et revient sous un identifiant neuf', async () => {
  const r = await donner({ item: { name: 'Clé d’os', cat: 'misc' }, look: { cat: 'misc' } });
  const uid = r.body.unknown.id;
  await P.julien.put(C('/lifecycle/consent'), { consent: true });
  const { collect } = await import('../../server/services/campaignarchive.js');
  const { depuisArchive } = await import('../../server/services/journal-fiche.js');
  assert.throws(() => collect(srv.ctx, { id: P.julien.user.id }, cid), 'un joueur n’exporte pas la campagne');
  const { data } = collect(srv.ctx, { id: P.gm.user.id, isAdmin: true }, cid);
  const u = data.journal.inconnus.find((x) => x.id === uid);
  assert.ok(u && /Clé d’os/.test(u.secret));
  // import : nouvelle campagne, nouveau personnage, identifiant d'objet inconnu renouvelé jusque dans la fiche
  const neuf = (await P.gm.post('/api/campaigns', { name: 'Copie' })).body.id;
  const copie = (await P.gm.post(`/api/campaigns/${neuf}/characters`, { name: 'Copie' })).body.id;
  const ancienne = fiche(perso);
  srv.ctx.db.prepare('UPDATE characters SET sheet = ? WHERE id = ?').run(JSON.stringify(ancienne), copie);
  srv.ctx.db.transaction(() => depuisArchive(srv.ctx, neuf, data.journal, (x) => (x === perso ? copie : undefined), () => null))();
  const lignes = srv.ctx.db.prepare('SELECT id, character_id FROM unidentified_items WHERE campaign_id = ?').all(neuf);
  assert.ok(lignes.length >= 1);
  assert.ok(lignes.every((l) => l.id !== uid && l.character_id === copie));
  const s = fiche(copie);
  const ph = s.inventory.find((x) => x.unidentified && lignes.some((l) => l.id === x.unknownId));
  assert.ok(ph, 'la fiche importée pointe vers le nouvel identifiant');
  assert.ok(!s.inventory.some((x) => x.unknownId === uid));
});
