// Traductions (4.2) : valeurs anglaises des données du SRD 5.2.1 rendues en français (views/_traductions-logic.js),
// couverture de tout l'équipement, de toutes les tailles d'espèce, et devise française de chaque sous-classe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { equipType, damageText, propsText, knownText, costText, weightText, sizeText, EQ_TYPES } from '../../web/src/views/_traductions-logic.js';
import { distText } from '../../web/src/core/units.js';
import { joinVf, texte } from '../../shared/srd-fr.js';

const DATA = new URL('../../web/data/', import.meta.url);
const json = (f) => JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8'));
const equip = (() => { const e = json('srd-equipement.json'); return Array.isArray(e) ? e : Object.values(e)[0]; })();
const classes = json('srd-classes.json');
// style « français » : seul le terme français ; style « bilingue » : « Anglais (Français) »
const fr = (en, f) => f;
const bi = (en, f) => `${en} (${f})`;
const en = (e) => e;

test('équipement : catégorie, dégâts, propriétés et botte de chaque fiche ont leur français (aucune exception)', () => {
  const manque = [];
  for (const x of equip) {
    if (!equipType(x.cat, fr)) manque.push(`${x.id} : catégorie ${JSON.stringify(x.cat)}`);
    if (x.dmg && !damageText(x.dmg, fr)) manque.push(`${x.id} : dégâts ${x.dmg}`);
    if (x.pr?.length && !propsText(x.pr, { lang: 'fr', termText: fr })) manque.push(`${x.id} : propriétés ${x.pr.join(', ')}`);
    if (x.ma && !knownText(x.ma, fr)) manque.push(`${x.id} : botte ${x.ma}`);
  }
  assert.deepEqual(manque, []);
  assert.ok(equip.length >= 180, `${equip.length} fiches`);
});

test('équipement : valeurs françaises exactes (épée longue, arc long, lance, cotte de mailles, symbole sacré)', () => {
  const x = (id) => equip.find((e) => e.id === id);
  const m = (s) => distText(s, { lang: 'fr', units: 'm' });
  assert.equal(equipType(x('longsword').cat, fr), 'Arme de guerre de corps à corps');
  assert.equal(equipType(x('chain-mail').cat, fr), 'Armure lourde');
  assert.equal(equipType(x('amulet').cat, fr), 'Symbole sacré', 'pluriel des données (« Holy Symbols »)');
  assert.equal(damageText(x('longsword').dmg, fr), '1d8 Tranchant');
  assert.equal(damageText(x('longsword').dmg, bi), '1d8 Slashing (Tranchant)');
  assert.equal(propsText(x('longsword').pr, { lang: 'fr', termText: fr }), 'Polyvalente (1d10)');
  assert.equal(propsText(x('longbow').pr, { lang: 'fr', termText: fr, dist: m }).replace(/\u00a0/g, ' '), 'Munitions (portée 45/180 m ; flèche), Lourde, Deux mains');
  assert.equal(propsText(x('lance').pr, { lang: 'fr', termText: fr }), 'Lourde, Allonge, Deux mains (sauf à dos de monture)');
  assert.equal(knownText(x('longsword').ma, fr), 'Sape');
  assert.equal(costText(15, 'gp', 'fr'), '15 po');
  assert.equal(costText(2, 'sp', 'fr'), '2 pa');
  assert.equal(weightText(0.25, 'fr'), '0,25 lb');
  assert.equal(weightText(0, 'fr'), '');
  // en anglais : rien ne change (sauf la portée, selon les unités du compte)
  assert.equal(equipType(x('longsword').cat, en), 'Martial Melee Weapons');
  assert.equal(propsText(x('longbow').pr, { lang: 'en', termText: en, dist: (s) => distText(s, { lang: 'en', units: 'ft' }) }).replace(/\u00a0/g, ' '), 'Ammunition (Range 150/600 ft; Arrow), Heavy, Two-Handed');
  assert.equal(costText(15, 'gp', 'en'), '15 gp');
  // une valeur inconnue n'est pas inventée
  assert.equal(damageText('1d4 Glitter', fr), null);
  assert.equal(propsText(['Versatile (1d10)', 'Sparkly'], { lang: 'fr', termText: fr }), null);
  assert.ok(EQ_TYPES.every(([e, f]) => e && f));
});

test('espèces : la taille de chaque espèce du SRD a son français', () => {
  for (const sp of classes.species) assert.ok(sizeText(sp.sz, { lang: 'fr', termText: fr }), `${sp.id} : ${sp.sz}`);
  assert.equal(sizeText('Medium or Small', { lang: 'fr', termText: fr }), 'Moyenne ou Petite');
  assert.equal(sizeText('Medium', { lang: 'fr', termText: bi }), 'Medium (Moyenne)');
  assert.equal(sizeText('Medium or Small', { lang: 'en', termText: en }), 'Medium or Small');
  assert.equal(sizeText('Enormous', { lang: 'fr', termText: fr }), null);
});

test('sous-classes : chaque sous-classe a sa devise française (vf.sum), retirée de sa description', () => {
  const vf = json('fr/srd-classes.json');
  const joined = joinVf(classes, vf);
  for (const sc of joined.subclasses) {
    assert.ok(sc.vf, `${sc.id} : textes français`);
    assert.ok(sc.sum && sc.vf.sum, `${sc.id} : devise`);
    assert.ok(!sc.vf.d.startsWith(sc.vf.sum), `${sc.id} : devise en double dans la description`);
    assert.equal(texte('fr', sc, 'sum'), sc.vf.sum);
    assert.equal(texte('en', sc, 'sum'), sc.sum);
  }
  assert.equal(vf.subclasses.champion.sum, 'Visez l’excellence physique au combat');
  assert.match(vf.subclasses.champion.d, /^Un Champion cherche/);
});
