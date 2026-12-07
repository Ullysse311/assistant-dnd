/* Fiches des versions de règles de 2014 (2.10, chantier T4 : SRD 5.1, Level Up A5E, Black Flag BFRD et leur contenu
   maison publié) : création guidée et montée de niveau, au téléphone d'abord. Chargé à la demande (morceau à part) par
   _perso-acces.js quand la campagne suit une version classique (création) ou que la fiche porte un instantané de règles
   classique (sheet.rules : montée de niveau).
   - classicCreation(ctx, o) : espèce, historique, classe (compétences, outils, sous-classe du niveau 1), caractéristiques
     (tableau standard, achat de points, 4d6, saisie ; augmentations de l'espèce et, en A5E, de l'historique), équipement
     de départ (options lues dans le texte de la classe, ou l'or), sorts de départ (liste et nombres de la table), puis nom,
     langues, alignement et aperçu. Le moteur (validateClassicCreation) contrôle tout ; le serveur reconstruit la fiche
     depuis les choix (POST …/characters { classic }), jamais depuis une fiche envoyée.
   - classicLevelUp(ctx, c) : PV (fixes ou au dé de vie de la version), aptitudes du niveau (celles que la fiche ne sait pas
     appliquer sont listées « à appliquer à la main »), sous-classe au niveau de la classe, amélioration de caractéristique
     ou don de la version (si le MJ les autorise), sorts de la table, récapitulatif avant → après, puis l'action advance.
   Le multiclassage n'est pas pris en charge dans ces versions : refus clair (MULTICLASS_REFUSED). */
import { t, th, term, termText } from '../core/i18n.js';
import { esc, rand } from '../core/util.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { href, go } from '../core/router.js';
import { isRefHidden } from '../core/ruleset.js';
import {
  derive, apply as applyRule, levelUpOptions, getClass, normSpells, ABILITIES, TOOLS, LANGUAGES, POINT_BUY, STANDARD_ARRAY,
  classicCatalog, classicNeeds, classicPick, classicAbilities, validateClassicCreation, buildClassicCharacter, tableSpells, CLASSIC_LANGUAGES, MULTICLASS_REFUSED,
} from '../../../shared/rules/index.js';
import { dataUrl, rulesetId, rulesetName } from '../../../shared/rulesets.js';
import { act, charsKey } from './_espace.js';
import { pointBuyState, assignStandard, startBase, roll4d6, skillTerm, spellVm, fold } from './_perso-logic.js';
import { flowSheet, seg, pick, stepsHtml, srdData, spellTags, spellLevelText } from './_perso-ui.js';
import {
  CLASSIC_ABS as ABS, classicSteps, classicStepOf, classicChoicesFromState, grantedClassicSkills, classicSpellPool, classicAdvanceArgs, classicLevelErrors, versionFile,
} from './_perso-classique-logic.js';

const abTerm = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const abShort = (id, lang) => { const a = ABILITIES.find((x) => x.id === id); return a ? a.abbr[lang === 'en' ? 'en' : 'fr'] : id; };
const modOf = (v) => Math.floor((Number(v) - 10) / 2);
const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const toolName = (id) => (TOOLS[id] ? termText(TOOLS[id].en, TOOLS[id].fr) : id);
const skillName = (id) => { const s = skillTerm(id); return termText(s.en, s.fr); };
const ALL_LANGS = [...LANGUAGES.standard, ...LANGUAGES.rare];
const langName = (en) => { const l = ALL_LANGS.find((x) => x.en === en); return l ? termText(l.en, l.fr) : en; };
const ALIGNMENTS = [['Lawful Good', 'Loyal Bon'], ['Neutral Good', 'Neutre Bon'], ['Chaotic Good', 'Chaotique Bon'], ['Lawful Neutral', 'Loyal Neutre'], ['Neutral', 'Neutre'],
  ['Chaotic Neutral', 'Chaotique Neutre'], ['Lawful Evil', 'Loyal Mauvais'], ['Neutral Evil', 'Neutre Mauvais'], ['Chaotic Evil', 'Chaotique Mauvais']];
const charOf = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || null;
const toggle = (arr, v, on) => (on ? [...new Set([...arr, v])] : arr.filter((x) => x !== v));
// traits sans règle propre (déjà dans les chiffres de l'espèce) : pas listés
const GENERIC_TRAITS = /^(ability score increases?|age|alignment|size|speed|languages?|subraces?)$/i;
const sortBy = (ctx) => (a, b) => termText(a.en, a.fr).localeCompare(termText(b.en, b.fr), ctx.lang);

/**
 * Données d'une version classique : catalogue (celui du serveur pour la version de la campagne : contenu maison publié,
 * fiches masquées retirées ; sinon calculé ici depuis les données publiques de la version), fiches de sorts (et sorts
 * maison publiés), textes bruts (srd-classes.json de la version), réglage des dons du MJ.
 */
async function loadVersion(ctx, ruleset) {
  let ov = null;
  try { ov = await store.fetch(ctx.path('/classic'), { force: true }); } catch (e) { ov = null; }
  const rs = rulesetId(ruleset || ov?.ruleset);
  const [spells, raw] = await Promise.all([srdData(versionFile(dataUrl, rs, 'srd-sorts.json')), srdData(versionFile(dataUrl, rs, 'srd-classes.json'))]);
  const same = ov?.ruleset === rs && ov?.catalog;
  const lib = [...(Array.isArray(spells) ? spells : []), ...(same ? ov.catalog.homebrewSpells || [] : [])];
  const catalog = same ? ov.catalog : raw?.classes ? classicCatalog(raw, { ruleset: rs, spells: lib }) : null;
  return { ruleset: rs, catalog, spells: lib, raw: raw && !Array.isArray(raw) ? raw : {}, allowFeats: !!ov?.allowFeats && ov?.ruleset === rs };
}
// texte brut d'une fiche de la version (aptitudes, traits) : srd-classes.json, par identifiant de base
const rawOf = (raw, kind, base) => (raw?.[kind] || []).find((x) => x.id === base) || null;
const traitsHtml = (ctx, list, key) => (list || []).map((x, i) => `<div class="prose small" data-key="${esc(key)}-${i}"><p><b>${term(x.n, x.fr)}.</b></p><div lang="en">${ctx.md(x.d || '')}</div></div>`).join('');

// ------------------------------------------------------------ création guidée
/** Création guidée dans une campagne en version classique. o : { name, onDone(personnage) }. */
export async function classicCreation(ctx, o = {}) {
  const v = await loadVersion(ctx, ctx.campaign?.settings?.ruleset);
  const cat = v.catalog;
  if (!cat?.classes?.length) { toast(t('cl.unavailable'), { type: 'error' }); return null; }
  const version = rulesetName(v.ruleset, ctx.lang);
  const st = {
    step: 'species', name: o.name || '', species: '', background: '', backgroundName: '', classId: '', subclass: '', method: 'standard', base: startBase('standard'), rolls: null,
    inc: { species: { plus2: '', plus1: '', picks: [] }, background: { plus2: '', plus1: '', picks: [] } },
    skills: { class: [], background: [], species: [] }, tools: { class: [], background: [] }, languages: [], eqLines: [], eqGold: false,
    cantrips: [], spells: [], spellbook: [], alignment: '', q: '', open: '', busy: false, errors: [],
  };
  const need = () => classicNeeds(cat, { classId: st.classId, species: st.species, background: st.background });
  const picked = () => classicPick(cat, { classId: st.classId, species: st.species, background: st.background });
  const choices = () => classicChoicesFromState(st, need());
  const validate = () => validateClassicCreation(cat, choices(), { spells: v.spells });
  const steps = () => classicSteps(need());
  const labels = { species: t('g2.cr.step.species'), background: t('g2.cr.step.background'), class: t('g2.cr.step.class'), abilities: t('g2.cr.step.abilities'), equipment: t('g2.cr.step.equipment'), spells: t('g2.cr.step.spells'), finish: t('g2.cr.step.finish') };
  const msg = (e) => (ctx.lang === 'en' ? e.en : e.fr);
  const errsFor = (step) => validate().errors.filter((e) => classicStepOf(e) === step);
  const warnsFor = (step) => validate().warnings.filter((e) => classicStepOf(e) === step);
  const optRadio = (name, sc, value, cur, title, sub = '') => `<label class="esp-visopt g2-opt" data-key="${esc(name)}-${esc(value)}"><input type="radio" name="${esc(name)}" value="${esc(value)}" data-sc="${esc(sc)}"${cur === value ? ' checked' : ''}><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`;
  const picks = (name, list, chosen, n, label, granted = new Set()) => `<div class="g2-picks" role="group">${list.map((k) => { const on = chosen.includes(k); const g = granted.has(k); return pick(name, k, esc(label(k)), on, { disabled: g || (!on && chosen.length >= n), sc: name, badge: g ? ` <small class="muted">${th('g2.cr.granted')}</small>` : '' }); }).join('')}</div>`;
  const asiText = (rule) => {
    if (!rule) return '';
    if (rule.guided) return t('cl.cr.asiGuided');
    const fixed = Object.entries(rule.fixed || {}).map(([ab, n]) => `${abShort(ab, ctx.lang)} +${n}`).join(', ');
    const more = rule.choose?.n ? t('cl.cr.asiMore', { n: rule.choose.n, amount: rule.choose.amount || 1 }) : '';
    return t('cl.cr.asi', { list: [fixed, more].filter(Boolean).join(', ') });
  };

  // ------------------------------------------------------------ étape : espèce
  const speciesStep = () => {
    const cards = [...cat.species].sort(sortBy(ctx)).map((s) => {
      const facts = [t('g2.cr.speed', { n: ctx.dist(s.speed) }), s.darkvision ? t('g2.cr.darkvision', { n: ctx.dist(s.darkvision) }) : '', t('g2.cr.size.' + (s.size === 'Small' ? 'Small' : 'Medium')), asiText(s.asi || { guided: true })].filter(Boolean).join(' · ');
      const traits = [...new Set((s.traits || []).filter(([en]) => !GENERIC_TRAITS.test(en)).map(([en, fr]) => termText(en, fr)))];
      return optRadio('species', 'species', s.id, st.species, term(s.en, s.fr), `${esc(facts)}${traits.length ? `<br>${esc(traits.join(', '))}` : ''}`);
    }).join('');
    const { sp } = picked();
    let more = '';
    if (sp) {
      const n = need();
      const parts = [];
      if (n.skills.species?.n) parts.push(`<fieldset class="field" data-key="sp-sk"><legend>${th('cl.cr.speciesSkills', { n: n.skills.species.n })}</legend>${picks('spSkills', n.skills.species.from, st.skills.species, n.skills.species.n, skillName, new Set(n.skills.species.fixed))}</fieldset>`);
      if (n.skills.species?.fixed?.length) parts.push(`<p class="hint">${th('cl.cr.granted', { list: n.skills.species.fixed.map(skillName).join(', ') })}</p>`);
      const r = rawOf(v.raw, 'species', sp.base);
      const parent = r?.of ? rawOf(v.raw, 'species', r.of) : null;
      const seen = new Set();
      const tr = [...(parent?.tr || []), ...(r?.tr || [])].filter((x) => !GENERIC_TRAITS.test(String(x.n || '')) && !seen.has(x.n) && seen.add(x.n));
      if (tr.length) parts.push(`<details class="g2-det" data-key="sp-tr"><summary>${th('cl.cr.traits', { name: termText(sp.en, sp.fr) })}</summary>${traitsHtml(ctx, tr, 'sp-t')}</details>`);
      more = `<section class="g2-sub" data-key="sp-more"><h3>${th('g2.cr.speciesChoices', { name: termText(sp.en, sp.fr) })}</h3>${parts.join('') || `<p class="muted small">${th('g2.cr.noChoice')}</p>`}</section>`;
    }
    return `<div class="stack tight g2-cards" role="radiogroup" aria-label="${th('g2.cr.step.species')}">${cards}</div>${more}`;
  };

  // ------------------------------------------------------------ étape : historique
  const backgroundStep = () => {
    const cards = [...cat.backgrounds].sort(sortBy(ctx)).map((b) => {
      const bits = [
        b.skills.fixed.length ? t('cl.cr.bgSkills', { list: b.skills.fixed.map(skillName).join(', ') }) : '',
        b.skills.choose ? t('cl.cr.bgChoice', { n: b.skills.choose }) : '',
        b.tools.fixed.length ? t('cl.cr.bgTools', { list: b.tools.fixed.map(toolName).join(', ') }) : '',
        b.languages.choose ? t('cl.cr.bgLanguages', { n: b.languages.choose }) : '',
        b.asi ? asiText(b.asi) : '',
        b.gp ? t('g2.cr.gp', { n: b.gp }) : '',
      ].filter(Boolean).join(' · ');
      return optRadio('bg', 'background', b.id, st.background, term(b.en, b.fr), esc(bits));
    }).join('');
    const custom = optRadio('bg', 'background', '__custom', st.background, th('cl.cr.bgCustom'), th('cl.cr.bgCustomHint'));
    const { bg } = picked();
    const parts = [];
    if (st.background === '__custom') parts.push(`<div class="field" data-key="bg-c"><label for="cl-bgc">${th('cl.cr.bgCustomName')}</label><input id="cl-bgc" maxlength="60" value="${esc(st.backgroundName)}" data-si="backgroundName" data-keep="1"></div>`);
    if (bg) {
      const n = need();
      if (n.skills.background?.n) parts.push(`<fieldset class="field" data-key="bg-sk"><legend>${th('cl.cr.bgSkillPick', { n: n.skills.background.n })}</legend>${picks('bgSkills', n.skills.background.from, st.skills.background, n.skills.background.n, skillName, new Set(n.skills.background.fixed))}</fieldset>`);
      if (n.tools.background?.n) parts.push(`<fieldset class="field" data-key="bg-tl"><legend>${th('cl.cr.toolsPick', { n: n.tools.background.n })}</legend>${picks('bgTools', n.tools.background.from, st.tools.background, n.tools.background.n, toolName)}</fieldset>`);
      const r = rawOf(v.raw, 'backgrounds', bg.base);
      if (r?.tr?.length) parts.push(`<details class="g2-det" data-key="bg-tr"><summary>${th('cl.cr.bgText', { name: termText(bg.en, bg.fr) })}</summary>${traitsHtml(ctx, r.tr, 'bg-t')}</details>`);
    }
    return `<div class="stack tight g2-cards" role="radiogroup" aria-label="${th('g2.cr.step.background')}">${cards}${custom}</div>${parts.length ? `<section class="g2-sub" data-key="bg-more">${parts.join('')}</section>` : ''}`;
  };

  // ------------------------------------------------------------ étape : classe
  const classStep = () => {
    const cards = [...cat.classes].sort(sortBy(ctx)).map((c) => optRadio('cls', 'classId', c.id, st.classId, term(c.en, c.fr), esc([
      t('g2.cr.hd', { n: c.hd }), t('cl.cr.saves', { list: (c.saves || []).map((ab) => abShort(ab, ctx.lang)).join(', ') }),
      c.caster ? (c.list ? t('g2.cr.caster') : t('cl.cr.noList')) : t('g2.cr.noCaster')].join(' · ')))).join('');
    const { c } = picked();
    let more = '';
    if (c) {
      const n = need();
      const parts = [`<fieldset class="field" data-key="cl-sk"><legend>${th('cl.cr.classSkills', { n: n.skills.class.n, name: termText(c.en, c.fr) })}</legend><p class="hint">${th('g2.cr.skillsHint', { n: st.skills.class.length, max: n.skills.class.n })}</p>${picks('clSkills', n.skills.class.from, st.skills.class, n.skills.class.n, skillName, grantedClassicSkills(n, st))}</fieldset>`];
      if (n.tools.class?.fixed?.length) parts.push(`<p class="hint" data-key="cl-tf">${th('cl.cr.toolsFixed', { list: n.tools.class.fixed.map(toolName).join(', ') })}</p>`);
      if (n.tools.class?.n) parts.push(`<fieldset class="field" data-key="cl-tl"><legend>${th('cl.cr.toolsPick', { n: n.tools.class.n })}</legend>${picks('clTools', n.tools.class.from.filter((id) => !n.tools.class.fixed.includes(id)), st.tools.class, n.tools.class.n, toolName)}</fieldset>`);
      if (n.subclass) parts.push(`<fieldset class="field" data-key="cl-sub"><legend>${th('cl.cr.subclass', { name: c.subclassName ? termText(c.subclassName.en, c.subclassName.fr) : t('g2.lvl.subclass') })}</legend><div class="stack tight">${n.subclass.map((x) => optRadio('sub', 'subclass', x.id, st.subclass, term(x.en, x.fr))).join('')}</div></fieldset>`);
      const r = rawOf(v.raw, 'classes', c.base);
      const f1 = (r?.f || []).filter((f) => Number(f.lv) === 1 && !f.sub);
      if (f1.length) parts.push(`<details class="g2-det" data-key="cl-f1"><summary>${th('cl.cr.level1', { name: termText(c.en, c.fr) })}</summary>${traitsHtml(ctx, f1, 'cl-f')}</details>`);
      more = `<section class="g2-sub" data-key="cl-more"><h3>${th('g2.cr.classChoices', { name: termText(c.en, c.fr) })}</h3>${parts.join('')}</section>`;
    }
    return `<div class="stack tight g2-cards" role="radiogroup" aria-label="${th('g2.cr.step.class')}">${cards}</div>${more}`;
  };

  // ------------------------------------------------------------ étape : caractéristiques
  const incBlock = (where, rule, name) => {
    if (!rule) return '';
    const sel = st.inc[where];
    const opts = (val, sc, skip) => `<option value="">—</option>${ABS.filter((ab) => ab !== skip).map((ab) => `<option value="${ab}"${val === ab ? ' selected' : ''}>${esc(abTerm(ab))}</option>`).join('')}`;
    let body;
    if (rule.guided) {
      body = `<p class="hint">${th('cl.cr.incGuided')}</p><div class="row g2-bonusrow"><label>${th('g2.cr.plus2')} <select data-sc="inc2" data-w="${where}" aria-label="${th('g2.cr.plus2')}">${opts(sel.plus2, 'inc2')}</select></label>
        <label>${th('g2.cr.plus1')} <select data-sc="inc1" data-w="${where}" aria-label="${th('g2.cr.plus1')}">${opts(sel.plus1, 'inc1', sel.plus2)}</select></label></div>`;
    } else {
      const fixed = Object.entries(rule.fixed || {});
      const ch = rule.choose || { n: 0 };
      body = `${fixed.length ? `<p class="hint">${th('cl.cr.incFixed', { list: fixed.map(([ab, k]) => `${abTerm(ab)} +${k}`).join(', ') })}</p>` : ''}
        ${ch.n ? `<p class="small"><b>${th('cl.cr.incPick', { n: ch.n, amount: ch.amount || 1 })}</b></p><div class="g2-picks">${ABS.filter((ab) => !(ch.exclude || []).includes(ab)).map((ab) => { const on = sel.picks.includes(ab); return pick(`inc-${where}`, ab, esc(abTerm(ab)), on, { disabled: !on && sel.picks.length >= ch.n, sc: 'incPick', extra: ` data-w="${where}"` }); }).join('')}</div>` : ''}`;
    }
    return `<fieldset class="field g2-bonus" data-key="inc-${where}"><legend>${th(where === 'species' ? 'cl.cr.incSpecies' : 'cl.cr.incBackground', { name })}</legend>${body}</fieldset>`;
  };
  const abilitiesStep = () => {
    const ch = choices();
    const pbs = pointBuyState(st.base);
    const inc = (ab) => (Number(ch.increases.species[ab]) || 0) + (Number(ch.increases.background[ab]) || 0);
    const row = (ab) => {
      const val = Number(st.base[ab]) || 0;
      let ctl;
      if (st.method === 'standard') ctl = `<select data-sc="std" data-ab="${ab}" aria-label="${esc(abTerm(ab))}">${STANDARD_ARRAY.map((x) => `<option value="${x}"${x === val ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
      else if (st.method === 'random' && st.rolls) ctl = `<select data-sc="std" data-ab="${ab}" aria-label="${esc(abTerm(ab))}">${[...new Set(st.rolls.map((r) => r.value))].sort((a, b) => b - a).map((x) => `<option value="${x}"${x === val ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
      else if (st.method === 'pointbuy') ctl = `<span class="esp-stepper"><button type="button" class="iconbtn bordered" data-sa="pbdown" data-ab="${ab}"${pbs.can[ab].down ? '' : ' disabled'} aria-label="${th('g2.cr.less', { name: abTerm(ab) })}">${icon('minus')}</button><b class="num" aria-live="polite">${val}</b><button type="button" class="iconbtn bordered" data-sa="pbup" data-ab="${ab}"${pbs.can[ab].up ? '' : ' disabled'} aria-label="${th('g2.cr.more', { name: abTerm(ab) })}">${icon('plus')}</button></span>`;
      else ctl = `<input type="number" inputmode="numeric" min="3" max="18" value="${val || ''}" data-si="abil" data-ab="${ab}" data-keep="1" aria-label="${esc(abTerm(ab))}">`;
      const b = inc(ab);
      const total = Math.min(20, val + b);
      return `<li class="g2-abrow" data-key="ab-${ab}"><span class="g2-abn">${esc(abTerm(ab))}</span><span class="g2-abctl">${ctl}</span><span class="g2-abb">${b ? `+${b}` : ''}</span><b class="g2-abt num">${total} <small>(${sign(modOf(total))})</small></b></li>`;
    };
    const { sp, bg } = picked();
    const n = need();
    return `<fieldset class="field" data-key="method"><legend>${th('g2.cr.method')}</legend>${seg('method', [['standard', t('g2.cr.m.standard')], ['pointbuy', t('g2.cr.m.pointbuy')], ['random', t('g2.cr.m.random')], ['manual', t('g2.cr.m.manual')]], st.method, t('g2.cr.method'), { sc: 'method', sm: true })}
      <p class="hint">${th('g2.cr.mh.' + st.method)}</p></fieldset>
      ${st.method === 'pointbuy' ? `<p class="g2-points${pbs.left === 0 ? ' ok' : ''}" aria-live="polite">${th('g2.cr.pointsLeft', { n: pbs.left ?? '—', max: POINT_BUY.budget })}</p>` : ''}
      ${st.method === 'random' ? `<p class="row wrap"><button type="button" class="btn" data-sa="roll">${icon('dice')}<span>${th(st.rolls ? 'g2.cr.reroll' : 'g2.cr.rollAll')}</span></button>${st.rolls ? `<small class="muted g2-rolls">${esc(st.rolls.map((r) => `${r.value} (${r.dice.join(', ')})`).join(' · '))}</small>` : ''}</p>` : ''}
      <ul class="g2-abs" aria-label="${th('g2.cr.step.abilities')}">${ABS.map(row).join('')}</ul>
      ${sp ? incBlock('species', n.asi.species, termText(sp.en, sp.fr)) : ''}${bg && n.asi.background ? incBlock('background', n.asi.background, termText(bg.en, bg.fr)) : ''}`;
  };

  // ------------------------------------------------------------ étape : équipement
  const equipmentStep = () => {
    const { c, bg } = picked();
    const eq = need().equipment || { lines: [], gold: null };
    const gold = eq.gold ? `<fieldset class="field" data-key="eq-gold"><legend>${th('cl.cr.eqWhich')}</legend>${seg('eqGold', [['kit', t('cl.cr.eqKit')], ['gold', t('cl.cr.eqGold', { n: eq.gold })]], st.eqGold ? 'gold' : 'kit', t('cl.cr.eqWhich'), { sc: 'eqGold', sm: true })}</fieldset>` : '';
    const opt = (i, k, txt) => `<label class="esp-visopt g2-opt" data-key="eq-${i}-${k}"><input type="radio" name="eq-${i}" value="${k}" data-sc="eqLine" data-i="${i}"${Number(st.eqLines[i] ?? 0) === k ? ' checked' : ''}><span><b lang="en">${esc(txt)}</b></span></label>`;
    const lines = st.eqGold ? '' : eq.lines.map((line, i) => (line.options.length > 1
      ? `<fieldset class="field" data-key="eq-l${i}"><legend>${th('cl.cr.eqLine', { n: i + 1 })}</legend><div class="stack tight">${line.options.map((txt, k) => opt(i, k, txt)).join('')}</div></fieldset>`
      : `<p class="g2-eqfixed" data-key="eq-l${i}">${icon('check')} <span lang="en">${esc(line.options[0] || '')}</span></p>`)).join('');
    const bgEq = bg ? `<section class="g2-sub" data-key="eq-bg"><h3>${th('cl.cr.eqBg', { name: termText(bg.en, bg.fr) })}</h3><p class="small" lang="en">${esc(bg.equipment.map((x) => `${x.qty > 1 ? `${x.qty} × ` : ''}${x.name}`).join(', ') || '—')}</p>${bg.gp ? `<p class="small">${esc(t('g2.cr.gp', { n: bg.gp }))}</p>` : ''}</section>` : '';
    return `<h3 class="g2-sub-h">${th('g2.cr.eqClass', { name: c ? termText(c.en, c.fr) : '' })}</h3>${gold}${lines}${bgEq}<p class="hint">${th('cl.cr.eqHint')}</p>`;
  };

  // ------------------------------------------------------------ étape : sorts
  const offeredSpell = (r, chosen) => ctx.role === 'gm' || chosen.includes(r.id) || !isRefHidden('sort', r.id);
  const spellPicks = (name, list, chosen, n) => {
    const q = fold(st.q);
    const shown = list.filter((r) => offeredSpell(r, chosen) && (!q || fold(r.n).includes(q) || fold(r.fr).includes(q) || chosen.includes(r.id))).sort((a, b) => termText(a.n, a.fr).localeCompare(termText(b.n, b.fr), ctx.lang));
    if (!shown.length) return `<p class="muted small">${th('g2.lvl.noSpell')}</p>`;
    return `<div class="g2-splpicks" role="group">${shown.map((r) => { const on = chosen.includes(r.id); const vm = spellVm(r); const k = `${name}-${r.id}`; return `<div class="g2-splpick" data-key="${esc(k)}">${pick(name, r.id, term(vm.en, vm.fr), on, { disabled: !on && chosen.length >= n, sc: name })}<button type="button" class="iconbtn" data-sa="spinfo" data-id="${esc(k)}" aria-expanded="${st.open === k}" aria-label="${th('g2.cr.spellInfo', { name: termText(vm.en, vm.fr) })}">${icon(st.open === k ? 'chevu' : 'chevd')}</button>${st.open === k ? `<div class="g2-spmini">${spellTags(vm)}<p class="small" lang="en">${esc(String(r.d || '').slice(0, 600))}${String(r.d || '').length > 600 ? '…' : ''}</p></div>` : ''}</div>`; }).join('')}</div>`;
  };
  // sorts préparés au niveau 1 : formule de la classe (modificateur + niveau, ou moitié du niveau) avec les valeurs finales
  const prepMax = () => { const { c } = picked(); return c ? tableSpells(c, 1, classicAbilities(cat, choices())) : 0; };
  const spellsStep = () => {
    const sp1 = need().spells;
    if (!sp1) return `<p class="muted">${th('g2.lvl.noSpellChoice')}</p>`;
    const out = [`<div class="g2-filters"><label class="sr" for="cl-q">${th('g2.sp.search')}</label><input id="cl-q" type="search" value="${esc(st.q)}" data-si="q" data-keep="1" placeholder="${th('g2.sp.searchPh')}" autocomplete="off"></div>`];
    if (sp1.list === '*') out.push(`<p class="banner warn small" data-key="sp-free">${icon('bolt')}<span>${th('cl.cr.listFree')}</span></p>`);
    const cans = classicSpellPool(v.spells, sp1.list, { cantrips: true });
    const l1 = classicSpellPool(v.spells, sp1.list, { maxLevel: sp1.maxLevel || 1 });
    if (sp1.cantrips) out.push(`<fieldset class="field" data-key="sp-c"><legend>${th('g2.cr.cantrips', { n: st.cantrips.length, max: sp1.cantrips })}</legend>${spellPicks('cantrips', cans, st.cantrips, sp1.cantrips)}</fieldset>`);
    if (sp1.spellbook) {
      out.push(`<fieldset class="field" data-key="sp-b"><legend>${th('cl.cr.spellbook', { n: st.spellbook.length, max: sp1.spellbook })}</legend>${spellPicks('spellbook', l1, st.spellbook, sp1.spellbook)}</fieldset>`);
      out.push(`<fieldset class="field" data-key="sp-p"><legend>${th('g2.cr.prepared', { n: st.spells.length, max: prepMax() })}</legend><p class="hint">${th('g2.cr.preparedBook')}</p>${spellPicks('spells', l1.filter((r) => st.spellbook.includes(r.id)), st.spells, prepMax())}</fieldset>`);
    } else if (sp1.known) out.push(`<fieldset class="field" data-key="sp-k"><legend>${th('cl.cr.known', { n: st.spells.length, max: sp1.spells })}</legend>${spellPicks('spells', l1, st.spells, sp1.spells)}</fieldset>`);
    else out.push(`<fieldset class="field" data-key="sp-p"><legend>${th('g2.cr.prepared', { n: st.spells.length, max: prepMax() })}</legend>${spellPicks('spells', l1, st.spells, prepMax())}</fieldset>`);
    out.push(`<p class="hint">${th('g2.cr.spellsChange')}</p>`);
    return out.join('');
  };

  // ------------------------------------------------------------ étape : finitions
  const finishStep = () => {
    const n = need();
    const known = new Set(n.languages.fixed);
    const langs = CLASSIC_LANGUAGES.filter((l) => !known.has(l));
    const vd = validate();
    let prev = '';
    if (vd.ok) {
      try { prev = previewHtml(buildClassicCharacter(cat, choices(), { lang: ctx.lang, spells: v.spells }).sheet); } catch (e) { prev = `<p class="banner bad">${esc(e.message)}</p>`; }
    }
    const errs = vd.errors.length ? `<div class="banner bad" role="alert" data-key="errs">${icon('x')}<div><b>${th('g2.cr.toFix')}</b><ul>${vd.errors.map((e) => `<li>${esc(msg(e))} <button type="button" class="btn ghost sm" data-sa="goto" data-step="${classicStepOf(e)}">${th('g2.cr.goto', { step: labels[classicStepOf(e)] })}</button></li>`).join('')}</ul></div></div>` : '';
    const warns = vd.warnings.map((w) => `<li>${esc(msg(w))}</li>`).join('');
    return `<div class="field" data-key="f-name"><label for="cl-name">${th('g2.cr.name')}</label><input id="cl-name" maxlength="80" value="${esc(st.name)}" data-si="name" data-sc="nameDone" data-keep="1" required${st.name ? '' : ' data-autofocus'}></div>
      <fieldset class="field" data-key="f-lang"><legend>${n.languages.n ? th('cl.cr.languages', { n: st.languages.length, max: n.languages.n }) : th('cl.cr.languagesNone')}</legend><p class="hint">${th('g2.cr.languagesHint', { list: [...known].map(langName).join(', ') || '—' })}</p>
        ${n.languages.n ? `<div class="g2-picks">${langs.map((l) => pick('languages', l, esc(langName(l)), st.languages.includes(l), { disabled: !st.languages.includes(l) && st.languages.length >= n.languages.n, sc: 'languages' })).join('')}</div>` : ''}</fieldset>
      <div class="field" data-key="f-al"><label for="cl-al">${th('g2.cr.alignment')}</label><select id="cl-al" data-sc="alignment"><option value="">${th('g2.cr.alignmentNone')}</option>${ALIGNMENTS.map(([en, fr]) => `<option value="${esc(en)}"${st.alignment === en ? ' selected' : ''}>${esc(termText(en, fr))}</option>`).join('')}</select></div>
      ${errs}${warns ? `<ul class="g2-msgs" data-key="warns">${warns}</ul>` : ''}${prev}`;
  };
  const previewHtml = (sheet) => {
    const d = derive(sheet);
    const kv = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
    const saves = ABS.filter((ab) => d.saves[ab].prof).map((ab) => `${esc(abTerm(ab))} ${sign(d.saves[ab].bonus)}`).join(', ');
    const skills = Object.entries(d.skills).filter(([, s]) => s.prof).map(([, s]) => `${esc(termText(s.en, s.fr))} ${sign(s.bonus)}`).join(', ');
    const atks = d.attacks.map((a) => `${esc(ctx.lang === 'en' ? a.nameEn || a.name : termText(a.nameEn || a.name, a.name))} ${sign(a.hit)} · ${esc(a.dmg)}`).join('<br>');
    const manual = d.classic?.manual || [];
    return `<section class="g2-preview card inner" data-key="preview" aria-labelledby="cl-pv-h"><h3 id="cl-pv-h">${icon('shield')}${th('g2.cr.preview')}</h3>
      <dl class="g2-facts">${kv(th('cl.cr.version'), esc(version))}${kv(th('w.perso.hp'), `<b class="num">${d.hp.max}</b>`)}${kv(th('w.perso.ac'), `<b class="num">${d.ac}</b>`)}${kv(esc(termText('Initiative', 'Initiative')), `<b class="num">${sign(d.init)}</b>`)}
        ${kv(th('espace.speed'), esc(ctx.dist(d.speed)))}${kv(esc(termText('Proficiency Bonus', 'Bonus de maîtrise')), sign(d.pb))}
        ${kv(th('g2.cr.abilities'), ABS.map((ab) => `${esc(abShort(ab, ctx.lang))} ${d.abilities[ab]} (${sign(d.mods[ab])})`).join(' · '))}
        ${kv(esc(termText('Saving Throws', 'Jets de sauvegarde')), saves || '—')}${kv(esc(termText('Skills', 'Compétences')), skills || '—')}
        ${kv(th('espace.atk.title'), atks || '—')}${d.spellDc != null ? kv(esc(termText('Spell Save DC', 'DD de sauvegarde des sorts')), `${d.spellDc} · ${esc(termText('Spell Attack', 'Attaque de sort'))} ${sign(d.spellAttack)}`) : ''}
        ${(sheet.spells || []).length ? kv(th('g2.nav.sorts'), sheet.spells.map((x) => esc(termText(x.nameEn, x.name))).join(', ')) : ''}
        ${kv(th('espace.nav.sac'), esc(t('g2.cr.bag', { n: sheet.inventory.length, gp: sheet.money?.gp || 0 })))}
        ${manual.length ? kv(th('cl.manual'), manual.map((m) => esc(termText(m.en, m.fr))).join(', ')) : ''}</dl></section>`;
  };

  // ------------------------------------------------------------ assemblage
  const render = () => {
    const ss = steps();
    const cur = ss.includes(st.step) ? st.step : ss[0];
    const body = { species: speciesStep, background: backgroundStep, class: classStep, abilities: abilitiesStep, equipment: equipmentStep, spells: spellsStep, finish: finishStep }[cur]();
    const i = ss.indexOf(cur);
    const errs = st.errors.length ? `<div class="banner bad" role="alert" data-key="step-err">${icon('x')}<ul>${st.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '';
    const warns = cur !== 'finish' ? warnsFor(cur).map((w) => `<li>${esc(msg(w))}</li>`).join('') : '';
    const last = cur === 'finish';
    const intro = cur === 'species' ? `<p class="banner small cl-ver" data-key="ver">${icon('book')}<span>${th('cl.cr.intro', { name: version })}</span></p>` : '';
    return `${stepsHtml(ss, cur, labels)}<h3 class="g2-steph" tabindex="-1" data-key="h-${cur}">${esc(t('g2.cr.stepOf', { n: i + 1, max: ss.length, name: labels[cur] }))}</h3>
      ${intro}<div class="g2-stepb" data-key="b-${cur}">${body}</div>${warns ? `<ul class="g2-msgs" data-key="w-${cur}">${warns}</ul>` : ''}${errs}
      <div class="row between esp-wiz-f g2-foot">${i > 0 ? `<button type="button" class="btn ghost" data-sa="back">${icon('chevl')}<span>${th('g2.back')}</span></button>` : '<span></span>'}
      ${last ? `<button type="button" class="btn primary" data-sa="create"${st.busy || !validate().ok ? ' disabled' : ''}>${icon('check')}<span>${th('g2.cr.create')}</span></button>` : `<button type="button" class="btn primary" data-sa="next">${icon('chev')}<span>${th('g2.next')}</span></button>`}</div>`;
  };
  const moveTo = (s, step) => { st.step = step; st.errors = []; st.q = ''; st.open = ''; s.redraw(); s.el.querySelector('.sheet-b')?.scrollTo?.(0, 0); setTimeout(() => s.el.querySelector('.g2-steph')?.focus({ preventScroll: true }), 30); };
  const stepCheck = () => {
    const errs = errsFor(st.step).map(msg);
    if (st.step === 'background' && st.background === '__custom' && !st.backgroundName.trim()) errs.push(t('g2.cr.err.customBg'));
    return errs;
  };
  const resetClass = () => { st.skills = { ...st.skills, class: [] }; st.tools = { ...st.tools, class: [] }; st.subclass = ''; st.eqLines = []; st.eqGold = false; st.cantrips = []; st.spells = []; st.spellbook = []; };
  const create = async (s) => {
    if (!validate().ok) { st.errors = validate().errors.map(msg); s.redraw(); return; }
    st.busy = true; s.redraw();
    try {
      // le serveur reconstruit la fiche depuis les choix (catalogue de la campagne) : aucune fiche n'est envoyée
      const c = await api.post(ctx.path('/characters'), { name: st.name.trim(), classic: choices(), shareGroup: 'status', shareGm: 'full' }, { queue: false });
      store.patch(charsKey(ctx), (d) => ({ ...(d || {}), items: [...(d?.items || []).filter((x) => x.id !== c.id), c] }));
      store.invalidate(charsKey(ctx));
      ctx.setCampaignPrefs({ activeCharacter: c.id });
      toast(t('g2.cr.done', { name: c.name }), { type: 'ok', ms: 8000, action: need().spells ? { label: t('g2.nav.sorts'), run: () => go(href({ cid: ctx.cid, view: 'sorts', id: c.id })) } : undefined });
      s.close(c);
      if (o.onDone) o.onDone(c); else go(href({ cid: ctx.cid, view: 'fiche', id: c.id }));
    } catch (e) { st.busy = false; st.errors = [e.message]; s.redraw(); }
  };
  const s = flowSheet({
    title: `${icon('user')} ${th('cl.cr.title', { name: version })}`, wide: true, cls: 'g2-sheet g2-create cl-create', render,
    handlers: {
      next: (b, s2) => { const errs = stepCheck(); if (errs.length) { st.errors = errs; s2.redraw(); s2.el.querySelector('[data-key="step-err"]')?.scrollIntoView?.({ block: 'nearest' }); return; } const ss = steps(); moveTo(s2, ss[Math.min(ss.length - 1, ss.indexOf(st.step) + 1)]); },
      back: (b, s2) => { const ss = steps(); moveTo(s2, ss[Math.max(0, ss.indexOf(st.step) - 1)]); },
      goto: (b, s2) => moveTo(s2, b.dataset.step),
      create: (b, s2) => create(s2),
      species: (el, s2) => { st.species = el.value; st.skills = { ...st.skills, species: [] }; st.inc = { ...st.inc, species: { plus2: '', plus1: '', picks: [] } }; st.languages = []; st.errors = []; s2.redraw(); },
      spSkills: (el, s2) => { st.skills = { ...st.skills, species: toggle(st.skills.species, el.value, el.checked) }; st.skills.class = st.skills.class.filter((x) => x !== el.value); s2.redraw(); },
      background: (el, s2) => { st.background = el.value; st.skills = { ...st.skills, background: [] }; st.tools = { ...st.tools, background: [] }; st.inc = { ...st.inc, background: { plus2: '', plus1: '', picks: [] } }; st.languages = []; st.errors = []; s2.redraw(); },
      backgroundName: (el) => { st.backgroundName = el.value; },
      bgSkills: (el, s2) => { st.skills = { ...st.skills, background: toggle(st.skills.background, el.value, el.checked) }; st.skills.class = st.skills.class.filter((x) => x !== el.value); s2.redraw(); },
      bgTools: (el, s2) => { st.tools = { ...st.tools, background: toggle(st.tools.background, el.value, el.checked) }; s2.redraw(); },
      classId: (el, s2) => { st.classId = el.value; resetClass(); st.errors = []; s2.redraw(); },
      clSkills: (el, s2) => { st.skills = { ...st.skills, class: toggle(st.skills.class, el.value, el.checked) }; s2.redraw(); },
      clTools: (el, s2) => { st.tools = { ...st.tools, class: toggle(st.tools.class, el.value, el.checked) }; s2.redraw(); },
      subclass: (el, s2) => { st.subclass = el.value; s2.redraw(); },
      method: (el, s2) => { st.method = el.value; st.base = startBase(st.method); st.rolls = null; st.errors = []; s2.redraw(); },
      std: (el, s2) => { st.base = assignStandard(st.base, el.dataset.ab, el.value); s2.redraw(); },
      pbup: (b, s2) => { st.base = { ...st.base, [b.dataset.ab]: Math.min(POINT_BUY.max, Number(st.base[b.dataset.ab]) + 1) }; s2.redraw(); },
      pbdown: (b, s2) => { st.base = { ...st.base, [b.dataset.ab]: Math.max(POINT_BUY.min, Number(st.base[b.dataset.ab]) - 1) }; s2.redraw(); },
      roll: (b, s2) => { st.rolls = ABS.map(() => roll4d6(rand)); st.base = Object.fromEntries(ABS.map((ab, i) => [ab, st.rolls[i].value])); s2.redraw(); },
      abil: (el) => { st.base = { ...st.base, [el.dataset.ab]: el.value === '' ? '' : Number(el.value) }; },
      inc2: (el, s2) => { const w = el.dataset.w; const cur = st.inc[w]; st.inc = { ...st.inc, [w]: { ...cur, plus2: el.value, plus1: cur.plus1 === el.value ? '' : cur.plus1 } }; s2.redraw(); },
      inc1: (el, s2) => { const w = el.dataset.w; st.inc = { ...st.inc, [w]: { ...st.inc[w], plus1: el.value } }; s2.redraw(); },
      incPick: (el, s2) => { const w = el.dataset.w; st.inc = { ...st.inc, [w]: { ...st.inc[w], picks: toggle(st.inc[w].picks, el.value, el.checked) } }; s2.redraw(); },
      eqGold: (el, s2) => { st.eqGold = el.value === 'gold'; s2.redraw(); },
      eqLine: (el, s2) => { const lines = [...st.eqLines]; lines[Number(el.dataset.i)] = Number(el.value); st.eqLines = lines; s2.redraw(); },
      q: (el, s2) => { st.q = el.value; s2.redraw(); },
      spinfo: (b, s2) => { st.open = st.open === b.dataset.id ? '' : b.dataset.id; s2.redraw(); },
      cantrips: (el, s2) => { st.cantrips = toggle(st.cantrips, el.value, el.checked); s2.redraw(); },
      spells: (el, s2) => { st.spells = toggle(st.spells, el.value, el.checked); s2.redraw(); },
      spellbook: (el, s2) => { st.spellbook = toggle(st.spellbook, el.value, el.checked); if (!el.checked) st.spells = st.spells.filter((x) => x !== el.value); s2.redraw(); },
      name: (el) => { st.name = el.value; },
      nameDone: (el, s2) => { st.name = el.value; s2.redraw(); },
      languages: (el, s2) => { st.languages = toggle(st.languages, el.value, el.checked); s2.redraw(); },
      alignment: (el, s2) => { st.alignment = el.value; s2.redraw(); },
    },
  });
  // le nom est relu à la saisie : le bouton « Créer » suit (sans redessiner le champ en cours)
  s.el.addEventListener('input', (ev) => { if (ev.target.id === 'cl-name') { const b = s.el.querySelector('[data-sa="create"]'); if (b) b.disabled = st.busy || !validate().ok; } });
  return s;
}

// ------------------------------------------------------------ montée de niveau
/** Montée de niveau d'une fiche classique (sheet.rules) : la table de classe de la version de la fiche. */
export async function classicLevelUp(ctx, c0) {
  const c = charOf(ctx, c0?.id) || c0;
  if (!c?.sheet?.rules || c.access !== 'owner') return null;
  const d0 = derive(c.sheet);
  if (d0.level >= 20) { toast(t('g2.lvl.max'), { type: 'warn' }); return null; }
  const v = await loadVersion(ctx, c.sheet.rules.ruleset);
  const version = rulesetName(c.sheet.rules.ruleset, ctx.lang);
  const feats = v.catalog?.feats || [];
  // références de la version pour le moteur local (le serveur fournit les siennes : jamais celles du navigateur)
  const ref = { feats, allowFeats: v.allowFeats, spells: v.spells.length ? v.spells : undefined };
  const classId = d0.classes[0]?.id;
  const def = getClass(classId);
  const st = { step: 'class', classId, method: 'fixed', roll: '', subclass: '', feat: '', asiMode: 'one', asiA: '', asiB: '', cantrips: [], spells: [], spellbook: [], replaceFrom: '', replaceTo: '', note: '', busy: false, error: '', touched: false };
  const opts = () => (def ? levelUpOptions(c.sheet, classId, { subclass: st.subclass, feats, allowFeats: v.allowFeats }) : null);
  const ch = (kind) => opts()?.choices.find((x) => x.kind === kind);
  const canReplace = () => { const o = opts(); return !!def?.known && o?.classLevel > 1 && normSpells(c.sheet.spells).some((e) => e.classId === classId && e.level > 0); };
  const hasChoices = () => !!(ch('subclass') || ch('feat'));
  const hasSpells = () => !!(ch('cantrips') || ch('spells') || ch('spellbook') || canReplace());
  const steps = () => ['class', ...(hasChoices() ? ['choices'] : []), ...(hasSpells() ? ['spells'] : []), 'recap'];
  const labels = { class: t('g2.lvl.step.class'), choices: t('g2.lvl.step.choices'), spells: t('g2.lvl.step.spells'), recap: t('g2.lvl.step.recap') };
  const die = () => def?.hd || 8;
  const args = () => classicAdvanceArgs(st, { die: die(), spells: v.spells });
  const preview = () => {
    const r = args();
    if (r.error) return { error: t(r.error.key, r.error.vars) };
    try { return { res: applyRule(c.sheet, 'advance', r.args, { lang: ctx.lang, ref }), args: r.args }; } catch (e) { return { error: e.message }; }
  };
  const multi = (c.sheet.classes || []).length > 1;

  const hpBlock = () => {
    const o = opts();
    const err = st.touched ? classicAdvanceArgs(st, { die: die() }).error : null;
    const fixed = o?.hp.fixed ?? 0;
    return `<fieldset class="field g2-hp" data-key="hp"><legend>${th('g2.lvl.hp')}</legend>${seg('method', [['fixed', t('g2.lvl.fixed', { n: fixed })], ['roll', t('g2.lvl.roll', { die: 'd' + die() })]], st.method, t('g2.lvl.hp'), { sc: 'method' })}
      ${st.method === 'fixed' ? `<p class="hint">${th('g2.lvl.fixedHint', { n: fixed })}</p>` : `<div class="row g2-hprow"><label class="sr" for="cl-roll">${th('g2.lvl.rollValue', { die: 'd' + die() })}</label><input id="cl-roll" type="number" inputmode="numeric" min="1" max="${die()}" value="${esc(st.roll)}" data-si="roll" data-keep="1" aria-describedby="cl-hp-err cl-hp-h" aria-invalid="${!!err}"${!st.roll ? ' data-autofocus' : ''}><button type="button" class="btn" data-sa="rollme">${icon('dice')}<span>${th('g2.lvl.rollForMe')}</span></button></div><p class="hint" id="cl-hp-h">${th('g2.lvl.rollHint', { die: 'd' + die(), con: sign(d0.mods.con) })}</p>`}
      <p class="form-err g2-err" id="cl-hp-err" role="alert" aria-live="assertive">${err ? esc(t(err.key, err.vars)) : ''}</p></fieldset>`;
  };
  const featureText = (f) => {
    const r = rawOf(v.raw, 'classes', def?.base);
    const x = (r?.f || []).find((y) => y.n === f.en && Number(y.lv) === Number(f.level) && (!f.sub || y.sub === f.sub)) || (r?.f || []).find((y) => y.n === f.en);
    return x?.d ? `<div class="prose small" lang="en">${ctx.md(x.d)}</div>` : `<p class="muted small">${th('cl.noText')}</p>`;
  };
  const renderClass = () => {
    const o = opts();
    if (multi || o?.multiclassRefused) return `<p class="banner warn" role="alert" data-key="mc">${icon('bolt')}<span>${esc(ctx.lang === 'en' ? MULTICLASS_REFUSED.en : MULTICLASS_REFUSED.fr)}</span></p>`;
    const manual = new Set((o?.manual || []).map((f) => f.en));
    const cols = (o?.cols || []).filter((x) => x.before !== x.v);
    return `<p class="muted">${th('g2.lvl.intro', { from: d0.level, to: d0.level + 1 })}</p>
      <p class="banner small cl-ver" data-key="ver">${icon('book')}<span>${th('cl.lvl.version', { name: version })}</span></p>
      ${o ? `${hpBlock()}<section class="g2-gain" data-key="gain"><h3>${th('g2.lvl.gains', { name: termText(o.en, o.fr), n: o.classLevel })}</h3>
        ${o.features.length ? `<div class="stack tight">${o.features.map((f, i) => `<details class="g2-det" data-key="lf-${i}"><summary>${term(f.en, f.fr)}${manual.has(f.en) ? ` <span class="pill warn">${th('cl.manualShort')}</span>` : ''}</summary>${featureText({ ...f, level: o.classLevel })}</details>`).join('')}</div>` : `<p class="muted small">${th('g2.lvl.noFeature')}</p>`}
        ${manual.size ? `<p class="hint">${th('cl.lvl.manualHint')}</p>` : ''}
        ${cols.length ? `<h4 class="ou-h4">${th('cl.lvl.table')}</h4><ul class="g2-recap">${cols.map((x) => `<li><span lang="en">${esc(x.n)}</span><span class="g2-ba"><span class="muted">${esc(x.before)}</span> → <b>${esc(x.v)}</b></span></li>`).join('')}</ul>` : ''}</section>` : ''}`;
  };
  const featBlock = (fc) => {
    const abSel = (name, val) => `<select name="${name}" data-sc="${name}" aria-label="${th('g2.lvl.ability')}"><option value="">—</option>${ABILITIES.map((a) => { const cur = d0.abilities[a.id]; return `<option value="${a.id}"${val === a.id ? ' selected' : ''}${cur >= 20 ? ' disabled' : ''}>${esc(termText(a.en, a.fr))} (${cur})</option>`; }).join('')}</select>`;
    const list = fc.feats || [];
    const okFeat = (id) => { const f = feats.find((x) => x.id === id); return (!f?.min || f.min.any.some((ab) => (Number(d0.abilities[ab]) || 10) >= f.min.score)) && (!f?.level || d0.level + 1 >= f.level); }; // revue 2.10 : prérequis de niveau (A5E)
    const owned = new Set((c.sheet.build?.classicFeats || []).map((x) => x.id));
    const isFeat = st.feat && !['asi', 'later'].includes(st.feat);
    return `<fieldset class="field g2-feat" data-key="feat"><legend>${th(list.length ? 'g2.lvl.asiOrFeat' : 'cl.lvl.asi')}</legend><p class="hint">${th('cl.lvl.asiHint')}</p>
      <div class="stack tight" role="radiogroup" aria-label="${th('cl.lvl.asi')}">
        <label class="esp-visopt" data-key="f-asi"><input type="radio" name="feat" value="asi" data-sc="feat"${st.feat === 'asi' ? ' checked' : ''}><span><b>${term('Ability Score Improvement', 'Amélioration de caractéristique')}</b><small>${th('g2.lvl.asiShort')}</small></span></label>
        ${st.feat === 'asi' ? `<div class="g2-asi">${seg('asiMode', [['one', t('g2.lvl.asiOne')], ['two', t('g2.lvl.asiTwo')]], st.asiMode, t('g2.lvl.asiShort'), { sm: true, sc: 'asiMode' })}<div class="row">${abSel('asiA', st.asiA)}${st.asiMode === 'two' ? abSel('asiB', st.asiB) : ''}</div></div>` : ''}
        ${list.length ? `<label class="esp-visopt" data-key="f-other"><input type="radio" name="feat" value="${isFeat ? esc(st.feat) : '__pick'}" data-sc="feat"${isFeat ? ' checked' : ''}><span><b>${th('cl.lvl.versionFeat')}</b><small>${th('cl.lvl.versionFeatHint')}</small></span></label>
        ${isFeat ? `<div class="field"><label for="cl-featsel">${th('g2.lvl.feat')}</label><select id="cl-featsel" data-sc="featsel"><option value="__pick">—</option>${[...list].sort(sortBy(ctx)).map((x) => { const ok = okFeat(x.id) && !owned.has(x.id); return `<option value="${esc(x.id)}"${st.feat === x.id ? ' selected' : ''}${ok ? '' : ' disabled'}>${esc(termText(x.en, x.fr))}${x.pre ? ` — ${esc(t('cl.lvl.prereq', { pre: x.pre }))}` : ''}${owned.has(x.id) ? ` — ${esc(t('g2.lvl.already'))}` : ''}</option>`; }).join('')}</select>${featText(st.feat)}</div>` : ''}` : `<p class="hint" data-key="f-off">${th('cl.lvl.featsOff')}</p>`}
        <label class="esp-visopt" data-key="f-later"><input type="radio" name="feat" value="later" data-sc="feat"${st.feat === 'later' ? ' checked' : ''}><span><b>${th('g2.lvl.later')}</b><small>${th('g2.lvl.laterHint')}</small></span></label>
      </div></fieldset>`;
  };
  const featText = (id) => { const f = (v.raw?.feats || []).find((x) => x.id === id); return f?.d ? `<details class="g2-det"><summary>${th('g2.lvl.featText')}</summary><div class="prose small" lang="en">${ctx.md(f.d)}</div></details>` : ''; };
  const renderChoices = () => {
    const out = [];
    const sc = ch('subclass');
    if (sc) out.push(`<fieldset class="field" data-key="ch-sub"><legend>${sc.name ? term(sc.name.en, sc.name.fr) : th('g2.lvl.subclass')}</legend><div class="stack tight">${sc.options.map((x) => `<label class="esp-visopt" data-key="sub-${esc(x.id)}"><input type="radio" name="sub" value="${esc(x.id)}" data-sc="sub"${st.subclass === x.id ? ' checked' : ''}><span><b>${term(x.en, x.fr)}</b></span></label>`).join('')}</div></fieldset>`);
    const fc = ch('feat');
    if (fc) out.push(featBlock(fc));
    out.push(`<div class="field" data-key="ch-note"><label for="cl-note">${th('g2.lvl.note')}</label><textarea id="cl-note" rows="2" maxlength="300" data-si="note" data-keep="1">${esc(st.note)}</textarea></div>`);
    return out.join('');
  };
  const offered = (r, chosen) => ctx.role === 'gm' || chosen.includes(r.id) || !isRefHidden('sort', r.id);
  const spellPicks = (name, list, chosen, n) => {
    const shown = list.filter((r) => offered(r, chosen)).sort((a, b) => a.lvl - b.lvl || termText(a.n, a.fr).localeCompare(termText(b.n, b.fr), ctx.lang));
    return shown.length ? `<div class="g2-splpicks">${shown.map((r) => { const on = chosen.includes(r.id); const vm = spellVm(r); return pick(name, r.id, `${term(vm.en, vm.fr)} <small class="muted">${esc(spellLevelText(vm.level))}</small>`, on, { disabled: !on && chosen.length >= n, sc: name }); }).join('')}</div>` : `<p class="muted small">${th('g2.lvl.noSpell')}</p>`;
  };
  const renderSpells = () => {
    const o = opts();
    const sp = o.spells || {};
    const mine = normSpells(c.sheet.spells).filter((e) => e.classId === classId);
    const has = new Set(mine.map((e) => e.id));
    const list = sp.list || '*';
    const out = [];
    if (list === '*') out.push(`<p class="banner warn small" data-key="sp-free">${icon('bolt')}<span>${th('cl.cr.listFree')}</span></p>`);
    const cans = classicSpellPool(v.spells, list, { cantrips: true }).filter((r) => !has.has(r.id));
    const lvl = classicSpellPool(v.spells, list, { maxLevel: sp.maxLevel || 1 }).filter((r) => !has.has(r.id));
    if (ch('cantrips')) out.push(`<fieldset class="field" data-key="sp-c"><legend>${th('g2.lvl.newCantrips', { n: ch('cantrips').n })}</legend>${spellPicks('cantrips', cans, st.cantrips, ch('cantrips').n)}</fieldset>`);
    if (ch('spells')) out.push(`<fieldset class="field" data-key="sp-s"><legend>${th('cl.lvl.newKnown', { n: ch('spells').n, max: sp.maxLevel })}</legend>${spellPicks('spells', lvl, st.spells, ch('spells').n)}</fieldset>`);
    if (ch('spellbook')) out.push(`<fieldset class="field" data-key="sp-b"><legend>${th('g2.lvl.newBook', { n: ch('spellbook').n, max: sp.maxLevel })}</legend>${spellPicks('spellbook', lvl, st.spellbook, ch('spellbook').n)}</fieldset>`);
    if (canReplace()) {
      const from = mine.filter((e) => e.level > 0 && !e.always);
      const to = lvl.filter((r) => !st.spells.includes(r.id));
      out.push(`<fieldset class="field g2-replace" data-key="sp-r"><legend>${th('g2.lvl.replace')}</legend><p class="hint">${th('cl.lvl.replaceHint')}</p>
        <div class="g2-replrow"><div class="field"><label for="cl-rf">${th('g2.lvl.replaceFrom')}</label><select id="cl-rf" data-sc="replaceFrom"><option value="">${th('g2.lvl.replaceNone')}</option>${from.map((e) => `<option value="${esc(e.id)}"${st.replaceFrom === e.id ? ' selected' : ''}>${esc(termText(e.nameEn, e.name))}</option>`).join('')}</select></div>
        <div class="field"><label for="cl-rt">${th('g2.lvl.replaceTo')}</label><select id="cl-rt" data-sc="replaceTo"${st.replaceFrom ? '' : ' disabled'}><option value="">—</option>${to.map((r) => `<option value="${esc(r.id)}"${st.replaceTo === r.id ? ' selected' : ''}>${esc(termText(r.n, r.fr))} · ${esc(spellLevelText(r.lvl))}</option>`).join('')}</select></div></div></fieldset>`);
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
    const fmt = (c2) => (c2.key.startsWith('saves.') || c2.key.startsWith('skills.') || c2.key === 'init' || c2.key === 'pb' ? [c2.before, c2.after].map((x) => (typeof x === 'number' ? sign(x) : val(x))) : [val(c2.before), val(c2.after)]);
    const changes = rc ? rc.changes.map((c2) => { const [b, a] = fmt(c2); return `<li data-key="rc-${esc(c2.key)}"><span>${esc(termText(c2.en, c2.fr))}</span><span class="g2-ba"><span class="muted">${esc(b)}</span> → <b>${esc(a)}</b></span></li>`; }).join('') : '';
    const infos = (r.msgs || []).filter((m) => m && m.m);
    return `<p class="lead"><b>${esc(r.q)}</b></p>${r.d ? `<p class="small">${esc(r.d)}</p>` : ''}
      ${changes ? `<h3>${th('g2.lvl.changes')}</h3><ul class="g2-recap">${changes}</ul>` : ''}
      ${infos.length ? `<ul class="g2-msgs">${infos.map((m) => `<li class="${m.t === 'warn' ? 'warn' : ''}">${icon(m.t === 'warn' ? 'bolt' : 'check')}<span>${esc(m.m)}</span></li>`).join('')}</ul>` : ''}`;
  };
  const render = () => {
    const ss = steps();
    const cur = ss.includes(st.step) ? st.step : ss[0];
    let body;
    let p = null;
    if (cur === 'class') body = renderClass();
    else if (cur === 'choices') body = renderChoices();
    else if (cur === 'spells') body = renderSpells();
    else { p = preview(); body = recapHtml(p); }
    const i = ss.indexOf(cur);
    const last = cur === 'recap';
    const blocked = multi || opts()?.multiclassRefused;
    const err = st.error ? `<p class="form-err" role="alert">${esc(st.error)}</p>` : '';
    return `${stepsHtml(ss, cur, labels)}<h3 class="g2-steph" tabindex="-1" data-key="h-${cur}">${esc(t('g2.cr.stepOf', { n: i + 1, max: ss.length, name: labels[cur] }))}</h3><div class="g2-stepb" data-key="b-${cur}">${body}</div>${err}
      <div class="row between esp-wiz-f g2-foot">${i > 0 ? `<button type="button" class="btn ghost" data-sa="back">${icon('chevl')}<span>${th('g2.back')}</span></button>` : '<span></span>'}
      ${last ? `<button type="button" class="btn primary" data-sa="go"${p && !p.error && !st.busy ? '' : ' disabled'}>${icon('levelup')}<span>${th('g2.lvl.go')}</span></button>` : `<button type="button" class="btn primary" data-sa="next"${blocked ? ' disabled' : ''}>${icon('chev')}<span>${th('g2.next')}</span></button>`}</div>`;
  };
  const focusStep = (s2) => { s2.el.querySelector('.sheet-b')?.scrollTo?.(0, 0); setTimeout(() => s2.el.querySelector('.g2-steph')?.focus({ preventScroll: true }), 30); };
  const updateErr = (s2) => {
    const r = classicAdvanceArgs(st, { die: die() });
    const el = s2.el.querySelector('#cl-hp-err');
    if (el) el.textContent = st.touched && r.error ? t(r.error.key, r.error.vars) : '';
    s2.el.querySelector('#cl-roll')?.setAttribute('aria-invalid', String(!!(st.touched && r.error)));
  };
  const s = flowSheet({
    title: `${icon('levelup')} ${th('g2.lvl.title', { name: c.name })}`, wide: true, cls: 'g2-sheet g2-lvl cl-lvl', render,
    handlers: {
      method: (el, s2) => { st.method = el.value; s2.redraw(); },
      roll: (el, s2) => { st.roll = el.value; if (st.touched) updateErr(s2); },
      rollme: (b, s2) => { st.roll = String(rand(die())); st.touched = true; s2.redraw(); },
      sub: (el, s2) => { st.subclass = el.value; s2.redraw(); },
      feat: (el, s2) => { st.feat = el.value; s2.redraw(); },
      featsel: (el, s2) => { st.feat = el.value || '__pick'; s2.redraw(); },
      asiMode: (el, s2) => { st.asiMode = el.value; st.asiB = ''; s2.redraw(); },
      asiA: (el, s2) => { st.asiA = el.value; s2.redraw(); },
      asiB: (el, s2) => { st.asiB = el.value; s2.redraw(); },
      note: (el) => { st.note = el.value; },
      cantrips: (el, s2) => { st.cantrips = toggle(st.cantrips, el.value, el.checked); s2.redraw(); },
      spells: (el, s2) => { st.spells = toggle(st.spells, el.value, el.checked); s2.redraw(); },
      spellbook: (el, s2) => { st.spellbook = toggle(st.spellbook, el.value, el.checked); s2.redraw(); },
      replaceFrom: (el, s2) => { st.replaceFrom = el.value; st.replaceTo = ''; s2.redraw(); },
      replaceTo: (el, s2) => { st.replaceTo = el.value; s2.redraw(); },
      next: (b, s2) => {
        if (st.step === 'class') {
          st.touched = true;
          const r = classicAdvanceArgs(st, { die: die() });
          if (r.error) { updateErr(s2); s2.el.querySelector('#cl-roll')?.focus(); return; }
        }
        const errs = classicLevelErrors(st, opts(), st.step);
        if (errs.length) { st.error = errs.map((e) => t(e.key, e.vars)).join(' '); s2.redraw(); return; }
        st.error = '';
        const ss = steps();
        st.step = ss[Math.min(ss.length - 1, ss.indexOf(st.step) + 1)];
        s2.redraw(); focusStep(s2);
      },
      back: (b, s2) => { const ss = steps(); st.step = ss[Math.max(0, ss.indexOf(st.step) - 1)]; st.error = ''; s2.redraw(); focusStep(s2); },
      go: async (b, s2) => {
        const p = preview();
        if (p.error) { st.error = p.error; s2.redraw(); return; }
        st.busy = true; s2.redraw();
        const res = await act(ctx, c, 'advance', p.args, { sound: 'ok', ref }).catch((e) => { st.busy = false; st.error = e.message; s2.redraw(); return null; });
        if (!res) { st.busy = false; s2.redraw(); return; }
        s2.close(true);
      },
    },
  });
  return s;
}
