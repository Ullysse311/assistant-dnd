/* Ambiance sonore (2.9, M11), côté MJ : données, pupitre de diffusion (écran Ambiance et panneau « Écran de table » de
   l'écran du MJ) et pré-écoute sur le téléphone du MJ (casque).
   - GET /ambiance (ambiances, fichiers audio, bornes) et GET /ambiance/live (ce qui joue, son des écrans de table),
     relus sur l'avis temps réel « ambiance » ; les commandes passent par POST /ambiance/live (MJ seulement, refusées
     par le serveur sinon).
   - Pré-écoute : le même lecteur que l'écran de table (_ambiance-player.js), réglé par appareil et par campagne
     (localStorage « gdg.amb.preview.<campagne> ») ; elle suit l'état diffusé tant que l'appli est ouverte. */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { t } from '../core/i18n.js';
import './_mj.js'; // icônes « play », « pause », « mjUpload »
import { createPlayer } from './_ambiance-player.js';
import { trackCounts } from '../../../shared/ambiance.js';

export const libKey = (ctx) => ctx.path('/ambiance');
export const liveKey = (ctx) => ctx.path('/ambiance/live');
const liveUrl = (cid) => `/api/campaigns/${cid}/ambiance/live`;

// ------------------------------------------------------------ pré-écoute (téléphone du MJ)
let preview = null;
let previewCid = '';
const prefKey = (cid) => `gdg.amb.preview.${cid}`;
export function previewOn(cid) { try { return localStorage.getItem(prefKey(cid)) === '1'; } catch (e) { return false; } }
function setPreviewPref(cid, on) { try { if (on) localStorage.setItem(prefKey(cid), '1'); else localStorage.removeItem(prefKey(cid)); } catch (e) { /* stockage indisponible */ } }
function previewPlayer(cid) {
  if (preview && previewCid === cid) return preview;
  preview?.destroy();
  previewCid = cid;
  preview = createPlayer({ id: 'gdg-amb-pre', keep: false });
  return preview;
}
function stopPreview() { preview?.destroy(); preview = null; previewCid = ''; }
/** Donne l'état diffusé à la pré-écoute (si elle est allumée sur cet appareil). */
export function syncPreview(cid, live) {
  if (!cid || !previewOn(cid)) { if (preview) stopPreview(); return; }
  previewPlayer(cid).sync(live || null);
}
/** La pré-écoute est-elle bloquée (aucun geste encore depuis l'ouverture de l'appli) ? */
export const previewBlocked = (cid) => previewOn(cid) && !(preview && previewCid === cid && preview.unlocked());

// temps réel : ce qui joue (commandes d'un autre MJ, son de l'écran) et la bibliothèque (fichiers, ambiances)
api.events.on((evt) => {
  if (!evt?.cid) return;
  const base = `/api/campaigns/${evt.cid}/ambiance`;
  if (evt.kind === 'ambiance') {
    if (evt.action === 'live' || evt.action === 'screen') store.invalidate(`${base}/live`, { exact: true });
    else store.invalidate(base, { exact: true });
    if (evt.action === 'live' && preview && previewCid === evt.cid) api.get(liveUrl(evt.cid)).then((l) => syncPreview(evt.cid, l)).catch(() => {});
  } else if (evt.kind === 'resync' || evt.kind === 'campaign') {
    store.invalidate(base);
  }
});

// ------------------------------------------------------------ pupitre
const fileName = (lib, asset) => (lib?.files || []).find((f) => f.id === asset)?.name || t('amb.file.missing');
/** Libellé d'un écran de table pour le MJ : son activé, bloqué, hors ligne. */
function screenLine(ctx, s) {
  const { th, esc, icon } = ctx;
  const name = esc(s.label || t('marches.tv.noLabel'));
  const st = !s.online ? ['line', 'eyeoff', 'amb.screen.offline'] : s.sound === 'on' ? ['ok', 'volume', s.playing ? 'amb.screen.playing' : 'amb.screen.on'] : ['warn', 'lock', 'amb.screen.blocked'];
  return `<li class="amb-screen amb-screen-${!s.online ? 'off' : s.sound}" data-key="sc-${esc(s.ref)}"><span class="grow"><b>${name}</b>${s.online && s.sound !== 'on' ? `<span class="s">${th('amb.screen.blockedHint')}</span>` : ''}</span><span class="pill ${st[0]}">${icon(st[1])}<span>${th(st[2])}</span></span></li>`;
}
/** Bruitages d'une ambiance : un bouton par piste « bruitage » (fichier présent). */
export function fxButtons(ctx, lib, a, { disabled = false } = {}) {
  const { esc, icon } = ctx;
  const list = (a?.tracks || []).filter((x) => x.role === 'fx');
  if (!list.length) return '';
  return `<div class="amb-fx" role="group" aria-label="${esc(t('amb.fx.group', { name: a.name }))}">${list.map((x) => `<button type="button" class="btn amb-fxbtn" data-a="amb-fx" data-id="${esc(a.id)}" data-t="${esc(x.id)}"${disabled || x.missing ? ' disabled' : ''}>${icon('bolt')}<span>${esc(fileName(lib, x.asset))}</span></button>`).join('')}</div>`;
}
/** Résumé d'une ambiance : « 2 fonds · 3 bruitages ». */
export function summary(a) {
  const c = trackCounts(a?.tracks);
  return [c.bed ? t('amb.count.bed', { n: c.bed }) : '', c.fx ? t('amb.count.fx', { n: c.fx }) : ''].filter(Boolean).join(' · ') || t('amb.count.none');
}

/**
 * Pupitre : écrans de table (son activé ?), ce qui joue, pause, arrêter, tout couper, volume général, bruitages de
 * l'ambiance en cours, pré-écoute. compact : version du panneau « Écran de table » (lancement rapide des ambiances).
 */
export function consoleHtml(ctx, { compact = false } = {}) {
  const { th, esc, icon } = ctx;
  const lq = ctx.use(liveKey(ctx));
  const bq = ctx.use(libKey(ctx));
  if ((lq.loading && !lq.data) || (bq.loading && !bq.data)) return `<div class="amb-console" aria-busy="true"><span class="skel" style="width:70%"></span><span class="skel" style="width:50%"></span></div>`;
  const err = lq.error || bq.error;
  if (err) {
    // serveur de démo sans ambiance (404) ou module éteint : rien à piloter
    if (err.status === 404 || err.code === 'module_off') return compact ? '' : `<p class="muted">${esc(err.message || '')}</p>`;
    return `<div class="banner bad" role="alert">${icon('x')}<div><b>${th('mj.err.load')}</b><div class="small">${esc(err.message || '')}</div></div></div>`;
  }
  const live = lq.data || {};
  const lib = bq.data || {};
  setTimeout(() => syncPreview(ctx.cid, live), 0);
  const items = lib.items || [];
  const cur = live.current ? items.find((x) => x.id === live.current.id) : null;
  const screens = live.screens || [];
  const screensHtml = screens.length
    ? `<ul class="list amb-screens" data-key="amb-screens">${screens.map((s) => screenLine(ctx, s)).join('')}</ul>`
    : `<p class="hint amb-noscreen" data-key="amb-noscreen">${icon('spScreen')} ${th('amb.screen.none')}</p>`;
  const now = live.current
    ? `<p class="amb-now" data-key="amb-now" aria-live="polite">${icon('volume')}<span>${th(live.paused ? 'amb.now.paused' : 'amb.now.playing', { name: live.current.name })}</span></p>`
    : `<p class="amb-now muted" data-key="amb-now" aria-live="polite">${icon('volume')}<span>${th('amb.now.silence')}</span></p>`;
  const busy = !!live.current || (live.fx || []).length > 0;
  const btns = `<div class="row wrap amb-ctl" data-key="amb-ctl">
    ${live.current ? (live.paused ? `<button type="button" class="btn primary" data-a="amb-cmd" data-cmd="resume">${icon('play')}<span>${th('amb.resume')}</span></button>` : `<button type="button" class="btn" data-a="amb-cmd" data-cmd="pause">${icon('pause')}<span>${th('amb.pause')}</span></button>`) : ''}
    ${live.current ? `<button type="button" class="btn" data-a="amb-cmd" data-cmd="stop">${icon('x')}<span>${th('amb.stop')}</span></button>` : ''}
    <button type="button" class="btn danger" data-a="amb-cmd" data-cmd="cut"${busy ? '' : ' disabled'}>${icon('wifioff')}<span>${th('amb.cut')}</span></button></div>`;
  const master = Number.isFinite(live.master) ? live.master : 80;
  const vol = `<div class="field amb-vol" data-key="amb-vol"><label for="amb-master-${compact ? 'p' : 'v'}" class="lbl">${th('amb.master')} <output class="num">${master} %</output></label>
    <input type="range" id="amb-master-${compact ? 'p' : 'v'}" min="0" max="100" step="5" value="${master}" data-a="amb-master" aria-valuetext="${master} %"></div>`;
  const fx = cur ? fxButtons(ctx, lib, cur) : '';
  const quick = compact ? (items.length
    ? `<div class="amb-quick" role="group" aria-label="${th('amb.list')}" data-key="amb-quick">${items.map((a) => `<button type="button" class="btn${live.current?.id === a.id ? ' primary' : ''}" data-a="amb-play" data-id="${esc(a.id)}"${live.current?.id === a.id ? ' aria-pressed="true"' : ''}>${icon('play')}<span>${esc(a.name)}</span></button>`).join('')}</div>`
    : `<p class="muted small">${th('amb.none')}</p>`) : '';
  const pre = previewOn(ctx.cid);
  const pv = `<label class="check amb-preview" data-key="amb-preview"><input type="checkbox" data-a="amb-preview"${pre ? ' checked' : ''}><span>${th('amb.preview')}<small>${th(pre && previewBlocked(ctx.cid) ? 'amb.previewBlocked' : 'amb.previewHint')}</small></span></label>`;
  return `<div class="amb-console${compact ? ' amb-compact' : ''}">${screensHtml}${now}${quick}${fx}${btns}${vol}${pv}</div>`;
}

/** Commande de diffusion ; l'état renvoyé remplace celui du pupitre. */
export async function command(ctx, body) {
  const res = await ctx.api.post(liveKey(ctx), body, { queue: false, label: 'ambiance' });
  ctx.store.set(liveKey(ctx), res);
  syncPreview(ctx.cid, res);
  return res;
}
/** Gestes du pupitre (écran Ambiance et panneau de l'écran du MJ). */
export const consoleActions = {
  'amb-play': async (el, ctx) => {
    el.disabled = true;
    try {
      const r = await command(ctx, { action: 'play', ambianceId: el.dataset.id });
      ctx.announce(t('amb.now.playing', { name: r.current?.name || '' }));
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'amb-fx': async (el, ctx) => { await command(ctx, { action: 'fx', ambianceId: el.dataset.id, trackId: el.dataset.t }); },
  'amb-cmd': async (el, ctx) => {
    const cmd = el.dataset.cmd;
    await command(ctx, { action: cmd });
    if (cmd === 'stop' || cmd === 'cut') ctx.announce(t('amb.now.silence'));
  },
  'amb-master': async (el, ctx) => { await command(ctx, { action: 'volume', master: Number(el.value) }); },
  'amb-preview': async (el, ctx) => {
    setPreviewPref(ctx.cid, el.checked);
    if (el.checked) {
      // le geste du MJ libère le son de son téléphone
      const p = previewPlayer(ctx.cid);
      await p.unlock();
      p.sync(ctx.store.get(liveKey(ctx)) || null);
    } else stopPreview();
    ctx.render();
  },
};
