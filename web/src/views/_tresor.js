/* Trésor selon le FP (Générateurs du MJ, onglet « Trésor selon le FP ») : tranche de FP, trésor individuel ou magot,
   tirage (tables originales de _tresor-logic.js), objets magiques tirés de la version de règles de la campagne et du
   contenu maison publié, puis « Ajouter au butin » : un butin privé (MJ seul) que le MJ partage quand le groupe le
   trouve. Le dernier tirage est gardé pendant la session (par campagne). */
import { BANDS, KINDS, COINS, roll, group, toLoot } from './_tresor-logic.js';
import { useRefData } from './_outils.js';
import { homebrewOnly, hiddenRefs } from '../core/ruleset.js';
import { withoutHidden } from './_masquer-logic.js';
import { refreshEntries } from './_mj.js';
import { viewHref } from './_wiki.js';
import { esc } from '../core/util.js';
import { srdRef } from './_peek.js';
import { moduleOn } from '../core/modules.js'; // butin éteint par le MJ (2.6, A14) : pas de « Créer le butin »

const last = new Map(); // cid → { band, kind, result, lootId }
const pools = new Map(); // cid → objets candidats lus au dernier rendu
const stateOf = (ctx) => last.get(ctx.cid) || { band: '0-4', kind: 'hoard', result: null, lootId: null };
const save = (ctx, patch) => last.set(ctx.cid, { ...stateOf(ctx), ...patch });

/** Objets magiques candidats : contenu maison publié (genre « objet ») puis ceux de la version de règles. */
function useItems(ctx) {
  const only = homebrewOnly().includes('objet');
  const ref = only ? { data: [] } : useRefData(ctx, 'srd-objets.json');
  const hb = ctx.use(ctx.path('/homebrew'));
  if (ref.loading || hb.loading) return null;
  const mine = (hb.data?.items || []).filter((x) => x.kind === 'objet' && x.published).map((x) => ({ ...x.data, hb: true }));
  // fiches masquées par le MJ (settings.hiddenRefs) : jamais tirées
  return [...mine, ...withoutHidden(ref.data || [], hiddenRefs(), 'objet')];
}

const coinLabel = (ctx, c) => ctx.t('wiki.coin.' + c);

function resultHtml(ctx, s) {
  const { th, icon } = ctx;
  const r = s.result;
  const coins = COINS.filter((c) => r.coins[c]);
  const vals = (list, key) => (list.length ? `<h4 class="ou-h4">${th(key)}</h4><ul class="list tight">${group(list).map((g) => `<li><span class="grow">${g.qty > 1 ? `${ctx.fmtNum(g.qty)} × ` : ''}${esc(g.name)}</span><span class="muted">${th('tr.each', { v: ctx.fmtNum(g.value) })}</span></li>`).join('')}</ul>` : '');
  const magic = r.magic.length ? `<h4 class="ou-h4">${th('tr.magic')}</h4><ul class="list tight">${r.magic.map((x) => `<li data-key="tm-${esc(x.id)}"><span class="grow">${srdRef(ctx, 'objet', x.id, ctx.srdTerm({ n: x.n, fr: x.fr }, { bold: false }))}</span>${x.hb ? ` <span class="pill line hb-pill">${th('hb.pill')}</span>` : ''}<span class="muted small">${esc(ctx.lang === 'en' ? x.rar : x.rarfr || x.rar)}</span></li>`).join('')}</ul>`
    : (r.kind === 'hoard' ? `<p class="small muted">${th('tr.noMagic')}</p>` : '');
  return `<div class="card inner tr-result" data-key="tr-result" aria-live="polite">
    <div class="row between wrap"><b>${th('tr.b.' + r.band)} · ${th('tr.kind.' + r.kind)}</b><span class="pill line" data-key="tr-total">${th('tr.total', { v: ctx.fmtNum(r.total) })}</span></div>
    <h4 class="ou-h4">${th('tr.coins')}</h4><p data-key="tr-coins">${coins.length ? coins.map((c) => `<span class="pill">${ctx.fmtNum(r.coins[c])} ${esc(coinLabel(ctx, c))}</span>`).join(' ') : th('tr.noCoins')}</p>
    ${vals(r.gems, 'tr.gems')}${vals(r.art, 'tr.art')}${magic}
    ${moduleOn('butin') ? `<div class="row wrap">${s.lootId ? `<a class="btn" href="${esc(viewHref(ctx, 'butin', { loot: s.lootId }))}" data-key="tr-open">${icon('coin')}<span>${th('tr.openLoot')}</span></a>`
      : `<button type="button" class="btn primary" data-a="hoard-loot">${icon('coin')}<span>${th('tr.toLoot')}</span></button>`}</div>` : ''}</div>`;
}

export function tresorPanel(ctx) {
  const { th, icon } = ctx;
  const s = stateOf(ctx);
  const items = useItems(ctx);
  if (items) pools.set(ctx.cid, items);
  return `<section class="card" data-key="panel-hoard" role="tabpanel" aria-label="${th('tr.title')}">
    <div class="card-h"><h2>${icon('coin')}${th('tr.title')}</h2></div>
    <p class="hint">${th('tr.hint')}</p>
    <div class="row wrap tr-opts" data-key="tr-opts">
      <div class="field"><label for="hoard-band">${th('tr.band')}</label><select id="hoard-band" data-a="hoard-band">${BANDS.map((b) => `<option value="${b}"${b === s.band ? ' selected' : ''}>${th('tr.b.' + b)}</option>`).join('')}</select></div>
      <fieldset class="field"><legend>${th('tr.kindL')}</legend><span class="seg" role="radiogroup" aria-label="${th('tr.kindL')}">${KINDS.map((k) => `<label><input type="radio" name="hoard-kind" value="${k}" data-a="hoard-kind"${k === s.kind ? ' checked' : ''}><span>${th('tr.kind.' + k)}</span></label>`).join('')}</span></fieldset>
      <button type="button" class="btn primary" data-a="hoard-roll"${items ? '' : ' disabled'}>${icon('dice')}<span>${th(s.result ? 'tr.reroll' : 'tr.roll')}</span></button>
    </div>
    ${s.result ? resultHtml(ctx, s) : `<p class="muted">${th('tr.empty')}</p>`}
    <p class="small muted">${th('tr.tables')}</p>
  </section>`;
}

export const tresorActions = {
  'hoard-band': (el, ctx) => { save(ctx, { band: BANDS.includes(el.value) ? el.value : '0-4' }); ctx.render(); },
  'hoard-kind': (el, ctx) => { save(ctx, { kind: KINDS.includes(el.value) ? el.value : 'hoard' }); ctx.render(); },
  'hoard-roll': (el, ctx) => {
    const items = pools.get(ctx.cid) || [];
    const s = stateOf(ctx);
    save(ctx, { result: roll({ band: s.band, kind: s.kind, items, lang: ctx.lang }), lootId: null });
    ctx.render();
    ctx.play('dice');
    ctx.announce(ctx.t('tr.rolled'));
  },
  'hoard-loot': async (el, ctx) => {
    const s = stateOf(ctx);
    if (!s.result || s.lootId) return;
    el.disabled = true;
    const data = toLoot(s.result, (x) => ctx.termText(x.n, x.fr));
    const title = ctx.t('tr.lootTitle', { band: ctx.t('tr.b.' + s.result.band), kind: ctx.t('tr.kind.' + s.result.kind).toLowerCase() });
    const res = await ctx.api.post(ctx.path('/entries'), { type: 'loot', title, body: '', visibility: 'private', data }, { label: 'loot' });
    save(ctx, { lootId: res.queued ? null : res.id });
    refreshEntries(ctx);
    ctx.render();
    ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t('tr.lootDone'), { type: res.queued ? 'warn' : 'ok' });
  },
};
