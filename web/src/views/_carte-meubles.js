/* 4.0 (chantier cartes-v4) : le mobilier des plans de lieu vu de dessus, au trait de l'encre de la carte (plus de
   pictogrammes dans des boutons). Un dessin par meuble de shared/plan.js (MOBILIER), dans son repère local : une boîte
   de w × h unités centrée sur l'origine (avant rotation). Deux traits : le contour (plein du sol, trait de l'encre) et
   les détails (trait fin). Dessins originaux. */
const f = (v) => String(Math.round(v * 10) / 10);
const rect = (x, y, w, h) => `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z`;
const rrect = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); return `M${f(x + r)} ${f(y)}h${f(w - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}v${f(h - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}h${f(-(w - 2 * r))}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}v${f(-(h - 2 * r))}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}z`; };
const circ = (x, y, r) => `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`;
const ell = (x, y, rx, ry) => `M${f(x - rx)} ${f(y)}a${f(rx)} ${f(ry)} 0 1 0 ${f(2 * rx)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-2 * rx)} 0z`;
const ln = (x0, y0, x1, y1) => `M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`;

/**
 * Dessin d'un meuble : { c (contour), d (détails), plat (posé au sol : tapis, cercle, escalier) }. W, H : taille de la
 * boîte (unités de carte), S : une case.
 */
export function meuble(t, W, H, S) {
  const p = S * 0.1, x = -W / 2 + p, y = -H / 2 + p, w = W - 2 * p, h = H - 2 * p, r = Math.min(w, h) / 2;
  let c = '', d = '', plat = false;
  switch (t) {
    case 'table': c = rect(x, y, w, h); d = ln(x + w * 0.04, 0, x + w * 0.96, 0) + ln(x + w * 0.04, -h * 0.25, x + w * 0.96, -h * 0.25) + ln(x + w * 0.04, h * 0.25, x + w * 0.96, h * 0.25); break;
    case 'table-ronde': c = circ(0, 0, r); d = circ(0, 0, r * 0.82); break;
    case 'chaise': c = rect(x + w * 0.12, y + h * 0.22, w * 0.76, h * 0.7); d = rect(x + w * 0.08, y + h * 0.04, w * 0.84, h * 0.16); break;
    case 'fauteuil': c = rrect(x + w * 0.05, y + h * 0.05, w * 0.9, h * 0.9, S * 0.08); d = `M${f(x + w * 0.24)} ${f(y + h * 0.95)}V${f(y + h * 0.28)}H${f(x + w * 0.76)}V${f(y + h * 0.95)}`; break;
    case 'tabouret': c = circ(0, 0, r * 0.62); d = circ(0, 0, r * 0.3); break;
    case 'banc': c = rect(x, -h * 0.22, w, h * 0.44); d = ln(x + w * 0.1, 0, x + w * 0.9, 0); break;
    case 'comptoir': c = rect(x, y, w, h); d = ln(x, y + h * 0.3, x + w, y + h * 0.3) + circ(x + w * 0.2, y + h * 0.66, h * 0.1) + circ(x + w * 0.5, y + h * 0.66, h * 0.1) + circ(x + w * 0.62, y + h * 0.66, h * 0.08); break;
    case 'bureau': c = rect(x, y, w, h); d = rect(x + w * 0.62, y + h * 0.2, w * 0.24, h * 0.5) + ln(x + w * 0.1, y + h * 0.8, x + w * 0.5, y + h * 0.8); break;
    case 'tonneau': c = circ(0, 0, r * 0.9); d = circ(0, 0, r * 0.62) + ln(-r * 0.62, 0, r * 0.62, 0) + ln(0, -r * 0.62, 0, r * 0.62); break;
    case 'caisse': c = rect(x + w * 0.06, y + h * 0.06, w * 0.88, h * 0.88); d = ln(x + w * 0.06, y + h * 0.06, x + w * 0.94, y + h * 0.94) + ln(x + w * 0.94, y + h * 0.06, x + w * 0.06, y + h * 0.94) + rect(x + w * 0.16, y + h * 0.16, w * 0.68, h * 0.68); break;
    case 'coffre': c = rect(x + w * 0.04, y + h * 0.18, w * 0.92, h * 0.64); d = ln(x + w * 0.04, y + h * 0.42, x + w * 0.96, y + h * 0.42) + rect(-w * 0.08, y + h * 0.36, w * 0.16, h * 0.16) + ln(x + w * 0.2, y + h * 0.18, x + w * 0.2, y + h * 0.82) + ln(x + w * 0.8, y + h * 0.18, x + w * 0.8, y + h * 0.82); break;
    case 'etagere': case 'bibliotheque': { c = rect(x, y + h * 0.15, w, h * 0.7); const n = Math.max(4, Math.round(w / (S * 0.18))); for (let k = 1; k < n; k++) d += ln(x + (w * k) / n, y + h * 0.15, x + (w * k) / n, y + h * (k % 3 ? 0.7 : 0.55)); break; }
    case 'armoire': c = rect(x, y + h * 0.1, w, h * 0.8); d = ln(0, y + h * 0.1, 0, y + h * 0.9) + circ(-w * 0.06, 0, S * 0.03) + circ(w * 0.06, 0, S * 0.03); break;
    case 'sac': c = `M${f(-r * 0.7)} ${f(r * 0.6)}Q${f(-r * 0.95)} ${f(-r * 0.2)} ${f(-r * 0.3)} ${f(-r * 0.55)}L${f(r * 0.3)} ${f(-r * 0.55)}Q${f(r * 0.95)} ${f(-r * 0.2)} ${f(r * 0.7)} ${f(r * 0.6)}Z`; d = ln(-r * 0.3, -r * 0.42, r * 0.3, -r * 0.42) + circ(0, -r * 0.7, r * 0.12); break;
    case 'lit': c = rect(x, y, w, h); d = rrect(x + w * 0.12, y + h * 0.04, w * 0.76, h * 0.16, S * 0.05) + ln(x, y + h * 0.36, x + w, y + h * 0.36) + ln(x, y + h * 0.36, x + w * 0.5, y + h * 0.44) + ln(x + w * 0.5, y + h * 0.44, x + w, y + h * 0.36); break;
    case 'lits-superposes': c = rect(x, y, w, h); d = rrect(x + w * 0.12, y + h * 0.04, w * 0.76, h * 0.14, S * 0.05) + ln(x, y + h * 0.3, x + w, y + h * 0.3) + ln(x + w * 0.85, y + h * 0.3, x + w * 0.85, y + h) + ln(x + w * 0.85, y + h * 0.55, x + w, y + h * 0.55) + ln(x + w * 0.85, y + h * 0.8, x + w, y + h * 0.8); break;
    case 'baignoire': c = rrect(x, y, w, h, Math.min(w, h) * 0.45); d = rrect(x + w * 0.14, y + h * 0.08, w * 0.72, h * 0.84, Math.min(w, h) * 0.34) + circ(0, y + h * 0.8, S * 0.04); break;
    case 'miroir': c = rect(x, -h * 0.12, w, h * 0.24); d = ln(x + w * 0.2, h * 0.08, x + w * 0.4, -h * 0.08) + ln(x + w * 0.5, h * 0.08, x + w * 0.7, -h * 0.08); break;
    case 'tapis': { plat = true; c = rect(x, y, w, h); d = rect(x + S * 0.12, y + S * 0.12, w - S * 0.24, h - S * 0.24) + ell(0, 0, w * 0.22, h * 0.16); for (let k = 0; k <= 6; k++) { const xx = x + (w * k) / 6; d += ln(xx, y, xx, y - S * 0.08) + ln(xx, y + h, xx, y + h + S * 0.08); } break; }
    case 'cheminee': c = rect(x, y, w, h * 0.7); d = `M${f(x + w * 0.2)} ${f(y + h * 0.7)}V${f(y + h * 0.28)}H${f(x + w * 0.8)}V${f(y + h * 0.7)}` + ln(x + w * 0.3, y + h * 0.5, x + w * 0.7, y + h * 0.4) + ln(x + w * 0.3, y + h * 0.4, x + w * 0.7, y + h * 0.5); break;
    case 'brasero': c = circ(0, 0, r * 0.8); d = circ(0, 0, r * 0.5) + `M0 ${f(-r * 0.38)}q${f(r * 0.25)} ${f(r * 0.3)} 0 ${f(r * 0.62)}q${f(-r * 0.25)} ${f(-r * 0.3)} 0 ${f(-r * 0.62)}`; break;
    case 'feu-de-camp': { plat = true; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; c += circ(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, r * 0.16); } d = ln(-r * 0.45, -r * 0.3, r * 0.45, r * 0.3) + ln(-r * 0.45, r * 0.3, r * 0.45, -r * 0.3) + circ(0, 0, r * 0.14); break; }
    case 'chandelier': c = circ(0, 0, r * 0.45); d = circ(0, -r * 0.22, r * 0.08) + circ(-r * 0.2, r * 0.12, r * 0.08) + circ(r * 0.2, r * 0.12, r * 0.08); break;
    case 'four': c = rrect(x + w * 0.05, y + h * 0.05, w * 0.9, h * 0.9, S * 0.1); d = circ(0, 0, r * 0.42) + ln(-r * 0.3, 0, r * 0.3, 0); break;
    case 'chaudron': c = circ(0, 0, r * 0.75); d = circ(0, 0, r * 0.55) + ln(-r * 0.95, 0, -r * 0.75, 0) + ln(r * 0.75, 0, r * 0.95, 0); break;
    case 'forge': c = rect(x, y, w, h); d = rect(x + w * 0.2, y + h * 0.2, w * 0.6, h * 0.45) + circ(x + w * 0.5, y + h * 0.42, Math.min(w, h) * 0.12) + ln(x + w * 0.1, y + h * 0.85, x + w * 0.9, y + h * 0.85); break;
    case 'enclume': c = `M${f(-w * 0.42)} ${f(-h * 0.18)}H${f(w * 0.3)}Q${f(w * 0.45)} ${f(-h * 0.1)} ${f(w * 0.45)} 0Q${f(w * 0.45)} ${f(h * 0.1)} ${f(w * 0.3)} ${f(h * 0.18)}H${f(-w * 0.42)}Z`; d = ln(-w * 0.1, -h * 0.18, -w * 0.1, h * 0.18); break;
    case 'autel': c = rect(x, y + h * 0.1, w, h * 0.8); d = rect(x + w * 0.08, y + h * 0.25, w * 0.84, h * 0.5) + ln(-w * 0.06, y + h * 0.1, -w * 0.06, y + h * 0.9) + ln(w * 0.06, y + h * 0.1, w * 0.06, y + h * 0.9); break;
    case 'statue': c = rect(x + w * 0.08, y + h * 0.08, w * 0.84, h * 0.84); d = circ(0, -h * 0.12, r * 0.22) + ell(0, h * 0.14, r * 0.4, r * 0.22); break;
    case 'colonne': c = circ(0, 0, r * 0.85); d = circ(0, 0, r * 0.6) + circ(0, 0, r * 0.3); break;
    case 'trone': c = rect(x + w * 0.08, y + h * 0.08, w * 0.84, h * 0.84); d = rect(x + w * 0.08, y + h * 0.08, w * 0.84, h * 0.22) + ln(x + w * 0.26, y + h * 0.3, x + w * 0.26, y + h * 0.92) + ln(x + w * 0.74, y + h * 0.3, x + w * 0.74, y + h * 0.92); break;
    case 'orgue': { c = rect(x, y + h * 0.1, w, h * 0.8); for (let k = 1; k < 9; k++) d += ln(x + (w * k) / 9, y + h * 0.1, x + (w * k) / 9, y + h * (0.35 + (k % 3) * 0.12)); d += ln(x, y + h * 0.7, x + w, y + h * 0.7); break; }
    case 'pupitre': c = `M${f(x + w * 0.1)} ${f(y + h * 0.15)}H${f(x + w * 0.9)}L${f(x + w * 0.8)} ${f(y + h * 0.85)}H${f(x + w * 0.2)}Z`; d = ln(0, y + h * 0.22, 0, y + h * 0.78) + ln(x + w * 0.25, y + h * 0.35, x + w * 0.45, y + h * 0.35) + ln(x + w * 0.55, y + h * 0.35, x + w * 0.75, y + h * 0.35); break;
    case 'cercueil': c = `M${f(-w * 0.28)} ${f(y)}H${f(w * 0.28)}L${f(w * 0.42)} ${f(y + h * 0.28)}L${f(w * 0.24)} ${f(y + h)}H${f(-w * 0.24)}L${f(-w * 0.42)} ${f(y + h * 0.28)}Z`; d = ln(0, y + h * 0.18, 0, y + h * 0.5) + ln(-w * 0.12, y + h * 0.28, w * 0.12, y + h * 0.28); break;
    case 'sarcophage': c = rect(x, y, w, h); d = rrect(x + w * 0.18, y + h * 0.06, w * 0.64, h * 0.88, w * 0.3) + circ(0, y + h * 0.2, w * 0.13); break;
    case 'pierre-tombale': c = `M${f(x + w * 0.15)} ${f(y + h * 0.9)}V${f(y + h * 0.4)}A${f(w * 0.35)} ${f(w * 0.35)} 0 0 1 ${f(x + w * 0.85)} ${f(y + h * 0.4)}V${f(y + h * 0.9)}Z`; d = ln(0, y + h * 0.3, 0, y + h * 0.7) + ln(-w * 0.14, y + h * 0.45, w * 0.14, y + h * 0.45); break;
    case 'cercle-rituel': { plat = true; c = circ(0, 0, r); d = circ(0, 0, r * 0.86); const pt = (k) => [Math.sin((k * 4 * Math.PI) / 5) * r * 0.82, -Math.cos((k * 4 * Math.PI) / 5) * r * 0.82]; for (let k = 0; k < 5; k++) { const [a, b] = pt(k), [cc, dd] = pt(k + 1); d += ln(a, b, cc, dd); } break; }
    case 'escalier': { plat = true; c = rect(x, y, w, h); const n = Math.max(4, Math.round(h / (S * 0.2))); for (let k = 1; k < n; k++) d += ln(x, y + (h * k) / n, x + w, y + (h * k) / n); d += ln(0, y + h * 0.85, 0, y + h * 0.15) + `M${f(-w * 0.15)} ${f(y + h * 0.3)}L0 ${f(y + h * 0.15)}L${f(w * 0.15)} ${f(y + h * 0.3)}`; break; }
    case 'echelle': { plat = true; c = ln(-w * 0.25, y, -w * 0.25, y + h) + ln(w * 0.25, y, w * 0.25, y + h); for (let k = 1; k < 5; k++) d += ln(-w * 0.25, y + (h * k) / 5, w * 0.25, y + (h * k) / 5); break; }
    case 'trappe': { plat = true; c = rect(x + w * 0.08, y + h * 0.08, w * 0.84, h * 0.84); d = ln(x + w * 0.08, y + h * 0.3, x + w * 0.92, y + h * 0.3) + ln(x + w * 0.08, y + h * 0.55, x + w * 0.92, y + h * 0.55) + circ(0, y + h * 0.75, r * 0.12); break; }
    case 'puits': c = circ(0, 0, r * 0.85); d = circ(0, 0, r * 0.55) + ln(-r * 0.95, 0, r * 0.95, 0); break;
    case 'fontaine': c = circ(0, 0, r * 0.95); d = circ(0, 0, r * 0.78) + circ(0, 0, r * 0.22) + circ(0, 0, r * 0.45); break;
    case 'arbre': { let q = ''; for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2, a2 = ((k + 1) / 9) * Math.PI * 2; q += `${k ? '' : `M${f(Math.cos(a) * r * 0.8)} ${f(Math.sin(a) * r * 0.8)}`}Q${f(Math.cos((a + a2) / 2) * r * 1.02)} ${f(Math.sin((a + a2) / 2) * r * 1.02)} ${f(Math.cos(a2) * r * 0.8)} ${f(Math.sin(a2) * r * 0.8)}`; } c = q + 'Z'; d = circ(0, 0, r * 0.12) + ln(0, 0, r * 0.4, -r * 0.3) + ln(0, 0, -r * 0.35, r * 0.25); break; }
    case 'plante': c = circ(0, 0, r * 0.4); d = ln(0, 0, r * 0.7, -r * 0.3) + ln(0, 0, -r * 0.6, -r * 0.45) + ln(0, 0, -r * 0.2, r * 0.7) + ln(0, 0, r * 0.55, r * 0.45); break;
    case 'botte-de-foin': { c = rrect(x + w * 0.05, y + h * 0.15, w * 0.9, h * 0.7, S * 0.06); for (let k = 1; k < 6; k++) d += ln(x + w * 0.1, y + h * (0.15 + 0.7 * k / 6), x + w * 0.9, y + h * (0.15 + 0.7 * k / 6) + h * 0.03); break; }
    case 'etal': { c = rect(x, y, w, h); for (let k = 1; k < 6; k++) d += ln(x + (w * k) / 6, y, x + (w * k) / 6, y + h * 0.45); d += ln(x, y + h * 0.45, x + w, y + h * 0.45); break; }
    case 'cage': { c = rect(x + w * 0.08, y + h * 0.08, w * 0.84, h * 0.84); for (let k = 1; k < 4; k++) d += ln(x + w * 0.08 + (w * 0.84 * k) / 4, y + h * 0.08, x + w * 0.08 + (w * 0.84 * k) / 4, y + h * 0.92) + ln(x + w * 0.08, y + h * 0.08 + (h * 0.84 * k) / 4, x + w * 0.92, y + h * 0.08 + (h * 0.84 * k) / 4); break; }
    case 'mannequin': c = circ(0, 0, r * 0.3); d = ln(-r * 0.8, 0, r * 0.8, 0) + circ(0, 0, r * 0.7); break;
    case 'banniere': c = circ(-w * 0.3, 0, S * 0.08); d = `M${f(-w * 0.3)} 0H${f(w * 0.35)}L${f(w * 0.25)} ${f(h * 0.12)}H${f(-w * 0.3)}`; break;
    case 'piano': c = `M${f(x)} ${f(y)}H${f(x + w * 0.55)}C${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + h * 0.5)} ${f(x + w * 0.8)} ${f(y + h * 0.75)}L${f(x + w * 0.65)} ${f(y + h)}H${f(x)}Z`; d = ln(x + w * 0.1, y, x + w * 0.1, y + h) + ln(x + w * 0.2, y + h * 0.2, x + w * 0.7, y + h * 0.65); break;
    // 4.0 (chantier lieux-chateau) : château et fort
    case 'ratelier': { c = rect(x, y + h * 0.04, w, h * 0.34); const n = Math.max(3, Math.round(w / (S * 0.26))); for (let k = 0; k < n; k++) { const xx = x + (w * (k + 0.5)) / n; d += ln(xx, y + h * 0.38, xx, y + h * 0.96) + `M${f(xx - w * 0.04)} ${f(y + h * 0.5)}L${f(xx)} ${f(y + h * 0.3)}L${f(xx + w * 0.04)} ${f(y + h * 0.5)}`; } break; }
    case 'baliste': c = circ(0, h * 0.12, r * 0.42) + rect(-w * 0.07, y + h * 0.02, w * 0.14, h * 0.9); d = `M${f(x + w * 0.04)} ${f(y + h * 0.36)}Q0 ${f(y - h * 0.06)} ${f(x + w * 0.96)} ${f(y + h * 0.36)}` + ln(x + w * 0.04, y + h * 0.36, 0, y + h * 0.62) + ln(x + w * 0.96, y + h * 0.36, 0, y + h * 0.62) + ln(0, y + h * 0.04, 0, y + h * 0.5); break;
    // herse : les deux rainures de la grille dans les jambages, au bord de la case (la grille est la porte du plan)
    case 'herse': plat = true; c = rect(-W / 2 - S * 0.1, H / 2 - S * 0.09, S * 0.16, S * 0.18) + rect(W / 2 - S * 0.06, H / 2 - S * 0.09, S * 0.16, S * 0.18); break;
    case 'pont-levis': { plat = true; c = rect(x, y, w, h); const n = Math.max(4, Math.round(h / (S * 0.32))); for (let k = 1; k < n; k++) d += ln(x, y + (h * k) / n, x + w, y + (h * k) / n); d += ln(x + w * 0.12, y, x + w * 0.12, y + h * 0.35) + ln(x + w * 0.88, y, x + w * 0.88, y + h * 0.35); break; }
    case 'treuil': c = rect(x + w * 0.16, y + h * 0.2, w * 0.68, h * 0.6) + circ(x + w * 0.1, 0, h * 0.34) + circ(x + w * 0.9, 0, h * 0.34); d = ln(x + w * 0.16, 0, x + w * 0.84, 0) + ln(x + w * 0.1, -h * 0.34, x + w * 0.1, h * 0.34) + ln(x + w * 0.9, -h * 0.34, x + w * 0.9, h * 0.34); break;
    case 'chaines': plat = true; c = circ(-w * 0.2, y + h * 0.2, r * 0.22) + circ(w * 0.2, y + h * 0.2, r * 0.22); d = `M${f(-w * 0.2)} ${f(y + h * 0.4)}Q0 ${f(y + h * 0.95)} ${f(w * 0.2)} ${f(y + h * 0.4)}`; break;
    case 'cible': c = circ(0, 0, r * 0.82); d = circ(0, 0, r * 0.55) + circ(0, 0, r * 0.26); break;
    case 'potager': { plat = true; c = rect(x, y + h * 0.08, w, h * 0.84); const n = Math.max(3, Math.round(w / (S * 0.3))); for (let k = 0; k < n; k++) { const xx = x + (w * (k + 0.5)) / n; d += ln(xx, -h * 0.05, xx - w * 0.05, -h * 0.28) + ln(xx, -h * 0.05, xx + w * 0.05, -h * 0.28) + ln(xx, h * 0.25, xx - w * 0.05, h * 0.02) + ln(xx, h * 0.25, xx + w * 0.05, h * 0.02); } break; }
    default: c = rect(x, y, w, h); d = ln(x, y, x + w, y + h);
  }
  return { c, d, plat };
}
