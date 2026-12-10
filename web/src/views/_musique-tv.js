/* Musique de la table (4.0, chantier musique) : lecteur YouTube de l'écran de table (views/tv.js). Fichier « _ ».
   - GET /api/display/:jeton/musique : la vidéo (ou la playlist) que le MJ a mise sur l'écran, son coin, lecture ou
     pause, volume ; relu sur l'avis temps réel « musique ». Ni titre ni nom : seulement des identifiants YouTube.
   - Règles de YouTube : un lecteur intégré visible (au moins 200 × 200, jamais caché ni en arrière-plan : quand le MJ
     retire la vidéo, le cadre disparaît avec elle), youtube-nocookie.com, rien gardé en cache, piloté par l'API
     postMessage du lecteur (enablejsapi=1) sans aucun script de Google dans la page. Le cadre vit hors du rendu de la
     vue (#gdg-yt), comme le son de l'ambiance : un nouveau rendu ne recharge pas la vidéo.
   - La CSP de l'appli n'ouvre que ce cadre (frame-src https://www.youtube-nocookie.com). */
import { t } from '../core/i18n.js';
import { youtubeEmbedSrc, ytCommand, YT_ORIGIN, cleanCorner } from '../../../shared/musique.js';

export const tvMusiqueKey = (token) => `/api/display/${encodeURIComponent(token)}/musique`;

let box = null;
let frame = null;
let curKey = '';
let last = null;
let timers = [];

function send(func, args = []) {
  try { frame?.contentWindow?.postMessage(ytCommand(func, args), YT_ORIGIN); } catch (e) { /* cadre en chargement */ }
}
/** Lecture ou pause, et volume, tels que le MJ les a voulus. */
function apply(y) {
  if (!y || !frame) return;
  send('setVolume', [y.volume]);
  send(y.playing ? 'playVideo' : 'pauseVideo');
}
function clearTimers() { for (const x of timers) clearTimeout(x); timers = []; }

/** Donne au lecteur l'état reçu (cadre créé, déplacé, rechargé seulement si la vidéo change, ou retiré). */
export function tvMusiqueSync(token, data) {
  const y = data?.youtube;
  if (!y || data.off) { tvMusiqueDrop(); return; }
  if (!box || !box.isConnected) {
    box = document.createElement('div');
    box.id = 'gdg-yt';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', t('mu.yt.frame'));
    document.body.appendChild(box);
    curKey = '';
  }
  box.dataset.corner = cleanCorner(y.corner);
  if (curKey !== y.key) {
    curKey = y.key;
    clearTimers();
    box.textContent = '';
    frame = document.createElement('iframe');
    frame.src = youtubeEmbedSrc(y, location.origin, { autoplay: y.playing });
    frame.title = t('mu.yt.frame');
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    // YouTube exige l'origine de la page qui intègre (la page elle-même n'envoie aucun référent)
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.addEventListener('load', () => {
      try { frame?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN); } catch (e) { /* */ }
      // le lecteur n'écoute qu'une fois prêt : l'état est redit un peu après le chargement
      for (const ms of [0, 800, 2500]) timers.push(setTimeout(() => apply(last), ms));
    });
    box.appendChild(frame);
  }
  last = y;
  apply(y);
}
/** Le cadre disparaît (vidéo retirée, module éteint, lien révoqué, écran quitté). */
export function tvMusiqueDrop() {
  clearTimers();
  box?.remove();
  box = null; frame = null; curKey = ''; last = null;
}
