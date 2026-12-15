// Schémas de domaine du champ `data` des entrées (BK3) : un schéma zod par type d'entrée (les 39 de
// services/entries.js TYPES), version des données et mise à niveau des anciennes formes.
//
// Ce que décrivent les schémas : les clés documentées dans docs/API.md (« Conventions de data par type ») et dans les
// en-têtes des modules partagés (shared/mapdata.js, scenes.js, followers.js, traps.js…). Ils refusent ce qui est
// clairement faux (type JSON, liste fermée, adresse non https) ; tout champ inconnu est gardé tel quel. Les types tenus
// par un service (sondage, plan, ambiance, suivant, piège, intermède) sont déjà normalisés par leur module partagé :
// leur schéma ne vérifie que la forme générale.
//
// Version des données : `data._v` (entier ; absent = 0, données d'avant la 2.13). La mise à niveau (monterDonnees) est
// pure, faite à la lecture (services/entries.js present) et avant chaque écriture ; elle ne perd rien (une ancienne
// valeur libre qui n'a pas d'équivalent reste telle quelle). `_v` ne sort jamais du serveur (present le retire).
import { z, texte, nombre, entier, bool, id, parmi, date, heure, instant, https, liste, listeBrute, objet, objetBrut, dico, ou, lien } from './outils.js';
import { npcAttitude, CREATURE_STATUSES, creatureStatus, IMAGE_LICENSES } from '../../shared/statuts.js';
import { TYPES_LIEU, TAILLES_LIEU } from '../../shared/ville-donnees.js';

/** Version actuelle des données d'entrée. */
export const VERSION_DONNEES = 1;
/** Clé de version dans data (jamais `v` : le plan de séance a déjà son propre `v`). */
export const CLE_VERSION = '_v';

const texteOuNombre = () => ou(texte(), nombre());

/** Champs communs à tous les types (docs/API.md : tags, portrait, résumé, crédit de l'image). */
const COMMUN = {
  [CLE_VERSION]: entier(0, 1000),
  tags: liste(texteOuNombre()),
  portrait: id(),
  summary: texte(),
  portraitAlt: texte(), portraitCredit: texte(), portraitSource: https(), portraitLicense: parmi(IMAGE_LICENSES),
  // 4.2 (contenu-bilingue) : langue de l'original. La traduction (data.trad) n'est pas décrite ici : tenue par
  // services/entries.js (écrite seulement par le champ `trad` d'une écriture, montrée à part, jamais dans `data`).
  lang: parmi(['fr', 'en']),
};
/** Schéma d'un type : champs communs + champs du type, champs inconnus gardés ; une source d'image demande un crédit. */
const type = (champs = {}) => z.looseObject({ ...COMMUN, ...champs }, { error: 'objet attendu' }).superRefine((d, ctx) => {
  if (typeof d.portraitSource === 'string' && d.portraitSource.trim() && !String(d.portraitCredit ?? '').trim()) ctx.addIssue({ code: 'custom', path: ['portraitSource'], message: 'une source demande un crédit' });
});

const STATUTS = {
  quest: ['open', 'active', 'done', 'abandoned', 'personal'],
  session: ['planned', 'live', 'ended', 'cancelled'],
  expedition: ['proposed', 'scheduled', 'done', 'cancelled'],
  verdict: ['open', 'confirmed', 'debunked'],
  event: ['note', 'loot', 'kill', 'quote', 'clue', 'npc', 'place', 'death', 'level', 'rest', 'other'],
  downtime: ['pending', 'progress', 'done', 'rejected', 'cancelled'],
  activite: ['craft', 'learn', 'work', 'rumors', 'shop', 'other'],
  plan: ['draft', 'live', 'closed'],
};

/** Un schéma par type d'entrée. */
export const SCHEMAS_DONNEES = Object.freeze({
  note: type({ kind: texte(), sessionId: id(), expeditionId: id(), testimony: bool(), snapshot: objetBrut(), bodyHash: texte(), threads: liste(), secrets: liste(),
    asset: id(), durationS: nombre(0, 600), mime: texte(), size: entier(0) }), // asset…size : note vocale (3.2, JO9)
  // attitude : texte libre documenté (« amical, neutre, hostile… ») ; un mot reconnu est rangé sous son identifiant (NPC_ATTITUDES)
  npc: type({ role: texte(), place: lien(), attitude: texte(), alive: bool(), faction: lien() }),
  place: type({ region: texte(), map: objet({ mapId: id(), x: nombre(), y: nombre() }) }),
  faction: type({ reputation: dico(nombre(-3, 3)), motto: texte() }),
  item: type({ holder: texte(), magic: bool(), nameEn: texte(), item: objet({ cat: texte(), type: texte(), rarity: texte(), weight: nombre(), value: nombre(), bonuses: liste(), charges: objetBrut() }) }),
  quest: type({ status: parmi(STATUTS.quest), participants: liste(id()), giver: lien(), reward: texteOuNombre(), personal: bool(), faction: lien() }),
  clue: type(),
  creature: type({ srd: objet({ kind: texte(), id: texte() }), status: parmi(CREATURE_STATUSES), statusNote: texte(), count: nombre(0), srdShown: bool() }),
  session: type({
    status: parmi(STATUTS.session), number: nombre(), date: date(), time: heure(), startedAt: instant(), endedAt: instant(), present: liste(id()), characters: liste(id()),
    recap: texte(), slackPostedAt: instant(), recapCard: objetBrut(), expeditionId: id(), pause: objetBrut(), pauses: listeBrute(),
  }),
  event: type({ kind: parmi(STATUTS.event), at: instant() }),
  rumor: type({ status: parmi(STATUTS.verdict), source: texte() }),
  quote: type({ author: texte(), sessionId: id() }),
  // 3.1 (MJ10) : document en morceaux (nombre), morceau (rang, place), énigme (tenue par services/morceaux.js)
  handout: type({ assetId: id(), revealAt: instant(), pieces: objet({ n: entier(0, 12) }), piece: objetBrut(), riddle: objetBrut() }),
  loot: type({
    coins: dico(nombre(0)), participants: liste(id()), tithe: nombre(0, 1), split: objetBrut(), settled: bool(), sessionId: id(), fromEvent: id(), followers: listeBrute(),
    // 3.2 (VP27) : rareté (lueur du butin qui s'ouvre) ; objet non identifié (son nom est l'apparence, son secret gardé)
    items: liste(objet({ name: texteOuNombre(), value: nombre(), qty: nombre(), carrier: texte(), magic: bool(), attuned: texte(), keep: bool(), rarity: texte(), unknown: bool() })),
  }),
  collection: type({ fields: liste(texte()), icon: texte(), template: texte(), schema: liste(objet({ key: texte(), type: texte(), label: texte() })), groupBy: texte(), summary: objetBrut(), related: liste(id()), stock: objetBrut() }),
  collection_item: type({ n: nombre() }),
  map: type({
    image: id(), playerImage: id(), width: nombre(0), height: nombre(0), grid: objetBrut(), fog: objetBrut(), gen: objetBrut(), board: objetBrut(), region: objetBrut(), dungeon: objetBrut(),
    labels: listeBrute(), symbols: listeBrute(), rooms: listeBrute(), notes: ou(objetBrut(), listeBrute()),
    // 3.1 (MJ5) : niveau dans l'atlas (shared/atlas.js NIVEAUX ; absent = déduit de la grille)
    level: parmi(['world', 'region', 'city', 'dungeon']),
    // 4.0 (lieux-ville) : dessin vectoriel d'une ville générée (vérifié en détail par shared/ville-donnees.js)
    ville: objetBrut(),
    // 4.3 (cartographes) : carte des joueurs (calque des membres, vérifié en détail par shared/calque.js ; écrit
    // seulement par services/calque.js) ; joueurs : carte des joueurs seule (fond vierge ou image déposée, sans carte du MJ)
    calque: objetBrut(), joueurs: bool(),
  }),
  pin: type({ x: nombre(), y: nombre(), entryId: id(), revealed: bool(), path: listeBrute(),
    // 4.0 (lieux-ville) : lieu notable d'une ville (bâtiment où l'on entre)
    lieu: objet({ type: parmi(TYPES_LIEU), variante: texte(), taille: parmi(TAILLES_LIEU), graine: texte(), nom: texte(), auto: bool(), ref: texte() }) }),
  expedition: type({
    status: parmi(STATUTS.expedition), goal: texte(), date: date(), time: heure(), max: nombre(0), gmApproved: bool(), sessionId: id(), reportId: id(),
    signups: liste(objet({ userId: id(), characterId: id(), at: instant() })), route: objetBrut(), packing: objetBrut(), gm: objetBrut(), handover: objetBrut(), chronicler: objetBrut(),
  }),
  question: type({ resolved: bool(), answer: texte() }),
  relation: type({ from: id(), to: id(), attitude: nombre(-3, 3), note: texte() }),
  stash: type({ items: liste(objet({ id: id(), name: texteOuNombre(), qty: nombre(), note: texte(), holder: texte() })) }),
  theory: type({ status: parmi(STATUTS.verdict), source: texte() }),
  calendar: type({ slots: liste(objet({ date: date(), time: heure() })), answers: dico(dico(parmi(['yes', 'maybe', 'no']))) }),
  debt: type({ from: id(), to: id(), cp: entier(), reason: texte(), settled: bool() }),
  // 3.1 (VP39) : titre maison du MJ (kind 'title', chars : personnages qui le portent ; services/prestige.js)
  achievement: type({ icon: texte(), earnedAt: instant(), by: liste(id()), kind: parmi(['title']), chars: liste(id()) }),
  encounter: type({ monsters: liste(objet({ srd: lien(), name: texteOuNombre(), count: nombre(0) })), notes: texte() }),
  reminder: type({ due: instant(), done: bool(), gameAt: nombre(), firedAt: instant() }),
  counter: type({ value: nombre(), step: nombre(), start: nombre() }),
  table: type({ rows: liste(objet({ text: texteOuNombre(), w: nombre(0) })) }),
  list: type({ items: liste(objet({ k: texte(), id: texte(), n: texte(), fr: texte(), note: texte() })) }),
  shop: type({ size: parmi(['hamlet', 'village', 'town', 'city', 'metropolis']), kind: parmi(['general', 'smith', 'alchemist', 'arcane']), markup: parmi(['cheap', 'fair', 'dear']), keeper: texte(), lines: liste(objet({ k: texte(), id: texte(), cp: nombre(0), qty: nombre(0), sold: listeBrute() })) }),
  // 3.1 (lot 6, MJ4) : faction et quête reliées, rythme entre deux sessions, conséquence quand elle est pleine
  clock: type({ segments: entier(1, 24), filled: entier(0, 24), faction: lien(), quest: lien(), pace: objet({ per: parmi(['session', 'days']), n: entier(1, 8), every: entier(1, 365) }), consequence: texte() }),
  downtime: type({ characterId: id(), activity: parmi(STATUTS.activite), status: parmi(STATUTS.downtime), log: listeBrute() }),
  trap: type({ fx: objetBrut(), tiers: listeBrute(), checks: listeBrute(), conds: listeBrute() }),
  poll: type({ options: liste(texte()), secret: bool(), duration: entier(0), openedAt: instant(), endsAt: instant(), closedAt: instant(), between: bool() }), // 3.2 (JO10) : between, sondage entre deux soirées
  plan: type({ v: nombre(), status: parmi(STATUTS.plan), sessionId: id(), expeditionId: id(), current: id(), scenes: listeBrute(), clues: listeBrute(), found: listeBrute() }),
  ambiance: type({ tracks: listeBrute(), trigger: parmi(['opening', 'combat']) }),
  follower: type({ role: texte(), status: texte(), cr: objetBrut(), dues: listeBrute(), past: listeBrute(), shares: listeBrute() }),
});

// ------------------------------------------------------------ mise à niveau

const LICENCES = { 'domaine public': 'pd', 'public domain': 'pd', 'cc-0': 'cc0', 'cc-by': 'cc-by', 'cc-by-sa': 'cc-by-sa', 'own': 'own', 'moi': 'own', 'perso': 'own' };
/** Licence d'image reconnue d'un texte libre (« CC BY-SA 4.0 » → cc-by-sa), sinon null. */
export function licenceConnue(v) {
  if (typeof v !== 'string' || !v.trim()) return null;
  if (IMAGE_LICENSES.includes(v)) return v;
  const n = v.trim().toLowerCase().replace(/\s+\d+(?:\.\d+)*$/, '').replace(/[\s_]+/g, '-');
  if (IMAGE_LICENSES.includes(n)) return n;
  return LICENCES[n] || LICENCES[v.trim().toLowerCase()] || null;
}

/**
 * Étapes de mise à niveau, dans l'ordre : `vers` = version obtenue. Chaque étape reçoit une copie qu'elle peut modifier.
 * 0 → 1 (2.13) : anciennes valeurs libres des listes fermées lues comme le client les lisait déjà (statut de créature
 * « Vaincu » → defeated, « heard » de la 1.x → rumor ; attitude « amical » → friendly ; licence « CC BY 4.0 » → cc-by) ;
 * étiquettes saisies en un seul texte (« a, b ») → liste. Une valeur sans équivalent reste telle quelle.
 */
export const MONTEES = Object.freeze([
  {
    vers: 1,
    monter(t, d) {
      if (typeof d.tags === 'string') d.tags = d.tags.split(',').map((x) => x.trim()).filter(Boolean);
      if (d.portraitLicense !== undefined) { const l = licenceConnue(d.portraitLicense); if (l) d.portraitLicense = l; }
      if (t === 'creature' && typeof d.status === 'string') { const s = creatureStatus(d.status); if (s) d.status = s; }
      if (t === 'npc' && typeof d.attitude === 'string') { const a = npcAttitude(d.attitude); if (a) d.attitude = a; }
      return d;
    },
  },
]);

/** Version d'une data (0 sans numéro). */
export const versionDe = (d) => (d && typeof d === 'object' && Number.isInteger(d[CLE_VERSION]) ? d[CLE_VERSION] : 0);

/**
 * Mise à niveau d'une data à la version actuelle : renvoie la même data si elle y est déjà (aucune copie), sinon une
 * copie montée (numéro de version compris). Une data qui n'est pas un objet est rendue telle quelle.
 * @param {string} t type d'entrée
 * @param {any} data
 * @param {{ toujours?: boolean }} [o] toujours : passe les étapes même à la version actuelle (écriture : une valeur
 *   libre envoyée par le connecteur ou une ancienne copie du client est lue comme une ancienne donnée)
 */
export function monterDonnees(t, data, { toujours = false } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const v = versionDe(data);
  if (v >= VERSION_DONNEES && !toujours) return data;
  let d = { ...data };
  for (const m of MONTEES) if (toujours || m.vers > v) d = m.monter(t, d) || d;
  // à l'écriture, le numéro est toujours celui du serveur (jamais un numéro envoyé par un client)
  d[CLE_VERSION] = toujours ? VERSION_DONNEES : Math.max(v, VERSION_DONNEES);
  return d;
}

/** Data montrée hors du serveur : sans le numéro de version (copie seulement s'il y en a un). */
export function sansVersion(d) {
  if (!d || typeof d !== 'object' || !(CLE_VERSION in d)) return d;
  const { [CLE_VERSION]: _v, ...rest } = d;
  return rest;
}
