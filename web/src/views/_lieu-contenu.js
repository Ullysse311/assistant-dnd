/* 4.0 (chantier lieux-batiments) : contenu d'un lieu généré (logique pure, sans DOM ; testée par
   test/web/lieux-batiments.test.js). Nom original du lieu (français et anglais écrits nativement, rien de protégé),
   tenancier ou marchand et un ou deux employés esquissés (nom, trait, accroche : brouillon privé du MJ), carte des
   consommations d'une taverne aux prix du SRD 5.2.1 (« Food, Drink, and Lodging » / « Repas, boisson et
   hébergement », CC BY 4.0, attribution jointe), deux ou trois rumeurs (table du MJ « Rumeurs » s'il en a une, sinon
   les tables originales de _mj-tables.js), réglages de la boutique (stock tiré par _marchand-logic.js), et le corps
   Markdown de la fiche du lieu. Tout ce qui est créé à partir d'ici est privé au MJ tant qu'il ne publie pas. */
import { personName, generate as tableMj, seeded } from './_mj-tables.js';
import { findTable, rollTable } from '../../../shared/gmtables.js';
import { hashSeed } from '../../../shared/mapgen-base.js';
import { RULESETS } from '../../../shared/rulesets.js';
import { contenuChateau, nomCreature, texteSuggestion } from './_lieu-chateau.js';

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];

// ------------------------------------------------------------ noms des lieux (tables originales)
const NOMS = {
  fr: {
    adjM: ['Doré', 'Boiteux', 'Rieur', 'Endormi', 'Rouillé', 'Vagabond', 'Muet', 'Chanceux', 'Affamé', 'Hurlant', 'Tordu', 'Fidèle', 'Ivre', 'Borgne', 'Pressé'],
    adjF: ['Dorée', 'Boiteuse', 'Rieuse', 'Endormie', 'Rouillée', 'Vagabonde', 'Muette', 'Chanceuse', 'Affamée', 'Hurlante', 'Tordue', 'Fidèle', 'Ivre', 'Borgne', 'Pressée'],
    // [nom, genre, élision]
    enseigne: [['Sanglier', 'm'], ['Lanterne', 'f'], ['Blaireau', 'm'], ['Ancre', 'f', 1], ['Chaudron', 'm'], ['Mule', 'f'], ['Couronne', 'f'], ['Botte', 'f'], ['Hibou', 'm'], ['Tonneau', 'm'], ['Vouivre', 'f'], ['Chandelle', 'f'], ['Hareng', 'm'], ['Bélier', 'm'], ['Vielle', 'f'], ['Oie', 'f', 1]],
    commerce: {
      general: ['Bazar', 'Comptoir', 'Magasin', 'Épicerie'],
      forge: ['Forge', 'Maréchalerie'],
      apothicaire: ['Herboristerie', 'Apothicairerie', 'Officine'],
      curiosites: ['Cabinet de curiosités', 'Boutique d’étrangetés', 'Antiquités'],
      armurier: ['Armurerie', 'Fourbisserie'],
      libraire: ['Librairie', 'Échoppe du cartographe', 'Papeterie'],
    },
    objet: {
      general: [['Panier', 'm'], ['Balance', 'f'], ['Sac', 'm']],
      forge: [['Enclume', 'f', 1], ['Marteau', 'm'], ['Tenaille', 'f']],
      apothicaire: [['Mortier', 'm'], ['Fiole', 'f'], ['Sauge', 'f']],
      curiosites: [['Œil', 'm', 1], ['Clé', 'f'], ['Sablier', 'm']],
      armurier: [['Bouclier', 'm'], ['Heaume', 'm'], ['Lame', 'f']],
      libraire: [['Plume', 'f'], ['Encrier', 'm', 1], ['Compas', 'm']],
    },
    maison: { modeste: ['Maison', 'Chaumière', 'Logis'], aisee: ['Hôtel', 'Demeure', 'Maison de maître'] },
    temple: { sanctuaire: ['Sanctuaire', 'Chapelle', 'Oratoire'], temple: ['Temple', 'Église', 'Maison sainte'] },
    vocable: ['de la Flamme patiente', 'de l’Aube grise', 'de la Moisson', 'de la Source claire', 'des Sept Lampes', 'du Veilleur', 'de la Main ouverte', 'de l’Étoile du soir', 'du Pain partagé', 'des Eaux calmes'],
  },
  en: {
    adj: ['Gilded', 'Limping', 'Laughing', 'Sleepy', 'Rusty', 'Wandering', 'Silent', 'Lucky', 'Hungry', 'Howling', 'Crooked', 'Faithful', 'Tipsy', 'One-Eyed', 'Hasty'],
    enseigne: ['Boar', 'Lantern', 'Badger', 'Anchor', 'Kettle', 'Mule', 'Crown', 'Boot', 'Owl', 'Barrel', 'Wyvern', 'Candle', 'Herring', 'Ram', 'Fiddle', 'Goose'],
    commerce: {
      general: ['Sundries', 'Trading Post', 'General Store', 'Provisions'],
      forge: ['Forge', 'Smithy'],
      apothicaire: ['Herbalist', 'Apothecary', 'Remedies'],
      curiosites: ['Curiosities', 'Oddments', 'Antiques'],
      armurier: ['Armoury', 'Arms & Armour'],
      libraire: ['Books', 'Maps & Charts', 'Stationer'],
    },
    objet: {
      general: ['Basket', 'Scales', 'Sack'], forge: ['Anvil', 'Hammer', 'Tongs'], apothicaire: ['Mortar', 'Phial', 'Sage'],
      curiosites: ['Eye', 'Key', 'Hourglass'], armurier: ['Shield', 'Helm', 'Blade'], libraire: ['Quill', 'Inkwell', 'Compass'],
    },
    maison: { modeste: ['Cottage', 'House', 'Lodging'], aisee: ['Hall', 'Manor', 'Townhouse'] },
    temple: { sanctuaire: ['Shrine', 'Chapel', 'Oratory'], temple: ['Temple', 'Church', 'House of Worship'] },
    vocable: ['of the Patient Flame', 'of the Grey Dawn', 'of the Harvest', 'of the Clear Spring', 'of the Seven Lamps', 'of the Watcher', 'of the Open Hand', 'of the Evening Star', 'of Shared Bread', 'of Still Waters'],
  },
};
const au = (g, el) => (el ? 'À l’' : g === 'f' ? 'À la ' : 'Au ');
const nomDe = (personne) => String(personne).split(' ').slice(-1)[0];

/** Nom original d'un lieu, dans la langue voulue. */
export function nomLieu(type, variante, lang, rng) {
  const en = lang === 'en';
  const N = NOMS[en ? 'en' : 'fr'];
  if (type === 'taverne') {
    if (en) return `The ${pick(N.adj, rng)} ${pick(N.enseigne, rng)}`;
    const [n, g, el] = pick(N.enseigne, rng);
    return `${au(g, el)}${n} ${pick(g === 'f' ? N.adjF : N.adjM, rng)}`;
  }
  if (type === 'boutique') {
    const v = N.commerce[variante] ? variante : 'general';
    const famille = nomDe(personName(lang, rng));
    if (rng() < 0.5) {
      if (en) return `${famille}’s ${pick(N.commerce[v], rng)}`;
      return `${pick(N.commerce[v], rng)} ${famille}`;
    }
    if (en) return `The ${pick(N.adj, rng)} ${pick(N.objet[v], rng)}`;
    const [n, g, el] = pick(N.objet[v], rng);
    return `${au(g, el)}${n} ${pick(g === 'f' ? NOMS.fr.adjF : NOMS.fr.adjM, rng)}`;
  }
  if (type === 'maison') {
    const v = variante === 'aisee' ? 'aisee' : 'modeste';
    const famille = nomDe(personName(lang, rng));
    return en ? `${famille} ${pick(N.maison[v], rng)}` : `${pick(N.maison[v], rng)} ${famille}`;
  }
  const v = variante === 'sanctuaire' ? 'sanctuaire' : 'temple';
  return `${pick(N.temple[v], rng)} ${pick(N.vocable, rng)}`;
}

// ------------------------------------------------------------ personnel (esquisses du MJ)
// Prénoms originaux, par genre, pour accorder le rôle (le nom de famille vient des tables du MJ, _mj-tables.js).
const PRENOMS = {
  f: ['Aldra', 'Brune', 'Dagny', 'Fenna', 'Hesta', 'Kestra', 'Maelis', 'Nerys', 'Quilla', 'Sabine', 'Tamsin', 'Vesna', 'Zora', 'Doriane', 'Faustine', 'Hermine', 'Mahaut', 'Oriane', 'Ysolde', 'Gilda'],
  m: ['Bertil', 'Corwen', 'Elric', 'Garrow', 'Ivo', 'Jorund', 'Lorcan', 'Osric', 'Perrin', 'Ulric', 'Wendel', 'Bastien', 'Clotaire', 'Eudes', 'Gaspard', 'Jehan', 'Lothaire', 'Thibalt', 'Anselm', 'Roder'],
};
// rôles : [masculin, féminin] (identiques en anglais)
const GENS = {
  fr: {
    role: {
      taverne: ['Tavernier', 'Tavernière'], auberge: ['Aubergiste', 'Aubergiste'], general: ['Marchand', 'Marchande'], forge: ['Forgeron', 'Forgeronne'],
      apothicaire: ['Apothicaire', 'Herboriste'], curiosites: ['Antiquaire', 'Antiquaire'], armurier: ['Armurier', 'Armurière'], libraire: ['Libraire', 'Cartographe'],
      modeste: ['Maître des lieux', 'Maîtresse des lieux'], aisee: ['Maître de maison', 'Maîtresse de maison'], sanctuaire: ['Gardien du sanctuaire', 'Gardienne du sanctuaire'], temple: ['Prêtre', 'Prêtresse'],
    },
    aides: {
      taverne: [['Cuisinier', 'Cuisinière'], ['Serveur', 'Serveuse'], ['Palefrenier', 'Palefrenière', 'cour'], ['Barde de passage', 'Barde de passage'], ['Plongeur', 'Plongeuse']],
      boutique: [['Apprenti', 'Apprentie'], ['Commis', 'Commis'], ['Coursier', 'Coursière']],
      maison: [['Domestique', 'Domestique'], ['Intendant', 'Intendante'], ['Cuisinier', 'Cuisinière']],
      temple: [['Acolyte', 'Acolyte'], ['Sacristain', 'Sacristine'], ['Novice', 'Novice']],
    },
    trait: ['parle tout bas, même pour crier', 'compte la monnaie deux fois', 'cite des proverbes de son invention', 'ne quitte jamais ses gants', 'se souvient de chaque visage',
      'rit avant la fin de ses propres histoires', 'garde un chat borgne sur le comptoir', 'se méfie des gens qui ne boivent pas', 'fredonne la même chanson depuis des années',
      'écrit tout dans un carnet graisseux', 'donne un surnom à chacun', 'décore sa jambe de bois', 'sent la cannelle et la fumée', 'répond aux questions par d’autres questions'],
    accroche: ['doit une forte somme à quelqu’un qui vient d’arriver en ville', 'cache dans la cave quelque chose qui n’y était pas hier', 'cherche quelqu’un pour retrouver un parent disparu',
      'reçoit chaque nuit des lettres sans signature', 'a vu passer un objet volé et sait qui l’a vendu', 'veut vendre l’affaire avant que la vérité ne se sache',
      'protège un fugitif dans une chambre fermée à clé', 'a gagné un étrange objet aux cartes', 'paie une « protection » qu’on ne peut plus payer',
      'entend des pas sous le plancher quand tout le monde dort', 'connaît le chemin d’un passage oublié', 'prépare un mariage que sa famille refuse'],
  },
  en: {
    role: {
      taverne: ['Tavern keeper', 'Tavern keeper'], auberge: ['Innkeeper', 'Innkeeper'], general: ['Merchant', 'Merchant'], forge: ['Blacksmith', 'Blacksmith'],
      apothicaire: ['Apothecary', 'Herbalist'], curiosites: ['Antiquarian', 'Antiquarian'], armurier: ['Armourer', 'Armourer'], libraire: ['Bookseller', 'Cartographer'],
      modeste: ['Householder', 'Householder'], aisee: ['Master of the house', 'Mistress of the house'], sanctuaire: ['Shrine keeper', 'Shrine keeper'], temple: ['Priest', 'Priestess'],
    },
    aides: {
      taverne: [['Cook', 'Cook'], ['Server', 'Server'], ['Stable hand', 'Stable hand', 'cour'], ['Travelling bard', 'Travelling bard'], ['Pot washer', 'Pot washer']],
      boutique: [['Apprentice', 'Apprentice'], ['Shop clerk', 'Shop clerk'], ['Errand runner', 'Errand runner']],
      maison: [['Servant', 'Servant'], ['Steward', 'Steward'], ['Cook', 'Cook']],
      temple: [['Acolyte', 'Acolyte'], ['Sexton', 'Sexton'], ['Novice', 'Novice']],
    },
    trait: ['whispers even when shouting', 'counts the change twice', 'quotes proverbs of their own making', 'never takes off their gloves', 'remembers every face',
      'laughs before the end of their own stories', 'keeps a one-eyed cat on the counter', 'distrusts anyone who doesn’t drink', 'has hummed the same tune for years',
      'writes everything in a greasy notebook', 'gives everyone a nickname', 'decorates a wooden leg', 'smells of cinnamon and smoke', 'answers questions with questions'],
    accroche: ['owes a fortune to someone who just arrived in town', 'hides something in the cellar that wasn’t there yesterday', 'needs someone to find a missing relative',
      'gets unsigned letters every night', 'saw a stolen object pass through and knows who sold it', 'wants to sell up before the truth comes out',
      'shelters a fugitive in a locked room', 'won a strange object at cards', 'pays for “protection” they can no longer afford',
      'hears footsteps under the floor when everyone sleeps', 'knows the way to a forgotten passage', 'is planning a wedding their family forbids'],
  },
};
/** Tenancier (ou marchand, prêtre…) et un ou deux employés : [{ nom, role, trait, accroche, chef }]. o : { cour }. */
export function personnelLieu(type, variante, lang, rng, o = {}) {
  const G = GENS[lang === 'en' ? 'en' : 'fr'];
  const roles = G.role[variante] || G.role.taverne;
  const traits = [...G.trait], accroches = [...G.accroche];
  const tire = (arr) => arr.splice(Math.floor(rng() * arr.length) % arr.length, 1)[0];
  const personne = () => {
    const g = rng() < 0.5 ? 0 : 1;
    return { g, nom: `${pick(PRENOMS[g ? 'f' : 'm'], rng)} ${nomDe(personName(lang, rng))}` };
  };
  const chef = personne();
  const out = [{ chef: true, nom: chef.nom, role: roles[chef.g], trait: tire(traits), accroche: tire(accroches) }];
  const aides = (G.aides[type] || G.aides.boutique).filter((r) => o.cour || r[2] !== 'cour');
  const n = type === 'taverne' ? 2 : 1 + (rng() < 0.5 ? 1 : 0);
  for (let k = 0; k < n && aides.length; k++) {
    const p = personne();
    out.push({ chef: false, nom: p.nom, role: tire(aides)[p.g], trait: tire(traits), accroche: tire(accroches) });
  }
  return out;
}

// ------------------------------------------------------------ carte des consommations (SRD 5.2.1)
/** Prix du SRD 5.2.1, « Food, Drink, and Lodging » / « Repas, boisson et hébergement » (vérifiés dans le texte). */
export const PRIX_SRD = Object.freeze({
  biere: { fr: 'Bière (pichet)', en: 'Ale (mug)', cp: 4 },
  pain: { fr: 'Pain (miche)', en: 'Bread (loaf)', cp: 2 },
  fromage: { fr: 'Fromage (tranche)', en: 'Cheese (wedge)', cp: 10 },
  vin: { fr: 'Vin ordinaire (bouteille)', en: 'Common wine (bottle)', cp: 20 },
  vinFin: { fr: 'Vin fin (bouteille)', en: 'Fine wine (bottle)', cp: 1000 },
  repas: { squalid: 1, poor: 2, modest: 10, comfortable: 20, wealthy: 30, aristocratic: 60 },
  sejour: { squalid: 7, poor: 10, modest: 50, comfortable: 80, wealthy: 200, aristocratic: 400 },
});
const QUALITE = { fr: { squalid: 'misérable', poor: 'pauvre', modest: 'modeste', comfortable: 'confortable', wealthy: 'riche', aristocratic: 'aristocratique' }, en: { squalid: 'Squalid', poor: 'Poor', modest: 'Modest', comfortable: 'Comfortable', wealthy: 'Wealthy', aristocratic: 'Aristocratic' } };
const NIVEAUX = ['squalid', 'poor', 'modest', 'comfortable', 'wealthy', 'aristocratic'];
/** Prix en pièces (pc, pa, po ; cp, sp, gp) : la plus grosse pièce qui tombe juste. */
export function prix(cp, lang = 'fr') {
  const en = lang === 'en';
  if (cp % 100 === 0) return `${cp / 100} ${en ? 'GP' : 'po'}`;
  if (cp % 10 === 0) return `${cp / 10} ${en ? 'SP' : 'pa'}`;
  return `${cp} ${en ? 'CP' : 'pc'}`;
}
/** Niveau de vie d'une taverne (repas, séjour) : petite → pauvre, moyenne → modeste, grande → confortable ; auberge un cran au-dessus. */
export const niveauTaverne = (variante, taille) => NIVEAUX[Math.min(4, ({ s: 1, m: 2, l: 3 }[taille] ?? 2) + (variante === 'auberge' ? 1 : 0))];
/** Lignes de la carte d'une taverne : [{ nom, prix, cp }]. */
export function menuTaverne(variante, taille, lang = 'fr') {
  const L = lang === 'en' ? 'en' : 'fr';
  const q = niveauTaverne(variante, taille);
  const out = [PRIX_SRD.biere, PRIX_SRD.pain, PRIX_SRD.fromage].map((x) => ({ nom: x[L], cp: x.cp }));
  out.push({ nom: L === 'en' ? `Meal (${QUALITE.en[q]})` : `Repas (${QUALITE.fr[q]})`, cp: PRIX_SRD.repas[q] });
  out.push({ nom: PRIX_SRD.vin[L], cp: PRIX_SRD.vin.cp });
  if (taille !== 's') out.push({ nom: PRIX_SRD.vinFin[L], cp: PRIX_SRD.vinFin.cp });
  if (variante === 'auberge') out.push({ nom: L === 'en' ? `Inn stay, per day (${QUALITE.en[q]})` : `Séjour à l’auberge, par jour (${QUALITE.fr[q]})`, cp: PRIX_SRD.sejour[q] });
  return out.map((x) => ({ ...x, prix: prix(x.cp, L) }));
}

// ------------------------------------------------------------ rumeurs
/** Deux ou trois rumeurs : table du MJ « Rumeurs » (ou « Rumors ») s'il en a une, sinon les tables du Grimoire. */
export function rumeursLieu(lang, rng, tables = []) {
  const n = 2 + (rng() < 0.5 ? 1 : 0);
  const t = findTable(tables, 'Rumeurs') || findTable(tables, 'Rumors') || findTable(tables, 'Rumeur') || findTable(tables, 'Rumor');
  const out = [];
  for (let k = 0; k < n * 4 && out.length < n; k++) {
    let txt = '';
    if (t) { try { const r = rollTable(t, { tables, rng }); txt = String(r?.text || r?.result || r || '').trim(); } catch { txt = ''; } }
    if (!txt) { const r = tableMj('rumor', lang, rng); txt = String(r.body || r.title).split('\n')[0]; }
    if (txt && !out.includes(txt)) out.push(txt);
  }
  return out;
}

// ------------------------------------------------------------ boutique
/** Réglages du stock d'une boutique (_marchand-logic.generateShop) selon la variante et la taille. */
export function reglagesBoutique(variante, taille) {
  const kind = { general: 'general', forge: 'smith', armurier: 'smith', apothicaire: 'alchemist', curiosites: 'arcane', libraire: 'general' }[variante] || 'general';
  const size = { s: 'village', m: 'town', l: 'city' }[taille] || 'town';
  return { kind, size, markup: variante === 'curiosites' ? 'dear' : 'fair' };
}

// ------------------------------------------------------------ tout le contenu
/**
 * Contenu d'un lieu (reproductible par graine) : { nom, personnel, menu, rumeurs, boutique, attribution } ; un château
 * ajoute garnison et salles (suggestions pour les pièces notables du plan).
 * o : { type, variante, taille, graine, lang, options, tables (tables du MJ), pieces (pièces du plan, château) }.
 */
export function contenuLieu(o = {}) {
  const lang = o.lang === 'en' ? 'en' : 'fr';
  const rng = seeded(hashSeed(`contenu|${o.type}|${o.variante}|${o.taille}|${o.graine}`));
  // château (chantier lieux-chateau) : seigneur, capitaine, intendant, garnison, salles notables (views/_lieu-chateau.js)
  if (o.type === 'chateau') return contenuChateau({ ...o, lang }, rng);
  const nom = nomLieu(o.type, o.variante, lang, rng);
  const personnel = personnelLieu(o.type, o.variante, lang, rng, { cour: !!o.options?.cour });
  const menu = o.type === 'taverne' ? menuTaverne(o.variante, o.taille, lang) : [];
  const rumeurs = o.type === 'taverne' || o.type === 'boutique' || rng() < 0.5 ? rumeursLieu(lang, rng, o.tables || []) : rumeursLieu(lang, rng, o.tables || []).slice(0, 2);
  const boutique = o.type === 'boutique' ? reglagesBoutique(o.variante, o.taille) : null;
  return { nom, lang, personnel, menu, rumeurs, boutique, attribution: menu.length ? RULESETS.srd52[lang === 'en' ? 'attribution' : 'attributionFr'] : '' };
}

/**
 * Corps Markdown de la fiche du lieu (privée au MJ). t : traduction ; liens : { cartes: [{ id, nom, n }], pnj: [{ id, nom }],
 * boutique: { id, titre } } (identifiants des fiches créées, liés par [[entry:…]] ; n : niveau de la carte).
 */
export function corpsLieu(c, t, liens = {}) {
  const L = [];
  const lien = (id, label) => `[[entry:${id}|${String(label).replace(/[[\]|]/g, '')}]]`;
  if (liens.cartes?.length) L.push(`**${t('lieu.body.maps')}** ${liens.cartes.map((x) => lien(x.id, x.nom)).join(' · ')}`, '');
  L.push(`## ${t('lieu.body.people')}`);
  c.personnel.forEach((p, k) => {
    const id = liens.pnj?.[k]?.id;
    const profil = p.srd ? ` _${t('lieu.body.profile')}_ ${nomCreature(p.srd, c.lang)}.` : '';
    L.push(`- **${id ? lien(id, p.nom) : p.nom}**, ${p.role.toLocaleLowerCase(c.lang)} — ${p.trait}. _${t('lieu.body.hook')}_ ${p.accroche}.${profil}`);
  });
  if (c.garnison?.length) {
    L.push('', `## ${t('lieu.body.garrison')}`);
    for (const g of c.garnison) L.push(`- ${g.n} × ${nomCreature(g.id, c.lang)}`);
  }
  if (c.salles?.length) {
    L.push('', `## ${t('lieu.body.rooms')}`);
    for (const x of c.salles) {
      const carte = liens.cartes?.find((k) => k.n === x.n);
      L.push(`- **${x.nom}**${carte ? ` (${lien(carte.id, carte.nom)})` : ''} — ${texteSuggestion(x, c.lang, t)}`);
    }
  }
  if (c.garnison?.length || c.salles?.length) L.push('', `_${c.attribution}_`);
  if (c.menu.length) {
    L.push('', `## ${t('lieu.body.menu')}`);
    for (const x of c.menu) L.push(`- ${x.nom} — **${x.prix}**`);
    L.push('', `_${c.attribution}_`);
  }
  if (liens.boutique) L.push('', `## ${t('lieu.body.stock')}`, '', lien(liens.boutique.id, liens.boutique.titre));
  if (c.rumeurs.length) { L.push('', `## ${t('lieu.body.rumors')}`); for (const r of c.rumeurs) L.push(`- ${r}`); }
  return L.join('\n');
}
