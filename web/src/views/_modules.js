/* Modules activables et vocabulaire de la campagne (2.6, chantier A14) : section « Modules » des réglages (MJ), page
   « module désactivé » (adresse d'un écran éteint) et action globale de réactivation. La logique est dans
   shared/modules.js, l'état de la campagne affichée dans core/modules.js ; le serveur valide le réglage et refuse de
   toute façon un module éteint (server/lib/modules.js).
   - Préréglages « Campagne classique » (sans les outils West Marches), « West Marches » (les rallume), « Tout ».
   - Une case par module, enregistrée tout de suite, annulable (bouton « Annuler » du message, Ctrl+Z). Un module enfant
     (équité, dîme, marchand) est grisé quand son parent est éteint : il garde son propre choix.
   - Vocabulaire : un mot par langue (français et anglais), vide = mot de l'appli. */
import { MODULES, moduleById, offModules, offList, toggleOff, applyPreset, presetsOf, PRESETS, VOCAB_KEYS, VOCAB_LANGS, VOCAB_DEFAULTS, VOCAB_MAX, cleanVocab, cleanWord, moduleOfView, offCause } from '../../../shared/modules.js';
import { hooks } from '../core/shell.js';
import { registerGlobalActions } from '../core/actions.js';
import { currentOff } from '../core/modules.js';

// comme la section des réglages (un administrateur joueur n'y touche pas d'ici) ; 4.0 (table-joueurs) : ou l'organisateur
// d'une campagne tenue par les joueurs
const isGm = (ctx) => ctx.role === 'gm' || (ctx.role === 'player' && !!ctx.campaign?.tenue?.organise);
const settingsHref = (ctx) => ctx.href({ cid: ctx.cid, view: 'settings', id: 'modules' });

/** Enregistre la liste des modules éteints (et propose d'annuler). */
async function saveOff(ctx, off, { toast, undoLabel } = {}) {
  const before = offList(ctx.campaign?.settings);
  const res = await ctx.api.patch(ctx.path(''), { settings: { modules: { off } } }, { queue: false });
  ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
  ctx.store.invalidate('/api/campaigns', { exact: true });
  if (toast) ctx.toast(toast, { type: 'ok' });
  if (undoLabel) {
    const key = ctx.path('');
    ctx.pushUndo(undoLabel, async () => {
      const r = await ctx.api.patch(key, { settings: { modules: { off: before } } }, { queue: false });
      if (r?.settings) ctx.store.set(key, r);
      ctx.store.invalidate('/api/campaigns', { exact: true });
    });
  }
  return res;
}

const modName = (ctx, id) => ctx.t('mod.' + id);

// ------------------------------------------------------------ section des réglages
function moduleRow(ctx, m, off, eff) {
  const { th, esc } = ctx;
  const own = !off.includes(m.id);
  const parentOff = m.parent && eff.has(m.parent);
  const note = parentOff ? th('mod.needs', { name: modName(ctx, m.parent) }) : th('mod.' + m.id + '.d');
  return `<li data-key="mod-${m.id}" class="mod-row${eff.has(m.id) ? ' off' : ''}${m.parent ? ' child' : ''}"><label class="check">
    <input type="checkbox" data-a="mod-toggle" data-id="${m.id}"${own ? ' checked' : ''}${parentOff ? ' disabled' : ''}>
    <span>${esc(modName(ctx, m.id))}<small>${note}</small></span></label></li>`;
}

function vocabForm(ctx) {
  const { th, t, esc, icon } = ctx;
  const st = ctx.campaign?.settings || {};
  const voc = st.vocab || {};
  const langName = { fr: t('lang.fr'), en: t('lang.en') };
  const rows = VOCAB_KEYS.map((k) => {
    const cells = VOCAB_LANGS.map((L) => {
      const id = `mod-v-${k}-${L}`;
      // indication : le mot de l'appli dans la langue de l'interface seulement (pas de français chez qui joue en
      // anglais) ; la guilde se replie sur son nom, commun aux deux langues
      const own = cleanWord(k === 'guild' ? st.guildName : '');
      const def = own || (L === (ctx.lang === 'en' ? 'en' : 'fr') ? VOCAB_DEFAULTS[L][k] : '');
      return `<div class="field"><label for="${id}">${esc(langName[L])}</label><input id="${id}" name="${L}-${k}" value="${esc(voc[L]?.[k] || '')}" maxlength="${VOCAB_MAX}" ${def ? ` placeholder="${esc(def)}"` : ''} lang="${L}" autocomplete="off"></div>`;
    }).join('');
    return `<fieldset class="field mod-voc-row" data-key="voc-${k}"><legend>${th('mod.voc.' + k)}</legend><div class="mod-voc-pair">${cells}</div><p class="hint">${th('mod.voc.' + k + '.h')}</p></fieldset>`;
  }).join('');
  const any = Object.keys(voc).length > 0;
  return `<form class="stack tight" data-form="mod-vocab" data-key="f-vocab" novalidate>
      <p class="hint">${th('mod.voc.hint')}</p>${rows}
      <div class="row"><button type="submit" class="btn primary">${icon('check')}<span>${th('mod.voc.save')}</span></button>
      ${any ? `<button type="button" class="btn ghost" data-a="mod-vocab-reset">${icon('undo')}<span>${th('mod.voc.reset')}</span></button>` : ''}</div></form>`;
}

export function modulesSection(ctx) {
  const { th, icon } = ctx;
  const st = ctx.campaign?.settings || {};
  const off = offList(st);
  const eff = offModules(st);
  const cur = new Set(presetsOf(off));
  const presets = `<div class="mod-presets" role="group" aria-label="${th('mod.presets')}">${PRESETS.map((p) => `<button type="button" class="btn mod-preset${cur.has(p) ? ' on' : ''}" data-a="mod-preset" data-p="${p}" aria-pressed="${cur.has(p)}" data-key="pre-${p}">
      <span class="mod-preset-t">${icon(p === 'classic' ? 'castle' : p === 'wm' ? 'map' : p === 'joueurs' ? 'users' : 'star')}<b>${th('mod.preset.' + p)}</b>${cur.has(p) ? `<span class="pill line">${th('mod.preset.current')}</span>` : ''}</span>
      <small>${th('mod.preset.' + p + '.d')}</small></button>`).join('')}</div>`;
  const group = (title, hint, list, key) => `<fieldset class="field mod-group" data-key="${key}"><legend>${title}</legend><p class="hint">${hint}</p>
    <ul class="mod-list">${list.map((m) => moduleRow(ctx, m, off, eff)).join('')}</ul></fieldset>`;
  const wm = MODULES.filter((m) => m.wm);
  const others = MODULES.filter((m) => !m.wm);
  return `<p class="hint">${th('mod.intro')}</p>
    ${eff.size ? `<p class="mod-count" data-key="mod-count">${icon('eyeoff')} ${th('mod.offCount', { n: eff.size })}</p>` : ''}
    <div class="sec" data-key="m-presets"><h3>${th('mod.presets')}</h3>${presets}</div>
    <div class="sec" data-key="m-list"><h3>${th('mod.list')}</h3>
      ${group(th('mod.group.wm'), th('mod.group.wm.h'), wm, 'g-wm')}
      ${group(th('mod.group.other'), th('mod.group.other.h'), others, 'g-other')}
      <p class="hint">${th('mod.keep')}</p></div>
    <div class="sec" data-key="m-vocab"><h3>${th('mod.voc.title')}</h3>${vocabForm(ctx)}</div>`;
}

export const modulesActions = {
  'mod-toggle': async (el, ctx) => {
    const id = el.dataset.id;
    if (!moduleById(id)) return;
    const on = el.checked;
    const next = toggleOff(offList(ctx.campaign?.settings), id, on);
    try {
      await saveOff(ctx, next, { toast: ctx.t(on ? 'mod.onDone' : 'mod.offDone', { name: modName(ctx, id) }), undoLabel: ctx.t(on ? 'mod.undo.on' : 'mod.undo.off', { name: modName(ctx, id) }) });
    } catch (e) { el.checked = !on; throw e; }
  },
  'mod-preset': async (el, ctx) => {
    const p = el.dataset.p;
    if (!PRESETS.includes(p)) return;
    const before = offList(ctx.campaign?.settings);
    const next = applyPreset(before, p);
    const turnOff = next.filter((id) => !before.includes(id));
    const turnOn = before.filter((id) => !next.includes(id));
    if (!turnOff.length && !turnOn.length) { ctx.toast(ctx.t('mod.preset.same', { name: ctx.t('mod.preset.' + p) })); return; }
    const names = (ids) => ids.map((id) => modName(ctx, id)).join(', ');
    const lines = [turnOff.length ? ctx.t('mod.preset.willOff', { list: names(turnOff) }) : '', turnOn.length ? ctx.t('mod.preset.willOn', { list: names(turnOn) }) : '', ctx.t('mod.keep')].filter(Boolean).join(' ');
    if (!(await ctx.confirm(lines, { title: ctx.t('mod.preset.q', { name: ctx.t('mod.preset.' + p) }), ok: ctx.t('mod.preset.apply') }))) return;
    await saveOff(ctx, next, { toast: ctx.t('mod.preset.done', { name: ctx.t('mod.preset.' + p) }), undoLabel: ctx.t('mod.undo.preset', { name: ctx.t('mod.preset.' + p) }) });
  },
  'mod-vocab-reset': async (el, ctx) => {
    if (!(await ctx.confirm(ctx.t('mod.voc.resetQ'), { ok: ctx.t('mod.voc.reset') }))) return;
    const res = await ctx.api.patch(ctx.path(''), { settings: { vocab: null } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
    ctx.store.invalidate('/api/campaigns', { exact: true });
    const f = document.querySelector('form[data-form="mod-vocab"]');
    if (f) f.reset();
    ctx.toast(ctx.t('mod.voc.resetDone'), { type: 'ok' });
  },
};

export const modulesForms = {
  async 'mod-vocab'(form, ctx, v) {
    const raw = {};
    for (const L of VOCAB_LANGS) { raw[L] = {}; for (const k of VOCAB_KEYS) raw[L][k] = v[`${L}-${k}`] || ''; }
    const vocab = cleanVocab(raw) || {};
    const res = await ctx.api.patch(ctx.path(''), { settings: { vocab } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
    ctx.store.invalidate('/api/campaigns', { exact: true });
    ctx.toast(ctx.t('mod.voc.saved'), { type: 'ok' });
  },
};

// ------------------------------------------------------------ page « module désactivé »
/** Écran d'un module éteint (lien gardé, ancienne adresse) : ce qui se passe, et pour le MJ de quoi le rallumer. */
hooks.moduleOff = (ctx, view) => {
  const { th, esc, icon } = ctx;
  // revue-ecrans : « Au MJ » d'une campagne entre joueurs (core/modules.js) : pas un module éteint, une boîte sans lecteur
  if (view.id === 'boite' && ctx.campaign?.settings?.tenue === 'joueurs') {
    return `<header class="view-h" data-key="head"><div><h1>${th('nav.boite')}</h1></div></header>
    <section class="card mod-offpage" data-key="rv-boite" aria-labelledby="rv-boite-h">
      <h2 id="rv-boite-h">${icon('eyeoff')} ${th('rv.boite.title')}</h2>
      <p>${th('rv.boite.text')}</p>
      <div class="row"><a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'session' }))}">${icon('flame')}<span>${th('rv.boite.go')}</span></a></div></section>`;
  }
  const mod = moduleOfView(view.id);
  const cause = mod ? offCause(ctx.campaign?.settings, mod) || mod : null;
  const name = cause ? modName(ctx, cause) : '';
  const title = view.title ? ctx.t(view.title) : '';
  const gm = isGm(ctx);
  const actions = gm
    ? `<button type="button" class="btn primary" data-a="mod-on" data-id="${esc(mod || '')}">${icon('eye')}<span>${th('mod.off.turnOn', { name })}</span></button>
       <a class="btn ghost" href="${esc(settingsHref(ctx))}">${icon('sliders')}<span>${th('mod.off.settings')}</span></a>`
    : `<a class="btn" href="${esc(ctx.href({ cid: ctx.cid }))}">${icon('home')}<span>${th('mod.off.home')}</span></a>`;
  return `<header class="view-h" data-key="head"><div><h1>${esc(title)}</h1></div></header>
    <section class="card mod-offpage" data-key="mod-off" aria-labelledby="mod-off-h">
      <h2 id="mod-off-h">${icon('eyeoff')} ${th('mod.off.title')}</h2>
      <p>${th('mod.off.text', { name })}</p>
      <p class="hint">${th(gm ? 'mod.off.gmHint' : 'mod.off.playerHint')}</p>
      <div class="row">${actions}</div></section>`;
};

registerGlobalActions({
  /** Rallume le module d'un écran éteint (et son parent s'il est éteint), depuis la page « module désactivé ». */
  'mod-on': async (el, ctx) => {
    const id = el.dataset.id;
    if (!ctx.cid || !moduleById(id) || !isGm(ctx)) return;
    let next = toggleOff(currentOff(), id, true);
    const cause = offCause(ctx.campaign?.settings, id);
    if (cause && cause !== id) next = toggleOff(next, cause, true);
    const name = modName(ctx, cause || id);
    await saveOff(ctx, next, { toast: ctx.t('mod.onDone', { name }), undoLabel: ctx.t('mod.undo.on', { name }) });
  },
});
