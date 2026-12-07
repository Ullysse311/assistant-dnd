// Fiches des versions de règles de 2014 (2.10, chantier T4) : catalogue de la version d'une campagne (données de la
// version et contenu maison publié, sans les fiches masquées aux joueurs), création guidée construite et validée par le
// serveur, instantané des règles d'une fiche toujours recalculé ici (jamais celui envoyé par le client).
import { bad } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import * as srd from './srd.js';
import * as hb from './homebrew.js';
import { isClassic, rulesetId } from '../../shared/rulesets.js';

import { loadRules as rules, rulesSync as rulesNow } from './characters.js'; // moteur partagé, chargé à la demande

const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};
/** Le MJ autorise-t-il les dons de la version aux améliorations de caractéristique (réglage classicFeats, éteint par défaut) ? */
export const allowFeats = (ctx, cid) => settingsOf(ctx, cid).classicFeats === true;

// données brutes de la version (fiches du SRD de la version + contenu maison publié de la campagne), sans fiche masquée
function rawData(ctx, actor, ruleset) {
  const hidden = hb.hiddenRefs(ctx, actor.campaignId);
  const keep = (kind) => (x) => actor.isGm || !hidden.get(kind)?.has(String(x.id));
  const mine = (kind) => hb.list(ctx, { ...actor, isGm: false }, { kind }).map((r) => r.data);
  const only = hb.onlyKinds(ctx, actor.campaignId);
  const pick = (kind) => [...(only.includes(kind) ? [] : srd.all(ctx, kind, { ruleset }).filter(keep(kind))), ...mine(kind)];
  return {
    data: { classes: pick('classe'), subclasses: pick('sousclasse'), species: pick('espece'), backgrounds: pick('historique'), feats: pick('don') },
    spells: pick('sort'),
  };
}

/**
 * Catalogue classique d'une version pour la campagne de l'acteur : { ruleset, classes, species, backgrounds, feats, spells }
 * (définitions du moteur, voir shared/rules/classic.js). Version non classique : 400.
 */
export async function catalog(ctx, actor, ruleset = srd.rulesetFor(ctx, actor.campaignId)) {
  const r = await rules();
  return catalogSync(ctx, actor, ruleset, r);
}
function catalogSync(ctx, actor, ruleset, r = rulesNow()) {
  const id = rulesetId(ruleset);
  if (!isClassic(id)) throw bad('Cette version de règles utilise le moteur 2024 : pas de création classique.', 'not_classic');
  const { data, spells } = rawData(ctx, actor, id);
  return { ...r.classicCatalog(data, { ruleset: id, spells }), spells };
}

/**
 * Ce que montre GET /campaigns/:cid/classic : catalogue de la version de la campagne, réglage des dons, fiches par version
 * (MJ). o.light : sans le catalogue (réglages du MJ).
 */
export async function overview(ctx, actor, o = {}) {
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const out = { ruleset, classic: isClassic(ruleset), allowFeats: allowFeats(ctx, actor.campaignId) };
  if (out.classic && !o.light) {
    const c = await catalog(ctx, actor, ruleset);
    // les fiches de sorts restent dans le compendium (srd-sorts.json de la version) : ici, seulement les sorts maison publiés
    out.catalog = { ruleset: c.ruleset, classes: c.classes, species: c.species, backgrounds: c.backgrounds, feats: c.feats, homebrewSpells: c.spells.filter((s) => s.hb) };
  }
  if (actor.isGm) out.sheets = sheetsByRuleset(ctx, actor.campaignId);
  return out;
}

/** Nombre de fiches de la campagne par version de règles (avertissement des réglages quand le MJ change de version). */
export function sheetsByRuleset(ctx, cid) {
  const out = {};
  for (const row of ctx.db.prepare('SELECT sheet FROM characters WHERE campaign_id = ?').all(cid)) {
    const s = parseJson(row.sheet) || {};
    const v = s.rules && isClassic(s.rules.ruleset) ? s.rules.ruleset : 'srd52';
    out[v] = (out[v] || 0) + 1;
  }
  return out;
}

/**
 * Création guidée classique : fiche construite et validée par le serveur ({ sheet, warnings }) ; choix impossibles : 400.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} choices
 * @param {{ lang?: string }} [options]
 */
export async function build(ctx, actor, choices, { lang } = {}) {
  const r = await rules();
  const c = catalogSync(ctx, actor, srd.rulesetFor(ctx, actor.campaignId), r);
  try {
    return r.buildClassicCharacter(c, choices || {}, { lang, spells: c.spells });
  } catch (e) {
    // message dans la langue du joueur (comme les erreurs du moteur), détail FR/EN dans errors
    if (e?.code === 'creation-invalid') throw bad(e.errors.map((x) => (lang === 'en' ? x.en : x.fr)).join(' '), 'creation_invalid', { errors: e.errors });
    throw e;
  }
}

/**
 * Instantané des règles d'une fiche fournie (import, copie) : recalculé depuis les données de sa version dans cette
 * campagne ; une classe ou une espèce inconnue n'y figure pas (la fiche la garde comme texte). Fiche 2024 : inchangée.
 */
export function refreshRules(ctx, actor, sheet) {
  if (!sheet || typeof sheet !== 'object') return sheet;
  const ruleset = sheet.rules?.ruleset || sheet.ruleset;
  if (!ruleset || !isClassic(ruleset) || !rulesNow()) { delete sheet.rules; delete sheet.ruleset; return sheet; }
  const c = catalogSync(ctx, actor, ruleset);
  const ids = (Array.isArray(sheet.classes) ? sheet.classes : []).map((e) => (typeof e === 'string' ? e : e?.id));
  const defs = c.classes.filter((x) => ids.includes(x.id));
  // une fiche n'est classique que si toutes ses classes sont des classes de la version (sinon : fiche 2024, sans instantané)
  if (!ids.length || defs.length !== ids.length) { delete sheet.rules; delete sheet.ruleset; return sheet; }
  sheet.rules = rulesNow().rulesSnapshot(c.ruleset, defs, c.species.find((x) => x.id === sheet.species) || null);
  sheet.ruleset = c.ruleset;
  return sheet;
}

/** Références d'une montée de niveau classique (dons et sorts de la version de la fiche, réglage du MJ), ou null (fiche 2024). */
export function refFor(ctx, actor, sheet) {
  if (!sheet?.rules || !isClassic(sheet.rules.ruleset) || !rulesNow()) return null;
  const c = catalogSync(ctx, actor, sheet.rules.ruleset);
  return { feats: c.feats, spells: c.spells, allowFeats: allowFeats(ctx, actor.campaignId) };
}
