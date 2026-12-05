/* Petits outils de l'écran du MJ : logique pure, testée sous Node (aucun DOM).
   Monnaie : total d'un tas de pièces, valeur dans chaque pièce, le moins de pièces possible, partage entre N et poids
   (50 pièces = 1 lb, SRD 5.2.1). Minuteur : état { dur, end, left, label } en millisecondes ; « end » est l'heure de fin
   quand il tourne, « left » ce qui reste quand il est arrêté. Les fonctions rendent un nouvel état (rien n'est modifié). */
import { COIN_ORDER, COIN_CP } from '../../../shared/rules/character.js';

export const COINS = COIN_ORDER; // pp, gp, ep, sp, cp
export const COINS_PER_LB = 50;
const MAX_COINS = 1e9;
const count = (v) => {
  const n = Math.floor(Number(String(v ?? '').trim().replace(',', '.')));
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_COINS) : 0;
};

/** Tas de pièces nettoyé : entiers positifs, pièces inconnues ignorées. */
export function cleanCoins(o) {
  return Object.fromEntries(COINS.map((c) => [c, count(o?.[c])]));
}
/** Valeur totale en pièces de cuivre. */
export const coinsCp = (o) => { const m = cleanCoins(o); return COINS.reduce((t, c) => t + m[c] * COIN_CP[c], 0); };
/** Nombre de pièces. */
export const coinCount = (o) => { const m = cleanCoins(o); return COINS.reduce((t, c) => t + m[c], 0); };
/** Poids des pièces en livres. */
export const coinWeightLb = (o) => coinCount(o) / COINS_PER_LB;
/** Valeur d'un montant (pc) exprimée dans une pièce, à deux décimales : 1234 pc = 12,34 po. */
export function inCoin(cp, coin) {
  const v = (Math.max(0, Number(cp) || 0)) / (COIN_CP[coin] || 100);
  return Math.round(v * 100) / 100;
}
/** Le moins de pièces possible pour un montant (pc), parmi les pièces données (électrum exclu par défaut). */
export function breakdown(cp, coins = ['pp', 'gp', 'sp', 'cp']) {
  let left = Math.max(0, Math.floor(Number(cp) || 0));
  const out = Object.fromEntries(COINS.map((c) => [c, 0]));
  for (const c of COINS.filter((x) => coins.includes(x))) {
    out[c] = Math.floor(left / COIN_CP[c]);
    left -= out[c] * COIN_CP[c];
  }
  return out;
}
/** Partage équitable d'un montant (pc) entre n : part de chacun et reste indivisible (en pc). */
export function split(cp, n) {
  const k = Math.max(1, Math.min(100, Math.floor(Number(n) || 1)));
  const total = Math.max(0, Math.floor(Number(cp) || 0));
  const each = Math.floor(total / k);
  return { n: k, each, rest: total - each * k };
}

// ------------------------------------------------------------ minuteur
export const TIMER_PRESETS = [60, 180, 300, 600, 1800]; // secondes
export const TIMER_MAX = 24 * 3600 * 1000;
const clampMs = (ms) => Math.max(0, Math.min(TIMER_MAX, Math.round(Number(ms) || 0)));

/** Nouveau minuteur arrêté, réglé sur ms. */
export const newTimer = (ms, label = '') => ({ dur: clampMs(ms), end: null, left: clampMs(ms), label: String(label || '').slice(0, 80) });
/** Temps restant (ms) à l'instant now. */
export function remainingMs(t, now = Date.now()) {
  if (!t) return 0;
  if (t.end) return Math.max(0, t.end - now);
  return clampMs(t.left ?? t.dur);
}
export const isRunning = (t, now = Date.now()) => !!t?.end && t.end > now;
/** Fini : réglé, et plus rien à attendre. */
export const isDone = (t, now = Date.now()) => !!t && t.dur > 0 && remainingMs(t, now) === 0;
/** Démarre ou reprend (un minuteur fini repart de sa durée). */
export function startTimer(t, now = Date.now()) {
  if (!t || !t.dur) return t;
  const left = remainingMs(t, now) || t.dur;
  return { ...t, end: now + left, left: null };
}
/** Met en pause. */
export function pauseTimer(t, now = Date.now()) {
  if (!t?.end) return t;
  return { ...t, end: null, left: remainingMs(t, now) };
}
/** Ajoute du temps (ms) ; un minuteur fini repart avec ce temps. */
export function addTime(t, ms, now = Date.now()) {
  const add = clampMs(ms);
  if (!t) return startTimer(newTimer(add), now);
  if (isDone(t, now)) return { ...t, dur: add, end: now + add, left: null };
  if (t.end) return { ...t, dur: clampMs(t.dur + add), end: Math.min(t.end + add, now + TIMER_MAX) };
  return { ...t, dur: clampMs(t.dur + add), left: clampMs(remainingMs(t, now) + add) };
}
/** Revient à la durée réglée, arrêté. */
export const resetTimer = (t) => (t ? { ...t, end: null, left: t.dur } : t);
/** Part écoulée, de 0 à 1. */
export function progress(t, now = Date.now()) {
  if (!t?.dur) return 0;
  return Math.max(0, Math.min(1, 1 - remainingMs(t, now) / t.dur));
}
/** Affichage « 4:05 », « 12:00 » ou « 1:02:03 » (secondes entamées comptées). */
export function fmtClock(ms) {
  const s = Math.ceil(Math.max(0, Number(ms) || 0) / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}
/**
 * Durée saisie → ms (null si illisible) : « 5 » (minutes), « 5:30 », « 1:05:00 », « 90 s », « 2 min », « 1 h 30 »,
 * « 1h30 », « 45 sec ».
 */
export function parseDuration(input) {
  const s = String(input ?? '').trim().toLowerCase().replace(',', '.');
  if (!s) return null;
  let ms = null;
  if (/^\d+(\.\d+)?$/.test(s)) ms = Number(s) * 60000;
  else if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(s)) {
    const p = s.split(':').map(Number);
    if (p.slice(1).some((x) => x > 59)) return null;
    ms = (p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]) * 1000;
  } else {
    const re = /(\d+(?:\.\d+)?)\s*(heures?|hours?|hrs?|h|minutes?|min|mn|m|secondes?|seconds?|sec|s)?/g;
    let total = 0, any = false, rest = s, last = '';
    for (const m of s.matchAll(re)) {
      const n = Number(m[1]);
      let u = m[2] || '';
      if (!u) u = last === 'h' ? 'min' : last === 'min' ? 's' : 'min'; // « 1 h 30 » : 30 minutes
      const k = /^h/.test(u) ? 'h' : /^(s|sec)/.test(u) ? 's' : 'min';
      total += n * (k === 'h' ? 3600000 : k === 'min' ? 60000 : 1000);
      last = k; any = true;
      rest = rest.replace(m[0], '');
    }
    if (!any || rest.replace(/\b(et|and)\b/g, '').replace(/[\s,&]+/g, '') !== '') return null;
    ms = total;
  }
  ms = Math.round(ms);
  return ms > 0 && ms <= TIMER_MAX ? ms : null;
}
