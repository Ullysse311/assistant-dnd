// 4.0 (chantier lieux-batiments) : planche des bâtiments générés (shared/lieux.js) avec le vrai rendu
// (views/_carte-render.js), dans chaque encre, jour et nuit, tous les niveaux ; page HTML autonome que
// test/forge/lib/planche_lieux.py photographie (Chromium) et assemble en planches JPEG.
//   node test/forge/lib/planche-lieux.mjs --sortie=<dossier> [--lieux=taverne:auberge:m,boutique:forge:m]
//     [--graine=grimoire] [--encres=topo,carnet] [--modes=jour,nuit] [--niveaux=0|tous] [--largeur=900] [--brouillard]
// Aucun appel réseau ; rien de ceci n'est livré.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { genererBatiment, relierEtages } from '../../../shared/lieux.js';
import { decodeMap } from '../../../shared/mapdata.js';
import { modelToData } from '../../../shared/mapgen.js';
import { encreDe, APPARENCES_ENCRE } from '../../../shared/encres.js';
import { mapSvg, SVG_RULES } from '../../../web/src/views/_carte-render.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const sortie = arg('sortie', '/tmp/planche-lieux');
const graine = arg('graine', 'grimoire');
const encres = arg('encres', APPARENCES_ENCRE.join(',')).split(',');
const modes = arg('modes', 'jour,nuit').split(',');
const largeur = Number(arg('largeur', '900'));
const niveaux = arg('niveaux', '0');
const lieux = arg('lieux', 'taverne:taverne:m,taverne:auberge:m,boutique:general:m,boutique:forge:m,boutique:apothicaire:m,boutique:curiosites:m,boutique:armurier:m,boutique:libraire:m,maison:modeste:m,maison:aisee:m,temple:sanctuaire:m,temple:temple:m').split(',');
const brouillard = process.argv.includes('--brouillard');
const lang = arg('lang', 'fr');

/** Polices des encres (fichiers du dépôt, chemins absolus pour la page locale). */
const polices = ['fonts.css', 'fonts-taille-douce.css', 'fonts-enseigne.css', 'fonts-carnet.css', 'fonts-codex.css']
  .map((n) => readFileSync(join(ROOT, 'web/fonts', n), 'utf8').replace(/url\(\/fonts\//g, `url(file://${join(ROOT, 'web/fonts')}/`)).join('\n');

/** Les niveaux d'un bâtiment, relus comme l'appli les lit (données enregistrées puis décodées). */
export function niveauxDe(type, variante, taille, g = graine, o = {}) {
  const res = genererBatiment({ type, variante, taille, graine: g, lang: o.lang || lang, ...(o.options ? { options: o.options } : {}) });
  relierEtages(res.niveaux, Object.fromEntries(res.niveaux.map((n) => [n.n, `carte${n.n}`])));
  return { res, maps: res.niveaux.map((n) => { const m = decodeMap(modelToData(n.model, { fog: false })); m.fogOn = false; return { n: n.n, nom: n.nom, m }; }) };
}

mkdirSync(sortie, { recursive: true });
const figs = [];
const temps = [];
for (const l of lieux) {
  const [type, variante, taille = 'm'] = l.split(':');
  const t0 = performance.now();
  const { maps } = niveauxDe(type, variante, taille);
  temps.push([l, Math.round((performance.now() - t0) * 10) / 10]);
  for (const { n, m } of maps) {
    if (niveaux !== 'tous' && String(n) !== niveaux) continue;
    if (brouillard) { m.fogOn = true; m.rev = Array.from({ length: m.n }, (_, i) => ((i % m.cols) < m.cols * 0.55 ? 'r' : 'h')).join(''); }
    for (const a of encres) for (const md of modes) {
      const e = encreDe(a, md);
      const t1 = performance.now();
      const svg = mapSvg(m, { key: `${type}-${variante}-${n}-${a}-${md}`, view: brouillard ? 'player' : 'full', encre: e, lang, attrs: `width="${largeur}" height="${Math.round((largeur * m.height) / m.width)}"` });
      const ms = Math.round(performance.now() - t1);
      figs.push(`<figure id="${type}-${variante}-${taille}--n${n < 0 ? 'm' + -n : n}--${a}--${md}" style="background:${e.papier.fond};position:relative;width:${largeur}px"><figcaption>${type} ${variante} ${taille} n${n} ${a} ${md} ${ms} ms</figcaption>${svg}</figure>`);
    }
  }
}
const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>${polices}
body{margin:0;background:#222;font:14px system-ui;color:#ddd}figure{margin:0 0 8px;display:inline-block;padding:0}figcaption{position:absolute;bottom:0;left:0;z-index:5;color:#888;font-size:11px;padding:2px 6px;background:#0008}.ct-svg{display:block}${SVG_RULES}</style><body>${figs.join('\n')}</body></html>`;
writeFileSync(join(sortie, 'planche.html'), html);
console.log(join(sortie, 'planche.html'), figs.length, JSON.stringify(temps));
