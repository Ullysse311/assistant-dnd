/* Accueil d'un nouveau joueur (équipe Outils) : en deux minutes, langue, personnage, tableau de bord, thème,
   visibilité par défaut, Claude (facultatif) et « briefing du nouveau venu ». Montré au premier passage dans la
   campagne (juste après l'invitation) ; le drapeau `welcomed` des préférences de campagne le marque comme vu.
   Accessible ensuite depuis les réglages (« Revoir l'accueil ») : #/c/<cid>/accueil. */
import { themePicker, langSeg } from './_shared.js';
import { views } from '../core/app.js';
import { TEMPLATES, normalize, applyTemplate, activePage, templatePreview } from '../core/dashboard.js';
import { CLASSES, SPECIES } from '../../../shared/rules/classes.js';
import { onRoute, route as currentRoute, go, href } from '../core/router.js';
import { api } from '../core/api.js';
import { campaignPrefs } from '../core/prefs.js';
import { getMe } from '../core/prefs.js';
import { toast } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { copyBtn, skel } from './_outils.js';

const STEPS = ['lang', 'character', 'dashboard', 'theme', 'privacy', 'claude', 'briefing'];

// ------------------------------------------------------------ premier passage
// Arrivée dans une campagne juste après une invitation : on ouvre l'accueil (sauf s'il a déjà été vu).
// En mode démo (?mock=1, faux serveur des tests des écrans de base), on le propose seulement par un message.
let prevRoute = currentRoute();
onRoute((r) => {
  const from = prevRoute;
  prevRoute = r;
  if (from?.name !== 'invite' || r.name !== 'campaign' || r.view !== 'dashboard' || !getMe()) return;
  if (campaignPrefs(r.cid)?.welcomed) return;
  const target = href({ cid: r.cid, view: 'accueil' });
  if (api.mock.enabled) {
    setTimeout(() => toast(t('outils.wel.offer'), { action: { label: t('outils.wel.start'), run: () => go(target) }, ms: 9000 }), 400);
    return;
  }
  setTimeout(() => go(target, { replace: true }), 0);
});

const termOf = (ctx, o) => ctx.termText(o.en, o.fr);

function stepLang(ctx) {
  return `<p>${ctx.th('outils.wel.lang.text')}</p>${langSeg()}<p class="hint">${ctx.th('outils.wel.lang.hint')}</p>`;
}

function stepCharacter(ctx) {
  const { th, esc, icon } = ctx;
  if (ctx.role === 'guest') return `<p>${th('outils.wel.char.guest')}</p>`;
  const q = ctx.use(ctx.path('/characters'));
  if (q.loading) return skel(2);
  const mine = (q.data?.items || []).filter((c) => c.mine && c.status === 'active');
  const list = mine.length ? `<ul class="list" data-key="wel-chars">${mine.map((c) => `<li data-key="wc-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}</span><br><span class="s">${esc((c.classes || []).map((x) => { const k = CLASSES[x.id]; return `${k ? termOf(ctx, k) : x.id} ${x.level}`; }).join(' / '))}</span></span>
      ${ctx.character?.id === c.id ? `<span class="pill ok">${th('outils.wel.char.active')}</span>` : `<button type="button" class="btn sm" data-a="ou-wel-active" data-id="${esc(c.id)}">${th('outils.wel.char.choose')}</button>`}</li>`).join('')}</ul>` : '';
  const fiche = views.has('fiche') ? `<a class="btn${mine.length ? '' : ' primary'}" href="${esc(ctx.href({ cid: ctx.cid, view: 'fiche', params: { new: '1' } }))}">${icon('edit')}<span>${th('outils.wel.char.full')}</span></a>` : '';
  const quick = `<form class="form" data-form="ou-wel-char" data-key="wel-cform" novalidate>
      <div class="field"><label for="ou-wc-name">${th('outils.wel.char.name')}</label><input id="ou-wc-name" name="name" required maxlength="80" autocomplete="off" data-keep="1"></div>
      <div class="field"><label for="ou-wc-class">${th('outils.wel.char.class')}</label><select id="ou-wc-class" name="cls">${Object.values(CLASSES).map((c) => `<option value="${c.id}">${esc(termOf(ctx, c))}</option>`).join('')}</select></div>
      <div class="field"><label for="ou-wc-species">${th('outils.wel.char.species')}</label><select id="ou-wc-species" name="species">${Object.values(SPECIES).map((s) => `<option value="${s.id}">${esc(termOf(ctx, s))}</option>`).join('')}</select></div>
      <div class="field"><label for="ou-wc-level">${th('outils.wel.char.level')}</label><input id="ou-wc-level" name="level" type="number" min="1" max="20" value="1" inputmode="numeric" data-keep="1"></div>
      <div class="row full"><button type="submit" class="btn${mine.length ? '' : ' primary'}"${ctx.ui.charBusy ? ' disabled aria-busy="true"' : ''}>${icon('plus')}<span>${th('outils.wel.char.create')}</span></button></div></form>`;
  return `<p>${th(mine.length ? 'outils.wel.char.have' : 'outils.wel.char.text')}</p>${list}
    ${fiche ? `<div class="row">${fiche}</div><p class="hint">${th('outils.wel.char.orQuick')}</p>` : ''}
    ${mine.length ? `<details class="ou-details" data-key="wel-more"><summary>${th('outils.wel.char.another')}</summary>${quick}</details>` : quick}
    <p class="hint">${th('outils.wel.char.share')}</p>`;
}

function stepDashboard(ctx) {
  const { th, icon } = ctx;
  const d = normalize(ctx.cprefs?.dashboard);
  const chosen = ctx.ui.tpl || null;
  const list = TEMPLATES.filter((x) => !x.roles || x.roles.includes(ctx.role));
  return `<p>${th('outils.wel.dash.text')}</p>
    <div class="ou-tpls" role="radiogroup" aria-label="${th('outils.wel.dash.label')}">${list.map((x) => `<label class="card ou-tpl" data-key="wt-${x.id}"><input type="radio" name="ou-tpl" value="${x.id}" data-a="ou-wel-tpl"${chosen === x.id ? ' checked' : ''}>
      <b>${icon(x.icon)}${th('dash.tpl.' + x.id)}</b><span>${th('dash.tpl.' + x.id + '.desc')}</span>${templatePreview(x)}</label>`).join('')}</div>
    <p class="hint">${d ? th('outils.wel.dash.has', { name: activePage(d)?.name || '' }) : th('outils.wel.dash.hint')}</p>`;
}

function stepTheme(ctx) {
  return `<p>${ctx.th('outils.wel.theme.text')}</p>${themePicker({ value: ctx.prefs.theme || 'auto', compact: true })}`;
}

function stepPrivacy(ctx) {
  const { th } = ctx;
  const v = ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private';
  return `<p>${th('outils.wel.priv.text')}</p>
    <span class="seg" role="radiogroup" aria-label="${th('settings.notes')}">${['private', 'group'].map((x) => `<label><input type="radio" name="defaultVisibility" value="${x}" data-a="set-pref" data-k="defaultVisibility"${v === x ? ' checked' : ''}><span>${th('vis.' + x)}</span></label>`).join('')}</span>
    <ul class="ou-ul ou-vis-list"><li>${th('outils.vis.private')}</li><li>${th('outils.vis.gm')}</li><li>${th('outils.vis.group')}</li></ul>
    <p class="hint">${th('outils.wel.priv.hint')}</p>`;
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
    <a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'claude' }))}">${icon('spark')}<span>${th('outils.wel.claude.steps')}</span></a>`;
}

function stepBriefing(ctx) {
  const { th, esc, icon } = ctx;
  const ai = ctx.use(ctx.path('/ai'));
  const available = !!ai.data?.available;
  let body = '';
  if (ai.loading) body = skel(2);
  else if (available && views.has('claude')) {
    body = `<p>${th('outils.wel.brief.ai')}</p><a class="btn primary" href="${esc(ctx.href({ cid: ctx.cid, view: 'claude', params: { mode: 'briefing', run: '1' } }))}">${icon('sparkle')}<span>${th('outils.wel.brief.go')}</span></a>`;
  } else {
    const s = ctx.use(ctx.path('/entries?type=session&visibility=group&limit=3&full=1&sort=created'));
    if (s.loading) body = skel(3);
    else {
      const items = s.data?.items || [];
      body = items.length ? `<p>${th('outils.wel.brief.last')}</p><div class="stack tight">${items.map((e) => `<article class="card inner" data-key="wb-${esc(e.id)}"><h3>${esc(e.title)}</h3>${e.data?.date ? `<p class="small muted">${esc(ctx.fmtDate(e.data.date, 'medium'))}</p>` : ''}<div class="prose">${ctx.md(String(e.data?.recap || e.body || e.excerpt || '').slice(0, 900))}</div></article>`).join('')}</div>`
        : `<p class="muted">${th('outils.wel.brief.none')}</p>`;
    }
  }
  return body;
}

const RENDER = { lang: stepLang, character: stepCharacter, dashboard: stepDashboard, theme: stepTheme, privacy: stepPrivacy, claude: stepClaude, briefing: stepBriefing };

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
    'ou-wel-next': (el, ctx) => goStep(ctx, (ctx.ui.step || 0) + 1),
    'ou-wel-prev': (el, ctx) => goStep(ctx, (ctx.ui.step || 0) - 1),
    'ou-wel-go': (el, ctx) => goStep(ctx, Number(el.dataset.i) || 0),
    'ou-wel-skip': (el, ctx) => finish(ctx),
    'ou-wel-finish': (el, ctx) => finish(ctx),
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
  },
  forms: {
    async 'ou-wel-char'(form, ctx, v) {
      const name = String(v.name || '').trim();
      if (!name) { form.querySelector('[name="name"]')?.focus(); ctx.toast(ctx.t('ui.required', { label: ctx.t('outils.wel.char.name') }), { type: 'warn' }); return; }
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
    },
  },
};
