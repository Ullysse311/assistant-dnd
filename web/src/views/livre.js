/* Livre de campagne (équipe Outils) : GET …/book (sessions publiées dans l'ordre avec leur fil, pages communes
   du wiki par type), mis en page pour l'impression : couverture aux couleurs du thème, sommaire, une session par
   page, attribution SRD. « Imprimer / enregistrer en PDF » ouvre la boîte d'impression du navigateur.
   3.2 (lot 9, VP13, chantier couverture-livre) : un vrai livre à l'écran. « Feuilleter » (par défaut) range les pages
   côte à côte : on les tourne au geste (glisser au téléphone, défilement accroché page par page), au clavier (flèches,
   Page préc./suiv., Début, Fin) ou aux boutons ; la page tourne en perspective si les animations le permettent (CSS,
   animation liée au défilement). « Lire d'un trait » remet le document continu. Un chapitre par session (numéroté),
   lettrine et enluminure générées (core/motion-encre.js, _livre-logic.js). Le DOM reste un document dans l'ordre de
   lecture (le lecteur d'écran lit tout, dans l'ordre) ; l'export PDF passe par l'impression du navigateur (@page,
   numéros de page, un chapitre par page, sommaire). Logique pure : _livre-logic.js. */
import { app } from '../core/app.js';
import { themeInfo } from '../core/theme.js';
import { emblem } from '../core/icons.js';
import { attributionHtml, skel, typeName, loadError } from './_outils.js';
import { vocabWord } from '../../../shared/modules.js';
import { countsHtml, timelineHtml, classLineOf } from './_chronique.js'; // 2.8 (J7) : annexe des chroniques
import { pollSummary } from './_sondage-logic.js';
import { sessionsJouees, chapitres, pagesDuLivre, pageVisee, pageDuDefilement, enluminureSvg } from './_livre-logic.js';
import { lettrineHtml } from '../core/motion-encre.js';

const WIKI_ORDER = ['npc', 'place', 'faction', 'item', 'quest', 'creature', 'quote'];
const EVENT_ICON = { loot: 'coin', kill: 'sword', quote: 'chat', clue: 'search', npc: 'user', place: 'map', death: 'x', level: 'star', rest: 'moon' };

/** Sondage du fil (2.8) dans le livre : la question, chaque réponse avec son décompte, le résultat ; rien à toucher. */
function pollHtml(ctx, f) {
  const { th, esc, icon } = ctx;
  const p = f.poll;
  if (!p) return `<div class="prose"><p>${esc(f.title)}</p></div>`;
  const win = new Set(p.open ? [] : p.winners || []);
  return `<p class="ou-bpoll-q"><b>${th('pl.title')}${th('ui.colon')}</b>${esc(p.question)} <span class="small muted">(${th(p.secret ? 'pl.tag.secret' : 'pl.tag.hands')})</span></p>
    <ul class="ou-bpoll">${(p.options || []).map((o) => `<li data-key="bpo-${esc(f.id)}-${o.n}"${win.has(o.n) ? ' class="pl-win"' : ''}>${win.has(o.n) ? icon('star') : ''}<span class="grow">${esc(o.label)}</span><span class="num">${th('pl.count', { n: o.count, pct: o.pct })}</span>${o.voters?.length ? `<span class="small muted ou-bpoll-v">${esc(o.voters.join(', '))}</span>` : ''}</li>`).join('')}</ul>
    <p class="small">${p.total ? `${th('pl.votes', { n: p.total })} · ` : ''}${esc(pollSummary(p, ctx.t))}</p>`; // sans vote : « Aucun vote » seul
}

function sessionMeta(ctx, s) {
  const d = s.data || {};
  const bits = [];
  if (d.number) bits.push(ctx.t('outils.book.sessionN', { n: d.number }));
  if (d.date) bits.push(ctx.fmtDate(d.date, 'long'));
  else if (s.createdAt) bits.push(ctx.fmtDate(s.createdAt, 'long'));
  return bits.join(' · ');
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'livre', scope: 'campaign', title: 'nav.livre', icon: 'printer', nav: false };
/** Pages du livre présentes dans l'écran (ordre du document). */
const pagesEl = () => [...document.querySelectorAll('.lv-pages .lv-page')];
/** Page affichée (mode Feuilleter), d'après le défilement. */
function pageCourante() {
  const box = document.querySelector('.lv-pages');
  const n = pagesEl().length;
  return box ? pageDuDefilement(box.scrollLeft, box.clientWidth, n) : 0;
}
/** Indicateur « Page i sur n » et boutons, écrits sans redessiner l'écran (le défilement ne passe pas par un rendu). */
function majPosition(ctx, i) {
  const n = pagesEl().length;
  ctx.ui.page = i;
  const pos = document.querySelector('[data-lv-pos]');
  if (pos) pos.textContent = ctx.t('lv.page', { i: i + 1, n });
  const prev = document.querySelector('[data-a="lv-turn"][data-dir="prev"]');
  const next = document.querySelector('[data-a="lv-turn"][data-dir="next"]');
  if (prev) prev.disabled = i <= 0;
  if (next) next.disabled = i >= n - 1;
}
/** Tourne jusqu'à la page i (défilement accroché ; instantané avec les animations réduites ou coupées). */
function allerA(ctx, i, { focus = false } = {}) {
  const box = document.querySelector('.lv-pages');
  const pages = pagesEl();
  if (!box || !pages[i]) return;
  const doux = document.documentElement.dataset.motion !== 'none' && document.documentElement.dataset.motion !== 'reduced' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollTo({ left: pages[i].offsetLeft - box.offsetLeft, behavior: doux ? 'smooth' : 'auto' });
  majPosition(ctx, i);
  if (focus) pages[i].focus({ preventScroll: true });
}

/** Défilement des pages (doigt, molette, barre) : l'indicateur suit, une écriture par image au plus. L'écoute est
    déléguée (en capture : « scroll » ne remonte pas) car l'écran se redessine quand le livre arrive ou change de mode et
    l'élément qui défile peut changer ; une seule écoute, posée à l'entrée, retirée à la sortie ; le contexte est relu. */
let ecoute = null;
function installerDefilement() {
  if (ecoute) return;
  let rq = 0;
  ecoute = (e) => {
    if (rq || !(e.target instanceof Element) || !e.target.classList.contains('lv-pages')) return;
    rq = requestAnimationFrame(() => { rq = 0; const c = app.ctx(); if (e.target.isConnected && c.view?.id === 'livre') majPosition(c, pageCourante()); });
  };
  document.addEventListener('scroll', ecoute, { capture: true, passive: true });
}
function retirerDefilement() {
  if (!ecoute) return;
  document.removeEventListener('scroll', ecoute, { capture: true });
  ecoute = null;
}

export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(ctx.path('/book'));
    const flip = (ctx.ui.mode || 'flip') === 'flip';
    const tools = `<div class="ou-book-tools" data-key="tools"><a class="btn ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'donnees' }))}">${icon('chevl')}<span>${th('nav.settings')}</span></a>
      <span class="lv-mode" role="group" aria-label="${th('lv.mode.label')}"><button type="button" class="btn sm" data-a="lv-mode" data-mode="flip" aria-pressed="${flip}">${icon('scroll')}<span>${th('lv.mode.flip')}</span></button><button type="button" class="btn sm" data-a="lv-mode" data-mode="read" aria-pressed="${!flip}">${icon('list')}<span>${th('lv.mode.read')}</span></button></span>
      <button type="button" class="btn primary" data-a="ou-print"${q.data ? '' : ' disabled'}>${icon('printer')}<span>${th('lv.pdf')}</span></button>
      <p class="hint grow">${th('lv.pdfHint')}</p></div>`;
    if (q.loading) return `${tools}<div class="card">${skel(6)}</div>`;
    if (q.error) return `${tools}${loadError(q.error, ctx.path('/book'))}`;
    const b = q.data || {};
    const sessions = sessionsJouees(b.sessions);
    const chaps = chapitres(sessions);
    const wiki = b.wiki || [];
    const byType = WIKI_ORDER.map((t) => [t, wiki.filter((e) => e.type === t)]).filter(([, l]) => l.length);
    const camp = ctx.campaign || {};
    const guild = vocabWord(camp.settings, 'guild', ctx.lang); // vocabulaire de la campagne (2.6), sinon guildName
    // 2.8 (J7) : annexe « Chroniques des personnages » (lignes marquantes, selon le partage de chaque fiche)
    const chr = Array.isArray(b.chronicles) ? b.chronicles.filter((x) => x?.character && Array.isArray(x.items)) : [];
    const pages = pagesDuLivre({ sessions, wikiTypes: byType.map(([t]) => t), chroniques: chr.map((x) => x.character.id) });
    const n = pages.length;
    const cur = Math.min(Math.max(0, ctx.ui.page || 0), n - 1);
    const pg = 'lv-page" tabindex="-1';
    const cover = `<section class="ou-cover ${pg}" data-key="cover" aria-labelledby="ou-book-title">
        ${emblem(themeInfo(ctx.theme).motif, 'xl')}
        <p class="ou-cover-k">${th('outils.book.kicker')}</p>
        <h1 id="ou-book-title">${esc(b.campaign || camp.name || '')}</h1>
        ${guild ? `<p class="ou-cover-g">${th('camp.guild', { name: guild })}</p>` : ''}
        <p class="ou-cover-d">${th('outils.book.generated', { date: ctx.fmtDate(b.generatedAt || Date.now(), 'long') })}</p>
        <p class="ou-cover-n">${th('outils.book.countS', { n: sessions.length })} · ${th('outils.book.countW', { n: wiki.length })}</p></section>`;
    const toc = `<nav class="ou-toc ${pg}" aria-labelledby="ou-toc-h" data-key="toc"><h2 id="ou-toc-h">${th('outils.book.toc')}</h2>
        ${chaps.length ? `<h3>${th('outils.book.sessions')}</h3><ol>${chaps.map((c) => `<li data-key="ts-${esc(c.id)}"><button type="button" class="ou-tocl" data-a="ou-book-go" data-id="ou-b-${esc(c.id)}">${esc(c.titre ? ctx.t('lv.chapterOf', { n: c.n, title: c.titre }) : ctx.t('lv.chapter', { n: c.n }))}</button> <span class="small muted">${esc(sessionMeta(ctx, c.session))}</span></li>`).join('')}</ol>` : ''}
        ${byType.length ? `<h3>${th('outils.book.wiki')}</h3><ul>${byType.map(([t, l]) => `<li data-key="tw-${t}"><button type="button" class="ou-tocl" data-a="ou-book-go" data-id="ou-bw-${t}">${esc(typeName(t, 2))}</button> <span class="small muted">(${ctx.fmtNum(l.length)})</span></li>`).join('')}</ul>` : ''}
        ${chr.length ? `<h3>${th('chr.book.title')}</h3><ul>${chr.map((x) => `<li data-key="tc-${esc(x.character.id)}"><button type="button" class="ou-tocl" data-a="ou-book-go" data-id="ou-bc-${esc(x.character.id)}">${esc(x.character.name)}</button></li>`).join('')}</ul>` : ''}</nav>`;
    const sess = chaps.length ? chaps.map((c) => { const s = c.session; const txt = s.body || s.data?.recap; return `<article class="ou-bsess lv-chap ${pg}" id="ou-b-${esc(s.id)}" data-key="bs-${esc(s.id)}" aria-labelledby="ou-bh-${esc(s.id)}">
        <header class="lv-chap-h"><p class="lv-chap-n">${th('lv.chapter', { n: c.n })}</p><h2 id="ou-bh-${esc(s.id)}">${esc(s.title)}</h2>${enluminureSvg(s.id)}<p class="ou-bmeta">${esc(sessionMeta(ctx, s))}</p></header>
        ${txt ? `<div class="prose">${lettrineHtml(ctx.md(txt), s.id, { min: 60 })}</div>` : ''}
        ${(s.feed || []).length ? `<h3>${th('outils.book.feed')}</h3><ul class="ou-feed">${s.feed.map((f) => `<li data-key="bf-${esc(f.id)}">${icon(f.type === 'poll' ? 'plPoll' : EVENT_ICON[f.data?.kind] || 'feather')}<div class="grow">${f.type === 'poll' ? pollHtml(ctx, f) : `<div class="prose">${ctx.md(f.body || f.title)}</div>`}<span class="small muted">${esc(f.ownerName || '')}</span></div></li>`).join('')}</ul>` : ''}
      </article>`; }).join('') : `<p class="muted ou-bempty ${pg}">${th('outils.book.noSessions')}</p>`;
    const wikiPages = byType.map(([t, l]) => `<section class="ou-bwiki ${pg}" id="ou-bw-${t}" data-key="bw-${t}"><h2>${esc(typeName(t, 2))}</h2>
        ${l.map((e) => `<article class="ou-bpage" data-key="bp-${esc(e.id)}"><h3>${esc(e.title)}</h3>${e.body ? `<div class="prose">${ctx.md(e.body)}</div>` : ''}<p class="small muted">${th('outils.book.by', { name: e.ownerName || '' })}</p></article>`).join('')}</section>`).join('');
    const nav = flip ? `<div class="lv-nav" data-key="lv-nav"><button type="button" class="btn" data-a="lv-turn" data-dir="prev"${cur <= 0 ? ' disabled' : ''}>${icon('chevl')}<span>${th('lv.prev')}</span></button>
        <span class="lv-pos" data-lv-pos aria-live="polite">${th('lv.page', { i: cur + 1, n })}</span>
        <button type="button" class="btn" data-a="lv-turn" data-dir="next"${cur >= n - 1 ? ' disabled' : ''}><span>${th('lv.next')}</span>${icon('chev')}</button></div>
      <p class="hint lv-keys" id="lv-keys" data-key="lv-keys">${th('lv.keys')}</p>` : '';
    return `${tools}${nav}<div class="ou-book lv-livre" data-key="book" data-mode="${flip ? 'flip' : 'read'}">
      <div class="lv-pages" data-key="lv-pages" data-gestes="non"${flip ? ` data-keys="pages" tabindex="0" role="region" aria-roledescription="${esc(ctx.t('lv.mode.flip'))}" aria-label="${esc(b.campaign || camp.name || '')}" aria-describedby="lv-keys"` : ''}>
      ${cover}${toc}
      <div class="ou-bpart" data-key="sessions"><h2 class="ou-bpart-h lv-inter ${pg}">${th('outils.book.sessions')}</h2>${sess}</div>
      ${wikiPages ? `<div class="ou-bpart" data-key="wiki"><h2 class="ou-bpart-h lv-inter ${pg}">${th('outils.book.wiki')}</h2>${wikiPages}</div>` : ''}
      ${chr.length ? `<div class="ou-bpart ou-bchron" data-key="chronicles"><header class="lv-inter ${pg}"><h2 class="ou-bpart-h">${th('chr.book.title')}</h2><p class="ou-bmeta">${th('chr.book.intro')}</p></header>
        ${chr.map((x) => { const c = x.character; const sub = [classLineOf(ctx, c), c.ownerName].filter(Boolean).join(' · '); return `<article class="ou-bpage ou-bchr ${pg}" id="ou-bc-${esc(c.id)}" data-key="bc-${esc(c.id)}"><h3>${esc(c.name)}</h3>${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}${c.epitaph ? `<p class="esp-epitaph">« ${esc(c.epitaph)} »</p>` : ''}${countsHtml(ctx, x.counts)}${timelineHtml(ctx, x.items, { print: true })}</article>`; }).join('')}</div>` : ''}
      <footer class="ou-bfoot ${pg}" data-key="foot"><p class="lv-fin">${th('lv.end')}</p>${attributionHtml()}</footer></div></div>`;
  },
  onEnter() { installerDefilement(); },
  onLeave() { retirerDefilement(); },
  actions: {
    'ou-print': () => window.print(),
    // sommaire : en mode Feuilleter, la page du chapitre ; sinon, défilement jusqu'à lui (focus sur son titre)
    'ou-book-go': (el, ctx) => {
      const t = document.getElementById(el.dataset.id);
      if (!t) return;
      const i = pagesEl().indexOf(t);
      if ((ctx.ui.mode || 'flip') === 'flip' && i >= 0) { allerA(ctx, i, { focus: true }); return; }
      t.scrollIntoView({ block: 'start' });
      const h = t.querySelector('h2, h3');
      h?.setAttribute('tabindex', '-1'); h?.focus({ preventScroll: true });
    },
    'lv-turn': (el, ctx) => { const i = pageVisee(pageCourante(), pagesEl().length, el.dataset.dir); if (i != null) allerA(ctx, i); },
    'lv-mode': (el, ctx) => ctx.set({ mode: el.dataset.mode === 'read' ? 'read' : 'flip', page: 0 }),
  },
  /** Clavier sur les pages (mode Feuilleter, data-keys="pages") : flèches, Page préc./suiv., Début, Fin tournent les pages. */
  keys: {
    pages(e, el, ctx) {
      if ((ctx.ui.mode || 'flip') !== 'flip' || e.altKey || e.ctrlKey || e.metaKey) return false;
      if (e.target.closest?.('a, button, input, textarea, select') && !['PageDown', 'PageUp'].includes(e.key)) return false;
      const i = pageVisee(pageCourante(), pagesEl().length, e.key);
      if (i == null) return false;
      allerA(ctx, i);
      return true;
    },
  },
};
