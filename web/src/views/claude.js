/* Assistant Claude dans l'appli (équipe Outils), onglet « Claude ».
   Modes : question libre, conseil de tour (mon personnage), règle, Mémoire (toute la base, sources citées en liens),
   mise au propre d'une dictée (réponse JSON → note à enregistrer), traduction d'une fiche, briefing du nouveau venu.
   Réponse en flux (POST …/ai?stream=1, lecture SSE par fetch + ReadableStream, bouton Arrêter). Historique en mémoire
   (par campagne, effaçable). IA indisponible → les deux voies : relier Claude (connecteur) ou mettre sa clé.
   3.1 (lot 7, IA6) : ouvert par le bouton Claude, l'assistant reçoit l'écran d'où il vient (#/…/claude?ecran=fiche&ref=…) :
   le client ne donne que la vue et l'identifiant ; le serveur en fait le résumé avec les droits du membre (aperçu :
   GET …/ai/screen). Les propositions de Claude (gestes sur son personnage) arrivent en cartes « Appliquer » : rien ne
   s'applique sans le geste du membre (runCommand, comme une commande tapée : moteur, serveur, « Annuler »). */
import { app } from '../core/app.js';
import { streamAI, aiErrorText, skel, dictate, canDictate, richMd } from './_outils.js';
import './_commande-ia.js'; // R23 (chantier J) : commande inconnue de la barre → Claude propose une commande
import { commandPreview, runCommand } from './_espace.js';
import { suggestionView } from './_commande-ia-logic.js';
import { ecranNettoye, extrairePropositions, MODES_ECRAN } from '../../../shared/ecran-claude.js';

export const MODES = ['ask', 'turn', 'rules', 'memory', 'cleanup', 'translate', 'briefing'];
const GUEST_MODES = ['ask', 'rules', 'memory', 'translate', 'briefing'];
const MODE_ICON = { ask: 'chat', turn: 'sword', rules: 'book', memory: 'scroll', cleanup: 'wand', translate: 'languages', briefing: 'sparkle' };
const EMPTY_OK = new Set(['briefing']);

// ------------------------------------------------------------ conversations (en mémoire, par campagne)
const convs = new Map();
/** Conversation de la campagne : { messages: [{ id, role, content, mode, … }], ctrl }. */
export function convOf(cid) {
  if (!convs.has(cid)) convs.set(cid, { messages: [], ctrl: null });
  return convs.get(cid);
}
let seq = 0;

/** Remplace [[entry:ID]] (sans libellé) par [[entry:ID|Titre]] quand le titre est connu (lecture par le cache). */
function withTitles(ctx, text) {
  const ids = Array.from(new Set(Array.from(String(text).matchAll(/\[\[entry:([A-Za-z0-9_-]{4,40})\]\]/g), (m) => m[1]))).slice(0, 12);
  let out = String(text);
  for (const id of ids) {
    const q = ctx.use(ctx.path(`/entries/${id}`), { ttl: 10 * 60 * 1000 });
    const title = q.data?.title ? String(q.data.title).replace(/[[\]|]/g, ' ').trim() : '';
    if (title) out = out.split(`[[entry:${id}]]`).join(`[[entry:${id}|${title}]]`);
  }
  return out;
}

/**
 * Envoie une demande à l'IA en flux et met à jour la conversation au fil de l'eau.
 * o : { mode, input, entryId, entryTitle } ; renvoie le message de réponse.
 */
export async function ask(ctx, { mode = 'ask', input = '', entryId = null, entryTitle = '' } = {}) {
  const conv = convOf(ctx.cid);
  if (conv.ctrl) return null;
  const history = conv.messages.filter((m) => m.content && !m.error && !m.streaming && m.mode !== 'cleanup').slice(-10).map((m) => ({ role: m.role, content: m.content }));
  const shown = input || (entryTitle ? ctx.t('outils.ai.translateOf', { title: entryTitle }) : ctx.t('outils.ai.mode.' + mode));
  conv.messages.push({ id: ++seq, role: 'user', content: shown, mode });
  const msg = { id: ++seq, role: 'assistant', content: '', mode, streaming: true };
  conv.messages.push(msg);
  conv.ctrl = new AbortController();
  app.render();
  try {
    const body = { mode, input: input || (EMPTY_OK.has(mode) ? '' : shown), history, lang: ctx.lang };
    if (mode === 'turn' && ctx.character?.id) body.characterId = ctx.character.id;
    if (entryId) body.entryId = entryId;
    // IA6 : l'écran d'où l'on vient (seulement lequel : le serveur le relit avec les droits du membre)
    if (ctx.ui?.screen && MODES_ECRAN.includes(mode)) body.screen = ctx.ui.screen;
    // le bloc des propositions ne s'affiche jamais, même pendant l'écriture
    const shownText = (full) => (mode === 'cleanup' ? full : extrairePropositions(full).texte);
    const { text, done } = await streamAI(ctx.path('/ai'), body, { signal: conv.ctrl.signal, onText: (full) => { msg.content = shownText(full); app.render(); } });
    msg.content = shownText(text);
    if (mode === 'cleanup') msg.json = done?.json || null;
    if (Array.isArray(done?.proposals) && done.proposals.length) msg.proposals = done.proposals.slice(0, 3).map((p) => ({ ...p, state: null }));
  } catch (e) {
    if (e?.name === 'AbortError') msg.stopped = true;
    else { msg.error = aiErrorText(e); if (e?.partial) msg.content = e.partial; if (e?.code === 'ai_unavailable') ctx.store.invalidate(ctx.path('/ai'), { exact: true }); }
  } finally {
    msg.streaming = false;
    conv.ctrl = null;
    app.render();
    ctx.announce(msg.error || (msg.stopped ? ctx.t('outils.ai.stopped') : ctx.t('outils.ai.answered')));
  }
  return msg;
}
export const stop = (cid) => { convOf(cid).ctrl?.abort(); };

/** Explication quand l'IA n'est pas disponible : les deux voies. */
export function unavailableHtml(ctx, compact = false) {
  const { th, esc, icon } = ctx;
  const go = (id) => esc(ctx.href({ cid: ctx.cid, view: 'settings', id }));
  return `<div class="ou-unavail" data-key="unavail"><p>${th('outils.ai.off.text')}</p>
    <div class="ou-ways">
      <div class="card inner ou-way" data-key="way-1"><h3>${icon('plug')}${th('outils.ai.off.way1')}</h3>${compact ? '' : `<p>${th('outils.ai.off.way1text')}</p>`}<a class="btn primary" href="${go('claude')}">${icon('spark')}<span>${th('outils.ai.off.way1go')}</span></a></div>
      <div class="card inner ou-way" data-key="way-2"><h3>${icon('key')}${th('outils.ai.off.way2')}</h3>${compact ? '' : `<p>${th('outils.ai.off.way2text')}</p>`}<a class="btn" href="${go('ia')}">${icon('key')}<span>${th('outils.ai.off.way2go')}</span></a></div>
    </div>${compact ? '' : `<p class="hint">${th('outils.ai.off.gm')}</p>`}</div>`;
}

function cleanupCard(ctx, m) {
  const { th, esc, icon } = ctx;
  const j = m.json;
  if (!j || typeof j !== 'object' || !j.body) return `<p class="bad">${th('outils.ai.cleanup.bad')}</p><div class="prose">${ctx.md(m.content)}</div>`;
  const vis = ['private', 'gm', 'group'].includes(ctx.prefs.defaultVisibility) ? ctx.prefs.defaultVisibility : 'private';
  const ents = Array.isArray(j.newEntities) ? j.newEntities.filter((x) => x && x.title).slice(0, 12) : [];
  return `<div class="ou-clean" data-key="cl-${m.id}"><h3>${esc(j.title || ctx.t('outils.ai.cleanup.untitled'))}</h3><div class="prose">${richMd(ctx, withTitles(ctx, j.body))}</div>
    <div class="row">${m.savedId ? `<span class="pill ok">${th('outils.ai.cleanup.saved', { vis: ctx.t('vis.' + (m.savedVis || vis)) })}</span>` : `<button type="button" class="btn primary sm" data-a="ou-ai-save" data-id="${m.id}">${icon('check')}<span>${th('outils.ai.cleanup.save', { vis: ctx.t('vis.' + vis) })}</span></button>`}</div>
    ${ents.length ? `<h4 class="ou-h4">${th('outils.ai.cleanup.entities')}</h4><ul class="list">${ents.map((x, i) => `<li data-key="ne-${m.id}-${i}"><span class="grow"><span class="t">${esc(x.title)}</span> <span class="s">${esc(ctx.t('outils.type.' + (x.type || 'note'), { n: 1 }))}</span></span>
      ${m.created?.[i] ? `<span class="pill ok">${th('outils.ai.cleanup.createdOne')}</span>` : `<button type="button" class="btn sm" data-a="ou-ai-entity" data-id="${m.id}" data-i="${i}">${icon('plus')}<span>${th('outils.ai.cleanup.create')}<span class="sr"> ${esc(x.title)}</span></span></button>`}</li>`).join('')}</ul>` : ''}</div>`;
}

function messageHtml(ctx, m) {
  const { th, esc, icon } = ctx;
  if (m.role === 'user') return `<div class="ou-msg me" data-key="m-${m.id}"><span class="sr">${th('outils.ai.you')}</span><div class="ou-bubble"><span class="pill line">${th('outils.ai.mode.' + m.mode)}</span> ${esc(m.content)}</div></div>`;
  let body;
  if (m.streaming && m.mode === 'cleanup') body = `<p class="muted">${th('outils.ai.cleanup.working')}</p>`;
  else if (m.mode === 'cleanup' && !m.streaming && !m.error && !m.stopped) body = cleanupCard(ctx, m);
  else body = m.content ? `<div class="prose">${richMd(ctx, m.streaming ? m.content : withTitles(ctx, m.content))}</div>` : (m.streaming ? `<p class="muted ou-typing">${th('outils.ai.thinking')}</p>` : '');
  const foot = m.streaming ? `<div class="row"><button type="button" class="btn sm danger" data-a="ou-ai-stop">${icon('stop')}<span>${th('outils.ai.stop')}</span></button><span class="small muted" role="status">${th('outils.ai.writing')}</span></div>`
    : `${m.error ? `<p class="bad" role="alert">${esc(m.error)}</p>` : ''}${m.stopped ? `<p class="small muted">${th('outils.ai.stoppedNote')}</p>` : ''}${m.content && m.mode !== 'cleanup' ? `<div class="row"><button type="button" class="btn sm ghost" data-a="ou-copy" data-text="${esc(m.content)}">${icon('copy')}<span>${th('outils.copy')}</span></button></div>` : ''}`;
  return `<div class="ou-msg ai${m.streaming ? ' live' : ''}" data-key="m-${m.id}"><span class="sr">${th('outils.ai.claude')}</span><div class="ou-bubble">${body}${m.streaming ? '' : proposalsHtml(ctx, m)}${foot}</div></div>`;
}

// ------------------------------------------------------------ IA6 : écran donné à Claude, cartes « Appliquer »
/** Contexte où la commande vise le personnage de la proposition (runCommand et l'aperçu lisent route.id). */
const ctxFor = (ctx, characterId) => ({ ...ctx, route: { ...ctx.route, id: characterId || ctx.route?.id } });
const screenKey = (ctx, s) => ctx.path(`/ai/screen?${new URLSearchParams({ view: s.view, ...(s.id ? { id: s.id } : {}) })}`);

function proposalsHtml(ctx, m) {
  const list = Array.isArray(m.proposals) ? m.proposals : [];
  if (!list.length) return '';
  const { th, esc, icon } = ctx;
  return `<div class="ia6-props" data-key="ia6-p-${m.id}"><p class="small muted">${th('ia6.props')}</p>${list.map((p, i) => {
    const v = suggestionView({ json: { command: p.command, preview: p.preview } }, (c) => commandPreview(ctxFor(ctx, p.characterId), c));
    const acts = p.state === 'applied' ? `<span class="pill ok" role="status">${icon('check')}${th('ia6.applied')}</span>`
      : p.state === 'skipped' ? `<span class="pill line" role="status">${th('ia6.skipped')}</span>`
        : `<button type="button" class="btn sm primary" data-a="ia6-apply" data-m="${m.id}" data-i="${i}"${p.state === 'busy' ? ' disabled aria-busy="true"' : ''} aria-label="${th('ia6.applyOf', { cmd: p.command })}">${icon('check')}<span>${th('ia6.apply')}</span></button>
          <button type="button" class="btn sm ghost" data-a="ia6-skip" data-m="${m.id}" data-i="${i}" aria-label="${th('ia6.skipOf', { cmd: p.command })}">${th('ia6.skip')}</button>`;
    return `<div class="ia6-card" data-key="ia6-c-${m.id}-${i}" data-state="${esc(p.state || 'waiting')}"><kbd class="ia6-cmd" lang="${esc(ctx.lang)}">${esc(p.command)}</kbd>${acts}${v.preview ? `<p class="small ${v.preview.warn ? 'warn' : 'muted'} ia6-prev">${esc(v.preview.text)}</p>` : ''}</div>`;
  }).join('')}</div>`;
}

/** Bandeau « Claude voit … » : aperçu de ce que le serveur lui donnera (résumé projeté), avec le texte exact. */
function screenHtml(ctx, mode) {
  const s = ctx.ui.screen;
  if (!s) return '';
  const { th, esc, icon } = ctx;
  const q = ctx.use(screenKey(ctx, s));
  const off = `<button type="button" class="btn sm ghost" data-a="ia6-screen-off" aria-label="${th('ia6.offLabel')}">${icon('x')}<span>${th('ia6.off')}</span></button>`;
  if (q.loading) return `<div class="ia6-screen" data-key="ia6-screen">${skel(1)}</div>`;
  const d = q.data?.screen;
  if (q.error || !d) return `<div class="ia6-screen" data-key="ia6-screen"><span class="ia6-what muted">${icon('eye')} ${th('ia6.none')}</span>${off}</div>`;
  const what = d.kind === 'combat' ? (d.label ? ctx.t('ia6.kind.combatNamed', { label: d.label }) : /state="none"/.test(d.text || '') ? ctx.t('ia6.kind.noCombat') : ctx.t('ia6.kind.combat')) : ctx.t(`ia6.kind.${d.kind}`, { label: d.label || '' });
  const note = !MODES_ECRAN.includes(mode) ? `<p class="small muted">${th('ia6.notMode')}</p>` : d.apply ? `<p class="small muted">${th('ia6.applyHint')}</p>` : '';
  return `<div class="ia6-screen" data-key="ia6-screen" data-kind="${esc(d.kind)}"><span class="ia6-what">${icon('eye')} <b>${th('ia6.sees', { what })}</b></span>${off}
    ${note}<details data-key="ia6-what"><summary>${th('ia6.what')}</summary><p class="small muted">${th('ia6.whatHint')}</p><pre class="ia6-pre" data-key="ia6-text">${esc(d.text || '')}</pre></details></div>`;
}

function translatePicker(ctx) {
  const { th, esc, icon } = ctx;
  const sel = ctx.ui.trEntry;
  if (sel) return `<div class="row ou-picked" data-key="tr-sel">${icon('note')}<b class="grow">${esc(sel.title)}</b><button type="button" class="btn sm ghost" data-a="ou-ai-tr-clear">${th('outils.ai.tr.change')}</button></div>`;
  const q = String(ctx.ui.trq || '').trim();
  let list = '';
  if (q.length >= 2) {
    const r = ctx.use(ctx.path(`/entries?q=${encodeURIComponent(q)}&limit=6`));
    if (r.loading) list = skel(2);
    else {
      const items = r.data?.items || [];
      list = items.length ? `<ul class="list ou-trlist">${items.map((e) => `<li data-key="tr-${esc(e.id)}"><button type="button" class="btn ghost block ou-pick" data-a="ou-ai-tr-pick" data-id="${esc(e.id)}" data-title="${esc(e.title)}"><span class="t">${esc(e.title)}</span> <span class="s">${esc(ctx.t('outils.type.' + e.type, { n: 1 }))}</span></button></li>`).join('')}</ul>` : `<p class="small muted">${th('outils.ai.tr.none')}</p>`;
    }
  }
  return `<div class="field" data-key="tr-pick"><label for="ou-trq">${th('outils.ai.tr.pick')}</label><input id="ou-trq" type="search" data-bind="trq" value="${esc(q)}" placeholder="${th('outils.ai.tr.ph')}" autocomplete="off" data-keep="1"></div>${list}<p class="hint">${th('outils.ai.tr.orText')}</p>`;
}

export default {
  id: 'claude', scope: 'campaign', title: 'nav.claude', icon: 'spark', nav: true, order: 60, roles: ['gm', 'player'],
  onEnter(ctx) {
    const m = ctx.route.params.get('mode');
    if (m && MODES.includes(m)) ctx.ui.mode = m;
    if (ctx.route.params.get('run') === '1') ctx.ui.autoRun = ctx.route.hash;
  },
  render(ctx) {
    const { th, icon } = ctx;
    const st = ctx.use(ctx.path('/ai'));
    const conv = convOf(ctx.cid);
    const guest = ctx.role === 'guest';
    const modes = guest ? GUEST_MODES : MODES;
    const mode = modes.includes(ctx.ui.mode) ? ctx.ui.mode : 'ask';
    const head = `<header class="view-h" data-key="head"><div><h1>${icon('spark')} ${th('outils.ai.title')}</h1><p>${th('outils.ai.intro')}</p></div>
      ${conv.messages.length ? `<button type="button" class="btn ghost" data-a="ou-ai-clear"${conv.ctrl ? ' disabled' : ''}>${icon('trash')}<span>${th('outils.ai.clear')}</span></button>` : ''}</header>`;
    if (st.loading) return `${head}<div class="card">${skel(3)}</div>`;
    const available = !!st.data?.available;
    if (!available) return `${head}<section class="card" data-key="off" aria-labelledby="ou-off-h"><div class="card-h"><h2 id="ou-off-h">${icon('plug')}${th('outils.ai.off.title')}</h2></div>${unavailableHtml(ctx)}</section>`;

    // lancement automatique (#/…/claude?mode=briefing&run=1)
    if (ctx.ui.autoRun && ctx.ui.autoRun === ctx.route.hash && !conv.ctrl) {
      ctx.ui.autoRun = null;
      setTimeout(() => ask(ctx, { mode }), 0);
    }
    // IA6 : écran d'où l'on vient (bouton Claude : ?ecran=…&ref=…), lu à chaque nouvelle adresse et dès le premier rendu
    // (onEnter passe après lui) ; arrivé autrement (onglet, lien), aucun écran ; « Retirer » vaut jusqu'à la suivante
    if (ctx.ui.screenHash !== ctx.route.hash) {
      ctx.ui.screenHash = ctx.route.hash;
      ctx.ui.screen = ecranNettoye({ view: ctx.route.params.get('ecran') || '', id: ctx.route.params.get('ref') || undefined });
    }
    const busy = !!conv.ctrl;
    const chips = `<div class="chips ou-modes" role="radiogroup" aria-label="${th('outils.ai.modes')}" data-key="modes">${modes.map((m) => `<label class="chip${m === mode ? ' on' : ''}"><input type="radio" class="sr" name="ou-mode" value="${m}" data-a="ou-ai-mode"${m === mode ? ' checked' : ''}>${icon(MODE_ICON[m])}<span>${th('outils.ai.mode.' + m)}</span></label>`).join('')}</div>`;
    const hint = `<p class="hint" data-key="mode-hint">${th('outils.ai.hint.' + mode)}${mode === 'turn' ? ' ' + (ctx.character ? th('outils.ai.turnWith', { name: ctx.character.name }) : th('outils.ai.turnNone')) : ''}${mode === 'turn' && !ctx.prefs.aiRpLines ? ' ' + th('outils.ai.noRp') : ''}</p>`;
    const log = conv.messages.length
      ? `<div class="ou-log" aria-live="polite" aria-busy="${busy}" data-key="log">${conv.messages.map((m) => messageHtml(ctx, m)).join('')}</div>`
      : `<div class="card empty ou-empty" data-key="empty"><p>${th('outils.ai.empty')}</p><p class="hint">${th('outils.ai.src.' + (st.data?.source || 'user'))}</p></div>`;
    const dict = ctx.prefs.dictation && canDictate();
    const composer = `<form class="card ou-composer" data-form="ou-ai-send" data-key="composer" novalidate>
      ${mode === 'translate' ? translatePicker(ctx) : ''}
      <label class="sr" for="ou-ai-input">${th('outils.ai.inputLabel')}</label>
      <textarea id="ou-ai-input" name="input" rows="${mode === 'cleanup' ? 5 : 2}" maxlength="20000" data-keep="1" data-keys="composer" placeholder="${th('outils.ai.ph.' + mode)}"></textarea>
      <div class="row between"><span class="hint">${th('outils.ai.enter')}</span><span class="row nowrap">
        ${dict ? `<button type="button" class="iconbtn bordered${ctx.ui.listening ? ' on' : ''}" data-a="ou-ai-mic" aria-pressed="${!!ctx.ui.listening}" aria-label="${th(ctx.ui.listening ? 'outils.ai.micStop' : 'outils.ai.mic')}" title="${th(ctx.ui.listening ? 'outils.ai.micStop' : 'outils.ai.mic')}">${icon('mic')}</button>` : ''}
        <button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${icon('send')}<span>${th('outils.ai.send')}</span></button></span></div></form>`;
    return `${head}${screenHtml(ctx, mode)}${chips}${hint}${log}${composer}<p class="small muted ou-ai-foot" data-key="foot">${th('outils.ai.foot')}</p>`;
  },
  keys: {
    composer(ev, el) {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { el.form?.requestSubmit(); return true; }
      return false;
    },
  },
  actions: {
    'ou-ai-mode': (el, ctx) => { ctx.set({ mode: el.value }); document.getElementById('ou-ai-input')?.focus(); },
    'ou-ai-stop': (el, ctx) => stop(ctx.cid),
    // IA6 : cartes « Appliquer » : la commande passe par le même chemin qu'une commande tapée (moteur, serveur, Annuler)
    'ia6-apply': async (el, ctx) => {
      const m = convOf(ctx.cid).messages.find((x) => x.id === Number(el.dataset.m));
      const p = m?.proposals?.[Number(el.dataset.i)];
      if (!p || p.state) return;
      p.state = 'busy'; ctx.render();
      let ok = false;
      try { ok = await runCommand(ctxFor(app.ctx(), p.characterId), p.command); } finally {
        p.state = ok ? 'applied' : null;
        if (ok && ctx.ui.screen) ctx.store.invalidate(screenKey(ctx, ctx.ui.screen), { exact: true });
        app.render();
      }
    },
    'ia6-skip': (el, ctx) => {
      const p = convOf(ctx.cid).messages.find((x) => x.id === Number(el.dataset.m))?.proposals?.[Number(el.dataset.i)];
      if (p && !p.state) { p.state = 'skipped'; ctx.render(); }
    },
    'ia6-screen-off': (el, ctx) => ctx.set({ screen: null }),
    'ou-ai-clear': (el, ctx) => {
      const conv = convOf(ctx.cid);
      if (conv.ctrl) return;
      const prev = conv.messages.slice();
      conv.messages = [];
      ctx.pushUndo(ctx.t('outils.ai.undoClear'), () => { convOf(ctx.cid).messages = prev; app.render(); });
      ctx.toast(ctx.t('outils.ai.cleared'), { action: { label: ctx.t('undo.short'), run: () => { convOf(ctx.cid).messages = prev; app.render(); } } });
      ctx.render();
    },
    'ou-ai-tr-pick': (el, ctx) => ctx.set({ trEntry: { id: el.dataset.id, title: el.dataset.title } }),
    'ou-ai-tr-clear': (el, ctx) => ctx.set({ trEntry: null }),
    'ou-ai-mic': (el, ctx) => {
      if (ctx.ui.stopMic) { ctx.ui.stopMic(); ctx.set({ stopMic: null, listening: false }); return; }
      const stopFn = dictate(document.getElementById('ou-ai-input'), ctx.lang, () => ctx.set({ stopMic: null, listening: false }));
      if (stopFn) ctx.set({ stopMic: stopFn, listening: true }); else ctx.toast(ctx.t('outils.dictationNone'), { type: 'warn' });
    },
    'ou-ai-save': async (el, ctx) => {
      const m = convOf(ctx.cid).messages.find((x) => x.id === Number(el.dataset.id));
      if (!m?.json) return;
      const visibility = ['private', 'gm', 'group'].includes(ctx.prefs.defaultVisibility) ? ctx.prefs.defaultVisibility : 'private';
      const res = await ctx.api.post(ctx.path('/entries'), { type: 'note', title: String(m.json.title || ctx.t('outils.ai.cleanup.untitled')).slice(0, 200), body: String(m.json.body || ''), visibility }, { label: 'note' });
      m.savedId = res.id || 'queued'; m.savedVis = visibility;
      ctx.store.invalidate(ctx.path('/entries'));
      ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('outils.ai.cleanup.savedToast', { vis: ctx.t('vis.' + visibility) }), { type: res.queued ? 'warn' : 'ok' });
      ctx.render();
    },
    'ou-ai-entity': async (el, ctx) => {
      const m = convOf(ctx.cid).messages.find((x) => x.id === Number(el.dataset.id));
      const x = m?.json?.newEntities?.[Number(el.dataset.i)];
      if (!x) return;
      const type = ['npc', 'place', 'faction', 'item', 'quest', 'creature'].includes(x.type) ? x.type : 'note';
      await ctx.api.post(ctx.path('/entries'), { type, title: String(x.title).slice(0, 200), visibility: 'private' }, { label: 'note' });
      m.created = { ...(m.created || {}), [el.dataset.i]: true };
      ctx.store.invalidate(ctx.path('/entries'));
      ctx.toast(ctx.t('outils.ai.cleanup.createdToast', { title: x.title }), { type: 'ok' });
      ctx.render();
    },
  },
  forms: {
    'ou-ai-send': async (form, ctx, v) => {
      const mode = ctx.ui.mode && MODES.includes(ctx.ui.mode) ? ctx.ui.mode : 'ask';
      const input = String(v.input || '').trim();
      const entry = mode === 'translate' ? ctx.ui.trEntry : null;
      if (!input && !entry && !EMPTY_OK.has(mode)) { form.querySelector('textarea')?.focus(); ctx.toast(ctx.t('outils.ai.emptyInput'), { type: 'warn' }); return; }
      if (ctx.ui.stopMic) { ctx.ui.stopMic(); ctx.ui.stopMic = null; ctx.ui.listening = false; }
      const ta = form.querySelector('textarea');
      if (ta) ta.value = '';
      const p = ask(ctx, { mode, input, entryId: entry?.id || null, entryTitle: entry?.title || '' });
      if (entry) ctx.ui.trEntry = null;
      requestAnimationFrame(() => document.querySelector('.ou-log .ou-msg:last-child')?.scrollIntoView({ block: 'nearest' }));
      await p;
      document.getElementById('ou-ai-input')?.focus({ preventScroll: true });
    },
  },
};
