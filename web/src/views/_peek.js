/* Info-bulles de règles : un sort, un état, un monstre, un objet… cité dans un texte (« [[Boule de feu]] ») ou dans un
   écran (trésor, rencontres, butin) porte data-srd="genre:id".
   - PC (souris) : au survol, ou au clavier quand le lien reçoit le focus, un aperçu court (genre, nom, caractéristiques,
     début du texte) ; un clic ouvre la fiche du compendium. Échap ferme l'aperçu.
   - Téléphone (ou bouton dans une feuille) : un appui ouvre la fiche complète dans une feuille, avec « Ouvrir dans les
     Règles ».
   Toujours dans la version de règles de la campagne et son contenu maison (srdApi), avec la règle de visibilité des
   statistiques de monstres. La logique pure est dans _peek-logic.js ; le corps des fiches vient de regles.js. */
import { app } from '../core/app.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { sheet } from '../core/dom.js';
import { th, term, srdTerm } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { setRefResolver, srdApi, homebrewOnly, hiddenRefs, isRefHidden } from '../core/ruleset.js';
import { useRefData, srdSub, skel, attributionHtml } from './_outils.js';
import { KINDS, nameMap, resolveName, parseRef, excerpt, factsOf } from './_peek-logic.js';
import * as W from './_wiki.js';

const EMPTY = Object.freeze([]);
const SHOW_DELAY = 350;
const HIDE_DELAY = 200;
const POP_ID = 'srd-peek';
/** Libellés des caractéristiques de l'aperçu : termes de jeu (anglais, français), selon le style de termes du compte. */
const FACT_TERMS = {
  time: ['Casting Time', 'Temps d’incantation'], range: ['Range', 'Portée'], duration: ['Duration', 'Durée'],
  ac: ['AC', 'CA'], hp: ['HP', 'PV'], speed: ['Speed', 'Vitesse'], cost: ['Cost', 'Prix'], damage: ['Damage', 'Dégâts'], armor: ['Armor Class', 'Classe d’armure'],
};

// ------------------------------------------------------------ index de la campagne
/** Lignes d'index de la référence de la campagne : { rows (srd-index.json), hb (contenu maison), only }. */
function refIndex(ctx) {
  const raw = useRefData(ctx, 'srd-index.json');
  const hb = ctx.cid && ctx.role ? ctx.use(ctx.path('/homebrew/index')) : null;
  return { rows: raw.data || EMPTY, hb: hb?.data?.items || EMPTY, only: hb?.data?.only || homebrewOnly(), ready: !!raw.data, hidden: ctx.role === 'gm' ? null : hiddenRefs() };
}
/** Fiche de la version masquée par le MJ, vue par un joueur : pas d'aperçu, pas de requête (le serveur répondrait 404). */
const hiddenFor = (ctx, ref) => ctx?.role !== 'gm' && !String(ref.id).startsWith('hb-') && isRefHidden(ref.kind, ref.id);
/** « [[Nom]] » → { kind, id } de la règle du même nom, ou null (index pas encore chargé : null, rendu suivant). */
export function resolveRule(ctx, label) {
  if (!ctx?.cid) return null;
  const ix = refIndex(ctx);
  if (!ix.ready && !ix.hb.length) return null;
  const r = resolveName(nameMap(ix.rows, ix.hb, ix.only, ix.hidden), label);
  return r ? { kind: r.kind, id: r.id } : null;
}
/** Ligne d'index d'une règle (nom anglais et français, sous-titre), ou null. */
function indexRow(ctx, ref) {
  const ix = refIndex(ctx);
  const h = ix.hb.find((r) => r.kind === ref.kind && r.id === ref.id);
  if (h) return h;
  const r = ix.rows.find((x) => x[0] === ref.kind && x[1] === ref.id);
  return r ? { kind: r[0], id: r[1], en: r[2], fr: r[3] || '', sub: r[4] || '' } : null;
}

/** Nom d'une règle avec aperçu : lien vers les Règles (link) ou bouton (dans une feuille : l'appui ouvre la fiche). */
export function srdRef(ctx, kind, id, html, { link = true } = {}) {
  if (!id || !KINDS.has(kind) || !ctx?.cid) return html;
  const ref = esc(`${kind}:${id}`);
  return link
    ? `<a class="srdref" href="${esc(ctx.href({ cid: ctx.cid, view: 'regles', id: kind, rest: [String(id)] }))}" data-srd="${ref}">${html}</a>`
    : `<button type="button" class="srdref" data-srd="${ref}">${html}</button>`;
}

// ------------------------------------------------------------ données d'une fiche
const pending = new Map();
/** Fiche de la référence de la campagne (cache du store d'abord : le compendium a pu la charger). */
function fetchRef(kind, id) {
  const url = srdApi(`/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`);
  const known = store.get(url);
  if (known) return Promise.resolve(known);
  if (!pending.has(url)) {
    const p = api.get(url).then((r) => r || null).catch(() => null);
    pending.set(url, p);
    p.then((r) => { if (!r) pending.delete(url); });
  }
  return pending.get(url);
}

// ------------------------------------------------------------ aperçu (PC)
function cardHtml(ctx, ref, row, res, link = true) {
  const it = res?.item || null;
  const name = it ? srdTerm(it) : row ? srdTerm({ n: row.en, fr: row.fr }) : esc(ref.id);
  const sub = row?.sub ? srdSub(row, ctx.lang) : '';
  let stats = true;
  let body = '';
  if (ref.kind === 'monstre') stats = W.useSrdStats(ctx).canSee(ref.id);
  if (hiddenFor(ctx, ref)) body = `<p class="small muted">${icon('eyeoff')} ${th('hid.peek')}</p>`;
  else if (res === null) body = `<span class="skel"></span><span class="skel" style="width:70%"></span>`;
  else if (!it) body = `<p class="small muted">${th('outils.srd.notFound')}</p>`;
  else {
    const facts = factsOf(ref.kind, it, { stats });
    const lang = res.homebrew ? '' : ' lang="en"';
    if (ref.kind === 'monstre') body += `<p class="small"${lang}>${esc([it.sz, it.ty].filter(Boolean).join(' '))}</p>`;
    if (facts.length) body += `<dl class="peek-kv">${facts.map(([k, v]) => `<div><dt>${term(...FACT_TERMS[k], { bold: false })}</dt><dd${lang}>${esc(v)}</dd></div>`).join('')}</dl>`;
    if (ref.kind === 'monstre' && !stats) body += `<p class="small muted">${icon('lock')} ${th('peek.hidden')}</p>`;
    const text = ref.kind === 'monstre' ? '' : excerpt(it.d || '');
    if (text) body += `<p class="peek-text"${lang}>${esc(text)}</p>`;
  }
  return `<p class="peek-kind">${th('outils.srd.k.' + ref.kind)}${sub ? ` · <span>${esc(sub)}</span>` : ''}${res?.homebrew ? ` · <span class="pill sm line">${th('hb.pill')}</span>` : ''}${res?.hidden ? ` · <span class="pill sm warn">${th('hid.pill')}</span>` : ''}</p>
    <p class="peek-name">${name}</p>${body}<p class="peek-hint xsmall muted">${th(link ? 'peek.hint' : 'peek.hintSheet')}</p>`;
}

let pop = null;
let anchor = null;
let showTimer = 0;
let hideTimer = 0;
let seq = 0;
const hasPopover = () => typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
/**
 * Élément de l'aperçu, placé dans la feuille ouverte qui contient le lien (sinon dans la page) : hors d'une feuille
 * modale, il serait inerte. Affiché dans la couche supérieure (popover) pour passer au-dessus des feuilles.
 */
function popEl(host) {
  if (!pop) {
    pop = document.createElement('div');
    pop.id = POP_ID;
    pop.className = 'peek';
    pop.setAttribute('role', 'tooltip');
    if (hasPopover()) pop.setAttribute('popover', 'manual');
    pop.hidden = true;
    pop.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    pop.addEventListener('pointerleave', () => laterHide());
  }
  if (pop.parentNode !== host) { closePop(); host.appendChild(pop); }
  return pop;
}
function openPop() {
  pop.hidden = false;
  if (hasPopover() && !pop.matches(':popover-open')) { try { pop.showPopover(); } catch (e) { /* déjà ouvert ou détaché */ } }
}
function closePop() {
  if (!pop) return;
  if (hasPopover() && pop.matches(':popover-open')) { try { pop.hidePopover(); } catch (e) { /* déjà fermé */ } }
  pop.hidden = true;
}
function place() {
  if (!pop || !anchor) return;
  const r = anchor.getBoundingClientRect();
  const m = 8;
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let top = r.bottom + 6;
  if (top + h > innerHeight - m && r.top - h - 6 > m) top = r.top - h - 6;
  const left = Math.max(m, Math.min(r.left, innerWidth - w - m));
  pop.style.top = `${Math.round(Math.max(m, top))}px`;
  pop.style.left = `${Math.round(left)}px`;
}
async function show(el) {
  const ref = parseRef(el.dataset.srd);
  const ctx = app.ctx?.();
  if (!ref || !ctx?.cid || !el.isConnected) return;
  clearTimeout(hideTimer);
  if (anchor && anchor !== el) anchor.removeAttribute('aria-describedby');
  anchor = el;
  const my = ++seq;
  const p = popEl(el.closest('dialog[open]') || document.body);
  const row = indexRow(ctx, ref);
  const link = el.tagName === 'A';
  p.innerHTML = cardHtml(ctx, ref, row, null, link);
  openPop();
  el.setAttribute('aria-describedby', POP_ID);
  place();
  if (hiddenFor(ctx, ref)) return;
  const res = await fetchRef(ref.kind, ref.id);
  if (my !== seq || anchor !== el) return;
  p.innerHTML = cardHtml(ctx, ref, row, res || { item: null }, link);
  place();
}
export function hidePeek() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  seq++;
  if (anchor) anchor.removeAttribute('aria-describedby');
  anchor = null;
  closePop();
}
const laterHide = () => { clearTimeout(hideTimer); hideTimer = setTimeout(hidePeek, HIDE_DELAY); };
const canHover = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

// ------------------------------------------------------------ fiche complète (téléphone, bouton)
let bodyOf = null;
async function openSheet(el) {
  const ref = parseRef(el.dataset.srd);
  const ctx = app.ctx?.();
  if (!ref || !ctx?.cid) return;
  const row = indexRow(ctx, ref);
  const title = row ? srdTerm({ n: row.en, fr: row.fr }) : esc(el.textContent.trim());
  const url = ctx.href({ cid: ctx.cid, view: 'regles', id: ref.kind, rest: [ref.id] });
  const s = sheet({
    title: `${icon('book')} ${title}`, wide: true, body: skel(4),
    foot: `<a class="btn" href="${esc(url)}" data-close data-key="peek-open">${icon('book')}<span>${th('peek.open')}</span></a><button type="button" class="btn primary" data-close>${th('ui.close')}</button>`,
  });
  s.el?.classList?.add('peek-sheet');
  if (hiddenFor(ctx, ref)) { s.setBody(`<p class="ou-hidden-msg">${icon('eyeoff')} ${th('hid.forPlayer')}</p>`); return; }
  const res = await fetchRef(ref.kind, ref.id);
  if (!res?.item) { s.setBody(`<p class="bad">${th('outils.srd.notFound')}</p>`); return; }
  s.setTitle(`${icon('book')} ${srdTerm(res.item)}`);
  const body = bodyOf ? bodyOf(ctx, ref.kind, ref.id, res.item) : `<div class="prose" lang="en">${ctx.md(res.item.d || '')}</div>`;
  s.setBody(`<div class="ou-entry peek-entry" data-key="peek-${esc(ref.kind)}-${esc(ref.id)}"><p class="ou-kind">${th('outils.srd.k.' + ref.kind)}</p>${body}
    ${res.homebrew ? `<p class="ou-attrib hb-src">${th('hb.source')}</p>` : attributionHtml()}</div>`);
}

// ------------------------------------------------------------ installation (une fois, par regles.js)
let installed = false;
/** Branche les info-bulles : body(ctx, genre, id, fiche) → HTML du corps d'une fiche (regles.js). */
export function installPeek({ body } = {}) {
  if (body) bodyOf = body;
  setRefResolver(resolveRule);
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const target = (e) => (e.target instanceof Element ? e.target.closest('[data-srd]') : null);
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = target(e);
    if (!el) return;
    clearTimeout(hideTimer);
    if (el === anchor) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => show(el), SHOW_DELAY);
  });
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = target(e);
    if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return;
    clearTimeout(showTimer);
    if (anchor) laterHide();
  });
  document.addEventListener('focusin', (e) => {
    const el = target(e);
    if (el && el.matches(':focus-visible')) show(el);
  });
  document.addEventListener('focusout', (e) => { if (target(e) && anchor) hidePeek(); });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !anchor) return;
    e.preventDefault();
    e.stopPropagation();
    hidePeek();
  }, true);
  document.addEventListener('click', (e) => {
    const el = target(e);
    if (!el || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    hidePeek();
    if (el.tagName === 'A' && canHover()) return; // PC : le lien mène aux Règles
    e.preventDefault();
    openSheet(el);
  });
  window.addEventListener('scroll', () => { if (anchor) hidePeek(); }, true);
  window.addEventListener('resize', () => { if (anchor) hidePeek(); });
  window.addEventListener('hashchange', hidePeek);
}

