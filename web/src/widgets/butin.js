/* Module « Butin » : les derniers gains, la part de chacun (dîme de la guilde déduite) et mes comptes. */
import { balances, totalCp } from '../../../shared/loot.js';
import * as W from '../views/_wiki.js';
import { lootKey, lootSplit } from '../views/_wiki.js';

const debtKey = (ctx) => ctx.path('/entries?type=debt&limit=500&full=1');

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'butin', title: 'wiki.w.butin.title', desc: 'wiki.w.butin.desc', icon: 'coin', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('butin') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'butin'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(lootKey(ctx));
    if (q.loading) return { tools, body: W.skel(3) };
    if (q.error) return { tools, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const me = ctx.me?.id;
    const loots = (q.data?.items || []).filter((l) => l.visibility === 'group' || l.mine).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const debts = ctx.use(debtKey(ctx)).data?.items || [];
    const mine = balances(debts.filter((d) => d.visibility === 'group' || d.mine).map((d) => ({ from: d.data?.from, to: d.data?.to, cp: d.data?.cp, settled: d.data?.settled }))).filter((b) => b.from === me || b.to === me);
    const owed = loots.filter((l) => !l.data?.settled && (l.data?.participants || []).includes(me));
    const myShare = owed.reduce((s, l) => s + lootSplit(ctx, l).shareCp, 0);
    const summary = `<div class="wk-wsum">${owed.length ? `<p>${icon('coin')} ${th('wiki.w.butin.toCollect', { amount: W.coins(ctx, myShare), n: owed.length })}</p>` : `<p class="small muted">${icon('check')} ${th('wiki.w.butin.allSettled')}</p>`}
      ${mine.map((b) => `<p class="small">${icon('wkScale')} ${th('wiki.debt.owes', { from: W.memberName(ctx, b.from), to: W.memberName(ctx, b.to), amount: W.coins(ctx, b.cp) })}</p>`).join('')}</div>`;
    if (!loots.length) return { tools, body: `${summary}<div class="empty"><p>${th('wiki.loot.empty')}</p></div>` };
    if (ctx.size === 's') return { tools, body: summary };
    const list = `<ul class="list">${loots.slice(0, ctx.size === 'l' ? 6 : 3).map((l) => {
      const sp = lootSplit(ctx, l);
      return `<li data-key="${esc(l.id)}"><a class="li-link" href="${esc(W.viewHref(ctx, 'butin', { loot: l.id }))}"><span class="t">${esc(l.title)}</span><span class="s">${esc(W.coins(ctx, totalCp(l.data || {})))}${sp.shares.length ? ` · ${th('wiki.loot.eachShort', { amount: W.coins(ctx, sp.shareCp) })}` : ''}</span></a>${l.data?.settled ? `<span class="pill ok">${th('wiki.loot.settled')}</span>` : `<span class="pill warn">${th('wiki.loot.unsettled')}</span>`}</li>`;
    }).join('')}</ul>`;
    return { tools, body: summary + list };
  },
};
