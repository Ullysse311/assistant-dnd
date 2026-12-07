/* Conduite de séance en scènes (2.9, M10) : morceaux communs à la vue Scènes, au panneau « Scène en cours » de l'écran
   du MJ et au bilan d'une soirée (fichier « _ » : non enregistré comme vue). Rien ici n'est montré à un joueur : le
   serveur refuse ces routes à qui n'est pas MJ (ou MJ invité de la sortie du plan). */
import { esc } from '../core/util.js';
import { fmtSpent } from '../../../shared/scenes.js';
import { peekLocal } from './_peek.js';

export const plansKey = (ctx, all = false) => ctx.path(`/scenes${all ? '?all=1' : ''}`);
export const planKey = (ctx, id) => ctx.path(`/scenes/${encodeURIComponent(id)}`);
export const currentKey = (ctx) => ctx.path('/scenes/current');
export const cluesKey = (ctx) => ctx.path('/scenes/clues');
export const sessionPlansKey = (ctx, sid) => ctx.path(`/scenes/session/${encodeURIComponent(sid)}`);
/** Tout ce que lit l'équipe « scènes » est relu après un geste (le serveur prévient aussi les autres MJ). */
export const refreshScenes = (ctx) => ctx.store.invalidate(ctx.path('/scenes'));
export const planHref = (ctx, id) => ctx.href({ cid: ctx.cid, view: 'scenes', id });

const ST_ICON = { todo: 'clock', live: 'flame', played: 'check', skipped: 'right', slipped: 'chevr' };
const ST_TONE = { todo: 'line', live: 'brand', played: 'ok', skipped: 'line', slipped: 'warn' };
/** Pastille d'état d'une scène (à jouer, en cours, jouée, passée, reportée). */
export function sceneStatus(ctx, status) {
  const s = ST_ICON[status] ? status : 'todo';
  return `<span class="pill ${ST_TONE[s]} sc-st sc-st-${s}">${ctx.icon(ST_ICON[s] === 'chevr' ? 'chevron-right' : ST_ICON[s])}<span>${ctx.th('scn.st.' + s)}</span></span>`;
}
/** Pastille d'état d'un plan (en préparation, en cours, clos). */
export function planStatus(ctx, status) {
  const s = ['draft', 'live', 'closed'].includes(status) ? status : 'draft';
  return `<span class="pill ${s === 'live' ? 'brand' : 'line'} sc-pst-${s}">${ctx.th('scn.pst.' + s)}</span>`;
}
/** « Moi seul » ou « Tous les MJ » (et l'auteur d'un plan partagé par un autre MJ). */
export function visPill(ctx, p) {
  return p.visibility === 'gm' ? `<span class="pill line">${ctx.icon('eye')}<span>${ctx.th('gmt.vis.gm')}</span></span>` : `<span class="pill line">${ctx.icon('lock')}<span>${ctx.th('gmt.vis.me')}</span></span>`;
}
export const spentTxt = (sec) => fmtSpent(sec);

/**
 * Chronomètre d'une scène en cours : la valeur est recalculée par l'horloge de la page (toutes les 15 s) à partir du
 * début de la scène ; une scène arrêtée garde son temps passé.
 */
export function clockHtml(scene) {
  const live = scene.status === 'live' && scene.startedAt;
  const base = Math.max(0, Number(scene.spent) || 0);
  const sec = live ? base + Math.max(0, Math.round((Date.now() - Date.parse(scene.startedAt)) / 1000)) : base;
  return `<span class="num sc-clock"${live ? ` data-sc-clock="${esc(scene.startedAt)}" data-sc-base="${base}"` : ''}>${esc(fmtSpent(sec))}</span>`;
}
let ticking = false;
/** Horloge commune (une seule par page), sans effet quand aucune scène n'est en cours à l'écran. */
export function startClock() {
  if (ticking || typeof document === 'undefined') return;
  ticking = true;
  setInterval(() => {
    for (const el of document.querySelectorAll('[data-sc-clock]')) {
      const t0 = Date.parse(el.dataset.scClock);
      if (Number.isNaN(t0)) continue;
      el.textContent = fmtSpent((Number(el.dataset.scBase) || 0) + Math.max(0, Math.round((Date.now() - t0) / 1000)));
    }
  }, 15000);
}

/** Carte d'aperçu (survol, appui long) d'une fiche reliée : lieu ou PNJ, avec ce que le MJ en a écrit. */
function peekOf(ctx, r, kind) {
  if (!r || r.missing) return '';
  const facts = [];
  if (r.role) facts.push([ctx.t('scn.peek.role'), r.role]);
  if (r.attitude) facts.push([ctx.t('scn.peek.attitude'), r.attitude]);
  if (r.region) facts.push([ctx.t('scn.peek.region'), r.region]);
  const tags = [ctx.t(r.revealed ? 'scn.ref.revealed' : 'scn.ref.hidden')];
  if (r.dead) tags.push(ctx.t('scn.ref.dead'));
  return peekLocal({ kind: ctx.t('wiki.type.' + kind), name: r.title, facts, tags, text: r.summary || r.excerpt || '' });
}
const REF_ICON = { place: 'pin', npcs: 'user', encounters: 'sword', handouts: 'scroll', clues: 'search' };
/**
 * Pastille d'une fiche reliée à une scène : titre (aperçu au survol pour un lieu ou un PNJ, lien vers la fiche),
 * « non accessible » si le lecteur ne peut pas la lire (fiche « moi seul » d'un autre MJ, par exemple).
 */
export function refChip(ctx, r, kind, extra = '') {
  if (!r) return '';
  if (r.missing) return `<span class="chip sc-ref sc-missing" title="${ctx.th('scn.ref.missingHint')}">${ctx.icon('eyeoff')}<span>${ctx.th('scn.ref.missing')}</span></span>`;
  const peek = kind === 'place' || kind === 'npcs' ? peekOf(ctx, r, kind === 'place' ? 'place' : 'npc') : '';
  const href = ctx.href({ cid: ctx.cid, view: 'wiki', id: r.id });
  return `<span class="chip sc-ref sc-ref-${esc(kind)}${r.revealed ? ' sc-revealed' : ''}"><a href="${esc(href)}"${peek}>${ctx.icon(REF_ICON[kind] || 'note')}<span>${esc(r.title)}</span></a>${r.dead ? `<span class="sr">${ctx.th('scn.ref.dead')}</span>` : ''}${extra}</span>`;
}

/** Une ligne « soirée » d'un plan : titre, jour, heure (soirée planifiée ou jouée), ou sortie rattachée. */
export function planWhen(ctx, p) {
  const bits = [];
  if (p.session && !p.session.missing) {
    const s = p.session;
    const when = s.date ? ctx.fmtDate(`${s.date}T${s.time || '12:00'}:00`, { weekday: 'short', day: 'numeric', month: 'short' }) + (s.time ? ` · ${s.time}` : '') : '';
    bits.push(`${ctx.icon('calendar')}<span>${esc(s.title)}${when ? ` · ${esc(when)}` : ''}${s.status === 'live' ? ` · ${ctx.th('scn.sessionLive')}` : s.status === 'ended' ? ` · ${ctx.th('scn.sessionEnded')}` : ''}</span>`);
  }
  if (p.expedition && !p.expedition.missing) bits.push(`${ctx.icon('map')}<span>${esc(p.expedition.title)}</span>`);
  return bits.length ? `<p class="small sc-when">${bits.map((b) => `<span class="row nowrap">${b}</span>`).join('')}</p>` : '';
}

/**
 * Bilan d'une soirée (vue Bilans, MJ seulement) : scènes jouées, passées ou reportées de chaque plan de la soirée,
 * temps passé et indices trouvés. Rien si le module est éteint, si le lecteur n'est pas MJ ou sans plan.
 */
export function scenesPlayedHtml(ctx, sid) {
  if (!sid) return '';
  const q = ctx.use(sessionPlansKey(ctx, sid));
  const items = q.data?.items || [];
  if (q.error || !items.length) return '';
  const { th } = ctx;
  return `<section class="card sc-bilan" data-key="sc-bilan" aria-labelledby="sc-bilan-h"><div class="card-h"><h2 id="sc-bilan-h">${ctx.icon('mjChecklist')}${th('scn.bilan.title')}</h2><span class="pill line">${ctx.icon('lock')}<span>${th('scn.gmOnlyShort')}</span></span></div>
    ${items.map((p) => `<div class="sc-bilan-plan" data-key="sb-${esc(p.id)}"><h3 class="mj-sub"><a href="${esc(planHref(ctx, p.id))}">${esc(p.title)}</a></h3>
      <p class="small muted">${th('scn.bilan.counts', { played: p.totals.played, total: p.totals.count, spent: spentTxt(p.totals.spent) })}</p>
      <ol class="sc-bilan-list">${p.scenes.map((s) => `<li data-key="sbs-${esc(s.id)}"><span class="grow">${esc(s.title)}</span>${s.spent >= 60 ? `<span class="num small">${esc(spentTxt(s.spent))}</span>` : ''}${sceneStatus(ctx, s.status)}</li>`).join('')}</ol>
      ${p.found.length ? `<p class="small">${ctx.icon('search')} ${th('scn.bilan.found', { list: p.found.map((f) => f.title || ctx.t('scn.ref.missing')).join(', ') })}</p>` : ''}
      ${p.to ? `<p class="small">${ctx.icon('chevron-right')} <a href="${esc(planHref(ctx, p.to.id))}">${th('scn.bilan.next', { title: p.to.title })}</a></p>` : ''}</div>`).join('')}</section>`;
}
