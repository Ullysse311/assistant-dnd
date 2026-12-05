/* Base commune : logique pure (sans DOM ni réseau), testée par test/web/wiki.test.js.
   - diffLines / diffStats / diffHunks : différence ligne à ligne (plus longue sous-suite commune)
   - merge3 : fusion à trois voies (base, la mienne, la leur) avec marqueurs de conflit
   - markHtml : surlignage des mots cherchés dans un texte DÉJÀ échappé
   - dayKey / groupByDay : regroupement par jour (heure locale)
   - attitude, montants, étiquettes, dates en jeu, tri par votes, partage des données structurées */

/* ------------------------------------------------------------ différences ligne à ligne */
const LIMIT = 4_000_000; // au-delà (n × m), on ne calcule pas la sous-suite commune du milieu

const toLines = (s) => (s == null || s === '' ? [] : String(s).replace(/\r\n?/g, '\n').split('\n'));

/** Couples [i, j] des lignes communes de a et b (sous-suite commune la plus longue, bornée). */
function lcsPairs(a, b) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const pairs = [];
  for (let k = 0; k < s; k++) pairs.push([k, k]);
  const n = ea - s, m = eb - s;
  if (n > 0 && m > 0 && n * m <= LIMIT) {
    // table des longueurs (suffixes) : L[i][j] = longueur de la sous-suite commune de a[s+i..] et b[s+j..]
    const W = m + 1;
    const L = new Uint32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        L[i * W + j] = a[s + i] === b[s + j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[s + i] === b[s + j]) { pairs.push([s + i, s + j]); i++; j++; } else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) i++; else j++;
    }
  }
  for (let k = 0; k < a.length - ea; k++) pairs.push([ea + k, eb + k]);
  return pairs;
}

/**
 * Différence ligne à ligne de a vers b : [{ op: '=' | '-' | '+', text, a?, b? }] (a, b : numéros de ligne à partir de 1).
 * Les suppressions d'un bloc précèdent ses ajouts.
 */
export function diffLines(a, b) {
  const A = toLines(a), B = toLines(b);
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...lcsPairs(A, B), [A.length, B.length]]) {
    while (i < pi) { out.push({ op: '-', text: A[i], a: i + 1 }); i++; }
    while (j < pj) { out.push({ op: '+', text: B[j], b: j + 1 }); j++; }
    if (pi < A.length && pj < B.length) { out.push({ op: '=', text: A[pi], a: pi + 1, b: pj + 1 }); i = pi + 1; j = pj + 1; }
  }
  return out;
}

/** Nombre de lignes ajoutées et supprimées. */
export function diffStats(ops) {
  let add = 0, del = 0;
  for (const o of ops) { if (o.op === '+') add++; else if (o.op === '-') del++; }
  return { add, del, same: add === 0 && del === 0 };
}

/**
 * Regroupe une différence en blocs lisibles : les longues suites inchangées sont repliées
 * ({ op: 'skip', n }) en gardant `context` lignes autour de chaque changement.
 */
export function diffHunks(ops, context = 2) {
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, k) => {
    if (o.op === '=') return;
    for (let x = Math.max(0, k - context); x <= Math.min(ops.length - 1, k + context); x++) keep[x] = true;
  });
  const out = [];
  let skipped = 0;
  ops.forEach((o, k) => {
    if (keep[k]) { if (skipped) { out.push({ op: 'skip', n: skipped }); skipped = 0; } out.push(o); } else skipped++;
  });
  if (skipped) out.push({ op: 'skip', n: skipped });
  return out;
}

/* ------------------------------------------------------------ fusion à trois voies */
const sameLines = (x, y) => x.length === y.length && x.every((v, k) => v === y[k]);

/**
 * Fusionne deux modifications d'un même texte de départ.
 * Renvoie { text, conflicts } ; un passage modifié des deux côtés de façon différente est encadré par
 * `<<<<<<< {mine}` … `=======` … `>>>>>>> {theirs}` (libellés fournis par l'appelant, dans sa langue).
 */
export function merge3(base, mine, theirs, { mineLabel = 'mine', theirsLabel = 'theirs' } = {}) {
  const O = toLines(base), A = toLines(mine), B = toLines(theirs);
  const ma = new Map(lcsPairs(O, A)), mb = new Map(lcsPairs(O, B));
  const out = [];
  let conflicts = 0;
  let o = 0, a = 0, b = 0;
  const chunk = (oe, ae, be) => {
    const co = O.slice(o, oe), ca = A.slice(a, ae), cb = B.slice(b, be);
    if (sameLines(ca, co)) out.push(...cb);
    else if (sameLines(cb, co)) out.push(...ca);
    else if (sameLines(ca, cb)) out.push(...ca);
    else { conflicts++; out.push(`<<<<<<< ${mineLabel}`, ...ca, '=======', ...cb, `>>>>>>> ${theirsLabel}`); }
  };
  for (let k = 0; k < O.length; k++) {
    if (k < o || !ma.has(k) || !mb.has(k)) continue;
    const ja = ma.get(k), jb = mb.get(k);
    if (ja < a || jb < b) continue;
    chunk(k, ja, jb);
    out.push(O[k]);
    o = k + 1; a = ja + 1; b = jb + 1;
  }
  chunk(O.length, A.length, B.length);
  return { text: out.join('\n'), conflicts };
}

/** Le texte contient-il encore des marqueurs de conflit ? */
export const hasConflictMarkers = (s) => /^(<<<<<<< |=======$|>>>>>>> )/m.test(String(s || ''));

/**
 * Fusion des données structurées (data) : les clés que j'ai changées par rapport à la base l'emportent,
 * les autres prennent la valeur actuelle (la leur). Comparaison par JSON (valeurs simples, listes, objets).
 */
export function mergeData(base = {}, mine = {}, theirs = {}) {
  const out = { ...(theirs || {}) };
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(mine || {})]);
  for (const k of keys) {
    const bm = JSON.stringify(base?.[k]), mm = JSON.stringify(mine?.[k]);
    if (bm !== mm) { if (mine && k in mine) out[k] = mine[k]; else delete out[k]; }
  }
  return out;
}

/* ------------------------------------------------------------ surlignage */
const RE_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
const escHtml = (s) => String(s ?? '').replace(/[&<>"'`]/g, (c) => ESC[c]);
/** Mots d'une recherche (2 caractères au moins, sans doublons, les plus longs d'abord). */
export function queryWords(q) {
  return [...new Set(String(q || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2))].sort((x, y) => y.length - x.length).slice(0, 8);
}
/**
 * Entoure de <mark> les mots cherchés dans un HTML déjà échappé (texte sans balises).
 * Les mots sont échappés de la même façon avant d'être cherchés : aucune balise n'est jamais coupée.
 */
export function markHtml(escaped, q) {
  const words = queryWords(q).map((w) => escHtml(w).replace(RE_SPECIAL, '\\$&'));
  if (!words.length || !escaped) return escaped || '';
  // on ne cherche pas dans les entités (&amp; …)
  const re = new RegExp(`(&[a-z#0-9]+;)|(${words.join('|')})`, 'giu');
  return String(escaped).replace(re, (m, ent, w) => (ent ? ent : `<mark>${w}</mark>`));
}

/* ------------------------------------------------------------ dates et regroupements */
const pad = (n) => String(n).padStart(2, '0');
/** Jour local (AAAA-MM-JJ) d'une date ISO. */
export function dayKey(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Regroupe des éléments par jour local, dans l'ordre d'arrivée : [{ day, items }]. */
export function groupByDay(items, getDate = (x) => x.createdAt) {
  const out = [];
  let cur = null;
  for (const it of items || []) {
    const k = dayKey(getDate(it));
    if (!cur || cur.day !== k) { cur = { day: k, items: [] }; out.push(cur); }
    cur.items.push(it);
  }
  return out;
}
/** 'today' | 'yesterday' | null pour un jour AAAA-MM-JJ par rapport à maintenant. */
export function relativeDay(day, now = new Date()) {
  if (!day) return null;
  if (day === dayKey(now.toISOString())) return 'today';
  const y = new Date(now.getTime() - 864e5);
  if (day === dayKey(y.toISOString())) return 'yesterday';
  return null;
}
/** Position du marqueur « depuis ta dernière visite » : index du premier élément plus ancien que since (ou -1). */
export function sinceIndex(items, since, getDate = (x) => x.createdAt) {
  if (!since) return -1;
  const t = Date.parse(since);
  if (Number.isNaN(t)) return -1;
  const i = (items || []).findIndex((x) => Date.parse(getDate(x)) <= t);
  return i;
}
/** Date réelle d'une session : data.date (AAAA-MM-JJ, à midi pour éviter les décalages d'heure) sinon la création. */
export function sessionDate(s) {
  const d = s?.data?.date;
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) return `${d}T12:00:00`;
  return s?.data?.startedAt || s?.createdAt || null;
}
/** Tri des sessions : par numéro, puis par date, puis par création (du plus ancien au plus récent). */
export function sortSessions(list) {
  const num = (s) => { const n = Number(s?.data?.number); return Number.isFinite(n) ? n : null; };
  return [...(list || [])].sort((x, y) => {
    const a = num(x), b = num(y);
    if (a != null && b != null && a !== b) return a - b;
    const da = String(sessionDate(x) || ''), db = String(sessionDate(y) || '');
    if (da !== db) return da < db ? -1 : 1;
    return String(x.createdAt || '').localeCompare(String(y.createdAt || ''));
  });
}

/* ------------------------------------------------------------ calendrier en jeu */
/**
 * Décrit une date en jeu sans texte figé : { kind: 'day', day, month (index), monthName, year }
 * | { kind: 'festival', name, day, year } | { kind: 'text', text } | null.
 * describe : fonction describe() de shared/calendar.js (injectée pour rester testable).
 */
export function gameDateParts(gameDate, cal, describe) {
  if (gameDate == null || gameDate === '') return null;
  if (typeof gameDate === 'string' || typeof gameDate === 'number') return { kind: 'text', text: String(gameDate) };
  if (typeof gameDate === 'object' && gameDate.year != null && gameDate.dayOfYear != null && describe) {
    const x = describe(gameDate, cal);
    if (x.festival) return { kind: 'festival', name: x.festival, day: x.day, year: x.year };
    return { kind: 'day', day: x.day, month: x.month, monthName: x.monthName, year: x.year };
  }
  if (typeof gameDate === 'object' && gameDate.text) return { kind: 'text', text: String(gameDate.text) };
  return null;
}

/* ------------------------------------------------------------ attitudes, montants, étiquettes */
/** Attitude bornée de −3 à 3 (entier), ou null si absente. */
export function attitude(v) {
  if (v == null || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.max(-3, Math.min(3, n));
}
/** Ton d'une attitude : 'bad' (−3, −2), 'warn' (−1), '' (0), 'ok' (1 à 3). */
export const attitudeTone = (n) => (n == null ? '' : n <= -2 ? 'bad' : n < 0 ? 'warn' : n > 0 ? 'ok' : '');

const UNIT_CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
/** Montant saisi (« 5 », « 2,5 ») dans une unité → pièces de cuivre (entier ≥ 0), ou null si invalide. */
export function toCp(amount, unit = 'gp') {
  const n = Number(String(amount ?? '').replace(',', '.').replace(/\s/g, ''));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * (UNIT_CP[unit] || 100));
}

/** Étiquettes saisies « a, b ; c » → liste propre (sans doublons, 40 caractères max chacune, 20 max). */
export function parseTags(s) {
  const seen = new Set();
  const out = [];
  for (const raw of String(s || '').split(/[,;\n]/)) {
    const t = raw.trim().replace(/^#/, '').slice(0, 40);
    const k = t.toLowerCase();
    if (t && !seen.has(k)) { seen.add(k); out.push(t); }
    if (out.length >= 20) break;
  }
  return out;
}

/** Score d'un vote { up, down } et tri (score décroissant, puis le plus récent). */
export const voteScore = (v) => (Number(v?.up) || 0) - (Number(v?.down) || 0);
export function sortByVotes(items, votesOf) {
  return [...(items || [])].sort((x, y) => voteScore(votesOf(y)) - voteScore(votesOf(x)) || String(y.createdAt || '').localeCompare(String(x.createdAt || '')));
}

/** Titre court tiré d'un texte (première ligne non vide, coupée proprement). */
export function titleFrom(body, max = 80) {
  const l = String(body || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
  return l.length > max ? l.slice(0, max - 1).trim() + '…' : l;
}

/** Liens [[entry:ID]] présents dans un texte (pour distinguer les liens explicites, retirables). */
export function mentionedIds(body) {
  return new Set([...String(body || '').matchAll(/entry:([A-Za-z0-9_-]{4,40})/g)].map((m) => m[1]));
}

/** Insère un texte à la position du curseur (valeur, début, fin) → { value, caret }. */
export function insertAt(value, start, end, text) {
  const v = String(value || '');
  const s = Math.max(0, Math.min(v.length, Number.isFinite(start) ? start : v.length));
  const e = Math.max(s, Math.min(v.length, Number.isFinite(end) ? end : s));
  return { value: v.slice(0, s) + text + v.slice(e), caret: s + text.length };
}

/** Objets magiques portés : à partir des butins [{ id, title, data: { items } }] → [{ name, carrier, attuned, lootId, lootTitle }]. */
export function magicItems(loots) {
  const out = [];
  for (const l of loots || []) {
    for (const it of l?.data?.items || []) {
      if (it && it.magic) out.push({ name: it.name || '', carrier: it.carrier || null, attuned: it.attuned || null, qty: Number(it.qty ?? 1) || 1, lootId: l.id, lootTitle: l.title, ...(it.srd?.kind && it.srd?.id ? { srd: { kind: it.srd.kind, id: it.srd.id } } : {}) });
    }
  }
  return out;
}

/* ------------------------------------------------------------ attitude d'un PNJ (liste fermée) */
/** Attitudes d'un PNJ envers le groupe (liste fermée, traduite : liens.att.<id>). */
export const NPC_ATTITUDES = Object.freeze(['ally', 'friendly', 'indifferent', 'hostile', 'family', 'unknown']);
const ATT_WORDS = {
  ally: ['ally', 'allied', 'allie', 'alliee', 'allies', 'alliees', 'allie e'],
  friendly: ['friendly', 'friend', 'amical', 'amicale', 'amicaux', 'amicales', 'ami', 'amie'],
  indifferent: ['indifferent', 'indifferente', 'neutral', 'neutre'],
  hostile: ['hostile', 'hostiles', 'enemy', 'ennemi', 'ennemie', 'ennemis'],
  family: ['family', 'famille', 'parent', 'parente'],
  unknown: ['unknown', 'inconnu', 'inconnue', 'inconnus', '?'],
  dead: ['dead', 'mort', 'morte', 'decede', 'decedee'],
};
const ATT_INDEX = new Map(Object.entries(ATT_WORDS).flatMap(([id, ws]) => ws.map((w) => [w, id])));
/**
 * Identifiant d'attitude d'une valeur enregistrée (identifiant, ou mot libre des anciennes données / de l'import
 * Tobin HQ : « amical », « Alliée », « Inconnue »…). 'dead' pour « Mort » (ce n'est pas une attitude : alive = false).
 * null si vide ou inconnu (le texte d'origine reste alors affiché tel quel).
 */
export function npcAttitude(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (NPC_ATTITUDES.includes(s)) return s;
  const n = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z?]+/g, ' ').trim();
  return ATT_INDEX.get(n) || null;
}

/* ------------------------------------------------------------ fil d'activité : actions répétées */
/**
 * Regroupe les lignes consécutives identiques (même personne, même verbe, même élément ou même personnage, même jour) :
 * « Julien a mis la fiche à jour » ×10 devient une ligne { ...la plus récente, count: 10, ids }.
 */
export function groupRepeats(items, getDate = (x) => x.createdAt) {
  const out = [];
  for (const a of items || []) {
    const prev = out[out.length - 1];
    const same = prev && prev.actorId === a.actorId && prev.verb === a.verb && (prev.entryId || null) === (a.entryId || null)
      && (prev.characterId || null) === (a.characterId || null) && dayKey(getDate(prev)) === dayKey(getDate(a));
    if (same) { prev.count += 1; prev.ids.push(a.id); prev.firstAt = getDate(a); } else out.push({ ...a, count: 1, ids: [a.id], firstAt: getDate(a) });
  }
  return out;
}

/* ------------------------------------------------------------ chantier E : extraits, statistiques SRD, crédits d'images */
export { plainText, excerptOf } from '../../../shared/excerpt.js';

/** Réglage de campagne « statistiques des monstres du SRD pour les joueurs » (MJ) : never | revealed | always. */
export const SRD_STATS_MODES = Object.freeze(['never', 'revealed', 'always']);
/** Mode en vigueur (settings.srdStats), « après révélation » par défaut : le MJ garde la main. */
export const srdStatsMode = (settings) => (SRD_STATS_MODES.includes(settings?.srdStats) ? settings.srdStats : 'revealed');
/** Identifiant du monstre SRD lié à une fiche de créature (data.srd = { kind: 'monstre', id } ou ancienne chaîne). */
export function srdMonsterId(data) {
  const s = data?.srd;
  if (!s) return null;
  if (typeof s === 'string') return s.trim() || null;
  return s.kind && s.kind !== 'monstre' ? null : (s.id ? String(s.id) : null);
}
/**
 * Monstres « révélés » aux joueurs : liés à une fiche de créature lisible qui est soit marquée par le MJ
 * (data.srdShown), soit écrite par un MJ et publiée au groupe. members : [{ id, role }].
 */
export function revealedMonsters(entries = [], members = []) {
  const gms = new Set((members || []).filter((m) => m.role === 'gm').map((m) => m.id));
  const out = new Set();
  for (const e of entries || []) {
    if (!e || e.type !== 'creature' || e.deletedAt) continue;
    const id = srdMonsterId(e.data);
    if (id && (e.data?.srdShown === true || (gms.has(e.ownerId) && e.visibility === 'group'))) out.add(id);
  }
  return out;
}
/** Un membre voit-il les statistiques de ce monstre ? Le MJ toujours ; un invité ou un joueur selon le réglage. */
export function canSeeSrdStats({ role, mode = 'revealed', revealed = new Set(), id = null } = {}) {
  if (role === 'gm') return true;
  if (mode === 'always') return true;
  if (mode === 'never') return false;
  return !!id && revealed.has(id);
}

/** Licences proposées pour une image (crédit obligatoire dès qu'une source est donnée). */
export const IMAGE_LICENSES = Object.freeze(['pd', 'cc0', 'cc-by', 'cc-by-sa', 'own', 'permission', 'other']);
/** Adresse de source acceptée : https seulement (jamais javascript:, data:, http:). Renvoie l'URL normalisée ou ''. */
export function httpsUrl(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`); return u.protocol === 'https:' && u.hostname.includes('.') ? u.href : ''; } catch (e) { return ''; }
}
/** Nom de domaine affiché d'une source (« commons.wikimedia.org »). */
export function sourceHost(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
/**
 * Vérifie et nettoie le crédit d'une image : { alt, credit, source, license } → { data, error }.
 * error : 'source' (adresse non https) | 'credit' (source sans crédit) | 'license' (licence inconnue) | null.
 */
export function cleanCredit({ alt = '', credit = '', source = '', license = '' } = {}) {
  const data = { portraitAlt: String(alt || '').trim().slice(0, 300), portraitCredit: String(credit || '').trim().slice(0, 300) };
  const src = String(source || '').trim();
  data.portraitSource = src ? httpsUrl(src) : '';
  data.portraitLicense = String(license || '').trim();
  if (src && !data.portraitSource) return { data, error: 'source' };
  if (data.portraitSource && !data.portraitCredit) return { data, error: 'credit' };
  if (data.portraitLicense && !IMAGE_LICENSES.includes(data.portraitLicense)) return { data, error: 'license' };
  return { data, error: null };
}

/* ------------------------------------------------------------ statut d'une créature (liste fermée, QA prod n° 3) */
/**
 * Statut d'une créature : liste fermée traduite (wiki.creature.st.<id>) ; un ancien texte libre ou importé de Tobin HQ
 * (« Vaincu », « Rumour »…) est reconnu, sinon il reste affiché tel quel. « heard » (1.x) devient « rumor ».
 */
export const CREATURE_STATUSES = Object.freeze(['met', 'defeated', 'fled', 'mystery', 'rumor', 'ally']);
const CREATURE_ST = { met: ['met', 'seen', 'encountered', 'rencontre', 'rencontree', 'rencontres', 'rencontrees', 'vu', 'vue', 'croise', 'croisee'],
  defeated: ['defeated', 'killed', 'slain', 'dead', 'vaincu', 'vaincus', 'vaincue', 'vaincues', 'tue', 'tues', 'tuee', 'mort', 'morts', 'morte'], fled: ['fled', 'escaped', 'enfui', 'enfuie', 'enfuis', 'en fuite', 'fui', 'fuite'],
  mystery: ['mystery', 'mysterious', 'unknown', 'mystere', 'mysterieux', 'mysterieuse', 'inconnu', 'inconnue', '?'],
  rumor: ['rumor', 'rumour', 'heard', 'heard of', 'rumeur', 'rumeurs', 'entendu', 'entendu parler', 'oui dire'],
  ally: ['ally', 'allied', 'allies', 'allie', 'alliee', 'allies', 'alliees'] };
const CREATURE_IDX = new Map(Object.entries(CREATURE_ST).flatMap(([k, ws]) => ws.map((w) => [w, k])));
export function creatureStatus(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (CREATURE_STATUSES.includes(s)) return s;
  const n = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z?]+/g, ' ').trim();
  return CREATURE_IDX.get(n) || null;
}
