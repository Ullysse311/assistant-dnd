/* Écran de table (2.0, chantier H) : gestion des jetons « affichage » par le MJ (API du chantier C,
   routes/display.js). Créer un lien (affiché UNE seule fois, comme une invitation), le copier, l'ouvrir, révoquer.
   La vue plein écran elle-même (#/tv/<jeton>) est faite par le chantier F ; le jeton ne donne que les droits de
   lecture de cette vue (rien de privé, « au MJ » ou caché). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { copyBtn } from './_outils.js';
import { skelLines, errBox } from './_mj.js';

export const tvKey = (ctx) => ctx.path('/display-tokens');

/** Corps du panneau « Écran de table » de l'écran du MJ. */
export function tvPanelBody(ctx) {
  const { th } = ctx;
  const q = ctx.use(tvKey(ctx));
  const fresh = ctx.ui.tvNew;
  const freshHtml = fresh ? `<div class="banner ok mh-tvnew" data-key="tv-new" role="status">${ctx.icon('link')}<div class="grow"><b>${th('marches.tv.ready', { label: fresh.label || t('marches.tv.noLabel') })}</b>
      <div class="ou-copybox"><code class="grow mh-tvurl">${esc(fresh.url)}</code>${copyBtn(fresh.url, t('marches.tv.copy'))}<a class="btn sm" href="${esc(fresh.url)}" target="_blank" rel="noopener noreferrer">${ctx.icon('eye')}<span>${th('marches.tv.open')}</span></a></div>
      <p class="hint">${th('marches.tv.once')}</p></div><button type="button" class="iconbtn sm" data-a="mh-tv-hide" aria-label="${th('ui.close')}">${ctx.icon('x')}</button></div>` : '';
  let list;
  if (q.loading) list = skelLines(2);
  else if (q.error && q.error.status !== 404) list = errBox(ctx, q.error); // 404 : serveur de démo sans écran de table
  else {
    const items = q.data?.items || [];
    list = items.length ? `<ul class="list mh-tvlist">${items.map((x) => `<li data-key="tv-${esc(x.ref)}"><span class="grow"><span class="t">${esc(x.label || t('marches.tv.noLabel'))}</span><br><span class="s">${esc([x.createdByName ? t('marches.tv.by', { name: x.createdByName }) : '', ctx.fmtRel(x.createdAt), x.lastUsedAt ? t('marches.tv.used', { when: ctx.fmtRel(x.lastUsedAt) }) : t('marches.tv.never')].filter(Boolean).join(' · '))}</span></span>
        <button type="button" class="btn sm ghost danger" data-a="mh-tv-revoke" data-ref="${esc(x.ref)}" data-label="${esc(x.label || '')}">${ctx.icon('x')}<span>${th('marches.tv.revoke')}</span></button></li>`).join('')}</ul>`
      : `<p class="muted small">${th('marches.tv.none')}</p>`;
  }
  return `<p class="hint">${th('marches.tv.intro')}</p>${freshHtml}${list}
    <form class="row nowrap mj-add" data-form="mh-tv-new" data-key="tv-form"><label class="sr" for="mh-tv-label">${th('marches.tv.label')}</label><input id="mh-tv-label" name="label" maxlength="60" placeholder="${th('marches.tv.labelPh')}" data-keep="1" autocomplete="off"><button type="submit" class="btn">${ctx.icon('plus')}<span>${th('marches.tv.create')}</span></button></form>`;
}

export const tvActions = {
  'mh-tv-hide': (el, ctx) => ctx.set({ tvNew: null }),
  'mh-tv-revoke': async (el, ctx) => {
    const label = el.dataset.label || t('marches.tv.noLabel');
    if (!(await ctx.confirm(t('marches.tv.revokeQ', { label }), { danger: true, ok: t('marches.tv.revoke') }))) return;
    await ctx.api.del(ctx.path(`/display-tokens/${encodeURIComponent(el.dataset.ref)}`), { queue: false });
    ctx.store.invalidate(tvKey(ctx), { exact: true });
    ctx.toast(t('marches.tv.revoked', { label }), { type: 'ok' });
  },
};
export const tvForms = {
  'mh-tv-new': async (form, ctx, v) => {
    const r = await ctx.api.post(tvKey(ctx), { label: String(v.label || '').trim() }, { queue: false, label: 'display' });
    form.reset();
    ctx.store.invalidate(tvKey(ctx), { exact: true });
    ctx.set({ tvNew: r });
    ctx.announce(t('marches.tv.ready', { label: r.label || t('marches.tv.noLabel') }));
  },
};
