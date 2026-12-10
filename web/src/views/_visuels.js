/* Visuels des fiches de règles (4.0, lot B, chantier visuels) : vignettes des listes, visuel en grand d'une fiche avec
   sa légende (crédit, licence, source ; icône : auteur, CC BY 3.0) et les gestes du MJ et des joueurs. Les feuilles
   (envoi d'une image avec recadrage, crédit, propositions, crédits des icônes) sont dans _visuels-gestion.js, chargé
   à la demande : rien de lourd dans le noyau.
   - Icône par défaut : <svg><use href="/icones/<nom>.svg#i"></svg>, teintée par le thème (currentColor), chargée
     seulement quand elle est affichée (un fichier par icône, mis en cache par le navigateur).
   - Visuel de campagne : /api/campaigns/<cid>/visuels/<id>/image, servi avec les droits du visuel (services/visuels.js).
   - Le serveur décide de ce que chacun voit (fiche masquée, brouillon, statistiques cachées, « montrer aux joueurs »). */
// (pas d'import de shared/visuels.js ici : la carte des icônes du serveur porte les auteurs ; ce module reste léger)
const LICENCE_ICONES_URL = 'https://creativecommons.org/licenses/by/3.0/';
const SOURCE_ICONES = 'https://game-icons.net';

const DAY = 24 * 3600 * 1000;
/** Carte des icônes de la campagne (version de règles + contenu maison), ou null pendant le chargement. */
export function useIcones(ctx) {
  return ctx.cid && ctx.role ? ctx.use(ctx.path('/visuels/icones'), { ttl: DAY }).data || null : null;
}
const parFiche = new WeakMap();
/** Visuels de la campagne que ce compte voit : { byRef: Map('genre:id' → visuel), pending, autoAccept, canManage }. */
export function useVisuels(ctx) {
  const d = ctx.cid && ctx.role ? ctx.use(ctx.path('/visuels')).data : null;
  if (!d) return { byRef: new Map(), pending: 0, autoAccept: false, canManage: false, loading: !!(ctx.cid && ctx.role) };
  if (!parFiche.has(d)) parFiche.set(d, new Map((d.items || []).map((v) => [`${v.kind}:${v.ref}`, v])));
  return { byRef: parFiche.get(d), pending: d.pending || 0, autoAccept: !!d.autoAccept, canManage: !!d.canManage, loading: false };
}
/** Nom de l'icône par défaut d'une fiche (celle du genre tant que la carte n'est pas arrivée). */
export function iconeOf(icones, kind, id) {
  const i = icones?.map?.[kind]?.[id];
  return i != null && icones.icons?.[i] ? icones.icons[i] : icones?.genres?.[kind] || 'scroll-unfurled';
}
/** Auteur affiché d'une icône (dossier game-icons → nom), ou ''. */
export function auteurOf(icones, nom) {
  const i = icones?.icons?.indexOf(nom) ?? -1;
  const k = i >= 0 ? icones.by?.[i] : '';
  return (k && icones.authors?.[k]) || '';
}
/** SVG d'une icône game-icons teintée par le thème (décorative). */
export const iconeSvg = (ctx, nom, cls = '') => `<svg class="vis-ico${cls ? ` ${cls}` : ''}" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><use href="/icones/${ctx.esc(nom)}.svg#i"></use></svg>`;

/**
 * Vignette d'une fiche dans une liste (décorative : le titre est à côté) : le visuel de la campagne s'il y en a un que
 * ce compte voit, sinon l'icône par défaut.
 */
export function vignette(ctx, kind, id, { icones = useIcones(ctx), vis = useVisuels(ctx) } = {}) {
  const v = vis.byRef.get(`${kind}:${id}`);
  if (v) return `<span class="vis-thumb vis-img" aria-hidden="true"><img src="${ctx.esc(v.url)}?v=${ctx.esc(v.v || '')}" alt="" loading="lazy" decoding="async"></span>`;
  return `<span class="vis-thumb" aria-hidden="true">${iconeSvg(ctx, iconeOf(icones, kind, id))}</span>`;
}

/** Légende du visuel : crédit · licence · source (nouvel onglet) ; icône : « Icône : auteur · CC BY 3.0 » et crédits. */
function legende(ctx, v, icone, auteur) {
  const { th, esc } = ctx;
  const parts = [];
  if (v) {
    if (v.credit) parts.push(`<span class="vis-credit">${esc(v.credit)}</span>`);
    if (v.license) parts.push(`<span class="vis-lic">${th(['pd', 'cc0', 'cc-by', 'cc-by-sa', 'own', 'permission'].includes(v.license) ? `reg.lic.${v.license}` : 'reg.lic.other')}</span>`);
    if (v.source) { let host = ''; try { host = new URL(v.source).hostname.replace(/^www\./, ''); } catch { /* */ } parts.push(`<a class="vis-src" href="${esc(v.source)}" target="_blank" rel="noopener noreferrer nofollow">${th('reg.img.source', { host })}<span class="sr"> ${th('reg.img.newTab')}</span></a>`); }
    if (!v.showPlayers) parts.push(`<span class="pill warn">${th('vis.gmOnly')}</span>`);
    return parts.join(' · ');
  }
  parts.push(`<span>${th('vis.iconBy', { author: auteur || 'game-icons.net' })}</span>`, '<span lang="en">CC BY 3.0</span>');
  parts.push(`<a href="${esc(ctx.href({ cid: ctx.cid, view: 'regles' }))}?tab=credits" data-key="vis-credits-l">${th('vis.credits')}</a>`);
  return parts.join(' · ');
}

/**
 * Visuel en grand d'une fiche (compendium) avec sa légende et les gestes : MJ (ajouter, remplacer, crédit, montrer aux
 * joueurs, retirer ; propositions de la fiche à accepter ou refuser), joueur (proposer un visuel quand il n'en voit pas).
 * x : la fiche (nom pour le texte alternatif) ; o.draftOrHidden : fiche que les joueurs ne voient pas.
 */
export function figureVisuel(ctx, kind, id, x) {
  const { th, esc, icon } = ctx;
  if (!ctx.cid || !ctx.role) return '';
  const icones = useIcones(ctx);
  const vis = useVisuels(ctx);
  const v = vis.byRef.get(`${kind}:${id}`);
  const nom = iconeOf(icones, kind, id);
  const titre = ctx.lang === 'fr' && x?.fr ? x.fr : x?.n || '';
  const media = v
    ? `<img src="${esc(v.url)}?v=${esc(v.v || '')}" alt="${esc(v.alt || titre)}" decoding="async">`
    : iconeSvg(ctx, nom, 'lg');
  const d = { 'data-kind': kind, 'data-id': id, 'data-name': titre };
  const da = Object.entries(d).map(([k, val]) => `${k}="${esc(val)}"`).join(' ');
  const tools = [];
  if (vis.canManage) {
    tools.push(`<button type="button" class="btn sm" data-a="vis-add" ${da}>${icon('plus')}<span>${th(v ? 'vis.replace' : 'vis.add')}</span></button>`);
    if (v) {
      tools.push(`<button type="button" class="btn sm ghost" data-a="vis-credit" ${da} data-vid="${esc(v.id)}">${icon('feather')}<span>${th('reg.img.credit')}</span></button>`);
      tools.push(`<label class="check vis-show"><input type="checkbox" data-a="vis-show" data-vid="${esc(v.id)}"${v.showPlayers ? ' checked' : ''}><span>${th('vis.showPlayers')}</span></label>`);
      tools.push(`<button type="button" class="btn sm ghost" data-a="vis-del" ${da} data-vid="${esc(v.id)}">${icon('x')}<span>${th('vis.remove')}</span></button>`);
    }
  } else if (ctx.role !== 'guest' && !v) {
    tools.push(`<button type="button" class="btn sm" data-a="vis-propose" ${da}>${icon('plus')}<span>${th('vis.propose')}</span></button>`);
  }
  return `<figure class="vis-fig${v ? ' has-img' : ''}" data-key="vis-fig-${esc(kind)}-${esc(id)}">
    <div class="vis-frame">${media}</div>
    <figcaption class="small vis-cap">${legende(ctx, v, nom, auteurOf(icones, nom))}</figcaption>
    ${tools.length ? `<div class="row wrap vis-tools">${tools.join('')}</div>` : ''}
    ${vis.canManage ? propositionsFiche(ctx, kind, id) : ''}</figure>`;
}

/** MJ : propositions en attente pour cette fiche (accepter, refuser avec motif). */
function propositionsFiche(ctx, kind, id) {
  const { th, esc, icon } = ctx;
  const h = ctx.use(ctx.path('/visuels/propositions')).data;
  const list = (h?.items || []).filter((p) => p.status === 'pending' && p.kind === kind && p.ref === id);
  if (!list.length) return '';
  return `<div class="vis-props" data-key="vis-props"><p class="small"><b>${th('vis.pendingHere', { n: list.length })}</b></p>
    <ul class="list vis-plist">${list.map((p) => `<li data-key="vp-${esc(p.id)}"><span class="vis-thumb vis-img" aria-hidden="true"><img src="${esc(p.url)}" alt="" loading="lazy"></span>
      <span class="grow"><b>${esc(p.proposedByName || '?')}</b>${p.credit ? `<br><span class="s">${esc(p.credit)}</span>` : ''}</span>
      <button type="button" class="btn sm primary" data-a="vis-accept" data-vid="${esc(p.id)}">${icon('check')}<span>${th('vis.accept')}</span></button>
      <button type="button" class="btn sm ghost" data-a="vis-refuse" data-vid="${esc(p.id)}">${icon('x')}<span>${th('vis.refuse')}</span></button></li>`).join('')}</ul></div>`;
}

/** Bouton « Visuels » des Règles : propositions à examiner (MJ, avec leur nombre) ou mes propositions (joueur). */
export function visuelsBouton(ctx) {
  const { th, icon } = ctx;
  if (!ctx.cid || !ctx.role || ctx.role === 'guest') return '';
  const vis = useVisuels(ctx);
  return `<button type="button" class="btn sm ghost vis-queue-btn" data-a="vis-queue" data-key="vis-queue">${icon('wkImage')}<span>${th(vis.canManage ? 'vis.queue' : 'vis.mine')}</span>${vis.pending ? ` <span class="pill warn">${ctx.fmtNum(vis.pending)}</span>` : ''}</button>`;
}

import * as G from './_visuels-gestion.js';
const gestion = async () => G;
/** Actions des visuels (vues qui affichent figureVisuel ou visuelsBouton). */
export const visuelsActions = {
  'vis-add': async (el, ctx) => (await gestion()).envoyer(ctx, el.dataset, { proposer: false }),
  'vis-propose': async (el, ctx) => (await gestion()).envoyer(ctx, el.dataset, { proposer: true }),
  'vis-credit': async (el, ctx) => (await gestion()).credit(ctx, el.dataset.vid),
  'vis-show': async (el, ctx) => (await gestion()).montrer(ctx, el.dataset.vid, el.checked),
  'vis-del': async (el, ctx) => (await gestion()).retirer(ctx, el.dataset.vid, el.dataset.name),
  'vis-accept': async (el, ctx) => (await gestion()).decider(ctx, el.dataset.vid, true),
  'vis-refuse': async (el, ctx) => (await gestion()).decider(ctx, el.dataset.vid, false),
  'vis-queue': async (el, ctx) => (await gestion()).file(ctx),
};
/**
 * Page des crédits des icônes (Règles, ?tab=credits) : licence, source, et chaque auteur avec ses icônes (toutes celles
 * livrées : web/icones/credits.json, écrit par scripts/icones.mjs).
 */
export function creditsPage(ctx) {
  const { th, esc } = ctx;
  const q = ctx.use('data:/icones/credits.json', { loader: () => fetch('/icones/credits.json', { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }), ttl: DAY });
  const head = `<div class="card-h"><h2 id="vis-cr-h">${th('vis.creditsTitle')}</h2></div>
    <p>${th('vis.creditsIntro')}</p>
    <p class="small"><a href="${esc(SOURCE_ICONES)}" target="_blank" rel="noopener noreferrer">game-icons.net</a> · <a href="${esc(LICENCE_ICONES_URL)}" target="_blank" rel="noopener noreferrer" lang="en">Creative Commons Attribution 3.0 (CC BY 3.0)</a></p>`;
  if (!q.data) return `<section class="card vis-credits" aria-labelledby="vis-cr-h" data-key="vis-credits">${head}${q.error ? `<p class="bad">${th('outils.loadError')}</p>` : ''}</section>`;
  const par = new Map();
  for (const [nom, a] of Object.entries(q.data)) { if (!par.has(a)) par.set(a, []); par.get(a).push(nom); }
  const ic = useIcones(ctx);
  const AUTEURS = ic?.authors || {};
  const auteurs = [...par.keys()].sort((a, b) => String(AUTEURS[a] || a).localeCompare(String(AUTEURS[b] || b)));
  return `<section class="card vis-credits" aria-labelledby="vis-cr-h" data-key="vis-credits">${head}
    <p class="small muted">${th('vis.creditsCount', { n: Object.keys(q.data).length, a: auteurs.length })}</p>
    ${auteurs.map((a) => `<section class="vis-cr-a" data-key="cr-${esc(a)}"><h3>${th('vis.iconsBy', { author: AUTEURS[a] || a })} <span class="small muted" lang="en">${(ic?.cc0 || []).includes(a) ? 'CC0' : 'CC BY 3.0'}</span></h3>
      <ul class="vis-cr-list">${par.get(a).sort().map((n) => `<li title="${esc(n)}">${iconeSvg(ctx, n)}<span lang="en">${esc(n)}</span></li>`).join('')}</ul></section>`).join('')}</section>`;
}
