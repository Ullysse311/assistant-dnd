// Aide intégrée : les guides de docs/*.md (source unique, lus tels quels et découpés au premier appel, relus s'ils
// changent), filtrés selon le compte (guide du MJ : MJ ou administrateur ; déploiement : administrateur), les
// nouveautés de la version en service (journal des versions), le journal de toutes les versions (2.10) et les
// « Premiers pas » comptés en SQL.
// Logique pure partagée avec le client : shared/help.js.
import fs from 'node:fs';
import path from 'node:path';
import {
  GUIDES, CHANGELOG_FILES, canReadGuide, parseGuide, releaseNotes, firstSteps, guideById, newsFor, newsRolesOf, parseChangelog,
  changelogVersions, mergeChangelogs, pageVersions, searchChangelog, isVersion, newerVersion,
} from '../../shared/help.js';
import { forbidden, notFound } from '../lib/errors.js';

const cache = new Map(); // chemin → { mtimeMs, size, value }

/** Lit un fichier de docs/ et le transforme (mis en cache tant que le fichier ne change pas). null s'il n'existe pas. */
function readDoc(ctx, file, transform) {
  const p = path.join(ctx.config.root, 'docs', file);
  let st;
  try { st = fs.statSync(p); } catch { return null; }
  const key = `${p}|${transform.name}`;
  const hit = cache.get(key);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value;
  const value = transform(fs.readFileSync(p, 'utf8'));
  cache.set(key, { mtimeMs: st.mtimeMs, size: st.size, value });
  return value;
}
const raw = (s) => s;
const parsed = (s) => parseGuide(s);

/** Adresse publique du serveur substituée dans les guides (« https://<adresse-du-grimoire> »). */
export const withBaseUrl = (ctx, s) => String(s).replace(/https:\/\/<(?:adresse-du-grimoire|grimoire-address|your-grimoire[a-z-]*)>/g, ctx.config.baseUrl);

/** Le compte mène-t-il au moins une campagne ? */
export function isGmAnywhere(ctx, userId) {
  return !!ctx.db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND role = 'gm' LIMIT 1").get(userId);
}
/** Ce que le compte peut lire : { isAdmin, isGm }. */
export const whoOf = (ctx, user) => ({ isAdmin: !!user?.isAdmin, isGm: !!user && isGmAnywhere(ctx, user.id) });
/** Langue demandée (?lang=fr|en), sinon celle du compte. */
export const langFor = (user, q) => (q === 'en' || (q !== 'fr' && user?.lang === 'en') ? 'en' : 'fr');

/** Guide brut (GET /api/docs/:name) : { name, lang, markdown } ; refuse un guide que le compte ne peut pas lire. */
export function rawGuide(ctx, user, name, lang) {
  const g = guideById(name);
  if (!g) throw notFound('Guide introuvable.');
  if (!canReadGuide(name, whoOf(ctx, user))) throw forbidden(g.audience === 'admin' ? 'Réservé à l’administrateur.' : 'Réservé au MJ.');
  for (const l of [lang, 'fr']) {
    const md = readDoc(ctx, g.files[l], raw);
    if (md != null) return { name, lang: l, markdown: withBaseUrl(ctx, md) };
  }
  throw notFound('Guide introuvable.');
}

/**
 * Index du centre d'aide pour ce compte (GET /api/help) : guides lisibles découpés en sections, dans la langue
 * demandée (version française si la traduction manque, signalée par lang), et nouveautés de la version en service.
 */
export function helpIndex(ctx, user, lang) {
  const who = whoOf(ctx, user);
  const guides = [];
  for (const g of GUIDES) {
    if (!canReadGuide(g.id, who)) continue;
    let doc = null; let l = lang;
    for (const cand of [lang, 'fr']) { doc = readDoc(ctx, g.files[cand], parsed); if (doc) { l = cand; break; } }
    if (!doc) continue;
    guides.push({ id: g.id, lang: l, title: doc.title, intro: withBaseUrl(ctx, doc.intro), sections: doc.sections.map((s) => ({ ...s, md: withBaseUrl(ctx, s.md) })) });
  }
  let news = null;
  for (const cand of [lang, 'fr']) {
    const md = readDoc(ctx, CHANGELOG_FILES[cand], raw);
    if (md == null) continue;
    const rel = releaseNotes(md, ctx.version);
    if (rel) { news = { ...rel, lang: cand }; break; }
  }
  return { lang, version: ctx.version, who, guides, news };
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;
/** Rôles du compte pour les nouveautés (2.7, A7) : MJ ou joueur dans une campagne non archivée, administrateur. */
export function newsRoles(ctx, user) {
  const roles = ctx.db.prepare('SELECT DISTINCT m.role FROM memberships m JOIN campaigns c ON c.id = m.campaign_id WHERE m.user_id = ? AND c.archived_at IS NULL').all(user.id).map((r) => r.role);
  return newsRolesOf({ isAdmin: !!user.isAdmin, isGm: roles.includes('gm'), isPlayer: roles.includes('player') });
}
/**
 * Nouveautés pour ce compte depuis la dernière version vue (GET /api/help/news, 2.7, A7) : since (?since=) sinon la
 * préférence seenVersion du compte (?since= vide : la version en service seule) ; puces du journal gardées pour ses rôles (shared/help.js newsFor). Le journal
 * anglais qui n'a pas la version en service cède la place au français (comme l'index de l'aide).
 * Rend { version, roles, news } (news null : rien de neuf, ou version absente du journal).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {string} lang
 * @param {{ since?: string }} [options]
 */
export function roleNews(ctx, user, lang, { since } = {}) {
  // since absent : préférence du compte ; vide (ou illisible) : la version en service seule (Aide → Quoi de neuf)
  const pref = String(user?.prefs?.seenVersion || '');
  const seen = since === undefined || since === null ? (VERSION_RE.test(pref) ? pref : null) : VERSION_RE.test(String(since)) ? String(since) : null;
  const roles = newsRoles(ctx, user);
  for (const cand of [lang, 'fr']) {
    const md = readDoc(ctx, CHANGELOG_FILES[cand], raw);
    if (md == null || !parseChangelog(md).some((r) => r.version === ctx.version)) continue;
    const news = newsFor(md, { version: ctx.version, since: seen, roles });
    return { version: ctx.version, roles, news: news ? { ...news, lang: cand } : null };
  }
  return { version: ctx.version, roles, news: null };
}

// ------------------------------------------------------------ journal de toutes les versions (2.10)
// découpé une fois par fichier (cache de readDoc, invalidé quand le fichier change) ; fusion des deux langues gardée
// tant que ni l'un ni l'autre ne change
function journal(s) { return changelogVersions(s); }
const merged = new WeakMap(); // versions de la langue demandée → { other, version, list }
function journalFor(ctx, lang) {
  const otherLang = lang === 'en' ? 'fr' : 'en';
  const main = readDoc(ctx, CHANGELOG_FILES[lang], journal) || [];
  const other = readDoc(ctx, CHANGELOG_FILES[otherLang], journal) || [];
  const hit = merged.get(main);
  if (hit && hit.other === other && hit.version === ctx.version) return hit.list;
  // comme les nouveautés : jamais une version plus récente que celle en service
  const list = mergeChangelogs(main, other, lang, otherLang).filter((r) => !isVersion(ctx.version) || !newerVersion(r.version, ctx.version));
  merged.set(main, { other, version: ctx.version, list });
  return list;
}
const headOf = (r, ctx) => ({ version: r.version, date: r.date, title: r.title, lang: r.lang, ...(r.fallback ? { fallback: true } : {}), ...(r.version === ctx.version ? { current: true } : {}) });
const briefOf = (r) => r.brief.map((b) => (b.md != null ? { md: b.md, roles: b.roles, kind: b.kind } : { text: b.text, roles: b.roles, kind: b.kind }));
const detailOf = (r) => r.detail.map((g) => ({ head: g.head, blocks: g.blocks.map((b) => ({ type: b.type, md: b.md, roles: b.roles, kind: b.kind })) }));

/**
 * Journal de toutes les versions (GET /api/help/changelog, 2.10), pour tout compte connecté, dans la langue demandée
 * (une version absente du journal anglais est prise du français, fallback: true). Trois façons de lire :
 *  - par pages (before : version de la fin de la page précédente, limit : 5 par défaut, 20 au plus) : chaque version
 *    avec ses points « En bref » (brief) et le nombre de blocs du détail (nDetail), le détail se demandant à part ;
 *  - une version entière (version=X.Y.Z, détail compris) ; 404 si le journal ne l'a pas ;
 *  - une recherche (q) : les versions où les mots se trouvent, avec seulement les blocs trouvés (hits), par pages aussi.
 * roles : rôles du compte (comme les nouveautés), pour le filtre « Ce qui me concerne » appliqué par le client.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {string} lang
 * @param {{ before?: string|null, limit?: number|string, q?: string, version?: string|null }} [options]
 */
export function changelogPage(ctx, user, lang, { before = null, limit, q = '', version = null } = {}) {
  const list = journalFor(ctx, lang);
  const base = { lang, version: ctx.version, roles: newsRoles(ctx, user) };
  if (version != null && version !== '') {
    const r = isVersion(version) ? list.find((x) => x.version === version) : null;
    if (!r) throw notFound('Version introuvable.');
    return { ...base, total: list.length, next: null, items: [{ ...headOf(r, ctx), brief: briefOf(r), detail: detailOf(r) }] };
  }
  const text = String(q ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (text) {
    const page = pageVersions(searchChangelog(list, text), { before, limit });
    return { ...base, q: text, total: page.total, next: page.next, items: page.items.map((r) => ({ ...headOf(r, ctx), hits: r.hits.map(({ text: t, ...h }) => (h.md != null ? h : { ...h, text: t })) })) };
  }
  const page = pageVersions(list, { before, limit });
  return { ...base, total: page.total, next: page.next, items: page.items.map((r) => ({ ...headOf(r, ctx), brief: briefOf(r), nDetail: r.detail.reduce((n, g) => n + g.blocks.length, 0) })) };
}

/**
 * Faits des « Premiers pas » de l'acteur dans sa campagne, comptés en SQL (aucune donnée lue au-delà de ce que
 * l'acteur a lui-même fait ou peut savoir : membres, ses fiches, ses jets…). Renvoie { role, steps: [{ id, done }] }.
 */
export function firstStepsOf(ctx, actor) {
  const db = ctx.db;
  const cid = actor.campaignId;
  const uid = actor.userId;
  const one = (sql, ...args) => (db.prepare(sql).get(...args)?.n || 0);
  let facts = {};
  if (actor.role === 'gm') {
    facts = {
      campaign: true,
      players: one("SELECT COUNT(*) n FROM memberships WHERE campaign_id = ? AND role IN ('player','guest')", cid),
      invites: one('SELECT COUNT(*) n FROM invites WHERE campaign_id = ?', cid),
      homebrew: one('SELECT COUNT(*) n FROM homebrew WHERE campaign_id = ?', cid),
      encounters: one("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND owner_id = ? AND type = 'encounter' AND deleted_at IS NULL", cid, uid),
      displays: one('SELECT COUNT(*) n FROM display_tokens WHERE campaign_id = ?', cid),
      sessions: one("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL", cid),
      loot: one("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND owner_id = ? AND type = 'loot' AND deleted_at IS NULL", cid, uid),
      xp: one('SELECT COUNT(*) n FROM xp_awards WHERE campaign_id = ? AND actor_id = ?', cid, uid),
    };
  } else if (actor.role === 'player') {
    facts = {
      characters: one('SELECT COUNT(*) n FROM characters WHERE campaign_id = ? AND owner_id = ?', cid, uid),
      rolls: one('SELECT COUNT(*) n FROM dice_rolls WHERE campaign_id = ? AND user_id = ?', cid, uid),
      items: one("SELECT COUNT(*) n FROM characters WHERE campaign_id = ? AND owner_id = ? AND json_array_length(CASE WHEN json_valid(sheet) THEN sheet ELSE '{}' END, '$.inventory') > 0", cid, uid),
      notes: one("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND owner_id = ? AND type = 'note' AND deleted_at IS NULL", cid, uid),
      shared: one("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND owner_id = ? AND visibility = 'group' AND deleted_at IS NULL", cid, uid),
      comments: one('SELECT COUNT(*) n FROM comments c JOIN entries e ON e.id = c.entry_id WHERE e.campaign_id = ? AND c.author_id = ? AND c.deleted_at IS NULL', cid, uid),
      attended: one("SELECT COUNT(*) n FROM entries e, json_each(CASE WHEN json_valid(e.data) THEN e.data ELSE '{}' END, '$.present') p WHERE e.campaign_id = ? AND e.type = 'session' AND e.deleted_at IS NULL AND p.value = ?", cid, uid),
    };
  }
  return { role: actor.role, steps: firstSteps(actor.role, facts) };
}
