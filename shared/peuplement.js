/* 4.3 (plans-peuples) : « Peupler ce donjon ». Logique pure et DÉTERMINISTE (même graine, mêmes données → même
   proposition), partagée par le serveur (services/peuplement.js) et les tests ; jamais importée par le client (les
   gabarits restent sur le serveur).
   - Chaque salle reçoit un nom, un texte à lire et une note du MJ tirés des gabarits originaux du milieu
     (shared/peuplement-gabarits.js), une rencontre tirée des monstres de la version de règles de la campagne dans le
     budget d'XP 2024 du groupe (shared/rencontres-aleatoires.js, shared/encounters.js), parfois un piège du SRD de la
     campagne (tranche selon le niveau du groupe), un trésor selon le FP (tables originales de shared/tresor.js).
   - L'entrée (première salle) reste calme ; la salle la plus éloignée de l'entrée garde le plus gros morceau (rencontre
     élevée, magot).
   - Une grotte générée n'a pas de salles : chambresGrotte en découpe autour de points éloignés les uns des autres. */
import { NOMS, DETAILS, SALLES, PHRASES, CARDINAUX, MILIEUX } from './peuplement-gabarits.js';
import { rng as aleaDe } from './mapgen-base.js';
import { generate as tirerRencontre, habitatsOf } from './rencontres-aleatoires.js';
import { roll as tirerTresor, bandOf, group, COINS } from './tresor.js';
import { partyBudget, difficulty, monsterName } from './encounters.js';
import { tierIndex, partyLevel } from './traps.js';
import { isWalk, SQ, cellDistance, roomCells } from './mapdata.js';

export { MILIEUX };
export const DIFFS = Object.freeze(['low', 'moderate', 'high']);
export const PEUPLE_LIMITS = Object.freeze({ salles: 120, lignes: 4, compte: 12, nom: 80, texte: 2000, tresor: 600, titre: 120 });

const L = (lang) => (lang === 'en' ? 1 : 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Milieu proposé pour une carte : grotte pour une grotte générée, crypte sinon. */
export const milieuDefaut = (gen) => (gen && gen.type === 'cave' ? 'grotte' : 'crypte');

// ------------------------------------------------------------ monstres d'un milieu
// Types et milieux (shared/rencontres-aleatoires.js habitatsOf) de chaque milieu de donjon ; repli de plus en plus large
// quand la version de règles a peu de créatures qui conviennent.
const POOLS = {
  crypte: { types: ['undead'], envs: ['dungeon', 'swamp'] },
  grotte: { types: ['beast', 'ooze', 'monstrosity', 'aberration', 'plant'], envs: ['underdark', 'dungeon'] },
  repaire: { types: ['humanoid', 'giant', 'goblinoid'], noms: /\b(goblin|hobgoblin|bugbear|gnoll|kobold|orc|bandit|thug|cultist)\b/i, envs: ['hills', 'forest', 'grassland'] },
  ruine: { types: ['construct', 'monstrosity', 'elemental', 'fiend', 'undead'], envs: ['dungeon', 'mountain'] },
};
/** Créatures d'un milieu de donjon (au moins six si possible), avec des XP, dans l'ordre reçu. */
export function poolMilieu(monstres, milieu) {
  const P = POOLS[milieu] || POOLS.crypte;
  const base = (Array.isArray(monstres) ? monstres : []).filter((m) => m && m.id && Number(m.xp) > 0 && !m.statsHidden);
  const ty = (m) => P.types.some((t) => String(m.ty || '').toLowerCase().includes(t)) || !!P.noms?.test(String(m.n || ''));
  const env = (m) => { const h = habitatsOf(m); return P.envs.some((e) => h.has(e)); };
  for (const f of [(m) => ty(m) && env(m), ty, env]) { const l = base.filter(f); if (l.length >= 6) return l; }
  return base;
}

// ------------------------------------------------------------ grottes : chambres
/** Case de sol où l'on se tient (sol, éboulis, escalier). */
const sol = (ch) => isWalk(ch) && ch !== SQ.water;
/**
 * Chambres d'une grotte (qui n'a pas de salles) : des points de sol aussi éloignés que possible les uns des autres (le
 * premier escalier d'abord : l'entrée), puis autour de chacun un rectangle d'au plus 5 × 5 cases resserré sur le sol,
 * sans chevauchement. g : grille (gridInfo) ; cells : lettres. Rend [{ x, y, w, h }] (la première : l'entrée).
 */
export function chambresGrotte(g, cells, { graine = 'grimoire', nombre = 0 } = {}) {
  const sols = [];
  for (let i = 0; i < g.n; i++) if (sol(cells[i])) sols.push(i);
  if (!sols.length) return [];
  const R = aleaDe(`chambres|${graine}`);
  const n = clamp(nombre || Math.round(sols.length / 70), 3, 16);
  const depart = sols.find((i) => cells[i] === SQ.stairs) ?? sols[0];
  const centres = [depart];
  const dmin = new Map(sols.map((i) => [i, cellDistance(g, depart, i)]));
  while (centres.length < n) {
    let best = -1, bd = -1;
    for (const i of sols) { const d = dmin.get(i) + R() * 0.5; if (d > bd) { bd = d; best = i; } }
    if (best < 0 || dmin.get(best) < 4) break;
    centres.push(best);
    for (const i of sols) dmin.set(i, Math.min(dmin.get(i), cellDistance(g, best, i)));
  }
  const out = [];
  const chevauche = (a) => out.some((b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y);
  for (const c of centres) {
    const cx = c % g.cols, cy = (c - cx) / g.cols;
    for (let r = 2; r >= 0; r--) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let y = Math.max(0, cy - r); y <= Math.min(g.rows - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(g.cols - 1, cx + r); x++) {
        if (!sol(cells[y * g.cols + x])) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      if (!Number.isFinite(x0)) break;
      const rect = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
      if (!chevauche(rect)) { out.push(rect); break; }
    }
  }
  return out;
}

// ------------------------------------------------------------ textes
const melange = (arr, R) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = R.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const PIECES = { fr: { pp: 'pp', gp: 'po', ep: 'pe', sp: 'pa', cp: 'pc' }, en: { pp: 'pp', gp: 'gp', ep: 'ep', sp: 'sp', cp: 'cp' } };
/** Texte d'un trésor tiré (pièces, gemmes, objets d'art, objets magiques) dans la langue de la table. */
export function texteTresor(t, lang = 'fr') {
  const l = lang === 'en' ? 'en' : 'fr';
  const po = PIECES[l].gp;
  const parts = [];
  const coins = COINS.filter((c) => t.coins[c]).map((c) => `${t.coins[c]} ${PIECES[l][c]}`).join(', ');
  if (coins) parts.push(coins);
  for (const x of [...group(t.gems), ...group(t.art)]) parts.push(`${x.qty > 1 ? `${x.qty} × ` : ''}${x.name} (${x.value} ${po})`);
  for (const x of t.magic) parts.push(l === 'fr' && x.fr && x.fr !== x.n ? `${x.n} (${x.fr})` : x.n);
  return parts.join(' · ').slice(0, PEUPLE_LIMITS.tresor);
}
/** Lignes de rencontre complétées (nom dans la langue de la table, FP, XP) d'après les fiches. */
export function lignesDe(lignes, parId, lang) {
  return (lignes || []).map((l) => {
    const m = parId.get(l.srd);
    return m ? { srd: m.id, name: monsterName(m, lang).slice(0, 70), count: clamp(Math.trunc(Number(l.count) || 1), 1, PEUPLE_LIMITS.compte), hp: m.hp, ac: m.ac, cr: m.cr, xp: Number(m.xp) || 0 } : null;
  }).filter(Boolean).slice(0, PEUPLE_LIMITS.lignes);
}
/** XP et difficulté d'une rencontre pour le budget du groupe. */
export function bilan(lignes, budget) {
  const xp = (lignes || []).reduce((a, l) => a + (Number(l.xp) || 0) * (Number(l.count) || 0), 0);
  return { xp, diff: difficulty(xp, budget) };
}

/** Direction d'une salle par rapport au centre du donjon : 'n' | 's' | 'e' | 'o'. */
function cote(r, cx, cy) {
  const dx = r.x + r.w / 2 - cx, dy = r.y + r.h / 2 - cy;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'e' : 'o') : (dy >= 0 ? 's' : 'n');
}

/**
 * Contenu d'une salle (rencontre, trésor, piège) tiré par R. role : 'entree' | 'fond' | 'salle'.
 * c : { pool, parId, budget, niveau, objets, pieges, lang, options }.
 */
export function tirerContenu(role, R, c) {
  const out = {};
  const o = c.options || {};
  if (role !== 'entree' && o.rencontres !== false && c.budget && c.pool.length) {
    const avec = role === 'fond' || R() < 0.5;
    if (avec) {
      const voulue = role === 'fond' ? 'high' : R() < 0.4 ? 'low' : R() < 0.85 ? 'moderate' : 'high';
      const ordre = [voulue, ...DIFFS.filter((d) => d !== voulue)];
      for (const d of ordre) {
        const r = tirerRencontre({ monsters: c.pool, env: 'any', budget: c.budget, level: c.niveau, difficulty: d }, R);
        if (r) { const lignes = lignesDe(r.lines, c.parId, c.lang); if (lignes.length) { out.rencontre = { lignes, ...bilan(lignes, c.budget) }; break; } }
      }
    }
  }
  if (role !== 'entree' && o.pieges !== false && c.pieges?.length && R() < (out.rencontre ? 0.1 : role === 'fond' ? 0.3 : 0.22)) {
    const t = c.pieges[R.int(c.pieges.length)];
    out.piege = { ref: t.ref, tier: tierIndex(t, c.niveau), nom: (c.lang === 'en' ? t.en : t.fr || t.en || '').slice(0, 60) };
  }
  if (o.tresors !== false) {
    const kind = role === 'fond' ? 'hoard' : out.rencontre ? (R() < 0.6 ? 'individual' : null) : role === 'salle' && R() < 0.1 ? 'hoard' : null;
    if (kind) {
      const cr = out.rencontre ? Math.max(...out.rencontre.lignes.map((l) => Number(l.cr) || 0)) : c.niveau;
      const t = tirerTresor({ band: bandOf(cr), kind, items: c.objets || [], lang: c.lang }, R);
      const texte = texteTresor(t, c.lang);
      if (texte) out.tresor = { texte, kind, valeur: t.total };
    }
  }
  return out;
}

/**
 * Proposition pour tout le donjon. o : { salles: [{ x, y, w, h, id?, garde? }] (garde : fiche déjà remplie, laissée
 * telle quelle), milieu, graine, lang, niveaux (niveaux des personnages), table (budget d'XP 2024 par niveau, ou null),
 * monstres (fiches de la version de règles), objets (objets magiques), pieges (catalogue : { ref, en, fr, tiers }),
 * options: { rencontres, pieges, tresors } }.
 * Rend { v, milieu, graine, lang, nom, niveau, taille, salles: [{ k, room, geo, garde?, nom, lire, note, rencontre?,
 * piege?, tresor?, tour }] }.
 */
export function peupler(o = {}) {
  const milieu = MILIEUX.includes(o.milieu) ? o.milieu : 'crypte';
  const graine = String(o.graine || 'grimoire').slice(0, 64);
  const lang = o.lang === 'en' ? 'en' : 'fr';
  const li = L(lang);
  const niveaux = (Array.isArray(o.niveaux) && o.niveaux.length ? o.niveaux : [1]).map((n) => clamp(Math.trunc(Number(n) || 1), 1, 20)).slice(0, 12);
  const niveau = partyLevel(niveaux);
  const pool = poolMilieu(o.monstres, milieu);
  const ctxTirage = { pool, parId: new Map(pool.map((m) => [m.id, m])), budget: partyBudget(o.table, niveaux), niveau, objets: o.objets, pieges: o.pieges, lang, options: o.options };
  const R = aleaDe(`peuplement|${milieu}|${graine}`);
  const salles = (Array.isArray(o.salles) ? o.salles : []).slice(0, PEUPLE_LIMITS.salles);
  const gabarits = melange(SALLES[milieu], R);
  const details = Object.fromEntries(Object.entries(DETAILS[milieu]).map(([k, v]) => [k, melange(v, R)]));
  const nom = R.pick(NOMS[milieu])[li];
  // entrée : la première salle ; fond : la plus éloignée de l'entrée (quatre salles au moins)
  const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const [ex, ey] = salles.length ? centre(salles[0]) : [0, 0];
  let fond = -1;
  if (salles.length >= 4) { let bd = -1; salles.forEach((r, k) => { const [x, y] = centre(r); const d = Math.abs(x - ex) + Math.abs(y - ey); if (d > bd) { bd = d; fond = k; } }); }
  const xs = salles.map((r) => centre(r)[0]), ys = salles.map((r) => centre(r)[1]);
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0, cy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;
  const vus = new Map();
  const noms = new Set();
  let g = 0;
  const parSlot = { odeur: 0, bruit: 0, trace: 0 };
  const out = salles.map((r, k) => {
    const geo = { x: r.x, y: r.y, w: r.w, h: r.h };
    if (r.garde) return { k, room: r.id || null, geo, garde: true, tour: 0 };
    const tpl = gabarits[g++ % gabarits.length];
    const fois = (vus.get(tpl) || 0) + 1;
    vus.set(tpl, fois);
    let n = tpl.nom[li];
    if (fois > 1) { const c = CARDINAUX[cote(r, cx, cy)]; n = li ? `${c[1]} ${n}` : `${n} ${c[0]}`; }
    for (let i = 2; noms.has(n); i++) n = `${n.replace(/ \(\d+\)$/, '')} (${i})`;
    noms.add(n);
    const liste = details[tpl.slot];
    const detail = liste[parSlot[tpl.slot]++ % liste.length][li];
    const lire = `${tpl.lire[li]} ${PHRASES[tpl.slot][li].replace(`{${tpl.slot}}`, detail)}`;
    const role = k === 0 ? 'entree' : k === fond ? 'fond' : 'salle';
    const contenu = tirerContenu(role, aleaDe(`peuplement|${milieu}|${graine}|salle|${k}|0`), ctxTirage);
    return { k, room: r.id || null, geo, nom: n.slice(0, PEUPLE_LIMITS.nom), lire, note: tpl.note[li], role, tour: 0, ...contenu };
  });
  return { v: 1, milieu, graine, lang, nom, niveau, taille: niveaux.length, salles: out };
}

/** Nouveau tirage du contenu d'une salle (rencontre, trésor, piège ; textes gardés). */
export function retirerSalle(brouillon, k, c) {
  const s = brouillon.salles.find((x) => x.k === k);
  if (!s || s.garde) return null;
  const tour = (s.tour || 0) + 1;
  const { rencontre: _r, piege: _p, tresor: _t, ...reste } = s;
  return { ...reste, tour, ...tirerContenu(s.role || 'salle', aleaDe(`peuplement|${brouillon.milieu}|${brouillon.graine}|salle|${k}|${tour}`), c) };
}

/** Le rectangle d'une salle tient-il sur la grille, sur du sol au moins en partie ? */
export function salleValide(g, cells, r) {
  if (!r || ![r.x, r.y, r.w, r.h].every(Number.isInteger) || r.w < 1 || r.h < 1) return false;
  return roomCells(g, r).some((i) => sol(cells[i]));
}
