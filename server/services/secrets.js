// Secrets chiffrés (clés API, webhook Slack) : jamais renvoyés en clair au client
import { encrypt, decrypt } from '../lib/crypto.js';
import { now } from '../lib/ids.js';
import { bad, forbidden } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { sortieCoupee } from '../lib/essai.js';

export const KINDS = ['anthropic', 'slack_webhook'];

export function setSecret(ctx, scope, scopeId, kind, value) {
  oneOf(kind, KINDS, { name: 'type de secret' });
  const v = str(value, { name: 'valeur', min: 8, max: 500 });
  if (kind === 'anthropic' && !/^sk-ant-[A-Za-z0-9_-]{10,}$/.test(v)) throw bad('Clé Anthropic invalide (elle commence par sk-ant-).');
  if (kind === 'slack_webhook' && !/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/.test(v)) throw bad('Adresse de webhook Slack invalide (https://hooks.slack.com/services/…).');
  ctx.db.prepare('INSERT INTO secrets (scope, scope_id, kind, enc_value, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(scope, scope_id, kind) DO UPDATE SET enc_value = excluded.enc_value, created_at = excluded.created_at')
    .run(scope, scopeId, kind, encrypt(ctx.config.secret, v), now());
  return describe(ctx, scope, scopeId, kind);
}
export function getSecret(ctx, scope, scopeId, kind) {
  const r = ctx.db.prepare('SELECT enc_value FROM secrets WHERE scope = ? AND scope_id = ? AND kind = ?').get(scope, scopeId, kind);
  if (!r) return null;
  try { return decrypt(ctx.config.secret, r.enc_value); } catch { return null; }
}
export function deleteSecret(ctx, scope, scopeId, kind) {
  ctx.db.prepare('DELETE FROM secrets WHERE scope = ? AND scope_id = ? AND kind = ?').run(scope, scopeId, kind);
  return { set: false };
}
/** Ce que le client peut savoir : présent ou non, 4 derniers caractères, date. */
export function describe(ctx, scope, scopeId, kind) {
  const r = ctx.db.prepare('SELECT created_at FROM secrets WHERE scope = ? AND scope_id = ? AND kind = ?').get(scope, scopeId, kind);
  if (!r) return { kind, set: false };
  const v = getSecret(ctx, scope, scopeId, kind) || '';
  return { kind, set: true, hint: `…${v.slice(-4)}`, updatedAt: r.created_at };
}
export function assertCampaignAdmin(actor) { if (!actor.isGm && !actor.user.isAdmin) throw forbidden('Réservé au MJ.'); }

/** Clé IA à utiliser : celle du joueur, sinon celle de la campagne, sinon celle du serveur. */
export function resolveAnthropicKey(ctx, actor) {
  const own = getSecret(ctx, 'user', actor.userId, 'anthropic');
  // 2.7 (A5) : environnement d'essai : seulement la clé personnelle de qui s'en sert (ni celle de la campagne ni celle du
  // serveur : leurs requêtes seraient payées par d'autres pour une copie de test)
  if (own || sortieCoupee(ctx, 'ia')) return own || null;
  return getSecret(ctx, 'campaign', actor.campaignId, 'anthropic') || ctx.config.anthropicKey || null;
}
