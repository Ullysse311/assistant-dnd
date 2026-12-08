/* Sac visuel (3.1, lot 5, chantier fiche-sac-sorts, JO1) : logique pure, testée sous Node (test/web/sac-visuel.test.js).
   - « Si tu équipes ceci » : le moteur applique itemEquip sur une copie de la fiche, la CA est relue (derive) ; rien
     n'est deviné côté client.
   - Jauge de poids : la capacité de port de la version de règles (derive().carry) ; au-delà, la vitesse tombe à 5 ft
     (SRD 5.2.1) ; pour une version de 2014, les seuils de la variante « encombrement » (5 et 10 × Force) sont montrés
     comme repères facultatifs.
   - Objets non identifiés : l'état que projette le serveur (`item.unidentified === true`, chantier journal-fiche) ;
     un objet vu non identifié puis identifié déclenche la révélation (une fois). */
import { apply, derive } from '../../../shared/rules/index.js';
import { isClassic } from '../../../shared/rulesets.js';
import { emplacementDe, emplacementsPossibles, placement, EMPLACEMENTS } from '../../../shared/rules/emplacements.js';

export { emplacementDe, emplacementsPossibles, placement, EMPLACEMENTS };

/** Objet non identifié (projection du serveur). */
export const inconnu = (it) => it?.unidentified === true;

/**
 * Emplacements où le joueur peut porter un objet tel qu'il le voit : ceux du moteur ; pour un objet non identifié,
 * seulement s'il se voit arme ou armure (profil de base posé par le MJ) — sinon son emplacement ne se devine pas.
 */
export function emplacementsVisibles(it) {
  if (inconnu(it) && !(it.weapon || it.armor)) return [];
  return emplacementsPossibles(it);
}

/**
 * Ce que change « équiper ceci (à cet emplacement) » : { ac, apres, delta, retires: [objets retirés], erreur }. Le
 * moteur décide (même action que le geste) ; erreur : le message du moteur si le geste serait refusé.
 */
export function siEquipe(sheet, id, slot = '') {
  const avant = derive(sheet);
  const it = (sheet?.inventory || []).find((x) => x.id === id);
  if (!it) return { ac: avant.ac, apres: avant.ac, delta: 0, retires: [], erreur: 'not-found' };
  try {
    const r = apply(sheet, 'itemEquip', { id, on: true, ...(slot ? { slot } : {}) });
    const apres = derive(r.sheet).ac;
    const ids = new Set(r.sheet.inventory.filter((x) => x.equipped).map((x) => x.id));
    const retires = (sheet.inventory || []).filter((x) => x.equipped && !ids.has(x.id));
    return { ac: avant.ac, apres, delta: apres - avant.ac, retires, erreur: '' };
  } catch (e) {
    return { ac: avant.ac, apres: avant.ac, delta: 0, retires: [], erreur: e?.message || String(e) };
  }
}

/** Objets que l'on peut poser à un emplacement (non équipés là, avec au moins un exemplaire ; un objet inconnu
    seulement s'il se voit arme ou armure). */
export function candidats(inventory, slot) {
  return (Array.isArray(inventory) ? inventory : []).filter((it) => (Number(it.qty) || 0) > 0 && emplacementsVisibles(it).includes(slot)
    && !(it.equipped && emplacementDe(it) === slot));
}

/**
 * Jauge de poids (échelle : la capacité de port) : { weight, capacity, drag, pct, zone: ok|near|over|drag,
 * marks: [{ at (%), key: enc|heavy, value }] }. Au-delà de la capacité, vitesse 5 ft au plus jusqu'à « traîner,
 * soulever, pousser » (2 × capacité). Version de 2014 : repères de la variante « encombrement » (5 et 10 × Force,
 * soit le tiers et les deux tiers de la capacité), facultative, montrée comme telle.
 */
export function jaugePoids(carry, ruleset = '') {
  const weight = Math.max(0, Number(carry?.weight) || 0), capacity = Math.max(0, Number(carry?.capacity) || 0);
  if (!capacity) return null;
  const drag = Math.max(capacity, Number(carry?.drag) || capacity * 2);
  const r2 = (v) => Math.round(v * 100) / 100;
  const marks = isClassic(ruleset || 'srd52') ? [{ at: 33.3, key: 'enc', value: r2(capacity / 3) }, { at: 66.7, key: 'heavy', value: r2((2 * capacity) / 3) }] : [];
  const zone = weight > drag ? 'drag' : weight > capacity ? 'over' : weight >= 0.8 * capacity ? 'near' : 'ok';
  return { weight, capacity, drag, pct: Math.round((1000 * Math.min(weight, capacity)) / capacity) / 10, zone, marks };
}

// ------------------------------------------------------------ vue du sac (liste ou grille), par appareil
const VUE_KEY = 'gdg.sac.vue';
/** Vue retenue sur cet appareil : 'liste' (défaut) ou 'grille'. */
export function vueSac(store = globalThis.localStorage) {
  try { return store?.getItem(VUE_KEY) === 'grille' ? 'grille' : 'liste'; } catch (e) { return 'liste'; }
}
export function retenirVue(v, store = globalThis.localStorage) {
  try { store?.setItem(VUE_KEY, v === 'grille' ? 'grille' : 'liste'); } catch (e) { /* stockage refusé */ }
}

// ------------------------------------------------------------ révélation d'un objet identifié
const INC_KEY = (charId) => `gdg.sac.inconnus.${charId}`;
/**
 * Objets identifiés depuis la dernière visite : ceux que cet appareil a vus non identifiés et qui ne le sont plus.
 * Met à jour la mémoire (par personnage, sur l'appareil). Rend la liste des objets révélés (au plus trois, le plus
 * précieux d'abord).
 */
export function revelations(charId, inventory, store = globalThis.localStorage) {
  if (!charId) return [];
  const inv = Array.isArray(inventory) ? inventory : [];
  let vus = [];
  try { vus = JSON.parse(store?.getItem(INC_KEY(charId)) || '[]'); } catch (e) { vus = []; }
  if (!Array.isArray(vus)) vus = [];
  const now = inv.filter(inconnu).map((x) => x.id);
  const out = inv.filter((x) => vus.includes(x.id) && !inconnu(x));
  try {
    if (now.length) store?.setItem(INC_KEY(charId), JSON.stringify(now.slice(0, 50)));
    else store?.removeItem(INC_KEY(charId));
  } catch (e) { /* stockage refusé */ }
  // le plus précieux d'abord (c'est lui que montre le grand moment), puis l'ordre du sac
  return out.map((x, i) => [x, i]).sort((a, b) => ((RANG_RARETE[b[0].rarity] || 0) - (RANG_RARETE[a[0].rarity] || 0)) || a[1] - b[1]).map(([x]) => x).slice(0, 3);
}

/** Rang d'une rareté (tri de la grille : le plus précieux d'abord à catégorie égale). */
export const RANG_RARETE = { artifact: 6, legendary: 5, 'very-rare': 4, rare: 3, uncommon: 2, common: 1, varies: 1 };
