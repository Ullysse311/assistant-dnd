// Voyages (v3) : jours de route, rations et eau, selon les règles de voyage du SRD 5.2.1 (Travel Pace, Extended Travel, Malnutrition, Dehydration).
export const PACES = {
  fast: { milesPerHour: 4, milesPerDay: 30, fr: 'Rapide', en: 'Fast', effect: { fr: 'Désavantage en Perception, Survie et Discrétion', en: 'Disadvantage on Perception, Survival and Stealth' } },
  normal: { milesPerHour: 3, milesPerDay: 24, fr: 'Normal', en: 'Normal', effect: { fr: 'Désavantage en Discrétion', en: 'Disadvantage on Stealth' } },
  slow: { milesPerHour: 2, milesPerDay: 18, fr: 'Lent', en: 'Slow', effect: { fr: 'Avantage en Perception et Survie', en: 'Advantage on Perception and Survival' } },
};
const FOOD_LB = { tiny: 0.25, small: 1, medium: 1, large: 4, huge: 16, gargantuan: 64 };
const WATER_GAL = { tiny: 0.25, small: 1, medium: 1, large: 4, huge: 16, gargantuan: 64 };

/**
 * Plan de voyage.
 * @param {{ miles:number, pace?:'fast'|'normal'|'slow', hoursPerDay?:number, travelers?: {size?:string}[], mounts?: {size?:string}[] }} p
 */
export function plan({ miles, pace = 'normal', hoursPerDay = 8, travelers = [{}], mounts = [] }) {
  const P = PACES[pace] || PACES.normal;
  const h = Math.max(1, Math.min(24, Number(hoursPerDay) || 8));
  // SRD 5.2.1 p. 12 (Travel Pace) : une journée de 8 h = la colonne « Day » (30, 24, 18 miles) ; au-delà, marche forcée à
  // la vitesse horaire ; en deçà, la part de la journée (audit A11 : l'ancien calcul donnait 32 et 16 miles)
  const perDay = h >= 8 ? P.milesPerDay + P.milesPerHour * (h - 8) : Math.round(P.milesPerDay * h / 8 * 10) / 10;
  const dist = Math.max(0, Number(miles) || 0);
  const days = dist ? Math.ceil(dist / perDay) : 0;
  const all = [...travelers, ...mounts];
  const foodLbPerDay = all.reduce((s, t) => s + (FOOD_LB[String(t.size || 'medium').toLowerCase()] ?? 1), 0);
  const waterGalPerDay = all.reduce((s, t) => s + (WATER_GAL[String(t.size || 'medium').toLowerCase()] ?? 1), 0);
  const extraHours = Math.max(0, h - 8);
  return {
    pace, milesPerDay: perDay, days, lastDayMiles: dist ? dist - perDay * (days - 1) : 0,
    rations: travelers.length * days, // 1 ration = la nourriture d'une journée pour une créature Petite ou Moyenne
    foodLb: foodLbPerDay * days, waterGal: waterGalPerDay * days,
    effect: P.effect,
    // marche forcée : jet de Con DD 10 + 1 par heure au-delà de 8, à la fin de chaque heure supplémentaire
    forcedMarch: extraHours ? Array.from({ length: extraHours }, (_, i) => ({ hour: 9 + i, dc: 11 + i })) : [],
  };
}
