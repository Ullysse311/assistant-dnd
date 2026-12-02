/* Module « Dés » : un toucher pour d4…d100, une expression libre (« 2d6+3 », « 4d6kh3 »), résultat bien visible
   et derniers jets de la table. Jet enregistré par le serveur (POST …/dice) ; hors ligne, jet local signalé. */
import { roll } from '../../../shared/rules/dice.js';

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];
const histKey = (ctx) => ctx.path('/dice?limit=5');

async function doRoll(ctx, expr, label = '') {
  const vis = ctx.ui[`dicevis:${ctx.wid}`] || (ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private');
  let r;
  try {
    const res = await ctx.api.post(ctx.path('/dice'), { expr, label, visibility: vis, characterId: ctx.character?.id || null }, { queue: false });
    r = { ...res.result, label, local: false };
    ctx.store.invalidate(ctx.path('/dice'));
  } catch (e) {
    if (!e.offline) throw e;
    try { r = { ...roll(expr, { label }), local: true }; } catch (e2) { throw new Error(ctx.t('w.des.invalid')); }
  }
  ctx.ui[`dice:${ctx.wid}`] = r;
  ctx.play('dice');
  ctx.announce(ctx.t('w.des.result', { expr, total: r.total }));
  ctx.render();
}

export default {
  id: 'des',
  title: 'w.des.title',
  desc: 'w.des.desc',
  icon: 'dice',
  sizes: ['s', 'm', 'l'],
  size: 's',
  render(ctx) {
    const { th, esc } = ctx;
    const last = ctx.ui[`dice:${ctx.wid}`];
    const vis = ctx.ui[`dicevis:${ctx.wid}`] || (ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private');
    const buttons = `<div class="dice">${DICE.map((d) => `<button type="button" class="btn sm" data-a="dice-roll" data-e="1${d}" aria-label="${th('w.des.rollOne', { die: d })}">${d}</button>`).join('')}</div>`;
    const form = `<form class="row nowrap" data-form="dice-expr"><label class="sr" for="dx-${esc(ctx.wid)}">${th('w.des.expr')}</label><input id="dx-${esc(ctx.wid)}" name="expr" type="text" inputmode="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="2d6+3" data-keep="1" maxlength="40"><button type="submit" class="btn primary">${th('w.des.roll')}</button></form>`;
    const res = last ? `<div class="roll${last.crit ? ' crit' : last.fumble ? ' fumble' : ''}" aria-live="polite"><span class="roll-n">${esc(last.total)}</span><span class="roll-d">${esc(last.expr)}${last.crit ? ' · ' + th('w.des.crit') : last.fumble ? ' · ' + th('w.des.fumble') : ''}<br>${esc(last.detail || '')}${last.local ? ' · ' + th('w.des.local') : ''}</span></div>` : '';
    const visSeg = `<span class="seg sm" role="radiogroup" aria-label="${th('w.des.visibility')}">${['private', 'group'].map((v) => `<label><input type="radio" name="dv-${esc(ctx.wid)}" value="${v}" data-a="dice-vis"${v === vis ? ' checked' : ''}><span>${th('vis.' + v)}</span></label>`).join('')}</span>`;
    if (ctx.size === 's') return `${buttons}${res}`;
    const h = ctx.use(histKey(ctx));
    const hist = (h.data?.items || []).slice(0, ctx.size === 'l' ? 5 : 3);
    const histHtml = hist.length ? `<ul class="list small">${hist.map((x) => `<li data-key="${esc(x.id)}"><span><b>${esc(x.userName || '')}</b> · ${esc(x.label || x.expr)}</span><span class="num"><b>${esc(x.result?.total)}</b> <span class="muted">${esc(ctx.fmtRel(x.createdAt))}</span></span></li>`).join('')}</ul>` : '';
    return `${buttons}${form}${visSeg}${res}${histHtml}`;
  },
  actions: {
    'dice-roll': (el, ctx) => doRoll(ctx, el.dataset.e),
    'dice-vis': (el, ctx) => { ctx.ui[`dicevis:${ctx.wid}`] = el.value; },
  },
  forms: {
    'dice-expr': (form, ctx, values) => {
      const expr = String(values.expr || '').trim();
      if (!expr) return;
      try { roll(expr); } catch (e) { ctx.toast(ctx.t('w.des.invalid'), { type: 'warn' }); return; }
      return doRoll(ctx, expr);
    },
  },
};
