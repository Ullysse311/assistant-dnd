// Recherche plein texte (3.1, lot 6, BK7 et UX11) : logique pure partagée par le serveur (services/search.js) et le
// client (surlignage, recherche instantanée). Ni DOM ni Node.
//   - plier(s) : forme de comparaison (minuscules, sans accents, ligatures dépliées : « Cœur » → « coeur ») ;
//   - motsDe(q) : mots cherchés, pliés ;
//   - distance(a, b, max) : distance d'édition (insertion, effacement, remplacement, deux lettres échangées) bornée ;
//   - tolerance(mot) : nombre de fautes admises selon la longueur ;
//   - proches(mot, vocabulaire, o) : termes de l'index assez proches d'un mot (fautes de frappe), les meilleurs d'abord ;
//   - requeteFts(mots, o) : requête FTS5 (préfixes, variantes) ;
//   - passages(texte, termes) : passages d'un texte qui correspondent (positions dans le texte d'origine) ;
//   - extrait(texte, termes, o) : extrait autour des correspondances, avec ses passages à surligner.

/** Forme de comparaison : minuscules, sans diacritiques, ligatures dépliées, apostrophes typographiques unifiées. */
export function plier(s) {
  return String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '')
    .replace(/[œŒ]/g, (c) => (c === 'œ' ? 'oe' : 'OE')).replace(/[æÆ]/g, (c) => (c === 'æ' ? 'ae' : 'AE')).replace(/ß/g, 'ss')
    .toLowerCase();
}

const MOT_RE = /[\p{L}\p{N}]+/gu;
/** Mots d'une saisie, pliés, sans doublon, au plus `max`. @param {string} q */
export function motsDe(q, max = 8) {
  const out = [];
  for (const m of plier(q).matchAll(MOT_RE)) { if (!out.includes(m[0])) out.push(m[0]); if (out.length >= max) break; }
  return out;
}

/** Fautes admises pour un mot : aucune sous 4 lettres, une jusqu'à 7, deux au-delà. @param {string} mot */
export const tolerance = (mot) => (mot.length < 4 ? 0 : mot.length < 8 ? 1 : 2);

/**
 * Distance d'édition (Damerau-Levenshtein restreinte) entre a et b, ou max + 1 dès qu'elle dépasse `max`.
 * @param {string} a @param {string} b @param {number} [max]
 */
export function distance(a, b, max = 2) {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = new Array(lb + 1).fill(0);
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  let cur = new Array(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let best = cur[0];
    for (let j = 1; j <= lb; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[lb] > max ? max + 1 : prev[lb];
}

/**
 * Termes du vocabulaire proches de `mot` (fautes de frappe), les plus proches puis les plus fréquents d'abord.
 * `prefixe` : le mot est peut-être en cours de frappe, le terme peut le prolonger (« dragn » → « dragonnier »).
 * Le mot lui-même et ses prolongements exacts n'y sont pas (la requête les trouve déjà).
 * @param {string} mot mot plié
 * @param {{ term: string, doc: number }[]} vocab termes de l'index (déjà pliés : tokenizer et ligatures dépliées à l'écriture)
 * @param {{ prefixe?: boolean, max?: number }} [o]
 * @returns {string[]}
 */
export function proches(mot, vocab, { prefixe = false, max = 6 } = {}) {
  const k = tolerance(mot);
  if (!k) return [];
  const out = [];
  for (const v of vocab) {
    const t = v.term;
    if (t === mot || t.startsWith(mot)) continue;
    let score = Math.abs(t.length - mot.length) <= k ? distance(mot, t, k) : k + 1;
    if (score > k && prefixe && t.length > mot.length) {
      // début du terme (en cours de frappe) : même longueur, une de plus ou une de moins ; un peu moins bon qu'un mot entier
      for (const n of [mot.length, mot.length + 1, mot.length - 1]) {
        if (n < 3 || n > t.length) continue;
        const dd = distance(mot, t.slice(0, n), k);
        if (dd <= k && dd + 0.5 < score) score = dd + 0.5;
      }
    }
    if (score <= k + 0.5) out.push({ term: v.term, d: score, doc: v.doc || 0 });
  }
  out.sort((a, b) => a.d - b.d || b.doc - a.doc || (a.term < b.term ? -1 : 1));
  return [...new Set(out.map((x) => x.term))].slice(0, max);
}

/** Mots vides (pliés) ignorés quand on cherche « l'un des mots » d'une question en langage courant. */
export const MOTS_VIDES = new Set(['les', 'des', 'une', 'est', 'que', 'qui', 'quoi', 'dans', 'pour', 'avec', 'sur', 'par', 'pas',
  'plus', 'nous', 'vous', 'ils', 'elle', 'elles', 'son', 'ses', 'leur', 'aux', 'the', 'and', 'what', 'who', 'where', 'when',
  'how', 'with', 'from', 'this', 'that', 'comment', 'quel', 'quelle', 'quels', 'quelles', 'avait', 'ont', 'ete', 'notre']);

/** Mots d'un texte, pliés (même découpe que l'index : lettres et chiffres). @param {string} texte */
export function jetons(texte) {
  const out = new Set();
  for (const m of String(texte ?? '').matchAll(MOT_RE)) out.add(plier(m[0]));
  return out;
}

/**
 * Le texte visible correspond-il à la recherche ? Chaque mot (`tous`) ou l'un d'eux doit commencer un mot du texte, ou
 * être l'une de ses variantes (fautes). Le serveur vérifie ainsi chaque résultat sur ce que le lecteur voit vraiment
 * (projection), pas sur l'index.
 * @param {Iterable<string>} textes @param {string[]} mots @param {Map<string, string[]>} [variantes] @param {boolean} [tous]
 */
export function correspond(textes, mots, variantes = new Map(), tous = true) {
  if (!mots.length) return false;
  const toks = new Set();
  for (const t of textes) for (const j of jetons(t)) toks.add(j);
  const ok = (w) => {
    const alt = variantes.get(w) || [];
    for (const t of toks) if (t.startsWith(w) || alt.includes(t)) return true;
    return false;
  };
  return tous ? mots.every(ok) : mots.some(ok);
}

/** Échappe un terme pour une requête FTS5 (entre guillemets). */
const guillemets = (t) => `"${String(t).replace(/"/g, '""')}"`;

/**
 * Requête FTS5 : chaque mot cherché comme début de terme (« drag* »), ou l'une de ses variantes ; tous les mots
 * (`tous`), ou l'un d'eux. `colonnes` : restreint aux colonnes données (« title »).
 * @param {string[]} mots mots pliés
 * @param {{ variantes?: Map<string, string[]>|Record<string, string[]>, tous?: boolean, colonnes?: string[] }} [o]
 */
export function requeteFts(mots, { variantes, tous = true, colonnes } = {}) {
  if (!mots.length) return '""';
  const vars = variantes instanceof Map ? variantes : new Map(Object.entries(variantes || {}));
  const parts = mots.map((m) => {
    const alt = [`${guillemets(m)}*`, ...(vars.get(m) || []).map(guillemets)];
    return alt.length > 1 ? `(${alt.join(' OR ')})` : alt[0];
  });
  const q = parts.join(tous ? ' AND ' : ' OR ');
  return colonnes?.length ? `{${colonnes.join(' ')}} : (${q})` : q;
}

/**
 * Termes à surligner : { prefixes, exacts } (pliés). Un mot du texte correspond s'il commence par un préfixe ou s'il
 * est l'un des termes exacts (variantes trouvées pour les fautes).
 * @param {string[]} mots @param {Iterable<string>} [variantes]
 */
export function termesDe(mots, variantes = []) {
  return { prefixes: [...mots], exacts: [...new Set([...variantes].map(plier))] };
}

/**
 * Passages de `texte` qui correspondent aux termes : [[début, fin], …] (positions dans le texte d'origine, UTF-16).
 * @param {string} texte @param {{ prefixes: string[], exacts: string[] }} termes @param {number} [max]
 */
export function passages(texte, termes, max = 50) {
  const out = [];
  const s = String(texte ?? '');
  const exacts = new Set(termes.exacts || []);
  for (const m of s.matchAll(MOT_RE)) {
    const p = plier(m[0]);
    if (exacts.has(p) || (termes.prefixes || []).some((x) => x && p.startsWith(x))) {
      out.push([/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length]);
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Texte lisible d'un Markdown pour un extrait (liens [[entry:ID|Nom]] → Nom, marques retirées), sur une ligne. */
export function texteSimple(md) {
  return String(md ?? '')
    .replace(/\[\[entry:[A-Za-z0-9]{12}\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[entry:[A-Za-z0-9]{12}\]\]/g, '…')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '').replace(/^>\s?/gm, '').replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ').trim();
}

/**
 * Extrait de `texte` (déjà simplifié) autour du meilleur groupe de correspondances : { texte, hl: [[début, fin]…] }
 * (positions dans l'extrait), « … » aux coupures. Sans correspondance : le début du texte.
 * @param {string} texte @param {{ prefixes: string[], exacts: string[] }} termes @param {{ taille?: number }} [o]
 */
export function extrait(texte, termes, { taille = 180 } = {}) {
  const s = String(texte ?? '');
  const hits = passages(s, termes, 200);
  if (s.length <= taille) return { texte: s, hl: hits };
  let debut = 0;
  if (hits.length) {
    // fenêtre qui contient le plus de correspondances (à égalité, la première)
    let best = -1;
    for (let i = 0; i < hits.length; i++) {
      let n = 0;
      for (let j = i; j < hits.length && hits[j][1] - hits[i][0] <= taille - 20; j++) n++;
      if (n > best) { best = n; debut = Math.max(0, hits[i][0] - 40); }
    }
    // pas au milieu d'un mot
    while (debut > 0 && /[\p{L}\p{N}]/u.test(s[debut - 1]) && hits[0][0] - debut < 60) debut--;
  }
  let fin = Math.min(s.length, debut + taille);
  while (fin < s.length && fin - debut < taille + 20 && /[\p{L}\p{N}]/u.test(s[fin])) fin++;
  const avant = debut > 0 ? '… ' : '';
  const apres = fin < s.length ? ' …' : '';
  const d = avant.length - debut;
  const hl = hits.filter(([a, b]) => a >= debut && b <= fin).map(([a, b]) => /** @type {[number, number]} */ ([a + d, b + d]));
  return { texte: avant + s.slice(debut, fin) + apres, hl };
}
