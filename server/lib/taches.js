// Tâches durables et planificateur unique (2.13, BK2 ; migration 017_taches.sql).
// Tout travail différé du serveur passe par ici au lieu d'une minuterie en mémoire : fermeture d'un sondage à l'heure
// dite, courriels et leurs nouveaux essais, rappels, alertes, ménage et entretien de la base. Une tâche est une ligne de
// `tasks` : elle survit à un redémarrage, et une tâche échue pendant l'arrêt est exécutée une fois à la reprise.
//
// Garanties :
//   - un seul processus exécute les tâches (verrou `task_lock` à bail renouvelé : pendant une mise à jour, le processus
//     qui démarre attend que l'ancien rende le verrou ou que son bail expire) ;
//   - une tâche réclamée (pending → running) ne l'est qu'une fois ; une tâche synchrone s'exécute dans la même
//     transaction que sa marque « faite » (aucun double effet) ; une tâche interrompue par un arrêt brutal n'est rejouée
//     que si sa définition le permet (`rejouable`, vrai par défaut ; faux pour un courriel : pas de doublon) ;
//   - essais limités (`maxAttempts`) avec délai croissant ; une tâche dont les essais sont épuisés est inscrite au
//     journal des erreurs de l'administrateur (services/errorlog.js, source « server », endroit « tâche:<nom> ») ;
//   - une tâche récurrente ne meurt jamais : en retard, elle passe une fois (pas de rattrapage en rafale), puis reprend
//     son rythme.
// Restent en mémoire, par choix : la carte X (anonymat), l'invitation montrée par QR code (jeton jamais écrit en base),
// les caches, les limites de fréquence, les connexions temps réel.
//
// Horloge injectable (tests) : ctx.horloge() en millisecondes, sinon Date.now() ; ctx.tachesManuel : pas de minuterie
// (les tests appellent passer() eux-mêmes).
import os from 'node:os';
import { newId } from './ids.js';
import { record as enregistrerErreur } from '../services/errorlog.js';

/** @typedef {import('./types.js').Ctx} Ctx */
/**
 * Définition d'un genre de tâche.
 * @typedef {object} DefTache
 * @property {(ctx: Ctx, payload: any, info: { id: string, attempt: number, kind: string }) => any} run  travail (synchrone, ou promesse si `async`)
 * @property {boolean} [async]        le travail rend une promesse (envoi réseau) : exécuté hors transaction, sans bloquer les autres
 * @property {number} [concurrence]   tâches asynchrones de ce genre en cours à la fois (1 par défaut)
 * @property {number} [maxAttempts]   essais permis (5 par défaut)
 * @property {number[] | ((ctx: Ctx) => number[])} [delais]  délais en secondes avant le 2e, 3e… essai (sinon 30 s × 4^n, 6 h au plus)
 * @property {boolean} [rejouable]    une exécution interrompue par un arrêt brutal peut être refaite (vrai par défaut)
 * @property {boolean} [secret]       payload effacé quand la tâche est finie (réussie ou abandonnée)
 * @property {boolean} [horsEssai]    jamais exécutée dans un environnement d'essai (copie des données : sorties coupées)
 * @property {boolean} [horsTransaction]  travail synchrone exécuté hors transaction (VACUUM, travaux longs et
 *                                    idempotents par eux-mêmes : rappels déjà notés, alertes dans alert_state)
 */

/** @type {Map<string, DefTache>} */
const DEFS = new Map();
const LOCK = 'planificateur';
export const BAIL_MS = 60_000;      // durée du bail du verrou
export const TICK_MS = 15_000;      // renouvellement du bail et regard sur les tâches ajoutées par un autre processus
const LOT = 50;                      // tâches réclamées par passage
export const GARDE_FINIES_J = 7;     // tâches finies ou annulées gardées (jours)
export const GARDE_ECHECS_J = 30;    // tâches abandonnées gardées (jours), comme le journal des erreurs

const horloge = (ctx) => (typeof ctx.horloge === 'function' ? Number(ctx.horloge()) : Date.now());
const iso = (ms) => new Date(ms).toISOString();
const raison = (e) => String(e?.message || e || 'erreur inconnue').replace(/[\r\n]+/g, ' ').slice(0, 500);

/**
 * Déclare un genre de tâche (au chargement du module qui sait l'exécuter).
 * @param {string} kind
 * @param {DefTache} def
 */
export function definirTache(kind, def) {
  if (!/^[a-z][a-z0-9.-]{1,60}$/.test(kind)) throw new Error(`nom de tâche invalide : ${kind}`);
  DEFS.set(kind, def);
}
/** Genres de tâches connus (documentation, tests). */
export const genresTaches = () => [...DEFS.keys()].sort();

/** Délai (secondes) avant le prochain essai après `n` essais ratés. */
export function delaiEssai(def, n, ctx = null) {
  const liste = typeof def?.delais === 'function' ? def.delais(ctx) : def?.delais;
  const d = Array.isArray(liste) && liste.length ? liste[Math.min(n - 1, liste.length - 1)] : 30 * 4 ** (n - 1);
  return Math.max(0, Math.min(6 * 3600, Number(d) || 0));
}

/**
 * Prochaine exécution d'une tâche récurrente : maintenant + intervalle ; avec `heure` (0 à 23, heure locale du
 * serveur), la prochaine fois que sonne cette heure après au moins intervalle − 23 h (tâches quotidiennes et
 * hebdomadaires de nuit).
 */
export function prochaine(nowMs, everySec, heure = null) {
  if (heure == null || everySec < 86400) return nowMs + everySec * 1000;
  const min = nowMs + (everySec - 23 * 3600) * 1000;
  const d = new Date(min);
  d.setMinutes(0, 0, 0);
  d.setHours(heure);
  while (d.getTime() <= min) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/**
 * Première exécution d'une tâche récurrente à heure fixe : la prochaine occurrence de l'heure, au plus un intervalle
 * plus tard. Lancée dans l'heure qui précède (01 h 29 pour une tâche de 2 h), elle tombe aujourd'hui à 2 h et non à
 * 01 h 29 le lendemain.
 */
export function premiere(nowMs, everySec, heure) {
  let t = prochaine(nowMs, everySec, heure);
  while (t > nowMs + everySec * 1000) {
    const d = new Date(t);
    d.setDate(d.getDate() - 1);
    if (d.getTime() <= nowMs) break;
    t = d.getTime();
  }
  return Math.min(t, nowMs + everySec * 1000);
}

// ---------------------------------------------------------------- planifier, annuler

/**
 * Planifie une tâche. `cle` : une seule tâche en attente par clé (replanifier déplace la tâche existante et remplace ses
 * données). Rend l'identifiant de la tâche. Réveille le planificateur du processus (le démarre au besoin).
 * @param {Ctx} ctx
 * @param {string} kind
 * @param {any} [payload]
 * @param {{ at?: string|number, delaiSec?: number, cle?: string, maxAttempts?: number }} [opts]
 */
export function planifier(ctx, kind, payload = {}, opts = {}) {
  const def = DEFS.get(kind);
  if (!def) throw new Error(`tâche inconnue : ${kind}`);
  const t = horloge(ctx);
  const at = opts.at != null ? (typeof opts.at === 'number' ? opts.at : Date.parse(opts.at)) : t + (Number(opts.delaiSec) || 0) * 1000;
  const runAt = iso(Number.isFinite(at) ? at : t);
  const max = Math.max(1, Math.floor(Number(opts.maxAttempts ?? def.maxAttempts ?? 5)));
  const body = JSON.stringify(payload ?? {});
  let id = newId();
  if (opts.cle) {
    const cur = ctx.db.prepare("SELECT id, status FROM tasks WHERE cle = ? AND status IN ('pending', 'running')").get(String(opts.cle));
    if (cur && cur.status === 'pending') {
      ctx.db.prepare('UPDATE tasks SET kind = ?, payload = ?, run_at = ?, max_attempts = ?, attempts = 0, last_error = NULL, updated_at = ? WHERE id = ?')
        .run(kind, body, runAt, max, iso(t), cur.id);
      reveiller(ctx);
      return cur.id;
    }
    // en cours : la nouvelle demande attend la fin de l'exécution, sous la même clé (voir finir)
    if (cur) {
      id = cur.id;
      ctx.db.prepare('UPDATE tasks SET payload = ?, run_at = ?, updated_at = ? WHERE id = ?').run(body, runAt, iso(t), cur.id);
      return id;
    }
  }
  ctx.db.prepare(`INSERT INTO tasks (id, kind, cle, payload, run_at, status, attempts, max_attempts, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`).run(id, kind, opts.cle ? String(opts.cle) : null, body, runAt, max, iso(t), iso(t));
  reveiller(ctx);
  return id;
}

/** Annule la tâche en attente de cette clé (rien s'il n'y en a pas). Rend vrai si une tâche a été annulée. */
export function annuler(ctx, cle) {
  const r = ctx.db.prepare("UPDATE tasks SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE cle = ? AND status = 'pending'")
    .run(iso(horloge(ctx)), iso(horloge(ctx)), String(cle));
  return r.changes > 0;
}

/**
 * Tâche récurrente (une ligne par genre, clé = genre) : créée si elle manque, son rythme mis à jour sinon. Son heure
 * prévue survit au redémarrage : une tâche toutes les 6 heures ne repart pas de zéro à chaque démarrage.
 * @param {Ctx} ctx
 * @param {string} kind
 * @param {number} everySec
 * @param {{ premierDansSec?: number, heure?: number|null }} [opts]
 */
export function recurrente(ctx, kind, everySec, { premierDansSec = 0, heure = null } = {}) {
  if (!DEFS.has(kind)) throw new Error(`tâche inconnue : ${kind}`);
  if (heure != null) HEURES.set(kind, heure); else HEURES.delete(kind);
  const every = Math.max(1, Math.floor(everySec));
  const t = horloge(ctx);
  const cur = ctx.db.prepare("SELECT id, run_at, every_sec, status FROM tasks WHERE cle = ? AND status IN ('pending', 'running')").get(kind);
  if (cur) {
    // rythme raccourci : la prochaine exécution ne dépasse pas le nouveau rythme
    const runAt = Math.min(Date.parse(cur.run_at), prochaine(t, every, heure));
    ctx.db.prepare('UPDATE tasks SET every_sec = ?, run_at = ?, updated_at = ? WHERE id = ?').run(every, cur.status === 'pending' ? iso(runAt) : cur.run_at, iso(t), cur.id);
    return cur.id;
  }
  const id = newId();
  const first = heure == null ? t + premierDansSec * 1000 : premiere(t, every, heure);
  ctx.db.prepare(`INSERT INTO tasks (id, kind, cle, payload, run_at, every_sec, status, attempts, max_attempts, created_at, updated_at)
    VALUES (?, ?, ?, '{}', ?, ?, 'pending', 0, 3, ?, ?)`).run(id, kind, kind, iso(first), every, iso(t), iso(t));
  reveiller(ctx);
  return id;
}
/** Retire une tâche récurrente (réglage coupé, comme ALERTS=0). */
export const retirerRecurrente = (ctx, kind) => annuler(ctx, kind);
/** Fin de la dernière exécution réussie ou ratée d'une tâche récurrente (ISO), ou null. */
export function derniereExecution(ctx, kind) {
  return ctx.db.prepare("SELECT finished_at FROM tasks WHERE cle = ? AND status IN ('pending', 'running')").get(kind)?.finished_at || null;
}

// ---------------------------------------------------------------- planificateur du processus

/**
 * @typedef {object} Planif
 * @property {string} holder
 * @property {boolean} tient       verrou tenu
 * @property {boolean} arrete
 * @property {any} timer
 * @property {number|null} prevu    heure (ms) du prochain réveil armé
 * @property {Map<string, string>} enCours  tâches asynchrones en cours (id → genre)
 * @property {boolean} passe        passage en cours (pas de passage imbriqué)
 * @property {Set<Promise<any>>} promesses
 */
/** @returns {Planif} */
function etatPlanif(ctx) {
  if (!ctx.taches) {
    ctx.taches = {
      holder: `${os.hostname()}:${process.pid}:${newId(6)}`, tient: false, arrete: false, timer: null, prevu: null,
      enCours: new Map(), passe: false, promesses: new Set(),
    };
    ACTIFS.add(ctx);
    if (!sortieBranchee) { sortieBranchee = true; process.once('exit', () => { for (const c of ACTIFS) rendreVerrou(c); }); }
  }
  return ctx.taches;
}
const ACTIFS = new Set();
let sortieBranchee = false;

/** Prend (ou renouvelle) le verrou du planificateur. Rend vrai s'il est tenu par ce processus. */
export function prendreVerrou(ctx) {
  const S = etatPlanif(ctx);
  const t = horloge(ctx);
  try {
    const r = ctx.db.prepare(`INSERT INTO task_lock (name, holder, acquired_at, expires_at) VALUES (@name, @holder, @t, @exp)
      ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at,
        acquired_at = CASE WHEN task_lock.holder = excluded.holder THEN task_lock.acquired_at ELSE excluded.acquired_at END
      WHERE task_lock.holder = excluded.holder OR task_lock.expires_at < @t`).run({ name: LOCK, holder: S.holder, t: iso(t), exp: iso(t + BAIL_MS) });
    const avant = S.tient;
    S.tient = r.changes > 0;
    if (S.tient && !avant) reprendreInterrompues(ctx);
  } catch (e) {
    S.tient = false;
    ctx.log?.warn?.('tâches', `verrou : ${raison(e)}`);
  }
  return S.tient;
}
function rendreVerrou(ctx) {
  const S = ctx.taches;
  if (!S) return;
  try { if (S.tient) ctx.db.prepare('DELETE FROM task_lock WHERE name = ? AND holder = ?').run(LOCK, S.holder); } catch { /* base fermée */ }
  S.tient = false;
}

/**
 * Reprise après un arrêt brutal : les tâches restées « en cours » au nom d'un autre processus sont remises à faire
 * (si leur définition le permet) ou abandonnées et inscrites au journal (un courriel n'est jamais envoyé deux fois).
 */
function reprendreInterrompues(ctx) {
  const S = etatPlanif(ctx);
  const t = iso(horloge(ctx));
  const rows = ctx.db.prepare("SELECT * FROM tasks WHERE status = 'running' AND (locked_by IS NULL OR locked_by <> ?)").all(S.holder);
  for (const row of rows) {
    const def = DEFS.get(row.kind);
    if (!def || def.rejouable !== false) {
      ctx.db.prepare("UPDATE tasks SET status = 'pending', locked_by = NULL, updated_at = ? WHERE id = ? AND status = 'running'").run(t, row.id);
    } else {
      finirEchec(ctx, row, def, 'interrompue par un arrêt du serveur pendant son exécution (pas de nouvel essai, pour ne rien faire deux fois)', true);
    }
  }
}

/** Arme le réveil du planificateur (au plus tard dans TICK_MS ; plus tôt si une tâche est due avant). */
function armer(ctx) {
  const S = etatPlanif(ctx);
  // ctx.tachesManuel (tests à horloge injectée) : aucune minuterie, les passages sont appelés à la main
  if (S.arrete || ctx.tachesManuel) return;
  let next = horloge(ctx) + TICK_MS;
  if (S.tient) {
    try {
      const r = ctx.db.prepare("SELECT MIN(run_at) m FROM tasks WHERE status = 'pending'").get();
      if (r?.m) next = Math.min(next, Math.max(horloge(ctx), Date.parse(r.m)));
    } catch { return; /* base fermée */ }
  }
  if (S.timer && S.prevu != null && S.prevu <= next) return;
  clearTimeout(S.timer);
  S.prevu = next;
  // l'horloge injectée ne pilote pas les minuteries : le délai réel est calculé sur Date.now()
  const delay = Math.max(0, Math.min(TICK_MS, next - horloge(ctx)));
  S.timer = setTimeout(() => { S.timer = null; S.prevu = null; tick(ctx); }, delay);
  S.timer.unref?.();
}
function tick(ctx) {
  const S = etatPlanif(ctx);
  if (S.arrete) return;
  if (ctx.db && ctx.db.open === false) { arreterTaches(ctx); return; } // base fermée (fin d'un test, arrêt)
  passer(ctx).catch((e) => ctx.log?.warn?.('tâches', raison(e))).finally(() => armer(ctx));
}
/** Réveille le planificateur de ce processus (le démarre au besoin, sans tâche récurrente). */
function reveiller(ctx) {
  const S = etatPlanif(ctx);
  if (S.arrete) return;
  if (!S.tient) prendreVerrou(ctx);
  armer(ctx);
}

/**
 * Démarre le planificateur du processus (server/index.js) : prend le verrou s'il est libre, puis passe régulièrement.
 * Sans verrou (un autre processus le tient), il réessaie à chaque TICK_MS et prend le relais quand l'autre s'arrête.
 * @param {Ctx} ctx
 */
export function demarrerTaches(ctx) {
  const S = etatPlanif(ctx);
  S.arrete = false;
  prendreVerrou(ctx);
  armer(ctx);
  return () => arreterTaches(ctx);
}
/** Arrête le planificateur (arrêt du serveur, fin d'un test) et rend le verrou. Les envois en cours finissent seuls. */
export function arreterTaches(ctx) {
  const S = ctx.taches;
  if (!S) return;
  S.arrete = true;
  clearTimeout(S.timer); S.timer = null; S.prevu = null;
  rendreVerrou(ctx);
  ACTIFS.delete(ctx);
}

/**
 * Un passage : renouvelle le verrou, puis exécute les tâches dues (au plus LOT). Rend { tient, faites, echecs,
 * lancees } (lancees : tâches asynchrones démarrées, pas encore finies). Appelé par la minuterie, et par les tests
 * avec une horloge injectée.
 * @param {Ctx} ctx
 * @returns {Promise<{ tient: boolean, faites: number, echecs: number, lancees: number }>}
 */
export async function passer(ctx) {
  const S = etatPlanif(ctx);
  const out = { tient: false, faites: 0, echecs: 0, lancees: 0 };
  if (S.passe) return { ...out, tient: S.tient };
  S.passe = true;
  try {
    if (!prendreVerrou(ctx)) return out;
    out.tient = true;
    const t = horloge(ctx);
    const rows = ctx.db.prepare("SELECT * FROM tasks WHERE status = 'pending' AND run_at <= ? ORDER BY run_at, created_at LIMIT ?").all(iso(t), LOT);
    for (const row of rows) {
      if (S.arrete) break;
      const def = DEFS.get(row.kind);
      // genre inconnu (tâche d'une version plus récente, après un retour en arrière) : gardée pour plus tard
      if (!def) { repousser(ctx, row, 3600); continue; }
      if (def.horsEssai && ctx.config?.essai) { repousser(ctx, row, row.every_sec || 3600); continue; }
      if (def.async) {
        const n = [...S.enCours.values()].filter((k) => k === row.kind).length;
        if (n >= (def.concurrence || 1)) continue;
      }
      const claimed = ctx.db.prepare("UPDATE tasks SET status = 'running', attempts = attempts + 1, locked_by = ?, started_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
        .run(S.holder, iso(t), iso(t), row.id);
      if (!claimed.changes) continue;
      const cur = { ...row, attempts: row.attempts + 1 };
      const info = { id: row.id, attempt: cur.attempts, kind: row.kind };
      let payload = {};
      try { payload = JSON.parse(row.payload || '{}'); } catch { payload = {}; }
      if (def.async) {
        S.enCours.set(row.id, row.kind);
        out.lancees++;
        const p = Promise.resolve().then(() => def.run(ctx, payload, info))
          .then(() => { finirSucces(ctx, cur, def); }, (e) => { finirErreur(ctx, cur, def, e); })
          .finally(() => { S.enCours.delete(row.id); S.promesses.delete(p); armer(ctx); });
        S.promesses.add(p);
        continue;
      }
      try {
        if (def.horsTransaction) { def.run(ctx, payload, info); finirSucces(ctx, cur, def); }
        else ctx.db.transaction(() => { def.run(ctx, payload, info); finirSucces(ctx, cur, def); })();
        out.faites++;
      } catch (e) {
        finirErreur(ctx, cur, def, e);
        out.echecs++;
      }
    }
  } finally {
    S.passe = false;
  }
  return out;
}

/** Tests : attend la fin des tâches asynchrones en cours dans ce processus. */
export async function attendreEnCours(ctx) {
  const S = ctx.taches;
  while (S && S.promesses.size) await Promise.allSettled([...S.promesses]);
}

function repousser(ctx, row, sec) {
  const t = horloge(ctx);
  ctx.db.prepare("UPDATE tasks SET run_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'").run(iso(t + sec * 1000), iso(t), row.id);
}

function finirSucces(ctx, row, def) {
  const t = horloge(ctx);
  if (row.every_sec) {
    // récurrente : prochaine exécution à son rythme (une seule fois même après un long arrêt)
    const heure = HEURES.get(row.kind) ?? null;
    ctx.db.prepare("UPDATE tasks SET status = 'pending', attempts = 0, last_error = NULL, locked_by = NULL, run_at = ?, finished_at = ?, updated_at = ? WHERE id = ?")
      .run(iso(prochaine(t, row.every_sec, heure)), iso(t), iso(t), row.id);
    return;
  }
  // replanifiée pendant son exécution (même clé, payload ou heure changés) : elle repart au lieu de finir
  const now = ctx.db.prepare('SELECT run_at, payload FROM tasks WHERE id = ?').get(row.id);
  if (now && (now.run_at !== row.run_at || now.payload !== row.payload)) {
    ctx.db.prepare("UPDATE tasks SET status = 'pending', attempts = 0, last_error = NULL, locked_by = NULL, updated_at = ? WHERE id = ?").run(iso(t), row.id);
    return;
  }
  ctx.db.prepare(`UPDATE tasks SET status = 'done', locked_by = NULL, finished_at = ?, updated_at = ?${def.secret ? ", payload = '{}'" : ''} WHERE id = ?`)
    .run(iso(t), iso(t), row.id);
}

function finirErreur(ctx, row, def, e) {
  const t = horloge(ctx);
  const why = raison(e);
  try {
    // erreur définitive (adresse refusée, données illisibles) : inutile de réessayer
    const definitive = !!e?.definitive;
    if (row.every_sec) {
      const heure = HEURES.get(row.kind) ?? null;
      const tropTard = row.attempts >= row.max_attempts || definitive;
      ctx.db.prepare("UPDATE tasks SET status = 'pending', locked_by = NULL, last_error = ?, attempts = ?, run_at = ?, updated_at = ? WHERE id = ?")
        .run(why, tropTard ? 0 : row.attempts, iso(tropTard ? prochaine(t, row.every_sec, heure) : t + delaiEssai(def, row.attempts, ctx) * 1000), iso(t), row.id);
      if (tropTard) journal(ctx, row, why);
      else ctx.log?.warn?.('tâches', `${row.kind} : essai ${row.attempts} raté (${why})`);
      return;
    }
    if (!definitive && row.attempts < row.max_attempts) {
      ctx.db.prepare("UPDATE tasks SET status = 'pending', locked_by = NULL, last_error = ?, run_at = ?, updated_at = ? WHERE id = ?")
        .run(why, iso(t + delaiEssai(def, row.attempts, ctx) * 1000), iso(t), row.id);
      ctx.log?.warn?.('tâches', `${row.kind} : essai ${row.attempts} raté, nouvel essai prévu (${why})`);
      return;
    }
    finirEchec(ctx, row, def, why);
  } catch (err) {
    ctx.log?.warn?.('tâches', `${row.kind} : ${raison(err)}`);
  }
}

function finirEchec(ctx, row, def, why, interrompue = false) {
  const t = iso(horloge(ctx));
  ctx.db.prepare(`UPDATE tasks SET status = 'failed', locked_by = NULL, last_error = ?, finished_at = ?, updated_at = ?${def?.secret ? ", payload = '{}'" : ''} WHERE id = ?`)
    .run(why, t, t, row.id);
  journal(ctx, row, why, interrompue);
}

/** Journal des erreurs de l'administrateur (sans données de jeu : genre de tâche, essais, raison). */
function journal(ctx, row, why, interrompue = false) {
  const message = interrompue ? `Tâche planifiée « ${row.kind} » : ${why}` : `Tâche planifiée « ${row.kind} » en échec après ${row.attempts} essai(s) : ${why}`;
  ctx.log?.warn?.('tâches', message);
  enregistrerErreur(ctx, { source: 'server', message, place: `tâche:${row.kind}` });
}

/** Heure locale choisie par genre de tâche récurrente « de nuit » (posée par recurrente, lue par prochaine). */
const HEURES = new Map();

// ---------------------------------------------------------------- ménage et état

/** Efface les tâches finies depuis GARDE_FINIES_J jours et les abandonnées depuis GARDE_ECHECS_J jours. */
export function purgerTaches(ctx) {
  const t = horloge(ctx);
  const a = ctx.db.prepare("DELETE FROM tasks WHERE status IN ('done', 'cancelled') AND finished_at < ?").run(iso(t - GARDE_FINIES_J * 86400e3)).changes;
  const b = ctx.db.prepare("DELETE FROM tasks WHERE status = 'failed' AND finished_at < ?").run(iso(t - GARDE_ECHECS_J * 86400e3)).changes;
  const c = ctx.db.prepare('DELETE FROM durable_state WHERE expires_at IS NOT NULL AND expires_at < ?').run(iso(t)).changes;
  return { taches: a + b, etats: c };
}

/**
 * État pour le bilan de santé : tâches en attente, en retard (plus de 15 min), abandonnées depuis 24 h, verrou.
 * @param {Ctx} ctx
 */
export function etatTaches(ctx) {
  const t = horloge(ctx);
  const n = (sql, ...p) => ctx.db.prepare(sql).get(...p).n;
  const lock = ctx.db.prepare('SELECT holder, acquired_at AS acquiredAt, expires_at AS expiresAt FROM task_lock WHERE name = ?').get(LOCK) || null;
  return {
    pending: n("SELECT COUNT(*) n FROM tasks WHERE status IN ('pending', 'running')"),
    late: n("SELECT COUNT(*) n FROM tasks WHERE status = 'pending' AND run_at < ?", iso(t - 15 * 60_000)),
    failed24h: n("SELECT COUNT(*) n FROM tasks WHERE status = 'failed' AND finished_at > ?", iso(t - 86400e3)),
    lock: lock && lock.expiresAt > iso(t) ? { ...lock, here: lock.holder === ctx.taches?.holder } : null,
  };
}

// ---------------------------------------------------------------- état durable (clé → valeur)

/** Lit une valeur durable (null si absente ou échue). */
export function lireEtat(ctx, scope, key) {
  const r = ctx.db.prepare('SELECT value, expires_at FROM durable_state WHERE scope = ? AND key = ?').get(String(scope), String(key));
  if (!r || (r.expires_at && r.expires_at < iso(horloge(ctx)))) return null;
  try { return JSON.parse(r.value); } catch { return null; }
}
/** Écrit une valeur durable ; `expiresAt` (ISO ou ms) facultatif. */
export function ecrireEtat(ctx, scope, key, value, { expiresAt = null } = {}) {
  const exp = expiresAt == null ? null : iso(typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt));
  ctx.db.prepare(`INSERT INTO durable_state (scope, key, value, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at, updated_at = excluded.updated_at`)
    .run(String(scope), String(key), JSON.stringify(value ?? null), exp, iso(horloge(ctx)));
}
/** Efface une valeur durable. */
export function effacerEtat(ctx, scope, key) {
  ctx.db.prepare('DELETE FROM durable_state WHERE scope = ? AND key = ?').run(String(scope), String(key));
}
