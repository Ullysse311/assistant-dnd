// Import d'une sauvegarde d'une appli « … HQ » (Tobin HQ, Mass Baf' HQ et les suivantes, toutes dérivées de Tobin HQ) :
// tout arrive dans l'espace PRIVÉ de l'importateur ; le joueur choisit ensuite ce qu'il publie.
// Ré-importer ne crée pas de doublons (clé data.importKey ; l'espace de noms historique « tobinhq » est aussi consulté).
// R1 : appli et préfixe des documents détectés, thème choisi d'après le personnage, importedFrom, aperçu.
// R3 : résumés de session (resumeFR). Registres (chaussures, boulangeries, pains donnés), groupe, bestiaire (portrait
// importé s'il est dans la sauvegarde, sinon texte alternatif, crédit et source gardés).
// La fiche elle-même est convertie par le moteur de règles (migrateTobin, chantier B1).
import fs from 'node:fs';
import path from 'node:path';
import { bad, AppError } from '../lib/errors.js';
import * as entries from './entries.js';
import * as characters from './characters.js';
import * as assets from './assets.js';
import { loadRules } from './characters.js';

const QUEST_STATUS = { ouverte: 'open', 'en cours': 'active', encours: 'active', terminee: 'done', 'terminée': 'done', abandonnee: 'abandoned', 'abandonnée': 'abandoned', personnelle: 'personal' };
const HQ_RE = /\bHQ\s*$/i;
/** Collections connues des applis « … HQ » (les autres préfixes de documents sont ignorés). */
const KNOWN_COLLS = new Set(['journal', 'groupe', 'bestiaire', 'sessions', 'registre', 'historique', 'boulangeries', 'dons', 'traductions']);
const LEGACY_NS = 'tobinhq';

const slug = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const notHq = () => bad('Ce fichier n’est pas une sauvegarde « … HQ » (Tobin HQ, Mass Baf’ HQ…).');

/** Appli d'origine : { label (affiché, importedFrom), ns (espace de noms des clés d'import) }. */
export function detectApp(b) {
  if (!isObj(b) || typeof b.app !== 'string' || !HQ_RE.test(b.app.trim()) || !isObj(b.docs)) throw notHq();
  const app = b.app.trim().slice(0, 60);
  // un fichier converti à la main garde app « Tobin HQ » et dit sa vraie source (« Mass Baf' HQ »)
  const label = typeof b.source === 'string' && HQ_RE.test(b.source.trim()) ? b.source.trim().slice(0, 60) : app;
  // espace de noms : celui des imports 1.x pour les fichiers « Tobin HQ » (pas de doublon au ré-import)
  const ns = slug(app) === LEGACY_NS ? LEGACY_NS : slug(label) || LEGACY_NS;
  return { app, label, ns };
}

/** Préfixe des documents du personnage : celui qui a « fiche » et « etat » (sinon l'un des deux). */
export function detectPrefix(docs) {
  const score = new Map();
  for (const k of Object.keys(docs || {})) {
    const i = k.indexOf('/');
    if (i <= 0) continue;
    const p = k.slice(0, i), id = k.slice(i + 1);
    if (KNOWN_COLLS.has(p)) continue;
    const s = score.get(p) || 0;
    if (id === 'fiche') score.set(p, s + 2); else if (id === 'etat') score.set(p, s + 1); else score.set(p, s);
  }
  const best = [...score.entries()].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || (a[0] === 'tobin' ? -1 : 0))[0];
  return best ? best[0] : null;
}

/** Regroupe docs ('coll/id' → valeur) et colls ({coll: [{id,…}]}) en { singletons, colls, prefix, app… }. */
export function normalizeBackup(b) {
  const { app, label, ns } = detectApp(b);
  const prefix = detectPrefix(b.docs);
  const colls = {};
  const singletons = {};
  for (const [k, v] of Object.entries(b.docs || {})) {
    const i = k.indexOf('/');
    if (i <= 0) continue;
    const c = k.slice(0, i), id = k.slice(i + 1);
    if (c === prefix) singletons[id] = v;
    else if (KNOWN_COLLS.has(c) && isObj(v)) (colls[c] ||= []).push({ id, ...v });
  }
  for (const [c, items] of Object.entries(isObj(b.colls) ? b.colls : {})) {
    if (!KNOWN_COLLS.has(c) || !Array.isArray(items)) continue;
    const have = new Set((colls[c] || []).map((x) => x.id));
    for (const it of items) if (isObj(it) && it.id && !have.has(it.id)) (colls[c] ||= []).push(it);
  }
  return { singletons, colls, date: b.date, app, label, ns, prefix };
}

// ------------------------------------------------------------ thème d'après le personnage
let themeCache = null;
function themeIds(ctx) {
  if (themeCache) return themeCache;
  try {
    // 3.0 : un fichier par famille de thèmes ; les thèmes sont les classes .theme-<id> qu'ils déclarent
    const dir = path.join(ctx.config.webDir, 'src', 'themes');
    themeCache = [...new Set(fs.readdirSync(dir).filter((f) => f.endsWith('.css') && f !== 'base.css')
      .flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\.theme-([a-z0-9-]+)/g)].map((m) => m[1])))];
  } catch { themeCache = ['tobin', 'mass-baf']; }
  return themeCache;
}
/** Thème d'un personnage importé : celui qui porte son nom ou le préfixe de son appli (« mass-baf », « tobin »), sinon aucun. */
export function pickTheme(ctx, prefix, name) {
  const byKey = new Map(themeIds(ctx).map((t) => [slug(t), t]));
  const first = String(name || '').trim().split(/[\s«»"“”(]+/)[0];
  for (const cand of [name, prefix, first]) { const t = byKey.get(slug(cand)); if (t && slug(cand).length >= 3) return t; }
  return null;
}

// ------------------------------------------------------------ données de la sauvegarde
const painDoc = (s) => (isObj(s.pain) ? s.pain : {});
function bakeryVisits(n) { return [...(Array.isArray(painDoc(n.singletons).avis) ? painDoc(n.singletons).avis : []), ...(n.colls.boulangeries || [])].filter(isObj); }
function breadGifts(n) { return [...(Array.isArray(painDoc(n.singletons).dons) ? painDoc(n.singletons).dons : []), ...(n.colls.dons || [])].filter(isObj); }
const DATA_IMG = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/;

// ------------------------------------------------------------ limites (audit de sécurité 2.0, M-2)
// Une sauvegarde réelle (Tobin HQ, Mass Baf' HQ) compte quelques centaines d'éléments : ces plafonds laissent une large
// marge tout en empêchant un fichier fabriqué de figer le serveur (tout l'import se fait dans une transaction).
export const IMPORT_LIMITS = Object.freeze({
  depth: 24, nodes: 200000, total: 6000,
  journal: 2000, groupe: 300, bestiaire: 500, sessions: 500, sessionNotes: 5000, registre: 2000, boulangeries: 2000, dons: 2000,
  historique: 5000, images: 60, liensPerItem: 100, liens: 10000,
});
const tooBig = (what, max, n) => new AppError(413, 'import_too_large', 'Sauvegarde trop volumineuse pour un import.', { what, max, n });
/** Profondeur et nombre de nœuds du JSON reçu (parcours itératif, borné). */
function checkShape(b) {
  const L = IMPORT_LIMITS;
  const stack = [[b, 1]];
  let nodes = 0;
  while (stack.length) {
    const [x, d] = stack.pop();
    if (++nodes > L.nodes) throw tooBig('nodes', L.nodes, nodes);
    if (d > L.depth) throw tooBig('depth', L.depth, d);
    if (x && typeof x === 'object') for (const v of Object.values(x)) if (v && typeof v === 'object') stack.push([v, d + 1]); else nodes++;
  }
}
/** Nombre d'éléments qu'un import créerait, refusé AVANT toute écriture s'il dépasse un plafond. */
function checkCounts(n) {
  const L = IMPORT_LIMITS;
  const c = n.colls;
  const len = (k) => (c[k] || []).length;
  const visits = bakeryVisits(n).length, gifts = breadGifts(n).length;
  const notes = (c.sessions || []).reduce((t, x) => t + (Array.isArray(x.notes) ? x.notes.length : 0), 0);
  const hist = (c.historique || []).reduce((t, h) => t + (Array.isArray(h.entries) ? h.entries.length : 0), 0);
  const imgs = (c.bestiaire || []).filter((b) => typeof b.img === 'string' && DATA_IMG.test(b.img)).length;
  let liens = 0;
  for (const j of c.journal || []) {
    const k = Array.isArray(j.liens) ? j.liens.length : 0;
    if (k > L.liensPerItem) throw tooBig('liensPerItem', L.liensPerItem, k);
    liens += k;
  }
  const checks = [['journal', len('journal')], ['groupe', len('groupe')], ['bestiaire', len('bestiaire')], ['sessions', len('sessions')], ['sessionNotes', notes],
    ['registre', len('registre')], ['boulangeries', visits], ['dons', gifts], ['historique', hist], ['images', imgs], ['liens', liens]];
  for (const [k, v] of checks) if (v > L[k]) throw tooBig(k, L[k], v);
  const total = len('journal') + len('groupe') + len('bestiaire') + len('sessions') + notes + len('registre') + visits + gifts + 4;
  if (total > L.total) throw tooBig('total', L.total, total);
}
/** Fréquence par utilisateur (mémoire) : 10 imports et 60 aperçus par heure. */
const RATE = { import: 10, preview: 60 };
export function rateCheck(ctx, userId, kind = 'import') {
  if (!ctx.importRate) ctx.importRate = new Map();
  const t = Date.now();
  const k = `${kind}|${userId}`;
  const list = (ctx.importRate.get(k) || []).filter((x) => t - x < 3600_000);
  if (list.length >= (RATE[kind] || 10)) {
    const retryAfter = Math.ceil((3600_000 - (t - list[0])) / 1000);
    throw new AppError(429, 'rate_limited', 'Trop d’imports en peu de temps : réessaie plus tard.', { retryAfter });
  }
  list.push(t);
  ctx.importRate.set(k, list);
  if (ctx.importRate.size > 5000) for (const [kk, v] of ctx.importRate) if (!v.some((x) => t - x < 3600_000)) ctx.importRate.delete(kk);
}

/**
 * QA joueur J-11 : quand la réserve de pain de la fiche vient de etat.pain (Mass Baf' HQ), l'objet « suivi » du même pain
 * dans l'inventaire (« Pain chaud ×3, réserve max 6 (suivie dans … HQ) ») ferait compter le pain deux fois. On ne garde que
 * la réserve. Renvoie les objets écartés (pour l'aperçu et le résultat). Ne touche que l'import (aucune fiche existante).
 */
const BREAD_RE = /\b(pains?|bread|loaf|loaves|baguettes?)\b/i;
export function breadDuplicates(items, stock) {
  if (!stock || !Array.isArray(items)) return [];
  return items.filter((it) => isObj(it) && (it.suivi || it.tracked) && (BREAD_RE.test(String(it.nom || it.name || '')) || BREAD_RE.test(String(it.en || it.nameEn || ''))));
}

/** Réserve de pain de l'aperçu ; merged : noms des objets suivis fondus dans la réserve (J-11), seulement s'il y en a. */
const reserveOf = (stock, dup) => ({ stock: Number(stock.stock) || 0, max: Number(stock.max) || 0, ...(dup.length ? { merged: dup.map((it) => String(it.nom || it.name || it.en || '').slice(0, 80)) } : {}) });

/** Aperçu sans rien écrire. */
export function preview(backup, ctx = null) {
  checkShape(backup);
  const n = normalizeBackup(backup);
  checkCounts(n);
  const { singletons, colls } = n;
  const count = (c, t) => (colls[c] || []).filter((x) => !t || x.type === t).length;
  const name = singletons.fiche?.nom || null;
  const stock = isObj(singletons.etat?.pain) ? singletons.etat.pain : null;
  return {
    app: n.label, prefix: n.prefix,
    character: name, theme: ctx && name ? pickTheme(ctx, n.prefix, name) : null,
    journal: { places: count('journal', 'lieu'), quests: count('journal', 'quete'), clues: count('journal', 'indice'), npcs: count('journal', 'pnj'), questions: count('journal', 'question') },
    party: count('groupe'), bestiary: count('bestiaire'), bestiaryImages: (colls.bestiaire || []).filter((b) => typeof b.img === 'string' && DATA_IMG.test(b.img)).length,
    sessions: count('sessions'), summaries: (colls.sessions || []).filter((s) => String(s.resumeFR || s.resume || '').trim()).length,
    registry: count('registre'), bakeries: bakeryVisits(n).length, gifts: breadGifts(n).length,
    reserve: stock ? reserveOf(stock, breadDuplicates(singletons.inventaire?.items, stock)) : null,
    inventory: (singletons.inventaire?.items || []).length,
  };
}

function existingKeys(ctx, actor) {
  const m = new Map();
  for (const r of ctx.db.prepare("SELECT id, json_extract(data, '$.importKey') k FROM entries WHERE campaign_id = ? AND owner_id = ? AND json_extract(data, '$.importKey') IS NOT NULL").all(actor.campaignId, actor.userId)) m.set(r.k, r.id);
  return m;
}

/** Libellés des registres créés à l'import, dans la langue de l'importateur. */
const L = {
  fr: { bakeries: 'Carnet des boulangeries', bakeriesBody: 'Les adresses où trouver du bon pain, importées de {app}.', gifts: 'Pains donnés', giftsBody: 'À qui le pain a été donné, importé de {app}.',
    f: { nom: 'Adresse', ville: 'Ville', pain: 'Pain', note: 'Note', qualite: 'Qualité', quantite: 'Quantité', nb: 'Pains obtenus', obtenu: 'Obtenu', offertPar: 'Offert par', prix: 'Prix', date: 'Date', session: 'Session', lieu: 'Lieu', a: 'À qui', qte: 'Quantité', occasion: 'Occasion' },
    shoe: 'Chaussure', place: 'Lieu', source: 'Source', answer: 'Réponse', player: 'Joueur', brings: 'Apports', history: 'Historique {app}', registry: 'Registre des chaussures gauches', registryBody: 'Le registre de Lefty, importé de {app}.' },
  en: { bakeries: 'Bakery log', bakeriesBody: 'Where to find good bread, imported from {app}.', gifts: 'Bread given', giftsBody: 'Who was given bread, imported from {app}.',
    f: { nom: 'Address', ville: 'Town', pain: 'Bread', note: 'Rating', qualite: 'Quality', quantite: 'Amount', nb: 'Loaves', obtenu: 'Obtained', offertPar: 'Given by', prix: 'Price', date: 'Date', session: 'Session', lieu: 'Place', a: 'To whom', qte: 'Amount', occasion: 'Occasion' },
    shoe: 'Shoe', place: 'Place', source: 'Source', answer: 'Answer', player: 'Player', brings: 'Brings', history: '{app} history', registry: 'Left shoe registry', registryBody: 'Lefty’s registry, imported from {app}.' },
};
const fill = (s, app) => s.replace('{app}', app);

export async function importBackup(ctx, actor, backup, { character = true } = {}) {
  // limites vérifiées AVANT toute écriture, puis tout l'import dans UNE transaction (audit 2.0, M-2) : un fichier
  // refusé ou une erreur en cours de route ne laisse rien à moitié importé
  checkShape(backup);
  const n = normalizeBackup(backup);
  checkCounts(n);
  const R = character && n.singletons.fiche ? await loadRules().catch(() => null) : null;
  const files = [];
  try {
    return ctx.db.transaction(() => importSync(ctx, actor, n, { character, R, files }))();
  } catch (e) {
    for (const id of files) { try { fs.unlinkSync(path.join(ctx.config.uploadsDir, id)); } catch { /* déjà absent */ } }
    throw e;
  }
}

/** Écritures de l'import (synchrones, dans la transaction d'importBackup). */
function importSync(ctx, actor, n, { character, R, files }) {
  const { singletons, colls, label, ns, prefix } = n;
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  const T = L[lang];
  const C = lang === 'en' ? ': ' : ' : ';
  const keys = existingKeys(ctx, actor);
  const idMap = new Map();
  const out = { app: label, character: null, created: 0, skipped: 0, linked: 0, images: 0, theme: null };
  // clé « <ns>:<reste> » ; l'espace historique « tobinhq » est aussi consulté (fichiers convertis importés en 1.x)
  const mk = (rest, input) => {
    const key = `${ns}:${rest}`;
    const prev = keys.get(key) || keys.get(`${LEGACY_NS}:${rest}`);
    if (prev) { idMap.set(rest, prev); out.skipped++; return prev; }
    const e = entries.create(ctx, actor, { visibility: 'private', ...input, data: { ...(input.data || {}), importKey: key, importedFrom: label } }, { importe: true });
    idMap.set(rest, e.id); keys.set(key, e.id); out.created++;
    return e.id;
  };

  // Personnage (conversion de la fiche par le moteur de règles)
  if (character && singletons.fiche) {
    const etat = singletons.etat || {};
    const sheet = R?.migrateTobin ? R.migrateTobin(etat, singletons.fiche || {}, singletons.inventaire || {}, { app: label, prefix, pain: isObj(etat.pain) ? etat.pain : null }) : fallbackSheet(singletons);
    // J-11 : le pain suivi de l'inventaire est la réserve elle-même (une seule source)
    const dup = sheet.resources?.pain?.kind === 'stock' ? new Set(breadDuplicates(singletons.inventaire?.items, etat.pain).map((it) => it.id).filter(Boolean)) : new Set();
    if (dup.size && Array.isArray(sheet.inventory)) sheet.inventory = sheet.inventory.filter((it) => !dup.has(it.id));
    const name = sheet.name || singletons.fiche.nom || (lang === 'en' ? 'Imported character' : 'Personnage importé');
    const theme = pickTheme(ctx, prefix, name);
    out.theme = theme;
    const mine = ctx.db.prepare("SELECT id, name, json_extract(sheet, '$.importedFrom') f, json_extract(sheet, '$.importKey') k FROM characters WHERE campaign_id = ? AND owner_id = ?").all(actor.campaignId, actor.userId);
    const already = mine.find((c) => c.k === ns || (c.f === LEGACY_NS && (ns === LEGACY_NS || String(c.name).trim().toLowerCase() === String(name).trim().toLowerCase())));
    if (already) out.character = { id: already.id, name: already.name, skipped: true };
    else {
      sheet.importedFrom = label;
      sheet.importKey = ns;
      const c = characters.createSync(ctx, actor, { name, sheet, shareGroup: 'status', shareGm: 'full', theme }, null, { importe: true });
      out.character = { id: c.id, name: c.name, theme };
    }
  }

  // Journal
  for (const j of colls.journal || []) {
    const rest = `journal:${j.id}`;
    const common = { title: String(j.titre || '').trim() || (lang === 'en' ? 'Untitled' : 'Sans titre') };
    if (j.type === 'lieu') mk(rest, { ...common, type: 'place', body: [j.description, j.notes].filter(Boolean).join('\n\n'), data: { tags: [], map: j.x != null ? { x: j.x, y: j.y } : undefined } });
    else if (j.type === 'quete') mk(rest, { ...common, type: 'quest', body: [j.source ? `${T.source}${C}${j.source}` : '', j.notes].filter(Boolean).join('\n\n'), data: { status: QUEST_STATUS[String(j.statut || '').toLowerCase()] || 'open', personal: j.statut === 'personnelle' } });
    else if (j.type === 'indice') mk(rest, { ...common, type: 'clue', body: [j.source ? `${T.source}${C}${j.source}` : '', j.notes].filter(Boolean).join('\n\n'), data: { session: j.session || null, brandobaris: !!j.brandobaris } });
    else if (j.type === 'pnj') mk(rest, { ...common, type: 'npc', body: [j.qui, j.lieu ? `${T.place}${C}${j.lieu}` : '', j.notes].filter(Boolean).join('\n\n'), data: { attitude: j.attitude || null, role: j.qui || null, shoe: j.chaussure || null } });
    else if (j.type === 'question') mk(rest, { ...common, type: 'question', body: j.reponse ? `${T.answer}${C}${j.reponse}` : '', data: { resolved: !!j.resolue, answer: j.reponse || '' } });
    else mk(rest, { ...common, type: 'note', body: j.notes || j.description || '' });
  }
  // Liens du journal
  for (const j of colls.journal || []) {
    const from = idMap.get(`journal:${j.id}`);
    for (const l of Array.isArray(j.liens) ? j.liens : []) {
      const to = idMap.get(`journal:${l}`);
      if (from && to) { try { entries.link(ctx, actor, from, to, 'related'); out.linked++; } catch { /* */ } }
    }
  }
  // Groupe (autres personnages, tels que je les connais)
  for (const g of colls.groupe || []) {
    mk(`groupe:${g.id}`, { type: 'note', title: g.perso || (lang === 'en' ? 'Ally' : 'Allié'), body: [`${T.player}${C}${g.joueur || '?'}`, `${g.espece || ''} ${g.classe || ''}`.trim(), g.role, g.apports ? `${T.brings}${C}${g.apports}` : '', g.notes].filter(Boolean).join('\n\n'), data: { tags: ['groupe'], partyMember: true, player: g.joueur || null } });
  }
  // Bestiaire : portrait importé s'il est dans la sauvegarde (data:image/…) ; sinon alt, crédit et source gardés.
  // Le lien « officiel » vers un site tiers n'est jamais repris.
  for (const b of colls.bestiaire || []) {
    const rest = `bestiaire:${b.id}`;
    const data = { srd: b.srd ? { kind: 'monstre', id: String(b.srd) } : null, status: b.statut || null, session: b.session || null, shoe: b.chaussure || null };
    if (typeof b.imgAlt === 'string' && b.imgAlt.trim()) data.portraitAlt = b.imgAlt.trim().slice(0, 300);
    if (typeof b.imgCredit === 'string' && b.imgCredit.trim()) data.portraitCredit = b.imgCredit.trim().slice(0, 300);
    if (typeof b.imgSource === 'string' && /^https:\/\/[^\s]+$/i.test(b.imgSource.trim())) data.portraitSource = b.imgSource.trim().slice(0, 500);
    const lic = b.imgLicence || b.imgLicense;
    if (typeof lic === 'string' && lic.trim()) data.portraitLicense = lic.trim().slice(0, 100);
    const already = keys.get(`${ns}:${rest}`) || keys.get(`${LEGACY_NS}:${rest}`);
    if (!already && typeof b.img === 'string' && b.img) {
      const m = DATA_IMG.exec(b.img);
      if (m) {
        try {
          const a = assets.save(ctx, actor, { buffer: Buffer.from(m[2].replace(/\s+/g, ''), 'base64'), name: `${String(b.nom || 'portrait').slice(0, 60)}`, visibility: 'private' });
          files.push(a.id); data.portrait = a.id; out.images++;
        } catch { data.imageMissing = true; }
      } else data.imageMissing = true; // image restée dans l'appli d'origine (/_blob/…) : à récupérer depuis la source
    }
    mk(rest, { type: 'creature', title: b.nom || (lang === 'en' ? 'Creature' : 'Créature'), body: b.notes || '', data });
  }
  // Sessions et leur fil (R3 : le résumé est resumeFR dans Tobin HQ et Mass Baf' HQ)
  for (const s of colls.sessions || []) {
    const sid = mk(`session:${s.id}`, { type: 'session', title: `Session ${s.numero || ''}${s.date ? ` · ${s.date}` : ''}`.trim(), body: s.resumeFR || s.resume || '', data: { number: s.numero || null, date: s.date || null, present: s.presents || [], status: s.statut === 'terminee' ? 'ended' : 'planned', startedAt: s.debut || null, endedAt: s.fin || null, notesEN: s.notesEN || null } });
    for (const x of Array.isArray(s.notes) ? s.notes : []) if (isObj(x)) mk(`session:${s.id}:${x.id}`, { type: 'event', title: String(x.txt || '').slice(0, 80), body: x.txt || '', sessionId: sid, data: { at: x.t || null } });
  }
  // Registre des chaussures gauches → collection
  if ((colls.registre || []).length) {
    const cid = mk('registre', { type: 'collection', title: T.registry, body: fill(T.registryBody, label), data: { fields: ['piece', 'proprietaire', 'lieu', 'etat', 'odeur', 'matiere', 'taille', 'valeur', 'statut'], icon: 'boot', template: 'lefty' } });
    for (const r of colls.registre) {
      mk(`registre:${r.id}`, { type: 'collection_item', title: r.piece || (lang === 'en' ? 'Item' : 'Pièce'), parentId: cid, body: r.notes || '', data: { n: r.n, kind: r.type, piece: r.piece, proprietaire: r.proprietaire, lieu: r.lieu, date: r.date, session: r.session, etat: r.etat, odeur: r.odeur, odeurNiv: r.odeurNiv, matiere: r.matiere, taille: r.taille, valeur: r.valeurTobin, statut: r.statut, quete: !!r.quete } });
    }
  }
  // Carnet des boulangeries (visites) et pains donnés → registres (modèles « boulangeries » et « dons »)
  const visits = bakeryVisits(n);
  if (visits.length) {
    const f = T.f;
    const cid = mk('boulangeries', { type: 'collection', title: T.bakeries, body: fill(T.bakeriesBody, label), data: { icon: 'bread', template: 'boulangeries', schema: [
      { key: 'nom', type: 'text', main: true, label: f.nom }, { key: 'ville', type: 'text', label: f.ville }, { key: 'pain', type: 'text', label: f.pain },
      { key: 'note', type: 'rating', max: 5, label: f.note }, { key: 'qualite', type: 'rating', max: 5, label: f.qualite },
      { key: 'quantite', type: 'select', options: ['chiche', 'correcte', 'genereuse'], label: f.quantite }, { key: 'nb', type: 'number', label: f.nb },
      { key: 'obtenu', type: 'select', options: ['achat', 'repas', 'offert'], label: f.obtenu }, { key: 'offertPar', type: 'text', label: f.offertPar },
      { key: 'prix', type: 'text', label: f.prix }, { key: 'date', type: 'date', label: f.date }, { key: 'session', type: 'text', label: f.session }, { key: 'lieu', type: 'text', label: f.lieu },
    ] } });
    visits.forEach((v, i) => {
      const lieuId = v.lieuId ? idMap.get(`journal:${v.lieuId}`) || null : null;
      const lieu = lieuId ? (colls.journal || []).find((j) => j.id === v.lieuId)?.titre || '' : '';
      mk(`boulangeries:${v.id || i}`, { type: 'collection_item', title: String(v.nom || '').trim() || f.nom, parentId: cid, body: v.commentaire || '', data: {
        nom: v.nom || '', ville: v.ville || '', pain: v.pain || '', note: Number(v.note) || null, qualite: Number(v.qualite) || null, quantite: v.quantite || '', nb: Number(v.nb) || 0,
        obtenu: v.obtenu || '', offertPar: v.offertPar || '', prix: v.prix != null ? String(v.prix) : '', date: v.date || '', session: v.session != null ? String(v.session) : '',
        lieu, lieuId, ...(v.x != null ? { x: v.x, y: v.y } : {}),
      } });
    });
  }
  const gifts = breadGifts(n);
  if (gifts.length) {
    const f = T.f;
    const cid = mk('dons', { type: 'collection', title: T.gifts, body: fill(T.giftsBody, label), data: { icon: 'bread', template: 'dons', schema: [
      { key: 'a', type: 'text', main: true, label: f.a }, { key: 'qte', type: 'number', label: f.qte }, { key: 'date', type: 'date', label: f.date },
      { key: 'session', type: 'text', label: f.session }, { key: 'lieu', type: 'text', label: f.lieu }, { key: 'occasion', type: 'text', label: f.occasion },
    ] } });
    gifts.forEach((g, i) => mk(`dons:${g.id || i}`, { type: 'collection_item', title: String(g.a || '').trim() || f.a, parentId: cid, body: '', data: { a: g.a || '', qte: Number(g.qte) || 1, date: g.date || '', session: g.session != null ? String(g.session) : '', lieu: g.lieu || '', occasion: g.occasion || '' } }));
  }
  // Historique → une note privée
  const hist = (colls.historique || []).flatMap((h) => (Array.isArray(h.entries) ? h.entries : []));
  if (hist.length) mk('historique', { type: 'note', title: fill(T.history, label), body: hist.map((h) => `- ${String(h.t).replace('T', ' ')} · ${h.q}${h.d ? ` — ${h.d}` : ''}`).join('\n').slice(0, 190000), data: { tags: ['historique'] } });
  return out;
}
/** Nom historique (1.x). */
export const importTobin = importBackup;

function fallbackSheet(s) {
  const f = s.fiche || {}, e = s.etat || {};
  return {
    name: f.nom, species: f.espece, classes: [{ id: String(f.classe || '').toLowerCase(), level: e.niveau || 1, subclass: f.sousclasse ? String(f.sousclasse).toLowerCase() : null }], level: e.niveau || 1,
    abilities: f.carac || {}, hp: { current: e.pv?.actuels ?? 0, max: e.pv?.max ?? 0, temp: e.pv?.temp ?? 0 }, conditions: (e.conditions || []).map((c) => (typeof c === 'string' ? { id: c, name: c } : c)),
    money: { pp: e.argent?.pp || 0, gp: e.argent?.po || 0, ep: e.argent?.pe || 0, sp: e.argent?.pa || 0, cp: e.argent?.pc || 0 },
    inventory: (s.inventaire?.items || []).map((i) => ({ id: i.id, name: i.nom, nameEn: i.en, qty: i.qte, cat: i.cat, note: i.note, tracked: !!i.suivi })),
    exhaustion: e.epuisement || 0, inspiration: !!e.insp, deathSaves: { success: e.mort?.succes || 0, failure: e.mort?.echecs || 0 },
  };
}
