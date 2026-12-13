/* 4.1 (contenu manquant à la création) : logique pure, sans DOM, testée par test/web/manque.test.js.
   Un joueur à qui il manque une option pendant la création guidée ou la montée de niveau (espèce, historique, don, sort,
   sous-classe) la crée pour son personnage, soit à la main (formulaire du contenu maison, _maison.js editForm), soit avec
   l'aide de son propre Claude : le Grimoire lui donne un texte à copier (promptFor) qui demande à Claude de recopier, au
   format d'import du contenu maison (« grimoire-homebrew », services/homebrew.js importItems), seulement ce que le joueur
   lui fournit de son livre ; le fichier rendu est lu ici (readClaudeFile), montré en aperçu, puis envoyé au serveur, qui
   valide tout (normalize) et publie la fiche dans la campagne. */
import { readImport } from './_maison-logic.js';

/** Genres qu'un joueur peut créer (même liste que PLAYER_KINDS de services/homebrew.js). */
export const MISSING_KINDS = Object.freeze(['espece', 'historique', 'don', 'sort', 'sousclasse']);
export const MAX_PLAYER_FILE = 40;
export const FORMAT = 'grimoire-homebrew';

const CLASS_EN = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];
const SCHOOLS_EN = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'];

/** Exemple vide (clés exactes du format, valeurs à remplacer) d'une fiche de chaque genre. */
export function skeleton(kind, { cls = '' } = {}) {
  switch (kind) {
    case 'sousclasse': return { n: '…', fr: '…', cls: cls || 'Fighter', sum: '…', d: '…', f: [{ lv: 3, n: '…', d: '…' }], res: [{ n: '…', max: 'pb', rec: 'long', lv: 3 }], sp: [{ lv: 3, l: ['…', '…'] }] };
    case 'sort': return { n: '…', fr: '…', lvl: 1, sch: 'Evocation', ct: 'Action', rng: '60 feet', cmp: 'V S M', mat: '…', dur: 'Instantaneous', conc: false, rit: false, cls: [cls || 'Wizard'], d: '…', hl: '…' };
    case 'don': return { n: '…', fr: '…', ty: 'general', pre: '…', d: '…' };
    case 'espece': return { n: '…', fr: '…', sz: 'Medium', spd: 30, d: '…', tr: [{ n: '…', d: '…' }] };
    case 'historique': return { n: '…', fr: '…', d: '…', tr: [{ n: 'Ability Scores', d: '…' }, { n: 'Feat', d: '…' }, { n: 'Skill Proficiencies', d: '…' }, { n: 'Tool Proficiency', d: '…' }, { n: 'Equipment', d: '…' }] };
    default: return { n: '…' };
  }
}

/**
 * Texte à copier pour le Claude du joueur. t : traduction (clés mq.p.*) ; kind : genre ; cls : classe (anglais) d'une
 * sous-classe ou d'un sort ; name : nom de l'option, si le joueur l'a donné.
 * @param {(key: string, vars?: any) => string} t
 * @param {string} kind
 * @param {{ cls?: string, name?: string }} [o]
 */
export function promptFor(t, kind, { cls = '', name = '' } = {}) {
  const k = MISSING_KINDS.includes(kind) ? kind : 'sort';
  const what = t('mq.p.what.' + k) + (cls && (k === 'sousclasse' || k === 'sort') ? t('mq.p.ofClass', { cls }) : '') + (name ? t('mq.p.named', { name }) : '');
  const example = { format: FORMAT, version: 1, items: [{ kind: k, data: skeleton(k, { cls }) }] };
  const lines = [
    t('mq.p.intro', { what }),
    '',
    t('mq.p.rulesTitle'),
    `1. ${t('mq.p.rule1')}`,
    `2. ${t('mq.p.rule2')}`,
    `3. ${t('mq.p.rule3')}`,
    `4. ${t('mq.p.rule4')}`,
    '',
    t('mq.p.formatTitle'),
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    '',
    t('mq.p.fieldsTitle'),
    ...fieldLines(t, k),
    '',
    ...(k === 'sousclasse' ? [t('mq.p.spellsToo'), ''] : []),
    t('mq.p.end'),
  ];
  return lines.join('\n');
}
function fieldLines(t, k) {
  const common = [`- "n" : ${t('mq.p.f.n')}`, `- "fr" : ${t('mq.p.f.fr')}`, `- "d" : ${t('mq.p.f.d')}`];
  const L = (key, field) => `- "${field}" : ${t(key)}`;
  switch (k) {
    case 'sousclasse': return [...common, L('mq.p.f.cls', 'cls') + ` (${CLASS_EN.join(', ')})`, L('mq.p.f.sum', 'sum'), L('mq.p.f.feats', 'f'), L('mq.p.f.res', 'res'), L('mq.p.f.sp', 'sp'), L('mq.p.f.cast', 'cast')];
    case 'sort': return [...common, L('mq.p.f.lvl', 'lvl'), L('mq.p.f.sch', 'sch') + ` (${SCHOOLS_EN.join(', ')})`, L('mq.p.f.ct', 'ct'), L('mq.p.f.rng', 'rng'), L('mq.p.f.cmp', 'cmp'), L('mq.p.f.mat', 'mat'), L('mq.p.f.dur', 'dur'), L('mq.p.f.conc', 'conc'), L('mq.p.f.rit', 'rit'), L('mq.p.f.spcls', 'cls') + ` (${CLASS_EN.join(', ')})`, L('mq.p.f.hl', 'hl')];
    case 'don': return [...common, L('mq.p.f.ty', 'ty'), L('mq.p.f.pre', 'pre')];
    case 'espece': return [...common, L('mq.p.f.sz', 'sz'), L('mq.p.f.spd', 'spd'), L('mq.p.f.tr', 'tr')];
    case 'historique': return [...common, L('mq.p.f.bgtr', 'tr')];
    default: return common;
  }
}

/**
 * Lecture du fichier rendu par Claude (ou d'un collage de son bloc de code). Accepte l'objet { items } ou la liste, et
 * un texte entouré de ```json … ```. Renvoie { items: [{ kind, data }], problems: [{ i, code }] } ; erreur lisible
 * (code json | format | empty | tooMany) si rien d'exploitable.
 * @param {string} text
 */
export function readClaudeFile(text) {
  const raw = String(text || '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const body = fenced ? fenced[1] : raw.slice(Math.max(0, raw.search(/[[{]/)));
  const items = readImport(body);
  if (!items.length) { const err = new Error('empty'); /** @type {any} */ (err).code = 'empty'; throw err; }
  if (items.length > MAX_PLAYER_FILE) { const err = new Error('tooMany'); /** @type {any} */ (err).code = 'tooMany'; throw err; }
  const problems = [];
  const out = items.map((it, i) => {
    const kind = String(it?.kind || '');
    const data = it?.data && typeof it.data === 'object' && !Array.isArray(it.data) ? { ...it.data } : {};
    delete data.id; delete data.hb;
    if (!MISSING_KINDS.includes(kind)) problems.push({ i, code: 'kind' });
    else if (!String(data.n || '').trim()) problems.push({ i, code: 'name' });
    else if (JSON.stringify(data).includes('…')) problems.push({ i, code: 'placeholder' });
    return { kind, data };
  });
  return { items: out, problems };
}
/** Fiches envoyables (sans problème bloquant) au format d'import. */
export function importBody(read) {
  const bad = new Set(read.problems.filter((p) => p.code !== 'placeholder').map((p) => p.i));
  return { format: FORMAT, version: 1, items: read.items.filter((_, i) => !bad.has(i)).map(({ kind, data }) => ({ kind, data })) };
}
/** Petit résumé d'une fiche pour l'aperçu : [clé de texte, variables]. */
export function summaryOf(item) {
  const d = item.data || {};
  switch (item.kind) {
    case 'sousclasse': return ['mq.sum.sub', { cls: d.cls || '?', n: (d.f || []).length }];
    case 'sort': return ['mq.sum.spell', { lvl: d.lvl ?? '?', sch: d.sch || '?' }];
    case 'don': return ['mq.sum.feat', { ty: d.ty || '?' }];
    case 'espece': return ['mq.sum.species', { n: (d.tr || []).length }];
    case 'historique': return ['mq.sum.bg', { n: (d.tr || []).length }];
    default: return ['mq.sum.other', {}];
  }
}
/** Genre du contenu qui manque selon l'étape de la création (ou de la montée de niveau). */
export const kindOfStep = (step) => ({ species: 'espece', background: 'historique', spells: 'sort', feat: 'don', subclass: 'sousclasse', versatile: 'don' }[step] || 'sort');

/**
 * Sorts du SRD (srd-sorts.json) + sorts maison publiés de la campagne (GET …/homebrew?kind=sort : items), au même format,
 * pour les listes de la création guidée. Un sort maison qui porte le nom d'un sort du SRD ne le remplace pas.
 * @param {any[]} srd
 * @param {any[]} items
 */
export function withHomebrewSpells(srd, items) {
  const names = new Set(srd.flatMap((r) => [r.n, r.fr]).filter(Boolean).map((n) => String(n).toLowerCase()));
  const hb = (items || []).filter((x) => x?.kind === 'sort' && x.published !== false && x.data?.n && !names.has(String(x.data.n).toLowerCase()))
    .map((x) => ({ ...x.data, id: x.ref || x.data.id, lvl: Number(x.data.lvl) || 0, cls: Array.isArray(x.data.cls) ? x.data.cls : [], hb: true }));
  return [...srd, ...hb];
}
