// Environnement d'essai (2.7, A5) : bandeau du client (core/essai.js) lu dans la balise posée par le serveur
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.document ||= { documentElement: { lang: 'fr' } };
const { provideDicts, setLang } = await import('../../web/src/core/i18n.js');
const { essaiInfo, bandeauHtml, estEssai, titrePrefixe } = await import('../../web/src/core/essai.js');
import part from '../../web/src/i18n/parts/essai.js';

provideDicts(part);
const doc = (content) => ({ querySelector: (s) => (s === 'meta[name="grimoire-essai"]' && content != null ? { getAttribute: () => content } : null) });

test('essai : balise lue (date ou « 1 »), rien sans balise', () => {
  assert.equal(essaiInfo(doc('2026-12-05T21:30:00.000Z')), '2026-12-05T21:30:00.000Z');
  assert.equal(essaiInfo(doc('1')), '1');
  assert.equal(essaiInfo(doc(null)), null);
  assert.equal(essaiInfo(undefined), null);
  assert.equal(estEssai(), false, 'pas de balise ici : pas d’essai');
  assert.equal(titrePrefixe(), '');
});

test('essai : bandeau dans la langue de l’interface, avec ou sans date, texte échappé', () => {
  setLang('fr');
  const fr = bandeauHtml('2026-12-05T21:30:00.000Z');
  assert.match(fr, /^<strong>Environnement d’essai<\/strong>/);
  assert.match(fr, /Copie des données du 5 décembre 2026/);
  assert.match(fr, /Rien ne part/);
  assert.match(bandeauHtml('1'), /Copie des données du Grimoire\./);
  assert.match(bandeauHtml('<b>'), /Copie des données du Grimoire\./, 'contenu illisible : sans date');
  setLang('en');
  const en = bandeauHtml('2026-12-05T21:30:00.000Z');
  assert.match(en, /Trial environment/);
  assert.match(en, /Copy of the data from 5 December 2026/);
  assert.doesNotMatch(en, /[éèàç]/);
  setLang('fr');
});

test('essai : mêmes clés en français et en anglais', () => {
  assert.deepEqual(Object.keys(part.fr).sort(), Object.keys(part.en).sort());
});
