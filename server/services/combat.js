// Combat partagé : ordre d'initiative commun, tour en cours, « c'est à toi »
import { newId, now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { hpState } from './characters.js';
import { notifyUser } from './notifications.js';

const MAX = 60;

/** Journal du combat : enregistré en codes, rédigé à la lecture dans la langue du lecteur. */
const LOG = {
  fr: { start: () => 'Combat lancé', join: (p) => `${p.name} rejoint le combat${p.init != null ? ` (init ${p.init})` : ''}`, add: (p) => `${p.n} combattant(s) ajouté(s)`, init: (p) => `${p.name} : initiative ${p.init}`,
    hp: (p) => `${p.name} : ${p.delta < 0 ? '−' : '+'}${Math.abs(p.delta)} PV`, appear: (p) => `${p.name} apparaît`, leave: (p) => `${p.name} quitte le combat`, turn: (p) => `Tour de ${p.name}`, end: () => 'Combat terminé', reopen: () => 'Combat rouvert' },
  en: { start: () => 'Combat started', join: (p) => `${p.name} joins the combat${p.init != null ? ` (init ${p.init})` : ''}`, add: (p) => `${p.n} combatant(s) added`, init: (p) => `${p.name}: initiative ${p.init}`,
    hp: (p) => `${p.name}: ${p.delta < 0 ? '−' : '+'}${Math.abs(p.delta)} HP`, appear: (p) => `${p.name} appears`, leave: (p) => `${p.name} leaves the combat`, turn: (p) => `${p.name}’s turn`, end: () => 'Combat ended', reopen: () => 'Combat reopened' },
};
export function logText(code, p, lang) { const f = LOG[lang === 'en' ? 'en' : 'fr'][code]; return f ? f(p || {}) : code; }

function rowOf(ctx, actor, id) {
  const r = ctx.db.prepare('SELECT * FROM combats WHERE id = ?').get(id);
  if (!r || r.campaign_id !== actor.campaignId) throw notFound('Combat introuvable.');
  return r;
}
/** Qui mène le tour (suivant, précédent, fin, ajouts) : le MJ, ou le joueur qui a lancé le combat. */
function canDrive(actor, row) { return actor.isGm || row.created_by === actor.userId; }
/**
 * Les secrets d'un combattant (caché, PV, CA, note) ne dépendent JAMAIS du simple fait de mener le combat :
 * le MJ voit tout ; un joueur ne voit que les secrets des combattants qu'il a lui-même ajoutés.
 */
const sees = (actor, c) => actor.isGm || (c.addedBy && c.addedBy === actor.userId);

/** Vue d'un combat pour un acteur : combattants cachés et PV des PNJ réservés au MJ (ou à qui les a ajoutés). */
export function project(ctx, actor, row) {
  const s = parseJson(row.state, {});
  const driver = canDrive(actor, row);
  const chars = new Map(ctx.db.prepare('SELECT id, owner_id, sheet, share_group, share_gm, status FROM characters WHERE campaign_id = ?').all(actor.campaignId).map((c) => [c.id, c]));
  const order = (s.order || []).filter((c) => !c.hidden || sees(actor, c)).map((c) => {
    const mine = sees(actor, c);
    const out = { id: c.id, name: c.name, init: c.init, kind: c.kind, characterId: c.characterId || null, ownerId: c.ownerId || null, conditions: c.conditions || [], hidden: !!c.hidden, note: mine ? c.note || '' : undefined, canEdit: c.kind === 'pc' ? (c.ownerId === actor.userId || actor.isGm) : mine };
    if (c.kind === 'pc' && c.characterId && chars.has(c.characterId)) {
      const ch = chars.get(c.characterId);
      const sheet = parseJson(ch.sheet);
      const level = ch.owner_id === actor.userId ? 'owner' : actor.isGm ? ch.share_gm : ch.share_group;
      if (level === 'owner' || level === 'full') out.hp = { current: sheet.hp?.current ?? null, max: sheet.hp?.max ?? null, temp: sheet.hp?.temp ?? 0 };
      if (level !== 'name') out.hpState = hpState(sheet, ch.status);
      if (level === 'owner' || level === 'full') out.ac = sheet.ac ?? null;
    } else if (c.kind !== 'pc') {
      if (mine || c.showHp) out.hp = c.hp ? { ...c.hp } : null;
      if (c.hp?.max) out.hpState = hpState({ hp: c.hp });
      if (mine) { out.ac = c.ac ?? null; out.srd = c.srd || null; out.showHp = !!c.showHp; }
    }
    return out;
  });
  const cur = (s.order || [])[s.turn];
  return {
    id: row.id, status: row.status, round: s.round || 1, turnId: cur && (!cur.hidden || sees(actor, cur)) ? cur.id : null,
    order, isGm: !!actor.isGm, log: (s.log || []).filter((l) => !l.secret || actor.isGm || l.by === actor.userId).slice(-30).map((l) => (l.code ? { t: l.t, by: l.by, code: l.code, p: l.p || {}, q: logText(l.code, l.p || {}, actor.user?.lang) } : l)), canDrive: driver, version: row.version, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at, name: s.name || '',
  };
}

export function current(ctx, actor) {
  const row = ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(actor.campaignId);
  return row ? project(ctx, actor, row) : null;
}
export function list(ctx, actor, { limit = 20 } = {}) {
  return ctx.db.prepare('SELECT * FROM combats WHERE campaign_id = ? ORDER BY created_at DESC LIMIT ?').all(actor.campaignId, Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20))).map((r) => project(ctx, actor, r));
}
export function get(ctx, actor, id) { return project(ctx, actor, rowOf(ctx, actor, id)); }

export function start(ctx, actor, { name = '', combatants = [] } = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne lance pas de combat.');
  if (ctx.db.prepare("SELECT 1 FROM combats WHERE campaign_id = ? AND status = 'active'").get(actor.campaignId)) throw conflict('Un combat est déjà en cours.');
  const id = newId(), t = now();
  const state = { name: str(name, { max: 120 }), round: 1, turn: 0, order: [], log: [] };
  for (const c of (Array.isArray(combatants) ? combatants : []).slice(0, MAX)) state.order.push(normalizeCombatant(ctx, actor, { ...c, _byDriver: true }));
  sortOrder(state);
  state.turn = 0;
  state.log.push({ t, code: 'start', p: {}, by: actor.userId });
  ctx.db.prepare("INSERT INTO combats (id, campaign_id, state, status, version, created_by, created_at, updated_at) VALUES (?, ?, ?, 'active', 1, ?, ?, ?)").run(id, actor.campaignId, toJson(state), actor.userId, t, t);
  publish(ctx, actor.campaignId, id, 'created');
  return get(ctx, actor, id);
}

function normalizeCombatant(ctx, actor, input) {
  const { _byDriver, ...c } = input;
  const kind = oneOf(c.kind || (c.characterId ? 'pc' : 'npc'), ['pc', 'npc', 'ally', 'lair'], { name: 'type' });
  const out = { id: newId(8), kind, addedBy: actor.userId, name: str(c.name || '', { name: 'nom', max: 80 }), init: c.init === undefined || c.init === null || c.init === '' ? null : int(c.init, { min: -20, max: 60, name: 'initiative' }), conditions: [] };
  if (kind === 'pc') {
    const ch = ctx.db.prepare('SELECT id, owner_id, name FROM characters WHERE id = ? AND campaign_id = ?').get(c.characterId, actor.campaignId);
    if (!ch) throw bad('Personnage introuvable.');
    // un joueur n'inscrit que son propre personnage ; le MJ inscrit tout le monde
    if (!actor.isGm && ch.owner_id !== actor.userId && !_byDriver) throw forbidden('Tu ne peux inscrire que ton personnage.');
    out.characterId = ch.id; out.ownerId = ch.owner_id; out.name = out.name || ch.name;
  } else {
    if (!out.name) throw bad('Nom requis.');
    if (c.hp !== undefined) out.hp = { current: int(c.hp?.current ?? c.hp, { min: -999, max: 9999, name: 'PV' }), max: int(c.hp?.max ?? c.hp, { min: 0, max: 9999, name: 'PV max' }) };
    if (c.ac !== undefined) out.ac = int(c.ac, { min: 0, max: 40, name: 'CA' });
    if (c.srd) out.srd = { kind: 'monstre', id: str(c.srd.id || c.srd, { max: 80 }) };
    // seul le MJ cache des combattants (un joueur qui mène le combat n'a pas de secrets à garder)
    out.hidden = !!c.hidden && actor.isGm; out.showHp = !!c.showHp || !actor.isGm;
  }
  return out;
}
function sortOrder(s) {
  const curId = s.order[s.turn]?.id;
  s.order.sort((a, b) => (b.init ?? -99) - (a.init ?? -99) || (a.kind === 'pc' ? -1 : 1) - (b.kind === 'pc' ? -1 : 1) || a.name.localeCompare(b.name));
  const idx = s.order.findIndex((c) => c.id === curId);
  s.turn = idx >= 0 ? idx : 0;
}

/**
 * Opérations : join (joueur inscrit son perso avec son jet), add, update, remove, next, prev, setInit, end, reorder.
 * Le pilote (MJ ou lanceur) fait tout ; un joueur fait join/setInit/conditions sur SON combattant et « next » quand c'est son tour.
 */
export function op(ctx, actor, id, action, args = {}, { ifVersion } = {}) {
  const row = rowOf(ctx, actor, id);
  if (row.status !== 'active' && action !== 'reopen') throw bad('Ce combat est terminé.');
  if (ifVersion != null && Number(ifVersion) !== row.version) throw conflict('Le combat a changé entre-temps.', { current: project(ctx, actor, row) });
  if (actor.role === 'guest') throw forbidden('Un invité ne modifie pas le combat.');
  const s = parseJson(row.state, {});
  s.order ||= []; s.log ||= [];
  const driver = canDrive(actor, row);
  const find = (cid) => { const c = s.order.find((x) => x.id === cid); if (!c) throw notFound('Combattant introuvable.'); return c; };
  const mineOrDriver = (c) => { if (!(actor.isGm || c.ownerId === actor.userId || (driver && (!c.hidden || c.addedBy === actor.userId)))) throw forbidden('Seul le meneur du combat peut faire ça.'); };
  const onlyDriver = () => { if (!driver) throw forbidden('Seul le meneur du combat peut faire ça.'); };
  let entry = null; // { code, p, secret }
  const log = (code, p = {}, secret = false) => { entry = { code, p, secret }; };
  const before = s.order[s.turn]?.id;
  switch (action) {
    case 'join': {
      if (s.order.some((c) => c.characterId === args.characterId)) throw conflict('Ce personnage est déjà dans le combat.');
      const c = normalizeCombatant(ctx, actor, { kind: 'pc', characterId: args.characterId, init: args.init, _byDriver: driver });
      s.order.push(c); sortOrder(s); log('join', { name: c.name, init: c.init }); break;
    }
    case 'add': {
      onlyDriver();
      if (s.order.length >= MAX) throw bad('Trop de combattants.');
      const list = Array.isArray(args.combatants) ? args.combatants : [args];
      if (s.order.length + list.length > MAX) throw bad('Trop de combattants.');
      for (const x of list) s.order.push(normalizeCombatant(ctx, actor, { ...x, _byDriver: true }));
      sortOrder(s); log('add', { n: list.length }, list.some((x) => x.hidden)); break;
    }
    case 'setInit': { const c = find(args.id); mineOrDriver(c); c.init = int(args.init, { min: -20, max: 60, name: 'initiative' }); sortOrder(s); log('init', { name: c.name, init: c.init }, !!c.hidden); break; }
    case 'update': {
      const c = find(args.id);
      if (!(actor.isGm || (c.kind !== 'pc' && c.addedBy === actor.userId))) throw forbidden('Seul le meneur du combat peut faire ça.');
      if (args.hidden !== undefined && !actor.isGm) throw forbidden('Seul le meneur du combat peut faire ça.');
      if (args.name !== undefined) c.name = str(args.name, { min: 1, max: 80, name: 'nom' });
      if (args.hp !== undefined && c.kind !== 'pc') c.hp = { current: int(args.hp.current, { min: -999, max: 9999, name: 'PV' }), max: int(args.hp.max ?? c.hp?.max ?? args.hp.current, { min: 0, max: 9999, name: 'PV max' }) };
      if (args.damage !== undefined && c.kind !== 'pc' && c.hp) {
        const dmg = int(args.damage, { min: -9999, max: 9999, name: 'dégâts' });
        // soins (dégâts négatifs) plafonnés aux PV max
        c.hp.current = Math.max(0, Math.min(c.hp.max || Infinity, c.hp.current - dmg));
        log('hp', { name: c.name, delta: -dmg }, !!c.hidden || !c.showHp);
      }
      if (args.ac !== undefined) c.ac = int(args.ac, { min: 0, max: 40, name: 'CA' });
      if (args.hidden !== undefined) { const was = !!c.hidden; c.hidden = !!args.hidden; if (was && !c.hidden) log('appear', { name: c.name }); }
      if (args.showHp !== undefined) c.showHp = !!args.showHp;
      if (args.note !== undefined) c.note = str(args.note, { max: 500 });
      break;
    }
    case 'conditions': { const c = find(args.id); mineOrDriver(c); c.conditions = (Array.isArray(args.conditions) ? args.conditions : []).slice(0, 15).map((x) => str(String(x), { max: 40 })); break; }
    case 'remove': {
      const c = find(args.id);
      if (!(actor.isGm || c.ownerId === actor.userId || (driver && c.addedBy === actor.userId) || (driver && !c.hidden && c.kind !== 'pc'))) throw forbidden('Seul le meneur du combat peut faire ça.');
      const idx = s.order.indexOf(c); s.order.splice(idx, 1);
      if (idx < s.turn) s.turn--; if (s.turn >= s.order.length) s.turn = 0;
      log('leave', { name: c.name }, !!c.hidden); break;
    }
    case 'next': {
      const cur = s.order[s.turn];
      if (!driver && cur?.ownerId !== actor.userId) throw forbidden('Ce n’est pas ton tour.');
      if (!s.order.length) break;
      let guard = 0;
      do { s.turn++; if (s.turn >= s.order.length) { s.turn = 0; s.round = (s.round || 1) + 1; } guard++; } while (s.order[s.turn]?.hidden && guard <= s.order.length && !driver);
      log('turn', { name: s.order[s.turn]?.name || '?' }, !!s.order[s.turn]?.hidden); break;
    }
    case 'prev': { onlyDriver(); if (!s.order.length) break; s.turn--; if (s.turn < 0) { s.turn = s.order.length - 1; s.round = Math.max(1, (s.round || 1) - 1); } break; }
    case 'end': { onlyDriver(); log('end'); break; }
    case 'reopen': { onlyDriver(); log('reopen'); break; }
    default: throw bad(`Action inconnue : ${action}.`);
  }
  const t = now();
  if (entry) s.log.push({ t, code: entry.code, p: entry.p, by: actor.userId, ...(entry.secret ? { secret: true } : {}) });
  if (s.log.length > 200) s.log = s.log.slice(-200);
  const status = action === 'end' ? 'ended' : action === 'reopen' ? 'active' : row.status;
  const r = ctx.db.prepare('UPDATE combats SET state = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), status, t, id, row.version);
  if (!r.changes) throw conflict('Le combat a changé entre-temps.');
  publish(ctx, actor.campaignId, id, 'updated');
  // « c'est à toi » : notifie le joueur dont c'est le tour
  const now_ = s.order[s.turn];
  if (status === 'active' && now_ && now_.id !== before && now_.ownerId && !now_.hidden) {
    notifyUser(ctx, now_.ownerId, actor.campaignId, 'your_turn', { combatId: id, name: now_.name, round: s.round }, { push: true, store: false });
  }
  return get(ctx, actor, id);
}

function publish(ctx, campaignId, id, action) { ctx.hub?.publish(campaignId, { kind: 'combat', id, action }); }
