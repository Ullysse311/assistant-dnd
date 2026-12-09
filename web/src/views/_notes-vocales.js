/* Notes vocales de session (3.2, lot 9, JO9) : carte « Mes notes vocales » du mode Session et de l'accueil.
   - Pendant la session : « Enregistrer une note vocale » (micro du navigateur, MediaRecorder, voix à 32 kbit/s),
     minuteur, arrêt seul au bout de VOICE.maxS ; la note part au serveur, PRIVÉE.
   - Liste : écouter (lecteur du navigateur), « Partager au MJ » / « Reprendre », « Supprimer » (corbeille, 30 jours).
   - MJ : ses notes et celles que les joueurs lui ont partagées (« de Julien »), sans geste sur celles des autres.
   - Après la session : les notes de la dernière session, à réécouter (sans enregistrer).
   Le serveur décide de tout (services/notesvocales.js) : droits, bornes, son reconnu. Fichier « _ » : pas une vue. */
import { esc } from '../core/util.js';
import { t, th, fmtDate } from '../core/i18n.js';
import { toast, confirm } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { VOICE, fmtDuration } from '../../../shared/notesvocales.js';

const base = (cid) => `/api/campaigns/${cid}/voice-notes`;
/** Clé de la liste des notes vocales d'une session (GET …/voice-notes?sessionId=…). */
export const voiceKey = (ctx, sessionId) => ctx.path(`/voice-notes${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`);

/** Format d'enregistrement que ce navigateur sait faire (WebM/Opus, OGG/Opus, M4A), ou '' (le navigateur choisit). */
export function pickMime(isOk) {
  for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4']) { try { if (isOk(m)) return m; } catch { /* navigateur ancien */ } }
  return '';
}
/** Le navigateur sait-il enregistrer ? */
export const canRecord = () => typeof window !== 'undefined' && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;

// enregistrement en cours (un seul à la fois, gardé hors de l'état de l'écran : MediaRecorder n'est pas une donnée)
/** @type {{ cid: string, sessionId: string, mr: any, stream: any, chunks: Blob[], at: number, timer: any, keep: boolean, saving?: boolean } | null} */
let rec = null;
const elapsed = () => (rec ? Math.min(VOICE.maxS, (Date.now() - rec.at) / 1000) : 0);

function rowHtml(ctx, n, archived) {
  const acts = n.mine && !archived
    ? `${n.shared
      ? `<button type="button" class="btn sm ghost" data-a="vn-share" data-id="${esc(n.id)}" data-to="private">${icon('lock')}<span>${th('jp.vn.unshare')}</span></button>`
      : `<button type="button" class="btn sm" data-a="vn-share" data-id="${esc(n.id)}" data-to="gm">${icon('eye')}<span>${th('jp.vn.share')}</span></button>`}
      <button type="button" class="btn sm ghost" data-a="vn-del" data-id="${esc(n.id)}" aria-label="${esc(t('jp.vn.del'))}">${icon('trash')}</button>` : '';
  const pill = n.mine ? `<span class="pill${n.shared ? ' brand' : ''}">${th(n.shared ? 'jp.vn.sharedPill' : 'jp.vn.private')}</span>` : `<span class="pill">${th('jp.vn.by', { name: n.by?.name || '?' })}</span>`;
  return `<li data-key="vn-${esc(n.id)}" class="vn-row"><div class="grow"><span class="t">${esc(n.title)}</span>
    <span class="s">${esc(fmtDuration(n.durationS))} · ${esc(fmtDate(n.createdAt, 'time'))} ${pill}</span>
    <audio class="vn-audio" controls preload="none" src="${esc(n.url)}" aria-label="${esc(t('jp.vn.audio', { title: n.title }))}"></audio></div>
    <span class="row vn-acts">${acts}</span></li>`;
}

function recorderHtml(ctx, sessionId) {
  if (rec && rec.cid === ctx.cid) {
    if (rec.saving) return `<p class="hint vn-saving" role="status">${th('jp.vn.saving')}</p>`;
    return `<div class="row vn-rec" role="status"><span class="vn-dot" aria-hidden="true"></span><span>${th('jp.vn.recording')}</span>
      <b class="vn-timer" data-vn-timer>${fmtDuration(elapsed())}</b><span class="muted">/ ${fmtDuration(VOICE.maxS)}</span>
      <button type="button" class="btn sm primary" data-a="vn-stop">${icon('check')}<span>${th('jp.vn.stop')}</span></button>
      <button type="button" class="btn sm ghost" data-a="vn-cancel">${th('jp.vn.cancel')}</button></div>`;
  }
  return `<div class="row"><button type="button" class="btn" data-a="vn-rec" data-session="${esc(sessionId)}">${icon('mic')}<span>${th('jp.vn.rec')}</span></button></div>`;
}

/**
 * Carte des notes vocales d'une session ('' pour un invité, ou sans note quand on n'enregistre pas).
 * @param {any} ctx
 * @param {{ sessionId: string, record?: boolean, title?: string }} o
 */
export function voiceCardHtml(ctx, { sessionId, record = true, title } = /** @type {any} */ ({})) {
  if (!ctx.cid || !ctx.role || ctx.role === 'guest' || !sessionId) return '';
  const archived = !!ctx.campaign?.archivedAt;
  const items = ctx.use(voiceKey(ctx, sessionId)).data?.items || [];
  const recording = record && !archived;
  if (!recording && !items.length) return '';
  const gm = ctx.role === 'gm';
  const head = title || (gm ? 'jp.vn.gmTitle' : 'jp.vn.title');
  const list = items.length ? `<ul class="list vn-list">${items.map((n) => rowHtml(ctx, n, archived)).join('')}</ul>` : '';
  const hint = recording ? `<p class="hint xsmall">${th('jp.vn.hint', { max: VOICE.maxS / 60 })}${gm ? ` ${th('jp.vn.gmHint')}` : ''}</p>` : '';
  return `<section class="card sv-card vn-card" data-key="vn-card" aria-labelledby="vn-card-h"><div class="card-h"><h2 id="vn-card-h">${icon('mic')}<span>${th(head)}</span></h2></div>
    ${recording ? recorderHtml(ctx, sessionId) : ''}${list}${hint}</section>`;
}

/**
 * Lecteur d'une note vocale sur sa page (entrée « note », data.kind = voice) ; '' pour toute autre entrée.
 * @param {any} ctx
 * @param {any} e
 */
export function voiceEntryHtml(ctx, e) {
  const d = e?.data || {};
  if (e?.type !== 'note' || d.kind !== 'voice' || !d.asset || !ctx.cid) return '';
  const shared = e.visibility === 'gm';
  return `<p class="row vn-entry" data-key="vn-entry"><audio class="vn-audio" controls preload="none" src="${esc(`/api/campaigns/${ctx.cid}/assets/${d.asset}`)}" aria-label="${esc(t('jp.vn.audio', { title: e.title || '' }))}"></audio>
    <span class="s">${icon('mic')} ${esc(fmtDuration(d.durationS))} · <span class="pill${shared ? ' brand' : ''}">${th(shared ? 'jp.vn.sharedPill' : 'jp.vn.private')}</span></span></p>`;
}

// ------------------------------------------------------------ enregistrement
function stopTracks() { try { rec?.stream?.getTracks().forEach((tr) => tr.stop()); } catch { /* déjà arrêté */ } }
function tick() {
  if (!rec || rec.saving) return;
  for (const el of document.querySelectorAll('[data-vn-timer]')) el.textContent = fmtDuration(elapsed());
  if (elapsed() >= VOICE.maxS) { toast(t('jp.vn.autoStop', { max: VOICE.maxS / 60 }), { type: 'info' }); finish(true); }
}
function finish(keep) {
  if (!rec) return;
  clearInterval(rec.timer);
  rec.keep = keep;
  try { if (rec.mr.state !== 'inactive') rec.mr.stop(); else onStopped(); } catch { onStopped(); }
}
let ctxRef = null;
async function onStopped() {
  const r = rec;
  if (!r) return;
  stopTracks();
  const ctx = ctxRef;
  const durationS = Math.round(Math.min(VOICE.maxS, (Date.now() - r.at) / 1000) * 10) / 10;
  if (!r.keep) { rec = null; ctx?.set({ vnTick: Date.now() }); return; }
  const blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
  if (!blob.size || durationS < 0.5) { rec = null; toast(t('jp.vn.short'), { type: 'warn' }); ctx?.set({ vnTick: Date.now() }); return; }
  r.saving = true;
  ctx?.set({ vnTick: Date.now() });
  const fd = new FormData();
  fd.append('file', blob, `note.${/ogg/.test(blob.type) ? 'ogg' : /mp4/.test(blob.type) ? 'm4a' : 'webm'}`);
  fd.append('durationS', String(durationS));
  fd.append('sessionId', r.sessionId);
  try {
    await api.post(`${base(r.cid)}`, fd, { queue: false });
    toast(t('jp.vn.saved'), { type: 'ok' });
  } catch (e) { toast(e.message, { type: 'warn' }); }
  rec = null;
  store.invalidate(base(r.cid));
  ctx?.set({ vnTick: Date.now() });
}

async function start(el, ctx) {
  if (rec) return;
  if (!canRecord()) { toast(t('jp.vn.noMic'), { type: 'warn' }); return; }
  const sessionId = el.dataset.session;
  el.disabled = true;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch {
    toast(t('jp.vn.denied'), { type: 'warn' });
    if (el.isConnected) el.disabled = false;
    return;
  }
  const mimeType = pickMime((m) => window.MediaRecorder.isTypeSupported?.(m));
  let mr;
  try { mr = new window.MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: VOICE.bitrate }); } catch { mr = new window.MediaRecorder(stream); }
  ctxRef = ctx;
  rec = { cid: ctx.cid, sessionId, mr, stream, chunks: [], at: Date.now(), timer: null, keep: false };
  mr.addEventListener('dataavailable', (e) => { if (e.data?.size && rec?.mr === mr) rec.chunks.push(e.data); });
  mr.addEventListener('stop', () => { if (rec?.mr === mr) onStopped(); });
  mr.start(1000);
  rec.timer = setInterval(tick, 500);
  ctx.set({ vnTick: Date.now() });
}

registerGlobalActions({
  'vn-rec': (el, ctx) => start(el, ctx),
  'vn-stop': (el, ctx) => { ctxRef = ctx; finish(true); },
  'vn-cancel': (el, ctx) => { ctxRef = ctx; finish(false); },
  'vn-share': async (el, ctx) => {
    el.disabled = true;
    try {
      const r = await ctx.api.post(ctx.path(`/voice-notes/${encodeURIComponent(el.dataset.id)}/share`), { to: el.dataset.to }, { queue: false });
      toast(t(r?.shared ? 'jp.vn.shareOk' : 'jp.vn.unshareOk'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'warn' }); }
    store.invalidate(base(ctx.cid));
    if (el.isConnected) el.disabled = false;
  },
  'vn-del': async (el, ctx) => {
    if (!(await confirm(t('jp.vn.delQ'), { ok: t('jp.vn.del'), danger: true }))) return;
    try {
      await ctx.api.del(ctx.path(`/voice-notes/${encodeURIComponent(el.dataset.id)}`), { queue: false });
      toast(t('jp.vn.deleted'), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'warn' }); }
    store.invalidate(base(ctx.cid));
  },
});

// ------------------------------------------------------------ temps réel
// une note partagée, reprise ou supprimée (entrée « note ») : la liste se relit (le MJ voit arriver une note partagée)
api.events.on((evt) => {
  if (evt?.cid && evt.kind === 'entry' && evt.type === 'note') store.invalidate(base(evt.cid));
});
