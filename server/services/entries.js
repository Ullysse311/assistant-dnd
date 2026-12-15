// Entrées (notes, PNJ, lieux, quêtes, butin…) : création, lecture filtrée, publication, révisions, liens, commentaires
import { newId, now, sha256 } from '../lib/ids.js';
import { bad, conflict, notFound, forbidden } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { entryReadableSql, sqlParams, canReadEntry, canWriteEntry, assertReadEntry, assertWriteEntry, assertCanCreate, VISIBILITIES, leadsExpedition, inGuestScope, peutCommeMj } from '../lib/perms.js';
import { str, oneOf, obj, int } from '../lib/validate.js';
import { logActivity } from './activity.js';
import { notifyUser, notifyMembers } from './notifications.js';
import { projectEntryData, guardMapWrite, guardPinWrite, afterMapWrite, mapPublicAsset } from './cartes.js';
import { garderSecret } from '../../shared/morceaux.js';
import { excerptOf } from '../../shared/excerpt.js';
import { assertTypeOn, offTypesSql, assertModule } from '../lib/modules.js';
import { GM_KEYS, activeLead, localToday, tzOf, signupDiff } from '../../shared/gmteam.js';
import { pollView } from './pollview.js';
import { TYPES_WIKI, communeParDefaut } from '../../shared/tenue.js';
import { donneesPretes, monterDonnees, sansVersion, CLE_VERSION } from '../schemas/index.js';

export const TYPES = ['note', 'npc', 'place', 'faction', 'item', 'quest', 'clue', 'creature', 'session', 'event', 'rumor', 'quote', 'handout', 'loot', 'collection', 'collection_item', 'map', 'pin', 'expedition', 'question', 'relation', 'stash', 'theory', 'calendar', 'debt', 'achievement', 'encounter', 'reminder', 'counter', 'table', 'list', 'shop', 'clock', 'downtime', 'trap', 'poll', 'plan', 'ambiance', 'follower'];
/** Types « wiki » : une fois publiés au groupe, ils deviennent des pages communes modifiables par tous (collab par défaut). */
export const WIKI_TYPES = new Set(TYPES_WIKI);
/** 4.2.2 : une entrée publiée au groupe devient-elle commune d'office (fiches du wiki ; sans MJ, aussi les pages écrites) ? */
const communeIci = (ctx, campaignId, type) => communeParDefaut(type, parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(campaignId)?.settings));
const MAX_BODY = 200000;
const LINK_RE = /entry:([A-Za-z0-9]{12})/g;
/** Types vers lesquels « @Nom » et « [[Nom]] » deviennent des liens (fiches de la base commune ou privées). */
export const AUTOLINK_TYPES = ['npc', 'place', 'faction', 'item', 'quest', 'creature', 'clue'];

// ------------------------------------------------------------ 4.2 (contenu-bilingue) : pages traduisibles
// Une entrée peut porter UNE traduction dans l'autre langue, rangée dans sa data (aucune migration) :
//   data.lang = 'fr' | 'en'  langue de l'original (absente : déduite, voir langueOriginale) ;
//   data.trad = { lang, title, body, at, by, src }  traduction (src : empreinte du titre et du texte de l'original traduit).
// data.trad est tenue par le serveur : elle ne s'écrit que par le champ `trad` d'une création ou d'une modification
// (REST, connecteur) ; une `data` envoyée garde toujours la traduction enregistrée (une copie client ne l'écrase ni ne
// l'invente), et present() la montre à part (`trad`), jamais dans `data`. L'original (titre, texte) ne change que par
// `title` / `body` : afficher la traduction ne touche jamais l'original.
/** Langues du contenu écrit par les membres. */
export const LANGUES_CONTENU = Object.freeze(['fr', 'en']);
/** Titre traduit : 200 caractères au plus. */
export const MAX_TITRE_TRAD = 200;
const autreLangue = (l) => (l === 'en' ? 'fr' : 'en');
/** Empreinte de l'original traduit (titre et texte) : la traduction est « à revoir » quand l'original a changé depuis. */
export const empreinteOriginal = (title, body) => sha256(`${String(title ?? '')}\n${String(body ?? '')}`).slice(0, 16);
/** Traduction enregistrée valide d'une data (sinon null). */
const tradDe = (d) => (d && typeof d === 'object' && d.trad && typeof d.trad === 'object' && LANGUES_CONTENU.includes(d.trad.lang) ? d.trad : null);
/** Data sans la traduction (montrée à part par present). */
const sansTrad = (d) => {
  if (!d || typeof d !== 'object' || !('trad' in d)) return d;
  const { trad: _t, ...rest } = d;
  return rest;
};
/**
 * Langue de l'original : data.lang ; sinon l'autre langue que celle de la traduction ; sinon la langue de contenu de la
 * campagne (settings.lang), sinon celle de l'auteur.
 */
export function langueOriginale(ctx, row, d) {
  if (d && LANGUES_CONTENU.includes(d.lang)) return d.lang;
  const t = tradDe(d);
  if (t) return autreLangue(t.lang);
  const s = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(row.campaign_id)?.settings)?.lang;
  if (LANGUES_CONTENU.includes(s)) return s;
  return ctx.db.prepare('SELECT lang FROM users WHERE id = ?').get(row.owner_id)?.lang === 'en' ? 'en' : 'fr';
}
/**
 * Traduction reçue (champ `trad` d'une écriture) : null, false ou titre et texte vides → retrait ; sinon { lang, title,
 * body } bornés (titre ≤ 200, texte ≤ la limite du corps).
 * @returns {{ lang: string, title: string, body: string } | null}
 */
export function tradRecue(v) {
  if (v === null || v === false || v === '') return null;
  const o = obj(v, { name: 'traduction', optional: false, maxBytes: MAX_BODY * 4 + 4000 });
  const lang = oneOf(o.lang, LANGUES_CONTENU, { name: 'langue' });
  const title = str(o.title ?? '', { name: 'titre traduit', max: MAX_TITRE_TRAD });
  const body = str(o.body ?? '', { name: 'texte traduit', max: MAX_BODY, trim: false });
  if (!title && !body.trim()) return null;
  return { lang, title, body };
}
/** Traduction telle que la lit `actor` : texte entier (full) ou extrait ; stale : l'original a changé depuis. */
function tradVue(ctx, actor, row, d, full) {
  const t = tradDe(d);
  if (!t) return null;
  const body = String(t.body ?? '');
  const out = { lang: t.lang, title: String(t.title ?? ''), at: t.at || null, by: t.by || null, byName: t.by ? userName(ctx, t.by) : null, stale: !!t.src && t.src !== empreinteOriginal(row.title, row.body) };
  if (full) out.body = body;
  else out.excerpt = excerptOf(body, 220, { resolve: (id) => linkedTitle(ctx, actor, id) });
  return out;
}
/**
 * Data avec la traduction reçue posée (ou retirée : tr null) : liens automatiques du texte traduit comme ceux de
 * l'original, date, auteur, empreinte de l'original (title, body : tels qu'ils seront enregistrés). La langue de
 * l'original est notée si elle manque (l'autre langue que la traduction) ; une traduction dans la langue de l'original
 * est refusée (400 trad_same_lang).
 */
function poserTrad(ctx, actor, data, tr, title, body, { selfId = null, groupOnly = false } = {}) {
  const d = { ...(data && typeof data === 'object' ? data : {}) };
  if (!tr) { delete d.trad; return d; }
  if (LANGUES_CONTENU.includes(d.lang) && d.lang === tr.lang) throw bad('La traduction doit être dans l’autre langue que l’original.', 'trad_same_lang', { field: 'trad.lang' });
  if (!LANGUES_CONTENU.includes(d.lang)) d.lang = autreLangue(tr.lang);
  const tbody = tr.body ? autoLink(ctx, actor, tr.body, { selfId, groupOnly }) : '';
  d.trad = { lang: tr.lang, title: tr.title, body: tbody, at: now(), by: actor.userId, src: empreinteOriginal(title, body) };
  return d;
}

/** Forme normalisée d'un titre : minuscules, sans accents ni ponctuation (même règle que le client). */
export const normTitle = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[’'`«»"“”]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const AT_BEFORE = /[\s([{"'«“‘,;:!?>]/u;
const AT_WORDS = /^([\p{L}\p{N}][\p{L}\p{N}'’_-]*)((?:[ \t]+[\p{L}\p{N}][\p{L}\p{N}'’_-]*){0,5})/u;

/**
 * Liens automatiques à l'enregistrement d'un texte : « @Nom » (jusqu'à six mots) et « [[Nom]] » deviennent
 * « [[entry:ID|Nom]] » quand UNE seule fiche lisible par l'auteur (types AUTOLINK_TYPES) porte exactement ce titre
 * (comparaison sans accents ni casse). Ambigu ou inconnu : le texte reste tel quel. « @identifiant » d'un membre de la
 * campagne reste une mention (notification). Rien n'est touché dans le code (`…`) ni dans les liens déjà posés.
 * groupOnly : un texte publié au groupe ne pointe que vers des fiches publiées (pas de lien mort chez les autres).
 */
export function autoLink(ctx, actor, body, { selfId = null, groupOnly = false } = {}) {
  const text = String(body ?? '');
  if (!text || (!text.includes('@') && !text.includes('[['))) return text;
  let index = null;
  const lookup = (label) => {
    if (!index) {
      index = new Map();
      const p = { ...sqlParams(actor), cid: actor.campaignId };
      // 4.2 (contenu-bilingue) : le titre traduit d'une fiche la désigne aussi (« [[Le Corbeau]] » dans une traduction)
      const rows = ctx.db.prepare(`SELECT e.id, e.title, CASE WHEN json_valid(e.data) THEN json_extract(e.data, '$.trad.title') END AS tt FROM entries e WHERE e.campaign_id = @cid AND e.type IN (${AUTOLINK_TYPES.map((x) => `'${x}'`).join(',')})${groupOnly ? " AND e.visibility = 'group'" : ''} AND ${entryReadableSql('e')}`).all(p);
      for (const r of rows) {
        if (r.id === selfId) continue;
        for (const k of new Set([normTitle(r.title), typeof r.tt === 'string' ? normTitle(r.tt) : ''])) {
          if (!k) continue;
          if (!index.has(k)) index.set(k, []);
          index.get(k).push(r.id);
        }
      }
    }
    const ids = index.get(normTitle(label));
    return ids && ids.length === 1 ? ids[0] : null;
  };
  let members = null;
  const isMember = (w) => {
    if (!members) members = new Set(ctx.db.prepare('SELECT u.username FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.campaign_id = ?').all(actor.campaignId).map((r) => String(r.username).toLowerCase()));
    return members.has(String(w).toLowerCase());
  };
  const clean = (s) => s.replace(/[[\]|\n]/g, '').trim();
  const linkSeg = (seg) => {
    // [[Nom]] (hors [[entry:…]])
    const out = seg.replace(/\[\[(?!entry:)([^[\]|\n]{1,160})\]\]/g, (m, label) => {
      const id = lookup(label);
      return id ? `[[entry:${id}|${clean(label)}]]` : m;
    });
    // @Nom : le plus long groupe de mots (≤ 6) qui correspond exactement à un titre
    let res = '';
    let i = 0;
    for (;;) {
      const at = out.indexOf('@', i);
      if (at < 0) { res += out.slice(i); break; }
      const prev = at > 0 ? out[at - 1] : '';
      const m = (!prev || AT_BEFORE.test(prev)) ? AT_WORDS.exec(out.slice(at + 1)) : null;
      if (!m) { res += out.slice(i, at + 1); i = at + 1; continue; }
      const words = [m[1], ...m[2].split(/[ \t]+/).filter(Boolean)];
      let hit = null;
      for (let n = words.length; n >= 1 && !hit; n--) {
        if (n === 1 && isMember(words[0])) break; // @identifiant : mention d'un membre
        const id = lookup(words.slice(0, n).join(' '));
        if (id) {
          // retrouve le passage exact (avec ses espaces d'origine)
          const rest = out.slice(at + 1);
          let end = 0;
          for (let w = 0; w < n; w++) { const pos = rest.indexOf(words[w], end); end = pos + words[w].length; }
          hit = { id, len: end, label: rest.slice(0, end) };
        }
      }
      if (!hit) { res += out.slice(i, at + 1); i = at + 1; continue; }
      res += out.slice(i, at) + `[[entry:${hit.id}|${clean(hit.label)}]]`;
      i = at + 1 + hit.len;
    }
    return res;
  };
  // on ne touche ni au code en ligne, ni aux liens déjà posés, ni aux liens Markdown [texte](url)
  const parts = protectedSplit(text);
  const out = parts.map((seg, k) => (k % 2 ? seg : linkSeg(seg))).join('');
  return out.length > MAX_BODY ? text : out;
}

/**
 * Découpe en [texte, protégé, texte, protégé…] : `code`, [[entry:…]] et [texte](url), sur une seule ligne.
 * Balayage LINÉAIRE (index précalculés du prochain caractère utile) : un corps fait de milliers de « [ » ou de
 * « ` » ne coûte pas plus qu'un autre (une expression régulière à alternatives y passait des secondes).
 */
function protectedSplit(text) {
  const n = text.length;
  const nextOf = (ch) => {
    const a = new Int32Array(n + 1); a[n] = n;
    for (let k = n - 1; k >= 0; k--) a[k] = text[k] === ch ? k : a[k + 1];
    return a;
  };
  const nl = nextOf('\n'), bt = nextOf('`'), br = nextOf(']'), pa = nextOf(')');
  const parts = [];
  let last = 0, i = 0;
  const cut = (start, end) => { parts.push(text.slice(last, start), text.slice(start, end)); last = end; i = end; };
  while (i < n) {
    const c = text[i];
    if (c === '`') {
      const j = bt[i + 1];
      if (j < n && j < nl[i + 1]) { cut(i, j + 1); continue; }
    } else if (c === '[') {
      const j = br[i + 1];
      if (j < n && j < nl[i + 1]) {
        if (text.startsWith('[[entry:', i)) {
          if (text[j + 1] === ']') { cut(i, j + 2); continue; }
        } else if (text[j + 1] === '(') {
          const k = pa[j + 2];
          if (k < n && k < nl[j + 2]) { cut(i, k + 1); continue; }
        }
      }
    }
    i++;
  }
  parts.push(text.slice(last));
  return parts;
}

/** Représentation publique d'une ligne d'entrée. */
export function present(ctx, actor, row, { full = true } = {}) {
  const brute = sansVersion(monterDonnees(row.type, parseJson(row.data)));
  const out = {
    id: row.id, campaignId: row.campaign_id, ownerId: row.owner_id, ownerName: row.owner_name ?? userName(ctx, row.owner_id),
    type: row.type, title: row.title, data: projectEntryData(actor, row, sansTrad(brute), ctx), visibility: row.visibility, collab: !!row.collab,
    parentId: row.parent_id, sessionId: row.session_id, characterId: row.character_id, pinned: !!row.pinned,
    version: row.version, createdAt: row.created_at, updatedAt: row.updated_at, revealedAt: row.revealed_at, deletedAt: row.deleted_at,
    canWrite: canWriteEntry(actor, row), mine: row.owner_id === actor.userId,
  };
  if (row.comment_count !== undefined) { out.commentCount = row.comment_count; out.lastCommentAt = row.last_comment_at || null; }
  if (row.votes_up !== undefined) out.votes = { up: row.votes_up, down: row.votes_down, mine: row.votes_mine || 0 };
  // sondage éclair (2.8, J8) : question, réponses, décompte (jamais de nom pour un vote secret), fermé ou non
  if (row.type === 'poll') out.poll = pollView(ctx, actor, row);
  if (full) out.body = row.body;
  else out.excerpt = excerptOf(row.body, 220, { resolve: (id) => linkedTitle(ctx, actor, id) });
  // 4.2 (contenu-bilingue) : langue de l'original et traduction (à part : jamais dans data, jamais à la place de l'original)
  out.lang = langueOriginale(ctx, row, brute);
  const trad = tradVue(ctx, actor, row, brute, full);
  if (trad) out.trad = trad;
  if (row.visibility === 'custom' && row.owner_id === actor.userId) {
    out.acl = ctx.db.prepare('SELECT user_id FROM entry_acl WHERE entry_id = ?').all(row.id).map((r) => r.user_id);
  }
  return out;
}
/** Titre d'une fiche liée sans libellé ([[entry:ID]]) pour un extrait, seulement si le lecteur peut la lire (chantier E, B-05). */
function linkedTitle(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  return row && canReadEntry(ctx, actor, row) ? row.title : '';
}
const nameCache = new WeakMap();
function userName(ctx, id) {
  let m = nameCache.get(ctx); if (!m) { m = new Map(); nameCache.set(ctx, m); }
  if (!m.has(id)) m.set(id, ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?');
  return m.get(id);
}
export function invalidateNames(ctx) { nameCache.delete(ctx); }

function rowById(ctx, id) { return ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id); }

/**
 * Liste filtrée et paginée des entrées lisibles.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {Record<string, any>} [f] filtres (paramètres de la requête)
 */
export function list(ctx, actor, f = {}) {
  // revue serveur (2.10) : un paramètre répété (« ?owner=a&owner=b ») arrive en liste ; chaque filtre est lu en texte
  // (une liste liée telle quelle à SQLite donnait une erreur 500)
  const where = ['e.campaign_id = @cid', entryReadableSql('e')];
  /** @type {Record<string, any>} */
  const p = { cid: actor.campaignId, ...sqlParams(actor) };
  // 2.6 (A14) : entrées des modules éteints par le MJ écartées des listes (gardées dans la base, elles reviennent avec le module)
  const offSql = offTypesSql(ctx, actor.campaignId);
  if (offSql) where.push(offSql.replace(/^ AND /, ''));
  if (f.type) {
    const types = String(f.type).split(',').filter((t) => TYPES.includes(t));
    if (!types.length) throw bad('Type inconnu.');
    where.push(`e.type IN (${types.map((_, i) => '@t' + i).join(',')})`); types.forEach((t, i) => { p['t' + i] = t; });
  }
  if (f.owner === 'me') where.push('e.owner_id = @uid');
  else if (f.owner) { where.push('e.owner_id = @owner'); p.owner = String(f.owner); }
  if (f.visibility === 'shared') where.push("e.visibility <> 'private'");
  else if (f.visibility) { where.push('e.visibility = @vis'); p.vis = oneOf(f.visibility, VISIBILITIES, { name: 'visibilité' }); }
  if (f.sharedWithMe) where.push("e.owner_id <> @uid AND e.visibility IN ('custom', 'gm')");
  if (f.session) { where.push('e.session_id = @sess'); p.sess = String(f.session); }
  if (f.parent) { where.push('e.parent_id = @parent'); p.parent = String(f.parent); } else if (!f.withChildren) where.push('e.parent_id IS NULL');
  if (f.character) { where.push('e.character_id = @char'); p.char = String(f.character); }
  if (f.pinned) where.push('e.pinned = 1');
  // 2.13 (BK11) : colonne indexée data_status (migration 019) quand les types demandés n'incluent pas les cartes (dont la
  // colonne n'est pas calculée) ; sinon l'expression d'avant
  if (f.status) {
    const types = f.type ? String(f.type).split(',').filter((t) => TYPES.includes(t)) : [];
    where.push(types.length && !types.includes('map') ? 'e.data_status = @status' : "json_extract(e.data, '$.status') = @status");
    p.status = String(f.status);
  }
  if (f.tag) { where.push("EXISTS (SELECT 1 FROM json_each(e.data, '$.tags') j WHERE j.value = @tag)"); p.tag = String(f.tag); }
  if (f.since) { where.push('e.updated_at > @since'); p.since = String(f.since); }
  if (f.trash) { where[1] = '(e.owner_id = @uid AND e.deleted_at IS NOT NULL)'; }
  if (f.q && String(f.q).trim()) {
    // 4.2 (contenu-bilingue) : ou la traduction de la page (titre ou texte, phrase exacte : l'index plein texte ne couvre
    // que l'original, sans migration ; pas les cartes)
    where.push(`(e.rowid IN (SELECT rowid FROM entries_fts WHERE entries_fts MATCH @q) OR (e.type <> 'map' AND json_valid(e.data) AND (json_extract(e.data, '$.trad.title') LIKE @qlike OR json_extract(e.data, '$.trad.body') LIKE @qlike)))`);
    p.q = ftsQuery(f.q); p.qlike = `%${String(f.q).trim().replace(/[%_\\]/g, '')}%`;
  }
  const limit = int(f.limit ?? 50, { min: 1, max: 500, name: 'limite' });
  const order = f.sort === 'title' ? 'e.title COLLATE NOCASE ASC, e.id' : f.sort === 'created' ? 'e.created_at DESC, e.id' : 'e.pinned DESC, e.updated_at DESC, e.id';
  // pagination par clé composée (l'ordre exact du tri, id compris) : aucune entrée sautée ni répétée, même quand
  // plusieurs partagent la même date ou sont épinglées. Ancien curseur (une simple date) toujours accepté.
  if (f.cursor) {
    const c = String(f.cursor).split('|');
    if (c.length === 3 && f.sort !== 'created' && f.sort !== 'title') {
      where.push('(e.pinned < @cp OR (e.pinned = @cp AND (e.updated_at < @cu OR (e.updated_at = @cu AND e.id > @ci))))');
      Object.assign(p, { cp: Number(c[0]) ? 1 : 0, cu: c[1], ci: c[2] });
    } else if (c.length === 2 && f.sort === 'created') {
      where.push('(e.created_at < @cc OR (e.created_at = @cc AND e.id > @ci))');
      Object.assign(p, { cc: c[0], ci: c[1] });
    } else { where.push('e.updated_at < @cursor'); p.cursor = String(f.cursor); }
  }
  const rows = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name,
      (SELECT COUNT(*) FROM comments c WHERE c.entry_id = e.id AND c.deleted_at IS NULL) AS comment_count,
      (SELECT MAX(c.created_at) FROM comments c WHERE c.entry_id = e.id AND c.deleted_at IS NULL) AS last_comment_at
      ${f.withVotes ? `, (SELECT COUNT(*) FROM votes v WHERE v.entry_id = e.id AND v.value > 0) AS votes_up,
      (SELECT COUNT(*) FROM votes v WHERE v.entry_id = e.id AND v.value < 0) AS votes_down,
      (SELECT v.value FROM votes v WHERE v.entry_id = e.id AND v.user_id = @uid) AS votes_mine` : ''}
    FROM entries e JOIN users u ON u.id = e.owner_id WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${limit + 1}`).all(p);
  const more = rows.length > limit; if (more) rows.pop();
  const lastRow = rows.at(-1);
  const next = !more || f.sort === 'title' || !lastRow ? null
    : f.sort === 'created' ? `${lastRow.created_at}|${lastRow.id}` : `${lastRow.pinned ? 1 : 0}|${lastRow.updated_at}|${lastRow.id}`;
  return { items: rows.map((r) => present(ctx, actor, r, { full: !!f.full })), next };
}
/** Requête FTS5 sûre : chaque mot devient un préfixe entre guillemets. */
export function ftsQuery(q, { any = false } = {}) {
  let words = String(q).normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
  if (any) { const long = words.filter((w) => w.length >= 3 && !STOP.has(w.toLowerCase())); if (long.length) words = long; }
  words = words.slice(0, any ? 12 : 8);
  if (!words.length) return '""';
  return words.map((w) => `"${w.replace(/"/g, '')}"*`).join(any ? ' OR ' : ' ');
}
const STOP = new Set(['les', 'des', 'une', 'est', 'que', 'qui', 'quoi', 'dans', 'pour', 'avec', 'sur', 'par', 'pas', 'plus', 'nous', 'vous', 'ils', 'elle', 'elles', 'son', 'sa', 'ses', 'leur', 'aux', 'du', 'the', 'and', 'what', 'who', 'where', 'when', 'how', 'with', 'from', 'this', 'that', 'est-ce', 'comment', 'quel', 'quelle', 'quels', 'quelles', 'avait', 'ont', 'été', 'nous', 'notre', 'parlé']);

// 4.2 (contenu-bilingue) : une ligne de lien porte la langue de l'original et le titre traduit (lecture dans la langue du lecteur)
const LIEN_TRAD = "CASE WHEN json_valid(e.data) THEN json_extract(e.data, '$.lang') END AS ol, CASE WHEN json_valid(e.data) THEN json_extract(e.data, '$.trad.lang') END AS tl, CASE WHEN json_valid(e.data) THEN json_extract(e.data, '$.trad.title') END AS tt";
function ligneLien({ ol, tl, tt, ...r }) {
  const tlv = LANGUES_CONTENU.includes(tl) ? tl : null;
  if (LANGUES_CONTENU.includes(ol)) r.lang = ol;
  else if (tlv) r.lang = autreLangue(tlv);
  if (tlv && typeof tt === 'string' && tt) r.trad = { lang: tlv, title: tt };
  return r;
}

/** Une entrée avec son contexte : liens, rétroliens, annotations privées, commentaires, révisions. */
export function get(ctx, actor, id, { withContext = true } = {}) {
  const row = rowById(ctx, id);
  assertReadEntry(ctx, actor, row);
  const out = present(ctx, actor, row);
  if (!withContext) return out;
  const p = { ...sqlParams(actor), cid: actor.campaignId, id };
  out.links = ctx.db.prepare(`SELECT e.id, e.type, e.title, l.kind, ${LIEN_TRAD} FROM entry_links l JOIN entries e ON e.id = l.to_id WHERE l.from_id = @id AND e.campaign_id = @cid AND ${entryReadableSql('e')}`).all(p).map(ligneLien);
  out.backlinks = ctx.db.prepare(`SELECT e.id, e.type, e.title, l.kind, ${LIEN_TRAD} FROM entry_links l JOIN entries e ON e.id = l.from_id WHERE l.to_id = @id AND e.campaign_id = @cid AND ${entryReadableSql('e')}`).all(p).map(ligneLien);
  out.children = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name FROM entries e JOIN users u ON u.id = e.owner_id WHERE e.parent_id = @id AND e.campaign_id = @cid AND ${entryReadableSql('e')} ORDER BY e.created_at`).all(p).map((r) => present(ctx, actor, r));
  out.comments = listComments(ctx, actor, id);
  out.commentCount = out.comments.length;
  out.lastCommentAt = out.comments.at(-1)?.createdAt || null;
  out.votes = voteSummary(ctx, actor, id);
  out.revisionCount = row.owner_id === actor.userId ? ctx.db.prepare('SELECT COUNT(*) n FROM entry_revisions WHERE entry_id = ?').get(id).n
    : ctx.db.prepare('SELECT visibility, acl FROM entry_revisions WHERE entry_id = ?').all(id).filter((r) => couldRead(actor, r.visibility, r.acl, row.owner_id, row)).length;
  return out;
}

function normalizeInput(ctx, actor, input, { creating, selfId = null }) {
  const out = {};
  if (creating || input.type !== undefined) out.type = oneOf(input.type, TYPES, { name: 'type' });
  if (creating || input.title !== undefined) out.title = str(input.title ?? '', { name: 'titre', max: 300 });
  if (input.body !== undefined) out.body = str(input.body, { name: 'texte', max: MAX_BODY, trim: false });
  if (input.data !== undefined) out.data = obj(input.data, { name: 'données' }) || {};
  if (input.visibility !== undefined) out.visibility = oneOf(input.visibility, VISIBILITIES, { name: 'visibilité' });
  if (input.collab !== undefined) out.collab = input.collab ? 1 : 0;
  if (input.pinned !== undefined) out.pinned = input.pinned ? 1 : 0;
  for (const [k, col] of [['parentId', 'parent_id'], ['sessionId', 'session_id'], ['characterId', 'character_id']]) {
    if (input[k] !== undefined) out[col] = input[k] || null;
  }
  // références : doivent appartenir à la campagne et être lisibles
  if (out.parent_id) {
    const pr = rowById(ctx, out.parent_id);
    if (!canReadEntry(ctx, actor, pr) || pr.deleted_at) throw bad('Élément parent introuvable.');
    // pas de boucle : le parent ne doit pas descendre de l'élément lui-même
    for (let cur = pr, depth = 0; cur && depth < 20; cur = cur.parent_id ? rowById(ctx, cur.parent_id) : null, depth++) {
      if (selfId && cur.id === selfId) throw bad('Un élément ne peut pas être son propre parent.');
    }
  }
  if (out.session_id) { const sr = rowById(ctx, out.session_id); if (!canReadEntry(ctx, actor, sr) || sr.type !== 'session') throw bad('Session introuvable.'); }
  if (out.character_id) {
    const c = ctx.db.prepare('SELECT campaign_id, owner_id FROM characters WHERE id = ?').get(out.character_id);
    if (!c || c.campaign_id !== actor.campaignId || (c.owner_id !== actor.userId && !actor.isGm)) throw bad('Personnage introuvable.');
  }
  return out;
}

/**
 * Une pièce de registre (collection_item) ne se range que dans un registre de son auteur, comme dans l'appli et le
 * connecteur (audit 2.0, B-3) : personne n'ajoute de pièces au registre d'un autre.
 */
function guardRegisterParent(ctx, actor, type, parentId) {
  if (type !== 'collection_item' || !parentId) return;
  const pr = rowById(ctx, parentId);
  if (pr && pr.type === 'collection' && pr.owner_id !== actor.userId) throw forbidden('Tu ne peux ajouter une entrée qu’à tes propres registres.');
}

/**
 * Création. Visibilité par défaut : privée (ou la préférence de l'utilisateur, passée par l'appelant).
 * `importe` (import « … HQ ») : data mise à niveau mais jamais refusée par son schéma (anciennes données d'une autre appli).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} input
 * @param {{ trusted?: boolean, importe?: boolean }} [options]
 */
export function create(ctx, actor, input, { trusted = false, importe = false } = {}) {
  assertCanCreate(actor);
  const v = normalizeInput(ctx, actor, input, { creating: true });
  assertTypeOn(ctx, actor.campaignId, v.type); // 2.6 (A14) : type d'un module éteint par le MJ
  // intermède (2.4, J1) : seulement par services/downtime.js (statut, coûts et journal tenus par le serveur)
  if (v.type === 'downtime' && !trusted) throw forbidden('Un intermède se déclare depuis l’écran Intermèdes.');
  // piège maison (2.5, M8) : seulement par services/dungeon.js (données validées par shared/traps.js, visibilité MJ)
  if (v.type === 'trap' && !trusted) throw forbidden('Un piège maison se crée depuis la carte (Salles et pièges).');
  // sondage éclair (2.8, J8) : seulement par services/polls.js (soirée en cours, durée, un seul ouvert à la fois)
  if (v.type === 'poll' && !trusted) throw forbidden('Un sondage se pose depuis la session en cours.');
  // note vocale (3.2, JO9) : seulement par services/notesvocales.js (son vérifié, fichier privé, session, partage au MJ)
  if (v.type === 'note' && v.data?.kind === 'voice' && !trusted && !importe) throw forbidden('Une note vocale s’enregistre pendant la session.');
  // plan de séance (2.9, M10) : seulement par services/scenes.js (scènes, fiches reliées et gestes validés par shared/scenes.js)
  if (v.type === 'plan' && !trusted) throw forbidden('Un plan de session se prépare depuis l’écran Scènes.');
  // ambiance sonore (2.9, M11) : seulement par services/ambiance.js (pistes validées, fichiers audio de la campagne, MJ)
  if (v.type === 'ambiance' && !trusted) throw forbidden('Une ambiance se crée depuis l’écran Ambiance (MJ).');
  // suivant ou mercenaire (2.9, M12) : seulement par services/followers.js (coût, payeur, moral tenus par le serveur)
  if (v.type === 'follower' && !trusted) throw forbidden('Un suivant s’engage depuis l’écran Suivants.');
  // part des suivants sur un butin (2.9, M12) : notée par services/followers.js à la fin d'une sortie
  if (v.type === 'loot' && v.data && typeof v.data === 'object' && !trusted) delete v.data.followers;
  if (v.type === 'loot' && v.data && typeof v.data === 'object') v.data = butinSansSecret(v.data);
  // préparatifs (2.4, J2) et trajet sur la carte de région (M5) d'une expédition : seulement par services/packing.js et
  // services/region.js ; MJ de la sortie et passation (2.6, M13) : seulement par services/gmteam.js
  if (v.type === 'expedition' && v.data && typeof v.data === 'object') { delete v.data.packing; delete v.data.route; for (const k of GM_KEYS) delete v.data[k]; }
  guardCreate(actor, v.type, v.data || {});
  guardTithe(ctx, actor, v.type, v.data, null);
  guardRegisterParent(ctx, actor, v.type, v.parent_id);
  if (v.type === 'map' && v.data) v.data = guardMapWrite(actor, { type: 'map', owner_id: actor.userId }, {}, v.data);
  // 3.1 (MJ5) : un repère ne mène qu'à une fiche ou une carte que son auteur lit (services/cartes.js guardPinWrite)
  if (v.type === 'pin' && v.data) v.data = guardPinWrite(ctx, actor, null, v.data);
  // 3.1 (MJ10) : énigme et morceaux d'un document tenus par services/morceaux.js (shared/morceaux.js garderSecret)
  if (v.type === 'handout' && v.data && !trusted && !importe) v.data = garderSecret(null, v.data);
  // bilan de la soirée : data.recapCard ne s'écrit que par services/recap.js (MJ), jamais à la création d'une entrée ;
  // soirée d'une sortie (2.6, M13) : data.expeditionId seulement par services/sessions.js start (vérifié là)
  if (v.type === 'session' && v.data && typeof v.data === 'object') { delete v.data.recapCard; if (!trusted) delete v.data.expeditionId; }
  // schéma de domaine du type (BK3) : anciennes valeurs libres reconnues, version des données, refus clair sinon
  v.data = donneesPretes(v.type, v.data || {}, { mode: importe ? 'import' : 'ecriture' });
  const t = now();
  const id = newId();
  const visibility = v.visibility || 'private';
  if (v.body) v.body = autoLink(ctx, actor, v.body, { groupOnly: visibility === 'group' });
  // 4.2 (contenu-bilingue) : la traduction ne vient que du champ `trad` (sauf import d'une archive)
  if (!importe && v.data && typeof v.data === 'object') delete v.data.trad;
  if (input.lang != null) v.data = { ...(v.data && typeof v.data === 'object' ? v.data : {}), lang: oneOf(input.lang, LANGUES_CONTENU, { name: 'langue' }) };
  if (input.trad !== undefined && input.trad !== null) v.data = poserTrad(ctx, actor, v.data, tradRecue(input.trad), v.title || '', v.body || '', { selfId: id, groupOnly: visibility === 'group' });
  if (visibility === 'gm' && actor.isGm && input.type !== 'question') { /* un MJ peut garder une note « MJ » partagée avec les autres MJ */ }
  const collab = v.collab ?? (visibility === 'group' && communeIci(ctx, actor.campaignId, v.type) ? 1 : 0);
  ctx.db.transaction(() => {
    ctx.db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, parent_id, session_id, character_id, pinned, version, created_at, updated_at, revealed_at)
      VALUES (@id, @cid, @uid, @type, @title, @body, @data, @vis, @collab, @parent, @sess, @char, @pinned, 1, @t, @t, @rev)`).run({
      id, cid: actor.campaignId, uid: actor.userId, type: v.type, title: v.title || '', body: v.body || '', data: toJson(v.data || {}),
      vis: visibility, collab, parent: v.parent_id || null, sess: v.session_id || null, char: v.character_id || null, pinned: v.pinned || 0, t,
      rev: visibility === 'group' ? t : null,
    });
    if (visibility === 'custom') setAcl(ctx, actor, id, input.acl || []);
    syncLinks(ctx, id, v.body || '', v.data);
    logActivity(ctx, actor, 'created', { entryId: id });
  })();
  const row = rowById(ctx, id);
  afterMapWrite(ctx, actor, row, parseJson(row.data));
  notify(ctx, row, 'created');
  if ((actor.isGm || peutCommeMj(ctx, actor, 'annonce')) && visibility === 'group' && input.announce) notifyMembers(ctx, actor.campaignId, 'revealed', { entryId: id, title: row.title, type: row.type }, { except: [actor.userId] });
  notifyMentions(ctx, actor, row, '');
  return present(ctx, actor, row);
}

/**
 * Mise à jour optimiste : ifVersion obligatoire pour éviter d'écraser le travail d'un autre.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {any} input
 * 3.1 (BK8) : `seance` (date ISO du début d'une séance d'écriture à plusieurs, services/coedition.js) : une seule
 * révision et une seule ligne d'activité par auteur et par séance (notées à son premier enregistrement).
 * @param {{ ifVersion?: number, seance?: string|null }} [options]
 */
export function update(ctx, actor, id, input, { ifVersion, seance = null } = {}) {
  const row = rowById(ctx, id);
  assertWriteEntry(ctx, actor, row);
  if (ifVersion != null && Number(ifVersion) !== row.version) throw conflict('Quelqu’un a modifié cet élément entre-temps. Recharge pour voir sa version.', { current: present(ctx, actor, row) });
  const v = normalizeInput(ctx, actor, input, { creating: false, selfId: id });
  // 4.2 (contenu-bilingue) : une data envoyée garde la traduction enregistrée (seul le champ `trad` la change)
  if (v.data && typeof v.data === 'object') {
    v.data = { ...v.data };
    delete v.data.trad;
    const garde = tradDe(parseJson(row.data));
    if (garde) v.data.trad = garde;
  }
  if (v.type && v.type !== row.type) assertTypeOn(ctx, actor.campaignId, v.type);
  if (v.parent_id !== undefined && v.parent_id !== row.parent_id) guardRegisterParent(ctx, actor, v.type || row.type, v.parent_id);
  if (v.body) v.body = autoLink(ctx, actor, v.body, { selfId: id, groupOnly: (v.visibility || row.visibility) === 'group' });
  // seul l'auteur change la visibilité, le type, le parent ou le statut collaboratif
  const ownerOnly = ['visibility', 'type', 'parent_id', 'collab'];
  if (row.owner_id !== actor.userId && ownerOnly.some((k) => v[k] !== undefined && v[k] !== row[k])) throw forbidden('Seul l’auteur peut changer la visibilité ou la nature de cet élément.');
  // boutique du marchand : tenue et modifiée par le MJ seul (prix et stock ; les achats passent par services/shops.js)
  // 4.0 (table-joueurs) : dans une campagne tenue par les joueurs, une boutique notée par un joueur (peutCommeMj 'boutique')
  if (!actor.isGm && !peutCommeMj(ctx, actor, 'boutique') && ((v.type === 'shop' && row.type !== 'shop') || (row.type === 'shop' && v.data !== undefined))) throw forbidden('Seul le MJ tient une boutique.');
  // intermède (2.4, J1) : données, nature et visibilité tenues par services/downtime.js ; le texte reste modifiable
  // préparatifs d'une expédition (2.4, J2) : tenus par services/packing.js. Les données envoyées gardent toujours ceux
  // du serveur (une copie client un peu ancienne, à l'inscription par exemple, ne les écrase pas)
  if (row.type === 'expedition' && v.data && typeof v.data === 'object') {
    const prevData = parseJson(row.data) || {};
    v.data = { ...v.data };
    // trajet (M5) : services/region.js ; MJ de la sortie et passation (2.6, M13) : services/gmteam.js
    for (const k of ['packing', 'route', ...GM_KEYS]) { if (prevData[k] === undefined) delete v.data[k]; else v.data[k] = prevData[k]; }
  }
  if ((v.type !== undefined && (v.type === 'downtime') !== (row.type === 'downtime')) || (row.type === 'downtime' && (v.data !== undefined || (v.visibility !== undefined && v.visibility !== row.visibility)))) throw forbidden('Un intermède se modifie depuis l’écran Intermèdes.');
  if ((v.type !== undefined && (v.type === 'trap') !== (row.type === 'trap')) || (row.type === 'trap' && (v.data !== undefined || (v.visibility !== undefined && v.visibility !== row.visibility)))) throw forbidden('Un piège maison se modifie depuis la carte (Salles et pièges).');
  // sondage éclair (2.8, J8) : question, réponses, durée et votes tenus par services/polls.js ; rien ne se modifie ici
  if (row.type === 'poll' || v.type === 'poll') throw forbidden('Un sondage ne se modifie pas : retire-le et pose-en un autre.');
  // document en morceaux et ses morceaux (3.1, MJ10) : restent des documents (l'énigme et les morceaux sont tenus par services/morceaux.js)
  if (row.type === 'handout' && v.type && v.type !== 'handout' && (parseJson(row.data)?.pieces || parseJson(row.data)?.piece)) throw forbidden('Un document en morceaux reste un document.');
  // note vocale (3.2, JO9) : son, fichier, nature et partage tenus par services/notesvocales.js ; le titre et le corps restent libres
  const voix = (d) => d && typeof d === 'object' && d.kind === 'voice';
  if (row.type === 'note' && voix(parseJson(row.data))) {
    if ((v.type !== undefined && v.type !== row.type) || (v.visibility !== undefined && v.visibility !== row.visibility)) throw forbidden('Une note vocale se partage depuis la session (Mes notes vocales).');
    if (v.data !== undefined) v.data = parseJson(row.data); // son et fichier gardés tels quels
  } else if (voix(v.data)) throw forbidden('Une note vocale s’enregistre pendant la session.');
  // plan de séance (2.9, M10) : titre, notes, visibilité (moi seul / tous les MJ) et scènes tenus par services/scenes.js
  if (row.type === 'plan' || v.type === 'plan') throw forbidden('Un plan de session se modifie depuis l’écran Scènes.');
  // ambiance sonore (2.9, M11) : nom et pistes tenus par services/ambiance.js
  if (row.type === 'ambiance' || v.type === 'ambiance') throw forbidden('Une ambiance se modifie depuis l’écran Ambiance (MJ).');
  // suivant (2.9, M12) : fiche, salaire, payeur et moral tenus par services/followers.js ; part des suivants d'un butin
  // gardée telle que ce service l'a notée (une copie client ne l'écrase ni ne l'invente)
  if ((v.type !== undefined && (v.type === 'follower') !== (row.type === 'follower')) || (row.type === 'follower' && (v.data !== undefined || (v.visibility !== undefined && v.visibility !== row.visibility)))) throw forbidden('Un suivant se modifie depuis l’écran Suivants.');
  if (row.type === 'loot' && v.data && typeof v.data === 'object') { const keep = (parseJson(row.data) || {}).followers; v.data = { ...v.data }; if (keep === undefined) delete v.data.followers; else v.data.followers = keep; }
  if ((v.type || row.type) === 'loot' && v.data && typeof v.data === 'object') v.data = butinSansSecret(v.data);
  // changement de nature (note → carte, → soirée…) : la data existante est relue comme une data neuve de la nouvelle
  // nature, avec ses garde-fous (un plateau ou un bilan glissé dans une note ne passe pas par un changement de type)
  const type = v.type || row.type;
  const retyped = type !== row.type;
  if (retyped && v.data === undefined && (type === 'map' || type === 'session')) v.data = parseJson(row.data);
  if (v.data !== undefined) v.data = retyped ? guardMapWrite(actor, { ...row, type }, {}, v.data) : guardMapWrite(actor, row, parseJson(row.data), v.data);
  if (v.data !== undefined && type === 'pin') v.data = guardPinWrite(ctx, actor, row.type === 'pin' ? parseJson(row.data) : null, v.data);
  if (v.data !== undefined && (type === 'handout' || row.type === 'handout')) v.data = garderSecret(row.type === 'handout' ? parseJson(row.data) : null, v.data);
  // bilan de la soirée : data.recapCard (lignes retirées, écran de table, publication) ne s'écrit que par services/recap.js ;
  // expédition de la soirée (2.6, M13) : data.expeditionId, posé au lancement seulement (droits du MJ invité)
  if (v.data !== undefined && type === 'session' && v.data && typeof v.data === 'object') {
    for (const k of ['recapCard', 'expeditionId']) {
      const keep = row.type === 'session' ? parseJson(row.data)[k] : undefined;
      if (keep === undefined) delete v.data[k]; else v.data[k] = keep;
    }
  }
  // 2.6 (M13) : le MJ invité tranche sur l'expédition qu'il mène comme un MJ (ses clés réservées restent gardées ci-dessus)
  if (v.data !== undefined && !actor.isGm && !(row.type === 'expedition' && leadsExpedition(actor, row.id))) guardData(actor, row, monterDonnees(row.type, parseJson(row.data)), v.data);
  if (v.data !== undefined) guardTithe(ctx, actor, type, v.data, parseJson(row.data));
  // schéma de domaine du type (BK3) : une valeur déjà enregistrée, même ancienne, n'est jamais refusée
  if (v.data !== undefined) v.data = donneesPretes(type, v.data, { avant: parseJson(row.data), anciennes: () => ctx.db.prepare('SELECT data FROM entry_revisions WHERE entry_id = ? ORDER BY id DESC LIMIT 50').all(id).map((r) => parseJson(r.data)) });
  const t = now();
  const next = { ...row, ...v, data: v.data !== undefined ? toJson(v.data) : row.data };
  // 2.11 : le résumé d'une soirée terminée (data.recap, lu par la Chronologie, le Livre, « Précédemment… » et les listes)
  // suit son corps quand on le corrige, d'où qu'on le corrige (Chronologie, page de l'entrée, connecteur Claude)
  if (type === 'session' && v.body !== undefined) {
    const d = parseJson(next.data) || {};
    if (typeof d.recap === 'string' && d.recap !== next.body) next.data = toJson({ ...d, recap: next.body });
  }
  // 4.2 (contenu-bilingue) : traduction posée ou retirée (champ `trad`) ; l'original n'en est jamais touché.
  // Une traduction dans la langue de l'original (data.lang changée ici) est refusée.
  // champ `lang` : langue de l'original déclarée (posée avant la traduction qui l'accompagne)
  const langChange = input.lang != null;
  if (langChange) next.data = toJson({ ...(parseJson(next.data) || {}), lang: oneOf(input.lang, LANGUES_CONTENU, { name: 'langue' }) });
  const tradChange = input.trad !== undefined;
  if (tradChange) next.data = toJson(poserTrad(ctx, actor, parseJson(next.data), tradRecue(input.trad), next.title, next.body, { selfId: id, groupOnly: next.visibility === 'group' }));
  else if (v.data !== undefined || langChange) {
    const d = parseJson(next.data) || {};
    if (tradDe(d) && d.lang === d.trad.lang) throw bad('La traduction doit être dans l’autre langue que l’original.', 'trad_same_lang', { field: 'lang' });
  }
  // séance d'écriture à plusieurs déjà commencée et révision de cet auteur notée : pas de nouvelle révision
  const dejaNote = !!seance && !!ctx.db.prepare('SELECT 1 FROM entry_revisions WHERE entry_id = ? AND created_at >= ? AND editor_id = ? LIMIT 1').get(id, String(seance), actor.userId);
  ctx.db.transaction(() => {
    if (!dejaNote) ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, actor.userId, row.title, row.body, row.data, row.visibility, row.visibility === 'custom' ? JSON.stringify(aclOf(ctx, id)) : null, t);
    // on garde 50 révisions par entrée
    ctx.db.prepare('DELETE FROM entry_revisions WHERE entry_id = ? AND id NOT IN (SELECT id FROM entry_revisions WHERE entry_id = ? ORDER BY id DESC LIMIT 50)').run(id, id);
    const revealed = row.visibility !== 'group' && next.visibility === 'group' ? t : row.revealed_at;
    ctx.db.prepare(`UPDATE entries SET type=@type, title=@title, body=@body, data=@data, visibility=@visibility, collab=@collab, parent_id=@parent_id, session_id=@session_id,
      character_id=@character_id, pinned=@pinned, version=version+1, updated_at=@t, revealed_at=@revealed WHERE id=@id`).run({ ...next, t, revealed, id });
    if (v.visibility === 'custom' || (next.visibility === 'custom' && input.acl)) setAcl(ctx, actor, id, input.acl || []);
    if (v.visibility && v.visibility !== 'custom') ctx.db.prepare('DELETE FROM entry_acl WHERE entry_id = ?').run(id);
    if (v.body !== undefined || tradChange) syncLinks(ctx, id, next.body, parseJson(next.data));
    const verb = v.visibility && v.visibility !== row.visibility ? (v.visibility === 'group' ? 'published' : 'visibility') : 'updated';
    if (!dejaNote) logActivity(ctx, actor, verb, { entryId: id });
  })();
  const after = rowById(ctx, id);
  if (v.data !== undefined) afterMapWrite(ctx, actor, after, parseJson(after.data), { announce: !!input.announce && row.visibility === 'group' });
  notify(ctx, after, 'updated', row);
  // révélation du MJ : tout le monde est prévenu
  if (actor.isGm && row.visibility !== 'group' && after.visibility === 'group') {
    notifyMembers(ctx, actor.campaignId, 'revealed', { entryId: id, title: after.title, type: after.type }, { except: [actor.userId] });
  }
  if (v.body !== undefined) notifyMentions(ctx, actor, after, row.body);
  // expédition validée : les inscrits sont prévenus
  if (row.type === 'expedition' && v.data && v.data.status === 'scheduled' && parseJson(row.data).status !== 'scheduled') {
    const ids = new Set([row.owner_id, ...(v.data.signups || []).map((x) => x.userId)].filter(Boolean));
    for (const uid of ids) if (uid !== actor.userId) notifyUser(ctx, uid, actor.campaignId, 'expedition', { entryId: id, title: after.title });
  }
  if (row.type === 'expedition' && v.data) notifySignupsToLead(ctx, actor, row, after);
  return present(ctx, actor, after);
}

/**
 * 2.6 (M13) : le MJ qui mène la sortie (data.gm actif : MJ de la campagne, ou MJ invité dans sa période) est prévenu
 * des inscriptions et désinscriptions faites par les autres (avis « exp_gm »). Sans MJ désigné : rien de neuf.
 */
function notifySignupsToLead(ctx, actor, row, after) {
  const d = parseJson(after.data);
  if (after.visibility !== 'group' || !['proposed', 'scheduled'].includes(d.status || 'proposed')) return;
  const settings = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(after.campaign_id)?.settings);
  const roleOf = (uid) => ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(after.campaign_id, uid)?.role || null;
  const lead = activeLead(d, localToday(tzOf(settings)), roleOf);
  if (!lead) return;
  const { added, removed } = signupDiff(parseJson(row.data).signups, d.signups);
  const name = (uid) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid)?.display_name || '?';
  for (const [list, action] of [[added, 'signup'], [removed, 'signoff']]) {
    for (const uid of list) if (uid !== lead) notifyUser(ctx, lead, after.campaign_id, 'exp_gm', { entryId: after.id, title: after.title, action, by: name(uid) });
  }
}

/** @identifiant dans le texte : prévient la personne mentionnée si elle peut lire l'élément (une seule fois). */
function notifyMentions(ctx, actor, row, previousBody = '') {
  const names = (s) => new Set([...String(s || '').matchAll(/(^|[\s(])@([a-zA-Z0-9._-]{3,32})\b/g)].map((m) => m[2].toLowerCase()));
  const now_ = names(row.body), before = names(previousBody);
  for (const n of now_) {
    if (before.has(n)) continue;
    const u = ctx.db.prepare('SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id AND m.campaign_id = ? WHERE u.username = ?').get(actor.campaignId, n);
    if (!u || u.id === actor.userId) continue;
    const role = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(actor.campaignId, u.id).role;
    if (canReadEntry(ctx, { userId: u.id, campaignId: actor.campaignId, role, isGm: role === 'gm' }, row)) notifyUser(ctx, u.id, actor.campaignId, 'mention', { entryId: row.id, title: row.title, by: actor.user.displayName });
  }
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/**
 * Décisions réservées au MJ et réponses personnelles, vérifiées côté serveur (pas seulement dans l'interface) :
 * verdict d'une rumeur/théorie, validation d'une expédition, statut d'une session, créneau choisi ;
 * sur la page d'un autre, chacun ne modifie que SA réponse (disponibilités) ou SON inscription (expédition) ;
 * une dette ne se solde que par l'un des deux joueurs concernés.
 */
/**
 * À la création, les mêmes décisions réservées au MJ qu'à la modification : un joueur ne crée pas une expédition
 * déjà « prévue » ou validée (ni avec d'autres inscrits que lui), ni une rumeur ou théorie déjà tranchée.
 */
/**
 * 2.6 (A14) : dîme de la guilde éteinte par le MJ : pas de NOUVELLE dîme sur un butin (celle d'un butin plus ancien,
 * déjà enregistrée, reste telle quelle et revient avec le module).
 */
/**
 * 3.2 (VP27) : objet non identifié d'un butin (`items[].unknown`) : son nom est l'apparence écrite par le MJ ; ni rareté,
 * ni règle liée, ni fiche n'en sont gardées (elles trahiraient l'objet à qui lit le butin), quel que soit le client.
 */
export function butinSansSecret(data) {
  if (!Array.isArray(data.items) || !data.items.some((it) => it && it.unknown)) return data;
  const SECRETS = ['rarity', 'srd', 'entryId', 'srdName'];
  return { ...data, items: data.items.map((it) => (it && it.unknown ? Object.fromEntries(Object.entries(it).filter(([k]) => !SECRETS.includes(k))) : it)) };
}
function guardTithe(ctx, actor, type, data, prev) {
  if (type !== 'loot' || !data || typeof data !== 'object') return;
  const t = Number(data.tithe);
  if (!(t > 0) || (prev && Number(prev.tithe) === t)) return;
  assertModule(ctx, actor, 'dime');
}
function guardCreate(actor, type, data) {
  if (actor.isGm) return;
  const gmOnly = () => { throw forbidden('Seul le MJ peut trancher.'); };
  if (type === 'expedition') {
    if (data.gmApproved) gmOnly();
    if (data.status !== undefined && data.status !== null && !['proposed', 'cancelled'].includes(data.status)) gmOnly();
    if ((Array.isArray(data.signups) ? data.signups : []).some((x) => x && x.userId !== actor.userId)) throw forbidden('Tu ne peux inscrire que toi-même.');
  }
  // 4.0 (table-joueurs) : acteur de actorFor (tenue connue) : rumeurs tranchées et boutiques notées par les joueurs
  if ((type === 'rumor' || type === 'theory') && data.status !== undefined && data.status !== null && data.status !== 'open' && !peutCommeMj(null, actor, 'rumeur')) gmOnly();
  if (type === 'shop' && !peutCommeMj(null, actor, 'boutique')) throw forbidden('Seul le MJ ouvre une boutique.');
}

function guardData(actor, row, before, after) {
  const uid = actor.userId;
  const isOwner = row.owner_id === uid;
  const gmOnly = () => { throw forbidden('Seul le MJ peut trancher.'); };
  const onlyKeys = (allowed) => {
    for (const k of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) if (k !== CLE_VERSION && !allowed.includes(k) && !same(before[k], after[k])) throw forbidden('Tu ne peux modifier que ta propre réponse.');
  };
  switch (row.type) {
    case 'rumor': case 'theory':
      if (!same(before.status ?? 'open', after.status ?? 'open') && !peutCommeMj(null, actor, 'rumeur')) gmOnly();
      break;
    case 'expedition': {
      if (!same(before.gmApproved, after.gmApproved)) gmOnly();
      if (!same(before.status, after.status) && !(isOwner && ['proposed', 'cancelled'].includes(after.status))) gmOnly();
      if (!isOwner) {
        onlyKeys(['signups']);
        const mineOf = (list) => (Array.isArray(list) ? list : []).filter((x) => x && x.userId !== uid);
        if (!same(mineOf(before.signups), mineOf(after.signups))) throw forbidden('Tu ne peux modifier que ta propre réponse.');
      }
      break;
    }
    case 'calendar':
      if (!isOwner) {
        onlyKeys(['answers']);
        const others = (a) => Object.fromEntries(Object.entries(a || {}).filter(([k]) => k !== uid).sort());
        if (!same(others(before.answers), others(after.answers))) throw forbidden('Tu ne peux modifier que ta propre réponse.');
      }
      break;
    case 'session':
      if (!isOwner && !same(before.status, after.status)) gmOnly();
      break;
    case 'debt':
      if (!same(before.settled, after.settled) && !isOwner && ![before.from, before.to].includes(uid)) throw forbidden('Seul l’un des deux joueurs concernés solde une dette.');
      break;
    default:
  }
}

/**
 * Publier / dépublier / partager : raccourci de update pour la visibilité.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {string} visibility
 * @param {any} [acl]
 * @param {{ collab?: boolean }} [options]
 */
export function setVisibility(ctx, actor, id, visibility, acl, { collab } = {}) {
  const row = rowById(ctx, id);
  assertReadEntry(ctx, actor, row);
  if (row.owner_id !== actor.userId) throw forbidden('Seul l’auteur peut changer la visibilité.');
  const patch = { visibility, acl };
  // une page déjà partagée garde son choix (sauf une fiche du wiki, toujours commune) ; à la publication, la règle par défaut
  if (visibility === 'group') patch.collab = collab ?? (WIKI_TYPES.has(row.type) || (row.visibility !== 'group' && communeIci(ctx, row.campaign_id, row.type)) ? 1 : row.collab);
  const out = update(ctx, actor, id, patch, {});
  // document révélé ou carte : le fichier attaché suit la visibilité de l'entrée (révélation en un seul geste)
  // le portrait d'une fiche suit aussi sa publication (jamais l'inverse : dépublier ne cache pas une image déjà vue)
  const d = parseJson(row.data);
  const vis = visibility === 'group' ? 'group' : visibility === 'gm' ? 'gm' : 'private';
  const setAsset = (aid, v) => aid && ctx.db.prepare('UPDATE assets SET visibility = ? WHERE id = ? AND campaign_id = ? AND owner_id = ?').run(v, String(aid), actor.campaignId, actor.userId);
  if (['handout', 'map'].includes(row.type)) setAsset(row.type === 'map' ? mapPublicAsset(d) : d.assetId || d.image, vis);
  if (d.portrait && visibility === 'group') setAsset(d.portrait, 'group');
  return out;
}

/**
 * Le MJ classe une question qu'on lui a posée (« Au MJ ») sans pouvoir modifier le texte du joueur.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ resolved?: boolean, answer?: string }} [options]
 */
export function gmResolve(ctx, actor, id, { resolved = true, answer } = {}) {
  const row = rowById(ctx, id);
  assertReadEntry(ctx, actor, row);
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  if (row.type !== 'question') throw bad('Type inconnu.');
  const d = parseJson(row.data);
  d.resolved = !!resolved;
  if (answer !== undefined) d.answer = str(answer || '', { name: 'texte', max: 20000, trim: false });
  d.resolvedBy = actor.userId; d.resolvedAt = now();
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(d), now(), id);
  const after = rowById(ctx, id);
  notify(ctx, after, 'updated');
  if (row.owner_id !== actor.userId) notifyUser(ctx, row.owner_id, actor.campaignId, 'gm_answer', { entryId: id, title: row.title, by: actor.user.displayName });
  return present(ctx, actor, after);
}

/** Lecteurs « custom » d'une entrée au moment présent (instantané pour révisions et commentaires). */
function aclOf(ctx, id) { return ctx.db.prepare('SELECT user_id FROM entry_acl WHERE entry_id = ?').all(id).map((r) => r.user_id); }
/** Un lecteur pouvait-il lire l'élément avec cette visibilité et cette liste de lecteurs ? (row : l'entrée, pour la
 * portée d'un MJ invité, 2.6 M13 : une entrée « gm » rattachée à l'expédition qu'il mène) */
function couldRead(actor, vis, aclJson, ownerId, row = null) {
  if (ownerId === actor.userId) return true;
  if (vis === 'group') return true;
  if (vis === 'gm') return !!actor.isGm || inGuestScope(actor, row);
  if (vis === 'custom') { try { return (JSON.parse(aclJson || '[]') || []).includes(actor.userId); } catch { return false; } }
  return false;
}

function setAcl(ctx, actor, id, acl) {
  const members = new Set(ctx.db.prepare('SELECT user_id FROM memberships WHERE campaign_id = ?').all(actor.campaignId).map((r) => r.user_id));
  const list = [...new Set((Array.isArray(acl) ? acl : []).map(String))].filter((u) => members.has(u) && u !== actor.userId);
  ctx.db.prepare('DELETE FROM entry_acl WHERE entry_id = ?').run(id);
  const ins = ctx.db.prepare('INSERT INTO entry_acl (entry_id, user_id) VALUES (?, ?)');
  for (const u of list) ins.run(id, u);
}

function syncLinks(ctx, id, body, data = null) {
  ctx.db.prepare("DELETE FROM entry_links WHERE from_id = ? AND kind = 'mention'").run(id);
  // 4.2 (contenu-bilingue) : les liens du texte traduit comptent comme ceux de l'original
  const texte = `${String(body)}\n${String(tradDe(data)?.body ?? '')}`;
  const ids = new Set([...texte.matchAll(LINK_RE)].map((m) => m[1]).filter((x) => x !== id));
  const ins = ctx.db.prepare("INSERT OR IGNORE INTO entry_links (from_id, to_id, kind) SELECT ?, id, 'mention' FROM entries WHERE id = ?");
  for (const t of ids) ins.run(id, t);
}

/** Lien explicite (ex. quête ↔ PNJ) posé depuis l'interface. */
export function link(ctx, actor, fromId, toId, kind = 'related') {
  toId = String(toId ?? ''); // revue serveur (2.10) : « to » venu du corps (un objet donnait une erreur 500)
  const a = rowById(ctx, fromId), b = rowById(ctx, toId);
  assertWriteEntry(ctx, actor, a); assertReadEntry(ctx, actor, b);
  ctx.db.prepare('INSERT OR IGNORE INTO entry_links (from_id, to_id, kind) VALUES (?, ?, ?)').run(fromId, toId, str(kind, { max: 40 }));
  notify(ctx, a, 'updated');
  return { ok: true };
}
export function unlink(ctx, actor, fromId, toId, kind = 'related') {
  kind = String(kind); // « ?kind=a&kind=b » arrive en liste
  const a = rowById(ctx, fromId);
  assertWriteEntry(ctx, actor, a);
  ctx.db.prepare('DELETE FROM entry_links WHERE from_id = ? AND to_id = ? AND kind = ?').run(fromId, toId, kind);
  notify(ctx, a, 'updated');
  return { ok: true };
}

/** Corbeille : suppression douce, restauration, purge (auteur ; le MJ peut masquer une entrée « group »). */
export function remove(ctx, actor, id) {
  const row = rowById(ctx, id);
  assertReadEntry(ctx, actor, row);
  const isOwner = row.owner_id === actor.userId;
  if (!isOwner && !(actor.isGm && row.visibility === 'group')) throw forbidden('Seul l’auteur peut supprimer cet élément.');
  const t = now();
  ctx.db.prepare('UPDATE entries SET deleted_at = ?, deleted_by = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(t, actor.userId, t, id);
  logActivity(ctx, actor, 'deleted', { entryId: id });
  notify(ctx, { ...row, deleted_at: t }, 'deleted', row);
  return { ok: true };
}
export function restore(ctx, actor, id) {
  const row = rowById(ctx, id);
  if (!row || row.campaign_id !== actor.campaignId || row.owner_id !== actor.userId || !row.deleted_at) throw notFound('Élément introuvable dans ta corbeille.');
  // masqué par le MJ : l'auteur ne peut pas le remettre seul dans la base commune (il redevient privé)
  const hiddenByGm = row.deleted_by && row.deleted_by !== row.owner_id;
  const t = now();
  ctx.db.prepare(`UPDATE entries SET deleted_at = NULL, deleted_by = NULL, ${hiddenByGm ? "visibility = 'private', collab = 0," : ''} updated_at = ?, version = version + 1 WHERE id = ?`).run(t, id);
  if (hiddenByGm) ctx.db.prepare('DELETE FROM entry_acl WHERE entry_id = ?').run(id);
  // 3.1 (MJ10) : les morceaux d'un document, partis avec lui à la corbeille (services/morceaux.js retirer), reviennent avec lui
  if (row.type === 'handout' && parseJson(row.data)?.pieces) ctx.db.prepare(`UPDATE entries SET deleted_at = NULL, deleted_by = NULL, ${hiddenByGm ? "visibility = 'gm'," : ''} updated_at = ?, version = version + 1 WHERE parent_id = ? AND type = 'handout' AND deleted_at = ? AND owner_id = ?`).run(t, id, row.deleted_at, row.owner_id);
  const after = rowById(ctx, id);
  notify(ctx, after, 'created');
  return present(ctx, actor, after);
}
export function purge(ctx, actor, id) {
  const row = rowById(ctx, id);
  if (!row || row.campaign_id !== actor.campaignId || row.owner_id !== actor.userId || !row.deleted_at) throw notFound('Élément introuvable dans ta corbeille.');
  // les éléments des autres rattachés à celui-ci (témoignages, notes privées) ne disparaissent pas avec lui
  ctx.db.transaction(() => {
    // toute la descendance (pas seulement les enfants directs) : ce qui appartient à d'autres est détaché, jamais effacé
    ctx.db.prepare(`WITH RECURSIVE d(id) AS (SELECT id FROM entries WHERE parent_id = @id UNION SELECT e.id FROM entries e JOIN d ON e.parent_id = d.id)
      UPDATE entries SET parent_id = NULL WHERE id IN (SELECT id FROM d) AND owner_id <> @uid`).run({ id, uid: actor.userId });
    ctx.db.prepare('DELETE FROM entries WHERE id = ?').run(id);
  })();
  return { ok: true };
}

export function revisions(ctx, actor, id) {
  const row = rowById(ctx, id);
  assertReadEntry(ctx, actor, row);
  // une ancienne version n'est montrée qu'à qui pouvait la lire à l'époque (visibilité et lecteurs d'alors)
  return ctx.db.prepare('SELECT r.id, r.editor_id AS editorId, u.display_name AS editorName, r.title, r.body, r.data, r.visibility, r.acl, r.created_at AS createdAt FROM entry_revisions r LEFT JOIN users u ON u.id = r.editor_id WHERE r.entry_id = ? ORDER BY r.id DESC LIMIT 50')
    .all(id).filter((r) => couldRead(actor, r.visibility, r.acl, row.owner_id, row))
    .map(({ acl: _acl, ...r }) => ({ ...r, data: projectEntryData(actor, row, sansTrad(sansVersion(monterDonnees(row.type, parseJson(r.data)))), ctx) }));
}

// ---- commentaires et votes ----
export function listComments(ctx, actor, entryId) {
  const er = ctx.db.prepare('SELECT id, owner_id, parent_id FROM entries WHERE id = ?').get(entryId);
  const owner = er?.owner_id;
  // un commentaire n'est montré qu'à qui pouvait lire l'élément quand il a été écrit (élargir les lecteurs ne dévoile pas le passé)
  return ctx.db.prepare('SELECT c.id, c.author_id AS authorId, u.display_name AS authorName, c.body, c.created_at AS createdAt, c.updated_at AS updatedAt, c.vis, c.acl FROM comments c JOIN users u ON u.id = c.author_id WHERE c.entry_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at').all(entryId)
    .filter((c) => !c.vis || c.authorId === actor.userId || couldRead(actor, c.vis, c.acl, owner, er))
    .map(({ vis: _v, acl: _a, ...c }) => ({ ...c, mine: c.authorId === actor.userId }));
}
export function addComment(ctx, actor, entryId, body) {
  const row = rowById(ctx, entryId);
  assertReadEntry(ctx, actor, row);
  if (actor.role === 'guest') throw forbidden('Un invité ne peut pas commenter.');
  const id = newId();
  ctx.db.prepare('INSERT INTO comments (id, entry_id, author_id, body, created_at, vis, acl) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, entryId, actor.userId, str(body, { name: 'commentaire', min: 1, max: 5000 }), now(), row.visibility, row.visibility === 'custom' ? JSON.stringify([row.owner_id, ...aclOf(ctx, entryId)]) : null);
  logActivity(ctx, actor, 'commented', { entryId });
  notify(ctx, row, 'updated');
  if (row.owner_id !== actor.userId) {
    const kind = actor.isGm && row.type === 'question' ? 'gm_answer' : 'comment';
    notifyUser(ctx, row.owner_id, actor.campaignId, kind, { entryId, title: row.title, by: actor.user.displayName });
  }
  return listComments(ctx, actor, entryId).find((c) => c.id === id);
}
export function deleteComment(ctx, actor, commentId) {
  const c = ctx.db.prepare('SELECT c.*, e.campaign_id FROM comments c JOIN entries e ON e.id = c.entry_id WHERE c.id = ?').get(commentId);
  if (!c || c.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, rowById(ctx, c.entry_id))) throw notFound('Commentaire introuvable.');
  if (c.author_id !== actor.userId && !actor.isGm) throw forbidden('Seul l’auteur peut supprimer ce commentaire.');
  ctx.db.prepare('UPDATE comments SET deleted_at = ? WHERE id = ?').run(now(), commentId);
  notify(ctx, rowById(ctx, c.entry_id), 'updated');
  return { ok: true };
}
export function vote(ctx, actor, entryId, value) {
  const row = rowById(ctx, entryId);
  assertReadEntry(ctx, actor, row);
  if (actor.role === 'guest') throw forbidden('Un invité ne peut pas voter.');
  // sondage éclair (2.8, J8) : le vote passe par services/polls.js (numéro de la réponse, sondage ouvert)
  if (row.type === 'poll') throw bad('Un sondage se vote depuis la session en cours.');
  const v = int(value, { min: -1, max: 1, name: 'vote' });
  if (v === 0) ctx.db.prepare('DELETE FROM votes WHERE entry_id = ? AND user_id = ?').run(entryId, actor.userId);
  else ctx.db.prepare('INSERT INTO votes (entry_id, user_id, value, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(entry_id, user_id) DO UPDATE SET value = excluded.value').run(entryId, actor.userId, v, now());
  notify(ctx, row, 'updated');
  return voteSummary(ctx, actor, entryId);
}
function voteSummary(ctx, actor, entryId) {
  const r = ctx.db.prepare('SELECT COALESCE(SUM(CASE WHEN value > 0 THEN 1 ELSE 0 END), 0) up, COALESCE(SUM(CASE WHEN value < 0 THEN 1 ELSE 0 END), 0) down FROM votes WHERE entry_id = ?').get(entryId);
  const mine = ctx.db.prepare('SELECT value FROM votes WHERE entry_id = ? AND user_id = ?').get(entryId, actor.userId)?.value || 0;
  return { up: r.up, down: r.down, mine };
}

/**
 * Temps réel : avertit ceux qui peuvent lire l'entrée (et ceux qui la lisaient avant un changement de visibilité).
 * 2.13 (BK1) : chacun reçoit aussi l'entrée telle qu'il peut la lire (`item` : la ligne d'une liste complète, comme
 * GET …/entries?full=1), relue dans la base au moment de l'envoi ; `gone` pour qui la lisait et ne la lit plus ; `rel` :
 * les fiches lisibles par lui dont le détail la montre (parent, liens) ; l'écran de table : l'avis seul.
 */
export function notify(ctx, row, action, before) {
  if (!ctx.hub || !row) return;
  const payload = { kind: 'entry', id: row.id, type: row.type, action };
  /** @type {{ cur: any, rel: any[] }|null} */
  let shared = null;
  const once = () => shared || (shared = rtShared(ctx, row, before));
  ctx.hub.publish(row.campaign_id, payload, (a) => canReadEntry(ctx, a, row) || (before && canReadEntry(ctx, a, before)) || (action === 'deleted' && a.userId === row.owner_id),
    { project: (a) => rtView(ctx, a, once(), action) });
}
/** État relu une fois pour tous les destinataires : la ligne actuelle (avec les colonnes d'une liste) et les fiches liées. */
function rtShared(ctx, row, before) {
  const cur = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name,
      (SELECT COUNT(*) FROM comments c WHERE c.entry_id = e.id AND c.deleted_at IS NULL) AS comment_count,
      (SELECT MAX(c.created_at) FROM comments c WHERE c.entry_id = e.id AND c.deleted_at IS NULL) AS last_comment_at
    FROM entries e JOIN users u ON u.id = e.owner_id WHERE e.id = ?`).get(row.id) || null;
  const ids = new Set([cur?.parent_id, row.parent_id, before?.parent_id].filter(Boolean));
  for (const l of ctx.db.prepare('SELECT from_id, to_id FROM entry_links WHERE from_id = ? OR to_id = ? LIMIT 50').all(row.id, row.id)) ids.add(l.from_id === row.id ? l.to_id : l.from_id);
  ids.delete(row.id);
  const rel = ids.size ? ctx.db.prepare(`SELECT * FROM entries WHERE id IN (${[...ids].map(() => '?').join(',')}) AND campaign_id = ?`).all(...ids, row.campaign_id) : [];
  return { cur, rel };
}
/** Champs propres à un destinataire (même chemin que la lecture : assertReadEntry, présentation selon l'acteur). */
function rtView(ctx, a, { cur, rel }, action) {
  if (a.display || action === 'deleted' || !cur || cur.deleted_at) return null;
  try { assertReadEntry(ctx, a, cur); } catch { return { gone: true }; }
  const ids = rel.filter((r) => canReadEntry(ctx, a, r)).map((r) => r.id);
  return { item: present(ctx, a, cur, { full: true }), ...(ids.length ? { rel: ids } : {}) };
}
