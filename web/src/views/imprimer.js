/* Fiches imprimables (lot 3) : aperçu fidèle de la page puis boîte d'impression du navigateur (« Enregistrer en PDF »
   compris), sans bibliothèque. Tout le reste de l'interface disparaît à l'impression ; lisible en noir et blanc.
   Routes :
     #/c/<cid>/imprimer/sorts/<perso>[?set=all]  cartes des sorts d'un personnage (prêts, ou tous ceux de la fiche)
     #/c/<cid>/imprimer/liste/<liste>            cartes des sorts et blocs des monstres d'une liste du compendium
     #/c/<cid>/imprimer/sort/<id>                carte d'un sort (version de la campagne ou contenu maison)
     #/c/<cid>/imprimer/monstre/<id>             bloc de stats d'un monstre
     #/c/<cid>/imprimer/rencontre/<id>           blocs de stats d'une rencontre (MJ)
     #/c/<cid>/imprimer/aide/<perso>             aide-mémoire du joueur (une page A4)
     #/c/<cid>/imprimer/fiche/<perso>            fiche complète (2.8, J9 : deux ou trois pages A4, parties au choix)
     #/c/<cid>/imprimer/chronique/<perso>        chronique du personnage (2.8, J7 : selon le partage de la fiche)
   Les données viennent des mêmes routes que les écrans (permissions du serveur) ; les statistiques des monstres suivent
   le réglage du MJ comme dans le compendium. Mise en page pure dans _imprimer-logic.js. */
import { go } from '../core/router.js';
import { srdApi, currentRulesetInfo } from '../core/ruleset.js';
import { derive, ABILITIES } from '../../../shared/rules/index.js';
import { knownTerm } from '../../../shared/i18n-terms.js';
import { attributionHtml, useRefData, skel, CLASS_FR_EN } from './_outils.js';
import { useSrd, spellLevelText } from './_perso-ui.js';
import { spellBookModel, spellVm, sortSpells, castTimeText, rangeText, durationText, componentsText } from './_perso-logic.js';
import { listItems } from './_listes-logic.js';
import { useSrdStats } from './_wiki.js';
import { useMonsters } from './_mj.js';
import { printHref, CARD, planCard, paginate, saves, autoColumns, crLabel, signed, firstSentence, slotRows, FICHE_PARTS, ficheParts, ficheLines, packBlocks, shortText } from './_imprimer-logic.js';
// 2.8 (J9, J7) : fiche complète et chronique
import { training } from '../../../shared/rules/items.js';
import { COINS as COIN_TERMS } from '../../../shared/i18n-terms.js';
import { creatureName, crText, KIND_NAMES } from '../../../shared/creatures.js';
import { highlights } from '../../../shared/chronicle.js';
import { assetUrl } from './_espace.js';
import { fmtWeight } from './_g1-logic.js';
import { moduleOn } from '../core/modules.js';
import { initials } from '../core/util.js';
import { splitDistName } from '../core/units.js';
import { chronicleKey, countsHtml, timelineHtml, classLineOf } from './_chronique.js';
import { texte, vfOf } from '../core/srd-vf.js';
import { vignetteHtml, visuelsParFiche } from './_visuels-icones.js'; // 4.0 (finitions-b) : visuel ou icône des fiches imprimées

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const AB_EN = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
const EN_FR_CLASS = Object.fromEntries(Object.entries(CLASS_FR_EN).map(([fr, en]) => [en, fr]));


/** Terme court : anglais seul en anglais ; une seule forme si les deux ne diffèrent que par les accents. */
const short = (ctx, en, fr) => (ctx.lang === 'en' || !fr ? en || fr || '' : fold(en) === fold(fr) ? fr : ctx.termText(en, fr));
/** Nom principal et forme française (seconde ligne) selon la préférence des termes. */
function names(ctx, en, fr) {
  const t = ctx.termText(en, fr);
  const m = /^(.*) \((.*)\)$/.exec(t);
  return m && t !== en ? [m[1], m[2]] : [t, ''];
}
const known = (ctx, v) => { const k = v ? knownTerm(v) : null; return k ? ctx.termText(k.en, k.fr) : String(v || ''); };
const knownList = (ctx, v) => String(v || '').split(/\s*,\s*/).filter(Boolean).map((x) => known(ctx, x)).join(', ');
const classList = (ctx, cls) => (Array.isArray(cls) ? cls : []).map((c) => (ctx.lang === 'en' ? c : EN_FR_CLASS[c] || c)).join(', ');

// ------------------------------------------------------------ cartes de sorts
/** Texte d'une carte : composante matérielle, description, emplacement supérieur (4.0 : texte officiel du SRD français en français). */
function spellText(ctx, v) {
  const T = (k) => texte(ctx.lang, v, k);
  const mat = T('mat'), hl = T('hl');
  return [mat ? `_${ctx.t('pr.card.mat')} ${mat.replace(/_/g, '')}_` : '', T('d') || '', hl ? `**${ctx.t('pr.card.hl')}.** ${String(hl).replace(/\*\*/g, '')}` : ''].filter(Boolean).join('\n');
}
/** Cartes (une ou plusieurs par sort) : [{ v, text, tier, part, parts, cut }]. */
function spellCards(ctx, list, { cont = true } = {}) {
  const out = [];
  for (const v of list) {
    const text = spellText(ctx, v);
    if (!text) { out.push({ v, text: '', tier: 'n', part: 1, parts: 1, cut: false, empty: true }); continue; }
    const p = planCard(text, { cont });
    p.parts.forEach((tx, i) => out.push({ v, text: tx, tier: p.tier, part: i + 1, parts: p.parts.length, cut: p.cut }));
  }
  return out;
}
/** 4.0 (finitions-b) : visuel de la campagne (ou icône) d'une fiche de règles imprimée ; rien tant que la carte des icônes
    n'est pas arrivée, ni hors campagne. */
function printVis(ctx, kind, id) {
  if (!id || !ctx.cid || !ctx.role || !ctx.path) return '';
  const ic = ctx.use(ctx.path('/visuels/icones'), { ttl: 24 * 3600 * 1000 }).data;
  return ic ? vignetteHtml(ic, visuelsParFiche(ctx.use(ctx.path('/visuels')).data), kind, id, 'pr-vis') : '';
}
function cardHtml(ctx, c, i, foot) {
  const { esc, th } = ctx;
  const v = c.v;
  const [main, sub] = names(ctx, v.en, v.fr);
  const more = c.part < c.parts ? `<p class="pr-card-more">${th('pr.card.next')}</p>` : c.cut ? `<p class="pr-card-more">${th('pr.card.cut')}</p>` : '';
  const vf = vfOf(ctx.lang, v);
  const body = c.empty ? `<p class="pr-card-none">${th('pr.card.noText')}</p>` : `<div class="pr-card-t" lang="${vf?.d ? 'fr' : 'en'}">${ctx.md(c.text)}</div>`;
  const tags = [v.conc ? `<span class="pr-tag">${esc(ctx.termText('Concentration', 'Concentration'))}</span>` : '', v.ritual ? `<span class="pr-tag">${esc(ctx.termText('Ritual', 'Rituel'))}</span>` : ''].join('');
  const footer = `<footer class="pr-card-f"><span>${esc(foot || classList(ctx, v.lists))}</span>${c.parts > 1 ? `<span>${c.part}/${c.parts}</span>` : ''}</footer>`;
  if (c.part > 1) {
    return `<article class="pr-card t-${c.tier} cont" data-key="cd-${i}"><header class="pr-card-h"><h3>${esc(main)} <small>${th('pr.card.cont')}</small></h3></header>${body}${more}${footer}</article>`;
  }
  const st = [['pr.card.ct', vf?.ct || castTimeText(v.ct, ctx.lang, ctx.termText)], ['pr.card.rng', vf?.rng || rangeText(v.rng, ctx.lang, ctx.termText)], ['pr.card.cmp', componentsText(v.cmp)], ['pr.card.dur', vf?.dur || durationText(v.dur, ctx.lang)]];
  return `<article class="pr-card t-${c.tier}" data-key="cd-${i}">
    <header class="pr-card-h">${printVis(ctx, 'sort', v.id)}<h3>${esc(main)}</h3>${sub ? `<p class="pr-card-fr">${esc(sub)}</p>` : ''}
      <p class="pr-card-meta">${esc(spellLevelText(v.level))}${v.school ? ` · ${esc(short(ctx, v.school, v.schoolFr))}` : ''}${tags}</p></header>
    <dl class="pr-card-st">${st.map(([k, x]) => `<div><dt>${th(k)}</dt><dd>${esc(x || '—')}</dd></div>`).join('')}</dl>
    ${body}${more}${footer}</article>`;
}
/** Repères de coupe autour des cartes d'une page (traits dans la marge, dans le prolongement des lignes de coupe). */
function cropMarks(n) {
  const cols = Math.min(3, n), rows = Math.ceil(n / 3);
  const out = [];
  for (let x = 0; x <= cols; x++) {
    out.push(`<span class="pr-tk v" style="left:${x * CARD.w - 0.1}mm;top:-3mm"></span>`, `<span class="pr-tk v" style="left:${x * CARD.w - 0.1}mm;top:${rows * CARD.h + 0.4}mm"></span>`);
  }
  for (let y = 0; y <= rows; y++) {
    out.push(`<span class="pr-tk h" style="top:${y * CARD.h - 0.1}mm;left:-2.4mm"></span>`, `<span class="pr-tk h" style="top:${y * CARD.h - 0.1}mm;left:${cols * CARD.w + 0.4}mm"></span>`);
  }
  return `<span class="pr-tks" aria-hidden="true">${out.join('')}</span>`;
}
/** Pages de cartes (9 par page A4), repères de coupe et attribution au pied de chaque page. */
function cardPages(ctx, cards, { foot = '', attrib = true } = {}) {
  return paginate(cards).map((page, p) => `<section class="pr-sheet pr-cards" data-key="pg-${p}" aria-label="${ctx.th('pr.page', { n: p + 1 })}">
    <div class="pr-grid">${page.map((c, i) => cardHtml(ctx, c, p * 9 + i, foot)).join('')}${cropMarks(page.length)}</div>
    ${attrib ? `<footer class="pr-sheet-f">${attributionHtml()}</footer>` : ''}</section>`).join('');
}

// ------------------------------------------------------------ blocs de stats
const termL = (ctx, en, fr) => ctx.term(en, fr, { bold: false });
/** Capacités d'un bloc : nom en gras italique (HTML direct, le mini-Markdown n'imbrique pas l'italique dans le gras). */
const traitList = (ctx, arr) => (Array.isArray(arr) ? arr : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x)).filter((x) => x && (x.n || x.d))
  .map((x) => {
    const n = String(x.n || '').replace(/[*_]/g, '').trim().replace(/\.$/, '');
    const lead = n ? `<b class="pr-sb-trn"><i>${ctx.esc(n)}.</i></b> ` : '';
    const body = ctx.md(x.d || '');
    return `<div class="pr-sb-tr">${body.startsWith('<p>') ? body.replace('<p>', `<p>${lead}`) : `<p>${lead}</p>${body}`}</div>`;
  }).join('');
/** Séparateur de liste selon la langue (espace avant le point-virgule en français). */
const semi = (ctx) => (ctx.lang === 'en' ? '; ' : ' ; ');
function statBlockHtml(ctx, x, { count = 0, key = '' } = {}) {
  const { esc, th } = ctx;
  const [main, sub] = names(ctx, x.n || x.name || '', x.fr || '');
  const sv = saves(x);
  const abbr = (a) => (ctx.lang === 'en' ? a.abbr.en : (ctx.prefs.termsStyle === 'french' ? a.abbr.fr : a.abbr.en));
  const cell = (i) => { const a = ABILITIES[i]; const sc = x.ab?.[i] ?? 10; return `<th scope="row">${esc(abbr(a))}</th><td>${esc(sc)}</td><td>${esc(signed(Math.floor((Number(sc) - 10) / 2)))}</td><td>${esc(signed(sv[AB_EN[i]]))}</td>`; };
  const head = `<tr>${`<td></td><td></td><th scope="col">${th('pr.sb.mod')}</th><th scope="col">${th('pr.sb.save')}</th>`.repeat(3)}</tr>`;
  const ab = `<table class="pr-sb-ab"><thead>${head}</thead><tbody><tr>${cell(0)}${cell(1)}${cell(2)}</tr><tr>${cell(3)}${cell(4)}${cell(5)}</tr></tbody></table>`;
  const kv = (rows) => `<dl class="pr-sb-kv">${rows.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const init = x.init != null ? `${signed(Number(x.init))}${x.initScore != null ? ` (${esc(x.initScore)})` : ''}` : '';
  // 4.0 : textes officiels du SRD français (x.vf) pour un lecteur en français ; nombres : données anglaises
  const vf = vfOf(ctx.lang, x);
  const T = (k) => texte(ctx.lang, x, k);
  const sec = (en, fr, k) => { const arr = T(k); return Array.isArray(arr) && arr.length ? `<h4>${termL(ctx, en, fr)}</h4>${traitList(ctx, arr)}` : ''; };
  return `<article class="pr-sb" data-key="sb-${esc(key || x.id || main)}">
    ${printVis(ctx, 'monstre', x.id)}<h3>${esc(main)}${count > 1 ? ` <small>× ${count}</small>` : ''}</h3>${sub ? `<p class="pr-sb-fr">${esc(sub)}</p>` : ''}
    ${vf?.ty ? `<p class="pr-sb-sub" lang="fr">${esc(vf.ty)}</p>` : `<p class="pr-sb-sub" lang="en">${esc([x.sz, x.ty].filter(Boolean).join(' '))}${x.al ? `, ${esc(x.al)}` : ''}</p>`}
    ${kv([[termL(ctx, 'AC', 'CA'), esc(x.ac ?? '')], [termL(ctx, 'Initiative', 'Initiative'), init], [termL(ctx, 'HP', 'PV'), x.hp != null ? `${esc(x.hp)}${x.hd ? ` (${esc(x.hd)})` : ''}` : ''], [termL(ctx, 'Speed', 'Vitesse'), `<span lang="${vf?.spd ? 'fr' : 'en'}">${esc(T('spd') || '')}</span>`]])}
    ${ab}
    ${kv([[termL(ctx, 'Skills', 'Compétences'), esc(T('sk') || '')], [termL(ctx, 'Vulnerabilities', 'Vulnérabilités'), esc(T('vul') || '')], [termL(ctx, 'Resistances', 'Résistances'), esc(T('res') || '')],
      [termL(ctx, 'Immunities', 'Immunités'), esc(vf?.imm || [x.imm, x.ci].filter(Boolean).join(semi(ctx)))], [termL(ctx, 'Gear', 'Équipement'), esc(T('gear') || '')], [termL(ctx, 'Senses', 'Sens'), esc(T('sen') || '')],
      [termL(ctx, 'Languages', 'Langues'), esc(T('lng') || '')], [termL(ctx, 'CR', 'FP'), x.cr != null ? `${esc(crLabel(x.cr))}${x.xp != null ? ` (${esc(ctx.fmtNum(x.xp))} XP${x.pb ? ` · ${termL(ctx, 'PB', 'BM')} +${esc(x.pb)}` : ''})` : ''}` : '']])}
    <div class="pr-sb-body" lang="${vf ? 'fr' : 'en'}">${sec('Traits', 'Traits', 'tr')}${sec('Actions', 'Actions', 'ac_')}${sec('Bonus Actions', 'Actions bonus', 'ba')}${sec('Reactions', 'Réactions', 're')}${sec('Legendary Actions', 'Actions légendaires', 'la')}</div></article>`;
}
/** PNJ maison d'une rencontre (pas de fiche) : nom, CA, PV, XP. */
function npcBlockHtml(ctx, l, i) {
  const { esc } = ctx;
  return `<article class="pr-sb pr-sb-mini" data-key="sbn-${i}"><h3>${esc(l.name || '?')}${l.count > 1 ? ` <small>× ${esc(l.count)}</small>` : ''}</h3>
    <dl class="pr-sb-kv"><div><dt>${termL(ctx, 'AC', 'CA')}</dt><dd>${esc(l.ac ?? '—')}</dd></div><div><dt>${termL(ctx, 'HP', 'PV')}</dt><dd>${esc(l.hp ?? '—')}</dd></div>${l.xp ? `<div><dt>XP</dt><dd>${esc(ctx.fmtNum(l.xp))}</dd></div>` : ''}</dl></article>`;
}
/** Section des blocs (flux A4, une ou deux colonnes). */
function blocksSection(ctx, blocks, cols, { attrib = true } = {}) {
  return `<section class="pr-sheet pr-flow pr-blocks cols-${cols}" data-key="blocks" aria-label="${ctx.th('pr.sb.title')}"><div class="pr-cols">${blocks.join('')}</div>
    ${attrib ? `<footer class="pr-sheet-f">${attributionHtml()}</footer>` : ''}</section>`;
}
const countCards = (ctx, n) => `${ctx.t('pr.count.cards', { n })} · ${ctx.t('pr.count.pages', { n: Math.ceil(n / 9) })}`;
const colsOf = (ctx, list) => (ctx.ui.cols === '1' || ctx.ui.cols === '2' ? Number(ctx.ui.cols) : list.some((x) => autoColumns(x) === 2) || list.length > 1 ? 2 : 1);

// ------------------------------------------------------------ documents
const state = (q) => (q.loading && !q.data ? 'loading' : q.error ? 'error' : 'ok');
const errMsg = (ctx, q) => (q.error?.status === 404 ? ctx.th('pr.notFound') : ctx.esc(q.error?.message || ctx.t('outils.loadError')));
/** Personnage dont la fiche m'est lisible (le mien, ou partagé en entier avec le MJ). */
function readableChar(ctx, id) {
  const q = ctx.use(ctx.path('/characters'));
  const c = (q.data?.items || []).find((x) => x.id === id && x.sheet) || null;
  return { q, c };
}
const cardOpts = (ctx) => `<label class="check"><input type="checkbox" data-a="pr-opt" data-k="cut"${ctx.ui.cut ? ' checked' : ''}><span>${ctx.th('pr.opt.cut')}</span></label>`;
const colOpts = (ctx, cols) => `<span class="seg sm" role="radiogroup" aria-label="${ctx.th('pr.opt.cols')}">${['1', '2'].map((n) => `<label><input type="radio" name="pr-cols" value="${n}" data-a="pr-cols"${String(cols) === n ? ' checked' : ''}><span>${ctx.th('pr.opt.col' + n)}</span></label>`).join('')}</span>`;

const DOCS = {
  /** Cartes des sorts d'un personnage. */
  sorts(ctx, id) {
    const { q, c } = readableChar(ctx, id);
    const back = c ? ctx.href({ cid: ctx.cid, view: 'sorts', id: c.id }) : ctx.href({ cid: ctx.cid, view: 'sorts' });
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    if (!c) return { back, state: 'error', error: ctx.th('pr.notFound') };
    const data = useSrd(ctx, 'srd-sorts.json');
    if (data.loading && !data.data) return { back, state: 'loading', title: ctx.t('pr.doc.sorts', { name: c.name }) };
    const m = spellBookModel(c.sheet, Array.isArray(data.data) ? data.data : []);
    const all = ctx.route.params?.get('set') === 'all';
    const list = [...m.classes.flatMap((g) => [...g.cantrips, ...g.prepared, ...(all ? [...g.book, ...g.known] : [])]), ...m.other];
    const seen = new Set();
    const spells = sortSpells(list.filter((v) => { const k = v.id || v.en; if (seen.has(k)) return false; seen.add(k); return true; }), ctx.lang);
    const cards = spellCards(ctx, spells, { cont: !ctx.ui.cut });
    const set = `<span class="seg sm" role="radiogroup" aria-label="${ctx.th('pr.opt.set')}">${['ready', 'all'].map((k) => `<label><input type="radio" name="pr-set" value="${k}" data-a="pr-set"${(all ? 'all' : 'ready') === k ? ' checked' : ''}><span>${ctx.th('pr.set.' + k)}</span></label>`).join('')}</span>`;
    return {
      back, title: ctx.t('pr.doc.sorts', { name: c.name }), opts: `${set}${cardOpts(ctx)}`,
      count: countCards(ctx, cards.length),
      html: cards.length ? cardPages(ctx, cards, { foot: c.name }) : '', empty: ctx.t('pr.empty.spells'),
    };
  },
  /** Carte d'un sort du compendium. */
  sort(ctx, id) {
    const q = ctx.use(srdApi(`/sort/${encodeURIComponent(id)}`), { ttl: 24 * 3600 * 1000 });
    const back = ctx.href({ cid: ctx.cid, view: 'regles', id: 'sort', rest: [id] });
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    const x = q.data?.item || {};
    const cards = spellCards(ctx, [spellVm(x)], { cont: !ctx.ui.cut });
    return { back, title: ctx.t('pr.doc.sort', { name: names(ctx, x.n, x.fr)[0] }), opts: cardOpts(ctx), count: countCards(ctx, cards.length), html: cardPages(ctx, cards, { attrib: !q.data?.homebrew }) };
  },
  /** Bloc de stats d'un monstre du compendium. */
  monstre(ctx, id) {
    const q = ctx.use(srdApi(`/monstre/${encodeURIComponent(id)}`), { ttl: 24 * 3600 * 1000 });
    const back = ctx.href({ cid: ctx.cid, view: 'regles', id: 'monstre', rest: [id] });
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    const x = q.data?.item || {};
    const hb = !!q.data?.homebrew;
    // même règle que le compendium, maison compris ; le serveur retire déjà les statistiques maison cachées (statsHidden)
    const see = !x.statsHidden && useSrdStats(ctx).canSee(id);
    const cols = colsOf(ctx, [x]);
    // statistiques cachées par le MJ : rien à imprimer (même règle que le compendium)
    return {
      back, title: ctx.t('pr.doc.monstre', { name: names(ctx, x.n, x.fr)[0] }), opts: see ? colOpts(ctx, cols) : '',
      html: see ? blocksSection(ctx, [statBlockHtml(ctx, x)], cols, { attrib: !hb }) : '', empty: ctx.t('pr.sb.hidden'),
    };
  },
  /** Cartes des sorts et blocs des monstres d'une liste. */
  liste(ctx, id) {
    const q = ctx.use(ctx.path(`/entries/${encodeURIComponent(id)}`));
    const back = ctx.href({ cid: ctx.cid, view: 'regles', params: { f: 'listes' } });
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    const l = q.data || {};
    const items = listItems(l);
    const sp = items.filter((it) => it.k === 'sort');
    const mo = items.filter((it) => it.k === 'monstre');
    const qs = [...sp, ...mo].map((it) => ({ it, q: ctx.use(srdApi(`/${it.k}/${encodeURIComponent(it.id)}`), { ttl: 24 * 3600 * 1000 }) }));
    if (qs.some((x) => x.q.loading && !x.q.data)) return { back, state: 'loading', title: ctx.t('pr.doc.liste', { name: l.title || '' }) };
    const got = qs.filter((x) => x.q.data?.item);
    const spells = got.filter((x) => x.it.k === 'sort').map((x) => spellVm(x.q.data.item));
    const rule = useSrdStats(ctx);
    const monsAll = got.filter((x) => x.it.k === 'monstre');
    // monstres aux statistiques cachées par le MJ : pas imprimés, signalés dans la barre d'outils
    const mons = monsAll.filter((x) => !x.q.data.item.statsHidden && rule.canSee(x.it.id));
    const cards = spellCards(ctx, spells, { cont: !ctx.ui.cut });
    const cols = colsOf(ctx, mons.map((x) => x.q.data.item));
    const blocks = mons.map((x) => statBlockHtml(ctx, x.q.data.item, { key: x.it.id }));
    const other = items.length - sp.length - mo.length;
    const missing = qs.length - got.length;
    const hidden = monsAll.length - mons.length;
    const notes = [other ? ctx.t('pr.list.other', { n: other }) : '', missing ? ctx.t('pr.list.missing', { n: missing }) : '', hidden ? ctx.t('pr.list.hidden', { n: hidden }) : ''].filter(Boolean).join(' ');
    return {
      back, title: ctx.t('pr.doc.liste', { name: l.title || ctx.t('ls.untitled') }),
      opts: `${cards.length ? cardOpts(ctx) : ''}${blocks.length ? colOpts(ctx, cols) : ''}`, notes,
      count: [cards.length ? countCards(ctx, cards.length) : '', blocks.length ? ctx.t('pr.count.blocks', { n: blocks.length }) : ''].filter(Boolean).join(' · '),
      html: `${cards.length ? cardPages(ctx, cards) : ''}${blocks.length ? blocksSection(ctx, blocks, cols) : ''}`, empty: ctx.t('pr.empty.list'),
    };
  },
  /** Blocs de stats d'une rencontre (MJ). */
  rencontre(ctx, id) {
    const back = ctx.href({ cid: ctx.cid, view: 'rencontres' });
    if (ctx.role !== 'gm') return { back, state: 'error', error: ctx.th('pr.gmOnly') };
    const q = ctx.use(ctx.path(`/entries/${encodeURIComponent(id)}`));
    const mq = useMonsters(ctx);
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    if (mq.loading && !mq.data) return { back, state: 'loading', title: ctx.t('pr.doc.rencontre', { name: q.data?.title || '' }) };
    const byId = new Map((Array.isArray(mq.data) ? mq.data : []).map((m) => [m.id, m]));
    const lines = q.data?.data?.monsters || [];
    const recs = lines.map((l) => (l.srd ? byId.get(l.srd) : null));
    const blocks = lines.map((l, i) => (recs[i] ? statBlockHtml(ctx, recs[i], { count: Number(l.count) || 1, key: `${l.srd}-${i}` }) : npcBlockHtml(ctx, l, i)));
    const cols = colsOf(ctx, recs.filter(Boolean));
    return {
      back, title: ctx.t('pr.doc.rencontre', { name: q.data?.title || '' }), opts: blocks.length ? colOpts(ctx, cols) : '',
      count: ctx.t('pr.count.blocks', { n: blocks.length }), html: blocks.length ? blocksSection(ctx, blocks, cols) : '', empty: ctx.t('pr.empty.enc'),
    };
  },
  /** Aide-mémoire du joueur. */
  aide(ctx, id) {
    const { q, c } = readableChar(ctx, id);
    const back = c ? ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }) : ctx.href({ cid: ctx.cid, view: 'fiche' });
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    if (!c) return { back, state: 'error', error: ctx.th('pr.notFound') };
    const rules = useRefData(ctx, 'srd-regles.json');
    const data = useSrd(ctx, 'srd-sorts.json');
    return { back, title: ctx.t('pr.doc.aide', { name: c.name }), html: aideHtml(ctx, c, Array.isArray(rules.data) ? rules.data : [], Array.isArray(data.data) ? data.data : []) };
  },
  /** 2.8 (J9) : fiche complète, deux ou trois pages A4 (fiche lisible : la mienne, ou partagée en entier). */
  fiche(ctx, id) {
    const { q, c } = readableChar(ctx, id);
    const back = c && c.mine ? ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }) : ctx.href({ cid: ctx.cid, view: c && ctx.role === 'gm' ? 'ecran-mj' : 'fiche' });
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    if (!c) return { back, state: 'error', error: ctx.th('pr.notFound') };
    const title = ctx.t('pr.doc.fiche', { name: c.name });
    const parts = ficheParts(ctx.ui);
    if (!moduleOn('chronique')) parts.chron = false;
    const cls = useSrd(ctx, 'srd-classes.json');
    const sp = parts.magic ? useSrd(ctx, 'srd-sorts.json') : null;
    const ch = parts.chron ? ctx.use(chronicleKey(ctx, c.id)) : null;
    if ((cls.loading && !cls.data) || (sp && sp.loading && !sp.data) || (ch && ch.loading && !ch.data)) return { back, state: 'loading', title };
    const out = ficheHtml(ctx, c, { srd: cls.data || {}, spells: Array.isArray(sp?.data) ? sp.data : [], chron: ch && !ch.error ? ch.data : null, parts, full: !!ctx.ui.fx_full });
    return { back, title, opts: ficheOpts(ctx, parts), count: ctx.t('pr.count.pages', { n: out.sheets }), html: out.html };
  },
  /** 2.8 (J7) : chronique d'un personnage (ce que le serveur me montre : partage de la fiche, modules). */
  chronique(ctx, id) {
    const back = ctx.href({ cid: ctx.cid, view: 'chronique', id });
    const q = ctx.use(chronicleKey(ctx, id));
    if (state(q) !== 'ok') return { back, state: state(q), error: errMsg(ctx, q) };
    const data = q.data || {};
    const c = data.character || {};
    const items = Array.isArray(data.items) ? data.items : [];
    const sub = [classLineOf(ctx, c), c.level && (c.classes?.length || 0) > 1 ? ctx.t('mj.level', { n: c.level }) : '' /* revue-ecrans : une seule classe, son niveau est déjà dit */, c.ownerName].filter(Boolean).join(' · ');
    const html = items.length ? `<section class="pr-sheet pr-flow pr-chron" data-key="chron">
      <header class="pr-aide-h"><div><h2>${ctx.th('chr.titleOf', { name: c.name || '' })}</h2>${sub ? `<p>${ctx.esc(sub)}</p>` : ''}${c.epitaph ? `<p class="pr-chron-ep">« ${ctx.esc(c.epitaph)} »</p>` : ''}</div>
        <p class="pr-aide-src">${ctx.esc(ctx.fmtDate(Date.now(), 'medium'))}</p></header>
      ${countsHtml(ctx, data.counts, { cls: 'pr-chron-counts' })}${timelineHtml(ctx, items, { print: true })}</section>` : '';
    return { back, title: ctx.t('pr.doc.chronique', { name: c.name || '' }), html, empty: ctx.t('chr.empty') };
  },
};

// ------------------------------------------------------------ aide-mémoire
function aideHtml(ctx, c, rules, srd) {
  const { esc, th } = ctx;
  const d = derive(c.sheet);
  const box = (label, value, sub = '') => `<div class="pr-box"><span class="pr-box-l">${label}</span><b class="pr-box-v">${value}</b>${sub ? `<span class="pr-box-s">${sub}</span>` : ''}</div>`;
  const cls = (d.classes || []).map((x) => `${ctx.termText(x.en, x.fr)} ${x.level}`).join(' / ');
  const head = `<header class="pr-aide-h"><div><h2>${esc(c.name)}</h2><p>${esc([d.species ? ctx.termText(d.species.en, d.species.fr) : '', cls || th('espace.mode.light'), th('pr.aide.level', { n: d.level })].filter(Boolean).join(' · '))}</p></div>
    <p class="pr-aide-src">${esc(currentRulesetInfo().short)} · ${esc(ctx.fmtDate(Date.now(), 'medium'))}</p></header>`;
  const hd = (d.hitDice || []).map((h) => `${h.max}${h.die}`).join(' + ');
  const vitals = `<div class="pr-vitals">${box(termL(ctx, 'Hit Points', 'Points de vie'), `${d.hp.max}`, th('pr.aide.hpNow'))}${box(termL(ctx, 'Armor Class', 'Classe d’armure'), d.ac)}${box(termL(ctx, 'Initiative', 'Initiative'), signed(d.init))}
    ${box(termL(ctx, 'Speed', 'Vitesse'), esc(ctx.dist(d.speed)))}${box(termL(ctx, 'Proficiency Bonus', 'Bonus de maîtrise'), signed(d.pb))}${box(termL(ctx, 'Passive Perception', 'Perception passive'), d.passive.perception)}${hd ? box(termL(ctx, 'Hit Dice', 'Dés de vie'), esc(hd)) : ''}</div>`;
  const abil = `<div class="pr-abil">${ABILITIES.map((a) => { const s = d.saves[a.id]; return `<div class="pr-ab"><span class="pr-ab-n">${esc(ctx.termText(a.en, a.fr))}</span><b>${signed(d.mods[a.id])}</b><span class="pr-ab-sc">${d.abilities[a.id]}</span><span class="pr-ab-sv">${s.prof ? '●' : '○'} ${th('pr.aide.save')} ${signed(s.bonus)}</span></div>`; }).join('')}</div>`;
  const skills = Object.entries(d.skills).sort((a, b) => ctx.termText(a[1].en, a[1].fr).localeCompare(ctx.termText(b[1].en, b[1].fr), ctx.lang))
    .map(([id, s]) => `<li data-key="sk-${esc(id)}"><span class="pr-dot">${s.prof === 2 ? '◆' : s.prof ? '●' : '○'}</span><span class="grow">${esc(ctx.termText(s.en, s.fr))}</span><b>${signed(s.bonus)}</b></li>`).join('');
  const atks = (d.attacks || []).map((a, i) => `<tr data-key="at-${i}"><td>${esc(ctx.lang === 'en' ? a.nameEn || a.name : ctx.termText(a.nameEn || a.name, a.name))}</td><td>${signed(a.hit)}</td><td>${esc(a.dmg)}${a.dmgType || a.type ? ` ${esc(knownList(ctx, a.dmgType || a.type))}` : ''}</td></tr>`).join('');
  const res = (d.resources || []).filter((r) => r.max > 0 && r.kind !== 'stock').map((r) => `<li data-key="rs-${esc(r.id)}"><span class="grow">${esc(ctx.lang === 'en' ? r.en : ctx.termText(r.en, r.fr))}</span><span class="pr-ticks">${'☐'.repeat(Math.min(20, r.max))}</span></li>`).join('');
  // sorts : DD, attaque, emplacements à cocher, sorts prêts par niveau
  const m = spellBookModel(c.sheet, srd);
  const ready = sortSpells([...m.classes.flatMap((g) => [...g.cantrips, ...g.prepared]), ...m.other], ctx.lang);
  const { rows, pact } = slotRows(d);
  const byLevel = new Map();
  for (const v of ready) { if (!byLevel.has(v.level)) byLevel.set(v.level, []); byLevel.get(v.level).push(names(ctx, v.en, v.fr)[0]); }
  const magic = d.spellDc != null || ready.length ? `<section class="pr-aide-sec" data-key="magic"><h3>${th('pr.aide.spells')}</h3>
    ${d.spellDc != null ? `<p>${esc(ctx.termText('Spell Save DC', 'DD de sauvegarde des sorts'))} <b>${d.spellDc}</b> · ${esc(ctx.termText('Spell Attack', 'Attaque de sort'))} <b>${signed(d.spellAttack)}</b></p>` : ''}
    ${rows.length || pact ? `<ul class="pr-slots">${rows.map((r) => `<li>${th('pr.aide.slot', { n: r.level })} <span class="pr-ticks">${'☐'.repeat(r.boxes)}</span></li>`).join('')}${pact ? `<li>${esc(ctx.termText('Pact Magic', 'Magie de pacte'))} (${th('pr.aide.slot', { n: pact.level })}) <span class="pr-ticks">${'☐'.repeat(pact.boxes)}</span></li>` : ''}</ul>` : ''}
    ${[...byLevel.entries()].map(([lv, list]) => `<p class="pr-splist"><b>${esc(spellLevelText(lv))}</b> : ${esc(list.join(', '))}</p>`).join('')}</section>` : '';
  // actions en combat et états : textes de la version de règles de la campagne (première phrase), renvoi vers le compendium
  const actions = rules.filter((r) => r.k === 'action');
  const conds = rules.filter((r) => r.k === 'etat');
  const act = actions.length ? `<section class="pr-aide-sec pr-aide-acts" data-key="acts"><h3>${th('pr.aide.actions')}</h3><ul>${actions.map((r) => `<li data-key="ac-${esc(r.id)}"><b>${esc(ctx.termText(r.n, r.fr))}.</b> <span lang="en">${esc(firstSentence(r.d, 150))}</span></li>`).join('')}</ul></section>` : '';
  const cnd = conds.length ? `<section class="pr-aide-sec" data-key="conds"><h3>${th('pr.aide.conditions')}</h3><p class="pr-conds">${conds.map((r) => esc(ctx.termText(r.n, r.fr))).join(' · ')}</p><p class="pr-ref">${th('pr.aide.ref', { name: currentRulesetInfo().short })}</p></section>` : '';
  return `<section class="pr-sheet pr-flow pr-aide" data-key="aide">${head}${vitals}${abil}
    <div class="pr-aide-cols"><section class="pr-aide-sec" data-key="skills"><h3>${esc(ctx.termText('Skills', 'Compétences'))}</h3><ul class="pr-skills">${skills}</ul><p class="pr-legend">${th('pr.aide.legend')}</p></section>
      <div>${atks ? `<section class="pr-aide-sec" data-key="atks"><h3>${th('pr.aide.attacks')}</h3><table class="pr-atk"><thead><tr><th scope="col">${th('pr.aide.atkName')}</th><th scope="col">${th('pr.aide.atkHit')}</th><th scope="col">${th('pr.aide.atkDmg')}</th></tr></thead><tbody>${atks}</tbody></table></section>` : ''}
        ${res ? `<section class="pr-aide-sec" data-key="res"><h3>${th('pr.aide.resources')}</h3><ul class="pr-res">${res}</ul></section>` : ''}${magic}</div></div>
    ${act}${cnd}<footer class="pr-sheet-f">${attributionHtml()}</footer></section>`;
}

// ------------------------------------------------------------ fiche complète (2.8, J9)
const ARMOR_T = { light: ['Light Armor', 'Armure légère'], medium: ['Medium Armor', 'Armure intermédiaire'], heavy: ['Heavy Armor', 'Armure lourde'], shield: ['Shields', 'Boucliers'] };
const WEAPON_T = { simple: ['Simple Weapons', 'Armes courantes'], martial: ['Martial Weapons', 'Armes de guerre'], 'martial-light': ['Martial Weapons (Light)', 'Armes de guerre (Légère)'], 'martial-finesse-light': ['Martial Weapons (Finesse or Light)', 'Armes de guerre (Finesse ou Légère)'] };
const prettyId = (v) => String(v || '').replace(/[-_]+/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

/** Options de l'aperçu : parties imprimées, textes complets des aptitudes. */
function ficheOpts(ctx, parts) {
  const { th } = ctx;
  const list = FICHE_PARTS.filter((k) => k !== 'chron' || moduleOn('chronique'));
  return `<fieldset class="pr-fx-opts" data-key="fx-opts"><legend class="small muted">${th('pr.fx.secs')}</legend>${list.map((k) => `<label class="check"><input type="checkbox" data-a="pr-fx" data-k="${k}"${parts[k] ? ' checked' : ''}><span>${th('pr.fx.s.' + k)}</span></label>`).join('')}</fieldset>
    ${parts.feats ? `<label class="check"><input type="checkbox" data-a="pr-opt" data-k="fx_full"${ctx.ui.fx_full ? ' checked' : ''}><span>${th('pr.fx.full')}</span></label>` : ''}`;
}

/** Aptitudes de classe (classe et sous-classe, par niveau), traits d'espèce et dons, avec leur texte. */
function featureGroups(ctx, c, d, srd) {
  const groups = [];
  for (const e of d.classes || []) {
    const cl = (srd.classes || []).find((x) => x.id === e.id);
    if (!cl) continue;
    const subEn = e.subclassEn && e.subclassEn !== e.subclass ? e.subclassEn : '';
    const list = (cl.f || []).filter((f) => f.lv <= e.level && (!f.sub || (subEn && f.sub === subEn)) && !/Subclass$/.test(f.n) && f.n !== 'Ability Score Improvement')
      .map((f, i) => [f, i]).sort((a, b) => (a[0].lv - b[0].lv) || (a[1] - b[1])).map(([f]) => ({ key: f.id || f.n, name: ctx.termText(f.n, f.fr), lv: f.lv, text: f.d || '' }));
    const head = `${ctx.termText(e.en, e.fr)} ${e.level}${e.subclass ? ` · ${subEn ? ctx.termText(subEn, e.subclassFr) : prettyId(e.subclass)}` : ''}`;
    if (list.length) groups.push({ key: `cl-${e.id}`, head, list });
  }
  const sp = (srd.species || []).find((x) => x.id === d.species?.id);
  if (sp && (sp.tr || []).length) groups.push({ key: 'species', head: `${ctx.termText('Species Traits', 'Traits d’espèce')} · ${ctx.termText(d.species.en, d.species.fr)}`, list: sp.tr.map((f, i) => { const x = splitDistName(f.n, f.fr); return { key: `sp-${i}`, name: `${ctx.termText(x.en, x.fr)}${x.ft ? ` · ${ctx.dist(x.ft)}` : ''}`, text: f.d || '' }; }) });
  const feats = (Array.isArray(c.sheet.feats) ? c.sheet.feats : []).map((id) => {
    const f = (srd.feats || []).find((x) => x.id === id || String(x.n || '').toLowerCase() === String(id).toLowerCase());
    return f ? { key: `ft-${f.id}`, name: ctx.termText(f.n, f.fr), text: f.d || '' } : { key: `ft-${id}`, name: prettyId(id), text: '' };
  });
  if (feats.length) groups.push({ key: 'feats', head: ctx.termText('Feats', 'Dons'), list: feats });
  return groups;
}

/** Fiche complète : { html, sheets }. */
function ficheHtml(ctx, c, { srd, spells, chron, parts, full }) {
  const { esc, th } = ctx;
  const s = c.sheet;
  const d = derive(s);
  const box = (label, value, sub = '') => `<div class="pr-box"><span class="pr-box-l">${label}</span><b class="pr-box-v">${value}</b>${sub ? `<span class="pr-box-s">${sub}</span>` : ''}</div>`;
  const cls = (d.classes || []).map((x) => `${ctx.termText(x.en, x.fr)} ${x.level}${x.subclass ? `, ${x.subclassEn && x.subclassEn !== x.subclass ? ctx.termText(x.subclassEn, x.subclassFr) : prettyId(x.subclass)}` : ''}`).join(' / ');
  const portrait = c.portrait || s.portrait
    ? `<img class="pr-fx-portrait" src="${esc(assetUrl(ctx, c.portrait || s.portrait))}" alt="">`
    : `<span class="pr-fx-portrait pr-fx-ini" aria-hidden="true">${esc(initials(c.name || '?'))}</span>`;
  const meta = [
    [ctx.termText('Background', 'Historique'), s.background ? known(ctx, s.background) : ''],
    [ctx.termText('Alignment', 'Alignement'), s.alignment ? known(ctx, s.alignment) : ''],
    [th('pr.fx.player'), s.player || c.ownerName || ''],
    [ctx.termText('Experience Points', 'Points d’expérience'), d.xp && Number.isFinite(Number(d.xp.total)) ? `${ctx.fmtNum(d.xp.total)}${d.xp.next ? ` / ${ctx.fmtNum(d.xp.next)}` : ''}` : ''],
  ].filter(([, v]) => v);
  const head = `<header class="pr-fx-h">${portrait}<div class="pr-fx-id"><h2>${esc(c.name)}</h2>
      <p>${esc([cls || th('espace.mode.light'), d.species ? ctx.termText(d.species.en, d.species.fr) : '', th('pr.aide.level', { n: d.level })].filter(Boolean).join(' · '))}</p>
      ${meta.length ? `<dl class="pr-fx-meta">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}</div>
    <p class="pr-aide-src">${esc(currentRulesetInfo().short)} · ${esc(ctx.fmtDate(Date.now(), 'medium'))}</p></header>`;
  const hd = (d.hitDice || []).map((h) => `${h.max}${h.die}`).join(' + ');
  const caster = d.spellDc != null;
  const vitals = `<div class="pr-vitals pr-fx-vitals">${box(termL(ctx, 'Armor Class', 'Classe d’armure'), d.ac)}${box(termL(ctx, 'Hit Points', 'Points de vie'), `${d.hp.max}`, th('pr.aide.hpNow'))}
    ${box(th('pr.fx.temp'), '&nbsp;')}${hd ? box(termL(ctx, 'Hit Dice', 'Dés de vie'), esc(hd), th('pr.fx.spent')) : ''}${box(termL(ctx, 'Initiative', 'Initiative'), signed(d.init))}${box(termL(ctx, 'Speed', 'Vitesse'), esc(ctx.dist(d.speed)))}
    ${box(termL(ctx, 'Proficiency Bonus', 'Bonus de maîtrise'), signed(d.pb))}${box(termL(ctx, 'Passive Perception', 'Perception passive'), d.passive.perception)}
    ${caster ? `${box(termL(ctx, 'Spell Save DC', 'DD des sorts'), d.spellDc)}${box(termL(ctx, 'Spell Attack', 'Attaque de sort'), signed(d.spellAttack))}` : ''}</div>`;
  const abil = `<div class="pr-abil">${ABILITIES.map((a) => { const sv = d.saves[a.id]; return `<div class="pr-ab"><span class="pr-ab-n">${esc(ctx.termText(a.en, a.fr))}</span><b>${signed(d.mods[a.id])}</b><span class="pr-ab-sc">${d.abilities[a.id]}</span><span class="pr-ab-sv">${sv.prof ? '●' : '○'} ${th('pr.aide.save')} ${signed(sv.bonus)}</span></div>`; }).join('')}</div>`;
  const skills = Object.entries(d.skills).sort((a, b) => ctx.termText(a[1].en, a[1].fr).localeCompare(ctx.termText(b[1].en, b[1].fr), ctx.lang))
    .map(([id, k]) => `<li data-key="sk-${esc(id)}"><span class="pr-dot">${k.prof === 2 ? '◆' : k.prof ? '●' : '○'}</span><span class="grow">${esc(ctx.termText(k.en, k.fr))}</span><b>${signed(k.bonus)}</b></li>`).join('');
  const passives = `<p class="pr-fx-pass">${esc(ctx.termText('Passive Insight', 'Intuition passive'))} <b>${d.passive.insight}</b> · ${esc(ctx.termText('Passive Investigation', 'Investigation passive'))} <b>${d.passive.investigation}</b></p>`;
  // maîtrises et formations
  const tr = training(s);
  const profRows = [
    [ctx.termText('Armor Training', 'Formation aux armures'), [...tr.armor].map((x) => (ARMOR_T[x] ? ctx.termText(...ARMOR_T[x]) : x)).join(', ')],
    [ctx.termText('Weapon Proficiencies', 'Maîtrise des armes'), [...tr.weapons].map((x) => (WEAPON_T[x] ? ctx.termText(...WEAPON_T[x]) : x)).join(', ')],
    [ctx.termText('Tool Proficiencies', 'Maîtrise des outils'), (d.tools || []).map((x) => `${ctx.lang === 'en' ? x.en : ctx.termText(x.en, x.fr)} ${signed(x.bonus)}`).join(', ')],
    [ctx.termText('Languages', 'Langues'), (s.languages || []).map((x) => known(ctx, x)).join(', ')],
    [ctx.termText('Weapon Mastery', 'Botte d’arme'), Object.entries(s.masteries || {}).map(([w, m]) => `${known(ctx, w)}${m ? ` — ${known(ctx, String(m))}` : ''}`).join(', ')],
    [ctx.termText('Resistances', 'Résistances'), knownList(ctx, (d.resistances || []).join(', '))],
  ].filter(([, v]) => v);
  const profs = profRows.length ? `<section class="pr-aide-sec" data-key="profs"><h3>${th('pr.fx.profs')}</h3><dl class="pr-fx-dl">${profRows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>` : '';
  const atks = (d.attacks || []).map((a, i) => `<tr data-key="at-${i}"><td>${esc(ctx.lang === 'en' ? a.nameEn || a.name : ctx.termText(a.nameEn || a.name, a.name))}</td><td>${signed(a.hit)}</td><td>${esc(a.dmg)}${a.dmgType || a.type ? ` ${esc(knownList(ctx, a.dmgType || a.type))}` : ''}</td></tr>`).join('');
  const res = (d.resources || []).filter((r) => r.max > 0 && r.kind !== 'stock').map((r) => `<li data-key="rs-${esc(r.id)}"><span class="grow">${esc(ctx.lang === 'en' ? r.en : ctx.termText(r.en, r.fr))}</span><span class="pr-ticks">${'☐'.repeat(Math.min(20, r.max))}</span></li>`).join('');
  const death = `<section class="pr-aide-sec pr-fx-death" data-key="death"><h3>${esc(ctx.termText('Death Saving Throws', 'Jets de sauvegarde contre la mort'))}</h3>
    <p>${esc(ctx.termText('Successes', 'Réussites'))} <span class="pr-ticks">☐☐☐</span> · ${esc(ctx.termText('Failures', 'Échecs'))} <span class="pr-ticks">☐☐☐</span></p>
    <p>${esc(ctx.termText('Heroic Inspiration', 'Inspiration héroïque'))} <span class="pr-ticks">${s.inspiration ? '☑' : '☐'}</span></p></section>`;
  const sheet1 = `<section class="pr-sheet pr-flow pr-aide pr-fx" data-key="fx-1" aria-label="${th('pr.page', { n: 1 })}">${head}${vitals}${abil}
    <div class="pr-aide-cols"><div><section class="pr-aide-sec" data-key="skills"><h3>${esc(ctx.termText('Skills', 'Compétences'))}</h3><ul class="pr-skills">${skills}</ul><p class="pr-legend">${th('pr.aide.legend')}</p>${passives}</section></div>
      <div>${atks ? `<section class="pr-aide-sec" data-key="atks"><h3>${th('pr.aide.attacks')}</h3><table class="pr-atk"><thead><tr><th scope="col">${th('pr.aide.atkName')}</th><th scope="col">${th('pr.aide.atkHit')}</th><th scope="col">${th('pr.aide.atkDmg')}</th></tr></thead><tbody>${atks}</tbody></table></section>` : ''}
        ${res ? `<section class="pr-aide-sec" data-key="res"><h3>${th('pr.aide.resources')}</h3><ul class="pr-res">${res}</ul></section>` : ''}${death}${profs}</div></div>
    <footer class="pr-sheet-f">${attributionHtml()}</footer></section>`;

  // blocs des feuilles suivantes : [clé, html, lignes estimées]
  const blocks = [];
  if (parts.feats) {
    const groups = featureGroups(ctx, c, d, srd);
    let n = 2;
    const body = groups.map((g) => {
      n += 2;
      return `<h4>${esc(g.head)}</h4>${g.list.map((f) => {
        const text = full ? f.text : shortText(f.text, 240);
        n += 0.3 + ficheLines(`${f.name} ${f.lv ? 'lvl 00 ' : ''}${text}`);
        const lead = `<b><i>${esc(f.name)}.</i></b>${f.lv ? ` <span class="pr-fx-lv">${th('pr.fx.lv', { n: f.lv })}</span>` : ''} `;
        if (!text) return `<div class="pr-fx-ft" data-key="ft-${esc(f.key)}"><p>${lead}</p></div>`;
        if (!full) return `<div class="pr-fx-ft" data-key="ft-${esc(f.key)}"><p>${lead}<span lang="en">${esc(text)}</span></p></div>`;
        const md = ctx.md(text);
        return `<div class="pr-fx-ft" data-key="ft-${esc(f.key)}" lang="en">${md.startsWith('<p>') ? md.replace('<p>', `<p>${lead}`) : `<p>${lead}</p>${md}`}</div>`;
      }).join('')}`;
    }).join('');
    if (groups.length) blocks.push(['feats', `<section class="pr-fx-b" data-key="b-feats"><h3>${th('pr.fx.s.feats')}</h3>${body}${full ? '' : `<p class="pr-ref">${th('pr.fx.short', { name: currentRulesetInfo().short })}</p>`}</section>`, n + 1]);
  }
  if (parts.magic) {
    const m = spellBookModel(s, spells);
    const ready = sortSpells([...m.classes.flatMap((g) => [...g.cantrips, ...g.prepared]), ...m.other], ctx.lang);
    const seen = new Set();
    const list = ready.filter((v) => { const k = v.id || v.en; if (seen.has(k)) return false; seen.add(k); return true; });
    const { rows, pact } = slotRows(d);
    if (list.length || rows.length || pact || caster) {
      let n = 3 + (d.spellcasting || []).length + Math.ceil((rows.length + (pact ? 1 : 0)) / 2);
      const byLevel = new Map();
      for (const v of list) { if (!byLevel.has(v.level)) byLevel.set(v.level, []); byLevel.get(v.level).push(v); }
      const dcs = (d.spellcasting || []).map((x) => `<p>${esc(ctx.termText(x.en, x.fr))} : ${esc(ctx.termText('Spell Save DC', 'DD des sorts'))} <b>${x.dc}</b> · ${esc(ctx.termText('Spell Attack', 'Attaque de sort'))} <b>${signed(x.attack)}</b></p>`).join('');
      const slots = rows.length || pact ? `<ul class="pr-slots pr-fx-slots">${rows.map((r) => `<li>${th('pr.aide.slot', { n: r.level })} <span class="pr-ticks">${'☐'.repeat(r.boxes)}</span></li>`).join('')}${pact ? `<li>${esc(ctx.termText('Pact Magic', 'Magie de pacte'))} (${th('pr.aide.slot', { n: pact.level })}) <span class="pr-ticks">${'☐'.repeat(pact.boxes)}</span></li>` : ''}</ul>` : '';
      const lv = [...byLevel.entries()].map(([l, vs]) => {
        n += 1.5;
        return `<h4>${esc(spellLevelText(l))}</h4><ul class="pr-fx-sp">${vs.map((v) => {
          const [main, sub] = names(ctx, v.en, v.fr);
          const sum = firstSentence(v.d || '', 130);
          const tags = [v.conc ? 'C' : '', v.ritual ? 'R' : ''].filter(Boolean).map((x) => `<span class="pr-tag">${x}</span>`).join(' ');
          n += ficheLines(`${main} ${sub} ${sum}`) + 0.2;
          return `<li data-key="sp-${esc(v.id || v.en)}"><b>${esc(main)}</b>${sub ? ` <i>(${esc(sub)})</i>` : ''}${tags ? ` ${tags}` : ''}${sum ? ` — <span lang="en">${esc(sum)}</span>` : ''}</li>`;
        }).join('')}</ul>`;
      }).join('');
      blocks.push(['magic', `<section class="pr-fx-b" data-key="b-magic"><h3>${th('pr.fx.s.magic')}</h3>${dcs}${slots}${lv || `<p class="pr-ref">${th('pr.fx.noSpells')}</p>`}<p class="pr-legend">${th('pr.fx.spLegend', { c: ctx.termText('Concentration', 'Concentration'), r: ctx.termText('Ritual', 'Rituel') })}</p></section>`, n + 1]);
    }
  }
  if (parts.inv) {
    const inv = (s.inventory || []).filter((it) => it && (it.qty ?? 1) > 0);
    const attuned = new Set(Array.isArray(s.attuned) ? s.attuned : []);
    const nm = (it) => (ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn) || '?';
    const rowsI = inv.map((it, i) => `<tr data-key="iv-${esc(it.id || i)}"><td>${it.equipped ? '■ ' : ''}${attuned.has(it.id) ? '✦ ' : ''}${esc(nm(it))}${it.charges ? ` <span class="pr-ticks">${'☐'.repeat(Math.min(12, it.charges.max))}</span>` : ''}</td><td>${esc(it.qty ?? 1)}</td><td>${it.weight ? esc(fmtWeight(it.weight * (it.qty ?? 1), ctx.lang)) : ''}</td></tr>`).join('');
    const money = COIN_TERMS.filter((x) => Number(s.money?.[x.id]) > 0).map((x) => `${ctx.fmtNum(s.money[x.id])} ${ctx.lang === 'en' ? x.en : x.fr}`).join(' · ');
    if (rowsI || money) {
      const n = 4 + inv.reduce((t, it) => t + Math.max(1, Math.ceil(nm(it).length / 34)), 0);
      blocks.push(['inv', `<section class="pr-fx-b" data-key="b-inv"><h3>${th('pr.fx.s.inv')}</h3>${rowsI ? `<table class="pr-atk pr-fx-inv"><thead><tr><th scope="col">${th('pr.fx.item')}</th><th scope="col">${th('pr.fx.qty')}</th><th scope="col">${esc(ctx.termText('Weight', 'Poids'))}</th></tr></thead><tbody>${rowsI}</tbody></table><p class="pr-legend">${th('pr.fx.invLegend')}</p>` : ''}
        <p class="pr-fx-money"><b>${th('pr.fx.money')}</b> ${esc(money || '—')}</p><p class="pr-legend">${th('pr.fx.carry', { w: fmtWeight(d.carry?.weight || 0, ctx.lang), cap: fmtWeight(d.carry?.capacity || 0, ctx.lang) })}</p></section>`, n]);
    }
  }
  if (parts.creatures) {
    const crs = (Array.isArray(s.creatures) ? s.creatures : []).filter((x) => x && x.kind !== 'wildshape');
    if (crs.length) {
      const one = (x, i) => {
        const st = x.stats || {};
        const kind = KIND_NAMES[x.kind] || KIND_NAMES.other;
        const kv = [[termL(ctx, 'AC', 'CA'), esc(x.ac ?? st.ac ?? '—')], [termL(ctx, 'HP', 'PV'), x.hp ? `${esc(x.hp.max)} <span class="pr-fx-blank" aria-hidden="true"></span>` : ''], [termL(ctx, 'Speed', 'Vitesse'), st.spd ? `<span lang="en">${esc(st.spd)}</span>` : ''], [termL(ctx, 'CR', 'FP'), st.cr != null && st.ref ? esc(crText(st.cr)) : '']].filter(([, v]) => v);
        const atk = (st.atk || []).map((a) => `${esc(a.n || a.name || '')}${a.hit != null && a.hit !== '' ? ` ${signed(Number(a.hit))}` : ''}${a.dmg ? `, ${esc(a.dmg)}` : ''}`).filter(Boolean).join(' ; ');
        return `<div class="pr-fx-cr" data-key="cr-${esc(x.id || i)}"><p><b>${esc(creatureName(x, ctx.lang))}</b> <i>(${esc(ctx.termText(kind[0], kind[1]))})</i></p>
          <dl class="pr-sb-kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${atk ? `<p class="pr-fx-cr-a">${esc(ctx.termText('Attacks', 'Attaques'))} : ${atk}</p>` : ''}${x.notes ? `<p class="pr-ref">${esc(x.notes)}</p>` : ''}</div>`;
      };
      blocks.push(['creatures', `<section class="pr-fx-b" data-key="b-creatures"><h3>${th('pr.fx.s.creatures')}</h3>${crs.map(one).join('')}</section>`, 2 + crs.length * 4.5]);
    }
  }
  if (parts.notes && String(s.notes || '').trim()) {
    blocks.push(['notes', `<section class="pr-fx-b" data-key="b-notes"><h3>${th('pr.fx.s.notes')}</h3><div class="pr-fx-notes">${ctx.md(s.notes)}</div></section>`, 2 + ficheLines(s.notes)]);
  }
  if (parts.chron && chron && Array.isArray(chron.items) && chron.items.length) {
    const hi = highlights(chron.items, 40);
    const lines = hi.reduce((t, f) => t + 1 + (f.children || []).length, 0);
    blocks.push(['chron', `<section class="pr-fx-b" data-key="b-chron"><h3>${th('pr.fx.s.chron')}</h3>${countsHtml(ctx, chron.counts, { cls: 'pr-chron-counts' })}${timelineHtml(ctx, hi, { print: true })}</section>`, 4 + lines * 2.6]);
  }
  const packs = packBlocks(blocks.map((b) => b[2]));
  const more = packs.map((idx, p) => `<section class="pr-sheet pr-flow pr-fx pr-fx-more" data-key="fx-${p + 2}" aria-label="${th('pr.page', { n: p + 2 })}"><div class="pr-fx-flow">${idx.map((i) => blocks[i][1]).join('')}</div>
    <footer class="pr-sheet-f"><p class="pr-fx-foot">${esc(c.name)} · ${th('pr.page', { n: p + 2 })}</p>${attributionHtml()}</footer></section>`).join('');
  return { html: sheet1 + more, sheets: 1 + packs.length };
}

// ------------------------------------------------------------ vue
function render(ctx) {
  const { th, esc, icon } = ctx;
  const what = ctx.route.id;
  const id = ctx.route.rest?.[0] || '';
  const doc = DOCS[what] && id ? DOCS[what](ctx, id) : { back: ctx.href({ cid: ctx.cid }), state: 'error', error: th('pr.unknown') };
  const ready = !doc.state || doc.state === 'ok';
  const tools = `<div class="pr-tools" data-key="tools">
    <div class="row wrap pr-tools-r"><a class="btn ghost sm" href="${esc(doc.back)}">${icon('chevl')}<span>${th('pr.back')}</span></a>
      <h1 class="grow">${esc(doc.title || th('pr.title'))}</h1>
      <button type="button" class="btn primary" data-a="pr-print"${ready && doc.html ? '' : ' disabled'}>${icon('printer')}<span>${th('pr.print')}</span></button></div>
    ${doc.opts || doc.count ? `<div class="row wrap pr-opts" data-key="opts">${doc.opts || ''}${doc.count ? `<span class="small muted pr-count" aria-live="polite">${esc(doc.count)}</span>` : ''}</div>` : ''}
    ${doc.notes ? `<p class="hint" data-key="notes">${esc(doc.notes)}</p>` : ''}
    <p class="hint">${th('pr.hint')}</p></div>`;
  if (doc.state === 'loading') return `${tools}<div class="card" data-key="load">${skel(6)}</div>`;
  if (doc.state === 'error') return `${tools}<div class="card" data-key="err"><p class="bad">${doc.error}</p></div>`;
  if (!doc.html) return `${tools}<section class="card empty" data-key="empty"><p>${icon('printer')}</p><p>${esc(doc.empty || th('pr.empty.none'))}</p></section>`;
  return `${tools}<div class="pr-stage" data-key="stage"><div class="pr-doc" data-key="doc-${esc(what)}">${doc.html}</div></div>`;
}

// aperçu à l'échelle sur un écran étroit : la page A4 (210 mm) est réduite pour tenir dans la colonne
let ro = null;
const A4_PX = 210 * 96 / 25.4;
let raf = 0;
// 4.2 : surScene dit si la dernière mesure a pris la scène elle-même ; sinon (aperçu pas encore arrivé, mesure prise sur
// #view, plus large de ses marges), l'arrivée de l'aperçu (la hauteur de #view change) relance la mesure. Avant, le zoom
// restait celui de #view quand les données arrivaient après la première mesure (aperçu 2 à 3 % trop grand).
let surScene = false;
function fit() {
  const scene = document.querySelector('.view-imprimer .pr-stage');
  const st = scene || document.getElementById('view');
  surScene = !!scene;
  if (!st) return;
  const z = Math.min(1, Math.max(0.3, (st.clientWidth - 2) / A4_PX)).toFixed(3);
  const root = document.documentElement.style;
  if (root.getPropertyValue('--pr-zoom') !== z) root.setProperty('--pr-zoom', z);
}
// observé sur la largeur (et sur la hauteur tant que la scène n'a pas été mesurée), appliqué à l'image suivante (pas de
// boucle du ResizeObserver)
let lastW = -1;
const onResize = (entries) => {
  const w = Math.round(entries[0]?.contentRect?.width || 0);
  if (w === lastW && surScene) return;
  lastW = w;
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(fit);
};

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'imprimer', scope: 'campaign', title: 'pr.title', icon: 'printer', nav: false, roles: ['gm', 'player'] };
export default {
  ...lazy,
  render,
  onEnter() {
    surScene = false;
    fit();
    lastW = -1;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(onResize); const v = document.getElementById('view'); if (v) ro.observe(v); }
  },
  onLeave() { ro?.disconnect(); ro = null; cancelAnimationFrame(raf); },
  actions: {
    'pr-print': () => window.print(),
    'pr-opt': (el, ctx) => ctx.set({ [el.dataset.k]: el.checked }),
    'pr-fx': (el, ctx) => ctx.set({ [`fx_${el.dataset.k}`]: el.checked }), // 2.8 (J9) : parties de la fiche complète
    'pr-cols': (el, ctx) => ctx.set({ cols: el.value }),
    'pr-set': (el, ctx) => go(printHref(ctx, 'sorts', ctx.route.rest?.[0], el.value === 'all' ? { set: 'all' } : undefined), { replace: true }),
  },
};
