/* Chantier F (2.0) « Soirée » : « Mon tour » sans IA (R10, vision A4), options d'attaque (R11), effets en cours (R16),
   bilan de combat (R15), gestes du MJ (« Lancez l'initiative », pause) et entrée d'un personnage dans le combat.
   Fichier « _ » : pas une vue. Utilisé par combat.js (carte « Mon personnage »), dashboard.js (mode Soirée) et
   _soiree.js (bandeaux). Toute écriture sur une fiche passe par act() de _espace.js (moteur, toast, annulation,
   propositions du moteur en boutons par le gestionnaire commun du chantier G1) : rien n'est appliqué en silence
   quand le SRD dit « can ». Seuls automatismes : le début de mon tour (SRD 5.2.1 p. 10 : la réaction revient au début
   de son tour ; les durées des effets en rounds avancent), et le suivi du combat sur la fiche (combatStart à
   l'inscription), qui n'applique aucune règle de jeu par lui-même. */
import * as S from './_soiree.js';
import * as E from './_espace.js';
import { act, rollDice } from './_espace.js';
import { TURN_ACTIONS, turnFlags, turnFeatures, turnReminders, hasHealingPotion, combatBilan, defeatedXp, roundsOf, EFFECT_SUGGESTIONS, myCombatant, currentTurn, turnKey } from './_soiree-logic.js';
import { usePhrases, sayButtons } from './_dire.js';
import { useData, loadJson } from './_outils.js';
import { localize } from '../../../shared/phrases.js';
import { derive } from '../../../shared/rules/character.js';
import { roll } from '../../../shared/rules/dice.js';
import { ACTIONS_COMBAT, CONDITIONS } from '../../../shared/i18n-terms.js';
import { registerGlobalActions } from '../core/actions.js';
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { t, th, term, termText, has } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, ls } from '../core/util.js';
import { toast, sheet, announce, confirm } from '../core/dom.js';
import { physicalDice, askGiven } from './_soiree-des.js';
import { afterRoll } from './_des-fx.js';
import { dist } from '../core/units.js';
import { durationText } from './_perso-logic.js'; // lecture seule (chantier R2) : durée d'un sort en français
import { soirHooks } from './_soiree.js';
import { srdRef, peekName, condRule, ruleOf } from './_peek.js';
import { savedRollsHtml } from './_jets-enreg.js'; // jets enregistrés (2.3, J6)
import { creaturesTurnHtml, wildShapeArgs } from './_creatures.js'; // créatures du personnage (2.5, J3)
import { followersTurnHtml } from './_suivants.js'; // suivants confiés par le MJ (2.9, M12)

const signA = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const actionTerm = (id) => ACTIONS_COMBAT.find((a) => a.id === id) || { en: id, fr: id };
const charsKey = (ctx) => ctx.path('/characters');
/** Personnage (fiche complète, à moi) à jour dans le cache. */
export const freshChar = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id && x.mine && x.sheet) || null;
const safeDerive = (sheet) => { try { return derive(sheet); } catch (e) { return null; } };
/** Nom d'un état (id SRD) dans le style du joueur. */
const condName = (id) => { const c = CONDITIONS.find((x) => x.id === (id?.id || id)); return c ? termText(c.en, c.fr) : String(id?.id || id || ''); };

// ------------------------------------------------------------ phrases à dire
/** Phrase d'une aptitude (shared/phrases.js : socle commun, puis phrases de la fiche). */
/** Genres cherchés pour l'aperçu d'une action bonus ou d'une réaction de « Mon tour » (aptitude, don, sort, objet…). */
const FEAT_KINDS = ['aptitude', 'action', 'don', 'sort', 'objet', 'equipement', 'glossaire'];
const FEATURE_PHRASE = { 'cunning action': 'k-cunning', 'uncanny dodge': 'k-uncanny', 'flurry of blows': 'k-flurry', 'patient defense': 'k-patient', 'step of the wind': 'k-step', 'deflect attacks': 'k-deflect', 'deflect attacks: redirect': 'k-redirect', 'second wind': 'k-secondwind', 'action surge': 'k-surge', rage: 'k-rage', 'reckless attack': 'k-reckless', 'bardic inspiration': 'k-inspi', 'lay on hands': 'k-loh', 'wild shape': 'k-wildshape', 'adrenaline rush': 't-adrenaline', 'relentless endurance': 't-relentless', 'martial arts: bonus unarmed strike': 'k-ma', 'slow fall': 'k-slowfall', 'steady aim': 'k-steady', 'breath weapon': 't-breath', 'stunning strike': 'k-stun', 'uncanny metabolism': 'k-metabolism' };
function phraseFor(ph, key) {
  if (!key) return null;
  return (ph.mine || []).find((p) => p.id === key) || (ph.common || []).find((p) => p.id === key) || null;
}
function featurePhrase(ph, it) {
  if (it.phrase) return phraseFor(ph, it.phrase);
  const k = FEATURE_PHRASE[String(it.en || '').toLowerCase().replace(/[’]/g, "'")];
  return phraseFor(ph, k) || (ph.mine || []).find((p) => (p.sit?.en || '').toLowerCase() === String(it.en || '').toLowerCase()) || null;
}
/** Bloc « à dire » : phrase anglaise, traduction (français), Écouter et Copier. */
function sayHtml(ctx, p) {
  if (!p) return '';
  const l = localize(p, ctx.lang);
  return `<div class="sv-say" data-key="sv-say-${esc(p.id)}" aria-live="polite"><span class="grow"><small class="muted">${th('soir.turn.say')}</small><br><b lang="en">${esc(l.say)}</b>${l.tr ? `<br><span class="small muted" lang="fr">${esc(l.tr)}</span>` : ''}</span>${sayButtons(ctx, l.say)}</div>`;
}

// ------------------------------------------------------------ « Mon tour »
/**
 * Carte « Mon tour » d'un personnage. o : { combat (vue du combat partagé), compact (mode Soirée), key }.
 * Cases Déplacement / Action / Action bonus / Réaction (indicateurs du moteur), actions du SRD avec leur nom français,
 * aptitudes de la fiche, rappels, phrase à dire, « Fin de mon tour ».
 */
export function myTurnHtml(ctx, char, { combat = null, key = 'sv-turn', inMe = false } = {}) {
  if (!char?.sheet) return '';
  const d = safeDerive(char.sheet);
  if (!d) return '';
  const me = combat ? myCombatant(combat, ctx.me?.id, char.id) : null;
  const inCombat = !!me || !!char.sheet.combat?.active;
  const myTurn = !!(combat && me && combat.turnId === me.id);
  const f = turnFlags(char.sheet);
  const ph = usePhrases(ctx, char);
  const feats = turnFeatures(d, ph.features, { potion: hasHealingPotion(char.sheet) });
  const rem = turnReminders(d, { flags: f, feats, myTurn, inCombat });
  const cid = esc(char.id);
  // hors de mon tour : Déplacement, Action et Action bonus attendent mon prochain tour (la réaction, elle, reste suivie)
  const live = !inCombat || myTurn;
  const done = (k) => inCombat && myTurn && f[k];
  const box = (k, label, detail, body) => `<div class="sv-row sv-row-${k}${done(k) ? ' on' : ''}" data-key="sv-${k}">
      <button type="button" class="sv-box" data-a="sv-box" data-char="${cid}" data-k="${k}" aria-pressed="${!!done(k) || (k === 'reaction' && inCombat && f.reaction)}"${inCombat && (live || k === 'reaction') ? '' : ' disabled'} aria-label="${esc(t('soir.turn.boxLabel', { what: label }))}">${icon('check')}</button>
      <div class="grow"><div class="sv-row-h"><b>${label}</b>${detail ? ` <span class="sv-detail">${detail}</span>` : ''}</div>${body || ''}</div></div>`;
  // Déplacement : vitesse de la fiche (et Dash : encore autant ce tour, SRD p. 15)
  const speed = Number(d.speed) || 0;
  const dash = f.acts.includes('dash') && myTurn;
  const zero = (d.speedZero || []).length;
  // J-08 / J-34 : vitesses dans l'unité du compte (comme sur la fiche)
  const moveDetail = zero ? `<b class="num">${esc(dist(0))}</b> · ${esc(d.speedZero.map(condName).join(', '))}` : `<b class="num">${esc(dist(speed))}</b>${dash ? ` + <b class="num">${esc(dist(speed))}</b> (${term('Dash', 'Pointe', { bold: false })})` : ''}${Object.entries(d.speeds || {}).filter(([, v]) => v).map(([k, v]) => ` · ${esc(has('soir.turn.speed.' + k) ? t('soir.turn.speed.' + k) : k)} ${esc(dist(Number(v) || 0))}`).join('')}`;
  // Action : les 12 actions du SRD
  const chosen = new Set(f.acts);
  const say = ctx.ui.svSay && ctx.ui.svSay.char === char.id ? ctx.ui.svSay : null;
  // place à l'écran (téléphone) : en combat, hors de mon tour, les listes se replient (« Préparer mon tour ») ; pendant
  // mon tour, une action choisie (ou l'action bonus prise) replie les autres (« Changer »)
  const tk = combat ? `${combat.id}:${combat.round}:${combat.turnId}` : 'x';
  const planning = !!combat && ctx.ui.svPlan === combat.id;
  const folded = (k) => inCombat && (myTurn ? !!f[k] && ctx.ui['svAll_' + k] !== tk : !planning);
  const more = (k, label) => `<button type="button" class="chip ghost sv-more" data-a="sv-more" data-k="${k}" data-tk="${esc(tk)}" data-plan="${esc(combat?.id || '')}">${icon(myTurn ? 'edit' : 'more')}<span>${label}</span></button>`;
  const actList = folded('action') ? TURN_ACTIONS.filter((a) => myTurn && chosen.has(a)) : TURN_ACTIONS;
  const acts = `<div class="chips sv-acts" role="group" aria-label="${th('soir.turn.actions')}">${actList.map((a) => {
    const x = actionTerm(a);
    const on = inCombat && myTurn && chosen.has(a);
    return `<button type="button" class="chip sv-act${on ? ' on' : ''}${say?.id === 'act:' + a ? ' sel' : ''}" data-a="sv-act" data-char="${cid}" data-id="${a}" aria-pressed="${on}"${peekName(ctx, [x.en], ['action', 'glossaire'])}>${term(x.en, x.fr, { bold: false })}</button>`;
  }).join('')}${folded('action') ? more('action', t(myTurn ? 'soir.turn.change' : 'soir.turn.plan')) : ''}</div>${d.attacksPerAction > 1 ? `<p class="hint">${th('soir.turn.extraAttack', { n: d.attacksPerAction })}</p>` : ''}`;
  const featChip = (slot, it) => {
    const usesLeft = it.uses && it.res ? `${it.uses.value}/${it.uses.max}` : '';
    const empty = it.uses && it.res && Number(it.uses.value) < (Number(it.cost) || 1);
    return `<button type="button" class="chip sv-feat${say?.id === 'f:' + it.key ? ' sel' : ''}" data-a="sv-feat" data-char="${cid}" data-slot="${slot}" data-key2="${esc(it.key)}"${empty ? ' aria-disabled="true"' : ''}${peekName(ctx, [it.en, it.fr], FEAT_KINDS)}>${term(it.en, it.fr || it.en, { bold: false })}${usesLeft ? ` <span class="num sv-uses">${esc(usesLeft)}</span>` : ''}${it.feature ? `<span class="sr"> — ${th('soir.turn.oneGesture')}</span>` : ''}</button>`;
  };
  const bonusList = folded('bonus') ? [] : feats.bonus;
  const bonus = feats.bonus.length ? `<div class="chips sv-feats tb-ba" role="group" aria-label="${esc(termText('Bonus Action', 'Action bonus'))}">${bonusList.map((it) => featChip('bonus', it)).join('')}${folded('bonus') ? `${myTurn ? '' : `<span class="sr">${esc(feats.bonus.map((x) => x.en).join(', '))}</span>`}${more('bonus', t(myTurn ? 'soir.turn.seeAll' : 'soir.turn.plan'))}` : ''}</div>` : `<p class="muted small">${th('soir.turn.noBonus')}</p>`;
  const reaction = `<div class="chips sv-feats" role="group" aria-label="${esc(termText('Reaction', 'Réaction'))}">${feats.reaction.map((it) => featChip('reaction', it)).join('')}</div>`;
  const cunning = !folded('bonus') && feats.bonus.some((x) => /^cunning action$/i.test(x.en)) ? `<p class="hint tb-cunning">${th('table.me.cunningHint')} ${term('Dash', 'Pointe')}, ${term('Disengage', 'Désengagement')}, ${term('Hide', 'Furtivité')}</p>` : '';
  // phrase choisie (dernier toucher)
  let sayP = null;
  if (say) {
    if (say.id.startsWith('act:')) { const a = say.id.slice(4); sayP = (a === 'dash' ? phraseFor(ph, 's-dash') : null) || phraseFor(ph, 'c-' + a); }
    else if (say.id.startsWith('f:')) { const it = [...feats.bonus, ...feats.reaction].find((x) => x.key === say.id.slice(2)); sayP = it ? featurePhrase(ph, it) : null; }
  }
  const status = !inCombat ? `<span class="pill line">${th('soir.turn.outside')}</span>` : myTurn ? `<span class="pill brand">${icon('hourglassTurn')}${th('soir.turn.yours')}</span>` : `<span class="pill line">${th('soir.turn.waiting')}</span>`;
  const remHtml = rem.length ? `<ul class="sv-rems" aria-label="${th('soir.turn.reminders')}">${rem.map((r) => `<li class="sv-rem ${r.tone ? 'tone-' + r.tone : ''}" data-key="rem-${esc(r.id)}${r.vars?.cond ? '-' + esc(r.vars.cond.id) : ''}">${remText(ctx, r)}</li>`).join('')}</ul>` : '';
  const end = myTurn ? `<div class="row end sv-endrow"><button type="button" class="btn primary lg" data-a="tb-end">${icon('check')}<span>${th('soiree.turn.end')}</span></button></div>` : '';
  const head = `<div class="card-h"><h2 id="${esc(key)}-h">${icon('hourglassTurn')}<span>${th('soir.turn.title')}</span></h2>${status}</div>`;
  const inner = `${remHtml}
    ${box('move', esc(termText('Movement', 'Déplacement')), moveDetail)}
    ${box('action', esc(termText('Action', 'Action')), '', acts)}
    ${box('bonus', esc(termText('Bonus Action', 'Action bonus')), myTurn && f.bonus ? `<span class="pill line">${th('soir.turn.used')}</span>` : '', bonus + cunning)}
    ${box('reaction', esc(termText('Reaction', 'Réaction')), inCombat && f.reaction ? `<span class="pill warn">${th('soir.turn.reactionUsed')}</span>` : '', reaction)}
    ${sayHtml(ctx, sayP)}
    ${savedRollsHtml(ctx, char, { compact: true, key: `${key}-sr` })}
    ${creaturesTurnHtml(ctx, char, combat, { key: `${key}-cr` })}
    ${followersTurnHtml(ctx, combat, { key: `${key}-fl` })}
    ${!inCombat ? `<p class="hint">${th('soir.turn.outsideHint')}</p>` : !myTurn ? `<p class="hint">${th('soir.turn.waitHint')}</p>` : ''}
    ${end}`;
  if (inMe) return `<div class="tb-sec sv-turn sv-in${myTurn ? ' sv-mine' : ''}" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h">${head.replace('<div class="card-h">', '<div class="card-h sv-sub">').replace('<h2 ', '<h3 class="so-h3" ').replace('</h2>', '</h3>')}${inner}</div>`;
  // hors combat (mode Soirée) : repliée, c'est un aide-mémoire (« que puis-je faire ? »)
  if (!inCombat) return `<details class="card sv-turn sv-out" data-key="${esc(key)}"${ctx.ui.svTurnOpen ? ' open' : ''}><summary data-a="sv-turn-open" aria-labelledby="${esc(key)}-h">${head}<span class="hint sv-outhint">${th('soir.turn.outsideSum')}</span></summary>${inner}</details>`;
  return `<section class="card sv-turn${myTurn ? ' sv-mine' : ''}" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h">${head}${inner}</section>`;
}

/** Texte d'un rappel. */
function remText(ctx, r) {
  const v = r.vars || {};
  const names = (list) => esc(list.map((x) => termText(x.en, x.fr || x.en)).join(', '));
  switch (r.id) {
    case 'bonus': return `${icon('bolt')}${th('soir.rem.bonus', { list: '' })}${names(v.list)}`;
    case 'reaction': return `${icon('shield')}${th('soir.rem.reaction', { list: '' })}${names(v.list)}`;
    case 'shortRest': return `${icon('clock')}${th('soir.rem.shortRest', { list: '' })}${esc(v.list.map((x) => `${termText(x.en || x.nameEn || x.name, x.fr || x.name)} ${x.max - (x.used || 0)}/${x.max}`).join(', '))}`;
    case 'bloodied': return `${icon('heart')}${term('Bloodied', 'En péril')} · ${th('soir.rem.hp', { cur: v.cur, max: v.max })}`;
    case 'down': return `${icon('skull')}${th('soir.rem.down')}`;
    case 'speedZero': return `${icon('boot')}${th('soir.rem.speedZero', { why: '' })}${esc((v.why || []).map(condName).join(', '))}`;
    case 'concentration': { const sp = ruleOf(ctx, [v.spell], ['sort']); return `${icon('focus')}${esc(termText('Concentration', 'Concentration'))}${ctx.lang === 'en' ? ': ' : ' : '}${sp ? srdRef(ctx, sp.kind, sp.id, esc(v.spell), { link: false }) : esc(v.spell)}`; }
    case 'cond': {
      const c = CONDITIONS.find((x) => x.id === v.cond.id);
      const cr = condRule(ctx, v.cond);
      const word = esc(termText(v.cond.en || c?.en || v.cond.id, v.cond.fr || c?.fr || v.cond.id));
      return `${icon('flame')}<b>${cr ? srdRef(ctx, cr.kind, cr.id, word, { link: false }) : word}</b>${c ? ` — <span lang="${ctx.lang === 'en' ? 'en' : 'fr'}">${esc(c.brief[ctx.lang === 'en' ? 'en' : 'fr'])}</span>` : ''}`;
    }
    default: return '';
  }
}

// ------------------------------------------------------------ suivi du combat sur la fiche
const resKey = (charId) => `gdg.soir.res.${charId}`;
/** Instantané des ressources au début du combat (pour le bilan : ressources dépensées). */
function snapshotResources(char) {
  const d = safeDerive(char.sheet);
  if (!d) return;
  ls.set(resKey(char.id), { at: new Date().toISOString(), used: Object.fromEntries((d.resources || []).map((r) => [r.id, Number(r.used) || 0])) });
}
/** Le combat est-il suivi sur la fiche ? Sinon on le commence (initiative), sans autre effet de règle. */
const starting = new Map(); // un seul combatStart à la fois par personnage (inscription et début de tour peuvent se croiser)
export async function ensureSheetCombat(ctx, char, init = null) {
  const c = freshChar(ctx, char.id) || char;
  if (c.sheet?.combat?.active) return c;
  if (!starting.has(char.id)) {
    snapshotResources(c);
    starting.set(char.id, act(ctx, c, 'combatStart', init == null ? {} : { init }, { quiet: true }).finally(() => starting.delete(char.id)));
  }
  await starting.get(char.id);
  return freshChar(ctx, char.id) || c;
}

/**
 * Jet d'initiative d'un personnage : avantage et désavantage de la fiche (moteur), dés physiques si le joueur les lance
 * (« J'ai lancé : __ », given) ou valeur naturelle déjà saisie (o.given). Enregistré et visible du groupe (l'ordre est public).
 * Renvoie le résultat ({ total, nat… }) ou null (saisie annulée).
 */
export async function rollInitiative(ctx, char, { given, luck: luckOk = true } = {}) {
  let d = null; try { d = derive(char.sheet); } catch (e) { d = null; }
  const mod = d ? d.init - d.d20malus : 0;
  const expr = `1d20${mod >= 0 ? '+' : ''}${mod}`;
  const m = char?.sheet ? E.d20Mods(char.sheet, 'init') : { adv: false, dis: false };
  let g = given;
  if (!g && physicalDice(ctx)) {
    const r = await askGiven(ctx, { expr, label: t('soiree.combat.initLabel'), adv: !!m.adv, dis: !!m.dis, kind: 'init' });
    if (r === null) return null;
    g = r?.given;
  }
  const luck = luckOk && !!d?.luck;
  try {
    const res = await ctx.api.post(ctx.path('/dice'), { expr, label: t('soiree.combat.initLabel'), visibility: 'group', characterId: char.id, luck, adv: !!m.adv, dis: !!m.dis, kind: 'init', nature: 'init', ...(g ? { given: g } : {}) }, { queue: false });
    ctx.store.invalidate(ctx.path('/dice'));
    // un 1 saisi avec la Chance halfeline : relance proposée, pas imposée (QA J-30)
    if ((res.result?.offers || []).includes('luck-reroll') && await E.offerLuck(ctx)) return rollInitiative(ctx, char, { luck: false });
    afterRoll(ctx, { ...res.result, id: res.id, label: t('soiree.combat.initLabel') }, { look: res.look, nature: 'init' });
    return res.result;
  } catch (e) {
    if (!e.offline) throw e;
    const r = roll(expr, { luck, lang: ctx.lang, adv: !!m.adv, dis: !!m.dis, kind: 'init', ...(g ? { given: g } : {}) });
    afterRoll(ctx, { ...r, label: t('soiree.combat.initLabel') }, { nature: 'init' });
    return r;
  }
}
/** Inscrit mon personnage dans le combat partagé avec son initiative, puis suit le combat sur sa fiche. */
export async function joinCombat(ctx, char, init) {
  const res = await S.combatOp(ctx, 'join', { characterId: char.id, init });
  ctx.toast(ctx.t('soiree.combat.joined', { name: char.name, n: init }), { type: 'ok' });
  ctx.play('ok');
  try { await ensureSheetCombat(ctx, char, init); } catch (e) { /* le combat partagé compte d'abord */ }
  return res;
}

/**
 * Début de mon tour (appelé une fois par tour, depuis le bandeau « C'est à toi ») : SRD 5.2.1 p. 10, la réaction
 * revient au début de son tour ; les durées des effets en rounds avancent (combatRound du moteur). Rien au premier tour
 * (le combat vient d'être suivi sur la fiche). Idempotent entre appareils : le round de la fiche suit celui du combat.
 */
const START_KEY = 'gdg.soir.turnStart';
export async function startOfTurn(ctx, combat, cur) {
  const char = freshChar(ctx, cur?.characterId);
  if (!char || ctx.role === 'guest') return;
  const key = turnKey(combat.id, combat.round, cur.id);
  if (ls.get(START_KEY + '.' + char.id) === key) return;
  ls.set(START_KEY + '.' + char.id, key);
  if (!char.sheet.combat?.active) { await ensureSheetCombat(ctx, char, cur.init ?? null); return; }
  if ((Number(char.sheet.combat.round) || 1) >= (Number(combat.round) || 1)) return;
  await act(ctx, char, 'combatRound', {}, { quiet: true });
}
soirHooks.turnStart = (ctx, combat, cur) => { startOfTurn(ctx, combat, cur).catch(() => {}); };

// ------------------------------------------------------------ effets en cours (R16)
/** Effets de la fiche avec leur durée en rounds, « Fin » ; ajout avec des suggestions du SRD. */
export function effectsHtml(ctx, char, { key = 'sv-fx' } = {}) {
  const d = char?.sheet ? safeDerive(char.sheet) : null;
  if (!d) return '';
  const list = d.effects || [];
  const cid = esc(char.id);
  return `<div class="tb-sec sv-fx" data-key="${esc(key)}"><h3 class="so-h3">${icon('spark')}${th('soir.fx.title')}</h3>
    ${list.length ? `<ul class="list sv-fxl">${list.map((ef) => `<li data-key="fx-${esc(ef.id)}"><span class="grow"><b>${esc(ctx.lang === 'en' ? ef.nameEn || ef.name : ef.name)}</b>${ef.rounds ? ` <span class="pill line num">${th('soir.fx.rounds', { n: ef.rounds })}</span>` : ` <span class="pill line">${th('soir.fx.noDuration')}</span>`}${ef.note ? `<br><span class="small muted">${esc(ef.note)}</span>` : ''}</span>
      <button type="button" class="btn sm ghost" data-a="sv-fx-end" data-char="${cid}" data-id="${esc(ef.id)}" aria-label="${th('soir.fx.endOf', { name: ef.name })}">${icon('x')}<span>${th('soir.fx.end')}</span></button></li>`).join('')}</ul>` : `<p class="muted small">${th('soir.fx.none')}</p>`}
    <button type="button" class="btn sm" data-a="sv-fx-add" data-char="${cid}">${icon('plus')}<span>${th('soir.fx.add')}</span></button>
    <p class="hint">${th('soir.fx.hint')}</p></div>`;
}
async function effectSheet(ctx, char) {
  const q = useData(ctx, 'srd-sorts.json');
  let spells = q.data;
  if (!spells) { try { spells = await ctx.store.fetch('data:/data/srd-sorts.json', { loader: () => loadJson('/data/srd-sorts.json') }); } catch (e) { spells = []; } }
  const sugg = EFFECT_SUGGESTIONS.map((id) => (spells || []).find((x) => x.id === id)).filter(Boolean);
  const s = sheet({
    title: `${icon('spark')} ${th('soir.fx.add')}`,
    body: `<p class="hint">${th('soir.fx.suggHint')}</p><div class="chips sv-sugg">${sugg.map((x) => `<button type="button" class="chip" data-sugg="${esc(x.id)}">${term(x.n, x.fr || x.n, { bold: false })} <span class="small muted">${esc(t('soir.fx.rounds', { n: roundsOf(x.dur) }))}</span></button>`).join('')}</div>
      <form class="form" data-fx-form><div class="field full"><label for="sv-fx-name">${th('soir.fx.name')}</label><input id="sv-fx-name" name="name" type="text" maxlength="60" required></div>
      <div class="field"><label for="sv-fx-rounds">${th('soir.fx.duration')}</label><input id="sv-fx-rounds" name="rounds" type="number" inputmode="numeric" min="0" max="6000"><small class="hint">${th('soir.fx.durationHint')}</small></div>
      <div class="field full"><label for="sv-fx-note">${th('soir.fx.note')}</label><input id="sv-fx-note" name="note" type="text" maxlength="200"></div><button type="submit" hidden></button></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-save>${icon('plus')}<span>${th('soir.fx.addGo')}</span></button>`,
  });
  const f = s.el.querySelector('[data-fx-form]');
  s.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sugg]');
    if (!b) return;
    const x = sugg.find((y) => y.id === b.dataset.sugg);
    f.name.value = termText(x.n, x.fr || x.n);
    f.rounds.value = roundsOf(x.dur) || '';
    // J-34 : la concentration est celle du lanceur (pas de la cible), durée dans la langue de l'interface
    f.note.value = [x.conc ? t('q1.fx.casterConc', { conc: termText('Concentration', 'Concentration') }) : '', durationText(x.dur, ctx.lang)].filter(Boolean).join(' · ');
    f.rounds.focus();
  });
  const save = async (e) => {
    e?.preventDefault();
    const name = f.name.value.trim();
    if (!name) { f.name.focus(); return; }
    s.close(true);
    await act(ctx, freshChar(ctx, char.id) || char, 'effectAdd', { name, rounds: f.rounds.value === '' ? 0 : Math.max(0, Math.trunc(Number(f.rounds.value))), note: f.note.value.trim() });
  };
  f.addEventListener('submit', save);
  s.el.querySelector('[data-save]').onclick = save;
}

// ------------------------------------------------------------ options d'attaque (R11)
/** Options d'attaque d'une arme : Savage Attacker (une fois par tour), attaque supplémentaire Light (Nick). */
export function attackOptionsHtml(ctx, char, d, w, i) {
  const out = [];
  const f = turnFlags(char.sheet);
  const cid = esc(char.id);
  if ((w.options || []).includes('savage-attacker')) {
    const on = !!ctx.ui.svSavage && !f.savage;
    out.push(`<button type="button" class="chip sv-opt${on ? ' on' : ''}" data-a="sv-savage" aria-pressed="${on}"${f.savage ? ' disabled' : ''} title="${esc(t('soir.opt.savageHint'))}">${icon('d20')}<span>${term('Savage Attacker', 'Sauvagerie martiale', { bold: false })}${f.savage ? ` · ${th('soir.opt.usedTurn')}` : ''}</span></button>`);
  }
  if ((w.options || []).includes('light-extra') && w.dmgOffhand) {
    const nick = w.masteryActive && /^nick$/i.test(String(w.mastery || ''));
    out.push(`<button type="button" class="chip sv-opt" data-a="sv-light" data-char="${cid}" data-i="${i}"${f.extra ? ' disabled' : ''}>${icon('sword')}<span>${th('soir.opt.light', { dmg: w.dmgOffhand })}${nick ? ` · ${term('Nick', 'Coup double', { bold: false })}` : ''}</span></button>`);
  }
  return out.length ? `<span class="sv-opts">${out.join('')}</span>` : '';
}

/** Dégâts avec Savage Attacker : deux jets des dés de l'arme, le meilleur est proposé (« use either roll », p. 87). */
export async function savageDamage(ctx, char, expr, label, o = {}) {
  const a = await rollDice(ctx, expr, `${label} · ${termText('Savage Attacker', 'Sauvagerie martiale')} 1`, { characterId: char.id, ...o });
  if (!a) return null;
  const b = await rollDice(ctx, expr, `${label} · ${termText('Savage Attacker', 'Sauvagerie martiale')} 2`, { characterId: char.id, ...o });
  if (!b) return a;
  const best = b.total > a.total ? b : a;
  await act(ctx, freshChar(ctx, char.id) || char, 'combatFlag', { key: 'savage', on: true }, { silent: true }).catch(() => null);
  return { ...best, label: `${label} · ${termText('Savage Attacker', 'Sauvagerie martiale')}`, detail: t('soir.opt.savageBoth', { a: a.total, b: b.total, keep: best.total }), savage: [a.total, b.total] };
}

// ------------------------------------------------------------ bilan de combat (R15)
/** Carte « Le combat est terminé » (joueur) : son bilan en un geste quand la fiche suit encore un combat. */
export function bilanPromptHtml(ctx, char) {
  if (!char?.sheet?.combat?.active) return '';
  return `<section class="card sv-bilanq" data-key="sv-bilanq" aria-labelledby="sv-bq-h"><div class="card-h"><h2 id="sv-bq-h">${icon('flag')}<span>${th('soir.bilan.ended')}</span></h2></div>
    <p>${th('soir.bilan.endedText', { name: char.name })}</p><div class="row"><button type="button" class="btn primary" data-a="sv-bilan" data-char="${esc(char.id)}">${icon('scroll')}<span>${th('soir.bilan.mine')}</span></button></div></section>`;
}
function bilanBody(ctx, char, b, shots) {
  const line = (k, v) => `<li><span class="t">${k}</span><b class="num">${v}</b></li>`;
  const acts = b.acts.length ? b.acts.map((a) => `${termText(actionTerm(a.id).en, actionTerm(a.id).fr)} ×${a.n}`).join(', ') : '—';
  const spent = b.spent.length ? b.spent.map((r) => `${termText(r.en, r.fr)} −${r.n}`).join(', ') : t('soir.bilan.noneSpent');
  const recov = Object.entries(shots || {}).filter(([, n]) => n > 1).map(([id, n]) => {
    const it = (char.sheet.inventory || []).find((x) => x.id === id);
    return it ? `<button type="button" class="btn sm" data-a="sv-recover" data-char="${esc(char.id)}" data-id="${esc(id)}" data-n="${Math.floor(n / 2)}">${icon('plus')}<span>${th('soir.bilan.recover', { n: Math.floor(n / 2), name: it.name })}</span></button>` : '';
  }).join('');
  return `<ul class="list sv-bilan">
    ${line(th('soir.bilan.rounds'), b.rounds)}${line(th('soir.bilan.turns'), b.turns)}
    ${line(th('soir.bilan.taken'), b.taken)}${line(th('soir.bilan.healed'), b.healed)}
    ${b.hpStart != null ? line(th('soir.bilan.hp'), `${b.hpStart} → ${b.hpEnd}`) : ''}
    ${line(esc(termText('Actions', 'Actions')), esc(acts))}
    ${line(esc(termText('Bonus Action', 'Action bonus')), b.bonus)}${line(esc(termText('Reaction', 'Réaction')), b.reaction)}
    ${line(th('soir.bilan.spent'), esc(spent))}
    ${line(th('soir.bilan.rolls'), b.rolls)}${line(th('soir.bilan.nat'), `${b.nat20} × 20 · ${b.nat1} × 1`)}
    ${b.shots ? line(th('soir.bilan.shots'), b.shots) : ''}
  </ul>${recov ? `<div class="row">${recov}</div><p class="hint">${th('soir.bilan.recoverHint')}</p>` : ''}
  ${!b.spent.length && b.turns >= 3 ? `<p class="banner">${icon('clock')}<span>${th('soir.bilan.tip')}</span></p>` : ''}`;
}
/** Termine le suivi du combat sur la fiche (moteur : combatEnd, sans récupérer les munitions d'office) et montre le bilan. */
export async function openBilan(ctx, charId) {
  const char = freshChar(ctx, charId);
  if (!char) return;
  const shots = { ...(char.sheet.combat?.shots || {}) };
  if (char.sheet.combat?.active) {
    // « After a fight, you can spend 1 minute to recover half » (Ammunition, p. 89) : proposé dans le bilan, pas appliqué
    const res = await act(ctx, char, 'combatEnd', { recover: false }, { quiet: true });
    if (!res) return;
  }
  const after = freshChar(ctx, charId) || char;
  const last = after.sheet.combat?.last;
  if (!last) return;
  let rolls = [];
  try { rolls = (await api.get(ctx.path('/dice?limit=100&mine=1')))?.items || []; } catch (e) { rolls = []; }
  const snap = ls.get(resKey(charId), null);
  const d = safeDerive(after.sheet);
  const b = combatBilan(last, { resStart: snap?.used || null, resources: d?.resources || [], rolls });
  const offers = typeof E.offersHtml === 'function' ? E.offersHtml(ctx, after, { key: 'sv-bilan-offers' }) : '';
  sheet({ title: `${icon('scroll')} ${th('soir.bilan.title', { name: after.name })}`, body: bilanBody(ctx, after, b, shots) + (offers || ''), foot: `<button type="button" class="btn primary" data-close>${th('ui.close')}</button>` });
}

/** Bilan du meneur à la fin du combat : rounds, créatures vaincues et XP du SRD (information), dégâts du journal. */
export async function openGmBilan(ctx, combat) {
  if (!combat) return;
  const monsters = await S.loadMonsters();
  const xp = defeatedXp(combat.order, monsters);
  const dealt = (combat.log || []).filter((l) => l.code === 'hp').reduce((n, l) => { const v = Number(l.p?.asked ?? l.p?.delta); return n + (v < 0 ? -v : 0); }, 0);
  sheet({
    title: `${icon('flag')} ${th('soir.gmb.title')}`,
    body: `<ul class="list sv-bilan"><li><span class="t">${th('soir.bilan.rounds')}</span><b class="num">${esc(combat.round)}</b></li>
      <li><span class="t">${th('soir.gmb.dealt')}</span><b class="num">${dealt}</b></li></ul>
      <h3 class="so-h3">${icon('skull')}${th('soir.gmb.defeated')}</h3>
      ${xp.list.length ? `<ul class="list sv-xp">${xp.list.map((x) => `<li data-key="xp-${esc(x.name)}"><span class="t">${esc(x.name)}${x.n > 1 ? ` ×${x.n}` : ''}</span><b class="num">${x.known ? `${x.xp} XP` : '—'}</b></li>`).join('')}</ul>
        <p class="sv-xptotal"><b>${th('soir.gmb.total', { n: xp.total })}</b></p><p class="hint">${th('soir.gmb.xpHint')}</p>` : `<p class="muted">${th('soir.gmb.none')}</p>`}`,
    // attribution de l'XP : feuille du MJ (_mj-pj.js) avec la proposition calculée pour ce combat ; rien n'est attribué sans validation
    foot: `${xp.total ? `<button type="button" class="btn" data-a="mh-xp-award" data-combat="${esc(combat.id || '')}" data-reason="${esc(combat.name || '')}">${icon('star')}<span>${th('soir.gmb.award')}</span></button>` : ''}<button type="button" class="btn primary" data-close>${th('ui.close')}</button>`,
  });
}

// ------------------------------------------------------------ gestes du MJ vers les téléphones (A5)
/** « Lancez l'initiative » : crée le combat s'il n'y en a pas, puis l'appel (chaque joueur saisit son dé ou lance). */
export async function callInitiative(ctx) {
  let cur = S.useCombat(ctx).combat || ctx.store.get(ctx.path('/combat'))?.current;
  if (!cur) {
    const res = await ctx.api.post(ctx.path('/combats'), { name: '', combatants: [] }, { queue: false });
    ctx.store.set(ctx.path('/combat'), { current: res });
    cur = res;
  }
  await S.combatOp(ctx, 'callInit');
  ctx.toast(ctx.t('soir.gm.initCalled'), { type: 'ok' });
  ctx.play('ok');
}
/** « Pause » / « Reprise » de la soirée (MJ). */
export async function setPause(ctx, on) {
  const s = S.useLive(ctx).session;
  if (!s) return;
  const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/pause`), { on }, { queue: false });
  ctx.store.invalidate(ctx.path('/sessions'));
  try { await ctx.store.fetch(ctx.path('/sessions/live'), { force: true }); } catch (e) { /* le rendu suivra */ }
  ctx.toast(ctx.t(on ? 'soir.gm.paused' : 'soir.gm.resumed'), { type: 'ok' });
  return res;
}

// ------------------------------------------------------------ actions (globales : combat et mode Soirée)
const charFor = (ctx, el) => freshChar(ctx, el.dataset.char);
registerGlobalActions({
  'sv-box': async (el, ctx) => {
    let ch = charFor(ctx, el); if (!ch) return;
    ch = await ensureSheetCombat(ctx, ch);
    const k = el.dataset.k;
    const f = turnFlags(ch.sheet);
    if (k === 'action' && f.acts.length) { for (const a of f.acts) await act(ctx, freshChar(ctx, ch.id), 'combatFlag', { key: 'act.' + a, on: false }, { quiet: true }); await act(ctx, freshChar(ctx, ch.id), 'combatFlag', { key: 'action', on: false }, { quiet: true }); return; }
    await act(ctx, ch, 'combatFlag', { key: k, on: !f[k] }, { quiet: true });
    announce(t(!f[k] ? 'soir.turn.checked' : 'soir.turn.unchecked', { what: el.getAttribute('aria-label') || k }));
  },
  'sv-act': async (el, ctx) => {
    const ch = charFor(ctx, el); if (!ch) return;
    const a = el.dataset.id;
    ctx.set({ svSay: { char: ch.id, id: 'act:' + a } });
    const combat = S.useCombat(ctx).combat;
    const me = combat ? myCombatant(combat, ctx.me?.id, ch.id) : null;
    if (!me || combat.turnId !== me.id) return; // hors de mon tour : la phrase seulement
    const c = await ensureSheetCombat(ctx, ch);
    const on = !turnFlags(c.sheet).acts.includes(a);
    await act(ctx, c, 'combatFlag', { key: 'act.' + a, on }, { quiet: true });
    if (on && turnFlags(freshChar(ctx, ch.id).sheet).acts.length > 1) toast(t('soir.turn.twoActions'), { type: 'warn' });
  },
  'sv-feat': async (el, ctx) => {
    const ch = charFor(ctx, el); if (!ch) return;
    const slot = el.dataset.slot;
    const key = el.dataset.key2;
    const d = safeDerive(ch.sheet);
    const ph = usePhrases(ctx, ch);
    const it = (turnFeatures(d, ph.features, { potion: hasHealingPotion(ch.sheet) })[slot] || []).find((x) => x.key === key);
    if (!it) return;
    ctx.set({ svSay: { char: ch.id, id: 'f:' + key } });
    const combat = S.useCombat(ctx).combat;
    const me = combat ? myCombatant(combat, ctx.me?.id, ch.id) : null;
    const inCombat = !!me || !!ch.sheet.combat?.active;
    if (it.feature) {
      // aptitude en un geste (moteur) : ressource, effet SRD, case cochée ; propositions en boutons (gestionnaire commun)
      // Forme sauvage (2.5, J3) : la forme connue à prendre se choisit ici (sa carte apparaît avec l'effet)
      const known = it.feature === 'wild-shape' && (ch.sheet.creatures || []).some((x) => x.kind === 'wildshape');
      const extra = known ? await wildShapeArgs(ctx, ch) : {};
      if (extra === null) return;
      if (!known && !(await confirm(t('soir.turn.useQ', { name: termText(it.en, it.fr || it.en) }), { ok: t('soir.turn.use') }))) return;
      const c = inCombat ? await ensureSheetCombat(ctx, ch) : ch;
      await act(ctx, c, 'feature', { id: it.feature, ...extra });
      return;
    }
    if (!inCombat) return; // hors combat : la phrase et le texte seulement
    const c = await ensureSheetCombat(ctx, ch);
    const f = turnFlags(c.sheet);
    if (f[slot]) { toast(t(slot === 'bonus' ? 'soir.turn.bonusUsed' : 'soir.turn.reactionAlready'), { type: 'warn' }); return; }
    if (slot === 'bonus' && it.option === 'light-extra') return; // l'attaque Light se lance depuis l'arme
    await act(ctx, c, 'combatFlag', { key: slot, on: true }, { quiet: true });
  },
  'sv-fx-add': (el, ctx) => { const ch = charFor(ctx, el); if (ch) effectSheet(ctx, ch); },
  // le repli de « Mon tour » survit aux rendus
  // listes repliées : « Changer » / « Tout voir » pendant mon tour (pour ce tour), « Préparer mon tour » sinon (ce combat)
  'sv-more': (el, ctx) => {
    const combat = S.useCombat(ctx).combat;
    const mine = combat && (combat.order || []).find((c) => c.id === combat.turnId)?.ownerId === ctx.me?.id;
    if (mine) ctx.set({ ['svAll_' + el.dataset.k]: el.dataset.tk }); else ctx.set({ svPlan: el.dataset.plan });
  },
  'sv-turn-open': (el, ctx) => { const d = el.closest('details'); if (!d) return; d.open = !d.open; ctx.ui.svTurnOpen = d.open; },
  'sv-fx-end': async (el, ctx) => { const ch = charFor(ctx, el); if (ch) await act(ctx, ch, 'effectRemove', { id: el.dataset.id }); },
  'sv-savage': (el, ctx) => ctx.set({ svSavage: !ctx.ui.svSavage }),
  'sv-light': async (el, ctx) => {
    const ch = charFor(ctx, el); if (!ch) return;
    const d = safeDerive(ch.sheet); const w = d?.attacks?.[Number(el.dataset.i)]; if (!w?.dmgOffhand) return;
    const name = ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn;
    const hit = await rollDice(ctx, `1d20${signA(w.hit - d.d20malus).replace('−', '-')}`, t('soir.opt.lightHit', { name }), { characterId: ch.id, kind: 'attack', sheet: ch.sheet, weapon: { ability: w.abilityUsed, heavyDis: w.heavyDis }, critOn: w.critOn });
    if (!hit) return;
    const dmg = await rollDice(ctx, hit.crit ? String(w.dmgOffhand).replace(/(\d*)d(\d+)/g, (x, n, f) => `${(Number(n) || 1) * 2}d${f}`) : w.dmgOffhand, t('soir.opt.lightDmg', { name }), { characterId: ch.id, nature: 'damage' });
    ctx.set({ tbRoll: { ...(dmg || hit), label: `${hit.label} → ${hit.total}${dmg ? ` · ${dmg.label}` : ''}`, cid: ch.id } });
    const nick = w.masteryActive && /^nick$/i.test(String(w.mastery || ''));
    const c = await ensureSheetCombat(ctx, ch);
    await act(ctx, c, 'combatFlag', { key: 'lightExtra', on: true }, { quiet: true });
    // sans Nick, l'attaque supplémentaire Light est une action bonus (SRD 5.2.1 p. 89)
    if (!nick) await act(ctx, freshChar(ctx, ch.id), 'combatFlag', { key: 'bonus', on: true }, { quiet: true });
  },
  'sv-bilan': (el, ctx) => openBilan(ctx, el.dataset.char),
  'sv-recover': async (el, ctx) => { const ch = charFor(ctx, el); if (ch) { await act(ctx, ch, 'pickUp', { id: el.dataset.id, n: Number(el.dataset.n) }); el.disabled = true; } },
  'sv-callinit': async (el, ctx) => { el.disabled = true; try { await callInitiative(ctx); } finally { el.disabled = false; } },
  'sv-pause': async (el, ctx) => { el.disabled = true; try { await setPause(ctx, el.dataset.on !== '0'); } finally { el.disabled = false; } },
  'sv-init-roll': async (el, ctx) => {
    const ch = charFor(ctx, el); if (!ch) return;
    el.disabled = true;
    try { const r = await rollInitiative(ctx, ch); if (r) await joinCombat(ctx, ch, r.total); } finally { el.disabled = false; }
  },
});

export { currentTurn };
