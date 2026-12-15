/* Écran de connexion (identifiant + mot de passe). 2.7 (A4) : si la double authentification est active, un 2e temps
   demande le code de l'appli, un code de secours ou la clé d'accès (views/_double-auth.js) ; « Se connecter avec une
   clé d'accès » ouvre la session sans identifiant ni mot de passe. #/login?authorize=… : connexion demandée par la page
   d'autorisation du connecteur Claude, qui reprend ensuite (/authorize avec les mêmes paramètres). */
import { fieldHtml } from '../core/dom.js';
import { signedIn, acceptMe } from '../core/app.js';
import { langSeg, authHead } from './_entree.js';
import { stepHtml, stepHandlers, passkeySignIn, passkeyReady, METHODS } from './_double-auth-connexion.js';
import { authorizeTarget } from './_double-auth-logic.js';
import { motionLevel } from '../core/theme.js';

/** 3.2 (lot 9, VP10) : connexion mise en scène, le livre s'ouvre (la carte de connexion pivote sur sa reliure, moins de
 * 0,5 s, puis l'appli) ; rien avec les animations réduites ou coupées. window.__gdgLivre dit ce qui s'est joué. */
async function ouvrirLivre() {
  const el = document.querySelector('.auth form[data-form="login"], .auth .card');
  const plein = motionLevel() === 'normal' && el && typeof el.animate === 'function';
  window.__gdgLivre = { mode: plein ? 'ouvert' : 'fixe', at: Date.now() };
  if (!plein) return;
  const a = el.animate([
    { transform: 'perspective(1400px) rotateY(0deg)', transformOrigin: '0 50%', opacity: 1 },
    { transform: 'perspective(1400px) rotateY(-78deg)', transformOrigin: '0 50%', opacity: 0 },
  ], { duration: 420, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
  await Promise.race([a.finished.catch(() => {}), new Promise((ok) => setTimeout(ok, 480))]);
}

/** Session ouverte : retour au connecteur Claude, sinon l'appli (campagne, écran demandé). */
async function done(ctx, res) {
  const back = authorizeTarget(ctx.route.params.get('authorize'));
  ctx.ui.step = null; ctx.ui.busy = false; ctx.ui.error = '';
  if (back) { location.assign(back); return; }
  await ouvrirLivre();
  try { acceptMe(await ctx.api.get('/api/me', { noAuthRedirect: true })); } catch (e) { /* la liste des campagnes se chargera plus tard */ }
  await signedIn(res.user, { next: ctx.route.params.get('next') });
}
/** Méthodes de connexion du serveur (clés d'accès) ; rien en mode démo. */
const methods = (ctx) => (ctx.api.mock.enabled ? {} : ctx.use(METHODS, { ttl: 600000 }).data || {});
const step = stepHandlers({
  done,
  restart: (ctx) => { ctx.set({ step: null, error: '', busy: false }); setTimeout(() => document.getElementById('f-username')?.focus(), 30); },
});
import { forgotLink } from './_courriel-oubli.js';
import { enteteInstance, pageAccueil } from './_instance.js';

export default {
  id: 'login', scope: 'global', auth: false, layout: 'bare', title: 'auth.login',
  /** Déjà connecté (core/app.js) : une demande du connecteur Claude reprend tout de suite ; vrai si l'on s'en charge. */
  whenSignedIn(r) {
    const back = authorizeTarget(r.params.get('authorize'));
    if (back) location.assign(back);
    return !!back;
  },
  render(ctx) {
    const { th, esc, t, icon } = ctx;
    const ui = ctx.ui;
    const m = methods(ctx);
    const fromClaude = !!authorizeTarget(ctx.route.params.get('authorize'));
    // 3.2 (AD10) : nom, emblème et couleurs de l'instance quand l'administrateur les a réglés
    const head = enteteInstance(ctx, t(fromClaude ? 'mfa.fromClaude' : 'auth.tagline'), authHead(ctx.theme, t('app.name'), t(fromClaude ? 'mfa.fromClaude' : 'auth.tagline')));
    if (ui.step) return `<div class="auth">${head}${stepHtml(ctx, ui.step, { rpId: m.rpId, busy: ui.busy, error: ui.error })}<div class="auth-f">${langSeg()}</div></div>`;
    const pk = m.passkeys && passkeyReady(m.rpId);
    return `<div class="auth">${head}
      <form class="card form one" data-form="login" novalidate data-key="login-form" aria-labelledby="login-h">
        <h2 id="login-h">${th('auth.login')}</h2>
        ${fieldHtml({ id: 'username', label: t('auth.username'), autocomplete: 'username', required: true, autofocus: true, maxlength: 64 })}
        ${fieldHtml({ id: 'password', label: t('auth.password'), type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 })}
        <div class="form-err" role="alert" data-key="err">${esc(ui.error || '')}</div>
        <button type="submit" class="btn primary lg block"${ui.busy ? ' disabled aria-busy="true"' : ''}>${th(ui.busy ? 'auth.signingIn' : 'auth.signIn')}</button>
        ${pk ? `<p class="mfa-or" aria-hidden="true"><span>${th('mfa.or')}</span></p><button type="button" class="btn lg block" data-a="login-passkey" data-key="login-pk">${icon('key')}<span>${th('mfa.pk.signIn')}</span></button>` : ''}
        ${ctx.api.mock.enabled ? `<p class="hint">${th('auth.demoHint', { password: ctx.api.mock.password })}</p>` : ''}
      </form>
      ${forgotLink(ctx)}
      ${pageAccueil(ctx)}
      <p class="center small" style="color:var(--bg-muted)">${th('auth.noAccount')}</p>
      <div class="auth-f">${langSeg()}</div></div>`;
  },
  actions: {
    ...step.actions,
    /** Connexion par clé d'accès seule (clé résidente : le navigateur propose les comptes de ce site). */
    async 'login-passkey'(el, ctx) {
      ctx.set({ error: '' });
      try {
        const res = await passkeySignIn();
        if (res) await done(ctx, res);
      } catch (e) { ctx.set({ error: e.offline ? ctx.t('api.err.offline') : e.message }); }
    },
  },
  forms: {
    ...step.forms,
    async login(form, ctx, v) {
      const username = String(v.username || '').trim();
      const password = String(v.password || '');
      if (!username || !password) { ctx.set({ error: ctx.t('auth.fillBoth') }); form.querySelector(username ? '#f-password' : '#f-username')?.focus(); return; }
      ctx.set({ busy: true, error: '' });
      try {
        const res = await ctx.api.post('/api/auth/login', { username, password }, { queue: false, noAuthRedirect: true });
        ctx.ui.busy = false;
        // 2.7 (A4) : double authentification active → 2e temps (aucune session encore)
        if (res.mfa) { ctx.set({ step: { ...res.mfa, backup: false }, error: '' }); setTimeout(() => document.getElementById('f-mfaCode')?.focus(), 30); return; }
        await done(ctx, res);
      } catch (e) {
        ctx.set({ busy: false, error: e.offline ? ctx.t('api.err.offline') : e.status === 401 ? ctx.t('auth.badCredentials') : e.message });
        const pw = document.getElementById('f-password');
        if (pw) { pw.value = ''; pw.focus(); }
      }
    },
  },
};
