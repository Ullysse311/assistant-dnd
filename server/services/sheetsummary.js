// Fiche calculée pour Claude (IA dans l'appli et connecteur MCP) : les valeurs du moteur de règles (derive), pas la
// fiche brute — CA, initiative, vitesse (et son détail quand le moteur le donne), attaques chiffrées, DD, ressources
// restantes, bonus sourcés — plus un résumé court des réserves et des registres du joueur (R6).
import { entryReadableSql, sqlParams } from '../lib/perms.js';

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : null);
// champs de « détail du calcul » exposés par le moteur (chantier B1) : repris tels quels s'ils existent
const DETAIL_KEYS = ['breakdown', 'details', 'detail', 'speedDetail', 'acDetail', 'initDetail', 'speedParts', 'acParts', 'initParts'];

/** Valeurs calculées compactes (JSON) d'une fiche, ou null si le moteur n'est pas disponible ou échoue. */
export function computed(R, sheet) {
  if (!R?.derive || !sheet) return null;
  let d;
  try { d = R.derive(sheet); } catch { return null; }
  const malus = num(d.d20malus) || 0;
  const out = {
    // initiative, sauvegardes, compétences, attaques : épuisement retiré (p. 181, « the roll is reduced by 2 times your
    // Exhaustion level »), comme la fiche ; avantage / désavantage d'initiative indiqués (audit 2.0, N8)
    level: d.level, proficiencyBonus: d.pb, ac: d.ac,
    initiative: num(d.initiative?.total) ?? (num(d.init) != null ? d.init - malus : null),
    ...(d.initiative?.adv && !d.initiative?.dis ? { initiativeAdvantage: true } : {}),
    ...(d.initiative?.dis && !d.initiative?.adv ? { initiativeDisadvantage: true } : {}),
    speed: d.speed,
    speeds: Object.fromEntries(Object.entries(d.speeds || {}).filter(([, v]) => num(v))),
    passive: d.passive,
    saves: Object.fromEntries(Object.entries(d.saves || {}).map(([k, v]) => [k, v.bonus - malus])),
    skills: Object.fromEntries(Object.entries(d.skills || {}).map(([k, v]) => [k, v.bonus - malus])),
    attacks: (d.attacks || []).map((w) => ({ name: w.nameEn || w.name || w.en, nameFr: w.name || undefined, toHit: num(w.hit) != null ? w.hit - malus : null, damage: w.dmg, type: w.type || undefined, properties: w.props || undefined, range: w.range || undefined, mastery: w.mastery || undefined })),
    spellSaveDc: d.spellDc ?? null, spellAttack: num(d.spellAttack) != null ? d.spellAttack - malus : null,
    spellSlots: (d.slots || []).map((x) => ({ level: x.level, available: x.available, max: x.max + (x.extra || 0) })),
    pactSlots: d.pact?.max ? d.pact : undefined,
    resources: (d.resources || []).map((r) => ({ name: r.en || r.nameEn || r.name, nameFr: r.fr || undefined, left: r.value, max: r.max, recover: r.recover || undefined })),
    hitDice: d.hitDice, classStats: d.classStats,
    exhaustion: d.exhaustion || 0, d20Penalty: malus || undefined, halflingLuck: d.luck || undefined,
    conditions: (d.conditions || []).map((c) => c.en || c.name || c.id), concentration: d.concentration || null,
    bonuses: (Array.isArray(sheet.bonuses) ? sheet.bonuses : []).filter((b) => b && b.target).slice(0, 40)
      .map((b) => ({ target: b.target, value: b.value, label: b.label || undefined, source: b.source || 'other', ...(b.requires ? { requires: b.requires } : {}) })),
  };
  for (const k of DETAIL_KEYS) if (d[k] != null) out[k] = d[k];
  return out;
}

/** Réserves (ressources « stock » : pain, flèches de rechange…) lues sur la fiche brute. */
export function reserves(sheet) {
  return Object.entries(sheet?.resources || {}).filter(([, r]) => r && r.kind === 'stock').slice(0, 12).map(([id, r]) => {
    const value = num(r.value) ?? num(r.stock) ?? (num(r.max) != null ? num(r.max) - (num(r.used) || 0) : null);
    return { id, name: r.nameEn || r.name || id, value, max: num(r.max) };
  });
}

/** Registres (collections) du joueur : titre, nombre de pièces, les dernières. Seulement les siens (privés ou non). */
export function registers(ctx, actor, { max = 8 } = {}) {
  const p = { cid: actor.campaignId, ...sqlParams(actor) };
  const cols = ctx.db.prepare(`SELECT e.id, e.title FROM entries e WHERE e.campaign_id = @cid AND e.type = 'collection' AND e.owner_id = @uid AND ${entryReadableSql('e')} ORDER BY e.updated_at DESC LIMIT ${Math.max(1, Math.min(20, max))}`).all(p);
  return cols.map((c) => {
    const items = ctx.db.prepare(`SELECT e.title FROM entries e WHERE e.parent_id = @pid AND e.campaign_id = @cid AND ${entryReadableSql('e')} ORDER BY e.created_at DESC`).all({ ...p, pid: c.id });
    return { title: c.title, count: items.length, latest: items.slice(0, 3).map((x) => x.title) };
  });
}

/** Texte court des réserves et registres (pour le contexte de Claude). */
export function reservesText(rs, regs) {
  const lines = [];
  for (const r of rs) lines.push(`- reserve ${r.name}: ${r.value ?? '?'}${r.max != null ? ` (gauge ${r.max})` : ''}`);
  for (const g of regs) lines.push(`- register "${g.title}": ${g.count} item(s)${g.latest.length ? `, latest: ${g.latest.join('; ')}` : ''}`);
  return lines.join('\n');
}
