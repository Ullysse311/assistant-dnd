// Calendrier en jeu (v3), configurable par le MJ (noms des mois, jours, fêtes). Aucun calendrier propriétaire imposé.
export const DEFAULT = {
  name: 'Calendrier de la Guilde',
  weekdays: ['Premier-jour', 'Deuxième-jour', 'Troisième-jour', 'Quatrième-jour', 'Cinquième-jour', 'Sixième-jour', 'Septième-jour', 'Huitième-jour', 'Neuvième-jour', 'Dixième-jour'],
  months: Array.from({ length: 12 }, (_, i) => ({ name: `Mois ${i + 1}`, days: 30 })),
  festivals: [], // [{ name, afterMonth: index, days: 1 }] : jours hors mois, après le mois indiqué
  era: '',
};

function layout(cal) {
  const parts = [];
  cal.months.forEach((m, i) => {
    parts.push({ kind: 'month', index: i, name: m.name, days: Math.max(1, Number(m.days) || 30) });
    for (const f of cal.festivals || []) if (Number(f.afterMonth) === i) parts.push({ kind: 'festival', name: f.name, days: Math.max(1, Number(f.days) || 1) });
  });
  return parts;
}
export function yearLength(cal = DEFAULT) { return layout(cal).reduce((s, p) => s + p.days, 0); }

/** Date en jeu { year, dayOfYear (1..n) } → description lisible. */
export function describe(date, cal = DEFAULT) {
  let d = Math.max(1, Number(date.dayOfYear) || 1);
  for (const p of layout(cal)) {
    if (d <= p.days) return p.kind === 'month' ? { year: date.year, month: p.index, monthName: p.name, day: d, festival: null } : { year: date.year, month: null, monthName: null, day: d, festival: p.name };
    d -= p.days;
  }
  return { year: date.year, month: 0, monthName: cal.months[0].name, day: 1, festival: null };
}
export function format(date, cal = DEFAULT, lang = 'fr') {
  const x = describe(date, cal);
  const era = cal.era ? ` ${cal.era}` : '';
  const yr = lang === 'en' ? `year ${x.year}` : `an ${x.year}`;
  if (x.festival) return `${x.festival}${x.day > 1 ? (lang === 'en' ? ` (day ${x.day})` : ` (jour ${x.day})`) : ''}, ${yr}${era}`;
  return lang === 'en' ? `${x.monthName} ${x.day}, ${yr}${era}` : `${x.day} ${x.monthName}, ${yr}${era}`;
}
/** Ajoute (ou retire) des jours. */
export function addDays(date, n, cal = DEFAULT) {
  const len = yearLength(cal);
  let year = Number(date.year) || 1;
  let doy = (Number(date.dayOfYear) || 1) + Math.trunc(Number(n) || 0);
  while (doy > len) { doy -= len; year++; }
  while (doy < 1) { doy += len; year--; }
  return { year, dayOfYear: doy };
}
/** Construit { year, dayOfYear } depuis un mois et un jour. */
export function fromMonthDay(year, monthIndex, day, cal = DEFAULT) {
  let doy = 0;
  for (const p of layout(cal)) {
    if (p.kind === 'month' && p.index === monthIndex) return { year, dayOfYear: doy + Math.min(Math.max(1, day), p.days) };
    doy += p.days;
  }
  return { year, dayOfYear: 1 };
}
export function weekday(date, cal = DEFAULT) {
  const w = cal.weekdays?.length || 7;
  const abs = (Number(date.year) || 1) * yearLength(cal) + (Number(date.dayOfYear) || 1);
  return cal.weekdays?.[((abs % w) + w) % w] || '';
}
