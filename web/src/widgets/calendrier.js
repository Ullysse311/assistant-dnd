/* Module « Calendrier » (id calendrier) : la date en jeu de la campagne et la prochaine fête ; le MJ avance d'un jour. */
import { calendarHtml, advanceDays, setDate } from '../views/voyage.js';

export default {
  id: 'calendrier',
  title: 'soiree.w.cal.title',
  desc: 'soiree.w.cal.desc',
  icon: 'calendar',
  sizes: ['s', 'm'],
  size: 's',
  render(ctx) {
    const open = `<a class="btn ghost sm" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'voyage' }))}">${ctx.icon('right')}<span>${ctx.th('soiree.w.open')}</span></a>`;
    return { body: calendarHtml(ctx, { compact: true }), tools: open };
  },
  actions: {
    'cal-add': (el, ctx) => advanceDays(ctx, Number(el.dataset.n) || 0),
    'cal-set': (el, ctx) => setDate(ctx),
  },
};
