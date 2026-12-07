// Compte et données personnelles (2.8, lot 7, A10) et tableau de bord de l'administrateur (A12). Logique pure,
// partagée par le serveur (services/account.js, services/dashboard.js) et le client (Réglages → Confidentialité →
// Tes données, Réglages → Administration → Tableau de bord). Ni DOM ni Node.

/** Nom affiché d'un compte supprimé, dans chaque langue (le serveur traduit à la sortie : lib/former.js). */
export const FORMER_NAME = Object.freeze({ fr: 'Ancien membre', en: 'Former member' });
/** Préfixe de l'identifiant de connexion d'un compte supprimé (suivi de 10 caractères au hasard : jamais réutilisable). */
export const FORMER_PREFIX = 'ancien-';

/**
 * Ce que le Grimoire garde sur un membre, dans l'ordre de la page « Tes données ». fate : ce que devient la catégorie
 * quand le compte est supprimé : 'erased' (effacé), 'kept' (gardé, auteur rendu anonyme), 'mixed' (le privé est effacé,
 * ce qui a été montré à d'autres reste avec un auteur anonyme). count : clé du résumé chiffré du serveur (dataSummary).
 */
export const DATA_CATEGORIES = Object.freeze([
  { id: 'account', fate: 'erased', icon: 'user' },
  { id: 'security', fate: 'erased', icon: 'fingerprint', count: 'passkeys' },
  { id: 'devices', fate: 'erased', icon: 'globe', count: 'sessions' },
  { id: 'connector', fate: 'erased', icon: 'spark', count: 'connectorApps' },
  { id: 'notifications', fate: 'erased', icon: 'bell', count: 'notifications' },
  { id: 'memberships', fate: 'erased', icon: 'castle', count: 'campaigns' },
  { id: 'characters', fate: 'erased', icon: 'shield', count: 'characters' },
  { id: 'notes', fate: 'mixed', icon: 'feather', count: 'entries' },
  { id: 'comments', fate: 'kept', icon: 'chat', count: 'comments' },
  { id: 'rolls', fate: 'mixed', icon: 'dice', count: 'rolls' },
  { id: 'files', fate: 'mixed', icon: 'upload', count: 'files' },
  { id: 'ai', fate: 'mixed', icon: 'sparkle', count: 'aiCalls' },
  { id: 'journal', fate: 'kept', icon: 'key' },
]);

/** Le texte retapé confirme-t-il la suppression ? (identifiant du compte, casse et espaces autour ignorés). */
export function confirmMatches(typed, username) {
  const a = String(typed ?? '').trim().toLowerCase();
  return !!a && a === String(username ?? '').trim().toLowerCase();
}

// ------------------------------------------------------------ tableau de bord de l'administrateur

/** Compte actif : vu depuis 30 jours au plus ; dormant : pas vu depuis plus de 90 jours. */
export const ACTIVE_DAYS = 30;
export const DORMANT_DAYS = 90;
const DAY = 86400000;
/** Activité d'un compte d'après sa dernière visite (site ou connecteur) : 'active', 'quiet', 'dormant' ou 'never'. */
export function activityBucket(lastIso, nowMs = Date.now()) {
  if (!lastIso) return 'never';
  const t = Date.parse(lastIso);
  if (!Number.isFinite(t)) return 'never';
  const days = (nowMs - t) / DAY;
  if (days <= ACTIVE_DAYS) return 'active';
  return days > DORMANT_DAYS ? 'dormant' : 'quiet';
}
/** Compte des comptes par activité : { active, quiet, dormant, never } (lastActive : liste de dates ISO ou null). */
export function activityCounts(lastActive, nowMs = Date.now()) {
  const out = { active: 0, quiet: 0, dormant: 0, never: 0 };
  for (const d of lastActive || []) out[activityBucket(d, nowMs)] += 1;
  return out;
}
/**
 * Série mensuelle complète : months (du plus récent au plus ancien, comme lastMonths) et valeurs connues
 * ({ 'AAAA-MM': n }) → [{ month, n, pct }] du plus ancien au plus récent ; pct : hauteur relative (0 à 100) de la barre.
 */
export function monthlySeries(months, values = {}) {
  const list = [...(months || [])].reverse().map((m) => ({ month: m, n: Math.max(0, Number(values[m]) || 0) }));
  const max = Math.max(0, ...list.map((x) => x.n));
  return list.map((x) => ({ ...x, pct: max ? Math.round((x.n / max) * 100) : 0 }));
}
/** Une campagne est « en sommeil » sans soirée ni activité depuis plus de 90 jours (ou jamais). */
export function campaignAsleep(lastSessionDay, lastActivityIso, nowMs = Date.now()) {
  const last = [lastSessionDay ? Date.parse(`${String(lastSessionDay).slice(0, 10)}T12:00:00Z`) : NaN, lastActivityIso ? Date.parse(lastActivityIso) : NaN].filter(Number.isFinite);
  if (!last.length) return true;
  return (nowMs - Math.max(...last)) / DAY > DORMANT_DAYS;
}
