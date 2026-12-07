/* Relations : qui connaît qui, attitude de chaque PNJ envers chaque personnage (entrées « relation » : from, to,
   attitude de −3 à 3, note), réputation auprès des factions (faction.data.reputation). Liste lisible sur
   téléphone, matrice sur PC, et un petit graphe (personnages ↔ PNJ) quand il reste lisible. */
import * as W from './_wiki.js';
import { attitude, attitudeTone } from './_wikilib.js';

const relKey = (ctx) => ctx.path('/entries?type=relation&limit=500&full=1');
const npcKey = (ctx) => ctx.path('/entries?type=npc&visibility=group&limit=300&sort=title');
const facKey = (ctx) => ctx.path('/entries?type=faction&visibility=group&limit=200&sort=title&full=1');
const LEVELS = [-3, -2, -1, 0, 1, 2, 3];
const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

function attChip(ctx, n, { label = true } = {}) {
  if (n == null) return `<span class="wk-att wk-att-none" aria-label="${ctx.th('wiki.rel.unknown')}">·</span>`;
  return `<span class="wk-att wk-att-${attitudeTone(n) || 'mid'}" title="${ctx.th('wiki.att.' + n)}"><b>${sign(n)}</b>${label ? `<span>${ctx.th('wiki.att.' + n)}</span>` : `<span class="sr">${ctx.th('wiki.att.' + n)}</span>`}</span>`;
}

/** Sélecteur d'attitude (feuille) : renvoie { attitude, note } ou null. */
function attitudeSheet(ctx, { title, value, note }) {
  return new Promise((res) => {
    const s = ctx.sheet({
      title: `${ctx.icon('wkGraph')} ${ctx.esc(title)}`,
      body: `<fieldset class="field"><legend>${ctx.th('wiki.rel.attitude')}</legend><div class="wk-attpick" role="radiogroup">${LEVELS.map((n) => `<label><input type="radio" name="att" value="${n}"${n === value ? ' checked' : ''}><span class="wk-att wk-att-${attitudeTone(n) || 'mid'}"><b>${sign(n)}</b><span>${ctx.th('wiki.att.' + n)}</span></span></label>`).join('')}</div></fieldset>
        <div class="field"><label for="wk-rel-note">${ctx.th('wiki.rel.note')}</label><input id="wk-rel-note" type="text" maxlength="300" value="${ctx.esc(note || '')}" placeholder="${ctx.th('wiki.rel.notePh')}"></div>`,
      foot: `${value != null ? `<button type="button" class="btn ghost danger" data-clear>${ctx.th('wiki.rel.forget')}</button>` : ''}<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.th('ui.save')}</button>`,
      onClose: (v) => res(v ?? null),
    });
    s.el.querySelector(`input[name="att"]:checked`)?.focus();
    s.el.querySelector('[data-ok]').onclick = () => {
      const v = s.el.querySelector('input[name="att"]:checked')?.value;
      if (v == null) { s.el.querySelector('input[name="att"]')?.focus(); return; }
      s.close({ attitude: Number(v), note: s.el.querySelector('#wk-rel-note').value.trim() });
    };
    s.el.querySelector('[data-clear]')?.addEventListener('click', () => s.close({ clear: true }));
  });
}

function graphSvg(ctx, chars, npcs, rels) {
  const { esc } = ctx;
  if (!chars.length || !npcs.length || npcs.length > 24) return '';
  const H = Math.max(chars.length, npcs.length) * 44 + 30;
  const W_ = 620, x1 = 160, x2 = 460;
  const yAt = (i, n) => (n === 1 ? H / 2 : 24 + i * ((H - 48) / (n - 1)));
  const yC = (i) => yAt(i, chars.length);
  const yN = (i) => yAt(i, npcs.length);
  const color = (n) => (n <= -2 ? 'var(--bad)' : n < 0 ? 'var(--warn)' : n > 0 ? 'var(--ok)' : 'var(--muted)');
  const lines = rels.map((r) => {
    const i = npcs.findIndex((n) => n.id === r.npc), j = chars.findIndex((c) => c.id === r.char);
    if (i < 0 || j < 0) return '';
    return `<line x1="${x2}" y1="${yN(i)}" x2="${x1}" y2="${yC(j)}" stroke="${color(r.att)}" stroke-width="${1.5 + Math.abs(r.att)}" stroke-linecap="round"${r.att === 0 ? ' stroke-dasharray="4 4"' : ''} opacity=".85"/>`;
  }).join('');
  const label = (x, y, text, anchor) => `<circle cx="${x}" cy="${y}" r="6" fill="var(--brand)"/><text x="${anchor === 'end' ? x - 12 : x + 12}" y="${y + 5}" text-anchor="${anchor}" fill="var(--ink)" font-size="14">${esc(text.length > 22 ? text.slice(0, 21) + '…' : text)}</text>`;
  return `<figure class="card wk-graph" data-key="graph"><svg viewBox="0 0 ${W_} ${H}" role="img" aria-label="${ctx.th('wiki.rel.graphLabel', { n: rels.length })}">${lines}${chars.map((c, j) => label(x1, yC(j), c.name, 'end')).join('')}${npcs.map((n, i) => label(x2, yN(i), n.title, 'start')).join('')}</svg>
    <figcaption class="small muted">${ctx.th('wiki.rel.graphCaption')}</figcaption></figure>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'relations', title: 'nav.relations', icon: 'wkGraph', nav: true, order: 44 };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    const rq = ctx.use(relKey(ctx));
    const nq = ctx.use(npcKey(ctx));
    const fq = ctx.use(facKey(ctx));
    const chars = W.useChars(ctx).filter((c) => c.status !== 'dead' && c.status !== 'retired');
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.relations')}</h1><p>${th('wiki.rel.intro')}</p></div></header>`;
    if (rq.loading || nq.loading) return head + W.subnav(ctx, 'relations') + W.skelCards(2);
    if (rq.error) return head + W.subnav(ctx, 'relations') + W.errHtml(ctx, rq.error, relKey(ctx));
    const can = W.canCreate(ctx);
    const npcs = nq.data?.items || [];
    const rels = (rq.data?.items || []).filter((r) => r.visibility === 'group' || r.mine);
    const charIds = new Set(chars.map((c) => c.id));
    const npcIds = new Set(npcs.map((n) => n.id));
    // attitude d'un PNJ (from) envers un personnage (to)
    const pairs = [];
    const others = [];
    for (const r of rels) {
      const d = r.data || {};
      const att = attitude(d.attitude);
      if (npcIds.has(d.from) && charIds.has(d.to)) pairs.push({ id: r.id, npc: d.from, char: d.to, att: att ?? 0, note: d.note || '', entry: r });
      else others.push(r);
    }
    const cell = (npcId, charId) => pairs.find((p) => p.npc === npcId && p.char === charId);
    const showAll = !!ctx.ui.showAll;
    const rows = npcs.filter((n) => showAll || pairs.some((p) => p.npc === n.id));
    const empty = !pairs.length;
    const cellBtn = (n, c) => {
      const p = cell(n.id, c.id);
      const label = th('wiki.rel.cellLabel', { npc: n.title, char: c.name, att: p ? t('wiki.att.' + p.att) : t('wiki.rel.unknown') });
      const inner = attChip(ctx, p ? p.att : null, { label: false });
      return can ? `<button type="button" class="wk-cell" data-a="wk-rel-set" data-npc="${esc(n.id)}" data-char="${esc(c.id)}" aria-label="${label}"${p?.note ? ` title="${esc(p.note)}"` : ''}>${inner}</button>` : `<span class="wk-cell" aria-label="${label}"${p?.note ? ` title="${esc(p.note)}"` : ''}>${inner}</span>`;
    };
    // téléphone : liste par PNJ ; PC : matrice
    const listHtml = rows.length ? `<ul class="wk-rellist" data-key="rellist">${rows.map((n) => `<li class="card" data-key="rn-${esc(n.id)}"><h3 class="wk-h3"><a href="${esc(W.entryHref(ctx, n.id))}">${icon('user')} ${esc(n.title)}</a></h3>
        <ul class="wk-relchips">${chars.map((c) => { const p = cell(n.id, c.id); return `<li>${cellBtn(n, c)}<span class="wk-relname">${esc(c.name)}${p?.note ? `<small>${esc(p.note)}</small>` : ''}</span></li>`; }).join('')}</ul></li>`).join('')}</ul>` : '';
    const matrix = rows.length && chars.length ? `<div class="wk-matrix-wrap" data-key="matrix" tabindex="0" role="region" aria-label="${th('wiki.rel.matrix')}"><table class="wk-matrix"><caption class="sr">${th('wiki.rel.matrix')}</caption>
        <thead><tr><th scope="col">${th('wiki.rel.npcVsChar')}</th>${chars.map((c) => `<th scope="col">${esc(c.name)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((n) => `<tr data-key="mr-${esc(n.id)}"><th scope="row"><a href="${esc(W.entryHref(ctx, n.id))}">${esc(n.title)}</a></th>${chars.map((c) => `<td>${cellBtn(n, c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
    const legend = `<p class="wk-legend small" data-key="legend">${LEVELS.map((n) => attChip(ctx, n)).join('')}</p>`;
    const addBtn = can && npcs.length && chars.length ? `<div class="row" data-key="reltools"><button type="button" class="btn primary" data-a="wk-rel-new">${icon('plus')}<span>${th('wiki.rel.new')}</span></button>
        <button type="button" class="chip${showAll ? ' on' : ''}" data-a="wk-rel-all" aria-pressed="${showAll}"><span>${th('wiki.rel.showAll')}</span></button></div>` : '';
    const relSection = `<section class="stack" aria-labelledby="wk-rel-h" data-key="rel"><h2 class="wk-h2" id="wk-rel-h">${icon('users')}${th('wiki.rel.attitudes')}</h2>${addBtn}
      ${!npcs.length ? `<p class="muted">${th('wiki.rel.noNpc')}</p>` : !chars.length ? `<p class="muted">${th('wiki.rel.noChar')}</p>` : empty && !showAll ? W.emptyHtml(ctx, t('wiki.rel.empty'), '', t('wiki.rel.empty.ex')) : `${legend}<div class="wk-relphone">${listHtml}</div><div class="wk-relpc">${matrix}${graphSvg(ctx, chars, rows.filter((n) => pairs.some((x) => x.npc === n.id)), pairs)}</div>`}
      ${others.length ? `<div class="card" data-key="others"><h3 class="wk-h3">${th('wiki.rel.others')}</h3><ul class="list">${others.map((r) => { const d = r.data || {}; const nm = (id) => npcs.find((x) => x.id === id)?.title || W.charName(ctx, id) || W.memberName(ctx, id) || '?'; const a = attitude(d.attitude); return `<li data-key="o-${esc(r.id)}"><span class="grow">${esc(nm(d.from))} → ${esc(nm(d.to))}${d.note ? `<br><span class="small muted">${esc(d.note)}</span>` : ''}</span>${attChip(ctx, a)}</li>`; }).join('')}</ul></div>` : ''}</section>`;

    // réputation auprès des factions
    const facs = fq.data?.items || [];
    const rep = facs.length && chars.length ? `<section class="stack" aria-labelledby="wk-rep-h" data-key="rep"><h2 class="wk-h2" id="wk-rep-h">${icon('wkFlag')}${th('wiki.rel.reputation')}</h2>
      <ul class="wk-rellist">${facs.map((f) => { const r = f.data?.reputation || {}; const w = f.canWrite && can; return `<li class="card" data-key="rf-${esc(f.id)}"><h3 class="wk-h3"><a href="${esc(W.entryHref(ctx, f.id))}">${icon('wkFlag')} ${esc(f.title)}</a></h3>
        <ul class="wk-relchips">${chars.map((c) => { const a = attitude(r[c.id]); const label = th('wiki.rel.repLabel', { faction: f.title, char: c.name, att: a == null ? t('wiki.rel.unknown') : t('wiki.att.' + a) }); return `<li>${w ? `<button type="button" class="wk-cell" data-a="wk-rep-set" data-fac="${esc(f.id)}" data-char="${esc(c.id)}" aria-label="${label}">${attChip(ctx, a, { label: false })}</button>` : `<span class="wk-cell" aria-label="${label}">${attChip(ctx, a, { label: false })}</span>`}<span class="wk-relname">${esc(c.name)}</span></li>`; }).join('')}</ul></li>`; }).join('')}</ul></section>`
      : `<section class="card" data-key="rep"><h2 class="wk-h2">${icon('wkFlag')}${th('wiki.rel.reputation')}</h2><p class="muted">${th('wiki.rel.noFaction')}</p></section>`;
    return `${head}${W.subnav(ctx, 'relations')}${relSection}${rep}`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-rel-all': (el, ctx) => ctx.set({ showAll: !ctx.ui.showAll }),
    'wk-rel-new': async (el, ctx) => {
      const npcs = ctx.store.get(npcKey(ctx))?.items || [];
      const chars = W.useChars(ctx);
      const v = await ctx.form({
        title: ctx.t('wiki.rel.new'), ok: ctx.t('ui.save'),
        fields: [
          { id: 'npc', label: ctx.t('wiki.type.npc'), type: 'select', options: npcs.map((n) => [n.id, n.title]), required: true },
          { id: 'char', label: ctx.t('wiki.rel.char'), type: 'select', options: chars.map((c) => [c.id, c.name]), required: true },
          { id: 'att', label: ctx.t('wiki.rel.attitude'), type: 'select', value: '0', options: LEVELS.map((n) => [String(n), `${sign(n)} · ${ctx.t('wiki.att.' + n)}`]) },
          { id: 'note', label: ctx.t('wiki.rel.note'), maxlength: 300, placeholder: ctx.t('wiki.rel.notePh') },
        ],
      });
      if (!v) return;
      await setRelation(ctx, v.npc, v.char, { attitude: Number(v.att), note: v.note });
    },
    'wk-rel-set': async (el, ctx) => {
      const npcs = ctx.store.get(npcKey(ctx))?.items || [];
      const rels = ctx.store.get(relKey(ctx))?.items || [];
      const n = npcs.find((x) => x.id === el.dataset.npc);
      const c = W.useChars(ctx).find((x) => x.id === el.dataset.char);
      const r = rels.find((x) => x.data?.from === el.dataset.npc && x.data?.to === el.dataset.char);
      const v = await attitudeSheet(ctx, { title: ctx.t('wiki.rel.sheetTitle', { npc: n?.title || '?', char: c?.name || '?' }), value: r ? attitude(r.data?.attitude) : null, note: r?.data?.note });
      if (!v) return;
      if (v.clear) {
        if (r && r.mine) { await ctx.api.del(ctx.path(`/entries/${r.id}`), { queue: false }); W.afterWrite(ctx); }
        else if (r) await W.mutateData(ctx, r, (d) => ({ ...d, attitude: 0, note: '' }));
        return;
      }
      await setRelation(ctx, el.dataset.npc, el.dataset.char, v);
    },
    'wk-rep-set': async (el, ctx) => {
      const f = (ctx.store.get(facKey(ctx))?.items || []).find((x) => x.id === el.dataset.fac);
      const c = W.useChars(ctx).find((x) => x.id === el.dataset.char);
      if (!f) return;
      const cur = attitude(f.data?.reputation?.[el.dataset.char]);
      const v = await attitudeSheet(ctx, { title: ctx.t('wiki.rel.repSheet', { faction: f.title, char: c?.name || '?' }), value: cur, note: '' });
      if (!v) return;
      const res = await W.mutateData(ctx, f, (d) => {
        const rep = { ...(d.reputation || {}) };
        if (v.clear) delete rep[el.dataset.char]; else rep[el.dataset.char] = v.attitude;
        return { ...d, reputation: rep };
      });
      ctx.toast(ctx.t('wiki.rel.saved'), { type: 'ok' });
      ctx.pushUndo(ctx.t('wiki.rel.undo'), () => W.mutateData(ctx, res, (d) => { const rep = { ...(d.reputation || {}) }; if (cur == null) delete rep[el.dataset.char]; else rep[el.dataset.char] = cur; return { ...d, reputation: rep }; }));
    },
  },
};

/** Crée ou met à jour la relation PNJ → personnage. */
async function setRelation(ctx, npcId, charId, { attitude: att, note }) {
  const rels = ctx.store.get(relKey(ctx))?.items || [];
  const r = rels.find((x) => x.data?.from === npcId && x.data?.to === charId && (x.visibility === 'group' || x.mine));
  const npc = (ctx.store.get(npcKey(ctx))?.items || []).find((x) => x.id === npcId);
  const ch = W.useChars(ctx).find((x) => x.id === charId);
  if (r && r.canWrite) {
    const prev = { attitude: r.data?.attitude, note: r.data?.note };
    const res = await W.mutateData(ctx, r, (d) => ({ ...d, attitude: att, note: note || '' }));
    ctx.pushUndo(ctx.t('wiki.rel.undo'), () => W.mutateData(ctx, res, (d) => ({ ...d, ...prev })));
  } else {
    if (!(await W.confirmGroup(ctx))) return;
    await W.createEntry(ctx, { type: 'relation', title: `${npc?.title || '?'} → ${ch?.name || '?'}`, data: { from: npcId, to: charId, attitude: att, note: note || '' }, visibility: 'group', collab: true });
  }
  ctx.toast(ctx.t('wiki.rel.saved'), { type: 'ok' });
}
