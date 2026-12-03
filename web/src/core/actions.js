/* Délégation d'événements (comme Tobin HQ) : un seul écouteur par type d'événement.
   - data-a="nom"     clic → action. Recherche : module ([data-w-type]) → vue courante → actions globales.
   - data-form="nom"  envoi d'un formulaire → forms[nom](form, ctx, valeurs, ev) de la vue (ou du module).
   - data-bind="clé"  saisie → ctx.ui[clé] = valeur (rendu différé) ; binds[clé](valeur, ctx) si défini.
   Une action reçoit (el, ctx, ev). Les erreurs sont affichées en toast et journalisées. */
import { debounce, ls } from './util.js';
import { t } from './i18n.js';
import { toast, topSheet, sheet } from './dom.js';
import { app, views, widgets, signOut } from './app.js';
import { route, href, go } from './router.js';
import { undo, canUndo } from './undo.js';
import { api } from './api.js';
import { syncDetails, overflowTabs, renderSync, groupedViews } from './shell.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { setLang } from './i18n.js';
import { getMe, setUserPrefs } from './prefs.js';
import { play } from './sound.js';

/** Actions globales (coquille). Les vues et modules peuvent en ajouter avec registerGlobalActions. */
const GLOBAL = {
  undo: async () => { if (!canUndo()) return; const l = await undo(); if (l) toast(t('undo.done', { label: l })); app.render(); },
  logout: () => signOut(),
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
  'sync-info': () => {
    const s = sheet({
      title: `${icon('refresh')} ${esc(t('sync.title'))}`, body: syncDetails(),
      foot: `<button type="button" class="btn ghost" data-close>${esc(t('ui.close'))}</button><button type="button" class="btn primary" data-sync-now>${esc(t('sync.retry'))}</button>`,
    });
    s.el.querySelector('[data-sync-now]').onclick = async () => { await api.queue.flush(); s.setBody(syncDetails()); renderSync(); };
  },
  claude: (el, ctx) => {
    if (views.has('claude') && ctx.cid) { go(href({ cid: ctx.cid, view: 'claude' })); return; }
    sheet({
      title: `${icon('spark')} ${esc(t('claude.name'))}`,
      body: `<p>${esc(t('claude.intro'))}</p><ul class="prose"><li>${esc(t('claude.connector'))}</li><li>${esc(t('claude.inapp'))}</li></ul>`,
      foot: `<button type="button" class="btn primary" data-close>${esc(t('ui.ok'))}</button>`,
    });
  },
  'nav-more': (el, ctx) => {
    const more = new Set(overflowTabs(ctx).map((v) => v.id));
    const groups = groupedViews(ctx).map((g) => ({ ...g, views: g.views.filter((v) => more.has(v.id)) })).filter((g) => g.views.length);
    const cur = ctx.view?.id;
    const s = sheet({
      title: esc(t('nav.more')),
      body: `<nav class="nav-more" aria-label="${esc(t('nav.more'))}">${groups.map((g) => `<section><h3 class="nav-more-h">${esc(t('nav.group.' + g.id))}</h3><div class="nav-more-g">${g.views.map((v) => `<a class="nav-more-i" href="${esc(href({ cid: ctx.cid, view: v.id }))}"${v.id === cur ? ' aria-current="page"' : ''}>${icon(v.icon || 'grid')}<span>${esc(t(v.navTitle || v.title))}</span></a>`).join('')}</div></section>`).join('')}<a class="btn block ghost" style="justify-content:flex-start;margin-top:8px" href="#/campaigns">${icon('castle')}<span>${esc(t('nav.switchCampaign'))}</span></a></nav>`,
    });
    s.el.addEventListener('click', (e) => { if (e.target.closest('a')) s.close(null); });
  },
  'rail-group': (el, ctx) => {
    const g = el.dataset.g;
    const closed = new Set(Array.isArray(ctx.prefs?.railClosed) ? ctx.prefs.railClosed : []);
    if (closed.has(g)) closed.delete(g); else closed.add(g);
    setUserPrefs({ railClosed: [...closed] });
  },
};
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
    // barre de commande accessible partout (Ctrl+K) : fournie par « Mon espace » (action globale cmd-open)
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'k' && route().name === 'campaign' && GLOBAL['cmd-open']) { ev.preventDefault(); if (!topSheet()) run(GLOBAL['cmd-open'], null, app.ctx()); return; }
    if (inField || topSheet()) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z' && route().name === 'campaign') { ev.preventDefault(); run(GLOBAL.undo, null, app.ctx()); }
  });
  document.addEventListener('toggle', (ev) => { if (ev.target.tagName === 'DETAILS') ev.target.dataset.touched = '1'; }, true);
}
