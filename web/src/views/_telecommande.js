/* Télécommande du conteur (après la 4.3.1) : bloc de « Mener la table » (views/mener.js) pour les organisateurs d'une
   campagne tenue par les joueurs (geste `telecommande` de shared/tenue.js, vérifié par le serveur).
   - Créer un lien d'un soir, sans compte, pour le MJ qui reste hors de l'appli : son QR code et son lien ne sont montrés
     qu'une fois (seul le hachage est gardé), avec « Sur l'écran de table » pour l'y montrer en grand ;
   - Suivre les télécommandes : en attente, tenue (dernier geste), éteinte (pourquoi), avec leur journal ;
   - Couper une télécommande : elle s'éteint tout de suite.
   Données : GET /api/campaigns/:cid/telecommandes (services/telecommande.js), relu à chaque avis `conteur`. */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { copyBtn } from './_outils.js';
import { skelLines, errBox } from './_mj.js';
import { qrSvg } from '../../../shared/qr.js';
import { finTexte, journalHtml } from './_telecommande-logic.js';

export const tlcKey = (ctx) => ctx.path('/telecommandes');

/** État d'une télécommande (pastille). */
function etatHtml(ctx, x) {
  if (x.etat === 'attente') return `<span class="pill tlc-p-attente">${ctx.th('tlc.etat.attente', { t: ctx.fmtDate(x.claimUntil, 'time') })}</span>`;
  if (x.etat === 'liee') return `<span class="pill tlc-p-liee">${ctx.th('tlc.etat.liee', { t: ctx.fmtDate(x.claimedAt, 'time') })}</span>`;
  const derniere = (x.journal || []).find((l) => l.action === 'eteinte');
  const f = finTexte(x.raison, derniere?.par || '');
  return `<span class="pill line tlc-p-eteinte">${esc(t(f.key, f.p))}</span>`;
}

/** Lien tout juste créé : QR code, lien à copier, écran de table. */
function freshHtml(ctx, fresh, ecran) {
  const { th, icon } = ctx;
  let qr = '';
  try { qr = qrSvg(fresh.url, { label: t('tlc.qrLabel') }); } catch (e) { qr = ''; }
  const surEcran = !!ecran?.shown && ecran.ref === fresh.ref;
  const tv = surEcran
    ? `<button type="button" class="btn sm" data-a="tlc-tv-hide">${icon('eyeoff')}<span>${th('tlc.tvHide')}</span></button>`
    : `<button type="button" class="btn sm" data-a="tlc-tv-show">${icon('tlcTv')}<span>${th('tlc.tvShow')}</span></button>`;
  return `<div class="banner ok tlc-new" data-key="tlc-new" role="status"><div class="tlc-qr" aria-hidden="${qr ? 'false' : 'true'}">${qr}</div>
    <div class="grow"><b>${th('tlc.ready', { t: ctx.fmtDate(fresh.claimUntil, 'time') })}</b><p class="hint">${th('tlc.scanHint')}</p>
      <div class="ou-copybox"><code class="grow tlc-url">${esc(fresh.url)}</code>${copyBtn(fresh.url, t('tlc.copy'))}${tv}</div>
      ${surEcran ? `<p class="small tlc-onscreen">${icon('tlcTv')}<span>${th('tlc.tvShown', { t: ctx.fmtDate(ecran.until, 'time') })}</span></p>` : ''}</div>
    <button type="button" class="iconbtn sm" data-a="tlc-hide" aria-label="${th('ui.close')}">${icon('x')}</button></div>`;
}

/** Une télécommande de la liste. */
function itemHtml(ctx, x) {
  const { th, icon } = ctx;
  const label = x.label || t('tlc.noLabel');
  const meta = [
    x.createdByName ? t('tlc.by', { name: x.createdByName }) : '',
    x.etat === 'liee' && x.lastUsedAt ? t('tlc.lastUsed', { when: ctx.fmtRel(x.lastUsedAt) }) : '',
    x.etat !== 'eteinte' ? t('tlc.untilT', { t: ctx.fmtDate(x.expiresAt, 'time') }) : '',
  ].filter(Boolean).join(' · ');
  const cut = x.etat !== 'eteinte' ? `<button type="button" class="btn sm ghost danger" data-a="tlc-cut" data-ref="${esc(x.ref)}" data-label="${esc(label)}">${icon('x')}<span>${th('tlc.cut')}</span></button>` : '';
  return `<li class="tlc-item tlc-e-${esc(x.etat)}" data-key="tlc-${esc(x.ref)}"><div class="row between wrap tlc-ih"><span class="grow"><span class="t">${esc(label)}</span> ${etatHtml(ctx, x)}<br><span class="s">${esc(meta)}</span></span>${cut}</div>
    <details class="tlc-jd"><summary>${icon('scroll')}<span>${th('tlc.journal')}</span></summary>${journalHtml(ctx, x.journal)}</details></li>`;
}

/** Corps du bloc « Télécommande du conteur ». */
export function tlcPanelBody(ctx) {
  const { th, icon } = ctx;
  const q = ctx.use(tlcKey(ctx));
  const b = q.data?.bornes || { claimMin: 15, dureeH: 12 };
  const fresh = ctx.ui.tlcNew;
  let list;
  if (q.loading) list = skelLines(2);
  else if (q.error) list = errBox(ctx, q.error);
  else {
    const items = q.data?.items || [];
    list = items.length ? `<ul class="list tlc-list">${items.map((x) => itemHtml(ctx, x)).join('')}</ul>` : `<p class="muted small" data-key="tlc-none">${th('tlc.none')}</p>`;
  }
  return `<p class="hint">${th('tlc.rules', { min: b.claimMin, h: b.dureeH })}</p>${fresh ? freshHtml(ctx, fresh, q.data?.ecran) : ''}
    <form class="stack tlc-form" data-form="tlc-new" data-key="tlc-form"><div class="row nowrap mj-add"><label class="sr" for="tlc-label">${th('tlc.label')}</label><input id="tlc-label" name="label" maxlength="60" placeholder="${th('tlc.labelPh')}" data-keep="1" autocomplete="off">
      <button type="submit" class="btn">${icon('plus')}<span>${th('tlc.create')}</span></button></div>
      <label class="check"><input type="checkbox" name="ecran" data-bind="tlcEcran"${ctx.ui.tlcEcran ? ' checked' : ''}><span>${th('tlc.onTv')}</span></label></form>${list}`;
}

const relire = (ctx) => ctx.store.invalidate(tlcKey(ctx), { exact: true });

export const tlcActions = {
  'tlc-hide': (el, ctx) => ctx.set({ tlcNew: null }),
  'tlc-tv-show': async (el, ctx) => {
    const f = ctx.ui.tlcNew;
    if (!f?.token) return;
    await ctx.api.put(ctx.path('/telecommandes/ecran'), { token: f.token }, { queue: false });
    relire(ctx);
    ctx.toast(t('tlc.tvSent'), { type: 'ok' });
  },
  'tlc-tv-hide': async (el, ctx) => {
    await ctx.api.del(ctx.path('/telecommandes/ecran'), { queue: false });
    relire(ctx);
  },
  'tlc-cut': async (el, ctx) => {
    const label = el.dataset.label || t('tlc.noLabel');
    if (!(await ctx.confirm(t('tlc.cutQ', { label }), { danger: true, ok: t('tlc.cut') }))) return;
    await ctx.api.del(ctx.path(`/telecommandes/${encodeURIComponent(el.dataset.ref)}`), { queue: false });
    if (ctx.ui.tlcNew?.ref === el.dataset.ref) ctx.set({ tlcNew: null });
    relire(ctx);
    ctx.toast(t('tlc.cutDone'), { type: 'ok' });
  },
};
export const tlcForms = {
  'tlc-new': async (form, ctx, v) => {
    const r = await ctx.api.post(tlcKey(ctx), { label: String(v.label || '').trim(), ecran: v.ecran === 'on' }, { queue: false });
    form.reset();
    relire(ctx);
    ctx.set({ tlcNew: r, tlcEcran: false });
    ctx.announce(t('tlc.ready', { t: ctx.fmtDate(r.claimUntil, 'time') }));
  },
};
