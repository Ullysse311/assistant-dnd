/* « Prêt pour ce soir ? » (2.3, lot « Soirée de jeu », J5) : carte de l'accueil d'un joueur dans les 7 jours avant une
   séance planifiée (séance datée, ou expédition validée où il est inscrit). Chaque ligne mène à l'écran qui règle le
   point. Logique : _pret-logic.js. Fichier « _ » : pas une vue. */
import { readyChecks, nextPlanned, daysUntil } from './_pret-logic.js';
import { fmtWeight } from './_g1-logic.js';
import { notifKey } from './_soiree.js';
import { todayIso } from './_mj.js';

const PLANNED = (ctx) => ctx.path('/entries?type=session&status=planned&limit=20');
const EXPEDITIONS = (ctx) => ctx.path('/entries?type=expedition&limit=100&full=1'); // même clé que l'accueil (_soiree-mode.js)
const ICON = { level: 'star', spells: 'spBook', rest: 'moon', effects: 'spark', carry: 'bag', answers: 'chat' };

/** Libellé et détail d'un point à régler. */
function lineText(ctx, it) {
  const { t } = ctx;
  const cls = (x) => (ctx.lang === 'en' ? x.en : x.fr);
  switch (it.kind || it.id) {
    case 'level': return { title: t('pret.level', { n: it.level }), sub: t('pret.levelSub') };
    case 'spells': return {
      title: t('pret.spells', { cls: cls(it) }),
      sub: [it.prep ? t('pret.spellsPrep', { n: it.prep }) : '', it.cantrips ? t('pret.spellsCantrips', { n: it.cantrips }) : ''].filter(Boolean).join(' · '),
    };
    case 'rest': return {
      title: t('pret.rest'),
      sub: [it.hp ? t('pret.restHp', { cur: it.hp.cur, max: it.hp.max }) : '', it.slots ? t('pret.restSlots', { n: it.slots }) : '', it.hd ? t('pret.restHd', { n: it.hd }) : '',
        it.res ? t('pret.restRes', { n: it.res }) : '', it.exh ? t('pret.restExh', { n: it.exh }) : ''].filter(Boolean).join(' · '),
    };
    case 'effects': return { title: t('pret.effects', { n: it.n }), sub: it.names.map(cls).join(', ') + (it.n > it.names.length ? '…' : '') };
    case 'carry': return { title: t('pret.carry'), sub: `${fmtWeight(it.weight, ctx.lang)} / ${fmtWeight(it.capacity, ctx.lang)}` };
    case 'answers': return { title: t('pret.answers', { n: it.n }), sub: t('pret.answersSub') };
    default: return { title: it.id, sub: '' };
  }
}

/** Titre de la carte selon le jour de la séance. */
function titleOf(ctx, next, today) {
  const n = daysUntil(next.date, today);
  if (n === 0) return ctx.t('pret.title0');
  if (n === 1) return ctx.t('pret.title1');
  return ctx.t('pret.titleN', { when: ctx.fmtDate(`${next.date}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long' }) || next.date });
}

/** La carte, ou '' (pas de séance planifiée dans les 7 jours, pas de personnage, MJ, invité, soirée en cours). */
export function readyCardHtml(ctx, m) {
  if (ctx.role !== 'player' || !m || m.moment === 'live') return '';
  const c = ctx.character;
  if (!c?.sheet || !(c.mine || c.access === 'owner')) return '';
  const today = todayIso();
  const next = nextPlanned({
    sessions: ctx.use(PLANNED(ctx)).data?.items || [],
    expeditions: ctx.use(EXPEDITIONS(ctx)).data?.items || [],
    userId: ctx.me?.id, today,
  });
  if (!next) return '';
  const { th, esc, icon } = ctx;
  const answers = (ctx.use(notifKey(ctx.cid)).data?.items || []).filter((n) => n.kind === 'gm_answer' && !n.readAt).length;
  const items = readyChecks(c.sheet, { answers });
  const vars = { name: c.name, title: next.title, at: next.time ? ctx.t('pret.at', { t: next.time }) : '' };
  const body = items.length
    ? `<p class="small muted">${th('pret.intro', vars)}</p><ul class="list pret-list">${items.map((it) => {
      const x = lineText(ctx, it);
      const href = ctx.href({ cid: ctx.cid, view: it.view, id: it.view === 'fiche' ? c.id : null });
      return `<li data-key="pr-${esc(it.id)}"><a class="li-link" href="${esc(href)}"><span class="t">${icon(ICON[it.kind || it.id] || 'check')} ${esc(x.title)}</span>${x.sub ? `<span class="s">${esc(x.sub)}</span>` : ''}</a></li>`;
    }).join('')}</ul>`
    : `<p class="pret-ok">${icon('check')} <span>${th('pret.allGood', vars)}</span></p>`;
  return `<section class="card sv-card pret-card${items.length ? '' : ' ok'}" data-key="pret" aria-labelledby="pret-h"><div class="card-h"><h2 id="pret-h">${icon('spCompass')}<span>${esc(titleOf(ctx, next, today))}</span></h2></div>${body}</section>`;
}
