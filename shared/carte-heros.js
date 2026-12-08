/* Carte de héros (3.1, VP40) : contenu de la carte, pur et partagé (views/heros.js, son PNG dessiné dans un canvas, et
   les tests). La carte est une chose qu'on montre : elle ne prend QUE ce que la personne voit déjà de ce personnage
   (projection du serveur : services/characters.js project) et, dans la fiche, une liste fermée de valeurs stables
   (caractéristiques, CA, PV maximum, vitesse, maîtrise, initiative, perception passive, sauvegardes et compétences
   maîtrisées, exploits), calculées sur la fiche « au repos » (sans états, épuisement, ni blessure : une vitesse à 0 ou
   une CA changée par un état ne trahit rien). Jamais : PV du moment, états, jets contre la mort, objets, argent, notes,
   sorts, bonus du MJ.
   Partage « état » : recto seulement (nom, portrait, classe, niveau, vitrine) ; partage « nom » : le nom et le portrait. */
import { lireVitrine } from './prestige.js';
import { derive } from './rules/character.js';

export const CARAC = /** @type {const} */ (['str', 'dex', 'con', 'int', 'wis', 'cha']);
/** Compétences au verso (les mieux maîtrisées) et exploits (les premiers écrits). */
export const CARTE_COMPETENCES = 4;
export const CARTE_EXPLOITS = 3;

const nb = (x) => (Number.isFinite(Number(x)) ? Number(x) : null);
const txt = (x, max = 120) => (typeof x === 'string' ? x.slice(0, max) : '');

/** Fiche « au repos » : ce qui change d'un instant à l'autre (PV, états, épuisement, jets contre la mort) remis à zéro. */
export function ficheAuRepos(sheet) {
  const hp = sheet?.hp || {};
  return { ...sheet, conditions: [], exhaustion: 0, concentration: null, deathSaves: { success: 0, failure: 0, stable: false },
    hp: { ...hp, current: hp.max, temp: 0 } };
}

/**
 * Contenu de la carte d'un personnage.
 * @param {any} perso personnage tel que la personne le reçoit (projection : access 'owner' | 'full' | 'status' | 'name')
 * @returns {{ id: string, nom: string, portrait: string | null, acces: string, joueur: string, niveau: number | null,
 *   classes: { id: string, level: number | null, subclass: string | null, en?: string, fr?: string }[],
 *   espece: { id: string, en: string, fr: string } | null, vitrine: any, statut: string,
 *   dos: null | { carac: { id: string, score: number | null, mod: number | null }[], ca: number | null, pvMax: number | null,
 *     vitesse: number | null, maitrise: number | null, initiative: number | null, perception: number | null,
 *     sauvegardes: string[], competences: { id: string, en: string, fr: string, bonus: number | null }[], exploits: string[] } }}
 */
export function contenuCarte(perso) {
  const acces = ['owner', 'full', 'status', 'name'].includes(perso?.access) ? perso.access : 'name';
  const base = { id: txt(perso?.id, 40), nom: txt(perso?.name, 80), portrait: typeof perso?.portrait === 'string' ? perso.portrait : null, acces,
    joueur: '', niveau: null, classes: [], espece: null, vitrine: null, statut: 'active', dos: null };
  if (acces === 'name') return base;
  const complet = (acces === 'owner' || acces === 'full') && perso.sheet && typeof perso.sheet === 'object';
  const d = complet ? derive(ficheAuRepos(perso.sheet)) : null;
  const out = {
    ...base,
    joueur: txt(perso.ownerName, 60),
    niveau: nb(perso.level ?? d?.level),
    classes: (complet && Array.isArray(d.classes) ? d.classes : Array.isArray(perso.classes) ? perso.classes : []).slice(0, 4).map((c) => ({
      id: txt(c?.id, 40), level: nb(c?.level), subclass: c?.subclass ? txt(c.subclass, 60) : null,
      ...(c?.en ? { en: txt(c.en, 60), fr: txt(c.fr || c.en, 60) } : {}),
    })),
    espece: (() => {
      const s = complet ? d.species : perso.species;
      if (typeof s === 'string' && s) return { id: txt(s, 40), en: txt(s, 60), fr: txt(s, 60) };
      return s && typeof s === 'object' ? { id: txt(s.id, 40), en: txt(s.en || s.id, 60), fr: txt(s.fr || s.en || s.id, 60) } : null;
    })(),
    vitrine: lireVitrine(perso.vitrine),
    statut: ['active', 'retired', 'dead'].includes(perso.status) ? perso.status : 'active',
  };
  if (!complet) return out;
  const skills = Object.entries(d.skills || {}).filter(([, s]) => Number(s?.prof) > 0)
    .sort((a, b) => (Number(b[1].bonus) || 0) - (Number(a[1].bonus) || 0) || String(a[0]).localeCompare(String(b[0])))
    .slice(0, CARTE_COMPETENCES)
    .map(([id, s]) => ({ id, en: txt(s.en, 40), fr: txt(s.fr, 40), bonus: nb(s.bonus) }));
  const deeds = Array.isArray(perso.sheet.deeds) ? perso.sheet.deeds : [];
  out.dos = {
    carac: CARAC.map((id) => ({ id, score: nb(d.abilities?.[id]), mod: nb(d.mods?.[id]) })),
    ca: nb(d.ac), pvMax: nb(d.hp?.max), vitesse: nb(d.speed), maitrise: nb(d.pb), initiative: nb(d.init),
    perception: nb(d.passive?.perception),
    sauvegardes: CARAC.filter((id) => d.saves?.[id]?.prof),
    competences: skills,
    exploits: deeds.map((x) => (typeof x === 'string' ? x : x?.text || '')).filter(Boolean).slice(0, CARTE_EXPLOITS).map((x) => txt(x, 140)),
  };
  return out;
}

/** Nom de fichier du PNG téléchargé : lettres sans accents, chiffres et tirets. */
export function nomFichierCarte(nom) {
  const s = String(nom || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `carte-${s || 'heros'}.png`;
}
