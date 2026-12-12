/* Date en jeu lisible (2.4 ; 4.0, chantier poids-3 : sortie de views/chronologie.js, chargé à la demande, pour les
   horloges et les rappels datés du noyau de campagne, views/_horloges.js). */
import { describe as calDescribe, DEFAULT as CAL } from '../../../shared/calendar.js';
import { t } from '../core/i18n.js';
import { gameDateParts } from './_wikilib.js';

/** Date en jeu lisible, sans texte figé dans une langue (les noms de mois viennent du calendrier du MJ). */
export function gameDateText(ctx, gd) {
  const cal = ctx.campaign?.settings?.calendar;
  const custom = cal && Array.isArray(cal.months) && cal.months.length;
  const p = gameDateParts(gd, custom ? cal : CAL, calDescribe);
  if (!p) return '';
  const era = custom && cal.era ? ` ${cal.era}` : '';
  if (p.kind === 'text') return p.text;
  if (p.kind === 'festival') return t('wiki.cal.festival', { name: p.name, day: p.day, year: p.year }) + era;
  return t('wiki.cal.date', { day: p.day, month: custom ? p.monthName : t('wiki.cal.month', { n: p.month + 1 }), year: p.year }) + era;
}
