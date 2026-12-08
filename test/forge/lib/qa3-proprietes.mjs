// Forge, QA3 : propriétés du moteur de règles sur des fiches tirées au hasard (lib/qa3-generateur.mjs).
// Chaque fiche reçoit une suite de gestes au hasard (dégâts, soins, repos, emplacements, ressources, états, argent, objets,
// combat, XP…, avec aussi des valeurs hors bornes) ; après chaque geste, les invariants :
//   - aucune exception autre qu'un refus de règle (RuleError), et la fiche d'entrée n'est jamais modifiée ;
//   - PV : 0 ≤ actuels ≤ maximum, temporaires ≥ 0 ; emplacements de sorts : dépensés entre 0 et le maximum, restants ≥ 0 ;
//     aucun nombre calculé qui ne soit pas un nombre (NaN, infini) ;
//   - mêmes nombres en français et en anglais (même geste, mêmes dés : même refus ou mêmes nombres dans la fiche) ;
//   - sauvegarder puis relire (schéma de la fiche à l'écriture, comme le serveur, puis texte JSON) donne la même fiche,
//     les mêmes valeurs calculées, et le geste suivant donne le même résultat sur la fiche relue ;
//   - annuler rend l'état exact (BK4) : les changements notés au journal, rejoués puis défaits, redonnent les deux états.
// Un problème porte sa graine : `node test/forge/couches/qa3-proprietes.mjs --graine=<n>` le rejoue.
import * as R from '../../../shared/rules/index.js';
import { diffFiche, appliquer, defaire, egal } from '../../../shared/journal.js';
import { fichePrete } from '../../../server/schemas/index.js';
import { hasard, un, entre, ficheAuHasard, AT } from './qa3-generateur.mjs';

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const COINS = R.COINS.map((c) => c.id);
const DEGATS = R.DAMAGE_TYPES.map((x) => x.id);
const ETATS = R.CONDITIONS.map((x) => x.id);
const CIBLES = R.BONUS_TARGETS.map((x) => x.id);
const NOMS = [['Corde de chanvre', 'Hempen Rope'], ['Torche', 'Torch'], ['Potion de soins', 'Potion of Healing'], ['Flèches', 'Arrows'], ['Ration', 'Rations'], ['Gemme', 'Gem']];
const idObjet = (r, s) => (s.inventory?.length ? un(r, s.inventory).id : 'absent');
const idRessource = (r, s) => { const k = Object.keys(s.resources || {}); return k.length ? un(r, k) : 'absent'; };
const idEffet = (r, s) => (s.effects?.length ? un(r, s.effects).id : 'absent');
const nomSort = (r, s) => (s.spells?.length ? un(r, s.spells).name : 'Bless');
/** Un nombre souvent dans les bornes, parfois hors bornes (négatif, très grand, texte). */
const nombre = (r, a, b) => {
  const x = r();
  if (x < 0.04) return -entre(r, 1, 50);
  if (x < 0.06) return 100000;
  if (x < 0.08) return String(entre(r, a, b));
  if (x < 0.10) return entre(r, a, b) + 0.5;
  if (x < 0.11) return un(r, ['abc', null, '', {}, [], true, 'NaN', '1e400']);
  return entre(r, a, b);
};

/** Gestes tirés au hasard : nom de l'action → arguments (la fiche courante sert à viser ses objets, ressources…). */
export const GESTES = {
  damage: (r) => ({ amount: nombre(r, 0, 45), type: un(r, DEGATS), ...(r() < 0.1 ? { crit: true } : {}), ...(r() < 0.1 ? { resist: true } : {}), ...(r() < 0.05 ? { vuln: true } : {}) }),
  takeHit: (r) => ({ parts: [{ n: nombre(r, 0, 30), type: un(r, DEGATS) }, ...(r() < 0.3 ? [{ n: entre(r, 1, 10), type: un(r, DEGATS) }] : [])], ...(r() < 0.1 ? { crit: true } : {}) }),
  heal: (r) => ({ amount: nombre(r, 0, 45) }),
  setHp: (r, s) => ({ value: nombre(r, 0, (R.derive(s).hp?.max || 10) + 10) }),
  tempHp: (r) => ({ amount: nombre(r, 0, 20), ...(r() < 0.3 ? { mode: un(r, ['max', 'replace']) } : {}) }),
  deathSave: (r) => (r() < 0.5 ? { result: un(r, ['success', 'failure', 'nat1', 'nat20', 'stable', 'reset']) } : { roll: entre(r, 1, 20) }),
  revive: (r) => (r() < 0.5 ? { hp: entre(r, 1, 10) } : {}),
  spendHitDice: (r) => ({ count: entre(r, 1, 3) }),
  shortRest: (r) => ({ count: entre(r, 0, 2) }),
  longRest: () => ({}),
  useSlot: (r, s) => { const l = (R.derive(s).slots || []).filter((x) => x.available > 0); return { level: l.length && r() < 0.8 ? un(r, l).level : nombre(r, 1, 9), ...(r() < 0.15 ? { pact: true } : {}) }; },
  recoverSlot: (r, s) => { const l = (R.derive(s).slots || []).filter((x) => x.used > 0); return { level: l.length && r() < 0.8 ? un(r, l).level : entre(r, 1, 9), n: nombre(r, 1, 3), ...(r() < 0.15 ? { pact: true } : {}) }; },
  arcaneRecovery: (r) => ({ slots: { [entre(r, 1, 3)]: entre(r, 1, 2) }, ...(r() < 0.5 ? { feature: un(r, ['arcane-recovery', 'natural-recovery']) } : {}) }),
  magicalCunning: () => ({}),
  fontOfMagic: (r) => ({ mode: un(r, ['slotToPoints', 'pointsToSlot']), level: entre(r, 1, 5) }),
  concentration: (r, s) => (r() < 0.6 ? { spell: nomSort(r, s), on: true } : { on: false }),
  useResource: (r, s) => ({ id: idRessource(r, s), n: nombre(r, 1, 3) }),
  recoverResource: (r, s) => ({ id: idRessource(r, s), n: entre(r, 1, 3) }),
  setResource: (r, s) => ({ id: idRessource(r, s), value: nombre(r, 0, 6) }),
  condition: (r) => ({ id: un(r, ETATS), on: r() < 0.6 }),
  exhaustion: (r) => (r() < 0.6 ? { delta: entre(r, -2, 2) } : { value: nombre(r, 0, 6) }),
  inspiration: (r) => ({ on: r() < 0.5 }),
  money: (r) => ({ amount: r() < 0.3 ? -entre(r, 1, 80) : nombre(r, 1, 300), unit: un(r, COINS) }),
  convert: (r) => ({ amount: nombre(r, 1, 30), from: un(r, COINS), to: un(r, COINS) }),
  buy: (r) => { const [fr, en] = un(r, NOMS); return { name: fr, nameEn: en, cost: entre(r, 0, 60), unit: un(r, COINS), qty: entre(r, 1, 3) }; },
  sell: (r, s) => ({ query: s.inventory?.length ? un(r, s.inventory).name : 'Torche', price: entre(r, 0, 20), unit: un(r, COINS) }),
  itemAdd: (r) => { const [fr, en] = un(r, NOMS); return { name: fr, nameEn: en, qty: nombre(r, 1, 20), cat: un(r, ['gear', 'consumable', 'treasure', 'ammo']) }; },
  itemUse: (r, s) => ({ id: idObjet(r, s), n: nombre(r, 1, 3) }),
  itemSet: (r, s) => ({ id: idObjet(r, s), qty: nombre(r, 0, 20) }),
  itemRemove: (r, s) => ({ id: idObjet(r, s) }),
  itemEquip: (r, s) => ({ id: idObjet(r, s), on: r() < 0.7 }),
  attune: (r, s) => ({ id: idObjet(r, s), on: r() < 0.7 }),
  itemCharges: (r, s) => ({ id: idObjet(r, s), op: un(r, ['use', 'recover', 'set', 'reset']), n: entre(r, 1, 3), value: entre(r, 0, 5), max: entre(r, 1, 7) }),
  drinkPotion: (r) => (r() < 0.5 ? { amount: entre(r, 1, 20) } : {}),
  shoot: (r) => ({ n: nombre(r, 1, 3) }),
  throwWeapon: (r, s) => ({ id: idObjet(r, s) }),
  pickUp: (r, s) => ({ id: idObjet(r, s) }),
  combatStart: (r) => ({ init: entre(r, 1, 25) }),
  combatRound: () => ({}),
  combatFlag: (r) => ({ key: un(r, ['action', 'bonus', 'reaction', 'move']), on: r() < 0.5 }),
  combatEnd: (r) => ({ recover: r() < 0.5 }),
  effectAdd: (r) => ({ name: un(r, ['Bénédiction', 'Rage', 'Hâte']), rounds: entre(r, 1, 10) }),
  effectRemove: (r, s) => ({ id: idEffet(r, s) }),
  xp: (r) => ({ amount: nombre(r, 0, 3000), reason: 'QA3' }),
  stock: (r) => ({ name: un(r, ['Pain', 'Flèches']), delta: entre(r, -3, 5) }),
  bonus: (r) => ({ op: 'add', target: un(r, CIBLES), value: entre(r, -2, 3), label: 'QA3' }),
  feature: (r, s) => { const l = R.featureList(s) || []; return l.length ? { id: un(r, l).id } : { id: 'second-wind' }; },
  cast: (r, s) => ({ name: nomSort(r, s), ...(r() < 0.5 ? { level: entre(r, 1, 9) } : {}) }),
  spellPrepare: (r, s) => ({ name: nomSort(r, s), on: r() < 0.5 }),
  advance: (r, s) => { const c = s.classes?.[0]?.id; return c ? { classId: c, hp: 'fixed' } : {}; },
  levelUp: (r, s) => { const c = s.classes?.[0]?.id; return c ? { classId: c, hp: un(r, ['fixed', 'roll']) } : {}; },
  reaction: (r) => ({ id: un(r, ['shield', 'uncanny-dodge', 'deflect', 'deflect-missiles', 'opportunity', 'counterspell']), amount: nombre(r, 1, 20), type: un(r, DEGATS), roll: entre(r, 1, 20), level: entre(r, 1, 5) }),
  creatureAdd: (r) => ({ kind: un(r, ['familiar', 'steed', 'wildshape', 'undead', 'other']), name: 'Bestiole', hp: nombre(r, 1, 30), ac: entre(r, 8, 18) }),
  creatureHp: (r, s) => ({ id: s.creatures?.length ? un(r, s.creatures).id : 'absent', op: un(r, ['damage', 'heal', 'temp', 'set']), amount: nombre(r, 0, 30) }),
  creatureRemove: (r, s) => ({ id: s.creatures?.length ? un(r, s.creatures).id : 'absent' }),
  spellAdd: (r) => ({ id: 'cure-wounds', name: 'Cure Wounds', level: 1, prepared: r() < 0.5 }),
  spellRemove: (r, s) => ({ name: nomSort(r, s) }),
  itemUpdate: (r, s) => ({ id: idObjet(r, s), fields: { qty: nombre(r, 0, 9), value: nombre(r, 0, 50), weight: nombre(r, 0, 20) } }),
  itemGive: (r, s) => ({ id: idObjet(r, s), n: nombre(r, 1, 2), to: 'Quelqu’un' }),
  learn: (r) => ({ kind: un(r, ['tool', 'language']), name: 'Elfique', nameEn: 'Elvish' }),
  rollSave: (r) => ({ name: 'Coup', expr: un(r, ['1d20+@dex', '2d6+@str', '1d8+@pb', '@', '1d']), kind: un(r, ['check', 'attack', 'damage', 'other']) }),
  sessionStart: (r) => ({ number: nombre(r, 1, 40) }),
  sessionEnd: () => ({}),
  setField: (r) => (r() < 0.5 ? { path: `abilities.${un(r, ABS)}`, value: nombre(r, 3, 20) } : { path: 'speed', value: nombre(r, 0, 40) }),
};
// les gestes de tous les jours reviennent plus souvent (poids) ; les autres restent tirés de temps en temps
const POIDS = { damage: 6, takeHit: 2, heal: 4, tempHp: 2, setHp: 1, useSlot: 4, recoverSlot: 1, shortRest: 2, longRest: 2, useResource: 3, condition: 2, money: 2, itemAdd: 2, itemUse: 2, combatStart: 2, combatRound: 2, combatEnd: 1, cast: 3, deathSave: 2, concentration: 2 };
const NOMS_GESTES = Object.keys(GESTES).flatMap((a) => Array(POIDS[a] || 1).fill(a));

/** Dés reproductibles pour apply : n → 1..n. */
const des = (graine) => { const r = hasard(graine); return (n) => 1 + Math.floor(r() * Math.max(1, Number(n) || 1)); };

/** Nombres d'une donnée, à plat : « chemin » → nombre (les textes sont ignorés : ils changent avec la langue). */
export function nombres(v, p = '', out = {}) {
  if (typeof v === 'number') out[p] = v;
  else if (typeof v === 'boolean') out[p] = v ? 1 : 0;
  else if (Array.isArray(v)) v.forEach((x, i) => nombres(x, `${p}[${i}]`, out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) nombres(v[k], p ? `${p}.${k}` : k, out);
  return out;
}
/** Premier écart entre deux tables de nombres (null si égales). */
function ecartNombres(a, b) {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(Object.is(a[k], b[k]) || a[k] === b[k])) return `${k} : ${a[k]} ≠ ${b[k]}`;
  }
  return null;
}
/** Nombres calculés qui ne sont pas des nombres (NaN, infini). */
function pasNombres(v, p = '', out = []) {
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(`${p}=${v}`); }
  else if (Array.isArray(v)) v.forEach((x, i) => pasNombres(x, `${p}[${i}]`, out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) pasNombres(v[k], p ? `${p}.${k}` : k, out);
  return out;
}

/** Invariants d'un état : PV, emplacements, nombres. Rend la liste des écarts (vide : tout va bien). */
export function invariantsEtat(s) {
  const dv = R.derive(s);
  const e = [];
  const hp = dv.hp || {};
  if (!(hp.current >= 0)) e.push(`PV actuels négatifs ou absents (${hp.current})`);
  if (hp.current > hp.max) e.push(`PV au-dessus du maximum (${hp.current} / ${hp.max})`);
  if (!(hp.temp >= 0)) e.push(`PV temporaires négatifs (${hp.temp})`);
  for (const sl of dv.slots || []) {
    if (sl.used < 0) e.push(`emplacements de niveau ${sl.level} dépensés négatifs (${sl.used})`);
    if (sl.available < 0) e.push(`emplacements de niveau ${sl.level} restants négatifs (${sl.available})`);
    if (sl.used > sl.max + (sl.extra || 0)) e.push(`emplacements de niveau ${sl.level} : ${sl.used} dépensés pour ${sl.max + (sl.extra || 0)}`);
  }
  if (dv.pact && (dv.pact.used < 0 || dv.pact.available < 0)) e.push(`emplacements de pacte négatifs (${dv.pact.used} / ${dv.pact.available})`);
  // la fiche enregistrée elle-même (lue telle quelle par le journal, le bilan, l'export), pas seulement le calcul
  const brut = s.hp || {};
  if (Number(brut.current) > hp.max || Number(brut.current) < 0) e.push(`PV enregistrés hors bornes (${brut.current} / ${hp.max})`);
  if (Number(brut.temp) < 0) e.push(`PV temporaires enregistrés négatifs (${brut.temp})`);
  for (const [lv, x] of Object.entries(s.slots || {})) {
    const u = Number(x?.used ?? 0), m = (dv.slots || []).find((y) => String(y.level) === String(lv));
    if (u < 0) e.push(`emplacements de niveau ${lv} enregistrés négatifs (${u})`);
    else if (m && u > m.max + (m.extra || 0)) e.push(`emplacements de niveau ${lv} enregistrés : ${u} dépensés pour ${m.max + (m.extra || 0)}`);
  }
  if (Number(s.pactSlots?.used) < 0) e.push(`emplacements de pacte enregistrés négatifs (${s.pactSlots.used})`);
  for (const [id, x] of Object.entries(s.resources || {})) if (Number(x?.used) < 0) e.push(`ressource ${id} dépensée négative (${x.used})`);
  const nan = pasNombres(dv);
  if (nan.length) e.push(`valeurs calculées qui ne sont pas des nombres : ${nan.slice(0, 3).join(', ')}`);
  return { e, dv };
}

/** Enregistrer comme le serveur (schéma de la fiche, texte JSON) puis relire. Lève si le schéma refuse la fiche. */
export function sauverRelire(s, avant) {
  return JSON.parse(JSON.stringify(fichePrete(s, avant ? { avant } : {}) ?? {}));
}

/**
 * Propriétés pour une graine : une fiche au hasard, `gestes` gestes au hasard. Rend { recette, gestes, refus, problemes }
 * (chaque problème : { regle, message, graine, etape, action, args }).
 * @param {number} graine @param {any} d données (donnees()) @param {{ gestes?: number, rulesets?: string[], actions?: Set<string> }} [o]
 */
export function proprietes(graine, d, { gestes = 25, rulesets, actions } = {}) {
  const problemes = [];
  const pb = (regle, message, extra = {}) => problemes.push({ regle, message, graine, ...extra });
  let f;
  try { f = ficheAuHasard(graine, d, rulesets ? { rulesets } : {}); } catch (e) {
    pb('generateur', `fiche au hasard impossible : ${e?.name} ${e?.message}`, { pile: String(e?.stack || '').split('\n').slice(1, 3).join(' | ') });
    return { recette: null, gestes: 0, refus: 0, problemes };
  }
  const { r, ref } = f;
  const opts = (lang, k) => ({ lang, now: AT, rng: des(graine * 1009 + k), ...(ref ? { ref } : {}) });
  // l'état de départ, enregistré comme le serveur
  let s;
  try { s = sauverRelire(f.sheet); } catch (e) { pb('sauvegarde', `fiche créée refusée par le schéma : ${e?.message}`, { etape: 0 }); return { recette: f.recette, gestes: 0, refus: 0, problemes }; }
  {
    const { e } = invariantsEtat(s);
    for (const m of e) pb('invariant', m, { etape: 0 });
  }
  let faits = 0, refus = 0;
  const vus = new Set();
  for (let k = 1; k <= gestes; k++) {
    const action = un(r, NOMS_GESTES);
    const args = GESTES[action](r, s);
    const ctx = { etape: k, action, args };
    const texte = JSON.stringify(s);
    let fr = null, en = null, efr = null, een = null;
    try { fr = R.apply(s, action, args, opts('fr', k)); } catch (e) { efr = e; }
    if (JSON.stringify(s) !== texte) pb('entree', 'apply a modifié la fiche reçue', ctx);
    try { en = R.apply(s, action, args, opts('en', k)); } catch (e) { een = e; }
    const nonRegle = [efr, een].find((e) => e && e.name !== 'RuleError');
    if (nonRegle) { pb('exception', `${nonRegle.name} : ${nonRegle.message}`, { ...ctx, pile: String(nonRegle.stack || '').split('\n').slice(1, 3).join(' | ') }); break; }
    if (!!efr !== !!een) { pb('langues', `refusé dans une seule langue (${efr ? 'français' : 'anglais'} : ${(efr || een).code || (efr || een).message})`, ctx); }
    if (efr || een) { refus++; if (efr && een && efr.code !== een.code) pb('langues', `codes de refus différents (${efr.code} / ${een.code})`, ctx); continue; }
    // mêmes nombres dans les deux langues : la fiche, puis les valeurs calculées
    const ec = ecartNombres(nombres(fr.sheet), nombres(en.sheet));
    if (ec && !vus.has(`langues:${action}`)) { vus.add(`langues:${action}`); pb('langues', `nombres différents en français et en anglais : ${ec}`, ctx); }
    // enregistrer puis relire
    let apres;
    try { apres = sauverRelire(fr.sheet, s); } catch (e) { pb('sauvegarde', `schéma de la fiche : ${e?.message}`, ctx); break; }
    const { e: inv, dv } = invariantsEtat(apres);
    for (const m of inv) if (!vus.has(`inv:${m.replace(/[\d-]+/g, '#')}`)) { vus.add(`inv:${m.replace(/[\d-]+/g, '#')}`); pb('invariant', m, ctx); }
    const relu = JSON.parse(JSON.stringify(apres));
    if (!egal(relu, apres)) pb('sauvegarde', 'la fiche relue diffère de la fiche enregistrée', ctx);
    else if (!egal(R.derive(R.normalizeSheet(relu)), R.derive(R.normalizeSheet(fr.sheet)))) {
      const ecd = ecartNombres(nombres(R.derive(R.normalizeSheet(relu))), nombres(dv));
      if (ecd && !vus.has(`relire:${action}`)) { vus.add(`relire:${action}`); pb('sauvegarde', `valeurs calculées différentes après relecture : ${ecd}`, ctx); }
    }
    // annuler rend l'état exact (BK4) : changements notés (passés par le texte JSON, comme au journal), rejoués, défaits
    const ops = JSON.parse(JSON.stringify(diffFiche(s, apres)));
    if (!egal(appliquer(s, ops), apres)) pb('annuler', 'rejouer les changements notés ne redonne pas la fiche d’après', ctx);
    if (!egal(defaire(apres, ops), s)) pb('annuler', 'défaire les changements notés ne redonne pas la fiche d’avant', ctx);
    faits++;
    actions?.add(action);
    s = apres;
  }
  return { recette: f.recette, gestes: faits, refus, problemes };
}
