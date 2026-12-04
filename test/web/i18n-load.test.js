// Chargement des dictionnaires (2.0.1) : /lang/<langue>.json, repli sur /dist/i18n-<langue>.json, marque de version retirée.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const calls = [];
globalThis.fetch = async (url) => {
  calls.push(String(url));
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, clone() { return this; } });
  if (url.startsWith('/lang/en.json')) return ok({ __build: 'abc', 'app.name': 'Guild Grimoire' });
  if (url.startsWith('/lang/fr.json')) return { ok: false, status: 404, json: async () => ({}), clone() { return this; } };
  if (url.startsWith('/dist/i18n-fr.json')) return ok({ __build: 'abc', 'app.name': 'Grimoire de la Guilde' });
  throw new TypeError('réseau');
};
const { loadLang, DICTS, staleDict } = await import('../../web/src/core/i18n.js');

test('dictionnaire chargé par /lang, sans la marque de version dans les textes', async () => {
  await loadLang('en');
  assert.ok(calls[0].startsWith('/lang/en.json?v='), calls[0]);
  assert.equal(DICTS.en['app.name'], 'Guild Grimoire');
  assert.ok(!('__build' in DICTS.en));
});

test('repli sur /dist/i18n-<langue>.json si /lang ne répond pas (simple serveur de fichiers, hors ligne)', async () => {
  await loadLang('fr');
  assert.deepEqual(calls.slice(-2).map((u) => u.split('?')[0]), ['/lang/fr.json', '/dist/i18n-fr.json']);
  assert.equal(DICTS.fr['app.name'], 'Grimoire de la Guilde');
});

test('hors navigateur (version « dev ») : jamais de rechargement pour un dictionnaire décalé', () => {
  assert.equal(staleDict(), false);
});
