/* 2.6 (M13) Plusieurs MJ par campagne : logique pure du client (aucun DOM), testée par test/web/equipe-mj.test.js.
   - qui mène une sortie aujourd'hui, vu du client (rôles des membres de la campagne, fuseau de la campagne) ;
   - « mes sorties » et « sorties à venir » (écran du MJ, tableau des expéditions) ;
   - texte et destination des avis « exp_gm » (MJ d'une sortie) et « handover » (passation).
   Les droits restent vérifiés par le serveur (lib/perms.js, services/gmteam.js) : ici, seulement ce qu'on montre. */
import { leadOf, activeLead, localToday, tzOf, isMyOuting } from '../../../shared/gmteam.js';

/** Date du jour dans le fuseau de la campagne (settings.timezone), comme le serveur. */
export const campaignToday = (settings, now = Date.now()) => localToday(tzOf(settings), now);
/** roleOf(userId) d'après la liste des membres de la campagne ([{ id, role }]). */
export const roleFinder = (members = []) => (uid) => (members || []).find((m) => m && m.id === uid)?.role || null;

/** Qui mène la sortie aujourd'hui (userId) ou null : MJ désigné de la campagne, ou MJ invité dans sa période. */
export function leadNow(e, { members = [], today } = {}) {
  return activeLead(e?.data, today, roleFinder(members), { deleted: !!e?.deletedAt });
}

/**
 * État « MJ de la sortie » pour l'affichage d'une carte d'expédition :
 * { lead, active, guest, mine, guestMine } — lead : data.gm normalisé (ou null) ; active : userId de celui qui mène
 * aujourd'hui (ou null) ; mine : je mène cette sortie aujourd'hui ; guestMine : je la mène comme MJ invité.
 */
export function leadState(e, { members = [], today, userId, role } = {}) {
  const lead = leadOf(e?.data);
  const active = leadNow(e, { members, today });
  const mine = !!userId && active === userId;
  return { lead, active, guest: !!lead?.guest, mine, guestMine: mine && role !== 'gm' };
}

const STATUS_OPEN = new Set(['proposed', 'scheduled']);
const statusOf = (e) => (['proposed', 'scheduled', 'done', 'cancelled'].includes(e?.data?.status) ? e.data.status : 'proposed');

/** Filtre « Mes sorties » : expéditions dont je suis le MJ désigné ; « Toutes » : la liste telle quelle. */
export const outingFilter = (items = [], { mine = false, userId } = {}) => (mine ? (items || []).filter((e) => isMyOuting(e, userId)) : items || []);

/**
 * Sorties à venir (écran du MJ) : proposées ou validées, pas passées (date absente = à venir), triées par date, au
 * plus `limit`. mine : seulement celles que je mène.
 */
export function upcomingOutings(items = [], { today, mine = false, userId, limit = 5 } = {}) {
  return outingFilter(items, { mine, userId })
    .filter((e) => !e?.deletedAt && STATUS_OPEN.has(statusOf(e)) && (!e.data?.date || !today || e.data.date >= today))
    .sort((a, b) => String(a.data?.date || '9999').localeCompare(String(b.data?.date || '9999')) || String(a.title || '').localeCompare(String(b.title || '')))
    .slice(0, Math.max(0, limit));
}

/** Expéditions que je mène aujourd'hui comme MJ invité (bandeau du tableau des expéditions). */
export function myGuestOutings(items = [], { members = [], today, userId, role } = {}) {
  if (!userId || role === 'gm') return [];
  return (items || []).filter((e) => leadState(e, { members, today, userId, role }).guestMine);
}

// ------------------------------------------------------------ avis (cloche)
export const GMT_NOTIFS = ['exp_gm', 'handover'];
/** Jour lisible (« 20 décembre » / « 20 December ») d'une date AAAA-MM-JJ, sinon la valeur telle quelle. */
export function dayLabel(d, lang = 'fr') {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return String(d || '');
  try { return new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return d; }
}
/** Texte d'un avis « exp_gm » ou « handover » ({ title, body }) dans la langue de l'interface (t). */
export function gmtNotif(n, t) {
  const p = n?.payload || {};
  const title = String(p.title || '');
  const lang = t('gift.lang') === 'en' ? 'en' : 'fr';
  if (n?.kind === 'handover') return { title: t('gmt.notif.handover', { by: p.by || '' }), body: title };
  if (n?.kind !== 'exp_gm') return null;
  switch (p.action) {
    case 'assigned': return p.guest
      ? { title: t('gmt.notif.assignedGuest'), body: p.until ? t('gmt.notif.until', { title, until: dayLabel(p.until, lang) }) : title }
      : { title: t('gmt.notif.assigned'), body: title };
    case 'removed': return { title: t('gmt.notif.removed'), body: title };
    case 'signoff': return { title: t('gmt.notif.signoff', { by: p.by || '' }), body: title };
    default: return { title: t('gmt.notif.signup', { by: p.by || '' }), body: title };
  }
}
/** Où mène l'avis : la passation (wiki) ou le tableau des expéditions. */
export function gmtTarget(n) {
  const p = n?.payload || {};
  if (n?.kind === 'handover') return p.entryId ? { view: 'wiki', id: p.entryId } : { view: 'expeditions', id: null };
  if (n?.kind === 'exp_gm') return { view: 'expeditions', id: null };
  return null;
}
