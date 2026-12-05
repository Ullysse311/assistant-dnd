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
 * Lance une expression. o : {adv, dis, luck, crit, critOn, label, rng, now, lang, kind, given, dice, minD20, minDie, floor}.
 * Le premier « 1d20 » est le dé de test : avantage, désavantage et Luck s'y appliquent.
 * crit : coup critique, tous les dés de dégâts sont doublés (pas les modificateurs).
 * kind : 'attack' | 'check' | 'save' | 'death' | 'init' | 'damage'. Le 20 naturel (coup critique) et le 1 naturel
 *   (échec automatique) ne concernent que les jets d'attaque (SRD 5.2.1 p. 7) : `crit`/`fumble` ne sont vrais que pour
 *   kind 'attack' (ou kind absent : comportement historique). `nat20`/`nat1` signalent toujours le dé naturel.
 * Dés physiques : given = [n] (ou [n1, n2] en avantage/désavantage) remplace le d20 ; dice = [valeurs] remplace,
 *   dans l'ordre, les autres dés. Avec Luck et un 1 fourni, on ne relance pas : offers contient 'luck-reroll'
 *   (Halfling Luck, p. 85 : « you can reroll the die » → proposé).
 * minD20 : un d20 de 1 à minD20−1 compte comme minD20 (Reliable Talent, p. 63). minDie : un dé de dégâts sous minDie
 *   compte comme minDie (Great Weapon Fighting, p. 88). floor : total minimal (Indomitable Might, p. 30).
 * faces (affichage des dés, écran de table) : [{ f, v, x?, n? }] dans l'ordre du détail ; x = dé écarté (avantage,
 *   désavantage, 1 relancé par la Chance, dés non gardés de « kh/kl ») ; n = dé soustrait.
 */
export function roll(expr, o = {}) {
  const terms = parse(expr, o.lang);
  const R = typeof o.rng === 'function' ? o.rng : defaultRand;
  const en = o.lang === 'en';
  const given = Array.isArray(o.given) ? o.given.map(Number) : null;
  const dice = Array.isArray(o.dice) ? o.dice.map(Number) : [];
  if (given) {
    if (!given.length || given.length > 2 || given.some((n) => !Number.isInteger(n) || n < 1 || n > 20)) {
      throw new RuleError(en ? 'A d20 rolls between 1 and 20.' : 'Le d20 donne un résultat entre 1 et 20.', 'd20-range');
    }
  }
  let total = 0, nat = null, d20Used = false, di = 0;
  const parts = [], notes = [], offers = [], faces = [];
  for (const t of terms) {
    if (t.k === 'c') { total += t.v; parts.push(String(t.v)); continue; }
    if (t.f === 20 && t.n === 1 && !t.keep && !d20Used) {
      d20Used = true;
      const advMode = (o.adv && !o.dis) || (o.dis && !o.adv);
      let r, shown;
      const d20 = []; // faces du dé de test (deux en avantage ou désavantage, plus un 1 relancé par la Chance)
      if (given) {
        const [a, b] = given;
        if (advMode && b !== undefined) {
          r = o.adv ? Math.max(a, b) : Math.min(a, b); shown = `${a}|${b}→${r}`;
          const drop = a === r ? 1 : 0;
          d20.push({ f: 20, v: a, ...(drop === 0 ? { x: true } : {}) }, { f: 20, v: b, ...(drop === 1 ? { x: true } : {}) });
        } else { r = a; shown = String(a); d20.push({ f: 20, v: a }); }
        if (o.luck && given.includes(1)) offers.push('luck-reroll');
      } else {
        const one = () => {
          let x = R(20);
          if (o.luck && x === 1) { const x2 = R(20); notes.push(en ? `Luck: rerolled a 1 → ${x2}` : `Luck (Chance) : 1 relancé → ${x2}`); d20.push({ f: 20, v: 1, x: true }); x = x2; }
          const face = { f: 20, v: x };
          d20.push(face);
          return [x, face];
        };
        const [r1, f1] = one();
        r = r1; shown = String(r);
        if (advMode) {
          const [r2, f2] = one();
          const keep = o.adv ? Math.max(r1, r2) : Math.min(r1, r2);
          shown = `${r1}|${r2}→${keep}`;
          r = keep;
          (r1 === keep ? f2 : f1).x = true;
        }
      }
      faces.push(...d20);
      nat = r;
      let used = r;
      if (o.minD20 && r < o.minD20) { used = o.minD20; notes.push(en ? `Reliable Talent: ${r} counts as ${used}` : `Reliable Talent (Savoir-faire) : ${r} compte pour ${used}`); }
      total += t.s * used; parts.push(`d20(${shown})`);
      continue;
    }
    const n = o.crit && !t.keep ? t.n * 2 : t.n;
    const rs = Array.from({ length: n }, () => {
      let v = di < dice.length ? dice[di++] : R(t.f);
      if (!Number.isInteger(v) || v < 1 || v > t.f) throw new RuleError(en ? `A d${t.f} rolls between 1 and ${t.f}.` : `Un d${t.f} donne un résultat entre 1 et ${t.f}.`, 'die-range');
      if (o.minDie && v < o.minDie) v = o.minDie;
      return v;
    });
    let kept = rs;
    let keptIx = null;
    if (t.keep) {
      kept = [...rs].sort((a, b) => (t.keep.hi ? b - a : a - b)).slice(0, t.keep.n);
      keptIx = new Set(rs.map((v, i) => [v, i]).sort((a, b) => (t.keep.hi ? b[0] - a[0] : a[0] - b[0])).slice(0, t.keep.n).map(([, i]) => i));
    }
    rs.forEach((v, i) => faces.push({ f: t.f, v, ...(keptIx && !keptIx.has(i) ? { x: true } : {}), ...(t.s < 0 ? { n: true } : {}) }));
    const sum = kept.reduce((a, b) => a + b, 0);
    total += t.s * sum;
    parts.push(`${t.s < 0 ? '−' : ''}${n}d${t.f}${t.keep ? (t.keep.hi ? 'kh' : 'kl') + t.keep.n : ''}(${rs.join('+')}${t.keep ? ' → ' + sum : ''})`);
  }
  if (o.floor !== undefined && o.floor !== null && total < o.floor) {
    notes.push(en ? `Indomitable Might: ${total} → ${o.floor}` : `Indomitable Might (Puissance indomptable) : ${total} → ${o.floor}`);
    total = o.floor;
  }
  const critOn = o.critOn || 20;
  const attackish = o.kind === undefined || o.kind === null || o.kind === 'attack';
  return {
    expr: String(expr), total, nat, crit: attackish && nat !== null && nat >= critOn, fumble: attackish && nat === 1,
    nat20: nat === 20, nat1: nat === 1, ...(o.kind ? { kind: o.kind } : {}), ...(offers.length ? { offers } : {}),
    detail: parts.join(' + '), notes, faces,
    adv: !!o.adv, dis: !!o.dis, critDmg: !!o.crit, label: o.label || '', t: o.now || new Date().toISOString(),
  };
}

/**
 * Savage Attacker (don d'origine, SRD 5.2.1 p. 87) : une fois par tour, on lance deux fois les dés de dégâts de l'arme
 * et on garde l'un des deux jets (le meilleur est proposé). Les modificateurs ne sont comptés qu'une fois.
 * Renvoie { first, second, best: 'first'|'second', total } ; o : comme roll() (crit, rng, dice…).
 */
export function savageRoll(expr, o = {}) {
  const first = roll(expr, { ...o, kind: 'damage' });
  const second = roll(expr, { ...o, kind: 'damage', dice: Array.isArray(o.dice2) ? o.dice2 : undefined });
  const best = second.total > first.total ? 'second' : 'first';
  return { first, second, best, total: best === 'second' ? second.total : first.total };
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
