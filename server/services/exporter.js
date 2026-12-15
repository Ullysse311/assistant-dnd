// Exports : sauvegarde JSON de mes données, carnet Markdown compatible Obsidian (zip), livre de campagne (données), agenda ICS
import { zip } from '../lib/zip.js';
import { now } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { entryReadableSql, sqlParams, GM_ONLY_TYPES } from '../lib/perms.js';
import { list as listChars } from './characters.js';
import { listComments } from './entries.js';
import { projectEntryData } from './cartes.js';
import { assertModule, offTypesSql } from '../lib/modules.js';
import { forBook as chronicleForBook } from './chronicle.js'; // 2.8 (J7)
import { pollView } from './pollview.js'; // 2.10 (revue) : un sondage du fil arrive avec sa question, ses réponses et son résultat

export const FOLDERS_FR = { note: 'Carnet', npc: 'PNJ', place: 'Lieux', faction: 'Factions', item: 'Objets', quest: 'Quêtes', clue: 'Indices', creature: 'Bestiaire', session: 'Sessions', event: 'Sessions/Fil', rumor: 'Rumeurs', quote: 'Citations', handout: 'Documents', loot: 'Butin', collection: 'Collections', collection_item: 'Collections/Éléments', map: 'Cartes', pin: 'Cartes/Repères', expedition: 'Expéditions', question: 'Questions au MJ', relation: 'Relations', stash: 'Inventaire de groupe', theory: 'Théories', calendar: 'Calendrier', debt: 'Dettes', achievement: 'Succès', encounter: 'Rencontres', reminder: 'Rappels', counter: 'Compteurs', clock: 'Horloges', downtime: 'Intermèdes', trap: 'Pièges maison', plan: 'Plans de session', table: 'Tables aléatoires', list: 'Listes de règles', shop: 'Boutiques', poll: 'Sondages', ambiance: 'Ambiances', follower: 'Suivants' };

export const FOLDERS_EN = { note: 'Notebook', npc: 'NPCs', place: 'Places', faction: 'Factions', item: 'Items', quest: 'Quests', clue: 'Clues', creature: 'Bestiary', session: 'Sessions', event: 'Sessions/Feed', rumor: 'Rumours', quote: 'Quotes', handout: 'Handouts', loot: 'Loot', collection: 'Collections', collection_item: 'Collections/Items', map: 'Maps', pin: 'Maps/Pins', expedition: 'Expeditions', question: 'Questions for the GM', relation: 'Relations', stash: 'Party stash', theory: 'Theories', calendar: 'Calendar', debt: 'Debts', achievement: 'Achievements', encounter: 'Encounters', reminder: 'Reminders', counter: 'Counters', clock: 'Clocks', downtime: 'Downtime', trap: 'Homebrew traps', plan: 'Session plans', table: 'Random tables', list: 'Rules lists', shop: 'Shops', poll: 'Polls', ambiance: 'Ambiences', follower: 'Followers' };
const isEn = (actor) => actor.user?.lang === 'en';

function rows(ctx, actor, scope) {
  // Revue serveur (2.10) : « mes données » suit la même règle des plans de séance que la lecture (un ancien MJ redevenu
  // joueur ne les exporte plus, cf. entryReadableSql)
  // Revue serveur (2.10) : la portée « readable » écarte aussi les entrées des modules éteints, comme les listes et la
  // recherche ; « mine » reste la sauvegarde complète de mes entrées (comme « Tes données »)
  const where = scope === 'readable' ? `${entryReadableSql('e')}${offTypesSql(ctx, actor.campaignId)}` : `e.owner_id = @uid AND e.deleted_at IS NULL AND (e.type NOT IN (${GM_ONLY_TYPES.map((t) => `'${t}'`).join(', ')}) OR @isgm = 1 OR @expgm <> '[]')`;
  return ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name FROM entries e JOIN users u ON u.id = e.owner_id WHERE e.campaign_id = @cid AND ${where} ORDER BY e.created_at`).all({ cid: actor.campaignId, ...sqlParams(actor) });
}

export function jsonBackup(ctx, actor, { scope = 'mine' } = {}) {
  const camp = ctx.db.prepare('SELECT id, name FROM campaigns WHERE id = ?').get(actor.campaignId);
  const list = rows(ctx, actor, scope);
  const ids = new Set(list.map((e) => e.id));
  return {
    app: 'Grimoire de la Guilde', v: 1, date: new Date().toISOString(), scope,
    user: { id: actor.userId, username: actor.user.username, displayName: actor.user.displayName },
    campaign: camp,
    characters: listChars(ctx, actor, { owner: 'me', avecHors: true }),
    entries: list.map((e) => ({ id: e.id, type: e.type, title: e.title, body: e.body, data: projectEntryData(actor, e, parseJson(e.data), ctx), visibility: e.visibility, collab: !!e.collab, parentId: e.parent_id, sessionId: e.session_id, characterId: e.character_id, ownerName: e.owner_name, mine: e.owner_id === actor.userId, createdAt: e.created_at, updatedAt: e.updated_at, comments: listComments(ctx, actor, e.id).map(({ authorName, body, createdAt }) => ({ authorName, body, createdAt })) })),
    links: ctx.db.prepare(`SELECT l.from_id AS fromId, l.to_id AS toId, l.kind FROM entry_links l JOIN entries a ON a.id = l.from_id JOIN entries b ON b.id = l.to_id WHERE a.campaign_id = ?`).all(actor.campaignId).filter((l) => ids.has(l.fromId) && ids.has(l.toId)),
  };
}

const safe = (s) => String(s || 'Sans titre').replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sans titre';
const yaml = (v) => (typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map((x) => JSON.stringify(String(x))).join(', ')}]` : String(v));

/** Coffre Obsidian : un fichier .md par entrée, liens [[Titre]], en-tête YAML. */
export function markdownZip(ctx, actor, { scope = 'mine' } = {}) {
  const list = rows(ctx, actor, scope);
  const en = isEn(actor);
  const FOLDERS = en ? FOLDERS_EN : FOLDERS_FR;
  const untitled = en ? 'Untitled' : 'Sans titre';
  const names = new Map(); const used = new Set();
  for (const e of list) {
    const folder = FOLDERS[e.type] || (en ? 'Misc' : 'Divers');
    let base = safe(e.title || untitled); let n = 2;
    while (used.has(`${folder}/${base}`.toLowerCase())) base = `${safe(e.title)} (${n++})`;
    used.add(`${folder}/${base}`.toLowerCase());
    names.set(e.id, { folder, base });
  }
  const linkify = (body) => String(body || '').replace(/\[\[entry:([A-Za-z0-9]{12})(?:\|([^\]]+))?\]\]|entry:([A-Za-z0-9]{12})/g, (m, a, label, b) => { const n = names.get(a || b); return n ? `[[${n.base}${label ? `|${label}` : ''}]]` : m; });
  const files = list.map((e) => {
    const d = parseJson(e.data);
    const front = en ? { type: e.type, visibility: e.visibility, author: e.owner_name, created: e.created_at, updated: e.updated_at } : { type: e.type, visibilite: e.visibility, auteur: e.owner_name, cree: e.created_at, modifie: e.updated_at };
    if (Array.isArray(d.tags) && d.tags.length) front.tags = d.tags;
    if (d.status) front[en ? 'status' : 'statut'] = d.status;
    const fm = Object.entries(front).map(([k, v]) => `${k}: ${yaml(v)}`).join('\n');
    const { folder, base } = names.get(e.id);
    const parent = e.parent_id && names.get(e.parent_id) ? `\n${en ? 'Parent:' : 'Parent :'} [[${names.get(e.parent_id).base}]]\n` : '';
    return { name: `Grimoire/${folder}/${base}.md`, data: `---\n${fm}\n---\n# ${e.title || untitled}\n${parent}\n${linkify(e.body)}\n` };
  });
  for (const c of listChars(ctx, actor, { owner: 'me', avecHors: true })) {
    files.push({ name: `Grimoire/${en ? 'Characters' : 'Personnages'}/${safe(c.name)}.json`, data: JSON.stringify(c.sheet || {}, null, 2) });
  }
  if (en) files.push({ name: 'Grimoire/README.md', data: `# Grimoire de la Guilde export\n\nExported on ${new Date().toLocaleString('en-GB')} by ${actor.user.displayName}.\nOpen the "Grimoire" folder as a vault in Obsidian. [[…]] links connect the pages.\n` });
  else files.push({ name: 'Grimoire/LISEZMOI.md', data: `# Export du Grimoire de la Guilde\n\nExporté le ${new Date().toLocaleString('fr-FR')} par ${actor.user.displayName}.\nOuvre le dossier « Grimoire » comme coffre dans Obsidian. Les liens [[…]] relient les fiches.\n` });
  return zip(files);
}

/** Livre de campagne : sessions publiées (dans l'ordre) + pages communes, prêtes à imprimer côté client. */
export function book(ctx, actor) {
  assertModule(ctx, actor, 'livre'); // 2.6 (A14)
  const p = { cid: actor.campaignId, ...sqlParams(actor) };
  // un sondage (2.8) n'a ni corps ni données lisibles telles quelles : sa vue (pollView, même projection que le fil de la
  // séance : jamais de nom pour un vote secret) l'accompagne
  const q = (sql) => ctx.db.prepare(sql).all(p).map((e) => ({ id: e.id, type: e.type, title: e.title, body: e.body, data: projectEntryData(actor, e, parseJson(e.data), ctx), ownerName: e.owner_name, createdAt: e.created_at, sessionId: e.session_id,
    ...(e.type === 'poll' ? { poll: pollView(ctx, actor, e) } : {}) }));
  const base = `FROM entries e JOIN users u ON u.id = e.owner_id WHERE e.campaign_id = @cid AND e.visibility = 'group' AND ${entryReadableSql('e')}${offTypesSql(ctx, actor.campaignId)}`;
  const sessions = q(`SELECT e.*, u.display_name AS owner_name ${base} AND e.type = 'session' ORDER BY COALESCE(e.data_date, e.created_at)`);
  const feed = q(`SELECT e.*, u.display_name AS owner_name ${base} AND e.session_id IS NOT NULL AND e.type <> 'session' ORDER BY e.created_at`);
  const wiki = q(`SELECT e.*, u.display_name AS owner_name ${base} AND e.type IN ('npc','place','faction','item','quest','creature','quote') ORDER BY e.type, e.title COLLATE NOCASE`);
  const camp = ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(actor.campaignId);
  // 2.8 (J7) : une annexe par personnage (chronique, lignes marquantes), selon ce que le lecteur voit de chaque fiche
  // 4.3 (Forge express) : date d'impression à l'horloge du serveur (now() : l'heure réelle en production, l'heure
  // figée des captures de QA9 en test), comme les autres horodatages écrits par les services
  return { campaign: camp?.name, generatedAt: now(), sessions: sessions.map((s) => ({ ...s, feed: feed.filter((f) => f.sessionId === s.id) })), wiki, chronicles: chronicleForBook(ctx, actor) };
}

// caractères de contrôle interdits dans un calendrier (injection de lignes)
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/** Agenda ICS des sessions et expéditions datées (lisibles par l'utilisateur). */
export function ics(ctx, actor, baseUrl) {
  const p = { cid: actor.campaignId, ...sqlParams(actor) };
  const items = ctx.db.prepare(`SELECT e.id, e.type, e.title, e.data FROM entries e WHERE e.campaign_id = @cid AND e.type IN ('session','expedition') AND ${entryReadableSql('e')}${offTypesSql(ctx, actor.campaignId)}`).all(p);
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n').replace(CTRL, '');
  const dt = (iso) => String(iso).replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z');
  const settings = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(actor.campaignId)?.settings);
  const tz = /^[A-Za-z_]+(?:\/[A-Za-z_+-]+){0,2}$/.test(String(settings.timezone || '')) ? settings.timezone : 'Europe/Paris';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Grimoire de la Guilde//FR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Grimoire de la Guilde'];
  for (const it of items) {
    const d = parseJson(it.data);
    const dur = (Number(d.durationMin) || 180) * 60000;
    let dStart, dEnd;
    if (d.startsAt) {
      const s0 = new Date(d.startsAt);
      if (Number.isNaN(s0.getTime())) continue;
      dStart = `DTSTART:${dt(s0.toISOString())}`; dEnd = `DTEND:${dt(new Date(s0.getTime() + dur).toISOString())}`;
    } else if (d.date && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) {
      if (d.time && /^\d{2}:\d{2}$/.test(d.time)) {
        // heure locale de la campagne (fuseau IANA), pas l'heure du serveur
        const local = (iso) => iso.replace(/[-:]/g, '').slice(0, 15);
        const s0 = `${d.date}T${d.time}:00`;
        const e0 = new Date(Date.parse(`${s0}Z`) + dur).toISOString();
        dStart = `DTSTART;TZID=${tz}:${local(s0)}`; dEnd = `DTEND;TZID=${tz}:${local(e0)}`;
      } else { dStart = `DTSTART;VALUE=DATE:${d.date.replace(/-/g, '')}`; dEnd = null; }
    } else continue;
    lines.push('BEGIN:VEVENT', `UID:${it.id}@grimoire`, `DTSTAMP:${dt(new Date().toISOString())}`, dStart, ...(dEnd ? [dEnd] : []), `SUMMARY:${esc((it.type === 'expedition' ? (isEn(actor) ? 'Expedition: ' : 'Expédition : ') : (isEn(actor) ? 'Session: ' : 'Session : ')) + it.title)}`, `URL:${baseUrl}/#/c/${actor.campaignId}/e/${it.id}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
