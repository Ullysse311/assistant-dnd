/* Centre de notifications repensé (3.2, lot 10, UX8). Logique pure partagée : shared/notifs.js.

   - « À faire » en tête : dons à accepter, demandes de jet en attente, sondages entre deux soirées sans mon vote, avec
     les mêmes actions que le bandeau ou la carte d'origine (gift-accept, rq-answer, pl-vote : mêmes routes, mêmes droits
     vérifiés par le serveur). Rien de nouveau n'est lu : ce sont les caches que l'appli tient déjà.
   - « Pendant ton absence » : ce qui est arrivé depuis la dernière visite de cette campagne sur cet appareil (instant
     gardé dans le stockage local, gdg.vu.<compte>.<campagne>), après au moins 3 heures d'absence ; aussi en carte sur
     l'accueil.
   - Les notifications sont regroupées par soirée (de 30 minutes avant son début à 2 heures après sa fin) ou par jour,
     puis par sujet (même don, même sondage, même page : une seule ligne, avec le nombre). Marquer lue une ligne marque
     tout son sujet. */
import { store } from '../core/store.js';
import { t, th, fmtRel, fmtDate } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, ls } from '../core/util.js';
import { registerGlobalActions } from '../core/actions.js';
import { glisseAttrs } from '../core/gestes-logique.js';
import { notifText } from './_soiree-logic.js';
import { groupNotifs, absenceSummary, isAbsence, ABSENCE_MS, NOTIF_TOPIC_IDS } from '../../../shared/notifs.js';
import { giftsKey, giftTodoItems } from './_dons.js';
import { rqKey, requestTodoItems } from './_jets.js';
import { betweenKey, pollCardHtml } from './_sondage.js';

const NOTIF_LIMIT = 50;
export const notifKey = (cid) => `/api/notifications?${cid ? `campaign=${encodeURIComponent(cid)}&` : ''}limit=${NOTIF_LIMIT}`;
/** Soirées récentes (fenêtres du regroupement) : la liste que l'écran des sessions lit déjà (lisible par le joueur). */
export const sessionsKey = (cid) => `/api/campaigns/${cid}/entries?type=session&limit=20&sort=created`;

// ------------------------------------------------------------ dernière visite (« pendant ton absence »)
const visitKey = (uid, cid) => `gdg.vu.${uid}.${cid}`;
const since = new Map(); // campagne → visite précédente (ISO), fixée pour la vie de la page
const wrote = new Map(); // clé → dernier enregistrement (ms)
const WRITE_EVERY = 60 * 1000;
let current = null; // { uid, cid } de la campagne ouverte
/** Note la visite de la campagne ouverte (appelé à chaque rendu de la cloche ; écrit au plus une fois par minute). */
export function noteVisit(ctx) {
  if (!ctx?.me?.id || !ctx.cid) return;
  const k = visitKey(ctx.me.id, ctx.cid);
  current = { uid: ctx.me.id, cid: ctx.cid };
  if (!since.has(ctx.cid)) since.set(ctx.cid, ls.get(k, null));
  const now = Date.now();
  if (now - (wrote.get(k) || 0) > WRITE_EVERY) { ls.set(k, new Date(now).toISOString()); wrote.set(k, now); }
}
// l'onglet revient après une longue absence (téléphone posé) : la visite précédente est le dernier passage noté
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !current) return;
    const k = visitKey(current.uid, current.cid);
    const last = wrote.get(k) || 0;
    if (last && Date.now() - last >= ABSENCE_MS) { since.set(current.cid, new Date(last).toISOString()); wrote.delete(k); }
  });
}
/** Début de l'absence à résumer pour cette campagne (ISO), ou null (pas d'absence assez longue, ou déjà vue). */
export const absenceSince = (ctx) => { const s = since.get(ctx?.cid); return isAbsence(s) ? s : null; };
const dismissAbsence = (cid) => since.set(cid, null);

// ------------------------------------------------------------ « À faire »
/** Sondages entre deux soirées encore ouverts, où je peux voter et ne l'ai pas fait. */
function pollTodoItems(ctx) {
  const items = store.get(betweenKey(ctx))?.items || [];
  return items.filter((p) => p.open && p.canVote && (p.mine === null || p.mine === undefined))
    .map((p) => `<li class="nc-todo-li nc-poll" data-key="nc-pl-${esc(p.id)}">${pollCardHtml(ctx, p, { key: `nc-pl-${p.id}`, card: false })}</li>`);
}
/** Lignes « À faire » (dons, jets, sondages) : liste de HTML. */
export function todoItems(ctx) {
  if (!ctx?.cid || !ctx.me) return [];
  return [...giftTodoItems(ctx), ...requestTodoItems(ctx), ...pollTodoItems(ctx)];
}
/** Caches lus par « À faire » et le regroupement (relus à l'ouverture du centre). */
export function centerKeys(ctx) {
  if (!ctx?.cid) return [];
  const keys = [sessionsKey(ctx.cid), betweenKey(ctx)];
  if (ctx.role === 'player') keys.push(giftsKey(ctx), rqKey(ctx), ctx.path('/characters'));
  return keys;
}
/** Une clé du store concerne-t-elle le centre ouvert (pour le redessiner) ? */
export const centerWatches = (ctx, key) => typeof key === 'string' && (key.startsWith('/api/notifications') || centerKeys(ctx).some((k) => key === k || key.startsWith(k.split('?')[0])));

function todoHtml(ctx) {
  const list = todoItems(ctx);
  if (!list.length) return '';
  return `<section class="nc-todo" data-key="nc-todo" aria-labelledby="nc-todo-h"><h3 id="nc-todo-h" class="nc-h">${icon('check')}<span>${th('nc.todo')}</span><span class="pill brand num">${list.length}</span></h3>
    <ul class="list nc-todo-list">${list.join('')}</ul></section>`;
}

// ------------------------------------------------------------ « pendant ton absence »
const topicsLine = (byTopic) => NOTIF_TOPIC_IDS.filter((k) => byTopic[k]).map((k) => `<span class="pill line">${th('nc.topic.' + k)} · <span class="num">${byTopic[k]}</span></span>`).join('');
function absenceHtml(ctx, items, { card = false } = {}) {
  const s = absenceSince(ctx);
  if (!s) return '';
  const sum = absenceSummary(items, s);
  const todo = card ? todoItems(ctx).length : 0;
  if (!sum.count && !todo) return '';
  const intro = th('nc.away.since', { when: fmtRel(s) });
  const what = sum.count ? th('nc.away.count', { n: sum.count }) : '';
  const todoLine = todo ? `<p class="nc-away-todo">${icon('check')}<span>${th('nc.away.todo', { n: todo })}</span></p>` : '';
  const ok = `<button type="button" class="btn sm ghost" data-a="nc-away-ok">${icon('check')}<span>${th('nc.away.ok')}</span></button>`;
  if (card) {
    return `<section class="card nc-away-card" data-key="nc-away" aria-labelledby="nc-away-h"><div class="card-h"><h2 id="nc-away-h">${icon('clock')}<span>${th('nc.away.title')}</span></h2></div>
      <p>${intro}${what ? ` ${what}` : ''}</p>${sum.count ? `<p class="row wrap nc-away-topics">${topicsLine(sum.byTopic)}</p>` : ''}${todoLine}
      <div class="row"><button type="button" class="btn primary" data-a="so-notif-open">${icon('bell')}<span>${th('nc.away.open')}</span></button>${ok}</div></section>`;
  }
  return `<section class="nc-away" data-key="nc-away" aria-labelledby="nc-away-h2"><h3 id="nc-away-h2" class="nc-h">${icon('clock')}<span>${th('nc.away.title')}</span></h3>
    <p class="small">${intro}${what ? ` ${what}` : ''}</p>${sum.count ? `<p class="row wrap nc-away-topics">${topicsLine(sum.byTopic)}</p>` : ''}<div class="row">${ok}</div></section>`;
}
/** Carte « Pendant ton absence » de l'accueil ('' sans absence, ou rien de neuf). */
export function absenceCardHtml(ctx) {
  if (!ctx?.cid || !ctx.me || ctx.role === 'guest') return '';
  const q = ctx.use(notifKey(ctx.cid));
  if (!absenceSince(ctx)) return '';
  return absenceHtml(ctx, q.data?.items || [], { card: true });
}

// ------------------------------------------------------------ groupes
const localDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function sessionWindows(cid) {
  return (store.get(sessionsKey(cid))?.items || []).map((e) => ({ id: e.id, title: e.title, from: e.data?.startedAt, to: e.data?.endedAt || null, live: e.data?.status === 'live' }))
    .filter((s) => s.from && (s.to || s.live));
}
function dayLabel(day) {
  const today = localDay(new Date().toISOString());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (day === today) return th('nc.today');
  if (day === localDay(y.toISOString())) return th('nc.yesterday');
  return esc(fmtDate(`${day}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long' }));
}
/**
 * Listes groupées. o.recent : { id, ids } de la ligne qu'on vient de marquer lue (bouton « Annuler » quelques secondes).
 * Chaque ligne garde les sélecteurs d'avant (li.so-unread, button.so-notif[data-a=so-notif-go], glisser so-notif-lue).
 */
export function groupsHtml(ctx, items, { recent = null } = {}) {
  const groups = groupNotifs(items, { sessions: ctx?.cid ? sessionWindows(ctx.cid) : [], dayOf: localDay });
  return groups.map((g) => {
    const h = g.seance ? `${icon('campfire')}<span>${th('nc.seance', { title: g.seance.title || t('nc.seanceUntitled') })}</span>` : `${icon('calendar')}<span>${dayLabel(g.day)}</span>`;
    return `<section class="nc-group" data-key="nc-${esc(g.key)}" aria-label="${esc(g.seance ? t('nc.seance', { title: g.seance.title || t('nc.seanceUntitled') }) : g.day)}"><h3 class="nc-h">${h}</h3>
      <ul class="list so-notifs">${g.subjects.map((s) => subjectLi(s, recent)).join('')}</ul></section>`;
  }).join('');
}
function subjectLi(s, recent) {
  const n = s.latest;
  const x = notifText(n, t);
  const unreadIds = s.items.filter((i) => !i.readAt).map((i) => i.id);
  const ids = unreadIds.join(',');
  const glisse = unreadIds.length ? ` data-id="${esc(n.id)}" data-ids="${esc(ids)}"${glisseAttrs(esc, { d: { a: 'so-notif-lue', lib: t('gp.sw.read'), ic: 'check', ton: 'ok' } })}` : '';
  const count = s.count > 1 ? ` <span class="pill line nc-count num" aria-label="${esc(t('nc.count', { n: s.count }))}">×${s.count}</span>` : '';
  const undo = !unreadIds.length && recent && recent.id === n.id
    ? `<button type="button" class="btn sm ghost gp-notif-undo" data-a="so-notif-unread" data-id="${esc(n.id)}" data-ids="${esc((recent.ids || [n.id]).join(','))}">${icon('undo')}<span>${th('undo.short')}</span></button>` : '';
  return `<li data-key="${esc(n.id)}" class="${unreadIds.length ? 'so-unread' : ''}"${glisse}><button type="button" class="so-notif" data-a="so-notif-go" data-id="${esc(n.id)}" data-ids="${esc(ids)}">
      <span class="t">${unreadIds.length ? `<span class="so-dot" aria-hidden="true"></span><span class="sr">${th('soiree.notif.new')} </span>` : ''}${esc(x.title)}${count}</span>
      ${x.body ? `<span class="s">${esc(x.body)}</span>` : ''}<span class="s">${esc(fmtRel(n.createdAt))}</span></button>${undo}</li>`;
}

/** Haut du centre : « Pendant ton absence » puis « À faire ». */
export function centerTopHtml(ctx, items) {
  if (!ctx?.cid) return '';
  return absenceHtml(ctx, items) + todoHtml(ctx);
}

registerGlobalActions({
  'nc-away-ok': (el, ctx) => { dismissAbsence(ctx.cid); el.closest('[data-key="nc-away"]')?.remove(); ctx.set?.({}); },
});
