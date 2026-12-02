/* Vue « Combat » (id combat) : le combat partagé de la table.
   Joueur : ordre d'initiative, round, tour en cours, bandeau « C'est à toi ! » (son + vibration), « Fin de mon tour »,
   rejoindre avec son personnage et son jet (1d20 + initiative de la fiche, ou saisi), ses états, l'état des alliés.
   Meneur (MJ ou lanceur) : monstres du SRD (PV et CA pré-remplis, réservés au meneur), groupes « Gobelin ×4 »,
   cachés / révélés, dégâts rapides, états, suivant / précédent, fin. Conflits 409 : rechargement et reprise silencieux. */
import * as S from './_soiree.js';
import { groupCombatants, logEntry, currentTurn, turnKey, monsterInitMod, monsterName, encounterCombatants } from './_soiree-logic.js';
import { CONDITIONS } from '../../../shared/i18n-terms.js';
import { derive } from '../../../shared/rules/character.js';
import { roll } from '../../../shared/rules/dice.js';
import { rand } from '../core/util.js';

const condLabel = (ctx, id) => S.condText(id);
const crText = (cr) => ({ 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[cr] || String(cr));
const fmtMod = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

function myInitMod(ctx, char) {
  try { return char?.sheet ? derive(char.sheet).init : 0; } catch (e) { return 0; }
}
function luckOf(char) { try { return !!(char?.sheet && derive(char.sheet).luck); } catch (e) { return false; } }

// ------------------------------------------------------------ lignes de l'ordre d'initiative
function hpHtml(ctx, c, lead) {
  const { esc, th } = ctx;
  if (c.hp && c.hp.max != null) {
    const pct = c.hp.max ? Math.max(0, Math.min(100, Math.round((100 * c.hp.current) / c.hp.max))) : 0;
    const tone = c.hpState === 'down' || c.hpState === 'dead' ? 'bad' : pct <= 50 ? 'warn' : '';
    return `<span class="so-hp ${tone}"><b class="num">${esc(c.hp.current)}</b><span class="muted">/${esc(c.hp.max)} ${th('w.perso.hp')}</span>${c.hp.temp ? ` <span class="muted">+${esc(c.hp.temp)}</span>` : ''}</span>`;
  }
  if (!c.hpState) return '';
  if (c.kind !== 'pc' && !lead && !['down', 'dead'].includes(c.hpState)) return '';
  return `<span class="pill ${S.hpTone(c.hpState)} so-state">${c.kind !== 'pc' && ['down', 'dead'].includes(c.hpState) ? ctx.th('soiree.combat.defeated') : S.hpWord(c.hpState)}</span>`;
}
function condsHtml(ctx, c) {
  return (c.conditions || []).length ? `<span class="so-conds">${c.conditions.map((x) => `<span class="pill line">${ctx.esc(condLabel(ctx, x))}</span>`).join('')}</span>` : '';
}
function kindIcon(ctx, c) {
  const k = c.kind === 'pc' ? 'user' : c.kind === 'ally' ? 'shield' : c.kind === 'lair' ? 'castle' : 'skull';
  return `<span class="so-kindic" title="${ctx.th('soiree.combat.kind.' + c.kind)}">${ctx.icon(k)}<span class="sr">${ctx.th('soiree.combat.kind.' + c.kind)}</span></span>`;
}

function rowHtml(ctx, combat, c, { lead, curId }) {
  const { esc, th, icon } = ctx;
  const mine = c.ownerId === ctx.me?.id;
  const isCur = c.id === curId;
  const canInit = lead || mine;
  const tools = [];
  if (lead && c.kind !== 'pc') {
    tools.push(`<button type="button" class="btn sm so-hpbtn" data-a="cb-dmg" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.hpOf', { name: c.name })}">${icon('heart')}<span>±</span></button>`);
    tools.push(`<button type="button" class="iconbtn sm bordered" data-a="cb-hide" data-id="${esc(c.id)}" aria-pressed="${!!c.hidden}" aria-label="${th(c.hidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: c.name })}" title="${th(c.hidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: c.name })}">${icon(c.hidden ? 'eyeoff' : 'eye')}</button>`);
  }
  if (lead) tools.push(`<button type="button" class="iconbtn sm bordered" data-a="cb-edit" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.editOf', { name: c.name })}" title="${th('soiree.combat.editOf', { name: c.name })}">${icon('more')}</button>`);
  else if (mine) tools.push(`<button type="button" class="btn sm" data-a="cb-edit" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.condsOf', { name: c.name })}">${icon('flame')}<span>${th('soiree.combat.condsBtn')}</span></button>`);
  return `<li class="so-cb${isCur ? ' so-cur' : ''}${c.hidden ? ' so-hidden' : ''}${mine ? ' so-mine' : ''}" data-key="c-${esc(c.id)}"${isCur ? ' aria-current="true"' : ''}>
    <button type="button" class="so-init" data-a="cb-init" data-id="${esc(c.id)}"${canInit ? '' : ' disabled'} aria-label="${th('soiree.combat.initOf', { name: c.name, n: c.init ?? '—' })}">${c.init ?? '—'}</button>
    <div class="grow so-cb-main"><div class="so-cb-n">${kindIcon(ctx, c)}<b>${esc(c.name)}</b>${isCur ? `<span class="pill brand">${icon('hourglassTurn')}${th('soiree.combat.now')}</span>` : ''}${c.hidden ? `<span class="pill warn">${icon('eyeoff')}${th('soiree.combat.hidden')}</span>` : ''}${lead && c.ac != null ? `<span class="pill line">${th('w.perso.ac')} ${esc(c.ac)}</span>` : ''}</div>
      <div class="so-cb-s">${hpHtml(ctx, c, lead)}${condsHtml(ctx, c)}${lead && c.note ? `<span class="small muted">${esc(c.note)}</span>` : ''}</div></div>
    ${tools.length ? `<div class="so-cb-a">${tools.join('')}</div>` : ''}
  </li>`;
}

function groupHtml(ctx, combat, g, o) {
  const { esc, th, icon } = ctx;
  if (g.single) return rowHtml(ctx, combat, g.members[0], o);
  const down = g.members.filter((m) => ['down', 'dead'].includes(m.hpState)).length;
  const isCur = g.members.some((m) => m.id === o.curId);
  const anyHidden = g.members.some((m) => m.hidden);
  const chips = g.members.map((m) => {
    const hp = m.hp && m.hp.max != null ? `${m.hp.current}/${m.hp.max}` : ['down', 'dead'].includes(m.hpState) ? th('soiree.combat.defeated') : '';
    const lab = `${m.name}${hp ? ' · ' + hp : ''}`;
    return o.lead
      ? `<button type="button" class="chip so-mchip${m.id === o.curId ? ' on' : ''}${['down', 'dead'].includes(m.hpState) ? ' so-down' : ''}${m.hidden ? ' so-hidden' : ''}" data-a="cb-edit" data-id="${esc(m.id)}" data-key="m-${esc(m.id)}" aria-label="${th('soiree.combat.editOf', { name: lab })}">${m.hidden ? icon('eyeoff') : ''}${esc(m.name.replace(g.base, '').trim() || m.name)}${hp ? ` <span class="num">${esc(hp)}</span>` : ''}</button>`
      : `<span class="pill line${['down', 'dead'].includes(m.hpState) ? ' so-down' : ''}" data-key="m-${esc(m.id)}">${esc(m.name.replace(g.base, '').trim() || m.name)}${hp ? ` · ${esc(hp)}` : ''}</span>`;
  }).join('');
  const ac = o.lead && g.members[0].ac != null ? `<span class="pill line">${th('w.perso.ac')} ${esc(g.members[0].ac)}</span>` : '';
  return `<li class="so-cb so-group${isCur ? ' so-cur' : ''}${anyHidden ? ' so-hidden' : ''}" data-key="g-${esc(g.key)}"${isCur ? ' aria-current="true"' : ''}>
    <button type="button" class="so-init" data-a="cb-init" data-id="${esc(g.members[0].id)}" data-group="${esc(g.members.map((m) => m.id).join(','))}"${o.lead ? '' : ' disabled'} aria-label="${th('soiree.combat.initOf', { name: g.name, n: g.init ?? '—' })}">${g.init ?? '—'}</button>
    <div class="grow so-cb-main"><div class="so-cb-n">${kindIcon(ctx, g.members[0])}<b>${esc(g.name)} ×${g.members.length}</b>${isCur ? `<span class="pill brand">${icon('hourglassTurn')}${th('soiree.combat.now')}</span>` : ''}${down ? `<span class="pill bad">${th('soiree.combat.groupDown', { n: down })}</span>` : ''}${ac}</div>
      <div class="so-mchips">${chips}</div></div>
    ${o.lead ? `<div class="so-cb-a"><button type="button" class="iconbtn sm bordered" data-a="cb-hide-group" data-ids="${esc(g.members.map((m) => m.id).join(','))}" aria-pressed="${anyHidden}" aria-label="${th(anyHidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: g.name })}" title="${th(anyHidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: g.name })}">${icon(anyHidden ? 'eyeoff' : 'eye')}</button></div>` : ''}
  </li>`;
}

// ------------------------------------------------------------ cartes
function joinHtml(ctx, combat) {
  const { th, esc, icon } = ctx;
  if (S.isGuest(ctx)) return '';
  const inIds = new Set(combat.order.map((c) => c.characterId).filter(Boolean));
  const mine = S.myChars(ctx).filter((c) => !inIds.has(c.id));
  if (!mine.length) return '';
  const pick = mine.find((c) => c.id === ctx.ui.joinChar) || mine.find((c) => c.id === ctx.character?.id) || mine[0];
  const mod = myInitMod(ctx, pick);
  return `<section class="card so-joincb" data-key="join" aria-labelledby="so-join-h">
    <div class="card-h"><h2 id="so-join-h">${icon('user')}<span>${th('soiree.combat.join', { name: pick.name })}</span></h2></div>
    ${mine.length > 1 ? `<label class="sr" for="cb-joinchar">${th('soiree.session.withChar')}</label><select id="cb-joinchar" data-a="cb-joinchar">${mine.map((c) => `<option value="${esc(c.id)}"${c.id === pick.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
    <div class="so-joinrow">
      <button type="button" class="btn primary lg" data-a="cb-roll-join" data-char="${esc(pick.id)}">${icon('d20')}<span>${th('soiree.combat.rollJoin', { expr: `1d20${fmtMod(mod)}` })}</span></button>
      <form class="row nowrap so-initform" data-form="cb-join"><label class="sr" for="cb-init-in">${th('soiree.combat.myInit')}</label>
        <input id="cb-init-in" name="init" type="number" inputmode="numeric" min="-20" max="60" placeholder="${th('soiree.combat.myInit')}" data-keep="1">
        <input type="hidden" name="characterId" value="${esc(pick.id)}">
        <button type="submit" class="btn">${th('soiree.combat.joinWith')}</button></form>
    </div></section>`;
}

function addHtml(ctx) {
  const { th, esc, icon } = ctx;
  const q = String(ctx.ui.q || '').trim();
  const mons = S.useMonsters(ctx).data;
  const res = q.length >= 2 ? ctx.use(`/api/srd/search?kind=monstre&limit=8&q=${encodeURIComponent(q)}`) : null;
  const sub = (r) => {
    if (ctx.lang === 'fr') return r.sub || '';
    const m = mons?.get?.(r.id);
    return m ? `CR ${crText(m.cr)} · ${m.ty}` : '';
  };
  const list = res ? (res.loading ? S.skel(2) : (res.data?.items || []).length ? `<ul class="list so-srd">${res.data.items.map((r) => `<li data-key="r-${esc(r.id)}"><button type="button" class="so-pick" data-a="cb-pick" data-id="${esc(r.id)}"><span class="t">${ctx.srdTerm(r)}</span><span class="s">${esc(sub(r))}</span></button></li>`).join('')}</ul>` : `<p class="muted small">${th('soiree.combat.noResult')}</p>`) : '';
  const p = ctx.ui.pick;
  const picked = p ? `<form class="so-picked card inner" data-form="cb-add" data-key="pick-${esc(p.id || 'custom')}">
      <div class="field full"><label for="cb-name">${th('soiree.combat.name')}</label><input id="cb-name" name="name" type="text" maxlength="70" value="${esc(p.name)}" required></div>
      <div class="so-fields">
        <div class="field"><label for="cb-count">${th('soiree.combat.count')}</label><input id="cb-count" name="count" type="number" inputmode="numeric" min="1" max="20" value="${esc(p.count || 1)}"></div>
        <div class="field"><label for="cb-hp">${th('w.perso.hp')}</label><input id="cb-hp" name="hp" type="number" inputmode="numeric" min="0" max="9999" value="${esc(p.hp ?? '')}"></div>
        <div class="field"><label for="cb-ac">${th('w.perso.ac')}</label><input id="cb-ac" name="ac" type="number" inputmode="numeric" min="0" max="40" value="${esc(p.ac ?? '')}"></div>
        <div class="field"><label for="cb-init">${th('soiree.combat.init')}</label><input id="cb-init" name="init" type="number" inputmode="numeric" min="-20" max="60" placeholder="${th('soiree.combat.initAuto', { mod: fmtMod(p.mod || 0) })}" value=""></div>
      </div>
      <label class="check"><input type="checkbox" name="hidden"${p.hidden ? ' checked' : ''}><span>${th('soiree.combat.addHidden')}<small>${th('soiree.combat.addHiddenHint')}</small></span></label>
      <div class="row end"><button type="button" class="btn ghost" data-a="cb-unpick">${th('ui.cancel')}</button><button type="submit" class="btn primary">${icon('plus')}<span>${th('soiree.combat.addGo')}</span></button></div>
      ${p.id ? `<p class="xsmall muted">${th('settings.srd')}</p>` : ''}
    </form>` : '';
  return `<section class="card so-add" data-key="add" aria-labelledby="so-add-h">
    <div class="card-h"><h2 id="so-add-h">${icon('skull')}<span>${th('soiree.combat.addTitle')}</span></h2><span class="pill line">${icon('lock')}${th('soiree.combat.leadOnly')}</span></div>
    ${picked || `<label class="sr" for="cb-q">${th('soiree.combat.search')}</label><input id="cb-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('soiree.combat.searchPh')}" autocomplete="off" data-keep="1">
    ${list}<div class="row"><button type="button" class="btn ghost sm" data-a="cb-custom">${icon('plus')}<span>${th('soiree.combat.custom')}</span></button>${addPcHtml(ctx)}</div>`}
  </section>`;
}
/** Le meneur peut inscrire les personnages qui ne sont pas encore dans le combat (joueur sans téléphone). */
function addPcHtml(ctx) {
  const combat = S.useCombat(ctx).combat;
  const inIds = new Set((combat?.order || []).map((c) => c.characterId).filter(Boolean));
  const rest = S.useChars(ctx).list.filter((c) => c.status === 'active' && !inIds.has(c.id));
  if (!rest.length) return '';
  return `<button type="button" class="btn ghost sm" data-a="cb-addpc">${ctx.icon('users')}<span>${ctx.th('soiree.combat.addPc')}</span></button>`;
}

function alliesHtml(ctx, combat) {
  const { th, esc, icon } = ctx;
  const allies = combat.order.filter((c) => (c.kind === 'pc' || c.kind === 'ally') && c.ownerId !== ctx.me?.id);
  if (!allies.length) return '';
  return `<section class="card so-allies" data-key="allies" aria-labelledby="so-al-h"><div class="card-h"><h2 id="so-al-h">${icon('users')}<span>${th('soiree.combat.allies')}</span></h2></div>
    <ul class="list">${allies.map((c) => `<li data-key="a-${esc(c.id)}"><span><span class="t">${esc(c.name)}</span>${c.ownerId ? `<span class="s"> · ${esc(S.memberName(ctx, c.ownerId))}</span>` : ''}<br>${condsHtml(ctx, c)}</span>${hpHtml(ctx, c, false) || `<span class="muted small">${th('soiree.combat.notShared')}</span>`}</li>`).join('')}</ul>
    <p class="hint">${th('soiree.combat.alliesHint')}</p></section>`;
}

function logHtml(ctx, combat) {
  const { th, esc, icon } = ctx;
  const lead = combat.canDrive;
  const names = new Set(combat.order.map((c) => c.name));
  const lines = (combat.log || []).slice().reverse().map((l) => ({ l, p: logEntry(l) }))
    .filter(({ p }) => lead || ((!p.name || names.has(p.name)) && p.code !== 'added'));
  if (!lines.length) return '';
  const text = ({ p }) => (p.code === 'raw' ? p.text : ctx.t('soiree.log.' + p.code, { name: p.name || '', n: p.n ?? '' }));
  return `<details class="card so-log" data-key="log"><summary><h2>${icon('scroll')}<span>${th('soiree.combat.log', { n: lines.length })}</span></h2></summary>
    <ol class="so-logl">${lines.slice(0, 40).map((x, i) => `<li data-key="l-${i}-${esc(x.l.t)}"><span class="muted num">${esc(ctx.fmtDate(x.l.t, 'time'))}</span> ${esc(text(x))}${x.l.by ? ` <span class="muted small">· ${esc(S.memberName(ctx, x.l.by))}</span>` : ''}</li>`).join('')}</ol></details>`;
}

// ------------------------------------------------------------ rendu
function renderCombat(ctx, combat) {
  const { th, icon, esc } = ctx;
  const lead = combat.canDrive;
  const cur = currentTurn(combat);
  const mineTurn = !!(cur && cur.ownerId === ctx.me?.id && !S.isGuest(ctx));
  if (mineTurn) { const key = turnKey(combat.id, combat.round, cur.name); setTimeout(() => S.yourTurnAlert({ key, name: cur.name, round: combat.round, toastIt: false }), 0); }
  const groups = groupCombatants(combat.order);
  const o = { lead, curId: combat.turnId };
  const banner = mineTurn ? `<div class="so-yourturn" role="alert" data-key="yt"><div><b>${th('soiree.turn.banner')}</b><span>${th('soiree.turn.bannerSub', { name: cur.name, round: combat.round })}</span></div>
      <button type="button" class="btn lg so-endturn" data-a="cb-next">${icon('check')}<span>${th('soiree.turn.end')}</span></button></div>` : '';
  const turnLine = cur ? th('soiree.combat.turnOf', { name: cur.name }) : th('soiree.combat.waiting');
  const turn = `<section class="card so-turn" data-key="turn" aria-live="polite">
      <div class="so-turn-l"><span class="pill brand so-round">${th('soiree.combat.round', { n: combat.round })}</span><b class="so-turnname">${esc(turnLine)}</b></div>
      ${lead ? `<div class="row nowrap so-turnbtns"><button type="button" class="btn" data-a="cb-prev" aria-label="${th('soiree.combat.prev')}">${icon('chevl')}<span class="so-hide-sm">${th('soiree.combat.prev')}</span></button>
        <button type="button" class="btn primary lg" data-a="cb-next">${th('soiree.combat.next')}${icon('chev')}</button></div>` : ''}
    </section>`;
  const order = combat.order.length
    ? `<ol class="so-order" aria-label="${th('soiree.combat.order')}">${groups.map((g) => groupHtml(ctx, combat, g, o)).join('')}</ol>`
    : `<div class="empty"><p>${th('soiree.combat.emptyOrder')}</p></div>`;
  return `${banner}${turn}
    <section class="card so-ordercard" data-key="order" aria-labelledby="so-ord-h"><div class="card-h"><h2 id="so-ord-h">${icon('sword')}<span>${esc(combat.name || th('soiree.combat.order'))}</span></h2>${lead ? `<span class="pill line">${icon('shield')}${th('soiree.combat.youLead')}</span>` : ''}</div>${order}</section>
    ${joinHtml(ctx, combat)}
    ${lead ? addHtml(ctx) : ''}
    ${alliesHtml(ctx, combat)}
    ${logHtml(ctx, combat)}
    ${lead ? `<div class="row end" data-key="endrow"><button type="button" class="btn ghost danger" data-a="cb-end">${icon('flag')}<span>${th('soiree.combat.end')}</span></button></div>` : ''}`;
}

// ------------------------------------------------------------ feuilles (gestes du meneur et du joueur)
function findC(ctx, id) { return (S.useCombat(ctx).combat?.order || []).find((c) => c.id === id) || (ctx.store.get(ctx.path('/combat'))?.current?.order || []).find((c) => c.id === id); }

function hpSheet(ctx, c) {
  const s = ctx.sheet({
    title: `${ctx.icon('heart')} ${ctx.esc(c.name)}`,
    body: `<form class="stack tight" data-hp-form><p class="lead so-hpnow">${c.hp ? `<b class="num">${ctx.esc(c.hp.current)}</b> / ${ctx.esc(c.hp.max)} ${ctx.th('w.perso.hp')}` : ctx.th('soiree.combat.noHp')}</p>
      <label for="cb-amount">${ctx.th('w.perso.amount')}</label><input id="cb-amount" name="amount" type="number" inputmode="numeric" min="1" max="9999" required autofocus>
      <div class="so-quickn">${[1, 2, 3, 5, 8, 10].map((n) => `<button type="button" class="btn sm" data-n="${n}">${n}</button>`).join('')}</div>
      <button type="submit" hidden></button></form>`,
    foot: `<button type="button" class="btn" data-heal>${ctx.icon('plus')}<span>${ctx.th('w.perso.heal')}</span></button><button type="button" class="btn primary" data-dmg>${ctx.icon('minus')}<span>${ctx.th('w.perso.damage')}</span></button>`,
  });
  const input = s.el.querySelector('#cb-amount');
  s.el.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { input.value = b.dataset.n; input.focus(); }; });
  const go = async (heal) => {
    const n = Math.trunc(Number(input.value));
    if (!(n >= 1)) { input.focus(); return; }
    const before = c.hp ? { ...c.hp } : null;
    s.close(true);
    const args = heal && c.hp ? { id: c.id, hp: { current: Math.min(c.hp.max, c.hp.current + n), max: c.hp.max } } : { id: c.id, damage: heal ? -n : n };
    const res = await S.combatOp(ctx, 'update', args);
    const after = res?.order?.find((x) => x.id === c.id);
    ctx.toast(ctx.t(heal ? 'soiree.combat.healed' : 'soiree.combat.damaged', { name: c.name, n, hp: after?.hp ? `${after.hp.current}/${after.hp.max}` : '?' }), { type: 'ok' });
    if (before) ctx.pushUndo(ctx.t('soiree.combat.undoHp', { name: c.name }), () => S.combatOp(ctx, 'update', { id: c.id, hp: before }));
    ctx.play('tap');
  };
  s.el.querySelector('[data-hp-form]').addEventListener('submit', (e) => { e.preventDefault(); go(false).catch((err) => ctx.toast(err.message, { type: 'error' })); });
  s.el.querySelector('[data-dmg]').onclick = () => go(false).catch((err) => ctx.toast(err.message, { type: 'error' }));
  s.el.querySelector('[data-heal]').onclick = () => go(true).catch((err) => ctx.toast(err.message, { type: 'error' }));
}

function condSheet(ctx, c) {
  const on = new Set((c.conditions || []).map((x) => CONDITIONS.find((y) => y.id === x || y.en.toLowerCase() === String(x).toLowerCase())?.id || x));
  const s = ctx.sheet({
    title: `${ctx.icon('flame')} ${ctx.th('soiree.combat.condsOf', { name: c.name })}`,
    body: `<p class="hint">${ctx.th('soiree.combat.condsHint')}</p><div class="chips so-condchips">${CONDITIONS.map((x) => `<button type="button" class="chip" data-cond="${ctx.esc(x.id)}" aria-pressed="${on.has(x.id)}">${ctx.term(x.en, x.fr)}</button>`).join('')}</div>`,
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-save>${ctx.th('ui.save')}</button>`,
  });
  s.el.querySelectorAll('[data-cond]').forEach((b) => { b.onclick = () => { const v = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(v)); if (v) on.add(b.dataset.cond); else on.delete(b.dataset.cond); }; });
  s.el.querySelector('[data-save]').onclick = async () => {
    s.close(true);
    try {
      const prev = c.conditions || [];
      await S.combatOp(ctx, 'conditions', { id: c.id, conditions: [...on] });
      ctx.toast(ctx.t('soiree.combat.condsSaved', { name: c.name }), { type: 'ok' });
      ctx.pushUndo(ctx.t('soiree.combat.undoConds', { name: c.name }), () => S.combatOp(ctx, 'conditions', { id: c.id, conditions: prev }));
    } catch (e) { ctx.toast(e.message, { type: 'error' }); }
  };
}

function editSheet(ctx, c) {
  const combat = S.useCombat(ctx).combat || ctx.store.get(ctx.path('/combat'))?.current;
  const lead = combat?.canDrive;
  if (!lead) { condSheet(ctx, c); return; }
  const npc = c.kind !== 'pc';
  const { th, esc, icon } = ctx;
  const s = ctx.sheet({
    title: `${icon('more')} ${esc(c.name)}`,
    body: `<div class="row so-editq">${npc ? `<button type="button" class="btn" data-x="hp">${icon('heart')}<span>${th('soiree.combat.hpBtn')}</span></button>` : ''}
        <button type="button" class="btn" data-x="cond">${icon('flame')}<span>${th('soiree.combat.condsBtn')}</span></button>
        ${npc ? `<button type="button" class="btn" data-x="hide">${icon(c.hidden ? 'eye' : 'eyeoff')}<span>${th(c.hidden ? 'soiree.combat.revealShort' : 'soiree.combat.hideShort')}</span></button>` : ''}</div>
      <form class="form" data-edit-form>
        <div class="field"><label for="cbe-name">${th('soiree.combat.name')}</label><input id="cbe-name" name="name" type="text" maxlength="80" value="${esc(c.name)}"></div>
        ${npc ? `<div class="field"><label for="cbe-hpmax">${th('soiree.combat.hpMax')}</label><input id="cbe-hpmax" name="hpmax" type="number" min="0" max="9999" value="${esc(c.hp?.max ?? '')}"></div>
        <div class="field"><label for="cbe-ac">${th('w.perso.ac')}</label><input id="cbe-ac" name="ac" type="number" min="0" max="40" value="${esc(c.ac ?? '')}"></div>
        <label class="check full"><input type="checkbox" name="showHp"${c.showHp ? ' checked' : ''}><span>${th('soiree.combat.showHp')}<small>${th('soiree.combat.showHpHint')}</small></span></label>
        <div class="field full"><label for="cbe-note">${th('soiree.combat.note')}</label><input id="cbe-note" name="note" type="text" maxlength="500" value="${esc(c.note || '')}"></div>` : ''}
        <button type="submit" hidden></button></form>`,
    foot: `<button type="button" class="btn ghost danger" data-remove>${icon('trash')}<span>${th('soiree.combat.remove')}</span></button><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-save>${th('ui.save')}</button>`,
  });
  s.el.querySelectorAll('[data-x]').forEach((b) => {
    b.onclick = async () => {
      s.close(null);
      if (b.dataset.x === 'hp') hpSheet(ctx, c);
      else if (b.dataset.x === 'cond') condSheet(ctx, c);
      else await toggleHidden(ctx, [c.id], !c.hidden).catch((e) => ctx.toast(e.message, { type: 'error' }));
    };
  });
  const save = async (e) => {
    e?.preventDefault();
    const f = s.el.querySelector('[data-edit-form]');
    const args = { id: c.id };
    const name = f.name.value.trim();
    if (name && name !== c.name) args.name = name;
    if (npc) {
      const max = f.hpmax.value === '' ? null : Math.trunc(Number(f.hpmax.value));
      if (max != null && max !== c.hp?.max) args.hp = { current: Math.min(c.hp?.current ?? max, max), max };
      const ac = f.ac.value === '' ? null : Math.trunc(Number(f.ac.value));
      if (ac != null && ac !== c.ac) args.ac = ac;
      if (f.showHp.checked !== !!c.showHp) args.showHp = f.showHp.checked;
      if (f.note.value.trim() !== (c.note || '')) args.note = f.note.value.trim();
    }
    s.close(true);
    if (Object.keys(args).length > 1) { await S.combatOp(ctx, 'update', args).catch((err) => ctx.toast(err.message, { type: 'error' })); ctx.toast(ctx.t('ui.saved'), { type: 'ok' }); }
  };
  s.el.querySelector('[data-edit-form]').addEventListener('submit', save);
  s.el.querySelector('[data-save]').onclick = save;
  s.el.querySelector('[data-remove]').onclick = async () => {
    s.close(null);
    if (!(await ctx.confirm(ctx.t('soiree.combat.removeQ', { name: c.name }), { danger: true, ok: ctx.t('soiree.combat.remove') }))) return;
    await S.combatOp(ctx, 'remove', { id: c.id });
    ctx.toast(ctx.t('soiree.combat.removed', { name: c.name }));
  };
}

async function toggleHidden(ctx, ids, hidden) {
  for (const id of ids) await S.combatOp(ctx, 'update', { id, hidden });
  const c = findC(ctx, ids[0]);
  ctx.toast(ctx.t(hidden ? 'soiree.combat.hiddenDone' : 'soiree.combat.revealedDone', { name: c ? (ids.length > 1 ? c.name.replace(/\s+\d+$/, '') : c.name) : '' }), { type: 'ok' });
}

/** Jet d'initiative (enregistré et visible du groupe : l'ordre est public). Hors ligne : jet local. */
async function rollInit(ctx, char) {
  const mod = myInitMod(ctx, char);
  const expr = `1d20${mod >= 0 ? '+' : ''}${mod}`;
  try {
    const res = await ctx.api.post(ctx.path('/dice'), { expr, label: ctx.t('soiree.combat.initLabel'), visibility: 'group', characterId: char.id, luck: luckOf(char) }, { queue: false });
    ctx.store.invalidate(ctx.path('/dice'));
    return res.result;
  } catch (e) {
    if (!e.offline) throw e;
    return roll(expr, { luck: luckOf(char), lang: ctx.lang });
  }
}

async function join(ctx, characterId, init) {
  const res = await S.combatOp(ctx, 'join', { characterId, init });
  const c = S.myChars(ctx).find((x) => x.id === characterId);
  ctx.toast(ctx.t('soiree.combat.joined', { name: c?.name || '', n: init }), { type: 'ok' });
  ctx.play('ok');
  return res;
}

export default {
  id: 'combat', scope: 'campaign', title: 'nav.combat', icon: 'sword', nav: true, order: 12,

  render(ctx) {
    const { th, icon } = ctx;
    const { combat, loading, error } = S.useCombat(ctx);
    const head = `<header class="view-h" data-key="head"><div><h1>${th('soiree.combat.title')}</h1><p>${combat ? th(combat.canDrive ? 'soiree.combat.subLead' : 'soiree.combat.subPlayer') : th('soiree.combat.sub')}</p></div>${S.headTools(ctx)}</header>`;
    if (loading) return `${head}<section class="card" data-key="load">${S.skel(5)}</section>`;
    if (error) return `${head}<section class="card" data-key="err">${S.errBox(ctx, error, 'cb-retry')}</section>`;
    if (!combat) {
      return `${head}<section class="card empty so-none" data-key="none"><p class="so-big">${icon('sword')}</p><p>${th('soiree.combat.none')}</p>
        ${S.isGuest(ctx) ? '' : `<button type="button" class="btn primary lg" data-a="cb-start">${icon('sword')}<span>${th('soiree.combat.start')}</span></button><p class="hint">${th('soiree.combat.startHint')}</p>`}</section>`;
    }
    return head + renderCombat(ctx, combat);
  },

  actions: {
    'cb-retry': (el, ctx) => { ctx.store.invalidate(ctx.path('/combat')); ctx.render(); },
    'cb-start': async (el, ctx) => {
      el.disabled = true;
      try {
        const res = await ctx.api.post(ctx.path('/combats'), { name: '', combatants: [] }, { queue: false });
        ctx.store.set(ctx.path('/combat'), { current: res });
        ctx.toast(ctx.t('soiree.combat.started'), { type: 'ok' });
      } catch (e) {
        if (e.status === 409) { ctx.store.invalidate(ctx.path('/combat')); ctx.toast(ctx.t('soiree.combat.already'), { type: 'warn' }); } else throw e;
      } finally { el.disabled = false; }
    },
    'cb-next': async (el, ctx) => {
      el.disabled = true;
      try { await S.combatOp(ctx, 'next'); ctx.play('tap'); } finally { el.disabled = false; }
    },
    'cb-prev': async (el, ctx) => { await S.combatOp(ctx, 'prev'); },
    'cb-end': async (el, ctx) => {
      const combat = S.useCombat(ctx).combat; if (!combat) return;
      if (!(await ctx.confirm(ctx.t('soiree.combat.endQ'), { danger: true, ok: ctx.t('soiree.combat.end') }))) return;
      await S.combatOp(ctx, 'end');
      const id = combat.id;
      const reopen = async () => {
        const r = await ctx.api.post(ctx.path(`/combats/${id}/ops`), { action: 'reopen', args: {} }, { queue: false });
        ctx.store.set(ctx.path('/combat'), { current: r });
      };
      ctx.toast(ctx.t('soiree.combat.ended'), { action: { label: ctx.t('undo.short'), run: () => reopen().catch((e) => ctx.toast(e.message, { type: 'error' })) } });
      ctx.pushUndo(ctx.t('soiree.combat.undoEnd'), reopen);
    },
    'cb-joinchar': (el, ctx) => ctx.set({ joinChar: el.value }),
    'cb-roll-join': async (el, ctx) => {
      const char = S.myChars(ctx).find((c) => c.id === el.dataset.char); if (!char) return;
      el.disabled = true;
      try {
        const r = await rollInit(ctx, char);
        ctx.play('dice');
        await join(ctx, char.id, r.total);
      } finally { el.disabled = false; }
    },
    'cb-init': async (el, ctx) => {
      const c = findC(ctx, el.dataset.id); if (!c) return;
      const ids = el.dataset.group ? el.dataset.group.split(',') : [c.id];
      const v = await ctx.form({ title: ctx.t('soiree.combat.initOf', { name: ids.length > 1 ? c.name.replace(/\s+\d+$/, '') : c.name, n: c.init ?? '—' }), fields: [{ id: 'init', label: ctx.t('soiree.combat.init'), type: 'number', min: -20, max: 60, value: c.init ?? '', required: true, autofocus: true }], ok: ctx.t('ui.save') });
      if (!v || v.init === '') return;
      for (const id of ids) await S.combatOp(ctx, 'setInit', { id, init: Math.trunc(v.init) });
    },
    'cb-dmg': (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) hpSheet(ctx, c); },
    'cb-edit': (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) editSheet(ctx, c); },
    'cb-hide': async (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) await toggleHidden(ctx, [c.id], !c.hidden); },
    'cb-hide-group': async (el, ctx) => {
      const ids = el.dataset.ids.split(',');
      const any = ids.some((id) => findC(ctx, id)?.hidden);
      await toggleHidden(ctx, ids, !any);
    },
    'cb-pick': async (el, ctx) => {
      const map = await S.loadMonsters();
      const rec = map.get(el.dataset.id);
      ctx.set({ pick: { id: el.dataset.id, name: monsterName(rec, S.tableLang(ctx)) || el.textContent.trim(), hp: rec?.hp ?? '', ac: rec?.ac ?? '', mod: monsterInitMod(rec), count: 1, hidden: false } });
      setTimeout(() => document.getElementById('cb-count')?.focus(), 40);
    },
    'cb-custom': (el, ctx) => { ctx.set({ pick: { id: null, name: String(ctx.ui.q || '').trim(), hp: '', ac: '', mod: 0, count: 1, hidden: false } }); setTimeout(() => document.getElementById('cb-name')?.focus(), 40); },
    'cb-unpick': (el, ctx) => ctx.set({ pick: null }),
    'cb-addpc': async (el, ctx) => {
      const combat = S.useCombat(ctx).combat;
      const inIds = new Set((combat?.order || []).map((c) => c.characterId).filter(Boolean));
      const rest = S.useChars(ctx).list.filter((c) => c.status === 'active' && !inIds.has(c.id));
      if (!rest.length) return;
      const v = await ctx.form({
        title: ctx.t('soiree.combat.addPc'),
        fields: [{ id: 'characterId', label: ctx.t('soiree.combat.who'), type: 'select', options: rest.map((c) => [c.id, `${c.name} (${c.ownerName})`]), value: rest[0].id }, { id: 'init', label: ctx.t('soiree.combat.init'), type: 'number', min: -20, max: 60, required: true, autofocus: true }],
        ok: ctx.t('soiree.combat.addGo'),
      });
      if (!v) return;
      const c = rest.find((x) => x.id === v.characterId);
      await S.combatOp(ctx, 'add', { combatants: [{ kind: 'pc', characterId: v.characterId, name: c?.name || '', init: Math.trunc(v.init) }] });
      ctx.toast(ctx.t('soiree.combat.pcAdded', { name: c?.name || '' }), { type: 'ok' });
    },
  },

  forms: {
    'cb-join': async (form, ctx, values) => {
      const init = String(values.init ?? '').trim();
      if (init === '' || !Number.isFinite(Number(init))) { ctx.toast(ctx.t('soiree.combat.initMissing'), { type: 'warn' }); form.querySelector('#cb-init-in')?.focus(); return; }
      await join(ctx, values.characterId, Math.trunc(Number(init)));
    },
    'cb-add': async (form, ctx, values) => {
      const p = ctx.ui.pick; if (!p) return;
      const name = String(values.name || '').trim();
      if (!name) { form.querySelector('#cb-name')?.focus(); return; }
      const srd = p.id ? await S.loadMonsters() : new Map();
      const m = { srd: p.id || null, name, count: values.count, hp: values.hp === '' ? null : values.hp, ac: values.ac === '' ? null : values.ac, init: values.init === '' ? null : values.init, hidden: !!form.querySelector('[name="hidden"]')?.checked };
      const combatants = encounterCombatants([m], { srd, lang: S.tableLang(ctx), rng: rand });
      if (!combatants.length) return;
      await S.combatOp(ctx, 'add', { combatants });
      ctx.set({ pick: null, q: '' });
      ctx.toast(ctx.t(m.hidden ? 'soiree.combat.addedHidden' : 'soiree.combat.added', { n: combatants.length, name, init: combatants[0].init }), { type: 'ok' });
      ctx.play('ok');
      setTimeout(() => document.getElementById('cb-q')?.focus(), 40);
    },
  },
};
