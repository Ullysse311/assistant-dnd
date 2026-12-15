/* Outils de sécurité à la table (2.3, lot « Soirée de jeu », M4). Fichier « _ » : pas une vue.
   - Réglages → « Sécurité de la table » : mes lignes (à ne jamais voir en jeu) et mes voiles (hors champ seulement),
     privés ; la synthèse sans nom de la table ; pour le MJ, les bilans de fin de séance (totaux et mots, mélangés).
   - Mode Soirée : la carte X (« Carte X ») prévient le MJ sans dire qui, et peut mettre la soirée en pause.
   - Bandeau du MJ « Carte X » (partout dans la campagne) jusqu'à « Vu ».
   - 4.2.1 : campagne tenue par les joueurs (personne n'y a le rôle MJ) : la carte X prévient toute la table, chaque
     joueur voit le bandeau (et peut le marquer « Vu ») ; les organisateurs lisent les retours de fin de session.
   - « Ce soir », après une séance : le bilan anonyme (bien / mitigé / mal à l'aise, un mot facultatif).
   Serveur : services/safety.js (GET/PUT /safety, POST /safety/x, /safety/x/seen, /safety/feedback). */
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { sheet, toast, announce } from '../core/dom.js';
import { play } from '../core/sound.js';
import { userPrefs } from '../core/prefs.js';
import { esc, ls } from '../core/util.js';
import { app } from '../core/app.js';
import { href } from '../core/router.js';
import { SAFETY_LIMITS, SAFETY_TOPICS, MOODS, topicKey } from '../../../shared/safety.js';

export const safetyKey = (cid) => `/api/campaigns/${cid}/safety`;
const MOOD_ICON = { good: 'heart', mixed: 'hourglass', uneasy: 'eyeoff' };
const LATER_KEY = 'gdg.safe.later';

/** Libellé d'un sujet : suggestion (« #clé ») dans ma langue, sinon le texte libre. */
export const topicLabel = (s) => (String(s).startsWith('#') ? t('safe.topic.' + String(s).slice(1)) : String(s));

/** 4.2.1 : campagne tenue par les joueurs (le serveur décide : geste `carteX`, `retours` de shared/tenue.js). */
const entreJoueurs = (ctx) => !!ctx.campaign?.tenue?.joueurs;
const litRetours = (ctx) => ctx.role === 'gm' || (ctx.role === 'player' && !!ctx.campaign?.tenue?.organise);

function useSafety(ctx) {
  if (!ctx.cid || ctx.role === 'guest') return null;
  return ctx.use(safetyKey(ctx.cid));
}

// ------------------------------------------------------------ Réglages → Sécurité de la table
/** État de chaque sujet (suggestions puis textes libres) d'après mes deux listes : none | veil | line. */
function rowsOf(mine) {
  const state = new Map();
  for (const s of mine?.veils || []) state.set(topicKey(s), { text: s, v: 'veil' });
  for (const s of mine?.lines || []) state.set(topicKey(s), { text: s, v: 'line' });
  const rows = SAFETY_TOPICS.map((k) => ({ text: '#' + k, v: state.get('#' + k)?.v || 'none', custom: false }));
  for (const [k, x] of state) if (!k.startsWith('#')) rows.push({ text: x.text, v: x.v, custom: true });
  return rows;
}
const chipsHtml = (items) => items.map((x) => `<li class="chip esp-sm safe-chip" data-key="sc-${esc(topicKey(x.text))}"><span>${esc(topicLabel(x.text))}${x.n > 1 ? ` <b>×${x.n}</b>` : ''}</span></li>`).join('');

/** Synthèse sans nom de la table (lue par tous les membres). */
export function tableHtml(ctx, table) {
  if (!table || (!table.lines.length && !table.veils.length)) return `<p class="muted small">${th('safe.table.empty')}</p>`;
  return `<p class="small muted">${th('safe.table.members', { n: table.members })}</p>
    ${table.lines.length ? `<h4 class="safe-h4">${icon('x')} ${th('safe.lines')}</h4><ul class="safe-chips" aria-label="${th('safe.lines')}">${chipsHtml(table.lines)}</ul>` : ''}
    ${table.veils.length ? `<h4 class="safe-h4">${icon('eyeoff')} ${th('safe.veils')}</h4><ul class="safe-chips" aria-label="${th('safe.veils')}">${chipsHtml(table.veils)}</ul>` : ''}`;
}

function feedbackHtml(ctx, list) {
  if (!list?.length) return `<p class="muted small">${th('safe.fb.none')}</p>`;
  return `<ul class="list safe-fb">${list.map((s) => `<li data-key="fb-${esc(s.sessionId)}"><div class="grow"><span class="t">${esc(s.title)}</span> <span class="s">· ${esc(ctx.fmtDate(s.endedAt + 'T12:00:00', 'long'))}</span>
    ${s.counts ? `<p class="safe-counts">${MOODS.map((m) => `<span class="pill${m === 'uneasy' && s.counts[m] ? ' bad' : m === 'good' ? ' ok' : ''}">${icon(MOOD_ICON[m])} ${th('safe.count', { mood: t('safe.mood.' + m), n: s.counts[m] })}</span>`).join(' ')}</p>
      ${s.notes.length ? `<ul class="safe-notes">${s.notes.map((n, i) => `<li data-key="n${i}">${th('safe.quote', { t: n })}</li>`).join('')}</ul>` : ''}`
    : `<p class="small muted">${th('safe.fb.tooFew', { n: s.total, min: s.minShown })}</p>`}</div></li>`).join('')}</ul>`;
}

/** Corps de la section « Sécurité de la table » des Réglages. */
export function securiteSection(ctx) {
  const q = useSafety(ctx);
  if (!q) return '';
  if (q.loading && !q.data) return `<p class="muted">${th('safe.loading')}</p>`;
  const d = q.data || {};
  const rows = rowsOf(d.mine);
  const seg = (r, i) => `<span class="seg safe-seg" role="radiogroup" aria-label="${esc(topicLabel(r.text))}">${['none', 'veil', 'line'].map((v) => `<label><input type="radio" name="safe-${i}" value="${v}" data-a="safe-set" data-topic="${esc(r.text)}"${r.v === v ? ' checked' : ''}><span>${th('safe.v.' + v)}</span></label>`).join('')}</span>`;
  const mine = `<ul class="list safe-rows" data-key="safe-rows">${rows.map((r, i) => `<li class="safe-row${r.v !== 'none' ? ' on' : ''}" data-key="sr-${esc(topicKey(r.text))}"><span class="grow">${esc(topicLabel(r.text))}</span>${seg(r, i)}</li>`).join('')}</ul>
    <div class="row safe-add" data-key="safe-add"><label class="sr" for="safe-new">${th('safe.add.label')}</label><input id="safe-new" type="text" maxlength="${SAFETY_LIMITS.text}" placeholder="${th('safe.add.ph')}" autocomplete="off">
      <button type="button" class="btn" data-a="safe-add" data-v="veil">${icon('eyeoff')}<span>${th('safe.add.veil')}</span></button>
      <button type="button" class="btn" data-a="safe-add" data-v="line">${icon('x')}<span>${th('safe.add.line')}</span></button></div>`;
  const gm = litRetours(ctx) ? `<div class="sec" data-key="safe-fb"><h3>${th('safe.fb.title')}</h3><p class="hint">${th('safe.fb.hint')}</p>${feedbackHtml(ctx, d.feedback)}</div>` : '';
  const mineSec = `<div class="sec" data-key="safe-mine"><h3>${th('safe.mine')}</h3><p class="hint">${th('safe.mineHint')}</p>${mine}</div>`;
  const tableSec = `<div class="sec" data-key="safe-table"><h3>${th('safe.table.title')}</h3>${tableHtml(ctx, d.table)}</div>`;
  const xSec = `<div class="sec" data-key="safe-x"><h3>${th('safe.x.title')}</h3><p class="hint">${th(ctx.role === 'gm' ? 'safe.x.hintGm' : entreJoueurs(ctx) ? 'safe.x.hintTable' : 'safe.x.hint')}</p></div>`;
  // le MJ lit d'abord la table et les bilans ; un joueur commence par ses propres listes (un organisateur : puis les bilans)
  return `<p class="hint">${th('safe.intro')}</p>${ctx.role === 'gm' ? tableSec + gm + xSec + mineSec : mineSec + tableSec + gm + xSec}`;
}

async function saveMine(ctx, lines, veils) {
  const cid = ctx.cid;
  const res = await api.put(safetyKey(cid), { lines, veils }, { queue: false });
  store.set(safetyKey(cid), res);
  return res;
}
/** Change l'état d'un sujet dans mes listes (none le retire). */
async function setTopic(ctx, text, v) {
  const cur = store.get(safetyKey(ctx.cid))?.mine || { lines: [], veils: [] };
  const k = topicKey(text);
  const lines = cur.lines.filter((s) => topicKey(s) !== k);
  const veils = cur.veils.filter((s) => topicKey(s) !== k);
  if (v === 'line') lines.push(text);
  if (v === 'veil') veils.push(text);
  if (lines.length > SAFETY_LIMITS.items || veils.length > SAFETY_LIMITS.items) { toast(t('safe.tooMany', { n: SAFETY_LIMITS.items }), { type: 'warn' }); app.render(); return; }
  await saveMine(ctx, lines, veils);
  toast(t('safe.saved'), { type: 'ok', ms: 2500 });
}

// ------------------------------------------------------------ carte X (mode Soirée)
/** Bouton « Carte X » du mode Soirée (membres présents, hors MJ et invités). */
export function xCardButton(ctx) {
  if (!ctx.cid || ctx.role !== 'player') return '';
  return `<button type="button" class="btn sm safe-xbtn" data-a="safe-x" title="${th(entreJoueurs(ctx) ? 'safe.x.btnHintTable' : 'safe.x.btnHint')}">${icon('x')}<span>${th('safe.x.btn')}</span></button>`;
}
function openXCard(ctx) {
  const tbl = entreJoueurs(ctx);
  const s = sheet({
    title: th('safe.x.title'),
    cls: 'safe-xsheet',
    body: `<p>${th(tbl ? 'safe.x.sheetTextTable' : 'safe.x.sheetText')}</p>
      <div class="safe-xacts"><button type="button" class="btn primary lg" data-safe-x="1">${icon('x')}<span>${th(tbl ? 'safe.x.sendTable' : 'safe.x.send')}</span></button>
      <button type="button" class="btn lg" data-safe-x="2">${icon('clock')}<span>${th(tbl ? 'safe.x.sendPauseTable' : 'safe.x.sendPause')}</span></button></div>
      <p class="small muted">${th(tbl ? 'safe.x.privateTable' : 'safe.x.private')}</p>`,
    onMount: (api2) => {
      api2.el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-safe-x]');
        if (!b) return;
        for (const x of api2.el.querySelectorAll('[data-safe-x]')) x.disabled = true;
        try {
          const r = await api.post(`${safetyKey(ctx.cid)}/x`, { pause: b.dataset.safeX === '2' }, { queue: false });
          api2.close(true);
          toast(t(r.paused ? (tbl ? 'safe.x.sentPausedTable' : 'safe.x.sentPaused') : tbl ? 'safe.x.sentTable' : 'safe.x.sent'), { type: 'ok', ms: 8000 });
        } catch (err) {
          for (const x of api2.el.querySelectorAll('[data-safe-x]')) x.disabled = false;
          toast(err.status === 429 ? err.message : t('app.actionError', { msg: err.message }), { type: err.status === 429 ? 'ok' : 'error' });
          if (err.status === 429) api2.close(true);
        }
      });
    },
  });
  return s;
}

/** Bandeau du MJ « Carte X » : quelqu'un à la table a touché la carte X (sans dire qui), jusqu'à « Vu ». 4.2.1 : celui de
 *  chaque joueur dans une campagne tenue par les joueurs. */
export function xBanner(ctx) {
  const tbl = ctx.role === 'player' && entreJoueurs(ctx);
  if ((ctx.role !== 'gm' && !tbl) || !ctx.cid) return '';
  const x = ctx.use(safetyKey(ctx.cid)).data?.x;
  if (!x) return '';
  const txt = tbl ? (x.n > 1 ? 'safe.x.bannerNTable' : 'safe.x.banner1Table') : x.n > 1 ? 'safe.x.bannerN' : 'safe.x.banner1';
  return `<section class="tb-turn safe-xbar" data-key="safe-x" role="alert" aria-labelledby="safe-x-t">
    <div class="tb-txt">${icon('x')}<b id="safe-x-t">${th('safe.x.banner')}</b><span>${th(txt, { n: x.n, t: ctx.fmtDate(x.at, 'time') })}</span></div>
    <div class="tb-acts"><button type="button" class="btn tb-btn tb-main" data-a="safe-x-seen">${icon('check')}<span>${th('safe.x.seen')}</span></button></div></section>`;
}

// ------------------------------------------------------------ bilan de fin de séance (« Ce soir »)
/** Carte « Comment s'est passée la séance ? » pour un joueur présent à la dernière séance (3 jours). */
export function feedbackAskHtml(ctx) {
  const q = useSafety(ctx);
  const ask = q?.data?.ask;
  if (!ask || ctx.role !== 'player' || ls.get(LATER_KEY, null) === ask.sessionId) return '';
  const mood = ctx.ui.safeMood;
  return `<section class="card sv-card safe-ask" data-key="safe-ask" aria-labelledby="safe-ask-h"><div class="card-h"><h2 id="safe-ask-h">${icon('shield')}<span>${th('safe.ask.title', { title: ask.title })}</span></h2></div>
    <div class="safe-moods" role="radiogroup" aria-label="${th('safe.ask.title', { title: ask.title })}">${MOODS.map((m) => `<label class="safe-mood" data-key="sm-${m}"><input type="radio" name="safe-mood" value="${m}" data-a="safe-mood"${mood === m ? ' checked' : ''}><span>${icon(MOOD_ICON[m])}<b>${th('safe.mood.' + m)}</b></span></label>`).join('')}</div>
    <label class="field"><span>${th(entreJoueurs(ctx) ? 'safe.ask.noteTable' : 'safe.ask.note')}</span><textarea id="safe-note" rows="2" maxlength="${SAFETY_LIMITS.note}" placeholder="${th('safe.ask.notePh')}" data-keep="1"></textarea></label>
    <p class="small muted">${th(entreJoueurs(ctx) ? 'safe.ask.privateTable' : 'safe.ask.private')}</p>
    <div class="row"><button type="button" class="btn primary" data-a="safe-fb" data-session="${esc(ask.sessionId)}"${mood ? '' : ' disabled'}>${icon('send')}<span>${th('safe.ask.send')}</span></button>
      <button type="button" class="btn ghost" data-a="safe-later" data-session="${esc(ask.sessionId)}">${th('safe.ask.later')}</button></div></section>`;
}

// ------------------------------------------------------------ actions
registerGlobalActions({
  'safe-set': async (el, ctx) => { await setTopic(ctx, el.dataset.topic, el.value); },
  'safe-add': async (el, ctx) => {
    const input = document.getElementById('safe-new');
    const text = String(input?.value || '').replace(/\s+/g, ' ').trim();
    if (!text) { input?.focus(); return; }
    el.disabled = true;
    try { await setTopic(ctx, text, el.dataset.v); if (input) input.value = ''; } finally { el.disabled = false; }
  },
  'safe-x': (el, ctx) => { openXCard(ctx); },
  'safe-x-seen': async (el, ctx) => {
    el.disabled = true;
    try { await api.post(`${safetyKey(ctx.cid)}/x/seen`, {}, { queue: false }); store.invalidate(safetyKey(ctx.cid), { exact: true }); } finally { el.disabled = false; }
  },
  'safe-mood': (el, ctx) => { ctx.ui.safeMood = el.value; ctx.render(); },
  'safe-fb': async (el, ctx) => {
    const mood = ctx.ui.safeMood;
    if (!mood) return;
    el.disabled = true;
    try {
      await api.post(`${safetyKey(ctx.cid)}/feedback`, { sessionId: el.dataset.session, mood, note: document.getElementById('safe-note')?.value || '' }, { queue: false });
      ctx.ui.safeMood = null;
      store.invalidate(safetyKey(ctx.cid), { exact: true });
      toast(t('safe.ask.thanks'), { type: 'ok' });
    } catch (e) {
      if (e.status === 409) { store.invalidate(safetyKey(ctx.cid), { exact: true }); toast(e.message, { type: 'ok' }); } else throw e;
    } finally { el.disabled = false; }
  },
  'safe-later': (el, ctx) => { ls.set(LATER_KEY, el.dataset.session); ctx.render(); },
});

// ------------------------------------------------------------ temps réel
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  // une séance qui se termine ouvre le bilan de fin de séance
  if (evt.kind === 'safety' || (evt.kind === 'entry' && evt.type === 'session')) store.invalidate(safetyKey(evt.cid), { exact: true });
  const n = evt.kind === 'notification' ? evt.notification : null;
  if (n?.kind === 'safety_x') {
    store.invalidate(safetyKey(evt.cid), { exact: true });
    play('ok');
    if (userPrefs()?.vibrate !== false) { try { navigator.vibrate?.([200, 80, 200]); } catch (e) { /* vibration non permise */ } }
    announce(t('safe.x.banner'), { urgent: true });
  }
});

/** Lien vers la section des Réglages (depuis « Ce soir » ou l'aide). */
export const securiteHref = (ctx) => href({ cid: ctx.cid, view: 'settings', id: 'securite' });
