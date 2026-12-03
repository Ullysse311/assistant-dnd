/* Sorts (web/data/srd-sorts.json) : temps d'incantation, rituel, portée, composantes, composante matérielle, durée et
   concentration recopiés des en-têtes des sorts du SRD 5.2.1 (p. 107-175) ; mots collés de l'import d'origine corrigés ;
   nom FR de Vitriolic Sphere (VF 2024). Audit : D9, D10, D11, D21, E5. Les descriptions restent celles des données
   (elles correspondent au SRD, à part les mots corrigés ici). */
import { parseSpells } from './parse.mjs';

/** Mots collés par l'import d'origine (tiret ou tiret cadratin de fin de ligne perdu) → texte du SRD. */
export const SPELL_TEXT_FIXES = [
  ['survivalits head, for instance-the spell', 'survival—its head, for instance—the spell'],
  ['10-footby-20-foot', '10-foot-by-20-foot'], ['40-foothigh', '40-foot-high'], ['Fiendwhich', 'Fiend—which'],
  ['personlook', 'person—look'], ['longdead', 'long-dead'], ['ninecourse', 'nine-course'],
  ['10foot', '10-foot'], ['100foot', '100-foot'], ['non-magical', 'nonmagical'],
];
/** Noms FR corrigés (VF 2024, AideDD). */
export const SPELL_FR = { 'vitriolic-sphere': 'Sphère de vitriol' };

export function fixSpells(data, ctx) {
  const { srd, keyOf, log } = ctx;
  const pdf = parseSpells(srd.lines);
  for (const x of data) {
    const p = pdf.get(keyOf(x.n));
    if (!p) { log(`sort absent du PDF : ${x.n}`); continue; }
    x.lvl = p.lvl; x.sch = p.sch; x.cls = p.cls; x.ct = p.ct; x.rit = p.rit; x.rng = p.rng;
    x.cmp = p.cmp; x.mat = p.mat; x.dur = p.dur; x.conc = p.conc;
    for (const k of ['d', 'hl']) {
      if (!x[k]) continue;
      for (const [a, b] of SPELL_TEXT_FIXES) x[k] = x[k].split(a).join(b);
    }
    if (SPELL_FR[x.id]) x.fr = SPELL_FR[x.id];
  }
  const have = new Set(data.map((x) => keyOf(x.n)));
  for (const [k, p] of pdf) if (!have.has(k)) log(`sort du PDF absent des données : ${p.name}`);
  return data;
}
