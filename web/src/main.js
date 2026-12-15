/* Point d'entrée du client (assemblé par scripts/build.mjs → dist/app.js). 3.0 (UX13) : le socle ne porte que la coquille
   et les écrans publics ; les écrans de campagne arrivent avec le noyau (src/noyau.js), chargé par core/app.js. */
import viewsList from './views/index.js';
import { boot, app, views } from './core/app.js';
import { installActions } from './core/actions.js';
import { setViewsGetter } from './core/shell.js';
import { api } from './core/api.js';
import { store } from './core/store.js';
import { flushPrefs, setUserPrefs, userPrefs, setCampaignPrefs, getMe } from './core/prefs.js';
import { toast } from './core/dom.js';
import * as i18n from './core/i18n.js';
import { t, missing, DICTS, setLang } from './core/i18n.js';
import * as theme from './core/theme.js';
import { reportError } from './core/errors.js';
import { installEssai } from './core/essai.js';
import { installPrelecture } from './core/prelecture.js';
import { installFlou } from './core/flou.js';
import { installerMesures, mesurer } from './core/mesures.js'; // 3.2 (lot 8, AD9) : mesures d'usage anonymes
import { route as routeActuelle, onRoute } from './core/router.js';
// page « module désactivé » (hooks.moduleOff, action mod-on) : posée par le noyau (4.0, poids-3 : un écran de campagne ne
// se dessine qu'une fois le noyau là)
// 2.13 (BK1) : présence (écran de l'onglet, « … écrit ») et gestes en direct sur la carte : 4.3 (cure du socle), posées
// par le noyau de campagne (src/noyau.js) : elles ne servent que dans une campagne, qui ne s'affiche qu'avec lui

/* global __BUILD__ */
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
const params = new URLSearchParams(location.search);
// 4.0.1 : rechargement par le service worker après une mise à jour (web/sw.js : ?maj=<version>, une adresse différente
// pour forcer le rechargement d'une page à #) : la marque est retirée de la barre d'adresse
if (params.has('maj')) {
  try { const u = new URL(location.href); u.searchParams.delete('maj'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) { /* adresse laissée telle quelle */ }
}
// l'appli démarre : l'amorce (scripts/decoupage.mjs), si elle arrive après, ne lance plus rien
window.__gdgBoot = true;

// mode démo / tests : faux serveur en mémoire (?mock=1, ?mock=reset, &latency=…)
// jamais en production : seulement sur la machine du développeur (ou les tests)
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// 3.0 (UX13) : le faux serveur est un morceau à part, chargé seulement en mode démo (jamais en production)
const mockReady = params.has('mock') && LOCAL
  ? import('./core/mock.js').then(({ mock }) => { api.useMock(mock); mock.enable({ reset: params.get('mock') === 'reset', latency: params.has('latency') ? Number(params.get('latency')) : undefined }); })
  : null;

setViewsGetter(() => Array.from(views.values()));
installActions();
// 3.0 (VP11) : l'écran visé par un lien se prépare au survol, au doigt posé ou au focus (core/prelecture.js)
installPrelecture();
// 3.0 (VP11) : images de la campagne floues puis nettes (core/flou.js)
if (!mockReady) { if (document.body) installFlou(); else document.addEventListener('DOMContentLoaded', installFlou, { once: true }); }
window.addEventListener('pagehide', flushPrefs);
// erreurs inattendues : console, et journal des erreurs du serveur (Réglages → Administration), sans données de jeu
window.addEventListener('error', (e) => { console.error('Erreur', e.error || e.message); reportError(e.error || e.message, { version: BUILD, mock: api.mock.enabled }); });
window.addEventListener('unhandledrejection', (e) => { console.error('Promesse rejetée', e.reason); reportError(e.reason, { version: BUILD, mock: api.mock.enabled }); });

// tests de bout en bout : les deux langues chargées (parité vérifiée dans le navigateur)
const E2E = !!mockReady || params.has('e2e');
if (E2E) Promise.all([i18n.loadLang('fr'), i18n.loadLang('en'), i18n.loadFull()]).catch(() => {});
const noyau = () => import('./noyau.js');
const booted = mockReady ? mockReady.then(() => boot({ viewsList, noyau })) : boot({ viewsList, noyau });
// environnement d'essai (2.7, A5) : bandeau en haut de chaque écran (balise posée par le serveur, core/essai.js)
booted.catch(() => {}).then(installEssai);
// 3.2 (lot 8, AD9) : mesures d'usage anonymes (écrans ouverts, temps de chargement), sauf refus du membre ou de l'administrateur
booted.catch(() => {}).then(() => installerMesures({
  version: BUILD, mock: !!mockReady || api.mock.enabled, route: routeActuelle, onRoute,
  autorise: () => mesurer({ features: app.features, prefs: userPrefs(), me: getMe() }),
}));

// service worker : coquille, client complet (tous les morceaux) et données SRD hors ligne (jamais les réponses /api
// authentifiées). 2.7 : enregistré après le premier affichage, quand la page est au calme : son installation télécharge
// les écrans chargés à la demande, qui ne doivent pas retarder la première visite.
const SW_OK = 'serviceWorker' in navigator && !params.has('nosw') && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
const calm = () => new Promise((ok) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => ok(), { timeout: 3000 }) : setTimeout(ok, 1200)));
const register = (v) => navigator.serviceWorker.register(`sw.js?v=${encodeURIComponent(v)}`);
const swReg = SW_OK ? booted.catch(() => {}).then(calm).then(() => register(BUILD)).catch(() => null) : Promise.resolve(null); // navigation privée ou HTTP : l'appli marche sans
/* Version servie (dist/build.json, jamais mis en cache) : si le serveur a changé de version alors que le service worker
   sert encore celle-ci, le service worker de la nouvelle version est enregistré ; il s'installe (client complet) puis
   attend « Recharger » (message ci-dessous). */
// 3.0 (UX13) : une fois le service worker installé (il garde le code, les feuilles et les thèmes de cette version), les
// textes des autres écrans de la langue affichée, au calme : hors ligne, un écran jamais ouvert a quand même ses textes
swReg.then((reg) => {
  const w = reg?.installing || reg?.waiting || reg?.active;
  if (!w) return;
  const go = () => calm().then(() => { if (getMe()) i18n.prefetchTexts(); });
  if (w.state === 'activated') go(); else w.addEventListener('statechange', () => { if (w.state === 'activated') go(); });
}).catch(() => {});
swReg.then(async (reg) => {
  if (!reg || BUILD === 'dev') return;
  try {
    const r = await fetch('dist/build.json', { cache: 'no-store' });
    const b = r.ok ? await r.json() : null;
    if (typeof b?.version === 'string' && /^[\w.-]{1,40}$/.test(b.version) && b.version !== BUILD) await register(b.version);
  } catch (e) { /* hors ligne */ }
});

/* Mise à jour de l'appli. 4.0.1 : la nouvelle version du service worker s'active dès qu'elle est installée, efface les
   caches de l'ancienne et recharge elle-même les onglets ouverts (web/sw.js : WindowClient.navigate, sinon le message
   « gdg-recharger » ci-dessous). Le message « Recharger » ne sert plus que de repli : une version installée qui
   attendrait encore après quelques secondes (navigateur qui ne l'active pas) ou téléchargée lors d'une visite
   précédente (reg.waiting).
   Et si le dictionnaire reçu n'est pas celui de ce programme (mise à jour à mi-chemin), la page se recharge d'elle-même,
   une seule fois par version et par onglet, au démarrage (rien n'est encore saisi). */
function rechargerUneFois() {
  try {
    const key = 'gdg.swReload';
    const t = Number(sessionStorage.getItem(key)) || 0;
    if (Date.now() - t < 10000) return; // déjà rechargée à l'instant : pas de boucle
    sessionStorage.setItem(key, String(Date.now()));
  } catch (e) { /* stockage indisponible : on recharge quand même */ }
  location.reload();
}
// repli du service worker quand il ne peut pas recharger l'onglet lui-même (WindowClient.navigate refusé)
if (SW_OK) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'gdg-recharger') rechargerUneFois(); });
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
// 4.0.1 : une version installée s'active seule ; le message n'est proposé que si elle attend encore 8 s plus tard
const track = (w) => w?.addEventListener('statechange', () => {
  if (w.state === 'installed') ready.then(() => setTimeout(() => { if (w.state === 'installed') offer(w); }, 8000));
});
swReg.then((reg) => { if (!reg) return; track(reg.installing); reg.addEventListener('updatefound', () => track(reg.installing)); });
// version téléchargée lors d'une visite précédente (en attente) : lue tout de suite, sans attendre l'enregistrement
const known = SW_OK ? navigator.serviceWorker.getRegistration().catch(() => null) : Promise.resolve(null);
Promise.all([known, ready.then(() => i18n.fullSettled())]).then(([reg]) => {
  if (i18n.staleDict() && reloadOnce()) { activate(reg?.waiting); return; }
  offer(reg?.waiting);
});

// accroches pour les tests de bout en bout (mode démo, ou ?e2e=1)
// 3.0 (UX13) : DICTS des tests = les dictionnaires complets des deux langues (parité, mots français en anglais) ; l'appli,
// elle, ne charge que les textes des écrans ouverts (i18n.loaded)
if (E2E) window.__GDG = { app, api, store, theme, prefs: { setUserPrefs, userPrefs, setCampaignPrefs }, i18n: { t, missing, DICTS: i18n.FULL, setLang, loaded: DICTS }, i18nx: i18n, build: BUILD };
