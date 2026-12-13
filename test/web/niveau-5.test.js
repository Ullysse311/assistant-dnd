// 4.0.2 (chantier niveau-5) : logique de l'interface pour la montée au niveau 5 (sans navigateur) : sorts à recopier après la
// montée (seulement ceux qui manquent), préparation du grimoire envoyée avec la montée, précision d'un bonus qui suit le
// niveau ou le bonus de maîtrise, et aller-retour du formulaire d'objet qui garde ce calcul.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncMissing, syncExtract, advanceArgs } from '../../web/src/views/_perso-logic.js';
import { bonusScaleText, bonusScale, itemFormValues, itemArgs } from '../../web/src/views/_g1-logic.js';
import { newSheet, apply, spellEntry, derive } from '../../shared/rules/index.js';
import N5 from '../../web/src/i18n/parts/niveau-5.js';

const { fr, en } = N5;

const SPELLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const LIB = new Map(SPELLS.map((r) => [r.id, r]));
const F = JSON.parse(fs.readFileSync(new URL('../shared/fixtures/niveau-5.json', import.meta.url), 'utf8'));
// traduction minimale (clés de niveau-5.js, variables {n})
const tr = (dict) => (k, v = {}) => String(dict[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');

test('sorts à recopier après la montée : seulement ceux qui manquent (aucune action quand le serveur les a déjà mis)', () => {
  // tieffelin infernal au niveau 5 : Ténèbres manque, les autres sorts du legs sont là
  const s = structuredClone(F.guerriere);
  s.classes[0].level = 5;
  s.classes[0].subclass = '';
  assert.deepEqual(syncMissing(s, SPELLS).map((r) => r.id), ['darkness']);
  // syncExtract rend aussi ceux qui sont déjà sur la fiche (pour retirer ceux qui ne sont plus dus)
  assert.ok(syncExtract(s, SPELLS).length > 1);
  const done = apply(s, 'spellSync', { spells: syncMissing(s, SPELLS) }).sheet;
  assert.deepEqual(syncMissing(done, SPELLS), [], 'rien à recopier : pas de second geste après la montée');
  // paladin : Châtiment divin toujours préparé, à recopier tant qu'il manque
  const p = newSheet({ classes: [{ id: 'paladin', level: 2 }], abilities: { cha: 16 } });
  p.spells = [spellEntry(LIB.get('bless'), { classId: 'paladin', prepared: true })];
  assert.deepEqual(syncMissing(p, SPELLS).map((r) => r.id), ['divine-smite']);
});

test('montée d’un magicien : sorts du grimoire à préparer envoyés avec la montée (une seule révision)', () => {
  const w = newSheet({ classes: [{ id: 'wizard', level: 3 }], abilities: { int: 16, con: 12 } });
  w.spells = [spellEntry(LIB.get('magic-missile'), { classId: 'wizard', book: true, prepared: true }), spellEntry(LIB.get('detect-magic'), { classId: 'wizard', book: true })];
  const st = { classId: 'wizard', method: 'fixed', feat: 'asi', asiMode: 'one', asiA: 'int', cantrips: ['light'], spellbook: ['sleep', 'shield'], prepare: ['detect-magic', 'sleep'] };
  const { args } = advanceArgs(st, { die: 6 });
  // « sleep » est écrit par la même montée : il n'est pas dans prepare (comme l'ancien envoi séparé)
  assert.deepEqual(args.spells.prepare, ['detect-magic']);
  const r = apply(w, 'advance', { ...args, spells: { ...args.spells, add: args.spells.add.map((x) => ({ ...x, spell: LIB.get(x.id) })) } });
  assert.ok(r.sheet.spells.find((x) => x.id === 'detect-magic').prepared);
  // sans rien à préparer : pas de champ prepare
  assert.equal(advanceArgs({ ...st, prepare: [] }, { die: 6 }).args.spells.prepare, undefined);
});

test('bonus qui suit le niveau ou le bonus de maîtrise : précision affichée, FR et EN', () => {
  const T = { fr: tr(fr), en: tr(en) };
  assert.equal(bonusScaleText({ value: 2 }, T.fr), '');
  assert.equal(bonusScaleText({ value: '1d6', perPb: true }, T.fr), '');
  assert.equal(bonusScaleText({ value: 1, perPb: true }, T.fr), fr['n5.bon.perPb']);
  assert.equal(bonusScaleText({ value: 1, perPb: true, effective: 3 }, T.fr), fr['n5.bon.perPbNow'].replace('{n}', '+3'));
  assert.equal(bonusScaleText({ value: 2, perLevel: true, effective: 10 }, T.en), en['n5.bon.perLevelNow'].replace('{n}', '+10'));
  assert.match(bonusScaleText({ value: 1, perPb: true, effective: 3 }, T.en), /Proficiency Bonus/);
  assert.deepEqual([bonusScale({ perLevel: true }), bonusScale({ perPb: true }), bonusScale({})], ['level', 'pb', 'fixed']);
  // les deux langues ont les mêmes clés
  assert.deepEqual(Object.keys(fr).sort(), Object.keys(en).sort());
});

test('formulaire d’objet : un bonus « × bonus de maîtrise » de source « don » garde son calcul à l’enregistrement', () => {
  const s = structuredClone(F.guerriere);
  s.bonuses = s.bonuses.map((b) => (b.id === 'bswing1' ? { ...b, value: 1, perPb: true } : b));
  const item = s.inventory.find((x) => x.id === 'itflame');
  const v = itemFormValues(item, s.bonuses.filter((b) => b.itemId === 'itflame'), 'fr');
  assert.deepEqual(v.bonuses.map((b) => [b.id, b.value, b.scale, b.source]), [['bswing1', 1, 'pb', 'feat']]);
  const { args, errors } = itemArgs(v, { update: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(args.bonuses.map((b) => [b.id, b.value, b.perPb, b.source]), [['bswing1', 1, true, 'feat']]);
  const after = apply(s, 'itemUpdate', { id: 'itflame', ...args }).sheet;
  const b = after.bonuses.find((x) => x.id === 'bswing1');
  assert.deepEqual([b.perPb, b.source, b.itemId], [true, 'feat', 'itflame']);
  assert.equal(derive(after).attacks.find((x) => x.itemId === 'itflame').dmg, '2d6+6', 'niveau 4 : bonus de maîtrise +2');
  // « par niveau » aussi ; des dés restent fixes
  assert.equal(itemArgs({ name: 'X', qty: '1', bonuses: [{ target: 'hpMax', value: '1', scale: 'level' }] }).args.bonuses[0].perLevel, true);
  assert.equal(itemArgs({ name: 'X', qty: '1', bonuses: [{ target: 'damage', value: '1d4', scale: 'pb' }] }).args.bonuses[0].perPb, undefined);
});
