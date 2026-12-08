/* Vue « Mes sorts » (id sorts, espace Personnage, après la fiche) — chantier G2.
   Listes de classe du SRD 5.2.1, sorts mineurs, sorts préparés au nombre de la table de classe, toujours préparés
   (aptitudes, sous-classe, espèce), grimoire du magicien, fiches de sort FR/EN, « Lancer » au niveau choisi (emplacement
   de niveau ≥ au sort, magie de pacte, rituel, lancement gratuit d'une aptitude) par l'action `cast` du moteur, qui gère la
   concentration (le bandeau du personnage l'affiche). DD et attaque de sort, moment où la liste peut changer, recherche et
   filtres. Les EFFETS des sorts restent du texte : rien n'est appliqué au-delà du décompte des emplacements. */
import { myChars, shownChar, act, skel, saveSheet, hooks } from './_espace.js';
import { classLine } from './_espace-flows.js';
import {
  spellBookModel, classAddList, filterSpells, sortSpells, syncExtract, castWays, spellVm,
} from './_perso-logic.js';
import { useSrd, srdData, flowSheet, seg, spellCardHtml, spellTags, spellBrief, spellName, spellLevelText } from './_perso-ui.js';
import { guidedLevelUp } from './_perso-niveau.js';
import './_perso-creation.js';
import { changeRuleText, concentrationLabel, normalizeSheet, getClass, LAND_TYPES, ABILITIES, SPELLCASTING, FEATURE_SPELLS, castBlocked, spellcastingOf, derive } from '../../../shared/rules/index.js';
import { dataUrl } from '../../../shared/rulesets.js';
import { versionFile } from './_perso-classique-logic.js';
import { pips } from './_espace-logic.js';
import { hiddenRefs } from '../core/ruleset.js';
import { withoutHidden } from './_masquer-logic.js';
import { printBtn } from './_imprimer-logic.js';
import { peekKnown } from './_peek.js';
// 3.1 (lot 5, JO2) : sorts en cartes (motif d'école, préparer en glissant, plein écran au lancement), filtre de portée
import { jeuHtml, carteHtml, preparerHtml, ouvrirCarte, lancerEnGrand, brancherGlisserSorts } from './_sorts-cartes.js';
import { PORTEES, filtrePortee, vueSorts, retenirVueSorts, jeuEtReserve } from './_sorts-cartes-logic.js';

const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const LIMIT = 40;
// 2.10 (T4) : une fiche classique (SRD 5.1, A5E, BFRD) lit les sorts de sa version de règles, pas ceux du SRD 5.2.1
const spellFile = (c) => (c?.sheet?.rules?.ruleset ? versionFile(dataUrl, c.sheet.rules.ruleset, 'srd-sorts.json') : 'srd-sorts.json');
const abName = (ctx, id) => { const a = ABILITIES.find((x) => x.id === id); return a ? ctx.termText(a.en, a.fr) : id; };

// ------------------------------------------------------------ morceaux
function header(ctx, c, d, tools = '') {
  const { th, esc } = ctx;
  return `<header class="view-h g2-sp-head" data-key="head"><div><h1>${th('g2.nav.sorts')}</h1>
    <p>${c ? `<b>${esc(c.name)}</b>${d ? ` · ${esc(classLine(d) || ctx.t('espace.mode.light'))}` : ''}` : th('g2.sp.intro')}</p></div>${tools}</header>`;
}
function switcher(ctx, list, c) {
  const mine = list.filter((x) => x.sheet);
  if (mine.length < 2) return '';
  return `<div class="esp-switch g2-switch" data-key="switch" role="group" aria-label="${ctx.th('espace.char.mine')}">${mine.map((x) => `<a class="chip${x.id === c.id ? ' on' : ''}" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'sorts', id: x.id }))}"${x.id === c.id ? ' aria-current="page"' : ''} data-key="sw-${ctx.esc(x.id)}">${ctx.icon('user')}<span>${ctx.esc(x.name)}</span></a>`).join('')}</div>`;
}
/** N5/N6 : état qui empêche de lancer un sort (Incapable d'agir, Rage, Forme sauvage, armure sans formation), en bandeau. */
function blockedBanner(ctx, m) {
  const b = castBlocked(m.n, m.d);
  return b ? `<p class="banner warn small" role="status" data-key="cast-blocked">${ctx.icon('bolt')}<span>${ctx.th('g2.sp.blocked.' + b.code, { page: b.page })}</span></p>` : '';
}
function concBanner(ctx, c, own) {
  if (!c.sheet.concentration) return '';
  const label = concentrationLabel(c.sheet, ctx.lang) || c.sheet.concentration.spell;
  return `<div class="banner warn g2-conc" data-key="conc" role="status">${ctx.icon('focus')}<div class="grow"><b>${ctx.esc(ctx.termText('Concentration', 'Concentration'))}${ctx.lang === 'en' ? ': ' : ' : '}${ctx.esc(label)}</b><br><small>${ctx.th('g2.sp.concHint')}</small></div>
    ${own ? `<button type="button" class="btn sm" data-a="g2-conc-off">${ctx.icon('x')}<span>${ctx.th('g2.sp.concEnd')}</span></button>` : ''}</div>`;
}
function slotsCard(ctx, c, d, own) {
  if (!d.slots.length && !d.pact.max) return '';
  const rows = d.slots.map((s) => `<div class="esp-slotrow" data-key="sl-${s.level}"><span class="esp-slot-l">${ctx.th('espace.slot.level', { n: s.level })}</span><span class="esp-pips">${pips(s.max + s.extra, s.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="g2-slot" data-l="${s.level}" data-on="${on ? 1 : 0}"${own ? '' : ' disabled'} aria-label="${ctx.th(on ? 'espace.slot.use' : 'espace.slot.recover', { n: s.level, i: i + 1 })}"></button>`).join('')}</span><small class="muted num">${s.available}/${s.max + s.extra}</small></div>`).join('');
  const pact = d.pact.max ? `<div class="esp-slotrow" data-key="sl-pact"><span class="esp-slot-l">${ctx.term('Pact Magic', 'Magie de pacte')} <small>(${ctx.th('espace.slot.level', { n: d.pact.level })})</small></span><span class="esp-pips">${pips(d.pact.max, d.pact.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="g2-pact" data-on="${on ? 1 : 0}"${own ? '' : ' disabled'} aria-label="${ctx.th(on ? 'espace.slot.usePact' : 'espace.slot.recoverPact', { i: i + 1 })}"></button>`).join('')}</span><small class="muted num">${d.pact.available}/${d.pact.max}</small></div>` : '';
  return `<section class="card esp-card g2-slots" data-key="slots" aria-labelledby="g2-sl-h"><div class="card-h"><h2 id="g2-sl-h">${ctx.icon('hudSlot')}${ctx.th('g2.sp.slots')}</h2><small class="muted">${ctx.th('g2.sp.slotsHint')}</small></div>${rows}${pact}</section>`;
}
/** Carte d'incantation d'une classe : DD, attaque, caractéristique, compteurs, règle de changement. */
function classCard(ctx, c, g, own) {
  const { th, esc } = ctx;
  const st = g.status;
  const cl = getClass(st.classId);
  const counts = [];
  if (st.cantrips.max || st.cantrips.count) counts.push(`<span class="pill${st.cantrips.count > st.cantrips.max ? ' warn' : st.cantrips.count < st.cantrips.max ? ' line' : ' ok'}">${th('g2.sp.cantripsCount', { n: st.cantrips.count, max: st.cantrips.max })}</span>`);
  if (st.prepared.max !== null) counts.push(`<span class="pill${st.prepared.count > st.prepared.max ? ' warn' : st.prepared.count < st.prepared.max ? ' line' : ' ok'}">${th('g2.sp.preparedCount', { n: st.prepared.count, max: st.prepared.max })}</span>`);
  if (st.spellbook) counts.push(`<span class="pill line">${th('g2.sp.bookCount', { n: st.spellbook.count, min: st.spellbook.min })}</span>`);
  if (st.always.length) counts.push(`<span class="pill line">${th('g2.sp.alwaysCount', { n: st.always.length })}</span>`);
  const land = st.classId === 'druid' && (c.sheet.classes || []).find((x) => x.id === 'druid')?.subclass === 'circle-of-the-land' ? landPicker(ctx, c, own) : '';
  const lacking = [];
  if (st.cantrips.count < st.cantrips.max) lacking.push(ctx.t('g2.sp.lackCantrips', { n: st.cantrips.max - st.cantrips.count }));
  if (st.prepared.max !== null && st.prepared.count < st.prepared.max) lacking.push(ctx.t('g2.sp.lackPrepared', { n: st.prepared.max - st.prepared.count }));
  return `<section class="card esp-card g2-class" data-key="cl-${esc(st.classId)}" aria-labelledby="g2-cl-${esc(st.classId)}">
    <div class="card-h"><h2 id="g2-cl-${esc(st.classId)}">${ctx.icon('wand')}${ctx.term(cl?.en || st.en, cl?.fr || st.fr)} ${st.level}</h2>
      <span class="g2-dc"><span class="pill brand">${th('g2.sp.dc', { n: st.dc })}</span><span class="pill">${th('g2.sp.atk', { n: sign(st.attack) })}</span></span></div>
    <p class="small"><span class="muted">${th('g2.sp.ability')}</span> ${esc(abName(ctx, st.ability))} · <span class="muted">${th('g2.sp.maxLevel')}</span> ${st.maxSpellLevel ? esc(String(st.maxSpellLevel)) : '—'}</p>
    <div class="chips g2-counts">${counts.join('')}</div>
    ${st.over ? `<p class="banner warn small">${ctx.icon('bolt')}<span>${th('g2.sp.over')}</span></p>` : ''}
    ${lacking.length && own ? `<p class="hint">${esc(lacking.join(' · '))} <button type="button" class="btn ghost sm" data-a="g2-tab" data-tab="add" data-cls="${esc(st.classId)}">${ctx.icon('plus')}<span>${th('g2.sp.choose')}</span></button></p>` : ''}
    <p class="hint g2-rule">${ctx.icon('clock')} ${esc(changeRuleText(st.classId, ctx.lang))}</p>${land}</section>`;
}
function landPicker(ctx, c, own) {
  const cur = c.sheet.build?.options?.land || '';
  return `<div class="field g2-land"><label for="g2-land">${ctx.th('g2.sp.land')}</label><select id="g2-land" data-a="g2-land"${own ? '' : ' disabled'}><option value="">—</option>${LAND_TYPES.map((x) => `<option value="${x.id}"${x.id === cur ? ' selected' : ''}>${ctx.esc(ctx.termText(x.en, x.fr))}</option>`).join('')}</select><p class="hint">${ctx.th('g2.sp.landHint')}</p></div>`;
}

/** Une ligne de sort : nom, étiquettes, temps et portée ; Lancer, Préparer, Retirer ou Ajouter ; détails dépliables. */
function spellRow(ctx, v, { classId = '', own = false, mode = 'ready', full = null, wizard = false, level = true } = {}) {
  const { th, esc, icon } = ctx;
  const key = `${classId || 'x'}-${v.id}`;
  const open = ctx.ui.open === key;
  const acts = [];
  if (own && mode !== 'add') {
    const can = v.cast?.ok;
    const why = v.cast?.reason === 'not-prepared' ? ctx.t('g2.sp.whyNotPrepared') : v.cast?.reason === 'no-slot' ? ctx.t('g2.sp.whyNoSlot') : '';
    acts.push(`<button type="button" class="btn ${can ? 'primary' : ''} g2-cast" data-a="g2-cast" data-id="${esc(v.id)}" data-cls="${esc(classId)}"${v.ghost ? ' data-ghost="1"' : ''}${can ? '' : ` aria-disabled="true" title="${esc(why)}"`}>${icon('wand')}<span>${th('g2.sp.cast')}</span></button>`);
    if (mode === 'all' && v.level > 0 && classId && !v.ghost && !v.entry?.always && !v.entry?.feature) {
      const on = !!v.entry?.prepared;
      acts.push(`<button type="button" class="chip g2-prep${on ? ' on' : ''}" aria-pressed="${on}" data-a="g2-prep" data-id="${esc(v.id)}" data-cls="${esc(classId)}"${!on && full ? ` aria-disabled="true" title="${esc(ctx.t('g2.sp.fullHint'))}"` : ''}>${icon('check')}<span>${th('g2.sp.prepared')}</span></button>`);
    }
    if (mode === 'all' && !v.ghost && !v.entry?.auto) acts.push(`<button type="button" class="iconbtn bordered" data-a="g2-rm" data-id="${esc(v.id)}" data-cls="${esc(classId)}" aria-label="${esc(ctx.t('g2.sp.remove', { name: ctx.termText(v.en, v.fr) }))}" title="${esc(ctx.t('g2.sp.remove', { name: ctx.termText(v.en, v.fr) }))}">${icon('trash')}</button>`);
  }
  if (own && mode === 'add') {
    if (v.owned) acts.push(`<span class="pill ok">${icon('check')}${th('g2.sp.owned')}</span>`);
    else {
      const label = v.level === 0 ? 'g2.sp.addCantrip' : wizard ? 'g2.sp.addBook' : 'g2.sp.addPrepared';
      acts.push(`<button type="button" class="btn g2-add" data-a="g2-add" data-id="${esc(v.id)}" data-cls="${esc(classId)}"${!wizard && v.level > 0 && full ? ` aria-disabled="true" title="${esc(ctx.t('g2.sp.fullHint'))}"` : ''}>${icon('plus')}<span>${th(label)}</span></button>`);
    }
  }
  const fs = FEATURE_SPELLS[v.entry?.feature]; // sort donné par une aptitude (Arcanum mystique, Découvertes magiques…)
  const badges = [fs ? `<span class="pill line">${esc(ctx.termText(fs.en, fs.fr))}</span>` : '', v.ghost || v.entry?.always ? `<span class="pill ok">${th('g2.sp.always')}</span>` : '', v.entry?.book && mode === 'all' && !v.entry?.prepared ? `<span class="pill line">${th('g2.sp.inBook')}</span>` : '',
    v.entry?.source && !['class'].includes(v.entry.source) ? `<span class="pill line">${th('g2.sp.src.' + v.entry.source)}</span>` : '', v.rec ? `<span class="pill brand">${th('g2.recommended')}</span>` : ''].join('');
  return `<li class="g2-sp${open ? ' open' : ''}" data-key="sp-${esc(key)}">
    <div class="g2-sp-main"><button type="button" class="g2-sp-name" data-a="g2-open" data-key-id="${esc(key)}" aria-expanded="${open}" aria-controls="g2-spd-${esc(key)}"${open ? '' : peekKnown(ctx, 'sort', v.id, [v.en])}><span class="g2-sp-t">${spellName(v)}</span>${spellTags(v, { level })}${badges ? `<span class="g2-tags">${badges}</span>` : ''}<small class="muted g2-sp-brief">${esc(spellBrief(v))}</small></button>
    <span class="g2-sp-acts">${acts.join('')}</span></div>
    ${open ? `<div class="g2-sp-card" id="g2-spd-${esc(key)}">${spellCardHtml(v)}</div>` : ''}</li>`;
}
function listHtml(ctx, items, opts, emptyKey) {
  const shown = items.slice(0, ctx.ui.more ? 400 : LIMIT);
  if (!items.length) return `<p class="muted g2-empty">${ctx.th(emptyKey)}</p>`;
  return `<ul class="g2-splist">${shown.map((v) => spellRow(ctx, v, opts)).join('')}</ul>${items.length > shown.length ? `<p><button type="button" class="btn ghost" data-a="g2-more">${ctx.icon('chevd')}<span>${ctx.th('g2.sp.more', { n: items.length - shown.length })}</span></button></p>` : ''}`;
}
/** Groupes par niveau (titre « Sorts mineurs », « Niveau 1 »…). */
function grouped(ctx, items, opts, emptyKey) {
  if (!items.length) return `<p class="muted g2-empty">${ctx.th(emptyKey)}</p>`;
  const by = new Map();
  for (const v of items) { if (!by.has(v.level)) by.set(v.level, []); by.get(v.level).push(v); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([lv, list]) => `<h3 class="g2-lvh" data-key="lvh-${lv}">${ctx.esc(spellLevelText(lv))} <small class="muted">${list.length}</small></h3><ul class="g2-splist" data-key="lvl-${lv}">${list.map((v) => spellRow(ctx, v, { ...opts, level: false })).join('')}</ul>`).join('');
}
function filters(ctx) {
  const { th, esc, icon } = ctx;
  const lv = ctx.ui.lv || 'all';
  return `<div class="g2-filters" data-key="filters-${esc(ctx.ui.char || '')}" role="search">
    <label class="sr" for="g2-q">${th('g2.sp.search')}</label>
    <input id="g2-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('g2.sp.searchPh')}" autocomplete="off" spellcheck="false" data-keep="1" enterkeyhint="search">
    <label class="sr" for="g2-lv">${th('g2.sp.levelFilter')}</label>
    <select id="g2-lv" data-bind="lv" aria-label="${th('g2.sp.levelFilter')}"><option value="all"${lv === 'all' ? ' selected' : ''}>${th('g2.sp.allLevels')}</option><option value="cantrip"${lv === 'cantrip' ? ' selected' : ''}>${th('g2.sp.cantrips')}</option>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}"${String(lv) === String(n) ? ' selected' : ''}>${th('g2.sp.level', { n })}</option>`).join('')}</select>
    <button type="button" class="chip${ctx.ui.conc ? ' on' : ''}" aria-pressed="${!!ctx.ui.conc}" data-a="g2-flt" data-k="conc">${icon('focus')}<span>${esc(ctx.termText('Concentration', 'Concentration'))}</span></button>
    <button type="button" class="chip${ctx.ui.rit ? ' on' : ''}" aria-pressed="${!!ctx.ui.rit}" data-a="g2-flt" data-k="rit">${icon('clock')}<span>${esc(ctx.termText('Ritual', 'Rituel'))}</span></button>
    ${porteeSelect(ctx)}</div>`;
}
/** 3.1 (JO2) : filtre « Portée » (personnelle, contact, proche, moyenne, longue). */
function porteeSelect(ctx) {
  const { th, esc } = ctx;
  const r = PORTEES.includes(ctx.ui.rng) ? ctx.ui.rng : 'all';
  const lib = (k) => (k === 'self' ? ctx.termText('Self', 'Personnelle') : k === 'touch' ? ctx.termText('Touch', 'Contact') : ctx.t('fss.sp.range.' + k));
  return `<label class="sr" for="g2-rng">${esc(ctx.termText('Range', 'Portée'))}</label><select id="g2-rng" class="fsc-rng" data-bind="rng" aria-label="${esc(ctx.termText('Range', 'Portée'))}"><option value="all"${r === 'all' ? ' selected' : ''}>${th('fss.sp.range.all')}</option>${PORTEES.map((k) => `<option value="${k}"${r === k ? ' selected' : ''}>${esc(lib(k))}</option>`).join('')}</select>`;
}
const flt = (ctx) => ({ q: ctx.ui.q, level: ctx.ui.lv, conc: !!ctx.ui.conc, ritual: !!ctx.ui.rit });
/** Recherche, niveau, concentration, rituel (filterSpells) puis portée. */
const filtre = (ctx, list) => filtrePortee(filterSpells(list, flt(ctx)), ctx.ui.rng);
/** 3.1 (JO2) : cartes ou liste, retenu sur l'appareil. */
function bascule(ctx) {
  const v = vueSorts();
  return `<span class="seg sm fsc-vue" role="radiogroup" aria-label="${ctx.th('fss.sp.view')}" data-key="fsc-vue">${['cartes', 'liste'].map((x) => `<label><input type="radio" name="fsc-vue" value="${x}" data-a="fsc-vue"${v === x ? ' checked' : ''}><span>${ctx.icon(x === 'cartes' ? 'grid' : 'menu')}${ctx.th('fss.sp.view.' + x)}</span></label>`).join('')}</span>`;
}

// ------------------------------------------------------------ rendu
function render(ctx) {
  const { th, esc, icon } = ctx;
  const { q, list } = myChars(ctx);
  if (q.loading) return `${header(ctx, null, null)}<div class="card">${skel(4)}</div>`;
  if (q.error) return `${header(ctx, null, null)}<div class="card"><p class="bad">${esc(q.error.message)}</p></div>`;
  const c = shownChar(ctx);
  if (!c?.sheet) {
    return `${header(ctx, null, null)}<section class="card empty" data-key="none"><p>${icon('wand')}</p><p><b>${th('g2.sp.noChar')}</b></p>
      ${ctx.role === 'guest' ? '' : `<div class="row" style="justify-content:center"><button type="button" class="btn primary" data-a="esp-new-char">${icon('plus')}<span>${th('espace.char.new')}</span></button></div>`}</section>`;
  }
  const own = c.access === 'owner' && ctx.role !== 'guest';
  // autre personnage : onglet, classe et filtres repartent de zéro (« Prêts », sans recherche)
  if (ctx.ui.char !== c.id) Object.assign(ctx.ui, { char: c.id, tab: 'ready', cls: null, q: '', lv: 'all', conc: false, rit: false, rng: 'all', more: false, open: null });
  const data = useSrd(ctx, spellFile(c));
  const srd = Array.isArray(data.data) ? data.data : [];
  const m = spellBookModel(c.sheet, srd);
  const d = m.d;
  const head = `${header(ctx, c, d, m.caster ? printBtn(ctx, 'sorts', c.id, ctx.t('pr.btn.cards')) : '')}${switcher(ctx, list, c)}`;
  if (!(c.sheet.classes || []).length) {
    return `${head}<section class="card empty" data-key="light"><p>${icon('wand')}</p><p>${th('g2.sp.light')}</p><a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }))}">${icon('shield')}<span>${th('espace.nav.fiche')}</span></a></section>`;
  }
  const tab = ['ready', 'all', 'add'].includes(ctx.ui.tab) ? ctx.ui.tab : 'ready';
  const classIds = m.classes.map((g) => g.status.classId);
  const cls = classIds.includes(ctx.ui.cls) ? ctx.ui.cls : ctx.ui.cls === '__other' ? '__other' : classIds[0] || '__other';
  const sync = own && m.missing.length ? `<div class="banner g2-sync" data-key="sync">${icon('refresh')}<div class="grow">${th('g2.sp.syncText', { n: m.missing.length, list: m.missing.map((r) => ctx.termText(r.n, r.fr)).join(', ') })}</div><button type="button" class="btn sm" data-a="g2-sync">${icon('check')}<span>${th('g2.sp.syncGo')}</span></button></div>` : '';
  const none = !m.caster;
  // sélecteur de classe (multiclassage) et « autres sorts » (objets, dons, espèce)
  const clsChips = (classIds.length + (m.other.length ? 1 : 0) > 1 || (tab === 'add' && classIds.length)) ? `<div class="chips g2-cls" role="group" aria-label="${th('g2.sp.whichClass')}" data-key="cls">${m.classes.map((g) => { const cl = getClass(g.status.classId); return `<button type="button" class="chip${cls === g.status.classId ? ' on' : ''}" aria-pressed="${cls === g.status.classId}" data-a="g2-cls" data-cls="${esc(g.status.classId)}">${esc(ctx.termText(cl.en, cl.fr))}</button>`; }).join('')}<button type="button" class="chip${cls === '__other' ? ' on' : ''}" aria-pressed="${cls === '__other'}" data-a="g2-cls" data-cls="__other">${th('g2.sp.other')}</button></div>` : '';
  const tabs = `<div class="g2-tabs" data-key="tabs">${seg('g2tab', [['ready', ctx.t('g2.sp.tab.ready')], ['all', ctx.t(m.classes.some((g) => g.status.spellbook) && cls === 'wizard' ? 'g2.sp.tab.book' : 'g2.sp.tab.all')], ...(own ? [['add', ctx.t('g2.sp.tab.add')]] : [])], tab, ctx.t('g2.sp.tabs'), { full: true, a: 'g2-tabr' })}</div>`;
  let body;
  const g = m.classes.find((x) => x.status.classId === cls);
  // 3.1 (JO2) : cartes (sauf « Ajouter », qui reste une liste de la classe) ; le glisser lit le modèle de ce rendu
  const cartes = vueSorts() === 'cartes' && tab !== 'add';
  if (cartes && own) {
    brancherGlisserSorts({
      trouver: (id, classId) => trouverSort(m, id, classId),
      preparer: (v, classId, on) => act(ctx, curChar(ctx), 'spellPrepare', { id: v.id, classId: classId || undefined, on }),
    });
  }
  if (data.loading && tab === 'add') body = skel(4);
  else if (cls === '__other' || !g) {
    // sorts hors classe : objets, dons, espèce (Initié à la magie, lignages…), parchemins
    const items = sortSpells(filtre(ctx, m.other), ctx.lang);
    if (tab === 'add') {
      const all = sortSpells(filtre(ctx, addable(ctx, srd).map((r) => ({ ...spellVm(r), owned: m.other.some((x) => x.id === r.id) }))), ctx.lang);
      body = `<p class="hint">${th('g2.sp.addOtherHint')}</p>${listHtml(ctx, all, { classId: '', own, mode: 'add' }, 'g2.sp.noMatch')}`;
    } else body = cartes ? jeuHtml(ctx, items, { classId: '', own, mode: tab }, 'g2.sp.noOther') : grouped(ctx, items, { classId: '', own, mode: tab }, 'g2.sp.noOther');
    body = `${otherDc(ctx, c, m)}${body}`;
  } else {
    const st = g.status;
    const full = st.prepared.max !== null && st.prepared.count >= st.prepared.max;
    const wizard = !!st.spellbook;
    if (tab === 'ready') {
      const ready = [...g.cantrips, ...g.prepared];
      const rituals = wizard ? g.book.filter((v) => v.ritual) : [];
      const opts = { classId: st.classId, own, mode: 'ready' };
      const rit = sortSpells(filtre(ctx, rituals), ctx.lang);
      const ritH = `<h3 class="g2-lvh">${esc(ctx.termText('Ritual Adept', 'Adepte rituel'))} <small class="muted">${th('g2.sp.ritualBook')}</small></h3>`;
      body = cartes
        ? jeuHtml(ctx, sortSpells(filtre(ctx, ready), ctx.lang), opts, 'g2.sp.noneReady') + (rit.length ? `${ritH}<ul class="fsc-jeu" data-key="clv-rit">${rit.map((v) => carteHtml(ctx, v, opts)).join('')}</ul>` : '')
        : grouped(ctx, sortSpells(filtre(ctx, ready), ctx.lang), opts, 'g2.sp.noneReady')
          + (rituals.length ? `${ritH}<ul class="g2-splist">${rit.map((v) => spellRow(ctx, v, opts)).join('')}</ul>` : '');
    } else if (tab === 'all') {
      const all = [...g.cantrips, ...g.prepared, ...g.book, ...g.known];
      if (cartes) {
        // 3.1 (JO2) : le jeu préparé et la réserve côte à côte ; glisser d'une zone à l'autre prépare ou retire
        const { jeu, reserve } = jeuEtReserve(g);
        body = preparerHtml(ctx, sortSpells(filtre(ctx, jeu), ctx.lang), sortSpells(filtre(ctx, reserve), ctx.lang), st, { classId: st.classId, own, wizard });
      } else body = grouped(ctx, sortSpells(filtre(ctx, all), ctx.lang), { classId: st.classId, own, mode: 'all', full, wizard }, 'g2.sp.noneMine');
    } else {
      const rec = new Set([...(classIdRec(st.classId).cantrips || []), ...(classIdRec(st.classId).spells || [])]);
      const add = classAddList(c.sheet, st.classId, addable(ctx, srd)).map((v) => (rec.has(v.id) ? { ...v, rec: true } : v));
      body = `<p class="hint">${th(wizard ? 'g2.sp.addHintBook' : 'g2.sp.addHint', { max: st.maxSpellLevel })}</p>${listHtml(ctx, sortSpells(filtre(ctx, add), ctx.lang), { classId: st.classId, own, mode: 'add', full, wizard }, 'g2.sp.noMatch')}`;
    }
  }
  const outils = clsChips || tab !== 'add' ? `<div class="row fsc-outils" data-key="fsc-outils">${clsChips}${tab === 'add' ? '' : bascule(ctx)}</div>` : '';
  const classCards = m.classes.filter((x) => x.status.classId === cls || classIds.length === 1).map((x) => classCard(ctx, c, x, own)).join('');
  const intro = none ? `<section class="card empty" data-key="nocaster"><p>${icon('wand')}</p><p><b>${th('g2.sp.noneCasterTitle')}</b></p><p>${th('g2.sp.noneCaster')}</p></section>` : '';
  return `${head}${concBanner(ctx, c, own)}${blockedBanner(ctx, m)}${sync}${intro}<div class="g2-sp-grid" data-key="grid"><div class="g2-sp-side">${classCards}${slotsCard(ctx, c, d, own)}</div>
    <section class="card g2-sp-lists${cartes ? ' fsc-cartes' : ''}" data-key="lists" aria-label="${th('g2.sp.lists')}">${tabs}${outils}${filters(ctx)}<div class="g2-sp-body" data-key="body-${esc(tab)}-${esc(cls)}" aria-live="polite">${body}</div></section></div>
    <p class="xsmall muted g2-srd">${th('g2.srd')}</p>`;
}
/** Modèle d'un sort de la fiche (classe donnée, ou hors classe). */
function trouverSort(m, id, classId) {
  const g = classId ? m.classes.find((x) => x.status.classId === classId) : null;
  const all = g ? [...g.cantrips, ...g.prepared, ...g.book, ...g.known] : m.other;
  return all.find((x) => x.id === id) || null;
}
const classIdRec = (id) => ({ ...(SPELL_REC[id] || {}) });
/** Sorts proposés à l'ajout : sans les fiches masquées par le MJ pour un joueur (settings.hiddenRefs) ; les sorts déjà sur la fiche ne changent pas. */
const addable = (ctx, srd) => (ctx.role === 'gm' ? srd : withoutHidden(srd, hiddenRefs(), 'sort'));
const SPELL_REC = Object.fromEntries(Object.entries(SPELLCASTING).map(([k, v]) => [k, v.recommended || {}]));

/** DD des sorts hors classe (espèce, Initié à la magie) : 8 + modificateur + maîtrise, par caractéristique choisie. */
function otherDc(ctx, c, m) {
  const abs = [...new Set(m.other.map((v) => v.entry?.ability).filter(Boolean))];
  if (!abs.length) return '';
  return `<p class="chips g2-dc">${abs.map((ab) => { const mod = m.d.mods[ab]; return `<span class="pill">${ctx.esc(abName(ctx, ab))} · ${ctx.th('g2.sp.dc', { n: 8 + mod + m.d.pb })} · ${ctx.th('g2.sp.atk', { n: sign(mod + m.d.pb) })}</span>`; }).join('')}</p>`;
}

// ------------------------------------------------------------ lancer
/** Feuille « Lancer » : façon de lancer (emplacement, pacte, rituel, aptitude), avertissement de concentration. */
async function castFlow(ctx, c, id, classId, ghost) {
  const srd = await srdData(spellFile(c));
  const m = spellBookModel(c.sheet, srd);
  const pool = classId ? m.classes.find((g) => g.status.classId === classId) : null;
  const all = pool ? [...pool.cantrips, ...pool.prepared, ...pool.book, ...pool.known] : m.other;
  const v = all.find((x) => x.id === id);
  if (!v) return;
  const lab = ctx.termText(v.en, v.fr);
  const base = { ...(ghost ? { spell: srd.find((r) => r.id === id) } : { id }), ...(classId ? { classId } : {}) };
  if (!v.cast?.ok) { ctx.toast(v.cast?.reason === 'not-prepared' ? ctx.t('g2.sp.whyNotPrepared') : ctx.t('g2.sp.whyNoSlot'), { type: 'warn' }); return; }
  // sort mineur : rien à dépenser, un geste suffit
  // 3.1 (JO2) : lancé, la carte passe en plein écran (grand moment) et la gemme de l'emplacement s'éteint
  const lance = async (args) => {
    const avant = derive(c.sheet);
    const r = await act(ctx, c, 'cast', args, { sound: 'ok' });
    const apres = curChar(ctx)?.sheet;
    if (r && apres) lancerEnGrand(v, avant, derive(apres));
    return r;
  };
  if (v.level === 0) { await lance(base); return; }
  const ways = castWays(c.sheet, v);
  const st = { way: (ways.find((w) => w.kind === 'atwill') || ways.find((w) => w.kind === 'slot') || ways.find((w) => w.kind === 'pact') || ways[0])?.key };
  const n = normalizeSheet(c.sheet);
  const conc = v.conc && n.concentration ? (concentrationLabel(n, ctx.lang) || n.concentration.spell) : '';
  const wayLabel = (w) => {
    if (w.kind === 'slot') return ctx.t('g2.cast.slot', { n: w.level, left: w.left });
    if (w.kind === 'pact') return ctx.t('g2.cast.pact', { n: w.level, left: w.left });
    if (w.kind === 'ritual') return ctx.t('g2.cast.ritual');
    if (w.kind === 'atwill') return ctx.t('g2.cast.atWill');
    const r = n.resources[w.resource];
    return ctx.t('g2.cast.free', { name: r ? (ctx.lang === 'en' ? r.nameEn || r.name : ctx.termText(r.nameEn || r.name, r.name)) : w.resource, left: w.left });
  };
  const render = () => {
    const w = ways.find((x) => x.key === st.way);
    const up = w && w.level && w.level > v.level && w.kind !== 'ritual';
    return `<p class="g2-cast-tags">${spellTags(v)} <small class="muted">${ctx.esc(spellBrief(v))}</small></p>
      <fieldset class="field"><legend>${ctx.th('g2.cast.how')}</legend><div class="stack tight g2-ways" role="radiogroup" aria-label="${ctx.th('g2.cast.how')}">${ways.map((x) => `<label class="esp-visopt g2-way" data-key="w-${ctx.esc(x.key)}"><input type="radio" name="way" value="${ctx.esc(x.key)}" data-sc="way"${x.key === st.way ? ' checked' : ''}><span><b>${ctx.esc(wayLabel(x))}</b>${x.kind === 'ritual' ? `<small>${ctx.th('g2.cast.ritualHint')}</small>` : x.kind === 'free' ? `<small>${ctx.th('g2.cast.freeHint')}</small>` : ''}</span></label>`).join('')}</div></fieldset>
      ${up ? `<p class="banner small">${ctx.icon('levelup')}<span>${ctx.th('g2.cast.upcast', { n: w.level })}${v.hl ? ` <span lang="en">${ctx.esc(v.hl)}</span>` : ''}</span></p>` : ''}
      ${conc ? `<p class="banner warn small" role="alert">${ctx.icon('focus')}<span>${ctx.th('g2.cast.concReplace', { old: conc, spell: lab })}</span></p>` : v.conc ? `<p class="hint">${ctx.icon('focus')} ${ctx.th('g2.cast.concStart')}</p>` : ''}
      <p class="hint">${ctx.th('g2.cast.effects')}</p>
      <div class="row end esp-wiz-f"><button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-sa="go"${w ? '' : ' disabled'}>${ctx.icon('wand')}<span>${ctx.th('g2.sp.cast')}</span></button></div>`;
  };
  flowSheet({
    title: `${ctx.icon('wand')} ${ctx.th('g2.cast.title', { name: lab })}`, render,
    handlers: {
      way: (el, s) => { st.way = el.value; s.redraw(); },
      go: async (b, s) => { const w = ways.find((x) => x.key === st.way); if (!w) return; s.close(true); await lance({ ...base, ...w.args }); },
    },
  });
}

// ------------------------------------------------------------ définition de la vue
const curChar = (ctx) => shownChar(ctx);
// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'sorts', scope: 'campaign', title: 'g2.nav.sorts', navTitle: 'g2.nav.sorts', icon: 'wand', nav: true, order: 12, roles: ['gm', 'player'], space: 'perso', spaceAfter: 'fiche' };
export default {
  ...lazy,
  render,
  actions: {
    'g2-tab': (el, ctx) => ctx.set({ tab: el.dataset.tab, ...(el.dataset.cls ? { cls: el.dataset.cls } : {}), more: false }),
    'g2-tabr': (el, ctx) => ctx.set({ tab: el.value, more: false, open: null }),
    'g2-cls': (el, ctx) => ctx.set({ cls: el.dataset.cls, more: false }),
    'g2-flt': (el, ctx) => ctx.set({ [el.dataset.k]: !ctx.ui[el.dataset.k] }),
    'g2-more': (el, ctx) => ctx.set({ more: true }),
    // 3.1 (JO2) : cartes ou liste ; carte entière d'un sort
    'fsc-vue': (el, ctx) => { retenirVueSorts(el.value); ctx.set({ open: null }); },
    'fsc-ouvrir': async (el, ctx) => {
      const c = curChar(ctx);
      if (!c?.sheet) return;
      const v = trouverSort(spellBookModel(c.sheet, await srdData(spellFile(c))), el.dataset.id, el.dataset.cls || '');
      if (v) ouvrirCarte(ctx, v);
    },
    'g2-open': (el, ctx) => ctx.set({ open: ctx.ui.open === el.dataset.keyId ? null : el.dataset.keyId }),
    'g2-conc-off': (el, ctx) => act(ctx, curChar(ctx), 'concentration', { on: false }),
    'g2-slot': (el, ctx) => act(ctx, curChar(ctx), el.dataset.on === '1' ? 'useSlot' : 'recoverSlot', { level: Number(el.dataset.l) }),
    'g2-pact': (el, ctx) => act(ctx, curChar(ctx), el.dataset.on === '1' ? 'useSlot' : 'recoverSlot', { pact: true }),
    'g2-cast': (el, ctx) => { const c = curChar(ctx); if (!c) return; if (el.getAttribute('aria-disabled') === 'true') { ctx.toast(el.title || ctx.t('g2.sp.whyNoSlot'), { type: 'warn' }); return; } return castFlow(ctx, c, el.dataset.id, el.dataset.cls || '', el.dataset.ghost === '1'); },
    'g2-prep': (el, ctx) => {
      if (el.getAttribute('aria-disabled') === 'true') { ctx.toast(el.title, { type: 'warn' }); return null; }
      return act(ctx, curChar(ctx), 'spellPrepare', { id: el.dataset.id, classId: el.dataset.cls || undefined, on: el.getAttribute('aria-pressed') !== 'true' });
    },
    'g2-rm': (el, ctx) => act(ctx, curChar(ctx), 'spellRemove', { id: el.dataset.id, ...(el.dataset.cls ? { classId: el.dataset.cls } : {}) }),
    'g2-add': async (el, ctx) => {
      if (el.getAttribute('aria-disabled') === 'true') { ctx.toast(el.title, { type: 'warn' }); return null; }
      const c = curChar(ctx);
      const srd = await srdData(spellFile(c));
      const rec = srd.find((r) => r.id === el.dataset.id);
      if (!rec) return null;
      const classId = el.dataset.cls || '';
      if (!classId) {
        // sort hors classe : d'où vient-il ? (objet, don, espèce, autre) — aucun contrôle de liste
        const v = await ctx.form({ title: ctx.t('g2.sp.addOtherTitle', { name: ctx.termText(rec.n, rec.fr) }), fields: [{ id: 'source', label: ctx.t('g2.sp.source'), type: 'select', value: 'item', options: ['item', 'feat', 'species', 'other'].map((x) => [x, ctx.t('g2.sp.src.' + x)]) }, { id: 'note', label: ctx.t('g2.sp.note'), maxlength: 120, placeholder: ctx.t('g2.sp.notePh') }], ok: ctx.t('g2.sp.addOther') });
        if (!v) return null;
        return act(ctx, c, 'spellAdd', { spell: rec, source: v.source, ...(v.note ? { note: v.note } : {}) });
      }
      const wizard = !!spellcastingOf(classId)?.spellbook;
      return act(ctx, c, 'spellAdd', { spell: rec, classId, ...(rec.lvl > 0 && !wizard ? { prepared: true } : {}) });
    },
    'g2-sync': async (el, ctx) => {
      const c = curChar(ctx);
      const srd = await srdData(spellFile(c));
      const extract = syncExtract(c.sheet, srd);
      if (extract.length) await act(ctx, c, 'spellSync', { spells: extract });
    },
    'g2-land': async (el, ctx) => {
      const c = curChar(ctx);
      if (!c?.sheet) return;
      const build = { ...(c.sheet.build || {}), options: { ...(c.sheet.build?.options || {}), land: el.value || undefined } };
      if (!el.value) delete build.options.land;
      const res = await saveSheet(ctx, c, { ...c.sheet, build }, ctx.t('g2.sp.landSaved'));
      if (!res) return;
      const srd = await srdData(spellFile(res));
      const extract = syncExtract(res.sheet, srd);
      if (extract.length) await act(ctx, res, 'spellSync', { spells: extract }, { quiet: true });
    },
    'g2-lvl': (el, ctx) => { const c = curChar(ctx); if (c) (hooks.guidedLevelUp || guidedLevelUp)(ctx, c); },
  },
  binds: { q: (_v, ctx) => { ctx.ui.more = false; }, lv: (_v, ctx) => { ctx.ui.more = false; }, rng: (_v, ctx) => { ctx.ui.more = false; } },
};
