/* Module « Quêtes » : quêtes en cours de la compagnie (et les miennes), avec le libellé propre au thème
   (« Contrats de la guilde » dans la Forge, « Itinéraires de la compagnie » dans l'Atlas…). */
import { has } from '../core/i18n.js';

const OPEN = ['open', 'active', 'personal'];
const NEW_MS = 48 * 3600 * 1000;

export default {
  id: 'quetes',
  title: 'w.quetes.title',
  desc: 'w.quetes.desc',
  icon: 'quest',
  sizes: ['s', 'm', 'l'],
  size: 'm',
  render(ctx) {
    const { th, esc, t } = ctx;
    const flavor = `theme.${ctx.theme}.quests`;
    const title = has(flavor) ? t(flavor) : t('w.quetes.title');
    const q = ctx.use(ctx.path('/entries?type=quest&limit=40'));
    if (q.loading) return { title, body: '<span class="skel"></span><span class="skel" style="width:70%"></span><span class="skel" style="width:85%"></span>' };
    if (q.error) return { title, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const all = (q.data?.items || []).filter((e) => OPEN.includes(e.data?.status || 'open'));
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 12 : 6;
    const list = all.slice(0, max);
    if (!list.length) return { title, body: `<div class="empty"><p>${th('w.quetes.none')}</p></div>` };
    const now = Date.now();
    const pill = (e) => {
      if (!e.mine && now - Date.parse(e.createdAt) < NEW_MS) return `<span class="pill brand">${th('w.quetes.new')}</span>`;
      const st = e.data?.status || 'open';
      return `<span class="pill${st === 'active' ? ' ok' : ''}">${th('w.quetes.status.' + st)}</span>`;
    };
    const body = `<ul class="list">${list.map((e) => `<li data-key="${esc(e.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: e.id }))}"><span class="t">${esc(e.title)}</span><span class="s">${esc(e.data?.summary || e.excerpt || '')}</span></a>${pill(e)}</li>`).join('')}</ul>
      ${all.length > list.length ? `<p class="small muted">${th('w.quetes.more', { n: all.length - list.length })}</p>` : ''}`;
    return { title, body };
  },
};
