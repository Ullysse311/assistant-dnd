/* Double authentification à activer (2.7, A4) : #/double-auth. L'administrateur l'a rendue obligatoire pour les
   administrateurs ou pour les MJ ; un compte concerné qui ne l'a pas encore n'a accès qu'à cet écran (le serveur
   refuse le reste : services/mfa.js gate) jusqu'à l'activation, et peut toujours se déconnecter. Aussi ouvert depuis
   la page d'autorisation du connecteur Claude. */
import { signOut, acceptMe } from '../core/app.js';
import { setMe } from '../core/prefs.js';
import { langSeg, authHead } from './_shared.js';
import { mfaBody, mfaForms, MFA, codesShown } from './_double-auth.js';

export default {
  id: 'double-auth', scope: 'global', layout: 'bare', title: 'mfa.force.title',
  onEnter(ctx) { ctx.store.invalidate(MFA, { exact: true }); },
  render(ctx) {
    const { th, t, icon } = ctx;
    const s = ctx.store.get(MFA);
    const must = s ? s.mustEnroll : !!ctx.me?.mfa?.mustEnroll;
    // « Continuer » une fois la double authentification active et les codes de secours notés
    const free = !!s && !must && !codesShown();
    const intro = must ? th('mfa.force.intro') : s?.enabled ? th('mfa.force.already') : th('mfa.force.optional');
    return `<div class="auth mfa-force">${authHead(ctx.theme, t('mfa.force.title'), ctx.me ? t('mfa.force.for', { name: ctx.me.displayName || ctx.me.username }) : '')}
      <section class="card stack" data-key="mfa-force" aria-labelledby="mfa-force-h">
        <h2 id="mfa-force-h">${icon('shield')} ${th('mfa.force.h')}</h2>
        <p>${intro}</p>
        ${mfaBody(ctx, { forced: true })}
        <div class="row wrap mfa-force-f">
          ${free ? `<button type="button" class="btn primary" data-a="mfa-force-continue">${icon('check')}<span>${th('mfa.force.continue')}</span></button>` : ''}
          <button type="button" class="btn ghost" data-a="mfa-force-logout">${icon('logout')}<span>${th('auth.logout')}</span></button>
        </div>
      </section>
      <div class="auth-f">${langSeg()}</div></div>`;
  },
  actions: {
    'mfa-force-logout': () => signOut(),
    async 'mfa-force-continue'(el, ctx) {
      try { const r = await ctx.api.get('/api/me'); acceptMe(r); if (r?.user) setMe(r.user); } catch { /* la suite le redira */ }
      ctx.go('#/', { replace: true });
    },
  },
  forms: { ...mfaForms },
};
