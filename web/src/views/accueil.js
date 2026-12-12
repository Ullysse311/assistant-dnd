/* Accueil d'un nouveau joueur (équipe Outils, revu par l'équipe « liens ») : quatre étapes, la langue n'est pas
   redemandée (elle vient de l'inscription) :
   1. ton personnage (création rapide ou fiche complète) et qui lit tes notes par défaut (Privé, Au MJ, Groupe) ;
   2. ton écran : un modèle de tableau de bord, et « Ajouter à l'écran d'accueil » (installation de l'appli :
      invite du navigateur si elle existe, sinon la marche à suivre sur iPhone et Android) ;
   3. ton thème ;
   4. Claude (facultatif) et le « précédemment » : le résumé de la dernière session terminée.
   Montré au premier passage d'un joueur (juste après l'invitation) ; le drapeau `welcomed` des préférences de campagne
   le marque comme vu. Le MJ arrive sur l'écran du MJ, l'invité sur « Précédemment… » (tableau de bord).
   Accessible ensuite depuis les réglages (« Revoir l'accueil ») : #/c/<cid>/accueil. */
import { themePicker } from './_shared.js';
import { app, views } from '../core/app.js';
import { TEMPLATES, normalize, applyTemplate, activePage, templatePreview, pageLabel } from '../core/dashboard.js';
import { CLASSES, SPECIES } from '../../../shared/rules/classes.js';
import { onRoute, route as currentRoute, go, href } from '../core/router.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { campaignPrefs, setCampaignPrefs } from '../core/prefs.js';
import { getMe } from '../core/prefs.js';
import { toast } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { copyBtn, skel } from './_outils.js';
import { lastEndedSession, sessionRecapHtml } from './_shared.js';
import { newCharacterWizard } from './_fiche-parcours.js'; // 4.0 (poids-2) : chargé au geste
import { viewOn } from '../core/modules.js';

const STEPS = ['character', 'dashboard', 'theme', 'claude'];
const VIS = ['private', 'gm', 'group'];

// ------------------------------------------------------------ installation de l'appli (PWA)
let installEvt = null;
let installed = false;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; app.render(); });
  window.addEventListener('appinstalled', () => { installEvt = null; installed = true; app.render(); });
}
const standalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
/** Appareil, pour la marche à suivre : 'ios' | 'android' | 'desktop'. */
function platform() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}
/** Carte « Ajouter à l'écran d'accueil » (réutilisable). */
export function installCard(ctx) {
  const { th, icon } = ctx;
  if (installed || standalone()) return `<div class="card inner liens-install" data-key="install"><p class="row">${icon('check')}<b>${th('liens.install.done')}</b></p></div>`;
  const pf = platform();
  const how = ['ios', 'android', 'desktop'].sort((a, b) => (b === pf) - (a === pf));
  return `<section class="card inner liens-install" data-key="install" aria-labelledby="liens-inst-h">
    <h3 id="liens-inst-h">${icon('home')} ${th('liens.install.title')}</h3>
    <p class="small">${th('liens.install.text')}</p>
    ${installEvt ? `<button type="button" class="btn primary" data-a="liens-install">${icon('plus')}<span>${th('liens.install.go')}</span></button>`
      : `<button type="button" class="btn" data-a="liens-install-how" aria-expanded="${!!ctx.ui.installHow}" aria-controls="liens-inst-how">${icon('plus')}<span>${th('liens.install.go')}</span></button>
      <div id="liens-inst-how"${ctx.ui.installHow ? '' : ' hidden'}><ol class="liens-how">${how.map((k) => `<li data-key="how-${k}"><b>${th('liens.install.' + k)}</b> ${th('liens.install.' + k + '.how')}</li>`).join('')}</ol></div>`}
  </section>`;
}

// ------------------------------------------------------------ premier passage
// Arrivée dans une campagne juste après une invitation : le joueur voit l'accueil (sauf s'il l'a déjà vu), le MJ
// arrive sur son écran, l'invité sur « Précédemment… ». En mode démo (?mock=1), l'accueil est seulement proposé.
let prevRoute = currentRoute();
onRoute((r) => {
  const from = prevRoute;
  prevRoute = r;
  if (from?.name !== 'invite' || r.name !== 'campaign' || r.view !== 'dashboard' || !getMe()) return;
  if (campaignPrefs(r.cid)?.welcomed) return;
  const role = (store.get('/api/campaigns')?.items || []).find((c) => c.id === r.cid)?.role || 'player';
  if (role === 'guest') return;
  if (role === 'gm') {
    if (!views.has('ecran-mj')) return;
    setCampaignPrefs(r.cid, { welcomed: true, gmLanded: true, ...(normalize(campaignPrefs(r.cid)?.dashboard) ? {} : { dashboard: applyTemplate(null, 'mj') }) });
    setTimeout(() => go(href({ cid: r.cid, view: 'ecran-mj' }), { replace: true }), 0);
    return;
  }
  const target = href({ cid: r.cid, view: 'accueil' });
  if (api.mock.enabled) {
    setTimeout(() => toast(t('outils.wel.offer'), { action: { label: t('outils.wel.start'), run: () => go(target) }, ms: 9000 }), 400);
    return;
  }
  setTimeout(() => go(target, { replace: true }), 0);
});

const termOf = (ctx, o) => ctx.termText(o.en, o.fr);

function privacyBlock(ctx) {
  const { th, icon } = ctx;
  const v = VIS.includes(ctx.prefs.defaultVisibility) ? ctx.prefs.defaultVisibility : 'private';
  const ic = { private: 'lock', gm: 'eye', group: 'users' };
  return `<fieldset class="field liens-priv" data-key="wel-priv"><legend>${th('outils.wel.priv.text')}</legend>
    <span class="seg" role="radiogroup" aria-label="${th('outils.wel.s.privacy')}">${VIS.map((x) => `<label><input type="radio" name="defaultVisibility" value="${x}" data-a="set-pref" data-k="defaultVisibility"${v === x ? ' checked' : ''}><span>${icon(ic[x])}${th(x === 'gm' ? 'liens.vis.gm' : 'vis.' + x)}</span></label>`).join('')}</span>
    <ul class="ou-ul ou-vis-list"><li>${th('outils.vis.private')}</li><li>${th('outils.vis.gm')}</li><li>${th('outils.vis.group')}</li></ul>
    <p class="hint">${th('outils.wel.priv.hint')}</p></fieldset>`;
}

function stepCharacter(ctx) {
  const { th, esc, icon } = ctx;
  if (ctx.role === 'guest') return `<p>${th('outils.wel.char.guest')}</p>`;
  const q = ctx.use(ctx.path('/characters'));
  if (q.loading) return skel(2);
  const mine = (q.data?.items || []).filter((c) => c.mine && c.status === 'active');
  const list = mine.length ? `<ul class="list" data-key="wel-chars">${mine.map((c) => `<li data-key="wc-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}</span><br><span class="s">${esc((c.classes || []).map((x) => { const k = CLASSES[x.id]; return `${k ? termOf(ctx, k) : x.id} ${x.level}`; }).join(' / '))}</span></span>
      ${ctx.character?.id === c.id ? `<span class="pill ok">${th('outils.wel.char.active')}</span>` : `<button type="button" class="btn sm" data-a="ou-wel-active" data-id="${esc(c.id)}">${th('outils.wel.char.choose')}</button>`}</li>`).join('')}</ul>` : '';
  // B-14 : l'assistant de fiche complète s'ouvre ici, dans l'accueil ; après la création, on passe à l'étape 2
  const fiche = views.has('fiche') ? `<button type="button" class="btn${mine.length ? '' : ' primary'}" data-a="ou-wel-full">${icon('edit')}<span>${th('outils.wel.char.full')}</span></button>` : '';
  const quick = `<form class="form" data-form="ou-wel-char" data-key="wel-cform" novalidate>
      <div class="field"><label for="ou-wc-name">${th('outils.wel.char.name')}</label><input id="ou-wc-name" name="name" required maxlength="80" autocomplete="off" data-keep="1"></div>
      <div class="field"><label for="ou-wc-class">${th('outils.wel.char.class')}</label><select id="ou-wc-class" name="cls">${Object.values(CLASSES).map((c) => `<option value="${c.id}">${esc(termOf(ctx, c))}</option>`).join('')}</select></div>
      <div class="field"><label for="ou-wc-species">${th('outils.wel.char.species')}</label><select id="ou-wc-species" name="species">${Object.values(SPECIES).map((s) => `<option value="${s.id}">${esc(termOf(ctx, s))}</option>`).join('')}</select></div>
      <div class="field"><label for="ou-wc-level">${th('outils.wel.char.level')}</label><input id="ou-wc-level" name="level" type="number" min="1" max="20" value="1" inputmode="numeric" data-keep="1"></div>
      <div class="row full"><button type="submit" class="btn${mine.length ? '' : ' primary'}"${ctx.ui.charBusy ? ' disabled aria-busy="true"' : ''}>${icon('plus')}<span>${th('outils.wel.char.create')}</span></button></div></form>`;
  return `<p>${th(mine.length ? 'outils.wel.char.have' : 'outils.wel.char.text')}</p>${list}
    ${fiche ? `<div class="row">${fiche}</div><p class="hint">${th('outils.wel.char.orQuick')}</p>` : ''}
    ${mine.length ? `<details class="ou-details" data-key="wel-more"><summary>${th('outils.wel.char.another')}</summary>${quick}</details>` : quick}
    <p class="hint">${th('outils.wel.char.share')}</p>
    ${privacyBlock(ctx)}`;
}

function stepDashboard(ctx) {
  const { th, icon } = ctx;
  const d = normalize(ctx.cprefs?.dashboard);
  const chosen = ctx.ui.tpl || null;
  const list = TEMPLATES.filter((x) => !x.roles || x.roles.includes(ctx.role));
  return `<p>${th('outils.wel.dash.text')}</p>
    <div class="ou-tpls" role="radiogroup" aria-label="${th('outils.wel.dash.label')}">${list.map((x) => `<label class="card ou-tpl" data-key="wt-${x.id}"><input type="radio" name="ou-tpl" value="${x.id}" data-a="ou-wel-tpl"${chosen === x.id ? ' checked' : ''}>
      <b>${icon(x.icon)}${th('dash.tpl.' + x.id)}</b><span>${th('dash.tpl.' + x.id + '.desc')}</span>${templatePreview(x)}</label>`).join('')}</div>
    <p class="hint">${d ? th('outils.wel.dash.has', { name: pageLabel(activePage(d)) }) : th('outils.wel.dash.hint')}</p>
    ${installCard(ctx)}`;
}

function stepTheme(ctx) {
  return `<p>${ctx.th('outils.wel.theme.text')}</p>${themePicker({ value: ctx.prefs.theme || 'auto', compact: true })}`;
}

function briefing(ctx) {
  const { th, esc, icon } = ctx;
  const ai = ctx.use(ctx.path('/ai'));
  const aiBtn = ai.data?.available && views.has('claude') && viewOn('claude') && ctx.role !== 'guest'
    ? `<p>${th('outils.wel.brief.ai')}</p><a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'claude', params: { mode: 'briefing', run: '1' } }))}">${icon('sparkle')}<span>${th('outils.wel.brief.go')}</span></a>` : '';
  const last = lastEndedSession(ctx);
  const body = last.loading ? skel(3) : last.entry ? sessionRecapHtml(ctx, last.entry) : `<p class="muted">${th('liens.prev.none')}</p>`;
  return `<section class="liens-brief" data-key="wel-brief" aria-labelledby="liens-brief-h"><h3 id="liens-brief-h">${icon('scroll')} ${th('liens.prev.title')}</h3>${body}${aiBtn}</section>`;
}

function stepClaude(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use('/api/me/connector');
  const url = q.data?.mcpUrl || `${String(ctx.features?.baseUrl || location.origin).replace(/\/+$/, '')}/mcp`;
  const linked = (q.data?.clients || []).some((c) => c.active);
  return `<p>${th('outils.wel.claude.text')}</p>
    ${linked ? `<p><span class="pill ok">${th('outils.wel.claude.linked')}</span></p>` : ''}
    <div class="ou-copybox" data-key="wel-url"><code class="grow">${esc(url)}</code>${copyBtn(url)}</div>
    <p class="hint">${th('outils.wel.claude.hint')}</p>
    <a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'claude' }))}">${icon('spark')}<span>${th('outils.wel.claude.steps')}</span></a>
    ${briefing(ctx)}`;
}

const RENDER = { character: stepCharacter, dashboard: stepDashboard, theme: stepTheme, claude: stepClaude };

function finish(ctx) {
  ctx.setCampaignPrefs({ welcomed: true });
  ctx.toast(ctx.t('outils.wel.done'), { type: 'ok' });
  go(href({ cid: ctx.cid }));
}
function goStep(ctx, i) {
  ctx.set({ step: Math.max(0, Math.min(STEPS.length - 1, i)) });
  requestAnimationFrame(() => document.getElementById('ou-wel-h')?.focus());
}

export default {
  id: 'accueil', scope: 'campaign', title: 'nav.accueil', icon: 'home', nav: false,
  render(ctx) {
    const { th, icon, esc } = ctx;
    const i = Math.max(0, Math.min(STEPS.length - 1, ctx.ui.step || 0));
    const step = STEPS[i];
    const last = i === STEPS.length - 1;
    const name = ctx.me?.displayName || '';
    return `<header class="view-h" data-key="head"><div><h1>${th('outils.wel.title', { campaign: ctx.campaign?.name || '' })}</h1><p>${th('outils.wel.intro', { name })}</p></div>
        <button type="button" class="btn ghost" data-a="ou-wel-skip">${th('outils.wel.skip')}</button></header>
      <ol class="ou-steps-bar" aria-label="${th('outils.wel.progress', { i: i + 1, n: STEPS.length })}" data-key="bar">${STEPS.map((s, j) => `<li data-key="sb-${s}" class="${j < i ? 'done' : j === i ? 'cur' : ''}"${j === i ? ' aria-current="step"' : ''}><button type="button" class="ou-stepdot" data-a="ou-wel-go" data-i="${j}" aria-label="${th('outils.wel.stepN', { n: j + 1, name: ctx.t('outils.wel.s.' + s) })}">${j < i ? icon('check') : j + 1}</button><span>${th('outils.wel.s.' + s)}</span></li>`).join('')}</ol>
      <section class="card ou-wel" aria-labelledby="ou-wel-h" data-key="step-${step}">
        <div class="card-h"><h2 id="ou-wel-h" tabindex="-1">${th('outils.wel.s.' + step)}${step === 'claude' ? ` <span class="pill line">${th('outils.wel.optional')}</span>` : ''}</h2><span class="small muted">${th('outils.wel.progress', { i: i + 1, n: STEPS.length })}</span></div>
        ${RENDER[step](ctx)}
        <div class="row between ou-wel-nav"><button type="button" class="btn ghost" data-a="ou-wel-prev"${i === 0 ? ' disabled' : ''}>${icon('chevl')}<span>${th('outils.wel.prev')}</span></button>
          ${last ? `<button type="button" class="btn primary" data-a="ou-wel-finish">${icon('check')}<span>${th('outils.wel.finish')}</span></button>` : `<button type="button" class="btn primary" data-a="ou-wel-next">${esc(ctx.t('outils.wel.next'))}${icon('chev')}</button>`}</div>
      </section>`;
  },
  actions: {
    'ou-wel-next': async (el, ctx) => {
      // étape 1 : un nom de personnage tapé mais pas encore créé l'est en passant (rien ne se perd avec « Suivant »)
      const f = document.querySelector('form[data-form="ou-wel-char"]');
      const name = String(f?.querySelector('[name="name"]')?.value || '').trim();
      if (f && name && !ctx.ui.charBusy) {
        const v = Object.fromEntries(new FormData(f).entries());
        await createChar(ctx, f, v);
      }
      goStep(ctx, (ctx.ui.step || 0) + 1);
    },
    'ou-wel-prev': (el, ctx) => goStep(ctx, (ctx.ui.step || 0) - 1),
    'ou-wel-go': (el, ctx) => goStep(ctx, Number(el.dataset.i) || 0),
    'ou-wel-skip': (el, ctx) => finish(ctx),
    'ou-wel-finish': (el, ctx) => finish(ctx),
    'ou-wel-full': (el, ctx) => newCharacterWizard(ctx, { onDone: () => goStep(ctx, 1) }),
    'ou-wel-active': (el, ctx) => { ctx.setCampaignPrefs({ activeCharacter: el.dataset.id }); ctx.toast(ctx.t('outils.wel.char.activated'), { type: 'ok' }); },
    'ou-wel-tpl': (el, ctx) => {
      const id = el.value;
      const d = normalize(ctx.cprefs?.dashboard);
      const prev = ctx.cprefs?.dashboard || null;
      // un tableau vide ou celui choisi ici même est remplacé ; sinon le modèle arrive dans une nouvelle page
      const mode = !d || ctx.ui.tpl || !activePage(d).widgets.length ? 'replace' : 'new';
      ctx.setCampaignPrefs({ dashboard: applyTemplate(d, id, mode) });
      ctx.pushUndo(ctx.t('dash.undo.template'), () => ctx.setCampaignPrefs({ dashboard: prev }));
      ctx.set({ tpl: id });
      ctx.toast(ctx.t('dash.tpl.applied', { name: ctx.t('dash.tpl.' + id) }), { type: 'ok' });
    },
    'liens-install': async (el, ctx) => {
      const e = installEvt;
      if (!e) { ctx.set({ installHow: true }); return; }
      installEvt = null;
      try {
        e.prompt();
        const choice = await e.userChoice;
        if (choice?.outcome === 'accepted') { installed = true; ctx.toast(ctx.t('liens.install.done'), { type: 'ok' }); }
      } catch (err) { ctx.set({ installHow: true }); }
      ctx.render();
    },
    'liens-install-how': (el, ctx) => ctx.set({ installHow: !ctx.ui.installHow }),
  },
  forms: {
    async 'ou-wel-char'(form, ctx, v) {
      const name = String(v.name || '').trim();
      if (!name) { form.querySelector('[name="name"]')?.focus(); ctx.toast(ctx.t('ui.required', { label: ctx.t('outils.wel.char.name') }), { type: 'warn' }); return; }
      await createChar(ctx, form, v);
    },
  },
};

/** Crée le personnage de l'étape 1 (bouton « Créer » ou « Suivant » avec un nom tapé). */
async function createChar(ctx, form, v) {
  const name = String(v.name || '').trim();
  const level = Math.min(20, Math.max(1, parseInt(v.level, 10) || 1));
  ctx.set({ charBusy: true });
  try {
    const c = await ctx.api.post(ctx.path('/characters'), { name, options: { class: v.cls, species: v.species, level }, shareGroup: 'status', shareGm: 'full' }, { queue: false });
    ctx.store.invalidate(ctx.path('/characters'));
    ctx.setCampaignPrefs({ activeCharacter: c.id });
    form.reset();
    ctx.toast(ctx.t('outils.wel.char.created', { name: c.name }), { type: 'ok' });
    ctx.play('ok');
  } finally { ctx.set({ charBusy: false }); }
}
