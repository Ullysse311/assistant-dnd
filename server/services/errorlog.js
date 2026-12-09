// Journal des erreurs (2.2.1, lot « Serveur serein ») : erreurs internes du serveur (réponses 500) et erreurs du
// navigateur signalées par l'appli, regroupées par empreinte (même source, même message, même endroit), avec un compteur.
// Lu par les administrateurs (Réglages → Administration → Journal des erreurs) ; le bilan de santé le surveille
// (point « errors ») et les alertes automatiques (services/alerts.js) préviennent les administrateurs.
// Aucune donnée de jeu n'y entre : message et pile tronqués, endroit sans identifiant, version, navigateur.
import { newId, now, sha256 } from '../lib/ids.js';
import { noterErreur } from './usage.js'; // 3.2 (lot 8, AD9) : erreurs par version, agrégées par jour

export const KEEP_DAYS = 30;
export const MAX_ROWS = 500;
// signalements du navigateur : par compte, et pour tout le serveur (une boucle d'erreurs ne remplit pas la base)
const PER_USER = { n: 30, ms: 10 * 60_000 };
const GLOBAL = { n: 300, ms: 60 * 60_000 };

// eslint-disable-next-line no-control-regex
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, n);

/**
 * Endroit sans identifiant ni paramètre : « /api/campaigns/Ab3…/entries/Xy9… » → « /api/campaigns/:id/entries/:id »,
 * « #/c/Ab3…/wiki/Xy9…?q=… » → « #/c/:id/wiki/:id ». Un segment est un identifiant s'il est long (16 caractères et plus)
 * ou s'il mêle chiffres ou majuscules sur 10 caractères et plus (les noms d'écran et de route sont en minuscules).
 */
export function normalizePlace(p) {
  const [path] = String(p || '').split(/[?#](?!\/)/);
  const s = path.split('/').map((seg) => {
    if (/^\d+$/.test(seg)) return ':n';
    if (/^[A-Za-z0-9_-]{16,}$/.test(seg) || (/^[A-Za-z0-9_-]{10,}$/.test(seg) && /[A-Z0-9]/.test(seg))) return ':id';
    if (seg.length > 40) return ':x';
    return seg;
  }).join('/');
  return clip(s, 200);
}

/** Pile lisible et sans adresse du site : « https://exemple.fr/dist/app.js:1:234 » → « /dist/app.js:1:234 ». */
export function cleanStack(stack, root = '') {
  let s = String(stack || '');
  s = s.replace(/\bhttps?:\/\/[^/\s)]+(?=\/)/g, '');
  if (root) s = s.split(root).join('.');
  return clip(s, 4000);
}
const firstFrame = (stack) => (String(stack).split('\n').find((l) => /\bat\b|@/.test(l)) || '').trim().replace(/:\d+(?=\)?$)/, '');

/**
 * Enregistre une erreur (ou une occurrence de plus d'une erreur connue). e : { source: 'server'|'client', message,
 * stack?, place?, version?, ua?, userId? }. Ne lève jamais : un journal en panne ne doit pas casser une réponse.
 */
export function record(ctx, e = {}) {
  try {
    const source = e.source === 'client' ? 'client' : 'server';
    const message = clip(e.message, 500).trim() || '(?)';
    const place = normalizePlace(e.place);
    const stack = cleanStack(e.stack, ctx.config?.root) || null;
    const fingerprint = sha256(`${source}\n${message.replace(/\d+/g, '#')}\n${place}\n${firstFrame(stack || '')}`).slice(0, 32);
    const t = now();
    const version = clip(e.version || ctx.version || '', 40) || null;
    const ua = clip(e.ua, 300) || null;
    const userId = e.userId ? String(e.userId).slice(0, 40) : null;
    noterErreur(ctx, source, version, userId);
    const hit = ctx.db.prepare('SELECT id FROM error_log WHERE fingerprint = ?').get(fingerprint);
    if (hit) {
      ctx.db.prepare('UPDATE error_log SET count = count + 1, last_at = ?, seen_at = NULL, stack = COALESCE(?, stack), version = COALESCE(?, version), ua = COALESCE(?, ua), user_id = COALESCE(?, user_id) WHERE id = ?')
        .run(t, stack, version, ua, userId, hit.id);
      return hit.id;
    }
    const id = newId();
    ctx.db.prepare('INSERT INTO error_log (id, fingerprint, source, message, stack, place, version, ua, user_id, count, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
      .run(id, fingerprint, source, message, stack, place || null, version, ua, userId, t, t);
    trim(ctx);
    return id;
  } catch (err) {
    ctx.log?.warn?.('journal des erreurs', err?.message);
    return null;
  }
}

/** Retire les erreurs plus vieilles que KEEP_DAYS et garde au plus MAX_ROWS lignes (les plus récentes). */
export function trim(ctx) {
  const limit = new Date(Date.now() - KEEP_DAYS * 86400e3).toISOString();
  ctx.db.prepare('DELETE FROM error_log WHERE last_at < ?').run(limit);
  ctx.db.prepare('DELETE FROM error_log WHERE id NOT IN (SELECT id FROM error_log ORDER BY last_at DESC LIMIT ?)').run(MAX_ROWS);
}

/** Erreurs du journal, les plus récentes d'abord (administrateurs). */
export function list(ctx, { limit = 100 } = {}) {
  const n = Math.max(1, Math.min(MAX_ROWS, Number(limit) || 100));
  const items = ctx.db.prepare(`SELECT e.id, e.source, e.message, e.stack, e.place, e.version, e.ua, e.count, e.first_at AS firstAt, e.last_at AS lastAt,
      e.seen_at AS seenAt, u.display_name AS userName FROM error_log e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.last_at DESC LIMIT ?`).all(n);
  return { items, ...summary(ctx) };
}

/** Nombre d'erreurs non vues apparues ou revenues depuis 24 h (fresh), et non vues en tout (unseen). */
export function summary(ctx) {
  const since = new Date(Date.now() - 86400e3).toISOString();
  const r = ctx.db.prepare('SELECT COUNT(*) n, COALESCE(SUM(count), 0) c FROM error_log WHERE seen_at IS NULL AND last_at > ?').get(since);
  const unseen = ctx.db.prepare('SELECT COUNT(*) n FROM error_log WHERE seen_at IS NULL').get().n;
  return { fresh: r.n, freshCount: r.c, unseen };
}

/** Marque des erreurs comme vues (ids, ou 'all'). */
export function markSeen(ctx, ids) {
  const t = now();
  if (ids === 'all') return { ok: true, n: ctx.db.prepare('UPDATE error_log SET seen_at = ? WHERE seen_at IS NULL').run(t).changes };
  let n = 0;
  for (const id of [].concat(ids || []).slice(0, MAX_ROWS)) n += ctx.db.prepare('UPDATE error_log SET seen_at = ? WHERE id = ? AND seen_at IS NULL').run(t, String(id)).changes;
  return { ok: true, n };
}

/** Limiteur des signalements du navigateur (en mémoire) : rend false au-delà du plafond. */
export function clientLimiter() {
  const users = new Map();
  let global = [];
  return (userId, at = Date.now()) => {
    global = global.filter((x) => at - x < GLOBAL.ms);
    const mine = (users.get(userId) || []).filter((x) => at - x < PER_USER.ms);
    if (mine.length >= PER_USER.n || global.length >= GLOBAL.n) { users.set(userId, mine); return false; }
    mine.push(at); global.push(at);
    users.set(userId, mine);
    if (users.size > 1000) for (const [k, v] of users) if (!v.some((x) => at - x < PER_USER.ms)) users.delete(k);
    return true;
  };
}
