/* Module « Initiative » (id initiative) : ordre d'initiative du combat partagé, round et tour en cours,
   « C'est à toi ! » et « Fin de mon tour » en un geste ; le reste (rejoindre, monstres, états) dans l'écran Combat. */
import * as S from '../views/_soiree.js';
import { groupCombatants, currentTurn, onDeckFor } from '../views/_soiree-logic.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'initiative', title: 'soiree.w.init.title', desc: 'soiree.w.init.desc', icon: 'sword', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const { combat, loading, error } = S.useCombat(ctx);
    const open = `<a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'combat' }))}">${icon('right')}<span>${th('soiree.w.open')}</span></a>`;
    if (loading) return S.skel(3);
    if (error) return `<p class="wd-err">${esc(error.message)}</p>`;
    if (!combat) return { body: `<div class="empty so-wempty"><p>${th('soiree.combat.none')}</p></div>`, tools: open };
    const cur = currentTurn(combat);
    const mine = !!(cur && cur.ownerId === ctx.me?.id && !S.isGuest(ctx));
    const groups = groupCombatants(combat.order);
    const idx = Math.max(0, groups.findIndex((g) => g.members.some((m) => m.id === combat.turnId)));
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 30 : 6;
    const view = groups.length <= max ? groups : [...groups.slice(idx), ...groups.slice(0, idx)].slice(0, max);
    const inCombat = combat.order.some((c) => c.ownerId === ctx.me?.id);
    const head = `<div class="row between"><span class="pill brand">${th('soiree.combat.round', { n: combat.round })}</span><b class="so-wturn">${esc(cur ? th('soiree.combat.turnOf', { name: cur.name }) : th('soiree.combat.waiting'))}</b></div>`;
    const deck = !mine && !S.isGuest(ctx) ? onDeckFor(combat, ctx.me?.id) : null;
    // 3.2 (lot 10, UX9) : plus d'alerte (assertive) ici : « C'est ton tour » est dit poliment par la région des annonces
    // du combat (views/_combat-annonces.js) ; ce bloc reste un repère lisible
    const yt = mine ? `<div class="so-yourturn so-small"><b>${th('soiree.turn.banner')}</b><button type="button" class="btn so-endturn" data-a="wi-next">${icon('check')}<span>${th('soiree.turn.end')}</span></button></div>`
      : deck ? `<p class="tb-wdeck">${icon('hourglassTurn')}<b>${th('table.deck.banner')}</b> <span class="muted">${esc(deck.name)}</span></p>` : '';
    const list = `<ol class="so-worder">${view.map((g) => {
      const on = g.members.some((m) => m.id === combat.turnId);
      const me = g.members.some((m) => m.ownerId === ctx.me?.id);
      // créature cachée (le MJ seul la reçoit) : même marque que sur l'écran du MJ, contre le divulgâchage écran tourné (QA MJ-26)
      const hid = g.members.every((m) => m.hidden);
      return `<li class="${on ? 'so-cur' : ''}${me ? ' so-mine' : ''}${hid ? ' so-hid' : ''}" data-key="wi-${esc(g.key)}"${on ? ' aria-current="true"' : ''}><span class="num so-winit">${esc(g.init ?? '—')}</span><span class="grow">${esc(g.name)}${g.single ? '' : ` ×${g.members.length}`}${hid ? ` <span class="pill line">${icon('eyeoff')}${th('mj.hidden')}</span>` : ''}</span>${g.members.length === 1 && g.members[0].hpState && g.members[0].kind === 'pc' ? `<span class="small">${S.hpWord(g.members[0].hpState)}</span>` : ''}</li>`;
    }).join('')}</ol>`;
    const join = !inCombat && !S.isGuest(ctx) && S.myChars(ctx).length ? `<a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'combat' }))}">${icon('user')}<span>${th('soiree.w.init.join')}</span></a>` : '';
    return { body: `${yt}${head}${list}${join}`, tools: open };
  },
  actions: {
    'wi-next': async (el, ctx) => { el.disabled = true; try { await S.combatOp(ctx, 'next'); ctx.play('tap'); } finally { el.disabled = false; } },
  },
};
