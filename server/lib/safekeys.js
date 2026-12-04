// Garde-fou contre la pollution de prototype (audit de sécurité 2.0, H-1).
// Le moteur de règles range des tables par clé choisie par le joueur (ressources, emplacements, dés de vie, dons…) :
// une clé « __proto__ » (ou « constructor », « prototype ») y désignerait Object.prototype et une écriture
// polluerait tout le processus. On refuse donc ces clés et ces valeurs à l'entrée du moteur, et on retire les clés
// dangereuses de tout objet JSON reçu (fiches, données d'entrées, réglages, préférences).
import { bad } from './errors.js';

export const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_NODES = 50000;

/** Première clé ou valeur dangereuse trouvée dans v (parcours borné), ou null. strings : regarder aussi les chaînes. */
export function findUnsafe(v, { strings = true } = {}) {
  const stack = [v];
  let n = 0;
  while (stack.length && n++ < MAX_NODES) {
    const x = stack.pop();
    if (typeof x === 'string') { if (strings && UNSAFE_KEYS.has(x.trim())) return x; continue; }
    if (!x || typeof x !== 'object') continue;
    for (const k of Object.keys(x)) {
      if (UNSAFE_KEYS.has(k)) return k;
      stack.push(x[k]);
    }
  }
  return null;
}

/** Refuse (400 unsafe_key) des arguments qui contiennent une clé ou une valeur dangereuse. */
export function assertSafe(v, opts) {
  const k = findUnsafe(v, opts);
  if (k !== null) throw bad(`Valeur interdite : « ${k} ».`, 'unsafe_key');
  return v;
}

/** Retire en place les clés dangereuses d'un objet JSON (fiche, data…) ; renvoie l'objet. */
export function stripUnsafeKeys(v) {
  const stack = [v];
  let n = 0;
  while (stack.length && n++ < MAX_NODES) {
    const x = stack.pop();
    if (!x || typeof x !== 'object') continue;
    for (const k of Object.keys(x)) {
      if (UNSAFE_KEYS.has(k)) { delete x[k]; continue; }
      if (x[k] && typeof x[k] === 'object') stack.push(x[k]);
    }
  }
  return v;
}
