// Sondage éclair (2.8, J8) et invitation par QR code (A11) : logique pure de l'interface (_sondage-logic.js) et textes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/sondage.js';
import { pollSummary, presetOptions, POLL_ICONS } from '../../web/src/views/_sondage-logic.js';

const mkT = (lang) => (key, vars = {}) => {
  let v = parts[lang][key];
  if (v == null) return key;
  if (typeof v === 'object') v = Number(vars.n) === 1 ? v.one : v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};
const tFr = mkT('fr'), tEn = mkT('en');
const poll = (counts, winners) => ({ options: counts.map((c, i) => ({ n: i + 1, label: ['Le pont', 'La forêt', 'Le gué'][i], count: c })), total: counts.reduce((a, b) => a + b, 0), winners });

test('résultat en une phrase : gagnant, égalité, aucun vote', () => {
  assert.equal(pollSummary(poll([3, 1], [1]), tFr), '« Le pont » l’emporte');
  assert.equal(pollSummary(poll([2, 2, 0], [1, 2]), tFr), 'Égalité : Le pont, La forêt');
  assert.equal(pollSummary(poll([0, 0], []), tFr), 'Aucun vote');
  assert.equal(pollSummary(null, tEn), 'No votes');
  assert.equal(pollSummary(poll([1, 3], [2]), tEn), '“La forêt” wins');
});

test('réponses toutes faites dans la langue de l’interface', () => {
  assert.deepEqual(presetOptions('yesno', tFr), ['Oui', 'Non']);
  assert.deepEqual(presetOptions('yesno', tEn), ['Yes', 'No']);
  assert.deepEqual(presetOptions('?', tFr), ['', '']);
});

test('icônes : tracés SVG simples', () => {
  for (const d of Object.values(POLL_ICONS)) assert.match(d, /^M[\d .MmHhVvLlZz-]+$/);
});

test('textes : mêmes clés, anglais sans mot français ni guillemets français', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  const FR = /[àâçéèêëîïôûùœ«»]|\b(le|la|les|des|une|sondage|réponse|vote secret|écran)\b/i;
  for (const [k, v] of Object.entries(parts.en)) {
    const s = typeof v === 'object' ? `${v.one} ${v.other}` : v;
    assert.ok(!FR.test(s), `${k} : ${s}`);
  }
});
