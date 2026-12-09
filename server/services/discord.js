// Annonces vers Discord (3.2, lot 10, BK9) : comme Slack, un événement choisi (soirée planifiée, résumé publié) part sur
// un salon Discord par le webhook que le MJ a réglé. Toujours après une confirmation qui montre le texte exact : le
// serveur compose le texte (shared/discord.js), le client le montre tel quel, et l'envoi le recompose et refuse s'il a
// changé entre-temps (409 discord_changed). Coupé en environnement d'essai (sortieCoupee). Jamais de mention qui sonne.
import { getSecret, describe } from './secrets.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import { logActivity } from './activity.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import { canReadEntry } from '../lib/perms.js';
import { sortieCoupee } from '../lib/essai.js';
import { lireEtat, ecrireEtat } from '../lib/taches.js';
import { discordText, variantsOf, DISCORD_EVENTS, DISCORD_VARIANTS, DISCORD_MAX } from '../../shared/discord.js';

const UN_AN_MS = 365 * 24 * 3600 * 1000;

/** Ce que le client sait : module allumé, webhook réglé (jamais l'adresse). */
export function status(ctx, actor) {
  if (!moduleOn(ctx, actor.campaignId, 'discord')) return { configured: false, off: true };
  return { configured: describe(ctx, 'campaign', actor.campaignId, 'discord_webhook').set };
}

/**
 * Source d'une annonce : une entrée `session` publiée au groupe, lisible par l'acteur, que l'acteur peut annoncer (MJ,
 * ou auteur de la soirée), dans l'état qui convient à l'événement. Jamais un invité.
 */
function source(ctx, actor, event, id) {
  oneOf(event, DISCORD_EVENTS, { name: 'événement' });
  if (actor.role === 'guest') throw forbidden('Un invité n’annonce rien sur Discord.');
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.deleted_at || row.type !== 'session' || !canReadEntry(ctx, actor, row)) throw notFound('Session introuvable.');
  if (!actor.isGm && row.owner_id !== actor.userId) throw forbidden('Seuls le MJ et l’auteur de la session l’annoncent sur Discord.');
  if (row.visibility !== 'group') throw new AppError(409, 'not_published', 'Publie d’abord la session au groupe : une annonce ne montre que ce que tout le groupe peut lire.');
  const d = parseJson(row.data) || {};
  if (event === 'session_planned' && d.status !== 'planned') throw new AppError(409, 'wrong_state', 'Cette session n’est plus planifiée.');
  if (event === 'recap_published') {
    if (d.status !== 'ended') throw new AppError(409, 'wrong_state', 'Cette session n’est pas terminée.');
    if (!String(row.body || '').trim()) throw new AppError(409, 'wrong_state', 'Cette session n’a pas encore de résumé.');
  }
  return { row, d };
}

/**
 * Texte exact de l'annonce d'une soirée (row : ligne `entries`), sans contrôle de droits : sert à compose() et aux
 * préparations de la Forge. Renvoie { text, clipped, variant, variants }.
 */
export function texteAnnonce(ctx, campaignId, row, { event, variant = 'all', lang = 'fr' }) {
  const d = parseJson(row.data) || {};
  const camp = ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(campaignId);
  const url = `${ctx.config.baseUrl}/#/c/${campaignId}/wiki/${row.id}`;
  const { text, clipped } = discordText({ event, title: row.title, date: d.date, time: d.time, body: row.body, url, campaign: camp?.name || '' }, { lang, variant });
  return { text, clipped, variant, variants: event === 'recap_published' ? variantsOf(row.body) : ['all'] };
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ event?: any, id?: any, variant?: any, lang?: any }} q
 */
function compose(ctx, actor, { event, id, variant, lang }) {
  const { row } = source(ctx, actor, event, id);
  const v = variant == null || variant === '' ? 'all' : oneOf(variant, DISCORD_VARIANTS, { name: 'variante' });
  const lg = lang === 'en' || lang === 'fr' ? lang : actor.user?.lang === 'en' ? 'en' : 'fr';
  return { row, lang: lg, ...texteAnnonce(ctx, actor.campaignId, row, { event, variant: v, lang: lg }) };
}

const postedKey = (id, event) => `${id}:${event}`;

/**
 * Texte exact qui partira, pour la confirmation.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ event?: any, id?: any, variant?: any, lang?: any }} [q]
 */
export function preview(ctx, actor, q = {}) {
  assertModule(ctx, actor, 'discord');
  const c = compose(ctx, actor, q);
  const posted = lireEtat(ctx, 'discord', postedKey(c.row.id, q.event));
  return {
    event: q.event, id: c.row.id, variant: c.variant, variants: c.variants, lang: c.lang, text: c.text, chars: c.text.length, max: DISCORD_MAX, clipped: c.clipped,
    configured: describe(ctx, 'campaign', actor.campaignId, 'discord_webhook').set, postedAt: posted?.at || null,
  };
}

/**
 * Envoi confirmé : { event, id, variant?, lang?, text (le texte montré), confirm: true }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ event?: any, id?: any, variant?: any, lang?: any, text?: any, confirm?: any }} [body]
 */
export async function post(ctx, actor, body = {}) {
  assertModule(ctx, actor, 'discord');
  if (body.confirm !== true) throw bad('Confirmation requise avant l’envoi sur Discord.', 'confirm_required');
  const shown = str(body.text, { name: 'message', min: 1, max: 4000, trim: false });
  const c = compose(ctx, actor, body);
  const url = getSecret(ctx, 'campaign', actor.campaignId, 'discord_webhook');
  if (!url) throw new AppError(412, 'discord_unconfigured', 'Discord n’est pas configuré pour cette campagne (le MJ ajoute un webhook dans les réglages).');
  // le texte montré doit être exactement celui qui part : sinon la soirée a changé depuis la confirmation
  if (shown !== c.text) throw new AppError(409, 'discord_changed', 'La session a changé depuis l’aperçu : relis le texte avant de l’envoyer.', { current: c.text });
  if (sortieCoupee(ctx, 'discord')) throw new AppError(409, 'essai', 'Environnement d’essai : rien n’est envoyé sur Discord.');
  const send = ctx.discordFetch || fetch;
  let r;
  try {
    r = await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: c.text, allowed_mentions: { parse: [] } }), redirect: 'error', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new AppError(502, 'discord_error', 'Discord ne répond pas.');
  }
  if (!r.ok) throw new AppError(502, 'discord_error', `Discord a refusé le message (${r.status}).`);
  const at = new Date().toISOString();
  ecrireEtat(ctx, 'discord', postedKey(c.row.id, body.event), { at, by: actor.userId }, { expiresAt: Date.now() + UN_AN_MS });
  logActivity(ctx, actor, 'discord_posted', { detail: { chars: c.text.length, event: body.event } });
  return { ok: true, postedAt: at };
}
