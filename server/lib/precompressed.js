// Client assemblé (2.7, chantier T2) : versions précompressées servies selon Accept-Encoding, et en-têtes de cache.
// scripts/build.mjs écrit à côté de chaque fichier du client (app.js, app.css, dist/chunks/*.js, index.html, dictionnaires)
// sa version Brotli (.br, qualité 11) et gzip (.gz, niveau 9). Une variante n'est servie que si elle est au moins aussi
// récente que le fichier (un assemblage rapide --dev les retire ; une variante oubliée ne peut pas servir un ancien code).
// Caddy laisse passer une réponse déjà compressée (Content-Encoding) et compresse le reste à la volée.
// Cache : un fichier à empreinte (dist/chunks : même nom = même contenu) est gardé un an sans revalidation (immutable) ;
// les autres (app.js, app.css, index.html, dictionnaires) sont revalidés à chaque chargement (ETag → 304 sans corps).
import fs from 'node:fs';
import path from 'node:path';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
export const REVALIDATE = 'no-cache';

/** Le client accepte-t-il ce codage ? (Accept-Encoding, q=0 refuse ; « * » vaut pour les autres) */
export function accepts(accept, name) {
  const ok = new Map();
  for (const part of String(accept || '').toLowerCase().split(',')) {
    const [n, ...params] = part.trim().split(';');
    if (!n) continue;
    const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)).find(Boolean);
    ok.set(n.trim(), q ? Number(q[1]) : 1);
  }
  return ok.has(name) ? ok.get(name) > 0 : ok.has('*') && ok.get('*') > 0;
}

/** Codage choisi d'après Accept-Encoding : 'br', puis 'gzip', sinon null. */
export function pickEncoding(accept = '') {
  if (accepts(accept, 'br')) return 'br';
  if (accepts(accept, 'gzip')) return 'gzip';
  return null;
}

/** Variante précompressée utilisable pour ce fichier : { file, encoding } (le fichier lui-même si aucune). */
export function variantOf(file, accept) {
  const order = [['br', '.br'], ['gzip', '.gz']].filter(([enc]) => accepts(accept, enc));
  if (!order.length) return { file, encoding: null };
  let base;
  try { base = fs.statSync(file); } catch { return { file, encoding: null }; }
  for (const [encoding, ext] of order) {
    try {
      const st = fs.statSync(file + ext);
      if (st.isFile() && st.mtimeMs >= base.mtimeMs) return { file: file + ext, encoding };
    } catch { /* pas de variante */ }
  }
  return { file, encoding: null };
}

/**
 * Envoie un fichier du client (variante précompressée si possible). cache : en-tête Cache-Control. Appelle next() si le
 * fichier n'existe pas (la suite décide : 404, ou web/index.html à défaut de dist/index.html).
 */
export function sendClientFile(req, res, next, file, cache) {
  let st;
  try { st = fs.statSync(file); } catch { return next(); }
  if (!st.isFile()) return next();
  const { file: sent, encoding } = variantOf(file, req.get('accept-encoding'));
  res.type(path.extname(file));
  res.set('Cache-Control', cache);
  res.vary('Accept-Encoding');
  if (encoding) res.set('Content-Encoding', encoding);
  res.sendFile(sent, { etag: true, lastModified: true, cacheControl: false, dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) next(err.status === 404 ? undefined : err);
  });
}

/** Intergiciel du dossier du client assemblé (monté sur /dist) : GET et HEAD seulement, rien hors du dossier. */
export function serveDist(dir) {
  const root = path.resolve(dir);
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let rel;
    try { rel = decodeURIComponent(req.path); } catch { return res.status(400).end(); }
    const file = path.resolve(root, `.${path.posix.normalize(`/${rel}`)}`);
    if (!file.startsWith(root + path.sep) || /(^|[\\/])\./.test(path.relative(root, file)) || /\.(br|gz)$/.test(file)) return next();
    const hashed = path.relative(root, file).split(path.sep)[0] === 'chunks';
    return sendClientFile(req, res, next, file, hashed ? IMMUTABLE : REVALIDATE);
  };
}
