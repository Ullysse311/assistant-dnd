/* Dés animés (écran de table et lanceur de l'appli) : logique pure, sans DOM, testée par test/web/des-anim.test.js.
   - File des cartes de l'écran de table : plusieurs jets presque simultanés s'affichent côte à côte (une carte par
     jet, jamais l'une sur l'autre), au plus `MAX_VISIBLE[taille]` à la fois ; les suivants attendent. Deux jets d'un
     même joueur se suivent dans l'ordre (le second remplace le premier dans la même place, une fois lu). Priorités :
     critique et échec critique d'abord (et affichés plus longtemps), puis attaque, sauvegarde, initiative et
     sauvegarde contre la mort, puis le reste. Un jet trop ancien à l'arrivée (écran rallumé) va seulement à l'historique.
   - Disposition de la grille selon le nombre de cartes et la taille choisie par le MJ.
   - Mentions d'une carte (critique, 20 naturel, avantage…).
   - 3.0 (VP4, VP23) : dés 3D voulus ou non, grand moment d'un jet (complet, simple éclat ou rien) et son rythme (un
     grand moment au plus par minute et par personne). */
import { TV_DICE_DEFAULTS, critOf } from '../../../shared/dicelook.js';

/** Cartes visibles à la fois selon la taille réglée par le MJ. */
export const MAX_VISIBLE = { s: 6, m: 4, l: 2 };
/** Un jet arrivé plus de 15 s après avoir été lancé n'est pas animé (il est seulement dans l'historique). */
export const STALE_MS = 15000;
/** Une carte reste au moins ce temps avant que le jet suivant du même joueur ne la remplace. */
export const MIN_SHOW_MS = 2200;
/** Au-delà, les jets en attente les moins prioritaires et les plus anciens passent directement à l'historique. */
export const MAX_WAIT = 12;

const HIGH = new Set(['attack', 'save', 'death', 'init']);
/** Priorité d'un jet : 3 critique ou échec critique, 2 attaque / sauvegarde / initiative / mort, 1 le reste. */
export function priorityOf(roll = {}) {
  if (roll.crit || roll.fumble) return 3;
  return HIGH.has(roll.nature) ? 2 : 1;
}
/** Durée d'affichage d'une carte (ms) : la durée du MJ, une fois et demie pour un critique, +1 s au-delà de 6 dés. */
export function durationOf(roll = {}, seconds = TV_DICE_DEFAULTS.duration) {
  const base = Math.max(3, Math.min(15, Number(seconds) || TV_DICE_DEFAULTS.duration)) * 1000;
  return Math.round(base * (roll.crit || roll.fumble ? 1.5 : 1) + ((roll.faces?.length || 0) > 6 ? 1000 : 0));
}

/**
 * File des cartes. o : { size: s|m|l, duration (s) }. Chaque jet : { id, who: { key }, nature, crit, fumble, faces }.
 * push(roll, { age, at }) → 'queued' | 'stale' | 'dup' ; step(at) → { visible: [{ roll, key, shownAt, until }],
 * changed, nextAt } (nextAt : prochain instant où l'affichage doit être revu, ou null).
 */
export function createRollQueue({ size = TV_DICE_DEFAULTS.size, duration = TV_DICE_DEFAULTS.duration } = {}) {
  let max = MAX_VISIBLE[size] || MAX_VISIBLE.m;
  let seconds = duration;
  const seen = new Set();
  let visible = [];
  let waiting = [];
  let seq = 0;
  const keyOf = (roll) => String(roll?.who?.key || roll?.id);
  const card = (w, at) => ({ roll: w.roll, key: w.key, shownAt: at, until: at + durationOf(w.roll, seconds) });
  function trim() {
    if (waiting.length <= MAX_WAIT) return;
    // les moins prioritaires d'abord, puis les plus anciens
    const order = [...waiting].sort((a, b) => a.prio - b.prio || a.seq - b.seq);
    const drop = new Set(order.slice(0, waiting.length - MAX_WAIT));
    waiting = waiting.filter((w) => !drop.has(w));
  }
  return {
    configure(o = {}) {
      if (o.size) max = MAX_VISIBLE[o.size] || MAX_VISIBLE.m;
      if (o.duration) seconds = o.duration;
    },
    /** Jets déjà connus (premier chargement) : jamais animés. */
    markSeen(ids = []) { for (const id of ids) seen.add(id); },
    push(roll, { age = 0, at = Date.now() } = {}) {
      if (!roll?.id || seen.has(roll.id)) return 'dup';
      seen.add(roll.id);
      if (age > STALE_MS) return 'stale';
      waiting.push({ roll, key: keyOf(roll), prio: priorityOf(roll), arrived: at, seq: seq++ });
      trim();
      return 'queued';
    },
    step(at = Date.now()) {
      const before = visible.map((c) => c.roll.id).join(',');
      visible = visible.filter((c) => c.until > at);
      // un seul candidat par joueur à la fois (le plus ancien) : ses jets restent dans l'ordre
      const firstOf = new Map();
      for (const w of waiting) if (!firstOf.has(w.key)) firstOf.set(w.key, w);
      const candidates = [...firstOf.values()].sort((a, b) => b.prio - a.prio || a.seq - b.seq);
      for (const w of candidates) {
        const i = visible.findIndex((c) => c.key === w.key);
        if (i >= 0) {
          if (at - visible[i].shownAt < MIN_SHOW_MS) continue;
          visible[i] = card(w, at); // même place : la carte du joueur est remplacée par son jet suivant
        } else if (visible.length < max) visible.push(card(w, at));
        else continue;
        waiting = waiting.filter((x) => x !== w);
      }
      let nextAt = null;
      const soon = (t) => { if (t > at && (nextAt === null || t < nextAt)) nextAt = t; };
      for (const c of visible) soon(c.until);
      for (const w of waiting) { const c = visible.find((v) => v.key === w.key); if (c) soon(c.shownAt + MIN_SHOW_MS); }
      return { visible: visible.slice(), changed: visible.map((c) => c.roll.id).join(',') !== before, nextAt };
    },
    clear() { visible = []; waiting = []; },
    get visible() { return visible.slice(); },
    get waiting() { return waiting.map((w) => w.roll); },
  };
}

/** Colonnes et lignes de la grille des cartes : n cartes, taille s|m|l. */
export function layoutFor(n, size = 'm') {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  if (k <= 1) return { cols: 1, rows: k };
  let cols;
  if (size === 'l') cols = 2;
  else if (size === 's') cols = k <= 4 ? k : 3;
  else cols = k === 4 ? 2 : Math.min(k, 3);
  cols = Math.min(cols, k);
  return { cols, rows: Math.ceil(k / cols) };
}

/**
 * Mentions d'une carte, dans l'ordre d'affichage : 'crit' (coup critique) ou 'nat20' (20 naturel hors attaque),
 * 'fumble' (échec critique) ou 'nat1', 'adv' ou 'dis' (avantage et désavantage s'annulent), 'physical' (vrais dés).
 */
export function badgesOf(roll = {}) {
  const out = [];
  if (roll.crit) out.push('crit'); else if (roll.nat20) out.push('nat20');
  if (roll.fumble) out.push('fumble'); else if (roll.nat1) out.push('nat1');
  if (roll.adv && !roll.dis) out.push('adv'); else if (roll.dis && !roll.adv) out.push('dis');
  if (roll.physical) out.push('physical');
  return out;
}

/** Jet de l'appli (résultat du moteur) → forme d'une carte (celle des jets de l'écran de table). */
export function cardOfResult(r = {}, { faces = [], more = 0, nature = 'roll', look = null, who = null } = {}) {
  return {
    id: r.id || `local-${Math.random().toString(36).slice(2)}`, who: who || { key: 'me', name: '' }, look, nature,
    label: r.label || '', expr: r.expr || '', total: r.total ?? null, ...critOf(nature, r), nat20: !!r.nat20, nat1: !!r.nat1,
    adv: !!r.adv && !r.dis, dis: !!r.dis && !r.adv, physical: !!r.physical, faces, more,
  };
}

/** Le jet est-il assez nouveau pour être animé ? (âge calculé avec l'heure du serveur : pas de décalage d'horloge) */
export const isFresh = (roll, serverNow) => !!roll?.at && !!serverNow && (Date.parse(serverNow) - Date.parse(roll.at)) <= STALE_MS;

// ------------------------------------------------------------ 3.0 : dés 3D et grands moments (VP4, VP23)
/** Écart minimal entre deux grands moments pour une même personne (règle de mise en scène du lot 4). */
export const MOMENT_GAP_MS = 60000;
/**
 * Dés 3D voulus pour ce jet ? Réglage « Dés en 3D » (prefs.dice3d, oui par défaut), animations normales, pas de vrais dés
 * (le joueur a lancé les siens) ; l'appareil décide ensuite (WebGL 2 présent, assez rapide).
 */
export function wants3d(prefs = {}, { motion = 'normal', roll = {} } = {}) {
  return prefs.dice3d !== false && prefs.diceAnim !== false && motion === 'normal' && !roll.physical;
}
/**
 * Mise en scène d'un jet posé : 'full' (grand moment : critique ou échec critique, au plus un par minute, sauf réglage
 * « un simple éclat »), 'flash' (éclat court : 20 ou 1 naturel hors attaque, ou grand moment réduit), 'none'.
 * Animations « aucune » : rien (la phrase pour les lecteurs d'écran reste).
 */
export function momentDe(roll = {}, { prefs = {}, motion = 'normal', lastAt = 0, now = Date.now() } = {}) {
  if (motion === 'none') return 'none';
  const big = !!(roll.crit || roll.fumble);
  if (!big) return roll.nat20 || roll.nat1 ? 'flash' : 'none';
  if (prefs.diceMoments === 'flash') return 'flash';
  return now - (Number(lastAt) || 0) < MOMENT_GAP_MS ? 'flash' : 'full';
}
/** Jet de l'historique ou du temps réel ({ result, userName, look… }) → forme d'une carte. */
export function cardOfItem(it = {}, { faces = [], more = 0, nature = 'roll' } = {}) {
  const r = it.result || {};
  return {
    id: it.id, who: { key: it.userId || it.id, name: it.userName || '', character: null }, look: it.look || null, nature,
    label: it.label || '', expr: it.expr || '', total: r.total ?? null, ...critOf(nature, r), nat20: !!r.nat20, nat1: !!r.nat1,
    adv: !!r.adv && !r.dis, dis: !!r.dis && !r.adv, physical: !!r.physical, faces, more,
  };
}
