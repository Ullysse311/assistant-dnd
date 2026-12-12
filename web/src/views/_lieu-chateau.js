/* 4.0 (chantier lieux-chateau) : contenu d'un château généré (logique pure, sans DOM ; appelée par contenuLieu de
   views/_lieu-contenu.js, testée par test/web/lieux-chateau.test.js). Brouillon privé du MJ :
   - nom original (français et anglais écrits nativement, toponymes composés : rien de protégé) ;
   - le seigneur (ou la dame, le gouverneur d'une citadelle), le capitaine de la garde et l'intendant : nom, trait,
     accroche, et un profil de créature suggéré du SRD 5.2.1 ;
   - la garnison esquissée selon la variante et la taille (créatures du SRD 5.2.1) ;
   - deux ou trois rumeurs (table du MJ « Rumeurs » s'il en a une, sinon une table originale propre aux châteaux) ;
   - pour les salles notables du plan, une rencontre ou un piège suggérés (créatures et « Example Traps » du SRD 5.2.1,
     CC BY 4.0 : l'attribution est jointe).
   Les noms des créatures et des pièges sont des termes de jeu : anglais d'origine et nom français (« Guard (Garde) »). */
import { personName } from './_mj-tables.js';
import { findTable, rollTable } from '../../../shared/gmtables.js';
import { srdTrap } from '../../../shared/traps.js';
import { term } from '../../../shared/i18n-terms.js';
import { RULESETS } from '../../../shared/rulesets.js';

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];

/** Créatures du SRD 5.2.1 utilisées ici : [nom anglais, nom français] (web/data/srd-monstres.json). */
export const CREATURES_CHATEAU = Object.freeze({
  guard: ['Guard', 'Garde'], 'guard-captain': ['Guard Captain', 'Capitaine de la garde'], knight: ['Knight', 'Chevalier'],
  scout: ['Scout', 'Éclaireur'], mastiff: ['Mastiff', 'Molosse'], warhorse: ['Warhorse', 'Destrier'], priest: ['Priest', 'Prêtre'],
  mage: ['Mage', 'Mage'], noble: ['Noble', 'Noble'], spy: ['Spy', 'Espion'], 'swarm-of-rats': ['Swarm of Rats', 'Nuée de rats'],
  'animated-armor': ['Animated Armor', 'Armure animée'], ghost: ['Ghost', 'Fantôme'], commoner: ['Commoner', 'Roturier'],
  'giant-rat': ['Giant Rat', 'Rat géant'], 'warrior-veteran': ['Warrior Veteran', 'Vétéran'], mimic: ['Mimic', 'Mimique'],
  'priest-acolyte': ['Priest Acolyte', 'Acolyte'], bandit: ['Bandit', 'Bandit'],
});
/** Nom d'une créature (terme de jeu) dans la langue du MJ. */
export const nomCreature = (id, lang) => { const c = CREATURES_CHATEAU[id] || [id, id]; return term(c[0], c[1], lang); };
/** Nom d'un piège des « Example Traps » du SRD 5.2.1 (terme de jeu). */
export const nomPiege = (id, lang) => { const t = srdTrap('2024', id); return t ? term(t.en, t.fr, lang) : id; };

// ------------------------------------------------------------ nom
const TOPO = {
  fr: { debut: ['Roche', 'Mont', 'Val', 'Haute', 'Brise', 'Corbe', 'Gris', 'Clair', 'Noir', 'Aigue', 'Pierre', 'Fier', 'Loup', 'Sombre', 'Vieille'], fin: ['garde', 'fort', 'mont', 'roc', 'val', 'lande', 'pierre', 'combe', 'brune', 'ronce', 'vigie', 'faille', 'tour', 'serre', 'cendre'] },
  en: { debut: ['Stone', 'Raven', 'Grey', 'Black', 'High', 'Ash', 'Thorn', 'Wolf', 'Storm', 'Iron', 'Hollow', 'Red', 'Frost', 'Oak', 'Gull'], fin: ['hold', 'keep', 'watch', 'gate', 'crag', 'moor', 'ford', 'mere', 'fell', 'cliff', 'barrow', 'wick', 'combe', 'scar', 'haven'] },
};
const GENRE = {
  fr: { manoir: ['Manoir de', 'Maison forte de', 'Logis de'], chateau: ['Château de', 'Château de', 'Forteresse de'], citadelle: ['Citadelle de', 'Fort de', 'Place forte de'] },
  en: { manoir: ['{x} Manor', '{x} Hall', '{x} House'], chateau: ['Castle {x}', '{x} Castle', 'Castle {x}'], citadelle: ['Fort {x}', '{x} Citadel', 'Fort {x}'] },
};
/** Nom original d'un château : un toponyme composé (Rochegarde, Stormhold), selon la variante. */
export function nomChateau(variante, lang, rng) {
  const en = lang === 'en';
  const T = TOPO[en ? 'en' : 'fr'];
  let lieu = pick(T.debut, rng) + pick(T.fin, rng);
  if (!en) lieu = lieu.replace(/([aeiou])\1/g, '$1').replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase());
  const v = GENRE[en ? 'en' : 'fr'][variante] ? variante : 'chateau';
  const g = pick(GENRE[en ? 'en' : 'fr'][v], rng);
  return en ? g.replace('{x}', lieu) : `${g} ${lieu}`;
}

// ------------------------------------------------------------ personnel
const PRENOMS = {
  f: ['Aliénor', 'Béatrix', 'Clémence', 'Ermengarde', 'Gisèle', 'Hildegarde', 'Isaure', 'Mahaut', 'Oriane', 'Ysolde', 'Adélaïde', 'Gersende'],
  m: ['Aymeric', 'Baudouin', 'Enguerrand', 'Foulques', 'Godefroy', 'Hugues', 'Raoul', 'Thibaut', 'Amaury', 'Gauvain', 'Lothaire', 'Renaud'],
};
const PRENOMS_EN = {
  f: ['Aveline', 'Beatrice', 'Cecily', 'Edith', 'Isolde', 'Joan', 'Matilda', 'Rosamund', 'Sybil', 'Agnes', 'Eleanor', 'Margery'],
  m: ['Aldous', 'Baldwin', 'Edmund', 'Geoffrey', 'Hugh', 'Osbert', 'Ranulf', 'Walter', 'Godric', 'Roger', 'Simon', 'Ralph'],
};
const GENS = {
  fr: {
    chef: { manoir: ['Seigneur du manoir', 'Dame du manoir'], chateau: ['Châtelain', 'Châtelaine'], citadelle: ['Gouverneur de la place', 'Gouverneure de la place'] },
    capitaine: ['Capitaine de la garde', 'Capitaine de la garde'], intendant: ['Intendant', 'Intendante'],
    trait: ['ne sourit qu’aux chiens', 'tient ses comptes à la chandelle, la nuit', 'récite la généalogie de sa maison à tout propos', 'porte l’armure même à table',
      'parle du siège de sa jeunesse comme d’hier', 'collectionne les clés et n’en jette aucune', 'goûte chaque plat avant le seigneur', 'se signe à chaque coup de tonnerre',
      'connaît le nom de chaque soldat de la garnison', 'joue aux échecs contre lui-même', 'chuchote avec le chapelain dans les couloirs', 'a la main droite couverte de cicatrices de forge',
      'boite depuis une chute de cheval', 'garde un faucon sur le poing pendant les audiences'],
    accroche: ['attend un héritier que tout le monde croit mort', 'a perdu la clé du trésor et n’ose l’avouer', 'reçoit en secret un messager d’un seigneur ennemi',
      'paie la garnison avec un mois de retard', 'cache un prisonnier qui n’apparaît sur aucun registre', 'croit qu’un passage du donjon mène hors des murs',
      'veut marier sa fille à qui débarrassera la forêt de ses brigands', 'a vu une silhouette sur le chemin de ronde, la nuit où la sentinelle a disparu',
      'falsifie les registres du grenier avant l’hiver', 'doit rendre le château à son suzerain avant la prochaine lune', 'entend chanter dans la chapelle fermée à clé',
      'prépare la fuite de la famille par les souterrains'],
  },
  en: {
    chef: { manoir: ['Lord of the manor', 'Lady of the manor'], chateau: ['Castellan', 'Castellan'], citadelle: ['Governor of the fort', 'Governor of the fort'] },
    capitaine: ['Captain of the guard', 'Captain of the guard'], intendant: ['Steward', 'Steward'],
    trait: ['only smiles at the hounds', 'keeps the accounts by candlelight, at night', 'recites the family tree at the slightest excuse', 'wears armour even at table',
      'talks about the siege of their youth as if it were yesterday', 'collects keys and never throws one away', 'tastes every dish before the lord does', 'makes a sign against evil at every thunderclap',
      'knows the name of every soldier in the garrison', 'plays chess against themself', 'whispers with the chaplain in the corridors', 'has a right hand covered in forge scars',
      'has limped since a fall from a horse', 'keeps a falcon on their fist during audiences'],
    accroche: ['awaits an heir everyone believes dead', 'has lost the key to the treasury and dares not admit it', 'secretly receives a messenger from an enemy lord',
      'pays the garrison a month late', 'holds a prisoner who appears in no register', 'believes a passage under the keep leads outside the walls',
      'will marry off their daughter to whoever rids the forest of its brigands', 'saw a figure on the wall walk the night the sentry vanished',
      'falsifies the granary ledgers before winter', 'must hand the castle back to their liege before the next moon', 'hears singing in the locked chapel',
      'is preparing the family’s escape through the undercroft'],
  },
};
/** Profils suggérés (créatures du SRD 5.2.1) : seigneur, capitaine, intendant, selon la variante. */
const PROFILS = { manoir: ['noble', 'warrior-veteran', 'commoner'], chateau: ['noble', 'guard-captain', 'noble'], citadelle: ['knight', 'guard-captain', 'priest-acolyte'] };

/** Seigneur, capitaine de la garde, intendant : [{ nom, role, trait, accroche, chef, srd }]. */
export function personnelChateau(variante, lang, rng) {
  const en = lang === 'en';
  const G = GENS[en ? 'en' : 'fr'];
  const v = G.chef[variante] ? variante : 'chateau';
  const traits = [...G.trait], accroches = [...G.accroche];
  const tire = (arr) => arr.splice(Math.floor(rng() * arr.length) % arr.length, 1)[0];
  const P = en ? PRENOMS_EN : PRENOMS;
  const famille = () => String(personName(lang, rng)).split(' ').slice(-1)[0];
  const roles = [G.chef[v], G.capitaine, G.intendant];
  const nomSeigneur = famille();
  return roles.map((r, k) => {
    const g = rng() < 0.5 ? 0 : 1;
    // le seigneur porte le nom de sa maison ; les deux autres, le leur
    const nom = `${pick(P[g ? 'f' : 'm'], rng)} ${k === 0 ? nomSeigneur : famille()}`;
    return { chef: k === 0, nom, role: r[g], trait: tire(traits), accroche: tire(accroches), srd: PROFILS[v][k] };
  });
}

// ------------------------------------------------------------ garnison
const GARNISON = {
  manoir: { s: [['guard', 2], ['mastiff', 1]], m: [['guard', 4], ['mastiff', 2]], l: [['guard', 6], ['scout', 2], ['mastiff', 2]] },
  chateau: { s: [['guard', 6], ['scout', 2], ['knight', 1], ['mastiff', 2]], m: [['guard', 10], ['scout', 4], ['knight', 2], ['mastiff', 2], ['warhorse', 2]], l: [['guard', 16], ['scout', 6], ['knight', 3], ['priest', 1], ['mage', 1], ['mastiff', 4], ['warhorse', 4]] },
  citadelle: { s: [['guard', 12], ['scout', 4], ['warrior-veteran', 2]], m: [['guard', 20], ['scout', 6], ['warrior-veteran', 3], ['priest', 1]], l: [['guard', 30], ['scout', 10], ['warrior-veteran', 4], ['knight', 2], ['priest', 1], ['mage', 1]] },
};
/** Garnison esquissée : [{ id (créature du SRD 5.2.1), n }]. */
export function garnisonChateau(variante, taille) {
  const v = GARNISON[variante] ? variante : 'chateau';
  return (GARNISON[v][taille] || GARNISON[v].m).map(([id, n]) => ({ id, n }));
}

// ------------------------------------------------------------ salles notables
/** Suggestions par rôle de pièce : rencontres possibles (une est tirée) et pièges possibles. */
const SALLES = {
  porche: { r: [[['guard', 2]], [['guard', 2], ['mastiff', 1]]] },
  grandeSalle: { r: [[['noble', 1], ['guard', 2]], [['noble', 1], ['spy', 1], ['guard', 2]]] },
  caserne: { r: [[['guard', 4]], [['guard', 3], ['warrior-veteran', 1]]] },
  dortoir: { r: [[['guard', 6]], [['guard', 4], ['warrior-veteran', 1]]] },
  chapelle: { r: [[['priest', 1]], [['priest-acolyte', 2]], [['ghost', 1]]] },
  couloirCachots: { r: [[['guard', 1], ['commoner', 1]], [['swarm-of-rats', 1]]] },
  tresor: { r: [[['animated-armor', 1]], [['mimic', 1]]], p: ['poisoned-needle'] },
  tunnel: { r: [[['giant-rat', 3]], [['swarm-of-rats', 1]]], p: ['hidden-pit', 'collapsing-roof'] },
  cabinet: { p: ['poisoned-darts', 'poisoned-needle'] },
  chambreSeigneur: { r: [[['spy', 1]], [['noble', 1]]] },
  sommet: { r: [[['scout', 2]], [['guard', 1], ['scout', 1]]] },
  salleArmes: { r: [[['guard', 2]], [['animated-armor', 2]]] },
  arsenal: { r: [[['animated-armor', 2]]], p: ['falling-net'] },
  ecurie: { r: [[['warhorse', 2], ['commoner', 1]]] },
  cellier: { r: [[['swarm-of-rats', 1]]] },
  cave: { r: [[['swarm-of-rats', 1]]] },
  cache: { p: ['poisoned-needle'] },
  gardesSout: { r: [[['guard', 2]]] },
  poudre: { p: ['collapsing-roof'] },
};
/**
 * Pour les salles notables du plan (pieces de genererBatiment), une rencontre et/ou un piège suggérés :
 * [{ n (niveau), id (pièce), role, nom, rencontre: [{ id, n }], piege }].
 */
export function sallesChateau(pieces, rng) {
  const out = [];
  const vus = new Set();
  for (const p of pieces || []) {
    const s = SALLES[p.role];
    if (!s || vus.has(p.role)) continue; // une suggestion par genre de salle
    vus.add(p.role);
    const rencontre = s.r ? pick(s.r, rng).map(([id, n]) => ({ id, n })) : [];
    const piege = s.p ? pick(s.p, rng) : null;
    out.push({ n: p.n, id: p.id, role: p.role, nom: p.nom, rencontre, piege });
  }
  return out;
}
/** Une ligne de suggestion : « Rencontre : 2 × Guard (Garde) ; Piège : Hidden Pit (Fosse dissimulée) ». */
export function texteSuggestion(s, lang, t) {
  const bouts = [];
  if (s.rencontre.length) bouts.push(`${t('lieu.body.encounter')} ${s.rencontre.map((x) => `${x.n} × ${nomCreature(x.id, lang)}`).join(', ')}`);
  if (s.piege) bouts.push(`${t('lieu.body.trap')} ${nomPiege(s.piege, lang)}`);
  return bouts.join(lang === 'en' ? '; ' : ' ; ');
}

// ------------------------------------------------------------ rumeurs
const RUMEURS = {
  fr: ['La herse s’est abaissée toute seule trois nuits de suite.', 'Le puits de la cour communique avec les douves, dit le palefrenier.', 'Un ancien geôlier jure qu’un cachot n’a jamais été vidé.',
    'Le seigneur a fait murer une porte du donjon l’hiver dernier.', 'Les sentinelles refusent de monter seules au sommet du donjon après minuit.', 'On paie double le forgeron pour des fers qui ne sont pas des fers à cheval.',
    'Un trésor de guerre dort sous la chapelle, du temps de l’ancien seigneur.', 'La garnison attend une relève qui ne vient pas.', 'Une dame en gris traverse le chemin de ronde sans laisser de traces dans la neige.',
    'Les cuisines commandent deux fois plus de pain qu’il n’y a de bouches au château.'],
  en: ['The portcullis dropped by itself three nights in a row.', 'The stable hand says the well in the bailey connects to the moat.', 'A former jailer swears one cell was never emptied.',
    'The lord had a door of the keep walled up last winter.', 'The sentries refuse to climb to the keep roof alone after midnight.', 'The smith is paid double for irons that are not horseshoes.',
    'A war chest from the old lord’s day lies beneath the chapel.', 'The garrison is waiting for relief that never comes.', 'A lady in grey walks the wall walk without leaving prints in the snow.',
    'The kitchens order twice as much bread as there are mouths in the castle.'],
};
/** Deux ou trois rumeurs : table du MJ « Rumeurs » s'il en a une, sinon la table du château. */
export function rumeursChateau(lang, rng, tables = []) {
  const n = 2 + (rng() < 0.5 ? 1 : 0);
  const t = findTable(tables, 'Rumeurs') || findTable(tables, 'Rumors') || findTable(tables, 'Rumeur') || findTable(tables, 'Rumor');
  const pool = [...RUMEURS[lang === 'en' ? 'en' : 'fr']];
  const out = [];
  for (let k = 0; k < n * 4 && out.length < n; k++) {
    let txt = '';
    if (t) { try { const r = rollTable(t, { tables, rng }); txt = String(r?.text || r?.result || r || '').trim(); } catch { txt = ''; } }
    if (!txt) txt = pool.splice(Math.floor(rng() * pool.length) % pool.length, 1)[0] || '';
    if (txt && !out.includes(txt)) out.push(txt);
  }
  return out;
}

/**
 * Contenu d'un château (reproductible : rng tiré de la graine par contenuLieu). o : { variante, taille, lang, tables,
 * pieces (pièces du plan, pour les salles notables) }.
 */
export function contenuChateau(o, rng) {
  const lang = o.lang === 'en' ? 'en' : 'fr';
  const v = ['manoir', 'chateau', 'citadelle'].includes(o.variante) ? o.variante : 'chateau';
  const nom = nomChateau(v, lang, rng);
  const personnel = personnelChateau(v, lang, rng);
  const garnison = garnisonChateau(v, o.taille);
  const rumeurs = rumeursChateau(lang, rng, o.tables || []);
  const salles = sallesChateau(o.pieces, rng);
  return { nom, lang, personnel, menu: [], rumeurs, boutique: null, garnison, salles, attribution: RULESETS.srd52[lang === 'en' ? 'attribution' : 'attributionFr'] };
}
