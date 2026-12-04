// Écriture d'une archive .tar.gz (format ustar) sans dépendance, en flux : les fichiers sont lus par morceaux, jamais
// chargés en entier. Sert aux sauvegardes faites depuis l'appli (services/backups.js), au même format que les archives
// de deploy/backup.sh : `tar --extract --gzip` (deploy/restore.sh) les lit telles quelles.
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

const BLOCK = 512;
const octal = (n, len) => `${Math.max(0, Math.floor(Number(n) || 0)).toString(8).padStart(len - 1, '0')}\0`;

/** En-tête ustar d'une entrée : nom (≤ 255 octets, coupé en préfixe/nom sur un « / »), droits, taille, date, type. */
export function tarHeader({ name, size = 0, mode = 0o644, mtime = new Date(), type = '0' }) {
  const h = Buffer.alloc(BLOCK, 0);
  let full = Buffer.from(String(name), 'utf8');
  let prefix = Buffer.alloc(0);
  if (full.length > 100) {
    const s = String(name);
    // coupure au dernier « / » qui laisse un nom ≤ 100 octets et un préfixe ≤ 155 octets
    let cut = -1;
    for (let i = s.length - 1; i > 0; i--) {
      if (s[i] !== '/') continue;
      const p = Buffer.byteLength(s.slice(0, i)), n = Buffer.byteLength(s.slice(i + 1));
      if (p <= 155 && n <= 100 && n > 0) { cut = i; break; }
    }
    if (cut < 0) throw new Error(`Nom trop long pour l'archive : ${s}`);
    prefix = Buffer.from(s.slice(0, cut), 'utf8');
    full = Buffer.from(s.slice(cut + 1), 'utf8');
  }
  full.copy(h, 0);
  h.write(octal(mode & 0o7777, 8), 100, 'ascii');
  h.write(octal(0, 8), 108, 'ascii');
  h.write(octal(0, 8), 116, 'ascii');
  h.write(octal(size, 12), 124, 'ascii');
  h.write(octal(Math.floor(mtime.getTime() / 1000), 12), 136, 'ascii');
  h.write('        ', 148, 'ascii'); // somme de contrôle : calculée avec des espaces à sa place
  h.write(type, 156, 'ascii');
  h.write('ustar\0', 257, 'ascii');
  h.write('00', 263, 'ascii');
  prefix.copy(h, 345);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return h;
}

/** Contenu d'un fichier, exactement `size` octets (complété par des zéros s'il a raccourci entre-temps), puis le bourrage. */
async function* fileBody(file, size) {
  const fh = await fs.promises.open(file, 'r');
  try {
    let done = 0;
    const buf = Buffer.alloc(64 * 1024);
    while (done < size) {
      const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - done), done);
      if (!bytesRead) { yield Buffer.alloc(size - done, 0); done = size; break; }
      yield Buffer.from(buf.subarray(0, bytesRead));
      done += bytesRead;
    }
  } finally { await fh.close(); }
  const pad = (BLOCK - (size % BLOCK)) % BLOCK;
  if (pad) yield Buffer.alloc(pad, 0);
}

/**
 * Écrit `dest` (.tar.gz). entries : [{ name, file? (chemin à lire), data? (Buffer|string), dir?: true, mode? }].
 * Les fichiers disparus entre la liste et la lecture sont sautés. Renvoie { files, bytes }.
 */
export async function writeTarGz(dest, entries) {
  let files = 0;
  async function* gen() {
    for (const e of entries) {
      if (e.dir) { yield tarHeader({ name: e.name.endsWith('/') ? e.name : `${e.name}/`, mode: e.mode ?? 0o755, type: '5', mtime: e.mtime || new Date() }); continue; }
      if (e.file) {
        let st;
        try { st = await fs.promises.stat(e.file); } catch { continue; } // fichier retiré entre-temps
        if (!st.isFile()) continue;
        yield tarHeader({ name: e.name, size: st.size, mode: e.mode ?? (st.mode & 0o777), mtime: st.mtime });
        yield* fileBody(e.file, st.size);
      } else {
        const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data ?? ''), 'utf8');
        yield tarHeader({ name: e.name, size: data.length, mode: e.mode ?? 0o644, mtime: e.mtime || new Date() });
        yield data;
        const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
        if (pad) yield Buffer.alloc(pad, 0);
      }
      files++;
    }
    yield Buffer.alloc(BLOCK * 2, 0); // fin d'archive
  }
  await pipeline(Readable.from(gen()), zlib.createGzip({ level: 6 }), fs.createWriteStream(dest, { mode: 0o600 }));
  return { files, bytes: fs.statSync(dest).size };
}

/** Noms des entrées d'un .tar.gz (lecture complète en mémoire : réservé aux vérifications et aux tests). */
export function listTarGz(file) {
  const buf = zlib.gunzipSync(fs.readFileSync(file));
  const out = [];
  for (let off = 0; off + BLOCK <= buf.length;) {
    const h = buf.subarray(off, off + BLOCK);
    if (h.every((b) => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    const name = str(0, 100), prefix = str(345, 500);
    const size = parseInt(str(124, 136).trim() || '0', 8);
    out.push({ name: prefix ? `${prefix}/${name}` : name, size, type: str(156, 157) || '0' });
    off += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}
