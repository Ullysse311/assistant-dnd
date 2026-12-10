/* 4.0 (chantier atelier-import) : babioles. Table « Trinkets / Babioles » du SRD 5.2.1 (1d100, CC-BY-4.0, données
   web/data/babioles.json) et babioles du MJ (settings.babioles, shared/babioles.js). Carte des tables du MJ (Générateurs →
   Mes tables) : tirer, annoncer au fil de la soirée, garder en note, écrire ses propres babioles. Le tirage à la création
   est dans _perso-creation.js (même logique). */
import { trinketRows, drawTrinket, trinketText, cleanTrinketSettings, MAX_OWN, MAX_LEN } from '../../../shared/babioles.js';
import { RULESETS } from '../../../shared/rulesets.js';
import { useLive, confirmGroupOnce } from './_soiree.js';
import { refreshEntries } from './_mj.js';
import { esc } from '../core/util.js';

export const TRINKETS_KEY = 'data:babioles';
export const loadTrinkets = () => fetch('/data/babioles.json', { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
let last = null; // dernier tirage de la carte (pendant la session)

/** Lignes de la campagne (table du SRD + babioles du MJ), ou [] tant que les données ne sont pas là. */
export const campaignTrinkets = (ctx, data) => trinketRows(data, ctx.campaign?.settings?.babioles || null);

/** Carte « Babioles » en tête des tables du MJ. */
export function trinketCard(ctx) {
  const { th, icon } = ctx;
  const q = ctx.use(TRINKETS_KEY, { loader: loadTrinkets, ttl: 24 * 3600 * 1000 });
  if (q.loading) return '<span class="skel"></span>';
  const rows = campaignTrinkets(ctx, q.data);
  const own = rows.filter((x) => x.own).length;
  const live = !!useLive(ctx).session;
  const res = last && last.cid === ctx.cid ? last : null;
  return `<article class="card inner tbl-card bab-card" data-key="bab-card" aria-labelledby="bab-h">
    <div class="row between wrap"><h3 id="bab-h">${th('bab.title')}</h3><span class="pill line">${th('tbl.die', { n: rows.length, rows: rows.length })}</span></div>
    <p class="hint">${th('bab.hint')}${own ? ` ${th('bab.ownN', { n: own })}` : ''}</p>
    <details class="tbl-rows"><summary>${th('tbl.show')}</summary><ol class="small tbl-ol">${rows.map((x) => `<li><span class="muted">${x.r}</span> ${esc(trinketText(x, ctx.lang))}${x.own ? ` <span class="pill line">${th('bab.mine')}</span>` : ''}</li>`).join('')}</ol></details>
    ${res ? `<div class="card inner tbl-result" data-key="bab-result" aria-live="polite"><p class="small muted">${th('tbl.rolled', { roll: res.roll, die: res.die })}</p><p>${esc(trinketText(res.row, ctx.lang))}</p>
      <div class="row wrap">${live ? `<button type="button" class="btn sm" data-a="bab-feed"${res.posted ? ' disabled' : ''}>${icon(res.posted ? 'check' : 'chat')}<span>${th(res.posted ? 'tbl.posted' : 'tbl.feed')}</span></button>` : ''}
        <button type="button" class="btn sm" data-a="bab-note"${res.saved ? ' disabled' : ''}>${icon(res.saved ? 'check' : 'lock')}<span>${th(res.saved ? 'mj.gen.saved' : 'mj.gen.save')}</span></button></div></div>` : ''}
    <div class="row end"><button type="button" class="btn sm" data-a="bab-own">${icon('edit')}<span>${th('bab.own')}</span></button>
      <button type="button" class="btn sm primary" data-a="bab-roll"${rows.length ? '' : ' disabled'}>${icon('dice')}<span>${th('tbl.roll')}</span></button></div>
    <p class="xsmall muted esp-srd" lang="en">${esc(RULESETS.srd52?.attribution || '')}</p>
  </article>`;
}

const rowsNow = (ctx) => campaignTrinkets(ctx, ctx.store.get(TRINKETS_KEY));

export const trinketActions = {
  'bab-roll': (el, ctx) => {
    const r = drawTrinket(rowsNow(ctx), () => (globalThis.crypto?.getRandomValues ? crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 : Math.random()));
    if (!r) return;
    last = { ...r, cid: ctx.cid };
    ctx.render();
    ctx.play?.('dice');
    ctx.announce?.(ctx.t('tbl.rolledA', { roll: r.roll, text: trinketText(r.row, ctx.lang) }));
  },
  'bab-feed': async (el, ctx) => {
    const s = useLive(ctx).session;
    if (!last || !s || last.posted) return;
    if (!(await confirmGroupOnce(ctx))) return;
    el.disabled = true;
    const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/feed`), { body: ctx.t('bab.line', { text: trinketText(last.row, ctx.lang) }).slice(0, 2000), kind: 'note', visibility: 'group' }, { label: 'note' });
    last.posted = true;
    ctx.render();
    ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('tbl.postedToast'), { type: res.queued ? 'warn' : 'ok' });
  },
  'bab-note': async (el, ctx) => {
    if (!last || last.saved) return;
    el.disabled = true;
    const text = trinketText(last.row, ctx.lang);
    await ctx.api.post(ctx.path('/entries'), { type: 'note', title: ctx.t('bab.line', { text }).slice(0, 200), body: text, visibility: 'private', data: { tags: ['generated', 'table'] } }, { label: 'note' });
    last.saved = true;
    refreshEntries(ctx);
    ctx.render();
    ctx.toast(ctx.t('mj.gen.savedToast', { title: ctx.t('bab.title') }), { type: 'ok' });
  },
  'bab-own': async (el, ctx) => {
    const cur = cleanTrinketSettings(ctx.campaign?.settings?.babioles || null) || { add: [], only: false };
    const v = await ctx.form({
      title: ctx.t('bab.own'), wide: true, ok: ctx.t('ui.save'),
      fields: [
        { id: 'add', label: ctx.t('bab.f.add'), value: cur.add.join('\n'), type: 'textarea', rows: 10, full: true, hint: ctx.t('bab.f.addHint', { max: MAX_OWN, len: MAX_LEN }) },
        { id: 'only', label: ctx.t('bab.f.only'), value: cur.only, type: 'checkbox', full: true },
      ],
    });
    if (!v) return;
    const lines = String(v.add || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (lines.length > MAX_OWN) { ctx.toast(ctx.t('bab.tooMany', { max: MAX_OWN }), { type: 'bad' }); return; }
    const babioles = cleanTrinketSettings({ add: lines, only: !!v.only });
    const res = await ctx.api.patch(ctx.path(''), { settings: { babioles } }, { queue: false });
    ctx.store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res });
    last = null;
    ctx.render();
    ctx.toast(ctx.t('bab.saved', { n: babioles.add.length }), { type: 'ok' });
  },
};
