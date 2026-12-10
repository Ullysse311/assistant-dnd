/* Équipe « MJ et organisation » : morceaux partagés par ses vues et ses modules (fichier « _ » : non enregistré).
   Icônes originales, en-têtes, états vides, visibilité, écriture de data avec fusion sur conflit (409),
   confirmation Slack montrant le texte exact, envoi de fichiers, zoom et déplacement (souris, doigt, clavier),
   visionneuse plein écran, chargement des données SRD locales. */
import { P } from '../core/icons.js';
import { views } from '../core/app.js';
import { viewOn } from '../core/modules.js';
import { esc, clone, rand, ls } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { store } from '../core/store.js';
import { registerGlobalActions } from '../core/actions.js';
import { videHtml, erreurHtml, exempleDe } from './_vide.js';
import { refUrl, currentRuleset, currentRulesetInfo, currentCampaignId, homebrewOnly } from '../core/ruleset.js';
import { loadData } from '../core/srd-vf.js';

// ------------------------------------------------------------ icônes (24×24, trait, dessins originaux)
Object.assign(P, {
  mjScreen: 'M3 5l5 2v13l-5-2zM8 7l5-2v13l-5 2zM13 5l5 2v13l-5-2zM18 7l3-1v13l-3 1',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5v14M15.5 5v14',
  mjInbox: 'M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5',
  mjLetter: 'M4 6h16v12H4zM4 7l8 6 8-6M15 15.5a1.5 1.5 0 1 0 0-.01',
  mjSwords: 'M4 4l10 10M4 4v4M4 4h4M20 4L10 14M20 4v4M20 4h-4M7 17l-3 3M17 17l3 3M8 13l3 3M16 13l-3 3',
  mjWand: 'M4 20L15 9M13 7l4 4M18 3v3M21 6h-3M19 10v2M12 3v2M9 5h2',
  mjCompass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  mjTomb: 'M6 21V10a6 6 0 0 1 12 0v11M4 21h16M12 8v6M9.5 10.5h5',
  mjTrophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6',
  mjArms: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM12 3v18M5 11h14',
  mjUpload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  mjDownload: 'M12 4v12M7 11l5 5 5-5M4 16v4h16v-4',
  mjZoomIn: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM20 20l-4.8-4.8M10.5 8v5M8 10.5h5',
  mjZoomOut: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM20 20l-4.8-4.8M8 10.5h5',
  mjFit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  mjRoute: 'M4 19c4-1 3-6 8-7s5-5 8-7M4 19h.01M20 5h.01M12 12h.01',
  mjZone: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v6M9 12h6',
  mjSkull: 'M12 3a8 8 0 0 0-8 8c0 3 1.5 5 4 6v3h8v-3c2.5-1 4-3 4-6a8 8 0 0 0-8-8zM9 11h.01M15 11h.01M10 20v-2M14 20v-2',
  mjPaw: 'M8 10a1.5 2 0 1 0 0-.01M16 10a1.5 2 0 1 0 0-.01M5 14a1.5 2 0 1 0 0-.01M19 14a1.5 2 0 1 0 0-.01M12 13c-3 0-5 4-4 6s3 1 4 1 3 1 4-1-1-6-4-6z',
  mjCoins: 'M9 5c2.8 0 5 1.1 5 2.5S11.8 10 9 10 4 8.9 4 7.5 6.2 5 9 5zM4 7.5v4C4 12.9 6.2 14 9 14M4 11.5v4C4 16.9 6.2 18 9 18M15 12c2.8 0 5 1.1 5 2.5S17.8 17 15 17s-5-1.1-5-2.5 2.2-2.5 5-2.5zM10 14.5v3c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-3',
  mjQuote: 'M5 18c2-1 3-3 3-6H5V6h6v6c0 4-2 6-6 7zM14 18c2-1 3-3 3-6h-3V6h6v6c0 4-2 6-6 7z',
  mjD20: 'M12 2l9 5v10l-9 5-9-5V7zM12 6l5 9H7zM3 7l4 8M21 7l-4 8M12 22v-7',
  mjFile: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h4',
  mjImage: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  mjBell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  mjFlag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  mjHand: 'M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2 8-6 8-3 0-4-2-6-5l-2-4a1.5 1.5 0 0 1 2.5-1.5L8 13',
  mjTavern: 'M5 9h11v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM16 11h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2M5 9c0-2 1.5-3 3-2.5C8.5 4.5 11 4 12.5 5.5 14 5 16 6 16 9M9 12v6M12 12v6',
  mjGem: 'M6 4h12l3 5-9 11L3 9zM3 9h18M9 4l3 5 3-5M12 9v11',
  mjVoice: 'M12 4a3 3 0 0 0-3 3v4a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  mjNext: 'M6 5l8 7-8 7zM17 5v14',
  mjPrev: 'M18 5l-8 7 8 7zM7 5v14',
  mjChecklist: 'M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9',
  // 3.2 (lot 10, mj-carnet) : bibliothèque du MJ, carnet de bord, projecteurs, brouillon de session
  mjShelf: 'M3 20h18M5 5h3v15H5zM9 7h3v13H9zM14.6 6.4l2.9-.8 3.4 13.6-2.9.8z',
  mjLogbook: 'M6 3h11a2 2 0 0 1 2 2v16H8a2 2 0 0 1-2-2zM6 19a2 2 0 0 1 2-2h11M10 7h6M10 11h4',
  mjSpot: 'M12 3v3M5.6 5.6l2.1 2.1M18.4 5.6l-2.1 2.1M8 14a4 4 0 1 1 8 0v2H8zM9 19h6M10 21h4',
  mjDraft: 'M5 4h10l4 4v12H5zM14 4v5h5M8 13h3M8 17h6M16 12l1.5-1.5',
});
/** Icônes des succès du serveur (noms du service) → nos dessins. */
export const ACH_ICONS = { calendar: 'calendar', scroll: 'scroll', flame: 'flame', paw: 'mjPaw', coins: 'mjCoins', quote: 'mjQuote', skull: 'mjSkull', d20: 'mjD20', compass: 'mjCompass' };

// ------------------------------------------------------------ rôles et membres
export const isGm = (ctx) => ctx.role === 'gm';
// campagne archivée (2.6) : lecture seule, le serveur refuse l'écriture → gestes d'écriture masqués (revue de l'interface, 2.10)
export const canCreate = (ctx) => !!ctx.role && ctx.role !== 'guest' && !ctx.campaign?.archivedAt;
export const members = (ctx) => ctx.campaign?.members || [];
export function memberName(ctx, uid) {
  const m = members(ctx).find((x) => x.id === uid);
  return m ? m.displayName || m.username : '?';
}
export const gmIds = (ctx) => new Set(members(ctx).filter((m) => m.role === 'gm').map((m) => m.id));
/** Joueurs et MJ (les invités ne répondent pas aux sondages ni ne s'inscrivent). */
export const activeMembers = (ctx) => members(ctx).filter((m) => m.role !== 'guest');

// ------------------------------------------------------------ morceaux d'interface
export function head(ctx, titleKey, introKey, tools = '', iconName = '') {
  return `<header class="view-h" data-key="head"><div><h1>${iconName ? `<span class="mj-h-ic">${ctx.icon(iconName)}</span>` : ''}${ctx.th(titleKey)}</h1>${introKey ? `<p>${ctx.th(introKey)}</p>` : ''}</div>${tools ? `<div class="row">${tools}</div>` : ''}</header>`;
}
export const skel = (n = 3) => `<div class="card" aria-busy="true" aria-label="${th('mj.loading')}">${Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[60, 90, 75, 40][i % 4]}%"></span>`).join('')}</div>`;
export const skelLines = (n = 2) => Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[70, 90, 55][i % 3]}%"></span>`).join('');
export function errBox(ctx, err, key = '') {
  return erreurHtml(err, { forme: 'bandeau', key, retry: { a: 'mj-retry' } });
}
// 2.10 (revue) : « Réessayer » relit ce qui a échoué (l'écran ne connaît pas toujours la clé de sa donnée)
registerGlobalActions({ 'mj-retry': () => store.retryFailed() });
export function emptyBox(ctx, textKey, btn = '', vars) {
  return videHtml({ texte: ctx.t(textKey, vars), exemple: exempleDe(textKey, vars), action: btn, sujet: 'mj', cls: 'mj-empty', key: '', carte: false });
}
/** Écran réservé au MJ (lien direct d'un joueur) : rien n'est chargé. */
export function gmOnly(ctx) {
  return `<div class="card empty" data-key="gm-only"><p>${ctx.icon('lock')}</p><p><b>${ctx.th('mj.gmOnly')}</b></p><p class="muted">${ctx.th('mj.gmOnly.hint')}</p><a class="btn primary" href="${esc(ctx.href({ cid: ctx.cid }))}">${ctx.icon('home')}<span>${ctx.th('nav.dashboard')}</span></a></div>`;
}
const VIS_ICON = { private: 'lock', gm: 'eye', group: 'users', custom: 'user' };
export function visPill(ctx, e) {
  const v = VIS_ICON[e.visibility] ? e.visibility : 'private';
  return `<span class="pill line mj-vis mj-vis-${v}" title="${ctx.th('vis.long.' + (v === 'custom' ? 'private' : v))}">${ctx.icon(VIS_ICON[v])}${ctx.th(v === 'custom' ? 'mj.vis.custom' : 'vis.' + v)}</span>`;
}
/** « Publié par X · il y a 3 min » (qui a partagé quoi). */
export function byline(ctx, e, { verb = 'by' } = {}) {
  const who = e.ownerName || memberName(ctx, e.ownerId);
  const when = e.revealedAt && e.visibility === 'group' ? e.revealedAt : e.createdAt;
  return `<span class="small muted mj-by">${ctx.th(verb === 'revealed' ? 'mj.revealedBy' : 'mj.by', { name: who })}${when ? ` · <time datetime="${esc(when)}">${esc(ctx.fmtRel(when))}</time>` : ''}</span>`;
}
export const charName = (chars, id) => (chars || []).find((c) => c.id === id)?.name || '';
export const fmtSlot = (ctx, date, time) => {
  if (!date) return '';
  const d = new Date(`${date}T${time || '12:00'}:00`);
  if (Number.isNaN(d.getTime())) return `${date} ${time || ''}`.trim();
  return ctx.fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' }) + (time ? ' · ' + ctx.fmtDate(d, 'time') : '');
};
export const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// ------------------------------------------------------------ écritures
/** Invalide les listes d'entrées (la mise à jour SSE suivra de toute façon). */
export const refreshEntries = (ctx) => ctx.store.invalidate(ctx.path('/entries'));

/**
 * Modifie data d'une entrée sans écraser le travail d'un autre : PATCH { data, ifVersion } ;
 * sur conflit 409, rejoue la même opération sur la version du serveur (fusion), deux fois au plus.
 * mutate(dataCopy, entry) renvoie la nouvelle data (ou modifie la copie). extra : autres champs (title, visibility…).
 */
export async function patchData(ctx, entry, mutate, { extra = {}, label = 'mj' } = {}) {
  let cur = entry;
  for (let attempt = 0; attempt < 3; attempt++) {
    const d = clone(cur.data || {});
    const next = mutate(d, cur) || d;
    try {
      const res = await ctx.api.patch(ctx.path(`/entries/${cur.id}`), { ...extra, data: next, ifVersion: cur.version }, { queue: false, label });
      refreshEntries(ctx);
      return res;
    } catch (e) {
      if (e.status === 409 && e.current) { cur = e.current; continue; }
      throw e;
    }
  }
  throw new Error(t('mj.err.conflict'));
}

/**
 * Conflit sur un texte (note de préparation…) : garder la mienne, prendre la leur ou fusionner (les deux textes
 * réunis pour retouche). Résout 'mine' | 'theirs' | 'merge' | null.
 */
export function askConflict(ctx, mine, theirs) {
  return new Promise((res) => {
    const s = sheet({
      title: `${ctx.icon('refresh')} ${ctx.th('mj.conflict.title')}`, wide: true,
      body: `<p>${ctx.th('mj.conflict.intro')}</p><div class="mj-cols2"><div><h3>${ctx.th('mj.conflict.mine')}</h3><div class="card inner prose small">${ctx.md(mine)}</div></div><div><h3>${ctx.th('mj.conflict.theirs')}</h3><div class="card inner prose small">${ctx.md(theirs)}</div></div></div>`,
      foot: `<button type="button" class="btn ghost" data-v="theirs">${ctx.th('mj.conflict.takeTheirs')}</button><button type="button" class="btn" data-v="merge">${ctx.th('mj.conflict.merge')}</button><button type="button" class="btn primary" data-v="mine">${ctx.th('mj.conflict.keepMine')}</button>`,
      onClose: (v) => res(v || null),
    });
    s.el.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => s.close(b.dataset.v); });
  });
}

/** Confirmation avant la première publication au groupe (par utilisateur, mémorisée sur l'appareil). */
export async function confirmPublish(ctx, text) {
  const k = `gdg.mj.published.${ctx.me?.id || 'x'}`;
  if (ls.get(k, false)) return true;
  const ok = await ctx.confirm(text || t('mj.publish.confirm'), { title: t('mj.publish.title'), ok: t('mj.publish.ok') });
  if (ok) ls.set(k, true);
  return ok;
}

/**
 * Slack : montre le texte EXACT (modifiable) et n'envoie qu'après le clic « Envoyer sur Slack ».
 * POST …/slack { text, confirm: true }. Résout true si envoyé.
 */
/**
 * Slack configuré pour la campagne (webhook enregistré) ? Sans lui, aucun geste « Annoncer sur Slack » n'est proposé
 * ni ouvert d'office (QA MJ-15). use : lecture pour le rendu ; slackReady : vérification avant un geste.
 */
export const slackConfigured = (ctx) => !!ctx.use(ctx.path('/slack'), { ttl: 10 * 60 * 1000 }).data?.configured;
export async function slackReady(ctx) {
  try { return !!(await ctx.store.fetch(ctx.path('/slack')))?.configured; } catch (e) { return false; }
}
export function slackConfirm(ctx, text) {
  return new Promise((res) => {
    let sent = false;
    const s = sheet({
      title: `${ctx.icon('send')} ${ctx.th('mj.slack.title')}`, wide: true, cls: 'mj-slack',
      body: `<p>${ctx.th('mj.slack.intro')}</p><label class="sr" for="mj-slack-text">${ctx.th('mj.slack.text')}</label><textarea id="mj-slack-text" rows="7" maxlength="3000" class="mj-slack-text">${esc(text)}</textarea><p class="hint">${ctx.th('mj.slack.hint')}</p><div class="form-err" role="alert"></div>`,
      foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-send>${ctx.icon('send')}<span>${ctx.th('mj.slack.send')}</span></button>`,
      onClose: () => res(sent),
    });
    const btn = s.el.querySelector('[data-send]');
    btn.onclick = async () => {
      const body = s.el.querySelector('textarea').value.trim();
      if (!body) return;
      btn.disabled = true;
      try {
        await ctx.api.post(ctx.path('/slack'), { text: body, confirm: true }, { queue: false, label: 'slack' });
        sent = true;
        ctx.toast(t('mj.slack.sent'), { type: 'ok' });
        s.close(true);
      } catch (e) {
        btn.disabled = false;
        s.el.querySelector('.form-err').textContent = e.code === 'slack_unconfigured' ? t('mj.slack.unconfigured') : e.message;
      }
    };
  });
}
/** Lien d'agenda (export ICS des sessions et expéditions lisibles). */
export const icsUrl = (ctx) => ctx.path('/export?format=ics&scope=readable');
export const icsLink = (ctx, cls = 'btn sm ghost') => `<a class="${cls}" href="${esc(icsUrl(ctx))}" download="grimoire.ics">${ctx.icon('calendar')}<span>${ctx.th('mj.ics')}</span></a>`;

// ------------------------------------------------------------ fichiers
export const assetUrl = (ctx, id) => ctx.path(`/assets/${encodeURIComponent(id)}`);
/** Envoie un fichier (image ou PDF) : { id, url, mime, size }. Pas de file d'attente hors ligne (fichier). */
export async function uploadFile(ctx, file, visibility = 'private') {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('visibility', visibility);
  fd.append('name', file.name || '');
  return ctx.api.post(ctx.path('/assets'), fd, { queue: false, label: 'asset' });
}
/** Dimensions naturelles d'une image locale (avant envoi). */
export function imageSize(file) {
  return new Promise((res) => {
    if (!file || !/^image\//.test(file.type)) { res(null); return; }
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { res({ width: im.naturalWidth, height: im.naturalHeight }); URL.revokeObjectURL(url); };
    im.onerror = () => { res(null); URL.revokeObjectURL(url); };
    im.src = url;
  });
}
export const MAX_MB = 8;

// ------------------------------------------------------------ données SRD locales (servies sous /data, gardées en cache)
// 4.0 : en français, fiches avec les textes officiels du SRD français (vf, core/srd-vf.js)
const jsonLoader = (url) => () => loadData(url);
// monstres : ceux de la version de règles de la campagne (core/ruleset.js) et ses monstres maison (sauf genre « maison
// seulement » : alors les maison seuls) ; règles : budget de rencontre du SRD 5.2.1. Clé sous …/homebrew : rechargée
// quand le contenu maison change (événement temps réel « homebrew »).
export const monstersKey = () => (currentCampaignId() ? `/api/campaigns/${currentCampaignId()}/homebrew/monsters?src=${refUrl('srd-monstres.json')}` : refUrl('srd-monstres.json'));
export async function loadMergedMonsters() {
  const url = refUrl('srd-monstres.json');
  const cid = currentCampaignId();
  const base = homebrewOnly().includes('monstre') ? [] : await jsonLoader(url)();
  if (!cid) return base;
  const hb = await fetch(`/api/campaigns/${encodeURIComponent(cid)}/homebrew?kind=monstre`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { items: [] })).catch(() => ({ items: [] }));
  return [...(hb.items || []).map((x) => x.data).filter((m) => !m.statsHidden), ...base];
}
export const useMonsters = (ctx) => ctx.use(monstersKey(), { loader: loadMergedMonsters, ttl: Infinity });
export const useRules = (ctx) => ctx.use('/data/srd-regles.json', { loader: jsonLoader('/data/srd-regles.json'), ttl: Infinity });
export const SRD_ATTRIB_KEY = 'mj.srdAttrib';
/** Attribution de la version de règles de la campagne (texte exigé par la licence, en anglais, échappé). */
export const srdAttribHtml = (ctx) => (currentRuleset() === 'srd52' ? ctx.th(SRD_ATTRIB_KEY) : currentRulesetInfo().attribution.split('\n\n').map(ctx.esc).join('<br>'));
/** Modificateur de caractéristique. */
export const abMod = (score) => Math.floor(((Number(score) || 10) - 10) / 2);
/** Jet d'initiative d'une créature (d20 + modificateur de DEX). */
export const rollInit = (dexScore) => rand(20) + abMod(dexScore);

// ------------------------------------------------------------ zoom et déplacement (carte, visionneuse)
const PZ = new Map(); // id → { x, y, s }
let pzReady = false;
const pzState = (id) => { if (!PZ.has(id)) PZ.set(id, { x: 0, y: 0, s: 1 }); return PZ.get(id); };
export const pzGet = (id) => ({ ...pzState(id) });
export const pzStyle = (id) => { const p = pzState(id); return `transform:translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) scale(${p.s.toFixed(3)});--pz-s:${p.s.toFixed(3)}`; };
const MIN_S = 1, MAX_S = 8;
function pzClamp(el, p) {
  p.s = Math.min(MAX_S, Math.max(MIN_S, p.s));
  const w = el.clientWidth, h = el.clientHeight;
  p.x = Math.min(0, Math.max(w - w * p.s, p.x));
  p.y = Math.min(0, Math.max(h - h * p.s, p.y));
}
function pzApply(el, id) {
  const layer = el.querySelector(':scope > .mj-pz-layer');
  if (!layer) return;
  const p = pzState(id);
  pzClamp(el, p);
  layer.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) scale(${p.s.toFixed(3)})`;
  layer.style.setProperty('--pz-s', p.s.toFixed(3));
  el.dataset.zoomed = p.s > 1.01 ? '1' : '0';
}
const pzEl = (id) => document.querySelector(`.mj-pz[data-pz="${CSS.escape(id)}"]`);
/** Zoom d'un facteur autour d'un point (coordonnées dans le cadre ; centre par défaut). */
export function pzZoom(id, factor, cx, cy) {
  const el = pzEl(id);
  if (!el) return;
  const p = pzState(id);
  const px = cx ?? el.clientWidth / 2, py = cy ?? el.clientHeight / 2;
  const s2 = Math.min(MAX_S, Math.max(MIN_S, p.s * factor));
  p.x = px - (px - p.x) * (s2 / p.s);
  p.y = py - (py - p.y) * (s2 / p.s);
  p.s = s2;
  pzApply(el, id);
}
export function pzReset(id) { PZ.set(id, { x: 0, y: 0, s: 1 }); const el = pzEl(id); if (el) pzApply(el, id); }
/** Centre la vue sur un point relatif (0..1) avec un zoom minimal. */
export function pzFocus(id, rx, ry, minScale = 2.5) {
  const el = pzEl(id);
  if (!el) return;
  const p = pzState(id);
  p.s = Math.max(p.s, minScale);
  p.x = el.clientWidth / 2 - rx * el.clientWidth * p.s;
  p.y = el.clientHeight / 2 - ry * el.clientHeight * p.s;
  pzApply(el, id);
}
/** Le dernier geste a-t-il déplacé la vue (pour ignorer le « clic » qui le termine) ? */
let lastDragAt = 0;
export const pzJustDragged = () => Date.now() - lastDragAt < 250;
/** Point relatif (0..1) d'un événement de pointeur sur le calque transformé. */
export function pzPoint(el, ev) {
  const layer = el.closest('.mj-pz')?.querySelector(':scope > .mj-pz-layer') || el;
  const r = layer.getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
}
/** Écouteurs uniques (délégation) : glisser au doigt ou à la souris, pincer, molette. */
export function installPanZoom() {
  if (pzReady) return;
  pzReady = true;
  const ptrs = new Map();
  let g = null; // geste en cours { el, id, x0, y0, px, py, dist, moved }
  document.addEventListener('pointerdown', (ev) => {
    const el = ev.target.closest?.('.mj-pz');
    if (!el || ev.button > 0) return;
    if (ev.target.closest('button, a, input, select, textarea, label')) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const id = el.dataset.pz;
    const p = pzState(id);
    if (ptrs.size === 1) g = { el, id, x0: ev.clientX, y0: ev.clientY, px: p.x, py: p.y, moved: false, pinch: null };
    else if (ptrs.size === 2 && g) {
      const [a, b] = Array.from(ptrs.values());
      g.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: p.s };
    }
  });
  document.addEventListener('pointermove', (ev) => {
    if (!g || !ptrs.has(ev.pointerId)) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const p = pzState(g.id);
    const r = g.el.getBoundingClientRect();
    if (ptrs.size >= 2 && g.pinch) {
      const [a, b] = Array.from(ptrs.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      const s2 = Math.min(MAX_S, Math.max(MIN_S, g.pinch.s * (dist / g.pinch.dist)));
      p.x = cx - (cx - p.x) * (s2 / p.s); p.y = cy - (cy - p.y) * (s2 / p.s); p.s = s2;
      g.moved = true;
      pzApply(g.el, g.id);
      return;
    }
    const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0;
    if (!g.moved && Math.hypot(dx, dy) < 6) return;
    if (!g.moved) { g.moved = true; try { g.el.setPointerCapture(ev.pointerId); } catch (e) { /* relâché */ } }
    p.x = g.px + dx; p.y = g.py + dy;
    pzApply(g.el, g.id);
  });
  const end = (ev) => {
    if (!ptrs.has(ev.pointerId)) return;
    ptrs.delete(ev.pointerId);
    if (g?.moved) lastDragAt = Date.now();
    if (!ptrs.size) g = null;
    else if (g) { const [a] = Array.from(ptrs.values()); const p = pzState(g.id); g = { ...g, x0: a.x, y0: a.y, px: p.x, py: p.y, pinch: null }; }
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('wheel', (ev) => {
    const el = ev.target.closest?.('.mj-pz');
    if (!el || !(ev.ctrlKey || el.dataset.wheel === '1' || el.dataset.zoomed === '1')) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    pzZoom(el.dataset.pz, ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });
  // le calque transformé suit la taille de la fenêtre
  window.addEventListener('resize', () => { for (const id of PZ.keys()) { const el = pzEl(id); if (el) pzApply(el, id); } });
}
/** Raccourcis clavier d'un cadre (data-keys="pz") : flèches, + / −, 0. Renvoie vrai si la touche est traitée. */
export function pzKeys(ev, el) {
  const id = el.dataset.pz;
  const p = pzState(id);
  const step = 50;
  switch (ev.key) {
    case 'ArrowLeft': p.x += step; break;
    case 'ArrowRight': p.x -= step; break;
    case 'ArrowUp': p.y += step; break;
    case 'ArrowDown': p.y -= step; break;
    case '+': case '=': pzZoom(id, 1.25); return true;
    case '-': case '_': pzZoom(id, 1 / 1.25); return true;
    case '0': pzReset(id); return true;
    default: return false;
  }
  pzApply(el, id);
  return true;
}
/** Barre d'outils de zoom (boutons). */
export function pzTools(ctx, id) {
  return `<div class="mj-pz-tools" role="group" aria-label="${ctx.th('mj.zoom.tools')}">
    <button type="button" class="iconbtn bordered" data-a="mj-pz" data-pz-id="${esc(id)}" data-op="in" aria-label="${ctx.th('mj.zoom.in')}" title="${ctx.th('mj.zoom.in')}">${ctx.icon('mjZoomIn')}</button>
    <button type="button" class="iconbtn bordered" data-a="mj-pz" data-pz-id="${esc(id)}" data-op="out" aria-label="${ctx.th('mj.zoom.out')}" title="${ctx.th('mj.zoom.out')}">${ctx.icon('mjZoomOut')}</button>
    <button type="button" class="iconbtn bordered" data-a="mj-pz" data-pz-id="${esc(id)}" data-op="reset" aria-label="${ctx.th('mj.zoom.reset')}" title="${ctx.th('mj.zoom.reset')}">${ctx.icon('mjFit')}</button></div>`;
}
/** Action commune des boutons de zoom. */
export function pzAction(el) {
  const id = el.dataset.pzId;
  if (el.dataset.op === 'in') pzZoom(id, 1.4);
  else if (el.dataset.op === 'out') pzZoom(id, 1 / 1.4);
  else pzReset(id);
}

// ------------------------------------------------------------ visionneuse plein écran (documents révélés)
/**
 * Ouvre un document : image (zoom au doigt, à la molette, aux boutons ou au clavier), PDF (lien) ou texte.
 * doc : { title, body, url, mime, by }
 */
export function viewer(ctx, doc) {
  installPanZoom();
  const id = 'viewer';
  pzReset(id);
  const isImg = /^image\//.test(doc.mime || '');
  const isPdf = doc.mime === 'application/pdf';
  const img = isImg ? `<div class="mj-viewer-stage">${pzTools(ctx, id)}<div class="mj-pz mj-pz-viewer" data-pz="${id}" data-wheel="1" tabindex="0" data-keys="pz" role="img" aria-label="${esc(doc.title)}"><div class="mj-pz-layer" style="${pzStyle(id)}"><img src="${esc(doc.url)}" alt="${esc(doc.title)}" draggable="false"></div></div><p class="hint">${ctx.th('mj.zoom.hint')}</p></div>` : '';
  const pdf = isPdf ? `<p><a class="btn primary" href="${esc(doc.url)}" target="_blank" rel="noopener">${ctx.icon('mjFile')}<span>${ctx.th('mj.doc.openPdf')}</span></a></p>` : '';
  const text = doc.body ? `<div class="prose mj-letter">${ctx.md(doc.body)}</div>` : '';
  const s = sheet({
    title: `${ctx.icon(isImg ? 'mjImage' : isPdf ? 'mjFile' : 'mjLetter')} ${esc(doc.title)}`, wide: true, cls: 'mj-viewer',
    body: `${img}${pdf}${text}${doc.by ? `<p class="small muted">${doc.by}</p>` : ''}`,
    foot: `${doc.url ? `<a class="btn ghost" href="${esc(doc.url)}" target="_blank" rel="noopener" download>${ctx.icon('mjDownload')}<span>${ctx.th('mj.doc.download')}</span></a>` : ''}<button type="button" class="btn primary" data-close>${ctx.th('ui.close')}</button>`,
  });
  // raccourcis clavier du cadre (la feuille est hors de la vue : on ne passe pas par la délégation de actions.js)
  s.el.addEventListener('keydown', (ev) => { const k = ev.target.closest?.('[data-keys="pz"]'); if (k && pzKeys(ev, k)) { ev.preventDefault(); ev.stopPropagation(); } });
  s.el.querySelectorAll('[data-a="mj-pz"]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); pzAction(b); }; });
  return s;
}

// ------------------------------------------------------------ divers
/** L'écran existe et n'est pas celui d'un module éteint par le MJ (2.6, A14). */
export const hasView = (id) => views.has(id) && viewOn(id);
/** Ouvre une fiche (vue wiki de l'équipe wiki si elle existe). */
export const entryHref = (ctx, id) => ctx.href({ cid: ctx.cid, view: views.has('wiki') ? 'wiki' : 'dashboard', id: views.has('wiki') ? id : undefined });
/** Liste des fiches de la base commune pour un champ « lien vers une fiche ». */
export const WIKI_TYPES = 'npc,place,faction,item,quest,creature,clue';
export function datalist(ctx, id, items) {
  return `<datalist id="${esc(id)}">${(items || []).map((e) => `<option value="${esc(e.title)}" data-id="${esc(e.id)}"></option>`).join('')}</datalist>`;
}
export const findByTitle = (items, title) => (items || []).find((e) => e.title.trim().toLowerCase() === String(title || '').trim().toLowerCase()) || null;
export const lang = () => getLang();
/** Réécrit un cache de liste après une écriture connue (optimiste). */
export function patchList(key, fn) { store.patch(key, (d) => (d ? { ...d, items: fn(d.items || []) } : d)); }
export const thx = th;
