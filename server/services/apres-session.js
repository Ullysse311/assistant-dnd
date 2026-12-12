// 4.0 (table-joueurs-2) : « Après la session » et index de la campagne pour Claude.
//
// - analyser : notes collées (ou tapées à côté d'une note vocale) → noms déjà connus (fiches LISIBLES par l'acteur :
//   entryReadableSql, jamais le privé d'un autre) et noms nouveaux proposés par type, SANS IA (shared/apres-session.js) ;
// - creer : pages communes créées en lot (entries.create : règles, modules et traces habituels ; une page au même titre
//   déjà lisible est reprise, jamais doublée), liens [[entry:…]] posés dans le résumé (seulement vers des pages
//   communes : pas de lien mort chez les autres), résumé ajouté au journal de la session (entrée `session` commune,
//   version vérifiée) ; le texte tapé à côté d'une note vocale rejoint cette note (privée, à son auteur) ;
// - index : ce qui existe dans la campagne, en peu de mots, pour le connecteur (campaign_index) : mêmes droits.
// Les deux modes (campagne normale et tenue par les joueurs) : tout membre joueur ou MJ ; jamais un invité, ni l'écran
// de table. Aucune migration, aucun appel à une IA.
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import { str } from '../lib/validate.js';
import { canReadEntry, canWriteEntry, entryReadableSql, sqlParams } from '../lib/perms.js';
import { assertTypeOn } from '../lib/modules.js';
import * as entries from './entries.js';
import * as characters from './characters.js';
import { reperer, lier, mots, nomPropre, TYPES_NOUVEAUX, TYPES_CONNUS, MAX_TEXTE, MAX_CREER } from '../../shared/apres-session.js';
import { tenuePublique } from '../../shared/tenue.js';

const QUETES_OUVERTES = ['open', 'active', 'personal'];
const cle = (titre) => mots(titre).map((x) => x.m).join(' ');
const IN = (l) => l.map((t) => `'${t}'`).join(',');

function membreActif(actor) {
  if (!actor || actor.display || actor.readOnly || !(actor.role === 'player' || actor.role === 'gm')) throw forbidden('Réservé aux membres qui écrivent dans la campagne.');
}
function sessionLisible(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.type !== 'session' || row.deleted_at || !canReadEntry(ctx, actor, row)) throw notFound('Session introuvable.');
  return row;
}
/** Fiches lisibles par l'acteur (types reconnus), les plus récentes d'abord. */
function fichesLisibles(ctx, actor, types = TYPES_CONNUS, limit = 4000) {
  return ctx.db.prepare(`SELECT e.id, e.title, e.type, e.visibility FROM entries e WHERE e.campaign_id = @cid AND e.type IN (${IN(types)}) AND ${entryReadableSql('e')} ORDER BY e.updated_at DESC LIMIT ${limit}`)
    .all({ ...sqlParams(actor), cid: actor.campaignId });
}
/** Noms jamais proposés comme nouveaux : membres, personnages que l'acteur voit, MJ hors Grimoire. */
function nomsAIgnorer(ctx, actor) {
  const out = [];
  for (const m of ctx.db.prepare('SELECT u.display_name, u.username FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ?').all(actor.campaignId)) out.push(m.display_name, m.username);
  for (const c of characters.list(ctx, actor)) out.push(c.name);
  const st = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(actor.campaignId)?.settings);
  if (st?.mjHors) out.push(String(st.mjHors));
  return out.filter(Boolean);
}
/** Note vocale de l'acteur (la sienne seulement), ou 404. */
function maNoteVocale(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.type !== 'note' || parseJson(row.data)?.kind !== 'voice' || row.deleted_at || row.campaign_id !== actor.campaignId || row.owner_id !== actor.userId) throw notFound('Note vocale introuvable.');
  return row;
}
const texteDe = (v, name = 'notes') => str(v ?? '', { name, max: MAX_TEXTE, trim: false });

/**
 * Repérage sans IA dans des notes d'après session.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} sessionId
 * @param {{ texte?: any, noteVocaleId?: any }} input
 */
export function analyser(ctx, actor, sessionId, { texte, noteVocaleId } = {}) {
  membreActif(actor);
  const s = sessionLisible(ctx, actor, sessionId);
  const t = texteDe(texte);
  const note = noteVocaleId ? maNoteVocale(ctx, actor, noteVocaleId) : null;
  const r = reperer(t, fichesLisibles(ctx, actor), { ignorer: nomsAIgnorer(ctx, actor) });
  // types qu'on peut créer dans cette campagne (un type d'un module éteint n'est pas proposé)
  const types = TYPES_NOUVEAUX.filter((ty) => { try { assertTypeOn(ctx, actor.campaignId, ty); return true; } catch { return false; } });
  return {
    session: { id: s.id, title: s.title, status: parseJson(s.data)?.status || null },
    connus: r.connus,
    nouveaux: r.nouveaux.map((n) => (types.includes(n.type) ? n : { ...n, type: types.includes('npc') ? 'npc' : types[0] || n.type })),
    types,
    noteVocale: note ? { id: note.id, title: note.title } : null,
  };
}

/**
 * Crée en lot les pages choisies, pose les liens et ajoute le résumé au journal de la session.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} sessionId
 * @param {{ texte?: any, resume?: any, items?: any, noteVocaleId?: any }} input
 */
export function creer(ctx, actor, sessionId, { texte, resume, items, noteVocaleId } = {}) {
  membreActif(actor);
  const s = sessionLisible(ctx, actor, sessionId);
  if (parseJson(s.data)?.status === 'live') throw new AppError(409, 'session_live', 'Cette session est en cours : termine-la d’abord (son résumé remplace le journal).');
  const t = texteDe(texte);
  const res = resume === undefined || resume === null ? t : texteDe(resume, 'résumé');
  const note = noteVocaleId ? maNoteVocale(ctx, actor, noteVocaleId) : null;
  if (items !== undefined && !Array.isArray(items)) throw bad('Liste de pages attendue.');
  const choix = [];
  const vus = new Set();
  for (const it of (items || [])) {
    const nom = nomPropre(it?.nom);
    if (!nom) continue;
    const type = String(it?.type || '');
    if (!TYPES_NOUVEAUX.includes(type)) throw bad(`Type inconnu : ${type.slice(0, 20)}.`);
    const k = cle(nom);
    if (!k || vus.has(k)) continue;
    vus.add(k);
    choix.push({ nom, type, k, extrait: str(it?.extrait ?? '', { name: 'extrait', max: 500 }) });
  }
  if (choix.length > MAX_CREER) throw bad(`Au plus ${MAX_CREER} pages à la fois.`, 'too_many');
  if (!choix.length && !res.trim() && !(note && t.trim())) throw bad('Rien à créer ni à ajouter au journal.', 'nothing');
  if (res.trim() && !canWriteEntry(actor, s)) throw forbidden('Tu ne peux pas écrire dans le journal de cette session.');
  for (const ty of new Set(choix.map((c) => c.type))) assertTypeOn(ctx, actor.campaignId, ty);
  const lien = `[[entry:${s.id}|${String(s.title || '').replace(/[[\]|\n]/g, ' ')}]]`;
  const en = actor.user?.lang === 'en';
  const out = ctx.db.transaction(() => {
    // pages : reprises si une page au même titre est déjà lisible (même type d'abord), créées sinon (communes, à plusieurs)
    const lisibles = fichesLisibles(ctx, actor);
    const pages = [];
    for (const c of choix) {
      const memes = lisibles.filter((e) => cle(e.title) === c.k);
      const deja = memes.find((e) => e.type === c.type) || memes[0];
      if (deja) { pages.push({ id: deja.id, title: deja.title, type: deja.type, visibility: deja.visibility, reprise: true }); continue; }
      const body = `${c.extrait ? `${c.extrait}\n\n` : ''}${lien}`;
      const e = entries.create(ctx, actor, { type: c.type, title: c.nom, body, visibility: 'group', collab: true });
      pages.push({ id: e.id, title: e.title, type: e.type, visibility: e.visibility, reprise: false });
    }
    // liens du résumé : pages communes seulement (créées, reprises, ou déjà connues), une fiche par titre
    const cibles = [...lisibles.filter((e) => e.visibility === 'group'), ...pages.filter((p) => p.visibility === 'group' && !p.reprise)];
    const lie = lier(res, cibles);
    let journal = null;
    if (res.trim()) {
      const cur = ctx.db.prepare('SELECT body, version FROM entries WHERE id = ?').get(s.id);
      const qui = actor.user?.displayName || '';
      const titre = `### ${en ? 'After the session' : 'Après la session'}${qui ? ` — ${qui}` : ''}`;
      const body = `${String(cur.body || '').trimEnd()}${cur.body && String(cur.body).trim() ? '\n\n' : ''}${titre}\n\n${lie.texte.trim()}`;
      journal = entries.update(ctx, actor, s.id, { body }, { ifVersion: cur.version });
    }
    // texte tapé à côté d'une note vocale : il rejoint la note (privée, à son auteur)
    if (note && t.trim()) {
      const v = ctx.db.prepare('SELECT version FROM entries WHERE id = ?').get(note.id).version;
      entries.update(ctx, actor, note.id, { body: t }, { ifVersion: v });
    }
    return { pages, lies: lie.lies.length, journal };
  })();
  return {
    session: { id: s.id, title: s.title, version: out.journal?.version ?? s.version },
    crees: out.pages.filter((p) => !p.reprise).map(({ reprise: _r, ...p }) => p),
    reprises: out.pages.filter((p) => p.reprise).map(({ reprise: _r, ...p }) => p),
    lies: out.lies,
    journal: !!out.journal,
    noteVocale: note && t.trim() ? note.id : null,
  };
}

/**
 * Ce qui existe dans la campagne, en peu de mots (connecteur : campaign_index) : fiches par type (titres et
 * identifiants, lisibles par l'acteur), quêtes ouvertes, dernière session, personnages (dont ceux hors Grimoire),
 * tenue de la campagne. Bornes : `max` fiches par type.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ types?: string[], max?: number }} [o]
 */
export function index(ctx, actor, { types, max = 150 } = {}) {
  const tys = Array.isArray(types) && types.length ? TYPES_CONNUS.filter((x) => types.includes(x)) : [...TYPES_CONNUS];
  const lim = Math.max(1, Math.min(500, Number(max) || 150));
  const p = { ...sqlParams(actor), cid: actor.campaignId };
  const fiches = {};
  const totaux = {};
  for (const ty of tys) {
    const rows = ctx.db.prepare(`SELECT e.id, e.title, e.visibility, e.data_status AS status FROM entries e WHERE e.campaign_id = @cid AND e.type = @ty AND ${entryReadableSql('e')} ORDER BY e.title COLLATE NOCASE LIMIT ${lim + 1}`).all({ ...p, ty });
    totaux[ty] = rows.length > lim ? ctx.db.prepare(`SELECT COUNT(*) n FROM entries e WHERE e.campaign_id = @cid AND e.type = @ty AND ${entryReadableSql('e')}`).get({ ...p, ty }).n : rows.length;
    fiches[ty] = rows.slice(0, lim).map((r) => ({ id: r.id, title: r.title, visibility: r.visibility, ...(ty === 'quest' ? { status: r.status || 'open' } : {}) }));
  }
  const quetes = ctx.db.prepare(`SELECT e.id, e.title, e.data_status AS status FROM entries e WHERE e.campaign_id = @cid AND e.type = 'quest' AND (e.data_status IS NULL OR e.data_status IN (${IN(QUETES_OUVERTES)})) AND ${entryReadableSql('e')} ORDER BY e.updated_at DESC LIMIT 30`).all(p)
    .map((r) => ({ id: r.id, title: r.title, status: r.status || 'open' }));
  const ses = ctx.db.prepare(`SELECT e.id, e.title, e.data, e.created_at, e.body FROM entries e WHERE e.campaign_id = @cid AND e.type = 'session' AND ${entryReadableSql('e')} ORDER BY e.created_at DESC LIMIT 1`).get(p);
  const sd = ses ? parseJson(ses.data) : null;
  const derniere = ses ? { id: ses.id, title: ses.title, number: sd?.number ?? null, status: sd?.status || null, date: sd?.date || ses.created_at.slice(0, 10), endedAt: sd?.endedAt || null, journal: !!String(ses.body || '').trim() } : null;
  const persos = characters.list(ctx, actor).filter((c) => !c.pregen?.free).map((c) => ({ id: c.id, name: c.name, status: c.status, ...(c.hors ? { hors: true, joueur: c.hors.joueur || '', classe: c.hors.classe || '' } : { ownerName: c.ownerName || '' }), ...(c.level != null ? { level: c.level } : {}) }));
  const camp = ctx.db.prepare('SELECT name, settings FROM campaigns WHERE id = ?').get(actor.campaignId);
  const tenue = tenuePublique(parseJson(camp?.settings), actor.userId);
  return {
    campaign: { id: actor.campaignId, name: camp?.name || '', playersRun: tenue.joueurs, gmOutside: tenue.mjHors },
    entries: fiches, totals: totaux, openQuests: quetes, lastSession: derniere, characters: persos,
  };
}
