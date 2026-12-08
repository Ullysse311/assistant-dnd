// Chuchotements et réactions du fil (3.0, lot 4, JO4) : ce que le serveur et le client partagent. Les réactions sont une
// liste FERMÉE de codes courts (jamais un emoji arbitraire écrit en base) ; le client montre le glyphe, le lecteur
// d'écran entend le nom dans la langue du joueur.

/** Réactions possibles sur une ligne du fil de la soirée : code (en base), glyphe, nom FR / EN. */
export const EMOJIS_FIL = Object.freeze([
  { code: 'up', glyph: '👍', fr: 'D’accord', en: 'Agree' },
  { code: 'laugh', glyph: '😂', fr: 'Rire', en: 'Laugh' },
  { code: 'wow', glyph: '😮', fr: 'Surpris', en: 'Wow' },
  { code: 'sad', glyph: '😢', fr: 'Triste', en: 'Sad' },
  { code: 'fire', glyph: '🔥', fr: 'Épique', en: 'Epic' },
  { code: 'dice', glyph: '🎲', fr: 'Coup de dés', en: 'Lucky roll' },
  { code: 'heart', glyph: '❤️', fr: 'J’adore', en: 'Love it' },
  { code: 'skull', glyph: '💀', fr: 'Aïe', en: 'Ouch' },
]);
export const CODES_FIL = Object.freeze(EMOJIS_FIL.map((e) => e.code));
/** @param {string} code */
export const emojiFil = (code) => EMOJIS_FIL.find((e) => e.code === code) || null;

/** Bornes des chuchotements (serveur : refus au-delà ; client : compteur). */
export const CHUCHO = Object.freeze({
  min: 2, // participants, soi compris
  max: 4,
  texte: 500, // caractères d'un message
  messages: 200, // messages gardés par chuchotement
  parSoiree: 30, // chuchotements par soirée
  gardeH: 18, // filet : effacé au plus tard 18 h après son dernier message, même si la soirée n'est pas terminée
});

/**
 * Réactions d'une ligne, regroupées pour l'affichage : [{ code, n, names, mine }] dans l'ordre de la liste fermée.
 * @param {{ emoji: string, user_id: string, name?: string }[]} rows
 * @param {string} [userId]
 */
export function regrouperReactions(rows, userId) {
  /** @type {Map<string, { code: string, n: number, names: string[], mine: boolean }>} */
  const by = new Map();
  for (const r of rows || []) {
    if (!CODES_FIL.includes(r.emoji)) continue;
    const g = by.get(r.emoji) || { code: r.emoji, n: 0, names: [], mine: false };
    g.n++;
    if (r.name) g.names.push(String(r.name));
    if (userId && r.user_id === userId) g.mine = true;
    by.set(r.emoji, g);
  }
  return CODES_FIL.filter((c) => by.has(c)).map((c) => by.get(c));
}
