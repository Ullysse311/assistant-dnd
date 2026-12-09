// Rétrospective « La saison » (3.2, lot 9, VP14 ; services/saison.js) : agrégats avec les droits du lecteur, dé maudit,
// PNJ le plus cité, quêtes accomplies, cartes des joueurs, année, annonce du MJ ; QA5 : canaris dans un jet privé, un jet
// « au MJ », un jet du MJ, une note privée d'un autre et une entrée du MJ, jamais dans la saison d'un joueur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { deMaudit, anneeDe, MIN_D20_MAUDIT } from '../../server/services/saison.js';

const wait = (ms = 6) => new Promise((r) => setTimeout(r, ms));
const CANARI = /CANARI/;
let srv, P, B, tobin, massbaf, npc, npcSecret;

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 20, max: 20, temp: 0 } }, shareGroup: 'full' })).body.id;
  massbaf = (await P.remy.post(`${B}/characters`, { name: 'CANARI-NOM-SEUL', sheet: { name: 'x', hp: { current: 30, max: 30, temp: 0 } }, shareGroup: 'name' })).body.id;
  await P.julien.patch('/api/me', { prefs: { diceStats: true } });
  npc = (await P.gm.post(`${B}/entries`, { type: 'npc', title: 'Hamlin le passeur', visibility: 'group' })).body;
  npcSecret = (await P.gm.post(`${B}/entries`, { type: 'npc', title: 'CANARI-PNJ-DU-MJ', visibility: 'gm' })).body;
  await wait();
  const sid = (await P.gm.post(`${B}/sessions`, { title: 'Soirée du gué' })).body.id;
  await P.julien.post(`${B}/sessions/${sid}/join`, { characterId: tobin });
  await P.remy.post(`${B}/sessions/${sid}/join`, { characterId: massbaf });
  await wait();
  const roll = (c, body) => c.post(`${B}/dice`, { visibility: 'group', ...body });
  // julien : six d20 publics bas (dé maudit), un 20 et deux 1
  for (const v of [20, 1, 1, 3, 4, 2]) await roll(P.julien, { expr: '1d20', given: [v], label: 'Jet', characterId: tobin });
  // remy ne partage pas ses statistiques : jamais son détail ni le dé maudit
  for (const v of [1, 1, 1, 1, 1, 1]) await roll(P.remy, { expr: '1d20', given: [v], label: 'Jet', characterId: massbaf });
  // canaris : jet privé, jet « au MJ », jet du MJ (jamais comptés)
  await roll(P.julien, { expr: '1d20', given: [20], label: 'CANARI-JET-PRIVE', visibility: 'private' });
  await roll(P.julien, { expr: '1d20', given: [20], label: 'CANARI-JET-MJ', visibility: 'gm' });
  await roll(P.gm, { expr: '1d20', given: [20], label: 'CANARI-JET-DU-MJ' });
  // PNJ cité : deux lignes publiques le mentionnent ; la note privée de remy (trois mentions) ne compte pas pour julien
  await P.gm.post(`${B}/entries`, { type: 'note', title: 'Le gué', body: `On croise entry:${npc.id} au gué.`, visibility: 'group' });
  await P.julien.post(`${B}/entries`, { type: 'note', title: 'Souvenir', body: `entry:${npc.id} nous a fait traverser.`, visibility: 'group' });
  for (let i = 0; i < 3; i++) await P.remy.post(`${B}/entries`, { type: 'note', title: `CANARI-NOTE-${i}`, body: `entry:${npcSecret.id} entry:${npc.id}`, visibility: 'private' });
  for (let i = 0; i < 3; i++) await P.gm.post(`${B}/entries`, { type: 'note', title: `CANARI-MJ-${i}`, body: `entry:${npcSecret.id}`, visibility: 'gm' });
  // quêtes : une du groupe accomplie (julien y participe), une privée du MJ accomplie (jamais montrée)
  const q = (await P.gm.post(`${B}/entries`, { type: 'quest', title: 'La mine perdue', visibility: 'group', data: { status: 'open', participants: [P.julien.user.id] } })).body;
  await P.gm.patch(`${B}/entries/${q.id}`, { data: { status: 'done', participants: [P.julien.user.id] }, version: q.version });
  await P.gm.post(`${B}/entries`, { type: 'quest', title: 'CANARI-QUETE', visibility: 'private', data: { status: 'done' } });
  await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: tobin, amount: 300 }], reason: 'Gué', sessionId: sid });
  await wait();
  await P.gm.post(`${B}/sessions/${sid}/end`, {});
});
after(() => srv?.close());

test('saison : logique pure (année, dé maudit)', () => {
  assert.equal(anneeDe(undefined), null);
  assert.equal(anneeDe('all'), null);
  assert.equal(anneeDe('2026'), 2026);
  assert.throws(() => anneeDe('20x6'), /Année/);
  assert.throws(() => anneeDe(1200), /Année/);
  const p = (name, d20, avg, nat1) => ({ userId: name, name, dice: { d20, avg, nat1 } });
  assert.equal(deMaudit([p('a', MIN_D20_MAUDIT - 1, 2, 3)]), null, 'trop peu de d20');
  assert.equal(deMaudit([{ userId: 'x', name: 'x', dice: null }]), null, 'dés non partagés');
  assert.equal(deMaudit([p('a', 10, 9, 0), p('b', 10, 6, 1), p('c', 10, 6, 3)]).name, 'c', 'plus basse moyenne, puis plus de 1');
});

test('saison : un joueur voit les agrégats publics, ses dés et ceux qui partagent ; jamais les canaris (QA5)', async () => {
  const r = await P.julien.get(`${B}/season`);
  assert.equal(r.status, 200, r.text);
  const s = r.body;
  assert.equal(s.sessions.count, 1);
  assert.equal(s.dice.d20, 12, 'jets publics des joueurs seulement');
  assert.equal(s.dice.nat20, 1);
  assert.equal(s.dice.nat1, 8);
  assert.equal(s.campaign.name, 'Mages de Toulouse');
  assert.equal(s.npc?.id, npc.id, 'le PNJ lisible le plus cité');
  assert.equal(s.npc.count, 2, 'les mentions de la note privée de remy ne comptent pas');
  assert.equal(s.quests.done, 1);
  assert.deepEqual(s.quests.list.map((x) => x.title), ['La mine perdue']);
  assert.equal(s.cursed?.name, 'julien', 'remy ne partage pas : jamais le dé maudit');
  const me = s.players.find((x) => x.userId === P.julien.user.id);
  assert.equal(me.me, true);
  assert.equal(me.quests, 1);
  assert.equal(me.xp, 300);
  assert.equal(me.dice.nat20, 1);
  assert.equal(me.characters[0].name, 'Tobin');
  const remy = s.players.find((x) => x.userId === P.remy.user.id);
  assert.equal(remy.dice, null, 'statistiques de dés non partagées');
  assert.equal(remy.characters[0].level, null, 'personnage « nom seul » : pas de niveau');
  assert.equal(s.travel, null, 'pas de voyage connu');
  assert.doesNotMatch(JSON.stringify(s).replace('CANARI-NOM-SEUL', ''), CANARI, 'aucun canari dans la saison du joueur');
  // remy lui-même voit ses dés (les siens), le canari du MJ jamais
  const rr = (await P.remy.get(`${B}/season`)).body;
  assert.equal(rr.players.find((x) => x.userId === P.remy.user.id).dice.nat1, 6);
  assert.doesNotMatch(JSON.stringify(rr).replace('CANARI-NOM-SEUL', ''), /CANARI-(JET|PNJ|MJ|QUETE)/);
});

test('saison : le MJ lit avec ses droits (PNJ du MJ compris) ; invité ; année ; annonce réservée au MJ', async () => {
  const g = (await P.gm.get(`${B}/season`)).body;
  assert.equal(g.npc.id, npcSecret.id, 'le MJ lit ses propres entrées : son PNJ est le plus cité');
  assert.doesNotMatch(JSON.stringify(g), /CANARI-JET/, 'jets privés et « au MJ » jamais dans les agrégats');
  const guest = await P.guest.get(`${B}/season`);
  assert.equal(guest.status, 200);
  assert.doesNotMatch(JSON.stringify(guest.body).replace('CANARI-NOM-SEUL', ''), CANARI);
  const y = new Date().getUTCFullYear();
  const cur = (await P.julien.get(`${B}/season?year=${y}`)).body;
  assert.equal(cur.year, y);
  assert.equal(cur.sessions.count, 1);
  assert.ok(cur.years.includes(y));
  const old = (await P.julien.get(`${B}/season?year=${y - 5}`)).body;
  assert.equal(old.sessions.count, 0);
  assert.equal(old.quests.done, 0);
  assert.equal((await P.julien.get(`${B}/season?year=abc`)).status, 400);
  assert.equal((await P.julien.post(`${B}/season/announce`, {})).status, 403);
  const a = await P.gm.post(`${B}/season/announce`, { year: y });
  assert.equal(a.status, 200);
  const n = (await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'season');
  assert.ok(n, 'notification « season » reçue');
  assert.equal(n.payload.year, y);
});

test('butin : un objet non identifié ne garde ni rareté, ni règle liée, ni fiche, quel que soit le client (VP27)', async () => {
  const items = [
    { name: 'Épée longue', qty: 1, rarity: 'rare', srd: { kind: 'item', id: 'longsword' } },
    { name: 'Fiole trouble', qty: 1, unknown: true, rarity: 'legendary', srd: { kind: 'item', id: 'CANARI-SRD' }, entryId: 'CANARI-FICHE', srdName: 'CANARI-NOM' },
  ];
  const l = (await P.gm.post(`${B}/entries`, { type: 'loot', title: 'Coffre du gué', visibility: 'group', data: { coins: { gp: 30 }, items } })).body;
  const vu = (await P.julien.get(`${B}/entries/${l.id}`)).body;
  assert.equal(vu.data.items[0].rarity, 'rare', 'un objet identifié garde sa rareté');
  assert.deepEqual(vu.data.items[1], { name: 'Fiole trouble', qty: 1, unknown: true });
  // une modification qui tenterait de remettre le secret le perd aussi
  const m = await P.gm.patch(`${B}/entries/${l.id}`, { data: { ...vu.data, items: [vu.data.items[0], { ...items[1] }] } });
  assert.equal(m.status, 200);
  assert.doesNotMatch(JSON.stringify((await P.julien.get(`${B}/entries/${l.id}`)).body), CANARI);
});
