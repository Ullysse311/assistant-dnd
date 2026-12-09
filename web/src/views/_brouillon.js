/* « Brouillon avec Claude » (3.2, lot 10, MJ3) : le plan de la prochaine session proposé par Claude, en scènes.
   - Le bouton (liste des plans, MJ seulement) est grisé avec sa raison quand l'IA n'est pas là (pas de clé, module
     « Claude » éteint) ; il ouvre une feuille qui dit d'abord ce que Claude lira (GET …/plan-draft, lu par le serveur
     avec les droits du MJ), puis la consigne facultative.
   - « Proposer un plan » : POST …/ai { mode: 'plan' } ; le client n'envoie QUE la consigne et la langue ; le serveur
     relit la matière (services/brouillon.js) et vérifie la réponse (liens seulement vers les fiches données).
   - Rien n'est créé avant « Garder » (POST …/scenes, la route ordinaire) ; « Autre proposition » redemande ;
     « Annuler » ferme sans rien garder. */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { isGm, skelLines } from './_mj.js';
import { planKey, planHref, refreshScenes } from './_scenes-ui.js';

/** @type {null | { s: any, ctx: any, brief: string, step: 'ask'|'wait'|'show'|'bad'|'err', resume: any, draft: any, error: string, title: string }} */
let cur = null;

/** Raison pour laquelle le brouillon n'est pas possible (clé de traduction), ou '' ; null tant que l'état de l'IA se lit. */
export function draftBlocked(ai) {
  if (!ai) return null;
  if (ai.off) return 'brd.off';
  return ai.available ? '' : 'brd.noKey';
}

/** Bouton « Brouillon avec Claude » et, s'il est grisé, sa raison (à placer sous l'en-tête). */
export function draftButton(ctx) {
  if (!isGm(ctx)) return { btn: '', why: '' };
  const ai = ctx.use(ctx.path('/ai'));
  const why = draftBlocked(ai.data);
  const btn = `<button type="button" class="btn" data-a="brd-open"${why !== '' ? ' disabled' : ''}${why ? ' aria-describedby="brd-why"' : ''}>${icon('spark')}<span>${th('brd.open')}</span></button>`;
  return { btn, why: why ? `<p class="small muted brd-why" id="brd-why" data-key="brd-why">${icon('question')} ${th(why)}</p>` : '' };
}

const readsHtml = (r) => {
  if (!r) return `<div aria-busy="true">${skelLines(3)}</div>`;
  const li = (ic, txt, titles = []) => `<li>${icon(ic)}<span>${txt}${titles.length ? ` <span class="muted">(${titles.map(esc).join(', ')})</span>` : ''}</span></li>`;
  return `<ul class="brd-reads" data-key="reads">
    ${li('book', r.recap ? (r.recap.hasText ? th('brd.recap', { title: r.recap.title }) : th('brd.recapEmpty', { title: r.recap.title })) : th('brd.noRecap'))}
    ${li('quest', th('brd.quests', { n: r.quests.n }), r.quests.titles)}
    ${li('search', th('brd.clues', { n: r.clues.n }), r.clues.titles)}
    ${li('mjLogbook', th('brd.marks', { n: r.marks.n }))}
    ${r.alerts.length ? li('mjSpot', th('brd.alerts', { n: r.alerts.length }), r.alerts) : ''}
  </ul>`;
};

const acts = (...bs) => `<div class="row wrap brd-acts" data-key="acts">${bs.join('')}</div>`;
const cancelBtn = () => `<button type="button" class="btn ghost" data-a="brd-cancel">${th('brd.cancel')}</button>`;
const againBtn = () => `<button type="button" class="btn" data-a="brd-again">${icon('spark')}<span>${th('brd.again')}</span></button>`;

function sceneHtml(d, s, i) {
  const chip = (id, ic) => (d.refs[id] ? `<span class="chip">${icon(ic)}${esc(d.refs[id].title)}</span>` : '');
  const refs = [s.place ? chip(s.place, 'map') : '', ...s.npcs.map((id) => chip(id, 'user')), ...s.clues.map((id) => chip(id, 'search'))].join('');
  return `<li class="card inner brd-scene" data-key="bs-${i}">
    <div class="row between nowrap"><b class="brd-st"><span class="num">${i + 1}.</span> ${esc(s.title)}</b>${s.minutes ? `<span class="small muted num">${th('brd.min', { n: s.minutes })}</span>` : ''}</div>
    ${s.hook ? `<p class="small">${esc(s.hook)}</p>` : ''}
    ${refs ? `<div class="sc-refs">${refs}</div>` : ''}
    ${s.notes ? `<details class="brd-notes"><summary class="small">${th('brd.notes')}</summary><p class="small brd-pre">${esc(s.notes)}</p></details>` : ''}
  </li>`;
}

function body(c) {
  const head = `<p class="small">${th('brd.reads')}</p>${readsHtml(c.resume)}`;
  if (c.step === 'ask') {
    return `<div class="brd stack tight" data-key="brd">${head}
      <label class="field" data-key="brief"><span>${th('brd.brief')}</span><textarea name="brd-brief" rows="2" maxlength="600" placeholder="${th('brd.briefPh')}">${esc(c.brief)}</textarea></label>
      <p class="hint small">${icon('lock')} ${th('brd.nothing')}</p>
      ${acts(`<button type="button" class="btn primary" data-a="brd-go">${icon('spark')}<span>${th('brd.go')}</span></button>`, cancelBtn())}</div>`;
  }
  if (c.step === 'wait') {
    return `<div class="brd stack tight" data-key="brd"><p class="brd-wait" role="status" data-key="wait">${icon('spark')} ${th('brd.wait')}</p><div class="card inner" aria-busy="true">${skelLines(3)}</div>${acts(cancelBtn())}</div>`;
  }
  if (c.step === 'bad' || c.step === 'err') {
    return `<div class="brd stack tight" data-key="brd"><p class="bad" role="alert" data-key="bad">${c.step === 'bad' ? th('brd.bad') : esc(c.error)}</p>${acts(againBtn(), cancelBtn())}</div>`;
  }
  const d = c.draft;
  return `<div class="brd stack tight" data-key="brd">
    <p class="banner small brd-ai" data-key="ai">${icon('spark')}<span class="grow">${th('brd.ai')}</span></p>
    <label class="field" data-key="title"><span>${th('brd.planTitle')}</span><input name="brd-title" maxlength="120" value="${esc(c.title)}"></label>
    <h3 class="mj-sub" data-key="sh">${th('brd.scenesN', { n: d.scenes.length })}</h3>
    <ol class="brd-scenes" data-key="scenes">${d.scenes.map((s, i) => sceneHtml(d, s, i)).join('')}</ol>
    ${d.clues.length ? `<p class="small" data-key="clues">${icon('search')} ${th('brd.planClues')} ${d.clues.map((id) => esc(d.refs[id]?.title || '')).filter(Boolean).join(', ')}</p>` : ''}
    <p class="hint small">${icon('lock')} ${th('brd.nothing')}</p>
    ${acts(`<button type="button" class="btn primary" data-a="brd-keep">${icon('check')}<span>${th('brd.keep')}</span></button>`, againBtn(), cancelBtn())}</div>`;
}

const paint = (c) => { if (cur === c) c.s.setBody(body(c)); };

/** Ouvre la feuille : « Claude lira… » (relu par le serveur), puis la consigne. */
export async function openDraft(ctx) {
  const s = sheet({ title: `${icon('spark')} ${esc(t('brd.title'))}`, body: '', wide: true, cls: 'brd-sheet', onClose: () => { if (cur?.s === s) cur = null; } });
  const c = { s, ctx, brief: '', step: /** @type {'ask'} */ ('ask'), resume: null, draft: null, error: '', title: '' };
  cur = c;
  paint(c);
  try { c.resume = await api.get(ctx.path('/plan-draft')); } catch (e) { c.step = 'err'; c.error = e.message; }
  paint(c);
  return s;
}

async function ask(c) {
  c.step = 'wait';
  paint(c);
  try {
    const r = await c.ctx.api.post(c.ctx.path('/ai'), { mode: 'plan', input: c.brief, lang: c.ctx.lang }, { queue: false, label: 'ai' });
    if (cur !== c) return;
    if (r?.json?.scenes?.length) { c.draft = r.json; c.title = r.json.title || t('brd.defTitle'); c.step = 'show'; } else c.step = 'bad';
  } catch (e) {
    c.step = 'err';
    c.error = e.code === 'ai_unavailable' ? t('brd.noKey') : e.message;
  }
  paint(c);
  c.s.el.querySelector(c.step === 'show' ? '[name="brd-title"]' : '[data-a="brd-again"]')?.focus({ preventScroll: true });
  c.ctx.announce?.(c.step === 'show' ? t('brd.scenesN', { n: c.draft.scenes.length }) : t('brd.bad'));
}

registerGlobalActions({
  'brd-open': (el, ctx) => openDraft(ctx),
  'brd-cancel': () => { cur?.s.close(null); },
  'brd-go': async () => {
    const c = cur;
    if (!c) return;
    c.brief = (c.s.el.querySelector('[name="brd-brief"]')?.value || '').trim().slice(0, 600);
    await ask(c);
  },
  'brd-again': async () => { const c = cur; if (c) await ask(c); },
  'brd-keep': async (el) => {
    const c = cur;
    if (!c?.draft) return;
    const ctx = c.ctx;
    const title = (c.s.el.querySelector('[name="brd-title"]')?.value || '').trim() || t('brd.defTitle');
    el.disabled = true;
    try {
      // « Garder » : la seule création, par la route ordinaire des plans (moi seul ; le MJ le relit et le complète)
      const r = await ctx.api.post(ctx.path('/scenes'), { title, scenes: c.draft.scenes, clues: c.draft.clues }, { queue: false, label: 'scenes' });
      ctx.store.set(planKey(ctx, r.id), r);
      refreshScenes(ctx);
      c.s.close(true);
      ctx.toast(t('brd.kept', { title: r.title }), { type: 'ok' });
      ctx.go(planHref(ctx, r.id));
    } catch (e) {
      if (el.isConnected) el.disabled = false;
      ctx.toast(e.message, { type: 'error' });
    }
  },
});
