// Démarrage du serveur
import { loadConfig } from './config.js';
import { createContext, createApp, ensureBootstrap } from './app.js';
import { demarrerTaches, arreterTaches } from './lib/taches.js';
import { planifierEntretien } from './services/entretien.js';

const config = loadConfig();
const ctx = createContext(config);
const app = await createApp(ctx);
ensureBootstrap(ctx);

const server = app.listen(config.port, () => ctx.log.info(`Grimoire de la Guilde ${ctx.version}${config.essai ? ' (ENVIRONNEMENT D’ESSAI : aucune sortie)' : ''} : ${config.baseUrl} (port ${config.port})`));
server.keepAliveTimeout = 65_000;
const ping = setInterval(() => ctx.hub.pingAll(), 25_000);
// 2.13 (BK2) : un planificateur unique (server/lib/taches.js) exécute les tâches durables (sondages, courriels, rappels,
// alertes, ménage, entretien de la base : services/entretien.js) ; un seul processus le tient à la fois (verrou en base)
planifierEntretien(ctx);
demarrerTaches(ctx);

function stop(sig) {
  ctx.log.info(`Arrêt (${sig})…`);
  clearInterval(ping); arreterTaches(ctx);
  ctx.hub.closeAll();
  server.close(() => { try { ctx.db.pragma('wal_checkpoint(TRUNCATE)'); ctx.db.close(); } catch { /* */ } process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
