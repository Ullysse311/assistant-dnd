// Comptes : création, profil, préférences, mot de passe
import { newId, now } from '../lib/ids.js';
import { AppError, bad, conflict, notFound, unauthorized } from '../lib/errors.js';
import { loginGate, noteLoginFailure, noteLoginSuccess } from '../lib/login-limit.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { publicUser } from '../lib/auth.js';
import { str, oneOf, obj } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { cleanLook, validColor, cleanBox, activeSet } from '../../shared/dicelook.js';
import { cleanPanneau } from '../../shared/panneau.js';
import { cleanTopics } from '../../shared/notifs.js'; // 3.2 (UX8) : réglage des notifications par sujet
import { nettoyerLook, remiseApparence, REMISE_APPARENCE } from '../../shared/apparences.js'; // 4.0 (socle-v4) : Réglages → Apparence ; 4.0.1 : remise sur Atlas
import { cleanImmersionPrefs } from '../../shared/immersion.js'; // 4.0 (immersion-scenes)

export const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ username: string, displayName?: string, password: string, email?: string|null, lang?: string, isAdmin?: boolean }} o
 */
export function createUser(ctx, { username, displayName, password, email, lang = 'fr', isAdmin = false }) {
  const u = str(username, { name: 'identifiant', min: 3, max: 32 });
  if (!USERNAME_RE.test(u)) throw bad('Identifiant : 3 à 32 caractères parmi lettres, chiffres, point, tiret et souligné.');
  const pw = str(password, { name: 'mot de passe', min: 8, max: 200, trim: false });
  if (ctx.db.prepare('SELECT 1 FROM users WHERE username = ?').get(u)) throw conflict('Cet identifiant est déjà pris.');
  const id = newId();
  ctx.db.prepare('INSERT INTO users (id, username, display_name, email, pass_hash, is_admin, lang, prefs, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, u, str(displayName || u, { name: 'nom affiché', min: 1, max: 60 }), email ? str(email, { max: 200 }) : null, hashPassword(pw), isAdmin ? 1 : 0, oneOf(lang, ['fr', 'en'], { name: 'langue' }), '{}', now());
  return getUser(ctx, id);
}
export function getUser(ctx, id) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) throw notFound('Utilisateur introuvable.');
  return publicUser(row);
}
/**
 * Vérifie identifiant et mot de passe. lc (contexte de la requête, lib/login-limit.js loginContext) : { ip, device }.
 * Pas de verrou dur par un tiers (audit 2.0, M-1) : ralentissement par couple (compte, adresse), et, sous bourrage
 * réparti, un essai toutes les 30 s pour les appareils inconnus du compte ; un appareil connu n'est pas ralenti.
 */
export function checkLogin(ctx, username, password, lc = {}) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  const known = !!(row && lc.device && lc.device.has?.(row.id));
  // trop d'échecs récents : on n'essaie même pas le mot de passe (même réponse que le compte existe ou non)
  const gate = loginGate(ctx, username, { ip: lc.ip, known });
  if (!gate.ok) throw new AppError(429, 'rate_limited', 'Trop de tentatives sur ce compte. Réessaie dans quelques minutes.', { retryAfter: gate.retryAfter });
  // calcul systématique pour ne pas révéler l'existence du compte par le temps de réponse
  const ok = verifyPassword(password, row?.pass_hash || 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAA');
  if (!row || !ok) { noteLoginFailure(ctx, username, { ip: lc.ip }); throw unauthorized('Identifiant ou mot de passe incorrect.'); }
  // compte bloqué : dit seulement à qui a donné le BON mot de passe (les autres lisent « incorrect », QA MJ-25). Ce
  // n'est ni un échec (le mot de passe est juste : rien n'a été deviné) ni une réussite (les compteurs ne repartent pas
  // de zéro) ; le contrôle des limites, lui, a déjà eu lieu avant la vérification.
  if (row.disabled) throw new AppError(403, 'account_disabled', 'Ce compte est bloqué : contacte l’administrateur.');
  noteLoginSuccess(ctx, username, { ip: lc.ip });
  return publicUser(row);
}
/**
 * Préférences lues par les autres (écran de table, historique des dés) : vérifiées à l'écriture. « Mes dés »
 * (diceLook) ne garde que des valeurs connues (couleur #rrggbb, matière, couleur des chiffres) ; « Ma couleur » est
 * une couleur #rrggbb.
 */
function cleanPrefs(p, patch = {}) {
  if (p.diceLook !== undefined) p.diceLook = cleanLook(p.diceLook);
  // 3.1 (VP38) : boîte à dés ; le jeu actif EST l'apparence des dés (diceLook), lue partout comme avant : une boîte
  // envoyée donne diceLook, une apparence envoyée seule (ancien client, réglage direct) met à jour le jeu actif
  if (p.diceBox !== undefined) p.diceBox = cleanBox(p.diceBox);
  if (p.diceBox) {
    if (patch.diceBox !== undefined) p.diceLook = cleanLook(activeSet(p.diceBox)?.look);
    else if (patch.diceLook !== undefined) p.diceBox = cleanBox({ ...p.diceBox, sets: p.diceBox.sets.map((x) => (x.id === p.diceBox.active ? { ...x, look: p.diceLook || {} } : x)) });
  }
  if (p.color !== undefined && p.color !== null && p.color !== '') p.color = validColor(p.color);
  // 3.0 (UX15) : mode « une main » (booléen) et côté du bouton flottant (droite par défaut)
  if (p.oneHand !== undefined) p.oneHand = p.oneHand === true;
  if (p.oneHandSide !== undefined) p.oneHandSide = p.oneHandSide === 'left' ? 'left' : 'right';
  // 3.1 (JO6) : mode débutant (booléen) : explications en langage simple, « Que puis-je faire ? », glossaire au toucher
  if (p.beginner !== undefined) p.beginner = p.beginner === true;
  // 3.2 (lot 10, UX9) : cibles de 56 px, couleurs doublées de motifs (daltonisme) ; UX14 : commandes vocales (coupées
  // par défaut). Des booléens : toute autre valeur vaut « non »
  for (const k of ['bigTargets', 'colorblind', 'voiceCommands']) if (p[k] !== undefined) p[k] = p[k] === true;
  // 4.0 (socle-v4) : apparence (Réglages → Apparence) : forme fixe, apparences actives et valeurs connues seulement
  if (p.look !== undefined) p.look = p.look === null ? null : nettoyerLook(p.look);
  // 3.0 (lot 3, UX17) : panneau latéral (onglets, largeur, ouvert) : forme fixe, valeur illisible remise à vide
  if (p.panneau !== undefined) p.panneau = cleanPanneau(p.panneau);
  // 3.2 (lot 10, UX8) : canal de chaque sujet de notification (dans l'appli, par courriel, coupé) : forme fixe
  if (p.notifTopics !== undefined) p.notifTopics = cleanTopics(p.notifTopics);
  // 4.0 (immersion-scenes) : mouvements de caméra et entrées animées des scènes et documents (forme fixe, oui par défaut)
  if (p.immersion !== undefined) p.immersion = cleanImmersionPrefs(p.immersion);
  return p;
}
/**
 * 4.0.1 (demande du 13 déc. 2026) : tous les comptes passent sur l'apparence par défaut (Atlas), une fois par base :
 * marque durable_state « remise / apparence » = REMISE_APPARENCE (une remise plus récente la referait). Appelée au
 * démarrage, juste après les migrations (createContext) : une base neuve (tests, démo) est marquée sans rien changer, les
 * comptes créés ensuite gardent leurs réglages. Détail de la remise : shared/apparences.js remiseApparence (densité,
 * contraste et heures de nuit gardés, ancien réglage noté dans prefs.avantRemise). Rend le nombre de comptes remis.
 * @param {import('better-sqlite3').Database} db
 * @param {number} [quand]
 */
export function remettreApparences(db, quand = Date.now()) {
  const marque = db.prepare("SELECT value FROM durable_state WHERE scope = 'remise' AND key = 'apparence'").get();
  let faite = 0;
  try { faite = marque ? Number(JSON.parse(marque.value)) || 0 : 0; } catch { faite = 0; }
  if (faite >= REMISE_APPARENCE) return 0;
  let n = 0;
  db.transaction(() => {
    const maj = db.prepare('UPDATE users SET prefs = ? WHERE id = ?');
    for (const r of db.prepare('SELECT id, prefs FROM users').all()) {
      const p = remiseApparence(parseJson(r.prefs), quand);
      if (!p) continue;
      maj.run(toJson(cleanPrefs(p)), r.id);
      n++;
    }
    db.prepare(`INSERT INTO durable_state (scope, key, value, expires_at, updated_at) VALUES ('remise', 'apparence', ?, NULL, ?)
      ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value, expires_at = NULL, updated_at = excluded.updated_at`)
      .run(JSON.stringify(REMISE_APPARENCE), new Date(quand).toISOString());
  })();
  return n;
}
export function updateProfile(ctx, userId, input) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) throw notFound();
  const next = {
    display_name: input.displayName !== undefined ? str(input.displayName, { name: 'nom affiché', min: 1, max: 60 }) : row.display_name,
    email: input.email !== undefined ? (input.email ? str(input.email, { max: 200 }) : null) : row.email,
    lang: input.lang !== undefined ? oneOf(input.lang, ['fr', 'en'], { name: 'langue' }) : row.lang,
    prefs: input.prefs !== undefined ? toJson(cleanPrefs({ ...parseJson(row.prefs), ...obj(input.prefs, { name: 'préférences', maxBytes: 50000 }) }, input.prefs)) : row.prefs,
  };
  ctx.db.prepare('UPDATE users SET display_name = @display_name, email = @email, lang = @lang, prefs = @prefs WHERE id = @id').run({ ...next, id: userId });
  // 2.7 (A6) : une adresse changée sans passer par le lien de vérification n'est plus vérifiée (aucun courriel)
  if ((next.email || '') !== (row.email || '')) ctx.db.prepare('UPDATE users SET email_verified_at = NULL WHERE id = ?').run(userId);
  return getUser(ctx, userId);
}
export function changePassword(ctx, userId, current, next) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row || !verifyPassword(current, row.pass_hash)) throw bad('Mot de passe actuel incorrect.', 'bad_password');
  ctx.db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(str(next, { name: 'mot de passe', min: 8, max: 200, trim: false })), userId);
  return { ok: true };
}
