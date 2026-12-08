/* Emplacements d'équipement (3.1, lot 5, chantier fiche-sac-sorts, JO1) : où se porte un objet du sac, et ce qu'il
   faut retirer pour le porter. Logique pure, sans dépendance, lue par le moteur (itemEquip, shared/rules/items.js) et
   par la silhouette du sac (web/src/views/_sac-silhouette.js).

   Règles (SRD 5.2.1, « Magic Items », porter et manier des objets) : on ne porte qu'une armure, un bouclier, une
   coiffe, une cape, une paire de bracelets, une paire de gants ou de gantelets et une paire de bottes à la fois ;
   amulettes, anneaux et ceintures ne sont pas limités ici (le MJ tranche) ; les armes ne sont pas limitées (on en
   change en combat) : la silhouette montre la première en main directrice, la deuxième (ou le bouclier) dans l'autre.
   Valable pour toutes les versions de règles : rien n'est lu d'une version, seulement l'objet (armure, arme, nom).

   L'emplacement d'un objet est CALCULÉ (armure → corps, bouclier → autre main, arme → mains, objet merveilleux d'après
   son nom FR ou EN : « Boots of Elvenkind » → pieds) ; le joueur peut en choisir un autre pour un objet porté qui n'est
   ni arme ni armure (`item.slot`, gardé par normItemV2), par exemple un objet maison au nom libre. */

/** Emplacements, dans l'ordre de la silhouette (de la tête aux pieds, puis les mains). `seul` : un objet à la fois. */
export const EMPLACEMENTS = Object.freeze([
  { id: 'head', en: 'Head', fr: 'Tête', seul: true },
  { id: 'neck', en: 'Neck', fr: 'Cou', seul: false },
  { id: 'shoulders', en: 'Shoulders', fr: 'Épaules', seul: true },
  { id: 'body', en: 'Body', fr: 'Corps', seul: true },
  { id: 'wrists', en: 'Wrists', fr: 'Poignets', seul: true },
  { id: 'hands', en: 'Hands', fr: 'Mains', seul: true },
  { id: 'waist', en: 'Waist', fr: 'Taille', seul: false },
  { id: 'ring', en: 'Rings', fr: 'Anneaux', seul: false },
  { id: 'feet', en: 'Feet', fr: 'Pieds', seul: true },
  { id: 'main', en: 'Main hand', fr: 'Main directrice', seul: false },
  { id: 'off', en: 'Off hand', fr: 'Autre main', seul: true },
  { id: 'other', en: 'Other', fr: 'Autre', seul: false },
]);
export const SLOT_IDS = Object.freeze(EMPLACEMENTS.map((e) => e.id));
/** Emplacements « portés » qu'un objet merveilleux peut prendre (ni les mains d'armes, ni le corps de l'armure). */
export const PORTES = Object.freeze(['head', 'neck', 'shoulders', 'wrists', 'hands', 'waist', 'ring', 'feet', 'other']);

const plat = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// mots d'un nom (FR et EN, sans accents) → emplacement ; le premier qui correspond l'emporte (« Cloak of the Bat » : épaules)
/** @type {Array<[string, RegExp]>} */
const MOTS = [
  ['feet', /\b(boots?|slippers?|sandals?|shoes?|bottes?|chaussons?|sandales?|chaussures?|souliers?)\b/],
  ['hands', /\b(gloves?|gauntlets?|gants?|gantelets?)\b/],
  ['wrists', /\b(bracers?|bracelets?|brassards?|vambraces?)\b/],
  ['shoulders', /\b(cloak|cape|mantle|manteau|houppelande|pelerine)\b/],
  ['head', /\b(helm|helmet|hat|circlet|crown|headband|cap|diadem|tiara|casque|heaume|chapeau|couronne|serre-tete|bandeau|diademe|tiare|bonnet|coiffe)\b/],
  ['neck', /\b(amulet|necklace|periapt|medallion|brooch|scarab|pendant|torc|amulette|collier|periapte|medaillon|broche|scarabee|pendentif)\b/],
  ['waist', /\b(belt|girdle|sash|ceinture|ceinturon)\b/],
  ['ring', /\b(ring|anneau|bague)\b/],
];

/** Emplacement calculé d'un objet (sans tenir compte d'un choix du joueur) ; null s'il ne se porte pas. */
export function emplacementNaturel(it) {
  if (!it || typeof it !== 'object') return null;
  if (it.armor) return it.armor.type === 'shield' ? 'off' : 'body';
  if (it.weapon) return 'main';
  const n = `${plat(it.nameEn)} ${plat(it.name)}`;
  for (const [slot, re] of MOTS) if (re.test(n)) return slot;
  return it.cat === 'magic' || it.attunement || it.rarity ? 'other' : null;
}
/** Emplacement d'un objet : le choix du joueur s'il est permis, sinon l'emplacement calculé. */
export function emplacementDe(it) {
  const nat = emplacementNaturel(it);
  if (it?.slot && emplacementsPossibles(it).includes(it.slot)) return it.slot;
  return nat;
}
/** Emplacements où l'objet peut aller : arme → mains, bouclier → autre main, armure → corps, objet porté → son emplacement puis les autres ; objet qui ne se porte pas (corde, ration) → aucun. */
export function emplacementsPossibles(it) {
  if (!it || typeof it !== 'object') return [];
  if (it.armor) return [it.armor.type === 'shield' ? 'off' : 'body'];
  if (it.weapon) return isTwoHanded(it) ? ['main'] : ['main', 'off'];
  const nat = emplacementNaturel(it);
  return nat ? [nat, ...PORTES.filter((s) => s !== nat)] : [];
}
const isTwoHanded = (it) => (it.weapon?.props || []).some((p) => /^(two-handed|deux mains)$/i.test(String(p)));

/**
 * Objets équipés rangés par emplacement : { head: [objets], …, main: [...], off: [...] }. Les armes vont en main
 * directrice puis dans l'autre main (si le bouclier ne l'occupe pas) ; au-delà, elles restent en main directrice
 * (dégainées tour à tour).
 */
export function placement(inventory) {
  const out = Object.fromEntries(SLOT_IDS.map((k) => [k, []]));
  const inv = (Array.isArray(inventory) ? inventory : []).filter((x) => x && x.equipped && (Number(x.qty) || 0) > 0);
  for (const it of inv) {
    if (it.weapon) continue;
    const k = emplacementDe(it) || 'other';
    out[k].push(it);
  }
  for (const it of inv.filter((x) => x.weapon)) {
    const wants = it.slot === 'off' && !isTwoHanded(it) ? 'off' : 'main';
    if (wants === 'off' && !out.off.length) out.off.push(it);
    else if (!out.main.length) out.main.push(it);
    else if (!out.off.length && !isTwoHanded(it) && !out.main.some(isTwoHanded)) out.off.push(it);
    else out.main.push(it);
  }
  return out;
}

/**
 * Objets à retirer pour porter `it` à l'emplacement `slot` (un seul objet à la fois aux emplacements « seul » : coiffe,
 * cape, armure, bracelets, gants, bottes, bouclier). Les armes ne retirent rien (comme avant la 3.1).
 */
export function aRetirer(inventory, it, slot) {
  const def = EMPLACEMENTS.find((e) => e.id === slot);
  if (!def || !def.seul || it.weapon) return [];
  return (Array.isArray(inventory) ? inventory : []).filter((x) => x !== it && x.id !== it.id && x.equipped && !x.weapon && (Number(x.qty) || 0) > 0 && emplacementDe(x) === slot);
}
