// Outils et prompts MCP du connecteur Claude.
// Règle : chaque outil appelle UNIQUEMENT les services, avec l'acteur du joueur du jeton (actorFor) — Claude ne voit jamais plus que lui.
// Langue : les descriptions d'outils sont en anglais ; titres, résultats et messages d'erreur suivent user.lang (fr ou en).
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AppError } from '../lib/errors.js';
import { actorFor } from '../lib/perms.js';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import * as campaigns from '../services/campaigns.js';
import * as searchSvc from '../services/search.js';
import * as srd from '../services/srd.js';
import * as dice from '../services/dice.js';
import { listActivity } from '../services/activity.js';
import * as combatSvc from '../services/combat.js';
import * as sessions from '../services/sessions.js';
import { term, conditionInfo } from '../../shared/i18n-terms.js';

// le moteur de règles sert aux noms de classes et d'espèces des lignes de personnage : chargé une fois au démarrage
await characters.loadRules().catch(() => null);
import { TEXT, TITLES, normLang, errorMessage, srdHitLine, srdText, detailText, SRD_KINDS_EN } from './i18n.js';

const VIS = ['private', 'gm', 'group', 'custom'];
const VIS_HELP = 'private = only you; gm = you and the campaign GMs; group = every campaign member; custom = you and the members listed in acl';
const RECAP_TYPES = ['session', 'note', 'quest', 'npc', 'place', 'faction', 'item', 'loot', 'event', 'clue', 'rumor', 'quote', 'handout', 'creature', 'theory', 'expedition', 'question'];
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const EDIT = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const instructions = (lang) => {
  const name = lang === 'en' ? 'English' : 'French';
  return `Grimoire de la Guilde is the private web platform of a D&D 2024 (SRD 5.2.1) West Marches group: personal notes, a shared campaign wiki (NPCs, places, quests, loot…), the GM's lair, character sheets and dice.
You act as the signed-in player and can never see or do more than they can: other players' private notes and GM-only material stay invisible.
- The signed-in user's language is ${name}: answer and write entries in ${name} unless asked otherwise. Tool results are already in ${name}.
- New entries are private by default. Publishing (publish_entry to "group", "gm" or "custom") reveals content to other people: ask the user before doing it.
- IDs are 12-character strings: pass them back exactly. The optional "campaign" parameter (id or name) only matters when the user belongs to several campaigns.
- Entry bodies are Markdown; mention another entry with entry:<id> to link it.
- During a game night: get_character shows computed bonuses (no need to recompute them); roll_dice with character_id + check rolls a skill, save or ability check with the sheet's bonus; get_combat shows whose turn it is; post_session_event adds a line to the live session feed (ask first, it is shared).
- SRD 5.2.1 content is licensed CC-BY-4.0: keep the attribution when you quote it at length.`;
};

const when = (iso) => (iso ? `${String(iso).slice(0, 16).replace('T', ' ')} UTC` : '');
const ok = (text, structuredContent) => ({ content: [{ type: 'text', text }], ...(structuredContent ? { structuredContent } : {}) });
const fail = (text) => ({ isError: true, content: [{ type: 'text', text }] });
const tagsOf = (e) => (Array.isArray(e.data?.tags) ? e.data.tags : []);
/** Erreur déjà rédigée dans la langue de l'utilisateur (non retraduite). */
function localError(status, code, message) { const e = new AppError(status, code, message); e.localized = true; return e; }

/** Actions du moteur de règles, qu'il les expose en tableau [{name, fr, en, args}] ou en objet { nom: {…} }. */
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
  return out.join('\n');
}

function formatters(t, T = (en, fr) => en || fr) {
  const clip = (s, n) => { const x = String(s ?? ''); return x.length > n ? `${x.slice(0, n)}\n${t.truncated(x.length - n)}` : x; };
  const json = (o, n = 20000) => clip(JSON.stringify(o, null, 1), n);
  const typeL = (ty) => t.types[ty] || ty;
  const visL = (v) => t.vis[v] || v;
  const title = (x) => x || t.untitled;
  function entryLine(e) {
    const bits = [typeL(e.type), visL(e.visibility) + (e.collab ? ` (${t.sharedWiki})` : ''), t.by(e.mine ? t.you : e.ownerName), t.updatedOn(when(e.updatedAt))];
    if (e.data?.status) bits.push(t.status(e.data.status));
    if (tagsOf(e).length) bits.push(t.tags(tagsOf(e).join(', ')));
    if (e.deletedAt) bits.push(t.inTrash);
    let s = `- **${title(e.title)}** — ${bits.join(' · ')} — id \`${e.id}\``;
    const ex = (e.excerpt ?? '').replace(/\s+/g, ' ').trim();
    if (ex) s += `\n  ${ex}`;
    return s;
  }
  function entryFull(e, { maxBody = 60000 } = {}) {
    const f = t.f;
    const out = [`# ${title(e.title)}`, '',
      `- ${f.type}: ${typeL(e.type)} · ${f.visibility}: ${visL(e.visibility)}${e.collab ? ` (${f.sharedWikiLong})` : ''} · ${f.author}: ${e.mine ? t.you : e.ownerName}`,
      `- Id: \`${e.id}\` · ${f.version}: ${e.version} · ${f.created}: ${when(e.createdAt)} · ${f.updated}: ${when(e.updatedAt)}${e.revealedAt ? ` · ${f.revealed}: ${when(e.revealedAt)}` : ''}`,
      `- ${f.canEdit}: ${e.canWrite ? t.yes : t.no}`];
    if (e.deletedAt) out.push(`- ${t.inTrash}`);
    if (e.acl?.length) out.push(`- ${f.sharedWith}: ${(e.aclNames || e.acl).join(', ')}`);
    if (tagsOf(e).length) out.push(`- ${f.tags}: ${tagsOf(e).join(', ')}`);
    const data = { ...(e.data || {}) }; delete data.tags;
    if (Object.keys(data).length) out.push(`- ${f.data}:`, '```json', json(data, 8000), '```');
    if (e.parentId) out.push(`- ${f.parent}: \`${e.parentId}\``);
    if (e.sessionId) out.push(`- ${f.session}: \`${e.sessionId}\``);
    if (e.characterId) out.push(`- ${f.character}: \`${e.characterId}\``);
    out.push('', `## ${f.content}`, '', clip(e.body || t.empty, maxBody));
    const refs = (h, list) => { if (list?.length) out.push('', `## ${h}`, ...list.map((x) => `- ${title(x.title)} (${typeL(x.type)}) — id \`${x.id}\``)); };
    refs(f.links, e.links); refs(f.backlinks, e.backlinks); refs(f.children, e.children);
    if (e.comments?.length) out.push('', `## ${f.comments}`, ...e.comments.map((c) => `- ${c.authorName} (${when(c.createdAt)}): ${c.body}`));
    if (e.votes && (e.votes.up || e.votes.down)) out.push('', `${f.votes}: +${e.votes.up} / -${e.votes.down}`);
    return out.join('\n');
  }
  // noms de classes, sous-classes, espèces et états dans la langue du compte (« Rogue (Roublard) » en français, selon termsStyle)
  const R = () => characters.rulesSync();
  const classText = (c) => (c.classes || []).map((x) => {
    const cl = R()?.getClass?.(x.id), sub = cl?.subclasses?.[x.subclass];
    return `${cl ? T(cl.en, cl.fr) : x.id} ${x.level ?? ''}`.trim() + (x.subclass ? `, ${sub ? T(sub.en, sub.fr) : x.subclass}` : '');
  }).join(' / ');
  const speciesText = (id) => { const sp = R()?.getSpecies?.(id); return sp ? T(sp.en, sp.fr) : id; };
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
      if (s.hp) out.push(`- ${t.hpL}: ${s.hp.current ?? '?'} / ${s.hp.max ?? '?'}${s.hp.temp ? ` (+${s.hp.temp} temp)` : ''}`);
      if (s.ac != null) out.push(`- ${t.acL}: ${typeof s.ac === 'object' ? json(s.ac, 500) : s.ac}`);
      const dv = derivedText(s, t === TEXT.en ? 'en' : 'fr', T);
      if (dv) out.push('', dv);
      out.push('', t.fullSheet(c.version), '```json', json(s, 30000), '```');
    }
    return out.join('\n');
  }
  return { clip, json, typeL, visL, title, entryLine, entryFull, charLine, charFull };
}

// ---------------------------------------------------------------- serveur par requête

/** Serveur MCP lié à un utilisateur (une instance par requête HTTP, mode sans état). */
export function buildServer(ctx, user) {
  const lang = normLang(user.lang);
  const t = TEXT[lang];
  // termes de jeu : anglais seul pour un compte anglais ; en français selon la préférence de l'appli (« EN (FR) » par défaut)
  const style = ['bilingual', 'french', 'english'].includes(user.prefs?.termsStyle) ? user.prefs.termsStyle : 'bilingual';
  const T = (en, fr) => (lang === 'en' || style === 'english' ? en || fr : term(en, fr, 'fr', style));
  const F = formatters(t, T);
  const server = new McpServer({ name: 'grimoire-de-la-guilde', title: 'Grimoire de la Guilde', version: ctx.version || '0.0.0' }, { instructions: instructions(lang) });

  // --- campagne et acteur ---
  const myCampaigns = () => campaigns.listCampaigns(ctx, user);
  function actorIn(campaign) {
    const list = myCampaigns();
    if (!list.length) throw localError(404, 'no_campaign', t.noCampaign);
    let c = null;
    if (!campaign) c = list[0];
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
    return actorFor(ctx, user, c.id);
  }
  /** Acteur pour un objet identifié (entrée ou personnage) : même erreur qu'il soit absent, ailleurs ou illisible. */
  function actorForObject(table, id, campaign, message) {
    const nf = () => localError(404, 'not_found', message);
    const row = typeof id === 'string' ? ctx.db.prepare(`SELECT campaign_id FROM ${table} WHERE id = ?`).get(id) : null;
    if (!row) throw nf();
    if (campaign) { const a = actorIn(campaign); if (a.campaignId !== row.campaign_id) throw nf(); return a; }
    try { return actorFor(ctx, user, row.campaign_id); } catch { throw nf(); }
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

  // --- enregistrement avec gestion d'erreur homogène (erreurs des services traduites pour l'anglais) ---
  function tool(name, { description, input = {}, hints }, fn) {
    const title = TITLES[name][lang];
    server.registerTool(name, { title, description, inputSchema: input, annotations: { title, ...hints } }, async (args) => {
      try { return await fn(args || {}); } catch (e) {
        if (e instanceof AppError) {
          const cur = e.extra?.current?.version != null ? t.currentVersion(e.extra.current.version) : '';
          const msg = errorMessage(e, lang);
          return fail(lang === 'en' ? `${t.error} (${e.code}): ${msg}${cur}` : `${t.error} (${e.code}) : ${msg}${cur}`);
        }
        if (e?.code === 'ERR_MODULE_NOT_FOUND') return fail(t.rulesUnavailable);
        ctx.log.error(`MCP ${name}`, e?.stack || e);
        return fail(t.internal);
      }
    });
  }
  /** Résultat structuré léger : la fiche complète est déjà dans le texte de get_character (et coûte ~7 ko par réponse). */
  const slimChar = (c) => {
    if (!c) return c;
    const { sheet, ...rest } = c;
    return sheet ? { ...rest, hp: sheet.hp || null, ac: sheet.ac ?? null, exhaustion: sheet.exhaustion || 0 } : rest;
  };
  const campaignArg = z.string().max(120).optional().describe('Campaign id or name. Optional: defaults to your only (or first) campaign.');
  const idArg = (what) => z.string().min(1).max(64).describe(`${what} id (12 characters)`);

  // ============================================================ compte et campagnes
  tool('whoami', { hints: RO,
    description: 'Show the signed-in Grimoire user, their campaigns with their role (gm, player, guest) and their own characters. Call this first to know the context.' },
  async () => {
    const camps = myCampaigns().map((c) => {
      const actor = actorFor(ctx, user, c.id);
      return { id: c.id, name: c.name, role: c.role, members: c.members, characters: characters.list(ctx, actor, { owner: 'me' }).map((x) => ({ id: x.id, name: x.name, status: x.status, level: x.level ?? null })) };
    });
    const lines = [`# ${user.displayName} (${user.username})`, '', camps.length ? `## ${t.campaignsH}` : t.notMember];
    for (const c of camps) {
      lines.push(t.campaignLine({ ...c, role: t.roles[c.role] || c.role }));
      for (const ch of c.characters) lines.push(t.charOfLine({ ...ch, status: t.charStatus[ch.status] || ch.status }));
    }
    if (camps.length > 1) lines.push('', t.defaultCampaign(camps[0].name));
    return ok(lines.join('\n'), { user: { id: user.id, username: user.username, displayName: user.displayName, lang }, campaigns: camps });
  });

  tool('list_campaigns', { hints: RO,
    description: 'List the campaigns you belong to, with your role and the members (display name, username, role).' },
  async () => {
    const items = myCampaigns().map((c) => {
      const full = campaigns.getCampaign(ctx, user, c.id);
      return { id: c.id, name: c.name, role: c.role, createdAt: c.createdAt, members: full.members.map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, role: m.role })) };
    });
    const text = items.length
      ? items.map((c) => `## ${c.name}\n- Id: \`${c.id}\` · ${t.yourRole}: ${t.roles[c.role] || c.role}\n- ${t.members}: ${c.members.map((m) => `${m.displayName} (${m.username}, ${t.roles[m.role] || m.role})`).join(', ')}`).join('\n\n')
      : t.notMember;
    return ok(text, { items });
  });

  // ============================================================ recherche et lecture
  tool('search', { hints: RO,
    description: 'Full-text search across the campaign entries you can read (notes, NPCs, places, quests, loot…) and character names, plus the SRD 5.2.1 rules reference. Use it to find ids before get_entry.',
    input: {
      q: z.string().min(1).max(200).describe('Words to search for (French or English)'),
      types: z.array(z.enum(entries.TYPES)).max(20).optional().describe('Restrict to these entry types'),
      include_srd: z.boolean().default(true).describe('Also search the SRD rules reference'),
      limit: z.number().int().min(1).max(50).default(20),
      campaign: campaignArg,
    } },
  async ({ q, types, include_srd, limit, campaign }) => {
    const actor = actorIn(campaign);
    const r = searchSvc.search(ctx, actor, q, { limit, types: types?.length ? types.join(',') : undefined });
    const srdHits = include_srd && srd.available(ctx) ? srd.search(ctx, q, { limit: 8 }) : [];
    const lines = [t.searchH(q), '', `## ${t.entriesH(r.entries.length)}`, ...(r.entries.length ? r.entries.map(F.entryLine) : [t.noEntryMatch])];
    if (r.characters.length) lines.push('', `## ${t.charactersH}`, ...r.characters.map(F.charLine));
    if (srdHits.length) lines.push('', `## ${t.srdH}`, ...srdHits.map((h) => srdHitLine(h, lang)));
    return ok(lines.join('\n'), { entries: r.entries, characters: r.characters, srd: srdHits });
  });

  tool('list_entries', { hints: RO,
    description: `List campaign entries you can read, newest first, with an excerpt. Filter by type, owner ("me"), tag, status (data.status, e.g. open/done for quests), visibility (${VIS_HELP}) or text. Use "next" as cursor for the next page.`,
    input: {
      type: z.enum(entries.TYPES).optional().describe('Entry type'),
      owner: z.enum(['me']).optional().describe('"me" = only your own entries'),
      tag: z.string().max(60).optional(),
      status: z.string().max(40).optional().describe('Value of data.status (quests: open, done…)'),
      visibility: z.enum(VIS).optional(),
      q: z.string().max(200).optional().describe('Full-text filter'),
      parent_id: z.string().max(64).optional().describe('List the children of this entry (collections, maps)'),
      limit: z.number().int().min(1).max(100).default(25),
      cursor: z.string().max(120).optional().describe('Value of "next" from a previous call'),
      campaign: campaignArg,
    } },
  async ({ type, owner, tag, status, visibility, q, parent_id, limit, cursor, campaign }) => {
    const actor = actorIn(campaign);
    const r = entries.list(ctx, actor, { type, owner, tag, status, visibility, q, parent: parent_id, limit, cursor, full: false });
    const text = [`# ${t.entriesH(r.items.length)}`, '', ...(r.items.length ? r.items.map(F.entryLine) : [t.nothingFound]), ...(r.next ? ['', t.more(r.next)] : [])].join('\n');
    return ok(text, { items: r.items, next: r.next });
  });

  tool('get_entry', { hints: RO,
    description: 'Read one entry in full: Markdown body, data, tags, links, backlinks, children and comments. Returns "not found" for anything you are not allowed to read.',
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
    description: `Create an entry (note, NPC, place, quest, loot, session…) in your name. Visibility defaults to private (${VIS_HELP}). Do not create shared entries without the user's consent. Guests cannot create anything.`,
    input: {
      type: z.enum(entries.TYPES).describe('Entry type'),
      title: z.string().min(1).max(300),
      body: z.string().max(200000).optional().describe('Markdown content; mention entries with entry:<id>'),
      visibility: z.enum(VIS).default('private'),
      acl: z.array(z.string().max(64)).max(50).optional().describe('For visibility "custom": member usernames, display names or ids'),
      tags: z.array(z.string().min(1).max(60)).max(30).optional(),
      data: z.record(z.string(), z.unknown()).optional().describe('Structured fields (e.g. {"status":"open"} for a quest)'),
      parent_id: z.string().max(64).optional(),
      session_id: z.string().max(64).optional().describe('Attach to a session entry'),
      character_id: z.string().max(64).optional().describe('Attach to a character'),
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
    description: 'Edit an entry you may write (yours, a shared wiki page, or as GM any group entry). Only the fields given in patch change; "append" adds text at the end of the body; "data" is merged into the existing data. Each edit keeps a revision. Use publish_entry to change visibility.',
    input: {
      id: idArg('Entry'),
      patch: z.object({
        title: z.string().min(1).max(300).optional(),
        body: z.string().max(200000).optional().describe('Replaces the whole body'),
        append: z.string().max(50000).optional().describe('Text appended to the body (after a blank line)'),
        data: z.record(z.string(), z.unknown()).optional().describe('Merged into the existing data'),
        tags: z.array(z.string().min(1).max(60)).max(30).optional().describe('Replaces the tags'),
        status: z.string().max(40).optional().describe('Sets data.status'),
        pinned: z.boolean().optional(),
      }),
      if_version: z.number().int().min(1).optional().describe('Fail with a conflict if the entry changed since this version'),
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
    if (!Object.keys(input).length) throw localError(400, 'bad_request', t.nothingToChange);
    // lecture-modification-écriture : on verrouille sur la version lue si l'appelant n'en donne pas
    const merged = patch.append || input.data;
    const e = entries.update(ctx, actor, id, input, { ifVersion: if_version ?? (merged ? cur.version : undefined) });
    return ok(t.updated({ ...e, title: F.title(e.title) }), { entry: e });
  });

  tool('publish_entry', { hints: { ...EDIT, idempotentHint: true },
    description: `Change who can read one of YOUR entries: ${VIS_HELP}. Publishing to "group" makes NPCs, places, quests… shared wiki pages that members can edit. Ask the user before revealing anything.`,
    input: {
      id: idArg('Entry'),
      visibility: z.enum(VIS),
      acl: z.array(z.string().max(64)).max(50).optional().describe('For "custom": member usernames, display names or ids'),
      collab: z.boolean().optional().describe('For "group": let members edit it (default: yes for wiki types)'),
      campaign: campaignArg,
    } },
  async ({ id, visibility, acl, collab, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const e = entries.setVisibility(ctx, actor, id, visibility, visibility === 'custom' ? memberIds(actor, acl) : undefined, { collab });
    return ok(t.published({ ...e, title: F.title(e.title), vis: F.visL(e.visibility) }), { entry: e });
  });

  tool('add_comment', { hints: ADD,
    description: 'Add a comment in your name under an entry you can read (guests cannot comment).',
    input: { entry_id: idArg('Entry'), body: z.string().min(1).max(5000), campaign: campaignArg } },
  async ({ entry_id, body, campaign }) => {
    const actor = actorForEntry(entry_id, campaign);
    const c = entries.addComment(ctx, actor, entry_id, body);
    return ok(t.commentAdded(c.id), { comment: c });
  });

  tool('delete_entry', { hints: { ...EDIT, idempotentHint: true },
    description: 'Move an entry to the trash (its author can restore it from the Grimoire). Only the author can delete; a GM can hide a group entry. Confirm with the user first.',
    input: { id: idArg('Entry'), campaign: campaignArg } },
  async ({ id, campaign }) => {
    const actor = actorForEntry(id, campaign);
    entries.remove(ctx, actor, id);
    return ok(t.trashed(id), { ok: true, id });
  });

  // ============================================================ personnages
  tool('list_characters', { hints: RO,
    description: 'List the characters of the campaign as their players share them with you (full sheet, status summary or name only).',
    input: { owner: z.enum(['me']).optional(), status: z.enum(['active', 'retired', 'dead']).optional(), campaign: campaignArg } },
  async ({ owner, status, campaign }) => {
    const actor = actorIn(campaign);
    const items = characters.list(ctx, actor, { owner, status });
    return ok([t.charactersCount(items.length), '', ...(items.length ? items.map(F.charLine) : [t.noCharacter])].join('\n'), { items });
  });

  tool('get_character', { hints: RO,
    description: 'Read a character: the full sheet if it is yours (or shared in full with you), otherwise the summary its player shares.',
    input: { character_id: idArg('Character'), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = characters.get(ctx, actor, character_id);
    return ok(F.charFull(c), { character: c });
  });

  const actionNames = actionList(characters.rulesSync()).map((a) => a.name);
  tool('list_character_actions', { hints: RO,
    description: 'List the game actions the rules engine can apply to a character with character_action, with their arguments.' },
  async () => {
    const items = actionList(await characters.loadRules());
    // « Dégâts (PV temporaires d’abord…) » → nom court « Dégâts » + précision ; en français : « Damage (Dégâts) — précision »
    const cut = (s) => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(s || ''); return m ? [m[1], m[2]] : [s || '', '']; };
    const label = (a) => {
      const [en, enD] = cut(a.en || a.description), [fr, frD] = cut(a.fr);
      const d = lang === 'en' ? enD : frD || enD;
      return `${T(en, fr)}${d ? ` — ${d}` : ''}`;
    };
    const line = (a) => `- \`${a.name}\`${label(a) ? ` — ${label(a)}` : ''}${a.args ? ` — ${t.argsL}: ${a.args}` : ''}`;
    return ok([t.actionsH(items.length), '', ...items.map(line), '', t.actionsFoot].join('\n'), { items });
  });

  tool('character_action', { hints: EDIT,
    description: `Apply a game action to one of YOUR characters through the D&D 2024 rules engine (damage, healing, rests, spell slots, conditions, resources…). The server computes the result and keeps a revision (undo_character reverts it). ${actionNames.length ? `Actions: ${actionNames.slice(0, 80).join(', ')}.` : 'Call list_character_actions for the available actions.'}`,
    input: {
      character_id: idArg('Character'),
      action: z.string().min(1).max(60).describe('Action name (see list_character_actions)'),
      args: z.record(z.string(), z.unknown()).optional().describe('Action arguments, e.g. {"amount": 7}'),
      campaign: campaignArg,
    } },
  async ({ character_id, action, args, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    // la langue du moteur sera propagée par le service (apply(sheet, action, args, { lang }))
    const r = await characters.applyAction(ctx, actor, character_id, action, args || {});
    const msg = (m) => (typeof m === 'string' ? m : m?.m ? `${m.t && m.t !== 'info' ? `[${m.t}] ` : ''}${m.m}` : JSON.stringify(m));
    const lines = [`**${r.q || action}**${r.d ? ` — ${r.d}` : ''}`, ...(r.msgs || []).map((m) => `- ${msg(m)}`)];
    // arguments que le moteur ignore (ex. damage {type:"piercing"}) : on le dit au lieu de les perdre en silence
    const def = actionList(characters.rulesSync()).find((x) => x.name === action);
    if (def && typeof def.args === 'string') {
      const known = new Set(def.args.split(/[,|]/).map((x) => /^\s*([A-Za-z]+)/.exec(x)?.[1]).filter(Boolean));
      const ignored = Object.keys(args || {}).filter((k) => !known.has(k));
      if (ignored.length) lines.push(`- ${t.ignoredArgs(ignored.join(', '), def.args || '—')}`);
    }
    lines.push('', F.charLine(r.character));
    return ok(lines.join('\n'), { result: { q: r.q, d: r.d, msgs: r.msgs }, character: slimChar(r.character) });
  });

  tool('undo_character', { hints: EDIT,
    description: 'Undo the last change made to one of YOUR character sheets (restores the previous revision).',
    input: { character_id: idArg('Character'), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const r = characters.undo(ctx, actor, character_id);
    return ok(`${t.undone(detailText(r.undone, lang))}\n\n${F.charLine(r.character)}`, { undone: r.undone || null, character: slimChar(r.character) });
  });

  // ============================================================ dés
  tool('roll_dice', { hints: ADD,
    description: 'Roll dice on the Grimoire server and record the roll (e.g. "1d20+5", "2d6+3", "4d6kh3"). For a character check, give character_id and check (+ check_id) instead of expr: the server adds the right bonus from the sheet (skill, saving throw, ability check or initiative), exhaustion and Halfling Luck. Visibility: private (default), gm, or group to show it to the table.',
    input: {
      expr: z.string().min(1).max(80).optional().describe('Dice expression (not needed with check)'),
      check: z.enum(['skill', 'save', 'ability', 'initiative']).optional().describe('Character check computed from the sheet (needs character_id)'),
      check_id: z.string().max(40).optional().describe('Skill id (e.g. stealth, perception, sleight) or ability (str, dex, con, int, wis, cha)'),
      luck: z.boolean().optional().describe('Halfling Luck: reroll natural 1s on the d20 (default: from the sheet)'),
      crit: z.boolean().optional().describe('Critical hit: double the damage dice'),
      label: z.string().max(120).optional().describe('What the roll is for, e.g. "Stealth"'),
      visibility: z.enum(['private', 'gm', 'group']).default('private'),
      advantage: z.boolean().optional(),
      disadvantage: z.boolean().optional(),
      character_id: z.string().max(64).optional().describe('Your character making the roll'),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = a.character_id ? actorForCharacter(a.character_id, a.campaign) : actorIn(a.campaign);
    let expr = a.expr, label = a.label || '', luck = a.luck;
    if (a.character_id) {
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
    const r = await dice.roll(ctx, actor, { expr, label, visibility: a.visibility, characterId: a.character_id || null, adv: a.advantage, dis: a.disadvantage, luck: !!luck, crit: !!a.crit });
    const res = r.result || {};
    const total = res.total ?? res.value;
    const detail = typeof res.text === 'string' ? res.text : typeof res.detail === 'string' ? res.detail : F.json(res, 2000);
    return ok(`**${label || r.expr}**: ${r.expr}${total != null ? ` → **${total}**` : ''} (${F.visL(r.visibility)})\n${detail}`, { roll: r });
  });

  // ============================================================ table : combat et fil de la séance
  tool('get_combat', { hints: RO,
    description: 'Read the combat in progress: initiative order, round, whose turn it is, hit points and conditions you are allowed to see (hidden combatants and secret notes stay with the GM). Read-only: the combat is run in the app.',
    input: { campaign: campaignArg } },
  async ({ campaign }) => {
    const actor = actorIn(campaign);
    const cb = combatSvc.current(ctx, actor);
    if (!cb) return ok(t.noCombat, { combat: null });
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
      lines.push(`${c.id === cb.turnId ? '▶' : ' '} ${i + 1}. **${c.name}** — ${bits.join(' · ')}`);
    });
    const log = cb.log.slice(-8);
    if (log.length) lines.push('', `## ${t.combatLog}`, ...log.map((l) => `- ${l.q || l.text || l.code}`));
    lines.push('', `_${t.combatFoot}_`);
    const order = cb.order.map((c) => ({ id: c.id, name: c.name, init: c.init, kind: c.kind, hp: c.hp, hpState: c.hpState, conditions: c.conditions, current: c.id === cb.turnId, mine: c.ownerId === actor.userId }));
    return ok(lines.join('\n'), { combat: { id: cb.id, name: cb.name, round: cb.round, turnId: cb.turnId, order } });
  });

  tool('post_session_event', { hints: ADD,
    description: 'Post a short line to the shared log (feed) of the game session in progress (what the table sees live in the app): loot found, a kill, a quote, a clue, an NPC or place met, a rest… Visible to the group by default: only post what the user asked you to share.',
    input: {
      text: z.string().min(1).max(2000).describe('The line to post, e.g. "Found 12 gp and a left boot"'),
      kind: z.enum(['note', 'loot', 'kill', 'quote', 'clue', 'npc', 'place', 'death', 'level', 'rest', 'other']).default('note'),
      visibility: z.enum(['group', 'gm', 'private']).default('group'),
      session_id: z.string().max(64).optional().describe('Session entry id (default: the session in progress)'),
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
    description: `Search the SRD 5.2.1 rules reference (spells, monsters, magic items, equipment, conditions, rules glossary, classes, feats, species…) by English or French name. Kinds (French ids): ${srd.KINDS.map((k) => (SRD_KINDS_EN[k] && SRD_KINDS_EN[k] !== k ? `${k} = ${SRD_KINDS_EN[k]}` : k)).join(', ')}.`,
    input: { q: z.string().min(1).max(100), kind: z.enum(srd.KINDS).optional(), limit: z.number().int().min(1).max(50).default(10) } },
  async ({ q, kind, limit }) => {
    if (!srd.available(ctx)) return fail(t.srdMissing);
    const items = srd.search(ctx, q, { kind, limit });
    const text = [t.srdH2(q), '', ...(items.length ? items.map((h) => srdHitLine(h, lang)) : [t.noMatch]), '', `_${srd.ATTRIBUTION}_`].join('\n');
    return ok(text, { items, attribution: srd.ATTRIBUTION });
  });

  tool('srd_get', { hints: RO,
    description: 'Read the full text of one SRD 5.2.1 record (kind and id come from srd_lookup or search). Licensed CC-BY-4.0.',
    input: { kind: z.enum(srd.KINDS), id: z.string().min(1).max(120) } },
  async ({ kind, id }) => {
    if (!srd.available(ctx)) return fail(t.srdMissing);
    const rec = srd.get(ctx, kind, id);
    if (!rec) throw localError(404, 'not_found', t.srdNotFound);
    return ok(`${srdText(kind, rec, lang)}\n\n${srd.ATTRIBUTION}`, { kind, id, item: rec, attribution: srd.ATTRIBUTION });
  });

  // ============================================================ activité et récapitulatifs
  const activityLine = (a) => {
    const what = a.entryId ? `${F.typeL(a.entryType)} ${t.q(F.title(a.entryTitle))} (\`${a.entryId}\`)` : a.characterId ? `${t.characterL} ${a.characterName} (\`${a.characterId}\`)` : '';
    const det = a.detail?.q ? ` — ${detailText(a.detail.q, lang)}${a.detail.d ? `: ${a.detail.d}` : ''}` : '';
    return `- ${when(a.createdAt)} · ${a.actorName || '?'} ${t.verbs[a.verb] || a.verb} ${what}${det}`;
  };

  tool('recent_activity', { hints: RO,
    description: 'Recent activity in the campaign (entries created, published, edited, commented; character actions), limited to what you can see.',
    input: { limit: z.number().int().min(1).max(100).default(30), campaign: campaignArg } },
  async ({ limit, campaign }) => {
    const actor = actorIn(campaign);
    const items = listActivity(ctx, actor, { limit });
    return ok([t.activityH(items.length), '', ...(items.length ? items.map(activityLine) : [t.nothingYet])].join('\n'), { items });
  });

  tool('session_recap_context', { hints: RO,
    description: 'Gather what you can read about a game session (the session entry and the entries attached or linked to it; without arguments: the latest session if it is recent) or about a period (entries updated since a date, default 7 days): notes, quests, NPCs, places, loot, clues, plus activity and visible dice rolls. Read-only: use it to draft a session recap, then let the user decide where to save it.',
    input: {
      session_id: z.string().max(64).optional().describe('Id of a "session" entry'),
      since: z.string().max(40).optional().describe('ISO date; used when no session_id is given (default: 7 days ago)'),
      max_entries: z.number().int().min(1).max(100).default(30),
      campaign: campaignArg,
    } },
  async ({ session_id, since, max_entries, campaign }) => {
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
    if (session) out.push('', `## ${t.sessionEntryH}`, '', F.clip(session.body || t.empty, 6000));
    out.push('', `## ${t.entriesH(items.length)}`);
    for (const e of items) out.push('', `### ${F.title(e.title)} — ${F.typeL(e.type)}, ${F.visL(e.visibility)}, ${t.by(e.mine ? t.you : e.ownerName)}, ${t.updatedOn(when(e.updatedAt))} (\`${e.id}\`)`, F.clip(e.body || '', 2000));
    if (activity.length) out.push('', `## ${t.activityH2}`, ...activity.map(activityLine));
    if (rolls.length) out.push('', `## ${t.rollsH}`, ...rolls.map((r) => `- ${when(r.createdAt)} · ${r.userName}: ${r.label || r.expr} → ${r.result?.total ?? '?'} (${F.visL(r.visibility)})`));
    out.push('', t.recapFoot);
    // structuré : un index (le texte porte déjà le contenu)
    const slim = items.map((e) => ({ id: e.id, type: e.type, title: e.title, visibility: e.visibility, ownerName: e.ownerName, updatedAt: e.updatedAt }));
    return ok(out.join('\n'), { campaignId: actor.campaignId, since: sinceIso, sessionId: session?.id || null, entries: slim, activityCount: activity.length, rollCount: rolls.length });
  });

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
      'Rédige le résumé de notre dernière séance de jeu à partir du Grimoire de la Guilde.',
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
      'La séance vient de se terminer : aide-moi à mettre le Grimoire à jour.',
      `1. Lis mon personnage avec get_character${character_id ? ` (character_id="${character_id}")` : ' (trouve-le d’abord avec whoami)'}${campaign ? `, campaign="${campaign}"` : ''}, puis session_recap_context pour ce qui est déjà noté.`,
      '2. Pose-moi en UNE seule liste courte : présents, ce qui s’est passé, combats, butin et argent, PNJ, lieux, indices, mes PV et consommables restants.',
      '3. Montre-moi la liste exacte des changements de ma fiche (character_action : dégâts, soins, argent, objets, états, repos…) et ne les applique qu’après mon accord.',
      '4. Rédige un court résumé en anglais pour le groupe et une note privée avec les indices et les questions en suspens ; enregistre-les avec create_entry en privé et laisse-moi décider de ce que je publie. Ne publie jamais rien au groupe ni sur Slack toi-même.',
    ],
  };

  server.registerPrompt('session_recap', {
    title: TITLES.session_recap[lang],
    description: 'Draft a recap of the last game session from what you can read in the Grimoire.',
    argsSchema: {
      session_id: z.string().optional().describe('Id of the session entry (optional)'),
      campaign: z.string().optional().describe('Campaign id or name (optional)'),
      style: z.string().optional().describe('Tone or format wishes, e.g. "epic chronicle", "bullet points"'),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P.recap(a).join('\n') } }] }));

  server.registerPrompt('prepare_turn', {
    title: TITLES.prepare_turn[lang],
    description: 'Help prepare your next turn in combat or exploration, using your character sheet and the SRD rules.',
    argsSchema: {
      character_id: z.string().optional().describe('Your character id (optional: your first character)'),
      situation: z.string().optional().describe('What is happening right now'),
      campaign: z.string().optional().describe('Campaign id or name (optional)'),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P.turn(a).join('\n') } }] }));

  server.registerPrompt('end_of_session', {
    title: TITLES.end_of_session[lang],
    description: 'After a game session: collect what happened, update your character sheet with your agreement, and draft a recap and private notes.',
    argsSchema: {
      character_id: z.string().optional().describe('Your character id (optional: your first character)'),
      campaign: z.string().optional().describe('Campaign id or name (optional)'),
    },
  }, (a) => ({ messages: [{ role: 'user', content: { type: 'text', text: P.end(a).join('\n') } }] }));

  // serveur sans état : il ne peut jamais notifier un changement de liste, donc il ne l'annonce pas
  server.server.registerCapabilities({ tools: { listChanged: false }, prompts: { listChanged: false } });
  return server;
}
