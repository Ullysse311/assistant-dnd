// 4.2 (contenu-bilingue) : traduction d'une fiche maison dans le formulaire (views/_maison-logic.js, logique pure).
// Aller-retour fiche → formulaire → fiche sans perte ; listes rangées comme la fiche (un élément vide : pas de
// traduction) ; sections d'un monstre gardées ; changer de langue déplace la traduction ; « Aucune » la retire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTradList, parseTradList, tradToForm, tradFromForm, toForm, fromForm, TRAD_FORM_LIST } from '../../web/src/views/_maison-logic.js';

test('listes traduites : « Nom\\nTexte » séparés par « --- », éléments vides gardés à leur place', () => {
  const list = [{ n: 'Lien de la lanterne', d: 'Vous vous liez.\nDeux lignes.' }, null, { n: 'Garde', d: 'Vous gardez.' }];
  const txt = formatTradList(list);
  assert.equal(txt, 'Lien de la lanterne\nVous vous liez.\nDeux lignes.\n---\n\n---\nGarde\nVous gardez.');
  assert.deepEqual(parseTradList(txt), list);
  assert.deepEqual(parseTradList('**Nom.**\nTexte\n---\n'), [{ n: 'Nom', d: 'Texte' }], 'gras et point retirés, fin vide ignorée');
  assert.deepEqual(parseTradList(''), []);
});

test('aller-retour : sous-classe traduite en français, sort traduit en anglais, sans perte', () => {
  const sub = { n: 'Circle of Lanterns', cls: 'Druid', d: 'Druids.', f: [{ id: 'f1', n: 'Lantern Bond', lv: 3, d: 'Bond.' }, { id: 'f2', n: 'Ward', lv: 6, d: 'Ward.' }],
    vf: { n: 'Cercle des Lanternes', d: 'Druides.', f: [{ n: 'Lien', d: 'Lien.' }, null] } };
  const v = { ...toForm('sousclasse', sub), ...tradToForm('sousclasse', sub) };
  assert.equal(v.tl, 'fr');
  const r = tradFromForm('sousclasse', v, sub);
  assert.deepEqual(r, { key: 'vf', value: { ...sub.vf, f: [sub.vf.f[0]] } }, 'même traduction (un dernier élément vide n’est pas gardé)');
  const data = fromForm('sousclasse', v);
  assert.equal(data.vf, undefined, 'fromForm seul ne connaît pas la traduction : editForm l’ajoute');
  const spell = { n: 'Lance de braise', lvl: 2, d: 'Une lance.', hl: 'Plus.', ven: { n: 'Ember Lance', d: 'A lance.', hl: 'More.' } };
  const sv = tradToForm('sort', spell);
  assert.deepEqual(sv, { tl: 'en', tn: 'Ember Lance', td: 'A lance.', thl: 'More.' });
  assert.deepEqual(tradFromForm('sort', sv, spell), { key: 'ven', value: spell.ven });
});

test('changer de langue, retirer, monstre (sections gardées), genres sans liste', () => {
  const don = { n: 'Veilleur', d: 'Vous veillez.', ven: { d: 'You watch.' } };
  assert.deepEqual(tradFromForm('don', { ...tradToForm('don', don), tl: 'fr' }, don), { key: 'vf', value: { d: 'You watch.' } }, 'déplacée vers vf');
  assert.equal(tradFromForm('don', { ...tradToForm('don', don), tl: '' }, don), null, '« Aucune » : retirée');
  assert.equal(tradFromForm('don', { tl: 'fr', tn: '', td: '' }, {}), null, 'vide : pas de traduction');
  const m = { n: 'Mill Wight', vf: { n: 'Âme du moulin', ac_: [['Griffe', 'Touché.']], al: ['ac_'] } };
  const mv = tradToForm('monstre', m);
  assert.equal(mv.tl2, undefined, 'pas de liste dans le formulaire d’un monstre');
  assert.deepEqual(tradFromForm('monstre', { ...mv, td: 'Un spectre.' }, m).value, { n: 'Âme du moulin', ac_: [['Griffe', 'Touché.']], al: ['ac_'], d: 'Un spectre.' });
  assert.deepEqual(Object.keys(TRAD_FORM_LIST).sort(), ['classe', 'espece', 'historique', 'sousclasse']);
  const sp = { n: 'Mothfolk', tr: [{ n: 'Wings', d: 'Glide.' }], vf: { tr: [{ n: 'Ailes', d: 'Planez.' }] } };
  assert.equal(tradToForm('espece', sp).tl2, 'Ailes\nPlanez.');
});
