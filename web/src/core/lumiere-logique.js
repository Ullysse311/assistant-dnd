/* Lumière du monde (3.1, lot 6, VP12) : logique pure du client (aucun DOM), testée sous Node (test/web/lumiere.test.js).
   - valeursTeintees : valeurs teintées des fonds posées sur <body> par core/lumiere.js ;
   - styleFixe : calque fixe de la météo (animations réduites, appareil lent, fond animé coupé). */
export const TOKENS = ['bg', 'surface', 'surface2'];
/**
 * Valeurs teintées des fonds (mélange à clarté égale : la clarté OKLCH ne bouge pas). get(nom) lit la valeur calculée
 * d'un jeton sur <html> ; t : TEINTES[phase] de shared/lumiere.js. Pur (testé dans test/web/lumiere.test.js).
 * @param {(nom: string) => string} get @param {{ h: number, c: number, force: number }} t @param {boolean} nuit
 */
export function valeursTeintees(get, t, nuit) {
  if (!t || !(t.force > 0)) return null;
  const pc = Math.round(t.force * 100);
  const mix = (c) => `color-mix(in oklch, ${c} ${100 - pc}%, oklch(from ${c} l ${t.c} ${t.h}))`;
  const out = {};
  for (const k of TOKENS) { const v = get(nuit ? `--n-${k}` : `--${k}`); if (v) out[`--${k}`] = mix(v); }
  const tex = get(nuit ? '--n-texture' : '--texture');
  const bg = get(nuit ? '--n-bg' : '--bg');
  if (tex && bg) out['--texture'] = `linear-gradient(oklch(from ${bg} l ${t.c} ${t.h} / ${pc}%), oklch(from ${bg} l ${t.c} ${t.h} / ${pc}%)), ${tex}`;
  return out;
}

/**
 * Version fixe de la météo : un calque immobile derrière le contenu (#fv-fixe, sous la matière du fond de page jamais au-
 * dessus d'une carte), dessiné par des dégradés : fines hachures de pluie, points de neige, voile de brume. Pur.
 * @param {{ genre: string, force: number, vent?: number }} effet
 */
export function styleFixe(effet) {
  const f = Math.min(0.9, Math.max(0.2, Number(effet.force) || 0.35));
  const pc = (k) => `${Math.round(f * k)}%`; // part d'encre : quelques pour cent
  const encre = (k) => `color-mix(in oklch, var(--ink) ${pc(k)}, transparent)`;
  if (effet.genre === 'brume') return `background:linear-gradient(to top, ${encre(14)}, transparent 70%)`;
  if (effet.genre === 'neige') return `background-image:radial-gradient(circle at 30% 40%, ${encre(22)} 0 1.6px, transparent 2px),radial-gradient(circle at 70% 80%, ${encre(16)} 0 1.2px, transparent 1.6px);background-size:46px 52px, 31px 37px`;
  // pluie, orage, neige fondue : fines hachures inclinées par le vent
  const pente = Math.round(100 + (Number(effet.vent) || 0) * 30);
  return `background-image:repeating-linear-gradient(${pente}deg, ${encre(12)} 0 1px, transparent 1px 22px);background-size:60px 140px`;
}
