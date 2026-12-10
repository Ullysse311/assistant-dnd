/* 4.0 (chantier atelier-import) : sous-classes maison de la campagne dans le moteur de fiche.
   Le MJ saisit ou colle une sous-classe dans le contenu maison de SA campagne (services/homebrew.js, genre « sousclasse ») :
   aptitudes par niveau avec leur texte, ressources (« X fois par repos long »), sorts toujours préparés par niveau de classe.
   Le moteur ne lit jamais la base : la fiche porte un instantané mécanique de chaque sous-classe maison qu'elle utilise
   (`sheet.maison.sousclasses` : { 'hb-<slug>': définition }), recalculé par le serveur (services/maison-fiche.js) à chaque
   écriture, jamais celui du client. normalize() l'inscrit ici avant tout calcul (derive est synchrone : le registre est
   toujours celui de la fiche qui vient d'être complétée, comme les règles d'une fiche classique, classes.js registerClassic).
   L'instantané ne garde que les noms et niveaux des aptitudes (le texte reste dans le contenu maison, lu par la fiche) :
   la fiche et ses révisions restent petites.

   Définition : { id: 'hb-…', cls: 'druid', en, fr, f: [[niveau, nom, nom français]], resources: [ressource du moteur
   (classes.js : { id, en, fr, max, rec, from })], spells: [[niveau de classe, [ids de sorts]]], missing: [[niveau, nom]]
   (sorts cités mais introuvables), caster?: 'full'|'half'|'third'|'pact', ability?: 'int'|… }.
   Module pur (sans DOM ni Node), sans import du reste du moteur (classes.js l'importe). */

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const RECS = ['long', 'short', 'short1', 'none'];
const CASTERS = ['full', 'half', 'third', 'pact'];
const MAX_F = 60, MAX_RES = 12, MAX_SP_ROWS = 12, MAX_SP = 12;
const str = (v, max = 160) => (v === undefined || v === null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const lvOf = (v) => Math.max(1, Math.min(20, Math.trunc(Number(v)) || 1));
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// ------------------------------------------------------------ maximum d'une ressource
/**
 * Maximum d'une ressource tel que le MJ l'écrit → valeur du moteur (classes.js resourceMax) :
 * « 2 » → 2 ; « pb » (bonus de maîtrise) ; « level » (niveau de classe) ; « wis » (modificateur, minimum 1) → { mod, min: 1 } ;
 * « 3:1, 7:2, 15:3 » (paliers de niveau de classe) → { 3: 1, 7: 2, 15: 3 }. Illisible : null.
 * @param {any} v
 */
export function resourceMaxOf(v) {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 && v <= 99 ? v : null;
  if (v && typeof v === 'object') {
    if (ABS.includes(v.mod)) return { mod: v.mod, min: Math.max(0, Math.min(5, Math.trunc(Number(v.min ?? 1)) || 0)) };
    const steps = Object.entries(v).filter(([k, n]) => /^\d{1,2}$/.test(k) && Number(k) >= 1 && Number(k) <= 20 && Number.isInteger(n) && n >= 0 && n <= 99);
    return steps.length ? Object.fromEntries(steps.map(([k, n]) => [String(Number(k)), n])) : null;
  }
  const s = fold(v);
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) return resourceMaxOf(Number(s));
  if (['pb', 'bm', 'proficiency bonus', 'bonus de maitrise'].includes(s)) return 'pb';
  if (['level', 'niveau', 'class level', 'niveau de classe'].includes(s)) return 'level';
  const ab = { str: 'str', for: 'str', force: 'str', strength: 'str', dex: 'dex', dexterite: 'dex', dexterity: 'dex', con: 'con', constitution: 'con',
    int: 'int', intelligence: 'int', wis: 'wis', sag: 'wis', sagesse: 'wis', wisdom: 'wis', cha: 'cha', charisme: 'cha', charisma: 'cha' }[s];
  if (ab) return { mod: ab, min: 1 };
  const pairs = String(v).split(/[,;]/).map((x) => /^\s*(\d{1,2})\s*[:=]\s*(\d{1,2})\s*$/.exec(x));
  if (pairs.length && pairs.every(Boolean)) return resourceMaxOf(Object.fromEntries(pairs.map((m) => [m[1], Number(m[2])])));
  return null;
}
/** Valeur du moteur → texte du formulaire (inverse de resourceMaxOf). */
export function resourceMaxText(max) {
  if (typeof max === 'number' || max === 'pb' || max === 'level') return String(max);
  if (max && typeof max === 'object') return max.mod ? max.mod : Object.entries(max).map(([k, n]) => `${k}:${n}`).join(', ');
  return '';
}

// ------------------------------------------------------------ fiche maison → définition du moteur
/**
 * Sous-classe du contenu maison (format de services/homebrew.js : { n, fr, cls, f: [{ n, fr, lv, d }], res: [{ n, fr, max,
 * rec, lv }], sp: [{ lv, l: [noms] }], cast?, ab? }) → définition du moteur, ou null si la classe est inconnue.
 * o.classId : identifiant de la classe (déjà résolu par l'appelant : getClass(d.cls)) ; o.spellId(nom) : identifiant du
 * sort de la référence de la campagne (version de règles et sorts maison), ou null.
 * @param {string} id
 * @param {any} d
 * @param {{ classId?: string|null, spellId?: (name: string) => string|null }} [o]
 */
export function subclassDef(id, d, { classId = null, spellId = () => null } = {}) {
  if (!classId || !d || typeof d !== 'object') return null;
  const f = (Array.isArray(d.f) ? d.f : []).slice(0, MAX_F).map((x) => [lvOf(x?.lv), str(x?.n), str(x?.fr)]).filter((x) => x[1]);
  const used = new Set();
  const resources = (Array.isArray(d.res) ? d.res : []).slice(0, MAX_RES).map((r) => {
    const en = str(r?.n), fr = str(r?.fr) || en;
    const max = resourceMaxOf(r?.max);
    let rid = slug(r?.id || en);
    if (!en || !max || !rid) return null;
    while (used.has(rid)) rid = `${rid}-2`;
    used.add(rid);
    return { id: rid, en, fr, max, rec: RECS.includes(r?.rec) ? r.rec : 'long', from: lvOf(r?.lv) };
  }).filter(Boolean);
  const spells = [], missing = [];
  for (const row of (Array.isArray(d.sp) ? d.sp : []).slice(0, MAX_SP_ROWS)) {
    const lv = lvOf(row?.lv);
    const ids = [];
    for (const name of (Array.isArray(row?.l) ? row.l : []).slice(0, MAX_SP)) {
      const n = str(name, 120);
      if (!n) continue;
      const sid = spellId(n);
      if (sid) { if (!ids.includes(sid)) ids.push(sid); } else missing.push([lv, n]);
    }
    if (ids.length) spells.push([lv, ids]);
  }
  return cleanDef(id, { id, cls: classId, en: str(d.n, 120), fr: str(d.fr, 120), f, resources, spells, missing, caster: d.cast, ability: d.ab });
}

/**
 * Définition lue dans une fiche (instantané) : bornée, champs inconnus retirés ; null si elle est illisible. Une fiche peut
 * venir d'un vieux client ou d'un import : rien n'y est cru sans être relu.
 * @param {string} id
 * @param {any} x
 */
export function cleanDef(id, x) {
  if (!x || typeof x !== 'object' || !/^hb-[a-z0-9-]{1,60}$/.test(String(id)) || !ID.test(String(x.cls || ''))) return null;
  const en = str(x.en, 120);
  if (!en) return null;
  const f = (Array.isArray(x.f) ? x.f : []).slice(0, MAX_F).filter(Array.isArray).map(([lv, n, fr]) => [lvOf(lv), str(n), str(fr)]).filter((y) => y[1]);
  const resources = (Array.isArray(x.resources) ? x.resources : []).slice(0, MAX_RES).map((r) => {
    const max = resourceMaxOf(r?.max);
    const rid = ID.test(String(r?.id || '')) ? r.id : '';
    return max && rid && str(r?.en) ? { id: rid, en: str(r.en), fr: str(r.fr) || str(r.en), max, rec: RECS.includes(r?.rec) ? r.rec : 'long', from: lvOf(r?.from) } : null;
  }).filter(Boolean);
  const sid = (s) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(String(s || ''));
  const spells = (Array.isArray(x.spells) ? x.spells : []).slice(0, MAX_SP_ROWS).filter(Array.isArray)
    .map(([lv, ids]) => [lvOf(lv), (Array.isArray(ids) ? ids : []).filter(sid).slice(0, MAX_SP).map(String)]).filter((r) => r[1].length);
  const missing = (Array.isArray(x.missing) ? x.missing : []).slice(0, MAX_SP_ROWS * MAX_SP).filter(Array.isArray).map(([lv, n]) => [lvOf(lv), str(n, 120)]).filter((r) => r[1]);
  return {
    id: String(id), cls: String(x.cls), en, fr: str(x.fr, 120), f, resources, spells, missing,
    ...(CASTERS.includes(x.caster) ? { caster: x.caster } : {}), ...(ABS.includes(x.ability) ? { ability: x.ability } : {}),
  };
}

// ------------------------------------------------------------ registre (instantané de la fiche en cours de calcul)
/** @type {Map<string, any>} */
const REGISTRE = new Map();
/**
 * Inscrit les sous-classes maison d'une fiche (sheet.maison) et oublie celles de la fiche précédente ; renvoie
 * l'instantané relu ({ sousclasses }) ou null. Appelé par normalize() et useRules() (classes.js).
 * @param {any} maison
 */
export function registerMaison(maison) {
  REGISTRE.clear();
  const src = maison && typeof maison === 'object' && maison.sousclasses && typeof maison.sousclasses === 'object' ? maison.sousclasses : null;
  if (!src) return null;
  const out = {};
  for (const [id, x] of Object.entries(src).slice(0, 8)) {
    const def = cleanDef(id, x);
    if (def) { REGISTRE.set(id, def); out[id] = def; }
  }
  return Object.keys(out).length ? { sousclasses: out } : null;
}
/** Sous-classe maison inscrite (identifiant « hb-… »), ou null. */
export const maisonSubclass = (id) => (id && typeof id === 'string' && id.startsWith('hb-') ? REGISTRE.get(id) || null : null);
/** Une sous-classe maison ? (identifiant « hb-… ») */
export const isMaisonId = (id) => typeof id === 'string' && /^hb-[a-z0-9-]{1,60}$/.test(id);
/**
 * Fiche avec l'instantané d'une sous-classe maison en plus (copie superficielle) : aperçu d'une montée de niveau côté client,
 * avant que le serveur n'écrive le sien.
 * @param {any} sheet
 * @param {any} def
 */
export function withMaison(sheet, def) {
  if (!sheet || !def?.id) return sheet;
  const cur = sheet.maison && typeof sheet.maison === 'object' && sheet.maison.sousclasses ? sheet.maison.sousclasses : {};
  return { ...sheet, maison: { sousclasses: { ...cur, [def.id]: def } } };
}
/**
 * Sous-classe maison qui correspond à un texte de fiche (identifiant « hb-… », slug ou nom FR/EN, sans accents) parmi les
 * définitions données, pour la classe donnée : rattachement d'un personnage qui portait déjà le nom de la sous-classe.
 * @param {string} classId
 * @param {string} q
 * @param {any[]} defs
 */
export function matchSubclass(classId, q, defs) {
  const n = fold(q);
  if (!n) return null;
  const mine = (defs || []).filter((x) => x && x.cls === classId);
  return mine.find((x) => x.id === q) || mine.find((x) => [fold(x.id.slice(3)), fold(x.en), fold(x.fr)].filter(Boolean).includes(n)) || null;
}
