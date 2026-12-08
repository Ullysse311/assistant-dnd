// Jetons d'API personnels (3.1, lot 7, BK6), côté client et sans navigateur : exemple d'appel, portées envoyées, ordre
// et comptes de la liste, plafond, fin proche, textes à parité (une clé par portée partagée, journal d'administration).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseV1, exempleCurl, porteesChoisies, jetonsTries, comptesJetons, peutCreer, finProche, PORTEES, DUREES } from '../../web/src/views/_jetons-api-logic.js';
import parts from '../../web/src/i18n/parts/api-v1.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const jour = 86400_000;

test('adresse et exemple d’appel', () => {
  assert.equal(baseV1('https://grimoire.example/'), 'https://grimoire.example/api/v1');
  assert.equal(baseV1('http://localhost:3123'), 'http://localhost:3123/api/v1');
  const j = 'gdg_' + 'a'.repeat(43);
  assert.equal(exempleCurl('https://grimoire.example', j), `curl -H "Authorization: Bearer ${j}" https://grimoire.example/api/v1/me`);
});

test('portées envoyées : connues, ordonnées, lecture toujours là', () => {
  assert.deepEqual(porteesChoisies([]), ['read']);
  assert.deepEqual(porteesChoisies(['gm', 'dice', 'dice', 'admin']), ['read', 'dice', 'gm']);
  assert.deepEqual(porteesChoisies(PORTEES), [...PORTEES]);
  assert.ok(DUREES.includes(0), 'une durée sans fin est proposée');
});

test('liste : actifs d’abord, récents d’abord ; comptes ; plafond ; fin proche', () => {
  const items = [
    { id: 'a', createdAt: iso(NOW - 5 * jour), expiresAt: iso(NOW + 60 * jour) },
    { id: 'b', createdAt: iso(NOW - 1 * jour), revokedAt: iso(NOW - 1000) },
    { id: 'c', createdAt: iso(NOW - 2 * jour), expiresAt: null },
    { id: 'd', createdAt: iso(NOW - 9 * jour), expiresAt: iso(NOW - jour) },
    { id: 'e', createdAt: iso(NOW - 3 * jour), expiresAt: iso(NOW + 2 * jour) },
  ];
  assert.deepEqual(jetonsTries(items, NOW).map((j) => j.id), ['c', 'e', 'a', 'b', 'd']);
  assert.deepEqual(comptesJetons(items, NOW), { active: 3, revoked: 1, expired: 1 });
  assert.equal(peutCreer(items, 4, NOW), true);
  assert.equal(peutCreer(items, 3, NOW), false);
  assert.equal(finProche(items[4], NOW), true);
  assert.equal(finProche(items[0], NOW), false);
  assert.equal(finProche(items[2], NOW), false, 'sans fin');
  assert.equal(finProche(items[3], NOW), false, 'déjà expiré');
});

test('textes : une clé par portée partagée, en français et en anglais', () => {
  for (const lang of ['fr', 'en']) {
    for (const p of PORTEES) {
      const k = `apiv1.scope.${p.replace(':', '_')}`;
      assert.ok(parts[lang][k], `${lang} : ${k}`);
      assert.ok(parts[lang][`${k}.h`], `${lang} : ${k}.h`);
    }
    for (const k of ['outils.s.api', 'apiv1.adm.title', 'adm.log.api_token_revoked', 'adm.log.api_tokens_policy']) assert.ok(parts[lang][k], `${lang} : ${k}`);
    assert.match(parts[lang]['adm.log.api_token_revoked'], /\{actor\}.*\{token\}.*\{target\}/);
    assert.match(parts[lang]['adm.log.api_tokens_policy'], /\{onoff\}/);
  }
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
});
