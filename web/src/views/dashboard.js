/* Vue « Tableau de bord » : grille de modules par page, mode édition (catalogue, retrait, tailles,
   déplacement au glisser-déposer, aux boutons ou au clavier), modèles de départ, plusieurs pages.
   À la première arrivée, le MJ est conduit sur l'écran du MJ (modèle « MJ » posé pour plus tard) ; l'invité, qui
   n'écrit rien, voit « Précédemment… » : dernier résumé, combat en cours, derniers documents (lecture seule). */
import { app, widgets, views } from '../core/app.js';
import { lastEndedSession, sessionRecapHtml, rememberTitles } from './_shared.js';
import {
  TEMPLATES, normalize, activePage, applyTemplate, addWidget, removeWidget, resizeWidget, moveWidget,
  addPage, renamePage, removePage, setActive, widgetFrame, installDrag, templatePreview,
} from '../core/dashboard.js';
import { has } from '../core/i18n.js';
import { undo } from '../core/undo.js';
import { closeAllSheets } from '../core/dom.js';
import { flushPrefs } from '../core/prefs.js';
import { useMoment, momentHtml, soireeModeHtml, holdWake } from './_soiree-mode.js';
import { postFeed } from './session.js';
import { firstStepsMini } from './_aide.js';

let dragReady = false;
const current = (ctx) => normalize(ctx.cprefs?.dashboard);

/** Enregistre une nouvelle disposition et rend l'ancienne restaurable. */
function save(ctx, next, label) {
  const prev = ctx.cprefs?.dashboard || null;
  ctx.setCampaignPrefs({ dashboard: next });
  ctx.pushUndo(label, () => ctx.setCampaignPrefs({ dashboard: prev }));
}

function greeting(ctx) {
  const key = `theme.${ctx.theme}.greeting`;
  return has(key) ? ctx.t(key) : '';
}

function templatesHtml(ctx) {
  const list = TEMPLATES.filter((x) => !x.roles || x.roles.includes(ctx.role));
  return `<div class="tpls">${list.map((x) => `<button type="button" class="card tpl" data-a="tpl-apply" data-id="${x.id}" data-key="tpl-${x.id}">
      <b>${ctx.icon(x.icon)}${ctx.th('dash.tpl.' + x.id)}</b><span>${ctx.th('dash.tpl.' + x.id + '.desc')}</span>${templatePreview(x)}</button>`).join('')}</div>`;
}

/** Page de l'invité : ce qui s'est passé et ce qui se passe, sans rien à écrire. */
function guestHome(ctx) {
  const { th, esc, icon } = ctx;
  const last = lastEndedSession(ctx);
  const combat = ctx.use(ctx.path('/combat'));
  const docs = ctx.use(ctx.path('/entries?type=handout&visibility=group&limit=4&sort=updated'));
  const cur = combat.data?.current || null;
  const prev = last.loading ? `<span class="skel"></span><span class="skel" style="width:70%"></span>` : last.entry ? sessionRecapHtml(ctx, last.entry) : `<p class="muted">${th('liens.prev.none')}</p>`;
  const fight = combat.loading ? '' : cur
    ? `<section class="card liens-g-combat" data-key="g-combat" aria-labelledby="g-combat-h"><div class="card-h"><h2 id="g-combat-h">${icon('sword')}${th('liens.guest.combat')}</h2></div>
        <p>${th('liens.guest.combatNow', { name: cur.name || ctx.t('liens.guest.combatNoName'), round: cur.round || 1 })}</p>
        ${cur.order?.length ? `<p class="small muted">${esc(cur.order.filter((c) => !c.hidden).map((c) => c.name).join(' · '))}</p>` : ''}
        ${views.has('combat') ? `<a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'combat' }))}">${icon('eye')}<span>${th('liens.guest.follow')}</span></a>` : ''}</section>` : '';
  const list = rememberTitles(docs.data?.items || []);
  const papers = docs.loading ? '' : `<section class="card" data-key="g-docs" aria-labelledby="g-docs-h"><div class="card-h"><h2 id="g-docs-h">${icon('scroll')}${th('liens.guest.docs')}</h2></div>
      ${list.length ? `<ul class="list">${list.map((e) => `<li data-key="gd-${esc(e.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: views.has('documents') ? 'documents' : 'wiki', ...(views.has('documents') ? {} : { id: e.id }) }))}"><span class="t">${esc(e.title || '')}</span><span class="s">${esc(ctx.fmtRel(e.revealedAt || e.updatedAt))}</span></a></li>`).join('')}</ul>` : `<p class="muted small">${th('liens.guest.noDocs')}</p>`}</section>`;
  return `<header class="view-h" data-key="head"><div><h1>${esc(ctx.campaign?.name || '')}</h1><p><span class="pill line liens-ro">${icon('lock')}<span>${th('liens.guest.readOnly')}</span></span></p></div></header>
    <div class="liens-guest stack" data-key="guest">
      <section class="card" data-key="g-prev" aria-labelledby="g-prev-h"><div class="card-h"><h2 id="g-prev-h">${icon('scroll')}${th('liens.prev.title')}</h2></div>${prev}
        <div class="row"><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: views.has('chronologie') ? 'chronologie' : 'wiki' }))}">${icon('calendar')}<span>${th('liens.guest.all')}</span></a></div></section>
      ${fight}${papers}
      <p class="hint">${th('liens.guest.hint')}</p></div>`;
}

function renderWidget(ctx, w, i, count, editing) {
  const def = widgets.get(w.type);
  let out = null;
  if (def) {
    const wctx = { ...ctx, wid: w.id, size: w.size, widget: def, editing };
    try {
      const r = def.render(wctx);
      out = typeof r === 'string' ? { body: r } : r;
    } catch (e) {
      console.error(e);
      out = { body: `<p class="wd-err">${ctx.th('dash.widgetError')}</p>` };
    }
  }
  return widgetFrame({ w, def, out, editing, index: i, count });
}

export default {
  id: 'dashboard', scope: 'campaign', title: 'nav.dashboard', icon: 'home', nav: true, order: 0,

  onEnter() {
    if (dragReady) return;
    dragReady = true;
    installDrag((wid, to) => {
      const ctx = app.ctx();
      const d = current(ctx);
      if (!d) return;
      save(ctx, moveWidget(d, wid, to), ctx.t('dash.undo.move'));
      const n = activePage(d).widgets.length;
      ctx.announce(ctx.t('dash.moved', { pos: to + 1, n }));
    });
  },

  render(ctx) {
    const { th, esc, icon } = ctx;
    if (!ctx.cprefs) return `<div class="card"><span class="skel" style="width:40%"></span><span class="skel"></span><span class="skel" style="width:70%"></span></div>`;
    if (ctx.role === 'guest') return guestHome(ctx);
    // 2.0 (chantier F) : accueil selon le moment ; pendant une session, le mode Soirée (le tableau de bord à un toucher)
    const m = useMoment(ctx);
    if (m.mode && !ctx.ui.editing) return soireeModeHtml(ctx, m.live);
    holdWake(false);
    const d = current(ctx);
    // première arrivée du MJ : son écran, pas « Compose ton tableau de bord » (le modèle « MJ » l'attend ici)
    if (!d && ctx.role === 'gm' && !ctx.cprefs.gmLanded && views.has('ecran-mj')) {
      const cid = ctx.cid;
      setTimeout(() => { const c = app.ctx(); if (c.cid !== cid || c.view?.id !== 'dashboard') return; c.setCampaignPrefs({ dashboard: applyTemplate(null, 'mj'), gmLanded: true }); flushPrefs(); c.go(c.href({ cid, view: 'ecran-mj' }), { replace: true }); }, 0);
      return `<div class="card"><span class="skel" style="width:40%"></span><span class="skel"></span></div>`;
    }
    const editing = !!ctx.ui.editing;
    const name = ctx.character?.name || ctx.campaign?.name || '';
    const greet = greeting(ctx);
    const back = m.moment === 'live' && m.here && ctx.role !== 'gm' ? `<button type="button" class="btn primary" data-a="sv-mode" data-to="soir">${icon('campfire')}<span>${th('soir.mode.back')}</span></button>` : '';
    const head = `<header class="view-h" data-key="head"><div><h1>${esc(name)}</h1>${greet ? `<p class="greet">${esc(greet)}</p>` : ''}</div>
      <div class="row">${back}${d ? `<button type="button" class="btn ${editing ? 'primary' : ''}" data-a="dash-edit" aria-pressed="${editing}">${icon(editing ? 'check' : 'edit')}<span>${th(editing ? 'dash.done' : 'dash.edit')}</span></button>` : ''}</div></header>${editing ? '' : momentHtml(ctx, m) + (ctx.role === 'player' ? firstStepsMini(ctx) : '')}`;

    if (!d) {
      return `${head}<section class="card" data-key="welcome" aria-labelledby="welcome-h"><div class="card-h"><h2 id="welcome-h">${icon('layout')}${th('dash.welcome')}</h2></div>
        <p class="muted">${th('dash.welcome.intro')}</p>${templatesHtml(ctx)}
        <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-a="dash-blank">${icon('plus')}<span>${th('dash.blank')}</span></button></div></section>`;
    }
    const page = activePage(d);
    const tabs = d.pages.length > 1 || editing ? `<div class="ptabs" role="tablist" aria-label="${th('dash.pages')}" data-key="ptabs">${d.pages.map((p) => `<button type="button" role="tab" class="ptab" data-key="pt-${esc(p.id)}" data-a="page-go" data-id="${esc(p.id)}" aria-selected="${p.id === page.id}">${esc(p.name || th('dash.untitled'))}</button>`).join('')}</div>` : '';
    const bar = editing ? `<div class="dash-bar" data-key="bar">
        <div class="row"><button type="button" class="btn primary" data-a="w-add-open">${icon('plus')}<span>${th('dash.addWidget')}</span></button>
        <button type="button" class="btn" data-a="tpl-open">${icon('layout')}<span>${th('dash.templates')}</span></button></div>
        <div class="row"><button type="button" class="btn ghost sm" data-a="page-add">${icon('plus')}<span>${th('dash.addPage')}</span></button>
        <button type="button" class="btn ghost sm" data-a="page-rename">${icon('edit')}<span>${th('dash.renamePage')}</span></button>
        ${d.pages.length > 1 ? `<button type="button" class="btn ghost danger sm" data-a="page-del">${icon('trash')}<span>${th('dash.removePage')}</span></button>` : ''}</div></div>` : '';
    const visible = page.widgets.filter((w) => editing || widgets.has(w.type));
    const body = visible.length
      ? `<div class="dash-grid" id="dash-grid" data-key="grid-${esc(page.id)}">${page.widgets.map((w, i) => renderWidget(ctx, w, i, page.widgets.length, editing)).join('')}</div>`
      : `<div class="card empty" data-key="empty-${esc(page.id)}"><p>${th('dash.emptyPage')}</p><button type="button" class="btn primary" data-a="w-add-open">${icon('plus')}<span>${th('dash.addWidget')}</span></button></div>`;
    return `${head}${tabs}${bar}<div class="dash${editing ? ' editing' : ''}" data-key="dash">${body}</div><p id="dash-help" class="sr" data-key="help">${th('dash.help')}</p>`;
  },

  actions: {
    'dash-edit': (el, ctx) => { ctx.set({ editing: !ctx.ui.editing }); ctx.announce(ctx.t(ctx.ui.editing ? 'dash.editOn' : 'dash.editOff')); },
    'dash-blank': (el, ctx) => { save(ctx, addPage(null, ctx.t('dash.mainPage')), ctx.t('dash.undo.template')); ctx.set({ editing: true }); },
    'tpl-apply': (el, ctx) => {
      const d = current(ctx);
      const id = el.dataset.id;
      // une page vide est remplacée ; sinon le modèle arrive dans une nouvelle page (annulable)
      const mode = d && !activePage(d).widgets.length ? 'replace' : 'new';
      closeAllSheets();
      save(ctx, applyTemplate(d, id, mode), ctx.t('dash.undo.template'));
      ctx.toast(ctx.t('dash.tpl.applied', { name: ctx.t('dash.tpl.' + id) }), { type: 'ok' });
    },
    'tpl-open': (el, ctx) => {
      ctx.sheet({ title: `${ctx.icon('layout')} ${ctx.th('dash.templates')}`, body: `<p class="muted">${ctx.th('dash.tpl.intro')}</p>${templatesHtml(ctx)}`, wide: true });
    },
    'w-add-open': (el, ctx) => {
      const list = Array.from(widgets.values()).filter((w) => !w.roles || w.roles.includes(ctx.role));
      ctx.sheet({
        title: `${ctx.icon('plus')} ${ctx.th('dash.catalog')}`, wide: true,
        body: `<p class="muted">${ctx.th('dash.catalog.intro')}</p><ul class="cat">${list.map((w) => `<li data-key="c-${ctx.esc(w.id)}"><b>${ctx.icon(w.icon || 'grid')}${ctx.th(w.title)}</b><span>${ctx.th(w.desc || w.title)}</span>
          <button type="button" class="btn sm primary" data-a="w-add" data-type="${ctx.esc(w.id)}">${ctx.icon('plus')}<span>${ctx.th('dash.add')}<span class="sr"> ${ctx.th(w.title)}</span></span></button></li>`).join('')}</ul>`,
      });
    },
    'w-add': (el, ctx) => {
      const def = widgets.get(el.dataset.type);
      const d = current(ctx) || addPage(null, ctx.t('dash.mainPage'));
      const next = addWidget(d, def.id, def.size || 'm');
      save(ctx, next, ctx.t('dash.undo.add'));
      el.closest('dialog')?.querySelector('[data-close]')?.click();
      ctx.toast(ctx.t('dash.added', { title: ctx.t(def.title) }), { type: 'ok' });
      const added = activePage(next).widgets.at(-1);
      app.renderNow();
      const card = document.querySelector(`[data-w="${added.id}"]`);
      card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
    'w-noop': () => {},
    'w-move': (el, ctx) => {
      const d = current(ctx); if (!d) return;
      const wid = el.closest('[data-w]').dataset.w;
      const page = activePage(d);
      const i = page.widgets.findIndex((w) => w.id === wid);
      const to = i + Number(el.dataset.d);
      if (to < 0 || to >= page.widgets.length) return;
      save(ctx, moveWidget(d, wid, to), ctx.t('dash.undo.move'));
      app.renderNow();
      const again = document.querySelector(`[data-w="${wid}"] [data-a="w-move"][data-d="${el.dataset.d}"]`);
      (again && !again.disabled ? again : document.querySelector(`[data-w="${wid}"] .wd-grip`))?.focus();
      ctx.announce(ctx.t('dash.moved', { pos: to + 1, n: page.widgets.length }));
    },
    'w-size': (el, ctx) => {
      const d = current(ctx); if (!d) return;
      const wid = el.closest('[data-w]').dataset.w;
      save(ctx, resizeWidget(d, wid, el.value), ctx.t('dash.undo.size'));
    },
    'w-remove': (el, ctx) => {
      const d = current(ctx); if (!d) return;
      const card = el.closest('[data-w]');
      const def = widgets.get(card.dataset.wType);
      const title = def ? ctx.t(def.title) : card.dataset.wType;
      save(ctx, removeWidget(d, card.dataset.w), ctx.t('dash.undo.remove', { title }));
      ctx.toast(ctx.t('dash.removed', { title }), { action: { label: ctx.t('undo.short'), run: () => { undo().then(() => app.render()); } } });
      document.querySelector('[data-a="w-add-open"]')?.focus();
    },
    'page-go': (el, ctx) => { const d = current(ctx); if (d) ctx.setCampaignPrefs({ dashboard: setActive(d, el.dataset.id) }); },
    'page-add': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('dash.addPage'), fields: [{ id: 'name', label: ctx.t('dash.pageName'), required: true, autofocus: true, maxlength: 40 }], ok: ctx.t('dash.add') });
      if (v) save(ctx, addPage(current(ctx), v.name), ctx.t('dash.undo.page'));
    },
    'page-rename': async (el, ctx) => {
      const d = current(ctx); if (!d) return;
      const p = activePage(d);
      const v = await ctx.form({ title: ctx.t('dash.renamePage'), fields: [{ id: 'name', label: ctx.t('dash.pageName'), value: p.name, required: true, autofocus: true, maxlength: 40 }] });
      if (v) save(ctx, renamePage(d, p.id, v.name), ctx.t('dash.undo.page'));
    },
    'page-del': async (el, ctx) => {
      const d = current(ctx); if (!d) return;
      const p = activePage(d);
      if (!(await ctx.confirm(ctx.t('dash.removePageQ', { name: p.name }), { danger: true, ok: ctx.t('dash.removePage') }))) return;
      save(ctx, removePage(d, p.id), ctx.t('dash.undo.page'));
    },
  },

  forms: {
    // mode Soirée : une ligne au fil commun (publiée au groupe, confirmation commune la première fois)
    'sv-feed': (form, ctx, values) => postFeed(ctx, form, values),
  },

  onLeave() { holdWake(false); },

  /** Clavier sur la poignée : flèches, Début, Fin. */
  keys: {
    grip(ev, el, ctx) {
      const d = current(ctx); if (!d) return false;
      const wid = el.closest('[data-w]').dataset.w;
      const page = activePage(d);
      const i = page.widgets.findIndex((w) => w.id === wid);
      const n = page.widgets.length;
      const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[ev.key];
      let to;
      if (delta) to = i + delta; else if (ev.key === 'Home') to = 0; else if (ev.key === 'End') to = n - 1; else return false;
      if (to < 0 || to >= n || to === i) return true;
      save(ctx, moveWidget(d, wid, to), ctx.t('dash.undo.move'));
      app.renderNow();
      document.querySelector(`[data-w="${wid}"] .wd-grip`)?.focus();
      ctx.announce(ctx.t('dash.moved', { pos: to + 1, n }));
      return true;
    },
  },
};
