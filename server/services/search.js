// Recherche plein texte (3.1, lot 6, BK7 ; migration 022_recherche.sql) : un seul index FTS5 (`search_fts`) pour les
// entrées (wiki, fil des soirées, notes, butin…), les commentaires et les fiches de la version de règles de la campagne,
// plus les personnages (nom) et le contenu de leur fiche quand le lecteur la voit en entier.
//
// Droits : l'index ne garde que des mots, jamais qui peut les lire. Chaque recherche
//   1. ne prend que les entrées lisibles (même règle SQL que les listes : entryReadableSql, puis canReadEntry) ;
//   2. revérifie chaque résultat sur ce que le lecteur voit VRAIMENT (projection : present, listComments, statistiques
//      des monstres, fiches masquées par le MJ, partage des fiches de personnage) : un mot qui n'est que dans une partie
//      cachée ne fait jamais sortir un résultat, et l'extrait est pris dans le texte visible ;
//   3. ne rend jamais les variantes trouvées pour les fautes de frappe (elles viennent du vocabulaire de toute l'instance).
// Chuchotements, notes privées des autres, secrets du MJ, entrées non publiées : soit jamais indexés (chuchotements),
// soit écartés par 1 et 2.
//
// Tolérance aux fautes : si les mots exacts (début de mot, accents ignorés) trouvent peu de choses, chaque mot d'au moins
// 4 lettres est étendu aux termes proches du vocabulaire de l'index (distance d'édition 1, 2 à partir de 8 lettres ; le
// dernier mot peut être en cours de frappe : shared/recherche.js). Tâches durables : `recherche.regles` (indexer les
// fiches d'une version de règles), `recherche.reconstruire` (tout reconstruire), `recherche.verifier` (chaque nuit :
// contrôle, reconstruction si l'index a dérivé, fusion des segments).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { entryReadableSql, sqlParams, canReadEntry } from '../lib/perms.js';
import { present, listComments, TYPES } from './entries.js';
import { list as listChars } from './characters.js';
import { str } from '../lib/validate.js';
import { offTypesSql } from '../lib/modules.js';
import { definirTache, planifier, recurrente } from '../lib/taches.js';
import * as srd from './srd.js';
import { FR_FILES } from '../../shared/srd-fr.js';
import * as homebrew from './homebrew.js';
import { srdStatsRule } from '../mcp/v2.js';
import { parseJson } from '../db/index.js';
import { now } from '../lib/ids.js';
import { rulesetId, dataDir } from '../../shared/rulesets.js';
import { plier, motsDe, proches, requeteFts, termesDe, passages, texteSimple, extrait, correspond, MOTS_VIDES } from '../../shared/recherche.js';

/** Groupes de résultats : entrées, commentaires, fiches des règles, contenu des fiches de personnage. */
export const KINDS = ['e', 'c', 'r', 'f'];
/** Données d'une entrée indexées avec son titre et son corps (colonne `extra`) ; mêmes champs que la migration 022. */
export const CHAMPS_EXTRA = ['summary', 'role', 'place', 'region', 'motto', 'holder', 'reward', 'source', 'author'];

// ------------------------------------------------------------------------------------------------ vocabulaire

const VOCAB_TTL_MS = 30_000;
const vocabs = new WeakMap();
/**
 * Termes de l'index (3 lettres au moins, pas les nombres) avec leur nombre de documents, gardés en mémoire : relus quand
 * l'index a changé (génération de search_state) et que la copie a plus de 30 s (des fautes cherchées contre un
 * vocabulaire d'il y a 30 s : sans conséquence, les résultats viennent toujours de l'index du moment).
 * @param {import('../lib/types.js').Ctx} ctx
 * @returns {{ term: string, doc: number }[]}
 */
function vocabulaire(ctx) {
  const gen = String(ctx.db.prepare("SELECT v FROM search_state WHERE k = 'gen'").pluck().get() ?? '0');
  const c = vocabs.get(ctx.db);
  if (c && (c.gen === gen || Date.now() - c.at < VOCAB_TTL_MS)) return c.list;
  const list = ctx.db.prepare('SELECT term, doc FROM search_vocab WHERE length(term) BETWEEN 3 AND 40').all()
    .filter((v) => !/^\d+$/.test(v.term));
  vocabs.set(ctx.db, { gen, at: Date.now(), list });
  return list;
}

// ------------------------------------------------------------------------------------------------ recherche

const entier = (v, def, max) => Math.min(max, Math.max(1, Number.parseInt(String(v ?? def), 10) || def));
const liste = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};

/**
 * Recherche dans la campagne de l'acteur.
 *   - kinds : groupes voulus ('e', 'c', 'r', 'f' ; tous par défaut, sauf 'r' sans `regles`) ;
 *   - types : types d'entrée (entrées, et commentaires de ces entrées) ;
 *   - author : auteur (identifiant ou 'me') ; session : une soirée (ses lignes de fil, ses notes et leurs commentaires) ;
 *   - fuzzy : '0' coupe la tolérance aux fautes ; regles : chercher aussi dans les fiches des règles.
 * → { entries, comments, characters, fiche, regles, fuzzy } (la saisie n'est pas renvoyée) ; fuzzy : vrai si un résultat montré n'a été trouvé
 * qu'avec une variante (faute corrigée).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} q
 * @param {{ limit?: number|string, types?: any, kinds?: any, author?: any, session?: any, fuzzy?: any, regles?: boolean, lang?: string }} [options]
 */
export function search(ctx, actor, q, { limit = 30, types, kinds, author, session, fuzzy, regles = false, lang = 'fr' } = {}) {
  const text = str(q, { name: 'recherche', min: 1, max: 200 });
  const n = entier(limit, 30, 100);
  const groupes = new Set(kinds === undefined || kinds === null || kinds === '' ? KINDS : liste(kinds).filter((k) => KINDS.includes(k)));
  if (!regles) groupes.delete('r');
  const auteur = author ? (String(author) === 'me' ? actor.userId : String(author).slice(0, 40)) : null;
  const soiree = session ? String(session).slice(0, 40) : null;
  if (soiree) { groupes.delete('r'); groupes.delete('f'); }
  if (auteur) { groupes.delete('r'); groupes.delete('f'); }
  const ts = types ? liste(types).filter((t) => TYPES.includes(t)).slice(0, 20) : [];
  if (types && !ts.length) { groupes.delete('e'); groupes.delete('c'); }

  // filtre commun des entrées (et des entrées des commentaires)
  /** @type {Record<string, any>} */
  const p = { cid: actor.campaignId, ...sqlParams(actor) };
  let where = `e.campaign_id = @cid AND ${entryReadableSql('e')}${offTypesSql(ctx, actor.campaignId)}`;
  if (ts.length) { where += ` AND e.type IN (${ts.map((_, i) => '@ty' + i).join(',')})`; ts.forEach((t, i) => { p['ty' + i] = t; }); }
  if (soiree) { where += ' AND (e.session_id = @sess OR e.id = @sess)'; p.sess = soiree; }
  const f = { where, p, auteur, n };

  const out = { entries: [], comments: [], characters: [], fiche: [], regles: [], fuzzy: false };
  const chars = groupes.has('f') || (!soiree) ? listChars(ctx, actor) : [];
  if (!soiree) {
    const needle = plier(text).trim();
    out.characters = chars.filter((c) => (!auteur || c.ownerId === auteur) && plier(c.name).includes(needle)).slice(0, 10);
  }
  const mots = motsDe(text);
  const ctxR = { regle: null, lang: lang === 'en' ? 'en' : 'fr' };
  const vus = { e: new Set(), c: new Set(), r: new Set(), f: new Set() };
  // ce qui compte pour décider d'essayer les fautes : la campagne (entrées, commentaires, fiches), sinon les règles
  // (les règles ne masquent pas une faute sur un nom de la campagne : « dragonn » trouve les « Dragonnets » ET le dragon)
  const campagne = groupes.has('e') || groupes.has('c') || groupes.has('f');
  const total = () => (campagne ? out.entries.length + out.comments.length + out.fiche.length : out.regles.length);
  /** Une passe : requête FTS, vérification sur le visible, ajout de ce qui n'est pas déjà là. */
  const passe = (motsPasse, variantes, tous) => {
    if (!motsPasse.length) return;
    // un seul mot d'une lettre (frappe qui commence) : titres seulement
    const colonnes = motsPasse.length === 1 && motsPasse[0].length < 2 ? ['title'] : undefined;
    const req = requeteFts(motsPasse, { variantes, tous, colonnes });
    const m = { mots: motsPasse, variantes, tous, termes: termesDe(motsPasse, [...variantes.values()].flat()) };
    if (groupes.has('e')) for (const r of entreesPour(ctx, actor, f, req, m)) if (!vus.e.has(r.id) && out.entries.length < n) { vus.e.add(r.id); out.entries.push(r); }
    if (groupes.has('c')) for (const r of commentairesPour(ctx, actor, f, req, m)) if (!vus.c.has(r.id) && out.comments.length < Math.min(n, 20)) { vus.c.add(r.id); out.comments.push(r); }
    if (groupes.has('r')) for (const r of reglesPour(ctx, actor, req, m, ctxR)) if (!vus.r.has(`${r.kind}:${r.id}`) && out.regles.length < Math.min(n, 20)) { vus.r.add(`${r.kind}:${r.id}`); out.regles.push(r); }
    if (groupes.has('f')) for (const r of fichesPour(chars, m)) if (!vus.f.has(r.id) && out.fiche.length < 10) { vus.f.add(r.id); out.fiche.push(r); }
  };
  const sans = new Map();
  passe(mots, sans, true);
  // peu de résultats : fautes de frappe (variantes des mots de 4 lettres et plus)
  if (total() < Math.min(3, n) && String(fuzzy) !== '0' && mots.length) {
    const vocab = vocabulaire(ctx);
    const variantes = new Map();
    mots.forEach((w, i) => { const v = proches(w, vocab, { prefixe: i === mots.length - 1, max: 8 }); if (v.length) variantes.set(w, v); });
    if (variantes.size) passe(mots, variantes, true);
    // toujours peu : l'un des mots (questions en langage courant), sans les mots vides
    if (total() < Math.min(3, n) && mots.length > 1) {
      const utiles = mots.filter((w) => w.length >= 3 && !MOTS_VIDES.has(w));
      passe(utiles.length ? utiles : mots, variantes, false);
    }
  }
  out.fuzzy = [...out.entries, ...out.comments, ...out.regles, ...out.fiche].some((r) => r.match?.approx);
  // complément : correspondance simple sur le titre (caractères spéciaux, mots que l'index ne découpe pas) ; 4.2
  // (contenu-bilingue) : et sur la traduction d'une page (titre ou texte, phrase exacte : l'index plein texte ne
  // couvre que l'original, sans migration), extrait pris dans le texte traduit
  if (groupes.has('e') && out.entries.length < n) {
    const like = `%${text.replace(/[%_\\]/g, '')}%`;
    const rows = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name FROM entries e JOIN users u ON u.id = e.owner_id
      WHERE ${f.where}${auteur ? ' AND e.owner_id = @author' : ''} AND (e.title LIKE @like OR ${TRAD_LIKE}) LIMIT ${n}`).all({ ...p, like, author: auteur });
    const termes = termesDe(mots, []);
    for (const r of rows) {
      if (vus.e.has(r.id) || out.entries.length >= n || !canReadEntry(ctx, actor, r)) continue;
      vus.e.add(r.id);
      const vue = present(ctx, actor, r, { full: true });
      const corps = vue.trad && !String(r.title).toLowerCase().includes(text.toLowerCase()) ? texteSimple(vue.trad.body) : '';
      out.entries.push({ ...present(ctx, actor, r, { full: false }), match: { title: [], extrait: corps && passages(corps, termes, 1).length ? extrait(corps, termes) : null } });
    }
  }
  return out;
}

/** 4.2 (contenu-bilingue) : condition SQL « la traduction de l'entrée e contient @like » (titre ou texte ; pas les cartes). */
export const TRAD_LIKE = "(e.type <> 'map' AND json_valid(e.data) AND (json_extract(e.data, '$.trad.title') LIKE @like OR json_extract(e.data, '$.trad.body') LIKE @like))";

/** Textes visibles d'une entrée (projection de l'acteur) : titre, corps simplifié, données indexées. */
function visibleEntree(full) {
  const d = full.data && typeof full.data === 'object' ? full.data : {};
  const extra = full.type === 'map' ? '' : [...CHAMPS_EXTRA.map((k) => (typeof d[k] === 'string' || typeof d[k] === 'number' ? String(d[k]) : '')),
    ...(Array.isArray(d.tags) ? d.tags.map(String) : [])].filter(Boolean).join(' · ');
  return { title: String(full.title ?? ''), body: texteSimple(full.body), extra };
}

/** Correspondance d'un résultat : passages du titre, extrait (corps, sinon données), trouvé par une variante seulement. */
function correspondance(vis, m) {
  if (!correspond([vis.title, vis.body, vis.extra], m.mots, m.variantes, m.tous)) return null;
  const approx = m.variantes.size > 0 && !correspond([vis.title, vis.body, vis.extra], m.mots, new Map(), m.tous);
  const title = passages(vis.title, m.termes);
  const src = passages(vis.body, m.termes, 1).length ? vis.body : passages(vis.extra, m.termes, 1).length ? vis.extra : '';
  return { title, extrait: src ? extrait(src, m.termes) : null, approx };
}

function entreesPour(ctx, actor, f, req, m) {
  let rows;
  try {
    rows = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name, bm25(search_fts, 8.0, 1.0, 3.0) AS score
      FROM search_fts JOIN search_docs d ON d.id = search_fts.rowid JOIN entries e ON e.id = d.ref JOIN users u ON u.id = e.owner_id
      WHERE search_fts MATCH @q AND d.kind = 'e' AND d.ruleset = '' AND d.campaign_id = @cid AND ${f.where}${f.auteur ? ' AND e.owner_id = @author' : ''}
      ORDER BY score LIMIT ${f.n + 20}`).all({ ...f.p, q: req, author: f.auteur });
  } catch { return []; } // requête refusée par FTS5 (ne devrait pas arriver : tout est entre guillemets)
  const out = [];
  for (const r of rows) {
    if (!canReadEntry(ctx, actor, r)) continue;
    const match = correspondance(visibleEntree(present(ctx, actor, r, { full: true })), m);
    if (!match) continue;
    out.push({ ...present(ctx, actor, r, { full: false }), match });
  }
  return out;
}

function commentairesPour(ctx, actor, f, req, m) {
  let rows;
  try {
    rows = ctx.db.prepare(`SELECT e.*, c.id AS c_id, c.author_id AS c_author, bm25(search_fts, 8.0, 1.0, 3.0) AS score
      FROM search_fts JOIN search_docs d ON d.id = search_fts.rowid JOIN comments c ON c.id = d.ref JOIN entries e ON e.id = c.entry_id
      WHERE search_fts MATCH @q AND d.kind = 'c' AND d.ruleset = '' AND d.campaign_id = @cid AND c.deleted_at IS NULL AND ${f.where}${f.auteur ? ' AND c.author_id = @author' : ''}
      ORDER BY score LIMIT ${Math.min(f.n, 20) + 20}`).all({ ...f.p, q: req, author: f.auteur });
  } catch { return []; }
  const parEntree = new Map();
  const out = [];
  for (const r of rows) {
    if (!canReadEntry(ctx, actor, r)) continue;
    // le commentaire tel que l'acteur le lit (un commentaire écrit avant qu'il puisse lire l'élément lui reste caché)
    if (!parEntree.has(r.id)) parEntree.set(r.id, listComments(ctx, actor, r.id));
    const c = parEntree.get(r.id).find((x) => x.id === r.c_id);
    if (!c) continue;
    const body = texteSimple(c.body);
    const vis = { title: '', body, extra: '' };
    const match = correspondance(vis, m);
    if (!match) continue;
    out.push({ id: c.id, entryId: r.id, entryTitle: r.title, entryType: r.type, sessionId: r.session_id || null, authorId: c.authorId, authorName: c.authorName, createdAt: c.createdAt, match });
  }
  return out;
}

function reglesPour(ctx, actor, req, m, memo = { regle: null, lang: 'fr' }) {
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  if (!srd.available(ctx, { ruleset }) || !regleIndexee(ctx, ruleset)) return [];
  let rows;
  try {
    rows = ctx.db.prepare(`SELECT d.ref, bm25(search_fts, 8.0, 1.0, 3.0) AS score FROM search_fts JOIN search_docs d ON d.id = search_fts.rowid
      WHERE search_fts MATCH @q AND d.kind = 'r' AND d.ruleset = @rs ORDER BY score LIMIT 60`).all({ q: req, rs: ruleset });
  } catch { return []; }
  if (!memo.regle) {
    memo.regle = { only: new Set(homebrew.onlyKinds(ctx, actor.campaignId)), stats: srdStatsRule(ctx, actor, settingsOf(ctx, actor.campaignId)), cacher: homebrew.hiddenFilter(ctx, actor) };
  }
  const { only, stats, cacher } = memo.regle;
  const hits = [];
  for (const r of rows) {
    const i = r.ref.indexOf(':');
    const kind = r.ref.slice(0, i), id = r.ref.slice(i + 1);
    if (only.has(kind)) continue;
    const rec = srd.get(ctx, kind, id, { ruleset, lang: memo.lang });
    if (!rec) continue;
    // monstre dont l'acteur ne voit pas les statistiques : trouvé par son nom seulement, sans extrait
    const cache = kind === 'monstre' && !stats.canSee(id);
    // 4.0 : extrait dans la langue du lecteur (texte officiel français pour un joueur en français)
    const vis = { title: [rec.n, rec.fr].filter(Boolean).join(' · '), body: cache ? '' : corpsRegle(kind, rec, ruleset, memo.lang), extra: '' };
    const match = correspondance(vis, m) || (memo.lang === 'fr' && !cache && rec.vf ? correspondance({ ...vis, body: corpsRegle(kind, rec, ruleset, 'en') }, m) : null);
    if (!match) continue;
    hits.push({ kind, id, en: rec.n || '', fr: rec.fr || '', match });
  }
  // fiches masquées par le MJ : retirées pour un joueur, marquées pour le MJ (hidden: true)
  return cacher(hits);
}

/** Texte d'une fiche des règles, sans son titre ni sa ligne de licence. */
function corpsRegle(kind, rec, ruleset, lang = 'fr') {
  const lignes = srd.toText(kind, rec, lang === 'en' ? 'en' : 'fr', { ruleset }).split('\n');
  return texteSimple(lignes.slice(1, -1).join('\n'));
}

const tableau = (v) => (Array.isArray(v) ? v : []);
/** Textes libres d'une fiche de personnage, par rubrique. */
export function textesFiche(s) {
  if (!s || typeof s !== 'object') return [];
  /** @type {Map<string, string[]>} */
  const m = new Map();
  const add = (champ, v) => {
    const t = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : v && typeof v === 'object' ? String(v.name || v.n || v.fr || '') : '';
    if (!t.trim()) return;
    if (!m.has(champ)) m.set(champ, []);
    m.get(champ).push(t.trim());
  };
  add('notes', s.notes); add('background', s.background); add('epitaph', s.epitaph);
  for (const it of tableau(s.inventory)) { add('inventory', it?.name); add('inventory', it?.note); }
  for (const w of tableau(s.weapons)) add('weapons', w);
  for (const e of tableau(s.effects)) add('effects', e);
  const sorts = Array.isArray(s.spells) ? s.spells : [...tableau(s.spells?.known), ...tableau(s.spells?.prepared)];
  for (const x of sorts) add('spells', x);
  for (const x of tableau(s.feats)) add('feats', typeof x === 'string' ? x.replace(/-/g, ' ') : x);
  for (const x of tableau(s.languages)) add('languages', x);
  for (const x of tableau(s.tools)) add('tools', x);
  return [...m].map(([champ, t]) => [champ, [...new Set(t)].join(' · ')]);
}

/** Contenu des fiches de personnage que l'acteur voit en entier (les siennes, celles partagées « fiche complète »). */
function fichesPour(chars, m) {
  const out = [];
  for (const c of chars) {
    if (!c.sheet) continue; // projection « nom » ou « état » : rien de la fiche
    let n = 0;
    for (const [champ, texte] of textesFiche(c.sheet)) {
      const match = correspondance({ title: '', body: texte, extra: '' }, m);
      if (!match) continue;
      out.push({ id: `${c.id}:${champ}`, characterId: c.id, name: c.name, ownerName: c.ownerName, champ, match });
      if (++n >= 2) break;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ index des règles

// 4.0 : textes français officiels (web/data/fr) compris : l'index des règles est refait quand ils changent
const FICHIERS_REGLES = ['srd-sorts.json', 'srd-monstres.json', 'srd-objets.json', 'srd-equipement.json', 'srd-regles.json', 'srd-classes.json', 'srd-index.json', ...FR_FILES.map((f) => `fr/${f}`)];
const empreintes = new Map();
/** Empreinte des données d'une version de règles (fichiers de web/data), gardée en mémoire par dossier. */
function empreinteRegles(ctx, ruleset) {
  const dir = dataDir(ruleset) ? path.join(ctx.config.srdDir, dataDir(ruleset)) : ctx.config.srdDir;
  if (empreintes.has(dir)) return empreintes.get(dir);
  const h = crypto.createHash('sha1');
  for (const f of FICHIERS_REGLES) { try { h.update(f); h.update(fs.readFileSync(path.join(dir, f))); } catch { h.update('-'); } }
  const v = h.digest('hex').slice(0, 16);
  empreintes.set(dir, v);
  return v;
}
const etat = (ctx, k) => ctx.db.prepare('SELECT v FROM search_state WHERE k = ?').pluck().get(k) ?? null;
const poserEtat = (ctx, k, v) => ctx.db.prepare('INSERT INTO search_state (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at').run(k, String(v), now());
const augmenterGen = (ctx) => ctx.db.prepare("UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen'").run();

/**
 * Les fiches de cette version de règles sont-elles dans l'index ? Sinon (ou si les données ont changé), l'indexation
 * est demandée à la tâche durable `recherche.regles` ; en attendant, des fiches d'une ancienne empreinte restent
 * utilisées (la recherche par nom des fiches, homebrew.search, marche toujours).
 */
export function regleIndexee(ctx, ruleset) {
  const rs = rulesetId(ruleset);
  const v = etat(ctx, `regles:${rs}`);
  if (v !== empreinteRegles(ctx, rs)) {
    try { planifier(ctx, 'recherche.regles', { ruleset: rs }, { cle: `recherche.regles:${rs}` }); } catch { /* planificateur absent (outil hors serveur) */ }
  }
  return v !== null;
}

/**
 * Indexe (ou réindexe) les fiches d'une version de règles : titre « nom anglais nom français », corps (texte de la
 * fiche), extra (école, type, catégorie, rareté). → { ruleset, fiches, ms, fait } ; fait : faux si déjà à jour.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} ruleset
 * @param {{ force?: boolean }} [o]
 */
export function indexerRegles(ctx, ruleset, { force = false } = {}) {
  const rs = rulesetId(ruleset);
  const empreinte = empreinteRegles(ctx, rs);
  if (!force && etat(ctx, `regles:${rs}`) === empreinte) return { ruleset: rs, fiches: 0, ms: 0, fait: false };
  const t0 = performance.now();
  let fiches = 0;
  ctx.db.transaction(() => {
    ctx.db.prepare("DELETE FROM search_fts WHERE rowid IN (SELECT id FROM search_docs WHERE kind = 'r' AND ruleset = ?)").run(rs);
    ctx.db.prepare("DELETE FROM search_docs WHERE kind = 'r' AND ruleset = ?").run(rs);
    if (srd.available(ctx, { ruleset: rs })) {
      const doc = ctx.db.prepare("INSERT INTO search_docs (kind, ref, campaign_id, ruleset) VALUES ('r', ?, NULL, ?)");
      const fts = ctx.db.prepare('INSERT INTO search_fts (rowid, title, body, extra) VALUES (?, ?, ?, ?)');
      const aliasOf = srd.aliases(ctx, { ruleset: rs });
      const lig = (s) => String(s ?? '').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE').replace(/ß/g, 'ss');
      for (const kind of srd.KINDS) {
        for (const rec of srd.all(ctx, kind, { ruleset: rs })) {
          if (!rec?.id) continue;
          const id = Number(doc.run(`${kind}:${rec.id}`, rs).lastInsertRowid);
          const extra = [rec.sch, rec.schfr, rec.ty, rec.cat, rec.rar, rec.rarfr, rec.cls && kind === 'aptitude' ? rec.cls : '']
            .flat().filter((x) => typeof x === 'string' && x).join(' ');
          // 4.0 : texte anglais et texte officiel français (s'il existe), ancien nom français compris (alias de l'index)
          const vf = srd.withVf(ctx, kind, rec, { ruleset: rs, lang: 'fr' });
          const corps = corpsRegle(kind, rec, rs) + (vf !== rec ? `\n${corpsRegle(kind, vf, rs)}` : '');
          fts.run(id, lig([rec.n, rec.fr, aliasOf.get(`${kind}:${rec.id}`)].filter(Boolean).join(' ')), lig(corps), lig(extra));
          fiches++;
        }
      }
    }
    poserEtat(ctx, `regles:${rs}`, empreinte);
    augmenterGen(ctx);
  })();
  vocabs.delete(ctx.db); // grand changement : vocabulaire relu à la prochaine recherche
  return { ruleset: rs, fiches, ms: Math.round(performance.now() - t0), fait: true };
}

/** Versions de règles des campagnes de l'instance. */
export function rulesetsUtilises(ctx) {
  const s = new Set();
  for (const r of ctx.db.prepare('SELECT settings FROM campaigns').all()) s.add(rulesetId(parseJson(r.settings)?.ruleset));
  if (!s.size) s.add(rulesetId(null));
  return [...s];
}

// ------------------------------------------------------------------------------------------------ reconstruction

// même calcul que les déclencheurs de la migration 022 (ligatures dépliées, données d'une entrée hors carte)
const lig = (x) => `replace(replace(replace(replace(replace(coalesce(${x}, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss')`;
const extraSql = (a) => `CASE WHEN ${a}.type <> 'map' AND json_valid(${a}.data) THEN ${lig(`concat_ws(' ', ${CHAMPS_EXTRA.map((k) => `json_extract(${a}.data, '$.${k}')`).join(', ')},
  (SELECT group_concat(j.value, ' ') FROM json_each(${a}.data, '$.tags') j))`)} ELSE '' END`;

/**
 * Reconstruit tout l'index (entrées, commentaires, puis fiches des règles des versions utilisées).
 * → { entrees, commentaires, regles, ms }
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function reconstruire(ctx) {
  const t0 = performance.now();
  let entrees = 0, commentaires = 0;
  ctx.db.transaction(() => {
    ctx.db.prepare("INSERT INTO search_fts (search_fts) VALUES ('delete-all')").run();
    ctx.db.prepare('DELETE FROM search_docs').run();
    ctx.db.prepare("DELETE FROM search_state WHERE k LIKE 'regles:%'").run();
    ctx.db.prepare("INSERT INTO search_docs (kind, ref, campaign_id) SELECT 'e', id, campaign_id FROM entries").run();
    ctx.db.prepare("INSERT INTO search_docs (kind, ref, campaign_id) SELECT 'c', c.id, e.campaign_id FROM comments c JOIN entries e ON e.id = c.entry_id").run();
    entrees = ctx.db.prepare(`INSERT INTO search_fts (rowid, title, body, extra)
      SELECT d.id, ${lig('e.title')}, ${lig('e.body')}, ${extraSql('e')}
      FROM search_docs d JOIN entries e ON e.id = d.ref WHERE d.kind = 'e' AND e.deleted_at IS NULL`).run().changes;
    commentaires = ctx.db.prepare(`INSERT INTO search_fts (rowid, title, body, extra)
      SELECT d.id, '', ${lig('c.body')}, '' FROM search_docs d JOIN comments c ON c.id = d.ref WHERE d.kind = 'c' AND c.deleted_at IS NULL`).run().changes;
    augmenterGen(ctx);
  })();
  vocabs.delete(ctx.db);
  const regles = rulesetsUtilises(ctx).map((rs) => indexerRegles(ctx, rs, { force: true }));
  return { entrees, commentaires, regles: regles.reduce((a, r) => a + r.fiches, 0), ms: Math.round(performance.now() - t0) };
}

/**
 * Contrôle de nuit : chaque entrée et chaque commentaire a sa ligne dans l'index, l'index est cohérent ; sinon tout est
 * reconstruit. Puis les fiches des règles des versions utilisées sont mises à jour et les segments de l'index fusionnés.
 * → { ok, reconstruit, ... }
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function verifier(ctx) {
  const manque = ctx.db.prepare(`SELECT
    (SELECT count(*) FROM entries e WHERE NOT EXISTS (SELECT 1 FROM search_docs d WHERE d.kind = 'e' AND d.ref = e.id AND d.ruleset = ''))
    + (SELECT count(*) FROM comments c WHERE NOT EXISTS (SELECT 1 FROM search_docs d WHERE d.kind = 'c' AND d.ref = c.id AND d.ruleset = ''))
    + (SELECT count(*) FROM search_docs d WHERE d.kind = 'e' AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.id = d.ref))
    + (SELECT count(*) FROM search_docs d WHERE d.kind = 'c' AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.id = d.ref)) AS n`).get().n;
  let coherent = true;
  try { ctx.db.prepare("INSERT INTO search_fts (search_fts, rank) VALUES ('integrity-check', 0)").run(); } catch { coherent = false; }
  let reconstruit = null;
  if (manque > 0 || !coherent) reconstruit = reconstruire(ctx);
  const regles = rulesetsUtilises(ctx).map((rs) => indexerRegles(ctx, rs)).filter((r) => r.fait);
  try { ctx.db.prepare("INSERT INTO search_fts (search_fts) VALUES ('optimize')").run(); } catch { /* rien à fusionner */ }
  return { ok: manque === 0 && coherent, manque, coherent, reconstruit, regles };
}

/**
 * Taille de l'index (octets ; null si SQLite n'a pas la table dbstat) et nombre de lignes par genre.
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function tailleIndex(ctx) {
  let octets = null;
  try { octets = ctx.db.prepare("SELECT sum(pgsize) AS n FROM dbstat WHERE name LIKE 'search_fts%' OR name = 'search_docs' OR name LIKE 'sqlite_autoindex_search_docs%' OR name = 'idx_search_docs_campaign'").get().n; } catch { /* dbstat absent */ }
  const lignes = Object.fromEntries(ctx.db.prepare('SELECT kind, count(*) AS n FROM search_docs GROUP BY kind').all().map((r) => [r.kind, r.n]));
  return { octets, lignes, termes: ctx.db.prepare('SELECT count(*) FROM search_vocab').pluck().get() };
}

// ------------------------------------------------------------------------------------------------ tâches

definirTache('recherche.regles', { maxAttempts: 3, run(ctx, payload) { return indexerRegles(ctx, payload?.ruleset); } });
definirTache('recherche.reconstruire', { maxAttempts: 2, run(ctx) { return reconstruire(ctx); } });
definirTache('recherche.verifier', { maxAttempts: 2, run(ctx) { return verifier(ctx); } });

/**
 * Au démarrage du serveur : contrôle de l'index chaque nuit (4 h, heure du serveur) et indexation des fiches des règles
 * des versions utilisées si elles manquent ou ont changé (quelques secondes après le démarrage).
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function planifierRecherche(ctx) {
  recurrente(ctx, 'recherche.verifier', 24 * 3600, { heure: 4 });
  for (const rs of rulesetsUtilises(ctx)) {
    if (etat(ctx, `regles:${rs}`) !== empreinteRegles(ctx, rs)) planifier(ctx, 'recherche.regles', { ruleset: rs }, { delaiSec: 3, cle: `recherche.regles:${rs}` });
  }
}
