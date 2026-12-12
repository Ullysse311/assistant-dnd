/* 4.0 (chantier lieux-ville) : noms inventés des villages et des villes, en français et en anglais (deux saveurs
   propres, pas une traduction mot à mot) : ville, rivière, quartiers, rues, places, portes, lieux notables (tavernes,
   boutiques, temples, demeures, châteaux) et villages voisins vers lesquels mènent les routes. Tout est original (aucun
   nom protégé), reproductible (même tirage, même nom) ; logique pure, sans DOM. Utilisé par shared/ville.js. */
import { nomLieu } from './cartographie.js';

const pick = (R, a) => a[Math.floor(R() * a.length)];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------ syllabes
const EN_DEB = ['Ash', 'Brook', 'Thorn', 'Wil', 'Ald', 'Hart', 'Mar', 'Stan', 'Wey', 'Ken', 'Bram', 'Elm', 'Fen', 'Hol', 'Lang', 'Red', 'Sel', 'Win', 'Oak', 'Kings', 'Dun', 'Bar', 'Hay', 'Mil'];
const EN_FIN = ['ford', 'ton', 'bury', 'wick', 'ham', 'stead', 'mere', 'by', 'field', 'worth', 'dale', 'cliffe', 'well', 'brook', 'combe'];
const EN_RIV = ['Wen', 'Es', 'Tem', 'Ar', 'Lun', 'Swa', 'Bren', 'Col', 'Dar', 'Is', 'Tav', 'Ock'];
const EN_RIVF = ['e', 'rey', 'wen', 'lin', 'ent', 'ell', 'on'];
const FR_RIV = ['Ard', 'Bel', 'Dur', 'Lan', 'Mar', 'Ser', 'Vil', 'Aub', 'Sau', 'Gar', 'Ver', 'Mor', 'Tar', 'Is', 'Bran', 'Cl', 'Sor', 'Vez'];
const FR_RIVF = ['onne', 'ance', 'ère', 'ize', 'oise', 'elle', 'aine', 'ette', 'eure', 'ille', 'ève', 'ane'];
const NOM_DEB = ['Bel', 'Cor', 'Dar', 'Fen', 'Gar', 'Lam', 'Mor', 'Rav', 'Ser', 'Tal', 'Var', 'Bru', 'Cal', 'Dor', 'Fal', 'Hal', 'Ost', 'Ver'];
const NOM_FIN = ['ard', 'ier', 'on', 'ain', 'et', 'ot', 'eau', 'and', 'ille', 'ac', 'enne', 'ois'];

/** Nom de famille inventé (même forme en français et en anglais). */
export function nomFamille(R) {
  return (pick(R, NOM_DEB) + pick(R, NOM_FIN)).replace(/([aeiou])\1+/g, '$1');
}
const voyelle = (s) => /^[AEIOUYÉÈÊÂÎÔ]/i.test(s);
/** « de » devant un nom de lieu, élidé devant une voyelle (Porte d'Esclieu, Faubourg de Silbourg). */
export const de = (nom) => (voyelle(nom) ? `d'${nom}` : `de ${nom}`);

/** Village voisin (destination d'une route). */
/** Deux sons voyelles accolés à la jointure des syllabes (« Sauoumont », « Foneais ») : on garde le second (« Soumont », « Fonais »). */
const lisse = (n) => n.replace(/(au|ou|eu|oi|ai)(ou|au|eu)/g, '$2').replace(/[eao](ais|oux|enne|ange|ec)/g, '$1').replace(/ou(ec)/g, '$1');
export function nomVillage(R, lang) {
  if (lang === 'en') return pick(R, EN_DEB) + pick(R, EN_FIN);
  return lisse(nomLieu(Math.floor(R() * 4294967296), 'village'));
}
/** Rivière : { nom (sans article), dit (avec l'article ou « the ») }. */
export function nomRiviere(R, lang) {
  if (lang === 'en') { const n = (pick(R, EN_RIV) + pick(R, EN_RIVF)).replace(/([aeiou])\1+/g, '$1'); return { nom: n, dit: `River ${n}` }; }
  const n = cap((pick(R, FR_RIV) + pick(R, FR_RIVF)).replace(/([aeiou])\1+/g, '$1'));
  return { nom: n, dit: /^[AEIOUÉ]/.test(n) ? `l'${n}` : `la ${n}` };
}
/** Nom de la ville (o : { riviere, cote, taille }). */
export function nomVille(R, lang, o = {}) {
  const r = R();
  if (lang === 'en') {
    const base = pick(R, EN_DEB) + pick(R, EN_FIN);
    if (o.cote && r < 0.4) return R() < 0.5 ? `Port ${base}` : `${base} Haven`;
    if (o.riviere && r < 0.3) return `${base}-on-${o.riviere.nom}`;
    if (o.riviere && r < 0.45) return `${base} Bridge`;
    return base;
  }
  const base = lisse(nomLieu(Math.floor(R() * 4294967296), 'village'));
  if (o.cote && r < 0.4) return `Port-${base}`;
  if (o.riviere && r < 0.3) return `${base}-sur-${o.riviere.nom}`;
  if (o.riviere && r < 0.45) return `Pont-${base}`;
  if (o.taille === 'hameau' && r < 0.6) return `${pick(R, ['Les Granges', 'Le Hameau', 'Les Mas', 'La Combe'])}-${base}`.replace(/-(.)/, (_, c) => `-${c}`);
  return base;
}

// ------------------------------------------------------------ rues, places, portes, quartiers
const METIERS = [
  ['Rue des Tisserands', "Weavers' Street"], ['Rue des Potiers', "Potters' Lane"], ['Rue des Tanneurs', "Tanners' Row"],
  ['Rue aux Fèvres', "Smiths' Street"], ['Rue du Four', 'Bakehouse Lane'], ['Rue des Cordiers', 'Ropewalk'],
  ['Rue des Chandeliers', "Chandlers' Lane"], ['Rue du Puits', 'Well Street'], ['Rue des Lices', 'Tiltyard Lane'],
  ['Rue Haute', 'Upper Street'], ['Rue Basse', 'Lower Street'], ["Rue de l'Étuve", 'Bathhouse Lane'],
  ['Rue des Orfèvres', "Goldsmiths' Row"], ['Rue des Bouchers', 'The Shambles'], ['Rue du Vieux-Marché', 'Old Market Street'],
  ['Rue des Merciers', "Mercers' Row"], ['Rue des Vanniers', "Basketmakers' Lane"], ['Rue du Pilori', 'Pillory Lane'],
  ['Rue des Lavandières', 'Washerwomen Lane'], ['Rue de la Monnaie', 'Mint Street'],
];
/** Générateur de noms de rues sans doublon (une ville). */
export function nomsRues(R, lang) {
  const pris = new Set();
  const L = lang === 'en' ? 1 : 0;
  const ordre = METIERS.map((x, k) => [R(), k]).sort((a, b) => a[0] - b[0]).map(([, k]) => METIERS[k][L]);
  let i = 0;
  const unique = (n) => { if (pris.has(n)) return null; pris.add(n); return n; };
  return {
    grande: () => unique(L ? 'High Street' : 'Grand-Rue'),
    vers: (dest) => unique(L ? `${dest} Road` : `Rue ${de(dest)}`),
    pont: () => unique(L ? 'Bridge Street' : 'Rue du Pont'),
    port: () => unique(L ? 'Harbour Street' : 'Rue du Port'),
    temple: () => unique(L ? 'Temple Hill' : 'Montée du Temple'),
    remparts: () => unique(L ? 'Wall Walk' : 'Rue des Remparts'),
    metier: () => { while (i < ordre.length) { const n = unique(ordre[i++]); if (n) return n; } return null; },
  };
}
export const nomMarche = (lang, taille) => (lang === 'en' ? (taille === 'ville' ? 'Great Market' : taille === 'hameau' ? 'The Green' : 'Market Square') : taille === 'ville' ? 'Grand-Place' : taille === 'hameau' ? 'Place du Puits' : 'Place du Marché');
export const nomParvis = (lang) => (lang === 'en' ? 'Temple Close' : 'Parvis du Temple');
export const nomPorte = (lang, dest) => (lang === 'en' ? `${dest} Gate` : `Porte ${de(dest)}`);
export const nomVers = (lang, dest) => (lang === 'en' ? `to ${dest}` : `vers ${dest}`);
export const nomPort = (lang) => (lang === 'en' ? 'Harbour' : 'Port');

/** Quartiers : marche, temple, artisans, port, beaux, faubourg (dest : route), chateau. */
export function nomQuartier(R, lang, genre, dest = '') {
  const en = lang === 'en';
  switch (genre) {
    case 'marche': return en ? pick(R, ['The Halls', 'Market Ward', 'Cheapside']) : pick(R, ['Les Halles', 'Quartier du Marché', 'Le Change']);
    case 'temple': return en ? pick(R, ['Temple Ward', 'The Cloisters', 'Chapter Close']) : pick(R, ['Quartier du Temple', 'Les Cloîtres', 'Le Chapitre']);
    case 'artisans': return en ? pick(R, ["Tanners' Ward", "Smiths' Ward", "Dyers' Ward"]) : pick(R, ['Quartier des Tanneurs', 'Quartier des Forges', 'Quartier des Teinturiers']);
    case 'port': return en ? pick(R, ['Quayside', 'The Harbour', 'Wharf Ward']) : pick(R, ['Le Port', 'Les Quais', 'Quartier des Bateliers']);
    case 'beaux': return en ? pick(R, ["Aldermen's Ward", 'The Closes', 'Garden Ward']) : pick(R, ['Quartier des Échevins', 'Les Hauts-Clos', 'Les Jardins']);
    case 'chateau': return en ? 'Castle Ward' : 'La Citadelle';
    case 'faubourg': return en ? `${dest} End` : `Faubourg ${de(dest)}`;
    default: return '';
  }
}

// ------------------------------------------------------------ lieux notables
const BETES = [['Sanglier', 'm', 'Boar'], ['Coq', 'm', 'Cockerel'], ['Griffon', 'm', 'Griffin'], ['Chaudron', 'm', 'Cauldron'], ['Tonneau', 'm', 'Barrel'],
  ['Corbeau', 'm', 'Raven'], ['Cerf', 'm', 'Stag'], ['Bouc', 'm', 'Billy Goat'], ['Chope', 'f', 'Tankard'], ['Lanterne', 'f', 'Lantern'], ['Oie', 'f', 'Goose'],
  ['Licorne', 'f', 'Unicorn'], ['Ancre', 'f', 'Anchor'], ['Couronne', 'f', 'Crown'], ['Chouette', 'f', 'Owl'], ['Marmite', 'f', 'Kettle'], ['Harpe', 'f', 'Harp']];
const QUALITES = [['Doré', 'Dorée', 'Golden'], ['Fendu', 'Fendue', 'Cracked'], ['Vert', 'Verte', 'Green'], ['Hardi', 'Hardie', 'Bold'], ['Ivre', 'Ivre', 'Drunken'],
  ['Borgne', 'Borgne', 'One-Eyed'], ['Rouge', 'Rouge', 'Red'], ['Joyeux', 'Joyeuse', 'Merry'], ['Noir', 'Noire', 'Black'], ['Endormi', 'Endormie', 'Sleeping'],
  ['Boiteux', 'Boiteuse', 'Lame'], ['Argenté', 'Argentée', 'Silver']];
function enseigne(R, lang, auberge, port = false) {
  const b = port && R() < 0.6 ? pick(R, BETES.filter((x) => ['Ancre', 'Corbeau', 'Oie', 'Chope'].includes(x[0]))) : pick(R, BETES);
  const q = pick(R, QUALITES);
  if (lang === 'en') return `The ${q[2]} ${b[2]}${auberge ? ' Inn' : ''}`;
  const adj = b[1] === 'f' ? q[1] : q[0];
  const art = voyelle(b[0]) ? "l'" : b[1] === 'f' ? 'la ' : '';
  if (auberge) return `Auberge ${voyelle(b[0]) ? "de l'" : b[1] === 'f' ? 'de la ' : 'du '}${b[0]} ${adj}`;
  return `${art ? `À ${art}` : 'Au '}${b[0]} ${adj}`;
}
const BOUTIQUES = {
  general: [(n) => `Comptoir ${n}`, (n) => `${n}'s Trading Post`],
  forge: [(n) => `Forge ${n}`, (n) => `${n}'s Smithy`],
  apothicaire: [(_, R) => `Herboristerie ${pick(R, ['de la Mandragore', 'du Serpolet', "de l'Achillée", 'de la Sauge'])}`, (_, R) => `${pick(R, ['Mandrake', 'Thyme', 'Yarrow', 'Sage'])} Apothecary`],
  magie: [(_, R) => `Curiosités ${pick(R, ["de l'Œil Pers", 'du Hibou Gris', 'de la Lune Rousse'])}`, (_, R) => `${pick(R, ['Grey Eye', 'Grey Owl', 'Red Moon'])} Curios`],
  armurier: [(n) => `Armurerie ${n}`, (n) => `${n}'s Armoury`],
  libraire: [(_, R) => `Librairie ${pick(R, ['de la Plume Sèche', "de l'Encrier", 'du Vieux Parchemin'])}`, (_, R) => `${pick(R, ['Dry Quill', 'Inkwell', 'Old Vellum'])} Books`],
};
const TEMPLES = [["Temple de l'Aube", 'Temple of the Dawn'], ['Temple des Moissons', 'Temple of the Harvest'], ['Temple des Sept Lunes', 'Temple of the Seven Moons'], ['Temple du Veilleur', 'Temple of the Watcher']];
const SANCTUAIRES = [['Sanctuaire de la Source', 'Shrine of the Spring'], ['Chapelle des Brumes', 'Chapel of the Mists'], ['Oratoire du Gué', 'Oratory of the Ford'], ['Sanctuaire des Semailles', 'Shrine of the Sowing']];

/** Nom d'un lieu notable. type : taverne, boutique, maison, temple, chateau ; variante selon le type ; o : { ville, port }. */
export function nomNotable(R, lang, type, variante, o = {}) {
  const L = lang === 'en' ? 1 : 0;
  switch (type) {
    case 'taverne': return enseigne(R, lang, variante === 'auberge', !!o.port);
    case 'boutique': { const f = (BOUTIQUES[variante] || BOUTIQUES.general)[L]; return f(nomFamille(R), R); }
    case 'temple': return pick(R, variante === 'sanctuaire' ? SANCTUAIRES : TEMPLES)[L];
    case 'maison': { const n = nomFamille(R); return variante === 'aisee' ? (L ? `${n} Manor` : `Demeure ${n}`) : (L ? `${n} House` : `Maison ${n}`); }
    case 'chateau': return L ? `${o.ville || nomFamille(R)} Castle` : `Château ${voyelle(o.ville || 'x') ? "d'" : 'de '}${o.ville || nomFamille(R)}`;
    default: return cap(String(type));
  }
}
