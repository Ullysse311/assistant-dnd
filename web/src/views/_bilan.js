/* Bilan de la soirée et statistiques de la compagnie : rendus partagés par la vue « bilan » (MJ et joueurs) et par
   l'écran de table (tv.js). Fichier « _ » : non enregistré comme vue.
   Le bilan arrive du serveur déjà réduit à ce que voit le groupe (GET /sessions/:id/recap) : MJ, le brouillon calculé
   à l'instant, avec ses lignes retirées (hidden) qu'il voit grisées ; joueur, le bilan publié (sans les lignes retirées).
   Les textes du bilan (distinctions, statuts de quête, phrases) sont ceux de shared/recap.js, repris dans le
   dictionnaire (i18n/parts/recap.js). */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { P } from '../core/icons.js';
import { distinctionText, fmtSpan, listOf, applyHidden } from '../../../shared/recap.js';
import { tilesOf, tileValue, recapIsEmpty, barChart, lineChart, hbarChart, statsSeries, sessionName } from './_bilan-logic.js';
import { commeMj, modeJoueurs } from './_table-joueurs.js'; // 4.2 (bilan-fiche) : le bilan tenu par les joueurs

// ------------------------------------------------------------ icônes (dessins originaux 24×24)
Object.assign(P, {
  rcLaurel: 'M12 21v-5M8.5 4.5C5.8 7 5.3 11.6 8 15.5M15.5 4.5c2.7 2.5 3.2 7.1.5 11M5.4 8.6c1.4 0 2.6.8 3.1 2M18.6 8.6c-1.4 0-2.6.8-3.1 2M5.6 13.4c1.3-.4 2.7 0 3.6 1.1M18.4 13.4c-1.3-.4-2.7 0-3.6 1.1M8 18.5c1.2-1.4 2.5-2.2 4-2.5 1.5.3 2.8 1.1 4 2.5',
  rcChart: 'M4 20h16M7 16.5V12M12 16.5V6M17 16.5V9',
  rcMend: 'M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z',
});

// ------------------------------------------------------------ qui tient le bilan
/**
 * 4.2 (bilan-fiche) : le MJ, ou, dans une campagne tenue par les joueurs, tout joueur (geste `bilan`, reflet de
 * services/recap.js tientBilan) : brouillon, lignes retirées, écran de table, publication.
 */
export const tientBilan = (ctx) => ctx.role === 'gm' || commeMj(ctx, 'bilan');
/** Le bilan est-il tenu par la table (campagne entre joueurs) ? Les textes disent alors « un joueur », pas « le MJ ». */
export const bilanEntreJoueurs = (ctx) => ctx.role !== 'gm' && modeJoueurs(ctx);

// ------------------------------------------------------------ données
export const recapsKey = (ctx) => ctx.path('/recaps?limit=60');
export const recapKey = (ctx, sid) => ctx.path(`/sessions/${encodeURIComponent(sid)}/recap`);
export const statsKey = (ctx) => ctx.path('/party-stats');

/** Bilans ouverts (clés en cache) : relus quand la table bouge (jet, combat, fiche, entrée), jamais les autres. */
const openRecaps = new Set();
export const useRecap = (ctx, sid) => { const k = recapKey(ctx, sid); openRecaps.add(k); return ctx.use(k); };
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  const base = `/api/campaigns/${evt.cid}`;
  const mine = [...openRecaps].filter((k) => k.startsWith(`${base}/`));
  const relook = () => { for (const k of mine) store.invalidate(k, { exact: true }); };
  if (evt.kind === 'entry') {
    // une soirée (lignes retirées, écran, publication), la note publiée, un butin, une quête, une citation, le fil
    store.invalidate(`${base}/recaps`);
    if (['session', 'note', 'loot', 'quest', 'quote', 'event'].includes(evt.type)) { store.invalidate(`${base}/party-stats`); relook(); }
  }
  if (evt.kind === 'dice' || evt.kind === 'combat' || evt.kind === 'character') { store.invalidate(`${base}/party-stats`); relook(); }
});

/**
 * Lien vers le bilan d'une soirée, depuis la séance (« Précédemment… ») : le MJ l'a toujours (il le prépare), un joueur
 * seulement une fois le bilan publié (la liste des bilans du serveur ne lui donne que ceux-là) ; 4.2, dans une campagne
 * tenue par les joueurs, chaque joueur l'a toujours (il le prépare aussi).
 */
export function recapLink(ctx, sid) {
  if (!sid) return '';
  const items = ctx.use(recapsKey(ctx)).data?.items || [];
  const it = items.find((x) => x.sessionId === sid);
  const tient = tientBilan(ctx);
  if (!it || (!tient && !it.published)) return '';
  return `<p class="rc-link" data-key="rc-link"><a class="btn" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'bilan', id: sid }))}">${ctx.icon('rcLaurel')}<span>${ctx.th(tient && !it.published ? 'recap.mo.gm' : 'recap.link.read')}</span></a></p>`;
}

// ------------------------------------------------------------ petits morceaux
const sep = ' · ';
const join = (parts) => parts.filter(Boolean).join(sep);
const dateOf = (ctx, s) => (s?.date ? ctx.fmtDate(`${s.date}T12:00:00`, 'long') : s?.startedAt ? ctx.fmtDate(s.startedAt, 'long') : '');

/** Bouton « retirer / remettre » d'une ligne (MJ). */
function toggleBtn(ctx, key, off, label) {
  const { th, esc, icon } = ctx;
  const txt = th(off ? 'recap.gm.show' : 'recap.gm.hide', { label });
  return `<button type="button" class="iconbtn rc-x" data-a="rc-line" data-k="${esc(key)}" aria-label="${txt}" title="${txt}">${icon(off ? 'eye' : 'eyeoff')}</button>`;
}
/** Une ligne du bilan : icône, texte principal (HTML), détail (HTML), bouton du MJ. */
function line(ctx, o, st) {
  const { esc, icon, th } = ctx;
  const off = st.gm && st.hidden.has(o.key);
  return `<li class="rc-line${off ? ' rc-off' : ''}" data-key="l-${esc(o.key)}">${o.icon ? `<span class="rc-lic" aria-hidden="true">${icon(o.icon)}</span>` : ''}<div class="rc-lt"><p class="rc-main">${o.main}${off ? ` <span class="pill rc-offpill">${th('recap.gm.hidden')}</span>` : ''}</p>${o.sub ? `<p class="rc-sub">${o.sub}</p>` : ''}</div>${st.gm ? toggleBtn(ctx, o.key, off, o.label) : ''}</li>`;
}
function section(ctx, id, iconName, titleHtml, items, extra = '') {
  if (!items.length && !extra) return '';
  const { icon } = ctx;
  return `<section class="card rc-sec" data-key="s-${id}" aria-labelledby="rc-${id}-h"><h2 class="rc-h" id="rc-${id}-h">${icon(iconName)}<span>${titleHtml}</span></h2>${items.length ? `<ul class="rc-lines">${items.join('')}</ul>` : ''}${extra}</section>`;
}

/** Tuiles (grands nombres) ; i0 : rang de départ de l'apparition en cascade. */
export function tilesHtml(ctx, tiles, { cls = '', i0 = 0 } = {}) {
  const { esc, th } = ctx;
  if (!tiles.length) return '';
  // grand écran : au plus deux rangées équilibrées (9 tuiles : 5 + 4 ; 11 : 6 + 5)
  const cols = tiles.length <= 6 ? tiles.length : Math.ceil(tiles.length / 2);
  return `<ul class="rc-tiles ${cls}" style="--cols:${cols}" data-key="tiles">${tiles.map((x, i) => `<li class="rc-tile rc-in" style="--i:${i0 + i}" data-key="t-${esc(x.id)}"><span class="rc-tval num">${esc(tileValue(x, ctx.lang, ctx.fmtNum))}</span><span class="rc-tlab">${th('recap.tile.' + x.id)}</span></li>`).join('')}</ul>`;
}

/** Carte d'une distinction (titre original, phrase bienveillante, icône). */
function distCard(ctx, d, i, st = { gm: false, hidden: new Set() }) {
  const { esc, icon } = ctx;
  const x = distinctionText(d, ctx.lang, ctx.t);
  const off = st.gm && st.hidden.has(d.key);
  return `<li class="rc-dist rc-in${off ? ' rc-off' : ''}" style="--i:${i}" data-key="d-${esc(d.key)}"><span class="rc-dic" aria-hidden="true">${icon(d.icon || 'star')}</span><div class="rc-dt"><p class="rc-dtitle">${esc(x.title)}</p><p class="rc-dtext">${esc(x.text)}</p></div>${st.gm ? toggleBtn(ctx, d.key, off, x.title) : ''}</li>`;
}

// ------------------------------------------------------------ le bilan d'une soirée
/**
 * Corps du bilan. r : bilan (MJ : complet, avec r.hidden ; joueur : publié). gm : le MJ voit les lignes retirées
 * grisées, avec un bouton pour les remettre ; les tuiles, elles, montrent ce que verront les joueurs.
 */
export function recapBody(ctx, r, { gm = false } = {}) {
  const { th, t, esc, fmtNum, term } = ctx;
  const st = { gm, hidden: new Set(gm ? r.hidden || [] : []) };
  const lang = ctx.lang;
  const shown = gm ? applyHidden(r, r.hidden || []) : r;
  const n = (v) => fmtNum(v, { maximumFractionDigits: 2 });
  const parts = [];

  parts.push(tilesHtml(ctx, tilesOf(shown)));

  // distinctions
  const dists = r.distinctions || [];
  if (dists.length) parts.push(`<section class="rc-sec rc-distsec" data-key="s-dist" aria-labelledby="rc-dist-h"><h2 class="rc-h" id="rc-dist-h">${ctx.icon('rcLaurel')}<span>${th('recap.md.h.dist')}</span></h2><ul class="rc-dists">${dists.map((d, i) => distCard(ctx, d, i + 4, st)).join('')}</ul></section>`);

  // le temps
  const time = [];
  if (r.time?.played != null) time.push(line(ctx, { key: 'time', icon: 'clock', main: th('recap.md.played', { t: fmtSpan(r.time.played, lang) }), sub: r.time.paused ? th('recap.md.paused', { t: fmtSpan(r.time.paused, lang) }) : '', label: t('recap.time.played') }, st));
  if (r.time?.world != null) time.push(line(ctx, { key: 'world', icon: 'hourglass', main: th('recap.md.world', { t: fmtSpan(r.time.world, lang) }), label: t('recap.time.world') }, st));
  // les sections (temps, dés, combats…) : en colonnes sur grand écran (.rc-secs)
  const secs = [];
  secs.push(section(ctx, 'time', 'clock', th('recap.h.time'), time));

  // les dés
  const R = r.rolls || {};
  const dice = [];
  if (R.total != null && (R.total || st.hidden.has('dice'))) {
    dice.push(line(ctx, {
      key: 'dice', icon: 'd20', label: t('recap.dice.totals'),
      main: `<b>${th('recap.dice.totals')}</b>`,
      sub: esc(join([t('recap.md.dice', { n: R.total }), R.nat20 ? t('recap.md.nat20', { n: R.nat20 }) : '', R.nat1 ? t('recap.md.nat1', { n: R.nat1 }) : '', R.avg != null ? t('recap.dice.avg', { avg: n(R.avg) }) : '', R.dealt ? t('recap.md.dealt', { n: R.dealt }) : ''])),
    }, st));
  }
  for (const p of R.people || []) {
    dice.push(line(ctx, {
      key: p.key, icon: 'dice', label: p.name,
      main: `<b>${esc(p.name)}</b>${p.player && p.player !== p.name ? ` <span class="rc-who">${esc(p.player)}</span>` : ''}`,
      sub: esc(join([t('recap.md.dice', { n: p.rolls }), p.nat20 ? t('recap.md.nat20', { n: p.nat20 }) : '', p.nat1 ? t('recap.md.nat1', { n: p.nat1 }) : '', p.avg != null ? t('recap.dice.avg', { avg: n(p.avg) }) : '', p.best ? t('recap.md.best', { n: p.best.total }) : ''])),
    }, st));
  }
  secs.push(section(ctx, 'dice', 'd20', th('recap.md.h.dice'), dice, R.withheld ? `<p class="hint rc-note">${th('recap.md.withheld', { n: R.withheld })}</p>` : ''));

  // combats
  const fights = (r.combats || []).map((c) => line(ctx, {
    key: c.key, icon: 'sword', label: c.name || t('recap.combat.unnamed'),
    main: `<b>${esc(c.name || t('recap.combat.unnamed'))}</b> <span class="rc-who">${th('recap.md.rounds', { n: c.rounds || 0 })}</span>`,
    sub: esc(c.defeated?.length ? t('recap.md.defeated', { list: listOf(c.defeated.map((d) => (d.n > 1 ? `${d.name} ×${d.n}` : d.name)), lang) }) : t('recap.md.noDefeat')),
  }, st));
  secs.push(section(ctx, 'combat', 'sword', th('recap.md.h.combat'), fights));

  // la compagnie
  const party = (r.party || []).map((p) => {
    const bits = [p.dealt ? th('recap.party.dealt', { n: p.dealt }) : '', p.bigHit?.total ? th('recap.md.bigHit', { n: p.bigHit.total }) : '', p.taken ? th('recap.md.taken', { n: p.taken }) : '', p.healed ? th('recap.md.healed', { n: p.healed }) : '', p.falls ? th('recap.md.falls', { n: p.falls }) : ''];
    const D = p.death;
    if (D && (D.success || D.failure)) bits.push(`${term('Death Saving Throws', 'jets de sauvegarde contre la mort')}${th('recap.party.colon')}${th('recap.md.deathS', { n: D.success || 0 })}, ${th('recap.md.deathF', { n: D.failure || 0 })}`);
    if (D?.nat20) bits.push(th('recap.md.deathNat20'));
    if (D?.stable) bits.push(th('recap.party.stable'));
    return line(ctx, { key: p.key, icon: p.falls ? 'heart' : 'shield', label: p.name, main: `<b>${esc(p.name)}</b>${p.player ? ` <span class="rc-who">${esc(p.player)}</span>` : ''}`, sub: join(bits) }, st);
  });
  secs.push(section(ctx, 'party', 'users', th('recap.md.h.party'), party));

  // butin
  const loot = (r.loot || []).map((l) => line(ctx, {
    key: l.key, icon: 'coin', label: l.title,
    main: `<a href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: l.id }))}">${esc(l.title)}</a>`,
    sub: esc(join([l.gp ? t('recap.loot.gp', { n: n(l.gp) }) : '', l.itemCount ? `${t('recap.md.items', { n: l.itemCount })} (${l.items.slice(0, 5).map((i) => (i.qty > 1 ? `${i.name} ×${i.qty}` : i.name)).join(', ')}${l.items.length > 5 ? '…' : ''})` : ''])),
  }, st));
  secs.push(section(ctx, 'loot', 'coin', th('recap.md.h.loot'), loot));

  // XP
  const xpTotal = (shown.xp || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const xp = (r.xp || []).map((x) => line(ctx, { key: x.key, icon: 'star', label: x.name, main: `<b>${esc(x.name)}</b> <span class="rc-who">${th('recap.xp.amount', { n: x.amount })}</span>` }, st));
  secs.push(section(ctx, 'xp', 'star', term('Experience Points', 'points d’expérience'), xp, xpTotal ? `<p class="hint rc-note">${th('recap.md.xpTotal', { n: xpTotal })}</p>` : ''));

  // quêtes
  const qs = (st2) => t(`recap.q.${['open', 'active', 'done', 'abandoned', 'personal'].includes(st2) ? st2 : 'open'}`);
  const quests = (r.quests || []).map((q) => line(ctx, {
    key: q.key, icon: 'quest', label: q.title,
    main: `<a href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: q.id }))}">${esc(q.title)}</a>`,
    sub: esc(q.change === 'new' ? join([t('recap.q.new'), qs(q.status)]) : q.change === 'status' ? t('recap.quest.change', { a: qs(q.before), b: qs(q.status) }) : join([t('recap.q.updated'), qs(q.status)])),
  }, st));
  secs.push(section(ctx, 'quests', 'quest', th('recap.md.h.quests'), quests));

  // citations
  const quotes = (r.quotes || []).map((q) => line(ctx, { key: q.key, icon: 'wkQuote', label: q.text.slice(0, 60), main: `<q class="rc-quote">${esc(q.text)}</q>`, sub: `— ${esc(q.author || t('recap.md.anon'))}` }, st));
  secs.push(section(ctx, 'quotes', 'wkQuote', th('recap.md.h.quotes'), quotes));
  if (secs.some(Boolean)) parts.push(`<div class="rc-secs" data-key="secs">${secs.filter(Boolean).join('')}</div>`);

  const body = parts.filter(Boolean).join('');
  if (recapIsEmpty(r) && r.time?.played == null) return `<div class="card empty" data-key="rc-empty"><p>${th('recap.empty')}</p></div>`;
  return body + (recapIsEmpty(r) ? `<div class="card empty" data-key="rc-empty"><p>${th('recap.empty')}</p></div>` : '');
}

/** En-tête d'un bilan : titre de la soirée, date, état (MJ : publication, écran de table). */
export function recapHead(ctx, r, { gm = false } = {}) {
  const { th, esc, icon } = ctx;
  const s = r.session || {};
  const date = dateOf(ctx, s);
  const pub = r.published;
  const pills = gm
    ? `${pub ? `<span class="pill ok">${icon('check')}${th('recap.state.published')}</span>` : `<span class="pill">${th('recap.state.draft')}</span>`}${pub?.edited ? `<span class="pill">${icon('edit')}${th('recap.state.edited')}</span>` : ''}${r.tv ? `<span class="pill warn">${icon('layout')}${th('recap.state.tv')}</span>` : ''}`
    : pub?.at ? `<span class="small muted">${th('recap.publishedOn', { date: ctx.fmtDate(pub.at, 'long') })}</span>` : '';
  const kicker = s.number != null ? th('recap.chart.sessionN', { n: s.number }) : th('recap.tab.recap');
  return `<header class="rc-head" data-key="rc-head"><span class="rc-headic" aria-hidden="true">${icon('rcLaurel')}</span><div class="rc-headt"><p class="rc-kicker">${kicker}</p><h2 class="rc-title" id="rc-title">${esc(s.title || '')}</h2>${date ? `<p class="small muted">${esc(date)}</p>` : ''}<div class="rc-pills">${pills}</div></div></header>`;
}

/**
 * Gestes du MJ : écran de table, publication, journal, recalcul ; lignes retirées. 4.2 : les mêmes pour chaque joueur
 * d'une campagne tenue par les joueurs, avec leurs textes ; l'écran de table n'y est proposé que s'il en existe un (seul
 * un MJ en crée : pas de lien vers l'écran du MJ).
 */
export function recapGmBar(ctx, r) {
  const { th, esc, icon } = ctx;
  const pub = r.published;
  const busy = !!ctx.ui.rcBusy;
  const nHidden = (r.hidden || []).length;
  const tj = bilanEntreJoueurs(ctx);
  const tvBtn = tj && !r.displays && !r.tv ? '' : `<button type="button" class="btn${r.tv ? ' on' : ''}" data-a="rc-tv" data-on="${r.tv ? '0' : '1'}"${busy ? ' disabled' : ''}>${icon('layout')}<span>${th(r.tv ? 'recap.gm.tvOff' : 'recap.gm.tvOn')}</span></button>`;
  return `<div class="rc-gm" data-key="rc-gm">
    <p class="hint">${th(tj ? (pub ? 'bf.recap.hintPub' : 'bf.recap.hint') : pub ? 'recap.gm.hintPub' : 'recap.gm.hint')}</p>
    ${r.session?.status === 'live' ? `<p class="banner ok rc-live">${icon('campfire')}<span>${th('recap.live')}</span></p>` : ''}
    <div class="row rc-acts">
      <button type="button" class="btn primary" data-a="rc-publish"${busy ? ' disabled' : ''}>${icon('scroll')}<span>${th(pub ? 'recap.gm.republish' : 'recap.gm.publish')}</span></button>
      ${tvBtn}
      ${pub ? `<a class="btn ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: pub.entryId }))}">${icon('book')}<span>${th('recap.gm.openEntry')}</span></a>` : ''}
      <button type="button" class="btn ghost" data-a="rc-refresh">${icon('refresh')}<span>${th('recap.gm.refresh')}</span></button>
    </div>
    ${!r.displays && !tj ? `<p class="hint rc-noscreen">${icon('layout')} ${th('recap.gm.tvNoScreen')} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'ecran-mj' }))}">${th('nav.ecran-mj')}</a></p>` : ''}
    ${pub?.edited ? `<p class="hint">${th('recap.gm.kept')}</p>` : ''}
    ${nHidden ? `<p class="rc-hiddenbar" role="status">${icon('eyeoff')}<span>${th('recap.gm.hiddenN', { n: nHidden })}</span><button type="button" class="btn ghost sm" data-a="rc-showall">${th('recap.gm.showAll')}</button></p>` : ''}
  </div>`;
}

// ------------------------------------------------------------ écran de table
/** Page « Bilan de la soirée » de l'écran de table : grands nombres et distinctions, lisibles à 3 m. */
export function tvRecapHtml(ctx, r) {
  const { th, esc, icon } = ctx;
  if (!r?.session) return '';
  const tiles = tilesOf(r).slice(0, 6);
  const dists = r.distinctions || [];
  const shownD = dists.slice(0, 6);
  const more = dists.length - shownD.length;
  const date = dateOf(ctx, r.session);
  const quote = !shownD.length && r.quotes?.length ? `<blockquote class="rc-tvquote rc-in" style="--i:${tiles.length + 1}"><p>${th('q2.tv.quote', { text: r.quotes[0].text })}</p>${r.quotes[0].author ? `<footer>— ${esc(r.quotes[0].author)}</footer>` : ''}</blockquote>` : '';
  return `<section class="tv-panel rc-tv" aria-labelledby="rc-tv-h" data-key="rc-tv-${esc(r.session.id)}">
    <header class="rc-tvhead rc-in" style="--i:0"><span class="rc-tvic" aria-hidden="true">${icon('rcLaurel')}</span><div><h2 id="rc-tv-h">${th('recap.tab.recap')}</h2><p class="rc-tvtitle">${esc(r.session.title)}</p>${date ? `<p class="tv-muted">${esc(date)}</p>` : ''}</div></header>
    ${tilesHtml(ctx, tiles, { cls: 'rc-tvtiles', i0: 1 })}
    ${shownD.length ? `<ul class="rc-dists rc-tvdists">${shownD.map((d, i) => distCard(ctx, d, tiles.length + 1 + i)).join('')}</ul>` : ''}
    ${more > 0 ? `<p class="tv-muted rc-tvmore">${th('recap.tv.more', { n: more })}</p>` : ''}
    ${quote}
    ${!tiles.length && !shownD.length && !quote ? `<p class="tv-big tv-muted">${th('recap.empty')}</p>` : ''}
  </section>`;
}

// ------------------------------------------------------------ statistiques de la compagnie
/** Tableau des chiffres d'un graphique (vue accessible). */
function figTable(ctx, head, rows) {
  const { esc } = ctx;
  return `<details class="rc-figs"><summary>${ctx.th('recap.chart.table')}</summary><div class="rc-tablewrap"><table class="rc-table"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td class="num">${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}
function figure(ctx, id, title, svg, table) {
  return `<figure class="card rc-fig" data-key="f-${id}"><figcaption class="rc-figcap">${ctx.esc(title)}</figcaption>${svg}${table}</figure>`;
}

/** Page « Statistiques de la compagnie » : tuiles du groupe, graphiques soirée après soirée, détail par joueur. */
export function statsHtml(ctx, s) {
  const { th, t, esc, icon, fmtNum } = ctx;
  const T = s.totals || {};
  if (!T.sessions) return `<div class="card empty" data-key="st-empty"><p>${th('recap.stats.empty')}</p></div>`;
  const avgFmt = (v) => fmtNum(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const tiles = [
    { id: 'sessions', value: T.sessions, kind: 'int' }, { id: 'played', value: T.minutes, kind: 'span' }, { id: 'rolls', value: T.rolls, kind: 'int' },
    ...(T.avg != null ? [{ id: 'avg', value: T.avg, kind: 'avg' }] : []), { id: 'nat20', value: T.nat20, kind: 'int' }, { id: 'nat1', value: T.nat1, kind: 'int' },
    { id: 'dealt', value: T.dealt, kind: 'int' }, { id: 'taken', value: T.taken ?? 0, kind: 'int' }, { id: 'healed', value: T.healed ?? 0, kind: 'int' },
    { id: 'defeated', value: T.defeated, kind: 'int' }, { id: 'gold', value: T.gold, kind: 'gold' }, { id: 'xp', value: T.xp, kind: 'int' },
  ];
  const S = statsSeries(s);
  const sname = (x) => sessionName(x.session, ctx.t);
  const withTitles = (pts, fmt) => pts.map((p) => ({ ...p, title: `${sname(p)} : ${p.value == null ? t('recap.chart.noValue') : fmt(p.value)}` }));
  const int = (v) => fmtNum(v);
  const gp = (v) => fmtNum(v, { maximumFractionDigits: 2 });
  const rowsOf = (pts, fmt) => pts.map((p) => [sname(p), p.value == null ? '—' : fmt(p.value)]);
  const head = [t('recap.chart.session'), ''];
  const charts = [
    figure(ctx, 'rolls', t('recap.chart.rolls'), barChart(withTitles(S.rolls, int), { title: t('recap.chart.rolls'), fmt: int, id: 'rc-c-rolls' }), figTable(ctx, [head[0], t('recap.stats.rolls')], rowsOf(S.rolls, int))),
    S.avg.some((p) => p.value != null) ? figure(ctx, 'avg', t('recap.chart.avg'), lineChart(withTitles(S.avg, avgFmt), { title: t('recap.chart.avg'), fmt: avgFmt, ref: 10.5, refLabel: t('recap.chart.avgRef', { v: avgFmt(10.5) }), id: 'rc-c-avg' }), figTable(ctx, [head[0], t('recap.stats.avg')], rowsOf(S.avg, avgFmt))) : '',
    figure(ctx, 'dealt', t('recap.chart.dealt'), barChart(withTitles(S.dealt, int), { title: t('recap.chart.dealt'), fmt: int, id: 'rc-c-dealt-s' }), figTable(ctx, [head[0], t('recap.tile.dealt')], rowsOf(S.dealt, int))),
    figure(ctx, 'defeated', t('recap.chart.defeated'), barChart(withTitles(S.defeated, int), { title: t('recap.chart.defeated'), fmt: int, id: 'rc-c-def' }), figTable(ctx, [head[0], t('recap.tile.defeated')], rowsOf(S.defeated, int))),
    figure(ctx, 'gold', t('recap.chart.gold'), barChart(withTitles(S.gold, gp), { title: t('recap.chart.gold'), fmt: gp, integer: false, id: 'rc-c-gold' }), figTable(ctx, [head[0], t('recap.tile.gold')], rowsOf(S.gold, gp))),
    figure(ctx, 'minutes', t('recap.chart.minutes'), barChart(withTitles(S.minutes, (v) => fmtSpan(v, ctx.lang)), { title: t('recap.chart.minutes'), fmt: int, id: 'rc-c-min' }), figTable(ctx, [head[0], t('recap.tile.played')], rowsOf(S.minutes, (v) => fmtSpan(v, ctx.lang)))),
  ].filter(Boolean);

  // par joueur
  const players = s.players || [];
  const consent = ctx.prefs?.diceStats === true;
  const cell = (k, v) => `<div class="rc-stat"><dt>${th(k)}</dt><dd class="num">${v}</dd></div>`;
  const cards = players.map((p) => {
    const D = p.dice;
    const stats = [
      D ? cell('recap.stats.rolls', esc(fmtNum(D.rolls))) : '', D && D.avg != null ? cell('recap.stats.avg', esc(avgFmt(D.avg))) : '', D ? cell('recap.tile.nat20', esc(fmtNum(D.nat20))) : '', D ? cell('recap.tile.nat1', esc(fmtNum(D.nat1))) : '',
      D ? cell('recap.stats.dealt', esc(fmtNum(D.dealt))) : '', D?.bigHit ? cell('recap.stats.bigHit', esc(fmtNum(D.bigHit))) : '',
      cell('recap.stats.taken', esc(fmtNum(p.taken))), cell('recap.tile.healed', esc(fmtNum(p.healed || 0))), cell('recap.tile.falls', esc(fmtNum(p.falls))), cell('recap.tile.xp', esc(fmtNum(p.xp))),
    ].join('');
    const share = p.me && ctx.role !== 'guest' ? `<label class="check rc-share"><input type="checkbox" data-a="rc-share-dice"${consent ? ' checked' : ''}><span>${th('recap.stats.share')}<small>${th('recap.stats.shareHint')}</small></span></label>` : '';
    return `<li class="card rc-player" data-key="p-${esc(p.userId)}"><div class="rc-phead"><p class="rc-pname"><b>${esc(p.name)}</b>${p.me ? ` <span class="pill">${th('recap.stats.me')}</span>` : ''}</p><p class="small muted">${esc(join([t('recap.stats.sessions', { n: p.sessions }), p.characters?.length ? t('recap.stats.characters', { list: listOf(p.characters, ctx.lang) }) : '']))}</p></div>
      <dl class="rc-stats">${stats}</dl>${!D ? `<p class="hint">${th('recap.stats.private')}</p>` : p.me && !consent ? `<p class="hint">${th('recap.stats.meOnly')}</p>` : ''}${share}</li>`;
  }).join('');
  const dealtRows = players.filter((p) => p.dice && p.dice.dealt > 0).map((p) => ({ label: p.name, value: p.dice.dealt, title: `${p.name} : ${fmtNum(p.dice.dealt)}` }));
  const dealtChart = dealtRows.length >= 2 ? figure(ctx, 'dealt', t('recap.chart.dealtBy'), hbarChart(dealtRows, { title: t('recap.chart.dealtBy'), fmt: int, id: 'rc-c-dealt' }), figTable(ctx, [t('recap.chart.player'), t('recap.stats.dealt')], dealtRows.map((r) => [r.label, int(r.value)]))) : '';

  return `${tilesHtml(ctx, tiles, { cls: 'rc-sttiles' })}
    <section class="rc-sec" data-key="st-charts" aria-labelledby="rc-stc-h"><h2 class="rc-h" id="rc-stc-h">${icon('rcChart')}<span>${th('recap.stats.charts')}</span></h2><div class="rc-figgrid">${charts.join('')}</div></section>
    <section class="rc-sec" data-key="st-players" aria-labelledby="rc-stp-h"><h2 class="rc-h" id="rc-stp-h">${icon('users')}<span>${th('recap.stats.players')}</span></h2>${dealtChart ? `<div class="rc-figgrid">${dealtChart}</div>` : ''}<ul class="rc-players">${cards}</ul></section>`;
}
