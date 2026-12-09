/* Sondage éclair à la table (2.8, J8) : logique pure partagée par le serveur (services/polls.js), le client (mode
   Soirée, écran du MJ, écran de table) et le connecteur. Aucun DOM, aucun accès à Node.

   Un sondage est une entrée `poll` publiée au groupe et rattachée à la soirée en cours (fil de la séance) :
   - titre : la question ; data = { options: [texte, …] (2 à 6), secret (vote secret : jamais de nom), duration (30, 60,
     120 secondes, ou 0 : fermé à la main), openedAt, endsAt (null pour un sondage fermé à la main), closedAt, closedBy,
     withdrawn (retiré avant la fin) } ;
   - votes : table `votes` existante (celle des rumeurs), une ligne par membre (entry_id, user_id) : la valeur est le
     numéro de la réponse (1 à 6). Clé primaire (entrée, membre) : un seul vote par membre, modifiable tant que le
     sondage est ouvert.
   Un sondage dont l'heure de fin est passée est fermé, même si personne ne l'a encore écrit (pollStatus) : un
   redémarrage du serveur ne laisse jamais un sondage ouvert au-delà de sa durée. */

export const POLL_LIMITS = Object.freeze({
  question: 200, // caractères de la question
  option: 80, // caractères d'une réponse
  minOptions: 2,
  maxOptions: 6,
  recentS: 120, // un sondage fermé reste sur l'écran de table et en tête du mode Soirée pendant deux minutes
  manualMaxMin: 120, // un sondage « fermé à la main » oublié se ferme seul au bout de deux heures
});
/** Durées proposées, en secondes (0 : fermé à la main). */
export const DURATIONS = Object.freeze([30, 60, 120, 0]);
export const DEFAULT_DURATION = 60;

/* 3.2 (lot 9, JO10) : sondage entre deux soirées (« Où va-t-on la prochaine fois ? »). Même entrée `poll`, publiée au
   groupe, mais rattachée à aucune soirée (session_id NULL) : data.between = true, data.duration = null et data.endsAt =
   la date de fin choisie, de 10 minutes à 30 jours plus tard ; fermé par la tâche durable « sondage.fermer » à cette
   date. Au plus maxOpen sondages entre deux soirées ouverts à la fois par campagne ; un sondage fermé reste sur
   l'accueil recentDays jours. */
export const BETWEEN = Object.freeze({ minMin: 10, maxDays: 30, maxOpen: 5, recentDays: 3, defaultDays: 3 });

/**
 * Date de fin d'un sondage entre deux soirées : { endsAt } (ISO, à la seconde) ou { error: 'poll_ends' } (date illisible,
 * moins de 10 minutes ou plus de 30 jours plus tard).
 * @param {unknown} value
 * @param {number} [nowMs]
 * @returns {{ endsAt: string, error?: undefined } | { error: string, endsAt?: undefined }}
 */
export function cleanEndsAt(value, nowMs = Date.now()) {
  const t = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value.slice(0, 40)) : NaN;
  if (!Number.isFinite(t)) return { error: 'poll_ends' };
  if (t < nowMs + BETWEEN.minMin * 60000 - 1000 || t > nowMs + BETWEEN.maxDays * 86400000) return { error: 'poll_ends' };
  return { endsAt: new Date(Math.floor(t / 1000) * 1000).toISOString() };
}

/** Un sondage entre deux soirées encore ouvert, ou fermé il y a moins de recentDays jours (montré sur l'accueil) ? */
export function betweenRecent(data, nowMs = Date.now()) {
  const st = pollStatus(data, nowMs);
  if (st.open) return true;
  const c = Date.parse(st.closedAt || '');
  return Number.isFinite(c) && nowMs - c < BETWEEN.recentDays * 86400000;
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;
const line = (v) => String(v ?? '').replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Demande de sondage propre : { question, options, duration, secret } ou { error: code } (codes : poll_question,
 * poll_question_long, poll_options, poll_option_long, poll_duration). Les réponses vides sont écartées et les doublons
 * (casse et accents ignorés) fusionnés ; le vote est secret sauf `secret: false` explicite (« à main levée »).
 */
export function cleanPoll(input) {
  const i = input && typeof input === 'object' ? input : {};
  const question = line(i.question);
  if (!question) return { error: 'poll_question' };
  if (question.length > POLL_LIMITS.question) return { error: 'poll_question_long' };
  const seen = new Set();
  const options = [];
  for (const raw of Array.isArray(i.options) ? i.options.slice(0, 20) : []) {
    const o = line(typeof raw === 'string' || typeof raw === 'number' ? raw : '');
    if (!o) continue;
    if (o.length > POLL_LIMITS.option) return { error: 'poll_option_long' };
    const k = fold(o);
    if (seen.has(k)) continue;
    seen.add(k);
    options.push(o);
  }
  if (options.length < POLL_LIMITS.minOptions || options.length > POLL_LIMITS.maxOptions) return { error: 'poll_options' };
  const duration = i.duration === undefined || i.duration === null || i.duration === '' ? DEFAULT_DURATION : Number(i.duration);
  if (!DURATIONS.includes(duration)) return { error: 'poll_duration' };
  return { question, options, duration, secret: i.secret !== false };
}

const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const iso = (t) => new Date(t).toISOString();

/**
 * État d'un sondage à l'instant nowMs : { open, closedAt, endsAt, auto }. Fermé s'il porte closedAt, si son heure de
 * fin est passée (closedAt = endsAt) ou, fermé à la main, s'il est ouvert depuis plus de manualMaxMin (auto : la
 * fermeture vient de l'heure, pas d'un geste).
 */
export function pollStatus(data, nowMs = Date.now()) {
  const d = data && typeof data === 'object' ? data : {};
  const endsAt = ms(d.endsAt) != null ? d.endsAt : null;
  if (d.closedAt) return { open: false, closedAt: d.closedAt, endsAt, auto: false };
  if (endsAt && nowMs >= ms(endsAt)) return { open: false, closedAt: endsAt, endsAt, auto: true };
  const opened = ms(d.openedAt);
  if (!endsAt && opened != null && nowMs >= opened + POLL_LIMITS.manualMaxMin * 60000) return { open: false, closedAt: iso(opened + POLL_LIMITS.manualMaxMin * 60000), endsAt: null, auto: true };
  return { open: true, closedAt: null, endsAt, auto: false };
}

/** Le sondage fermé l'a-t-il été il y a moins de recentS secondes ? (écran de table, tête du mode Soirée) */
export function recentlyClosed(data, nowMs = Date.now(), windowS = POLL_LIMITS.recentS) {
  const st = pollStatus(data, nowMs);
  if (st.open) return false;
  const c = ms(st.closedAt);
  return c != null && nowMs - c < windowS * 1000;
}

/**
 * Décompte. n : nombre de réponses ; votes : [{ value (1 à n), name? }]. Renvoie { counts, pct, total, winners
 * (numéros des réponses en tête, 1 à n ; vide sans vote), voters? (noms par réponse, triés, seulement withNames) }.
 * Les pourcentages sont arrondis par la méthode du plus fort reste : leur somme fait toujours 100 (ou 0).
 */
export function tally(n, votes, { withNames = false } = {}) {
  const counts = new Array(n).fill(0);
  const voters = withNames ? Array.from({ length: n }, () => []) : null;
  for (const v of Array.isArray(votes) ? votes : []) {
    const k = Number(v?.value);
    if (!Number.isInteger(k) || k < 1 || k > n) continue;
    counts[k - 1]++;
    if (voters) voters[k - 1].push(String(v.name || '?'));
  }
  const total = counts.reduce((a, b) => a + b, 0);
  const pct = largestRemainder(counts, total);
  const max = Math.max(0, ...counts);
  const winners = total ? counts.map((c, i) => (c === max ? i + 1 : 0)).filter(Boolean) : [];
  if (voters) for (const l of voters) l.sort((a, b) => a.localeCompare(b));
  return { counts, pct, total, winners, ...(voters ? { voters } : {}) };
}
function largestRemainder(counts, total) {
  if (!total) return counts.map(() => 0);
  const raw = counts.map((c) => (100 * c) / total);
  const out = raw.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (rest <= 0) break; if (counts[i]) { out[i]++; rest--; } }
  return out;
}

/** Secondes restantes avant la fin (arrondi au-dessus, jamais négatif) ; null pour un sondage fermé à la main. */
export function remainingS(endsAt, nowMs = Date.now()) {
  const e = ms(endsAt);
  if (e == null) return null;
  return Math.max(0, Math.ceil((e - nowMs) / 1000));
}
/** « 0:42 », « 1:05 », « 2:00 ». */
export function clockText(s) {
  const n = Math.max(0, Math.trunc(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}
