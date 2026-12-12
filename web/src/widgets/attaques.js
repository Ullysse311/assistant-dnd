/* Module « Attaques » (id attaques) : attaques du personnage actif avec jet en un geste (1d20 + bonus, puis
   dégâts ; dés doublés après un 20 naturel) et Attaque sournoise pour un roublard (une fois par tour). */
import { wChar, noChar, loading, wRoll, wRollHtml, derive } from '../views/_espace-widgets.js';
import { sneakDice, critExpr } from '../views/_espace-logic.js';
import { srdRef, ruleOf } from '../views/_peek.js';

const signA = (n) => (n >= 0 ? '+' : '-') + Math.abs(n);
const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const nameOf = (ctx, w) => (ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn);
/** Nom relié à la règle de l'arme (aperçu au survol, au focus ou à l'appui long ; l'appui ouvre la fiche). */
const atkName = (ctx, w, html) => { const r = ruleOf(ctx, [w.nameEn, w.name, w.unarmed ? 'Unarmed Strike' : ''], w.unarmed ? ['glossaire', 'action'] : ['equipement', 'objet']); return r ? srdRef(ctx, r.kind, r.id, html, { link: false }) : html; };

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'attaques', title: 'espace.w.attaques.title', desc: 'espace.w.attaques.desc', icon: 'sword', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const d = derive(c.sheet);
    const sa = sneakDice(d);
    const sneakOn = !!ctx.ui[`sneak:${ctx.wid}`];
    const list = d.attacks.slice(0, ctx.size === 's' ? 2 : 8);
    if (!list.length) return `<p class="muted small">${th('espace.atk.none')}</p><a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }))}">${icon('edit')}<span>${th('espace.atk.edit')}</span></a>`;
    return `${sa ? `<label class="check esp-sneak"><input type="checkbox" data-a="wa-sneak"${sneakOn ? ' checked' : ''}><span>${ctx.term('Sneak Attack', 'Attaque sournoise')} (${esc(sa)})</span></label>` : ''}
      <ul class="list">${list.map((w, i) => `<li class="esp-atk" data-key="wa-${i}"><span class="esp-atk-n"><b>${atkName(ctx, w, esc(nameOf(ctx, w)))}</b>${ctx.size !== 's' && w.range ? `<small class="muted">${esc(w.range)}</small>` : ''}</span>
        <span class="row nowrap"><button type="button" class="btn sm" data-a="wa-hit" data-i="${i}" aria-label="${th('espace.atk.rollHit', { name: nameOf(ctx, w), bonus: sign(w.hit - d.d20malus) })}">${icon('target')}<span>${sign(w.hit - d.d20malus)}</span></button>
        <button type="button" class="btn sm primary" data-a="wa-dmg" data-i="${i}" aria-label="${th('espace.atk.rollDmg', { name: nameOf(ctx, w), dmg: w.dmg })}">${icon('sword')}<span>${esc(w.dmg)}</span></button></span></li>`).join('')}</ul>${wRollHtml(ctx)}`;
  },
  actions: {
    'wa-sneak': (el, ctx) => { ctx.ui[`sneak:${ctx.wid}`] = el.checked; },
    'wa-hit': async (el, ctx) => {
      const c = wChar(ctx); const d = derive(c.sheet); const w = d.attacks[Number(el.dataset.i)]; if (!w) return;
      const total = w.hit - d.d20malus;
      const r = await wRoll(ctx, `1d20${total ? signA(total) : ''}`, ctx.t('espace.atk.hitLabel', { name: nameOf(ctx, w) }), { kind: 'attack', sheet: ctx.character?.sheet, weapon: { ability: w.abilityUsed, heavyDis: w.heavyDis }, critOn: w.critOn });
      ctx.ui[`crit:${ctx.wid}`] = !!r.crit;
    },
    'wa-dmg': async (el, ctx) => {
      const c = wChar(ctx); const d = derive(c.sheet); const w = d.attacks[Number(el.dataset.i)]; if (!w) return;
      let expr = String(w.dmg).replace(/\s+/g, '');
      const sneak = ctx.ui[`sneak:${ctx.wid}`] && sneakDice(d);
      if (sneak) expr += '+' + sneak;
      const crit = !!ctx.ui[`crit:${ctx.wid}`];
      if (crit) expr = critExpr(expr);
      await wRoll(ctx, expr, ctx.t(crit ? 'espace.atk.dmgCritLabel' : 'espace.atk.dmgLabel', { name: nameOf(ctx, w) }) + (sneak ? ` + ${ctx.termText('Sneak Attack', 'Attaque sournoise')}` : ''), { nature: 'damage', ...(w.minDie ? { minDie: w.minDie } : {}) });
      ctx.ui[`crit:${ctx.wid}`] = false;
      if (sneak) { ctx.ui[`sneak:${ctx.wid}`] = false; ctx.render(); }
    },
  },
};
