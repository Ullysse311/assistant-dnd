// Schéma de domaine de la fiche de personnage (BK3), toutes versions de règles (SRD 5.2.1, SRD 5.1, A5E, BFRD : la
// fiche d'une version de 2014 porte en plus `ruleset` et l'instantané `rules`). La forme complète est celle que produit
// shared/rules/character.js (normalize) ; une fiche « légère » ({ name, hp, ac }) reste acceptée. Le schéma refuse ce
// que le moteur de règles ne saurait pas lire sans perdre la valeur (une liste d'états faite de textes, des PV en mots,
// une monnaie qui n'est pas un nombre…) ; les champs inconnus sont gardés.
//
// Version : `sheet.v` (déjà posé à 1 par le moteur de règles ; absent = 0, fiche jamais passée par le moteur). La mise à
// niveau à la lecture (characters.project) ne touche qu'une fiche sans version : des PV donnés par un seul nombre
// (« hp: 22 », que le moteur lirait 1/1) deviennent { current, max, temp }.
import { z, texte, nombre, entier, bool, id, liste, listeBrute, objet, objetBrut, dico, ou } from './outils.js';

/** Version actuelle de la fiche (celle du moteur de règles, shared/rules/character.js normalize). */
export const VERSION_FICHE = 1;

const ABILITES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const pv = () => objet({ current: nombre(), max: nombre(), temp: nombre() });
const ressource = () => objet({ max: nombre(), used: nombre(), value: nombre(), recover: texte(), name: texte(), nameEn: texte(), auto: bool() });

export const SCHEMA_FICHE = z.looseObject({
  v: entier(0, 1000),
  name: texte(), player: texte(), background: ou(texte(), objetBrut()), alignment: texte(), notes: texte(), vision: texte(),
  species: ou(texte(), objetBrut()), size: texte(), ruleset: texte(), rules: objetBrut(), portrait: id(), portraitLook: objet({ x: nombre(0, 100), y: nombre(0, 100), z: nombre(1, 4), style: texte() }), epitaph: texte(), importedFrom: texte(),
  level: nombre(0, 30), xp: nombre(0), hpMaxBonus: nombre(),
  classes: liste(objet({ id: texte(), level: nombre(0, 30), subclass: texte() })),
  abilities: objet(Object.fromEntries(ABILITES.map((a) => [a, nombre(0, 99)]))),
  saveProfs: liste(texte()),
  skills: dico(ou(nombre(0, 2), bool())),
  tools: liste(), languages: liste(), weapons: liste(), attuned: liste(), effects: liste(), feats: liste(),
  armor: ou(texte(), objetBrut()), shield: ou(nombre(), bool()), ac: nombre(), acBonus: nombre(), initBonus: nombre(), acMode: texte(),
  speed: nombre(0), speeds: objetBrut(),
  hp: ou(pv(), nombre()), hpMethod: texte(),
  hitDice: dico(objet({ max: nombre(0), used: nombre(0) })),
  deathSaves: objet({ success: nombre(0, 3), failure: nombre(0, 3), stable: bool() }),
  conditions: liste(objet({ id: texte(), name: texte() })),
  exhaustion: nombre(0, 10), inspiration: bool(),
  rolls: listeBrute(), creatures: listeBrute(), concentration: objetBrut(),
  slots: dico(objet({ max: nombre(0), used: nombre(0) })), pactSlots: objet({ max: nombre(0), used: nombre(0), level: nombre(0, 9) }),
  resources: dico(ressource()),
  money: dico(nombre()),
  inventory: liste(objet({ id: id(), name: ou(texte(), nombre()), qty: nombre(), cat: texte(), note: texte(), value: nombre() })),
  masteries: objetBrut(), combat: objetBrut(), session: objetBrut(),
  bonuses: listeBrute(), xpLog: listeBrute(), armorTraining: liste(texte()), featureUses: objetBrut(),
  // 4.0 (atelier-import) : instantané des sous-classes maison de la campagne (shared/rules/maison.js), recalculé par le serveur
  maison: objetBrut(),
}, { error: 'objet attendu' });

/** Version d'une fiche (0 sans numéro). */
export const versionFiche = (s) => (s && typeof s === 'object' && Number.isInteger(s.v) ? s.v : 0);

/**
 * Mise à niveau d'une fiche sans version : même objet si rien n'est à faire, sinon une copie. Le numéro n'est pas posé
 * (il reste celui du moteur de règles, qui complète la fiche à son premier passage).
 * @param {any} sheet
 */
export function monterFiche(sheet) {
  if (!sheet || typeof sheet !== 'object' || Array.isArray(sheet) || versionFiche(sheet) >= VERSION_FICHE) return sheet;
  const hp = sheet.hp;
  if ((typeof hp === 'number' && Number.isFinite(hp)) || (typeof hp === 'string' && hp.trim() !== '' && Number.isFinite(Number(hp)))) {
    const n = Math.max(0, Math.trunc(Number(hp)));
    return { ...sheet, hp: { current: n, max: Math.max(1, n), temp: 0 } };
  }
  return sheet;
}
