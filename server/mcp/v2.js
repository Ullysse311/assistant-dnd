// Connecteur Claude 2.0 (chantier J) : outils des sorts, objets v2, bonus, réserves, aptitudes, XP, registres, cartes et
// rapport d'expédition. Même règle que server/mcp/tools.js : chaque outil appelle UNIQUEMENT les services, avec l'acteur
// du joueur du jeton (Claude ne voit et ne fait jamais plus que lui). Les écritures sur une fiche passent par
// characters.applyAction (le joueur seul) ; celles du MJ par services/bonuses.js et services/xp.js (MJ seulement).
// Les propositions du moteur (msgs[].offer) restent des propositions : renvoyées à Claude, jamais appliquées d'office.
import { z } from 'zod';
import * as characters from '../services/characters.js';
import * as entries from '../services/entries.js';
import * as campaigns from '../services/campaigns.js';
import * as srd from '../services/srd.js';
import * as sessions from '../services/sessions.js';
import * as bonusesSvc from '../services/bonuses.js';
import * as xpAwards from '../services/xp.js';
import { projectMapData, decodeMap, cellName, isFogged, hasGrid, SQ, HEX } from '../../shared/mapdata.js';
import { ABILITIES, ITEM_CATEGORIES } from '../../shared/i18n-terms.js';
import { DESC_V2 } from './v2-text.js';
import * as boardSvc from '../services/board.js';
import * as calqueSvc from '../services/calque.js';
import { gridInfo } from '../../shared/mapdata.js';
import { MOBILIER, isDoorCode, planHasContent } from '../../shared/plan.js';
import { piecesLines } from './board-text.js';
import { assertModule } from '../lib/modules.js';
import { peutCommeMj } from '../lib/perms.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sgn = (n) => `${Number(n) >= 0 ? '+' : '−'}${Math.abs(Number(n) || 0)}`;
const clip = (s, n) => { const x = String(s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
const undef = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * Détail d'un calcul (derive().breakdown) : « 30 (Orc) + 10 (Déplacement sans armure) + 20 (Accordé par le MJ) = 60 ft ».
 * Libellés dans la langue du lecteur seulement, comme explain() du moteur (pas de parenthèses imbriquées).
 */
export function explainParts(parts, lang, unit = '', fmt = (n) => String(n)) {
  const nz = (Array.isArray(parts) ? parts : []).filter((p) => p && (p.value !== 0 || p.kind === 'base'));
  if (!nz.length) return '';
  const total = nz.reduce((t, p) => t + (Number(p.value) || 0), 0);
  const seg = nz.map((p, i) => {
    const v = Number(p.value) || 0;
    const lab = lang === 'en' ? p.en || p.fr : p.fr || p.en;
    const nn = i === 0 ? fmt(v).replace('-', '−') : `${v < 0 ? '−' : '+'} ${fmt(Math.abs(v))}`;
    return lab ? `${nn} (${lab})` : nn;
  });
  return `${seg.join(' ')} = ${fmt(total).replace('-', '−')}${unit ? ` ${unit}` : ''}`;
}

/** Pieds → mètres comme l'appli (1 pied = 0,3 m, virgule décimale) : la fiche d'un joueur français parle en mètres (QA MJ-24). */
export const meters = (ft) => String(Math.round(Number(ft) * 0.3 * 10) / 10).replace('.', ',');
/** Distance dans la langue du lecteur : « 30 ft » en anglais, « 9 m » en français. */
export const distText = (ft, lang) => (lang === 'en' ? `${ft} ft` : `${meters(ft)} m`);
/** Bonus de vitesse signé : « +10 ft » / « +3 m ». */
export const speedBonusText = (v, lang) => `${Number(v) >= 0 ? '+' : '−'}${distText(Math.abs(Number(v) || 0), lang)}`;
/** Détail d'une vitesse : « 30 (Orc) + 10 (…) = 40 ft » ou « 9 (Orc) + 3 (…) = 12 m ». */
export const speedParts = (parts, lang) => (lang === 'en' ? explainParts(parts, 'en', 'ft') : explainParts(parts, 'fr', 'm', meters));
/** Nombre dans la langue du lecteur : « 6,500 » / « 6 500 » (comme l'appli, Intl). */
export const numText = (n, lang) => new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'fr-FR').format(Number(n) || 0);

/** Propositions du moteur dans les messages d'une action : [{ message, code, action, args }]. */
export function offersOf(msgs) {
  return (Array.isArray(msgs) ? msgs : []).filter((m) => m && typeof m === 'object' && m.offer && m.offer.action)
    .map((m) => ({ message: m.m || '', code: m.code || null, action: m.offer.action, args: m.offer.args || {} }));
}

/**
 * Texte du résultat d'une action de fiche : ligne principale, messages, puis les propositions du moteur, présentées
 * comme telles (« rien n'est appliqué ») avec l'appel exact à faire APRÈS l'accord du joueur.
 */
export function actionText(r, { lang, action, characterId }) {
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const msg = (m) => (typeof m === 'string' ? m : m?.m ? `${m.t && m.t !== 'info' ? `[${m.t}] ` : ''}${m.m}` : JSON.stringify(m));
  const lines = [`**${r.q || action}**${r.d ? ` — ${r.d}` : ''}`, ...(r.msgs || []).filter((m) => !m?.offer).map((m) => `- ${msg(m)}`)];
  const offers = offersOf(r.msgs);
  if (offers.length) {
    lines.push('', `## ${L('Propositions du moteur (rien n’est appliqué)', 'Offers from the rules engine (nothing applied)')}`);
    for (const o of offers) lines.push(`- ${o.message} → character_action \`${JSON.stringify({ character_id: characterId, action: o.action, args: o.args })}\``);
    lines.push(L('Le SRD dit « peut » : demande d’abord au joueur ; s’il accepte, applique la proposition avec character_action. Sinon, n’en fais rien.',
      'The SRD says "can": ask the player first; if they agree, apply the offer with character_action. Otherwise, leave it.'));
  }
  return lines.join('\n');
}

/**
 * Règle des statistiques des monstres du SRD pour un lecteur (réglage de campagne settings.srdStats du chantier E,
 * même règle que l'appli : web/src/views/_wikilib.js) : le MJ voit tout ; un joueur ou un invité selon le mode
 * (never, revealed par défaut, always). « Révélé » : monstre lié (data.srd) à une fiche de créature lisible qui est
 * soit marquée par le MJ (data.srdShown), soit écrite par un MJ et publiée au groupe. Sans campagne : statistiques
 * cachées (comme l'appli). Renvoie { mode, canSee(id) }.
 */
export function srdStatsRule(ctx, actor, campaignSettings) {
  if (actor?.isGm) return { mode: 'gm', canSee: () => true };
  const s = campaignSettings?.srdStats;
  const mode = ['never', 'revealed', 'always'].includes(s) ? s : 'revealed';
  if (mode === 'always') return { mode, canSee: () => true };
  if (mode === 'never' || !actor) return { mode, canSee: () => false };
  let revealed = null;
  const load = () => {
    revealed = new Set();
    const gms = new Set(campaigns.listMembers(ctx, actor.campaignId).filter((m) => m.role === 'gm').map((m) => m.id));
    let cursor;
    for (let page = 0; page < 10; page++) {
      const r = entries.list(ctx, actor, { type: 'creature', limit: 500, full: false, cursor });
      for (const e of r.items) {
        const link = e.data?.srd;
        const id = typeof link === 'string' ? link.trim() : link && (!link.kind || link.kind === 'monstre') ? String(link.id || '') : '';
        if (id && (e.data?.srdShown === true || (gms.has(e.ownerId) && e.visibility === 'group'))) revealed.add(id);
      }
      if (!r.next) break;
      cursor = r.next;
    }
  };
  return { mode, canSee: (id) => { if (!revealed) load(); return revealed.has(String(id)); } };
}

/** Ligne de recherche SRD d'un monstre dont les statistiques sont cachées : le facteur de puissance (FP) est retiré. */
export const hideMonsterSub = (h) => ({ ...h, sub: String(h.sub || '').split('·').map((x) => x.trim()).filter((x) => !/^(FP|CR)\s/i.test(x)).join(' · ') });

/** Montant d'un registre (« 2 po 5 pa », « 3 gp », « 1,5 po ») → pièces de cuivre, ou null (même règle que l'appli). */
const UNIT_CP = { pp: 1000, gp: 100, po: 100, or: 100, ep: 50, pe: 50, sp: 10, pa: 10, cp: 1, pc: 1 };
export function parseMoney(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? Math.round(text * 100) : null;
  const s = String(text ?? '').trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  if (!s) return null;
  const re = /(\d+(?:\.\d+)?)\s*(pp|gp|po|or|ep|pe|sp|pa|cp|pc)?/g;
  let cp = 0, any = false, m;
  while ((m = re.exec(s))) { any = true; cp += Number(m[1]) * UNIT_CP[m[2] || 'gp']; }
  const rest = s.replace(re, '').replace(/\b(et|and)\b/g, '').replace(/[\s,;+&]/g, '');
  if (!any || rest) return null;
  return Math.round(cp);
}
const moneyText = (cp, lang) => {
  let r = Math.max(0, Math.round(Number(cp) || 0));
  const gp = Math.floor(r / 100); r %= 100;
  const parts = [[gp, lang === 'en' ? 'gp' : 'po'], [Math.floor(r / 10), lang === 'en' ? 'sp' : 'pa'], [r % 10, lang === 'en' ? 'cp' : 'pc']].filter(([n]) => n);
  return parts.length ? parts.map(([n, u]) => `${n} ${u}`).join(' ') : `0 ${lang === 'en' ? 'gp' : 'po'}`;
};

/** Champs d'un registre (même lecture que l'appli : data.schema, sinon data.fields ; le premier champ est le principal). */
const FIELD_TYPES = ['text', 'longtext', 'number', 'qty', 'money', 'rating', 'select', 'choice', 'date', 'entry', 'person'];
const KNOWN_FIELDS = { piece: 'text', proprietaire: 'text', lieu: 'text', etat: 'select', odeurNiv: 'rating', odeur: 'text', matiere: 'text', taille: 'select', valeur: 'text', statut: 'select', prix: 'text', date: 'date' };
export function registerFields(col) {
  const d = col?.data || {};
  let defs;
  if (Array.isArray(d.schema) && d.schema.length) defs = d.schema.filter((f) => f && f.key).map((f) => ({ ...f, type: FIELD_TYPES.includes(f.type) ? f.type : KNOWN_FIELDS[f.key] || 'text' }));
  else defs = (Array.isArray(d.fields) ? d.fields.map(String) : []).map((k) => ({ key: k, type: KNOWN_FIELDS[k] || 'text' }));
  if (!defs.length) defs = [{ key: 'nom', type: 'text', main: true }];
  const mainIdx = Math.max(0, defs.findIndex((f) => f.main));
  return defs.map((f, i) => ({ ...f, main: i === mainIdx }));
}

/** Valeur saisie par Claude → valeur enregistrée pour un champ, ou { error }. */
function fieldValue(f, v, lang) {
  const L = (fr, en) => (lang === 'en' ? en : fr);
  if (v === null || v === undefined || v === '') return { value: undefined };
  switch (f.type) {
    case 'number': case 'qty': {
      const n = Number(String(v).replace(',', '.'));
      if (!Number.isFinite(n) || (f.type === 'qty' && (!Number.isInteger(n) || n < 0))) return { error: L(`« ${f.key} » : nombre attendu.`, `"${f.key}": a number is expected.`) };
      return { value: n };
    }
    case 'rating': {
      const max = Number(f.max) || 5;
      const n = Number(String(v).replace(',', '.'));
      const step = f.half ? 0.5 : 1;
      if (!Number.isFinite(n) || n < 0 || n > max || Math.abs(n / step - Math.round(n / step)) > 1e-9) return { error: L(`« ${f.key} » : note de 0 à ${max}${f.half ? ' (demi-points permis)' : ''}.`, `"${f.key}": a rating from 0 to ${max}${f.half ? ' (half points allowed)' : ''}.`) };
      return { value: n };
    }
    case 'money': {
      const cp = parseMoney(v);
      if (cp === null) return { error: L(`« ${f.key} » : montant illisible (par ex. « 2 po 5 pa »).`, `"${f.key}": unreadable amount (e.g. "2 gp 5 sp").`) };
      return { value: cp };
    }
    case 'select': case 'choice': {
      const opts = Array.isArray(f.options) ? f.options.map(String) : [];
      const hit = opts.find((o) => norm(o) === norm(v));
      if (opts.length && !hit) return { error: L(`« ${f.key} » : valeur parmi ${opts.join(', ')}.`, `"${f.key}": one of ${opts.join(', ')}.`) };
      return { value: hit || String(v).slice(0, 200) };
    }
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return { error: L(`« ${f.key} » : date AAAA-MM-JJ attendue.`, `"${f.key}": a YYYY-MM-DD date is expected.`) };
      return { value: String(v) };
    default:
      if (typeof v === 'object') return { error: L(`« ${f.key} » : texte attendu.`, `"${f.key}": text is expected.`) };
      return { value: String(v).slice(0, f.type === 'longtext' ? 5000 : 500) };
  }
}

// ============================================================================================================== outils

/**
 * Enregistre les outils et modèles 2.0 sur le serveur MCP d'un utilisateur.
 * K : outils de server/mcp/tools.js (ctx, user, lang, t, T, F, tool, ok, localError, actorIn, actorForCharacter,
 * actorForEntry, campaignArg, idArg, hints RO/ADD/EDIT, when, slimChar).
 */
export function registerV2(K) {
  const { ctx, server, lang, T, F, tool, ok, localError, actorIn, actorForCharacter, actorForEntry, campaignArg, idArg, RO, ADD, EDIT, when, slimChar, TITLES_ALL } = K;
  const D = DESC_V2[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const C = L(' : ', ': ');
  /** Citation dans la langue du lecteur : « … » en français, "…" en anglais (Forge QA6 : guillemets français en anglais). */
  const Q = (x) => L(`« ${x} »`, `"${x}"`);
  const charArg = idArg('Character');
  const abName = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? T(a.en, a.fr) : id || '?'; };

  // --- accès aux fiches (services seulement) ---
  /** Personnage dont l'acteur lit la fiche complète (le sien, ou partagé en entier) ; sinon refus. */
  function readable(actor, id) {
    const c = characters.get(ctx, actor, id);
    if (!c.sheet) throw localError(403, 'forbidden', L('La fiche de ce personnage ne t’est pas partagée en entier.', 'This character’s full sheet is not shared with you.'));
    return c;
  }
  /** Personnage de l'acteur (écritures : le joueur seul, comme dans l'appli). */
  function own(actor, id) {
    const c = characters.get(ctx, actor, id);
    if (!c.mine) throw localError(403, 'forbidden', L('Seul le joueur de ce personnage peut le modifier.', 'Only this character’s player can change it.'));
    return c;
  }
  async function act(actor, id, action, args) {
    const r = await characters.applyAction(ctx, actor, id, action, undef(args));
    const text = `${actionText(r, { lang, action, characterId: id })}\n\n${F.charLine(r.character)}`;
    return { r, text, structured: { result: { q: r.q, d: r.d, msgs: r.msgs, offers: offersOf(r.msgs) }, character: slimChar(r.character) } };
  }
  const rules = () => characters.loadRules();

  // ------------------------------------------------------------------------------------------------ sorts
  const srdSpell = (q) => {
    if (!q || !srd.available(ctx)) return null;
    const byId = srd.get(ctx, 'sort', String(q)) || srd.get(ctx, 'sort', slug(q));
    if (byId) return byId;
    const hits = srd.search(ctx, q, { kind: 'sort', limit: 5 });
    const exact = hits.find((h) => norm(h.en) === norm(q) || norm(h.fr) === norm(q));
    const h = exact || (hits.length === 1 ? hits[0] : null);
    return h ? srd.get(ctx, 'sort', h.id) : null;
  };
  const spellName = (e) => T(e.nameEn || e.name, e.name || e.nameEn);
  const levelH = (n) => (Number(n) === 0 ? L('Sorts mineurs', 'Cantrips') : L(`Niveau ${n}`, `Level ${n}`));
  const levelIn = (n) => (Number(n) === 0 ? L('sort mineur', 'cantrip') : L(`niveau ${n}`, `level ${n}`));

  tool('list_spells', { hints: RO, description: D.list_spells,
    input: {
      character_id: charArg,
      class_list: z.boolean().optional().describe(D.ls_classList),
      level: z.number().int().min(0).max(9).optional().describe(D.ls_level),
      q: z.string().max(80).optional().describe(D.ls_q),
      limit: z.number().int().min(1).max(200).default(60).describe(D.ls_limit),
      campaign: campaignArg,
    } },
  async ({ character_id, class_list, level, q, limit, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = readable(actor, character_id);
    const R = await rules();
    const s = R.normalizeSheet(c.sheet);
    const d = R.derive(c.sheet);
    const status = R.spellStatus(c.sheet, { derived: d });
    const list = R.normSpells(s.spells);
    const clsName = (id) => { const cl = R.getClass(id); return cl ? T(cl.en, cl.fr) : id; };
    const out = [`# ${L('Sorts', 'Spells')} — ${c.name}`];
    if (!status.length && !list.length) out.push('', L('Ce personnage ne lance pas de sorts (aucune classe de lanceur, aucun sort sur la fiche).', 'This character casts no spells (no spellcasting class, no spell on the sheet).'));
    for (const st of status) {
      out.push('', `## ${clsName(st.classId)} ${L('niveau', 'level')} ${st.level}`,
        `- ${L('DD des sorts', 'Spell save DC')} ${st.dc ?? '?'} · ${L('attaque des sorts', 'spell attack')} ${st.attack != null ? sgn(st.attack) : '?'} · ${L('caractéristique', 'ability')}${C}${abName(st.ability)}`,
        `- ${L('Sorts mineurs', 'Cantrips')} ${st.cantrips.count}/${st.cantrips.max} · ${L('sorts préparés', 'prepared spells')} ${st.prepared.count}/${st.prepared.max ?? '—'}${st.spellbook ? ` · ${L('grimoire', 'spellbook')} ${st.spellbook.count} (${L('au moins', 'at least')} ${st.spellbook.min})` : ''} · ${L('niveau de sort maximal', 'highest spell level')} ${st.maxSpellLevel}${st.over ? ` · ${L('AU-DELÀ DU MAXIMUM de la table', 'OVER the class table maximum')}` : ''}`);
      const rule = R.changeRuleText(st.classId, lang);
      if (rule) out.push(`- ${rule}`);
    }
    const slots = (d.slots || []).filter((x) => x.max + (x.extra || 0) > 0);
    if (slots.length || d.pact?.max) {
      out.push('', `## ${L('Emplacements de sorts', 'Spell slots')}`);
      if (slots.length) out.push(`- ${slots.map((x) => `${x.level}${C}${x.available}/${x.max + (x.extra || 0)}`).join(' · ')}`);
      if (d.pact?.max) out.push(`- ${L('Magie de pacte', 'Pact Magic')} (${L('niveau', 'level')} ${d.pact.level})${C}${d.pact.available ?? d.pact.max - (d.pact.used || 0)}/${d.pact.max}`);
    }
    const conc = s.concentration?.spell ? (R.findSpell(s, s.concentration.spell) ? spellName(R.findSpell(s, s.concentration.spell)) : s.concentration.spell) : null;
    out.push(`- ${L('Concentration', 'Concentration')}${C}${conc || L('aucune', 'none')}`);
    const items = list.map((e) => {
      const o = R.castOptions(s, e);
      return { id: e.id, name: e.name, nameEn: e.nameEn, level: e.level, classId: e.classId || null, prepared: !!e.prepared, always: !!e.always, book: !!e.book, ritual: !!e.ritual, concentration: !!e.conc, castable: !!o.ok, slots: o.levels, pact: o.pact, ritualCast: !!o.ritual, free: o.free, reason: o.reason || null };
    });
    out.push('', `## ${L('Sorts de la fiche', 'Spells on the sheet')} (${items.length})`);
    if (!items.length) out.push(L('Aucun sort sur la fiche.', 'No spell on the sheet.'));
    for (const lv of [...new Set(items.map((x) => x.level))].sort((a, b) => a - b)) {
      out.push(`### ${levelH(lv)}`);
      for (const x of items.filter((y) => y.level === lv)) {
        const bits = [`id \`${x.id}\``];
        if (x.classId) bits.push(clsName(x.classId));
        if (x.level > 0) bits.push(x.always ? L('toujours préparé', 'always prepared') : x.prepared ? L('préparé', 'prepared') : x.book ? L('dans le grimoire, non préparé', 'in the spellbook, not prepared') : L('non préparé', 'not prepared'));
        if (x.concentration) bits.push(L('concentration', 'Concentration'));
        if (x.ritual) bits.push(L('rituel', 'Ritual'));
        let how;
        if (x.level === 0) how = L('à volonté', 'at will');
        else if (!x.castable) how = x.reason === 'not-prepared' ? L('ne peut pas être lancé : non préparé', 'cannot be cast: not prepared') : L('ne peut pas être lancé : plus d’emplacement', 'cannot be cast: no slot left');
        else how = [x.slots.length ? `${L('emplacements', 'slots')} ${x.slots.join(', ')}` : '', x.pact ? `${L('pacte', 'pact')} ${x.pact}` : '', x.ritualCast ? L('rituel', 'as a Ritual') : '', x.free.length ? `${L('gratuit', 'free')} (${x.free.join(', ')})` : ''].filter(Boolean).join(' · ');
        out.push(`- **${spellName(x)}** — ${bits.join(' · ')} — ${L('lancer', 'cast')}${C}${how}`);
      }
    }
    let classList = [];
    if (class_list) {
      const all = srd.available(ctx) ? srd.all(ctx, 'sort') : [];
      const onSheet = new Set(list.map((e) => e.id));
      for (const st of status) {
        let l = R.classSpellList(st.classId, all, { level: st.level });
        if (level !== undefined) l = l.filter((r) => r.lvl === level);
        if (q) { const n = norm(q); l = l.filter((r) => norm(`${r.n} ${r.fr || ''}`).includes(n)); }
        out.push('', `## ${L('Liste de classe du SRD', 'SRD class list')} — ${clsName(st.classId)} (${L('jusqu’au niveau', 'up to level')} ${st.maxSpellLevel})`);
        if (!l.length) out.push(L('Aucun sort ne correspond.', 'No matching spell.'));
        for (const r of l.slice(0, limit)) {
          out.push(`- **${T(r.n, r.fr)}** — ${levelIn(r.lvl)} · id \`${r.id}\`${r.conc ? ` · ${L('concentration', 'Concentration')}` : ''}${r.rit ? ` · ${L('rituel', 'Ritual')}` : ''}${onSheet.has(r.id) ? ` · ${L('déjà sur la fiche', 'already on the sheet')}` : ''}`);
          classList.push({ classId: st.classId, id: r.id, name: r.fr || r.n, nameEn: r.n, level: r.lvl, onSheet: onSheet.has(r.id) });
        }
        if (l.length > limit) out.push(L(`… et ${l.length - limit} autres (affine avec level ou q).`, `… and ${l.length - limit} more (narrow down with level or q).`));
      }
      classList = classList.slice(0, 400);
    }
    if (c.mine) out.push('', `_${L('Pour lancer : cast_spell. Pour préparer ou retirer : prepare_spell.', 'To cast: cast_spell. To prepare or unprepare: prepare_spell.')}_`);
    return ok(out.join('\n'), { characterId: c.id, spellcasting: status, spells: items, slots: d.slots || [], pact: d.pact || null, concentration: conc, ...(class_list ? { classList } : {}) });
  });

  tool('prepare_spell', { hints: EDIT, description: D.prepare_spell,
    input: {
      character_id: charArg,
      spell: z.string().min(1).max(120).describe(D.ps_spell),
      prepared: z.boolean().default(true).describe(D.ps_prepared),
      class_id: z.string().max(40).optional().describe(D.ps_class),
      campaign: campaignArg,
    } },
  async ({ character_id, spell, prepared, class_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = own(actor, character_id);
    const R = await rules();
    const e = R.findSpell(c.sheet, spell, class_id);
    let res;
    if (e) {
      if (prepared) {
        if (e.level === 0 || e.always || e.prepared) return ok(L(`${spellName(e)} est déjà ${e.level === 0 ? 'connu (sort mineur)' : 'préparé'} : rien à changer.`, `${spellName(e)} is already ${e.level === 0 ? 'known (cantrip)' : 'prepared'}: nothing to change.`), { unchanged: true, spell: e });
        res = await act(actor, character_id, 'spellPrepare', { id: e.id, on: true, classId: e.classId });
      } else if (e.level === 0 || !e.classId) res = await act(actor, character_id, 'spellRemove', { id: e.id, classId: e.classId });
      else res = await act(actor, character_id, 'spellPrepare', { id: e.id, on: false, classId: e.classId });
    } else {
      if (!prepared) throw localError(404, 'not_found', L(`Sort introuvable sur la fiche : « ${spell} ».`, `Spell not found on the sheet: "${spell}".`));
      const rec = srdSpell(spell);
      if (!rec) throw localError(404, 'not_found', L(`Sort introuvable dans le SRD : « ${spell} ». Cherche-le avec list_spells (class_list) ou srd_lookup.`, `Spell not found in the SRD: "${spell}". Look it up with list_spells (class_list) or srd_lookup.`));
      const cls = (c.sheet.classes || []).filter((x) => x && (!class_id || x.id === class_id));
      const pick = cls.find((x) => R.onClassList(rec, x.id, x.level)) || (class_id ? cls[0] : null);
      if (!pick) throw localError(400, 'bad_request', L(`${T(rec.n, rec.fr)} n’est sur la liste de sorts d’aucune classe de ce personnage.`, `${rec.n} is not on the spell list of any of this character’s classes.`));
      res = await act(actor, character_id, 'spellAdd', { spell: rec, classId: pick.id, prepared: rec.lvl > 0 });
    }
    return ok(res.text, res.structured);
  });

  tool('cast_spell', { hints: EDIT, description: D.cast_spell,
    input: {
      character_id: charArg,
      spell: z.string().min(1).max(120).describe(D.ps_spell),
      level: z.number().int().min(1).max(9).optional().describe(D.cs_level),
      ritual: z.boolean().optional().describe(D.cs_ritual),
      pact: z.boolean().optional().describe(D.cs_pact),
      free: z.boolean().optional().describe(D.cs_free),
      class_id: z.string().max(40).optional().describe(D.ps_class),
      campaign: campaignArg,
    } },
  async ({ character_id, spell, level, ritual, pact, free, class_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = own(actor, character_id);
    const R = await rules();
    const e = R.findSpell(c.sheet, spell, class_id);
    let args;
    if (e) args = { id: e.id, classId: e.classId, level, ritual, pact, free };
    else {
      // sort toujours préparé (aptitude, sous-classe) pas encore recopié sur la fiche : la fiche SRD est passée au moteur
      const rec = srdSpell(spell);
      const alw = rec ? R.alwaysPrepared(c.sheet).find((x) => x.id === rec.id && (!class_id || x.classId === class_id)) : null;
      if (!alw) throw localError(404, 'not_found', L(`Sort introuvable sur la fiche : « ${spell} ». Prépare-le d’abord (prepare_spell) avec l’accord du joueur.`, `Spell not found on the sheet: "${spell}". Prepare it first (prepare_spell) with the player’s agreement.`));
      args = { spell: rec, classId: alw.classId, level, ritual, pact, free };
    }
    const res = await act(actor, character_id, 'cast', args);
    return ok(res.text, res.structured);
  });

  // ------------------------------------------------------------------------------------------------ objets v2
  const weaponIn = z.object({
    die: z.string().max(20).optional(), versatile: z.string().max(20).optional(), damage_type: z.string().max(40).optional(),
    properties: z.array(z.string().max(60)).max(12).optional(), category: z.enum(['simple', 'martial']).optional(), kind: z.enum(['melee', 'ranged']).optional(),
    range: z.string().max(20).optional(), mastery: z.string().max(40).optional(), magic: z.number().int().min(-10).max(10).optional(),
  }).describe(D.ai_weapon);
  const armorIn = z.object({
    type: z.enum(['light', 'medium', 'heavy', 'shield']), base: z.number().int().min(0).max(30).optional(), max_dex: z.number().int().min(0).max(10).optional(),
    magic: z.number().int().min(-10).max(10).optional(), strength: z.number().int().min(1).max(30).optional(), stealth_disadvantage: z.boolean().optional(),
  }).describe(D.ai_armor);
  const bonusIn = z.object({
    target: z.string().min(1).max(40), value: z.union([z.number().int().min(-100).max(100), z.string().max(20)]),
    requires: z.object({ equipped: z.boolean().optional(), attuned: z.boolean().optional() }).optional(), label: z.string().max(80).optional(),
  });

  tool('add_item', { hints: ADD, description: D.add_item,
    input: {
      character_id: charArg,
      name: z.string().max(120).optional().describe(D.ai_name),
      name_en: z.string().max(120).optional().describe(D.ai_nameEn),
      qty: z.number().int().min(1).max(9999).optional().describe(D.ai_qty),
      category: z.enum(ITEM_CATEGORIES.map((x) => x.id)).optional().describe(D.ai_category),
      description: z.string().max(4000).optional().describe(D.ai_description),
      weight: z.number().min(0).max(10000).optional().describe(D.ai_weight),
      value: z.number().min(0).max(10000000).optional().describe(D.ai_value),
      unit: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']).optional().describe(D.ai_unit),
      rarity: z.enum(['common', 'uncommon', 'rare', 'very-rare', 'legendary', 'artifact', 'varies']).optional().describe(D.ai_rarity),
      attunement: z.boolean().optional().describe(D.ai_attunement),
      equipped: z.boolean().optional().describe(D.ai_equipped),
      charges: z.object({ max: z.number().int().min(1).max(1000), value: z.number().int().min(0).max(1000).optional(), reset: z.enum(['manual', 'long']).optional() }).optional().describe(D.ai_charges),
      weapon: weaponIn.optional(),
      armor: armorIn.optional(),
      bonuses: z.array(bonusIn).max(10).optional().describe(D.ai_bonuses),
      entry_id: z.string().max(64).optional().describe(D.ai_entry),
      note: z.string().max(300).optional().describe(D.ai_note),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = actorForCharacter(a.character_id, a.campaign);
    own(actor, a.character_id);
    let fromEntry = {};
    if (a.entry_id) {
      // l'objet maison ou le butin doit être lisible par le joueur (même erreur qu'il soit absent ou caché)
      let e;
      try { e = entries.get(ctx, actor, a.entry_id, { withContext: false }); } catch { e = null; }
      if (!e || !['item', 'loot'].includes(e.type)) throw localError(404, 'not_found', L('Entrée « objet » introuvable.', 'Item entry not found.'));
      const d = e.data || {};
      // fiche « objet » structurée (chantier H) : seuls les champs déclarés sont repris, rien n'est inventé
      fromEntry = undef({ name: e.title, desc: typeof d.description === 'string' ? d.description : undefined, weight: d.weight, rarity: d.rarity, attunement: d.attunement === true ? true : undefined,
        charges: d.charges && typeof d.charges === 'object' ? d.charges : undefined, weapon: d.weapon && typeof d.weapon === 'object' ? d.weapon : undefined, armor: d.armor && typeof d.armor === 'object' ? d.armor : undefined,
        bonuses: Array.isArray(d.bonuses) ? d.bonuses.filter((b) => b && typeof b === 'object').map(({ target, value, requires, label }) => undef({ target, value, requires, label })) : undefined });
    }
    const name = a.name || fromEntry.name;
    if (!name) throw localError(400, 'missing_field', L('Donne le nom de l’objet.', 'Give the item’s name.'));
    const w = a.weapon && undef({ die: a.weapon.die, versatile: a.weapon.versatile, dmgType: a.weapon.damage_type, props: a.weapon.properties, category: a.weapon.category, kind: a.weapon.kind, range: a.weapon.range, mastery: a.weapon.mastery, magic: a.weapon.magic });
    const ar = a.armor && undef({ type: a.armor.type, base: a.armor.base, maxDex: a.armor.max_dex, magic: a.armor.magic, str: a.armor.strength, stealth: a.armor.stealth_disadvantage });
    const args = undef({
      ...fromEntry, name, nameEn: a.name_en, qty: a.qty, cat: a.category, desc: a.description ?? fromEntry.desc, weight: a.weight ?? fromEntry.weight, value: a.value, unit: a.unit,
      rarity: a.rarity ?? fromEntry.rarity, attunement: a.attunement ?? fromEntry.attunement, equipped: a.equipped, charges: a.charges ?? fromEntry.charges, weapon: w ?? fromEntry.weapon, armor: ar ?? fromEntry.armor,
      bonuses: a.bonuses ?? fromEntry.bonuses, entryId: a.entry_id, note: a.note,
    });
    const res = await act(actor, a.character_id, 'itemAdd', args);
    return ok(res.text, res.structured);
  });

  tool('equip_item', { hints: EDIT, description: D.equip_item,
    input: {
      character_id: charArg,
      item: z.string().min(1).max(120).describe(D.ei_item),
      equipped: z.boolean().optional().describe(D.ei_equipped),
      attuned: z.boolean().optional().describe(D.ei_attuned),
      campaign: campaignArg,
    } },
  async ({ character_id, item, equipped, attuned, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    own(actor, character_id);
    const parts = [];
    let last = null;
    if (equipped !== undefined || attuned === undefined) { last = await act(actor, character_id, 'itemEquip', { query: item, on: equipped ?? true }); parts.push(last.text.split('\n\n')[0]); }
    if (attuned !== undefined) { last = await act(actor, character_id, 'attune', { query: item, on: attuned }); parts.push(last.text.split('\n\n')[0]); }
    return ok(`${parts.join('\n')}\n\n${F.charLine(last.r.character)}`, last.structured);
  });

  tool('item_charges', { hints: EDIT, description: D.item_charges,
    input: {
      character_id: charArg,
      item: z.string().min(1).max(120).describe(D.ei_item),
      op: z.enum(['use', 'recover', 'set', 'reset']).default('use').describe(D.ic_op),
      n: z.number().int().min(1).max(1000).optional().describe(D.ic_n),
      value: z.number().int().min(0).max(1000).optional().describe(D.ic_value),
      max: z.number().int().min(0).max(1000).optional().describe(D.ic_max),
      reset: z.enum(['manual', 'long']).optional().describe(D.ic_reset),
      campaign: campaignArg,
    } },
  async ({ character_id, item, op, n, value, max, reset, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    own(actor, character_id);
    const res = await act(actor, character_id, 'itemCharges', { query: item, op, n, value, max, reset });
    return ok(res.text, res.structured);
  });

  // ------------------------------------------------------------------------------------------------ bonus
  const targetText = (target) => { const n = bonusesSvc.targetName(target); if (n) return T(n[0], n[1]); return target; };
  const srcText = (b) => ({ gm: L('MJ', 'GM'), item: L('objet', 'item'), feat: L('don', 'feat'), other: L('autre', 'other') })[b.source] || L('autre', 'other');
  const partsText = (parts, unit = '') => explainParts(parts, lang, unit);
  /** Valeur d'un bonus : « +2 », ou une vitesse « +10 ft » / « +3 m » (mètres pour un compte français, comme sa fiche). */
  const bonusVal = (b) => (/^speed/.test(b.target) ? speedBonusText(b.value, lang) : sgn(b.value));

  tool('get_bonuses', { hints: RO, description: D.get_bonuses,
    input: { character_id: charArg, campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = characters.get(ctx, actor, character_id);
    const out = [`# ${L('Bonus', 'Bonuses')} — ${c.name}`];
    if (!c.sheet) {
      // le MJ lit ses propres bonus même sans partage complet (services/bonuses.js) ; un autre joueur rien
      if (!actor.isGm) throw localError(403, 'forbidden', L('La fiche de ce personnage ne t’est pas partagée en entier.', 'This character’s full sheet is not shared with you.'));
      const gm = bonusesSvc.list(ctx, actor, character_id);
      out.push('', L('Son joueur ne te partage que le résumé de l’état : seuls tes bonus du MJ sont montrés.', 'Its player only shares a status summary with you: only your GM bonuses are shown.'), '', `## ${L('Bonus du MJ', 'GM bonuses')}`);
      out.push(...(gm.length ? gm.map((b) => `- ${targetText(b.target)} ${bonusVal(b)} — ${Q(b.label)}${b.note ? ` (${b.note})` : ''} — ${L('par', 'by')} ${b.byName || '?'}${b.at ? `, ${when(b.at)}` : ''} — id \`${b.id}\``) : [L('Aucun.', 'None.')]));
      return ok(out.join('\n'), { characterId: c.id, gmBonuses: gm, full: false });
    }
    const R = await rules();
    const d = R.derive(c.sheet);
    const list = Array.isArray(d.bonuses) ? d.bonuses : [];
    out.push('', `## ${L('Bonus sourcés', 'Sourced bonuses')} (${list.length})`);
    if (!list.length) out.push(L('Aucun bonus saisi.', 'No bonus entered.'));
    for (const b of list) {
      const v = typeof b.value === 'string' ? `+${b.value}` : /^resist\./.test(b.target) ? '' : bonusVal(b);
      const cond = b.requires ? ` (${[b.requires.equipped ? L('équipé', 'equipped') : '', b.requires.attuned ? L('harmonisé', 'attuned') : ''].filter(Boolean).join(L(' et ', ' and '))})` : '';
      const by = b.source === 'gm' && (b.byName || b.at) ? ` (${[b.byName, b.at ? when(b.at) : ''].filter(Boolean).join(', ')})` : '';
      out.push(`- ${targetText(b.target)} ${v}${b.label ? ` — ${Q(b.label)}` : ''} — ${srcText(b)}${by}${cond} — ${b.active === false ? L('inactif', 'inactive') : L('actif', 'active')}${b.id && !b.legacy ? ` — id \`${b.id}\`` : ''}`);
    }
    const B = d.breakdown || {};
    out.push('', `## ${L('Détail des calculs', 'How the values are computed')}`);
    const line = (label, parts, unit) => { const x = partsText(parts, unit); if (x) out.push(`- ${label}${C}${x}`); };
    line(L('CA', 'AC'), B.ac); { const x = speedParts(B.speed, lang); if (x) out.push(`- ${L('Vitesse', 'Speed')}${C}${x}`); } line('Initiative', B.init); line(L('PV maximum', 'Hit Point maximum'), B.hpMax);
    for (const [ab, parts] of Object.entries(B.saves || {})) { const a = ABILITIES.find((x) => x.id === ab); line(a ? T(`${a.en} saving throw`, `sauvegarde de ${a.fr}`) : ab, parts); }
    if (Array.isArray(B.spellDc)) line(L('DD des sorts', 'Spell save DC'), B.spellDc);
    if (Array.isArray(B.spellAttack)) line(L('Attaque des sorts', 'Spell attack'), B.spellAttack);
    if (c.mine) out.push('', `_${L('Bonus du joueur : character_action avec l’action bonus. Bonus du MJ : par le MJ seulement (gm_bonus).', 'Player bonuses: character_action with the bonus action. GM bonuses: by the GM only (gm_bonus).')}_`);
    return ok(out.join('\n'), { characterId: c.id, bonuses: list, breakdown: B, full: true });
  });

  tool('gm_bonus', { hints: EDIT, description: D.gm_bonus,
    input: {
      character_id: charArg,
      op: z.enum(['add', 'remove']).describe(D.gb_op),
      target: z.string().max(40).optional().describe(D.gb_target),
      value: z.number().int().min(-100).max(100).optional().describe(D.gb_value),
      label: z.string().max(80).optional().describe(D.gb_label),
      note: z.string().max(300).optional().describe(D.gb_note),
      bonus_id: z.string().max(40).optional().describe(D.gb_id),
      campaign: campaignArg,
    } },
  async ({ character_id, op, target, value, label, note, bonus_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    if (!actor.isGm) throw localError(403, 'forbidden', L('Réservé au MJ de la campagne.', 'Only the campaign’s GM can do this.'));
    let r;
    if (op === 'add') {
      if (!target || value === undefined) throw localError(400, 'missing_field', L('Donne target et value.', 'Give target and value.'));
      r = bonusesSvc.add(ctx, actor, character_id, { target, value, label, note });
    } else {
      if (!bonus_id) throw localError(400, 'missing_field', L('Donne bonus_id (voir get_bonuses).', 'Give bonus_id (see get_bonuses).'));
      r = bonusesSvc.remove(ctx, actor, character_id, bonus_id);
    }
    const c = characters.get(ctx, actor, character_id);
    const head = op === 'add' ? L(`Bonus du MJ accordé à ${c.name} : ${targetText(r.bonus.target)} ${bonusVal(r.bonus)} (« ${r.bonus.label} ») — id \`${r.bonus.id}\`.`, `GM bonus granted to ${c.name}: ${targetText(r.bonus.target)} ${bonusVal(r.bonus)} ("${r.bonus.label}") — id \`${r.bonus.id}\`.`)
      : L(`Bonus du MJ retiré de la fiche de ${c.name}.`, `GM bonus removed from ${c.name}’s sheet.`);
    const lines = [head, L('Le joueur est prévenu ; la modification est dans l’historique de sa fiche.', 'The player is notified; the change is in their sheet history.'), '', `## ${L('Tes bonus du MJ sur cette fiche', 'Your GM bonuses on this sheet')}`,
      ...(r.items.length ? r.items.map((b) => `- ${targetText(b.target)} ${bonusVal(b)} — ${Q(b.label)} — id \`${b.id}\``) : [L('Aucun.', 'None.')])];
    return ok(lines.join('\n'), { bonus: r.bonus || null, gmBonuses: r.items });
  });

  // ------------------------------------------------------------------------------------------------ réserves
  tool('update_stock', { hints: EDIT, description: D.update_stock,
    input: {
      character_id: charArg,
      stock: z.string().min(1).max(80).describe(D.us_stock),
      delta: z.number().int().min(-10000).max(10000).optional().describe(D.us_delta),
      set: z.number().int().min(0).max(100000).optional().describe(D.us_set),
      campaign: campaignArg,
    } },
  async ({ character_id, stock, delta, set, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    own(actor, character_id);
    if (delta === undefined && set === undefined) throw localError(400, 'missing_field', L('Donne delta ou set.', 'Give delta or set.'));
    const res = await act(actor, character_id, 'stock', { id: stock, delta, set });
    return ok(res.text, res.structured);
  });

  // ------------------------------------------------------------------------------------------------ aptitudes
  const ACTION_TYPE = { bonus: ['action bonus', 'Bonus Action'], reaction: ['réaction', 'Reaction'], action: ['action', 'Action'], magic: ['action Magie', 'Magic action'], free: ['sans action', 'no action'] };
  const TRIGGER = { initiative: ['proposée au jet d’initiative', 'offered when you roll Initiative'], 'zero-hp': ['proposée quand tu tombes à 0 PV', 'offered when you drop to 0 Hit Points'], hit: ['après une attaque qui touche', 'after you hit with an attack'] };

  tool('list_features', { hints: RO, description: D.list_features,
    input: { character_id: charArg, campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = readable(actor, character_id);
    const R = await rules();
    const list = R.featureList(R.normalizeSheet(c.sheet));
    const out = [`# ${L('Aptitudes en un geste', 'One-tap features')} — ${c.name} (${list.length})`, ''];
    if (!list.length) out.push(L('Aucune aptitude du SRD que le moteur sait utiliser en un geste sur cette fiche.', 'No SRD feature on this sheet that the engine can use in one go.'));
    for (const f of list) {
      const at = ACTION_TYPE[f.action] ? L(...ACTION_TYPE[f.action]) : f.action;
      const uses = f.uses ? `${f.uses.value}/${f.uses.max}` : '';
      const bits = [`id \`${f.id}\``, at, f.cost ? L(`coût ${f.cost}`, `cost ${f.cost}`) : '', uses ? L(`restant ${uses}`, `${uses} left`) : '', f.trigger ? L(...TRIGGER[f.trigger]) : '', f.available ? '' : L('INDISPONIBLE', 'NOT AVAILABLE'), `SRD p. ${f.page}`].filter(Boolean);
      out.push(`- **${T(f.en, f.fr)}** — ${bits.join(' · ')}`);
    }
    if (c.mine && list.length) out.push('', `_${L('Pour utiliser une aptitude (avec l’accord du joueur) : use_feature.', 'To use a feature (with the player’s agreement): use_feature.')}_`);
    return ok(out.join('\n'), { characterId: c.id, features: list });
  });

  tool('use_feature', { hints: EDIT, description: D.use_feature,
    input: {
      character_id: charArg,
      feature: z.string().min(1).max(60).describe(D.uf_feature),
      dice: z.array(z.number().int().min(1).max(100)).max(20).optional().describe(D.uf_dice),
      n: z.number().int().min(1).max(200).optional().describe(D.uf_n),
      target: z.enum(['self', 'other']).optional().describe(D.uf_target),
      mode: z.enum(['heal', 'harm']).optional().describe(D.uf_mode),
      focus: z.boolean().optional().describe(D.uf_focus),
      cure: z.boolean().optional().describe(D.uf_cure),
      form: z.string().max(60).optional().describe(D.uf_form),
      at_initiative: z.boolean().optional().describe(D.uf_init),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = actorForCharacter(a.character_id, a.campaign);
    const c = own(actor, a.character_id);
    // l'identifiant, ou le nom affiché par list_features (anglais, français, ou « Flurry of Blows (Déluge de coups) ») (QA MJ-23)
    const R = await rules();
    const sheet = R.normalizeSheet(c.sheet || {});
    const list = R.featureList(sheet);
    const q = norm(a.feature);
    const named = (x) => [x.id, x.en, x.fr, `${x.en} (${x.fr})`, `${x.fr} (${x.en})`].some((v) => v && (norm(v) === q || slug(v) === slug(a.feature)));
    // aptitude de la fiche, sinon aptitude connue du moteur (qui dira « cette fiche n'a pas cette aptitude »)
    const f = list.find((x) => x.id === a.feature) || list.find(named) || (R.FEATURES || []).find(named);
    // hors liste : une ressource de la fiche reste utilisable par son identifiant ou son nom (le moteur la dépense)
    const res0 = f ? null : Object.entries(sheet.resources || {}).find(([id, r]) => id === a.feature || norm(id) === q || (r?.name && norm(r.name) === q));
    if (!f && !res0) {
      throw localError(404, 'unknown_feature', list.length
        ? L(`Aptitude inconnue sur cette fiche : « ${clip(a.feature, 60)} ». Aptitudes utilisables (identifiant à donner) : ${list.map((x) => `\`${x.id}\` (${T(x.en, x.fr)})`).join(', ')}.`,
          `Unknown feature on this sheet: "${clip(a.feature, 60)}". Features you can use (id to give): ${list.map((x) => `\`${x.id}\` (${x.en})`).join(', ')}.`)
        : L(`Aptitude inconnue : « ${clip(a.feature, 60)} ». Cette fiche n’a aucune aptitude du SRD utilisable en un geste (list_features).`, `Unknown feature: "${clip(a.feature, 60)}". This sheet has no SRD feature that can be used in one go (list_features).`));
    }
    const res = await act(actor, a.character_id, 'feature', { id: f ? f.id : res0[0], given: a.dice, n: a.n, target: a.target, mode: a.mode, focus: a.focus, cure: a.cure, form: a.form, atInitiative: a.at_initiative });
    return ok(res.text, res.structured);
  });

  // ------------------------------------------------------------------------------------------------ XP
  const progressionMode = (actor) => {
    const s = campaigns.getCampaign(ctx, actor.user, actor.campaignId).settings || {};
    const p = String(s.progression ?? s.xpMode ?? '').toLowerCase();
    return /^mile|jalon/.test(p) ? 'milestones' : p === 'xp' ? 'xp' : null;
  };

  tool('get_xp', { hints: RO, description: D.get_xp,
    input: { character_id: charArg, limit: z.number().int().min(1).max(200).default(20).describe(D.gx_limit), campaign: campaignArg } },
  async ({ character_id, limit, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = readable(actor, character_id);
    const R = await rules();
    const d = R.derive(c.sheet);
    const x = d.xp || { total: Number(c.sheet.xp) || 0, level: d.level, next: null, toNext: 0, levelUpAvailable: false };
    const mode = progressionMode(actor);
    const log = (Array.isArray(c.sheet.xpLog) ? c.sheet.xpLog : []).slice(-limit).reverse();
    const out = [`# ${L('Points d’expérience', 'Experience Points')} — ${c.name}`, '',
      `- ${L('Total', 'Total')}${C}${numText(x.total, lang)} XP · ${L('niveau', 'level')} ${x.level}${x.next != null ? ` · ${L('niveau suivant à', 'next level at')} ${numText(x.next, lang)} XP (${L(`encore ${numText(x.toNext, lang)}`, `${numText(x.toNext, lang)} to go`)})` : ''}`,
      `- ${x.levelUpAvailable ? L(`Montée de niveau disponible (niveau ${x.xpLevel} atteint en XP) : le joueur la fait quand il veut.`, `Level up available (level ${x.xpLevel} reached in XP): the player takes it whenever they like.`) : L('Pas de montée de niveau disponible.', 'No level up available.')}`];
    if (mode === 'milestones') out.push(`- ${L('La campagne progresse aux jalons : le MJ décide des montées de niveau, l’XP n’est qu’indicative.', 'The campaign uses milestones: the GM decides when characters level up, XP is only for information.')}`);
    else if (mode === 'xp') out.push(`- ${L('La campagne progresse à l’XP.', 'The campaign levels up with XP.')}`);
    out.push('', `## ${L('Registre d’XP', 'XP log')} (${(c.sheet.xpLog || []).length})`);
    out.push(...(log.length ? log.map((e) => `- ${e.at ? when(e.at) : '?'} · ${Number(e.amount) >= 0 ? '+' : '−'}${numText(Math.abs(Number(e.amount) || 0), lang)} XP${e.reason ? ` — ${e.reason}` : ''}${e.by ? ` — ${L('par', 'by')} ${e.by}` : ''}${e.session ? ` — ${L('session', 'session')} ${e.session}` : ''}`) : [L('Vide.', 'Empty.')]));
    return ok(out.join('\n'), { characterId: c.id, xp: x, progression: mode, log });
  });

  tool('award_xp', { hints: EDIT, description: D.award_xp,
    input: {
      character_ids: z.array(z.string().min(1).max(64)).min(1).max(30).describe(D.ax_ids),
      amount: z.number().int().min(1).max(1000000).describe(D.ax_amount),
      reason: z.string().max(200).optional().describe(D.ax_reason),
      session_id: z.string().max(64).optional().describe(D.ax_session),
      campaign: campaignArg,
    } },
  async ({ character_ids, amount, reason, session_id, campaign }) => {
    const actor = actorForCharacter(character_ids[0], campaign);
    // 4.0 (table-joueurs-2) : campagne tenue par les joueurs, tout joueur donne l'XP (geste « xp » de la liste blanche)
    if (!actor.isGm && !peutCommeMj(ctx, actor, 'xp')) throw localError(403, 'forbidden', L('Réservé au MJ de la campagne.', 'Only the campaign’s GM can do this.'));
    // tous les personnages doivent être de la même campagne (même erreur qu'un identifiant inconnu)
    for (const id of character_ids.slice(1)) actorForCharacter(id, actor.campaignId);
    // même service que l'écran du MJ (chantier H) : MJ seulement, journalisé, notifié, refusé en campagne « jalons »
    const res = await xpAwards.award(ctx, actor, { awards: character_ids.map((characterId) => ({ characterId, amount })), reason: reason || '', sessionId: session_id });
    const r = { items: res.items.map((it) => ({ characterId: it.characterId, name: it.name, amount: it.amount, xp: it.total ?? null, levelUp: !!it.levelUpAvailable })) };
    const many = r.items.length > 1;
    const lines = [L(`XP accordée : ${numText(amount, lang)}${many ? ` à chacun des ${r.items.length} personnages` : ''}${reason ? ` (${reason})` : ''}.`, `XP awarded: ${numText(amount, lang)}${many ? ` to each of the ${r.items.length} characters` : ''}${reason ? ` (${reason})` : ''}.`), ''];
    for (const it of r.items) lines.push(`- **${it.name}** +${numText(it.amount, lang)} XP${it.xp != null ? ` → ${numText(it.xp, lang)} XP${it.levelUp ? L(' — montée de niveau disponible', ' — level up available') : ''}` : ''}`);
    lines.push('', L('Chaque joueur est prévenu ; la ligne est dans le registre d’XP et l’historique de sa fiche (il peut l’annuler).', 'Each player is notified; the line is in their XP log and sheet history (they can undo it).'));
    return ok(lines.join('\n'), { items: r.items.map(({ levelUp, ...it }) => (it.xp == null ? { characterId: it.characterId, name: it.name, amount: it.amount } : { ...it, levelUp })) });
  });

  // ------------------------------------------------------------------------------------------------ registres
  const fieldTypeText = (f) => {
    const T2 = { text: ['texte', 'text'], longtext: ['texte long', 'long text'], number: ['nombre', 'number'], qty: ['quantité', 'quantity'], money: ['montant', 'money'], rating: ['note', 'rating'], select: ['liste', 'list'], choice: ['choix', 'choice'], date: ['date', 'date'], entry: ['fiche', 'entry'], person: ['personne', 'person'] };
    const base = L(...(T2[f.type] || T2.text));
    if (f.type === 'rating') return `${base} 0-${f.max || 5}${f.half ? L(', demi-points', ', half points') : ''}`;
    if ((f.type === 'select' || f.type === 'choice') && f.options?.length) return `${base} : ${f.options.join(', ')}`.replace(' : ', C);
    return base;
  };
  const valueText = (f, v) => {
    if (v === undefined || v === null || v === '') return '';
    if (f.type === 'money') return typeof v === 'number' ? moneyText(v, lang) : String(v);
    if (f.type === 'rating') return `${v}/${f.max || 5}`;
    if (f.type === 'entry') return typeof v === 'object' ? String(v.title || '') : String(v);
    return typeof v === 'object' ? clip(JSON.stringify(v), 80) : clip(v, 200);
  };
  const regVis = (e) => F.visL(e.visibility);

  tool('list_registers', { hints: RO, description: D.list_registers,
    input: { register_id: z.string().max(64).optional().describe(D.lr_id), limit: z.number().int().min(1).max(500).default(50).describe(D.lr_limit), campaign: campaignArg } },
  async ({ register_id, limit, campaign }) => {
    if (!register_id) {
      const actor = actorIn(campaign);
      assertModule(ctx, actor, 'registres'); // 2.6 (A14) : registres éteints par le MJ de cette campagne
      const cols = entries.list(ctx, actor, { type: 'collection', limit: 200 }).items;
      cols.sort((a, b) => Number(b.mine) - Number(a.mine));
      const out = [`# ${L('Registres', 'Registers')} (${cols.length})`, ''];
      const items = cols.map((col) => {
        const n = entries.list(ctx, actor, { parent: col.id, type: 'collection_item', limit: 500 }).items.length;
        out.push(`- **${F.title(col.title)}** — ${col.mine ? L('à toi', 'yours') : `${L('par', 'by')} ${col.ownerName}`} · ${regVis(col)} · ${n} ${L(n > 1 ? 'entrées' : 'entrée', n === 1 ? 'entry' : 'entries')} — id \`${col.id}\``);
        return { id: col.id, title: col.title, mine: col.mine, visibility: col.visibility, count: n, template: col.data?.template || null };
      });
      if (!cols.length) out.push(L('Aucun registre lisible.', 'No readable register.'));
      return ok(out.join('\n'), { items });
    }
    const actor = actorForEntry(register_id, campaign);
    const col = entries.get(ctx, actor, register_id, { withContext: false });
    if (col.type !== 'collection') throw localError(400, 'bad_request', L('Cette entrée n’est pas un registre (type « collection » attendu).', 'This entry is not a register (expected type "collection").'));
    const fields = registerFields(col);
    const its = entries.list(ctx, actor, { parent: col.id, type: 'collection_item', limit, full: true, sort: 'created' }).items;
    const out = [`# ${F.title(col.title)}`, '', `- ${col.mine ? L('À toi', 'Yours') : `${L('Par', 'By')} ${col.ownerName}`} · ${regVis(col)} · id \`${col.id}\``,
      `- ${L('Champs', 'Fields')}${C}${fields.map((f) => `\`${f.key}\`${f.label ? L(` « ${f.label} »`, ` "${f.label}"`) : ''} (${fieldTypeText(f)}${f.main ? L(', principal', ', main') : ''})`).join(L(' ; ', '; '))}`];
    if (col.data?.stock?.resource) out.push(`- ${L('Relié à la réserve', 'Linked to the stock')} \`${col.data.stock.resource}\`${col.data.stock.field ? ` (${L('champ', 'field')} \`${col.data.stock.field}\`)` : ''}`);
    out.push('', `## ${L('Entrées', 'Entries')} (${its.length})`);
    if (!its.length) out.push(L('Aucune entrée.', 'No entry.'));
    for (const it of its) {
      const vals = fields.filter((f) => !f.main).map((f) => { const v = valueText(f, it.data?.[f.key]); return v ? `${f.label || f.key}${C}${v}` : ''; }).filter(Boolean);
      out.push(`- **${F.title(it.title)}**${it.data?.n ? L(` (n° ${it.data.n})`, ` (no. ${it.data.n})`) : ''}${vals.length ? ` — ${vals.join(' · ')}` : ''}${it.visibility !== col.visibility ? ` — ${regVis(it)}` : ''}${it.body ? ` — ${F.memberInline(clip(it.body, 160))}` : ''}`);
    }
    if (col.mine) out.push('', `_${L('Pour ajouter une entrée (avec l’accord du joueur) : add_register_entry.', 'To add an entry (with the player’s agreement): add_register_entry.')}_`);
    return ok(out.join('\n'), { register: { id: col.id, title: col.title, mine: col.mine, visibility: col.visibility, fields }, items: its.map((it) => ({ id: it.id, title: it.title, data: it.data, visibility: it.visibility, createdAt: it.createdAt })) });
  });

  tool('add_register_entry', { hints: ADD, description: D.add_register_entry,
    input: {
      register_id: z.string().min(1).max(64).describe(D.lr_id),
      values: z.record(z.string(), z.unknown()).describe(D.ar_values),
      note: z.string().max(20000).optional().describe(D.ar_note),
      visibility: z.enum(['private', 'gm', 'group']).optional().describe(D.ar_vis),
      campaign: campaignArg,
    } },
  async ({ register_id, values, note, visibility, campaign }) => {
    const actor = actorForEntry(register_id, campaign);
    const col = entries.get(ctx, actor, register_id, { withContext: false });
    if (col.type !== 'collection') throw localError(400, 'bad_request', L('Cette entrée n’est pas un registre (type « collection » attendu).', 'This entry is not a register (expected type "collection").'));
    // comme dans l'appli : seul l'auteur du registre y ajoute des entrées (jamais un invité)
    if (!col.mine || actor.role === 'guest') throw localError(403, 'forbidden', L('Tu ne peux ajouter une entrée qu’à tes propres registres.', 'You can only add entries to your own registers.'));
    const fields = registerFields(col);
    const main = fields.find((f) => f.main);
    const data = {}, ignored = [], errors = [];
    for (const [k, v] of Object.entries(values || {})) {
      const f = fields.find((x) => x.key === k) || fields.find((x) => x.label && norm(x.label) === norm(k));
      if (!f) { ignored.push(k); continue; }
      const r = fieldValue(f, v, lang);
      if (r.error) errors.push(r.error); else if (r.value !== undefined) data[f.key] = r.value;
    }
    // champ inconnu : rien n'est créé (pas de pièce vide ni à moitié remplie), l'erreur liste les champs du registre (QA MJ-24)
    if (ignored.length) {
      throw localError(400, 'unknown_fields', `${L('Champs inconnus dans ce registre', 'Unknown fields in this register')}${C}${ignored.map((k) => clip(k, 40)).join(', ')}. ${L('Rien n’a été ajouté. Champs du registre', 'Nothing was added. Register fields')}${C}${fields.map((f) => `${f.key} (${f.type})`).join(', ')}.`);
    }
    if (errors.length) throw localError(400, 'bad_value', errors.join(' '));
    const items = entries.list(ctx, actor, { parent: col.id, type: 'collection_item', limit: 500 }).items;
    data.n = items.reduce((m, x) => Math.max(m, Number(x.data?.n) || 0), 0) + 1;
    const title = String(data[main.key] ?? '').trim() || L(`Pièce n° ${data.n}`, `Item no. ${data.n}`);
    data[main.key] = title;
    const vis = visibility || (col.visibility === 'custom' ? 'private' : col.visibility) || 'private';
    const e = entries.create(ctx, actor, { type: 'collection_item', title, body: note || '', parentId: col.id, data, visibility: vis });
    const lines = [L(`Ajouté au registre « ${F.title(col.title)} » : « ${e.title} » (n° ${data.n}, ${F.visL(e.visibility)}) — id \`${e.id}\`.`, `Added to the register "${F.title(col.title)}": "${e.title}" (no. ${data.n}, ${F.visL(e.visibility)}) — id \`${e.id}\`.`)];
    // registre relié à une réserve d'un personnage du joueur (chantier E) : PROPOSITION, jamais appliquée ici
    const link = col.data?.stock;
    const offers = [];
    if (link?.characterId && link.resource) {
      const qty = Number(data[link.field || 'nb']);
      const delta = Number.isFinite(qty) && qty ? qty * (Number(link.sign) < 0 ? -1 : 1) : 0;
      let mine = null;
      try { mine = characters.get(ctx, actor, link.characterId); } catch { mine = null; }
      if (delta && mine?.mine) offers.push({ message: L(`Reporter ${delta > 0 ? '+' : ''}${delta} dans la réserve « ${link.resource} » de ${mine.name} ?`, `Apply ${delta > 0 ? '+' : ''}${delta} to ${mine.name}’s "${link.resource}" stock?`), action: 'stock', args: { id: link.resource, delta }, characterId: link.characterId });
    }
    if (offers.length) {
      lines.push('', `## ${L('Proposition (rien n’est appliqué)', 'Offer (nothing applied)')}`);
      for (const o of offers) lines.push(`- ${o.message} → update_stock \`${JSON.stringify({ character_id: o.characterId, stock: o.args.id, delta: o.args.delta })}\``);
      lines.push(L('Demande d’abord au joueur ; s’il accepte, applique-la avec update_stock.', 'Ask the player first; if they agree, apply it with update_stock.'));
    }
    return ok(lines.join('\n'), { entry: { id: e.id, title: e.title, data: e.data, visibility: e.visibility, parentId: col.id }, offers });
  });

  // ------------------------------------------------------------------------------------------------ cartes
  const TERRAIN = {
    square: { [SQ.floor]: ['sol', 'floor'], [SQ.door]: ['porte', 'door'], [SQ.water]: ['eau', 'water'], [SQ.rough]: ['terrain difficile', 'difficult terrain'], [SQ.stairs]: ['escalier', 'stairs'], [SQ.rock]: ['roche', 'rock'], [SQ.empty]: ['vide', 'empty'] },
    hex: { [HEX.plain]: ['plaine', 'plains'], [HEX.forest]: ['forêt', 'forest'], [HEX.hills]: ['collines', 'hills'], [HEX.mountain]: ['montagnes', 'mountains'], [HEX.water]: ['eau', 'water'], [HEX.swamp]: ['marais', 'swamp'], [HEX.none]: ['sans terrain', 'no terrain'] },
  };
  const SYMBOL_NAMES = { star: ['étoile', 'star'], chest: ['coffre', 'chest'], altar: ['autel', 'altar'], statue: ['statue', 'statue'], trap: ['piège', 'trap'], pillar: ['pilier', 'pillar'], fire: ['feu', 'fire'], skull: ['crâne', 'skull'], well: ['puits', 'well'], tree: ['arbre', 'tree'], tower: ['tour', 'tower'], ruin: ['ruines', 'ruins'], cave: ['grotte', 'cave'], camp: ['camp', 'camp'], castle: ['château', 'castle'], boat: ['bateau', 'boat'] };
  /** Résumé d'une carte à partir de la data REÇUE par le lecteur (déjà projetée par le service pour un non-MJ). */
  function mapSummary(e, data, { maxCells = 200, players = false } = {}) {
    const out = [];
    const info = { id: e.id, title: e.title, visibility: e.visibility, fog: isFogged(data), grid: null, revealed: null, total: null };
    if (!hasGrid(data)) {
      out.push(`- ${L('Carte sans grille (image et repères seulement)', 'Map without a grid (image and pins only)')}${data?.image || data?.assetId ? L(' ; image jointe', '; image attached') : ''}.`);
      return { text: out, info };
    }
    let m;
    try { m = decodeMap(data); } catch { out.push(`- ${L('Données de carte illisibles.', 'Unreadable map data.')}`); return { text: out, info }; }
    const unknown = [...m.cells].filter((ch) => ch === '?').length;
    const revealedIdx = [];
    for (let i = 0; i < m.n; i++) if (m.cells[i] !== '?' && (!m.fogOn || m.rev[i] === 'r')) revealedIdx.push(i);
    info.grid = { kind: m.kind, cols: m.cols, rows: m.rows }; info.revealed = revealedIdx.length; info.total = m.n;
    out.push(`- ${m.kind === 'hex' ? L('Hexagones', 'Hexes') : L('Cases carrées', 'Square cells')} ${m.cols} × ${m.rows} (${m.n}) · ${m.fogOn ? L(`brouillard : ${revealedIdx.length} ${revealedIdx.length > 1 ? 'cases révélées' : 'case révélée'} sur ${m.n}`, `fog of war: ${revealedIdx.length} of ${m.n} cells revealed`) : L('sans brouillard', 'no fog of war')}${unknown ? L(` · ${unknown} ${unknown > 1 ? 'cases inconnues' : 'case inconnue'} pour toi`, ` · ${unknown} ${unknown > 1 ? 'cells' : 'cell'} unknown to you`) : ''}${players ? L(' (vue des joueurs)', ' (players’ view)') : ''}`);
    const counts = new Map();
    for (const i of revealedIdx) counts.set(m.cells[i], (counts.get(m.cells[i]) || 0) + 1);
    const names = TERRAIN[m.kind];
    const terr = [...counts].filter(([ch]) => names[ch] && ch !== SQ.rock && ch !== HEX.none && ch !== SQ.empty).sort((a, b) => b[1] - a[1]).map(([ch, n]) => `${L(...names[ch])} ${n}`);
    if (terr.length) out.push(`- ${L('Terrain révélé', 'Revealed terrain')}${C}${terr.join(', ')}`);
    if (m.kind === 'hex') {
      const feats = revealedIdx.filter((i) => m.feat[i] && m.feat[i] !== 'a');
      const villages = feats.filter((i) => (m.feat.charCodeAt(i) - 97) & 2).map((i) => cellName(m, i));
      const roads = feats.filter((i) => (m.feat.charCodeAt(i) - 97) & 1).length;
      if (villages.length) out.push(`- ${L('Villages', 'Villages')}${C}${villages.slice(0, 40).join(', ')}`);
      if (roads) out.push(`- ${L('Hexagones avec route', 'Hexes with a road')}${C}${roads}`);
      if (m.fogOn && revealedIdx.length && revealedIdx.length < m.n) {
        const shown = revealedIdx.slice(0, maxCells).map((i) => `${cellName(m, i)} ${L(...(names[m.cells[i]] || ['?', '?']))}`);
        out.push(`- ${L('Hexagones révélés', 'Revealed hexes')}${C}${shown.join(', ')}${revealedIdx.length > maxCells ? ` (+${revealedIdx.length - maxCells})` : ''}`);
      }
    }
    const labels = m.labels.filter((l) => typeof l.text === 'string');
    if (labels.length) out.push(`- ${L('Étiquettes', 'Labels')}${C}${labels.slice(0, 60).map((l) => `« ${clip(l.text, 60)} »${l.gm ? L(' (MJ seulement)', ' (GM only)') : ''}`).join(', ')}`);
    const syms = m.symbols.filter((s) => Number.isInteger(s.i));
    if (syms.length) out.push(`- ${L('Symboles', 'Symbols')}${C}${syms.slice(0, 60).map((s) => `${L(...(SYMBOL_NAMES[s.s] || [s.s, s.s]))} ${cellName(m, s.i)}${s.gm ? L(' (MJ seulement)', ' (GM only)') : ''}`).join(', ')}`);
    const notes = Object.entries(m.notes || {});
    if (notes.length) out.push(`- ${L('Notes secrètes du MJ', 'GM’s secret notes')}${C}${notes.slice(0, 40).map(([i, txt]) => `${cellName(m, Number(i))} : ${clip(txt, 80)}`.replace(' : ', C)).join(' ; ')}`);
    if (m.rooms?.length) out.push(`- ${L('Salles (MJ)', 'Rooms (GM)')}${C}${m.rooms.length}`);
    // 4.0 (plans-lieux) : plan du bâtiment tel que le lecteur le reçoit (déjà projeté pour un joueur : brouillard, secrets)
    if (planHasContent(m.plan)) {
      const edges = `${m.plan.eh || ''}${m.plan.ev || ''}`;
      const n = (f) => [...edges].filter(f).length;
      const e = m.plan.etage;
      const floor = e ? (e.nom ? clip(e.nom, 40) : e.n === 0 ? L('rez-de-chaussée', 'ground floor') : e.n > 0 ? L(`étage ${e.n}`, `floor ${e.n}`) : L(`sous-sol ${-e.n}`, `basement ${-e.n}`)) : '';
      out.push(`- ${L('Plan du bâtiment', 'Building plan')}${C}${L('murs fins', 'thin walls')} ${n((ch) => ch === 'w')}, ${L('portes', 'doors')} ${n(isDoorCode)}, ${L('fenêtres', 'windows')} ${n((ch) => ch === 'n')}${floor ? ` · ${floor}` : ''} (${L('état dessiné ; une porte ouverte en jeu vit sur le plateau', 'as drawn; a door opened in play lives on the board')})`);
      const items = (m.plan.items || []).filter((it) => MOBILIER[it.t]);
      if (items.length) out.push(`- ${L('Mobilier', 'Furniture')}${C}${items.slice(0, 60).map((it) => `${L(MOBILIER[it.t].fr, MOBILIER[it.t].en)}${it.nom ? ` « ${clip(it.nom, 40)} »` : ''} ${cellName(m, it.r * m.cols + it.c)}${it.gm ? L(' (MJ seulement)', ' (GM only)') : ''}`).join(', ')}${items.length > 60 ? ` (+${items.length - 60})` : ''}`);
    }
    return { text: out, info };
  }

  tool('get_map', { hints: RO, description: D.get_map,
    input: {
      map_id: z.string().max(64).optional().describe(D.gm_map),
      as_players: z.boolean().optional().describe(D.gm_asPlayers),
      max_cells: z.number().int().min(0).max(2000).default(200).describe(D.gm_cells),
      campaign: campaignArg,
    } },
  async ({ map_id, as_players, max_cells, campaign }) => {
    if (!map_id) {
      const actor = actorIn(campaign);
      const maps = entries.list(ctx, actor, { type: 'map', limit: 100, full: false }).items;
      const out = [`# ${L('Cartes', 'Maps')} (${maps.length})`, ''];
      const items = maps.map((e) => {
        const s = mapSummary(e, e.data || {}, { maxCells: 0 });
        out.push(`- **${F.title(e.title)}** — ${F.visL(e.visibility)} · ${e.mine ? L('à toi', 'yours') : `${L('par', 'by')} ${e.ownerName}`} — id \`${e.id}\``, ...s.text.slice(0, 1).map((x) => `  ${x.slice(2)}`));
        return s.info;
      });
      if (!maps.length) out.push(L('Aucune carte lisible.', 'No readable map.'));
      return ok(out.join('\n'), { items });
    }
    const actor = actorForEntry(map_id, campaign);
    // la data arrive déjà projetée par le service pour un lecteur qui n'est ni MJ ni l'auteur (brouillard, secrets)
    const e = entries.get(ctx, actor, map_id);
    if (e.type !== 'map') throw localError(400, 'bad_request', L('Cette entrée n’est pas une carte.', 'This entry is not a map.'));
    const data = as_players ? projectMapData(e.data || {}) : e.data || {};
    const s = mapSummary(e, data, { maxCells: max_cells, players: !!as_players });
    // repères lisibles (filtrés par le service) ; l'entrée liée n'est nommée que si le lecteur peut la lire.
    // Vue des joueurs (as_players) : seulement les repères publiés au groupe, et l'entrée liée si le groupe la lit (QA MJ-22)
    const pins = (e.children || []).filter((x) => x.type === 'pin' && (!as_players || x.visibility === 'group')).map((p) => {
      let link = null;
      if (p.data?.entryId) { try { link = entries.get(ctx, actor, String(p.data.entryId), { withContext: false }); } catch { link = null; } }
      if (link && as_players && link.visibility !== 'group') link = null;
      return { id: p.id, title: p.title, visibility: p.visibility, x: Number.isFinite(Number(p.data?.x)) ? Number(p.data.x) : null, y: Number.isFinite(Number(p.data?.y)) ? Number(p.data.y) : null, link: link ? { id: link.id, title: link.title, type: link.type } : null };
    });
    const out = [`# ${F.title(e.title)}`, '', `- ${F.visL(e.visibility)} · ${e.mine ? L('à toi', 'yours') : `${L('par', 'by')} ${e.ownerName}`} · id \`${e.id}\``, ...s.text];
    if (pins.length) {
      out.push('', `## ${L('Repères', 'Pins')} (${pins.length})`);
      for (const p of pins) {
        const pos = p.x !== null && p.y !== null ? L(` (${Math.round(p.x * 100)} %, ${Math.round(p.y * 100)} %)`, ` (${Math.round(p.x * 100)}%, ${Math.round(p.y * 100)}%)`) : '';
        out.push(`- **${F.title(p.title)}**${pos}${p.link ? ` → ${F.title(p.link.title)} (${F.typeL(p.link.type)}, \`${p.link.id}\`)` : ''}${p.visibility !== 'group' ? ` — ${F.visL(p.visibility)}` : ''}`);
      }
    }
    // 2.3 : jetons du plateau tels que le lecteur les voit (vue des joueurs : la projection des joueurs, jetons cachés retirés)
    let pieces = [];
    if (hasGrid(e.data)) {
      try {
        // vue des joueurs : la projection du serveur, vue du groupe comprise (vision et lumière, 2.5)
        const b = as_players ? boardSvc.forPlayers(ctx, actor, map_id) : boardSvc.get(ctx, actor, map_id).board;
        pieces = (b.tokens || []).map((x) => ({ id: x.id, name: x.name, kind: x.k, size: x.size, hidden: !!x.hidden }));
        if (pieces.length) {
          const names = new Map(campaigns.listMembers(ctx, actor.campaignId).map((m) => [m.id, m.displayName]));
          out.push('', ...piecesLines(b, gridInfo(e.data.grid), { lang, memberName: (id) => names.get(id) || '', title: F.title }));
        }
      } catch { /* plateau illisible : la carte reste lisible */ }
    }
    // 4.3 (cartographes) : carte des joueurs (calque tracé de mémoire par les membres), en lecture seule, telle que le
    // lecteur la voit (masquée : rien d'autre que le masque pour qui ne modère pas ; vue des joueurs : idem)
    let calque;
    const cq = calqueSvc.pourLecteur(ctx, actor, map_id);
    if (cq && (cq.calque.masque || cq.calque.items.length)) {
      const vus = as_players && cq.calque.masque ? [] : cq.calque.items;
      calque = { masque: cq.calque.masque, items: vus.map((x) => ({ id: x.id, k: x.k })) };
      const GENRE = { riviere: L('rivière', 'river'), chemin: L('chemin', 'path'), autre: L('tracé', 'line') };
      out.push('', `## ${L('Carte des joueurs', 'Players’ map')} (${vus.length})`);
      if (cq.calque.masque) out.push(L('- Masquée par le MJ : les joueurs ne la voient pas.', '- Hidden by the GM: players do not see it.'));
      for (const x of vus.slice(0, 40)) {
        const pos = x.k === 'p' ? ` (${Math.round(x.x * 100)}${L(' %', '%')}, ${Math.round(x.y * 100)}${L(' %', '%')})` : '';
        const quoi = x.k === 'p' ? L('repère', 'marker') : GENRE[x.g] || GENRE.autre;
        out.push(`- ${quoi}${x.nom ? ` ${F.memberInline(x.nom)}` : ''}${pos} — ${L('par', 'by')} ${cq.auteurs[x.by] || '?'} · ${x.sur === false ? L('incertain', 'uncertain') : L('sûr', 'sure')}${x.note ? ` · ${F.memberInline(x.note)}` : ''}`);
      }
      if (vus.length > 40) out.push(L(`- … et ${vus.length - 40} autres`, `- … and ${vus.length - 40} more`));
    }
    if (e.body) out.push('', `## ${L('Texte', 'Text')}`, '', F.member(F.clip(e.body, 4000), e.ownerName));
    return ok(out.join('\n'), { map: s.info, pins, pieces, ...(calque ? { calque } : {}) });
  });

  // ------------------------------------------------------------------------------------------------ rapport d'expédition
  const EXP_STATUS = { proposed: ['proposée', 'proposed'], scheduled: ['planifiée', 'scheduled'], done: ['terminée', 'done'], cancelled: ['annulée', 'canceled'] };
  /** « Goblin Warrior (1 sur 4) » : un seul des quatre est tombé (QA MJ-16, même règle que l'appli). */
  const defeatedText = (x) => `${x.name}${x.of > 1 ? L(` (${x.n} sur ${x.of})`, ` (${x.n} of ${x.of})`) : x.n > 1 ? ` ×${x.n}` : ''}`;
  /** Dégâts infligés : PV réellement perdus, et ce que le meneur a annoncé s'il a demandé plus (QA MJ-11). */
  const dealtText = (cb) => {
    const real = Number.isFinite(Number(cb.dealtReal)) ? Number(cb.dealtReal) : cb.dealt;
    return `${L('dégâts infligés', 'damage dealt')} ${real}${cb.dealt > real ? L(` (${cb.dealt} annoncés)`, ` (${cb.dealt} rolled)`) : ''}`;
  };
  const FEED_KIND = { loot: ['butin', 'loot'], kill: ['ennemi vaincu', 'kill'], quote: ['citation', 'quote'], clue: ['indice', 'clue'], npc: ['PNJ', 'NPC'], place: ['lieu', 'place'], death: ['mort', 'death'], level: ['niveau', 'level up'], rest: ['repos', 'rest'], other: ['autre', 'other'] };
  const ids = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (x && typeof x === 'object' ? x.id : x)).filter((x) => typeof x === 'string' && x);

  /**
   * Matière d'un rapport d'expédition (4.3 : servie par session_recap_context avec `expedition_id` ; l'ancien outil
   * expedition_report_context, regroupé, répond encore une version par la même fonction). `expedition_id` « latest » (ou
   * absent) : la dernière expédition passée.
   */
  async function expeditionMaterial({ expedition_id, session_id, max_entries = 80, campaign }) {
    if (expedition_id === 'latest') expedition_id = undefined;
    let actor = expedition_id ? actorForEntry(expedition_id, campaign) : actorIn(campaign);
    assertModule(ctx, actor, 'expeditions'); // 2.6 (A14)
    // même règle que la route REST …/expeditions/:id/report-material (services/marches.js) : joueur ou MJ, pas d'invité
    if (!['gm', 'player'].includes(actor.role)) throw localError(403, 'forbidden', L('Réservé aux joueurs et au MJ : un invité ne prépare pas de rapport d’expédition.', 'Players and the GM only: a guest cannot prepare an expedition report.'));
    let exp = null;
    if (expedition_id) {
      exp = entries.get(ctx, actor, expedition_id);
      if (exp.type !== 'expedition') throw localError(400, 'bad_request', L('Cette entrée n’est pas une expédition.', 'This entry is not an expedition.'));
    } else {
      const all = entries.list(ctx, actor, { type: 'expedition', limit: 100, full: true }).items.filter((x) => x.data?.status !== 'cancelled');
      const today = new Date().toISOString().slice(0, 10);
      const past = all.filter((x) => x.data?.date && x.data.date <= today).sort((a, b) => String(b.data.date).localeCompare(String(a.data.date)));
      const pick = past[0] || all[0];
      if (pick) exp = entries.get(ctx, actor, pick.id);
    }
    if (session_id) actor = actorForEntry(session_id, actor.campaignId);
    // séances de l'expédition : liens explicites (chantier H), séances qui citent l'expédition, liens, même date
    const sessionsAll = entries.list(ctx, actor, { type: 'session', limit: 200, full: false }).items;
    let sids = [...new Set([...(session_id ? [session_id] : []), ...ids(exp?.data?.sessionId), ...ids(exp?.data?.sessionIds), ...ids(exp?.data?.sessions)])];
    if (!sids.length && exp) {
      sids = sessionsAll.filter((s) => s.data?.expeditionId === exp.id || ids(s.data?.expeditions).includes(exp.id)).map((s) => s.id);
      if (!sids.length) sids = [...(exp.links || []), ...(exp.backlinks || [])].filter((l) => l.type === 'session').map((l) => l.id);
      if (!sids.length && exp.data?.date) sids = sessionsAll.filter((s) => s.data?.date === exp.data.date).map((s) => s.id);
    }
    if (!exp && !sids.length && sessionsAll[0]) sids = [sessionsAll[0].id];
    sids = sids.slice(0, 4);
    const out = [];
    const vis = (e) => (e.visibility === 'group' ? '' : ` — ${F.visL(e.visibility).toUpperCase()}${L(' (pas pour le groupe sans accord)', ' (not for the group without agreement)')}`);
    if (exp) {
      const d = exp.data || {};
      const chars = characters.list(ctx, actor, {});
      const members = new Map(campaigns.listMembers(ctx, actor.campaignId).map((m) => [m.id, m.displayName]));
      const party = (Array.isArray(d.signups) ? d.signups : []).map((s) => `${chars.find((c) => c.id === s.characterId)?.name || '?'} (${members.get(s.userId) || '?'})`);
      out.push(`# ${L('Rapport d’expédition : matière', 'Expedition report: material')} — ${F.title(exp.title)}`, '',
        `- id \`${exp.id}\` · ${F.visL(exp.visibility)}${d.status ? ` · ${L('statut', 'status')}${C}${EXP_STATUS[d.status] ? L(...EXP_STATUS[d.status]) : clip(d.status, 40)}` : ''}${d.date ? ` · ${d.date}${d.time ? ` ${d.time}` : ''}` : ''}`);
      // but et lieu : texte libre des membres, balisé (Forge QA6)
      if (d.goal) out.push(`- ${L('But', 'Goal')}${C}${F.memberInline(clip(d.goal, 400))}`);
      if (d.place) out.push(`- ${L('Lieu', 'Place')}${C}${F.memberInline(clip(d.place, 200))}`);
      if (party.length) out.push(`- ${L('Compagnie', 'Party')}${C}${party.join(', ')}`);
      // chroniqueur : { userId, characterId, at, by } (chantier H), ou un identifiant seul (données plus anciennes)
      const chron = d.chronicler && typeof d.chronicler === 'object' ? d.chronicler : (d.chronicler || d.chroniclerId) ? { userId: String(d.chronicler || d.chroniclerId) } : null;
      if (chron) {
        const who = members.get(chron.userId) || null;
        const ch = chars.find((c) => c.id === chron.characterId || c.id === chron.userId)?.name || null;
        const txt = ch && who ? `${ch} (${who})` : ch || who;
        if (txt) out.push(`- ${L('Chroniqueur', 'Chronicler')}${C}${txt}`);
      }
      if (d.reportId) out.push(`- ${L('Rapport existant', 'Existing report')}${C}\`${d.reportId}\``);
      if (exp.body) out.push('', `## ${L('Texte de l’expédition', 'Expedition text')}`, '', F.member(F.clip(exp.body, 3000), exp.ownerName));
    } else out.push(`# ${L('Rapport d’expédition : matière', 'Expedition report: material')}`, '', L('Aucune expédition lisible : matière tirée de la dernière session.', 'No readable expedition: material taken from the latest session.'));
    const structured = { expedition: exp ? { id: exp.id, title: exp.title, data: exp.data, visibility: exp.visibility } : null, sessions: [] };
    for (const sid of sids) {
      let s;
      try { s = entries.get(ctx, actor, sid, { withContext: false }); } catch { continue; }
      if (s.type !== 'session') continue;
      out.push('', `## ${L('Session', 'Session')} — ${F.title(s.title)} (\`${s.id}\`)${s.data?.date ? ` — ${s.data.date}` : ''}`);
      if (s.body) out.push('', F.member(F.clip(s.body, 3000), s.ownerName));
      const feed = sessions.feed(ctx, actor, s.id).slice(0, max_entries);
      if (feed.length) {
        // lignes écrites par les membres : un seul bloc de données pour tout le fil (audit 2.0, M-5)
        out.push('', `### ${L('Fil commun', 'Shared log')} (${feed.length})`, '<member_content>');
        for (const x of feed) out.push(`- ${when(x.createdAt).slice(11, 16)} · ${x.ownerName}${x.data?.kind && x.data.kind !== 'note' ? ` · ${FEED_KIND[x.data.kind] ? L(...FEED_KIND[x.data.kind]) : x.data.kind}` : ''} · ${F.neutral(clip(x.body || x.title, 300))}${vis(x)}`);
        out.push('</member_content>');
      }
      // bilan filtré pour le GROUPE (monstres cachés, lignes secrètes du MJ, dégâts des fiches non partagées : exclus)
      const dg = sessions.digest(ctx, actor, s.id, { audience: 'group' });
      if (dg.combats.length) {
        out.push('', `### ${L('Combats', 'Fights')}`);
        for (const cb of dg.combats) out.push(`- ${cb.name || L('Combat', 'Fight')} — ${cb.rounds} ${cb.rounds > 1 ? 'rounds' : 'round'}${cb.defeated.length ? ` — ${L('vaincus', 'defeated')}${C}${cb.defeated.map(defeatedText).join(', ')}` : ''}${cb.dealt ? ` — ${dealtText(cb)}` : ''}`);
      }
      if (dg.damage.length) out.push('', `### ${L('Dégâts subis', 'Damage taken')}`, ...dg.damage.map((x) => `- ${x.name}${C}${x.taken} ${L('PV', 'HP')}`));
      if (dg.loot.length) {
        out.push('', `### ${L('Butin', 'Loot')}`);
        for (const l of dg.loot) out.push(`- ${F.title(l.title)}${Object.keys(l.coins || {}).length ? ` — ${Object.entries(l.coins).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(' ')}` : ''}${l.items.length ? ` — ${l.items.map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ')}` : ''}`);
      }
      if (dg.revealed.length) out.push('', `### ${L('Documents révélés', 'Handouts revealed')}`, ...dg.revealed.map((x) => `- ${F.title(x.title)} (\`${x.id}\`)`));
      // cartes mises à jour pendant la session : la vue des JOUEURS seulement (brouillard appliqué), cartes publiées
      const maps = entries.list(ctx, actor, { type: 'map', since: dg.from, limit: 20, full: false }).items.filter((m) => m.visibility === 'group');
      if (maps.length) {
        out.push('', `### ${L('Cartes mises à jour (vue des joueurs)', 'Maps updated (players’ view)')}`);
        for (const m of maps) { const sm = mapSummary(m, projectMapData(m.data || {}), { maxCells: 0, players: true }); out.push(`- ${F.title(m.title)} (\`${m.id}\`)${sm.text[0] ? ` — ${sm.text[0].slice(2)}` : ''}`); }
      }
      structured.sessions.push({ id: s.id, title: s.title, feed: feed.length, combats: dg.combats, damage: dg.damage, loot: dg.loot, revealed: dg.revealed });
    }
    if (!sids.length) out.push('', L('Aucune session reliée à cette expédition : donne session_id si elle a eu lieu pendant une session.', 'No session linked to this expedition: give session_id if it happened during a session.'));
    out.push('', L('Rédige le rapport uniquement à partir de cette matière ; signale ce qui est incertain. Un rapport pour le groupe ne reprend que ce que le groupe peut lire (éléments marqués PRIVÉE, MJ ou PERSONNALISÉE : seulement avec l’accord de l’utilisateur). Ne publie rien sans son accord.',
      'Write the report only from this material; say when something is unclear. A report for the group only uses what the group can read (items marked PRIVATE, GM ONLY or CUSTOM: only with the user’s agreement). Publish nothing without their agreement.'));
    return ok(out.join('\n'), { ...structured, campaignId: actor.campaignId });
  }
  tool('expedition_report_context', { hints: RO, description: D.expedition_report_context,
    input: {
      expedition_id: z.string().max(64).optional().describe(D.er_exp),
      session_id: z.string().max(64).optional().describe(D.er_session),
      max_entries: z.number().int().min(1).max(300).default(80).describe(D.er_max),
      campaign: campaignArg,
    } },
  (a) => expeditionMaterial(a));

  // ------------------------------------------------------------------------------------------------ modèles
  const P2 = lang === 'en' ? {
    expedition: ({ expedition_id, campaign, language, style }) => [
      'Write the report of our expedition from the Grimoire de la Guilde.',
      `1. Call session_recap_context with expedition_id="${expedition_id || 'latest'}"${campaign ? ` and campaign="${campaign}"` : ''} to gather the material.`,
      `2. Write the report ${language === 'fr' ? 'in French' : language === 'both' ? 'in English, then a French version below a --- line' : 'in English'}: the party, the route and places, encounters and fights, loot and how it was shared, discoveries (map, clues, NPCs), open questions. Tone: ${style || 'a chronicler of the company, lively but faithful'}.`,
      '3. Do not invent anything: only use what the table wrote, and flag what is uncertain. The report is meant for the group: leave out anything private, "gm" or "custom" unless I agree.',
      '4. Show me the draft. Only then, offer to save it with create_entry (type "note", visibility "private", data {"kind": "expedition-report", "expeditionId": "<id>"}) and mention the expedition with entry:<id>. Never publish anything (publish_entry, post_session_event) without my explicit agreement.',
    ],
    prepare: ({ campaign, expedition_id, focus }) => [
      'Help me prepare the next game session: I am the GM.',
      `1. Check with whoami that I am a GM of the campaign${campaign ? ` "${campaign}"` : ''}; if not, say so and stop.`,
      `2. Gather the material: session_recap_context (latest session), list_entries (open quests: type "quest"; rumors: "rumor"; scheduled expeditions: "expedition"), list_characters (the party and their levels), get_map (maps and revealed areas), recent_activity.${expedition_id ? ` Focus on the expedition ${expedition_id} (get_entry, session_recap_context with expedition_id).` : ''}${focus ? ` Focus: ${focus}.` : ''}`,
      '3. Suggest: 3 to 5 possible scenes, the secrets and clues to reveal (each secret with two or three ways to find it), 2 or 3 SRD encounters fitting the party’s level (srd_lookup / srd_get, with each creature’s XP and the SRD XP budget per character), NPCs to bring back, and the loose threads.',
      '4. None of this may be seen by the players: publish nothing and do not post to the session log. If I ask you to save it, create a note with create_entry with visibility "gm" (GM only), never "group".',
    ],
  } : {
    expedition: ({ expedition_id, campaign, language, style }) => [
      'Rédige le rapport de notre expédition à partir du Grimoire de la Guilde.',
      `1. Appelle session_recap_context avec expedition_id="${expedition_id || 'latest'}"${campaign ? ` et campaign="${campaign}"` : ''} pour rassembler la matière.`,
      `2. Écris le rapport ${language === 'en' ? 'en anglais' : language === 'both' ? 'en français, puis une version anglaise sous une ligne ---' : 'en français'} : la compagnie, l’itinéraire et les lieux, les rencontres et les combats, le butin et son partage, les découvertes (carte, indices, PNJ), les questions en suspens. Ton : ${style || 'celui d’un chroniqueur de la compagnie, vivant mais fidèle'}.`,
      '3. N’invente rien : reprends seulement ce que la table a écrit, et signale ce qui est incertain. Le rapport est destiné au groupe : n’y mets rien de privé, « gm » ou « custom » sans mon accord.',
      '4. Montre-moi le brouillon. Ensuite seulement, propose de l’enregistrer avec create_entry (type "note", visibilité "private", data {"kind": "expedition-report", "expeditionId": "<id>"}) en citant l’expédition avec entry:<id>. Ne publie jamais rien (publish_entry, post_session_event) sans mon accord explicite.',
    ],
    prepare: ({ campaign, expedition_id, focus }) => [
      'Aide-moi à préparer la prochaine session : je suis le MJ.',
      `1. Vérifie avec whoami que je suis MJ de la campagne${campaign ? ` « ${campaign} »` : ''} ; sinon, dis-le et arrête-toi.`,
      `2. Rassemble la matière : session_recap_context (dernière session), list_entries (quêtes ouvertes : type "quest" ; rumeurs : "rumor" ; expéditions prévues : "expedition"), list_characters (la compagnie et ses niveaux), get_map (cartes et zones révélées), recent_activity.${expedition_id ? ` Concentre-toi sur l’expédition ${expedition_id} (get_entry, session_recap_context avec expedition_id).` : ''}${focus ? ` Thème : ${focus}.` : ''}`,
      '3. Propose : 3 à 5 scènes possibles, les secrets et indices à révéler (chaque secret avec deux ou trois façons de le découvrir), 2 ou 3 rencontres du SRD adaptées au niveau de la compagnie (srd_lookup / srd_get, avec l’XP de chaque créature et le budget d’XP par personnage du SRD), des PNJ à faire revenir, et les fils en suspens.',
      '4. Rien de tout cela ne doit être vu par les joueurs : ne publie rien et n’écris pas dans le fil de la session. Si je te demande de l’enregistrer, crée une note avec create_entry en visibilité "gm" (MJ seulement), jamais "group".',
    ],
  };

  server.registerPrompt('expedition_report', {
    title: TITLES_ALL.expedition_report[lang],
    description: D.p_expedition,
    argsSchema: {
      expedition_id: z.string().optional().describe(D.pa_expedition),
      campaign: z.string().optional().describe(K.D.pa_campaign),
      language: z.string().optional().describe(D.pa_language),
      style: z.string().optional().describe(K.D.pa_style),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P2.expedition(a).join('\n') } }] }));

  server.registerPrompt('prepare_session', {
    title: TITLES_ALL.prepare_session[lang],
    description: D.p_prepare,
    argsSchema: {
      campaign: z.string().optional().describe(K.D.pa_campaign),
      expedition_id: z.string().optional().describe(D.pa_expedition),
      focus: z.string().optional().describe(D.pa_focus),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P2.prepare(a).join('\n') } }] }));
  // 4.3 : la matière d'un rapport d'expédition est aussi servie par session_recap_context (expedition_id)
  return { expeditionMaterial };
}
