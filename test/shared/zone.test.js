// 2.3 « Dégâts de zone en un geste » (M3) : logique pure (shared/zone.js) et cibles sous un gabarit (shared/board.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damageMods, zoneDamage, pcDue, zoneFromText, SAVE_ABILITIES } from '../../shared/zone.js';
import { gridInfo, cellCenter } from '../../shared/mapdata.js';
import { combatantsInTemplate, tokensInTemplate } from '../../shared/board.js';

test('damageMods : immunité, résistance, vulnérabilité lues dans le bloc (anglais ou français), sorts magiques', () => {
  assert.deepEqual(damageMods({ imm: 'Fire; Poisoned', res: 'Cold', vul: '' }, 'fire'), { imm: true, res: false, vul: false });
  assert.deepEqual(damageMods({ res: 'Bludgeoning, Piercing, and Slashing from nonmagical attacks' }, 'slashing'), { imm: false, res: false, vul: false });
  assert.deepEqual(damageMods({ res: 'acid; Bludgeoning, Piercing, and Slashing from nonmagical attacks' }, 'acid'), { imm: false, res: true, vul: false });
  assert.deepEqual(damageMods({ vul: 'Froid' }, 'cold'), { imm: false, res: false, vul: true });
  assert.equal(damageMods({ res: 'Firearms' }, 'fire').res, false, 'mot entier seulement');
  assert.deepEqual(damageMods(null, 'fire'), { imm: false, res: false, vul: false });
  assert.deepEqual(damageMods({ imm: 'fire' }, 'sonic'), { imm: false, res: false, vul: false });
  assert.deepEqual(SAVE_ABILITIES, ['str', 'dex', 'con', 'int', 'wis', 'cha']);
});

test('zoneDamage : moitié si réussie (arrondi inférieur), puis immunité, résistance, vulnérabilité', () => {
  assert.equal(zoneDamage(27, { ok: false }), 27);
  assert.equal(zoneDamage(27, { ok: true }), 13);
  assert.equal(zoneDamage(27, { ok: true, half: false }), 0);
  assert.equal(zoneDamage(27, { ok: true, res: true }), 6);
  assert.equal(zoneDamage(27, { vul: true }), 54);
  assert.equal(zoneDamage(27, { imm: true, vul: true }), 0);
  assert.equal(zoneDamage(-3), 0);
});

test('pcDue : sans sauvegarde le total ; avec, selon la réponse ; null tant qu’elle manque', () => {
  assert.equal(pcDue({ ab: null, total: 12 }, null), 12);
  assert.equal(pcDue({ ab: 'dex', total: 12, half: true }, null), null);
  assert.equal(pcDue({ ab: 'dex', total: 12, half: true }, 1), 6);
  assert.equal(pcDue({ ab: 'dex', total: 12, half: true }, 0), 12);
  assert.equal(pcDue({ ab: 'wis', total: 12, half: false }, 1), 0);
  assert.equal(pcDue(null, 1), null);
});

test('zoneFromText : souffles 2024 et 2014, rien pour une attaque', () => {
  assert.deepEqual(zoneFromText('Dexterity Saving Throw: DC 18, each creature in a 60-foot-long, 5-foot-wide Line. Failure: 54 (12d8) Acid damage. Success: Half damage.'), { ab: 'dex', dc: 18, expr: '12d8', type: 'acid', half: true });
  assert.deepEqual(zoneFromText('Each creature in that area must make a DC 21 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much damage on a successful one.'), { ab: 'dex', dc: 21, expr: '18d6', type: 'fire', half: true });
  assert.deepEqual(zoneFromText('Constitution Saving Throw: DC 13. Failure: 10 (3d6 + 0) Poison damage.'), { ab: 'con', dc: 13, expr: '3d6+0', type: 'poison', half: false });
  assert.equal(zoneFromText('Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage.')?.ab ?? null, null);
  assert.equal(zoneFromText(''), null);
});

test('cibles sous un gabarit : jetons liés aux combattants, personnages par leur fiche, grandes créatures', () => {
  const g = gridInfo({ kind: 'square', cols: 20, rows: 20, cell: 10 });
  const [cx, cy] = cellCenter(g, 10 * 20 + 10);
  const tokens = [
    { id: 'a', k: 'monster', x: cx, y: cy, size: 'M', combatantId: 'c1' },
    { id: 'b', k: 'pc', x: cx + 10, y: cy, size: 'M', charId: 'tobin' },
    { id: 'c', k: 'monster', x: cx + 80, y: cy, size: 'M', combatantId: 'c3' },
    { id: 'd', k: 'monster', x: cx - 30, y: cy, size: 'H', combatantId: 'c4' },
    { id: 'e', k: 'treasure', x: cx, y: cy + 10, size: 'M' },
  ];
  const order = [{ id: 'c1', kind: 'npc' }, { id: 'p1', kind: 'pc', characterId: 'tobin' }, { id: 'c3', kind: 'npc' }, { id: 'c4', kind: 'npc' }];
  const tpl = { shape: 'sphere', x: cx, y: cy, size: 10 };
  assert.deepEqual(tokensInTemplate(g, tpl, tokens).map((t) => t.id).sort(), ['a', 'b', 'd', 'e']);
  assert.deepEqual(combatantsInTemplate(g, tpl, tokens, order).sort(), ['c1', 'c4', 'p1']);
});
