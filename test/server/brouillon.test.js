// 3.2 (lot 10, MJ3) : brouillon de session assisté. La matière est lue par le serveur avec les droits du MJ (résumé de
// la dernière session, quêtes ouvertes, indices pas trouvés, carnet de bord) ; jamais ce qu'un joueur garde privé.
// La réponse de Claude est vérifiée (liens inventés retirés) et RIEN n'est créé avant « Garder » (POST …/scenes).
// Client IA simulé (ctx.aiFactory) : aucun appel réel, rien de payant.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { valider } from '../../server/services/brouillon.js';

let srv, P, B, ids;
const CANARY = 'canaribrouillon7Qz';
const KEY = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234';
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const calls = [];
let reply = '';
const plans = () => srv.ctx.db.prepare("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND type = 'plan' AND deleted_at IS NULL").get(P.cid).n;

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  srv.ctx.aiFactory = () => ({ messages: { create: async (p) => { calls.push(p); return { content: [{ type: 'text', text: reply }], model: p.model, usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: 'end_turn' }; } } });
  const mk = async (who, body) => ok(await P[who].post(`${B}/entries`, body), 201).id;
  ids = {
    port: await mk('gm', { type: 'place', title: 'Le port aux brumes', visibility: 'gm', body: 'Quais noyés de brouillard.' }),
    veuve: await mk('gm', { type: 'npc', title: 'Veuve Grisaille', visibility: 'gm', body: 'Armatrice qui ment.' }),
    lettre: await mk('gm', { type: 'clue', title: 'Lettre déchirée', visibility: 'gm', body: 'Signée d’un sceau noir.' }),
    phare: await mk('gm', { type: 'quest', title: 'Rallumer le phare', visibility: 'group', data: { status: 'open' } }),
    vieille: await mk('gm', { type: 'quest', title: 'Quête achevée', visibility: 'group', data: { status: 'done' } }),
  };
  // ce que remy garde pour lui : jamais dans la matière du MJ
  await mk('remy', { type: 'quest', title: `Secret ${CANARY}`, visibility: 'private', data: { status: 'open', personal: true } });
  await mk('remy', { type: 'note', title: 'Note perso', visibility: 'private', body: `ne rien dire ${CANARY}` });
  // une session jouée, avec son résumé, et une promesse au carnet de bord
  const s = ok(await P.gm.post(`${B}/sessions`, { title: 'Session des brumes' }), 201);
  ok(await P.gm.post(`${B}/logbook`, { kind: 'promise', text: 'Une scène pour la sœur de Brom', userId: P.remy.user.id }), 201);
  ok(await P.gm.post(`${B}/sessions/${s.id}/end`, { summary: 'Les héros ont fui le port après avoir volé la lettre.' }));
});
after(async () => { await srv.close(); });

test('brouillon : « Claude lira… » réservé au MJ ; sans clé, demander un brouillon est refusé avec la raison', async () => {
  const r = ok(await P.gm.get(`${B}/plan-draft`));
  assert.equal(r.recap.title, 'Session des brumes');
  assert.equal(r.recap.hasText, true);
  assert.deepEqual(r.quests.titles, ['Rallumer le phare'], 'quête achevée et quête privée d’un joueur écartées');
  assert.deepEqual(r.clues.titles, ['Lettre déchirée']);
  assert.equal(r.marks.promises, 1);
  assert.ok(!JSON.stringify(r).includes(CANARY));
  for (const c of [P.julien, P.remy, P.guest]) assert.equal((await c.get(`${B}/plan-draft`)).status, 403);
  // sans clé IA (ni à soi, ni de la campagne, ni du serveur)
  assert.equal(ok(await P.gm.get(`${B}/ai`)).available, false);
  const no = await P.gm.post(`${B}/ai`, { mode: 'plan', input: '', lang: 'fr' });
  assert.equal(no.status, 412);
  assert.equal(no.body.error.code, 'ai_unavailable');
  assert.equal(calls.length, 0);
});

test('brouillon : contexte projeté par le serveur, liens inventés retirés, rien de créé avant « Garder »', async () => {
  for (const who of ['gm', 'julien', 'guest']) ok(await P[who].put('/api/me/secrets/anthropic', { value: KEY }));
  const before = plans();
  reply = 'Voici le plan :\n' + JSON.stringify({
    title: 'Retour au port',
    scenes: [
      { title: 'Les quais', hook: 'La Veuve attend sur le quai.', notes: 'Lâcher la lettre ici.', minutes: 40, place: ids.port, npcs: [ids.veuve, 'ZZZZZZZZZZZZ'], clues: [ids.lettre] },
      { title: 'Le phare', hook: 'La lanterne est froide.', minutes: 9999, place: ids.veuve, npcs: [ids.port], clues: [] },
      { title: '', hook: 'sans titre : écartée' },
    ],
    clues: [ids.lettre, ids.phare],
  });
  const out = ok(await P.gm.post(`${B}/ai`, { mode: 'plan', input: 'Une session courte, centrée sur le port.', lang: 'fr' }));
  assert.equal(calls.length, 1);
  const sys = calls[0].system;
  for (const s of ['Les héros ont fui le port', 'Rallumer le phare', 'Lettre déchirée', 'Le port aux brumes', 'Veuve Grisaille', 'Une scène pour la sœur de Brom', ids.lettre]) assert.ok(sys.includes(s), s);
  assert.ok(!sys.includes(CANARY), 'rien de privé d’un joueur');
  assert.ok(!sys.includes('Quête achevée'));
  assert.match(calls[0].messages.at(-1).content, /Consigne du MJ : Une session courte/);
  const d = out.json;
  assert.equal(d.title, 'Retour au port');
  assert.equal(d.scenes.length, 2, 'la scène sans titre est écartée');
  assert.deepEqual(d.scenes[0].npcs, [ids.veuve], 'identifiant inventé retiré');
  assert.equal(d.scenes[0].place, ids.port);
  assert.equal(d.scenes[1].place, null, 'un PNJ n’est pas un lieu');
  assert.deepEqual(d.scenes[1].npcs, [], 'un lieu n’est pas un PNJ');
  assert.equal(d.scenes[1].minutes, 600, 'durée bornée');
  assert.deepEqual(d.clues, [ids.lettre], 'une quête n’est pas un indice');
  assert.equal(d.refs[ids.veuve].title, 'Veuve Grisaille');
  assert.equal(plans(), before, 'rien de créé : le brouillon n’existe que dans la réponse');
  // « Garder » : le plan est créé par la route ordinaire, avec les liens vérifiés
  const kept = ok(await P.gm.post(`${B}/scenes`, { title: d.title, scenes: d.scenes, clues: d.clues }), 201);
  assert.equal(plans(), before + 1);
  assert.deepEqual(kept.scenes.map((s) => s.title), ['Les quais', 'Le phare']);
  assert.equal(kept.scenes[0].place.title, 'Le port aux brumes');
  assert.equal(kept.visibility, 'private');
});

test('brouillon : réservé au MJ (joueur, invité : 403) ; réponse illisible → aucun brouillon, rien de créé', async () => {
  const n = calls.length;
  assert.equal((await P.julien.post(`${B}/ai`, { mode: 'plan', input: '' })).status, 403);
  assert.equal((await P.guest.post(`${B}/ai`, { mode: 'plan', input: '' })).status, 403);
  assert.equal(calls.length, n, 'aucun appel pour un refus');
  const before = plans();
  reply = 'Désolé, je ne peux pas.';
  const out = ok(await P.gm.post(`${B}/ai`, { mode: 'plan', input: '', lang: 'en' }));
  assert.equal(out.json, null);
  assert.equal(plans(), before);
  assert.match(calls.at(-1).system, /Write every text in English only/);
  assert.equal(calls.at(-1).messages.at(-1).content, 'Prepare the plan of the next session.');
});

test('valider : pur, déterministe, ne garde que les fiches du contexte et du bon genre', () => {
  const c = { places: [{ id: 'PLACE0000001', title: 'Port' }], npcs: [{ id: 'NPC000000001', title: 'Veuve' }], clues: [{ id: 'CLUE00000001', title: 'Lettre' }] };
  assert.equal(valider(null, c), null);
  assert.equal(valider({ scenes: [] }, c), null);
  assert.equal(valider({ scenes: [{ title: '   ' }] }, c), null);
  const j = { title: 'x'.repeat(300), scenes: Array.from({ length: 12 }, (_, i) => ({ title: `S${i}`, place: 'CLUE00000001', npcs: ['NPC000000001', 'NPC000000001'], minutes: -5 })) };
  const d = valider(j, c);
  assert.equal(d.scenes.length, 8, 'huit scènes au plus');
  assert.equal(d.title.length, 120);
  assert.equal(d.scenes[0].place, null);
  assert.deepEqual(d.scenes[0].npcs, ['NPC000000001'], 'sans doublon');
  assert.equal(d.scenes[0].minutes, 0);
  assert.deepEqual(valider(j, c), d);
});
