// Contenu maison : passage fiche (format SRD) ↔ formulaire, blocs « Nom. Texte », aptitudes « 3 Nom. Texte », import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, formatBlocks, parseFeatures, formatFeatures, toForm, fromForm, readImport, HB_KINDS } from '../../web/src/views/_maison-logic.js';

test('blocs : « Nom. Texte » séparés par une ligne vide, gras accepté, aller-retour', () => {
  const b = parseBlocks('Claw. Melee Attack Roll: +4. Hit: 6 Slashing.\n\n**Bite.** Hit: 4.\n\nSans point\nsuite');
  assert.deepEqual(b[0], { n: 'Claw', d: 'Melee Attack Roll: +4. Hit: 6 Slashing.' });
  assert.deepEqual(b[1], { n: 'Bite', d: 'Hit: 4.' });
  assert.deepEqual(b[2], { n: 'Sans point', d: 'suite' });
  assert.deepEqual(parseBlocks(formatBlocks([['Claw', 'Hit: 6.'], { n: 'Bite', d: 'Hit: 4.' }])), [{ n: 'Claw', d: 'Hit: 6.' }, { n: 'Bite', d: 'Hit: 4.' }]);
  assert.deepEqual(parseBlocks('  \n\n '), []);
});

test('aptitudes : niveau en tête, borné de 1 à 20', () => {
  const f = parseFeatures('1 Rage of the Mill. You grind.\n\n25 Too High. X.\n\nNo Level. Y.');
  assert.deepEqual(f.map((x) => [x.lv, x.n]), [[1, 'Rage of the Mill'], [20, 'Too High'], [1, 'No Level']]);
  assert.equal(formatFeatures([{ lv: 3, n: 'Grind', d: 'Txt.' }]), '3 Grind. Txt.');
});

test('formulaire ↔ fiche pour chaque genre (le serveur borne ensuite)', () => {
  const m = fromForm('monstre', { ...toForm('monstre', {}), n: 'Mill Wight', cr: '1/4', str: '15', tr: 'Undead Nature. No sleep.' });
  assert.equal(m.cr, '1/4');
  assert.deepEqual(m.ab, [15, 10, 10, 10, 10, 10]);
  assert.deepEqual(m.tr, [{ n: 'Undead Nature', d: 'No sleep.' }]);
  assert.equal(toForm('monstre', { cr: 0.5 }).cr, '1/2');
  const s = fromForm('sort', { ...toForm('sort', {}), n: 'Ember', sch: 'Conjuration', cls: 'Wizard, Sorcerer ,', conc: true });
  assert.deepEqual([s.schfr, s.cls, s.conc, s.lvl], ['Invocation', ['Wizard', 'Sorcerer'], true, 1]);
  const o = fromForm('objet', { n: 'Ring', rar: 'Very Rare', att: true, cat: 'Rings' });
  assert.equal(o.rarfr, 'Très rare');
  const e = fromForm('equipement', { n: 'Flail+', q: '12,5', w: '', cat: 'Weapons, Martial Weapons' });
  assert.deepEqual([e.q, e.w, e.cat], [12.5, undefined, ['Weapons', 'Martial Weapons']]);
  for (const k of HB_KINDS) {
    const v = toForm(k, {});
    const d = fromForm(k, { ...v, n: 'X' });
    assert.equal(d.n, 'X', k);
    assert.deepEqual(toForm(k, d).n, 'X', k);
  }
});

test('import : liste ou { items }, erreurs lisibles', () => {
  assert.equal(readImport('[{"kind":"don","data":{"n":"A"}}]').length, 1);
  assert.equal(readImport('{"format":"grimoire-homebrew","items":[]}').length, 0);
  assert.throws(() => readImport('pas du json'), (e) => e.code === 'json');
  assert.throws(() => readImport('{"x":1}'), (e) => e.code === 'format');
});
