// Bilan de la soirée et statistiques de la compagnie (services/recap.js) : calculs, distinctions, visibilité stricte
// (jet privé ou « au MJ », créature cachée, note privée, partage des personnages et des statistiques de dés),
// retrait de lignes, écran de table, publication dans le journal, permissions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { summarizeRolls, summarizeActions, isDamageRoll, pausedMinutes } from '../../server/services/recap.js';
import { worldNow } from '../../server/services/sessions.js';

const wait = (ms = 6) => new Promise((r) => setTimeout(r, ms));
let srv, P, B, tobin, massbaf, sid, quest, loot, lootPriv, tok;
const SECRETS = /SECRET/;

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 20, max: 20, temp: 0 } }, shareGroup: 'full' })).body.id;
  massbaf = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: { name: 'Mass Baf', hp: { current: 30, max: 30, temp: 0 } }, shareGroup: 'name' })).body.id;
  // julien partage ses statistiques de dés ; remy non
  await P.julien.patch('/api/me', { prefs: { diceStats: true } });
  // horloge de la campagne : 8 h du matin, jour 3
  await P.gm.patch(B, { settings: { clock: { minute: 480, day: 3 } } });
  quest = (await P.gm.post(`${B}/entries`, { type: 'quest', title: 'La mine perdue', visibility: 'group', data: { status: 'open' } })).body;
  await P.gm.post(`${B}/entries`, { type: 'quest', title: 'SECRET-QUÊTE', visibility: 'private', data: { status: 'open' } });
  await wait();

  // ---- la soirée
  sid = (await P.gm.post(`${B}/sessions`, { title: 'Soirée du pont' })).body.id;
  await P.julien.post(`${B}/sessions/${sid}/join`, { characterId: tobin });
  await P.remy.post(`${B}/sessions/${sid}/join`, { characterId: massbaf });
  await wait();
  const roll = (c, body) => c.post(`${B}/dice`, { visibility: 'group', ...body });
  await roll(P.julien, { expr: '1d20+5', given: [20], label: 'Attaque : Dague', characterId: tobin, kind: 'attack' });
  await roll(P.julien, { expr: '1d20+5', given: [1], label: 'Discrétion', characterId: tobin });
  await roll(P.julien, { expr: '1d20+5', given: [14], label: 'Perception', characterId: tobin });
  await roll(P.julien, { expr: '2d6+3', dice: [6, 6], label: 'Dégâts : Dague', characterId: tobin });
  await roll(P.julien, { expr: '1d20', given: [20], label: 'SECRET-PRIVÉ', visibility: 'private' });
  await roll(P.julien, { expr: '1d20', given: [20], label: 'SECRET-MJ', visibility: 'gm' });
  await roll(P.remy, { expr: '1d20+2', given: [20], label: 'Athlétisme', characterId: massbaf });
  await roll(P.gm, { expr: '1d20+4', given: [20], label: 'SECRET-JET-DU-MJ' });
  // combat : un gobelin visible vaincu, un loup caché vaincu (jamais montré)
  const c = (await P.gm.post(`${B}/combats`, { name: 'Pont de Roche', combatants: [{ kind: 'npc', name: 'Goblin 1', init: 12, hp: 7 }, { kind: 'npc', name: 'SECRET-LOUP', init: 30, hp: 11, hidden: true }] })).body;
  await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobin, init: 15 } });
  const gob = c.order.find((x) => x.name === 'Goblin 1').id;
  const wolf = c.order.find((x) => x.name === 'SECRET-LOUP').id;
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: gob, damage: 7 } });
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: wolf, damage: 11 } });
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'next', args: {} });
  // Tobin tombe, réussit un jet contre la mort, puis est soigné ; Mass Baf (partage « nom seul ») encaisse sans rien montrer
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'damage', args: { amount: 12 } });
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'damage', args: { amount: 8 } });
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'deathSave', args: { result: 'success' } });
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'heal', args: { amount: 5 } });
  await P.remy.post(`${B}/characters/${massbaf}/actions`, { action: 'damage', args: { amount: 9 } });
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
  // butin publié et butin privé
  loot = (await P.julien.post(`${B}/entries`, { type: 'loot', title: 'Coffre du chef', visibility: 'group', sessionId: sid, data: { coins: { gp: 50, sp: 5 }, items: [{ name: 'Potion of Healing', qty: 2 }] } })).body;
  lootPriv = (await P.julien.post(`${B}/entries`, { type: 'loot', title: 'SECRET-BUTIN', visibility: 'private', sessionId: sid, data: { coins: { gp: 999 } } })).body;
  // XP du MJ, quête terminée, citation publiée, citation et note privées
  await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: tobin, amount: 150 }], reason: 'Pont', sessionId: sid });
  await P.gm.patch(`${B}/entries/${quest.id}`, { data: { status: 'done' } });
  await P.julien.post(`${B}/sessions/${sid}/feed`, { body: 'On ne lance pas de gobelin sur un pont !', kind: 'quote', data: { author: 'Tobin' } });
  await P.julien.post(`${B}/sessions/${sid}/feed`, { body: 'SECRET-CITATION', kind: 'quote', visibility: 'private' });
  await P.julien.post(`${B}/entries`, { type: 'note', title: 'SECRET-NOTE', body: 'SECRET-NOTE', visibility: 'private', sessionId: sid });
  // le temps passe dans le monde : 2 h 30
  await P.gm.patch(B, { settings: { clock: { minute: 630, day: 3 } } });
  await wait();
  await P.gm.post(`${B}/sessions/${sid}/end`, {});
});
after(async () => { await srv.close(); });

test('calcul du bilan : jets publics, combats sans créature cachée, compagnie, butin, XP, quêtes, temps, citations', async () => {
  const r = await P.gm.get(`${B}/sessions/${sid}/recap`);
  assert.equal(r.status, 200, r.text);
  const R = r.body;
  assert.doesNotMatch(r.text, SECRETS, 'rien de privé, caché ou du MJ');
  // jets : les quatre jets publics de julien et celui de remy (jamais un jet privé, « au MJ » ni du MJ)
  assert.equal(R.rolls.total, 5);
  assert.equal(R.rolls.d20, 4);
  assert.equal(R.rolls.nat20, 2);
  assert.equal(R.rolls.nat1, 1);
  assert.equal(R.rolls.dealt, 15);
  // détail par joueur : julien seulement (remy ne partage pas ses statistiques de dés)
  assert.equal(R.rolls.people.length, 1);
  const j = R.rolls.people[0];
  assert.equal(j.name, 'Tobin'); assert.equal(j.player, 'julien');
  assert.deepEqual([j.rolls, j.d20, j.nat20, j.nat1], [4, 3, 1, 1]);
  assert.equal(j.best.total, 25);
  assert.equal(R.rolls.withheld, 1);
  // combat
  assert.equal(R.combats.length, 1);
  assert.equal(R.combats[0].name, 'Pont de Roche');
  assert.deepEqual(R.combats[0].defeated, [{ name: 'Goblin', n: 1, of: 1 }]);
  assert.equal(R.combats[0].foes, 1, 'la créature cachée ne compte pas');
  // compagnie : Tobin (partagé en entier) ; Mass Baf (nom seul) n'apparaît pas
  assert.equal(R.party.length, 1);
  const t = R.party[0];
  assert.equal(t.name, 'Tobin');
  assert.equal(t.taken, 20);
  assert.equal(t.falls, 1);
  assert.equal(t.death.success, 1);
  assert.equal(t.healed, 5, 'soins reçus : 0 → 5 PV');
  assert.equal(t.dealt, 15);
  // butin publié seulement (50 po 5 pa = 50,5 po)
  assert.deepEqual(R.loot.map((l) => [l.title, l.gp, l.itemCount]), [['Coffre du chef', 50.5, 2]]);
  assert.ok(!R.loot.some((l) => l.id === lootPriv.id), 'butin privé absent');
  assert.deepEqual(R.xp.map((x) => [x.name, x.amount]), [['Tobin', 150]]);
  assert.deepEqual(R.quests.map((q) => [q.title, q.change, q.before, q.status]), [['La mine perdue', 'status', 'open', 'done']]);
  assert.deepEqual(R.quotes.map((q) => q.text), ['On ne lance pas de gobelin sur un pont !']);
  assert.equal(R.time.world, 150);
  assert.ok(R.time.played >= 0 && R.time.paused === 0);
  // distinctions : sur les jets partagés et les personnages visibles
  const ids = R.distinctions.map((d) => d.id);
  assert.ok(ids.includes('thunder') && ids.includes('stars') && ids.includes('rampart') && ids.includes('mischief') && ids.includes('brink') && ids.includes('voice') && ids.includes('mend'), ids.join());
  assert.equal(R.distinctions.find((d) => d.id === 'stars').who[0].name, 'Tobin');
  assert.equal(R.distinctions.find((d) => d.id === 'thunder').n, 15);
  assert.ok(!ids.includes('steady'), 'moyenne : au moins deux joueurs avec cinq d20');
  assert.equal(R.canEdit, true);
  assert.deepEqual(R.hidden, []);
});

test('avant publication : ni les joueurs ni les invités ne lisent le bilan ; seuls les MJ le modifient', async () => {
  for (const c of [P.julien, P.guest]) {
    const r = await c.get(`${B}/sessions/${sid}/recap`);
    assert.equal(r.status, 404); assert.equal(r.body.error.code, 'recap_unpublished');
  }
  assert.deepEqual((await P.julien.get(`${B}/recaps`)).body.items, []);
  assert.equal((await P.julien.put(`${B}/sessions/${sid}/recap`, { tv: true })).status, 403);
  assert.equal((await P.julien.post(`${B}/sessions/${sid}/recap/publish`, {})).status, 403);
  assert.equal((await P.gm.put(`${B}/sessions/${sid}/recap`, { hidden: ['pas une clé !'] })).status, 400);
  const list = (await P.gm.get(`${B}/recaps`)).body.items;
  assert.equal(list[0].sessionId, sid); assert.equal(list[0].published, null);
});

test('retrait de lignes, écran de table (sans rien de privé), publication dans le journal, lecture des joueurs', async () => {
  // l'écran de table ne montre le bilan qu'une fois envoyé par le MJ
  tok = (await P.gm.post(`${B}/display-tokens`, { label: 'Salon' })).body.token;
  assert.equal((await srv.client().get(`/api/display/${tok}`)).body.recap, null);
  let r = await P.gm.put(`${B}/sessions/${sid}/recap`, { hidden: ['dist:mischief', `loot:${loot.id}`], tv: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.hidden, ['dist:mischief', `loot:${loot.id}`]);
  assert.equal(r.body.tv, true);
  const tv = await srv.client().get(`/api/display/${tok}`);
  assert.ok(tv.body.recap, 'bilan sur l’écran');
  assert.doesNotMatch(tv.text, SECRETS);
  assert.ok(!tv.body.recap.distinctions.some((d) => d.id === 'mischief'), 'ligne retirée');
  assert.equal(tv.body.recap.loot.length, 0);
  // un joueur ne peut pas toucher recapCard en modifiant la session (page commune)
  const s = (await P.julien.get(`${B}/entries/${sid}`)).body;
  const patched = await P.julien.patch(`${B}/entries/${sid}`, { data: { ...s.data, recapCard: { tv: false, hidden: [] } } });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.body.data.recapCard.tv, true);
  // publication
  r = await P.gm.post(`${B}/sessions/${sid}/recap/publish`, {});
  assert.equal(r.status, 201, r.text);
  const eid = r.body.entry.id;
  assert.equal(r.body.entry.visibility, 'group');
  const e = (await P.julien.get(`${B}/entries/${eid}`)).body;
  assert.equal(e.type, 'note'); assert.equal(e.data.kind, 'session-recap');
  assert.match(e.title, /Bilan de la session — Soirée du pont/);
  assert.match(e.body, /Faveur des étoiles/);
  assert.match(e.body, /Death Saving Throws \(jets de sauvegarde contre la mort\)/);
  assert.doesNotMatch(JSON.stringify(e), SECRETS);
  assert.doesNotMatch(e.body, /Dés farceurs/, 'distinction retirée absente du journal');
  assert.doesNotMatch(e.body, /Coffre du chef/, 'butin retiré absent du journal');
  assert.equal(e.canWrite, false, 'les joueurs lisent, le MJ modifie');
  // les joueurs lisent maintenant le bilan (sans les lignes retirées) et sont prévenus
  const pj = await P.julien.get(`${B}/sessions/${sid}/recap`);
  assert.equal(pj.status, 200, pj.text);
  assert.equal(pj.body.canEdit, false);
  assert.ok(!pj.body.distinctions.some((d) => d.id === 'mischief'));
  assert.equal(pj.body.published.entryId, eid);
  assert.equal((await P.guest.get(`${B}/sessions/${sid}/recap`)).status, 200);
  assert.equal((await P.julien.get(`${B}/recaps`)).body.items[0].sessionId, sid);
  const notes = (await P.julien.get(`/api/notifications?campaign=${P.cid}`)).body.items;
  assert.ok(notes.some((n) => n.kind === 'recap' && n.payload.entryId === eid && n.payload.sessionId === sid));
  // le MJ remet le butin : la note publiée suit
  await P.gm.put(`${B}/sessions/${sid}/recap`, { hidden: ['dist:mischief'] });
  assert.match((await P.julien.get(`${B}/entries/${eid}`)).body.body, /Coffre du chef/);
  assert.equal((await P.julien.get(`${B}/sessions/${sid}/recap`)).body.loot.length, 1);
  // texte modifié à la main : republier garde le texte, met à jour le bilan
  await P.gm.patch(`${B}/entries/${eid}`, { body: 'Mot du MJ : quelle soirée !' });
  const again = await P.gm.post(`${B}/sessions/${sid}/recap/publish`, {});
  assert.equal(again.body.entry.id, eid);
  assert.equal(again.body.bodyKept, true);
  assert.equal((await P.julien.get(`${B}/entries/${eid}`)).body.body, 'Mot du MJ : quelle soirée !');
  assert.equal((await P.gm.get(`${B}/sessions/${sid}/recap`)).body.published.edited, true);
  // le MJ retire la note : les joueurs ne lisent plus le bilan
  await P.gm.post(`${B}/entries/${eid}/visibility`, { visibility: 'private' });
  assert.equal((await P.julien.get(`${B}/sessions/${sid}/recap`)).status, 404);
  await P.gm.post(`${B}/entries/${eid}/visibility`, { visibility: 'group' });
  // l'écran quitte le bilan quand le MJ le décide
  await P.gm.put(`${B}/sessions/${sid}/recap`, { tv: false });
  assert.equal((await srv.client().get(`/api/display/${tok}`)).body.recap, null);
});

test('une nouvelle soirée fait quitter le bilan de l’écran de table', async () => {
  await P.gm.put(`${B}/sessions/${sid}/recap`, { tv: true });
  assert.ok((await srv.client().get(`/api/display/${tok}`)).body.recap);
  await wait();
  const s2 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée suivante' })).body.id;
  assert.equal((await srv.client().get(`/api/display/${tok}`)).body.recap, null);
  // bilan d'une soirée en cours : le MJ le prépare ; les joueurs ne le voient pas
  const live = await P.gm.get(`${B}/sessions/${s2}/recap`);
  assert.equal(live.status, 200);
  assert.equal(live.body.session.status, 'live');
  assert.equal(live.body.rolls.total, 0);
  await P.gm.post(`${B}/sessions/${s2}/end`, {});
  await P.gm.put(`${B}/sessions/${sid}/recap`, { tv: false });
});

test('audit 2.2 : un joueur ne glisse pas de faux bilan (recapCard) ni de plateau sur l’écran de table, ni à la création ni par un changement de type', async () => {
  // une note « bilan » fabriquée et une soirée qui la désigne, affichée sur l'écran de table
  const fake = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'Faux bilan', visibility: 'group', data: { kind: 'session-recap', snapshot: { session: { title: 'SECRET-FAUX' }, distinctions: [] } } })).body;
  const card = { tv: true, tvAt: '9999-12-31T00:00:00.000Z', entryId: fake.id, publishedAt: '2026-01-01T00:00:00.000Z' };
  const s1 = await P.julien.post(`${B}/entries`, { type: 'session', title: 'Fausse soirée', visibility: 'group', data: { status: 'ended', startedAt: '2026-01-01T20:00:00.000Z', endedAt: '2026-01-01T23:00:00.000Z', recapCard: card } });
  assert.equal(s1.status, 201, JSON.stringify(s1.body));
  const g1 = await P.gm.get(`${B}/entries/${s1.body.id}`);
  assert.equal(g1.body.data.recapCard, undefined, 'recapCard retiré à la création');
  // par changement de type : une note portant recapCard devient une soirée
  const n2 = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'Note', visibility: 'group', data: { status: 'ended', startedAt: '2026-01-01T20:00:00.000Z', recapCard: card } })).body;
  const r2 = await P.julien.patch(`${B}/entries/${n2.id}`, { type: 'session' });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal((await P.gm.get(`${B}/entries/${n2.id}`)).body.data.recapCard, undefined, 'recapCard retiré au changement de type');
  const tv = (await srv.client().get(`/api/display/${tok}`)).body;
  assert.ok(!tv.recap || !SECRETS.test(JSON.stringify(tv.recap)), 'rien du faux bilan sur l’écran');
  assert.equal((await P.remy.get(`${B}/sessions/${s1.body.id}/recap`)).status, 404, 'pas de « bilan publié » fabriqué');
  // une note portant un plateau « sur l'écran de table » devenue carte : le plateau ne passe pas
  const n3 = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'SECRET-CARTE', visibility: 'group', data: { board: { tv: true, tvAt: '9999-12-31T00:00:00.000Z', tokens: [] } } })).body;
  assert.equal((await P.julien.patch(`${B}/entries/${n3.id}`, { type: 'map' })).status, 200);
  assert.ok(!SECRETS.test(JSON.stringify((await srv.client().get(`/api/display/${tok}`)).body.board || {})), 'la carte du joueur ne s’impose pas sur l’écran');
  for (const id of [fake.id, s1.body.id, n2.id, n3.id]) await P.julien.del(`${B}/entries/${id}`);
});

test('statistiques de la compagnie : toutes les soirées, dés selon le partage, rien de privé', async () => {
  const j = await P.julien.get(`${B}/party-stats`);
  assert.equal(j.status, 200, j.text);
  assert.doesNotMatch(j.text, SECRETS);
  const S = j.body;
  assert.equal(S.totals.sessions, 2);
  assert.equal(S.totals.rolls, 5);
  assert.equal(S.totals.nat20, 2);
  assert.equal(S.totals.defeated, 1);
  assert.equal(S.totals.gold, 50.5);
  assert.equal(S.totals.xp, 150);
  assert.equal(S.totals.falls, 1);
  assert.equal(S.sessions[0].sessionId, sid);
  assert.equal(S.sessions[0].defeated, 1);
  const me = S.players.find((p) => p.me);
  assert.equal(me.dice.nat20, 1); assert.equal(me.dice.dealt, 15); assert.equal(me.sessions, 1);
  assert.equal(me.taken, 20);
  const remy = S.players.find((p) => p.name === 'remy');
  assert.equal(remy.dice, null, 'remy ne partage pas ses statistiques de dés');
  assert.equal(remy.taken, 0, 'personnage partagé « nom seul »');
  assert.deepEqual(remy.characters, []);
  // remy voit ses propres dés
  const r = (await P.remy.get(`${B}/party-stats`)).body;
  assert.equal(r.players.find((p) => p.me).dice.nat20, 1);
  assert.equal(r.players.find((p) => p.name === 'julien').dice.nat20, 1);
  assert.equal((await srv.client().get(`${B}/party-stats`)).status, 401);
});

test('pièces du calcul : jets de dégâts, Savage Attacker, actions, pauses, horloge du monde', () => {
  assert.equal(isDamageRoll({ nat: null, kind: 'damage' }, ''), true);
  assert.equal(isDamageRoll({ nat: null }, 'Dégâts : Dague'), true);
  assert.equal(isDamageRoll({ nat: null }, 'Damage: Dagger'), true);
  assert.equal(isDamageRoll({ nat: 12 }, 'Dégâts'), false);
  assert.equal(isDamageRoll({ nat: null }, 'Soins'), false);
  const members = new Map([['u1', { id: 'u1', role: 'player' }], ['g', { id: 'g', role: 'gm' }]]);
  const res = (total, extra = {}) => JSON.stringify({ total, nat: null, ...extra });
  const S = summarizeRolls([
    { user_id: 'u1', character_id: 'c1', label: 'Dégâts : Hache · Savage Attacker 1', result: res(7) },
    { user_id: 'u1', character_id: 'c1', label: 'Dégâts : Hache · Savage Attacker 2', result: res(11) },
    { user_id: 'u1', character_id: 'c1', label: 'Dégâts : Hache', result: res(4) },
    { user_id: 'g', character_id: null, label: 'Dégâts', result: res(40) },
  ], members);
  assert.equal(S.dealt, 15, 'le meilleur des deux jets de Savage Attacker, une seule fois');
  assert.equal(S.dealtRolls, 2);
  assert.equal(S.byChar.get('c1').bigHit.total, 11);
  assert.equal(S.total, 3, 'pas les jets du MJ');
  const chars = new Map([['c1', { id: 'c1', share: 'full' }], ['c2', { id: 'c2', share: 'status' }]]);
  const act = (cid, fr) => ({ character_id: cid, detail: JSON.stringify({ q: 'x', i18n: { fr, en: { q: 'y', d: 'z' } } }) });
  const A = summarizeActions([
    act('c1', { q: '−8 PV', d: 'PV 8 → 0' }), act('c1', { q: 'Jet contre la mort : 1 naturel (2 échecs)', d: '' }), act('c1', { q: 'Jet contre la mort : succès (18 + 2 = 20)', d: '' }),
    // soins : les PV vraiment rendus (le maximum est atteint à 10 : 6 et non 9) ; soin annulé retiré
    act('c1', { q: '+4 PV', d: 'PV 0 → 4' }), act('c1', { q: '+9 PV', d: 'PV 4 → 10' }), act('c1', { q: '+3 PV', d: 'PV 7 → 10' }), act('c1', { q: 'Annulé : +3 PV', d: '' }),
    act('c2', { q: '−30 PV', d: 'PV 30 → 0' }), act('c2', { q: 'Jet contre la mort : échec', d: '' }), act('c2', { q: '+5 PV', d: 'PV 0 → 5' }),
  ], chars);
  assert.deepEqual(A.get('c1'), { taken: 8, healed: 10, falls: 1, death: { success: 1, failure: 2, nat20: 0, stable: 0 } });
  assert.deepEqual(A.get('c2'), { taken: 0, healed: 0, falls: 1, death: { success: 0, failure: 0, nat20: 0, stable: 0 } }, 'partage « état » : la chute seulement');
  const d = { pauses: [{ from: '2026-01-01T20:00:00.000Z', to: '2026-01-01T20:20:00.000Z' }], pause: { at: '2026-01-01T22:50:00.000Z' } };
  assert.equal(pausedMinutes(d, '2026-01-01T19:00:00.000Z', '2026-01-01T23:00:00.000Z'), 30);
  assert.equal(worldNow({}), null);
  assert.equal(worldNow({ clock: { minute: 600, day: 2 } }), 2 * 1440 + 600);
  assert.equal(worldNow({ gameDate: { year: 1, dayOfYear: 2 }, clock: { minute: 60 } }), (360 + 2) * 1440 + 60);
});
