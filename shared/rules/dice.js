/* Dés : expressions (« 1d20+6 », « 2d6+1d6+4 », « 4d6kh3 », « d% »), avantage, désavantage,
   Luck halfeline (relance des 1 au d20), critiques (dés doublés), probabilités et dégâts moyens. */
import { RuleError, rand as defaultRand } from './util.js';

const TERM = /([+-]?)(\d*)d(\d+|%)(?:(kh|kl)(\d+))?|([+-]?)(\d+)/g;
const VALID = /^[+-]?(\d*d(\d+|%)((kh|kl)\d+)?|\d+)([+-](\d*d(\d+|%)((kh|kl)\d+)?|\d+))*$/;

/** Analyse une expression en termes : {k:'d', n, f, s, keep?} ou {k:'c', v}. Lève RuleError (message FR, ou EN si lang === 'en'). */
export function parse(expr, lang = 'fr') {
  const t = (fr, en) => (lang === 'en' ? en : fr);
  const s = String(expr ?? '').toLowerCase().replace(/\s+/g, '');
  if (!s) throw new RuleError(t('Expression de dés vide.', 'Empty dice expression.'), 'dice-empty');
  if (!VALID.test(s)) throw new RuleError(t(`Expression de dés invalide : « ${expr} » (ex. 1d20+6, 2d6+4).`, `Invalid dice expression: "${expr}" (e.g. 1d20+6, 2d6+4).`), 'dice-invalid');
  const terms = [];
  for (const m of s.matchAll(TERM)) {
    if (m[3]) {
      const n = Number(m[2] || 1), f = m[3] === '%' ? 100 : Number(m[3]);
      if (n < 1 || n > 100 || f < 2 || f > 1000) throw new RuleError(t('Trop de dés ou dé invalide.', 'Too many dice, or an invalid die.'), 'dice-range');
      const term = { k: 'd', n, f, s: m[1] === '-' ? -1 : 1 };
      if (m[4]) {
        const keep = Number(m[5]);
        if (keep < 1 || keep > n) throw new RuleError(t(`On ne peut garder que 1 à ${n} dés.`, `You can only keep 1 to ${n} dice.`), 'dice-keep');
        term.keep = { hi: m[4] === 'kh', n: keep };
      }
      terms.push(term);
    } else if (m[7]) terms.push({ k: 'c', v: Number(m[7]) * (m[6] === '-' ? -1 : 1) });
  }
  return terms;
}

/**
 * Lance une expression. o : {adv, dis, luck, crit, critOn, label, rng, now, lang}.
 * Le premier « 1d20 » est le dé de test : avantage, désavantage et Luck s'y appliquent.
 * crit : coup critique, tous les dés de dégâts sont doublés (pas les modificateurs).
 */
export function roll(expr, o = {}) {
  const terms = parse(expr, o.lang);
  const R = typeof o.rng === 'function' ? o.rng : defaultRand;
  let total = 0, nat = null, d20Used = false;
  const parts = [], notes = [];
  for (const t of terms) {
    if (t.k === 'c') { total += t.v; parts.push(String(t.v)); continue; }
    if (t.f === 20 && t.n === 1 && !t.keep && !d20Used) {
      d20Used = true;
      const one = () => {
        let r = R(20);
        if (o.luck && r === 1) { const r2 = R(20); notes.push(o.lang === 'en' ? `Luck: rerolled a 1 → ${r2}` : `Luck (Chance) : 1 relancé → ${r2}`); r = r2; }
        return r;
      };
      let r = one(), shown = String(r);
      if ((o.adv && !o.dis) || (o.dis && !o.adv)) {
        const r2 = one();
        const keep = o.adv ? Math.max(r, r2) : Math.min(r, r2);
        shown = `${r}|${r2}→${keep}`;
        r = keep;
      }
      nat = r; total += t.s * r; parts.push(`d20(${shown})`);
      continue;
    }
    const n = o.crit && !t.keep ? t.n * 2 : t.n;
    const rs = Array.from({ length: n }, () => R(t.f));
    let kept = rs;
    if (t.keep) kept = [...rs].sort((a, b) => (t.keep.hi ? b - a : a - b)).slice(0, t.keep.n);
    const sum = kept.reduce((a, b) => a + b, 0);
    total += t.s * sum;
    parts.push(`${t.s < 0 ? '−' : ''}${n}d${t.f}${t.keep ? (t.keep.hi ? 'kh' : 'kl') + t.keep.n : ''}(${rs.join('+')}${t.keep ? ' → ' + sum : ''})`);
  }
  const critOn = o.critOn || 20;
  return {
    expr: String(expr), total, nat, crit: nat !== null && nat >= critOn, fumble: nat === 1, detail: parts.join(' + '), notes,
    adv: !!o.adv, dis: !!o.dis, critDmg: !!o.crit, label: o.label || '', t: o.now || new Date().toISOString(),
  };
}

/** Valeurs min / moyenne / max d'une expression (sans d20 spécial ; « kh/kl » approximé par les dés gardés). */
export function stats(expr, lang) {
  const terms = parse(expr, lang);
  let min = 0, max = 0, avg = 0;
  for (const t of terms) {
    if (t.k === 'c') { min += t.v; max += t.v; avg += t.v; continue; }
    const n = t.keep ? t.keep.n : t.n;
    const lo = t.s * n, hi = t.s * n * t.f;
    min += Math.min(lo, hi); max += Math.max(lo, hi); avg += t.s * n * (t.f + 1) / 2;
  }
  return { min, max, avg };
}

/** Moyenne des seuls dés d'une expression (ce qui est doublé sur un critique). */
export function avgDiceOnly(expr) {
  let t = 0;
  for (const m of String(expr).matchAll(/([+-]?)\s*(\d*)d(\d+)/g)) t += (m[1] === '-' ? -1 : 1) * (Number(m[2] || 1) * (Number(m[3]) + 1)) / 2;
  return t;
}
/** Moyenne d'une expression simple (« 2d6+4 » → 11), tolérante (ignore ce qui n'est ni dé ni nombre). */
export function avgDice(expr) {
  const flat = String(expr).replace(/[+-]?\s*\d*d\d+/g, '').match(/[+-]?\s*\d+/g);
  return avgDiceOnly(expr) + (flat ? flat.reduce((a, b) => a + Number(b.replace(/\s/g, '')), 0) : 0);
}

/**
 * Probabilité de toucher (et de critique) une CA avec un bonus d'attaque.
 * o : {adv, dis, luck (relance des 1 : halfelin), critOn (19 pour Critique amélioré)}.
 * 20 (ou critOn+) touche toujours et est critique, 1 rate toujours.
 */
export function hitProb(bonus, ac, { adv = false, dis = false, luck = false, critOn = 20 } = {}) {
  const need = ac - bonus;
  let pHit = 0, pCrit = 0;
  for (let f = 2; f <= 20; f++) {
    if (f >= critOn) { pHit += 1 / 20; pCrit += 1 / 20; } else if (f >= need) pHit += 1 / 20;
  }
  if (luck) { pHit += pHit / 20; pCrit += pCrit / 20; } // un 1 (1 chance sur 20) est relancé
  if (adv && !dis) { pHit = 1 - (1 - pHit) ** 2; pCrit = 1 - (1 - pCrit) ** 2; } else if (dis && !adv) { pHit = pHit ** 2; pCrit = pCrit ** 2; }
  return { pHit: Math.min(1, pHit), pCrit: Math.min(1, pCrit) };
}

/**
 * Dégâts moyens par tour d'une séquence d'attaques (calcul exact par états).
 * o : { ac, luck, attacks: [{ bonus, dmg: '1d6+4', adv, dis, critOn, vex }], once: { dice: '2d6', when: 'any'|'adv' } }
 *  - vex : si l'attaque touche, la suivante a l'avantage (botte Ouverture) ;
 *  - once : dégâts une fois par tour (Attaque sournoise…) sur la première attaque qui touche et y a droit
 *    (when 'adv' : seulement si l'attaque a l'avantage, sinon toujours, ex. allié adjacent).
 * Renvoie { dpr, pHit: [par attaque, sans condition], pOnce } .
 */
export function dpr({ ac = 13, luck = false, attacks = [], once = null } = {}) {
  let states = [{ w: 1, prevHit: false, prevVex: false, used: false }];
  let total = 0;
  const pHits = [];
  const onceAvg = once ? avgDice(once.dice) : 0, onceDice = once ? avgDiceOnly(once.dice) : 0;
  let pOnce = 0;
  attacks.forEach((a, i) => {
    const avg = avgDice(a.dmg), dice = avgDiceOnly(a.dmg);
    const next = new Map();
    const push = (st) => {
      const k = `${st.prevHit}|${st.prevVex}|${st.used}`;
      const ex = next.get(k);
      if (ex) ex.w += st.w; else next.set(k, st);
    };
    let pTot = 0;
    for (const st of states) {
      const adv = !!a.adv || (st.prevHit && st.prevVex);
      const p = hitProb(a.bonus, ac, { adv, dis: !!a.dis, luck, critOn: a.critOn || 20 });
      pTot += st.w * p.pHit;
      total += st.w * (p.pHit * avg + p.pCrit * dice);
      const ok = once && !st.used && (once.when !== 'adv' || (adv && !a.dis));
      if (ok) { total += st.w * (p.pHit * onceAvg + p.pCrit * onceDice); pOnce += st.w * p.pHit; }
      push({ w: st.w * p.pHit, prevHit: true, prevVex: !!a.vex, used: st.used || !!ok });
      push({ w: st.w * (1 - p.pHit), prevHit: false, prevVex: !!a.vex, used: st.used });
    }
    pHits[i] = pTot;
    states = [...next.values()];
  });
  return { dpr: total, pHit: pHits, pOnce };
}
