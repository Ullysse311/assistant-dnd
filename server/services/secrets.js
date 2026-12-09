// Secrets chiffrés (clés API, webhooks Slack et Discord) : jamais renvoyés en clair au client
import { encrypt, decrypt } from '../lib/crypto.js';
import { now } from '../lib/ids.js';
import { bad, forbidden } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { sortieCoupee } from '../lib/essai.js';

export const KINDS = ['anthropic', 'slack_webhook', 'discord_webhook'];

/** Webhook Discord (3.2, BK9) : adresse https de Discord ; un faux webhook local seulement pour les tests (GRIMOIRE_TEST_DISCORD). */
const DISCORD_RE = /^https:\/\/(?:discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d{5,30}\/[A-Za-z0-9_-]{20,120}$/;
const DISCORD_TEST_RE = /^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}\/api\/webhooks\/\d{1,30}\/[A-Za-z0-9_-]{1,120}$/;
export const discordWebhookOk = (ctx, v) => DISCORD_RE.test(v) || (!!ctx.config?.testDiscord && DISCORD_TEST_RE.test(v));

export function setSecret(ctx, scope, scopeId, kind, value) {
  oneOf(kind, KINDS, { name: 'type de secret' });
  const v = str(value, { name: 'valeur', min: 8, max: 500 });
  if (kind === 'anthropic' && !/^sk-ant-[A-Za-z0-9_-]{10,}$/.test(v)) throw bad('Clé Anthropic invalide (elle commence par sk-ant-).');
  if (kind === 'slack_webhook' && !/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/.test(v)) throw bad('Adresse de webhook Slack invalide (https://hooks.slack.com/services/…).');
  if (kind === 'discord_webhook' && !discordWebhookOk(ctx, v)) throw bad('Adresse de webhook Discord invalide (https://discord.com/api/webhooks/…).');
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
  return anthropicKeyFor(ctx, actor).key;
}
/**
 * Clé IA et qui la paie (2.8, A9) : { key, source } avec source 'user' | 'campaign' | 'server' (null sans clé). Le
 * suivi de l'IA (services/aiusage.js) garde la source, jamais la clé.
 */
export function anthropicKeyFor(ctx, actor) {
  const own = getSecret(ctx, 'user', actor.userId, 'anthropic');
  if (own) return { key: own, source: 'user' };
  // 2.7 (A5) : environnement d'essai : seulement la clé personnelle de qui s'en sert (ni celle de la campagne ni celle du
  // serveur : leurs requêtes seraient payées par d'autres pour une copie de test)
  if (sortieCoupee(ctx, 'ia')) return { key: null, source: null };
  const camp = getSecret(ctx, 'campaign', actor.campaignId, 'anthropic');
  if (camp) return { key: camp, source: 'campaign' };
  return ctx.config.anthropicKey ? { key: ctx.config.anthropicKey, source: 'server' } : { key: null, source: null };
}
