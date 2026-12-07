// Envoi des courriels (2.7, A6) : un envoi à la fois, nouvel essai limité, jamais bloquant pour la requête qui l'a
// demandé. Sans SMTP_URL (config.smtpUrl vide), mailOn() est faux : aucune route de courriel n'est montée et rien n'est
// envoyé. L'état (envoyés, échecs, dernier échec) sert au bilan de santé de l'administration.
// Ni le contenu d'un message ni un jeton n'est jamais écrit dans le journal du serveur : seulement le type de
// courriel et la raison d'un échec.
// 2.13 (BK2) : la file est durable : chaque courriel est une tâche « courriel.envoyer » du planificateur
// (server/lib/taches.js), chiffrée avec la clé du serveur (un lien de réinitialisation n'est jamais en clair dans la
// base) et effacée une fois envoyée ou abandonnée ; un redémarrage ne perd plus les courriels en attente ni leurs
// nouveaux essais. Un envoi interrompu par un arrêt brutal n'est pas refait (jamais deux fois le même courriel) : il
// est inscrit au journal des erreurs.
import { parseSmtpUrl, parseFrom, validEmail, buildMessage, sendMail, describeSmtp, SmtpError } from '../lib/smtp.js';
import { AppError } from '../lib/errors.js';
import { sortieCoupee } from '../lib/essai.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { definirTache, planifier, attendreEnCours } from '../lib/taches.js';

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
  if (!ctx.mail) ctx.mail = { sent: 0, failed: 0, lastOkAt: null, lastError: null };
  return ctx.mail;
}
const QUEUE_MAX = 500;
const KIND = 'courriel.envoyer';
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

// Tâche durable : un courriel par tâche, un envoi à la fois ; nouvel essai après un refus passager (délais de
// config.mailRetryMs, en millisecondes), aucun après un refus définitif (adresse refusée, réglage illisible).
definirTache(KIND, {
  async: true,
  concurrence: 1,
  rejouable: false,
  secret: true,
  horsEssai: true,
  delais: (ctx) => retryDelays(ctx).map((ms) => ms / 1000),
  async run(ctx, payload, info) {
    let msg;
    try { msg = JSON.parse(decrypt(ctx.config.secret, payload.enc)); } catch {
      throw Object.assign(new Error('courriel illisible (clé du serveur changée ?)'), { definitive: true });
    }
    if (!mailOn(ctx) || sortieCoupee(ctx, 'courriel')) throw Object.assign(new Error('courriels coupés'), { definitive: true });
    try {
      await deliver(ctx, msg);
      noteOk(ctx);
    } catch (e) {
      const permanent = e instanceof SmtpError ? e.permanent : true; // réglage illisible, adresse refusée : inutile de réessayer
      const last = info.attempt > retryDelays(ctx).length;
      if (permanent || last) noteFail(ctx, e, msg.kind);
      // nouvel essai plus tard (le premier échec est noté : le bilan de santé le montre tout de suite)
      else state(ctx).lastError = { at: new Date().toISOString(), message: reasonOf(e), kind: msg.kind || null, retrying: true };
      throw Object.assign(new Error(`${msg.kind || 'courriel'} : ${reasonOf(e)}`), { definitive: permanent });
    }
  },
});
const waiting = (ctx) => ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE kind = ? AND status IN ('pending', 'running')").get(KIND).n;

/**
 * Met un courriel dans la file : { to, subject, text, html?, headers?, kind }. Rend vrai s'il est accepté (courriels
 * réglés, adresse valable, file pas pleine). Ne lève jamais : la requête qui l'a demandé n'attend pas l'envoi.
 */
export function queueMail(ctx, msg) {
  if (!mailOn(ctx) || !msg || !validEmail(msg.to)) return false;
  // 2.7 (A5) : environnement d'essai (copie des données) : aucun courriel ne part vers les vrais joueurs
  if (sortieCoupee(ctx, 'courriel')) return false;
  try {
    if (waiting(ctx) >= QUEUE_MAX) { noteFail(ctx, new Error('file d’envoi pleine'), msg.kind); return false; }
    const clear = { to: msg.to, subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers, kind: msg.kind };
    planifier(ctx, KIND, { enc: encrypt(ctx.config.secret, JSON.stringify(clear)) }, { maxAttempts: 1 + retryDelays(ctx).length });
    return true;
  } catch (e) {
    noteFail(ctx, e, msg.kind);
    return false;
  }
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
export async function flushMail(ctx, { timeoutMs = 5000 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    await attendreEnCours(ctx);
    if (!waiting(ctx)) return;
    if (Date.now() > until) throw new Error('file d’envoi toujours occupée');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** État pour le bilan de santé : réglé ou non, serveur (sans mot de passe), envoyés, échecs, dernier échec. */
export function mailState(ctx) {
  const s = state(ctx);
  return {
    configured: mailOn(ctx), server: mailOn(ctx) ? describeSmtp(ctx.config.smtpUrl) : null, from: mailOn(ctx) ? senderOf(ctx).address : null,
    queued: waiting(ctx), sent: s.sent, failed: s.failed, lastOkAt: s.lastOkAt, lastError: s.lastError,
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
