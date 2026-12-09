// Rétrospective « La saison » (3.2, lot 9, chantier souvenirs-saison, VP14). Fin de campagne ou d'année : un récit en
// cartes (soirées jouées, critiques publics, dé maudit, PNJ le plus cité, distance parcourue si le voyage la connaît,
// quêtes accomplies, une carte par joueur), calculé ici, AVEC LES DROITS DU LECTEUR :
//   - soirées, jets, combats, butin et XP : les agrégats du bilan (services/recap.js partyStats, lecteur fictif « le
//     groupe » pour les combats, jets publiés au groupe par les joueurs seulement : jamais un jet privé, « au MJ » ni un
//     jet du MJ) ; le détail des dés d'un joueur (vingts et uns naturels, moyenne) seulement pour lui-même ou s'il partage
//     ses statistiques de dés (préférence diceStats) : le dé maudit n'est cherché que parmi ceux-là ;
//   - PNJ le plus cité : liens (mentions comprises) vers une fiche de PNJ que le lecteur peut lire, depuis une entrée
//     qu'il peut lire (jamais la note privée d'un autre ni une entrée du MJ pour un joueur) ;
//   - quêtes accomplies : quêtes du groupe (data.status « done ») lisibles par le lecteur ;
//   - distance parcourue : routes des cartes de région lisibles, projetées pour le lecteur (services/region.js get :
//     cases cachées retirées), seulement pour la campagne entière (les pas n'ont pas de date réelle) ;
//   - joueurs : personnages projetés pour le lecteur (services/characters.js list : niveau seulement au-delà du « nom seul »).
// Rien n'est écrit, sauf l'annonce du MJ (notification « season » aux membres, d'un geste) ; les images souvenirs sont
// dessinées dans le navigateur (web/src/core/souvenirs/) et ne partent que par un geste de la personne.
import { parseJson } from '../db/index.js';
import { bad, forbidden } from '../lib/errors.js';
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { partyStats } from './recap.js';
import { list as listCharacters } from './characters.js';
import { get as regionOf } from './region.js';
import { notifyMembers } from './notifications.js';

export const SAISON_V = 1;
/** Au moins tant de d20 publics pour qu'un joueur puisse avoir « le dé maudit ». */
export const MIN_D20_MAUDIT = 5;
const MAX_QUETES = 8;
const MILE_KM = 1.609;

const mustGm = (actor) => { if (!actor.isGm || actor.role !== 'gm') throw forbidden('Réservé au MJ.'); };

/** Année demandée (« 2026 ») ou null (toute la campagne). Refuse une valeur illisible. */
export function anneeDe(v) {
  if (v === undefined || v === null || v === '' || v === 'all') return null;
  const y = Number(v);
  if (!Number.isInteger(y) || y < 1970 || y > 2999) throw bad('Année invalide.', 'bad_year');
  return y;
}

/**
 * Le dé maudit : parmi les joueurs dont le lecteur voit les dés (lui-même, ou qui partagent), celui dont la moyenne
 * au d20 est la plus basse (au moins MIN_D20_MAUDIT d20 publics) ; à égalité, le plus de 1 naturels. Pur.
 * @param {Array<{ userId: string, name: string, dice: any }>} players
 */
export function deMaudit(players) {
  const c = (players || []).filter((p) => p?.dice && Number(p.dice.d20) >= MIN_D20_MAUDIT && Number.isFinite(p.dice.avg));
  if (!c.length) return null;
  c.sort((a, b) => a.dice.avg - b.dice.avg || b.dice.nat1 - a.dice.nat1 || String(a.name).localeCompare(String(b.name)));
  const p = c[0];
  return { userId: p.userId, name: p.name, avg: p.dice.avg, d20: p.dice.d20, nat1: p.dice.nat1 };
}

/** Fenêtre de dates d'une année (ISO), ou de toute la campagne. */
const fenetre = (year) => (year ? { from: `${year}-01-01T00:00:00.000Z`, to: `${year + 1}-01-01T00:00:00.000Z` } : { from: '0000', to: '9999' });

/** PNJ le plus cité : liens vers une fiche de PNJ lisible, depuis des entrées lisibles créées dans la fenêtre. */
function pnjCite(ctx, actor, win) {
  const p = { ...sqlParams(actor), cid: actor.campaignId, from: win.from, to: win.to };
  const row = ctx.db.prepare(`SELECT n.id, n.title, COUNT(DISTINCT f.id) AS n FROM entry_links l
      JOIN entries n ON n.id = l.to_id JOIN entries f ON f.id = l.from_id
      WHERE n.campaign_id = @cid AND n.type = 'npc' AND f.campaign_id = @cid AND f.id <> n.id AND f.created_at >= @from AND f.created_at < @to
        AND ${entryReadableSql('n')} AND ${entryReadableSql('f')}
      GROUP BY n.id ORDER BY n DESC, n.title COLLATE NOCASE LIMIT 1`).get(p);
  return row && row.n > 0 ? { id: row.id, title: row.title, count: row.n } : null;
}

/** Quêtes du groupe accomplies (lisibles), touchées dans la fenêtre ; participants pour les cartes des joueurs. */
function quetesFaites(ctx, actor, win) {
  const p = { ...sqlParams(actor), cid: actor.campaignId, from: win.from, to: win.to };
  const rows = ctx.db.prepare(`SELECT e.id, e.title, e.data, e.updated_at FROM entries e WHERE e.campaign_id = @cid AND e.type = 'quest' AND e.data_status = 'done'
      AND e.visibility = 'group' AND e.updated_at >= @from AND e.updated_at < @to AND ${entryReadableSql('e')} ORDER BY e.updated_at DESC LIMIT 200`).all(p);
  return rows.map((r) => { const d = parseJson(r.data); return { id: r.id, title: r.title, participants: Array.isArray(d.participants) ? d.participants.map(String) : [], at: r.updated_at }; });
}

/** Distance parcourue sur les cartes de région lisibles (milles), ou null si le voyage ne la connaît pas. */
function distance(ctx, actor) {
  const maps = ctx.db.prepare(`SELECT e.id FROM entries e WHERE e.campaign_id = @cid AND e.type = 'map' AND json_extract(e.data, '$.region.on') = 1 AND ${entryReadableSql('e')} LIMIT 50`)
    .all({ ...sqlParams(actor), cid: actor.campaignId });
  let miles = 0, cells = 0;
  for (const m of maps) {
    let reg;
    try { reg = regionOf(ctx, actor, m.id)?.region; } catch { continue; } // module éteint, carte illisible
    if (!reg) continue;
    for (const r of reg.routes || []) { const n = Math.max(0, (r.steps?.length || 0) - 1); cells += n; miles += n * (Number(reg.miles) || 0); }
  }
  return cells > 0 ? { miles, km: Math.round(miles * MILE_KM), cells } : null;
}

/**
 * La saison pour le lecteur. year : année (null = toute la campagne).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ year?: any }} [options]
 */
export function saison(ctx, actor, { year } = {}) {
  const y = anneeDe(year);
  const win = fenetre(y);
  const camp = ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(actor.campaignId);
  const st = partyStats(ctx, actor, { year: y });
  const sessions = st.sessions || [];
  const quests = quetesFaites(ctx, actor, win);
  const chars = listCharacters(ctx, actor);
  const players = (st.players || []).map((p) => {
    const mine = chars.filter((c) => c.ownerId === p.userId && c.status !== 'retired');
    return {
      userId: p.userId, name: p.name, me: !!p.me, sessions: p.sessions, xp: p.xp, falls: p.falls, healed: p.healed, taken: p.taken,
      dice: p.dice ? { rolls: p.dice.rolls, d20: p.dice.d20, avg: p.dice.avg, nat20: p.dice.nat20, nat1: p.dice.nat1, bigHit: p.dice.bigHit } : null,
      quests: quests.filter((q) => q.participants.includes(p.userId)).length,
      characters: mine.slice(0, 4).map((c) => ({ id: c.id, name: c.name, level: c.access === 'name' ? null : (c.level ?? null), classes: c.access === 'name' ? [] : (c.classes || []).map((k) => ({ name: k.name, level: k.level })), access: c.access, status: c.status })),
    };
  });
  const crits = players.filter((p) => p.dice && (p.dice.nat20 || p.dice.nat1)).map((p) => ({ userId: p.userId, name: p.name, nat20: p.dice.nat20, nat1: p.dice.nat1 }))
    .sort((a, b) => b.nat20 - a.nat20 || a.name.localeCompare(b.name));
  const years = [...new Set((partyStats(ctx, actor).sessions || []).map((s) => Number(String(s.date || '').slice(0, 4))).filter(Number.isInteger))].sort((a, b) => b - a);
  return {
    v: SAISON_V,
    year: y,
    years,
    lang: st.lang,
    campaign: { name: camp?.name || '' },
    sessions: {
      count: sessions.length,
      minutes: st.totals.minutes,
      first: sessions.length ? { id: sessions[0].sessionId, title: sessions[0].title, date: sessions[0].date, number: sessions[0].number } : null,
      last: sessions.length ? { id: sessions.at(-1).sessionId, title: sessions.at(-1).title, date: sessions.at(-1).date, number: sessions.at(-1).number } : null,
    },
    dice: { rolls: st.totals.rolls, d20: st.totals.d20, avg: st.totals.avg, nat20: st.totals.nat20, nat1: st.totals.nat1 },
    crits,
    cursed: deMaudit(players),
    npc: pnjCite(ctx, actor, win),
    travel: y ? null : distance(ctx, actor),
    quests: { done: quests.length, list: quests.slice(0, MAX_QUETES).map((q) => ({ id: q.id, title: q.title })) },
    combats: { defeated: st.totals.defeated, dealt: st.totals.dealt, falls: st.totals.falls },
    loot: { gold: st.totals.gold },
    xp: st.totals.xp,
    quotes: st.totals.quotes,
    players,
    me: { consent: !!st.me?.consent },
  };
}

/**
 * MJ : annonce la saison aux membres (notification « season », un geste ; rien d'autre ne part). year : celle montrée.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ year?: any }} [input]
 */
export function annoncer(ctx, actor, input = {}) {
  mustGm(actor);
  const y = anneeDe(input.year);
  const camp = ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(actor.campaignId);
  notifyMembers(ctx, actor.campaignId, 'season', { year: y, title: camp?.name || '' }, { except: [actor.userId] });
  return { ok: true, year: y };
}
