// Horloges et événements programmés (2.4, lot 3, M7) : logique pure, partagée par le client et le serveur.
// Horloge : entrée « clock » { segments: 4 | 6 | 8, filled: 0..segments } ; privée aux MJ (visibilité « gm ») ou montrée
// à la table (« group »). Événement programmé : entrée « reminder » avec data.gameAt (instant absolu de jeu, en minutes,
// voir shared/gametime.js) ; le serveur le marque firedAt et prévient les MJ quand le temps de jeu l'atteint.

export const CLOCK_SIZES = Object.freeze([4, 6, 8]);
export const CLOCK_LIMITS = Object.freeze({ clocks: 40, events: 60, title: 120 });
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);

/** État d'une horloge (valeurs bornées) : { segments, filled, full }. */
export function clockState(data) {
  const segments = CLOCK_SIZES.includes(int(data?.segments)) ? int(data.segments) : 4;
  const filled = Math.max(0, Math.min(segments, int(data?.filled)));
  return { segments, filled, full: filled === segments };
}
/** Données d'une horloge avancée de d segments (bornée). */
export function stepClock(data, d) {
  const s = clockState(data);
  return { ...(data || {}), segments: s.segments, filled: Math.max(0, Math.min(s.segments, s.filled + int(d))) };
}

/**
 * Horloge en SVG (camembert de n segments, k remplis), sans texte : l'appelant donne le libellé accessible (role="img").
 * Les couleurs viennent du thème (classes .clk-on / .clk-off / .clk-line).
 */
export function clockSvg(segments, filled, { size = 56, label = '' } = {}) {
  const n = CLOCK_SIZES.includes(int(segments)) ? int(segments) : 4;
  const k = Math.max(0, Math.min(n, int(filled)));
  const r = 45, c = 50;
  const pt = (i) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [(c + r * Math.cos(a)).toFixed(2), (c + r * Math.sin(a)).toFixed(2)]; };
  const wedges = Array.from({ length: n }, (_, i) => {
    const [x1, y1] = pt(i), [x2, y2] = pt(i + 1);
    return `<path class="${i < k ? 'clk-on' : 'clk-off'}" data-i="${i + 1}" d="M${c} ${c}L${x1} ${y1}A${r} ${r} 0 0 1 ${x2} ${y2}Z"/>`;
  }).join('');
  const esc = (x) => String(x).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  // 4.0 (apparences-a) : paliers exposés pour les gestes des apparences (data-paliers, data-rempli, --rempli/--paliers)
  return `<svg class="clk" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${esc(label)}" focusable="false" data-paliers="${n}" data-rempli="${k}"${k >= n ? ' data-plein=""' : ''} style="--paliers:${n};--rempli:${k}">${wedges}<circle class="clk-line" cx="${c}" cy="${c}" r="${r}"/></svg>`;
}

/** Événements programmés d'une liste d'entrées « reminder » (ceux qui ont un instant de jeu). */
export const gameEvents = (items) => (Array.isArray(items) ? items : []).filter((e) => e && e.type === 'reminder' && !e.deletedAt && Number.isFinite(Number(e.data?.gameAt)));
/** À venir (pas encore atteints, triés) et passés (atteints ou cochés, les plus récents d'abord). */
export function splitEvents(items, now) {
  const list = gameEvents(items);
  const past = (e) => !!e.data.done || !!e.data.firedAt || Number(e.data.gameAt) <= now;
  return {
    upcoming: list.filter((e) => !past(e)).sort((a, b) => a.data.gameAt - b.data.gameAt),
    past: list.filter(past).sort((a, b) => b.data.gameAt - a.data.gameAt),
  };
}
/**
 * Événements que le temps franchit : en avançant de before à after, ceux dont l'instant est dans ]before, after] et pas
 * encore atteints (fire) ; en reculant, ceux déjà atteints dont l'instant redevient futur (unfire).
 */
export function crossed(events, before, after) {
  const fire = [], unfire = [];
  for (const e of events) {
    const at = Number(e.data?.gameAt);
    if (!Number.isFinite(at)) continue;
    if (after > before && at > before && at <= after && !e.data.firedAt && !e.data.done) fire.push(e);
    if (after < before && e.data.firedAt && at > after) unfire.push(e);
  }
  return { fire, unfire };
}
/** Écart entre maintenant et un instant, en jours et minutes : { days, minutes, past }. */
export function untilParts(now, at) {
  const diff = Number(at) - Number(now);
  const m = Math.abs(diff);
  return { days: Math.floor(m / 1440), minutes: m % 1440, past: diff < 0 };
}
