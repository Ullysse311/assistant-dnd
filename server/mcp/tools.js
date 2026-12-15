// Outils et prompts MCP du connecteur Claude.
// Règle : chaque outil appelle UNIQUEMENT les services, avec l'acteur du joueur du jeton (actorFor) — Claude ne voit jamais plus que lui.
// Langue (2.0, F1) : descriptions d'outils, de paramètres et de modèles, titres, résultats et messages d'erreur suivent
// user.lang (fr ou en) ; voir descriptions.js.
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { AppError } from '../lib/errors.js';
import { record as recordError } from '../services/errorlog.js';
import { actorFor } from '../lib/perms.js';
import { assertNotArchived } from '../lib/archived.js';
import * as entries from '../services/entries.js';
import { removeEntry } from '../services/entryremove.js';
import * as characters from '../services/characters.js';
import * as campaigns from '../services/campaigns.js';
import * as searchSvc from '../services/search.js';
import * as srd from '../services/srd.js';
import { rulesetId, rulesetName } from '../../shared/rulesets.js';
import { moduleOfTool, isOn } from '../../shared/modules.js';
import * as homebrew from '../services/homebrew.js';
import { visuelMcp } from '../services/visuels.js'; // 4.0 (chantier visuels) : visuel ou icône de la fiche
import * as dice from '../services/dice.js';
import { listActivity } from '../services/activity.js';
import * as combatSvc from '../services/combat.js';
import * as sessions from '../services/sessions.js';
import { term, conditionInfo } from '../../shared/i18n-terms.js';

// le moteur de règles sert aux noms de classes et d'espèces des lignes de personnage : chargé une fois au démarrage
await characters.loadRules().catch(() => null);
import { TEXT, TITLES, normLang, errorMessage, srdHitLine, srdText, detailText, SRD_KINDS_EN, srdKindOf, SRD_KIND_ALIASES, SRD_KIND_INPUTS } from './i18n.js';
import { DESC } from './descriptions.js';
import { computed } from '../services/sheetsummary.js';
// 3.1 (lot 7) : ressources et abonnements (IA3), vues MCP Apps (IA1), questions pendant un outil (IA5)
import { registerRessources } from './ressources.js';
import { metaVue, crochetVues, avecVues } from './apps.js';
import { crochetQuestions } from './questions.js';
import { registerV2, actionText, offersOf, srdStatsRule, hideMonsterSub, distText, speedParts } from './v2.js';
import { TITLES_V2 } from './v2-text.js';
import { registerV3 } from './v3.js';
import { registerCreatures, TITLES_CR } from './creatures.js'; // 2.5 (J3) : créatures du personnage
import { TITLES_V3 } from './v3-text.js';
import { registerDungeon, TITLES_DJ } from './donjons.js';
import { registerPolls, TITLES_PO } from './sondages.js'; // 2.8 (J8) : sondage éclair à la table
import { registerV4, TITLES_V4, SORTIES_V4 } from './v4.js'; // 3.1 (IA2) : vingt et un outils de plus
import { registerIndex, TITLES_IX, SORTIES_IX } from './index-campagne.js'; // 4.0 (table-joueurs-2) : index de la campagne
import { resolveExpr } from '../../shared/savedrolls.js';
import * as rollrequests from '../services/rollrequests.js';
import { formerTool } from '../lib/former.js';
import { erreurOutil } from './erreurs.js';
import { listerOutils, avisDepasse, REGROUPES, avisRegroupe } from './catalogue.js';
import { registerScribes, SORTIES_SC } from './scribes.js'; // 4.3 (Bureau des scribes) : file des travaux d'écriture
import { SORTIES, sortieJson, ecartSortie, ajouterSorties } from './sorties.js';

/** Hors production (tests, banc QA6, démo) : une sortie qui s'écarte de son schéma devient une erreur visible. */
const SORTIES_STRICTES = process.env.NODE_ENV !== 'production';
ajouterSorties(SORTIES_V4);
ajouterSorties(SORTIES_IX);
ajouterSorties(SORTIES_SC);

const VIS = ['private', 'gm', 'group', 'custom'];
const RECAP_TYPES = ['session', 'note', 'quest', 'npc', 'place', 'faction', 'item', 'loot', 'event', 'clue', 'rumor', 'quote', 'handout', 'creature', 'theory', 'expedition', 'question'];
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const EDIT = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const instructions = (lang) => DESC[lang].instructions();

const when = (iso) => (iso ? `${String(iso).slice(0, 16).replace('T', ' ')} UTC` : '');
const ok = (text, structuredContent) => ({ content: [{ type: 'text', text }], ...(structuredContent ? { structuredContent } : {}) });
const tagsOf = (e) => (Array.isArray(e.data?.tags) ? e.data.tags : []);
/** Erreur déjà rédigée dans la langue de l'utilisateur (non retraduite). */
function localError(status, code, message) { const e = /** @type {AppError & { localized?: boolean }} */ (new AppError(status, code, message)); e.localized = true; return e; }

/**
 * Actions du moteur de règles, qu'il les expose en tableau [{name, fr, en, args}] ou en objet { nom: {…} }.
 * @param {any} R
 * @returns {{ name: string, fr?: string, en?: string, args?: string, description?: string }[]}
 */
function actionList(R) {
  const A = R?.ACTIONS;
  if (!A) return [];
  const pick = (name, v) => ({ name, ...(v && typeof v === 'object' ? Object.fromEntries(['fr', 'en', 'args', 'description'].filter((k) => typeof v[k] === 'string').map((k) => [k, v[k]])) : {}) });
  return Array.isArray(A) ? A.filter((a) => a?.name).map((a) => pick(a.name, a)) : Object.entries(A).map(([k, v]) => pick(k, v));
}

/** Mise en forme Markdown dans la langue `t`. */
const sgn = (n) => `${Number(n) >= 0 ? '+' : ''}${Number(n) || 0}`;
/**
 * Valeurs calculées par le moteur de règles (bonus de compétences, sauvegardes, attaques…) : Claude n'a pas à les
 * recalculer depuis le JSON brut. Termes « anglais (français) » en français, anglais seul en anglais.
 */
function derivedText(sheet, lang, T) {
  const R = characters.rulesSync();
  if (!R?.derive || !sheet) return '';
  let d;
  try { d = R.derive(sheet); } catch { return ''; }
  const en = lang === 'en';
  const nm = (x) => (T ? T(x.en, x.fr) : en || !x.fr || x.fr === x.en ? x.en : `${x.en} (${x.fr})`);
  const out = [en ? '## Computed values' : '## Valeurs calculées'];
  out.push(`- ${en ? 'AC' : 'CA'} ${d.ac} · ${en ? 'Initiative' : 'Initiative'} ${sgn(d.init)} · ${en ? 'Passive Perception' : 'Perception passive'} ${d.passive?.perception ?? '?'} · ${en ? 'Proficiency Bonus' : 'Bonus de maîtrise'} ${sgn(d.pb)}${d.d20malus ? ` · ${en ? 'd20 penalty (exhaustion)' : 'malus aux d20 (épuisement)'} −${d.d20malus}` : ''}${d.luck ? ` · ${en ? 'Halfling Luck (reroll 1s on d20)' : 'Chance halfeline (relance les 1 au d20)'}` : ''}`);
  const saves = Object.entries(d.saves || {}).map(([, v]) => `${nm(v)} ${sgn(v.bonus)}${v.prof ? '*' : ''}`);
  if (saves.length) out.push(`- ${en ? 'Saving throws' : 'Sauvegardes'} (* = ${en ? 'proficient' : 'maîtrise'}) : ${saves.join(', ')}`.replace(' : ', en ? ': ' : ' : '));
  const skills = Object.entries(d.skills || {}).map(([, v]) => `${nm(v)} ${sgn(v.bonus)}${v.prof === 2 ? '**' : v.prof ? '*' : ''}`);
  if (skills.length) out.push(`- ${en ? 'Skills' : 'Compétences'} (* ${en ? 'proficient' : 'maîtrise'}, ** ${en ? 'expertise' : 'expertise'}) : ${skills.join(', ')}`.replace(' : ', en ? ': ' : ' : '));
  const atk = (d.attacks || []).map((w) => `${en ? w.nameEn || w.name : w.name || w.nameEn} ${sgn(w.hit - (d.d20malus || 0))} → ${w.dmg}${w.mastery ? ` (${w.mastery})` : ''}`);
  if (atk.length) out.push(`- ${en ? 'Attacks' : 'Attaques'} : ${atk.join(' ; ')}`.replace(' : ', en ? ': ' : ' : '));
  // 2.0 (R6) : vitesse (et son détail quand le moteur le donne), DD des sorts, emplacements, ressources restantes, bonus sourcés
  /** @type {Record<string, any>} */
  const c = computed(R, sheet) || {};
  const C = en ? ': ' : ' : ';
  // distances en pieds pour un compte anglais, en mètres pour un compte français (comme sa fiche dans l'appli, QA MJ-24)
  const other = Object.entries(c.speeds || {}).filter(([k]) => k !== 'walk').map(([k, v]) => `${k} ${distText(v, lang)}`);
  const detail = c.speedDetail || c.breakdown?.speed;
  // détail du calcul (chantier B1) : « 30 (Orc) + 10 (Déplacement sans armure) = 40 ft »
  const detailTxt = Array.isArray(detail) ? speedParts(detail, lang) : typeof detail === 'string' ? detail : detail ? JSON.stringify(detail) : '';
  out.push(`- ${T ? T('Speed', 'Vitesse') : 'Speed'} ${c.speed != null ? distText(c.speed, lang) : '?'}${other.length ? ` (${other.join(', ')})` : ''}${detailTxt ? ` — ${detailTxt}` : ''}`);
  if (c.spellSaveDc != null) out.push(`- ${en ? 'Spell save DC' : 'DD des sorts'} ${c.spellSaveDc} · ${en ? 'Spell attack' : 'Attaque des sorts'} ${sgn(c.spellAttack)}`);
  if (c.spellSlots?.length) out.push(`- ${en ? 'Spell slots' : 'Emplacements de sorts'}${C}${c.spellSlots.map((x) => `${x.level}: ${x.available}/${x.max}`).join(', ')}`);
  if (c.resources?.length) out.push(`- ${en ? 'Resources left' : 'Ressources restantes'}${C}${c.resources.map((r) => `${T ? T(r.name, r.nameFr) : r.name} ${r.left}/${r.max}`).join(', ')}`);
  if (c.bonuses?.length) out.push(`- ${en ? 'Bonuses' : 'Bonus'}${C}${c.bonuses.map((b) => `${b.target} ${sgn(b.value)}${b.label ? ` (${b.label}${b.source === 'gm' ? (en ? ', GM' : ', MJ') : ''})` : b.source === 'gm' ? (en ? ' (GM)' : ' (MJ)') : ''}`).join(', ')}`);
  // 2.0 : XP (seuils du SRD ; la montée de niveau n'est jamais imposée)
  if (d.xp && (d.xp.total || d.xp.log)) out.push(`- XP ${d.xp.total}${d.xp.next != null ? ` / ${d.xp.next}` : ''}${d.xp.levelUpAvailable ? (en ? ' · level up available' : ' · montée de niveau disponible') : ''}`);
  // 2.10 (T4) : fiche d'une version de 2014 : sa version, et ce que le moteur n'applique pas (à appliquer à la main, jamais inventé)
  if (d.classic) {
    out.push(`- ${en ? 'Rules version' : 'Version de règles'}${C}${rulesetName(d.ruleset, en ? 'en' : 'fr')}${en ? ' (2014 rules: Exhaustion by level, Long Rest restores half the Hit Point Dice)' : ' (règles 2014 : épuisement par palier, le repos long rend la moitié des dés de vie)'}`);
    const cols = d.classic.classes.flatMap((x) => x.cols.map((k) => `${k.n} ${k.v}`));
    if (cols.length) out.push(`- ${en ? 'Class table' : 'Table de classe'}${C}${cols.join(', ')}`);
    if (d.classic.manual.length) out.push(`- ${en ? 'To apply by hand (text in the compendium)' : 'À appliquer à la main (texte dans le compendium)'}${C}${d.classic.manual.map((m) => nm({ en: m.en, fr: m.fr || m.en })).join(', ')}`);
  }
  return out.join('\n');
}

/**
 * Contenu écrit par un membre (texte d'une entrée, commentaire, ligne du fil, valeur d'un registre…) balisé comme une
 * DONNÉE pour Claude (audit 2.0, M-5) : <member_content author="…">…</member_content>. Une balise du même nom écrite
 * dans le texte est neutralisée (« ‹ ») : le contenu ne peut pas « sortir » de son cadre.
 */
const FENCE_RE = /<(\/?)(member_content)/gi;
export const neutralFence = (s) => String(s ?? '').replace(FENCE_RE, '‹$1$2');
const attr = (v) => String(v ?? '').replace(/["<>\n\r]/g, ' ').slice(0, 80);
export function memberBlock(text, author) { return `<member_content${author ? ` author="${attr(author)}"` : ''}>\n${neutralFence(text)}\n</member_content>`; }
export const memberInline = (text) => `<member_content>${neutralFence(text)}</member_content>`;
/**
 * Types dont le titre est un morceau du texte libre d'un membre (ligne du fil, question d'un sondage, citation,
 * rumeur) : ce titre est balisé comme le texte lui-même (Forge QA6 : la ligne du fil sortait en clair dans les listes).
 */
export const FREE_TEXT_TITLES = new Set(['event', 'poll', 'quote', 'rumor']);

/**
 * Fiche brute pour un compte anglais (Forge QA6) : le moteur garde le nom français (`name`) et le nom anglais (`nameEn`)
 * des sorts, ressources et objets du SRD, et quelques champs français (`fr`, `schoolFr`…) ; en anglais, le nom anglais
 * remplace le nom français et les champs français sont retirés. Les textes saisis par le joueur restent tels quels.
 */
export function englishSheet(v) {
  if (Array.isArray(v)) return v.map(englishSheet);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'fr' || k === 'nameEn' || /^[a-z]+Fr$/.test(k)) continue;
    out[k] = englishSheet(x);
  }
  if (typeof v.nameEn === 'string' && v.nameEn) out.name = v.nameEn;
  return out;
}

function formatters(t, T = (en, fr) => en || fr) {
  const clip = (s, n) => { const x = String(s ?? ''); return x.length > n ? `${x.slice(0, n)}\n${t.truncated(x.length - n)}` : x; };
  const json = (o, n = 20000) => clip(JSON.stringify(o, null, 1), n);
  const typeL = (ty) => t.types[ty] || ty;
  const visL = (v) => t.vis[v] || v;
  const title = (x) => x || t.untitled;
  /** Titre d'une entrée ; balisé quand il reprend le texte libre d'un membre (FREE_TEXT_TITLES). */
  const titleOf = (e) => (FREE_TEXT_TITLES.has(e?.type) ? memberInline(title(e.title)) : title(e?.title));
  function entryLine(e) {
    const bits = [typeL(e.type), visL(e.visibility) + (e.collab ? ` (${t.sharedWiki})` : ''), t.by(e.mine ? t.you : e.ownerName), t.updatedOn(when(e.updatedAt))];
    if (e.data?.status) bits.push(t.status(e.data.status));
    if (tagsOf(e).length) bits.push(t.tags(tagsOf(e).join(', ')));
    if (e.deletedAt) bits.push(t.inTrash);
    let s = `- ${FREE_TEXT_TITLES.has(e.type) ? titleOf(e) : `**${title(e.title)}**`} — ${bits.join(' · ')} — id \`${e.id}\``;
    const ex = (e.excerpt ?? '').replace(/\s+/g, ' ').trim();
    if (ex) s += `\n  ${memberInline(ex)}`;
    return s;
  }
  function entryFull(e, { maxBody = 60000 } = {}) {
    const f = t.f;
    const out = [`# ${titleOf(e)}`, '',
      `- ${f.type}${t.colon}${typeL(e.type)} · ${f.visibility}${t.colon}${visL(e.visibility)}${e.collab ? ` (${f.sharedWikiLong})` : ''} · ${f.author}${t.colon}${e.mine ? t.you : e.ownerName}`,
      `- Id${t.colon}\`${e.id}\` · ${f.version}${t.colon}${e.version} · ${f.created}${t.colon}${when(e.createdAt)} · ${f.updated}${t.colon}${when(e.updatedAt)}${e.revealedAt ? ` · ${f.revealed}${t.colon}${when(e.revealedAt)}` : ''}`,
      `- ${f.canEdit}${t.colon}${e.canWrite ? t.yes : t.no}`];
    if (e.deletedAt) out.push(`- ${t.inTrash}`);
    if (e.acl?.length) out.push(`- ${f.sharedWith}${t.colon}${(e.aclNames || e.acl).join(', ')}`);
    if (tagsOf(e).length) out.push(`- ${f.tags}${t.colon}${tagsOf(e).join(', ')}`);
    const data = { ...(e.data || {}) }; delete data.tags;
    // 3.1 (lot 7) : les données d'une entrée reprennent le texte de ses membres (options d'un sondage, lignes d'une table,
    // but d'une expédition…) : balisées comme le corps, pour l'outil comme pour la ressource qui le reprend mot pour mot
    if (Object.keys(data).length) out.push(`- ${f.data}${t.colon.trimEnd()}`, memberBlock(['```json', json(data, 8000), '```'].join('\n'), e.mine ? t.you : e.ownerName));
    if (e.parentId) out.push(`- ${f.parent}${t.colon}\`${e.parentId}\``);
    if (e.sessionId) out.push(`- ${f.session}${t.colon}\`${e.sessionId}\``);
    if (e.characterId) out.push(`- ${f.character}${t.colon}\`${e.characterId}\``);
    out.push('', `## ${f.content}`, '', e.body ? memberBlock(clip(e.body, maxBody), e.mine ? t.you : e.ownerName) : t.empty);
    // 4.2 (contenu-bilingue) : langue de l'original et traduction (texte d'un membre, balisé comme le corps)
    if (e.lang) out.push('', `- ${f.lang}${t.colon}${f.langs[e.lang] || e.lang} (\`${e.lang}\`)`);
    if (e.trad) {
      out.push('', `## ${f.translation(f.langs[e.trad.lang] || e.trad.lang)}`, '', `- ${f.tradBy} ${e.trad.byName || '?'} · ${when(e.trad.at)}${e.trad.stale ? ` · **${f.tradStale}**` : ''}`, '',
        memberBlock(`# ${e.trad.title}\n\n${clip(e.trad.body ?? e.trad.excerpt ?? '', maxBody)}`, e.trad.byName || '?'));
    } else if (e.lang) out.push(f.noTranslation);
    const refs = (h, list) => { if (list?.length) out.push('', `## ${h}`, ...list.map((x) => `- ${title(x.title)} (${typeL(x.type)}) — id \`${x.id}\``)); };
    refs(f.links, e.links); refs(f.backlinks, e.backlinks); refs(f.children, e.children);
    if (e.comments?.length) out.push('', `## ${f.comments}`, ...e.comments.map((c) => `- ${c.authorName} (${when(c.createdAt)})${t.colon}${memberInline(c.body)}`));
    if (e.votes && (e.votes.up || e.votes.down)) out.push('', `${f.votes}${t.colon}+${e.votes.up} / -${e.votes.down}`);
    return out.join('\n');
  }
  /** Identifiant de sous-classe hors SRD rendu lisible (même règle que l'appli, _espace-flows.js prettySlug). */
  const prettySlug = (v) => (/[\s\p{Lu}]/u.test(String(v || '').trim()) ? String(v).trim() : String(v || '').replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, (m) => m.toUpperCase()).trim());
  // noms de classes, sous-classes, espèces et états dans la langue du compte (« Rogue (Roublard) » en français, selon termsStyle)
  const R = () => characters.rulesSync();
  const classText = (c) => (c.classes || []).map((x) => {
    if (c.sheet) R()?.useRules?.(c.sheet); // 2.10 (T4) : classe d'une version de 2014, lue dans l'instantané de la fiche
    const cl = R()?.getClass?.(x.id) || (x.en ? { en: x.en, fr: x.fr || x.en, subclasses: {} } : null), sub = cl?.subclasses?.[x.subclass];
    // sous-classe hors SRD : le texte saisi, ou un identifiant rendu lisible (« circle-of-the-shepherd » → « Circle Of The Shepherd »,
    // comme l'appli, QA B-23 / MJ-24)
    return `${cl ? T(cl.en, cl.fr) : x.id} ${x.level ?? ''}`.trim() + (x.subclass ? `, ${sub ? T(sub.en, sub.fr) : prettySlug(x.subclass)}` : '');
  }).join(' / ');
  const speciesText = (id) => { const sp = R()?.getSpecies?.(id); return sp ? T(sp.en, sp.fr || sp.en) : String(id).includes('/') ? prettySlug(String(id).split('/')[1]) : id; };
  const condText = (c) => (c.conditions || []).map((n, i) => { const ci = conditionInfo(c.conditionIds?.[i]); return ci ? T(ci.en, ci.fr) : n; });
  function charLine(c) {
    const bits = [c.mine ? t.yourCharacter : t.playerOf(c.ownerName), t.charStatus[c.status] || c.status];
    if (c.access !== 'name') {
      if (c.species) bits.push(speciesText(c.species));
      if (classText(c)) bits.push(classText(c));
      if (c.level) bits.push(t.level(c.level));
      if (c.hpState) bits.push(t.health(t.hp[c.hpState] || c.hpState));
      if (c.conditions?.length) bits.push(t.conditions(condText(c).join(', ')));
    }
    return `- **${c.name}** — ${bits.join(' · ')} — id \`${c.id}\` (${t.youSee(t.access[c.access] || c.access)})`;
  }
  function charFull(c) {
    const out = [`# ${c.name}`, '', charLine(c)];
    if (c.access === 'name') out.push('', t.nameOnly);
    else if (c.access === 'status') out.push('', t.statusOnly);
    if (c.sheet) {
      const s = c.sheet;
      if (s.hp) out.push(`- ${t.hpL}${t.colon}${s.hp.current ?? '?'} / ${s.hp.max ?? '?'}${s.hp.temp ? ` (+${s.hp.temp} temp)` : ''}`);
      if (s.ac != null) out.push(`- ${t.acL}${t.colon}${typeof s.ac === 'object' ? json(s.ac, 500) : s.ac}`);
      const dv = derivedText(s, t === TEXT.en ? 'en' : 'fr', T);
      if (dv) out.push('', dv);
      // la fiche brute est la donnée du joueur (notes, descriptions d'objets…) : balisée comme le texte des membres ;
      // en anglais, sans les noms français gardés par le moteur (Forge QA6)
      out.push('', t.fullSheet(c.version), memberBlock(['```json', json(t === TEXT.en ? englishSheet(s) : s, 30000), '```'].join('\n'), c.ownerName));
    }
    return out.join('\n');
  }
  const member = (text, author) => (String(text ?? '').trim() ? memberBlock(text, author) : '');
  return { clip, json, typeL, visL, title, titleOf, entryLine, entryFull, charLine, charFull, member, memberInline, neutral: neutralFence };
}

// ---------------------------------------------------------------- serveur par requête

/**
 * Serveur MCP lié à un utilisateur (une instance par requête HTTP, mode sans état).
 * conn (3.1, lot 7) : ce que index.js sait de la connexion (capacités du client, version, appel en flux) ; vide hors requête.
 * @param {any} ctx @param {any} user @param {{ cle?: string, caps?: any, version?: string|null, connue?: boolean, flux?: boolean }} [conn]
 */
export function buildServer(ctx, user, conn = {}) {
  const lang = normLang(user.lang);
  const t = TEXT[lang];
  const D = DESC[lang];
  // types de fiches SRD : identifiants français (historiques) et leurs alias anglais, acceptés tous les deux
  const srdKindsHelp = lang === 'en' ? srd.KINDS.map((k) => SRD_KIND_ALIASES.en[k] || k).join(', ') : srd.KINDS.map((k) => (SRD_KINDS_EN[k] && SRD_KINDS_EN[k] !== k ? `${k} (${SRD_KINDS_EN[k]})` : k)).join(', ');
  // termes de jeu : anglais seul pour un compte anglais ; en français selon la préférence de l'appli (« EN (FR) » par défaut)
  const style = ['bilingual', 'french', 'english'].includes(user.prefs?.termsStyle) ? user.prefs.termsStyle : 'bilingual';
  const T = (en, fr) => (lang === 'en' || style === 'english' ? en || fr : term(en, fr, 'fr', style));
  const F = formatters(t, T);
  const server = new McpServer({ name: 'grimoire-de-la-guilde', title: 'Grimoire de la Guilde', version: ctx.version || '0.0.0' }, { instructions: instructions(lang) });

  // --- campagne et acteur ---
  const myCampaigns = () => campaigns.listCampaigns(ctx, user);
  // outil en cours qui écrit (annotation readOnlyHint absente) : une campagne archivée le refuse (2.6, A8) ; une
  // instance de serveur par requête, donc un seul outil à la fois
  let writing = false;
  const guard = (a) => { if (writing) assertNotArchived(ctx, a.campaignId); return a; };
  function actorIn(campaign) {
    const list = myCampaigns();
    if (!list.length) throw localError(404, 'no_campaign', t.noCampaign);
    let c = null;
    if (!campaign) c = list.find((x) => !x.archivedAt) || list[0]; // par défaut : une campagne active
    else {
      const q = String(campaign).trim().toLowerCase();
      c = list.find((x) => x.id === campaign) || list.find((x) => x.name.toLowerCase() === q);
      if (!c) {
        const m = list.filter((x) => x.name.toLowerCase().includes(q));
        if (m.length === 1) c = m[0];
        else if (m.length > 1) throw localError(400, 'ambiguous', t.campaignAmbiguous(campaign, m.map((x) => `${x.name} (id ${x.id})`).join(', ')));
      }
    }
    if (!c) throw localError(404, 'not_found', t.campaignNotFound(list.map((x) => `${x.name} (id ${x.id})`).join(', ')));
    return guard(actorFor(ctx, user, c.id));
  }
  /** Acteur pour un objet identifié (entrée ou personnage) : même erreur qu'il soit absent, ailleurs ou illisible. */
  function actorForObject(table, id, campaign, message) {
    const nf = () => localError(404, 'not_found', message);
    const row = typeof id === 'string' ? ctx.db.prepare(`SELECT campaign_id FROM ${table} WHERE id = ?`).get(id) : null;
    if (!row) throw nf();
    if (campaign) { const a = actorIn(campaign); if (a.campaignId !== row.campaign_id) throw nf(); return a; }
    let a;
    try { a = actorFor(ctx, user, row.campaign_id); } catch { throw nf(); }
    return guard(a);
  }
  const actorForEntry = (id, campaign) => actorForObject('entries', id, campaign, t.entryNotFound);
  const actorForCharacter = (id, campaign) => actorForObject('characters', id, campaign, t.characterNotFound);
  function memberIds(actor, names) {
    if (!names?.length) return [];
    const members = campaigns.listMembers(ctx, actor.campaignId);
    const ids = [], unknown = [];
    for (const n of names) {
      const q = String(n).trim().toLowerCase();
      const m = members.find((x) => x.id === n) || members.find((x) => x.username.toLowerCase() === q) || members.find((x) => x.displayName.toLowerCase() === q);
      if (m) ids.push(m.id); else unknown.push(n);
    }
    if (unknown.length) throw localError(400, 'unknown_member', t.unknownMembers(unknown.join(', '), members.map((m) => `${m.displayName} (${m.username})`).join(', ')));
    return ids;
  }

  /** Règle des statistiques SRD des monstres pour l'utilisateur (réglage settings.srdStats de la campagne, chantier E). */
  function srdRuleIn(campaign) {
    let actor = null;
    try { actor = actorIn(campaign); } catch (e) { if (campaign) throw e; }
    const settings = actor ? myCampaigns().find((c) => c.id === actor.campaignId)?.settings || {} : {};
    // jeu de règles de la campagne (versions de règles) : recherche et fiches dans ses données, avec son attribution
    return { ...srdStatsRule(ctx, actor, settings), ruleset: rulesetId(settings.ruleset), actor };
  }
  /** Recherche dans la référence de la campagne (version de règles + contenu maison) ; sans campagne : SRD seul. */
  const refSearch = (rule, q, o) => (rule.actor ? homebrew.search(ctx, rule.actor, q, o) : srd.search(ctx, q, { ...o, ruleset: rule.ruleset }));
  /** Ligne de recherche SRD : un monstre dont les statistiques sont cachées perd son facteur de puissance. */
  const srdShown = (h, rule) => (h.kind === 'monstre' && !rule.canSee(h.id) ? hideMonsterSub(h) : h);

  // --- enregistrement avec gestion d'erreur homogène (erreurs des services traduites pour l'anglais) ---
  // 2.6 (A14) : un outil d'un module éteint dans TOUTES les campagnes de l'utilisateur n'est pas offert ; s'il reste allumé
  // dans une autre, l'outil est offert et refusé proprement pour la campagne où il est éteint (services, module_off)
  let campaignsForTools = null;
  const toolOffered = (name) => {
    const mod = moduleOfTool(name);
    if (!mod) return true;
    campaignsForTools ??= myCampaigns();
    return !campaignsForTools.length || campaignsForTools.some((c) => isOn(c.settings, mod));
  };
  /** Outils enregistrés, dans l'ordre : la liste `tools/list` en est tirée (catalogue.js). */
  const catalogue = [];
  // 3.1 (lot 7) : fonctions des outils (les ressources se lisent par elles), crochets avant (questions) et après (vues)
  const outils = new Map();
  const questions = crochetQuestions({ ctx, lang, T, conn, actorIn, actorForEntry, actorForCharacter });
  const vues = crochetVues({ ctx, user, lang, T, style, actorForEntry, actif: avecVues(conn) });
  /** Erreur d'un outil → résultat d'erreur normalisé (code, cause dans la langue du membre, remède : erreurs.js). */
  function erreurDe(name, e) {
    if (e instanceof AppError) {
      const suite = e.extra?.current?.version != null ? t.currentVersion(e.extra.current.version) : '';
      return erreurOutil({ code: e.code, status: e.status, cause: errorMessage(e, lang), suite, lang });
    }
    if (e?.code === 'ERR_MODULE_NOT_FOUND') return erreurOutil({ code: 'rules_unavailable', status: 503, cause: t.rulesUnavailable, lang });
    ctx.log.error(`MCP ${name}`, e?.stack || e);
    recordError(ctx, { source: 'server', message: e?.message || String(e), stack: e?.stack, place: `MCP ${name}`, userId: user?.id });
    return erreurOutil({ code: 'internal', status: 500, cause: t.internal, lang });
  }
  function tool(name, { description, input = {}, hints }, fn) {
    if (!toolOffered(name)) return;
    const title = (TITLES[name] || TITLES_V2[name] || TITLES_V3[name] || TITLES_CR[name] || TITLES_DJ[name] || TITLES_PO[name] || TITLES_V4[name] || TITLES_IX[name])[lang];
    // 3.1 (IA7) : un outil dépassé l'annonce au début de sa description (le seul texte que le modèle lit)
    const desc = avisDepasse(name, lang) + description;
    const annotations = { title, ...hints };
    const meta = metaVue(name); // 3.1 (IA1) : vue MCP Apps reliée à l'outil (gardée dans tools/list)
    // 4.3 : un outil regroupé dans un outil proche n'est plus annoncé, mais répond encore une version (avis en tête)
    const regroupe = !!REGROUPES[name];
    if (!regroupe) catalogue.push({ name, title, description: desc, input, annotations });
    const run = async (args, extra) => {
      writing = !hints?.readOnlyHint;
      let q, out;
      try {
        q = await questions.avant(name, args || {}, extra); // 3.1 (IA5) : question pendant l'outil (élicitation)
        if (q.fin) return q.fin; // refus d'une question : résultat d'erreur sans structuredContent
        out = await fn(q.args);
      } catch (e) { return erreurDe(name, e); }
      // 3.1 (IA4) : chaque réponse réussie suit le schéma de sortie annoncé (sorties.js)
      const ecart = out && !out.isError ? ecartSortie(name, out.structuredContent) : null;
      if (ecart) {
        ctx.log.error(`MCP ${name} : sortie hors schéma — ${ecart}`);
        recordError(ctx, { source: 'server', message: `sortie hors schéma : ${ecart}`, place: `MCP ${name}`, userId: user?.id });
        if (SORTIES_STRICTES) return erreurOutil({ code: 'internal', status: 500, cause: `${t.internal} (${ecart})`, lang });
      }
      if (regroupe && out && !out.isError && out.content?.[0]?.type === 'text') out = { ...out, content: [{ type: 'text', text: `${avisRegroupe(name, lang)}\n\n${out.content[0].text}` }, ...out.content.slice(1)] };
      return vues.apres(name, q.args, lang === 'en' ? formerTool(ctx, out) : out);
    };
    outils.set(name, run);
    server.registerTool(name, { title, description: desc, inputSchema: input, annotations, ...(meta ? { _meta: meta } : {}) }, run);
  }
  /** Résultat structuré léger : la fiche complète est déjà dans le texte de get_character (et coûte ~7 ko par réponse). */
  const slimChar = (c) => {
    if (!c) return c;
    const { sheet, ...rest } = c;
    return sheet ? { ...rest, hp: sheet.hp || null, ac: sheet.ac ?? null, exhaustion: sheet.exhaustion || 0 } : rest;
  };
  const campaignArg = z.string().max(120).optional().describe(D.campaign);
  const idArg = (what) => z.string().min(1).max(64).describe(D.id(what === 'Entry' ? D.entry : D.character));

  // ============================================================ compte et campagnes
  tool('whoami', { hints: RO,
    description: D.whoami,
    input: { members: z.boolean().default(false).describe(D.whoami_members) } },
  async ({ members }) => {
    const camps = myCampaigns().map((c) => {
      const actor = actorFor(ctx, user, c.id);
      // 3.1 (IA7) : members remplace list_campaigns (dépassé, retiré en 3.2)
      const memberList = members ? campaigns.getCampaign(ctx, user, c.id).members.map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, role: m.role })) : undefined;
      return { id: c.id, name: c.name, role: c.role, members: c.members, ...(memberList ? { memberList } : {}), characters: characters.list(ctx, actor, { owner: 'me' }).map((x) => ({ id: x.id, name: x.name, status: x.status, level: x.level ?? null })) };
    });
    const lines = [`# ${user.displayName} (${user.username})`, '', camps.length ? `## ${t.campaignsH}` : t.notMember];
    for (const c of camps) {
      lines.push(t.campaignLine({ ...c, role: t.roles[c.role] || c.role }));
      for (const ch of c.characters) lines.push(t.charOfLine({ ...ch, status: t.charStatus[ch.status] || ch.status }));
      if (c.memberList) lines.push(`  - ${t.members}${t.colon}${c.memberList.map((m) => `${m.displayName} (${m.username}, ${t.roles[m.role] || m.role})`).join(', ')}`);
    }
    if (camps.length > 1) lines.push('', t.defaultCampaign(camps[0].name));
    return ok(lines.join('\n'), { user: { id: user.id, username: user.username, displayName: user.displayName, lang }, campaigns: camps });
  });

  tool('list_campaigns', { hints: RO,
    description: D.list_campaigns },
  async () => {
    const items = myCampaigns().map((c) => {
      const full = campaigns.getCampaign(ctx, user, c.id);
      return { id: c.id, name: c.name, role: c.role, createdAt: c.createdAt, members: full.members.map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, role: m.role })) };
    });
    const text = items.length
      ? items.map((c) => `## ${c.name}\n- Id${t.colon}\`${c.id}\` · ${t.yourRole}${t.colon}${t.roles[c.role] || c.role}\n- ${t.members}${t.colon}${c.members.map((m) => `${m.displayName} (${m.username}, ${t.roles[m.role] || m.role})`).join(', ')}`).join('\n\n')
      : t.notMember;
    return ok(text, { items });
  });

  // ============================================================ recherche et lecture
  tool('search', { hints: RO,
    description: D.search,
    input: {
      q: z.string().min(1).max(200).describe(D.search_q),
      types: z.array(z.enum(entries.TYPES)).max(20).optional().describe(D.search_types),
      include_srd: z.boolean().default(true).describe(D.search_srd),
      limit: z.number().int().min(1).max(50).default(20),
      campaign: campaignArg,
    } },
  async ({ q, types, include_srd, limit, campaign }) => {
    const actor = actorIn(campaign);
    const r = searchSvc.search(ctx, actor, q, { limit, types: types?.length ? types.join(',') : undefined, lang });
    const rule = srdRuleIn(campaign);
    const srdHits = include_srd && srd.available(ctx, rule) ? refSearch(rule, q, { limit: 8 }).map((h) => srdShown(h, rule)) : [];
    const lines = [t.searchH(q), '', `## ${t.entriesH(r.entries.length)}`, ...(r.entries.length ? r.entries.map(F.entryLine) : [t.noEntryMatch])];
    if (r.characters.length) lines.push('', `## ${t.charactersH}`, ...r.characters.map(F.charLine));
    if (srdHits.length) lines.push('', `## ${t.srdH}`, ...srdHits.map((h) => srdHitLine(h, lang)));
    return ok(lines.join('\n'), { entries: r.entries, characters: r.characters, srd: srdHits });
  });

  tool('list_entries', { hints: RO,
    description: D.list_entries(),
    input: {
      type: z.enum(entries.TYPES).optional().describe(D.le_type),
      owner: z.enum(['me']).optional().describe(D.le_owner),
      tag: z.string().max(60).optional(),
      status: z.string().max(40).optional().describe(D.le_status),
      visibility: z.enum(VIS).optional(),
      q: z.string().max(200).optional().describe(D.le_q),
      parent_id: z.string().max(64).optional().describe(D.le_parent),
      limit: z.number().int().min(1).max(100).default(25),
      cursor: z.string().max(120).optional().describe(D.le_cursor),
      campaign: campaignArg,
    } },
  async ({ type, owner, tag, status, visibility, q, parent_id, limit, cursor, campaign }) => {
    const actor = actorIn(campaign);
    const r = entries.list(ctx, actor, { type, owner, tag, status, visibility, q, parent: parent_id, limit, cursor, full: false });
    const text = [`# ${t.entriesH(r.items.length)}`, '', ...(r.items.length ? r.items.map(F.entryLine) : [t.nothingFound]), ...(r.next ? ['', t.more(r.next)] : [])].join('\n');
    return ok(text, { items: r.items, next: r.next });
  });

  tool('get_entry', { hints: RO,
    description: D.get_entry,
    input: { id: idArg('Entry'), campaign: campaignArg } },
  async ({ id, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const e = entries.get(ctx, actor, id);
    if (e.acl?.length) {
      const members = new Map(campaigns.listMembers(ctx, actor.campaignId).map((m) => [m.id, `${m.displayName} (${m.username})`]));
      e.aclNames = e.acl.map((u) => members.get(u) || u);
    }
    return ok(F.entryFull(e), { entry: e });
  });

  // ============================================================ écriture d'entrées
  tool('create_entry', { hints: ADD,
    description: D.create_entry(),
    input: {
      type: z.enum(entries.TYPES).describe(D.le_type),
      title: z.string().min(1).max(300),
      body: z.string().max(200000).optional().describe(D.ce_body),
      visibility: z.enum(VIS).default('private'),
      acl: z.array(z.string().max(64)).max(50).optional().describe(D.ce_acl),
      tags: z.array(z.string().min(1).max(60)).max(30).optional(),
      data: z.record(z.string(), z.unknown()).optional().describe(D.ce_data),
      parent_id: z.string().max(64).optional(),
      session_id: z.string().max(64).optional().describe(D.ce_session),
      character_id: z.string().max(64).optional().describe(D.ce_character),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = actorIn(a.campaign);
    const data = { ...(a.data || {}) };
    if (a.tags) data.tags = [...new Set(a.tags.map((x) => x.trim()).filter(Boolean))];
    const e = entries.create(ctx, actor, { type: a.type, title: a.title, body: a.body ?? '', visibility: a.visibility, acl: a.visibility === 'custom' ? memberIds(actor, a.acl) : undefined,
      data, parentId: a.parent_id, sessionId: a.session_id, characterId: a.character_id });
    return ok(t.created({ ...e, title: F.title(e.title), type: F.typeL(e.type), vis: F.visL(e.visibility) }), { entry: e });
  });

  tool('update_entry', { hints: EDIT,
    description: D.update_entry,
    input: {
      id: idArg('Entry'),
      patch: z.object({
        title: z.string().min(1).max(300).optional(),
        body: z.string().max(200000).optional().describe(D.ue_body),
        append: z.string().max(50000).optional().describe(D.ue_append),
        data: z.record(z.string(), z.unknown()).optional().describe(D.ue_data),
        tags: z.array(z.string().min(1).max(60)).max(30).optional().describe(D.ue_tags),
        status: z.string().max(40).optional().describe(D.ue_status),
        pinned: z.boolean().optional(),
        // 4.2 (contenu-bilingue) : traduction de la page (l'original n'est pas touché) ; null la retire
        trad: z.object({ lang: z.enum(['fr', 'en']), title: z.string().max(200), body: z.string().max(200000).optional() }).nullable().optional().describe(D.ue_trad),
      }),
      if_version: z.number().int().min(1).optional().describe(D.ue_ifv),
      campaign: campaignArg,
    } },
  async ({ id, patch, if_version, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const cur = entries.get(ctx, actor, id, { withContext: false });
    const input = {};
    if (patch.title !== undefined) input.title = patch.title;
    if (patch.body !== undefined) input.body = patch.body;
    if (patch.append) input.body = `${(input.body ?? cur.body ?? '').replace(/\s+$/, '')}\n\n${patch.append}`.replace(/^\n+/, '');
    if (patch.data || patch.tags || patch.status !== undefined) {
      input.data = { ...(cur.data || {}), ...(patch.data || {}) };
      if (patch.tags) input.data.tags = [...new Set(patch.tags.map((x) => x.trim()).filter(Boolean))];
      if (patch.status !== undefined) input.data.status = patch.status;
    }
    if (patch.pinned !== undefined) input.pinned = patch.pinned;
    if (patch.trad !== undefined) input.trad = patch.trad;
    if (!Object.keys(input).length) throw localError(400, 'bad_request', t.nothingToChange);
    // lecture-modification-écriture : on verrouille sur la version lue si l'appelant n'en donne pas
    const merged = patch.append || input.data;
    const e = entries.update(ctx, actor, id, input, { ifVersion: if_version ?? (merged ? cur.version : undefined) });
    return ok(t.updated({ ...e, title: F.title(e.title) }), { entry: e });
  });

  tool('publish_entry', { hints: { ...EDIT, idempotentHint: true },
    description: D.publish_entry(),
    input: {
      id: idArg('Entry'),
      visibility: z.enum(VIS),
      acl: z.array(z.string().max(64)).max(50).optional().describe(D.pe_acl),
      collab: z.boolean().optional().describe(D.pe_collab),
      campaign: campaignArg,
    } },
  async ({ id, visibility, acl, collab, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const e = entries.setVisibility(ctx, actor, id, visibility, visibility === 'custom' ? memberIds(actor, acl) : undefined, { collab });
    return ok(t.published({ ...e, title: F.title(e.title), vis: F.visL(e.visibility) }), { entry: e });
  });

  tool('add_comment', { hints: ADD,
    description: D.add_comment,
    input: { entry_id: idArg('Entry'), body: z.string().min(1).max(5000), campaign: campaignArg } },
  async ({ entry_id, body, campaign }) => {
    const actor = actorForEntry(entry_id, campaign);
    const c = entries.addComment(ctx, actor, entry_id, body);
    return ok(t.commentAdded(c.id), { comment: c });
  });

  tool('delete_entry', { hints: { ...EDIT, idempotentHint: true },
    description: D.delete_entry,
    input: { id: idArg('Entry'), campaign: campaignArg } },
  async ({ id, campaign }) => {
    const actor = actorForEntry(id, campaign);
    removeEntry(ctx, actor, id);
    return ok(t.trashed(id), { ok: true, id });
  });

  // ============================================================ personnages
  tool('list_characters', { hints: RO,
    description: D.list_characters,
    input: { owner: z.enum(['me']).optional(), status: z.enum(['active', 'retired', 'dead']).optional(), campaign: campaignArg } },
  async ({ owner, status, campaign }) => {
    const actor = actorIn(campaign);
    const items = characters.list(ctx, actor, { owner, status });
    return ok([t.charactersCount(items.length), '', ...(items.length ? items.map(F.charLine) : [t.noCharacter])].join('\n'), { items });
  });

  tool('get_character', { hints: RO,
    description: D.get_character,
    input: { character_id: idArg('Character'), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = characters.get(ctx, actor, character_id);
    return ok(F.charFull(c), { character: c });
  });

  const actionNames = actionList(characters.rulesSync()).map((a) => a.name);
  tool('list_character_actions', { hints: RO,
    description: D.list_character_actions },
  async () => {
    const items = actionList(await characters.loadRules());
    // « Dégâts (PV temporaires d’abord…) » → nom court « Dégâts » + précision ; en français : « Damage (Dégâts) — précision »
    const cut = (s) => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(s || ''); return m ? [m[1], m[2]] : [s || '', '']; };
    const label = (a) => {
      const [en, enD] = cut(a.en || a.description), [fr, frD] = cut(a.fr);
      const d = lang === 'en' ? enD : frD || enD;
      return `${T(en, fr)}${d ? ` — ${d}` : ''}`;
    };
    const line = (a) => `- \`${a.name}\`${label(a) ? ` — ${label(a)}` : ''}${a.args ? ` — ${t.argsL}${t.colon}${a.args}` : ''}`;
    return ok([t.actionsH(items.length), '', ...items.map(line), '', t.actionsFoot].join('\n'), { items });
  });

  tool('character_action', { hints: EDIT,
    description: D.character_action(actionNames),
    input: {
      character_id: idArg('Character'),
      action: z.string().min(1).max(60).describe(D.ca_action),
      args: z.record(z.string(), z.unknown()).optional().describe(D.ca_args),
      campaign: campaignArg,
    } },
  async ({ character_id, action, args, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    // la langue du moteur sera propagée par le service (apply(sheet, action, args, { lang }))
    const r = await characters.applyAction(ctx, actor, character_id, action, args || {});
    // 2.0 : les propositions du moteur (msgs[].offer) sont rendues comme telles, jamais appliquées (voir v2.js)
    const lines = [actionText(r, { lang, action, characterId: character_id })];
    // arguments que le moteur ignore (ex. damage {type:"piercing"}) : on le dit au lieu de les perdre en silence
    const def = actionList(characters.rulesSync()).find((x) => x.name === action);
    if (def && typeof def.args === 'string') {
      const known = new Set(def.args.split(/[,|]/).map((x) => /^\s*([A-Za-z]+)/.exec(x)?.[1]).filter(Boolean));
      const ignored = Object.keys(args || {}).filter((k) => !known.has(k));
      if (ignored.length) lines.push(`- ${t.ignoredArgs(ignored.join(', '), def.args || '—')}`);
    }
    lines.push('', F.charLine(r.character));
    return ok(lines.join('\n'), { result: { q: r.q, d: r.d, msgs: r.msgs, offers: offersOf(r.msgs) }, character: slimChar(r.character) });
  });

  tool('undo_character', { hints: EDIT,
    description: D.undo_character,
    input: { character_id: idArg('Character'), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const r = characters.undo(ctx, actor, character_id);
    return ok(`${t.undone(detailText(r.undone, lang))}\n\n${F.charLine(r.character)}`, { undone: r.undone || null, character: slimChar(r.character) });
  });

  // ============================================================ dés
  tool('roll_dice', { hints: ADD,
    description: D.roll_dice,
    input: {
      expr: z.string().min(1).max(80).optional().describe(D.rd_expr),
      check: z.enum(['skill', 'save', 'ability', 'initiative']).optional().describe(D.rd_check),
      check_id: z.string().max(40).optional().describe(D.rd_checkId),
      luck: z.boolean().optional().describe(D.rd_luck),
      crit: z.boolean().optional().describe(D.rd_crit),
      label: z.string().max(120).optional().describe(D.rd_label),
      visibility: z.enum(['private', 'gm', 'group']).default('private'),
      advantage: z.boolean().optional(),
      disadvantage: z.boolean().optional(),
      character_id: z.string().max(64).optional().describe(D.rd_char),
      saved: z.string().max(80).optional().describe(D.rd_saved),
      request_id: z.string().max(64).optional().describe(D.rd_request),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = a.character_id ? actorForCharacter(a.character_id, a.campaign) : actorIn(a.campaign);
    let expr = a.expr, label = a.label || '', luck = a.luck, nature;
    const en = lang === 'en';
    // 2.3 (M1) : réponse à une demande de jet du MJ ; le serveur calcule le jet d'après la fiche (jamais expr)
    if (a.request_id) {
      if (!a.character_id) throw localError(400, 'bad_request', en ? 'Give character_id with request_id.' : 'Donne character_id avec request_id.');
      const req = rollrequests.list(ctx, actor).find((x) => x.id === a.request_id);
      const what = req?.term ? T(req.term.en, req.term.fr) : '';
      const r = await dice.roll(ctx, actor, { expr: '1d20', label: (label || what).slice(0, 120), characterId: a.character_id, adv: a.advantage, dis: a.disadvantage, requestId: a.request_id });
      const res = r.result || {};
      const total = res.total ?? res.value;
      const verdict = r.answer?.success === true ? (en ? ' — success' : ' — réussi') : r.answer?.success === false ? (en ? ' — failure' : ' — raté') : '';
      const detail = typeof res.text === 'string' ? res.text : typeof res.detail === 'string' ? res.detail : F.json(res, 2000);
      return ok(`**${r.label || r.expr}**: ${r.expr}${total != null ? ` → **${total}**` : ''}${verdict} (${F.visL(r.visibility)})\n${detail}`, { roll: r });
    }
    // 2.3 (J6) : jet enregistré du personnage, références résolues d'après la fiche au moment du jet
    if (a.saved) {
      if (!a.character_id) throw localError(400, 'bad_request', en ? 'Give character_id with saved.' : 'Donne character_id avec saved.');
      const c = characters.get(ctx, actor, a.character_id);
      if (!c.mine && !actor.isGm) throw localError(403, 'forbidden', t.ownCharactersOnly);
      if (!c.sheet) throw localError(403, 'forbidden', en ? 'This character’s sheet is not shared with you.' : 'La fiche de ce personnage ne t’est pas partagée.');
      const rolls = Array.isArray(c.sheet.rolls) ? c.sheet.rolls : [];
      const q = String(a.saved).trim().toLowerCase();
      const sr = rolls.find((x) => x.id === a.saved) || rolls.find((x) => String(x.name || '').trim().toLowerCase() === q);
      if (!sr) throw localError(404, 'not_found', en ? `No saved roll "${a.saved}". Saved rolls: ${rolls.map((x) => x.name).join(', ') || '—'}.` : `Aucun jet enregistré « ${a.saved} ». Jets enregistrés : ${rolls.map((x) => x.name).join(', ') || '—'}.`);
      const R = await characters.loadRules();
      const dv = R.derive(c.sheet);
      let x;
      try { x = resolveExpr(sr.expr, dv, lang); } catch (err) { throw localError(400, 'bad_request', err.message); }
      expr = x.expr;
      if (!label) label = sr.name;
      if ((sr.kind === 'check' || sr.kind === 'attack') && /d20(?!\d)/i.test(expr)) {
        const m = R.rollMods(R.normalizeSheet(c.sheet), { kind: sr.kind, adv: !!a.advantage, dis: !!a.disadvantage });
        a.advantage = m.adv; a.disadvantage = m.dis;
        if (luck === undefined) luck = !!dv.luck;
        const ml = R.modsLabel(m, lang);
        if (ml) label += ` · ${ml}`;
      }
      nature = sr.kind === 'other' ? undefined : sr.kind;
    } else if (a.character_id) {
      const c = characters.get(ctx, actor, a.character_id);
      // le joueur pour ses personnages ; le MJ peut lancer pour un personnage joueur (comme dans l'appli)
      if (!c.mine && !actor.isGm) throw localError(403, 'forbidden', t.ownCharactersOnly);
      if (a.check) {
        // fiche non partagée (MJ avec un partage « nom » ou « état ») : pas de bonus deviné
        if (!c.sheet) throw localError(403, 'forbidden', lang === 'en' ? 'This character’s sheet is not shared with you: give expr instead.' : 'La fiche de ce personnage ne t’est pas partagée : donne plutôt expr.');
        const R = await characters.loadRules();
        const d = R.derive(c.sheet || {});
        const id = String(a.check_id || '').toLowerCase();
        const en = lang === 'en';
        const nm = (x) => (en || !x.fr ? x.en : `${x.en} (${x.fr})`);
        let bonus = 0, what = '', mk = { kind: 'check' };
        if (a.check === 'initiative') { bonus = d.init; what = 'Initiative'; mk = { kind: 'init' }; } else if (a.check === 'skill') {
          const k = Object.keys(d.skills || {}).find((x) => x === id || d.skills[x].en.toLowerCase() === id || String(d.skills[x].fr || '').toLowerCase() === id);
          if (!k) throw localError(400, 'bad_request', en ? `Unknown skill "${a.check_id}". Skills: ${Object.keys(d.skills).join(', ')}` : `Compétence inconnue « ${a.check_id} ». Compétences : ${Object.keys(d.skills).join(', ')}`);
          bonus = d.skills[k].bonus; what = nm(d.skills[k]); mk = { kind: 'check', skill: k, ability: d.skills[k].ab, proficient: d.skills[k].prof > 0 };
        } else {
          const ab = Object.keys(d.saves || {}).find((x) => x === id || d.saves[x].en.toLowerCase() === id || String(d.saves[x].fr || '').toLowerCase() === id);
          if (!ab) throw localError(400, 'bad_request', en ? `Unknown ability "${a.check_id}" (str, dex, con, int, wis, cha).` : `Caractéristique inconnue « ${a.check_id} » (str, dex, con, int, wis, cha).`);
          mk = { kind: a.check === 'save' ? 'save' : 'check', ability: ab };
          if (a.check === 'save') { bonus = d.saves[ab].bonus; what = en ? `${d.saves[ab].en} saving throw` : `Sauvegarde de ${d.saves[ab].fr} (${d.saves[ab].en} saving throw)`; } else { bonus = d.mods[ab]; what = en ? `${d.saves[ab].en} check` : `Test de ${d.saves[ab].fr} (${d.saves[ab].en} check)`; }
        }
        bonus -= d.d20malus || 0;
        expr = `1d20${bonus >= 0 ? '+' : ''}${bonus}`;
        if (!label) label = what;
        if (luck === undefined) luck = !!d.luck;
        // moteur de règles (chantier B1) : états, aptitudes et armure sur le jet (Empoisonné, Invisible à l'initiative, échec
        // automatique…) ; avantage et désavantage s'annulent, et le libellé le dit (B-19)
        const m = R.rollMods(R.normalizeSheet(c.sheet), { ...mk, adv: !!a.advantage, dis: !!a.disadvantage });
        a.advantage = m.adv; a.disadvantage = m.dis;
        const ml = R.modsLabel(m, lang);
        if (ml) label += ` · ${ml}`;
      }
    }
    if (!expr) throw localError(400, 'bad_request', lang === 'en' ? 'Give expr, or character_id with check.' : 'Donne expr, ou character_id avec check.');
    const r = await dice.roll(ctx, actor, { expr, label, visibility: a.visibility, characterId: a.character_id || null, adv: a.advantage, dis: a.disadvantage, luck: !!luck, crit: !!a.crit, nature });
    const res = r.result || {};
    const total = res.total ?? res.value;
    const detail = typeof res.text === 'string' ? res.text : typeof res.detail === 'string' ? res.detail : F.json(res, 2000);
    return ok(`**${label || r.expr}**: ${r.expr}${total != null ? ` → **${total}**` : ''} (${F.visL(r.visibility)})\n${detail}`, { roll: r });
  });

  // ============================================================ table : combat et fil de la séance
  /** Texte et contenu structuré d'un combat tel que l'acteur le voit (get_combat, et les outils de combat de v4.js). */
  function combatVue(actor, cb) {
    const condL = (x) => { const ci = conditionInfo(x); return ci ? T(ci.en, ci.fr) : x === 'exhaustion' ? T('Exhaustion', 'Épuisement') : x; };
    const cur = cb.order.find((c) => c.id === cb.turnId);
    const started = cb.log.some((l) => l.code === 'turn') || cb.round > 1;
    const lines = [t.combatH(cb.name, cb.round), ''];
    if (!started) lines.push(t.notStarted);
    if (cur) lines.push(t.turnLine(cur.name, cur.ownerId === actor.userId));
    else if (cb.order.length) lines.push(t.turnHidden);
    lines.push('');
    cb.order.forEach((c, i) => {
      const bits = [`${t.initL} ${c.init ?? '?'}`];
      if (c.hp && c.hp.current != null) bits.push(`${t.hpL2} ${c.hp.current}/${c.hp.max ?? '?'}${c.hp.temp ? ` (+${c.hp.temp})` : ''}`);
      else if (c.hpState) bits.push(t.hp[c.hpState] || c.hpState);
      if (c.ac != null && typeof c.ac !== 'object') bits.push(`${t.acL2} ${c.ac}`);
      if (c.conditions?.length) bits.push(c.conditions.map(condL).join(', '));
      if (c.exhaustion) bits.push(`${T('Exhaustion', 'Épuisement')} ${c.exhaustion}`);
      if (c.hidden) bits.push(t.hiddenL);
      if (c.ownerId === actor.userId) bits.push(t.yoursL);
      lines.push(`${c.id === cb.turnId ? '▶' : ' '} ${i + 1}. **${c.name}** — ${bits.join(' · ')} — id \`${c.id}\``);
    });
    const log = cb.log.slice(-8);
    if (log.length) lines.push('', `## ${t.combatLog}`, ...log.map((l) => `- ${l.q || l.text || l.code}`));
    lines.push('', `_${t.combatFoot}_`);
    const order = cb.order.map((c) => ({ id: c.id, name: c.name, init: c.init, kind: c.kind, hp: c.hp, hpState: c.hpState, conditions: c.conditions, current: c.id === cb.turnId, mine: c.ownerId === actor.userId }));
    return { text: lines.join('\n'), combat: { id: cb.id, name: cb.name, round: cb.round, turnId: cb.turnId, order } };
  }
  tool('get_combat', { hints: RO,
    description: D.get_combat,
    input: { campaign: campaignArg } },
  async ({ campaign }) => {
    const actor = actorIn(campaign);
    const cb = combatSvc.current(ctx, actor);
    if (!cb) return ok(t.noCombat, { combat: null });
    const v = combatVue(actor, cb);
    return ok(v.text, { combat: v.combat });
  });

  tool('post_session_event', { hints: ADD,
    description: D.post_session_event,
    input: {
      text: z.string().min(1).max(2000).describe(D.ps_text),
      kind: z.enum(['note', 'loot', 'kill', 'quote', 'clue', 'npc', 'place', 'death', 'level', 'rest', 'other']).default('note'),
      visibility: z.enum(['group', 'gm', 'private']).default('group'),
      session_id: z.string().max(64).optional().describe(D.ps_session),
      campaign: campaignArg,
    } },
  async ({ text, kind, visibility, session_id, campaign }) => {
    const actor = session_id ? actorForEntry(session_id, campaign) : actorIn(campaign);
    const sid = session_id || sessions.live(ctx, actor)[0]?.id;
    if (!sid) throw localError(404, 'no_session', t.noLiveSession);
    const e = sessions.post(ctx, actor, sid, { body: text, kind, visibility });
    return ok(t.feedPosted(e, F.visL(e.visibility)), { entry: { id: e.id, sessionId: sid, kind, visibility: e.visibility } });
  });

  // ============================================================ référence SRD
  tool('srd_lookup', { hints: RO,
    description: D.srd_lookup(srdKindsHelp),
    input: { q: z.string().min(1).max(100), kind: z.enum(SRD_KIND_INPUTS(srd.KINDS)).optional(), limit: z.number().int().min(1).max(50).default(10), campaign: campaignArg } },
  async ({ q, kind, limit, campaign }) => {
    const rule = srdRuleIn(campaign);
    if (!srd.available(ctx, rule)) throw localError(503, 'srd_unavailable', t.srdMissing);
    // 4.0 : noms officiels français → mention française de la licence pour un compte en français
    const attribution = srd.attributionOf(rule.ruleset, lang === 'en' ? 'en' : 'fr');
    const items = refSearch(rule, q, { kind: srdKindOf(kind), limit }).map((h) => srdShown(h, rule));
    const text = [t.srdH2(q), '', ...(items.length ? items.map((h) => srdHitLine(h, lang)) : [t.noMatch]), '', `_${attribution}_`].join('\n');
    return ok(text, { items, ruleset: rule.ruleset, attribution });
  });

  tool('srd_get', { hints: RO,
    description: D.srd_get,
    input: { kind: z.enum(SRD_KIND_INPUTS(srd.KINDS)), id: z.string().min(1).max(120), campaign: campaignArg } },
  async ({ kind: kindIn, id, campaign }) => {
    const rule = srdRuleIn(campaign);
    if (!srd.available(ctx, rule)) throw localError(503, 'srd_unavailable', t.srdMissing);
    const kind = srdKindOf(kindIn);
    // 4.0 : en français, textes officiels du SRD français (item.vf) et mention française de la licence
    const vlang = lang === 'en' ? 'en' : 'fr';
    /** @type {{ item: any, homebrew?: any, hidden?: boolean } | null} */
    const ref = rule.actor ? homebrew.getRef(ctx, rule.actor, kind, id, { lang: vlang }) : (srd.get(ctx, kind, id, rule) ? { item: srd.get(ctx, kind, id, { ...rule, lang: vlang }) } : null);
    const rec = ref?.item;
    const attribution = srd.attributionOf(rule.ruleset, rec?.vf ? vlang : 'en');
    if (!rec) throw localError(404, 'not_found', t.srdNotFound);
    // contenu maison de la campagne : pas de licence tierce, la fiche dit d'où elle vient
    const source = ref.homebrew ? `_${lang === 'en' ? 'Campaign homebrew content' : 'Contenu maison de la campagne'}_` : attribution;
    // 4.0 (chantier visuels) : adresse du visuel de la campagne (s'il est visible du lecteur) ou de l'icône par défaut
    const visual = rule.actor ? visuelMcp(ctx, rule.actor, kind, rec.id) : null;
    const vis = visual ? { visual } : {};
    const visLine = visual?.type === 'picture' ? `\n\n${lang === 'en' ? 'Picture' : 'Visuel'}${t.colon}${visual.url}${visual.credit ? ` (${visual.credit}${visual.license ? `, ${visual.license}` : ''})` : ''}` : '';
    // 2.0 : statistiques des monstres selon le réglage du MJ (settings.srdStats), comme dans l'appli (maison compris)
    if (kind === 'monstre') {
      if (!rule.canSee(rec.id)) {
        const name = lang === 'en' ? rec.n : rec.fr && rec.fr !== rec.n ? `${rec.n} (${rec.fr})` : rec.n;
        const why = rule.mode === 'never' ? t.srdStatsNever : t.srdStatsHidden;
        return ok(`# ${name}\n${lang !== 'en' && rec.vf?.ty ? String(rec.vf.ty).replace(/,[^,]*$/, '') : [rec.sz, rec.ty].filter(Boolean).join(' ')}\n\n${why}${visLine}\n\n${source}`, { kind, id, item: { id: rec.id, n: rec.n, fr: rec.fr, sz: rec.sz, ty: rec.ty }, statsHidden: true, ruleset: rule.ruleset, ...vis, ...(ref.homebrew ? { homebrew: true } : { attribution }) });
      }
    }
    if (ref.homebrew) return ok(`${srdText(kind, rec, lang, rule.ruleset).replace(/\n_[^\n]*_$/, '')}${visLine}\n\n${source}`, { kind, id, item: rec, homebrew: true, ruleset: rule.ruleset, ...vis });
    const hid = ref.hidden ? `\n\n_${lang === 'en' ? 'Hidden from players by the GM for this campaign.' : 'Masquée pour les joueurs par le MJ dans cette campagne.'}_` : '';
    return ok(`${srdText(kind, rec, lang, rule.ruleset)}${hid}${visLine}\n\n${attribution}`, { kind, id, item: rec, ruleset: rule.ruleset, attribution, ...vis, ...(ref.hidden ? { hidden: true } : {}) });
  });

  // ============================================================ activité et récapitulatifs
  const activityLine = (a) => {
    // « Sarah a créé « Le moulin » (lieu, `id`) », « Sarah a mis à jour la fiche de Saz (`id`) — Dégâts : … » (QA B-27)
    const what = a.entryId ? `${FREE_TEXT_TITLES.has(a.entryType) ? F.titleOf({ type: a.entryType, title: a.entryTitle }) : t.q(F.title(a.entryTitle))} (${F.typeL(a.entryType)}, \`${a.entryId}\`)` : a.characterId ? `${a.characterName} (\`${a.characterId}\`)` : '';
    const det = a.detail?.q ? ` — ${detailText(a.detail.q, lang)}${a.detail.d ? `${t.colon}${a.detail.d}` : ''}` : '';
    return `- ${when(a.createdAt)} · ${a.actorName || '?'} ${t.verbs[a.verb] || a.verb} ${what}${det}`;
  };

  tool('recent_activity', { hints: RO,
    description: D.recent_activity,
    input: { limit: z.number().int().min(1).max(100).default(30), campaign: campaignArg } },
  async ({ limit, campaign }) => {
    const actor = actorIn(campaign);
    const items = listActivity(ctx, actor, { limit });
    return ok([t.activityH(items.length), '', ...(items.length ? items.map(activityLine) : [t.nothingYet])].join('\n'), { items });
  });

  // 4.3 (regroupement du catalogue) : avec expedition_id, la matière d'un rapport d'expédition (ancien
  // expedition_report_context, servi par la même fonction de v2.js) ; max_entries : 30 (session) ou 80 (expédition)
  let v2api = null;
  tool('session_recap_context', { hints: RO,
    description: D.session_recap_context,
    input: {
      session_id: z.string().max(64).optional().describe(D.sr_session),
      since: z.string().max(40).optional().describe(D.sr_since),
      expedition_id: z.string().max(64).optional().describe(D.sr_expedition),
      max_entries: z.number().int().min(1).max(300).optional(),
      campaign: campaignArg,
    } },
  async ({ session_id, since, expedition_id, max_entries, campaign }) => {
    if (expedition_id && v2api) {
      const r = await v2api.expeditionMaterial({ expedition_id, session_id, max_entries: max_entries ?? 80, campaign });
      const sc = r.structuredContent || {};
      const first = sc.sessions?.[0]?.id ? ctx.db.prepare('SELECT created_at FROM entries WHERE id = ?').get(sc.sessions[0].id)?.created_at : null;
      return ok(r.content[0].text, { campaignId: sc.campaignId, since: first || new Date().toISOString(), sessionId: null, entries: [], activityCount: 0, rollCount: 0, expedition: sc.expedition, sessions: sc.sessions });
    }
    max_entries = Math.min(max_entries ?? 30, 100);
    // sans argument : directement la dernière séance (en cours ou de moins de 14 jours), sinon les 7 derniers jours
    if (!session_id && !since) {
      const a0 = actorIn(campaign);
      const last = entries.list(ctx, a0, { type: 'session', sort: 'created', limit: 1 }).items[0];
      if (last && (last.data?.status === 'live' || Date.now() - Date.parse(last.createdAt) < 14 * 86400_000)) session_id = last.id;
    }
    const actor = session_id ? actorForEntry(session_id, campaign) : actorIn(campaign);
    let session = null, sinceIso, items;
    if (session_id) {
      session = entries.get(ctx, actor, session_id);
      if (session.type !== 'session') throw localError(400, 'bad_request', t.notSession);
      items = entries.list(ctx, actor, { session: session_id, withChildren: true, full: true, limit: max_entries }).items;
      const seen = new Set([session.id, ...items.map((x) => x.id)]);
      for (const l of [...session.links, ...session.backlinks]) {
        if (seen.has(l.id) || items.length >= max_entries) continue;
        try { items.push(entries.get(ctx, actor, l.id, { withContext: false })); seen.add(l.id); } catch { /* illisible : ignoré */ }
      }
      sinceIso = session.createdAt;
    } else {
      if (since) { const d = Date.parse(since); if (Number.isNaN(d)) throw localError(400, 'bad_request', t.badSince); sinceIso = new Date(d).toISOString(); } else sinceIso = new Date(Date.now() - 7 * 86400_000).toISOString();
      items = entries.list(ctx, actor, { type: RECAP_TYPES.join(','), since: sinceIso, withChildren: true, full: true, limit: max_entries }).items;
    }
    const lastSession = session_id ? null : entries.list(ctx, actor, { type: 'session', sort: 'created', limit: 1 }).items[0] || null;
    // l'activité et les jets suivent aussi max_entries (sortie bornée)
    const activity = listActivity(ctx, actor, { limit: 100 }).filter((a) => a.createdAt >= sinceIso).slice(0, Math.min(60, max_entries * 2));
    const rolls = dice.recent(ctx, actor, { limit: 50 }).filter((r) => r.createdAt >= sinceIso).slice(0, Math.min(30, max_entries));
    const camp = myCampaigns().find((c) => c.id === actor.campaignId);
    const out = [t.recapH(camp?.name || ''), '',
      session ? t.sessionLine({ ...session, title: F.title(session.title) }, when(session.createdAt)) : `${t.windowLine(when(sinceIso))}${lastSession ? t.latestSession({ ...lastSession, title: F.title(lastSession.title) }) : ''}`,
      t.recapVis(t.visHelp)];
    if (session) out.push('', `## ${t.sessionEntryH}`, '', session.body ? F.member(F.clip(session.body, 6000), session.ownerName) : t.empty);
    out.push('', `## ${t.entriesH(items.length)}`);
    for (const e of items) out.push('', `### ${F.titleOf(e)} — ${F.typeL(e.type)}, ${F.visL(e.visibility)}, ${t.by(e.mine ? t.you : e.ownerName)}, ${t.updatedOn(when(e.updatedAt))} (\`${e.id}\`)`, F.member(F.clip(e.body || '', 2000), e.ownerName));
    if (activity.length) out.push('', `## ${t.activityH2}`, ...activity.map(activityLine));
    if (rolls.length) out.push('', `## ${t.rollsH}`, ...rolls.map((r) => `- ${when(r.createdAt)} · ${r.userName}${t.colon}${r.label || r.expr} → ${r.result?.total ?? '?'} (${F.visL(r.visibility)})`));
    out.push('', t.recapFoot);
    // structuré : un index (le texte porte déjà le contenu)
    const slim = items.map((e) => ({ id: e.id, type: e.type, title: e.title, visibility: e.visibility, ownerName: e.ownerName, updatedAt: e.updatedAt }));
    return ok(out.join('\n'), { campaignId: actor.campaignId, since: sinceIso, sessionId: session?.id || null, entries: slim, activityCount: activity.length, rollCount: rolls.length });
  });

  // ============================================================ 2.0 (chantier J) : sorts, objets, bonus, réserves, aptitudes, XP, registres, cartes
  v2api = registerV2({ ctx, server, lang, t, T, F, D, tool, ok, localError, actorIn, actorForCharacter, actorForEntry, campaignArg, idArg, RO, ADD, EDIT, when, slimChar, TITLES_ALL: { ...TITLES, ...TITLES_V2 } });

  // ============================================================ 2.3 (lot « Soirée de jeu », T1) : marchand, tables, monstres maison, rencontres, plateau, demandes de jet
  registerV3({ ctx, server, lang, t, T, F, tool, ok, localError, actorIn, actorForCharacter, actorForEntry, campaignArg, idArg, RO, ADD, EDIT, myCampaigns });
  registerCreatures({ ctx, lang, T, tool, ok, actorIn, actorForCharacter, campaignArg, RO });
  // 2.5 (2.5, M6 + M8) : salles de donjon et pièges (MJ)
  registerDungeon({ ctx, lang, T, tool, ok, localError, actorIn, actorForEntry, campaignArg, RO, ADD });
  // 2.8 (J8) : sondage éclair à la table (poser, voter, suivre, fermer)
  registerPolls({ ctx, lang, F, tool, ok, localError, actorIn, campaignArg, RO, ADD, EDIT });
  // 3.1 (IA2) : notifications, question au MJ, dons, intermèdes, suivants, combat, fil, créneaux, brouillard, temps,
  // horloges, scènes, ambiance
  registerV4({ ctx, user, lang, T, F, tool, ok, localError, actorIn, actorForEntry, campaignArg, RO, ADD, EDIT, myCampaigns, combatVue, slimChar, when });
  // 4.0 (table-joueurs-2) : ce qui existe déjà dans la campagne (avant de la nourrir après une session)
  registerIndex({ ctx, lang, F, tool, ok, actorIn, campaignArg, RO });
  // 4.3 (Bureau des scribes) : file des travaux d'écriture (lister, prendre, rendre une proposition)
  registerScribes({ ctx, lang, F, D, tool, ok, localError, actorIn, myCampaigns, campaignArg, RO });

  // ============================================================ prompts (le message envoyé à Claude suit la langue de l'utilisateur)
  const P = lang === 'en' ? {
    recap: ({ session_id, campaign, style }) => [
      'Write a recap of our last game session from the Grimoire de la Guilde.',
      `1. Call the session_recap_context tool${session_id ? ` with session_id="${session_id}"` : ''}${campaign ? ` and campaign="${campaign}"` : ''} to gather the material.`,
      '2. Write a lively but faithful recap in English: events in order, NPCs met, places, quests opened or completed, loot, open questions.',
      '3. Do not invent anything. Flag what is uncertain. Do not reveal private, "gm" or "custom" entries in a text meant for the group without asking me.',
      `4. Then offer to save it with create_entry (type "session" or "note", visibility private); do not publish anything without my agreement.${style ? `\nPreferred style: ${style}.` : ''}`,
    ],
    turn: ({ character_id, situation, campaign }) => [
      'Help me prepare my next turn.',
      `1. Read my character with get_character${character_id ? ` (character_id="${character_id}")` : ' (find it first with whoami)'}${campaign ? `, campaign="${campaign}"` : ''}.`,
      '2. Check recent_activity for recent context if useful.',
      situation ? `3. Current situation: ${situation}` : '3. Ask me about the situation if it is unclear.',
      '4. Suggest 2 or 3 concrete options (action, bonus action, movement, reaction) with the relevant rules (srd_lookup / srd_get) and the rolls to make.',
      '5. Do not apply any action to my sheet (character_action) and do not roll any dice without asking me.',
    ],
    end: ({ character_id, campaign }) => [
      'The game session just ended: help me update the Grimoire.',
      `1. Read my character with get_character${character_id ? ` (character_id="${character_id}")` : ' (find it first with whoami)'}${campaign ? `, campaign="${campaign}"` : ''}, then session_recap_context for what is already recorded.`,
      '2. Ask me in ONE short list: who was there, what happened, fights, loot and money, NPCs, places, clues, my remaining hit points and consumables.',
      '3. Show me the exact list of changes to my sheet (character_action: damage, heal, money, items, conditions, rests…) and apply them only after my yes.',
      '4. Draft a short recap in English for the group and a private note with the clues and open questions; save them with create_entry as private and let me decide what to publish. Never post anything to the group or to Slack yourself.',
    ],
  } : {
    recap: ({ session_id, campaign, style }) => [
      'Rédige le résumé de notre dernière session de jeu à partir du Grimoire de la Guilde.',
      `1. Appelle l'outil session_recap_context${session_id ? ` avec session_id="${session_id}"` : ''}${campaign ? ` et campaign="${campaign}"` : ''} pour rassembler la matière.`,
      '2. Écris en français un résumé vivant mais fidèle : événements dans l’ordre, PNJ rencontrés, lieux, quêtes ouvertes ou terminées, butin, questions en suspens.',
      '3. N’invente rien. Signale ce qui est incertain. Ne révèle pas le contenu des entrées privées, « gm » ou « custom » dans un texte destiné au groupe sans me le demander.',
      `4. Propose ensuite de l’enregistrer avec create_entry (type "session" ou "note", visibilité private) ; ne publie rien sans mon accord.${style ? `\nStyle souhaité : ${style}.` : ''}`,
    ],
    turn: ({ character_id, situation, campaign }) => [
      'Aide-moi à préparer mon prochain tour.',
      `1. Lis mon personnage avec get_character${character_id ? ` (character_id="${character_id}")` : ' (trouve-le d’abord avec whoami)'}${campaign ? `, campaign="${campaign}"` : ''}.`,
      '2. Regarde recent_activity pour le contexte récent si utile.',
      situation ? `3. Situation actuelle : ${situation}` : '3. Demande-moi la situation si elle n’est pas claire.',
      '4. Propose 2 ou 3 options concrètes (action, action bonus, déplacement, réaction) avec les règles utiles (srd_lookup / srd_get) et les jets à faire.',
      '5. N’applique aucune action à ma fiche (character_action) et ne lance aucun dé sans me le demander.',
    ],
    end: ({ character_id, campaign }) => [
      'La session vient de se terminer : aide-moi à mettre le Grimoire à jour.',
      `1. Lis mon personnage avec get_character${character_id ? ` (character_id="${character_id}")` : ' (trouve-le d’abord avec whoami)'}${campaign ? `, campaign="${campaign}"` : ''}, puis session_recap_context pour ce qui est déjà noté.`,
      '2. Pose-moi en UNE seule liste courte : présents, ce qui s’est passé, combats, butin et argent, PNJ, lieux, indices, mes PV et consommables restants.',
      '3. Montre-moi la liste exacte des changements de ma fiche (character_action : dégâts, soins, argent, objets, états, repos…) et ne les applique qu’après mon accord.',
      '4. Rédige un court résumé en français pour le groupe et une note privée avec les indices et les questions en suspens ; enregistre-les avec create_entry en privé et laisse-moi décider de ce que je publie. Ne publie jamais rien au groupe ni sur Slack toi-même.',
    ],
  };

  server.registerPrompt('session_recap', {
    title: TITLES.session_recap[lang],
    description: D.p_recap,
    argsSchema: {
      session_id: z.string().optional().describe(D.pa_session),
      campaign: z.string().optional().describe(D.pa_campaign),
      style: z.string().optional().describe(D.pa_style),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P.recap(a).join('\n') } }] }));

  server.registerPrompt('prepare_turn', {
    title: TITLES.prepare_turn[lang],
    description: D.p_turn,
    argsSchema: {
      character_id: z.string().optional().describe(D.pa_character),
      situation: z.string().optional().describe(D.pa_situation),
      campaign: z.string().optional().describe(D.pa_campaign),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P.turn(a).join('\n') } }] }));

  server.registerPrompt('end_of_session', {
    title: TITLES.end_of_session[lang],
    description: D.p_end,
    argsSchema: {
      character_id: z.string().optional().describe(D.pa_character),
      campaign: z.string().optional().describe(D.pa_campaign),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P.end(a).join('\n') } }] }));

  // 3.1 (lot 7, IA3) : fiches, entrées, règles et combat comme ressources (lues par les fonctions des outils ci-dessus)
  registerRessources({ ctx, server, user, lang, conn, outils, myCampaigns, typeL: F.typeL, visL: F.visL, libres: FREE_TEXT_TITLES, construire: (u) => buildServer(ctx, u) });

  // la liste des outils et des modèles ne change pas pendant une connexion : elle n'est pas annoncée comme changeante
  server.server.registerCapabilities({ tools: { listChanged: false }, prompts: { listChanged: false } });
  // 3.1 (IA4, IA7) : `tools/list` servie par le catalogue (ordre fixe par groupe, version, outils dépassés, schéma de
  // sortie de chaque outil) ; le `_meta` posé à l'enregistrement (vues MCP Apps…) est gardé
  const enregistres = /** @type {any} */ (server)._registeredTools || {};
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: listerOutils(
      catalogue.filter((x) => enregistres[x.name]?.enabled !== false).map((x) => ({ ...x, meta: enregistres[x.name]?._meta, sortie: SORTIES[x.name] ? x.name : null })),
      (nom) => sortieJson(nom, lang)),
  }));
  return server;
}
