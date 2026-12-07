// Entretien du serveur par le planificateur (2.13, BK2 + SV5 ; server/lib/taches.js) : les travaux de fond qui
// tournaient sur des minuteries de server/index.js deviennent des tâches récurrentes durables (leur heure prévue
// survit à un redémarrage ; en retard, elles passent une fois à la reprise), et la base est entretenue :
//   - menage (toutes les 6 h) : rejeux, sessions et codes du connecteur expirés, journal des erreurs, tâches finies,
//     état durable échu ;
//   - rappels (5 min) : rappels d'expédition ; courriels.lots (5 min) : résumé de la semaine et rappels par courriel ;
//     ni l'un ni l'autre dans un environnement d'essai ;
//   - alertes (ALERTS_EVERY_MIN) : bilan de santé et alertes aux administrateurs (ALERTS=0 : retirée) ;
//   - base.controle (chaque nuit, 2 h) : PRAGMA quick_check complet, noté pour le bilan de santé (point « db-check ») ;
//   - base.analyser (chaque nuit, 4 h) : ANALYZE borné et PRAGMA optimize (statistiques du planificateur de SQLite) ;
//   - base.vacuum (chaque semaine, 5 h) : VACUUM seulement si la place perdue le vaut, puis repli du journal WAL.
// Les heures sont celles du serveur (TZ) ; la sauvegarde quotidienne de deploy/backup.sh tourne à 3 h 30.
import { definirTache, recurrente, retirerRecurrente, purgerTaches, ecrireEtat, lireEtat } from '../lib/taches.js';
import { purgeIdempotency } from '../lib/http.js';
import { trim as trimErrors } from './errorlog.js';
import { runReminders } from './reminders.js';
import { runMailJobs } from './maildigest.js';
import { runAlerts } from './alerts.js';

const horloge = (ctx) => (typeof ctx.horloge === 'function' ? Number(ctx.horloge()) : Date.now());
const H = 3600;

// Chaque ménage dans son try (revue serveur 2.10) : une erreur n'empêche pas les suivants ; la tâche échoue ensuite
// (nouvel essai, puis journal des erreurs) si l'un d'eux a raté.
definirTache('menage', {
  horsTransaction: true,
  run(ctx) {
    const ratés = [];
    const step = (nom, fn) => { try { fn(); } catch (e) { ratés.push(`${nom} : ${e?.message || e}`); } };
    const t = new Date(horloge(ctx)).toISOString();
    step('rejeu', () => purgeIdempotency(ctx));
    step('sessions', () => ctx.db.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').run(t));
    step('connecteur', () => ctx.db.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').run(t));
    step('journal des erreurs', () => trimErrors(ctx));
    step('tâches', () => purgerTaches(ctx));
    if (ratés.length) throw new Error(ratés.join(' ; '));
  },
});
definirTache('rappels', { horsTransaction: true, horsEssai: true, run(ctx) { runReminders(ctx, horloge(ctx)); } });
definirTache('courriels.lots', { horsTransaction: true, horsEssai: true, run(ctx) { runMailJobs(ctx, horloge(ctx)); } });
definirTache('alertes', { horsTransaction: true, run(ctx) { if (ctx.config.alerts !== false) runAlerts(ctx, { at: horloge(ctx) }); } });

// ---------------------------------------------------------------- base entretenue (SV5)

/** Contrôle d'intégrité (PRAGMA quick_check, jusqu'à 20 problèmes), noté dans l'état durable « base / controle ». */
export function controleBase(ctx) {
  const t0 = Date.now();
  let rows;
  try { rows = ctx.db.pragma('quick_check(20)', { simple: false }).map((r) => String(r.quick_check ?? Object.values(r)[0])); } catch (e) { rows = [String(e?.message || e)]; }
  const ok = rows.length === 1 && rows[0] === 'ok';
  const out = { at: new Date(horloge(ctx)).toISOString(), ok, result: rows.slice(0, 20).join('; ').slice(0, 1000), ms: Date.now() - t0 };
  ecrireEtat(ctx, 'base', 'controle', out);
  if (!ok) ctx.log?.error?.('base', `contrôle d’intégrité : ${out.result}`);
  return out;
}

/** Statistiques du planificateur de requêtes : ANALYZE borné (analysis_limit) puis PRAGMA optimize. */
export function analyserBase(ctx) {
  const t0 = Date.now();
  ctx.db.pragma('analysis_limit = 1000');
  ctx.db.exec('ANALYZE');
  ctx.db.pragma('optimize');
  const out = { at: new Date(horloge(ctx)).toISOString(), ms: Date.now() - t0 };
  ecrireEtat(ctx, 'base', 'analyse', out);
  return out;
}

/** Place perdue de la base (pages libres) : { pages, freePages, pageSize, freeBytes, ratio }. */
export function placePerdue(ctx) {
  const pages = Number(ctx.db.pragma('page_count', { simple: true })) || 0;
  const freePages = Number(ctx.db.pragma('freelist_count', { simple: true })) || 0;
  const pageSize = Number(ctx.db.pragma('page_size', { simple: true })) || 4096;
  return { pages, freePages, pageSize, freeBytes: freePages * pageSize, ratio: pages ? freePages / pages : 0 };
}
export const VACUUM_MIN_BYTES = 8 * 1024 * 1024;
export const VACUUM_MIN_RATIO = 0.1;

/**
 * VACUUM si la place perdue le vaut (8 Mo, ou 10 % des pages) ou si `force` ; puis repli du journal WAL (un VACUUM en
 * mode WAL réécrit toute la base dans le journal). Rend { at, done, before, after, ms }.
 */
export function vacuumBase(ctx, { force = false } = {}) {
  const t0 = Date.now();
  const before = placePerdue(ctx);
  const worth = force || before.freeBytes >= VACUUM_MIN_BYTES || (before.freePages > 0 && before.ratio >= VACUUM_MIN_RATIO);
  if (worth) {
    ctx.db.exec('VACUUM');
    try { ctx.db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* lecteur en cours : repli au prochain point de contrôle */ }
  }
  const out = { at: new Date(horloge(ctx)).toISOString(), done: worth, before: before.freeBytes, after: placePerdue(ctx).freeBytes, ms: Date.now() - t0 };
  ecrireEtat(ctx, 'base', 'vacuum', out);
  return out;
}

definirTache('base.controle', { horsTransaction: true, run(ctx) { controleBase(ctx); } });
definirTache('base.analyser', { horsTransaction: true, run(ctx) { analyserBase(ctx); } });
// VACUUM ne s'exécute jamais dans une transaction
definirTache('base.vacuum', { horsTransaction: true, run(ctx) { vacuumBase(ctx); } });

/** Dernier entretien noté : { controle, analyse, vacuum } (null pour ce qui n'a jamais tourné). */
export function entretienBase(ctx) {
  return { controle: lireEtat(ctx, 'base', 'controle'), analyse: lireEtat(ctx, 'base', 'analyse'), vacuum: lireEtat(ctx, 'base', 'vacuum') };
}

/**
 * Met en place les tâches récurrentes du serveur (server/index.js, au démarrage du planificateur). Idempotent : un
 * redémarrage garde l'heure prévue de chaque tâche.
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function planifierEntretien(ctx) {
  recurrente(ctx, 'menage', 6 * H, { premierDansSec: 60 });
  recurrente(ctx, 'rappels', 5 * 60, { premierDansSec: 30 });
  recurrente(ctx, 'courriels.lots', 5 * 60, { premierDansSec: 45 });
  if (ctx.config.alerts === false) retirerRecurrente(ctx, 'alertes');
  else recurrente(ctx, 'alertes', (ctx.config.alertsEveryMin || 60) * 60, { premierDansSec: 120 });
  recurrente(ctx, 'base.controle', 24 * H, { heure: 2 });
  recurrente(ctx, 'base.analyser', 24 * H, { heure: 4 });
  recurrente(ctx, 'base.vacuum', 7 * 24 * H, { heure: 5 });
}
