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
import { reportError } from './core/errors.js';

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
// erreurs inattendues : console, et journal des erreurs du serveur (Réglages → Administration), sans données de jeu
window.addEventListener('error', (e) => { console.error('Erreur', e.error || e.message); reportError(e.error || e.message, { version: BUILD, mock: api.mock.enabled }); });
window.addEventListener('unhandledrejection', (e) => { console.error('Promesse rejetée', e.reason); reportError(e.reason, { version: BUILD, mock: api.mock.enabled }); });

// service worker : coquille et données SRD hors ligne (jamais les réponses /api authentifiées)
const SW_OK = 'serviceWorker' in navigator && !params.has('nosw') && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
const swReg = SW_OK ? navigator.serviceWorker.register(`sw.js?v=${encodeURIComponent(BUILD)}`).catch(() => null) : Promise.resolve(null); // navigation privée ou HTTP : l'appli marche sans

// tests de bout en bout : les deux langues chargées (parité vérifiée dans le navigateur)
if (api.mock.enabled || params.has('e2e')) Promise.all([i18n.loadLang('fr'), i18n.loadLang('en')]).catch(() => {});
const booted = boot({ viewsList, widgetsList });

/* Mise à jour de l'appli. La nouvelle version du service worker attend que l'utilisateur touche « Recharger »
   (sinon, que tous les onglets de l'appli soient fermés). Le message s'affiche :
   - quand la nouvelle version vient d'être téléchargée (updatefound) ;
   - au démarrage, si elle avait été téléchargée lors d'une visite précédente sans que le message soit suivi (reg.waiting).
   Et si le dictionnaire reçu n'est pas celui de ce programme (mise à jour à mi-chemin), la page se recharge d'elle-même,
   une seule fois par version et par onglet, au démarrage (rien n'est encore saisi). */
function activate(w) {
  if (!w || w.state === 'redundant') { location.reload(); return; } // remplacé entre-temps par une version plus récente
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  w.postMessage('skipWaiting');
}
let offered = false;
function offer(w) {
  if (!w || offered || !navigator.serviceWorker.controller) return;
  offered = true;
  toast(t('app.update'), { action: { label: t('app.reload'), run: () => activate(w) }, ms: 15000 });
}
function reloadOnce() {
  try {
    const key = 'gdg.staleReload';
    if (sessionStorage.getItem(key) === BUILD) return false; // déjà tenté pour cette version : pas de boucle
    sessionStorage.setItem(key, BUILD);
    return true;
  } catch (e) { return false; }
}
const ready = booted.catch(() => {});
// suivi de l'installation dès l'enregistrement (elle peut finir avant le premier affichage) ; le message attend l'affichage
const track = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed') ready.then(() => offer(w)); });
swReg.then((reg) => { if (!reg) return; track(reg.installing); reg.addEventListener('updatefound', () => track(reg.installing)); });
Promise.all([swReg, ready]).then(([reg]) => {
  if (i18n.staleDict() && reloadOnce()) { activate(reg?.waiting); return; }
  offer(reg?.waiting);
});

// accroches pour les tests de bout en bout (mode démo, ou ?e2e=1)
if (api.mock.enabled || params.has('e2e')) window.__GDG = { app, api, store, theme, prefs: { setUserPrefs, userPrefs, setCampaignPrefs }, i18n: { t, missing, DICTS, setLang }, i18nx: i18n, build: BUILD };
