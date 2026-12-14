/* Chantier G2 : montée de niveau avec ses choix (vision B2, R14) et XP côté joueur.
   - guidedLevelUp(ctx, c) : classe (ou multiclassage) et PV (fixes, au dé, saisis : B-08, B-09), puis les choix que
     levelUpOptions() du moteur demande (sous-classe SRD ou libre, amélioration de caractéristique ou don, compétences,
     expertise, langues, style de combat, options, sorts), récapitulatif avant → après (action advance simulée sur une
     copie), puis advance. « Demander au MJ » crée en un geste une note « Au MJ ». Progression de la classe sur 20 niveaux.
   - journal xpLog, ajout déclaré par le joueur (l'XP du MJ arrive par son propre écran, chantier H) ; la carte XP de la
     fiche (xpCardHtml) est dans _perso-acces.js, qui charge ce fichier à la demande (2.7).
   Rien n'est décidé à la place du joueur : un choix non fait reste « à faire » (rappel du moteur).
   3.1 (VP22) : la validation note le niveau d'avant et les nouvelles aptitudes ; la montée de niveau cinématique se joue
   sur le « niveau gagné » (core/cinema.js levelSeen, views/_montee.js), une fois. */
import { t, th, term, termText } from '../core/i18n.js';
import { esc, rand } from '../core/util.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/dom.js';
import { store } from '../core/store.js';
import { href, go } from '../core/router.js';
import {
  derive, apply as applyRule, levelUpOptions, availableFeats, classProgression, classSpellList, getClass, CLASSES, FEATS,
  ABILITIES, CLASS_START, LANGUAGES, SPELLCASTING, normSpells, sheetSkillId, XP_THRESHOLDS, CLASS_OPTIONS, TOOLS,
} from '../../../shared/rules/index.js';
import { act, charsKey, createEntry } from './_espace.js';
import { homebrewSubclasses, sheetWithSubclass, advanceArgs, withSpellRecords, progressionMode, xpView, skillTerm, syncMissing, spellVm, fold, choicesErrors, pendingFeats, asiFromChoice, featureSpellPool, attackLabel, replaceKinds } from './_perso-logic.js';
import { flowSheet, seg, pick, stepsHtml, srdData, spellLevelText } from './_perso-ui.js';
import { texte, langue, sousListe } from '../core/srd-vf.js';
import { knownText } from './_traductions-logic.js'; // 4.2 (traductions) : botte d'arme dans la langue du joueur
import { isRefHidden } from '../core/ruleset.js';
import { peekKnown } from './_peek.js';
import { noterNiveau, levelSeen } from '../core/cinema.js';
import { missingBox, openMissing } from './_manque.js'; // 4.1 : sous-classe ou don manquant, créé par le joueur

const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const abTerm = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const charOf = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || null;
const SKILL_LIST = ['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature',
  'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival'];
const SCHOLAR = ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'];
// métamagie et invocations : pas de liste d'options dans les données SRD de l'appli, choix noté (note de niveau)
const NOTE_KINDS = ['metamagic', 'invocations'];
const SPELL_KINDS = ['cantrips', 'spells', 'spellbook', 'feature-spells'];
const FEAT_CATS = ['general', 'origin', 'fighting-style', 'epic-boon'];
const MI_LISTS = [['cleric', 'Cleric', 'Clerc'], ['druid', 'Druid', 'Druide'], ['wizard', 'Wizard', 'Magicien']];

const cap = (x) => String(x || '').replace(/^./, (m) => m.toUpperCase());
/** Options de sous-classe (remises à zéro au changement de sous-classe) et leur nom : [en, fr, aide?]. */
const SUB_OPTIONS = ['hunters-prey', 'defensive-tactics', 'elemental-affinity', 'fiendish-resilience'];
const OPTION_NAMES = {
  'hunters-prey': ["Hunter's Prey", 'Proie du chasseur', 'g2.lvl.opt.swapRest'], 'defensive-tactics': ['Defensive Tactics', 'Tactiques défensives', 'g2.lvl.opt.swapRest'],
  'elemental-affinity': ['Elemental Affinity', 'Affinité élémentaire', 'g2.lvl.opt.resist'], 'fiendish-resilience': ['Fiendish Resilience', 'Résistance fiélonne', 'g2.lvl.opt.fiend'],
  'divine-order': ['Divine Order', 'Ordre divin'], 'primal-order': ['Primal Order', 'Ordre primitif'],
};
/** Choix propres à certains dons pris à la montée de niveau : Doué (compétences ou outils), Initié à la magie (liste, sorts). */
function featExtra(featId, sheet, st, srd) {
  if (featId === 'skilled') {
    const own = sheet.skills || {};
    const ownTools = new Set((sheet.tools || []).map((x) => x.id));
    const skillsHtml = SKILL_LIST.map((id) => { const k = sheetSkillId(id); const s = skillTerm(id); const on = st.featSkills.includes(id); return pick('featSkills', id, esc(termText(s.en, s.fr)), on, { disabled: (!on && st.featSkills.length >= 3) || !!own[k], sc: 'featSkills' }); }).join('');
    const toolsHtml = Object.entries(TOOLS).map(([id, x]) => { const on = st.featSkills.includes(id); return pick('featSkills', id, esc(termText(x.en, x.fr)), on, { disabled: (!on && st.featSkills.length >= 3) || ownTools.has(id), sc: 'featSkills' }); }).join('');
    return `<fieldset class="field" data-key="ft-skilled"><legend>${th('g2.lvl.skilled')}</legend><div class="g2-picks">${skillsHtml}</div><details class="g2-det"><summary>${th('g2.lvl.skilledTools')}</summary><div class="g2-picks">${toolsHtml}</div></details></fieldset>`;
  }
  if (featId === 'magic-initiate') {
    const taken = (sheet.build?.feats?.['magic-initiate'] || []).map((x) => x?.list).filter(Boolean);
    const L = MI_LISTS.find((x) => x[0] === st.featList);
    const lst = (lvl) => (L ? (srd || []).filter((r) => r.lvl === lvl && r.cls?.includes(L[1])).sort((a, b) => String(a.n).localeCompare(String(b.n))) : []);
    const sp = (name, list, chosen, n) => `<div class="g2-splpicks">${list.map((r) => { const on = chosen.includes(r.id); const v = spellVm(r); return pick(name, r.id, term(v.en, v.fr), on, { disabled: !on && chosen.length >= n, sc: name }); }).join('')}</div>`;
    return `<fieldset class="field" data-key="ft-mi"><legend>${term('Magic Initiate', 'Initié à la magie')}</legend>
      <div class="row"><div class="field"><label for="g2-mil">${th('g2.lvl.miList')}</label><select id="g2-mil" data-sc="featList"><option value="">—</option>${MI_LISTS.map(([id, en, fr]) => `<option value="${id}"${st.featList === id ? ' selected' : ''}${taken.includes(id) ? ' disabled' : ''}>${esc(termText(en, fr))}${taken.includes(id) ? ` — ${esc(t('g2.lvl.miTaken'))}` : ''}</option>`).join('')}</select></div>
      <div class="field"><label for="g2-mia">${th('g2.lvl.miAbility')}</label><select id="g2-mia" data-sc="featAbility"><option value="">—</option>${['int', 'wis', 'cha'].map((ab) => `<option value="${ab}"${st.featAbility === ab ? ' selected' : ''}>${esc(abTerm(ab))}</option>`).join('')}</select></div></div>
      ${L ? `<p class="small"><b>${th('g2.lvl.miCantrips')}</b></p>${sp('featCantrips', lst(0), st.featCantrips, 2)}<p class="small"><b>${th('g2.lvl.miSpell')}</b></p>${sp('featSpell', lst(1), st.featSpell ? [st.featSpell] : [], 1)}` : ''}</fieldset>`;
  }
  return '';
}

// ------------------------------------------------------------ montée de niveau guidée
/** Feuille de montée de niveau (remplace l'ancienne : appelée par levelUpFlow de _espace-flows.js et « monte de niveau »). */
export async function guidedLevelUp(ctx, c0) {
  const c = charOf(ctx, c0?.id) || c0;
  if (!c?.sheet || c.access !== 'owner') return null;
  const light = !c.sheet.classes?.length;
  const d0 = derive(c.sheet);
  if (d0.level >= 20 && !light) { toast(t('g2.lvl.max'), { type: 'warn' }); return null; }
  const spells = light ? [] : await srdData('srd-sorts.json');
  const srdClasses = await srdData('srd-classes.json');
  // 4.0 (atelier-import) : sous-classes maison publiées de la campagne, proposées avec celles du SRD
  const hbLoad = () => (light || !ctx.path ? Promise.resolve([]) : ctx.api.get(ctx.path('/homebrew')).then((r) => r?.items || []).catch(() => []));
  let hbItems = await hbLoad();
  let hbSubs = homebrewSubclasses(hbItems, spells);
  // 4.0 (finitions-b) : dons maison publiés de la campagne (« hb-… »), proposés avec ceux du SRD (texte, effets à la main)
  let hbFeats = hbFeatsOf(hbItems, c.sheet);
  const lib = new Map((spells || []).map((r) => [r.id, r]));
  const mode = progressionMode(ctx.campaign);
  const st = {
    step: light ? 'light' : 'class', classId: d0.classes[0]?.id || 'fighter', other: '', method: 'fixed', roll: '', hp: '', touched: false,
    subclass: '', subFree: '', feat: '', asiMode: 'one', asiA: '', asiB: '', featAsi: '', skills: [], expertise: [], languages: [], options: {},
    tools: [], masteries: [], fspells: {}, featList: '', featAbility: '', featCantrips: [], featSpell: '', featSkills: [],
    cantrips: [], spells: [], spellbook: [], prepare: [], replaceFrom: '', replaceTo: '', replaceKind: 'spell', note: '', busy: false, error: '',
  };
  const classId = () => (st.classId === '__new' ? st.other : st.classId);
  // N4 : la sous-classe choisie dans cette montée compte déjà (Maîtrises supplémentaires, Évocateur érudit, aptitudes du niveau 3)
  // fiche calculée : avec l'instantané de la sous-classe maison choisie (le serveur pose le sien à l'enregistrement)
  const base = () => sheetWithSubclass(c.sheet, hbSubs, st.subFree.trim() ? '' : st.subclass);
  const opts = () => (classId() ? levelUpOptions(base(), classId(), { subclass: st.subFree.trim() ? '' : st.subclass, homebrew: hbSubs }) : null);
  const hasChoices = () => { const o = opts(); return !!o && o.choices.some((x) => !SPELL_KINDS.includes(x.kind)); };
  const hasSpells = () => { const o = opts(); return !!o && (o.choices.some((x) => SPELL_KINDS.includes(x.kind)) || canReplace(o) || bonusCantrips() > 0); };
  const steps = () => (light ? ['light'] : ['class', ...(hasChoices() ? ['choices'] : []), ...(hasSpells() ? ['spells'] : []), 'recap']);
  const labels = { class: t('g2.lvl.step.class'), choices: t('g2.lvl.step.choices'), spells: t('g2.lvl.step.spells'), recap: t('g2.lvl.step.recap'), light: t('g2.lvl.step.light') };
  // sorts mineurs donnés par une option choisie maintenant (Guerrier béni : 2 sorts mineurs de clerc ; Guerrier druidique : de druide)
  const bonusCantrips = () => (['blessed-warrior', 'druidic-warrior'].includes(st.options['fighting-style']) ? 2 : 0);
  const canReplace = (o) => !!SPELLCASTING[o.classId] && o.spells && o.classLevel > 1 && (SPELLCASTING[o.classId].change.when === 'level' || SPELLCASTING[o.classId].cantripSwap === 'level');
  const die = () => getClass(classId())?.hd || 8;

  // --- arguments et aperçu (moteur local, sur une copie)
  const args = () => {
    const r = advanceArgs({ ...st, classId: classId() }, { light, die: die() });
    if (r.error) return r;
    if (light) return r;
    const o = opts();
    const a = withSpellRecords(r.args, spells, o?.classId);
    const hf = hbFeats.find((x) => x.ref === a.feat);
    if (hf) a.featHomebrew = hbFeatName(hf);
    if (a.spells) {
      // magicien : sorts nouvellement écrits dans le grimoire et préparés tout de suite
      for (const x of a.spells.add) if (x.book && st.prepare.includes(x.spell?.id || x.id)) x.prepared = true;
      // sorts mineurs d'une option (Guerrier béni, druidique) : liste de clerc ou de druide, rattachés à la classe
    }
    return { args: a };
  };
  const preview = () => {
    const r = args();
    if (r.error) return { error: t(r.error.key, r.error.vars) };
    try { return { res: applyRule(light ? c.sheet : base(), light ? 'levelUp' : 'advance', r.args, { lang: ctx.lang }), args: r.args }; } catch (e) { return { error: e.message }; }
  };

  // --- rendu des étapes
  const hpBlock = () => {
    const o = opts();
    const err = st.touched ? advanceArgs({ ...st, classId: classId() }, { die: die() }).error : null;
    const fixed = o?.hp.fixed ?? 0;
    return `<fieldset class="field g2-hp" data-key="hp"><legend>${th('g2.lvl.hp')}</legend>${seg('method', [['fixed', t('g2.lvl.fixed', { n: fixed })], ['roll', t('g2.lvl.roll', { die: 'd' + die() })], ['manual', t('g2.lvl.manual')]], st.method, t('g2.lvl.hp'), { sc: 'method' })}
      ${st.method === 'fixed' ? `<p class="hint">${th('g2.lvl.fixedHint', { n: fixed })}</p>` : ''}
      ${o?.hp.bonus ? `<p class="hint" data-key="hp-bonus">${th('n5.lvl.hpBonus', { n: o.hp.bonus, from: (o.hp.bonusFrom || []).map((x) => termText(x.en, x.fr)).join(', ') })}</p>` : ''}
      ${st.method === 'roll' ? `<div class="row g2-hprow"><label class="sr" for="g2-roll">${th('g2.lvl.rollValue', { die: 'd' + die() })}</label><input id="g2-roll" name="roll" type="number" inputmode="numeric" min="1" max="${die()}" value="${esc(st.roll)}" data-si="roll" data-keep="1" aria-describedby="g2-hp-err g2-hp-h" aria-invalid="${!!err}"${!st.roll ? ' data-autofocus' : ''}><button type="button" class="btn" data-sa="rollme">${icon('dice')}<span>${th('g2.lvl.rollForMe')}</span></button></div><p class="hint" id="g2-hp-h">${th('g2.lvl.rollHint', { die: 'd' + die(), con: sign(d0.mods.con) })}</p>` : ''}
      ${st.method === 'manual' ? `<div class="row g2-hprow"><label class="sr" for="g2-hpin">${th('g2.lvl.hpGained')}</label><input id="g2-hpin" name="hp" type="number" inputmode="numeric" min="0" max="99" value="${esc(st.hp)}" data-si="hp" data-keep="1" aria-describedby="g2-hp-err" aria-invalid="${!!err}"${!st.hp ? ' data-autofocus' : ''}></div><p class="hint">${th('g2.lvl.manualHint')}</p>` : ''}
      <p class="form-err g2-err" id="g2-hp-err" role="alert" aria-live="assertive">${err ? esc(t(err.key, err.vars)) : ''}</p></fieldset>`;
  };
  const featuresList = (o) => (o.features.length ? `<ul class="g2-feats">${o.features.map((f) => `<li>${term(f.en, f.fr)}${f.sub ? ` <small class="muted">${th('g2.lvl.subFeature')}</small>` : ''}</li>`).join('')}</ul>` : `<p class="muted small">${th('g2.lvl.noFeature')}</p>`);
  const renderClass = () => {
    const o = opts();
    const others = Object.values(CLASSES).filter((x) => !d0.classes.some((y) => y.id === x.id));
    const xp = xpView(d0, mode);
    const xpNote = mode === 'xp' && !xp.available && !xp.max ? `<p class="hint">${icon('star')} ${th('g2.lvl.xpNotYet', { total: ctx.fmtNum(xp.total), next: ctx.fmtNum(xp.next), n: d0.level + 1 })}</p>` : '';
    return `<p class="muted">${th('g2.lvl.intro', { from: d0.level, to: d0.level + 1 })}</p>${xpNote}
      <fieldset class="field"><legend>${th('g2.lvl.whichClass')}</legend><div class="stack tight">
        ${d0.classes.map((x) => `<label class="esp-visopt" data-key="c-${x.id}"><input type="radio" name="cls" value="${x.id}" data-sc="cls"${st.classId === x.id ? ' checked' : ''}><span><b>${term(x.en, x.fr)} ${x.level} → ${x.level + 1}</b></span></label>`).join('')}
        <label class="esp-visopt" data-key="c-new"><input type="radio" name="cls" value="__new" data-sc="cls"${st.classId === '__new' ? ' checked' : ''}><span><b>${th('g2.lvl.newClass')}</b><small>${th('g2.lvl.newClassHint')}</small></span></label>
        ${st.classId === '__new' ? `<div class="field"><label for="g2-other">${th('g2.lvl.otherClass')}</label><select id="g2-other" data-sc="other"><option value="">—</option>${others.map((x) => `<option value="${x.id}"${st.other === x.id ? ' selected' : ''}>${esc(termText(x.en, x.fr))}</option>`).join('')}</select></div>` : ''}
      </div></fieldset>
      ${o && o.multiclass ? `<div class="banner${o.prereq.ok ? '' : ' warn'} small" data-key="mc">${icon(o.prereq.ok ? 'check' : 'bolt')}<div>${o.prereq.ok ? th('g2.lvl.mcOk') : th('g2.lvl.mcMissing', { list: (o.prereq.groups || []).map((g) => g.abilities.map(abTerm).join(t(g.any ? 'g2.or' : 'g2.and'))).join(', ') })}${o.proficiencies ? `<br><small>${th('g2.lvl.mcProfs', { list: ctx.lang === 'en' ? o.proficiencies.en : o.proficiencies.fr })}</small>` : ''}</div></div>` : ''}
      ${o ? `${hpBlock()}<section class="g2-gain" data-key="gain"><h3>${th('g2.lvl.gains', { name: termText(o.en, o.fr), n: o.classLevel })}</h3>${featuresList(o)}
        <button type="button" class="btn ghost sm" data-sa="prog">${icon('scroll')}<span>${th('g2.prog.open')}</span></button></section>` : ''}`;
  };
  const featBlock = (o, kind) => {
    const after = (() => { try { return applyRule(c.sheet, 'levelUp', { classId: o.classId, hp: 'fixed' }, { lang: ctx.lang }).sheet; } catch (e) { return c.sheet; } })();
    // N21 : « or another feat of your choice for which you qualify » (p. 29-30) : toutes les catégories, prérequis contrôlés
    const list = availableFeats(after).filter((f) => f.id !== 'ability-score-improvement');
    const cats = kind === 'epic-boon' ? ['epic-boon', ...FEAT_CATS.filter((x) => x !== 'epic-boon')] : FEAT_CATS;
    const abSel = (name, val, sa) => `<select name="${name}" data-sc="${sa}" aria-label="${th('g2.lvl.ability')}"><option value="">—</option>${ABILITIES.map((a) => { const cur = d0.abilities[a.id]; const max = 20; return `<option value="${a.id}"${val === a.id ? ' selected' : ''}${cur >= max ? ' disabled' : ''}>${esc(termText(a.en, a.fr))} (${cur})</option>`; }).join('')}</select>`;
    const f = FEATS[st.feat];
    const featAsi = f?.asi ? (f.asi.abilities === 'any' ? ABILITIES.map((a) => a.id) : f.asi.abilities) : null;
    return `<fieldset class="field g2-feat" data-key="feat-${kind}"><legend>${th(kind === 'epic-boon' ? 'g2.lvl.boon' : 'g2.lvl.asiOrFeat')}</legend>
      <p class="hint">${th(kind === 'epic-boon' ? 'g2.lvl.boonHint' : 'g2.lvl.asiHint')}</p>
      <div class="stack tight" role="radiogroup" aria-label="${th('g2.lvl.asiOrFeat')}">
        ${kind === 'epic-boon' ? '' : `<label class="esp-visopt" data-key="f-asi"><input type="radio" name="feat" value="asi" data-sc="feat"${st.feat === 'asi' ? ' checked' : ''}><span><b>${term('Ability Score Improvement', 'Amélioration de caractéristique')}</b><small>${th('g2.lvl.asiShort')}</small></span></label>
        ${st.feat === 'asi' ? `<div class="g2-asi">${seg('asiMode', [['one', t('g2.lvl.asiOne')], ['two', t('g2.lvl.asiTwo')]], st.asiMode, t('g2.lvl.asiShort'), { sm: true, sc: 'asiMode' })}
          <div class="row">${abSel('asiA', st.asiA, 'asiA')}${st.asiMode === 'two' ? abSel('asiB', st.asiB, 'asiB') : ''}</div></div>` : ''}`}
        <label class="esp-visopt" data-key="f-other"><input type="radio" name="feat" value="${st.feat && st.feat !== 'asi' && st.feat !== 'later' ? esc(st.feat) : '__pick'}" data-sc="feat"${st.feat && st.feat !== 'asi' && st.feat !== 'later' ? ' checked' : ''}><span><b>${th('g2.lvl.otherFeat')}</b><small>${th('g2.lvl.otherFeatHint')}</small></span></label>
        ${st.feat && st.feat !== 'asi' && st.feat !== 'later' ? `<div class="field"><label for="g2-featsel">${th('g2.lvl.feat')}</label><select id="g2-featsel" data-sc="featsel"><option value="__pick">—</option>${cats.map((cat) => `<optgroup label="${th('g2.feat.cat.' + cat)}">${list.filter((x) => x.cat === cat).map((x) => `<option value="${x.id}"${st.feat === x.id ? ' selected' : ''}${x.ok ? '' : ' disabled'}>${esc(termText(x.en, x.fr))}${x.ok ? '' : ` — ${esc(x.errors.map((e) => (ctx.lang === 'en' ? e.en : e.fr)).join(' '))}`}</option>`).join('')}</optgroup>`).join('')}${hbFeatGroup(hbFeats, st.feat)}</select>
          ${featAsi ? `<div class="field"><label for="g2-featasi">${th('g2.lvl.featAsi')}</label><select id="g2-featasi" data-sc="featAsi"><option value="">—</option>${featAsi.map((ab) => `<option value="${ab}"${st.featAsi === ab ? ' selected' : ''}>${esc(abTerm(ab))} (${d0.abilities[ab]})</option>`).join('')}</select></div>` : ''}
          ${featExtra(st.feat, c.sheet, st, spells)}
          ${st.feat && FEATS[st.feat] ? featText(st.feat) : hbFeatText(ctx, hbFeats, st.feat)}</div>` : ''}
        <label class="esp-visopt" data-key="f-later"><input type="radio" name="feat" value="later" data-sc="feat"${st.feat === 'later' ? ' checked' : ''}><span><b>${th('g2.lvl.later')}</b><small>${th('g2.lvl.laterHint')}</small></span></label>
        ${missingBox(ctx, 'don')}
      </div></fieldset>`;
  };
  const featText = (id) => { const f = (srdClasses?.feats || []).find((x) => x.id === id); return f?.d ? `<details class="g2-det"><summary>${th('g2.lvl.featText')}</summary><div class="prose small" lang="${langue(ctx.lang, f, 'd')}">${ctx.md(texte(ctx.lang, f, 'd'))}</div></details>` : ''; };
  const skillPicks = (name, list, chosen, n, owned = {}) => `<div class="g2-picks" role="group">${list.map((id) => { const k = sheetSkillId(id); const own = owned[k]; const s = skillTerm(id); const on = chosen.includes(id); return pick(name, id, esc(termText(s.en, s.fr)), on, { disabled: (!on && chosen.length >= n) || !!own, sc: name, badge: own ? ` <small class="muted">${th('g2.lvl.already')}</small>` : '' }); }).join('')}</div>`;
  const renderChoices = () => {
    const o = opts();
    const out = [];
    for (const ch of o.choices) {
      if (ch.kind === 'subclass') {
        out.push(`<fieldset class="field" data-key="ch-sub"><legend>${th('g2.lvl.subclass')}</legend><p class="hint">${th('g2.lvl.subHint')}</p>
          <div class="stack tight">${ch.options.map((x) => `<label class="esp-visopt" data-key="sub-${x.id}"><input type="radio" name="sub" value="${x.id}" data-sc="sub"${st.subclass === x.id && !st.subFree ? ' checked' : ''}><span><b>${term(x.en, x.fr)}</b><small>${th(x.homebrew ? 'ai.lvl.hbSub' : 'g2.lvl.srdSub')}</small></span></label>`).join('')}</div>
          ${missingBox(ctx, 'sousclasse', { cls: getClass(classId())?.en || '' })}
          <div class="field"><label for="g2-subfree">${th('g2.lvl.subFree')}</label><input id="g2-subfree" maxlength="60" autocomplete="off" value="${esc(st.subFree)}" data-si="subFree" data-keep="1" placeholder="${th('g2.lvl.subFreePh')}"><p class="hint">${th('g2.lvl.subFreeHint')}</p></div></fieldset>`);
      } else if (ch.kind === 'feat' || ch.kind === 'epic-boon') out.push(featBlock(o, ch.kind));
      else if (ch.kind === 'skill') {
        const list = ch.detail === 'any' ? SKILL_LIST : (CLASS_START[o.classId]?.skills?.from === 'any' ? SKILL_LIST : CLASS_START[o.classId]?.skills?.from || SKILL_LIST);
        out.push(`<fieldset class="field" data-key="ch-skill"><legend>${th('g2.lvl.skills', { n: ch.n })}</legend>${ch.multiclass ? `<p class="hint">${th('g2.lvl.mcChoice')}</p>` : ''}${skillPicks('skills', list, st.skills, ch.n, c.sheet.skills || {})}</fieldset>`);
      } else if (ch.kind === 'expertise') {
        const profs = SKILL_LIST.filter((id) => (c.sheet.skills || {})[sheetSkillId(id)] === 1 || st.skills.includes(id)).filter((id) => ch.detail !== 'scholar' || SCHOLAR.includes(id));
        out.push(`<fieldset class="field" data-key="ch-exp"><legend>${th(ch.detail === 'scholar' ? 'g2.lvl.scholar' : 'g2.lvl.expertise', { n: ch.n })}</legend><p class="hint">${th('g2.lvl.expertiseHint')}</p>${profs.length ? skillPicks('expertise', profs, st.expertise, ch.n) : `<p class="muted small">${th('g2.lvl.noProf')}</p>`}</fieldset>`);
      } else if (ch.kind === 'language') {
        const known = new Set((c.sheet.languages || []).map(fold));
        const langs = [...LANGUAGES.standard, ...LANGUAGES.rare].filter((l) => !known.has(fold(l.en)));
        out.push(`<fieldset class="field" data-key="ch-lang"><legend>${th('g2.lvl.languages', { n: ch.n })}</legend><div class="g2-picks">${langs.map((l) => pick('languages', l.en, esc(termText(l.en, l.fr)), st.languages.includes(l.en), { disabled: !st.languages.includes(l.en) && st.languages.length >= ch.n, sc: 'languages' })).join('')}</div></fieldset>`);
      } else if (ch.kind === 'fighting-style' || ch.kind === 'option') {
        const key = ch.kind === 'fighting-style' ? 'fighting-style' : ch.detail;
        const optsList = ch.options || (ch.kind === 'fighting-style' ? [{ id: 'feat', en: 'Fighting Style feat', fr: 'Don de style de combat' }] : CLASS_OPTIONS[ch.detail] || []);
        const cur = ch.kind === 'fighting-style' ? (st.options['fighting-style'] || (FEATS[st.feat]?.cat === 'fighting-style' ? 'feat' : '')) : st.options[key] || '';
        const styles = Object.entries(FEATS).filter(([id, f]) => f.cat === 'fighting-style' && !(c.sheet.feats || []).includes(id));
        out.push(`<fieldset class="field" data-key="ch-${esc(key)}"><legend>${ch.kind === 'fighting-style' ? term('Fighting Style', 'Style de combat') : ch.detail && OPTION_NAMES[ch.detail] ? term(...OPTION_NAMES[ch.detail]) : th('g2.lvl.option')}</legend>${ch.optional ? `<p class="hint">${th('g2.lvl.optionalHint')}</p>` : ''}${OPTION_NAMES[ch.detail]?.[2] ? `<p class="hint">${th(OPTION_NAMES[ch.detail][2])}</p>` : ''}<div class="stack tight">
          ${optsList.map((x) => `<label class="esp-visopt" data-key="o-${x.id}"><input type="radio" name="opt-${esc(key)}" value="${x.id}" data-sc="opt" data-k="${esc(key)}"${cur === x.id ? ' checked' : ''}><span><b>${term(x.en, x.fr)}</b>${x.id === 'blessed-warrior' || x.id === 'druidic-warrior' ? `<small>${th('g2.lvl.warriorHint', { list: x.id === 'blessed-warrior' ? termText('Cleric', 'Clerc') : termText('Druid', 'Druide') })}</small>` : ''}</span></label>`).join('')}</div>
          ${ch.kind === 'fighting-style' && cur === 'feat' ? `<div class="field"><label for="g2-style">${th('g2.lvl.styleFeat')}</label><select id="g2-style" data-sc="style"><option value="">—</option>${styles.map(([id, f]) => `<option value="${id}"${st.feat === id ? ' selected' : ''}>${esc(termText(f.en, f.fr))}</option>`).join('')}</select>${st.feat && FEATS[st.feat]?.cat === 'fighting-style' ? featText(st.feat) : ''}</div>` : ''}</fieldset>`);
      } else if (ch.kind === 'tool') {
        out.push(`<fieldset class="field" data-key="ch-tool"><legend>${th('g2.lvl.tools', { n: ch.n })}</legend>${ch.multiclass ? `<p class="hint">${th('g2.lvl.mcChoice')}</p>` : ''}<div class="g2-picks">${(ch.options || []).map((x) => { const own = (c.sheet.tools || []).some((y) => y.id === x.id); const on = st.tools.includes(x.id); return pick('tools', x.id, esc(termText(x.en, x.fr)), on, { disabled: (!on && st.tools.length >= ch.n) || own, sc: 'tools', badge: own ? ` <small class="muted">${th('g2.lvl.already')}</small>` : '' }); }).join('')}</div></fieldset>`);
      } else if (ch.kind === 'weapon-mastery') {
        out.push(`<fieldset class="field" data-key="ch-wm"><legend>${th('g2.lvl.masteries', { n: ch.n })}</legend>${ch.missing ? `<p class="hint" data-key="wm-missing">${th('n5.lvl.masteriesMissing', { n: ch.missing, have: ch.total - ch.n, total: ch.total })}</p>` : ''}<p class="hint">${th('g2.lvl.masteriesHint')}</p><div class="g2-picks">${(ch.options || []).map((x) => { const on = st.masteries.includes(x.id); return pick('masteries', x.id, `${esc(termText(x.en, x.fr))} <small class="muted">${esc(knownText(x.mastery, termText) || cap(x.mastery))}</small>`, on, { disabled: (!on && st.masteries.length >= ch.n) || x.owned, sc: 'masteries', badge: x.owned ? ` <small class="muted">${th('g2.lvl.already')}</small>` : '' }); }).join('')}</div></fieldset>`);
      } else if (NOTE_KINDS.includes(ch.kind)) {
        out.push(`<fieldset class="field" data-key="ch-${ch.kind}"><legend>${th('g2.lvl.k.' + ch.kind, { n: ch.n || 1 })}</legend><p class="hint">${th('g2.lvl.noteHint')}</p></fieldset>`);
      }
    }
    out.push(`<div class="field" data-key="ch-note"><label for="g2-note">${th('g2.lvl.note')}</label><textarea id="g2-note" rows="2" maxlength="300" data-si="note" data-keep="1" placeholder="${th('g2.lvl.notePh')}">${esc(st.note)}</textarea></div>`);
    return out.join('');
  };
  // fiches masquées par le MJ (settings.hiddenRefs) : pas proposées à un joueur (un sort déjà choisi reste affiché)
  const offered = (r, chosen) => ctx.role === 'gm' || chosen.includes(r.id) || !isRefHidden('sort', r.id);
  const spellPicks = (name, all, chosen, n, rec = new Set(), list = all.filter((r) => offered(r, chosen))) => (list.length ? `<div class="g2-splpicks">${list.map((r) => { const on = chosen.includes(r.id); const v = spellVm(r); return pick(name, r.id, `${term(v.en, v.fr)} <small class="muted">${esc(spellLevelText(v.level))}</small>`, on, { disabled: !on && chosen.length >= n, sc: name, badge: rec.has(r.id) ? ` <span class="pill brand">${th('g2.recommended')}</span>` : '', peek: peekKnown(ctx, 'sort', r.id, [r.n]) }); }).join('')}</div>` : `<p class="muted small">${th('g2.lvl.noSpell')}</p>`);
  const renderSpells = () => {
    const o = opts();
    const mine = normSpells(c.sheet.spells).filter((e) => e.classId === o.classId);
    const has = new Set(mine.map((e) => e.id));
    const rec = new Set([...(SPELLCASTING[o.classId]?.recommended?.cantrips || []), ...(SPELLCASTING[o.classId]?.recommended?.spells || [])]);
    const maxLevel = o.spells?.maxLevel ?? 1;
    const out = [];
    const ch = (kind) => o.choices.find((x) => x.kind === kind);
    const lists = { cantrips: classSpellList(o.classId, spells, { cantrips: true, level: o.classLevel }), spells: classSpellList(o.classId, spells, { cantrips: false, maxLevel }) };
    if (ch('cantrips')) out.push(`<fieldset class="field" data-key="sp-c"><legend>${th('g2.lvl.newCantrips', { n: ch('cantrips').n })}</legend>${spellPicks('cantrips', lists.cantrips.filter((r) => !has.has(r.id)), st.cantrips, ch('cantrips').n, rec)}</fieldset>`);
    if (bonusCantrips()) {
      const L = st.options['fighting-style'] === 'blessed-warrior' ? 'Cleric' : 'Druid';
      const list = spells.filter((r) => r.lvl === 0 && r.cls.includes(L) && !has.has(r.id));
      out.push(`<fieldset class="field" data-key="sp-bc"><legend>${th('g2.lvl.warriorCantrips', { n: bonusCantrips(), list: termText(L, L === 'Cleric' ? 'Clerc' : 'Druide') })}</legend>${spellPicks('cantrips', list, st.cantrips, bonusCantrips())}</fieldset>`);
    }
    if (SPELLCASTING[o.classId]?.spellbook) {
      const book = ch('spellbook');
      const fsIds = new Set(Object.values(st.fspells).flat());
      if (book) out.push(`<fieldset class="field" data-key="sp-b"><legend>${th('g2.lvl.newBook', { n: book.n, max: maxLevel })}</legend>${spellPicks('spellbook', lists.spells.filter((r) => !has.has(r.id) && !fsIds.has(r.id)), st.spellbook, book.n, rec)}</fieldset>`);
      const prep = ch('spells');
      if (prep) {
        const pool = [...mine.filter((e) => e.level > 0 && e.book && !e.prepared).map((e) => lib.get(e.id) || { id: e.id, n: e.nameEn, fr: e.name, lvl: e.level }), ...st.spellbook.map((id) => lib.get(id)).filter(Boolean)];
        out.push(`<fieldset class="field" data-key="sp-p"><legend>${th('g2.lvl.prepareMore', { n: prep.n })}</legend><p class="hint">${th('g2.lvl.prepareBookHint')}</p>${spellPicks('prepare', pool, st.prepare, prep.n, rec)}</fieldset>`);
      }
    } else if (ch('spells')) {
      out.push(`<fieldset class="field" data-key="sp-s"><legend>${th('g2.lvl.newSpells', { n: ch('spells').n, max: maxLevel })}</legend>${spellPicks('spells', lists.spells.filter((r) => !has.has(r.id)), st.spells, ch('spells').n, rec)}</fieldset>`);
    }
    for (const fc of o.choices.filter((x) => x.kind === 'feature-spells')) {
      const pool = featureSpellPool(fc, c.sheet, spells, st);
      const cur = st.fspells[fc.feature] || [];
      out.push(`<fieldset class="field" data-key="sp-f-${esc(fc.feature)}"><legend>${th('g2.lvl.fspells', { name: termText(fc.en, fc.fr), n: fc.n })}</legend><p class="hint">${th('g2.lvl.fs.' + fc.feature)}</p>
        ${pool.length ? `<div class="g2-splpicks">${pool.map((r) => { const on = cur.includes(r.id); const v = spellVm(r); return pick('fspells', r.id, `${term(v.en, v.fr)} <small class="muted">${esc(spellLevelText(v.level))}</small>`, on, { disabled: !on && (cur.length >= fc.n || (fc.feature === 'spell-mastery' && cur.some((id) => lib.get(id)?.lvl === r.lvl))), sc: 'fspells', extra: ` data-f="${esc(fc.feature)}"` }); }).join('')}</div>` : `<p class="muted small">${th('g2.lvl.noSpell')}</p>`}</fieldset>`);
    }
    if (canReplace(o)) {
      // J-21 : un clerc, un druide (sorts changés après un repos long) ne remplace qu'un sort mineur à chaque niveau
      const rk = replaceKinds(o.classId);
      if (!rk.includes(st.replaceKind)) { st.replaceKind = rk[0]; st.replaceFrom = ''; st.replaceTo = ''; }
      const kinds = rk.map((k) => [k, t(k === 'spell' ? 'g2.lvl.replaceSpell' : 'g2.lvl.replaceCantrip')]);
      const only = rk.length === 1 ? rk[0] : '';
      const from = mine.filter((e) => (st.replaceKind === 'cantrip' ? e.level === 0 : e.level > 0 && e.prepared) && !e.always);
      const to = (st.replaceKind === 'cantrip' ? lists.cantrips : lists.spells).filter((r) => !has.has(r.id) && !st.cantrips.includes(r.id) && !st.spells.includes(r.id));
      out.push(`<fieldset class="field g2-replace" data-key="sp-r"><legend>${th(only === 'cantrip' ? 'g2.lvl.replaceCantripOnly' : 'g2.lvl.replace')}</legend><p class="hint">${th(only === 'cantrip' ? 'g2.lvl.replaceHintCantrip' : only === 'spell' ? 'g2.lvl.replaceHintSpell' : 'g2.lvl.replaceHint')}</p>
        ${kinds.length > 1 ? seg('replaceKind', kinds, st.replaceKind, t('g2.lvl.replace'), { sm: true, sc: 'replaceKind' }) : ''}
        <div class="g2-replrow"><div class="field"><label for="g2-rf">${th('g2.lvl.replaceFrom')}</label><select id="g2-rf" data-sc="replaceFrom"><option value="">${th('g2.lvl.replaceNone')}</option>${from.map((e) => `<option value="${esc(e.id)}"${st.replaceFrom === e.id ? ' selected' : ''}>${esc(termText(e.nameEn, e.name))}</option>`).join('')}</select></div>
        <div class="field"><label for="g2-rt">${th('g2.lvl.replaceTo')}</label><select id="g2-rt" data-sc="replaceTo"${st.replaceFrom ? '' : ' disabled'}><option value="">—</option>${to.map((r) => `<option value="${esc(r.id)}"${st.replaceTo === r.id ? ' selected' : ''}>${esc(termText(r.n, r.fr))} · ${esc(spellLevelText(r.lvl))}</option>`).join('')}</select></div></div></fieldset>`);
    }
    if (!out.length) out.push(`<p class="muted">${th('g2.lvl.noSpellChoice')}</p>`);
    out.push(`<p class="hint">${th('g2.lvl.spellsLater')}</p>`);
    return out.join('');
  };
  const recapHtml = (p) => {
    if (p.error) return `<p class="banner bad" role="alert">${icon('x')}<span>${esc(p.error)}</span></p>`;
    const r = p.res;
    const rc = r.data?.recap;
    const val = (x) => (Array.isArray(x) ? x.join('/') : x === undefined || x === null || x === '' ? '—' : String(x));
    const fmt = (ch) => (ch.key.startsWith('saves.') || ch.key.startsWith('skills.') || ch.key === 'init' || ch.key === 'pb' ? [ch.before, ch.after].map((x) => (typeof x === 'number' ? sign(x) : val(x))) : [val(ch.before), val(ch.after)]);
    const label = (ch) => (ch.key.startsWith('attack.') ? attackLabel(ch.en, ch.fr, ctx.lang, termText) : termText(ch.en, ch.fr));
    const changes = rc ? rc.changes.map((ch) => { const [b, a] = fmt(ch); return `<li data-key="rc-${esc(ch.key)}"><span>${esc(label(ch))}</span><span class="g2-ba"><span class="muted">${esc(b)}</span> → <b>${esc(a)}</b></span></li>`; }).join('') : '';
    const feats = rc?.features?.length ? `<h3>${th('g2.lvl.newFeatures')}</h3><div class="stack tight">${rc.features.map((f) => { const sf = featureSrd(f); return `<details class="g2-det" data-key="rf-${esc(f.id)}"><summary>${term(f.en, f.fr)}</summary>${sf?.d ? `<div class="prose small" lang="${langue(ctx.lang, sf, 'd')}">${ctx.md(texte(ctx.lang, sf, 'd'))}</div>` : `<p class="muted small">${th('g2.lvl.noText')}</p>`}</details>`; }).join('')}</div>` : '';
    const infos = (r.msgs || []).filter((m) => m && m.m && !['spells-can-change', 'asi-pending'].includes(m.code));
    if ((r.msgs || []).some((m) => m?.code === 'asi-pending')) infos.unshift({ t: 'info', m: t('g2.lvl.featLater') });
    const hints = (r.msgs || []).filter((m) => m?.code === 'spells-can-change');
    return `<p class="lead"><b>${esc(r.q)}</b></p>${light ? `<p>${esc(r.d)}</p>` : ''}
      ${light || ctx.campaign?.settings?.tenue === 'joueurs' ? '' : `<p class="row g2-askrow"><button type="button" class="btn ghost sm" data-sa="askgm">${icon('castle')}<span>${th('g2.lvl.askGm')}</span></button><small class="muted">${th('g2.lvl.askGmShort')}</small></p>`}
      ${changes ? `<h3>${th('g2.lvl.changes')}</h3><ul class="g2-recap">${changes}</ul>` : ''}${feats}
      ${infos.length ? `<ul class="g2-msgs">${infos.map((m) => `<li class="${m.t === 'warn' ? 'warn' : ''}">${icon(m.t === 'warn' ? 'bolt' : 'check')}<span>${esc(m.m)}</span></li>`).join('')}</ul>` : ''}
      ${hints.map((m) => `<p class="hint">${icon('clock')} ${esc(m.m)}</p>`).join('')}`;
  };
  const featureSrd = (f) => { for (const cl of srdClasses?.classes || []) { const x = sousListe(ctx.lang, cl, 'f').find((y) => y.id === f.id || (y.n === f.en && cl.id === classId())); if (x) return x; } return null; };
  const render = () => {
    const ss = steps();
    const cur = ss.includes(st.step) ? st.step : ss[0];
    let body = '';
    let p = null;
    if (cur === 'light') {
      p = st.hp !== '' ? preview() : null;
      const err = st.touched ? advanceArgs({ ...st }, { light: true, die: 99 }).error : null;
      body = `<p class="muted">${th('g2.lvl.lightIntro', { n: (c.sheet.level || 1) + 1 })}</p>
        <div class="field"><label for="g2-lhp">${th('g2.lvl.hpGained')}</label><input id="g2-lhp" type="number" inputmode="numeric" min="0" max="99" value="${esc(st.hp)}" data-si="hp" data-keep="1" data-autofocus aria-describedby="g2-hp-err" aria-invalid="${!!err}"></div>
        <p class="form-err g2-err" id="g2-hp-err" role="alert">${err ? esc(t(err.key, err.vars)) : ''}</p>
        ${p && !p.error ? `<div class="banner ok" data-key="lprev">${icon('levelup')}<div><b>${esc(p.res.q)}</b><br>${esc(p.res.d)}</div></div>` : ''}`;
    } else if (cur === 'class') body = renderClass();
    else if (cur === 'choices') body = renderChoices();
    else if (cur === 'spells') body = renderSpells();
    else { p = preview(); body = recapHtml(p); }
    const i = ss.indexOf(cur);
    const last = cur === 'recap' || cur === 'light';
    const okLast = last && p && !p.error;
    const err = st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : '';
    // A1 (audit accessibilité) : titre d'étape focalisable et numéroté, focus posé après le rendu (comme la création)
    return `${ss.length > 1 ? stepsHtml(ss, cur, labels) : ''}<h3 class="g2-steph" tabindex="-1" data-key="h-${cur}">${esc(ss.length > 1 ? t('g2.cr.stepOf', { n: i + 1, max: ss.length, name: labels[cur] }) : labels[cur])}</h3><div class="g2-stepb" data-key="b-${cur}">${body}</div>${err}
      <div class="row between esp-wiz-f g2-foot">${i > 0 ? `<button type="button" class="btn ghost" data-sa="back">${icon('chevl')}<span>${th('g2.back')}</span></button>` : '<span></span>'}
      <span class="row nowrap">${last ? `<button type="button" class="btn primary" data-sa="go"${okLast && !st.busy ? '' : ' disabled'}>${icon('levelup')}<span>${th('g2.lvl.go')}</span></button>` : `<button type="button" class="btn primary" data-sa="next"${classId() ? '' : ' disabled'}>${icon('chev')}<span>${th('g2.next')}</span></button>`}</span></div>`;
  };
  const toggleIn = (arr, v, on) => (on ? [...new Set([...arr, v])] : arr.filter((x) => x !== v));
  const s = flowSheet({
    title: () => `${icon('levelup')} ${th('g2.lvl.title', { name: c.name })}`, wide: true, cls: 'g2-sheet', render,
    handlers: {
      // 4.1 : sous-classe ou don d'un livre que la campagne n'a pas : le joueur le crée, il est proposé aussitôt
      missing: async (b, s2) => {
        const made = await openMissing(ctx, { kind: b.dataset.kind, cls: b.dataset.cls || '' });
        if (!made) return;
        hbItems = await hbLoad();
        hbSubs = homebrewSubclasses(hbItems, spells);
        hbFeats = hbFeatsOf(hbItems, c.sheet);
        if (made.kind === 'sousclasse' && hbSubs.some((x) => x.id === made.ref)) { st.subclass = made.ref; st.subFree = ''; }
        if (made.kind === 'don' && hbFeats.some((x) => x.ref === made.ref)) st.feat = made.ref;
        s2.redraw();
      },
      cls: (el, s2) => { st.classId = el.value; st.subclass = ''; st.subFree = ''; st.feat = ''; st.skills = []; st.expertise = []; st.cantrips = []; st.spells = []; st.spellbook = []; st.prepare = []; st.options = {}; st.tools = []; st.masteries = []; st.fspells = {}; st.replaceFrom = ''; st.replaceTo = ''; st.error = ''; s2.redraw(); },
      other: (el, s2) => { st.other = el.value; s2.redraw(); },
      method: (el, s2) => { st.method = el.value; st.touched = false; st.error = ''; s2.redraw(); },
      roll: (el, s2) => { st.roll = el.value; st.touched = true; updateErr(s2); },
      hp: (el, s2) => { st.hp = el.value; st.touched = true; if (light) s2.redraw(); else updateErr(s2); },
      rollme: (b, s2) => { st.roll = String(rand(die())); st.touched = true; s2.redraw(); },
      // N4 : changer de sous-classe recalcule les choix qui en dépendent
      sub: (el, s2) => { st.subclass = el.value; st.subFree = ''; st.skills = []; st.fspells = {}; st.options = Object.fromEntries(Object.entries(st.options).filter(([k]) => !SUB_OPTIONS.includes(k))); s2.redraw(); },
      subFree: (el, s2) => { const was = !!st.subFree.trim(); st.subFree = el.value; if (was !== !!st.subFree.trim()) { st.skills = []; st.fspells = {}; s2.redraw(); s2.el.querySelector('#g2-subfree')?.focus(); } },
      feat: (el, s2) => { st.feat = el.value === '__pick' ? '__pick' : el.value; st.featAsi = ''; s2.redraw(); },
      featsel: (el, s2) => { st.feat = el.value; st.featAsi = ''; st.featList = ''; st.featAbility = ''; st.featCantrips = []; st.featSpell = ''; st.featSkills = []; s2.redraw(); },
      featList: (el, s2) => { st.featList = el.value; st.featCantrips = []; st.featSpell = ''; s2.redraw(); },
      featAbility: (el, s2) => { st.featAbility = el.value; s2.redraw(); },
      featCantrips: (el, s2) => { st.featCantrips = toggleIn(st.featCantrips, el.value, el.checked); s2.redraw(); },
      featSpell: (el, s2) => { st.featSpell = el.checked ? el.value : ''; s2.redraw(); },
      featSkills: (el, s2) => { st.featSkills = toggleIn(st.featSkills, el.value, el.checked); s2.redraw(); },
      tools: (el, s2) => { st.tools = toggleIn(st.tools, el.value, el.checked); s2.redraw(); },
      masteries: (el, s2) => { st.masteries = toggleIn(st.masteries, el.value, el.checked); s2.redraw(); },
      fspells: (el, s2) => { const f = el.dataset.f; st.fspells = { ...st.fspells, [f]: toggleIn(st.fspells[f] || [], el.value, el.checked) }; s2.redraw(); },
      featAsi: (el, s2) => { st.featAsi = el.value; s2.redraw(); },
      asiMode: (el, s2) => { st.asiMode = el.value; st.asiB = ''; s2.redraw(); },
      asiA: (el, s2) => { st.asiA = el.value; s2.redraw(); },
      asiB: (el, s2) => { st.asiB = el.value; s2.redraw(); },
      skills: (el, s2) => { st.skills = toggleIn(st.skills, el.value, el.checked); s2.redraw(); },
      expertise: (el, s2) => { st.expertise = toggleIn(st.expertise, el.value, el.checked); s2.redraw(); },
      languages: (el, s2) => { st.languages = toggleIn(st.languages, el.value, el.checked); s2.redraw(); },
      opt: (el, s2) => { st.options = { ...st.options, [el.dataset.k]: el.value === 'feat' ? '' : el.value }; if (el.dataset.k === 'fighting-style') { if (el.value === 'feat') st.options['fighting-style'] = ''; st.feat = el.value === 'feat' ? (FEATS[st.feat]?.cat === 'fighting-style' ? st.feat : '__style') : ''; st.cantrips = []; } s2.redraw(); },
      style: (el, s2) => { st.feat = el.value || '__style'; s2.redraw(); },
      cantrips: (el, s2) => { st.cantrips = toggleIn(st.cantrips, el.value, el.checked); s2.redraw(); },
      spells: (el, s2) => { st.spells = toggleIn(st.spells, el.value, el.checked); s2.redraw(); },
      spellbook: (el, s2) => { st.spellbook = toggleIn(st.spellbook, el.value, el.checked); if (!el.checked) st.prepare = st.prepare.filter((x) => x !== el.value); s2.redraw(); },
      prepare: (el, s2) => { st.prepare = toggleIn(st.prepare, el.value, el.checked); s2.redraw(); },
      replaceKind: (el, s2) => { st.replaceKind = el.value; st.replaceFrom = ''; st.replaceTo = ''; s2.redraw(); },
      replaceFrom: (el, s2) => { st.replaceFrom = el.value; st.replaceTo = ''; s2.redraw(); },
      replaceTo: (el, s2) => { st.replaceTo = el.value; s2.redraw(); },
      note: (el) => { st.note = el.value; },
      prog: () => progressionFlow(ctx, c, classId()),
      next: (b, s2) => {
        const ss = steps();
        if (st.step === 'class') {
          st.touched = true;
          const r = advanceArgs({ ...st, classId: classId() }, { die: die() });
          if (r.error) { updateErr(s2); s2.el.querySelector('#g2-roll, #g2-hpin')?.focus(); return; }
        }
        if (st.step === 'choices' || st.step === 'spells') {
          const errs = choicesErrors(st, opts(), { step: st.step, pool: (ch) => featureSpellPool(ch, c.sheet, spells, st).length });
          if (errs.length) { st.error = errs.map((e) => t(e.key, e.vars)).join(' '); s2.redraw(); return; }
        }
        st.error = '';
        const i = ss.indexOf(st.step);
        st.step = ss[Math.min(ss.length - 1, i + 1)];
        s2.redraw(); focusStep(s2);
      },
      back: (b, s2) => { const ss = steps(); st.step = ss[Math.max(0, ss.indexOf(st.step) - 1)]; st.error = ''; s2.redraw(); focusStep(s2); },
      askgm: () => askGm(ctx, c, preview(), st),
      go: async (b, s2) => {
        const p = preview();
        if (p.error) { st.error = p.error; s2.redraw(); return; }
        st.busy = true; s2.redraw();
        // 3.1 (VP22) : niveau d'avant et nouvelles aptitudes pour la montée de niveau cinématique (core/cinema.js)
        const before = Number(c.level ?? c.sheet?.level) || 0;
        noterNiveau(c.id, before, { to: before + 1, features: p.res?.data?.recap?.features || [] });
        const res = await act(ctx, c, light ? 'levelUp' : 'advance', p.args, { sound: 'ok' }).catch((e) => { st.busy = false; st.error = e.message; s2.redraw(); return null; });
        if (!res) { st.busy = false; s2.redraw(); return; }
        s2.close(true);
        if (res.character) levelSeen({ ...res.character, mine: true }); // l'avis temps réel peut manquer (hors ligne, relais)
        if (light) return;
        // 4.0.2 : sorts du grimoire préparés (args.spells.prepare) et sorts toujours préparés ou d'espèce (recopiés par le
        // serveur) arrivent dans la même révision que la montée : « Annuler » la défait en une fois. Ici, seulement ce que le
        // serveur n'a pas pu recopier (fiche du sort introuvable dans sa référence), sans prendre la place de la montée
        // dans la pile d'annulation.
        const fresh = charOf(ctx, c.id) || c;
        const extract = syncMissing(fresh.sheet, spells);
        if (extract.length) await act(ctx, fresh, 'spellSync', { spells: extract }, { silent: true, noUndo: true }).catch(() => null);
      },
    },
  });
  /** A1 : focus sur le titre de la nouvelle étape, après le rendu. */
  function focusStep(s2) {
    s2.el.querySelector('.sheet-b')?.scrollTo?.(0, 0);
    setTimeout(() => s2.el.querySelector('.g2-steph')?.focus({ preventScroll: true }), 30);
  }
  /** Message d'erreur des PV mis à jour à la saisie (B-09), sans redessiner le champ en cours. */
  function updateErr(s2) {
    const r = advanceArgs({ ...st, classId: classId() }, { light, die: die() });
    const el = s2.el.querySelector('#g2-hp-err');
    if (el) el.textContent = st.touched && r.error ? t(r.error.key, r.error.vars) : '';
    for (const i of s2.el.querySelectorAll('#g2-roll, #g2-hpin, #g2-lhp')) i.setAttribute('aria-invalid', String(!!(st.touched && r.error)));
  }
  return s;
}

/** « Demander au MJ » : une note « Au MJ » avec les choix de la montée de niveau et la question du joueur. */
async function askGm(ctx, c, p, st) {
  const summary = p?.res ? [p.res.q, p.res.d, ...(p.res.data?.recap?.features || []).map((f) => `• ${termText(f.en, f.fr)}`)].filter(Boolean).join('\n') : '';
  const v = await ctx.form({
    title: t('g2.lvl.askGmTitle', { name: c.name }),
    intro: t('g2.lvl.askGmIntro'),
    fields: [{ id: 'question', label: t('g2.lvl.askGmQ'), type: 'textarea', rows: 4, required: true, autofocus: true, maxlength: 2000, full: true, placeholder: t('g2.lvl.askGmPh'), value: st.subFree ? t('g2.lvl.askGmSub', { sub: st.subFree }) : '' }],
    ok: t('g2.lvl.askGmSend'),
  });
  if (!v) return null;
  const body = `${v.question}\n\n---\n${summary}`;
  const res = await createEntry(ctx, { type: 'note', title: t('g2.lvl.askGmNoteTitle', { name: c.name, n: (c.sheet.level || 1) + 1 }), body, characterId: c.id, data: { tags: ['niveau'] } }, { visibility: 'gm', undoLabel: t('g2.lvl.askGmUndo') });
  if (res?.id) toast(t('g2.lvl.askGmDone'), { type: 'ok', action: { label: t('g2.lvl.askGmOpen'), run: () => go(href({ cid: ctx.cid, view: 'carnet' })) } });
  return res;
}

// ------------------------------------------------------------ progression de la classe sur 20 niveaux
export function progressionFlow(ctx, c, classId) {
  const d = c?.sheet ? derive(c.sheet) : null;
  const ids = d ? [...new Set([classId, ...d.classes.map((x) => x.id)].filter(Boolean))] : [classId];
  const st = { cls: classId || ids[0] || 'fighter' };
  const render = () => {
    const cur = d?.classes.find((x) => x.id === st.cls);
    const p = classProgression(st.cls, { subclass: cur?.subclass || '', current: cur?.level || 0 });
    if (!p) return '';
    const cols = p.columns;
    const row = (r) => {
      const bits = [`<span class="pill line">${th('g2.prog.pb', { n: sign(r.pb) })}</span>`,
        ...cols.map((col) => `<span class="pill line">${esc(termText(col.en, col.fr))} ${esc(String(r.values[col.key]))}</span>`),
        ...(r.cantrips !== undefined ? [`<span class="pill line">${th('g2.prog.cantrips', { n: r.cantrips })}</span>`] : []),
        ...(r.prepared !== undefined ? [`<span class="pill line">${th('g2.prog.prepared', { n: r.prepared })}</span>`] : []),
        ...(r.slots?.length ? [`<span class="pill line">${th('g2.prog.slots', { list: r.slots.join('/') })}</span>`] : []),
        ...(r.pact?.count ? [`<span class="pill line">${th('g2.prog.pact', { n: r.pact.count, lv: r.pact.level })}</span>`] : [])];
      return `<li class="g2-prow${r.current ? ' cur' : ''}${cur && r.level < cur.level ? ' past' : ''}" data-key="pl-${r.level}"${r.current ? ' aria-current="step"' : ''}><span class="g2-plv"><b>${r.level}</b>${r.current ? `<small>${th('g2.prog.now')}</small>` : ''}</span>
        <div class="grow"><div class="g2-pfeat">${r.features.length ? r.features.map((f) => term(f.en, f.fr)).join(', ') : '—'}</div><div class="chips">${bits.join('')}</div></div></li>`;
    };
    return `${ids.length > 1 ? `<div class="chips" role="group" aria-label="${th('g2.prog.class')}">${ids.map((id) => { const k = getClass(id); return `<button type="button" class="chip${id === st.cls ? ' on' : ''}" aria-pressed="${id === st.cls}" data-sa="pcls" data-id="${id}">${esc(termText(k.en, k.fr))}</button>`; }).join('')}</div>` : ''}
      <p class="muted">${th('g2.prog.intro', { name: termText(p.en, p.fr) })}</p><ol class="g2-prog" data-key="prog-${esc(st.cls)}">${p.rows.map(row).join('')}</ol><p class="xsmall muted">${th('g2.srd')}</p>`;
  };
  return flowSheet({ title: () => `${icon('scroll')} ${th('g2.prog.title')}`, wide: true, cls: 'g2-sheet', render, handlers: { pcls: (b, s) => { st.cls = b.dataset.id; s.redraw(); } } });
}

// ------------------------------------------------------------ XP côté joueur
// (la carte XP de la fiche, xpCardHtml, est dans _perso-acces.js : premier paquet ; 2.7)
/** Journal d'XP (xpLog) : lignes (montant, motif, séance, auteur), ajout déclaré par le joueur, retrait d'une ligne. */
export function xpLogFlow(ctx, c0) {
  const render = () => {
    const c = charOf(ctx, c0.id) || c0;
    const own = c.access === 'owner' && ctx.role !== 'guest';
    const d = derive(c.sheet);
    const mode = progressionMode(ctx.campaign);
    const x = xpView(d, mode);
    const list = [...(c.sheet.xpLog || [])].reverse();
    return `<p class="lead"><b>${th('g2.xp.total', { n: ctx.fmtNum(x.total) })}</b>${mode === 'xp' && !x.max ? ` · <span class="muted">${th('g2.xp.nextAt', { next: ctx.fmtNum(x.next), lv: d.level + 1 })}</span>` : ''}</p>
      ${mode === 'xp' ? `<details class="g2-det"><summary>${th('g2.xp.table')}</summary><ol class="g2-xptable">${XP_THRESHOLDS.slice(1).map((v, i) => `<li${i + 1 === d.level ? ' class="cur"' : ''}><span>${th('g2.xp.level', { n: i + 1 })}</span><b class="num">${ctx.fmtNum(v)}</b></li>`).join('')}</ol></details>` : `<p class="hint">${th('g2.xp.milestonesHint')}</p>`}
      ${own ? `<form class="g2-xpadd" data-sf="add"><div class="field"><label for="g2-xpn">${th('g2.xp.amount')}</label><input id="g2-xpn" name="amount" type="number" inputmode="numeric" min="-100000" max="100000" required></div><div class="field grow"><label for="g2-xpr">${th('g2.xp.reason')}</label><input id="g2-xpr" name="reason" maxlength="200" placeholder="${th('g2.xp.reasonPh')}"></div><button type="submit" class="btn primary">${icon('plus')}<span>${th('g2.xp.add')}</span></button><p class="form-err" role="alert"></p></form><p class="hint">${th(ctx.campaign?.tenue?.joueurs ? 'tj2.xp.addHint' : 'g2.xp.addHint')}</p>` : ''}
      ${list.length ? `<ul class="list g2-xplog">${list.map((e) => `<li data-key="x-${esc(e.id)}"><span><b class="num">${e.amount >= 0 ? '+' : '−'}${ctx.fmtNum(Math.abs(e.amount))}</b> ${esc(e.reason || '')}<br><small class="muted">${esc([e.by ? t('g2.xp.by', { name: e.by }) : '', e.session ? t('g2.xp.session', { n: e.session }) : '', e.at ? ctx.fmtDate(e.at, 'medium') : ''].filter(Boolean).join(' · '))}</small></span>${own ? `<button type="button" class="iconbtn" data-sa="rm" data-id="${esc(e.id)}" aria-label="${th('g2.xp.remove', { n: e.amount })}">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>` : `<p class="muted">${th('g2.xp.empty')}</p>`}`;
  };
  return flowSheet({
    title: () => `${icon('star')} ${th('g2.xp.logTitle', { name: c0.name })}`, wide: true, cls: 'g2-sheet', render,
    handlers: {
      add: async (f, s) => {
        const n = Number(f.elements.amount.value);
        if (!Number.isInteger(n) || !n) { f.querySelector('.form-err').textContent = t('g2.xp.badAmount'); f.elements.amount.focus(); return; }
        const res = await act(ctx, charOf(ctx, c0.id) || c0, 'xp', { amount: n, reason: f.elements.reason.value.trim() }, { sound: 'ok' });
        if (res) { s.redraw(); const i = s.el.querySelector('#g2-xpn'); if (i) { i.value = ''; i.focus(); } const r = s.el.querySelector('#g2-xpr'); if (r) r.value = ''; }
      },
      rm: async (b, s) => { await act(ctx, charOf(ctx, c0.id) || c0, 'xp', { remove: b.dataset.id }); s.redraw(); },
    },
  });
}

// ------------------------------------------------------------ prendre un don plus tard (reporté, ou accordé par le MJ)
/** 4.0 (finitions-b) : dons maison publiés (genre « don ») pas encore pris par la fiche. */
function hbFeatsOf(items, sheet) {
  const have = new Set(sheet?.feats || []);
  return (items || []).filter((x) => x.kind === 'don' && x.published !== false && x.ref && !have.has(x.ref));
}
const hbFeatName = (x) => ({ n: x.data.n, ...(x.data.fr ? { fr: x.data.fr } : {}) });
const hbFeatGroup = (list, cur) => (list.length ? `<optgroup label="${th('fb.lvl.hbFeats')}">${list.map((x) => `<option value="${esc(x.ref)}"${cur === x.ref ? ' selected' : ''}>${esc(termText(x.data.n, x.data.fr || x.data.n))}</option>`).join('')}</optgroup>` : '');
function hbFeatText(ctx, list, id) {
  const x = list.find((y) => y.ref === id);
  if (!x) return '';
  const pre = x.data.pre ? `<p><b>${th('fb.lvl.hbPre')}</b> ${esc(x.data.pre)}</p>` : '';
  return `<p class="hint" data-key="hb-feat-hint">${th('fb.lvl.hbFeatHint')}</p><details class="g2-det" open><summary>${th('g2.lvl.featText')}</summary><div class="prose small">${pre}${ctx.md(texte(ctx.lang, x.data, 'd') || '')}</div></details>`;
}

/** Don du SRD hors montée de niveau (action featTake) : amélioration de caractéristique, don général, style de combat, faveur. */
export async function featTakeFlow(ctx, c0) {
  const c = charOf(ctx, c0.id) || c0;
  if (!c?.sheet || c.access !== 'owner') return null;
  const srdClasses = await srdData('srd-classes.json');
  const spells = await srdData('srd-sorts.json');
  // 4.0 (finitions-b) : dons maison publiés de la campagne
  const hbFeats = !ctx.path ? [] : hbFeatsOf(await ctx.api.get(ctx.path('/homebrew?kind=don')).then((r) => r?.items || []).catch(() => []), c.sheet);
  const st = { feat: '', asiMode: 'one', asiA: '', asiB: '', featAsi: '', featSkills: [], featList: '', featAbility: '', featCantrips: [], featSpell: '', error: '' };
  const d0 = derive(c.sheet);
  // N27 : Initié à la magie aussi (avec une liste différente à chaque prise)
  const list = availableFeats(c.sheet);
  const pend = pendingFeats(c.sheet);
  const render = () => {
    const f = FEATS[st.feat];
    const asiAb = f?.asi && st.feat !== 'ability-score-improvement' ? (f.asi.abilities === 'any' ? ABILITIES.map((a) => a.id) : f.asi.abilities) : null;
    const sf = (srdClasses?.feats || []).find((x) => x.id === st.feat);
    const abSel = (name, val) => `<select name="${name}" data-sc="${name}" aria-label="${th('g2.lvl.ability')}"><option value="">—</option>${ABILITIES.map((a) => `<option value="${a.id}"${val === a.id ? ' selected' : ''}${d0.abilities[a.id] >= 20 ? ' disabled' : ''}>${esc(termText(a.en, a.fr))} (${d0.abilities[a.id]})</option>`).join('')}</select>`;
    return `<p class="muted">${th('g2.feat.intro')}</p>
      <div class="field"><label for="g2-ft">${th('g2.lvl.feat')}</label><select id="g2-ft" data-sc="feat" data-autofocus><option value="">—</option>${['general', 'origin', 'fighting-style', 'epic-boon'].map((cat) => `<optgroup label="${th('g2.feat.cat.' + cat)}">${list.filter((x) => x.cat === cat).map((x) => `<option value="${x.id}"${st.feat === x.id ? ' selected' : ''}${x.ok ? '' : ' disabled'}>${esc(termText(x.en, x.fr))}${x.ok ? '' : ` — ${esc(x.errors.map((e) => (ctx.lang === 'en' ? e.en : e.fr)).join(' '))}`}</option>`).join('')}</optgroup>`).join('')}${hbFeatGroup(hbFeats, st.feat)}</select></div>
      ${st.feat === 'ability-score-improvement' ? `<div class="g2-asi">${seg('asiMode', [['one', t('g2.lvl.asiOne')], ['two', t('g2.lvl.asiTwo')]], st.asiMode, t('g2.lvl.asiShort'), { sm: true, sc: 'asiMode' })}<div class="row">${abSel('asiA', st.asiA)}${st.asiMode === 'two' ? abSel('asiB', st.asiB) : ''}</div></div>` : ''}
      ${asiAb ? `<div class="field"><label for="g2-fa">${th('g2.lvl.featAsi')}</label><select id="g2-fa" data-sc="featAsi"><option value="">—</option>${asiAb.map((ab) => `<option value="${ab}"${st.featAsi === ab ? ' selected' : ''}>${esc(abTerm(ab))} (${d0.abilities[ab]})</option>`).join('')}</select></div>` : ''}
      ${featExtra(st.feat, c.sheet, st, spells)}
      ${sf?.d ? `<details class="g2-det"><summary>${th('g2.lvl.featText')}</summary><div class="prose small" lang="${langue(ctx.lang, sf, 'd')}">${ctx.md(texte(ctx.lang, sf, 'd'))}</div></details>` : ''}
      ${hbFeatText(ctx, hbFeats, st.feat)}
      ${pend ? `<p class="hint">${th('g2.feat.slotHint')}</p>` : ''}${st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : ''}
      <div class="row end esp-wiz-f"><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-sa="go"${st.feat ? '' : ' disabled'}>${icon('check')}<span>${th('g2.feat.take')}</span></button></div>`;
  };
  return flowSheet({
    title: () => `${icon('star')} ${th('g2.feat.title', { name: c.name })}`, wide: true, cls: 'g2-sheet', render,
    handlers: {
      feat: (el, s) => { st.feat = el.value; st.featAsi = ''; st.asiA = ''; st.asiB = ''; st.featSkills = []; st.featList = ''; st.featAbility = ''; st.featCantrips = []; st.featSpell = ''; st.error = ''; s.redraw(); },
      asiMode: (el, s) => { st.asiMode = el.value; st.asiB = ''; s.redraw(); },
      asiA: (el, s) => { st.asiA = el.value; s.redraw(); },
      asiB: (el, s) => { st.asiB = el.value; s.redraw(); },
      featAsi: (el, s) => { st.featAsi = el.value; s.redraw(); },
      featSkills: (el, s) => { st.featSkills = el.checked ? [...new Set([...st.featSkills, el.value])] : st.featSkills.filter((x) => x !== el.value); s.redraw(); },
      featList: (el, s) => { st.featList = el.value; st.featCantrips = []; st.featSpell = ''; s.redraw(); },
      featAbility: (el, s) => { st.featAbility = el.value; s.redraw(); },
      featCantrips: (el, s) => { st.featCantrips = el.checked ? [...new Set([...st.featCantrips, el.value])] : st.featCantrips.filter((x) => x !== el.value); s.redraw(); },
      featSpell: (el, s) => { st.featSpell = el.checked ? el.value : ''; s.redraw(); },
      go: async (b, s) => {
        const a = { feat: st.feat };
        const hf = hbFeats.find((x) => x.ref === st.feat);
        if (hf) a.homebrew = hbFeatName(hf); // nom indicatif : le serveur le relit dans la fiche maison
        if (st.feat === 'ability-score-improvement') { const asi = asiFromChoice(st.asiMode, st.asiA, st.asiB); if (!asi) { st.error = t('g2.lvl.err.asi'); s.redraw(); return; } a.asi = asi; } else if (st.featAsi) a.asi = { [st.featAsi]: 1 };
        if (st.featSkills.length) a.skills = [...st.featSkills];
        if (st.feat === 'magic-initiate') {
          const lib = new Map((spells || []).map((r) => [r.id, r]));
          Object.assign(a, { list: st.featList, ability: st.featAbility, spells: { cantrips: st.featCantrips.map((id) => lib.get(id)).filter(Boolean), spell: lib.get(st.featSpell) || null } });
        }
        // une amélioration reportée attend : le don la remplit (pendingFeats)
        if (pend && !['general', 'epic-boon'].includes(FEATS[st.feat]?.cat)) a.slot = true;
        try { applyRule(c.sheet, 'featTake', a, { lang: ctx.lang }); } catch (e) { st.error = e.message; s.redraw(); return; }
        s.close(true);
        await act(ctx, charOf(ctx, c.id) || c, 'featTake', a, { sound: 'ok' });
      },
    },
  });
}

// ------------------------------------------------------------ branchements
// hooks.guidedLevelUp et les actions g2-lvl-open, g2-xp-log, g2-feat, g2-prog : posés par _perso-acces.js (premier paquet),
// qui charge ce fichier au premier geste (2.7, chantier T2)
