/* Mot de passe oublié (2.7, A6) : #/oubli, écran public. Identifiant ou adresse vérifiée → POST /api/auth/forgot ;
   la réponse est la même que le compte existe ou non (le serveur le garantit) : l'écran dit seulement « si un compte
   correspond, un lien vient de partir ». Le lien reçu mène à la page existante #/reset/<jeton>.
   Sans courriels réglés sur le serveur : l'écran le dit et renvoie vers l'administrateur. */
import { fieldHtml } from '../core/dom.js';
import { langSeg, authHead } from './_shared.js';
import { MAIL_STATUS } from './_courriel-oubli.js';

// 4.0 (poids-3) : écran public secondaire chargé à la demande (hors du socle : squelette bref à la première ouverture)
export const lazy = { id: 'oubli', scope: 'global', auth: false, layout: 'bare', title: 'mail.forgot.title' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, t, icon } = ctx;
    const ui = ctx.ui;
    const q = ctx.use(MAIL_STATUS, { ttl: 10 * 60 * 1000 });
    const back = `<p class="center"><a class="btn ghost onbg" href="#/login">${icon('chevl')}<span>${th('mail.forgot.back')}</span></a></p>`;
    const head = authHead(ctx.theme, t('mail.forgot.title'), t('mail.forgot.sub'));
    if (q.loading) return `<div class="auth">${head}<div class="card"><span class="skel"></span><span class="skel" style="width:60%"></span></div></div>`;
    if (!q.data?.enabled) return `<div class="auth">${head}<div class="card one" data-key="forgot-off"><p>${th('mail.forgot.off')}</p></div>${back}<div class="auth-f">${langSeg()}</div></div>`;
    const body = ui.done
      ? `<div class="card one ml-done" role="status" data-key="forgot-done"><p>${icon('mail')} ${th('mail.forgot.done')}</p><p class="hint">${th('mail.forgot.noAddr')}</p></div>`
      : `<form class="card form one" data-form="forgot" novalidate data-key="forgot-form" aria-labelledby="forgot-h">
        <h2 id="forgot-h">${th('mail.forgot.title')}</h2>
        ${fieldHtml({ id: 'forgotLogin', label: t('mail.forgot.login'), autocomplete: 'username', required: true, autofocus: true, maxlength: 200 })}
        <div class="form-err" role="alert" data-key="err">${esc(ui.error || '')}</div>
        <button type="submit" class="btn primary lg block"${ui.busy ? ' disabled aria-busy="true"' : ''}>${th(ui.busy ? 'mail.forgot.busy' : 'mail.forgot.go')}</button>
        <p class="hint">${th('mail.forgot.noAddr')}</p>
      </form>`;
    return `<div class="auth">${head}${body}${back}<div class="auth-f">${langSeg()}</div></div>`;
  },
  onEnter(ctx) { if (ctx.ui.done || ctx.ui.error) ctx.set({ done: false, error: '' }); }, // nouveau passage : le formulaire
  forms: {
    async forgot(form, ctx, v) {
      const login = String(v.forgotLogin || '').trim();
      if (!login) { ctx.set({ error: ctx.t('mail.forgot.empty') }); document.getElementById('f-forgotLogin')?.focus(); return; }
      ctx.set({ busy: true, error: '' });
      try {
        await ctx.api.post('/api/auth/forgot', { login }, { queue: false, noAuthRedirect: true });
        ctx.set({ busy: false, done: true });
        ctx.announce(ctx.t('mail.forgot.done'));
      } catch (e) {
        ctx.set({ busy: false, error: e.offline ? ctx.t('api.err.offline') : e.message });
      }
    },
  },
};
