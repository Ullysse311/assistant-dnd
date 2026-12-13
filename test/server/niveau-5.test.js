// 4.0.2 (chantier niveau-5) : passage au niveau 5 par l'API d'une fiche de sous-classe maison (fixture inventée) : contenu
// maison importé par le MJ, montée de niveau en UNE révision (sort du legs ajouté dans la même), message qui nomme le sort,
// une seule annulation qui ramène au niveau 4, recopie des sorts vide sans révision, libellé bilingue au fil d'activité,
// bonus « × bonus de maîtrise » posé par le joueur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

const F = JSON.parse(fs.readFileSync(new URL('../shared/fixtures/niveau-5.json', import.meta.url), 'utf8'));
let srv, P, C;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  C = (p = '') => `/api/campaigns/${P.cid}/characters${p}`;
  const imp = await P.gm.post(`/api/campaigns/${P.cid}/homebrew/import`, F.homebrew);
  assert.equal(imp.status, 200, imp.text);
  assert.equal(imp.body.created, 4);
});
after(async () => { await srv.close(); });

const ids = (s) => (s.spells || []).map((x) => x.id).sort();

test('guerrière de sous-classe maison 4 → 5 : une révision, Ténèbres ajouté et nommé, une annulation ramène au niveau 4', async () => {
  const cr = await P.julien.post(C(), { name: F.guerriere.name, sheet: F.guerriere });
  assert.equal(cr.status, 201, cr.text);
  const me = cr.body;
  assert.equal(me.sheet.classes[0].subclass, 'hb-garrison-blade');
  assert.ok(me.sheet.maison?.sousclasses?.['hb-garrison-blade'], 'instantané posé par le serveur');
  assert.deepEqual(ids(me.sheet), ['fire-bolt', 'hellish-rebuke', 'thaumaturgy']);
  const h0 = (await P.julien.get(C(`/${me.id}/history`))).body.items.length;
  // l'assistant envoie la 4e botte d'arme qui manquait ; rien d'autre n'est réclamé pour la sous-classe maison
  const o = R.levelUpOptions(me.sheet, 'fighter');
  assert.deepEqual(o.choices.map((c) => c.kind), ['weapon-mastery']);
  const r = await P.julien.post(C(`/${me.id}/actions`), { action: 'advance', args: { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] } });
  assert.equal(r.status, 200, r.text);
  const s = r.body.character.sheet;
  assert.equal(s.level, 5);
  assert.deepEqual(s.hp, { current: 59, max: 59, temp: 0 });
  assert.equal(s.resources['tactical-dice'].max, 4, 'ressource de la sous-classe maison');
  // le sort du legs infernal du niveau 5 est sur la fiche, dans la même révision que la montée
  assert.deepEqual(ids(s), ['darkness', 'fire-bolt', 'hellish-rebuke', 'thaumaturgy']);
  const dk = s.spells.find((x) => x.id === 'darkness');
  assert.equal(dk.always, true);
  assert.equal(dk.source, 'species');
  const hist = (await P.julien.get(C(`/${me.id}/history`))).body.items;
  assert.equal(hist.length, h0 + 1, 'une seule révision');
  assert.equal(hist[0].q, 'Niveau 4 → 5');
  assert.match(hist[0].d, /PV max 59 \(\+11 dont \+2 de bonus\)/);
  // le message de l'espèce nomme le sort (et plus son identifiant)
  const sp = r.body.msgs.find((m) => m.code === 'species-spell');
  assert.match(sp.m, /Ténèbres/);
  assert.doesNotMatch(sp.m, /darkness/);
  // le fil d'activité a les deux langues (chaque lecteur lit la sienne)
  const ligne = async (c) => (await c.get(`/api/campaigns/${P.cid}/activity`)).body.items.find((x) => x.verb === 'character_action' && x.characterId === me.id);
  assert.equal((await ligne(P.julien)).detail.q, 'Niveau 4 → 5');
  await P.julien.patch('/api/me', { lang: 'en' });
  const en = (await ligne(P.julien)).detail;
  await P.julien.patch('/api/me', { lang: 'fr' });
  assert.equal(en.q, 'Level 4 → 5');
  assert.match(en.d, /^HP maximum 59 \(\+11 incl\. \+2 from bonuses\)/);
  // une recopie des sorts sans rien à faire (le client la lance après la montée) : aucune révision
  const sync = await P.julien.post(C(`/${me.id}/actions`), { action: 'spellSync', args: { spells: [] } });
  assert.equal(sync.status, 200, sync.text);
  assert.equal((await P.julien.get(C(`/${me.id}/history`))).body.items.length, h0 + 1, 'recopie vide : rien dans l’historique');
  // « Annuler » défait toute la montée d'un coup
  const u = await P.julien.post(C(`/${me.id}/undo`), {});
  assert.equal(u.status, 200, u.text);
  assert.equal(u.body.undone, 'Niveau 4 → 5');
  const back = u.body.character.sheet;
  assert.equal(back.classes[0].level, 4);
  assert.deepEqual(back.hp, { current: 48, max: 48, temp: 0 });
  assert.deepEqual(ids(back), ['fire-bolt', 'hellish-rebuke', 'thaumaturgy']);
  assert.equal(Object.keys(back.masteries).length, 3);
});

test('même montée en anglais : libellé anglais, français au fil d’activité, sort nommé en anglais', async () => {
  assert.equal((await P.remy.patch('/api/me', { lang: 'en' })).status, 200);
  const me = (await P.remy.post(C(), { name: 'Brindille EN', sheet: F.guerriere })).body;
  const r = await P.remy.post(C(`/${me.id}/actions`), { action: 'advance', args: { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.q, 'Level 4 → 5');
  assert.match(r.body.d, /^HP maximum 59 \(\+11 incl\. \+2 from bonuses\) · Proficiency Bonus \+3/);
  assert.match(r.body.msgs.find((m) => m.code === 'species-spell').m, /Darkness/);
  const ligne = async () => (await P.remy.get(`/api/campaigns/${P.cid}/activity`)).body.items.find((x) => x.verb === 'character_action' && x.characterId === me.id);
  assert.equal((await ligne()).detail.q, 'Level 4 → 5');
  assert.match((await ligne()).detail.d, /Darkness/, 'sort recopié, nommé');
  await P.remy.patch('/api/me', { lang: 'fr' });
  const fr = (await ligne()).detail;
  assert.equal(fr.q, 'Niveau 4 → 5');
  assert.match(fr.d, /^PV max 59 \(\+11 dont \+2 de bonus\).*Ténèbres/);
});

test('bonus « × bonus de maîtrise » posé par le joueur : 2d6+7 au niveau 5, une révision, annulable', async () => {
  const me = (await P.julien.post(C(), { name: 'Brindille 2', sheet: F.guerriere })).body;
  const up = (await P.julien.post(C(`/${me.id}/actions`), { action: 'advance', args: { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] } })).body.character;
  const flame = (s) => R.derive(s).attacks.find((x) => x.itemId === 'itflame').dmg;
  assert.equal(flame(up.sheet), '2d6+6');
  const r = await P.julien.post(C(`/${me.id}/actions`), { action: 'bonus', args: { op: 'edit', id: 'bswing1', value: 1, perPb: true, label: 'Woodcutter Swing' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.q, 'Bonus modifié : Dégâts d’arme +1 × bonus de maîtrise');
  const b = r.body.character.sheet.bonuses.find((x) => x.id === 'bswing1');
  assert.deepEqual([b.value, b.perPb, b.source, b.itemId], [1, true, 'feat', 'itflame']);
  assert.equal(flame(r.body.character.sheet), '2d6+7');
  const u = await P.julien.post(C(`/${me.id}/undo`), {});
  assert.equal(flame(u.body.character.sheet), '2d6+6');
  assert.equal(u.body.character.sheet.level, 5, 'seul le bonus est défait');
});

test('roublard importé 4 → 5 et moine 5 → 6 par l’API : aucune erreur, valeurs attendues', async () => {
  const t = (await P.julien.post(C(), { name: F.roublard.name, sheet: F.roublard })).body;
  const rt = await P.julien.post(C(`/${t.id}/actions`), { action: 'advance', args: { classId: 'rogue', hp: 'fixed' } });
  assert.equal(rt.status, 200, rt.text);
  assert.deepEqual(rt.body.character.sheet.hp, { current: 43, max: 43, temp: 0 });
  assert.equal(R.derive(rt.body.character.sheet).classStats.rogue.sneakAttack, '3d6');
  const m = (await P.remy.post(C(), { name: F.moine.name, sheet: F.moine })).body;
  assert.equal(R.derive(m.sheet).speed, 60);
  const rm = await P.remy.post(C(`/${m.id}/actions`), { action: 'advance', args: { classId: 'monk', hp: 'fixed' } });
  assert.equal(rm.status, 200, rm.text);
  const sm = rm.body.character.sheet;
  assert.equal(sm.level, 6);
  assert.equal(R.derive(sm).speed, 65);
  assert.deepEqual(sm.bonuses.map((x) => [x.id, x.value]), [['bgmspeed', 20]], 'le bonus de vitesse reste');
});
