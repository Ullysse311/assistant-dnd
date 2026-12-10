/* Équipe Outils : logique pure (sans DOM), testée par test/web/outils.test.js. Recherche dans l'index SRD,
   sous-titres anglais, lecture des événements SSE, préparation des guides Markdown, nom d'appareil. */
import { norm } from '../core/util.js';

// ------------------------------------------------------------ compendium SRD
/** Genres proposés en filtre : clé → genres de l'index. */
export const SRD_FILTERS = [
  ['all', null], ['sort', ['sort']], ['monstre', ['monstre']], ['objet', ['objet']], ['equipement', ['equipement']],
  ['regle', ['regle', 'glossaire', 'action', 'outil']], ['etat', ['etat']], ['classe', ['classe', 'sousclasse']],
  ['aptitude', ['aptitude']], ['don', ['don']], ['espece', ['espece', 'historique']], ['autre', ['maitrise', 'propriete', 'poison']],
];
const SCHOOLS = { Abjuration: 'Abjuration', Divination: 'Divination', Enchantement: 'Enchantment', Évocation: 'Evocation', Illusion: 'Illusion', Invocation: 'Conjuration', Nécromancie: 'Necromancy', Transmutation: 'Transmutation' };
const RARITY = { Commun: 'Common', 'Peu commun': 'Uncommon', Rare: 'Rare', 'Très rare': 'Very Rare', Légendaire: 'Legendary', Artefact: 'Artifact' };
const MTYPES = { bête: 'beast', dragon: 'dragon', 'créature monstrueuse': 'monstrosity', fiélon: 'fiend', humanoïde: 'humanoid', 'mort-vivant': 'undead', céleste: 'celestial', élémentaire: 'elemental', 'créature artificielle': 'construct', géant: 'giant', fée: 'fey', aberration: 'aberration', plante: 'plant', vase: 'ooze' };
export const CLASS_FR_EN = { Barbare: 'Barbarian', Barde: 'Bard', Clerc: 'Cleric', Druide: 'Druid', Guerrier: 'Fighter', Moine: 'Monk', Paladin: 'Paladin', Rôdeur: 'Ranger', Roublard: 'Rogue', Ensorceleur: 'Sorcerer', Occultiste: 'Warlock', Magicien: 'Wizard' };

/** Sous-titre d'une ligne d'index dans la langue de l'interface (l'index de Tobin HQ est en français). */
export function srdSub(r, lang = 'fr') {
  const s = String(r.sub || '');
  if (lang !== 'en') return s;
  let m;
  switch (r.kind) {
    case 'sort':
      if ((m = /^Niveau (\d+) · (.+)$/.exec(s))) return `Level ${m[1]} · ${SCHOOLS[m[2]] || m[2]}`;
      if ((m = /^(?:Tour de magie|Sort mineur) · (.+)$/.exec(s))) return `Cantrip · ${SCHOOLS[m[1]] || m[1]}`;
      return s;
    case 'monstre':
      if ((m = /^FP ([\d/]+) · (.+)$/.exec(s))) return `CR ${m[1]} · ${MTYPES[m[2]] || m[2]}`;
      return MTYPES[s] || s; // monstre maison aux statistiques cachées : le type seul
    // raretés composées traduites depuis 2.0 (« Peu commun (+1), rare (+2) ou très rare (+3) », « Rareté variable »)
    case 'objet': return s.replace(/ · harmonisation$/, ' · attunement').replace(/^Rareté variable/, 'Rarity Varies').replace(/ ou /g, ', or ')
      .replace(/\b(peu commun|très rare|commun|rare|légendaire|artefact)\b/gi, (x) => RARITY[x[0].toUpperCase() + x.slice(1).toLowerCase()] || x)
      .replace(/\((argent|laiton|bronze|fer)\b/g, (x, w) => `(${{ argent: 'Silver', laiton: 'Brass', bronze: 'Bronze', fer: 'Iron' }[w]}`).replace(/ (laiton|bronze|fer)\)/g, (x, w) => ` ${{ laiton: 'Brass', bronze: 'Bronze', fer: 'Iron' }[w]})`);
    case 'glossaire': return s.replace('Glossaire', 'Glossary').replace("[Zone d'effet]", '[Area of Effect]').replace('[Danger]', '[Hazard]').replace('[Attitude]', '[Attitude]');
    case 'action': return 'Action';
    case 'etat': return 'Condition';
    case 'regle': return s.replace(/^Règles/, 'Rules');
    case 'outil': return 'Game Master toolbox';
    case 'aptitude': return s.replace(/^(\S+)/, (x) => CLASS_FR_EN[x] || x);
    case 'sousclasse': return s.replace(/^Sous-classe · (.+)$/, (x, c) => `Subclass · ${CLASS_FR_EN[c] || c}`);
    case 'don': return s.replace(/^Don/, 'Feat').replace(/-/g, ' ');
    case 'espece': return 'Species';
    case 'historique': return 'Background';
    case 'maitrise': return 'Weapon Mastery property';
    case 'propriete': return 'Weapon property';
    case 'poison': return s.replace(/ po$/, ' gp');
    case 'classe': return s.replace(/^Classe/, 'Class');
    default: return s;
  }
}

const indexMemo = new WeakMap();
/**
 * Index de recherche : lignes [genre, id, en, fr, sous-titre, alias] de srd-index.json + classes de srd-classes.json.
 * 4.0 : `fr` est le nom officiel du SRD français ; `alias`, l'ancien nom français, reste cherchable.
 */
export function buildIndex(raw, classes) {
  if (!Array.isArray(raw)) return [];
  const memo = indexMemo.get(raw);
  if (memo && memo.classes === classes) return memo.list;
  const list = raw.map(([kind, id, en, fr, sub, alias]) => ({ kind, id, en, fr: fr || '', sub, ...(alias ? { alias } : {}), key: norm(`${en} ${fr || ''}${alias ? ` ${alias}` : ''}`) }));
  for (const c of classes?.classes || []) list.push({ kind: 'classe', id: c.id, en: c.n, fr: c.fr || '', sub: `Classe · d${c.hd}`, key: norm(`${c.n} ${c.fr || ''}`) });
  indexMemo.set(raw, { classes, list });
  return list;
}
/** Recherche instantanée (sans accents) : tous les mots doivent apparaître ; débuts de mot et noms exacts d'abord. */
export function searchIndex(list, q, { kinds = null, limit = 60 } = {}) {
  const n = norm(q);
  const ks = kinds ? new Set(kinds) : null;
  if (!n) return ks ? list.filter((r) => ks.has(r.kind)).slice(0, limit) : [];
  const words = n.split(' ');
  const scored = [];
  for (const r of list) {
    if (ks && !ks.has(r.kind)) continue;
    if (!words.every((w) => r.key.includes(w))) continue;
    const en = norm(r.en), fr = norm(r.fr);
    let s = 0;
    if (en === n || fr === n) s += 100;
    else if (r.alias && norm(r.alias) === n) s += 90;
    if (en.startsWith(n) || fr.startsWith(n)) s += 50;
    if (words.every((w) => r.key.split(/[^a-z0-9]+/).some((x) => x.startsWith(w)))) s += 20;
    s -= r.key.length / 100;
    scored.push([s, r]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(([, r]) => r);
}

// ------------------------------------------------------------ flux SSE
/** Découpe un tampon SSE en événements complets : { events: [{ event, data }], rest }. data est décodé si c'est du JSON. */
export function parseSSE(buffer) {
  const parts = String(buffer).replace(/\r\n?/g, '\n').split('\n\n');
  const rest = parts.pop();
  const events = [];
  for (const block of parts) {
    let event = 'message'; const data = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const k = line.indexOf(':');
      const f = k < 0 ? line : line.slice(0, k);
      let v = k < 0 ? '' : line.slice(k + 1);
      if (v.startsWith(' ')) v = v.slice(1);
      if (f === 'event') event = v; else if (f === 'data') data.push(v);
    }
    if (!data.length) continue;
    let payload = data.join('\n');
    try { payload = JSON.parse(payload); } catch (e) { /* texte brut */ }
    events.push({ event, data: payload });
  }
  return { events, rest };
}

// ------------------------------------------------------------ guides Markdown (GET /api/docs/:name)
/**
 * Adapte un guide Markdown au mini-Markdown sûr du cœur (md()) : tableaux → listes, blocs de code → lignes de code,
 * citations → paragraphes, règles horizontales retirées.
 */
export function mdPrep(text) {
  const out = [];
  let inCode = false;
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const l = raw.trim();
    if (/^```/.test(l)) { inCode = !inCode; continue; }
    if (inCode) { if (l) out.push('`' + l.replace(/`/g, "'") + '`'); continue; }
    if (/^(-{3,}|\*{3,})$/.test(l)) { out.push(''); continue; }
    if (/^\|.*\|$/.test(l)) {
      if (/^\|[\s:|-]+\|$/.test(l)) continue; // ligne de séparation
      const next = (lines[i + 1] || '').trim();
      const cells = l.slice(1, -1).split('|').map((c) => c.trim());
      if (/^\|[\s:|-]+\|$/.test(next)) { out.push(''); continue; } // en-tête du tableau
      out.push(`- **${cells[0]}** : ${cells.slice(1).filter(Boolean).join(' — ')}`);
      continue;
    }
    out.push(raw.replace(/^\s*>\s?/, ''));
  }
  return out.join('\n');
}

// ------------------------------------------------------------ appareils
/** Appareil lisible depuis un User-Agent (navigateur · système). */
export function deviceLabel(ua) {
  const s = String(ua || '');
  const br = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : /node|undici|curl/i.test(s) ? 'Script' : '';
  const os = /iPhone|iPad/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /Windows/.test(s) ? 'Windows' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : '';
  return [br, os].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------ code en ligne
/**
 * Le md() du cœur échappe les accents graves avant de chercher le code en ligne : `x` n'est jamais rendu.
 * On le rend ici, après coup, sur le HTML déjà échappé (aucune balise possible entre les deux accents).
 */
export const mdCode = (html) => String(html).replace(/&#96;([^<&]*(?:&(?!#96;)[^<&]*)*)&#96;/g, (m, c) => (c.trim() ? `<code>${c}</code>` : m));
