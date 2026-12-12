/* Module « Dés » (id des) : un toucher pour d4…d100, une expression libre, avantage / désavantage, visibilité
   (Privé / MJ / Groupe) ; résultat bien visible, derniers jets de la table (temps réel). Le jet est enregistré par
   le serveur (POST …/dice, Luck halfelin transmise) ; hors ligne, jet local signalé. L'écran « Dés » fait le reste. */
import { rollDice } from '../views/des.js';
import * as S from '../views/_soiree.js';

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];
const histKey = (ctx) => ctx.path('/dice?limit=5');
const k = (ctx, x) => `${x}:${ctx.wid}`;
const visOf = (ctx) => ctx.ui[k(ctx, 'dicevis')] || (ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private');
const modeOf = (ctx) => ctx.ui[k(ctx, 'dicemode')] || 'normal';

async function doRoll(ctx, expr, label = '') {
  const mode = modeOf(ctx);
  const r = await rollDice(ctx, expr, { label, adv: mode === 'adv', dis: mode === 'dis', vis: visOf(ctx) });
  if (!r) return;
  ctx.ui[k(ctx, 'dice')] = r;
  ctx.render();
}

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'des', title: 'w.des.title', desc: 'w.des.desc', icon: 'dice', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    if (S.isGuest(ctx)) return `<p class="muted small">${th('soiree.dice.guest')}</p>`;
    const last = ctx.ui[k(ctx, 'dice')];
    const vis = visOf(ctx);
    const mode = modeOf(ctx);
    const buttons = `<div class="dice">${DICE.map((d) => `<button type="button" class="btn sm" data-a="dice-roll" data-e="1${d}" aria-label="${th('w.des.rollOne', { die: d })}">${d}</button>`).join('')}</div>`;
    const res = last ? `<div class="roll${last.crit ? ' crit' : last.fumble ? ' fumble' : ''}" aria-live="polite"><span class="roll-n">${esc(last.total)}</span><span class="roll-d">${esc(last.label || last.expr)}${last.crit ? ' · ' + th('w.des.crit') : last.fumble ? ' · ' + th('w.des.fumble') : ''}${last.adv ? ' · ' + th('soiree.dice.adv') : last.dis ? ' · ' + th('soiree.dice.dis') : ''}<br>${esc(last.detail || '')}${(last.notes || []).length ? ' · ' + esc(last.notes.join(' · ')) : ''}${last.local ? ' · ' + th('w.des.local') : ''}</span></div>` : '';
    const more = `<a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'des' }))}">${icon('right')}<span>${th('soiree.w.open')}</span></a>`;
    if (ctx.size === 's') return `${buttons}${res}`;
    const form = `<form class="row nowrap" data-form="dice-expr"><label class="sr" for="dx-${esc(ctx.wid)}">${th('w.des.expr')}</label><input id="dx-${esc(ctx.wid)}" name="expr" type="text" inputmode="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="2d6+3" data-keep="1" maxlength="40"><button type="submit" class="btn primary">${th('w.des.roll')}</button></form>`;
    const modeSeg = `<span class="seg sm" role="radiogroup" aria-label="${th('soiree.dice.mode')}">${['normal', 'adv', 'dis'].map((m) => `<label><input type="radio" name="dm-${esc(ctx.wid)}" value="${m}" data-a="dice-mode"${m === mode ? ' checked' : ''}><span>${th('soiree.dice.' + m)}</span></label>`).join('')}</span>`;
    const visSeg = S.visSeg(ctx, { name: `dv-${ctx.wid}`, value: vis, action: 'dice-vis', label: ctx.t('w.des.visibility') });
    const h = ctx.use(histKey(ctx));
    const hist = (h.data?.items || []).slice(0, ctx.size === 'l' ? 5 : 3);
    const histHtml = hist.length ? `<ul class="list small">${hist.map((x) => `<li data-key="${esc(x.id)}"><span><b>${esc(x.userName || '')}</b> · ${esc(x.label || x.expr)}</span><span class="num"><b>${esc(x.result?.total)}</b> <span class="muted">${esc(ctx.fmtRel(x.createdAt))}</span></span></li>`).join('')}</ul>` : '';
    return { body: `${buttons}${form}<div class="row">${modeSeg}${visSeg}</div>${res}${histHtml}`, tools: more };
  },
  actions: {
    'dice-roll': (el, ctx) => doRoll(ctx, el.dataset.e),
    'dice-vis': (el, ctx) => { ctx.ui[k(ctx, 'dicevis')] = el.value; },
    'dice-mode': (el, ctx) => { ctx.ui[k(ctx, 'dicemode')] = el.value; },
  },
  forms: {
    'dice-expr': (form, ctx, values) => {
      const expr = String(values.expr || '').trim();
      if (!expr) return;
      return doRoll(ctx, expr);
    },
  },
};
