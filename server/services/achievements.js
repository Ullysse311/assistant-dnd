// Succès du groupe : calculés à partir de ce qui est public (sessions, quêtes, bestiaire, butin, citations, panthéon)
import { parseJson } from '../db/index.js';
import { assertModule } from '../lib/modules.js';
import { totalCp } from '../../shared/loot.js';
import { lireVitrine } from '../../shared/prestige.js';

const MILESTONES = [1, 5, 10, 25, 50, 100];
const EN = {
  ...Object.fromEntries(MILESTONES.map((m) => [`sessions-${m}`, [m === 1 ? 'First session' : `${m} sessions`, `Play ${m} session${m > 1 ? 's' : ''} together`]])),
  'quests-1': ['First quest completed', 'Complete a group quest'], 'quests-10': ['10 quests completed', 'Complete 10 group quests'], 'quests-25': ['25 quests completed', 'Complete 25 group quests'],
  'first-dragon': ['First dragon', 'Defeat a dragon'], 'bestiary-10': ['Seasoned hunters', '10 creatures defeated'],
  'loot-1000': ['A thousand gold pieces', '1,000 gp of loot in total'], 'quotes-10': ['Wall of legends', '10 quotes on the wall'],
  pantheon: ['The first to fall', 'A hero joins the Pantheon'], 'nat20-20': ['Blessed by fate', '20 public natural 20s'],
  'expedition-1': ['First expedition', 'A West Marches expedition completed'],
};

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ campaignId: string, user?: any }} actor acteur de la campagne (seuls campaignId et user servent)
 * @param {{ lang?: string }} [options]
 */
export function compute(ctx, actor, { lang } = {}) {
  assertModule(ctx, actor, 'trophees'); // 2.6 (A14)
  const cid = actor.campaignId;
  const pub = (type) => ctx.db.prepare("SELECT id, title, data, created_at FROM entries WHERE campaign_id = ? AND type = ? AND visibility = 'group' AND deleted_at IS NULL ORDER BY created_at").all(cid, type).map((r) => ({ ...r, data: parseJson(r.data) }));
  const out = [];
  const en = (lang || actor.user?.lang) === 'en';
  const add = (id, icon, title, detail, earnedAt, progress) => out.push({ id, icon, title: en ? EN[id]?.[0] || title : title, detail: en ? EN[id]?.[1] ?? detail : detail, earned: !!earnedAt, earnedAt: earnedAt || null, progress: progress || null });

  const sessions = pub('session').filter((s) => s.data.status !== 'planned');
  for (const m of MILESTONES) add(`sessions-${m}`, 'calendar', m === 1 ? 'Première session' : `${m} sessions`, `Jouer ${m} session${m > 1 ? 's' : ''} ensemble`, sessions[m - 1]?.created_at, { value: Math.min(sessions.length, m), max: m });

  const quests = pub('quest').filter((q) => q.data.status === 'done');
  for (const m of [1, 10, 25]) add(`quests-${m}`, 'scroll', m === 1 ? 'Première quête accomplie' : `${m} quêtes accomplies`, m === 1 ? 'Mener à bien une quête du groupe' : `Mener à bien ${m} quêtes du groupe`, quests[m - 1]?.created_at, { value: Math.min(quests.length, m), max: m });

  const beasts = pub('creature').filter((c) => /vaincu|defeated|tué|killed/i.test(String(c.data.status || '')));
  const isDragon = (c) => /dragon|drake|wyrm/i.test(`${c.title} ${c.data.srd?.id || ''}`);
  const firstDragon = beasts.find(isDragon);
  add('first-dragon', 'flame', 'Premier dragon', 'Vaincre un dragon', firstDragon?.created_at);
  add('bestiary-10', 'paw', 'Chasseurs aguerris', '10 créatures vaincues', beasts[9]?.created_at, { value: Math.min(beasts.length, 10), max: 10 });

  const loot = pub('loot');
  let cum = 0; let rich = null;
  for (const l of loot) { cum += totalCp(l.data); if (!rich && cum >= 100000) rich = l.created_at; }
  add('loot-1000', 'coins', 'Mille pièces d’or', 'Butin cumulé de 1 000 po', rich, { value: Math.min(Math.floor(cum / 100), 1000), max: 1000 });

  const quotes = pub('quote');
  add('quotes-10', 'quote', 'Mur des légendes', '10 citations au mur', quotes[9]?.created_at, { value: Math.min(quotes.length, 10), max: 10 });

  const fallen = ctx.db.prepare("SELECT updated_at FROM characters WHERE campaign_id = ? AND status = 'dead' ORDER BY updated_at").all(cid);
  add('pantheon', 'skull', 'Le premier tombé', 'Un héros rejoint le Panthéon', fallen[0]?.updated_at);

  const nat20 = ctx.db.prepare("SELECT result, created_at FROM dice_rolls WHERE campaign_id = ? AND visibility = 'group' ORDER BY created_at").all(cid).filter((r) => { const x = parseJson(r.result); return x.nat === 20 || x.natural === 20 || (x.d20 && x.d20 === 20); });
  add('nat20-20', 'd20', 'Bénis du destin', '20 réussites naturelles publiques', nat20[19]?.created_at, { value: Math.min(nat20.length, 20), max: 20 });

  const exped = pub('expedition').filter((e) => e.data.status === 'done');
  add('expedition-1', 'compass', 'Première expédition', 'Une expédition West Marches menée à bien', exped[0]?.created_at);
  return out;
}

/** Panthéon : personnages tombés (ou retirés), avec leur épitaphe — détails selon le partage choisi par leur joueur. */
export function pantheon(ctx, actor) {
  assertModule(ctx, actor, 'trophees');
  return ctx.db.prepare(`SELECT c.id, c.name, c.status, c.sheet, c.updated_at, c.owner_id, c.share_group, c.share_gm, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.campaign_id = ? AND c.status IN ('dead','retired') ORDER BY c.updated_at DESC`).all(actor.campaignId)
    .map((c) => {
      const s = parseJson(c.sheet);
      const level = c.owner_id === actor.userId ? 'owner' : actor.isGm ? c.share_gm : c.share_group;
      const out = { id: c.id, name: c.name, status: c.status, ownerId: c.owner_id, mine: c.owner_id === actor.userId, ownerName: c.owner_name, epitaph: s.epitaph || '', portrait: s.portrait || null, at: c.updated_at, access: level };
      // l'épitaphe est écrite pour le Panthéon ; le reste suit le partage (état : classe et niveau ; complet : exploits)
      if (level !== 'name') { out.level = s.level ?? null; out.classes = (s.classes || []).map((x) => ({ id: x.id, level: x.level, subclass: x.subclass || null })); }
      // 3.1 (VP24) : la stèle gravée montre la vitrine (cadre, aura, titre), comme la projection d'un personnage (état et plus)
      const vitrine = level !== 'name' ? lireVitrine(s.vitrine) : null;
      if (vitrine) out.vitrine = vitrine;
      if (level === 'owner' || level === 'full') out.deeds = Array.isArray(s.deeds) ? s.deeds : [];
      return out;
    });
}
