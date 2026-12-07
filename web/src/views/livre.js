/* Livre de campagne (équipe Outils) : GET …/book (sessions publiées dans l'ordre avec leur fil, pages communes
   du wiki par type), mis en page pour l'impression : couverture aux couleurs du thème, sommaire, une session par
   page, attribution SRD. « Imprimer / enregistrer en PDF » ouvre la boîte d'impression du navigateur. */
import { themeInfo } from '../core/theme.js';
import { emblem } from '../core/icons.js';
import { attributionHtml, skel, typeName, loadError } from './_outils.js';
import { vocabWord } from '../../../shared/modules.js';
import { countsHtml, timelineHtml, classLineOf } from './_chronique.js'; // 2.8 (J7) : annexe des chroniques
import { pollSummary } from './_sondage-logic.js';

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
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(ctx.path('/book'));
    const tools = `<div class="ou-book-tools" data-key="tools"><a class="btn ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'donnees' }))}">${icon('chevl')}<span>${th('nav.settings')}</span></a>
      <button type="button" class="btn primary" data-a="ou-print"${q.data ? '' : ' disabled'}>${icon('printer')}<span>${th('outils.book.print')}</span></button>
      <p class="hint grow">${th('outils.book.printHint')}</p></div>`;
    if (q.loading) return `${tools}<div class="card">${skel(6)}</div>`;
    if (q.error) return `${tools}${loadError(q.error, ctx.path('/book'))}`;
    const b = q.data || {};
    const sessions = b.sessions || [];
    const wiki = b.wiki || [];
    const byType = WIKI_ORDER.map((t) => [t, wiki.filter((e) => e.type === t)]).filter(([, l]) => l.length);
    const camp = ctx.campaign || {};
    const guild = vocabWord(camp.settings, 'guild', ctx.lang); // vocabulaire de la campagne (2.6), sinon guildName
    const cover = `<section class="ou-cover" data-key="cover" aria-labelledby="ou-book-title">
        ${emblem(themeInfo(ctx.theme).motif, 'xl')}
        <p class="ou-cover-k">${th('outils.book.kicker')}</p>
        <h1 id="ou-book-title">${esc(b.campaign || camp.name || '')}</h1>
        ${guild ? `<p class="ou-cover-g">${th('camp.guild', { name: guild })}</p>` : ''}
        <p class="ou-cover-d">${th('outils.book.generated', { date: ctx.fmtDate(b.generatedAt || Date.now(), 'long') })}</p>
        <p class="ou-cover-n">${th('outils.book.countS', { n: sessions.length })} · ${th('outils.book.countW', { n: wiki.length })}</p></section>`;
    // 2.8 (J7) : annexe « Chroniques des personnages » (lignes marquantes, selon le partage de chaque fiche)
    const chr = Array.isArray(b.chronicles) ? b.chronicles.filter((x) => x?.character && Array.isArray(x.items)) : [];
    const toc = `<nav class="ou-toc" aria-labelledby="ou-toc-h" data-key="toc"><h2 id="ou-toc-h">${th('outils.book.toc')}</h2>
        ${sessions.length ? `<h3>${th('outils.book.sessions')}</h3><ol>${sessions.map((s) => `<li data-key="ts-${esc(s.id)}"><button type="button" class="ou-tocl" data-a="ou-book-go" data-id="ou-b-${esc(s.id)}">${esc(s.title)}</button> <span class="small muted">${esc(sessionMeta(ctx, s))}</span></li>`).join('')}</ol>` : ''}
        ${byType.length ? `<h3>${th('outils.book.wiki')}</h3><ul>${byType.map(([t, l]) => `<li data-key="tw-${t}"><button type="button" class="ou-tocl" data-a="ou-book-go" data-id="ou-bw-${t}">${esc(typeName(t, 2))}</button> <span class="small muted">(${ctx.fmtNum(l.length)})</span></li>`).join('')}</ul>` : ''}
        ${chr.length ? `<h3>${th('chr.book.title')}</h3><ul>${chr.map((x) => `<li data-key="tc-${esc(x.character.id)}"><button type="button" class="ou-tocl" data-a="ou-book-go" data-id="ou-bc-${esc(x.character.id)}">${esc(x.character.name)}</button></li>`).join('')}</ul>` : ''}</nav>`;
    const sess = sessions.length ? sessions.map((s) => `<article class="ou-bsess" id="ou-b-${esc(s.id)}" data-key="bs-${esc(s.id)}">
        <h2>${esc(s.title)}</h2><p class="ou-bmeta">${esc(sessionMeta(ctx, s))}</p>
        ${s.body || s.data?.recap ? `<div class="prose">${ctx.md(s.body || s.data?.recap)}</div>` : ''}
        ${(s.feed || []).length ? `<h3>${th('outils.book.feed')}</h3><ul class="ou-feed">${s.feed.map((f) => `<li data-key="bf-${esc(f.id)}">${icon(f.type === 'poll' ? 'plPoll' : EVENT_ICON[f.data?.kind] || 'feather')}<div class="grow">${f.type === 'poll' ? pollHtml(ctx, f) : `<div class="prose">${ctx.md(f.body || f.title)}</div>`}<span class="small muted">${esc(f.ownerName || '')}</span></div></li>`).join('')}</ul>` : ''}
      </article>`).join('') : `<p class="muted ou-bempty">${th('outils.book.noSessions')}</p>`;
    const pages = byType.map(([t, l]) => `<section class="ou-bwiki" id="ou-bw-${t}" data-key="bw-${t}"><h2>${esc(typeName(t, 2))}</h2>
        ${l.map((e) => `<article class="ou-bpage" data-key="bp-${esc(e.id)}"><h3>${esc(e.title)}</h3>${e.body ? `<div class="prose">${ctx.md(e.body)}</div>` : ''}<p class="small muted">${th('outils.book.by', { name: e.ownerName || '' })}</p></article>`).join('')}</section>`).join('');
    return `${tools}<div class="ou-book" data-key="book">${cover}${toc}
      <div class="ou-bpart" data-key="sessions"><h2 class="ou-bpart-h">${th('outils.book.sessions')}</h2>${sess}</div>
      ${pages ? `<div class="ou-bpart" data-key="wiki"><h2 class="ou-bpart-h">${th('outils.book.wiki')}</h2>${pages}</div>` : ''}
      ${chr.length ? `<div class="ou-bpart ou-bchron" data-key="chronicles"><h2 class="ou-bpart-h">${th('chr.book.title')}</h2><p class="ou-bmeta">${th('chr.book.intro')}</p>
        ${chr.map((x) => { const c = x.character; const sub = [classLineOf(ctx, c), c.ownerName].filter(Boolean).join(' · '); return `<article class="ou-bpage ou-bchr" id="ou-bc-${esc(c.id)}" data-key="bc-${esc(c.id)}"><h3>${esc(c.name)}</h3>${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}${c.epitaph ? `<p class="esp-epitaph">« ${esc(c.epitaph)} »</p>` : ''}${countsHtml(ctx, x.counts)}${timelineHtml(ctx, x.items, { print: true })}</article>`; }).join('')}</div>` : ''}
      <footer class="ou-bfoot" data-key="foot">${attributionHtml()}</footer></div>`;
  },
  actions: {
    'ou-print': () => window.print(),
    'ou-book-go': (el) => { const t = document.getElementById(el.dataset.id); t?.scrollIntoView({ block: 'start' }); t?.querySelector('h2')?.setAttribute('tabindex', '-1'); t?.querySelector('h2')?.focus({ preventScroll: true }); },
  },
};
