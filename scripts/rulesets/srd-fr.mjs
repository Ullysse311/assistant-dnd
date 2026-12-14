#!/usr/bin/env node
/* SRD 5.2.1 officiel en français → données françaises du Grimoire (web/data/fr/*.json), à côté des données anglaises.
   Usage : node scripts/rulesets/srd-fr.mjs [--pdf <FR_SRD_CC_v5.2.1.pdf>] [--check]
   (pdftohtml requis ; variable FR_SRD_PDF ou --pdf pour le chemin du PDF ; --check : compare sans écrire).
   Genres : sorts, monstres, objets magiques, glossaire de règles, équipement ; srd-classes.json : dons, propriétés et
   bottes d'armes, poisons, classes (nom), aptitudes de classe et de sous-classe (par identifiant), sous-classes et espèces
   (aptitudes et traits dans l'ordre anglais), historiques (fichier français par section : { feats: { id: textes }, … }).

   - Lecture du PDF avec sa mise en forme (srd-fr-texte.mjs), découpage par genre : sorts, monstres, objets magiques,
     glossaire de règles.
   - Rapprochement avec les fiches anglaises par identifiant (les identifiants anglais ne changent pas) : chaque genre a
     sa signature (sort : niveau, école, classes, dés ; monstre : CA, PV, caractéristiques ; objet : rareté,
     harmonisation, dés ; règle : étiquette et nom), plus la ressemblance avec l'ancien nom français.
   - Sorties : web/data/fr/srd-<genre>.json = { id: { n, …textes } } (n = nom officiel) ; les noms français des fichiers
     anglais (`fr`) deviennent les noms officiels et l'ancien nom reste un alias de recherche (`alias` de srd-index.json,
     6e colonne). Rien n'est deviné : une fiche sans pendant sûr est une exception listée (EXCEPTIONS). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lirePdf, lireTable, paragraphes, titreEnLigne, mdOf, cle, frPdfPath, recoller } from './srd-fr-texte.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '../../web/data');

// ------------------------------------------------------------ outils
/** Lignes d'une plage de pages (incluses). */
const pages = (lignes, a, b) => lignes.filter((l) => l.page >= a && l.page <= b);
/** Découpe en entrées sur un style de titre : [{ titre, lignes }]. @param {any[]} lignes @param {string} st @param {{ stop?: (l: any) => boolean }} [o] */
function entrees(lignes, st, { stop } = {}) {
  const out = [];
  let cur = null;
  for (const l of lignes) {
    if (stop && stop(l)) { cur = null; continue; }
    if (l.st === st) { cur = { titre: l.text, ligne: l, lignes: [] }; out.push(cur); continue; }
    if (cur) cur.lignes.push(l);
  }
  return out;
}
const texte = (ps) => ps.map((p) => p.md).join('\n');
/** Dés et nombres d'un texte (signature indépendante de la langue : « 2d4 + 2 », DD 15…). */
export function des(s) {
  const out = [];
  for (const m of String(s || '').matchAll(/\b(\d+d\d+)\b/gi)) out.push(m[1].toLowerCase());
  return out;
}
const jaccard = (a, b) => {
  if (!a.length && !b.length) return 1;
  const A = new Map(); for (const x of a) A.set(x, (A.get(x) || 0) + 1);
  let inter = 0; const B = new Map(); for (const x of b) B.set(x, (B.get(x) || 0) + 1);
  for (const [k, v] of A) inter += Math.min(v, B.get(k) || 0);
  return inter / (a.length + b.length - inter);
};
const tri = (s) => { const k = ` ${cle(s)} `; const g = []; for (let i = 0; i < k.length - 2; i++) g.push(k.slice(i, i + 3)); return g; };
/** Ressemblance de deux noms (trigrammes, 0 à 1). */
export const ressemblance = (a, b) => (cle(a) === cle(b) ? 1 : jaccard(tri(a), tri(b)));

/** Appariement glouton par score décroissant (score null = impossible). Rend Map(idAnglais → fiche française). */
export function apparier(en, fr, score, { min = 0.3 } = {}) {
  const pairs = [];
  en.forEach((e, i) => fr.forEach((f, j) => { const s = score(e, f); if (s !== null && s >= min) pairs.push([s, i, j]); }));
  pairs.sort((a, b) => b[0] - a[0]);
  const ue = new Set(), uf = new Set(), out = new Map();
  for (const [, i, j] of pairs) { if (ue.has(i) || uf.has(j)) continue; ue.add(i); uf.add(j); out.set(en[i].id, fr[j]); }
  return out;
}

// ------------------------------------------------------------ sorts
const ECOLES = { abjuration: 'Abjuration', invocation: 'Conjuration', divination: 'Divination', enchantement: 'Enchantment', evocation: 'Evocation', illusion: 'Illusion', necromancie: 'Necromancy', transmutation: 'Transmutation' };
const CLASSES = { barde: 'Bard', clerc: 'Cleric', druide: 'Druid', ensorceleur: 'Sorcerer', magicien: 'Wizard', occultiste: 'Warlock', paladin: 'Paladin', rodeur: 'Ranger' };
const CHAMPS = { 'temps d incantation': 'ct', portee: 'rng', composantes: 'cmp', duree: 'dur' };

/** Sorts du PDF français : [{ n, lvl, sch, cls, ct, rng, cmp, mat, dur, d, hl, rit, conc }]. */
export function parseSorts(lignes) {
  const deb = lignes.find((l) => l.st === 'h2' && l.text === 'Description des sorts');
  const fin = lignes.find((l) => l.st === 'h1' && l.text === 'Glossaire de règles');
  const zone = pages(lignes, deb.page, fin.page - 1).filter((l) => !(l.page === deb.page && l.top < deb.top && l.col === deb.col));
  const out = [];
  for (const e of entrees(zone, 'h4')) {
    const ls = e.lignes.filter((l) => l.st === 'txt');
    const tete = [], champs = [], corps = [];
    for (const l of ls) {
      if (!champs.length && !corps.length && /Cambria/.test(l.fam) && l.size >= 15) { tete.push(l.text); continue; }
      if (!corps.length && /GillSans/.test(l.fam)) { champs.push(l); continue; }
      corps.push(l);
    }
    const t = tete.join(' ').replace(/\s+/g, ' ').replace(/(\d+)\s*(e|er)\s+niveau/, '$1$2 niveau');
    const m = /^(\S+)\s+(?:du (\d)(?:e|er) niveau|mineure?)\s*\((.+)\)$/.exec(t);
    if (!m) continue;
    const s = { n: e.titre, lvl: m[2] ? Number(m[2]) : 0, sch: ECOLES[cle(m[1])] || m[1], cls: m[3].split(/,\s*/).map((c) => CLASSES[cle(c)] || c).sort(), page: e.ligne.page };
    // champs : « Temps d’incantation : action », « Composantes : V, S, M (…) » sur une ou plusieurs lignes
    let k = null;
    for (const l of champs) {
      const mm = /^(Temps d’incantation|Portée|Composantes|Durée)\s*:\s*(.*)$/.exec(l.text);
      if (mm) { k = CHAMPS[cle(mm[1])]; s[k] = mm[2].trim(); continue; }
      if (k) s[k] = recoller(s[k], l.text.trim());
    }
    const cm = /^([^()]*?)(?:\s*\((.*)\))?$/s.exec(s.cmp || '');
    s.cmpTxt = s.cmp || '';
    s.mat = cm?.[2] || '';
    s.rit = /\brituel\b/i.test(s.ct || '');
    s.conc = /^Concentration/i.test(s.dur || '');
    const ps = paragraphes(corps);
    const hl = ps.findIndex((p) => /^\*\*Emplacement de niveau supérieur\.?\*\*/.test(p.md));
    s.d = texte(hl >= 0 ? ps.slice(0, hl) : ps);
    s.hl = hl >= 0 ? texte(ps.slice(hl)).replace(/^\*\*Emplacement de niveau supérieur\.?\*\*\s*/, '') : '';
    out.push(s);
  }
  return out;
}
const scoreSort = (e, f) => {
  if (e.lvl !== f.lvl || e.sch !== f.sch) return null;
  const cls = jaccard([...e.cls].sort(), f.cls);
  return 2 * ressemblance(e.fr, f.n) + cls + 0.5 * jaccard(des(e.d + e.hl), des(f.d + f.hl)) + (e.rit === f.rit ? 0.3 : 0) + (e.conc === f.conc ? 0.3 : 0);
};

// ------------------------------------------------------------ monstres
const SECTIONS = { traits: 'tr', actions: 'ac_', 'actions bonus': 'ba', reactions: 're', 'actions legendaires': 'la' };
const STATS = { ca: 'ac', initiative: 'init', pv: 'hp', vitesse: 'spd', competences: 'sk', sens: 'sen', langues: 'lng', fp: 'cr', resistances: 'res', immunites: 'imm', vulnerabilites: 'vul', equipement: 'gear', js: 'sv' };
const AB = ['for', 'dex', 'con', 'int', 'sag', 'cha'];

/** Profils de monstres du PDF français : [{ n, ty, ac, hp, ab, spd, sk, sen, lng, res, imm, vul, gear, cr, tr, ac_, ba, re, la }]. */
export function parseMonstres(lignes) {
  const deb = lignes.find((l) => l.st === 'h1' && l.text === 'Monstres de A à Z');
  const obj = lignes.find((l) => l.st === 'h2' && l.text === 'Objets magiques de A à Z');
  // profils des monstres, et profils joints à un objet magique (figurines merveilleuses : Mouche géante…)
  const zones = [...entrees(lignes.filter((l) => l.page >= obj.page && l.page < deb.page), 'h3', { stop: (l) => l.st !== 'h3' && l.st !== 'hs' && l.st !== 'txt' }),
    ...entrees(lignes.filter((l) => l.page >= deb.page), 'h3', { stop: (l) => l.st === 'h1' || l.st === 'h2' })];
  const out = [];
  for (const e of zones) {
    const m = { n: e.titre, page: e.ligne.page, ab: [] };
    let sec = null, stat = null;
    const corps = new Map();
    for (const l of e.lignes) {
      if (l.st === 'hs') { sec = SECTIONS[cle(l.text)] || null; if (sec) corps.set(sec, []); continue; }
      if (sec) { if (l.st === 'txt') corps.get(sec).push(l); continue; }
      if (l.st !== 'txt') continue;
      if (!m.ty && l.color === '#5a5757') { m.ty = l.text; continue; }
      if (/GillSans/.test(l.fam) && l.color === '#4a0508') {
        for (const mm of l.text.replace(/([A-Z])\s(or|ex|on|nt|ag|ha)\b/g, '$1$2').matchAll(/\b(For|Dex|Con|Int|Sag|Cha)\s*(\d+)/g)) m.ab[AB.indexOf(mm[1].toLowerCase())] = Number(mm[2]);
        continue;
      }
      if (l.color === '#4a0508') {
        const parts = l.html.split(/(?=<b>)/).filter((x) => x.replace(/<[^>]+>/g, '').trim());
        let lu = false;
        for (const part of parts) {
          const mm = /^<b>([^<]+)<\/b>(.*)$/s.exec(part.trim());
          const lab = mm ? cle(mm[1]) : '';
          if (mm && STATS[lab]) { stat = STATS[lab]; m[stat] = mdOf(mm[2]).replace(/^\*\*|\*\*$/g, '').trim(); lu = true; continue; }
          if (stat && !lu) m[stat] = recoller(m[stat], mdOf(part).trim());
          else if (stat) m[stat] = `${m[stat]} ${mdOf(part).trim()}`.trim();
        }
      }
    }
    m.ac = Number.parseInt(m.ac, 10);
    m.hp = Number.parseInt(m.hp, 10);
    for (const [k, ls] of corps) {
      const list = [];
      for (const p of paragraphes(ls)) {
        // listes de sorts d'« Incantation » (« À volonté : », « 1/jour chacun : ») : suite de l'entrée précédente
        const sous = list.length && (/^\*\*(À volonté|\d+\/jour( chacun)?)\s*:?\s*\*\*/i.test(p.md) || p.lignes[0].ind >= 7 || /^\*\*\d+(–\d+)?\.?\*\*/.test(p.md));
        const t = sous ? null : titreEnLigne(p.md);
        if (t) list.push(t);
        else if (k === 'la' && /^Utilisations d’action/i.test(p.md)) { const mm = /^(Utilisations d’action légendaire)\s*:\s*(.*)$/is.exec(p.md); list.push(mm ? [mm[1], mm[2]] : ['', p.md]); }
        else if (list.length) list[list.length - 1][1] = `${list[list.length - 1][1]}\n${p.md}`;
        else list.push(['', p.md]);
      }
      m[k] = list;
    }
    if (Number.isFinite(m.ac) && Number.isFinite(m.hp)) out.push(m);
  }
  return out;
}
/** Nombres d'un texte de capacité (bonus, dégâts, DD, dés, recharges) : signature commune à l'anglais et au français. */
const nombres = (s) => [...String(s || '').matchAll(/\d+d\d+|[+−-]?\d+/g)].map((m) => m[0].replace('−', '-'));
/**
 * Range les capacités françaises d'une section dans l'ordre des anglaises (le PDF français les classe par ordre
 * alphabétique français) : appariement par les nombres du texte, puis par la position. Seulement quand les deux
 * sections ont le même nombre de capacités ; sinon l'ordre du PDF est gardé (le combat garde alors les noms anglais).
 */
export function aligner(en, fr) {
  if (!Array.isArray(en) || !Array.isArray(fr) || en.length !== fr.length || en.length < 2) return { list: fr, ok: Array.isArray(en) && Array.isArray(fr) && en.length === fr.length };
  const pairs = [];
  // longueur du texte (le français est un peu plus long) : départage les capacités sans nombres
  const lon = (a, b) => { const x = String(a[1] || '').length * 1.15, y = String(b[1] || '').length; return 1 - Math.abs(x - y) / Math.max(x, y, 1); };
  en.forEach((a, i) => fr.forEach((b, j) => { const na = nombres(`${a[0]} ${a[1]}`), nb = nombres(`${b[0]} ${b[1]}`); pairs.push([jaccard(na, nb) + (na.length && nb.length ? 0 : -0.5) + 0.3 * lon(a, b) - Math.abs(i - j) * 0.001, i, j]); }));
  pairs.sort((x, y) => y[0] - x[0]);
  const ue = new Set(), uf = new Set(), out = new Array(en.length);
  for (const [sc, i, j] of pairs) { if (ue.has(i) || uf.has(j) || sc < 0.5) continue; ue.add(i); uf.add(j); out[i] = fr[j]; }
  const reste = fr.filter((_, j) => !uf.has(j));
  for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = reste.shift();
  return { list: out, ok: true };
}
const scoreMonstre = (e, f) => {
  if (e.legacy) return null;
  if (e.ac !== f.ac || e.hp !== f.hp) return null;
  const ab = e.ab.filter((x, i) => x === f.ab[i]).length / 6;
  return 2 * ab + ressemblance(e.fr, f.n) + ressemblance(e.n, f.n) * 0.3;
};

// ------------------------------------------------------------ objets magiques
const METAUX = { Silver: 'argent', Brass: 'airain', Bronze: 'bronze', Iron: 'fer' };
const RARETES = { 'peu courant': 'Uncommon', courant: 'Common', rare: 'Rare', 'tres rare': 'Very Rare', legendaire: 'Legendary', artefact: 'Artifact', 'rarete variable': 'Varies' };
/** Objets magiques du PDF français : [{ n, ty (ligne en italique), rar, att, d }]. */
export function parseObjets(lignes) {
  const deb = lignes.find((l) => l.st === 'h2' && l.text === 'Objets magiques de A à Z');
  const fin = lignes.find((l) => l.st === 'h1' && l.text === 'Monstres');
  const zone = lignes.filter((l) => (l.page > deb.page || (l.page === deb.page && (l.col > deb.col || l.top > deb.top))) && l.page < fin.page);
  const out = [];
  for (const e of entrees(zone, 'h4', { stop: (l) => l.st === 'h3' || l.st === 'h2' })) {
    const ls = e.lignes.filter((l) => l.st === 'txt');
    const tete = [];
    while (ls.length && /Cambria/.test(ls[0].fam) && ls[0].size >= 15 && /<i>/.test(ls[0].html)) tete.push(ls.shift().text);
    const ty = tete.join(' ').replace(/\s+/g, ' ').trim();
    const lc = cle(ty);
    const rar = Object.entries(RARETES).sort((a, b) => b[0].length - a[0].length).find(([k]) => new RegExp(`\\b${k}e?s?\\b`).test(lc));
    out.push({ n: e.titre, ty, rar: rar ? rar[1] : '', att: /harmonisation/i.test(ty), d: texte(paragraphes(ls)), page: e.ligne.page });
  }
  return out;
}
const scoreObjet = (e, f) => {
  const sim = Math.max(ressemblance(e.fr, f.n), 0.6 * ressemblance(e.n, f.n));
  const rar = f.rar && e.rar && (e.rar === f.rar || /varie/i.test(e.rar) || f.rar === 'Varies') ? 0.5 : 0;
  return 2 * sim + rar + (e.att === f.att ? 0.3 : 0) + 0.6 * jaccard(des(e.d), des(f.d));
};

// ------------------------------------------------------------ glossaire de règles
const GLOSSAIRE_MAIN = { 'g-save': 'JS', 'g-shape-shifting': 'Métamorphes' };
const ETIQ = { etat: 'Condition', action: 'Action', attitude: 'Attitude', danger: 'Hazard', 'zone d effet': 'Area of Effect' };
/** Glossaire de règles du PDF français : [{ n, tag, d }] (« À terre [État] » → n « À terre », tag Condition). */
export function parseGlossaire(lignes) {
  const deb = lignes.find((l) => l.st === 'h2' && l.text === 'Définitions des règles');
  const fin = lignes.find((l) => l.st === 'h1' && /^Boîte à outils/.test(l.text));
  const zone = lignes.filter((l) => (l.page > deb.page || (l.page === deb.page && (l.col > deb.col || l.top > deb.top))) && l.page < fin.page);
  const out = [];
  for (const e of entrees(zone, 'h4')) {
    const m = /^(.*?)\s*(?:\[(.+)\])?$/.exec(e.titre);
    out.push({ n: m[1].trim(), tag: m[2] ? ETIQ[cle(m[2])] || m[2] : '', d: texte(paragraphes(e.lignes.filter((l) => l.st === 'txt'))), page: e.ligne.page });
  }
  return out;
}
const scoreGlossaire = (e, f) => {
  if ((e.tag || '') !== (f.tag || '')) return null;
  return 2 * Math.max(...String(e.fr || '').split(' / ').map((x) => ressemblance(x, f.n))) + 0.3 * ressemblance(e.n, f.n) + 0.5 * jaccard(des(e.d), des(f.d));
};

// ------------------------------------------------------------ chapitres de règles (Comment jouer, Création, Boîte à outils)
/**
 * Fiches « regle » et « outil » (une section du livre chacune) → titre de la section dans le PDF français : [style, titre,
 * n° d'occurrence (défaut 1), nom affiché]. Style « box » : encadré (titre en petites capitales, texte en GillSans).
 * Le livre français range parfois les sections autrement (ordre alphabétique des effets d'environnement) : table écrite
 * à la main, chaque rapprochement vérifié sur le texte.
 */
export const SECTIONS_REGLES = {
  'r-ability-scores-ility-scores': ['h3', 'Valeurs de caractéristique'],
  'r-ability-modifiers-ty-modifiers': ['h3', 'Modificateurs de caractéristique'],
  'r-ability-checks-ility-checks': ['h3', 'Tests de caractéristique'],
  'r-saving-throws-saving-throw': ['h3', 'Jets de sauvegarde'],
  'r-attack-rolls-attack-rolls': ['h3', 'Jets d’attaque'],
  'r-advantage-disadvantage-disadvantage': ['h3', 'Avantage et Désavantage'],
  'r-the-bonus-doesnt-stack-s-dont-stack': ['h3', 'Le bonus ne se cumule pas'],
  'r-skill-proficiencies-roficiencies': ['h3', 'Maîtrises de compétence'],
  'r-saving-throw-proficiencies-roficiencies': ['h3', 'Maîtrise des jets de sauvegarde'],
  'r-equipment-proficiencies-roficiencies': ['h3', 'Maîtrises d’équipement'],
  'r-roleplaying-roleplaying': ['h3', 'Interprétation'],
  'r-social-interaction-ability-checks': ['h3', 'Tests de caractéristique', 2],
  'r-adventuring-equipment-ng-equipment': ['h3', 'Matériel d’aventure'],
  'r-vision-and-light-on-and-light': ['h3', 'Vision et éclairage'],
  'r-hiding-ation-hiding': ['h3', 'Se cacher'],
  'r-interacting-with-objects-with-objects': ['h3', 'Interagir avec des objets'],
  'r-marching-order-rching-order': ['box', 'ordre de marche', 1, 'Ordre de marche'],
  'r-hazards-tion-hazards': ['h3', 'Dangers'],
  'r-travel-ation-travel': ['h3', 'Voyage'],
  'r-the-order-of-combat-er-of-combat': ['h3', 'L’ordre du combat'],
  'r-playing-on-a-grid-ng-on-a-grid': ['box', 'jeu sur quadrillage', 1, 'Jeu sur quadrillage'],
  'r-movement-and-position-and-position': ['h3', 'Déplacement et position'],
  'r-making-an-attack-ng-an-attack': ['h3', 'Effectuer une attaque'],
  'r-unseen-attackers-and-targets-s-and-target': ['box', 'assaillants et cibles non visibles', 1, 'Assaillants et cibles non visibles'],
  'r-cover-combat-cover': ['h3', 'Abri'],
  'r-ranged-attacks-nged-attacks': ['h3', 'Attaques à distance'],
  'r-melee-attacks-elee-attacks': ['h3', 'Attaques de corps à corps'],
  'r-mounted-combat-unted-combat': ['h3', 'Combat monté'],
  'r-underwater-combat-water-combat': ['h3', 'Combat subaquatique'],
  'r-hit-points-g-hit-points': ['h3', 'Points de vie'],
  'r-resting-ling-resting': ['box', 'repos', 1, 'Repos'],
  'r-damage-rolls-damage-rolls': ['h3', 'Jets de dégâts'],
  'r-critical-hits-ritical-hits': ['h3', 'Coups critiques'],
  'r-saving-throws-and-damage-s-and-damage': ['h3', 'Jets de sauvegarde et dégâts'],
  'r-damage-types-damage-types': ['h3', 'Types de dégâts'],
  'r-resistance-and-vulnerability-ulnerability': ['h3', 'Résistances et Vulnérabilités'],
  'r-immunity-ing-immunity': ['h3', 'Immunité'],
  'r-healing-ling-healing': ['h3', 'Soins'],
  'r-knocking-out-a-creature-t-a-creature': ['box', 'assommer une créature', 1, 'Assommer une créature'],
  'r-dropping-to-0-hit-points-o-hit-points': ['h3', 'Tomber à 0 point de vie'],
  'r-temporary-hit-points-y-hit-points': ['h3', 'Points de vie temporaires'],
  'r-step-1-choose-class-choose-class': ['h3', 'Étape 1. Choisissez une classe'],
  'r-step-2-character-origin-acter-origin': ['h3', 'Étape 2. Origines du personnage'],
  'r-step-3-ability-scores-ility-scores': ['h3', 'Étape 3. Valeurs de caractéristique'],
  'r-step-4-alignment-er-alignment': ['h3', 'Étape 4. Alignement'],
  'r-step-5-character-creation-details-tion-details': ['h3', 'Étape 5. Détails du personnage'],
  'r-gaining-a-level-ning-a-level': ['h3', 'Acquisition d’un niveau'],
  'r-starting-at-higher-levels-igher-levels': ['h2', 'Commencer à plus haut niveau'],
  't-travel-pace': ['h2', 'Allure de voyage'],
  't-good-roads': ['h3', 'Qualité des routes'],
  't-slower-travelers': ['h3', 'Voyageurs lents'],
  't-extended-travel': ['h3', 'Voyage prolongé'],
  't-special-movement': ['h3', 'Déplacement spécial'],
  't-vehicles': ['h3', 'Véhicules'],
  't-creating-a-background': ['h2', 'Conception d’historique'],
  't-1-choose-abilities': ['h3', '1. Choix des caractéristiques'],
  't-2-choose-a-feat': ['h3', '2. Choix d’un don'],
  't-3-choose-skill-proficiencies': ['h3', '3. Choix des maîtrises de compétence'],
  't-4-choose-a-tool-proficiency': ['h3', '4. Choix d’une maîtrise d’outils'],
  't-5-choose-equipment': ['h3', '5. Choix de l’équipement'],
  't-curses-and-magical-contagions': ['h2', 'Malédictions et contagions magiques'],
  't-curses': ['h3', 'Malédictions'],
  't-magical-contagions': ['h3', 'Contagions magiques'],
  't-deep-water': ['h3', 'Profondeurs aquatiques'],
  't-extreme-cold': ['h3', 'Froid extrême'],
  't-extreme-heat': ['h3', 'Chaleur extrême'],
  't-frigid-water': ['h3', 'Eau glacée'],
  't-heavy-precipitation': ['h3', 'Précipitations importantes'],
  't-high-altitude': ['h3', 'Haute altitude'],
  't-slippery-ice': ['h3', 'Verglas'],
  't-strong-wind': ['h3', 'Vent fort'],
  't-thin-ice': ['h3', 'Glace superficielle'],
  't-fear-and-mental-stress': ['h2', 'Terreur et grand stress'],
  't-fear-effects': ['h3', 'Effets de terreur'],
  't-mental-stress-effects': ['h3', 'Effets de grand stress'],
  't-poison': ['h2', 'Poison'],
  't-purchasing-poison': ['h3', 'Achat de poison'],
  't-harvesting-poison': ['h3', 'Recueillir du poison'],
  't-sample-poisons': ['h3', 'Exemples de poisons'],
  't-traps': ['h2', 'Pièges'],
  't-parts-of-a-trap': ['h3', 'Éléments d’un piège'],
  't-example-traps': ['h3', 'Exemples de pièges'],
  't-xp-budget-per-character': ['h4', 'Étape 2. Détermination du budget de PX', 1, 'Budget de PX par personnage'],
};
const NIV = { h1: 1, h2: 2, h3: 3, h4: 4 };
const estBoite = (l) => l.st === 'txt' && /^GillSans$/.test(l.fam) && l.size === 17;
const estCambria = (l) => /Cambria/.test(l.fam);
/** Texte d'une suite de lignes : paragraphes du texte courant, une ligne par paragraphe pour les tables (GillSans). */
function texteMixte(ls) {
  const out = [];
  let run = [];
  const flush = () => { if (run.length) out.push(...paragraphes(run).map((p) => p.md)); run = []; };
  for (const l of ls) {
    if (estCambria(l) || l.titre) run.push(l);
    else { flush(); out.push(mdOf(l.html)); }
  }
  flush();
  return out.filter(Boolean).join('\n');
}
/**
 * Texte d'une section : de son titre au titre suivant de même niveau ou plus haut ; les sous-titres deviennent des titres
 * en ligne (« **Visibilité.** … »), sauf quand ils sont eux-mêmes des fiches (sous : false) ; les encadrés sont sautés.
 */
function corpsSection(lignes, i, niv, sous, tables = new Map()) {
  const ls = [];
  let boite = false, j = i + 1;
  for (; j < lignes.length; j++) {
    const l = lignes[j];
    const n = NIV[l.st];
    if (n && (n <= niv || (!sous && n === niv + 1 && n < 4))) break;
    if (tables.has(j)) continue;
    if (n) { boite = false; const t = l.text.trim(); ls.push({ ...l, st: 'txt', fam: 'Cambria', titre: true, ind: 0, html: `<b>${/[.?!:]$/.test(t) ? t : `${t}.`}</b>` }); continue; }
    if (estBoite(l)) { boite = true; continue; }
    if (boite && (estCambria(l) || /SemiBold/.test(l.fam))) boite = false;
    if (boite || l.st !== 'txt') continue;
    ls.push(l);
  }
  return { d: texteMixte(ls), fin: j };
}
/**
 * Tables (titre GillSans-SemiBold puis lignes GillSans) : le livre les place où la mise en page le permet, parfois dans la
 * section voisine. Map indice de ligne → table ({ titre, debut, lignes }) pour les sortir du texte et les rendre à la
 * section qui les cite (« la table « Compétences » »), à défaut à celle où elles se trouvent.
 */
function tablesDe(lignes, a, b) {
  const out = new Map();
  for (let i = a; i < b; i++) {
    const l = lignes[i];
    if (!(l.st === 'txt' && /GillSans-SemiBold/.test(l.fam) && l.size >= 16)) continue;
    const t = { titre: l.text.trim(), debut: i, lignes: [l] };
    out.set(i, t);
    let j = i + 1;
    for (; j < b; j++) {
      const x = lignes[j];
      if (NIV[x.st] || estBoite(x) || estCambria(x) || x.st !== 'txt' || (/GillSans-SemiBold/.test(x.fam) && x.size >= 16)) break;
      t.lignes.push(x); out.set(j, t);
    }
    i = j - 1;
  }
  return out;
}
/** Texte d'un encadré : ses lignes GillSans jusqu'au titre suivant (le texte courant intercalé est sauté). */
function corpsBoite(lignes, i) {
  const ls = [];
  for (let j = i + 1; j < lignes.length; j++) {
    const l = lignes[j];
    if (NIV[l.st] || estBoite(l) || /SemiBold/.test(l.fam)) break;
    if (l.st === 'txt' && /^GillSans$/.test(l.fam) && l.size < 17) ls.push({ ...l, fam: 'Cambria' });
  }
  return texte(paragraphes(ls));
}
/**
 * Sections de règles du PDF français, par identifiant de fiche anglaise : { id: { n, d } } (titre introuvable : absente).
 * @param {any[]} lignes
 * @returns {Record<string, { n: string, d: string, page: number }>}
 */
export function parseRegles(lignes) {
  const mapped = new Set(Object.values(SECTIONS_REGLES).map(([st, t]) => `${st}:${cle(t)}`));
  const out = {};
  // tables des chapitres concernés (jusqu'aux classes, puis la boîte à outils)
  const classes = lignes.findIndex((l) => l.st === 'h1' && l.text === 'Classes');
  const outils = lignes.findIndex((l) => l.st === 'h1' && /^Boîte à outils/.test(l.text));
  const objets = lignes.findIndex((l, i) => i > outils && l.st === 'h1' && l.text === 'Objets magiques');
  const tables = new Map([...tablesDe(lignes, 0, classes), ...tablesDe(lignes, outils, objets)]);
  const ranges = [];
  for (const [id, spec] of Object.entries(SECTIONS_REGLES)) {
    const [st, t] = /** @type {[string, string]} */ (spec);
    const occ = Number(spec[2] || 1), nom = /** @type {string | undefined} */ (spec[3]);
    const k = cle(t);
    const trouves = lignes.map((l, i) => [l, i]).filter(([l]) => (st === 'box' ? estBoite(l) : l.st === st) && cle(l.text) === k);
    const hit = trouves[occ - 1];
    if (!hit) continue;
    const [l, i] = hit;
    let d;
    if (st === 'box') d = corpsBoite(lignes, i);
    else {
      // une section dont les sous-sections sont elles-mêmes des fiches s'arrête à la première d'entre elles
      const niv = NIV[st];
      const subs = [];
      for (let j = i + 1; j < lignes.length && !(NIV[lignes[j].st] <= niv); j++) if (NIV[lignes[j].st] === niv + 1) subs.push(lignes[j]);
      const sous = !subs.some((x) => mapped.has(`${x.st}:${cle(x.text)}`));
      const r = corpsSection(lignes, i, niv, sous, tables);
      d = r.d;
      ranges.push([id, i, r.fin]);
    }
    out[id] = { n: nom || l.text.trim(), d, page: l.page };
  }
  // chaque table rendue à la section qui la cite, sinon à la plus petite section qui la contient
  for (const t of new Set(tables.values())) {
    // « la table « Compétences » » (un renvoi à une section, « cf. « Actions » », ne compte pas)
    const cite = Object.keys(out).find((id) => out[id].d.includes(`table « ${t.titre} »`));
    const dedans = ranges.filter(([, a, b]) => t.debut > a && t.debut < b).sort((x, y) => (x[2] - x[1]) - (y[2] - y[1]))[0]?.[0];
    const id = cite || dedans;
    if (id) out[id].d = `${out[id].d}\n${texteMixte(t.lignes)}`;
  }
  return out;
}

// ------------------------------------------------------------ dons, propriétés et bottes d'armes, poisons
/** Lignes après un titre (inclus) jusqu'à un autre (exclu), dans l'ordre de lecture. */
const entre = (lignes, deb, fin) => { const i = lignes.indexOf(deb), j = fin ? lignes.indexOf(fin, i + 1) : lignes.length; return lignes.slice(i + 1, j < 0 ? lignes.length : j); };
const titre = (lignes, st, re, apres = null) => lignes.find((l) => l.st === st && re.test(l.text) && (!apres || lignes.indexOf(l) > lignes.indexOf(apres)));
/** Entrées à titre h4 d'une zone : [{ n, ty, d }] ; ty = ligne en italique sous le titre (catégorie d'un don, type de poison). */
function entreesH4(zone) {
  const out = [];
  for (const e of entrees(zone, 'h4', { stop: (l) => l.st === 'h1' || l.st === 'h2' || l.st === 'h3' })) {
    const ls = e.lignes.filter((l) => l.st === 'txt' && /Cambria/.test(l.fam));
    const tete = [];
    while (ls.length && ls[0].size >= 15 && /<i>/.test(ls[0].html)) tete.push(ls.shift().text);
    const m = /^(.*?)\s*\(([\d\s]+) po\)$/.exec(e.titre);
    out.push({ n: (m ? m[1] : e.titre).trim(), cost: m ? Number(m[2].replace(/\s/g, '')) : null, ty: tete.join(' ').replace(/\s+/g, ' ').trim(), d: texte(paragraphes(ls)), page: e.ligne.page });
  }
  return out;
}
/** Dons, propriétés des armes, bottes (maîtrise des armes) et poisons du PDF français. */
export function parseClasses(lignes) {
  const dons = titre(lignes, 'h2', /^Description des dons$/), equip = titre(lignes, 'h1', /^Équipement$/);
  const props = titre(lignes, 'h3', /^Propriétés$/, equip), bottes = titre(lignes, 'h3', /^Propriétés botte$/, equip), armures = titre(lignes, 'h2', /^Armures$/, equip);
  const poisons = titre(lignes, 'h3', /^Exemples de poisons$/), pieges = titre(lignes, 'h2', /^Pièges$/, poisons);
  return {
    feats: entreesH4(entre(lignes, dons, equip)),
    wprops: entreesH4([props, ...entre(lignes, props, bottes)]),
    masteries: entreesH4([bottes, ...entre(lignes, bottes, armures)]),
    poisons: entreesH4([poisons, ...entre(lignes, poisons, pieges)]),
  };
}
const CAT_DON = { origin: /origine/i, general: /général/i, 'fighting-style': /style de combat/i, 'epic-boon': /faveur épique/i };
const TY_POISON = { contact: /contact/i, ingested: /ingestion/i, inhaled: /inhalation/i, injury: /blessure/i };
const scoreNom = (e, f) => Math.max(ressemblance(e.fr, f.n), 0.6 * ressemblance(e.n, f.n));
const SCORES_CLASSES = {
  feats: (e, f) => 2 * scoreNom(e, f) + (CAT_DON[e.ty]?.test(f.ty) ? 1 : 0),
  wprops: (e, f) => 2 * scoreNom(e, f),
  masteries: (e, f) => 2 * scoreNom(e, f),
  poisons: (e, f) => 2 * scoreNom(e, f) + (e.cost === f.cost ? 1 : 0) + (TY_POISON[e.ty]?.test(f.ty) ? 0.5 : 0),
};
/** Section de srd-classes.json → genre de fiche (index, recherche). */
export const SECTIONS_CLASSES = { feats: 'don', wprops: 'propriete', masteries: 'maitrise', poisons: 'poison' };

// ------------------------------------------------------------ équipement (finitions-b)
const UNITES = { po: 'gp', pa: 'sp', pc: 'cp', pe: 'ep', pp: 'pp' };
/** « 1 000 po » → { q: 1000, u: 'gp' } ; null sinon. */
const prix = (s) => { const m = /(\d[\d\s ]*)\s*(po|pa|pc|pe|pp)\b/.exec(String(s || '')); return m ? { q: Number(m[1].replace(/\s/g, '')), u: UNITES[m[2]] } : null; };
/** Texte d'une entrée d'équipement : paragraphes (Cambria), lignes de caractéristiques et tables (GillSans) une par ligne,
 *  la suite d'une ligne GillSans en retrait recollée. */
function texteEquipement(ls) {
  const out = [];
  let run = [], last = null;
  const flush = () => { if (run.length) out.push(...paragraphes(run).map((p) => p.md)); run = []; };
  for (const l of ls) {
    if (estCambria(l)) { run.push(l); last = null; continue; }
    flush();
    const md = mdOf(l.html);
    if (last && l.ind >= last.ind + 5) { out[out.length - 1] = recoller(out[out.length - 1], md); continue; }
    out.push(md); last = l;
  }
  flush();
  return out.filter(Boolean).join('\n');
}
/** Variantes d'une entrée « (variable) » : liste « Variantes : a (2 po, …), b (…) » ou lignes de table « Nom … 5 po ». */
function variantes(e, d) {
  const out = [];
  const v = /Variantes\s*:\s*(?:\*\*)?\s*(.*)$/s.exec(d);
  if (v) {
    for (const m of v[1].replace(/\n/g, ' ').matchAll(/([^,()]+?)\s*\(([^)]*)\)/g)) {
      const n = m[1].replace(/^\s*(et|ou)\s+/, '').trim();
      const p = prix(m[2]);
      if (n && p) out.push({ n: n[0].toUpperCase() + n.slice(1), ...p });
    }
    return out;
  }
  // tables (focaliseurs, symboles sacrés, munitions) : rangée = nom … poids prix ; rangée sur deux lignes recollée
  const rows = [];
  for (const l of e.lignes) {
    if (!(l.st === 'txt' && /^GillSans$/.test(l.fam))) continue;
    if (rows.length && !/\d/.test(l.text)) { rows[rows.length - 1].suite = l.text; continue; }
    rows.push({ text: l.text, suite: '' });
  }
  for (const r of rows) {
    const p = prix(r.text);
    const m = /^(.+?)\s+(\(|\d|—)/.exec(r.text);
    // suite d'un nom sur deux lignes (« Balles d’arme » / « à feu ») ; une parenthèse coupée est laissée
    if (p && m) out.push({ n: m[2] === '(' || !r.suite ? m[1].trim() : `${m[1].trim()} ${r.suite}`, ...p });
  }
  return out;
}
/**
 * Équipement du PDF français : armes et armures (noms des tables « Armes » et « Armures »), outils et matériel
 * d'aventurier (entrées h4 « Nom (prix) » avec leur texte) et variantes des entrées « (variable) » (instruments, jeux,
 * focaliseurs, symboles sacrés, munitions). [{ n, kind: 'arme'|'armure'|'objet', q, u, dice, ca, d }].
 */
export function parseEquipement(lignes) {
  const out = [];
  const armes = lignes.findIndex((l) => l.st === 'txt' && /GillSans-SemiBold/.test(l.fam) && l.size === 16 && l.text === 'Armes');
  let groupe = '';
  for (let i = armes + 1; i < lignes.length; i++) {
    const l = lignes[i];
    if (l.page !== lignes[armes].page || l.col !== lignes[armes].col) break;
    if (!/^GillSans$/.test(l.fam)) continue;
    if (l.ind < 0) { groupe = l.text; continue; }
    const m = /^(.+?)\s+(\d+d\d+|1)\s+(\S+)/.exec(l.text);
    if (m) out.push({ n: m[1], kind: 'arme', dice: m[2], groupe, d: '' });
  }
  const armures = lignes.findIndex((l) => l.st === 'txt' && /GillSans-SemiBold/.test(l.fam) && l.size === 16 && l.text === 'Armures');
  for (let i = armures + 1; i < lignes.length; i++) {
    const l = lignes[i];
    if (l.page !== lignes[armures].page || l.col !== lignes[armures].col || l.st !== 'txt') break;
    if (!/^GillSans$/.test(l.fam) || l.ind < 10) continue;
    const m = /^(.+?)\s+(\+?\d+)\b/.exec(l.text);
    if (m) out.push({ n: m[1], kind: 'armure', ca: m[2], d: '' });
  }
  const outils = titre(lignes, 'h2', /^Outils$/), montures = titre(lignes, 'h2', /^Montures et véhicules$/, outils);
  const zone = entre(lignes, outils, montures);
  for (const e of entrees(zone, 'h4', { stop: (l) => l.st === 'h1' || l.st === 'h2' || l.st === 'h3' })) {
    const m = /^(.*?)\s*\((.*)\)$/.exec(e.titre);
    const n = (m ? m[1] : e.titre).trim();
    const d = texteEquipement(e.lignes.filter((l) => l.st === 'txt'));
    const p = m ? prix(m[2]) : null;
    if (m && /variable/.test(m[2])) {
      for (const v of variantes(e, d)) out.push({ n: v.n, kind: 'objet', q: v.q, u: v.u, d, groupe: n, page: e.ligne.page });
      continue;
    }
    if (/^Parchemin de sort/.test(n) && m) {
      // « (sort mineur, 30 po ; du 1er niveau, 50 po) » : deux fiches anglaises
      for (const part of m[2].split(';')) { const pp = prix(part); if (pp) out.push({ n: `${n} (${part.replace(/,?\s*\d[\d\s]*\s*po.*$/, '').replace(/^\s*du\s+/, '').trim()})`, kind: 'objet', ...pp, d, page: e.ligne.page }); }
      continue;
    }
    out.push({ n, kind: 'objet', ...(p || {}), d, page: e.ligne.page });
  }
  return out;
}
/** Équipement rapproché à la main (prix identique, nom sans ressemblance) ; le grimoire (« Spellbook ») n'a pas d'entrée
 *  dans le chapitre Équipement du SRD français : exception (EXCEPTIONS_EQUIPEMENT), il garde son nom. */
const EQUIPEMENT_MAIN = { 'clothes-fine': 'Beaux habits', lock: 'Cadenas', needles: 'Dards', pouch: 'Sacoche' };
export const EXCEPTIONS_EQUIPEMENT = ['spellbook'];
const scoreEquip = (e, f) => {
  const cats = (e.cat || []).join(' ');
  if (f.kind === 'arme') {
    if (!/Weapons/.test(cats)) return null;
    const [dice] = String(e.dmg || '').split(' ');
    if (dice !== f.dice && !(f.dice === '1' && dice === '1')) return null;
    return 2 * Math.max(ressemblance(e.fr, f.n), 0.6 * ressemblance(e.n, f.n)) + 1;
  }
  if (f.kind === 'armure') {
    if (!/Armor/.test(cats)) return null;
    const ca = String(e.ca || '').match(/\+?\d+/)?.[0];
    return 2 * ressemblance(e.fr, f.n) + (ca === f.ca ? 1 : 0);
  }
  if (/Weapons/.test(cats) && !/Foci/.test(cats)) return null;
  if (/Armor/.test(cats)) return null;
  const cout = e.q === f.q && (e.u || 'gp') === f.u ? 1 : 0;
  return 2 * Math.max(ressemblance(e.fr, f.n), 0.6 * ressemblance(e.n, f.n)) + cout;
};

// ------------------------------------------------------------ classes, sous-classes, espèces, historiques (finitions-b)
/**
 * Sépare les lignes d'une entrée en texte courant (Cambria) et tables à titre (« Lignages elfiques » : titre GillSans-SemiBold
 * puis rangées GillSans) ; les lignes GillSans sans titre (suite d'une table de classe sur la colonne voisine) sont sautées,
 * comme les encadrés. Rend { ls, tables: [{ titre, md }] }. 4.2 (chantier traductions) : la table est lue d'après la
 * position des mots (lireTable : colonnes, rangées sur plusieurs lignes, tables larges sur les deux colonnes de la page) ;
 * les tables de progression d'une classe (« Aptitudes du Barde ») ne sont jamais rattachées à une aptitude (le texte
 * anglais ne les reprend pas, l'appli montre la progression ailleurs).
 */
function separerTables(lignes) {
  const ls = [], tables = [];
  let boite = false, t = null;
  for (const l of lignes) {
    if (l.st !== 'txt') continue;
    if (estBoite(l)) { boite = true; t = null; continue; }
    if (estCambria(l)) { boite = false; t = null; ls.push(l); continue; }
    if (boite) continue;
    if (/GillSans-SemiBold/.test(l.fam) && l.size >= 16) { t = { titre: l.text.trim(), ligne: l, lignes: [] }; tables.push(t); continue; }
    if (t) t.lignes.push(l);
  }
  return {
    ls,
    tables: tables.filter((x) => !/^Aptitudes d/.test(x.titre)).map((x) => ({ titre: x.titre, md: lireTable(x.ligne)?.md || [`**${x.titre}**`, ...x.lignes.map((l) => mdOf(l.html))].join('\n') })),
  };
}
/** La table est-elle citée par le texte (« la table « Formes sauvages » », « la table Héritages fiélons ») ? */
const citeTable = (d, titre) => d.includes(`« ${titre} »`) || d.includes(`table ${titre}`);
/** Texte d'une aptitude : paragraphes, puis les tables qu'elle cite (« la table « Formes sauvages » »). */
function texteAptitude(lignes) {
  const { ls, tables } = separerTables(lignes);
  const d = texte(paragraphes(ls));
  return [d, ...tables.filter((t) => citeTable(d, t.titre)).map((t) => t.md)].join('\n').trim();
}
/**
 * Classes du PDF français : [{ n, f: [{ lv, n, d }], subs: [{ n, d, f: [{ lv, n, d }] }] }] (aptitudes « Niveau N : Nom »
 * de « Aptitudes de classe du X » et des sections « Sous-classe de X : Nom »).
 */
export function parseClassesFr(lignes) {
  const deb = lignes.findIndex((l) => l.st === 'h1' && l.text === 'Classes');
  const fin = lignes.findIndex((l, i) => i > deb && l.st === 'h1');
  const out = [];
  let cls = null, sub = null, cible = null, feat = null;
  const fermer = () => { if (feat) { feat.d = texteAptitude(feat.lignes); delete feat.lignes; feat = null; } };
  for (let i = deb + 1; i < fin; i++) {
    const l = lignes[i];
    if (l.st === 'h2') { fermer(); cls = { n: l.text, f: [], subs: [] }; out.push(cls); sub = null; cible = null; continue; }
    if (!cls) continue;
    if (l.st === 'h3') {
      fermer();
      const ms = /^Sous-classe d[e’']\s*(.+?)\s*:\s*(.+)$/.exec(l.text);
      if (ms) { sub = { n: ms[2].trim(), lignes: [], f: [] }; cls.subs.push(sub); cible = sub.f; continue; }
      sub = null;
      cible = /^Aptitudes de classe/.test(l.text) ? cls.f : null;
      continue;
    }
    if (l.st === 'h4') {
      fermer();
      const m = /^Niveau (\d+)\s*:\s*(.+)$/.exec(l.text);
      if (m && cible) { feat = { lv: Number(m[1]), n: m[2].trim(), lignes: [] }; cible.push(feat); }
      continue;
    }
    if (feat) feat.lignes.push(l);
    else if (sub && sub.f.length === 0) sub.lignes.push(l);
  }
  fermer();
  for (const c of out) for (const s of c.subs) { s.d = texte(paragraphes(s.lignes.filter((l) => l.st === 'txt' && estCambria(l)))); delete s.lignes; }
  return out;
}
/** Texte d'un historique : une ligne par rubrique (« **Don :** … »), la suite d'une rubrique coupée en fin de ligne
 *  recollée (césures comprises : « calli- » + « graphe ») (4.2, chantier traductions). */
function texteHistorique(ls) {
  const out = [];
  for (const l of ls) {
    const md = mdOf(l.html);
    if (!out.length || /^\*\*/.test(md)) out.push(md);
    else out[out.length - 1] = recoller(out[out.length - 1], md);
  }
  return out.filter(Boolean).join('\n');
}
/** Espèces du PDF français : [{ n, tr: [{ n, d }] }] (traits = paragraphes à titre en gras en retrait ; options en
 *  dessous et tables rattachées au trait). Historiques : [{ n, d }]. */
export function parseOrigines(lignes) {
  const esp = titre(lignes, 'h3', /^Description des espèces$/), dons = titre(lignes, 'h1', /^Dons$/, esp);
  const species = [];
  for (const e of entrees(entre(lignes, esp, dons), 'h4', { stop: (l) => l.st === 'h1' || l.st === 'h2' || l.st === 'h3' })) {
    const tr = [];
    const { ls, tables } = separerTables(e.lignes.filter((l) => !(/SemiBold/.test(l.fam) && l.size === 15))); // type, taille, vitesse
    for (const p of paragraphes(ls)) {
      const t = titreEnLigne(p.md);
      if (t && p.lignes[0].ind >= 7) tr.push({ n: t[0], d: t[1] });
      else if (tr.length) tr[tr.length - 1].d = `${tr[tr.length - 1].d}\n${p.md}`;
    }
    for (const t of tables) { const x = tr.find((y) => citeTable(y.d, t.titre)); if (x) x.d = `${x.d}\n${t.md}`; }
    species.push({ n: e.titre, tr, page: e.ligne.page });
  }
  const hist = titre(lignes, 'h3', /^Description des historiques$/), especes = titre(lignes, 'h2', /^Espèces des personnages$/, hist);
  const backgrounds = entrees(entre(lignes, hist, especes), 'h4').map((e) => ({ n: e.titre, d: texteHistorique(e.lignes.filter((l) => l.st === 'txt')) }));
  return { species, backgrounds };
}
/** Aptitudes françaises appariées aux anglaises (même niveau ; nom le plus proche de l'ancien nom français). */
function apparierAptitudes(en, fr) {
  return apparier(en, fr, (e, f) => (Number(e.lv) !== f.lv ? null : 1 + 2 * Math.max(ressemblance(e.fr, f.n), 0.5 * ressemblance(e.n, f.n))), { min: 1 });
}

// ------------------------------------------------------------ export
export const GENRES = ['sorts', 'monstres', 'objets', 'regles', 'classes', 'equipement'];
/** Historiques du SRD 5.2.1 (shared/rules/creation.js BACKGROUNDS) → nom dans le PDF français. */
const HISTORIQUES = { acolyte: 'Acolyte', criminal: 'Criminel', sage: 'Sage', soldier: 'Soldat' };

export function extraire(pdf = frPdfPath()) {
  const { lignes } = lirePdf(pdf);
  const lire = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
  const res = {};
  {
    const en = lire('srd-sorts.json');
    const fr = parseSorts(lignes);
    const m = apparier(en, fr, scoreSort, { min: 1 });
    res.sorts = { en, fr, m, out: Object.fromEntries(en.filter((e) => m.has(e.id)).map((e) => { const f = m.get(e.id); return [e.id, { n: f.n, ct: f.ct, rng: f.rng, cmp: f.cmpTxt, mat: f.mat, dur: f.dur, d: f.d, hl: f.hl }]; })) };
  }
  {
    const en = lire('srd-monstres.json');
    const fr = parseMonstres(lignes);
    const m = apparier(en, fr, scoreMonstre, { min: 1.5 });
    const champs = ['ty', 'spd', 'sk', 'sen', 'lng', 'res', 'imm', 'vul', 'gear', 'sv', 'tr', 'ac_', 'ba', 're', 'la'];
    // capacités rangées comme les anglaises quand c'est sûr (même nombre) : le combat affiche alors leurs noms français
    for (const [id, f] of m) {
      const e = en.find((x) => x.id === id);
      const al = [];
      for (const k of ['tr', 'ac_', 'ba', 're', 'la']) { if (!f[k]) continue; const r = aligner(e[k], f[k]); f[k] = r.list; if (r.ok && (e[k] || []).length) al.push(k); }
      f.al = al;
    }
    res.monstres = { en, fr, m, out: Object.fromEntries(en.filter((e) => m.has(e.id)).map((e) => { const f = m.get(e.id); return [e.id, Object.fromEntries([['n', f.n], ...[...champs, 'al'].filter((k) => f[k] !== undefined && f[k] !== '' && !(Array.isArray(f[k]) && !f[k].length)).map((k) => [k, f[k]])])]; })) };
  }
  {
    const en = lire('srd-objets.json');
    const fr = parseObjets(lignes);
    // variantes (« Armure +1 », « Cor du Valhalla en argent ») : fiches anglaises séparées d'une seule fiche française,
    // rapprochées après la fiche générique (« Armure +1, +2 ou +3 ») dont elles reprennent le texte
    const ids = new Set(en.map((e) => e.id));
    const baseOf = (e) => { const b = e.id.replace(/-\d$/, ''); return b !== e.id && ids.has(b) ? b : null; };
    const m = apparier(en.filter((e) => !baseOf(e)), fr, scoreObjet, { min: 0.9 });
    for (const e of en) {
      const b = baseOf(e);
      const f = b && m.get(b);
      if (!f) continue;
      const plus = /\+(\d)$/.exec(e.n);
      const metal = /^(Silver|Brass|Bronze|Iron) /.exec(e.n);
      const n = plus ? f.n.replace(/\s*\+1, \+2 ou \+3$/, ` +${plus[1]}`) : metal ? `${f.n} en ${METAUX[metal[1]]}` : null;
      if (n) m.set(e.id, { ...f, n });
    }
    res.objets = { en, fr, m, out: Object.fromEntries(en.filter((e) => m.has(e.id)).map((e) => { const f = m.get(e.id); return [e.id, { n: f.n, ty: f.ty, d: f.d }]; })) };
  }
  {
    const en = lire('srd-regles.json').filter((x) => x.id.startsWith('g-'));
    const fr = parseGlossaire(lignes);
    const m = apparier(en, fr, scoreGlossaire, { min: 0.6 });
    // entrées dont le nom français n'a rien de commun avec l'anglais (rapprochement vérifié à la main)
    for (const [id, n] of Object.entries(GLOSSAIRE_MAIN)) { const f = fr.find((x) => x.n === n); if (f && !m.has(id) && ![...m.values()].includes(f)) m.set(id, f); }
    // chapitres de règles et boîte à outils : sections rapprochées par la table SECTIONS_REGLES
    const sections = parseRegles(lignes);
    const tous = lire('srd-regles.json');
    for (const e of tous) if (sections[e.id]) { m.set(e.id, sections[e.id]); en.push(e); fr.push(sections[e.id]); }
    const ordre = new Map(tous.map((e, i) => [e.id, i]));
    en.sort((a, b) => ordre.get(a.id) - ordre.get(b.id));
    res.regles = { en, fr, m, out: Object.fromEntries(en.filter((e) => m.has(e.id)).map((e) => { const f = m.get(e.id); return [e.id, { n: f.n, d: f.d }]; })) };
  }
  {
    // srd-classes.json : sections dons, propriétés, bottes, poisons ({ section: { id: textes } })
    const all = lire('srd-classes.json');
    const lu = parseClasses(lignes);
    const en = [], fr = [], m = new Map(), out = {};
    for (const sec of Object.keys(SECTIONS_CLASSES)) {
      const ms = apparier(all[sec], lu[sec], SCORES_CLASSES[sec], { min: 1.2 });
      en.push(...all[sec]); fr.push(...lu[sec]);
      for (const [id, f] of ms) m.set(`${sec}:${id}`, f);
      out[sec] = Object.fromEntries(all[sec].filter((e) => ms.has(e.id)).map((e) => { const f = ms.get(e.id); return [e.id, Object.fromEntries([['n', f.n], ...(f.ty ? [['ty', f.ty]] : []), ['d', f.d]])]; }));
    }
    // finitions-b : classes (nom), aptitudes (par identifiant, sous-classes comprises), sous-classes (texte et
    // aptitudes dans l'ordre anglais), espèces (traits dans l'ordre anglais), historiques
    const cl = parseClassesFr(lignes);
    out.classes = {}; out.aptitudes = {}; out.subclasses = {};
    for (const c of all.classes) {
      const f = cl.find((x) => cle(x.n) === cle(c.fr));
      if (!f) continue;
      out.classes[c.id] = { n: f.n };
      en.push(c); fr.push(f); m.set(`classes:${c.id}`, f);
      const base = c.f.filter((x) => !x.sub);
      const mb = apparierAptitudes(base, f.f);
      for (const [id, x] of mb) { out.aptitudes[id] = { n: x.n, d: x.d }; m.set(`aptitudes:${id}`, x); }
      en.push(...base); fr.push(...f.f);
      for (const sc of all.subclasses.filter((x) => x.cls === c.n)) {
        const fs = f.subs.length === 1 ? f.subs[0] : f.subs.find((x) => cle(x.n) === cle(sc.fr));
        if (!fs) continue;
        const ms = apparierAptitudes(c.f.filter((x) => x.sub === sc.n), fs.f);
        for (const [id, x] of ms) { out.aptitudes[id] = { n: x.n, d: x.d }; m.set(`aptitudes:${id}`, x); }
        const mf = apparierAptitudes(sc.f.map((x, i) => ({ ...x, id: String(i) })), fs.f);
        // 4.2 (traductions) : la devise de la sous-classe (première ligne, sans point final) à part, comme `sum` en anglais
        const [tete, ...suite] = String(fs.d || '').split('\n');
        const sum = sc.sum && suite.length && tete && !/[.!?:]$/.test(tete) && tete.split(/\s+/).length <= 14 ? tete : '';
        out.subclasses[sc.id] = { n: fs.n, ...(sum ? { sum } : {}), d: sum ? suite.join('\n') : fs.d, f: sc.f.map((_, i) => { const x = mf.get(String(i)); return x ? { n: x.n, d: x.d } : null; }) };
        en.push(sc); fr.push(fs); m.set(`subclasses:${sc.id}`, fs);
      }
    }
    const org = parseOrigines(lignes);
    out.species = {};
    for (const sp of all.species) {
      const f = org.species.find((x) => cle(x.n) === cle(sp.fr));
      if (!f) continue;
      const mt = apparier(sp.tr.map((x, i) => ({ ...x, id: String(i) })), f.tr, (e, x) => 1 + 2 * ressemblance(String(e.fr || '').replace(/\s*\(.*\)$/, ''), x.n), { min: 1.5 });
      out.species[sp.id] = { n: f.n, tr: sp.tr.map((_, i) => { const x = mt.get(String(i)); return x ? { n: x.n, d: x.d } : null; }) };
      en.push(sp); fr.push(f); m.set(`species:${sp.id}`, f);
    }
    out.backgrounds = {};
    for (const [id, n] of Object.entries(HISTORIQUES)) { const f = org.backgrounds.find((x) => x.n === n); if (f) { out.backgrounds[id] = { n: f.n, d: f.d }; m.set(`backgrounds:${id}`, f); } }
    res.classes = { en, fr, m, out };
  }
  {
    const en = lire('srd-equipement.json');
    const fr = parseEquipement(lignes);
    const m = apparier(en, fr, scoreEquip, { min: 1.2 });
    // noms sans rien de commun avec l'ancien nom français, même prix (rapprochement vérifié à la main)
    for (const [id, n] of Object.entries(EQUIPEMENT_MAIN)) { const f = fr.find((x) => x.n === n); if (f && !m.has(id) && ![...m.values()].includes(f)) m.set(id, f); }
    res.equipement = { en, fr, m, out: Object.fromEntries(en.filter((e) => m.has(e.id)).map((e) => { const f = m.get(e.id); return [e.id, f.d ? { n: f.n, d: f.d } : { n: f.n }]; })) };
  }
  return res;
}

/** Fichiers anglais dont les noms français (`fr`) viennent du SRD officiel, par genre extrait. */
export const FICHIERS = { sorts: 'srd-sorts.json', monstres: 'srd-monstres.json', objets: 'srd-objets.json', regles: 'srd-regles.json', classes: 'srd-classes.json', equipement: 'srd-equipement.json' };
/** Sections de srd-classes.json ajoutées par finitions-b : genre de fiche de l'index (null : pas de ligne d'index). */
const SECTIONS_NOMS = { classes: 'classe', subclasses: 'sousclasse', species: 'espece' };
const ecrire = (f, data) => fs.writeFileSync(f, JSON.stringify(data));

/**
 * Écrit web/data/fr/*.json, puis les noms officiels dans les fichiers anglais (`fr`) et l'index (4e colonne), l'ancien nom
 * devenant un alias de recherche (6e colonne de srd-index.json, gardée d'une extraction à l'autre).
 */
export function ecrireTout(res, dir = DATA, { check = false } = {}) {
  const lire = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const index = lire('srd-index.json');
  const rows = new Map(index.map((r) => [`${r[0]}:${r[1]}`, r]));
  const changes = [];
  for (const [g, r] of Object.entries(res)) {
    const file = FICHIERS[g];
    const all = lire(file);
    // srd-classes.json : une liste par section ; les autres fichiers : une liste
    const listes = g === 'classes' ? Object.keys(r.out).filter((sec) => Array.isArray(all[sec])).map((sec) => [sec, all[sec], r.out[sec]]) : [[null, all, r.out]];
    // aptitudes de classe (classes[].f, par identifiant) ; noms des aptitudes de sous-classe et des traits d'espèce
    if (g === 'classes') {
      listes.push(['aptitudes', all.classes.flatMap((c) => c.f), r.out.aptitudes || {}]);
      for (const sc of all.subclasses) for (const [i, f] of (sc.f || []).entries()) { const n = r.out.subclasses?.[sc.id]?.f?.[i]?.n; if (n && n !== f.fr) f.fr = n; }
      for (const sp of all.species) for (const [i, t] of (sp.tr || []).entries()) {
        const n = r.out.species?.[sp.id]?.tr?.[i]?.n;
        // « Vision dans le noir (18 m) » : la précision entre parenthèses des données reste
        if (n && cle(n) !== cle(String(t.fr || '').replace(/\s*\(.*\)$/, ''))) t.fr = /\(.*\)$/.test(t.fr || '') ? `${n} ${/\(.*\)$/.exec(t.fr)[0]}` : n;
      }
    }
    for (const [sec, liste, sortie] of listes) for (const x of liste) {
      const n = sortie[x.id]?.n;
      if (!n || n === x.fr) continue;
      const kind = sec ? (sec === 'aptitudes' ? 'aptitude' : SECTIONS_NOMS[sec] || SECTIONS_CLASSES[sec]) : g === 'regles' ? x.k || 'regle' : { sorts: 'sort', monstres: 'monstre', objets: 'objet', equipement: 'equipement' }[g];
      const row = rows.get(`${kind}:${x.id}`);
      if (row) { if (!row[5] && x.fr && x.fr !== n) row[5] = x.fr; row[3] = n; }
      changes.push([g, x.id, x.fr, n]);
      x.fr = n;
    }
    if (!check) {
      fs.mkdirSync(path.join(dir, 'fr'), { recursive: true });
      ecrire(path.join(dir, 'fr', file), r.out);
      ecrire(path.join(dir, file), all);
    }
  }
  if (!check) ecrire(path.join(dir, 'srd-index.json'), index);
  return changes;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const pdf = args.includes('--pdf') ? args[args.indexOf('--pdf') + 1] : frPdfPath();
  if (!pdf) { console.error('PDF français introuvable : --pdf <chemin> ou FR_SRD_PDF'); process.exit(1); }
  const res = extraire(pdf);
  for (const [g, r] of Object.entries(res)) console.log(`${g} : ${r.fr.length} lus, ${r.m.size}/${r.en.length} rapprochés`);
  const changes = ecrireTout(res, DATA, { check: args.includes('--check') });
  console.log(`${changes.length} noms français remplacés par les noms officiels${args.includes('--check') ? ' (--check : rien d’écrit)' : ''}`);
}
