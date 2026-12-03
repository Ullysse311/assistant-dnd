// Chantier J (2.0) : R23, vue de la proposition de commande de Claude (logique pure du client).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestionView } from '../../web/src/views/_commande-ia-logic.js';
import fr from '../../web/src/i18n/parts/claude-j.js';

test('R23 : proposition vérifiée → commande, explication, aperçu local d’abord, sinon celui du serveur', () => {
  const res = { json: { command: ' -7 gobelin ', explanation: ' Retire 7 PV. ', parsed: { c: 'damage', args: { amount: 7 } }, preview: { q: '−7 PV', d: 'PV 24 → 17' } } };
  assert.deepEqual(suggestionView(res, () => ({ text: '→ −7 PV · 24 → 17', warn: false })), { command: '-7 gobelin', explanation: 'Retire 7 PV.', preview: { text: '→ −7 PV · 24 → 17', warn: false } });
  assert.deepEqual(suggestionView(res, () => null).preview, { text: '→ −7 PV · PV 24 → 17', warn: false });
  assert.deepEqual(suggestionView({ json: { command: 'emplacement 9', preview: { error: 'Aucun emplacement de niveau 9.' } } }).preview, { text: 'Aucun emplacement de niveau 9.', warn: true });
});

test('R23 : sans commande (refus, réponse illisible, erreur), rien à appliquer', () => {
  for (const r of [{ json: { command: null, explanation: 'Au MJ de trancher.' } }, { json: null }, null, {}, { json: { command: '   ' } }]) {
    const v = suggestionView(r, () => ({ text: 'ne doit pas être appelé' }));
    assert.equal(v.command, null);
    assert.equal(v.preview, null);
  }
  assert.equal(suggestionView({ json: { command: null, explanation: 'Au MJ de trancher.' } }).explanation, 'Au MJ de trancher.');
});

test('R23 : textes FR et EN, mêmes clés, sans marque', () => {
  assert.deepEqual(Object.keys(fr.fr).sort(), Object.keys(fr.en).sort());
  for (const [k, v] of Object.entries(fr.en)) assert.ok(!/[àâçéèêëîïôûùüœ«»]/i.test(v), `anglais : ${k}`);
  for (const v of [...Object.values(fr.fr), ...Object.values(fr.en)]) assert.ok(!/D&D|Dungeons/.test(v));
  assert.match(fr.fr['cmdia.typed'], /«\u00a0\{text\}\u00a0»/);
  assert.match(fr.fr['cmdia.confirm'], /«\u00a0Appliquer\u00a0»/);
});
