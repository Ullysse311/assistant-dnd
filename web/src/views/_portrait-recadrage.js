/* Recadrage et gravure d'une photo de portrait (3.1, lot 5, chantier fiche-sac-sorts, VP3). Chargé à la demande depuis
   le menu de la fiche (« Changer le portrait ») : rien de ceci n'alourdit le noyau.
   - L'outil est natif (aucune bibliothèque) : on fait glisser la photo dans le cadre (souris, doigt, stylet), le zoom
     est un curseur ; au clavier, les flèches déplacent, + et − zooment, Début recentre.
   - Rien n'est recalculé sur l'image : le cadrage (point visé, zoom) et la gravure (sépia, encre) sont un réglage
     d'affichage enregistré avec la fiche (`portraitLook`), l'original reste tel quel sur le serveur.
   - Une nouvelle photo n'est envoyée qu'à l'enregistrement (annuler n'envoie rien).
   - « Revenir au portrait dessiné » retire la photo (le portrait généré revient : espèce, classe, couleur du joueur). */
import { icon } from '../core/icons.js';
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { sheet as openSheet, fieldHtml } from '../core/dom.js';
import { portraitHtml, lookDe, lookStyle, GRAVURES, glisser, touche } from '../core/portrait.js';
import { patchCharMeta, uploadAsset, assetUrl } from './_espace.js';
import { alleger } from '../core/alleger.js';

const PAS_ZOOM = 0.1;

function pickImage() {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true;
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { res(inp.files?.[0] || null); inp.remove(); }, { once: true });
    inp.click();
  });
}

/**
 * Feuille « Portrait » : photo actuelle (ou celle qu'on choisit) à cadrer et graver, aperçus aux tailles de l'appli,
 * enregistrer / autre photo / revenir au portrait dessiné. Sans photo, propose d'en choisir une.
 */
export async function portraitSheet(ctx, c) {
  let file = null;         // nouvelle photo choisie (envoyée seulement à l'enregistrement)
  let url = c.portrait ? assetUrl(ctx, c.portrait) : '';
  let look = lookDe(c.portraitLook || c.sheet?.portraitLook);
  if (!url) {
    file = await pickImage();
    if (!file) return;
    url = URL.createObjectURL(file);
    look = lookDe({});
  }
  const lib = (k) => (k ? th('fss.pt.style.' + k) : th('fss.pt.style.none'));
  const apercu = () => ['l', 'm', 's'].map((taille) => portraitHtml({ ...c, portrait: 'x', portraitLook: look }, { taille, src: url })).join('');
  const body = `<div class="pt-crop">
    <p class="small muted" id="pt-crop-hint">${th('fss.pt.zoneHint')}</p>
    <div class="pt-crop-zone" tabindex="0" role="group" aria-label="${esc(t('fss.pt.zone'))}" aria-describedby="pt-crop-hint" data-pt-zone>
      <img alt="" draggable="false"><span class="pt-crop-grid" aria-hidden="true"></span></div>
    <label class="field"><span>${th('fss.pt.zoom')}</span><input type="range" min="1" max="4" step="0.05" data-pt-zoom></label>
    ${fieldHtml({ id: 'pt-style', type: 'seg', label: t('fss.pt.style'), value: look.style, options: [['', t('fss.pt.style.none')], ...GRAVURES.map((g) => [g, t('fss.pt.style.' + g)])], hint: t('fss.pt.styleHint'), full: true })}
    <div><div class="small muted">${th('fss.pt.preview')}</div><div class="pt-crop-apercus" data-pt-apercus></div></div>
    ${c.portrait ? `<p class="small muted">${th('fss.pt.drawnHint')}</p>` : ''}
  </div>`;
  const foot = `<button type="button" class="btn primary" data-pt-save>${icon('check')}<span>${th('fss.pt.save')}</span></button>
    <button type="button" class="btn ghost" data-pt-other>${icon('refresh')}<span>${th('fss.pt.other')}</span></button>
    <button type="button" class="btn ghost" data-pt-recentre>${icon('grid')}<span>${th('fss.pt.reset')}</span></button>
    ${c.portrait ? `<button type="button" class="btn ghost" data-pt-drawn>${icon('feather')}<span>${th('fss.pt.drawn')}</span></button>` : ''}`;
  let busy = false;
  const s = openSheet({
    title: `${icon('user')} ${th('fss.pt.title')}`, body, foot, cls: 'pt-sheet',
    onClose: () => { if (file) URL.revokeObjectURL(url); },
    onMount: (api) => {
      const d = api.el;
      const zone = d.querySelector('[data-pt-zone]');
      const img = zone.querySelector('img');
      const zoom = d.querySelector('[data-pt-zoom]');
      const apercus = d.querySelector('[data-pt-apercus]');
      const montre = () => {
        img.setAttribute('style', lookStyle(look));
        if (look.style) img.dataset.grave = look.style; else delete img.dataset.grave;
        img.classList.add('pt-img');
        zoom.value = String(look.z);
        zoom.setAttribute('aria-valuetext', `×${look.z}`);
        apercus.innerHTML = apercu();
        zone.setAttribute('aria-roledescription', t('fss.pt.zone'));
        zone.title = `${lib(look.style)} · ×${look.z}`;
      };
      img.src = url;
      montre();
      // glisser (pointeur : souris, doigt, stylet)
      let depart = null;
      zone.addEventListener('pointerdown', (e) => { depart = { x: e.clientX, y: e.clientY, look }; zone.setPointerCapture?.(e.pointerId); zone.classList.add('pt-drag'); });
      zone.addEventListener('pointermove', (e) => { if (!depart) return; look = glisser(depart.look, e.clientX - depart.x, e.clientY - depart.y, zone.clientWidth || 260); montre(); });
      const fin = () => { depart = null; zone.classList.remove('pt-drag'); };
      zone.addEventListener('pointerup', fin); zone.addEventListener('pointercancel', fin);
      zone.addEventListener('wheel', (e) => { e.preventDefault(); look = lookDe({ ...look, z: look.z - Math.sign(e.deltaY) * PAS_ZOOM }); montre(); }, { passive: false });
      zone.addEventListener('keydown', (e) => { const n = touche(look, e.key); if (!n) return; e.preventDefault(); look = n; montre(); });
      zoom.addEventListener('input', () => { look = lookDe({ ...look, z: zoom.value }); montre(); });
      d.querySelectorAll('[name="pt-style"]').forEach((r) => r.addEventListener('change', () => { look = lookDe({ ...look, style: r.value }); montre(); }));
      d.querySelector('[data-pt-recentre]').addEventListener('click', () => { look = lookDe({ style: look.style }); montre(); });
      d.querySelector('[data-pt-other]').addEventListener('click', async () => {
        const f = await pickImage();
        if (!f) return;
        if (file) URL.revokeObjectURL(url);
        file = f; url = URL.createObjectURL(f); look = lookDe({ style: look.style });
        img.src = url; montre();
      });
      d.querySelector('[data-pt-save]').addEventListener('click', async (e) => {
        if (busy) return; busy = true;
        const b = /** @type {HTMLButtonElement} */ (e.currentTarget); b.disabled = true;
        try {
          const patch = { portraitLook: look };
          // 3.2 (SV8) : portrait réduit (768 px au plus) et réencodé en WebP dans le navigateur avant l'envoi
          if (file) patch.portrait = (await uploadAsset(ctx, (await alleger(file, 'portrait')).file, 'group')).id;
          await patchCharMeta(ctx, c, patch, { label: t('espace.portrait.saved'), undoPatch: { portrait: c.portrait || null, portraitLook: c.portraitLook || null } });
          api.close(true);
        } finally { busy = false; b.disabled = false; }
      });
      d.querySelector('[data-pt-drawn]')?.addEventListener('click', async () => {
        await patchCharMeta(ctx, c, { portrait: null }, { label: t('fss.pt.drawnDone'), undoPatch: { portrait: c.portrait || null, portraitLook: c.portraitLook || null } });
        api.close(true);
      });
    },
  });
  return s;
}
