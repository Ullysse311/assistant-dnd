/* Équipe « Soirée et combat » : logique pure (sans DOM ni réseau), partagée par les vues et les modules,
   testée par test/web/soiree.test.js. Les textes passent par une fonction t(clé, vars) fournie par l'appelant. */
import { MARCHES_NOTIFS, marchesNotif, marchesTarget } from './_marches-logic.js';
import { GMT_NOTIFS, gmtNotif, gmtTarget } from './_equipe-mj-logic.js'; // 2.6 (M13)
import { monsterInitMod } from '../../../shared/rules/monsters.js';
import { parse as parseDice } from '../../../shared/rules/dice.js';
import { describe as calDescribe, addDays as calAddDays, yearLength, weekday as calWeekday, DEFAULT as CAL_DEFAULT } from '../../../shared/calendar.js';
import { missingText } from '../../../shared/packing.js';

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

/** Pièces d'un butin en texte court (« 40 gp, 3 sp ») : unités dans la langue du texte (t('table.coin.gp')…). */
export function coinsText(coins = {}, t) {
  return ['pp', 'gp', 'ep', 'sp', 'cp'].filter((k) => Number(coins?.[k]) > 0).map((k) => `${Number(coins[k])} ${t('table.coin.' + k)}`).join(', ');
}

/**
 * Modèle de résumé pré-rempli à partir du fil, SANS IA. Seules les lignes publiées au groupe sont reprises
 * (le résumé est publié au groupe). o : { session, feed, t, fmtDate, names: { [userId]: nom }, chars: { [characterId]: nom },
 * digest } ; digest (GET …/sessions/:id/digest, filtré par les droits du lecteur) ajoute le combat (monstres vaincus,
 * dégâts infligés et subis visibles), les butins de la session (publiés au groupe seulement) et les documents révélés.
 * t est la traduction dans la langue du CONTENU de la campagne (le résumé est publié au groupe).
 */
export function recapTemplate({ session, feed = [], t, fmtDate = (d) => String(d).slice(0, 10), names = {}, chars = {}, digest = null, mjHors = '' }) {
  const lines = [];
  const date = session?.data?.date || (session?.createdAt || '').slice(0, 10);
  lines.push(`# ${session?.title || t('soiree.recap.untitled')}${date ? ` · ${fmtDate(date)}` : ''}`);
  const present = (session?.data?.present || []).map((u) => names[u]).filter(Boolean);
  const heroes = (session?.data?.characters || []).map((c) => chars[c]).filter(Boolean);
  if (present.length) lines.push('', `${t('soiree.recap.present')} ${present.join(', ')}${heroes.length ? ` (${heroes.join(', ')})` : ''}`);
  // 4.0 (table-joueurs-2) : le MJ nommé sans compte (campagne tenue par les joueurs) figure au journal de la session
  if (String(mjHors || '').trim()) lines.push('', t('tj.mjHors.line', { name: String(mjHors).trim() }));
  const pub = feed.filter((e) => e && e.visibility === 'group' && e.type === 'event' && String(e.body || e.title || '').trim());
  const extra = { loot: [], story: [] };
  // QA B-17 : les dégâts subis hors combat ne sont pas rangés dans « Combat »
  const outside = (digest?.damageOut || []).filter((x) => x && x.taken > 0);
  if (outside.length) extra.story.push(t('soir.recap.takenOut', { list: outside.map((x) => `${x.name} ${x.taken}`).join(', ') }));
  // combat : un résumé par combat de la soirée (monstres vaincus, dégâts visibles)
  const fights = (digest?.combats || []).filter((c) => c && (c.defeated?.length || c.dealt || c.foes));
  const damage = (digest?.damage || []).filter((x) => x && x.taken > 0);
  if (fights.length || damage.length) {
    lines.push('', `## ${t('table.recap.combat')}`);
    for (const c of fights) {
      // QA B-17 : « 1 sur 3 » quand tous ne sont pas vaincus (le résumé ne laisse pas croire le contraire)
      const won = (c.defeated || []).map((d) => (d.of > d.n ? `${d.name} (${t('soir.recap.of', { n: d.n, of: d.of })})` : d.n > 1 ? `${d.name} ×${d.n}` : d.name)).join(', ');
      const parts = [t('table.recap.rounds', { n: Number(c.rounds) || 1 })];
      if (won) parts.push(t('table.recap.defeated', { list: won }));
      if (c.dealt) parts.push(t('table.recap.dealt', { n: c.dealt }));
      const details = parts.join(t('table.recap.sep'));
      lines.push(`- ${c.name ? t('table.recap.fight', { name: c.name, details }) : details}`);
    }
    if (damage.length) lines.push(`- ${t('table.recap.taken', { list: damage.map((x) => `${x.name} ${x.taken}`).join(', ') })}`);
  }
  // butins enregistrés pour la session (publiés au groupe seulement : le résumé l'est aussi)
  for (const l of (digest?.loot || []).filter((x) => x && x.visibility === 'group')) {
    const what = [coinsText(l.coins, t), ...(l.items || []).map((i) => (Number(i.qty) > 1 ? `${i.qty} × ${i.name}` : i.name))].filter(Boolean).join(', ');
    extra.loot.push(`${l.title}${what && what !== l.title ? ` (${what})` : ''}`);
  }
  for (const [sec, kinds] of RECAP_SECTIONS) {
    const items = pub.filter((e) => kinds.includes(feedKind(e))).map((e) => String(e.body || e.title).replace(/\s*\n+\s*/g, ' ').trim());
    const more = (extra[sec] || []).filter((x) => !items.some((i) => i === x || x.startsWith(i)));
    if (!items.length && !more.length) continue;
    lines.push('', `## ${t('soiree.recap.sec.' + sec)}`);
    pub.filter((e) => kinds.includes(feedKind(e))).forEach((e, i) => lines.push(sec === 'quotes' ? `- ${t('soiree.recap.quote', { text: items[i], by: e.ownerName || '?' })}` : `- ${items[i]}`));
    for (const x of more) lines.push(`- ${x}`);
  }
  const docs = digest?.revealed || [];
  if (docs.length) {
    lines.push('', `## ${t('table.recap.revealed')}`);
    for (const d of docs) lines.push(`- [[entry:${d.id}|${String(d.title).replace(/[|\]]/g, ' ')}]]`);
  }
  lines.push('', `## ${t('soiree.recap.sec.open')}`, '- ');
  return lines.join('\n');
}

/**
 * Résumé prêt à publier : retire les puces vides (« - » laissé à remplir) et les titres de section restés sans contenu,
 * pour ne pas publier un « Questions en suspens » vide au groupe.
 */
export function tidyRecap(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => !/^\s*[-*]\s*$/.test(l));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^#{2,6}\s/.test(lines[i])) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || /^#{1,6}\s/.test(lines[j])) continue; // section vide
    }
    out.push(lines[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ------------------------------------------------------------ butin depuis une ligne du fil
const COIN_UNITS = { po: 'gp', gp: 'gp', or: 'gp', gold: 'gp', pa: 'sp', sp: 'sp', argent: 'sp', silver: 'sp', pc: 'cp', cp: 'cp', cuivre: 'cp', copper: 'cp', pp: 'pp', platine: 'pp', platinum: 'pp', pe: 'ep', ep: 'ep', electrum: 'ep' };
/**
 * Butin pré-rempli à partir d'une ligne « Butin » du fil : pièces (« 40 po », « 15 gp ») et objets (le reste, séparé
 * par des virgules, « et » ou « and » ; « 2 potions » donne 2 × potions). Renvoie { coins, items: [{ name, qty }] }.
 */
export function lootFromLine(text) {
  const coins = {};
  // « Loot: 30 gp… », « Butin : … » (l'exemple du guide) : l'étiquette n'est pas un objet
  let rest = String(text || '').replace(/^\s*(?:loot|butin|treasure|trésor)\s*[:\-–—]\s*/i, '').replace(/(\d+)\s*(po|gp|pa|sp|pc|cp|pp|pe|ep|pièces? d['’]or|pi[eè]ces? d['’]argent|gold(?: pieces?)?|silver(?: pieces?)?|copper(?: pieces?)?|platinum(?: pieces?)?|electrum(?: pieces?)?)\b\.?/gi, (m, n, u) => {
    const key = /or$|gold/i.test(u) ? 'gp' : /argent|silver/i.test(u) ? 'sp' : /copper/i.test(u) ? 'cp' : /platinum/i.test(u) ? 'pp' : /electrum/i.test(u) ? 'ep' : COIN_UNITS[u.toLowerCase()];
    if (key) coins[key] = (coins[key] || 0) + Number(n);
    return ' , ';
  });
  rest = rest.replace(/\s+(?:et|and|plus)\s+/gi, ' , ');
  const items = rest.split(/[,;+\n]/).map((x) => x.trim().replace(/^(?:et|and|plus)\s+/i, '').replace(/[.!]+$/, '').trim()).filter((x) => x && /[\p{L}]/u.test(x)).slice(0, 20).map((x) => {
    const m = /^(\d+)\s*(?:x\s*)?(.+)$/i.exec(x);
    return m ? { name: m[2].trim().slice(0, 120), qty: Math.min(999, Number(m[1])) } : { name: x.slice(0, 120), qty: 1 };
  });
  return { coins, items };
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

/** Modificateur d'initiative d'une fiche de monstre SRD : valeur du bloc du SRD 5.2.1 (« Initiative +X », p. 254 ;
 *  106 créatures ont plus que leur Dextérité, audit A2), sinon Dextérité. Voir shared/rules/monsters.js. */
export { monsterInitMod };
export { monsterName, encounterCombatants } from '../../../shared/encounters.js';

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
    case 'hp': return p.what && l.q ? { code: 'raw', text: l.q } : { code: p.delta < 0 ? 'damage' : 'heal', name: p.name, n: Math.abs(p.delta) };
    case 'appear': return { code: 'revealed', name: p.name };
    case 'leave': return { code: 'left', name: p.name };
    case 'call': return { code: 'initCall' };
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
/**
 * « Tu es le prochain » : le combattant visible qui suit le tour en cours, s'il est à moi (et que le tour en cours
 * n'est pas déjà le mien). Renvoie le combattant ou null.
 */
export function onDeckFor(combat, userId) {
  const order = combat?.order || [];
  const i = order.findIndex((c) => c.id === combat?.turnId);
  if (i < 0 || !userId || order[i].ownerId === userId || order.length < 2) return null;
  const next = order[(i + 1) % order.length];
  return next && next.ownerId === userId ? next : null;
}
/** Mon combattant dans le combat : celui du personnage voulu, sinon le premier à moi. */
export function myCombatant(combat, userId, characterId) {
  const mine = (combat?.order || []).filter((c) => c.kind === 'pc' && c.ownerId === userId && c.characterId);
  return mine.find((c) => c.characterId === characterId) || mine[0] || null;
}

/**
 * Aptitudes de classe qui se jouent en Action bonus (rappel du tour), d'après les données SRD des classes
 * (srd-classes.json : classes[].f[{ n, fr, lv, sub, d }]) et les classes de la fiche (derive().classes).
 * Renvoie [{ id, n, fr, d, cls }] (au plus 6, les plus basses d'abord).
 */
export function bonusActionFeatures(data, classes = []) {
  const out = [];
  for (const e of classes || []) {
    const cl = (data?.classes || []).find((x) => x.id === e.id);
    if (!cl) continue;
    const subEn = e.subclassEn || '';
    for (const f of cl.f || []) {
      if (f.lv > (Number(e.level) || 0) || (f.sub && f.sub !== subEn) || !/\bBonus Action\b/.test(f.d || '')) continue;
      out.push({ id: `${e.id}:${f.n}`, n: f.n, fr: f.fr || '', d: f.d || '', cls: e.id, lv: f.lv });
    }
  }
  return out.sort((a, b) => a.lv - b.lv).slice(0, 6);
}
/** Clé unique d'un tour (pour ne sonner qu'une fois). */
export const turnKey = (combatId, round, name) => `${combatId}:${round}:${name}`;

// ------------------------------------------------------------ notifications
/** Alertes d'administration (2.2.1) : nouveau problème, aggravé, rappel après 24 h, réglé, essai. */
export const ALERT_ACTIONS = ['raised', 'worse', 'ongoing', 'resolved', 'test'];
export const NOTIF_KINDS = ['your_turn', 'on_deck', 'revealed', 'gm_answer', 'comment', 'mention', 'session', 'expedition', 'recap'];
/**
 * Texte d'une notification (titre, détail) dans la langue de l'interface ; le serveur ajoute « commence » au titre de session.
 * La réponse du MJ montre le début de sa réponse (payload.answer) quand le serveur la fournit.
 */
export function notifText(n, t) {
  if (MARCHES_NOTIFS.includes(n?.kind)) return marchesNotif(n, t); // XP du MJ, jalons, chronique, bonus du MJ (chantier H)
  if (GMT_NOTIFS.includes(n?.kind)) return gmtNotif(n, t); // 2.6 (M13) : MJ d'une sortie, passation
  const p = n?.payload || {};
  // 2.2.1 : alerte automatique aux administrateurs (libellé et texte déjà dans la langue du destinataire)
  if (n?.kind === 'admin_alert') return { title: t(`alert.notif.${ALERT_ACTIONS.includes(p.action) ? p.action : 'raised'}`, { label: p.label || '' }), body: String(p.text || '') };
  // 2.7 (A4) : un administrateur a réinitialisé la double authentification du compte
  if (n?.kind === 'mfa_reset') return { title: t('mfa.notif.title'), body: p.by ? t('mfa.notif.by', { by: p.by }) : t('mfa.notif.body') };
  // 3.2 (lot 8, AD7) : demande d'accès d'un MJ (aux administrateurs) et sa réponse (au demandeur)
  if (n?.kind === 'access_request') return { title: t('adr.notif.request', { name: p.by || '' }), body: t('adr.notif.requestBody', { campaign: p.campaign || '' }) };
  // 4.3 (rail) : souci signalé par un membre (aux administrateurs)
  if (n?.kind === 'app_feedback') return { title: t('retours.notif', { name: p.by || '' }), body: String(p.text || '') };
  if (n?.kind === 'access_answer') return { title: t(p.accepted ? 'adr.notif.accepted' : 'adr.notif.refused'), body: String(p.reply || '') || (p.accepted ? t('adr.notif.acceptedBody', { n: p.max || 1 }) : '') };
  // 2.6 (A8) : campagne transmise, le destinataire en devient MJ
  if (n?.kind === 'campaign_transferred') return { title: t('cv.notif.title', { campaign: p.campaign || '' }), body: p.by ? t('cv.notif.by', { by: p.by }) : t('cv.notif.body') };
  // 4.0 (table-joueurs) : le MJ a passé la campagne aux joueurs
  if (n?.kind === 'campaign_players') return { title: t('tj.notif.title', { campaign: p.campaign || '' }), body: p.by ? t('tj.notif.by', { by: p.by }) : t('tj.notif.body') };
  // 4.1 : contenu maison créé par un joueur pour son personnage (aux MJ, aux organisateurs)
  if (n?.kind === 'homebrew_player') return { title: p.count > 1 ? t('mq.notif.many', { by: p.by || '', n: p.count }) : t('mq.notif.one', { by: p.by || '', name: (t('visu.lang') === 'en' ? p.name?.n : p.name?.fr || p.name?.n) || '' }), body: t('mq.notif.body') };
  // 3.2 (JO8) : prétiré pris ou rendu (aux MJ)
  if (n?.kind === 'pregen') return p.action === 'returned' ? { title: t('jp.pt.notifReturned', { by: p.by || '', name: p.name || '' }), body: t('jp.pt.notifBodyBack') } : { title: t('jp.pt.notifTaken', { by: p.by || '', name: p.name || '' }), body: t('jp.pt.notifBody') };
  // 3.2 (JO10) : sondage entre deux sessions posé, puis son résultat (jamais de nom de votant)
  if (n?.kind === 'poll') {
    if (p.action === 'closed') return { title: t('jp.pl.notifClosed', { q: p.title || '' }), body: !p.total ? t('pl.noVotes') : (p.winners || []).length > 1 ? t('pl.tie', { list: p.winners.join(', ') }) : t('pl.won', { label: p.winners?.[0] || '' }) };
    return { title: t('jp.pl.notifOpened', { by: p.by || '', q: p.title || '' }), body: t('jp.pl.notifBody') };
  }
  // 4.0 (visuels) : visuel d'une fiche proposé (aux MJ), ajouté d'office, accepté ou refusé (au joueur, avec le motif)
  if (n?.kind === 'visual') {
    const act = ['proposed', 'auto', 'accepted', 'refused'].includes(p.action) ? p.action : 'proposed';
    const name = (t('visu.lang') === 'en' ? p.name?.en : p.name?.fr || p.name?.en) || '';
    return { title: t(`visu.notif.${act}`, { by: p.by || '', name }), body: act === 'refused' ? (p.reason ? t('visu.reasonIs', { reason: String(p.reason) }) : '') : act === 'proposed' ? t('visu.notif.toReview') : '' };
  }
  // 2.4 (M7) : événement programmé atteint par le temps de jeu
  if (n?.kind === 'game_event') return { title: t('ge.notif', { title: p.title || '' }), body: t('ge.notifBody') };
  // 2.4 (J4) : « Donner à… » (ce qui est donné, déjà écrit dans les deux langues par le serveur)
  if (n?.kind === 'gift') {
    const what = p.what?.[t('gift.lang') === 'en' ? 'en' : 'fr'] || p.what?.fr || '';
    const act = ['offered', 'accepted', 'declined', 'returned'].includes(p.action) ? p.action : 'offered';
    return { title: t(`gift.notif.${act}`, { by: p.by || '', what }), body: act === 'offered' ? t('gift.forChar', { name: p.name || '' }) : '' };
  }
  // 2.4 (J1) : intermèdes (titre déjà écrit dans les deux langues par le serveur)
  if (n?.kind === 'downtime') {
    const act = ['declared', 'resumed', 'done', 'progress', 'rejected'].includes(p.action) ? p.action : 'declared';
    const tt = p.title?.[t('dt.lang') === 'en' ? 'en' : 'fr'] || p.title?.fr || '';
    return { title: t(`dt.notif.${act}`, { by: p.by || '', title: tt }), body: p.note ? String(p.note) : ['declared', 'resumed'].includes(act) ? t('dt.notif.days', { n: p.days || 0 }) : '' };
  }
  // 2.9 (M12) : suivants (paiement demandé, payé, refusé ; suivant confié) ; somme écrite dans les deux langues par le serveur
  if (n?.kind === 'follower') {
    const act = ['pay', 'paid', 'refused', 'entrusted'].includes(p.action) ? p.action : 'pay';
    const amount = p.amount?.[t('fl.lang') === 'en' ? 'en' : 'fr'] || p.amount?.fr || '';
    return { title: t(`fl.notif.${act}`, { by: p.by || '', name: p.name || '', amount }), body: act === 'pay' ? t('fl.notif.payBody', { char: p.char || '' }) : act === 'entrusted' ? t('fl.notif.entrustedBody', { by: p.by || '' }) : '' };
  }
  // 3.2 (lot 9, VP14) : le MJ annonce la rétrospective « La saison »
  if (n?.kind === 'season') return { title: p.year ? t('ss.notif.year', { year: p.year }) : t('ss.notif.title'), body: t('ss.notif.body', { title: String(p.title || '') }) };
  const kind = NOTIF_KINDS.includes(n?.kind) ? n.kind : 'other';
  const title = String(p.title || '').replace(/ commence$/, '');
  const vars = { name: p.name || '', round: p.round ?? '', by: p.by || '', title };
  if (kind === 'on_deck') return { title: t('table.notif.onDeck'), body: t('table.notif.onDeckBody', vars) };
  // rappel d'expédition (la veille, le jour même, peu avant le départ)
  if (kind === 'expedition' && ['tomorrow', 'today', 'soon'].includes(p.reminder)) return { title: t(`sante.remind.${p.reminder}${p.time ? '' : '.noTime'}`, { time: p.time || '' }), body: p.missing?.length ? t('pack.remindBody', { title, list: missingText(p.missing, t('dt.lang')) }) : title }; // 2.4 (J2) : ce qui reste à apporter
  if (kind === 'gm_answer' && p.answer) return { title: t('soiree.notif.gm_answer', vars), body: t('table.notif.answer', { title, text: String(p.answer) }) };
  return { title: t(`soiree.notif.${kind}`, vars), body: kind === 'your_turn' ? t('soiree.notif.your_turn.body', vars) : title };
}
/** Où mène une notification : { view, id } (le cœur construit l'adresse). */
export function notifTarget(n) {
  if (MARCHES_NOTIFS.includes(n?.kind)) return marchesTarget(n); // chantier H
  if (GMT_NOTIFS.includes(n?.kind)) return gmtTarget(n); // 2.6 (M13)
  const p = n?.payload || {};
  if (n?.kind === 'admin_alert') return { view: 'settings', id: 'admin', global: true }; // Réglages → Administration
  if (n?.kind === 'mfa_reset') return { view: 'settings', id: 'connexion', global: true }; // 2.7 (A4) : Réglages → Connexion et sécurité
  if (n?.kind === 'access_request') return { view: 'settings', id: 'admin', global: true }; // 3.2 (AD7) : Réglages → Administration
  if (n?.kind === 'app_feedback') return { view: 'settings', id: 'admin', global: true }; // 4.3 (rail) : Retours de la table
  if (n?.kind === 'access_answer') return { view: 'campaigns', id: null, global: true }; // 3.2 (AD7) : écran des campagnes
  if (n?.kind === 'your_turn' || n?.kind === 'on_deck') return { view: 'combat', id: null };
  if (n?.kind === 'gift') return { view: 'sac', id: null }; // 2.4 (J4) : la carte « Dons » du sac
  if (n?.kind === 'pregen') return { view: 'dashboard', id: null };
  if (n?.kind === 'homebrew_player' && p.kind && p.ref) return { view: 'regles', id: String(p.kind), rest: [String(p.ref)] }; // 4.1 : la fiche ajoutée // 3.2 (JO8) : la carte « Prétirés » de l'accueil
  if (n?.kind === 'game_event') return { view: 'ecran-mj', id: null }; // 2.4 (M7) : Outils → Horloges
  if (n?.kind === 'campaign_transferred') return { view: 'settings', id: 'campagne' }; // 2.6 (A8) : Réglages → Campagne
  if (n?.kind === 'campaign_players') return { view: 'dashboard' }; // 4.0 (table-joueurs)
  if (n?.kind === 'downtime') return { view: 'intermedes', id: null }; // 2.4 (J1)
  if (n?.kind === 'visual' && p.kind && p.ref) return { view: 'regles', id: String(p.kind), rest: [String(p.ref)] }; // 4.0 : la fiche du visuel
  if (n?.kind === 'follower') return { view: 'suivants', id: null }; // 2.9 (M12) : paiement à accepter, suivant confié
  if (n?.kind === 'session') return { view: 'session', id: null };
  if (n?.kind === 'recap') return { view: 'bilan', id: p.sessionId || null }; // bilan de la soirée publié par le MJ
  if (n?.kind === 'season') return { view: 'saison', id: p.year ? String(p.year) : null }; // 3.2 (VP14) : rétrospective annoncée par le MJ
  if (p.entryId && p.type === 'map') return { view: 'carte', id: p.entryId }; // carte révélée (chantier D)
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

// ------------------------------------------------------------ 2.0 (chantier F) : « Mon tour », rappels, notifications, bilan
/** Actions du glossaire SRD 5.2.1 (« Actions », p. 176) dans l'ordre de la carte « Mon tour » ; id = celui de ACTIONS_COMBAT. */
export const TURN_ACTIONS = Object.freeze(['attack', 'dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'magic', 'ready', 'search', 'study', 'utilize']);
/** Cases du tour : clés des indicateurs du moteur (sheet.combat.turn, action combatFlag). */
export const TURN_BOXES = Object.freeze(['move', 'action', 'bonus', 'reaction']);
/** Notifications urgentes pendant le jeu (les autres sont retenues jusqu'à la pause ; serveur : notifications.URGENT). */
export const URGENT_NOTIFS = Object.freeze(['your_turn', 'on_deck', 'revealed', 'gm_answer', 'init_call', 'pause', 'roll_request', 'safety_x']);
export const isUrgent = (n) => URGENT_NOTIFS.includes(n?.kind);

const nrmName = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();

/**
 * Indicateurs du tour en cours sur la fiche : { move, action, bonus, reaction, acts: [ids d'actions], extra (attaque Light
 * faite) }. Le moteur pose bonus/reaction (aptitudes en un geste) ; la carte pose move, act.<id> et action.
 */
export function turnFlags(sheet) {
  const turn = sheet?.combat?.active && sheet.combat.turn && typeof sheet.combat.turn === 'object' ? sheet.combat.turn : {};
  const acts = TURN_ACTIONS.filter((a) => turn['act.' + a]);
  return { move: !!turn.move, action: !!turn.action || acts.length > 0, bonus: !!turn.bonus, reaction: !!turn.reaction, acts, extra: !!turn.lightExtra, savage: !!turn.savage, sneak: !!turn.sneak };
}

/**
 * Aptitudes d'action bonus et de réaction de la fiche, sans doublon : « Mes aptitudes » (shared/phrases.js myFeatures :
 * classes, espèce, dons, d'après le texte SRD), aptitudes en un geste du moteur (derive().features : id de l'action
 * `feature`, coût, utilisations), options d'attaque (frappe bonus d'Arts martiaux, attaque supplémentaire Light) et les
 * réactions de tout le monde (Opportunity Attack). Rien n'est inventé : seulement ce que la fiche contient.
 * Renvoie { bonus: [it], reaction: [it] } ; it = { key, en, fr, feature?, res?, cost?, uses?, available, sum?, kind }.
 */
export function turnFeatures(d, mine = [], { potion = false } = {}) {
  const out = { bonus: [], reaction: [] };
  const seen = new Set();
  const eng = new Map((d?.features || []).map((f) => [nrmName(f.en), f]));
  const add = (slot, it) => { const k = nrmName(it.en); if (!k || seen.has(slot + k)) return; seen.add(slot + k); out[slot].push(it); };
  const fromEngine = (f) => ({ feature: f.id, res: f.resource || null, cost: f.cost || 0, uses: f.uses || null, available: f.available !== false });
  for (const f of mine || []) {
    if (f.act !== 'bonus' && f.act !== 'reaction') continue;
    const e = eng.get(nrmName(f.en));
    add(f.act, { key: f.id, en: f.en, fr: f.fr || '', sum: f.sum || '', costText: f.cost || null, kind: f.src || 'class', available: true, ...(e ? fromEngine(e) : {}) });
  }
  for (const f of d?.features || []) {
    if (f.action !== 'bonus' && f.action !== 'reaction') continue;
    add(f.action, { key: f.id, en: f.en, fr: f.fr || '', kind: 'feature', ...fromEngine(f) });
  }
  for (const o of d?.attackOptions || []) {
    if (o.action === 'bonus') add('bonus', { key: 'opt-' + o.id, en: o.en, fr: o.fr || '', option: o.id, kind: 'option', available: true });
  }
  if ((d?.attacks || []).some((a) => (a.options || []).includes('light-extra'))) add('bonus', { key: 'opt-light-extra', en: 'Light: extra attack', fr: 'Légère : attaque supplémentaire', option: 'light-extra', kind: 'option', available: true });
  if (potion) add('bonus', { key: 'potion', en: 'Drink a Potion of Healing', fr: 'Boire une potion de guérison', phrase: 'c-potion', kind: 'common', available: true });
  add('reaction', { key: 'opportunity-attack', en: 'Opportunity Attack', fr: 'Attaque d’opportunité', phrase: 'c-opportunity', kind: 'common', available: true });
  return out;
}

/** La fiche a-t-elle une potion de guérison dans le sac ? (« As a Bonus Action, you can drink it », SRD 5.2.1 p. 99) */
export const hasHealingPotion = (sheet) => (Array.isArray(sheet?.inventory) ? sheet.inventory : []).some((i) => Number(i?.qty ?? 1) > 0 && /potion\s+(of\s+healing|de\s+(soins|gu[ée]rison))/i.test(`${i?.name || ''} ${i?.nameEn || ''}`));

/**
 * Rappels générés depuis la fiche (R10), sans IA : action bonus encore disponible, réaction prête, PV bas (En péril,
 * à 0 PV), ressources de repos court jamais entamées, concentration, vitesse à 0, états (aide SRD de l'état).
 * o : { flags (turnFlags), feats (turnFeatures), myTurn, inCombat }. Renvoie [{ id, tone, vars }] (textes : soir.rem.<id>).
 */
export function turnReminders(d, o = {}) {
  const out = [];
  if (!d) return out;
  const f = o.flags || {};
  const feats = o.feats || { bonus: [], reaction: [] };
  const hp = d.hp || {};
  if (Number(hp.max) > 0) {
    if (Number(hp.current) <= 0) out.push({ id: 'down', tone: 'bad' });
    else if (Number(hp.current) * 2 <= Number(hp.max)) out.push({ id: 'bloodied', tone: 'warn', vars: { cur: hp.current, max: hp.max } });
  }
  if (d.speedZero && d.speedZero.length) out.push({ id: 'speedZero', tone: 'warn', vars: { why: d.speedZero } });
  const usable = (x) => x.available !== false && !(x.uses && Number(x.uses.value) < (Number(x.cost) || 1) && x.res);
  if (o.inCombat && o.myTurn && !f.bonus) {
    const list = feats.bonus.filter((x) => usable(x) && x.kind !== 'common');
    if (list.length) out.push({ id: 'bonus', tone: 'ok', vars: { list } });
  }
  if (o.inCombat && !f.reaction) {
    const list = feats.reaction.filter(usable);
    if (list.length) out.push({ id: 'reaction', tone: 'ok', vars: { list } });
  }
  if (o.inCombat) {
    const fresh = (d.resources || []).filter((r) => r.kind !== 'stock' && /^short/.test(String(r.recover || '')) && Number(r.max) > 0 && !Number(r.used));
    if (fresh.length) out.push({ id: 'shortRest', tone: '', vars: { list: fresh } });
  }
  if (d.concentration) out.push({ id: 'concentration', tone: '', vars: { spell: d.concentration.spell || '' } });
  for (const c of d.conditions || []) out.push({ id: 'cond', tone: 'warn', vars: { cond: c } });
  return out;
}

/** Durée SRD d'un sort en rounds (« up to 1 minute » → 10 ; un round dure environ 6 secondes, SRD 5.2.1 p. 13) ; 0 si inconnue ou instantanée. */
export function roundsOf(duration) {
  const m = /(\d+)\s*(round|minute|hour)s?/i.exec(String(duration || ''));
  if (!m) return 0;
  const n = Number(m[1]);
  return m[2].toLowerCase() === 'round' ? n : m[2].toLowerCase() === 'minute' ? n * 10 : n * 600;
}
/** Effets proposés (R16) : sorts du SRD à durée courante, cités tels quels (id des données srd-sorts.json). */
export const EFFECT_SUGGESTIONS = Object.freeze(['bless', 'bane', 'haste', 'faerie-fire', 'shield-of-faith', 'heroism', 'hunters-mark', 'shield', 'guidance', 'blur', 'mirror-image', 'greater-invisibility', 'protection-from-evil-and-good', 'slow', 'hold-person', 'barkskin']);

/**
 * Bilan de combat d'un personnage (R15) depuis le résumé du moteur (sheet.combat.last, posé par combatEnd) :
 * rounds, PV perdus et soignés, tours joués, cases cochées (actions SRD choisies, action bonus, réaction), munitions,
 * armes lancées ; ressources dépensées (comparaison avec l'instantané du début : { id: used }) ; jets et critiques
 * (mes jets enregistrés pendant le combat : résultat du serveur). Renvoie un objet prêt à afficher.
 */
export function combatBilan(last, { resStart = null, resources = [], rolls = [] } = {}) {
  if (!last) return null;
  const flags = last.flags || {};
  const acts = TURN_ACTIONS.map((a) => ({ id: a, n: Number(flags['act.' + a]) || 0 })).filter((x) => x.n);
  const spent = resStart ? (resources || []).map((r) => ({ id: r.id, en: r.en || r.nameEn || r.name, fr: r.fr || r.name, n: Math.max(0, (Number(r.used) || 0) - (Number(resStart[r.id]) || 0)) })).filter((x) => x.n > 0) : [];
  const from = last.start || '', to = last.end || '';
  const mine = (rolls || []).filter((r) => (!from || r.createdAt >= from) && (!to || r.createdAt <= to));
  const d20 = mine.filter((r) => r.result?.nat != null);
  return {
    rounds: Number(last.rounds) || 0, turns: Number(last.turns) || 0, taken: Number(last.taken) || 0, healed: Number(last.healed) || 0,
    hpStart: last.hpStart ?? null, hpEnd: last.hpEnd ?? null, shots: Number(last.shots) || 0, recovered: Number(last.recovered) || 0,
    bonus: Number(flags.bonus) || 0, reaction: Number(flags.reaction) || 0, move: Number(flags.move) || 0, acts, spent,
    rolls: mine.length, nat20: d20.filter((r) => r.result.nat === 20).length, nat1: d20.filter((r) => r.result.nat === 1).length,
    crits: mine.filter((r) => r.result?.crit).length, thrown: last.thrown || null, start: from, end: to,
  };
}

/**
 * XP des créatures vaincues d'un combat (information, R15) : combattants PNJ à terre ou morts, liés à une fiche SRD
 * (vue du meneur : c.srd), XP du bloc de stat (srd-monstres.json, champ xp). Renvoie { list: [{ name, n, xp }], total }.
 */
export function defeatedXp(order = [], monsters) {
  const get = (id) => (monsters instanceof Map ? monsters.get(id) : monsters?.[id]) || null;
  const by = new Map();
  for (const c of order || []) {
    if (c.kind === 'pc' || !['down', 'dead'].includes(c.hpState)) continue;
    const rec = c.srd?.id ? get(c.srd.id) : null;
    const xp = Number(rec?.xp) || 0;
    const name = baseName(c.name) || c.name;
    const cur = by.get(name) || { name, n: 0, xp: 0, known: !!rec };
    cur.n += 1; cur.xp += xp; by.set(name, cur);
  }
  const list = [...by.values()];
  return { list, total: list.reduce((a, x) => a + x.xp, 0) };
}

/** Moment de la soirée pour l'accueil (vision G2) : 'live' (session en cours), 'after' (terminée depuis moins de 3 jours), 'before'. */
export function momentOf({ live = null, lastEnded = null, now = Date.now() } = {}) {
  if (live) return 'live';
  const end = Date.parse(lastEnded?.data?.endedAt || lastEnded?.updatedAt || '');
  if (end && now - end < 3 * 86400000) return 'after';
  return 'before';
}

/** La soirée est-elle en pause ? { at, by } ou null. */
export const pauseOf = (session) => (session?.data?.pause && session.data.status === 'live' ? session.data.pause : null);
/** Suis-je présent à cette soirée (et hors pause : en jeu) ? */
/** Soirée lancée il y a moins de 12 h (une soirée « oubliée », jamais terminée, ne compte plus : QA joueur J-39). Sans date
    de début connue : vraie. */
export const SESSION_FRESH_MS = 12 * 3600000;
export const sessionFresh = (session, now = Date.now()) => { const t = Date.parse(session?.data?.startedAt || session?.createdAt || ''); return !Number.isFinite(t) || now - t < SESSION_FRESH_MS; };
export const inPlay = (session, userId, now = Date.now()) => !!session && session.data?.status === 'live' && (session.data.present || []).includes(userId) && !session.data.pause && sessionFresh(session, now);

// ------------------------------------------------------------ dés physiques (« J'ai lancé : __ »)
/**
 * Champs à demander pour une expression : { d20: 0 | 1 | 2, dice: [{ f, i }] } ; d20 = 2 en avantage ou désavantage
 * (exclusifs), dés gardés (« 4d6kh3 ») compris. null si l'expression est illisible.
 */
export function givenFields(expr, { adv = false, dis = false } = {}) {
  let terms;
  try { terms = parseDice(expr); } catch (e) { return null; }
  let d20 = 0;
  const dice = [];
  for (const x of terms) {
    if (x.k !== 'd') continue;
    if (x.f === 20 && x.n === 1 && !x.keep && !d20) { d20 = adv !== dis ? 2 : 1; continue; }
    for (let i = 0; i < x.n; i++) dice.push({ f: x.f, i: dice.length });
  }
  return { d20, dice };
}
/**
 * Lit les valeurs saisies (form : éléments name="g0", "g1" pour le d20, "dv<i>" pour les autres dés).
 * Renvoie { ok, given?, dice?, error?, field? } ; les autres dés sont tout ou rien (aucun : l'appli les lance).
 */
export function readGivenValues(values, fields) {
  const int = (v) => (String(v ?? '').trim() === '' ? null : Number(String(v).trim()));
  const out = {};
  if (fields.d20) {
    const g = [];
    for (let i = 0; i < fields.d20; i++) {
      const n = int(values['g' + i]);
      if (n === null || !Number.isInteger(n) || n < 1 || n > 20) return { ok: false, error: 'd20', field: 'g' + i };
      g.push(n);
    }
    out.given = g;
  }
  if (fields.dice.length) {
    const vals = fields.dice.map((x) => int(values['dv' + x.i]));
    const filled = vals.filter((v) => v !== null);
    if (filled.length && filled.length < vals.length) return { ok: false, error: 'partial', field: 'dv' + fields.dice[vals.indexOf(null)].i };
    if (filled.length) {
      for (let k = 0; k < vals.length; k++) {
        const v = vals[k], f = fields.dice[k].f;
        if (!Number.isInteger(v) || v < 1 || v > f) return { ok: false, error: 'die', f, field: 'dv' + fields.dice[k].i };
      }
      out.dice = vals;
    }
  }
  if (!out.given && !out.dice) return { ok: false, error: 'empty', field: fields.d20 ? 'g0' : 'dv0' };
  return { ok: true, ...out };
}

/**
 * Remplace la ligne d'attente `tempId` par la ligne enregistrée `line` ; si `line` est déjà dans la liste (arrivée par le
 * temps réel), retire seulement la ligne d'attente : jamais deux lignes au même identifiant.
 * @param {any[]} items @param {string} tempId @param {any} line
 */
export function remplacerAttente(items, tempId, line) {
  if (!line?.id) return items.map((x) => (x.id === tempId ? line : x));
  if (items.some((x) => x.id === line.id)) return items.filter((x) => x.id !== tempId);
  return items.map((x) => (x.id === tempId ? line : x));
}
