/* Lien de réinitialisation du mot de passe créé par un administrateur : #/reset/<jeton>.
   Un champ « nouveau mot de passe » (et sa confirmation) ; à l'envoi, toutes les connexions du compte sont coupées
   (site et connecteur Claude) et cet appareil est connecté. Lien à usage unique. 2.7 (A4) : un compte protégé par la
   double authentification la garde ; après le nouveau mot de passe, le code (ou la clé d'accès) est demandé. */
import { fieldHtml } from '../core/dom.js';
import { signedIn, acceptMe } from '../core/app.js';
import { langSeg, authHead } from './_entree.js';
import { stepHtml, stepHandlers, METHODS } from './_double-auth-connexion.js';

/** Session ouverte (directement, ou après le code de la double authentification). */
async function done(ctx, res) {
  ctx.ui.step = null; ctx.ui.busy = false; ctx.ui.error = '';
  try { acceptMe(await ctx.api.get('/api/me', { noAuthRedirect: true })); } catch (e) { /* plus tard */ }
  await signedIn(res.user);
  ctx.toast(ctx.t('adm.reset.done'), { type: 'ok' });
}
// « Recommencer » : le lien a déjà servi (mot de passe changé) ; la connexion normale prend le relais
const step = stepHandlers({ done, restart: (ctx) => { ctx.ui.step = null; ctx.ui.error = ''; ctx.go('#/login', { replace: true }); } });

// 4.0 (poids-3) : écran public secondaire chargé à la demande (hors du socle : squelette bref à la première ouverture)
export const lazy = { id: 'reset', scope: 'global', auth: false, layout: 'bare', title: 'adm.reset.title' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, t } = ctx;
    const token = ctx.route.id || '';
    const q = ctx.use(`/api/reset/${encodeURIComponent(token)}`, { ttl: 60000 });
    const ui = ctx.ui;
    // 2.7 (A4) : mot de passe changé, code de la double authentification demandé (le lien n'est plus valable)
    if (ui.step) {
      const m = ctx.api.mock.enabled ? {} : ctx.use(METHODS, { ttl: 600000 }).data || {};
      return `<div class="auth">${authHead(ctx.theme, t('adm.reset.title'), t('mfa.resetStep'))}${stepHtml(ctx, ui.step, { rpId: m.rpId, busy: ui.busy, error: ui.error })}<div class="auth-f">${langSeg()}</div></div>`;
    }
    if (q.loading) return `<div class="auth">${authHead(ctx.theme, t('adm.reset.title'), '')}<div class="card"><span class="skel"></span><span class="skel" style="width:60%"></span></div></div>`;
    if (q.error) {
      return `<div class="auth">${authHead(ctx.theme, t('adm.reset.title'), '')}<div class="card empty" data-key="reset-bad"><p>${th('adm.reset.invalid')}</p><a class="btn primary" href="#/login">${th('auth.signIn')}</a></div></div>`;
    }
    const r = q.data || {};
    return `<div class="auth">${authHead(ctx.theme, t('adm.reset.title'), t('adm.reset.for', { name: r.displayName || '', user: r.username || '' }))}
      <form class="card form one" data-form="reset-pw" novalidate data-key="reset-form" aria-labelledby="reset-h">
        <h2 id="reset-h">${th('adm.reset.choose')}</h2>
        <input type="text" name="username" value="${esc(r.username || '')}" autocomplete="username" hidden readonly>
        ${fieldHtml({ id: 'resetPw', label: t('outils.pw.next'), type: 'password', hint: t('invite.passwordHint'), required: true, autocomplete: 'new-password', minlength: 8, maxlength: 200, autofocus: true })}
        ${fieldHtml({ id: 'resetPw2', label: t('outils.pw.confirm'), type: 'password', required: true, autocomplete: 'new-password', minlength: 8, maxlength: 200 })}
        <div class="form-err" role="alert" data-key="err">${esc(ui.error || '')}</div>
        <p class="hint">${th('adm.reset.effect')}</p>
        <button type="submit" class="btn primary lg block"${ui.busy ? ' disabled aria-busy="true"' : ''}>${th(ui.busy ? 'adm.reset.busy' : 'adm.reset.go')}</button>
      </form>
      <div class="auth-f">${langSeg()}</div></div>`;
  },
  actions: { ...step.actions },
  forms: {
    ...step.forms,
    async 'reset-pw'(form, ctx, v) {
      const err = (msg, field) => { ctx.set({ error: msg }); if (field) document.getElementById('f-' + field)?.focus(); };
      const pw = String(v.resetPw || '');
      if (pw.length < 8) return err(ctx.t('invite.passwordHint'), 'resetPw');
      if (pw !== String(v.resetPw2 || '')) return err(ctx.t('outils.pw.mismatch'), 'resetPw2');
      ctx.set({ busy: true, error: '' });
      try {
        const res = await ctx.api.post(`/api/reset/${encodeURIComponent(ctx.route.id || '')}`, { password: pw }, { queue: false, noAuthRedirect: true });
        ctx.ui.busy = false;
        if (res.mfa) { ctx.toast(ctx.t('mfa.resetSaved'), { type: 'ok' }); ctx.set({ step: { ...res.mfa, backup: false }, error: '' }); setTimeout(() => document.getElementById('f-mfaCode')?.focus(), 30); return; }
        await done(ctx, res);
      } catch (e) {
        err(e.offline ? ctx.t('api.err.offline') : e.message);
        ctx.ui.busy = false; ctx.render();
      }
    },
  },
};
