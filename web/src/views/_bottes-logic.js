/* 4.2 (bilan-fiche) : section d'édition « Bottes d'arme » (Weapon Mastery) de la fiche, logique pure (sans DOM) :
   armes permises (union des `weaponMasteryOptions` des classes qui ont l'aptitude), plafond (somme des
   `weaponMasteryCount`), état des cases, nouvelle valeur de sheet.masteries ({ Dagger: 'Nick', … } : clé = nom anglais
   de l'arme, valeur = propriété de botte). Une clé déjà notée que les données ne connaissent pas (arme maison, arme hors
   de la liste permise) reste listée, cochée, et peut être décochée ; sa valeur est gardée telle quelle.
   L'interface : _espace-flows.js (masteriesFlow) ; le compte des bottes : shared/rules/a-verifier.js. */
import { weaponMasteryOptions } from '../../../shared/rules/progression.js';
import { srdWeapon, WEAPONS } from '../../../shared/rules/items.js';
import { norm } from '../../../shared/rules/util.js';
import { bottesClasses } from '../../../shared/rules/a-verifier.js';

const cap = (x) => String(x || '').replace(/^./, (m) => m.toUpperCase());
/** Groupes d'armes de la liste (table « Weapons », SRD 5.2.1 p. 91), dans l'ordre d'affichage ; 'other' : clés gardées. */
export const BOTTES_GROUPES = Object.freeze(['simple-melee', 'simple-ranged', 'martial-melee', 'martial-ranged', 'other']);
const groupe = (id) => (WEAPONS[id] ? `${WEAPONS[id].cat}-${WEAPONS[id].kind}` : 'other');
/** Identifiant de case d'une arme des données (w:<id>) ou d'une clé inconnue gardée (x:<clé>). */
const W = (id) => `w:${id}`;
const X = (k) => `x:${k}`;

/**
 * État de départ de la section pour une fiche : { classes, max, rows, initial }.
 * rows : [{ key (identifiant de case), name (clé écrite dans sheet.masteries), en, fr (noms affichés), mastery, group
 * (BOTTES_GROUPES), extra (clé hors des armes permises) }], armes permises dans l'ordre des données puis clés gardées ; initial : cases cochées à
 * l'ouverture.
 */
export function bottesEtat(sheet) {
  const s = sheet && typeof sheet === 'object' ? sheet : {};
  const classes = bottesClasses(s);
  const max = classes.reduce((t, c) => t + c.n, 0);
  const options = new Map();
  for (const c of classes) for (const o of weaponMasteryOptions(s, c.id)) if (!options.has(o.id)) options.set(o.id, o);
  const rows = [...options.values()].map((o) => ({ key: W(o.id), name: o.en, en: o.en, fr: o.fr, mastery: o.mastery, group: groupe(o.id), extra: false }));
  const initial = [];
  const notees = s.masteries && typeof s.masteries === 'object' && !Array.isArray(s.masteries) ? s.masteries : {};
  for (const [k, v] of Object.entries(notees)) {
    // nom anglais (« Dagger »), français ou identifiant (« dague », « light-crossbow ») d'une arme permise
    const o = [...options.values()].find((x) => norm(x.en) === norm(k)) || options.get(srdWeapon(k)?.id);
    const key = o ? W(o.id) : X(k);
    if (initial.includes(key)) continue;
    initial.push(key);
    // arme du SRD hors de la liste permise : noms des données ; arme maison : la clé telle quelle
    const w = o ? null : srdWeapon(k);
    if (!o) rows.push({ key, name: k, en: w?.en || k, fr: w?.fr || k, mastery: typeof v === 'string' && v ? v : w?.mastery || '', group: 'other', extra: true });
  }
  return { classes, max, rows, initial };
}

/** Coche (on) ou décoche une case ; au plafond, une case de plus n'est pas cochée. Renvoie la nouvelle liste. */
export function bottesBascule(etat, chosen, key, on) {
  const cur = (chosen || []).filter((k) => k !== key);
  if (!on) return cur;
  if (!etat.rows.some((r) => r.key === key) || cur.length >= etat.max) return [...cur];
  return [...cur, key];
}

/** Une case non cochée est-elle hors d'atteinte (plafond atteint) ? */
export const bottesBloquee = (etat, chosen, key) => !(chosen || []).includes(key) && (chosen || []).length >= etat.max;

/** Nombre de choix de départ retirés (un changement = une arme remplacée ou retirée). */
export const bottesChangements = (etat, chosen) => etat.initial.filter((k) => !(chosen || []).includes(k)).length;

/**
 * Règle de changement après un repos long pour les classes de la fiche : 'one' (Barbare, Guerrier : un choix), 'all'
 * (Paladin, Rôdeur, Roublard : leurs choix), 'mixed' (les deux à la fois, multiclassage) ou '' (aucune classe).
 */
export function bottesRegle(etat) {
  const kinds = new Set(etat.classes.map((c) => c.swap));
  return kinds.size > 1 ? 'mixed' : [...kinds][0] || '';
}
/** Plus d'un changement alors que les classes n'en permettent qu'un après un repos long (indication, jamais imposée). */
export const bottesTropDeChangements = (etat, chosen) => bottesRegle(etat) === 'one' && bottesChangements(etat, chosen) > 1;

/**
 * Nouvelle valeur de sheet.masteries pour les cases cochées : les choix gardés d'abord, dans l'ordre de la fiche (clé
 * réécrite en nom anglais de l'arme, comme les écrit la création), puis les nouveaux dans l'ordre de la liste.
 */
export function bottesSuivantes(etat, chosen, sheet) {
  const notees = sheet?.masteries && typeof sheet.masteries === 'object' && !Array.isArray(sheet.masteries) ? sheet.masteries : {};
  const on = new Set(chosen || []);
  const out = {};
  const put = (r) => { out[r.name] = r.extra ? notees[r.name] : cap(r.mastery); };
  const byKey = new Map(etat.rows.map((r) => [r.key, r]));
  for (const k of etat.initial) if (on.has(k) && byKey.has(k)) put(byKey.get(k));
  for (const r of etat.rows) if (on.has(r.key) && !etat.initial.includes(r.key)) put(r);
  return out;
}
