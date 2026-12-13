/* Lien de vérification d'une adresse de courriel (2.7, A6) : #/courriel/<jeton>, écran public (le lien peut s'ouvrir
   sur un autre appareil, sans session). Le jeton n'est envoyé qu'au clic sur « Confirmer ton adresse » (un robot de
   messagerie qui ouvre les liens pour les analyser ne le consomme pas) : POST /api/mail/verify, usage unique. */
import { langSeg, authHead } from './_shared.js';
import { getMe } from '../core/prefs.js';
import { store } from '../core/store.js';

// 4.0 (poids-3) : écran public secondaire chargé à la demande (hors du socle : squelette bref à la première ouverture)
export const lazy = { id: 'courriel', scope: 'global', auth: false, layout: 'bare', title: 'mail.verify.title' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, t, icon } = ctx;
    // état propre à ce lien (une vue gardée en mémoire ne ressert pas l'issue d'un autre passage)
    const ui = ctx.ui.tok === (ctx.route.id || '') ? ctx.ui : {};
    const head = authHead(ctx.theme, t('mail.verify.title'), '');
    const home = `<a class="btn${ui.ok ? '' : ' primary'}" href="#/">${icon('home')}<span>${th('mail.verify.go')}</span></a>`;
    let body;
    if (ui.ok) {
      body = `<div class="card one ml-done" role="status" data-key="verify-ok"><p>${icon('check')} <b>${th('mail.verify.ok', { email: ui.ok })}</b></p><p>${th('mail.verify.okNext')}</p>
        <div class="row">${getMe() ? `<a class="btn primary" href="#/settings/notifications">${icon('mail')}<span>${th('mail.verify.prefs')}</span></a>` : ''}${home}</div></div>`;
    } else if (ui.bad) {
      body = `<div class="card one empty" role="alert" data-key="verify-bad"><p>${th('mail.verify.bad')}</p><div class="row">${home}</div></div>`;
    } else {
      body = `<div class="card one" data-key="verify-ask"><p>${th('mail.verify.ask')}</p><div class="row"><button type="button" class="btn primary lg" data-a="verify-go"${ui.busy ? ' disabled aria-busy="true"' : ''}>${icon('check')}<span>${th(ui.busy ? 'mail.verify.busy' : 'mail.verify.title')}</span></button></div>${ui.error ? `<p class="form-err" role="alert">${esc(ui.error)}</p>` : ''}</div>`;
    }
    return `<div class="auth">${head}${body}<div class="auth-f">${langSeg()}</div></div>`;
  },
  onEnter(ctx) { if (ctx.ui.tok != null) ctx.set({ tok: null }); }, // nouveau passage (même lien compris) : la question
  actions: {
    'verify-go': async (el, ctx) => {
      ctx.set({ tok: ctx.route.id || '', ok: null, bad: false, busy: true, error: '' });
      try {
        const res = await ctx.api.post('/api/mail/verify', { token: ctx.route.id || '' }, { queue: false, noAuthRedirect: true });
        store.invalidate('/api/me/mail', { exact: true });
        ctx.set({ busy: false, ok: res.email || '' });
        ctx.announce(ctx.t('mail.verify.ok', { email: res.email || '' }));
      } catch (e) {
        if (e.status === 404) ctx.set({ busy: false, bad: true });
        else ctx.set({ busy: false, error: e.offline ? ctx.t('api.err.offline') : e.message });
      }
    },
  },
};
