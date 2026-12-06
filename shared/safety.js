/* Outils de sécurité à la table (2.3, lot « Soirée de jeu », M4) : logique pure partagée par le serveur et le client.
   Lignes (à ne jamais voir en jeu) et voiles (hors champ seulement) : chaque membre note les siens ; la table n'en lit
   qu'une synthèse sans nom (sujets regroupés et comptés). Un sujet est soit une suggestion de la liste ci-dessous
   (« #clé », affichée dans la langue de chacun), soit un texte libre. */

export const SAFETY_LIMITS = Object.freeze({ items: 20, text: 80, note: 300 });
/** Réponses du bilan de fin de séance. */
export const MOODS = Object.freeze(['good', 'mixed', 'uneasy']);
/** Sujets suggérés (libellés dans web/src/i18n/parts/securite.js, safe.topic.<clé>). */
export const SAFETY_TOPICS = Object.freeze([
  'spiders', 'insects', 'children', 'torture', 'sexual', 'gore', 'bodyhorror', 'selfharm', 'animals', 'slavery',
  'racism', 'drowning', 'enclosed', 'fire', 'addiction', 'illness', 'abuse', 'religion',
]);

/** Forme de comparaison d'un sujet libre : minuscules, sans accents ni espaces superflus. */
export const topicKey = (s) => (String(s).startsWith('#') ? String(s) : String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim());

/**
 * Liste de sujets propre : tableau de textes (au plus SAFETY_LIMITS.items, SAFETY_LIMITS.text caractères chacun), sans
 * doublon ni vide ; une suggestion inconnue (« #… ») est écartée. Renvoie null si la liste n'est pas valable.
 */
export function cleanTopics(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) return null;
  const out = []; const seen = new Set();
  for (const raw of list) {
    if (typeof raw !== 'string') return null;
    const s = Array.from(raw, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (s.length > SAFETY_LIMITS.text) return null;
    if (s.startsWith('#') && !SAFETY_TOPICS.includes(s.slice(1))) continue;
    const k = topicKey(s);
    if (seen.has(k)) continue;
    seen.add(k); out.push(s);
  }
  return out.length > SAFETY_LIMITS.items ? null : out;
}

/**
 * Synthèse sans nom de plusieurs listes [{ lines, veils }] : { lines: [{ text, n }], veils: [{ text, n }] }, sujets
 * regroupés (même texte à la casse et aux accents près), du plus cité au moins cité, puis dans l'ordre alphabétique.
 * Un sujet à la fois ligne pour l'un et voile pour l'autre compte comme ligne (la plus stricte l'emporte) et n'apparaît
 * qu'une fois ; n compte alors les deux.
 */
export function synthesis(lists = []) {
  const lines = new Map(); const veils = new Map();
  const add = (m, s) => { const k = topicKey(s); const cur = m.get(k); if (cur) cur.n += 1; else m.set(k, { text: s, n: 1 }); };
  for (const l of lists) {
    const ls = cleanTopics(l?.lines) || []; const vs = cleanTopics(l?.veils) || [];
    const mine = new Set(ls.map(topicKey));
    for (const s of ls) add(lines, s);
    for (const s of vs) if (!mine.has(topicKey(s))) add(veils, s);
  }
  for (const [k, v] of veils) if (lines.has(k)) { lines.get(k).n += v.n; veils.delete(k); }
  const sort = (m) => [...m.values()].sort((a, b) => b.n - a.n || topicKey(a.text).localeCompare(topicKey(b.text)));
  return { lines: sort(lines), veils: sort(veils) };
}
