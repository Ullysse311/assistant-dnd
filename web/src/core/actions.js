/* Délégation d'événements (comme Tobin HQ) : un seul écouteur par type d'événement.
   - data-a="nom"     clic → action. Recherche : module ([data-w-type]) → vue courante → actions globales.
   - data-form="nom"  envoi d'un formulaire → forms[nom](form, ctx, valeurs, ev) de la vue (ou du module).
   - data-bind="clé"  saisie → ctx.ui[clé] = valeur (rendu différé) ; binds[clé](valeur, ctx) si défini.
   Une action reçoit (el, ctx, ev). Les erreurs sont affichées en toast et journalisées. */
import { debounce, ls } from './util.js';
import { t, chargerAuGeste } from './i18n.js';
import { toast, topSheet, sheet } from './dom.js';
import { app, views, widgets, signOut } from './app.js';
import { route, href, go, onRoute } from './router.js';
import { undo, canUndo, lastUndoLabel, undoItem, onPush, redo, canRedo, lastRedoLabel, setUndoScope, clearUndo } from './undo.js';
import { api } from './api.js';
import { syncDetails, renderSync, siteMapHtml, pinsMenuHtml, pinsSheetBody, pinnedViews, navDisposition, hooks as shellHooks } from './shell.js';
import { moveInList, LIMITS } from '../../../shared/listes.js';
import { esc } from './util.js';
import { icon, lucide } from './icons.js';
import { setLang } from './i18n.js';
import { getMe, setUserPrefs, userPrefs, onPrefs } from './prefs.js';
import { play } from './sound.js';
import { ambient, setAmbient } from './theme.js';
import { hudActions } from './hud.js';
import { lastToast } from './dom.js';
import { store } from './store.js';
import { viewOn } from './modules.js';
import { noticeActions } from './notices.js';
import { ecranNettoye } from '../../../shared/ecran-claude.js'; // 3.1 (IA6) : Claude qui voit l'écran
import { langSeg } from '../views/_shared.js'; // 4.2 (contenu-bilingue) : langue en un geste depuis le menu

/** Menu « … » de l'en-tête : compte, annuler, ambiance de nuit, plan de la campagne (tous les espaces), nouveautés, Claude,
    barre de commande (4.0 premium : venue de l'en-tête, même action cmd-open et même nom). */
function menuSheet(ctx) {
  const me = getMe();
  const night = ambient();
  const row = (inner) => `<div class="menu-row">${inner}</div>`;
  const body = `<div class="menu-sheet">
    ${me ? `<p class="menu-user">${lucide('user-round')}<b>${esc(me.displayName || me.username)}</b>${ctx.campaign ? `<span class="muted"> · ${esc(ctx.campaign.name)}</span>` : ''}</p>` : ''}
    <section class="menu-sec" aria-labelledby="menu-d"><h3 class="nav-more-h" id="menu-d">${esc(t('fd.menu.display'))}</h3>
      ${row(langSeg())}
      ${row(`<button type="button" class="btn block menu-i${night ? ' on' : ''}" data-a="ambient-toggle" aria-pressed="${night}">${lucide('moon')}<span>${esc(t('fd.top.night'))}<small>${esc(t('fd.menu.nightHint'))}</small></span></button>`)}
      ${row(`<button type="button" class="btn block menu-i" data-a="undo"${canUndo() ? '' : ' disabled'}>${lucide('undo-2')}<span>${esc(canUndo() ? t('undo.label', { label: lastUndoLabel() }) : t('fd.menu.undoNone'))}</span></button>`)}
      ${canRedo() ? row(`<button type="button" class="btn block menu-i" data-a="redo">${lucide('redo-2')}<span>${esc(t('undo.redoLabel', { label: lastRedoLabel() }))}</span></button>`) : ''}
      ${ctx.cid && ctx.role !== 'guest' ? row(`<a class="btn block ghost menu-i" href="${esc(href({ cid: ctx.cid, view: 'corbeille' }))}">${lucide('trash-2')}<span>${esc(t('trash.menu'))}</span></a>`) : ''}</section>
    ${ctx.cid && ctx.role !== 'guest' ? `<section class="menu-sec" aria-labelledby="menu-p"><h3 class="nav-more-h" id="menu-p">${lucide('pin')}<span>${esc(t('pin.title'))}</span></h3>${pinsMenuHtml(ctx)}</section>` : ''}
    ${ctx.cid && shellHooks.recentsMenu ? shellHooks.recentsMenu(ctx) : ''}
    ${ctx.cid ? `<section class="menu-sec" aria-labelledby="menu-g"><h3 class="nav-more-h" id="menu-g">${esc(t('fd.menu.go'))}</h3>${views.has('recherche') ? row(`<button type="button" class="btn block ghost menu-i" data-a="palette-open">${lucide('search')}<span>${esc(t('pf.menu.search'))}</span></button>`) : ''}<nav class="nav-more" aria-label="${esc(t('fd.menu.go'))}">${siteMapHtml(ctx)}</nav></section>` : ''}
    <section class="menu-sec">
      ${ctx.cid ? row(`<button type="button" class="btn block ghost menu-i" data-a="claude">${lucide('sparkles')}<span>${esc(t('claude.open'))}</span></button>`) : ''}
      ${ctx.cid && ctx.role !== 'guest' && !ctx.campaign?.archivedAt ? row(`<button type="button" class="btn block ghost menu-i" data-a="cmd-open">${lucide('terminal')}<span>${esc(t('nav.command'))} <kbd>Ctrl+K</kbd></span></button>`) : ''}
      ${ctx.cid && views.has('aide') ? row(`<a class="btn block ghost menu-i" href="${esc(href({ cid: ctx.cid, view: 'aide' }))}">${lucide('circle-help')}<span>${esc(t('aide.menu'))}</span></a>`) : ''}
      ${row(`<button type="button" class="btn block ghost menu-i" data-a="tour-open">${lucide('compass')}<span>${esc(t('fd.menu.tour'))}</span></button>`)}
      ${me ? row(`<button type="button" class="btn block ghost menu-i" data-a="souci-open">${lucide('message-square-warning')}<span>${esc(t('retours.menu'))}</span></button>`) : ''}
      ${ctx.cid ? row(`<a class="btn block ghost menu-i" href="#/campaigns">${lucide('castle')}<span>${esc(t('nav.switchCampaign'))}</span></a>`) : ''}
      ${me ? row(`<button type="button" class="btn block ghost menu-i" data-a="logout">${lucide('log-out')}<span>${esc(t('auth.logout'))}</span></button>`) : ''}</section></div>`;
  const s = sheet({ title: `${lucide('ellipsis')} ${esc(t('fd.menu.title'))}`, body, cls: 'menu-sheet-d' });
  // un choix ferme le menu (lien, ou action qui ouvre autre chose) ; l'ambiance de nuit le laisse ouvert
  s.el.addEventListener('click', (e) => {
    const el = e.target.closest('a[href], [data-a]');
    if (!el || el.disabled || el.dataset.a === 'ambient-toggle') return;
    s.close(null);
  }, true);
  return s;
}

/**
 * « Annuler » dans le message d'une action annulable (6 s) : le message que l'action vient d'afficher reçoit le bouton,
 * qui défait CETTE action (même si d'autres ont suivi). Une action silencieuse (déplacer un module…) n'ouvre pas de
 * message : le bouton d'annulation de l'en-tête, le menu et Ctrl+Z restent là.
 */
function undoToast(item) {
  setTimeout(() => {
    const last = lastToast();
    const fresh = last && last.el.isConnected && Date.now() - last.at < 900;
    if (!fresh || last.hasAction) return; // pas de message, ou il propose déjà une action (souvent « Annuler »)
    last.addAction({ label: t('undo.short'), run: async () => { const l = await undoItem(item); if (l) undoneToast(l); app.render(); } }, 6000);
  }, 60);
}

/**
 * 3.0 (UX6) : message unique « Annulé : … · Rétablir » (le bouton refait l'action quand elle sait se refaire) et
 * « Rétabli : … · Annuler ».
 */
function undoneToast(label) {
  toast(t('undo.done', { label }), canRedo() && lastRedoLabel() === label ? { action: { label: t('undo.redo'), run: () => redoLast() } } : {});
}
/** Annule la dernière action (bouton de l'en-tête, menu, Ctrl+Z, palette, bouton « une main ») et le dit. */
export async function undoLast() {
  if (!canUndo()) { toast(t('undo.none')); return null; }
  const l = await undo();
  if (l) undoneToast(l);
  app.render();
  return l;
}
/** Rétablit la dernière action annulée (Ctrl+Maj+Z, Ctrl+Y, message « Annulé », menu, palette) et le dit. */
export async function redoLast() {
  if (!canRedo()) { toast(t('undo.redoNone')); return null; }
  const l = await redo();
  if (l) toast(t('undo.redone', { label: l }), canUndo() && lastUndoLabel() === l ? { action: { label: t('undo.short'), run: () => undoLast() } } : {});
  app.render();
  return l;
}
/** 3.0 (UX1) : palette de commandes, chargée au premier usage (core/palette.js : rien dans le socle). */
export function openPalette(ctx, o = {}) {
  return import('./palette.js').then((m) => m.openPalette(ctx || app.ctx(), o)).catch(report);
}

/** Actions globales (coquille). Les vues et modules peuvent en ajouter avec registerGlobalActions. */
const GLOBAL = {
  undo: () => { if (canUndo()) return undoLast(); },
  redo: () => redoLast(),
  // palette de commandes (Ctrl+K, loupe de l'en-tête, bouton de la barre de commande) ; data-q : texte de départ
  'palette-open': (el, ctx) => openPalette(ctx, { q: el?.dataset?.q || '' }),
  logout: () => { clearUndo(); return signOut(); },
  /** Langue de l'interface (radio value=fr|en) ; enregistrée sur le compte si on est connecté. */
  'set-lang': (el) => {
    setLang(el.value);
    const me = getMe();
    if (me) { me.lang = el.value; api.patch('/api/me', { lang: el.value }, { label: 'prefs', collapse: true }).catch(() => {}); }
    else ls.set('gdg.langPicked', true);
  },
  /** Thème choisi (radio value=auto|<id>). */
  'set-theme': (el) => { setUserPrefs({ theme: el.value }); },
  /** Préférence simple : data-k = clé, valeur = case cochée ou valeur du radio. */
  'set-pref': (el) => {
    const v = el.type === 'checkbox' ? el.checked : el.value;
    setUserPrefs({ [el.dataset.k]: v });
    if (el.dataset.k === 'sounds' && v) play('ok');
  },
  'pw-toggle': (el) => {
    const input = document.getElementById(el.getAttribute('aria-controls'));
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    el.setAttribute('aria-pressed', String(show));
    el.setAttribute('aria-label', t(show ? 'ui.hidePassword' : 'ui.showPassword'));
    el.innerHTML = icon(show ? 'eyeoff' : 'eye');
  },
  // 3.2 (UX10) : file d'envoi visible (saisies en attente, conflits avec les deux versions), chargée à la demande ;
  // hors ligne et morceau absent : le détail simple d'avant
  'sync-info': () => import('./file-envoi.js').then((m) => m.ouvrirFile()).catch(() => {
    const s = sheet({
      title: `${icon('refresh')} ${esc(t('sync.title'))}`, body: syncDetails(),
      foot: `<button type="button" class="btn ghost" data-close>${esc(t('ui.close'))}</button><button type="button" class="btn primary" data-sync-now>${esc(t('sync.retry'))}</button>`,
    });
    s.el.querySelector('[data-sync-now]').onclick = async () => { await api.queue.flush(); s.setBody(syncDetails()); renderSync(); };
  }),
  claude: (el, ctx) => {
    if (views.has('claude') && viewOn('claude') && ctx.cid) {
      // 3.1 (lot 7, IA6) : l'écran ouvert accompagne l'assistant, mais seulement LEQUEL (vue et identifiant) : le serveur
      // en relit lui-même le contenu avec les droits du membre (jamais le DOM)
      const s = ecranNettoye({ view: ctx.view?.id, id: ctx.route?.id || (ctx.view?.id === 'fiche' ? ctx.character?.id : undefined) });
      go(href({ cid: ctx.cid, view: 'claude', params: s ? { ecran: s.view, ref: s.id } : undefined }));
      return;
    }
    sheet({
      title: `${icon('spark')} ${esc(t('claude.name'))}`,
      body: `<p>${esc(t('claude.intro'))}</p><ul class="prose"><li>${esc(t('claude.connector'))}</li><li>${esc(t('claude.inapp'))}</li></ul>`,
      foot: `<button type="button" class="btn primary" data-close>${esc(t('ui.ok'))}</button>`,
    });
  },
  'menu-open': (el, ctx) => menuSheet(ctx),
  // 4.3 (rail) : « Signaler un souci », chargé au geste (views/_retours.js : rien dans le socle que l'entrée du menu)
  'souci-open': (el, ctx) => chargerRetours().then((m) => m.ouvrirSignalement(ctx || app.ctx())).catch(report),
  ...noticeActions, // message à tous : fermer chez soi (2.7, A7)
  /** 1.x : « Plus » ouvrait la liste des écrans ; c'est maintenant le menu de l'en-tête. */
  'nav-more': (el, ctx) => menuSheet(ctx),
  // 4.0 premium : la barre latérale se replie en rail de 72 px (et se rouvre) ; le choix vaut pour tous les écrans larges
  'rail-toggle': () => { setUserPrefs({ navReplie: navDisposition(userPrefs()) === 'ouverte' }); },
  'ambient-toggle': (el) => {
    const on = !ambient();
    setAmbient(on);
    toast(t(on ? 'fd.ambient.on' : 'fd.ambient.off'));
    if (el && el.hasAttribute('aria-pressed')) { el.setAttribute('aria-pressed', String(on)); el.classList.toggle('on', on); }
    app.render();
  },
  // 'tour-open' (visite des nouveautés) : posée par le noyau avec core/tour.js (4.0, poids-3)
  // écrans épinglés (2.2) : préférence de campagne navPins
  'pins-edit': (el, ctx) => {
    const s = sheet({ title: `${icon('pin')} ${esc(t('pin.title'))}`, body: pinsSheetBody(ctx), cls: 'pin-sheet' });
    const off = store.onChange(() => { if (s.el.isConnected) s.setBody(pinsSheetBody(app.ctx())); else off?.(); });
  },
  'pin-toggle': (el, ctx) => {
    const ids = pinnedViews(ctx).map((v) => v.id);
    const next = el.checked ? [...ids.filter((x) => x !== el.value), el.value].slice(0, LIMITS.pins) : ids.filter((x) => x !== el.value);
    ctx.setCampaignPrefs({ navPins: next });
    toast(t(el.checked ? 'pin.added' : 'pin.removed'));
    app.render();
  },
  'pin-move': (el, ctx) => {
    const ids = pinnedViews(ctx).map((v) => v.id);
    const to = ids.indexOf(el.dataset.id) + Number(el.dataset.d);
    if (to < 0 || to >= ids.length) return;
    ctx.setCampaignPrefs({ navPins: moveInList(ids, el.dataset.id, to) });
    app.render();
    setTimeout(() => { const b = document.querySelector(`.pin-sheet [data-a="pin-move"][data-id="${el.dataset.id}"][data-d="${el.dataset.d}"]`); (b && !b.disabled ? b : document.querySelector(`.pin-sheet [data-a="pin-move"][data-id="${el.dataset.id}"]:not([disabled])`))?.focus(); }, 40);
  },
  ...hudActions,
};
/** 4.3 (rail) : module des retours de la table (feuille « Signaler un souci », panneau des Réglages), chargé au geste
 *  depuis le socle seulement : ses textes arrivent avec lui (zone au geste) au lieu de peser sur l'écran des Réglages. */
export const chargerRetours = () => chargerAuGeste('views/_retours.js', () => import('../views/_retours.js'));

export function registerGlobalActions(obj) { Object.assign(GLOBAL, obj); }


function findHandler(el, kind) {
  const name = el.dataset[kind === 'a' ? 'a' : 'form'];
  const ctx = app.ctx();
  const wEl = el.closest('[data-w-type]');
  if (wEl) {
    const w = widgets.get(wEl.dataset.wType);
    const fn = kind === 'a' ? w?.actions?.[name] : w?.forms?.[name];
    if (fn) return { fn, ctx: { ...ctx, wid: wEl.dataset.w, widget: w, size: wEl.dataset.size } };
  }
  const v = ctx.view;
  const fn = kind === 'a' ? (v?.actions?.[name] || GLOBAL[name]) : v?.forms?.[name];
  return fn ? { fn, ctx } : null;
}

function run(fn, ...args) {
  try {
    const r = fn(...args);
    if (r && typeof r.catch === 'function') r.catch(report);
  } catch (e) { report(e); }
}
function report(e) {
  console.error(e);
  toast(e?.message ? t('app.actionError', { msg: e.message }) : t('app.renderError'), { type: 'error' });
}

// ------------------------------------------------------------ brouillons (data-draft="clé")
// Un champ marqué data-draft garde sa saisie sur l'appareil (par personne et par campagne) : un rechargement, un
// onglet relancé par le téléphone ou une coupure ne la perdent plus. Effacé quand le formulaire est envoyé.
const draftKey = (el) => { const me = app.ctx()?.me?.id; const cid = app.ctx()?.cid || '-'; return me && el.dataset.draft ? `gdg.draft:${me}:${cid}:${el.dataset.draft}` : null; };
function saveDraft(el) {
  const k = draftKey(el); if (!k) return;
  try { if (el.value) localStorage.setItem(k, el.value.slice(0, 20000)); else localStorage.removeItem(k); } catch (e) { /* stockage plein ou interdit */ }
}
/** Remet les brouillons dans les champs vides (après un rendu ou à l'ouverture d'une feuille). */
export function restoreDrafts(root = document) {
  for (const el of root.querySelectorAll('[data-draft]')) {
    if (el.value) continue;
    const k = draftKey(el); if (!k) continue;
    let v = null; try { v = localStorage.getItem(k); } catch (e) { v = null; }
    if (!v) continue;
    el.value = v;
    const bind = el.dataset.bind;
    if (bind) app.ctx().ui[bind] = v;
  }
}
function clearDrafts(form) {
  for (const el of form.querySelectorAll('[data-draft]')) { const k = draftKey(el); if (k) { try { localStorage.removeItem(k); } catch (e) { /* */ } } }
}

/** Branche les écouteurs (une seule fois). */
export function installActions() {
  app.onRendered = (root) => restoreDrafts(root || document);
  // focus visible au clavier, sans cadre après un toucher ou un clic (titre focalisé par programme : CSS [data-input])
  const root = document.documentElement;
  root.dataset.input = 'pointer';
  // QA joueur J-35 : la touche « Entrée » du clavier virtuel d'un téléphone (connexion, barre de commande, pavé de PV) n'est
  // pas une navigation au clavier : après un toucher, Entrée dans un champ de saisie garde le mode « doigt »
  let lastPointer = 'mouse';
  const typing = (el) => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color'].includes(el.type)));
  document.addEventListener('pointerdown', (ev) => { lastPointer = ev.pointerType || 'mouse'; if (root.dataset.input !== 'pointer') root.dataset.input = 'pointer'; }, true);
  document.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || root.dataset.input === 'key' || !/^(Tab|Arrow|Enter$|Escape$| $|Home$|End$|PageUp$|PageDown$)/.test(ev.key)) return;
    if ((ev.key === 'Enter' || ev.key === ' ') && lastPointer !== 'mouse' && typing(ev.target)) return;
    root.dataset.input = 'key';
  }, true);
  onPush(undoToast);
  // 3.0 (UX1) : geste « tirer depuis le haut » (gestes-panneaux, au téléphone) : ouvre la palette dans une campagne
  // preventDefault : le geste est pris, l'écran n'est pas actualisé en plus (core/gestes.js)
  document.addEventListener('gdg:geste', (ev) => { if (ev.detail?.type === 'tirer-haut' && route().name === 'campaign' && !topSheet()) { ev.preventDefault(); openPalette(app.ctx()); } });
  // 3.0 (UX15) : mode « une main » : core/pouce.js (bouton flottant) chargé seulement quand le réglage du compte est actif
  const pouce = () => { if (userPrefs().oneHand) import('./pouce.js').then((m) => m.syncPouce()).catch(report); };
  onPrefs(pouce); pouce();
  // 3.0 (UX6) : la pile d'annulation est celle de la campagne affichée (vidée quand on passe à une autre)
  setUndoScope(route().name === 'campaign' ? route().cid : null);
  onRoute((r) => setUndoScope(r.name === 'campaign' ? r.cid : null));
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-a]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (el.tagName === 'INPUT' && ['checkbox', 'radio', 'file', 'range'].includes(el.type)) return; // traités par « change »
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
    const h = findHandler(el, 'a');
    if (!h) return;
    if (el.tagName === 'A' && !el.dataset.prevent) { /* lien : on laisse naviguer, l'action s'exécute aussi */ } else ev.preventDefault();
    run(h.fn, el, h.ctx, ev);
  });
  document.addEventListener('submit', (ev) => {
    const f = ev.target.closest('form[data-form]');
    if (!f) return;
    ev.preventDefault();
    const h = findHandler(f, 'form');
    if (!h) return;
    const values = Object.fromEntries(new FormData(f).entries());
    // brouillons effacés une fois l'envoi réussi (une écriture mise en file hors ligne compte comme envoyée)
    try {
      const r = h.fn(f, h.ctx, values, ev);
      Promise.resolve(r).then(() => clearDrafts(f), report);
    } catch (e) { report(e); }
  });
  const rerender = debounce(() => app.render(), 140);
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.dataset?.draft) saveDraft(el);
    // une erreur de formulaire s'efface dès qu'on corrige la saisie
    const f = el.closest?.('form[data-form]');
    const errEl = f?.querySelector('.form-err');
    if (errEl && errEl.textContent) { errEl.textContent = ''; const c = app.ctx(); if (c.ui.error) c.ui.error = ''; }
    const key = el.dataset?.bind;
    if (!key) return;
    const ctx = app.ctx();
    const val = el.type === 'checkbox' ? el.checked : el.value;
    ctx.ui[key] = val;
    const b = ctx.view?.binds?.[key];
    if (b) run(b, val, ctx, el);
    rerender();
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    const name = el.dataset?.a;
    if (!name || !(el.tagName === 'INPUT' && ['checkbox', 'radio', 'file', 'range'].includes(el.type)) && el.tagName !== 'SELECT') return;
    const h = findHandler(el, 'a');
    if (h) run(h.fn, el, h.ctx, ev);
  });
  document.addEventListener('keydown', (ev) => {
    const a = document.activeElement;
    const inField = a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable);
    // raccourcis propres à un élément (ex. poignée de déplacement d'un module)
    const k = ev.target.closest?.('[data-keys]');
    if (k) {
      const ctx = app.ctx();
      const wEl = k.closest('[data-w-type]');
      const w = wEl && widgets.get(wEl.dataset.wType);
      const fn = w?.keys?.[k.dataset.keys] || ctx.view?.keys?.[k.dataset.keys];
      if (fn && fn(ev, k, wEl ? { ...ctx, wid: wEl.dataset.w, widget: w } : ctx)) { ev.preventDefault(); return; }
    }
    // 3.0 (UX1) : palette de commandes partout dans une campagne (Ctrl+K, ⌘K sur Mac) ; une palette déjà ouverte se referme
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'k' && route().name === 'campaign') {
      ev.preventDefault();
      const top = topSheet();
      if (top?.el?.querySelector?.('#pal-q')) top.close(null);
      else if (!top) run(GLOBAL['palette-open'], null, app.ctx());
      return;
    }
    if (inField || topSheet()) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && route().name === 'campaign') {
      const k = ev.key.toLowerCase();
      // Ctrl+Z annule ; Ctrl+Maj+Z (ou Ctrl+Y) rétablit
      if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); run(GLOBAL.undo, null, app.ctx()); }
      else if ((k === 'z' && ev.shiftKey) || (k === 'y' && !ev.shiftKey)) { ev.preventDefault(); run(GLOBAL.redo, null, app.ctx()); }
    }
  });
  document.addEventListener('toggle', (ev) => { if (ev.target.tagName === 'DETAILS') ev.target.dataset.touched = '1'; }, true);
}
