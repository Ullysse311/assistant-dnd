/* Jets enregistrés (2.3, lot « Soirée de jeu », J6) : logique pure partagée par le moteur de fiche, le serveur et le
   client. Un jet enregistré est une formule avec des références à la fiche, calculées au moment du jet :
     « 1d20 + @dex + @maitrise », « ((@roublard + 1) / 2)d6 » (Attaque sournoise), « 1d100 ».
   Références : caractéristiques (@for/@str, @dex, @con, @int, @sag/@wis, @cha : modificateur), @maitrise/@pb (bonus
   de maîtrise), @niveau/@level (niveau du personnage), niveau d'une classe (@roublard/@rogue…, 0 sans la classe),
   @sort/@spell (bonus d'attaque des sorts). Entre parenthèses, avant « d », une petite opération entière (+ − × ÷,
   ÷ arrondi vers le bas) donne le nombre de dés ; un nombre de dés nul ou négatif ne lance rien. */
import { RuleError } from './rules/util.js';
import { parse } from './rules/dice.js';
import { CLASSES } from './rules/classes.js';

export const ROLL_LIMITS = Object.freeze({ items: 30, name: 40, expr: 120 });
export const ROLL_KINDS = Object.freeze(['check', 'attack', 'damage', 'other']);

const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ABIL = { for: 'str', force: 'str', str: 'str', dex: 'dex', con: 'con', int: 'int', sag: 'wis', sagesse: 'wis', wis: 'wis', cha: 'cha' };
const ABIL_NAME = { str: ['Strength', 'Force'], dex: ['Dexterity', 'Dextérité'], con: ['Constitution', 'Constitution'], int: ['Intelligence', 'Intelligence'], wis: ['Wisdom', 'Sagesse'], cha: ['Charisma', 'Charisme'] };
const CLASS_REF = new Map();
for (const c of Object.values(CLASSES)) { CLASS_REF.set(fold(c.id), c.id); CLASS_REF.set(fold(c.fr).replace(/\s+/g, ''), c.id); CLASS_REF.set(fold(c.en).replace(/\s+/g, ''), c.id); }

/** Références proposées dans l'éditeur (dans cet ordre) : [{ ref, en, fr }]. */
export const REF_CHIPS = Object.freeze([
  { ref: { fr: '@for', en: '@str' }, en: 'Strength', fr: 'Force' }, { ref: { fr: '@dex', en: '@dex' }, en: 'Dexterity', fr: 'Dextérité' },
  { ref: { fr: '@con', en: '@con' }, en: 'Constitution', fr: 'Constitution' }, { ref: { fr: '@int', en: '@int' }, en: 'Intelligence', fr: 'Intelligence' },
  { ref: { fr: '@sag', en: '@wis' }, en: 'Wisdom', fr: 'Sagesse' }, { ref: { fr: '@cha', en: '@cha' }, en: 'Charisma', fr: 'Charisme' },
  { ref: { fr: '@maitrise', en: '@pb' }, en: 'Proficiency Bonus', fr: 'Bonus de maîtrise' }, { ref: { fr: '@niveau', en: '@level' }, en: 'Level', fr: 'Niveau' },
  { ref: { fr: '@sort', en: '@spell' }, en: 'Spell attack', fr: 'Attaque de sort' },
].map((x) => Object.freeze(x)));

/** Ce que vaut une référence pour une fiche dérivée (derive()) : { value, en, fr } ou null si la référence est inconnue. */
export function refValue(name, d) {
  const k = fold(name).replace(/[^a-z0-9]/g, '');
  if (ABIL[k]) { const ab = ABIL[k]; return { value: Number(d?.mods?.[ab]) || 0, en: ABIL_NAME[ab][0], fr: ABIL_NAME[ab][1] }; }
  if (['maitrise', 'mai', 'pb', 'prof', 'proficiency'].includes(k)) return { value: Number(d?.pb) || 0, en: 'Proficiency Bonus', fr: 'Maîtrise' };
  if (['niveau', 'niv', 'level', 'lvl'].includes(k)) return { value: Number(d?.level) || 0, en: 'Level', fr: 'Niveau' };
  if (['sort', 'spell', 'attaquesort', 'spellattack'].includes(k)) return { value: Number(d?.spellcasting?.[0]?.attack ?? d?.spellAttack) || 0, en: 'Spell attack', fr: 'Attaque de sort' };
  const cid = CLASS_REF.get(k);
  if (cid) {
    const c = (Array.isArray(d?.classes) ? d.classes : []).find((x) => x.id === cid);
    return { value: Number(c?.level) || 0, en: `${CLASSES[cid].en} level`, fr: `Niveau de ${CLASSES[cid].fr.toLowerCase()}` };
  }
  return null;
}

const tt = (lang, fr, en) => (lang === 'en' ? en : fr);

/**
 * Formule → expression de dés pour la fiche dérivée d : { expr, parts: [{ ref, en, fr, value }] }. Les constantes sont
 * additionnées (« 1d20+@dex+@maitrise » → « 1d20+7 ») ; parts dit d'où elles viennent. Lève RuleError (message dans la
 * langue demandée) si la formule est vide, trop longue, cite une référence inconnue ou reste illisible.
 */
export function resolveExpr(formula, d, lang = 'fr') {
  const src = String(formula ?? '').trim();
  if (!src) throw new RuleError(tt(lang, 'Formule vide.', 'Empty formula.'), 'roll-empty');
  if (src.length > ROLL_LIMITS.expr) throw new RuleError(tt(lang, `Formule trop longue (${ROLL_LIMITS.expr} caractères au plus).`, `Formula too long (at most ${ROLL_LIMITS.expr} characters).`), 'roll-long');
  const s = src.replace(/\s+/g, '').replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
  const bad = () => { throw new RuleError(tt(lang, `Formule illisible : ${src}.`, `Unreadable formula: ${src}.`), 'roll-bad'); };
  const parts = []; const seen = new Set();
  let i = 0, depth = 0;
  function ref() {
    const m = /^@([\p{L}][\p{L}\d_]*)/u.exec(s.slice(i));
    if (!m) bad();
    i += m[0].length;
    const r = refValue(m[1], d);
    if (!r) throw new RuleError(tt(lang, `Référence inconnue : ${m[0]}.`, `Unknown reference: ${m[0]}.`), 'roll-ref');
    if (!seen.has(fold(m[1]))) { seen.add(fold(m[1])); parts.push({ ref: m[0], en: r.en, fr: r.fr, value: r.value }); }
    return r.value;
  }
  function primary() {
    if (s[i] === '(') {
      if (++depth > 6) bad();
      i++; const v = sum(); if (s[i] !== ')') bad(); i++; depth--; return v;
    }
    if (s[i] === '@') return ref();
    const m = /^\d+/.exec(s.slice(i));
    if (!m) bad();
    i += m[0].length;
    return Number(m[0]);
  }
  function unary() { if (s[i] === '-') { i++; return -unary(); } if (s[i] === '+') { i++; return unary(); } return primary(); }
  function prod() {
    let v = unary();
    while (s[i] === '*' || s[i] === '/') { const op = s[i++]; const r = unary(); if (op === '*') v *= r; else { if (!r) bad(); v = Math.floor(v / r); } }
    return v;
  }
  function sum() { let v = prod(); while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const r = prod(); v = op === '+' ? v + r : v - r; } return v; }
  function dice(n, sign) {
    i++; // « d »
    let f;
    if (s[i] === '%') { f = 100; i++; } else { const m = /^\d+/.exec(s.slice(i)); if (!m) bad(); f = Number(m[0]); i += m[0].length; }
    const k = /^(kh|kl)(\d+)/i.exec(s.slice(i));
    if (k) i += k[0].length;
    return { n, f, sign, keep: k ? { hl: k[1].toLowerCase(), n: Number(k[2]) } : null };
  }
  const dl = []; let c = 0; let first = true;
  while (i < s.length) {
    let sign = 1;
    if (s[i] === '+' || s[i] === '-') { sign = s[i] === '-' ? -1 : 1; i++; } else if (!first) bad();
    first = false;
    if (s[i] === 'd' || s[i] === 'D') { dl.push(dice(1, sign)); continue; }
    const v = prod();
    if (s[i] === 'd' || s[i] === 'D') dl.push(dice(v, sign)); else c += sign * v;
  }
  if (!Number.isFinite(c) || Math.abs(c) > 9999) bad();
  // nombre de dés nul ou négatif : ce terme ne lance rien
  const terms = dl.filter((x) => x.n > 0).map((x) => `${x.sign < 0 ? '-' : '+'}${x.n}d${x.f}${x.keep ? `${x.keep.hl}${Math.min(x.keep.n, x.n)}` : ''}`);
  if (c) terms.push(`${c < 0 ? '-' : '+'}${Math.abs(c)}`);
  const expr = (terms.join('') || '0').replace(/^\+/, '');
  try { parse(expr, lang); } catch (e) { bad(); }
  return { expr, parts };
}

/** La formule est-elle valable (références connues, dés lisibles), quelle que soit la fiche ? */
export function validFormula(formula) {
  try { resolveExpr(formula, { mods: {}, pb: 2, level: 1, classes: Object.keys(CLASSES).map((id) => ({ id, level: 1 })) }); return true; } catch (e) { return false; }
}

/** Liste propre de jets enregistrés : [{ id, name, expr, kind }] (au plus 30 ; formules invalides écartées). */
export function cleanRolls(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const name = String(r.name ?? '').replace(/\s+/g, ' ').trim().slice(0, ROLL_LIMITS.name);
    const expr = String(r.expr ?? '').trim().slice(0, ROLL_LIMITS.expr);
    if (!name || !expr || !validFormula(expr)) continue;
    const id = String(r.id || '').slice(0, 40) || `r${out.length + 1}`;
    if (out.some((x) => x.id === id)) continue;
    out.push({ id, name, expr, kind: ROLL_KINDS.includes(r.kind) ? r.kind : 'other' });
    if (out.length >= ROLL_LIMITS.items) break;
  }
  return out;
}

/**
 * Suggestions d'après les classes de la fiche (formules originales, rien du texte des règles) :
 * [{ key, name: { fr, en }, expr: { fr, en }, kind }].
 */
export function rollPresets(d) {
  const has = (id) => (Array.isArray(d?.classes) ? d.classes : []).some((c) => c.id === id);
  const out = [];
  if (has('rogue')) out.push({ key: 'sneak', name: { fr: 'Attaque sournoise', en: 'Sneak Attack' }, expr: { fr: '((@roublard+1)/2)d6', en: '((@rogue+1)/2)d6' }, kind: 'damage' });
  if (has('fighter')) out.push({ key: 'secondwind', name: { fr: 'Second souffle', en: 'Second Wind' }, expr: { fr: '1d10+@guerrier', en: '1d10+@fighter' }, kind: 'other' });
  if (has('sorcerer')) out.push({ key: 'wild', name: { fr: 'Table de magie sauvage', en: 'Wild Magic table' }, expr: { fr: '1d100', en: '1d100' }, kind: 'other' });
  out.push({ key: 'dexcheck', name: { fr: 'Dextérité + maîtrise', en: 'Dexterity + proficiency' }, expr: { fr: '1d20+@dex+@maitrise', en: '1d20+@dex+@pb' }, kind: 'check' });
  out.push({ key: 'd100', name: { fr: 'Pourcentage', en: 'Percentile' }, expr: { fr: '1d100', en: '1d100' }, kind: 'other' });
  return out;
}
