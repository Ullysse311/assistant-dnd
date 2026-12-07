/* 2.9 (M12) « Suivants et mercenaires » : ce qui sert aussi hors de l'écran Suivants. Fichier « _ » : pas une vue.
   - fiche de jeu d'un suivant (PV, CA, états, bloc de stats et jets d'attaque), partagée avec l'écran Suivants ;
   - Mon tour (combat, mode Soirée) : les suivants que le MJ m'a confiés, leur tour, « Faire entrer », « Fin du tour ».
   Toute écriture passe par le serveur (routes /followers, ou le combat qui les y porte) : PV et états d'un suivant
   n'ont qu'une vérité, son entrée. Rien n'est débité ni appliqué tout seul ici. */
import * as S from './_soiree.js';
import { rollDice, rollHtml } from './_espace.js';
import { registerGlobalActions } from '../core/actions.js';
import { store } from '../core/store.js';
import { P, icon } from '../core/icons.js';
import { t, th, termText } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { toast, announce, sheet as openSheet } from '../core/dom.js';
import { openHpPad, hpAction } from '../core/hppad.js';
import { moduleOn } from '../core/modules.js';
import { dist } from '../core/units.js';
import { CONDITIONS, DAMAGE_TYPES } from '../../../shared/i18n-terms.js';
import { attackBonus, attackExpr, damageExpr, creatureInitMod, crText } from '../../../shared/creatures.js';

// icônes propres au chantier (dessins originaux 24×24) : torche, sac à dos, boussole
Object.assign(P, {
  flTorch: 'M10.2 21.5l.8-8.5h2l.8 8.5zM8.8 13h6.4M12 2.8c2.1 2 3.2 3.6 3.2 5.4A3.2 3.2 0 0 1 12 11.4a3.2 3.2 0 0 1-3.2-3.2c0-1.8 1.1-3.4 3.2-5.4z',
  flPack: 'M7 9a5 5 0 0 1 10 0v11.5H7zM9.5 8.5V6.5a2.5 2.5 0 0 1 5 0v2M7 13.5h10M10 16.5h4',
  flCompass: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8z',
});

/** Suivants que je vois (projection du serveur selon mes droits). */
export const FL_KEY = (ctx) => ctx.path('/followers');
export const ROLE_ICON = { porter: 'flPack', torch: 'flTorch', guard: 'shield', guide: 'flCompass', merc: 'sword', other: 'user' };
export const roleName = (role) => t('fl.role.' + (ROLE_ICON[role] ? role : 'other'));
const signA = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const abMod = (v) => Math.floor(((Number(v) || 10) - 10) / 2);
const condName = (id) => { const c = CONDITIONS.find((x) => x.id === id); return c ? termText(c.en, c.fr) : String(id || ''); };
/** Nom du bloc de stats (« Guard (Garde) »). */
export const blockName = (st) => (st ? termText(st.n || '', st.fr && st.fr !== st.n ? st.fr : null) : '');
/** Le combattant d'un suivant dans le combat en cours, ou null. */
export const flCombatant = (combat, id) => (combat?.order || []).find((x) => x.follower?.id === id) || null;
/** Un suivant de la liste (dernière version connue). */
export const flById = (ctx, id) => (store.get(FL_KEY(ctx))?.items || []).find((x) => x.id === id) || null;
/** Liste des suivants si le module est allumé (sinon rien n'est demandé au serveur). */
export function useFollowers(ctx) {
  if (!moduleOn('suivants') || !ctx.cid) return { data: null };
  return ctx.use(FL_KEY(ctx));
}
/** Recharge ce qui montre des suivants (liste, combat, préparatifs). */
export function refresh(ctx) {
  store.invalidate(FL_KEY(ctx));
  store.invalidate(ctx.path('/combat'));
}

// ------------------------------------------------------------ carte d'une expédition
/**
 * Ligne « Suivants » d'une expédition (views/expeditions.js) : ceux en service que je vois, et le lien vers l'écran
 * Suivants filtré sur la sortie ; « Engager » pour qui la mène. Rien si le module est éteint.
 */
export function expFollowersHtml(ctx, e, { lead = false } = {}) {
  const q = useFollowers(ctx);
  if (!q.data) return '';
  const st = e.data?.status || 'proposed';
  const list = (q.data.items || []).filter((f) => f.expeditionId === e.id && (f.status === 'hired' || st === 'done'));
  if (!list.length && !(lead && (st === 'proposed' || st === 'scheduled'))) return '';
  const href = ctx.href({ cid: ctx.cid, view: 'suivants', id: e.id });
  const names = list.slice(0, 6).map((f) => esc(f.name)).join(', ') + (list.length > 6 ? '…' : '');
  return `<p class="small fl-expline" data-key="xf-${esc(e.id)}">${icon('users')} ${list.length ? `${th('fl.exp.line', { n: list.length })} ${names}` : th('fl.exp.none')} · <a href="${esc(href)}">${th(list.length ? 'fl.exp.see' : 'fl.exp.hire')}</a></p>`;
}

// ------------------------------------------------------------ fiche de jeu
export function hpLine(ctx, f) {
  const hp = f.cr?.hp;
  if (!hp) return f.hpState ? `<span class="pill ${S.hpTone(f.hpState)}">${S.hpWord(f.hpState)}</span>` : '';
  const pct = hp.max ? Math.max(0, Math.min(100, Math.round((100 * hp.current) / hp.max))) : 0;
  const tone = f.hpState === 'down' ? 'bad' : f.hpState === 'bloodied' ? 'warn' : '';
  return `<div class="cr-hp fl-hp"><span class="cr-hpn"><b class="num">${esc(hp.current)}</b><span class="muted">/${esc(hp.max)} ${th('w.perso.hp')}</span>${hp.temp ? ` <b class="cr-temp">+${esc(hp.temp)}</b>` : ''}${f.hpState === 'down' ? ` <span class="pill bad">${th('cr.combat.out')}</span>` : f.hpState === 'bloodied' ? ` <span class="pill warn">${esc(termText('Bloodied', 'En péril'))}</span>` : ''}</span>
    <div class="bar ${tone}" role="meter" aria-label="${esc(t('fl.hpOf', { name: f.name }))}" aria-valuemin="0" aria-valuemax="${esc(hp.max)}" aria-valuenow="${esc(hp.current)}"><i style="width:${pct}%"></i></div></div>`;
}
export function condChips(ctx, f) {
  if (!f.conditions?.length) return '';
  return `<div class="chips cr-conds">${f.conditions.map((x) => (f.canAct
    ? `<button type="button" class="chip on" aria-pressed="true" data-a="fl-cond-off" data-id="${esc(f.id)}" data-cond="${esc(x)}" aria-label="${esc(t('fl.condOff', { cond: condName(x) }))}">${esc(condName(x))}${icon('x')}</button>`
    : `<span class="pill line">${esc(condName(x))}</span>`)).join('')}</div>`;
}
function atkRow(ctx, f, a, i) {
  const bonus = attackBonus(a, {});
  const dmg = damageExpr(a);
  const reach = a.reach ? dist(a.reach) : '';
  const range = a.range ? String(a.range).split('/').map((x) => dist(Number(x))).join(' / ') : '';
  const types = [a.type, ...(a.plus || []).map((p) => p.type)].filter(Boolean).map((ty) => { const x = DAMAGE_TYPES.find((y) => y.id === ty); return x ? termText(x.en, x.fr) : ty; }).join(' + ');
  const meta = [reach || range, types].filter(Boolean).join(' · ');
  const crit = ctx.ui.flCrit === `${f.id}:${i}`;
  const btns = f.canAct && bonus !== null ? `<span class="row nowrap cr-atkbtns"><button type="button" class="btn sm cr-hit" data-a="fl-atk" data-id="${esc(f.id)}" data-i="${i}" aria-label="${esc(t('fl.atk.rollHit', { atk: a.n, bonus: signA(bonus) }))}">${icon('sword')}<span>${esc(signA(bonus))}</span></button>${dmg ? `<button type="button" class="btn sm primary cr-dmg${crit ? ' tb-next' : ''}" data-a="fl-dmg" data-id="${esc(f.id)}" data-i="${i}" aria-label="${esc(t('fl.atk.rollDmg', { atk: a.n, dmg }))}">${icon('flame')}<span>${esc(dmg)}</span></button>` : ''}</span>` : `<span class="num muted">${bonus === null ? '' : esc(signA(bonus))}${dmg ? ` · ${esc(dmg)}` : ''}</span>`;
  return `<li data-key="fl-atk-${esc(f.id)}-${i}"><span class="grow cr-atk-n"><b lang="en">${esc(a.n)}</b>${meta ? `<small class="muted">${esc(meta)}</small>` : ''}</span>${btns}</li>`;
}
/** Bloc de stats lisible : taille, type, FP, caractéristiques, sens, attaques (jets pour qui le contrôle), traits. */
export function statsHtml(ctx, f, { open = false } = {}) {
  const st = f.cr?.stats;
  if (!st) return '';
  const abl = t('cr.ab').split(',');
  const line = [blockName(st), st.sz, st.ty, t('cr.cr', { cr: crText(st.cr) })].filter(Boolean).join(' · ');
  const atks = st.atk?.length ? `<h4 class="cr-h4">${icon('sword')}${th('cr.attacks')}</h4><ul class="list cr-atks">${st.atk.map((a, i) => atkRow(ctx, f, a, i)).join('')}</ul>` : '';
  const pairs = (title, list) => (list?.length ? `<h4 class="cr-h4">${esc(title)}</h4><dl class="cr-pairs">${list.map(([n, x]) => `<dt lang="en">${esc(n)}</dt><dd lang="en">${esc(x)}</dd>`).join('')}</dl>` : '');
  const roll = ctx.ui.flRoll && ctx.ui.flRoll.fl === f.id ? rollHtml(ctx, ctx.ui.flRoll, { key: `fl-roll-${f.id}` }) : '';
  const body = `<p class="cr-line small muted">${esc(line)}${st.sen ? ` · <span lang="en">${esc(st.sen)}</span>` : ''}</p>
    <ul class="cr-abl" aria-label="${esc(termText('Ability Scores', 'Caractéristiques'))}">${(st.ab || []).map((v, i) => `<li><small>${esc(abl[i] || '')}</small><b class="num">${esc(v)}</b><span class="num muted">${esc(signA(abMod(v)))}</span></li>`).join('')}</ul>
    ${atks}<div class="cr-rollzone" data-key="fl-rz-${esc(f.id)}">${roll}</div>${pairs(t('cr.traits'), st.tr)}${pairs(t('cr.actions'), st.acts)}${pairs(termText('Bonus Actions', 'Actions bonus'), st.ba)}`;
  return open ? `<div class="cr-statsbox">${body}</div>` : `<details class="cr-more" data-key="fl-more-${esc(f.id)}"${ctx.ui['flOpen:' + f.id] ? ' open' : ''}><summary data-a="fl-open" data-id="${esc(f.id)}">${icon('scroll')}<span>${th('cr.btn.stats')}</span></summary>${body}</details>`;
}

// ------------------------------------------------------------ Mon tour
/**
 * Suivants que le MJ m'a confiés, dans « Mon tour » (combat, mode Soirée) : dans le combat, leur initiative, leur tour,
 * leurs attaques, « Fin du tour » ; sinon « Faire entrer ». Rien hors combat, rien si le module est éteint.
 */
export function followersTurnHtml(ctx, combat, { key = 'fl-turn' } = {}) {
  if (!combat) return '';
  const q = useFollowers(ctx);
  const list = (q.data?.items || []).filter((f) => f.mine && f.status === 'hired' && (f.active !== false) && (flCombatant(combat, f.id) || f.hpState !== 'down'));
  if (!list.length) return '';
  const rows = list.map((f) => {
    const e = flCombatant(combat, f.id);
    const turn = !!(e && combat.turnId === e.id);
    const head = `<div class="cr-top"><span class="cr-name">${icon(ROLE_ICON[f.role] || 'user')}<span><b>${esc(f.name)}</b><small class="muted">${esc([roleName(f.role), e?.init != null ? t('cr.init', { n: e.init }) : ''].filter(Boolean).join(' · '))}</small></span></span>
      <span class="row cr-pills">${turn ? `<span class="pill brand">${esc(t('cr.combat.turn', { name: f.name }))}</span>` : e ? `<span class="pill line">${th('cr.combat.in')}</span>` : ''}${f.cr ? `<span class="pill line">${th('w.perso.ac')} ${esc(f.cr.ac)}</span>` : ''}</span></div>`;
    const join = !e ? `<button type="button" class="btn sm" data-a="fl-join" data-id="${esc(f.id)}">${icon('sword')}<span>${esc(t('cr.combat.joinOf', { name: f.name }))}</span></button>` : '';
    const btns = `<div class="row cr-btns">${join}<button type="button" class="btn sm" data-a="fl-hp" data-k="damage" data-id="${esc(f.id)}">${icon('minus')}<span>${th('w.perso.damage')}</span></button><button type="button" class="btn sm" data-a="fl-hp" data-k="heal" data-id="${esc(f.id)}">${icon('plus')}<span>${th('w.perso.heal')}</span></button><button type="button" class="btn sm" data-a="fl-conds" data-id="${esc(f.id)}">${icon('flame')}<span>${th('cr.btn.conds')}</span></button></div>`;
    const end = turn ? `<div class="row end"><button type="button" class="btn primary" data-a="fl-end">${icon('check')}<span>${esc(t('cr.combat.end', { name: f.name }))}</span></button></div>` : '';
    return `<li class="cr-item${turn ? ' cr-turn' : ''}" data-key="flt-${esc(f.id)}">${head}${hpLine(ctx, f)}${condChips(ctx, f)}${btns}${statsHtml(ctx, f, { open: turn })}${end}</li>`;
  }).join('');
  return `<div class="tb-sec fl-turnsec" data-key="${esc(key)}"><h3 class="so-h3">${icon('users')}${th('fl.turn.mine')}</h3><ul class="list cr-list">${rows}</ul></div>`;
}

// ------------------------------------------------------------ gestes (PV, états, combat, jets)
/** PV, états : route du suivant (le MJ, le MJ de la sortie, le joueur qui le contrôle ; vérifié par le serveur). */
export async function actOn(ctx, f, body, { sound = 'tap' } = {}) {
  try {
    const r = await ctx.api.post(ctx.path(`/followers/${encodeURIComponent(f.id)}/act`), body, { queue: false });
    refresh(ctx);
    ctx.play?.(sound);
    return r;
  } catch (e) { toast(e.message, { type: 'error' }); return null; }
}
export async function hpFlow(ctx, f, mode = 'damage') {
  const r = await openHpPad({ title: `${icon('heart')} ${esc(t('fl.hpOf', { name: f.name }))}`, mode, hp: f.cr?.hp || null });
  if (!r) return null;
  const [action, args] = hpAction(r);
  const op = action === 'tempHp' ? 'temp' : action === 'heal' ? 'heal' : 'damage';
  return actOn(ctx, f, { hp: { op, amount: Number(args.amount) || 0 } }, { sound: op === 'heal' ? 'ok' : 'tap' });
}
export function condsFlow(ctx, f) {
  let cur = new Set(f.conditions || []);
  const body = () => `<p class="hint">${th('cr.conds.hint')}</p><div class="chips so-condchips">${CONDITIONS.filter((x) => x.id !== 'exhaustion').map((x) => `<button type="button" class="chip" data-cond="${esc(x.id)}" aria-pressed="${cur.has(x.id)}">${esc(termText(x.en, x.fr))}</button>`).join('')}</div>`;
  const s = openSheet({ title: `${icon('flame')} ${esc(t('fl.condsOf', { name: f.name }))}`, body: body(), foot: `<button type="button" class="btn primary" data-close>${th('ui.close')}</button>` });
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cond]');
    if (!b || b.disabled) return;
    b.disabled = true;
    const next = new Set(cur);
    if (next.has(b.dataset.cond)) next.delete(b.dataset.cond); else next.add(b.dataset.cond);
    const r = await actOn(ctx, f, { conditions: [...next] });
    if (r) cur = new Set(r.follower?.conditions || [...next]);
    s.setBody(body());
    s.el.querySelector(`[data-cond="${CSS.escape(b.dataset.cond)}"]`)?.focus();
  });
}
const DIS_CONDS = ['poisoned', 'prone', 'blinded', 'restrained'];
export async function rollAttack(ctx, f, i) {
  const a = f.cr?.stats?.atk?.[i];
  const expr = a ? attackExpr(a, {}) : '';
  if (!expr) return;
  const disWhy = DIS_CONDS.filter((x) => (f.conditions || []).includes(x));
  const adv = (f.conditions || []).includes('invisible'), dis = disWhy.length > 0;
  let label = t('fl.atk.hit', { name: f.name, atk: a.n });
  if (adv !== dis) label += ` · ${termText(adv ? 'Advantage' : 'Disadvantage', adv ? 'Avantage' : 'Désavantage')}${t('ui.colon')}${(adv ? ['invisible'] : disWhy).map(condName).join(', ')}`;
  const r = await rollDice(ctx, expr, label, { kind: 'attack', nature: 'attack', adv: adv && !dis, dis: dis && !adv });
  if (r) ctx.set({ flRoll: { ...r, fl: f.id }, flCrit: r.crit ? `${f.id}:${i}` : null });
}
export async function rollDamage(ctx, f, i) {
  const a = f.cr?.stats?.atk?.[i];
  if (!a) return;
  const crit = ctx.ui.flCrit === `${f.id}:${i}`;
  const expr = damageExpr(a, { crit });
  if (!expr) return;
  const r = await rollDice(ctx, expr, t(crit ? 'fl.atk.dmgCrit' : 'fl.atk.dmg', { name: f.name, atk: a.n }), { nature: 'damage' });
  if (r) ctx.set({ flRoll: { ...r, fl: f.id }, flCrit: null });
}
/** Faire entrer un suivant dans le combat : son jet d'initiative (bloc : init, sinon Dextérité), visible du groupe. */
export async function joinFlow(ctx, f) {
  const mod = creatureInitMod(f.cr || {});
  const r = await rollDice(ctx, `1d20${mod >= 0 ? '+' : ''}${mod}`, t('cr.combat.initLabel', { name: f.name }), { kind: 'init', nature: 'init', visibility: 'group' });
  if (!r) return;
  try {
    await S.combatOp(ctx, 'followerJoin', { followerId: f.id, init: r.total });
    toast(t('cr.combat.joined', { name: f.name, n: r.total }), { type: 'ok' });
    announce(t('cr.combat.joined', { name: f.name, n: r.total }));
    ctx.play?.('ok');
  } catch (e) { toast(e.message, { type: 'error' }); }
}

const pick = (ctx, el) => flById(ctx, el.dataset.id);
registerGlobalActions({
  'fl-hp': (el, ctx) => { const f = pick(ctx, el); return f ? hpFlow(ctx, f, el.dataset.k || 'damage') : null; },
  'fl-conds': (el, ctx) => { const f = pick(ctx, el); if (f) condsFlow(ctx, f); },
  'fl-cond-off': (el, ctx) => { const f = pick(ctx, el); return f ? actOn(ctx, f, { conditions: (f.conditions || []).filter((x) => x !== el.dataset.cond) }) : null; },
  'fl-open': (el, ctx) => { ctx.ui['flOpen:' + el.dataset.id] = !el.closest('details')?.open; },
  'fl-atk': (el, ctx) => { const f = pick(ctx, el); return f ? rollAttack(ctx, f, Number(el.dataset.i)) : null; },
  'fl-dmg': (el, ctx) => { const f = pick(ctx, el); return f ? rollDamage(ctx, f, Number(el.dataset.i)) : null; },
  'fl-join': async (el, ctx) => { const f = pick(ctx, el); if (!f) return; el.disabled = true; try { await joinFlow(ctx, f); } finally { el.disabled = false; } },
  'fl-end': async (el, ctx) => { el.disabled = true; try { await S.combatOp(ctx, 'next'); ctx.play?.('tap'); } catch (e) { toast(e.message, { type: 'error' }); } finally { el.disabled = false; } },
});
