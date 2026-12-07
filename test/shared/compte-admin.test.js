// Suivi de l'IA et de son coût, compte et données personnelles, tableau de bord de l'administrateur (2.8, lot 7,
// A9 + A10 + A12) — logique pure partagée
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRICES, defaultPrice, priceFor, tokensOf, costUsd, costOfRows, centsOf, usdText, centsText, parseUsd, tokensText,
  monthOf, lastMonths, capReached, costCapOf, CAP_LIMITS, MODEL_RE, SHARED_SOURCES,
} from '../../shared/aicost.js';
import {
  FORMER_NAME, FORMER_PREFIX, DATA_CATEGORIES, confirmMatches, activityBucket, activityCounts, monthlySeries, campaignAsleep,
} from '../../shared/compte.js';

test('prix : défaut connu, famille d’un modèle inconnu (plutôt haut), prix de l’administrateur d’abord', () => {
  assert.deepEqual(defaultPrice('claude-sonnet-5-5'), { input: 2, output: 10, known: true });
  assert.deepEqual(defaultPrice('claude-haiku-5-5'), { input: 0.1, output: 0.5, known: true });
  assert.equal(defaultPrice('claude-opus-9').known, false);
  assert.equal(defaultPrice('claude-opus-9').input, 5);
  assert.equal(defaultPrice('claude-sonnet-7').output, 15);
  assert.equal(defaultPrice('modele-inconnu').output, 25, 'repli prudent');
  assert.deepEqual(priceFor('claude-sonnet-5-5', { 'claude-sonnet-5-5': { input: 1, output: 4 } }), { input: 1, output: 4, custom: true });
  assert.deepEqual(priceFor('claude-sonnet-5-5', { autre: { input: 1, output: 4 } }), { input: 2, output: 10, custom: false });
  assert.equal(priceFor('constructor', {}).custom, false, 'aucune propriété héritée prise pour un prix');
  for (const m of Object.keys(DEFAULT_PRICES)) assert.ok(MODEL_RE.test(m), m);
  assert.ok(!MODEL_RE.test('a'), 'trop court'); assert.ok(!MODEL_RE.test('claude sonnet'), 'espace refusé');
  assert.deepEqual(SHARED_SOURCES, ['campaign', 'server']);
});

test('jetons et coût estimé : usage de l’API lu, cache compté, sommes par modèle', () => {
  assert.deepEqual(tokensOf({ input_tokens: 1200, output_tokens: 300, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 }), { input: 1200, output: 300, cacheWrite: 100, cacheRead: 1000 });
  assert.deepEqual(tokensOf(null), { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
  assert.deepEqual(tokensOf({ input_tokens: -5, output_tokens: 'x' }), { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
  // 1 M en entrée à 2 $ + 100 k en sortie à 10 $ = 3 $
  assert.equal(costUsd({ input: 1e6, output: 1e5 }, { input: 2, output: 10 }), 3);
  // écriture du cache × 1,25, lecture × 0,1 du prix d'entrée
  assert.equal(Math.round(costUsd({ cacheWrite: 1e6, cacheRead: 1e6 }, { input: 4, output: 20 }) * 100) / 100, 5.4);
  const rows = [{ model: 'claude-sonnet-5-5', input: 1e6, output: 0 }, { model: 'claude-haiku-5-5', input: 0, output: 1e6 }];
  assert.equal(costOfRows(rows), 2.5);
  assert.equal(costOfRows(rows, { 'claude-haiku-5-5': { input: 0, output: 1 } }), 3);
  assert.equal(centsOf(2.499), 250);
});

test('montants et jetons lisibles dans les deux langues ; saisie d’un plafond en dollars', () => {
  assert.equal(usdText(0.42), '0,42 $');
  assert.equal(usdText(0.42, 'en'), '$0.42');
  assert.equal(usdText(0.001), '< 0,01 $');
  assert.equal(usdText(0.001, 'en'), '< $0.01');
  assert.equal(usdText(0, 'en'), '$0.00');
  assert.equal(centsText(500, 'en'), '$5.00');
  assert.match(usdText(1234.5), /^1\s?234,50 \$$/u);
  assert.equal(parseUsd(''), null);
  assert.equal(parseUsd(null), null);
  assert.equal(parseUsd('5'), 500);
  assert.equal(parseUsd('5,5'), 550);
  assert.equal(parseUsd(' $12.25 '), 1225);
  assert.ok(Number.isNaN(parseUsd('cinq')));
  assert.ok(Number.isNaN(parseUsd('-3')));
  assert.ok(Number.isNaN(parseUsd('1.234')), 'au plus deux décimales');
  assert.ok(Number.isNaN(parseUsd(String(CAP_LIMITS.costCents))), 'au-delà de la borne');
  assert.equal(tokensText(950), '950');
  assert.equal(tokensText(12345), '12,3 k');
  assert.equal(tokensText(12345, 'en'), '12.3k');
  assert.equal(tokensText(2_400_000, 'en'), '2.4M');
});

test('mois et plafonds : le premier atteint (MJ en requêtes, administrateur puis MJ en coût)', () => {
  assert.equal(monthOf('2026-12-07'), '2026-12');
  assert.deepEqual(lastMonths('2026-02', 4), ['2026-02', '2026-01', '2025-12', '2025-11']);
  assert.deepEqual(lastMonths('n’importe', 3), []);
  assert.equal(capReached({ calls: 10, cents: 100 }, {}), null);
  assert.deepEqual(capReached({ calls: 40, cents: 0 }, { gmCalls: 40 }), { kind: 'calls', by: 'gm', used: 40, max: 40 });
  assert.equal(capReached({ calls: 39, cents: 0 }, { gmCalls: 40 }), null);
  assert.deepEqual(capReached({ calls: 1, cents: 502 }, { adminCents: 500, gmCents: 300 }), { kind: 'cost', by: 'admin', used: 502, max: 500 });
  assert.deepEqual(capReached({ calls: 1, cents: 300 }, { adminCents: 500, gmCents: 300 }), { kind: 'cost', by: 'gm', used: 300, max: 300 });
  assert.deepEqual(capReached({ calls: 0, cents: 0 }, { adminCents: 0 }), { kind: 'cost', by: 'admin', used: 0, max: 0 }, 'plafond 0 : fermé');
  assert.equal(costCapOf({ adminCents: 500, gmCents: 300 }), 300);
  assert.equal(costCapOf({ adminCents: null, gmCents: null }), null);
});

test('compte : nom d’un ancien membre dans les deux langues, catégories de « Tes données », confirmation', () => {
  assert.deepEqual(FORMER_NAME, { fr: 'Ancien membre', en: 'Former member' });
  assert.equal(FORMER_PREFIX, 'ancien-');
  const ids = DATA_CATEGORIES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'identifiants uniques');
  for (const c of DATA_CATEGORIES) assert.ok(['erased', 'kept', 'mixed'].includes(c.fate), c.id);
  assert.equal(DATA_CATEGORIES.find((c) => c.id === 'characters').fate, 'erased');
  assert.equal(DATA_CATEGORIES.find((c) => c.id === 'comments').fate, 'kept');
  assert.ok(confirmMatches(' Remy ', 'remy'));
  assert.ok(!confirmMatches('', ''));
  assert.ok(!confirmMatches('rem', 'remy'));
});

test('tableau de bord : activité des comptes, séries mensuelles, campagnes en sommeil', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const ago = (d) => new Date(now - d * 86400000).toISOString();
  assert.equal(activityBucket(ago(3), now), 'active');
  assert.equal(activityBucket(ago(30), now), 'active');
  assert.equal(activityBucket(ago(45), now), 'quiet');
  assert.equal(activityBucket(ago(91), now), 'dormant');
  assert.equal(activityBucket(null, now), 'never');
  assert.equal(activityBucket('pas une date', now), 'never');
  assert.deepEqual(activityCounts([ago(1), ago(2), ago(60), ago(200), null], now), { active: 2, quiet: 1, dormant: 1, never: 1 });
  assert.deepEqual(monthlySeries(['2026-12', '2026-11', '2026-10'], { '2026-11': 4, '2026-12': 2 }), [
    { month: '2026-10', n: 0, pct: 0 }, { month: '2026-11', n: 4, pct: 100 }, { month: '2026-12', n: 2, pct: 50 }]);
  assert.ok(monthlySeries(['2026-12'], {}).every((x) => x.pct === 0));
  assert.equal(campaignAsleep('2026-11-20', null, now), false);
  assert.equal(campaignAsleep('2026-01-01', ago(10), now), false, 'activité récente');
  assert.equal(campaignAsleep('2026-01-01', ago(120), now), true);
  assert.equal(campaignAsleep(null, null, now), true);
});
