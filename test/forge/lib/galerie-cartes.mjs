// Banc visuel (4.0, chantier banc-visuel) : données des cartes de la galerie, produites par les VRAIS générateurs du
// Grimoire (shared/mapgen.js : donjon, grotte, région, chacun en cases carrées et en hexagones, monde, village et ville)
// pour chaque graine, plus un plan de lieu (shared/plan.js : murs fins, portes de chaque sorte, fenêtres, sols, mobilier, lumières) posé sur les
// salles d'un donjon généré. Utilisé par test/forge/lib/galerie_cartes.py (partie « galerie » de QA9) :
//   node test/forge/lib/galerie-cartes.mjs --graines=a,b,c   → JSON { cartes: [{ cle, titre, genre, graine, data }], atlas }
// Aucun appel réseau ; rien de ceci n'est livré.
import { pathToFileURL } from 'node:url';
import { generate, modelToData, rng } from '../../../shared/mapgen.js';
import { emptyPlan, hIndex, vIndex, MOBILIER, EDGE, solCode } from '../../../shared/plan.js';

/** Générateurs de la galerie : [clé, paramètres de generate(), titre]. Taille « s » : la carte entière tient à l'écran. */
export const GENERATEURS = [
  ['donjon', { type: 'dungeon', grid: 'square', cols: 40, rows: 30 }, 'Donjon (cases carrées)'],
  ['donjon-hex', { type: 'dungeon', grid: 'hex', cols: 40, rows: 30 }, 'Donjon (hexagones)'],
  ['grotte', { type: 'cave', grid: 'square', cols: 48, rows: 36 }, 'Grotte (cases carrées)'],
  ['grotte-hex', { type: 'cave', grid: 'hex', cols: 48, rows: 36 }, 'Grotte (hexagones)'],
  ['region', { type: 'hex', grid: 'hex', cols: 24, rows: 18 }, 'Région (hexagones)'],
  ['region-carre', { type: 'hex', grid: 'square', cols: 24, rows: 18 }, 'Région (cases carrées)'],
  // 4.0 (cartes-v4-2) : carte du monde (continents, mers, chaînes de montagnes, villes rares)
  ['monde', { type: 'world', grid: 'hex', cols: 40, rows: 28 }, 'Monde (hexagones)'],
  // 4.0 (lieux-ville) : villes et villages (la taille donne les dimensions ; cases carrées de 3 m)
  ['village', { type: 'town', taille: 'village' }, 'Village'],
  ['ville', { type: 'town', taille: 'ville' }, 'Ville murée'],
];

const SOLS = ['parquet', 'pierre', 'paves', 'tapis', 'marbre', 'carrelage', 'terre', 'paille'];
const PAR_SALLE = [
  ['table', 'chaise', 'chaise', 'banc', 'comptoir', 'tonneau'],
  ['etagere', 'caisse', 'tonneau', 'coffre', 'caisse'],
  ['bureau', 'fauteuil', 'etagere', 'coffre'],
  ['table-ronde', 'tabouret', 'tabouret', 'piano'],
  ['banniere', 'mannequin', 'cage', 'etal'],
];

/**
 * Plan de lieu sur un donjon généré (cases carrées) : chaque salle fermée de murs fins, une porte (simple, ouverte,
 * verrouillée ou secrète) là où un couloir la touche, une fenêtre par salle quand c'est possible, un sol par salle, du
 * mobilier et une lumière. Rend les données d'entrée « map » (avec data.plan).
 */
export function planDeLieu(graine) {
  const m = generate({ type: 'dungeon', grid: 'square', cols: 30, rows: 22, density: 0.45, seed: graine, algo: 2 }); // salles rectangulaires : le plan les ferme de murs
  const R = rng(`plan|${graine}`);
  const g = { cols: m.cols, rows: m.rows, n: m.n };
  const pl = emptyPlan(g);
  const eh = pl.eh.split(''), ev = pl.ev.split(''), sol = pl.sol.split('');
  const cells = m.cells;
  const at = (c, r) => (c < 0 || r < 0 || c >= m.cols || r >= m.rows ? '#' : cells[r * m.cols + c]);
  const portes = ['d', 'o', 'l', 's'];
  let np = 0;
  const items = [];
  const lights = [];
  m.rooms.forEach((rm, k) => {
    const code = solCode(SOLS[k % SOLS.length]);
    for (let r = rm.y; r < rm.y + rm.h; r++) for (let c = rm.x; c < rm.x + rm.w; c++) sol[r * m.cols + c] = code;
    let fenetre = false;
    // murs du haut et du bas (arêtes horizontales), puis de gauche et de droite (arêtes verticales)
    for (let c = rm.x; c < rm.x + rm.w; c++) {
      for (const [r, dehors] of [[rm.y, rm.y - 1], [rm.y + rm.h, rm.y + rm.h]]) {
        const passe = at(c, dehors) !== '#';
        eh[hIndex(g, c, r)] = passe ? portes[np++ % portes.length] : (!fenetre && c === rm.x + 1 && rm.w > 3 ? ((fenetre = true), EDGE.window) : EDGE.wall);
      }
    }
    for (let r = rm.y; r < rm.y + rm.h; r++) {
      for (const [c, dehors] of [[rm.x, rm.x - 1], [rm.x + rm.w, rm.x + rm.w]]) {
        ev[vIndex(g, c, r)] = at(dehors, r) !== '#' ? portes[np++ % portes.length] : EDGE.wall;
      }
    }
    const lot = PAR_SALLE[k % PAR_SALLE.length];
    let pose = 0;
    for (const t of lot) {
      const d = MOBILIER[t];
      if (!d || d.w > rm.w - 1 || d.h > rm.h - 1) continue;
      const c = rm.x + (pose * 2) % Math.max(1, rm.w - d.w);
      const r = rm.y + Math.floor((pose * 2) / Math.max(1, rm.w - d.w)) % Math.max(1, rm.h - d.h);
      if (c + d.w > rm.x + rm.w || r + d.h > rm.y + rm.h) continue;
      items.push({ id: `o${k}x${pose}`, t, c, r, ...(R() < 0.3 ? { rot: 90 } : {}) });
      pose++;
    }
    if (k % 2 === 0) lights.push({ id: `l${k}`, x: Math.round((rm.x + rm.w / 2) * m.cell), y: Math.round((rm.y + rm.h / 2) * m.cell), bright: 20, dim: 20 });
  });
  pl.eh = eh.join(''); pl.ev = ev.join(''); pl.sol = sol.join('');
  // objets qui se chevauchent : le serveur les accepte, mais la galerie montre un plan propre (un objet par case)
  const prises = new Set();
  pl.items = items.filter((it) => {
    const d = MOBILIER[it.t]; const w = it.rot ? d.h : d.w, h = it.rot ? d.w : d.h;
    const cs = []; for (let r = it.r; r < it.r + h; r++) for (let c = it.c; c < it.c + w; c++) cs.push(`${c},${r}`);
    if (cs.some((x) => prises.has(x)) || it.c + w > m.cols || it.r + h > m.rows) return false;
    cs.forEach((x) => prises.add(x));
    return true;
  }).slice(0, 120);
  pl.lights = lights.slice(0, 20);
  m.plan = pl;
  return modelToData(m, { fog: false });
}

/** Les cartes de la galerie pour ces graines : [{ cle, titre, genre, graine, data }]. */
export function cartesGalerie(graines) {
  const out = [];
  for (const graine of graines) {
    for (const [cle, p, titre] of GENERATEURS) {
      const m = generate({ ...p, seed: graine, density: 0.5 });
      out.push({ cle, titre: `${titre} · ${graine}`, genre: p.type, graine, data: modelToData(m, { fog: false }) });
    }
    out.push({ cle: 'plan', titre: `Plan de lieu · ${graine}`, genre: 'plan', graine, data: planDeLieu(graine) });
  }
  return out;
}

/** Les trois étages de l'atlas (monde, région, donjon) : trois cartes générées, reliées ensuite par des repères. */
export function atlasGalerie(graine) {
  const carte = (p, niveau) => ({ ...modelToData(generate({ ...p, density: 0.5 }), { fog: false }), level: niveau });
  return {
    // 4.0 (cartes-v4-2) : le monde de l'atlas sort du générateur du monde (continents, mers)
    monde: carte({ type: 'world', grid: 'hex', cols: 40, rows: 28, seed: `${graine}|monde` }, 'world'),
    region: carte({ type: 'hex', grid: 'hex', cols: 24, rows: 18, seed: `${graine}|region` }, 'region'),
    donjon: carte({ type: 'dungeon', grid: 'square', cols: 40, rows: 30, seed: `${graine}|crypte` }, 'dungeon'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = process.argv.find((a) => a.startsWith('--graines='));
  const graines = (arg ? arg.split('=')[1] : 'grimoire,lanterne,ossuaire').split(',').filter(Boolean);
  process.stdout.write(JSON.stringify({ cartes: cartesGalerie(graines), atlas: atlasGalerie(graines[0]) }));
}
