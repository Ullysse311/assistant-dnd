/* Lien de désinscription d'un courriel (2.7, A6) : #/desinscription/<jeton signé>, écran public, sans session. Dit ce
   qui sera coupé (GET /api/mail/unsubscribe/<jeton>), puis coupe au clic (POST /api/mail/unsubscribe). */
import { langSeg, authHead } from './_entree.js';

// 4.0 (poids-3) : écran public secondaire chargé à la demande (hors du socle : squelette bref à la première ouverture)
export const lazy = { id: 'desinscription', scope: 'global', auth: false, layout: 'bare', title: 'mail.unsub.title' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, t, icon } = ctx;
    const token = ctx.route.id || '';
    const ui = ctx.ui.tok === token ? ctx.ui : {}; // état propre à ce lien
    const q = ctx.use(`/api/mail/unsubscribe/${encodeURIComponent(token)}`, { ttl: 60_000 });
    const head = authHead(ctx.theme, t('mail.unsub.title'), '');
    const prefs = `<a class="btn" href="#/settings/notifications">${icon('gear')}<span>${th('mail.unsub.prefs')}</span></a>`;
    let body;
    if (q.loading) body = `<div class="card"><span class="skel"></span><span class="skel" style="width:60%"></span></div>`;
    else if (q.error) body = `<div class="card one empty" role="alert" data-key="unsub-bad"><p>${th('mail.unsub.bad')}</p><div class="row">${prefs}</div></div>`;
    else if (ui.done) body = `<div class="card one ml-done" role="status" data-key="unsub-done"><p>${icon('check')} <b>${th('mail.unsub.what.' + (q.data?.what || 'all'))}</b></p><p>${th('mail.unsub.done')}</p><div class="row">${prefs}</div></div>`;
    else {
      const what = ['digest', 'reminders', 'notifs', 'all'].includes(q.data?.what) ? q.data.what : 'all';
      body = `<div class="card one" data-key="unsub-ask"><p><b>${th('mail.unsub.what.' + what)}</b></p><p class="hint">${th('mail.unsub.note')}</p>
        <div class="row"><button type="button" class="btn primary lg" data-a="unsub-go"${ui.busy ? ' disabled aria-busy="true"' : ''}>${icon('check')}<span>${th('mail.unsub.go')}</span></button></div>${ui.error ? `<p class="form-err" role="alert">${esc(ui.error)}</p>` : ''}</div>`;
    }
    return `<div class="auth">${head}${body}<div class="auth-f">${langSeg()}</div></div>`;
  },
  onEnter(ctx) { if (ctx.ui.tok != null) ctx.set({ tok: null }); }, // nouveau passage (même lien compris) : la question
  actions: {
    'unsub-go': async (el, ctx) => {
      ctx.set({ tok: ctx.route.id || '', done: false, busy: true, error: '' });
      try {
        await ctx.api.post('/api/mail/unsubscribe', { token: ctx.route.id || '' }, { queue: false, noAuthRedirect: true });
        ctx.store.invalidate('/api/me/mail', { exact: true });
        ctx.set({ busy: false, done: true });
        ctx.announce(ctx.t('mail.unsub.done'));
      } catch (e) { ctx.set({ busy: false, error: e.offline ? ctx.t('api.err.offline') : e.message }); }
    },
  },
};
