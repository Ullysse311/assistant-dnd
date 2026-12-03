// Bonus accordés par le MJ (source: 'gm') : le SEUL cas où un MJ écrit dans la fiche d'un joueur de sa campagne.
// Le bonus est un élément de sheet.bonuses (modèle du moteur, chantier B1) :
//   { id, target, value, label, source: 'gm', note, by, byName, at }
// Chaque ajout ou retrait garde une révision de la fiche (le joueur voit l'historique), une ligne d'activité
// bilingue et une notification au joueur. Le MJ ne lit ni n'écrit rien d'autre dans la fiche par ce chemin.
import { newId, now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import { saveSheetAs } from './characters.js';
import { notifyUser } from './notifications.js';
import { ABILITIES, SKILLS, term } from '../../shared/i18n-terms.js';

const AB = Object.fromEntries(ABILITIES.map((a) => [a.id, a]));
const SK = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
const PASSIVES = { perception: ['Passive Perception', 'Perception passive'], insight: ['Passive Insight', 'Perspicacité passive'], investigation: ['Passive Investigation', 'Investigation passive'] };
const MOVES = { walk: ['Speed', 'Vitesse'], climb: ['Climb Speed', 'Vitesse d’escalade'], swim: ['Swim Speed', 'Vitesse de nage'], fly: ['Fly Speed', 'Vitesse de vol'], burrow: ['Burrow Speed', 'Vitesse de creusement'] };
const BASE = {
  speed: ['Speed', 'Vitesse'], ac: ['Armor Class', 'Classe d’armure'], init: ['Initiative', 'Initiative'], hpMax: ['Hit Point maximum', 'PV maximum'],
  attack: ['attack rolls', 'jets d’attaque'], damage: ['damage', 'dégâts'], saves: ['saving throws', 'jets de sauvegarde'],
  spellDc: ['spell save DC', 'DD des sorts'], spellAttack: ['spell attack', 'attaque des sorts'],
};

/** Nom [anglais, français] d'une cible, ou null si la cible n'existe pas. */
export function targetName(target) {
  const t = String(target || '');
  if (BASE[t]) return BASE[t];
  const [k, id] = t.split('.');
  if (k === 'save' && AB[id]) return [`${AB[id].en} saving throw`, `sauvegarde de ${AB[id].fr}`];
  if (k === 'skill' && SK[id]) return [SK[id].en, SK[id].fr];
  if (k === 'passive' && PASSIVES[id]) return PASSIVES[id];
  if (k === 'speed' && MOVES[id]) return MOVES[id];
  return null;
}
const isSpeed = (t) => t === 'speed' || t.startsWith('speed.');

function rowOf(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT c.*, u.display_name AS owner_name, u.lang AS owner_lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  return row;
}
const gmOnly = (actor) => { if (!actor.isGm) throw forbidden('Réservé au MJ.'); };
const gmBonuses = (sheet) => (Array.isArray(sheet?.bonuses) ? sheet.bonuses : []).filter((b) => b && b.source === 'gm');

/** Bonus du MJ sur une fiche : lisibles par le MJ (même sans partage complet) et par le joueur ; personne d'autre. */
export function list(ctx, actor, characterId) {
  const row = rowOf(ctx, actor, characterId);
  if (!actor.isGm && row.owner_id !== actor.userId) throw notFound('Personnage introuvable.');
  return gmBonuses(parseJson(row.sheet)).map(pub);
}
const pub = (b) => ({ id: b.id, target: b.target, value: b.value, label: b.label || '', note: b.note || '', source: 'gm', by: b.by || null, byName: b.byName || null, at: b.at || null });

const sign = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
function lines(b, verb) {
  const [en, fr] = targetName(b.target) || [b.target, b.target];
  const v = `${sign(b.value)}${isSpeed(b.target) ? ' ft' : ''}`;
  return {
    fr: { q: verb === 'add' ? `Bonus du MJ : ${term(en, fr, 'fr')} ${v}` : `Bonus du MJ retiré : ${term(en, fr, 'fr')} ${v}`, d: b.label || '' },
    en: { q: verb === 'add' ? `GM bonus: ${en} ${v}` : `GM bonus removed: ${en} ${v}`, d: b.label || '' },
  };
}

/** Lit, modifie et enregistre la fiche dans une transaction vérifiant la version (nouvelle tentative si elle a changé). */
function mutate(ctx, actor, characterId, fn, attempt = 0) {
  const row = rowOf(ctx, actor, characterId);
  const sheet = parseJson(row.sheet);
  const res = fn(sheet, row);
  const done = ctx.db.transaction(() => {
    const cur = ctx.db.prepare('SELECT version FROM characters WHERE id = ?').get(row.id);
    if (!cur || cur.version !== row.version) return false;
    saveSheetAs(ctx, actor, row, sheet, res.meta);
    return true;
  })();
  if (!done) {
    if (attempt >= 3) throw conflict('La fiche change trop vite : réessaie.');
    return mutate(ctx, actor, characterId, fn, attempt + 1);
  }
  return { row, ...res };
}

export function add(ctx, actor, characterId, input = {}) {
  gmOnly(actor);
  const target = str(input.target, { name: 'cible', min: 1, max: 40 });
  if (!targetName(target)) throw bad('Cible de bonus inconnue.', 'bad_target');
  const value = int(input.value, { name: 'valeur', min: -100, max: 100 });
  if (value === 0) throw bad('Un bonus de 0 ne change rien.', 'bad_value');
  const note = str(input.note ?? '', { name: 'note', max: 300 });
  const gmName = actor.user?.displayName || '';
  const { row, bonus } = mutate(ctx, actor, characterId, (sheet, r) => {
    const lang = r.owner_lang === 'en' ? 'en' : 'fr';
    const label = str(input.label ?? '', { name: 'libellé', max: 80 }) || (lang === 'en' ? `Granted by ${gmName || 'the GM'}` : `Accordé par ${gmName || 'le MJ'}`);
    const b = { id: newId(8), target, value, label, source: 'gm', note, by: actor.userId, byName: gmName, at: now() };
    const cur = Array.isArray(sheet.bonuses) ? sheet.bonuses : [];
    if (gmBonuses(sheet).length >= 50) throw bad('Trop de bonus du MJ sur cette fiche.');
    sheet.bonuses = [...cur, b];
    const l = lines(b, 'add');
    // l'historique de la fiche est lu par son joueur : libellé dans sa langue
    return { bonus: b, meta: { q: l[lang].q, d: l[lang].d, i18n: l } };
  });
  if (row.owner_id !== actor.userId) notifyUser(ctx, row.owner_id, actor.campaignId, 'gm_bonus', { characterId: row.id, name: row.name, action: 'added', target, value, label: bonus.label, by: gmName, title: lines(bonus, 'add')[row.owner_lang === 'en' ? 'en' : 'fr'].q });
  return { bonus: pub(bonus), items: list(ctx, actor, row.id) };
}

export function remove(ctx, actor, characterId, bonusId) {
  gmOnly(actor);
  const bid = String(bonusId || '');
  const gmName = actor.user?.displayName || '';
  const { row, bonus } = mutate(ctx, actor, characterId, (sheet, r) => {
    const lang = r.owner_lang === 'en' ? 'en' : 'fr';
    const cur = Array.isArray(sheet.bonuses) ? sheet.bonuses : [];
    const b = cur.find((x) => x && x.id === bid && x.source === 'gm');
    // seuls les bonus « du MJ » se retirent par ce chemin (jamais un bonus d'objet ou saisi par le joueur)
    if (!b) throw notFound('Bonus introuvable.');
    sheet.bonuses = cur.filter((x) => x !== b);
    const l = lines(b, 'remove');
    return { bonus: b, meta: { q: l[lang].q, d: l[lang].d, i18n: l } };
  });
  if (row.owner_id !== actor.userId) notifyUser(ctx, row.owner_id, actor.campaignId, 'gm_bonus', { characterId: row.id, name: row.name, action: 'removed', target: bonus.target, value: bonus.value, label: bonus.label, by: gmName, title: lines(bonus, 'remove')[row.owner_lang === 'en' ? 'en' : 'fr'].q });
  return { ok: true, items: list(ctx, actor, row.id) };
}
