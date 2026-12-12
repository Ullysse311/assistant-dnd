/* Choix de la campagne (le « hall de la guilde »). 2.6 (A13 + A8) : « Créer ma campagne » pour un compte qui en a le
   droit, campagnes archivées rangées à part (lecture seule). 3.2 (VP44) : chaque carte porte data-vt="camp-<id>", comme la
   couverture de la campagne (views/_couverture.js) : la carte vole jusqu'à la couverture pendant le voyage. 3.2 (UX7) :
   la campagne d'essai du compte est rangée à part, avec l'offre « Essayer sans risque » (views/_bac.js). 4.0
   (table-joueurs) : « Créer une campagne entre joueurs » (views/_table-joueurs.js), même droit. */
import { authHead } from './_shared.js';
import { createButton } from './_campagnes.js';
import { signOut } from '../core/app.js';
import { vocabWord } from '../../../shared/modules.js';
import { noticeHtml } from '../core/notices.js';
import { bacHall, sansBac } from './_bac.js'; // 3.2 (lot 10, UX7)
import { entreJoueursButton } from './_table-joueurs.js'; // 4.0 (table-joueurs) : « Créer une campagne entre joueurs »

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
      const tout = q.data?.items || [];
      const list = sansBac(tout);
      const card = (c) => `<a class="card ccard${c.archivedAt ? ' cv-off' : ''}" data-key="${esc(c.id)}" data-vt="camp-${esc(c.id)}" href="${esc(ctx.href({ cid: c.id }))}">
          <span class="emblem lg" aria-hidden="true">${icon(c.archivedAt ? 'lock' : c.role === 'gm' ? 'castle' : c.role === 'guest' ? 'eye' : 'shield')}</span>
          <span class="grow"><b>${esc(c.name)}</b><span>${th('role.' + c.role)} · ${th('camp.members', { n: c.members || 0 })}${c.archivedAt ? ` · ${th('cv.list.archivedPill')}` : ''}</span>${vocabWord(c.settings, 'guild', ctx.lang) ? `<span>${th('camp.guild', { name: vocabWord(c.settings, 'guild', ctx.lang) })}</span>` : ''}</span>${icon('chev')}</a>`;
      const active = list.filter((c) => !c.archivedAt);
      const archived = list.filter((c) => c.archivedAt);
      body = list.length ? `${active.length ? `<div class="clist">${active.map(card).join('')}</div>` : ''}${archived.length ? `<details class="cv-archlist" data-key="cv-arch"${active.length ? '' : ' open'}><summary>${th('cv.list.archived', { n: archived.length })}</summary><div class="clist">${archived.map(card).join('')}</div></details>` : ''}`
        : `<div class="card empty"><p>${th(ctx.me?.isAdmin ? 'camp.noneAdmin' : 'camp.none')}</p>${ctx.me?.isAdmin ? `<a class="btn primary" href="#/settings/admin?new=campaign">${icon('castle')}<span>${th('camp.create')}</span></a>` : createButton(ctx)}${entreJoueursButton(ctx, 'btn')}</div>`;
      body += bacHall(ctx, tout, { seul: !list.some((c) => !c.archivedAt) });
    }
    // message à tous (2.7, A7) : cet écran sans en-tête le montre lui-même
    const notice = noticeHtml(ctx);
    return `<div class="auth wide-auth">${notice ? `<div class="gdg-notices" data-key="notices">${notice}</div>` : ''}${authHead(ctx.theme, t('camp.hello', { name }), t('camp.choose'))}${body}
      <div class="row" style="justify-content:center">${ctx.me?.isAdmin && sansBac(q.data?.items).length ? `<a class="btn ghost onbg" href="#/settings/admin?new=campaign">${icon('castle')}<span>${th('camp.create')}</span></a>` : sansBac(q.data?.items).length ? createButton(ctx, 'btn ghost onbg') : ''}${sansBac(q.data?.items).length ? entreJoueursButton(ctx) : ''}<a class="btn ghost onbg" href="#/settings">${icon('gear')}<span>${th('nav.settings')}</span></a>
      <button type="button" class="btn ghost onbg" data-a="camp-logout">${icon('logout')}<span>${th('auth.logout')}</span></button></div></div>`;
  },
  actions: {
    'camp-retry': (el, ctx) => ctx.store.invalidate('/api/campaigns'),
    'camp-logout': () => signOut(),
  },
};
