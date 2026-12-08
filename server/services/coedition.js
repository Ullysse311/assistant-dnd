// Wiki écrit à plusieurs en direct (3.1, lot 6, BK8). Le corps d'une entrée devient, le temps de l'édition, un document
// partagé (shared/coedition.js : structure de fusion sans conflit écrite à la main) : chaque éditeur (un onglet) envoie
// ses opérations, le serveur les vérifie, les applique à sa copie et les relaie aux autres éditeurs ; tous convergent
// vers le même texte, quel que soit l'ordre d'arrivée. Le texte reste du Markdown dans entries.body (contrat inchangé
// pour l'API, le connecteur, l'export) : enregistré par la tâche durable « coedition.enregistrer » deux secondes après
// la dernière frappe (au plus tard quinze secondes après la première non enregistrée), une révision par séance
// d'écriture et par auteur (services/entries.js, option `seance`), et tout de suite quand le dernier éditeur s'en va.
//
// Règles (le filtrage par les droits est absolu) :
// - rejoindre, écrire, montrer son curseur : il faut pouvoir MODIFIER l'entrée (assertWriteEntry), et la lire en
//   entier (corps présenté = corps enregistré : si une projection venait à couper le corps pour ce lecteur, l'édition
//   à plusieurs lui est refusée — il garde l'édition classique) ; ni invité (sauf ses propres entrées), ni écran de table ;
// - les opérations et curseurs partent en événement éphémère « coedit » (ni numéro ni journal, lib/events.js send)
//   aux seules connexions qui ont rejoint l'édition de CETTE entrée ET peuvent la modifier, relu à chaque envoi (droits
//   changés, rôle retiré : plus rien) ; jamais à celui qui les a envoyées ;
// - une écriture venue d'ailleurs (formulaire classique, connecteur Claude, restauration d'une révision, annulation)
//   est fusionnée dans le document (fusionner : les deux changements gardés) et relayée comme des opérations du
//   serveur ;
// - un éditeur parti (onglet fermé, réseau coupé plus de 30 s) est retiré ; revenu, il rejoint et renvoie ses
//   opérations (déjà appliquées : sans effet) ; document recréé entre-temps (nouvelle génération) : il refusionne.
import { Doc, SITE_RE, TEXTE_MAX, opValide, fusionner, compacter, nouveauSite } from '../../shared/coedition.js';
import { actorFor, assertWriteEntry, canWriteEntry, canReadEntry } from '../lib/perms.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { definirTache, planifier, recurrente } from '../lib/taches.js';
import { newId, now } from '../lib/ids.js';
import * as entries from './entries.js';

/** Types d'entrée qui ne se modifient pas par leur page (écran propre, services dédiés) : pas d'édition à plusieurs. */
export const TYPES_EXCLUS = Object.freeze(['poll', 'plan', 'ambiance']);
/** Enregistrement : après cette pause dans la frappe (secondes)… */
export const PAUSE_S = 2;
/** … et au plus tard ce délai après la première modification non enregistrée (secondes). */
export const MAX_S = 15;
/** Une séance d'écriture se termine après ce silence (minutes) : la suivante a sa propre révision. */
export const SEANCE_MIN = 10;
/** Un éditeur sans connexion ouverte depuis ce délai est retiré (ms). */
export const ABSENT_MS = 30_000;
/** Au plus ce nombre d'opérations par envoi. */
export const OPS_MAX = 400;
/** Au plus ce nombre d'éditeurs (onglets) sur une entrée. */
export const EDITEURS_MAX = 24;
/** Document sans éditeur ni écriture depuis ce délai (heures) : oublié par la tâche de nuit. */
export const OUBLI_H = 24;

const isGuest = (a) => !a || a.display || a.role === 'guest' || a.readOnly;
const TAB_RE = /^[A-Za-z0-9_-]{4,24}$/;

/** Erreur de resynchronisation : l'éditeur rejoint et refusionne (génération changée, opération sans origine). */
const resync = (msg, gen) => new AppError(409, 'coedit_resync', msg, { gen });

// ------------------------------------------------------------ état en mémoire (par serveur)

/**
 * @typedef {{ site: string, userId: string, name: string, tab: string|null, sel: any, at: number, absent: number }} Editeur
 * @typedef {{ id: string, cid: string, doc: Doc, gen: string, version: number, base: string, dirty: boolean,
 *   dirtySince: string|null, seance: string|null, authors: string[], editeurs: Map<string, Editeur>, saveTimer: any }} Mem
 */
const etats = new WeakMap();
/** @returns {{ docs: Map<string, Mem>, site: string, timers: Map<string, any> }} */
function etatDe(ctx) {
  let s = etats.get(ctx);
  if (!s) {
    // site du serveur : un par processus (un redémarrage ne réutilise jamais un identifiant déjà donné)
    s = { docs: new Map(), site: 'srv' + nouveauSite().slice(0, 6), timers: new Map() };
    etats.set(ctx, s);
    ctx.hub?.onConnections?.((cid) => surveillerAbsents(ctx, cid));
    ctx.hub?.onPublish?.((cid, avis) => { if (avis?.kind === 'entry' && avis.id) apresEcriture(ctx, avis.id); });
  }
  return s;
}
/** Branche l'édition à plusieurs sur le hub (appelé au chargement des routes). */
export function install(ctx) { etatDe(ctx); }

function ligne(ctx, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  if (!row) throw notFound('Élément introuvable.');
  return row;
}

/** Peut-il éditer à plusieurs cette entrée ? (droits d'écriture, corps lu en entier, type modifiable par sa page) */
function peutEditer(ctx, actor, row) {
  if (!actor || actor.display || actor.readOnly) return false;
  if (!canReadEntry(ctx, actor, row) || !canWriteEntry(actor, row)) return false;
  if (TYPES_EXCLUS.includes(row.type)) return false;
  try { return entries.present(ctx, actor, row).body === row.body; } catch { return false; }
}
function assertEditer(ctx, actor, row) {
  assertWriteEntry(ctx, actor, row);
  if (actor.display || actor.readOnly) throw forbidden('Lecture seule.');
  if (TYPES_EXCLUS.includes(row.type)) throw forbidden('Cet élément se modifie depuis son propre écran.');
  if (!peutEditer(ctx, actor, row)) throw forbidden('Tu peux modifier cet élément, mais pas à plusieurs en direct.');
}

/** Document d'une entrée : en mémoire, sinon relu en base, sinon créé depuis le corps de l'entrée. */
function charger(ctx, row) {
  const s = etatDe(ctx);
  let m = s.docs.get(row.id);
  if (m) return m;
  const db = ctx.db.prepare('SELECT * FROM coedit_docs WHERE entry_id = ?').get(row.id);
  if (db) {
    let doc = null;
    try { doc = Doc.depuisEtat(s.site, JSON.parse(db.state)); } catch { doc = null; }
    if (doc) {
      m = {
        id: row.id, cid: row.campaign_id, doc, gen: db.gen, version: db.version, base: db.base, dirty: !!db.dirty, dirtySince: db.dirty_since,
        seance: db.seance_at, authors: safeList(db.authors), editeurs: new Map(), saveTimer: null,
      };
      s.docs.set(row.id, m);
      // une écriture d'ailleurs pendant que le document dormait (ou un abonnement manqué) : fusionnée maintenant
      if (row.version !== m.version) integrer(ctx, m, row);
      return m;
    }
  }
  m = {
    id: row.id, cid: row.campaign_id, doc: Doc.depuisTexte(s.site, row.body || ''), gen: newId(8), version: row.version, base: row.body || '',
    dirty: false, dirtySince: null, seance: null, authors: [], editeurs: new Map(), saveTimer: null,
  };
  s.docs.set(row.id, m);
  persister(ctx, m);
  return m;
}
const safeList = (j) => { try { const v = JSON.parse(j); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 20) : []; } catch { return []; } };

/** Écrit l'état du document en base (une ligne, remplacée). */
function persister(ctx, m) {
  ctx.db.prepare(`INSERT INTO coedit_docs (entry_id, campaign_id, gen, state, version, base, dirty, dirty_since, seance_at, authors, updated_at)
    VALUES (@id, @cid, @gen, @state, @version, @base, @dirty, @dirtySince, @seance, @authors, @t)
    ON CONFLICT(entry_id) DO UPDATE SET gen = excluded.gen, state = excluded.state, version = excluded.version, base = excluded.base, dirty = excluded.dirty,
      dirty_since = excluded.dirty_since, seance_at = excluded.seance_at, authors = excluded.authors, updated_at = excluded.updated_at`)
    .run({ id: m.id, cid: m.cid, gen: m.gen, state: JSON.stringify(m.doc.etat()), version: m.version, base: m.base, dirty: m.dirty ? 1 : 0,
      dirtySince: m.dirtySince, seance: m.seance, authors: JSON.stringify(m.authors), t: now() });
}

/**
 * Intègre une écriture venue d'ailleurs (row.version ≠ version du document) : fusion à trois voies (base : corps à la
 * version connue ; le document ; le nouveau corps), opérations du serveur appliquées et relayées. La séance d'écriture
 * repart (l'écriture d'ailleurs a sa révision ; la suite aura la sienne).
 */
function integrer(ctx, m, row) {
  const texte = m.doc.texte();
  const cible = m.dirty ? fusionner(m.base, texte, row.body || '') : (row.body || '');
  const ops = cible === texte ? [] : m.doc.vers(cible);
  m.version = row.version;
  m.base = row.body || '';
  m.seance = null;
  m.dirty = cible !== m.base;
  if (!m.dirty) m.dirtySince = null;
  persister(ctx, m);
  if (ops.length) relayer(ctx, m, { site: etatDe(ctx).site, by: null, ops });
  if (m.dirty) planifierEnregistrement(ctx, m);
  return ops;
}

/** Abonnement aux écritures : une entrée dont un document est ouvert (ou dort en base) et qui a changé ailleurs. */
function apresEcriture(ctx, id) {
  try {
    const s = etatDe(ctx);
    const m = s.docs.get(id);
    if (!m) {
      const db = ctx.db.prepare('SELECT version FROM coedit_docs WHERE entry_id = ?').get(id);
      if (!db) return;
      const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
      if (!row || row.deleted_at) { oublier(ctx, id); return; }
      if (row.version === db.version) return;
      ranger(ctx, charger(ctx, row)); // charger() intègre l'écriture
      return;
    }
    const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
    if (!row || row.deleted_at) { fermer(ctx, m, 'gone'); return; }
    if (row.version !== m.version) integrer(ctx, m, row);
  } catch (e) { ctx.log?.warn?.('édition à plusieurs : écriture d’ailleurs', e?.message); }
}

// ------------------------------------------------------------ éditeurs, relais

/** Vue d'un éditeur pour les autres (identifiant d'onglet jamais montré). */
const vueEditeur = (e) => ({ site: e.site, userId: e.userId, name: e.name, sel: e.sel ?? null });

/**
 * Relaie un événement « coedit » aux éditeurs de l'entrée (sauf `site`, l'auteur) qui peuvent toujours la modifier.
 * ev : { site, by, ops?, sel? } ; la liste des éditeurs part avec (curseurs, départs). Rend le nombre d'envois.
 */
function relayer(ctx, m, ev, { editeurs = false } = {}) {
  const hub = ctx.hub;
  if (!hub) return 0;
  let row;
  try { row = ligne(ctx, m.id); } catch { return 0; }
  const ouverts = [...m.editeurs.values()];
  const out = { id: m.id, gen: m.gen, version: m.version, ...(ev.site ? { site: ev.site } : {}), ...(ev.by !== undefined ? { by: ev.by } : {}), ...(ev.ops ? { ops: ev.ops } : {}),
    ...(editeurs || ev.ops == null ? { editors: ouverts.map(vueEditeur) } : {}) };
  let n = 0;
  const deja = new Set();
  for (const c of hub.connections(m.cid)) {
    const a = c.actor;
    if (isGuest(a) && !canWriteEntry(a, row)) continue;
    // seulement les onglets qui ont rejoint l'édition de cette entrée (et pas celui qui envoie)
    const ed = ouverts.find((e) => e.userId === a.userId && e.tab && e.tab === c.tab);
    if (!ed || ed.site === ev.site) continue;
    if (!peutEditer(ctx, a, row)) continue;
    const cle = `${a.userId}:${c.tab}`;
    if (deja.has(cle)) continue;
    deja.add(cle);
    if (hub.send(c, 'coedit', out)) n++;
  }
  return n;
}

/** Retire les éditeurs sans connexion ouverte depuis ABSENT_MS (vérifié peu après chaque départ de connexion). */
function surveillerAbsents(ctx, cid) {
  const s = etatDe(ctx);
  if (![...s.docs.values()].some((m) => m.cid === cid && m.editeurs.size)) return;
  if (s.timers.has(cid)) return;
  const t = setTimeout(() => { s.timers.delete(cid); retirerAbsents(ctx, cid); }, ABSENT_MS + 500);
  t.unref?.();
  s.timers.set(cid, t);
}
/** @param {any} ctx @param {string} cid @param {number} [t] */
export function retirerAbsents(ctx, cid, t = Date.now()) {
  const s = etatDe(ctx);
  const conns = ctx.hub?.connections(cid) || [];
  let n = 0;
  for (const m of [...s.docs.values()].filter((x) => x.cid === cid)) {
    let parti = false;
    for (const e of [...m.editeurs.values()]) {
      const la = conns.some((c) => c.actor.userId === e.userId && c.tab && c.tab === e.tab);
      if (la) { e.absent = 0; continue; }
      if (!e.absent) e.absent = t;
      if (t - e.absent >= ABSENT_MS) { m.editeurs.delete(e.site); parti = true; n++; }
    }
    if (parti) apresDepart(ctx, m);
    else if ([...m.editeurs.values()].some((e) => e.absent)) surveillerAbsents(ctx, cid);
  }
  return n;
}
function apresDepart(ctx, m) {
  relayer(ctx, m, { site: '', by: null }, { editeurs: true });
  if (!m.editeurs.size) {
    if (m.dirty) enregistrer(ctx, m.id);
    ranger(ctx, m);
  }
}
/** Document sans éditeur et enregistré : retiré de la mémoire (il reste en base jusqu'à l'entretien de nuit). */
function ranger(ctx, m) { if (!m.editeurs.size && !m.dirty) etatDe(ctx).docs.delete(m.id); }
/** Document fermé (entrée supprimée) : éditeurs prévenus, rien d'enregistré. */
function fermer(ctx, m, raison) {
  const hub = ctx.hub;
  for (const c of hub?.connections(m.cid) || []) {
    if ([...m.editeurs.values()].some((e) => e.userId === c.actor.userId && e.tab === c.tab)) hub.send(c, 'coedit', { id: m.id, gen: m.gen, closed: raison });
  }
  oublier(ctx, m.id);
}
function oublier(ctx, id) {
  etatDe(ctx).docs.delete(id);
  ctx.db.prepare('DELETE FROM coedit_docs WHERE entry_id = ?').run(id);
}

// ------------------------------------------------------------ actions

const siteDe = (v) => { const s = String(v ?? ''); if (!SITE_RE.test(s)) throw bad('Éditeur invalide.'); return s; };
const tabDe = (v) => (v == null || v === '' ? null : TAB_RE.test(String(v)) ? String(v) : (() => { throw bad('Onglet invalide.'); })());
/** Ancre (curseur) : [compteur, site] | 0. */
function ancreDe(a) {
  if (a === 0 || a === null || a === undefined) return 0;
  if (Array.isArray(a) && a.length === 2 && Number.isSafeInteger(a[0]) && a[0] >= 1 && typeof a[1] === 'string' && a[1].length >= 1 && a[1].length <= 16) return [a[0], a[1]];
  throw bad('Curseur invalide.');
}
/** Sélection { a, f } (début, fin) ou null. */
const selDe = (v) => (v == null ? null : typeof v === 'object' ? { a: ancreDe(v.a), f: ancreDe(v.f ?? v.a) } : (() => { throw bad('Curseur invalide.'); })());

/**
 * POST …/entries/:id/coedit/join { site, tab?, sel? } : rejoindre l'édition. Rend l'état du document (à reprendre tel
 * quel par l'éditeur), sa génération, la version de l'entrée et les autres éditeurs.
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor @param {string} id @param {any} [body]
 */
export function rejoindre(ctx, actor, id, body = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const site = siteDe(b.site);
  const tab = tabDe(b.tab);
  const row = ligne(ctx, id);
  assertEditer(ctx, actor, row);
  const m = charger(ctx, row);
  const ex = m.editeurs.get(site);
  if (ex && ex.userId !== actor.userId) throw forbidden('Éditeur déjà pris.');
  if (!ex && m.editeurs.size >= EDITEURS_MAX) throw forbidden('Trop d’éditeurs sur cet élément.');
  m.editeurs.set(site, { site, userId: actor.userId, name: actor.user?.display_name || actor.user?.displayName || '', tab, sel: b.sel != null ? selDe(b.sel) : ex?.sel ?? null, at: Date.now(), absent: 0 });
  relayer(ctx, m, { site, by: actor.userId }, { editeurs: true });
  return {
    id: m.id, gen: m.gen, version: m.version, state: m.doc.etat(), text: m.doc.texte(),
    editors: [...m.editeurs.values()].filter((e) => e.site !== site).map(vueEditeur),
  };
}

/**
 * POST …/entries/:id/coedit/ops { site, gen, ops: [...], sel? } : opérations d'un éditeur (dans l'ordre où il les a
 * faites), appliquées puis relayées. Renvoi d'opérations déjà appliquées : sans effet. Rend { ok, applied, version }.
 * 409 coedit_resync : génération changée ou opération sans origine connue (l'éditeur rejoint et refusionne).
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor @param {string} id @param {any} [body]
 */
export function operations(ctx, actor, id, body = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const site = siteDe(b.site);
  const row = ligne(ctx, id);
  assertEditer(ctx, actor, row);
  const m = charger(ctx, row);
  if (String(b.gen || '') !== m.gen) throw resync('Le document a été recréé : reprends-le.', m.gen);
  const brutes = Array.isArray(b.ops) ? b.ops : [];
  if (brutes.length > OPS_MAX) throw bad('Trop d’opérations d’un coup.');
  const ops = brutes.map((op) => { try { return opValide(op, { site }); } catch (e) { throw bad(`Opération refusée : ${e.message}.`); } });
  const ed = m.editeurs.get(site);
  if (ed && ed.userId !== actor.userId) throw forbidden('Éditeur déjà pris.');
  // un éditeur qui envoie sans avoir rejoint (retour de coupure, serveur redémarré) est réinscrit
  const editeur = ed || { site, userId: actor.userId, name: actor.user?.display_name || actor.user?.displayName || '', tab: tabDe(b.tab), sel: null, at: Date.now(), absent: 0 };
  if (!ed && m.editeurs.size >= EDITEURS_MAX) throw forbidden('Trop d’éditeurs sur cet élément.');
  m.editeurs.set(site, editeur);
  editeur.at = Date.now(); editeur.absent = 0;
  // taille : le texte ne dépasse jamais la borne du corps d'une entrée
  const ajout = ops.reduce((n, op) => n + ('t' in op ? op.t.length : 0), 0);
  if (m.doc.texte().length + ajout > TEXTE_MAX && ajout > 0) throw bad('Texte trop long.');
  const appliquees = [];
  for (const op of ops) {
    let change;
    try { change = m.doc.appliquer(op, { strict: true }); } catch (e) {
      // ce qui précède est appliqué (et relayé) ; la suite attend que l'éditeur refusionne
      finir(ctx, m, actor, site, appliquees, b.sel);
      throw resync(`Opération sans origine connue (${e.message}) : reprends le document.`, m.gen);
    }
    if (change) appliquees.push(op);
  }
  finir(ctx, m, actor, site, appliquees, b.sel);
  return { ok: true, applied: appliquees.length, version: m.version };
}
/** Après des opérations : sélection notée, état gardé, relais, enregistrement planifié. */
function finir(ctx, m, actor, site, ops, sel) {
  const ed = m.editeurs.get(site);
  if (ed && sel !== undefined) ed.sel = selDe(sel);
  if (ops.length) {
    const t = now();
    if (!m.dirty) { m.dirty = true; m.dirtySince = t; }
    if (!m.seance) m.seance = t;
    m.authors = [actor.userId, ...m.authors.filter((x) => x !== actor.userId)].slice(0, 20);
    persister(ctx, m);
    planifierEnregistrement(ctx, m);
  }
  if (ops.length || sel !== undefined) relayer(ctx, m, { site, by: actor.userId, ops: ops.length ? compacter(ops) : undefined }, { editeurs: sel !== undefined || !ops.length });
}

/**
 * POST …/entries/:id/coedit/leave { site } : quitter l'édition. Le texte est enregistré tout de suite s'il ne l'est
 * pas encore (une révision par séance). Rend { ok, version }.
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor @param {string} id @param {any} [body]
 */
export function quitter(ctx, actor, id, body = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const site = siteDe(b.site);
  const row = ligne(ctx, id);
  assertWriteEntry(ctx, actor, row);
  const m = etatDe(ctx).docs.get(row.id);
  if (!m) return { ok: true, version: row.version };
  const ed = m.editeurs.get(site);
  if (ed && ed.userId === actor.userId) m.editeurs.delete(site);
  // enregistré tout de suite (celui qui part veut voir son texte dans la page)
  if (m.dirty) enregistrer(ctx, m.id);
  apresDepart(ctx, m);
  return { ok: true, version: m.version };
}

// ------------------------------------------------------------ enregistrement dans l'entrée

function planifierEnregistrement(ctx, m) {
  const t = Date.now();
  const limite = m.dirtySince ? Date.parse(m.dirtySince) + MAX_S * 1000 : t + MAX_S * 1000;
  const at = Math.max(t, Math.min(t + PAUSE_S * 1000, limite));
  try { planifier(ctx, 'coedition.enregistrer', { entryId: m.id }, { at, cle: `coedition.enregistrer:${m.id}`, maxAttempts: 3 }); } catch (e) {
    // planificateur absent (outil hors serveur) : minuterie en mémoire
    clearTimeout(m.saveTimer);
    m.saveTimer = setTimeout(() => { try { enregistrer(ctx, m.id); } catch { /* */ } }, at - t);
    m.saveTimer.unref?.();
  }
}

/** Auteur de l'enregistrement : le plus récent auteur de la séance qui peut toujours modifier l'entrée. */
function auteurPour(ctx, m, row) {
  for (const uid of m.authors) {
    const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    if (!user) continue;
    let a;
    try { a = actorFor(ctx, user, row.campaign_id); } catch { continue; }
    if (canWriteEntry(a, row) && !TYPES_EXCLUS.includes(row.type)) return a;
  }
  return null;
}

/**
 * Enregistre le texte du document dans l'entrée (s'il a changé) : entries.update avec la séance d'écriture (une
 * révision par séance). Corps transformé à l'enregistrement (liens [[…]] et @mentions résolus) : le document suit.
 * Rend { saved, version } ou { saved: false, reason }.
 * @param {any} ctx @param {string} id
 */
export function enregistrer(ctx, id) {
  const s = etatDe(ctx);
  let row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.deleted_at) { const m0 = s.docs.get(id); if (m0) fermer(ctx, m0, 'gone'); else oublier(ctx, id); return { saved: false, reason: 'gone' }; }
  const m = charger(ctx, row);
  if (m.saveTimer) { clearTimeout(m.saveTimer); m.saveTimer = null; }
  if (!m.dirty) return { saved: false, reason: 'clean', version: m.version };
  if (row.version !== m.version) integrer(ctx, m, row);
  const texte = m.doc.texte();
  if (texte === (row.body || '')) { m.dirty = false; m.dirtySince = null; m.base = texte; persister(ctx, m); return { saved: false, reason: 'same', version: m.version }; }
  const acteur = auteurPour(ctx, m, row);
  if (!acteur) {
    // plus personne de la séance ne peut écrire : le texte non enregistré est abandonné (l'entrée ne change pas)
    m.dirty = false; m.dirtySince = null;
    const ops = m.doc.vers(row.body || '');
    m.base = row.body || '';
    persister(ctx, m);
    if (ops.length) relayer(ctx, m, { site: s.site, by: null, ops });
    return { saved: false, reason: 'forbidden', version: m.version };
  }
  // séance terminée par un long silence : la suivante a sa propre révision
  if (m.seance && m.dirtySince && Date.parse(m.dirtySince) - Date.parse(m.seance) > SEANCE_MIN * 60_000) m.seance = m.dirtySince;
  const out = entries.update(ctx, acteur, row.id, { body: texte }, { ifVersion: row.version, seance: m.seance });
  row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  m.version = row.version;
  m.base = row.body || '';
  m.dirty = false; m.dirtySince = null;
  // corps transformé à l'enregistrement (liens résolus) : le document suit, les éditeurs aussi
  const apres = m.doc.texte();
  if (m.base !== texte) {
    const cible = fusionner(texte, apres, m.base);
    const ops = cible === apres ? [] : m.doc.vers(cible);
    if (ops.length) relayer(ctx, m, { site: s.site, by: null, ops });
    if (cible !== m.base) { m.dirty = true; m.dirtySince = now(); }
  } else if (apres !== texte) { m.dirty = true; m.dirtySince = now(); } // écrit pendant l'enregistrement
  persister(ctx, m);
  if (m.dirty) planifierEnregistrement(ctx, m);
  // la version change à chaque enregistrement : les éditeurs la suivent (titre et données gardent leur contrôle)
  relayer(ctx, m, { site: '', by: null }, { editeurs: true });
  ranger(ctx, m);
  return { saved: true, version: out.version };
}

/**
 * Tâche de nuit : documents oubliés (sans éditeur, enregistrés, inactifs depuis OUBLI_H heures) ; documents encore
 * « sales » (serveur arrêté pendant l'édition) enregistrés. Rend { enregistres, oublies }.
 * @param {any} ctx
 */
export function entretenir(ctx, t = Date.now()) {
  const s = etatDe(ctx);
  let enregistres = 0, oublies = 0;
  for (const r of ctx.db.prepare('SELECT entry_id, dirty, updated_at FROM coedit_docs').all()) {
    const m = s.docs.get(r.entry_id);
    if (m && m.editeurs.size) continue;
    if (r.dirty) { try { if (enregistrer(ctx, r.entry_id).saved) enregistres++; } catch (e) { ctx.log?.warn?.('édition à plusieurs : enregistrement', e?.message); } continue; }
    if (t - Date.parse(r.updated_at) >= OUBLI_H * 3600_000) { oublier(ctx, r.entry_id); oublies++; }
  }
  return { enregistres, oublies };
}

/** Éditeurs ouverts (tests, diagnostic). @param {any} ctx @param {string} id */
export function editeurs(ctx, id) { return [...(etatDe(ctx).docs.get(id)?.editeurs.values() || [])].map(vueEditeur); }

definirTache('coedition.enregistrer', { maxAttempts: 3, run(ctx, payload) { return enregistrer(ctx, payload?.entryId); } });
definirTache('coedition.entretien', { maxAttempts: 2, run(ctx) { return entretenir(ctx); } });

/** Démarrage du serveur : entretien de nuit (et rattrapage des documents non enregistrés au redémarrage). */
export function planifierCoedition(ctx) {
  recurrente(ctx, 'coedition.entretien', 24 * 3600, { heure: 4 });
  if (ctx.db.prepare('SELECT 1 FROM coedit_docs WHERE dirty = 1 LIMIT 1').get()) planifier(ctx, 'coedition.entretien', {}, { delaiSec: 5, cle: 'coedition.entretien:demarrage' });
}

/** Pour les tests : vider l'état en mémoire (comme un redémarrage du serveur). @param {any} ctx */
export function oublierMemoire(ctx) { const s = etatDe(ctx); s.docs.clear(); s.site = 'srv' + nouveauSite().slice(0, 6); }
