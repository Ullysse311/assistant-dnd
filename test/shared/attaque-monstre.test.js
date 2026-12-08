/* Tour de monstre en un geste (3.0, lot 4, MJ2 ; shared/attaque-monstre.js) : actions lues dans les blocs de stats des
   versions de règles (formats 2024 et 2014), Multiattaque, jet d'attaque (avantage, désavantage, 20 et 1 naturels),
   dégâts par type (critique : dés doublés), immunité, résistance, vulnérabilité, PV temporaires d'abord. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { actionsDuBloc, multiattaque, jetAttaque, touche, partiesDegats, degatsCreature, appliquerPv, TOUR_LIMITES } from '../../shared/attaque-monstre.js';

const lire = (p) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${p}`, import.meta.url), 'utf8'));
const M24 = lire('srd-monstres.json');
const M14 = lire('rulesets/srd51/srd-monstres.json');
const bloc = (L, id) => L.find((x) => x.id === id);
/** Dés imposés : rend les valeurs dans l'ordre (puis la dernière). */
const des = (...v) => { let i = 0; return () => v[Math.min(i++, v.length - 1)]; };
const max = (n) => n;

test('actions du bloc (2024) : attaques, effet à sauvegarde, capacités ; Multiattaque et « Legendary Action Uses » écartées', () => {
  const dragon = actionsDuBloc(bloc(M24, 'adult-red-dragon'));
  const rend = dragon.find((a) => a.k === 'ac_:rend');
  assert.equal(rend.genre, 'attaque');
  assert.equal(rend.fois, 3, 'Multiattaque : « makes three Rend attacks »');
  assert.equal(rend.att.dmg, '1d10+8');
  assert.deepEqual(rend.att.plus.map((p) => p.type), ['fire']);
  const souffle = dragon.find((a) => a.k === 'ac_:fire-breath');
  assert.equal(souffle.genre, 'zone');
  assert.deepEqual([souffle.zone.ab, souffle.zone.dc], ['dex', 21]);
  assert.ok(dragon.some((a) => a.liste === 'la' && a.genre === 'autre'), 'actions légendaires');
  assert.ok(!dragon.some((a) => /multiattack|legendary action uses/i.test(a.nom)));
  const ogre = actionsDuBloc(bloc(M24, 'ogre'));
  assert.equal(ogre.find((a) => a.k === 'ac_:javelin').att.k, 'both', 'corps à corps ou distance');
  assert.ok(ogre.every((a) => a.fois === 1), 'sans Multiattaque : une attaque');
  assert.deepEqual(actionsDuBloc(null), []);
  assert.deepEqual(actionsDuBloc({ ac_: [null, ['', 'x']] }), []);
});

test('actions du bloc (2014) : « Melee Weapon Attack: +4 to hit » ; Multiattaque « one with its beak and one with its claws »', () => {
  const g = actionsDuBloc(bloc(M14, 'goblin'));
  assert.deepEqual(g.map((a) => [a.k, a.genre, a.att.hit, a.att.dmg, a.att.type]), [['ac_:scimitar', 'attaque', 4, '1d6+2', 'slashing'], ['ac_:shortbow', 'attaque', 4, '1d6+2', 'piercing']]);
  const hibours = bloc(M14, 'owlbear');
  assert.equal(multiattaque(hibours, 'Beak'), 1);
  assert.equal(multiattaque(hibours, 'Claws'), 1);
  // jamais plus que TOUR_LIMITES.repetitions, même si le texte le dit
  assert.equal(multiattaque({ ac_: [['Multiattack', 'The hydra makes five Bite attacks.']] }, 'Bite'), TOUR_LIMITES.repetitions);
  assert.equal(multiattaque({ ac_: [['Multiattack', 'The beast makes two Claw attacks.']] }, 'Bite'), 1, 'action non citée');
});

test('jet d’attaque : avantage et désavantage, 20 naturel critique, 1 naturel raté, CA inconnue tenue pour touchée', () => {
  assert.deepEqual(jetAttaque(4, { rng: des(11) }), { d20s: [11], nat: 11, total: 15, crit: false, rate: false });
  assert.equal(jetAttaque(4, { mode: 'adv', rng: des(3, 17) }).nat, 17);
  assert.equal(jetAttaque(4, { mode: 'dis', rng: des(3, 17) }).nat, 3);
  const crit = jetAttaque(-1, { rng: des(20) });
  assert.ok(crit.crit && touche(crit, 30), 'un 20 naturel touche toujours');
  const un = jetAttaque(30, { rng: des(1) });
  assert.ok(un.rate && !touche(un, 5), 'un 1 naturel rate toujours');
  assert.equal(touche(jetAttaque(4, { rng: des(9) }), 13), true, '13 contre CA 13 : touché');
  assert.equal(touche(jetAttaque(4, { rng: des(8) }), 13), false);
  assert.equal(touche(jetAttaque(0, { rng: des(2) }), null), true, 'CA inconnue');
});

test('dégâts par partie : dés doublés sur un critique, chaque type à part', () => {
  const rend = actionsDuBloc(bloc(M24, 'adult-red-dragon')).find((a) => a.k === 'ac_:rend').att;
  const normal = partiesDegats(rend, { rng: max });
  assert.deepEqual(normal.map((p) => [p.n, p.type]), [[18, 'slashing'], [8, 'fire']], 'dés au maximum : 10 + 8, puis 4 + 4');
  const critique = partiesDegats(rend, { crit: true, rng: max });
  assert.deepEqual(critique.map((p) => p.n), [28, 16], 'critique : 2d10 + 8 et 4d4');
  assert.deepEqual(partiesDegats({ dmg: '1', type: 'slashing' }, { rng: max }).map((p) => p.n), [1], 'sans dé');
});

test('immunité, résistance, vulnérabilité de la cible type par type ; PV temporaires d’abord, jamais sous 0', () => {
  const squelette = bloc(M24, 'skeleton');
  const r = degatsCreature([{ n: 10, type: 'bludgeoning' }, { n: 6, type: 'poison' }, { n: 5, type: 'piercing' }], squelette);
  assert.deepEqual(r.parts.map((p) => [p.mod, p.pris]), [['vul', 20], ['imm', 0], [null, 5]]);
  assert.equal(r.total, 25);
  assert.equal(degatsCreature([{ n: 7, type: 'fire' }], { res: 'fire' }).total, 3, 'résistance : moitié arrondie vers le bas');
  assert.deepEqual(appliquerPv({ current: 10, max: 12, temp: 4 }, 6), { hp: { current: 8, max: 12 }, perdus: 2, temp: 4 });
  assert.deepEqual(appliquerPv({ current: 3, max: 12 }, 50), { hp: { current: 0, max: 12 }, perdus: 3, temp: 0 });
  assert.deepEqual(appliquerPv({ current: 5, max: 5, temp: 9 }, 2).hp, { current: 5, max: 5, temp: 7 });
});
