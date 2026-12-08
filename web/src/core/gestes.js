/* Gestes tactiles (3.0, lot 3, UX5 ; chantier gestes-panneaux). Aucune bibliothèque : Pointer Events pour la ligne qui
   glisse et l'appui long, événements de toucher (passifs) pour tirer pour actualiser et glisser entre onglets — ces deux
   gestes vivent à côté du défilement natif, qui annule les Pointer Events dès qu'il démarre. Logique pure (seuils,
   élastique, décisions) : core/gestes-logique.js, testée sous Node.

   - Glisser une ligne : un élément marqué data-glisse-g / data-glisse-d (glisseAttrs de gestes-logique.js) suit le doigt ;
     la bande découverte dit l'action ; relâché au-delà du seuil, l'action de la vue part (un bouton de la ligne qui porte
     cette action est cliqué, sinon l'action reçoit la ligne), et la ligne revient en ressort. Annulation : celle que
     l'action pousse dans la pile commune (core/undo.js). Le défilement vertical garde toujours la main (touch-action:
     pan-y sur ces lignes : un geste vertical est rendu au navigateur, qui annule le nôtre).
   - Appui long (doigt), clic droit (souris), touche Menu ou Maj+F10 (clavier) : menu contextuel de l'élément : ses gestes
     de glisser, les entrées que la vue ajoute (view.menu(el, ctx)), ses boutons, ses liens (ouvrir, ouvrir à côté, dans
     une autre fenêtre, copier le lien) et « Annuler … » (pile commune). Maj+clic droit garde le menu du navigateur.
     Les cibles d'aperçu des règles (views/_peek.js) gardent leur appui long.
   - Tirer pour actualiser (doigt, haut de l'écran) : relit les données de l'écran par le store (une lecture déjà en cours
     n'est pas doublée ; le temps réel continue d'appliquer ses avis). Commencé dans l'en-tête : « gdg:geste »
     { type: 'tirer-haut' } (palette de commandes, UX1) ; si personne ne le prend, l'écran est actualisé.
   - Glisser entre onglets (téléphone) : onglets de l'écran ([data-onglets], role=tablist, navigation de Mon espace), sinon
     onglets de l'espace (#subnav).
   - Vibrations : seulement avec le réglage « Vibrations » (core/motion.js buzz, coupé par défaut).
   Jamais sur la carte (ses propres gestes), dans un champ, en mode Personnaliser, ni sur l'écran de table. */
import { t } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { sheet, topSheet, announce, copy, toast } from './dom.js';
import { app } from './app.js';
import { route, go } from './router.js';
import { store } from './store.js';
import { api } from './api.js';
import { canUndo, lastUndoLabel, undo } from './undo.js';
import { motionOn, fadesOn, curve, buzz } from './motion.js';
import { creerReconnaisseur, tirage, ongletVoisin, seuilOnglets, auBord, itemsMenu, SEUILS } from './gestes-logique.js';
import { cibleDeLien, PANNEAU } from '../../../shared/panneau.js';
import { ouvrirFenetre, enPanneau } from './fenetres.js';

/** Icônes propres aux gestes et au panneau (même dessin que core/icons.js : 24 × 24, trait). */
const IC = {
  cote: 'M4 5h16v14H4zM14 5v14M16.5 9h1.5M16.5 12h1.5',
  fenetre: 'M8 8h12v12H8zM4 16V4h12',
};
export const gpIcon = (n) => (IC[n] ? `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${IC[n]}"/></svg>` : icon(n));

// #pouce : le bouton du mode « une main » (UX15) a son propre appui long (feuille des autres actions)
const HORS = '.ct-pz, .mj-pz, [data-lay-edit], [data-gestes="non"], input, textarea, select, [contenteditable="true"], .gp-menu, .view-tv, .view-imprimer, #pouce';
const PEEK = '[data-srd], [data-peek], [data-peek-local]';
const LIGNE = '[data-glisse-g], [data-glisse-d]';
const ZONE = '#view, #panneau-gp, dialog.sheet[open]';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const anim = (el, frames, o) => { try { return el?.animate ? el.animate(frames, o) : null; } catch (e) { return null; } };
// « Ouvrir à côté » : au PC, ou depuis le panneau lui-même (c'est sa fenêtre qui ajoute l'onglet)
const largeEcran = () => enPanneau() || (typeof innerWidth === 'number' && innerWidth >= PANNEAU.ecranMin);

// ------------------------------------------------------------ cibles
/** Élément sur lequel un menu contextuel a un sens (ligne, carte, lien), ou null (menu du navigateur gardé). */
export function cibleMenu(el) {
  if (!(el instanceof Element) || el.closest(HORS) || !el.closest(ZONE)) return null;
  const explicite = el.closest('[data-menu]');
  if (explicite) return explicite.dataset.menu === 'non' ? null : explicite;
  const ligne = el.closest(LIGNE);
  if (ligne) return ligne;
  // texte long (corps d'une page, notes) : la sélection du texte et le menu du navigateur restent
  if (el.closest('.prose, .md, .wk-article, pre, blockquote')) return el.closest('a[href^="#/"]');
  const item = el.closest('li[data-key], tr[data-key]');
  if (item && item.closest(ZONE) && (item.querySelector('[data-a], a[href^="#/"]') || item.matches('a[href^="#/"]'))) return item;
  return el.closest('a[href^="#/"]');
}
const libelle = (b) => String(b.getAttribute('aria-label') || b.getAttribute('title') || b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
const visible = (b) => !!(b.offsetParent || b.getClientRects().length);
const TITRES = ['.wk-card-t', '.t', 'h2', 'h3', 'b', 'strong', 'a']; // par ordre de préférence (pas l'ordre du document)
function titreDe(el) {
  let h = null;
  for (const sel of el.matches('a') ? TITRES.slice(0, 4) : TITRES) if ((h = el.querySelector(sel))) break;
  h ||= el;
  const s = String(h.innerText || h.textContent || '').replace(/\s+/g, ' ').trim();
  return s.length > 60 ? s.slice(0, 58) + '…' : s;
}

/** Côté glissable d'une ligne : { a, lib, ic, ton, bouton } ou null. */
function cote(ligne, k) {
  const a = ligne.getAttribute(`data-glisse-${k}`);
  if (!a) return null;
  let bouton = null;
  try { bouton = ligne.querySelector(`[data-a="${CSS.escape(a)}"]`); } catch (e) { bouton = null; }
  if (bouton && (bouton.disabled || bouton.getAttribute('aria-disabled') === 'true')) return null;
  return { a, bouton, lib: ligne.getAttribute(`data-glisse-${k}-lib`) || (bouton ? libelle(bouton) : a), ic: ligne.getAttribute(`data-glisse-${k}-ic`) || '', ton: ligne.getAttribute(`data-glisse-${k}-ton`) || '' };
}
/** Actions propres aux gestes, sans bouton dans la ligne (ex. « so-notif-lue » de _soiree.js) : fn(ligne, ctx). */
const ACTIONS = {};
export function actionsGestes(o) { Object.assign(ACTIONS, o); }
/** Lance l'action nommée sur el comme le ferait un clic (sans toucher au socle) : module du tableau de bord
 *  (data-w-type), vue courante, puis actions des gestes. Rend vrai si une action a été trouvée. */
function lancerAction(el, nom) {
  let ctx = app.ctx();
  let fn = null;
  const wEl = el.closest('[data-w-type]');
  if (wEl) {
    const w = app.widgets.get(wEl.dataset.wType);
    fn = w?.actions?.[nom] || null;
    if (fn) ctx = { ...ctx, wid: wEl.dataset.w, widget: w, size: wEl.dataset.size };
  }
  fn ||= ctx.view?.actions?.[nom] || ACTIONS[nom];
  if (!fn) return false;
  const oups = (e) => { console.error(e); toast(e?.message ? t('app.actionError', { msg: e.message }) : t('app.renderError'), { type: 'error' }); };
  try { const r = fn(el, ctx); if (r && typeof r.catch === 'function') r.catch(oups); } catch (e) { oups(e); }
  return true;
}
/** « Annuler … » du menu : le bouton d'annulation de l'en-tête (l'action globale « undo » de la coquille, avec son message),
 *  sinon la pile commune directement. */
async function annuler() {
  const b = document.querySelector('#top [data-a="undo"]');
  if (b instanceof HTMLButtonElement && !b.disabled) { b.click(); return; }
  if (!canUndo()) return;
  const l = await undo();
  if (l) toast(t('undo.done', { label: l }));
  app.render();
}
/** Lance le geste d'un côté : le bouton de la ligne (ses données, ses droits), sinon l'action de la vue sur la ligne. */
function lancer(ligne, c) {
  if (c.bouton && c.bouton.isConnected) { c.bouton.click(); return; }
  lancerAction(ligne, c.a);
}

// ------------------------------------------------------------ menu contextuel
/** Entrées du menu d'un élément (déjà normalisées par itemsMenu). */
export function entreesMenu(el) {
  const out = [];
  const ctx = app.ctx();
  if (el.matches(LIGNE)) {
    for (const k of ['g', 'd']) { const c = cote(el, k); if (c) out.push({ label: c.lib, icon: c.ic, ton: c.ton, run: () => lancer(el, c) }); }
  }
  // entrées propres à la vue (publier une page du wiki…) : view.menu(el, ctx) → [{ label, icon, run, danger }]
  try { for (const it of ctx.view?.menu?.(el, ctx) || []) out.push(it); } catch (e) { console.error(e); }
  // boutons de l'élément (leur action, leurs droits : rien de ce que l'écran ne propose pas déjà)
  const boutons = [...(el.matches('[data-a]') ? [el] : []), ...el.querySelectorAll('[data-a]')]
    .filter((b) => (b.tagName === 'BUTTON' || b.tagName === 'A') && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b));
  for (const b of boutons) {
    const svg = b.querySelector('svg.ic');
    out.push({ label: libelle(b), svg: svg ? svg.outerHTML : '', danger: b.classList.contains('danger'), run: () => { if (b.isConnected) b.click(); } });
  }
  // liens : ouvrir, à côté, dans une autre fenêtre, copier
  const a = el.matches('a[href^="#/"]') ? el : el.querySelector('a[href^="#/"]');
  if (a) {
    const href = a.getAttribute('href');
    const c = cibleDeLien(href);
    out.push({ label: t('gp.menu.open'), icon: 'right', run: () => go(href) });
    if (c && largeEcran()) out.push({ label: t('gp.menu.beside'), gp: 'cote', run: () => import('./panneau.js').then((m) => m.ouvrirPanneau(c)) });
    out.push({ label: t('gp.menu.window'), gp: 'fenetre', run: () => ouvrirFenetre(href) });
    out.push({ label: t('gp.menu.copyLink'), icon: 'link', run: () => copy(new URL(href, location.href).href) });
  }
  if (canUndo()) out.push({ label: t('undo.label', { label: lastUndoLabel() }), icon: 'undo', toujours: true, run: annuler });
  return itemsMenu(out);
}

const itemHtml = (it, i) => `<button type="button" role="menuitem" class="gp-mi${it.danger ? ' danger' : ''}${it.ton ? ` gp-ton-${esc(it.ton)}` : ''}" data-gp-i="${i}" tabindex="-1">${it.svg || (it.gp ? gpIcon(it.gp) : it.icon ? icon(it.icon) : '<span class="ic" aria-hidden="true"></span>')}<span>${esc(it.label)}</span></button>`;

let menuOuvert = null; // { el (popover), close() }
/** Ferme le menu ouvert (s'il y en a un). */
export function fermerMenu() { menuOuvert?.close(); }

/**
 * Ouvre le menu contextuel d'un élément. o : { x, y (point d'appui ; sinon sous l'élément), clavier }. Au doigt (ou sur
 * un écran étroit) : feuille du bas ; à la souris : menu posé au point du clic. Rend vrai si un menu s'est ouvert.
 */
export function ouvrirMenu(cible, o = {}) {
  const items = entreesMenu(cible);
  if (!items.length) return false;
  fermerMenu();
  const titre = titreDe(cible);
  const label = titre ? t('gp.menu.of', { name: titre }) : t('gp.menu.label');
  const retour = o.clavier ? (document.activeElement instanceof HTMLElement ? document.activeElement : null) : null;
  const choisir = (i) => {
    const it = items[i];
    if (!it) return;
    fermerMenu();
    try { const r = it.run(); if (r && typeof r.catch === 'function') r.catch((e) => console.error(e)); } catch (e) { console.error(e); }
  };
  const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches && innerWidth >= 720;
  if (!fine || o.feuille) {
    // feuille du bas (doigt) : même liste, focus et retour arrière gérés par la feuille commune
    const s = sheet({ title: `${icon('more')} ${esc(label)}`, cls: 'gp-menu-sheet', body: `<div class="gp-menu gp-menu-f" role="menu" aria-label="${esc(label)}">${items.map(itemHtml).join('')}</div>`, onClose: () => { if (menuOuvert?.s === s) menuOuvert = null; } });
    s.el.querySelector('.gp-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-gp-i]'); if (b) { e.preventDefault(); choisir(Number(b.dataset.gpI)); } });
    clavierMenu(s.el.querySelector('.gp-menu'), () => s.close(null));
    menuOuvert = { s, close: () => s.close(null) };
    setTimeout(() => s.el.querySelector('[data-gp-i]')?.focus({ preventScroll: true }), 40);
    return true;
  }
  const m = document.createElement('div');
  m.className = 'gp-menu gp-menu-p';
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', label);
  m.innerHTML = `${titre ? `<p class="gp-menu-t" aria-hidden="true">${esc(titre)}</p>` : ''}${items.map(itemHtml).join('')}`;
  document.body.appendChild(m);
  const r = cible.getBoundingClientRect();
  const x = Number.isFinite(o.x) && o.x > 0 ? o.x : r.left + 16;
  const y = Number.isFinite(o.y) && o.y > 0 ? o.y : r.bottom - 4;
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  m.style.top = `${y + h + 8 > innerHeight ? Math.max(8, y - h) : y}px`;
  if (fadesOn()) anim(m, motionOn() ? [{ opacity: 0, transform: 'scale(.96) translateY(-4px)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: curve('sortie') });
  const dehors = (e) => { if (!m.contains(e.target)) close(); };
  const close = () => {
    if (!m.isConnected) return;
    m.remove();
    document.removeEventListener('pointerdown', dehors, true);
    removeEventListener('resize', close);
    removeEventListener('scroll', close, true);
    if (menuOuvert?.el === m) menuOuvert = null;
    if (retour?.isConnected) retour.focus({ preventScroll: true });
  };
  m.addEventListener('click', (e) => { const b = e.target.closest('[data-gp-i]'); if (b) { e.preventDefault(); choisir(Number(b.dataset.gpI)); } });
  clavierMenu(m, close);
  setTimeout(() => { document.addEventListener('pointerdown', dehors, true); addEventListener('resize', close); addEventListener('scroll', close, true); }, 0);
  menuOuvert = { el: m, close };
  m.querySelector('[data-gp-i]')?.focus({ preventScroll: true });
  return true;
}
/** Clavier d'un menu : flèches, Début, Fin, Échap et Tab ferment ; une lettre va à l'entrée qui commence par elle. */
function clavierMenu(m, close) {
  m.addEventListener('keydown', (e) => {
    const list = [...m.querySelectorAll('[data-gp-i]')];
    const i = list.indexOf(document.activeElement);
    let j = null;
    if (e.key === 'ArrowDown') j = (i + 1) % list.length;
    else if (e.key === 'ArrowUp') j = (i - 1 + list.length) % list.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = list.length - 1;
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); return; }
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase();
      const from = list.slice(i + 1).concat(list.slice(0, i + 1));
      const hit = from.find((b) => b.textContent.trim().toLowerCase().startsWith(k));
      if (hit) j = list.indexOf(hit);
    }
    if (j === null) return;
    e.preventDefault();
    e.stopPropagation();
    list[j]?.focus();
  });
}

// ------------------------------------------------------------ glisser une ligne
/* La ligne suit le doigt par une animation Web gardée (un nouveau rendu de l'écran ne l'interrompt pas) ; la bande
   découverte est un calque posé sur la page, exactement sur la part de la ligne qui s'est déplacée (il ne la couvre
   jamais). */
function bandeHtml(c) { return `${c.ic ? icon(c.ic) : ''}<span>${esc(c.lib)}</span>`; }
function suivreLigne(st, dx, pret) {
  const { ligne, r } = st;
  if (!st.a) st.a = anim(ligne, [{ transform: 'translateX(0)' }], { duration: 1, fill: 'forwards' });
  try { st.a?.effect?.setKeyframes([{ transform: `translateX(${dx}px)` }]); } catch (e) { /* */ }
  const k = dx < 0 ? 'g' : 'd';
  const c = k === 'g' ? st.g : st.d;
  if (!c) { st.bande && (st.bande.style.width = '0'); return; }
  if (!st.bande) {
    st.bande = document.createElement('div');
    st.bande.className = 'gp-bande';
    st.bande.setAttribute('aria-hidden', 'true');
    document.body.appendChild(st.bande);
  }
  if (st.bandeK !== k) { st.bande.innerHTML = bandeHtml(c); st.bande.dataset.cote = k; st.bande.dataset.ton = c.ton || ''; st.bandeK = k; }
  const w = Math.abs(dx);
  Object.assign(st.bande.style, { top: `${r.top}px`, height: `${r.height}px`, width: `${w}px`, left: `${k === 'g' ? r.right - w : r.left}px` });
  st.bande.classList.toggle('pret', !!pret);
}
function finLigne(st, valide) {
  const { ligne } = st;
  const from = st.r0dx || 0;
  const done = () => { try { st.a?.cancel(); } catch (e) { /* */ } st.bande?.remove(); };
  if (!motionOn()) { done(); return; }
  try { st.a?.cancel(); } catch (e) { /* */ }
  st.a = null;
  const frames = valide
    ? [{ transform: `translateX(${from}px)` }, { transform: `translateX(${Math.sign(from) * Math.min(st.r.width * 0.5, Math.abs(from) + 40)}px)`, offset: 0.35 }, { transform: 'translateX(0)' }]
    : [{ transform: `translateX(${from}px)` }, { transform: 'translateX(0)' }];
  const a2 = anim(ligne, frames, { duration: valide ? 420 : 320, easing: valide ? curve('sortie') : curve('ressort') });
  if (st.bande) {
    const b = st.bande;
    const a3 = anim(b, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
    const rm = () => b.remove();
    if (a3) { a3.onfinish = rm; a3.oncancel = rm; } else rm();
    setTimeout(rm, 600);
  }
  if (!a2) done();
}

// ------------------------------------------------------------ actualiser
const rien = () => new Promise(() => {});
/** Clés du store que lit l'écran affiché : son rendu refait à blanc (comme la prélecture de core/app.js), sans rien
 *  afficher ni rien écrire. */
function clesDeLEcran() {
  const ctx = app.ctx();
  const v = ctx.view;
  if (!v?.render) return [];
  try {
    return [...store.track(() => v.render(Object.assign(ctx, {
      go: () => {}, toast: () => {}, sheet: rien, form: rien, confirm: rien, announce: () => {}, set: () => {}, play: () => {},
      setPrefs: () => {}, setCampaignPrefs: () => {}, pushUndo: () => {},
      api: { ...api, post: rien, put: rien, patch: rien, del: rien, delete: rien },
    }))).deps];
  } catch (e) { return []; }
}
/** Relit les données de l'écran affiché (clés lues par son dernier rendu) ; une lecture en cours n'est pas doublée.
 *  Rend une promesse résolue quand les relectures sont finies. */
export async function relireEcran() {
  const keys = clesDeLEcran().filter((k) => k.startsWith('/api/'));
  // périmée puis relue par son chargeur (celui donné à use()) ; une lecture déjà en cours est reprise telle quelle
  for (const k of keys) { store.invalidate(k, { exact: true }); store.warm(k, { maxAge: 0 }); }
  const res = await Promise.allSettled(keys.map((k) => store.fetch(k)));
  app.render();
  const ko = res.find((x) => x.status === 'rejected');
  if (ko && res.every((x) => x.status === 'rejected')) throw ko.reason;
  return keys.length;
}
let indic = null;
function indicateur() {
  if (indic?.isConnected) return indic;
  indic = document.createElement('div');
  indic.className = 'gp-tirer';
  indic.setAttribute('aria-hidden', 'true');
  indic.innerHTML = `<span class="gp-tirer-r">${icon('refresh')}</span><span class="gp-tirer-l"></span>`;
  document.body.appendChild(indic);
  return indic;
}
function montrerTirage(y, pret, part) {
  const el = indicateur();
  el.style.transform = `translate(-50%, ${Math.round(y - 48)}px)`;
  el.style.opacity = String(Math.min(1, part * 1.4));
  el.querySelector('.gp-tirer-r').style.transform = `rotate(${Math.round(part * 270)}deg)`;
  el.classList.toggle('pret', pret);
  const l = el.querySelector('.gp-tirer-l');
  const txt = t(pret ? 'gp.pull.release' : 'gp.pull.hint');
  if (l.textContent !== txt) l.textContent = txt;
}
function cacherTirage() {
  const el = indic;
  if (!el?.isConnected) return;
  const a = fadesOn() ? anim(el, [{ opacity: el.style.opacity || 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }) : null;
  const rm = () => { el.remove(); if (indic === el) indic = null; };
  if (a) { a.onfinish = rm; a.oncancel = rm; } else rm();
}
async function actualiser() {
  const el = indicateur();
  el.classList.add('charge');
  el.style.opacity = '1';
  el.style.transform = `translate(-50%, ${SEUILS.tirer - 48}px)`;
  el.querySelector('.gp-tirer-l').textContent = t('gp.pull.loading');
  buzz('tap');
  try {
    await relireEcran();
    announce(t('gp.pull.done'));
  } catch (e) {
    announce(t('gp.pull.fail'));
  } finally {
    el.classList.remove('charge');
    cacherTirage();
  }
}

// ------------------------------------------------------------ onglets
/** Onglets entre lesquels glisser : [{ el }] dans l'ordre et le rang de l'onglet courant, ou null. */
export function jeuOnglets() {
  const vu = (e) => e && visible(e);
  const sets = [
    ...document.querySelectorAll('#view [data-onglets]'),
    ...document.querySelectorAll('#view [role="tablist"]'),
    ...document.querySelectorAll('#view .esp-nav'),
    ...document.querySelectorAll('#subnav .subnav-tabs'),
  ].filter(vu);
  for (const s of sets) {
    const items = [...s.querySelectorAll('[role="tab"], a[href], button[data-a]')].filter((x) => vu(x) && !x.disabled && x.closest('[data-onglets], [role="tablist"], .esp-nav, .subnav-tabs') === s);
    if (items.length < 2) continue;
    const i = items.findIndex((x) => x.getAttribute('aria-selected') === 'true' || x.hasAttribute('aria-current') || x.classList.contains('on'));
    if (i >= 0) return { items, i };
  }
  return null;
}
function defilableEnX(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 2) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}
function defileEnY(el) {
  for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) if (n.scrollTop > 0) return true;
  return (scrollY || document.documentElement.scrollTop || 0) > 0;
}

// ------------------------------------------------------------ installation
let installe = false;
let avaler = 0; // le clic et le menu natif qui suivent un appui long sont absorbés jusqu'à cet instant…
let avalerDans = null; // … partout (appui long), ou seulement dans la ligne qui a glissé
let clavierAt = 0;
/** Écoutes uniques (appelé par le noyau de campagne). */
export function installGestes() {
  if (installe || typeof document === 'undefined') return;
  installe = true;
  // classe sur <html> : les règles de c-gestes.css (touch-action des lignes, pas de « tirer » natif) vont avec ce module
  document.documentElement.classList.add('gp-gestes');

  // ---- pointeur : glisser une ligne, appui long
  let st = null; // geste en cours { id, rec, ligne, cible, g, d, r, timer, x, y }
  const finir = () => { if (st?.timer) clearTimeout(st.timer); st = null; };
  document.addEventListener('pointerdown', (e) => {
    if (st) finir();
    if (e.pointerType === 'mouse' || !e.isPrimary || e.button > 0) return;
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el.closest(HORS)) return;
    const ligne = el.closest(LIGNE);
    const zoneOk = ligne?.closest(ZONE);
    const g = zoneOk ? cote(ligne, 'g') : null;
    const d = zoneOk ? cote(ligne, 'd') : null;
    const cible = el.closest(PEEK) ? null : cibleMenu(el);
    if (!g && !d && !cible) return;
    const r = (g || d) ? ligne.getBoundingClientRect() : null;
    const rec = creerReconnaisseur({ gauche: !!g, droite: !!d, appuiLong: !!cible, largeur: r?.width });
    st = { id: e.pointerId, rec, ligne: g || d ? ligne : null, cible, g, d, r, x: e.clientX, y: e.clientY, timer: 0 };
    const dec = rec.feed({ type: 'down', x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (dec?.action === 'armer') {
      const mine = st;
      st.timer = setTimeout(() => {
        if (st !== mine) return;
        const v = rec.feed({ type: 'timer', t: now() });
        if (v?.action === 'appui-long' && mine.cible?.isConnected && !menuOuvert) {
          avaler = Date.now() + 1500;
          avalerDans = null;
          try { getSelection()?.removeAllRanges(); } catch (err) { /* */ }
          buzz('tap');
          ouvrirMenu(mine.cible, { x: mine.x, y: mine.y, feuille: true });
        }
      }, dec.delai);
    }
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id) return;
    const dec = st.rec.feed({ type: 'move', x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (!dec) return;
    if (dec.action === 'abandon') { finir(); return; } // défilement : le navigateur garde la main
    if (dec.action === 'debut') {
      if (st.timer) clearTimeout(st.timer);
      try { st.ligne.setPointerCapture(e.pointerId); } catch (err) { /* */ }
      st.ligne.dataset.gpGlisse = '';
      return;
    }
    if (dec.action === 'suivre') {
      st.r0dx = dec.dx;
      suivreLigne(st, dec.dx, dec.pret);
      if (dec.franchi) buzz('tap');
    }
  }, { passive: true });
  const fin = (e, type) => {
    if (!st || e.pointerId !== st.id) return;
    const cur = st;
    finir();
    const dec = cur.rec.feed({ type, x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (cur.ligne) delete cur.ligne.dataset.gpGlisse;
    if (!dec) return;
    if (dec.action === 'valider') {
      const c = dec.sens === 'gauche' ? cur.g : cur.d;
      finLigne(cur, true);
      avaler = 0;
      if (c) lancer(cur.ligne, c); // (clic synchrone sur le bouton de la ligne : avant d'absorber le clic du doigt levé)
      avaler = Date.now() + 400; // le clic du doigt levé ne doit pas aussi toucher un bouton de la ligne
      avalerDans = cur.ligne;
    } else if (dec.action === 'retour') finLigne(cur, false);
    else if (dec.action === 'avaler') { avaler = Date.now() + 450; avalerDans = null; }
  };
  document.addEventListener('pointerup', (e) => fin(e, 'up'), { passive: true });
  document.addEventListener('pointercancel', (e) => fin(e, 'cancel'), { passive: true });
  // clic qui suit un appui long ou un glisser : absorbé (l'action de l'élément n'a pas lieu en plus)
  // (un seul clic : celui du doigt levé, qui tomberait sinon sur le fond de la feuille du menu et la refermerait)
  window.addEventListener('click', (e) => {
    if (Date.now() >= avaler || (avalerDans && !(e.target instanceof Node && avalerDans.contains(e.target)))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    avaler = 0;
  }, true);

  // ---- clic droit (souris), appui long d'Android (contextmenu), touche Menu
  document.addEventListener('contextmenu', (e) => {
    if (Date.now() < avaler) { e.preventDefault(); return; } // appui long déjà traité par la minuterie
    if (e.shiftKey || menuOuvert) return;
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el.closest(PEEK)) return;
    // menu demandé au clavier (touche Menu) : déjà ouvert par keydown
    if (Date.now() - clavierAt < 600) { e.preventDefault(); return; }
    const cible = cibleMenu(el);
    if (!cible) return;
    e.preventDefault();
    const touch = e.pointerType === 'touch' || (st && st.cible === cible);
    if (st) finir();
    if (ouvrirMenu(cible, { x: e.clientX, y: e.clientY, feuille: touch })) { buzz('tap'); if (touch) { avaler = Date.now() + 800; avalerDans = null; } }
  }, true);
  document.addEventListener('keydown', (e) => {
    const k = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
    if (!k || menuOuvert) return;
    const el = document.activeElement;
    const cible = el instanceof Element ? cibleMenu(el) : null;
    if (!cible) return;
    e.preventDefault();
    clavierAt = Date.now();
    ouvrirMenu(cible, { clavier: true });
  });

  // ---- toucher : tirer pour actualiser, glisser entre onglets
  let tt = null; // { x0, y0, mode: null|'tirer'|'onglets'|'non', rec, jeu, haut }
  document.addEventListener('touchstart', (e) => {
    tt = null;
    if (e.touches.length !== 1 || topSheet() || menuOuvert) return;
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el.closest(HORS)) return;
    const p = e.touches[0];
    const dansVue = !!el.closest('#view');
    const haut = !!el.closest('#top');
    const v = route();
    if (v.name !== 'campaign' || (!dansVue && !haut)) return;
    tt = { x0: p.clientX, y0: p.clientY, mode: null, haut, dansVue, el };
    // glisser entre onglets : téléphone, hors d'une ligne glissable, d'un élément qui défile en largeur, du bord
    if (dansVue && innerWidth < 900 && !el.closest(LIGNE) && !auBord(p.clientX, innerWidth) && !defilableEnX(el)) {
      const jeu = jeuOnglets();
      if (jeu) { tt.jeu = jeu; tt.rec = creerReconnaisseur({ gauche: jeu.i < jeu.items.length - 1, droite: jeu.i > 0, seuil: seuilOnglets(innerWidth) }); tt.rec.feed({ type: 'down', x: p.clientX, y: p.clientY, t: e.timeStamp }); }
    }
    tt.peutTirer = !defileEnY(el);
  }, { passive: true });
  let vueAnim = null;
  document.addEventListener('touchmove', (e) => {
    if (!tt || tt.mode === 'non' || e.touches.length !== 1) return;
    const p = e.touches[0];
    const dx = p.clientX - tt.x0, dy = p.clientY - tt.y0;
    if (tt.mode === null) {
      if (Math.hypot(dx, dy) <= SEUILS.pente) return;
      if (tt.peutTirer && dy > 0 && Math.abs(dy) > SEUILS.ratio * Math.abs(dx)) tt.mode = 'tirer';
      else if (tt.rec) {
        const dec = tt.rec.feed({ type: 'move', x: p.clientX, y: p.clientY, t: e.timeStamp });
        tt.mode = dec?.action === 'debut' ? 'onglets' : 'non';
        if (tt.mode === 'non') return;
      } else { tt.mode = 'non'; return; }
    }
    if (tt.mode === 'tirer') {
      if ((scrollY || 0) > 0) { tt.mode = 'non'; cacherTirage(); return; }
      const g = tirage(dy);
      tt.pret = g.pret;
      montrerTirage(g.y, g.pret, g.part);
      if (g.pret && !tt.vibre) { tt.vibre = true; buzz('tap'); }
      return;
    }
    if (tt.mode === 'onglets') {
      const dec = tt.rec.feed({ type: 'move', x: p.clientX, y: p.clientY, t: e.timeStamp });
      if (dec?.action === 'suivre' && motionOn()) {
        const main = document.getElementById('view');
        if (!vueAnim) vueAnim = anim(main, [{ transform: 'translateX(0)' }], { duration: 1, fill: 'forwards' });
        try { vueAnim?.effect?.setKeyframes([{ transform: `translateX(${Math.round(dec.dx * 0.35)}px)`, opacity: 1 - Math.min(0.25, Math.abs(dec.dx) / 1200) }]); } catch (err) { /* */ }
      }
    }
  }, { passive: true });
  const finToucher = (e, annule) => {
    const cur = tt;
    tt = null;
    if (!cur) return;
    if (cur.mode === 'tirer') {
      if (cur.pret && !annule) {
        // tiré depuis l'en-tête : la palette (UX1) peut le prendre ; sinon on actualise
        if (cur.haut) {
          const ev = new CustomEvent('gdg:geste', { detail: { type: 'tirer-haut' }, cancelable: true });
          document.dispatchEvent(ev);
          if (ev.defaultPrevented) { cacherTirage(); return; }
        }
        actualiser();
      } else cacherTirage();
      return;
    }
    if (cur.mode === 'onglets') {
      const p = e.changedTouches?.[0];
      const dec = cur.rec.feed(annule || !p ? { type: 'cancel' } : { type: 'up', x: p.clientX, y: p.clientY, t: e.timeStamp });
      const a = vueAnim;
      vueAnim = null;
      const j = dec?.action === 'valider' ? ongletVoisin(cur.jeu.items.length, cur.jeu.i, dec.sens) : null;
      if (a) {
        try { a.cancel(); } catch (err) { /* */ }
        if (j === null && motionOn()) anim(document.getElementById('view'), [{ transform: `translateX(${Math.round((cur.rec.dx || 0) * 0.35)}px)` }, { transform: 'none' }], { duration: 260, easing: curve('ressort') });
      }
      if (j !== null) {
        const cible = cur.jeu.items[j];
        avaler = 0;
        cible.click();
        announce(t('gp.tabs.now', { name: libelle(cible) }));
      }
    }
  };
  document.addEventListener('touchend', (e) => finToucher(e, false), { passive: true });
  document.addEventListener('touchcancel', (e) => finToucher(e, true), { passive: true });
  // changement d'écran ou feuille ouverte : rien ne reste à moitié
  addEventListener('hashchange', () => { fermerMenu(); cacherTirage(); });
}

/** Pour les tests de bout en bout : état du module. */
export const etatGestes = () => ({ installe, menu: !!menuOuvert, avaler: Math.max(0, avaler - Date.now()) });
