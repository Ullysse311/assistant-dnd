/* Musique de la table (4.0, chantier musique), côté MJ : bloc « Musique » du panneau « Régie » de l'écran du MJ (et de
   ses vues personnalisées). Fichier « _ » : pas une vue.
   - Spotify (le compte lié du MJ, et lui seul) : ce qui joue et sur quel appareil, choix de l'appareil Spotify Connect
     (télé, enceinte), précédent / lecture-pause / suivant, volume ; playlist de la campagne (créer, choisir une des
     siennes, lancer, changer) ; recherche de morceaux (10 résultats), ajout à la playlist, écoute.
   - YouTube : un lien collé (vidéo ou playlist) s'affiche sur l'écran de table, dans le coin choisi ; lecture, pause,
     volume, retrait.
   Données : GET /api/campaigns/:cid/musique (vue du MJ), GET …/musique/spotify/player (lecteur, relu après chaque
   geste et sur l'avis temps réel « musique »). Les erreurs du serveur (Premium, aucun appareil, compte à relier…) sont
   déjà claires et traduites : montrées telles quelles. */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { route } from '../core/router.js';
import { t } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { toast } from '../core/dom.js';
import { registerGlobalActions } from '../core/actions.js';
import { P } from '../core/icons.js';
import './_mj.js'; // icônes « play », « pause »
import { CORNERS, parseYoutube, durationText } from '../../../shared/musique.js';

// pictogrammes (dessins originaux, 24 × 24, trait) : précédent, suivant
P.muPrev ||= 'M6 5v14M19 5l-10 7 10 7z';
P.muNext ||= 'M18 5v14M5 5l10 7-10 7z';

export const muKey = (ctx) => ctx.path('/musique');
const playerKey = (ctx) => ctx.path('/musique/spotify/player');
const base = (cid) => `/api/campaigns/${cid}/musique`;

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  api.events.on((evt) => {
    if (!evt?.cid) return;
    if (evt.kind === 'musique') {
      store.invalidate(base(evt.cid), { exact: true });
      if (evt.action === 'live') store.invalidate(`${base(evt.cid)}/spotify/player`, { exact: true });
      if (evt.action === 'error' && evt.cid === route().cid) toast(t(`mu.err.${evt.code || 'spotify_error'}`), { type: 'warn' });
    } else if (evt.kind === 'campaign' || evt.kind === 'resync') store.invalidate(base(evt.cid));
  });
}
/** Spotify met un instant à changer d'état : le lecteur est relu un peu après le geste. */
function relire(ctx, ms = 700) {
  const k = playerKey(ctx);
  setTimeout(() => store.invalidate(k, { exact: true }), ms);
}

// ------------------------------------------------------------ Spotify
function spotifyHtml(ctx, v) {
  const { th, icon } = ctx;
  const sp = v.spotify || {};
  if (!sp.available) return '';
  if (!sp.linked) {
    return `<p class="hint" data-key="mu-link">${th('mu.linkFirst')} <a href="#/c/${esc(ctx.cid)}/settings/musique">${th('mu.linkGo')}</a></p>`;
  }
  const pq = ctx.use(playerKey(ctx), { ttl: 15000 });
  let player = '';
  if (pq.loading && !pq.data) player = `<span class="skel" style="width:60%"></span>`;
  else if (pq.error) player = `<div class="banner warn" role="status" data-key="mu-perr">${icon('x')}<div class="small">${esc(pq.error.message || '')}</div><button type="button" class="btn sm ghost" data-a="mu-refresh">${icon('refresh')}<span>${th('mu.refresh')}</span></button></div>`;
  else {
    const p = pq.data?.player || {};
    const devices = pq.data?.devices || [];
    const track = p.item ? t('mu.trackOf', { name: p.item.name, artists: p.item.artists.join(', ') }) : '';
    const now = p.item && p.device
      ? `<p class="mu-now" data-key="mu-now" aria-live="polite">${icon('volume')}<span>${th(p.playing ? 'mu.playingOn' : 'mu.pausedOn', { track, device: p.device.name })}</span></p>`
      : `<p class="mu-now muted" data-key="mu-now" aria-live="polite">${icon('volume')}<span>${th('mu.nothing')}</span></p>`;
    const other = v.live && !v.live.mine && v.live.playing ? `<p class="hint small" data-key="mu-other">${th('mu.other', { name: v.live.byName })}</p>` : '';
    const active = devices.find((d) => d.active);
    const devSel = devices.length
      ? `<div class="field" data-key="mu-dev"><label for="mu-dev-${esc(ctx.cid)}">${th('mu.device')}</label><div class="row nowrap"><select id="mu-dev-${esc(ctx.cid)}" data-a="mu-device">${active ? '' : `<option value="">${th('mu.devicePick')}</option>`}${devices.map((d) => `<option value="${esc(d.id)}"${d.active ? ' selected' : ''}${d.restricted ? ' disabled' : ''}>${esc(d.name)}</option>`).join('')}</select>
         <button type="button" class="btn sm ghost" data-a="mu-refresh" aria-label="${th('mu.refresh')}">${icon('refresh')}</button></div></div>`
      : `<p class="hint" data-key="mu-nodev">${th('mu.deviceNone')} <button type="button" class="btn sm ghost" data-a="mu-refresh">${icon('refresh')}<span>${th('mu.refresh')}</span></button></p>`;
    const vol = active?.volume != null && active.volumeOk
      ? `<div class="field mu-vol" data-key="mu-vol"><label for="mu-vol-${esc(ctx.cid)}" class="lbl">${th('mu.volume')} <output class="num">${active.volume} %</output></label><input type="range" id="mu-vol-${esc(ctx.cid)}" min="0" max="100" step="5" value="${active.volume}" data-a="mu-volume" aria-valuetext="${active.volume} %"></div>` : '';
    const ctl = `<div class="row wrap mu-ctl" data-key="mu-ctl">
      <button type="button" class="btn" data-a="mu-cmd" data-cmd="previous" aria-label="${th('mu.prev')}">${icon('muPrev')}</button>
      ${p.playing ? `<button type="button" class="btn" data-a="mu-cmd" data-cmd="pause">${icon('pause')}<span>${th('mu.pause')}</span></button>` : `<button type="button" class="btn primary" data-a="mu-cmd" data-cmd="resume">${icon('play')}<span>${th('mu.play')}</span></button>`}
      <button type="button" class="btn" data-a="mu-cmd" data-cmd="next" aria-label="${th('mu.next')}">${icon('muNext')}</button></div>`;
    player = `${now}${other}${devSel}${ctl}${vol}`;
  }
  // playlist de la campagne
  const pl = sp.playlist;
  const plHtml = pl
    ? `<p class="mu-pl" data-key="mu-pl"><span class="grow"><b>${esc(pl.name)}</b></span></p>
       <div class="row wrap" data-key="mu-pl-act"><button type="button" class="btn primary" data-a="mu-pl-play">${icon('play')}<span>${th('mu.pl.playIt')}</span></button>
       <a class="btn ghost" href="${esc(pl.url)}" target="_blank" rel="noopener noreferrer">${icon('link')}<span>${th('mu.pl.open')}</span></a>
       <button type="button" class="btn ghost" data-a="mu-pl-forget">${icon('edit')}<span>${th('mu.pl.forget')}</span></button></div>`
    : `<p class="hint" data-key="mu-pl-none">${th('mu.pl.none')}</p><div class="row wrap" data-key="mu-pl-new"><button type="button" class="btn" data-a="mu-pl-create">${icon('plus')}<span>${th('mu.pl.create')}</span></button><button type="button" class="btn ghost" data-a="mu-pl-choose">${icon('search')}<span>${th('mu.pl.choose')}</span></button></div>`;
  const choose = ctx.ui.muChoose ? chooseHtml(ctx) : '';
  // recherche
  const res = ctx.ui.muResults;
  const results = res ? (res.length ? `<ul class="list mu-results" data-key="mu-results">${res.map((x, i) => `<li data-key="mr-${i}"><span class="grow"><span class="t">${esc(x.name)}</span> <span class="s">${esc(x.artists.join(', '))} · ${esc(durationText(x.ms))}</span></span>
      <button type="button" class="btn sm ghost" data-a="mu-listen" data-uri="${esc(x.uri)}" aria-label="${esc(t('mu.listenOf', { name: x.name }))}">${icon('play')}</button>
      ${pl ? `<button type="button" class="btn sm" data-a="mu-add" data-uri="${esc(x.uri)}" aria-label="${esc(t('mu.addOf', { name: x.name }))}">${icon('plus')}</button>` : ''}</li>`).join('')}</ul>` : `<p class="muted small" data-key="mu-results">${th('mu.searchNone')}</p>`) : '';
  const search = `<form class="row nowrap mu-search" data-form="mu-search" data-key="mu-search"><label class="sr" for="mu-q-${esc(ctx.cid)}">${th('mu.search')}</label><input id="mu-q-${esc(ctx.cid)}" name="q" maxlength="100" placeholder="${th('mu.searchPh')}" autocomplete="off" data-keep="1"><button type="submit" class="btn">${icon('search')}<span>${th('mu.searchGo')}</span></button></form>`;
  return `<div class="mu-sp" data-key="mu-sp"><h4 class="mu-h">Spotify</h4>${player}
    <h4 class="mu-h">${th('mu.pl.title')}</h4>${plHtml}${choose}${search}${results}</div>`;
}
function chooseHtml(ctx) {
  const q = ctx.use(ctx.path('/musique/spotify/playlists'), { ttl: 30000 });
  if (q.loading && !q.data) return `<span class="skel" style="width:50%"></span>`;
  if (q.error) return `<p class="muted small">${esc(q.error.message || '')}</p>`;
  const items = q.data?.items || [];
  if (!items.length) return `<p class="muted small" data-key="mu-choose">${ctx.th('mu.pl.empty')}</p>`;
  return `<ul class="list mu-choose" data-key="mu-choose" aria-label="${ctx.th('mu.pl.chooseTitle')}">${items.map((p) => `<li data-key="mc-${esc(p.id)}"><span class="grow"><span class="t">${esc(p.name)}</span>${p.total != null ? ` <span class="s">${ctx.th('mu.pl.tracks', { n: p.total })}</span>` : ''}</span><button type="button" class="btn sm" data-a="mu-pl-pick" data-id="${esc(p.id)}">${ctx.th('mu.pl.pick')}</button></li>`).join('')}</ul>`;
}

// ------------------------------------------------------------ YouTube
function youtubeHtml(ctx, v) {
  const { th, icon } = ctx;
  const y = v.youtube;
  const corner = y?.corner || ctx.ui.muCorner || 'br';
  const corners = `<span class="seg sm" role="radiogroup" aria-label="${th('mu.yt.corner')}">${CORNERS.map((c) => `<label><input type="radio" name="mu-corner-${esc(ctx.cid)}" value="${c}" data-a="mu-yt-corner"${c === corner ? ' checked' : ''}><span>${th('mu.yt.c.' + c)}</span></label>`).join('')}</span>`;
  if (!y) {
    return `<div class="mu-yt" data-key="mu-yt"><h4 class="mu-h">${th('mu.yt.title')}</h4><p class="hint small">${th('mu.yt.hint')}</p>
      <form class="mu-ytf" data-form="mu-yt" data-key="mu-ytf"><div class="field"><label for="mu-yt-${esc(ctx.cid)}">${th('mu.yt.url')}</label><input id="mu-yt-${esc(ctx.cid)}" name="url" type="url" inputmode="url" maxlength="500" placeholder="https://www.youtube.com/watch?v=…" autocomplete="off" data-keep="1"></div>
      <div class="field"><span class="lbl">${th('mu.yt.corner')}</span>${corners}</div>
      <button type="submit" class="btn">${icon('play')}<span>${th('mu.yt.show')}</span></button></form></div>`;
  }
  const what = y.video ? t('mu.yt.video') : t('mu.yt.playlist');
  return `<div class="mu-yt" data-key="mu-yt"><h4 class="mu-h">${th('mu.yt.title')}</h4>
    <p class="mu-now" data-key="mu-yt-on"><span>${th('mu.yt.on', { what })}</span> <a href="${esc(y.link)}" target="_blank" rel="noopener noreferrer">${esc(y.title || y.link)}</a></p>
    <div class="row wrap mu-ctl" data-key="mu-yt-ctl">${y.playing ? `<button type="button" class="btn" data-a="mu-yt" data-cmd="pause">${icon('pause')}<span>${th('mu.pause')}</span></button>` : `<button type="button" class="btn primary" data-a="mu-yt" data-cmd="play">${icon('play')}<span>${th('mu.play')}</span></button>`}
    <button type="button" class="btn ghost" data-a="mu-yt" data-cmd="hide">${icon('x')}<span>${th('mu.yt.hide')}</span></button></div>
    <div class="field mu-vol" data-key="mu-yt-vol"><label for="mu-ytv-${esc(ctx.cid)}" class="lbl">${th('mu.volume')} <output class="num">${y.volume} %</output></label><input type="range" id="mu-ytv-${esc(ctx.cid)}" min="0" max="100" step="5" value="${y.volume}" data-a="mu-yt-volume" aria-valuetext="${y.volume} %"></div>
    <div class="field"><span class="lbl">${th('mu.yt.corner')}</span>${corners}</div></div>`;
}

/** Bloc « Musique » de la régie (MJ ; rien si le module « Ambiance sonore » est éteint ou sans droit). */
export function musiqueBlock(ctx) {
  wire();
  const q = ctx.use(muKey(ctx), { ttl: 15000 });
  if (q.loading && !q.data) return '';
  if (q.error || !q.data) return '';
  const v = q.data;
  return `<section class="mh-sub mu-sec" aria-labelledby="mu-h-${esc(ctx.cid)}" data-key="mu-sec"><h3 id="mu-h-${esc(ctx.cid)}" class="cin-rg-h">${ctx.th('mu.title')}</h3>
    ${spotifyHtml(ctx, v)}${youtubeHtml(ctx, v)}<p class="hint small">${ctx.th('mu.oneSound')}</p></section>`;
}

/** Bouton « Musique » de la scène en cours (plan de séance) : lance sa musique d'un toucher. */
export function sceneMusicButton(ctx, scene) {
  const m = scene?.music;
  if (!m || !['spotify', 'youtube'].includes(m.kind)) return '';
  const data = m.kind === 'spotify' ? `data-uri="${esc(m.uri || '')}"` : `data-video="${esc(m.video || '')}" data-list="${esc(m.list || '')}"`;
  return `<button type="button" class="btn sm mu-scenebtn" data-a="mu-scene" data-kind="${esc(m.kind)}" ${data} data-title="${esc(m.title || scene.title || '')}" aria-label="${ctx.th('mu.scene.playOf', { title: scene.title || '' })}">${ctx.icon('volume')}<span>${ctx.th('mu.scene.play')}</span><small>${ctx.th(m.kind === 'spotify' ? 'mu.scene.spotify' : 'mu.scene.youtube')}</small></button>`;
}

// ------------------------------------------------------------ gestes
const cidOf = () => route().cid;
async function spotifyCmd(ctx, body) {
  const cid = ctx.cid || cidOf();
  await api.post(`${base(cid)}/spotify/player`, body, { queue: false, label: 'musique' });
  relire(ctx);
}
async function yt(ctx, body) {
  const cid = ctx.cid || cidOf();
  const v = await api.post(`${base(cid)}/youtube`, body, { queue: false, label: 'musique' });
  store.set(base(cid), v);
}
export const musiqueActions = {
  'mu-refresh': (el, ctx) => { store.invalidate(playerKey(ctx), { exact: true }); },
  'mu-cmd': async (el, ctx) => { el.disabled = true; try { await spotifyCmd(ctx, { action: el.dataset.cmd }); } finally { if (el.isConnected) el.disabled = false; } },
  'mu-device': async (el, ctx) => { if (el.value) await spotifyCmd(ctx, { action: 'device', deviceId: el.value }); },
  'mu-volume': async (el, ctx) => { await spotifyCmd(ctx, { action: 'volume', volume: Number(el.value) }); },
  'mu-listen': async (el, ctx) => { await spotifyCmd(ctx, { action: 'play', uri: el.dataset.uri }); ctx.announce?.(t('mu.started')); },
  'mu-add': async (el, ctx) => {
    el.disabled = true;
    await api.post(`${base(ctx.cid)}/spotify/playlist/items`, { uris: [el.dataset.uri] }, { queue: false, label: 'musique' });
    toast(t('mu.added'), { type: 'ok' });
  },
  'mu-pl-play': async (el, ctx) => { await spotifyCmd(ctx, { action: 'play', playlist: true }); ctx.announce?.(t('mu.started')); },
  'mu-pl-create': async (el, ctx) => {
    el.disabled = true;
    try {
      const v = await api.put(`${base(ctx.cid)}/spotify/playlist`, { create: true }, { queue: false, label: 'musique' });
      store.set(base(ctx.cid), v);
      toast(t('mu.pl.created', { name: v.spotify?.playlist?.name || '' }), { type: 'ok' });
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'mu-pl-choose': (el, ctx) => { ctx.set({ muChoose: !ctx.ui.muChoose }); },
  'mu-pl-pick': async (el, ctx) => {
    const v = await api.put(`${base(ctx.cid)}/spotify/playlist`, { id: el.dataset.id }, { queue: false, label: 'musique' });
    store.set(base(ctx.cid), v);
    ctx.set({ muChoose: false });
  },
  'mu-pl-forget': async (el, ctx) => {
    const v = await api.del(`${base(ctx.cid)}/spotify/playlist`, { queue: false, label: 'musique' });
    store.set(base(ctx.cid), v);
  },
  'mu-scene': async (el, ctx) => {
    el.disabled = true;
    try {
      if (el.dataset.kind === 'spotify') await spotifyCmd(ctx, { action: 'play', uri: el.dataset.uri });
      else await yt(ctx, { action: 'show', video: el.dataset.video || null, list: el.dataset.list || null, title: el.dataset.title || '' });
      toast(t('mu.started'), { type: 'ok' });
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'mu-yt': async (el, ctx) => { await yt(ctx, { action: el.dataset.cmd }); },
  'mu-yt-volume': async (el, ctx) => { await yt(ctx, { action: 'volume', volume: Number(el.value) }); },
  'mu-yt-corner': async (el, ctx) => {
    ctx.ui.muCorner = el.value;
    if ((store.get(base(ctx.cid)) || {}).youtube) await yt(ctx, { action: 'corner', corner: el.value });
  },
};
export const musiqueForms = {
  'mu-search': async (form, ctx, v) => {
    const q = String(v.q || '').trim();
    if (!q) return;
    const r = await api.get(`${base(ctx.cid)}/spotify/search?q=${encodeURIComponent(q)}`);
    ctx.set({ muResults: r.items || [] });
  },
  'mu-yt': async (form, ctx, v) => {
    const url = String(v.url || '').trim();
    if (!parseYoutube(url)) { toast(t('mu.yt.bad'), { type: 'warn' }); return; }
    const corner = form.querySelector('input[type="radio"]:checked')?.value || ctx.ui.muCorner || 'br';
    await yt(ctx, { action: 'show', url, corner });
    form.reset();
  },
};
// les mêmes gestes partout où le bloc est dessiné (écran du MJ, vues personnalisées)
registerGlobalActions(musiqueActions);
