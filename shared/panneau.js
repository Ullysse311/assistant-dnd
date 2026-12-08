/* Panneau latéral et seconde fenêtre (3.0, lot 3, UX17 ; chantier gestes-panneaux) : logique pure partagée par le client
   (web/src/core/panneau.js, fenetres.js) et le serveur (nettoyage de la préférence du compte `panneau`, services/users.js).
   Aucun DOM, aucun Node.

   Préférence du compte (PATCH /api/me { prefs: { panneau } }) :
     { ouvert: bool, largeur: px (360 à 900), actif: <clé d'onglet> | null,
       onglets: [{ cid, type: 'entry'|'character'|'rule', id }] }   (8 onglets au plus, les plus récents)
   Une clé d'onglet vaut « <cid>/<type>/<id> ». Seuls les onglets de la campagne affichée se montrent.

   Messages entre fenêtres (BroadcastChannel « gdg ») : { v: 1, de: <onglet>, t: 'campagne'|'prefs'|'selection'|'bonjour',
   cid?, sel? , at? } ; un message mal formé est ignoré. Jamais d'écriture envoyée au serveur en réponse à un message. */

export const PANNEAU = Object.freeze({ largeurMin: 360, largeurMax: 900, largeur: 460, onglets: 8, ecranMin: 1180 });
export const TYPES = Object.freeze(['entry', 'character', 'rule']);
const ID_RE = /^[\w-]{1,40}$/;
const RULE_RE = /^[a-z][a-z0-9-]{0,30}:[\w.-]{1,80}$/;
const CID_RE = /^[\w-]{1,40}$/;

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
/** Type d'une cible (alias : npc → entry, fiche → character, regle → rule), ou null. */
export function typeDe(t) {
  const s = String(t || '');
  if (s === 'npc' || s === 'pnj' || s === 'wiki') return 'entry';
  if (s === 'fiche') return 'character';
  if (s === 'regle' || s === 'regles') return 'rule';
  return TYPES.includes(s) ? s : null;
}
/** Identifiant valide pour ce type ? (règle : « genre:id ») */
export const idValide = (type, id) => (type === 'rule' ? RULE_RE.test(String(id || '')) : ID_RE.test(String(id || '')));
/** Cible normalisée { type, id } ou null. Accepte { type: 'rule', kind, id } (genre séparé). */
export function cible(o) {
  if (!isObj(o)) return null;
  const type = typeDe(o.type);
  if (!type) return null;
  const id = type === 'rule' && o.kind && !String(o.id || '').includes(':') ? `${o.kind}:${o.id}` : String(o.id ?? '');
  return idValide(type, id) ? { type, id } : null;
}
export const cleOnglet = (o) => `${o.cid}/${o.type}/${o.id}`;

/** Adresse (hash) de l'écran d'une cible dans une campagne : #/c/<cid>/wiki/<id>, …/fiche/<id>, …/regles/<genre>/<id>. */
export function adresseDe(c, cid) {
  const x = cible(c);
  if (!x || !CID_RE.test(String(cid || ''))) return null;
  const e = encodeURIComponent;
  if (x.type === 'entry') return `#/c/${e(cid)}/wiki/${e(x.id)}`;
  if (x.type === 'character') return `#/c/${e(cid)}/fiche/${e(x.id)}`;
  const i = x.id.indexOf(':');
  return `#/c/${e(cid)}/regles/${e(x.id.slice(0, i))}/${e(x.id.slice(i + 1))}`;
}

/**
 * Cible d'un lien interne (« #/c/<cid>/wiki/<id> », fiche, règle) : { cid, type, id } ou null (autre écran, liste, fiche
 * sans identifiant). Sert au Maj+clic, au menu contextuel (« Ouvrir à côté ») et à la palette.
 */
export function cibleDeLien(href) {
  const raw = String(href || '');
  const i = raw.indexOf('#/');
  if (i < 0) return null;
  const seg = raw.slice(i + 2).split('?')[0].split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } });
  if (seg[0] !== 'c' || !CID_RE.test(seg[1] || '')) return null;
  const cid = seg[1];
  const [view, a, b] = seg.slice(2);
  let c = null;
  if ((view === 'wiki' || view === 'e') && a) c = cible({ type: 'entry', id: a });
  else if (view === 'fiche' && a) c = cible({ type: 'character', id: a });
  else if (view === 'regles' && a && b) c = cible({ type: 'rule', id: `${a}:${b}` });
  return c ? { cid, ...c } : null;
}

const clampL = (n) => Math.max(PANNEAU.largeurMin, Math.min(PANNEAU.largeurMax, Math.round(Number(n) || PANNEAU.largeur)));
/**
 * État du panneau nettoyé (préférence du compte, lue ou écrite) : onglets valides, sans doublon, 8 au plus (les plus
 * récents gardés), largeur bornée, onglet actif existant. Une valeur illisible donne l'état vide (jamais d'erreur).
 */
export function cleanPanneau(p) {
  const src = isObj(p) ? p : {};
  const seen = new Set();
  const onglets = [];
  for (const o of Array.isArray(src.onglets) ? src.onglets : []) {
    if (!isObj(o) || !CID_RE.test(String(o.cid || ''))) continue;
    const c = cible(o);
    if (!c) continue;
    const k = cleOnglet({ cid: o.cid, ...c });
    if (seen.has(k)) continue;
    seen.add(k);
    onglets.push({ cid: String(o.cid), ...c });
  }
  const garde = onglets.slice(-PANNEAU.onglets);
  const actif = typeof src.actif === 'string' && garde.some((o) => cleOnglet(o) === src.actif) ? src.actif : (garde.length ? cleOnglet(garde[garde.length - 1]) : null);
  return { ouvert: !!src.ouvert && garde.length > 0, largeur: clampL(src.largeur), actif, onglets: garde };
}

/** Ajoute (ou remet en avant) un onglet et l'active ; le panneau s'ouvre. */
export function ajouterOnglet(p, cid, c) {
  const s = cleanPanneau(p);
  const x = cible(c);
  if (!x || !CID_RE.test(String(cid || ''))) return s;
  const o = { cid: String(cid), ...x };
  const k = cleOnglet(o);
  const onglets = [...s.onglets.filter((y) => cleOnglet(y) !== k), o];
  return cleanPanneau({ ...s, ouvert: true, onglets, actif: k });
}
/** Ferme un onglet ; l'onglet actif passe au voisin (de la même campagne si possible) ; plus d'onglet : panneau fermé. */
export function fermerOnglet(p, k) {
  const s = cleanPanneau(p);
  const i = s.onglets.findIndex((o) => cleOnglet(o) === k);
  if (i < 0) return s;
  const gone = s.onglets[i];
  const onglets = s.onglets.filter((_, j) => j !== i);
  let actif = s.actif;
  if (actif === k) {
    const same = onglets.filter((o) => o.cid === gone.cid);
    const pick = same[Math.min(i, same.length - 1)] || same[same.length - 1] || null;
    actif = pick ? cleOnglet(pick) : null;
  }
  return cleanPanneau({ ...s, onglets, actif, ouvert: s.ouvert && onglets.some((o) => o.cid === gone.cid) });
}
/** Onglets d'une campagne (dans l'ordre) et l'actif parmi eux (sinon le dernier). */
export function ongletsDe(p, cid) {
  const s = cleanPanneau(p);
  const list = s.onglets.filter((o) => o.cid === cid);
  const actif = list.find((o) => cleOnglet(o) === s.actif) || list[list.length - 1] || null;
  return { list, actif };
}
/** Largeur retenue après un glisser ou une touche : bornée, et jamais plus que la moitié de l'écran moins le rail. */
export function largeurPour(l, ecran) {
  const max = Math.max(PANNEAU.largeurMin, Math.min(PANNEAU.largeurMax, Math.floor((Number(ecran) || 0) * 0.55)));
  return Math.max(PANNEAU.largeurMin, Math.min(max, Math.round(Number(l) || PANNEAU.largeur)));
}

// ------------------------------------------------------------ messages entre fenêtres
export const CANAL = 'gdg';
export const GENRES_MESSAGE = Object.freeze(['campagne', 'prefs', 'selection', 'bonjour']);
const SEL_RE = /^[a-z][a-z-]{0,20}:[\w:.-]{1,80}$/;
/** Message reçu d'une autre fenêtre, vérifié : { t, de, cid?, sel?, at? } ou null (ignoré). */
export function messageValide(m, moi) {
  if (!isObj(m) || m.v !== 1 || !GENRES_MESSAGE.includes(m.t)) return null;
  const de = String(m.de || '');
  if (!/^[\w-]{1,40}$/.test(de) || de === moi) return null;
  const out = { t: m.t, de };
  if (m.t === 'campagne') { if (!CID_RE.test(String(m.cid || ''))) return null; out.cid = String(m.cid); }
  if (m.t === 'selection') {
    if (m.sel !== null && !SEL_RE.test(String(m.sel || ''))) return null;
    out.sel = m.sel === null ? null : String(m.sel);
    if (m.cid != null) { if (!CID_RE.test(String(m.cid))) return null; out.cid = String(m.cid); }
  }
  if (m.t === 'prefs') out.at = Number(m.at) || 0;
  return out;
}
/** Message à envoyer (forme fixe). */
export const message = (moi, t, o = {}) => ({ v: 1, de: moi, t, ...o });
/** Adresse que suit une fenêtre quand une autre change de campagne : le même écran dans la nouvelle campagne (sans
 *  identifiant d'entrée, propre à l'ancienne), ou null si elle y est déjà ou n'est pas dans une campagne. */
export function adresseSuivie(route, cid) {
  if (!route || route.name !== 'campaign' || !CID_RE.test(String(cid || '')) || route.cid === cid) return null;
  const v = route.view && route.view !== 'dashboard' ? `/${encodeURIComponent(route.view)}` : '';
  return `#/c/${encodeURIComponent(cid)}${v}`;
}
