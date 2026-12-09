// Démarrage du serveur
import { loadConfig } from './config.js';
import { createContext, createApp, ensureBootstrap } from './app.js';
import { demarrerTaches, arreterTaches } from './lib/taches.js';
import { planifierEntretien } from './services/entretien.js';
import { planifierCorbeille } from './services/corbeille.js';
import { planifierMenage as planifierNotesVocales } from './services/notesvocales.js';
import { planifierDonnees } from './services/donnees-perso.js';
import { planifierJournal } from './services/journal-fiche.js';
import { planifierRecherche } from './services/search.js';
import { planifierCoedition } from './services/coedition.js';
import { installerRetrait } from './lib/relais.js';
import { planifierMesures } from './services/mesures.js';
import { planifierCertificat } from './services/certificat.js';
import { planifierSonde } from './services/sonde.js';

const config = loadConfig();
const ctx = createContext(config);
const app = await createApp(ctx);
ensureBootstrap(ctx);

const server = app.listen(config.port, () => ctx.log.info(`Grimoire de la Guilde ${ctx.version}${config.essai ? ' (ENVIRONNEMENT D’ESSAI : aucune sortie)' : ''} : ${config.baseUrl} (port ${config.port})`));
server.keepAliveTimeout = 65_000;
// 3.2 (lot 8, QA11) : adresse locale du serveur, pour la sonde de production (parcours par HTTP sur la boucle locale)
server.on('listening', () => { const a = server.address(); if (a && typeof a === 'object') ctx.adresseLocale = `http://127.0.0.1:${a.port}`; });
const ping = setInterval(() => ctx.hub.pingAll(), 25_000);
// 2.13 (BK2) : un planificateur unique (server/lib/taches.js) exécute les tâches durables (sondages, courriels, rappels,
// alertes, ménage, entretien de la base : services/entretien.js) ; un seul processus le tient à la fois (verrou en base)
planifierEntretien(ctx);
// 3.0 (UX6) : corbeille unique, vidée chaque nuit de ce qui y reste depuis plus de 30 jours (services/corbeille.js)
planifierCorbeille(ctx);
// 3.2 (lot 9, JO9) : fichiers des notes vocales effacées pour de bon (corbeille vidée) retirés chaque nuit
planifierNotesVocales(ctx);
// 3.2 (AD8) : traces des comptes supprimés (noms du journal d'administration) purgées chaque nuit passé le délai réglé
planifierDonnees(ctx);
// 3.1 (BK4) : journal des fiches et des combats compacté chaque nuit ; révisions d'avant la 3.1 reprises au journal
planifierJournal(ctx);
// 3.1 (BK7) : index de recherche contrôlé chaque nuit ; fiches des règles indexées si elles manquent ou ont changé
planifierRecherche(ctx);
// 3.1 (BK8) : documents de l'édition à plusieurs oubliés après une journée sans éditeur ; rattrapage au démarrage
planifierCoedition(ctx);
// 3.2 (lot 8, SV3 + AD1) : historique du tableau de bord (toutes les 5 minutes), certificat HTTPS (deux fois par jour) ;
// QA11 : sonde de production après chaque démarrage (donc chaque déploiement) puis chaque heure, seulement si l'administrateur l'a allumée
planifierMesures(ctx);
planifierCertificat(ctx);
planifierSonde(ctx);
demarrerTaches(ctx);
// 2.13 (SV1) : bascule sans coupure — SIGUSR2 = retrait (une nouvelle version a pris le relais : flux fermés,
// planificateur arrêté et verrou rendu, que la nouvelle version prend aussitôt), SIGHUP = reprise (retour à cette version)
installerRetrait({ log: ctx.log, fermerFlux: () => ctx.hub.closeAll(), arreter: () => arreterTaches(ctx), reprendre: () => demarrerTaches(ctx) });

function stop(sig) {
  ctx.log.info(`Arrêt (${sig})…`);
  clearInterval(ping); arreterTaches(ctx);
  ctx.hub.closeAll();
  server.close(() => { try { ctx.db.pragma('wal_checkpoint(TRUNCATE)'); ctx.db.close(); } catch { /* */ } process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
