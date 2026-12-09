/* « Ma bibliothèque » (3.2, lot 10, MJ6) : la bibliothèque personnelle du MJ, propre à son compte.
   Monstres et objets maison, PNJ, pièges maison et cartes, gardés hors de toute campagne (services/bibliotheque.js,
   tables gm_library et gm_library_files de la migration 028). Depuis une campagne qu'il mène, le MJ :
   - envoie un élément de la campagne à sa bibliothèque (« Envoyer depuis cette campagne », ou le bouton « Envoyer à
     ma bibliothèque » d'une fiche du wiki ou du contenu maison) ; ce qui y est déjà est mis à jour ;
   - reprend un élément ici, d'un geste (copie neuve : contenu maison en brouillon, PNJ et carte « moi seul », piège
     visible des MJ) ; si l'élément vient d'une autre version des règles, l'écran le dit avant de copier ;
   - renomme ou supprime (les copies déjà reprises restent).
   Jamais visible d'un autre compte, d'un joueur ni de l'écran de table : le serveur ne sert la bibliothèque qu'à son
   propriétaire (404 pour tout autre compte). */
import { esc } from '../core/util.js';
import { getLang } from '../core/i18n.js';
import { currentRuleset } from '../core/ruleset.js';
import { head, skel, errBox, gmOnly, emptyBox, isGm } from './_mj.js';
import { LIB_KEY, libRefresh, sendButton, openSendSheet } from './_bibliotheque.js';
import { bytesText } from './_q2-logic.js';
import { LIB_KINDS, rulesetDiffers } from '../../../shared/bibliotheque.js';
import { RULESETS } from '../../../shared/rulesets.js';

const rsName = (id) => RULESETS[id]?.short || id || '?';
const termed = (k) => k === 'monstre' || k === 'objet';

/** Ligne de détails d'un élément (valeurs brutes du serveur, mises en mots ici). */
function metaLine(ctx, x) {
  const { th } = ctx;
  const m = x.meta || {};
  const bits = [];
  if (x.kind === 'monstre') {
    if (m.cr) bits.push(`${ctx.term('CR', 'FP', { bold: false })} ${esc(m.cr)}`);
    if (m.size || m.type) bits.push(esc([m.size, m.type].filter(Boolean).join(' ')));
  } else if (x.kind === 'objet') {
    if (m.rarity) bits.push(ctx.term(m.rarity, m.rarityFr, { bold: false }));
    if (m.attune) bits.push(th('lib.attune'));
  } else if (x.kind === 'trap') {
    if (m.magic) bits.push(th('lib.magic'));
  } else if (x.kind === 'npc') {
    if (m.role) bits.push(esc(m.role));
  } else if (x.kind === 'map') {
    if (m.width && m.height) bits.push(`${ctx.fmtNum(m.width)} × ${ctx.fmtNum(m.height)}`);
    if (m.generated) bits.push(th('lib.generated'));
    if (m.grid) bits.push(th('lib.grid'));
  }
  if ((x.files || []).some((f) => f.role === 'portrait')) bits.push(th('lib.withPortrait'));
  if ((x.files || []).some((f) => f.role === 'image')) bits.push(th('lib.withImage'));
  return bits.join(' · ');
}

function itemCard(ctx, x, here) {
  const { th, t } = ctx;
  const id = esc(x.id);
  const name = termed(x.kind) ? ctx.term(x.title, x.meta?.fr, { bold: false }) : esc(x.title);
  const label = termed(x.kind) ? ctx.termText(x.title, x.meta?.fr) : x.title;
  const diff = rulesetDiffers(x.ruleset, here);
  const from = x.source?.campaignId ? (x.source.name ? th('lib.from', { name: x.source.name }) : th('lib.fromGone')) : '';
  const meta = metaLine(ctx, x);
  const archived = !!ctx.campaign?.archivedAt;
  return `<li class="card lib-item" data-key="i-${id}" data-kind="${esc(x.kind)}" aria-labelledby="lt-${id}">
    <div class="row between nowrap lib-item-h"><h3 class="lib-t" id="lt-${id}">${name}</h3><span class="pill line lib-k">${th('lib.one.' + x.kind)}</span></div>
    ${meta ? `<p class="small lib-meta">${meta}</p>` : ''}
    ${x.excerpt ? `<p class="small muted lib-ex">${esc(x.excerpt)}</p>` : ''}
    <p class="small muted lib-src-l">${[x.ruleset ? `<span class="${diff ? 'lib-diff' : ''}">${esc(rsName(x.ruleset))}</span>` : '', from, th('lib.version', { n: x.version })].filter(Boolean).join(' · ')}</p>
    <div class="row wrap lib-acts">
      ${archived ? '' : `<button type="button" class="btn sm primary" data-a="lib-take" data-id="${id}" aria-label="${esc(t('lib.takeA', { title: label }))}">${ctx.icon('plus')}<span>${th('lib.take')}</span></button>`}
      <button type="button" class="btn sm ghost" data-a="lib-rename" data-id="${id}">${ctx.icon('edit')}<span>${th('lib.rename')}</span></button>
      <button type="button" class="iconbtn" data-a="lib-del" data-id="${id}" aria-label="${esc(t('lib.delA', { title: label }))}">${ctx.icon('trash')}</button>
    </div>
  </li>`;
}

function render(ctx) {
  if (!ctx.campaign) return skel(3);
  if (!isGm(ctx)) return gmOnly(ctx);
  const { th } = ctx;
  const q = ctx.use(LIB_KEY);
  const btn = `<button type="button" class="btn primary" data-a="lib-send-open">${ctx.icon('mjShelf')}<span>${th('lib.send')}</span></button>`;
  const top = head(ctx, 'lib.title', 'lib.intro', btn, 'mjShelf');
  if (q.loading && !q.data) return top + skel(3);
  if (q.error) return top + errBox(ctx, q.error);
  const d = q.data || { items: [], used: { items: 0, bytes: 0 }, limits: { items: 500, bytes: 0 } };
  const kind = LIB_KINDS.includes(ctx.ui.libKind) ? ctx.ui.libKind : '';
  const counts = Object.fromEntries(LIB_KINDS.map((k) => [k, d.items.filter((x) => x.kind === k).length]));
  const chips = `<nav class="chips lib-kinds" aria-label="${th('lib.kinds')}" data-key="kinds">${['', ...LIB_KINDS].map((k) => `<button type="button" class="chip${kind === k ? ' on' : ''}" data-a="lib-kind" data-kind="${k}" aria-pressed="${kind === k}">${th(k ? 'lib.kind.' + k : 'lib.kind.all')}${k ? ` <span class="muted">${ctx.fmtNum(counts[k])}</span>` : ''}</button>`).join('')}</nav>`;
  const lg = getLang() === 'en' ? 'en' : 'fr';
  const used = `<p class="small muted lib-used" data-key="used">${th('lib.used', { n: d.used.items, max: d.limits.items })} · ${th('lib.usedImg', { size: bytesText(d.used.bytes, lg), max: bytesText(d.limits.bytes, lg) })}</p>`;
  const archived = ctx.campaign?.archivedAt ? `<p class="banner" data-key="arch">${ctx.icon('lock')}<span class="grow">${th('lib.archived')}</span></p>` : '';
  if (!d.items.length) return `${top}${archived}${emptyBox(ctx, 'lib.empty', btn)}`;
  const list = d.items.filter((x) => !kind || x.kind === kind);
  const here = currentRuleset();
  return `${top}${archived}${chips}${used}<h2 class="sr" data-key="list-h">${th('lib.listH')}</h2>
    ${list.length ? `<ul class="lib-list" data-key="list">${list.map((x) => itemCard(ctx, x, here)).join('')}</ul>` : `<p class="muted" data-key="none">${th('lib.emptyKind')}</p>`}`;
}

/** Adresse de la copie reprise dans la campagne. */
function takenHref(ctx, created, kind) {
  if (created.type === 'homebrew') return ctx.href({ cid: ctx.cid, view: 'regles', id: kind, rest: [created.ref] });
  if (created.type === 'map') return ctx.href({ cid: ctx.cid, view: 'carte', id: created.id });
  return ctx.href({ cid: ctx.cid, view: 'wiki', id: created.id });
}
const itemOf = (ctx, id) => (ctx.store.get(LIB_KEY)?.items || []).find((x) => x.id === id);

export const lazy = { id: 'bibliotheque', scope: 'campaign', title: 'lib.title', navTitle: 'lib.nav', icon: 'mjShelf', nav: true, order: 63, roles: ['gm'], space: 'mj', spaceAfter: 'rencontres' };
export default {
  ...lazy,
  render,
  actions: {
    'lib-kind': (el, ctx) => ctx.set({ libKind: el.dataset.kind || '' }),
    'lib-take': async (el, ctx) => {
      const x = itemOf(ctx, el.dataset.id);
      if (!x) return;
      const label = termed(x.kind) ? ctx.termText(x.title, x.meta?.fr) : x.title;
      const here = currentRuleset();
      if (rulesetDiffers(x.ruleset, here) && !(await ctx.confirm(ctx.t('lib.rulesetQ', { title: label, from: rsName(x.ruleset), to: rsName(here) }), { title: ctx.t('lib.rulesetT'), ok: ctx.t('lib.takeOk') }))) return;
      el.disabled = true;
      try {
        const r = await ctx.api.post(ctx.path(`/library/${encodeURIComponent(x.id)}/take`), {}, { queue: false, label: 'library' });
        ctx.store.invalidate(ctx.path('/entries'));
        if (r.created.type === 'homebrew') { ctx.store.invalidate(ctx.path('/homebrew')); ctx.store.invalidate(ctx.path('/reference')); }
        if (r.created.type === 'trap') ctx.store.invalidate(ctx.path('/traps'));
        libRefresh(ctx);
        const msg = ctx.t(r.created.type === 'homebrew' ? 'lib.taken.homebrew' : r.created.type === 'trap' ? 'lib.taken.trap' : 'lib.taken.private', { title: r.created.title || label });
        ctx.toast(r.ruleset && !r.ruleset.same ? `${msg} ${ctx.t('lib.taken.diff')}` : msg, { type: 'ok', action: { label: ctx.t('lib.open'), run: () => ctx.go(takenHref(ctx, r.created, r.kind)) } });
      } finally { if (el.isConnected) el.disabled = false; }
    },
    'lib-rename': async (el, ctx) => {
      const x = itemOf(ctx, el.dataset.id);
      if (!x) return;
      const v = await ctx.form({ title: ctx.t('lib.renameT', { title: x.title }), fields: [{ id: 'title', label: ctx.t('lib.name'), value: x.title, required: true, maxlength: 120, autofocus: true }], ok: ctx.t('ui.save') });
      const title = v?.title?.trim();
      if (!title || title === x.title) return;
      await ctx.api.patch(`/api/me/library/${encodeURIComponent(x.id)}`, { title, ifVersion: x.version }, { queue: false, label: 'library' });
      libRefresh(ctx);
      ctx.toast(ctx.t('lib.renamed', { title }), { type: 'ok' });
    },
    'lib-del': async (el, ctx) => {
      const x = itemOf(ctx, el.dataset.id);
      if (!x) return;
      const label = termed(x.kind) ? ctx.termText(x.title, x.meta?.fr) : x.title;
      if (!(await ctx.confirm(ctx.t('lib.delQ', { title: label }), { careful: true, ok: ctx.t('lib.del') }))) return;
      await ctx.api.del(`/api/me/library/${encodeURIComponent(x.id)}`, { queue: false, label: 'library' });
      libRefresh(ctx);
      ctx.toast(ctx.t('lib.deleted', { title: label }));
    },
    'lib-send-open': (el, ctx) => openSendSheet(ctx),
  },
};
export { sendButton };
