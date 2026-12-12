/* Vue « Dés » (id des) : lanceur (gros boutons, expression libre, avantage / désavantage, Luck halfelin si la fiche
   l'a, visibilité Privé / MJ / Groupe), historique (le mien, et les jets publics des autres en temps réel) et
   statistiques (les miennes, celles des membres qui l'acceptent, « dé maudit » et « dé béni », consentement expliqué). */
import * as S from './_soiree.js';
import { diceBadges } from './_soiree-logic.js';
import { roll } from '../../../shared/rules/dice.js';
import { derive } from '../../../shared/rules/character.js';
import { physicalDice, setPhysicalDice, askGiven } from './_soiree-des.js';
import { afterRoll, myLook, inlineDiceHtml, lookStyle, dieSvg, looksKey, revoir, d3Possible } from './_des-fx.js';
import { rollMarks } from '../../../shared/dicelook.js';
import { savedRollsHtml, savedRollFor } from './_jets-enreg.js';
import { registerGlobalActions } from '../core/actions.js';

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];
const MODES = ['normal', 'adv', 'dis'];
const histKey = (ctx, mine) => ctx.path(`/dice?limit=30${mine ? '&mine=1' : ''}`);
const momentsKey = (ctx) => ctx.path('/dice/moments');
const statsKey = (ctx) => ctx.path('/dice/stats');

function sheetInfo(ctx) {
  const c = ctx.character;
  if (!c?.sheet) return null;
  try { const d = derive(c.sheet); return { luck: !!d.luck, init: d.init - d.d20malus, name: c.name, id: c.id }; } catch (e) { return null; }
}
const modeOf = (ctx) => (MODES.includes(ctx.ui.mode) ? ctx.ui.mode : 'normal');
const visOf = (ctx) => (S.VIS.includes(ctx.ui.vis) ? ctx.ui.vis : S.VIS.includes(ctx.prefs.defaultVisibility) ? ctx.prefs.defaultVisibility : 'private');
const luckOn = (ctx, info) => !!info?.luck && ctx.ui.luck !== false && ctx.prefs?.soireeLuck !== false;
const signed = (n) => `${n >= 0 ? '+' : ''}${n}`;

/**
 * Lance une expression (jet enregistré par le serveur, avec mon personnage actif) ; hors ligne, jet local signalé.
 * o : { label, adv, dis, vis }. Demande confirmation avant le premier jet public. Renvoie le résultat (ou null).
 */
export async function rollDice(ctx, expr, { label = '', adv = false, dis = false, vis = 'private', float = true, onLand = null } = {}) {
  const info = sheetInfo(ctx);
  const a = !!adv, d = !!dis;
  const visibility = S.VIS.includes(vis) ? vis : 'private';
  try { roll(expr); } catch (e) { ctx.toast(ctx.t('w.des.invalid'), { type: 'warn' }); return null; }
  if (visibility === 'group' && !(await S.confirmGroupOnce(ctx))) return null;
  // dés physiques (chantier F) : « J'ai lancé : __ » ; l'appli ajoute les modificateurs et signale 20 et 1 naturels
  let phys = {};
  if (physicalDice(ctx)) {
    const g = await askGiven(ctx, { expr, label, adv: a, dis: d });
    if (g === null) return null;
    if (g) phys = { ...(g.given ? { given: g.given } : {}), ...(g.dice ? { dice: g.dice } : {}) };
  }
  let r;
  try {
    const res = await ctx.api.post(ctx.path('/dice'), { expr, label, visibility, characterId: info?.id || null, adv: a, dis: d, luck: luckOn(ctx, info), ...phys }, { queue: false });
    r = { ...res.result, id: res.id, label, visibility, local: false, look: res.look, req: { expr, label, adv: a, dis: d, visibility } };
    ctx.store.invalidate(ctx.path('/dice'));
  } catch (e) {
    if (!e.offline) throw e;
    r = { ...roll(expr, { label, adv: a, dis: d, luck: luckOn(ctx, info), lang: ctx.lang, ...phys }), label, visibility, local: true, req: { expr, label, adv: a, dis: d, visibility } };
  }
  // son des dés et petite carte animée (l'écran Dés anime le jet dans son propre résultat : float = false)
  afterRoll(ctx, r, { look: r.look, float, onLand: onLand ? () => onLand(r) : null });
  ctx.announce(ctx.t('w.des.result', { expr, total: r.total }));
  return r;
}

async function viewRoll(ctx, expr, label) {
  const mode = modeOf(ctx);
  // 3.0 (VP4) : avec les dés 3D, le résultat se montre quand les dés sont posés (onLand)
  const r = await rollDice(ctx, expr, { label, adv: mode === 'adv', dis: mode === 'dis', vis: visOf(ctx), float: false, onLand: (x) => { x.d3done = true; if (ctx.ui.last === x) ctx.render(); } });
  if (r) {
    const lab = document.getElementById('ds-label');
    if (lab && label && lab.value.trim() === label) lab.value = '';
    ctx.set({ last: r });
  }
  return r;
}

/** Geste signature d'un jet (contrat commun des apparences) : critique, echec ou normal. */
export const gesteDe = (mk) => (mk?.crit ? 'critique' : mk?.fumble ? 'echec' : 'normal');

function resultHtml(ctx, r, info) {
  const { th, esc, icon } = ctx;
  if (!r) return `<div class="so-result so-result-empty" data-key="res"><span class="muted">${th('soiree.dice.ready')}</span></div>`;
  const notes = (r.notes || []).filter(Boolean);
  const luckDone = notes.some((n) => /luck/i.test(n));
  const canLuck = info?.luck && r.nat === 1 && !luckDone && !r.luckReroll; // dé physique : la relance est proposée (offers)
  // dés du jet, à mes couleurs (animation en CSS jouée une fois à l'arrivée du jet ; figés si les animations sont
  // réduites ou si « Animer mes jets » est coupé)
  const dz = inlineDiceHtml(r, myLook(ctx, r.look), { key: 'dzres', still: ctx.prefs?.diceAnim === false || !!r.d3 });
  const wait = r.d3 && !r.d3done; // dés 3D en train de rouler : le total attend qu'ils se posent
  // coup critique et échec automatique : attaques seulement, comme l'écran de table ; sinon 20 ou 1 naturel
  const mk = rollMarks(r);
  const mark = mk.crit ? ` <span class="pill ok">${th('w.des.crit')}</span>` : mk.fumble ? ` <span class="pill bad">${th('w.des.fumble')}</span>`
    : mk.nat20 ? ` <span class="pill">${th('dz.nat20')}</span>` : mk.nat1 ? ` <span class="pill">${th('dz.nat1')}</span>` : '';
  // 4.0 (apparences-a) : contrat des gestes signature (styles/apparences/traitements.css) : data-geste, geste-joue une
  // fois les dés posés, geste-chiffre recréé à chaque jet (son animation ne se joue qu'une fois)
  return `<div class="so-result${mk.crit ? ' crit' : mk.fumble ? ' fumble' : ''}${dz ? ' so-hasdz' : ''}${wait ? ' dz-await' : ' geste-joue'}" data-key="res" data-geste="${gesteDe(mk)}"${r.d3 ? ` data-d3="${wait ? 'roule' : 'pose'}"` : ''}>
    ${dz}<span class="so-total num geste-chiffre" data-key="tot-${esc(r.id || r.t || '')}">${esc(r.total)}</span>
    <div class="so-rdet"><b>${esc(r.label || r.expr)}</b>${r.label ? ` <span class="muted">${esc(r.expr)}</span>` : ''}${r.adv ? ` <span class="pill ok">${th('soiree.dice.adv')}</span>` : ''}${r.dis ? ` <span class="pill warn">${th('soiree.dice.dis')}</span>` : ''}
      <br><span class="muted">${esc(r.detail || '')}</span>${mark}
      ${notes.length ? `<br><span class="small">${esc(notes.join(' · '))}</span>` : ''}
      <br><span class="small muted">${icon(r.visibility === 'private' ? 'lock' : r.visibility === 'gm' ? 'eye' : 'users')} ${th('vis.long.' + (r.visibility || 'private'))}${r.local ? ' · ' + th('w.des.local') : ''}</span>
      ${canLuck ? `<br><button type="button" class="btn sm primary" data-a="ds-luck">${icon('star')}<span>${th('soiree.dice.luckReroll')}</span></button>` : ''}</div>
  </div>`;
}

function rollerHtml(ctx) {
  const { th, esc, icon } = ctx;
  const info = sheetInfo(ctx);
  const mode = modeOf(ctx);
  const guest = S.isGuest(ctx);
  if (guest) return `<section class="card" data-key="roller"><p class="muted">${th('soiree.dice.guest')}</p></section>`;
  const quick = info ? `<div class="row so-quickrolls" data-key="quick">
      <button type="button" class="btn sm" data-a="ds-roll" data-e="1d20${signed(info.init)}" data-l="${esc(ctx.t('soiree.combat.initLabel'))}">${icon('bolt')}<span>${th('soiree.dice.init', { mod: signed(info.init) })}</span></button>
      <button type="button" class="btn sm" data-a="ds-roll" data-e="1d20" data-l="${esc(ctx.termText('Death Saving Throw', 'Jet de sauvegarde contre la mort'))}">${icon('heart')}<span>${ctx.term('Death Saving Throw', 'Jet de sauvegarde contre la mort')}</span></button></div>` : '';
  return `<section class="card so-roller" data-key="roller" aria-labelledby="so-roll-h">
    <div class="card-h"><h2 id="so-roll-h">${icon('d20')}<span>${th('soiree.dice.roller')}</span></h2><a class="btn sm ghost dz-looklink" data-key="dzlink" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'des' }))}"><span class="dz-chip" style="${lookStyle(myLook(ctx))}">${dieSvg({ f: 20, v: '' }, myLook(ctx), { id: 'dzlinkdie' })}</span><span>${th('dz.link')}</span></a>${info?.luck ? `<label class="check so-luck"><input type="checkbox" data-a="ds-luckon"${luckOn(ctx, info) ? ' checked' : ''}><span>${ctx.term('Luck', 'Chance')}<small>${th('soiree.dice.luckHint')}</small></span></label>` : ''}</div>
    <div class="row sv-dicepref" data-key="dicepref"><span class="small"><b>${th('soir.dice.pref')}</b></span><span class="seg sm" role="radiogroup" aria-label="${th('soir.dice.pref')}">${['app', 'physical'].map((v) => `<label><input type="radio" name="ds-dice" value="${v}" data-a="ds-dice"${(physicalDice(ctx) ? 'physical' : 'app') === v ? ' checked' : ''}><span>${th('soir.dice.pref.' + v)}</span></label>`).join('')}</span></div>
    ${resultHtml(ctx, ctx.ui.last, info)}${ctx.ui.last?.physical ? `<p class="hint" data-key="physhint">${th('soir.dice.physResult')}</p>` : ''}
    <div class="so-dice" role="group" aria-label="${th('soiree.dice.dice')}">${DICE.map((d) => `<button type="button" class="btn so-die" data-a="ds-roll" data-e="1${d}" aria-label="${th('w.des.rollOne', { die: d })}">${d}</button>`).join('')}</div>
    <form class="row nowrap so-exprf" data-form="ds-expr"><label class="sr" for="ds-expr">${th('w.des.expr')}</label>
      <input id="ds-expr" name="expr" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="1d20+5, 2d6+3, 4d6kh3" maxlength="60" data-keep="1">
      <label class="sr" for="ds-label">${th('soiree.dice.label')}</label><input id="ds-label" name="label" type="text" maxlength="60" placeholder="${th('soiree.dice.labelPh')}" data-keep="1" class="so-labin">
      <button type="submit" class="btn primary">${th('w.des.roll')}</button></form>
    <div class="row between">
      <span class="seg sm" role="radiogroup" aria-label="${th('soiree.dice.mode')}">${MODES.map((m) => `<label><input type="radio" name="ds-mode" value="${m}" data-a="ds-mode"${m === mode ? ' checked' : ''}><span>${th('soiree.dice.' + m)}</span></label>`).join('')}</span>
      ${S.visSeg(ctx, { name: 'ds-vis', value: visOf(ctx), action: 'ds-vis', label: ctx.t('w.des.visibility') })}
    </div>
    ${quick}
  </section>`;
}

function histHtml(ctx) {
  const { th, esc, icon } = ctx;
  const mine = ctx.ui.hist === 'mine';
  const q = ctx.use(histKey(ctx, mine));
  const items = q.data?.items || [];
  // 3.0 (VP36) : « Revoir » rejoue en 3D un jet tiré par l'application (graine du serveur), là où la 3D est possible
  const replay = d3Possible() && ctx.prefs?.dice3d !== false;
  const body = q.loading ? S.skel(4) : q.error ? S.errBox(ctx, q.error, 'ds-retry') : items.length
    ? `<ul class="list so-hist">${items.map((x) => `<li data-key="h-${esc(x.id)}" class="${x.userId === ctx.me?.id ? 'so-me' : ''}">${x.look ? `<span class="dz-chip" style="${lookStyle(x.look)}">${dieSvg({ f: 20, v: '' }, x.look, { id: `hc${esc(x.id)}` })}</span>` : ''}<span class="grow"><span class="t">${esc(x.userName || '')}</span> <span class="s">· ${esc(x.label || x.expr)}${x.label ? ` (${esc(x.expr)})` : ''}</span><br><span class="s">${esc(x.result?.detail || '')}${(x.result?.notes || []).length ? ' · ' + esc(x.result.notes.join(' · ')) : ''}</span></span>
        <span class="so-hr"><b class="num so-htotal${((m) => (m.crit ? ' ok' : m.fumble ? ' bad' : ''))(rollMarks(x))}">${esc(x.result?.total)}</b><span class="s">${x.visibility !== 'group' ? icon(x.visibility === 'gm' ? 'eye' : 'lock') : ''} ${esc(ctx.fmtRel(x.createdAt))}</span>${S.isGm(ctx) && x.visibility === 'group' && Number.isSafeInteger(x.result?.seed) ? `<button type="button" class="iconbtn sm d3-choisir${x.result?.moment ? ' on' : ''}" data-a="d3-moment" data-id="${esc(x.id)}" data-on="${x.result?.moment ? '0' : '1'}" aria-pressed="${x.result?.moment ? 'true' : 'false'}" aria-label="${esc(ctx.t(x.result?.moment ? 'd3.moment.unchoose' : 'd3.moment.choose'))}" title="${esc(ctx.t(x.result?.moment ? 'd3.moment.unchoose' : 'd3.moment.choose'))}">${icon('star')}</button>` : ''}${x.visibility === 'group' && ((m) => m.crit || m.nat20)(rollMarks(x)) ? `<button type="button" class="iconbtn sm ss-crit" data-a="ds-souvenir" data-id="${esc(x.id)}" aria-label="${esc(ctx.t('ss.card.critOf', { total: x.result?.total }))}" title="${esc(ctx.t('ss.card.make'))}">${icon('spark')}</button>` : ''}${replay && Number.isSafeInteger(x.result?.seed) ? `<button type="button" class="btn sm ghost d3-revoir" data-a="ds-revoir" data-id="${esc(x.id)}" aria-label="${esc(ctx.t('d3.replay.label'))}" title="${esc(ctx.t('d3.replay.label'))}">${icon('refresh')}<span>${th('d3.replay')}</span></button>` : ''}</span></li>`).join('')}</ul>`
    : `<div class="empty"><p>${th('soiree.dice.noHist')}</p></div>`;
  return `<section class="card so-histcard" data-key="hist" aria-labelledby="so-hist-h"><div class="card-h"><h2 id="so-hist-h">${icon('clock')}<span>${th('soiree.dice.history')}</span></h2>
    <span class="seg sm" role="radiogroup" aria-label="${th('soiree.dice.history')}"><label><input type="radio" name="ds-hist" value="all" data-a="ds-hist"${mine ? '' : ' checked'}><span>${th('soiree.dice.histAll')}</span></label><label><input type="radio" name="ds-hist" value="mine" data-a="ds-hist"${mine ? ' checked' : ''}><span>${th('soiree.dice.histMine')}</span></label></span></div>
    ${body}<p class="hint">${th('soiree.dice.histHint')}</p></section>`;
}

/**
 * Ralenti du soir (3.0, VP36) : le jet décisif de la soirée rejoué en 3D, au ralenti, sous trois angles. Jets choisis par
 * le MJ, puis proposés par le serveur (coups critiques publics, dégâts qui ont abattu le plus gros adversaire). Le MJ
 * choisit d'une touche (étoile) ; rien n'apparaît tant qu'il n'y a ni choix ni proposition (sauf pour le MJ : l'aide).
 */
function momentsHtml(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(momentsKey(ctx));
  const d = q.data;
  const items = [...(d?.chosen || []), ...(d?.proposed || [])].slice(0, 6);
  if (!items.length && !S.isGm(ctx)) return '';
  const why = (x) => (x.why === 'chosen' ? th('d3.moment.why.chosen') : x.why === 'boss' ? th('d3.moment.why.boss', { foe: x.foe || '' }) : ctx.term('Critical Hit', 'Coup critique'));
  const row = (x) => `<li data-key="mo-${esc(x.id)}" class="d3-mo d3-mo-${esc(x.why)}">${x.look ? `<span class="dz-chip" style="${lookStyle(x.look)}">${dieSvg({ f: 20, v: '' }, x.look, { id: `mo${esc(x.id)}` })}</span>` : ''}
      <span class="grow"><span class="t">${esc(x.userName || '')}</span> <span class="s">· ${esc(x.label || x.expr)}</span><br><span class="pill ${x.why === 'chosen' ? 'brand' : x.why === 'boss' ? 'bad' : 'ok'} sm">${icon(x.why === 'chosen' ? 'star' : x.why === 'boss' ? 'sword' : 'spark')}${why(x)}</span></span>
      <b class="num so-htotal">${esc(x.result?.total)}</b>
      <button type="button" class="btn sm primary" data-a="d3-ralenti" data-id="${esc(x.id)}">${icon('refresh')}<span>${th('d3.ralenti.play')}</span></button>
      ${S.isGm(ctx) ? `<button type="button" class="iconbtn sm d3-choisir${x.why === 'chosen' ? ' on' : ''}" data-a="d3-moment" data-id="${esc(x.id)}" data-on="${x.why === 'chosen' ? '0' : '1'}" aria-pressed="${x.why === 'chosen'}" aria-label="${esc(ctx.t(x.why === 'chosen' ? 'd3.moment.unchoose' : 'd3.moment.choose'))}" title="${esc(ctx.t(x.why === 'chosen' ? 'd3.moment.unchoose' : 'd3.moment.choose'))}">${icon('star')}</button>` : ''}</li>`;
  const body = q.loading ? S.skel(2) : q.error ? S.errBox(ctx, q.error, 'ds-retry') : items.length ? `<ul class="list d3-moments">${items.map(row).join('')}</ul>` : `<div class="empty"><p>${th('d3.moment.empty')}</p></div>`;
  return `<section class="card d3-momentscard" data-key="moments" aria-labelledby="d3-mo-h"><div class="card-h"><h2 id="d3-mo-h">${icon('hourglass')}<span>${th('d3.ralenti.title')}</span></h2></div>
    ${body}<p class="hint">${th(S.isGm(ctx) ? 'd3.moment.hintGm' : 'd3.moment.hint')}</p></section>`;
}

function statsHtml(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(statsKey(ctx));
  const consent = ctx.prefs?.diceStats === true;
  const d = q.data;
  const items = d?.items || [];
  const me = items.find((x) => x.me);
  const others = items.filter((x) => !x.me);
  const avg = (x) => (x.avg == null ? '—' : ctx.fmtNum(x.avg, { maximumFractionDigits: 2 }));
  const row = (x) => `<tr data-key="s-${esc(x.userId)}"${x.me ? ' class="so-me"' : ''}><th scope="row">${esc(x.name)}${x.me ? ` <span class="muted small">(${th('soiree.dice.you')})</span>` : ''}</th><td class="num">${esc(x.rolls)}</td><td class="num">${esc(x.d20)}</td><td class="num"><b>${avg(x)}</b></td><td class="num">${esc(x.nat20)}</td><td class="num">${esc(x.nat1)}</td></tr>`;
  const badges = diceBadges(d).map((b) => `<span class="pill ${b.kind === 'cursed' ? 'bad' : 'ok'} so-badgepill">${icon(b.kind === 'cursed' ? 'skull' : 'star')}${th('soiree.dice.' + b.kind, { name: b.name, avg: ctx.fmtNum(b.avg, { maximumFractionDigits: 2 }) })}</span>`).join('');
  const table = q.loading ? S.skel(3) : q.error ? S.errBox(ctx, q.error, 'ds-retry') : `<div class="so-tablewrap"><table class="so-table"><caption class="sr">${th('soiree.dice.stats')}</caption>
      <thead><tr><th scope="col">${th('soiree.dice.who')}</th><th scope="col">${th('soiree.dice.rolls')}</th><th scope="col">d20</th><th scope="col">${th('soiree.dice.avg')}</th><th scope="col">${th('soiree.dice.nat20')}</th><th scope="col">${th('soiree.dice.nat1')}</th></tr></thead>
      <tbody>${me ? row(me) : ''}${others.map(row).join('')}</tbody></table></div>
      ${others.length ? '' : `<p class="hint">${th('soiree.dice.noOthers')}</p>`}
      ${badges ? `<div class="chips" data-key="badges">${badges}</div>` : `<p class="hint">${th('soiree.dice.badgesHint')}</p>`}`;
  return `<section class="card so-stats" data-key="stats" aria-labelledby="so-stats-h"><div class="card-h"><h2 id="so-stats-h">${icon('sliders')}<span>${th('soiree.dice.stats')}</span></h2></div>
    ${table}
    ${S.isGuest(ctx) ? '' : `<div class="so-consent priv" data-key="consent"><label class="check"><input type="checkbox" data-a="ds-consent"${consent ? ' checked' : ''}><span>${th('soiree.dice.consent')}<small>${th('soiree.dice.consentHint')}</small></span></label></div>`}
  </section>`;
}

/** Mes jets enregistrés (2.3, J6) : ceux du personnage actif, lancés avec le mode et la visibilité de cet écran. */
function savedHtml(ctx) {
  const c = ctx.character;
  if (S.isGuest(ctx) || !c?.sheet || !(c.mine || c.access === 'owner')) return '';
  return savedRollsHtml(ctx, c, { key: 'ds-saved' });
}

export default {
  id: 'des', scope: 'campaign', title: 'nav.des', icon: 'dice', nav: true, order: 30,

  render(ctx) {
    const { th } = ctx;
    if (ctx.cid) ctx.use(looksKey(ctx.cid)); // apparence attribuée par la campagne (mes dés par défaut)
    return `<header class="view-h" data-key="head"><div><h1>${th('soiree.dice.title')}</h1><p>${th('soiree.dice.sub')}</p></div>${S.headTools(ctx)}</header>
      <div class="so-grid2">${rollerHtml(ctx)}${histHtml(ctx)}</div>${momentsHtml(ctx)}${savedHtml(ctx)}${statsHtml(ctx)}`;
  },

  actions: {
    // jets enregistrés (2.3, J6) : sur cet écran, le mode (avantage…) et la visibilité choisis ici ; résultat en grand
    'sr-roll': async (el, ctx) => {
      const x = savedRollFor(ctx, el.dataset.char, el.dataset.id);
      if (!x) return;
      el.disabled = true;
      try { await viewRoll(ctx, x.expr, x.label.slice(0, 60)); } finally { el.disabled = false; }
    },
    'ds-retry': (el, ctx) => { ctx.store.invalidate(ctx.path('/dice')); ctx.render(); },
    'ds-roll': (el, ctx) => viewRoll(ctx, el.dataset.e, el.dataset.l || String(document.getElementById('ds-label')?.value || '').trim()),
    'ds-mode': (el, ctx) => ctx.set({ mode: el.value }),
    'ds-dice': (el, ctx) => { setPhysicalDice(ctx, el.value === 'physical'); ctx.toast(ctx.t(el.value === 'physical' ? 'soir.dice.prefOn' : 'soir.dice.prefOff'), { type: 'ok' }); },
    'ds-vis': (el, ctx) => ctx.set({ vis: el.value }),
    'ds-luckon': (el, ctx) => { ctx.setPrefs({ soireeLuck: el.checked }); ctx.set({ luck: el.checked }); },
    'ds-hist': (el, ctx) => ctx.set({ hist: el.value }),
    'd3-moment': async (el, ctx) => {
      const on = el.dataset.on === '1';
      await (on ? ctx.api.put(ctx.path(`/dice/${el.dataset.id}/moment`), {}) : ctx.api.del(ctx.path(`/dice/${el.dataset.id}/moment`)));
      ctx.store.invalidate(ctx.path('/dice'));
      ctx.toast(ctx.t(on ? 'd3.moment.chosen' : 'd3.moment.removed'), { type: 'ok' });
      ctx.render();
    },
    // 3.2 (VP15) : carte souvenir d'un critique PUBLIC (core/souvenirs/, chargé au geste ; refusé pour un jet privé ou « au MJ »)
    'ds-souvenir': async (el, ctx) => {
      const it = [true, false].flatMap((m) => ctx.store.get(histKey(ctx, m))?.items || []).find((x) => x.id === el.dataset.id);
      if (!it) return;
      const perso = it.characterId ? (ctx.store.get(ctx.path('/characters'))?.items || []).find((c) => c.id === it.characterId)?.name : '';
      const m = await import('../core/souvenirs/index.js');
      m.ouvrirSouvenir('crit', { visibility: it.visibility, nat20: it.result?.nat === 20 || !!it.result?.nat20, crit: !!rollMarks(it).crit, total: it.result?.total, label: it.label, character: perso || it.userName, campaign: ctx.campaign?.name || '', date: ctx.fmtDate(it.createdAt, 'medium'), key: it.id });
    },
    'ds-revoir': async (el, ctx) => {
      const it = [true, false].flatMap((m) => ctx.store.get(histKey(ctx, m))?.items || []).find((x) => x.id === el.dataset.id);
      if (!it || !(await revoir(it))) ctx.toast(ctx.t('d3.replay.none'));
    },
    'ds-luck': async (el, ctx) => {
      const last = ctx.ui.last; if (!last?.req) return;
      const r = await rollDice(ctx, last.req.expr, { label: `${last.req.label || last.req.expr} · ${ctx.termText('Luck', 'Chance')}`, adv: last.req.adv, dis: last.req.dis, vis: last.req.visibility });
      if (r) ctx.set({ last: { ...r, luckReroll: true } });
    },
    'ds-consent': async (el, ctx) => {
      const v = !!el.checked;
      ctx.setPrefs({ diceStats: v });
      try { await ctx.api.patch('/api/me', { prefs: { diceStats: v } }, { queue: false }); } catch (e) { /* la préférence suivra par la file */ }
      ctx.store.invalidate(statsKey(ctx));
      ctx.toast(ctx.t(v ? 'soiree.dice.consentOn' : 'soiree.dice.consentOff'), { type: 'ok' });
    },
  },

  forms: {
    'ds-expr': (form, ctx, values) => {
      const expr = String(values.expr || '').trim();
      if (!expr) { form.querySelector('#ds-expr')?.focus(); return; }
      return viewRoll(ctx, expr, String(values.label || '').trim());
    },
  },
};

// 3.0 (VP36) : « Revoir au ralenti » — action globale : boutons de la carte « Ralenti du soir » et des lignes du fil de
// la soirée (session.js). Le jet est cherché dans les jets déjà chargés, sinon dans les moments du soir puis l'historique.
registerGlobalActions({
  'd3-ralenti': async (el, ctx) => {
    const id = el.dataset.id;
    const find = (d) => [...(d?.chosen || []), ...(d?.proposed || []), ...(d?.items || [])].find((x) => x && x.id === id);
    const base = ctx.path('/dice');
    let it = null;
    for (const k of ctx.store.keys()) if (!it && String(k).startsWith(base)) it = find(ctx.store.get(k));
    if (!it) { try { it = find(await ctx.api.get(momentsKey(ctx))) || find(await ctx.api.get(ctx.path('/dice?limit=100'))); } catch (e) { it = null; } }
    if (!it) { ctx.toast(ctx.t('d3.replay.missing'), { type: 'warn' }); return; }
    if (!(await revoir(it, { ralenti: true }))) ctx.toast(ctx.t('d3.replay.none'));
  },
});
