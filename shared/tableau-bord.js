/* Tableau de bord personnel (3.1, JO7) : statistiques pures, partagées par le serveur (services/tableaubord.js) et les
   tests. Entrées : MES jets (résultats JSON de dice_rolls, secrets compris) et l'historique de MES personnages (fiches
   d'avant chaque geste, character_revisions, avec leur libellé). En attendant le journal de BK4, c'est l'historique
   existant qui sert : il garde les 200 derniers gestes de chaque fiche. */

/** Dés suivis (le moteur note un d% comme un d100). */
export const DES = [4, 6, 8, 10, 12, 20, 100];
/** Jets d'un dé avant de pouvoir le dire « maudit » (moyenne sous l'attendue). */
export const MAUDIT_MIN = 10;

/** Moyenne attendue d'un dé à f faces (dé équilibré) : (f + 1) / 2. */
export const attendue = (f) => (Number(f) + 1) / 2;
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Statistiques des jets : par dé (nombre, moyenne réelle, attendue, écart), critiques des d20, dégâts infligés.
 * Tous les dés tirés comptent, ceux écartés par l'avantage aussi (ils ont roulé).
 * @param {any[]} resultats résultats des jets (JSON de dice_rolls.result)
 */
export function statsJets(resultats) {
  /** @type {Map<number, { n: number, somme: number, compte: number[] }>} */
  const par = new Map(DES.map((f) => [f, { n: 0, somme: 0, compte: Array(f).fill(0) }]));
  let tests = 0, nat20 = 0, nat1 = 0, coups = 0, inflige = 0, max = 0, jets = 0;
  for (const r of resultats) {
    if (!r || typeof r !== 'object') continue;
    jets++;
    for (const x of Array.isArray(r.faces) ? r.faces : []) {
      const f = Number(x?.f), v = Number(x?.v);
      const p = par.get(f);
      if (!p || !Number.isInteger(v) || v < 1 || v > f) continue;
      p.n++; p.somme += v; p.compte[v - 1]++;
    }
    if (r.nat != null) { tests++; if (r.nat20 || Number(r.nat) === 20) nat20++; if (r.nat1 || Number(r.nat) === 1) nat1++; }
    if ((r.kind === 'damage' || r.nature === 'damage') && Number.isFinite(Number(r.total)) && Number(r.total) > 0) {
      coups++; inflige += Number(r.total); max = Math.max(max, Number(r.total));
    }
  }
  const des = DES.map((f) => {
    const p = par.get(f) || { n: 0, somme: 0, compte: [] };
    const moyenne = p.n ? r2(p.somme / p.n) : null;
    return { f, n: p.n, moyenne, attendue: attendue(f), ecart: moyenne == null ? null : r2(moyenne - attendue(f)), compte: p.compte };
  });
  // dé maudit : celui dont la moyenne est le plus en dessous de l'attendue (en proportion), avec assez de jets
  const candidats = des.filter((d) => d.n >= MAUDIT_MIN && d.moyenne != null && d.moyenne < d.attendue);
  const maudit = candidats.length ? candidats.reduce((a, b) => ((b.moyenne / b.attendue) < (a.moyenne / a.attendue) ? b : a)) : null;
  return {
    jets, des,
    crits: { tests, nat20, nat1 },
    degats: { coups, inflige, max },
    maudit: maudit ? { f: maudit.f, n: maudit.n, moyenne: maudit.moyenne, attendue: maudit.attendue } : null,
  };
}

/**
 * Dégâts et soins reçus d'après l'historique d'une fiche : écarts de PV (actuels + temporaires) d'une version à la
 * suivante, quand le maximum ne change pas (une montée de niveau ou un repos long ne comptent pas comme des soins).
 * @param {any[]} fiches versions successives de la fiche, de la plus ancienne à l'actuelle
 */
export function pvRecus(fiches) {
  let recus = 0, soins = 0, chutes = 0;
  const pv = (s) => { const h = s?.hp || {}; const max = Number(h.max) || 0; const cur = Math.max(0, Math.min(max || Infinity, Number(h.current ?? max) || 0)); return { max, cur, tot: cur + Math.max(0, Number(h.temp) || 0) }; };
  for (let i = 1; i < fiches.length; i++) {
    const a = pv(fiches[i - 1]), b = pv(fiches[i]);
    if (!a.max || a.max !== b.max) continue;
    if (b.tot < a.tot) { recus += a.tot - b.tot; if (b.cur === 0 && a.cur > 0) chutes++; } else if (b.cur > a.cur) soins += b.cur - a.cur;
  }
  return { recus, soins, chutes };
}

/** Nom du sort d'un libellé de l'historique (« Sort : X · niveau 2 », « Sort mineur : X », « Spell: X · level 2 », « Cantrip: X »). */
export function sortDuLibelle(label) {
  const m = /^(?:Sort mineur|Sort|Spell|Cantrip)\s?:\s+(.+?)(?:\s·\s(?:niveau|level)\s\d+)?$/.exec(String(label || '').trim());
  return m ? m[1].slice(0, 80) : null;
}

/** Sorts les plus lancés (au plus n), d'après les libellés de l'historique. */
export function sortsFavoris(labels, n = 5) {
  const c = new Map();
  for (const l of labels) { const s = sortDuLibelle(l); if (s) c.set(s, (c.get(s) || 0) + 1); }
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([nom, fois]) => ({ nom, fois }));
}
