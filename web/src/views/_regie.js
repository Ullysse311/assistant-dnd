/* Panneau « Régie » de l'écran du MJ et de ses vues (3.0, lot 4, chantier ecran-cinema : MJ1, VP34, VP37, MJ11).
   Ce que montre l'écran de table, et ce qu'il montrera ensuite :
   - miniature en direct (à la demande : l'écran de table lui-même, #/tv/apercu-<campagne>, dans un cadre de la même
     origine réduit de 1920 × 1080 ; relu à chaque avis temps réel de la campagne) ;
   - écran noir, minuteur affiché, caméra (automatique, vue d'ensemble, gros plan sur le combattant actif, cible du sort) ;
   - PNJ qui parle (fiche publiée ou nom saisi, réplique) ; le micro du MJ peut animer son portrait : le son est analysé
     ici (AnalyserNode), jamais enregistré ni envoyé ; seul un niveau de 0 à 1 part vers l'écran, si le MJ l'active ;
   - file de ce qui sera montré (fiche, ambiance, plan, réplique) : « Montrer » d'un geste ;
   - ce qui part tout seul : ambiance qui suit la soirée (scène, combat, ouverture), ambiance qui réagit au combat ;
     rejouer l'ouverture de la soirée ou le générique de fin.
   Données : GET/POST /api/campaigns/:cid/regie (MJ seulement, services/regie.js ; 4.3 : aussi les organisateurs d'une
   campagne entre joueurs, depuis « Mener la table », sans la scène illustrée du plan de session). */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { route, onRoute } from '../core/router.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { pushUndo } from '../core/undo.js';
import { skelLines, errBox } from './_mj.js';
import { levelOf, timerLeft, fmtTimer, REGIE, VOICE_HZ } from '../../../shared/cinema.js';
import { P } from '../core/icons.js';
import { musiqueBlock, musiqueForms } from './_musique.js'; // 4.0 (musique) : Spotify du MJ et YouTube de l'écran de table
import { sceneRegieBlock, sceneRegieActions } from './_scene-regie.js'; // 4.0 (immersion-scenes) : scène illustrée

// 3.1 (VP33, carte vivante) : pictogramme du plateau en relief (le même que dans la vue Carte)
P.cvRelief ||= 'M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5';

export const regieKey = (ctx) => ctx.path('/regie');
const MINI_KEY = 'gdg.cin.mini';
const miniOn = () => { try { return localStorage.getItem(MINI_KEY) === '1'; } catch (e) { return false; } };
const setMini = (on) => { try { if (on) localStorage.setItem(MINI_KEY, '1'); else localStorage.removeItem(MINI_KEY); } catch (e) { /* stockage refusé */ } };
let miniScale = 0.2;

// ------------------------------------------------------------ miniature : taille et relecture
const observed = new WeakSet();
let ro = null;
function fitMinis() {
  for (const box of document.querySelectorAll('.cin-rg-mini')) {
    if (!ro && typeof ResizeObserver === 'function') ro = new ResizeObserver((list) => { for (const e of list) scaleBox(e.target); });
    if (ro && !observed.has(box)) { observed.add(box); ro.observe(box); }
    scaleBox(box);
  }
}
function scaleBox(box) {
  const w = box.clientWidth;
  if (!w) return;
  miniScale = Math.round((w / 1920) * 10000) / 10000;
  box.style.setProperty('--cin-s', String(miniScale));
}
let relire = null;
/** Un avis temps réel de la campagne : la miniature se relit (au plus deux fois par seconde). */
function pokeMinis() {
  if (relire) return;
  relire = setTimeout(() => {
    relire = null;
    for (const f of document.querySelectorAll('.cin-rg-mini iframe')) { try { f.contentWindow?.postMessage({ gdgApercu: 'relire' }, location.origin); } catch (e) { /* cadre en chargement */ } }
  }, 500);
}
let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  api.events.on((evt) => {
    if (!evt?.cid || evt.cid !== route().cid || ['presence', 'live', 'hello'].includes(evt.kind)) return;
    if (document.querySelector('.cin-rg-mini iframe')) pokeMinis();
    if (evt.kind === 'tv' || evt.kind === 'ambiance' || evt.kind === 'combat') store.invalidate(`/api/campaigns/${evt.cid}/regie`, { exact: true });
  });
  // le micro s'arrête dès qu'on quitte l'écran du MJ (4.3 : ou « Mener la table » d'un organisateur ; rien n'écoute en
  // arrière-plan)
  onRoute((r) => { if (r.view !== 'ecran-mj' && r.view !== 'mener') micStop(); });
}

// ------------------------------------------------------------ micro du MJ (VP37)
const mic = { stream: null, ac: null, an: null, buf: null, timer: null, level: 0, sentAt: 0, sent: -1, cid: '', share: false, speaking: false };
/** Le micro est-il ouvert sur cet appareil ? */
export const micOpen = () => !!mic.stream;
async function micStart(cid) {
  if (mic.stream) return true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(stream).connect(an); // rien vers les haut-parleurs, rien d'enregistré
    Object.assign(mic, { stream, ac, an, buf: new Float32Array(an.fftSize), cid });
    mic.timer = setInterval(micTick, Math.round(1000 / VOICE_HZ) + 40);
    return true;
  } catch (e) { micStop(); return false; }
}
function micStop() {
  if (mic.timer) clearInterval(mic.timer);
  try { mic.stream?.getTracks().forEach((tr) => tr.stop()); } catch (e) { /* déjà arrêté */ }
  try { mic.ac?.close(); } catch (e) { /* déjà fermé */ }
  Object.assign(mic, { stream: null, ac: null, an: null, buf: null, timer: null, level: 0, sent: -1 });
  for (const m of document.querySelectorAll('.cin-rg-meter')) m.style.setProperty('--cin-mic', '0');
}
function micTick() {
  if (!mic.an) return;
  mic.an.getFloatTimeDomainData(mic.buf);
  const l = levelOf(mic.buf);
  mic.level = l;
  for (const m of document.querySelectorAll('.cin-rg-meter')) m.style.setProperty('--cin-mic', String(l));
  // seul ce nombre part, et seulement si le MJ partage sa voix pendant qu'un PNJ parle
  if (!mic.share || !mic.speaking) return;
  const now = Date.now();
  if (Math.abs(l - mic.sent) < 0.04 && now - mic.sentAt < 1000) return;
  mic.sent = l; mic.sentAt = now;
  fetch(`/api/campaigns/${encodeURIComponent(mic.cid)}/regie/voix`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: JSON.stringify({ level: l }),
  }).catch(() => {});
}

// ------------------------------------------------------------ rendu
const shotLabel = (s) => t(`cin.rg.shot.${s}`);
function itemLabel(it) {
  const ref = it.ref && typeof it.ref === 'object' ? it.ref : null;
  if (it.kind === 'shot') return t('cin.rg.q.shot', { shot: shotLabel(it.shot) });
  if (it.kind === 'npc') return t('cin.rg.q.npc', { name: ref?.title || it.name || '?', line: it.line });
  if (ref?.missing) return t('cin.rg.q.missing');
  return it.kind === 'ambiance' ? t('cin.rg.q.ambiance', { name: ref?.title || '' }) : t('cin.rg.q.reveal', { name: ref?.title || '' });
}

/** Corps du panneau « Régie ». */
export function regiePanelBody(ctx) {
  const { th, icon } = ctx;
  wire();
  const q = ctx.use(regieKey(ctx), { ttl: 15000 });
  if (q.loading && !q.data) return skelLines(3);
  if (q.error) return q.error.status === 404 ? `<p class="muted small">${th('cin.rg.unavailable')}</p>` : errBox(ctx, q.error);
  const r = q.data;
  mic.cid = ctx.cid; mic.share = !!r.auto?.voice; mic.speaking = !!r.npc;
  const mini = miniOn();
  if (mini) setTimeout(fitMinis, 0);
  const screens = `<span class="pill line" data-key="rg-screens">${icon('mjScreen')}${th('cin.rg.screens', { n: r.screens || 0 })}</span>`;
  const head = `<div class="row between wrap cin-rg-head">${screens}<button type="button" class="btn sm${mini ? ' primary' : ''}" data-a="rg-mini" aria-pressed="${mini}">${icon('eye')}<span>${th('cin.rg.mini')}</span></button></div>`;
  const miniHtml = mini ? `<div class="cin-rg-mini" style="--cin-s:${miniScale}" data-key="rg-mini-${esc(ctx.cid)}"><iframe src="/?panneau=1#/tv/apercu-${esc(ctx.cid)}" title="${th('cin.rg.miniTitle')}" tabindex="-1" loading="lazy"></iframe></div>` : '';
  // gestes immédiats
  const cam = r.camera || { mode: 'auto', shot: 'overview' };
  const camOpts = [['auto', t('cin.rg.shot.auto')], ['overview', shotLabel('overview')], ['active', shotLabel('active')], ['target', shotLabel('target')]];
  const camCur = cam.mode === 'auto' ? 'auto' : cam.shot;
  const quick = `<div class="cin-rg-quick" data-key="rg-quick">
    <button type="button" class="btn${r.black ? ' danger' : ''}" data-a="rg-black" aria-pressed="${!!r.black}">${icon(r.black ? 'eye' : 'eyeoff')}<span>${th(r.black ? 'cin.rg.unblack' : 'cin.rg.black')}</span></button>
    <span class="seg sm" role="radiogroup" aria-label="${th('cin.rg.camera')}">${camOpts.map(([v, l]) => `<label><input type="radio" name="rg-cam" value="${v}" data-a="rg-cam"${v === camCur ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</span>
    <button type="button" class="btn sm${cam.relief ? ' primary' : ''}" data-a="rg-relief" aria-pressed="${!!cam.relief}">${icon('cvRelief')}<span>${th('cv.relief.tv')}</span></button></div>`;
  // minuteur
  const left = r.timer ? timerLeft(r.timer, Date.now()) : 0;
  const timer = r.timer
    ? `<p class="cin-rg-line" data-key="rg-timer-on">${icon('hourglass')}<span>${th('cin.rg.timerOn', { label: r.timer.label || t('cin.tv.timer'), t: left > 0 ? fmtTimer(left) : t('cin.tv.timeUp'), at: ctx.fmtDate(r.timer.endsAt, 'time') })}</span><button type="button" class="btn sm ghost" data-a="rg-timer-stop">${icon('x')}<span>${th('cin.rg.timerStop')}</span></button></p>`
    : `<form class="row nowrap cin-rg-form" data-form="rg-timer" data-key="rg-timer"><label class="sr" for="rg-tmin">${th('cin.rg.minutes')}</label><input id="rg-tmin" name="minutes" type="number" min="1" max="${REGIE.timerMin}" value="5" inputmode="numeric" data-keep="1" class="cin-rg-num"><label class="sr" for="rg-tlbl">${th('cin.rg.timerLabel')}</label><input id="rg-tlbl" name="label" maxlength="${REGIE.label}" placeholder="${th('cin.rg.timerLabelPh')}" data-keep="1" autocomplete="off"><button type="submit" class="btn">${icon('hourglass')}<span>${th('cin.rg.timerGo')}</span></button></form>`;
  return `${head}${miniHtml}${quick}${sceneRegieBlock(ctx, r)}
    <section class="mh-sub" aria-labelledby="rg-timer-h" data-key="rg-timer-sec"><h3 id="rg-timer-h" class="cin-rg-h">${th('cin.rg.timer')}</h3>${timer}</section>
    ${npcBlock(ctx, r)}${queueBlock(ctx, r)}${autoBlock(ctx, r)}${musiqueBlock(ctx)}`;
}

function npcBlock(ctx, r) {
  const { th, icon } = ctx;
  const nq = ctx.use(ctx.path('/entries?type=npc&limit=200'));
  const npcs = (nq.data?.items || []).filter((e) => e.visibility === 'group').slice(0, 120);
  const speaking = r.npc ? `<p class="cin-rg-line cin-rg-speaking" data-key="rg-speaking" aria-live="polite">${icon('user')}<span>${th('cin.rg.speaking', { name: r.npc.ref?.title || r.npc.name || '', line: r.npc.line })}</span><button type="button" class="btn sm ghost" data-a="rg-quiet">${icon('x')}<span>${th('cin.rg.quiet')}</span></button></p>` : '';
  const micOn = micOpen();
  return `<section class="mh-sub" aria-labelledby="rg-npc-h" data-key="rg-npc"><h3 id="rg-npc-h" class="cin-rg-h">${th('cin.rg.npc')}</h3>${speaking}
    <form class="cin-rg-npcf" data-form="rg-npc" data-key="rg-npcf">
      <div class="row wrap"><label class="field grow"><span class="lbl">${th('cin.rg.who')}</span><select name="entryId" data-keep="1"><option value="">${th('cin.rg.whoTyped')}</option>${npcs.map((e) => `<option value="${esc(e.id)}">${esc(e.title)}</option>`).join('')}</select></label>
      <label class="field grow"><span class="lbl">${th('cin.rg.name')}</span><input name="name" maxlength="${REGIE.name}" data-keep="1" autocomplete="off" placeholder="${th('cin.rg.namePh')}"></label></div>
      <label class="field"><span class="lbl">${th('cin.rg.line')}</span><textarea name="line" rows="2" maxlength="${REGIE.line}" data-keep="1" required></textarea></label>
      <p class="hint">${th('cin.rg.npcHint')}</p>
      <div class="row wrap"><button type="submit" class="btn primary" name="go" value="say">${icon('user')}<span>${th('cin.rg.say')}</span></button><button type="submit" class="btn" name="go" value="queue">${icon('plus')}<span>${th('cin.rg.toQueue')}</span></button></div>
    </form>
    <div class="row wrap cin-rg-mic"><button type="button" class="btn sm${micOn ? ' primary' : ''}" data-a="rg-mic" aria-pressed="${micOn}">${icon('volume')}<span>${th(micOn ? 'cin.rg.micOff' : 'cin.rg.micOn')}</span></button><span class="cin-rg-meter" role="presentation" aria-hidden="true"><span></span></span>
      <label class="check"><input type="checkbox" data-a="rg-auto" data-k="voice"${r.auto?.voice ? ' checked' : ''}><span>${th('cin.rg.shareVoice')}<small>${th('cin.rg.shareVoiceHint')}</small></span></label></div></section>`;
}

function queueBlock(ctx, r) {
  const { th, icon } = ctx;
  const items = r.queue || [];
  const list = items.length ? `<ol class="list cin-rg-queue">${items.map((it, i) => `<li data-key="rq-${esc(it.id)}"><span class="grow"><span class="t">${esc(it.label || itemLabel(it))}</span>${it.kind === 'reveal' && it.ref && !it.ref.published && !it.ref.missing ? ` <span class="pill warn">${th('cin.rg.notPublished')}</span>` : ''}</span>
      <button type="button" class="btn sm primary" data-a="rg-next" data-id="${esc(it.id)}">${icon('eye')}<span>${th('cin.rg.show')}</span></button>
      <button type="button" class="iconbtn sm bordered" data-a="rg-move" data-id="${esc(it.id)}" data-dir="-1"${i === 0 ? ' disabled' : ''} aria-label="${th('cin.rg.up', { name: itemLabel(it) })}">${icon('up')}</button>
      <button type="button" class="iconbtn sm bordered" data-a="rg-move" data-id="${esc(it.id)}" data-dir="1"${i === items.length - 1 ? ' disabled' : ''} aria-label="${th('cin.rg.down', { name: itemLabel(it) })}">${icon('down')}</button>
      <button type="button" class="iconbtn sm bordered" data-a="rg-qdel" data-id="${esc(it.id)}" aria-label="${th('cin.rg.remove', { name: itemLabel(it) })}">${icon('x')}</button></li>`).join('')}</ol>`
    : `<p class="muted small">${th('cin.rg.queueEmpty')}</p>`;
  const eq = ctx.use(ctx.path('/entries?type=npc,place,handout,map&limit=200'));
  const ents = (eq.data?.items || []).slice(0, 150);
  const aq = ctx.use(ctx.path('/ambiance'));
  const ambs = aq.error ? [] : (aq.data?.items || []);
  const opts = `<optgroup label="${th('cin.rg.q.entries')}">${ents.map((e) => `<option value="reveal:${esc(e.id)}">${esc(e.title)}${e.visibility === 'group' ? '' : ` (${esc(t('cin.rg.notPublished'))})`}</option>`).join('')}</optgroup>
    ${ambs.length ? `<optgroup label="${th('cin.rg.q.ambiances')}">${ambs.map((a) => `<option value="ambiance:${esc(a.id)}">${esc(a.name)}</option>`).join('')}</optgroup>` : ''}
    <optgroup label="${th('cin.rg.q.shots')}">${['overview', 'active', 'target'].map((s) => `<option value="shot:${s}">${esc(shotLabel(s))}</option>`).join('')}</optgroup>`;
  const shown = r.show ? `<p class="cin-rg-line" data-key="rg-shown">${icon('eye')}<span>${th('cin.rg.shown', { name: r.show.ref?.title || '' })}</span><button type="button" class="btn sm ghost" data-a="rg-hide">${icon('x')}<span>${th('cin.rg.hide')}</span></button></p>` : '';
  return `<section class="mh-sub" aria-labelledby="rg-q-h" data-key="rg-q"><div class="row between wrap"><h3 id="rg-q-h" class="cin-rg-h">${th('cin.rg.queue')}</h3>${items.length ? `<button type="button" class="btn sm ghost" data-a="rg-next">${icon('right')}<span>${th('cin.rg.nextOne')}</span></button>` : ''}</div>${shown}${list}
    <form class="row nowrap cin-rg-form" data-form="rg-qadd" data-key="rg-qadd"><label class="sr" for="rg-qwhat">${th('cin.rg.add')}</label><select id="rg-qwhat" name="what" data-keep="1" class="grow">${opts}</select><button type="submit" class="btn"${items.length >= REGIE.queue ? ' disabled' : ''}>${icon('plus')}<span>${th('cin.rg.add')}</span></button></form></section>`;
}

function autoBlock(ctx, r) {
  const { th, icon } = ctx;
  const a = r.auto || {};
  const amb = r.ambiance || {};
  const tension = ['calm', 'tight', 'critical'][Math.max(0, Math.min(2, Number(amb.tension) || 0))];
  const now = amb.current ? `<p class="cin-rg-line" data-key="rg-amb">${icon('volume')}<span>${th(amb.auto ? 'cin.rg.ambAuto' : 'cin.rg.ambManual', { name: amb.current.title || '', why: amb.auto ? t('cin.rg.why.' + amb.auto.reason) : '' })}</span></p>` : '';
  return `<section class="mh-sub" aria-labelledby="rg-auto-h" data-key="rg-auto"><h3 id="rg-auto-h" class="cin-rg-h">${th('cin.rg.auto')}</h3>${now}
    <label class="check"><input type="checkbox" data-a="rg-auto" data-k="ambiance"${a.ambiance ? ' checked' : ''}><span>${th('cin.rg.autoAmb')}<small>${th('cin.rg.autoAmbHint')}</small></span></label>
    <label class="check"><input type="checkbox" data-a="rg-auto" data-k="tension"${a.tension ? ' checked' : ''}><span>${th('cin.rg.autoTension')}<small>${th('cin.rg.autoTensionHint', { level: t('cin.rg.tension.' + tension) })}</small></span></label>
    <div class="row wrap cin-rg-replay"><button type="button" class="btn sm" data-a="rg-opening"${r.session ? '' : ' disabled'}>${icon('scroll')}<span>${th('cin.rg.opening')}</span></button><button type="button" class="btn sm" data-a="rg-credits">${icon('star')}<span>${th('cin.rg.credits')}</span></button></div></section>`;
}

// ------------------------------------------------------------ gestes
async function send(ctx, body, { undo = null } = {}) {
  const res = await ctx.api.post(regieKey(ctx), body, { queue: false, label: 'regie' });
  ctx.store.set(regieKey(ctx), res);
  if (undo) pushUndo(undo.label, undo.run, undo.redo ? { redo: undo.redo } : undefined);
  return res;
}
const again = (ctx, body) => () => send(ctx, body);

export const regieActions = {
  ...sceneRegieActions(send), // 4.0 (immersion-scenes)
  'rg-mini': (el, ctx) => { setMini(!miniOn()); ctx.set({ rgMini: miniOn() }); },
  'rg-black': async (el, ctx) => {
    const on = el.getAttribute('aria-pressed') !== 'true';
    await send(ctx, { action: 'black', on }, { undo: { label: t(on ? 'cin.rg.black' : 'cin.rg.unblack'), run: again(ctx, { action: 'black', on: !on }), redo: again(ctx, { action: 'black', on }) } });
    ctx.announce(t(on ? 'cin.rg.blackOn' : 'cin.rg.blackOff'));
  },
  'rg-cam': async (el, ctx) => {
    const v = el.value;
    const before = ctx.store.get(regieKey(ctx))?.camera || { mode: 'auto', shot: 'overview' };
    const body = v === 'auto' ? { action: 'camera', mode: 'auto' } : { action: 'camera', shot: v };
    const back = { action: 'camera', mode: before.mode, shot: before.shot };
    await send(ctx, body, { undo: { label: t('cin.rg.camera'), run: again(ctx, back), redo: again(ctx, body) } });
  },
  // 3.1 (VP33, carte vivante) : plateau en relief à l'écran de table ; le même bouton ramène la vue de dessus
  'rg-relief': async (el, ctx) => {
    const on = el.getAttribute('aria-pressed') !== 'true';
    await send(ctx, { action: 'camera', relief: on }, { undo: { label: t('cv.relief.tv'), run: again(ctx, { action: 'camera', relief: !on }), redo: again(ctx, { action: 'camera', relief: on }) } });
    ctx.announce(t(on ? 'cv.relief.onNow' : 'cv.relief.offNow'));
  },
  'rg-timer-stop': async (el, ctx) => { await send(ctx, { action: 'timer', minutes: 0 }); ctx.announce(t('cin.rg.timerStopped')); },
  'rg-quiet': async (el, ctx) => { await send(ctx, { action: 'quiet' }); },
  'rg-hide': async (el, ctx) => {
    const id = ctx.store.get(regieKey(ctx))?.show?.id;
    await send(ctx, { action: 'hide' }, id ? { undo: { label: t('cin.rg.hide'), run: again(ctx, { action: 'show', entryId: id }), redo: again(ctx, { action: 'hide' }) } } : {});
  },
  'rg-next': async (el, ctx) => {
    try { await send(ctx, { action: 'next', ...(el.dataset.id ? { id: el.dataset.id } : {}) }); ctx.announce(t('cin.rg.showed')); } catch (e) {
      if (e.status === 409) { ctx.toast(t('cin.rg.notPublishedHint'), { type: 'warn' }); ctx.store.invalidate(regieKey(ctx), { exact: true }); return; }
      throw e;
    }
  },
  'rg-move': (el, ctx) => send(ctx, { action: 'queue', op: 'move', id: el.dataset.id, dir: Number(el.dataset.dir) }),
  'rg-qdel': async (el, ctx) => {
    const it = (ctx.store.get(regieKey(ctx))?.queue || []).find((x) => x.id === el.dataset.id);
    await send(ctx, { action: 'queue', op: 'remove', id: el.dataset.id });
    if (it) {
      const item = { kind: it.kind, label: it.label, ...(it.kind === 'shot' ? { shot: it.shot } : {}), ...(it.kind === 'npc' ? { name: it.name, line: it.line } : {}), ...(it.ref ? { ref: typeof it.ref === 'object' ? it.ref.id : it.ref } : {}) };
      pushUndo(t('cin.rg.removed'), () => send(ctx, { action: 'queue', op: 'add', item }));
    }
  },
  'rg-auto': async (el, ctx) => {
    const k = el.dataset.k;
    await send(ctx, { action: 'auto', [k]: el.checked });
    if (k === 'voice') mic.share = el.checked;
  },
  'rg-mic': async (el, ctx) => {
    if (micOpen()) { micStop(); ctx.announce(t('cin.rg.micStopped')); app_render(ctx); return; }
    const ok = await micStart(ctx.cid);
    if (!ok) { ctx.toast(t('cin.rg.micDenied'), { type: 'warn' }); return; }
    ctx.announce(t('cin.rg.micStarted'));
    app_render(ctx);
  },
  'rg-opening': async (el, ctx) => {
    try { await send(ctx, { action: 'opening' }); ctx.toast(t('cin.rg.openingDone'), { type: 'ok' }); } catch (e) { if (e.status === 409) { ctx.toast(t('cin.rg.noSession'), { type: 'warn' }); return; } throw e; }
  },
  'rg-credits': async (el, ctx) => { await send(ctx, { action: 'credits' }); ctx.toast(t('cin.rg.creditsDone'), { type: 'ok' }); },
};
const app_render = (ctx) => ctx.set({ rgTick: Date.now() });

export const regieForms = {
  ...musiqueForms,
  'rg-timer': async (form, ctx, v) => {
    const minutes = Math.max(1, Math.min(REGIE.timerMin, Math.round(Number(v.minutes) || 0)));
    await send(ctx, { action: 'timer', minutes, label: String(v.label || '').trim() }, { undo: { label: t('cin.rg.timerGo'), run: again(ctx, { action: 'timer', minutes: 0 }) } });
    form.reset();
    ctx.announce(t('cin.rg.timerStarted', { n: minutes }));
  },
  'rg-npc': async (form, ctx, v, ev) => {
    const go = ev?.submitter?.value || 'say';
    const line = String(v.line || '').trim();
    const entryId = String(v.entryId || '');
    const name = String(v.name || '').trim();
    if (!line || (!entryId && !name)) { ctx.toast(t('cin.rg.npcMissing'), { type: 'warn' }); return; }
    try {
      if (go === 'queue') await send(ctx, { action: 'queue', op: 'add', item: { kind: 'npc', ...(entryId ? { ref: entryId } : { name }), line } });
      else await send(ctx, { action: 'npc', ...(entryId ? { entryId } : { name }), line });
    } catch (e) { if (e.status === 409) { ctx.toast(t('cin.rg.notPublishedHint'), { type: 'warn' }); return; } throw e; }
    form.querySelector('textarea').value = '';
    ctx.announce(t(go === 'queue' ? 'cin.rg.queued' : 'cin.rg.said'));
  },
  'rg-qadd': async (form, ctx, v) => {
    const [kind, val] = String(v.what || '').split(':');
    if (!kind || !val) return;
    const item = kind === 'shot' ? { kind, shot: val } : { kind, ref: val };
    await send(ctx, { action: 'queue', op: 'add', item });
    ctx.announce(t('cin.rg.queued'));
  },
};
