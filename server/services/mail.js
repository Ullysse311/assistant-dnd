// Envoi des courriels (2.7, A6) : file en mémoire, un envoi à la fois, nouvel essai limité, jamais bloquant pour la
// requête qui l'a demandé. Sans SMTP_URL (config.smtpUrl vide), mailOn() est faux : aucune route de courriel n'est
// montée et rien n'est envoyé. L'état (envoyés, échecs, dernier échec) sert au bilan de santé de l'administration.
// Ni le contenu d'un message ni un jeton n'est jamais écrit dans le journal du serveur : seulement le type de
// courriel et la raison d'un échec.
import { parseSmtpUrl, parseFrom, validEmail, buildMessage, sendMail, describeSmtp, SmtpError } from '../lib/smtp.js';
import { AppError } from '../lib/errors.js';
import { sortieCoupee } from '../lib/essai.js';

export const mailOn = (ctx) => !!ctx?.config?.smtpUrl;

/** Expéditeur : MAIL_FROM, sinon l'utilisateur SMTP s'il a la forme d'une adresse, sinon grimoire@<hôte de BASE_URL>. */
export function senderOf(ctx) {
  const name = 'Grimoire de la Guilde';
  if (ctx.config.mailFrom) {
    const f = parseFrom(ctx.config.mailFrom);
    if (validEmail(f.address)) return { name: f.name || name, address: f.address };
  }
  try { const s = parseSmtpUrl(ctx.config.smtpUrl); if (validEmail(s.user)) return { name, address: s.user }; } catch { /* plus bas */ }
  let host = 'localhost';
  try { host = new URL(ctx.config.baseUrl).hostname || host; } catch { /* */ }
  return { name, address: `grimoire@${/\./.test(host) ? host : `${host}.local`}` };
}

function state(ctx) {
  if (!ctx.mail) ctx.mail = { queue: [], busy: false, retries: new Set(), sent: 0, failed: 0, lastOkAt: null, lastError: null, waiters: [] };
  return ctx.mail;
}
const QUEUE_MAX = 500;
const retryDelays = (ctx) => (Array.isArray(ctx.config.mailRetryMs) ? ctx.config.mailRetryMs : [60_000, 300_000]);
const timeoutOf = (ctx) => Number(ctx.config.smtpTimeoutMs) > 0 ? Number(ctx.config.smtpTimeoutMs) : 20_000;
const ehloName = (ctx) => { try { return new URL(ctx.config.baseUrl).hostname || 'localhost'; } catch { return 'localhost'; } };

/** Remet un message tout de suite (une tentative). Lève SmtpError ou une erreur de configuration. */
async function deliver(ctx, msg) {
  const opts = parseSmtpUrl(ctx.config.smtpUrl);
  const built = buildMessage({ from: senderOf(ctx), to: msg.to, subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers });
  return sendMail(opts, built, { timeoutMs: timeoutOf(ctx), name: ehloName(ctx), tlsOptions: ctx.config.smtpTlsOptions || {} });
}
const reasonOf = (e) => String(e?.message || e || 'erreur inconnue').replace(/[\r\n]+/g, ' ').slice(0, 240);

function noteOk(ctx) { const s = state(ctx); s.sent++; s.lastOkAt = new Date().toISOString(); }
function noteFail(ctx, e, kind) {
  const s = state(ctx);
  s.failed++;
  s.lastError = { at: new Date().toISOString(), message: reasonOf(e), kind: kind || null };
  ctx.log?.warn?.('courriel', `échec d’envoi (${kind || 'courriel'})`, reasonOf(e));
}
function settleWaiters(ctx) {
  const s = state(ctx);
  if (s.queue.length || s.busy || s.retries.size) return;
  for (const w of s.waiters.splice(0)) w();
}

async function pump(ctx) {
  const s = state(ctx);
  if (s.busy) return;
  s.busy = true;
  try {
    while (s.queue.length) {
      const job = s.queue.shift();
      job.attempts++;
      try {
        await deliver(ctx, job.msg);
        noteOk(ctx);
      } catch (e) {
        const delays = retryDelays(ctx);
        const permanent = e instanceof SmtpError ? e.permanent : true; // réglage illisible, adresse refusée : inutile de réessayer
        if (!permanent && job.attempts <= delays.length) {
          // nouvel essai plus tard (le premier échec est noté : le bilan de santé le montre tout de suite)
          s.lastError = { at: new Date().toISOString(), message: reasonOf(e), kind: job.msg.kind || null, retrying: true };
          const t = setTimeout(() => { s.retries.delete(t); s.queue.push(job); pump(ctx); }, delays[job.attempts - 1]);
          t.unref?.();
          s.retries.add(t);
        } else noteFail(ctx, e, job.msg.kind);
      }
    }
  } finally {
    s.busy = false;
    settleWaiters(ctx);
  }
}

/**
 * Met un courriel dans la file : { to, subject, text, html?, headers?, kind }. Rend vrai s'il est accepté (courriels
 * réglés, adresse valable, file pas pleine). Ne lève jamais : la requête qui l'a demandé n'attend pas l'envoi.
 */
export function queueMail(ctx, msg) {
  if (!mailOn(ctx) || !msg || !validEmail(msg.to)) return false;
  // 2.7 (A5) : environnement d'essai (copie des données) : aucun courriel ne part vers les vrais joueurs
  if (sortieCoupee(ctx, 'courriel')) return false;
  const s = state(ctx);
  if (s.queue.length >= QUEUE_MAX) { noteFail(ctx, new Error('file d’envoi pleine'), msg.kind); return false; }
  s.queue.push({ msg, attempts: 0 });
  setImmediate(() => pump(ctx).catch((e) => ctx.log?.warn?.('courriel', reasonOf(e))));
  return true;
}

/** Envoi immédiat, attendu (courriel d'essai de l'administrateur) : { ok, reply } ou erreur 502 avec la raison. */
export async function sendNow(ctx, msg) {
  if (!mailOn(ctx)) throw new AppError(404, 'not_found', 'Route inconnue.');
  if (sortieCoupee(ctx, 'courriel')) throw new AppError(409, 'essai', 'Environnement d’essai : aucun courriel n’est envoyé.');
  try {
    const r = await deliver(ctx, msg);
    noteOk(ctx);
    return { ok: true, reply: r.reply };
  } catch (e) {
    noteFail(ctx, e, msg.kind);
    throw new AppError(502, 'mail_failed', `Le courriel n’est pas parti : ${reasonOf(e)}`);
  }
}

/** Tests : attend que la file soit vide (nouveaux essais compris), au plus timeoutMs. */
export function flushMail(ctx, { timeoutMs = 5000 } = {}) {
  const s = state(ctx);
  if (!s.queue.length && !s.busy && !s.retries.size) return Promise.resolve();
  return /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('file d’envoi toujours occupée')), timeoutMs);
    s.waiters.push(() => { clearTimeout(t); resolve(); });
  }));
}
/** Arrêt du serveur : nouveaux essais abandonnés. */
export function stopMail(ctx) { const s = state(ctx); for (const t of s.retries) clearTimeout(t); s.retries.clear(); }

/** État pour le bilan de santé : réglé ou non, serveur (sans mot de passe), envoyés, échecs, dernier échec. */
export function mailState(ctx) {
  const s = state(ctx);
  return {
    configured: mailOn(ctx), server: mailOn(ctx) ? describeSmtp(ctx.config.smtpUrl) : null, from: mailOn(ctx) ? senderOf(ctx).address : null,
    queued: s.queue.length + s.retries.size, sent: s.sent, failed: s.failed, lastOkAt: s.lastOkAt, lastError: s.lastError,
  };
}

// ------------------------------------------------------------ limites de fréquence (en mémoire, bornées)
const LIMIT_MAX_KEYS = 5000;
/**
 * Fenêtre glissante : vrai (et l'essai est compté) tant que `key` a fait moins de `max` essais en `windowMs`.
 * Sert à toute route qui envoie un courriel (par compte, par adresse IP, par destinataire).
 */
export function rateOk(ctx, key, max, windowMs) {
  if (!ctx.mailLimits) ctx.mailLimits = new Map();
  const m = ctx.mailLimits;
  const t = Date.now();
  const hits = (m.get(key) || []).filter((x) => t - x < windowMs);
  if (hits.length >= max) { m.set(key, hits); return false; }
  hits.push(t);
  if (!m.has(key) && m.size >= LIMIT_MAX_KEYS) {
    for (const [k, v] of m) { if (!v.some((x) => t - x < 86400e3)) m.delete(k); }
    if (m.size >= LIMIT_MAX_KEYS) m.delete(m.keys().next().value);
  }
  m.set(key, hits);
  return true;
}
