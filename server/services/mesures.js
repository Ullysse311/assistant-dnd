// Supervision détaillée (3.2, lot 8, SV3) et historique du tableau de bord du serveur (AD1).
//  - Mesures internes, en mémoire du processus : temps de réponse de chaque route de l'API (histogramme à tranches
//    fixes : percentiles p50, p95, p99 sans garder chaque mesure), réponses en erreur (5xx), fenêtre glissante des 60
//    dernières minutes (alerte « lenteur »), connexions temps réel, comptes connectés, sessions en cours, mémoire,
//    file des tâches, taille de la base, place disque. Clé d'une route = méthode + motif Express (« GET
//    /campaigns/:cid/entries ») : jamais un identifiant, jamais un paramètre, jamais un contenu.
//  - Exposées au tableau de bord de l'administrateur (GET /api/admin/metrics) et au format Prometheus (GET /api/metrics)
//    seulement en local (boucle locale sans mandataire), à un administrateur connecté ou au jeton d'API personnel d'un
//    administrateur (« jeton d'administration ») : rien ne part vers un outil de mesure extérieur.
//  - Historique : la tâche durable « mesures.jour » (toutes les 5 minutes) ajoute à la ligne du jour (table server_days,
//    migration 027) ce qui a été mesuré depuis son dernier passage : requêtes, erreurs, histogramme des temps de réponse
//    (d'où les percentiles du jour, justes même après un redémarrage), maximums vus, tailles. 400 jours gardés.
import fs from 'node:fs';
import { definirTache, recurrente, etatTaches } from '../lib/taches.js';
import { purgerUsage } from './usage.js';
import { purgerAudit } from './journal-admin.js';

/** Bornes hautes des tranches de l'histogramme des temps de réponse (millisecondes) ; la dernière tranche est ouverte. */
export const BORNES_MS = [5, 10, 25, 50, 100, 200, 400, 800, 1600, 3200, 6400];
/** Nombre de routes différentes suivies (au-delà : regroupées sous « (autres) »). */
export const MAX_ROUTES = 400;
/** Fenêtre glissante gardée minute par minute (minutes). */
export const FENETRE_MIN = 60;
/** Alerte « lenteur » : p95 des 15 dernières minutes au-delà de ce seuil, avec au moins MIN_LENTEUR requêtes. */
export const SEUIL_LENTEUR_MS = 1000;
export const MIN_LENTEUR = 30;
export const JOURS_GARDES = 400;

const fileSize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
const horloge = (ctx) => (typeof ctx?.horloge === 'function' ? Number(ctx.horloge()) : Date.now());
const jourDe = (ms) => new Date(ms).toISOString().slice(0, 10);
const arrondi = (x) => (x == null ? null : Math.round(x * 10) / 10);

// ---------------------------------------------------------------- histogramme (logique pure)

/** @typedef {{ n: number, sum: number, max: number, b: number[] }} Histo */

/** @returns {Histo} */
export function histoNeuf() { return { n: 0, sum: 0, max: 0, b: new Array(BORNES_MS.length + 1).fill(0) }; }

/** Ajoute une mesure (millisecondes). @param {Histo} h @param {number} ms */
export function ajouter(h, ms) {
  const v = Math.max(0, Number(ms) || 0);
  h.n++; h.sum += v; if (v > h.max) h.max = v;
  let i = 0;
  while (i < BORNES_MS.length && v > BORNES_MS[i]) i++;
  h.b[i]++;
}

/** Somme de deux histogrammes (nouveau). @param {Histo} a @param {Histo} b @returns {Histo} */
export function fusionner(a, b) {
  const out = histoNeuf();
  for (const h of [a, b]) {
    if (!h) continue;
    out.n += h.n || 0; out.sum += h.sum || 0; out.max = Math.max(out.max, h.max || 0);
    for (let i = 0; i < out.b.length; i++) out.b[i] += Number(h.b?.[i]) || 0;
  }
  return out;
}

/**
 * Percentile d'un histogramme (q entre 0 et 1), interpolé dans sa tranche, jamais au-dessus du maximum vu ; null si vide.
 * @param {Histo} h @param {number} q
 */
export function percentile(h, q) {
  if (!h?.n) return null;
  const rang = Math.min(1, Math.max(0, q)) * h.n;
  let cumul = 0;
  for (let i = 0; i < h.b.length; i++) {
    const c = h.b[i];
    if (!c) continue;
    if (cumul + c >= rang) {
      const bas = i === 0 ? 0 : BORNES_MS[i - 1];
      const haut = i < BORNES_MS.length ? BORNES_MS[i] : Math.max(h.max, bas);
      return arrondi(Math.min(h.max, bas + (haut - bas) * ((rang - cumul) / c)));
    }
    cumul += c;
  }
  return arrondi(h.max);
}

/** Histogramme relu depuis la base (JSON) ; tolère une valeur abîmée. @returns {Histo} */
export function histoDe(json) {
  try {
    const o = typeof json === 'string' ? JSON.parse(json) : json;
    if (!o || !Array.isArray(o.b)) return histoNeuf();
    return fusionner(histoNeuf(), { n: Number(o.n) || 0, sum: Number(o.sum) || 0, max: Number(o.max) || 0, b: o.b });
  } catch { return histoNeuf(); }
}

// ---------------------------------------------------------------- état du processus

/** @param {any} ctx */
export function etatMesures(ctx) {
  if (!ctx.mesures) {
    ctx.mesures = {
      depuis: new Date(horloge(ctx)).toISOString(),
      routes: new Map(), global: histoNeuf(), erreurs: 0,
      minutes: new Map(),
      // depuis le dernier passage de « mesures.jour » (ajouté à la ligne du jour, puis remis à zéro)
      delta: { h: histoNeuf(), erreurs: 0 },
    };
  }
  return ctx.mesures;
}

/**
 * Note une réponse de l'API. cle : « MÉTHODE /motif » ; status : code HTTP.
 * @param {any} ctx @param {string} cle @param {number} ms @param {number} status
 */
export function noterRequete(ctx, cle, ms, status) {
  const m = etatMesures(ctx);
  let k = String(cle || '(autres)').slice(0, 120);
  if (!m.routes.has(k) && m.routes.size >= MAX_ROUTES) k = '(autres)';
  let r = m.routes.get(k);
  if (!r) { r = { h: histoNeuf(), erreurs: 0 }; m.routes.set(k, r); }
  const err = status >= 500;
  ajouter(r.h, ms); ajouter(m.global, ms); ajouter(m.delta.h, ms);
  if (err) { r.erreurs++; m.erreurs++; m.delta.erreurs++; }
  const minute = Math.floor(horloge(ctx) / 60_000);
  let w = m.minutes.get(minute);
  if (!w) {
    w = { h: histoNeuf(), erreurs: 0 };
    m.minutes.set(minute, w);
    for (const x of m.minutes.keys()) if (x <= minute - FENETRE_MIN) m.minutes.delete(x);
  }
  ajouter(w.h, ms);
  if (err) w.erreurs++;
}

/** Motif de la route d'une requête Express (sans identifiant). @param {any} req */
export function cleRoute(req) {
  const p = req.route?.path;
  const motif = Array.isArray(p) ? p.join('|') : typeof p === 'string' ? p : null;
  return `${req.method} ${motif ? `${req.baseUrl && req.baseUrl !== '/api' ? req.baseUrl.replace(/^\/api/, '') : ''}${motif}` : '(autres)'}`;
}

/**
 * Intergiciel de mesure de l'API : temps jusqu'à la fin de la réponse ; les flux temps réel (text/event-stream, ouverts
 * pendant des heures) ne sont pas comptés.
 * @param {any} ctx
 */
export function mesurerRequetes(ctx) {
  etatMesures(ctx);
  return (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      try {
        if (String(res.getHeader('content-type') || '').startsWith('text/event-stream')) return;
        noterRequete(ctx, cleRoute(req), Number(process.hrtime.bigint() - t0) / 1e6, res.statusCode);
      } catch { /* la mesure ne gêne jamais la réponse */ }
    });
    next();
  };
}

/** Histogramme des `min` dernières minutes. @param {any} ctx @param {number} [min] */
export function recentes(ctx, min = 15) {
  const m = etatMesures(ctx);
  const minute = Math.floor(horloge(ctx) / 60_000);
  let h = histoNeuf(); let erreurs = 0;
  for (const [x, w] of m.minutes) if (x > minute - min) { h = fusionner(h, w.h); erreurs += w.erreurs; }
  return { min, n: h.n, p50: percentile(h, 0.5), p95: percentile(h, 0.95), erreurs };
}

/** Connexions temps réel, comptes connectés en direct, campagnes ouvertes, sessions en cours. @param {any} ctx */
export function enDirect(ctx) {
  const st = ctx.hub?.stats ? ctx.hub.stats() : { connections: ctx.hub?.count?.() || 0, users: 0, campaigns: 0 };
  let sessions = 0;
  try { sessions = ctx.db.prepare("SELECT COUNT(*) n FROM entries WHERE type = 'session' AND deleted_at IS NULL AND data_status = 'live'").get().n; } catch { /* */ }
  return { connections: st.connections, users: st.users, campaigns: st.campaigns, sessions };
}

/** Place disque du dossier des données. @param {any} cfg */
export function disque(cfg) {
  try {
    const st = fs.statfsSync(cfg.dataDir);
    const free = st.bavail * st.bsize, total = st.blocks * st.bsize;
    return { free, total, usedPct: total ? Math.round(((total - free) / total) * 100) : 0 };
  } catch { return { free: null, total: null, usedPct: null }; }
}

/**
 * Instantané pour le tableau de bord (AD1) : en direct, temps de réponse (depuis le démarrage et 15 dernières minutes),
 * routes les plus lentes et les plus demandées, mémoire, tâches, base, disque.
 * @param {any} ctx
 */
export function instantane(ctx) {
  const m = etatMesures(ctx);
  const cfg = ctx.config;
  const routes = [...m.routes].map(([route, r]) => ({ route, n: r.h.n, p50: percentile(r.h, 0.5), p95: percentile(r.h, 0.95), p99: percentile(r.h, 0.99), max: arrondi(r.h.max), erreurs: r.erreurs }));
  let taches = null;
  try { const t = etatTaches(ctx); taches = { pending: t.pending, late: t.late, failed24h: t.failed24h }; } catch { /* */ }
  const mem = process.memoryUsage();
  return {
    at: new Date(horloge(ctx)).toISOString(),
    depuis: m.depuis,
    uptimeSec: Math.round(process.uptime()),
    live: enDirect(ctx),
    http: { n: m.global.n, p50: percentile(m.global, 0.5), p95: percentile(m.global, 0.95), p99: percentile(m.global, 0.99), erreurs: m.erreurs, recent: recentes(ctx, 15) },
    lentes: routes.filter((r) => r.n >= 5).sort((a, b) => (b.p95 ?? 0) - (a.p95 ?? 0)).slice(0, 8),
    frequentes: [...routes].sort((a, b) => b.n - a.n).slice(0, 8),
    memoire: { rss: mem.rss, heapUsed: mem.heapUsed },
    taches,
    base: { bytes: fileSize(cfg.dbFile), wal: fileSize(`${cfg.dbFile}-wal`) },
    disque: disque(cfg),
  };
}

// ---------------------------------------------------------------- historique (server_days)

/**
 * Ajoute à la ligne du jour ce qui a été mesuré depuis le dernier passage, puis remet le delta à zéro ; une fois par jour,
 * oublie les lignes de plus de JOURS_GARDES jours. Rend la ligne du jour.
 * @param {any} ctx
 */
export function enregistrerJour(ctx) {
  const m = etatMesures(ctx);
  const t = horloge(ctx);
  const day = jourDe(t);
  const row = ctx.db.prepare('SELECT * FROM server_days WHERE day = ?').get(day);
  const h = fusionner(histoDe(row?.buckets), m.delta.h);
  const live = enDirect(ctx);
  const d = disque(ctx.config);
  const out = {
    day, requests: (row?.requests || 0) + m.delta.h.n, errors: (row?.errors || 0) + m.delta.erreurs, buckets: JSON.stringify(h),
    p50_ms: percentile(h, 0.5), p95_ms: percentile(h, 0.95),
    live_max: Math.max(row?.live_max || 0, live.connections || 0), users_max: Math.max(row?.users_max || 0, live.users || 0), sessions_max: Math.max(row?.sessions_max || 0, live.sessions || 0),
    db_bytes: fileSize(ctx.config.dbFile) + fileSize(`${ctx.config.dbFile}-wal`), disk_free: d.free, disk_total: d.total, mem_rss: process.memoryUsage().rss,
    updated_at: new Date(t).toISOString(),
  };
  ctx.db.prepare(`INSERT INTO server_days (day, requests, errors, buckets, p50_ms, p95_ms, live_max, users_max, sessions_max, db_bytes, disk_free, disk_total, mem_rss, updated_at)
    VALUES (@day, @requests, @errors, @buckets, @p50_ms, @p95_ms, @live_max, @users_max, @sessions_max, @db_bytes, @disk_free, @disk_total, @mem_rss, @updated_at)
    ON CONFLICT(day) DO UPDATE SET requests = excluded.requests, errors = excluded.errors, buckets = excluded.buckets, p50_ms = excluded.p50_ms, p95_ms = excluded.p95_ms,
      live_max = excluded.live_max, users_max = excluded.users_max, sessions_max = excluded.sessions_max, db_bytes = excluded.db_bytes, disk_free = excluded.disk_free,
      disk_total = excluded.disk_total, mem_rss = excluded.mem_rss, updated_at = excluded.updated_at`).run(out);
  m.delta = { h: histoNeuf(), erreurs: 0 };
  // une fois par jour : historique, mesures d'usage (400 jours) et journal d'audit (durée réglée par l'administrateur)
  if (m.purgeJour !== day) {
    m.purgeJour = day;
    ctx.db.prepare('DELETE FROM server_days WHERE day < ?').run(jourDe(t - JOURS_GARDES * 86400e3));
    try { purgerUsage(ctx); } catch (e) { ctx.log?.warn?.('mesures', `mesures d’usage : ${e?.message}`); }
    try { purgerAudit(ctx); } catch (e) { ctx.log?.warn?.('mesures', `journal d’audit : ${e?.message}`); }
  }
  return out;
}

/**
 * Série des `days` derniers jours (le jour même compris), un point par jour, null quand rien n'a été mesuré ce jour-là.
 * Logique pure (testée). rows : lignes de server_days.
 * @param {any[]} rows @param {number} days @param {string} today AAAA-MM-JJ
 */
export function serieJours(rows, days, today) {
  const by = new Map((rows || []).map((r) => [r.day, r]));
  const t0 = Date.parse(`${today}T00:00:00Z`);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = jourDe(t0 - i * 86400e3);
    const r = by.get(day);
    out.push(r ? {
      day, requests: r.requests, errors: r.errors, p50: r.p50_ms, p95: r.p95_ms, live: r.live_max, users: r.users_max, sessions: r.sessions_max,
      db: r.db_bytes, diskFree: r.disk_free, diskTotal: r.disk_total, mem: r.mem_rss,
    } : { day, requests: null, errors: null, p50: null, p95: null, live: null, users: null, sessions: null, db: null, diskFree: null, diskTotal: null, mem: null });
  }
  return out;
}

/** Historique pour le tableau de bord : les `days` derniers jours (7 à 90). @param {any} ctx @param {number} [days] */
export function historique(ctx, days = 30) {
  const n = Math.min(90, Math.max(7, Math.round(Number(days) || 30)));
  const today = jourDe(horloge(ctx));
  const rows = ctx.db.prepare('SELECT * FROM server_days WHERE day > ? ORDER BY day').all(jourDe(Date.parse(`${today}T00:00:00Z`) - n * 86400e3));
  return { days: n, today, items: serieJours(rows, n, today) };
}

// ---------------------------------------------------------------- Prometheus

/** Valeur d'étiquette Prometheus échappée (barre oblique inverse, guillemet, saut de ligne). @param {string} v */
export const etiquette = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

/**
 * Mesures au format texte de Prometheus (version 0.0.4). Aucun identifiant ni contenu : routes par motif seulement.
 * @param {any} ctx
 */
export function prometheus(ctx) {
  const m = etatMesures(ctx);
  const s = instantane(ctx);
  const L = [];
  const g = (nom, aide, type, lignes) => { L.push(`# HELP ${nom} ${aide}`, `# TYPE ${nom} ${type}`, ...lignes); };
  g('grimoire_info', 'Version du Grimoire en service.', 'gauge', [`grimoire_info{version="${etiquette(ctx.version || '')}"} 1`]);
  const hist = [];
  for (const [route, r] of m.routes) {
    const lab = `route="${etiquette(route)}"`;
    let cumul = 0;
    BORNES_MS.forEach((b, i) => { cumul += r.h.b[i]; hist.push(`grimoire_http_request_duration_seconds_bucket{${lab},le="${b / 1000}"} ${cumul}`); });
    hist.push(`grimoire_http_request_duration_seconds_bucket{${lab},le="+Inf"} ${r.h.n}`);
    hist.push(`grimoire_http_request_duration_seconds_sum{${lab}} ${(r.h.sum / 1000).toFixed(6)}`);
    hist.push(`grimoire_http_request_duration_seconds_count{${lab}} ${r.h.n}`);
  }
  g('grimoire_http_request_duration_seconds', 'Temps de réponse de l’API par route (motif, sans identifiant).', 'histogram', hist);
  g('grimoire_http_errors_total', 'Réponses en erreur du serveur (5xx) par route.', 'counter', [...m.routes].map(([route, r]) => `grimoire_http_errors_total{route="${etiquette(route)}"} ${r.erreurs}`));
  g('grimoire_sse_connections', 'Connexions temps réel ouvertes.', 'gauge', [`grimoire_sse_connections ${s.live.connections || 0}`]);
  g('grimoire_live_users', 'Comptes connectés en direct (au moins un flux temps réel).', 'gauge', [`grimoire_live_users ${s.live.users || 0}`]);
  g('grimoire_live_sessions', 'Sessions en cours.', 'gauge', [`grimoire_live_sessions ${s.live.sessions || 0}`]);
  g('grimoire_process_resident_memory_bytes', 'Mémoire du processus.', 'gauge', [`grimoire_process_resident_memory_bytes ${s.memoire.rss}`]);
  g('grimoire_process_uptime_seconds', 'Durée depuis le démarrage.', 'gauge', [`grimoire_process_uptime_seconds ${s.uptimeSec}`]);
  if (s.taches) {
    g('grimoire_tasks_pending', 'Tâches planifiées en attente ou en cours.', 'gauge', [`grimoire_tasks_pending ${s.taches.pending}`]);
    g('grimoire_tasks_late', 'Tâches en retard de plus de 15 minutes.', 'gauge', [`grimoire_tasks_late ${s.taches.late}`]);
    g('grimoire_tasks_failed_24h', 'Tâches abandonnées depuis 24 h.', 'gauge', [`grimoire_tasks_failed_24h ${s.taches.failed24h}`]);
  }
  g('grimoire_db_size_bytes', 'Taille de la base (avec son journal WAL).', 'gauge', [`grimoire_db_size_bytes ${s.base.bytes + s.base.wal}`]);
  if (s.disque.free != null) {
    g('grimoire_disk_free_bytes', 'Place libre du disque des données.', 'gauge', [`grimoire_disk_free_bytes ${s.disque.free}`]);
    g('grimoire_disk_total_bytes', 'Taille du disque des données.', 'gauge', [`grimoire_disk_total_bytes ${s.disque.total}`]);
  }
  return `${L.join('\n')}\n`;
}

// ---------------------------------------------------------------- accès « en local »

const BOUCLE = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/**
 * La requête arrive-t-elle directement de la boucle locale, sans mandataire ? (Caddy ajoute toujours X-Forwarded-For :
 * une requête venue d'Internet n'est donc jamais « locale », même quand Caddy tourne sur la même machine.)
 * @param {any} req
 */
export function estLocal(req) {
  const ip = String(req.socket?.remoteAddress || '');
  return BOUCLE.has(ip) && !req.get('x-forwarded-for') && !req.get('forwarded') && !req.get('x-real-ip');
}

// ---------------------------------------------------------------- tâche durable

definirTache('mesures.jour', { horsTransaction: true, run(ctx) { enregistrerJour(ctx); } });

/** Met en place la tâche récurrente de l'historique (server/index.js). @param {any} ctx */
export function planifierMesures(ctx) {
  recurrente(ctx, 'mesures.jour', 5 * 60, { premierDansSec: 120 });
}
