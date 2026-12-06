// Démarrage du serveur
import { loadConfig } from './config.js';
import { createContext, createApp, ensureBootstrap } from './app.js';
import { purgeIdempotency } from './lib/http.js';
import { runReminders } from './services/reminders.js';
import { startAlerts } from './services/alerts.js';
import { trim as trimErrors } from './services/errorlog.js';

const config = loadConfig();
const ctx = createContext(config);
const app = await createApp(ctx);
ensureBootstrap(ctx);

const server = app.listen(config.port, () => ctx.log.info(`Grimoire de la Guilde ${ctx.version}${config.essai ? ' (ENVIRONNEMENT D’ESSAI : aucune sortie)' : ''} : ${config.baseUrl} (port ${config.port})`));
server.keepAliveTimeout = 65_000;
const ping = setInterval(() => ctx.hub.pingAll(), 25_000);
const daily = setInterval(() => {
  purgeIdempotency(ctx);
  ctx.db.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').run(new Date().toISOString());
  ctx.db.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').run(new Date().toISOString());
  try { trimErrors(ctx); } catch (e) { ctx.log.warn('journal des erreurs', e?.message); }
}, 6 * 3600_000);
// alertes automatiques aux administrateurs (bilan de santé chaque heure, premier passage 2 minutes après le démarrage)
const stopAlerts = startAlerts(ctx);
// rappels d'expédition (la veille, puis 2 h avant) : toutes les 5 minutes, et peu après le démarrage
const remind = () => { try { runReminders(ctx); } catch (e) { ctx.log.warn('rappels', e?.message); } };
// 2.7 (A5) : pas de rappels dans un environnement d'essai (copie des données : les vrais joueurs seraient prévenus deux fois)
const reminders = config.essai ? null : setInterval(remind, 5 * 60_000);
const firstRemind = config.essai ? null : setTimeout(remind, 30_000);

function stop(sig) {
  ctx.log.info(`Arrêt (${sig})…`);
  clearInterval(ping); clearInterval(daily); clearInterval(reminders); clearTimeout(firstRemind); stopAlerts();
  ctx.hub.closeAll();
  server.close(() => { try { ctx.db.pragma('wal_checkpoint(TRUNCATE)'); ctx.db.close(); } catch { /* */ } process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
