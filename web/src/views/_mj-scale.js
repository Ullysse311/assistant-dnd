/* Mise à l'échelle d'un monstre et FP estimé : logique pure (sans DOM), testée par test/web/echelle-monstres.test.js.
   Méthode du Grimoire (originale) : les repères de chaque FP (CA, PV, bonus d'attaque, DD, dégâts par round) sont
   tirés des monstres de la version de règles de la campagne elle-même (médianes par FP, lissées pour croître avec le
   FP). Aucun tableau de livre n'est repris.
   - FP estimé : FP défensif (PV, corrigé par la CA) et FP offensif (dégâts par round, corrigés par l'attaque ou le DD),
     moyenne des deux sur l'échelle des FP.
   - Mise à l'échelle : PV et dégâts multipliés par le rapport des repères (dés recalculés), CA, attaque, DD et
     modificateurs de dégâts décalés de l'écart des repères, bonus de maîtrise (sauvegardes, compétences) et XP du
     nouveau FP. Les dégâts par round comptent l'Attaque multiple, les actions à recharge (moitié) et les actions
     légendaires (moitié de la meilleure attaque par utilisation). */

export const CR_LIST = [0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)];
/** XP par FP (SRD). */
export const XP_BY_CR = { 0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000 };
export const pbOf = (cr) => Math.max(2, Math.ceil(Math.max(Number(cr) || 0, 1) / 4) + 1);
export const crText = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr ?? '?'));
/** Rang d'un FP sur l'échelle (0 → 0, 1/8 → 1, … 30 → 33) ; FP inconnu : rang le plus proche. */
export function crIndex(cr) {
  const n = typeof cr === 'string' && /^\d+\/\d+$/.test(cr) ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr);
  if (!Number.isFinite(n)) return 0;
  let best = 0;
  for (let i = 1; i < CR_LIST.length; i++) if (Math.abs(CR_LIST[i] - n) < Math.abs(CR_LIST[best] - n)) best = i;
  return best;
}
const clampIdx = (i) => Math.max(0, Math.min(CR_LIST.length - 1, Math.round(i)));

// ------------------------------------------------------------ lecture d'un bloc de statistiques
const pairs = (arr) => (Array.isArray(arr) ? arr : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x || {})).filter((x) => x.n || x.d);
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const DMG = /(\d+)\s*\((\d+)d(\d+)(?:\s*([+−–-])\s*(\d+))?\)/g;
const ATK = /(?:Attack(?: Roll)?:\s*\+(\d+))|(?:\+(\d+) to hit)/g;
const DC = /\bDC (\d+)/g;
const all = (re, s) => [...String(s || '').matchAll(re)];
/** Dégâts moyens d'une action : somme des « N (XdY + Z) » de son texte. */
export const actionDamage = (text) => all(DMG, text).reduce((t, m) => t + Number(m[1]), 0);

/** Statistiques utiles d'un monstre (format des données SRD) : { cr, ac, hp, atk, dc, dpr } (null si absent). */
export function statsOf(m) {
  const x = m || {};
  const acts = [...pairs(x.ac_), ...pairs(x.ba)];
  const texts = [...acts, ...pairs(x.tr), ...pairs(x.la), ...pairs(x.re)].map((p) => String(p.d || ''));
  let atk = null, dc = null;
  for (const t of texts) {
    for (const mm of all(ATK, t)) atk = Math.max(atk ?? 0, Number(mm[1] ?? mm[2]));
    for (const mm of all(DC, t)) dc = Math.max(dc ?? 0, Number(mm[1]));
  }
  // dégâts par round : l'attaque la plus forte × le nombre d'attaques de l'Attaque multiple, ou la meilleure action
  // (une action à recharge compte pour moitié)
  const multi = acts.find((p) => /multiattack|attaques multiples/i.test(p.n || ''));
  let n = 1;
  if (multi) {
    const mm = /makes (\w+)/i.exec(multi.d || '');
    n = mm ? (WORDS[mm[1].toLowerCase()] || Number(mm[1]) || 2) : 2;
  }
  let bestAttack = 0, bestAction = 0;
  for (const p of acts) {
    if (p === multi) continue;
    const d = actionDamage(p.d);
    if (!d) continue;
    const recharge = /recharge|\/day/i.test(p.n || '');
    if (!recharge && /Attack(?: Roll)?:|to hit/.test(p.d || '')) bestAttack = Math.max(bestAttack, d);
    bestAction = Math.max(bestAction, recharge ? d / 2 : d);
  }
  let dpr = Math.max(bestAttack * n, bestAction);
  // actions légendaires : chaque utilisation compte pour la moitié de la meilleure attaque
  const leg = pairs(x.la);
  if (leg.length && bestAttack) {
    const um = /Legendary Action Uses:?\s*(\d+)|can take (\d+) legendary actions/i.exec(leg.map((p) => `${p.n}: ${p.d}`).join(' '));
    const uses = Number(um?.[1] ?? um?.[2] ?? x.lu?.n ?? 3) || 3;
    dpr += 0.5 * Math.min(uses, 5) * bestAttack;
  }
  const num = (v) => { const k = Number.parseInt(String(v ?? ''), 10); return Number.isFinite(k) ? k : null; };
  return { cr: CR_LIST[crIndex(x.cr)], ac: num(x.ac), hp: num(x.hp), atk, dc, dpr: dpr || null };
}

// ------------------------------------------------------------ repères par FP
const median = (a) => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
/** Valeurs croissantes au sens large (moyennes des voisins en désordre, pondérées par le nombre de monstres). */
function isotonic(vals, weights) {
  const blocks = [];
  vals.forEach((v, i) => {
    blocks.push({ v, w: weights[i], n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].v > blocks[blocks.length - 1].v) {
      const b = blocks.pop(), a = blocks.pop();
      const w = a.w + b.w;
      blocks.push({ v: (a.v * a.w + b.v * b.w) / w, w, n: a.n + b.n });
    }
  });
  return blocks.flatMap((b) => Array(b.n).fill(b.v));
}
/**
 * Lissage : pour chaque rang, droite des moindres carrés (pondérée par le nombre de monstres) sur les médianes des rangs
 * voisins, élargis jusqu'à MIN_N monstres ; en logarithme si log. Les rangs sans monstre sont ainsi remplis.
 */
const MIN_N = 16;
function smooth(med, counts, log) {
  const f = (v) => (log ? Math.log(v) : v), g = (v) => (log ? Math.exp(v) : v);
  const x = CR_LIST.map((c, i) => (i < 4 ? i / 4 : c)); // 0, 1/8, 1/4, 1/2 → 0, .25, .5, .75 : l'échelle reste régulière
  const known = med.map((v, i) => (v == null ? null : i)).filter((i) => i != null);
  if (!known.length) return med.map(() => null);
  return med.map((_, i) => {
    let w = 1, pts = [];
    for (; w <= CR_LIST.length; w++) {
      pts = known.filter((j) => Math.abs(j - i) <= w);
      if (pts.length >= 3 && pts.reduce((t, j) => t + counts[j], 0) >= MIN_N) break;
    }
    if (pts.length === 1) return med[pts[0]];
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const j of pts) { const wt = counts[j]; const yy = f(med[j]); sw += wt; sx += wt * x[j]; sy += wt * yy; sxx += wt * x[j] * x[j]; sxy += wt * x[j] * yy; }
    const den = sw * sxx - sx * sx;
    const b = den ? (sw * sxy - sx * sy) / den : 0;
    const a = (sy - b * sx) / sw;
    return g(a + b * x[i]);
  });
}
const memo = new WeakMap();
/**
 * Repères par rang de FP, tirés d'une liste de monstres : { ac, hp, atk, dc, dpr } (tableaux de CR_LIST.length valeurs,
 * croissantes), count (monstres par rang). Mémorisés par liste.
 */
export function benchmarks(monsters) {
  const list = Array.isArray(monsters) ? monsters : [];
  if (memo.has(list)) return memo.get(list);
  const keys = ['ac', 'hp', 'atk', 'dc', 'dpr'];
  const by = Object.fromEntries(keys.map((k) => [k, CR_LIST.map(() => [])]));
  for (const m of list) {
    if (!m || m.statsHidden) continue;
    const s = statsOf(m);
    const i = crIndex(m.cr);
    for (const k of keys) if (s[k] != null && s[k] > 0) by[k][i].push(s[k]);
  }
  const out = { count: CR_LIST.map((_, i) => by.hp[i].length) };
  for (const k of keys) {
    const med = by[k].map(median);
    const counts = by[k].map((a) => a.length);
    const log = k === 'hp' || k === 'dpr';
    const sm = smooth(med, counts, log);
    out[k] = sm[0] == null ? null : isotonic(sm, counts.map((n) => n || 0.5)).map((v) => Math.round(v * 100) / 100);
  }
  memo.set(list, out);
  return out;
}

// ------------------------------------------------------------ FP estimé
const nearestLog = (arr, v) => {
  let best = 0;
  for (let i = 1; i < arr.length; i++) if (Math.abs(Math.log(arr[i]) - Math.log(v)) < Math.abs(Math.log(arr[best]) - Math.log(v))) best = i;
  return best;
};
/**
 * FP estimé d'un monstre d'après les repères : { cr, def, off } (FP défensif et offensif ; off null sans dégâts lisibles).
 * Défense : rang dont les PV sont les plus proches, décalé d'un rang par 2 points de CA d'écart avec le repère.
 * Attaque : rang dont les dégâts par round sont les plus proches, décalé d'un rang par 2 points d'attaque (ou de DD).
 */
export function estimateCr(m, bench) {
  if (!bench?.hp) return null;
  const s = statsOf(m);
  if (!s.hp) return null;
  let def = nearestLog(bench.hp, s.hp);
  if (s.ac != null && bench.ac) def = clampIdx(def + (s.ac - bench.ac[def]) / 2);
  let off = null;
  if (s.dpr && bench.dpr) {
    off = nearestLog(bench.dpr, s.dpr);
    if (s.atk != null && bench.atk) off = clampIdx(off + (s.atk - bench.atk[off]) / 2);
    else if (s.dc != null && bench.dc) off = clampIdx(off + (s.dc - bench.dc[off]) / 2);
  }
  const idx = off == null ? def : clampIdx((def + off) / 2);
  return { cr: CR_LIST[idx], def: CR_LIST[def], off: off == null ? null : CR_LIST[off] };
}

// ------------------------------------------------------------ mise à l'échelle
const DIE_AVG = (d) => (Number(d) + 1) / 2;
const mod = (score) => Math.floor(((Number(score) || 10) - 10) / 2);
const sign = (n) => (n < 0 ? `− ${Math.abs(n)}` : `+ ${n}`);
/** Dés de vie pour viser hp PV : « 9d10 + 27 » (dé et modificateur de Constitution gardés). */
export function hitDice(hp, hd, con) {
  const m = /(\d+)d(\d+)/.exec(String(hd || ''));
  const die = m ? Number(m[2]) : 8;
  const cm = DIE_AVG(die) + mod(con) > 0.5 ? mod(con) : 0; // Constitution très basse : dés seuls
  const per = DIE_AVG(die) + cm;
  const n = Math.max(1, Math.round(hp / per));
  const total = Math.max(1, Math.floor(n * DIE_AVG(die)) + n * cm);
  return { hp: total, hd: `${n}d${die}${cm ? ` ${sign(n * cm)}` : ''}` };
}
/**
 * « 13 (2d8 + 4) » × f → même dé, modificateur décalé comme le bonus d'attaque (dMod), nombre de dés recalculé pour
 * viser la moyenne × f.
 */
export function scaleDamage(text, f, dMod = 0) {
  return String(text || '').replace(DMG, (all0, avg, n, die, sg, z) => {
    const z0 = z ? (sg === '+' ? 1 : -1) * Number(z) : 0;
    const bonus = z0 > 0 ? Math.max(0, z0 + dMod) : z0;
    const target = Number(avg) * f;
    const k = Math.max(1, Math.round((target - bonus) / DIE_AVG(die)));
    const val = Math.max(1, Math.floor(k * DIE_AVG(die) + bonus));
    return `${val} (${k}d${die}${bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : ''})`;
  });
}
const shiftText = (text, dAtk, dDc, f) => scaleDamage(String(text || '')
  .replace(/(Attack(?: Roll)?:\s*\+)(\d+)/g, (m, a, n) => `${a}${Math.max(0, Number(n) + dAtk)}`)
  .replace(/\+(\d+)( to hit)/g, (m, n, b) => `+${Math.max(0, Number(n) + dAtk)}${b}`)
  .replace(/\bDC (\d+)/g, (m, n) => `DC ${Math.max(8, Number(n) + dDc)}`), f, dAtk);
const shiftBonuses = (text, d) => String(text || '').replace(/([A-Za-zÀ-ÿ]+(?: of Hand)?) \+(\d+)/g, (m, w, n) => `${w} +${Math.max(0, Number(n) + d)}`);

/**
 * Monstre (format SRD) ramené au FP toCr : { data (fiche au format du contenu maison), before, after } ; before/after :
 * { cr, xp, pb, ac, hp, atk, dc, dpr } pour l'aperçu. names : { n, fr } du nouveau monstre.
 */
export function scaleMonster(m, toCr, bench, names = {}) {
  const x = m || {};
  const fi = crIndex(x.cr), ti = crIndex(toCr);
  const s = statsOf(x);
  const ratio = (k) => (bench?.[k] && bench[k][fi] > 0 ? bench[k][ti] / bench[k][fi] : 1);
  const delta = (k) => (bench?.[k] ? Math.round(bench[k][ti] - bench[k][fi]) : 0);
  const fHp = ratio('hp'), fDmg = ratio('dpr');
  const dAc = delta('ac'), dAtk = delta('atk'), dDc = delta('dc');
  const cr = CR_LIST[ti];
  const dPb = pbOf(cr) - pbOf(CR_LIST[fi]);
  const hd = hitDice(Math.max(1, Math.round((s.hp || 1) * fHp)), x.hd, x.ab?.[2]);
  const blocks = (arr) => pairs(arr).map((p) => [p.n || '', shiftText(p.d, dAtk, dDc, fDmg)]);
  let sen = String(x.sen || '');
  if (/Perception/.test(String(x.sk || ''))) sen = sen.replace(/(Passive Perception )(\d+)/, (mm, a, n) => `${a}${Number(n) + dPb}`);
  const data = {
    n: names.n || x.n || '', fr: names.fr ?? x.fr ?? '', d: x.d || '',
    sz: x.sz || '', ty: x.ty || '', al: x.al || '', ac: Math.max(1, Math.min(50, (s.ac ?? 10) + dAc)), hp: Math.min(10000, hd.hp), hd: hd.hd, spd: x.spd || '',
    ab: Array.isArray(x.ab) && x.ab.length === 6 ? x.ab.map((v) => Math.max(1, Math.min(30, Number(v) || 10))) : [10, 10, 10, 10, 10, 10],
    sv: shiftBonuses(x.sv, dPb), sk: shiftBonuses(x.sk, dPb), sen, lng: x.lng || '', vul: x.vul || '', res: x.res || '', imm: x.imm || '', ci: x.ci || '',
    cr, xp: XP_BY_CR[cr], tr: blocks(x.tr), ac_: blocks(x.ac_), ba: blocks(x.ba), re: blocks(x.re), la: blocks(x.la),
  };
  const view = (st, c) => ({ cr: c, xp: XP_BY_CR[c], pb: pbOf(c), ac: st.ac, hp: st.hp, atk: st.atk, dc: st.dc, dpr: st.dpr == null ? null : Math.round(st.dpr) });
  return { data, before: view(s, CR_LIST[fi]), after: view(statsOf(data), cr) };
}
