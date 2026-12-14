/* Base commune (« Campaign wiki ») : index par type (PNJ, lieux, factions, objets notables, créatures rencontrées
   — jamais de statistiques —, indices), recherche, filtres (type, étiquette, auteur, récents) et tri ;
   page d'une fiche (#/c/<cid>/wiki/<id>, aussi servie par #/c/<cid>/e/<id>) : portrait, corps Markdown avec liens
   [[entry:ID]], auteur et « publié par », liens et liens retour (« cité dans… »), témoignages signés, encart
   « Ce que je sais en privé », commentaires, votes (rumeurs, théories, citations), historique (différences,
   restauration), édition collaborative avec gestion du conflit 409, corbeille et modération du MJ. */
import { sendButton, LIB_SOURCE_TYPES } from './_bibliotheque.js'; // 3.2 (MJ6) : « Envoyer à ma bibliothèque » (MJ)
import { fieldHtml, copy } from '../core/dom.js';
import { has } from '../core/i18n.js';
import { app } from '../core/app.js';
import { setLeaveGuard, go } from '../core/router.js';
import { parseTags, mentionedIds, insertAt, titleFrom, diffLines, diffStats, hasConflictMarkers, markHtml, dayKey, npcAttitude, NPC_ATTITUDES, plainText, srdMonsterId, cleanCredit, IMAGE_LICENSES, mergeData } from './_wikilib.js';
import { useIndex, monsterBody } from './regles.js';
import { attributionHtml, srdSub } from './_outils.js';
import * as W from './_wiki.js';
import { itemRows, itemFormHtml, readItemForm, itemActionsHtml, giveItem } from './_objet.js'; // fiche « objet » structurée (chantier H)
import { mdEntry, rememberTitles } from './_shared.js';
import { normTitle } from './_espace-logic.js';
import { srdApi } from '../core/ruleset.js';
import { listEntryHtml } from './_listes.js';
import { srdRef, peekAttr } from './_peek.js';
import { pollCardHtml } from './_sondage.js'; // sondage éclair (2.8) : sa fiche montre le sondage, pas une page vide
import { typingHtml } from './_presence.js'; // 2.13 (BK1) : « … écrit » sous les commentaires
import { encartCarte } from './_soir-heros.js'; // 4.0 premium : encart de carte (lieu, PNJ)
import { lettrineHtml, inkFresh } from '../core/motion-encre.js'; // 3.0 (VP20) : lettrine enluminée, encre qui sèche
import { feedback } from '../core/motion.js';
import { tier, wikiSplit } from '../core/mise-en-page.js'; // 3.0 (UX3, UX4) : maître-détail à partir de la tablette
import { coediter } from './_coedition.js'; // 3.1 (BK8) : édition à plusieurs en direct
import { fusionner } from '../../../shared/coedition.js';
import { voiceEntryHtml } from './_notes-vocales.js'; // 3.2 (JO9) : une note vocale s'écoute depuis sa page
import { discordButton } from './_discord.js'; // 3.2 (BK9) : annonce d'une soirée sur Discord, confirmée
import { litTrad, titreLu, texteLu, extraitLu, attrLangue, mentionHtml, basculer } from './_trad.js'; // 4.2 (contenu-bilingue) : pages traduites

const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const QUEST_STATUS = ['open', 'active', 'done', 'abandoned'];
const VOTED = new Set(['rumor', 'theory', 'quote']);
/** Champs de data modifiables par type (jamais de statistiques de créature). */
const FIELDS = {
  npc: [['role', 'text'], ['attitude', 'attitude'], ['place', 'text'], ['alive', 'checkbox']],
  place: [['region', 'text']],
  faction: [['motto', 'text']],
  item: [['holder', 'text'], ['magic', 'checkbox']],
  creature: [['status', 'cstatus'], ['statusNote', 'text'], ['count', 'number']],
  quest: [['status', 'select'], ['reward', 'text']],
  rumor: [['source', 'text']],
  theory: [['source', 'text']],
  quote: [['author', 'text']],
};
/** Écran d'appartenance d'un type (fil d'Ariane). */
const HOME = { quest: 'quetes', rumor: 'rumeurs', theory: 'rumeurs', quote: 'citations', session: 'chronologie', loot: 'butin', debt: 'butin', stash: 'butin', relation: 'relations', plan: 'scenes',
  // 2.10 (revue) : types écrits seulement par leur écran (le serveur refuse la modification par la base commune)
  poll: 'session', follower: 'suivants', ambiance: 'ambiance', downtime: 'intermedes', trap: 'carte' };
/** Types qui se modifient seulement depuis leur écran : pas de « Modifier » ni d'image ici, un lien vers l'écran. */
const OWN_SCREEN = new Set(['plan', 'poll', 'follower', 'ambiance', 'downtime', 'trap']);

const entryKey = (ctx, id) => ctx.path(`/entries/${id}`);
/** Attitude d'un PNJ lisible dans la langue de l'interface (liste fermée ; un ancien texte libre inconnu reste tel quel). */
const { attitudeLabel } = W;
export { attitudeLabel };
const isDead = (d) => d?.alive === false || npcAttitude(d?.attitude) === 'dead';
const pickBase = (e) => ({ id: e.id, version: e.version, title: e.title, body: e.body || '', data: e.data || {}, type: e.type });

// ------------------------------------------------------------ index
function syncParams(ctx) {
  const r = ctx.route;
  if (ctx.ui._hash === r.hash) return;
  ctx.ui._hash = r.hash;
  const p = r.params;
  if (p.has('type')) ctx.ui.type = W.BASE_TYPES.includes(p.get('type')) ? p.get('type') : 'all';
  if (p.has('tag')) ctx.ui.tag = p.get('tag');
  if (p.has('owner')) ctx.ui.owner = p.get('owner');
  if (p.has('q')) ctx.ui.q = p.get('q');
}

function baseKey(ctx) {
  const u = ctx.ui;
  const type = u.type && u.type !== 'all' ? u.type : W.BASE_TYPES.join(',');
  // tout ce que je peux lire (fiches du groupe, et mes fiches privées ou « MJ », marquées comme telles)
  const p = new URLSearchParams({ type, limit: '100', sort: u.sort || 'updated' });
  if (u.tag) p.set('tag', u.tag);
  if (u.owner) p.set('owner', u.owner);
  if (u.recent) p.set('since', dayKey(new Date(Date.now() - 7 * 864e5).toISOString()));
  const q = String(u.q || '').trim();
  if (q.length >= 2) p.set('q', q);
  return ctx.path('/entries?' + p.toString());
}

function cardHtml(ctx, e, { q, showType }) {
  const { esc } = ctx;
  const d = e.data || {};
  const sub = litTrad(ctx, e) ? plainText(extraitLu(ctx, e)) : d.summary || d.role || plainText(e.excerpt || '');
  const meta = [];
  if (showType) meta.push(W.typePill(ctx, e.type));
  if (e.visibility && e.visibility !== 'group') meta.push(W.visChip(ctx, { ...e, mine: false }));
  if (e.type === 'creature' && d.status) { const st = W.creatureStatus(d.status); meta.push(`<span class="pill wk-cst-${esc(st || 'other')}">${st ? ctx.th('wiki.creature.st.' + st) : esc(d.status)}${d.count > 1 ? ` ×${esc(d.count)}` : ''}</span>`); }
  if (e.type === 'creature' && srdMonsterId(d)) meta.push(`<span class="pill line"${peekAttr('monstre', srdMonsterId(d))}>${ctx.icon('book')}<span>${ctx.th('reg.srd.linkedShort')}</span></span>`);
  if (e.type === 'npc' && isDead(d)) meta.push(`<span class="pill bad">${ctx.th('wiki.f.dead')}</span>`);
  else if (e.type === 'npc' && d.attitude) meta.push(`<span class="pill line wk-att-${esc(npcAttitude(d.attitude) || 'other')}">${esc(attitudeLabel(ctx, d.attitude))}</span>`);
  if (e.type === 'place' && d.region) meta.push(`<span class="pill line">${esc(d.region)}</span>`);
  return `<li data-key="e-${esc(e.id)}"><a class="wk-card" data-vt="e-${esc(e.id)}" href="${esc(W.entryHref(ctx, e.id))}">${W.portraitHtml(ctx, e)}
    <span class="wk-card-b"><span class="wk-card-t"${attrLangue(ctx, e)}>${markHtml(esc(titreLu(ctx, e)), q)}</span>${sub ? `<span class="wk-card-s">${markHtml(esc(sub), q)}</span>` : ''}
    <span class="wk-card-m">${meta.join('')}${W.tagsHtml(ctx, d.tags, { link: false })}<span class="small muted">${ctx.th('wiki.by', { name: e.ownerName || '?' })} · ${esc(ctx.fmtRel(e.updatedAt))}</span></span></span></a></li>`;
}

function indexView(ctx) {
  const { th, esc, icon, t } = ctx;
  syncParams(ctx);
  const u = ctx.ui;
  const type = u.type || 'all';
  const base = baseKey(ctx);
  if (u.cursorsFor !== base) { u.cursorsFor = base; u.cursors = []; }
  const keys = [base, ...(u.cursors || []).map((c) => `${base}&cursor=${encodeURIComponent(c)}`)];
  const pages = keys.map((k) => ctx.use(k));
  const first = pages[0];
  const items = rememberTitles(pages.flatMap((p) => p.data?.items || []));
  const last = pages[pages.length - 1];
  const q = String(u.q || '').trim();
  const flavor = `theme.${ctx.theme}.base`;
  const title = has(flavor) ? t(flavor) : t('nav.wiki');
  const canNew = W.canCreate(ctx);

  const head = `<header class="view-h" data-key="head"><div><h1>${esc(title)}</h1><p>${th('wiki.intro')}</p></div>
    ${canNew ? `<button type="button" class="btn primary" data-a="wk-new">${icon('plus')}<span>${th('wiki.new')}</span></button>` : ''}</header>`;

  const tags = [...new Set([...items.flatMap((e) => (Array.isArray(e.data?.tags) ? e.data.tags : [])), ...(u.tag ? [u.tag] : [])])].sort((a, b) => a.localeCompare(b));
  const authors = W.members(ctx).filter((m) => m.role !== 'guest');
  const chip = (v, label, ic) => `<button type="button" class="chip${type === v ? ' on' : ''}" data-a="wk-type" data-v="${v}" aria-pressed="${type === v}" data-key="tc-${v}">${ic ? icon(ic) : ''}<span>${esc(label)}</span></button>`;
  const filtered = u.tag || u.owner || u.recent || q || type !== 'all';
  const tools = `<section class="card wk-tools" aria-label="${th('wiki.filters')}" data-key="tools">
      <div class="wk-search"><label class="sr" for="wk-q">${th('wiki.search.label')}</label>${icon('search')}<input id="wk-q" type="search" data-bind="q" value="${esc(u.q || '')}" placeholder="${th('wiki.search.placeholder')}" autocomplete="off" enterkeyhint="search"></div>
      <div class="chips wk-typechips" role="group" aria-label="${th('wiki.filter.type')}">${chip('all', t('wiki.all'), 'grid')}${W.BASE_TYPES.map((x) => chip(x, W.typesLabel(x), W.typeIcon(x))).join('')}</div>
      <div class="wk-filters">
        <label class="wk-sel"><span>${th('wiki.sort')}</span><select data-a="wk-sort">${[['updated', 'wiki.sort.updated'], ['title', 'wiki.sort.title'], ['created', 'wiki.sort.created']].map(([v, k]) => `<option value="${v}"${(u.sort || 'updated') === v ? ' selected' : ''}>${th(k)}</option>`).join('')}</select></label>
        <label class="wk-sel"><span>${th('wiki.filter.tag')}</span><select data-a="wk-tag"><option value="">${th('wiki.filter.anyTag')}</option>${tags.map((x) => `<option value="${esc(x)}"${u.tag === x ? ' selected' : ''}>#${esc(x)}</option>`).join('')}</select></label>
        <label class="wk-sel"><span>${th('wiki.filter.author')}</span><select data-a="wk-owner"><option value="">${th('wiki.filter.anyone')}</option>${authors.map((m) => `<option value="${esc(m.id)}"${u.owner === m.id ? ' selected' : ''}>${esc(m.displayName || m.username)}</option>`).join('')}</select></label>
        <button type="button" class="chip${u.recent ? ' on' : ''}" data-a="wk-recent" aria-pressed="${!!u.recent}">${icon('clock')}<span>${th('wiki.filter.recent')}</span></button>
        ${filtered ? `<button type="button" class="btn ghost sm" data-a="wk-clear">${icon('x')}<span>${th('wiki.filter.clear')}</span></button>` : ''}
      </div></section>`;

  let body;
  if (first.loading) body = W.skelCards(3);
  else if (first.error) body = W.errHtml(ctx, first.error, ctx.path('/entries'));
  else if (!items.length) {
    body = W.emptyHtml(ctx, filtered ? t('wiki.empty.filtered') : t('wiki.empty'), filtered ? `<button type="button" class="btn" data-a="wk-clear">${icon('x')}<span>${th('wiki.filter.clear')}</span></button>`
      : canNew ? `<button type="button" class="btn primary" data-a="wk-new">${icon('plus')}<span>${th('wiki.new')}</span></button>` : '', filtered ? '' : t('wiki.empty.ex'));
  } else if (type === 'all' && (u.sort || 'updated') !== 'title' && !q) {
    // index par type
    body = W.BASE_TYPES.map((tp) => {
      const list = items.filter((e) => e.type === tp);
      if (!list.length) return '';
      const shown = list.slice(0, 6);
      return `<section class="wk-group" aria-labelledby="wk-g-${tp}" data-key="g-${tp}"><div class="wk-group-h"><h2 id="wk-g-${tp}">${icon(W.typeIcon(tp))}<span>${esc(W.typesLabel(tp))}</span> <span class="pill line">${list.length}${last.data?.next ? '+' : ''}</span></h2>
        ${list.length > shown.length || last.data?.next ? `<button type="button" class="btn ghost sm" data-a="wk-type" data-v="${tp}">${th('wiki.seeAll')}${icon('chev')}</button>` : ''}</div>
        <ul class="wk-cards">${shown.map((e) => cardHtml(ctx, e, { q })).join('')}</ul></section>`;
    }).join('');
  } else {
    body = `<p class="small muted wk-count" aria-live="polite" data-key="count">${th('wiki.count', { n: items.length })}${last.data?.next ? '+' : ''}</p><ul class="wk-cards" data-key="list">${items.map((e) => cardHtml(ctx, e, { q, showType: type === 'all' })).join('')}</ul>`;
  }
  const more = last.data?.next ? `<div class="row center wk-more" data-key="more"><button type="button" class="btn" data-a="wk-more" data-next="${esc(last.data.next)}">${icon('down')}<span>${th('wiki.more')}</span></button></div>`
    : last.refreshing && pages.length > 1 ? W.skel(1) : '';
  const trash = canNew ? `<p class="small center" data-key="trash-link"><a href="${esc(W.viewHref(ctx, 'corbeille'))}">${icon('trash')} ${th('trash.title')}</a></p>` : '';
  return `${head}${W.subnav(ctx, 'wiki')}${tools}<div class="wk-index" data-key="index-${esc(type)}">${body}</div>${more}${trash}`;
}

// ------------------------------------------------------------ page d'une fiche
function kvHtml(ctx, e) {
  const { esc, th } = ctx;
  const d = e.data || {};
  const rows = [];
  const add = (label, html) => rows.push(`<div><span>${esc(label)}</span><b>${html}</b></div>`);
  const linkOrText = (v) => (typeof v === 'string' && ID_RE.test(v) && v.length === 12 ? `<a href="${esc(W.entryHref(ctx, v))}">${th('ui.entryLink')}</a>` : esc(v));
  for (const [k, kind] of FIELDS[e.type] || []) {
    const v = d[k];
    if (kind === 'checkbox') {
      if (k === 'alive' && isDead(d)) add(ctx.t('wiki.f.state'), th('wiki.f.dead'));
      else if (k === 'magic' && v) add(ctx.t('wiki.f.magic'), th('wiki.yes'));
      continue;
    }
    if (v == null || v === '') continue;
    if (kind === 'attitude') { if (npcAttitude(v) !== 'dead') add(ctx.t('wiki.f.attitude'), esc(attitudeLabel(ctx, v))); continue; }
    if (kind === 'cstatus') { const st = W.creatureStatus(v); add(ctx.t('wiki.f.status'), st ? th('wiki.creature.st.' + st) : esc(v)); continue; }
    if (e.type === 'quest' && k === 'status') add(ctx.t('wiki.f.status'), th('w.quetes.status.' + (QUEST_STATUS.includes(v) ? v : 'open')));
    else add(ctx.t('wiki.f.' + k), linkOrText(String(v)));
  }
  if (e.type === 'item') for (const [label, html] of itemRows(ctx, e)) add(label, html); // chantier H
  if (e.type === 'quest') {
    if (d.giver) add(ctx.t('wiki.f.giver'), linkOrText(d.giver));
    if (Array.isArray(d.participants) && d.participants.length) add(ctx.t('wiki.f.participants'), esc(d.participants.map((x) => W.memberName(ctx, x)).join(', ')));
  }
  if ((e.type === 'rumor' || e.type === 'theory') && d.status) add(ctx.t('wiki.f.status'), th('wiki.rumor.status.' + d.status));
  if (e.type === 'session') {
    if (d.date) add(ctx.t('wiki.f.date'), esc(ctx.fmtDate(d.date + 'T12:00:00', 'long')));
    if (Array.isArray(d.present) && d.present.length) add(ctx.t('wiki.f.present'), esc(d.present.map((x) => W.memberName(ctx, x)).join(', ')));
    // 3.1 (UX11) : chercher dans le fil, les notes et les commentaires de cette soirée
    add(ctx.t('nav.recherche'), `<a class="rwd-insess" href="${esc(ctx.href({ cid: ctx.cid, view: 'recherche' }, { session: e.id }))}">${ctx.icon('search')} ${ctx.th('rwd.searchSession')}</a>`);
    // 3.2 (BK9) : annoncer la soirée planifiée ou son résumé sur Discord (texte exact confirmé avant l'envoi)
    const dc = discordButton(ctx, e, { cls: 'btn sm' });
    if (dc) add('Discord', dc);
  }
  return rows.length ? `<div class="kv wk-kv" data-key="kv">${rows.join('')}</div>` : '';
}

function fieldsForm(ctx, ed) {
  const d = ed.base.data || {};
  const out = [];
  for (const [k, kind] of FIELDS[ed.base.type] || []) {
    const label = ctx.t('wiki.f.' + (k === 'alive' ? 'alive' : k));
    if (kind === 'checkbox') out.push(fieldHtml({ id: 'f_' + k, label, type: 'checkbox', value: k === 'alive' ? !isDead(d) : !!d[k] }));
    else if (kind === 'attitude') {
      const id = npcAttitude(d[k]);
      const raw = d[k] && !id ? String(d[k]) : '';
      const opts = [['', '—'], ...NPC_ATTITUDES.map((a) => [a, ctx.t('liens.att.' + a)]), ...(raw ? [[raw, raw]] : [])];
      out.push(fieldHtml({ id: 'f_' + k, label, type: 'select', value: id && id !== 'dead' ? id : raw, options: opts }));
    }
    else if (kind === 'cstatus') {
      const id = W.creatureStatus(d[k]);
      const raw = d[k] && !id ? String(d[k]) : '';
      out.push(fieldHtml({ id: 'f_' + k, label, type: 'select', value: id || raw, options: [['', '—'], ...W.CREATURE_STATUSES.map((x) => [x, ctx.t('wiki.creature.st.' + x)]), ...(raw ? [[raw, raw]] : [])] }));
    }
    else if (kind === 'select') out.push(fieldHtml({ id: 'f_' + k, label, type: 'select', value: d[k] || 'open', options: QUEST_STATUS.map((s) => [s, ctx.t('w.quetes.status.' + s)]) }));
    else out.push(fieldHtml({ id: 'f_' + k, label, type: kind, value: d[k] ?? '', maxlength: kind === 'text' ? 200 : undefined, min: kind === 'number' ? 0 : undefined }));
  }
  if (ed.base.type === 'item') out.push(itemFormHtml(ctx, ed.base)); // chantier H
  out.push(fieldHtml({ id: 'f_summary', label: ctx.t('wiki.f.summary'), value: d.summary || '', maxlength: 240, full: true, hint: ctx.t('wiki.f.summaryHint') }));
  out.push(fieldHtml({ id: 'f_tags', label: ctx.t('wiki.f.tags'), value: (d.tags || []).join(', '), maxlength: 400, full: true, hint: ctx.t('wiki.f.tagsHint') }));
  return out.join('');
}
function readFields(form, base) {
  const data = { ...(base.data || {}) };
  for (const [k, kind] of FIELDS[base.type] || []) {
    const el = form.querySelector(`[name="f_${k}"]`);
    if (!el) continue;
    if (kind === 'checkbox') data[k] = !!el.checked;
    else if (kind === 'attitude' || kind === 'cstatus') { const v = el.value; if (v) data[k] = v; else delete data[k]; }
    else if (kind === 'number') { const n = el.value === '' ? null : Number(el.value); if (n == null || !Number.isFinite(n)) delete data[k]; else data[k] = n; }
    else { const v = el.value.trim(); if (v) data[k] = v; else delete data[k]; }
  }
  const sum = form.querySelector('[name="f_summary"]')?.value.trim();
  if (sum) data.summary = sum; else delete data.summary;
  const tags = parseTags(form.querySelector('[name="f_tags"]')?.value || '');
  if (tags.length) data.tags = tags; else delete data.tags;
  return base.type === 'item' ? readItemForm(form, data) : data; // chantier H
}

function editHtml(ctx, e, ed) {
  const { th, esc, icon } = ctx;
  // 3.1 (BK8) : à plusieurs en direct, le texte des autres arrive dans la zone : plus d'avertissement « modifiée entre-temps »
  const moved = !ed.co && e.version !== ed.base.version;
  const preview = ed.preview ? `<div class="card inner prose wk-preview" data-key="preview" aria-live="polite">${mdEntry(ctx, e, ed.draft || '') || `<p class="muted">${th('wiki.edit.emptyPreview')}</p>`}</div>` : '';
  return `<form class="wk-edit card" data-form="wk-save" data-key="edit-${esc(e.id)}" aria-labelledby="wk-edit-h" novalidate>
    <h2 id="wk-edit-h" class="wk-h2">${icon('edit')}${th('wiki.edit.title')}</h2>
    ${moved ? `<div class="banner warn" role="status" data-key="moved">${icon('wkMerge')}<span>${th('wiki.edit.moved')}</span></div>` : ''}
    ${e.collab && !e.mine ? `<p class="hint">${icon('users')} ${th('wiki.edit.collabHint', { name: e.ownerName || '?' })}</p>` : ''}
    ${e.trad ? `<p class="hint" data-key="cb-orig">${icon('globe')} ${th('cb.editOrig', { lang: ctx.t('lang.' + (e.lang === 'en' ? 'en' : 'fr')) })}</p>` : ''}
    <div class="form">
      ${fieldHtml({ id: 'title', label: ctx.t('wiki.f.title'), value: ed.base.title, required: true, maxlength: 300, full: true })}
      ${fieldsForm(ctx, ed)}
    </div>
    <div class="wk-edit-bar row between"><label for="wk-body" class="wk-lbl">${th('wiki.f.body')}</label>
      <span class="row nowrap"><button type="button" class="btn ghost sm" data-a="wk-insert-link">${icon('wkLink')}<span>${th('wiki.edit.insertLink')}</span></button>
      <button type="button" class="btn ghost sm" data-a="wk-preview" aria-pressed="${!!ed.preview}">${icon('eye')}<span>${th('wiki.edit.preview')}</span></button></span></div>
    <div class="cw-bar" id="cw-bar" data-key="cw-bar" data-own="1" role="status"></div>
    <div class="wk-zone" data-key="wk-zone"><textarea id="wk-body" name="body" rows="14" maxlength="200000" data-keep="1" data-keys="wk-edit" aria-describedby="wk-body-h"${ed.preview ? ' hidden' : ''}>${esc(ed.base.body)}</textarea>
      <div class="cw-calque" id="cw-calque" data-key="cw-calque" data-own="1" aria-hidden="true"${ed.preview ? ' hidden' : ''}></div></div>
    ${preview}
    <p class="hint" id="wk-body-h">${th('wiki.edit.mdHint')}</p>
    <div class="form-err" role="alert">${esc(ctx.ui.editError || '')}</div>
    <div class="row end wk-edit-actions"><button type="button" class="btn ghost" data-a="wk-cancel">${th(ed.co ? 'rwd.co.done' : 'ui.cancel')}</button>
      <button type="submit" class="btn primary"${ctx.ui.saving ? ' disabled aria-busy="true"' : ''}>${icon('check')}<span>${th('ui.save')}</span></button></div>
  </form>`;
}

function testimoniesHtml(ctx, e) {
  const { th, esc, icon } = ctx;
  if (e.visibility !== 'group') return '';
  const list = (e.children || []).filter((c) => c.visibility === 'group' && c.type === 'note');
  const items = list.length ? `<ol class="wk-tlist">${list.map((c) => `<li data-key="te-${esc(c.id)}"><blockquote class="prose">${mdEntry(ctx, e, c.body || c.title)}</blockquote>
      <footer class="row between"><span class="small"><b>— ${esc(c.ownerName || '?')}</b> <span class="muted">· ${esc(ctx.fmtRel(c.createdAt))}</span></span>${c.mine && W.canCreate(ctx) ? `<button type="button" class="iconbtn sm" data-a="wk-child-del" data-id="${esc(c.id)}" aria-label="${th('wiki.testi.delete')}">${icon('trash')}</button>` : ''}</footer></li>`).join('')}</ol>`
    : `<p class="small muted">${th('wiki.testi.none')}</p>`;
  const form = W.canCreate(ctx) ? `<form class="stack tight" data-form="wk-testi-add" data-key="testi-form"><label class="sr" for="wk-testi-t">${th('wiki.testi.new')}</label>
      <textarea id="wk-testi-t" name="body" rows="2" maxlength="5000" placeholder="${th('wiki.testi.placeholder')}" data-keep="1" required></textarea>
      <div class="row between"><span class="hint">${icon('users')} ${th('wiki.testi.hint')}</span><button type="submit" class="btn sm primary">${icon('feather')}<span>${th('wiki.testi.add')}</span></button></div></form>` : '';
  return `<section class="card wk-testi" aria-labelledby="wk-testi-h" data-key="testi"><div class="card-h"><h2 id="wk-testi-h">${icon('feather')}${th('wiki.testi.title')} <span class="pill line">${list.length}</span></h2></div>
    <p class="hint">${th('wiki.testi.intro')}</p>${items}${form}</section>`;
}

function commentsHtml(ctx, e) {
  const { th, esc, icon } = ctx;
  const list = e.comments || [];
  const items = list.length ? `<ul class="wk-clist">${list.map((c) => `<li data-key="c-${esc(c.id)}"><div class="row between"><span class="small"><b>${esc(c.authorName || '?')}</b> <span class="muted">· ${esc(ctx.fmtRel(c.createdAt))}</span></span>
      ${(c.mine || W.isGm(ctx)) && W.canCreate(ctx) ? `<button type="button" class="iconbtn sm" data-a="wk-comment-del" data-id="${esc(c.id)}" aria-label="${th('wiki.comment.delete')}">${icon('trash')}</button>` : ''}</div><div class="prose">${mdEntry(ctx, e, c.body)}</div></li>`).join('')}</ul>`
    : `<p class="small muted">${th('wiki.comment.none')}</p>`;
  // 2.13 (BK1) : « … écrit » (views/_presence.js) pour qui peut lire l'entrée
  const form = W.canCreate(ctx) ? `<form class="stack tight" data-form="wk-comment-add" data-key="c-form" data-rt-typing="${esc(e.id)}"><label class="sr" for="wk-c-t">${th('wiki.comment.new')}</label>
      <textarea id="wk-c-t" name="body" rows="2" maxlength="5000" placeholder="${th('wiki.comment.placeholder')}" data-keep="1" required></textarea>
      <div class="row end"><button type="submit" class="btn sm">${icon('chat')}<span>${th('wiki.comment.add')}</span></button></div></form>` : '';
  return `<section class="card wk-comments" aria-labelledby="wk-c-h" data-key="comments"><div class="card-h"><h2 id="wk-c-h">${icon('chat')}${th('wiki.comment.title')} <span class="pill line">${list.length}</span></h2></div>${items}${form}${typingHtml(ctx, e.id)}</section>`;
}

function linksHtml(ctx, e) {
  const { th, esc, icon } = ctx;
  const inBody = mentionedIds(e.body);
  const can = e.canWrite && W.canCreate(ctx);
  const li = (x, removable) => `<li data-key="l-${esc(x.id)}"><a class="li-link" href="${esc(W.entryHref(ctx, x.id))}"><span class="t">${icon(W.typeIcon(x.type))} <span${attrLangue(ctx, x)}>${esc(titreLu(ctx, x) || ctx.t('wiki.untitled'))}</span></span><span class="s">${esc(W.typeLabel(x.type))}</span></a>
    ${removable ? `<button type="button" class="iconbtn sm" data-a="wk-link-del" data-id="${esc(x.id)}" aria-label="${th('wiki.links.remove', { title: x.title })}">${icon('x')}</button>` : ''}</li>`;
  const links = (e.links || []);
  const back = (e.backlinks || []);
  return `<section class="card wk-links" aria-labelledby="wk-l-h" data-key="links"><div class="card-h"><h2 id="wk-l-h">${icon('wkLink')}${th('wiki.links.title')}</h2>
      ${can ? `<button type="button" class="btn ghost sm" data-a="wk-link-add">${icon('plus')}<span>${th('wiki.links.add')}</span></button>` : ''}</div>
    ${links.length ? `<ul class="list">${links.map((x) => li(x, can && !inBody.has(x.id))).join('')}</ul>` : `<p class="small muted">${th('wiki.links.none')}</p>`}
    <h3 class="wk-h3" id="wk-bl-h">${icon('undo')} ${th('wiki.backlinks.title')}</h3>
    ${back.length ? `<ul class="list wk-backlinks" aria-labelledby="wk-bl-h">${back.map((x) => li(x, false)).join('')}</ul>` : `<p class="small muted">${th('wiki.backlinks.none')}</p>`}
    ${e.visibility === 'group' && W.canCreate(ctx) ? `<button type="button" class="btn ghost sm" data-a="wk-copy-cite">${icon('copy')}<span>${th('wiki.cite.copy')}</span></button>` : ''}
  </section>`;
}

function dangerHtml(ctx, e) {
  const { th, icon, esc } = ctx;
  const btns = [];
  if (e.mine && W.canCreate(ctx)) btns.push(`<button type="button" class="btn ghost danger sm" data-a="wk-trash">${icon('trash')}<span>${th('wiki.trash.put')}</span></button>`);
  else if (W.isGm(ctx) && e.visibility === 'group') btns.push(`<button type="button" class="btn ghost danger sm" data-a="wk-hide">${icon('eyeoff')}<span>${th('wiki.moderate.hide')}</span></button>`);
  if (!btns.length) return '';
  return `<div class="wk-danger" data-key="danger">${btns.join('')}${e.mine ? `<a class="small" href="${esc(W.viewHref(ctx, 'corbeille'))}">${th('trash.title')}</a>` : ''}</div>`;
}

/**
 * Bestiaire (R12) : fiche SRD liée à une créature. Statistiques selon le réglage du MJ (jamais / après révélation /
 * toujours), repliées derrière « Afficher » (sans divulgâchage) ; le MJ révèle d'un geste ; l'auteur lie ou délie.
 */
function srdHtml(ctx, e, can) {
  const { th, esc, icon } = ctx;
  const id = srdMonsterId(e.data);
  const gm = W.isGm(ctx);
  const rule = W.useSrdStats(ctx);
  const tools = can ? `<div class="row wk-srd-tools">${id ? `<button type="button" class="btn ghost sm" data-a="wk-srd-pick">${icon('edit')}<span>${th('reg.srd.change')}</span></button><button type="button" class="btn ghost sm" data-a="wk-srd-del">${icon('x')}<span>${th('reg.srd.unlink')}</span></button>` : `<button type="button" class="btn sm" data-a="wk-srd-pick">${icon('book')}<span>${th('reg.srd.link')}</span></button>`}</div>` : '';
  if (!id) return `<section class="wk-srd" aria-labelledby="wk-srd-h" data-key="srd"><h2 class="wk-h3" id="wk-srd-h">${icon('book')} ${th('reg.srd.title')}</h2><p class="small muted">${th('reg.srd.none')}</p>${tools}</section>`;
  const idx = useIndex(ctx);
  const r = (idx.list || []).find((x) => x.kind === 'monstre' && x.id === id);
  const name = srdRef(ctx, 'monstre', id, r ? ctx.srdTerm({ n: r.en, fr: r.fr }) : esc(id));
  const see = rule.canSee(id);
  const open = ctx.ui.srdOpen === e.id;
  let stats = '';
  if (see && open) {
    const q = ctx.use(srdApi(`/monstre/${encodeURIComponent(id)}`), { ttl: 24 * 3600 * 1000 });
    stats = q.loading ? W.skel(4) : q.error ? `<p class="bad">${th('outils.loadError')}</p>` : `<div class="wk-srd-stats${rule.decouverte(id) ? ' geste-joue' : ''}" data-key="srd-stats" data-geste="decouverte">${monsterBody(ctx, q.data?.item || {})}${attributionHtml()}</div>`;
  }
  const reveal = gm && rule.mode === 'revealed' && can ? `<label class="check wk-srd-reveal"><input type="checkbox" data-a="wk-srd-reveal"${e.data?.srdShown ? ' checked' : ''}><span>${th('reg.srd.reveal')}<small>${th('reg.srd.revealHint')}</small></span></label>` : '';
  const gmNote = gm ? `<p class="small muted">${th('reg.srd.gmMode', { mode: ctx.t('reg.srd.mode.' + rule.mode) })} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'regles', params: { srdset: 1 } }))}">${th('reg.srd.change')}</a></p>` : '';
  return `<section class="wk-srd" aria-labelledby="wk-srd-h" data-key="srd"><h2 class="wk-h3" id="wk-srd-h">${icon('book')} ${th('reg.srd.title')}</h2>
    <p><b>${name}</b>${r?.sub ? ` <span class="small muted">${esc(srdSub(r, ctx.lang))}</span>` : ''}</p>
    ${see ? `<button type="button" class="btn sm" data-a="wk-srd-show" aria-expanded="${open}">${icon(open ? 'eyeoff' : 'eye')}<span>${th(open ? 'reg.srd.hide' : 'reg.srd.show')}</span></button>${stats}`
    : `<p class="small muted wk-nostats">${icon('lock')} ${th(rule.mode === 'never' ? 'reg.srd.hiddenNever' : 'reg.srd.hiddenRevealed')}</p>`}
    ${reveal}${gmNote}${tools}</section>`;
}

/** Feuille de choix d'un monstre du SRD (recherche instantanée dans l'index). Renvoie l'identifiant ou null. */
function pickMonster(ctx, title = '') {
  const idx = useIndex(ctx);
  const list = (idx.list || []).filter((r) => r.kind === 'monstre');
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return new Promise((res) => {
    const s = ctx.sheet({
      title: `${ctx.icon('book')} ${ctx.th('reg.srd.pick')}`, wide: true,
      body: `<div class="field"><label for="wk-srd-q">${ctx.th('reg.srd.pickLabel')}</label><input id="wk-srd-q" type="search" autocomplete="off" value="${ctx.esc(title)}" autofocus></div><div class="wk-pick" aria-live="polite"></div>`,
      onClose: (v) => res(typeof v === 'string' ? v : null),
    });
    const box = s.el.querySelector('.wk-pick');
    const input = s.el.querySelector('#wk-srd-q');
    const draw = () => {
      const q = norm(input.value).trim();
      const words = q.split(/\s+/).filter(Boolean);
      const hits = words.length ? list.filter((r) => words.every((w) => r.key.includes(w))).slice(0, 30) : [];
      box.innerHTML = !words.length ? `<p class="hint">${ctx.th('wiki.pick.hint')}</p>` : hits.length ? `<ul class="list">${hits.map((r) => `<li><button type="button" class="btn ghost block wk-pick-i" data-id="${ctx.esc(r.id)}">${ctx.icon('wkPaw')}<span class="grow">${ctx.srdTerm({ n: r.en, fr: r.fr })}</span><small class="muted">${ctx.esc(r.sub || '')}</small></button></li>`).join('')}</ul>` : `<p class="muted">${ctx.th('wiki.search.none', { q: input.value })}</p>`;
    };
    draw();
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); const b = box.querySelector('[data-id]'); if (b) s.close(b.dataset.id); } });
    box.addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if (b) s.close(b.dataset.id); });
  });
}

/** Légende et crédit d'un portrait : texte alternatif, crédit, source (https), licence. */
async function creditSheet(ctx, e) {
  const d = e.data || {};
  const t = ctx.t;
  const v = await ctx.form({
    title: t('reg.img.credit'), wide: true, intro: `<p class="hint">${ctx.th('reg.img.intro')}</p>`,
    fields: [
      { id: 'alt', label: t('reg.img.alt'), value: d.portraitAlt || '', maxlength: 300, full: true, hint: t('reg.img.altHint') },
      { id: 'credit', label: t('reg.img.creditLabel'), value: d.portraitCredit || '', maxlength: 300, full: true, hint: t('reg.img.creditHint') },
      { id: 'source', label: t('reg.img.sourceLabel'), type: 'url', value: d.portraitSource || '', maxlength: 500, full: true, placeholder: 'https://', hint: t('reg.img.sourceHint') },
      { id: 'license', label: t('reg.img.license'), type: 'select', value: d.portraitLicense || '', options: [['', '—'], ...IMAGE_LICENSES.map((x) => [x, t('reg.lic.' + x)])] },
    ],
    validate: (x) => { const r = cleanCredit(x); return r.error ? t('reg.img.err.' + r.error) : ''; },
  });
  if (!v) return null;
  const { data } = cleanCredit(v);
  const res = await W.mutateData(ctx, e, (cur) => {
    for (const [k, val] of Object.entries(data)) { if (val) cur[k] = val; else delete cur[k]; }
    return cur;
  });
  ctx.toast(t('reg.img.saved'), { type: 'ok' });
  return res;
}

// 4.2 (contenu-bilingue) : titres des fiches liées lus dans la langue du lecteur (liens [[…]] du texte affiché)
const liensLus = (ctx, e) => {
  const lu = (l) => ({ ...l, title: titreLu(ctx, l) });
  return { ...e, links: (e.links || []).map(lu), backlinks: (e.backlinks || []).map(lu), children: (e.children || []).map(lu) };
};

/** 4.2 (contenu-bilingue) : feuille « Traduction » : pose, corrige ou retire la traduction ; l'original n'est jamais envoyé. */
async function tradSheet(ctx, e) {
  const { t, th, icon } = ctx;
  const tr = e.trad || null;
  const autre = (l) => (l === 'en' ? 'fr' : 'en');
  const v = await ctx.form({
    title: t('cb.title'), wide: true, ok: t('cb.save'),
    intro: `<p class="hint">${th('cb.intro')}</p>${tr?.stale ? `<p class="hint cb-stale" data-key="cb-stale">${icon('question')} ${th('cb.staleHint')}</p>` : ''}${tr ? `<p><button type="button" class="btn ghost sm" data-cb-del>${icon('trash')}<span>${th('cb.del')}</span></button></p>` : ''}`,
    fields: [
      { id: 'lang', type: 'seg', label: t('cb.f.lang'), value: tr ? tr.lang : autre(e.lang), options: [['fr', t('lang.fr')], ['en', t('lang.en')]], hint: t('cb.f.langHint') },
      { id: 'title', label: t('cb.f.title'), value: tr?.title || '', maxlength: 200, full: true },
      { id: 'body', type: 'textarea', rows: 12, label: t('cb.f.body'), value: tr?.body || '', maxlength: 200000, full: true },
    ],
    validate: (x) => (!x.title && !x.body ? t('cb.err.empty') : ''),
    onMount: (s) => s.el.querySelector('[data-cb-del]')?.addEventListener('click', () => s.close({ del: true })),
  });
  if (!v) return null;
  if (v.del && !(await ctx.confirm(t('cb.delQ', { title: e.title }), { danger: true, ok: t('cb.del') }))) return null;
  const envoyer = (corps) => ctx.api.patch(ctx.path(`/entries/${e.id}`), corps, { queue: false }).then((r) => { W.afterWrite(ctx); return r; });
  // la langue de l'original est déclarée avec la traduction (l'autre langue)
  const res = await envoyer(v.del ? { trad: null } : { lang: autre(v.lang), trad: { lang: v.lang, title: v.title, body: v.body } });
  const avant = tr ? { lang: autre(tr.lang), trad: { lang: tr.lang, title: tr.title, body: tr.body || '' } } : { trad: null };
  ctx.pushUndo(t('cb.undo', { title: e.title }), () => envoyer(avant));
  ctx.toast(t(v.del ? 'cb.deleted' : 'cb.saved'), { type: 'ok' });
  return res;
}

function pageView(ctx, id) {
  const { th, esc, icon, t } = ctx;
  const key = entryKey(ctx, id);
  const q = ctx.use(key);
  const backTo = (type) => { const v = HOME[type]; return v && W.hasView(v) ? v : 'wiki'; };
  if (q.loading) return `<div class="wk-page"><div class="card">${W.skel(5)}</div></div>`;
  if (q.error) {
    const gone = q.error.status === 404;
    return `<div class="card empty wk-gone" data-key="gone">${icon(gone ? 'eyeoff' : 'wifioff')}<p>${gone ? th('wiki.err.gone') : esc(q.error.message)}</p>
      <a class="btn primary" href="${esc(W.viewHref(ctx, 'wiki'))}">${icon('wkBack')}<span>${th('nav.wiki')}</span></a>${gone ? '' : `<button type="button" class="btn" data-a="wk-retry" data-k="${esc(key)}">${th('ui.retry')}</button>`}</div>`;
  }
  const e = q.data;
  const ed = ctx.ui.edit && ctx.ui.edit.id === e.id ? ctx.ui.edit : null;
  const home = backTo(e.type);
  // 2.9 (M10) : un plan de séance se modifie depuis l'écran Scènes (le serveur refuse le reste) ; de même (2.10) pour
  // un sondage, un suivant, une ambiance, un intermède et un piège maison
  const can = e.canWrite && W.canCreate(ctx) && !e.deletedAt && !OWN_SCREEN.has(e.type);
  const d = e.data || {};
  const pills = [W.typePill(ctx, e.type), W.visChip(ctx, e)];
  if (e.collab && e.visibility === 'group') pills.push(`<span class="pill ok" title="${th('wiki.collab.long')}">${icon('users')}<span>${th('wiki.collab')}</span></span>`);
  if (e.deletedAt) pills.push(`<span class="pill bad">${th('wiki.trash.inTrash')}</span>`);

  const portraitTools = can ? `<span class="wk-ptools"><label class="btn ghost sm wk-file">${icon('wkImage')}<span>${th(d.portrait ? 'wiki.portrait.change' : 'wiki.portrait.add')}</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" data-a="wk-portrait" class="sr"></label>
    ${d.portrait ? `<button type="button" class="btn ghost sm" data-a="wk-credit">${icon('feather')}<span>${th('reg.img.credit')}</span></button><button type="button" class="iconbtn sm" data-a="wk-portrait-del" aria-label="${th('wiki.portrait.remove')}">${icon('x')}</button>` : ''}</span>` : '';
  const toolbar = `<div class="wk-toolbar row" data-key="toolbar">
      ${can && !ed ? `<button type="button" class="btn primary" data-a="wk-edit">${icon('edit')}<span>${th('wiki.edit')}</span></button>` : ''}
      ${can && !ed ? `<button type="button" class="btn" data-a="wk-trad">${icon('globe')}<span>${th('cb.edit')}</span></button>` : ''}
      <button type="button" class="btn" data-a="wk-history">${icon('wkHistory')}<span>${th('wiki.history')}</span>${e.revisionCount ? ` <span class="pill line">${e.revisionCount}</span>` : ''}</button>
      ${VOTED.has(e.type) && e.visibility === 'group' ? W.voteHtml(ctx, e, e.votes, { down: e.type !== 'quote' }) : ''}
      ${e.type === 'item' && !ed ? itemActionsHtml(ctx, e) : ''}
      ${LIB_SOURCE_TYPES[e.type] && !e.deletedAt && !ed ? sendButton(ctx, LIB_SOURCE_TYPES[e.type], e.id, e.title, { small: false }) : ''}
      ${home !== 'wiki' ? `<a class="btn ghost" href="${esc(W.viewHref(ctx, home))}">${icon(W.typeIcon(e.type))}<span>${esc(W.viewTitle(home))}</span></a>` : ''}
    </div>`;
  const head = `<header class="wk-head" data-key="head" data-vt="e-${esc(e.id)}">
      <a class="btn ghost sm wk-back" href="${esc(W.viewHref(ctx, home === 'wiki' ? 'wiki' : home, home === 'wiki' && W.BASE_TYPES.includes(e.type) ? { type: e.type } : undefined))}">${icon('wkBack')}<span>${esc(home === 'wiki' && W.BASE_TYPES.includes(e.type) ? W.typesLabel(e.type) : W.viewTitle(home))}</span></a>
      <div class="wk-head-row">
        <figure class="wk-fig">${W.portraitHtml(ctx, e, 'lg')}${W.portraitCaption(ctx, e)}${can && d.portrait && !d.portraitAlt ? `<p class="hint small wk-noalt">${icon('feather')} ${th('reg.img.noAlt')}</p>` : ''}${portraitTools}</figure>
        <div class="wk-head-t"><div class="chips wk-pills">${pills.join('')}</div><h1${attrLangue(ctx, e)}>${esc(titreLu(ctx, e) || t('wiki.untitled'))}</h1>${d.summary ? `<p class="wk-summary">${esc(d.summary)}</p>` : ''}${W.byline(ctx, e)}${W.tagsHtml(ctx, d.tags)}</div>
      </div>${toolbar}</header>`;
  const content = ed ? editHtml(ctx, e, ed)
    : `<article class="card wk-article" data-key="article">${kvHtml(ctx, e)}${e.type === 'poll' && e.poll ? pollCardHtml(ctx, e.poll, { key: 'wk-poll', card: false }) : ''}${voiceEntryHtml(ctx, e)}
      ${mentionHtml(ctx, e)}<div class="prose wk-body"${attrLangue(ctx, e)}>${texteLu(ctx, e) ? lettrineHtml(mdEntry(ctx, liensLus(ctx, e), texteLu(ctx, e)), e.id) : e.type === 'list' || (e.type === 'poll' && e.poll) ? '' : OWN_SCREEN.has(e.type) && home !== 'wiki' ? `<p class="muted">${th('wiki.ownScreen', { view: W.viewTitle(home) })}</p>` : `<p class="muted">${th(can ? 'wiki.body.emptyCan' : 'wiki.body.empty')}</p>`}</div>
      ${e.type === 'creature' ? srdHtml(ctx, e, can) : ''}${e.type === 'list' ? listEntryHtml(ctx, e, srdRef) : ''}</article>`;
  // 4.0 premium (premium-ecrans) : la carte situe le lieu, ou le lieu d'un PNJ (nom visible de la table sur une carte publiée)
  const ouEst = e.type === 'place' ? e.title : e.type === 'npc' && typeof d.place === 'string' && !(ID_RE.test(d.place) && d.place.length === 12) ? d.place : '';
  const encart = !ed && ouEst ? encartCarte(ctx, ouEst) : '';
  const aside = `<aside class="wk-aside" aria-label="${th('wiki.aside')}">${encart}${W.privatePanel(ctx, e)}${linksHtml(ctx, e)}${dangerHtml(ctx, e)}</aside>`;
  const social = `<div class="wk-social">${testimoniesHtml(ctx, e)}${commentsHtml(ctx, e)}</div>`;
  return `<div class="wk-page" data-key="page-${esc(e.id)}">${head}<div class="wk-content">${content}</div>${aside}${social}</div>`;
}

// ------------------------------------------------------------ historique
async function openHistory(ctx, e) {
  const { t, th, esc, icon } = ctx;
  const s = ctx.sheet({ title: `${icon('wkHistory')} ${th('wiki.hist.title')}`, wide: true, cls: 'wk-histsheet', body: W.skel(4) });
  let revs;
  try { revs = (await ctx.api.get(ctx.path(`/entries/${e.id}/revisions`))).items || []; } catch (err) { s.setBody(`<p class="bad">${esc(err.message)}</p>`); return; }
  // révision i = état AVANT la modification faite par revs[i].editorName à revs[i].createdAt ; l'état d'après est la révision plus récente (ou la version actuelle)
  const after = (i) => (i === 0 ? e : revs[i - 1]);
  let sel = 0, tab = 'diff';
  const can = e.canWrite && W.canCreate(ctx);
  const draw = () => {
    if (!revs.length) { s.setBody(`<p class="muted">${th('wiki.hist.none', { name: e.ownerName || '?' })}</p>`); return; }
    const list = `<ol class="wk-hlist" aria-label="${th('wiki.hist.list')}">${revs.map((r, i) => {
      const st = diffStats(diffLines(r.body || '', after(i).body || ''));
      const titleCh = (r.title || '') !== (after(i).title || '');
      return `<li data-key="h-${i}"><button type="button" class="wk-hitem${i === sel ? ' on' : ''}" data-i="${i}" aria-pressed="${i === sel}"><b>${esc(r.editorName || '?')}</b><span class="small muted">${esc(ctx.fmtDate(r.createdAt, 'datetime'))} · ${esc(ctx.fmtRel(r.createdAt))}</span>
        <span class="small"><span class="wk-plus">+${st.add}</span> <span class="wk-minus">−${st.del}</span>${titleCh ? ` · ${th('wiki.hist.titleChanged')}` : ''}${st.same && !titleCh ? ` · ${th('wiki.hist.dataOnly')}` : ''}</span></button></li>`;
    }).join('')}<li class="wk-hcreate small muted">${th('wiki.hist.created', { name: e.ownerName || '?', when: ctx.fmtDate(e.createdAt, 'datetime') })}</li></ol>`;
    const r = revs[sel], a = after(sel);
    const titleLine = (r.title || '') !== (a.title || '') ? `<p class="small">${th('wiki.hist.titleFromTo', { from: r.title || '', to: a.title || '' })}</p>` : '';
    const detail = `<div class="wk-hdetail"><p class="small"><b>${th('wiki.hist.changeBy', { name: r.editorName || '?', when: ctx.fmtRel(r.createdAt) })}</b></p>
      <div class="seg sm" role="tablist" aria-label="${th('wiki.hist.view')}"><label><input type="radio" name="wkht" value="diff" data-tab="diff"${tab === 'diff' ? ' checked' : ''}><span>${th('wiki.hist.diff')}</span></label><label><input type="radio" name="wkht" value="before" data-tab="before"${tab === 'before' ? ' checked' : ''}><span>${th('wiki.hist.before')}</span></label></div>
      ${titleLine}${tab === 'diff' ? W.diffHtml(ctx, r.body || '', a.body || '', { labels: [t('wiki.hist.before'), t('wiki.hist.after')] }) : `<div class="card inner"><h3>${esc(r.title || '')}</h3><div class="prose">${mdEntry(ctx, e, r.body || '') || `<p class="muted">${th('wiki.body.empty')}</p>`}</div></div>`}
      ${can ? `<div class="row end"><button type="button" class="btn primary" data-restore="${sel}">${icon('undo')}<span>${th('wiki.hist.restore')}</span></button></div>` : ''}</div>`;
    s.setBody(`<div class="wk-hist">${list}${detail}</div>`);
  };
  draw();
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-i]');
    if (b) { sel = Number(b.dataset.i); draw(); s.el.querySelector(`[data-i="${sel}"]`)?.focus(); return; }
    const rb = ev.target.closest('[data-restore]');
    if (rb) {
      const r = revs[Number(rb.dataset.restore)];
      if (!(await ctx.confirm(t('wiki.hist.restoreQ', { name: r.editorName || '?', when: ctx.fmtRel(r.createdAt) }), { ok: t('wiki.hist.restore') }))) return;
      const res = await W.saveEntry(ctx, e, { title: r.title, body: r.body || '', data: r.data || {} }, { allowMerge: false });
      if (!res || res.took) { s.close(); return; }
      s.close();
      ctx.toast(t('wiki.hist.restored'), { type: 'ok' });
      ctx.pushUndo(t('wiki.undo.restore'), () => W.saveEntry(ctx, res, { title: e.title, body: e.body || '', data: e.data || {} }, { allowMerge: false }));
    }
  });
  s.el.addEventListener('change', (ev) => { const r = ev.target.closest('[data-tab]'); if (r) { tab = r.value; draw(); } });
}

// ------------------------------------------------------------ création
async function newEntrySheet(ctx) {
  const { t } = ctx;
  const type0 = W.BASE_TYPES.includes(ctx.ui.type) ? ctx.ui.type : 'npc';
  const v = await ctx.form({
    title: t('wiki.new.title'), ok: t('wiki.new.create'), wide: true,
    intro: `<p class="hint">${ctx.th('wiki.new.intro')}</p>`,
    fields: [
      { id: 'type', label: t('wiki.f.type'), type: 'seg', value: type0, options: W.BASE_TYPES.map((x) => [x, W.typeLabel(x)]), full: true },
      { id: 'title', label: t('wiki.f.title'), required: true, autofocus: true, maxlength: 300, full: true },
      { id: 'summary', label: t('wiki.f.summary'), maxlength: 240, full: true, hint: t('wiki.f.summaryHint') },
      { id: 'body', label: t('wiki.f.body'), type: 'textarea', rows: 5, full: true, hint: t('wiki.edit.mdHint') },
      { id: 'tags', label: t('wiki.f.tags'), maxlength: 400, full: true, hint: t('wiki.f.tagsHint') },
      { id: 'visibility', label: t('wiki.vis.who'), type: 'seg', value: W.newVis(ctx), options: W.newVisOptions(ctx), full: true, hint: t(W.isGm(ctx) ? 'wiki.new.visHintGm' : 'wiki.new.visHint') },
    ],
  });
  if (!v) return;
  const type = W.BASE_TYPES.includes(v.type) ? v.type : 'npc';
  // doublon : une fiche du même type porte déjà ce titre (sans accents ni casse) → l'ouvrir ou y ajouter un témoignage
  const twin = await findSameTitle(ctx, type, v.title);
  if (twin) {
    const pick = await twinSheet(ctx, twin, { canTestify: twin.visibility === 'group' && !!String(v.body || v.summary || '').trim() });
    if (!pick) return;
    if (pick === 'open') { ctx.go(W.entryHref(ctx, twin.id)); return; }
    if (pick === 'testimony') {
      if (!(await W.confirmGroup(ctx))) return;
      const body = String(v.body || v.summary || '').trim();
      await W.createEntry(ctx, { type: 'note', title: titleFrom(body, 120) || twin.title, body, parentId: twin.id, visibility: 'group', data: { kind: 'testimony' } });
      ctx.toast(t('liens.dup.testified', { title: twin.title }), { type: 'ok' });
      ctx.go(W.entryHref(ctx, twin.id));
      return;
    }
  }
  const vis = await W.resolveNewVis(ctx, v.visibility, v.title);
  if (!vis) return;
  const data = {};
  if (v.summary) data.summary = v.summary;
  const tags = parseTags(v.tags);
  if (tags.length) data.tags = tags;
  const res = await ctx.api.post(ctx.path('/entries'), { type, title: v.title, body: v.body || '', data, ...vis }, { queue: false });
  W.afterWrite(ctx);
  ctx.toast(v.visibility === 'group' ? t('wiki.new.published', { title: v.title }) : t('wiki.new.saved', { title: v.title }), { type: 'ok' });
  // 3.0 (VP6) : publiée au groupe, c'est un sceau posé (son, vibration) ; sinon la plume. Puis l'encre sèche (VP20).
  if (v.visibility === 'group') feedback('seal', { sound: 'seal' }); else ctx.play('quill');
  inkFresh(res.id);
  ctx.go(W.entryHref(ctx, res.id));
}

/** Fiche lisible du même type dont le titre est le même (comparaison sans accents, casse ni ponctuation), ou null. */
async function findSameTitle(ctx, type, title) {
  const n = normTitle(title);
  if (!n) return null;
  try {
    const res = await ctx.api.get(ctx.path(`/entries?type=${type}&limit=30&q=${encodeURIComponent(title)}`));
    const list = (res.items || []).filter((x) => normTitle(x.title) === n);
    return list.find((x) => x.visibility === 'group') || list[0] || null;
  } catch (e) { return null; }
}
/** Feuille « Cette fiche existe déjà » : 'open' | 'testimony' | 'dup' | null. */
function twinSheet(ctx, twin, { canTestify }) {
  const { th, icon, esc } = ctx;
  return new Promise((resolve) => {
    const s = ctx.sheet({
      title: `${icon('wkLink')} ${th('liens.dup.title')}`,
      body: `<p class="lead">${th(twin.visibility === 'group' ? 'liens.dup.found' : 'liens.dup.foundMine', { title: twin.title, name: twin.ownerName || '?' })}</p>
        <p class="muted small">${th(canTestify ? 'liens.dup.hint' : twin.visibility === 'group' ? 'liens.dup.hintEmpty' : 'liens.dup.hintMine')}</p>`,
      foot: `<button type="button" class="btn ghost" data-pick="dup">${th('liens.dup.anyway')}</button>
        ${canTestify ? `<button type="button" class="btn" data-pick="testimony">${icon('feather')}<span>${th('liens.dup.testify')}</span></button>` : ''}
        <button type="button" class="btn primary" data-pick="open" autofocus>${icon('eye')}<span>${esc(ctx.t('liens.dup.open'))}</span></button>`,
      onClose: (v) => resolve(typeof v === 'string' ? v : null),
    });
    s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-pick]'); if (b) s.close(b.dataset.pick); });
  });
}

// ------------------------------------------------------------ actions
function currentEntry(ctx) { return ctx.store.get(entryKey(ctx, ctx.route.id)); }
async function trashEntry(ctx, e, { moderate = false } = {}) {
  const ok = await ctx.confirm(moderate ? ctx.t('wiki.moderate.hideQ', { title: e.title, name: e.ownerName || '?' }) : ctx.t('wiki.trash.putQ', { title: e.title }), { danger: true, ok: ctx.t(moderate ? 'wiki.moderate.hide' : 'wiki.trash.put') });
  if (!ok) return;
  // on quitte la page d'abord (elle ne sera plus lisible)
  ctx.go(W.viewHref(ctx, HOME[e.type] && W.hasView(HOME[e.type]) ? HOME[e.type] : 'wiki'));
  await ctx.api.del(entryKey(ctx, e.id), { queue: false });
  W.afterWrite(ctx);
  // 3.0 (UX6) : mettre à la corbeille (ou masquer, pour le MJ) s'annule depuis la pile commune et se rétablit ; le MJ
  // remet une page masquée par la corbeille unique (même droit que le serveur lui donne)
  const back = moderate
    ? async () => { await ctx.api.post(ctx.path(`/trash/${e.id}/restore`), {}, { queue: false }); W.afterWrite(ctx); ctx.store.invalidate(ctx.path('/trash')); }
    : async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); W.afterWrite(ctx); ctx.store.invalidate(ctx.path('/trash')); };
  const again = async () => { await ctx.api.del(entryKey(ctx, e.id), { queue: false }); W.afterWrite(ctx); ctx.store.invalidate(ctx.path('/trash')); };
  ctx.pushUndo(moderate ? ctx.t('wiki.moderate.hidden', { title: e.title }) : ctx.t('wiki.trashed'), back, { redo: again });
  // le bouton « Annuler » du message est posé par la pile commune (core/actions.js) : il retire aussi l'action de la pile
  ctx.toast(moderate ? ctx.t('wiki.moderate.hidden', { title: e.title }) : ctx.t('wiki.trashed'), { type: 'ok' });
}
function setEditorValue(sel, value) {
  const el = document.querySelector(sel);
  if (el) { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }
}

const actions = {
  ...W.SHARED_ACTIONS,
  'wk-new': (el, ctx) => newEntrySheet(ctx),
  'wk-type': (el, ctx) => { ctx.set({ type: el.dataset.v }); document.getElementById('wk-q')?.scrollIntoView?.({ block: 'nearest' }); },
  'wk-sort': (el, ctx) => ctx.set({ sort: el.value }),
  'wk-mtype': (el, ctx) => ctx.set({ type: W.BASE_TYPES.includes(el.value) ? el.value : 'all' }),
  'wk-tag': (el, ctx) => ctx.set({ tag: el.value }),
  'wk-owner': (el, ctx) => ctx.set({ owner: el.value }),
  'wk-recent': (el, ctx) => ctx.set({ recent: !ctx.ui.recent }),
  'wk-clear': (el, ctx) => { ctx.set({ type: 'all', tag: '', owner: '', recent: false, q: '' }); const i = document.getElementById('wk-q'); if (i) i.value = ''; },
  'wk-more': (el, ctx) => ctx.set({ cursors: [...(ctx.ui.cursors || []), el.dataset.next] }),
  'wk-restore': async (el, ctx) => { const r = await ctx.api.post(ctx.path(`/entries/${el.dataset.id}/restore`), {}, { queue: false }); W.afterWrite(ctx); ctx.toast(ctx.t('wiki.restored', { title: r.title || '' }), { type: 'ok' }); },
  'wk-purge': async (el, ctx) => {
    if (!(await ctx.confirm(ctx.t('wiki.purgeQ'), { danger: true, ok: ctx.t('wiki.purge') }))) return;
    await ctx.api.del(ctx.path(`/entries/${el.dataset.id}/purge`), { queue: false });
    W.afterWrite(ctx);
    ctx.toast(ctx.t('wiki.purged'));
  },
  // fiche « objet » : « Donner » (MJ, chantier H)
  'mh-item-give': async (el, ctx) => { const e = currentEntry(ctx); if (e && e.id === el.dataset.id) await giveItem(ctx, e); },
  // page
  'wk-edit': (el, ctx) => {
    const e = currentEntry(ctx); if (!e) return;
    ctx.ui.editError = '';
    ctx.set({ edit: { id: e.id, base: pickBase(e), preview: false } });
    app.renderNow();
    document.getElementById('wk-body')?.focus();
    // quitter l'écran (bouton retour, lien) avec une modification non enregistrée : on demande d'abord
    const base = ctx.ui.edit.base;
    const dirty = () => {
      const title = document.getElementById('f-title')?.value;
      const titre = title != null && title !== base.title;
      // à plusieurs en direct : le texte est déjà parti (enregistré par le serveur) ; le titre ne part qu'à « Terminer »
      if (ctx.ui.edit?.co) return titre;
      const body = document.getElementById('wk-body')?.value ?? ctx.ui.edit?.draft;
      return !!ctx.ui.edit && ((body != null && body !== base.body) || titre);
    };
    setLeaveGuard(() => !dirty(), async () => {
      const leave = await ctx.confirm(ctx.t('wiki.edit.discardQ'), { danger: true, ok: ctx.t('wiki.edit.discard') });
      if (leave) ctx.ui.edit = null;
      return leave;
    });
    demarrerCo(ctx, e);
  },
  'wk-cancel': async (el, ctx) => {
    const ed = ctx.ui.edit; if (!ed) return;
    // à plusieurs en direct : « Terminer » enregistre (le texte des autres ne s'annule pas) ; Ctrl+Z ensuite défait ma séance
    if (ed.co) { await terminerCo(ctx, ed, null); return; }
    const body = document.getElementById('wk-body')?.value;
    const title = document.getElementById('f-title')?.value;
    if ((body != null && body !== ed.base.body) || (title != null && title !== ed.base.title)) {
      if (!(await ctx.confirm(ctx.t('wiki.edit.discardQ'), { danger: true, ok: ctx.t('wiki.edit.discard') }))) return;
    }
    ctx.ui.editError = '';
    setLeaveGuard(null);
    ctx.set({ edit: null });
  },
  'wk-preview': (el, ctx) => {
    const ed = ctx.ui.edit; if (!ed) return;
    const ta = document.getElementById('wk-body');
    ed.draft = ta ? ta.value : ed.base.body;
    ed.preview = !ed.preview;
    ctx.render();
  },
  'wk-insert-link': async (el, ctx) => {
    const ta = document.getElementById('wk-body');
    const pos = ta ? [ta.selectionStart, ta.selectionEnd] : [null, null];
    const picked = await W.pickEntry(ctx, { exclude: [ctx.route.id] });
    if (!picked || !ta) return;
    const r = insertAt(ta.value, pos[0], pos[1], `[[entry:${picked.id}|${String(picked.title || '').replace(/[[\]|]/g, '')}]]`);
    ta.value = r.value; ta.focus(); ta.setSelectionRange(r.caret, r.caret);
  },
  'wk-history': (el, ctx) => { const e = currentEntry(ctx); if (e) return openHistory(ctx, e); },
  // 4.2 (contenu-bilingue) : feuille « Traduction », bascule original ↔ traduction
  'wk-trad': (el, ctx) => { const e = currentEntry(ctx); if (e) return tradSheet(ctx, e); },
  'wk-trad-voir': (el, ctx) => { const e = currentEntry(ctx); if (e && e.id === el.dataset.id) { basculer(ctx, e); ctx.render(); } },
  'wk-link-add': async (el, ctx) => {
    const e = currentEntry(ctx); if (!e) return;
    const picked = await W.pickEntry(ctx, { title: ctx.t('wiki.links.add'), exclude: [e.id, ...(e.links || []).map((x) => x.id)] });
    if (!picked) return;
    await ctx.api.post(ctx.path(`/entries/${e.id}/links`), { to: picked.id, kind: 'related' }, { queue: false });
    W.afterWrite(ctx);
    ctx.toast(ctx.t('wiki.links.added', { title: picked.title }), { type: 'ok' });
  },
  'wk-link-del': async (el, ctx) => {
    const e = currentEntry(ctx); if (!e) return;
    const to = el.dataset.id;
    await ctx.api.del(ctx.path(`/entries/${e.id}/links/${to}?kind=related`), { queue: false });
    W.afterWrite(ctx);
    ctx.pushUndo(ctx.t('wiki.undo.link'), async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/links`), { to, kind: 'related' }, { queue: false }); W.afterWrite(ctx); });
    ctx.toast(ctx.t('wiki.links.removed'));
  },
  'wk-copy-cite': (el, ctx) => { const e = currentEntry(ctx); if (e) copy(`[[entry:${e.id}|${String(e.title || '').replace(/[[\]|]/g, '')}]]`); },
  'wk-trash': (el, ctx) => { const e = currentEntry(ctx); if (e) return trashEntry(ctx, e); },
  'wk-hide': (el, ctx) => { const e = currentEntry(ctx); if (e) return trashEntry(ctx, e, { moderate: true }); },
  'wk-portrait': async (el, ctx) => {
    const e = currentEntry(ctx); const file = el.files?.[0];
    if (!e || !file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('name', file.name);
    fd.append('visibility', e.visibility === 'group' ? 'group' : e.visibility === 'gm' ? 'gm' : 'private');
    ctx.toast(ctx.t('wiki.portrait.uploading'));
    const a = await ctx.api.post(ctx.path('/assets'), fd, { queue: false });
    el.value = '';
    const saved = await W.mutateData(ctx, e, (d) => ({ ...d, portrait: a.id }));
    ctx.toast(ctx.t('wiki.portrait.saved'), { type: 'ok' });
    // décrire l'image tout de suite (texte alternatif, crédit, source) : « Annuler » pour plus tard
    if (saved?.id) await creditSheet(ctx, saved);
  },
  'wk-credit': (el, ctx) => { const e = currentEntry(ctx); if (e) return creditSheet(ctx, e); },
  'wk-srd-show': (el, ctx) => { const e = currentEntry(ctx); if (e) ctx.set({ srdOpen: ctx.ui.srdOpen === e.id ? null : e.id }); },
  'wk-srd-pick': async (el, ctx) => {
    const e = currentEntry(ctx); if (!e) return;
    const id = await pickMonster(ctx, srdMonsterId(e.data) ? '' : e.title);
    if (!id) return;
    await W.mutateData(ctx, e, (d) => ({ ...d, srd: { kind: 'monstre', id } }));
    ctx.toast(ctx.t('reg.srd.linked'), { type: 'ok' });
  },
  'wk-srd-del': async (el, ctx) => {
    const e = currentEntry(ctx); if (!e) return;
    const prev = e.data?.srd;
    const res = await W.mutateData(ctx, e, (d) => { delete d.srd; delete d.srdShown; return d; });
    ctx.pushUndo(ctx.t('reg.srd.unlinked'), () => W.mutateData(ctx, res, (d) => ({ ...d, srd: prev })));
    ctx.toast(ctx.t('reg.srd.unlinked'));
  },
  'wk-srd-reveal': async (el, ctx) => {
    const e = currentEntry(ctx); if (!e || !W.isGm(ctx)) return;
    const on = !!el.checked;
    await W.mutateData(ctx, e, (d) => { if (on) d.srdShown = true; else delete d.srdShown; return d; });
    // geste « créature découverte » : la fiche ouverte du MJ le joue, comme celle des joueurs qui la voient paraître
    if (on) { W.srdRevele(ctx, srdMonsterId(e.data)); ctx.render?.(); }
    ctx.toast(ctx.t(on ? 'reg.srd.revealed' : 'reg.srd.unrevealed'), { type: 'ok' });
  },
  'wk-portrait-del': async (el, ctx) => {
    const e = currentEntry(ctx); if (!e) return;
    const prev = e.data?.portrait;
    const res = await W.mutateData(ctx, e, (d) => { delete d.portrait; return d; });
    ctx.pushUndo(ctx.t('wiki.undo.portrait'), () => W.mutateData(ctx, res, (d) => ({ ...d, portrait: prev })));
  },
  'wk-comment-del': async (el, ctx) => {
    if (!(await ctx.confirm(ctx.t('wiki.comment.deleteQ'), { danger: true, ok: ctx.t('wiki.delete') }))) return;
    await ctx.api.del(ctx.path(`/comments/${el.dataset.id}`), { queue: false });
    W.afterWrite(ctx);
  },
};

// ------------------------------------------------------------ 3.1 (BK8) : à plusieurs en direct
/** Branche l'édition à plusieurs sur la zone de texte ouverte (rien en démo, sans droit d'écriture, ou si le serveur refuse). */
async function demarrerCo(ctx, e) {
  if (!e.canWrite) return;
  const ta = document.getElementById('wk-body');
  if (!ta) return;
  const ctl = await coediter(ctx, e, { ta, calque: document.getElementById('cw-calque'), barre: document.getElementById('cw-bar'), surFin: (raison) => finCo(ctx, e.id, raison) });
  if (!ctl) return;
  const ed = ctx.ui.edit;
  if (!ed || ed.id !== e.id || !ta.isConnected) { ctl.quitter(); return; }
  ed.co = ctl;
  ctx.render();
}
/** La session s'est arrêtée d'elle-même : écran quitté, entrée supprimée, droits retirés. */
function finCo(ctx, id, raison) {
  const ed = ctx.ui.edit;
  if (!ed || ed.id !== id) return;
  ed.co = null;
  if (raison === 'route') { ctx.ui.edit = null; return; }
  if (raison === 'gone' || raison === 'not_found') { setLeaveGuard(null); ctx.set({ edit: null }); ctx.toast(ctx.t('rwd.co.gone'), { type: 'warn' }); return; }
  // droits retirés, autre erreur : l'éditeur classique reprend (enregistrer repasse par le contrôle de version)
  ctx.toast(ctx.t('rwd.co.lost'), { type: 'warn', ms: 8000 });
  ctx.render();
}
/**
 * Terminer (ou Enregistrer) à plusieurs : ce qui attend part, le serveur enregistre le texte ; titre et données changés
 * passent ensuite par l'enregistrement classique (contrôle de version). Annuler (UX6) défait ma séance d'écriture en
 * gardant ce que les autres ont écrit depuis (fusion à trois voies).
 */
async function terminerCo(ctx, ed, champs) {
  const before = ed.base;
  ctx.set({ saving: true, editError: '' });
  const r = await ed.co.quitter();
  if (!r.ok) { ctx.set({ saving: false, editError: ctx.t('rwd.co.saveOffline') }); return; }
  ed.co = null;
  let res;
  try {
    res = await ctx.api.get(entryKey(ctx, before.id));
    // titre et champs : seulement ce que J'AI changé depuis l'ouverture (un titre ou un champ changé entre-temps par un
    // autre reste le sien), fusionné champ par champ avec la version du serveur
    const titre = champs && champs.title !== before.title ? champs.title : res.title;
    const data = champs ? mergeData(before.data || {}, champs.data, res.data || {}) : res.data;
    if (champs && (titre !== res.title || JSON.stringify(data) !== JSON.stringify(res.data || {}))) res = await W.saveEntry(ctx, res, { title: titre, body: res.body || '', data });
  } catch (e) {
    ctx.set({ saving: false, editError: e.offline ? ctx.t('wiki.edit.offline') : e.message });
    return;
  }
  ctx.ui.saving = false;
  setLeaveGuard(null);
  if (!res || res.merge || res.took) { ctx.set({ edit: null }); W.afterWrite(ctx); return; }
  ctx.set({ edit: null });
  W.afterWrite(ctx);
  inkFresh(res.id || before.id);
  ctx.toast(ctx.t('wiki.saved'), { type: 'ok' });
  ctx.play('quill');
  if ((res.body || '') === before.body && res.title === before.title) return;
  const fresh = async () => (await ctx.api.get(entryKey(ctx, res.id)).catch(() => null)) || res;
  const after = { title: res.title, body: res.body || '', data: res.data };
  ctx.pushUndo(ctx.t('wiki.undo.edit', { title: res.title }), async () => { const cur = await fresh(); return W.saveEntry(ctx, cur, { title: before.title, body: fusionner(after.body, before.body, cur.body || ''), data: before.data }, { allowMerge: false }); },
    { redo: async () => { const cur = await fresh(); return W.saveEntry(ctx, cur, { title: after.title, body: fusionner(before.body, after.body, cur.body || ''), data: after.data }, { allowMerge: false }); } });
}

const forms = {
  'wk-save': async (form, ctx) => {
    const ed = ctx.ui.edit; if (!ed) return;
    const title = String(form.querySelector('[name="title"]')?.value || '').trim();
    const ta = form.querySelector('[name="body"]');
    const body = ta ? ta.value : ed.base.body;
    if (!title) { ctx.set({ editError: ctx.t('ui.required', { label: ctx.t('wiki.f.title') }) }); form.querySelector('[name="title"]')?.focus(); return; }
    if (hasConflictMarkers(body) && !(await ctx.confirm(ctx.t('wiki.merge.markersQ'), { ok: ctx.t('ui.save') }))) { ta?.focus(); return; }
    const data = readFields(form, ed.base);
    const before = ed.base;
    if (ed.co) { await terminerCo(ctx, ed, { title, data }); return; }
    ctx.set({ saving: true, editError: '' });
    let res;
    try {
      res = await W.saveEntry(ctx, before, { title, body, data });
    } catch (e) {
      // 3.2 (lot 10, UX10) : sans réseau, la modification attend dans la file d'envoi (version de départ gardée : un
      // conflit au retour montrera les deux versions) ; l'écran montre déjà le nouveau texte
      if (e.offline) {
        W.saveEntryOffline(ctx, before, { title, body, data });
        setLeaveGuard(null);
        ctx.ui.saving = false;
        ctx.set({ edit: null });
        ctx.toast(ctx.t('nc.q.savedOffline'), { type: 'warn' });
        return;
      }
      ctx.set({ saving: false, editError: e.message });
      return;
    }
    ctx.ui.saving = false;
    if (!res) { ctx.render(); return; } // feuille de conflit refermée : on continue d'écrire
    if (res.merge) {
      ctx.ui.edit = { id: before.id, base: { ...pickBase(res.merge.base), data: res.merge.data, title: res.merge.title }, preview: false };
      app.renderNow();
      setEditorValue('#wk-body', res.merge.body);
      setEditorValue('#f-title', res.merge.title);
      ctx.toast(ctx.t('wiki.merge.todo', { n: res.merge.conflicts }), { type: 'warn', ms: 9000 });
      document.getElementById('wk-body')?.focus();
      return;
    }
    setLeaveGuard(null);
    if (res.took) { ctx.set({ edit: null }); ctx.toast(ctx.t('wiki.conflict.tookTheirs')); return; }
    ctx.set({ edit: null });
    inkFresh(res.id || before.id); // 3.0 (VP20) : l'encre de la page enregistrée sèche sous les yeux
    ctx.toast(ctx.t('wiki.saved'), { type: 'ok' });
    ctx.play('quill');
    // 3.0 (UX6) : annuler remet la version d'avant, rétablir celle-ci (chaque fois sur la version actuelle du serveur)
    const fresh = async () => (await ctx.api.get(entryKey(ctx, res.id)).catch(() => null)) || res;
    const after = { title: res.title, body: res.body, data: res.data };
    ctx.pushUndo(ctx.t('wiki.undo.edit', { title }), async () => W.saveEntry(ctx, await fresh(), { title: before.title, body: before.body, data: before.data }, { allowMerge: false }),
      { redo: async () => W.saveEntry(ctx, await fresh(), after, { allowMerge: false }) });
  },
  'wk-testi-add': async (form, ctx, values) => {
    const e = currentEntry(ctx); if (!e) return;
    const body = String(values.body || '').trim();
    if (!body) { form.querySelector('textarea')?.focus(); return; }
    if (!(await W.confirmGroup(ctx))) return;
    form.reset();
    await W.createEntry(ctx, { type: 'note', title: titleFrom(body, 120), body, parentId: e.id, visibility: 'group', data: { kind: 'testimony' } });
    ctx.toast(ctx.t('wiki.testi.saved'), { type: 'ok' });
    ctx.play('ok');
  },
  'wk-comment-add': async (form, ctx, values) => {
    const e = currentEntry(ctx); if (!e) return;
    const body = String(values.body || '').trim();
    if (!body) { form.querySelector('textarea')?.focus(); return; }
    form.reset();
    const res = await ctx.api.post(ctx.path(`/entries/${e.id}/comments`), { body }, { label: 'wiki' });
    if (res.queued) ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' });
    W.afterWrite(ctx);
  },
};

const keys = {
  /** Dans l'éditeur : Ctrl+Entrée enregistre, Échap annule. */
  'wk-edit': (ev, el, ctx) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { el.form?.requestSubmit(); return true; }
    if (ev.key === 'Escape') { actions['wk-cancel'](el, ctx); return true; }
    return false;
  },
};

// ------------------------------------------------------------ maître-détail (3.0, UX3 au PC, UX4 à la tablette)
/**
 * Liste de la base commune à gauche d'une entrée ouverte : recherche et type (mêmes réglages que l'index, gardés d'une
 * entrée à l'autre), entrée sélectionnée marquée (aria-current). Un lien de la liste change l'adresse
 * (#/c/<cid>/wiki/<id>) : le retour du navigateur ramène à l'entrée précédente, le lien « retour » de l'entrée à l'index.
 */
function masterHtml(ctx, selId) {
  const { th, esc, icon, t } = ctx;
  syncParams(ctx);
  const u = ctx.ui;
  const type = u.type || 'all';
  const base = baseKey(ctx);
  const first = ctx.use(base);
  const items = rememberTitles(first.data?.items || []);
  const q = String(u.q || '').trim();
  const flavor = `theme.${ctx.theme}.base`;
  const title = has(flavor) ? t(flavor) : t('nav.wiki');
  const tools = `<div class="wk-mtools" data-key="mtools">
      <div class="wk-search"><label class="sr" for="wk-mq">${th('wiki.search.label')}</label>${icon('search')}<input id="wk-mq" type="search" data-bind="q" value="${esc(u.q || '')}" placeholder="${th('wiki.search.placeholder')}" autocomplete="off" enterkeyhint="search"></div>
      <label class="wk-sel"><span>${th('wiki.filter.type')}</span><select data-a="wk-mtype"><option value="all"${type === 'all' ? ' selected' : ''}>${th('wiki.all')}</option>${W.BASE_TYPES.map((x) => `<option value="${x}"${type === x ? ' selected' : ''}>${esc(W.typesLabel(x))}</option>`).join('')}</select></label></div>`;
  let list;
  if (first.loading) list = W.skel(4);
  else if (first.error) list = W.errHtml(ctx, first.error, base);
  else if (!items.length) list = `<p class="muted small wk-mempty">${th(u.tag || u.owner || u.recent || q || type !== 'all' ? 'wiki.empty.filtered' : 'wiki.empty')}</p>`;
  else {
    list = `<ul class="wk-mlist" data-key="mlist">${items.map((e) => {
      const on = e.id === selId;
      return `<li data-key="m-${esc(e.id)}"><a class="wk-mitem${on ? ' on' : ''}" href="${esc(W.entryHref(ctx, e.id))}"${on ? ' aria-current="page"' : ''}>${W.portraitHtml(ctx, e)}<span class="wk-mitem-b"><span class="wk-mitem-t"${attrLangue(ctx, e)}>${markHtml(esc(titreLu(ctx, e) || t('wiki.untitled')), q)}</span><span class="wk-mitem-s">${esc(W.typeLabel(e.type))}</span></span></a></li>`;
    }).join('')}</ul>${first.data?.next ? `<p class="small muted wk-mmore">${th('wiki.count', { n: items.length })}+ · <a href="${esc(W.viewHref(ctx, 'wiki'))}">${th('wiki.seeAll')}</a></p>` : ''}`;
  }
  return `<aside class="card wk-master" data-key="master" data-nav-keep aria-labelledby="wk-mh"><div class="wk-master-h"><h2 id="wk-mh">${icon('wkBase')}<span>${esc(title)}</span></h2>${first.data ? `<span class="pill line">${items.length}${first.data?.next ? '+' : ''}</span>` : ''}</div>${tools}<div class="wk-master-l" data-key="mbody">${list}</div></aside>`;
}
/** Entrée ouverte avec la liste à côté ; la liste ramène l'entrée sélectionnée en vue quand elle change. */
function splitView(ctx, id) {
  const page = pageView(ctx, id);
  if (ctx.ui._mSel !== id) {
    ctx.ui._mSel = id;
    requestAnimationFrame(() => document.querySelector('.wk-master .wk-mitem[aria-current]')?.scrollIntoView?.({ block: 'nearest' }));
  }
  // focus resté dans la liste : le lecteur d'écran dit quelle entrée s'est ouverte à côté
  const e = ctx.store.get(entryKey(ctx, id));
  if (e && ctx.ui._mSaid !== id) {
    ctx.ui._mSaid = id;
    setTimeout(() => { if (document.activeElement?.closest?.('.wk-master')) ctx.announce(e.title || ''); }, 0);
  }
  return `<div class="wk-md" data-key="wk-md">${masterHtml(ctx, id)}<div class="wk-detail" data-key="detail">${page}</div></div>`;
}

/** Rendu commun (vue « wiki » et route générique « e »). */
export function renderWiki(ctx) {
  if (ctx.route.id) return wikiSplit(tier(), ctx.view?.id) && ctx.ui.edit?.id !== ctx.route.id ? splitView(ctx, ctx.route.id) : pageView(ctx, ctx.route.id);
  // 3.0 (UX6) : l'ancienne corbeille du wiki mène à la corbeille unique de la campagne (views/corbeille.js)
  if (ctx.route.params.get('trash')) {
    setTimeout(() => go(W.viewHref(ctx, 'corbeille'), { replace: true }), 0);
    return W.skelCards(1);
  }
  return indexView(ctx);
}

// 3.0 (lot 3, UX5) : menu contextuel d'une carte de la liste (appui long, clic droit, touche Menu) : « Publier au groupe »
// pour une page à soi qui ne l'est pas encore ; ouvrir, ouvrir à côté, autre fenêtre, copier le lien viennent de core/gestes.js
function menu(el, ctx) {
  const id = /^e-(.+)$/.exec(el?.dataset?.key || '')?.[1];
  if (!id || ctx.role === 'guest' || !el.closest('.wk-cards')) return [];
  const base = baseKey(ctx);
  const keys = [base, ...(ctx.ui.cursors || []).map((c) => `${base}&cursor=${encodeURIComponent(c)}`)];
  const e = keys.flatMap((k) => ctx.store.get(k)?.items || []).find((x) => x.id === id);
  if (!e || !e.mine || e.visibility === 'group') return [];
  return [{ label: ctx.t('gp.wiki.publish'), icon: 'users', run: () => W.publishToGroup(ctx, e) }];
}

export const wikiActions = actions;
export const wikiForms = forms;
export const wikiKeys = keys;
/** Fil d'Ariane (3.0, UX2) : le titre de l'entrée ouverte, une fois chargée. */
export const wikiCrumb = (ctx) => { const e = currentEntry(ctx); return e ? titreLu(ctx, e) || null : null; };

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'wiki', title: 'nav.wiki', icon: 'wkBase', nav: true, order: 20 };
export default {
  ...lazy,
  render: renderWiki,
  crumb: wikiCrumb,
  actions, forms, keys, menu,
};
