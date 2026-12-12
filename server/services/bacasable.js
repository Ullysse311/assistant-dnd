// Premiers pas en bac à sable (3.2, lot 10, UX7). Chaque compte peut ouvrir UNE campagne d'essai privée, guidée selon le
// rôle choisi (joueur ou MJ) : un personnage d'exemple, un PNJ, une petite carte avec ses jetons et un faux combat en
// cours. Aucune migration : la campagne est marquée dans ses réglages (`settings.bac = { owner, role, at, fait }`), clé
// que seul ce service écrit (campaigns.checkSettings la retire de toute écriture des réglages).
//
// Isolement (QA5) :
//  - le compte en est le seul membre, et le reste : aucune invitation (campaigns.createInvite), ni transmission, ni clone
//    (services/lifecycle.js), ni présentation sur la page publique ; un compte ne lit que les campagnes dont il est membre ;
//  - l'administration ne la voit pas comme une campagne du serveur (admin.listAllCampaigns, membershipsOf, tableau de
//    bord, quotas.activeCreated : elle ne consomme pas le droit de créer des campagnes d'un MJ autonome) ;
//  - quotas : une à la fois, BAC_LIMITES.parJour créations par jour et par compte (en mémoire, comme les autres limites
//    de fréquence), 5 Mo de fichiers et aucune requête d'IA payée par une clé partagée (campaign_quotas).
// Supprimer l'essai efface tout d'un geste : la campagne (et en cascade ses membres, fiches, entrées, combats, fichiers
// déclarés…), les fichiers envoyés sur le disque et les lignes sans clé étrangère (notifications, temps réel, secrets).
import { newId, now } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { actorFor } from '../lib/perms.js';
import { bacDeCampagne } from '../lib/bac.js';
import { applyQuota } from './quotas.js';
import { unlinkUpload } from './assets.js';
import * as entries from './entries.js';
import { createSync as creerFiche, loadRules } from './characters.js';
import { start as lancerCombat } from './combat.js';
import { op as plateau } from './board.js';
import { BAC_ROLES, BAC_LIMITES, bacDe, faitesPropres, etapesDe } from '../../shared/bacasable.js';
import { DEFAULT_RULESET } from '../../shared/rulesets.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { cellCenter } from '../../shared/mapdata.js';

/** La campagne d'essai du compte (ligne), ou null. */
function ligneDe(ctx, userId) {
  return ctx.db.prepare(`SELECT c.id, c.settings, c.created_at FROM campaigns c JOIN memberships m ON m.campaign_id = c.id AND m.user_id = ?
    WHERE json_extract(c.settings, '$.bac.owner') = ? ORDER BY c.created_at DESC LIMIT 1`).get(userId, userId) || null;
}
/**
 * Forme rendue au client : { campaignId, role, createdAt, fait, cibles } ou null. `cibles` : ce que le guide ouvre
 * (le PNJ, la carte et le personnage d'exemple encore là ; null s'ils ont été supprimés entre-temps).
 */
function forme(ctx, row) {
  if (!row) return null;
  const b = bacDe(parseJson(row.settings));
  if (!b) return null;
  const premiere = (type) => ctx.db.prepare('SELECT id FROM entries WHERE campaign_id = ? AND type = ? AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1').pluck().get(row.id, type) || null;
  const cibles = { pnj: premiere('npc'), carte: premiere('map'), perso: premierPerso(ctx, row.id) };
  return { campaignId: row.id, role: b.role, createdAt: b.at || row.created_at, fait: faitesPropres(b.role, b.fait), cibles };
}
/** Campagne d'essai du compte connecté (GET /me/sandbox). @param {any} ctx @param {any} user */
export function etat(ctx, user) {
  return { sandbox: forme(ctx, ligneDe(ctx, user.id)), roles: BAC_ROLES };
}

// ------------------------------------------------------------ limite de fréquence (en mémoire ; ctx.config.bacParJour : tests)
const JOUR_MS = 86400e3;
/** @param {any} ctx @param {string} userId */
function compterCreation(ctx, userId) {
  if (!ctx.bacMem) ctx.bacMem = new Map();
  const t = Date.now();
  const l = (ctx.bacMem.get(userId) || []).filter((x) => t - x < JOUR_MS);
  if (l.length >= (ctx.config?.bacParJour ?? BAC_LIMITES.parJour)) throw new AppError(429, 'sandbox_rate', 'Trop de campagnes d’essai aujourd’hui : réessaie demain.');
  l.push(t);
  ctx.bacMem.set(userId, l);
  if (ctx.bacMem.size > 5000) ctx.bacMem.delete(ctx.bacMem.keys().next().value);
}

// ------------------------------------------------------------ contenu de l'essai (générique, dans la langue du compte)
const TEXTES = {
  fr: {
    campagne: 'Campagne d’essai', perso: 'Lysa',
    pnj: 'Orvane, l’aubergiste',
    pnjCorps: 'Aubergiste du Gué-aux-Saules. Elle entend tout ce qui se dit à ses tables et vend ses nouvelles contre un bon repas.\n\nC’est un PNJ d’exemple : modifie-le, commente-le, ou crée le tien.',
    carte: 'La crypte du gué', combat: 'Embuscade dans la crypte', gob: 'Gobelin',
    note: 'Bienvenue dans ta campagne d’essai',
    noteCorps: 'Tout ce que tu fais ici reste ici : personne d’autre ne voit cette campagne. Essaie, casse, recommence, puis supprime-la d’un geste.',
  },
  en: {
    campagne: 'Practice campaign', perso: 'Lysa',
    pnj: 'Orvane, the innkeeper',
    pnjCorps: 'Innkeeper at Willow Ford. She hears everything said at her tables and trades news for a good meal.\n\nThis is a sample NPC: edit it, comment on it, or create your own.',
    carte: 'The ford crypt', combat: 'Ambush in the crypt', gob: 'Goblin',
    note: 'Welcome to your practice campaign',
    noteCorps: 'Everything you do here stays here: nobody else sees this campaign. Try things, break them, start over, then delete it in one go.',
  },
};

/**
 * Ouvre la campagne d'essai du compte (POST /me/sandbox { role }). Une seule à la fois (409 sandbox_exists avec son
 * identifiant), quelques-unes par jour. Rien n'est demandé à l'administrateur : ni droit de créer, ni quota d'un MJ.
 * @param {any} ctx @param {any} user @param {{ role?: string }} [input]
 */
export async function creer(ctx, user, { role } = {}) {
  if (!user?.id || user.disabled) throw forbidden();
  const r = oneOf(role || 'player', BAC_ROLES, { name: 'rôle' });
  const deja = ligneDe(ctx, user.id);
  if (deja) throw new AppError(409, 'sandbox_exists', 'Tu as déjà une campagne d’essai.', { campaignId: deja.id });
  compterCreation(ctx, user.id);
  const lang = user.lang === 'en' ? 'en' : 'fr';
  const T = TEXTES[lang];
  const R = await loadRules();
  const id = newId();
  const t = now();
  const settings = { ruleset: DEFAULT_RULESET, lang, bac: { owner: user.id, role: r, at: t, fait: [] } };
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(id, T.campagne, toJson(settings), t, user.id);
    ctx.db.prepare('INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(id, user.id, r, t);
    applyQuota(ctx, id, { storageMb: BAC_LIMITES.placeMo, aiCalls: BAC_LIMITES.appelsIa, aiPeriod: 'month' }, null);
  })();
  try {
    // le contenu est posé avec les droits du MJ (monstres, carte, combat), quel que soit le rôle choisi pour l'essai
    remplir(ctx, { ...actorFor(ctx, user, id), role: 'gm', isGm: true }, T, R, lang);
  } catch (e) {
    // contenu impossible à poser : rien ne reste d'une campagne à moitié faite
    effacer(ctx, id);
    throw e;
  }
  ctx.db.prepare('UPDATE memberships SET prefs = ? WHERE campaign_id = ? AND user_id = ?').run(toJson({ activeCharacter: premierPerso(ctx, id) }), id, user.id);
  return forme(ctx, ligneDe(ctx, user.id));
}
const premierPerso = (ctx, cid) => ctx.db.prepare('SELECT id FROM characters WHERE campaign_id = ? ORDER BY created_at LIMIT 1').pluck().get(cid) || null;

/** Personnage d'exemple, PNJ, note d'accueil, carte avec ses jetons, combat en cours relié à la carte. */
function remplir(ctx, actor, T, R, lang) {
  const sheet = R.newSheet({ name: T.perso, class: 'fighter', species: 'human', level: 3 }, { lang });
  const perso = creerFiche(ctx, actor, { name: T.perso, sheet, shareGroup: 'full' }, sheet);
  entries.create(ctx, actor, { type: 'note', title: T.note, body: T.noteCorps, visibility: 'private', pinned: true });
  entries.create(ctx, actor, { type: 'npc', title: T.pnj, body: T.pnjCorps, visibility: 'group', data: { attitude: 'friendly', role: lang === 'en' ? 'Innkeeper' : 'Aubergiste' } });
  const m = generate({ type: 'dungeon', cols: 18, rows: 14, seed: 'bac-a-sable', algo: 2 }); // salle rectangulaire : les jetons y tiennent
  const carte = entries.create(ctx, actor, { type: 'map', title: T.carte, body: '', visibility: 'group', data: modelToData(m, { fog: false }) });
  // trois cases de sol de la première salle : le personnage et deux gobelins
  const room = m.rooms[0] || { x: 1, y: 1, w: 4, h: 3 };
  const at = (dx, dy) => { const [x, y] = cellCenter(m, (room.y + dy) * m.cols + room.x + dx); return { x, y }; };
  const combat = lancerCombat(ctx, actor, {
    name: T.combat,
    combatants: [
      { characterId: perso.id, init: 15 },
      { name: `${T.gob} 1`, srd: { id: 'goblin-warrior' }, hp: 10, ac: 15, init: 12 },
      { name: `${T.gob} 2`, srd: { id: 'goblin-warrior' }, hp: 10, ac: 15, init: 8 },
    ],
  });
  const ids = combat.order.map((c) => c.id);
  const lie = (nom) => combat.order.find((c) => c.name === nom)?.id || null;
  plateau(ctx, actor, carte.id, {
    op: 'add',
    tokens: [
      { id: 'bacpc', k: 'pc', name: T.perso, ...at(0, 0), size: 'M', ctrl: actor.userId, charId: perso.id, color: 'green' },
      { id: 'bacg1', k: 'monster', name: `${T.gob} 1`, ...at(Math.min(2, room.w - 1), Math.min(1, room.h - 1)), size: 'S', srd: 'goblin-warrior' },
      { id: 'bacg2', k: 'monster', name: `${T.gob} 2`, ...at(Math.min(3, room.w - 1), 0), size: 'S', srd: 'goblin-warrior' },
    ],
  });
  plateau(ctx, actor, carte.id, { op: 'settings', playersMove: true });
  const liens = [{ id: 'bacpc', combatantId: combat.order.find((c) => c.characterId === perso.id)?.id }, { id: 'bacg1', combatantId: lie(`${T.gob} 1`) }, { id: 'bacg2', combatantId: lie(`${T.gob} 2`) }]
    .filter((l) => l.combatantId && ids.includes(l.combatantId));
  if (liens.length) plateau(ctx, actor, carte.id, { op: 'link', links: liens });
}

/**
 * Coche des étapes du guide (PUT /campaigns/:cid/sandbox { fait }) : seulement le compte de l'essai ; liste nettoyée.
 * @param {any} ctx @param {any} actor @param {{ fait?: unknown }} input
 */
export function cocher(ctx, actor, { fait } = {}) {
  const row = ctx.db.prepare('SELECT id, settings FROM campaigns WHERE id = ?').get(actor.campaignId);
  const s = parseJson(row?.settings);
  const b = bacDe(s);
  if (!b) throw notFound('Pas de campagne d’essai ici.');
  if (b.owner !== actor.userId) throw forbidden();
  if (!Array.isArray(fait)) throw bad('Liste d’étapes attendue.');
  const next = { ...s, bac: { ...b, fait: faitesPropres(b.role, fait) } };
  ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson(next), row.id);
  ctx.hub?.publish(row.id, { kind: 'campaign', id: row.id, action: 'updated' });
  return { campaignId: row.id, role: b.role, fait: next.bac.fait, total: etapesDe(b.role).length };
}

/**
 * Supprime la campagne d'essai du compte (DELETE /me/sandbox), d'un geste : rien n'en reste. 404 sans campagne d'essai.
 * @param {any} ctx @param {any} user
 */
export function supprimer(ctx, user) {
  const row = ligneDe(ctx, user.id);
  if (!row) throw notFound('Pas de campagne d’essai.');
  effacer(ctx, row.id);
  return { ok: true, campaignId: row.id };
}

/** Efface une campagne d'essai et tout ce qui s'y rattache (fichiers sur le disque compris). */
function effacer(ctx, cid) {
  if (!bacDeCampagne(ctx, cid)) throw forbidden('Seule une campagne d’essai s’efface ainsi.');
  const fichiers = ctx.db.prepare('SELECT id FROM assets WHERE campaign_id = ?').pluck().all(cid);
  const membres = ctx.db.prepare('SELECT user_id FROM memberships WHERE campaign_id = ?').pluck().all(cid);
  ctx.db.transaction(() => {
    // tables sans clé étrangère vers la campagne
    ctx.db.prepare('DELETE FROM notifications WHERE campaign_id = ?').run(cid);
    ctx.db.prepare("DELETE FROM secrets WHERE scope = 'campaign' AND scope_id = ?").run(cid);
    ctx.db.prepare('DELETE FROM rt_events WHERE campaign_id = ?').run(cid);
    ctx.db.prepare('DELETE FROM rt_seq WHERE campaign_id = ?').run(cid);
    // le reste part en cascade (membres, fiches, entrées et leur index de recherche, combats, jets, fichiers déclarés…)
    ctx.db.prepare('DELETE FROM campaigns WHERE id = ?').run(cid);
    ctx.db.prepare('DELETE FROM search_docs WHERE campaign_id = ?').run(cid);
  })();
  for (const id of fichiers) unlinkUpload(ctx, id);
  for (const uid of membres) ctx.hub?.dropUser?.(cid, uid);
}
