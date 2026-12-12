// 4.0 (chantier cartes-v4) : planche des encres. Rend la sortie des vrais générateurs (shared/mapgen.js, plan de lieu de
// la galerie) avec le vrai rendu (views/_carte-render.js) dans chaque encre (shared/encres.js), jour et nuit, sur une
// page HTML autonome ; test/forge/lib/planche_encres.py la photographie (Chromium) et assemble les planches JPEG.
//   node test/forge/lib/planche-encres.mjs --sortie=<dossier> [--graine=grimoire] [--encres=topo,carnet] [--modes=jour,nuit]
//     [--cartes=donjon,grotte,region,plan,monde] [--brouillard] [--largeur=900]
// Aucun appel réseau ; rien de ceci n'est livré.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { generate } from '../../../shared/mapgen.js';
import { decodeMap } from '../../../shared/mapdata.js';
import { modelToData } from '../../../shared/mapgen.js';
import { encreDe, APPARENCES_ENCRE } from '../../../shared/encres.js';
import { mapSvg, SVG_RULES } from '../../../web/src/views/_carte-render.js';
import { planDeLieu, GENERATEURS } from './galerie-cartes.mjs';
import { habillageHtml } from '../../../web/src/views/_carte-habillage.js';
import { varsEncre } from '../../../shared/encres.js';

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const sortie = arg('sortie', '/tmp/planche-encres');
const graine = arg('graine', 'grimoire');
const encres = arg('encres', APPARENCES_ENCRE.join(',')).split(',');
const modes = arg('modes', 'jour,nuit').split(',');
const largeur = Number(arg('largeur', '900'));
const GEN = Object.fromEntries(GENERATEURS.map(([k, p, t]) => [k, { p, t }]));
const cartes = arg('cartes', 'donjon,grotte,region,plan').split(',');
// 4.0 (cartes-v4-2) : --brouillard : vue des joueurs, les 55 % de gauche révélés (brouillard de chaque encre)
const brouillard = process.argv.includes('--brouillard');

/** Modèle d'une carte de la planche (même chemin que l'appli : données enregistrées puis relues). */
export function modele(cle, g = graine) {
  let data;
  if (cle === 'plan') data = planDeLieu(g);
  else data = modelToData(generate({ ...GEN[cle].p, seed: g }), { fog: false });
  const m = decodeMap(data);
  m.fogOn = false;
  return m;
}
const TITRES = { donjon: 'Les Caves de Brumevaux', 'donjon-hex': 'Les Caves de Brumevaux', grotte: 'Grotte du Croc-Gris', 'grotte-hex': 'Grotte du Croc-Gris', region: 'Marches de Valrose', 'region-carre': 'Marches de Valrose', plan: 'Auberge du Sanglier', monde: 'Les Royaumes connus' };
mkdirSync(sortie, { recursive: true });
const figs = [];
for (const c of cartes) {
  if (!GEN[c] && c !== 'plan') continue;
  const m = modele(c);
  if (brouillard) { m.fogOn = true; m.rev = Array.from({ length: m.n }, (_, i) => ((i % m.cols) < m.cols * 0.55 ? 'r' : 'h')).join(''); }
  for (const a of encres) for (const md of modes) {
    const e = encreDe(a, md);
    const t0 = performance.now();
    const svg = mapSvg(m, { key: `${c}-${a}-${md}`, view: brouillard ? 'player' : 'full', encre: e, attrs: `width="${largeur}" height="${Math.round((largeur * m.height) / m.width)}"` });
    const ms = Math.round(performance.now() - t0);
    const hab = habillageHtml(m, e, { titre: TITRES[c] || c, lang: 'fr', vars: varsEncre(e) });
    figs.push(`<figure id="${c}--${a}--${md}" style="background:${e.papier.fond};position:relative;width:${largeur}px"><figcaption>${c} ${a} ${md} ${ms} ms</figcaption>${svg}${hab}</figure>`);
  }
}
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><style>body{margin:0;background:#222;font:14px system-ui;color:#ddd}figure{margin:0 0 8px;display:inline-block;padding:0}figcaption{position:absolute;bottom:0;left:0;z-index:5;color:#888;font-size:11px;padding:2px 6px;background:#0008}.ct-svg{display:block}${SVG_RULES}</style><body>${figs.join('\n')}</body></html>`;
writeFileSync(join(sortie, 'planche.html'), html);
console.log(join(sortie, 'planche.html'), figs.length);
