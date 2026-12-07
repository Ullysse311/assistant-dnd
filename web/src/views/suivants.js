/* Suivants et mercenaires (2.9, M12), onglet de l'espace Compagnie.
   Porteurs, porte-torches, gardes, guides et mercenaires engagés pour une sortie (ou pour le groupe, en campagne
   classique). Même fiche de créature que celles des personnages (J3) : PV, CA, états, attaques, tour au combat.
   MJ (et MJ de la sortie) : engager (bloc de la référence de la campagne, salaire proposé, durée, part du butin,
   payeur, joueur à qui le confier, ce que voient les joueurs), régler, demander un paiement, solder la sortie (reste dû
   demandé, part notée sur un butin, contrat fini, mort ou départ notés), réengager ; moral en règle maison, éteinte par
   défaut, dont les changements et le test ne sont que PROPOSÉS. Joueur : les suivants de sa sortie (selon ce que montre
   le MJ), ceux qu'on lui confie (PV, états, combat), et les paiements qu'on lui demande : il paie de sa fiche ou refuse.
   Rien n'est débité sans l'accord du joueur payeur ; toute écriture passe par le serveur (routes /followers). */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { play } from '../core/sound.js';
import { moduleOn } from '../core/modules.js';
import { dist } from '../core/units.js';
import { FOLLOWER_ROLES, FOLLOWER_LIMITS, ROLE_DEFAULTS, MORALE, MORALE_EVENTS, TORCH } from '../../../shared/followers.js';
import { moneyText } from './_registres-logic.js';
import { fmtWeight } from './_g1-logic.js';
import { charsKey, choose } from './_espace.js';
import { head, skel, errBox, isGm, members, memberName } from './_mj.js';
import * as S from './_soiree.js';
import { FL_KEY, ROLE_ICON, roleName, blockName, flCombatant, flById, refresh, hpLine, condChips, statsHtml } from './_suivants.js';

const EXP_KEY = (ctx) => ctx.path('/entries?type=expedition&limit=100&full=1');
const money = (cp) => moneyText(cp, getLang());
const lang = () => (getLang() === 'en' ? 'en' : 'fr');
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const STATUS_TONE = { hired: 'ok', ended: '', dismissed: '', left: 'warn', dead: 'bad' };
const allChars = (ctx) => (store.get(charsKey(ctx))?.items || []).filter((c) => c.status === 'active');
const myChars = (ctx) => allChars(ctx).filter((c) => c.mine && c.access !== 'read');
const players = (ctx) => members(ctx).filter((m) => m.role === 'player');
const listOf = (ctx) => store.get(FL_KEY(ctx)) || null;
const leadsExp = (ctx, expId) => { const l = listOf(ctx)?.leads; return expId ? l === 'all' || (Array.isArray(l) && l.includes(expId)) : isGm(ctx); };
const partsText = (p) => (Number(p) === 0.5 ? '½' : String(p).replace('.', lang() === 'en' ? '.' : ','));
const srcText = (src) => t(src === 'rules' ? 'fl.src.rules' : src === 'gm' ? 'fl.src.gm' : 'fl.src.house');
/** Expéditions ouvertes que je mène (proposées ou validées), si le module Expéditions est allumé. */
function openExps(ctx) {
  if (!moduleOn('expeditions')) return [];
  return (store.get(EXP_KEY(ctx))?.items || []).filter((e) => ['proposed', 'scheduled'].includes(e.data?.status || 'proposed') && leadsExp(ctx, e.id));
}
const shareText = (s) => (!s || s.kind === 'none' ? t('fl.share.none') : s.kind === 'fixed' ? t('fl.share.fixedIs', { v: money(s.cp) }) : t('fl.share.partsIs', { n: partsText(s.parts) }));
const payerText = (p) => (p?.kind === 'char' ? t('fl.payer.charIs', { name: p.name || '?' }) : t(p?.kind === 'guild' ? 'fl.payer.guild' : 'fl.payer.party'));

// ------------------------------------------------------------ carte d'un suivant
function moneyLines(ctx, f) {
  const out = [];
  out.push(`${ctx.icon('coin')}<span>${th('fl.wageLine', { wage: money(f.wage.cp), days: t('fl.daysN', { n: f.days }), total: money(f.contractCp) })}${f.manage ? ` <small class="muted">· ${esc(srcText(f.wage.src))}</small>` : ''}</span>`);
  if (f.paidCp) out.push(`${ctx.icon('check')}<span>${th('fl.paidIs', { v: money(f.paidCp) })}</span>`);
  if (f.pendingCp) out.push(`${ctx.icon('hourglass')}<span>${th('fl.pendingIs', { v: money(f.pendingCp) })}</span>`);
  out.push(`${ctx.icon('bag')}<span>${esc(shareText(f.share))} · ${esc(payerText(f.payer))}</span>`);
  if (f.carry > 0) out.push(`${ctx.icon('flPack')}<span>${th('fl.carryIs', { w: fmtWeight(f.carry, lang()) })}</span>`);
  if (f.light === 'torch' && f.status === 'hired') out.push(`${ctx.icon('flTorch')}<span>${th('fl.torchIs', { bright: dist(TORCH.bright), dim: dist(TORCH.dim) })}</span>`);
  return `<ul class="fl-lines small">${out.map((x) => `<li>${x}</li>`).join('')}</ul>`;
}
function duesHtml(ctx, f) {
  if (!f.manage) return '';
  const pending = (f.dues || []).filter((d) => d.status === 'pending');
  const refused = (f.dues || []).filter((d) => d.status === 'refused').slice(-3);
  if (!pending.length && !refused.length) return '';
  const row = (d) => `<li data-key="fd-${esc(d.id)}"><span class="grow">${th(d.status === 'refused' ? 'fl.due.refusedBy' : 'fl.due.waiting', { name: d.charName || '?', player: d.userName || '?', v: money(d.cp) })}</span>${d.status === 'pending' ? `<button type="button" class="btn sm ghost" data-a="fl-due-cancel" data-id="${esc(f.id)}" data-due="${esc(d.id)}">${th('fl.due.cancel')}</button>` : ''}</li>`;
  return `<ul class="list fl-dues small">${[...pending, ...refused].map(row).join('')}</ul>`;
}
function moraleHtml(ctx, f) {
  const m = f.morale;
  if (!m) return '';
  const span = MORALE.max - MORALE.min;
  const pct = Math.round((100 * (m.value - MORALE.min)) / span);
  const tone = m.band === 'breaking' ? 'bad' : m.band === 'shaky' ? 'warn' : '';
  const hints = (m.hints || []).map((h) => `<li data-key="fh-${esc(h.id)}"><span class="grow">${th('fl.mo.k.' + h.k)} <b class="num">${esc(signed(h.d))}</b> <small class="muted">${th('fl.mo.proposed')}</small></span>
    <span class="row nowrap"><button type="button" class="btn sm primary" data-a="fl-mo" data-op="apply" data-id="${esc(f.id)}" data-hint="${esc(h.id)}">${th('fl.mo.apply')}</button><button type="button" class="btn sm ghost" data-a="fl-mo" data-op="dismiss" data-id="${esc(f.id)}" data-hint="${esc(h.id)}">${th('fl.mo.dismiss')}</button></span></li>`).join('');
  let test = '';
  if (m.test) {
    const [a, b] = m.test.dice;
    const res = th(m.test.ok ? 'fl.mo.testOk' : 'fl.mo.testKo', { a, b, roll: m.test.roll, value: m.test.value });
    const btn = (o, cls) => `<button type="button" class="btn sm ${cls}" data-a="fl-mo" data-op="resolve" data-outcome="${o}" data-id="${esc(f.id)}">${th('fl.mo.out.' + o)}</button>`;
    test = `<div class="fl-mo-test ${m.test.ok ? 'ok' : 'bad'}" role="status"><p>${ctx.icon('dice')} ${res}</p><div class="row wrap">${m.test.ok ? btn('hold', 'primary') : `${btn('hold', '')}${btn('balk', '')}${btn('flee', 'danger')}`}</div>${m.test.ok ? '' : `<p class="hint">${th('fl.mo.koHint')}</p>`}</div>`;
  }
  return `<div class="fl-mo" data-key="fm-${esc(f.id)}">
    <div class="row between fl-mo-h"><b>${th('fl.mo.title')} <span class="num">${esc(m.value)}</span><span class="muted">/${MORALE.max}</span></b><span class="pill ${tone}">${th('fl.mo.band.' + m.band)}</span></div>
    <div class="bar ${tone}" role="meter" aria-label="${esc(t('fl.mo.aria', { name: f.name }))}" aria-valuemin="${MORALE.min}" aria-valuemax="${MORALE.max}" aria-valuenow="${esc(m.value)}"><i style="width:${pct}%"></i></div>
    ${hints ? `<ul class="list fl-mo-hints small">${hints}</ul>` : ''}
    ${m.suggested && !m.test ? `<p class="hint">${ctx.icon('dice')} ${th('fl.mo.suggest')}</p>` : ''}
    ${test}
    <div class="row wrap fl-mo-btns"><button type="button" class="btn sm" data-a="fl-mo" data-op="test" data-id="${esc(f.id)}">${ctx.icon('dice')}<span>${th('fl.mo.test')}</span></button><button type="button" class="btn sm" data-a="fl-mo-event" data-id="${esc(f.id)}">${th('fl.mo.event')}</button>
      <button type="button" class="iconbtn sm bordered" data-a="fl-mo" data-op="adjust" data-d="-1" data-id="${esc(f.id)}" aria-label="${esc(t('fl.mo.down', { name: f.name }))}">${ctx.icon('minus')}</button><button type="button" class="iconbtn sm bordered" data-a="fl-mo" data-op="adjust" data-d="1" data-id="${esc(f.id)}" aria-label="${esc(t('fl.mo.up', { name: f.name }))}">${ctx.icon('plus')}</button></div>
  </div>`;
}
function card(ctx, f, { combat }) {
  const e = combat ? flCombatant(combat, f.id) : null;
  const hired = f.status === 'hired';
  const block = f.cr?.stats ? blockName(f.cr.stats) : '';
  const sub = [roleName(f.role), block !== roleName(f.role) ? block : ''].filter(Boolean).join(' · ');
  const pills = [];
  if (!hired) pills.push(`<span class="pill ${STATUS_TONE[f.status] || ''}">${th('fl.st.' + f.status)}</span>`);
  if (e) pills.push(`<span class="pill line">${th('cr.combat.in')}</span>`);
  if (f.cr) pills.push(`<span class="pill line">${th('w.perso.ac')} ${esc(f.cr.ac)}</span>`);
  if (f.balks && hired) pills.push(`<span class="pill warn">${th('fl.balks')}</span>`);
  if (f.manage && f.show !== 'full') pills.push(`<span class="pill line">${ctx.icon(f.show === 'hidden' ? 'eyeoff' : 'eye')}${th('fl.show.' + f.show + 'Short')}</span>`);
  const ctrl = f.ctrl ? (f.mine ? t('fl.ctrl.me') : t('fl.ctrl.by', { name: f.ctrlName || memberName(ctx, f.ctrl) })) : t('fl.ctrl.gm');
  const end = !hired && ['fled', 'balked', 'unpaid'].includes(f.endReason) ? `<p class="small muted">${th('fl.endWhy', { why: t('fl.end.' + f.endReason) })}</p>` : '';
  const btns = [];
  if (f.canAct && hired) {
    btns.push(`<button type="button" class="btn sm" data-a="fl-hp" data-k="damage" data-id="${esc(f.id)}">${ctx.icon('minus')}<span>${th('w.perso.damage')}</span></button>`,
      `<button type="button" class="btn sm" data-a="fl-hp" data-k="heal" data-id="${esc(f.id)}">${ctx.icon('plus')}<span>${th('w.perso.heal')}</span></button>`,
      `<button type="button" class="btn sm" data-a="fl-conds" data-id="${esc(f.id)}">${ctx.icon('flame')}<span>${th('cr.btn.conds')}</span></button>`);
    if (combat && !e && f.hpState !== 'down' && f.active !== false) btns.push(`<button type="button" class="btn sm primary" data-a="fl-join" data-id="${esc(f.id)}">${ctx.icon('sword')}<span>${esc(t('cr.combat.joinOf', { name: f.name }))}</span></button>`);
  }
  if (f.manage && hired) {
    btns.push(`<button type="button" class="btn sm" data-a="fl-ask" data-id="${esc(f.id)}">${ctx.icon('coin')}<span>${th('fl.ask')}</span></button>`,
      `<button type="button" class="btn sm" data-a="fl-edit" data-id="${esc(f.id)}">${ctx.icon('edit')}<span>${th('fl.edit')}</span></button>`,
      `<button type="button" class="btn sm ghost" data-a="fl-stop" data-id="${esc(f.id)}">${th('fl.stop')}</button>`);
  } else if (f.manage) {
    if (f.status !== 'dead') btns.push(`<button type="button" class="btn sm" data-a="fl-rehire" data-id="${esc(f.id)}">${ctx.icon('undo')}<span>${th('fl.rehire')}</span></button>`);
    btns.push(`<button type="button" class="btn sm ghost danger" data-a="fl-del" data-id="${esc(f.id)}">${ctx.icon('trash')}<span>${th('fl.del')}</span></button>`);
  }
  const past = f.past?.length ? `<p class="small muted">${th('fl.pastN', { n: f.past.length })}</p>` : '';
  return `<li class="cr-item fl-item${hired ? '' : ' cr-gone'}${f.mine ? ' fl-mine' : ''}" data-key="fl-${esc(f.id)}" id="fl-${esc(f.id)}">
    <div class="cr-top"><span class="cr-name">${ctx.icon(ROLE_ICON[f.role] || 'user')}<span><b>${esc(f.name)}</b><small class="muted">${esc(sub)}</small></span></span><span class="row cr-pills">${pills.join('')}</span></div>
    ${hired ? hpLine(ctx, f) : ''}${hired ? condChips(ctx, f) : ''}
    <p class="small fl-ctrl">${ctx.icon(f.mine ? 'user' : 'shield')} ${esc(ctrl)}</p>
    ${moneyLines(ctx, f)}${duesHtml(ctx, f)}${end}${past}
    ${f.notes ? `<p class="cr-notes small">${esc(f.notes)}</p>` : ''}
    ${f.manage && hired && f.morale ? moraleHtml(ctx, f) : ''}
    ${btns.length ? `<div class="row cr-btns">${btns.join('')}</div>` : ''}
    ${hired ? statsHtml(ctx, f) : ''}
  </li>`;
}
function section(ctx, key, list, { combat, exp }) {
  const live = list.filter((f) => f.status === 'hired');
  const gone = list.filter((f) => f.status !== 'hired');
  const lead = leadsExp(ctx, exp?.id || null);
  const rules = listOf(ctx)?.rules || {};
  const st = exp?.status || 'proposed';
  const title = exp ? `${ctx.icon('flCompass')}<span>${esc(exp.title)}</span>` : `${ctx.icon('users')}<span>${th('fl.groupTitle')}</span>`;
  const tools = lead ? [
    `<button type="button" class="btn sm" data-a="fl-hire" data-exp="${esc(exp?.id || '')}">${ctx.icon('plus')}<span>${th('fl.hireHere')}</span></button>`,
    list.length ? `<button type="button" class="btn sm" data-a="fl-settle" data-exp="${esc(exp?.id || '')}">${ctx.icon('coin')}<span>${th('fl.settle')}</span></button>` : '',
    rules.morale && live.length ? `<button type="button" class="btn sm ghost" data-a="fl-mo-all" data-exp="${esc(exp?.id || '')}">${th('fl.mo.all')}</button>` : '',
  ].filter(Boolean).join('') : '';
  return `<section class="card fl-sec" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h">
    <div class="row between fl-sec-h"><h2 class="h3" id="${esc(key)}-h">${title} <small>${live.length}</small></h2>${exp ? `<span class="pill ${st === 'scheduled' ? 'ok' : st === 'cancelled' ? 'bad' : 'line'}">${th('mj.exp.status.' + st)}</span>` : ''}</div>
    ${live.length ? `<ul class="list cr-list fl-list">${live.map((f) => card(ctx, f, { combat })).join('')}</ul>` : `<p class="small muted">${th('fl.noneLive')}</p>`}
    ${gone.length ? `<details class="fl-gone" data-key="${esc(key)}-gone"><summary>${th('fl.goneTitle')} <small>${gone.length}</small></summary><ul class="list cr-list fl-list">${gone.map((f) => card(ctx, f, { combat })).join('')}</ul></details>` : ''}
    ${tools ? `<div class="row wrap fl-sec-tools">${tools}</div>` : ''}
  </section>`;
}
function duesBanner(ctx, dues) {
  if (!dues?.length) return '';
  return `<section class="card fl-pay" data-key="fl-pay" aria-labelledby="fl-pay-h"><h2 class="h3" id="fl-pay-h">${ctx.icon('coin')}<span>${th('fl.pay.title')}</span> <small>${dues.length}</small></h2>
    <p class="hint">${th('fl.pay.hint')}</p>
    <ul class="list fl-paylist">${dues.map((d) => `<li data-key="fp-${esc(d.id)}"><span class="grow"><b>${esc(d.follower)}</b> · <span class="num">${esc(money(d.cp))}</span><br><small class="muted">${th('fl.pay.from', { name: d.charName || '?' })} · ${th('fl.reason.' + (d.reason || 'wage'))}${d.days ? ` · ${esc(t('fl.daysN', { n: d.days }))}` : ''}</small></span>
      <span class="row nowrap"><button type="button" class="btn sm primary" data-a="fl-pay" data-id="${esc(d.followerId)}" data-due="${esc(d.id)}">${ctx.icon('coin')}<span>${th('fl.pay.ok')}</span></button><button type="button" class="btn sm ghost" data-a="fl-refuse" data-id="${esc(d.followerId)}" data-due="${esc(d.id)}">${th('fl.pay.no')}</button></span></li>`).join('')}</ul></section>`;
}
function rulesCard(ctx, v) {
  const w = v.wages || {};
  const r = v.rules || {};
  return `<details class="card fl-rules" data-key="fl-rules"><summary><b>${th('fl.rules.title')}</b> <small class="muted">${esc(srcText(w.src))}</small></summary>
    <ul class="fl-rlist"><li><span>${th('fl.rules.skilled')}</span><b>${esc(money(w.skilled))}</b></li><li><span>${th('fl.rules.untrained')}</span><b>${esc(money(w.untrained))}</b></li></ul>
    <p class="hint">${th(w.src === 'rules' ? 'fl.rules.wagesSrd51' : w.src === 'gm' ? 'fl.rules.wagesGm' : 'fl.rules.wagesHouse')}</p>
    <div class="row wrap"><button type="button" class="btn sm" data-a="fl-wages">${ctx.icon('edit')}<span>${th('fl.rules.editWages')}</span></button></div>
    <h3 class="h4">${th('fl.rules.morale')}</h3>
    <p class="hint">${th('fl.rules.moraleHint')}</p>
    <div class="row wrap"><button type="button" class="btn sm${r.morale ? ' on' : ''}" data-a="fl-mo-rule" aria-pressed="${!!r.morale}">${th(r.morale ? 'fl.rules.moraleOn' : 'fl.rules.moraleOff')}</button>${r.morale ? `<button type="button" class="btn sm ghost" data-a="fl-mo-start">${th('fl.rules.start', { n: r.start })}</button>` : ''}</div>
  </details>`;
}

// ------------------------------------------------------------ formulaires
const shareFields = (s = { kind: 'none' }) => [
  { id: 'share', label: t('fl.f.share'), type: 'seg', value: s.kind, options: [['none', t('fl.share.noneShort')], ['fixed', t('fl.share.fixed')], ['parts', t('fl.share.parts')]], full: true },
  { id: 'shareGp', label: t('fl.f.shareGp'), type: 'number', min: 0, step: 0.01, value: s.kind === 'fixed' ? s.cp / 100 : 1 },
  { id: 'parts', label: t('fl.f.parts'), type: 'select', value: String(s.kind === 'parts' ? s.parts : 0.5), options: [['0.5', t('fl.share.half')], ['1', t('fl.share.one')]] },
];
const shareOf = (v) => (v.share === 'fixed' ? { kind: 'fixed', cp: Math.round((Number(v.shareGp) || 0) * 100) } : v.share === 'parts' ? { kind: 'parts', parts: Number(v.parts) || 0.5 } : { kind: 'none' });
function toggleShare(f) {
  const kind = f.querySelector('[name="share"]:checked')?.value || 'none';
  f.querySelector('[name="shareGp"]')?.closest('.field')?.toggleAttribute('hidden', kind !== 'fixed');
  f.querySelector('[name="parts"]')?.closest('.field')?.toggleAttribute('hidden', kind !== 'parts');
}
const payerOptions = (ctx) => [['party', t('fl.payer.party')], ['guild', t('fl.payer.guild')], ...allChars(ctx).map((c) => [`char:${c.id}`, t('fl.payer.charOpt', { name: c.name, player: c.ownerName || memberName(ctx, c.ownerId) })])];
const payerValue = (p) => (p?.kind === 'char' ? `char:${p.charId}` : p?.kind === 'guild' ? 'guild' : 'party');
const payerOf = (v) => (String(v).startsWith('char:') ? { kind: 'char', charId: String(v).slice(5) } : { kind: v === 'guild' ? 'guild' : 'party' });
const ctrlOptions = (ctx) => [['', t('fl.ctrl.gmOpt')], ...players(ctx).map((m) => [m.id, m.displayName || m.username])];
const showOptions = () => [['full', t('fl.show.full')], ['status', t('fl.show.status')], ['hidden', t('fl.show.hidden')]];
const expOptions = (ctx, exps) => [...(isGm(ctx) ? [['', t('fl.f.groupOpt')]] : []), ...exps.map((e) => [e.id, `${e.title} · ${t('mj.exp.status.' + (e.data?.status || 'proposed'))}`])];

async function send(ctx, method, path, body, okText) {
  let res;
  try { res = method === 'del' ? await api.del(ctx.path(path), { queue: false }) : await api[method](ctx.path(path), body, { queue: false }); } catch (e) { ctx.toast(e.message, { type: 'warn' }); play('error'); return null; }
  refresh(ctx);
  store.invalidate(ctx.path('/expeditions/'));
  play('ok');
  if (okText) ctx.toast(okText, { type: 'ok' });
  return res || {};
}

async function hireFlow(ctx, expId) {
  let defs;
  try { defs = await api.get(ctx.path('/followers?defaults=1')); } catch (e) { ctx.toast(e.message, { type: 'warn' }); return null; }
  if (moduleOn('expeditions') && !store.get(EXP_KEY(ctx))) { try { store.set(EXP_KEY(ctx), await api.get(EXP_KEY(ctx))); } catch { /* sans expéditions : le groupe */ } }
  const exps = openExps(ctx);
  const expChoices = expOptions(ctx, exps);
  if (!expChoices.length) { ctx.toast(t('fl.err.noExp'), { type: 'warn' }); return null; }
  const mons = [...((await S.loadMonsters())?.values?.() || [])];
  const monName = (m) => (lang() === 'en' ? m.n : m.fr || m.n) || m.id;
  const humanoid = (m) => String(m.ty || '').toLowerCase().startsWith('humanoid');
  const sorted = [...mons.filter(humanoid), ...mons.filter((m) => !humanoid(m))].slice(0, 800);
  const findMon = (txt) => { const low = String(txt || '').trim().toLowerCase(); return low ? mons.find((m) => [m.n, m.fr, m.id].some((x) => x && String(x).toLowerCase() === low)) || null : null; };
  const wages = defs.wages || { skilled: 200, untrained: 20, src: 'house' };
  const wageOfRole = (role) => wages[(ROLE_DEFAULTS[role] || ROLE_DEFAULTS.other).wage] ?? 0;
  const defName = (role) => { const d = defs.defaults?.[role]; return d ? (lang() === 'en' ? d.n : d.fr || d.n) : t('fl.f.basic'); };
  const start = expChoices.some(([id]) => id === (expId || '')) ? (expId || '') : expChoices[0][0];
  let wageTouched = false;
  const fields = [
    expChoices.length > 1 || expChoices[0][0] ? { id: 'exp', label: t('fl.f.exp'), type: 'select', value: start, options: expChoices, full: true } : null,
    { id: 'role', label: t('fl.f.role'), type: 'select', value: 'porter', options: FOLLOWER_ROLES.map((r) => [r, roleName(r)]) },
    { id: 'count', label: t('fl.f.count'), type: 'number', min: 1, max: 10, value: 1, required: true },
    { id: 'mon', label: t('fl.f.block'), maxlength: 80, placeholder: defName('porter'), hint: t('fl.f.blockHint'), full: true },
    { id: 'name', label: t('fl.f.name'), maxlength: FOLLOWER_LIMITS.name, placeholder: t('fl.f.namePh') },
    { id: 'days', label: t('fl.f.days'), type: 'number', min: 1, max: FOLLOWER_LIMITS.days, value: 1, required: true },
    { id: 'wage', label: t('fl.f.wage'), type: 'number', min: 0, step: 0.01, value: wageOfRole('porter') / 100, hint: t('fl.f.wageHint', { src: srcText(wages.src) }) },
    ...shareFields(),
    { id: 'payer', label: t('fl.f.payer'), type: 'select', value: 'party', options: payerOptions(ctx), hint: t('fl.f.payerHint') },
    { id: 'ctrl', label: t('fl.f.ctrl'), type: 'select', value: '', options: ctrlOptions(ctx) },
    { id: 'show', label: t('fl.f.show'), type: 'seg', value: 'full', options: showOptions(), full: true },
    { id: 'advance', label: t('fl.f.advance'), type: 'checkbox', hint: t('fl.f.advanceHint') },
  ].filter(Boolean);
  const update = (s, ev) => {
    const f = s.el.querySelector('form');
    const role = f.querySelector('[name="role"]').value;
    if (ev?.target?.name === 'wage') wageTouched = true;
    if (ev?.target?.name === 'role' || !ev) {
      f.querySelector('[name="mon"]').placeholder = defName(role);
      if (!wageTouched) f.querySelector('[name="wage"]').value = String(wageOfRole(role) / 100);
    }
    toggleShare(f);
    const n = Number(f.querySelector('[name="count"]').value) || 1;
    const days = Number(f.querySelector('[name="days"]').value) || 0;
    const cp = Math.round((Number(f.querySelector('[name="wage"]').value) || 0) * 100);
    s.el.querySelector('.fl-plan').innerHTML = th('fl.f.plan', { n, total: money(cp * days * n), each: money(cp * days) });
  };
  const v = await ctx.form({
    title: t('fl.hireTitle'), wide: true, ok: t('fl.hireOk'),
    intro: `<p class="hint">${th('fl.hireIntro')}</p><p class="fl-plan dt-plan" aria-live="polite"></p><datalist id="fl-mon-list">${sorted.map((m) => `<option value="${esc(monName(m))}"></option>`).join('')}</datalist>`,
    fields,
    onMount: (s) => {
      s.el.querySelector('[name="mon"]')?.setAttribute('list', 'fl-mon-list');
      const f = s.el.querySelector('form');
      f.addEventListener('input', (ev) => update(s, ev));
      f.addEventListener('change', (ev) => update(s, ev));
      update(s, null);
    },
    validate: (x) => {
      if (x.mon && !findMon(x.mon)) return t('fl.err.block', { name: x.mon });
      if (!(Number.isInteger(x.days) && x.days >= 1 && x.days <= FOLLOWER_LIMITS.days)) return t('fl.err.days');
      if (!(Number.isInteger(x.count) && x.count >= 1 && x.count <= 10)) return t('fl.err.count');
      return '';
    },
  });
  if (!v) return null;
  const m = findMon(v.mon);
  const body = {
    expeditionId: v.exp ?? start ?? '', role: v.role, count: v.count, days: v.days, name: v.name || '',
    wage: { cp: Math.round((Number(v.wage) || 0) * 100), kind: (ROLE_DEFAULTS[v.role] || ROLE_DEFAULTS.other).wage },
    share: shareOf(v), payer: payerOf(v.payer), ctrl: v.ctrl || null, show: v.show || 'full', advance: v.advance === true,
  };
  if (m) body.ref = m.id;
  if (!body.expeditionId) delete body.expeditionId;
  const res = await send(ctx, 'post', '/followers', body, null);
  if (res?.items) ctx.toast(t('fl.hired', { n: res.items.length, name: res.items.map((x) => x.name).join(', ') }), { type: 'ok', ms: 6000 });
  return res;
}

async function editFlow(ctx, f) {
  const fields = [
    { id: 'name', label: t('fl.f.name'), maxlength: FOLLOWER_LIMITS.name, value: f.name, required: true },
    { id: 'days', label: t('fl.f.days'), type: 'number', min: 1, max: FOLLOWER_LIMITS.days, value: f.days, required: true },
    { id: 'wage', label: t('fl.f.wage'), type: 'number', min: 0, step: 0.01, value: f.wage.cp / 100, hint: t('fl.f.wageHint', { src: srcText(f.wage.src) }) },
    ...shareFields(f.share),
    { id: 'payer', label: t('fl.f.payer'), type: 'select', value: payerValue(f.payer), options: payerOptions(ctx) },
    { id: 'ctrl', label: t('fl.f.ctrl'), type: 'select', value: f.ctrl || '', options: ctrlOptions(ctx) },
    { id: 'show', label: t('fl.f.show'), type: 'seg', value: f.show, options: showOptions(), full: true },
    { id: 'carry', label: t('fl.f.carry'), type: 'number', min: 0, max: FOLLOWER_LIMITS.carry, value: f.carrySet ?? '', placeholder: String(f.carry || 0), hint: t('fl.f.carryHint') },
    { id: 'ac', label: t('w.perso.ac'), type: 'number', min: 0, max: 40, value: f.cr?.ac ?? 10 },
    { id: 'hpMax', label: t('fl.f.hpMax'), type: 'number', min: 1, max: 9999, value: f.cr?.hp?.max ?? 1 },
    { id: 'notes', label: t('fl.f.notes'), type: 'textarea', rows: 2, maxlength: FOLLOWER_LIMITS.notes, value: f.notes || '', full: true },
  ];
  const v = await ctx.form({
    title: t('fl.editTitle', { name: f.name }), wide: true, ok: t('ui.save'), fields,
    onMount: (s) => { const form = s.el.querySelector('form'); form.addEventListener('change', () => toggleShare(form)); toggleShare(form); },
    validate: (x) => (Number.isInteger(x.days) && x.days >= 1 ? '' : t('fl.err.days')),
  });
  if (!v) return null;
  const body = { name: v.name, days: v.days, wage: { cp: Math.round((Number(v.wage) || 0) * 100), kind: f.wage.kind }, share: shareOf(v), payer: payerOf(v.payer), ctrl: v.ctrl || null, show: v.show, carry: v.carry === '' || v.carry === null || v.carry === undefined ? null : v.carry, notes: v.notes || '' };
  if (v.ac !== '' && v.ac != null) body.ac = v.ac;
  if (v.hpMax !== '' && v.hpMax != null) body.hpMax = v.hpMax;
  return send(ctx, 'patch', `/followers/${encodeURIComponent(f.id)}`, body, t('fl.saved', { name: v.name }));
}

async function askFlow(ctx, f) {
  const v = await ctx.form({
    title: t('fl.askTitle', { name: f.name }), ok: t('fl.askOk'),
    intro: `<p class="hint">${th('fl.askIntro', { payer: payerText(f.payer) })}</p><p class="fl-plan dt-plan" aria-live="polite"></p>`,
    fields: [
      { id: 'mode', label: t('fl.f.askMode'), type: 'seg', value: 'days', options: [['days', t('fl.f.askDays')], ['sum', t('fl.f.askSum')]], full: true },
      { id: 'days', label: t('fl.f.days'), type: 'number', min: 1, max: FOLLOWER_LIMITS.days, value: f.days },
      { id: 'gp', label: t('fl.f.sumGp'), type: 'number', min: 0.01, step: 0.01, value: f.wage.cp / 100 || 1 },
      { id: 'reason', label: t('fl.f.reason'), type: 'select', value: f.paidCp || f.pendingCp ? 'wage' : 'advance', options: ['advance', 'wage'].map((r) => [r, t('fl.reason.' + r)]) },
    ],
    onMount: (s) => {
      const form = s.el.querySelector('form');
      const up = () => {
        const mode = form.querySelector('[name="mode"]:checked')?.value || 'days';
        form.querySelector('[name="days"]').closest('.field').toggleAttribute('hidden', mode !== 'days');
        form.querySelector('[name="gp"]').closest('.field').toggleAttribute('hidden', mode !== 'sum');
        const cp = mode === 'days' ? f.wage.cp * (Number(form.querySelector('[name="days"]').value) || 0) : Math.round((Number(form.querySelector('[name="gp"]').value) || 0) * 100);
        s.el.querySelector('.fl-plan').innerHTML = th(f.payer?.kind === 'guild' ? 'fl.askPlanGuild' : 'fl.askPlan', { v: money(cp) });
      };
      form.addEventListener('input', up); form.addEventListener('change', up); up();
    },
  });
  if (!v) return null;
  const body = v.mode === 'sum' ? { cp: Math.round((Number(v.gp) || 0) * 100), reason: v.reason } : { days: v.days, reason: v.reason };
  return send(ctx, 'post', `/followers/${encodeURIComponent(f.id)}/pay`, body, t(f.payer?.kind === 'guild' ? 'fl.askedGuild' : 'fl.asked', { name: f.name }));
}

async function settleFlow(ctx, expId) {
  let s;
  try { s = await api.get(ctx.path(`/followers/settlement${expId ? `?expedition=${encodeURIComponent(expId)}` : ''}`)); } catch (e) { ctx.toast(e.message, { type: 'warn' }); return null; }
  if (!s.lines?.length) { ctx.toast(t('fl.settle.none'), { type: 'warn' }); return null; }
  const loots = (s.loots || []).filter((l) => !l.settled);
  const fields = [];
  for (const l of s.lines) {
    fields.push({ id: `d-${l.id}`, label: t('fl.settle.daysOf', { name: l.name }), type: 'number', min: 0, max: FOLLOWER_LIMITS.days, value: l.days, hint: t('fl.settle.wageHint', { wage: money(l.wage), paid: money(l.paidCp + l.pendingCp) }) });
    fields.push({ id: `s-${l.id}`, label: t('fl.settle.statusOf', { name: l.name }), type: 'select', value: l.status === 'dead' ? 'dead' : l.status === 'left' ? 'left' : 'ended', options: [['ended', t('fl.settle.ended')], ['dead', t('fl.st.dead')], ['left', t('fl.st.left')]] });
    fields.push({ id: `p-${l.id}`, label: t('fl.settle.payOf', { name: l.name }), type: 'checkbox', value: true });
  }
  if (loots.length) fields.push({ id: 'loot', label: t('fl.settle.loot'), type: 'select', value: loots.find((l) => l.linked)?.id || '', options: [['', t('fl.settle.noLoot')], ...loots.map((l) => [l.id, l.linked ? t('fl.settle.linkedLoot', { title: l.title }) : l.title])], full: true, hint: t('fl.settle.lootHint') });
  const owed = (l, days) => Math.max(0, l.wage * days - l.paidCp - l.pendingCp);
  const v = await ctx.form({
    title: s.expedition ? t('fl.settle.titleExp', { title: s.expedition.title }) : t('fl.settle.titleGroup'), wide: true, ok: t('fl.settle.ok'),
    intro: `<p class="hint">${th('fl.settle.intro')}</p><p class="fl-plan dt-plan" aria-live="polite"></p>${!loots.length && s.lines.some((l) => l.share?.kind !== 'none') ? `<p class="hint">${th('fl.settle.noLootHint')}</p>` : ''}`,
    fields,
    onMount: (sh) => {
      const form = sh.el.querySelector('form');
      const up = () => {
        const total = s.lines.reduce((sum, l) => sum + (form.querySelector(`[name="p-${CSS.escape(l.id)}"]`)?.checked ? owed(l, Number(form.querySelector(`[name="d-${CSS.escape(l.id)}"]`)?.value) || 0) : 0), 0);
        sh.el.querySelector('.fl-plan').innerHTML = th('fl.settle.plan', { v: money(total) });
      };
      form.addEventListener('input', up); form.addEventListener('change', up); up();
    },
  });
  if (!v) return null;
  const body = { lines: s.lines.map((l) => ({ id: l.id, days: Number(v[`d-${l.id}`]) || 0, pay: v[`p-${l.id}`] === true, status: v[`s-${l.id}`] || 'ended' })) };
  if (expId) body.expedition = expId;
  if (v.loot) body.lootId = v.loot;
  const res = await send(ctx, 'post', '/followers/settle', body, null);
  if (res?.lines) {
    const asked = res.lines.reduce((sum, l) => sum + (l.askedCp || 0), 0);
    ctx.toast(t(res.lootId ? 'fl.settle.doneLoot' : 'fl.settle.done', { n: res.lines.length, v: money(asked) }), { type: 'ok', ms: 7000 });
    if (res.lootId) store.invalidate(ctx.path('/entries'));
  }
  return res;
}

async function rehireFlow(ctx, f) {
  if (moduleOn('expeditions') && !store.get(EXP_KEY(ctx))) { try { store.set(EXP_KEY(ctx), await api.get(EXP_KEY(ctx))); } catch { /* le groupe */ } }
  const choices = expOptions(ctx, openExps(ctx));
  if (!choices.length) { ctx.toast(t('fl.err.noExp'), { type: 'warn' }); return null; }
  const v = await ctx.form({
    title: t('fl.rehireTitle', { name: f.name }), ok: t('fl.rehire'),
    intro: `<p class="hint">${th('fl.rehireIntro')}</p>`,
    fields: [
      choices.length > 1 || choices[0][0] ? { id: 'exp', label: t('fl.f.exp'), type: 'select', value: choices[0][0], options: choices, full: true } : null,
      { id: 'days', label: t('fl.f.days'), type: 'number', min: 1, max: FOLLOWER_LIMITS.days, value: f.days, required: true },
    ].filter(Boolean),
    validate: (x) => (Number.isInteger(x.days) && x.days >= 1 ? '' : t('fl.err.days')),
  });
  if (!v) return null;
  const body = { days: v.days };
  if (v.exp) body.expeditionId = v.exp;
  return send(ctx, 'post', `/followers/${encodeURIComponent(f.id)}/rehire`, body, t('fl.rehired', { name: f.name }));
}

async function payFlow(ctx, fid, dueId, accept) {
  const due = (listOf(ctx)?.dues || []).find((d) => d.id === dueId && d.followerId === fid);
  if (!due) return null;
  let characterId = due.charId;
  if (accept) {
    const mine = myChars(ctx);
    if (!mine.length) { ctx.toast(t('fl.pay.noChar'), { type: 'warn' }); return null; }
    if (mine.length > 1) {
      const ordered = [...mine.filter((c) => c.id === due.charId), ...mine.filter((c) => c.id !== due.charId)];
      characterId = await choose(ctx, { title: t('fl.pay.pick', { v: money(due.cp) }), text: t('fl.pay.pickText', { name: due.follower }), options: ordered.map((c, i) => [c.id, c.name, i === 0 ? 'primary' : '']) });
      if (!characterId) return null;
    } else {
      characterId = mine[0].id;
      if (!(await ctx.confirm(t('fl.pay.q', { v: money(due.cp), name: due.follower, char: mine[0].name }), { ok: t('fl.pay.ok') }))) return null;
    }
  } else if (!(await ctx.confirm(t('fl.pay.noQ', { v: money(due.cp), name: due.follower }), { ok: t('fl.pay.no') }))) return null;
  const res = await send(ctx, 'post', `/followers/${encodeURIComponent(fid)}/dues/${encodeURIComponent(dueId)}/answer`, { accept, characterId }, t(accept ? 'fl.pay.paid' : 'fl.pay.refused', { v: money(due.cp), name: due.follower }));
  if (res && accept) store.invalidate(charsKey(ctx));
  return res;
}

async function stopFlow(ctx, f) {
  const st = await choose(ctx, { title: t('fl.stopTitle', { name: f.name }), text: t('fl.stopText'), options: [['ended', t('fl.stop.ended'), 'primary'], ['dismissed', t('fl.stop.dismissed')], ['left', t('fl.stop.left')], ['dead', t('fl.stop.dead')]] });
  if (!st) return null;
  return send(ctx, 'patch', `/followers/${encodeURIComponent(f.id)}`, { status: st }, t('fl.stopped', { name: f.name, st: t('fl.st.' + st) }));
}

async function moraleEventFlow(ctx, f, expId) {
  const k = await choose(ctx, { title: f ? t('fl.mo.eventTitle', { name: f.name }) : t('fl.mo.allTitle'), text: f ? t('fl.mo.eventText') : t('fl.mo.allText'), wide: true, options: Object.entries(MORALE_EVENTS).map(([key, d]) => [key, `${t('fl.mo.k.' + key)} (${signed(d)})`, '']) });
  if (!k) return null;
  if (f) return send(ctx, 'post', `/followers/${encodeURIComponent(f.id)}/morale`, { op: 'event', k }, t('fl.mo.done', { name: f.name }));
  const res = await send(ctx, 'post', '/followers/morale', { expedition: expId || undefined, k }, null);
  if (res) ctx.toast(t('fl.mo.allDone', { n: res.proposed || 0 }), { type: 'ok' });
  return res;
}

async function saveRules(ctx, followers, okKey) {
  const res = await api.patch(ctx.path(''), { settings: { followers } }, { queue: false }).catch((e) => { ctx.toast(e.message, { type: 'warn' }); return null; });
  if (!res) return;
  store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
  refresh(ctx);
  ctx.toast(t(okKey), { type: 'ok' });
}

// ------------------------------------------------------------ vue
// écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'suivants', scope: 'campaign', title: 'fl.title', navTitle: 'fl.nav', icon: 'users', nav: true, order: 28, space: 'compagnie', spaceAfter: 'butin' };
export default {
  ...lazy,
  render(ctx) {
    const q = ctx.use(FL_KEY(ctx));
    ctx.use(charsKey(ctx));
    if (moduleOn('expeditions')) ctx.use(EXP_KEY(ctx));
    const v = q.data;
    const tools = v?.canHire ? `<button type="button" class="btn primary" data-a="fl-hire" data-exp="${esc(ctx.route.id || '')}">${ctx.icon('plus')}<span>${th('fl.hire')}</span></button>` : '';
    const top = head(ctx, 'fl.title', v?.canHire ? 'fl.introGm' : 'fl.intro', tools);
    if (q.loading && !v) return `${top}${skel(3)}`;
    if (q.error) return `${top}${errBox(ctx, q.error)}`;
    const { combat } = S.useCombat(ctx);
    const only = ctx.route.id || null;
    const exps = new Map((store.get(EXP_KEY(ctx))?.items || []).map((e) => [e.id, e]));
    const groups = new Map();
    for (const f of v.items || []) {
      const k = f.expeditionId || '';
      if (only && k !== only) continue;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    }
    // une sortie que je mène et qui n'a encore aucun suivant : sa section (pour y engager)
    if (only && !groups.has(only) && leadsExp(ctx, only)) groups.set(only, []);
    const order = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : 0));
    const sections = order.map((k) => {
      const list = groups.get(k);
      const e = k ? exps.get(k) : null;
      const exp = k ? { id: k, title: e?.title || list.find((f) => f.expedition)?.expedition?.title || t('fl.expUnknown'), status: e?.data?.status || list.find((f) => f.expedition)?.expedition?.status || 'proposed' } : null;
      return section(ctx, `fl-sec-${k || 'group'}`, list, { combat, exp });
    }).join('');
    const back = only ? `<p class="small" data-key="fl-all"><a href="${esc(ctx.href({ cid: ctx.cid, view: 'suivants' }))}">${ctx.icon('users')} ${th('fl.seeAll')}</a></p>` : '';
    const empty = !sections ? `<div class="card empty" data-key="fl-none"><p>${ctx.icon('users')}</p><p>${th(v.canHire ? 'fl.noneGm' : 'fl.none')}</p>${v.canHire ? `<p><button type="button" class="btn" data-a="fl-hire" data-exp="${esc(only || '')}">${th('fl.hire')}</button></p>` : ''}</div>` : '';
    return `${top}<div class="stack fl-view">
      ${duesBanner(ctx, v.dues)}${back}${empty}${sections}
      ${isGm(ctx) ? rulesCard(ctx, v) : ''}
    </div>`;
  },
  actions: {
    'fl-hire': (el, ctx) => hireFlow(ctx, el.dataset.exp || ''),
    'fl-edit': (el, ctx) => { const f = flById(ctx, el.dataset.id); return f ? editFlow(ctx, f) : null; },
    'fl-ask': (el, ctx) => { const f = flById(ctx, el.dataset.id); return f ? askFlow(ctx, f) : null; },
    'fl-stop': (el, ctx) => { const f = flById(ctx, el.dataset.id); return f ? stopFlow(ctx, f) : null; },
    'fl-rehire': (el, ctx) => { const f = flById(ctx, el.dataset.id); return f ? rehireFlow(ctx, f) : null; },
    'fl-del': async (el, ctx) => {
      const f = flById(ctx, el.dataset.id); if (!f) return;
      if (await ctx.confirm(t('fl.delQ', { name: f.name }), { ok: t('fl.del') })) await send(ctx, 'del', `/followers/${encodeURIComponent(f.id)}`, null, t('fl.deleted', { name: f.name }));
    },
    'fl-settle': (el, ctx) => settleFlow(ctx, el.dataset.exp || ''),
    'fl-pay': (el, ctx) => payFlow(ctx, el.dataset.id, el.dataset.due, true),
    'fl-refuse': (el, ctx) => payFlow(ctx, el.dataset.id, el.dataset.due, false),
    'fl-due-cancel': (el, ctx) => send(ctx, 'post', `/followers/${encodeURIComponent(el.dataset.id)}/dues/${encodeURIComponent(el.dataset.due)}/cancel`, {}, t('fl.due.cancelled')),
    'fl-mo': async (el, ctx) => {
      const f = flById(ctx, el.dataset.id); if (!f) return;
      const op = el.dataset.op;
      const body = { op };
      if (op === 'apply' || op === 'dismiss') body.hint = el.dataset.hint;
      if (op === 'adjust') body.d = Number(el.dataset.d) || 0;
      if (op === 'resolve') body.outcome = el.dataset.outcome;
      if (op === 'resolve' && body.outcome === 'flee' && !(await ctx.confirm(t('fl.mo.fleeQ', { name: f.name }), { ok: t('fl.mo.out.flee') }))) return;
      el.disabled = true;
      try { await send(ctx, 'post', `/followers/${encodeURIComponent(f.id)}/morale`, body, null); } finally { el.disabled = false; }
    },
    'fl-mo-event': (el, ctx) => { const f = flById(ctx, el.dataset.id); return f ? moraleEventFlow(ctx, f) : null; },
    'fl-mo-all': (el, ctx) => moraleEventFlow(ctx, null, el.dataset.exp || ''),
    'fl-mo-rule': (el, ctx) => { const r = listOf(ctx)?.rules || {}; return saveRules(ctx, { morale: !r.morale, start: r.start ?? MORALE.start }, r.morale ? 'fl.rules.moraleOffDone' : 'fl.rules.moraleOnDone'); },
    'fl-mo-start': async (el, ctx) => {
      const r = listOf(ctx)?.rules || {};
      const v = await ctx.form({ title: t('fl.rules.startTitle'), ok: t('ui.save'), intro: `<p class="hint">${th('fl.rules.startHint')}</p>`,
        fields: [{ id: 'start', label: t('fl.rules.startLabel'), type: 'number', min: MORALE.min, max: MORALE.max, value: r.start ?? MORALE.start, required: true, autofocus: true }],
        validate: (x) => (Number.isInteger(x.start) && x.start >= MORALE.min && x.start <= MORALE.max ? '' : t('fl.err.start')) });
      if (v) await saveRules(ctx, { morale: true, start: v.start }, 'fl.rules.saved');
    },
    'fl-wages': async (el, ctx) => {
      const w = listOf(ctx)?.wages || {};
      const v = await ctx.form({ title: t('fl.rules.wagesTitle'), ok: t('ui.save'), intro: `<p class="hint">${th('fl.rules.wagesEditHint')}</p>`,
        fields: [
          { id: 'skilled', label: t('fl.rules.skilledGp'), type: 'number', min: 0, step: 0.01, value: (w.skilled || 0) / 100, required: true },
          { id: 'untrained', label: t('fl.rules.untrainedGp'), type: 'number', min: 0, step: 0.01, value: (w.untrained || 0) / 100, required: true },
        ] });
      if (!v) return;
      const downtime = { ...(ctx.campaign?.settings?.downtime || {}), skilledCp: Math.round((Number(v.skilled) || 0) * 100), untrainedCp: Math.round((Number(v.untrained) || 0) * 100) };
      const res = await api.patch(ctx.path(''), { settings: { downtime } }, { queue: false }).catch((e) => { ctx.toast(e.message, { type: 'warn' }); return null; });
      if (res) { store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res }); refresh(ctx); ctx.toast(t('fl.rules.saved'), { type: 'ok' }); }
    },
  },
};
