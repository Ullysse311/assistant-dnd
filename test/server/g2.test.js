// Chantier G2 : la fiche de la création guidée passe par POST /characters ; sorts (cast, spellAdd, spellPrepare, spellSync),
// montée de niveau (advance, featTake) et XP déclarée passent par POST …/actions, avec les droits habituels
// (seul le joueur écrit sa fiche ; MJ, autre joueur, invité, anonyme : refusés ; MJ d'une autre campagne : rien).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import { finalSheet, choicesFromState, syncExtract, advanceArgs, withSpellRecords } from '../../web/src/views/_perso-logic.js';
import { STANDARD_ARRAY_BY_CLASS } from '../../shared/rules/index.js';

const SPELLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const EQUIP = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-equipement.json', import.meta.url), 'utf8'));
let srv, P, B, id, other;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  other = await srv.userClient('zoe', { isAdmin: true });
});
after(async () => { await srv.close(); });

const paladin = () => finalSheet(choicesFromState({
  name: 'Écume', species: 'dragonborn', origin: { ancestry: 'gold' }, background: 'soldier', backgroundTool: 'dice', bonus: { str: 2, con: 1 },
  classId: 'paladin', skills: ['insight', 'persuasion'], method: 'standard', base: { ...STANDARD_ARRAY_BY_CLASS.paladin }, eqClass: 'A', eqBg: 'A', holySymbol: 'amulet',
  cantrips: [], spells: ['heroism', 'searing-smite'], languages: ['draconic', 'elvish'],
}), { spells: SPELLS, equipment: EQUIP, lang: 'fr' }).sheet;

test('création guidée : la fiche complète est acceptée telle quelle (objets v2 équipés, sorts, build) ; invité et anonyme refusés', async () => {
  const sheet = paladin();
  assert.equal((await P.guest.post(`${B}/characters`, { name: 'Écume', sheet })).status, 403);
  assert.equal((await srv.client().post(`${B}/characters`, { name: 'Écume', sheet })).status, 401);
  const r = await P.julien.post(`${B}/characters`, { name: 'Écume', sheet, shareGroup: 'status', shareGm: 'full' });
  assert.equal(r.status, 201, r.text);
  id = r.body.id;
  const s = r.body.sheet;
  assert.ok(s.inventory.some((x) => x.armor?.srd === 'chain-mail' && x.equipped), 'cotte de mailles équipée');
  assert.ok(s.spells.some((x) => x.id === 'heroism' && x.prepared), 'sorts préparés');
  assert.equal(s.build.origin.ancestry, 'gold');
  assert.ok(JSON.stringify(sheet).length < 60000, 'fiche légère');
});

test('Mes sorts : lancer, préparer, ajouter, toujours préparés, par le joueur seul', async () => {
  const url = `${B}/characters/${id}/actions`;
  const cast = { action: 'cast', args: { id: 'heroism', classId: 'paladin' } };
  for (const [c, code] of [[P.gm, 403], [P.remy, 403], [P.guest, 403], [other, 404]]) assert.equal((await c.post(url, cast)).status, code);
  assert.equal((await srv.client().post(url, cast)).status, 401);
  let r = await P.julien.post(url, cast);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.character.sheet.slots[1].used, 1);
  assert.match(r.body.character.sheet.concentration.spell, /Heroism/);
  // sort pas sur la liste du paladin : refusé par le moteur (400), fiche inchangée
  r = await P.julien.post(url, { action: 'spellAdd', args: { spell: SPELLS.find((x) => x.id === 'fireball'), classId: 'paladin' } });
  assert.equal(r.status, 400);
  // niveau 2 : Divine Smite toujours préparé, inscrit par spellSync (extrait du SRD seulement), lancé sans emplacement
  r = await P.julien.post(url, { action: 'advance', args: withSpellRecords(advanceArgs({ classId: 'paladin', method: 'fixed', options: { 'fighting-style': 'blessed-warrior' }, cantrips: ['guidance', 'sacred-flame'], spells: ['bless'] }).args, SPELLS, 'paladin') });
  assert.equal(r.status, 200, r.text);
  let sheet = r.body.character.sheet;
  assert.equal(sheet.level, 2);
  assert.ok(sheet.spells.some((x) => x.id === 'guidance'), 'sorts mineurs du Guerrier béni');
  const extract = syncExtract(sheet, SPELLS);
  assert.deepEqual(extract.map((x) => x.id), ['divine-smite']);
  r = await P.julien.post(url, { action: 'spellSync', args: { spells: extract } });
  assert.equal(r.status, 200, r.text);
  r = await P.julien.post(url, { action: 'cast', args: { id: 'divine-smite', classId: 'paladin', free: 'paladins-smite' } });
  assert.equal(r.status, 200, r.text);
  sheet = r.body.character.sheet;
  assert.equal(sheet.resources['paladins-smite'].used, 1);
  // préparer au-delà du maximum : refusé
  r = await P.julien.post(url, { action: 'spellAdd', args: { spell: SPELLS.find((x) => x.id === 'command'), classId: 'paladin' } });
  assert.equal(r.status, 200, r.text);
  r = await P.julien.post(url, { action: 'spellPrepare', args: { id: 'command', classId: 'paladin', on: true } });
  assert.equal(r.status, 400, 'préparés au complet');
});

test('XP déclarée par le joueur et don reporté : actions du joueur, refusées aux autres', async () => {
  const url = `${B}/characters/${id}/actions`;
  assert.equal((await P.remy.post(url, { action: 'xp', args: { amount: 300 } })).status, 403);
  let r = await P.julien.post(url, { action: 'xp', args: { amount: 900, reason: 'Gobelins du gué' } });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.msgs.some((m) => m.code === 'level-up-available'));
  r = await P.julien.post(url, { action: 'featTake', args: { feat: 'grappler', asi: { str: 1 } } });
  assert.equal(r.status, 400, 'prérequis de niveau 4');
  const hist = (await P.julien.get(`${B}/characters/${id}/history`)).body.items;
  assert.ok(hist.some((h) => /Sort|Spell/.test(h.q)));
});
