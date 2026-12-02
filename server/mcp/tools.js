// Outils et prompts MCP du connecteur Claude.
// Règle : chaque outil appelle UNIQUEMENT les services, avec l'acteur du joueur du jeton (actorFor) — Claude ne voit jamais plus que lui.
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AppError, bad, notFound } from '../lib/errors.js';
import { actorFor } from '../lib/perms.js';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import * as campaigns from '../services/campaigns.js';
import * as searchSvc from '../services/search.js';
import * as srd from '../services/srd.js';
import * as dice from '../services/dice.js';
import { listActivity } from '../services/activity.js';

const VIS = ['private', 'gm', 'group', 'custom'];
const VIS_HELP = 'private = only you; gm = you and the campaign GMs; group = every campaign member; custom = you and the members listed in acl';
const RECAP_TYPES = ['session', 'note', 'quest', 'npc', 'place', 'faction', 'item', 'loot', 'event', 'clue', 'rumor', 'quote', 'handout', 'creature', 'theory', 'expedition', 'question'];
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const EDIT = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const INSTRUCTIONS = `Grimoire de la Guilde is the private web platform of a D&D 2024 (SRD 5.2.1) West Marches group: personal notes, a shared campaign wiki (NPCs, places, quests, loot…), the GM's lair, character sheets and dice.
You act as the signed-in player and can never see or do more than they can: other players' private notes and GM-only material stay invisible.
- Players write in French: answer and write entries in French unless asked otherwise.
- New entries are private by default. Publishing (publish_entry to "group", "gm" or "custom") reveals content to other people: ask the user before doing it.
- IDs are 12-character strings: pass them back exactly. The optional "campaign" parameter (id or name) only matters when the user belongs to several campaigns.
- Entry bodies are Markdown; mention another entry with entry:<id> to link it.
- SRD 5.2.1 content is licensed CC-BY-4.0: keep the attribution when you quote it at length.`;

// ---------------------------------------------------------------- mise en forme

const when = (iso) => (iso ? `${String(iso).slice(0, 16).replace('T', ' ')} UTC` : '');
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}\n… (truncated, ${t.length - n} more characters)` : t; };
const json = (o, n = 20000) => clip(JSON.stringify(o, null, 1), n);
const ok = (text, structuredContent) => ({ content: [{ type: 'text', text }], ...(structuredContent ? { structuredContent } : {}) });
const fail = (text) => ({ isError: true, content: [{ type: 'text', text }] });
const tagsOf = (e) => (Array.isArray(e.data?.tags) ? e.data.tags : []);

function entryLine(e) {
  const bits = [e.type, e.visibility + (e.collab ? ' (shared wiki page)' : ''), `by ${e.mine ? 'you' : e.ownerName}`, `updated ${when(e.updatedAt)}`];
  if (e.data?.status) bits.push(`status: ${e.data.status}`);
  if (tagsOf(e).length) bits.push(`tags: ${tagsOf(e).join(', ')}`);
  if (e.deletedAt) bits.push('IN TRASH');
  let s = `- **${e.title || '(untitled)'}** — ${bits.join(' · ')} — id \`${e.id}\``;
  const ex = (e.excerpt ?? '').replace(/\s+/g, ' ').trim();
  if (ex) s += `\n  ${ex}`;
  return s;
}
function entryFull(e, { maxBody = 60000 } = {}) {
  const out = [`# ${e.title || '(untitled)'}`, '',
    `- Type: ${e.type} · Visibility: ${e.visibility}${e.collab ? ' (shared wiki page: members can edit)' : ''} · Author: ${e.mine ? 'you' : e.ownerName}`,
    `- Id: \`${e.id}\` · Version: ${e.version} · Created: ${when(e.createdAt)} · Updated: ${when(e.updatedAt)}${e.revealedAt ? ` · Revealed: ${when(e.revealedAt)}` : ''}`,
    `- You can edit it: ${e.canWrite ? 'yes' : 'no'}`];
  if (e.acl?.length) out.push(`- Shared with (user ids): ${e.acl.join(', ')}`);
  if (tagsOf(e).length) out.push(`- Tags: ${tagsOf(e).join(', ')}`);
  const data = { ...(e.data || {}) }; delete data.tags;
  if (Object.keys(data).length) out.push('- Data:', '```json', json(data, 8000), '```');
  if (e.parentId) out.push(`- Parent: \`${e.parentId}\``);
  if (e.sessionId) out.push(`- Session: \`${e.sessionId}\``);
  if (e.characterId) out.push(`- Character: \`${e.characterId}\``);
  out.push('', '## Content', '', clip(e.body || '(empty)', maxBody));
  const refs = (title, list) => { if (list?.length) out.push('', `## ${title}`, ...list.map((x) => `- ${x.title || '(untitled)'} (${x.type}) — id \`${x.id}\``)); };
  refs('Links', e.links); refs('Backlinks', e.backlinks); refs('Children', e.children);
  if (e.comments?.length) out.push('', '## Comments', ...e.comments.map((c) => `- ${c.authorName} (${when(c.createdAt)}): ${c.body}`));
  if (e.votes && (e.votes.up || e.votes.down)) out.push('', `Votes: +${e.votes.up} / -${e.votes.down}`);
  return out.join('\n');
}
/** Actions du moteur de règles, qu'il les expose en tableau [{name, fr, en, args}] ou en objet { nom: {…} }. */
function actionList(R) {
  const A = R?.ACTIONS;
  if (!A) return [];
  const pick = (name, v) => ({ name, ...(v && typeof v === 'object' ? Object.fromEntries(['fr', 'en', 'args', 'description'].filter((k) => typeof v[k] === 'string').map((k) => [k, v[k]])) : {}) });
  return Array.isArray(A) ? A.filter((a) => a?.name).map((a) => pick(a.name, a)) : Object.entries(A).map(([k, v]) => pick(k, v));
}
function classText(c) { return (c.classes || []).map((x) => `${x.id}${x.subclass ? ` (${x.subclass})` : ''} ${x.level ?? ''}`.trim()).join(' / '); }
function charLine(c) {
  const bits = [c.mine ? 'your character' : `player: ${c.ownerName}`, c.status];
  if (c.access !== 'name') {
    if (c.species) bits.push(c.species);
    if (classText(c)) bits.push(classText(c));
    if (c.level) bits.push(`level ${c.level}`);
    if (c.hpState) bits.push(`health: ${c.hpState}`);
    if (c.conditions?.length) bits.push(`conditions: ${c.conditions.join(', ')}`);
  }
  return `- **${c.name}** — ${bits.join(' · ')} — id \`${c.id}\` (you see: ${c.access})`;
}
function charFull(c) {
  const out = [`# ${c.name}`, '', charLine(c).replace(/^- /, '- ')];
  if (c.access === 'name') out.push('', 'Its player shares only the name of this character with you.');
  else if (c.access === 'status') out.push('', 'Its player shares only a status summary with you (no full sheet).');
  if (c.sheet) {
    const s = c.sheet;
    const hp = s.hp ? `${s.hp.current ?? '?'} / ${s.hp.max ?? '?'}${s.hp.temp ? ` (+${s.hp.temp} temp)` : ''}` : null;
    if (hp) out.push(`- HP: ${hp}`);
    if (s.ac != null) out.push(`- AC: ${typeof s.ac === 'object' ? json(s.ac, 500) : s.ac}`);
    out.push('', `Sheet version ${c.version}. Full sheet (JSON):`, '```json', json(s, 30000), '```');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- serveur par requête

/** Serveur MCP lié à un utilisateur (une instance par requête HTTP, mode sans état). */
export function buildServer(ctx, user) {
  const server = new McpServer({ name: 'grimoire-de-la-guilde', title: 'Grimoire de la Guilde', version: ctx.version || '0.0.0' }, { instructions: INSTRUCTIONS });

  // --- campagne et acteur ---
  const myCampaigns = () => campaigns.listCampaigns(ctx, user);
  function actorIn(campaign) {
    const list = myCampaigns();
    if (!list.length) throw new AppError(404, 'no_campaign', 'You are not a member of any campaign yet. Ask your GM for an invitation link.');
    let c = null;
    if (!campaign) c = list[0];
    else {
      const q = String(campaign).trim().toLowerCase();
      c = list.find((x) => x.id === campaign) || list.find((x) => x.name.toLowerCase() === q);
      if (!c) { const m = list.filter((x) => x.name.toLowerCase().includes(q)); if (m.length === 1) c = m[0]; }
    }
    if (!c) throw new AppError(404, 'not_found', `Campaign not found. Your campaigns: ${list.map((x) => `${x.name} (id ${x.id})`).join(', ')}.`);
    return actorFor(ctx, user, c.id);
  }
  /** Acteur pour un objet identifié (entrée ou personnage) : même erreur qu'il soit absent, ailleurs ou illisible. */
  function actorForObject(table, id, campaign, message) {
    const row = typeof id === 'string' ? ctx.db.prepare(`SELECT campaign_id FROM ${table} WHERE id = ?`).get(id) : null;
    if (!row) throw notFound(message);
    if (campaign) { const a = actorIn(campaign); if (a.campaignId !== row.campaign_id) throw notFound(message); return a; }
    try { return actorFor(ctx, user, row.campaign_id); } catch { throw notFound(message); }
  }
  const actorForEntry = (id, campaign) => actorForObject('entries', id, campaign, 'Élément introuvable.');
  const actorForCharacter = (id, campaign) => actorForObject('characters', id, campaign, 'Personnage introuvable.');
  function memberIds(actor, names) {
    if (!names?.length) return [];
    const members = campaigns.listMembers(ctx, actor.campaignId);
    const ids = [], unknown = [];
    for (const n of names) {
      const q = String(n).trim().toLowerCase();
      const m = members.find((x) => x.id === n) || members.find((x) => x.username.toLowerCase() === q) || members.find((x) => x.displayName.toLowerCase() === q);
      if (m) ids.push(m.id); else unknown.push(n);
    }
    if (unknown.length) throw bad(`Unknown member(s): ${unknown.join(', ')}. Members: ${members.map((m) => `${m.displayName} (${m.username})`).join(', ')}.`);
    return ids;
  }

  // --- enregistrement avec gestion d'erreur homogène ---
  function tool(name, { title, description, input = {}, hints }, fn) {
    server.registerTool(name, { title, description, inputSchema: input, annotations: { title, ...hints } }, async (args) => {
      try { return await fn(args || {}); } catch (e) {
        if (e instanceof AppError) {
          const cur = e.extra?.current?.version != null ? ` Current version: ${e.extra.current.version}.` : '';
          return fail(`Error (${e.code}): ${e.message}${cur}`);
        }
        if (e?.code === 'ERR_MODULE_NOT_FOUND') return fail('The rules engine is not available on this server yet.');
        ctx.log.error(`MCP ${name}`, e?.stack || e);
        return fail('Internal error in the Grimoire. Try again later.');
      }
    });
  }
  const campaignArg = z.string().max(120).optional().describe('Campaign id or name. Optional: defaults to your only (or first) campaign.');
  const idArg = (what) => z.string().min(1).max(64).describe(`${what} id (12 characters)`);

  // ============================================================ compte et campagnes
  tool('whoami', { title: 'Qui suis-je ?', hints: RO,
    description: 'Show the signed-in Grimoire user, their campaigns with their role (gm, player, guest) and their own characters. Call this first to know the context.' },
  async () => {
    const camps = myCampaigns().map((c) => {
      const actor = actorFor(ctx, user, c.id);
      return { id: c.id, name: c.name, role: c.role, members: c.members, characters: characters.list(ctx, actor, { owner: 'me' }).map((x) => ({ id: x.id, name: x.name, status: x.status, level: x.level ?? null })) };
    });
    const lines = [`# ${user.displayName} (${user.username})`, '', camps.length ? '## Campaigns' : 'Not a member of any campaign yet.'];
    for (const c of camps) {
      lines.push(`- **${c.name}** — role: ${c.role} · ${c.members} members — id \`${c.id}\``);
      for (const ch of c.characters) lines.push(`  - Character: ${ch.name} (${ch.status}${ch.level ? `, level ${ch.level}` : ''}) — id \`${ch.id}\``);
    }
    if (camps.length > 1) lines.push('', `Default campaign when none is given: ${camps[0].name}.`);
    return ok(lines.join('\n'), { user: { id: user.id, username: user.username, displayName: user.displayName }, campaigns: camps });
  });

  tool('list_campaigns', { title: 'Mes campagnes', hints: RO,
    description: 'List the campaigns you belong to, with your role and the members (display name, username, role).' },
  async () => {
    const items = myCampaigns().map((c) => {
      const full = campaigns.getCampaign(ctx, user, c.id);
      return { id: c.id, name: c.name, role: c.role, createdAt: c.createdAt, members: full.members.map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, role: m.role })) };
    });
    const text = items.length ? items.map((c) => `## ${c.name}\n- Id: \`${c.id}\` · Your role: ${c.role}\n- Members: ${c.members.map((m) => `${m.displayName} (${m.username}, ${m.role})`).join(', ')}`).join('\n\n') : 'You are not a member of any campaign yet.';
    return ok(text, { items });
  });

  // ============================================================ recherche et lecture
  tool('search', { title: 'Rechercher dans le Grimoire', hints: RO,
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
    const lines = [`# Search: ${q}`, '', `## Entries (${r.entries.length})`, ...(r.entries.length ? r.entries.map(entryLine) : ['No readable entry matches.'])];
    if (r.characters.length) lines.push('', '## Characters', ...r.characters.map(charLine));
    if (srdHits.length) lines.push('', '## SRD 5.2.1 (use srd_get with kind and id)', ...srdHits.map((h) => `- ${h.en}${h.fr ? ` / ${h.fr}` : ''} — ${h.sub || h.kind} — kind \`${h.kind}\`, id \`${h.id}\``));
    return ok(lines.join('\n'), { entries: r.entries, characters: r.characters, srd: srdHits });
  });

  tool('list_entries', { title: 'Lister les entrées', hints: RO,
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
      cursor: z.string().max(40).optional().describe('Value of "next" from a previous call'),
      campaign: campaignArg,
    } },
  async ({ type, owner, tag, status, visibility, q, parent_id, limit, cursor, campaign }) => {
    const actor = actorIn(campaign);
    const r = entries.list(ctx, actor, { type, owner, tag, status, visibility, q, parent: parent_id, limit, cursor, full: false });
    const text = [`# Entries (${r.items.length})`, '', ...(r.items.length ? r.items.map(entryLine) : ['Nothing found.']), ...(r.next ? ['', `More results: call again with cursor "${r.next}".`] : [])].join('\n');
    return ok(text, { items: r.items, next: r.next });
  });

  tool('get_entry', { title: 'Lire une entrée', hints: RO,
    description: 'Read one entry in full: Markdown body, data, tags, links, backlinks, children and comments. Returns "not found" for anything you are not allowed to read.',
    input: { id: idArg('Entry'), campaign: campaignArg } },
  async ({ id, campaign }) => {
    const actor = actorForEntry(id, campaign);
    const e = entries.get(ctx, actor, id);
    return ok(entryFull(e), { entry: e });
  });

  // ============================================================ écriture d'entrées
  tool('create_entry', { title: 'Créer une entrée', hints: ADD,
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
    if (a.tags) data.tags = [...new Set(a.tags.map((t) => t.trim()).filter(Boolean))];
    const e = entries.create(ctx, actor, { type: a.type, title: a.title, body: a.body ?? '', visibility: a.visibility, acl: a.visibility === 'custom' ? memberIds(actor, a.acl) : undefined,
      data, parentId: a.parent_id, sessionId: a.session_id, characterId: a.character_id });
    return ok(`Created ${e.type} "${e.title}" (${e.visibility}) — id \`${e.id}\`, version ${e.version}.`, { entry: e });
  });

  tool('update_entry', { title: 'Modifier une entrée', hints: EDIT,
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
      if (patch.tags) input.data.tags = [...new Set(patch.tags.map((t) => t.trim()).filter(Boolean))];
      if (patch.status !== undefined) input.data.status = patch.status;
    }
    if (patch.pinned !== undefined) input.pinned = patch.pinned;
    if (!Object.keys(input).length) throw bad('Nothing to change: give at least one field in patch.');
    // lecture-modification-écriture : on verrouille sur la version lue si l'appelant n'en donne pas
    const merged = patch.append || input.data;
    const e = entries.update(ctx, actor, id, input, { ifVersion: if_version ?? (merged ? cur.version : undefined) });
    return ok(`Updated "${e.title}" — id \`${e.id}\`, now version ${e.version}.`, { entry: e });
  });

  tool('publish_entry', { title: 'Publier / partager une entrée', hints: { ...EDIT, idempotentHint: true },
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
    return ok(`"${e.title}" is now ${e.visibility}${e.collab ? ' (shared wiki page)' : ''} — id \`${e.id}\`.`, { entry: e });
  });

  tool('add_comment', { title: 'Commenter une entrée', hints: ADD,
    description: 'Add a comment in your name under an entry you can read (guests cannot comment).',
    input: { entry_id: idArg('Entry'), body: z.string().min(1).max(5000), campaign: campaignArg } },
  async ({ entry_id, body, campaign }) => {
    const actor = actorForEntry(entry_id, campaign);
    const c = entries.addComment(ctx, actor, entry_id, body);
    return ok(`Comment added (id \`${c.id}\`).`, { comment: c });
  });

  tool('delete_entry', { title: 'Mettre une entrée à la corbeille', hints: { ...EDIT, idempotentHint: true },
    description: 'Move an entry to the trash (its author can restore it from the Grimoire). Only the author can delete; a GM can hide a group entry. Confirm with the user first.',
    input: { id: idArg('Entry'), campaign: campaignArg } },
  async ({ id, campaign }) => {
    const actor = actorForEntry(id, campaign);
    entries.remove(ctx, actor, id);
    return ok(`Entry \`${id}\` moved to the trash. Its author can restore it from the Grimoire trash.`, { ok: true, id });
  });

  // ============================================================ personnages
  tool('list_characters', { title: 'Lister les personnages', hints: RO,
    description: 'List the characters of the campaign as their players share them with you (full sheet, status summary or name only).',
    input: { owner: z.enum(['me']).optional(), status: z.enum(['active', 'retired', 'dead']).optional(), campaign: campaignArg } },
  async ({ owner, status, campaign }) => {
    const actor = actorIn(campaign);
    const items = characters.list(ctx, actor, { owner, status });
    return ok([`# Characters (${items.length})`, '', ...(items.length ? items.map(charLine) : ['No character yet.'])].join('\n'), { items });
  });

  tool('get_character', { title: 'Voir un personnage', hints: RO,
    description: 'Read a character: the full sheet if it is yours (or shared in full with you), otherwise the summary its player shares.',
    input: { character_id: idArg('Character'), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const c = characters.get(ctx, actor, character_id);
    return ok(charFull(c), { character: c });
  });

  const actionNames = actionList(characters.rulesSync()).map((a) => a.name);
  tool('list_character_actions', { title: 'Actions de jeu disponibles', hints: RO,
    description: 'List the game actions the rules engine can apply to a character with character_action, with whatever argument help the engine provides.' },
  async () => {
    const items = actionList(await characters.loadRules());
    const line = (a) => `- \`${a.name}\`${a.en || a.fr ? ` — ${a.en || a.fr}${a.en && a.fr ? ` (${a.fr})` : ''}` : ''}${a.args ? ` — args: ${a.args}` : ''}`;
    return ok([`# Character actions (${items.length})`, '', ...items.map(line), '', 'Pass the arguments as an object in character_action.args ("?" = optional).'].join('\n'), { items });
  });

  tool('character_action', { title: 'Action de jeu sur mon personnage', hints: EDIT,
    description: `Apply a game action to one of YOUR characters through the D&D 2024 rules engine (damage, healing, rests, spell slots, conditions, resources…). The server computes the result and keeps a revision (undo_character reverts it). ${actionNames.length ? `Actions: ${actionNames.slice(0, 80).join(', ')}.` : 'Call list_character_actions for the available actions.'}`,
    input: {
      character_id: idArg('Character'),
      action: z.string().min(1).max(60).describe('Action name (see list_character_actions)'),
      args: z.record(z.string(), z.unknown()).optional().describe('Action arguments, e.g. {"amount": 7}'),
      campaign: campaignArg,
    } },
  async ({ character_id, action, args, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const r = await characters.applyAction(ctx, actor, character_id, action, args || {});
    const lines = [`**${r.q || action}**${r.d ? ` — ${r.d}` : ''}`, ...(r.msgs || []).map((m) => `- ${typeof m === 'string' ? m : m?.m ? `${m.t && m.t !== 'info' ? `[${m.t}] ` : ''}${m.m}` : JSON.stringify(m)}`), '', charLine(r.character)];
    return ok(lines.join('\n'), { result: { q: r.q, d: r.d, msgs: r.msgs }, character: r.character });
  });

  tool('undo_character', { title: 'Annuler la dernière modification', hints: EDIT,
    description: 'Undo the last change made to one of YOUR character sheets (restores the previous revision).',
    input: { character_id: idArg('Character'), campaign: campaignArg } },
  async ({ character_id, campaign }) => {
    const actor = actorForCharacter(character_id, campaign);
    const r = characters.undo(ctx, actor, character_id);
    return ok(`Undone: ${r.undone || 'last change'}.\n\n${charLine(r.character)}`, { undone: r.undone || null, character: r.character });
  });

  // ============================================================ dés
  tool('roll_dice', { title: 'Lancer des dés', hints: ADD,
    description: 'Roll dice on the Grimoire server and record the roll (e.g. "1d20+5", "2d6+3", "4d6kh3"). Visibility: private (default), gm, or group to show it to the table.',
    input: {
      expr: z.string().min(1).max(80).describe('Dice expression'),
      label: z.string().max(120).optional().describe('What the roll is for, e.g. "Stealth"'),
      visibility: z.enum(['private', 'gm', 'group']).default('private'),
      advantage: z.boolean().optional(),
      disadvantage: z.boolean().optional(),
      character_id: z.string().max(64).optional().describe('Your character making the roll'),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = a.character_id ? actorForCharacter(a.character_id, a.campaign) : actorIn(a.campaign);
    if (a.character_id) { const c = characters.get(ctx, actor, a.character_id); if (!c.mine) throw bad('You can only roll for your own characters.'); }
    const r = await dice.roll(ctx, actor, { expr: a.expr, label: a.label || '', visibility: a.visibility, characterId: a.character_id || null, adv: a.advantage, dis: a.disadvantage });
    const res = r.result || {};
    const total = res.total ?? res.value;
    const detail = typeof res.text === 'string' ? res.text : typeof res.detail === 'string' ? res.detail : json(res, 2000);
    return ok(`**${a.label || r.expr}**: ${r.expr}${total != null ? ` → **${total}**` : ''} (${r.visibility})\n${detail}`, { roll: r });
  });

  // ============================================================ référence SRD
  tool('srd_lookup', { title: 'Chercher dans le SRD', hints: RO,
    description: `Search the SRD 5.2.1 rules reference (spells, monsters, magic items, equipment, conditions, rules glossary, classes, feats, species…) by English or French name. Kinds: ${srd.KINDS.join(', ')}.`,
    input: { q: z.string().min(1).max(100), kind: z.enum(srd.KINDS).optional(), limit: z.number().int().min(1).max(50).default(10) } },
  async ({ q, kind, limit }) => {
    if (!srd.available(ctx)) return fail('The SRD reference data is not installed on this server.');
    const items = srd.search(ctx, q, { kind, limit });
    const text = [`# SRD 5.2.1: ${q}`, '', ...(items.length ? items.map((h) => `- ${h.en}${h.fr ? ` / ${h.fr}` : ''} — ${h.sub || h.kind} — kind \`${h.kind}\`, id \`${h.id}\``) : ['No match.']), '', `_${srd.ATTRIBUTION}_`].join('\n');
    return ok(text, { items, attribution: srd.ATTRIBUTION });
  });

  tool('srd_get', { title: 'Lire une fiche SRD', hints: RO,
    description: 'Read the full text of one SRD 5.2.1 record (kind and id come from srd_lookup or search). Licensed CC-BY-4.0.',
    input: { kind: z.enum(srd.KINDS), id: z.string().min(1).max(120) } },
  async ({ kind, id }) => {
    if (!srd.available(ctx)) return fail('The SRD reference data is not installed on this server.');
    const rec = srd.get(ctx, kind, id);
    if (!rec) throw notFound('Fiche SRD introuvable.');
    return ok(`${srd.toText(kind, rec)}\n\n${srd.ATTRIBUTION}`, { kind, id, item: rec, attribution: srd.ATTRIBUTION });
  });

  // ============================================================ activité et récapitulatifs
  tool('recent_activity', { title: 'Activité récente', hints: RO,
    description: 'Recent activity in the campaign (entries created, published, edited, commented; character actions), limited to what you can see.',
    input: { limit: z.number().int().min(1).max(100).default(30), campaign: campaignArg } },
  async ({ limit, campaign }) => {
    const actor = actorIn(campaign);
    const items = listActivity(ctx, actor, { limit });
    const line = (a) => {
      const what = a.entryId ? `${a.entryType} "${a.entryTitle}" (\`${a.entryId}\`)` : a.characterId ? `character ${a.characterName} (\`${a.characterId}\`)` : '';
      const det = a.detail?.q ? ` — ${a.detail.q}${a.detail.d ? `: ${a.detail.d}` : ''}` : '';
      return `- ${when(a.createdAt)} · ${a.actorName || '?'} ${a.verb} ${what}${det}`;
    };
    return ok([`# Recent activity (${items.length})`, '', ...(items.length ? items.map(line) : ['Nothing yet.'])].join('\n'), { items });
  });

  tool('session_recap_context', { title: 'Matière pour un résumé de session', hints: RO,
    description: 'Gather what you can read about a game session (the session entry and the entries attached or linked to it) or about a period (entries updated since a date, default 7 days): notes, quests, NPCs, places, loot, clues, plus activity and visible dice rolls. Read-only: use it to draft a session recap, then let the user decide where to save it.',
    input: {
      session_id: z.string().max(64).optional().describe('Id of a "session" entry'),
      since: z.string().max(40).optional().describe('ISO date; used when no session_id is given (default: 7 days ago)'),
      max_entries: z.number().int().min(1).max(100).default(30),
      campaign: campaignArg,
    } },
  async ({ session_id, since, max_entries, campaign }) => {
    const actor = session_id ? actorForEntry(session_id, campaign) : actorIn(campaign);
    let session = null, sinceIso, items;
    if (session_id) {
      session = entries.get(ctx, actor, session_id);
      if (session.type !== 'session') throw bad('This entry is not a session (expected type "session").');
      items = entries.list(ctx, actor, { session: session_id, withChildren: true, full: true, limit: max_entries }).items;
      const seen = new Set([session.id, ...items.map((x) => x.id)]);
      for (const l of [...session.links, ...session.backlinks]) {
        if (seen.has(l.id) || items.length >= max_entries) continue;
        try { items.push(entries.get(ctx, actor, l.id, { withContext: false })); seen.add(l.id); } catch { /* illisible : ignoré */ }
      }
      sinceIso = session.createdAt;
    } else {
      if (since) { const d = Date.parse(since); if (Number.isNaN(d)) throw bad('Invalid "since" date (use ISO 8601, e.g. 2026-11-28).'); sinceIso = new Date(d).toISOString(); } else sinceIso = new Date(Date.now() - 7 * 86400_000).toISOString();
      items = entries.list(ctx, actor, { type: RECAP_TYPES.join(','), since: sinceIso, withChildren: true, full: true, limit: max_entries }).items;
    }
    const lastSession = session_id ? null : entries.list(ctx, actor, { type: 'session', sort: 'created', limit: 1 }).items[0] || null;
    const activity = listActivity(ctx, actor, { limit: 100 }).filter((a) => a.createdAt >= sinceIso).slice(0, 60);
    const rolls = dice.recent(ctx, actor, { limit: 50 }).filter((r) => r.createdAt >= sinceIso).slice(0, 30);
    const camp = myCampaigns().find((c) => c.id === actor.campaignId);
    const out = [`# Session recap material — ${camp?.name || ''}`, '',
      session ? `Session: **${session.title}** (\`${session.id}\`), created ${when(session.createdAt)}.` : `Window: since ${when(sinceIso)}.${lastSession ? ` Latest session entry: "${lastSession.title}" (\`${lastSession.id}\`) — call again with session_id to focus on it.` : ''}`,
      `Visibility tells who may read each item (${VIS_HELP}). If the recap is meant for the group, do not reveal private, gm or custom content without the user's agreement.`];
    if (session) out.push('', '## Session entry', '', clip(session.body || '(empty)', 6000));
    out.push('', `## Entries (${items.length})`);
    for (const e of items) out.push('', `### ${e.title || '(untitled)'} — ${e.type}, ${e.visibility}, by ${e.mine ? 'you' : e.ownerName}, updated ${when(e.updatedAt)} (\`${e.id}\`)`, clip(e.body || '', 2000));
    if (activity.length) out.push('', '## Activity', ...activity.map((a) => `- ${when(a.createdAt)} · ${a.actorName || '?'} ${a.verb}${a.entryTitle ? ` "${a.entryTitle}"` : ''}${a.characterName ? ` ${a.characterName}` : ''}${a.detail?.q ? ` — ${a.detail.q}` : ''}`));
    if (rolls.length) out.push('', '## Dice rolls', ...rolls.map((r) => `- ${when(r.createdAt)} · ${r.userName}: ${r.label || r.expr} → ${r.result?.total ?? '?'} (${r.visibility})`));
    out.push('', 'Write the recap only from this material; say so when something is unclear rather than inventing it.');
    const slim = items.map((e) => ({ ...e, body: clip(e.body || '', 2000) }));
    return ok(out.join('\n'), { campaignId: actor.campaignId, since: sinceIso, session, entries: slim, activity, rolls });
  });

  // ============================================================ prompts
  server.registerPrompt('session_recap', {
    title: 'Résumé de session',
    description: 'Draft a recap of the last game session from what you can read in the Grimoire.',
    argsSchema: {
      session_id: z.string().optional().describe('Id of the session entry (optional)'),
      campaign: z.string().optional().describe('Campaign id or name (optional)'),
      style: z.string().optional().describe('Tone or format wishes, e.g. "chronique épique", "liste à puces"'),
    },
  }, ({ session_id, campaign, style }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: [
      'Rédige le résumé de notre dernière séance de jeu à partir du Grimoire de la Guilde.',
      `1. Appelle l'outil session_recap_context${session_id ? ` avec session_id="${session_id}"` : ''}${campaign ? ` et campaign="${campaign}"` : ''} pour rassembler la matière.`,
      '2. Écris en français un résumé vivant mais fidèle : événements dans l’ordre, PNJ rencontrés, lieux, quêtes ouvertes ou terminées, butin, questions en suspens.',
      '3. N’invente rien. Signale ce qui est incertain. Ne révèle pas le contenu des entrées privées, « gm » ou « custom » dans un texte destiné au groupe sans me le demander.',
      `4. Propose ensuite de l’enregistrer avec create_entry (type "session" ou "note", visibilité private) ; ne publie rien sans mon accord.${style ? `\nStyle souhaité : ${style}.` : ''}`,
    ].join('\n') } }],
  }));

  server.registerPrompt('prepare_turn', {
    title: 'Préparer mon tour',
    description: 'Help prepare your next turn in combat or exploration, using your character sheet and the SRD rules.',
    argsSchema: {
      character_id: z.string().optional().describe('Your character id (optional: your first character)'),
      situation: z.string().optional().describe('What is happening right now'),
      campaign: z.string().optional().describe('Campaign id or name (optional)'),
    },
  }, ({ character_id, situation, campaign }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: [
      'Aide-moi à préparer mon prochain tour.',
      `1. Lis mon personnage avec get_character${character_id ? ` (character_id="${character_id}")` : ' (trouve-le d’abord avec whoami)'}${campaign ? `, campaign="${campaign}"` : ''}.`,
      '2. Regarde recent_activity pour le contexte récent si utile.',
      situation ? `3. Situation actuelle : ${situation}` : '3. Demande-moi la situation si elle n’est pas claire.',
      '4. Propose 2 ou 3 options concrètes (action, action bonus, déplacement, réaction) avec les règles utiles (srd_lookup / srd_get) et les jets à faire.',
      '5. N’applique aucune action à ma fiche (character_action) et ne lance aucun dé sans me le demander.',
    ].join('\n') } }],
  }));

  return server;
}
