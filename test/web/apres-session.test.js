// 4.0 (table-joueurs-2) : logique pure côté client : le MJ nommé sans compte figure au journal de la session (modèle
// de résumé sans IA, deux langues) ; textes « Après la session » et du mode joueurs à parité FR/EN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import soiree from '../../web/src/i18n/parts/soiree.js';
import tj from '../../web/src/i18n/parts/table-joueurs.js';
import tj2 from '../../web/src/i18n/parts/table-joueurs-2.js';
import { recapTemplate } from '../../web/src/views/_soiree-logic.js';

const mkT = (lang) => (key, vars = {}) => {
  const v = soiree[lang][key] ?? tj[lang][key] ?? tj2[lang][key];
  if (v == null) return key;
  return String(typeof v === 'object' ? v.other : v).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};

test('journal de session : « MJ : X (hors Grimoire) » quand la campagne nomme un MJ sans compte', () => {
  const session = { title: 'Session 4', data: { date: '2026-12-10', present: ['u1'] } };
  const fr = recapTemplate({ session, feed: [], t: mkT('fr'), names: { u1: 'Lyra' }, mjHors: '  Max ' });
  assert.match(fr, /Présents : Lyra\n\nMJ : Max \(hors Grimoire\)/);
  const en = recapTemplate({ session, feed: [], t: mkT('en'), mjHors: 'Max' });
  assert.match(en, /^GM: Max \(outside the Grimoire\)$/m);
  assert.doesNotMatch(recapTemplate({ session, feed: [], t: mkT('fr') }), /hors Grimoire/, 'mode normal : rien');
});

test('textes : mêmes clés FR et EN, aucun mot français en anglais', () => {
  assert.deepEqual(Object.keys(tj2.fr).sort(), Object.keys(tj2.en).sort());
  for (const [k, v] of Object.entries(tj2.en)) assert.doesNotMatch(String(v), /[àâçéèêëîïôûùœ]|\b(le|la|les|des|une|pour|avec)\b/i, k);
  // glossaire : « session », jamais « séance » ni « soirée »
  for (const [k, v] of Object.entries(tj2.fr)) assert.doesNotMatch(String(v), /séance|soirée/i, k);
});
