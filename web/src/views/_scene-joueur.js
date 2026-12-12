/* « Scène en cours » des téléphones (4.0, lot E, chantier immersion-scenes) : la scène illustrée que le MJ a montrée à la
   table (GET …/regie/scene : titre montré à la table et image, rien du plan du MJ). Carte du mode Soirée et haut du mode
   immersion. Relue à l'avis `{ kind: 'tv', action: 'scene' }` (le serveur ne l'envoie qu'aux membres). Mouvement de
   caméra discret selon les réglages du joueur (prefs.immersion) ; animations réduites : image fixe. Fichier « _ ». */
import { kenBurns, mouvementsPermis } from '../../../shared/immersion.js';
import { motionLevel } from '../core/theme.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import './_scene-tv.js'; // pictogrammes de l'immersion

export const sceneKey = (ctx) => ctx.path('/regie/scene');
let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  api.events.on((evt) => {
    if (evt?.cid && evt.kind === 'tv' && evt.action === 'scene') store.invalidate(`/api/campaigns/${evt.cid}/regie/scene`, { exact: true });
  });
}
/** La scène montrée à la table (ou null). @param {any} ctx */
export function useScene(ctx) {
  wire();
  if (!ctx.cid) return null;
  const q = ctx.use(sceneKey(ctx), { ttl: 60000 });
  return q.data?.scene || null;
}
/** Image d'une scène avec son mouvement (s'il est permis à ce joueur sur cet appareil). */
export function sceneImageHtml(ctx, sc, { cls = 'scn-j-img', alt = '' } = {}) {
  const mv = mouvementsPermis({ motion: motionLevel(), prefs: ctx.prefs?.immersion });
  const kb = mv.camera ? kenBurns(sc.key) : null;
  const style = kb ? ` style="--kb-s0:${kb.from.s};--kb-x0:${kb.from.x}%;--kb-y0:${kb.from.y}%;--kb-s1:${kb.to.s};--kb-x1:${kb.to.x}%;--kb-y1:${kb.to.y}%;--kb-ms:${kb.ms}ms"` : '';
  return `<img class="${cls}${kb ? ' scn-kb' : ''}" src="${esc(sc.image)}" alt="${esc(alt)}" decoding="async"${style}>`;
}

/**
 * Carte « Scène en cours » (mode Soirée) : image, titre montré à la table, « À l'écran » (immersion : son bouton
 * d'entrée sur la carte ; le mode Soirée l'a déjà dans son en-tête).
 * '' tant que le MJ n'a rien montré.
 * @param {any} ctx @param {{ key?: string, immersion?: boolean }} [o]
 */
export function sceneCardHtml(ctx, { key = 'sv-scene', immersion = false } = {}) {
  const sc = useScene(ctx);
  if (!sc) return '';
  const titre = sc.title ? esc(sc.title) : th('imm.card.title');
  const lien = immersion ? immersionButton(ctx) : '';
  return `<section class="card scn-j" data-key="${esc(key)}-${esc(sc.key)}" aria-labelledby="${esc(key)}-h">
    <div class="scn-j-cadre">${sceneImageHtml(ctx, sc, { alt: t('imm.card.imgAlt', { title: sc.title || '' }) })}</div>
    <div class="scn-j-txt"><p class="scn-j-kicker">${icon('immImage')}<span>${th('imm.card.title')}</span>${sc.tv ? `<span class="pill line scn-j-tv">${th('imm.card.onTv')}</span>` : ''}</p>
      <h2 id="${esc(key)}-h" class="scn-j-titre">${titre}</h2>${lien}</div></section>`;
}

// ------------------------------------------------------------ entrer dans le mode immersion
/** Bouton « Immersion » (en-tête du mode Soirée, carte de la scène). */
export const immersionButton = (ctx, { cls = 'btn sm' } = {}) => (ctx.role === 'gm' ? '' : `<button type="button" class="${cls}" data-a="imm-enter" title="${th('imm.enterHint')}">${icon('immPlein')}<span>${th('imm.enter')}</span></button>`);
let pleinEcranParMoi = false;
registerGlobalActions({
  // plein écran demandé pendant le geste (le navigateur l'exige), puis l'écran du mode immersion
  'imm-enter': (el, ctx) => {
    try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => { pleinEcranParMoi = true; }).catch(() => {}); } catch (e) { /* refusé : sans plein écran */ }
    ctx.go(ctx.href({ cid: ctx.cid, view: 'immersion' }));
  },
});
/** Quitte le plein écran si c'est le mode immersion qui l'a demandé. */
export function quitterPleinEcran() {
  if (!pleinEcranParMoi) return;
  pleinEcranParMoi = false;
  try { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch (e) { /* déjà sorti */ }
}
