/* Rétrospective « La saison » (3.2, lot 9, chantier souvenirs-saison, VP14). Adresses : #/c/<cid>/saison (toute la
   campagne), #/c/<cid>/saison/<année>. Chacun l'ouvre pour lui-même (lien « La saison » du bilan) ; le MJ peut aussi
   l'annoncer à la table (une notification, d'un geste). Agrégats calculés par le serveur avec les droits du lecteur
   (services/saison.js) ; ici, les mêmes cartes en grille (version fixe, lisible) et en récit plein écran (une carte à la
   fois : flèches, balayage, Échap ; transition < 0,6 s, aucune en animations réduites). Chaque carte qui s'y prête a sa
   carte souvenir (VP15, core/souvenirs/, chargée au geste) : rien ne se télécharge ni ne se partage tout seul. */
import { cartesSaison, carteVoisine, dureeTransition, anneesDe } from './_saison-logic.js';
import { fmtSpan } from '../../../shared/recap.js';
import { motionLevel } from '../core/theme.js';
import { usesFeet } from '../core/units.js';
import { P } from '../core/icons.js';

// icônes des onglets du bilan (mêmes tracés que views/_bilan.js, qui n'est pas chargé ici)
Object.assign(P, {
  rcLaurel: P.rcLaurel || 'M12 21v-5M8.5 4.5C5.8 7 5.3 11.6 8 15.5M15.5 4.5c2.7 2.5 3.2 7.1.5 11M5.4 8.6c1.4 0 2.6.8 3.1 2M18.6 8.6c-1.4 0-2.6.8-3.1 2M5.6 13.4c1.3-.4 2.7 0 3.6 1.1M18.4 13.4c-1.3-.4-2.7 0-3.6 1.1M8 18.5c1.2-1.4 2.5-2.2 4-2.5 1.5.3 2.8 1.1 4 2.5',
  rcChart: P.rcChart || 'M4 20h16M7 16.5V12M12 16.5V6M17 16.5V9',
});

const seasonKey = (ctx, year) => ctx.path(`/season${year ? `?year=${encodeURIComponent(year)}` : ''}`);
const yearOf = (ctx) => (/^\d{4}$/.test(String(ctx.route.id || '')) ? Number(ctx.route.id) : null);
const isGm = (ctx) => ctx.role === 'gm';

function cartes(ctx, s) {
  return cartesSaison(s, {
    t: ctx.t,
    fmtNum: (n) => ctx.fmtNum(n),
    fmtSpan: (m) => fmtSpan(m, ctx.lang),
    dist: (mi, km) => (usesFeet(ctx.lang) ? ctx.t('ss.travel.miles', { n: ctx.fmtNum(mi) }) : ctx.t('ss.travel.km', { n: ctx.fmtNum(km) })),
  });
}

function carteHtml(ctx, c, i, { recit = false } = {}) {
  const { esc, th, icon } = ctx;
  const title = c.href ? `<a href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: c.href }))}">${esc(c.title)}</a>` : esc(c.title);
  return `<article class="ss-carte card${c.me ? ' ss-moi' : ''}" data-key="ss-${esc(c.id)}" data-ss-id="${esc(c.id)}" data-i="${i}" aria-labelledby="ss-h-${esc(c.id)}${recit ? '-r' : ''}"${recit ? ' role="group" aria-roledescription="carte"' : ''}>
    <p class="ss-k c-sc">${esc(c.kicker)}</p>
    <h2 class="ss-t" id="ss-h-${esc(c.id)}${recit ? '-r' : ''}">${title}</h2>
    ${c.big !== '' && c.big != null ? `<p class="ss-big c-grave" aria-hidden="true">${esc(c.big)}</p>` : ''}
    ${c.sub ? `<p class="ss-sub">${esc(c.sub)}</p>` : ''}
    ${c.lines?.length ? `<ul class="ss-lines">${c.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    ${c.souvenir ? `<button type="button" class="btn sm ss-souv" data-a="ss-souvenir" data-ss="${esc(c.id)}">${icon('spark')}<span>${th('ss.card.make')}</span></button>` : ''}
  </article>`;
}

// ------------------------------------------------------------ récit plein écran
let recit = null; // { el, i, list, onKey }
function fermerRecit() {
  if (!recit) return;
  const { el, onKey, retour } = recit;
  recit = null;
  document.removeEventListener('keydown', onKey, true);
  el.remove();
  document.documentElement.classList.remove('ss-recit-ouvert');
  try { retour?.focus?.({ preventScroll: true }); } catch (e) { /* élément parti */ }
}
function montrer(ctx, i, sens = 1) {
  if (!recit) return;
  const n = recit.list.length;
  recit.i = Math.max(0, Math.min(n - 1, i));
  const c = recit.list[recit.i];
  const scene = recit.el.querySelector('.ss-scene');
  scene.innerHTML = carteHtml(ctx, c, recit.i, { recit: true });
  recit.el.querySelector('.ss-prog').innerHTML = recit.list.map((x, k) => `<span class="ss-pt${k === recit.i ? ' on' : ''}${k < recit.i ? ' vu' : ''}"></span>`).join('');
  recit.el.querySelector('[data-ss-prev]').disabled = recit.i === 0;
  const next = recit.el.querySelector('[data-ss-next]');
  next.querySelector('span').textContent = ctx.t(recit.i === n - 1 ? 'ss.recit.close' : 'ss.recit.next');
  recit.el.querySelector('.ss-pos').textContent = ctx.t('ss.recit.pos', { i: recit.i + 1, n });
  const ms = dureeTransition(motionLevel());
  const art = scene.firstElementChild;
  if (ms && art?.animate) art.animate([{ opacity: 0, transform: `translateX(${sens * 36}px) scale(.97)` }, { opacity: 1, transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.7,.2,1)' });
  ctx.announce([c.kicker, c.title, c.big, c.sub].filter(Boolean).join(' · '));
}
function ouvrirRecit(ctx, list, depart = 0) {
  fermerRecit();
  const el = document.createElement('div');
  el.className = 'ss-recit';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', ctx.t('ss.recit.label'));
  el.innerHTML = `<div class="ss-recit-in"><div class="ss-prog" aria-hidden="true"></div><p class="ss-pos sr" aria-live="polite"></p><div class="ss-scene"></div>
    <div class="ss-nav"><button type="button" class="btn" data-ss-prev>${ctx.icon('right', 'ss-flip')}<span>${ctx.th('ss.recit.prev')}</span></button><button type="button" class="btn primary" data-ss-next><span>${ctx.th('ss.recit.next')}</span>${ctx.icon('right')}</button></div>
    <button type="button" class="iconbtn ss-x" data-ss-close aria-label="${ctx.th('ss.recit.close')}">${ctx.icon('x')}</button></div>`;
  const retour = document.activeElement;
  const onKey = (e) => {
    if (!recit) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermerRecit(); } else if (e.key === 'ArrowRight') { e.preventDefault(); montrer(ctx, carteVoisine(recit.i, 1, recit.list.length), 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); montrer(ctx, carteVoisine(recit.i, -1, recit.list.length), -1); }
  };
  el.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || !recit) return;
    if (t.closest('[data-ss-close]')) fermerRecit();
    else if (t.closest('[data-ss-prev]')) montrer(ctx, carteVoisine(recit.i, -1, recit.list.length), -1);
    else if (t.closest('[data-ss-next]')) { if (recit.i >= recit.list.length - 1) fermerRecit(); else montrer(ctx, carteVoisine(recit.i, 1, recit.list.length), 1); } else if (t.closest('[data-a="ss-souvenir"]')) souvenir(ctx, t.closest('[data-a="ss-souvenir"]').dataset.ss);
  });
  // balayage au doigt (pointeur) : gauche = suivante, droite = précédente
  let x0 = null;
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') x0 = e.clientX; });
  el.addEventListener('pointerup', (e) => { if (x0 == null || !recit) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 60) montrer(ctx, carteVoisine(recit.i, dx < 0 ? 1 : -1, recit.list.length), dx < 0 ? 1 : -1); });
  document.body.appendChild(el);
  document.documentElement.classList.add('ss-recit-ouvert');
  document.addEventListener('keydown', onKey, true);
  recit = { el, i: 0, list, onKey, retour };
  montrer(ctx, depart);
  setTimeout(() => el.querySelector('[data-ss-next]')?.focus({ preventScroll: true }), 40);
}

async function souvenir(ctx, id) {
  const s = ctx.store.get(seasonKey(ctx, yearOf(ctx)));
  const c = cartes(ctx, s).find((x) => x.id === id);
  if (!c?.souvenir) return;
  try {
    const m = await import('../core/souvenirs/index.js');
    await m.ouvrirSouvenir(c.souvenir.kind, { ...c.souvenir.data, key: `${ctx.cid}|${id}` });
  } catch (e) { ctx.toast(ctx.t('ss.card.fail'), { type: 'error' }); }
}

export const lazy = { id: 'saison', scope: 'campaign', title: 'ss.title', icon: 'star', nav: false };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const year = yearOf(ctx);
    const q = ctx.use(seasonKey(ctx, year));
    const head = `<header class="view-h" data-key="head"><div><h1>${th('ss.title')}</h1><p>${th('ss.intro')}</p></div></header>
      <nav class="ss-tabs" aria-label="${th('recap.tabs')}" data-key="tabs"><a class="chip" href="${esc(ctx.href({ cid: ctx.cid, view: 'bilan' }))}">${icon('rcLaurel')}<span>${th('recap.tab.recapShort')}</span></a><a class="chip" href="${esc(ctx.href({ cid: ctx.cid, view: 'bilan', id: 'stats' }))}">${icon('rcChart')}<span>${th('recap.tab.statsShort')}</span></a><a class="chip on" aria-current="page" href="${esc(ctx.href({ cid: ctx.cid, view: 'saison' }))}">${icon('star')}<span>${th('ss.tab')}</span></a></nav>`;
    if (q.loading && !q.data) return `${head}<div class="card" aria-busy="true"><span class="skel"></span><span class="skel"></span></div>`;
    if (q.error) return `${head}<div class="banner bad" role="alert">${icon('x')}<p class="grow">${esc(q.error.message || ctx.t('api.err.error'))}</p></div>`;
    const s = q.data;
    const list = cartes(ctx, s);
    const years = anneesDe(s);
    const pick = years.length ? `<div class="chips ss-years" role="group" aria-label="${th('ss.years')}" data-key="years"><a class="chip${year ? '' : ' on'}" href="${esc(ctx.href({ cid: ctx.cid, view: 'saison' }))}"${year ? '' : ' aria-current="true"'}>${th('ss.allYears')}</a>${years.map((y) => `<a class="chip${y === year ? ' on' : ''}" href="${esc(ctx.href({ cid: ctx.cid, view: 'saison', id: String(y) }))}"${y === year ? ' aria-current="true"' : ''}>${y}</a>`).join('')}</div>` : '';
    const acts = `<div class="row wrap ss-acts" data-key="acts"><button type="button" class="btn primary" data-a="ss-recit">${icon('spark')}<span>${th('ss.recit.open')}</span></button>${isGm(ctx) ? `<button type="button" class="btn" data-a="ss-announce">${icon('megaphone')}<span>${th('ss.announce')}</span></button>` : ''}</div>`;
    const empty = !s.sessions?.count ? `<p class="banner" data-key="ss-empty">${icon('calendar')}<span>${th('ss.empty')}</span></p>` : '';
    return `${head}${pick}${acts}${empty}<section class="ss-grille" aria-label="${th('ss.cards')}" data-key="grille">${list.map((c, i) => carteHtml(ctx, c, i)).join('')}</section>
      <p class="hint" data-key="hint">${th('ss.privacy')}</p>`;
  },
  onLeave() { fermerRecit(); },
  actions: {
    'ss-recit': (el, ctx) => {
      const s = ctx.store.get(seasonKey(ctx, yearOf(ctx)));
      if (s) ouvrirRecit(ctx, cartes(ctx, s));
    },
    'ss-souvenir': (el, ctx) => souvenir(ctx, el.dataset.ss),
    'ss-announce': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('ss.announceConfirm'), { ok: ctx.t('ss.announce'), careful: true }))) return;
      try {
        await ctx.api.post(ctx.path('/season/announce'), { year: yearOf(ctx) }, { queue: false });
        ctx.toast(ctx.t('ss.announced'), { type: 'ok' });
      } catch (e) { ctx.toast(e.message, { type: 'bad' }); }
    },
  },
};
