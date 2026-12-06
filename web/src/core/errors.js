/* Signalement des erreurs du navigateur au journal du serveur (2.2.1, lot « Serveur serein ») : message, pile, écran
   (le serveur retire les identifiants), version de l'appli. Lu par l'administrateur (Réglages → Administration →
   Journal des erreurs). Une fois par message et au plus 10 par page ; rien en mode démo (faux serveur) ni hors ligne ;
   les erreurs attendues de l'API (droits, saisie, réseau) ne sont pas signalées : le serveur journalise déjà ses 500. */

const MAX_PER_PAGE = 10;
const IGNORE = [/^ResizeObserver loop/, /^Script error\.?$/, /AbortError/, /The user aborted a request/, /Load failed$/, /Failed to fetch$/, /NetworkError/];
const seen = new Set();
let sent = 0;

/** Message lisible d'une erreur (Error, texte ou autre valeur rejetée). */
export function errorMessage(err) {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error || typeof err.message === 'string') return `${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message || ''}`;
  try { return JSON.stringify(err).slice(0, 300); } catch { return String(err); }
}

/** Faut-il signaler cette erreur ? (pure, testée) */
export function shouldReport(err, { mock = false, online = true } = {}) {
  if (mock || !online || !err) return false;
  if (err?.name === 'ApiError') return false; // réponses de l'API : déjà gérées (message à l'écran) ou journalisées par le serveur
  const msg = errorMessage(err).trim();
  if (!msg) return false;
  return !IGNORE.some((re) => re.test(msg));
}

/** Envoie l'erreur au serveur (sans file d'attente ni redirection vers la connexion). Rend true si elle part. */
export function reportError(err, { version = '', mock = false } = {}) {
  try {
    if (!shouldReport(err, { mock, online: typeof navigator === 'undefined' || navigator.onLine !== false })) return false;
    const message = errorMessage(err).slice(0, 500);
    if (seen.has(message) || sent >= MAX_PER_PAGE) return false;
    seen.add(message); sent++;
    const body = { message, stack: String(err?.stack || '').slice(0, 4000), place: String(location.hash || '#/').split('?')[0], version };
    fetch('/api/client-errors', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify(body),
    }).catch(() => {});
    return true;
  } catch { return false; }
}
