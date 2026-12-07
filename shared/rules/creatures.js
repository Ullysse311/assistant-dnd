/* Actions de fiche des créatures du personnage (2.5, J3) : ajouter, retirer, PV, états, réglages. Elles passent par
   apply() comme les autres (révision, historique, annulation) ; le modèle et les règles sont dans shared/creatures.js.
   Le serveur résout le bloc de stats d'une référence (services/creatures.js) et le passe en `block` ; sans référence,
   le client peut fournir un bloc déjà figé (`stats`), ou rien (créature libre : nom, PV, CA). */
import { fail, norm } from './util.js';
import { findCondition } from '../i18n-terms.js';
import {
  CREATURE_KINDS, CREATURE_TYPES, CREATURE_LIMITS, KIND_NAMES, creatureStats, steedStats, cleanStats, normalizeCreatures,
  eligible, wildShapeRules, creatureHpOp, nextCreatureName, crText, creatureName,
} from '../creatures.js';

const M = (t, m, code, params, offer) => ({ t, m, ...(code ? { code } : {}), ...(params ? { params } : {}), ...(offer ? { offer } : {}) });
const classLevel = (s, id) => (s.classes || []).filter((e) => e.id === id).reduce((n, e) => n + (Number(e.level) || 0), 0);
const kindName = (k, ctx) => ctx.t(KIND_NAMES[k][1], KIND_NAMES[k][0]);
// identifiant tiré par le générateur du moteur (le serveur rejoue les mêmes tirages pour l'autre langue : même fiche)
const newCrId = (s, ctx) => {
  const taken = new Set((s.creatures || []).map((c) => c.id));
  const draw = () => (ctx.rng ? ctx.rng(36 ** 5) : 1 + Math.floor(Math.random() * 36 ** 5));
  for (let i = 0; i < 50; i++) { const id = `cr${draw().toString(36)}`; if (!taken.has(id)) return id; }
  return `cr${taken.size + 1}z${draw().toString(36)}`;
};
function find(s, a, ctx) {
  const id = String(a.id ?? '');
  const c = (s.creatures || []).find((x) => x.id === id) || (a.name ? (s.creatures || []).find((x) => [creatureName(x, 'fr'), creatureName(x, 'en')].some((n) => norm(n) === norm(a.name))) : null);
  if (!c) fail(ctx.t(`Créature introuvable sur la fiche : « ${a.id ?? a.name ?? ''} ».`, `Creature not found on this sheet: "${a.id ?? a.name ?? ''}".`), 'creature-not-found');
  return c;
}
const nameOf = (c, ctx) => creatureName(c, ctx.lang);
const hpText = (c, ctx) => (c.hp ? `${c.hp.current}/${c.hp.max} ${ctx.t('PV', 'HP')}${c.hp.temp ? ` (+${c.hp.temp})` : ''}` : '');
const WHY = {
  'not-beast': ['ce n’est pas une bête', 'it is not a Beast'],
  cr: ['son FP dépasse le maximum', 'its Challenge Rating is above the maximum'],
  fly: ['elle a une vitesse de vol (niveau 8 de druide)', 'it has a Fly Speed (Druid level 8)'],
  'no-wild-shape': ['la fiche n’a pas la Forme sauvage (druide niveau 2)', 'this sheet has no Wild Shape (Druid level 2)'],
  'not-animate-dead': ['Animate Dead crée un Skeleton ou un Zombie', 'Animate Dead creates a Skeleton or a Zombie'],
};

/** Ajouter une créature (familier et destrier : le sort relancé remplace l'ancien, SRD 5.2.1). */
function runAdd(s, a, ctx) {
  const { t } = ctx;
  const kind = String(a.kind || 'other');
  if (!CREATURE_KINDS.includes(kind)) fail(t(`Genre de créature inconnu : « ${kind} ».`, `Unknown creature kind: "${kind}".`), 'creature-kind');
  s.creatures = normalizeCreatures(s.creatures);
  const msgs = [];
  const ref = typeof a.ref === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(a.ref) ? a.ref : null;
  const type = CREATURE_TYPES.includes(a.type) ? a.type : undefined;
  const level = kind === 'steed' ? Math.max(2, Math.min(9, Math.trunc(Number(a.level)) || 2)) : undefined;
  let stats = null;
  if (kind === 'steed') stats = steedStats(level, type || 'celestial');
  else if (a.block && typeof a.block === 'object') stats = cleanStats(creatureStats(a.block, ref));
  else if (a.stats && typeof a.stats === 'object') stats = cleanStats({ ...a.stats, ref: ref || a.stats.ref });
  const name = String(a.name ?? '').trim().slice(0, CREATURE_LIMITS.name);
  if (!stats && !name) fail(t('Donne un nom à la créature, ou choisis son bloc de stats.', 'Give the creature a name, or pick its stat block.'), 'creature-name');
  // règles des sorts et de l'aptitude : signalées, jamais imposées (autre source permise par le MJ, pacte…)
  if (a.block && ['familiar', 'wildshape', 'undead'].includes(kind)) {
    const el = eligible(kind, a.block, { druidLevel: classLevel(s, 'druid') });
    if (!el.ok) {
      const src = { familiar: 'Find Familiar (Appel de familier)', wildshape: 'Wild Shape (Forme sauvage)', undead: 'Animate Dead (Animation des morts)' }[kind];
      const srcEn = { familiar: 'Find Familiar', wildshape: 'Wild Shape', undead: 'Animate Dead' }[kind];
      msgs.push(M('warn', t(`${src} : ${el.why.map((w) => WHY[w][0]).join(', ')}. Vois avec le MJ.`, `${srcEn}: ${el.why.map((w) => WHY[w][1]).join(', ')}. Check with the GM.`), 'creature-eligible', { why: el.why }));
    }
  }
  const hpMax = a.hp !== undefined && a.hp !== null && a.hp !== '' ? Math.max(1, Math.min(CREATURE_LIMITS.hp, Math.trunc(Number(a.hp)) || 1)) : stats?.hp || 1;
  const ac = a.ac !== undefined && a.ac !== null && a.ac !== '' ? Math.max(0, Math.min(CREATURE_LIMITS.ac, Math.trunc(Number(a.ac)) || 0)) : stats?.ac ?? 10;
  const notes = String(a.notes ?? '').slice(0, CREATURE_LIMITS.notes);
  const base = { kind, ref: stats?.ref || ref, ac, conditions: [], active: a.active !== false, notes, stats };
  if (type) base.type = type;
  if (level) base.level = level;
  const label = (c) => nameOf(c, ctx);
  // un seul familier, un seul destrier : relancer le sort change la forme du familier, remplace le destrier
  if (kind === 'familiar' || kind === 'steed') {
    const old = s.creatures.find((c) => c.kind === kind);
    if (old) {
      Object.assign(old, { ...base, id: old.id, name: name || old.name, type: type || old.type, notes: notes || old.notes, hp: { current: hpMax, max: hpMax, temp: 0 } });
      if (kind === 'steed') old.level = level;
      s.creatures = normalizeCreatures(s.creatures);
      return {
        q: kind === 'familiar' ? t(`Familier : nouvelle forme (${label(old)})`, `Familiar: new form (${label(old)})`) : t(`Destrier remplacé (${label(old)})`, `Steed replaced (${label(old)})`),
        d: `${t('CA', 'AC')} ${old.ac} · ${hpText(old, ctx)}`, msgs: [...msgs, M('info', kind === 'familiar' ? t('Un seul familier à la fois : relancer le sort lui donne une nouvelle forme (SRD 5.2.1).', 'One familiar at a time: casting the spell again gives it a new form (SRD 5.2.1).') : t('Un seul destrier : le nouveau remplace l’ancien (SRD 5.2.1).', 'One steed only: the new one replaces the old one (SRD 5.2.1).'), 'creature-replaced')],
        data: { id: old.id },
      };
    }
  }
  const count = kind === 'undead' ? Math.max(1, Math.min(13, Math.trunc(Number(a.count)) || 1)) : 1;
  if (s.creatures.length + count > CREATURE_LIMITS.list) fail(t(`Au plus ${CREATURE_LIMITS.list} créatures par fiche : retires-en d’abord.`, `At most ${CREATURE_LIMITS.list} creatures per sheet: remove some first.`), 'creature-limit');
  if (kind === 'wildshape') {
    if (stats?.ref && s.creatures.some((c) => c.kind === 'wildshape' && c.ref === stats.ref)) fail(t(`Forme déjà connue : ${stats.n}.`, `Form already known: ${stats.n}.`), 'creature-known');
    const r = wildShapeRules(classLevel(s, 'druid'));
    const known = s.creatures.filter((c) => c.kind === 'wildshape').length;
    if (r && known + 1 > r.forms) msgs.push(M('warn', t(`Wild Shape (Forme sauvage) : ${r.forms} formes connues au niveau ${classLevel(s, 'druid')} de druide (FP ${crText(r.maxCr)} au plus). Remplace une forme après un repos long.`, `Wild Shape: ${r.forms} known forms at Druid level ${classLevel(s, 'druid')} (CR ${crText(r.maxCr)} at most). Replace a form after a Long Rest.`), 'wild-shape-forms', { forms: r.forms }));
  }
  const added = [];
  for (let i = 0; i < count; i++) {
    const id = i === 0 && typeof a.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(a.id) && !s.creatures.some((c) => c.id === a.id) ? a.id : newCrId(s, ctx);
    // nom donné : numéroté s'il est déjà pris ; sans nom : numéro parmi les créatures du même bloc sans nom
    const named = name ? nextCreatureName(name, s.creatures.map((c) => c.name)) : '';
    const same = name ? [] : s.creatures.filter((c) => !c.name && c.kind === kind && (c.ref || c.stats?.ref || null) === (base.ref || null));
    const num = same.length ? Math.max(1, ...same.map((c) => c.num || 1)) + 1 : 0;
    const c = { ...base, id, name: named, ...(num >= 2 ? { num } : {}), ...(kind === 'wildshape' ? {} : { hp: { current: hpMax, max: hpMax, temp: 0 } }), ...(kind === 'undead' && ctx.now ? { since: ctx.now } : {}) };
    s.creatures.push(c);
    added.push(c);
  }
  s.creatures = normalizeCreatures(s.creatures);
  if (kind === 'undead') msgs.push(M('info', t('Animate Dead : sous ton contrôle 24 heures ; ordre mental en action bonus (sans ordre : Dodge). Relancer le sort avant la fin garde le contrôle.', 'Animate Dead: under your control for 24 hours; mental command as a Bonus Action (no command: Dodge). Cast the spell again before the end to keep control.'), 'undead-control'));
  if (kind === 'familiar') msgs.push(M('info', t('Le familier a sa propre initiative et ne peut pas attaquer ; il peut délivrer tes sorts de contact (Find Familiar).', 'The familiar rolls its own Initiative and can’t attack; it can deliver your touch spells (Find Familiar).'), 'familiar-rules'));
  if (kind === 'steed') msgs.push(M('info', t('Le destrier partage ton initiative ; monture contrôlée quand tu le montes (Find Steed).', 'The steed shares your Initiative count; a controlled mount while you ride it (Find Steed).'), 'steed-rules'));
  const first = added[0];
  return {
    q: count > 1 ? t(`${count} créatures ajoutées (${kindName(kind, ctx)})`, `${count} creatures added (${kindName(kind, ctx)})`) : t(`${kindName(kind, ctx)} ajouté : ${label(first)}`, `${kindName(kind, ctx)} added: ${label(first)}`),
    d: kind === 'wildshape' ? `${t('CA', 'AC')} ${first.ac}${stats?.cr !== undefined ? ` · ${t('FP', 'CR')} ${crText(stats.cr)}` : ''}` : `${t('CA', 'AC')} ${first.ac} · ${hpText(first, ctx)}`,
    msgs, data: { id: first.id, ids: added.map((c) => c.id) },
  };
}

function runRemove(s, a, ctx) {
  const { t } = ctx;
  s.creatures = normalizeCreatures(s.creatures);
  const c = find(s, a, ctx);
  s.creatures = s.creatures.filter((x) => x !== c);
  return { q: t(`Créature retirée : ${nameOf(c, ctx)}`, `Creature removed: ${nameOf(c, ctx)}`), d: kindName(c.kind, ctx), msgs: [] };
}

/** PV d'une créature : dégâts (PV temporaires d'abord), soins, PV temporaires, valeur. À 0 PV : ce que dit le SRD, proposé. */
function runHp(s, a, ctx) {
  const { t } = ctx;
  s.creatures = normalizeCreatures(s.creatures);
  const c = find(s, a, ctx);
  const nm = nameOf(c, ctx);
  if (!c.hp) fail(t('En Forme sauvage, tu gardes tes propres PV : change-les sur ta fiche.', 'In Wild Shape you keep your own Hit Points: change them on your sheet.'), 'creature-no-hp');
  const op = ['damage', 'heal', 'temp', 'set'].includes(a.op) ? a.op : 'damage';
  const n = Math.trunc(Number(a.amount ?? a.value));
  if (!Number.isFinite(n) || n < 0 || n > CREATURE_LIMITS.hp) fail(t('Indique un nombre entier positif.', 'Give a positive whole number.'), 'invalid-number');
  const wasUp = c.hp.current > 0;
  const r = creatureHpOp(c, op, n);
  const msgs = [];
  if (op === 'heal' && !wasUp && c.active === false) msgs.push(M('info', t(`${nm} avait disparu : rappelle-la avec « Présente ».`, `${nm} had disappeared: bring it back with “Present”.`), 'creature-gone-heal'));
  if (wasUp && c.hp.current === 0) {
    if (c.kind === 'familiar' || c.kind === 'steed') {
      msgs.push(M('warn', c.kind === 'familiar'
        ? t(`${nm} tombe à 0 PV : le familier disparaît (il revient quand tu relances Find Familiar). Le marquer absent ?`, `${nm} drops to 0 HP: the familiar disappears (it returns when you cast Find Familiar again). Mark it gone?`)
        : t(`${nm} tombe à 0 PV : le destrier disparaît (Find Steed). Le marquer absent ?`, `${nm} drops to 0 HP: the steed disappears (Find Steed). Mark it gone?`), 'creature-gone', { id: c.id }, { action: 'creatureSet', args: { id: c.id, active: false } }));
    } else {
      const fort = (c.stats?.tr || []).find((x) => /^undead fortitude$/i.test(x[0]));
      if (fort && op === 'damage') msgs.push(M('warn', t(`${nm} : Undead Fortitude (Ténacité des morts-vivants) — sauvegarde de Constitution DD ${5 + r.taken} (sauf dégâts radiants ou coup critique) ; réussie, il reste à 1 PV. Le remettre à 1 PV ?`, `${nm}: Undead Fortitude — Constitution save DC ${5 + r.taken} (unless Radiant damage or a Critical Hit); on a success it drops to 1 HP instead. Set it to 1 HP?`), 'undead-fortitude', { dc: 5 + r.taken }, { action: 'creatureHp', args: { id: c.id, op: 'set', amount: 1 } }));
      msgs.push(M('warn', t(`${nm} tombe à 0 PV. La retirer de la fiche ?`, `${nm} drops to 0 HP. Remove it from the sheet?`), 'creature-down', { id: c.id }, { action: 'creatureRemove', args: { id: c.id } }));
    }
  }
  const what = op === 'damage' ? `−${n}` : op === 'heal' ? `+${r.healed}` : op === 'temp' ? t(`${c.hp.temp} PV temporaires`, `${c.hp.temp} Temporary HP`) : `= ${c.hp.current}`;
  return { q: t(`${nm} : ${what}${op === 'temp' ? '' : ' PV'}`, `${nm}: ${what}${op === 'temp' ? '' : ' HP'}`), d: hpText(c, ctx), msgs, data: { id: c.id, hp: { ...c.hp } } };
}

/** États d'une créature : liste complète voulue (conditions) ou un état ajouté ou retiré (cond, on). */
function runCond(s, a, ctx) {
  const { t, lang } = ctx;
  s.creatures = normalizeCreatures(s.creatures);
  const c = find(s, a, ctx);
  const nm = nameOf(c, ctx);
  const key = (v) => { const info = findCondition(String(v)); return info ? info.id : String(v).trim().slice(0, 40); };
  const before = [...c.conditions];
  if (Array.isArray(a.conditions)) c.conditions = [...new Set(a.conditions.map(key).filter(Boolean))].slice(0, CREATURE_LIMITS.conds);
  else {
    const k = key(a.cond ?? a.id2 ?? '');
    if (!k) fail(t('Quel état ?', 'Which condition?'), 'condition-missing');
    const on = a.on === undefined ? !c.conditions.includes(k) : !!a.on;
    c.conditions = on ? [...new Set([...c.conditions, k])].slice(0, CREATURE_LIMITS.conds) : c.conditions.filter((x) => x !== k);
  }
  const condName = (id) => { const info = findCondition(id); return info ? (lang === 'en' ? info.en : `${info.en} (${info.fr})`) : id; };
  const added = c.conditions.filter((x) => !before.includes(x)), removed = before.filter((x) => !c.conditions.includes(x));
  const parts = [...added.map((x) => `+ ${condName(x)}`), ...removed.map((x) => `− ${condName(x)}`)];
  return { q: t(`${nm} : états`, `${nm}: conditions`), d: parts.join(', ') || t('inchangés', 'unchanged'), msgs: [], data: { id: c.id } };
}

/** Réglages d'une créature : nom, notes, présente ou non, PV max, CA, type, niveau du sort (destrier : bloc recalculé). */
function runSet(s, a, ctx) {
  const { t } = ctx;
  s.creatures = normalizeCreatures(s.creatures);
  const c = find(s, a, ctx);
  const nm = nameOf(c, ctx);
  const parts = [];
  if (a.name !== undefined) { const nv = String(a.name).trim().slice(0, CREATURE_LIMITS.name); if (nv !== c.name) parts.push(nv ? t(`nom : ${nv}`, `name: ${nv}`) : t('nom du bloc', 'stat block name')); c.name = nv; }
  if (a.notes !== undefined) { c.notes = String(a.notes).slice(0, CREATURE_LIMITS.notes); parts.push(t('notes', 'notes')); }
  if (a.active !== undefined && c.kind !== 'wildshape') { c.active = !!a.active; parts.push(c.active ? t('présente', 'present') : t('absente', 'gone')); }
  if (a.type !== undefined && (c.kind === 'familiar' || c.kind === 'steed')) {
    if (!CREATURE_TYPES.includes(a.type)) fail(t('Type : céleste, fée ou fiélon.', 'Type: Celestial, Fey, or Fiend.'), 'creature-type');
    c.type = a.type; parts.push(t('type', 'type'));
    if (c.kind === 'steed') c.stats = cleanStats(steedStats(c.level, c.type));
  }
  if (a.level !== undefined && c.kind === 'steed') {
    c.level = Math.max(2, Math.min(9, Math.trunc(Number(a.level)) || 2));
    c.stats = cleanStats(steedStats(c.level, c.type || 'celestial'));
    c.ac = c.stats.ac;
    const lost = c.hp.max - c.hp.current;
    c.hp.max = c.stats.hp; c.hp.current = Math.max(0, c.hp.max - lost);
    parts.push(t(`niveau ${c.level}`, `level ${c.level}`));
  }
  if (a.hpMax !== undefined && c.hp) {
    const mx = Math.trunc(Number(a.hpMax));
    if (!Number.isFinite(mx) || mx < 1 || mx > CREATURE_LIMITS.hp) fail(t('PV max invalide.', 'Invalid Hit Point maximum.'), 'invalid-number');
    c.hp.max = mx; c.hp.current = Math.min(c.hp.current, mx); parts.push(t(`PV max ${mx}`, `HP max ${mx}`));
  }
  if (a.ac !== undefined) {
    const v = Math.trunc(Number(a.ac));
    if (!Number.isFinite(v) || v < 0 || v > CREATURE_LIMITS.ac) fail(t('CA invalide.', 'Invalid Armor Class.'), 'invalid-number');
    c.ac = v; parts.push(t(`CA ${v}`, `AC ${v}`));
  }
  if (a.since === 'now' && ctx.now) { c.since = ctx.now; parts.push(t('contrôle repris', 'control reasserted')); }
  return { q: t(`${nm} : réglages`, `${nm}: settings`), d: parts.join(', '), msgs: [], data: { id: c.id } };
}

/**
 * Actions des créatures (même forme que SPELL_ACTIONS : run(s, a, ctx, api)).
 * @type {ReadonlyArray<import('./types.js').RuleAction>}
 */
export const CREATURE_ACTIONS = Object.freeze([
  { name: 'creatureAdd', fr: 'Ajouter une créature (familier, destrier, forme sauvage, mort-vivant, autre)', en: 'Add a creature (familiar, steed, Wild Shape form, undead, other)', args: 'kind, ref?, name?, hp?, ac?, type?: celestial|fey|fiend, level?, count?, notes?, active?', run: runAdd },
  { name: 'creatureRemove', fr: 'Retirer une créature', en: 'Remove a creature', args: 'id', run: runRemove },
  { name: 'creatureHp', fr: 'PV d’une créature (dégâts, soins, PV temporaires, valeur)', en: 'Creature Hit Points (damage, healing, Temporary HP, value)', args: 'id, op: damage|heal|temp|set, amount', run: runHp },
  { name: 'creatureCond', fr: 'États d’une créature', en: 'Creature conditions', args: 'id, conditions? | cond, on?', run: runCond },
  { name: 'creatureSet', fr: 'Réglages d’une créature (nom, présente, PV max, CA, type, niveau)', en: 'Creature settings (name, present, HP max, AC, type, level)', args: 'id, name?, notes?, active?, hpMax?, ac?, type?, level?', run: runSet },
].map((x) => Object.freeze(x)));
/** Actions qu'un MJ peut faire sur les créatures d'un joueur de sa campagne (services/characters.js). */
export const CREATURE_ACTION_NAMES = Object.freeze(CREATURE_ACTIONS.map((x) => x.name));
