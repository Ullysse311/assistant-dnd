/* Succès du groupe : calculés par le serveur à partir de ce qui est public (GET …/achievements), avec progression.
   3.1 (VP39) : lien vers la vitrine (cadres, auras, titres et signatures que ces succès débloquent, views/vitrine.js). */
import { head, skel, errBox, emptyBox, ACH_ICONS } from './_mj.js';
import { esc } from '../core/util.js';

export const achKey = (ctx) => ctx.path('/achievements');
export function achCard(ctx, a, { small = false } = {}) {
  const { th, icon } = ctx;
  const p = a.progress && a.progress.max ? Math.max(0, Math.min(100, Math.round((100 * a.progress.value) / a.progress.max))) : a.earned ? 100 : 0;
  return `<li class="mj-ach${a.earned ? ' earned' : ''}${small ? ' small' : ''}" data-key="a-${esc(a.id)}"><span class="mj-ach-ic" aria-hidden="true">${icon(ACH_ICONS[a.icon] || 'star')}</span>
    <div class="grow"><b>${esc(a.title)}</b>${a.detail && !small ? `<div class="small muted">${esc(a.detail)}</div>` : ''}
      ${a.earned ? `<div class="small ok">${icon('check')} ${th('mj.ach.earned')}${a.earnedAt ? ` · ${esc(ctx.fmtDate(a.earnedAt, 'medium'))}` : ''}</div>`
        : a.progress ? `<div class="bar" role="progressbar" aria-label="${esc(a.title)}" aria-valuemin="0" aria-valuemax="${a.progress.max}" aria-valuenow="${a.progress.value}"><i style="width:${p}%"></i></div><div class="xsmall muted num">${ctx.fmtNum(a.progress.value)} / ${ctx.fmtNum(a.progress.max)}</div>` : `<div class="small muted">${th('mj.ach.locked')}</div>`}</div></li>`;
}

export const lazy = { id: 'succes', title: 'nav.succes', icon: 'mjTrophy', nav: true, order: 74 };
export default {
  ...lazy,
  render(ctx) {
    const q = ctx.use(achKey(ctx));
    if (q.loading) return `${head(ctx, 'nav.succes', 'mj.ach.intro')}${skel(3)}`;
    if (q.error) return `${head(ctx, 'nav.succes', 'mj.ach.intro')}${errBox(ctx, q.error)}`;
    const items = q.data?.items || [];
    if (!items.length) return `${head(ctx, 'nav.succes', 'mj.ach.intro')}${emptyBox(ctx, 'mj.ach.empty')}`;
    const earned = items.filter((a) => a.earned);
    // la prochaine étape de chaque série (le premier non obtenu), puis le reste
    const next = items.filter((a) => !a.earned).sort((a, b) => ((b.progress?.value || 0) / (b.progress?.max || 1)) - ((a.progress?.value || 0) / (a.progress?.max || 1)));
    return `${head(ctx, 'nav.succes', 'mj.ach.intro')}
      <p class="banner" data-key="sum">${ctx.icon('mjTrophy')}<span>${ctx.th('mj.ach.summary', { n: earned.length, total: items.length })}</span></p>
      <p class="row wrap" data-key="vitrine"><a class="btn" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'vitrine' }))}">${ctx.icon('star')}<span>${ctx.th('hp.vit.open')}</span></a><span class="hint">${ctx.th('hp.vit.openHint')}</span></p>
      ${earned.length ? `<section class="card" data-key="earned" aria-labelledby="ach-e"><h2 id="ach-e" class="mj-h3">${ctx.th('mj.ach.earnedH')}</h2><ul class="mj-achs">${earned.map((a) => achCard(ctx, a)).join('')}</ul></section>` : ''}
      <section class="card" data-key="next" aria-labelledby="ach-n"><h2 id="ach-n" class="mj-h3">${ctx.th('mj.ach.nextH')}</h2><ul class="mj-achs">${next.map((a) => achCard(ctx, a)).join('')}</ul></section>`;
  },
};
