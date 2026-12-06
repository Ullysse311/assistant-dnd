/* Choix de la campagne (le « hall de la guilde »). */
import { authHead } from './_shared.js';
import { signOut } from '../core/app.js';
import { vocabWord } from '../../../shared/modules.js';

export default {
  id: 'campaigns', scope: 'global', layout: 'bare', title: 'nav.campaigns',
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    const q = ctx.use('/api/campaigns');
    const name = ctx.me?.displayName || ctx.me?.username || '';
    let body;
    if (q.loading) body = '<div class="clist"><div class="card"><span class="skel"></span><span class="skel" style="width:60%"></span></div><div class="card"><span class="skel"></span><span class="skel" style="width:50%"></span></div></div>';
    else if (q.error) body = `<div class="card"><p class="bad">${esc(q.error.message)}</p><button type="button" class="btn" data-a="camp-retry">${th('ui.retry')}</button></div>`;
    else {
      const list = q.data?.items || [];
      body = list.length ? `<div class="clist">${list.map((c) => `<a class="card ccard" data-key="${esc(c.id)}" href="${esc(ctx.href({ cid: c.id }))}">
          <span class="emblem lg" aria-hidden="true">${icon(c.role === 'gm' ? 'castle' : c.role === 'guest' ? 'eye' : 'shield')}</span>
          <span class="grow"><b>${esc(c.name)}</b><span>${th('role.' + c.role)} · ${th('camp.members', { n: c.members || 0 })}</span>${vocabWord(c.settings, 'guild', ctx.lang) ? `<span>${th('camp.guild', { name: vocabWord(c.settings, 'guild', ctx.lang) })}</span>` : ''}</span>${icon('chev')}</a>`).join('')}</div>`
        : `<div class="card empty"><p>${th(ctx.me?.isAdmin ? 'camp.noneAdmin' : 'camp.none')}</p>${ctx.me?.isAdmin ? `<a class="btn primary" href="#/settings/admin?new=campaign">${icon('castle')}<span>${th('camp.create')}</span></a>` : ''}</div>`;
    }
    return `<div class="auth wide-auth">${authHead(ctx.theme, t('camp.hello', { name }), t('camp.choose'))}${body}
      <div class="row" style="justify-content:center">${ctx.me?.isAdmin && (q.data?.items || []).length ? `<a class="btn ghost onbg" href="#/settings/admin?new=campaign">${icon('castle')}<span>${th('camp.create')}</span></a>` : ''}<a class="btn ghost onbg" href="#/settings">${icon('gear')}<span>${th('nav.settings')}</span></a>
      <button type="button" class="btn ghost onbg" data-a="camp-logout">${icon('logout')}<span>${th('auth.logout')}</span></button></div></div>`;
  },
  actions: {
    'camp-retry': (el, ctx) => ctx.store.invalidate('/api/campaigns'),
    'camp-logout': () => signOut(),
  },
};
