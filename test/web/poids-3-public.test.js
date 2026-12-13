// 4.0 (poids-3) : écran public à la demande ouvert d'un lien (invitation, courriel…) : ses textes sont annoncés avant le
// choix de la langue (annoncerTextes, core/i18n.js) et arrivent avec ceux du socle, dans la langue choisie seulement.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const MANIFESTE = { v: 1, textes: {
  fr: { socle: 'chunks/i18n-fr-socle-S.json', invite: 'chunks/i18n-fr-invite-I.json' },
  en: { socle: 'chunks/i18n-en-socle-S.json', invite: 'chunks/i18n-en-invite-I.json' },
} };
globalThis.document = { getElementById: (id) => (id === 'gdg-paquets' ? { textContent: JSON.stringify(MANIFESTE) } : null) };
const calls = [];
const TEXTES = {
  'dist/chunks/i18n-fr-socle-S.json': { 'app.name': 'Grimoire de la Guilde' },
  'dist/chunks/i18n-en-socle-S.json': { 'app.name': 'Guild Grimoire' },
  'dist/chunks/i18n-fr-invite-I.json': { 'invite.title': 'Invitation' },
  'dist/chunks/i18n-en-invite-I.json': { 'invite.title': 'Invitation (EN)' },
};
globalThis.fetch = async (url) => {
  calls.push(String(url));
  const body = TEXTES[String(url)];
  if (!body) return { ok: false, status: 404, json: async () => ({}), clone() { return this; } };
  return { ok: true, status: 200, json: async () => body, clone() { return this; } };
};
const { annoncerTextes, loadLang, DICTS } = await import('../../web/src/core/i18n.js');

test('annoncerTextes : aucune requête tout de suite ; loadLang charge la zone avec le socle, dans cette langue seulement', async () => {
  annoncerTextes('invite');
  assert.deepEqual(calls, [], 'rien avant le choix de la langue');
  await loadLang('en');
  assert.deepEqual(calls.sort(), ['dist/chunks/i18n-en-invite-I.json', 'dist/chunks/i18n-en-socle-S.json']);
  assert.equal(DICTS.en['invite.title'], 'Invitation (EN)');
  assert.equal(DICTS.fr['invite.title'], undefined, 'pas de requête dans l’autre langue');
});
