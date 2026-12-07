// Démarrage du serveur
import { loadConfig } from './config.js';
import { createContext, createApp, ensureBootstrap } from './app.js';
import { purgeIdempotency } from './lib/http.js';
import { runReminders } from './services/reminders.js';
import { startAlerts } from './services/alerts.js';
import { trim as trimErrors } from './services/errorlog.js';
import { runMailJobs } from './services/maildigest.js';
import { stopMail } from './services/mail.js';
import { installerRetrait } from './lib/relais.js';

const config = loadConfig();
const ctx = createContext(config);
const app = await createApp(ctx);
ensureBootstrap(ctx);

const server = app.listen(config.port, () => ctx.log.info(`Grimoire de la Guilde ${ctx.version}${config.essai ? ' (ENVIRONNEMENT D’ESSAI : aucune sortie)' : ''} : ${config.baseUrl} (port ${config.port})`));
server.keepAliveTimeout = 65_000;
const ping = setInterval(() => ctx.hub.pingAll(), 25_000);
// revue serveur (2.10) : chaque ménage dans son try (une exception dans une minuterie arrêterait tout le serveur)
const menage = () => {
  try { purgeIdempotency(ctx); } catch (e) { ctx.log.warn('rejeu', e?.message); }
  try { ctx.db.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').run(new Date().toISOString()); } catch (e) { ctx.log.warn('sessions', e?.message); }
  try { ctx.db.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').run(new Date().toISOString()); } catch (e) { ctx.log.warn('connecteur', e?.message); }
  try { trimErrors(ctx); } catch (e) { ctx.log.warn('journal des erreurs', e?.message); }
};
// rappels d'expédition (la veille, puis 2 h avant) : toutes les 5 minutes, et peu après le démarrage
// 2.7 (A6) : résumé de la semaine et rappels par courriel, au même rythme (rien sans SMTP_URL)
const remind = () => {
  try { runReminders(ctx); } catch (e) { ctx.log.warn('rappels', e?.message); }
  try { runMailJobs(ctx); } catch (e) { ctx.log.warn('courriels', e?.message); }
};
/** @type {{ daily: any, reminders: any, firstRemind: any, stopAlerts: () => void } | null} */
let minuteries = null;
function demarrerMinuteries() {
  if (minuteries) return;
  minuteries = {
    daily: setInterval(menage, 6 * 3600_000),
    // alertes automatiques aux administrateurs (bilan de santé chaque heure, premier passage 2 minutes après le démarrage)
    stopAlerts: startAlerts(ctx),
    // 2.7 (A5) : ni rappels ni courriels dans un environnement d'essai (copie des données : les vrais joueurs seraient prévenus deux fois)
    reminders: config.essai ? null : setInterval(remind, 5 * 60_000),
    firstRemind: config.essai ? null : setTimeout(remind, 30_000),
  };
}
function arreterMinuteries() {
  if (!minuteries) return;
  clearInterval(minuteries.daily); clearInterval(minuteries.reminders); clearTimeout(minuteries.firstRemind); minuteries.stopAlerts();
  minuteries = null;
}
demarrerMinuteries();
// 2.13 (SV1) : bascule sans coupure — SIGUSR2 = retrait (une nouvelle version a pris le relais), SIGHUP = reprise
installerRetrait({ log: ctx.log, fermerFlux: () => ctx.hub.closeAll(), arreter: arreterMinuteries, reprendre: demarrerMinuteries });

function stop(sig) {
  ctx.log.info(`Arrêt (${sig})…`);
  clearInterval(ping); arreterMinuteries(); stopMail(ctx);
  ctx.hub.closeAll();
  server.close(() => { try { ctx.db.pragma('wal_checkpoint(TRUNCATE)'); ctx.db.close(); } catch { /* */ } process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
