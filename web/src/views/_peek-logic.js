/* Info-bulles de règles : logique pure (sans DOM), testée par test/web/infobulles.test.js et test/web/apercus.test.js.
   - Un « [[Nom]] » qui ne mène à aucune fiche de la campagne devient un lien vers la règle du même nom (version de
     règles de la campagne et contenu maison), écrite en anglais ou en français, sans tenir compte des majuscules, des
     accents ni de la ponctuation. « [[srd:genre:id|libellé]] » désigne une règle précise.
   - Un nom porté par plusieurs genres suit l'ordre PRIORITY (états, sorts, monstres, objets…) ; le contenu maison passe
     avant la version de règles, et un genre « contenu maison seulement » n'est pas cherché dans la version de règles,
     ni (pour un joueur) une fiche masquée par le MJ (settings.hiddenRefs).
   - Aperçus partout (3.x) : un écran peut chercher un nom dans certains genres seulement (objet du sac : objet magique
     ou équipement ; attaque : équipement ; état : état), refByNames(map, [nom anglais, nom affiché], genres).
   - Aperçu : extrait court du texte (Markdown retiré), caractéristiques et étiquettes selon le genre, effets d'un état ;
     carte « locale » (objet personnalisé, trait d'espèce) fournie par l'écran, nettoyée par localCard(). */

export const PRIORITY = ['etat', 'sort', 'monstre', 'objet', 'equipement', 'action', 'glossaire', 'regle', 'don', 'espece', 'historique', 'classe', 'sousclasse', 'maitrise', 'propriete', 'poison', 'outil', 'aptitude'];
export const KINDS = new Set(PRIORITY);
export const EXCERPT = 280;
const MIN_KEY = 3;
const rank = (k) => { const i = PRIORITY.indexOf(k); return i < 0 ? PRIORITY.length : i; };

/** Clé de comparaison d'un nom : minuscules, sans accents, ponctuation et apostrophes réduites à des espaces. */
export const nameKey = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

/** Ligne d'index (tableau [genre, id, en, fr, sous-titre, alias] de srd-index.json ou objet { kind, id, en, fr }) → objet. */
const rowOf = (r) => (Array.isArray(r) ? { kind: r[0], id: r[1], en: r[2], fr: r[3] || '', ...(r[5] ? { alias: r[5] } : {}) } : r);
/**
 * Noms d'une ligne : anglais, français, chaque variante française « A / B », et (4.0) l'ancien nom français d'avant le SRD
 * français officiel : un « [[Ancien nom]] » déjà écrit dans le wiki mène toujours à sa fiche.
 */
const namesOf = (r) => [r.en, r.n, ...String(r.fr || '').split(/\s+\/\s+/), ...String(r.alias || '').split(/\s+\/\s+/)].filter(Boolean);

const memo = new WeakMap();
const NONE = Object.freeze([]);
/**
 * Table nom → candidats [{ kind, id, hb }] pour la version de règles (rows) et le contenu maison (hb), du meilleur au
 * moins bon (contenu maison d'abord, puis ordre PRIORITY). Mémorisée par tableau de lignes : à appeler à chaque rendu
 * sans coût.
 */
export function nameMap(rows, hb = NONE, only = NONE, hidden = null) {
  const list = Array.isArray(rows) ? rows : NONE;
  const hbList = Array.isArray(hb) && hb.length ? hb : NONE;
  const onlyKey = (Array.isArray(only) ? only : []).join(',');
  // fiches masquées par le MJ (Map genre → Set(ids), joueurs seulement) : un « [[Nom]] » n'y mène pas
  const hid = hidden?.size ? hidden : null;
  const m = memo.get(list);
  if (m && m.hb === hbList && m.only === onlyKey && m.hid === hid) return m.map;
  const skip = new Set(onlyKey ? onlyKey.split(',') : []);
  const map = new Map();
  const add = (name, r, isHb) => {
    const k = nameKey(name);
    if (k.length < MIN_KEY || !KINDS.has(r.kind) || !r.id) return;
    const cur = map.get(k) || [];
    if (cur.some((c) => c.kind === r.kind && c.id === String(r.id))) return;
    cur.push({ kind: r.kind, id: String(r.id), hb: isHb });
    map.set(k, cur);
  };
  for (const raw of hbList) { const r = rowOf(raw); for (const n of namesOf(r)) add(n, r, true); }
  for (const raw of list) { const r = rowOf(raw); if (skip.has(r.kind) || hid?.get(r.kind)?.has(String(r.id))) continue; for (const n of namesOf(r)) add(n, r, false); }
  for (const cands of map.values()) cands.sort((a, b) => (b.hb - a.hb) || (rank(a.kind) - rank(b.kind)));
  memo.set(list, { hb: hbList, only: onlyKey, hid, map });
  return map;
}

/**
 * Règle désignée par un libellé « [[Nom]] », ou null. kinds : genres admis, dans l'ordre de préférence de l'écran
 * (objet du sac : objet magique puis équipement, ou l'inverse) ; le contenu maison passe toujours d'abord.
 */
export function resolveName(map, label, kinds = null) {
  if (!map) return null;
  const k = nameKey(label);
  if (k.length < MIN_KEY) return null;
  const cands = map.get(k);
  if (!cands) return null;
  if (!kinds) return cands[0];
  for (const hb of [true, false]) for (const kind of kinds) { const c = cands.find((x) => x.hb === hb && x.kind === kind); if (c) return c; }
  return null;
}
/**
 * Première règle trouvée pour une liste de noms (nom anglais d'abord, puis nom affiché), dans les genres admis. Un nom
 * bilingue « Bless (Bénédiction) » est aussi cherché en ses deux parties.
 */
export function refByNames(map, names, kinds = null) {
  const all = [];
  for (const n of Array.isArray(names) ? names : [names]) {
    const s = String(n ?? '').trim();
    if (!s) continue;
    all.push(s);
    const m = /^(.+?)\s*\(([^()]+)\)$/.exec(s);
    if (m) all.push(m[1], m[2]);
  }
  for (const n of all) {
    const r = resolveName(map, n, kinds);
    if (r) return r;
  }
  return null;
}
/** Nom d'objet du sac débarrassé de ses ajouts (« Dague (2) », « Corde, 50 pieds » gardé tel quel) : pour la recherche. */
export const bareName = (s) => String(s ?? '').replace(/\s*\((?:x?\d+|×\d+)\)\s*$/i, '').trim();

/** « srd:sort:fireball » → { kind, id } (genre connu, identifiant sûr), sinon null. */
export function parseTag(s) {
  const m = /^srd:([a-z]{2,20}):([A-Za-z0-9_.-]{1,80})$/.exec(String(s || '').trim());
  return m && KINDS.has(m[1]) ? { kind: m[1], id: m[2] } : null;
}
/** Attribut data-srd « genre:id » → { kind, id }, sinon null. */
export function parseRef(s) {
  const m = /^([a-z]{2,20}):([A-Za-z0-9_.-]{1,80})$/.exec(String(s || '').trim());
  return m && KINDS.has(m[1]) ? { kind: m[1], id: m[2] } : null;
}

/** Texte brut d'un Markdown du SRD ou du contenu maison (liens, gras, titres, puces retirés). */
export function plain(text) {
  return String(text || '')
    .replace(/\[\[entry:[^|\]]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[srd:[^|\]]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]|]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|[\s(])[_*]([^_*\n]+)[_*](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/[ \t]+/g, ' ');
}

/**
 * Extrait d'aperçu : premiers paragraphes jusqu'à max caractères, coupé à un mot. Une première ligne courte sans
 * ponctuation (catégorie d'objet : « Ring », « Wondrous Item ») est sautée ; l'extrait s'arrête avant une liste ou un
 * tableau. « … » marque un texte coupé.
 */
export function excerpt(text, max = EXCERPT) {
  const paras = [];
  let more = false;
  for (const raw of String(text || '').split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^([-*•]|\d+[.)])\s+/.test(line) || line.includes('|')) { if (paras.length) { more = true; break; } continue; }
    const p = plain(line).trim();
    if (p) paras.push(p);
  }
  if (paras.length > 1 && paras[0].length < 60 && !/[.!?:;]$/.test(paras[0])) paras.shift();
  let out = '';
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    const next = out ? `${out} ${p}` : p;
    if (next.length > max) {
      if (out) return `${out} …`;
      const cut = p.slice(0, max);
      const sp = cut.lastIndexOf(' ');
      return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, '')}…`;
    }
    out = next;
  }
  return more && out ? `${out} …` : out;
}

const yes = (v) => v === true || v === 'True' || v === 'true' || v === 1;
const list = (v) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v ?? ''));
/**
 * Caractéristiques montrées dans l'aperçu : [[clé, valeur]] (clé = libellé à traduire par la vue ; valeur telle que
 * dans les données, en anglais pour la version de règles). Monstre : seulement si ses statistiques sont visibles.
 */
export function factsOf(kind, x, { stats = true } = {}) {
  const it = x || {};
  const out = [];
  const push = (k, v) => { if (v !== '' && v != null && v !== false) out.push([k, String(v)]); };
  if (kind === 'sort') {
    push('time', it.ct); push('range', it.rng); push('components', it.cmp); push('duration', it.dur);
  } else if (kind === 'monstre' && stats) {
    push('ac', it.ac); push('hp', it.hp); push('speed', it.spd);
  } else if (kind === 'objet') {
    push('type', it.cat ? list(it.cat) : ''); push('rarity', it.rar);
  } else if (kind === 'equipement') {
    push('type', Array.isArray(it.cat) ? it.cat[0] : it.cat);
    push('damage', it.dmg); push('properties', list(it.pr)); push('mastery', it.ma);
    push('armor', it.ca); push('strength', it.str); push('stealth', it.stealth);
    push('weight', it.w != null && it.w !== '' && Number(it.w) > 0 ? Number(it.w) : '');
    push('cost', it.q != null && it.q !== '' ? `${it.q} ${it.u || ''}`.trim() : '');
  } else if (kind === 'don') {
    push('prereq', it.prereq);
  }
  return out;
}
/** Étiquettes d'un aperçu : concentration et rituel (sort), harmonisation (objet magique). */
export function tagsOf(kind, x) {
  const it = x || {};
  const out = [];
  if (kind === 'sort') { if (yes(it.conc)) out.push('conc'); if (yes(it.rit)) out.push('ritual'); }
  if (kind === 'objet' && (yes(it.att) || (typeof it.att === 'string' && it.att.trim() && !/^false$/i.test(it.att)))) out.push('attune');
  return out;
}

/**
 * Effets d'un état (« **Titre.** texte » ou puces « * texte ») : [{ t, d }] dans l'ordre, chaque texte coupé à each
 * caractères, max effets au plus ; la phrase d'introduction et les tableaux sont laissés à la fiche complète.
 */
export function effectsOf(text, { max = 6, each = 190 } = {}) {
  const out = [];
  const cut = (p) => {
    if (p.length <= each) return p;
    const c = p.slice(0, each);
    const sp = c.lastIndexOf(' ');
    return `${(sp > each * 0.6 ? c.slice(0, sp) : c).replace(/[\s,;:.]+$/, '')}…`;
  };
  for (const raw of String(text || '').split(/\n+/)) {
    const line = raw.trim();
    if (!line || /^\||\|$/.test(line)) continue; // ligne de tableau
    const m = /^\*\*([^*]{1,60}?)\.?\*\*\s*(.*)$/.exec(line);
    const b = /^([-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (m) out.push({ t: plain(m[1]).trim(), d: cut(plain(m[2]).trim()) });
    else if (b) out.push({ t: '', d: cut(plain(b[2]).trim()) });
    if (out.length >= max) break;
  }
  return out.filter((e) => e.t || e.d);
}

/** Identifiant d'un état du moteur (« prone », « exhaustion ») → nom anglais de la fiche à chercher. */
export const conditionName = (id, list = []) => {
  const s = String(id?.id || id || '').trim().toLowerCase();
  if (!s) return '';
  const c = list.find((y) => y.id === s || String(y.en).toLowerCase() === s || String(y.fr).toLowerCase() === s);
  return c ? c.en : s === 'exhaustion' || s === 'épuisement' ? 'Exhaustion' : String(id?.id || id);
};

const LOCAL_MAX = { kind: 60, name: 120, text: 600, fact: 80, facts: 10, tags: 6 };
const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/**
 * Carte « locale » (sans fiche de règles : objet personnalisé, trait d'espèce) : { kind, name, facts: [[libellé,
 * valeur]], tags: [libellé], text, textEn? (texte du SRD, en anglais), ref?: 'genre:id' }, textes déjà traduits par l'écran. Nettoyée (types, longueurs) ;
 * null si elle n'a pas de nom. Le texte est un extrait (Markdown retiré).
 */
export function localCard(o) {
  if (!o || typeof o !== 'object') return null;
  const name = str(o.name, LOCAL_MAX.name);
  if (!name) return null;
  const facts = (Array.isArray(o.facts) ? o.facts : []).filter((f) => Array.isArray(f) && str(f[0], 40) && str(f[1], LOCAL_MAX.fact))
    .slice(0, LOCAL_MAX.facts).map((f) => [str(f[0], 40), str(f[1], LOCAL_MAX.fact)]);
  const tags = (Array.isArray(o.tags) ? o.tags : []).map((x) => str(x, 40)).filter(Boolean).slice(0, LOCAL_MAX.tags);
  const out = { kind: str(o.kind, LOCAL_MAX.kind), name, facts, tags, text: excerpt(String(o.text || ''), LOCAL_MAX.text > EXCERPT ? EXCERPT : LOCAL_MAX.text) };
  if (o.textEn && out.text) out.textEn = true;
  const ref = o.ref ? parseRef(o.ref) : null;
  if (ref) out.ref = `${ref.kind}:${ref.id}`;
  return out;
}
