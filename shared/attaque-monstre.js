/* Tour de monstre en un geste (3.0, lot 4, MJ2 ; chantier combat-direct) : logique pure partagée par le serveur (qui tire
   les dés et applique) et le client (qui montre les actions du bloc de stats). Aucun dé n'est tiré par le client : il ne
   fait que lister ce que le serveur saura jouer.
   - actionsDuBloc(bloc) : actions du bloc de stats (actions, actions bonus, actions légendaires) classées en attaque
     (jet pour toucher + dégâts, lus par parseAttack de shared/creatures.js), effet à sauvegarde (zone : zoneFromText de
     shared/zone.js) ou capacité à jouer à la main ; nombre d'attaques de la Multiattaque quand le texte le dit ;
   - jetAttaque, touche, partiesDegats, degatsCreature : un jet d'attaque (avantage, désavantage, 20 naturel = critique,
     1 naturel = raté, SRD 5.2.1 p. 9), les dégâts par type (critique : dés doublés), puis immunité, résistance et
     vulnérabilité de la cible type par type (même règle que les dégâts de zone), PV temporaires d'abord.
   Formats 2024 (« Melee Attack Roll: +4 ») et 2014 (« Melee Weapon Attack: +4 to hit ») : toutes les versions de règles. */
import { parseAttack, damageExpr } from './creatures.js';
import { zoneFromText, damageMods, zoneDamage } from './zone.js';
import { baseName } from './monsteruses.js';
import { roll as rollDice } from './rules/dice.js';

export const TOUR_LIMITES = Object.freeze({ cibles: 8, repetitions: 4, garde: 5 });

const MOTS = { one: 1, two: 2, three: 3, four: 4, five: 5, deux: 2, trois: 3, quatre: 4, cinq: 5 };
/**
 * Nombre d'attaques de la Multiattaque qui citent cette action (« makes two attacks, using Scimitar… », « makes three
 * Rend attacks »), ou 1. Lu dans le texte seulement : rien n'est deviné au-delà de 4.
 */
export function multiattaque(bloc, nom) {
  const row = (Array.isArray(bloc?.ac_) ? bloc.ac_ : []).find((r) => Array.isArray(r) && /^multiattack/i.test(String(r[0] || '')));
  if (!row) return 1;
  const txt = String(row[1] || '');
  const base = baseName(nom).toLowerCase();
  if (!base || !txt.toLowerCase().includes(base)) return 1;
  // « makes two Bite attacks and one Claw attack » : le nombre qui précède le nom de l'action, sinon le premier nombre
  const near = new RegExp(`\\b(one|two|three|four|five|\\d)\\s+(?:\\w+\\s+){0,2}?${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').exec(txt);
  const first = /\bmakes?\s+(one|two|three|four|five|\d)\b/i.exec(txt);
  const m = near || first;
  if (!m) return 1;
  const n = MOTS[m[1].toLowerCase()] ?? Number(m[1]);
  return Number.isFinite(n) ? Math.max(1, Math.min(TOUR_LIMITES.repetitions, n)) : 1;
}

/**
 * Actions jouables d'un bloc de stats : [{ k (clé stable), nom, liste: 'ac_'|'ba'|'la', genre: 'attaque'|'zone'|'autre',
 * att?, zone?, fois (Multiattaque), texte }]. Les actions légendaires gardent leur nom complet (coût lu par
 * legendaryCost) ; la ligne « Legendary Action Uses » et la Multiattaque elle-même ne sont pas des actions à jouer.
 */
export function actionsDuBloc(bloc) {
  const out = [];
  const seen = new Set();
  for (const liste of ['ac_', 'ba', 'la']) {
    for (const row of Array.isArray(bloc?.[liste]) ? bloc[liste] : []) {
      if (!Array.isArray(row) || !row[0]) continue;
      const nom = String(row[0]).slice(0, 80);
      if (/^legendary action uses/i.test(nom) || /^multiattack/i.test(nom)) continue;
      const texte = String(row[1] || '');
      let k = `${liste}:${baseName(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 60);
      while (seen.has(k)) k += '+';
      seen.add(k);
      const att = parseAttack(nom, texte);
      if (att && att.dmg) { out.push({ k, nom, liste, genre: 'attaque', att, fois: liste === 'ac_' ? multiattaque(bloc, nom) : 1, texte: texte.slice(0, 400) }); continue; }
      const zone = zoneFromText(texte);
      if (zone && zone.ab && zone.dc) { out.push({ k, nom, liste, genre: 'zone', zone, fois: 1, texte: texte.slice(0, 400) }); continue; }
      out.push({ k, nom, liste, genre: 'autre', fois: 1, texte: texte.slice(0, 400) });
    }
  }
  return out;
}

/**
 * Jet d'attaque : d20 (deux avec avantage ou désavantage, qui s'annulent) + bonus. rng(n) → 1..n.
 * Rend { d20s, nat, total, crit, rate } : 20 naturel = coup critique, 1 naturel = raté quoi qu'il arrive (SRD p. 9).
 */
export function jetAttaque(bonus, { mode = null, rng }) {
  const one = () => rng(20);
  const d20s = mode === 'adv' || mode === 'dis' ? [one(), one()] : [one()];
  const nat = mode === 'adv' ? Math.max(...d20s) : mode === 'dis' ? Math.min(...d20s) : d20s[0];
  return { d20s, nat, total: nat + (Number(bonus) || 0), crit: nat === 20, rate: nat === 1 };
}
/** L'attaque touche-t-elle ? CA inconnue (null) : on la tient pour touchée, et on le dit (acInconnue). */
export function touche(jet, ca) {
  if (jet.rate) return false;
  if (jet.crit) return true;
  if (ca === null || ca === undefined || !Number.isFinite(Number(ca))) return true;
  return jet.total >= Number(ca);
}
/**
 * Dégâts d'une attaque touchée, par partie (type) : [{ n, type, detail }]. Critique : dés doublés (damageExpr). Une partie
 * sans dés (« Hit: 1 Slashing damage ») vaut son nombre.
 */
export function partiesDegats(att, { crit = false, rng, lang = 'fr' }) {
  const parts = [{ dmg: att.dmg, type: att.type || null }, ...(att.plus || []).map((p) => ({ dmg: p.dmg, type: p.type || null }))].filter((p) => p.dmg);
  return parts.map((p) => {
    const expr = damageExpr({ dmg: p.dmg }, { crit });
    let n = 0, detail = '';
    try { const r = rollDice(expr, { rng: (f) => rng(Math.max(1, f)), lang }); n = Math.max(0, r.total); detail = String(r.detail || r.total); } catch { n = Math.max(0, Number.parseInt(p.dmg, 10) || 0); detail = String(n); }
    return { n, type: p.type, detail, expr };
  });
}
/**
 * Dégâts subis par une créature (bloc de stats : imm, res, vul) : chaque partie avec ses modificateurs, puis total.
 * Rend { total, parts: [{ n, type, mod: 'imm'|'res'|'vul'|null, pris }] }.
 */
export function degatsCreature(parts, bloc) {
  let total = 0;
  const out = (parts || []).map((p) => {
    const m = damageMods(bloc, p.type);
    const pris = zoneDamage(p.n, { ok: false, ...m });
    total += pris;
    const mod = m.imm ? 'imm' : m.res && !m.vul ? 'res' : m.vul && !m.res ? 'vul' : null;
    return { n: p.n, type: p.type, mod, pris };
  });
  return { total, parts: out };
}
/**
 * PV d'une créature après des dégâts : PV temporaires d'abord (SRD p. 17), puis les PV, jamais sous 0.
 * hp : { current, max, temp? } → { hp (nouveau), perdus (PV réellement perdus), temp (PV temporaires absorbés) }.
 */
export function appliquerPv(hp, n) {
  const dmg = Math.max(0, Math.trunc(Number(n) || 0));
  const temp = Math.max(0, Number(hp?.temp) || 0);
  const absorbe = Math.min(temp, dmg);
  const reste = dmg - absorbe;
  const before = Number(hp?.current) || 0;
  const current = Math.max(0, before - reste);
  const out = { current, max: hp?.max ?? current };
  if (temp - absorbe > 0) out.temp = temp - absorbe;
  return { hp: out, perdus: before - current, temp: absorbe };
}
