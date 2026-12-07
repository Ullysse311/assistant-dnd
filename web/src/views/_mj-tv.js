/* Écran de table (2.0, chantier H) : gestion des jetons « affichage » par le MJ (API du chantier C,
   routes/display.js). Créer un lien (affiché UNE seule fois, comme une invitation), le copier, l'ouvrir, révoquer.
   La vue plein écran elle-même (#/tv/<jeton>) est faite par le chantier F ; le jeton ne donne que les droits de
   lecture de cette vue (rien de privé, « au MJ » ou caché). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { copyBtn } from './_outils.js';
import { skelLines, errBox } from './_mj.js';
import { tvDiceSettings, TV_DURATIONS, TV_SIZES } from '../../../shared/dicelook.js';
import { tvInviteLine } from './_invitation-qr.js'; // 2.8 (A11) : QR code d'invitation à l'écran
import { consoleHtml, consoleActions } from './_ambiance.js'; // 2.9 (M11) : ambiance sonore jouée par l'écran
import { moduleOn } from '../core/modules.js';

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
  return `<p class="hint">${th('marches.tv.intro')}</p>${tvInviteLine(ctx)}${freshHtml}${list}
    <form class="row nowrap mj-add" data-form="mh-tv-new" data-key="tv-form"><label class="sr" for="mh-tv-label">${th('marches.tv.label')}</label><input id="mh-tv-label" name="label" maxlength="60" placeholder="${th('marches.tv.labelPh')}" data-keep="1" autocomplete="off"><button type="submit" class="btn">${ctx.icon('plus')}<span>${th('marches.tv.create')}</span></button></form>
    ${tvSoundBlock(ctx)}${tvDiceBlock(ctx)}`;
}

/** 2.9 (M11) : pupitre de l'ambiance sonore (lancement rapide, son des écrans, tout couper), si le module est allumé. */
function tvSoundBlock(ctx) {
  if (!moduleOn('ambiance')) return '';
  const inner = consoleHtml(ctx, { compact: true });
  if (!inner) return '';
  return `<section class="mh-sub amb-tvblock" data-key="tv-amb" aria-labelledby="tv-amb-h"><div class="row between wrap"><h3 id="tv-amb-h" class="amb-tvh">${ctx.icon('volume')}<span>${ctx.th('amb.title')}</span></h3>
    <a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'ambiance' }))}">${ctx.icon('right')}<span>${ctx.th('amb.open')}</span></a></div>${inner}</section>`;
}

/** Réglages des dés sur l'écran de table (settings.tvDice) : montrer les jets publics, combat seulement, durée, taille. */
function tvDiceBlock(ctx) {
  const { th, esc } = ctx;
  const s = tvDiceSettings(ctx.campaign?.settings?.tvDice);
  const radios = (name, values, cur, label, text) => `<span class="seg sm" role="radiogroup" aria-label="${esc(label)}">${values.map((v) => `<label><input type="radio" name="${name}" value="${v}" data-a="mh-tvd" data-k="${name === 'tvd-size' ? 'size' : 'duration'}"${String(v) === String(cur) ? ' checked' : ''}${s.show ? '' : ' disabled'}><span>${esc(text(v))}</span></label>`).join('')}</span>`;
  return `<details class="mh-sub dz-tvset" data-key="tv-dice"${s.show ? ' open' : ''}><summary>${ctx.icon('dice')}<span>${th('dz.tv.title')}</span>${s.show ? '' : ` <span class="pill line">${th('dz.tv.off')}</span>`}</summary>
    <label class="check"><input type="checkbox" data-a="mh-tvd" data-k="show"${s.show ? ' checked' : ''}><span>${th('dz.tv.show')}<small>${th('dz.tv.showHint')}</small></span></label>
    <label class="check"><input type="checkbox" data-a="mh-tvd" data-k="combatOnly"${s.combatOnly ? ' checked' : ''}${s.show ? '' : ' disabled'}><span>${th('dz.tv.combatOnly')}<small>${th('dz.tv.combatOnlyHint')}</small></span></label>
    <div class="field"><span class="lbl">${th('dz.tv.duration')}</span>${radios('tvd-dur', TV_DURATIONS, s.duration, ctx.t('dz.tv.duration'), (v) => ctx.t('dz.tv.sec', { n: v }))}</div>
    <div class="field"><span class="lbl">${th('dz.tv.size')}</span>${radios('tvd-size', TV_SIZES, s.size, ctx.t('dz.tv.size'), (v) => ctx.t('dz.tv.size.' + v))}<p class="hint">${th('dz.tv.sizeHint')}</p></div></details>`;
}

export const tvActions = {
  ...consoleActions,
  'mh-tv-hide': (el, ctx) => ctx.set({ tvNew: null }),
  'mh-tvd': async (el, ctx) => {
    const cur = tvDiceSettings(ctx.campaign?.settings?.tvDice);
    const k = el.dataset.k;
    const v = el.type === 'checkbox' ? el.checked : k === 'duration' ? Number(el.value) : el.value;
    const next = { ...cur, [k]: v };
    const res = await ctx.api.patch(ctx.path(''), { settings: { tvDice: next } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
    ctx.store.invalidate('/api/campaigns', { exact: true });
    ctx.toast(t('dz.tv.saved'), { type: 'ok' });
  },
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
