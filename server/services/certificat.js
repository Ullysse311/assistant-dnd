// Certificat HTTPS (3.2, lot 8, SV3) : la date d'expiration du certificat que Caddy présente à l'adresse publique
// (BASE_URL) est lue deux fois par jour par la tâche durable « certificat.lire » (connexion TLS au site lui-même, rien
// d'autre ne part), rangée dans l'état durable (« surveillance / certificat ») et jugée par le bilan de santé : à regarder
// à 15 jours de l'expiration, à corriger à 3 jours. Caddy renouvelle seul ses certificats 30 jours avant : une alerte
// veut dire que le renouvellement ne passe plus (ports 80/443, DNS, limite de l'autorité). Adresse en HTTP ou locale :
// rien à lire. Environnement d'essai : coupé (sortieCoupee).
import tls from 'node:tls';
import { definirTache, recurrente, ecrireEtat, lireEtat } from '../lib/taches.js';
import { sortieCoupee } from '../lib/essai.js';

export const ALERTE_JOURS = 15;
export const URGENT_JOURS = 3;
const horloge = (ctx) => (typeof ctx?.horloge === 'function' ? Number(ctx.horloge()) : Date.now());

/**
 * Lit le certificat présenté par host:port (SNI = host). Rend { validTo (ISO), issuer, subject }.
 * @param {{ host: string, port?: number, timeoutMs?: number }} o
 * @returns {Promise<{ validTo: string, issuer: string, subject: string }>}
 */
export function lireCertificat({ host, port = 443, timeoutMs = 8000 }) {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
      const c = sock.getPeerCertificate();
      sock.end();
      if (!c?.valid_to) return reject(new Error('aucun certificat'));
      resolve({ validTo: new Date(c.valid_to).toISOString(), issuer: String(c.issuer?.O || c.issuer?.CN || ''), subject: String(c.subject?.CN || '') });
    });
    sock.on('timeout', () => { sock.destroy(); reject(new Error('délai dépassé')); });
    sock.on('error', (e) => reject(e));
  });
}

/**
 * Jugement d'une lecture (logique pure) : { level: ok|warn|error, days } ; null sans lecture réussie.
 * @param {{ validTo?: string }|null} info @param {number} nowMs
 */
export function jugerCertificat(info, nowMs) {
  if (!info?.validTo) return null;
  const days = Math.floor((Date.parse(info.validTo) - nowMs) / 86400e3);
  return { days, level: days <= URGENT_JOURS ? 'error' : days <= ALERTE_JOURS ? 'warn' : 'ok' };
}

/** Hôte à lire (BASE_URL en HTTPS, hors boucle locale) ou null. @param {any} cfg */
export function hoteCertificat(cfg) {
  try {
    const u = new URL(cfg.baseUrl);
    if (u.protocol !== 'https:' || /^(localhost|127\.|\[::1\])/.test(u.hostname)) return null;
    return { host: u.hostname, port: Number(u.port) || 443 };
  } catch { return null; }
}

/**
 * Lit le certificat et range le résultat (« surveillance / certificat ») ; rend ce qui a été rangé, ou null quand il n'y
 * a rien à lire.
 * @param {any} ctx @param {{ lire?: typeof lireCertificat }} [o]
 */
export async function verifierCertificat(ctx, { lire = lireCertificat } = {}) {
  const cible = hoteCertificat(ctx.config);
  if (!cible || sortieCoupee(ctx, 'certificat')) return null;
  const at = new Date(horloge(ctx)).toISOString();
  let out;
  try { out = { at, host: cible.host, ok: true, ...(await lire(cible)) }; } catch (e) { out = { at, host: cible.host, ok: false, error: String(e?.message || e).slice(0, 200) }; }
  ecrireEtat(ctx, 'surveillance', 'certificat', out);
  return out;
}

/** Dernière lecture (ou null). @param {any} ctx */
export const derniereLecture = (ctx) => { try { return lireEtat(ctx, 'surveillance', 'certificat'); } catch { return null; } };

definirTache('certificat.lire', { async: true, horsTransaction: true, async run(ctx) { await verifierCertificat(ctx); } });

/** Lecture deux fois par jour (server/index.js), seulement pour une adresse publique en HTTPS. @param {any} ctx */
export function planifierCertificat(ctx) {
  if (hoteCertificat(ctx.config)) recurrente(ctx, 'certificat.lire', 12 * 3600, { premierDansSec: 180 });
}
