/* 2.4 (lot 3, M5) : carte de région vivante (vue Carte, mode « Voir »). Données servies à part et projetées par le
   serveur (GET/POST …/entries/:id/region, services/region.js) ; logique partagée dans shared/region.js.
   - Calque : routes des expéditions (la route en cours en trait plein), groupe, point de départ, dangers teintés,
     cases où quelque chose a été noté.
   - Carte « Région » de la colonne : où est le groupe, route en cours (cases, temps de marche), « Avancer vers » les
     cases voisines (direction, terrain, temps), rythme, retour en arrière, fin de route, routes passées, réglages.
   - Journal d'une case (sous la case choisie) : danger, événements notés, repères (lieux, rumeurs) et expéditions
     passées par là avec leur rapport ; « Partir d'ici », « Avancer ici », « Point de départ », « Noter ».
   Un pas fait passer le temps de jeu (passTime de _temps.js, si l'horloge de la campagne tourne) et propose le jet de
   rencontre (tiré par le serveur) ; une rencontre ouvre le tirage aléatoire réglé sur le terrain et le danger. */
import { esc } from '../core/util.js';
import { cellName, cellCenter, cellCorners, cellAt, neighbors, cellDistance, featMask, FEAT, UNKNOWN, palOf } from '../../../shared/mapdata.js';
import { dangerAt, currentRoute, routeTotals, stepMinutes, ENC_MODES, REGION_LIMITS } from '../../../shared/region.js';
import { PACES } from '../../../shared/travel.js';
import { fmtSpan } from './_temps-logic.js';
import { passTime, timeState } from './_temps.js';
import { choose } from './_espace.js';
import { entryHref, useMonsters, useRules, isGm } from './_mj.js';
import { loadView } from '../core/app.js';

export const regionKey = (ctx, id) => ctx.path(`/entries/${id}/region`);
const expKey = (ctx) => ctx.path('/entries?type=expedition&limit=100&full=1');
const T_NAME = { p: 'plain', f: 'forest', h: 'hills', m: 'mountain', w: 'water', s: 'swamp' };
const terrainText = (ctx, ch) => (ch === UNKNOWN ? ctx.t('cartes.t.unknown') : T_NAME[ch] ? ctx.t('cartes.t.' + T_NAME[ch]) : ctx.t('cartes.t.none'));
const span = (ctx, min) => fmtSpan(min, ctx.lang === 'en' ? 'en' : 'fr');
const DIRS = ['e', 'ne', 'n', 'nw', 'w', 'sw', 's', 'se'];
/** Direction d'une case voisine (huit points cardinaux, d'après les centres). */
function dirOf(m, a, b) {
  const [x0, y0] = cellCenter(m, a), [x1, y1] = cellCenter(m, b);
  const deg = (Math.atan2(y0 - y1, x1 - x0) * 180) / Math.PI;
  return DIRS[((Math.round(deg / 45) % 8) + 8) % 8];
}
/** La carte porte-t-elle des terrains d'extérieur ? (la carte de région ne se propose que là) */
const terrainMap = (m) => palOf(m) === 'terrain' || /[pfhmws]/.test(m.cells);

/** Région de la carte affichée : { r, canEdit } (null sans grille ou hors ligne). */
export function useRegion(ctx, map, m) {
  if (!map || !m) return null;
  const q = ctx.use(regionKey(ctx, map.id));
  const d = q.data;
  return d ? { r: d.region, canEdit: !!d.canEdit } : null;
}
/** Région active (sinon rien n'est dessiné ni proposé, sauf l'activation au MJ). */
const live = (rg) => !!rg?.r?.on;

// ------------------------------------------------------------ calque
export function layerHtml(ctx, map, m, rg) {
  if (!live(rg) || !m) return '';
  const r = rg.r;
  const pts = (steps) => steps.map((s) => cellCenter(m, s.i).map((v) => v.toFixed(1)).join(',')).join(' ');
  let danger = '';
  if (ctx.ui.rgDanger !== false) {
    const parts = [];
    for (let i = 0; i < m.n && parts.length < 4000; i++) {
      if (m.cells[i] === UNKNOWN) continue;
      const d = dangerAt(r, m, i);
      if (d > 0) parts.push(`<polygon class="rg-d rg-d${d}" points="${cellCorners(m, i).map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`);
    }
    danger = parts.join('');
  }
  const cur = currentRoute(r);
  const on = ctx.ui.rgRoute;
  const routes = r.routes.map((x) => (x.steps.length > 1 ? `<polyline class="rg-route${x === cur ? ' cur' : ''}${x.id === on ? ' on' : ''}" points="${pts(x.steps)}" vector-effect="non-scaling-stroke"/>` : '')).join('');
  const s = m.cell;
  const noted = Object.entries(r.cells).filter(([, c]) => c.log?.length).map(([k]) => { const [x, y] = cellCenter(m, Number(k)); return `<circle class="rg-note" cx="${(x + s * 0.45).toFixed(1)}" cy="${(y - s * 0.45).toFixed(1)}" r="${(s * 0.16).toFixed(1)}"/>`; }).join('');
  const home = r.home !== null ? (() => { const [x, y] = cellCenter(m, r.home); const k = s * 0.5; return `<path class="rg-home" d="M${x - k} ${y + k * 0.7}V${y - k * 0.1}L${x} ${y - k * 0.8}L${x + k} ${y - k * 0.1}V${y + k * 0.7}Z"/>`; })() : '';
  const party = r.party !== null ? (() => { const [x, y] = cellCenter(m, r.party); return `<g class="rg-party"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(s * 0.42).toFixed(1)}"/><path d="M${(x - s * 0.12).toFixed(1)} ${(y + s * 0.26).toFixed(1)}V${(y - s * 0.26).toFixed(1)}h${(s * 0.3).toFixed(1)}l-${(s * 0.08).toFixed(1)} ${(s * 0.1).toFixed(1)} ${(s * 0.08).toFixed(1)} ${(s * 0.1).toFixed(1)}h-${(s * 0.3).toFixed(1)}"/></g>`; })() : '';
  return `<svg class="ct-region-svg" viewBox="0 0 ${m.width} ${m.height}" preserveAspectRatio="none" aria-hidden="true" focusable="false" data-key="rg-${esc(map.id)}">${danger}${routes}${noted}${home}${party}</svg>`;
}

/** 4.3 (plans-peuples) : « Remplir les Marches » (MJ, carte d'extérieur) : écran chargé à la demande views/peuplement.js. */
const marches = (ctx, map, m) => (isGm(ctx) && terrainMap(m) ? `<a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'peuplement', id: map.id }))}">${ctx.icon('pin')}<span>${ctx.th('pp.marches.open')}</span></a>` : '');

// ------------------------------------------------------------ carte « Région » de la colonne
const dangerPill = (ctx, d) => (d > 0 ? `<span class="pill rg-pill-d${d}">${ctx.th('rg.danger.' + d)}</span>` : '');
function routeLine(ctx, x) {
  const t = routeTotals(x);
  return ctx.th('rg.routeLine', { n: t.cells, time: span(ctx, t.min) });
}
const routeName = (ctx, x, k) => x.title || ctx.t('rg.routeN', { n: k + 1 });

export function panel(ctx, map, m, rg) {
  if (!rg?.r || !m) return '';
  const { th, icon } = ctx;
  const r = rg.r;
  if (!r.on) {
    if (!rg.canEdit || !terrainMap(m)) return '';
    return `<section class="card inner rg-card" data-key="rg-off" aria-labelledby="rg-h"><h2 id="rg-h" class="mj-h3">${icon('mjRoute')} ${th('rg.title')}</h2>
      <p class="small">${th('rg.offIntro')}</p><div class="row end wrap">${marches(ctx, map, m)}<button type="button" class="btn sm primary" data-a="rg-settings" data-on="1">${icon('mjRoute')}<span>${th('rg.enable')}</span></button></div></section>`;
  }
  if (rg.canEdit) { useMonsters(ctx); useRules(ctx); } // tirage d'une rencontre après un pas
  const cur = currentRoute(r);
  const where = r.party !== null ? `<p data-key="rg-where">${icon('mjFlag')} ${th('rg.partyAt', { cell: cellName(m, r.party), terrain: terrainText(ctx, m.cells[r.party]) })}</p>` : `<p class="small muted" data-key="rg-where">${th(rg.canEdit ? 'rg.noPartyGm' : 'rg.noParty')}</p>`;
  const curBox = cur ? `<p class="small" data-key="rg-cur"><b>${esc(routeName(ctx, cur, r.routes.indexOf(cur)))}</b> · ${routeLine(ctx, cur)}</p>` : '';
  let moves = '';
  if (rg.canEdit && cur && r.party !== null) {
    const list = neighbors(m, r.party, m.kind === 'square').map((j) => {
      const road = (featMask(m.feat?.[j]) & FEAT.road) !== 0;
      const min = stepMinutes({ letter: m.cells[j], road, pace: r.pace, miles: r.miles });
      const d = dangerAt(r, m, j);
      return { j, dir: dirOf(m, r.party, j), min, d, road };
    }).sort((a, b) => DIRS.indexOf(a.dir) - DIRS.indexOf(b.dir));
    moves = `<div class="rg-moves" role="group" aria-label="${th('rg.moveTo')}" data-key="rg-moves"><p class="small"><b>${th('rg.moveTo')}</b></p>
      <ul class="rg-move-list">${list.map((x) => `<li><button type="button" class="btn sm rg-move" data-a="rg-move" data-i="${x.j}"><span class="rg-l1"><b class="rg-dir">${th('rg.dir.' + x.dir)}</b><span class="rg-min">${esc(span(ctx, x.min))}</span>${dangerPill(ctx, x.d)}</span><span class="rg-l2">${esc(cellName(m, x.j))} · ${esc(terrainText(ctx, m.cells[x.j]))}${x.road ? ` · ${th('cartes.tool.road')}` : ''}</span></button></li>`).join('')}</ul>
      <fieldset class="field"><legend class="small">${th('rg.pace')}</legend><span class="seg full" role="radiogroup" aria-label="${th('rg.pace')}">${Object.keys(PACES).map((k) => `<label><input type="radio" name="rg-pace" value="${k}" data-a="rg-pace"${k === r.pace ? ' checked' : ''}><span>${esc(ctx.termText(PACES[k].en, PACES[k].fr))}</span></label>`).join('')}</span></fieldset>
      <div class="row wrap rg-btns"><button type="button" class="btn sm ghost" data-a="rg-undo">${icon('undo')}<span>${th('rg.undo')}</span></button><button type="button" class="btn sm" data-a="rg-end">${icon('check')}<span>${th('rg.end')}</span></button></div></div>`;
  } else if (rg.canEdit) {
    moves = `<p class="hint small" data-key="rg-hint">${th('rg.startHint')}</p>${r.home !== null ? `<div class="row"><button type="button" class="btn sm primary" data-a="rg-start" data-i="${r.home}">${icon('home')}<span>${th('rg.startHome')}</span></button></div>` : ''}`;
  }
  const past = r.routes.length ? `<details class="rg-routes" data-key="rg-routes"><summary>${th('rg.routes', { n: r.routes.length })}</summary><ul class="list">${r.routes.map((x, k) => `<li data-key="rgr-${esc(x.id)}"${x.id === ctx.ui.rgRoute ? ' class="on"' : ''}><button type="button" class="mj-linkbtn" data-a="rg-route" data-id="${esc(x.id)}" aria-pressed="${x.id === ctx.ui.rgRoute}"><span class="t">${icon('mjRoute')} ${esc(routeName(ctx, x, k))}${x === cur ? ` <span class="pill ok">${th('rg.inProgress')}</span>` : ''}</span><span class="s">${routeLine(ctx, x)}</span></button>${x.exp ? ` <a class="small" href="${esc(entryHref(ctx, x.exp))}">${th('rg.openExp')}</a>` : ''}</li>`).join('')}</ul></details>` : '';
  const legend = `<div class="row wrap rg-legend" data-key="rg-legend"><label class="check small"><input type="checkbox" data-a="rg-danger-toggle"${ctx.ui.rgDanger !== false ? ' checked' : ''}><span>${th('rg.showDanger')}</span></label>${[1, 2, 3].map((d) => `<span class="rg-key"><span class="rg-sw rg-d${d}" aria-hidden="true"></span><span class="xsmall">${th('rg.danger.' + d)}</span></span>`).join('')}</div>`;
  return `<section class="card inner rg-card" data-key="rg" aria-labelledby="rg-h"><div class="row between"><h2 id="rg-h" class="mj-h3">${icon('mjRoute')} ${th('rg.title')}</h2>${rg.canEdit ? `<button type="button" class="iconbtn sm" data-a="rg-settings" aria-label="${th('rg.settings')}" title="${th('rg.settings')}">${icon('gear')}</button>` : ''}</div>
    ${where}${curBox}${moves}${legend}${past}${isGm(ctx) && terrainMap(m) ? `<div class="row wrap rg-btns">${marches(ctx, map, m)}</div>` : ''}</section>`;
}

// ------------------------------------------------------------ journal d'une case
export function cellHtml(ctx, map, m, rg, i, pins = []) {
  if (!live(rg) || i == null || m.cells[i] === UNKNOWN) return '';
  const { th, icon } = ctx;
  const r = rg.r;
  const c = r.cells[i] || {};
  const d = dangerAt(r, m, i);
  const auto = !Number.isInteger(c.d);
  const dangerRow = `<p class="small" data-key="rgc-d">${icon('flame')} ${th('rg.dangerOf', { level: th('rg.danger.' + d) })}${auto && d > 0 ? ` <span class="muted">${th('rg.byDistance')}</span>` : ''}</p>`;
  const dangerSet = rg.canEdit ? `<div class="rg-dset" role="group" aria-label="${th('rg.setDanger')}" data-key="rgc-dset">${['auto', 0, 1, 2, 3].map((v) => { const onNow = v === 'auto' ? auto : c.d === v; return `<button type="button" class="${onNow ? 'on' : ''}" aria-pressed="${onNow}" data-a="rg-set-danger" data-d="${v}">${th(v === 'auto' ? 'rg.danger.auto' : 'rg.danger.' + v)}</button>`; }).join('')}</div>` : '';
  const log = (c.log || []).length ? `<ul class="rg-list rg-log" data-key="rgc-log">${c.log.map((l) => `<li>${esc(l.text)}${l.gm ? ` <span class="pill line">${icon('eyeoff')}${th('rg.secret')}</span>` : ''}${rg.canEdit ? ` <button type="button" class="iconbtn sm" data-a="rg-unlog" data-id="${esc(l.id)}" aria-label="${th('rg.unlog')}">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>` : '';
  // repères posés dans la case (lieux, rumeurs…), liés à leur fiche quand il y en a une
  const here = pins.filter((p) => !(Array.isArray(p.data?.path) && p.data.path.length > 1) && Number.isFinite(p.data?.x) && cellIdx(m, p) === i);
  const pinsHtml = here.length ? `<p class="small"><b>${th('rg.pinsHere')}</b></p><ul class="rg-list rg-pins">${here.map((p) => `<li>${icon('pin')} ${p.data.entryId ? `<a href="${esc(entryHref(ctx, p.data.entryId))}">${esc(p.title)}</a>` : esc(p.title)}</li>`).join('')}</ul>` : '';
  // expéditions passées par la case, avec leur rapport
  const exps = ctx.use(expKey(ctx)).data?.items || [];
  const passed = r.routes.filter((x) => x.steps.some((s) => s.i === i));
  const passedHtml = passed.length ? `<p class="small"><b>${th('rg.passed')}</b></p><ul class="rg-list rg-passed">${passed.map((x) => {
    const e = x.exp ? exps.find((y) => y.id === x.exp) : null;
    const name = esc(e?.title || routeName(ctx, x, r.routes.indexOf(x)));
    return `<li>${icon('mjRoute')} ${e ? `<a href="${esc(entryHref(ctx, e.id))}">${name}</a>` : name}${e?.data?.reportId ? ` · <a href="${esc(entryHref(ctx, e.data.reportId))}">${th('rg.report')}</a>` : ''}</li>`;
  }).join('')}</ul>` : '';
  const cur = currentRoute(r);
  const near = cur && r.party !== null && r.party !== i && cellDistance(m, r.party, i) === 1;
  const btns = [
    rg.canEdit && near ? `<button type="button" class="btn sm primary" data-a="rg-move" data-i="${i}">${icon('mjFlag')}<span>${th('rg.moveHere')}</span></button>` : '',
    rg.canEdit && r.party !== i ? `<button type="button" class="btn sm" data-a="rg-start" data-i="${i}">${icon('mjRoute')}<span>${th('rg.startHere')}</span></button>` : '',
    rg.canEdit && r.home !== i ? `<button type="button" class="btn sm ghost" data-a="rg-home" data-i="${i}">${icon('home')}<span>${th('rg.setHome')}</span></button>` : '',
    rg.canEdit ? `<button type="button" class="btn sm ghost" data-a="rg-log" data-i="${i}">${icon('note')}<span>${th('rg.log')}</span></button>` : '',
    ctx.role !== 'guest' ? `<button type="button" class="btn sm ghost" data-a="rg-pin" data-i="${i}">${icon('pin')}<span>${th('rg.pinHere')}</span></button>` : '',
  ].filter(Boolean).join('');
  return `<div class="rg-cell" data-key="rgc-${i}">${r.home === i ? `<p class="small">${icon('home')} ${th('rg.isHome')}</p>` : ''}${dangerRow}${dangerSet}${log}${pinsHtml}${passedHtml}${btns ? `<div class="row wrap rg-btns">${btns}</div>` : ''}</div>`;
}
/** Case d'un repère (posé en proportions de la scène). */
const cellIdx = (m, p) => cellAt(m, p.data.x * m.width, p.data.y * m.height);

// ------------------------------------------------------------ actions
async function send(ctx, map, body) {
  const res = await ctx.api.post(regionKey(ctx, map.id), body, { queue: false });
  ctx.store.set(regionKey(ctx, map.id), res);
  return res;
}
const fail = (ctx, e) => ctx.toast(e.message, { type: 'warn' });

async function afterMove(ctx, map, m, res) {
  const o = res.offer;
  const r = res.region;
  const cell = cellName(m, r.party);
  const terrain = terrainText(ctx, o.terrain);
  ctx.announce(ctx.t('rg.moved', { cell, terrain, time: span(ctx, o.min) }));
  if (r.clock && timeState(ctx).clock) await passTime(ctx, o.min);
  else ctx.toast(ctx.t('rg.moved', { cell, terrain, time: span(ctx, o.min) }), { type: 'ok' });
  if (r.enc === 'off') return;
  if (r.enc === 'ask') {
    const pick = await choose(ctx, { title: ctx.t('rg.enc.askTitle'), text: ctx.t('rg.enc.ask', { terrain, level: ctx.t('rg.danger.' + o.danger), need: o.need }), options: [['roll', ctx.t('rg.enc.roll'), 'primary'], ['skip', ctx.t('rg.enc.skip')]] });
    if (pick !== 'roll') return;
  }
  let rr;
  try { rr = (await send(ctx, map, { op: 'roll' })).roll; } catch (e) { fail(ctx, e); return; }
  ctx.play('dice');
  if (!rr.hit) { ctx.toast(ctx.t('rg.enc.miss', { roll: rr.roll, need: rr.need }), { type: 'ok' }); return; }
  const pick = await choose(ctx, { title: ctx.t('rg.enc.hitTitle'), text: ctx.t('rg.enc.hit', { roll: rr.roll, need: rr.need }), options: [['draw', ctx.t('rg.enc.draw', { env: ctx.t('rnd.env.' + rr.env).toLowerCase(), diff: ctx.t('mj.enc.diff.' + rr.diff).toLowerCase() }), 'primary'], ['log', ctx.t('rg.log')]] });
  if (pick === 'draw') {
    // 4.0 (poids-2) : tirage de l'écran Rencontres, chargé (morceau, feuille, textes) au moment du tirage
    try { await loadView('rencontres'); (await import('./rencontres.js')).randomEncounter(ctx, { env: rr.env, diff: rr.diff }); } catch (e) {
      console.error(e);
      ctx.toast(ctx.t(typeof navigator !== 'undefined' && navigator.onLine === false ? 'app.lazy.partOffline' : 'app.lazy.partFail'), { type: 'error' });
    }
  } else if (pick === 'log') await logForm(ctx, map, rr.cell);
}

async function logForm(ctx, map, i) {
  const v = await ctx.form({
    title: ctx.t('rg.logTitle'), ok: ctx.t('ui.save'),
    fields: [{ id: 'text', label: ctx.t('rg.logText'), type: 'textarea', rows: 3, maxlength: REGION_LIMITS.text, required: true, full: true, placeholder: ctx.t('rg.logPh') }, { id: 'gm', label: ctx.t('rg.logSecret'), type: 'checkbox', value: false }],
  });
  if (!v) return;
  try { await send(ctx, map, { op: 'log', cell: i, text: v.text, gm: !!v.gm }); ctx.toast(ctx.t('rg.logged'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
}

async function startForm(ctx, map, m, i) {
  const exps = (ctx.store.get(expKey(ctx))?.items || []).filter((e) => e.data?.status !== 'cancelled')
    .sort((a, b) => (a.data?.status === 'scheduled' ? 0 : 1) - (b.data?.status === 'scheduled' ? 0 : 1) || String(b.data?.date || '').localeCompare(String(a.data?.date || '')));
  const v = await ctx.form({
    title: ctx.t('rg.startTitle', { cell: cellName(m, i) }), ok: ctx.t('rg.startOk'),
    intro: `<p class="hint">${ctx.th('rg.startIntro')}</p>`,
    fields: [
      { id: 'exp', label: ctx.t('rg.startExp'), type: 'select', options: [['', ctx.t('rg.noExp')], ...exps.map((e) => [e.id, e.title])], value: exps.find((e) => e.data?.status === 'scheduled')?.id || '', full: true },
      { id: 'title', label: ctx.t('rg.startName'), maxlength: REGION_LIMITS.title, full: true, hint: ctx.t('rg.startNameHint') },
    ],
  });
  if (!v) return;
  try {
    await send(ctx, map, { op: 'start', at: i, exp: v.exp || null, title: v.title || '' });
    ctx.set({ cell: null, rgRoute: null });
    ctx.toast(ctx.t('rg.started', { cell: cellName(m, i) }), { type: 'ok' });
  } catch (e) { fail(ctx, e); }
}

async function settingsForm(ctx, map, r, enabling) {
  const v = await ctx.form({
    title: ctx.t('rg.settings'), ok: ctx.t(enabling ? 'rg.enable' : 'ui.save'),
    intro: `<p class="hint">${ctx.th('rg.settingsIntro')}</p>`,
    fields: [
      { id: 'on', label: ctx.t('rg.on'), type: 'checkbox', value: enabling || r.on },
      { id: 'miles', label: ctx.t('rg.miles'), type: 'number', min: 1, max: REGION_LIMITS.miles, value: r.miles, required: true, hint: ctx.t('rg.milesHint') },
      { id: 'pace', label: ctx.t('rg.pace'), type: 'select', options: Object.keys(PACES).map((k) => [k, ctx.termText(PACES[k].en, PACES[k].fr)]), value: r.pace },
      { id: 'sight', label: ctx.t('rg.sight'), type: 'select', options: [0, 1, 2].map((k) => [String(k), ctx.t('rg.sight.' + k)]), value: String(r.sight) },
      { id: 'dist', label: ctx.t('rg.dist'), type: 'number', min: 0, max: REGION_LIMITS.dist, value: r.dist, hint: ctx.t('rg.distHint') },
      { id: 'enc', label: ctx.t('rg.encMode'), type: 'select', options: ENC_MODES.map((k) => [k, ctx.t('rg.encMode.' + k)]), value: r.enc },
      { id: 'clock', label: ctx.t('rg.clock'), type: 'checkbox', value: r.clock, hint: ctx.t('rg.clockHint') },
    ],
    validate: (x) => (Number.isInteger(x.miles) && x.miles >= 1 && x.miles <= REGION_LIMITS.miles ? '' : ctx.t('rg.err.miles')),
  });
  if (!v) return;
  try {
    await send(ctx, map, { op: 'settings', on: !!v.on, miles: v.miles, pace: v.pace, sight: Number(v.sight), dist: Number(v.dist) || 0, enc: v.enc, clock: !!v.clock });
    ctx.toast(ctx.t(v.on ? 'rg.saved' : 'rg.off'), { type: 'ok' });
  } catch (e) { fail(ctx, e); }
}

/** Actions de la vue Carte. env : { curMap(ctx), model(ctx, map), pinAt(ctx, map, i) }. */
export function regionActions(env) {
  const cur = (ctx) => { const map = env.curMap(ctx); const m = map ? env.model(ctx, map) : null; const r = map ? ctx.store.get(regionKey(ctx, map.id))?.region : null; return map && m && r ? { map, m, r } : null; };
  return {
    'rg-settings': async (el, ctx) => { const c = cur(ctx); if (c) await settingsForm(ctx, c.map, c.r, el.dataset.on === '1'); },
    'rg-start': async (el, ctx) => { const c = cur(ctx); if (c) await startForm(ctx, c.map, c.m, Number(el.dataset.i)); },
    'rg-move': async (el, ctx) => {
      const c = cur(ctx);
      if (!c || el.disabled) return;
      el.disabled = true;
      let res;
      try { res = await send(ctx, c.map, { op: 'move', to: Number(el.dataset.i) }); } catch (e) { el.disabled = false; fail(ctx, e); return; }
      if (ctx.ui.cell != null) ctx.set({ cell: null });
      await afterMove(ctx, c.map, c.m, res);
    },
    'rg-pace': async (el, ctx) => { const c = cur(ctx); if (c && PACES[el.value]) { try { await send(ctx, c.map, { op: 'settings', pace: el.value }); } catch (e) { fail(ctx, e); } } },
    'rg-undo': async (el, ctx) => {
      const c = cur(ctx);
      if (!c) return;
      try { await send(ctx, c.map, { op: 'undo' }); ctx.toast(ctx.t('rg.undone'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
    },
    'rg-end': async (el, ctx) => {
      const c = cur(ctx);
      if (!c || !(await ctx.confirm(ctx.t('rg.endQ'), { ok: ctx.t('rg.end') }))) return;
      try { await send(ctx, c.map, { op: 'end' }); ctx.toast(ctx.t('rg.ended'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
    },
    'rg-home': async (el, ctx) => { const c = cur(ctx); if (c) { try { await send(ctx, c.map, { op: 'settings', home: Number(el.dataset.i) }); ctx.toast(ctx.t('rg.homeSet', { cell: cellName(c.m, Number(el.dataset.i)) }), { type: 'ok' }); } catch (e) { fail(ctx, e); } } },
    'rg-set-danger': async (el, ctx) => {
      const c = cur(ctx);
      if (!c || ctx.ui.cell == null) return;
      const d = el.dataset.d === 'auto' ? null : Number(el.dataset.d);
      try { await send(ctx, c.map, { op: 'danger', cell: ctx.ui.cell, level: d }); } catch (e) { fail(ctx, e); }
    },
    'rg-log': async (el, ctx) => { const c = cur(ctx); if (c) await logForm(ctx, c.map, Number(el.dataset.i)); },
    'rg-unlog': async (el, ctx) => {
      const c = cur(ctx);
      if (!c || ctx.ui.cell == null || !(await ctx.confirm(ctx.t('rg.unlogQ'), { danger: true, ok: ctx.t('rg.unlog') }))) return;
      try { await send(ctx, c.map, { op: 'unlog', cell: ctx.ui.cell, id: el.dataset.id }); } catch (e) { fail(ctx, e); }
    },
    'rg-pin': async (el, ctx) => { const c = cur(ctx); if (c) await env.pinAt(ctx, c.map, Number(el.dataset.i)); },
    'rg-route': (el, ctx) => ctx.set({ rgRoute: ctx.ui.rgRoute === el.dataset.id ? null : el.dataset.id }),
    'rg-danger-toggle': (el, ctx) => ctx.set({ rgDanger: !!el.checked }),
  };
}
