/* Carnet de bord du MJ (3.2, lot 10, MJ7) : logique pure partagée par le serveur (services/carnetbord.js) et le client
   (panneau « Carnet de bord » de l'écran du MJ, plan de session). Aucun accès à la base ni au DOM.
   Une marque : « à reprendre » (resume), « idée » (idea), « promesse » faite à un joueur (promise), « a brillé » (shine :
   un joueur mis en avant, compté par l'équilibre des projecteurs) ou simple note. Les marques ouvertes « à reprendre »,
   « idée » et « promesse » sont reprises dans le plan de la session suivante. */

export const LOG_KINDS = Object.freeze(['resume', 'idea', 'promise', 'shine', 'note']);
/** Genres repris dans le plan de la session suivante tant qu'ils restent ouverts. */
export const CARRIED_KINDS = Object.freeze(['resume', 'idea', 'promise']);
export const LOG_STATUS = Object.freeze(['open', 'done', 'dropped']);
export const LOG_LIMITS = Object.freeze({ text: 500, perSession: 300, open: 500, list: 200 });

const ms = (iso) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? t : NaN; };

/**
 * Chronomètre d'une session (data d'une entrée « session ») à l'instant `now` (ISO) : secondes de jeu écoulées depuis
 * le lancement, pauses retirées (data.pauses [{ from, to }] et la pause en cours data.pause { at }). Une session finie
 * s'arrête à data.endedAt. null sans date de lancement lisible.
 * @param {any} data @param {string} now
 * @returns {{ startedAt: string, elapsed: number, paused: boolean, running: boolean } | null}
 */
export function sessionClock(data, now) {
  const d = data && typeof data === 'object' ? data : {};
  const start = ms(d.startedAt);
  if (!Number.isFinite(start)) return null;
  const live = d.status === 'live';
  const endMs = live ? ms(now) : ms(d.endedAt);
  const stop = Number.isFinite(endMs) ? endMs : ms(now);
  let pausedMs = 0;
  for (const p of Array.isArray(d.pauses) ? d.pauses : []) {
    const a = ms(p?.from), b = ms(p?.to);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) pausedMs += Math.min(b, stop) - Math.max(a, start);
  }
  const paused = live && !!d.pause && Number.isFinite(ms(d.pause.at));
  if (paused) pausedMs += Math.max(0, stop - Math.max(ms(d.pause.at), start));
  const elapsed = Math.max(0, Math.round((stop - start - Math.max(0, pausedMs)) / 1000));
  return { startedAt: new Date(start).toISOString(), elapsed, paused, running: live && !paused };
}

/** « 1:05:09 » ou « 12:04 » (heures seulement s'il y en a). */
export function clockText(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** Marques reprises dans le plan d'une session : ouvertes, d'un genre repris, d'une autre session que `sessionId`. */
export function carriedItems(items, sessionId = null) {
  return (Array.isArray(items) ? items : []).filter((x) => x && x.status === 'open' && CARRIED_KINDS.includes(x.kind) && (!sessionId || x.sessionId !== sessionId));
}
