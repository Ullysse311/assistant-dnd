// Journal des requêtes lentes (2.13, SV5) : mesure interne de chaque requête préparée (run, get, all), sans outil
// extérieur. Une requête qui dépasse le seuil (SLOW_QUERY_MS, 50 ms par défaut ; 0 coupe la mesure) est comptée par
// texte SQL (jamais les valeurs liées : elles restent hors du texte), et écrite au journal du serveur au plus une fois
// par heure et par requête (pas de bruit en production). SLOW_QUERY_SAMPLE (0 à 1, 1 par défaut) ne mesure qu'une part
// des exécutions. Le bilan de santé montre le compte et la plus lente (point « db-slow »).
import { performance } from 'node:perf_hooks';

const MAX_SQL = 100;          // requêtes différentes gardées (les moins fréquentes sortent d'abord)
const LOG_EVERY_MS = 3600e3;  // une ligne de journal par requête et par heure, au plus

/** Texte SQL d'une ligne, sans blancs en trop, coupé. */
export const sqlCourt = (sql, n = 200) => String(sql || '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Branche la mesure sur `db.prepare`. Rend l'état ({ actif, seuilMs, echantillon, total, requetes: Map }) lu par le
 * bilan de santé (`lentesResume`).
 * @param {any} db base better-sqlite3
 * @param {{ seuilMs?: number, echantillon?: number, log?: any, alea?: () => number }} [opts]
 */
export function surveillerLentes(db, { seuilMs = 50, echantillon = 1, log = null, alea = Math.random } = {}) {
  const etat = { actif: seuilMs > 0 && echantillon > 0, seuilMs, echantillon, total: 0, requetes: new Map() };
  if (!etat.actif || db.__lentes) return db.__lentes || etat;
  const noter = (sql, ms) => {
    etat.total++;
    const k = sqlCourt(sql);
    let r = etat.requetes.get(k);
    if (!r) {
      if (etat.requetes.size >= MAX_SQL) {
        let low = null;
        for (const [kk, v] of etat.requetes) if (!low || v.count < low[1].count) low = [kk, v];
        if (low) etat.requetes.delete(low[0]);
      }
      r = { sql: k, count: 0, maxMs: 0, totalMs: 0, lastAt: null, loggedAt: 0 };
      etat.requetes.set(k, r);
    }
    r.count++; r.totalMs += ms; r.maxMs = Math.max(r.maxMs, ms); r.lastAt = new Date().toISOString();
    if (Date.now() - r.loggedAt > LOG_EVERY_MS) {
      r.loggedAt = Date.now();
      log?.warn?.('base', `requête lente (${Math.round(ms)} ms, seuil ${seuilMs} ms) : ${sqlCourt(sql, 160)}`);
    }
  };
  const orig = db.prepare.bind(db);
  db.prepare = (sql, ...rest) => {
    const stmt = orig(sql, ...rest);
    for (const m of ['run', 'get', 'all']) {
      const f = stmt[m];
      if (typeof f !== 'function') continue;
      stmt[m] = function mesure(...args) {
        if (echantillon < 1 && alea() >= echantillon) return f.apply(this, args);
        const t0 = performance.now();
        try { return f.apply(this, args); } finally {
          const ms = performance.now() - t0;
          if (ms > seuilMs) noter(sql, ms);
        }
      };
    }
    return stmt;
  };
  db.__lentes = etat;
  return etat;
}

/** Résumé pour le bilan de santé : { actif, seuilMs, total, plusLente: { sql, maxMs, count } | null }. */
export function lentesResume(etat) {
  if (!etat) return { actif: false, seuilMs: 0, total: 0, plusLente: null, requetes: [] };
  const list = [...etat.requetes.values()].sort((a, b) => b.maxMs - a.maxMs);
  return {
    actif: !!etat.actif, seuilMs: etat.seuilMs, total: etat.total,
    plusLente: list[0] ? { sql: list[0].sql, maxMs: Math.round(list[0].maxMs), count: list[0].count } : null,
    requetes: list.slice(0, 10).map((r) => ({ sql: r.sql, count: r.count, maxMs: Math.round(r.maxMs), avgMs: Math.round(r.totalMs / r.count) })),
  };
}
