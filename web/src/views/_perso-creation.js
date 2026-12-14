/* Chantier G2 : création guidée complète d'un personnage (vision B1), au téléphone d'abord.
   Étapes : espèce (et ses choix), historique (don d'origine, outil), classe (compétences, outils, Ordre divin ou primitif,
   style de combat), caractéristiques (tableau standard, achat de 27 points, tirage 4d6 ou saisie, augmentations de
   l'historique), équipement de départ (options du SRD → objets v2 du sac, armes et armure équipées), sorts de départ
   (et Initié à la magie), puis langues, nom, passé facultatif (tables originales de _passe-logic.js, versé dans les notes
   de la fiche) et aperçu final. Tout est contrôlé par le moteur (validateCreation) et construit
   par buildCharacter ; les « conseils pour débuter » sont des textes d'aide ou les recommandations du SRD lui-même.
   La saisie libre (personnage existant) et le suivi léger restent dans l'assistant court de _espace-flows.js. */
import { t, th, term, termText } from '../core/i18n.js';
import { esc, rand } from '../core/util.js';
import { icon } from '../core/icons.js';
import { toast, announce } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { href, go } from '../core/router.js';
import {
  derive, CLASSES, getClass, SPECIES, SPECIES_ORIGINS, speciesOrigin, BACKGROUNDS, CLASS_START, STANDARD_ARRAY, STANDARD_ARRAY_BY_CLASS, POINT_BUY,
  ITEMS, PACKS, TOOLS, LANGUAGES, FEATS, SPELLCASTING, cantripsMax, preparedMax, validateCreation, ABILITIES, BONUS_CANTRIPS,
  DRACONIC_ANCESTRIES, ELVEN_LINEAGES, GNOMISH_LINEAGES, GIANT_ANCESTRIES, FIENDISH_LEGACIES, CLASS_OPTIONS, level1Choices,
} from '../../../shared/rules/index.js';
import { charsKey } from './_espace.js';
import {
  creationSteps, choicesFromState, stepOfError, pointBuyState, assignStandard, arrangeLike, startBase, roll4d6, finalSheet, needsMagicInitiate,
  skillTerm, spellVm, fold,
} from './_perso-logic.js';
import { flowSheet, seg, pick, stepsHtml, srdData, spellTags } from './_perso-ui.js';
import { texte, langue, sousListe } from '../core/srd-vf.js';
import { knownText } from './_traductions-logic.js'; // 4.2 (traductions) : botte d'arme dans la langue du joueur
/** 4.2 (contenu-bilingue) : traits d'une espèce ou d'un historique maison, textes de sa traduction dans la langue du lecteur. */
const hbTraits = (ctx, data) => sousListe(ctx.lang, data, 'tr').map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x ? { ...x, d: texte(ctx.lang, x, 'd') } : {}));
import { peekKnown } from './_peek.js';
import { PARTS, MAX_EVENTS, MAX_LINE, MAX_EXTRA, rollPart, rollStory, emptyStory, hasStory, storyMarkdown } from './_passe-logic.js';
import { isRefHidden } from '../core/ruleset.js';
import { trinketRows, drawTrinket, trinketText, trinketItem } from '../../../shared/babioles.js'; // 4.0 (atelier-import) : babiole tirée à la création
import { missingBox, openMissing } from './_manque.js'; // 4.1 : « Il me manque une option » (contenu maison du joueur)
import { withHomebrewSpells } from './_manque-logic.js';

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const abTerm = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const abShort = (id, lang) => { const a = ABILITIES.find((x) => x.id === id); return a ? a.abbr[lang === 'en' ? 'en' : 'fr'] : id; };
const modOf = (v) => Math.floor((Number(v) - 10) / 2);
const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const SKILLS_ALL = ['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature',
  'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival'];
const HOLY = ['amulet', 'emblem', 'reliquary'];
const ALIGNMENTS = [['Lawful Good', 'Loyal Bon'], ['Neutral Good', 'Neutre Bon'], ['Chaotic Good', 'Chaotique Bon'], ['Lawful Neutral', 'Loyal Neutre'], ['Neutral', 'Neutre'],
  ['Chaotic Neutral', 'Chaotique Neutre'], ['Lawful Evil', 'Loyal Mauvais'], ['Neutral Evil', 'Neutre Mauvais'], ['Chaotic Evil', 'Chaotique Mauvais']];
const CHOICE_LISTS = { ancestry: DRACONIC_ANCESTRIES, lineage: null, giant: GIANT_ANCESTRIES, legacy: FIENDISH_LEGACIES };
const itemName = (id) => { const it = ITEMS[id] || PACKS[id]; return it ? termText(it.en, it.fr) : id; };
const cap = (x) => String(x || '').replace(/^./, (m) => m.toUpperCase());

/** Création guidée. o : { name, onDone(personnage) }. */
export async function guidedCreation(ctx, o = {}) {
  const [srdSpells, equipment, srdClasses, trinketData] = await Promise.all([srdData('srd-sorts.json'), srdData('srd-equipement.json'), srdData('srd-classes.json'), srdData('babioles.json')]);
  const trinkets = trinketRows(trinketData, ctx.campaign?.settings?.babioles || null); // table du SRD et babioles du MJ
  // 4.0 (atelier-import) : historiques maison publiés de la campagne, proposés comme « autre historique » (nom et texte)
  // 4.0 (finitions-b) : espèces maison publiées, proposées avec les espèces du SRD (taille et vitesse appliquées, traits en texte)
  const hbOf = (kind) => (ctx.path ? api.get(ctx.path(`/homebrew?kind=${kind}`)).then((r) => (r?.items || []).filter((x) => x.kind === kind && x.published !== false)).catch(() => []) : Promise.resolve([]));
  let hbBackgrounds = [], hbSpecies = [], hbFeats = [], hbOrigin = [], spells = srdSpells || [], lib = new Map();
  // 4.1 : relu après chaque fiche créée par « Il me manque une option » ; sorts maison publiés proposés avec ceux du SRD
  const loadHb = async () => {
    const [b, sp, f, so] = await Promise.all([hbOf('historique'), hbOf('espece'), hbOf('don'), hbOf('sort')]);
    hbBackgrounds = b; hbSpecies = sp; hbFeats = f;
    // dons maison d'origine (type « Origin » / « Origine ») : proposés pour Polyvalent (humain)
    hbOrigin = hbFeats.filter((x) => /orig/i.test(String(x.data.ty || '')));
    spells = withHomebrewSpells(srdSpells || [], so);
    lib = new Map(spells.map((r) => [r.id, r]));
  };
  await loadHb();
  const st = {
    step: 'species', name: o.name || '', species: '', origin: {}, background: '', customBackground: '', bonusMode: '21', bonus: {}, backgroundTool: '',
    classId: '', skills: [], tools: [], options: {}, fightingStyle: '', method: 'standard', base: startBase('standard'), rolls: null,
    eqClass: 'A', eqBg: 'A', instrument: '', holySymbol: '', monkTool: '', cantrips: [], spells: [], spellbook: [],
    feat: { cantrips: [], spell: '', ability: '' }, versatile: { list: '', cantrips: [], spell: '', ability: '', skills: [] }, languages: [], alignment: '',
    expertise: [], classLanguages: [], masteries: [], invocation: '', // N3 : choix du niveau 1 des aptitudes de classe
    story: emptyStory(), storyExtra: '', storyPrev: null, // passé du personnage (facultatif) → notes de la fiche
    hbBackground: '', // historique maison choisi (identifiant de la fiche), sinon ''
    speciesHb: null, // 4.0 (finitions-b) : espèce maison choisie : { n, fr, sz, spd } (st.species vaut alors « hb-… »)
    trinket: null, // babiole tirée (facultatif) : { roll, die, row }, rejoint le sac
    q: '', busy: false, errors: [], open: '',
  };
  // passé : idées tirées selon l'espèce, la classe et l'historique, mises en forme pour les notes de la fiche
  const storyFrom = () => ({ species: st.species, classId: st.classId, background: st.background });
  const storyRng = () => (rand(1e9) - 1) / 1e9; // rand(n) donne un entier de 1 à n ; les tables attendent [0, 1)
  const storyNotes = () => storyMarkdown(st.story, { title: t('ps.title'), label: (p) => t('ps.part.' + p), extra: st.storyExtra });
  // fiches masquées par le MJ (settings.hiddenRefs) : ni proposées ni conseillées à un joueur
  const offered = (kind, id) => ctx.role === 'gm' || !isRefHidden(kind, id);
  const choices = () => {
    const ch = choicesFromState({ ...st, notes: storyNotes() });
    // Initié à la magie : historique (Acolyte → clerc, Sage → magicien) ou Polyvalent (humain)
    const mi = needsMagicInitiate(st);
    if (!mi.some((x) => x.where === 'background')) delete ch.feat;
    if (st.species !== 'human' || !st.origin.versatileFeat) delete ch.versatile;
    else if (st.origin.versatileFeat !== 'magic-initiate' && st.origin.versatileFeat !== 'skilled') delete ch.versatile;
    if (st.classId !== 'fighter') delete ch.fightingStyle;
    if (st.speciesHb && String(st.species).startsWith('hb-')) ch.speciesHb = { ...st.speciesHb };
    const vh = hbOrigin.find((x) => x.ref === st.origin.versatileFeat);
    if (vh && st.species === 'human') ch.versatileHb = { n: vh.data.n, ...(vh.data.fr ? { fr: vh.data.fr } : {}) };
    return ch;
  };
  const validate = () => validateCreation(choices(), { spells });
  const steps = () => creationSteps(st);
  const labels = { species: t('g2.cr.step.species'), background: t('g2.cr.step.background'), class: t('g2.cr.step.class'), abilities: t('g2.cr.step.abilities'), equipment: t('g2.cr.step.equipment'), spells: t('g2.cr.step.spells'), finish: t('g2.cr.step.finish') };
  const errsFor = (step) => validate().errors.filter((e) => stepOfError(e) === step);
  const warnsFor = (step) => validate().warnings.filter((e) => stepOfError(e) === step);
  const msg = (e) => (ctx.lang === 'en' ? e.en : e.fr);
  const tip = (key, vars) => `<p class="g2-tip">${icon('spark')}<span><b>${th('g2.tip')}</b> ${th(key, vars)}</span></p>`;
  const optRadio = (name, sc, value, cur, title, sub = '', extra = '', peek = '') => `<label class="esp-visopt g2-opt" data-key="${esc(name)}-${esc(value)}"${peek}><input type="radio" name="${esc(name)}" value="${esc(value)}" data-sc="${esc(sc)}"${cur === value ? ' checked' : ''}${extra}><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`;

  // ------------------------------------------------------------ étape : espèce
  const speciesStep = () => {
    const list = Object.values(SPECIES).filter((s) => offered('espece', s.id) || st.species === s.id).sort((a, b) => termText(a.en, a.fr).localeCompare(termText(b.en, b.fr), ctx.lang));
    const cards = list.map((s) => {
      const o2 = SPECIES_ORIGINS[s.id] || {};
      const facts = [t('g2.cr.speed', { n: ctx.lang === 'en' ? `${s.speed} ft` : `${String(s.speed * 0.3).replace('.', ',')} m` }), o2.darkvision ? t('g2.cr.darkvision', { n: ctx.lang === 'en' ? `${o2.darkvision} ft` : `${String(o2.darkvision * 0.3).replace('.', ',')} m` }) : '', (o2.sizes || []).map((x) => t('g2.cr.size.' + x)).join(' / ')].filter(Boolean).join(' · ');
      return optRadio('species', 'species', s.id, st.species, term(s.en, s.fr), `${esc(facts)}<br>${(o2.traits || []).map(([en, fr]) => esc(termText(en, fr))).join(', ')}`, '', peekKnown(ctx, 'espece', s.id, [s.en]));
    }).join('');
    // 4.0 (finitions-b) : espèces maison de la campagne (référence « hb-… »)
    const hbSize = (sz) => (/\b(small|petite?)\b/i.test(sz) ? t('g2.cr.size.Small') : /\b(medium|moyenne?)\b/i.test(sz) ? t('g2.cr.size.Medium') : sz);
    const hbFacts = (d) => [d.spd ? t('g2.cr.speed', { n: ctx.lang === 'en' ? `${d.spd} ft` : `${String(d.spd * 0.3).replace('.', ',')} m` }) : '', hbSize(String(d.sz || ''))].filter(Boolean).join(' · ');
    const hbCards = hbSpecies.map((x) => optRadio('species', 'species', x.ref, st.species, `${term(x.data.n, x.data.fr || x.data.n)} <span class="pill line">${th('ai.sheet.hb')}</span>`, esc(hbFacts(x.data)))).join('');
    let more = '';
    const hbSp = hbSpecies.find((x) => x.ref === st.species);
    if (hbSp) more = `<section class="g2-sub" data-key="sp-hb"><h3>${th('g2.cr.speciesChoices', { name: termText(hbSp.data.n, hbSp.data.fr || hbSp.data.n) })}</h3><p class="hint">${th('fb.cr.hbSpecies')}</p><div class="prose small">${ctx.md(texte(ctx.lang, hbSp.data, 'd') || '')}${hbTraits(ctx, hbSp.data).map((x) => `<p><b>${esc(termText(x.n || '', x.fr || x.n || ''))}.</b> ${esc(x.d || '')}</p>`).join('')}</div></section>`;
    const sp = speciesOrigin(st.species);
    if (sp) {
      const ch = sp.choices || {};
      const parts = [];
      if (sp.sizes.length > 1) parts.push(`<fieldset class="field"><legend>${th('g2.cr.sizeQ')}</legend>${seg('size', sp.sizes.map((x) => [x, t('g2.cr.size.' + x)]), st.origin.size || 'Medium', t('g2.cr.sizeQ'), { sc: 'size' })}</fieldset>`);
      for (const k of ['ancestry', 'giant', 'legacy', 'lineage']) {
        if (!ch[k]) continue;
        const opts = k === 'lineage' ? (sp.id === 'elf' ? ELVEN_LINEAGES : GNOMISH_LINEAGES) : CHOICE_LISTS[k];
        parts.push(`<fieldset class="field" data-key="o-${k}"><legend>${th('g2.cr.choice.' + k)}</legend><div class="stack tight">${opts.map((x) => optRadio('o-' + k, 'origin', x.id, st.origin[k], term(x.en, x.fr), originHint(k, x), ` data-k="${k}"`)).join('')}</div></fieldset>`);
      }
      if (ch.spellAbility) parts.push(`<fieldset class="field" data-key="o-sa"><legend>${th('g2.cr.choice.spellAbility')}</legend>${seg('o-sa', ch.spellAbility.map((ab) => [ab, abTerm(ab)]), st.origin.spellAbility || '', t('g2.cr.choice.spellAbility'), { sc: 'spellAbility' })}<p class="hint">${th('g2.cr.spellAbilityHint')}</p></fieldset>`);
      if (ch.keenSenses) parts.push(`<fieldset class="field" data-key="o-ks"><legend>${term('Keen Senses', 'Sens aiguisés')}</legend>${seg('o-ks', ch.keenSenses.map((k) => [k, termText(skillTerm(k).en, skillTerm(k).fr)]), st.origin.keenSenses || '', termText('Keen Senses', 'Sens aiguisés'), { sc: 'keenSenses' })}</fieldset>`);
      if (ch.skillful) parts.push(`<div class="field" data-key="o-sk"><label for="g2-skillful">${term('Skillful', 'Compétent')}</label><select id="g2-skillful" data-sc="skillful"><option value="">—</option>${SKILLS_ALL.map((k) => `<option value="${k}"${st.origin.skillful === k ? ' selected' : ''}>${esc(termText(skillTerm(k).en, skillTerm(k).fr))}</option>`).join('')}</select></div>`);
      if (ch.versatileFeat) {
        const origin = Object.entries(FEATS).filter(([, f]) => f.cat === 'origin');
        parts.push(`<fieldset class="field" data-key="o-vf"><legend>${term('Versatile', 'Polyvalent')}</legend><p class="hint">${th('g2.cr.versatileHint')}</p><div class="stack tight">${origin.map(([id, f]) => optRadio('o-vf', 'versatileFeat', id, st.origin.versatileFeat, term(f.en, f.fr), id === 'skilled' ? th('g2.recommendedSrd') : '')).join('')}${hbOrigin.map((x) => optRadio('o-vf', 'versatileFeat', x.ref, st.origin.versatileFeat, `${term(x.data.n, x.data.fr || x.data.n)} <span class="pill line">${th('ai.sheet.hb')}</span>`, th('fb.lvl.hbFeatHint'))).join('')}</div>
          ${st.origin.versatileFeat === 'skilled' ? `<fieldset class="field"><legend>${th('g2.cr.skilled')}</legend>${skillPicks('vskills', SKILLS_ALL, st.versatile.skills, 3)}
            <details class="g2-det" data-key="o-vtools"${st.versatile.skills.some((x) => TOOLS[x]) ? ' open' : ''}><summary>${th('g2.lvl.skilledTools')}</summary><div class="g2-picks">${Object.entries(TOOLS).map(([id, x]) => { const on = st.versatile.skills.includes(id); return pick('vskills', id, esc(termText(x.en, x.fr)), on, { disabled: !on && st.versatile.skills.length >= 3, sc: 'vskills' }); }).join('')}</div></details></fieldset>` : ''}
          ${st.origin.versatileFeat === 'magic-initiate' ? `<div class="field"><label>${th('g2.cr.miList')}</label>${seg('vlist', [['cleric', termText('Cleric', 'Clerc')], ['druid', termText('Druid', 'Druide')], ['wizard', termText('Wizard', 'Magicien')]], st.versatile.list, t('g2.cr.miList'), { sc: 'vlist' })}<p class="hint">${th('g2.cr.miLater')}</p></div>` : ''}</fieldset>`);
      }
      const srdSp = (srdClasses?.species || []).find((x) => x.id === sp.id);
      if (srdSp?.tr?.length) parts.push(`<details class="g2-det" data-key="sp-tr"><summary>${th('g2.cr.traitsText', { name: termText(sp.en, sp.fr) })}</summary>${sousListe(ctx.lang, srdSp, 'tr').map((x) => `<div class="prose small"><p><b>${term(x.n, x.fr)}.</b></p><div lang="${langue(ctx.lang, x, 'd')}">${ctx.md(texte(ctx.lang, x, 'd') || '')}</div></div>`).join('')}</details>`);
      more = `<section class="g2-sub" data-key="sp-more"><h3>${th('g2.cr.speciesChoices', { name: termText(sp.en, sp.fr) })}</h3>${parts.join('') || `<p class="muted small">${th('g2.cr.noChoice')}</p>`}</section>`;
    }
    return `${tip('g2.cr.tip.species')}<div class="stack tight g2-cards" role="radiogroup" aria-label="${th('g2.cr.step.species')}">${cards}${hbCards}</div>${missingBox(ctx, 'espece')}${more}${st.species === 'human' ? missingBox(ctx, 'don') : ''}`;
  };
  const originHint = (k, x) => {
    if (k === 'ancestry') return esc(t('g2.cr.damage', { type: t('g2.dmg.' + x.damage) }));
    if (k === 'lineage') {
      const bits = [];
      for (const c of x.cantrips || []) bits.push(spellText(c));
      for (const c of x.always || []) bits.push(spellText(c));
      for (const [lv, id] of Object.entries(x.spells || {})) bits.push(`${t('g2.cr.atLevel', { n: lv })} ${spellText(id)}`);
      if (x.speed) bits.push(t('g2.cr.speed', { n: ctx.lang === 'en' ? `${x.speed} ft` : `${String(x.speed * 0.3).replace('.', ',')} m` }));
      if (x.darkvision) bits.push(t('g2.cr.darkvision', { n: ctx.lang === 'en' ? `${x.darkvision} ft` : `${String(x.darkvision * 0.3).replace('.', ',')} m` }));
      return esc(bits.join(' · '));
    }
    if (k === 'legacy') return esc([t('g2.cr.resist', { type: t('g2.dmg.' + x.resist) }), spellText(x.cantrips[0]), ...Object.entries(x.spells).map(([lv, id]) => `${t('g2.cr.atLevel', { n: lv })} ${spellText(id)}`)].join(' · '));
    return '';
  };
  const spellText = (id) => { const r = lib.get(id); return r ? termText(r.n, r.fr) : id; };
  const skillPicks = (name, list, chosen, n, granted = new Set()) => `<div class="g2-picks" role="group">${list.map((k) => { const s = skillTerm(k); const on = chosen.includes(k); const g = granted.has(k); return pick(name, k, esc(termText(s.en, s.fr)), on, { disabled: g || (!on && chosen.length >= n), sc: name, badge: g ? ` <small class="muted">${th('g2.cr.granted')}</small>` : '' }); }).join('')}</div>`;

  // ------------------------------------------------------------ étape : historique
  const backgroundStep = () => {
    const cards = Object.values(BACKGROUNDS).filter((b) => offered('historique', b.id) || st.background === b.id).map((b) => {
      const f = FEATS[b.feat];
      return optRadio('bg', 'background', b.id, st.background, term(b.en, b.fr), esc([
        t('g2.cr.bgAbilities', { list: b.abilities.map((x) => abShort(x, ctx.lang)).join(', ') }),
        t('g2.cr.bgFeat', { name: termText(f.en, f.fr) + (b.featList ? ` (${termText(getClass(b.featList).en, getClass(b.featList).fr)})` : '') }),
        t('g2.cr.bgSkills', { list: b.skills.map((k) => termText(skillTerm(k).en, skillTerm(k).fr)).join(', ') }),
        t('g2.cr.bgTool', { name: b.tool === 'gaming-set' ? t('g2.cr.gamingSet') : termText(TOOLS[b.tool].en, TOOLS[b.tool].fr) })].join(' · ')));
    }).join('');
    const cur = st.hbBackground ? `hb:${st.hbBackground}` : st.background;
    const hbCards = hbBackgrounds.map((x) => optRadio('bg', 'background', `hb:${x.id}`, cur, `${term(x.data.n, x.data.fr || x.data.n)} <span class="pill line">${th('ai.sheet.hb')}</span>`, th('ai.cr.hbBg'))).join('');
    const custom = optRadio('bg', 'background', '__custom', cur, th('g2.cr.bgCustom'), th('g2.cr.bgCustomHint'));
    const bg = BACKGROUNDS[st.background];
    let more = '';
    const hbBg = hbBackgrounds.find((x) => x.id === st.hbBackground);
    if (hbBg) more = `<details class="g2-det" data-key="bg-hb" open><summary>${th('ai.cr.hbBgText', { name: termText(hbBg.data.n, hbBg.data.fr || hbBg.data.n) })}</summary><div class="prose small">${ctx.md(texte(ctx.lang, hbBg.data, 'd') || '')}${hbTraits(ctx, hbBg.data).map((x) => `<p><b>${esc(x.fr || x.n || '')}.</b> ${esc(x.d || '')}</p>`).join('')}</div></details>`;
    if (st.background === '__custom' && !hbBg) more = `<div class="field" data-key="bg-c"><label for="g2-bgc">${th('g2.cr.bgCustomName')}</label><input id="g2-bgc" maxlength="60" value="${esc(st.customBackground)}" data-si="customBackground" data-keep="1" placeholder="${th('g2.cr.bgCustomPh')}"></div>`;
    if (bg?.tool === 'gaming-set') more += `<fieldset class="field" data-key="bg-gs"><legend>${th('g2.cr.gamingSet')}</legend>${seg('gs', Object.entries(TOOLS).filter(([, x]) => x.kind === 'gaming').map(([id, x]) => [id, termText(x.en, x.fr)]), st.backgroundTool, t('g2.cr.gamingSet'), { sc: 'backgroundTool' })}</fieldset>`;
    if (bg) {
      const f = (srdClasses?.feats || []).find((x) => x.id === bg.feat);
      if (f?.d) more += `<details class="g2-det" data-key="bg-feat"><summary>${th('g2.cr.featText', { name: termText(f.n, f.fr) })}</summary><div class="prose small" lang="${langue(ctx.lang, f, 'd')}">${ctx.md(texte(ctx.lang, f, 'd'))}</div></details>`;
      if (bg.feat === 'magic-initiate') more += `<p class="hint">${th('g2.cr.miLater')}</p>`;
    }
    // 4.0 (finitions-b) : texte officiel du SRD français de l'historique choisi (joueur en français)
    const vfBg = bg && !hbBg ? srdClasses?.vfBackgrounds?.[bg.id] : null;
    if (vfBg?.d) more = `<details class="g2-det" data-key="bg-vf"><summary>${th('ai.cr.hbBgText', { name: termText(bg.en, bg.fr) })}</summary><div class="prose small" lang="fr">${ctx.md(vfBg.d)}</div></details>${more}`;
    return `${tip('g2.cr.tip.background')}<div class="stack tight g2-cards" role="radiogroup" aria-label="${th('g2.cr.step.background')}">${cards}${hbCards}${custom}</div>${missingBox(ctx, 'historique')}${more}`;
  };

  // ------------------------------------------------------------ étape : classe
  const grantedSkills = () => new Set([...(BACKGROUNDS[st.background]?.skills || []), st.origin.keenSenses, st.origin.skillful, ...(st.origin.versatileFeat === 'skilled' ? st.versatile.skills : [])].filter(Boolean));
  const classStep = () => {
    const list = Object.values(CLASSES).filter((c) => offered('classe', c.id) || st.classId === c.id).sort((a, b) => termText(a.en, a.fr).localeCompare(termText(b.en, b.fr), ctx.lang));
    const cards = list.map((c) => optRadio('cls', 'classId', c.id, st.classId, term(c.en, c.fr), esc([t('g2.cr.hd', { n: c.hd }), t('g2.cr.primary', { list: c.primary.map((x) => abTerm(x)).join(c.id === 'fighter' ? t('g2.or') : ', ') }), t(SPELLCASTING[c.id] ? 'g2.cr.caster' : 'g2.cr.noCaster')].join(' · ')) + `<br>${th('g2.cls.' + c.id)}`)).join('');
    let more = '';
    const c = getClass(st.classId);
    if (c) {
      const start = CLASS_START[c.id];
      const from = start.skills.from === 'any' ? SKILLS_ALL : start.skills.from;
      const parts = [`<fieldset class="field" data-key="cl-sk"><legend>${th('g2.cr.classSkills', { n: start.skills.n, name: termText(c.en, c.fr) })}</legend><p class="hint">${th('g2.cr.skillsHint', { n: st.skills.length, max: start.skills.n })}</p>${skillPicks('skills', from, st.skills, start.skills.n, grantedSkills())}</fieldset>`];
      if (start.tools?.choose) {
        const kinds = start.tools.kind === 'instrument' ? Object.entries(TOOLS).filter(([, x]) => x.kind === 'instrument') : Object.entries(TOOLS).filter(([, x]) => x.kind === 'artisan' || x.kind === 'instrument');
        parts.push(`<fieldset class="field" data-key="cl-tools"><legend>${th(start.tools.kind === 'instrument' ? 'g2.cr.instruments' : 'g2.cr.monkTool', { n: start.tools.choose })}</legend><div class="g2-picks">${kinds.map(([id, x]) => pick('tools', id, esc(termText(x.en, x.fr)), st.tools.includes(id), { disabled: !st.tools.includes(id) && st.tools.length >= start.tools.choose, sc: 'tools' })).join('')}</div></fieldset>`);
      }
      if (c.id === 'cleric' || c.id === 'druid') {
        const key = c.id === 'cleric' ? 'divine-order' : 'primal-order';
        parts.push(`<fieldset class="field" data-key="cl-ord"><legend>${term(c.id === 'cleric' ? 'Divine Order' : 'Primal Order', c.id === 'cleric' ? 'Ordre divin' : 'Ordre primitif')}</legend><div class="stack tight">${CLASS_OPTIONS[key].map((x) => optRadio('ord', 'order', x.id, st.options[key], term(x.en, x.fr), th(`g2.cr.ord.${x.id}`))).join('')}</div></fieldset>`);
      }
      if (c.id === 'fighter') {
        const styles = Object.entries(FEATS).filter(([, f]) => f.cat === 'fighting-style');
        parts.push(`<fieldset class="field" data-key="cl-fs"><legend>${term('Fighting Style', 'Style de combat')}</legend><div class="stack tight">${styles.map(([id, f]) => optRadio('fs', 'fightingStyle', id, st.fightingStyle, term(f.en, f.fr), id === 'defense' ? th('g2.recommendedSrd') : '')).join('')}</div></fieldset>`);
      }
      // N3 : choix du niveau 1 des aptitudes de classe (Expertise du roublard, Weapon Mastery, invocation de l'occultiste)
      const l1 = level1Choices(c.id);
      if (l1.expertise) {
        const profs = SKILLS_ALL.filter((k) => st.skills.includes(k) || grantedSkills().has(k));
        const rec = new Set(l1.expertise.recommended || []);
        parts.push(`<fieldset class="field" data-key="cl-exp"><legend>${th('g2.cr.expertise', { n: l1.expertise.n })}</legend><p class="hint">${th('g2.cr.expertiseHint')}</p>${profs.length ? `<div class="g2-picks" role="group">${profs.map((k) => { const sk = skillTerm(k); const on = st.expertise.includes(k); return pick('expertise', k, esc(termText(sk.en, sk.fr)), on, { disabled: !on && st.expertise.length >= l1.expertise.n, sc: 'expertise', badge: rec.has(k) ? ` <span class="pill brand">${th('g2.recommendedSrd')}</span>` : '' }); }).join('')}</div>` : `<p class="muted small">${th('g2.cr.expertiseFirst')}</p>`}</fieldset>`);
      }
      if (l1.weaponMastery) {
        parts.push(`<fieldset class="field" data-key="cl-wm"><legend>${th('g2.lvl.masteries', { n: l1.weaponMastery.n })}</legend><p class="hint">${th('g2.lvl.masteriesHint')}</p><div class="g2-picks" role="group">${l1.weaponMastery.options.map((x) => { const on = st.masteries.includes(x.id); return pick('masteries', x.id, `${esc(termText(x.en, x.fr))} <small class="muted">${esc(knownText(x.mastery, termText) || cap(x.mastery))}</small>`, on, { disabled: !on && st.masteries.length >= l1.weaponMastery.n, sc: 'masteries' }); }).join('')}</div></fieldset>`);
      }
      if (l1.invocations) parts.push(`<div class="field" data-key="cl-inv"><label for="g2-inv">${th('g2.cr.invocation')}</label><input id="g2-inv" maxlength="120" autocomplete="off" value="${esc(st.invocation)}" data-si="invocation" data-keep="1" placeholder="${th('g2.cr.invocationPh')}"><p class="hint">${th('g2.cr.invocationHint')}</p></div>`);
      const srdC = (srdClasses?.classes || []).find((x) => x.id === c.id);
      const f1 = (srdC ? sousListe(ctx.lang, srdC, 'f') : []).filter((f) => f.lv === 1 && !f.sub);
      if (f1.length) parts.push(`<details class="g2-det" data-key="cl-f1"><summary>${th('g2.cr.level1', { name: termText(c.en, c.fr) })}</summary>${f1.map((f) => `<div class="prose small"><p><b>${term(f.n, f.fr)}.</b></p><div lang="${langue(ctx.lang, f, 'd')}">${ctx.md(texte(ctx.lang, f, 'd') || '')}</div></div>`).join('')}</details>`);
      more = `<section class="g2-sub" data-key="cl-more"><h3>${th('g2.cr.classChoices', { name: termText(c.en, c.fr) })}</h3>${parts.join('')}</section>`;
    }
    return `${tip('g2.cr.tip.class')}<div class="stack tight g2-cards" role="radiogroup" aria-label="${th('g2.cr.step.class')}">${cards}</div>${more}`;
  };

  // ------------------------------------------------------------ étape : caractéristiques
  const bgAbilities = () => (BACKGROUNDS[st.background]?.abilities || ABS);
  const abilitiesStep = () => {
    const c = getClass(st.classId);
    const prim = new Set(c?.primary || []);
    const pbs = pointBuyState(st.base);
    const row = (ab) => {
      const v = Number(st.base[ab]) || 0;
      let ctl = '';
      if (st.method === 'standard') ctl = `<select data-sc="std" data-ab="${ab}" aria-label="${esc(abTerm(ab))}">${STANDARD_ARRAY.map((x) => `<option value="${x}"${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
      // tirage fait : les six résultats se répartissent comme le tableau standard (choisir une valeur échange)
      else if (st.method === 'random' && st.rolls) ctl = `<select data-sc="std" data-ab="${ab}" aria-label="${esc(abTerm(ab))}">${[...new Set(st.rolls.map((r) => r.value))].sort((a, b) => b - a).map((x) => `<option value="${x}"${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
      else if (st.method === 'pointbuy') ctl = `<span class="esp-stepper"><button type="button" class="iconbtn bordered" data-sa="pbdown" data-ab="${ab}"${pbs.can[ab].down ? '' : ' disabled'} aria-label="${th('g2.cr.less', { name: abTerm(ab) })}">${icon('minus')}</button><b class="num" aria-live="polite">${v}</b><button type="button" class="iconbtn bordered" data-sa="pbup" data-ab="${ab}"${pbs.can[ab].up ? '' : ' disabled'} aria-label="${th('g2.cr.more', { name: abTerm(ab) })}">${icon('plus')}</button></span>`;
      else ctl = `<input type="number" inputmode="numeric" min="3" max="18" value="${v || ''}" data-si="abil" data-ab="${ab}" data-keep="1" aria-label="${esc(abTerm(ab))}">`;
      const b = Number(st.bonus[ab]) || 0;
      const total = Math.min(20, v + b);
      return `<li class="g2-abrow" data-key="ab-${ab}"><span class="g2-abn">${esc(abTerm(ab))}${prim.has(ab) ? ` <span class="pill brand" title="${th('g2.cr.primaryHint')}">★</span>` : ''}</span><span class="g2-abctl">${ctl}</span><span class="g2-abb">${b ? `+${b}` : ''}</span><b class="g2-abt num">${total} <small>(${sign(modOf(total))})</small></b></li>`;
    };
    const bgName = BACKGROUNDS[st.background] ? termText(BACKGROUNDS[st.background].en, BACKGROUNDS[st.background].fr) : st.customBackground || t('g2.cr.bgCustom');
    const abs = bgAbilities();
    const bonus = `<fieldset class="field g2-bonus" data-key="bonus"><legend>${th('g2.cr.bonus', { name: bgName })}</legend>${seg('bm', [['21', t('g2.cr.bonus21')], ['111', t('g2.cr.bonus111')]], st.bonusMode, t('g2.cr.bonusMode'), { sm: true, sc: 'bonusMode' })}
      ${st.bonusMode === '21' ? `<div class="row g2-bonusrow"><label>${th('g2.cr.plus2')} <select data-sc="b2" aria-label="${th('g2.cr.plus2')}"><option value="">—</option>${abs.map((ab) => `<option value="${ab}"${Number(st.bonus[ab]) === 2 ? ' selected' : ''}>${esc(abTerm(ab))}</option>`).join('')}</select></label>
        <label>${th('g2.cr.plus1')} <select data-sc="b1" aria-label="${th('g2.cr.plus1')}"><option value="">—</option>${abs.map((ab) => `<option value="${ab}"${Number(st.bonus[ab]) === 1 ? ' selected' : ''}>${esc(abTerm(ab))}</option>`).join('')}</select></label></div>`
        : abs.length === 3 ? `<p class="hint">${th('g2.cr.bonus111Auto', { list: abs.map(abTerm).join(', ') })}</p>` : `<div class="g2-picks">${abs.map((ab) => pick('b111', ab, esc(abTerm(ab)), Number(st.bonus[ab]) === 1, { sc: 'b111', disabled: Number(st.bonus[ab]) !== 1 && Object.keys(st.bonus).length >= 3 })).join('')}</div>`}</fieldset>`;
    return `${tip('g2.cr.tip.abilities')}<fieldset class="field" data-key="method"><legend>${th('g2.cr.method')}</legend>${seg('method', [['standard', t('g2.cr.m.standard')], ['pointbuy', t('g2.cr.m.pointbuy')], ['random', t('g2.cr.m.random')], ['manual', t('g2.cr.m.manual')]], st.method, t('g2.cr.method'), { sc: 'method', sm: true })}
      <p class="hint">${th('g2.cr.mh.' + st.method)}</p></fieldset>
      ${st.method === 'standard' && c ? `<p><button type="button" class="btn ghost sm" data-sa="byclass">${icon('check')}<span>${th('g2.cr.byClass', { name: termText(c.en, c.fr) })}</span></button></p>` : ''}
      ${st.method === 'pointbuy' ? `<p class="g2-points${pbs.left === 0 ? ' ok' : ''}" aria-live="polite">${th('g2.cr.pointsLeft', { n: pbs.left ?? '—', max: POINT_BUY.budget })}</p>` : ''}
      ${st.method === 'random' ? `<p class="row wrap"><button type="button" class="btn" data-sa="roll">${icon('dice')}<span>${th(st.rolls ? 'g2.cr.reroll' : 'g2.cr.rollAll')}</span></button>${st.rolls && c && STANDARD_ARRAY_BY_CLASS[c.id] ? `<button type="button" class="btn ghost sm" data-sa="rollbyclass">${icon('check')}<span>${th('g2.cr.rollByClass', { name: termText(c.en, c.fr) })}</span></button>` : ''}${st.rolls ? `<small class="muted g2-rolls">${esc(st.rolls.map((r) => `${r.value} (${r.dice.join(', ')})`).join(' · '))}</small>` : ''}</p>` : ''}
      <ul class="g2-abs" aria-label="${th('g2.cr.step.abilities')}">${ABS.map(row).join('')}</ul>${bonus}`;
  };

  // ------------------------------------------------------------ étape : équipement
  const itemsText = (items) => items.map(([id, qty, noteEn, noteFr]) => {
    let label;
    if (id === 'instrument') label = t('g2.cr.instrument');
    else if (id === 'holy-symbol') label = t('g2.cr.holySymbol');
    else if (id === 'monk-tool') label = t('g2.cr.monkToolItem');
    else if (id === 'gaming-set') label = st.backgroundTool && TOOLS[st.backgroundTool] ? termText(TOOLS[st.backgroundTool].en, TOOLS[st.backgroundTool].fr) : t('g2.cr.gamingSet');
    else label = itemName(id) + (noteEn ? ` (${ctx.lang === 'en' ? noteEn : noteFr})` : '');
    if (PACKS[id]) label += ` [${PACKS[id].items.map(([x, n]) => `${n > 1 ? `${n} × ` : ''}${itemName(x)}`).join(', ')}]`;
    return `${qty > 1 && !PACKS[id] ? `${qty} × ` : ''}${label}`;
  }).join(', ');
  const equipmentStep = () => {
    const c = getClass(st.classId);
    const start = CLASS_START[c.id];
    const opt = (where, key, e, cur) => optRadio(`eq-${where}`, where === 'class' ? 'eqClass' : 'eqBg', key, cur, th('g2.cr.option', { k: key }), `${e.items.length ? esc(itemsText(e.items)) + ' · ' : ''}${esc(t('g2.cr.gp', { n: e.gp }))}`);
    const cls = `<fieldset class="field" data-key="eq-c"><legend>${th('g2.cr.eqClass', { name: termText(c.en, c.fr) })}</legend><div class="stack tight">${Object.entries(start.equipment).map(([k, e]) => opt('class', k, e, st.eqClass)).join('')}</div></fieldset>`;
    const bg = BACKGROUNDS[st.background];
    const bge = bg ? `<fieldset class="field" data-key="eq-b"><legend>${th('g2.cr.eqBg', { name: termText(bg.en, bg.fr) })}</legend><div class="stack tight">${Object.entries(bg.equipment).map(([k, e]) => opt('bg', k, e, st.eqBg)).join('')}</div></fieldset>` : `<p class="hint">${th('g2.cr.eqCustomBg')}</p>`;
    const classItems = start.equipment[st.eqClass]?.items || [];
    const bgItems = bg?.equipment[st.eqBg]?.items || [];
    const sub = [];
    if (classItems.some(([id]) => id === 'instrument')) sub.push(`<div class="field"><label for="g2-inst">${th('g2.cr.instrument')}</label><select id="g2-inst" data-sc="instrument"><option value="">—</option>${Object.entries(TOOLS).filter(([, x]) => x.kind === 'instrument').map(([id, x]) => `<option value="${id}"${st.instrument === id ? ' selected' : ''}>${esc(termText(x.en, x.fr))}</option>`).join('')}</select></div>`);
    if ([...classItems, ...bgItems].some(([id]) => id === 'holy-symbol')) sub.push(`<fieldset class="field"><legend>${th('g2.cr.holySymbol')}</legend>${seg('holy', HOLY.map((id) => [id, itemName(id)]), st.holySymbol, t('g2.cr.holySymbol'), { sc: 'holySymbol' })}</fieldset>`);
    if (classItems.some(([id]) => id === 'monk-tool')) sub.push(`<div class="field"><label for="g2-mt">${th('g2.cr.monkToolItem')}</label><select id="g2-mt" data-sc="monkTool"><option value="">—</option>${Object.entries(TOOLS).filter(([, x]) => x.kind === 'artisan' || x.kind === 'instrument').map(([id, x]) => `<option value="${id}"${st.monkTool === id ? ' selected' : ''}>${esc(termText(x.en, x.fr))}</option>`).join('')}</select></div>`);
    return `${tip('g2.cr.tip.equipment')}${cls}${bge}${sub.join('')}<p class="hint">${th('g2.cr.eqV2')}</p>`;
  };

  // ------------------------------------------------------------ étape : sorts
  const spellPicks = (name, list, chosen, n, rec = []) => {
    const q = fold(st.q);
    const shown = list.filter((r) => (offered('sort', r.id) || chosen.includes(r.id)) && (!q || fold(r.n).includes(q) || fold(r.fr).includes(q) || chosen.includes(r.id)));
    return `<div class="g2-splpicks" role="group">${shown.map((r) => { const on = chosen.includes(r.id); const v = spellVm(r); const k = `${name}-${r.id}`; return `<div class="g2-splpick" data-key="${esc(k)}">${pick(name, r.id, `${term(v.en, v.fr)}`, on, { disabled: !on && chosen.length >= n, sc: name, badge: rec.includes(r.id) ? ` <span class="pill brand">${th('g2.recommended')}</span>` : '', peek: peekKnown(ctx, 'sort', r.id, [r.n]) })}<button type="button" class="iconbtn" data-sa="spinfo" data-id="${esc(k)}" aria-expanded="${st.open === k}" aria-label="${th('g2.cr.spellInfo', { name: termText(v.en, v.fr) })}">${icon(st.open === k ? 'chevu' : 'chevd')}</button>${st.open === k ? `<div class="g2-spmini">${spellTags(v)}<p class="small" lang="en">${esc(String(r.d || '').slice(0, 600))}${String(r.d || '').length > 600 ? '…' : ''}</p></div>` : ''}</div>`; }).join('')}</div>`;
  };
  const spellsStep = () => {
    const c = getClass(st.classId);
    const sc = SPELLCASTING[c?.id];
    const out = [`<div class="g2-filters"><label class="sr" for="g2-crq">${th('g2.sp.search')}</label><input id="g2-crq" type="search" value="${esc(st.q)}" data-si="q" data-keep="1" placeholder="${th('g2.sp.searchPh')}" autocomplete="off"></div>`];
    if (sc) {
      const extra = Object.entries(st.options).map(([k, v]) => BONUS_CANTRIPS[`${k}:${v}`]).filter((b) => b && b.classId === c.id).map((b) => b.list);
      const lists = [sc.list, ...extra];
      const cans = (spells || []).filter((r) => r.lvl === 0 && r.cls.some((x) => lists.includes(x))).sort((a, b) => termText(a.n, a.fr).localeCompare(termText(b.n, b.fr), ctx.lang));
      const l1 = (spells || []).filter((r) => r.lvl === 1 && r.cls.includes(sc.list)).sort((a, b) => termText(a.n, a.fr).localeCompare(termText(b.n, b.fr), ctx.lang));
      const cmax = cantripsMax(c.id, 1, st.options), pmax = preparedMax(c.id, 1);
      out.push(`${tip('g2.cr.tip.spells')}<p><button type="button" class="btn ghost sm" data-sa="recspells">${icon('check')}<span>${th('g2.cr.takeRec')}</span></button></p>`);
      if (cmax) out.push(`<fieldset class="field" data-key="sp-c"><legend>${th('g2.cr.cantrips', { n: st.cantrips.length, max: cmax })}</legend>${spellPicks('cantrips', cans, st.cantrips, cmax, sc.recommended.cantrips)}</fieldset>`);
      if (sc.spellbook) {
        out.push(`<fieldset class="field" data-key="sp-b"><legend>${th('g2.cr.spellbook', { n: st.spellbook.length, max: sc.spellbook.start })}</legend>${spellPicks('spellbook', l1, st.spellbook, sc.spellbook.start, sc.recommended.spells)}</fieldset>`);
        out.push(`<fieldset class="field" data-key="sp-p"><legend>${th('g2.cr.prepared', { n: st.spells.length, max: pmax })}</legend><p class="hint">${th('g2.cr.preparedBook')}</p>${spellPicks('spells', l1.filter((r) => st.spellbook.includes(r.id)), st.spells, pmax, sc.recommended.spells)}</fieldset>`);
      } else out.push(`<fieldset class="field" data-key="sp-p"><legend>${th('g2.cr.prepared', { n: st.spells.length, max: pmax })}</legend>${spellPicks('spells', l1, st.spells, pmax, sc.recommended.spells)}</fieldset>`);
      out.push(`<p class="hint">${th('g2.cr.spellsChange')}</p>`);
      out.push(missingBox(ctx, 'sort', { cls: c.en }));
    }
    for (const mi of needsMagicInitiate(st)) {
      const fc = mi.where === 'background' ? st.feat : st.versatile;
      const L = { cleric: 'Cleric', druid: 'Druid', wizard: 'Wizard' }[mi.list];
      if (!L) { out.push(`<p class="banner warn">${th('g2.cr.miNoList')}</p>`); continue; }
      const cans = (spells || []).filter((r) => r.lvl === 0 && r.cls.includes(L));
      const l1 = (spells || []).filter((r) => r.lvl === 1 && r.cls.includes(L));
      const key = mi.where === 'background' ? 'mi' : 'vmi';
      out.push(`<section class="g2-sub" data-key="${key}"><h3>${th('g2.cr.mi', { list: termText(L, getClass(mi.list).fr), where: t(mi.where === 'background' ? 'g2.cr.miBg' : 'g2.cr.miVers') })}</h3>
        <fieldset class="field"><legend>${th('g2.cr.miAbility')}</legend>${seg(`${key}-ab`, ['int', 'wis', 'cha'].map((ab) => [ab, abTerm(ab)]), fc.ability, t('g2.cr.miAbility'), { sc: `${key}Ability` })}</fieldset>
        <fieldset class="field"><legend>${th('g2.cr.miCantrips', { n: fc.cantrips.length })}</legend>${spellPicks(`${key}Cantrips`, cans, fc.cantrips, 2)}</fieldset>
        <fieldset class="field"><legend>${th('g2.cr.miSpell')}</legend>${spellPicks(`${key}Spell`, l1, fc.spell ? [fc.spell] : [], 1)}</fieldset><p class="hint">${th('g2.cr.miHint')}</p></section>`);
    }
    return out.join('');
  };

  // ------------------------------------------------------------ étape : finitions et aperçu
  const finishStep = () => {
    const c = getClass(st.classId);
    const known = new Set(['common', ...(CLASS_START[c?.id]?.languages || [])]);
    const langs = LANGUAGES.standard.filter((l) => !known.has(l.id) && !st.classLanguages.includes(l.id));
    // N3 : roublard, « Thieves' Cant and one other language of your choice » (langues standard ou rares, p. 62)
    const l1 = c ? level1Choices(c.id) : {};
    const clangs = l1.classLanguages ? [...LANGUAGES.standard, ...LANGUAGES.rare].filter((l) => !known.has(l.id) && !st.languages.includes(l.id)) : [];
    const clangHtml = l1.classLanguages ? `<fieldset class="field" data-key="f-clang"><legend>${th('g2.cr.classLanguage', { name: termText(c.en, c.fr), n: l1.classLanguages })}</legend><p class="hint">${th('g2.cr.classLanguageHint')}</p><div class="g2-picks">${clangs.map((l) => { const on = st.classLanguages.includes(l.id); return pick('classLanguages', l.id, esc(termText(l.en, l.fr)), on, { disabled: !on && st.classLanguages.length >= l1.classLanguages, sc: 'classLanguages' }); }).join('')}</div></fieldset>` : '';
    const v = validate();
    let prev = '';
    if (v.ok) {
      try {
        const { sheet } = finalSheet(choices(), { spells, equipment, lang: ctx.lang });
        prev = previewHtml(sheet);
      } catch (e) { prev = `<p class="banner bad">${esc(e.message)}</p>`; }
    }
    const errs = v.errors.length ? `<div class="banner bad" role="alert" data-key="errs">${icon('x')}<div><b>${th('g2.cr.toFix')}</b><ul>${v.errors.map((e) => `<li>${esc(msg(e))} <button type="button" class="btn ghost sm" data-sa="goto" data-step="${stepOfError(e)}">${th('g2.cr.goto', { step: labels[stepOfError(e)] })}</button></li>`).join('')}</ul></div></div>` : '';
    const warns = v.warnings.filter((w) => w.code !== 'languages').map((w) => `<li>${esc(msg(w))}</li>`).join('');
    return `<div class="field" data-key="f-name"><label for="g2-name">${th('g2.cr.name')}</label><input id="g2-name" maxlength="80" value="${esc(st.name)}" data-si="name" data-sc="nameDone" data-keep="1" required${st.name ? '' : ' data-autofocus'}></div>
      <fieldset class="field" data-key="f-lang"><legend>${th('g2.cr.languages', { n: st.languages.length })}</legend><p class="hint">${th('g2.cr.languagesHint', { list: [...known].map((id) => { const l = [...LANGUAGES.standard, ...LANGUAGES.rare].find((x) => x.id === id); return l ? termText(l.en, l.fr) : id; }).join(', ') })}</p><div class="g2-picks">${langs.map((l) => pick('languages', l.id, esc(termText(l.en, l.fr)), st.languages.includes(l.id), { disabled: !st.languages.includes(l.id) && st.languages.length >= 2, sc: 'languages' })).join('')}</div></fieldset>${clangHtml}
      <div class="field" data-key="f-al"><label for="g2-al">${th('g2.cr.alignment')}</label><select id="g2-al" data-sc="alignment"><option value="">${th('g2.cr.alignmentNone')}</option>${ALIGNMENTS.map(([en, fr]) => `<option value="${esc(en)}"${st.alignment === en ? ' selected' : ''}>${esc(termText(en, fr))}</option>`).join('')}</select></div>
      ${trinketHtml()}
      ${storyHtml()}
      ${errs}${warns ? `<ul class="g2-msgs" data-key="warns">${warns}</ul>` : ''}${prev}`;
  };
  // 4.0 (atelier-import) : babiole facultative, tirée dans la table des babioles (SRD 5.2.1 et babioles du MJ)
  const trinketHtml = () => (trinkets.length ? `<fieldset class="field" data-key="f-trinket"><legend>${th('bab.cr.legend')}</legend><p class="hint">${th('bab.cr.hint')}</p>
      ${st.trinket ? `<p class="bab-cr-r" data-key="trinket-r" aria-live="polite"><span class="pill line">${th('tbl.rolled', { roll: st.trinket.roll, die: st.trinket.die })}</span> ${esc(trinketText(st.trinket.row, ctx.lang))}</p>` : ''}
      <div class="row wrap"><button type="button" class="btn sm" data-sa="trinket">${icon('dice')}<span>${th(st.trinket ? 'bab.cr.reroll' : 'bab.cr.roll')}</span></button>${st.trinket ? `<button type="button" class="btn sm ghost" data-sa="trinketOff">${icon('x')}<span>${th('bab.cr.remove')}</span></button>` : ''}</div></fieldset>` : '');
  // passé du personnage : une ligne modifiable par partie, un dé pour la relancer ; tout finit dans les notes de la fiche
  const storyHtml = () => {
    const open = hasStory(st.story) || st.storyExtra.trim() ? ' open' : '';
    const dice = (part, label, i = null) => `<button type="button" class="iconbtn ps-roll" data-sa="psRoll" data-part="${part}"${i !== null ? ` data-i="${i}"` : ''} aria-label="${esc(t('ps.roll', { part: label }))}" title="${esc(t('ps.roll', { part: label }))}">${icon('dice')}</button>`;
    const area = (id, part, value, i = null, aria = '') => `<textarea id="${id}" rows="2" maxlength="${MAX_LINE}" data-si="psEdit" data-part="${part}"${i !== null ? ` data-i="${i}"` : ''}${aria ? ` aria-label="${esc(aria)}"` : ''} placeholder="${th('ps.ph')}">${esc(value)}</textarea>`;
    const rows = PARTS.map((p) => {
      if (p === 'events') {
        const ev = st.story.events;
        return `<fieldset class="ps-line ps-events" data-key="ps-events"><legend>${th('ps.part.events')}</legend>
          ${ev.length ? ev.map((x, i) => { const lab = t('ps.eventN', { n: i + 1 }); return `<div class="ps-row" data-key="ps-ev-${i}">${area(`ps-ev-${i}`, 'events', x, i, lab)}${dice('events', lab, i)}<button type="button" class="iconbtn ps-drop" data-sa="psDrop" data-i="${i}" aria-label="${esc(t('ps.drop', { part: lab }))}" title="${esc(t('ps.drop', { part: lab }))}">${icon('x')}</button></div>`; }).join('') : `<p class="muted small">${th('ps.noEvent')}</p>`}
          ${ev.length < MAX_EVENTS ? `<button type="button" class="btn ghost sm ps-add" data-sa="psAdd">${icon('plus')}<span>${th('ps.addEvent')}</span></button>` : ''}</fieldset>`;
      }
      const label = t('ps.part.' + p);
      return `<div class="ps-line" data-key="ps-${p}"><label for="ps-${p}">${esc(label)}</label><div class="ps-row">${area(`ps-${p}`, p, st.story[p])}${dice(p, label)}</div></div>`;
    }).join('');
    return `<details class="g2-det ps-story" data-key="f-story"${open}><summary>${icon('feather')}<span>${th('ps.title')}</span><small class="muted">${th('ps.optional')}</small></summary>
      <p class="hint">${th('ps.hint')}</p>
      <div class="row wrap ps-acts" data-key="ps-acts"><button type="button" class="btn sm" data-sa="psAll">${icon('dice')}<span>${th('ps.all')}</span></button>${st.storyPrev ? `<button type="button" class="btn ghost sm" data-sa="psUndo">${icon('undo')}<span>${th('ps.undo')}</span></button>` : ''}</div>
      <div class="ps-lines">${rows}</div>
      <div class="field" data-key="ps-extra"><label for="ps-extra">${th('ps.extra')}</label><textarea id="ps-extra" rows="3" maxlength="${MAX_EXTRA}" data-si="psExtra" placeholder="${th('ps.extraPh')}">${esc(st.storyExtra)}</textarea></div>
    </details>`;
  };
  const storyRoll = (part, avoid) => rollPart(part, { from: storyFrom(), lang: ctx.lang, rng: storyRng, avoid });
  const previewHtml = (sheet) => {
    const d = derive(sheet);
    const sp = (sheet.spells || []);
    const kv = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
    const saves = ABS.filter((ab) => d.saves[ab].prof).map((ab) => `${esc(abTerm(ab))} ${sign(d.saves[ab].bonus)}`).join(', ');
    const skills = Object.entries(d.skills).filter(([, s]) => s.prof).map(([, s]) => `${esc(termText(s.en, s.fr))} ${sign(s.bonus)}`).join(', ');
    const atks = d.attacks.map((a) => `${esc(ctx.lang === 'en' ? a.nameEn || a.name : termText(a.nameEn || a.name, a.name))} ${sign(a.hit)} · ${esc(a.dmg)}`).join('<br>');
    return `<section class="g2-preview card inner" data-key="preview" aria-labelledby="g2-pv-h"><h3 id="g2-pv-h">${icon('shield')}${th('g2.cr.preview')}</h3>
      <dl class="g2-facts">${kv(th('w.perso.hp'), `<b class="num">${d.hp.max}</b>`)}${kv(th('w.perso.ac'), `<b class="num">${d.ac}</b>`)}${kv(esc(termText('Initiative', 'Initiative')), `<b class="num">${sign(d.init)}</b>`)}
        ${kv(th('espace.speed'), ctx.lang === 'en' ? `${d.speed} ft` : `${String(Math.round(d.speed * 0.3 * 10) / 10).replace('.', ',')} m`)}${kv(esc(termText('Proficiency Bonus', 'Bonus de maîtrise')), sign(d.pb))}
        ${kv(th('g2.cr.abilities'), ABS.map((ab) => `${esc(abShort(ab, ctx.lang))} ${d.abilities[ab]} (${sign(d.mods[ab])})`).join(' · '))}
        ${kv(esc(termText('Saving Throws', 'Jets de sauvegarde')), saves || '—')}${kv(esc(termText('Skills', 'Compétences')), skills || '—')}
        ${kv(th('espace.atk.title'), atks || '—')}${d.spellDc != null ? kv(esc(termText('Spell Save DC', 'DD de sauvegarde des sorts')), `${d.spellDc} · ${esc(termText('Spell Attack', 'Attaque de sort'))} ${sign(d.spellAttack)}`) : ''}
        ${sp.length ? kv(th('g2.nav.sorts'), sp.map((x) => esc(termText(x.nameEn, x.name))).join(', ')) : ''}
        ${kv(th('espace.feats'), (sheet.feats || []).map((id) => (FEATS[id] ? esc(termText(FEATS[id].en, FEATS[id].fr)) : esc(id))).join(', ') || '—')}
        ${kv(th('espace.nav.sac'), esc(t('g2.cr.bag', { n: sheet.inventory.length, gp: sheet.money?.gp || 0 })))}</dl></section>`;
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
    return `${stepsHtml(ss, cur, labels)}<h3 class="g2-steph" tabindex="-1" data-key="h-${cur}">${esc(t('g2.cr.stepOf', { n: i + 1, max: ss.length, name: labels[cur] }))}</h3>
      <div class="g2-stepb" data-key="b-${cur}">${body}</div>${warns ? `<ul class="g2-msgs" data-key="w-${cur}">${warns}</ul>` : ''}${errs}
      <div class="row between esp-wiz-f g2-foot">${i > 0 ? `<button type="button" class="btn ghost" data-sa="back">${icon('chevl')}<span>${th('g2.back')}</span></button>` : '<span></span>'}
      ${last ? `<button type="button" class="btn primary" data-sa="create"${st.busy || !validate().ok ? ' disabled' : ''}>${icon('check')}<span>${th('g2.cr.create')}</span></button>` : `<button type="button" class="btn primary" data-sa="next">${icon('chev')}<span>${th('g2.next')}</span></button>`}</div>`;
  };
  const toggle = (arr, v, on) => (on ? [...new Set([...arr, v])] : arr.filter((x) => x !== v));
  const moveTo = (s, step) => { st.step = step; st.errors = []; st.q = ''; st.open = ''; s.redraw(); s.el.querySelector('.sheet-b')?.scrollTo?.(0, 0); setTimeout(() => s.el.querySelector('.g2-steph')?.focus({ preventScroll: true }), 30); };
  const stepCheck = () => {
    const errs = errsFor(st.step).map(msg);
    if (st.step === 'equipment' && (CLASS_START[st.classId]?.equipment[st.eqClass]?.items || []).some(([id]) => id === 'monk-tool') && !st.monkTool) errs.push(t('g2.cr.err.monkTool'));
    if (st.step === 'species' && SPECIES_ORIGINS[st.species]?.choices?.spellAbility && !st.origin.spellAbility && ['elf', 'gnome', 'tiefling'].includes(st.species)) errs.push(t('g2.cr.err.spellAbility'));
    if (st.step === 'background' && st.background === '__custom' && !st.customBackground.trim()) errs.push(t('g2.cr.err.customBg'));
    return errs;
  };
  const create = async (s) => {
    if (!validate().ok) { st.errors = validate().errors.map(msg); s.redraw(); return; }
    st.busy = true; s.redraw();
    try {
      const { sheet } = finalSheet(choices(), { spells, equipment, lang: ctx.lang });
      if (st.trinket) sheet.inventory = [...(sheet.inventory || []), trinketItem(st.trinket.row)];
      const c = await api.post(ctx.path('/characters'), { name: st.name.trim(), sheet, shareGroup: 'status', shareGm: 'full' }, { queue: false });
      store.patch(charsKey(ctx), (d) => ({ ...(d || {}), items: [...(d?.items || []).filter((x) => x.id !== c.id), c] }));
      store.invalidate(charsKey(ctx));
      ctx.setCampaignPrefs({ activeCharacter: c.id });
      toast(t('g2.cr.done', { name: c.name }), { type: 'ok', ms: 8000, action: SPELLCASTING[st.classId] ? { label: t('g2.nav.sorts'), run: () => go(href({ cid: ctx.cid, view: 'sorts', id: c.id })) } : undefined });
      s.close(c);
      if (o.onDone) o.onDone(c); else go(href({ cid: ctx.cid, view: 'fiche', id: c.id }));
    } catch (e) { st.busy = false; st.errors = [e.message]; s.redraw(); }
  };
  const s = flowSheet({
    title: () => `${icon('user')} ${th('g2.cr.title')}`, wide: true, cls: 'g2-sheet g2-create', render,
    handlers: {
      next: (b, s2) => { const errs = stepCheck(); if (errs.length) { st.errors = errs; s2.redraw(); s2.el.querySelector('[data-key="step-err"]')?.scrollIntoView?.({ block: 'nearest' }); return; } const ss = steps(); moveTo(s2, ss[Math.min(ss.length - 1, ss.indexOf(st.step) + 1)]); },
      back: (b, s2) => { const ss = steps(); moveTo(s2, ss[Math.max(0, ss.indexOf(st.step) - 1)]); },
      goto: (b, s2) => moveTo(s2, b.dataset.step),
      create: (b, s2) => create(s2),
      // 4.1 : une option manque (contenu d'un livre que la campagne n'a pas) : le joueur la crée, l'étape la propose aussitôt
      missing: async (b, s2) => {
        const made = await openMissing(ctx, { kind: b.dataset.kind, cls: b.dataset.cls || '' });
        if (!made) return;
        await loadHb();
        if (made.kind === 'espece' && st.step === 'species') { const hb = hbSpecies.find((x) => x.ref === made.ref); if (hb) { st.species = hb.ref; st.speciesHb = { n: hb.data.n, fr: hb.data.fr || '', sz: hb.data.sz || '', spd: hb.data.spd }; st.origin = {}; } }
        if (made.kind === 'historique' && st.step === 'background') { const hb = hbBackgrounds.find((x) => x.ref === made.ref); if (hb) { st.hbBackground = hb.id; st.background = '__custom'; st.customBackground = termText(hb.data.n, hb.data.fr || hb.data.n).slice(0, 60); st.bonus = {}; st.backgroundTool = ''; } }
        if (made.kind === 'don' && st.species === 'human' && hbOrigin.some((x) => x.ref === made.ref)) st.origin = { ...st.origin, versatileFeat: made.ref };
        s2.redraw();
      },
      trinket: (b, s2) => { st.trinket = drawTrinket(trinkets, () => (rand(1e9) - 1) / 1e9); s2.redraw(); if (st.trinket) announce(t('tbl.rolledA', { roll: st.trinket.roll, text: trinketText(st.trinket.row, ctx.lang) })); },
      trinketOff: (b, s2) => { st.trinket = null; s2.redraw(); },
      // espèce
      species: (el, s2) => { const hb = hbSpecies.find((x) => x.ref === el.value); st.speciesHb = hb ? { n: hb.data.n, fr: hb.data.fr || '', sz: hb.data.sz || '', spd: hb.data.spd } : null; st.species = el.value; st.origin = {}; st.versatile = { list: '', cantrips: [], spell: '', ability: '', skills: [] }; st.errors = []; s2.redraw(); },
      size: (el, s2) => { st.origin = { ...st.origin, size: el.value }; s2.redraw(); },
      origin: (el, s2) => { st.origin = { ...st.origin, [el.dataset.k]: el.value }; s2.redraw(); },
      spellAbility: (el, s2) => { st.origin = { ...st.origin, spellAbility: el.value }; s2.redraw(); },
      keenSenses: (el, s2) => { st.origin = { ...st.origin, keenSenses: el.value }; st.skills = st.skills.filter((x) => x !== el.value); s2.redraw(); },
      skillful: (el, s2) => { st.origin = { ...st.origin, skillful: el.value }; st.skills = st.skills.filter((x) => x !== el.value); s2.redraw(); },
      versatileFeat: (el, s2) => { st.origin = { ...st.origin, versatileFeat: el.value }; st.versatile = { list: '', cantrips: [], spell: '', ability: '', skills: [] }; s2.redraw(); },
      vskills: (el, s2) => { st.versatile = { ...st.versatile, skills: toggle(st.versatile.skills, el.value, el.checked) }; s2.redraw(); },
      vlist: (el, s2) => { st.versatile = { ...st.versatile, list: el.value, cantrips: [], spell: '' }; s2.redraw(); },
      // historique
      background: (el, s2) => { const hb = el.value.startsWith('hb:') ? hbBackgrounds.find((x) => `hb:${x.id}` === el.value) : null; st.hbBackground = hb ? hb.id : ''; if (hb) st.customBackground = termText(hb.data.n, hb.data.fr || hb.data.n).slice(0, 60); st.background = hb ? '__custom' : el.value; st.bonus = {}; st.backgroundTool = ''; st.eqBg = 'A'; st.feat = { cantrips: [], spell: '', ability: '' }; st.skills = st.skills.filter((x) => !(BACKGROUNDS[el.value]?.skills || []).includes(x)); st.errors = []; s2.redraw(); },
      customBackground: (el) => { st.customBackground = el.value; },
      backgroundTool: (el, s2) => { st.backgroundTool = el.value; s2.redraw(); },
      // classe
      classId: (el, s2) => { st.classId = el.value; st.skills = []; st.tools = []; st.expertise = []; st.classLanguages = []; st.masteries = []; st.invocation = ''; st.options = {}; st.fightingStyle = ''; st.eqClass = 'A'; st.instrument = ''; st.holySymbol = ''; st.monkTool = ''; st.cantrips = []; st.spells = []; st.spellbook = []; if (st.method === 'standard') st.base = { ...STANDARD_ARRAY_BY_CLASS[el.value] }; st.errors = []; s2.redraw(); },
      skills: (el, s2) => { st.skills = toggle(st.skills, el.value, el.checked); st.expertise = st.expertise.filter((k) => st.skills.includes(k) || grantedSkills().has(k)); s2.redraw(); },
      expertise: (el, s2) => { st.expertise = toggle(st.expertise, el.value, el.checked); s2.redraw(); },
      masteries: (el, s2) => { st.masteries = toggle(st.masteries, el.value, el.checked); s2.redraw(); },
      invocation: (el) => { st.invocation = el.value; },
      classLanguages: (el, s2) => { st.classLanguages = toggle(st.classLanguages, el.value, el.checked); s2.redraw(); },
      tools: (el, s2) => { st.tools = toggle(st.tools, el.value, el.checked); if (st.classId === 'monk' && el.checked) st.monkTool = el.value; s2.redraw(); },
      order: (el, s2) => { st.options = { [st.classId === 'cleric' ? 'divine-order' : 'primal-order']: el.value }; st.cantrips = []; s2.redraw(); },
      fightingStyle: (el, s2) => { st.fightingStyle = el.value; s2.redraw(); },
      // caractéristiques
      method: (el, s2) => { st.method = el.value; st.base = st.method === 'standard' && STANDARD_ARRAY_BY_CLASS[st.classId] ? { ...STANDARD_ARRAY_BY_CLASS[st.classId] } : startBase(st.method); st.rolls = null; st.errors = []; s2.redraw(); },
      std: (el, s2) => { st.base = assignStandard(st.base, el.dataset.ab, el.value); s2.redraw(); },
      byclass: (b, s2) => { st.base = { ...STANDARD_ARRAY_BY_CLASS[st.classId] }; s2.redraw(); },
      pbup: (b, s2) => { st.base = { ...st.base, [b.dataset.ab]: Math.min(POINT_BUY.max, Number(st.base[b.dataset.ab]) + 1) }; s2.redraw(); },
      pbdown: (b, s2) => { st.base = { ...st.base, [b.dataset.ab]: Math.max(POINT_BUY.min, Number(st.base[b.dataset.ab]) - 1) }; s2.redraw(); },
      roll: (b, s2) => { st.rolls = ABS.map(() => roll4d6(rand)); st.base = Object.fromEntries(ABS.map((ab, i) => [ab, st.rolls[i].value])); s2.redraw(); },
      rollbyclass: (b, s2) => { if (st.rolls && STANDARD_ARRAY_BY_CLASS[st.classId]) st.base = arrangeLike(st.rolls.map((r) => r.value), STANDARD_ARRAY_BY_CLASS[st.classId]); s2.redraw(); },
      abil: (el) => { st.base = { ...st.base, [el.dataset.ab]: el.value === '' ? '' : Number(el.value) }; },
      bonusMode: (el, s2) => { st.bonusMode = el.value; st.bonus = el.value === '111' && bgAbilities().length === 3 ? Object.fromEntries(bgAbilities().map((ab) => [ab, 1])) : {}; s2.redraw(); },
      b2: (el, s2) => { const b = Object.fromEntries(Object.entries(st.bonus).filter(([k, v]) => v === 1 && k !== el.value)); if (el.value) b[el.value] = 2; st.bonus = b; s2.redraw(); },
      b1: (el, s2) => { const b = Object.fromEntries(Object.entries(st.bonus).filter(([k, v]) => v === 2 && k !== el.value)); if (el.value) b[el.value] = 1; st.bonus = b; s2.redraw(); },
      b111: (el, s2) => { const b = { ...st.bonus }; if (el.checked) b[el.value] = 1; else delete b[el.value]; st.bonus = b; s2.redraw(); },
      // équipement
      eqClass: (el, s2) => { st.eqClass = el.value; s2.redraw(); },
      eqBg: (el, s2) => { st.eqBg = el.value; s2.redraw(); },
      instrument: (el, s2) => { st.instrument = el.value; s2.redraw(); },
      holySymbol: (el, s2) => { st.holySymbol = el.value; s2.redraw(); },
      monkTool: (el, s2) => { st.monkTool = el.value; s2.redraw(); },
      // sorts
      q: (el, s2) => { st.q = el.value; s2.redraw(); },
      spinfo: (b, s2) => { st.open = st.open === b.dataset.id ? '' : b.dataset.id; s2.redraw(); },
      recspells: (b, s2) => {
        const sc = SPELLCASTING[st.classId];
        if (!sc) return;
        const cmax = cantripsMax(st.classId, 1, st.options), pmax = preparedMax(st.classId, 1);
        const ok = (id) => lib.has(id) && offered('sort', id);
        st.cantrips = sc.recommended.cantrips.filter(ok).slice(0, cmax);
        if (sc.spellbook) { st.spellbook = sc.recommended.spells.filter(ok).slice(0, sc.spellbook.start); st.spells = st.spellbook.slice(0, pmax); } else st.spells = sc.recommended.spells.filter(ok).slice(0, pmax);
        s2.redraw();
      },
      cantrips: (el, s2) => { st.cantrips = toggle(st.cantrips, el.value, el.checked); s2.redraw(); },
      spells: (el, s2) => { st.spells = toggle(st.spells, el.value, el.checked); s2.redraw(); },
      spellbook: (el, s2) => { st.spellbook = toggle(st.spellbook, el.value, el.checked); if (!el.checked) st.spells = st.spells.filter((x) => x !== el.value); s2.redraw(); },
      miAbility: (el, s2) => { st.feat = { ...st.feat, ability: el.value }; s2.redraw(); },
      miCantrips: (el, s2) => { st.feat = { ...st.feat, cantrips: toggle(st.feat.cantrips, el.value, el.checked) }; s2.redraw(); },
      miSpell: (el, s2) => { st.feat = { ...st.feat, spell: el.checked ? el.value : '' }; s2.redraw(); },
      vmiAbility: (el, s2) => { st.versatile = { ...st.versatile, ability: el.value }; s2.redraw(); },
      vmiCantrips: (el, s2) => { st.versatile = { ...st.versatile, cantrips: toggle(st.versatile.cantrips, el.value, el.checked) }; s2.redraw(); },
      vmiSpell: (el, s2) => { st.versatile = { ...st.versatile, spell: el.checked ? el.value : '' }; s2.redraw(); },
      // finitions
      name: (el) => { st.name = el.value; },
      nameDone: (el, s2) => { st.name = el.value; s2.redraw(); },
      languages: (el, s2) => { st.languages = toggle(st.languages, el.value, el.checked); s2.redraw(); },
      alignment: (el, s2) => { st.alignment = el.value; s2.redraw(); },
      // passé du personnage
      psAll: (b, s2) => {
        // tout relancer remplace ce qui était écrit : « Annuler » le rend (dans la feuille, où le message bref n'est pas cliquable)
        st.storyPrev = hasStory(st.story) ? { ...st.story, events: [...st.story.events] } : null;
        st.story = rollStory({ from: storyFrom(), lang: ctx.lang, rng: storyRng });
        s2.redraw(); announce(t('ps.rolledAll'));
      },
      psUndo: (b, s2) => { if (st.storyPrev) st.story = st.storyPrev; st.storyPrev = null; s2.redraw(); announce(t('ps.undone')); s2.el.querySelector('[data-sa="psAll"]')?.focus(); },
      psRoll: (b, s2) => {
        const part = b.dataset.part;
        if (part === 'events') { const ev = [...st.story.events]; const i = Number(b.dataset.i); ev[i] = storyRoll('events', ev); st.story = { ...st.story, events: ev }; } else st.story = { ...st.story, [part]: storyRoll(part, [st.story[part]]) };
        st.storyPrev = null; s2.redraw();
      },
      psAdd: (b, s2) => {
        if (st.story.events.length >= MAX_EVENTS) return;
        st.story = { ...st.story, events: [...st.story.events, storyRoll('events', st.story.events)] };
        st.storyPrev = null; s2.redraw();
        setTimeout(() => s2.el.querySelector(`#ps-ev-${st.story.events.length - 1}`)?.focus({ preventScroll: false }), 30);
      },
      psDrop: (b, s2) => { const i = Number(b.dataset.i); st.story = { ...st.story, events: st.story.events.filter((x, j) => j !== i) }; st.storyPrev = null; s2.redraw(); s2.el.querySelector('[data-sa="psAdd"]')?.focus(); },
      psEdit: (el) => {
        const part = el.dataset.part;
        if (part === 'events') { const ev = [...st.story.events]; ev[Number(el.dataset.i)] = el.value; st.story = { ...st.story, events: ev }; } else if (PARTS.includes(part)) st.story = { ...st.story, [part]: el.value };
      },
      psExtra: (el) => { st.storyExtra = el.value; },
    },
  });
  // le nom est relu à la saisie : le bouton « Créer » suit (sans redessiner le champ en cours)
  s.el.addEventListener('input', (ev) => { if (ev.target.id === 'g2-name') { const b = s.el.querySelector('[data-sa="create"]'); if (b) b.disabled = st.busy || !validate().ok; } });
  return s;
}

// hooks.guidedCreation : posé par _perso-acces.js (premier paquet), qui charge ce fichier au premier geste (2.7, chantier T2)
