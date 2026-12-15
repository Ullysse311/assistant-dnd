/* Vue « Tableau de bord » : vues personnalisées (2.2) de modules, mode « Personnaliser » (catalogue, retrait, masquer,
   tailles, déplacement au glisser-déposer, aux boutons ou au clavier, grille ou colonnes), modèles de départ, vues
   proposées par le MJ, export et import (views/_vues.js, modèle dans shared/layouts.js).
   À la première arrivée, le MJ est conduit sur l'écran du MJ (modèle « MJ » posé pour plus tard) ; l'invité, qui
   n'écrit rien, voit « Précédemment… » : dernier résumé, combat en cours, derniers documents (lecture seule). */
import { app, widgets, views, loadWidget } from '../core/app.js';
import { lastEndedSession, sessionRecapHtml, rememberTitles } from './_shared.js';
import { TEMPLATES, activePage, applyTemplate, addPage, widgetFrame, templatePreview, gridAttrs, isFolded } from '../core/dashboard.js';
import { has } from '../core/i18n.js';
import { closeAllSheets } from '../core/dom.js';
import { flushPrefs } from '../core/prefs.js';
import { useMoment, momentHtml, soireeModeHtml, holdWake, liveHeros } from './_soiree-mode.js';
import { feedbackAskHtml } from './_securite.js';
import { retoursSoirHtml } from './_retours-soir.js'; // 4.3 (rail) : deux questions sur l'appli après une session
import { readyCardHtml } from './_pret.js';
import { tableClocksHtml } from './_horloges.js'; // 2.4 (M7) : horloges montrées à la table
import { pendantCardHtml } from './_pendant.js'; // 3.1 (lot 6, MJ4) : « Pendant ce temps… » publié par le MJ
import { postFeed } from './_session-fil.js'; // 4.0 (poids-3) : l'écran Session est à la demande
import { firstStepsMini } from './_aide.js';
import { DASH, layoutOf, saveLayout, gmTemplates, headButtons, viewTabs, editBar, editingLine, gripHelp, layoutActions, layoutKeys, installLayoutDrag } from './_vues.js';
import { widgetOn } from '../core/modules.js';
import { skelLines } from './_mj.js';
import { couvertureHtml, couvEnAttente } from './_couverture.js'; // 3.2 (lot 9, VP10) : l'accueil en couverture de livre
import { absenceCardHtml } from './_notifs.js'; // 3.2 (lot 10, UX8) : « pendant ton absence »

const current = (ctx) => layoutOf(ctx, DASH);
const save = (ctx, next, label) => saveLayout(ctx, DASH, next, label);

function greeting(ctx) {
  const key = `theme.${ctx.theme}.greeting`;
  return has(key) ? ctx.t(key) : '';
}

function templatesHtml(ctx) {
  const list = TEMPLATES.filter((x) => !x.roles || x.roles.includes(ctx.role));
  // vues proposées par le MJ au groupe (2.2) : à copier comme un modèle
  const gm = ctx.role === 'gm' ? [] : gmTemplates(ctx, DASH);
  return `<div class="tpls">${gm.map((x) => `<button type="button" class="card tpl tpl-gm" data-a="view-copy-gm" data-id="${ctx.esc(x.id)}" data-key="tplg-${ctx.esc(x.id)}">
      <b>${ctx.icon('send')}${ctx.esc(x.name)}</b><span>${ctx.esc(x.note || ctx.t('lay.gm.fromGm'))}</span><span class="pill line">${ctx.th('lay.gm.title')}</span>${templatePreview(x.view)}</button>`).join('')}${list.map((x) => `<button type="button" class="card tpl" data-a="tpl-apply" data-id="${x.id}" data-key="tpl-${x.id}">
      <b>${ctx.icon(x.icon)}${ctx.th('dash.tpl.' + x.id)}</b><span>${ctx.th('dash.tpl.' + x.id + '.desc')}</span>${templatePreview(x)}</button>`).join('')}</div>`;
}

/** Page de l'invité : ce qui s'est passé et ce qui se passe, sans rien à écrire. */
// 3.2 (lot 9, JO8 et JO10) : l'invité voit aussi les prétirés à prendre et les sondages entre deux sessions (momentHtml)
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
  if (couvEnAttente(ctx)) return couvertureHtml(ctx, { boutons: `<span class="pill line liens-ro">${icon('lock')}<span>${th('liens.guest.readOnly')}</span></span>` }); // revue-ecrans : d'un bloc
  return `${couvertureHtml(ctx, { boutons: `<span class="pill line liens-ro">${icon('lock')}<span>${th('liens.guest.readOnly')}</span></span>` })}
    <div class="liens-guest stack" data-key="guest">
      <section class="card" data-key="g-prev" aria-labelledby="g-prev-h"><div class="card-h"><h2 id="g-prev-h">${icon('scroll')}${th('liens.prev.title')}</h2></div>${prev}
        <div class="row"><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: views.has('chronologie') ? 'chronologie' : 'wiki' }))}">${icon('calendar')}<span>${th('liens.guest.all')}</span></a></div></section>
      ${momentHtml(ctx, useMoment(ctx))}${fight}${papers}
      <p class="hint">${th('liens.guest.hint')}</p></div>`;
}

function renderWidget(ctx, w, i, count, editing) {
  const def = widgets.get(w.type);
  let out = null;
  // module réservé à un autre rôle (vue copiée ou importée) ou d'un module éteint par le MJ (2.6) : montré comme
  // indisponible en mode « Personnaliser », absent sinon
  const off = !widgetOn(w.type);
  const allowed = def && !off && (!def.roles || def.roles.includes(ctx.role)) ? def : undefined;
  // masqué ou replié : rien n'est calculé pour lui (seul son titre s'affiche quand il est replié)
  // 4.0 (poids-2) : module chargé à la demande : son cadre tout de suite, des lignes d'attente le temps qu'il arrive
  const etat = allowed && !w.hidden && !isFolded(w, editing) ? loadWidget(w.type) : 'pret';
  if (etat === 'attente') out = { body: `<div role="status" aria-busy="true"><span class="sr">${ctx.th('app.lazy.loading')}</span>${skelLines(3)}</div>` };
  else if (etat === 'echec') out = { body: `<p class="wd-err">${ctx.th(typeof navigator !== 'undefined' && navigator.onLine === false ? 'app.lazy.partOffline' : 'app.lazy.partFail')}</p>` };
  else if (allowed && !w.hidden && !isFolded(w, editing)) {
    const wctx = { ...ctx, wid: w.id, size: w.size, widget: def, editing };
    try {
      const r = def.render(wctx);
      out = typeof r === 'string' ? { body: r } : r;
    } catch (e) {
      console.error(e);
      out = { body: `<p class="wd-err">${ctx.th('dash.widgetError')}</p>` };
    }
  }
  return widgetFrame({ w, def: allowed, out, editing, index: i, count, note: off ? ctx.t(ctx.campaign?.tenue?.joueurs ? 'tj2.mod.offWidget' : 'mod.off.widget') : '' });
}

export default {
  id: 'dashboard', scope: 'campaign', title: 'nav.dashboard', icon: 'home', nav: true, order: 0,

  onEnter() { installLayoutDrag(DASH); },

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
    // 3.2 (VP10) : hors du mode « Personnaliser », l'en-tête est la couverture de la campagne (mêmes boutons, à portée)
    // 4.0 premium (premium-ecrans) : la session en cours se pose sur la carte héroïque (panneau givré : mêmes gestes, d'où
    // « Mode Soirée » n'y est qu'une fois) ; les cartes du moment (sondage, absence, prêt…) à côté des derniers événements
    const live = editing ? null : liveHeros(ctx, m);
    const colonne = editing ? '' : momentHtml(ctx, m, { heros: !!live }) + absenceCardHtml(ctx) + readyCardHtml(ctx, m) + tableClocksHtml(ctx) + pendantCardHtml(ctx) + feedbackAskHtml(ctx) + retoursSoirHtml(ctx) + (ctx.role === 'player' ? firstStepsMini(ctx) : '');
    const head = editing ? `<header class="view-h" data-key="head"><div><h1>${esc(name)}</h1>${d ? editingLine(ctx, d) : ''}</div>
      <div class="row">${back}${headButtons(ctx, DASH, d, { editing })}</div></header>` : couvertureHtml(ctx, { sous: ctx.character?.name || '', greet, boutons: `${live ? '' : back}${headButtons(ctx, DASH, d, { editing })}`, live, colonne });

    if (!editing && couvEnAttente(ctx)) return head; // revue-ecrans : la suite arrive avec la couverture, d'un bloc
    if (!d) {
      return `${head}<section class="card" data-key="welcome" aria-labelledby="welcome-h"><div class="card-h"><h2 id="welcome-h">${icon('layout')}${th('dash.welcome')}</h2></div>
        <p class="muted">${th('dash.welcome.intro')}</p>${templatesHtml(ctx)}
        <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-a="view-import">${icon('upload')}<span>${th('lay.import')}</span></button><button type="button" class="btn ghost" data-a="dash-blank">${icon('plus')}<span>${th('dash.blank')}</span></button></div></section>`;
    }
    const page = activePage(d);
    const tabs = viewTabs(ctx, DASH, d, { editing });
    const bar = editing ? editBar(ctx, DASH, d, { templates: true }) : '';
    // masqués : seulement en mode « Personnaliser » (rien n'est chargé pour eux sinon)
    const shown = page.widgets.filter((w) => editing || (!w.hidden && widgets.has(w.type) && widgetOn(w.type)));
    const body = shown.length
      ? `<div class="dash-grid${gridAttrs(page)}" id="dash-grid" data-key="grid-${esc(page.id)}">${page.widgets.map((w, i) => (editing || (!w.hidden && widgetOn(w.type)) ? renderWidget(ctx, w, i, page.widgets.length, editing) : '')).join('')}</div>`
      : `<div class="card empty" data-key="empty-${esc(page.id)}"><p>${th(page.widgets.length ? 'lay.allHidden' : 'dash.emptyPage')}</p><button type="button" class="btn primary" data-a="${page.widgets.length ? 'dash-edit' : 'w-add-open'}">${icon(page.widgets.length ? 'sliders' : 'plus')}<span>${th(page.widgets.length ? 'lay.customize' : 'dash.addWidget')}</span></button></div>`;
    return `${head}${tabs}${bar}<div class="dash${editing ? ' editing' : ''}" data-key="dash"${editing ? ' data-lay-edit="1"' : ''}>${body}</div>${gripHelp(ctx)}`;
  },

  actions: {
    ...layoutActions(DASH),
    'dash-blank': (el, ctx) => { save(ctx, addPage(null, ''), ctx.t('dash.undo.template')); ctx.set({ editing: true }); },
    'tpl-apply': (el, ctx) => {
      const d = current(ctx);
      const id = el.dataset.id;
      // une vue vide est remplacée ; sinon le modèle arrive dans une nouvelle vue (annulable)
      const mode = d && !activePage(d).widgets.length ? 'replace' : 'new';
      closeAllSheets();
      save(ctx, applyTemplate(d, id, mode), ctx.t('dash.undo.template'));
      ctx.toast(ctx.t('dash.tpl.applied', { name: ctx.t('dash.tpl.' + id) }), { type: 'ok' });
    },
    'tpl-open': (el, ctx) => {
      ctx.sheet({ title: `${ctx.icon('layout')} ${ctx.th('dash.templates')}`, body: `<p class="muted">${ctx.th('dash.tpl.intro')}</p>${templatesHtml(ctx)}`, wide: true });
    },
  },

  forms: {
    // mode Soirée : une ligne au fil commun (publiée au groupe, confirmation commune la première fois)
    'sv-feed': (form, ctx, values) => postFeed(ctx, form, values),
  },

  onLeave() { holdWake(false); },

  /** Clavier sur la poignée : flèches, Début, Fin. */
  keys: layoutKeys(DASH),
};
