/* Message à tous (2.7, A7) : bandeau en haut de l'appli, sous la ligne de l'en-tête, pour tout compte connecté.
   - message du serveur (administrateur) partout ; message de la campagne (MJ) dans cette campagne ;
   - relu à l'avis temps réel { kind: 'announcement' } (core/store.js) et au plus tard chaque minute ;
   - chacun le ferme chez lui (préférence du compte hiddenNotices : identifiants fermés, les 20 derniers) ; un
     nouveau message a un nouvel identifiant : il revient ;
   - le texte est une donnée (échappé), le niveau info ou alerte change la couleur et le rôle ARIA.
   Module du cœur (pas une vue) : il est chargé avec la coquille, quel que soit l'écran ouvert. */
import { esc } from './util.js';
import { t, th, fmtDate } from './i18n.js';
import { icon } from './icons.js';
import { store } from './store.js';
import { setUserPrefs, userPrefs } from './prefs.js';
import { announce } from './dom.js';

export const NOTICES = '/api/announcements';
const TTL = 60_000;
const KEEP = 20;

/** Clé du cache : messages du serveur, et ceux de la campagne affichée. */
export const noticesKey = (cid) => (cid ? `${NOTICES}?campaign=${encodeURIComponent(cid)}` : NOTICES);

/** Messages à montrer (ni fermés par ce compte, ni échus). Lecture suivie : la coquille se redessine quand ils changent. */
export function visibleNotices(ctx) {
  if (!ctx?.me) return [];
  const q = store.use(noticesKey(ctx.cid), { ttl: TTL });
  const hidden = new Set(Array.isArray(ctx.prefs?.hiddenNotices) ? ctx.prefs.hiddenNotices : []);
  const t0 = Date.now();
  return (q.data?.items || []).filter((n) => n && !hidden.has(n.id) && (!n.endsAt || Date.parse(n.endsAt) > t0));
}

/** HTML des bandeaux (rien sans message). */
export function noticeHtml(ctx) {
  return visibleNotices(ctx).map((n) => {
    const warn = n.level === 'warn';
    const from = n.scope === 'campaign' ? t('ann.from.campaign') : t('ann.from.all');
    const until = n.endsAt ? ` · ${t('ann.until', { date: fmtDate(n.endsAt, 'datetime') })}` : '';
    return `<section class="tb-turn gdg-notice${warn ? ' warn' : ''}" data-key="notice-${esc(n.id)}" role="${warn ? 'alert' : 'status'}" aria-labelledby="notice-t-${esc(n.id)}">
      <div class="tb-txt">${icon('megaphone')}<b id="notice-t-${esc(n.id)}">${esc(n.text)}</b><span>${esc(from + until)}</span></div>
      <div class="tb-acts"><button type="button" class="iconbtn tb-close" data-a="notice-close" data-id="${esc(n.id)}" aria-label="${th('ann.close')}" title="${th('ann.close')}">${icon('x')}</button></div></section>`;
  }).join('');
}

/** Actions globales (core/actions.js) : fermer un message chez soi. */
export const noticeActions = {
  'notice-close': (el) => {
    const id = el.dataset.id;
    if (!id) return;
    const prev = Array.isArray(userPrefs().hiddenNotices) ? userPrefs().hiddenNotices : [];
    setUserPrefs({ hiddenNotices: [...prev.filter((x) => x !== id), id].slice(-KEEP) });
    announce(t('ann.closed'));
  },
};
