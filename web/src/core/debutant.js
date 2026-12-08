/* Mode débutant (3.1, JO6, chantier heros-prestige). Chargé à la demande avec l'écran du mode (views/debutant.js, que
   noyau.js charge par loadView seulement quand la préférence du compte beginner est active) : rien dans le socle ni dans
   le noyau tant qu'elle est coupée, ni code, ni styles, ni textes.
   - Bouton « ? » flottant (.hr-db) dans une campagne : « Que puis-je faire maintenant ? » (conseils selon la situation :
     hors combat, mon tour, tour d'un autre (réaction), à 0 PV), « Explique-moi la fiche » et « Couper le mode débutant »
     (un geste, message avec « Rétablir »).
   - « Explique-moi la fiche » (html.hr-db-explique) : chaque nombre et chaque mot de la fiche se touche pour son
     explication en langage simple (shared/debutant.js), d'où vient ce +5, et le détail complet de la fiche (explainFlow)
     pour la CA, l'initiative, la vitesse, les sauvegardes et les sorts. Rien ne se lance pendant ce mode : un toucher
     explique, il n'agit pas. « Terminer » (ou Échap) en sort.
   - Glossaire au toucher : un terme de jeu (.term) hors d'un bouton ou d'un lien ouvre la même bulle, avec la règle de la
     version de règles de la campagne (views/_peek.js : ruleOf, srdRef).
   Les textes viennent du dictionnaire (hp.db.*) et de shared/debutant.js (explications FR/EN). */
import { app } from './app.js';
import { route, onRoute, go } from './router.js';
import { sheet, toast, announce } from './dom.js';
import { t, th, getLang } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { userPrefs, onPrefs, setUserPrefs } from './prefs.js';
import { store } from './store.js';
import { derive } from '../../../shared/rules/index.js';
import { CIBLES, TITRES, cleDuDetail, cleDuTerme, expliquer, decomposer, situationDe, suggestions, pointsForts } from '../../../shared/debutant.js';
import { shownChar, charsKey } from '../views/_espace.js';
import { ruleOf, srdRef } from '../views/_peek.js';

/** Clés expliquées en détail par la fiche (views/_g1-flows.js explainFlow) : bouton « D'où vient ce nombre ? ». */
const DETAIL = new Set(['ac', 'init', 'speed', 'spellDc', 'spellAttack', 'hpMax']);
const INTERACTIF = 'button, a, input, select, textarea, label, summary, [role="button"], [contenteditable="true"]';

let el = null;
let wired = false;
let explique = false;
let bandeau = null;
let bulle = null;
let ancre = null;
let queued = false;

const root = () => document.documentElement;
const safe = (fn) => { try { return fn(); } catch (e) { return null; } };
const lang = () => (getLang() === 'en' ? 'en' : 'fr');
const signe = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);

/** Personnage de l'écran : celui de l'URL (fiche complète reçue), sinon le mien. */
function perso(ctx) {
  if (!ctx?.cid) return null;
  const id = ctx.route?.id;
  const list = store.get(charsKey(ctx))?.items || [];
  const c = (id && list.find((x) => x.id === id)) || safe(() => shownChar(ctx));
  return c?.sheet && (c.access === 'owner' || c.access === 'full' || c.mine) ? c : null;
}
const surFiche = (ctx) => ctx?.view?.id === 'fiche' && !!perso(ctx);

/** Met le bouton à jour (campagne affichée, écran), le crée ou le retire. Appelée après chaque rendu et à chaque réglage. */
export function syncDebutant() {
  if (!wired) wire();
  const on = !!userPrefs().beginner;
  root().classList.toggle('hr-debutant', on);
  const r = route();
  const ctx = on && r.name === 'campaign' ? app.ctx() : null;
  const bare = !!document.querySelector('.app.bare');
  if (!ctx?.cid || bare) {
    finExplique(); fermerBulle();
    el?.remove(); el = null;
    return;
  }
  if (!el) el = build();
  const p = userPrefs();
  el.classList.toggle('hr-db-haut', !!p.oneHand);
  if (explique && !surFiche(ctx)) finExplique();
  if (ancre && !ancre.isConnected) fermerBulle();
}

function build() {
  const d = document.createElement('div');
  d.className = 'hr-db';
  d.setAttribute('role', 'group');
  d.setAttribute('aria-label', t('hp.db.title'));
  d.innerHTML = `<button type="button" class="hr-db-fab" aria-haspopup="dialog" title="${esc(t('hp.db.fab'))}">${icon('question')}<span>${esc(t('hp.db.fabShort'))}</span></button>`;
  d.querySelector('.hr-db-fab').addEventListener('click', (ev) => { ev.preventDefault(); menu(); });
  document.body.appendChild(d);
  return d;
}

/** Menu du bouton : trois grandes cibles. */
function menu() {
  const ctx = app.ctx();
  if (!ctx?.cid) return;
  fermerBulle();
  const fiche = surFiche(ctx);
  const s = sheet({
    title: `${icon('question')} ${esc(t('hp.db.title'))}`, label: t('hp.db.title'), cls: 'hr-db-sheet',
    body: `<div class="hr-db-menu" role="group" aria-label="${esc(t('hp.db.title'))}">
      <button type="button" class="btn primary hr-db-act" data-db="quoi">${icon('spCompass')}<span>${th('hp.db.what')}</span></button>
      <button type="button" class="btn hr-db-act" data-db="explique"${fiche ? '' : ' aria-describedby="hr-db-need"'}>${icon('eye')}<span>${th('hp.db.explain')}</span></button>
      ${fiche ? '' : `<p class="hint" id="hr-db-need">${th('hp.db.explainNeed')}</p>`}
      <p class="hint">${th('hp.db.tapTerm')}</p>
      <button type="button" class="btn ghost hr-db-act hr-db-off" data-db="off">${icon('x')}<span>${th('hp.db.off')}</span></button></div>`,
  });
  s.el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-db]');
    if (!b) return;
    const what = b.dataset.db;
    s.close();
    if (what === 'quoi') setTimeout(() => quoiFaire(), 180);
    else if (what === 'explique') lancerExplique();
    else if (what === 'off') couper();
  });
}

/** « Explique-moi la fiche » : sur la fiche, tout de suite ; ailleurs, la fiche de mon personnage s'ouvre d'abord. */
export function lancerExplique() {
  const ctx = app.ctx();
  if (!ctx?.cid) return;
  if (surFiche(ctx)) { debutExplique(); return; }
  const c = safe(() => shownChar(ctx));
  if (!c) { toast(t('hp.db.noChar')); return; }
  go(ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }));
  setTimeout(() => { if (surFiche(app.ctx())) debutExplique(); }, 500);
}

/** Coupe le mode (un geste) : message avec « Rétablir ». */
export function couper() {
  finExplique();
  fermerBulle();
  setUserPrefs({ beginner: false });
  toast(t('hp.db.offDone'), { action: { label: t('hp.db.undo'), run: () => setUserPrefs({ beginner: true }) } });
}

// ------------------------------------------------------------ « Que puis-je faire maintenant ? »
export function quoiFaire() {
  const ctx = app.ctx();
  if (!ctx?.cid) return;
  const c = perso(ctx) || safe(() => shownChar(ctx));
  const d = c?.sheet ? safe(() => derive(c.sheet)) : null;
  const combat = store.get(ctx.path('/combat'))?.current || null;
  const sit = situationDe({ d, combat, charId: c?.id || '', userId: ctx.me?.id || '' });
  const L = lang();
  const regle = (it) => {
    if (!it.rule) return '';
    const r = safe(() => ruleOf(ctx, [it.rule, it.fr]));
    return r ? ` ${srdRef(ctx, r.kind, r.id, `${icon('book')}<span>${th('hp.db.rule')}</span>`, { link: false })}` : '';
  };
  const nom = (it) => (it.texte ? esc(L === 'en' ? it.en : it.fr) : ctx.term(it.en, it.fr));
  const item = (it) => `<li class="hr-db-sug" data-key="sug-${esc(it.id)}"><p class="hr-db-sug-h"><b>${nom(it)}</b>${it.n ? ` <span class="hr-db-n">${th('hp.db.upTo', { dist: ctx.dist(it.n) })}</span>` : ''}</p>${it.why ? `<p class="hr-db-why">${esc(it.why[L])}</p>` : ''}${regle(it)}</li>`;
  let body = '';
  if (!d) body = `<p class="hr-db-intro">${th('hp.db.noChar')}</p>`;
  else {
    const groupes = suggestions(sit, d, c.sheet);
    body = `<p class="hr-db-sit" data-sit="${sit}"><b>${th('hp.db.s.' + sit)}</b><span>${th('hp.db.s.' + sit + 'Hint')}</span></p>
      ${groupes.map((g) => `<section class="hr-db-grp" data-key="g-${g.id}" aria-labelledby="hr-db-g-${g.id}"><h3 id="hr-db-g-${g.id}">${th('hp.db.g.' + g.id)}</h3><ul>${g.items.map(item).join('')}</ul></section>`).join('')}`;
    if (sit === 'hors') {
      const forts = pointsForts(d, 3).filter((x) => x.bonus > 0);
      if (forts.length) body += `<section class="hr-db-grp" data-key="g-forts" aria-labelledby="hr-db-g-forts"><h3 id="hr-db-g-forts">${th('hp.db.strong')}</h3><p class="hr-db-forts">${forts.map((x) => `<span class="hr-db-fort">${ctx.term(x.en, x.fr, { bold: false })} <b>${signe(x.bonus)}</b></span>`).join('')}</p><p class="hr-db-why">${th('hp.db.strongHint')}</p></section>`;
    }
  }
  sheet({
    title: `${icon('spCompass')} ${esc(t('hp.db.what'))}`, label: t('hp.db.what'), cls: 'hr-db-sheet hr-db-quoi',
    body: `${c ? `<p class="hint">${th('hp.db.for', { name: c.name })}</p>` : ''}${body}`,
  });
}

// ------------------------------------------------------------ « Explique-moi la fiche »
function debutExplique() {
  if (explique) return;
  explique = true;
  fermerBulle();
  root().classList.add('hr-db-explique');
  bandeau = document.createElement('div');
  bandeau.className = 'hr-db-bandeau';
  bandeau.setAttribute('role', 'status');
  bandeau.innerHTML = `${icon('eye')}<p class="hr-db-bt">${th('hp.db.banner')}</p><button type="button" class="btn sm primary hr-db-fin">${th('hp.db.done')}</button>`;
  bandeau.querySelector('.hr-db-fin').addEventListener('click', () => finExplique(true));
  document.body.appendChild(bandeau);
  announce(t('hp.db.srExplain'));
}
function finExplique(dit = false) {
  if (!explique) return;
  explique = false;
  root().classList.remove('hr-db-explique');
  bandeau?.remove(); bandeau = null;
  fermerBulle();
  if (dit) announce(t('hp.db.srDone'));
}

/** Cible expliquée sous un élément touché : { cle, el, id?, k? } ou null. */
function cibleDe(n) {
  const view = document.getElementById('view');
  if (!view || !(n instanceof Element) || !view.contains(n)) return null;
  for (const [sel, cle] of CIBLES) {
    const e = n.closest(sel);
    if (!e || !view.contains(e)) continue;
    if (cle === '@k') {
      const k = e.dataset.k || '';
      const c2 = cleDuDetail(k);
      if (c2) return { cle: c2, el: e, k, id: k.startsWith('save.') ? k.slice(5) : undefined };
      continue;
    }
    return { cle, el: e, id: e.dataset.id };
  }
  const tm = n.closest('.term');
  if (tm && view.contains(tm)) return { cle: 'terme', el: tm };
  return null;
}

/** Nom anglais et français d'un terme affiché (style bilingue, français seul ou anglais seul). */
function nomsDuTerme(tm) {
  const en = tm.querySelector('[lang="en"]')?.textContent?.trim() || '';
  const fr = (tm.querySelector('.term-fr')?.textContent || '').trim().replace(/^\(|\)$/g, '');
  const tout = tm.textContent.trim();
  return { en: en || (tm.getAttribute('lang') === 'en' ? tout : ''), fr: fr || (tm.getAttribute('lang') === 'fr' ? tout : ''), tout };
}

/** Règle liée à un élément (aperçu data-peek / data-srd déjà posé par l'écran) ou trouvée par son nom. */
function regleDe(ctx, e, noms) {
  const at = e.closest('[data-peek], [data-srd]');
  const ref = at?.getAttribute('data-peek') || at?.getAttribute('data-srd') || '';
  const m = /^([a-z-]+):(.+)$/.exec(ref);
  if (m) return { kind: m[1], id: m[2] };
  return noms.length ? safe(() => ruleOf(ctx, noms)) : null;
}

/** Ouvre la bulle d'explication d'une cible. */
function expliquerCible(cib) {
  const ctx = app.ctx();
  if (!ctx?.cid) return;
  const c = perso(ctx);
  const d = c?.sheet ? safe(() => derive(c.sheet)) : null;
  const L = lang();
  let cle = cib.cle;
  let titre = '';
  let noms = [];
  if (cle === 'terme') {
    const n = nomsDuTerme(cib.el);
    cle = cleDuTerme(n.en, n.fr, n.tout);
    titre = ctx.term(n.en || n.tout, n.fr || n.tout);
    noms = [n.en, n.fr, n.tout, cle && TITRES[cle]?.en, cle && TITRES[cle]?.fr].filter(Boolean);
  } else {
    const tt = TITRES[cle];
    if ((cle === 'ability' || cle === 'save') && d?.saves?.[cib.id]) titre = ctx.term(d.saves[cib.id].en, d.saves[cib.id].fr);
    else if (cle === 'skill' && d?.skills?.[cib.id]) titre = ctx.term(d.skills[cib.id].en, d.skills[cib.id].fr);
    else if ((cle === 'condition' || cle === 'resource') && cib.el.textContent.trim()) titre = esc(cib.el.querySelector('b')?.textContent?.trim() || cib.el.textContent.trim());
    else if (tt) titre = ctx.term(tt.en, tt.fr);
    if (tt) noms = [tt.en, tt.fr];
    if (cle === 'save') noms = ['Saving Throw'];
    if (cle === 'skill') noms = ['Skill'];
    if (cle === 'ability') noms = ['Ability Check'];
  }
  const texte = cle ? expliquer(cle, L) : '';
  const regle = regleDe(ctx, cib.el, noms);
  if (!texte && !regle) { if (explique) rien(); return; }
  const dec = d && cle ? decomposer(d, cle, cib.id) : null;
  const partie = (p) => `<li><span>${p.terme ? ctx.term(p.en, p.fr, { bold: false }) : esc(L === 'en' ? p.en : p.fr)}</span><b>${signe(p.value)}</b></li>`;
  const decHtml = dec ? `<ul class="hr-db-parts" aria-label="${esc(t('hp.db.where'))}">${dec.parts.map(partie).join('')}${dec.parts.length > 1 ? `<li class="hr-db-tot"><span>${th('hp.db.total')}</span><b>${signe(dec.total)}</b></li>` : ''}</ul>` : '';
  const k = cib.k || (DETAIL.has(cle) ? cle : cle === 'hp' ? 'hpMax' : '');
  const detail = c && k && (DETAIL.has(k) || k.startsWith('save.')) ? `<button type="button" class="btn sm hr-db-detail" data-a="g1-explain" data-k="${esc(k)}" data-char="${esc(c.id)}">${icon('sliders')}<span>${th('hp.db.where')}</span></button>` : '';
  const lien = regle ? srdRef(ctx, regle.kind, regle.id, `${icon('book')}<span>${th('hp.db.rule')}</span>`, { link: false }) : '';
  ouvrirBulle(cib.el, `<div class="hr-db-bh"><h2 id="hr-db-bt" tabindex="-1">${titre || esc(t('hp.db.title'))}</h2><button type="button" class="iconbtn hr-db-x" aria-label="${esc(t('hp.db.close'))}">${icon('x')}</button></div>
    ${texte ? `<p class="hr-db-txt">${esc(texte)}</p>` : ''}${decHtml}${detail || lien ? `<p class="hr-db-liens">${detail}${lien}</p>` : ''}`);
}

/** Toucher sans explication en mode « Explique-moi » : le bandeau le dit. */
function rien() {
  const p = bandeau?.querySelector('.hr-db-bt');
  if (!p) return;
  p.textContent = t('hp.db.nothing');
  bandeau.classList.remove('hr-db-flash');
  void bandeau.offsetWidth;
  bandeau.classList.add('hr-db-flash');
  clearTimeout(rien.t);
  rien.t = setTimeout(() => { if (bandeau) { p.textContent = t('hp.db.banner'); bandeau.classList.remove('hr-db-flash'); } }, 2600);
}

function ouvrirBulle(a, html) {
  fermerBulle(false);
  ancre = a;
  const b = document.createElement('div');
  b.className = 'hr-db-bulle';
  b.setAttribute('role', 'dialog');
  b.setAttribute('aria-labelledby', 'hr-db-bt');
  b.innerHTML = html;
  b.querySelector('.hr-db-x')?.addEventListener('click', () => fermerBulle());
  // le détail de la fiche (explainFlow) ou la règle s'ouvrent dans une feuille : la bulle se retire derrière elle
  for (const x of b.querySelectorAll('.hr-db-detail, .srdref')) x.addEventListener('click', () => setTimeout(() => fermerBulle(false), 0));
  document.body.appendChild(b);
  bulle = b;
  a.classList.add('hr-db-vise');
  placer();
  setTimeout(() => b.querySelector('#hr-db-bt')?.focus({ preventScroll: true }), 20);
}
function fermerBulle(rendre = true) {
  if (!bulle) return;
  bulle.remove();
  bulle = null;
  const a = ancre;
  ancre = null;
  a?.classList?.remove('hr-db-vise');
  if (rendre && a?.isConnected && typeof a.focus === 'function' && a.matches(INTERACTIF)) a.focus({ preventScroll: true });
}
/** Bulle sous l'élément touché (au-dessus s'il n'y a pas la place), dans l'écran ; au téléphone, en bas. */
function placer() {
  if (!bulle || !ancre) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  if (vw < 600) { bulle.style.left = ''; bulle.style.top = ''; bulle.classList.add('hr-db-bas'); return; }
  bulle.classList.remove('hr-db-bas');
  const r = ancre.getBoundingClientRect();
  const w = bulle.offsetWidth, h = bulle.offsetHeight;
  const x = Math.max(12, Math.min(vw - w - 12, r.left + r.width / 2 - w / 2));
  const y = r.bottom + 10 + h <= vh - 12 ? r.bottom + 10 : Math.max(12, r.top - 10 - h);
  bulle.style.left = `${Math.round(x)}px`;
  bulle.style.top = `${Math.round(y)}px`;
}

function queue() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; syncDebutant(); });
}

/** Branché une fois : rendu (chaîné à app.onRendered), route, réglages, touchers (capture), Échap, défilement. */
function wire() {
  wired = true;
  const prev = app.onRendered;
  app.onRendered = (main) => { try { prev?.(main); } finally { queue(); } };
  onRoute(() => { finExplique(); fermerBulle(false); queue(); });
  onPrefs(queue);
  // « Explique-moi » : un toucher dans l'écran explique et n'agit pas (capture, avant les actions de l'écran)
  window.addEventListener('click', (ev) => {
    if (!userPrefs().beginner || ev.button) return;
    const n = ev.target instanceof Element ? ev.target : null;
    if (!n || n.closest('.hr-db, .hr-db-bulle, .hr-db-bandeau, dialog')) return;
    if (explique) {
      const view = document.getElementById('view');
      if (!view?.contains(n)) return;
      const cib = cibleDe(n);
      if (cib) { ev.preventDefault(); ev.stopImmediatePropagation(); expliquerCible(cib); return; }
      if (n.closest(INTERACTIF)) { ev.preventDefault(); ev.stopImmediatePropagation(); fermerBulle(false); rien(); }
      return;
    }
    // glossaire au toucher : un terme hors bouton et hors lien
    const tm = n.closest('.term');
    if (tm && !tm.closest(INTERACTIF) && document.getElementById('view')?.contains(tm)) { ev.preventDefault(); expliquerCible({ cle: 'terme', el: tm }); return; }
    if (bulle && !bulle.contains(n)) fermerBulle(false);
  }, true);
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    if (bulle) { ev.preventDefault(); ev.stopPropagation(); fermerBulle(); return; }
    if (explique) { ev.preventDefault(); finExplique(true); }
  }, true);
  window.addEventListener('resize', () => placer());
  window.addEventListener('scroll', () => { if (bulle && window.innerWidth >= 600) placer(); }, { passive: true, capture: true });
}
