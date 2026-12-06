/* Courriels facultatifs (2.7, lot 6, A6) — interface. Sans réglage d'envoi sur le serveur (features.mail faux, ou
   GET /api/mail/status { enabled: false } avant la connexion), rien de ce qui suit n'apparaît.
   - Réglages → Profil : adresse de courriel (vérifiée par un lien, mot de passe redemandé, jamais montrée aux autres) ;
   - Réglages → Notifications : résumé de la semaine, rappels par courriel (pour qui n'a pas de notification active) ;
   - Réglages → Campagne : envoyer le lien d'invitation qui vient d'être créé à une adresse (non gardée) ;
   - Réglages → Administration : courriel d'essai à soi-même, adresse (vérifiée ou non) dans la fiche d'un compte ;
   - écran de connexion : « Mot de passe oublié ? » (écran views/oubli.js).
   Le serveur vérifie tout (routes/courriels.js) : cette interface ne fait que le refléter. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th, fmtDate } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { fieldHtml, toast, confirm, announce } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { app } from '../core/app.js';
import { skel, loadError } from './_outils.js';

export const MAIL = '/api/me/mail';
export const MAIL_STATUS = '/api/mail/status';
/** Courriels réglés sur ce serveur (compte connecté). */
export const mailOn = (ctx) => !!ctx?.features?.mail;
const sub = (title, body, key) => `<div class="sec" data-key="${key}"><h3>${title}</h3>${body}</div>`;
const isEmail = (s) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(s || '').trim());

// ------------------------------------------------------------ Réglages → Profil : adresse
/** Adresse du membre : état (vérifiée, en attente), saisie avec le mot de passe, renvoyer, retirer. '' sans courriels. */
export function mailAddressBlock(ctx) {
  if (!mailOn(ctx)) return '';
  const q = ctx.use(MAIL);
  let body;
  if (q.loading) body = skel(2);
  else if (q.error) body = loadError(q.error, MAIL);
  else {
    const m = q.data || {};
    const editing = !m.email || !m.verified || ctx.ui.mailEdit;
    const state = m.email
      ? `<p class="ml-addr" data-key="ml-addr">${icon('mail')} <b>${esc(m.email)}</b> ${m.verified ? `<span class="pill ok">${icon('check')}${th('mail.addr.verified')}</span>` : `<span class="pill warn">${th('mail.addr.unverified')}</span>`}</p>`
      : `<p class="muted" data-key="ml-addr">${th('mail.addr.none')}</p>`;
    const pending = m.pending ? `<div class="banner ok" role="status" data-key="ml-pend">${icon('mail')}<div class="grow"><p>${th('mail.addr.pending', { email: m.pending.email, date: fmtDate(m.pending.expiresAt, 'datetime') })}</p>
      <button type="button" class="btn sm" data-a="mail-resend">${icon('refresh')}<span>${th('mail.addr.resend')}</span></button></div></div>` : '';
    const verifyOld = m.email && !m.verified && !m.pending ? `<div class="row"><button type="button" class="btn sm" data-a="mail-resend">${icon('mail')}<span>${th('mail.addr.verifyNow')}</span></button></div>` : '';
    const form = editing ? `<form class="form" data-form="mail-address" data-key="f-mail" novalidate>
        ${fieldHtml({ id: 'mailEmail', label: t('mail.addr.email'), type: 'email', autocomplete: 'email', maxlength: 200, required: true, value: m.pending?.email || (m.verified ? '' : m.email || '') })}
        ${fieldHtml({ id: 'mailPw', label: t('mail.addr.password'), type: 'password', autocomplete: 'current-password', required: true, maxlength: 200, hint: t('mail.addr.passwordHint'), keep: false })}
        <div class="form-err full" role="alert" data-key="ml-err">${esc(ctx.ui.mailError || '')}</div>
        <div class="row full"><button type="submit" class="btn primary"${ctx.ui.mailBusy ? ' disabled aria-busy="true"' : ''}>${icon('mail')}<span>${th('mail.addr.save')}</span></button>
        ${ctx.ui.mailEdit ? `<button type="button" class="btn ghost" data-a="mail-edit" data-on="0">${th('ui.cancel')}</button>` : ''}</div></form>`
      : `<div class="row"><button type="button" class="btn" data-a="mail-edit" data-on="1">${icon('edit')}<span>${th('mail.addr.change')}</span></button></div>`;
    const remove = m.email || m.pending ? `<div class="row"><button type="button" class="btn sm ghost danger" data-a="mail-remove">${icon('trash')}<span>${th('mail.addr.remove')}</span></button></div>` : '';
    body = `${state}${pending}${verifyOld}${form}${remove}`;
  }
  return sub(`${icon('mail')} ${th('mail.addr.title')}`, `<p class="hint">${th('mail.addr.hint')}</p>${body}`, 'p-mail');
}

// ------------------------------------------------------------ Réglages → Notifications : par courriel
/** Résumé de la semaine et rappels par courriel ; désactivés sans adresse vérifiée. '' sans courriels. */
export function mailPrefsBlock(ctx) {
  if (!mailOn(ctx)) return '';
  const q = ctx.use(MAIL);
  let body;
  if (q.loading) body = skel(2);
  else if (q.error) body = loadError(q.error, MAIL);
  else {
    const m = q.data || {};
    const off = !m.verified;
    const box = (k, on, label, hint) => `<label class="check" data-key="mlp-${k}"><input type="checkbox" data-a="mail-pref" data-k="${k}"${on ? ' checked' : ''}${off ? ' disabled' : ''}><span>${th(label)}<small>${th(hint)}</small></span></label>`;
    body = `${off ? `<p class="hint" data-key="mlp-need">${icon('lock')} ${th('mail.prefs.needAddr')} <button type="button" class="btn sm ghost" data-a="ou-sec" data-id="profil">${th('mail.prefs.goProfile')}</button></p>` : ''}
      <div class="ou-checks">${box('digest', m.digest, 'mail.prefs.digest', 'mail.prefs.digestHint')}${box('reminders', m.reminders, 'mail.prefs.reminders', 'mail.prefs.remindersHint')}</div>
      ${m.reminders && m.push ? `<p class="hint small" data-key="mlp-push">${icon('check')} ${th('mail.prefs.pushOn')}</p>` : ''}`;
  }
  return sub(`${icon('mail')} ${th('mail.prefs.title')}`, `<p class="hint">${th('mail.prefs.hint')}</p>${body}`, 'n-mail');
}

// ------------------------------------------------------------ Réglages → Campagne : invitation par courriel
/** Sous le lien d'invitation qui vient d'être créé (le client en a le jeton) : l'envoyer à une adresse. */
export function inviteMailForm(ctx, fresh) {
  if (!mailOn(ctx) || !fresh?.token) return '';
  return `<form class="form ml-inv" data-form="mail-invite" data-key="f-mail-inv" data-token="${esc(fresh.token)}" novalidate>
      <p class="full"><b>${icon('mail')} ${th('mail.inv.title')}</b></p>
      ${fieldHtml({ id: 'invMail', label: t('mail.inv.email'), type: 'email', autocomplete: 'off', maxlength: 200, required: true })}
      ${fieldHtml({ id: 'invMailNote', label: t('mail.inv.message'), maxlength: 300, placeholder: t('mail.inv.messagePh') })}
      <p class="hint full">${th('mail.inv.hint')}</p>
      <div class="row full"><button type="submit" class="btn"${ctx.ui.invMailBusy ? ' disabled aria-busy="true"' : ''}>${icon('send')}<span>${th('mail.inv.send')}</span></button></div></form>`;
}

// ------------------------------------------------------------ Réglages → Administration
/** Courriel d'essai à soi-même (adresse vérifiée, ou celle en cours de vérification). */
export function mailTestBlock(ctx) {
  if (!mailOn(ctx) || !ctx.me?.isAdmin) return '';
  const q = ctx.use(MAIL);
  const m = q.data || {};
  const to = m.verified ? m.email : m.pending?.email || null;
  const busy = !!ctx.ui.mailTestBusy;
  return `<div class="ml-test" data-key="ml-test"><h4 class="ou-h4">${icon('mail')} ${th('mail.test.title')}</h4>
    ${to ? `<p class="hint">${th('mail.test.hint', { email: to })}</p><div class="row"><button type="button" class="btn" data-a="mail-test" data-to="${esc(to)}"${busy ? ' disabled aria-busy="true"' : ''}>${icon('send')}<span>${th(busy ? 'mail.test.busy' : 'mail.test.send')}</span></button></div>`
      : `<p class="hint">${th('mail.test.noAddr')} <button type="button" class="btn sm ghost" data-a="ou-sec" data-id="profil">${th('mail.prefs.goProfile')}</button></p>`}</div>`;
}
/** Adresse d'un compte dans l'administration (l'administrateur la voit, vérifiée ou non). */
export function adminEmailFact(ctx, u) {
  if (!u?.email) return '';
  return t('mail.adm.email', { email: u.email, state: t(u.emailVerified ? 'mail.adm.verified' : 'mail.adm.unverified') });
}

// ------------------------------------------------------------ écran de connexion
/** « Mot de passe oublié ? » sous le formulaire de connexion, si les courriels sont réglés. */
export function forgotLink(ctx) {
  const q = ctx.use(MAIL_STATUS, { ttl: 10 * 60 * 1000 });
  if (!q.data?.enabled) return '';
  return `<p class="center ml-forgot" data-key="ml-forgot"><a class="btn ghost onbg" href="#/oubli">${icon('key')}<span>${th('mail.forgot.link')}</span></a></p>`;
}

// ------------------------------------------------------------ actions et formulaires
const refresh = (data) => { if (data) store.set(MAIL, data); else store.invalidate(MAIL, { exact: true }); };

registerGlobalActions({
  'mail-edit': (el, ctx) => ctx.set({ mailEdit: el.dataset.on === '1', mailError: '' }),
  'mail-resend': async () => {
    const res = await api.post(`${MAIL}/resend`, {}, { queue: false });
    refresh(res);
    toast(t('mail.addr.sent', { email: res.pending?.email || res.email || '' }), { type: 'ok' });
  },
  'mail-remove': async () => {
    if (!(await confirm(t('mail.addr.removeQ'), { danger: true, ok: t('mail.addr.remove') }))) return;
    refresh(await api.del(`${MAIL}/address`, { queue: false }));
    toast(t('mail.addr.removed'), { type: 'ok' });
  },
  'mail-pref': async (el) => {
    const prev = store.get(MAIL);
    try {
      refresh(await api.patch(`${MAIL}/prefs`, { [el.dataset.k]: el.checked }, { queue: false }));
      toast(t('mail.prefs.saved'), { type: 'ok' });
    } catch (e) { if (prev) store.set(MAIL, prev); throw e; }
  },
  'mail-test': async (el, ctx) => {
    const to = el.dataset.to || '';
    if (!(await confirm(t('mail.test.q', { email: to }), { ok: t('mail.test.send') }))) return;
    ctx.set({ mailTestBusy: true });
    try {
      const res = await api.post('/api/admin/mail/test', { confirm: true }, { queue: false });
      toast(t('mail.test.ok', { email: res.to || to }), { type: 'ok' });
    } finally {
      ctx.ui.mailTestBusy = false;
      store.invalidate('/api/admin/audit');
      app.render();
    }
  },
});

/** Formulaires (branchés dans la vue des réglages). */
export const mailForms = {
  async 'mail-address'(form, ctx, v) {
    const email = String(v.mailEmail || '').trim();
    const password = String(v.mailPw || '');
    const err = (key, field) => { ctx.set({ mailError: t(key) }); document.getElementById(`f-${field}`)?.focus(); };
    if (!isEmail(email)) return err('mail.addr.bad', 'mailEmail');
    if (!password) return err('mail.addr.needPw', 'mailPw');
    ctx.set({ mailBusy: true, mailError: '' });
    try {
      const res = await api.post(`${MAIL}/address`, { email, password }, { queue: false });
      refresh(res);
      ctx.ui.mailEdit = false;
      const msg = res.verified && !res.pending ? t('mail.addr.same') : t('mail.addr.sent', { email });
      toast(msg, { type: 'ok' });
      announce(msg);
    } catch (e) {
      ctx.ui.mailError = e.message;
      const pw = document.getElementById('f-mailPw');
      if (pw) { pw.value = ''; pw.focus(); }
    } finally { ctx.ui.mailBusy = false; app.render(); }
  },
  async 'mail-invite'(form, ctx, v) {
    const email = String(v.invMail || '').trim();
    if (!isEmail(email)) { toast(t('mail.addr.bad'), { type: 'warn' }); document.getElementById('f-invMail')?.focus(); return; }
    ctx.set({ invMailBusy: true });
    try {
      await api.post(ctx.path('/invites/send'), { token: form.dataset.token, email, message: String(v.invMailNote || '').trim() }, { queue: false });
      form.reset();
      const msg = t('mail.inv.sent', { email });
      toast(msg, { type: 'ok' });
      announce(msg);
    } finally { ctx.ui.invMailBusy = false; app.render(); }
  },
};
