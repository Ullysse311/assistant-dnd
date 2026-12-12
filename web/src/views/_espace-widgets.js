/* Équipe « Mon espace » : morceaux communs aux modules du tableau de bord (personnage actif, pastilles
   d'emplacements et de ressources, états, actions partagées « ew-* »). */
import { derive, CONDITIONS } from '../../../shared/rules/index.js';
import { act, rollDice, rollHtml, wcfg, setWcfg } from './_espace.js';
import { pips } from './_espace-logic.js';
import { hpFlow, conditionsFlow, shortRestFlow, longRestFlow, moneyFlow } from './_fiche-parcours.js'; // 4.0 (poids-2) : chargés au geste
import { peekCond, peekName } from './_peek.js';

/** Personnage actif avec fiche, sinon null. */
export const wChar = (ctx) => (ctx.character?.sheet && ctx.character.access === 'owner' ? ctx.character : null);
/** Message quand aucun personnage actif n'a de fiche suivie. */
export function noChar(ctx) {
  return `<div class="empty esp-wempty"><p>${ctx.th('w.perso.none')}</p>${ctx.role === 'guest' ? '' : `<a class="btn sm" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'moi' }))}">${ctx.icon('user')}<span>${ctx.th('espace.nav.moi')}</span></a>`}</div>`;
}
/** Chargement de la liste des personnages. */
export function loading(ctx) {
  const q = ctx.use(ctx.path('/characters'));
  if (q.loading) return '<span class="skel" style="width:60%"></span><span class="skel"></span>';
  if (q.error) return `<p class="wd-err">${ctx.esc(q.error.message)}</p>`;
  return '';
}

export function slotPips(ctx, d) {
  const rows = d.slots.map((s) => `<div class="esp-slotrow" data-key="ws-${s.level}"><span class="esp-slot-l">${ctx.th('espace.slot.level', { n: s.level })}</span><span class="esp-pips">${pips(s.max + s.extra, s.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="ew-slot" data-l="${s.level}" data-on="${on ? 1 : 0}" aria-label="${ctx.th(on ? 'espace.slot.use' : 'espace.slot.recover', { n: s.level, i: i + 1 })}"></button>`).join('')}</span></div>`).join('');
  const pact = d.pact.max ? `<div class="esp-slotrow" data-key="ws-p"><span class="esp-slot-l">${ctx.th('espace.pactShort', { n: d.pact.level })}</span><span class="esp-pips">${pips(d.pact.max, d.pact.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="ew-pact" data-on="${on ? 1 : 0}" aria-label="${ctx.th(on ? 'espace.slot.usePact' : 'espace.slot.recoverPact', { i: i + 1 })}"></button>`).join('')}</span></div>` : '';
  return rows + pact;
}
export function resPips(ctx, d, { max = 99 } = {}) {
  return d.resources.slice(0, max).map((r) => {
    const name = ctx.termText(r.en, r.fr);
    if (r.pool || r.max > 10) return `<div class="esp-res pool" data-key="wr-${ctx.esc(r.id)}"><span class="esp-res-n">${ctx.esc(name)}</span><span class="esp-stepper"><button type="button" class="iconbtn bordered sm" data-a="ew-res" data-id="${ctx.esc(r.id)}" data-d="-1"${r.value > 0 ? '' : ' disabled'} aria-label="${ctx.th('espace.res.use', { name })}">${ctx.icon('minus')}</button><b class="num">${r.value}/${r.max}</b><button type="button" class="iconbtn bordered sm" data-a="ew-res" data-id="${ctx.esc(r.id)}" data-d="1"${r.used > 0 ? '' : ' disabled'} aria-label="${ctx.th('espace.res.recover', { name })}">${ctx.icon('plus')}</button></span></div>`;
    return `<div class="esp-res" data-key="wr-${ctx.esc(r.id)}"><span class="esp-res-n">${ctx.esc(name)}</span><span class="esp-pips">${pips(r.max, r.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="ew-res" data-id="${ctx.esc(r.id)}" data-d="${on ? -1 : 1}" aria-label="${ctx.th(on ? 'espace.res.useOne' : 'espace.res.recoverOne', { name, i: i + 1 })}"></button>`).join('')}</span></div>`;
  }).join('');
}
export function condChips(ctx, c, { all = true } = {}) {
  const on = new Set((c.sheet.conditions || []).map((x) => x.id));
  const list = all ? CONDITIONS : CONDITIONS.filter((k) => on.has(k.id));
  return `<div class="chips esp-wconds">${list.map((k) => `<button type="button" class="chip esp-sm${on.has(k.id) ? ' on' : ''}" aria-pressed="${on.has(k.id)}" data-a="ew-cond" data-id="${k.id}"${peekCond(ctx, k.id)}>${ctx.esc(ctx.termText(k.en, k.fr))}</button>`).join('')}${all ? '' : `<button type="button" class="chip esp-sm esp-dashed" data-a="ew-conds">${ctx.icon('plus')}<span>${ctx.th('espace.cond.add')}</span></button>`}</div>`;
}
export function concChip(ctx, d) {
  return d.concentration
    ? `<button type="button" class="chip on esp-sm esp-conc" aria-pressed="true" data-a="ew-conc-off"${peekName(ctx, [d.concentration.spell], ['sort'])}>${ctx.icon('focus')}<span>${ctx.esc(d.concentration.spell)}</span>${ctx.icon('x')}</button>`
    : `<button type="button" class="chip esp-sm" aria-pressed="false" data-a="ew-conc">${ctx.icon('focus')}<span>${ctx.term('Concentration', 'Concentration')}</span></button>`;
}

/** Actions partagées par les modules : elles agissent sur le personnage actif. */
export const charActions = {
  'ew-slot': (el, ctx) => act(ctx, wChar(ctx), el.dataset.on === '1' ? 'useSlot' : 'recoverSlot', { level: Number(el.dataset.l) }),
  'ew-pact': (el, ctx) => act(ctx, wChar(ctx), el.dataset.on === '1' ? 'useSlot' : 'recoverSlot', { pact: true }),
  'ew-res': (el, ctx) => act(ctx, wChar(ctx), Number(el.dataset.d) < 0 ? 'useResource' : 'recoverResource', { id: el.dataset.id, n: 1 }),
  'ew-cond': (el, ctx) => act(ctx, wChar(ctx), 'condition', { id: el.dataset.id }),
  'ew-conds': (el, ctx) => conditionsFlow(ctx, wChar(ctx)),
  'ew-insp': (el, ctx) => act(ctx, wChar(ctx), 'inspiration', {}),
  'ew-exh': (el, ctx) => act(ctx, wChar(ctx), 'exhaustion', { delta: Number(el.dataset.d) }),
  'ew-conc': async (el, ctx) => {
    const v = await ctx.form({ title: ctx.t('espace.conc.title'), fields: [{ id: 'spell', label: ctx.t('espace.conc.spell'), required: true, autofocus: true, maxlength: 60 }], ok: ctx.t('espace.conc.start') });
    if (v) await act(ctx, wChar(ctx), 'concentration', { on: true, spell: v.spell });
  },
  'ew-conc-off': (el, ctx) => act(ctx, wChar(ctx), 'concentration', { on: false }),
  'ew-hp': (el, ctx) => hpFlow(ctx, wChar(ctx), el.dataset.k),
  'ew-short': (el, ctx) => shortRestFlow(ctx, wChar(ctx)),
  'ew-long': (el, ctx) => longRestFlow(ctx, wChar(ctx)),
  'ew-money': (el, ctx) => moneyFlow(ctx, wChar(ctx), el.dataset.m),
};

/** Jet depuis un module : résultat gardé par module (ctx.ui['roll:<wid>']). */
export async function wRoll(ctx, expr, label, o = {}) {
  const r = await rollDice(ctx, expr, label, { characterId: ctx.character?.id, ...o });
  if (!r) return null; // dés physiques : saisie annulée (chantier F)
  ctx.ui[`roll:${ctx.wid}`] = r;
  ctx.render();
  return r;
}
export const wRollHtml = (ctx) => rollHtml(ctx, ctx.ui[`roll:${ctx.wid}`], { key: 'wroll' });
export { derive, wcfg, setWcfg };
