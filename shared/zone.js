/* Dégâts de zone en un geste (2.3, lot « Soirée de jeu », M3) : logique pure partagée par le serveur et le client.
   Un seul jet de dégâts pour toutes les cibles (SRD 5.2.1) ; chaque créature fait sa sauvegarde ; réussite : moitié
   (ou rien) ; puis immunité, résistance (moitié, arrondi inférieur) et vulnérabilité (double), dans cet ordre. Les
   personnages des joueurs reçoivent la sauvegarde comme une demande de jet et subissent les dégâts sur leur fiche
   (qui applique leurs propres résistances). */
import { DAMAGE_TYPES } from './i18n-terms.js';

export const ZONE_LIMITS = { targets: 40, name: 60, keep: 5, expr: 40 };
export const SAVE_ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Immunité, résistance, vulnérabilité d'une créature à un type de dégâts, lues dans son bloc de stats (imm, res, vul :
 * « Fire, Poison », « Bludgeoning, Piercing, and Slashing from nonmagical attacks »). Un sort est magique : une
 * résistance réservée aux attaques non magiques ne compte pas. Noms anglais ou français (contenu maison collé).
 */
export function damageMods(m, type) {
  const dt = DAMAGE_TYPES.find((d) => d.id === type);
  const out = { imm: false, res: false, vul: false };
  if (!m || !dt) return out;
  const words = [dt.en, dt.fr].map(fold);
  const has = (txt) => String(txt || '').split(/;|\n/).some((seg) => {
    const f = fold(seg);
    if (/nonmagical|non-magical|non magiques?|that aren'?t silvered|not made with|qui ne sont pas magiques/.test(f)) return false;
    return words.some((w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(f));
  });
  out.imm = has(m.imm); out.res = has(m.res); out.vul = has(m.vul);
  return out;
}

/** Dégâts d'une cible : total du jet, sauvegarde réussie ou non, moitié si réussie, modificateurs de la créature. */
export function zoneDamage(total, { ok = false, half = true, imm = false, res = false, vul = false } = {}) {
  const t = Math.max(0, Math.trunc(Number(total) || 0));
  let n = ok ? (half ? Math.floor(t / 2) : 0) : t;
  if (imm) return 0;
  if (res) n = Math.floor(n / 2);
  if (vul) n *= 2;
  return n;
}

/**
 * Dégâts dus par un personnage : sans sauvegarde, le total ; avec, selon sa réponse à la demande de jet (success 1/0),
 * null tant qu'il n'a pas répondu. La fiche applique ensuite ses résistances.
 */
export function pcDue(zone, success) {
  if (!zone) return null;
  if (!zone.ab) return zoneDamage(zone.total, { ok: false });
  if (success === null || success === undefined) return null;
  return zoneDamage(zone.total, { ok: !!success, half: zone.half !== false });
}

const AB_EN = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
/**
 * Effet de zone lu dans le texte d'une action de bloc de stats (souffle, aura…), pour préremplir la feuille :
 * 2024 « Dexterity Saving Throw: DC 21, … Failure: 59 (17d6) Fire damage. Success: Half damage. » ;
 * 2014 « … must make a DC 21 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much
 * damage on a successful one. » → { ab, dc, expr, type, half } (champs absents : null), ou null sans rien d'utile.
 */
export function zoneFromText(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  let ab = null, dc = null, expr = null, type = null, half = false;
  let m = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC (\d+)/i.exec(s) || null;
  if (m) { ab = AB_EN[m[1].toLowerCase()]; dc = Number(m[2]); } else if ((m = /DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/i.exec(s))) { ab = AB_EN[m[2].toLowerCase()]; dc = Number(m[1]); }
  const d = /(?:Failure:\s*)?\d+ \((\d+d\d+(?:\s*[+−-]\s*\d+)?)\) (\w+) damage/i.exec(s);
  if (d) { expr = d[1].replace(/\s+/g, '').replace('−', '-'); const dt = DAMAGE_TYPES.find((x) => x.en.toLowerCase() === d[2].toLowerCase()); type = dt ? dt.id : null; }
  if (/Success:\s*Half damage|half as much damage on a successful/i.test(s)) half = true;
  if (!expr && !ab) return null;
  return { ab, dc, expr, type, half: ab ? half : false };
}
