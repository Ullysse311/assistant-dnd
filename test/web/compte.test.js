// Compte et administration (2.8, A9 + A10 + A12), côté client et sans navigateur : textes à parité (clés, pluriels,
// variables), une ligne de « Tes données » par catégorie dans les deux langues, chiffres et durées de conservation,
// mois lisibles, et toute clé citée par l'interface présente dans les dictionnaires.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// setLang écrit la langue sur <html> : un document minimal suffit
globalThis.document ??= { documentElement: { lang: '' } };
const { provideDicts, setLang } = await import('../../web/src/core/i18n.js');
const { monthLabel, countText, keepText } = await import('../../web/src/views/_compte-logic.js');
const { centsField, quotaCostValue, campaignFactsLine, asleepPill, campaignAiLine } = await import('../../web/src/views/_compte-campagnes.js');
import { DATA_CATEGORIES } from '../../shared/compte.js';
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import parts from '../../web/src/i18n/parts/compte.js';

const ALL = { fr: { ...fr }, en: { ...en } };
for (const f of fs.readdirSync(new URL('../../web/src/i18n/parts/', import.meta.url)).filter((x) => x.endsWith('.js') && x !== 'index.js')) {
  const p = (await import(`../../web/src/i18n/parts/${f}`)).default;
  Object.assign(ALL.fr, p.fr);
  Object.assign(ALL.en, p.en);
}
provideDicts(ALL);
const vars = (v) => [...new Set(JSON.stringify(v).match(/\{[a-zA-Z]+\}/g) || [])].sort();

test('textes du compte : mêmes clés, mêmes pluriels, mêmes variables en français et en anglais', () => {
  assert.deepEqual(Object.keys(parts.en).sort(), Object.keys(parts.fr).sort());
  for (const k of Object.keys(parts.fr)) {
    const a = parts.fr[k], b = parts.en[k];
    assert.equal(typeof a, typeof b, k);
    if (typeof a === 'object') assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), k);
    assert.deepEqual(vars(b), vars(a), k);
    assert.ok(String(JSON.stringify(b)).trim().length > 2, k);
  }
});

test('Tes données : chaque catégorie a son nom, qui la voit, sa durée et son sort, dans les deux langues', () => {
  for (const c of DATA_CATEGORIES) {
    for (const lg of ['fr', 'en']) {
      for (const k of [`cpt.cat.${c.id}`, `cpt.cat.${c.id}.who`, `cpt.cat.${c.id}.keep`, `cpt.fate.${c.fate}`]) assert.ok(parts[lg][k], `${lg} ${k}`);
    }
  }
  for (const k of ['adm.log.ai_price', 'adm.log.ai_price_reset', 'adm.log.user_deleted', 'adm.log.user_deleted_self']) {
    assert.ok(parts.fr[k] && parts.en[k], k);
  }
});

test('toute clé citée par l’interface existe (français et anglais)', () => {
  const src = ['_compte.js', '_compte-logic.js', '_compte-campagnes.js'].map((f) => fs.readFileSync(new URL(`../../web/src/views/${f}`, import.meta.url), 'utf8')).join('\n');
  const keys = new Set([...src.matchAll(/\bth?\('([a-zA-Z0-9_.]+)'\s*[,)]/g)].map((m) => m[1]));
  // clés composées : préfixe + valeur connue
  for (const p of ['none', 'campaign', 'server']) keys.add(`cpt.ai.paid.${p}`);
  for (const p of ['day', 'month']) keys.add(`cpt.ai.cap.quota.${p}`);
  assert.ok(keys.size > 100, `${keys.size} clés`);
  for (const k of keys) {
    assert.ok(k in ALL.fr, `fr ${k}`);
    assert.ok(k in ALL.en, `en ${k}`);
  }
});

const DATA = {
  account: { username: 'lea', email: null, createdAt: '2025-03-01T10:00:00Z' },
  counts: {
    totp: true, passkeys: 2, sessions: 1, connectorApps: 0, notifications: 12, campaigns: 2, characters: 1,
    entries: { private: 3, shared: 1 }, comments: 4, rolls: { private: 0, shared: 7 }, files: { private: 1, shared: 2, bytes: 2048 },
    aiCalls: { own: 5, shared: 1 }, ownKey: true, journal: 2,
  },
  retention: { sessionDays: 30, aiMonths: 13, backups: 5 },
};

test('chiffres et durées de « Tes données » (français, anglais)', () => {
  setLang('fr');
  assert.equal(countText('account', DATA), '@lea · aucune adresse de courriel');
  assert.equal(countText('security', DATA), 'appli d’authentification · 2 clés d’accès');
  assert.equal(countText('devices', DATA), '1 appareil');
  assert.equal(countText('rolls', DATA), '0 privé, 7 montrés');
  assert.equal(countText('notes', DATA), '3 privées, 1 partagée');
  assert.match(countText('files', DATA), /^1 privé, 2 partagés · 2\s?Ko$/);
  assert.equal(countText('security', { counts: {} }), 'sans double authentification');
  assert.equal(countText('inconnue', DATA), '');
  assert.equal(keepText('devices', DATA), '30 jours après la connexion de chaque appareil');
  assert.equal(keepText('ai', DATA), '13 mois');
  assert.equal(keepText('devices', {}), '60 jours après la connexion de chaque appareil', 'valeur par défaut');
  setLang('en');
  assert.equal(countText('account', DATA), '@lea · no email address');
  assert.equal(countText('notes', DATA), '3 private, 1 shared');
  assert.equal(countText('security', DATA), 'authenticator app · 2 passkeys');
  assert.equal(keepText('devices', DATA), '30 days after each device signs in');
  assert.equal(keepText('ai', { retention: { aiMonths: 1 } }), '1 month');
  for (const c of DATA_CATEGORIES) {
    const s = `${countText(c.id, DATA)} ${keepText(c.id, DATA)}`;
    assert.doesNotMatch(s, /[àâçéèêëîïôûùœ]|\b(le|la|les|des|une|pour|avec|jours?)\b/i, `${c.id} : ${s}`);
  }
});

test('mois lisibles (UTC, sans décalage de fuseau)', () => {
  setLang('fr');
  assert.equal(monthLabel('2026-01', 'long'), 'janvier 2026');
  assert.equal(monthLabel('2026-12', 'narrow'), 'D');
  assert.match(monthLabel('2026-02'), /^févr\.? 2026$/);
  setLang('en');
  assert.equal(monthLabel('2026-01', 'long'), 'January 2026');
  assert.equal(monthLabel('2026-03'), 'Mar 2026');
  assert.equal(monthLabel(''), '');
  assert.equal(monthLabel('n/a'), 'n/a');
  setLang('fr');
});

test('Campagnes du serveur : dernière soirée, en sommeil, IA du mois, plafond de coût saisi', () => {
  setLang('fr');
  assert.equal(centsField(250), '2,50');
  assert.equal(centsField(null), '');
  assert.equal(quotaCostValue('2,5'), 250);
  assert.equal(quotaCostValue(''), null);
  assert.ok(Number.isNaN(quotaCostValue('beaucoup')));
  assert.match(campaignFactsLine({ lastSessionDay: '2026-11-20', lastActivityAt: '2026-12-01T10:00:00Z' }), /^Dernière session : 20 nov\. 2026 · /);
  assert.equal(campaignFactsLine({}), ALL.fr['cpt.camp.noSession']);
  assert.match(asleepPill({ asleep: true }), /pill warn/);
  assert.equal(asleepPill({ asleep: true, archivedAt: '2026-01-01' }), '', 'archivée : pas « en sommeil »');
  assert.equal(campaignAiLine({ id: 'c1' }), '');
  assert.match(campaignAiLine({ id: 'c1', ai: { calls: 3, usd: 0.5, costCap: 500 } }), /3 requêtes/);
  setLang('en');
  assert.equal(centsField(250), '2.50');
  assert.equal(campaignFactsLine({}), ALL.en['cpt.camp.noSession']);
  assert.match(campaignAiLine({ id: 'c1', ai: { calls: 1, usd: 0.5, costCap: 500 } }), /1 request\b/);
  setLang('fr');
});
