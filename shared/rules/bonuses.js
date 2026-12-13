/* Bonus sourcés (R5) : tout bonus qui ne vient pas d'une règle du SRD appliquée par le moteur est SAISI, avec sa source.
   sheet.bonuses = [{ id, target, value, label, source: 'gm'|'item'|'feat'|'other', note?, requires?: { equipped?, attuned? },
                      itemId?, perLevel?, perPb?, by?, byName?, at? }]
   - target : speed, ac, init, hpMax, attack, damage, saves, save.<ab>, skill.<id>, passive.<id>, spellDc, spellAttack,
              resist.<type de dégâts> (résistance déclarée, p. ex. Ring of Resistance)
   - value : entier (dégâts : aussi une expression de dés « 1d6 ») ; perLevel : value × niveau du personnage (PV max) ;
     perPb (4.0.2) : value × bonus de maîtrise (Maître d'armes lourdes : 1 × bonus de maîtrise aux dégâts), suit le niveau
     sans retouche ; un bonus n'a jamais les deux (perLevel l'emporte).
   - requires + itemId : actif seulement si l'objet est dans le sac et équipé / harmonisé.
   - source 'gm' : posé, modifié ou retiré seulement par le MJ (option { gm: true } de apply ; voir aussi preserveGmBonuses).
   Les anciens champs acBonus et initBonus (1.x) restent lus tels quels et apparaissent dans le détail comme « autre bonus » ;
   l'action bonus sur leur identifiant (legacy-acBonus, legacy-initBonus) les transforme en bonus sourcés (migration douce).
   Module pur. */
import { norm, clamp, uid } from './util.js';
import { ABILITY_IDS, SKILLS, DAMAGE_TYPES, findDamageType } from '../i18n-terms.js';

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const int = (v, d = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.trunc(Number(v)) : d);
export const BONUS_SOURCES = Object.freeze(['gm', 'item', 'feat', 'other']);
const PASSIVES = ['perception', 'insight', 'investigation'];
const DICE = /^[+-]?\d*d\d+([+-](\d*d\d+|\d+))*$/i;

/** Cibles simples (les cibles à paramètre : save.<ab>, skill.<id>, passive.<id>, resist.<type>). */
export const BONUS_TARGETS = Object.freeze([
  { id: 'speed', en: 'Speed', fr: 'Vitesse' }, { id: 'ac', en: 'Armor Class', fr: 'Classe d’armure' },
  { id: 'init', en: 'Initiative', fr: 'Initiative' }, { id: 'hpMax', en: 'Hit Point maximum', fr: 'PV maximum' },
  { id: 'attack', en: 'Weapon attack rolls', fr: 'Jets d’attaque d’arme' }, { id: 'damage', en: 'Weapon damage', fr: 'Dégâts d’arme' },
  { id: 'saves', en: 'All saving throws', fr: 'Tous les jets de sauvegarde' },
  { id: 'spellDc', en: 'Spell save DC', fr: 'DD des sorts' }, { id: 'spellAttack', en: 'Spell attack', fr: 'Attaque de sort' },
]);
/** Vrai si `t` est une cible de bonus valide. */
export function isBonusTarget(t) {
  t = String(t || '');
  if (BONUS_TARGETS.some((x) => x.id === t)) return true;
  let m;
  if ((m = /^save\.(\w+)$/.exec(t))) return ABILITY_IDS.includes(m[1]);
  if ((m = /^skill\.(\w+)$/.exec(t))) return SKILLS.some((k) => k.id === m[1]);
  if ((m = /^passive\.(\w+)$/.exec(t))) return PASSIVES.includes(m[1]);
  if ((m = /^resist\.(\w+)$/.exec(t))) return DAMAGE_TYPES.some((d) => d.id === m[1]);
  return false;
}
/** Libellé d'une cible : { en, fr }. */
export function targetLabel(t) {
  const simple = BONUS_TARGETS.find((x) => x.id === t);
  if (simple) return { en: simple.en, fr: simple.fr };
  const [k, p] = String(t).split('.');
  if (k === 'save') return { en: `${p.toUpperCase()} saving throw`, fr: `Sauvegarde ${p.toUpperCase()}` };
  if (k === 'skill') { const s = SKILLS.find((x) => x.id === p); return { en: s?.en || p, fr: s?.fr || p }; }
  if (k === 'passive') { const s = SKILLS.find((x) => x.id === p); return { en: `Passive ${s?.en || p}`, fr: `${s?.fr || p} passive` }; }
  if (k === 'resist') { const d = DAMAGE_TYPES.find((x) => x.id === p); return { en: `Resistance (${d?.en || p})`, fr: `Résistance (${d?.fr || p})` }; }
  return { en: t, fr: t };
}
const SOURCE_LABEL = { gm: ['Accordé par le MJ', 'Granted by the GM'], item: ['Objet', 'Item'], feat: ['Don', 'Feat'], other: ['Autre bonus', 'Other bonus'] };
/** Libellé par défaut d'une source : { fr, en }. */
export const sourceLabel = (src) => ({ fr: (SOURCE_LABEL[src] || SOURCE_LABEL.other)[0], en: (SOURCE_LABEL[src] || SOURCE_LABEL.other)[1] });

/** Normalise une cible saisie (« vitesse », « CA », « save.dex », « résistance feu »…) ou renvoie null. */
export function normTarget(t) {
  const raw = String(t || '').trim();
  if (isBonusTarget(raw)) return raw;
  const n = norm(raw);
  const alias = { vitesse: 'speed', ca: 'ac', 'classe d armure': 'ac', 'armor class': 'ac', initiative: 'init', 'pv max': 'hpMax', 'hp max': 'hpMax', hpmax: 'hpMax',
    attaque: 'attack', attaques: 'attack', degats: 'damage', sauvegardes: 'saves', 'jets de sauvegarde': 'saves', 'saving throws': 'saves', 'dd des sorts': 'spellDc', 'spell dc': 'spellDc', spelldc: 'spellDc', 'attaque de sort': 'spellAttack', spellattack: 'spellAttack' };
  if (alias[n]) return alias[n];
  let m;
  if ((m = /^(?:resist(?:ance)?|resistance a(?:ux)?(?: degats)?(?: de)?)\.?\s*(.+)$/.exec(n))) { const d = findDamageType(m[1]); if (d) return `resist.${d.id}`; }
  return null;
}
/** Normalise un bonus (ou null s'il est inutilisable). */
export function normBonus(b) {
  if (!b || typeof b !== 'object') return null;
  const target = normTarget(b.target);
  if (!target) return null;
  let value;
  if (target === 'damage' && typeof b.value === 'string' && DICE.test(b.value.replace(/\s+/g, ''))) value = b.value.replace(/\s+/g, '').replace(/^\+/, '');
  else if (/^resist\./.test(target)) value = 1;
  else value = clamp(int(b.value), -100, 1000);
  if (value === 0) return null;
  const source = BONUS_SOURCES.includes(b.source) ? b.source : b.itemId ? 'item' : 'other';
  const o = { id: str(b.id) || uid('b'), target, value, label: str(b.label).slice(0, 80), source };
  if (str(b.note)) o.note = str(b.note).slice(0, 400);
  if (str(b.itemId)) o.itemId = str(b.itemId);
  if (b.requires && typeof b.requires === 'object') {
    const r = {};
    if (b.requires.equipped) r.equipped = true;
    if (b.requires.attuned) r.attuned = true;
    if (Object.keys(r).length) o.requires = r;
  }
  if (b.perLevel === true) o.perLevel = true;
  else if (b.perPb === true && typeof value === 'number') o.perPb = true;
  // bonus du MJ (endpoint du chantier C) : by (id du MJ), byName (nom affiché), at (date) conservés tels quels
  if (str(b.by)) o.by = str(b.by).slice(0, 80);
  if (str(b.byName)) o.byName = str(b.byName).slice(0, 80);
  if (str(b.at)) o.at = str(b.at).slice(0, 40);
  if (str(b.dmgType)) o.dmgType = str(b.dmgType).slice(0, 30);
  return o;
}
export const normBonuses = (list) => (Array.isArray(list) ? list.map(normBonus).filter(Boolean) : []);

/** Vrai si le bonus s'applique : objet présent dans le sac, équipé et harmonisé si demandé. */
export function bonusActive(b, s) {
  if (!b.itemId) return true;
  const it = (s.inventory || []).find((x) => x.id === b.itemId);
  if (!it || it.qty < 1) return false;
  if (b.requires?.equipped && !it.equipped) return false;
  if (b.requires?.attuned && !(s.attuned || []).includes(it.id)) return false;
  return true;
}
/** Bonus historiques (fiches 1.x) présentés comme des bonus : acBonus (CA calculée seulement) et initBonus. */
export function legacyBonuses(s) {
  const out = [];
  if (int(s.acBonus) && s.acMode !== 'manual') out.push({ id: 'legacy-acBonus', target: 'ac', value: int(s.acBonus), label: '', source: 'other', legacy: true });
  if (int(s.initBonus)) out.push({ id: 'legacy-initBonus', target: 'init', value: int(s.initBonus), label: '', source: 'other', legacy: true });
  return out;
}
const itemOf = (s, id) => (s.inventory || []).find((x) => x.id === id) || null;
/** Niveau de personnage d'une fiche (somme des niveaux de classe, sinon `level`), 1 à 20. */
const levelOfSheet = (s) => clamp((Array.isArray(s.classes) ? s.classes : []).reduce((t, e) => t + (Number(e?.level) || 0), 0) || int(s.level, 1), 1, 20);
/** Bonus de maîtrise d'un niveau de personnage (+2 au niveau 1, +3 au niveau 5… ; même calcul que profBonus de classes.js). */
export const pbOfLevel = (lvl) => Math.ceil(clamp(int(lvl, 1), 1, 20) / 4) + 1;
/** Multiplicateur d'un bonus : 1, le niveau (perLevel) ou le bonus de maîtrise (perPb) ; o.level : niveau à utiliser. */
export function bonusFactor(b, s, o = {}) {
  if (!b || typeof b.value !== 'number') return 1;
  const lvl = o.level || levelOfSheet(s || {});
  return b.perLevel ? lvl : b.perPb ? pbOfLevel(lvl) : 1;
}
/** Libellé affichable d'un bonus : { en, fr } (le libellé saisi, sinon l'objet lié, sinon la source). */
export function bonusLabel(b, s) {
  if (b.label) return { en: b.label, fr: b.label };
  const it = b.itemId ? itemOf(s, b.itemId) : null;
  if (it) return { en: it.nameEn || it.name, fr: it.name || it.nameEn };
  return sourceLabel(b.source);
}
/**
 * Somme des bonus actifs d'une cible : { total, dice: ['1d6'], parts: [{ id, en, fr, value, source, itemId? }] }.
 * o : { level (pour perLevel et perPb ; sinon le niveau de la fiche), weaponItemId (attaques d'une arme du sac : les bonus d'attaque et de dégâts liés à un
 * objet-arme ne valent que pour cette arme), legacy (false : sans les anciens champs) }.
 */
const EMPTY = Object.freeze({ total: 0, dice: Object.freeze([]), parts: Object.freeze([]) });
export function collect(s, target, o = {}) {
  if (!(s.bonuses || []).length && !s.acBonus && !s.initBonus) return EMPTY; // cas courant : aucun bonus
  const parts = [], dice = [];
  let total = 0;
  const list = [...(o.legacy === false ? [] : legacyBonuses(s).filter((b) => b.target === target)), ...(s.bonuses || []).filter((b) => b.target === target)];
  for (const b of list) {
    if (!b.legacy && !bonusActive(b, s)) continue;
    if ((target === 'attack' || target === 'damage') && b.itemId) {
      const it = itemOf(s, b.itemId);
      if (it?.weapon && it.id !== o.weaponItemId) continue; // bonus propre à cette arme
    }
    const lab = b.legacy ? (target === 'ac' ? { en: 'Other AC bonus', fr: 'Autre bonus de CA' } : { en: 'Other Initiative bonus', fr: 'Autre bonus d’initiative' }) : bonusLabel(b, s);
    if (typeof b.value === 'string') { dice.push(b.value); parts.push({ id: b.id, ...lab, value: b.value, source: b.source, ...(b.dmgType ? { dmgType: b.dmgType } : {}) }); continue; }
    const v = b.value * bonusFactor(b, s, o);
    total += v;
    parts.push({ id: b.id, ...lab, value: v, source: b.source, ...(b.itemId ? { itemId: b.itemId } : {}), ...(b.legacy ? { legacy: true } : {}) });
  }
  return { total, dice, parts };
}
/** Types de dégâts auxquels la fiche a une résistance déclarée (bonus resist.<type> actifs). */
export const declaredResistances = (s) => (s.bonuses || []).filter((b) => /^resist\./.test(b.target) && bonusActive(b, s)).map((b) => ({ type: b.target.slice(7), b }));

/**
 * Détail lisible d'un calcul : « 30 (Orc) + 10 (Unarmored Movement) + 20 (accordé par le MJ) = 60 ft ».
 * parts : [{ en, fr, value }] ; lang : 'fr' | 'en' ; unit : suffixe (« ft », « » …).
 */
export function explain(parts, lang = 'fr', unit = '') {
  const en = lang === 'en';
  const nz = (parts || []).filter((p) => p && (p.value !== 0 || p.kind === 'base'));
  if (!nz.length) return '';
  const total = nz.reduce((t, p) => t + (Number(p.value) || 0), 0);
  const seg = nz.map((p, i) => {
    const v = Number(p.value) || 0;
    const lab = en ? p.en || p.fr : p.fr || p.en;
    const n = i === 0 ? String(v).replace('-', '−') : `${v < 0 ? '−' : '+'} ${Math.abs(v)}`;
    return lab ? `${n} (${lab})` : n;
  });
  return `${seg.join(' ')} = ${String(total).replace('-', '−')}${unit ? ' ' + unit : ''}`;
}

/**
 * Le serveur reçoit parfois une fiche entière écrite par le joueur : les bonus du MJ (source 'gm') y sont repris de la
 * version précédente, jamais créés, modifiés ni supprimés par le joueur. Renvoie la liste à enregistrer.
 */
export function preserveGmBonuses(prev, next) {
  const keep = normBonuses(prev?.bonuses).filter((b) => b.source === 'gm');
  const mine = normBonuses(next?.bonuses).filter((b) => b.source !== 'gm');
  return [...mine, ...keep];
}

/**
 * Action « bonus » (K : outils de character.js { M, fail, num }). a : { op?: 'add'|'edit'|'remove', id?, target, value,
 * label?, source?, note?, requires?, itemId?, perLevel?, perPb?, by?, dmgType? }. Option de contexte gm: true pour un bonus du MJ ;
 * avec gm: true, seuls les bonus 'gm' peuvent être touchés.
 */
export function bonusAction(K) {
  const { fail } = K;
  return function bonus(s, a, ctx) {
    const { t } = ctx;
    s.bonuses = Array.isArray(s.bonuses) ? s.bonuses : [];
    const id = str(a.id);
    const legacy = id === 'legacy-acBonus' || id === 'legacy-initBonus';
    const existing = id ? s.bonuses.find((b) => b.id === id) : null;
    const op = a.op || (a.remove ? 'remove' : existing || legacy ? 'edit' : 'add');
    const gm = !!ctx.gm;
    const guard = (src) => {
      if (src === 'gm' && !gm) fail(t('Seul le MJ peut poser, modifier ou retirer un bonus accordé par le MJ.', 'Only the GM can add, edit or remove a bonus granted by the GM.'), 'gm-only');
      if (gm && src !== 'gm') fail(t('Le MJ ne modifie que les bonus qu’il accorde.', 'The GM can only change bonuses they grant.'), 'gm-own-only');
    };
    const lab = (b) => { const l = targetLabel(b.target); return t(l.fr, l.en); };
    const scale = (b) => (b.perLevel ? t(' par niveau', ' per level') : b.perPb ? t(' × bonus de maîtrise', ' × Proficiency Bonus') : '');
    const shown = (b) => (typeof b.value === 'string' ? `+${b.value}` : /^resist\./.test(b.target) ? '' : (b.value >= 0 ? '+' : '−') + Math.abs(b.value) + scale(b));
    if (legacy) {
      // migration douce d'un ancien champ (acBonus, initBonus) vers un bonus sourcé
      guard('other');
      const field = id === 'legacy-acBonus' ? 'acBonus' : 'initBonus';
      const old = int(s[field]);
      s[field] = 0;
      if (op === 'remove') return { q: t(`Bonus retiré : ${field === 'acBonus' ? 'CA' : 'initiative'} ${old >= 0 ? '+' : '−'}${Math.abs(old)}`, `Bonus removed: ${field === 'acBonus' ? 'AC' : 'Initiative'} ${old >= 0 ? '+' : '−'}${Math.abs(old)}`), d: '', msgs: [] };
      const b = normBonus({ id: `migrated-${field}`, target: field === 'acBonus' ? 'ac' : 'init', value: a.value ?? old, label: a.label, source: a.source === 'gm' ? 'other' : a.source || 'other', note: a.note });
      if (!b) return { q: t('Bonus retiré', 'Bonus removed'), d: '', msgs: [] };
      s.bonuses.push(b);
      return { q: t(`Bonus : ${lab(b)} ${shown(b)}`, `Bonus: ${lab(b)} ${shown(b)}`), d: '', msgs: [], data: { id: b.id } };
    }
    if (op === 'remove') {
      if (!existing) fail(t('Bonus introuvable.', 'Bonus not found.'), 'bonus-not-found');
      guard(existing.source);
      s.bonuses = s.bonuses.filter((b) => b !== existing);
      return { q: t(`Bonus retiré : ${lab(existing)} ${shown(existing)}`, `Bonus removed: ${lab(existing)} ${shown(existing)}`), d: existing.label || '', msgs: [] };
    }
    if (op === 'edit') {
      if (!existing) fail(t('Bonus introuvable.', 'Bonus not found.'), 'bonus-not-found');
      guard(existing.source);
      if (a.source !== undefined && a.source !== existing.source) guard(a.source);
      const merged = normBonus({ ...existing, ...Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== undefined && k !== 'op')), id: existing.id });
      if (!merged) fail(t('Bonus invalide : cible inconnue ou valeur nulle.', 'Invalid bonus: unknown target or zero value.'), 'bonus-invalid');
      if (gm) { merged.source = 'gm'; merged.at = str(a.at) || ctx.now || new Date().toISOString(); }
      s.bonuses = s.bonuses.map((b) => (b === existing ? merged : b));
      return { q: t(`Bonus modifié : ${lab(merged)} ${shown(merged)}`, `Bonus edited: ${lab(merged)} ${shown(merged)}`), d: merged.label || '', msgs: [], data: { id: merged.id } };
    }
    if (!normTarget(a.target)) fail(t(`Cible de bonus inconnue : « ${a.target ?? ''} » (vitesse, ac, init, hpMax, attack, damage, saves, save.dex, skill.stealth, passive.perception, spellDc, spellAttack, resist.fire…).`,
      `Unknown bonus target: "${a.target ?? ''}" (speed, ac, init, hpMax, attack, damage, saves, save.dex, skill.stealth, passive.perception, spellDc, spellAttack, resist.fire…).`), 'bonus-target');
    const src = gm ? 'gm' : BONUS_SOURCES.includes(a.source) ? a.source : a.itemId ? 'item' : 'other';
    guard(src);
    if (a.itemId && !(s.inventory || []).some((x) => x.id === a.itemId)) fail(t('Objet lié introuvable dans le sac.', 'Linked item not found in the bag.'), 'item-not-found');
    const b = normBonus({ ...a, id: id || undefined, source: src, ...(gm ? { at: str(a.at) || ctx.now || new Date().toISOString() } : {}) });
    if (!b) fail(t('Bonus invalide : la valeur doit être un nombre non nul (ou des dés pour les dégâts).', 'Invalid bonus: the value must be a non-zero number (or dice for damage).'), 'bonus-invalid');
    s.bonuses.push(b);
    return { q: t(`Bonus : ${lab(b)} ${shown(b)}`, `Bonus: ${lab(b)} ${shown(b)}`), d: [b.label, gm ? t('accordé par le MJ', 'granted by the GM') : ''].filter(Boolean).join(' · '), msgs: [], data: { id: b.id } };
  };
}
