// 2.2.1 (lot « Serveur serein ») : logique pure des alertes d'administration et du journal des erreurs côté client
import { test } from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../web/src/i18n/parts/surveillance.js';
import { notifText, notifTarget, ALERT_ACTIONS } from '../../web/src/views/_soiree-logic.js';
import { errorReport } from '../../web/src/views/_surveillance-logic.js';
import { shouldReport, errorMessage } from '../../web/src/core/errors.js';

const mkT = (lang) => (key, vars = {}) => {
  const v = parts[lang][key];
  if (v == null) return key;
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};

test('alerte d’administration : titre par geste, texte du serveur, mène à Réglages → Administration', () => {
  const n = { kind: 'admin_alert', payload: { check: 'backup', action: 'raised', label: 'Sauvegardes', text: 'Dernière sauvegarde : il y a 72 h' } };
  assert.deepEqual(notifText(n, mkT('fr')), { title: 'Alerte : Sauvegardes', body: 'Dernière sauvegarde : il y a 72 h' });
  assert.equal(notifText({ ...n, payload: { ...n.payload, action: 'resolved', label: 'Backups' } }, mkT('en')).title, 'Resolved: Backups');
  assert.equal(notifText({ ...n, payload: { ...n.payload, action: 'inconnu' } }, mkT('fr')).title, 'Alerte : Sauvegardes', 'geste inconnu : alerte');
  for (const a of ALERT_ACTIONS) for (const lang of ['fr', 'en']) assert.ok(parts[lang][`alert.notif.${a}`], `${lang} alert.notif.${a}`);
  assert.deepEqual(notifTarget(n), { view: 'settings', id: 'admin', global: true });
});

test('journal des erreurs : rapport à copier, sans rien d’autre que le journal', () => {
  const e = { source: 'client', message: "TypeError: x is undefined", place: '#/c/:id/fiche/:id', count: 3, firstAt: '2026-12-06T09:00:00Z', lastAt: '2026-12-06T10:00:00Z', version: '2.2.1 · abc', ua: 'Firefox', stack: 'at f (/dist/app.js:1:2)' };
  const r = errorReport(e);
  assert.match(r, /^Grimoire 2\.2\.1 · abc — browser error/);
  assert.match(r, /Where: #\/c\/:id\/fiche\/:id/);
  assert.match(r, /Count: 3/);
  assert.match(r, /```\nat f/);
  assert.equal(errorReport(null), '');
  assert.match(errorReport({ source: 'server', message: 'boum', count: 1 }, { version: '2.2.1' }), /^Grimoire 2\.2\.1 — server error/);
});

test('erreurs du navigateur : seules les erreurs inattendues sont signalées', () => {
  assert.equal(shouldReport(new TypeError('x is undefined')), true);
  assert.equal(errorMessage(new TypeError('x is undefined')), 'TypeError: x is undefined');
  assert.equal(errorMessage('texte'), 'texte');
  assert.equal(shouldReport(Object.assign(new Error('Interdit'), { name: 'ApiError', status: 403 })), false, 'réponses de l’API : non');
  assert.equal(shouldReport(new Error('ResizeObserver loop limit exceeded')), false);
  assert.equal(shouldReport('Script error.'), false);
  assert.equal(shouldReport(new TypeError('Failed to fetch')), false, 'réseau : non');
  assert.equal(shouldReport(new Error('x'), { mock: true }), false, 'mode démo : non');
  assert.equal(shouldReport(new Error('x'), { online: false }), false, 'hors ligne : non');
  assert.equal(shouldReport(null), false);
});
