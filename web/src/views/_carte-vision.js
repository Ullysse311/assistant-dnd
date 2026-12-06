/* Lot 4 (M9) « Plateau : vision et lumière » : interface dans la vue Carte (panneau du plateau). Le MJ active la vision et
   le brouillard levé au passage, choisit la lumière ambiante (vive, faible, ténèbres, ou d'après l'heure du jeu), donne
   une torche, une lanterne ou un sort de lumière à un jeton (relié au temps qui passe : la torche s'éteint seule) ou en
   pose une sur une case, règle la vision dans le noir d'un jeton, ouvre et ferme les portes, et « voit comme les
   joueurs ». Le serveur calcule la vue du groupe et ne transmet aux joueurs que ce qu'elle montre (shared/vision.js,
   server/services/vision.js) ; ici, on ne fait que dessiner ce qu'on reçoit (voile : _carte-veil.js). L'aperçu « comme
   les joueurs » rejoue côté client la projection du serveur (mêmes fonctions partagées) sur le plateau complet du MJ. */
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';
import { dist, usesFeet } from '../core/units.js';
import { refKey } from '../core/ruleset.js';
import { useRefData } from './_outils.js';
import { LIGHTS, fmtSpan, fmtTime, spellMinutes } from './_temps-logic.js';
import { timeState, startTracker } from './_temps.js';
import { projectBoard, tokenCells } from '../../../shared/board.js';
import { LIGHT_PRESETS, LIGHT_TERMS, VISION_LIMITS, clockInfo, lightLit, lightLeft, decodeSight, ambientNow, isEye } from '../../../shared/vision.js';
import { gridInfo, cellCenter, cellName } from '../../../shared/mapdata.js';
import { veilSvg } from './_carte-veil.js';

const ITEMS = ['torch', 'lantern', 'lanternLow', 'lamp', 'candle'];
const SPELLS = ['light', 'daylight', 'continual', 'produce', 'dancing', 'darkness'];
const AMB = ['bright', 'dim', 'dark', 'clock'];
/** Durées des sorts si la liste des sorts n'est pas encore chargée (minutes ; SRD 5.2.1) ; null : jusqu'à dissipation. */
const SPELL_MIN = { light: { min: 60 }, daylight: { min: 60 }, continual: null, produce: { min: 10 }, dancing: { min: 1, conc: true }, darkness: { min: 10, conc: true } };
const newLightId = () => `l${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 6)}`;
const clockOf = (ctx) => clockInfo(ctx.campaign?.settings);
const vis = (bd) => bd?.b?.vision || null;
const tokName = (ctx, t) => t?.name || ctx.t('plateau.k.' + (t?.k || 'marker'));

// ------------------------------------------------------------ textes
export function lightName(ctx, l) {
  if (l.name) return l.name;
  const tm = LIGHT_TERMS[l.kind];
  if (!tm) return ctx.t('vis.kind.custom');
  return l.kind === 'lanternLow' ? ctx.t('vis.lanternLow', { name: ctx.termText(...tm) }) : ctx.termText(...tm);
}
/** « vive 6 m, faible +6 m » ; ténèbres magiques : « ténèbres magiques, 4,5 m ». */
export function radiiText(ctx, l) {
  if (l.dark) return ctx.t('vis.radiiDark', { r: dist(l.bright + l.dim) });
  if (l.bright > 0 && l.dim > 0) return ctx.t('vis.radii', { b: dist(l.bright), d: dist(l.dim, { sign: true }) });
  return l.bright > 0 ? ctx.t('vis.radiiB', { b: dist(l.bright) }) : ctx.t('vis.radiiD', { d: dist(l.dim) });
}
/** État d'une lumière : éteinte, finie, ce qui reste à son suivi ; '' si elle brille sans suivi. */
function stateText(ctx, l, clock) {
  if (l.off) return ctx.t('vis.offNow');
  if (!l.track) return '';
  const left = lightLeft(l, clock.trackers, clock.now);
  if (left === 0) return ctx.t('vis.out');
  return left == null ? ctx.t('vis.tracked') : ctx.t('vis.left', { v: fmtSpan(left, ctx.lang) });
}
const ambName = (ctx, a) => ctx.termText(...({ bright: ['Bright Light', 'Lumière vive'], dim: ['Dim Light', 'Lumière faible'], dark: ['Darkness', 'Ténèbres'] }[a] || ['Darkness', 'Ténèbres']));
function dvText(ctx, e) {
  return e.dv > 0 ? ctx.t('vis.dvShort', { term: ctx.termText('Darkvision', 'Vision dans le noir'), d: dist(e.dv) }) : ctx.t('vis.noDv');
}

// ------------------------------------------------------------ dessin
/**
 * Plateau à dessiner : le plateau reçu, ou, pour le MJ qui « voit comme les joueurs » (mode Voir), le même plateau
 * projeté comme le serveur le ferait pour le groupe (jetons cachés et hors de vue retirés, vue masquée par le
 * brouillard). hidden : identifiants des combattants cachés du combat en cours.
 */
const PV = new WeakMap();
export function previewBoard(ctx, map, bd, hidden = []) {
  if (!bd?.b || !bd.canEdit || !ctx.ui.asPlayers || ctx.ui.ct) return bd;
  const b = bd.b;
  const st = ctx.campaign?.settings || null;
  const k = `${map.id}|${map.version}|${map.updatedAt}|${hidden.join(',')}`;
  const c = PV.get(b);
  if (c && c.k === k && c.st === st) return c.out;
  let n = 0;
  try { n = gridInfo(map.data?.grid).n; } catch { n = 0; }
  const sight = b.vision?.on && b.sight && n ? { level: decodeSight(b.sight, n), clock: clockOf(ctx) } : null;
  const out = { ...bd, b: projectBoard(b, { full: false, mapData: map.data, hiddenCombatants: hidden, sight }), preview: true };
  PV.set(b, { k, st, out });
  return out;
}
/** Voile à poser dans le calque du plateau (shown : plateau dessiné, éventuellement l'aperçu ; at : glisser en cours). */
export function layerVeil(ctx, m, shown, at = null) {
  const b = shown?.b;
  if (!b?.vision?.on) return '';
  const gm = !!shown.canEdit && !shown.preview;
  return veilSvg(m, b, { gm, clock: gm ? clockOf(ctx) : {}, at });
}
/** Jetons que le groupe ne voit pas (vue du MJ : jetons atténués) ; null si sans objet. */
export function unseenIds(m, bd) {
  const b = bd?.b;
  if (!bd?.canEdit || bd.preview || !b?.vision?.on || !b.sight || !m) return null;
  const level = decodeSight(b.sight, m.n);
  if (!level) return null;
  const out = new Set();
  for (const t of b.tokens) if (t.k !== 'pc' && !tokenCells(m, t).some((i) => level[i] > 0)) out.add(t.id);
  return out;
}
/** Voile de l'export PNG destiné aux joueurs ('' sinon). */
export function exportVeil(ctx, map, m, d, hidden = []) {
  const bd = { b: d?.board, canEdit: !!d?.canEdit };
  if (!bd.b?.vision?.on) return '';
  const shown = bd.canEdit ? previewBoard({ ...ctx, ui: { ...ctx.ui, asPlayers: true, ct: '' } }, map, bd, hidden) : bd;
  return veilSvg(m, shown.b, {});
}
/** Vue du groupe pour la projection de l'export (plateau complet du MJ ou plateau déjà projeté d'un joueur). */
export function exportSight(ctx, map, b) {
  if (!b?.vision?.on || !b.sight) return null;
  try { return { level: decodeSight(b.sight, gridInfo(map.data?.grid).n), clock: clockOf(ctx) }; } catch { return null; }
}

// ------------------------------------------------------------ panneau
/** Encadré « Vision et lumière » du panneau du plateau (MJ) ; une ligne pour les joueurs quand elle est activée. */
export function panelBox(ctx, map, m, bd) {
  const { th, icon } = ctx;
  const v = vis(bd);
  if (!bd.canEdit) {
    if (!v?.on) return '';
    return `<p class="small ct-vis-pl" data-key="vis-pl">${icon('eye')} ${th('vis.playerLine', { light: ambName(ctx, v.amb) })}</p>`;
  }
  const on = !!v?.on;
  const clock = clockOf(ctx);
  if (on) useRefData(ctx, 'srd-sorts.json'); // durées des sorts de lumière (suivis du temps qui passe)
  const amb = v?.ambient || 'dark';
  const seg = `<fieldset class="ct-seg"><legend class="small">${th('vis.ambient')}</legend><div class="seg full" role="radiogroup" aria-label="${th('vis.ambient')}">${AMB.map((a) => `<label><input type="radio" name="vis-amb" value="${a}" data-a="vis-amb"${a === amb ? ' checked' : ''}><span>${th('vis.amb.' + a)}</span></label>`).join('')}</div></fieldset>`;
  const now = ambientNow(v, clock.minute);
  const ambHint = amb === 'clock' ? (clock.minute == null ? th('vis.clockNone') : th('vis.clockNow', { time: fmtTime(clock.minute, ctx.lang), light: ambName(ctx, now) })) : '';
  const fog = !!map.data?.fog?.on;
  const byId = new Map(bd.b.tokens.map((t) => [t.id, t]));
  const eyes = (bd.b.eyes || []).filter((e) => byId.has(e.id));
  const eyesHtml = eyes.length ? `<p class="small" data-key="vis-eyes">${icon('users')} ${th('vis.eyes')} ${eyes.map((e) => `<b>${esc(tokName(ctx, byId.get(e.id)))}</b> <span class="muted">(${esc(dvText(ctx, e))}${e.dv > 0 && e.src ? ` · ${th('vis.src.' + e.src)}` : ''})</span>`).join(', ')}</p>`
    : `<p class="small muted" data-key="vis-eyes">${th('vis.noEyes')}</p>`;
  const lights = v?.lights || [];
  const lightsHtml = lights.length ? `<h3 class="mj-h4">${th('vis.lights', { n: lights.length })}</h3><ul class="list ct-vis-lights" data-key="vis-lights">${lights.map((l) => {
    const holder = l.tok ? tokName(ctx, byId.get(l.tok)) : ctx.t('vis.posed');
    const lit = lightLit(l, clock.trackers, clock.now);
    const state = stateText(ctx, l, clock);
    const name = lightName(ctx, l);
    const tip = th(lit ? 'vis.douse' : 'vis.relight', { name });
    return `<li data-key="vl-${esc(l.id)}" class="${lit ? '' : 'off'}"><span class="grow">${icon(l.dark ? 'moon' : 'flame')} <b>${esc(name)}</b> <span class="small">· ${esc(holder)}</span><br><span class="small muted">${esc(radiiText(ctx, l))}${state ? ` · ${esc(state)}` : ''}</span></span>
      <button type="button" class="iconbtn sm" data-a="vis-ltoggle" data-id="${esc(l.id)}" aria-pressed="${lit}" aria-label="${tip}" title="${tip}">${icon(lit ? 'eyeoff' : 'flame')}</button>
      <button type="button" class="iconbtn sm" data-a="vis-lrm" data-id="${esc(l.id)}" aria-label="${th('vis.remove', { name })}" title="${th('vis.remove', { name })}">${icon('trash')}</button></li>`;
  }).join('')}</ul>` : '';
  const cell = ctx.ui.cell != null && ctx.ui.cell >= 0 && ctx.ui.cell < m.n ? ctx.ui.cell : null;
  const place = `<div class="row wrap">${cell != null ? `<button type="button" class="btn sm" data-a="vis-place" data-i="${cell}">${icon('flame')}<span>${th(m.kind === 'hex' ? 'vis.placeOnHex' : 'vis.placeOn', { name: cellName(m, cell) })}</span></button>` : `<span class="hint small">${th('vis.placeHint')}</span>`}</div>`;
  const body = on ? `${seg}${ambHint ? `<p class="hint small" data-key="vis-ambh">${ambHint}</p>` : ''}
    <label class="check"><input type="checkbox" data-a="vis-reveal"${v.reveal ? ' checked' : ''}${fog ? '' : ' disabled'}><span>${th('vis.reveal')}<small>${th(fog ? 'vis.revealHint' : 'vis.revealNoFog')}</small></span></label>
    ${eyesHtml}${lightsHtml}${place}` : '';
  return `<details class="ct-vis" data-key="vis"${on ? ' open' : ''}><summary>${icon('eye')} ${th('vis.title')} <span class="pill ${on ? 'ok' : 'line'}">${th(on ? 'vis.isOn' : 'vis.isOff')}</span></summary>
    <label class="check"><input type="checkbox" data-a="vis-on"${on ? ' checked' : ''}><span>${th('vis.enable')}<small>${th('vis.enableHint')}</small></span></label>
    ${body}
    <label class="check"><input type="checkbox" data-a="vis-preview"${ctx.ui.asPlayers ? ' checked' : ''}><span>${th('vis.preview')}<small>${th('vis.previewHint')}</small></span></label></details>`;
}

/** Bouts de la fiche d'un jeton : lumière portée, vision dans le noir ; boutons du MJ. → { pills, acts } */
export function tokenBits(ctx, map, m, bd, t) {
  const v = vis(bd);
  if (!v?.on) return { pills: '', acts: '' };
  const { th, icon } = ctx;
  const clock = clockOf(ctx);
  const pills = (v.lights || []).filter((l) => l.tok === t.id).map((l) => {
    const st = bd.canEdit ? stateText(ctx, l, clock) : '';
    const lit = !bd.canEdit || lightLit(l, clock.trackers, clock.now);
    return `<span class="pill ${lit ? 'line' : 'muted'} ct-vis-pill">${icon(l.dark ? 'moon' : 'flame')}${esc(lightName(ctx, l))}${st ? ` · ${esc(st)}` : ''}</span>`;
  });
  const eye = bd.canEdit ? (bd.b.eyes || []).find((e) => e.id === t.id) : null;
  if (eye && eye.dv > 0) pills.push(`<span class="pill line">${icon('eye')}${esc(dvText(ctx, eye))}</span>`);
  if (bd.canEdit && t.k !== 'pc' && !isEye(t) && bd.b.sight && m) {
    const level = decodeSight(bd.b.sight, m.n);
    if (level && !tokenCells(m, t).some((i) => level[i] > 0)) pills.push(`<span class="pill warn">${icon('eyeoff')}${th('vis.unseen')}</span>`);
  }
  const acts = bd.canEdit ? `<div class="row ct-selacts ct-visacts"><button type="button" class="btn sm" data-a="vis-tlight">${icon('flame')}<span>${th('vis.giveLight')}</span></button>${t.k === 'pc' || t.ctrl ? `<button type="button" class="btn sm" data-a="vis-dv">${icon('eye')}<span>${th('vis.dvBtn')}</span></button>` : ''}</div>` : '';
  return { pills: pills.join(''), acts };
}

/** Boutons d'une case choisie (MJ, vision activée) : ouvrir ou fermer la porte, poser une lumière. */
export function cellBits(ctx, map, m, bd, i) {
  const v = vis(bd);
  if (!bd?.canEdit || !v?.on || !m || i == null || i < 0 || i >= m.n || ctx.ui.asPlayers) return '';
  const { th, icon } = ctx;
  const door = m.cells?.[i] === '+';
  const open = door && (v.open || []).includes(i);
  return `<div class="row wrap ct-visacts">${door ? `<button type="button" class="btn sm" data-a="vis-door" data-i="${i}" aria-pressed="${open}">${icon(open ? 'lock' : 'unlock')}<span>${th(open ? 'vis.doorClose' : 'vis.doorOpen')}</span></button><span class="pill line">${th(open ? 'vis.doorIsOpen' : 'vis.doorIsClosed')}</span>` : ''}
    <button type="button" class="btn sm" data-a="vis-place" data-i="${i}">${icon('flame')}<span>${th('vis.placeHere')}</span></button></div>`;
}

// ------------------------------------------------------------ feuilles (MJ)
function spellList(ctx) {
  const data = ctx.store.get(refKey('srd-sorts.json')) || [];
  return Array.isArray(data) ? data : data?.items || [];
}
/** Durée d'une source (minutes, concentration) ; null : sans fin (Flamme éternelle) ou inconnue. */
function sourceMinutes(ctx, kind) {
  const p = LIGHT_PRESETS[kind];
  if (!p) return null;
  if (p.track) return { min: LIGHTS[p.track].min };
  if (!p.spell) return null;
  const sp = spellList(ctx).find((x) => x.id === p.spell);
  const d = sp ? spellMinutes(sp.dur, sp.conc) : undefined;
  return d === undefined ? SPELL_MIN[kind] || null : d || null;
}
/** Nouveau suivi du temps qui passe pour une source posée (torche de Tobin, sort Light…) : son identifiant ou ''. */
async function trackFor(ctx, kind, who) {
  const p = LIGHT_PRESETS[kind];
  const d = sourceMinutes(ctx, kind);
  if (!p || !d) return '';
  if (p.track) return (await startTracker(ctx, { kind: p.track, who, min: d.min })) || '';
  const sp = spellList(ctx).find((x) => x.id === p.spell);
  return (await startTracker(ctx, { kind: 'spell', label: sp ? ctx.termText(sp.n, sp.fr) : ctx.termText(...LIGHT_TERMS[kind]), ref: p.spell, conc: !!d.conc, who, min: d.min })) || '';
}
/** Mètres ou pieds saisis → pieds (arrondis comme la règle : 1,5 m = 5 ft). */
function toFeet(ctx, s) {
  const n = Number(String(s ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return NaN;
  return usesFeet(ctx.lang) ? Math.round(n) : Math.round(n / 0.3);
}

/** Feuille « Lumière » : pour un jeton (tok) ou une case (x, y). */
export function lightSheet(ctx, env, map, bd, target) {
  const { th, icon } = ctx;
  const s0 = timeState(ctx);
  const t = target.tok ? bd.b.tokens.find((x) => x.id === target.tok) : null;
  const who = t ? tokName(ctx, t) : '';
  const mins = (k) => { const d = sourceMinutes(ctx, k); return d ? `${fmtSpan(d.min, ctx.lang)}${d.conc ? ` · ${ctx.t('vis.conc')}` : ''}` : LIGHT_PRESETS[k].spell ? ctx.t('vis.permanent') : ''; };
  const btn = (k) => {
    const l = { kind: k, ...LIGHT_PRESETS[k] };
    const d = mins(k);
    return `<button type="button" class="btn ct-vis-preset" data-kind="${k}">${icon(l.dark ? 'moon' : 'flame')}<span><b>${esc(lightName(ctx, l))}</b><small>${esc(radiiText(ctx, l))}${d ? ` · ${esc(d)}` : ''}</small></span></button>`;
  };
  const running = (s0.clock?.trackers || []).filter((x) => !(Number(x.end) <= s0.now));
  const trackSel = s0.clock ? `<div class="field full"><label for="vis-track">${th('vis.track')}</label><select id="vis-track"><option value="new">${th('vis.trackNew')}</option><option value="">${th('vis.trackNone')}</option>${running.map((x) => `<option value="${esc(x.id)}">${esc(trackerLabel(ctx, x, s0.now))}</option>`).join('')}</select><div class="hint">${th('vis.trackHint')}</div></div>`
    : `<p class="hint small">${th('vis.noClock')}</p>`;
  const feet = usesFeet(ctx.lang);
  const s = sheet({
    title: `${icon('flame')} ${th('vis.sheetTitle')}`, wide: true, cls: 'ct-vis-sheet',
    body: `<p class="hint">${t ? th('vis.forTok', { name: who }) : th(target.hex ? 'vis.forHex' : 'vis.forCell', { name: target.name || '' })}</p>
      ${trackSel}
      <h3 class="mj-h4">${th('vis.items')}</h3><div class="ct-vis-presets">${ITEMS.map(btn).join('')}</div>
      <h3 class="mj-h4">${th('vis.spells')}</h3><div class="ct-vis-presets">${SPELLS.map(btn).join('')}</div>
      <form class="form ct-vis-custom" novalidate><h3 class="mj-h4 full">${th('vis.custom')}</h3>
        <div class="field full"><label for="vis-cname">${th('vis.cname')}</label><input id="vis-cname" name="name" maxlength="${VISION_LIMITS.name}" placeholder="${th('vis.cnamePh')}" autocomplete="off"></div>
        <div class="field"><label for="vis-cb">${th(feet ? 'vis.brightFt' : 'vis.brightM')}</label><input id="vis-cb" name="bright" type="number" min="0" step="${feet ? 5 : 1.5}" value="${feet ? 10 : 3}" inputmode="decimal"></div>
        <div class="field"><label for="vis-cd">${th(feet ? 'vis.dimFt' : 'vis.dimM')}</label><input id="vis-cd" name="dim" type="number" min="0" step="${feet ? 5 : 1.5}" value="${feet ? 10 : 3}" inputmode="decimal"></div>
        <div class="row end full"><button type="submit" class="btn primary">${icon('flame')}<span>${th('vis.cok')}</span></button></div>
        <div class="form-err full" role="alert"></div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.close')}</button>`,
  });
  const err = s.el.querySelector('.form-err');
  const where = t ? { tok: t.id } : { x: target.x, y: target.y };
  const place = async (light, kind) => {
    try {
      const sel = s.el.querySelector('#vis-track');
      let track = sel ? sel.value : '';
      if (track === 'new') track = kind ? await trackFor(ctx, kind, who) : '';
      const l = { id: newLightId(), ...light, ...where, ...(track ? { track } : {}) };
      await env.send(ctx, map, { op: 'light', light: l });
      s.close(true);
      ctx.toast(ctx.t(t ? 'vis.givenTok' : 'vis.posedOk', { light: lightName(ctx, l), name: who }), { type: 'ok', action: { label: ctx.t('mj.undo'), run: () => env.send(ctx, map, { op: 'unlight', ids: [l.id] }) } });
    } catch (e) { err.textContent = e.message; }
  };
  s.el.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => place({ kind: b.dataset.kind }, b.dataset.kind)));
  s.el.querySelector('form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const bright = toFeet(ctx, f.bright.value), dim = toFeet(ctx, f.dim.value);
    if (!Number.isFinite(bright) || !Number.isFinite(dim) || bright + dim <= 0 || bright > VISION_LIMITS.ft || dim > VISION_LIMITS.ft) { err.textContent = ctx.t('vis.cbad'); return; }
    const name = f.name.value.trim();
    place({ kind: 'custom', bright, dim, ...(name ? { name } : {}) }, null);
  });
  setTimeout(() => s.el.querySelector('[data-kind]')?.focus(), 40);
}
function trackerLabel(ctx, x, now) {
  const name = x.kind === 'spell' || x.kind === 'custom' ? x.label || ctx.t('tm.kind.custom') : LIGHT_TERMS[x.kind] ? ctx.termText(...LIGHT_TERMS[x.kind]) : x.label || x.kind;
  return `${name}${x.who ? ` (${x.who})` : ''} · ${ctx.t('vis.left', { v: fmtSpan(Math.max(0, Number(x.end) - now), ctx.lang) })}`;
}

/** Vision dans le noir d'un jeton (MJ) : valeur réglée, ou vide pour celle de la fiche ou du bloc. */
async function dvForm(ctx, env, map, bd, t) {
  const feet = usesFeet(ctx.lang);
  const set = bd.b.vision?.dv?.[t.id];
  const eye = (bd.b.eyes || []).find((e) => e.id === t.id);
  const shownV = (ft) => (feet ? String(ft) : String(Math.round(ft * 0.3 * 10) / 10).replace('.', ctx.lang === 'en' ? '.' : ','));
  const auto = eye && eye.src !== 'token' ? eye.dv : null;
  const v = await ctx.form({
    title: ctx.t('vis.dvTitle', { name: tokName(ctx, t) }),
    intro: `<p class="hint">${ctx.th('vis.dvIntro', { term: ctx.termText('Darkvision', 'Vision dans le noir') })}</p>`,
    fields: [{ id: 'dv', label: ctx.t(feet ? 'vis.dvFt' : 'vis.dvM'), type: 'text', value: set != null ? shownV(set) : '', autofocus: true,
      placeholder: auto != null ? ctx.t('vis.dvAuto', { d: dist(auto) }) : ctx.t('vis.dvNone'), hint: ctx.t('vis.dvHint') }],
    validate: (x) => (x.dv === '' || (Number.isFinite(toFeet(ctx, x.dv)) && toFeet(ctx, x.dv) <= VISION_LIMITS.ft) ? '' : ctx.t('vis.cbad')),
    ok: ctx.t('ui.save'),
  });
  if (!v) return;
  await env.send(ctx, map, { op: 'eye', id: t.id, dv: v.dv === '' ? null : toFeet(ctx, v.dv) });
}

// ------------------------------------------------------------ actions (fusionnées dans celles du plateau)
/** env : { cur(ctx) → { map, m, bd }, send(ctx, map, body) }. */
export function visionActions(env) {
  const lightOf = (c, id) => (vis(c.bd)?.lights || []).find((l) => l.id === id) || null;
  return {
    'vis-on': async (el, ctx) => {
      const c = env.cur(ctx); if (!c) return;
      await env.send(ctx, c.map, { op: 'vision', on: el.checked });
      ctx.toast(ctx.t(el.checked ? 'vis.onOk' : 'vis.offOk'), { type: 'ok' });
    },
    'vis-amb': async (el, ctx) => { const c = env.cur(ctx); if (c && AMB.includes(el.value)) await env.send(ctx, c.map, { op: 'vision', ambient: el.value }); },
    'vis-reveal': async (el, ctx) => {
      const c = env.cur(ctx); if (!c) return;
      const res = await env.send(ctx, c.map, { op: 'vision', reveal: el.checked });
      if (el.checked) ctx.toast(res?.opened ? ctx.t('vis.revealedN', { n: res.opened }) : ctx.t('vis.revealOn'), { type: 'ok' });
    },
    'vis-preview': (el, ctx) => ctx.set({ asPlayers: !!el.checked, tok: null, cell: null }),
    // allumée → éteinte ; éteinte → rallumée ; finie (suivi terminé ou retiré) → rallumée sans suivi
    'vis-ltoggle': async (el, ctx) => {
      const c = env.cur(ctx); const l = c && lightOf(c, el.dataset.id); if (!l) return;
      const clock = clockOf(ctx);
      const { off: _o, track: _t, ...rest } = l;
      const burnt = !!l.track && lightLeft(l, clock.trackers, clock.now) === 0;
      const light = lightLit(l, clock.trackers, clock.now) ? { ...l, off: true } : { ...rest, ...(l.track && !burnt ? { track: l.track } : {}) };
      await env.send(ctx, c.map, { op: 'light', light });
    },
    'vis-lrm': async (el, ctx) => {
      const c = env.cur(ctx); const l = c && lightOf(c, el.dataset.id); if (!l) return;
      await env.send(ctx, c.map, { op: 'unlight', ids: [l.id] });
      ctx.toast(ctx.t('vis.removed', { name: lightName(ctx, l) }), { action: { label: ctx.t('mj.undo'), run: () => env.send(ctx, c.map, { op: 'light', light: l }) } });
    },
    'vis-place': (el, ctx) => {
      const c = env.cur(ctx); if (!c?.bd.canEdit) return;
      const i = Number(el.dataset.i ?? ctx.ui.cell);
      if (!(i >= 0 && i < c.m.n)) return;
      const [x, y] = cellCenter(c.m, i);
      lightSheet(ctx, env, c.map, c.bd, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, name: cellName(c.m, i), hex: c.m.kind === 'hex' });
    },
    'vis-tlight': (el, ctx) => {
      const c = env.cur(ctx); const t = c && c.bd.b.tokens.find((x) => x.id === ctx.ui.tok);
      if (t && c.bd.canEdit) lightSheet(ctx, env, c.map, c.bd, { tok: t.id });
    },
    'vis-dv': async (el, ctx) => {
      const c = env.cur(ctx); const t = c && c.bd.b.tokens.find((x) => x.id === ctx.ui.tok);
      if (t && c.bd.canEdit) await dvForm(ctx, env, c.map, c.bd, t);
    },
    'vis-door': async (el, ctx) => {
      const c = env.cur(ctx); if (!c) return;
      const i = Number(el.dataset.i);
      if (!(i >= 0 && i < c.m.n)) return;
      const open = !(vis(c.bd)?.open || []).includes(i);
      await env.send(ctx, c.map, { op: 'door', cells: [i], open });
      ctx.announce?.(ctx.t(open ? 'vis.doorOpened' : 'vis.doorClosed'));
    },
  };
}
