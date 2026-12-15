/* 4.3 (plans-peuples) : « Remplir les Marches ». Logique pure et DÉTERMINISTE (même graine, même carte → mêmes lieux)
   des lieux proposés au MJ sur une carte de région : des cases encore sous le brouillard (toute la carte si elle n'en a
   pas), de terre ferme, hors des villages et loin des repères déjà posés, aussi éloignées que possible les unes des
   autres ; pour chacune un genre (antre, ruine, sanctuaire), un nom, une description (montrée aux joueurs quand le MJ
   révélera le repère), un secret du MJ, une rumeur qui dit dans quelle direction chercher, parfois des habitants (rencontre
   tirée dans le budget du groupe, milieu du terrain : shared/region.js TERRAIN_ENV) et un trésor selon le FP.
   Gabarits originaux : shared/peuplement-gabarits.js. Serveur seulement (services/peuplement.js). */
import { GENRES_LIEU, LIEUX, TERRAINS, DIRECTIONS } from './peuplement-gabarits.js';
import { rng as aleaDe } from './mapgen-base.js';
import { cellDistance, cellCenter, featMask, FEAT } from './mapdata.js';
import { TERRAIN_ENV, DANGER_DIFF, dangerAt } from './region.js';
import { generate as tirerRencontre, poolFor } from './rencontres-aleatoires.js';
import { roll as tirerTresor, bandOf } from './tresor.js';
import { partyBudget } from './encounters.js';
import { partyLevel } from './traps.js';
import { lignesDe, bilan, texteTresor } from './peuplement.js';

export const POINTS_LIMITS = Object.freeze({ nombre: 8, ecart: 3 });
const TERRE = 'pfhms';

/** Secteur (0 = nord, puis dans le sens des aiguilles d'une montre) d'un vecteur, sans trigonométrie. */
export function secteur(dx, dy) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax === 0 && ay === 0) return 0;
  const T = 2.4142; // tan(67,5°)
  if (ay > ax * T) return dy < 0 ? 0 : 4;
  if (ax > ay * T) return dx > 0 ? 2 : 6;
  if (dx > 0) return dy < 0 ? 1 : 3;
  return dy < 0 ? 7 : 5;
}
const melange = (arr, R) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = R.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/**
 * Lieux proposés. o : { g, cells, feat, rev (null : sans brouillard), reg (région normalisée : départ, dangers), graine,
 * nombre, lang, niveaux, table (budget d'XP), monstres, objets, pris (Set des cases déjà marquées), ext ({ w, h } :
 * étendue de la carte, pour placer le repère) }.
 * Rend [{ i, x, y (0..1), genre, terrain, nom, desc, secret, rumeur, rencontre?, tresor? }].
 */
export function proposerPoints(o) {
  const { g, cells, feat } = o;
  const lang = o.lang === 'en' ? 'en' : 'fr';
  const li = lang === 'en' ? 1 : 0;
  const R = aleaDe(`marches|${o.graine || 'grimoire'}`);
  const nombre = Math.max(1, Math.min(POINTS_LIMITS.nombre, Math.trunc(Number(o.nombre) || 5)));
  const pris = o.pris instanceof Set ? o.pris : new Set();
  const libre = (i) => TERRE.includes(cells[i]) && !(featMask(feat?.[i]) & FEAT.village) && (!o.rev || o.rev[i] !== 'r')
    && ![...pris].some((j) => cellDistance(g, i, j) <= 1);
  const cand = [];
  for (let i = 0; i < g.n; i++) if (libre(i)) cand.push(i);
  if (!cand.length) return [];
  const home = o.reg && Number.isInteger(o.reg.home) ? o.reg.home : null;
  // tirage le plus loin possible des lieux déjà choisis (et du point de départ)
  const dmin = new Map(cand.map((i) => [i, home !== null ? cellDistance(g, home, i) : Infinity]));
  const choisis = [];
  while (choisis.length < nombre) {
    let best = -1, bd = -1;
    for (const i of cand) { const d = Math.min(dmin.get(i), 1e6) + R() * 1.5; if (d > bd) { bd = d; best = i; } }
    if (best < 0 || (choisis.length && dmin.get(best) < POINTS_LIMITS.ecart)) break;
    choisis.push(best);
    for (const i of cand) dmin.set(i, Math.min(dmin.get(i), cellDistance(g, best, i)));
  }
  // repère des directions : le point de départ de la région, sinon le centre de la carte
  const [rx, ry] = home !== null ? cellCenter(g, home) : [(o.ext?.w || 0) / 2, (o.ext?.h || 0) / 2];
  const niveaux = Array.isArray(o.niveaux) && o.niveaux.length ? o.niveaux : [1];
  const niveau = partyLevel(niveaux);
  const budget = partyBudget(o.table, niveaux);
  const genres = melange(GENRES_LIEU, R);
  const gabarits = Object.fromEntries(GENRES_LIEU.map((k) => [k, melange(LIEUX[k], R)]));
  const utilises = Object.fromEntries(GENRES_LIEU.map((k) => [k, 0]));
  return choisis.map((i, n) => {
    const genre = genres[n % genres.length];
    const tpl = gabarits[genre][utilises[genre]++ % gabarits[genre].length];
    const lettre = cells[i];
    const terrain = (TERRAINS[lettre] || TERRAINS._)[li];
    const [cx, cy] = cellCenter(g, i);
    const dir = DIRECTIONS[secteur(cx - rx, cy - ry)][li];
    const p = {
      i, x: Math.round((cx / (o.ext?.w || 1)) * 10000) / 10000, y: Math.round((cy / (o.ext?.h || 1)) * 10000) / 10000, genre, terrain: lettre,
      nom: tpl.nom[li], desc: tpl.desc[li].replace('{terrain}', terrain), secret: tpl.secret[li], rumeur: tpl.rumeur[li].replace('{dir}', dir),
    };
    const Rp = aleaDe(`marches|${o.graine || 'grimoire'}|${i}`);
    const habite = genre === 'antre' || (genre === 'ruine' && Rp() < 0.5) || (genre === 'sanctuaire' && Rp() < 0.25);
    if (habite && budget) {
      const pool = poolFor(o.monstres, TERRAIN_ENV[lettre] || 'any');
      const danger = o.reg ? dangerAt(o.reg, g, i) : 1;
      const diff = genre === 'sanctuaire' ? 'low' : DANGER_DIFF[Math.max(1, danger)];
      const r = pool.length ? tirerRencontre({ monsters: pool, env: 'any', budget, level: niveau, difficulty: diff }, Rp) : null;
      const lignes = r ? lignesDe(r.lines, new Map(pool.map((m) => [m.id, m])), lang) : [];
      if (lignes.length) p.rencontre = { lignes, ...bilan(lignes, budget) };
    }
    if (genre !== 'sanctuaire') {
      const cr = p.rencontre ? Math.max(...p.rencontre.lignes.map((l) => Number(l.cr) || 0)) : niveau;
      const texte = texteTresor(tirerTresor({ band: bandOf(cr), kind: p.rencontre ? 'hoard' : 'individual', items: o.objets || [], lang }, Rp), lang);
      if (texte) p.tresor = { texte };
    }
    return p;
  });
}
