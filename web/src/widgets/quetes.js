/* Module « Quêtes » : quêtes ouvertes et en cours de la compagnie (et mes objectifs personnels), avec le libellé
   propre au thème (« Contrats de la guilde » dans la Forge, « Itinéraires de la compagnie » dans l'Atlas…),
   les participants et un lien vers le tableau des quêtes. */
import { has } from '../core/i18n.js';
import * as W from '../views/_wiki.js';

const OPEN = ['active', 'open', 'personal'];
const NEW_MS = 48 * 3600 * 1000;
const statusOf = (e) => e.data?.status || 'open';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'quetes', title: 'w.quetes.title', desc: 'w.quetes.desc', icon: 'quest', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, t, icon } = ctx;
    const flavor = `theme.${ctx.theme}.quests`;
    const title = has(flavor) ? t(flavor) : t('w.quetes.title');
    const tools = W.hasView('quetes') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'quetes'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(ctx.path('/entries?type=quest&limit=40'));
    if (q.loading) return { title, body: W.skel(3) };
    if (q.error) return { title, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const all = (q.data?.items || []).filter((e) => OPEN.includes(statusOf(e)) && (e.visibility === 'group' || e.mine))
      .sort((a, b) => OPEN.indexOf(statusOf(a)) - OPEN.indexOf(statusOf(b)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 12 : 6;
    const list = all.slice(0, max);
    if (!list.length) return { title, tools, body: `<div class="empty"><p>${th('w.quetes.none')}</p>${W.hasView('quetes') && W.canCreate(ctx) ? `<a class="btn sm" href="${esc(W.viewHref(ctx, 'quetes'))}">${icon('plus')}<span>${th('wiki.q.new')}</span></a>` : ''}</div>` };
    const now = Date.now();
    const me = ctx.me?.id;
    const pill = (e) => {
      if (!e.mine && now - Date.parse(e.createdAt) < NEW_MS) return `<span class="pill brand">${th('w.quetes.new')}</span>`;
      const st = statusOf(e);
      return `<span class="pill${st === 'active' ? ' ok' : ''}">${th('w.quetes.status.' + st)}</span>`;
    };
    const body = `<ul class="list">${list.map((e) => {
      const parts = e.data?.participants || [];
      const sub = e.data?.summary || e.excerpt || '';
      const who = ctx.size !== 's' && parts.length ? ` · ${th('wiki.w.participants', { n: parts.length })}${parts.includes(me) ? ` ${th('wiki.w.withYou')}` : ''}` : '';
      return `<li data-key="${esc(e.id)}"><a class="li-link" href="${esc(W.entryHref(ctx, e.id))}"><span class="t">${esc(e.title)}</span><span class="s">${esc(sub)}${who}</span></a>${pill(e)}</li>`;
    }).join('')}</ul>
      ${all.length > list.length ? `<p class="small muted">${th('w.quetes.more', { n: all.length - list.length })}</p>` : ''}`;
    return { title, tools, body };
  },
};
