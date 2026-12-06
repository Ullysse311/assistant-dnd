/* Écran de connexion (identifiant + mot de passe). */
import { fieldHtml } from '../core/dom.js';
import { signedIn, acceptMe } from '../core/app.js';
import { langSeg, authHead } from './_shared.js';
import { forgotLink } from './_courriels.js';

export default {
  id: 'login', scope: 'global', auth: false, layout: 'bare', title: 'auth.login',
  render(ctx) {
    const { th, esc, t } = ctx;
    const ui = ctx.ui;
    return `<div class="auth">${authHead(ctx.theme, t('app.name'), t('auth.tagline'))}
      <form class="card form one" data-form="login" novalidate data-key="login-form" aria-labelledby="login-h">
        <h2 id="login-h">${th('auth.login')}</h2>
        ${fieldHtml({ id: 'username', label: t('auth.username'), autocomplete: 'username', required: true, autofocus: true, maxlength: 64 })}
        ${fieldHtml({ id: 'password', label: t('auth.password'), type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 })}
        <div class="form-err" role="alert" data-key="err">${esc(ui.error || '')}</div>
        <button type="submit" class="btn primary lg block"${ui.busy ? ' disabled aria-busy="true"' : ''}>${th(ui.busy ? 'auth.signingIn' : 'auth.signIn')}</button>
        ${ctx.api.mock.enabled ? `<p class="hint">${th('auth.demoHint', { password: ctx.api.mock.password })}</p>` : ''}
      </form>
      ${forgotLink(ctx)}
      <p class="center small" style="color:var(--bg-muted)">${th('auth.noAccount')}</p>
      <div class="auth-f">${langSeg()}</div></div>`;
  },
  forms: {
    async login(form, ctx, v) {
      const username = String(v.username || '').trim();
      const password = String(v.password || '');
      if (!username || !password) { ctx.set({ error: ctx.t('auth.fillBoth') }); form.querySelector(username ? '#f-password' : '#f-username')?.focus(); return; }
      ctx.set({ busy: true, error: '' });
      try {
        const res = await ctx.api.post('/api/auth/login', { username, password }, { queue: false, noAuthRedirect: true });
        ctx.ui.busy = false;
        try { acceptMe(await ctx.api.get('/api/me', { noAuthRedirect: true })); } catch (e) { /* la liste des campagnes se chargera plus tard */ }
        await signedIn(res.user, { next: ctx.route.params.get('next') });
      } catch (e) {
        ctx.set({ busy: false, error: e.offline ? ctx.t('api.err.offline') : e.status === 401 ? ctx.t('auth.badCredentials') : e.message });
        const pw = document.getElementById('f-password');
        if (pw) { pw.value = ''; pw.focus(); }
      }
    },
  },
};
