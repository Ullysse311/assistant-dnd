/* « Quoi de neuf depuis ma dernière visite » : fil d'activité (GET …/activity, filtré par les droits de lecture
   côté serveur), filtres par type et par personne, regroupement par jour, marqueur « depuis ta dernière visite »
   (date enregistrée dans les préférences de campagne), liens vers les éléments. Les actions répétées d'une même
   personne sur le même élément (ou personnage), le même jour, tiennent sur une ligne : « … ×10 ». */
import { has, t } from '../core/i18n.js';
import * as W from './_wiki.js';
import { groupByDay, relativeDay, sinceIndex, groupRepeats } from './_wikilib.js';

export const actKey = (ctx, before) => ctx.path(`/activity?limit=60${before ? `&before=${encodeURIComponent(before)}` : ''}`);
export const VERB_ICON = { created: 'plus', updated: 'edit', published: 'users', visibility: 'eye', deleted: 'trash', commented: 'chat', character_created: 'shield', character_died: 'flame', character_status: 'shield', character_action: 'heart', slack_posted: 'send', discord_posted: 'send' };
const seen = new Map(); // cid → date de la visite précédente (capturée à l'arrivée sur l'écran)

/** Phrase d'une ligne d'activité (texte, sans HTML). */
export function verbText(ctx, a) {
  const who = a.actorName || '?';
  // type traduit (« PNJ », « NPC », « question au MJ » : les sigles gardent leurs majuscules ; « lieu », « place »)
  const lab = a.entryType ? W.typeLabel(a.entryType) : '';
  const type = /^\p{Lu}{2}/u.test(lab) ? lab : lab.charAt(0).toLowerCase() + lab.slice(1);
  const title = a.entryTitle || a.characterName || '';
  const k = 'wiki.verb.' + a.verb;
  return has(k) ? t(k, { who, type, title }) : t('wiki.verb.other', { who, title });
}
/** Détail lisible (action de personnage), seulement s'il existe dans la langue de l'interface. */
export function detailText(ctx, a) {
  const d = a.detail;
  if (!d) return '';
  if (d.i18n?.[ctx.lang]?.q) return d.i18n[ctx.lang].q;
  if (ctx.lang === 'fr' && typeof d.q === 'string') return d.q;
  if (d.status && has('wiki.charStatus.' + d.status)) return t('wiki.charStatus.' + d.status);
  return '';
}
/** Lien vers l'élément d'une ligne d'activité (null si on ne peut pas l'ouvrir). */
export function actHref(ctx, a) {
  if (a.entryId && a.verb !== 'deleted') return W.entryHref(ctx, a.entryId);
  return null;
}
export function lastVisit(ctx) { return ctx.cprefs?.lastActivityVisit || null; }

export function actItem(ctx, a, { compact = false } = {}) {
  const { esc, icon } = ctx;
  const link = actHref(ctx, a);
  const text = verbText(ctx, a);
  const det = detailText(ctx, a);
  const ic = a.entryType ? W.typeIcon(a.entryType) : (VERB_ICON[a.verb] || 'more');
  const n = Number(a.count) || 1;
  const times = n > 1 ? ` <span class="pill line liens-times" title="${ctx.th('liens.act.times', { n })}" aria-label="${ctx.th('liens.act.times', { n })}">×${n}</span>` : '';
  const span = n > 1 && a.firstAt && !compact ? `${ctx.fmtDate(a.firstAt, 'time')}–${ctx.fmtDate(a.createdAt, 'time')}` : (compact ? ctx.fmtRel(a.createdAt) : ctx.fmtDate(a.createdAt, 'time'));
  const inner = `<span class="wk-act-i" aria-hidden="true">${icon(ic)}</span><span class="grow"><span class="wk-act-t">${esc(text)}${times}</span>${det ? `<span class="small muted wk-act-d">${esc(det)}</span>` : ''}</span><time class="small muted" datetime="${esc(a.createdAt)}">${esc(span)}</time>`;
  return `<li data-key="a-${esc(a.id)}">${link ? `<a class="wk-act" href="${esc(link)}">${inner}</a>` : `<span class="wk-act">${inner}</span>`}</li>`;
}

export const lazy = { id: 'activite', title: 'nav.activite', icon: 'wkPulse', nav: true, order: 30 };
export default {
  ...lazy,
  // en quittant l'écran, la prochaine arrivée capturera de nouveau la date de la visite précédente
  onLeave() { seen.clear(); },
  render(ctx) {
    const { th, esc, icon } = ctx;
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.activite')}</h1><p>${th('wiki.act.intro')}</p></div></header>`;
    if (!ctx.cprefs) return head + W.skelCards(2);
    // date de la visite précédente : capturée une fois à l'arrivée, puis la visite courante est enregistrée
    if (!seen.has(ctx.cid)) {
      seen.set(ctx.cid, lastVisit(ctx));
      const now = new Date().toISOString();
      setTimeout(() => ctx.setCampaignPrefs({ lastActivityVisit: now }), 0);
    }
    const since = seen.get(ctx.cid);
    const pages = [undefined, ...(ctx.ui.befores || [])].map((b) => ctx.use(actKey(ctx, b)));
    const first = pages[0];
    if (first.loading) return head + W.subnav(ctx, 'activite') + W.skelCards(3);
    if (first.error) return head + W.subnav(ctx, 'activite') + W.errHtml(ctx, first.error, ctx.path('/activity'));
    const all = pages.flatMap((p) => p.data?.items || []);
    const lastPage = pages[pages.length - 1].data?.items || [];
    const fType = ctx.ui.type || '';
    const fWho = ctx.ui.who || '';
    const items = all.filter((a) => (!fType || a.entryType === fType || (fType === 'character' && !a.entryId && a.characterId)) && (!fWho || a.actorId === fWho));
    const types = [...new Set(all.map((a) => a.entryType).filter(Boolean))];
    const people = [...new Map(all.map((a) => [a.actorId, a.actorName])).entries()].filter(([id]) => id);
    const nNew = since ? all.filter((a) => Date.parse(a.createdAt) > Date.parse(since)).length : 0;
    const banner = since ? `<div class="banner${nNew ? ' ok' : ''}" data-key="since">${icon(nNew ? 'star' : 'check')}<span>${nNew ? th('wiki.act.newSince', { n: nNew, when: ctx.fmtRel(since) }) : th('wiki.act.nothingNew', { when: ctx.fmtRel(since) })}</span></div>`
      : `<div class="banner" data-key="since">${icon('star')}<span>${th('wiki.act.firstVisit')}</span></div>`;
    const tools = `<div class="wk-filters" data-key="tools">
        <label class="wk-sel"><span>${th('wiki.filter.type')}</span><select data-a="wk-act-type"><option value="">${th('wiki.all')}</option>${types.map((x) => `<option value="${esc(x)}"${fType === x ? ' selected' : ''}>${esc(W.typesLabel(x))}</option>`).join('')}<option value="character"${fType === 'character' ? ' selected' : ''}>${th('wiki.act.characters')}</option></select></label>
        <label class="wk-sel"><span>${th('wiki.act.who')}</span><select data-a="wk-act-who"><option value="">${th('wiki.filter.anyone')}</option>${people.map(([id, name]) => `<option value="${esc(id)}"${fWho === id ? ' selected' : ''}>${esc(name || '?')}</option>`).join('')}</select></label></div>`;
    if (!items.length) return head + W.subnav(ctx, 'activite') + banner + tools + W.emptyHtml(ctx, all.length ? t('wiki.empty.filtered') : t('wiki.act.empty'));
    const grouped = groupRepeats(items);
    const cut = sinceIndex(grouped, since);
    const marker = `<li class="wk-since" data-key="marker" role="separator"><span>${th('wiki.act.sinceMarker')}</span></li>`;
    let idx = 0;
    const days = groupByDay(grouped).map((g) => {
      const rel = relativeDay(g.day);
      const label = rel ? t('wiki.act.' + rel) : ctx.fmtDate(g.day + 'T12:00:00', 'long');
      const rows = g.items.map((a) => { const html = (idx === cut && cut > 0 ? marker : '') + actItem(ctx, a); idx++; return html; }).join('');
      return `<section class="wk-day" aria-labelledby="d-${esc(g.day)}" data-key="d-${esc(g.day)}"><h2 class="wk-h3" id="d-${esc(g.day)}">${esc(label)}</h2><ul class="wk-actlist">${rows}</ul></section>`;
    }).join('');
    const more = lastPage.length >= 60 ? `<div class="row center" data-key="more"><button type="button" class="btn" data-a="wk-act-more" data-before="${esc(lastPage[lastPage.length - 1].id)}">${icon('down')}<span>${th('wiki.more')}</span></button></div>` : '';
    return `${head}${W.subnav(ctx, 'activite')}${banner}${tools}<div class="card wk-acts" data-key="acts">${days}</div>${more}`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-act-type': (el, ctx) => ctx.set({ type: el.value }),
    'wk-act-who': (el, ctx) => ctx.set({ who: el.value }),
    'wk-act-more': (el, ctx) => ctx.set({ befores: [...(ctx.ui.befores || []), el.dataset.before] }),
  },
};
