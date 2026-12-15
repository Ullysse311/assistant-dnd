// 4.3 (table-joueurs-complete) : jet annoncé sur l'écran de table (views/_tv-jets.js) et textes FR/EN du chantier
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.document ||= { documentElement: { lang: 'fr' } };
const { provideDicts, setLang, t, th } = await import('../../web/src/core/i18n.js');
const { esc } = await import('../../web/src/core/util.js');
const { jetsTvHtml } = await import('../../web/src/views/_tv-jets.js');
import part from '../../web/src/i18n/parts/table-joueurs-complete.js';

provideDicts(part);
const ctx = { t, th, esc, icon: (n) => `<i data-ic="${n}"></i>` };
const texte = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const JET = { id: 'r1', check: { type: 'skill', id: 'perception' }, term: { en: 'Perception', fr: 'Perception' }, dc: 15, mode: null, open: true, asked: 5, answered: 4, success: 3, failure: 1 };

test('écran de table : « 3 sur 5 ont réussi », DD connu, une pastille par personnage, aucun nom', () => {
  setLang('fr');
  const h = jetsTvHtml(ctx, JET);
  const s = texte(h);
  assert.match(s, /Jet annoncé/);
  assert.match(s, /Perception DD 15/);
  assert.match(s, /3 sur 5 ont réussi/);
  assert.match(s, /1 échec · Encore 1 à lancer/);
  assert.equal((h.match(/tjtv-pip /g) || []).length, 5);
  assert.deepEqual(['ok', 'ok', 'ok', 'ko', 'wait'], [...h.matchAll(/tjtv-pip tjtv-(\w+)/g)].map((m) => m[1]));
  assert.match(jetsTvHtml(ctx, { ...JET, success: 1, failure: 0, answered: 1 }), /1 sur 5 a réussi/, 'singulier');
  setLang('en');
  assert.match(texte(jetsTvHtml(ctx, JET)), /Called roll Perception DC 15 3 of 5 succeeded 1 failure · 1 still to roll/);
});

test('écran de table : sans DD, on compte qui a lancé ; clos ; tout le monde a lancé ; rien sans jet', () => {
  setLang('fr');
  const sans = texte(jetsTvHtml(ctx, { ...JET, dc: null, success: null, failure: null }));
  assert.match(sans, /4 sur 5 ont lancé/);
  assert.doesNotMatch(sans, /DD|réussi|échec/);
  assert.match(texte(jetsTvHtml(ctx, { ...JET, open: false })), /Jet clos/);
  assert.match(texte(jetsTvHtml(ctx, { ...JET, answered: 5, success: 4, failure: 1 })), /Tout le monde a lancé/);
  assert.match(texte(jetsTvHtml(ctx, { ...JET, mode: 'adv' })), /avec avantage/);
  assert.equal(jetsTvHtml(ctx, null), '');
  assert.equal(jetsTvHtml(ctx, { id: 'x' }), '');
  // des nombres incohérents restent bornés (jamais plus de réussites que de jets lancés)
  const fou = jetsTvHtml(ctx, { ...JET, asked: 2, answered: 9, success: 7, failure: 3 });
  assert.match(texte(fou), /2 sur 2 ont réussi/);
  assert.equal((fou.match(/tjtv-pip /g) || []).length, 2);
});

test('écran de table : tout est échappé (nom du jet, identifiant)', () => {
  setLang('fr');
  const h = jetsTvHtml(ctx, { ...JET, id: '"><x', term: { en: '<img src=x>', fr: '<img src=x>' } });
  assert.doesNotMatch(h, /<img|"><x/);
  assert.match(h, /&lt;img src=x&gt;/);
});

test('textes : mêmes clés en français et en anglais, aucune valeur vide, pas de français dans l’anglais', () => {
  assert.deepEqual(Object.keys(part.fr).sort(), Object.keys(part.en).sort());
  const valeurs = (v) => (typeof v === 'object' ? Object.values(v) : [v]);
  for (const [k, v] of Object.entries(part.fr)) for (const x of valeurs(v)) assert.ok(String(x).trim(), `fr ${k}`);
  for (const [k, v] of Object.entries(part.en)) {
    for (const x of valeurs(v)) {
      assert.ok(String(x).trim(), `en ${k}`);
      assert.doesNotMatch(String(x), /[éèêàùçôîœ«»]|\b(le|la|les|des|une|pour|avec|joueurs|campagne|jet|réglages)\b/i, `en ${k} : ${x}`);
    }
  }
  for (const k of Object.keys(part.fr)) assert.match(k, /^tjc\./, k);
});
