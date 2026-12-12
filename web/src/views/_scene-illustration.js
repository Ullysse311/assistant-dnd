/* Éditeur d'une scène du plan : « Image de la scène » et « Titre montré à la table » (4.0, lot E, chantier
   immersion-scenes). L'image est un fichier de la campagne envoyé ici (réservé aux MJ : elle ne sort vers la table que
   montrée, services/regie.js) ; le serveur vérifie que c'est bien une image de la campagne. Fichier « _ ». */
import { CAPTION_MAX } from '../../../shared/immersion.js';
import { uploadFile, MAX_MB } from './_mj.js';
import { esc } from '../core/util.js';
import './_scene-tv.js'; // pictogrammes de l'immersion

const vignette = (ctx, id, ok = true) => (id
  ? `<span class="scn-ill-vig">${ok ? `<img src="${esc(ctx.path(`/assets/${encodeURIComponent(id)}`))}" alt="${ctx.th('imm.ed.alt')}" decoding="async">` : `<span class="muted small">${ctx.th('imm.ed.missing')}</span>`}</span>`
  : `<span class="scn-ill-vig scn-ill-vide">${ctx.icon('immImage')}</span>`);

/** Champs de l'éditeur (s : scène vue par le MJ, { image, imageOk, caption }). */
export function illustrationField(ctx, s) {
  const { th, icon } = ctx;
  return `<div class="field full scn-ill" data-key="sc-ill"><span class="lbl" id="sc-f-img-l">${th('imm.ed.image')}</span>
    <div class="row wrap scn-ill-row" data-ill>${vignette(ctx, s.image, s.imageOk !== false)}
      <label class="btn sm"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" class="sr" data-ill-file aria-labelledby="sc-f-img-l">${icon('immImage')}<span>${th('imm.ed.upload')}</span></label>
      <button type="button" class="btn sm ghost" data-ill-del${s.image ? '' : ' hidden'}>${icon('x')}<span>${th('imm.ed.remove')}</span></button>
      <span class="hint" data-ill-etat aria-live="polite"></span></div>
    <span class="hint">${th('imm.ed.imageHint')}</span></div>
    <div class="field full"><label for="sc-f-cap">${th('imm.ed.caption')}</label><input id="sc-f-cap" name="caption" maxlength="${CAPTION_MAX}" value="${esc(s.caption || '')}" placeholder="${th('imm.ed.captionPh')}" autocomplete="off"><span class="hint">${th('imm.ed.captionHint')}</span></div>`;
}

/**
 * Branche les champs : envoi de l'image (fichier « au MJ »), retrait. Rend une fonction qui lit { image, caption } ;
 * busy() dit si un envoi est en cours.
 * @param {any} ctx @param {HTMLElement} f formulaire @param {any} s scène
 */
export function wireIllustration(ctx, f, s) {
  let image = s.image || null;
  let busy = false;
  const box = f.querySelector('[data-ill]');
  const etat = f.querySelector('[data-ill-etat]');
  const del = f.querySelector('[data-ill-del]');
  const poser = (id) => {
    image = id;
    box.querySelector('.scn-ill-vig')?.remove();
    box.insertAdjacentHTML('afterbegin', vignette(ctx, id));
    del.hidden = !id;
  };
  f.querySelector('[data-ill-file]')?.addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)) { etat.textContent = ctx.t('imm.ed.bad'); return; }
    if (file.size > MAX_MB * 1024 * 1024) { etat.textContent = ctx.t('imm.ed.tooBig', { n: MAX_MB }); return; }
    busy = true;
    etat.textContent = ctx.t('imm.ed.uploading');
    try {
      const a = await uploadFile(ctx, file, 'gm');
      poser(a.id);
      etat.textContent = ctx.t('imm.ed.uploaded');
    } catch (e) { etat.textContent = e?.message || ctx.t('imm.ed.bad'); } finally { busy = false; }
  });
  del?.addEventListener('click', () => { poser(null); etat.textContent = ctx.t('imm.ed.removed'); });
  const read = () => ({ image, caption: f.querySelector('[name="caption"]')?.value || '' });
  read.busy = () => busy;
  return read;
}
