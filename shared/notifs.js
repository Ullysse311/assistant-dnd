/* Notifications repensées (3.2, lot 10, UX8) : logique pure partagée par le serveur (services/notifications.js : canal
   choisi par le destinataire ; services/maildigest.js : courriel des notifications) et le client (centre de
   notifications : regroupement, « pendant ton absence », réglages). Aucun DOM, aucun accès à Node.

   - Sujets (« types » de notification pour le joueur) : chaque genre de notification (kind) appartient à un sujet. Le
     réglage se fait par sujet : `users.prefs.notifTopics = { <sujet>: 'app' | 'mail' | 'off' }` (absent = 'app').
       app  : dans l'appli (cloche, temps réel, push selon l'appareil) ;
       mail : dans la cloche sans push, et dans un courriel (au plus un par heure) tant qu'elles restent non lues ;
       off  : coupé (ni cloche, ni push, ni courriel).
     Le sujet « table » (c'est à toi, initiative, carte X…) se vit à la table : pas de courriel ; la carte X ne se coupe
     jamais. Le sujet « compte » (alertes, sécurité du compte, transmission de campagne) ne se coupe pas.
   - Regroupement : par soirée (une notification arrivée pendant une soirée, de 30 minutes avant son début à 2 heures
     après sa fin) ou par jour, puis par sujet (même don, même sondage, même page : une seule ligne avec le nombre).
   - « Pendant ton absence » : ce qui est arrivé depuis la dernière visite (instant gardé par l'appareil). */

export const NOTIF_CHANNELS = Object.freeze(['app', 'mail', 'off']);

/** Sujets, dans l'ordre des réglages ; kinds : genres du serveur (services/notifications.js TEXT). */
export const NOTIF_TOPICS = Object.freeze([
  { id: 'table', kinds: ['your_turn', 'on_deck', 'init_call', 'pause', 'revealed', 'roll_request', 'safety_x'], noMail: true },
  { id: 'mj', kinds: ['gm_answer', 'gm_bonus', 'xp_award', 'milestone', 'visual'] },
  { id: 'dons', kinds: ['gift', 'follower'] },
  { id: 'sondages', kinds: ['poll'] },
  { id: 'discussions', kinds: ['comment', 'mention'] },
  { id: 'soirees', kinds: ['session', 'recap', 'season', 'game_event', 'chronicle', 'expedition', 'exp_gm', 'handover'] },
  { id: 'compagnie', kinds: ['downtime', 'pregen', 'homebrew_player'] },
  { id: 'compte', kinds: ['admin_alert', 'mfa_reset', 'access_request', 'access_answer', 'campaign_transferred', 'campaign_players', 'app_feedback'], locked: true },
].map((t) => Object.freeze({ noMail: false, locked: false, ...t, kinds: Object.freeze(t.kinds) })));

export const NOTIF_TOPIC_IDS = Object.freeze(NOTIF_TOPICS.map((t) => t.id));
const TOPIC_OF = new Map(NOTIF_TOPICS.flatMap((t) => t.kinds.map((k) => [k, t.id])));
const BY_ID = new Map(NOTIF_TOPICS.map((t) => [t.id, t]));
/** Genres qui ne se coupent jamais, quel que soit le réglage (sécurité de la table). */
export const NEVER_OFF = Object.freeze(['safety_x']);

/** Sujet d'un genre de notification ('soirees' pour un genre inconnu). */
export const topicOf = (kind) => TOPIC_OF.get(kind) || 'soirees';

/** Réglage propre (forme fixe) : seulement des sujets connus, des canaux permis ; 'app' n'est pas gardé (défaut). */
export function cleanTopics(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const id of NOTIF_TOPIC_IDS) {
    const t = BY_ID.get(id);
    const c = v[id];
    if (t.locked || !NOTIF_CHANNELS.includes(c) || c === 'app') continue;
    if (c === 'mail' && t.noMail) continue;
    out[id] = c;
  }
  return out;
}

/** Canal d'un genre de notification pour ces préférences de compte : 'app' | 'mail' | 'off'. */
export function channelOf(prefs, kind) {
  if (NEVER_OFF.includes(kind)) return 'app';
  const t = BY_ID.get(topicOf(kind));
  if (!t || t.locked) return 'app';
  const c = prefs?.notifTopics?.[t.id];
  if (c === 'off') return 'off';
  if (c === 'mail' && !t.noMail) return 'mail';
  return 'app';
}

/** Clé du sujet précis d'une notification : même don, même sondage, même page, même demande… */
export function subjectKey(n) {
  const p = n?.payload || {};
  if (n?.kind === 'gift' && p.giftId) return `gift:${p.giftId}`;
  if (n?.kind === 'poll' && p.entryId) return `poll:${p.entryId}`;
  if (n?.kind === 'roll_request' && p.requestId) return `rq:${p.requestId}`;
  if (['comment', 'mention', 'gm_answer', 'revealed'].includes(n?.kind) && p.entryId) return `e:${p.entryId}`;
  return `n:${n?.id}`;
}

const HALF_HOUR = 30 * 60 * 1000;
const TWO_HOURS = 2 * 3600 * 1000;

/**
 * Groupes du centre de notifications. items : notifications (plus récentes d'abord ou non) ; sessions : soirées
 * lisibles [{ id, title, from, to }] (to null : en cours) ; dayOf(iso) : jour local (AAAA-MM-JJ par défaut, UTC).
 * Renvoie [{ key, seance: { id, title } | null, day, at, unread, subjects: [{ key, topic, items, latest, count, unread }] }],
 * le plus récent d'abord ; dans un groupe, les sujets du plus récent au plus ancien.
 */
export function groupNotifs(items, { sessions = [], dayOf = (iso) => String(iso || '').slice(0, 10), now = Date.now() } = {}) {
  const list = (Array.isArray(items) ? items : []).filter((n) => n && n.id).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const wins = (Array.isArray(sessions) ? sessions : []).map((s) => ({ s, a: Date.parse(s.from) - HALF_HOUR, b: (s.to ? Date.parse(s.to) : now) + TWO_HOURS })).filter((w) => Number.isFinite(w.a) && Number.isFinite(w.b));
  const groups = new Map();
  for (const n of list) {
    const t = Date.parse(n.createdAt);
    const w = Number.isFinite(t) ? wins.find((x) => t >= x.a && t <= x.b) : null;
    const key = w ? `s:${w.s.id}` : `d:${dayOf(n.createdAt)}`;
    if (!groups.has(key)) groups.set(key, { key, seance: w ? { id: w.s.id, title: w.s.title || '' } : null, day: w ? null : dayOf(n.createdAt), at: n.createdAt, unread: 0, subjects: new Map() });
    const g = groups.get(key);
    if (!n.readAt) g.unread++;
    const sk = subjectKey(n);
    if (!g.subjects.has(sk)) g.subjects.set(sk, { key: sk, topic: topicOf(n.kind), items: [], latest: n, count: 0, unread: 0 });
    const s = g.subjects.get(sk);
    s.items.push(n); s.count++;
    if (!n.readAt) s.unread++;
  }
  return [...groups.values()].map((g) => ({ ...g, subjects: [...g.subjects.values()] }));
}

/** Ce qui est arrivé depuis `since` (ISO) : { count, unread, byTopic: { sujet: n }, items } (rien sans `since`). */
export function absenceSummary(items, since) {
  const t0 = Date.parse(since || '');
  const list = Number.isFinite(t0) ? (Array.isArray(items) ? items : []).filter((n) => Date.parse(n.createdAt) > t0) : [];
  const byTopic = {};
  for (const n of list) { const k = topicOf(n.kind); byTopic[k] = (byTopic[k] || 0) + 1; }
  return { count: list.length, unread: list.filter((n) => !n.readAt).length, byTopic, items: list };
}

/** Absence assez longue pour le résumé « pendant ton absence » (3 heures par défaut). */
export const ABSENCE_MS = 3 * 3600 * 1000;
export const isAbsence = (since, now = Date.now(), min = ABSENCE_MS) => { const t = Date.parse(since || ''); return Number.isFinite(t) && now - t >= min; };
