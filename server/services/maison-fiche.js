// 4.0 (chantier atelier-import) : sous-classes maison de la campagne sur les fiches de personnage.
// Le MJ saisit ou colle une sous-classe (contenu maison, services/homebrew.js) ; ce service en tire la définition du moteur
// (shared/rules/maison.js : aptitudes par niveau, ressources, sorts toujours préparés) et la pose dans la fiche
// (`sheet.maison.sousclasses`), toujours recalculée ici, jamais celle envoyée par le client :
// - à la montée de niveau (choix d'une sous-classe maison, par son identifiant « hb-… » ou son nom) et à chaque écriture de
//   la fiche (création, édition libre) ;
// - quand le MJ crée, modifie ou importe une sous-classe ou un sort maison : un personnage qui portait déjà l'identifiant ou
//   le nom de la sous-classe (« Cercle de la Brume murmurante » écrit à la main) s'y rattache tout seul, avec une révision « Sous-classe
//   maison rattachée » (historique, annulable) ;
// - les sorts toujours préparés de la sous-classe sont recopiés sur la fiche (action spellSync du moteur), sans compter
//   dans les sorts préparés.
// Seules les fiches publiées comptent (un brouillon du MJ n'arrive sur aucune fiche). Une fiche des versions de 2014 n'a
// pas de sous-classe maison (son instantané `rules` décrit déjà tout). Une sous-classe maison retirée ou dépubliée : la
// fiche garde l'instantané qu'elle avait (rien ne disparaît d'une fiche sans geste de son joueur).
import { parseJson } from '../db/index.js';
import { bad } from '../lib/errors.js';
import * as hb from './homebrew.js';
import * as srd from './srd.js';
import { getClass } from '../../shared/rules/classes.js';
import { subclassDef, matchSubclass, isMaisonId, cleanDef } from '../../shared/rules/maison.js';
import { loadRules, saveSheetAs } from './characters.js';

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
/** Lecteur « membre » : seules les fiches maison publiées. */
const lecteur = (actor) => ({ ...actor, isGm: false });

/** Index des sorts de la référence de la campagne (sorts maison publiés d'abord, puis la version de règles) : nom → id. */
function spellIndex(ctx, actor) {
  const m = new Map();
  const add = (r) => { for (const n of [r?.n, r?.fr, String(r?.id || '').replace(/-/g, ' ')]) { const k = fold(n); if (k && !m.has(k)) m.set(k, r.id); } };
  for (const x of hb.list(ctx, lecteur(actor), { kind: 'sort' })) add(x.data);
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  if (srd.available(ctx, { ruleset })) for (const r of srd.all(ctx, 'sort', { ruleset })) add(r);
  return m;
}

/**
 * Définitions du moteur des sous-classes maison publiées de la campagne de l'acteur (classe reconnue seulement).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 */
export function definitions(ctx, actor) {
  const rows = hb.list(ctx, lecteur(actor), { kind: 'sousclasse' });
  if (!rows.length) return [];
  const idx = rows.some((x) => Array.isArray(x.data?.sp) && x.data.sp.length) ? spellIndex(ctx, actor) : new Map();
  return rows.map((x) => subclassDef(x.ref, x.data, { classId: getClass(x.data?.cls)?.id || null, spellId: (n) => idx.get(fold(n)) || null })).filter(Boolean);
}

/**
 * Rattache les sous-classes maison d'une fiche du moteur 2024 (modifiée sur place) : une entrée de classe dont la sous-classe
 * est l'identifiant « hb-… », le slug ou le nom (FR ou EN) d'une sous-classe maison de la même classe prend son identifiant ;
 * l'instantané `maison` est recalculé. o.extra : { classId, subclass } choisi par une montée de niveau (sous-classe pas encore
 * sur la fiche) ; o.previous : instantané déjà enregistré (gardé pour une sous-classe maison qui n'est plus publiée) ;
 * o.defs : définitions déjà lues. Renvoie { attached: [définitions rattachées par leur nom], extra: définition choisie | null }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} sheet
 * @param {{ extra?: { classId?: string, subclass?: string } | null, previous?: any, defs?: any[] | null }} [o]
 */
export function attacher(ctx, actor, sheet, { extra = null, previous = null, defs = null } = {}) {
  const out = { attached: [], extra: null };
  if (!sheet || typeof sheet !== 'object' || Array.isArray(sheet)) return out;
  if (sheet.rules) { delete sheet.maison; return out; }
  const classes = Array.isArray(sheet.classes) ? sheet.classes.filter((e) => e && typeof e === 'object') : [];
  if (!classes.some((e) => e.subclass) && !extra?.subclass) { delete sheet.maison; return out; }
  const all = defs || definitions(ctx, actor);
  const old = previous && typeof previous === 'object' && previous.sousclasses && typeof previous.sousclasses === 'object' ? previous.sousclasses : {};
  const keep = {};
  for (const e of classes) {
    const c = getClass(e.id);
    if (!c || c.classic || !e.subclass || c.subclasses?.[e.subclass]) continue; // sous-classe du SRD : jamais remplacée
    const def = matchSubclass(c.id, String(e.subclass), all);
    if (def) {
      if (e.subclass !== def.id) { out.attached.push(def); e.subclass = def.id; }
      keep[def.id] = def;
    } else if (isMaisonId(e.subclass) && old[e.subclass]) {
      const kept = cleanDef(e.subclass, old[e.subclass]);
      if (kept) keep[e.subclass] = kept;
    }
  }
  if (extra?.subclass) {
    const c = getClass(extra.classId || classes[0]?.id);
    const def = c && !c.classic ? matchSubclass(c.id, String(extra.subclass), all) : null;
    if (def) { keep[def.id] = def; out.extra = def; }
  }
  if (Object.keys(keep).length) sheet.maison = { sousclasses: keep }; else delete sheet.maison;
  return out;
}

/**
 * Fiches des sorts toujours préparés des sous-classes maison qui manquent sur la fiche (pour l'action spellSync du moteur),
 * lues dans la référence de la campagne (sorts maison ou de la version de règles).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} sheet
 */
export function sortsManquants(ctx, actor, sheet) {
  const sous = sheet?.maison?.sousclasses || {};
  const have = new Set((Array.isArray(sheet?.spells) ? sheet.spells : []).filter((x) => x && typeof x === 'object').map((x) => `${x.id}|${x.classId || ''}`));
  const out = new Map();
  for (const e of Array.isArray(sheet?.classes) ? sheet.classes : []) {
    const def = e && sous[e.subclass];
    if (!def || def.cls !== e.id) continue;
    for (const [from, ids] of def.spells || []) {
      if ((Number(e.level) || 0) < from) continue;
      for (const id of ids) {
        if (have.has(`${id}|${e.id}`) || out.has(id)) continue;
        const r = hb.getRef(ctx, actor, 'sort', id);
        if (r?.item) out.set(id, r.item);
      }
    }
  }
  return [...out.values()];
}

/**
 * 4.0 (finitions-b) : don maison de la campagne (« hb-<slug> ») pris à la montée de niveau (advance : feat) ou avec « prendre
 * un don » (featTake : feat) : son nom vient de la fiche maison publiée, lue ici (jamais celui envoyé par le client) ; une
 * fiche introuvable ou non publiée est refusée. Renvoie les arguments complétés (homebrew ou featHomebrew pour le moteur).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} action
 * @param {any} args
 */
export function donMaison(ctx, actor, action, args) {
  if (!args || typeof args !== 'object' || (action !== 'advance' && action !== 'featTake')) return args;
  const { homebrew: _h, featHomebrew: _f, ...rest } = args;
  const id = String((action === 'advance' ? rest.feat : rest.feat ?? rest.id) || '');
  if (!id.startsWith('hb-')) return rest;
  const r = hb.getRef(ctx, actor, 'don', id);
  if (!r?.homebrew || !r.item?.n) throw bad('Don maison introuvable dans la campagne.', 'feat_unknown');
  const h = { n: String(r.item.n), ...(r.item.fr ? { fr: String(r.item.fr) } : {}) };
  return action === 'advance' ? { ...rest, featHomebrew: h } : { ...rest, homebrew: h };
}

/**
 * Avant une montée de niveau (advance, levelUp) : une sous-classe choisie par son nom devient son identifiant « hb-… », et
 * son instantané est posé sur la fiche (le moteur la connaît pendant le calcul). Renvoie { sheet, args }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} sheet
 * @param {any} args
 */
export function avantMontee(ctx, actor, sheet, args) {
  if (!sheet || sheet.rules) return { sheet, args };
  const r = attacher(ctx, actor, sheet, { extra: args?.subclass ? { classId: args.classId, subclass: args.subclass } : null, previous: sheet.maison });
  return { sheet, args: r.extra ? { ...args, subclass: r.extra.id } : args };
}

/**
 * 4.0.2 (chantier niveau-5) : fiches des sorts à recopier sur la fiche après une montée de niveau : sorts toujours préparés
 * de la sous-classe maison (sortsManquants), des aptitudes de classe et de sous-classe du SRD, et sorts d'espèce gagnés à ce
 * niveau (legs fiélon : Ténèbres au niveau 5 pour l'infernal), lus dans la référence de la campagne (contenu maison publié
 * puis version de règles). Seulement ceux qui manquent : la montée de niveau reste une seule révision, annulable en une fois.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} R moteur de règles
 * @param {any} sheet
 */
export function sortsAMettre(ctx, actor, R, sheet) {
  const out = new Map(sortsManquants(ctx, actor, sheet).map((r) => [r.id, r]));
  try {
    R.derive(sheet); // inscrit l'instantané maison de cette fiche (alwaysPrepared le lit)
    const n = R.normalizeSheet(sheet);
    const mine = R.normSpells(n.spells);
    const have = new Set(mine.map((x) => `${x.id}|${x.classId || ''}`));
    const want = [...R.alwaysPrepared({ ...n, spells: mine.filter((x) => !x.auto) }),
      ...R.speciesSpells(n.species, n.build?.origin || {}, n.level).map((x) => ({ id: x.id, classId: null }))];
    for (const w of want) {
      if (have.has(`${w.id}|${w.classId || ''}`) || out.has(w.id)) continue;
      const r = hb.getRef(ctx, actor, 'sort', w.id);
      if (r?.item) out.set(w.id, r.item);
    }
  } catch { /* fiche illisible pour le calcul : rien d'autre à recopier */ }
  return [...out.values()];
}

/**
 * Après une montée de niveau : instantané recalculé, puis sorts toujours préparés et sorts d'espèce qui manquent recopiés
 * (même révision que la montée de niveau ; avant la 4.0.2, le client les envoyait par une seconde action). Les messages
 * « sort d'espèce » nomment le sort (et plus son identifiant). res : résultat de apply() du moteur, modifié sur place.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} R moteur de règles
 * @param {any} res
 * @param {string} lang
 */
export function apresMontee(ctx, actor, R, res, lang) {
  if (!res?.sheet || res.sheet.rules) return res;
  attacher(ctx, actor, res.sheet, { previous: res.sheet.maison });
  const recs = sortsAMettre(ctx, actor, R, res.sheet);
  const noms = new Map();
  for (const m of res.msgs || []) {
    if (m?.code !== 'species-spell' || !m.params?.id) continue;
    const rec = recs.find((r) => r.id === m.params.id) || hb.getRef(ctx, actor, 'sort', m.params.id)?.item;
    if (rec) noms.set(m.params.id, rec);
  }
  if (noms.size) {
    res.msgs = res.msgs.map((m) => {
      const rec = m?.code === 'species-spell' ? noms.get(m.params?.id) : null;
      if (!rec) return m;
      const nom = lang === 'en' ? rec.n || m.params.id : rec.fr && rec.fr !== rec.n ? `${rec.n} (${rec.fr})` : rec.n || m.params.id;
      return { ...m, m: lang === 'en' ? `Species: you gain the ${nom} spell (always prepared, once without a spell slot per Long Rest).`
        : `Espèce : tu gagnes le sort ${nom} (toujours préparé, une fois sans emplacement par repos long).` };
    });
  }
  if (!recs.length) return res;
  try {
    const other = lang === 'en' ? 'fr' : 'en';
    const alt = R.apply(res.sheet, 'spellSync', { spells: recs }, { lang: other });
    const sy = R.apply(res.sheet, 'spellSync', { spells: recs }, { lang });
    res.sheet = sy.sheet;
    if (sy.d) res.d = [res.d, sy.d].filter(Boolean).join(' · ');
    // détail dans l'autre langue, ajouté par applyAction au libellé bilingue du fil d'activité
    if (sy.d) res.syncD = { [lang]: sy.d, [other]: alt.d };
  } catch { /* sorts illisibles : la montée de niveau reste valable, « Mes sorts » les proposera */ }
  return res;
}

/**
 * Rattachement des personnages de la campagne aux sous-classes maison publiées (après une création, une modification ou un
 * import du MJ) : chaque fiche qui change est enregistrée avec une révision (historique, annulable par son joueur).
 * Renvoie { characters: nombre de fiches mises à jour }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 */
export async function rattacher(ctx, actor) {
  const defs = definitions(ctx, actor);
  if (!defs.length) return { characters: 0 };
  const R = await loadRules();
  let n = 0;
  for (const row of ctx.db.prepare('SELECT * FROM characters WHERE campaign_id = ?').all(actor.campaignId)) {
    const sheet = parseJson(row.sheet);
    if (!sheet || typeof sheet !== 'object' || sheet.rules || !Array.isArray(sheet.classes) || !sheet.classes.some((e) => e?.subclass)) continue;
    const before = JSON.stringify([sheet.classes, sheet.maison ?? null]);
    const r = attacher(ctx, actor, sheet, { previous: sheet.maison, defs });
    const recs = sortsManquants(ctx, actor, sheet);
    if (before === JSON.stringify([sheet.classes, sheet.maison ?? null]) && !recs.length) continue;
    let next = sheet;
    if (recs.length) { try { next = R.apply(sheet, 'spellSync', { spells: recs }, { lang: 'fr' }).sheet; } catch { next = sheet; } }
    const names = r.attached.map((d) => d.en);
    const fr = names.length ? `Sous-classe maison rattachée : ${r.attached.map((d) => d.fr || d.en).join(', ')}` : 'Sous-classe maison mise à jour';
    const en = names.length ? `Homebrew subclass linked: ${names.join(', ')}` : 'Homebrew subclass updated';
    const q = actor.user?.lang === 'en' ? en : fr;
    saveSheetAs(ctx, actor, row, next, { q, d: '', i18n: { fr: { q: fr, d: '' }, en: { q: en, d: '' } } });
    n++;
  }
  return { characters: n };
}
