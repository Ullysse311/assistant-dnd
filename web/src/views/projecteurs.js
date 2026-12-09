/* « Équilibre des projecteurs » (3.2, lot 10, MJ8) : qui a eu la lumière ces dernières sessions, par joueur (ordre
   alphabétique, jamais un classement) ; alerte douce quand quelqu'un est resté dans l'ombre deux sessions de suite.
   Réservé au MJ : le serveur répond 403 à tout autre (services/projecteurs.js) et rien n'en est montré aux joueurs.
   Les chiffres viennent du carnet de bord (« a brillé »), du fil, des demandes de jet, des jets lancés et des combats. */
import { esc } from '../core/util.js';
import { head, skel, errBox, gmOnly, isGm, emptyBox } from './_mj.js';
import { spotKey } from './_carnet-bord.js';

const COUNTS = [2, 4, 8];
const countOf = (ctx) => (COUNTS.includes(ctx.ui.spotN) ? ctx.ui.spotN : 4);

function sessionLine(ctx, s, x) {
  const { th } = ctx;
  const name = esc(s.title || '?');
  if (!x.present) return `<li class="spot-s spot-abs" data-key="s-${esc(s.id)}"><span class="t">${name}</span><span class="pill line">${th('spot.absent')}</span></li>`;
  const bits = [
    `<span class="spot-m"><span class="spot-l">${th('spot.c.shine')}</span> <b class="num">${ctx.fmtNum(x.shine)}</b></span>`,
    `<span class="spot-m"><span class="spot-l">${th('spot.c.feed')}</span> <b class="num">${ctx.fmtNum(x.feed)}</b></span>`,
    `<span class="spot-m"><span class="spot-l">${th('spot.c.asked')}</span> <b class="num">${ctx.fmtNum(x.asked)}</b></span>`,
    `<span class="spot-m"><span class="spot-l">${th('spot.c.rolls')}</span> <b class="num">${ctx.fmtNum(x.rolls)}</b></span>`,
    `<span class="spot-m"><span class="spot-l">${th('spot.c.combat')}</span> <b class="num">${th('spot.min', { n: Math.round(x.combatSec / 60) })}</b></span>`,
  ];
  return `<li class="spot-s${x.shadow ? ' spot-shadow' : ''}" data-key="s-${esc(s.id)}">
    <span class="row between wrap spot-sh"><span class="t">${name}</span>${s.status === 'live' ? `<span class="pill line">${th('spot.live')}</span>` : ''}${x.shadow ? `<span class="pill warn">${ctx.icon('mjSpot')}${th('spot.shadow')}</span>` : ''}</span>
    <span class="spot-ms">${bits.join('')}</span></li>`;
}

function playerCard(ctx, d, p) {
  const { th } = ctx;
  const id = esc(p.userId);
  const quests = p.quests.pending ? `${th('spot.questsN', { n: p.quests.pending })}${p.quests.titles.length ? ` : ${p.quests.titles.map(esc).join(', ')}` : ''}` : th('spot.noQuest');
  return `<article class="card spot-p${p.alert ? ' spot-alerted' : ''}" data-key="p-${id}" data-user="${id}" aria-labelledby="sp-${id}">
    <div class="row between wrap"><h3 id="sp-${id}" class="spot-n">${esc(p.name)}</h3><span class="small muted">${th('spot.attended', { n: p.totals.attended })}</span></div>
    ${p.characters.length ? `<p class="small muted spot-c">${p.characters.map(esc).join(', ')}</p>` : ''}
    ${p.alert ? `<p class="small spot-a">${ctx.icon('mjSpot')} ${th('spot.alert', { name: p.name, n: p.streak })}</p>` : ''}
    <ul class="spot-list">${d.sessions.map((s, i) => sessionLine(ctx, s, p.sessions[i])).join('')}</ul>
    <p class="small spot-q">${ctx.icon('quest')} ${quests}</p></article>`;
}

function render(ctx) {
  if (!ctx.campaign) return skel(3);
  if (!isGm(ctx)) return gmOnly(ctx);
  const { th } = ctx;
  const n = countOf(ctx);
  const q = ctx.use(spotKey(ctx, n));
  const top = head(ctx, 'spot.title', 'spot.intro', '', 'mjSpot');
  if (q.loading && !q.data) return top + skel(3);
  if (q.error) return q.error.status === 403 ? gmOnly(ctx) : top + errBox(ctx, q.error);
  const d = q.data;
  const pick = `<div class="seg spot-count" role="radiogroup" aria-label="${th('spot.count')}" data-key="count">${COUNTS.map((k) => `<label><input type="radio" name="spot-n" value="${k}" data-a="spot-n"${k === n ? ' checked' : ''}><span>${th('spot.countN', { n: k })}</span></label>`).join('')}</div>`;
  if (!d.sessions.length) return `${top}${pick}${emptyBox(ctx, 'spot.none')}`;
  if (!d.players.length) return `${top}${pick}<p class="muted">${th('spot.noPlayers')}</p>`;
  const alerts = d.alerts.length
    ? `<div class="banner spot-alerts" data-key="alerts" role="note">${ctx.icon('mjSpot')}<span class="grow">${d.alerts.map((a) => th('spot.alert', { name: a.name, n: a.streak })).join('<br>')}</span></div>`
    : `<p class="small muted spot-ok" data-key="ok">${ctx.icon('check')} ${th('spot.noAlert')}</p>`;
  return `${top}${pick}${alerts}<h2 class="sr" data-key="ph">${th('spot.title')}</h2><div class="spot-grid" data-key="grid">${d.players.map((p) => playerCard(ctx, d, p)).join('')}</div>
    <details class="spot-how" data-key="how"><summary>${th('spot.howH')}</summary><p class="small">${th('spot.how')}</p></details>`;
}

export const lazy = { id: 'projecteurs', scope: 'campaign', title: 'spot.title', navTitle: 'spot.tab', icon: 'mjSpot', nav: true, order: 62, roles: ['gm'], space: 'mj', spaceAfter: 'scenes' };
export default {
  ...lazy,
  render,
  actions: {
    'spot-n': (el, ctx) => ctx.set({ spotN: Number(el.value) || 4 }),
  },
};
