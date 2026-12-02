/* Point d'entrée du client (assemblé par scripts/build.mjs → dist/app.js). */
import viewsList from './views/index.js';
import widgetsList from './widgets/index.js';
import { boot, app, views } from './core/app.js';
import { installActions } from './core/actions.js';
import { setViewsGetter } from './core/shell.js';
import { api } from './core/api.js';
import { store } from './core/store.js';
import { flushPrefs, setUserPrefs, userPrefs, setCampaignPrefs } from './core/prefs.js';
import { toast } from './core/dom.js';
import * as i18n from './core/i18n.js';
import { t, missing, DICTS, setLang } from './core/i18n.js';
import * as theme from './core/theme.js';

/* global __BUILD__ */
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
const params = new URLSearchParams(location.search);

// mode démo / tests : faux serveur en mémoire (?mock=1, ?mock=reset, &latency=…)
// jamais en production : seulement sur la machine du développeur (ou les tests)
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if (params.has('mock') && LOCAL) api.mock.enable({ reset: params.get('mock') === 'reset', latency: params.has('latency') ? Number(params.get('latency')) : undefined });

setViewsGetter(() => Array.from(views.values()));
installActions();
window.addEventListener('pagehide', flushPrefs);
window.addEventListener('error', (e) => console.error('Erreur', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => console.error('Promesse rejetée', e.reason));

// service worker : coquille et données SRD hors ligne (jamais les réponses /api authentifiées)
if ('serviceWorker' in navigator && !params.has('nosw') && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register(`sw.js?v=${encodeURIComponent(BUILD)}`).then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) {
          toast(t('app.update'), { action: { label: t('app.reload'), run: () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('skipWaiting'); } }, ms: 15000 });
        }
      });
    });
  }).catch(() => { /* navigation privée ou HTTP : l'appli marche sans */ });
}

// tests de bout en bout : les deux langues chargées (parité vérifiée dans le navigateur)
if (api.mock.enabled || params.has('e2e')) Promise.all([i18n.loadLang('fr'), i18n.loadLang('en')]).catch(() => {});
boot({ viewsList, widgetsList });

// accroches pour les tests de bout en bout (mode démo, ou ?e2e=1)
if (api.mock.enabled || params.has('e2e')) window.__GDG = { app, api, store, theme, prefs: { setUserPrefs, userPrefs, setCampaignPrefs }, i18n: { t, missing, DICTS, setLang }, i18nx: i18n, build: BUILD };
