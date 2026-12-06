/* 2.4 (lot 4, J3) « Créatures du personnage » : interface. Fichier « _ » : pas une vue.
   - fiche : section « Créatures » (familier, destrier, morts-vivants, autres ; formes connues de la Forme sauvage),
     carte de la forme sauvage prise (elle apparaît avec l'effet et disparaît avec lui) ;
   - Mon tour (combat et mode Soirée) : mes créatures, leur tour, leurs attaques, « Faire entrer » dans le combat ;
   - ajout guidé par les règles du dépôt (sorts Find Familiar, Find Steed, Animate Dead ; aptitude Wild Shape), bloc de
     stats tiré de la référence de la campagne (le serveur le relit : celui du client ne sert qu'à l'aperçu).
   Toute écriture passe par act() de _espace.js (moteur local puis serveur : révision, historique, annulation, toast) ;
   ce que le SRD dit qu'on « peut » faire à 0 PV arrive en proposition (bouton), jamais appliqué tout seul. En combat,
   les gestes du meneur passent par le combat (le serveur écrit la fiche, seule vérité des PV). */
import * as S from './_soiree.js';
import { act, rollDice, rollHtml } from './_espace.js';
import { registerGlobalActions } from '../core/actions.js';
import { store } from '../core/store.js';
import { P, icon } from '../core/icons.js';
import { t, th, termText } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { toast, confirm, announce, sheet as openSheet } from '../core/dom.js';
import { openHpPad, hpAction } from '../core/hppad.js';
import { dist } from '../core/units.js';
import { derive } from '../../../shared/rules/character.js';
import { CONDITIONS, DAMAGE_TYPES } from '../../../shared/i18n-terms.js';
import {
  KIND_NAMES, TYPE_NAMES, KIND_SOURCE, CREATURE_TYPES, FAMILIAR_FORMS, UNDEAD_FORMS, creatureName, creatureHpState,
  creatureInitMod, attackBonus, attackExpr, damageExpr, wildFormOf, fightable, wildShapeRules, eligible, crText,
} from '../../../shared/creatures.js';

// icône propre au chantier (dessin original 24×24) : une empreinte
Object.assign(P, {
  crPaw: 'M4.4 10a1.6 2 0 1 0 3.2 0a1.6 2 0 1 0-3.2 0M7.9 6.5a1.6 2 0 1 0 3.2 0a1.6 2 0 1 0-3.2 0M12.9 6.5a1.6 2 0 1 0 3.2 0a1.6 2 0 1 0-3.2 0M16.4 10a1.6 2 0 1 0 3.2 0a1.6 2 0 1 0-3.2 0M12 12.5c-2.6 0-5 2.6-5 4.8 0 1.6 1.2 2.4 2.6 2.4 1 0 1.6-.5 2.4-.5s1.4.5 2.4.5c1.4 0 2.6-.8 2.6-2.4 0-2.2-2.4-4.8-5-4.8z',
});

const LANG = (ctx) => (ctx?.lang === 'en' ? 'en' : 'fr');
const nm = (ctx, c) => creatureName(c, LANG(ctx));
const kindName = (k) => termText(...(KIND_NAMES[k] || KIND_NAMES.other));
const typeName = (ty) => (TYPE_NAMES[ty] ? termText(...TYPE_NAMES[ty]) : String(ty || ''));
const srcTerm = (k) => (KIND_SOURCE[k] ? termText(KIND_SOURCE[k].en, KIND_SOURCE[k].fr) : '');
const signA = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const abMod = (v) => Math.floor(((Number(v) || 10) - 10) / 2);
const safeDerive = (sheet) => { try { return derive(sheet); } catch (e) { return null; } };
const charsKey = (ctx) => ctx.path('/characters');
/** Personnage à jour dans le cache (fiche complète). */
const fresh = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id && x.sheet) || null;
const crOf = (char, id) => (char?.sheet?.creatures || []).find((x) => x.id === id) || null;
const own = (ctx, char) => char?.access === 'owner' && ctx.role !== 'guest';
const monName = (m, lang) => (lang === 'en' ? m.n : m.fr || m.n) || m.n || m.id;
/** Combattant du combat en cours qui porte cette créature, ou null. */
export const crCombatant = (combat, charId, crId) => (combat?.order || []).find((x) => x.creature && x.creature.charId === charId && x.creature.id === crId) || null;
const condName = (id) => { const c = CONDITIONS.find((x) => x.id === id); return c ? termText(c.en, c.fr) : String(id || ''); };

// ------------------------------------------------------------ morceaux d'affichage
function hpLine(ctx, c) {
  if (!c.hp) return '';
  const pct = c.hp.max ? Math.max(0, Math.min(100, Math.round((100 * c.hp.current) / c.hp.max))) : 0;
  const st = creatureHpState(c);
  const tone = st === 'down' ? 'bad' : st === 'bloodied' ? 'warn' : '';
  return `<div class="cr-hp"><span class="cr-hpn"><b class="num">${esc(c.hp.current)}</b><span class="muted">/${esc(c.hp.max)} ${th('w.perso.hp')}</span>${c.hp.temp ? ` <b class="cr-temp">+${esc(c.hp.temp)}</b> <span class="muted small">${th('w.perso.temp')}</span>` : ''}${st === 'down' ? ` <span class="pill bad">${th('cr.combat.out')}</span>` : st === 'bloodied' ? ` <span class="pill warn">${esc(termText('Bloodied', 'En péril'))}</span>` : ''}</span>
    <div class="bar ${tone}" role="meter" aria-label="${esc(t('cr.btn.hpOf', { name: nm(ctx, c) }))}" aria-valuemin="0" aria-valuemax="${esc(c.hp.max)}" aria-valuenow="${esc(c.hp.current)}"><i style="width:${pct}%"></i></div></div>`;
}
function speedsText(st) {
  return Object.entries(st?.speeds || {}).filter(([k, v]) => k !== 'hover' && Number(v) > 0)
    .map(([k, v]) => (k === 'walk' ? dist(Number(v)) : `${t('soir.turn.speed.' + k)} ${dist(Number(v))}`)).join(', ');
}
function condChips(ctx, char, c, canEdit) {
  if (!c.conditions?.length) return '';
  return `<div class="chips cr-conds">${c.conditions.map((x) => (canEdit
    ? `<button type="button" class="chip on" aria-pressed="true" data-a="cr-cond-off" data-char="${esc(char.id)}" data-cr="${esc(c.id)}" data-id="${esc(x)}">${esc(condName(x))}${icon('x')}</button>`
    : `<span class="pill line">${esc(condName(x))}</span>`)).join('')}</div>`;
}
/** Une attaque du bloc : bonus, dégâts, portée ; boutons de jet (toucher, dégâts) pour son joueur. */
function atkRow(ctx, char, c, a, i, d, canRoll) {
  const bonus = attackBonus(a, { spellAttack: d?.spellAttack });
  const dmg = damageExpr(a);
  const reach = a.reach ? dist(a.reach) : '';
  const range = a.range ? String(a.range).split('/').map((x) => dist(Number(x))).join(' / ') : '';
  const types = [a.type, ...(a.plus || []).map((p) => p.type)].filter(Boolean).map((ty) => { const x = DAMAGE_TYPES.find((y) => y.id === ty); return x ? termText(x.en, x.fr) : ty; }).join(' + ');
  const meta = [reach || range, types, a.bonus ? termText('Bonus Action', 'Action bonus') : ''].filter(Boolean).join(' · ');
  const crit = ctx.ui.crCrit === `${char.id}:${c.id}:${i}`;
  const btns = canRoll ? `<span class="row nowrap cr-atkbtns"><button type="button" class="btn sm cr-hit" data-a="cr-atk" data-char="${esc(char.id)}" data-cr="${esc(c.id)}" data-i="${i}" aria-label="${esc(t('cr.atk.rollHit', { atk: a.n, bonus: bonus === null ? t('cr.atk.spellBonus') : signA(bonus) }))}">${icon('target')}<span>${bonus === null ? '?' : esc(signA(bonus))}</span></button>${dmg ? `<button type="button" class="btn sm primary cr-dmg${crit ? ' tb-next' : ''}" data-a="cr-dmg" data-char="${esc(char.id)}" data-cr="${esc(c.id)}" data-i="${i}" aria-label="${esc(t('cr.atk.rollDmg', { atk: a.n, dmg }))}">${icon('sword')}<span>${esc(dmg)}</span></button>` : ''}</span>` : `<span class="num muted">${bonus === null ? '' : esc(signA(bonus))}${dmg ? ` · ${esc(dmg)}` : ''}</span>`;
  return `<li data-key="cr-atk-${esc(c.id)}-${i}"><span class="grow cr-atk-n"><b lang="en">${esc(a.n)}</b>${meta ? `<small class="muted">${esc(meta)}</small>` : ''}${!dmg && a.txt ? `<small class="muted">${esc(t('cr.atk.noDmg'))}</small>` : ''}</span>${btns}</li>`;
}
/** Bloc de stats lisible : taille et type, vitesses, caractéristiques, sens, attaques (jets), traits, autres actions. */
function statsHtml(ctx, char, c, { canRoll = false, open = false } = {}) {
  const st = c.stats;
  if (!st) return c.notes ? `<p class="cr-notes">${esc(c.notes)}</p>` : '';
  const d = safeDerive(char.sheet);
  const abl = t('cr.ab').split(',');
  const line = [st.sz, typeName(c.type || st.ty), st.steed ? '' : t('cr.cr', { cr: crText(st.cr) })].filter(Boolean).join(' · ');
  const atks = st.atk.length ? `<h4 class="cr-h4">${icon('sword')}${th('cr.attacks')}</h4>${c.kind === 'familiar' ? `<p class="hint">${esc(t('cr.atk.familiar', { spell: srcTerm('familiar') }))}</p>` : ''}<ul class="list cr-atks">${st.atk.map((a, i) => atkRow(ctx, char, c, a, i, d, canRoll)).join('')}</ul>` : '';
  const pairs = (title, list) => (list?.length ? `<h4 class="cr-h4">${esc(title)}</h4><dl class="cr-pairs">${list.map(([n, x]) => `<dt lang="en">${esc(n)}</dt><dd lang="en">${esc(x)}</dd>`).join('')}</dl>` : '');
  const roll = ctx.ui.crRoll && ctx.ui.crRoll.cid === char.id && ctx.ui.crRoll.cr === c.id ? rollHtml(ctx, ctx.ui.crRoll, { key: `cr-roll-${c.id}` }) : '';
  const body = `<p class="cr-line small muted">${esc(line)}${st.sen ? ` · <span lang="en">${esc(st.sen)}</span>` : ''}</p>
    <ul class="cr-abl" aria-label="${esc(termText('Ability Scores', 'Caractéristiques'))}">${st.ab.map((v, i) => `<li><small>${esc(abl[i] || '')}</small><b class="num">${esc(v)}</b><span class="num muted">${esc(signA(abMod(v)))}</span></li>`).join('')}</ul>
    ${atks}<div class="cr-rollzone" data-key="cr-rz-${esc(c.id)}">${roll}</div>${pairs(t('cr.traits'), st.tr)}${pairs(t('cr.actions'), st.acts)}${pairs(termText('Bonus Actions', 'Actions bonus'), st.ba)}
    ${c.notes ? `<p class="cr-notes">${esc(c.notes)}</p>` : ''}`;
  return open ? `<div class="cr-statsbox">${body}</div>` : `<details class="cr-more" data-key="cr-more-${esc(c.id)}"${ctx.ui['crOpen:' + c.id] ? ' open' : ''}><summary data-a="cr-open" data-cr="${esc(c.id)}">${icon('scroll')}<span>${th('cr.btn.stats')}</span></summary>${body}</details>`;
}

/** Une créature (carte de la section) : nom, genre, CA, vitesses, PV et boutons, états, bloc de stats. */
function creatureItem(ctx, char, c, combat) {
  const mine = own(ctx, char);
  const cid = esc(char.id), id = esc(c.id);
  const gone = c.active === false;
  const sub = [kindName(c.kind), c.type ? typeName(c.type) : '', c.kind === 'steed' && c.level ? termText(`Level ${c.level}`, `niveau ${c.level}`) : '', c.name && c.stats ? (LANG(ctx) === 'en' ? c.stats.n : c.stats.fr || c.stats.n) : ''].filter(Boolean).join(' · ');
  const sp = speedsText(c.stats);
  const inFight = crCombatant(combat, char.id, c.id);
  const canJoin = mine && combat && !inFight && !gone && (!c.hp || c.hp.current > 0);
  const btns = mine ? `<div class="row cr-btns">
      ${c.hp ? `<button type="button" class="btn sm" data-a="cr-hp" data-k="damage" data-char="${cid}" data-cr="${id}">${icon('minus')}<span>${th('w.perso.damage')}</span></button>
      <button type="button" class="btn sm primary" data-a="cr-hp" data-k="heal" data-char="${cid}" data-cr="${id}">${icon('plus')}<span>${th('w.perso.heal')}</span></button>
      <button type="button" class="btn sm" data-a="cr-hp" data-k="temp" data-char="${cid}" data-cr="${id}" aria-label="${esc(th('espace.hp.temp'))}">${icon('shield')}<span>${th('espace.hp.temp')}</span></button>` : ''}
      <button type="button" class="btn sm" data-a="cr-conds" data-char="${cid}" data-cr="${id}" aria-label="${esc(t('cr.btn.condsOf', { name: nm(ctx, c) }))}">${icon('flame')}<span>${th('cr.btn.conds')}</span></button>
      ${canJoin ? `<button type="button" class="btn sm" data-a="cr-join" data-char="${cid}" data-cr="${id}" aria-label="${esc(t('cr.combat.joinOf', { name: nm(ctx, c) }))}">${icon('sword')}<span>${th('cr.combat.join')}</span></button>` : ''}
      <button type="button" class="iconbtn sm bordered" data-a="cr-menu" data-char="${cid}" data-cr="${id}" aria-label="${esc(t('cr.btn.more', { name: nm(ctx, c) }))}" title="${esc(t('cr.btn.more', { name: nm(ctx, c) }))}">${icon('more')}</button></div>` : '';
  return `<li class="cr-item${gone ? ' cr-gone' : ''}" data-key="cr-${id}">
    <div class="cr-top"><span class="cr-name">${icon(c.kind === 'undead' ? 'skull' : 'crPaw')}<span><b>${esc(nm(ctx, c))}</b>${sub ? `<small class="muted">${esc(sub)}</small>` : ''}</span></span>
      <span class="row nowrap cr-pills">${gone ? `<span class="pill line">${th('cr.gone')}</span>` : ''}${inFight ? `<span class="pill brand">${icon('sword')}${th('cr.combat.in')}</span>` : ''}<span class="pill line">${th('w.perso.ac')} ${esc(c.ac)}</span></span></div>
    ${sp ? `<p class="cr-line small"><span class="muted">${th('cr.speed')}</span> ${esc(sp)}</p>` : ''}
    ${hpLine(ctx, c)}${condChips(ctx, char, c, mine)}${btns}
    ${c.kind === 'undead' && c.since ? `<p class="hint small">${esc(t('cr.since', { date: new Date(c.since).toLocaleDateString(LANG(ctx), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) }))}</p>` : ''}
    ${statsHtml(ctx, char, c, { canRoll: mine })}</li>`;
}

/** Carte de la forme sauvage prise (elle suit l'effet « Wild Shape » de la fiche) : CA, vitesses, attaques, FOR/DEX/CON. */
export function wildFormHtml(ctx, char, { key = 'cr-wild' } = {}) {
  const wf = wildFormOf(char?.sheet);
  if (!wf?.creature) return '';
  const c = wf.creature;
  const mine = own(ctx, char);
  const ws = termText('Wild Shape', 'Forme sauvage');
  return `<section class="card esp-card cr-wild" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h"><div class="card-h"><h2 id="${esc(key)}-h">${icon('crPaw')}<span>${esc(ws)}${LANG(ctx) === 'en' ? ': ' : ' : '}${esc(nm(ctx, c))}</span></h2><span class="pill brand">${th('w.perso.ac')} ${esc(c.ac)}</span></div>
    <p class="hint">${th('cr.ws.keepHp')}</p>
    ${speedsText(c.stats) ? `<p class="cr-line"><span class="muted">${th('cr.speed')}</span> ${esc(speedsText(c.stats))}</p>` : ''}
    ${statsHtml(ctx, char, c, { canRoll: mine, open: true })}
    ${mine ? `<div class="row end"><button type="button" class="btn" data-a="cr-ws-leave" data-char="${esc(char.id)}" data-id="${esc(wf.effect.id)}">${icon('x')}<span>${th('cr.ws.leave')}</span></button></div>` : ''}</section>`;
}

/** Formes connues de la Forme sauvage : règle du niveau, « Prendre cette forme », bloc de chaque forme. */
function wildFormsHtml(ctx, char) {
  const forms = (char.sheet.creatures || []).filter((c) => c.kind === 'wildshape');
  if (!forms.length) return '';
  const mine = own(ctx, char);
  const lv = (char.sheet.classes || []).filter((e) => e.id === 'druid').reduce((n, e) => n + (Number(e.level) || 0), 0);
  const r = wildShapeRules(lv);
  const cur = wildFormOf(char.sheet)?.creature?.id || null;
  return `<div class="cr-forms" data-key="cr-forms"><h3 class="so-h3">${icon('crPaw')}${esc(termText('Wild Shape', 'Forme sauvage'))} · ${th('cr.ws.forms')} <span class="num muted">${forms.length}${r ? `/${r.forms}` : ''}</span></h3>
    ${r ? `<p class="hint">${esc(t('cr.ws.rule', { n: r.forms, lv, cr: crText(r.maxCr), fly: t(r.fly ? 'cr.ws.flyYes' : 'cr.ws.flyNo') }))}</p>` : ''}
    <ul class="list cr-formlist">${forms.map((c) => `<li class="cr-form${cur === c.id ? ' on' : ''}" data-key="cr-f-${esc(c.id)}"><div class="cr-top"><span class="cr-name">${icon('crPaw')}<span><b>${esc(nm(ctx, c))}</b><small class="muted">${esc([t('cr.cr', { cr: crText(c.stats?.cr ?? 0) }), speedsText(c.stats)].filter(Boolean).join(' · '))}</small></span></span><span class="pill line">${th('w.perso.ac')} ${esc(c.ac)}</span></div>
      ${mine ? `<div class="row cr-btns">${cur === c.id ? `<span class="pill brand">${icon('check')}${esc(termText('Wild Shape', 'Forme sauvage'))}</span>` : `<button type="button" class="btn sm primary" data-a="cr-ws-take" data-char="${esc(char.id)}" data-cr="${esc(c.id)}" aria-label="${esc(t('cr.ws.takeOf', { name: nm(ctx, c) }))}">${icon('crPaw')}<span>${th('cr.ws.take')}</span></button>`}
        <button type="button" class="iconbtn sm bordered" data-a="cr-menu" data-char="${esc(char.id)}" data-cr="${esc(c.id)}" aria-label="${esc(t('cr.btn.more', { name: nm(ctx, c) }))}" title="${esc(t('cr.btn.more', { name: nm(ctx, c) }))}">${icon('more')}</button></div>` : ''}
      ${statsHtml(ctx, char, c, { canRoll: false })}</li>`).join('')}</ul></div>`;
}

/** Section « Créatures » de la fiche (sections réordonnables de la fiche complète). */
export function creaturesSection(ctx, char) {
  if (!char?.sheet) return '';
  const list = (char.sheet.creatures || []).filter((c) => c.kind !== 'wildshape');
  const forms = (char.sheet.creatures || []).filter((c) => c.kind === 'wildshape');
  const mine = own(ctx, char);
  if (!mine && !list.length && !forms.length) return '';
  const combat = S.useCombat(ctx).combat;
  return `<section class="card esp-card cr-sec" data-key="creatures" aria-labelledby="cr-h"><div class="card-h"><h2 id="cr-h">${icon('crPaw')}${th('cr.title')}</h2>${mine ? `<button type="button" class="btn ghost sm" data-a="cr-add" data-char="${esc(char.id)}">${icon('plus')}<span>${th('cr.addShort')}</span></button>` : ''}</div>
    ${list.length ? `<ul class="list cr-list">${list.map((c) => creatureItem(ctx, char, c, combat)).join('')}</ul>` : !forms.length ? `<p class="muted small">${th('cr.intro')}</p>` : ''}
    ${wildFormsHtml(ctx, char)}</section>`;
}

/**
 * Mes créatures dans « Mon tour » (combat, mode Soirée) : forme sauvage prise, puis chaque créature qui peut combattre
 * (dans le combat : son initiative, son tour, ses attaques, « Fin du tour » ; sinon « Faire entrer »).
 */
export function creaturesTurnHtml(ctx, char, combat, { key = 'cr-turn' } = {}) {
  if (!char?.sheet) return '';
  const wild = wildFormHtml(ctx, char, { key: `${key}-wild` }).replace('class="card esp-card cr-wild"', 'class="tb-sec cr-wild cr-in"').replace(/<h2 /, '<h3 class="so-h3" ').replace('</h2>', '</h3>');
  const list = fightable(char.sheet);
  const inOrder = (char.sheet.creatures || []).filter((c) => crCombatant(combat, char.id, c.id) && !list.includes(c));
  const all = [...list, ...inOrder];
  if (!all.length) return wild;
  const cid = esc(char.id);
  const rows = all.map((c) => {
    const e = crCombatant(combat, char.id, c.id);
    const turn = !!(e && combat?.turnId === e.id);
    const head = `<div class="cr-top"><span class="cr-name">${icon(c.kind === 'undead' ? 'skull' : 'crPaw')}<span><b>${esc(nm(ctx, c))}</b><small class="muted">${esc([kindName(c.kind), e ? (e.init != null ? t('cr.init', { n: e.init }) : '') : ''].filter(Boolean).join(' · '))}</small></span></span>
      <span class="row nowrap cr-pills">${turn ? `<span class="pill brand">${icon('hourglassTurn')}${esc(t('cr.combat.turn', { name: nm(ctx, c) }))}</span>` : e ? `<span class="pill line">${th('cr.combat.in')}</span>` : ''}<span class="pill line">${th('w.perso.ac')} ${esc(c.ac)}</span></span></div>`;
    const join = !e && combat ? `<button type="button" class="btn sm" data-a="cr-join" data-char="${cid}" data-cr="${esc(c.id)}">${icon('sword')}<span>${esc(t('cr.combat.joinOf', { name: nm(ctx, c) }))}</span></button>` : '';
    const init = e && e.init == null ? `<button type="button" class="btn sm primary" data-a="cr-init" data-char="${cid}" data-cr="${esc(c.id)}" data-id="${esc(e.id)}">${icon('d20')}<span>${th('cr.combat.initRoll')}</span></button>` : '';
    const hpBtns = c.hp ? `<button type="button" class="btn sm" data-a="cr-hp" data-k="damage" data-char="${cid}" data-cr="${esc(c.id)}">${icon('minus')}<span>${th('w.perso.damage')}</span></button><button type="button" class="btn sm" data-a="cr-hp" data-k="heal" data-char="${cid}" data-cr="${esc(c.id)}">${icon('plus')}<span>${th('w.perso.heal')}</span></button>` : '';
    const end = turn ? `<div class="row end"><button type="button" class="btn primary" data-a="cr-end" data-char="${cid}" data-cr="${esc(c.id)}">${icon('check')}<span>${esc(t('cr.combat.end', { name: nm(ctx, c) }))}</span></button></div>` : '';
    return `<li class="cr-item${turn ? ' cr-turn' : ''}" data-key="crt-${esc(c.id)}">${head}${hpLine(ctx, c)}${condChips(ctx, char, c, true)}
      <div class="row cr-btns">${init}${join}${hpBtns}<button type="button" class="btn sm" data-a="cr-conds" data-char="${cid}" data-cr="${esc(c.id)}">${icon('flame')}<span>${th('cr.btn.conds')}</span></button></div>
      ${c.kind === 'steed' && !e ? `<p class="hint small">${th('cr.combat.steedHint')}</p>` : ''}
      ${statsHtml(ctx, char, c, { canRoll: true, open: turn })}${end}</li>`;
  }).join('');
  return `${wild}<div class="tb-sec cr-turnsec" data-key="${esc(key)}"><h3 class="so-h3">${icon('crPaw')}${th('cr.combat.mine')}</h3><ul class="list cr-list">${rows}</ul></div>`;
}

// ------------------------------------------------------------ ajout guidé par les règles
const steedLevel = (sheet) => {
  // le plus haut emplacement de sort disponible du paladin (au moins 2) : une proposition, modifiable
  const lv = Object.entries(sheet?.slots || {}).filter(([, v]) => Number(v?.max) > 0).map(([l]) => Number(l));
  return Math.max(2, Math.min(9, lv.length ? Math.max(...lv) : 2));
};
async function monstersList() {
  const map = await S.loadMonsters();
  return [...(map?.values?.() || [])];
}
/** Ajouter une créature : genre (avec la règle de son sort ou aptitude), puis le formulaire de ce genre. */
export async function addCreatureFlow(ctx, char) {
  const c0 = fresh(ctx, char.id) || char;
  if (!c0?.sheet) return null;
  const kinds = ['familiar', 'steed', 'wildshape', 'undead', 'other'];
  const hint = (k) => t('cr.kindHint.' + k, { spell: srcTerm(k), feat: srcTerm('wildshape') });
  const s = openSheet({
    title: `${icon('crPaw')} ${th('cr.add')}`, cls: 'cr-addsheet',
    body: `<p class="lead">${th('cr.kindQ')}</p><ul class="list cr-kinds">${kinds.map((k) => `<li><button type="button" class="btn block cr-kind" data-kind="${k}">${icon(k === 'undead' ? 'skull' : k === 'other' ? 'plus' : 'crPaw')}<span class="grow"><b>${esc(kindName(k))}</b><small>${esc(hint(k))}</small></span></button></li>`).join('')}</ul>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button>`,
  });
  const kind = await new Promise((resolve) => {
    s.el.addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) { s.close(true); resolve(b.dataset.kind); } });
    s.el.addEventListener('close', () => setTimeout(() => resolve(null), 0), { once: true });
  });
  if (!kind) return null;
  return kindForm(ctx, c0, kind);
}
async function kindForm(ctx, char, kind) {
  const lang = LANG(ctx);
  const mons = kind === 'steed' ? [] : await monstersList();
  const label = (m) => `${monName(m, lang)}${m.cr !== undefined ? ` · ${t('cr.cr', { cr: crText(m.cr) })}` : ''}`;
  const typeField = { id: 'type', label: t('cr.f.type'), type: 'seg', value: kind === 'familiar' ? 'fey' : 'celestial', options: CREATURE_TYPES.map((x) => [x, typeName(x)]) };
  const nameField = { id: 'name', label: t('cr.f.name'), maxlength: 60, placeholder: t('cr.f.namePh') };
  const isBeast = (m) => String(m.ty || '').toLowerCase().startsWith('beast');
  let fields = [], pickList = [];
  const intro = `<p class="hint">${esc(t('cr.kindHint.' + kind, { spell: srcTerm(kind), feat: srcTerm('wildshape') }))}</p>`;
  if (kind === 'familiar') {
    const named = FAMILIAR_FORMS.map((id) => mons.find((m) => m.id === id)).filter(Boolean);
    const others = mons.filter((m) => isBeast(m) && Number(m.cr) === 0 && !FAMILIAR_FORMS.includes(m.id)).sort((a, b) => monName(a, lang).localeCompare(monName(b, lang)));
    pickList = [...named, ...others];
    if (!pickList.length) { toast(t('cr.f.noBeast'), { type: 'warn' }); return null; }
    fields = [{ id: 'ref', label: t('cr.f.form'), type: 'select', value: named[0]?.id || pickList[0].id, options: pickList.map((m) => [m.id, monName(m, lang)]) }, typeField, nameField];
  } else if (kind === 'steed') {
    fields = [{ id: 'level', label: t('cr.f.level'), type: 'number', min: 2, max: 9, value: steedLevel(char.sheet), hint: t('cr.f.levelHint') }, typeField, nameField];
  } else if (kind === 'wildshape') {
    const lv = (char.sheet.classes || []).filter((e) => e.id === 'druid').reduce((n, e) => n + (Number(e.level) || 0), 0);
    const r = wildShapeRules(lv);
    const known = new Set((char.sheet.creatures || []).filter((c) => c.kind === 'wildshape').map((c) => c.ref));
    pickList = mons.filter((m) => isBeast(m) && !known.has(m.id) && (r ? eligible('wildshape', m, { druidLevel: lv }).ok : Number(m.cr) <= 1))
      .sort((a, b) => Number(a.cr) - Number(b.cr) || monName(a, lang).localeCompare(monName(b, lang)));
    if (!pickList.length) { toast(t('cr.f.noBeast'), { type: 'warn' }); return null; }
    fields = [{ id: 'ref', label: t('cr.f.form'), type: 'select', value: pickList[0].id, options: pickList.map((m) => [m.id, label(m)]), hint: r ? t('cr.ws.rule', { n: r.forms, lv, cr: crText(r.maxCr), fly: t(r.fly ? 'cr.ws.flyYes' : 'cr.ws.flyNo') }) : t('cr.ws.noDruid') }];
  } else if (kind === 'undead') {
    pickList = UNDEAD_FORMS.map((id) => mons.find((m) => m.id === id)).filter(Boolean);
    if (!pickList.length) { toast(t('cr.f.noBeast'), { type: 'warn' }); return null; }
    fields = [{ id: 'ref', label: t('cr.f.form'), type: 'seg', value: pickList[0].id, options: pickList.map((m) => [m.id, monName(m, lang)]) }, { id: 'count', label: t('cr.f.count'), type: 'number', min: 1, max: 13, value: 1, hint: t('cr.f.countHint') }, nameField];
  } else {
    fields = [{ id: 'mon', label: t('cr.f.monster'), list: 'cr-mon-list', maxlength: 80, hint: t('cr.f.monsterHint') }, { id: 'name', label: t('cr.f.nameReq'), maxlength: 60 },
      { id: 'hp', label: t('cr.f.hp'), type: 'number', min: 1, max: 9999 }, { id: 'ac', label: t('cr.f.ac'), type: 'number', min: 0, max: 40 }, { id: 'notes', label: t('cr.f.notes'), type: 'textarea', maxlength: 500, rows: 2, full: true }];
  }
  const findMon = (txt) => { const low = String(txt || '').trim().toLowerCase(); return low ? mons.find((m) => [m.n, m.fr, m.id].some((v) => v && String(v).toLowerCase() === low)) || null : null; };
  const datalist = kind === 'other' ? `<datalist id="cr-mon-list">${mons.slice(0, 800).map((m) => `<option value="${esc(monName(m, lang))}"></option>`).join('')}</datalist>` : '';
  const v = await ctx.form({
    title: `${kindName(kind)}`, intro: intro + datalist, fields, ok: t('cr.addShort'),
    onMount: (api) => api.el.querySelector('#f-mon')?.setAttribute('list', 'cr-mon-list'),
    validate: (x) => {
      if (kind !== 'other') return '';
      if (x.mon && !findMon(x.mon)) return t('cr.f.unknown', { name: x.mon });
      return !x.mon && !String(x.name || '').trim() ? t('cr.f.needName') : '';
    },
  });
  if (!v) return null;
  const args = { kind };
  if (v.name && String(v.name).trim()) args.name = String(v.name).trim();
  if (kind === 'familiar' || kind === 'steed') args.type = CREATURE_TYPES.includes(v.type) ? v.type : undefined;
  if (kind === 'steed') args.level = Math.max(2, Math.min(9, Number(v.level) || 2));
  if (kind === 'undead') args.count = Math.max(1, Math.min(13, Number(v.count) || 1));
  let m = null;
  if (kind === 'other') {
    m = findMon(v.mon);
    if (v.hp !== '' && v.hp != null) args.hp = Number(v.hp);
    if (v.ac !== '' && v.ac != null) args.ac = Number(v.ac);
    if (v.notes) args.notes = v.notes;
  } else if (v.ref) m = pickList.find((x) => x.id === v.ref) || null;
  // le bloc sert à l'aperçu immédiat (moteur local) ; le serveur relit celui de la référence de la campagne
  if (m) { args.ref = m.id; args.block = m; }
  return act(ctx, fresh(ctx, char.id) || char, 'creatureAdd', args, { sound: 'ok' });
}

// ------------------------------------------------------------ gestes sur une créature
async function hpFlow(ctx, char, c, mode = 'damage') {
  const r = await openHpPad({ title: `${icon('heart')} ${esc(t('cr.hp.title', { name: nm(ctx, c) }))}`, mode, hp: c.hp });
  if (!r) return null;
  const [action, args] = hpAction(r);
  const op = action === 'tempHp' ? 'temp' : action === 'heal' ? 'heal' : 'damage';
  return act(ctx, fresh(ctx, char.id) || char, 'creatureHp', { id: c.id, op, amount: Number(args.amount) || 0 }, { sound: op === 'heal' ? 'ok' : 'tap' });
}
function condsFlow(ctx, char, c) {
  const body = () => {
    const cur = crOf(fresh(ctx, char.id) || char, c.id) || c;
    const on = new Set(cur.conditions || []);
    return `<p class="hint">${th('cr.conds.hint')}</p><div class="chips so-condchips">${CONDITIONS.filter((x) => x.id !== 'exhaustion').map((x) => `<button type="button" class="chip" data-cond="${esc(x.id)}" aria-pressed="${on.has(x.id)}">${esc(termText(x.en, x.fr))}</button>`).join('')}</div>`;
  };
  const s = openSheet({ title: `${icon('flame')} ${esc(t('cr.btn.condsOf', { name: nm(ctx, c) }))}`, body: body(), foot: `<button type="button" class="btn primary" data-close>${th('ui.close')}</button>` });
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cond]');
    if (!b || b.disabled) return;
    b.disabled = true;
    const on = b.getAttribute('aria-pressed') !== 'true';
    try { await act(ctx, fresh(ctx, char.id) || char, 'creatureCond', { id: c.id, cond: b.dataset.cond, on }, { quiet: true }); } catch (err) { toast(err.message, { type: 'error' }); }
    s.setBody(body());
    s.el.querySelector(`[data-cond="${CSS.escape(b.dataset.cond)}"]`)?.focus();
  });
}
async function settingsFlow(ctx, char, c) {
  const fields = [{ id: 'name', label: t('cr.f.name'), value: c.name || '', maxlength: 60, placeholder: nm(ctx, { ...c, name: '' }) }];
  if (c.kind === 'familiar' || c.kind === 'steed') fields.push({ id: 'type', label: t('cr.f.type'), type: 'seg', value: c.type || (c.kind === 'familiar' ? 'fey' : 'celestial'), options: CREATURE_TYPES.map((x) => [x, typeName(x)]) });
  if (c.kind === 'steed') fields.push({ id: 'level', label: t('cr.f.level'), type: 'number', min: 2, max: 9, value: c.level || 2, hint: t('cr.f.levelHint') });
  if (c.hp && c.kind !== 'steed') fields.push({ id: 'hpMax', label: t('cr.f.hp'), type: 'number', min: 1, max: 9999, value: c.hp.max });
  if (c.kind !== 'steed') fields.push({ id: 'ac', label: t('cr.f.ac'), type: 'number', min: 0, max: 40, value: c.ac });
  fields.push({ id: 'notes', label: t('cr.f.notes'), type: 'textarea', value: c.notes || '', maxlength: 500, rows: 2, full: true });
  const v = await ctx.form({ title: t('cr.set.title', { name: nm(ctx, c) }), fields, ok: t('ui.save') });
  if (!v) return null;
  const args = { id: c.id };
  if (String(v.name || '').trim() !== (c.name || '')) args.name = String(v.name || '').trim();
  if (v.type && v.type !== c.type) args.type = v.type;
  if (c.kind === 'steed' && Number(v.level) !== (c.level || 2)) args.level = Number(v.level);
  if (c.hp && c.kind !== 'steed' && v.hpMax !== '' && Number(v.hpMax) !== c.hp.max) args.hpMax = Number(v.hpMax);
  if (c.kind !== 'steed' && v.ac !== '' && Number(v.ac) !== c.ac) args.ac = Number(v.ac);
  if ((v.notes || '') !== (c.notes || '')) args.notes = v.notes || '';
  if (Object.keys(args).length < 2) return null;
  return act(ctx, fresh(ctx, char.id) || char, 'creatureSet', args);
}
/** Menu « ⋯ » d'une créature : réglages, renvoyée ou rappelée, contrôle repris (Animate Dead), retirer. */
function menuFlow(ctx, char, c) {
  const item = (x, ic, label) => `<div class="menu-row"><button type="button" class="btn block ghost menu-i" data-x="${x}">${icon(ic)}<span>${esc(label)}</span></button></div>`;
  const s = openSheet({
    title: `${icon(c.kind === 'undead' ? 'skull' : 'crPaw')} ${esc(t('cr.menu.title', { name: nm(ctx, c) }))}`, cls: 'cr-menu',
    body: `<div class="menu-sheet"><section class="menu-sec">${item('set', 'gear', t('cr.btn.settings'))}
      ${c.kind !== 'wildshape' ? item('active', c.active === false ? 'undo' : 'moon', t(c.active === false ? 'cr.makePresent' : 'cr.makeGone')) : ''}
      ${c.kind === 'undead' ? item('since', 'refresh', t('cr.reassert', { spell: srcTerm('undead') })) : ''}
      ${item('remove', 'trash', t('cr.remove'))}</section></div>`,
  });
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-x]');
    if (!b) return;
    s.close(null);
    const ch = fresh(ctx, char.id) || char;
    const x = b.dataset.x;
    if (x === 'set') await settingsFlow(ctx, ch, crOf(ch, c.id) || c);
    else if (x === 'active') await act(ctx, ch, 'creatureSet', { id: c.id, active: c.active === false });
    else if (x === 'since') await act(ctx, ch, 'creatureSet', { id: c.id, since: 'now' });
    else if (x === 'remove' && await confirm(t('cr.removeQ', { name: nm(ctx, c) }), { danger: true, ok: t('cr.remove') })) await act(ctx, ch, 'creatureRemove', { id: c.id });
  });
}

// ------------------------------------------------------------ jets (moteur de dés existant)
const DIS_CONDS = ['poisoned', 'prone', 'blinded', 'restrained'];
async function rollAttack(ctx, char, c, i) {
  const a = c.stats?.atk?.[i];
  if (!a) return;
  const d = safeDerive(char.sheet);
  const expr = attackExpr(a, { spellAttack: d?.spellAttack });
  if (!expr) { toast(t('cr.atk.noSpell'), { type: 'warn' }); return; }
  // états de la créature (SRD 5.2.1) : Poisoned, Prone, Blinded, Restrained → désavantage ; Invisible → avantage
  const disWhy = DIS_CONDS.filter((x) => (c.conditions || []).includes(x));
  const adv = (c.conditions || []).includes('invisible'), dis = disWhy.length > 0;
  let label = t('cr.atk.hit', { name: nm(ctx, c), atk: a.n });
  if (adv !== dis) label += ` · ${termText(adv ? 'Advantage' : 'Disadvantage', adv ? 'Avantage' : 'Désavantage')}${t('ui.colon')}${(adv ? ['invisible'] : disWhy).map(condName).join(', ')}`;
  const r = await rollDice(ctx, expr, label, { characterId: char.id, kind: 'attack', nature: 'attack', adv: adv && !dis, dis: dis && !adv });
  if (!r) return;
  ctx.set({ crRoll: { ...r, cid: char.id, cr: c.id }, crCrit: r.crit ? `${char.id}:${c.id}:${i}` : null });
}
async function rollDamage(ctx, char, c, i) {
  const a = c.stats?.atk?.[i];
  if (!a) return;
  const crit = ctx.ui.crCrit === `${char.id}:${c.id}:${i}`;
  const expr = damageExpr(a, { crit });
  if (!expr) { toast(t('cr.atk.noDmg'), { type: 'warn' }); return; }
  const r = await rollDice(ctx, expr, t(crit ? 'cr.atk.dmgCrit' : 'cr.atk.dmg', { name: nm(ctx, c), atk: a.n }), { characterId: char.id, nature: 'damage' });
  if (!r) return;
  ctx.set({ crRoll: { ...r, cid: char.id, cr: c.id }, crCrit: null });
}
/** Faire entrer une créature dans le combat : son jet d'initiative (le destrier partage celle de son cavalier). */
async function joinFlow(ctx, char, c) {
  const combat = S.useCombat(ctx).combat || ctx.store.get(ctx.path('/combat'))?.current;
  if (!combat) return;
  let init = null;
  const rider = (combat.order || []).find((x) => x.kind === 'pc' && x.characterId === char.id);
  if (c.kind !== 'steed' || rider?.init == null) {
    const mod = creatureInitMod(c);
    const r = await rollDice(ctx, `1d20${mod >= 0 ? '+' : ''}${mod}`, t('cr.combat.initLabel', { name: nm(ctx, c) }), { characterId: char.id, kind: 'init', nature: 'init', visibility: 'group' });
    if (!r) return;
    init = r.total;
  }
  await S.combatOp(ctx, 'creatureJoin', { characterId: char.id, creatureId: c.id, ...(init != null ? { init } : {}) });
  toast(init != null ? t('cr.combat.joined', { name: nm(ctx, c), n: init }) : t('cr.combat.joinedSame', { name: nm(ctx, c) }), { type: 'ok' });
  ctx.play?.('ok');
}
async function initFlow(ctx, char, c, combatantId) {
  const mod = creatureInitMod(c);
  const r = await rollDice(ctx, `1d20${mod >= 0 ? '+' : ''}${mod}`, t('cr.combat.initLabel', { name: nm(ctx, c) }), { characterId: char.id, kind: 'init', nature: 'init', visibility: 'group' });
  if (!r) return;
  await S.combatOp(ctx, 'setInit', { id: combatantId, init: r.total });
  announce(t('cr.combat.joined', { name: nm(ctx, c), n: r.total }));
}

/**
 * Forme sauvage depuis une aptitude (fiche, Mon tour) : la forme connue à prendre, ou une forme libre. Renvoie les
 * arguments à ajouter à l'action « feature » ({ creature } ou { form }), {} sans forme connue, ou null (annulé).
 */
export async function wildShapeArgs(ctx, char) {
  const forms = (char?.sheet?.creatures || []).filter((c) => c.kind === 'wildshape');
  if (!forms.length) return {};
  const v = await ctx.form({
    title: termText('Wild Shape', 'Forme sauvage'),
    fields: [{ id: 'creature', label: t('cr.ws.pick'), type: 'select', value: forms[0].id, options: [...forms.map((c) => [c.id, `${nm(ctx, c)} · ${t('w.perso.ac')} ${c.ac}`]), ['', t('cr.ws.free')]] },
      { id: 'form', label: t('cr.ws.freeName'), maxlength: 60 }],
    ok: t('cr.ws.take'),
  });
  if (!v) return null;
  if (v.creature) return { creature: v.creature };
  return v.form ? { form: v.form } : {};
}

// ------------------------------------------------------------ actions (globales : fiche, combat, mode Soirée)
const pick = (ctx, el) => { const ch = fresh(ctx, el.dataset.char); return { ch, c: crOf(ch, el.dataset.cr) }; };
registerGlobalActions({
  'cr-add': (el, ctx) => { const ch = fresh(ctx, el.dataset.char); if (ch) return addCreatureFlow(ctx, ch); return null; },
  'cr-hp': (el, ctx) => { const { ch, c } = pick(ctx, el); return c ? hpFlow(ctx, ch, c, el.dataset.k || 'damage') : null; },
  'cr-conds': (el, ctx) => { const { ch, c } = pick(ctx, el); if (c) condsFlow(ctx, ch, c); },
  'cr-cond-off': (el, ctx) => { const { ch, c } = pick(ctx, el); return c ? act(ctx, ch, 'creatureCond', { id: c.id, cond: el.dataset.id, on: false }, { quiet: true }) : null; },
  'cr-menu': (el, ctx) => { const { ch, c } = pick(ctx, el); if (c) menuFlow(ctx, ch, c); },
  'cr-open': (el, ctx) => { ctx.ui['crOpen:' + el.dataset.cr] = !el.closest('details')?.open; },
  'cr-atk': (el, ctx) => { const { ch, c } = pick(ctx, el); return c ? rollAttack(ctx, ch, c, Number(el.dataset.i)) : null; },
  'cr-dmg': (el, ctx) => { const { ch, c } = pick(ctx, el); return c ? rollDamage(ctx, ch, c, Number(el.dataset.i)) : null; },
  'cr-join': async (el, ctx) => { const { ch, c } = pick(ctx, el); if (!c) return; el.disabled = true; try { await joinFlow(ctx, ch, c); } finally { el.disabled = false; } },
  'cr-init': async (el, ctx) => { const { ch, c } = pick(ctx, el); if (!c) return; el.disabled = true; try { await initFlow(ctx, ch, c, el.dataset.id); } finally { el.disabled = false; } },
  'cr-end': async (el, ctx) => { el.disabled = true; try { await S.combatOp(ctx, 'next'); ctx.play?.('tap'); } finally { el.disabled = false; } },
  'cr-ws-take': (el, ctx) => { const { ch, c } = pick(ctx, el); return c ? act(ctx, ch, 'feature', { id: 'wild-shape', creature: c.id }, { sound: 'ok' }) : null; },
  'cr-ws-leave': (el, ctx) => { const ch = fresh(ctx, el.dataset.char); return ch ? act(ctx, ch, 'effectRemove', { id: el.dataset.id }) : null; },
});
