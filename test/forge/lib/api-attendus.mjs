// Forge (QA4) : statuts attendus. Une déclaration d'accès (test/forge/acces/*.mjs) donne un profil (qui peut quoi
// dans l'état de référence E1), ses exceptions, et ce qui change dans les autres états ; ce module en tire le statut
// attendu de chaque acteur dans chaque état, et compare avec la réponse.
//
// Statut attendu : un nombre (200), une famille ('2xx', '4xx'), un statut et son code d'erreur ('403 module_off'),
// ou une liste de ces formes (l'une d'elles suffit).
import { ACTEURS, MEMBRES } from './api-monde.mjs';

const NON_MEMBRES_CONNECTES = ['admin', 'ancien'];
const SANS_SESSION = ['anonyme', 'ecran', 'bloque'];

/** Profils : statut de chaque acteur en E1 ; `ok` = statut des acteurs autorisés. */
export const PROFILS = {
  /** tout le monde, sans compte compris */
  public: (ok) => Object.fromEntries(ACTEURS.map((a) => [a, ok])),
  /** tout compte connecté (membre ou non) */
  compte: (ok) => Object.fromEntries(ACTEURS.map((a) => [a, SANS_SESSION.includes(a) ? 401 : ok])),
  /** administrateur du serveur */
  admin: (ok) => Object.fromEntries(ACTEURS.map((a) => [a, SANS_SESSION.includes(a) ? 401 : a === 'admin' ? ok : 403])),
  /** membres de la campagne (invité compris) */
  membre: (ok) => Object.fromEntries(ACTEURS.map((a) => [a, SANS_SESSION.includes(a) ? 401 : NON_MEMBRES_CONNECTES.includes(a) ? 404 : ok])),
  /** membres qui écrivent (pas l'invité : 403) */
  ecrivain: (ok) => ({ ...PROFILS.membre(ok), invite: 403 }),
  /** MJ de la campagne (les deux) ; autres membres 403 */
  mj: (ok) => ({ ...PROFILS.membre(ok), invite: 403, joueur: 403, autre: 403, mjinv: 403 }),
  /** le joueur propriétaire seul ; les autres membres 404 (élément illisible) */
  proprio: (ok) => ({ ...PROFILS.membre(ok), invite: 404, autre: 404, mjinv: 404, mj2: 404, mj: 404 }),
  /** l'écran de table (jeton valide) ; les autres acteurs ont un jeton inconnu */
  ecran: (ok) => Object.fromEntries(ACTEURS.map((a) => [a, a === 'ecran' ? ok : 404])),
};

/** La route est-elle propre à une campagne (paramètre :cid) ? Ses écritures passent par l'acteur de campagne si elle commence par /campaigns/:cid. */
export const estDeCampagne = (chemin) => chemin.includes('/:cid');
const sousActeurDeCampagne = (chemin) => chemin.startsWith('/campaigns/:cid');

/** Une valeur attendue est-elle « autorisé » (2xx) ? */
export const estSucces = (v) => [v].flat().some((x) => (typeof x === 'number' ? x >= 200 && x < 300 : /^2/.test(String(x))));

/**
 * Statut attendu de `acteur` pour la déclaration `d` de la route `route` dans l'état `etat` (nom E1…E5, valeurs).
 * @returns {any} statut attendu (forme ci-dessus)
 */
export function attenduPour(d, route, acteur, nomEtat, etat) {
  const ok = d.ok ?? '2xx';
  let base;
  if (typeof d.attendu === 'string') {
    const p = PROFILS[d.attendu];
    if (!p) throw new Error(`profil inconnu « ${d.attendu} » (${route.cle})`);
    base = p(ok)[acteur];
  } else if (d.attendu && typeof d.attendu === 'object') base = d.attendu[acteur];
  if (d.sauf && acteur in d.sauf) base = d.sauf[acteur];
  if (base === 'ok') base = ok;
  if (base === undefined) throw new Error(`statut attendu manquant pour ${acteur} (${route.cle})`);
  let v = base;
  const e = d.etats || {};
  const pick = (cle) => { if (e[cle] && acteur in e[cle]) v = e[cle][acteur] === 'ok' ? ok : e[cle][acteur]; };
  if (etat && !etat.soiree) pick('sansSoiree');
  if (etat && !etat.combat) pick('sansCombat');
  // module éteint : un acteur autorisé reçoit 403 module_off (lecture comme écriture) ; un membre déjà refusé reste refusé
  if (etat?.modules && d.module) {
    // (« autorisé » : un succès, ou le statut `ok` déclaré, comme 409 essai pour un envoi coupé par l'environnement d'essai)
    const autorise = estSucces(v) || (d.ok !== undefined && String(v) === String(d.ok));
    if (MEMBRES.includes(acteur) || (acteur === 'ecran' && route.chemin.startsWith('/display/'))) v = autorise ? '403 module_off' : [v, 403].flat();
    pick('modules');
  }
  // campagne archivée : toute écriture d'un membre est refusée par lib/http.js (403 campaign_archived), sauf exceptions
  if (etat?.archive) {
    if (route.methode !== 'GET' && sousActeurDeCampagne(route.chemin) && d.archive !== 'permis' && MEMBRES.includes(acteur)) v = '403 campaign_archived';
    pick('archive');
  }
  pick(nomEtat);
  return v;
}

/** La réponse `r` (status, code) correspond-elle à l'attendu ? */
export function conforme(attendu, r, code) {
  return [attendu].flat().some((x) => {
    if (typeof x === 'number') return r === x;
    const s = String(x);
    if (/^\dxx$/.test(s)) return Math.floor(r / 100) === Number(s[0]);
    const m = /^(\d{3})\s+(\S+)$/.exec(s);
    if (m) return r === Number(m[1]) && code === m[2];
    return false;
  });
}

/** Texte d'un attendu pour les rapports. */
export const texteAttendu = (a) => [a].flat().map(String).join(' ou ');
