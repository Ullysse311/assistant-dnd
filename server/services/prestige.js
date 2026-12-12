// Cosmétiques gagnés en jouant (3.1, VP39) : cadres de portrait, auras, titres et signatures du critique débloqués par les
// succès du groupe de la campagne (services/achievements.js compute), vitrine de chaque personnage, titres maison du MJ.
// Rien ne s'achète, jamais : aucun prix, aucune monnaie, aucune boutique ne touche à ces cosmétiques.
//
// Où c'est rangé (aucune migration) :
// - la vitrine d'un personnage : sheet.vitrine = { frame?, aura?, title?, titleText? }, écrite seulement ici (la fiche
//   envoyée par le joueur garde celle qui est enregistrée : services/characters.js updateSheet), avec une révision
//   (annulable comme toute modification de la fiche) ;
// - un titre maison : une entrée « achievement » de la campagne écrite par un MJ, data.kind = 'title', data.chars = les
//   personnages à qui il l'accorde ; visible du groupe (un titre se porte en public). Un titre écrit par un joueur
//   n'est jamais reconnu (le serveur vérifie que l'auteur est MJ de la campagne).
// Catalogue et règles : shared/prestige.js (pur, partagé avec le client).
import { parseJson } from '../db/index.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import { compute } from './achievements.js';
import { create as createEntry, update as updateEntry } from './entries.js';
import { saveSheetAs } from './characters.js';
import { COSMETIQUES, GENRES, TITRE_MJ, debloques, titresMaison, verifierVitrine, lireVitrine } from '../../shared/prestige.js';

const TITRE_MAX = 60;

/** Succès du groupe (liste de compute) ; [] quand le module Trophées est éteint (rien n'est alors débloqué). */
function succesDe(ctx, actor, lang) {
  if (!moduleOn(ctx, actor.campaignId, 'trophees')) return [];
  return compute(ctx, actor, { lang });
}

/** Entrées « titre maison » de la campagne écrites par un MJ, au format de titresMaison. */
function entreesTitres(ctx, cid) {
  return ctx.db.prepare(`SELECT e.id, e.title, e.data, e.owner_id, m.role FROM entries e LEFT JOIN memberships m ON m.campaign_id = e.campaign_id AND m.user_id = e.owner_id
    WHERE e.campaign_id = ? AND e.type = 'achievement' AND e.deleted_at IS NULL ORDER BY e.created_at`).all(cid)
    .map((r) => ({ id: r.id, title: r.title, ownerIsGm: r.role === 'gm', data: parseJson(r.data) }))
    .filter((e) => e.data?.kind === 'title');
}

/** Ligne d'un personnage de la campagne (avec le nom de son joueur), ou 404. */
function ligne(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  return row;
}

/**
 * GET …/prestige : ce que la campagne a débloqué, le catalogue (chaque cosmétique avec le succès qui le donne), mes
 * personnages et leur vitrine (avec leurs titres maison) ; pour le MJ, les titres maison de la campagne.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {{ lang?: string }} [o]
 */
export function etat(ctx, actor, { lang } = {}) {
  const succes = succesDe(ctx, actor, lang);
  const unlocked = debloques(succes);
  const names = Object.fromEntries(succes.map((a) => [a.id, a.title]));
  const earned = new Set(succes.filter((a) => a.earned).map((a) => a.id));
  /** @type {Record<string, { id: string, by: string, earned: boolean }[]>} */
  const catalogue = {};
  for (const g of GENRES) catalogue[g] = COSMETIQUES[g].map((c) => ({ id: c.id, by: c.by, earned: earned.has(c.by) }));
  const titres = entreesTitres(ctx, actor.campaignId);
  const mine = ctx.db.prepare("SELECT id, name, status, sheet FROM characters WHERE campaign_id = ? AND owner_id = ? AND json_extract(sheet, '$.hors') IS NULL ORDER BY status = 'active' DESC, updated_at DESC").all(actor.campaignId, actor.userId)
    .map((c) => ({ id: c.id, name: c.name, status: c.status, vitrine: lireVitrine(parseJson(c.sheet).vitrine), maison: titresMaison(titres, c.id) }));
  const out = { off: !moduleOn(ctx, actor.campaignId, 'trophees'), unlocked, names, catalogue, characters: mine };
  if (actor.isGm) out.titles = titres.filter((t) => t.ownerIsGm).map((t) => ({ id: t.id, text: t.title, chars: (t.data.chars || []).filter((x) => typeof x === 'string') }));
  return out;
}

/**
 * PUT …/characters/:id/vitrine { frame, aura, title } : le joueur du personnage choisit parmi ce que la campagne a
 * débloqué (et les titres maison accordés à ce personnage). Chaîne vide ou null : place vide.
 */
export function setVitrine(ctx, actor, id, input = {}) {
  const row = ligne(ctx, actor, id);
  if (row.owner_id !== actor.userId) throw forbidden('Seul le joueur de ce personnage choisit sa vitrine.');
  const unlocked = debloques(succesDe(ctx, actor));
  const maison = titresMaison(entreesTitres(ctx, actor.campaignId), row.id);
  const v = verifierVitrine(input, unlocked, maison);
  if (!v.ok) throw bad('Ce cosmétique n’est pas encore débloqué dans cette campagne.', 'locked', { genre: v.genre, id: v.id });
  const sheet = parseJson(row.sheet);
  const vitrine = Object.keys(v.vitrine).length ? v.vitrine : undefined;
  if (JSON.stringify(sheet.vitrine || null) === JSON.stringify(vitrine || null)) return { vitrine: lireVitrine(sheet.vitrine) };
  if (vitrine) sheet.vitrine = vitrine; else delete sheet.vitrine;
  saveSheetAs(ctx, actor, row, sheet, { q: actor.user?.lang === 'en' ? 'Showcase changed' : 'Vitrine changée', d: '', i18n: { fr: { q: 'Vitrine changée', d: '' }, en: { q: 'Showcase changed', d: '' } } });
  return { vitrine: lireVitrine(vitrine) };
}

/** Personnages actifs ou non de la campagne parmi une liste d'identifiants (les autres sont ignorés). */
function persosDe(ctx, cid, chars) {
  if (!Array.isArray(chars)) return [];
  const ids = [...new Set(chars.filter((x) => typeof x === 'string').slice(0, 50))];
  if (!ids.length) return [];
  const ok = new Set(ctx.db.prepare(`SELECT id FROM characters WHERE campaign_id = ? AND id IN (${ids.map(() => '?').join(',')})`).all(cid, ...ids).map((r) => r.id));
  return ids.filter((x) => ok.has(x));
}

/** Retire un titre maison de la vitrine des personnages qui le portaient et ne l'ont plus (ou met son texte à jour). */
function suivreTitre(ctx, actor, entryId, chars, text) {
  const key = `${TITRE_MJ}${entryId}`;
  const rows = ctx.db.prepare('SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.campaign_id = ?').all(actor.campaignId);
  for (const row of rows) {
    const sheet = parseJson(row.sheet);
    if (sheet.vitrine?.title !== key) continue;
    if (chars.includes(row.id) && text != null && sheet.vitrine.titleText === text) continue;
    if (chars.includes(row.id) && text != null) sheet.vitrine = { ...sheet.vitrine, titleText: text };
    else { const { title: _t, titleText: _x, ...rest } = sheet.vitrine; if (Object.keys(rest).length) sheet.vitrine = rest; else delete sheet.vitrine; }
    saveSheetAs(ctx, actor, row, sheet, { q: 'Vitrine changée', d: '', i18n: { fr: { q: 'Vitrine changée', d: '' }, en: { q: 'Showcase changed', d: '' } } });
  }
}

/**
 * POST …/prestige/titles { text, chars } (MJ) : crée un titre maison et l'accorde à ces personnages de la campagne.
 * @returns {{ id: string, text: string, chars: string[] }}
 */
export function createTitle(ctx, actor, input = {}) {
  if (!actor.isGm) throw forbidden('Seul le MJ crée un titre maison.');
  assertModule(ctx, actor, 'trophees');
  const text = str(input.text, { name: 'titre', min: 1, max: TITRE_MAX });
  const chars = persosDe(ctx, actor.campaignId, input.chars);
  const e = createEntry(ctx, actor, { type: 'achievement', title: text, visibility: 'group', data: { kind: 'title', chars, icon: 'laurel' } });
  return { id: e.id, text, chars };
}

/** PUT …/prestige/titles/:id { text?, chars? } (MJ) : renomme le titre ou change les personnages qui le portent. */
export function updateTitle(ctx, actor, id, input = {}) {
  if (!actor.isGm) throw forbidden('Seul le MJ accorde un titre maison.');
  assertModule(ctx, actor, 'trophees'); // comme la création (les titres maison sont des succès : module éteint, 403 module_off)
  const t = entreesTitres(ctx, actor.campaignId).find((x) => x.id === id && x.ownerIsGm);
  if (!t) throw notFound('Titre introuvable.');
  const text = input.text !== undefined ? str(input.text, { name: 'titre', min: 1, max: TITRE_MAX }) : t.title;
  const chars = input.chars !== undefined ? persosDe(ctx, actor.campaignId, input.chars) : (t.data.chars || []);
  updateEntry(ctx, actor, id, { title: text, data: { ...t.data, chars } });
  suivreTitre(ctx, actor, id, chars, text);
  return { id, text, chars };
}

// ------------------------------------------------------------ signatures gagnées, pour les dés (services/dice.js)
const CACHE_MS = 15000;
/** @type {WeakMap<object, Map<string, { at: number, sigs: string[] }>>} */
const cacheSigs = new WeakMap();
/**
 * Signatures du critique débloquées dans une campagne (gardées 15 s : les dés de chaque jet les relisent).
 * @param {import('../lib/types.js').Ctx} ctx @param {string} campaignId
 */
export function signaturesDebloquees(ctx, campaignId) {
  let m = cacheSigs.get(ctx);
  if (!m) { m = new Map(); cacheSigs.set(ctx, m); }
  const hit = m.get(campaignId);
  const t = Date.now();
  if (hit && t - hit.at < CACHE_MS) return hit.sigs;
  const sigs = moduleOn(ctx, campaignId, 'trophees') ? debloques(compute(ctx, { campaignId, user: null })).sigs : [];
  m.set(campaignId, { at: t, sigs });
  return sigs;
}
/** Oublie les signatures gardées (un succès vient d'être obtenu, ou un test). */
export function oublierSignatures(ctx) { cacheSigs.delete(ctx); }

