/* Chantier F (2.0) « Soirée » : écran de table (télévision, vidéoprojecteur), vision A6. Vue plein écran, en lecture
   seule, ouverte sans compte par l'adresse à jeton du MJ (#/tv/<jeton>, jeton « affichage » du chantier C, géré par H) :
   ordre d'initiative sans créature cachée, round, à qui le tour, document ou carte révélés, citation du soir. Lisible à
   3 m (tailles en vw), ambiance de nuit d'un geste, écran maintenu allumé. Données : GET /api/display/:jeton (le serveur
   ne renvoie que ce qui est publié au groupe : jamais de PV chiffrés) ; temps réel : /api/display/:jeton/events. */
import { condText, hpWord, hpTone } from './_soiree.js';
import { holdWake } from './_soiree-mode.js';
import { modelOf, mapSvg } from './_carte-render.js';
import { cellCorners, UNKNOWN } from '../../../shared/mapdata.js';
import { conditionIcon } from '../core/icons.js';
import { ambient } from '../core/theme.js';
import { store } from '../core/store.js';

const keyOf = (token) => `/api/display/${encodeURIComponent(token)}`;
let es = null;
let esToken = '';
let poll = null;
/** Temps réel : un avis de changement relit la vue ; relecture de secours toutes les 30 s. */
function connect(token) {
  if (esToken === token && es) return;
  disconnect();
  esToken = token;
  let tm = null;
  // plusieurs avis d'affilée (un tour qui passe, des PV qui changent) : une seule relecture
  const refresh = () => { if (tm) return; tm = setTimeout(() => { tm = null; store.invalidate(keyOf(token), { exact: true }); }, 300); };
  try {
    es = new EventSource(`${keyOf(token)}/events`);
    es.addEventListener('change', refresh);
    // flux coupé (lien révoqué par le MJ, serveur redémarré) : relecture tout de suite ; un lien révoqué affiche alors
    // « lien plus valable » au lieu de garder la partie à l'écran jusqu'à la relecture de secours (QA MJ-06)
    es.addEventListener('error', refresh);
  } catch (e) { es = null; }
  poll = setInterval(refresh, 30000);
}
function disconnect() {
  try { es?.close(); } catch (e) { /* déjà fermé */ }
  es = null; esToken = '';
  if (poll) { clearInterval(poll); poll = null; }
}

function orderHtml(ctx, c) {
  const { esc, th, icon } = ctx;
  const rows = c.order.map((x) => {
    const st = x.hpState && (x.kind === 'pc' || ['down', 'dead'].includes(x.hpState)) ? `<span class="tv-st tone-${hpTone(x.hpState)}">${x.kind !== 'pc' ? th('soiree.combat.defeated') : hpWord(x.hpState)}</span>` : '';
    const conds = (x.conditions || []).map((k) => `<span class="tv-cond">${icon(conditionIcon(k))}<span>${esc(condText(k, k === 'exhaustion' ? x.exhaustion : 0))}</span></span>`).join('');
    return `<li class="tv-row${x.current ? ' tv-now' : ''} tv-k-${esc(x.kind)}" data-key="o-${esc(x.id)}"${x.current ? ' aria-current="true"' : ''}><span class="tv-init num">${x.init ?? '—'}</span><span class="tv-name">${icon(x.kind === 'pc' ? 'user' : x.kind === 'ally' ? 'shield' : 'skull')}<b>${esc(x.name)}</b></span><span class="tv-meta">${st}${conds}</span></li>`;
  }).join('');
  return `<section class="tv-panel tv-order" aria-labelledby="tv-ord-h"><h2 id="tv-ord-h">${icon('sword')}${th('soir.tv.order')}</h2>${c.order.length ? `<ol style="--tv-rows:${Math.ceil(c.order.length / 2)}">${rows}</ol>` : `<p class="tv-muted">${th('soiree.combat.emptyOrder')}</p>`}</section>`;
}
/** Boîte englobante des cases révélées (unités de carte), une case de marge ; null si tout est visible ou rien n'est révélé. */
function revealedBox(m) {
  if (!m.fogOn || !m.rev) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < m.n; i++) {
    if (m.rev[i] !== 'r' || m.cells[i] === UNKNOWN) continue;
    for (const [x, y] of cellCorners(m, i)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  if (!Number.isFinite(x0)) return null;
  const pad = m.cell;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(m.width, x1 + pad); y1 = Math.min(m.height, y1 + pad);
  const w = x1 - x0, h = y1 - y0;
  if (w >= m.width * 0.95 && h >= m.height * 0.95) return null;
  return { x: x0, y: y0, w, h };
}
function revealedHtml(ctx, r) {
  if (!r) return '';
  const { esc, th, icon } = ctx;
  let visual = '';
  if (r.type === 'map' && r.data) {
    const m = modelOf({ id: r.id, version: r.revealedAt, data: r.data, updatedAt: r.revealedAt });
    let svg = m ? mapSvg(m, { view: 'player', key: 'tv', overlay: !!r.image, attrs: `role="img" aria-label="${esc(r.title)}"` }) : '';
    if (svg) {
      // une seule image SVG, cadrée sur la zone révélée (plus une case de marge) et ajustée à la place disponible sans
      // déformation : lisible à 3 m et toujours dans la hauteur de l'écran (QA MJ-20) ; l'image de fond passe dans le SVG
      const b = revealedBox(m) || { x: 0, y: 0, w: m.width, h: m.height };
      const r2 = (v) => Math.round(v * 100) / 100;
      svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${r2(b.x)} ${r2(b.y)} ${r2(b.w)} ${r2(b.h)}"`).replace(/preserveAspectRatio="[^"]*"/, 'preserveAspectRatio="xMidYMid meet"');
      if (r.image) svg = svg.replace(/^(<svg[^>]*>)/, `$1<image href="${esc(r.image)}" x="0" y="0" width="${r2(m.width)}" height="${r2(m.height)}" preserveAspectRatio="none"/>`);
    }
    visual = `<div class="tv-map">${svg}</div>`;
  } else if (r.image) visual = `<img class="tv-img" src="${esc(r.image)}" alt="${esc(r.title)}">`;
  return `<section class="tv-panel tv-rev" aria-labelledby="tv-rev-h"><h2 id="tv-rev-h">${icon(r.type === 'map' ? 'map' : 'scroll')}${th(r.type === 'map' ? 'soir.tv.map' : 'soir.tv.doc')}</h2>
    <h3 class="tv-revt">${esc(r.title)}</h3>${visual}${!visual && r.body ? `<div class="prose tv-body">${ctx.md(String(r.body).slice(0, 1200))}</div>` : ''}</section>`;
}

export default {
  id: 'tv', scope: 'global', auth: false, layout: 'bare', title: 'soir.tv.title',
  render(ctx) {
    const { th, esc, icon } = ctx;
    const token = ctx.route.id || '';
    const q = ctx.use(keyOf(token), { ttl: 15000 });
    if (token && !q.error) connect(token);
    setTimeout(() => holdWake(true), 0);
    const night = ambient();
    const tools = `<div class="tv-tools"><button type="button" class="btn ghost tv-btn" data-a="ambient-toggle" aria-pressed="${night}">${icon('night')}<span>${th('soir.tv.night')}</span></button>
      <button type="button" class="btn ghost tv-btn" data-a="tv-full">${icon('layout')}<span>${th('soir.tv.full')}</span></button></div>`;
    if (q.loading && !q.data) return `<div class="tv" data-key="tv-load"><div class="tv-top"><b>${th('soir.tv.title')}</b></div><p class="tv-big tv-muted">${th('soir.tv.loading')}</p></div>`;
    if (q.error || !q.data) return `<div class="tv" data-key="tv-bad"><div class="tv-top"><b>${th('soir.tv.title')}</b></div><div class="tv-panel"><p class="tv-big">${th('soir.tv.invalid')}</p><p class="tv-muted">${th('soir.tv.invalidHint')}</p></div></div>`;
    const s = q.data;
    const c = s.combat;
    const head = `<header class="tv-top" data-key="tv-top"><div><h1>${esc(s.campaign?.name || '')}</h1><p>${s.session ? esc(s.session.title) : th('soir.tv.noSession')}${s.label ? ` · ${esc(s.label)}` : ''}</p></div>${tools}</header>`;
    const turn = c ? `<section class="tv-panel tv-turn" aria-live="polite"><span class="tv-round">${th('soiree.combat.round', { n: c.round })}</span><p class="tv-big">${c.turn ? th('soir.tv.turnOf', { name: esc(c.turn.name) }) : th(c.started ? 'soiree.combat.waiting' : 'soir.tv.rollInit')}</p>${c.name ? `<p class="tv-muted">${esc(c.name)}</p>` : ''}</section>` : '';
    // guillemets de la langue de l'écran : « … » en français, “…” en anglais (QA MJ-18)
    const quote = s.quote ? `<section class="tv-panel tv-quote" aria-labelledby="tv-q-h"><h2 id="tv-q-h" class="sr">${th('soir.tv.quote')}</h2><blockquote><p>${th('q2.tv.quote', { text: s.quote.text })}</p>${s.quote.author ? `<footer>— ${esc(s.quote.author)}</footer>` : ''}</blockquote></section>` : '';
    // pause du MJ : un grand « Pause » en tête, comme le bandeau des téléphones (QA MJ-18)
    const paused = s.session?.paused ? `<section class="tv-panel tv-pause" role="status" aria-live="polite"><p class="tv-big">${icon('clock')}${th('q2.tv.pause')}</p><p class="tv-muted">${th('q2.tv.pauseHint', { t: ctx.fmtDate(s.session.paused.at, 'time') })}</p></section>` : '';
    const rev = revealedHtml(ctx, s.revealed);
    const idle = !c && !rev ? `<section class="tv-panel tv-idle"><p class="tv-big">${icon('campfire')}${s.session ? th('soir.tv.idle') : th('soir.tv.noSession')}</p></section>` : '';
    // l'ordre prend toute la largeur quand rien d'autre n'est montré (sur deux colonnes s'il est long)
    const solo = c && !rev && !quote;
    return `<div class="tv${c ? ' tv-fight' : ''}${paused ? ' tv-paused' : ''}" data-key="tv">${head}${paused}<div class="tv-grid${solo ? ' tv-solo' : ''}">${turn}${c ? orderHtml(ctx, c) : ''}${rev}${paused ? '' : idle}${quote}</div>
      <p class="tv-foot">${th('soir.tv.readOnly')}</p></div>`;
  },
  onLeave() { disconnect(); holdWake(false); },
  actions: {
    'tv-full': () => {
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else el.requestFullscreen?.().catch(() => {});
    },
  },
};
