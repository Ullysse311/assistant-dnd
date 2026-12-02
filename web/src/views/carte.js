/* Carte collaborative : image envoyée (fichier) + entrée map ; repères (entrées pin enfants : x, y entre 0 et 1, lien
   vers une fiche lieu), chemins parcourus (pin avec data.path), zones (pin avec data.r). Les repères et zones du MJ
   naissent cachés (visibilité gm, revealed false) et se révèlent d'un geste (visibilité group : tout le monde est
   prévenu). Zoom et déplacement au doigt, à la souris, aux boutons et au clavier ; liste des repères à côté. */
import { isGm, canCreate, head, skel, errBox, emptyBox, byline, assetUrl, uploadFile, imageSize, MAX_MB, refreshEntries, patchData, confirmPublish, visPill,
  installPanZoom, pzStyle, pzTools, pzAction, pzKeys, pzFocus, pzPoint, pzJustDragged, WIKI_TYPES, datalist, findByTitle, entryHref } from './_mj.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';

const mapsKey = (ctx) => ctx.path('/entries?type=map&limit=50&full=1');
const pinsKey = (ctx, id) => ctx.path(`/entries?type=pin&parent=${encodeURIComponent(id)}&limit=500&full=1`);
const placesKey = (ctx) => ctx.path(`/entries?type=${WIKI_TYPES}&limit=300&sort=title`);
const kindOf = (p) => (Array.isArray(p.data?.path) && p.data.path.length > 1 ? 'path' : Number(p.data?.r) > 0 ? 'zone' : 'pin');
const hiddenPin = (p) => p.visibility !== 'group';
const pct = (v) => `${(Math.min(1, Math.max(0, Number(v) || 0)) * 100).toFixed(3)}%`;

function currentMap(ctx, maps) {
  const id = ctx.ui.mapId || ctx.route.id;
  return maps.find((m) => m.id === id) || maps[0] || null;
}

function stage(ctx, map, pins) {
  const { th } = ctx;
  const id = `map-${map.id}`;
  const W = Number(map.data?.width) || 1200, H = Number(map.data?.height) || 900;
  const ratio = H / W;
  const mode = ctx.ui.mode || '';
  const draft = ctx.ui.draft || [];
  const sel = ctx.ui.sel;
  const img = map.data?.image ? `<img class="mj-map-img" src="${esc(assetUrl(ctx, map.data.image))}" alt="" draggable="false" data-a="map-tap" decoding="async">`
    : `<svg class="mj-map-img mj-map-blank" viewBox="0 0 100 ${Math.round(100 * ratio)}" preserveAspectRatio="none" data-a="map-tap" aria-hidden="true"><defs><pattern id="mj-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="currentColor" stroke-width=".25" opacity=".35"/></pattern></defs><rect width="100%" height="100%" fill="url(#mj-grid)"/></svg>`;
  const svg = `<svg class="mj-map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    ${pins.filter((p) => kindOf(p) === 'zone').map((p) => `<ellipse class="mj-zone${hiddenPin(p) ? ' hid' : ''}${p.id === sel ? ' sel' : ''}" cx="${(p.data.x * 100).toFixed(2)}" cy="${(p.data.y * 100).toFixed(2)}" rx="${(p.data.r * 100).toFixed(2)}" ry="${(p.data.r * 100 / ratio).toFixed(2)}" vector-effect="non-scaling-stroke"/>`).join('')}
    ${pins.filter((p) => kindOf(p) === 'path').map((p) => `<polyline class="mj-path${hiddenPin(p) ? ' hid' : ''}${p.id === sel ? ' sel' : ''}" points="${p.data.path.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ')}" vector-effect="non-scaling-stroke"/>`).join('')}
    ${draft.length ? `<polyline class="mj-path draft" points="${draft.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ')}" vector-effect="non-scaling-stroke"/>` : ''}
  </svg>`;
  const markers = pins.map((p) => {
    const k = kindOf(p);
    const x = k === 'path' ? p.data.path[p.data.path.length - 1][0] : p.data.x;
    const y = k === 'path' ? p.data.path[p.data.path.length - 1][1] : p.data.y;
    return `<button type="button" class="mj-pin mj-pin-${k}${hiddenPin(p) ? ' hid' : ''}${p.id === sel ? ' sel' : ''}" style="left:${pct(x)};top:${pct(y)}" data-a="map-pin" data-id="${esc(p.id)}" aria-label="${esc(p.title)}${hiddenPin(p) ? ` (${th(p.visibility === 'gm' ? 'mj.map.hiddenShort' : 'vis.private')})` : ''}" title="${esc(p.title)}">${ctx.icon(k === 'path' ? 'mjRoute' : k === 'zone' ? 'mjZone' : 'pin')}${hiddenPin(p) ? `<i class="mj-pin-hid">${ctx.icon('eyeoff')}</i>` : ''}</button>`;
  }).join('');
  const draftDots = draft.map(([x, y], i) => `<span class="mj-dot-draft" style="left:${pct(x)};top:${pct(y)}" aria-hidden="true">${i + 1}</span>`).join('');
  return `<div class="mj-map-stage${mode ? ' mode-' + mode : ''}">
    <div class="mj-pz mj-pz-map" data-pz="${esc(id)}" data-wheel="1" tabindex="0" data-keys="pz" role="application" aria-roledescription="${th('mj.map.roledesc')}" aria-label="${th('mj.map.stageLabel', { title: map.title })}" style="aspect-ratio:${W} / ${H};width:min(100%, calc(72vh * ${(W / H).toFixed(4)}))">
      <div class="mj-pz-layer" style="${pzStyle(id)}">${img}${svg}${markers}${draftDots}</div>
    </div></div>`;
}

function toolbar(ctx, map) {
  const { th, icon } = ctx;
  const mode = ctx.ui.mode || '';
  const id = `map-${map.id}`;
  const can = canCreate(ctx) && (map.visibility === 'group' || map.mine);
  const modeBtn = (m, ic, key) => `<button type="button" class="btn sm${mode === m ? ' primary' : ''}" aria-pressed="${mode === m}" data-a="map-mode" data-m="${m}">${icon(ic)}<span>${th(key)}</span></button>`;
  return `<div class="row between mj-map-bar" data-key="bar">${pzTools(ctx, id)}
    ${can ? `<div class="row">${modeBtn('pin', 'pin', 'mj.map.addPin')}${modeBtn('path', 'mjRoute', 'mj.map.addPath')}${isGm(ctx) ? modeBtn('zone', 'mjZone', 'mj.map.addZone') : ''}</div>` : ''}</div>
    ${mode ? `<div class="banner mj-map-hint" role="status" data-key="hint">${icon('pin')}<span class="grow">${th('mj.map.hint.' + mode)}</span>${mode === 'path' ? `<button type="button" class="btn sm primary" data-a="map-path-done"${(ctx.ui.draft || []).length < 2 ? ' disabled' : ''}>${icon('check')}<span>${th('mj.map.finishPath')}</span></button>` : ''}<button type="button" class="btn sm ghost" data-a="map-mode" data-m="">${th('ui.cancel')}</button></div>` : ''}`;
}

function side(ctx, map, pins, places) {
  const { th, icon } = ctx;
  const sel = pins.find((p) => p.id === ctx.ui.sel);
  const gm = isGm(ctx);
  const list = pins.length ? `<ul class="list mj-pin-list">${pins.map((p) => `<li data-key="pl-${esc(p.id)}"${p.id === ctx.ui.sel ? ' class="on"' : ''}><button type="button" class="mj-linkbtn" data-a="map-focus" data-id="${esc(p.id)}"><span class="t">${icon(kindOf(p) === 'path' ? 'mjRoute' : kindOf(p) === 'zone' ? 'mjZone' : 'pin')} ${esc(p.title)}</span><span class="s">${hiddenPin(p) ? `${icon('eyeoff')} ${th(p.visibility === 'gm' ? 'mj.map.hidden' : 'vis.private')}` : esc(p.ownerName || '')}</span></button></li>`).join('')}</ul>`
    : `<p class="muted small">${th('mj.map.noPins')}</p>`;
  let detail = '';
  if (sel) {
    const linked = sel.data?.entryId ? places.find((x) => x.id === sel.data.entryId) : null;
    detail = `<div class="card inner mj-pin-detail" data-key="det-${esc(sel.id)}" aria-live="polite"><div class="row between"><b>${esc(sel.title)}</b>${visPill(ctx, sel)}</div>
      ${sel.body ? `<div class="prose small">${ctx.md(sel.body)}</div>` : ''}
      ${linked ? `<p class="small">${icon('link')} <a href="${esc(entryHref(ctx, linked.id))}">${esc(linked.title)}</a></p>` : ''}
      ${byline(ctx, sel, { verb: sel.revealedAt && gm ? 'revealed' : 'by' })}
      <div class="row end">${sel.mine && hiddenPin(sel) ? `<button type="button" class="btn sm primary" data-a="map-reveal" data-id="${esc(sel.id)}">${icon('eye')}<span>${th(gm ? 'mj.map.reveal' : 'mj.publish.ok')}</span></button>` : ''}
        ${sel.mine && !hiddenPin(sel) && gm ? `<button type="button" class="btn sm ghost" data-a="map-hide" data-id="${esc(sel.id)}">${icon('eyeoff')}<span>${th('mj.map.hide')}</span></button>` : ''}
        ${sel.mine ? `<button type="button" class="iconbtn sm" data-a="map-pin-del" data-id="${esc(sel.id)}" aria-label="${th('mj.map.deletePin', { title: sel.title })}">${icon('trash')}</button>` : ''}</div></div>`;
  }
  return `<aside class="mj-map-side" data-key="side" aria-labelledby="map-side-h"><h2 id="map-side-h" class="mj-h3">${th('mj.map.pins', { n: pins.length })}</h2>${detail}${list}</aside>`;
}

/** Nouvelle carte : image (facultative : sinon parchemin quadrillé), titre, visibilité. */
function newMapSheet(ctx) {
  const defVis = ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private';
  const s = sheet({
    title: `${ctx.icon('map')} ${ctx.th('mj.map.new')}`, wide: true,
    body: `<form class="form" novalidate><div class="field full"><label for="map-title">${ctx.th('mj.titleField')} <span class="req" aria-hidden="true">*</span></label><input id="map-title" name="title" maxlength="160" required autocomplete="off"></div>
      <div class="field full"><label for="map-file">${ctx.th('mj.map.image')}</label><input id="map-file" name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"><span class="hint">${ctx.th('mj.map.imageHint', { n: MAX_MB })}</span></div>
      <fieldset class="field full"><legend>${ctx.th('mj.visibility')}</legend><div class="seg"><label><input type="radio" name="vis" value="private"${defVis === 'private' ? ' checked' : ''}><span>${ctx.icon('lock')}${ctx.th('vis.private')}</span></label><label><input type="radio" name="vis" value="group"${defVis === 'group' ? ' checked' : ''}><span>${ctx.icon('users')}${ctx.th('vis.group')}</span></label></div></fieldset>
      <div class="form-err" role="alert"></div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('mj.map.create')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const el = (n) => f.querySelector(`[name="${n}"]`);
  setTimeout(() => el('title')?.focus(), 40);
  const ok = s.el.querySelector('[data-ok]');
  const submit = async (ev) => {
    ev?.preventDefault();
    const err = (m) => { f.querySelector('.form-err').textContent = m; };
    const title = el('title').value.trim();
    if (!title) { err(ctx.t('ui.required', { label: ctx.t('mj.titleField') })); el('title').focus(); return; }
    const file = el('file').files?.[0] || null;
    if (file && file.size > MAX_MB * 1024 * 1024) { err(ctx.t('mj.doc.tooBig', { n: MAX_MB })); return; }
    const visibility = f.querySelector('input[name="vis"]:checked')?.value === 'group' ? 'group' : 'private';
    if (visibility === 'group' && !(await confirmPublish(ctx, ctx.t('mj.map.publishConfirm')))) return;
    ok.disabled = true;
    try {
      const data = {};
      if (file) {
        const size = await imageSize(file);
        const a = await uploadFile(ctx, file, visibility);
        Object.assign(data, { image: a.id, ...(size || {}) });
      }
      const m = await ctx.api.post(ctx.path('/entries'), { type: 'map', title, visibility, data }, { queue: false, label: 'note' });
      refreshEntries(ctx);
      ctx.set({ mapId: m.id, sel: null, mode: '' });
      s.close(true);
      ctx.toast(ctx.t('mj.map.created', { title }), { type: 'ok' });
    } catch (x) { ok.disabled = false; err(x.message); }
  };
  f.addEventListener('submit', submit);
  ok.onclick = submit;
}

/** Formulaire d'un repère, d'un chemin ou d'une zone, puis création (MJ : caché par défaut). */
async function pinForm(ctx, map, kind, geo) {
  const places = ctx.store.get(placesKey(ctx))?.items || [];
  const gm = isGm(ctx);
  const opts = gm ? [['gm', ctx.t('mj.map.visHidden')], ['group', ctx.t('mj.map.visShown')]] : [['private', ctx.t('vis.private')], ['group', ctx.t('vis.group')]];
  const def = gm ? 'gm' : map.visibility === 'group' && ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private';
  const fields = [
    { id: 'title', label: ctx.t('mj.titleField'), required: true, maxlength: 160, autofocus: true, full: true },
    { id: 'link', label: ctx.t('mj.map.linkPlace'), maxlength: 160, placeholder: ctx.t('mj.prep.linkPh'), full: true },
    ...(kind === 'zone' ? [{ id: 'r', label: ctx.t('mj.map.radius'), type: 'number', min: 1, max: 50, value: 8, hint: ctx.t('mj.map.radiusHint') }] : []),
    { id: 'body', label: ctx.t('mj.map.note'), type: 'textarea', rows: 3, maxlength: 4000, full: true },
    { id: 'vis', label: ctx.t('mj.visibility'), type: 'seg', options: opts, value: def, full: true },
  ];
  const v = await ctx.form({
    title: ctx.t('mj.map.newTitle.' + kind), fields, ok: ctx.t('mj.add'),
    intro: datalist(ctx, 'map-places', places),
    validate: (x) => (x.link && !findByTitle(places, x.link) ? ctx.t('mj.prep.linkUnknown') : ''),
    onMount: (s) => s.el.querySelector('#f-link')?.setAttribute('list', 'map-places'),
  });
  if (!v) return false;
  const visibility = ['gm', 'group', 'private'].includes(v.vis) ? v.vis : 'private';
  if (visibility === 'group' && !gm && !(await confirmPublish(ctx))) return false;
  const target = v.link ? findByTitle(places, v.link) : null;
  const data = { ...geo, entryId: target?.id || null, revealed: visibility === 'group', kind };
  if (kind === 'zone') data.r = Math.max(0.01, Math.min(0.5, (Number(v.r) || 8) / 100));
  await ctx.api.post(ctx.path('/entries'), { type: 'pin', title: v.title, body: v.body, visibility, parentId: map.id, data }, { queue: false, label: 'note' });
  refreshEntries(ctx);
  ctx.toast(ctx.t(visibility === 'gm' ? 'mj.map.addedHidden' : 'mj.map.added', { title: v.title }), { type: 'ok' });
  return true;
}

const findMap = (ctx, id) => (ctx.store.get(mapsKey(ctx))?.items || []).find((x) => x.id === id);
const findPin = (ctx, id) => { const m = currentMap(ctx, ctx.store.get(mapsKey(ctx))?.items || []); return m ? (ctx.store.get(pinsKey(ctx, m.id))?.items || []).find((x) => x.id === id) : null; };

export default {
  id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34,
  onEnter() { installPanZoom(); },
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(mapsKey(ctx));
    const tools = canCreate(ctx) ? `<button type="button" class="btn primary" data-a="map-new">${icon('plus')}<span>${th('mj.map.new')}</span></button>` : '';
    if (q.loading) return `${head(ctx, 'nav.carte', 'mj.map.intro', tools)}${skel(2)}`;
    if (q.error) return `${head(ctx, 'nav.carte', 'mj.map.intro', tools)}${errBox(ctx, q.error)}`;
    const maps = q.data?.items || [];
    const map = currentMap(ctx, maps);
    if (!map) return `${head(ctx, 'nav.carte', 'mj.map.intro', tools)}${emptyBox(ctx, 'mj.map.empty', tools)}`;
    const pq = ctx.use(pinsKey(ctx, map.id));
    const places = ctx.use(placesKey(ctx)).data?.items || [];
    const pins = pq.data?.items || [];
    const picker = maps.length > 1 ? `<label class="sr" for="map-pick">${th('mj.map.choose')}</label><select id="map-pick" data-a="map-pick" class="mj-map-pick">${maps.map((m) => `<option value="${esc(m.id)}"${m.id === map.id ? ' selected' : ''}>${esc(m.title)}</option>`).join('')}</select>` : '';
    return `${head(ctx, 'nav.carte', 'mj.map.intro', tools)}
      <div class="row between" data-key="mhead"><div class="row">${picker}<h2 class="mj-h2">${esc(map.title)}</h2>${visPill(ctx, map)}</div>
        ${map.mine && map.visibility !== 'group' ? `<button type="button" class="btn sm" data-a="map-publish" data-id="${esc(map.id)}">${icon('users')}<span>${th('mj.publish.ok')}</span></button>` : ''}</div>
      <div class="mj-map" data-key="map-${esc(map.id)}"><div class="mj-map-main">${toolbar(ctx, map)}${pq.loading ? skel(1) : pq.error ? errBox(ctx, pq.error) : stage(ctx, map, pins)}<p class="hint">${th('mj.zoom.hint')}</p></div>${side(ctx, map, pins, places)}</div>`;
  },
  keys: { pz: (ev, el) => pzKeys(ev, el) },
  actions: {
    'mj-pz': (el) => pzAction(el),
    'map-new': (el, ctx) => newMapSheet(ctx),
    'map-pick': (el, ctx) => ctx.set({ mapId: el.value, sel: null, mode: '', draft: [] }),
    'map-mode': (el, ctx) => { ctx.set({ mode: ctx.ui.mode === el.dataset.m ? '' : el.dataset.m, draft: [] }); },
    'map-tap': async (el, ctx, ev) => {
      if (pzJustDragged()) return;
      const mode = ctx.ui.mode;
      if (!mode) { if (ctx.ui.sel) ctx.set({ sel: null }); return; }
      const map = currentMap(ctx, ctx.store.get(mapsKey(ctx))?.items || []);
      if (!map) return;
      const p = pzPoint(el, ev);
      const pt = [Number(p.x.toFixed(4)), Number(p.y.toFixed(4))];
      if (mode === 'path') { ctx.set({ draft: [...(ctx.ui.draft || []), pt] }); return; }
      const ok = await pinForm(ctx, map, mode, { x: pt[0], y: pt[1] });
      if (ok) ctx.set({ mode: '' });
    },
    'map-path-done': async (el, ctx) => {
      const map = currentMap(ctx, ctx.store.get(mapsKey(ctx))?.items || []);
      const draft = ctx.ui.draft || [];
      if (!map || draft.length < 2) return;
      const ok = await pinForm(ctx, map, 'path', { x: draft[0][0], y: draft[0][1], path: draft });
      if (ok) ctx.set({ mode: '', draft: [] });
    },
    'map-pin': (el, ctx) => { if (!pzJustDragged()) ctx.set({ sel: ctx.ui.sel === el.dataset.id ? null : el.dataset.id }); },
    'map-focus': (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      const map = currentMap(ctx, ctx.store.get(mapsKey(ctx))?.items || []);
      if (!p || !map) return;
      ctx.set({ sel: p.id });
      const k = kindOf(p);
      const [x, y] = k === 'path' ? p.data.path[0] : [p.data.x, p.data.y];
      requestAnimationFrame(() => pzFocus(`map-${map.id}`, x, y, k === 'zone' ? 1.5 : 2.5));
    },
    'map-reveal': async (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      if (!p) return;
      const gm = isGm(ctx);
      if (!(await ctx.confirm(ctx.t(gm ? 'mj.map.revealQ' : 'mj.map.publishPinQ', { title: p.title }), { title: ctx.t(gm ? 'mj.map.reveal' : 'mj.publish.title'), ok: ctx.t(gm ? 'mj.map.reveal' : 'mj.publish.ok') }))) return;
      await patchData(ctx, p, (d) => ({ ...d, revealed: true }), { extra: { visibility: 'group' } });
      ctx.toast(ctx.t('mj.map.revealed', { title: p.title }), { type: 'ok' });
      ctx.pushUndo(ctx.t('mj.map.reveal'), async () => { const cur = await ctx.api.get(ctx.path(`/entries/${p.id}`)); await patchData(ctx, cur, (d) => ({ ...d, revealed: false }), { extra: { visibility: gm ? 'gm' : 'private' } }); });
    },
    'map-hide': async (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      if (!p || !(await ctx.confirm(ctx.t('mj.map.hideQ', { title: p.title }), { ok: ctx.t('mj.map.hide') }))) return;
      await patchData(ctx, p, (d) => ({ ...d, revealed: false }), { extra: { visibility: 'gm' } });
    },
    'map-pin-del': async (el, ctx) => {
      const p = findPin(ctx, el.dataset.id);
      if (!p || !(await ctx.confirm(ctx.t('mj.map.deletePinQ', { title: p.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${p.id}`), { queue: false });
      ctx.set({ sel: null });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${p.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      ctx.pushUndo(ctx.t('mj.map.pinDeleted'), restore);
      ctx.toast(ctx.t('mj.map.pinDeleted'), { action: { label: ctx.t('mj.undo'), run: restore } });
    },
    'map-publish': async (el, ctx) => {
      const m = findMap(ctx, el.dataset.id);
      if (!m || !(await confirmPublish(ctx, ctx.t('mj.map.publishConfirm')))) return;
      if (m.data?.image) await ctx.api.patch(ctx.path(`/assets/${m.data.image}`), { visibility: 'group' }, { queue: false });
      await ctx.api.post(ctx.path(`/entries/${m.id}/visibility`), { visibility: 'group' }, { queue: false });
      refreshEntries(ctx);
      ctx.toast(ctx.t('mj.map.published', { title: m.title }), { type: 'ok' });
    },
  },
};
