/* Chiffres flottants (3.0, VP30) : logique pure, sans DOM (testée dans test/web/flottants.test.js).
   - sorteDe : dégâts, soins, PV temporaires ou texte ;
   - typeDegats : type de dégâts (id du moteur, nom FR/EN) → id connu ou null ;
   - grouper : coups rapprochés sur la même cible réunis en un seul chiffre (somme, nombre de coups, critique gardé) ;
   - ecartsPv : écarts de PV entre deux états d'un combat tels que le serveur les montre à CET utilisateur (PV cachés
     absents de la projection : aucun chiffre pour eux) ;
   - typeRecent : type de dégâts tiré de la dernière ligne « PV » d'une zone (sort de zone) pour ce combattant. */
import { findDamageType } from '../../../shared/i18n-terms.js';

/** Fenêtre de regroupement : deux coups sur la même cible à moins de 450 ms ne font qu'un chiffre. */
export const FENETRE_MS = 450;

/** Type de dégâts connu (id du moteur : fire, cold…) ou null. 'heal' et 'temp' passent tels quels. */
export function typeDegats(type) {
  if (type == null || type === '') return null;
  const s = String(type).trim().toLowerCase();
  if (s === 'heal' || s === 'soin' || s === 'soins' || s === 'healing') return 'heal';
  if (s === 'temp' || s === 'temporaire') return 'temp';
  return findDamageType(s)?.id || null;
}

/** Sorte d'un chiffre : 'degats' (valeur négative), 'soin' (positive), 'temp' (PV temporaires), 'texte' (autre). */
export function sorteDe(valeur, type) {
  const t = typeDegats(type);
  if (typeof valeur !== 'number' || !Number.isFinite(valeur)) return 'texte';
  if (t === 'temp') return 'temp';
  if (t === 'heal' || valeur > 0) return 'soin';
  return 'degats';
}

/**
 * Regroupe un coup avec ceux de la même cible et de la même sorte reçus juste avant. groupes : Map (clé → groupe), gardée
 * par l'appelant. evt : { cle, valeur, type, critique }. Rend { groupe, nouveau } : nouveau = vrai si un chiffre doit
 * apparaître, faux si le chiffre déjà affiché se met à jour. Les textes ne se regroupent jamais.
 */
export function grouper(groupes, evt, now, fenetre = FENETRE_MS) {
  const sorte = sorteDe(evt.valeur, evt.type);
  const cle = `${evt.cle}|${sorte}`;
  const g = groupes.get(cle);
  if (sorte !== 'texte' && g && now - g.at <= fenetre) {
    g.valeur += evt.valeur;
    g.n += 1;
    g.critique = g.critique || !!evt.critique;
    const t = typeDegats(evt.type);
    // types différents : celui du coup le plus fort l'emporte (la couleur suit le gros du total)
    if (t && t !== g.type && Math.abs(evt.valeur) > g.plusFort) { g.type = t; }
    g.plusFort = Math.max(g.plusFort, Math.abs(evt.valeur));
    g.at = now;
    return { groupe: g, nouveau: false };
  }
  const neuf = { cle, cible: evt.cle, sorte, valeur: evt.valeur, n: 1, critique: !!evt.critique, type: typeDegats(evt.type), plusFort: Math.abs(Number(evt.valeur) || 0), at: now, debut: now };
  if (sorte !== 'texte') groupes.set(cle, neuf);
  // ménage : les groupes trop vieux s'en vont
  for (const [k, v] of groupes) if (now - v.at > fenetre * 4) groupes.delete(k);
  return { groupe: neuf, nouveau: true };
}

/** Texte d'un chiffre : « −12 », « +8 », « +5 » ; un texte tel quel (raccourci). */
export function texteDe(g) {
  if (g.sorte === 'texte') return String(g.valeur ?? '').slice(0, 24);
  const v = Math.abs(Math.round(g.valeur));
  return `${g.valeur < 0 ? '−' : '+'}${v}`;
}

const nombre = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Écarts de PV entre deux états d'un combat (objets « current » de GET /combat, tels que vus par l'utilisateur).
 * Rien si le combat a changé, ou pour un combattant dont l'un des deux états n'a pas de PV lisibles (PV cachés).
 * Rend [{ id, name, valeur, type }] : valeur < 0 dégâts (PV temporaires compris), > 0 soins ; type 'temp' pour un gain
 * de PV temporaires.
 */
export function ecartsPv(avant, apres) {
  if (!avant || !apres || (avant.id && apres.id && avant.id !== apres.id)) return [];
  const prev = new Map((avant.order || []).map((c) => [c.id, c]));
  const out = [];
  for (const c of apres.order || []) {
    const p = prev.get(c.id);
    const a = nombre(p?.hp?.current), b = nombre(c?.hp?.current);
    if (a == null || b == null) continue;
    if (nombre(p.hp.max) !== nombre(c.hp.max) && nombre(p.hp.max) != null && nombre(c.hp.max) != null && b === nombre(c.hp.max)) continue; // PV max changés (nouvelle forme, montée de niveau)
    const dCur = b - a, dTemp = (nombre(c.hp.temp) || 0) - (nombre(p.hp.temp) || 0);
    if (dCur + dTemp < 0 && dCur <= 0) out.push({ id: c.id, name: c.name, valeur: dCur + Math.min(0, dTemp) });
    else {
      if (dCur > 0) out.push({ id: c.id, name: c.name, valeur: dCur, type: 'heal' });
      if (dTemp > 0) out.push({ id: c.id, name: c.name, valeur: dTemp, type: 'temp' });
    }
  }
  return out;
}

/** Type de dégâts d'un coup récent sur ce combattant : dernière ligne « PV » d'une zone (dans les 10 s), sinon null. */
export function typeRecent(combat, name, now = Date.now()) {
  const log = combat?.log || [];
  for (let i = log.length - 1; i >= 0; i--) {
    const l = log[i];
    if (l.code !== 'hp' || l.p?.name !== name) continue;
    if (l.t && now - Date.parse(l.t) > 10000) return null;
    const z = l.p?.what ? (combat.zones || []).find((x) => x.name === l.p.what) : null;
    return typeDegats(z?.type);
  }
  return null;
}
