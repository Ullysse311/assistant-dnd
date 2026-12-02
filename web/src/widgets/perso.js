/* Module « Personnage » : PV, CA, dés de vie, états du personnage actif ; dégâts et soins en deux gestes
   (moteur de règles côté serveur : POST …/characters/:id/actions, annulation par …/undo). */
import { derive, apply as applyRule } from '../../../shared/rules/character.js';
import { getSpecies } from '../../../shared/rules/classes.js';
import { CONDITIONS } from '../../../shared/i18n-terms.js';
import { initials } from '../core/util.js';
import { termText } from '../core/i18n.js';

const listKey = (ctx) => ctx.path('/characters');

/** Ligne « Rogue (Roublard) 4 · Halfling (Halfelin) · Thief (Voleur) » : termes de jeu selon la langue et termsStyle. */
export function characterLine(ctx, c, d) {
  const cls = (d?.classes || []).map((x) => `${termText(x.en || x.id, x.fr)} ${x.level}`).join(' / ');
  const sp = getSpecies(c.species || c.sheet?.species);
  const sub = (d?.classes || []).map((x) => (x.subclassEn || x.subclassFr ? termText(x.subclassEn, x.subclassFr) : '')).filter(Boolean).join(', ');
  return [cls, sp ? termText(sp.en, sp.fr) : c.species, sub].filter(Boolean).join(' · ');
}
const condName = (cnd) => { const x = CONDITIONS.find((y) => y.id === cnd.id); return x ? termText(x.en, x.fr) : cnd.name || cnd.id; };

async function hpAction(ctx, action) {
  const c = ctx.character;
  if (!c?.sheet) return;
  const dmg = action === 'damage';
  const v = await ctx.form({
    title: ctx.t(dmg ? 'w.perso.damageTitle' : 'w.perso.healTitle', { name: c.name }),
    fields: [{ id: 'amount', label: ctx.t('w.perso.amount'), type: 'number', min: 1, max: 999, required: true, autofocus: true }],
    ok: ctx.t(dmg ? 'w.perso.damage' : 'w.perso.heal'),
    validate: (x) => (x.amount >= 1 ? '' : ctx.t('w.perso.amountInvalid')),
  });
  if (!v) return;
  const key = listKey(ctx);
  const prev = ctx.store.get(key);
  const patchSheet = (sheet) => ctx.store.patch(key, (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? { ...x, sheet, hpState: derive(sheet).hpState } : x)) }));
  // mise à jour immédiate avec le moteur de règles local, corrigée ensuite par la réponse du serveur
  let local = null;
  try { local = applyRule(c.sheet, action, { amount: v.amount }, { lang: ctx.lang }); patchSheet(local.sheet); } catch (e) { /* le serveur tranchera */ }
  try {
    const res = await ctx.api.post(ctx.path(`/characters/${c.id}/actions`), { action, args: { amount: v.amount } }, { label: 'character' });
    if (res.queued) ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' });
    else {
      if (res.character) ctx.store.patch(key, (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? res.character : x)) }));
      // res.q / res.msgs[].m viennent du moteur de règles (dans la langue de l'utilisateur dès qu'il la prend en charge) ;
      // on affiche notre propre message, toujours traduit, et les messages du moteur en complément
      const hp = res.character?.sheet?.hp || local?.sheet?.hp;
      const extra = (res.msgs || []).map((m) => m.m).filter(Boolean).join(' ');
      ctx.toast(ctx.t(dmg ? 'w.perso.damaged' : 'w.perso.healed', { name: c.name, n: v.amount, hp: hp ? `${hp.current}/${hp.max}` : '?' }) + (extra ? ' ' + extra : ''));
      ctx.pushUndo(ctx.t(dmg ? 'w.perso.undoDamage' : 'w.perso.undoHeal', { n: v.amount }), async () => {
        const r = await ctx.api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false });
        if (r.character) ctx.store.patch(key, (d) => d && ({ ...d, items: d.items.map((x) => (x.id === c.id ? r.character : x)) }));
      });
    }
    ctx.play(dmg ? 'tap' : 'ok');
  } catch (e) {
    if (prev) ctx.store.set(key, prev);
    throw e;
  }
}

export default {
  id: 'perso',
  title: 'w.perso.title',
  desc: 'w.perso.desc',
  icon: 'heart',
  sizes: ['s', 'm', 'l'],
  size: 'm',
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    if (q.loading) return '<span class="skel" style="width:60%"></span><span class="skel"></span><span class="skel" style="width:40%"></span>';
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const c = ctx.character;
    if (!c) return `<div class="empty"><p>${th('w.perso.none')}</p></div>`;
    if (!c.sheet) return `<p><b>${esc(c.name)}</b></p><p class="muted">${th('w.perso.noSheet')}</p>`;
    const d = derive(c.sheet);
    const hp = c.sheet.hp || {};
    const pct = hp.max ? Math.round((100 * hp.current) / hp.max) : 0;
    const tone = pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : '';
    const hd = d.hitDice.map((x) => `${x.available} / ${x.max}`).join(' · ') || '—';
    const conds = (c.sheet.conditions || []).map((x) => condName(x));
    const small = ctx.size === 's';
    const head = `<div class="perso-h"><span class="portrait" aria-hidden="true">${esc(initials(c.name))}</span><div><b>${esc(c.name)}</b><div class="small muted">${esc(characterLine(ctx, c, d))}</div></div></div>`;
    const hpRow = `<div class="hp"><div><span class="hp-n">${hp.current}</span> <span class="hp-m">/ ${hp.max} ${th('w.perso.hp')}${hp.temp ? ` · +${hp.temp} ${th('w.perso.temp')}` : ''}</span></div>
      <div class="row nowrap"><button type="button" class="btn chipbtn" data-a="perso-damage">${icon('minus')}<span>${th('w.perso.damage')}</span></button><button type="button" class="btn primary" data-a="perso-heal">${icon('plus')}<span>${th('w.perso.heal')}</span></button></div></div>`;
    const bar = `<div class="bar ${tone}" role="meter" aria-label="${th('w.perso.hp')}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;
    if (small) return `${head}${hpRow}${bar}`;
    const kv = `<div class="kv"><div><span>${th('w.perso.ac')}</span><b>${d.ac}</b></div><div><span>${th('w.perso.hitDice')}</span><b>${esc(hd)}</b></div><div><span>${th('w.perso.condition')}</span><b class="small">${esc(conds.join(', ') || ctx.t('w.perso.noCondition'))}</b></div></div>`;
    return `${head}${hpRow}${bar}${kv}`;
  },
  actions: {
    'perso-damage': (el, ctx) => hpAction(ctx, 'damage'),
    'perso-heal': (el, ctx) => hpAction(ctx, 'heal'),
  },
};
