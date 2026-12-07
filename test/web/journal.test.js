// Journal de toutes les versions dans l'aide (2.10), logique du client : adresses d'API (pages, recherche, une
// version), étiquette de rôle retirée du texte (montrée à part), mots trouvés surlignés dans le HTML sans casser les
// balises ni les entités, textes FR/EN (mêmes clés, anglais sans mot français).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/journal.js';
import { journalKey, stripRoleTag, markHtml, helpHash, JOURNAL_ID, JOURNAL_PAGE, tokens } from '../../web/src/views/_aide-logic.js';

test('journal : adresses d’API d’une page, d’une recherche, d’une version ; adresse de l’écran', () => {
  assert.equal(journalKey('fr'), `/api/help/changelog?lang=fr&limit=${JOURNAL_PAGE}`);
  assert.equal(journalKey('en', { before: '2.5.0' }), `/api/help/changelog?lang=en&limit=${JOURNAL_PAGE}&before=2.5.0`);
  assert.equal(journalKey('de', { q: 'carte vivante', limit: 10 }), '/api/help/changelog?lang=fr&limit=10&q=carte+vivante');
  assert.equal(journalKey('en', { q: 'a&b=c' }), `/api/help/changelog?lang=en&limit=${JOURNAL_PAGE}&q=a%26b%3Dc`, 'recherche encodée');
  assert.equal(journalKey('fr', { version: '2.0.0', before: 'x', q: 'y' }), '/api/help/changelog?lang=fr&version=2.0.0', 'une version : ni page ni recherche');
  assert.equal(helpHash('c1', JOURNAL_ID), '#/c/c1/aide/journal');
  assert.equal(helpHash('c1', JOURNAL_ID, '2.4.0'), '#/c/c1/aide/journal/2.4.0');
});

test('journal : l’étiquette de rôle est retirée du texte, pas une parenthèse ordinaire', () => {
  assert.equal(stripRoleTag('**Carte vivante** [MJ] : la carte.'), '**Carte vivante** : la carte.');
  assert.equal(stripRoleTag('**Map** [GM]: the map.'), '**Map**: the map.');
  assert.equal(stripRoleTag('**Invitation par courriel** (A6) [MJ] : le lien.'), '**Invitation par courriel** (A6) : le lien.');
  assert.equal(stripRoleTag('**Lien** [voir plus bas] : rien.'), '**Lien** [voir plus bas] : rien.', 'crochets qui ne nomment pas des rôles');
  assert.equal(stripRoleTag('Texte [MJ] sans gras'), 'Texte [MJ] sans gras');
  assert.equal(stripRoleTag(null), '');
});

test('journal : mots trouvés surlignés dans le texte seulement (balises, attributs et entités intacts), sans accents', () => {
  const toks = tokens('carte');
  assert.equal(markHtml('<p><strong>Carte</strong> : la carte et les cartes, pas l’écarté.</p>', toks),
    '<p><strong><mark>Carte</mark></strong> : la <mark>carte</mark> et les <mark>carte</mark>s, pas l’écarté.</p>', 'début de mot seulement');
  assert.equal(markHtml('<a href="#/c/x/carte" title="carte">voir</a>', toks), '<a href="#/c/x/carte" title="carte">voir</a>', 'jamais dans une balise');
  assert.equal(markHtml('A &amp; B &quot;amp&quot;', tokens('amp quot')), 'A &amp; B &quot;<mark>amp</mark>&quot;', 'jamais dans une entité');
  assert.equal(markHtml('<p>Écran du MJ, écrans</p>', tokens('ecran')), '<p><mark>Écran</mark> du MJ, <mark>écran</mark>s</p>', 'sans tenir compte des accents');
  assert.equal(markHtml('<p>sorts et sortilèges</p>', tokens('sorts sort')), '<p><mark>sorts</mark> et <mark>sort</mark>ilèges</p>', 'occurrences qui se chevauchent fusionnées');
  assert.equal(markHtml('<p>x</p>', []), '<p>x</p>');
  assert.equal(markHtml(undefined, toks), '');
});

test('journal : textes en français et en anglais, mêmes clés, anglais sans mot français', () => {
  const FRENCH = /[éèêàùçôîœ«»]|\b(le|la|les|des|une|ton|ta|tes|et|pour|avec|du|de|en|au|aux)\b/i;
  assert.deepEqual(Object.keys(parts.en).sort(), Object.keys(parts.fr).sort());
  for (const [k, v] of Object.entries(parts.en)) {
    const texts = typeof v === 'string' ? [v] : Object.values(v);
    for (const s of texts) assert.doesNotMatch(s, FRENCH, `${k} : ${s}`);
  }
  for (const k of ['jr.title', 'jr.open', 'jr.filter.me', 'jr.filter.all', 'jr.current', 'jr.otherLang', 'jr.role.player', 'jr.role.gm', 'jr.role.admin', 'jr.kind.dev', 'jr.kind.tests']) {
    assert.ok(parts.fr[k] && parts.en[k], k);
  }
  assert.equal(parts.en['jr.title'], 'Release history');
  assert.equal(parts.fr['jr.filter.me'], 'Ce qui me concerne');
});
