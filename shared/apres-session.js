/* « Après la session » (4.0, chantier table-joueurs-2) : repérage SANS IA dans des notes collées après une session.
   Module pur, partagé par le serveur (services/apres-session.js), le client et les tests (ni DOM ni Node).

   - reperer(texte, index, o) : noms déjà connus (fiches lisibles par le lecteur, titre reconnu mot à mot, sans accents
     ni casse ; les titres les plus longs d'abord ; un titre d'un seul mot seulement s'il commence par une majuscule
     dans le texte) et noms nouveaux proposés (suites de mots à majuscule hors début de phrase, mots vides FR/EN, jours,
     mois, membres et personnages écartés ; type proposé par indice : « taverne », « à X » → lieu, « guilde » → faction,
     « épée » → objet, « quête » → quête, sinon PNJ) ;
   - lier(texte, cibles) : première occurrence de chaque nom remplacée par [[entry:<id>|<nom tel qu'écrit>]], jamais
     dans le code, un lien déjà posé ou un lien Markdown.
   Le texte des membres est une donnée : il n'est jamais interprété, seulement découpé en mots. */
import { plier } from './recherche.js';

/** Types qu'« Après la session » sait créer (pages de la base commune). */
export const TYPES_NOUVEAUX = Object.freeze(['npc', 'place', 'faction', 'item', 'quest']);
/** Types reconnus comme « déjà connus » (ceux des liens automatiques, AUTOLINK_TYPES des entrées). */
export const TYPES_CONNUS = Object.freeze(['npc', 'place', 'faction', 'item', 'quest', 'creature', 'clue']);
export const MAX_TEXTE = 20000;
export const MAX_NOUVEAUX = 40;
export const MAX_CREER = 30;
export const MAX_NOM = 80;

const MOT = /[\p{L}\p{N}]+/gu;
const MAJ = /^\p{Lu}/u;
/** Ce qui peut séparer deux mots d'un même nom (espaces, trait d'union, apostrophe) ; toute autre marque coupe. */
const LIANT = /^[ \t '’-]{1,3}$/u;
const FIN_PHRASE = /[.!?…:;\n•*#>(\[«"“]\s*$/u;

const liste = (s) => new Set(s.split(/\s+/).filter(Boolean).map(plier));
/** Mots vides et mots de récit qui commencent souvent une phrase (FR et EN), pliés. */
export const MOTS_VIDES = liste(`le la les l un une des du de d au aux ce cet cette ces il elle ils elles on nous vous je tu j me te se
  mais et ou donc or ni car puis ensuite alors apres avant pendant quand lorsque comme si en dans sur sous avec sans pour par chez vers
  enfin finalement soudain la ici oui non bref tout tous toute toutes chaque notre nos votre vos leur leurs mon ma mes ton ta tes son sa ses
  cela ceci ca celui celle ceux qui que quoi dont ou aujourd hier demain matin soir nuit midi minuit premier premiere deuxieme dernier
  derniere arrives arrivee arrive heureusement malheureusement plus moins tres trop deja encore toujours jamais personne rien quelqu
  session seance mj pj pnj partie groupe compagnie equipe
  the a an we they he she it i you then after before when while but and or so in on at to from with without for by into onto over
  finally suddenly there here yes no this that these those our their his her my your its all every each some today yesterday tomorrow
  morning evening night first second last later meanwhile also still never nobody nothing session gm dm pc npc party group team`);
/** Jours et mois (FR et EN), pliés : jamais proposés comme des noms. */
export const CALENDRIER = liste(`lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre
  octobre novembre decembre monday tuesday wednesday thursday friday saturday sunday january february march april may june july
  august september october november december`);
/** Petits mots qui peuvent lier les mots d'un nom propre (« Ordre de la Rose », « Lady of the Lake »). */
const PARTICULES = liste('de du des d la le l les of the von van del della di da y');
/** Mots qui mettent sur la voie d'un type (dans le nom ou juste avant), pliés. */
const INDICES = {
  place: liste(`taverne auberge ville village cite chateau tour foret bois mont montagne montagnes colline temple sanctuaire grotte caverne port ile lac
    riviere fleuve marais rue place quartier mine donjon crypte ruines fort forteresse citadelle manoir domaine royaume duche comte vallee col
    pont route chemin plaine desert cimetiere bibliotheque taverne echoppe marche phare abbaye monastere tombeau
    tavern inn city town village castle tower forest woods mount mountain mountains hill temple shrine cave cavern harbor harbour port island lake
    river swamp marsh street square district mine dungeon crypt ruins fort fortress citadel manor estate kingdom valley pass bridge road plain
    desert graveyard cemetery library market lighthouse abbey monastery tomb keep`),
  faction: liste(`guilde ordre confrerie clan culte compagnie alliance cercle conseil maison secte bande gang federation empire
    guild order brotherhood sisterhood clan cult company alliance circle council house sect band gang federation empire`),
  item: liste(`epee anneau amulette baton baguette dague arc bouclier armure potion parchemin grimoire relique couronne gemme cle hache
    marteau lance cape bottes gants heaume collier talisman orbe
    sword ring amulet staff wand dagger bow shield armor armour potion scroll tome relic crown gem key axe hammer spear cloak boots gloves
    helm necklace talisman orb`),
  quest: liste('quete mission contrat quest mission contract bounty'),
};
/** Mots juste avant un nom qui en font un lieu (« vers Port-Lys », « in Waterdeep ») ; « à » seulement après un verbe
 * de déplacement (« arrivons à Phandalin », mais « vend une potion à Grimbold »). */
const PREPOS_LIEU = liste('au aux vers depuis jusqu en in near towards toward into');
const DEPLACEMENT = /^(arriv|part|all|vont|va|rend|retourn|rentr|voyag|fil|march|rejoign|mont|descend|entr|sort|fuy|fui|arrive|went|go|travel|head|return|ride|rode|sail)/;

/** Mots d'un texte avec leur place : [{ m (plié), o (tel qu'écrit), debut, fin }]. */
export function mots(texte) {
  const s = String(texte ?? '');
  const out = [];
  for (const x of s.matchAll(MOT)) out.push({ m: plier(x[0]), o: x[0], debut: x.index, fin: x.index + x[0].length });
  return out;
}
const motsPlies = (t) => mots(t).map((x) => x.m);
const ARTICLES = liste('le la les l un une the a an');

/**
 * Variantes de recherche d'un titre : le titre entier, et sans son article de tête quand il reste au moins 4 lettres
 * (« Le Poney qui tousse » se reconnaît aussi dans « au Poney qui tousse »).
 * @param {string} titre
 */
export function variantes(titre) {
  const w = motsPlies(titre);
  if (!w.length || w.join('').length < 3) return [];
  const out = [w];
  if (w.length > 1 && ARTICLES.has(w[0]) && w.slice(1).join('').length >= 4) out.push(w.slice(1));
  return out;
}

/** Zones protégées d'un texte (code en ligne, liens d'entrée, liens Markdown) : [debut, fin[. @param {string} s */
export function zonesProtegees(s) {
  const out = [];
  for (const x of String(s).matchAll(/\[\[[^\]\n]{0,300}\]\]|`[^`\n]{0,500}`|\[[^\]\n]{0,300}\]\([^)\n]{0,500}\)/g)) out.push([x.index, x.index + x[0].length]);
  return out;
}
const dans = (zones, a, b) => zones.some(([x, y]) => a < y && b > x);

/**
 * Occurrences des fiches connues dans les mots du texte, sans chevauchement, les plus longs titres d'abord.
 * @param {ReturnType<typeof mots>} w
 * @param {{ id: string, title: string, type: string, visibility?: string }[]} index
 * @param {[number, number][]} zones
 */
function occurrences(w, index, zones, s = '') {
  /** @type {Map<string, { mots: string[], e: any }[]>} */
  const parPremier = new Map();
  for (const e of index || []) {
    if (!e || !e.id || !e.title) continue;
    for (const v of variantes(e.title)) {
      if (!parPremier.has(v[0])) parPremier.set(v[0], []);
      parPremier.get(v[0]).push({ mots: v, e });
    }
  }
  for (const l of parPremier.values()) l.sort((a, b) => b.mots.length - a.mots.length);
  const out = [];
  for (let i = 0; i < w.length;) {
    const cands = parPremier.get(w[i].m) || [];
    let pris = null;
    for (const c of cands) {
      const n = c.mots.length;
      if (i + n > w.length) continue;
      let okMots = true;
      for (let k = 1; k < n && okMots; k++) if (w[i + k].m !== c.mots[k]) okMots = false;
      if (!okMots) continue;
      // un titre d'un seul mot (« Ombre ») : seulement écrit avec une majuscule dans le texte (nom propre), et pas comme
      // début d'un nom plus long (« Ombre Grise » est quelqu'un d'autre)
      if (n === 1 && (!MAJ.test(w[i].o) || (i + 1 < w.length && MAJ.test(w[i + 1].o) && !MOTS_VIDES.has(w[i + 1].m) && LIANT.test(s.slice(w[i].fin, w[i + 1].debut))))) continue;
      if (dans(zones, w[i].debut, w[i + n - 1].fin)) continue;
      if (pris && pris.n === n) { pris.entrees.push(c.e); continue; }
      if (!pris) pris = { n, entrees: [c.e] };
    }
    if (pris) { out.push({ i, n: pris.n, debut: w[i].debut, fin: w[i + pris.n - 1].fin, entrees: pris.entrees }); i += pris.n; } else i++;
  }
  return out;
}

/** Phrase autour d'une place du texte (extrait court, une seule ligne). */
function phraseAutour(s, debut, fin, max = 200) {
  let a = debut, b = fin;
  while (a > 0 && !/[.!?\n]/.test(s[a - 1]) && debut - a < max) a--;
  while (b < s.length && !/[.!?\n]/.test(s[b]) && b - fin < max) b++;
  if (b < s.length && /[.!?]/.test(s[b])) b++;
  return s.slice(a, b).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Type proposé pour un nom nouveau : indices dans le nom, puis juste avant lui (« la taverne du Dragon », « la quête
 * du Joyau Noir »), puis une préposition de lieu ; sinon PNJ. */
function typePropose(nomMots, avant) {
  for (const t of ['quest', 'faction', 'item', 'place']) if (nomMots.some((m) => INDICES[t].has(m))) return t;
  // l'indice juste avant le nom, éventuellement suivi de une ou deux particules (« de la »)
  const prec = [...avant];
  while (prec.length && PARTICULES.has(prec[prec.length - 1]) && prec.length > avant.length - 2) prec.pop();
  const indice = prec[prec.length - 1];
  if (indice) for (const t of ['quest', 'faction', 'item', 'place']) if (INDICES[t].has(indice)) return t;
  const juste = avant[avant.length - 1];
  if (juste && PREPOS_LIEU.has(juste)) return 'place';
  if (juste === 'a' && avant.length > 1 && DEPLACEMENT.test(avant[avant.length - 2])) return 'place';
  return 'npc';
}

/**
 * Repérage sans IA.
 * @param {string} texte notes collées (bornées à MAX_TEXTE)
 * @param {{ id: string, title: string, type: string, visibility?: string }[]} index fiches lisibles par le lecteur
 * @param {{ ignorer?: string[] }} [o] noms à ne jamais proposer (membres, personnages)
 * @returns {{ connus: { id: string, title: string, type: string, visibility: string, n: number, lien: boolean, ambigu: boolean, extrait: string }[],
 *   nouveaux: { nom: string, type: string, n: number, extrait: string }[] }}
 */
export function reperer(texte, index, { ignorer = [] } = {}) {
  const s = String(texte ?? '').slice(0, MAX_TEXTE);
  const w = mots(s);
  const zones = zonesProtegees(s);
  const occ = occurrences(w, index, zones, s);
  // connus : une fiche par entrée (ou par groupe de fiches au même titre : ambigu, sans lien)
  /** @type {Map<string, any>} */
  const connus = new Map();
  const pris = new Set();
  for (const o of occ) {
    for (let k = o.i; k < o.i + o.n; k++) pris.add(k);
    const publiques = o.entrees.filter((e) => (e.visibility || 'group') === 'group');
    const ambigu = o.entrees.length > 1 && publiques.length !== 1;
    const e = publiques.length === 1 ? publiques[0] : o.entrees[0];
    const cle = ambigu ? `?${o.entrees.map((x) => x.id).sort().join(',')}` : e.id;
    const deja = connus.get(cle);
    if (deja) { deja.n++; continue; }
    connus.set(cle, { id: e.id, title: e.title, type: e.type, visibility: e.visibility || 'group', n: 1, lien: !ambigu && (e.visibility || 'group') === 'group', ambigu, extrait: phraseAutour(s, o.debut, o.fin), ...(ambigu ? { ids: o.entrees.map((x) => x.id) } : {}) });
  }
  // nouveaux : suites de mots à majuscule
  const exclus = new Set();
  for (const n of ignorer) { const v = motsPlies(n); if (v.length) { exclus.add(v.join(' ')); for (const m of v) if (m.length > 2 && !MOTS_VIDES.has(m)) exclus.add(m); } }
  /** @type {Map<string, { nom: string, type: string, n: number, extrait: string, mots: string[], debut: number, horsDebut: boolean }>} */
  const nouveaux = new Map();
  const lie = (a, b) => LIANT.test(s.slice(w[a].fin, w[b].debut));
  const debutPhrase = (i) => i === 0 || FIN_PHRASE.test(s.slice(Math.max(0, w[i].debut - 4), w[i].debut)) || /^\s*[-–]\s*$/.test(s.slice(Math.max(0, w[i].debut - 3), w[i].debut));
  const nomPossible = (x) => MAJ.test(x.o) && !(x.o.length <= 4 && x.o === x.o.toUpperCase() && x.o.length > 1) && !/^\p{N}/u.test(x.o);
  for (let i = 0; i < w.length; i++) {
    if (pris.has(i) || !nomPossible(w[i]) || dans(zones, w[i].debut, w[i].fin)) continue;
    // suite : Maj (particules Maj)* ; les particules en tête ou en fin sont retirées
    let j = i;
    for (;;) {
      let k = j + 1, parts = 0;
      while (k < w.length && parts < 2 && PARTICULES.has(w[k].m) && !MAJ.test(w[k].o) && lie(k - 1, k)) { k++; parts++; }
      if (k < w.length && !pris.has(k) && nomPossible(w[k]) && lie(k - 1, k)) j = k; else break;
    }
    let a = i;
    const fin = j;
    // en tête : mots vides et particules capitalisés (« Le », « Puis ») retirés
    while (a <= fin && (MOTS_VIDES.has(w[a].m) || PARTICULES.has(w[a].m) || CALENDRIER.has(w[a].m))) a++;
    i = fin;
    if (a > fin) continue;
    const seg = w.slice(a, fin + 1);
    const pl = seg.map((x) => x.m);
    if (pl.every((m) => MOTS_VIDES.has(m) || CALENDRIER.has(m) || PARTICULES.has(m))) continue;
    const cle = pl.join(' ');
    if (exclus.has(cle) || (seg.length === 1 && exclus.has(pl[0]))) continue;
    const nom = s.slice(seg[0].debut, seg[seg.length - 1].fin).replace(/\s+/g, ' ').slice(0, MAX_NOM);
    const horsDebut = !debutPhrase(a);
    const deja = nouveaux.get(cle);
    if (deja) { deja.n++; deja.horsDebut = deja.horsDebut || horsDebut; continue; }
    nouveaux.set(cle, { nom, type: typePropose(pl, w.slice(Math.max(0, a - 3), a).map((x) => x.m)), n: 1, extrait: phraseAutour(s, seg[0].debut, seg[seg.length - 1].fin), mots: pl, debut: seg[0].debut, horsDebut });
  }
  // un mot seul en début de phrase n'est gardé que s'il revient ailleurs avec sa majuscule (« Arrivés », « Ensuite »…)
  let props = [...nouveaux.values()].filter((x) => x.mots.length > 1 || x.horsDebut);
  // « Sildar » et « Sildar Hallwinter » : le nom court est le même personnage
  const longs = props.filter((x) => x.mots.length > 1);
  props = props.filter((x) => x.mots.length > 1 || !longs.some((l) => l.mots[0] === x.mots[0] || l.mots[l.mots.length - 1] === x.mots[0]));
  props.sort((x, y) => x.debut - y.debut);
  return {
    connus: [...connus.values()],
    nouveaux: props.slice(0, MAX_NOUVEAUX).map(({ nom, type, n, extrait }) => ({ nom, type, n, extrait })),
  };
}

/**
 * Pose les liens : la première occurrence de chaque cible devient [[entry:<id>|<nom tel qu'écrit>]] (titres les plus
 * longs d'abord, sans chevauchement, jamais dans le code ni dans un lien déjà posé).
 * @param {string} texte
 * @param {{ id: string, title: string, type?: string }[]} cibles
 * @returns {{ texte: string, lies: string[] }}
 */
export function lier(texte, cibles) {
  const s = String(texte ?? '');
  const w = mots(s);
  const zones = zonesProtegees(s);
  const occ = occurrences(w, (cibles || []).map((c) => ({ ...c, type: c.type || 'npc', visibility: 'group' })), zones, s);
  const vus = new Set();
  const poses = [];
  for (const o of occ) {
    const e = o.entrees[0];
    if (o.entrees.length !== 1 || vus.has(e.id)) continue;
    vus.add(e.id);
    poses.push({ debut: o.debut, fin: o.fin, id: e.id });
  }
  let out = '';
  let last = 0;
  for (const p of poses) {
    const libelle = s.slice(p.debut, p.fin).replace(/[[\]|\n]/g, ' ');
    out += s.slice(last, p.debut) + `[[entry:${p.id}|${libelle}]]`;
    last = p.fin;
  }
  out += s.slice(last);
  return { texte: out, lies: [...vus] };
}

/** Nom proposé nettoyé (une ligne, borné) ; '' s'il n'en reste rien. @param {any} v */
export function nomPropre(v) {
  // eslint-disable-next-line no-control-regex
  return String(v ?? '').replace(/[\u0000-\u001f\u007f[\]|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NOM);
}
