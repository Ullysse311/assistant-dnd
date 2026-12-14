// Contenu maison de la campagne (versions de règles, lot 2 : version « personnalisée »).
// Le MJ écrit ou importe des fiches de règles (sorts, monstres, objets, équipement, classes, sous-classes, dons,
// espèces, historiques, règles) au format des données SRD (web/data/srd-*.json) : le compendium, les rencontres, le
// combat, la recherche et le connecteur Claude les montrent à côté de celles de la version de règles de la campagne.
// - Lecture : membres de la campagne, fiches publiées ; brouillons (published = 0) : MJ seulement.
// - Écriture : MJ de la campagne ou administrateur (et organisateurs d'une campagne tenue par les joueurs, geste
//   « maison »). Tout est validé et borné ici (champ par champ, selon le genre) : le texte reste une donnée, échappé à
//   l'affichage (esc/md) comme toute saisie.
// - 4.1 (contenu manquant à la création) : un joueur crée aussi, pour son personnage, une fiche des genres PLAYER_KINDS
//   (sort, sous-classe, don, espèce, historique), publiée d'office et utilisable tout de suite ; il ne modifie ou ne
//   retire que les siennes ; le MJ (ou les organisateurs) est prévenu et garde la main. Le MJ coupe cette possibilité
//   par le réglage settings.maisonJoueurs = false.
// - Réglage settings.homebrewOnly : genres pour lesquels la campagne n'affiche QUE le contenu maison (par ex. espèces
//   maison seulement) ; le contenu de la version de règles de ces genres disparaît du compendium et de la recherche.
// - Réglage settings.hiddenRefs ({ genre: [ids] }) : fiches PRÉCISES de la version de règles masquées par le MJ (un sort
//   interdit, un monstre réservé…). Un joueur ne les voit plus (recherche, fiche : 404 « ref_hidden », connecteur
//   Claude) ; le MJ les voit, marquées hidden: true, et peut les ré-afficher. Le masquage restreint ce que la campagne
//   propose, ce n'est pas un secret : la liste est lisible des membres (le client en a besoin pour ses listes) et les
//   données de la version restent publiques (licence ouverte). Les fiches des personnages ne changent pas.
import { newId, now } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int, bool, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { stripUnsafeKeys } from '../lib/safekeys.js';
import * as srd from './srd.js';
import { peutCommeMj } from '../lib/perms.js';
import { notifyMembers } from './notifications.js';
import { organisateursDe } from '../../shared/tenue.js';
import { resourceMaxOf } from '../../shared/rules/maison.js'; // 4.0 (atelier-import) : maximum d'une ressource maison

export const HB_KINDS = ['sort', 'monstre', 'objet', 'equipement', 'classe', 'sousclasse', 'don', 'espece', 'historique', 'regle'];
export const MAX_ITEMS = 2000;
const MAX_IMPORT = 500;
/** 4.1 : genres qu'un joueur peut créer pour son personnage, et taille d'un import de joueur. */
export const PLAYER_KINDS = ['sort', 'sousclasse', 'don', 'espece', 'historique'];
export const MAX_PLAYER_IMPORT = 40;
const PREFIX = 'hb-';

// ------------------------------------------------------------ validation par genre
const S = (max) => ({ t: 'str', max });
const TEXT = { t: 'str', max: 20000, multiline: true };
const PAIRS = { t: 'pairs', max: 40 };
const FEATS = { t: 'feats', max: 120 };
const SPEC = {
  sort: { lvl: { t: 'int', min: 0, max: 9 }, sch: S(40), schfr: S(40), ct: S(160), rng: S(80), cmp: S(20), mat: S(300), dur: S(80), conc: { t: 'bool' }, rit: { t: 'bool' }, cls: { t: 'list', max: 20, len: 60 }, hl: { t: 'str', max: 4000, multiline: true } },
  monstre: {
    sz: S(20), ty: S(60), al: S(60), ac: { t: 'int', min: 0, max: 50 }, hp: { t: 'int', min: 1, max: 10000 }, hd: S(40), spd: S(160), ab: { t: 'abil' }, sv: S(300), sk: S(300), sen: S(300), lng: S(300),
    cr: { t: 'cr' }, xp: { t: 'int', min: 0, max: 1000000, opt: true }, vul: S(300), res: S(300), imm: S(300), ci: S(300), tr: PAIRS, ac_: PAIRS, ba: PAIRS, re: PAIRS, la: PAIRS,
  },
  objet: { cat: S(60), rar: S(80), rarfr: S(80), att: { t: 'bool' } },
  equipement: { cat: { t: 'list', max: 6, len: 60 }, q: { t: 'num', min: 0, max: 1e7, opt: true }, u: { t: 'enum', of: ['cp', 'sp', 'ep', 'gp', 'pp'] }, w: { t: 'num', min: 0, max: 1e5, opt: true }, dmg: S(60), pr: { t: 'list', max: 12, len: 80 }, rg: S(20), ca: S(60) },
  classe: { hd: { t: 'int', min: 4, max: 20 }, f: FEATS },
  // 4.0 (atelier-import) : ressources (« X fois par repos long ») et sorts toujours préparés par niveau de classe, lus par le
  // moteur de fiche (shared/rules/maison.js) ; type de lanceur et caractéristique d'une sous-classe qui donne l'incantation
  sousclasse: { cls: S(60), sum: S(200), f: FEATS, res: { t: 'res', max: 12 }, sp: { t: 'sprows', max: 12 }, cast: { t: 'opt', of: ['full', 'half', 'third', 'pact'] }, ab: { t: 'opt', of: ['str', 'dex', 'con', 'int', 'wis', 'cha'] } },
  don: { ty: S(40), pre: S(200) },
  espece: { sz: S(20), spd: { t: 'int', min: 0, max: 200, opt: true }, tr: PAIRS },
  historique: { tr: PAIRS },
  regle: { tag: S(80) },
};
const XP = { 0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000 };
const CR_OK = new Set(Object.keys(XP).map(Number));
const pairText = (v, name, max) => str(v, { name, max, trim: false }).replace(/\r\n/g, '\n');

function field(spec, v, name) {
  switch (spec.t) {
    case 'str': return spec.multiline ? (v == null ? '' : pairText(v, name, spec.max)) : str(v ?? '', { name, max: spec.max });
    case 'int': if (spec.opt && (v == null || v === '')) return undefined; return int(v ?? spec.min, { name, min: spec.min, max: spec.max });
    case 'num': {
      if (spec.opt && (v == null || v === '')) return undefined;
      const n = Number(v);
      if (!Number.isFinite(n) || n < spec.min || n > spec.max) throw bad(`Champ « ${name} » : nombre entre ${spec.min} et ${spec.max} attendu.`, 'bad_number', { field: name });
      return n;
    }
    case 'bool': return bool(v, false);
    case 'enum': return v == null || v === '' ? spec.of[3] || spec.of[0] : oneOf(String(v), spec.of, { name });
    case 'list': {
      const a = v == null ? [] : Array.isArray(v) ? v : String(v).split(',');
      if (a.length > spec.max) throw bad(`Champ « ${name} » : ${spec.max} éléments au plus.`, 'too_long', { field: name });
      return a.map((x) => str(x, { name, max: spec.len })).filter(Boolean);
    }
    case 'abil': {
      const a = Array.isArray(v) ? v : [10, 10, 10, 10, 10, 10];
      if (a.length !== 6) throw bad('Caractéristiques : six valeurs attendues (FOR, DEX, CON, INT, SAG, CHA).', 'bad_value', { field: name });
      return a.map((x, i) => int(x, { name: `${name}[${i}]`, min: 1, max: 30 }));
    }
    case 'cr': {
      const n = typeof v === 'string' && /^\d+\/\d+$/.test(v) ? Number(v.split('/')[0]) / Number(v.split('/')[1]) : Number(v ?? 0);
      if (!CR_OK.has(n)) throw bad('Facteur de puissance : 0, 1/8, 1/4, 1/2 ou un entier de 1 à 30.', 'bad_value', { field: name });
      return n;
    }
    case 'pairs': {
      const a = v == null ? [] : v;
      if (!Array.isArray(a) || a.length > spec.max) throw bad(`Champ « ${name} » : liste de ${spec.max} éléments au plus.`, 'bad_value', { field: name });
      return a.map((x, i) => {
        const p = Array.isArray(x) ? { n: x[0], d: x[1] } : x || {};
        const out = { n: str(p.n ?? '', { name: `${name}[${i}].n`, max: 160 }), d: pairText(p.d ?? '', `${name}[${i}].d`, 6000) };
        if (p.fr) out.fr = str(p.fr, { name: `${name}[${i}].fr`, max: 160 });
        return out;
      }).filter((p) => p.n || p.d);
    }
    case 'feats': {
      const a = v == null ? [] : v;
      if (!Array.isArray(a) || a.length > spec.max) throw bad(`Champ « ${name} » : liste de ${spec.max} éléments au plus.`, 'bad_value', { field: name });
      return a.map((x, i) => ({
        id: str(x?.id || '', { name: `${name}[${i}].id`, max: 80 }) || `f${i + 1}`,
        n: str(x?.n ?? '', { name: `${name}[${i}].n`, min: 1, max: 160 }),
        fr: str(x?.fr ?? '', { name: `${name}[${i}].fr`, max: 160 }),
        lv: int(x?.lv ?? 1, { name: `${name}[${i}].lv`, min: 1, max: 20 }),
        sub: str(x?.sub ?? '', { name: `${name}[${i}].sub`, max: 120 }),
        d: pairText(x?.d ?? '', `${name}[${i}].d`, 8000),
      }));
    }
    case 'opt': return v == null || v === '' ? undefined : oneOf(String(v), spec.of, { name });
    case 'res': {
      const a = v == null ? [] : v;
      if (!Array.isArray(a) || a.length > spec.max) throw bad(`Champ « ${name} » : liste de ${spec.max} éléments au plus.`, 'bad_value', { field: name });
      return a.map((x, i) => {
        const n = str(x?.n ?? '', { name: `${name}[${i}].n`, min: 1, max: 160 });
        const max = typeof x?.max === 'number' ? x.max : str(x?.max ?? '', { name: `${name}[${i}].max`, max: 40 });
        if (!resourceMaxOf(max)) throw bad(`Ressource « ${n} » : maximum illisible (un nombre, pb, level, une caractéristique comme wis, ou des paliers 3:1, 7:2).`, 'bad_value', { field: `${name}[${i}].max` });
        return { n, fr: str(x?.fr ?? '', { name: `${name}[${i}].fr`, max: 160 }), max, rec: oneOf(String(x?.rec || 'long'), ['long', 'short', 'short1', 'none'], { name: `${name}[${i}].rec` }), lv: int(x?.lv ?? 1, { name: `${name}[${i}].lv`, min: 1, max: 20 }) };
      });
    }
    case 'sprows': {
      const a = v == null ? [] : v;
      if (!Array.isArray(a) || a.length > spec.max) throw bad(`Champ « ${name} » : liste de ${spec.max} éléments au plus.`, 'bad_value', { field: name });
      return a.map((x, i) => {
        const l = Array.isArray(x?.l) ? x.l : [];
        if (l.length > 12) throw bad(`Champ « ${name}[${i}] » : 12 sorts au plus par niveau.`, 'too_long', { field: name });
        return { lv: int(x?.lv ?? 1, { name: `${name}[${i}].lv`, min: 1, max: 20 }), l: l.map((y, j) => str(y, { name: `${name}[${i}].l[${j}]`, max: 120 })).filter(Boolean) };
      }).filter((x) => x.l.length);
    }
    default: return undefined;
  }
}

// 4.2 (contenu-bilingue) : traduction d'une fiche maison dans l'autre langue, sur le modèle des textes du SRD français
// (`vf`, lus par shared/srd-fr.js) : `vf` = textes français d'une fiche écrite en anglais, `ven` = textes anglais d'une
// fiche écrite en français (une seule des deux). Nom, texte, emplacement supérieur d'un sort, et listes rangées comme
// celles de la fiche (aptitudes `f`, traits `tr`, sections d'un monstre) ; ce que la traduction ne donne pas reste celui
// de l'original. Le nom traduit complète aussi le nom français manquant (`fr`) d'une fiche écrite en anglais.
export const TRAD_KEYS = ['vf', 'ven'];
const TRAD_LISTES = { classe: ['f'], sousclasse: ['f'], espece: ['tr'], historique: ['tr'], monstre: ['tr', 'ac_', 'ba', 're', 'la'] };
function tradMaison(k, v, out, name) {
  if (v == null || v === '') return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad(`Champ « ${name} » : objet attendu.`, 'bad_value', { field: name });
  const t = {};
  const n = str(v.n ?? '', { name: `${name}.n`, max: 120 });
  if (n) t.n = n;
  const d = field(TEXT, v.d, `${name}.d`);
  if (d) t.d = d;
  if (k === 'sort') { const hl = field(SPEC.sort.hl, v.hl, `${name}.hl`); if (hl) t.hl = hl; }
  for (const key of TRAD_LISTES[k] || []) {
    if (v[key] == null) continue;
    const src = Array.isArray(out[key]) ? out[key] : [];
    if (!Array.isArray(v[key]) || v[key].length > src.length) throw bad(`Champ « ${name}.${key} » : une traduction par élément de la fiche (${src.length} au plus).`, 'bad_value', { field: `${name}.${key}` });
    const items = v[key].map((x, i) => {
      const p = Array.isArray(x) ? { n: x[0], d: x[1] } : x || {};
      return { n: str(p.n ?? '', { name: `${name}.${key}[${i}].n`, max: 160 }), d: pairText(p.d ?? '', `${name}.${key}[${i}].d`, 8000) };
    });
    if (!items.some((x) => x.n || x.d)) continue;
    // monstre : section entière en paires [nom, texte], l'original là où la traduction manque ; sinon une entrée par
    // élément (null : pas de traduction pour celui-là)
    t[key] = k === 'monstre' ? src.map((o, i) => (items[i] && (items[i].n || items[i].d) ? [items[i].n || o[0], items[i].d || o[1]] : o))
      : items.map((x) => (x.n || x.d ? x : null));
  }
  if (k === 'monstre') { const al = (TRAD_LISTES.monstre).filter((key) => t[key]); if (al.length) t.al = al; }
  return Object.keys(t).length ? t : undefined;
}

/** Fiche validée et bornée au format des données SRD du genre (champs inconnus retirés). */
export function normalize(kind, data) {
  const k = oneOf(kind, HB_KINDS, { name: 'genre' });
  const d = stripUnsafeKeys(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
  const out = { n: str(d.n, { name: 'nom', min: 1, max: 120 }), fr: str(d.fr ?? '', { name: 'nom français', max: 120 }), d: field(TEXT, d.d, 'description') };
  for (const [key, spec] of Object.entries(SPEC[k])) {
    const v = field(spec, d[key], key);
    if (v !== undefined) out[key] = v;
  }
  // monstre : blocs en paires [nom, texte] (srd-monstres.json) ; espèce, historique : objets { n, fr?, d } (srd-classes.json)
  if (k === 'monstre') {
    for (const key of ['tr', 'ac_', 'ba', 're', 'la']) out[key] = out[key].map((p) => [p.n, p.d]);
    if (out.xp === undefined) out.xp = XP[out.cr] ?? 0;
    out.pb = Math.max(2, Math.ceil(Math.max(out.cr, 1) / 4) + 1);
    out.init = Math.floor((out.ab[1] - 10) / 2);
    out.initScore = 10 + out.init;
  }
  if (k === 'equipement' && !out.cat.length) out.cat = ['Adventuring Gear'];
  const vf = tradMaison(k, d.vf, out, 'vf');
  const ven = tradMaison(k, d.ven, out, 'ven');
  if (vf && ven) throw bad('Une seule traduction par fiche maison : vf (français, pour une fiche écrite en anglais) ou ven (anglais, pour une fiche écrite en français).', 'bad_value', { field: 'ven' });
  if (vf) {
    out.vf = vf;
    if (!out.fr && vf.n) out.fr = vf.n;
    for (const key of ['f', 'tr']) if (Array.isArray(vf[key]) && k !== 'monstre') vf[key].forEach((x, i) => { const o = out[key][i]; if (x?.n && o && typeof o === 'object' && !Array.isArray(o) && !o.fr) o.fr = x.n; });
  }
  if (ven) out.ven = ven;
  return out;
}
const slugOf = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'fiche';

// ------------------------------------------------------------ lecture
/** MJ, administrateur, ou organisateur d'une campagne tenue par les joueurs : gère tout le contenu maison. */
const manages = (ctx, actor) => !!(actor.isGm || actor.user?.isAdmin || peutCommeMj(ctx, actor, 'maison'));
/** 4.1 : la campagne laisse-t-elle ses joueurs créer leur contenu manquant (réglage settings.maisonJoueurs, oui par défaut) ? */
export const playersMayCreate = (ctx, cid) => settingsOf(ctx, cid).maisonJoueurs !== false;
const playerWriter = (ctx, actor) => !!actor && actor.role === 'player' && !actor.readOnly && !actor.display && playersMayCreate(ctx, actor.campaignId);
/**
 * Droit d'écriture sur un genre : 'gm' (gestion complète), 'player' (sa propre fiche d'un genre de PLAYER_KINDS) ou refus.
 * @returns {'gm'|'player'}
 */
function writerOf(ctx, actor, kind) {
  if (manages(ctx, actor)) return 'gm';
  if (playerWriter(ctx, actor) && (kind === undefined || PLAYER_KINDS.includes(kind))) return 'player';
  throw forbidden(playerWriter(ctx, actor) ? 'Un joueur ne crée que des sorts, sous-classes, dons, espèces et historiques.' : 'Réservé au MJ.');
}
const SELECT = 'SELECT h.*, u.display_name AS by_name FROM homebrew h LEFT JOIN users u ON u.id = h.created_by';
function rowOut(r) {
  const data = parseJson(r.data) || {};
  return { id: r.id, kind: r.kind, slug: r.slug, ref: PREFIX + r.slug, published: !!r.published, version: r.version, createdBy: r.created_by || null, byName: r.by_name || null, createdAt: r.created_at, updatedAt: r.updated_at, data: { ...data, id: PREFIX + r.slug, hb: true } };
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ kind?: string }} [options]
 */
function rows(ctx, actor, { kind } = {}) {
  const pub = manages(ctx, actor) ? '' : 'AND h.published = 1';
  const k = kind ? 'AND h.kind = @kind' : '';
  return ctx.db.prepare(`${SELECT} WHERE h.campaign_id = @cid ${pub} ${k} ORDER BY h.kind, h.slug`).all({ cid: actor.campaignId, kind });
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ kind?: string }} [options]
 */
export function list(ctx, actor, { kind } = {}) {
  if (kind !== undefined && kind !== '') oneOf(kind, HB_KINDS, { name: 'genre' });
  return rows(ctx, actor, { kind: kind || undefined }).map(rowOut);
}
export function get(ctx, actor, id) {
  const r = ctx.db.prepare(`${SELECT} WHERE h.id = ? AND h.campaign_id = ?`).get(String(id), actor.campaignId);
  if (!r || (!r.published && !manages(ctx, actor))) throw notFound('Fiche maison introuvable.');
  return rowOut(r);
}
/** Fiche maison par genre et référence (« hb-<slug> »), ou null. */
export function byRef(ctx, actor, kind, ref) {
  if (!String(ref).startsWith(PREFIX)) return null;
  const r = ctx.db.prepare(`${SELECT} WHERE h.campaign_id = ? AND h.kind = ? AND h.slug = ?`).get(actor.campaignId, kind, String(ref).slice(PREFIX.length));
  return r && (r.published || manages(ctx, actor)) ? rowOut(r) : null;
}

// ------------------------------------------------------------ écriture (MJ, administrateur ; 4.1 : joueur, ses fiches)
function uniqueSlug(ctx, cid, kind, base, exceptId = null) {
  let s = base; let i = 2;
  while (ctx.db.prepare('SELECT id FROM homebrew WHERE campaign_id = ? AND kind = ? AND slug = ? AND id IS NOT ?').get(cid, kind, s, exceptId)) s = `${base}-${i++}`;
  return s;
}
const publish = (ctx, actor, id, action) => ctx.hub?.publish(actor.campaignId, { kind: 'homebrew', id, action });
/**
 * 4.1 : fiches créées par quelqu'un qui n'est pas MJ de la campagne (joueur, organisateur, administrateur qui joue) → au MJ (ou aux organisateurs d'une campagne tenue par les joueurs), qui les relit
 * et garde la main (modifier, retirer). Nom de la première fiche, genre, référence et nombre.
 */
function tellManagers(ctx, actor, recs) {
  if (!recs.length) return;
  const orgs = organisateursDe(settingsOf(ctx, actor.campaignId));
  const first = recs[0];
  notifyMembers(ctx, actor.campaignId, 'homebrew_player', { by: actor.user?.displayName || '', kind: first.kind, ref: first.ref, name: { n: first.data.n, fr: first.data.fr || '' }, count: recs.length },
    { except: [actor.userId], filter: (m) => m.role === 'gm' || orgs.includes(m.user_id) });
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ kind?: string, data?: any, published?: boolean, slug?: string }} [options]
 * @param {{ quiet?: boolean }} [more]
 */
export function create(ctx, actor, { kind, data, published = true, slug } = {}, { quiet = false } = {}) {
  const who = writerOf(ctx, actor, kind);
  if (who === 'player') published = true; // la fiche d'un joueur sert tout de suite (le MJ la voit et peut la retirer)
  const n = ctx.db.prepare('SELECT COUNT(*) AS n FROM homebrew WHERE campaign_id = ?').get(actor.campaignId).n;
  if (n >= MAX_ITEMS) throw bad(`Contenu maison : ${MAX_ITEMS} fiches au plus par campagne.`, 'too_many');
  const rec = normalize(kind, data);
  const id = newId();
  const t = now();
  const s = uniqueSlug(ctx, actor.campaignId, kind, slugOf(slug || rec.n));
  ctx.db.prepare('INSERT INTO homebrew (id, campaign_id, kind, slug, data, published, version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
    .run(id, actor.campaignId, kind, s, toJson(rec), bool(published, true) ? 1 : 0, actor.userId, t, t);
  const out = get(ctx, actor, id);
  if (!quiet) { publish(ctx, actor, id, 'created'); if (!actor.isGm) tellManagers(ctx, actor, [out]); }
  return out;
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ data?: any, published?: boolean, ifVersion?: number }} [options]
 */
export function update(ctx, actor, id, { data, published, ifVersion } = {}) {
  const r = ctx.db.prepare('SELECT * FROM homebrew WHERE id = ? AND campaign_id = ?').get(String(id), actor.campaignId);
  const who = writerOf(ctx, actor, r?.kind);
  if (!r || (who === 'player' && r.created_by !== actor.userId)) throw (r && r.published ? forbidden('Seul le MJ modifie la fiche d’un autre.') : notFound('Fiche maison introuvable.'));
  if (who === 'player') published = undefined;
  if (ifVersion !== undefined && Number(ifVersion) !== r.version) throw conflict(undefined, { current: rowOut(r) });
  const rec = data !== undefined ? normalize(r.kind, data) : parseJson(r.data);
  const slug = data !== undefined && rec.n !== parseJson(r.data)?.n ? uniqueSlug(ctx, actor.campaignId, r.kind, slugOf(rec.n), r.id) : r.slug;
  ctx.db.prepare('UPDATE homebrew SET data = ?, slug = ?, published = ?, version = version + 1, updated_at = ? WHERE id = ?')
    .run(toJson(rec), slug, published === undefined ? r.published : (bool(published) ? 1 : 0), now(), r.id);
  publish(ctx, actor, r.id, 'updated');
  return get(ctx, actor, r.id);
}
export function remove(ctx, actor, id) {
  const r = ctx.db.prepare('SELECT id, kind, published, created_by FROM homebrew WHERE id = ? AND campaign_id = ?').get(String(id), actor.campaignId);
  const who = writerOf(ctx, actor, r?.kind);
  if (!r || (who === 'player' && r.created_by !== actor.userId)) throw (r && r.published ? forbidden('Seul le MJ retire la fiche d’un autre.') : notFound('Fiche maison introuvable.'));
  ctx.db.prepare('DELETE FROM homebrew WHERE id = ?').run(r.id);
  publish(ctx, actor, r.id, 'deleted');
  return { ok: true };
}

/**
 * Import d'un fichier de contenu maison : { format: 'grimoire-homebrew', items: [{ kind, data, published? }] } ou
 * directement la liste. Tout ou rien : la première fiche invalide annule l'import (message avec son numéro).
 * mode 'add' (défaut) : ajoute (noms déjà pris : « -2 ») ; 'replace' : une fiche du même genre et du même nom est
 * remplacée.
 */
export function importItems(ctx, actor, body = {}) {
  const who = writerOf(ctx, actor);
  const items = Array.isArray(body) ? body : Array.isArray(body.items) ? body.items : null;
  if (!items) throw bad('Fichier de contenu maison : liste « items » attendue.', 'bad_request');
  const max = who === 'player' ? MAX_PLAYER_IMPORT : MAX_IMPORT;
  if (items.length > max) throw bad(`Import : ${max} fiches au plus à la fois.`, 'too_many');
  // 4.1 : un joueur ajoute seulement (jamais de remplacement), des genres permis, publiés d'office
  const mode = body.mode === 'replace' && who === 'gm' ? 'replace' : 'add';
  if (who === 'player') {
    const i = items.findIndex((it) => !PLAYER_KINDS.includes(it?.kind));
    if (i >= 0) throw forbidden(`Fiche n° ${i + 1} : un joueur ne crée que des sorts, sous-classes, dons, espèces et historiques.`);
  }
  // validation complète d'abord (aucune écriture si une fiche est invalide)
  const ready = items.map((it, i) => {
    try { return { kind: oneOf(it?.kind, HB_KINDS, { name: 'genre' }), rec: normalize(it?.kind, it?.data ?? it), published: it?.published === undefined || who === 'player' ? true : bool(it.published) }; } catch (e) {
      e.message = `Fiche n° ${i + 1} : ${e.message}`; throw e;
    }
  });
  const out = { created: 0, replaced: 0 };
  /** @type {any[]} */
  const made = [];
  ctx.db.transaction(() => {
    for (const x of ready) {
      const same = mode === 'replace' ? ctx.db.prepare('SELECT id FROM homebrew WHERE campaign_id = ? AND kind = ? AND slug = ?').get(actor.campaignId, x.kind, slugOf(x.rec.n)) : null;
      if (same) { ctx.db.prepare('UPDATE homebrew SET data = ?, published = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(x.rec), x.published ? 1 : 0, now(), same.id); out.replaced++; }
      else { made.push(create(ctx, actor, { kind: x.kind, data: x.rec, published: x.published }, { quiet: true })); out.created++; }
    }
  })();
  publish(ctx, actor, null, 'imported');
  if (!actor.isGm) tellManagers(ctx, actor, made);
  return { ...out, total: list(ctx, actor).length, items: made.map((x) => ({ id: x.id, kind: x.kind, ref: x.ref, n: x.data.n, fr: x.data.fr || '' })) };
}
/** Export de tout le contenu maison (MJ) au format d'import. */
export function exportAll(ctx, actor) {
  if (!manages(ctx, actor)) throw forbidden('Réservé au MJ.');
  return { format: 'grimoire-homebrew', version: 1, exportedAt: now(), items: list(ctx, actor).map((x) => { const { id: _id, hb: _hb, ...data } = x.data; return { kind: x.kind, published: x.published, data }; }) };
}

// ------------------------------------------------------------ référence fusionnée (version de règles + contenu maison)
const MTYPE_FR = { beast: 'bête', dragon: 'dragon', monstrosity: 'créature monstrueuse', fiend: 'fiélon', humanoid: 'humanoïde', undead: 'mort-vivant', celestial: 'céleste', elemental: 'élémentaire', construct: 'créature artificielle', giant: 'géant', fey: 'fée', aberration: 'aberration', plant: 'plante', ooze: 'vase' };
const crText = (cr) => ({ 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[cr] || String(cr));
/** Sous-titre d'index (français, comme srd-index.json ; l'interface le traduit). */
export function subOf(kind, d) {
  switch (kind) {
    case 'sort': return `${d.lvl ? `Niveau ${d.lvl}` : 'Sort mineur'} · ${d.schfr || d.sch || ''}`.replace(/ · $/, '');
    case 'monstre': return `FP ${crText(d.cr)} · ${MTYPE_FR[String(d.ty || '').toLowerCase()] || d.ty || ''}`;
    case 'objet': return `${d.rarfr || d.rar || ''}${d.att ? ' · harmonisation' : ''}`;
    case 'equipement': return d.q != null ? `${d.q} ${d.u || 'gp'}` : '';
    case 'classe': return `Classe · d${d.hd || 8}`;
    case 'sousclasse': return `Sous-classe · ${d.cls || ''}`;
    case 'don': return `Don${d.ty ? ` · ${d.ty}` : ''}`;
    case 'espece': return 'Espèce';
    case 'historique': return 'Historique';
    default: return `Règles${d.tag ? ` · ${d.tag}` : ''}`;
  }
}
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};
/** Genres pour lesquels la campagne n'affiche que son contenu maison (settings.homebrewOnly). */
export function onlyKinds(ctx, cid) {
  const v = settingsOf(ctx, cid).homebrewOnly;
  return Array.isArray(v) ? v.filter((k) => HB_KINDS.includes(k)) : [];
}
// ------------------------------------------------------------ fiches masquées (settings.hiddenRefs)
export const MAX_HIDDEN = 1000;
const REF_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;
/**
 * Validation du réglage hiddenRefs (écrit par le MJ) : { genre: [ids] } ; genres de la référence (srd.KINDS), ids de
 * la version de règles (pas de fiche maison « hb-… » : elle se met en brouillon), sans doublon, MAX_HIDDEN au plus.
 */
export function checkHidden(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('Réglage « fiches masquées » : objet attendu.', 'bad_request');
  const out = {};
  let n = 0;
  for (const [k, ids] of Object.entries(v)) {
    const kind = oneOf(k, srd.KINDS, { name: 'genre' });
    if (!Array.isArray(ids)) throw bad('Réglage « fiches masquées » : liste d’identifiants attendue par genre.', 'bad_request');
    const list = [...new Set(ids.map((x) => String(x ?? '').trim()))];
    for (const id of list) if (!REF_ID.test(id) || id.startsWith(PREFIX)) throw bad('Réglage « fiches masquées » : identifiant de fiche invalide.', 'bad_request');
    n += list.length;
    if (list.length) out[kind] = list;
  }
  if (n > MAX_HIDDEN) throw bad(`Réglage « fiches masquées » : ${MAX_HIDDEN} fiches au plus.`, 'too_long');
  return out;
}
/** Fiches masquées de la campagne : Map genre → Set(ids) (réglage illisible : aucune). */
export function hiddenRefs(ctx, cid) {
  const v = settingsOf(ctx, cid).hiddenRefs;
  const m = new Map();
  if (!v || typeof v !== 'object' || Array.isArray(v)) return m;
  for (const [k, ids] of Object.entries(v)) if (srd.KINDS.includes(k) && Array.isArray(ids)) m.set(k, new Set(ids.map(String)));
  return m;
}
const isHiddenIn = (m, kind, id) => !!m.get(kind)?.has(String(id));
/** La fiche (version de règles) est-elle masquée dans la campagne ? */
export const isHiddenRef = (ctx, cid, kind, id) => isHiddenIn(hiddenRefs(ctx, cid), kind, id);
/** Filtre des résultats de la version de règles pour un acteur : le MJ garde tout (marqué hidden), un joueur perd les fiches masquées. */
export function hiddenFilter(ctx, actor) {
  const m = hiddenRefs(ctx, actor.campaignId);
  if (!m.size) return (list) => list;
  return (list) => (actor.isGm ? list.map((h) => (isHiddenIn(m, h.kind, h.id) ? { ...h, hidden: true } : h)) : list.filter((h) => !isHiddenIn(m, h.kind, h.id)));
}
/** Erreur d'une fiche masquée demandée par un joueur (404, code ref_hidden). */
export const hiddenError = () => new AppError(404, 'ref_hidden', 'Fiche masquée par le MJ pour cette campagne.');
/**
 * Masquer ou ré-afficher une fiche de la version de règles (MJ ou administrateur). Masquer une fiche inconnue de la
 * version de la campagne : 404 ; ré-afficher : toujours possible (fiche d'une ancienne version comprise). → { hiddenRefs }.
 */
export function setHidden(ctx, actor, kind, id, hidden) {
  if (!actor.isGm && !actor.user?.isAdmin) throw forbidden('Seul le MJ masque une fiche.');
  const k = oneOf(kind, srd.KINDS, { name: 'genre' });
  const ref = String(id ?? '').trim();
  if (!REF_ID.test(ref) || ref.startsWith(PREFIX)) throw bad('Réglage « fiches masquées » : identifiant de fiche invalide.', 'bad_request');
  const on = bool(hidden, true);
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  if (on && !srd.get(ctx, k, ref, { ruleset })) throw notFound('Fiche introuvable.');
  return ctx.db.transaction(() => {
    const c = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(actor.campaignId);
    const settings = parseJson(c?.settings) || {};
    const cur = Object.fromEntries([...hiddenRefs(ctx, actor.campaignId)].map(([kk, set]) => [kk, [...set]]));
    const list = new Set(cur[k] || []);
    if (on) list.add(ref); else list.delete(ref);
    if (list.size) cur[k] = [...list]; else delete cur[k];
    const next = checkHidden(cur);
    ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson({ ...settings, hiddenRefs: next }), actor.campaignId);
    ctx.hub?.publish(actor.campaignId, { kind: 'campaign', id: actor.campaignId, action: 'updated' });
    return { kind: k, id: ref, hidden: on, hiddenRefs: next };
  })();
}

/** Champs bruts utiles aux filtres du compendium (niveau, école… ; FP, type, taille ; rareté, catégorie, harmonisation). */
const FACET_FIELDS = { sort: ['lvl', 'sch', 'schfr', 'cls', 'rit', 'conc'], monstre: ['cr', 'ty', 'sz'], objet: ['rar', 'rarfr', 'cat', 'att'] };
export function facetFields(kind, d) {
  const keys = FACET_FIELDS[kind];
  if (!keys) return null;
  return Object.fromEntries(keys.filter((k) => d?.[k] !== undefined).map((k) => [k, d[k]]));
}
/** Lignes d'index du contenu maison lisible par l'acteur : { kind, id, en, fr, sub, hb, draft, f? }. */
export function indexRows(ctx, actor) {
  return rows(ctx, actor).map((r) => {
    const d = parseJson(r.data) || {};
    const f = facetFields(r.kind, d);
    return { kind: r.kind, id: PREFIX + r.slug, en: d.n, fr: d.fr || '', sub: subOf(r.kind, d), hb: true, ...(r.published ? {} : { draft: true }), ...(f ? { f } : {}) };
  });
}
/** Ligne d'index d'un monstre maison dont le joueur ne voit pas les statistiques : ni FP dans le sous-titre ni dans « f ». */
export function hideStatsRow(r) {
  const { cr: _cr, ...f } = r.f || {};
  const ty = String(f.ty || '');
  return { ...r, sub: MTYPE_FR[ty.toLowerCase()] || ty, f };
}
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/**
 * Recherche dans la référence de la campagne : version de règles (sans les genres « maison seulement ») + contenu
 * maison (d'abord, à score égal). Même forme que srd.search.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} q
 * @param {{ kind?: string, limit?: number|string }} [options]
 */
export function search(ctx, actor, q, { kind, limit = 20 } = {}) {
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const only = new Set(onlyKinds(ctx, actor.campaignId));
  const max = Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 20));
  const base = srd.available(ctx, { ruleset }) ? hiddenFilter(ctx, actor)(srd.search(ctx, q, { kind, limit: 100, ruleset }).filter((h) => !only.has(h.kind))) : [];
  const n = norm(q).trim();
  if (!n) return [];
  const words = n.split(/\s+/);
  const hb = indexRows(ctx, actor).filter((r) => (!kind || r.kind === kind) && words.every((w) => norm(`${r.en} ${r.fr}`).includes(w)))
    .map((r) => ({ kind: r.kind, id: r.id, en: r.en, fr: r.fr, sub: r.sub, hb: true }));
  return [...hb, ...base].slice(0, max);
}
/**
 * Fiche de la référence de la campagne (maison si « hb-… », sinon la version de règles), avec sa provenance. Fiche
 * masquée par le MJ : null pour un joueur (o.throwHidden : erreur ref_hidden), marquée hidden: true pour le MJ.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} kind
 * @param {string} id
 * @param {{ throwHidden?: boolean, lang?: string }} [o] lang 'fr' : textes officiels du SRD français joints (item.vf) et mention française
 * @returns {{ kind: string, item: any, homebrew?: { id: string, published: boolean, version: number, createdBy?: string|null, by?: string|null }, ruleset: string, attribution: string|null, hidden?: boolean } | null}
 */
export function getRef(ctx, actor, kind, id, o = {}) {
  const k = oneOf(kind, srd.KINDS, { name: 'type' });
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const hb = HB_KINDS.includes(k) ? byRef(ctx, actor, k, id) : null;
  if (hb) return { kind: k, item: hb.data, homebrew: { id: hb.id, published: hb.published, version: hb.version, createdBy: hb.createdBy, by: hb.byName }, ruleset, attribution: null };
  if (onlyKinds(ctx, actor.campaignId).includes(k)) return null;
  const rec = srd.get(ctx, k, String(id), { ruleset, lang: o.lang });
  if (!rec) return null;
  const hidden = isHiddenRef(ctx, actor.campaignId, k, rec.id ?? id);
  if (hidden && !actor.isGm) { if (o.throwHidden) throw hiddenError(); return null; }
  return { kind: k, item: rec, ruleset, attribution: srd.attributionOf(ruleset, rec.vf ? o.lang : 'en'), ...(hidden ? { hidden: true } : {}) };
}
