/* Mode « une main » (3.0, UX15, chantier palette-annuler). Chargé à la demande (import() depuis core/actions.js) et
   seulement quand la préférence du compte oneHand est active : rien dans le socle.
   - Bouton d'action flottant (#pouce) en bas, sous le pouce, du côté choisi (oneHandSide), au-dessus de la barre des
     espaces : son action change selon l'écran (core/pouce-logic.js) : Lancer les dés, Soigner ou dégâts (fiche),
     Noter (session, wiki), Tour suivant (combat, MJ) ; palette seule pour un invité.
   - Appui long (500 ms), clic droit, Maj+F10 ou le petit bouton « ⋯ » (équivalent du geste) : les autres actions.
   - Jamais devant un champ ni le clavier (caché pendant la saisie, clavier du téléphone ouvert, éditeur du wiki ouvert,
     champ passé sous le bouton en défilant), jamais sur l'écran de table, ni hors d'une campagne, ni au PC (CSS).
   - Classe une-main sur <html> : en-tête compact au téléphone, place gardée en bas des écrans (styles/c-pouce.css). */
import { app } from './app.js';
import { route, onRoute } from './router.js';
import { sheet, topSheet } from './dom.js';
import { t, getLang } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { userPrefs, onPrefs } from './prefs.js';
import { hpPads } from './hppad.js';
import { canUndo, lastUndoLabel } from './undo.js';
import { undoLast, openPalette } from './actions.js';
import { pouceFor, sideOf, hiddenFor, ACTIONS } from './pouce-logic.js';
import { shownChar, writable } from '../views/_espace.js';

const LONG_MS = 500;
let el = null;
let cur = null; // { screen, main, more }
let wired = false;
let longT = 0;
let longFired = false;
let queued = false;

const root = () => document.documentElement;
const safe = (fn) => { try { return fn(); } catch (e) { return null; } };

/** Écran affiché et ce que le joueur peut y faire (pour pouceFor). */
function envOf(ctx) {
  const canAct = !!ctx && writable(ctx);
  const c = canAct ? safe(() => shownChar(ctx)) : null;
  const combat = ctx?.cid ? ctx.store?.get(ctx.path('/combat'))?.current || null : null;
  return { canAct, hasChar: !!c?.sheet, combat: combat ? { canDrive: !!combat.canDrive } : null, canUndo: canUndo() };
}

function label(id) {
  if (id === 'undo') return t('pouce.a.undo', { label: lastUndoLabel() || '' });
  return t('pouce.a.' + id);
}

/** Met le bouton à jour (écran, côté, action), le crée ou le retire. Appelée après chaque rendu et à chaque réglage. */
export function syncPouce() {
  if (!wired) wire();
  const p = userPrefs();
  root().classList.toggle('une-main', !!p.oneHand);
  const r = route();
  const ctx = p.oneHand && r.name === 'campaign' ? app.ctx() : null;
  const bare = !!document.querySelector('.app.bare');
  const screen = ctx?.cid && !bare ? ctx.view?.id || r.view || '' : '';
  const conf = screen ? pouceFor(screen, envOf(ctx)) : null;
  if (!conf) { cur = null; el?.remove(); el = null; return; }
  cur = { screen, ...conf };
  if (!el) el = build();
  const side = sideOf(p);
  el.classList.toggle('umain-g', side === 'left');
  el.classList.toggle('umain-d', side !== 'left');
  const main = el.querySelector('.umain-fab');
  const l = label(conf.main);
  const aria = `${l} (${t('pouce.more')} : ${t('pal.k.shift')}+F10)`;
  if (main.dataset.act !== conf.main || main.getAttribute('aria-label') !== aria) {
    main.dataset.act = conf.main;
    main.innerHTML = icon(ACTIONS[conf.main].icon);
    main.setAttribute('aria-label', aria);
    main.title = l;
  }
  const more = el.querySelector('.umain-plus');
  more.hidden = !conf.more.length;
  visible();
}

/** Un champ de saisie ou un formulaire (son bouton d'envoi compris) passe-t-il sous le bouton (page défilée) ? Quelques
    points du bouton, éléments dessous. */
function overField() {
  const r = el.getBoundingClientRect();
  if (!r.width || typeof document.elementsFromPoint !== 'function') return false;
  const pts = [[r.left + 6, r.top + 6], [r.right - 6, r.top + 6], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 6, r.bottom - 6], [r.right - 6, r.bottom - 6]];
  for (const [x, y] of pts) {
    for (const n of document.elementsFromPoint(x, y)) if (!el.contains(n) && (n.tagName === 'FORM' || hiddenFor({ focus: n }))) return true;
  }
  return false;
}

/** Caché pendant la saisie, clavier du téléphone ouvert, éditeur du wiki ouvert ou champ sous le bouton : jamais devant
    un champ ni le clavier. */
function visible() {
  if (!el) return;
  const vv = window.visualViewport;
  const off = hiddenFor({ focus: document.activeElement, vv: vv ? vv.height : null, full: window.innerHeight })
    || !!document.querySelector('#view .wk-edit-actions') || overField();
  el.classList.toggle('umain-off', off);
  if (off) el.setAttribute('inert', ''); else el.removeAttribute('inert');
}

function build() {
  const d = document.createElement('div');
  d.id = 'pouce';
  d.className = 'umain';
  d.setAttribute('role', 'group');
  d.setAttribute('aria-label', t('pouce.group'));
  d.innerHTML = `<button type="button" class="umain-plus" aria-haspopup="dialog" aria-label="${esc(t('pouce.more'))}" title="${esc(t('pouce.more'))}">${icon('more')}</button>
    <button type="button" class="umain-fab"></button>`;
  const main = d.querySelector('.umain-fab');
  const stop = () => { clearTimeout(longT); longT = 0; };
  main.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    longFired = false;
    stop();
    longT = setTimeout(() => { longT = 0; longFired = true; openMore(); }, LONG_MS);
  });
  for (const k of ['pointerup', 'pointerleave', 'pointercancel']) main.addEventListener(k, stop);
  main.addEventListener('contextmenu', (ev) => { ev.preventDefault(); stop(); if (!longFired) openMore(); longFired = true; });
  main.addEventListener('keydown', (ev) => {
    if ((ev.key === 'F10' && ev.shiftKey) || ev.key === 'ContextMenu') { ev.preventDefault(); openMore(); }
  });
  main.addEventListener('click', (ev) => {
    ev.preventDefault();
    if (longFired) { longFired = false; return; }
    if (cur) run(cur.main);
  });
  d.querySelector('.umain-plus').addEventListener('click', (ev) => { ev.preventDefault(); openMore(); });
  document.body.appendChild(d);
  return d;
}

/** Les autres actions de l'écran, dans une feuille (boutons ordinaires : clavier et lecteur d'écran). */
function openMore() {
  if (!cur || topSheet()) return;
  const conf = pouceFor(cur.screen, envOf(app.ctx()));
  if (!conf) return;
  const ids = [conf.main, ...conf.more];
  const s = sheet({
    title: `${icon('more')} ${esc(t('pouce.more'))}`, label: t('pouce.more'), cls: 'umain-sheet',
    body: `<p class="hint">${esc(t('pouce.moreHint'))}</p><div class="umain-list" role="group" aria-label="${esc(t('pouce.group'))}">${ids.map((id) => `<button type="button" class="btn umain-act${id === conf.main ? ' primary' : ''}" data-pouce-act="${esc(id)}">${icon(ACTIONS[id].icon)}<span>${esc(label(id))}</span></button>`).join('')}</div>`,
  });
  s.el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pouce-act]');
    if (!b) return;
    const id = b.dataset.pouceAct;
    s.close();
    run(id);
  });
  setTimeout(() => s.el.querySelector('.umain-act')?.focus({ preventScroll: true }), 30);
}

/** Exécute une action du bouton. */
async function run(id) {
  const ctx = app.ctx();
  if (!ctx?.cid) return;
  try {
    switch (id) {
      case 'hp': {
        const c = shownChar(ctx);
        if (!c?.sheet) return openPalette(ctx, {});
        return hpPads.mine ? await hpPads.mine(ctx, c, 'damage') : undefined;
      }
      case 'next': {
        const fn = ctx.view?.actions?.['cb-next'];
        if (fn) return await fn({ dataset: {}, disabled: false }, ctx);
        return;
      }
      case 'note': {
        // fil de la session en cours affiché (session, accueil du soir) : on y écrit ; sinon la commande « note : »
        const feed = document.querySelector('#view #so-feed-in, #view #sv-feed-in, #view input[id^="wsi-"]');
        if (feed) { feed.scrollIntoView({ block: 'center' }); feed.focus(); return; }
        return openPalette(ctx, { q: getLang() === 'en' ? 'note: ' : 'note : ' });
      }
      case 'roll': return openPalette(ctx, { q: '1d20' });
      case 'undo': return await undoLast();
      default: return openPalette(ctx, {});
    }
  } catch (e) {
    console.error(e);
  }
}

function queue() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; syncPouce(); });
}

/** Branché une fois : après chaque rendu (chaîné à app.onRendered), route, réglages, saisie, clavier du téléphone. */
function wire() {
  wired = true;
  const prev = app.onRendered;
  app.onRendered = (main) => { try { prev?.(main); } finally { queue(); } };
  onRoute(queue);
  onPrefs(queue);
  // le doigt qui touche le bouton le focalise juste avant le clic : ce focus ne doit jamais le cacher (un champ voisin
  // sous son bord le rendait inerte, et le clic tombait sur la page ; 4.0, fiche en rangées)
  document.addEventListener('focusin', (e) => { if (!(el && e.target instanceof Node && el.contains(e.target))) visible(); });
  document.addEventListener('focusout', () => setTimeout(visible, 0));
  window.visualViewport?.addEventListener('resize', () => visible());
  let scrolling = false;
  window.addEventListener('scroll', () => {
    if (scrolling) return;
    scrolling = true;
    requestAnimationFrame(() => { scrolling = false; visible(); });
  }, { passive: true });
}
