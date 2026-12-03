// R23 (2.0, chantier J) : commande inconnue dans la barre → Claude (IA dans l'appli) PROPOSE une commande.
// Le serveur vérifie la proposition (barre de commande du moteur) et calcule un aperçu sur une copie de la fiche du
// joueur ; rien n'est appliqué : le client n'exécute qu'après la confirmation du joueur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, ilse;
const calls = [];
let reply = '';

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const sheet = R.newSheet({ name: 'Ilse', species: 'orc', classes: [{ id: 'cleric', level: 3 }], abilities: { str: 12, dex: 14, con: 14, int: 10, wis: 16, cha: 10 } });
  ilse = (await P.julien.post(`${B}/characters`, { name: 'Ilse', sheet })).body;
  srv.ctx.aiFactory = () => ({ messages: { create: async (p) => { calls.push(p); return { content: [{ type: 'text', text: reply }], model: p.model, usage: {}, stop_reason: 'end_turn' }; } } });
  for (const who of ['julien', 'remy', 'guest']) await P[who].put('/api/me/secrets/anthropic', { value: 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234' });
});
after(async () => { await srv.close(); });

const ask = (who, input, extra = {}) => P[who].post(`${B}/ai`, { mode: 'command', input, characterId: ilse.id, ...extra });

test('R23 : la proposition est vérifiée par la barre de commande et prévisualisée, jamais appliquée', async () => {
  const hp0 = (await P.julien.get(`${B}/characters/${ilse.id}`)).body.sheet.hp.current;
  reply = '{"command": "-7 gobelin", "explanation": "Retire 7 PV à Ilse (coup du gobelin)."}';
  const r = await ask('julien', 'je me suis pris sept points par le gobelin');
  assert.equal(r.status, 200, r.text);
  const j = r.body.json;
  assert.equal(j.command, '-7 gobelin');
  assert.equal(j.parsed.c, 'damage');
  assert.equal(j.parsed.args.amount, 7);
  assert.match(j.preview.q, /−7 PV/);
  assert.match(j.preview.d, new RegExp(`${hp0} → ${hp0 - 7}`));
  assert.equal((await P.julien.get(`${B}/characters/${ilse.id}`)).body.sheet.hp.current, hp0, 'rien n’est appliqué');
  // le modèle rapide, l'aide de la barre dans la langue du joueur, la fiche calculée du joueur
  const sys = calls.at(-1).system;
  assert.equal(calls.at(-1).model, srv.ctx.config.aiModelFast);
  assert.match(sys, /<command_bar_help>/);
  assert.match(sys, /Dégâts \(PV temporaires d’abord\)/);
  assert.match(sys, /Reply ONLY with JSON/);
  assert.match(sys, /<computed_values/);
  assert.equal(calls.at(-1).messages.at(-1).content, 'je me suis pris sept points par le gobelin');
});

test('R23 : commande incomprise, renvoi vers l’assistant ou réponse illisible → aucune commande', async () => {
  for (const bad of ['{"command": "fais un truc magique", "explanation": "?"}', '{"command": "mon tour : je fais quoi ?", "explanation": "x"}', 'Je ne sais pas.', '{"command": null, "explanation": "C’est au MJ de trancher."}']) {
    reply = bad;
    const r = await ask('julien', 'truc');
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.json.command, null, bad);
    assert.equal(r.body.json.preview, undefined);
  }
  assert.equal((await ask('julien', 'truc')).body.json.explanation, 'C’est au MJ de trancher.');
  // une règle refusée par le moteur est montrée comme telle dans l'aperçu
  reply = '{"command": "emplacement 9", "explanation": "Dépense un emplacement de niveau 9."}';
  const r = await ask('julien', 'je lance un sort de niveau 9');
  assert.equal(r.body.json.command, 'emplacement 9');
  assert.ok(r.body.json.preview.error, JSON.stringify(r.body.json));
});

test('R23 : jamais la fiche d’un autre ; l’invité n’y a pas accès ; anglais', async () => {
  reply = '{"command": "-3", "explanation": "x"}';
  // Rémy passe l'identifiant du personnage de Julien : ni contexte ni aperçu tirés de cette fiche
  const r = await ask('remy', 'aïe');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.json.preview, null);
  assert.ok(!calls.at(-1).system.includes('<character_sheet'), 'aucune fiche dans le contexte de Rémy');
  assert.equal((await ask('guest', 'aïe')).status, 403);
  await P.julien.patch('/api/me', { lang: 'en' });
  reply = '{"command": "heal 4", "explanation": "Heals 4 HP."}';
  const e = await ask('julien', 'i drink a bit and feel better, 4 points');
  assert.equal(e.body.json.parsed.c, 'heal');
  assert.match(calls.at(-1).system, /Healing/);
  assert.match(calls.at(-1).system, /prefer the player's language, English/);
  await P.julien.patch('/api/me', { lang: 'fr' });
  // sans clé : indisponible, comme les autres modes
  await P.remy.del('/api/me/secrets/anthropic');
  assert.equal((await ask('remy', 'aïe')).status, 412);
});
