// Connecteur Claude 2.4 (lot 4, J3) : les créatures du personnage (familier, destrier, formes de la Forme sauvage,
// morts-vivants animés, autre créature). Lecture seule : les gestes passent par character_action (creatureAdd,
// creatureHp, creatureCond, creatureSet, creatureRemove), avec les mêmes droits que l'appli (le joueur, et le MJ pour
// ces seules actions) ; les jets d'attaque par roll_dice. Même règle que server/mcp/tools.js : services seulement,
// logique partagée (shared/creatures.js), jamais recopiée. Aucune marque.
import { z } from 'zod';
import * as characters from '../services/characters.js';
import { CONDITIONS, DAMAGE_TYPES } from '../../shared/i18n-terms.js';
import { KIND_NAMES, TYPE_NAMES, creatureName, creatureHpState, attackBonus, attackExpr, damageExpr, wildFormOf, crText } from '../../shared/creatures.js';
import { derive } from '../../shared/rules/character.js';
import { distText } from './v2.js';

export const TITLES_CR = {
  list_creatures: { fr: 'Créatures d’un personnage', en: 'A character’s creatures' },
};

const DESC = {
  en: {
    list_creatures: 'List the creatures attached to a character (familiar, steed, Wild Shape forms, animated undead, other creature): kind, Hit Points, AC, speeds, conditions, whether it is in its Wild Shape form, and its attacks with the attack roll and damage dice ready for roll_dice. Without character_id: the creatures of your own active characters. Read-only. To act: character_action with creatureHp {id, op: damage|heal|temp|set, amount}, creatureCond {id, cond, on}, creatureSet, creatureAdd, creatureRemove (the GM may run these on a player’s character); Wild Shape into a known form: character_action feature {id: "wild-shape", creature: id}.',
    lc_char: 'Id of the character (optional: your active characters)',
  },
  fr: {
    list_creatures: 'Liste les créatures rattachées à un personnage (familier, destrier, formes de la Forme sauvage, morts-vivants animés, autre créature) : genre, points de vie, CA, vitesses, états, forme sauvage prise ou non, et ses attaques avec le jet d’attaque et les dés de dégâts prêts pour roll_dice. Sans character_id : les créatures de tes personnages actifs. Lecture seule. Pour agir : character_action avec creatureHp {id, op: damage|heal|temp|set, amount}, creatureCond {id, cond, on}, creatureSet, creatureAdd, creatureRemove (le MJ peut les faire sur le personnage d’un joueur) ; prendre une forme connue : character_action feature {id: "wild-shape", creature: id}.',
    lc_char: 'Identifiant du personnage (facultatif : tes personnages actifs)',
  },
};

/** Enregistre list_creatures. K : mêmes outils que registerV3 (server/mcp/tools.js). */
export function registerCreatures(K) {
  const { ctx, lang, T, tool, ok, actorIn, actorForCharacter, campaignArg, RO } = K;
  const D = DESC[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const C = L(' : ', ': ');
  const pair = (p) => (p ? T(p[0], p[1]) : ''); // termes de jeu : réglage du compte (« Familiar (Familier) »)
  const condName = (id) => { const x = CONDITIONS.find((y) => y.id === id); return x ? T(x.en, x.fr) : id; };
  const typeName = (id) => { const x = DAMAGE_TYPES.find((y) => y.id === id); return x ? T(x.en, x.fr) : id; };
  const hpWord = (s) => ({ unhurt: L('indemne', 'unhurt'), hurt: L('blessée', 'hurt'), bloodied: T('Bloodied', 'En péril'), down: L('hors de combat', 'down') }[s] || '');
  const ft = (n) => distText(Number(n) || 0, lang);
  const speeds = (st) => Object.entries(st?.speeds || {}).filter(([, v]) => Number(v) > 0)
    .map(([k, v]) => (k === 'walk' ? ft(v) : `${L({ fly: 'vol', swim: 'nage', climb: 'escalade', burrow: 'fouissement' }[k] || k, k)} ${ft(v)}`)).join(', ');

  /** Lignes d'une créature (fiche complète) et son objet structuré. */
  function creatureLines(c, sheet) {
    const d = (() => { try { return derive(sheet); } catch { return null; } })();
    const wf = wildFormOf(sheet);
    const name = creatureName(c, lang);
    const sub = [pair(KIND_NAMES[c.kind]), c.type ? pair(TYPE_NAMES[c.type]) : '', c.kind === 'steed' && c.level ? L(`niveau ${c.level}`, `level ${c.level}`) : '', c.stats?.cr != null && c.kind !== 'steed' ? `${L('FP', 'CR')} ${crText(c.stats.cr)}` : ''].filter(Boolean).join(' · ');
    const hp = c.hp ? `${L('PV', 'HP')} ${c.hp.current}/${c.hp.max}${c.hp.temp ? ` (+${c.hp.temp} ${L('temp.', 'temp')})` : ''}${hpWord(creatureHpState(c)) ? ` — ${hpWord(creatureHpState(c))}` : ''}` : '';
    const flags = [c.active === false ? L('renvoyée', 'dismissed') : '', wf?.creature?.id === c.id ? L('forme prise', 'form assumed') : ''].filter(Boolean);
    const out = [`- **${name}** (\`${c.id}\`) — ${[sub, hp, `${L('CA', 'AC')} ${c.ac}`, speeds(c.stats)].filter(Boolean).join(' · ')}${flags.length ? ` — ${flags.join(', ')}` : ''}`];
    if (c.conditions?.length) out.push(`  - ${L('États', 'Conditions')}${C}${c.conditions.map(condName).join(', ')}`);
    const attacks = (c.stats?.atk || []).map((a) => {
      const hit = attackExpr(a, { spellAttack: d?.spellAttack });
      const dmg = damageExpr(a);
      const types = [a.type, ...(a.plus || []).map((p) => p.type)].filter(Boolean).map(typeName).join(' + ');
      return { name: a.n, hit: attackBonus(a, { spellAttack: d?.spellAttack }), attackRoll: hit, damage: dmg || null, types };
    });
    for (const a of attacks) out.push(`  - ${a.name}${C}${a.attackRoll ? `\`${a.attackRoll}\`` : L('jet d’attaque du sort du personnage', 'the character’s spell attack')}${a.damage ? `, ${L('dégâts', 'damage')} \`${a.damage}\`${a.types ? ` ${a.types}` : ''}` : ''}`);
    if (c.kind === 'familiar' && attacks.length) out.push(`  - ${L('Un familier ne peut pas attaquer (Find Familiar) : ses attaques restent pour mémoire.', 'A familiar can’t attack (Find Familiar): its attacks are listed for reference.')}`);
    if (c.notes) out.push(`  - ${L('Notes', 'Notes')}${C}${c.notes}`);
    return { lines: out, item: { id: c.id, kind: c.kind, name, type: c.type || null, active: c.active !== false, hp: c.hp || null, ac: c.ac, conditions: c.conditions || [], ref: c.ref || null, wildShapeActive: wf?.creature?.id === c.id, attacks } };
  }

  /** Bloc d'un personnage : fiche complète, sinon le résumé que son joueur partage (nom, santé, états). */
  function charBlock(ch) {
    const head = `### ${ch.name}`;
    const list = ch.sheet ? (Array.isArray(ch.sheet.creatures) ? ch.sheet.creatures : []) : null;
    if (list) {
      if (!list.length) return { text: [head, L('Aucune créature.', 'No creature.')].join('\n'), items: [] };
      const parts = list.map((c) => creatureLines(c, ch.sheet));
      return { text: [head, ...parts.flatMap((p) => p.lines)].join('\n'), items: parts.map((p) => p.item) };
    }
    const sum = ch.summary?.creatures || [];
    if (!sum.length) return { text: [head, L('Aucune créature visible (ce que son joueur partage).', 'No visible creature (what its player shares).')].join('\n'), items: [] };
    return { text: [head, ...sum.map((s) => `- **${s.name}** — ${pair(KIND_NAMES[s.kind])}${hpWord(s.hpState) ? ` · ${hpWord(s.hpState)}` : ''}${s.conditions?.length ? ` · ${s.conditions.map(condName).join(', ')}` : ''}`)].join('\n'), items: sum };
  }

  tool('list_creatures', { hints: RO, description: D.list_creatures,
    input: { character_id: z.string().min(1).max(64).optional().describe(D.lc_char), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    let chars;
    if (character_id) {
      const actor = actorForCharacter(character_id, campaign);
      chars = [characters.get(ctx, actor, character_id)];
    } else {
      const actor = actorIn(campaign);
      chars = characters.list(ctx, actor, { owner: 'me', status: 'active' }).map((x) => characters.get(ctx, actor, x.id));
    }
    if (!chars.length) return ok(L('Aucun personnage actif.', 'No active character.'), { characters: [] });
    const blocks = chars.map((ch) => ({ ch, ...charBlock(ch) }));
    const foot = L('Agir : character_action (creatureHp, creatureCond, creatureSet, creatureAdd, creatureRemove) ; attaques : roll_dice avec les dés ci-dessus.', 'Act: character_action (creatureHp, creatureCond, creatureSet, creatureAdd, creatureRemove); attacks: roll_dice with the dice above.');
    return ok([...blocks.map((b) => b.text), '', foot].join('\n\n').replace(/\n{3,}/g, '\n\n'), { characters: blocks.map((b) => ({ id: b.ch.id, name: b.ch.name, creatures: b.items })) });
  });
}
