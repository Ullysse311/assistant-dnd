/* Invitation par QR code (2.8, A11) : le MJ montre un grand QR code à la table, le nouveau joueur le scanne avec
   l'appareil photo de son téléphone, crée son compte (#/invite/<jeton>) puis son personnage (accueil en quatre étapes).
   - Réglages → Membres : « Montrer le QR code » sur l'invitation qui vient d'être créée (le lien en clair n'existe
     qu'à ce moment : le serveur ne garde que son empreinte). Feuille plein écran, QR code noir sur blanc (shared/qr.js,
     sans dépendance), lien en clair, rôle et date d'expiration.
   - « Sur l'écran de table » (MJ) : le jeton part au serveur, qui le garde en mémoire 15 minutes au plus et le retire
     dès que le lien sert, est révoqué ou expire (services/display.js) ; l'écran de table ne le montre jamais sans ce
     geste. L'écran du MJ dit quand un QR code y est affiché, avec « Retirer ».
   Une invitation sert une seule fois : il n'existe pas d'invitation « à usage multiple ». Fichier « _ » : pas une vue. */
import { esc } from '../core/util.js';
import { t, th, fmtDate } from '../core/i18n.js';
import { sheet, toast } from '../core/dom.js';
import { icon, P } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { qrSvg } from '../../../shared/qr.js';
import { POLL_ICONS } from './_sondage-logic.js';
import { commeMj } from './_table-joueurs.js'; // 4.3 : un organisateur l'envoie aussi à son écran de table

Object.assign(P, POLL_ICONS);

/** Clé de l'état « QR code sur l'écran de table » (MJ). */
export const tvInviteKey = (ctx) => ctx.path('/display/invite');
const timeOf = (iso) => fmtDate(iso, 'time');

/** Plein écran du document (la feuille reste au-dessus) ; repli silencieux s'il n'est pas permis. */
const fullOn = () => !!(typeof document !== 'undefined' && document.fullscreenElement);
function toggleFull() {
  try { if (fullOn()) document.exitFullscreen?.().catch(() => {}); else document.documentElement.requestFullscreen?.().catch(() => {}); } catch (e) { /* refusé */ }
}

/**
 * Feuille « QR code » d'une invitation fraîche : inv = { token, ref, url, role, expiresAt } (réponse de POST …/invites).
 */
export function openInviteQr(ctx, inv) {
  if (!inv?.url) return null;
  const gm = commeMj(ctx, 'ecran');
  let qr = '';
  try { qr = qrSvg(inv.url, { label: t('iq.qrLabel') }); } catch (e) { qr = ''; }
  const body = `<div class="iq-wrap" data-key="iq">
    <p class="iq-scan">${th('iq.scan')}</p>
    <div class="iq-qr" data-iq-qr>${qr}</div>
    <p class="iq-url"><code>${esc(inv.url)}</code></p>
    <p class="iq-meta"><span class="pill">${th('iq.role', { role: t('role.' + inv.role) })}</span> <span>${th('iq.expires', { date: fmtDate(inv.expiresAt, 'medium') })}</span></p>
    <p class="hint">${th('iq.single')}</p>
    ${gm ? `<p class="small iq-tvstate" data-iq-state role="status">${th('iq.tvHint')}</p>` : ''}</div>`;
  const canFull = typeof document !== 'undefined' && document.fullscreenEnabled;
  const foot = `${gm ? `<button type="button" class="btn" data-iq-tv aria-pressed="false">${icon('spScreen')}<span>${th('iq.tv')}</span></button>` : ''}
    ${canFull ? `<button type="button" class="btn ghost" data-iq-full aria-pressed="false">${icon('layout')}<span>${th('iq.full')}</span></button>` : ''}
    <button type="button" class="btn primary" data-close>${th('ui.close')}</button>`;
  let off = null;
  const s = sheet({
    title: `${icon('plQr')} ${th('iq.title', { name: ctx.campaign?.name || '' })}`, body, foot, cls: 'iq-sheet full',
    onClose: () => { off?.(); if (fullOn()) toggleFull(); },
  });
  const tvBtn = s.el.querySelector('[data-iq-tv]');
  const stateEl = s.el.querySelector('[data-iq-state]');
  const showState = (st) => {
    if (!tvBtn) return;
    const on = !!st?.shown && (!st.ref || st.ref === inv.ref);
    tvBtn.setAttribute('aria-pressed', String(on));
    tvBtn.classList.toggle('primary', on);
    tvBtn.querySelector('span').textContent = t(on ? 'iq.tvOff' : 'iq.tv');
    if (stateEl) stateEl.textContent = on ? t('iq.tvOn', { t: timeOf(st.until) }) : t('iq.tvHint');
  };
  // le lien a servi (nouveau membre) : le QR code laisse la place à « crée une autre invitation »
  const used = () => {
    const box = s.el.querySelector('[data-iq-qr]');
    if (box) box.outerHTML = `<div class="banner ok iq-used" role="status">${icon('check')}<span>${th('iq.used')}</span></div>`;
    s.el.querySelectorAll('.iq-scan, .iq-url').forEach((e) => e.remove());
    tvBtn?.remove();
    stateEl?.remove();
  };
  if (gm) {
    ctx.api.get(tvInviteKey(ctx)).then(showState).catch(() => {});
    tvBtn.onclick = async () => {
      const on = tvBtn.getAttribute('aria-pressed') === 'true';
      tvBtn.disabled = true;
      try {
        const st = on ? await ctx.api.del(tvInviteKey(ctx), { queue: false }) : await ctx.api.put(tvInviteKey(ctx), { token: inv.token }, { queue: false });
        showState(st);
        store.set(tvInviteKey(ctx), st);
        toast(on ? t('iq.tvHidden') : t('iq.tvOn', { t: timeOf(st.until) }), { type: 'ok' });
      } catch (e) {
        if (stateEl) stateEl.textContent = e.message;
        if (e.status === 404) used();
      } finally { tvBtn.disabled = false; }
    };
  }
  const fullBtn = s.el.querySelector('[data-iq-full]');
  fullBtn?.addEventListener('click', () => { toggleFull(); setTimeout(() => fullBtn.setAttribute('aria-pressed', String(fullOn())), 250); });
  // un nouveau membre arrive (invitation acceptée) : est-ce ce lien ?
  const cid = ctx.cid;
  off = api.events.on(async (evt) => {
    if (!evt || evt.cid !== cid || evt.kind !== 'member' || evt.action !== 'created') return;
    try {
      const list = (await store.fetch(`/api/campaigns/${cid}/invites`, { force: true }))?.items || [];
      if (list.find((i) => i.ref === inv.ref)?.usedAt) used();
    } catch (e) { /* hors ligne : rien */ }
  });
  return s;
}

/** Écran du MJ, panneau « Écran de table » : un QR code d'invitation y est-il affiché ? ('' sinon) */
export function tvInviteLine(ctx) {
  const q = ctx.use(tvInviteKey(ctx), { ttl: 60000 });
  const st = q.data;
  if (!st?.shown) return '';
  return `<div class="banner iq-gm" data-key="iq-gm" role="status">${icon('plQr')}<span class="grow">${th('iq.gmState', { t: timeOf(st.until) })}</span>
    <button type="button" class="btn sm ghost" data-a="iq-tv-hide">${icon('x')}<span>${th('iq.tvOff')}</span></button></div>`;
}

registerGlobalActions({
  // Réglages → Membres : l'invitation qui vient d'être créée (ctx.ui.newInvite)
  'iq-show': (el, ctx) => openInviteQr(ctx, ctx.ui.newInvite),
  'iq-tv-hide': async (el, ctx) => {
    el.disabled = true;
    try {
      const st = await ctx.api.del(tvInviteKey(ctx), { queue: false });
      store.set(tvInviteKey(ctx), st);
      toast(t('iq.tvHidden'), { type: 'ok' });
    } finally { if (el.isConnected) el.disabled = false; }
  },
});

// QR code montré, retiré, lien utilisé : l'état se relit (écran du MJ)
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  if (evt.kind === 'tv' || (evt.kind === 'member' && evt.action === 'created')) store.invalidate(`/api/campaigns/${evt.cid}/display/invite`, { exact: true });
});
