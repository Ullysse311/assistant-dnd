// 4.0 (chantier atelier-import) : une sous-classe maison (inventée pour les tests) sur les fiches : montée de niveau par son
// identifiant ou son nom, aptitudes par niveau, ressources rechargées aux repos, sorts toujours préparés (y compris un sort
// maison), rattachement d'un personnage qui portait déjà son nom, instantané recalculé par le serveur (jamais celui du client).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, H, C;
// sous-classe imaginaire : aucun texte d'un livre
const FOG = {
  n: 'Circle of Whispering Fog', fr: 'Cercle de la Brume murmurante', cls: 'Druid', sum: 'Fog and quiet',
  d: 'Druids who listen to the fog.',
  f: [
    { n: 'Fog Speech', fr: 'Parole de brume', lv: 3, d: 'You can speak with fog banks.' },
    { n: 'Veil Step', fr: 'Pas voilé', lv: 3, d: 'Bonus Action: teleport 10 feet into fog. Uses equal to your Wisdom modifier per Long Rest.' },
    { n: 'Mist Ward', fr: 'Garde de brume', lv: 6, d: 'Reaction: reduce damage. Once per Short Rest.' },
  ],
  res: [{ n: 'Veil Step', fr: 'Pas voilé', max: 'wis', rec: 'long', lv: 3 }, { n: 'Mist Ward', fr: 'Garde de brume', max: 1, rec: 'short', lv: 6 }],
  sp: [{ lv: 3, l: ['Fog Cloud', 'Lantern of Nowhere'] }, { lv: 5, l: ['Gaseous Form'] }],
};
const LANTERN = { n: 'Lantern of Nowhere', fr: 'Lanterne de nulle part', lvl: 1, sch: 'Illusion', schfr: 'Illusion', ct: 'Action', rng: 'Self', cmp: 'V S', dur: '1 hour', cls: ['Druid'], d: 'A pale light only you see.' };
const druid = (name, level, subclass = '') => ({ name, classes: [{ id: 'druid', level, subclass }], abilities: { str: 8, dex: 14, con: 12, int: 10, wis: 16, cha: 10 }, hp: { max: 9 + (level - 1) * 5, current: 9 + (level - 1) * 5 } });

before(async () => {
  srv = await startServer();
  P = await party(srv);
  H = (p = '') => `/api/campaigns/${P.cid}/homebrew${p}`;
  C = (p = '') => `/api/campaigns/${P.cid}/characters${p}`;
});
after(async () => { await srv.close(); });

test('validation : ressources (maximum lisible) et table de sorts bornées', async () => {
  const bad = await P.gm.post(H(), { kind: 'sousclasse', data: { ...FOG, n: 'Bad Circle', res: [{ n: 'X', max: 'beaucoup', rec: 'long', lv: 3 }] } });
  assert.equal(bad.status, 400, bad.text);
  assert.match(bad.body.error.message, /maximum illisible/);
  const bad2 = await P.gm.post(H(), { kind: 'sousclasse', data: { ...FOG, n: 'Bad Circle', res: [{ n: 'X', max: 2, rec: 'jamais', lv: 3 }] } });
  assert.equal(bad2.status, 400);
});

test('montée de niveau : sous-classe maison choisie, aptitudes, ressources, sorts toujours préparés', async () => {
  const sp = await P.gm.post(H(), { kind: 'sort', data: LANTERN });
  assert.equal(sp.status, 201, sp.text);
  const sc = await P.gm.post(H(), { kind: 'sousclasse', data: FOG });
  assert.equal(sc.status, 201, sc.text);
  assert.equal(sc.body.ref, 'hb-circle-of-whispering-fog');
  assert.deepEqual(sc.body.data.res.map((r) => r.max), ['wis', 1]);
  const me = (await P.julien.post(C(), { name: 'Ysolde', sheet: druid('Ysolde', 2) })).body;
  // le client ne peut pas poser son propre instantané
  const forged = await P.julien.put(C(`/${me.id}/sheet`), { sheet: { ...me.sheet, maison: { sousclasses: { 'hb-x': { id: 'hb-x', cls: 'druid', en: 'X', f: [], resources: [{ id: 'x', en: 'X', max: 99, rec: 'long', from: 1 }], spells: [] } } } } });
  assert.equal(forged.status, 200, forged.text);
  assert.equal(forged.body.sheet.maison, undefined, 'instantané du client ignoré');
  const r = await P.julien.post(C(`/${me.id}/actions`), { action: 'advance', args: { classId: 'druid', subclass: 'hb-circle-of-whispering-fog', hp: 'fixed' } });
  assert.equal(r.status, 200, r.text);
  const s = r.body.character.sheet;
  assert.equal(s.classes[0].subclass, 'hb-circle-of-whispering-fog');
  assert.ok(s.maison?.sousclasses?.['hb-circle-of-whispering-fog'], 'instantané posé par le serveur');
  assert.deepEqual(r.body.data.recap.features.filter((f) => f.homebrew).map((f) => f.en), ['Fog Speech', 'Veil Step']);
  // ressource « modificateur de Sagesse » (16 → +3), rechargée au repos long
  assert.equal(s.resources['veil-step']?.max, 3);
  assert.equal(s.resources['veil-step']?.recover, 'long');
  assert.equal(s.resources['mist-ward'], undefined, 'pas avant le niveau 6');
  // sorts toujours préparés : sort du SRD et sort maison, rattachés à la classe, hors du décompte
  const always = (s.spells || []).filter((x) => x.always && x.source === 'subclass').map((x) => x.id).sort();
  assert.deepEqual(always, ['fog-cloud', 'hb-lantern-of-nowhere']);
  assert.ok(!always.includes('gaseous-form'), 'niveau 5 pas encore atteint');
  // usage puis repos long : la ressource revient comme celles du SRD
  const used = await P.julien.post(C(`/${me.id}/actions`), { action: 'useResource', args: { id: 'veil-step' } });
  assert.equal(used.status, 200, used.text);
  assert.equal(used.body.character.sheet.resources['veil-step'].used, 1);
  const rest = await P.julien.post(C(`/${me.id}/actions`), { action: 'longRest', args: {} });
  assert.equal(rest.status, 200, rest.text);
  assert.equal(rest.body.character.sheet.resources['veil-step'].used, 0);
  // niveaux 4, 5, 6 : sort de niveau 5, ressource de niveau 6 (repos court)
  let cur = rest.body.character;
  for (let i = 0; i < 3; i++) cur = (await P.julien.post(C(`/${me.id}/actions`), { action: 'advance', args: { classId: 'druid', hp: 'fixed' } })).body.character;
  assert.equal(cur.sheet.level, 6);
  assert.ok(cur.sheet.spells.some((x) => x.id === 'gaseous-form' && x.always), 'sort de niveau 5 ajouté d’office');
  assert.equal(cur.sheet.resources['mist-ward']?.recover, 'short');
});

test('nom écrit à la main : rattachement à l’import, révision au nom du MJ ; sous-classe du SRD jamais touchée', async () => {
  const old = (await P.remy.post(C(), { name: 'Brann', sheet: druid('Brann', 4, 'Cercle de la brume murmurante') })).body;
  const land = (await P.remy.post(C(), { name: 'Terra', sheet: druid('Terra', 3, 'circle-of-the-land') })).body;
  // création avant la sous-classe : déjà rattaché si elle existe (elle existe : test précédent)
  assert.equal(old.sheet.classes[0].subclass, 'hb-circle-of-whispering-fog', 'rattaché dès la création');
  // une nouvelle sous-classe importée par lot rattache les fiches qui portaient son nom
  const dusk = { ...FOG, n: 'Circle of Dusk Lanterns', fr: 'Cercle des Lanternes du soir', res: [{ n: 'Dusk Glow', max: 'pb', rec: 'long', lv: 3 }], sp: [] };
  const other = (await P.remy.post(C(), { name: 'Odo', sheet: druid('Odo', 3, 'Circle of Dusk Lanterns') })).body;
  assert.equal(other.sheet.classes[0].subclass, 'Circle of Dusk Lanterns');
  const imp = await P.gm.post(H('/import'), { items: [{ kind: 'sousclasse', data: dusk }] });
  assert.equal(imp.status, 200, imp.text);
  assert.ok(imp.body.linked >= 1, imp.text);
  const odo = (await P.remy.get(C(`/${other.id}`))).body;
  assert.equal(odo.sheet.classes[0].subclass, 'hb-circle-of-dusk-lanterns');
  assert.equal(R.derive(odo.sheet).resources.find((x) => x.id === 'dusk-glow')?.max, 2, 'bonus de maîtrise au niveau 3');
  const hist = (await P.remy.get(C(`/${other.id}/history`))).body;
  assert.ok(JSON.stringify(hist).includes('rattachée'), JSON.stringify(hist).slice(0, 400));
  const terra = (await P.remy.get(C(`/${land.id}`))).body;
  assert.equal(terra.sheet.classes[0].subclass, 'circle-of-the-land');
  assert.equal(terra.sheet.maison, undefined);
});

test('brouillon du MJ : sur aucune fiche ; sous-classe retirée : la fiche garde son instantané', async () => {
  const draft = await P.gm.post(H(), { kind: 'sousclasse', data: { ...FOG, n: 'Circle of Secret Roots', sp: [] }, published: false });
  assert.equal(draft.status, 201);
  const c = (await P.julien.post(C(), { name: 'Roots', sheet: druid('Roots', 3, 'Circle of Secret Roots') })).body;
  assert.equal(c.sheet.classes[0].subclass, 'Circle of Secret Roots', 'un brouillon ne se rattache pas');
  const list = (await P.gm.get(H())).body.items;
  const dusk = list.find((x) => x.ref === 'hb-circle-of-dusk-lanterns');
  const odo = (await P.remy.get(C())).body.items.find((x) => x.name === 'Odo');
  assert.equal((await P.gm.del(H(`/${dusk.id}`))).status, 200);
  const edit = await P.remy.put(C(`/${odo.id}/sheet`), { sheet: { ...odo.sheet, notes: 'après' } });
  assert.equal(edit.status, 200, edit.text);
  assert.ok(edit.body.sheet.maison?.sousclasses?.['hb-circle-of-dusk-lanterns'], 'instantané gardé');
  assert.equal(R.derive(edit.body.sheet).resources.find((x) => x.id === 'dusk-glow')?.max, 2);
});

test('babioles du MJ (settings.babioles) : écrites par le MJ seul, validées, lisibles des membres', async () => {
  const cur = `/api/campaigns/${P.cid}`;
  const own = { add: ['  Une plume de hibou en verre ', 'une plume de hibou en verre', 'Un bouton qui fredonne'], only: false };
  const r = await P.gm.patch(cur, { settings: { babioles: own } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.settings.babioles, { add: ['Une plume de hibou en verre', 'Un bouton qui fredonne'], only: false });
  const seen = await P.julien.get(cur);
  assert.deepEqual(seen.body.settings.babioles.add, ['Une plume de hibou en verre', 'Un bouton qui fredonne'], 'les joueurs les tirent à la création');
  assert.equal((await P.julien.patch(cur, { settings: { babioles: { add: ['Triche'] } } })).status, 403);
  const bad = await P.gm.patch(cur, { settings: { babioles: { add: 'pas une liste' } } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error.message, /Babioles du MJ invalides/);
  assert.equal((await P.gm.patch(cur, { settings: { babioles: { add: Array.from({ length: 101 }, (_, i) => `Babiole ${i}`) } } })).status, 400);
  const reset = await P.gm.patch(cur, { settings: { babioles: null } });
  assert.equal(reset.body.settings.babioles, null);
});
