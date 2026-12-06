// Publication Slack par webhook entrant de la campagne. Toujours déclenchée par un geste explicite (le client confirme avant).
import { getSecret } from './secrets.js';
import { AppError, bad, forbidden } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { logActivity } from './activity.js';
import { assertModule } from '../lib/modules.js';
import { sortieCoupee } from '../lib/essai.js';

export async function post(ctx, actor, { text, confirm }) {
  assertModule(ctx, actor, 'slack'); // 2.6 (A14)
  if (confirm !== true) throw bad('Confirmation requise avant l’envoi sur Slack.', 'confirm_required');
  if (actor.role === 'guest') throw forbidden('Un invité ne publie pas sur Slack.');
  const url = getSecret(ctx, 'campaign', actor.campaignId, 'slack_webhook');
  if (!url) throw new AppError(412, 'slack_unconfigured', 'Slack n’est pas configuré pour cette campagne (le MJ ajoute un webhook dans les réglages).');
  const body = str(text, { name: 'message', min: 1, max: 30000, trim: false });
  // 2.7 (A5) : environnement d'essai (copie des données) : rien ne part sur le vrai Slack de la campagne
  if (sortieCoupee(ctx, 'slack')) throw new AppError(409, 'essai', 'Environnement d’essai : rien n’est envoyé sur Slack.');
  const send = ctx.slackFetch || fetch;
  let r;
  try { r = await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: body }), signal: AbortSignal.timeout(10_000) }); } catch {
    throw new AppError(502, 'slack_error', 'Slack ne répond pas.');
  }
  if (!r.ok) throw new AppError(502, 'slack_error', `Slack a refusé le message (${r.status}).`);
  logActivity(ctx, actor, 'slack_posted', { detail: { chars: body.length } });
  return { ok: true };
}
