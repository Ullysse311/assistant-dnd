/* Générateurs du MJ : noms de PNJ, tavernes, rumeurs, trésors mineurs. Tables originales hors ligne, natives en
   français et en anglais (le contenu suit la langue de l'interface), et « Avec Claude » (POST …/ai, mode generator,
   cohérent avec le wiki de la campagne) quand l'IA est disponible. Un résultat s'enregistre comme fiche privée.
   Onglet « Trésor selon le FP » : _tresor.js (pièces, gemmes, objets d'art, objets magiques de la version de règles,
   envoyé au butin) ; onglet « Marchand » : _marchand.js (boutique selon la taille du lieu) ; onglet « Mes tables » :
   _tables.js (tables aléatoires écrites par le MJ). */
import { isGm, gmOnly, skel, head, refreshEntries } from './_mj.js';
import { KINDS, ENTRY_TYPE, generateMany } from './_mj-tables.js';
import { esc } from '../core/util.js';
import { tresorPanel, tresorActions } from './_tresor.js';
import { tablesPanel, tablesActions } from './_tables.js';
import { trinketActions } from './_babioles.js'; // 4.0 (atelier-import)
import { marchandPanel, marchandActions } from './_marchand.js';
import { moduleOn } from '../core/modules.js';

const ICON = { npc: 'user', tavern: 'mjTavern', rumor: 'chat', treasure: 'mjGem', hoard: 'coin', shop: 'bag', tables: 'mjChecklist' };
const TABS = [...KINDS, 'hoard', 'shop', 'tables'];
const TAB_LABEL = { hoard: 'tr.title', shop: 'shop.tab', tables: 'tbl.title' };
const results = new Map(); // cid:kind → résultats affichés (gardés pendant la session)
const keyOf = (ctx, k) => `${ctx.cid}:${k}:${ctx.lang}`;

/** Rumeur tirée au sort : notée comme rumeur seulement si le MJ garde le module (2.6, A14). */
const canSave = (kind) => ENTRY_TYPE[kind] !== 'rumor' || moduleOn('rumeurs');
function resultCard(ctx, r, i, kind) {
  const { th, icon } = ctx;
  return `<li class="card mj-gen-r" data-key="g-${i}-${esc(r.title)}"><div class="grow"><b>${esc(r.title)}</b><div class="prose small">${ctx.md(r.body)}</div></div>
    ${r.saved ? `<span class="pill ok">${icon('check')}${th('mj.gen.saved')}</span>` : canSave(kind) ? `<button type="button" class="btn sm" data-a="gen-save" data-kind="${kind}" data-i="${i}">${icon('lock')}<span>${th('mj.gen.save')}</span></button>` : ''}</li>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'generateurs', title: 'nav.generateurs', icon: 'mjWand', nav: true, order: 64, roles: ['gm'] };
export default {
  ...lazy,
  onEnter(ctx) { const k = ctx.route.params.get('kind'); if (TABS.includes(k)) ctx.ui.kind = k; },
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    if (!isGm(ctx)) return gmOnly(ctx);
    const { th, icon } = ctx;
    // onglet « Marchand » : seulement si le MJ garde le module (2.6, A14)
    const shown = TABS.filter((k) => k !== 'shop' || moduleOn('marchand'));
    const kind = shown.includes(ctx.ui.kind) ? ctx.ui.kind : 'npc';
    const tabs = `<div class="ptabs" role="tablist" aria-label="${th('mj.gen.kinds')}" data-key="tabs">${shown.map((k) => `<button type="button" role="tab" class="ptab" aria-selected="${k === kind}" data-a="gen-kind" data-kind="${k}">${icon(ICON[k])} ${th(TAB_LABEL[k] || 'mj.gen.kind.' + k)}</button>`).join('')}</div>`;
    if (kind === 'hoard') return `${head(ctx, 'nav.generateurs', 'mj.gen.intro')}${tabs}${tresorPanel(ctx)}`;
    if (kind === 'tables') return `${head(ctx, 'nav.generateurs', 'mj.gen.intro')}${tabs}${tablesPanel(ctx)}`;
    if (kind === 'shop') return `${head(ctx, 'nav.generateurs', 'mj.gen.intro')}${tabs}${marchandPanel(ctx)}`;
    const ai = ctx.use(ctx.path('/ai'));
    const list = results.get(keyOf(ctx, kind)) || [];
    const claude = ctx.ui.claude?.[kind];
    const aiOk = ai.data?.available;
    return `${head(ctx, 'nav.generateurs', 'mj.gen.intro')}
      ${tabs}
      <section class="card" data-key="panel-${kind}" role="tabpanel" aria-label="${th('mj.gen.kind.' + kind)}">
        <div class="card-h"><h2>${icon(ICON[kind])}${th('mj.gen.kind.' + kind)}</h2><div class="row">
          <button type="button" class="btn primary" data-a="gen-roll" data-kind="${kind}">${icon('dice')}<span>${th('mj.gen.roll')}</span></button>
          ${aiOk ? `<button type="button" class="btn" data-a="gen-ai" data-kind="${kind}"${claude?.loading ? ' disabled' : ''}>${icon('spark')}<span>${th('mj.gen.claude')}</span></button>` : ''}</div></div>
        <p class="hint">${th('mj.gen.hint.' + kind)}</p>
        ${list.length ? `<ul class="mj-gen-list" aria-live="polite">${list.map((r, i) => resultCard(ctx, r, i, kind)).join('')}</ul>` : `<p class="muted">${th('mj.gen.empty')}</p>`}
        ${claude ? `<div class="card inner mj-ai" data-key="ai" aria-live="polite"><div class="row between"><b>${icon('spark')} ${th('mj.gen.claudeResult')}</b>${claude.text && !claude.loading && canSave(kind) ? `<button type="button" class="btn sm" data-a="gen-ai-save" data-kind="${kind}"${claude.saved ? ' disabled' : ''}>${icon(claude.saved ? 'check' : 'lock')}<span>${th(claude.saved ? 'mj.gen.saved' : 'mj.gen.save')}</span></button>` : ''}</div>
          ${claude.loading ? '<span class="skel"></span><span class="skel" style="width:70%"></span>' : claude.error ? `<p class="bad">${esc(claude.error)}</p>` : `<div class="prose small">${ctx.md(claude.text || '')}</div>`}</div>` : ''}
        ${!aiOk && !ai.loading ? `<p class="small muted">${th('mj.gen.noAi')}</p>` : ''}
      </section>`;
  },
  actions: {
    ...tresorActions,
    ...tablesActions,
    ...trinketActions,
    ...marchandActions,
    'gen-kind': (el, ctx) => ctx.set({ kind: el.dataset.kind }),
    'gen-roll': (el, ctx) => {
      const kind = el.dataset.kind;
      results.set(keyOf(ctx, kind), generateMany(kind, ctx.lang, 5));
      ctx.render();
      ctx.play('dice');
      ctx.announce(ctx.t('mj.gen.rolled', { n: 5 }));
    },
    'gen-save': async (el, ctx) => {
      const kind = el.dataset.kind;
      const r = (results.get(keyOf(ctx, kind)) || [])[Number(el.dataset.i)];
      if (!r || r.saved) return;
      el.disabled = true;
      const res = await ctx.api.post(ctx.path('/entries'), { type: ENTRY_TYPE[kind], title: r.title, body: r.body, visibility: 'private', data: r.data || {} }, { label: 'note' });
      r.saved = true;
      refreshEntries(ctx);
      ctx.render();
      ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('mj.gen.savedToast', { title: r.title }), { type: res.queued ? 'warn' : 'ok' });
    },
    'gen-ai': async (el, ctx) => {
      const kind = el.dataset.kind;
      const v = await ctx.form({ title: ctx.t('mj.gen.claudeTitle'), fields: [{ id: 'brief', label: ctx.t('mj.gen.brief'), type: 'textarea', rows: 3, placeholder: ctx.t('mj.gen.briefPh.' + kind), autofocus: true, maxlength: 600 }], ok: ctx.t('mj.gen.ask') });
      if (!v) return;
      const set = (patch) => ctx.set({ claude: { ...(ctx.ui.claude || {}), [kind]: { ...(ctx.ui.claude?.[kind] || {}), ...patch } } });
      set({ loading: true, error: '', text: '', saved: false });
      try {
        const input = `${ctx.t('mj.gen.aiAsk.' + kind)}${v.brief ? `\n${v.brief}` : ''}`;
        const res = await ctx.api.post(ctx.path('/ai'), { mode: 'generator', input, lang: ctx.lang }, { queue: false, label: 'ai' });
        set({ loading: false, text: res.text || res.answer || '' });
      } catch (e) { set({ loading: false, error: e.code === 'ai_unavailable' ? ctx.t('mj.gen.noAi') : e.message }); }
    },
    'gen-ai-save': async (el, ctx) => {
      const kind = el.dataset.kind;
      const c = ctx.ui.claude?.[kind];
      if (!c?.text) return;
      const first = c.text.split('\n').map((x) => x.replace(/^[#*\-\d.)\s]+/, '').replace(/\*\*/g, '').trim()).find(Boolean) || ctx.t('mj.gen.kind.' + kind);
      await ctx.api.post(ctx.path('/entries'), { type: ENTRY_TYPE[kind], title: first.slice(0, 120), body: c.text, visibility: 'private', data: { tags: ['generated', 'claude'] } }, { label: 'note' });
      refreshEntries(ctx);
      ctx.set({ claude: { ...ctx.ui.claude, [kind]: { ...c, saved: true } } });
      ctx.toast(ctx.t('mj.gen.savedToast', { title: first.slice(0, 60) }), { type: 'ok' });
    },
  },
};
