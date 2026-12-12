/* Butin et trésor : chaque gain (entrée « loot » : pièces, objets avec valeur, porteur, magique, harmonisé à qui),
   partage HAAG avec la dîme de la guilde (settings.tithe, 10 % par défaut ; shared/loot.js : split, formatCoins,
   cpToCoins) entre les participants choisis, « réglé » ; inventaire du groupe (entrée « stash » : la mule, le coffre
   de la guilde) ; dettes entre joueurs (entrées « debt », soldes simplifiés par balances) ; qui porte quel objet
   magique. */
import { split, totalCp, balances } from '../../../shared/loot.js';
import { uid, esc } from '../core/util.js';
import { t, th, fmtRel } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import * as W from './_wiki.js';
import { toCp, magicItems } from './_wikilib.js';
import { lootLeft, lootTakers } from './_g1-logic.js';
import { hasOwnCharacter } from './_objet.js';
import { srdRef, ruleOf } from './_peek.js';
import { shopsTab, shopActions } from './_marchand.js';
import { giveMoneyFlow } from './_dons.js'; // 2.4 (J4) : rembourser une dette d'un geste
import { moduleOn } from '../core/modules.js';
import { commeMj } from './_table-joueurs.js'; // 4.0 (table-joueurs-2) : « Rendre au butin »

/** Nom d'un objet du butin relié à sa règle (référence enregistrée, sinon objet magique ou équipement du même nom). */
function lootRef(ctx, it) {
  const r = it.srd?.kind && it.srd?.id ? it.srd : ruleOf(ctx, [it.nameEn, it.name], ['objet', 'equipement']);
  return r ? srdRef(ctx, r.kind, r.id, ctx.esc(it.name)) : ctx.esc(it.name);
}

const { lootKey, lootSplit } = W;
export { lootKey, lootSplit };
const stashKey = (ctx) => ctx.path('/entries?type=stash&limit=50&full=1');
const debtKey = (ctx) => ctx.path('/entries?type=debt&limit=500&full=1');
const sessKey = (ctx) => ctx.path('/entries?type=session&limit=300');
const TABS = ['loot', 'shops', 'stash', 'debts', 'magic'];
const TAB_ICON = { loot: 'coin', shops: 'bag', stash: 'wkChest', debts: 'wkScale', magic: 'spark' };
const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'];

const pct = (x) => `${Math.round(x * 1000) / 10}`;

// ------------------------------------------------------------ formulaire de butin (feuille)
function carrierOptions(ctx) {
  const chars = W.useChars(ctx).filter((c) => c.status !== 'dead');
  return [['', t('wiki.loot.noCarrier')], ['guild', W.guildName(ctx)], ...chars.map((c) => [c.id, c.name]), ...W.players(ctx).map((m) => [m.id, m.displayName || m.username])];
}
const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(v ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');

function lootFormHtml(ctx, s) {
  const sessions = s.sessions;
  const carriers = carrierOptions(ctx);
  const chars = [['', t('wiki.loot.nobody')], ...W.useChars(ctx).map((c) => [c.id, c.name])];
  const preview = lootPreview(ctx, s);
  return `<form class="form one wk-lootf" novalidate>
    <div class="field"><label for="wl-title">${th('wiki.f.title')} <span class="req" aria-hidden="true">*</span></label><input id="wl-title" name="title" type="text" value="${esc(s.title)}" maxlength="200" required autocomplete="off" data-keep="1" autofocus></div>
    <div class="field"><label for="wl-sess">${th('wiki.loot.session')}</label><select id="wl-sess" name="session">${opt([['', t('wiki.loot.noSession')], ...sessions.map((x) => [x.id, x.title])], s.sessionId)}</select></div>
    <fieldset class="field wk-coins"><legend>${th('wiki.loot.coins')}</legend><div class="wk-coinrow">${COINS.map((c) => `<label><span>${th('wiki.coin.' + c)}</span><input type="number" inputmode="numeric" min="0" step="1" name="c-${c}" value="${s.coins[c] || ''}" data-keep="1" aria-label="${th('wiki.coin.long.' + c)}"></label>`).join('')}</div></fieldset>
    <fieldset class="field wk-items"><legend>${th('wiki.loot.items')}</legend>
      ${s.items.length ? s.items.map((it, i) => `<div class="wk-itrow card inner" data-row="${i}" data-key="it-${esc(it.id)}">
        <div class="wk-itgrid">
          <label class="wk-itname"><span>${th('wiki.loot.itemName')}</span><input type="text" name="it-name" value="${esc(it.name)}" maxlength="120" data-keep="1"></label>
          <label><span>${th('wiki.loot.qty')}</span><input type="number" name="it-qty" min="0" step="1" inputmode="numeric" value="${esc(it.qty ?? 1)}" data-keep="1"></label>
          <label><span>${th('wiki.loot.value')}</span><input type="number" name="it-value" min="0" step="0.01" inputmode="decimal" value="${esc(it.value ?? '')}" data-keep="1"></label>
          <label class="wk-itcar"><span>${th('wiki.loot.carrier')}</span><select name="it-carrier">${opt(carriers, it.carrier)}</select></label>
        </div>
        <div class="row between"><span class="row">
          <label class="check"><input type="checkbox" name="it-magic"${it.magic ? ' checked' : ''}><span>${th('wiki.loot.magic')}</span></label>
          <label class="check"><input type="checkbox" name="it-keep"${it.keep ? ' checked' : ''}><span>${th('wiki.loot.keep')}</span></label>
          <label class="check"><input type="checkbox" name="it-unknown"${it.unknown ? ' checked' : ''}><span>${th('ssm.loot.unknownBox')}<br><span class="small muted">${th('ssm.loot.unknownHint')}</span></span></label></span>
          <button type="button" class="iconbtn sm" data-wk="del-item" data-i="${i}" aria-label="${th('wiki.loot.removeItem', { name: it.name || '' })}">${icon('trash')}</button></div>
        <label class="wk-itatt"${it.magic ? '' : ' hidden'}><span>${th('wiki.loot.attuned')}</span><select name="it-attuned">${opt(chars, it.attuned)}</select></label>
      </div>`).join('') : `<p class="small muted">${th('wiki.loot.noItems')}</p>`}
      <button type="button" class="btn sm" data-wk="add-item">${icon('plus')}<span>${th('wiki.loot.addItem')}</span></button>
    </fieldset>
    <fieldset class="field"><legend>${th('wiki.loot.participants')}</legend><div class="wk-checks">${W.players(ctx).map((m) => `<label class="check"><input type="checkbox" name="part" value="${esc(m.id)}"${s.participants.has(m.id) ? ' checked' : ''}><span>${esc(m.displayName || m.username)}</span></label>`).join('')}</div></fieldset>
    ${s.dime ? `<div class="field"><label for="wl-tithe">${th('wiki.loot.tithePct', { guild: W.guildName(ctx) })}</label><input id="wl-tithe" name="tithe" type="number" min="0" max="100" step="0.5" inputmode="decimal" value="${esc(s.tithePct)}" data-keep="1"></div>` : ''}
    ${s.creating ? W.visSeg(ctx, s.visibility, { options: ['group', 'private'] }) : ''}
    <div class="wk-lootprev card inner" aria-live="polite">${preview}</div>
    <div class="form-err" role="alert"></div>
  </form>`;
}

function readLootForm(f, s) {
  s.title = f.querySelector('[name="title"]').value.trim();
  s.sessionId = f.querySelector('[name="session"]').value;
  for (const c of COINS) { const v = Number(f.querySelector(`[name="c-${c}"]`).value); s.coins[c] = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; }
  s.items = Array.from(f.querySelectorAll('[data-row]')).map((row, i) => {
    const g = (n) => row.querySelector(`[name="${n}"]`);
    const qty = Number(g('it-qty').value);
    const value = Number(String(g('it-value').value).replace(',', '.'));
    return { ...s.items[i], name: g('it-name').value.trim(), qty: Number.isFinite(qty) && qty >= 0 ? Math.floor(qty) : 1, value: Number.isFinite(value) && value >= 0 ? value : 0, carrier: g('it-carrier').value || null, magic: g('it-magic').checked, keep: g('it-keep').checked, unknown: !!g('it-unknown')?.checked, attuned: g('it-magic').checked ? (g('it-attuned').value || null) : null };
  });
  s.participants = new Set(Array.from(f.querySelectorAll('[name="part"]:checked')).map((x) => x.value));
  const tf = f.querySelector('[name="tithe"]'); // absent quand la dîme est éteinte (2.6, A14)
  const tp = tf ? Number(String(tf.value).replace(',', '.')) : 0;
  s.tithePct = tf ? (Number.isFinite(tp) ? Math.max(0, Math.min(100, tp)) : 10) : 0;
  const vis = f.querySelector('[name="visibility"]:checked');
  if (vis) s.visibility = vis.value;
}
function lootData(s) {
  const coins = {};
  for (const c of COINS) if (s.coins[c]) coins[c] = s.coins[c];
  const items = s.items.filter((it) => it.name).map((it) => {
    const o = { id: it.id || uid('i'), name: it.name, qty: it.qty ?? 1, value: it.value || 0, carrier: it.carrier || null };
    if (it.magic) { o.magic = true; if (it.attuned) o.attuned = it.attuned; }
    if (it.keep) o.keep = true;
    // 3.2 (VP27, JO11) : objet non identifié : son nom est l'apparence écrite par le MJ ; ni règle liée, ni fiche, ni
    // rareté ne sont gardées (elles trahiraient l'objet à qui lit le butin)
    if (it.unknown) { o.unknown = true; } else {
      if (it.entryId) o.entryId = it.entryId; // objet maison de la campagne (fiche « objet » du wiki, chantier H)
      if (it.srd?.kind && it.srd?.id && it.name === it.srdName) o.srd = { kind: it.srd.kind, id: it.srd.id }; // règle liée (trésor selon le FP), gardée tant que le nom ne change pas
      if (it.rarity) o.rarity = String(it.rarity).slice(0, 20); // 3.2 (VP27) : rareté (trésor selon le FP), lueur du butin qui s'ouvre
    }
    // QA joueur J-36 : les prises des joueurs (« Prendre ») restent notées quand le MJ modifie le butin
    if (Array.isArray(it.taken) && it.taken.length) o.taken = it.taken;
    if (it.prevCarrier !== undefined) o.prevCarrier = it.prevCarrier;
    return o;
  });
  // dîme éteinte : le taux déjà noté sur ce butin est gardé tel quel (il revient avec la dîme), rien pour un nouveau
  if (!s.dime) return { coins, items, participants: [...s.participants], ...(s.titheRaw != null ? { tithe: s.titheRaw } : {}) };
  return { coins, items, participants: [...s.participants], tithe: Math.round(s.tithePct * 10) / 1000 };
}
function lootPreview(ctx, s) {
  const d = lootData(s);
  const sp = split(s.followers ? { ...d, followers: s.followers } : d, d.participants, { tithe: s.dime ? d.tithe : 0 });
  const kept = d.items.filter((x) => x.keep).length;
  return `<p><b>${th('wiki.loot.total')}</b> ${esc(W.coins(ctx, sp.totalCp))}</p>
    ${s.dime ? `<p>${th('wiki.loot.tithe', { guild: W.guildName(ctx), pct: pct(d.tithe) })} <b>${esc(W.coins(ctx, sp.titheCp))}</b></p>` : ''}
    <p>${d.participants.length ? th('wiki.loot.each', { n: d.participants.length, amount: W.coins(ctx, sp.shareCp) }) : th('wiki.loot.noParticipants')}</p>
    ${kept ? `<p class="small muted">${th('wiki.loot.keptHint', { n: kept })}</p>` : ''}`;
}

/** Feuille de saisie d'un butin (création ou modification). Renvoie { title, sessionId, data, visibility } ou null. */
function lootSheet(ctx, loot) {
  const sessions = (ctx.store.get(sessKey(ctx))?.items || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const live = sessions.find((x) => x.data?.status === 'live');
  const d = loot?.data || {};
  const s = {
    creating: !loot,
    sessions,
    title: loot?.title || (live ? t('wiki.loot.defaultTitle', { session: live.title }) : ''),
    sessionId: loot ? (loot.sessionId || d.sessionId || '') : (live?.id || ''),
    coins: { ...Object.fromEntries(COINS.map((c) => [c, 0])), ...(d.coins || {}) },
    items: (d.items || []).map((x) => ({ ...x, id: x.id || uid('i'), ...(x.srd ? { srdName: x.name } : {}) })),
    participants: new Set(loot ? (d.participants || []) : (live?.data?.present || []).filter((id) => W.players(ctx).some((m) => m.id === id)).concat(ctx.me?.id ? [ctx.me.id] : [])),
    tithePct: Math.round(W.titheRate(ctx, loot ? d : null) * 1000) / 10,
    dime: moduleOn('dime'), // dîme de la guilde gardée par le MJ (2.6, A14)
    titheRaw: loot && d.tithe != null && Number.isFinite(Number(d.tithe)) ? Number(d.tithe) : null,
    followers: loot && Array.isArray(d.followers) ? d.followers : null, // parts des suivants (2.9, M12), gardées par le serveur
    visibility: 'group',
  };
  return new Promise((res) => {
    const sh = ctx.sheet({
      title: `${icon('coin')} ${th(loot ? 'wiki.loot.edit' : 'wiki.loot.new')}`, wide: true, cls: 'wk-lootsheet',
      body: lootFormHtml(ctx, s),
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th(loot ? 'ui.save' : 'wiki.loot.add')}</span></button>`,
      onClose: (v) => res(v || null),
    });
    const form = () => sh.el.querySelector('form');
    const refresh = () => { readLootForm(form(), s); const p = sh.el.querySelector('.wk-lootprev'); if (p) p.innerHTML = lootPreview(ctx, s); };
    sh.el.addEventListener('input', refresh);
    sh.el.addEventListener('change', (ev) => {
      refresh();
      if (ev.target.name === 'it-magic') { const row = ev.target.closest('[data-row]'); const a = row?.querySelector('.wk-itatt'); if (a) a.hidden = !ev.target.checked; }
    });
    sh.el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-wk]');
      if (!b) return;
      readLootForm(form(), s);
      if (b.dataset.wk === 'add-item') {
        s.items.push({ id: uid('i'), name: '', qty: 1, value: 0, carrier: 'guild' });
        sh.setBody(lootFormHtml(ctx, s));
        const rows = sh.el.querySelectorAll('[data-row]');
        rows[rows.length - 1]?.querySelector('[name="it-name"]')?.focus();
      } else if (b.dataset.wk === 'del-item') {
        s.items.splice(Number(b.dataset.i), 1);
        sh.setBody(lootFormHtml(ctx, s));
        sh.el.querySelector('[data-wk="add-item"]')?.focus();
      }
    });
    const submit = () => {
      readLootForm(form(), s);
      const err = sh.el.querySelector('.form-err');
      if (!s.title) { err.textContent = t('ui.required', { label: t('wiki.f.title') }); sh.el.querySelector('[name="title"]').focus(); return; }
      const data = lootData(s);
      if (!totalCp(data) && !data.items.length) { err.textContent = t('wiki.loot.emptyErr'); return; }
      sh.close({ title: s.title, sessionId: s.sessionId || null, data, visibility: s.visibility });
    };
    sh.el.querySelector('[data-ok]').onclick = submit;
    sh.el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox') { ev.preventDefault(); submit(); } });
  });
}

// ------------------------------------------------------------ rendus
/** J-36 : « Pris par Tobin (2) » ; '' si rien n'est pris. */
const takenText = (ctx, it) => { const w = lootTakers(it); return w ? ctx.t('q1.loot.takenBy', { who: w }) : ''; };
function lootCard(ctx, l, hl) {
  const d = l.data || {};
  const sp = lootSplit(ctx, l);
  const me = ctx.me?.id;
  const can = l.canWrite && W.canCreate(ctx);
  const items = d.items || [];
  const coinsTxt = Object.values(d.coins || {}).some((v) => Number(v)) ? W.coins(ctx, totalCp({ coins: d.coins })) : '';
  // « Prendre » (action de G1 : l'objet arrive dans le sac du personnage, avec entryId) ; jamais pour un invité, ni pour
  // qui n'a pas de personnage actif (le MJ, QA MJ-27)
  const canTake = ctx.role && ctx.role !== 'guest' && hasOwnCharacter(ctx);
  // QA joueur J-36 : ce qui est déjà pris (et par qui) se voit ; une ligne entièrement prise ne se reprend plus
  const take = (it, i) => {
    const left = lootLeft(it);
    // « porté par Tobin » dit déjà tout quand Tobin a tout pris
    const who = left === 0 && (it.taken || []).every((x) => x.characterId === it.carrier) ? '' : takenText(ctx, it);
    const btn = canTake ? (left > 0 ? `<button type="button" class="btn sm ghost" data-a="item-take" data-loot="${esc(l.id)}" data-i="${i}" aria-label="${th('marches.item.takeOf', { name: it.name })}">${icon('bag')}<span>${th('marches.item.take')}</span></button>` : `<span class="pill ok q1-taken">${icon('check')}${th('q1.loot.takenShort')}</span>`) : '';
    // 4.0 (table-joueurs-2) : rendre une prise (la sienne ; celle d'un autre pour le MJ, ou tout joueur en mode joueurs)
    const rendre = (it.taken || []).filter((x) => x && x.id && (x.by === me || commeMj(ctx, 'butin'))).map((x) => `<button type="button" class="btn sm ghost" data-a="tj2-untake" data-loot="${esc(l.id)}" data-i="${i}" data-take="${esc(x.id)}" aria-label="${th('tj2.loot.giveBackOf', { name: it.name, who: x.name || '?' })}">${icon('undo')}<span>${th('tj2.loot.giveBack')}</span></button>`).join('');
    return `${who ? `<br><span class="small q1-takenby">${esc(who)}</span>` : ''}${rendre ? `<br><span class="row">${rendre}</span>` : ''}</span>${btn}`;
  };
  const itemRows = items.map((it, i) => `<li><span class="grow"><b>${it.qty > 1 ? `${esc(it.qty)} × ` : ''}${it.unknown ? esc(it.name) : lootRef(ctx, it)}</b>${it.unknown ? ` <span class="pill line">${icon('question')}${th('ssm.loot.unknown')}</span>` : ''}${it.magic ? ` <span class="pill brand">${icon('spark')}${th('wiki.loot.magicShort')}</span>` : ''}${it.keep ? ` <span class="pill line">${th('wiki.loot.kept')}</span>` : ''}
      <br><span class="small muted">${it.value ? th('wiki.loot.valueEach', { v: W.coins(ctx, Math.round(Number(it.value) * 100)) }) : ''}${it.carrier ? `${it.value ? ' · ' : ''}${th('wiki.loot.carriedBy', { name: W.whoName(ctx, it.carrier) })}` : ''}${it.attuned ? ` · ${th('wiki.loot.attunedTo', { name: W.whoName(ctx, it.attuned) })}` : ''}</span>${take(it, i)}</li>`).join('');
  const mine = (d.participants || []).includes(me);
  const shares = (d.participants || []).map((u) => `<span class="pill${u === me ? ' brand' : ''}">${esc(W.memberName(ctx, u))} · ${esc(W.coins(ctx, sp.shareCp))}</span>`).join('');
  // suivants (2.9, M12) : leur part, notée à la fin de la sortie, sort du partage avant celles des personnages
  const flShares = (sp.followers || []).map((x) => `<span class="pill line">${icon('users')}${esc(x.name || '?')} · ${esc(W.coins(ctx, x.cp))}</span>`).join('');
  return `<article class="card wk-loot${hl ? ' hl' : ''}" id="loot-${esc(l.id)}" data-key="l-${esc(l.id)}" aria-labelledby="lh-${esc(l.id)}">
    <header class="row between"><h2 id="lh-${esc(l.id)}" class="wk-h2"><a href="${esc(W.entryHref(ctx, l.id))}">${esc(l.title)}</a></h2>
      <span class="row nowrap">${d.settled ? `<span class="pill ok">${icon('check')}${th('wiki.loot.settled')}</span>` : `<span class="pill warn">${th('wiki.loot.unsettled')}</span>`}${l.visibility !== 'group' ? W.visChip(ctx, l) : ''}</span></header>
    <p class="small muted">${th('wiki.by', { name: l.ownerName || '?' })} · ${esc(fmtRel(l.createdAt))}${d.sessionId || l.sessionId ? ` · <a href="${esc(W.entryHref(ctx, l.sessionId || d.sessionId))}">${th('wiki.loot.sessionLink')}</a>` : ''}</p>
    ${coinsTxt ? `<p>${icon('coin')} <b>${esc(coinsTxt)}</b></p>` : ''}
    ${coinsTxt || items.length ? `<p class="ssm-ouvrir"><button type="button" class="btn sm" data-a="ss-loot-open" data-id="${esc(l.id)}" aria-label="${th('ssm.loot.openOf', { title: l.title })}">${icon('wkChest')}<span>${th('ssm.loot.open')}</span></button></p>` : ''}
    ${items.length ? `<ul class="list wk-itlist">${itemRows}</ul>` : ''}
    <div class="wk-split card inner">
      <div class="wk-splitrow"><span>${th('wiki.loot.total')}</span><b class="num">${esc(W.coins(ctx, sp.totalCp))}</b></div>
      ${moduleOn('dime') ? `<div class="wk-splitrow"><span>${th('wiki.loot.tithe', { guild: W.guildName(ctx), pct: pct(W.titheRate(ctx, d)) })}</span><b class="num wk-tithe">${esc(W.coins(ctx, sp.titheCp))}</b></div>` : ''}
      <div class="wk-splitrow"><span>${(d.participants || []).length ? th('wiki.loot.eachN', { n: (d.participants || []).length }) : th('wiki.loot.noParticipants')}</span><b class="num wk-share">${esc(W.coins(ctx, sp.shareCp))}</b></div>
      ${shares ? `<div class="chips wk-shares">${shares}</div>` : ''}
      ${flShares ? `<div class="wk-splitrow small"><span>${th('fl.loot.shares')}</span></div><div class="chips wk-shares fl-lootshares">${flShares}</div>` : ''}
      ${mine && !d.settled ? `<p class="wk-myshare">${icon('user')} ${th('wiki.loot.myShare', { amount: W.coins(ctx, sp.shareCp) })}</p>` : ''}
    </div>
    ${can ? `<div class="row end">${d.settled ? `<button type="button" class="btn ghost sm" data-a="wk-loot-unsettle" data-id="${esc(l.id)}">${icon('undo')}<span>${th('wiki.loot.reopen')}</span></button>` : `<button type="button" class="btn okb" data-a="wk-loot-settle" data-id="${esc(l.id)}">${icon('check')}<span>${th('wiki.loot.settle')}</span></button>`}
      <button type="button" class="btn ghost sm" data-a="wk-loot-edit" data-id="${esc(l.id)}">${icon('edit')}<span>${th('wiki.edit')}</span></button></div>` : ''}
  </article>`;
}

function lootTab(ctx) {
  const q = ctx.use(lootKey(ctx));
  if (q.loading) return W.skelCards(2);
  if (q.error) return W.errHtml(ctx, q.error, lootKey(ctx));
  const list = (q.data?.items || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const can = W.canCreate(ctx);
  const add = can ? `<button type="button" class="btn primary" data-a="wk-loot-new">${icon('plus')}<span>${th('wiki.loot.new')}</span></button>` : '';
  if (!list.length) return W.emptyHtml(ctx, t('wiki.loot.empty'), add, t('wiki.loot.empty.ex'));
  const me = ctx.me?.id;
  const open = list.filter((l) => !l.data?.settled && (l.data?.participants || []).includes(me));
  const owed = open.reduce((s, l) => s + lootSplit(ctx, l).shareCp, 0);
  const hl = ctx.route.params.get('loot');
  const summary = open.length ? `<div class="banner" data-key="owed">${icon('coin')}<span>${th('wiki.loot.owedSummary', { n: open.length, amount: W.coins(ctx, owed) })}</span></div>` : '';
  return `${can ? `<div class="row end" data-key="add">${add}</div>` : ''}${summary}<div class="wk-loots">${list.map((l) => lootCard(ctx, l, hl === l.id)).join('')}</div>`;
}

function stashTab(ctx) {
  const q = ctx.use(stashKey(ctx));
  if (q.loading) return W.skelCards(1);
  if (q.error) return W.errHtml(ctx, q.error, stashKey(ctx));
  const list = (q.data?.items || []).filter((x) => x.visibility === 'group' || x.mine);
  const can = W.canCreate(ctx);
  const create = can ? `<button type="button" class="btn primary" data-a="wk-stash-new">${icon('plus')}<span>${th('wiki.stash.new')}</span></button>` : '';
  if (!list.length) return W.emptyHtml(ctx, t('wiki.stash.empty', { guild: W.guildName(ctx) }), create, t('wiki.stash.empty.ex'));
  const holders = [['', t('wiki.stash.noHolder')], ['guild', W.guildName(ctx)], ...W.useChars(ctx).map((c) => [c.id, c.name]), ...W.players(ctx).map((m) => [m.id, m.displayName || m.username])];
  return list.map((st) => {
    const items = st.data?.items || [];
    const w = st.canWrite && can;
    return `<section class="card wk-stash" aria-labelledby="sth-${esc(st.id)}" data-key="st-${esc(st.id)}"><div class="card-h"><h2 id="sth-${esc(st.id)}">${icon('wkChest')}<a href="${esc(W.entryHref(ctx, st.id))}">${esc(st.title)}</a></h2>${st.visibility !== 'group' ? W.visChip(ctx, st) : `<span class="pill line">${th('wiki.stash.count', { n: items.reduce((s, x) => s + (Number(x.qty) || 0), 0) })}</span>`}</div>
      ${items.length ? `<ul class="list wk-stashlist">${items.map((it) => `<li data-key="si-${esc(it.id)}"><span class="grow"><b>${esc(it.name)}</b>${it.note ? `<br><span class="small muted">${esc(it.note)}</span>` : ''}${it.holder ? `<br><span class="small">${th('wiki.stash.heldBy', { name: W.whoName(ctx, it.holder) })}</span>` : ''}</span>
        ${w ? `<span class="wk-qty" role="group" aria-label="${th('wiki.stash.qtyOf', { name: it.name })}"><button type="button" class="iconbtn sm bordered" data-a="wk-stash-qty" data-id="${esc(st.id)}" data-item="${esc(it.id)}" data-d="-1" aria-label="${th('wiki.stash.less', { name: it.name })}">${icon('minus')}</button><b class="num">${esc(it.qty ?? 1)}</b><button type="button" class="iconbtn sm bordered" data-a="wk-stash-qty" data-id="${esc(st.id)}" data-item="${esc(it.id)}" data-d="1" aria-label="${th('wiki.stash.more', { name: it.name })}">${icon('plus')}</button></span>
          <button type="button" class="iconbtn sm" data-a="wk-stash-del" data-id="${esc(st.id)}" data-item="${esc(it.id)}" aria-label="${th('wiki.stash.remove', { name: it.name })}">${icon('trash')}</button>` : `<b class="num">× ${esc(it.qty ?? 1)}</b>`}</li>`).join('')}</ul>` : `<p class="small muted">${th('wiki.stash.none')}</p>`}
      ${w ? `<form class="wk-stashadd" data-form="wk-stash-add" data-id="${esc(st.id)}" data-key="sa-${esc(st.id)}">
        <label class="wk-sa-name"><span class="sr">${th('wiki.loot.itemName')}</span><input name="name" type="text" maxlength="120" placeholder="${th('wiki.stash.placeholder')}" required data-keep="1"></label>
        <label class="wk-sa-qty"><span class="sr">${th('wiki.loot.qty')}</span><input name="qty" type="number" min="1" step="1" value="1" inputmode="numeric" data-keep="1"></label>
        <label class="wk-sa-holder"><span class="sr">${th('wiki.stash.holder')}</span><select name="holder">${opt(holders, 'guild')}</select></label>
        <button type="submit" class="btn sm primary">${icon('plus')}<span>${th('wiki.stash.add')}</span></button></form>` : ''}
    </section>`;
  }).join('') + (can ? `<div class="row end" data-key="stash-new">${create.replace('btn primary', 'btn ghost')}</div>` : '');
}

function debtsTab(ctx) {
  const q = ctx.use(debtKey(ctx));
  if (q.loading) return W.skelCards(1);
  if (q.error) return W.errHtml(ctx, q.error, debtKey(ctx));
  const list = (q.data?.items || []).filter((x) => x.visibility === 'group' || x.mine);
  const can = W.canCreate(ctx);
  const me = ctx.me?.id;
  const people = W.players(ctx);
  const bal = balances(list.map((d) => ({ from: d.data?.from, to: d.data?.to, cp: d.data?.cp, settled: d.data?.settled })));
  const balHtml = bal.length ? `<ul class="list wk-bal">${bal.map((b) => `<li class="${b.from === me || b.to === me ? 'wk-me' : ''}"><span class="grow">${icon('wkScale')} ${th('wiki.debt.owes', { from: W.memberName(ctx, b.from), to: W.memberName(ctx, b.to), amount: W.coins(ctx, b.cp) })}</span></li>`).join('')}</ul>`
    : `<p class="wk-allclear">${icon('check')} ${th('wiki.debt.allClear')}</p>`;
  const form = can ? `<form class="wk-debtf card inner" data-form="wk-debt-add" data-key="debt-form" aria-labelledby="wk-dn-h"><h3 id="wk-dn-h" class="wk-h3">${th('wiki.debt.new')}</h3>
      <div class="wk-debtgrid">
        <label><span>${th('wiki.debt.from')}</span><select name="from">${opt(people.map((m) => [m.id, m.displayName || m.username]), me)}</select></label>
        <label><span>${th('wiki.debt.to')}</span><select name="to">${opt([['', '—'], ...people.filter((m) => m.id !== me).map((m) => [m.id, m.displayName || m.username]), [me, W.memberName(ctx, me)]], '')}</select></label>
        <label><span>${th('wiki.debt.amount')}</span><input name="amount" type="number" min="0" step="0.01" inputmode="decimal" required data-keep="1"></label>
        <label><span>${th('wiki.debt.unit')}</span><select name="unit">${['gp', 'sp', 'cp', 'pp'].map((u) => `<option value="${u}">${th('wiki.coin.' + u)}</option>`).join('')}</select></label>
        <label class="wk-debtreason"><span>${th('wiki.debt.reason')}</span><input name="reason" type="text" maxlength="200" placeholder="${th('wiki.debt.reasonPh')}" data-keep="1"></label>
      </div><div class="form-err" role="alert"></div>
      <div class="row end"><button type="submit" class="btn primary">${icon('plus')}<span>${th('wiki.debt.add')}</span></button></div></form>` : '';
  const sorted = list.slice().sort((a, b) => (a.data?.settled ? 1 : 0) - (b.data?.settled ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const items = sorted.length ? `<ul class="list wk-debts">${sorted.map((d) => {
    const x = d.data || {};
    return `<li data-key="d-${esc(d.id)}" class="${x.settled ? 'wk-settled' : ''}"><span class="grow"><b>${esc(W.memberName(ctx, x.from))} → ${esc(W.memberName(ctx, x.to))}</b> · <span class="num">${esc(W.coins(ctx, Number(x.cp) || 0))}</span>${x.reason ? `<br><span class="small muted">${esc(x.reason)}</span>` : ''}
      <br><span class="small muted">${th('wiki.by', { name: d.ownerName || '?' })} · ${esc(fmtRel(d.createdAt))}${x.settled && x.settledAt ? ` · ${th('wiki.debt.settledWhen', { when: fmtRel(x.settledAt) })}` : ''}</span></span>
      ${!x.settled && x.from === me && ctx.role === 'player' ? `<button type="button" class="btn sm" data-a="wk-debt-pay" data-id="${esc(d.id)}">${icon('coin')}<span>${th('gift.repay')}</span></button>` : ''}
      ${x.settled ? `<span class="pill ok">${icon('check')}${th('wiki.debt.repaid')}</span>` : d.canWrite && can ? `<button type="button" class="btn sm okb" data-a="wk-debt-settle" data-id="${esc(d.id)}">${icon('check')}<span>${th('wiki.debt.markRepaid')}</span></button>` : `<span class="pill warn">${th('wiki.debt.open')}</span>`}</li>`;
  }).join('')}</ul>` : `<p class="small muted">${th('wiki.debt.none')}</p>`;
  return `<section class="card" aria-labelledby="wk-bal-h" data-key="bal"><div class="card-h"><h2 id="wk-bal-h">${icon('wkScale')}${th('wiki.debt.balances')}</h2></div><p class="hint">${th('wiki.debt.balHint')}</p>${balHtml}</section>
    ${form}<section class="card" aria-labelledby="wk-dl-h" data-key="dlist"><div class="card-h"><h2 id="wk-dl-h">${th('wiki.debt.list')}</h2></div>${items}</section>`;
}

function magicTab(ctx) {
  const q = ctx.use(lootKey(ctx));
  if (q.loading) return W.skelCards(1);
  if (q.error) return W.errHtml(ctx, q.error, lootKey(ctx));
  const list = magicItems(q.data?.items || []);
  if (!list.length) return W.emptyHtml(ctx, t('wiki.magic.empty'));
  return `<section class="card" aria-labelledby="wk-mg-h" data-key="magic"><div class="card-h"><h2 id="wk-mg-h">${icon('spark')}${th('wiki.magic.title')}</h2></div>
    <ul class="list wk-magic">${list.map((m, i) => `<li data-key="m-${i}"><span class="grow"><b>${m.qty > 1 ? `${esc(m.qty)} × ` : ''}${lootRef(ctx, m)}</b><br><span class="small">${m.carrier ? th('wiki.loot.carriedBy', { name: W.whoName(ctx, m.carrier) }) : th('wiki.magic.noCarrier')}${m.attuned ? ` · ${th('wiki.loot.attunedTo', { name: W.whoName(ctx, m.attuned) })}` : ''}</span></span>
      <a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'butin', { loot: m.lootId }))}">${esc(m.lootTitle)}</a></li>`).join('')}</ul></section>`;
}

// ------------------------------------------------------------ vue
// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'butin', title: 'nav.butin', icon: 'coin', nav: true, order: 26 };
export default {
  ...lazy,
  render(ctx) {
    ctx.use(sessKey(ctx)); // pour proposer la session dans le formulaire
    const hlLoot = ctx.route.params.get('loot');
    if (hlLoot && ctx.ui._hl !== hlLoot) { ctx.ui._hl = hlLoot; ctx.ui.tab = 'loot'; setTimeout(() => document.getElementById('loot-' + hlLoot)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 400); }
    const hlShop = ctx.route.params.get('shop');
    if (hlShop && ctx.ui._hlShop !== hlShop) { ctx.ui._hlShop = hlShop; ctx.ui.tab = 'shops'; setTimeout(() => document.getElementById('shop-' + hlShop)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 400); }
    // onglet « Marchand » : seulement si le MJ garde le module (2.6, A14)
    const tabs = TABS.filter((x) => x !== 'shops' || moduleOn('marchand'));
    const tab = tabs.includes(ctx.ui.tab) ? ctx.ui.tab : 'loot';
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.butin')}</h1><p>${moduleOn('dime') ? th('wiki.loot.intro', { guild: W.guildName(ctx), pct: pct(W.titheRate(ctx)) }) : th('mod.loot.intro')}</p></div></header>`;
    const seg = `<div class="seg full wk-tabs" role="radiogroup" aria-label="${th('wiki.loot.tabs')}" data-key="tabs">${tabs.map((x) => `<label><input type="radio" name="wktab" value="${x}" data-a="wk-tab"${x === tab ? ' checked' : ''}><span>${icon(TAB_ICON[x])}${th('wiki.loot.tab.' + x)}</span></label>`).join('')}</div>`;
    const body = tab === 'stash' ? stashTab(ctx) : tab === 'debts' ? debtsTab(ctx) : tab === 'magic' ? magicTab(ctx) : tab === 'shops' ? shopsTab(ctx) : lootTab(ctx);
    return `${head}${W.subnav(ctx, 'butin')}${seg}<div class="wk-tabbody stack" data-key="tab-${tab}">${body}</div>`;
  },
  actions: {
    // 3.2 (VP27) : le butin s'ouvre (grand moment, éclat ou version fixe ; views/_souvenirs-moments.js, chargé au geste)
    'ss-loot-open': async (el, ctx) => {
      const l = (ctx.store.get(lootKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!l) return;
      try { (await import('./_souvenirs-moments.js')).jouerButin(l); } catch (e) { ctx.toast(e.message, { type: 'error' }); }
    },
    ...W.SHARED_ACTIONS,
    ...shopActions,
    'wk-tab': (el, ctx) => ctx.set({ tab: el.value }),
    'wk-loot-new': async (el, ctx) => {
      const v = await lootSheet(ctx, null);
      if (!v) return;
      if (v.visibility === 'group' && !(await W.confirmGroup(ctx))) return;
      const res = await W.createEntry(ctx, { type: 'loot', title: v.title, body: '', data: { ...v.data, settled: false, ...(v.sessionId ? { sessionId: v.sessionId } : {}) }, sessionId: v.sessionId || null, visibility: v.visibility === 'private' ? 'private' : 'group', collab: v.visibility !== 'private' });
      if (!res.queued) ctx.toast(t('wiki.loot.added', { title: v.title }), { type: 'ok' });
      ctx.play('ok');
    },
    'wk-loot-edit': async (el, ctx) => {
      const l = (ctx.store.get(lootKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!l) return;
      const v = await lootSheet(ctx, l);
      if (!v) return;
      const res = await W.saveEntry(ctx, l, { title: v.title, sessionId: v.sessionId || null, data: { ...(l.data || {}), ...v.data, ...(v.sessionId ? { sessionId: v.sessionId } : {}) } }, { allowMerge: false });
      if (res && res.id) ctx.toast(t('wiki.saved'), { type: 'ok' });
    },
    'wk-loot-settle': async (el, ctx) => {
      const l = (ctx.store.get(lootKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!l) return;
      const sp = lootSplit(ctx, l);
      const settle = (d) => ({ ...d, settled: true, split: { totalCp: sp.totalCp, titheCp: sp.titheCp, shareCp: sp.shareCp, shares: sp.shares, ...(sp.followers ? { followers: sp.followers } : {}), at: new Date().toISOString(), by: ctx.me?.id } });
      const res = await W.mutateData(ctx, l, settle);
      ctx.toast(t('wiki.loot.settledToast', { title: l.title }), { type: 'ok' });
      ctx.play('ok');
      // 3.0 (UX6) : rétablissable (même partage)
      ctx.pushUndo(t('wiki.loot.undoSettle'), () => W.mutateData(ctx, res, (d) => ({ ...d, settled: false })), { redo: () => W.mutateData(ctx, res, settle) });
    },
    'tj2-untake': async (el, ctx) => {
      const l = (ctx.store.get(lootKey(ctx))?.items || []).find((x) => x.id === el.dataset.loot);
      const it = l?.data?.items?.[Number(el.dataset.i)];
      const tk = (it?.taken || []).find((x) => x.id === el.dataset.take);
      if (!tk || !(await ctx.confirm(t('tj2.loot.giveBackQ', { name: it.name, who: tk.name || '?' }), { ok: t('tj2.loot.giveBack') }))) return;
      await ctx.api.post(ctx.path(`/loot/${encodeURIComponent(l.id)}/untake`), { i: Number(el.dataset.i), takeId: tk.id }, { queue: false });
      ctx.store.invalidate(ctx.path('/entries'));
      ctx.toast(t('tj2.loot.givenBack', { name: it.name }), { type: 'ok' });
    },
    'wk-loot-unsettle': async (el, ctx) => {
      const l = (ctx.store.get(lootKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!l) return;
      const res = await W.mutateData(ctx, l, (d) => ({ ...d, settled: false }));
      // 3.0 (UX6) : rouvrir un partage s'annule (le partage d'avant revient) et se rétablit
      const split = l.data?.split;
      ctx.pushUndo(t('wiki.loot.undoSettle'), () => W.mutateData(ctx, res, (d) => ({ ...d, settled: true, ...(split ? { split } : {}) })), { redo: () => W.mutateData(ctx, res, (d) => ({ ...d, settled: false })) });
    },
    'wk-stash-new': async (el, ctx) => {
      const v = await ctx.form({ title: t('wiki.stash.new'), ok: t('wiki.new.create'), fields: [{ id: 'title', label: t('wiki.f.title'), value: t('wiki.stash.defaultTitle', { guild: W.guildName(ctx) }), required: true, autofocus: true, maxlength: 120 }] });
      if (!v) return;
      if (!(await W.confirmGroup(ctx))) return;
      await W.createEntry(ctx, { type: 'stash', title: v.title, data: { items: [] }, visibility: 'group', collab: true });
    },
    'wk-stash-qty': async (el, ctx) => {
      const st = (ctx.store.get(stashKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!st) return;
      const id = el.dataset.item, dlt = Number(el.dataset.d);
      const step = (n) => (d) => ({ ...d, items: (d.items || []).map((it) => (it.id === id ? { ...it, qty: Math.max(0, (Number(it.qty) || 0) + n) } : it)) });
      const res = await W.mutateData(ctx, st, step(dlt));
      // 3.0 (UX6) : la quantité du sac commun revient d'un Ctrl+Z
      const name = (st.data?.items || []).find((x) => x.id === id)?.name || '';
      ctx.pushUndo(t('wiki.stash.undoQty', { name }), () => W.mutateData(ctx, res, step(-dlt)), { redo: () => W.mutateData(ctx, res, step(dlt)) });
    },
    'wk-stash-del': async (el, ctx) => {
      const st = (ctx.store.get(stashKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!st) return;
      const id = el.dataset.item;
      const item = (st.data?.items || []).find((x) => x.id === id);
      const res = await W.mutateData(ctx, st, (d) => ({ ...d, items: (d.items || []).filter((it) => it.id !== id) }));
      // 3.0 (UX6) : pile commune, rétablissable
      ctx.pushUndo(t('wiki.stash.undoDel', { name: item?.name || '' }), () => W.mutateData(ctx, res, (d) => ({ ...d, items: [...(d.items || []), item] })),
        { redo: () => W.mutateData(ctx, res, (d) => ({ ...d, items: (d.items || []).filter((it) => it.id !== id) })) });
      ctx.toast(t('wiki.stash.removed', { name: item?.name || '' }));
    },
    'wk-debt-pay': async (el, ctx) => {
      const dbt = (ctx.store.get(debtKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!dbt) return;
      const res = await giveMoneyFlow(ctx, null, { debt: dbt });
      if (res) ctx.store.invalidate(debtKey(ctx), { exact: true });
    },
    'wk-debt-settle': async (el, ctx) => {
      const dbt = (ctx.store.get(debtKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!dbt) return;
      const settle = (d) => ({ ...d, settled: true, settledAt: new Date().toISOString() });
      const res = await W.mutateData(ctx, dbt, settle);
      ctx.toast(t('wiki.debt.settledToast', { from: W.memberName(ctx, dbt.data?.from), to: W.memberName(ctx, dbt.data?.to) }), { type: 'ok' });
      ctx.play('ok');
      ctx.pushUndo(t('wiki.debt.undoSettle'), () => W.mutateData(ctx, res, (d) => ({ ...d, settled: false, settledAt: null })), { redo: () => W.mutateData(ctx, res, settle) });
    },
  },
  forms: {
    'wk-stash-add': async (form, ctx, values) => {
      const st = (ctx.store.get(stashKey(ctx))?.items || []).find((x) => x.id === form.dataset.id);
      const name = String(values.name || '').trim();
      if (!st || !name) { form.querySelector('[name="name"]')?.focus(); return; }
      const qty = Math.max(1, Math.floor(Number(values.qty) || 1));
      const item = { id: uid('i'), name, qty, holder: values.holder || null };
      form.reset();
      form.querySelector('[name="name"]')?.focus();
      await W.mutateData(ctx, st, (d) => ({ ...d, items: [...(d.items || []), item] }));
      ctx.toast(t('wiki.stash.added', { name }), { type: 'ok' });
    },
    'wk-debt-add': async (form, ctx, values) => {
      const err = form.querySelector('.form-err');
      const from = values.from, to = values.to;
      const cp = toCp(values.amount, values.unit || 'gp');
      if (!from || !to) { err.textContent = t('wiki.debt.errPeople'); return; }
      if (from === to) { err.textContent = t('wiki.debt.errSame'); return; }
      if (!cp) { err.textContent = t('wiki.debt.errAmount'); form.querySelector('[name="amount"]')?.focus(); return; }
      if (!(await W.confirmGroup(ctx))) return;
      const reason = String(values.reason || '').trim().slice(0, 200);
      const title = `${W.memberName(ctx, from)} → ${W.memberName(ctx, to)}${reason ? ` : ${reason}` : ''}`.slice(0, 280);
      form.reset();
      const res = await W.createEntry(ctx, { type: 'debt', title, data: { from, to, cp, reason, settled: false }, visibility: 'group', collab: true });
      if (!res.queued) ctx.toast(t('wiki.debt.added', { from: W.memberName(ctx, from), to: W.memberName(ctx, to), amount: W.coins(ctx, cp) }), { type: 'ok' });
    },
  },
};

