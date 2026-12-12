/* Réglages → Apparence : « Immersion » (4.0, lot E, chantier immersion-scenes) : mouvements de caméra sur les scènes
   illustrées et entrées animées (document qui se pose, sceau qui se brise), sur les écrans de ce compte. Les animations
   réduites (réglage « Animations » ou appareil) les coupent toujours (shared/immersion.js mouvementsPermis). Fichier « _ ». */
import { cleanImmersionPrefs } from '../../../shared/immersion.js';
import { registerGlobalActions } from '../core/actions.js';

/** Bloc des Réglages ; sub(titre, corps, clé) : sous-section de l'écran Réglages. */
export function immersionReglages(ctx, sub) {
  const { th, esc, t } = ctx;
  const p = cleanImmersionPrefs(ctx.prefs?.immersion);
  const box = (k, label, hint) => `<label class="check"><input type="checkbox" data-a="imm-pref" data-k="${k}"${p[k] ? ' checked' : ''}><span>${esc(label)}<small>${esc(hint)}</small></span></label>`;
  return sub(th('imm.set.title'), `${box('camera', t('imm.set.camera'), t('imm.set.cameraHint'))}${box('entrees', t('imm.set.entrees'), t('imm.set.entreesHint'))}<p class="hint">${th('imm.set.hint')}</p>`, 'a-immersion');
}

registerGlobalActions({
  'imm-pref': (el, ctx) => {
    const p = cleanImmersionPrefs(ctx.prefs?.immersion);
    ctx.setPrefs({ immersion: { ...p, [el.dataset.k]: !!el.checked } });
  },
});
