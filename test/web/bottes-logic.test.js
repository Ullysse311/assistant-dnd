/* 4.2 (bilan-fiche) : section « Bottes d'arme » de la fiche (web/src/views/_bottes-logic.js) : armes permises (union des
   classes qui ont Weapon Mastery), plafond, clés gardées (arme maison), changements indiqués, valeur enregistrée. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { bottesEtat, bottesBascule, bottesBloquee, bottesChangements, bottesRegle, bottesTropDeChangements, bottesSuivantes, BOTTES_GROUPES } from '../../web/src/views/_bottes-logic.js';

const sheet = (classes, masteries = {}) => R.newSheet({ name: 'Essai', species: 'human', classes, masteries });

test('armes permises : union des classes qui ont l’aptitude, plafond = somme des weaponMasteryCount', () => {
  const f = bottesEtat(sheet([{ id: 'fighter', level: 4 }]));
  assert.equal(f.max, 4);
  assert.equal(f.rows.length, Object.keys(R.WEAPONS).length, 'guerrier : toutes les armes courantes et de guerre (p. 48)');
  assert.ok(f.rows.every((r) => !r.extra && r.key.startsWith('w:') && BOTTES_GROUPES.includes(r.group) && r.mastery));
  const b = bottesEtat(sheet([{ id: 'barbarian', level: 1 }]));
  assert.equal(b.max, 2);
  assert.ok(b.rows.length && b.rows.every((r) => r.group.endsWith('-melee')), 'barbare : armes de corps à corps seulement (p. 29)');
  const multi = bottesEtat(sheet([{ id: 'barbarian', level: 1 }, { id: 'rogue', level: 1 }, { id: 'wizard', level: 3 }]));
  assert.equal(multi.max, 4, '2 (barbare) + 2 (roublard), rien pour le magicien');
  assert.ok(multi.rows.some((r) => r.key === 'w:shortbow'), 'arc court : arme du roublard (armes courantes)');
  assert.ok(multi.rows.some((r) => r.key === 'w:greataxe'), 'grande hache : arme du barbare');
  assert.equal(new Set(multi.rows.map((r) => r.key)).size, multi.rows.length, 'sans doublon');
  const w = bottesEtat(sheet([{ id: 'wizard', level: 5 }]));
  assert.deepEqual([w.max, w.rows.length, w.initial.length], [0, 0, 0], 'pas de bottes : la section le dit');
});

test('choix déjà notés : nom anglais, français ou identifiant ; clé inconnue gardée, cochée et décochable', () => {
  const s = sheet([{ id: 'fighter', level: 4 }], { Dagger: 'Nick', 'épée longue': 'Sap', 'Lame des brumes': 'Vex', Longbow: 'Slow' });
  const e = bottesEtat(s);
  assert.deepEqual(e.initial, ['w:dagger', 'w:longsword', 'x:Lame des brumes', 'w:longbow']);
  const extra = e.rows.filter((r) => r.extra);
  assert.deepEqual(extra.map((r) => [r.key, r.name, r.en, r.fr, r.mastery, r.group]), [['x:Lame des brumes', 'Lame des brumes', 'Lame des brumes', 'Lame des brumes', 'Vex', 'other']]);
  const b = bottesEtat(sheet([{ id: 'barbarian', level: 4 }], { Longbow: 'Slow', Greataxe: 'Cleave' }));
  const lb = b.rows.find((r) => r.key === 'x:Longbow');
  assert.deepEqual([lb.extra, lb.en, lb.fr, lb.mastery], [true, 'Longbow', 'Arc long', 'Slow'], 'arme du SRD hors de la liste du barbare : gardée, avec ses noms');
  assert.ok(!bottesBloquee(e, e.initial, 'x:Lame des brumes'));
  const off = bottesBascule(e, e.initial, 'x:Lame des brumes', false);
  assert.deepEqual(off, ['w:dagger', 'w:longsword', 'w:longbow']);
  assert.deepEqual(bottesBascule(e, off, 'x:Lame des brumes', true), ['w:dagger', 'w:longsword', 'w:longbow', 'x:Lame des brumes'], 'recochée tant qu’il reste de la place');
});

test('plafond : une case de plus n’est pas cochée, les autres sont hors d’atteinte', () => {
  const e = bottesEtat(sheet([{ id: 'fighter', level: 1 }], { Dagger: 'Nick', Longsword: 'Sap' }));
  assert.equal(e.max, 3);
  let ch = bottesBascule(e, e.initial, 'w:greatsword', true);
  assert.deepEqual(ch, ['w:dagger', 'w:longsword', 'w:greatsword']);
  assert.ok(bottesBloquee(e, ch, 'w:club') && !bottesBloquee(e, ch, 'w:dagger'));
  assert.deepEqual(bottesBascule(e, ch, 'w:club', true), ch, 'au plafond');
  assert.deepEqual(bottesBascule(e, ch, 'w:inconnue', true), ch.filter(() => true), 'case qui n’existe pas : ignorée');
  ch = bottesBascule(e, ch, 'w:greatsword', false);
  assert.deepEqual(bottesBascule(e, ch, 'w:club', true), ['w:dagger', 'w:longsword', 'w:club']);
  const over = bottesEtat(sheet([{ id: 'fighter', level: 1 }], { Dagger: 'Nick', Longsword: 'Sap', Club: 'Slow', Maul: 'Topple' }));
  assert.equal(over.initial.length, 4, 'plus que permis (fiche importée) : tout reste coché');
  assert.ok(bottesBloquee(over, over.initial, 'w:spear'));
});

test('changements après un repos long : indiqués selon les classes (SRD 5.2.1), jamais imposés', () => {
  const f = bottesEtat(sheet([{ id: 'fighter', level: 4 }], { Dagger: 'Nick', Longsword: 'Sap', Greatsword: 'Graze', Maul: 'Topple' }));
  assert.equal(bottesRegle(f), 'one', 'guerrier : un choix (p. 48)');
  let ch = bottesBascule(f, bottesBascule(f, f.initial, 'w:maul', false), 'w:warhammer', true);
  assert.deepEqual([bottesChangements(f, ch), bottesTropDeChangements(f, ch)], [1, false]);
  ch = bottesBascule(f, bottesBascule(f, ch, 'w:dagger', false), 'w:rapier', true);
  assert.deepEqual([bottesChangements(f, ch), bottesTropDeChangements(f, ch)], [2, true], 'deux : signalé, pas bloqué');
  assert.equal(bottesRegle(bottesEtat(sheet([{ id: 'rogue', level: 2 }]))), 'all', 'roublard : ses choix (p. 62)');
  assert.equal(bottesRegle(bottesEtat(sheet([{ id: 'paladin', level: 1 }, { id: 'ranger', level: 1 }]))), 'all');
  assert.equal(bottesRegle(bottesEtat(sheet([{ id: 'fighter', level: 1 }, { id: 'rogue', level: 1 }]))), 'mixed');
  assert.equal(bottesRegle(bottesEtat(sheet([{ id: 'cleric', level: 1 }]))), '');
  const add = bottesEtat(sheet([{ id: 'fighter', level: 4 }], { Dagger: 'Nick', Longsword: 'Sap', Greatsword: 'Graze' }));
  assert.equal(bottesChangements(add, bottesBascule(add, add.initial, 'w:maul', true)), 0, 'compléter un choix manquant n’est pas un changement');
});

test('valeur enregistrée : nom anglais → propriété, choix gardés d’abord, clé inconnue intacte', () => {
  const s = sheet([{ id: 'fighter', level: 4 }], { 'Lame des brumes': 'Vex', dague: 'Nick', Longsword: 'Sap' });
  const e = bottesEtat(s);
  let ch = bottesBascule(e, e.initial, 'w:longsword', false);
  ch = bottesBascule(e, ch, 'w:greatsword', true);
  ch = bottesBascule(e, ch, 'w:club', true);
  const out = bottesSuivantes(e, ch, s);
  assert.deepEqual(out, { 'Lame des brumes': 'Vex', Dagger: 'Nick', Club: 'Slow', Greatsword: 'Graze' }, 'clé française réécrite en nom anglais (comme la création), ordre de la fiche puis de la liste');
  assert.deepEqual(Object.keys(bottesSuivantes(e, [], s)), [], 'tout décoché');
  // la fiche calculée par le moteur active la botte des armes choisies
  const d = R.derive({ ...s, masteries: out, weapons: [{ name: 'Gourdin', nameEn: 'Club', srdId: 'club', die: '1d4', ability: 'str' }] });
  assert.equal(d.attacks.find((a) => a.nameEn === 'Club' || a.name === 'Gourdin')?.masteryActive, true);
});
