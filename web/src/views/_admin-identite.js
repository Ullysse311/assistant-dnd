/* 3.2 (lot 8, AD10) : identité de l'instance.
   - Réglages → Administration → Identité de l'instance (administrateur complet) : nom, emblème (un des emblèmes dessinés,
     ou une image importée réduite à 256 px dans le navigateur), deux couleurs, page d'accueil publique (coupée par
     défaut) et son texte en français et en anglais ;
   - écran de connexion : nom, emblème et couleurs de l'instance ; page d'accueil (texte et campagnes que leur MJ a
     demandé de montrer) quand elle est allumée ;
   - Réglages de la campagne (MJ) : « Montrer cette campagne sur la page d'accueil publique », avec une présentation. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th } from '../core/i18n.js';
import { icon, emblem, P } from '../core/icons.js';
import { esc } from '../core/util.js';
import { toast } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { skel, loadError } from './_outils.js';
import { EMBLEMES, IMAGE_MAX, lireIdentite, PITCH_MAX, TEXTE_MAX } from '../../../shared/identite.js';
import { dimensionsCible } from '../../../shared/images.js';
import { INSTANCE, emblemeHtml, varsCouleurs } from './_instance.js';

Object.assign(P, { adrImage: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01' });

export const ADMIN_ID = '/api/admin/identity';

/** Panneau de l'administrateur complet. */
export function identityPanel(ctx) {
  const q = ctx.use(ADMIN_ID, { ttl: 60000 });
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, ADMIN_ID);
  const cur = lireIdentite(q.data);
  const img = ctx.ui.adrIdImg ?? (cur.emblem.kind === 'image' ? cur.emblem.data : null);
  const choix = ctx.ui.adrIdEmb || (cur.emblem.kind === 'image' ? 'image' : cur.emblem.id);
  const apercu = { ...cur, emblem: choix === 'image' && img ? { kind: 'image', data: img } : { kind: 'builtin', id: choix === 'image' ? 'blason' : choix } };
  const embs = EMBLEMES.map((id) => `<label class="adr-emb" title="${th('adr.id.emb.' + id)}"><input type="radio" name="adr-emb" value="${esc(id)}"${choix === id ? ' checked' : ''} data-a="adr-id-emb"><span>${emblem(id)}</span><span class="sr">${th('adr.id.emb.' + id)}</span></label>`).join('');
  const listed = (q.data?.campaigns || []).map((c) => `<li>${esc(c.name)}${c.pitch ? ` · <span class="s">${esc(c.pitch)}</span>` : ''}</li>`).join('');
  return `<p class="hint">${th('adr.id.hint')}</p>
    <div class="adr-inst-prev auth-h adr-inst" data-key="adr-id-prev" style="${varsCouleurs(cur)}">${emblemeHtml(apercu, 'lg')}<b>${esc(cur.name || t('app.name'))}</b></div>
    <div class="form" data-key="adr-id-form">
      <div class="field full"><label for="adr-id-name">${th('adr.id.name')}</label><input id="adr-id-name" name="adr-id-name" maxlength="60" value="${esc(cur.name)}" data-keep="1" autocomplete="off"><div class="hint">${th('adr.id.nameHint')}</div></div>
      <fieldset class="field full"><legend>${th('adr.id.emblem')}</legend><div class="adr-embs" role="radiogroup">${embs}
        <label class="adr-emb"><input type="radio" name="adr-emb" value="image"${choix === 'image' ? ' checked' : ''}${img ? '' : ' disabled'} data-a="adr-id-emb"><span>${img ? `<span class="emblem adr-emb-img"><img src="${esc(img)}" alt=""></span>` : icon('adrImage')}</span><span class="sr">${th('adr.id.imported')}</span></label></div>
        <div class="row"><button type="button" class="btn sm" data-a="adr-id-img">${icon('adrImage')}<span>${th('adr.id.import')}</span></button></div></fieldset>
      <div class="field"><label for="adr-id-c1">${th('adr.id.primary')}</label><input id="adr-id-c1" name="adr-id-c1" type="color" value="${esc(cur.colors.primary)}" data-keep="1"></div>
      <div class="field"><label for="adr-id-c2">${th('adr.id.accent')}</label><input id="adr-id-c2" name="adr-id-c2" type="color" value="${esc(cur.colors.accent)}" data-keep="1"></div>
      <label class="check full"><input type="checkbox" name="adr-id-pub" id="adr-id-pub"${cur.publicPage.on ? ' checked' : ''} data-keep="1"><span>${th('adr.id.public')}<small>${th('adr.id.publicHint')}</small></span></label>
      <div class="field full"><label for="adr-id-tfr">${th('adr.id.textFr')}</label><textarea id="adr-id-tfr" name="adr-id-tfr" rows="3" maxlength="${TEXTE_MAX}" data-keep="1">${esc(cur.publicPage.text.fr)}</textarea></div>
      <div class="field full"><label for="adr-id-ten">${th('adr.id.textEn')}</label><textarea id="adr-id-ten" name="adr-id-ten" rows="3" maxlength="${TEXTE_MAX}" data-keep="1">${esc(cur.publicPage.text.en)}</textarea></div>
      <div class="row full"><button type="button" class="btn primary" data-a="adr-id-save">${icon('check')}<span>${th('ui.save')}</span></button></div>
    </div>
    <h4 class="ou-h4">${th('adr.id.listed')}</h4>${listed ? `<ul class="list small">${listed}</ul>` : `<p class="muted small">${th('adr.id.listedNone')}</p>`}`;
}

/** Bloc des réglages de la campagne (MJ) : présence sur la page d'accueil publique. */
export function vitrineBlock(ctx) {
  const url = ctx.path('/public-listing');
  const q = ctx.use(url, { ttl: 60000 });
  if (q.loading || q.error || !q.data) return '';
  const d = q.data;
  if (!d.pageOn && !d.listed) return '';
  return `<div class="adr-vitrine" data-key="adr-vitrine"><p class="hint">${th('adr.id.gmHint')}</p>
    <label class="check full"><input type="checkbox" name="adr-vit-on" id="adr-vit-on"${d.listed ? ' checked' : ''} data-keep="1"><span>${th('adr.id.gmListed')}</span></label>
    <div class="field full"><label for="adr-vit-pitch">${th('adr.id.gmPitch')}</label><textarea id="adr-vit-pitch" name="adr-vit-pitch" rows="2" maxlength="${PITCH_MAX}" data-keep="1">${esc(d.pitch || '')}</textarea><div class="hint">${th('adr.id.gmPitchHint')}</div></div>
    <div class="row"><button type="button" class="btn" data-a="adr-vit-save">${icon('check')}<span>${th('ui.save')}</span></button></div>
    ${d.pageOn ? '' : `<p class="small muted">${th('adr.id.gmPageOff')}</p>`}</div>`;
}

/** Image importée → data URL de 256 px au plus (WebP, sinon PNG), sous la limite du serveur ; null si impossible. */
async function imageEmbleme(file) {
  if (!file || !/^image\/(png|jpeg|webp|avif|gif)$/.test(file.type) || typeof createImageBitmap !== 'function') return null;
  const bmp = await createImageBitmap(file);
  try {
    const d = dimensionsCible(bmp.width, bmp.height, 256);
    const c = document.createElement('canvas');
    c.width = d.w; c.height = d.h;
    c.getContext('2d')?.drawImage(bmp, 0, 0, d.w, d.h);
    for (const [type, q] of [['image/webp', 0.85], ['image/webp', 0.6], ['image/png', undefined]]) {
      const url = c.toDataURL(type, q);
      if (url.startsWith(`data:${type}`) && url.length <= IMAGE_MAX) return url;
    }
    return null;
  } finally { bmp.close?.(); }
}
const pick = () => new Promise((ok) => {
  const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/avif,image/gif' });
  inp.addEventListener('change', () => ok(inp.files?.[0] || null), { once: true });
  inp.click();
});
const val = (n) => /** @type {HTMLInputElement|null} */ (document.querySelector(`[name="${n}"]`));

registerGlobalActions({
  'adr-id-emb': (el, ctx) => { ctx.ui.adrIdEmb = /** @type {HTMLInputElement} */ (el).value; ctx.render(); },
  'adr-id-img': async (el, ctx) => {
    const f = await pick();
    if (!f) return;
    const url = await imageEmbleme(f).catch(() => null);
    if (!url) { toast(t('adr.id.imgBad'), { type: 'error' }); return; }
    ctx.ui.adrIdImg = url; ctx.ui.adrIdEmb = 'image'; ctx.render();
  },
  'adr-id-save': async (el, ctx) => {
    const choix = ctx.ui.adrIdEmb || document.querySelector('[name="adr-emb"]:checked')?.getAttribute('value') || 'blason';
    const img = ctx.ui.adrIdImg ?? (store.get(ADMIN_ID)?.emblem?.kind === 'image' ? store.get(ADMIN_ID).emblem.data : null);
    const body = {
      confirm: true,
      name: val('adr-id-name')?.value || '',
      emblem: choix === 'image' && img ? { kind: 'image', data: img } : { kind: 'builtin', id: EMBLEMES.includes(choix) ? choix : 'blason' },
      colors: { primary: val('adr-id-c1')?.value, accent: val('adr-id-c2')?.value },
      publicPage: { on: !!val('adr-id-pub')?.checked, text: { fr: val('adr-id-tfr')?.value || '', en: val('adr-id-ten')?.value || '' } },
    };
    try {
      await api.put(ADMIN_ID, body, { queue: false });
      toast(t('adr.id.saved'), { type: 'ok' });
      ctx.ui.adrIdImg = undefined; ctx.ui.adrIdEmb = undefined;
      store.invalidate(ADMIN_ID, { exact: true });
      store.invalidate(INSTANCE, { exact: true });
      store.invalidate('/api/admin/audit');
    } catch (e) { toast(e.message, { type: 'error' }); }
    ctx.render();
  },
  'adr-vit-save': async (el, ctx) => {
    const url = ctx.path('/public-listing');
    try {
      const r = await api.put(url, { listed: !!val('adr-vit-on')?.checked, pitch: val('adr-vit-pitch')?.value || '' }, { queue: false });
      toast(t(r.listed ? 'adr.id.gmOn' : 'adr.id.gmOff'), { type: 'ok' });
      store.invalidate(url, { exact: true });
    } catch (e) { toast(e.message, { type: 'error' }); }
    ctx.render();
  },
});
