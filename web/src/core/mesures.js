/* Mesures d'usage anonymes du navigateur (3.2, lot 8, AD9) : quels écrans s'ouvrent et en combien de temps l'appli et
   les écrans s'affichent vraiment. Envoyées par lots (au plus une fois par minute, et quand la page passe en arrière-plan)
   à POST /api/usage, qui les compte par jour sur le serveur : jamais de contenu, d'adresse de page, d'identifiant de
   campagne ni de compte (seulement l'identifiant de l'écran : « fiche », « wiki »…). Rien n'est envoyé si
   l'administrateur les a coupées (features.usage), si le membre les refuse (Réglages → Confidentialité, préférence
   usageOptOut), hors connexion, ni en mode démo. */

const PERIODE_MS = 60_000;
const MAX_ATTENTE_MS = 15_000;
const VUE_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** Identifiant d'écran d'une route (logique pure) : la vue d'une campagne, sinon le nom de la route ; null s'il n'a pas la forme d'un identifiant. */
export function ecranDe(r) {
  if (!r) return null;
  const id = r.name === 'campaign' ? r.view || 'dashboard' : r.name;
  return typeof id === 'string' && VUE_RE.test(id) ? id : null;
}

/** Lot vide. */
export const lotNeuf = () => ({ screens: {}, loads: [] });

/** Ajoute l'ouverture d'un écran au lot (logique pure). */
export function noterEcran(lot, id) {
  if (!id || !VUE_RE.test(id)) return lot;
  if (Object.keys(lot.screens).length >= 40 && !(id in lot.screens)) return lot;
  lot.screens[id] = Math.min(500, (lot.screens[id] || 0) + 1);
  return lot;
}

/** Ajoute un temps de chargement au lot (logique pure) : 'boot' (ouverture de l'appli) ou 'view' (changement d'écran). */
export function noterChargement(lot, k, ms) {
  if ((k !== 'boot' && k !== 'view') || !Number.isFinite(ms) || ms < 0 || ms > 120_000 || lot.loads.length >= 50) return lot;
  lot.loads.push({ k, ms: Math.round(ms) });
  return lot;
}

/** Faut-il mesurer ? (logique pure) */
export function mesurer({ features, prefs, me, mock = false, online = true } = {}) {
  return !mock && online && !!me && features?.usage !== false && prefs?.usageOptOut !== true;
}

let lot = lotNeuf();
let installe = false;

/**
 * Branche les mesures (main.js, après le premier affichage). o : { version, mock, autorise() → booléen, route(), onRoute(fn) }.
 * Le temps d'ouverture est celui du premier affichage depuis le début de la navigation (performance.now()).
 */
export function installerMesures({ version = '', mock = false, autorise, route, onRoute } = {}) {
  if (installe || typeof window === 'undefined') return;
  installe = true;
  const ok = () => { try { return autorise() && !mock && navigator.onLine !== false; } catch { return false; } };
  const envoyer = () => {
    if (!Object.keys(lot.screens).length && !lot.loads.length) return;
    const corps = { v: version, screens: lot.screens, loads: lot.loads };
    lot = lotNeuf();
    if (!ok()) return;
    try {
      fetch('/api/usage', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify(corps) }).catch(() => {});
    } catch { /* */ }
  };
  if (ok()) {
    noterChargement(lot, 'boot', performance.now());
    noterEcran(lot, ecranDe(route()));
  }
  // changement d'écran : temps jusqu'à ce que l'écran n'affiche plus de squelette de chargement (15 s au plus)
  onRoute((r) => {
    if (!ok()) return;
    const id = ecranDe(r);
    noterEcran(lot, id);
    const t0 = performance.now();
    const attendre = () => {
      const dt = performance.now() - t0;
      const vue = document.getElementById('view');
      if (dt > MAX_ATTENTE_MS) return;
      if (vue && !vue.querySelector('.skel')) { noterChargement(lot, 'view', dt); return; }
      setTimeout(() => requestAnimationFrame(attendre), 50);
    };
    requestAnimationFrame(() => requestAnimationFrame(attendre));
  });
  setInterval(envoyer, PERIODE_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') envoyer(); });
  window.addEventListener('pagehide', envoyer);
}
