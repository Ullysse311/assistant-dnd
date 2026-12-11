// Combat partagé : ordre d'initiative commun, tour en cours, « c'est à toi »
import { newId, now } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { parseJson, toJson, prep } from '../db/index.js';
import { hpState, applyAction, loadRules, rulesSync, onCharacterPublished, estHors } from './characters.js';
import { notifyUser } from './notifications.js';
import { findCondition } from '../../shared/i18n-terms.js';
import { mapsOfCombat } from './board.js';
import { randomInt } from '../lib/hasard.js'; // 2.13 (QA8) : rejouable avec GRIMOIRE_TEST_GRAINE
import { getRef as monsterRef } from './homebrew.js';
import { monsterTracker, setLair, startTurn, resetTracker, concDc, legendaryCost, saveBonus } from '../../shared/monsteruses.js';
import { damageMods, zoneDamage, pcDue, ZONE_LIMITS, SAVE_ABILITIES } from '../../shared/zone.js';
import { DAMAGE_TYPES } from '../../shared/i18n-terms.js';
import { roll as rollDice } from '../../shared/rules/dice.js';
import * as rollrequests from './rollrequests.js';
import { creatureName, creatureHpState, wildFormOf } from '../../shared/creatures.js';
import * as followersSvc from './followers.js';
import { visualFor } from './visuels.js'; // 4.0 (finitions-b) : visuel d'un monstre (jetons du plateau, écran de table)
import { appliquerPv } from '../../shared/attaque-monstre.js';
import * as direct from './combat-direct.js'; // 3.0 (lot 4, MJ2 et JO3) : tour de monstre en un geste, réactions hors tour
import { autourCombat, noterDebutCombat } from './journal-fiche.js'; // 3.1 (lot 5, BK4) : chaque opération au journal

await loadRules().catch(() => null); // moteur de règles chargé une fois (CA calculée des personnages joueurs, audit 2.0 N26)
/** CA d'un personnage joueur : celle du moteur (armure, bouclier, bonus sourcés, bonus du MJ), sinon celle de la fiche. */
function sheetAc(sheet) {
  // 2.5 (J3) : en Forme sauvage, la CA est celle du bloc de la bête (SRD 5.2.1 : le bloc remplace les statistiques)
  const wf = wildFormOf(sheet);
  if (wf?.creature && Number.isFinite(Number(wf.creature.ac))) return Number(wf.creature.ac);
  const R = rulesSync();
  if (R?.derive) { try { const ac = Number(R.derive(sheet).ac); if (Number.isFinite(ac)) return ac; } catch { /* fiche illisible : repli */ } }
  return sheet.ac ?? null;
}

const MAX = 60;

/** Journal du combat : enregistré en codes, rédigé à la lecture dans la langue du lecteur. */
const LOG = {
  fr: { start: () => 'Combat lancé', join: (p) => `${p.name} rejoint le combat${p.init != null ? ` (init ${p.init})` : ''}`, add: (p) => (p.n > 1 ? `${p.n} combattants ajoutés` : `${p.n} combattant ajouté`), init: (p) => `${p.name} : initiative ${p.init}`,
    hp: (p) => (p.what ? zoneHitText(p, 'fr') : `${p.name} : ${p.delta < 0 ? '−' : '+'}${Math.abs(p.delta)} PV`), appear: (p) => `${p.name} apparaît`, leave: (p) => `${p.name} quitte le combat`, turn: (p) => `Tour de ${p.name}`, end: () => 'Combat terminé', reopen: () => 'Combat rouvert', call: () => 'Le MJ demande l’initiative', tie: (p) => `${p.name} : ordre des ex aequo (initiative ${p.init})`,
    expire: (p) => `${p.name} : ${condName(p.cond, 'fr')}, durée écoulée`,
    // 2.3 (M2) : combat des monstres complet (lignes du meneur)
    recharge: (p) => `${p.name} : ${p.what}, recharge (d6 = ${p.roll}) ${p.ready ? 'prête' : 'pas encore'}`, used: (p) => `${p.name} : ${p.what} utilisée`,
    legendary: (p) => `${p.name} : action légendaire${p.what ? ` (${p.what})` : ''}, reste ${p.left}/${p.max}`, lres: (p) => `${p.name} : résistance légendaire, reste ${p.left}/${p.max}`,
    use: (p) => `${p.name} : ${useName(p.what, 'fr')}, reste ${p.left}/${p.max}`, conc: (p) => `${p.name} se concentre sur ${p.spell}`, concEnd: (p) => `${p.name} : fin de la concentration${p.spell ? ` (${p.spell})` : ''}`,
    concOk: (p) => `${p.name} : concentration maintenue (Constitution ${p.roll} contre DD ${p.dc})`, concLost: (p) => `${p.name} : concentration rompue${p.roll != null ? ` (Constitution ${p.roll} contre DD ${p.dc})` : ''}${p.spell ? `, ${p.spell} prend fin` : ''}`,
    concFail: (p) => `${p.name} : sauvegarde de concentration ratée (Constitution ${p.roll} contre DD ${p.dc}) : résistance légendaire ?`,
    lair: (p) => (p.on ? `${p.name} est dans son repaire` : `${p.name} n’est plus dans son repaire`), rest: (p) => `${p.name} : usages remis (nouveau jour)`,
    lairTurn: (p) => `Rang 20 : actions de repaire de ${p.name}`,
    zone: (p) => `${p.what} : ${p.total}${p.type ? ` ${dmgName(p.type, 'fr')}` : ''}${p.ab ? `, sauvegarde de ${abName(p.ab, 'fr')} DD ${p.dc}` : ''}`,
    zoneTake: (p) => `${p.name} subit ${p.n} dégâts (${p.what})`, zoneCancel: (p) => `${p.what} : annulé` },
  en: { start: () => 'Combat started', join: (p) => `${p.name} joins the combat${p.init != null ? ` (init ${p.init})` : ''}`, add: (p) => (p.n > 1 ? `${p.n} combatants added` : `${p.n} combatant added`), init: (p) => `${p.name}: initiative ${p.init}`,
    hp: (p) => (p.what ? zoneHitText(p, 'en') : `${p.name}: ${p.delta < 0 ? '−' : '+'}${Math.abs(p.delta)} HP`), appear: (p) => `${p.name} appears`, leave: (p) => `${p.name} leaves the combat`, turn: (p) => `${p.name}’s turn`, end: () => 'Combat ended', reopen: () => 'Combat reopened', call: () => 'The GM calls for initiative', tie: (p) => `${p.name}: tie order changed (initiative ${p.init})`,
    expire: (p) => `${p.name}: ${condName(p.cond, 'en')}, duration over`,
    recharge: (p) => `${p.name}: ${p.what}, recharge (d6 = ${p.roll}) ${p.ready ? 'ready' : 'not yet'}`, used: (p) => `${p.name}: ${p.what} used`,
    legendary: (p) => `${p.name}: legendary action${p.what ? ` (${p.what})` : ''}, ${p.left}/${p.max} left`, lres: (p) => `${p.name}: Legendary Resistance, ${p.left}/${p.max} left`,
    use: (p) => `${p.name}: ${useName(p.what, 'en')}, ${p.left}/${p.max} left`, conc: (p) => `${p.name} concentrates on ${p.spell}`, concEnd: (p) => `${p.name}: concentration ends${p.spell ? ` (${p.spell})` : ''}`,
    concOk: (p) => `${p.name}: concentration kept (Constitution ${p.roll} vs DC ${p.dc})`, concLost: (p) => `${p.name}: concentration broken${p.roll != null ? ` (Constitution ${p.roll} vs DC ${p.dc})` : ''}${p.spell ? `, ${p.spell} ends` : ''}`,
    concFail: (p) => `${p.name}: failed concentration save (Constitution ${p.roll} vs DC ${p.dc}): Legendary Resistance?`,
    lair: (p) => (p.on ? `${p.name} is in its lair` : `${p.name} is no longer in its lair`), rest: (p) => `${p.name}: uses restored (new day)`,
    lairTurn: (p) => `Initiative count 20: ${p.name}’s lair actions`,
    zone: (p) => `${p.what}: ${p.total}${p.type ? ` ${dmgName(p.type, 'en')}` : ''}${p.ab ? `, ${abName(p.ab, 'en')} save DC ${p.dc}` : ''}`,
    zoneTake: (p) => `${p.name} takes ${p.n} damage (${p.what})`, zoneCancel: (p) => `${p.what}: cancelled` },
};
const ABN = { str: ['Force', 'Strength'], dex: ['Dextérité', 'Dexterity'], con: ['Constitution', 'Constitution'], int: ['Intelligence', 'Intelligence'], wis: ['Sagesse', 'Wisdom'], cha: ['Charisme', 'Charisma'] };
const abName = (ab, lang) => (ABN[ab] ? ABN[ab][lang === 'en' ? 1 : 0] : ab);
const dmgName = (id, lang) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? (lang === 'en' ? d.en : d.fr.toLowerCase()) : id; };
/** Ligne « hp » d'une zone : « Boule de feu : Gobelin rate (9 contre DD 15), −28 PV (résistance) ». */
function zoneHitText(p, lang) {
  const en = lang === 'en';
  const save = p.roll != null ? ` ${p.ok ? (en ? 'succeeds' : 'réussit') : (en ? 'fails' : 'rate')} (${p.roll} ${en ? 'vs DC' : 'contre DD'} ${p.dc})` : '';
  const lr = p.lr ? (en ? ', Legendary Resistance' : ', résistance légendaire') : '';
  return `${p.what}${en ? ':' : ' :'} ${p.name}${save}${lr}, −${Math.abs(p.delta)} ${en ? 'HP' : 'PV'}${p.mod ? ` (${modName(p.mod, lang)})` : ''}`;
}
const MODN = { imm: ['immunité', 'immune'], res: ['résistance', 'resistance'], vul: ['vulnérabilité', 'vulnerable'] };
const modName = (k, lang) => (MODN[k] ? MODN[k][lang === 'en' ? 1 : 0] : k);
/** Usage d'une créature pour le journal : « slot:3 » = emplacement de sort de niveau 3, sinon le nom du bloc de stats. */
function useName(what, lang) {
  const m = /^slot:(\d)$/.exec(String(what || ''));
  if (m) return lang === 'en' ? `level ${m[1]} spell slot` : `emplacement de sort de niveau ${m[1]}`;
  return String(what || '?');
}
/** Nom d'un état pour le journal : terme du SRD (anglais, ou « anglais (français) » en français), sinon le nom libre. */
function condName(id, lang) {
  const c = findCondition(String(id || ''));
  if (!c) return String(id || '?');
  return lang === 'en' || c.fr === c.en ? c.en : `${c.en} (${c.fr})`;
}

// ------------------------------------------------------------ durée des états d'une créature (QA MJ-10)
// Durée facultative, posée par le meneur sur l'état d'une créature qui n'est pas un personnage joueur (les effets d'un
// personnage vivent sur sa fiche) : N rounds, jusqu'au début ou à la fin du tour d'un combattant (la créature elle-même
// pour « jusqu'à la fin de son prochain tour », le lanceur pour « jusqu'au début de ton prochain tour »). Aucune règle
// inventée : la durée est celle que le meneur lit dans le SRD ; le serveur la décompte au passage des tours et la
// signale quand elle est écoulée (rappel), sans retirer l'état (le meneur décide : une sauvegarde peut y mettre fin
// plus tôt, un autre effet le prolonger).
// Une durée est une position d'expiration : round R, tour du combattant `ref`, bord `edge` (début ou fin de son tour).
// Calculée sur la position (et non décomptée) : « Précédent » puis « Suivant » ne la raccourcissent pas.
const TIMER_MAX_ROUNDS = 100;
/** Round d'expiration d'une durée de n rounds posée maintenant (round r, tour i), réglée sur le tour du combattant j. */
export function timerRound(r, i, j, n) { return j > i ? r + n - 1 : r + n; }
/** Durée écoulée ? (position courante : round cr, tour ci ; j : place actuelle du combattant de référence, -1 s'il est parti). */
export function timerExpired(t, cr, ci, j) {
  if (cr !== t.R) return cr > t.R;
  return t.edge === 'start' ? ci >= j : ci > j;
}
/** Occurrences restantes du bord de référence avant l'expiration (0 : elle tombe pendant ce tour). */
export function timerLeft(t, cr, ci, j) { return Math.max(0, (t.R - cr) + (j > ci ? 1 : 0)); }
const sameCond = (a, b) => String(a).toLowerCase() === String(b).toLowerCase() || (findCondition(String(a))?.id && findCondition(String(a))?.id === findCondition(String(b))?.id);

export function logText(code, p, lang) { const l = lang === 'en' ? 'en' : 'fr'; const f = LOG[l][code] || direct.LOG_DIRECT[l][code]; return f ? f(p || {}) : code; }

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

// ------------------------------------------------------------ créatures du personnage (2.5, J3)
// Un familier, un destrier, un mort-vivant animé… entre dans l'ordre comme allié (kind « ally ») qui porte
// creature: { charId, id } : son joueur le contrôle (ownerId : « c'est à toi », tour suivant, initiative), le MJ garde
// la main. Une seule vérité pour ses PV, sa CA et ses états : la fiche du personnage (sheet.creatures), lue à chaque
// projection selon ce que le joueur partage ; les changements faits depuis le combat passent par le moteur de la fiche.
/** Créature d'un combattant allié lue sur la fiche : { ch, sheet, cr } (cr null si elle n'y est plus). */
function creatureOfRow(ch, c) {
  if (!ch || !c?.creature) return { ch: ch || null, sheet: null, cr: null };
  const sheet = parseJson(ch.sheet);
  const cr = (Array.isArray(sheet.creatures) ? sheet.creatures : []).find((x) => x && x.id === c.creature.id) || null;
  return { ch, sheet, cr };
}
function creatureOf(ctx, campaignId, c) {
  if (!c?.creature) return { ch: null, sheet: null, cr: null };
  return creatureOfRow(ctx.db.prepare('SELECT id, owner_id, name, sheet, share_group, share_gm, status FROM characters WHERE id = ? AND campaign_id = ?').get(c.creature.charId, campaignId), c);
}
/** Une créature du personnage hors de combat (0 PV, partie, renvoyée) : son tour est sauté. */
const creatureOut = (cr) => !cr || cr.active === false || (cr.hp && cr.hp.max > 0 && cr.hp.current <= 0);
/** Seul le joueur de la fiche ou le MJ change une créature du personnage depuis le combat. */
function mustControlCreature(actor, c) {
  if (!(actor.isGm || c.ownerId === actor.userId)) throw new AppError(403, 'creature_owner_only', 'Seul le joueur de ce personnage ou le MJ peut modifier cette créature.');
}
/**
 * Gestes du combat sur une créature du personnage, appliqués à SA FICHE : dégâts ou soins (damage, négatif = soins),
 * PV (hp: { current, max }), CA (ac), états (conditions : liste complète voulue).
 */
async function creatureFromCombat(ctx, actor, c, args) {
  mustControlCreature(actor, c);
  const { cr } = creatureOf(ctx, actor.campaignId, c);
  if (!cr) throw notFound('Cette créature n’est plus sur la fiche du personnage.');
  const act = (action, a) => applyAction(ctx, actor, c.creature.charId, action, { id: cr.id, ...a });
  if (args.damage !== undefined) {
    const n = int(args.damage, { min: -9999, max: 9999, name: 'dégâts' });
    if (n) await act('creatureHp', { op: n > 0 ? 'damage' : 'heal', amount: Math.abs(n) });
  }
  if (args.hp !== undefined && cr.hp) {
    const max = args.hp?.max !== undefined ? int(args.hp.max, { min: 1, max: 9999, name: 'PV max' }) : cr.hp.max;
    if (max !== cr.hp.max) await act('creatureSet', { hpMax: max });
    if (args.hp?.current !== undefined) {
      const cur = int(args.hp.current, { min: 0, max: 9999, name: 'PV' });
      if (cur !== Math.min(cr.hp.current, max)) await act('creatureHp', { op: 'set', amount: cur });
    }
  }
  if (args.ac !== undefined) { const ac = int(args.ac, { min: 0, max: 40, name: 'CA' }); if (ac !== cr.ac) await act('creatureSet', { ac }); }
  if (Array.isArray(args.conditions)) await act('creatureCond', { conditions: args.conditions.slice(0, 15).map((x) => str(String(x ?? ''), { max: 40 })).filter(Boolean) });
}

/** États lus sur une fiche : identifiants SRD (ou nom libre), plus « exhaustion » quand le niveau d'épuisement est > 0. */
export function sheetConditions(sheet) {
  const list = (Array.isArray(sheet?.conditions) ? sheet.conditions : []).filter((x) => x && (x.id || x.name))
    .map((x) => (x.id && !String(x.id).startsWith('x-') ? String(x.id) : String(x.name || x.id)));
  const exhaustion = Math.max(0, Math.min(6, Number.parseInt(sheet?.exhaustion, 10) || 0));
  if (exhaustion) list.push('exhaustion');
  return { conditions: list, exhaustion };
}
/** Le tour est passé par le rang 20 (actions de repaire, en perdant les égalités) : de a à b, nouveau round ou non. */
export function lairCrossed(a, b, wrapped) {
  const hi = (x) => x != null && Number(x) >= 20;
  return wrapped ? !hi(b) || hi(a) : hi(a) && !hi(b);
}

/** Combattant suivant (non caché) après l'indice i, dans l'ordre circulaire. */
function nextVisible(order, i) {
  for (let k = 1; k < order.length; k++) {
    const c = order[(i + k) % order.length];
    if (c && !c.hidden) return { c, wrapped: i + k >= order.length };
  }
  return null;
}

/**
 * Zones (2.3, M3) : le meneur qui l'a lancée (ou un MJ) voit tout (sauvegardes, dégâts, qui a subi) ; un joueur ne voit
 * que les lignes de ses personnages, avec les dégâts dus (null : sauvegarde pas encore faite) tant qu'il ne les a pas subis.
 */
function zonesView(ctx, actor, s) {
  const zones = s.zones || [];
  if (!zones.length) return [];
  const ans = zoneAnswers(ctx, zones);
  const pcOut = (z, p) => { const success = z.req ? ans.get(`${z.req}:${p.characterId}`) ?? null : null; return { characterId: p.characterId, name: p.name, ownerId: p.ownerId, taken: p.taken, success, due: p.manual ? null : pcDue(z, success), ...(p.manual ? { manual: true } : {}) }; };
  const head = (z) => ({ id: z.id, name: z.name, total: z.total, type: z.type, ab: z.ab, dc: z.dc, half: z.half, req: z.req || null, t: z.t, applied: !!z.applied });
  const out = [];
  for (const z of zones) {
    if (actor.isGm || z.by === actor.userId) {
      out.push({ ...head(z), lead: true, expr: z.expr, detail: z.detail, rows: z.rows.map((r) => ({ ...r })), pcs: z.pcs.map((p) => pcOut(z, p)) });
    } else {
      const mine = z.pcs.filter((p) => p.ownerId === actor.userId && p.taken == null);
      if (mine.length) out.push({ ...head(z), mine: mine.map((p) => pcOut(z, p)) });
    }
  }
  return out;
}

/**
 * Vue d'un combat pour un acteur : combattants cachés et PV des PNJ réservés au MJ (ou à qui les a ajoutés).
 * 3.2 (rafales) : `memo`, partagé par toutes les connexions d'une même publication (publish), garde l'état du combat,
 * les personnages de la campagne et ce que l'on lit sur chaque fiche (PV, états, CA) : lus et calculés une fois par
 * publication, plus une fois par connexion. Seul le tri selon les droits du lecteur reste par connexion.
 * @param {any} ctx @param {any} actor @param {any} row @param {any} [memo]
 */
export function project(ctx, actor, row, memo = {}) {
  if (memo.state === undefined) memo.state = parseJson(row.state, {});
  const s = memo.state;
  const driver = canDrive(actor, row);
  if (!memo.chars) memo.chars = new Map(prep(ctx.db, 'SELECT id, owner_id, sheet, share_group, share_gm, status FROM characters WHERE campaign_id = ?').all(actor.campaignId).map((c) => [c.id, c]));
  /** @type {Map<string, any>} */
  const chars = memo.chars;
  if (!memo.pcs) memo.pcs = new Map();
  /** Ce qu'on lit sur la fiche d'un personnage joueur, une fois par publication (la CA seulement si quelqu'un la voit). */
  const lu = (ch) => {
    let f = memo.pcs.get(ch.id);
    if (!f) {
      const sheet = parseJson(ch.sheet);
      f = { sheet, hp: { current: sheet.hp?.current ?? null, max: sheet.hp?.max ?? null, temp: sheet.hp?.temp ?? 0 }, hpState: hpState(sheet, ch.status), st: sheetConditions(sheet), conc: !!sheet.concentration, ac: undefined };
      memo.pcs.set(ch.id, f);
    }
    return f;
  };
  const visuels = new Map();
  const visuelDe = (id) => {
    if (!visuels.has(id)) { let v = null; try { v = visualFor(ctx, actor, 'monstre', String(id)); } catch { v = null; } visuels.set(id, v ? { id: v.id, url: v.url, v: v.v, alt: v.alt || '' } : null); }
    return visuels.get(id);
  };
  const order = (s.order || []).filter((c) => !c.hidden || sees(actor, c)).map((c) => {
    const mine = sees(actor, c);
    const out = { id: c.id, name: c.name, init: c.init, kind: c.kind, characterId: c.characterId || null, ownerId: c.ownerId || null, conditions: c.conditions || [], hidden: !!c.hidden, note: mine ? c.note || '' : undefined, canEdit: c.kind === 'pc' ? (c.ownerId === actor.userId || actor.isGm) : mine };
    if (c.kind === 'pc' && c.characterId && chars.has(c.characterId)) {
      const ch = chars.get(c.characterId);
      const f = lu(ch);
      const level = ch.owner_id === actor.userId ? 'owner' : actor.isGm ? ch.share_gm : ch.share_group;
      if (level === 'owner' || level === 'full') out.hp = { ...f.hp };
      if (level !== 'name') out.hpState = f.hpState;
      if (level === 'owner' || level === 'full') { if (f.ac === undefined) f.ac = sheetAc(f.sheet); out.ac = f.ac; }
      // une seule vérité : les états d'un personnage joueur sont ceux de sa fiche (selon ce que son joueur partage)
      const st = level === 'name' ? { conditions: [], exhaustion: 0 } : f.st;
      out.conditions = [...st.conditions];
      if (st.exhaustion) out.exhaustion = st.exhaustion;
      // 3.1 (VP32, carte vivante) : concentration en cours (l'orbe du jeton), montrée à qui voit les états de la fiche
      if (level !== 'name' && f.conc) out.conc = true;
    } else if (c.creature) {
      // créature du personnage (2.5, J3) : PV, CA et états lus sur la fiche, selon ce que son joueur partage
      const { ch, cr } = creatureOfRow(chars.get(c.creature.charId), c);
      const level = !ch ? 'name' : ch.owner_id === actor.userId ? 'owner' : actor.isGm ? ch.share_gm : ch.share_group;
      out.canEdit = c.ownerId === actor.userId || !!actor.isGm;
      out.creature = { charId: c.creature.charId, id: c.creature.id, kind: cr?.kind || null, gone: !cr || cr.active === false };
      out.conditions = [];
      if (cr && (level === 'owner' || level === 'full')) { out.hp = cr.hp ? { ...cr.hp } : null; out.ac = cr.ac ?? null; out.size = cr.stats?.sz || null; }
      if (cr && level !== 'name') { out.hpState = creatureHpState(cr); out.conditions = [...(cr.conditions || [])]; }
      if (mine) out.note = c.note || '';
    } else if (c.follower) {
      // suivant ou mercenaire (2.9, M12) : PV, CA et états lus sur son entrée, selon ce que le MJ en montre
      Object.assign(out, followersSvc.combatView(ctx, actor, c));
      if (mine) out.note = c.note || '';
    } else if (c.kind !== 'pc') {
      if (mine || c.showHp) out.hp = c.hp ? { ...c.hp } : null;
      // PV d'un PNJ cachés aux joueurs (sauf « PV visibles ») : ils ne savent que s'il est vaincu
      if (c.hp?.max) { const st = hpState({ hp: c.hp }); if (mine || c.showHp || st === 'down' || st === 'dead') out.hpState = st; }
      if (mine) { out.ac = c.ac ?? null; out.srd = c.srd || null; out.showHp = !!c.showHp; if (c.mon) out.mon = c.mon; }
      // 4.0 (finitions-b) : visuel de la fiche du monstre que ce lecteur voit (règles de visibilité des visuels : fiche
      // masquée, statistiques cachées, « montrer aux joueurs ») ; ni l'identifiant de la fiche ni son nom
      if (c.srd?.id) { const v = visuelDe(c.srd.id); if (v) out.visual = v; }
      if (mine && Array.isArray(c.timers) && c.timers.length) {
        out.timers = c.timers.map((t) => {
          const j = (s.order || []).findIndex((x) => x.id === t.ref);
          const ref = j >= 0 ? s.order[j] : null;
          const st = { cond: t.cond, rounds: t.n, edge: t.edge, ref: t.ref, refName: ref && (!ref.hidden || sees(actor, ref)) ? ref.name : null, round: t.R };
          return { ...st, left: timerLeft(t, s.round || 1, s.turn || 0, j), expired: timerExpired(t, s.round || 1, s.turn || 0, j) };
        });
      }
    }
    return out;
  });
  const cur = (s.order || [])[s.turn];
  const readable = (s.log || []).filter((l) => !l.secret || actor.isGm || l.by === actor.userId);
  // dégâts infligés lisibles par ce lecteur, sur TOUT le journal (bilan du MJ, QA MJ-11) : PV réellement perdus, et
  // dégâts annoncés (plus grands quand les PV restants les ont plafonnés : 30 annoncés sur 21 PV)
  // 3.0 (MJ2) : une attaque d'un tour de monstre qui a fait perdre des PV compte comme une ligne « hp »
  const hpLines = readable.filter((l) => l.code === 'hp' || (l.code === 'atk' && l.p?.delta != null));
  const dealt = {
    real: hpLines.reduce((n, l) => { const v = Number(l.p?.delta); return n + (v < 0 ? -v : 0); }, 0),
    asked: hpLines.reduce((n, l) => { const v = Number(l.p?.asked ?? l.p?.delta); return n + (v < 0 ? -v : 0); }, 0),
  };
  return {
    id: row.id, status: row.status, round: s.round || 1, turnId: cur && (!cur.hidden || sees(actor, cur)) ? cur.id : null, dealt,
    order, isGm: !!actor.isGm, log: readable.slice(-30).map((l) => (l.code ? { t: l.t, by: l.by, code: l.code, p: l.p || {}, q: logText(l.code, l.p || {}, actor.user?.lang) } : l)), canDrive: driver, version: row.version, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at, name: s.name || '',
    initCall: s.initCall ? { t: s.initCall.t, n: s.initCall.n || 1 } : null,
    zones: zonesView(ctx, actor, s),
    // cartes 2.2 : plateaux reliés à ce combat (retour du combat vers la carte), seulement pour le combat en cours
    maps: row.status === 'active' ? mapsOfCombat(ctx, actor, s.order, memo) : [],
    // 3.0 (lot 4, MJ2 et JO3) : gestes du meneur, coups reçus, propositions de réaction (chacun ne voit que les siens)
    ...direct.vueDirecte(ctx, actor, row, s),
  };
}

export function current(ctx, actor) {
  const row = ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(actor.campaignId);
  return row ? project(ctx, actor, row) : null;
}
export function list(ctx, actor, { limit = 20 } = {}) {
  return ctx.db.prepare('SELECT * FROM combats WHERE campaign_id = ? ORDER BY created_at DESC LIMIT ?').all(actor.campaignId, Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 20))).map((r) => project(ctx, actor, r));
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
  noterDebutCombat(ctx, actor, { id, campaign_id: actor.campaignId, state: toJson(state) });
  publish(ctx, actor.campaignId, id, 'created');
  return get(ctx, actor, id);
}

function normalizeCombatant(ctx, actor, input) {
  const { _byDriver, ...c } = input;
  if (c.creature) return creatureCombatant(ctx, actor, c, _byDriver);
  if (c.follower) return followersSvc.combatant(ctx, actor, String(c.follower?.id ?? c.follower ?? ''), { init: c.init, name: c.name });
  const kind = oneOf(c.kind || (c.characterId ? 'pc' : 'npc'), ['pc', 'npc', 'ally', 'lair'], { name: 'type' });
  const out = { id: newId(8), kind, addedBy: actor.userId, name: str(c.name || '', { name: 'nom', max: 80 }), init: c.init === undefined || c.init === null || c.init === '' ? null : int(c.init, { min: -20, max: 60, name: 'initiative' }), conditions: [] };
  if (kind === 'pc') {
    const ch = ctx.db.prepare('SELECT id, owner_id, name, sheet FROM characters WHERE id = ? AND campaign_id = ?').get(c.characterId, actor.campaignId);
    if (!ch) throw bad('Personnage introuvable.');
    // un joueur n'inscrit que son propre personnage ; le MJ inscrit tout le monde
    // 4.0 (table-joueurs) : un personnage hors Grimoire (tenu par la table) s'inscrit par tout joueur
    if (!actor.isGm && ch.owner_id !== actor.userId && !_byDriver && !(actor.role === 'player' && estHors(ch))) throw forbidden('Tu ne peux inscrire que ton personnage.');
    out.characterId = ch.id; out.ownerId = ch.owner_id; out.name = out.name || ch.name;
  } else {
    if (!out.name) throw bad('Nom requis.');
    if (c.hp !== undefined) out.hp = { current: int(c.hp?.current ?? c.hp, { min: -999, max: 9999, name: 'PV' }), max: int(c.hp?.max ?? c.hp, { min: 0, max: 9999, name: 'PV max' }) };
    if (c.ac !== undefined) out.ac = int(c.ac, { min: 0, max: 40, name: 'CA' });
    if (c.srd) out.srd = { kind: 'monstre', id: str(c.srd.id || c.srd, { max: 80 }) };
    // 2.3 (M2) : actions et résistances légendaires, Recharge, usages par jour, lus dans le bloc de stats
    if (out.srd) { const mon = trackerFor(ctx, actor, out.srd.id, { lair: !!c.lair }); if (mon) out.mon = mon; }
    // seul le MJ cache des combattants (un joueur qui mène le combat n'a pas de secrets à garder)
    out.hidden = !!c.hidden && actor.isGm; out.showHp = !!c.showHp || !actor.isGm;
  }
  return out;
}
/** Combattant allié tiré d'une créature du personnage : { creature: { charId, id }, init?, name? }. */
function creatureCombatant(ctx, actor, c, byDriver) {
  const charId = str(String(c.creature?.charId ?? ''), { max: 40 }), crId = str(String(c.creature?.id ?? ''), { max: 40 });
  const ch = ctx.db.prepare('SELECT id, owner_id, name, sheet FROM characters WHERE id = ? AND campaign_id = ?').get(charId, actor.campaignId);
  if (!ch) throw bad('Personnage introuvable.');
  // un joueur n'inscrit que ses créatures ; le MJ (et le meneur qui lance le combat) inscrit tout le monde
  if (!actor.isGm && ch.owner_id !== actor.userId && !byDriver) throw forbidden('Tu ne peux inscrire que tes créatures.');
  const cr = (parseJson(ch.sheet).creatures || []).find((x) => x && x.id === crId);
  if (!cr || cr.kind === 'wildshape') throw notFound('Cette créature n’est plus sur la fiche du personnage.');
  const name = str(c.name || '', { name: 'nom', max: 80 }) || creatureName(cr, actor.user?.lang === 'en' ? 'en' : 'fr');
  const init = c.init === undefined || c.init === null || c.init === '' ? null : int(c.init, { min: -20, max: 60, name: 'initiative' });
  return { id: newId(8), kind: 'ally', addedBy: actor.userId, name: name.slice(0, 80), init, conditions: [], creature: { charId: ch.id, id: cr.id }, ownerId: ch.owner_id };
}
/** Suivi d'une créature d'après son bloc de stats (version de règles de la campagne ou contenu maison), ou null. */
function trackerFor(ctx, actor, id, o = {}) {
  try { const ref = monsterRef(ctx, { ...actor, isGm: true }, 'monstre', id); return ref?.item ? monsterTracker(ref.item, o) : null; } catch { return null; }
}
const d6 = () => randomInt(1, 7);
const d20 = () => randomInt(1, 21);
/**
 * Concentration d'une créature après des dégâts (SRD 5.2.1) : sauvegarde de Constitution lancée par le serveur, DD
 * max(10, moitié des dégâts), 30 au plus ; à 0 PV elle prend fin. Ratée avec une résistance légendaire en réserve :
 * le meneur choisit (concAsk). Renvoie la ligne du journal, ou null.
 */
function concAfterDamage(c, dmg) {
  const m = c.mon;
  if (!m?.conc || !(dmg > 0)) return null;
  const spell = m.conc.spell;
  if (c.hp && c.hp.current <= 0) { m.conc = null; delete m.concAsk; return ['concLost', { name: c.name, spell }]; }
  const dc = concDc(dmg), nat = d20(), roll = nat + (Number(m.con) || 0);
  if (roll >= dc) return ['concOk', { name: c.name, roll, dc }];
  if (m.lr?.left > 0) { m.concAsk = { roll, dc }; return ['concFail', { name: c.name, roll, dc }]; }
  m.conc = null; delete m.concAsk;
  return ['concLost', { name: c.name, roll, dc, spell }];
}
function sortOrder(s) {
  const curId = s.order[s.turn]?.id;
  // égalités (SRD 5.2.1 p. 13) : ordre choisi par le meneur (tb, posé par « tieMove ») ; sinon personnages d'abord, puis par nom
  s.order.sort((a, b) => (b.init ?? -99) - (a.init ?? -99) || (a.tb ?? 99) - (b.tb ?? 99) || (a.kind === 'pc' ? -1 : 1) - (b.kind === 'pc' ? -1 : 1) || a.name.localeCompare(b.name));
  // tant que personne n'a joué (le MJ a lancé la rencontre, les joueurs jettent leur initiative), le round 1 commence
  // en haut de l'ordre : un personnage qui rejoint avec 17 joue avant le monstre à 11
  if (!hasStarted(s)) { s.turn = 0; return; }
  const idx = s.order.findIndex((c) => c.id === curId);
  s.turn = idx >= 0 ? idx : 0;
}
/** Le combat a-t-il commencé (un tour a été passé) ? Combats d'avant ce drapeau : une ligne « turn » dans le journal. */
const hasStarted = (s) => !!s.started || (s.round || 1) > 1 || (s.log || []).some((l) => l.code === 'turn');

/**
 * États d'un personnage joueur depuis le combat : appliqués à SA FICHE par le moteur de règles (une seule vérité,
 * chaque changement annulable depuis la fiche). Le service des personnages réserve la fiche à son joueur : le MJ
 * reçoit un refus explicite (code pc_owner_only) plutôt qu'une double liste d'états.
 * args : { id, conditions?: [id|nom…] (liste complète voulue), exhaustion?: 0..6 }.
 */
async function pcConditions(ctx, actor, c, args) {
  if (c.ownerId !== actor.userId) throw new AppError(403, 'pc_owner_only', 'Seul le joueur de ce personnage peut le modifier.');
  const row = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ? AND campaign_id = ?').get(c.characterId, actor.campaignId);
  if (!row) throw notFound('Combattant introuvable.');
  const cur = parseJson(row.sheet);
  const have = new Map((Array.isArray(cur.conditions) ? cur.conditions : []).filter((x) => x && x.id).map((x) => [String(x.id), x]));
  if (Array.isArray(args.conditions)) {
    const want = new Map();
    for (const raw of args.conditions.slice(0, 15)) {
      const v = str(String(raw ?? ''), { max: 40 });
      if (!v || v === 'exhaustion') continue;
      const info = findCondition(v);
      if (info) want.set(info.id, { id: info.id });
      else {
        const known = [...have.values()].find((x) => String(x.name || '').toLowerCase() === v.toLowerCase());
        want.set(known ? String(known.id) : `name:${v}`, known ? { id: known.id } : { name: v });
      }
    }
    // un état libre (« x-… ») se retire par son nom (le moteur recalcule l'identifiant)
    for (const [cid, x] of have) if (!want.has(cid)) await applyAction(ctx, actor, c.characterId, 'condition', cid.startsWith('x-') ? { name: x.name || cid, on: false } : { id: cid, on: false });
    for (const [cid, a] of want) if (!have.has(cid)) await applyAction(ctx, actor, c.characterId, 'condition', { ...a, on: true });
  }
  if (args.exhaustion !== undefined) {
    const value = int(args.exhaustion, { min: 0, max: 6, name: 'valeur' });
    if (value !== (Number(cur.exhaustion) || 0)) await applyAction(ctx, actor, c.characterId, 'exhaustion', { value });
  }
}

/**
 * Opérations : join (joueur inscrit son perso avec son jet), add, update, remove, next, prev, setInit, end, reorder.
 * Le pilote (MJ ou lanceur) fait tout ; un joueur fait join/setInit/conditions sur SON combattant et « next » quand c'est son tour.
 * Asynchrone : les états d'un personnage joueur passent par le moteur de règles (fiche).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {any} action
 * @param {Record<string, any>} [args]
 * @param {{ ifVersion?: number }} [options]
 */
export async function op(ctx, actor, id, action, args = {}, { ifVersion } = {}) {
  // 3.1 (BK4) : l'opération au journal du combat (lignes ajoutées, PV, tour en cours), sans rien changer à son contrat
  return autourCombat(ctx, actor, id, action, args, () => opInterne(ctx, actor, id, action, args, { ifVersion }));
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {any} action
 * @param {Record<string, any>} [args]
 * @param {{ ifVersion?: number }} [options]
 */
async function opInterne(ctx, actor, id, action, args = {}, { ifVersion } = {}) {
  const row = rowOf(ctx, actor, id);
  if (row.status !== 'active' && action !== 'reopen') throw bad('Ce combat est terminé.');
  if (ifVersion != null && Number(ifVersion) !== row.version) throw conflict('Le combat a changé entre-temps.', { current: project(ctx, actor, row) });
  if (actor.role === 'guest') throw forbidden('Un invité ne modifie pas le combat.');
  const s = parseJson(row.state, {});
  s.order ||= []; s.log ||= [];
  const driver = canDrive(actor, row);
  const find = (cid) => { const c = s.order.find((x) => x.id === cid); if (!c) throw notFound('Combattant introuvable.'); return c; };
  if (action === 'conditions') {
    const c = find(args?.id);
    if (c.kind === 'pc' && c.characterId) {
      await pcConditions(ctx, actor, c, args || {});
      publish(ctx, actor.campaignId, id, 'updated');
      return get(ctx, actor, id);
    }
    if (c.creature) {
      await creatureFromCombat(ctx, actor, c, { conditions: Array.isArray(args?.conditions) ? args.conditions : [] });
      publish(ctx, actor.campaignId, id, 'updated');
      return get(ctx, actor, id);
    }
    if (c.follower) {
      // suivant (2.9, M12) : ses états vont à son entrée (le MJ, le MJ de la sortie ou le joueur qui le contrôle)
      followersSvc.fromCombat(ctx, actor, c.follower.id, { conditions: Array.isArray(args?.conditions) ? args.conditions : [] });
      publish(ctx, actor.campaignId, id, 'updated');
      return get(ctx, actor, id);
    }
  }
  if (action === 'update' && args?.id) {
    // créature du personnage : PV, dégâts et CA vont à la fiche ; nom, note (et caché, MJ) restent dans le combat
    const c = find(args.id);
    if (c.creature && (args.hp !== undefined || args.damage !== undefined || args.ac !== undefined)) {
      await creatureFromCombat(ctx, actor, c, args);
      const { hp: _h, damage: _d, ac: _a, log: _l, ...rest } = args;
      if (Object.keys(rest).length <= 1) { publish(ctx, actor.campaignId, id, 'updated'); return get(ctx, actor, id); }
      return opInterne(ctx, actor, id, 'update', rest, {});
    }
    if (c.follower && (args.hp !== undefined || args.damage !== undefined || args.ac !== undefined)) {
      followersSvc.fromCombat(ctx, actor, c.follower.id, args);
      const { hp: _h, damage: _d, ac: _a, log: _l, ...rest } = args;
      if (Object.keys(rest).length <= 1) { publish(ctx, actor.campaignId, id, 'updated'); return get(ctx, actor, id); }
      return opInterne(ctx, actor, id, 'update', rest, {});
    }
  }
  if (direct.DIRECT_OPS.includes(action)) return direct.op(ctx, actor, row, s, action, args || {});
  if (action === 'creatureJoin') return creatureJoin(ctx, actor, row, s, args || {});
  if (action === 'followerJoin') return followerJoin(ctx, actor, row, s, args || {});
  if (action === 'zoneTake') return zoneTake(ctx, actor, row, s, args || {});
  const mineOrDriver = (c) => { if (!(actor.isGm || c.ownerId === actor.userId || (driver && (!c.hidden || c.addedBy === actor.userId)))) throw forbidden('Seul le meneur du combat peut faire ça.'); };
  const onlyDriver = () => { if (!driver) throw forbidden('Seul le meneur du combat peut faire ça.'); };
  let entry = null; // { code, p, secret }
  const extra = []; // lignes secrètes du meneur en plus (recharges, concentration…), après la ligne principale
  const zoneLines = []; // lignes « hp » d'une zone appliquée (secrètes selon la créature, comme un « update »)
  const sheetHits = []; // dégâts d'une zone sur des créatures de personnages (2.5, J3) : écrits sur leur fiche ensuite
  let callPush = false;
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
    case 'setInit': { const c = find(args.id); mineOrDriver(c); c.init = int(args.init, { min: -20, max: 60, name: 'initiative' }); delete c.tb; sortOrder(s); log('init', { name: c.name, init: c.init }, !!c.hidden); break; }
    case 'update': {
      const c = find(args.id);
      if (!(actor.isGm || (c.kind !== 'pc' && c.addedBy === actor.userId))) throw forbidden('Seul le meneur du combat peut faire ça.');
      if (args.hidden !== undefined && !actor.isGm) throw forbidden('Seul le meneur du combat peut faire ça.');
      if (args.name !== undefined) c.name = str(args.name, { min: 1, max: 80, name: 'nom' });
      if (args.hp !== undefined && c.kind !== 'pc' && !c.creature) {
        const before = c.hp ? { ...c.hp } : null;
        c.hp = { current: int(args.hp.current, { min: -999, max: 9999, name: 'PV' }), max: int(args.hp.max ?? c.hp?.max ?? args.hp.current, { min: 0, max: 9999, name: 'PV max' }) };
        // 3.0 (MJ2) : PV temporaires d'une créature (absorbés d'abord par le tour de monstre en un geste)
        const temp = args.hp.temp !== undefined ? int(args.hp.temp, { min: 0, max: 999, name: 'PV temporaires' }) : Number(before?.temp) || 0;
        if (temp) c.hp.temp = temp;
        // soins ou dégâts saisis en PV (pavé du meneur, annulation) : le changement réel, jamais pour une correction du maximum
        if (args.log && before && before.max === c.hp.max && c.hp.current !== before.current) {
          log('hp', { name: c.name, delta: c.hp.current - before.current }, !!c.hidden || !c.showHp);
          const cl = concAfterDamage(c, before.current - c.hp.current);
          if (cl) extra.push({ code: cl[0], p: cl[1], secret: true });
        }
      }
      if (args.damage !== undefined && c.kind !== 'pc' && !c.creature && c.hp) {
        const dmg = int(args.damage, { min: -9999, max: 9999, name: 'dégâts' });
        // soins (dégâts négatifs) plafonnés aux PV max ; le journal dit le changement réel (QA B-25 : « +100 PV » à 52/52)
        const before = c.hp.current;
        // 3.0 (MJ2) : des dégâts entament d'abord les PV temporaires de la créature
        if (dmg > 0 && Number(c.hp.temp) > 0) c.hp = { ...appliquerPv(c.hp, dmg).hp };
        else c.hp.current = Math.max(0, Math.min(c.hp.max || Infinity, c.hp.current - dmg));
        log('hp', { name: c.name, delta: c.hp.current - before, ...(c.hp.current - before !== -dmg ? { asked: -dmg } : {}) }, !!c.hidden || !c.showHp);
        const cl = concAfterDamage(c, dmg);
        if (cl) extra.push({ code: cl[0], p: cl[1], secret: true });
      }
      if (args.ac !== undefined && !c.creature) c.ac = int(args.ac, { min: 0, max: 40, name: 'CA' });
      if (args.hidden !== undefined) { const was = !!c.hidden; c.hidden = !!args.hidden; if (was && !c.hidden) log('appear', { name: c.name }); }
      if (args.showHp !== undefined) c.showHp = !!args.showHp;
      if (args.note !== undefined) c.note = str(args.note, { max: 500 });
      break;
    }
    case 'conditions': {
      const c = find(args.id); mineOrDriver(c);
      c.conditions = (Array.isArray(args.conditions) ? args.conditions : []).slice(0, 15).map((x) => str(String(x), { max: 40 })).filter(Boolean);
      if (Array.isArray(c.timers)) { c.timers = c.timers.filter((t) => c.conditions.some((x) => sameCond(x, t.cond))); if (!c.timers.length) delete c.timers; }
      break;
    }
    case 'condTimer': {
      // durée d'un état d'une créature (QA MJ-10) : { id, cond, rounds, edge: 'start'|'end', ref } ou { id, cond, clear: true }
      const c = find(args.id);
      if (c.kind === 'pc') throw bad('Les effets d’un personnage joueur se suivent sur sa fiche (effets en cours).');
      if (!(actor.isGm || (driver && c.addedBy === actor.userId))) throw forbidden('Seul le meneur du combat peut faire ça.');
      const cond = (c.conditions || []).find((x) => sameCond(x, args.cond));
      if (!cond) throw bad('Cet état n’est pas sur ce combattant.');
      const rest = (c.timers || []).filter((t) => !sameCond(t.cond, cond));
      if (args.clear) { c.timers = rest; if (!c.timers.length) delete c.timers; break; }
      const n = int(args.rounds, { min: 1, max: TIMER_MAX_ROUNDS, name: 'durée' });
      const edge = oneOf(args.edge || 'end', ['start', 'end'], { name: 'type' });
      const refId = args.ref && s.order.some((x) => x.id === args.ref) ? String(args.ref) : c.id;
      const j = s.order.findIndex((x) => x.id === refId);
      c.timers = [...rest, { cond, n, edge, ref: refId, R: timerRound(s.round || 1, s.turn || 0, j, n) }];
      break;
    }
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
      // un combattant caché joue aussi son tour (les joueurs voient « En attente… ») : on ne le saute jamais,
      // quel que soit celui qui avance le tour
      // une créature vaincue (0 PV, hors personnages : eux font leurs jets contre la mort) ne joue plus : on la saute (QA MJ-08)
      const crCache = new Map();
      const crGone = (x) => { if (!crCache.has(x.id)) crCache.set(x.id, creatureOut(creatureOf(ctx, actor.campaignId, x).cr)); return crCache.get(x.id); };
      const out = (x) => x && x.kind !== 'pc' && (x.creature ? crGone(x) : x.follower ? followersSvc.outOfFight(ctx, actor.campaignId, x.follower.id) : x.hp && x.hp.max > 0 && x.hp.current <= 0);
      const fromInit = cur?.init ?? null, fromRound = s.round || 1;
      for (let k = 0; k < s.order.length; k++) {
        s.turn++; if (s.turn >= s.order.length) { s.turn = 0; s.round = (s.round || 1) + 1; }
        if (!out(s.order[s.turn])) break;
      }
      s.started = true;
      // durées écoulées : une ligne au journal du meneur (rappel), une seule fois ; l'état reste (le meneur le retire)
      for (const c of s.order) {
        for (const tm of c.timers || []) {
          if (tm.logged || !timerExpired(tm, s.round || 1, s.turn, s.order.findIndex((x) => x.id === tm.ref))) continue;
          tm.logged = true;
          // ligne secrète : lisible du MJ et de qui a ajouté la créature (pas du joueur qui a passé son tour)
          s.log.push({ t: now(), code: 'expire', p: { name: c.name, cond: tm.cond }, by: c.addedBy || null, secret: true });
        }
      }
      log('turn', { name: s.order[s.turn]?.name || '?' }, !!s.order[s.turn]?.hidden);
      // début du tour d'une créature (2.3, M2) : actions légendaires remises, Recharge relancée (lignes du meneur)
      const curC = s.order[s.turn];
      // 3.0 (JO3) : la réaction d'un personnage revient au début de son tour (réactions proposées hors tour)
      if (s.reacted && curC?.characterId) delete s.reacted[curC.characterId];
      if (curC?.mon) for (const r of startTurn(curC.mon, d6)) extra.push({ code: 'recharge', p: { name: curC.name, what: r.name, roll: r.roll, ready: r.ready }, secret: true, by: curC.addedBy || null });
      // rang 20 (en perdant les égalités) franchi : rappel des actions de repaire des créatures dans leur repaire,
      // sauf si le meneur a mis un combattant « Antre » dans l'ordre
      if (lairCrossed(fromInit, curC?.init ?? null, (s.round || 1) > fromRound) && !s.order.some((x) => x.kind === 'lair')) {
        for (const c of s.order) if (c.mon?.lairActs && c.mon.lair && !out(c)) extra.unshift({ code: 'lairTurn', p: { name: c.name }, secret: true, by: c.addedBy || null });
      }
      break;
    }
    case 'zone': {
      // dégâts de zone en un geste (2.3, M3) : un jet de dégâts, les sauvegardes des créatures, une demande de jet aux
      // personnages ; rien n'est appliqué aux créatures avant « zoneApply » (le meneur peut corriger une sauvegarde)
      onlyDriver();
      const ids = Array.isArray(args.targets) ? [...new Set(args.targets.map(String))] : [];
      if (!ids.length || ids.length > ZONE_LIMITS.targets) throw bad('Choisis entre 1 et 40 cibles.');
      const targets = ids.map(find);
      for (const c of targets) if (c.kind !== 'pc' && !(actor.isGm || (c.creature || c.follower ? c.ownerId === actor.userId || (c.follower && c.addedBy === actor.userId) : c.addedBy === actor.userId))) throw forbidden('Seul le meneur du combat peut faire ça.');
      const name = str(args.name ?? '', { max: ZONE_LIMITS.name, name: 'nom' }) || (actor.user?.lang === 'en' ? 'Area' : 'Zone');
      const ab = args.ab ? oneOf(args.ab, SAVE_ABILITIES, { name: 'sauvegarde' }) : null;
      const dc = ab ? int(args.dc, { min: 1, max: 40, name: 'DD' }) : null;
      const type = args.type ? oneOf(args.type, DAMAGE_TYPES.map((d) => d.id), { name: 'type' }) : null;
      const half = ab ? args.half !== false : false;
      let total, detail, expr = '';
      if (args.given !== undefined && args.given !== null && args.given !== '') { total = int(args.given, { min: 0, max: 999, name: 'dégâts' }); detail = String(total); }
      else {
        expr = str(args.expr ?? '', { min: 1, max: ZONE_LIMITS.expr, name: 'dégâts' });
        let r; try { r = rollDice(expr, { rng: (n) => randomInt(1, Math.max(1, n) + 1), lang: actor.user?.lang }); } catch (e) { throw bad(e.message || 'Expression de dés invalide.'); }
        total = Math.max(0, Math.min(999, r.total)); detail = String(r.detail || r.total);
      }
      const rows = [], pcs = [];
      for (const c of targets) {
        if (c.kind === 'pc') { if (c.characterId) pcs.push({ characterId: c.characterId, name: c.name, ownerId: c.ownerId || null, taken: null }); continue; }
        // créature du personnage (2.5, J3) : son bloc figé sur la fiche (résistances, sauvegardes)
        const block = c.creature ? creatureOf(ctx, actor.campaignId, c).cr?.stats || null : c.follower ? followersSvc.blockOf(ctx, actor.campaignId, c.follower.id) : c.srd?.id ? monsterRef(ctx, { ...actor, isGm: true }, 'monstre', c.srd.id)?.item : null;
        const mods = damageMods(block, type);
        /** @type {Record<string, any>} */
        const row = { id: c.id, name: c.name, hidden: !!c.hidden, ...mods, lrLeft: c.mon?.lr?.left || 0, useLr: false };
        if (ab) { row.bonus = block ? saveBonus(block, ab) : 0; row.guess = !block; row.d20 = d20(); row.roll = row.d20 + row.bonus; row.ok = row.roll >= dc; }
        else row.ok = false;
        row.dmg = zoneDamage(total, { ok: row.ok, half, ...mods });
        rows.push(row);
      }
      // personnages : la sauvegarde part comme une demande de jet (MJ seulement), les dégâts se subissent sur la fiche
      let req = null;
      const pchars = pcs.length && ab && actor.isGm ? rollrequests.playerChars(ctx, actor.campaignId) : new Map();
      const askable = pcs.filter((x) => pchars.has(x.characterId));
      if (ab) for (const x of pcs) if (!pchars.has(x.characterId)) x.manual = true; // sauvegarde à faire à la main (personnage du MJ, meneur qui n'est pas MJ)
      if (askable.length) {
        const note = `${name} : ${total}${type ? ` ${dmgName(type, actor.user?.lang)}` : ''}${half ? (actor.user?.lang === 'en' ? ', half on a success' : ', moitié si réussite') : ''}`.slice(0, 120);
        req = rollrequests.create(ctx, actor, { check: { type: 'save', id: ab }, targets: askable.map((x) => x.characterId), dc, showDc: true, note }).id;
      }
      const z = { id: newId(), name, expr, total, detail, type, ab, dc, half, by: actor.userId, t: now(), req, applied: !rows.length, rows, pcs };
      s.zones = [...(s.zones || []).filter((x) => x.applied), z].slice(-ZONE_LIMITS.keep);
      log('zone', { what: name, total, type, ab, dc, ...(expr ? { expr } : {}) }, targets.every((c) => c.hidden));
      break;
    }
    case 'zoneSet': {
      // { zone, id, ok?, useLr?, skip? } : corriger une sauvegarde, utiliser une résistance légendaire, retirer une cible
      onlyDriver();
      const z = (s.zones || []).find((x) => x.id === args.zone && !x.applied);
      if (!z) throw notFound('Zone introuvable ou déjà appliquée.');
      const r = z.rows.find((x) => x.id === args.id);
      if (!r) throw notFound('Combattant introuvable.');
      if (args.skip) z.rows = z.rows.filter((x) => x !== r);
      else {
        if (args.useLr !== undefined) { if (args.useLr && !(r.lrLeft > 0)) throw bad('Plus de résistance légendaire aujourd’hui.'); r.useLr = !!args.useLr; if (r.useLr) r.ok = true; }
        if (args.ok !== undefined) { r.ok = !!args.ok; if (!r.ok) r.useLr = false; }
        r.dmg = zoneDamage(z.total, { ok: r.ok, half: z.half, imm: r.imm, res: r.res, vul: r.vul });
      }
      break;
    }
    case 'zoneApply': {
      onlyDriver();
      const z = (s.zones || []).find((x) => x.id === args.zone && !x.applied);
      if (!z) throw notFound('Zone introuvable ou déjà appliquée.');
      const lines = [];
      for (const r of z.rows) {
        const c = s.order.find((x) => x.id === r.id);
        if (c?.creature || c?.follower) {
          // créature du personnage ou suivant (2.9, M12) : les dégâts vont à sa fiche, après l'enregistrement du combat
          if (r.dmg > 0) sheetHits.push({ c, dmg: r.dmg });
          lines.push({ code: 'hp', p: { name: c.name, delta: -r.dmg, what: z.name, ...(z.ab ? { ok: r.ok, roll: r.roll, dc: z.dc } : {}) }, secret: false });
          continue;
        }
        if (!c || !c.hp) continue;
        if (r.useLr && c.mon?.lr?.left > 0) c.mon.lr.left -= 1;
        const before = c.hp.current;
        c.hp.current = Math.max(0, c.hp.current - r.dmg);
        const mod = r.imm ? 'imm' : r.res && !r.vul ? 'res' : r.vul && !r.res ? 'vul' : null;
        lines.push({ code: 'hp', p: { name: c.name, delta: c.hp.current - before, ...(c.hp.current - before !== -r.dmg ? { asked: -r.dmg } : {}), what: z.name, ...(z.ab ? { ok: r.ok, roll: r.roll, dc: z.dc } : {}), ...(mod ? { mod } : {}), ...(r.useLr ? { lr: true } : {}) }, secret: !!c.hidden || !c.showHp });
        const cl = concAfterDamage(c, r.dmg);
        if (cl) extra.push({ code: cl[0], p: cl[1], secret: true });
      }
      z.applied = true; z.rows = z.rows.map((r) => ({ id: r.id, name: r.name, ok: r.ok, dmg: r.dmg, hidden: r.hidden }));
      zoneLines.push(...lines);
      break;
    }
    case 'zoneCancel': {
      onlyDriver();
      const z = (s.zones || []).find((x) => x.id === args.zone);
      if (!z) throw notFound('Zone introuvable ou déjà appliquée.');
      s.zones = s.zones.filter((x) => x !== z);
      if (z.req && actor.isGm) { try { rollrequests.close(ctx, actor, z.req); } catch { /* déjà close */ } }
      log('zoneCancel', { what: z.name });
      break;
    }
    case 'monster': {
      // suivi d'une créature par son meneur (2.3, M2) : { id, act, … }
      const c = find(args.id);
      if (c.kind === 'pc') throw bad('Ce combattant n’est pas une créature.');
      if (!(actor.isGm || (driver && c.addedBy === actor.userId))) throw forbidden('Seul le meneur du combat peut faire ça.');
      if (!c.mon && c.srd) c.mon = trackerFor(ctx, actor, c.srd.id) || undefined; // combats commencés avant la 2.3
      const m = c.mon;
      if (!m) throw bad('Rien à suivre pour cette créature.');
      const sec = (code, p) => log(code, { name: c.name, ...p }, true);
      const delta = (x, d) => { const before = x.left; x.left = Math.max(0, Math.min(x.max, x.left + d)); return x.left - before; };
      const act = oneOf(args.act, ['la', 'lr', 'use', 'rech', 'conc', 'concAsk', 'lair', 'rest'], { name: 'action' });
      if (act === 'la') {
        if (!m.la) throw bad('Rien à suivre pour cette créature.');
        const what = args.what ? str(args.what, { max: 80 }) : '';
        const d = args.d !== undefined ? int(args.d, { min: -3, max: 9, name: 'nombre' }) : -legendaryCost(what);
        if (d < 0 && m.la.left + d < 0) throw bad('Plus d’action légendaire avant son prochain tour.');
        if (delta(m.la, d) < 0) sec('legendary', { what, left: m.la.left, max: m.la.max });
      } else if (act === 'lr') {
        if (!m.lr) throw bad('Rien à suivre pour cette créature.');
        const d = int(args.d ?? -1, { min: -1, max: 9, name: 'nombre' });
        if (d < 0 && !m.lr.left) throw bad('Plus de résistance légendaire aujourd’hui.');
        if (delta(m.lr, d) < 0) sec('lres', { left: m.lr.left, max: m.lr.max });
      } else if (act === 'use') {
        const u = (m.uses || []).find((x) => x.k === args.k);
        if (!u) throw bad('Usage inconnu.');
        const d = int(args.d ?? -1, { min: -9, max: 9, name: 'nombre' });
        if (d < 0 && !u.left) throw bad('Plus d’usage aujourd’hui.');
        if (delta(u, d) < 0) sec('use', { what: u.name, left: u.left, max: u.max });
      } else if (act === 'rech') {
        const r = (m.rech || []).find((x) => x.k === args.k);
        if (!r) throw bad('Usage inconnu.');
        const ready = !!args.ready;
        if (r.ready && !ready) sec('used', { what: r.name });
        r.ready = ready;
      } else if (act === 'conc') {
        const spell = args.spell ? str(args.spell, { max: 80 }) : '';
        const was = m.conc?.spell || '';
        m.conc = spell ? { spell } : null; delete m.concAsk;
        if (spell) sec('conc', { spell }); else if (was) sec('concEnd', { spell: was });
      } else if (act === 'concAsk') {
        if (!m.concAsk) break;
        const ask = m.concAsk; delete m.concAsk;
        if (args.useLr && m.lr?.left > 0) { m.lr.left--; sec('lres', { left: m.lr.left, max: m.lr.max }); } else { const spell = m.conc?.spell; m.conc = null; sec('concLost', { roll: ask.roll, dc: ask.dc, spell }); }
      } else if (act === 'lair') {
        if (!m.hasLair) throw bad('Cette créature n’a pas de repaire dans son bloc de stats.');
        setLair(m, !!args.on); sec('lair', { on: m.lair });
      } else if (act === 'rest') { resetTracker(m); sec('rest', {}); }
      break;
    }
    case 'prev': { onlyDriver(); if (!s.order.length) break; s.started = true; s.turn--; if (s.turn < 0) { s.turn = s.order.length - 1; s.round = Math.max(1, (s.round || 1) - 1); } break; }
    case 'callInit': {
      // geste du meneur vers les téléphones (2.0, chantier F) : chaque joueur dont le personnage n'est pas encore dans
      // l'ordre saisit son dé physique ou lance ; rien n'est lancé à sa place
      onlyDriver();
      // au plus un avis push toutes les 30 s par combat (audit 2.0, B-4) : l'appel reste visible dans la vue
      callPush = !s.initCall?.t || Date.parse(now()) - Date.parse(s.initCall.t) >= CALL_PUSH_GAP_MS;
      s.initCall = { t: now(), by: actor.userId, n: (Number(s.initCall?.n) || 0) + 1 };
      log('call'); break;
    }
    case 'tieMove': {
      // départager des ex aequo : le meneur monte ou descend un combattant parmi ceux qui ont la même initiative
      onlyDriver();
      const c = find(args.id);
      const same = s.order.filter((x) => (x.init ?? -99) === (c.init ?? -99));
      if (same.length < 2) throw bad('Aucune égalité d’initiative à départager.');
      const i = same.indexOf(c), j = i + (args.dir === 'down' ? 1 : -1);
      if (j < 0 || j >= same.length) break;
      [same[i], same[j]] = [same[j], same[i]];
      same.forEach((x, k) => { x.tb = k; });
      sortOrder(s); log('tie', { name: c.name, init: c.init }, !!c.hidden); break;
    }
    case 'end': { onlyDriver(); log('end'); break; }
    case 'reopen': { onlyDriver(); log('reopen'); break; }
    default: throw bad(`Action inconnue : ${action}.`);
  }
  const t = now();
  // une ligne secrète n'est lisible que du MJ et de son auteur : quand un joueur passe le tour à un combattant caché,
  // il n'en est pas l'« auteur » (sinon il lirait le nom du monstre caché)
  if (entry) {
    const by = entry.secret && entry.code === 'turn' && !actor.isGm ? null : actor.userId;
    s.log.push({ t, code: entry.code, p: entry.p, by, ...(entry.secret ? { secret: true } : {}) });
  }
  for (const x of zoneLines) s.log.push({ t, code: x.code, p: x.p, by: actor.userId, ...(x.secret ? { secret: true } : {}) });
  // lignes du meneur (recharge au début du tour d'une créature, concentration) : lisibles du MJ et de qui l'a ajoutée
  for (const x of extra) s.log.push({ t, code: x.code, p: x.p, by: x.by !== undefined ? x.by : actor.userId, secret: true });
  if (s.log.length > 200) s.log = s.log.slice(-200);
  const status = action === 'end' ? 'ended' : action === 'reopen' ? 'active' : row.status;
  const r = ctx.db.prepare('UPDATE combats SET state = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), status, t, id, row.version);
  if (!r.changes) throw conflict('Le combat a changé entre-temps.');
  for (const h of sheetHits) {
    // une créature retirée de la fiche entre-temps : la ligne du journal reste, la fiche n'a rien à subir
    if (h.c.follower) { try { followersSvc.fromCombat(ctx, actor, h.c.follower.id, { damage: h.dmg }, { trusted: true }); } catch { /* suivant retiré : rien à écrire */ } continue; }
    try { await applyAction(ctx, actor, h.c.creature.charId, 'creatureHp', { id: h.c.creature.id, op: 'damage', amount: h.dmg }); } catch { /* fiche refusée : rien à écrire */ }
  }
  publish(ctx, actor.campaignId, id, 'updated');
  if (action === 'callInit' && callPush) callInitNotify(ctx, actor, id, s);
  // « c'est à toi » : notifie le joueur dont c'est le tour ; « tu es le prochain » : celui qui suit (temps réel seulement)
  const now_ = s.order[s.turn];
  if (status === 'active' && now_ && now_.id !== before) {
    if (now_.ownerId && !now_.hidden) notifyUser(ctx, now_.ownerId, actor.campaignId, 'your_turn', { combatId: id, name: now_.name, round: s.round }, { push: true, store: false });
    const deck = nextVisible(s.order, s.turn);
    if (deck && deck.c.ownerId && deck.c.id !== now_.id && deck.c.ownerId !== now_.ownerId) {
      notifyUser(ctx, deck.c.ownerId, actor.campaignId, 'on_deck', { combatId: id, name: deck.c.name, round: (s.round || 1) + (deck.wrapped ? 1 : 0) }, { push: false, store: false });
    }
  }
  return get(ctx, actor, id);
}

/**
 * Une créature du personnage rejoint le combat (2.5, J3) : { characterId, creatureId, init? }. Son joueur ou le MJ
 * (ou le meneur du combat) l'inscrit ; le destrier (Find Steed) partage l'initiative de son cavalier s'il est déjà
 * dans l'ordre (il joue juste après lui : les personnages passent d'abord à égalité) ; les autres ont leur propre jet.
 */
async function creatureJoin(ctx, actor, row, s, args) {
  const driver = canDrive(actor, row);
  const charId = String(args.characterId ?? ''), crId = String(args.creatureId ?? '');
  const c = creatureCombatant(ctx, actor, { creature: { charId, id: crId }, init: args.init, name: args.name }, driver);
  if (s.order.some((x) => x.creature && x.creature.charId === charId && x.creature.id === crId)) throw conflict('Cette créature est déjà dans le combat.');
  if (s.order.length >= MAX) throw bad('Trop de combattants.');
  const { cr } = creatureOf(ctx, actor.campaignId, c);
  if (creatureOut(cr)) throw bad('Cette créature est hors de combat (0 PV ou absente).');
  if (cr.kind === 'steed' && c.init === null) { const rider = s.order.find((x) => x.characterId === charId); if (rider && rider.init != null) c.init = rider.init; }
  s.order.push(c); sortOrder(s);
  const t = now();
  s.log.push({ t, code: 'join', p: { name: c.name, init: c.init }, by: actor.userId });
  if (s.log.length > 200) s.log = s.log.slice(-200);
  const r = ctx.db.prepare('UPDATE combats SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), t, row.id, row.version);
  if (!r.changes) throw conflict('Le combat a changé entre-temps.');
  publish(ctx, actor.campaignId, row.id, 'updated');
  return get(ctx, actor, row.id);
}

/**
 * Un suivant ou un mercenaire rejoint le combat (2.9, M12) : { followerId, init? }. Le MJ, le MJ de la sortie ou le joueur
 * qui le contrôle l'inscrit (services/followers.js combatant) ; il joue comme allié, son contrôleur reçoit « c'est à toi ».
 */
function followerJoin(ctx, actor, row, s, args) {
  const fid = String(args.followerId ?? '');
  if (s.order.some((x) => x.follower?.id === fid)) throw conflict('Ce suivant est déjà dans le combat.');
  if (s.order.length >= MAX) throw bad('Trop de combattants.');
  const c = followersSvc.combatant(ctx, actor, fid, { init: args.init, name: args.name });
  s.order.push(c); sortOrder(s);
  const t = now();
  s.log.push({ t, code: 'join', p: { name: c.name, init: c.init }, by: actor.userId });
  if (s.log.length > 200) s.log = s.log.slice(-200);
  const r = ctx.db.prepare('UPDATE combats SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), t, row.id, row.version);
  if (!r.changes) throw conflict('Le combat a changé entre-temps.');
  publish(ctx, actor.campaignId, row.id, 'updated');
  return get(ctx, actor, row.id);
}

/** Réponses aux demandes de jet des zones : Map « demande:personnage » → success (1, 0 ou null). */
function zoneAnswers(ctx, zones) {
  const reqs = [...new Set((zones || []).map((z) => z.req).filter(Boolean))];
  const out = new Map();
  for (const r of reqs) for (const a of ctx.db.prepare('SELECT character_id, success FROM roll_answers WHERE request_id = ?').all(r)) out.set(`${r}:${a.character_id}`, a.success);
  return out;
}

/**
 * Un joueur subit les dégâts d'une zone sur la fiche de son personnage (2.3, M3) : montant calculé ici (sa réponse à
 * la demande de jet), marqué « subi » dans le combat AVANT d'écrire la fiche (pas de double peine si deux appels se
 * croisent), puis action « damage » du moteur, qui applique les résistances de la fiche.
 */
async function zoneTake(ctx, actor, row, s, args) {
  const z = (s.zones || []).find((x) => x.id === args.zone);
  if (!z) throw notFound('Zone introuvable ou déjà appliquée.');
  const pc = z.pcs.find((x) => x.characterId === args.characterId);
  if (!pc) throw notFound('Ce personnage n’est pas dans cette zone.');
  if (pc.ownerId !== actor.userId) throw forbidden('Seul le joueur de ce personnage peut le modifier.');
  if (pc.taken != null) throw conflict('Dégâts déjà subis.');
  const success = z.req ? zoneAnswers(ctx, [z]).get(`${z.req}:${pc.characterId}`) : null;
  const due = pcDue(z, success);
  if (due == null) throw bad('Fais d’abord ta sauvegarde (demande de jet).');
  pc.taken = due;
  s.log.push({ t: now(), code: 'zoneTake', p: { name: pc.name, n: due, what: z.name }, by: actor.userId });
  const r = ctx.db.prepare('UPDATE combats SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(toJson(s), now(), row.id, row.version);
  if (!r.changes) throw conflict('Le combat a changé entre-temps.');
  try {
    if (due > 0) await applyAction(ctx, actor, pc.characterId, 'damage', { amount: due, ...(z.type ? { type: z.type } : {}), reason: z.name });
  } catch (e) {
    // la fiche a refusé : on rend la ligne de la zone (sur la version fraîche du combat)
    const fresh = ctx.db.prepare('SELECT * FROM combats WHERE id = ?').get(row.id);
    const fs = parseJson(fresh.state, {});
    const fz = (fs.zones || []).find((x) => x.id === z.id); const fp = fz?.pcs.find((x) => x.characterId === pc.characterId);
    if (fp) { fp.taken = null; ctx.db.prepare('UPDATE combats SET state = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(fs), now(), row.id); }
    publish(ctx, actor.campaignId, row.id, 'updated');
    throw e;
  }
  publish(ctx, actor.campaignId, row.id, 'updated');
  return get(ctx, actor, row.id);
}

/**
 * Temps réel : tout membre (et l'écran de table) apprend que le combat a changé. 2.13 (BK1) : chacun reçoit aussi le
 * combat tel qu'il le voit (`item` : project(), combattants cachés et PV selon ses droits) ; l'écran de table : l'avis seul.
 */
function publish(ctx, campaignId, id, action) {
  /** @type {any} */
  let row;
  const once = () => (row === undefined ? (row = ctx.db.prepare('SELECT * FROM combats WHERE id = ? AND campaign_id = ?').get(id, campaignId) || null) : row);
  const memo = {};
  ctx.hub?.publish(campaignId, { kind: 'combat', id, action }, undefined, { project: (a) => (a.display || !once() ? null : { item: project(ctx, a, once(), memo) }) });
}
/** Outils internes prêtés au combat en direct (services/combat-direct.js, 3.0 lot 4) : une seule vérité pour les droits,
 *  la concentration, la CA des personnages et la publication projetée. */
export function kitCombat() { return { canDrive, creatureOf, concAfterDamage, publish, sheetAc, trackerFor, get, op }; }
// une fiche qui change (PV, états, créatures) change le combat en cours où elle figure : il est annoncé avec elle
onCharacterPublished((ctx, campaignId, characterId) => {
  const r = ctx.db.prepare("SELECT id, state FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(campaignId);
  if (!r) return;
  const order = parseJson(r.state, {}).order || [];
  if (order.some((c) => c && (c.characterId === characterId || c.creature?.charId === characterId))) publish(ctx, campaignId, r.id, 'updated');
});

/**
 * « Lancez l'initiative » : avis en temps réel et en push (urgent) aux joueurs qui ont un personnage actif pas encore
 * inscrit dans l'ordre. Rien n'est stocké (la cloche n'en garde pas trace) : l'appel vit dans le combat (initCall).
 */
const CALL_PUSH_GAP_MS = 30_000;
function callInitNotify(ctx, actor, combatId, s) {
  const inOrder = new Set((s.order || []).map((c) => c.characterId).filter(Boolean));
  const rows = ctx.db.prepare("SELECT c.id, c.owner_id, c.name FROM characters c JOIN memberships m ON m.campaign_id = c.campaign_id AND m.user_id = c.owner_id WHERE c.campaign_id = ? AND c.status = 'active' AND m.role = 'player'").all(actor.campaignId);
  const users = new Map();
  for (const r of rows) if (!inOrder.has(r.id) && r.owner_id !== actor.userId && !users.has(r.owner_id)) users.set(r.owner_id, r.name);
  for (const [uid, name] of users) notifyUser(ctx, uid, actor.campaignId, 'init_call', { combatId, name, title: s.name || '' }, { push: true, store: false });
}
