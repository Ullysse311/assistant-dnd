/* Module « Personnage » : PV, PV temporaires, CA, dés de vie, états du personnage actif ; dégâts et soins par le pavé
   de PV commun (core/hppad.js : touches 1 à 10, +5, +10, valeurs récentes ; moteur de règles, annulation), inspiration, concentration, jets
   contre la mort à 0 PV, photo de la fiche papier à portée de doigt, accès à la fiche. */
import { derive } from '../../../shared/rules/character.js';
import { getSpecies } from '../../../shared/rules/classes.js';
import { CONDITIONS } from '../../../shared/i18n-terms.js';
import { portraitHtml } from '../core/portrait.js';
import { termText } from '../core/i18n.js';
import { act } from '../views/_espace.js';
import { wChar, charActions, concChip } from '../views/_espace-widgets.js';
import { openHpPad, hpAction } from '../core/hppad.js';
import { odometerHtml, bleedHtml, hpAttrs, digitsOf } from '../core/motion.js';

/** Pavé de PV commun (dégâts, soins, PV temporaires) pour le personnage actif ; moteur de règles, annulation. */
async function hpPad(ctx, mode) {
  const c = wChar(ctx);
  if (!c) return null;
  const r = await openHpPad({ title: `${ctx.icon('heart')} ${ctx.th('table.hp.title', { name: c.name })}`, mode, hp: c.sheet.hp });
  if (!r) return null;
  const [action, args] = hpAction(r);
  return act(ctx, c, action, args, { sound: r.mode === 'heal' ? 'ok' : 'tap' });
}

const listKey = (ctx) => ctx.path('/characters');

/** Ligne « Rogue (Roublard) 4 · Halfling (Halfelin) · Thief (Voleur) » : termes de jeu selon la langue et termsStyle. */
export function characterLine(ctx, c, d) {
  const cls = (d?.classes || []).map((x) => `${termText(x.en || x.id, x.fr)} ${x.level}`).join(' / ');
  const sp = getSpecies(c.species || c.sheet?.species);
  const sub = (d?.classes || []).map((x) => (x.subclassEn || x.subclassFr ? termText(x.subclassEn, x.subclassFr) : '')).filter(Boolean).map((s) => s.replace(/-/g, ' ')).join(', ');
  return [cls, sp ? termText(sp.en, sp.fr) : c.species, sub].filter(Boolean).join(' · ');
}
const condName = (cnd) => { const x = CONDITIONS.find((y) => y.id === cnd.id); return x ? termText(x.en, x.fr) : cnd.name || cnd.id; };

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'perso', title: 'w.perso.title', desc: 'w.perso.desc', icon: 'heart', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    if (q.loading) return '<span class="skel" style="width:60%"></span><span class="skel"></span><span class="skel" style="width:40%"></span>';
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const c = ctx.character;
    if (!c) return `<div class="empty"><p>${th('w.perso.none')}</p>${ctx.role === 'guest' ? '' : `<a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'moi' }))}">${icon('user')}<span>${th('espace.nav.moi')}</span></a>`}</div>`;
    if (!c.sheet) return `<p><b>${esc(c.name)}</b></p><p class="muted">${th('w.perso.noSheet')}</p>`;
    const own = !!wChar(ctx);
    const d = derive(c.sheet);
    const hp = c.sheet.hp || {};
    const pct = hp.max ? Math.round((100 * hp.current) / hp.max) : 0;
    const tone = pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : '';
    const hd = d.hitDice.map((x) => `${x.available} / ${x.max}`).join(' · ') || '—';
    const conds = (c.sheet.conditions || []).map((x) => condName(x));
    const small = ctx.size === 's';
    const portrait = portraitHtml(c, { cid: ctx.cid }); // 3.1 (VP3) : portrait dessiné ou photo recadrée, cadre selon le niveau
    const head = `<div class="perso-h" data-vt="c-${esc(c.id)}">${portrait}<div class="grow"><b>${esc(c.name)}</b><div class="small muted">${esc(characterLine(ctx, c, d))}</div></div>
      ${!small ? `<a class="iconbtn" href="${esc(ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }))}" aria-label="${th('espace.moi.openSheet')}" title="${th('espace.moi.openSheet')}">${icon('chev')}</a>` : ''}</div>`;
    const hpRow = `<div class="hp"${hpAttrs(c.id, hp.current)}><div><span class="hp-n">${odometerHtml(hp.current, { places: digitsOf(hp.max) })}</span> <span class="hp-m">/ ${hp.max} ${th('w.perso.hp')}${hp.temp ? ` · +${hp.temp} ${th('w.perso.temp')}` : ''}</span></div>
      ${own ? `<div class="row nowrap"><button type="button" class="btn chipbtn" data-a="perso-damage">${icon('minus')}<span>${th('w.perso.damage')}</span></button><button type="button" class="btn primary" data-a="perso-heal">${icon('plus')}<span>${th('w.perso.heal')}</span></button></div>` : ''}</div>`;
    const bar = `<div class="bar ${tone}" role="meter" aria-label="${th('w.perso.hp')}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}">${bleedHtml(pct)}<i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;
    const ds = c.sheet.deathSaves || {};
    const dying = hp.current === 0 && !d.dead ? `<div class="banner bad esp-wdying">${icon('skull')}<div><b>${ctx.term('Death Saving Throws', 'Jets de sauvegarde contre la mort')}</b> ${th('espace.ds.count', { s: ds.success || 0, f: ds.failure || 0 })}
      ${own ? `<div class="row"><button type="button" class="btn sm" data-a="perso-ds" data-k="success">${th('espace.ds.success')}</button><button type="button" class="btn sm" data-a="perso-ds" data-k="failure">${th('espace.ds.failure')}</button></div>` : ''}</div></div>` : '';
    if (small) return `${head}${hpRow}${bar}${dying}`;
    const kv = `<div class="kv"><div><span>${th('w.perso.ac')}</span><b>${d.ac}</b></div><div><span>${th('w.perso.hitDice')}</span><b>${esc(hd)}</b></div><div><span>${th('w.perso.condition')}</span><b class="small">${esc(conds.join(', ') || ctx.t('w.perso.noCondition'))}</b></div></div>`;
    const extras = own ? `<div class="row esp-wperso-x"><button type="button" class="chip esp-sm${c.sheet.inspiration ? ' on' : ''}" aria-pressed="${!!c.sheet.inspiration}" data-a="ew-insp">${icon('star')}<span>${ctx.term('Heroic Inspiration', 'Inspiration héroïque')}</span></button>${concChip(ctx, d)}
      <button type="button" class="chip esp-sm" data-a="ew-hp" data-k="temp">${icon('shield')}<span>${th('espace.hp.temp')}</span></button>
      ${c.sheet.paperPhoto ? `<button type="button" class="chip esp-sm" data-a="esp-paper" data-id="${esc(c.id)}">${icon('paper')}<span>${th('espace.paper.short')}</span></button>` : ''}</div>` : '';
    const large = ctx.size === 'l' && own ? `<div class="row"><button type="button" class="btn sm" data-a="ew-short">${icon('campfire')}<span>${esc(ctx.termText('Short Rest', 'Repos court'))}</span></button><button type="button" class="btn sm" data-a="ew-long">${icon('bed')}<span>${esc(ctx.termText('Long Rest', 'Repos long'))}</span></button><button type="button" class="btn sm ghost" data-a="ew-conds">${icon('bolt')}<span>${th('espace.cond.add')}</span></button></div>` : '';
    return `${head}${hpRow}${bar}${dying}${kv}${extras}${large}`;
  },
  actions: {
    ...charActions,
    'perso-damage': (el, ctx) => hpPad(ctx, 'damage'),
    'perso-heal': (el, ctx) => hpPad(ctx, 'heal'),
    'ew-hp': (el, ctx) => hpPad(ctx, el.dataset.k || 'damage'),
    'perso-ds': (el, ctx) => act(ctx, wChar(ctx), 'deathSave', { result: el.dataset.k }),
  },
};
