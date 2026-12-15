/* Centre d'aide : guides de docs/*.md servis par le serveur (GET /api/help, filtrés selon le compte : guide du MJ
   pour un MJ ou un administrateur, déploiement pour un administrateur), sommaire, chapitres avec liens profonds
   (#/c/<cid>/aide/<guide>/<section>, clé stable « fiche » ou identifiant de titre), recherche plein texte (guides
   et tutoriels), tutoriels pas à pas selon le rôle, premiers pas, nouveautés de la version en service, journal de
   toutes les versions (2.10, _journal.js) ; puis les réponses courtes de la table (questions fréquentes, visibilités,
   raccourcis, commandes, à propos).
   Logique pure : _aide-logic.js et shared/help.js ; bulle des tutoriels, aide de l'écran et premiers pas : _aide.js. */
import { commandsHtml } from './regles.js';
import { attributionHtml } from './_outils.js';
import { useHelp, sectionBody, introBody, chipsHtml, firstStepsCard, stepsEnAttente, tutosDone, newsBody } from './_aide.js';
import {
  NEWS_ID, searchHelp, findSection, helpHash, sectionRef, guideOrder, tutoGroups, searchTutos, tutoSteps, snippetParts,
} from './_aide-logic.js';
import { viewOn } from '../core/modules.js';
import { journalHtml, journalActions, journalForms, journalBinds, JOURNAL_ID } from './_journal.js';

const VIS = ['private', 'gm', 'group', 'custom'];
const FAQ = ['read', 'claude', 'offline', 'chars', 'gm', 'ai', 'publish', 'delete'];
const GUIDE_ICON = { joueur: 'user', mj: 'mjScreen', connecteur: 'spark', deploiement: 'gear' };

// recherche mémorisée (même index, même texte, même rôle et langue) : un nouveau rendu ne la relance pas
let memo = { index: null, q: '', role: '', lang: '', res: null };
function search(ctx, index, q) {
  if (memo.index === index && memo.q === q && memo.role === ctx.role && memo.lang === ctx.lang) return memo.res;
  const guides = guideOrder(index?.guides || [], ctx.role);
  const tutos = tutoGroups(ctx.role).flatMap((g) => g.list);
  const res = { sections: searchHelp(guides, q, { limit: 25, prefer: guides.map((g) => g.id) }), tutos: searchTutos(tutos, q, ctx.t) };
  memo = { index, q, role: ctx.role, lang: ctx.lang, res };
  return res;
}

// lien profond vers une sous-section (titre ###) : défilement et focus sur son titre, une fois par adresse
let scrolledFor = '';
function scrollToSection(ctx, id) {
  const h = ctx.route.hash;
  if (scrolledFor === h) return;
  scrolledFor = h;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = document.getElementById(`aide-s-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    el.querySelector('h2, h3')?.focus({ preventScroll: true });
  }));
}

const guideLabel = (ctx, id, fallback) => (['joueur', 'mj', 'connecteur', 'deploiement'].includes(id) ? ctx.t(`aide.guide.${id}`) : fallback || id);

function linkBtn(ctx, title, url) {
  const { th, esc, icon } = ctx;
  return `<button type="button" class="iconbtn sm aide-link" data-a="aide-copy" data-href="${esc(url)}" aria-label="${th('aide.sec.link', { title })}" title="${th('aide.sec.link', { title })}">${icon('link')}</button>`;
}

function searchBox(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.ui.q || '';
  return `<form class="aide-search" role="search" data-form="aide-search" data-key="search" novalidate>
    <label class="sr" for="aide-q">${th('aide.search.label')}</label>${icon('search')}
    <input id="aide-q" name="q" type="search" data-bind="q" data-keep="1" value="${esc(q)}" placeholder="${th('aide.search.ph')}" autocomplete="off" spellcheck="false" enterkeyhint="search">
  </form>`;
}

// ------------------------------------------------------------ résultats de recherche
function resultsHtml(ctx, index, q) {
  const { th, esc, icon, t } = ctx;
  if (!index) return `<p class="muted" role="status">${th('aide.search.loading')}</p>`;
  const { sections, tutos } = search(ctx, index, q);
  const n = sections.length + tutos.length;
  const count = `<p class="aide-count small muted" role="status" aria-live="polite" data-key="count">${n ? th('aide.search.count', { n }) : th('aide.search.none', { q })}</p>`;
  const tutoList = tutos.length ? `<section class="card" aria-labelledby="aide-rt-h" data-key="r-tutos"><div class="card-h"><h2 id="aide-rt-h">${icon('tour')}${th('aide.search.tutos')}</h2></div>
    <ul class="list aide-res">${tutos.map((x) => `<li data-key="rt-${esc(x.id)}"><span class="grow"><span class="t">${esc(t(`aide.tuto.${x.id}.title`))}</span><span class="s">${esc(t(`aide.tuto.${x.id}.desc`))}</span></span>
      <button type="button" class="btn sm primary" data-a="tuto-start" data-id="${esc(x.id)}">${icon('tour')}<span>${th('aide.tutos.start')}</span></button></li>`).join('')}</ul></section>` : '';
  const secList = sections.length ? `<section class="card" aria-labelledby="aide-rs-h" data-key="r-secs"><div class="card-h"><h2 id="aide-rs-h">${icon('book')}${th('aide.search.inGuides')}</h2></div>
    <ul class="aide-res aide-hits">${sections.map((r) => {
      const g = index.guides.find((x) => x.id === r.guide);
      const s = g?.sections.find((x) => x.id === r.section);
      const parent = s?.parent ? g.sections.find((x) => x.id === s.parent) : null;
      const snip = snippetParts(r.snippet).map((p) => (p.hit ? `<mark>${esc(p.text)}</mark>` : esc(p.text))).join('');
      return `<li data-key="rs-${esc(r.guide)}-${esc(r.section)}"><a class="aide-hit" data-a="aide-hit" href="${esc(helpHash(ctx.cid, r.guide, sectionRef(s) || r.section))}">
        <span class="t">${esc(r.title)}</span><span class="small muted aide-hit-g">${esc(guideLabel(ctx, r.guide, r.guideTitle))}${parent ? ` · ${esc(parent.title)}` : ''}</span>
        <span class="s aide-snip">${snip}</span></a></li>`;
    }).join('')}</ul></section>` : '';
  return `${count}${tutoList}${secList}`;
}

// ------------------------------------------------------------ accueil
function tutosCard(ctx) {
  const { th, esc, icon, t } = ctx;
  const groups = tutoGroups(ctx.role);
  if (!groups.length) return '';
  const done = tutosDone();
  const isAdmin = !!ctx.me?.isAdmin;
  const item = (x) => {
    const n = tutoSteps(x, { isAdmin }).filter((s) => viewOn(s.view)).length;
    const ok = done.has(x.id);
    const title = t(`aide.tuto.${x.id}.title`);
    return `<li class="aide-tuto${ok ? ' done' : ''}" data-key="tu-${esc(x.id)}"><span class="grow"><span class="t">${esc(title)}${ok ? ` <span class="pill ok">${icon('check')}${th('aide.tutos.done')}</span>` : ''}</span>
      <span class="s">${esc(t(`aide.tuto.${x.id}.desc`))} · ${th('aide.tutos.steps', { n })}</span></span>
      <button type="button" class="btn sm${ok ? '' : ' primary'}" data-a="tuto-start" data-id="${esc(x.id)}" aria-label="${esc(`${t(ok ? 'aide.tutos.again' : 'aide.tutos.start')} : ${title}`)}">${icon('tour')}<span>${th(ok ? 'aide.tutos.again' : 'aide.tutos.start')}</span></button></li>`;
  };
  return `<section class="card aide-tutos" aria-labelledby="aide-tutos-h" data-key="tutos"><div class="card-h"><h2 id="aide-tutos-h">${icon('tour')}${th('aide.tutos.title')}</h2></div>
    <p class="hint">${th('aide.tutos.intro')}</p>
    ${groups.map((g) => `<h3 class="aide-h3" data-key="tg-${g.role}">${th(`aide.tutos.${g.role}`)}</h3><ul class="list aide-tuto-l" data-key="tl-${g.role}">${g.list.map(item).join('')}</ul>`).join('')}
    <div class="row wrap"><button type="button" class="btn sm ghost" data-a="tour-open">${icon('tour')}<span>${th('aide.tutos.ui')}</span></button></div></section>`;
}

function guidesCard(ctx, index, q) {
  const { th, esc, icon } = ctx;
  const head = `<div class="card-h"><h2 id="aide-guides-h">${icon('book')}${th('aide.guides.title')}</h2></div>`;
  if (!index && !q.error) return `<section class="card" aria-labelledby="aide-guides-h" data-key="guides">${head}<span class="skel"></span><span class="skel" style="width:70%"></span></section>`;
  if (!index) return `<section class="card" aria-labelledby="aide-guides-h" data-key="guides">${head}<p class="bad">${th('aide.guide.loadError')}</p></section>`;
  const list = guideOrder(index.guides, ctx.role);
  return `<section class="card aide-guides" aria-labelledby="aide-guides-h" data-key="guides">${head}<p class="hint">${th('aide.guides.intro')}</p>
    <ul class="aide-guide-l">${list.map((g) => `<li data-key="g-${esc(g.id)}"><a class="aide-guide" href="${esc(helpHash(ctx.cid, g.id))}">${icon(GUIDE_ICON[g.id] || 'book')}
      <span class="grow"><span class="t">${esc(guideLabel(ctx, g.id, g.title))}${g.id === 'deploiement' ? ` <span class="pill">${th('aide.guide.admin')}</span>` : ''}</span>
      <span class="s">${th(`aide.guide.desc.${g.id}`)} · ${th('aide.guide.sections', { n: g.sections.filter((s) => s.level === 2).length })}</span></span>${icon('chev')}</a></li>`).join('')}</ul>
    <a class="aide-jlink" href="${esc(helpHash(ctx.cid, JOURNAL_ID))}" data-key="journal">${icon('scroll')}<span class="grow"><span class="t">${th('jr.title')}</span><span class="s">${th('jr.cardDesc')}</span></span>${icon('chev')}</a></section>`;
}

function newsCard(ctx, index) {
  const { th, esc, icon } = ctx;
  const n = index?.news;
  if (!n) return '';
  return `<section class="card aide-newsc" aria-labelledby="aide-news-h" data-key="news"><div class="card-h"><h2 id="aide-news-h">${icon('star')}${th('aide.news.title')}</h2><span class="pill">${th('aide.news.version', { v: n.version })}</span></div>
    <p>${th('aide.news.card', { v: n.version })}</p>
    ${n.highlights?.length ? `<ul class="aide-news-l">${n.highlights.slice(0, 4).map((h) => `<li>${icon('check')}<span>${esc(h)}</span></li>`).join('')}</ul>` : ''}
    <div class="row wrap"><a class="btn sm" href="${esc(helpHash(ctx.cid, NEWS_ID))}">${icon('book')}<span>${th('aide.news.open')}</span></a><a class="btn sm ghost" href="${esc(helpHash(ctx.cid, JOURNAL_ID))}" data-key="news-journal">${icon('scroll')}<span>${th('jr.open')}</span></a></div></section>`;
}

function classicCards(ctx) {
  const { th, esc, icon } = ctx;
  const k = (s) => s.split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join('+');
  const mod = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';
  const K = (id) => ctx.t('outils.kbd.' + id);
  const keys = [[k('?'), 'aide.kbd.help'], [k(`${mod}+Z`), 'outils.help.key.undo'], [k(K('esc')), 'outils.help.key.close'], [k(K('enter')), 'outils.help.key.enter'], [k(`${K('shift')}+${K('enter')}`), 'outils.help.key.newline'], [k(K('tab')), 'outils.help.key.tab'], [`${k('↑')} ${k('↓')} ${k(K('home'))} ${k(K('end'))}`, 'outils.help.key.grip']];
  const shortcuts = `<section class="card" aria-labelledby="ou-help-keys" data-key="keys"><div class="card-h"><h2 id="ou-help-keys">${icon('type')}${th('outils.help.keys')}</h2></div>
    <table class="ou-table"><tbody>${keys.map(([kk, id]) => `<tr data-key="k-${esc(id)}"><td class="nowrap">${kk}</td><td>${th(id)}</td></tr>`).join('')}</tbody></table></section>`;
  const vis = `<section class="card" aria-labelledby="ou-help-vis" data-key="vis"><div class="card-h"><h2 id="ou-help-vis">${icon('lock')}${th('outils.help.vis')}</h2></div>
    <p class="hint">${th('outils.help.visHint')}</p>
    <div class="ou-tablewrap"><table class="ou-table ou-vis"><thead><tr><th scope="col">${th('outils.help.vis.col.vis')}</th><th scope="col">${th('outils.help.vis.col.read')}</th><th scope="col">${th('outils.help.vis.col.write')}</th><th scope="col">${th('outils.help.vis.col.when')}</th></tr></thead>
    <tbody>${VIS.map((v) => `<tr data-key="v-${v}"><th scope="row">${icon(v === 'private' ? 'lock' : v === 'gm' ? 'eye' : v === 'group' ? 'users' : 'user')} ${th('outils.help.vis.' + v)}</th><td data-label="${th('outils.help.vis.col.read')}">${th('outils.help.vis.' + v + '.read')}</td><td data-label="${th('outils.help.vis.col.write')}">${th('outils.help.vis.' + v + '.write')}</td><td data-label="${th('outils.help.vis.col.when')}">${th('outils.help.vis.' + v + '.when')}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">${th('outils.help.visGm')}</p></section>`;
  const faq = `<section class="card" aria-labelledby="ou-help-faq" data-key="faq"><div class="card-h"><h2 id="ou-help-faq">${icon('question')}${th('outils.help.faq')}</h2></div>
    <div class="stack tight">${FAQ.map((f) => `<details class="ou-details" data-key="f-${f}"><summary>${th('outils.help.q.' + f)}</summary><div class="prose"><p>${th('outils.help.a.' + f)}</p>
      ${f === 'claude' ? `<p class="row wrap"><a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'claude' }))}">${icon('spark')}<span>${th('outils.s.claude')}</span></a><a class="btn sm ghost" href="${esc(helpHash(ctx.cid, 'connecteur'))}">${icon('book')}<span>${th('aide.guide.connecteur')}</span></a></p>${skillsHtml(ctx)}` : ''}</div></details>`).join('')}</div></section>`;
  const about = `<section class="card" aria-labelledby="ou-help-about" data-key="about"><div class="card-h"><h2 id="ou-help-about">${icon('star')}${th('outils.help.about')}</h2></div>
    <p>${th('settings.aboutText')}</p>
    <p><span class="pill">${th('settings.version', { v: ctx.features?.version || '—' })}</span></p>
    <p class="small">${th('outils.help.credits')}</p>
    <p class="small muted">${th('outils.help.noBrand')}</p>
    ${attributionHtml()}</section>`;
  return `${faq}${vis}${shortcuts}${commandsHtml(ctx)}${about}`;
}

// 4.3 (Bureau des scribes) : pack de compétences Claude (« fais les travaux du Grimoire », « prépare mon tour ») : un
// SKILL.md par archive, sans secret, adresse du serveur comprise (server/services/competences.js)
const skillsHtml = (ctx) => `<p class="row wrap" data-key="skills">${['jobs', 'turn'].map((id) => `<a class="btn sm ghost" href="/api/help/skills/${id}?lang=${ctx.lang === 'en' ? 'en' : 'fr'}" download>${ctx.icon('download')}<span>${ctx.th('trv.skill.' + id)}</span></a>`).join('')}</p>`;

const head1 = (ctx, title, sub = '') => `<header class="view-h" data-key="head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div></header>`;

// 3.0 (VP1) : l'Atelier, chaque composant dans chaque apparence (4.0, finitions-c) (#/atelier)
const atelierCard = (ctx) => `<section class="card" aria-labelledby="aide-atelier" data-key="atelier"><div class="card-h"><h2 id="aide-atelier">${ctx.icon('brush')}${ctx.th('atelier.lien')}</h2></div>
    <p>${ctx.th('atelier.lien.desc')}</p><a class="btn" href="#/atelier">${ctx.th('atelier.title')}</a></section>`;
function homeHtml(ctx, index, q) {
  const top = `${head1(ctx, ctx.th('outils.help.title'), ctx.th('aide.intro'))}${searchBox(ctx)}`;
  // les premiers pas et les nouveautés s'inséraient au-dessus des tutoriels à leur arrivée (une colonne : tout descendait) :
  // le corps attend l'index des guides et les premiers pas, puis vient d'un bloc
  if ((!index && !q.error) || stepsEnAttente(ctx)) return top;
  const col = `${firstStepsCard(ctx)}${newsCard(ctx, index)}`;
  return `${top}
    <div class="ou-help aide-home" data-key="home">${col ? `<div class="aide-col" data-key="col">${col}</div>` : ''}${tutosCard(ctx)}${guidesCard(ctx, index, q)}${classicCards(ctx)}${atelierCard(ctx)}</div>`;
}

// ------------------------------------------------------------ guide et chapitre
function crumbs(ctx, guide = null) {
  const { th, esc, icon } = ctx;
  return `<nav class="aide-crumbs small" aria-label="${th('aide.guide.crumbs')}" data-key="crumbs"><a href="${esc(helpHash(ctx.cid))}">${icon('chevl')}<span>${th('outils.help.title')}</span></a>${guide ? `<span aria-hidden="true">›</span><a href="${esc(helpHash(ctx.cid, guide.id))}">${esc(guideLabel(ctx, guide.id, guide.title))}</a>` : ''}</nav>`;
}
const tops = (guide) => guide.sections.filter((s) => s.level === 2 || !s.parent);
function tocHtml(ctx, guide, cur = null) {
  const { esc } = ctx;
  return `<ol class="aide-toc">${tops(guide).map((s) => {
    const subs = guide.sections.filter((x) => x.parent === s.id);
    return `<li data-key="toc-${esc(s.id)}"><a href="${esc(helpHash(ctx.cid, guide.id, sectionRef(s)))}"${cur && cur.id === s.id ? ' aria-current="page"' : ''}>${esc(s.title)}</a>${subs.length ? `<ul>${subs.map((x) => `<li><a href="${esc(helpHash(ctx.cid, guide.id, sectionRef(x)))}">${esc(x.title)}</a></li>`).join('')}</ul>` : ''}</li>`;
  }).join('')}</ol>`;
}
const langNote = (ctx, l) => (l && l !== ctx.lang ? `<p class="banner warn small" role="note" data-key="lang">${ctx.th('aide.guide.otherLang')}</p>` : '');

function guideHtml(ctx, index, guide) {
  const { th, esc } = ctx;
  return `${crumbs(ctx)}${head1(ctx, esc(guideLabel(ctx, guide.id, guide.title)), th(`aide.guide.desc.${guide.id}`))}
    ${searchBox(ctx)}${langNote(ctx, guide.lang)}
    ${guide.intro ? `<section class="card prose aide-prose" data-key="intro">${introBody(ctx, index, guide.intro)}</section>` : ''}
    <section class="card" aria-labelledby="aide-toc-h" data-key="toc"><div class="card-h"><h2 id="aide-toc-h">${ctx.icon('book')}${th('aide.guide.toc')}</h2></div>${tocHtml(ctx, guide)}</section>`;
}

function sectionBlock(ctx, index, guide, s) {
  const { esc } = ctx;
  return `<section class="aide-sec" id="aide-s-${esc(s.id)}" data-key="s-${esc(s.id)}" aria-labelledby="aide-h-${esc(s.id)}">
    <div class="aide-sec-h"><h2 id="aide-h-${esc(s.id)}" tabindex="-1">${esc(s.title)}</h2>${linkBtn(ctx, s.title, helpHash(ctx.cid, guide.id, sectionRef(s)))}</div>
    ${s.md ? `<div class="prose aide-prose">${sectionBody(ctx, index, s)}</div>` : ''}
    ${chipsHtml(ctx, s)}</section>`;
}

function chapterHtml(ctx, index, guide, target, missing) {
  const { th, esc, icon } = ctx;
  const chapter = target.level === 2 || !target.parent ? target : guide.sections.find((x) => x.id === target.parent) || target;
  const subs = guide.sections.filter((x) => x.parent === chapter.id);
  const list = tops(guide);
  const at = list.findIndex((s) => s.id === chapter.id);
  const prev = at > 0 ? list[at - 1] : null;
  const next = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
  if (target !== chapter) scrollToSection(ctx, target.id);
  const pager = prev || next ? `<nav class="aide-pager" aria-label="${th('aide.guide.pager')}" data-key="pager">
    ${prev ? `<a class="btn ghost aide-prev" href="${esc(helpHash(ctx.cid, guide.id, sectionRef(prev)))}" rel="prev">${icon('chevl')}<span><small>${th('aide.guide.prev')}</small>${esc(prev.title)}</span></a>` : '<span></span>'}
    ${next ? `<a class="btn ghost aide-next" href="${esc(helpHash(ctx.cid, guide.id, sectionRef(next)))}" rel="next"><span><small>${th('aide.guide.next')}</small>${esc(next.title)}</span>${icon('chev')}</a>` : ''}</nav>` : '';
  return `${crumbs(ctx, guide)}
    <header class="view-h aide-ch-h" data-key="head"><div><h1>${esc(chapter.title)}</h1></div>${linkBtn(ctx, chapter.title, helpHash(ctx.cid, guide.id, sectionRef(chapter)))}</header>
    ${missing ? `<p class="banner warn small" role="note" data-key="missing">${th('aide.sec.notFound')}</p>` : ''}${langNote(ctx, guide.lang)}
    <details class="card aide-toc-d" data-key="toc"><summary>${icon('book')}<span>${th('aide.guide.toc')}</span></summary>${tocHtml(ctx, guide, chapter)}</details>
    <article class="card aide-chapter" data-key="ch-${esc(chapter.id)}">
      ${chapter.md ? `<div class="prose aide-prose">${sectionBody(ctx, index, chapter)}</div>` : ''}${chipsHtml(ctx, chapter)}
      ${subs.map((s) => sectionBlock(ctx, index, guide, s)).join('')}
    </article>${pager}`;
}

// ------------------------------------------------------------ nouveautés
function newsHtml(ctx, index) {
  const { th, esc } = ctx;
  const n = index?.news;
  const sub = n ? esc([ctx.t('aide.news.version', { v: n.version }), n.date, n.title].filter(Boolean).join(' · ')) : '';
  const head = `${crumbs(ctx)}${head1(ctx, th('aide.news.title'), sub)}`;
  if (!n) return `${head}<p class="muted">${th('aide.news.none')}</p>`;
  return `${head}
    ${!n.current && ctx.features?.version ? `<p class="banner small" role="note" data-key="older">${th('aide.news.older', { v: n.version, cur: ctx.features.version })}</p>` : ''}
    ${langNote(ctx, n.lang)}
    ${n.current ? newsForMe(ctx) : ''}
    <div class="row wrap" data-key="news-journal"><a class="btn" href="${esc(helpHash(ctx.cid, JOURNAL_ID))}">${ctx.icon('scroll')}<span>${th('jr.open')}</span></a></div>
    <article class="card prose aide-prose aide-news" data-key="news-body">${introBody(ctx, index, n.md)}</article>`;
}
/** « Pour toi dans la X.Y » (2.7, A7) : les puces de la version en service gardées pour les rôles du compte. */
function newsForMe(ctx) {
  const q = ctx.use(`/api/help/news?lang=${ctx.lang === 'en' ? 'en' : 'fr'}&since=`, { ttl: 30 * 60 * 1000 });
  const n = q.data?.news;
  if (!n?.groups?.length || (n.groups.length === 1 && n.groups[0].role === 'all')) return '';
  return `<section class="card aide-newsme" aria-labelledby="aide-newsme-h" data-key="news-me"><h2 id="aide-newsme-h">${ctx.icon('star')}${ctx.th('news.title', { v: n.short })}</h2>${newsBody(n, { again: false })}</section>`;
}

function loadingHtml(ctx, q) {
  if (q.error) return `${crumbs(ctx)}<div class="card"><p class="bad">${ctx.th('aide.guide.loadError')}</p></div>`;
  return `${crumbs(ctx)}<div class="card" aria-busy="true"><span class="skel" style="width:40%"></span><span class="skel"></span><span class="skel" style="width:80%"></span></div>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'aide', scope: 'campaign', title: 'nav.aide', icon: 'question', nav: true, order: 95 };
export default {
  ...lazy,
  onLeave(ctx) {
    // le filtre du journal (« Ce qui me concerne » / « Tout ») reste choisi ; recherche et pages chargées repartent de zéro
    if (ctx?.ui) Object.assign(ctx.ui, { q: '', jq: '', jqs: '', jsp: null, jpages: null, jopen: null, jfocus: null, jfocusPage: null });
    scrolledFor = '';
  },
  render(ctx) {
    const q = useHelp(ctx);
    const index = q.data || null;
    const text = String(ctx.ui.q || '').trim();
    const gid = ctx.route.id;
    if (gid === JOURNAL_ID) return journalHtml(ctx);
    if (text.length >= 2) return `${head1(ctx, ctx.th('outils.help.title'))}${searchBox(ctx)}<div class="aide-results" data-key="results">${resultsHtml(ctx, index, text)}</div>`;
    if (!gid) return homeHtml(ctx, index, q);
    if (!index) return loadingHtml(ctx, q);
    if (gid === NEWS_ID) return newsHtml(ctx, index);
    const guide = index.guides.find((g) => g.id === gid);
    if (!guide) return `${crumbs(ctx)}${head1(ctx, ctx.th('outils.help.title'))}<div class="card empty" data-key="missing"><p>${ctx.th('aide.guide.missing')}</p><a class="btn" href="${ctx.esc(helpHash(ctx.cid))}">${ctx.icon('chevl')}<span>${ctx.th('aide.guide.back')}</span></a></div>`;
    const ref = ctx.route.rest[0];
    if (!ref || !guide.sections.length) return guideHtml(ctx, index, guide);
    const s = findSection(guide, ref);
    return s ? chapterHtml(ctx, index, guide, s, false) : chapterHtml(ctx, index, guide, guide.sections[0], true);
  },
  actions: {
    // un résultat ouvert : la recherche s'efface (le lien mène au chapitre)
    'aide-hit': (el, ctx) => { ctx.ui.q = ''; const i = document.getElementById('aide-q'); if (i) i.value = ''; },
    ...journalActions,
  },
  forms: {
    'aide-search': (form, ctx, v) => { ctx.set({ q: String(v.q ?? ctx.ui.q ?? '') }); },
    ...journalForms,
  },
  binds: journalBinds,
};
