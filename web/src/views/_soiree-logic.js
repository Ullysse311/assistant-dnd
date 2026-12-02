/* Équipe « Soirée et combat » : logique pure (sans DOM ni réseau), partagée par les vues et les modules,
   testée par test/web/soiree.test.js. Les textes passent par une fonction t(clé, vars) fournie par l'appelant. */
import { describe as calDescribe, addDays as calAddDays, yearLength, weekday as calWeekday, DEFAULT as CAL_DEFAULT } from '../../../shared/calendar.js';

/** Types rapides d'une ligne du fil commun (ordre des puces) et leur icône. */
export const FEED_KINDS = ['note', 'loot', 'kill', 'quote', 'clue', 'npc', 'place', 'death', 'level', 'rest'];
export const FEED_ICONS = { note: 'feather', loot: 'coin', kill: 'sword', quote: 'chat', clue: 'search', npc: 'user', place: 'pin', death: 'skull', level: 'star', rest: 'moon', other: 'note' };
/** États de santé (vue partagée d'un personnage ou d'un monstre). */
export const HP_STATES = ['unhurt', 'hurt', 'bloodied', 'down', 'dead'];
export const VIS = ['private', 'gm', 'group'];

const ts = (x) => Date.parse(x || '') || 0;

/** Session en cours la plus récente (plusieurs peuvent être ouvertes). */
export function pickLive(items) {
  const list = (items || []).filter((s) => s && s.type === 'session' && s.data?.status === 'live');
  list.sort((a, b) => ts(b.data?.startedAt || b.createdAt) - ts(a.data?.startedAt || a.createdAt));
  return list[0] || null;
}
/** Dernière session terminée (pour « Précédemment… »). */
export function pickLastEnded(items) {
  const list = (items || []).filter((s) => s && s.type === 'session' && s.data?.status === 'ended');
  list.sort((a, b) => ts(b.data?.endedAt || b.updatedAt) - ts(a.data?.endedAt || a.updatedAt));
  return list[0] || null;
}

/** Une ligne du fil : type connu (sinon « other »). */
export const feedKind = (e) => (FEED_KINDS.includes(e?.data?.kind) ? e.data.kind : 'other');

const RECAP_SECTIONS = [
  ['story', ['note', 'death', 'level', 'rest', 'other']],
  ['loot', ['loot']],
  ['kills', ['kill']],
  ['met', ['npc', 'place']],
  ['clues', ['clue']],
  ['quotes', ['quote']],
];

/**
 * Modèle de résumé pré-rempli à partir du fil, SANS IA. Seules les lignes publiées au groupe sont reprises
 * (le résumé est publié au groupe). o : { session, feed, t, fmtDate, names: { [userId]: nom }, chars: { [characterId]: nom } }
 */
export function recapTemplate({ session, feed = [], t, fmtDate = (d) => String(d).slice(0, 10), names = {}, chars = {} }) {
  const lines = [];
  const date = session?.data?.date || (session?.createdAt || '').slice(0, 10);
  lines.push(`# ${session?.title || t('soiree.recap.untitled')}${date ? ` · ${fmtDate(date)}` : ''}`);
  const present = (session?.data?.present || []).map((u) => names[u]).filter(Boolean);
  const heroes = (session?.data?.characters || []).map((c) => chars[c]).filter(Boolean);
  if (present.length) lines.push('', `${t('soiree.recap.present')} ${present.join(', ')}${heroes.length ? ` (${heroes.join(', ')})` : ''}`);
  const pub = feed.filter((e) => e && e.visibility === 'group' && e.type === 'event' && String(e.body || e.title || '').trim());
  for (const [sec, kinds] of RECAP_SECTIONS) {
    const items = pub.filter((e) => kinds.includes(feedKind(e)));
    if (!items.length) continue;
    lines.push('', `## ${t('soiree.recap.sec.' + sec)}`);
    for (const e of items) {
      const text = String(e.body || e.title).replace(/\s*\n+\s*/g, ' ').trim();
      lines.push(sec === 'quotes' ? `- ${t('soiree.recap.quote', { text, by: e.ownerName || '?' })}` : `- ${text}`);
    }
  }
  lines.push('', `## ${t('soiree.recap.sec.open')}`, '- ');
  return lines.join('\n');
}

/** Sépare un résumé bilingue « français --- anglais » (format du mode IA recap en français). */
export function splitBilingual(text) {
  const s = String(text || '');
  const m = s.split(/\n\s*-{3,}\s*\n/);
  if (m.length < 2) return { first: s.trim(), second: '' };
  return { first: m[0].trim(), second: m.slice(1).join('\n---\n').trim() };
}

/** Markdown du Grimoire → format Slack (titres et gras en *…*, puces •, liens [[entry:…]] réduits à leur libellé). */
export function toSlack(md) {
  return String(md || '').replace(/\r\n/g, '\n').split('\n').map((l) => {
    const x = l.replace(/\[\[entry:[A-Za-z0-9_-]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[entry:[A-Za-z0-9_-]+\]\]/g, '').replace(/\*\*(.+?)\*\*/g, '*$1*');
    const h = /^\s*#{1,6}\s+(.*)$/.exec(x);
    if (h) return `*${h[1].trim()}*`;
    const b = /^(\s*)[-*]\s+(.*)$/.exec(x);
    return b ? `${b[1]}• ${b[2]}` : x;
  }).join('\n').trim();
}
/** Texte exact publié sur Slack : le résumé au format Slack, précédé du titre de la session s'il n'y est pas déjà. */
export function slackText(session, summary) {
  const body = toSlack(summary);
  const title = String(session?.title || '').trim();
  return title && !(body.split('\n')[0] || '').includes(title) ? `*${title}*\n\n${body}` : body;
}

// ------------------------------------------------------------ combat
/** Nom de base d'un combattant numéroté (« Goblin Warrior 3 » → « Goblin Warrior »). */
export const baseName = (name) => String(name || '').replace(/\s+\d+$/, '').trim();

/**
 * Regroupe les monstres identiques consécutifs (même nom de base, même initiative, PNJ) : « Gobelin ×4 ».
 * Renvoie [{ key, name, kind, init, members: [combattant…], single }]. Les PJ restent seuls.
 */
export function groupCombatants(order = []) {
  const out = [];
  for (const c of order) {
    const prev = out[out.length - 1];
    const b = baseName(c.name);
    if (prev && c.kind === 'npc' && prev.kind === 'npc' && prev.init === c.init && prev.base === b && b && /\s\d+$/.test(c.name) && /\s\d+$/.test(prev.members[0].name)) {
      prev.members.push(c);
      prev.single = false;
      continue;
    }
    out.push({ key: c.id, name: c.name, base: b, kind: c.kind, init: c.init, members: [c], single: true });
  }
  for (const g of out) if (!g.single) g.name = g.base;
  return out;
}

/** Modificateur d'initiative d'une fiche de monstre SRD (Dextérité). */
export function monsterInitMod(rec) {
  const dex = Array.isArray(rec?.ab) ? Number(rec.ab[1]) : 10;
  return Math.floor(((Number.isFinite(dex) ? dex : 10) - 10) / 2);
}
/** Nom d'un monstre SRD dans la langue de la table (paramètre lang de la campagne). */
export const monsterName = (rec, lang = 'en') => (lang === 'fr' ? rec?.fr || rec?.n : rec?.n || rec?.fr) || '';

/**
 * Combattants d'une rencontre préparée (entrée « encounter » : data.monsters = [{ srd, name, count, hp, ac, init, hidden }]).
 * o : { srd: Map|obj id → fiche monstre, lang, rng(n) → 1..n }. Une initiative par groupe (règle 2024 : les monstres
 * identiques agissent ensemble) ; les PV et la CA viennent de la fiche si la rencontre ne les donne pas.
 */
export function encounterCombatants(monsters = [], { srd = {}, lang = 'en', rng = (n) => 1 + Math.floor(Math.random() * n) } = {}) {
  const get = (id) => (srd instanceof Map ? srd.get(id) : srd[id]) || null;
  const out = [];
  for (const m of Array.isArray(monsters) ? monsters : []) {
    const srdId = typeof m?.srd === 'object' ? m.srd?.id : m?.srd;
    const rec = srdId ? get(srdId) : null;
    const name = String(m?.name || monsterName(rec, lang) || '').trim().slice(0, 70);
    if (!name) continue;
    const count = Math.max(1, Math.min(20, Math.trunc(Number(m.count) || 1)));
    const hp = Number.isFinite(Number(m.hp)) && m.hp !== '' && m.hp != null ? Math.trunc(Number(m.hp)) : rec?.hp != null ? Number(rec.hp) : null;
    const ac = Number.isFinite(Number(m.ac)) && m.ac !== '' && m.ac != null ? Math.trunc(Number(m.ac)) : rec?.ac != null ? Number(rec.ac) : null;
    const init = Number.isFinite(Number(m.init)) && m.init !== '' && m.init != null ? Math.trunc(Number(m.init)) : rng(20) + monsterInitMod(rec);
    for (let i = 1; i <= count; i++) {
      const c = { kind: 'npc', name: count > 1 ? `${name} ${i}` : name, init: Math.max(-20, Math.min(60, init)), hidden: !!m.hidden };
      if (hp != null) c.hp = { current: Math.max(0, hp), max: Math.max(0, hp) };
      if (ac != null) c.ac = Math.max(0, Math.min(40, ac));
      if (srdId) c.srd = { kind: 'monstre', id: String(srdId) };
      out.push(c);
    }
  }
  return out.slice(0, 60);
}

/**
 * Journal du combat : le serveur écrit des lignes en français ; on les reconnaît pour les traduire.
 * Renvoie { code, name?, n?, sign? } ; code 'raw' si la ligne est inconnue.
 */
/** Ligne de journal structurée (serveur : { code, p }) → forme du client ; repli sur l'ancien texte français. */
export function logEntry(l) {
  if (!l || !l.code) return parseLog(l?.q);
  const p = l.p || {};
  switch (l.code) {
    case 'start': return { code: 'started' };
    case 'end': return { code: 'ended' };
    case 'reopen': return { code: 'reopened' };
    case 'join': return p.init != null ? { code: 'joinedInit', name: p.name, n: p.init } : { code: 'joined', name: p.name };
    case 'add': return { code: 'added', n: p.n };
    case 'turn': return { code: 'turn', name: p.name };
    case 'init': return { code: 'init', name: p.name, n: p.init };
    case 'hp': return { code: p.delta < 0 ? 'damage' : 'heal', name: p.name, n: Math.abs(p.delta) };
    case 'appear': return { code: 'revealed', name: p.name };
    case 'leave': return { code: 'left', name: p.name };
    default: return { code: 'raw', text: l.q || l.code };
  }
}
export function parseLog(q) {
  const s = String(q || '').trim();
  let m;
  if (s === 'Combat lancé') return { code: 'started' };
  if (s === 'Combat terminé') return { code: 'ended' };
  if (s === 'Combat rouvert') return { code: 'reopened' };
  if ((m = /^(.+) rejoint le combat(?: \(init (-?\d+)\))?$/.exec(s))) return { code: m[2] != null ? 'joinedInit' : 'joined', name: m[1], n: m[2] != null ? Number(m[2]) : null };
  if ((m = /^(\d+) combattant\(s\) ajouté\(s\)$/.exec(s))) return { code: 'added', n: Number(m[1]) };
  if ((m = /^Tour de (.+)$/.exec(s))) return { code: 'turn', name: m[1] };
  if ((m = /^(.+) : initiative (-?\d+)$/.exec(s))) return { code: 'init', name: m[1], n: Number(m[2]) };
  if ((m = /^(.+) : ([-+])(\d+) PV$/.exec(s))) return { code: m[2] === '-' ? 'damage' : 'heal', name: m[1], n: Number(m[3]) };
  if ((m = /^(.+) apparaît$/.exec(s))) return { code: 'revealed', name: m[1] };
  if ((m = /^(.+) quitte le combat$/.exec(s))) return { code: 'left', name: m[1] };
  return { code: 'raw', text: s };
}

/** Le combattant dont c'est le tour (ou null si caché pour moi). */
export const currentTurn = (combat) => (combat?.turnId ? (combat.order || []).find((c) => c.id === combat.turnId) || null : null);
/** Clé unique d'un tour (pour ne sonner qu'une fois). */
export const turnKey = (combatId, round, name) => `${combatId}:${round}:${name}`;

// ------------------------------------------------------------ notifications
export const NOTIF_KINDS = ['your_turn', 'revealed', 'gm_answer', 'comment', 'mention', 'session', 'expedition'];
/** Texte d'une notification (titre, détail) dans la langue de l'interface ; le serveur ajoute « commence » au titre de session. */
export function notifText(n, t) {
  const p = n?.payload || {};
  const kind = NOTIF_KINDS.includes(n?.kind) ? n.kind : 'other';
  const title = String(p.title || '').replace(/ commence$/, '');
  const vars = { name: p.name || '', round: p.round ?? '', by: p.by || '', title };
  return { title: t(`soiree.notif.${kind}`, vars), body: kind === 'your_turn' ? t('soiree.notif.your_turn.body', vars) : title };
}
/** Où mène une notification : { view, id } (le cœur construit l'adresse). */
export function notifTarget(n) {
  const p = n?.payload || {};
  if (n?.kind === 'your_turn') return { view: 'combat', id: null };
  if (n?.kind === 'session') return { view: 'session', id: null };
  if (p.entryId) return { view: 'wiki', id: p.entryId };
  return { view: 'dashboard', id: null };
}

// ------------------------------------------------------------ voyages et calendrier
/** Objet « rations » de l'inventaire d'une fiche (nom français ou anglais). */
export function findRations(sheet) {
  const inv = Array.isArray(sheet?.inventory) ? sheet.inventory : [];
  return inv.find((i) => /\bration/i.test(`${i.name || ''} ${i.nameEn || ''}`) && Number(i.qty) >= 0) || null;
}

/** Calendrier de la campagne (réglages) ou celui par défaut ; defaultNames : les noms par défaut sont à traduire. */
export function campaignCalendar(settings) {
  const c = settings?.calendar;
  if (c && Array.isArray(c.months) && c.months.length) return { cal: { ...CAL_DEFAULT, ...c }, custom: true };
  return { cal: CAL_DEFAULT, custom: false };
}
/** Date en jeu de la campagne (réglages gameDate) ou null. */
export function gameDate(settings) {
  const d = settings?.gameDate;
  if (!d || !Number(d.year) || !Number(d.dayOfYear)) return null;
  return { year: Math.trunc(Number(d.year)), dayOfYear: Math.trunc(Number(d.dayOfYear)) };
}
/**
 * Date lisible et localisée. Le calendrier par défaut a des noms français : on les remplace par des libellés traduits.
 * Renvoie { day, month, monthName, festival, weekday, year, text }.
 */
export function describeDate(date, settings, t) {
  const { cal, custom } = campaignCalendar(settings);
  const x = calDescribe(date, cal);
  const wdIdx = (() => { const w = cal.weekdays?.length || 7; const abs = (Number(date.year) || 1) * yearLength(cal) + (Number(date.dayOfYear) || 1); return ((abs % w) + w) % w; })();
  const monthName = x.festival ? null : custom ? x.monthName : t('soiree.cal.monthN', { n: x.month + 1 });
  const weekday = custom ? calWeekday(date, cal) : t('soiree.cal.weekdayN', { n: wdIdx + 1 });
  const era = cal.era ? ` ${cal.era}` : '';
  const text = x.festival
    ? t('soiree.cal.festivalDate', { festival: x.festival, day: x.day, year: x.year, era })
    : t('soiree.cal.date', { day: x.day, month: monthName, year: x.year, era });
  return { ...x, monthName, weekday, text };
}
export const addDays = (date, n, settings) => calAddDays(date, n, campaignCalendar(settings).cal);

/** Prochaines fêtes : [{ name, inDays }] (sur un an). */
export function upcomingFestivals(date, settings, max = 3) {
  const { cal } = campaignCalendar(settings);
  if (!date || !(cal.festivals || []).length) return [];
  const out = [];
  const len = yearLength(cal);
  let cur = { ...date };
  let prev = null;
  for (let i = 1; i <= len && out.length < max; i++) {
    cur = calAddDays(cur, 1, cal);
    const x = calDescribe(cur, cal);
    if (x.festival && x.day === 1 && x.festival !== prev) out.push({ name: x.festival, inDays: i });
    prev = x.festival;
  }
  return out;
}

// ------------------------------------------------------------ flux SSE (réponse de l'IA)
/**
 * Découpe un tampon texte/event-stream en événements complets. Renvoie { events: [{ event, data }], rest }.
 * data est l'objet JSON (ou la chaîne brute s'il n'est pas du JSON).
 */
export function parseSse(buffer) {
  const events = [];
  const parts = String(buffer).replace(/\r\n/g, '\n').split('\n\n');
  const rest = parts.pop();
  for (const block of parts) {
    let event = 'message'; const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length && event === 'message') continue;
    const raw = data.join('\n');
    let parsed = raw; try { parsed = JSON.parse(raw); } catch (e) { /* texte brut */ }
    events.push({ event, data: parsed });
  }
  return { events, rest };
}

/** Statistiques : « dé maudit » et « dé béni » lisibles (les noms viennent du serveur). */
export function diceBadges(stats) {
  const out = [];
  if (stats?.cursed) out.push({ kind: 'cursed', userId: stats.cursed.userId, name: stats.cursed.name, avg: stats.cursed.avg });
  if (stats?.blessed && stats.blessed.userId !== stats?.cursed?.userId) out.push({ kind: 'blessed', userId: stats.blessed.userId, name: stats.blessed.name, avg: stats.blessed.avg });
  return out;
}
