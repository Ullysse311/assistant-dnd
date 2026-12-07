// Hasard et horloge injectables pour les tests (2.13, QA8) : rejouer un échec à l'identique (mêmes dés, mêmes
// horodatages). GRIMOIRE_TEST_GRAINE (graine, entier) remplace le hasard des dés (moteur partagé, setRng) et des tirages
// du serveur qui passent par randomInt() ci-dessous ; GRIMOIRE_TEST_HORLOGE (date ISO) fait partir l'horloge des services
// (server/lib/ids.js now()) de cet instant. Lus par server/config.js et ignorés quand NODE_ENV=production (image Docker,
// service systemd) : aucun effet en production. Jamais de hasard prévisible pour les secrets (crypto, ids, jetons).
import crypto from 'node:crypto';
import { setRng } from '../../shared/rules/util.js';
import { setClockStart } from './ids.js';

/** @type {(() => number)|null} générateur à graine (xorshift128+ réduit à 32 bits) : nombre dans [0, 1) */
let seeded = null;
/** ce que ce module a posé (un serveur sans réglage de test ne touche pas au hasard d'un autre test du même processus) */
const installed = { seed: false, clock: false };

/** Générateur déterministe d'une graine entière (mulberry32 : court, rapide, suffisant pour des dés de test). @param {number} seed */
export function prng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Entier dans [min, max) comme crypto.randomInt (randomInt(max) : [0, max)) ; déterministe si une graine de test est posée.
 * @param {number} a @param {number} [b]
 */
export function randomInt(a, b) {
  const [min, max] = b === undefined ? [0, a] : [a, b];
  if (!seeded) return crypto.randomInt(min, max);
  return min + Math.floor(seeded() * (max - min));
}

/**
 * Pose (ou retire) le hasard et l'horloge de test. config.testSeed / config.testClock (server/config.js) ; rend ce qui
 * est actif, pour le journal du démarrage.
 * @param {{ testSeed?: number|null, testClock?: string|null }} config
 */
export function installTestHooks(config) {
  const on = [];
  if (Number.isSafeInteger(config?.testSeed)) {
    const r = prng(/** @type {number} */ (config.testSeed));
    seeded = r;
    setRng((n) => 1 + Math.floor(r() * n));
    installed.seed = true;
    on.push(`graine ${config.testSeed}`);
  } else if (installed.seed) { seeded = null; setRng(null); installed.seed = false; }
  if (config?.testClock) { setClockStart(config.testClock); installed.clock = true; on.push(`horloge ${config.testClock}`); } else if (installed.clock) { setClockStart(null); installed.clock = false; }
  return on;
}
