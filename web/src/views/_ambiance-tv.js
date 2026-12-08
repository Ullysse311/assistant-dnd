/* Ambiance sonore sur l'écran de table (2.9, M11) : ce que views/tv.js joue et affiche.
   - GET /api/display/:jeton/audio : couche de fond, bruitages, volume général, pause (le serveur ne donne que des
     fichiers et des volumes, jamais un nom ; rien quand le module est éteint) ; relu sur l'avis temps réel « ambiance ».
   - Le son est bloqué tant que personne n'a touché l'écran : bouton « Activer le son » dans les outils de l'écran (et
     grand bandeau quand le MJ lance une ambiance), puis l'état du son est signalé au serveur (POST …/sound, à chaque
     changement et toutes les 30 s) : le MJ voit sur son téléphone si l'écran joue. */
import { app } from '../core/app.js';
import { createPlayer } from './_ambiance-player.js';

export const tvAudioKey = (token) => `/api/display/${encodeURIComponent(token)}/audio`;

let player = null;
let ptoken = '';
let beat = null;
let state = { unlocked: false, playing: false };
let sent = '';

function report(token, force = false) {
  const k = `${state.unlocked}|${state.playing}`;
  if (!force && k === sent) return;
  sent = k;
  fetch(`/api/display/${encodeURIComponent(token)}/sound`, {
    method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
    body: JSON.stringify({ unlocked: state.unlocked, playing: state.playing }),
  }).catch(() => { sent = ''; });
}

/** Donne au lecteur l'état reçu (créé au premier usage, hors du rendu de la vue). */
export function tvAudioSync(token, data) {
  if (!data || data.off) { if (player) player.sync(null); return; }
  if (!player || ptoken !== token) {
    tvAudioDrop();
    ptoken = token;
    player = createPlayer({
      onChange: (i) => {
        const before = state.unlocked;
        state = { unlocked: i.unlocked, playing: i.playing };
        report(token);
        if (before !== i.unlocked) app.render();
      },
    });
    beat = setInterval(() => report(token, true), 30000);
  }
  player.sync(data);
}
/** Le lecteur s'arrête (écran quitté, lien révoqué). */
export function tvAudioDrop() {
  if (beat) { clearInterval(beat); beat = null; }
  player?.destroy();
  player = null; ptoken = ''; sent = '';
  state = { unlocked: false, playing: false };
}

/** Bouton « Activer le son » des outils de l'écran : seulement si la campagne a des ambiances et que le son est bloqué. */
export function tvSoundButton(ctx, data) {
  if (!data || data.off || !data.ready || state.unlocked) return '';
  return `<button type="button" class="btn tv-btn tv-soundbtn" data-a="tv-sound">${ctx.icon('volume')}<span>${ctx.th('amb.tv.enable')}</span></button>`;
}
/** Grand bandeau quand une ambiance devrait jouer mais que le son est encore bloqué. */
export function tvSoundAsk(ctx, data) {
  if (!data || data.off || state.unlocked || !(data.bed || (data.fx || []).length)) return '';
  return `<section class="tv-panel tv-soundask" role="status" data-key="tv-soundask"><p class="tv-big">${ctx.icon('volume')}${ctx.th('amb.tv.askTitle')}</p>
    <p class="tv-muted">${ctx.th('amb.tv.askHint')}</p><button type="button" class="btn primary tv-btn" data-a="tv-sound">${ctx.icon('volume')}<span>${ctx.th('amb.tv.enable')}</span></button></section>`;
}
/** Sortie audio de l'écran (son libéré, ambiance pas en pause) pour les ponctuations synthétisées (3.0, VP35), ou null. */
export const tvAudioOut = () => player?.output() || null;
export const tvAudioActions = {
  'tv-sound': () => { player?.unlock().then(() => app.render()); },
};
