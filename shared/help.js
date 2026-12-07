/* Aide intégrée : logique pure (sans DOM ni Node), partagée par le serveur et le client.
   - Les guides de docs/*.md restent la source unique : le serveur les lit tels quels, parseGuide() les découpe en
     sections (titres ## et ###), le client affiche sommaire, sections et résultats de recherche.
   - Une section peut porter des clés stables, écrites dans le guide par un commentaire invisible sur GitHub :
     « <!-- aide: fiche sac --> » juste sous son titre. Ces clés sont les mêmes en français et en anglais (testé) :
     elles servent aux liens profonds qui marchent dans les deux langues, à l'aide contextuelle de chaque écran
     (clé = identifiant de la vue, ou « settings/<section> ») et aux boutons « Ouvrir l'écran ».
   - Qui lit quoi : guide du joueur et connecteur pour tous, guide du MJ pour un MJ (d'au moins une campagne) ou un
     administrateur, guide de déploiement pour un administrateur seulement (canReadGuide, appliqué par le serveur).
   - Nouveautés : la section du journal des versions (CHANGELOG.md, CHANGELOG.en.md) de la version en service ;
     journal complet (2.10) : toutes les versions, par pages, filtrées selon les rôles du compte, avec recherche.
   - Premiers pas : firstSteps(rôle, faits) ; les faits sont comptés par le serveur (services/help.js). */

export const GUIDES = [
  { id: 'joueur', audience: 'all', files: { fr: 'GUIDE_JOUEUR.md', en: 'PLAYER_GUIDE.en.md' } },
  { id: 'mj', audience: 'gm', files: { fr: 'GUIDE_MJ.md', en: 'GM_GUIDE.en.md' } },
  { id: 'connecteur', audience: 'all', files: { fr: 'CONNECTEUR_CLAUDE.md', en: 'CONNECTOR_CLAUDE.en.md' } },
  { id: 'deploiement', audience: 'admin', files: { fr: 'GUIDE_DEPLOIEMENT.md', en: 'DEPLOYMENT_GUIDE.en.md' } },
];
export const GUIDE_IDS = GUIDES.map((g) => g.id);
export const CHANGELOG_FILES = { fr: 'CHANGELOG.md', en: 'CHANGELOG.en.md' };
/** Page des nouveautés dans le centre d'aide (#/c/<cid>/aide/nouveautes). */
export const NEWS_ID = 'nouveautes';
export const guideById = (id) => GUIDES.find((g) => g.id === id) || null;

/** Le compte peut-il lire ce guide ? who : { isAdmin, isGm } (isGm : MJ d'au moins une campagne). */
export function canReadGuide(id, who = {}) {
  const g = guideById(id);
  if (!g) return false;
  if (g.audience === 'admin') return !!who.isAdmin;
  if (g.audience === 'gm') return !!(who.isAdmin || who.isGm);
  return true;
}
/** Guides lisibles par ce compte, dans l'ordre. */
export const guidesFor = (who) => GUIDES.filter((g) => canReadGuide(g.id, who)).map((g) => g.id);
/** Ordre de préférence des guides selon le rôle dans la campagne affichée (le MJ cherche d'abord dans son guide). */
export function orderGuides(ids, role) {
  const pref = role === 'gm' ? ['mj', 'joueur', 'connecteur', 'deploiement'] : ['joueur', 'connecteur', 'mj', 'deploiement'];
  return [...ids].sort((a, b) => (pref.indexOf(a) + 1 || 99) - (pref.indexOf(b) + 1 || 99));
}

// ------------------------------------------------------------ texte
const MARKS = /[̀-ͯ]/g;
/**
 * Texte « plié » pour comparer : minuscules, sans accents, apostrophe droite. Garde la longueur (un caractère pour un
 * caractère) : une position trouvée dans le texte plié vaut dans le texte d'origine (extraits surlignés).
 */
export function fold(s) {
  const str = String(s ?? '');
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c < '\u0080') { out += c.toLowerCase(); continue; }
    if (c === '’' || c === '‘' || c === 'ʼ') { out += "'"; continue; }
    const f = c.normalize('NFD').replace(MARKS, '').toLowerCase();
    const low = c.toLowerCase();
    out += f.length === 1 ? f : low.length === 1 ? low : c;
  }
  return out;
}
/** Titre ou ligne sans marques Markdown (gras, italique, code, liens, commentaires). */
export function stripMd(s) {
  return String(s ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}
/** Identifiant d'ancre d'un titre : « 10. Mises à jour » → « 10-mises-a-jour ». */
export function slug(s) {
  return fold(stripMd(s)).replace(/['"]/g, '').replace(/[^a-z0-9œæ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'section';
}
/** Texte brut d'une section (recherche) : marques, tableaux, blocs de code et listes réduits à leur texte. */
export function plainText(md) {
  return String(md ?? '').split('\n').map((l) => {
    const t = l.trim();
    if (/^(```|~~~)/.test(t) || /^\|[\s:|-]+\|$/.test(t) || /^(-{3,}|\*{3,})$/.test(t)) return '';
    return stripMd(t.replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '').replace(/^[-*+]\s+/, '').replace(/^\|(.*)\|$/, (m, c) => c.split('|').map((x) => x.trim()).join(' — ')));
  }).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

// ------------------------------------------------------------ guides
const KEY_RE = /^<!--\s*aide\s*:\s*([^>]*?)\s*-->$/i;
// renvoi vers l'autre langue en tête de guide (« > *English version: … » / « > *Version française : … ») : sans objet dans l'appli
const OTHER_LANG = /^>\s*\*?\s*(english version|version française)/i;

/**
 * Découpe un guide en sections. Renvoie { title, intro, sections: [{ id, title, level (2|3), parent, keys, md }] }.
 * Les titres dans les blocs de code (commentaires de commandes « # … ») ne comptent pas ; ### hors section ## est
 * gardé comme section de niveau 3 sans parent ; les identifiants en double reçoivent un suffixe (-2, -3…).
 */
export function parseGuide(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  const intro = [];
  const sections = [];
  const used = new Map();
  let cur = null;
  let parent = null;
  let inCode = false;
  const uniq = (id) => { const n = (used.get(id) || 0) + 1; used.set(id, n); return n === 1 ? id : `${id}-${n}`; };
  for (const raw of lines) {
    const l = raw.trim();
    if (/^(```|~~~)/.test(l)) { inCode = !inCode; (cur ? cur.lines : intro).push(raw); continue; }
    if (!inCode) {
      const h = /^(#{1,3})\s+(.+?)\s*#*$/.exec(l);
      if (h && h[1].length === 1 && !title && !cur) { title = stripMd(h[2]); continue; }
      if (h && h[1].length >= 2) {
        const level = h[1].length;
        cur = { id: uniq(slug(h[2])), title: stripMd(h[2]), level, parent: level === 3 && parent ? parent.id : null, keys: [], lines: [] };
        if (level === 2) parent = cur;
        sections.push(cur);
        continue;
      }
      const k = KEY_RE.exec(l);
      if (k) { if (cur) for (const key of k[1].split(/[\s,]+/).filter(Boolean)) if (!cur.keys.includes(key)) cur.keys.push(key); continue; }
      if (!cur && OTHER_LANG.test(l)) continue;
    }
    (cur ? cur.lines : intro).push(raw);
  }
  const trim = (arr) => arr.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
  return { title, intro: trim(intro), sections: sections.map(({ lines: ls, ...s }) => ({ ...s, md: trim(ls) })) };
}
/** Section d'un guide par clé stable (« fiche ») ou par identifiant (« la-fiche ») ; null sinon. */
export function findSection(guide, ref) {
  if (!guide || !ref) return null;
  const r = String(ref);
  return guide.sections.find((s) => s.keys.includes(r)) || guide.sections.find((s) => s.id === r) || null;
}
/**
 * Section d'aide d'un écran : clés essayées dans l'ordre (« settings/claude » puis « settings »), guides dans l'ordre
 * donné (orderGuides). Renvoie { guide, section } ou null.
 */
export function sectionForKeys(guides, keys) {
  for (const key of keys.filter(Boolean)) {
    for (const g of guides) {
      const s = g.sections.find((x) => x.keys.includes(key));
      if (s) return { guide: g, section: s };
    }
  }
  return null;
}
/** Clés d'aide d'une adresse : vue, et « vue/section » pour les réglages (#/c/<cid>/settings/claude). */
export function helpKeysOf(viewId, routeId) {
  if (!viewId) return [];
  return routeId && viewId === 'settings' ? [`settings/${routeId}`, 'settings'] : [viewId];
}

/** Fichier de docs/ → identifiant de guide (ou JOURNAL_ID pour le journal des versions, 2.10), null sinon. */
export function guideOfFile(file) {
  const f = String(file || '').replace(/^\.\//, '').replace(/^docs\//, '');
  if (Object.values(CHANGELOG_FILES).includes(f)) return JOURNAL_ID;
  return GUIDES.find((g) => Object.values(g.files).includes(f))?.id || null;
}
/**
 * Liens d'un guide vers un autre (« [guide du MJ](GUIDE_MJ.md) », « (GUIDE_DEPLOIEMENT.md#10-mises-à-jour) ») →
 * liens de l'appli : hrefFor(guide, section|null) rend une adresse « #/… », ou null (guide non lisible : texte seul).
 */
export function rewriteDocLinks(md, hrefFor) {
  return String(md ?? '').replace(/\[([^\]\n]+)\]\(((?:\.\/|docs\/)?[A-Za-z_.]+\.md)(?:#([^)\s]*))?\)/g, (m, label, file, anchor) => {
    const g = guideOfFile(file);
    if (!g) return label;
    let sec = null;
    if (anchor) { try { sec = slug(decodeURIComponent(anchor)); } catch (e) { sec = slug(anchor); } }
    const url = hrefFor(g, sec);
    return url ? `[${label}](${url})` : label;
  });
}

// ------------------------------------------------------------ recherche
const STOP = new Set(('le la les l un une des du de d et ou en au aux a à pour par sur dans avec comment quoi que qui quand je j mon ma mes ton ta tes '
  + 'son sa ses est faire fait the an of to in on for and or how do does can i my your what is with when where').split(' ').map(fold));
/** Mots d'une recherche (pliés, sans mots vides sauf s'il n'y a qu'eux), 8 au plus. */
export function tokens(q) {
  const all = [...new Set(fold(q).split(/[^a-z0-9œæ]+/).filter((t) => t.length >= 2 || /\d/.test(t)))];
  const kept = all.filter((t) => !STOP.has(t));
  return (kept.length ? kept : all).slice(0, 8);
}
const isWord = (c) => !!c && /[a-z0-9œæ]/.test(c);
/** Positions des occurrences de t en début de mot dans le texte plié (max au plus). */
function hitsOf(ft, t, max = 50) {
  const out = [];
  let i = ft.indexOf(t);
  while (i >= 0 && out.length < max) {
    if (!isWord(ft[i - 1])) out.push(i);
    i = ft.indexOf(t, i + 1);
  }
  return out;
}
/**
 * Extrait autour de la première occurrence : { text, hits: [[début, fin]] } (positions dans text, mots trouvés).
 * Le texte d'origine est gardé (accents) ; « … » marque une coupe.
 */
export function snippet(text, toks, size = 190) {
  const src = String(text ?? '');
  const ft = fold(src);
  let pos = -1;
  for (const t of toks) { const h = hitsOf(ft, t, 1)[0]; if (h !== undefined && (pos < 0 || h < pos)) pos = h; }
  let start = pos < 0 ? 0 : Math.max(0, pos - 60);
  if (start > 0) { const sp = src.indexOf(' ', start); start = sp >= 0 && sp < pos ? sp + 1 : start; }
  let end = Math.min(src.length, start + size);
  if (end < src.length) { const sp = src.lastIndexOf(' ', end); if (sp > start + 40) end = sp; }
  const pre = start > 0 ? '…' : '';
  const hits = [];
  for (const t of toks) for (const h of hitsOf(ft.slice(start, end), t)) hits.push([h + pre.length, h + pre.length + t.length]);
  hits.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const h of hits) { const last = merged.at(-1); if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else merged.push([...h]); }
  return { text: pre + src.slice(start, end) + (end < src.length ? '…' : ''), hits: merged };
}
// texte brut et texte plié de chaque section, calculés une fois (les sections viennent d'un index gardé en cache)
const textCache = new WeakMap();
const textOf = (s) => { if (!textCache.has(s)) { const text = plainText(s.md); textCache.set(s, { text, ftext: fold(text), ftitle: fold(s.title) }); } return textCache.get(s); };

/**
 * Recherche plein texte dans des guides déjà découpés ([{ id, title, sections }]) : tous les mots doivent se trouver
 * (titre ou texte d'une section, en début de mot, sans tenir compte des accents) ; à défaut, tous sauf un.
 * Le titre compte plus que le texte, l'expression entière plus que les mots ; prefer (identifiants de guides, du
 * plus utile au moins utile pour ce compte) donne un léger avantage aux premiers. Renvoie
 * [{ guide, guideTitle, section, title, level, score, snippet }], du plus pertinent au moins pertinent.
 */
export function searchHelp(guides, q, { limit = 20, prefer = [] } = {}) {
  const toks = tokens(q);
  if (!toks.length) return [];
  const phrase = fold(String(q || '').trim().replace(/\s+/g, ' '));
  const scored = [];
  for (const g of guides || []) {
    for (const s of g.sections || []) {
      const { text, ftext, ftitle } = textOf(s);
      const rank = prefer.indexOf(g.id);
      let score = rank === 0 ? 4 : rank === 1 ? 2 : 0;
      let found = 0;
      for (const t of toks) {
        const inTitle = hitsOf(ftitle, t, 3).length;
        const inText = hitsOf(ftext, t, 12).length;
        if (!inTitle && !inText) continue;
        found++;
        score += (inTitle ? 10 : 0) + Math.min(inText, 10) + (s.keys?.includes(t) ? 6 : 0);
      }
      if (!found) continue;
      if (phrase.length > 3 && toks.length > 1) { if (ftitle.includes(phrase)) score += 15; else if (ftext.includes(phrase)) score += 8; }
      scored.push({ guide: g.id, guideTitle: g.title, section: s.id, title: s.title, level: s.level, score, found, text });
    }
  }
  const need = scored.some((r) => r.found === toks.length) ? toks.length : Math.max(1, toks.length - 1);
  return scored.filter((r) => r.found >= need)
    .sort((a, b) => b.score - a.score || a.level - b.level)
    .slice(0, limit)
    .map(({ text, found, ...r }) => ({ ...r, snippet: snippet(text, toks) }));
}

// ------------------------------------------------------------ nouveautés (journal des versions)
/** Sections ## du journal : [{ version (ou null : « Prochaine version »), date, title, heading, md }]. */
export function parseChangelog(markdown) {
  const g = parseGuide(markdown);
  return g.sections.filter((s) => s.level === 2).map((s) => {
    const m = /^(\d+\.\d+\.\d+)\s*(?:\(([^)]*)\))?\s*(?:[—–-]\s*(.*))?$/.exec(s.title);
    // une section ## contient ses ### (pour les joueurs, pour le MJ…) : on les remet dans son texte
    const subs = g.sections.filter((x) => x.parent === s.id).map((x) => `### ${x.title}\n${x.md}`);
    return { version: m ? m[1] : null, date: m?.[2] || '', title: m ? (m[3] || '') : s.title, heading: s.title, md: [s.md, ...subs].filter(Boolean).join('\n\n') };
  });
}
/** Notes de la version en service (ou, à défaut, de la dernière version publiée). null si le journal est vide. */
export function releaseNotes(markdown, version) {
  const all = parseChangelog(markdown);
  const rel = all.find((r) => r.version && r.version === version) || all.find((r) => r.version) || null;
  return rel ? { ...rel, current: !!version && rel.version === version, highlights: highlights(rel.md) } : null;
}
/** Points forts d'une version : le début en gras de chaque puce (« **Version de règles par campagne** : … »). */
export function highlights(md, max = 8) {
  const out = [];
  for (const l of String(md ?? '').split('\n')) {
    // « En bref » puis « En détail » : les points forts sont ceux du résumé
    if (out.length && /^(?:\*\*)?(?:en détail|in detail)\b/i.test(l.trim())) break;
    // premier niveau seulement : une sous-puce (indentée) détaille un point, ce n'en est pas un nouveau
    const m = /^[-*]\s+\*\*([^*\n]{2,120}?)\*\*/.exec(l.trimEnd());
    const h = m && m[1].replace(/\s*[:.]$/, '');
    if (h && !/^(tests?|pour les développeurs|for developers)\b/i.test(h) && !out.includes(h)) out.push(h);
    if (out.length >= max) break;
  }
  return out;
}
/** Version a plus récente que b ? (« 2.10.0 » > « 2.9.1 »). */
export function newerVersion(a, b) {
  const pa = String(a || '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

// ------------------------------------------------------------ nouveautés par rôle (2.7)
/*
 * Ce qui change pour un rôle, d'après le journal des versions. Deux façons de marquer une puce :
 *  - une sous-section « ### Pour les joueurs » / « ### Pour le MJ » / « ### Pour l'administrateur »
 *    (« ### For players » / « ### For the GM » / « ### For the administrator ») : ses puces vont à ce rôle ;
 *  - une étiquette entre crochets juste après le titre en gras (ou après une courte parenthèse, « **Titre** (A6) [MJ] ») :
 *    « - **Mot de passe oublié** [joueurs, MJ] : … »
 *    (« [players, GM] », « [admin] », « [tous] » / « [all] ») ; un titre « **Pour l'administrateur** » vaut [admin].
 * Une puce sans marque est pour tout le monde (un journal sans aucune marque montre donc les mêmes points forts à
 * tous). Les autres sous-sections (« Pour Claude », « Sécurité »…) et « Pour les développeurs » ne sont pas reprises.
 */
export const NEWS_ROLES = ['player', 'gm', 'admin'];
/** @type {[RegExp, string][]} */
const ROLE_WORDS = [
  [/^(?:tous|tout le monde|toutes et tous|all|everyone|everybody)$/, '*'],
  [/^(?:joueurs?|joueuses?|players?)$/, 'player'],
  [/^(?:mjs?|gms?|meneurs?|maitres? du jeu|game masters?)$/, 'gm'],
  [/^(?:admins?|administrat(?:eur|rice)s?|administrators?)$/, 'admin'],
];
/** Rôle d'un mot (« MJ » → gm, « players » → player, « tous » → *), null s'il n'en désigne aucun. */
export function roleOfWord(w) {
  const f = fold(stripMd(w)).replace(/\s+/g, ' ').trim();
  for (const [re, r] of ROLE_WORDS) if (re.test(f)) return r;
  return null;
}
/** Rôles d'une liste « joueurs, MJ » ([] : tout le monde) ; null si un mot n'est pas un rôle (ce n'est pas une étiquette). */
export function rolesOfTag(tag) {
  const words = String(tag ?? '').split(/\s*(?:,|\/|&|\bet\b|\band\b|\+)\s*/i).filter(Boolean);
  if (!words.length) return null;
  const out = [];
  for (const w of words) {
    const r = roleOfWord(w);
    if (!r) return null;
    if (r === '*') return [];
    if (!out.includes(r)) out.push(r);
  }
  return out;
}
/** « Pour le MJ », « For the administrator » → ['gm'] / ['admin'] ; null pour toute autre phrase. */
function rolesOfFor(title) {
  const m = /^(?:pour|for)\s+(?:les\s+|le\s+|la\s+|l'|the\s+)?(.+?)(?:\s*\(.*\))?\s*$/.exec(fold(stripMd(title)).trim());
  if (!m) return null;
  const r = rolesOfTag(m[1]);
  return r && r.length ? r : null;
}
/**
 * Puces d'une version, avec leurs rôles : [{ text, roles }] (roles [] : tout le monde). Comme highlights() : premier
 * niveau seulement, titre en gras, le résumé (« En bref ») plutôt que le détail, sans « Tests » ni « Pour les
 * développeurs » ; dans une sous-section de rôle, toutes ses puces (le titre en gras, sinon le début du texte).
 */
export function roleItems(md, max = 24) {
  const out = [];
  let section = null; // null : corps de la version ; [] / ['gm']… : sous-section de rôle ; false : autre sous-section
  let detail = false;
  for (const raw of String(md ?? '').split('\n')) {
    const l = raw.trimEnd();
    const h = /^###\s+(.+)$/.exec(l);
    if (h) { section = rolesOfFor(h[1]) || false; continue; }
    if (section === null && /^(?:\*\*)?(?:en détail|in detail)\b/i.test(l.trim())) { detail = true; continue; }
    if (section === false || (section === null && detail)) continue;
    const b = /^[-*]\s+(.+)$/.exec(l);
    if (!b) continue;
    const m = /^\*\*([^*\n]{2,120}?)\*\*\s*(?:\([^)\n]{1,40}\)\s*)?(?:\[([^\]\n]{1,60})\])?/.exec(b[1]);
    let text; let roles = section || [];
    if (m) {
      text = m[1].replace(/\s*[:.]$/, '');
      const tag = m[2] != null ? rolesOfTag(m[2]) : null;
      const forRole = !tag && !section ? rolesOfFor(text) : null;
      if (tag) roles = tag;
      else if (forRole) { roles = forRole; text = tidy(cut(b[1].slice(m[0].length).replace(/^\s*[:.—–-]\s*/, ''))) || text; } // « **Pour l'administrateur** : … » : la suite dit quoi
    } else if (section) text = tidy(cut(b[1]));
    else continue;
    if (!text || /^(tests?|pour les développeurs|for developers)\b/i.test(text)) continue;
    if (out.some((x) => x.text === text)) continue;
    out.push({ text, roles });
    if (out.length >= max) break;
  }
  return out;
}
/** Début de phrase en capitale, sans point final (« la ligne du bilan. » → « La ligne du bilan »). */
const tidy = (s) => { const v = String(s || '').replace(/\s*[.;:]$/, ''); return v ? v[0].toLocaleUpperCase() + v.slice(1) : v; };
const cut = (md, n = 110) => { const p = stripMd(md).trim(); return p.length > n ? `${p.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : p; };
/** Rôles d'un compte pour les nouveautés : joueur s'il joue quelque part (ou ne mène rien), MJ s'il mène, administrateur. */
export function newsRolesOf({ isAdmin = false, isGm = false, isPlayer = false } = {}) {
  const r = [];
  if (isPlayer || !isGm) r.push('player');
  if (isGm) r.push('gm');
  if (isAdmin) r.push('admin');
  return r;
}
/**
 * Nouveautés pour ce compte depuis la dernière version vue : versions publiées v telles que since < v ≤ version (la
 * seule version en service si since est vide ou invalide ; 6 versions au plus), puces gardées pour ses rôles, rangées
 * par groupe : [{ role: 'all' | 'player' | 'gm' | 'admin', items: [texte] }] (8 puces au plus par groupe).
 * null si le journal n'a pas de section pour la version en service ou si rien n'est nouveau.
 * @param {any} markdown
 * @param {{ version?: string, since?: string|null, roles?: string[], max?: number }} [options]
 */
export function newsFor(markdown, { version, since = null, roles = ['player'], max = 8 } = {}) {
  const all = parseChangelog(markdown).filter((r) => r.version);
  const cur = all.find((r) => r.version === version);
  if (!cur) return null;
  const ok = /^\d+\.\d+\.\d+$/.test(String(since || '')) && newerVersion(version, since);
  if (since && /^\d+\.\d+\.\d+$/.test(String(since)) && !ok) return null; // déjà vue (ou plus récente)
  const versions = (ok ? all.filter((r) => newerVersion(r.version, since) && !newerVersion(r.version, version)) : [cur])
    .sort((a, b) => (newerVersion(a.version, b.version) ? -1 : 1)).slice(0, 6);
  const order = ['all', ...NEWS_ROLES];
  const groups = new Map(order.map((k) => [k, []]));
  for (const rel of versions) {
    for (const it of roleItems(rel.md)) {
      const g = !it.roles.length ? 'all' : NEWS_ROLES.find((r) => roles.includes(r) && it.roles.includes(r));
      if (!g) continue;
      const list = groups.get(g);
      if (list.length < max && !list.includes(it.text)) list.push(it.text);
    }
  }
  const out = order.map((role) => ({ role, items: groups.get(role) })).filter((g) => g.items.length);
  if (!out.length) return null;
  const [maj, min] = version.split('.');
  return { version, short: `${maj}.${min}`, since: ok ? since : null, versions: versions.map((r) => r.version), title: cur.title, groups: out };
}

// ------------------------------------------------------------ journal de toutes les versions (2.10)
/*
 * Aide → Journal des versions : toutes les versions du journal (CHANGELOG.md, CHANGELOG.en.md), de la plus récente à
 * la plus ancienne. Chaque version est découpée en :
 *  - brief : les points « En bref » ({ md, roles, kind }, la puce entière) ; une version sans « En bref » (journaux
 *    d'avant la 2.2.1) en tire un résumé : le titre en gras de chaque puce du corps et des sous-sections de rôle
 *    (« ### Pour le MJ »), { text, roles, kind }, la puce entière restant dans le détail ;
 *  - detail : « En détail », l'introduction (migration…) et les autres sous-sections, en groupes { head, blocks } ;
 *    un bloc est une puce (type 'li', sans son tiret, sous-puces gardées) ou un paragraphe (type 'p').
 * roles : comme newsFor (étiquette « [joueurs, MJ] », parenthèse qui ne nomme que des rôles « (administrateurs) »,
 * « Pour l'administrateur : … », sous-section de rôle ; [] : tout le monde). kind : 'dev' (« Pour les développeurs »),
 * 'tests' (« Tests », « Qualité : … tests », « Au total : … tests »), sinon null.
 */
/** Page du journal complet dans le centre d'aide (#/c/<cid>/aide/journal[/<version>]). */
export const JOURNAL_ID = 'journal';
export const JOURNAL_PAGE = 5;
export const JOURNAL_MAX = 20;
export const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(String(v ?? ''));
const BRIEF_RE = /^(?:\*\*)?(?:en bref|in short)\b[^\n]{0,12}$/i;
const DETAIL_RE = /^(?:\*\*)?(?:en détail|in detail)\b[^\n]{0,12}$/i;
const BOLD_RE = /^\*\*([^*\n]{2,120}?)\*\*\s*(?:\(([^)\n]{1,60})\)\s*)?(?:\[([^\]\n]{1,60})\])?/;
/** Nature d'une puce : 'dev', 'tests' ou null, d'après son début (titre en gras ou texte avant les deux-points). */
function kindOf(lead, text) {
  const l = String(lead || '').trim();
  if (/^(?:pour les d[ée]veloppeurs|for developers)\b/i.test(l)) return 'dev';
  if (/^tests?\b/i.test(l)) return 'tests';
  if (/^(?:qualit[ée]|quality|au total|in total|overall)(?![a-z])/i.test(l) && /\btests?\b/i.test(String(text || ''))) return 'tests';
  return null;
}
/** Retire jusqu'à deux espaces en tête des lignes de suite d'une puce (ses sous-puces redeviennent une liste). */
const dedent = (s) => s.split('\n').map((l, i) => (i ? l.replace(/^ {1,2}/, '') : l)).join('\n');
function makeBlock(type, raw, group) {
  const body = type === 'li' ? dedent(raw.replace(/^[-*+]\s+/, '')) : raw;
  const first = body.split('\n')[0];
  const m = BOLD_RE.exec(first);
  const lead = m ? m[1].replace(/\s*[:.]$/, '') : (/^([^:\n]{2,60}?)\s*:/.exec(stripMd(first))?.[1] ?? null);
  let roles = m?.[3] != null ? rolesOfTag(m[3]) : null;
  if (!roles && m?.[2] != null) { const r = rolesOfTag(m[2]); if (r && r.length) roles = r; }
  let forRole = false;
  if (!roles && lead && !group.roles) {
    const r = rolesOfFor(lead);
    if (r) { roles = r; forRole = true; } else if (m) { const w = rolesOfTag(lead); if (w && w.length) roles = w; } // « **MJ** : … »
  }
  const kind = group.kind || kindOf(lead, plainText(body));
  let text;
  if (m) text = forRole ? tidy(cut(first.slice(m[0].length).replace(/^\s*[:.—–-]\s*/, ''))) || lead : lead;
  else text = tidy(cut(first));
  return { type, md: body, text, roles: roles || group.roles || [], kind };
}
/** Titre de sous-section → { roles (sous-section de rôle) | null, kind }. */
const headMeta = (title) => {
  const t = stripMd(title);
  return { head: t, roles: rolesOfFor(t), kind: /^(?:pour les d[ée]veloppeurs|for developers)\b/i.test(t) ? 'dev' : /^(?:tests?|qualit[ée]|quality)(?![a-z])/i.test(t) ? 'tests' : null };
};

/** Découpe le texte d'une version (parseChangelog().md) en { brief, detail, derived } (voir plus haut). */
export function releaseParts(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const derived = !lines.some((l) => BRIEF_RE.test(l.trim()));
  const brief = [];
  const detail = [{ head: null, roles: null, kind: null, blocks: [] }];
  let zone = 'top'; // top (corps) | brief (« En bref ») | detail (« En détail ») | sub (sous-section ###)
  let group = detail[0];
  let buf = null; let gap = false; let inCode = false;
  const flush = () => {
    if (!buf) return;
    const { type, lines: ls } = buf; buf = null;
    const raw = ls.join('\n').replace(/\s+$/, '');
    if (!raw.trim()) return;
    const b = makeBlock(type, raw, group);
    if (zone === 'brief') {
      if (type === 'li') brief.push({ md: b.md, text: b.text, roles: b.roles, kind: b.kind });
      else detail[0].blocks.push(b); // un paragraphe entre « En bref » et « En détail » rejoint l'introduction
      return;
    }
    group.blocks.push(b);
    if (derived && type === 'li' && (zone === 'top' || (zone === 'sub' && group.roles))) brief.push({ text: b.text, roles: b.roles, kind: b.kind });
  };
  for (const raw of lines) {
    const l = raw.trim();
    if (/^(```|~~~)/.test(l)) { inCode = !inCode; if (!buf) buf = { type: 'p', lines: [] }; buf.lines.push(raw); gap = false; continue; }
    if (inCode) { buf.lines.push(raw); continue; }
    if (!l) { if (buf) gap = true; continue; }
    const h = /^###\s+(.+?)\s*#*$/.exec(l);
    if (h) { flush(); group = { ...headMeta(h[1]), blocks: [] }; detail.push(group); zone = 'sub'; gap = false; continue; }
    if (BRIEF_RE.test(l)) { flush(); zone = 'brief'; gap = false; continue; }
    if (DETAIL_RE.test(l)) {
      flush(); zone = 'detail'; gap = false;
      if (detail.at(-1).head !== null) { group = { head: null, roles: null, kind: null, blocks: [] }; detail.push(group); } else group = detail.at(-1);
      continue;
    }
    const bullet = /^[-*+]\s+/.test(raw);
    const indented = /^\s+\S/.test(raw);
    if (bullet) { flush(); buf = { type: 'li', lines: [raw] }; gap = false; continue; }
    if (buf && (indented || (!gap && buf.type === 'li') || (!gap && buf.type === 'p'))) { if (gap) buf.lines.push(''); buf.lines.push(raw); gap = false; continue; }
    flush(); buf = { type: 'p', lines: [raw] }; gap = false;
  }
  flush();
  return { brief, detail: detail.filter((g) => g.blocks.length).map(({ head, blocks }) => ({ head, blocks })), derived };
}
const byVersionDesc = (a, b) => (newerVersion(a.version, b.version) ? -1 : newerVersion(b.version, a.version) ? 1 : 0);
/** Versions numérotées d'un journal, de la plus récente à la plus ancienne (« Prochaine version » exclue, doublons ignorés). */
export function changelogVersions(markdown) {
  const seen = new Set();
  return parseChangelog(markdown).filter((r) => r.version && !seen.has(r.version) && seen.add(r.version))
    .map((r) => ({ version: r.version, date: r.date, title: r.title, ...releaseParts(r.md) }))
    .sort(byVersionDesc);
}
/**
 * Journal dans une langue : les versions de main (langue demandée), complétées par celles que seul other a (l'autre
 * langue, marquées fallback). Chaque version porte sa langue (lang).
 */
export function mergeChangelogs(main, other, lang = 'fr', otherLang = 'en') {
  const have = new Set((main || []).map((r) => r.version));
  return [...(main || []).map((r) => ({ ...r, lang })), ...(other || []).filter((r) => !have.has(r.version)).map((r) => ({ ...r, lang: otherLang, fallback: true }))].sort(byVersionDesc);
}
/**
 * Une page : les versions plus anciennes que before (toutes si before est vide), limit au plus ; next : before de la page suivante.
 * @param {any[]} list
 * @param {{ before?: string|null, limit?: number|string }} [options]
 */
export function pageVersions(list, { before = null, limit = JOURNAL_PAGE } = {}) {
  const n = Math.max(1, Math.min(JOURNAL_MAX, parseInt(String(limit), 10) || JOURNAL_PAGE));
  const all = list || [];
  const start = isVersion(before) ? all.findIndex((r) => newerVersion(before, r.version)) : 0;
  if (start < 0) return { items: [], next: null, total: all.length };
  const items = all.slice(start, start + n);
  return { items, next: start + n < all.length ? items.at(-1).version : null, total: all.length };
}
const blockText = new WeakMap();
const foldedOf = (b) => { if (!blockText.has(b)) blockText.set(b, fold(b.md != null ? plainText(b.md) : b.text)); return blockText.get(b); };
const hasAll = (ft, toks) => toks.every((t) => hitsOf(ft, t, 1).length);
/**
 * Recherche dans le journal : pour chaque version, les blocs (points « En bref », puces et paragraphes du détail) où
 * se trouvent tous les mots (début de mot, sans accents) ; une version dont seul le titre correspond rend son résumé.
 * Rend [{ version, date, title, lang?, fallback?, hits: [{ type, md | text, roles, kind, head }] }], dans l'ordre du journal.
 */
export function searchChangelog(list, q) {
  const toks = tokens(q);
  if (!toks.length) return [];
  const out = [];
  for (const r of list || []) {
    const hits = [];
    for (const it of r.brief) if (it.md != null && hasAll(foldedOf(it), toks)) hits.push({ type: 'li', md: it.md, roles: it.roles, kind: it.kind, head: null });
    for (const g of r.detail) for (const b of g.blocks) if (hasAll(foldedOf(b), toks)) hits.push({ type: b.type, md: b.md, roles: b.roles, kind: b.kind, head: g.head });
    if (!hits.length && hasAll(fold(r.title), toks)) for (const it of r.brief) hits.push(it.md != null ? { type: 'li', md: it.md, roles: it.roles, kind: it.kind, head: null } : { type: 'li', text: it.text, roles: it.roles, kind: it.kind, head: null });
    if (hits.length) { const head = { ...r }; delete head.brief; delete head.detail; delete head.derived; out.push({ ...head, hits }); }
  }
  return out;
}
/**
 * Filtre « Ce qui me concerne » / « Tout » (mode 'me' | 'all') d'une liste de blocs, pour les rôles du compte
 * (newsRolesOf) : en « me », les puces « Pour les développeurs » et « Tests » ne restent que pour l'administrateur
 * (hidden : combien sont retirées) et celles marquées pour un autre rôle sont repliées (folded). En « all », tout est
 * montré. Rend { shown, folded, hidden, foldedRoles } (foldedRoles : rôles des puces repliées, dans l'ordre NEWS_ROLES).
 */
export function filterBlocks(blocks, { roles = ['player'], mode = 'me' } = {}) {
  const list = blocks || [];
  if (mode === 'all') return { shown: [...list], folded: [], hidden: 0, foldedRoles: [] };
  const shown = []; const folded = []; let hidden = 0;
  for (const b of list) {
    if (b.kind && !roles.includes('admin')) { hidden++; continue; }
    if (b.roles?.length && !b.roles.some((r) => roles.includes(r))) folded.push(b);
    else shown.push(b);
  }
  const foldedRoles = NEWS_ROLES.filter((r) => folded.some((b) => b.roles.includes(r)));
  return { shown, folded, hidden, foldedRoles };
}

// ------------------------------------------------------------ premiers pas
/** Étapes, dans l'ordre, par rôle de campagne (un invité n'écrit rien : pas d'étapes). */
export const FIRST_STEPS = {
  gm: ['campagne', 'inviter', 'maison', 'rencontre', 'ecran', 'soiree', 'butin'],
  player: ['perso', 'des', 'sac', 'carnet', 'wiki', 'soiree'],
};
/**
 * Cases cochées toutes seules d'après les faits comptés par le serveur :
 * MJ : campaign (la campagne existe et on la mène), players (membres hors MJ), invites (liens créés), homebrew,
 * encounters, displays (liens d'écran de table), sessions (soirées lancées), loot, xp (attributions).
 * Joueur : characters, rolls, items (objets du sac de ses personnages), notes (carnet), shared (fiches publiées au
 * groupe), comments, attended (présent à une soirée).
 * Renvoie [{ id, done }].
 */
export function firstSteps(role, f = {}) {
  const n = (k) => Number(f[k]) || 0;
  const done = {
    campagne: !!f.campaign, inviter: n('players') > 0 || n('invites') > 0, maison: n('homebrew') > 0, rencontre: n('encounters') > 0,
    ecran: n('displays') > 0, butin: n('loot') > 0 || n('xp') > 0,
    perso: n('characters') > 0, des: n('rolls') > 0, sac: n('items') > 0, carnet: n('notes') > 0, wiki: n('shared') > 0 || n('comments') > 0,
  };
  const list = role === 'gm' ? FIRST_STEPS.gm : role === 'player' ? FIRST_STEPS.player : [];
  return list.map((id) => ({ id, done: id === 'soiree' ? (role === 'gm' ? n('sessions') > 0 : n('attended') > 0) : !!done[id] }));
}
/** { done, total, next } : avancement et première étape à faire (null si tout est fait). */
export function stepsProgress(steps = []) {
  const next = steps.find((s) => !s.done) || null;
  return { done: steps.filter((s) => s.done).length, total: steps.length, next: next?.id || null };
}
