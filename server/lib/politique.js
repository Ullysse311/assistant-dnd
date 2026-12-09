// Réglages de l'administrateur rangés dans auth_policy (table clé → valeur de la migration 014, déjà utilisée pour
// l'obligation de la double authentification et, en 3.1, pour la coupure des jetons d'API). 3.2 (lot 8,
// supervision-usage) : mesures d'usage (usage.metrics), durée de conservation du journal (audit.keepDays), place maximale
// par membre (limits.userStorageMb), sonde de production (probe.enabled). Aucune variable d'environnement : chaque
// réglage se change depuis l'appli, confirmé et journalisé par le service qui le possède.
import { now } from './ids.js';

/**
 * Valeur d'un réglage (texte), ou null s'il n'a jamais été posé.
 * @param {import('./types.js').Ctx} ctx
 * @param {string} key
 * @returns {string|null}
 */
export function lirePolitique(ctx, key) {
  try { return ctx.db.prepare('SELECT value FROM auth_policy WHERE key = ?').get(key)?.value ?? null; } catch { return null; }
}

/**
 * Pose un réglage (texte) ; rend la valeur d'avant.
 * @param {import('./types.js').Ctx} ctx
 * @param {string} key
 * @param {string} value
 * @param {string|null} [by] compte de l'administrateur
 */
export function ecrirePolitique(ctx, key, value, by = null) {
  const avant = lirePolitique(ctx, key);
  ctx.db.prepare(`INSERT INTO auth_policy (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(key, String(value), by || null, now());
  return avant;
}
