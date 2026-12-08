/* « Pendant ce temps… » (3.1, lot 6, MJ4, chantier monde-atlas), côté client.
   - Outils du MJ → Horloges : chaque horloge peut être reliée à une faction et à une quête, avoir un rythme entre deux
     sessions et une conséquence (bouton « Relier et rythmer ») ; section « Pendant ce temps… » : l'appli propose un
     brouillon (visible des seuls MJ) d'après les horloges qui avancent, les événements datés et les fêtes du calendrier ;
     le MJ relit, corrige le texte, retire une horloge s'il veut, puis valide : publié à la table, horloges avancées.
   - Accueil : carte « Pendant ce temps… » avec la dernière publication (trois semaines), pour tous.
   Serveur : services/pendant.js (routes /api/campaigns/:cid/pendant), logique pure : shared/pendant.js. */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { toast, announce } from '../core/dom.js';
import { paceOf, PENDANT_LIMITS } from '../../../shared/pendant.js';
import { hasGameTime } from '../../../shared/gametime.js';

export const PENDANT_KEY = (ctx) => ctx.path('/pendant');
const CLOCKS = (ctx) => ctx.path('/entries?type=clock&limit=100&full=1');
const FACTIONS = (ctx) => ctx.path('/entries?type=faction&limit=200');
const QUESTS = (ctx) => ctx.path('/entries?type=quest&limit=200');
const RECENT = 21 * 86400000;
const SANS = new Set(); // horloges que le MJ retire de la publication en cours (cet appareil)

/** Petite ligne « Faction · Quête · rythme » d'une horloge (outils du MJ). */
export function clockLinksText(ctx, e) {
  const d = e.data || {};
  const f = d.faction ? (ctx.store.get(FACTIONS(ctx))?.items || []).find((x) => x.id === d.faction) : null;
  const q = d.quest ? (ctx.store.get(QUESTS(ctx))?.items || []).find((x) => x.id === d.quest) : null;
  const p = paceOf(d);
  const bits = [];
  if (f) bits.push(t('monde.clk.factionTag', { name: f.title }));
  if (q) bits.push(t('monde.clk.questTag', { name: q.title }));
  if (p) bits.push(p.per === 'session' ? t('monde.clk.paceSession', { n: p.n }) : t('monde.clk.paceDays', { n: p.n, d: p.every }));
  return bits.join(' · ');
}

/** Feuille « Relier et rythmer » d'une horloge. */
export async function editClockLinks(ctx, e) {
  const [fs, qs] = await Promise.all([store.fetch(FACTIONS(ctx)).catch(() => null), store.fetch(QUESTS(ctx)).catch(() => null)]);
  const d = e.data || {};
  const p = paceOf(d);
  const opts = (list) => [['', t('monde.clk.none')], ...(list?.items || []).filter((x) => !x.deletedAt).map((x) => [x.id, x.title])];
  const v = await ctx.form({
    title: t('monde.clk.edit', { title: e.title }),
    intro: `<p class="hint">${esc(t('monde.clk.editIntro'))}</p>`,
    fields: [
      { id: 'faction', label: t('monde.clk.faction'), type: 'select', value: d.faction || '', options: opts(fs) },
      { id: 'quest', label: t('monde.clk.quest'), type: 'select', value: d.quest || '', options: opts(qs) },
      { id: 'per', label: t('monde.clk.pace'), type: 'select', value: p?.per || '', options: [['', t('monde.clk.paceNone')], ['session', t('monde.clk.pacePerSession')], ['days', t('monde.clk.pacePerDays')]] },
      { id: 'n', label: t('monde.clk.paceN'), type: 'number', min: 1, max: PENDANT_LIMITS.n, value: p?.n || 1 },
      { id: 'every', label: t('monde.clk.paceEvery'), type: 'number', min: 1, max: PENDANT_LIMITS.every, value: p?.every || 7, hint: t('monde.clk.paceEveryHint') },
      { id: 'consequence', label: t('monde.clk.consequence'), type: 'textarea', maxlength: PENDANT_LIMITS.consequence, value: d.consequence || '', hint: t('monde.clk.consequenceHint') },
    ],
  });
  if (!v) return;
  const data = { ...d, faction: v.faction || null, quest: v.quest || null, consequence: String(v.consequence || '').trim().slice(0, PENDANT_LIMITS.consequence) || null };
  data.pace = v.per === 'session' ? { per: 'session', n: Number(v.n) || 1 } : v.per === 'days' ? { per: 'days', n: Number(v.n) || 1, every: Number(v.every) || 7 } : null;
  await api.patch(ctx.path(`/entries/${e.id}`), { data }, { queue: false });
  store.invalidate(CLOCKS(ctx), { exact: true });
  toast(t('monde.clk.saved', { title: e.title }), { type: 'ok' });
}

/** Section « Pendant ce temps… » de l'onglet Horloges (MJ). */
export function pendantGmHtml(ctx) {
  if (!hasGameTime(ctx.campaign?.settings || {})) return `<section class="clk-sec pdt-sec" data-key="pdt-sec"><h3 class="g1-h3">${th('monde.pdt.title')}</h3><p class="muted small">${th('monde.pdt.noTime')}</p></section>`;
  ctx.use(FACTIONS(ctx)); ctx.use(QUESTS(ctx));
  const q = ctx.use(PENDANT_KEY(ctx));
  const b = q.data?.brouillon;
  let inner;
  if (q.loading && !q.data) inner = '<span class="skel"></span>';
  else if (q.error) inner = `<p class="bad small">${esc(q.error.message)}</p>`;
  else if (!b) {
    const pub = q.data?.publie;
    inner = `${pub ? `<p class="small muted" data-key="pdt-last">${th('monde.pdt.last', { title: pub.title })}</p>` : ''}
      <button type="button" class="btn" data-a="pdt-proposer">${icon('hourglass')}<span>${th('monde.pdt.propose')}</span></button>`;
  } else {
    const p = b.data?.pendant || {};
    const av = (p.avances || []).map((a) => `<li data-key="pdt-a-${esc(a.id)}"><label class="check"><input type="checkbox" data-a="pdt-sans" data-id="${esc(a.id)}"${SANS.has(a.id) ? '' : ' checked'}><span>${esc(a.title)} <b class="num">${a.de} → ${a.a}/${a.segments}</b>${a.faction ? ` <small class="muted">${esc(a.faction.title)}</small>` : ''}${a.cache ? ` <small class="pdt-secret">${th('monde.pdt.secret')}</small>` : ''}</span></label></li>`).join('');
    const soon = (p.aVenir || []).map((e) => `<li data-key="pdt-s-${esc(e.id)}">${esc(e.title)}</li>`).join('');
    inner = `<p class="small">${th('monde.pdt.draftIntro', { n: p.jours ?? 0 })}</p>
      ${av ? `<fieldset class="field"><legend>${th('monde.pdt.clocks')}</legend><ul class="list tight pdt-av">${av}</ul></fieldset>` : `<p class="muted small" data-key="pdt-noclock">${th('monde.pdt.noClock')}</p>`}
      ${soon ? `<details class="small" data-key="pdt-soon"><summary>${th('monde.pdt.soon', { n: (p.aVenir || []).length })}</summary><ul class="list tight">${soon}</ul></details>` : ''}
      <div class="field"><label for="pdt-body">${th('monde.pdt.text')}</label><textarea id="pdt-body" rows="9" maxlength="${PENDANT_LIMITS.body}" data-keep="1">${esc(b.body || '')}</textarea><p class="hint">${th('monde.pdt.textHint')}</p></div>
      <div class="row wrap"><button type="button" class="btn primary" data-a="pdt-publier" data-id="${esc(b.id)}">${icon('send')}<span>${th('monde.pdt.publish')}</span></button>
      <button type="button" class="btn ghost" data-a="pdt-proposer">${icon('refresh')}<span>${th('monde.pdt.again')}</span></button>
      <button type="button" class="btn ghost danger" data-a="pdt-jeter" data-id="${esc(b.id)}">${icon('trash')}<span>${th('monde.pdt.discard')}</span></button></div>`;
  }
  return `<section class="clk-sec pdt-sec" data-key="pdt-sec" aria-labelledby="pdt-h"><h3 id="pdt-h" class="g1-h3">${th('monde.pdt.title')}</h3>
    <p class="xsmall muted">${th('monde.pdt.hint')}</p>${inner}</section>`;
}

/** Carte « Pendant ce temps… » de l'accueil : la dernière publication (trois semaines), rien sinon. */
export function pendantCardHtml(ctx) {
  if (ctx.role === 'guest') return '';
  const q = ctx.use(PENDANT_KEY(ctx));
  const pub = q.data?.publie;
  if (!pub) return '';
  const at = Date.parse(pub.data?.pendant?.publishedAt || pub.updatedAt || '');
  if (!Number.isFinite(at) || Date.now() - at > RECENT) return '';
  return `<section class="card pdt-card" data-key="pdt-card" aria-labelledby="pdt-card-h"><div class="card-h"><h2 id="pdt-card-h">${icon('hourglass')}${esc(pub.title)}</h2></div>
    <div class="prose small">${ctx.md(pub.body || '')}</div></section>`;
}

export const pendantActions = {
  'pdt-proposer': async (el, ctx) => {
    el.disabled = true;
    try {
      await api.post(PENDANT_KEY(ctx), { lang: getLang() }, { queue: false });
      SANS.clear();
      store.invalidate(PENDANT_KEY(ctx), { exact: true });
      announce(t('monde.pdt.proposed'));
    } catch (e) { toast(e.message, { type: 'warn' }); } finally { el.disabled = false; }
  },
  'pdt-sans': (el) => { if (el.checked) SANS.delete(el.dataset.id); else SANS.add(el.dataset.id); },
  'pdt-publier': async (el, ctx) => {
    const body = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('pdt-body'))?.value;
    if (!(await ctx.confirm(t('monde.pdt.confirm'), { ok: t('monde.pdt.publish') }))) return;
    try {
      const r = await api.post(ctx.path(`/pendant/${el.dataset.id}/publier`), { body, sans: [...SANS] }, { queue: false });
      SANS.clear();
      store.invalidate(PENDANT_KEY(ctx), { exact: true });
      store.invalidate(CLOCKS(ctx), { exact: true });
      toast(t('monde.pdt.published', { n: r?.avancees?.length || 0 }), { type: 'ok' });
    } catch (e) { toast(e.message, { type: 'warn' }); }
  },
  'pdt-jeter': async (el, ctx) => {
    if (!(await ctx.confirm(t('monde.pdt.discardConfirm'), { danger: true, ok: t('monde.pdt.discard') }))) return;
    await api.del(ctx.path(`/entries/${el.dataset.id}`), { queue: false });
    SANS.clear();
    store.invalidate(PENDANT_KEY(ctx), { exact: true });
  },
};
