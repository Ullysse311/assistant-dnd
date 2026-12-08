/* Dés 3D (3.0, VP4) : d'un jet du serveur à la scène qui roule. Module pur (aucun DOM), testé sous Node.
   - planDes(faces) : les dés lancés en 3D, dans l'ordre des faces du moteur (le même plan partout : même graine, même
     nombre de dés, donc même trajectoire chez le lanceur, chez les autres et sur l'écran de table) ; d% = deux d10
     (dizaines et unités) ; les dés d'autres formes (d2, d3…) restent sur la carte ;
   - graineDe(jet) : la graine tirée par le serveur, sinon une graine stable tirée de l'identifiant (ancien jet) ;
   - trajet(jet) : plan, simulation et rotation de symétrie de chaque dé (geometrie.js guider) ; chaque dé montre en haut
     la valeur du serveur. Le client ne calcule jamais un résultat : il ne fait que le montrer. */
import { simuler } from './physique.js';
import { guider, solide } from './geometrie.js';

/** Formes lancées en 3D. */
export const FORMES = [4, 6, 8, 10, 12, 20];
/** Au plus 12 dés en 3D (les autres restent sur la carte du jet). */
export const MAX_3D = 12;

/**
 * Plan d'un jet : [{ type (solide), kind ('d4'…'d20', 'pct10' dizaines du d%, 'pct1' unités du d%), label (étiquette qui
 * doit finir en haut, 1 à n), value (valeur du moteur), face (index dans faces), x (dé écarté), n (soustrait) }].
 */
export function planDes(faces = []) {
  const out = [];
  (Array.isArray(faces) ? faces : []).forEach((f, i) => {
    const F = Number(f?.f), v = Number(f?.v);
    if (!Number.isInteger(v) || v < 1) return;
    const base = { value: v, face: i, x: !!f.x, n: !!f.n };
    if (F === 100) {
      if (v > 100 || out.length + 2 > MAX_3D) return;
      const units = v % 10, tens = (v - units) % 100;
      out.push({ ...base, type: 10, kind: 'pct10', label: tens === 0 ? 10 : tens / 10 });
      out.push({ ...base, type: 10, kind: 'pct1', label: units === 0 ? 10 : units });
    } else if (FORMES.includes(F) && v <= F && out.length < MAX_3D) out.push({ ...base, type: F, kind: `d${F}`, label: v });
  });
  return out;
}

/** Texte d'une étiquette d'un dé (le d% a ses dizaines « 00 » à « 90 » et ses unités « 0 » à « 9 »). */
export function texteEtiquette(kind, l) {
  if (kind === 'pct10') return l === 10 ? '00' : `${l}0`;
  if (kind === 'pct1') return l === 10 ? '0' : String(l);
  return String(l);
}
/** 6 et 9 soulignés sur les dés où ils se confondent (d8 et plus, unités du d%). */
export const souligne = (kind, text) => (text === '6' || text === '9') && kind !== 'd6' && kind !== 'd4';

/** Petit hachage stable (FNV-1a) d'une chaîne, pour la graine d'un jet qui n'en a pas (ancien jet, jet hors ligne). */
export function hachage(s) { let h = 2166136261; for (const ch of String(s || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
/** Graine d'un jet (forme de l'historique, de l'écran de table ou réponse du serveur). */
export function graineDe(jet = {}) {
  const s = jet?.seed ?? jet?.result?.seed;
  if (Number.isSafeInteger(s) && s > 0) return s;
  return hachage(jet?.id || jet?.t || jet?.result?.t || 'jet') || 1;
}
/** Faces d'un jet, quelle que soit sa forme ({ faces } de l'écran de table, { result: { faces } } de l'historique). */
export function facesDe(jet = {}) {
  const f = Array.isArray(jet?.faces) ? jet.faces : Array.isArray(jet?.result?.faces) ? jet.result.faces : [];
  return f;
}

const memo = new Map();
/**
 * Trajet complet d'un jet : { plan, sim, sym (rotation de symétrie de chaque dé), seed }. Mis en cache (le même jet rejoué
 * au ralenti ne se recalcule pas). null si aucun dé ne roule en 3D.
 */
export function trajet(jet) {
  const plan = planDes(facesDe(jet));
  if (!plan.length) return null;
  const seed = graineDe(jet);
  const key = `${seed}:${plan.map((d) => `${d.kind}=${d.label}`).join(',')}`;
  if (memo.has(key)) return memo.get(key);
  const sim = simuler(plan.map((d) => d.type), seed);
  const sym = plan.map((d, i) => Math.max(0, guider(d.type, d.label, sim.landed[i])));
  const out = { plan, sim, sym, seed };
  memo.set(key, out);
  if (memo.size > 24) memo.delete(memo.keys().next().value);
  return out;
}

/** Valeur montrée en haut par le dé i d'un trajet (contrôle : c'est toujours l'étiquette du plan). */
export function valeurEnHaut(t, i) {
  const d = t.plan[i];
  const s = solide(d.type);
  const p = s.perm[t.sym[i]];
  const top = t.sim.landed[i];
  return s.labels[p.indexOf(top)];
}
