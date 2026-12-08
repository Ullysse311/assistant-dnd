// Documents à révéler par morceaux (3.1, lot 6, MJ10) : logique pure partagée par le serveur (services/morceaux.js,
// projection des entrées) et le client (views/_morceaux.js).
//
// Modèle (aucune table neuve) : un document (entrée « handout ») porte data.pieces = { n } (nombre de morceaux) ; chaque
// morceau est une entrée « handout » enfant (parent_id = le document) avec data.piece = { i, x, y, w, h } (rang, et place
// dans le document entier, en fractions, pour une carte découpée) et sa propre visibilité : « gm » tant qu'il est
// gardé, « group » donné à toute la table, « custom » donné à certains joueurs (le MJ choisit qui reçoit quel morceau).
// Le document suit ses morceaux (lisible par qui en tient au moins un).
// Énigme : data.riddle = { answers, salt, tries, solved } ; les empreintes des réponses (HMAC-SHA256 salé de la réponse
// normalisée) et le sel ne sortent JAMAIS du serveur, pour personne (sansSecret, appelé par la projection de toute
// entrée) ; seule la vérification du serveur (POST …/repondre) dit si une proposition est juste.

/** Natures d'un document en morceaux. */
export const KINDS = Object.freeze(['letter', 'map', 'riddle']);
/** Bornes. */
export const MORCEAUX_LIMITS = Object.freeze({ pieces: 12, answers: 6, answer: 200, body: 20000, tries: 5, window: 60_000 });
/** Clés de data.riddle tenues par le serveur (jamais écrites par une modification ordinaire de l'entrée). */
const RIDDLE_SERVER = ['answers', 'salt', 'tries', 'solved'];
/** Clés de data.riddle jamais transmises. */
const RIDDLE_SECRET = ['answers', 'salt'];

/**
 * Forme normalisée d'une réponse : minuscules, sans accents ni ponctuation, espaces resserrés, sans article de tête
 * (« le », « la », « les », « l' », « un », « une », « des », « the », « a », « an »).
 * @param {unknown} s
 */
export function normaliser(s) {
  let t = String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  t = t.replace(/[’'`]/g, "' ").replace(/[^\p{L}\p{N}']+/gu, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:(?:le|la|les|l'|un|une|des|the|a|an)\s+)+/, '');
  return t.replace(/'/g, '').replace(/\s+/g, ' ').trim().slice(0, MORCEAUX_LIMITS.answer);
}

/**
 * Découpe un texte en n morceaux de longueurs voisines, aux limites des mots (une lettre déchirée). Rien n'est perdu :
 * les morceaux recollés redonnent le texte (aux espaces de coupe près).
 * @param {string} texte @param {number} n
 * @returns {string[]}
 */
export function decouper(texte, n) {
  const t = String(texte || '').trim();
  const k = Math.max(1, Math.min(MORCEAUX_LIMITS.pieces, Math.trunc(Number(n) || 1)));
  if (!t) return Array.from({ length: k }, () => '');
  const mots = t.split(/(\s+)/); // mots et blancs alternés : on coupe sur un blanc
  const out = [];
  let cur = '';
  let reste = t.length;
  for (let i = 0; i < mots.length; i++) {
    const m = mots[i];
    const cible = reste / (k - out.length);
    if (/^\s+$/.test(m) && out.length < k - 1 && cur.length >= cible) {
      out.push(cur.trim()); reste -= cur.length + m.length; cur = '';
      continue;
    }
    cur += m;
  }
  out.push(cur.trim());
  while (out.length < k) out.push('');
  return out;
}

/** Grille d'une carte découpée en n morceaux : colonnes × lignes (2 → 2×1, 4 → 2×2, 6 → 3×2, 9 → 3×3…). */
export function grille(n) {
  const k = Math.max(1, Math.min(MORCEAUX_LIMITS.pieces, Math.trunc(Number(n) || 1)));
  let best = { cols: k, rows: 1 };
  for (let rows = 1; rows <= k; rows++) {
    const cols = Math.ceil(k / rows);
    if (cols < rows) break;
    if (cols * rows >= k && cols - rows < best.cols - best.rows) best = { cols, rows };
  }
  return best;
}

/** data telle qu'elle sort du serveur : sans empreintes ni sel d'énigme (pour tout lecteur, MJ compris). */
export function sansSecret(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !data.riddle || typeof data.riddle !== 'object') return data;
  const riddle = { ...data.riddle };
  for (const k of RIDDLE_SECRET) delete riddle[k];
  riddle.answered = Array.isArray(data.riddle.answers) && data.riddle.answers.length > 0;
  return { ...data, riddle };
}

/**
 * Écriture ordinaire de la data d'un document (PATCH d'une entrée) : l'énigme (réponses, sel, essais, résolue), le
 * nombre de morceaux et la place d'un morceau restent ceux du serveur (une copie client, qui ne les a pas, ne les efface
 * ni ne les invente).
 * @param {any} before data enregistrée (null à la création) @param {any} after data envoyée
 */
export function garderSecret(before, after) {
  if (!after || typeof after !== 'object' || Array.isArray(after)) return after;
  const out = { ...after };
  const b = before && typeof before === 'object' ? before : {};
  if (b.riddle && typeof b.riddle === 'object') {
    const r = out.riddle && typeof out.riddle === 'object' ? { ...out.riddle } : {};
    for (const k of RIDDLE_SERVER) { if (b.riddle[k] === undefined) delete r[k]; else r[k] = b.riddle[k]; }
    delete r.answered;
    out.riddle = r;
  } else if (out.riddle !== undefined) delete out.riddle;
  for (const k of ['pieces', 'piece']) { if (b[k] === undefined) delete out[k]; else out[k] = b[k]; }
  return out;
}
