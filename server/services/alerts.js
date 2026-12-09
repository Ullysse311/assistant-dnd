// Alertes automatiques à l'administrateur (2.2.1, lot « Serveur serein ») : le bilan de santé (services/health.js)
// tourne chaque heure ; quand un point surveillé passe en défaut, chaque administrateur actif reçoit une notification
// (cloche, temps réel, push s'il l'a acceptée), un rappel toutes les 24 h tant que le problème dure, une autre si le
// problème s'aggrave, puis « réglé » quand il disparaît. Rien ne part hors du serveur (pas de courriel ni de service tiers).
// L'état vit dans la table alert_state : un redémarrage ou une mise à jour ne renvoie pas les mêmes alertes.
// 2.13 (BK2) : le passage régulier est la tâche récurrente « alertes » du planificateur (services/entretien.js).
import { healthReport } from './health.js';
import { notifyUser } from './notifications.js';
import { derniereExecution } from '../lib/taches.js';

/** Points du bilan surveillés : ceux qui peuvent se dégrader en marche (les réglages fixes restent dans le bilan). */
export const WATCHED = ['secret', 'db', 'db-check', 'db-wal', 'db-wal-size', 'migrations', 'tasks', 'client', 'srd', 'admin', 'disk', 'backup', 'backup-daily', 'errors', 'offsite', 'restore-test',
  // 3.2 (lot 8, SV3 + QA11) : lenteur, certificat HTTPS, sauvegarde de la nuit manquée, sonde de production
  'slow', 'cert', 'backup-missed', 'probe'];
export const REMIND_MS = 24 * 3600e3;
const RANK = { ok: 0, warn: 1, error: 2 };

/** Nom court de chaque point surveillé, dans la langue du destinataire (titre de la notification). */
export const LABELS = {
  fr: {
    secret: 'Secret du serveur', db: 'Base de données', 'db-check': 'Contrôle d’intégrité de la base', tasks: 'Tâches planifiées', 'db-wal': 'Journal de la base', 'db-wal-size': 'Journal de la base',
    migrations: 'Schéma de la base', client: 'Client web', srd: 'Données de règles', admin: 'Administrateurs', disk: 'Place disque',
    backup: 'Sauvegardes', 'backup-daily': 'Sauvegarde quotidienne', errors: 'Erreurs de l’appli', offsite: 'Copie des sauvegardes hors serveur',
    'restore-test': 'Test de restauration', test: 'Alerte d’essai',
    slow: 'Lenteur du serveur', cert: 'Certificat HTTPS', 'backup-missed': 'Sauvegarde de la nuit', probe: 'Sonde de production', 'mass-read': 'Lecture massive',
  },
  en: {
    secret: 'Server secret', db: 'Database', 'db-check': 'Database integrity check', tasks: 'Scheduled tasks', 'db-wal': 'Database journal', 'db-wal-size': 'Database journal',
    migrations: 'Database schema', client: 'Web client', srd: 'Rules data', admin: 'Administrators', disk: 'Disk space',
    backup: 'Backups', 'backup-daily': 'Daily backup', errors: 'App errors', offsite: 'Off-site copy of backups',
    'restore-test': 'Restore test', test: 'Test alert',
    slow: 'Server slowness', cert: 'HTTPS certificate', 'backup-missed': 'Nightly backup', probe: 'Production probe', 'mass-read': 'Mass reading',
  },
};
const label = (id, lang) => LABELS[lang === 'en' ? 'en' : 'fr'][id] || id;

const activeAdmins = (ctx) => ctx.db.prepare('SELECT id, lang FROM users WHERE is_admin = 1 AND disabled = 0').all();

/**
 * Un passage de surveillance. Rend { sent: [{ check, action }], open: [ids en défaut] }.
 * action : 'raised' (nouveau), 'worse' (warn → error), 'ongoing' (rappel après 24 h), 'resolved' (réglé).
 * o.at : instant du passage (tests).
 */
export function runAlerts(ctx, { at = Date.now() } = {}) {
  const reports = {};
  const report = (lang) => (reports[lang] ||= healthReport(ctx, { lang }));
  const fr = report('fr');
  const failing = new Map(fr.checks.filter((c) => WATCHED.includes(c.id) && c.level !== 'ok').map((c) => [c.id, c]));
  const state = new Map(ctx.db.prepare('SELECT check_id, level, since, notified_at FROM alert_state').all().map((r) => [r.check_id, r]));
  const t = new Date(at).toISOString();
  const admins = activeAdmins(ctx);
  const sent = [];
  const tell = (check, level, action) => {
    for (const a of admins) {
      const lang = a.lang === 'en' ? 'en' : 'fr';
      const c = report(lang).checks.find((x) => x.id === check);
      notifyUser(ctx, a.id, null, 'admin_alert', { check, level, action, label: label(check, lang), text: c?.text || '', fix: action === 'resolved' ? '' : c?.fix || '' });
    }
    sent.push({ check, action });
  };
  for (const [id, c] of failing) {
    const prev = state.get(id);
    if (!prev) {
      ctx.db.prepare('INSERT INTO alert_state (check_id, level, since, notified_at) VALUES (?, ?, ?, ?)').run(id, c.level, t, t);
      tell(id, c.level, 'raised');
    } else if (RANK[c.level] > RANK[prev.level]) {
      ctx.db.prepare('UPDATE alert_state SET level = ?, notified_at = ? WHERE check_id = ?').run(c.level, t, id);
      tell(id, c.level, 'worse');
    } else if (at - Date.parse(prev.notified_at) >= REMIND_MS) {
      ctx.db.prepare('UPDATE alert_state SET level = ?, notified_at = ? WHERE check_id = ?').run(c.level, t, id);
      tell(id, c.level, 'ongoing');
    } else if (c.level !== prev.level) {
      ctx.db.prepare('UPDATE alert_state SET level = ? WHERE check_id = ?').run(c.level, id); // mieux, mais pas réglé : sans avis
    }
  }
  for (const id of state.keys()) {
    if (failing.has(id)) continue;
    ctx.db.prepare('DELETE FROM alert_state WHERE check_id = ?').run(id);
    tell(id, 'ok', 'resolved');
  }
  ctx.alertsRun = { at: t, open: failing.size };
  return { sent, open: [...failing.keys()] };
}

/** Alertes en cours et dernier passage (Réglages → Administration). */
export function overview(ctx, { lang = 'fr' } = {}) {
  const items = ctx.db.prepare('SELECT check_id AS "check", level, since, notified_at AS notifiedAt FROM alert_state ORDER BY since').all()
    .map((r) => ({ ...r, label: label(r.check, lang) }));
  return { enabled: ctx.config.alerts !== false, everyMin: ctx.config.alertsEveryMin || 60, lastRun: ctx.alertsRun?.at || derniereExecution(ctx, 'alertes'), items };
}

/** Alerte d'essai envoyée au seul administrateur qui la demande (vérifie la cloche et le push de son appareil). */
export function sendTest(ctx, user) {
  const lang = user.lang === 'en' ? 'en' : 'fr';
  notifyUser(ctx, user.id, null, 'admin_alert', {
    check: 'test', level: 'ok', action: 'test', label: label('test', lang),
    text: lang === 'en' ? 'Alerts reach you here: bell, and push on devices where you allowed it.' : 'Les alertes t’arrivent bien ici : cloche, et push sur les appareils où tu l’as accepté.',
  });
  return { ok: true };
}
