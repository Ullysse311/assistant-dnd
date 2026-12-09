// Chiffrement des copies de sauvegarde qui quittent le serveur (3.2, SV2) : AES-256-GCM par node:crypto, sans dépendance.
// La clé (32 octets) est créée et gardée par l'administrateur, sur son ordinateur (node scripts/serveur.mjs cle --creer) ;
// elle n'est jamais écrite dans une archive ni envoyée au serveur. Sans clé configurée, rien ne change (copies en clair).
//
// Format d'un fichier chiffré (suffixe .chiffre) :
//   « GDGC1\0 » (6 octets) | empreinte de la clé (8 octets : début du SHA-256 de la clé) | nonce (12 octets)
//   | données chiffrées | étiquette GCM (16 octets)
// L'en-tête (magie + empreinte) est authentifié avec les données (AAD) : un fichier modifié ou une autre clé sont refusés.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

export const MAGIE = Buffer.from('GDGC1\0', 'latin1');
export const SUFFIXE = '.chiffre';
const LG_EMPREINTE = 8;
const LG_NONCE = 12;
const LG_TAG = 16;
export const LG_ENTETE = MAGIE.length + LG_EMPREINTE + LG_NONCE;

/** Erreur de chiffrement lisible par l'administrateur (jamais la clé dans le message). */
export class ErreurChiffre extends Error {}

/** Nouvelle clé, en base64 (44 caractères). */
export const nouvelleCle = () => crypto.randomBytes(32).toString('base64');

/** Lit une clé (base64 ou hexadécimal, espaces et fins de ligne ignorés) ; 32 octets exigés. */
export function lireCle(texte) {
  const t = String(texte ?? '').replace(/\s+/g, '');
  let cle = null;
  if (/^[0-9a-f]{64}$/i.test(t)) cle = Buffer.from(t, 'hex');
  else if (/^[A-Za-z0-9+/]{43}=?$/.test(t)) cle = Buffer.from(t, 'base64');
  if (!cle || cle.length !== 32) throw new ErreurChiffre('Clé de chiffrement illisible : 32 octets attendus (base64 ou hexadécimal).');
  return cle;
}

/** Empreinte publique d'une clé (16 caractères hexadécimaux) : permet de savoir avec quelle clé une copie a été chiffrée. */
export const empreinteCle = (cle) => crypto.createHash('sha256').update(cle).digest().subarray(0, LG_EMPREINTE);
export const empreinteTexte = (cle) => empreinteCle(cle).toString('hex');

const entete = (cle, nonce) => Buffer.concat([MAGIE, empreinteCle(cle), nonce]);
export const estChiffre = (tampon) => tampon.length >= LG_ENTETE + LG_TAG && tampon.subarray(0, MAGIE.length).equals(MAGIE);

/** Chiffre un tampon (petits fichiers, tests). */
export function chiffrerTampon(clair, cle) {
  const nonce = crypto.randomBytes(LG_NONCE);
  const h = entete(cle, nonce);
  const c = crypto.createCipheriv('aes-256-gcm', cle, nonce);
  c.setAAD(h.subarray(0, MAGIE.length + LG_EMPREINTE));
  return Buffer.concat([h, c.update(clair), c.final(), c.getAuthTag()]);
}

function verifierEntete(h, cle) {
  if (!h.subarray(0, MAGIE.length).equals(MAGIE)) throw new ErreurChiffre('Ce fichier n’est pas une copie chiffrée du Grimoire.');
  if (!h.subarray(MAGIE.length, MAGIE.length + LG_EMPREINTE).equals(empreinteCle(cle))) {
    throw new ErreurChiffre(`Cette copie a été chiffrée avec une autre clé (empreinte ${h.subarray(MAGIE.length, MAGIE.length + LG_EMPREINTE).toString('hex')}, la tienne : ${empreinteTexte(cle)}).`);
  }
  return h.subarray(MAGIE.length + LG_EMPREINTE, LG_ENTETE);
}

/** Déchiffre un tampon ; lève ErreurChiffre si la clé n'est pas la bonne ou si le fichier a été modifié. */
export function dechiffrerTampon(chiffre, cle) {
  if (chiffre.length < LG_ENTETE + LG_TAG) throw new ErreurChiffre('Copie chiffrée tronquée.');
  const nonce = verifierEntete(chiffre.subarray(0, LG_ENTETE), cle);
  const d = crypto.createDecipheriv('aes-256-gcm', cle, nonce);
  d.setAAD(chiffre.subarray(0, MAGIE.length + LG_EMPREINTE));
  d.setAuthTag(chiffre.subarray(chiffre.length - LG_TAG));
  try {
    return Buffer.concat([d.update(chiffre.subarray(LG_ENTETE, chiffre.length - LG_TAG)), d.final()]);
  } catch {
    throw new ErreurChiffre('Copie chiffrée abîmée ou modifiée (étiquette d’authentification refusée).');
  }
}

/** Chiffre un fichier en flux (archives volumineuses) : écrit dest.part puis le renomme. */
export async function chiffrerFichier(src, dest, cle) {
  const nonce = crypto.randomBytes(LG_NONCE);
  const h = entete(cle, nonce);
  const c = crypto.createCipheriv('aes-256-gcm', cle, nonce);
  c.setAAD(h.subarray(0, MAGIE.length + LG_EMPREINTE));
  const part = `${dest}.part`;
  const sortie = fs.createWriteStream(part, { mode: 0o600 });
  sortie.write(h);
  try {
    await pipeline(fs.createReadStream(src), c, sortie, { end: false });
    await /** @type {Promise<void>} */ (new Promise((ok, ko) => { sortie.end(c.getAuthTag(), () => ok()); sortie.once('error', ko); }));
    fs.renameSync(part, dest);
  } catch (e) {
    sortie.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  return dest;
}

/** Déchiffre un fichier en flux vers dest (rien n'est gardé si la clé ou l'étiquette sont refusées). */
export async function dechiffrerFichier(src, dest, cle) {
  const taille = fs.statSync(src).size;
  if (taille < LG_ENTETE + LG_TAG) throw new ErreurChiffre('Copie chiffrée tronquée.');
  const fd = fs.openSync(src, 'r');
  const h = Buffer.alloc(LG_ENTETE);
  const tag = Buffer.alloc(LG_TAG);
  try {
    fs.readSync(fd, h, 0, LG_ENTETE, 0);
    fs.readSync(fd, tag, 0, LG_TAG, taille - LG_TAG);
  } finally { fs.closeSync(fd); }
  const nonce = verifierEntete(h, cle);
  const d = crypto.createDecipheriv('aes-256-gcm', cle, nonce);
  d.setAAD(h.subarray(0, MAGIE.length + LG_EMPREINTE));
  d.setAuthTag(tag);
  const part = `${dest}.part`;
  try {
    if (taille === LG_ENTETE + LG_TAG) {
      fs.writeFileSync(part, d.final(), { mode: 0o600 });
    } else {
      await pipeline(fs.createReadStream(src, { start: LG_ENTETE, end: taille - LG_TAG - 1 }), d, fs.createWriteStream(part, { mode: 0o600 }));
    }
    fs.renameSync(part, dest);
  } catch (e) {
    fs.rmSync(part, { force: true });
    if (e instanceof ErreurChiffre) throw e;
    if (/auth|unable to authenticate/i.test(String(e?.message))) throw new ErreurChiffre('Copie chiffrée abîmée ou modifiée (étiquette d’authentification refusée).');
    throw e;
  }
  return dest;
}

/** Lit le fichier de clé (chemin) : message clair s'il manque, sans jamais citer son contenu. */
export function chargerCle(fichier) {
  let texte;
  try { texte = fs.readFileSync(fichier, 'utf8'); } catch {
    throw new ErreurChiffre(`Fichier de clé introuvable : ${fichier} (node scripts/serveur.mjs cle --creer en crée une).`);
  }
  return lireCle(texte);
}
