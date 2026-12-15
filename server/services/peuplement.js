// 4.3 (plans-peuples) : les plans qui se remplissent seuls (logique pure : shared/peuplement.js, shared/points-interet.js).
//
// - « Peupler ce donjon » (MJ) : un brouillon (map.data.dungeon.peuple, clé gardée comme le reste du donjon : jamais
//   écrite par PATCH ni servie avec la carte) propose pour chaque salle un nom, un texte à lire, une note, une rencontre
//   tirée des monstres de la version de règles de la campagne à la difficulté du groupe, parfois un piège du SRD, un
//   trésor selon le FP. Le MJ relit, change un monstre, retire une salle, puis « Ouvrir en jeu » : fiches des salles
//   écrites (version suivante de la carte), rencontres préparées créées (privées au MJ), pièges posés (jetons cachés, par
//   services/dungeon.js). Rien de tout cela n'est lu par un joueur, l'écran de table ni le connecteur d'un joueur.
// - Zones qui réagissent (MJ) : map.data.dungeon.zones { [salle]: { rev, enc, tv, son, by, at, fired? } } ; quand le
//   jeton d'un personnage entre dans la salle (écouteur des déplacements de services/board.js), la zone se déclenche une
//   fois : brouillard levé, texte montré sur l'écran de table, rencontre préparée lancée (au nom du MJ qui l'a armée),
//   ambiance lancée. Avant, rien ne part vers les joueurs.
// - « Remplir les Marches » (MJ, carte de région) : des lieux cachés sous le brouillard (antre, ruine, sanctuaire) sont
//   proposés ; le MJ choisit, et chaque lieu devient un repère caché (pin, visibilité MJ), avec sa rumeur reliée (si le
//   module Rumeurs est allumé), sa note secrète et, s'il y a lieu, sa rencontre préparée. Rien n'est enregistré avant.
// Droits : MJ de la campagne seulement (comme les rencontres et le déclenchement des pièges) ; une campagne tenue par les
// joueurs n'a pas de MJ : ces gestes n'y sont pas ouverts.
import { randomInt } from 'node:crypto';
import { now, newId } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { assertReadEntry, actorFor } from '../lib/perms.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import { parseJson, toJson } from '../db/index.js';
import { gridInfo, rleDecode, rleEncode, alphabetOf, UNKNOWN, FEAT_CODES, REV_CODES, isFogged, roomCells, cellCenter, gridExtent, palOf, LIMITS, cellAt } from '../../shared/mapdata.js';
import { roomById, newRoomId, hasDetails } from '../../shared/rooms.js';
import { tokenCells } from '../../shared/board.js';
import { trapsOf } from '../../shared/traps.js';
import { budgetTable } from '../../shared/encounters.js';
import { peupler, retirerSalle, poolMilieu, lignesDe, bilan, chambresGrotte, salleValide, milieuDefaut, MILIEUX, PEUPLE_LIMITS } from '../../shared/peuplement.js';
import { proposerPoints, POINTS_LIMITS } from '../../shared/points-interet.js';
import { partyBudget } from '../../shared/encounters.js';
import { regionOf } from '../../shared/region.js';
import { fullMapView } from './cartes.js';
import * as entries from './entries.js';
import * as srd from './srd.js';
import * as homebrew from './homebrew.js';
import * as characters from './characters.js';
import * as rollrequests from './rollrequests.js';
import * as boardSvc from './board.js';
import * as dungeon from './dungeon.js';
import * as ambiance from './ambiance.js';
import { tableLang } from './encounters.js';

const gmOnly = (actor) => { if (!actor.isGm || actor.readOnly || actor.display) throw forbidden('Réservé au MJ.'); };
const fresh = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);

function mapRow(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  assertReadEntry(ctx, actor, row);
  if (row.type !== 'map') throw notFound('Élément introuvable.');
  gmOnly(actor);
  if (!fullMapView(actor, row)) throw forbidden('Réservé au MJ.');
  return row;
}
/** Grille décodée : { g, cells, feat, rev } ou null. */
function gridOf(data) {
  if (!data?.grid) return null;
  try {
    const g = gridInfo(data.grid);
    const cells = rleDecode(data.grid.cells ?? `_${g.n}`, g.n, alphabetOf(g) + UNKNOWN);
    const feat = data.grid.feat ? rleDecode(data.grid.feat, g.n, FEAT_CODES) : 'a'.repeat(g.n);
    const rev = isFogged(data) ? (data.fog.rev ? rleDecode(data.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n)) : null;
    return { g, cells, feat, rev };
  } catch { return null; }
}
/** Écrit le donjon de la carte (data la plus fraîche) sans changer sa version : f(dungeon) le modifie en place. */
function ecrireDonjon(ctx, rowId, f) {
  const row = fresh(ctx, rowId);
  const data = parseJson(row.data) || {};
  const dz = data.dungeon && typeof data.dungeon === 'object' ? { ...data.dungeon } : { traps: [] };
  f(dz);
  ctx.db.prepare('UPDATE entries SET data = ?, updated_at = ? WHERE id = ?').run(toJson({ ...data, dungeon: dz }), now(), row.id);
  return dz;
}

// ------------------------------------------------------------ matière du tirage
/** Niveaux des personnages actifs des joueurs (ou ceux donnés par le MJ, sans groupe). */
function niveauxDu(ctx, actor, voulu) {
  const pcs = rollrequests.playerChars(ctx, actor.campaignId);
  const lv = characters.list(ctx, actor, { status: 'active' }).filter((c) => pcs.has(c.id)).map((c) => Math.max(1, Math.min(20, Number(c.level) || 1)));
  if (lv.length) return lv;
  const n = Math.max(1, Math.min(8, Math.trunc(Number(voulu?.taille) || 4)));
  const l = Math.max(1, Math.min(20, Math.trunc(Number(voulu?.niveau) || 1)));
  return Array.from({ length: n }, () => l);
}
/** Monstres, objets magiques, table de budget et pièges de la campagne (fiches masquées par le MJ écartées). */
function matiere(ctx, actor) {
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const cache = homebrew.hiddenRefs(ctx, actor.campaignId);
  const visible = (kind) => (x) => !cache.get(kind)?.has(String(x.id));
  const monstres = srd.all(ctx, 'monstre', { ruleset }).filter(visible('monstre'));
  const objets = srd.all(ctx, 'objet', { ruleset }).filter(visible('objet'));
  // budget d'XP : celui du SRD 5.2.1 (les versions de 2014 n'en ont pas ; voir docs/ARCHITECTURE.md, Versions de règles)
  const table = budgetTable([...srd.all(ctx, 'outil'), ...srd.all(ctx, 'regle')]);
  const { edition } = dungeon.editionOf(ctx, actor.campaignId);
  const pieges = trapsOf(edition).map((t) => ({ ...t, ref: `srd:${t.id}` }));
  return { ruleset, monstres, objets, table, pieges };
}
/** Langue des textes tirés : celle de la table si le MJ l'a réglée, sinon celle du compte du MJ. */
function langDefaut(ctx, actor, cid) {
  const reglee = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings)?.lang;
  if (reglee === 'fr' || reglee === 'en') return tableLang(ctx, cid);
  return ctx.db.prepare('SELECT lang FROM users WHERE id = ?').get(actor.userId)?.lang === 'en' ? 'en' : 'fr';
}
const langDe = (ctx, actor, cid, voulu) => (voulu === 'en' || voulu === 'fr' ? voulu : langDefaut(ctx, actor, cid));
const tirage = (ctx, actor, b, m) => {
  const pool = poolMilieu(m.monstres, b.milieu);
  return { pool, parId: new Map(pool.map((x) => [x.id, x])), budget: partyBudget(m.table, b.niveaux), niveau: b.niveau, objets: m.objets, pieges: m.pieges, lang: b.lang, options: b.options };
};

// ------------------------------------------------------------ lecture
/** Brouillon, zones et réglages proposés (MJ). */
export function get(ctx, actor, mapId) {
  const row = mapRow(ctx, actor, mapId);
  return present(ctx, actor, row);
}
function present(ctx, actor, row, extra = {}) {
  const data = parseJson(row.data) || {};
  const dz = data.dungeon || {};
  const b = dz.peuple || null;
  const terrain = !!data.grid && palOf({ kind: data.grid.kind, pal: data.grid.pal }) === 'terrain';
  /** @type {Record<string, any>} */
  const out = { id: row.id, terrain, milieux: MILIEUX, milieu: b?.milieu || milieuDefaut(data.gen), brouillon: b, zones: dz.zones || {}, ...extra };
  out.lang = b?.lang || langDefaut(ctx, actor, row.campaign_id);
  if (b) {
    // monstres que le MJ peut mettre à la place (même milieu), dans la langue du brouillon
    const pool = poolMilieu(matiere(ctx, actor).monstres, b.milieu);
    out.pool = pool.map((m) => ({ id: m.id, n: lignesDe([{ srd: m.id, count: 1 }], new Map([[m.id, m]]), b.lang)[0]?.name || m.n, cr: m.cr, xp: Number(m.xp) || 0 }))
      .sort((a, c) => a.xp - c.xp || a.n.localeCompare(c.n));
  }
  if (moduleOn(ctx, row.campaign_id, 'ambiance')) out.sons = ctx.db.prepare("SELECT id, title FROM entries WHERE campaign_id = ? AND type = 'ambiance' AND deleted_at IS NULL ORDER BY title COLLATE NOCASE").all(row.campaign_id).map((r) => ({ id: r.id, title: r.title || '' }));
  return out;
}

// ------------------------------------------------------------ peupler
/** Salles de la carte à peupler : celles du plan, ou les chambres d'une grotte qui n'en a pas (cree : vrai). */
function sallesDe(data, gr, graine) {
  const rooms = Array.isArray(data.rooms) ? data.rooms : [];
  if (rooms.length) return { cree: false, salles: rooms.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, id: r.id, garde: hasDetails(r) })) };
  return { cree: true, salles: chambresGrotte(gr.g, gr.cells, { graine }) };
}
const GRAINE_OK = /^[A-Za-z0-9_-]{1,32}$/;
/** Une opération sur le brouillon ou les zones d'une carte (MJ). */
export async function op(ctx, actor, mapId, body = {}) {
  const row = mapRow(ctx, actor, mapId);
  const data = parseJson(row.data) || {};
  const gr = gridOf(data);
  switch (body.op) {
    case 'tirer': {
      if (!gr || palOf({ kind: gr.g.kind, pal: data.grid.pal }) === 'terrain') throw bad('Peupler : seulement une carte de souterrain quadrillée (donjon, grotte).', 'bad_map');
      const graine = body.graine === undefined || body.graine === '' ? newId(6) : String(body.graine);
      if (!GRAINE_OK.test(graine)) throw bad('Graine : lettres et chiffres, 32 au plus.', 'bad_request');
      const milieu = body.milieu === undefined ? milieuDefaut(data.gen) : String(body.milieu);
      if (!MILIEUX.includes(milieu)) throw bad('Milieu inconnu.', 'bad_request');
      const lang = langDe(ctx, actor, row.campaign_id, body.lang);
      const { cree, salles } = sallesDe(data, gr, graine);
      if (!salles.length) throw bad('Aucune salle à peupler sur cette carte.', 'no_room');
      if (salles.length > PEUPLE_LIMITS.salles) throw bad(`Peupler : ${PEUPLE_LIMITS.salles} salles au plus.`, 'too_many');
      const m = matiere(ctx, actor);
      const niveaux = niveauxDu(ctx, actor, body);
      const options = { rencontres: body.rencontres !== false, pieges: body.pieges !== false, tresors: body.tresors !== false };
      const b = peupler({ salles, milieu, graine, lang, niveaux, table: m.table, monstres: m.monstres, objets: m.objets, pieges: m.pieges, options });
      const brouillon = { ...b, niveaux, options, cree, by: actor.userId, at: now() };
      ecrireDonjon(ctx, row.id, (dz) => { dz.peuple = brouillon; });
      return present(ctx, actor, fresh(ctx, row.id));
    }
    case 'salle': {
      const cur = parseJson(row.data)?.dungeon?.peuple;
      if (!cur) throw bad('Aucun brouillon : peuple d’abord le donjon.', 'no_draft');
      const k = Number(body.k);
      const s = cur.salles.find((x) => x.k === k);
      if (!s || s.garde) throw bad('Salle introuvable : enregistre la carte, puis réessaie.', 'no_room');
      let next = { ...s };
      if (body.retirer) {
        const m = matiere(ctx, actor);
        next = retirerSalle(cur, k, tirage(ctx, actor, cur, m)) || next;
      }
      if (body.lignes !== undefined) {
        if (!Array.isArray(body.lignes) || body.lignes.length > PEUPLE_LIMITS.lignes) throw bad('Rencontre : quatre lignes au plus.', 'bad_request');
        const m = matiere(ctx, actor);
        const t = tirage(ctx, actor, cur, m);
        const parId = new Map(m.monstres.map((x) => [x.id, x]));
        const lignes = lignesDe(body.lignes.map((l) => ({ srd: String(l?.srd || ''), count: l?.count })), parId, cur.lang);
        if (lignes.length !== body.lignes.length) throw bad('Monstre inconnu.', 'bad_request');
        if (lignes.length) next.rencontre = { lignes, ...bilan(lignes, t.budget) }; else delete next.rencontre;
      }
      /** @type {[string, number][]} */
      const champs = [['nom', PEUPLE_LIMITS.nom], ['lire', PEUPLE_LIMITS.texte], ['note', PEUPLE_LIMITS.texte]];
      for (const [k2, max] of champs) {
        if (body[k2] !== undefined) next[k2] = String(body[k2] ?? '').slice(0, max);
      }
      if (body.sansPiege) delete next.piege;
      if (body.sansTresor) delete next.tresor;
      if (body.exclue !== undefined) { if (body.exclue) next.exclue = true; else delete next.exclue; }
      ecrireDonjon(ctx, row.id, (dz) => { dz.peuple = { ...cur, salles: cur.salles.map((x) => (x.k === k ? next : x)) }; });
      return present(ctx, actor, fresh(ctx, row.id));
    }
    case 'abandonner': {
      ecrireDonjon(ctx, row.id, (dz) => { delete dz.peuple; });
      return present(ctx, actor, fresh(ctx, row.id));
    }
    case 'ouvrir': return ouvrir(ctx, actor, row, data, gr);
    case 'zone': {
      const room = roomById(Array.isArray(data.rooms) ? data.rooms : [], String(body.room || ''));
      if (!room) throw bad('Salle introuvable : enregistre la carte, puis réessaie.', 'no_room');
      const z = body.zone;
      let zone = null;
      if (z && typeof z === 'object') {
        zone = { rev: !!z.rev, enc: !!z.enc, tv: !!z.tv, by: actor.userId, at: now() };
        if (z.son) {
          const a = ctx.db.prepare("SELECT id FROM entries WHERE id = ? AND campaign_id = ? AND type = 'ambiance' AND deleted_at IS NULL").get(String(z.son), row.campaign_id);
          if (!a) throw notFound('Ambiance introuvable.');
          zone.son = a.id;
        }
        if (!zone.rev && !zone.enc && !zone.tv && !zone.son) zone = null;
      }
      ecrireDonjon(ctx, row.id, (dz) => {
        const zones = { ...(dz.zones || {}) };
        if (zone) zones[room.room.id] = zone; else delete zones[room.room.id];
        dz.zones = zones;
      });
      return present(ctx, actor, fresh(ctx, row.id));
    }
    default: throw bad('Opération inconnue.', 'bad_request');
  }
}

/** « Ouvrir en jeu » : fiches des salles, rencontres préparées, pièges posés ; le brouillon disparaît. */
async function ouvrir(ctx, actor, row, data, gr) {
  const b = data.dungeon?.peuple;
  if (!b) throw bad('Aucun brouillon : peuple d’abord le donjon.', 'no_draft');
  if (!gr) throw bad('Cette carte n’a pas de grille : dessine-la ou cale une grille sur l’image d’abord.');
  const rooms = (Array.isArray(data.rooms) ? data.rooms : []).map((r) => ({ ...r }));
  const geo = (r) => `${r.x},${r.y},${r.w},${r.h}`;
  const labels = Array.isArray(data.labels) ? [...data.labels] : [];
  const rnd = () => randomInt(0, 2 ** 32) / 2 ** 32;
  const faits = { salles: 0, rencontres: 0, pieges: 0, tresors: 0 };
  const poser = [];
  const t = now();
  ctx.db.transaction(() => {
    for (const s of b.salles) {
      if (s.garde || s.exclue) continue;
      let k = s.room ? rooms.findIndex((r) => r.id === s.room) : -1;
      if (k < 0) k = rooms.findIndex((r) => geo(r) === geo(s.geo));
      if (k < 0 && b.cree) {
        if (!salleValide(gr.g, gr.cells, s.geo)) throw conflict('Le plan a changé depuis le tirage : peuple-le à nouveau.');
        if (rooms.length >= LIMITS.rooms) break;
        rooms.push({ ...s.geo });
        k = rooms.length - 1;
        // numéro de la chambre pour le MJ (comme les salles d'un donjon généré)
        const [lx, ly] = cellCenter(gr.g, s.geo.y * gr.g.cols + s.geo.x);
        if (labels.length < LIMITS.labels) labels.push({ id: `l${newId(8)}`, x: Math.round(lx * 10) / 10, y: Math.round(ly * 10) / 10, text: String(s.k + 1), size: 1, gm: true });
      }
      if (k < 0) throw conflict('Le plan a changé depuis le tirage : peuple-le à nouveau.');
      const r = rooms[k];
      if (hasDetails(r)) continue; // fiche remplie entre-temps (éditeur) : celle du MJ l'emporte
      if (!r.id) r.id = newRoomId(rooms, rnd);
      if (s.nom) r.name = s.nom.slice(0, LIMITS.roomName);
      if (s.lire) r.read = s.lire.slice(0, LIMITS.roomText);
      if (s.note) r.note = s.note.slice(0, LIMITS.roomText);
      if (s.tresor?.texte) { r.loot = s.tresor.texte.slice(0, LIMITS.roomLoot); faits.tresors++; }
      if (s.rencontre?.lignes?.length) {
        const e = entries.create(ctx, actor, {
          type: 'encounter', title: `${s.nom || String(s.k + 1)} · ${b.nom}`.slice(0, PEUPLE_LIMITS.titre), visibility: 'private',
          data: { monsters: s.rencontre.lignes.map((l) => ({ srd: l.srd, name: l.name, count: l.count, hp: l.hp, ac: l.ac })), notes: '', party: { size: b.niveaux.length, level: b.niveau, levels: b.niveaux }, status: 'ready' },
        });
        r.enc = e.id;
        faits.rencontres++;
      }
      if (s.piege?.ref) poser.push({ ref: s.piege.ref, tier: s.piege.tier, room: r.id });
      faits.salles++;
    }
    // toutes les salles reçoivent un identifiant (zones, écran de table, rencontres s'y accrochent)
    for (const r of rooms) if (!r.id) r.id = newRoomId(rooms, rnd);
    const cur = parseJson(fresh(ctx, row.id).data) || {};
    const dz = { ...(cur.dungeon || {}) };
    delete dz.peuple;
    ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson({ ...cur, rooms, labels, dungeon: dz }), t, row.id);
  })();
  entries.notify(ctx, fresh(ctx, row.id), 'updated');
  for (const p of poser) {
    try { await dungeon.op(ctx, actor, row.id, { op: 'trapAdd', ref: p.ref, tier: p.tier, room: p.room, token: true }); faits.pieges++; } catch (e) { ctx.log?.warn?.('peuplement', e?.message); }
  }
  return present(ctx, actor, fresh(ctx, row.id), { ouvert: faits });
}

// ------------------------------------------------------------ zones qui réagissent
/** Le jeton déplacé est-il celui d'un personnage (des joueurs) ? */
const estPerso = (t) => !!t && (t.k === 'pc' || !!t.charId);
/** Acteur du MJ qui a armé la zone (s'il est toujours MJ de la campagne), ou null. */
function acteurDe(ctx, userId, cid) {
  const user = userId ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) : null;
  if (!user || user.disabled) return null;
  try { const a = actorFor(ctx, user, cid); return a.isGm ? a : null; } catch { return null; }
}
/**
 * Écouteur des déplacements de jetons (services/board.js onTokenMoved) : un personnage qui ENTRE dans une salle dont la
 * zone est armée la déclenche (une fois). Les gestes partent ensuite sans attendre : rien ne retarde le déplacement.
 */
export function apresDeplacement(ctx, _actor, ev) {
  const zones = ev?.data?.dungeon?.zones;
  if (!zones || typeof zones !== 'object' || !Object.keys(zones).length) return;
  const t = (ev.apres?.tokens || []).find((x) => x && x.id === ev.id);
  if (!estPerso(t)) return;
  const gr = gridOf(ev.data);
  if (!gr) return;
  const t0 = (ev.avant?.tokens || []).find((x) => x && x.id === ev.id);
  const apres = new Set(tokenCells(gr.g, t));
  const avant = new Set(t0 ? tokenCells(gr.g, t0) : []);
  const rooms = Array.isArray(ev.data.rooms) ? ev.data.rooms : [];
  const touchees = [];
  for (const [rid, z] of Object.entries(zones)) {
    if (!z || z.fired) continue;
    const hit = roomById(rooms, rid);
    if (!hit) continue;
    const cells = roomCells(gr.g, hit.room);
    if (cells.some((i) => apres.has(i)) && !cells.some((i) => avant.has(i))) touchees.push([rid, z, hit.room]);
  }
  if (!touchees.length) return;
  const mapId = ev.mapRow.id;
  // marquées d'abord : deux déplacements rapprochés ne la déclenchent pas deux fois
  ecrireDonjon(ctx, mapId, (dz) => {
    const zs = { ...(dz.zones || {}) };
    for (const [rid] of touchees) if (zs[rid]) zs[rid] = { ...zs[rid], fired: now() };
    dz.zones = zs;
  });
  const charIds = (ev.apres?.tokens || []).map((x) => x?.charId).filter(Boolean);
  return Promise.all(touchees.map(([rid, z, room]) => declencher(ctx, mapId, ev.mapRow.campaign_id, rid, z, room, charIds).catch((e) => ctx.log?.warn?.('zone', e?.message || String(e)))));
}
async function declencher(ctx, mapId, cid, rid, z, room, charIds) {
  const gm = acteurDe(ctx, z.by, cid);
  if (z.rev) {
    const row = fresh(ctx, mapId);
    const data = parseJson(row.data) || {};
    const gr = gridOf(data);
    if (gr?.rev) {
      const rev = gr.rev.split('');
      let n = 0;
      for (const i of roomCells(gr.g, room)) if (rev[i] !== 'r') { rev[i] = 'r'; n++; }
      if (n) {
        ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson({ ...data, fog: { ...data.fog, rev: rleEncode(rev.join('')) } }), now(), row.id);
        entries.notify(ctx, fresh(ctx, row.id), 'updated');
      }
    }
  }
  if (z.tv && gm && fresh(ctx, mapId).visibility === 'group') await dungeon.op(ctx, gm, mapId, { op: 'tv', room: rid, text: true, title: true });
  if (z.enc && gm && room.enc) {
    const pcs = rollrequests.playerChars(ctx, cid);
    await dungeon.op(ctx, gm, mapId, { op: 'encounter', room: rid, merge: true, chars: [...new Set(charIds.filter((id) => pcs.has(id)))] });
  }
  if (z.son) ambiance.autoPlay(ctx, cid, { play: z.son, reason: 'zone' });
  ctx.hub?.publish(cid, { kind: 'dungeon', id: mapId, action: 'zone', room: rid }, (a) => !!a.isGm && !a.display);
}
boardSvc.onTokenMoved((ctx, actor, ev) => { apresDeplacement(ctx, actor, ev); });

// ------------------------------------------------------------ Remplir les Marches
/** Lieux proposés (rien n'est écrit) ou acceptés (repères cachés, rumeurs, notes, rencontres). */
export function marches(ctx, actor, mapId, body = {}) {
  const row = mapRow(ctx, actor, mapId);
  assertModule(ctx, actor, 'region');
  const data = parseJson(row.data) || {};
  const gr = gridOf(data);
  if (!gr || palOf({ kind: gr.g.kind, pal: data.grid.pal }) !== 'terrain') throw bad('Remplir les Marches : seulement une carte de région quadrillée.', 'bad_map');
  const graine = body.graine === undefined || body.graine === '' ? newId(6) : String(body.graine);
  if (!GRAINE_OK.test(graine)) throw bad('Graine : lettres et chiffres, 32 au plus.', 'bad_request');
  const nombre = Math.max(1, Math.min(POINTS_LIMITS.nombre, Math.trunc(Number(body.nombre) || 5)));
  const lang = langDe(ctx, actor, row.campaign_id, body.lang);
  const m = matiere(ctx, actor);
  const niveaux = niveauxDu(ctx, actor, body);
  const ext = { w: Number(data.width) || gridExtent(gr.g).w, h: Number(data.height) || gridExtent(gr.g).h };
  // repères déjà posés : on ne propose rien dessus ni juste à côté
  const pris = new Set();
  for (const p of ctx.db.prepare("SELECT data FROM entries WHERE parent_id = ? AND type = 'pin' AND deleted_at IS NULL").all(row.id)) {
    const d = parseJson(p.data) || {};
    if (Number.isFinite(d.x) && Number.isFinite(d.y)) { const i = cellAt(gr.g, d.x * ext.w, d.y * ext.h); if (i >= 0) pris.add(i); }
  }
  const points = proposerPoints({ ...gr, reg: regionOf(data, gr.g.n), graine, nombre, lang, niveaux, table: m.table, monstres: m.monstres, objets: m.objets, pris, ext });
  if (body.op !== 'accepter') return { id: row.id, graine, nombre, lang, points, rumeurs: moduleOn(ctx, row.campaign_id, 'rumeurs') };
  const choix = new Set((Array.isArray(body.choix) ? body.choix : []).map(Number));
  const retenus = points.filter((p) => choix.has(p.i));
  if (!retenus.length) throw bad('Choisis au moins un lieu.', 'bad_request');
  const rumeurs = moduleOn(ctx, row.campaign_id, 'rumeurs');
  const crees = [];
  ctx.db.transaction(() => {
    for (const p of retenus) {
      const pin = entries.create(ctx, actor, { type: 'pin', title: p.nom, body: p.desc, visibility: 'gm', parentId: row.id, data: { x: p.x, y: p.y, entryId: null, revealed: false, kind: 'pin' } });
      const en = lang === 'en';
      const notes = [p.secret, p.rencontre ? `${en ? 'Dwellers: ' : 'Habitants : '}${p.rencontre.lignes.map((l) => `${l.count} × ${l.name}`).join(', ')}` : '', p.tresor ? `${en ? 'Treasure: ' : 'Trésor : '}${p.tresor.texte}` : ''].filter(Boolean);
      entries.create(ctx, actor, { type: 'note', title: `Secret · ${p.nom}`.slice(0, 160), body: notes.join('\n\n'), visibility: 'gm', parentId: pin.id });
      if (p.rencontre) entries.create(ctx, actor, { type: 'encounter', title: p.nom.slice(0, PEUPLE_LIMITS.titre), visibility: 'private', parentId: pin.id, data: { monsters: p.rencontre.lignes.map((l) => ({ srd: l.srd, name: l.name, count: l.count, hp: l.hp, ac: l.ac })), notes: '', party: { size: niveaux.length, level: niveaux[0], levels: niveaux }, status: 'ready' } });
      if (rumeurs) entries.create(ctx, actor, { type: 'rumor', title: p.rumeur.split(/[.!?]/)[0].slice(0, 120) || p.nom, body: p.rumeur, visibility: 'gm', parentId: pin.id, data: { status: 'open' } });
      crees.push({ i: p.i, pin: pin.id, nom: p.nom });
    }
  })();
  return { id: row.id, graine, crees };
}
