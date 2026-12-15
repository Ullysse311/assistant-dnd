// Connecteur Claude 2.3 (lot « Soirée de jeu », T1) : ce que l'appli sait faire depuis la 2.2 et que Claude ne savait pas
// encore faire : acheter chez le marchand, tirer sur une table du MJ, créer un monstre maison décrit en clair, préparer
// et lancer une rencontre, poser des jetons, demander un jet. Même règle que server/mcp/tools.js : chaque outil appelle
// UNIQUEMENT les services, avec l'acteur du compte du jeton (Claude ne voit et ne fait jamais plus que lui) ; la logique
// de l'appli est partagée (shared/gmtables.js, shared/encounters.js, shared/board.js), jamais recopiée.
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import * as campaigns from '../services/campaigns.js';
import * as shops from '../services/shops.js';
import * as homebrew from '../services/homebrew.js';
import * as srd from '../services/srd.js';
import * as sessions from '../services/sessions.js';
import * as combatSvc from '../services/combat.js';
import * as boardSvc from '../services/board.js';
import * as rollrequests from '../services/rollrequests.js';
import * as encounters from '../services/encounters.js';
import { newId } from '../lib/ids.js';
import { rollTable, findTable, dieOf } from '../../shared/gmtables.js';
import { totalXp, creatureCount, budgetTable, partyBudget, difficulty, crLabel, encounterCombatants, monsterName } from '../../shared/encounters.js';
import { gridInfo, cellCenter, cellName, hasGrid } from '../../shared/mapdata.js';
import { snapToken, sizeFromSrd, playerColor, tokenFromCombatant, KINDS as PIECE_KINDS, SIZE_IDS, COLOR_IDS } from '../../shared/board.js';
import { SKILLS, ABILITIES } from '../../shared/i18n-terms.js';
import { actionText, numText } from './v2.js';
import { cellIndexer, piecesLines } from './board-text.js';
import { DESC_V3 } from './v3-text.js';
import { assertModule } from '../lib/modules.js';
import { peutCommeMj } from '../lib/perms.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const undef = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
/** Hasard du serveur (comme les dés) : rng() dans [0, 1[. */
const rng = () => randomInt(0, 2 ** 31) / 2 ** 31;
const RARITY = { common: ['Common', 'commun'], uncommon: ['Uncommon', 'peu commun'], rare: ['Rare', 'rare'], veryrare: ['Very Rare', 'très rare'], legendary: ['Legendary', 'légendaire'], artifact: ['Artifact', 'artefact'] };
const UNIT = { gp: ['po', 'gp'], sp: ['pa', 'sp'], cp: ['pc', 'cp'] };
const DIFF = { low: ['faible', 'Low'], moderate: ['modérée', 'Moderate'], high: ['élevée', 'High'], beyond: ['au-delà du budget « élevée »', 'beyond High'] };

/**
 * Enregistre les outils 2.3 sur le serveur MCP d'un utilisateur. K : mêmes outils que registerV2 (server/mcp/tools.js),
 * plus myCampaigns (campagnes du compte, avec leurs réglages).
 */
export function registerV3(K) {
  const { ctx, lang, T, F, tool, ok, localError, actorIn, actorForEntry, campaignArg, RO, ADD, EDIT, myCampaigns } = K;
  const D = DESC_V3[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const C = L(' : ', ': ');
  const list = (a) => a.join(', ');

  // --- petites aides (services seulement) ---
  const gmOnly = (actor) => { if (!actor.isGm) throw localError(403, 'forbidden', L('Réservé au MJ de la campagne.', 'Only the campaign’s GM can do this.')); };
  // 4.3 (table-joueurs-complete) : jets annoncés par un organisateur d'une campagne tenue par les joueurs (mêmes droits
  // que l'appli : services/rollrequests.js, geste `jets` de shared/tenue.js ; DD montré, jamais secret)
  const meneJets = (actor) => { if (!actor.isGm && !peutCommeMj(ctx, actor, 'jets')) throw localError(403, 'forbidden', actor.tenue?.joueurs ? L('Réservé aux organisateurs de la campagne.', 'Campaign organizers only.') : L('Réservé au MJ de la campagne.', 'Only the campaign’s GM can do this.')); };
  const gmIds = (actor) => new Set(campaigns.listMembers(ctx, actor.campaignId).filter((m) => m.role === 'gm').map((m) => m.id));
  const memberName = (actor) => { const m = new Map(campaigns.listMembers(ctx, actor.campaignId).map((x) => [x.id, x.displayName])); return (id) => m.get(id) || ''; };
  const settingsOf = (actor) => myCampaigns().find((c) => c.id === actor.campaignId)?.settings || {};
  /** Langue de la table (réglage de la campagne, comme l'appli : noms des monstres d'une rencontre). */
  const tableLang = (actor) => (settingsOf(actor).lang === 'fr' ? 'fr' : 'en');
  const priceText = (cp) => { const { cost, unit } = shops.costOf(Math.max(0, Math.trunc(Number(cp) || 0))); return `${numText(cost, lang)} ${L(UNIT[unit][0], UNIT[unit][1])}`; };
  /** Fiche d'un monstre de la référence de la campagne (version de règles ou contenu maison), ou null. */
  const monsterRec = (actor, id) => { try { return homebrew.getRef(ctx, actor, 'monstre', String(id))?.item || null; } catch { return null; } };
  /** Monstre par identifiant ou par nom (exact, sinon un seul résultat) ; erreur claire sinon. */
  function findMonster(actor, q) {
    const direct = monsterRec(actor, q);
    if (direct) return direct;
    const hits = homebrew.search(ctx, actor, q, { kind: 'monstre', limit: 8 });
    const exact = hits.find((h) => norm(h.en) === norm(q) || norm(h.fr) === norm(q));
    const h = exact || (hits.length === 1 ? hits[0] : null);
    if (h) { const rec = monsterRec(actor, h.id); if (rec) return rec; }
    if (hits.length) throw localError(400, 'ambiguous', L(`Plusieurs créatures pour « ${q} » : ${list(hits.map((x) => `${T(x.en, x.fr)} (\`${x.id}\`)`))}. Donne l’identifiant.`, `Several creatures match "${q}": ${list(hits.map((x) => `${x.en} (\`${x.id}\`)`))}. Give the id.`));
    throw localError(404, 'not_found', L(`Aucune créature « ${q} » dans la version de règles ni le contenu maison de la campagne (srd_lookup pour chercher).`, `No creature "${q}" in the campaign’s rules version or homebrew content (search with srd_lookup).`));
  }
  const monsterLabel = (rec) => (rec ? T(rec.n, rec.fr || rec.n) : '?');

  // ============================================================================================ marchand
  const lineName = (l) => T(l.n || l.args?.nameEn || l.fr || l.args?.name || '?', l.fr || l.args?.name || l.n || '');
  const stockText = (l) => { const left = shops.remainingQty(l); return left === null ? L('stock illimité', 'unlimited stock') : left === 0 ? L('épuisé', 'sold out') : L(`${left} en stock`, `${left} in stock`); };
  const shopsOf = (actor) => { const gms = gmIds(actor); return entries.list(ctx, actor, { type: 'shop', limit: 100, full: true }).items.filter((e) => gms.has(e.ownerId)); };
  function shopOf(actor, id) {
    const e = entries.get(ctx, actor, id);
    if (e.type !== 'shop') throw localError(400, 'bad_request', L('Cette entrée n’est pas une boutique.', 'This entry is not a shop.'));
    if (!gmIds(actor).has(e.ownerId)) throw localError(403, 'forbidden', L('Cette boutique n’est pas tenue par le MJ.', 'This shop is not run by the GM.'));
    return e;
  }

  tool('list_shops', { hints: RO, description: D.list_shops,
    input: { shop_id: z.string().max(64).optional().describe(D.ls_shop), campaign: campaignArg } },
  async ({ shop_id, campaign }) => {
    if (!shop_id) {
      const actor = actorIn(campaign);
      assertModule(ctx, actor, 'marchand'); // 2.6 (A14) : marchand éteint par le MJ de cette campagne
      const items = shopsOf(actor).map((e) => { const lines = Array.isArray(e.data?.lines) ? e.data.lines : []; return { id: e.id, title: e.title, items: lines.length, inStock: lines.filter((l) => shops.remainingQty(l) !== 0).length }; });
      const out = [`# ${L('Boutiques', 'Shops')} (${items.length})`, ''];
      for (const s of items) out.push(`- **${F.title(s.title)}** — ${L(`${s.items} articles, ${s.inStock} en vente`, `${s.items} items, ${s.inStock} for sale`)} — id \`${s.id}\``);
      if (!items.length) out.push(L('Aucune boutique du MJ que tu puisses lire.', 'No GM shop you can read.'));
      return ok(out.join('\n'), { shops: items });
    }
    const actor = actorForEntry(shop_id, campaign);
    const e = shopOf(actor, shop_id);
    const lines = Array.isArray(e.data?.lines) ? e.data.lines : [];
    const out = [`# ${F.title(e.title)}`, '', `- id \`${e.id}\`${typeof e.data?.keeper === 'string' && e.data.keeper ? ` · ${L('tenue par', 'kept by')} ${F.title(e.data.keeper)}` : ''}`, '', `## ${L('Articles', 'Items')} (${lines.length})`];
    const items = lines.map((l, i) => ({ n: i + 1, name: lineName(l), price: priceText(l.cp), cp: Math.max(0, Math.trunc(Number(l.cp) || 0)), remaining: shops.remainingQty(l), rarity: l.rar || null }));
    for (const [i, l] of lines.entries()) {
      const r = RARITY[l.rar];
      out.push(`${i + 1}. **${items[i].name}** — ${items[i].price} · ${stockText(l)}${r ? ` · ${T(r[0], r[1])}` : ''}`);
    }
    if (!lines.length) out.push(L('Rien à vendre pour l’instant.', 'Nothing for sale yet.'));
    if (e.body) out.push('', F.member(F.clip(e.body, 2000), e.ownerName));
    out.push('', L('Acheter : buy_from_shop avec le numéro de l’article (demande d’abord au joueur).', 'To buy: buy_from_shop with the item number (ask the player first).'));
    return ok(out.join('\n'), { shop: { id: e.id, title: e.title, items } });
  });

  tool('buy_from_shop', { hints: ADD, description: D.buy_from_shop,
    input: {
      shop_id: z.string().min(1).max(64).describe(D.ls_shop),
      item: z.union([z.number().int().min(1), z.string().min(1).max(120)]).describe(D.bs_item),
      qty: z.number().int().min(1).max(999).default(1).describe(D.bs_qty),
      character_id: z.string().max(64).optional().describe(D.bs_char),
      campaign: campaignArg,
    } },
  async ({ shop_id, item, qty, character_id, campaign }) => {
    const actor = actorForEntry(shop_id, campaign);
    const e = shopOf(actor, shop_id);
    const lines = Array.isArray(e.data?.lines) ? e.data.lines : [];
    let k = -1;
    if (typeof item === 'number' || /^\d+$/.test(String(item).trim())) k = Number(item) - 1;
    else {
      const q = norm(item);
      const names = (l) => [l.n, l.fr, l.args?.name, l.args?.nameEn].filter(Boolean).map(norm);
      k = lines.findIndex((l) => names(l).includes(q));
      if (k < 0) {
        const m = lines.map((l, i) => [l, i]).filter(([l]) => names(l).some((x) => x.includes(q)));
        if (m.length === 1) k = m[0][1];
        else if (m.length > 1) throw localError(400, 'ambiguous', L(`Plusieurs articles pour « ${item} » : ${list(m.map(([l, i]) => `${i + 1}. ${lineName(l)}`))}.`, `Several items match "${item}": ${list(m.map(([l, i]) => `${i + 1}. ${lineName(l)}`))}.`));
      }
    }
    if (k < 0 || k >= lines.length) throw localError(404, 'not_found', L('Cet article n’est pas dans la boutique (vois list_shops).', 'This item is not in the shop (see list_shops).'));
    let cid = character_id;
    if (!cid) {
      const mine = characters.list(ctx, actor, { owner: 'me', status: 'active' });
      if (mine.length !== 1) throw localError(400, 'bad_request', mine.length ? L(`Pour quel personnage ? Donne character_id : ${list(mine.map((c) => `${c.name} (\`${c.id}\`)`))}.`, `For which character? Give character_id: ${list(mine.map((c) => `${c.name} (\`${c.id}\`)`))}.`) : L('Tu n’as aucun personnage actif dans cette campagne.', 'You have no active character in this campaign.'));
      cid = mine[0].id;
    }
    const r = await shops.buy(ctx, actor, shop_id, { i: k, qty, characterId: cid });
    const line = r.shop?.data?.lines?.[k] || lines[k];
    const text = [actionText(r, { lang, action: 'buy', characterId: cid }), '', `- ${lineName(line)}${C}${stockText(line)}`, F.charLine(r.character)].join('\n');
    return ok(text, { sale: { shopId: shop_id, item: k + 1, qty, cp: r.sale?.cp ?? null, characterId: cid, remaining: shops.remainingQty(line) } });
  });

  // ============================================================================================ tables du MJ
  const tablesOf = (actor) => entries.list(ctx, actor, { type: 'table', limit: 200, full: true }).items;

  tool('list_tables', { hints: RO, description: D.list_tables, input: { campaign: campaignArg } },
  async ({ campaign }) => {
    const actor = actorIn(campaign);
    const items = tablesOf(actor).map((e) => ({ id: e.id, title: e.title, die: dieOf(e.data?.rows || []), rows: (e.data?.rows || []).length, visibility: e.visibility, owner: e.mine ? null : e.ownerName }));
    const out = [`# ${L('Tables aléatoires', 'Random tables')} (${items.length})`, ''];
    for (const x of items) out.push(`- **${F.title(x.title)}** — d${x.die} · ${L(`${x.rows} lignes`, `${x.rows} rows`)} · ${F.visL(x.visibility)} · ${x.owner ? `${L('par', 'by')} ${x.owner}` : L('à toi', 'yours')} — id \`${x.id}\``);
    if (!items.length) out.push(L('Aucune table lisible.', 'No readable table.'));
    return ok(out.join('\n'), { tables: items });
  });

  tool('roll_table', { hints: ADD, description: D.roll_table,
    input: {
      table: z.string().min(1).max(200).describe(D.rt_table),
      post: z.enum(['no', 'group', 'gm', 'private']).default('no').describe(D.rt_post),
      campaign: campaignArg,
    } },
  async ({ table, post, campaign }) => {
    let actor = null, tbl = null;
    try { actor = actorForEntry(table, campaign); const e = entries.get(ctx, actor, table); if (e.type === 'table') tbl = e; } catch { actor = null; }
    if (!actor) actor = actorIn(campaign);
    const all = tablesOf(actor);
    if (!tbl) tbl = findTable(all, table);
    if (!tbl) throw localError(404, 'not_found', L(`Table introuvable : « ${table} » (vois list_tables).`, `Table not found: "${table}" (see list_tables).`));
    const r = rollTable(tbl, { tables: all, rng });
    if (!r) throw localError(400, 'bad_request', L('Cette table est vide.', 'This table is empty.'));
    let posted = null;
    if (post !== 'no') {
      const sid = sessions.live(ctx, actor)[0]?.id;
      if (!sid) throw localError(404, 'no_session', L(`Aucune session en cours : le résultat (${r.roll}) n’a pas été ajouté au fil.`, `No session in progress: the result (${r.roll}) was not added to the session log.`));
      posted = sessions.post(ctx, actor, sid, { body: `${tbl.title}${C}${r.text}`.slice(0, 2000), kind: 'note', visibility: post });
    }
    const out = [`**${F.title(tbl.title)}** — d${r.die} → **${r.roll}**${r.row.from !== r.row.to ? ` (${r.row.from}-${r.row.to})` : ''}`, '', F.member(r.text, tbl.mine ? null : tbl.ownerName)];
    if (posted) out.push('', L(`Ajouté au fil de la session (${F.visL(posted.visibility)}).`, `Added to the session log (${F.visL(posted.visibility)}).`));
    return ok(out.join('\n'), { result: { tableId: tbl.id, roll: r.roll, die: r.die, text: r.text, posted: posted ? { id: posted.id, visibility: posted.visibility } : null } });
  });

  // ============================================================================================ monstres maison (MJ)
  const pairArg = z.array(z.object({ name: z.string().max(160), text: z.string().max(6000), name_fr: z.string().max(160).optional() })).max(40).optional();
  const abilArg = z.number().int().min(1).max(30).optional();

  tool('create_monster', { hints: ADD, description: D.create_monster,
    input: {
      monster_id: z.string().max(80).optional().describe(D.cm_id),
      name: z.string().min(1).max(120).describe(D.cm_name), name_fr: z.string().max(120).optional().describe(D.cm_nameFr), description: z.string().max(20000).optional().describe(D.cm_desc),
      size: z.string().max(20).optional().describe(D.cm_size), type: z.string().max(60).optional().describe(D.cm_type), alignment: z.string().max(60).optional().describe(D.cm_align),
      ac: z.number().int().min(0).max(50).describe(D.cm_ac), hp: z.number().int().min(1).max(10000).describe(D.cm_hp), hit_dice: z.string().max(40).optional().describe(D.cm_hd), speed: z.string().max(160).optional().describe(D.cm_speed),
      abilities: z.object({ str: abilArg, dex: abilArg, con: abilArg, int: abilArg, wis: abilArg, cha: abilArg }).optional().describe(D.cm_abilities),
      saves: z.string().max(300).optional().describe(D.cm_saves), skills: z.string().max(300).optional().describe(D.cm_skills), senses: z.string().max(300).optional().describe(D.cm_senses), languages: z.string().max(300).optional().describe(D.cm_langs),
      cr: z.union([z.number().min(0).max(30), z.string().max(8)]).describe(D.cm_cr), xp: z.number().int().min(0).max(1000000).optional().describe(D.cm_xp),
      vulnerabilities: z.string().max(300).optional().describe(D.cm_vul), resistances: z.string().max(300).optional().describe(D.cm_res), immunities: z.string().max(300).optional().describe(D.cm_imm), condition_immunities: z.string().max(300).optional().describe(D.cm_ci),
      traits: pairArg.describe(D.cm_traits), actions: pairArg.describe(D.cm_actions), bonus_actions: pairArg.describe(D.cm_bonus), reactions: pairArg.describe(D.cm_reactions), legendary_actions: pairArg.describe(D.cm_legendary),
      published: z.boolean().default(false).describe(D.cm_published),
      campaign: campaignArg,
    } },
  async (a) => {
    const actor = actorIn(a.campaign);
    gmOnly(actor);
    const pairs = (x) => (x || []).map((p) => undef({ n: p.name, d: p.text, fr: p.name_fr || undefined }));
    const data = undef({
      n: a.name, fr: a.name_fr || '', d: a.description || '', sz: a.size || 'Medium', ty: a.type || '', al: a.alignment || '', ac: a.ac, hp: a.hp, hd: a.hit_dice || '', spd: a.speed || '',
      ab: ['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) => a.abilities?.[k] ?? 10), sv: a.saves || '', sk: a.skills || '', sen: a.senses || '', lng: a.languages || '',
      cr: typeof a.cr === 'string' ? a.cr.trim() : a.cr, xp: a.xp, vul: a.vulnerabilities || '', res: a.resistances || '', imm: a.immunities || '', ci: a.condition_immunities || '',
      tr: pairs(a.traits), ac_: pairs(a.actions), ba: pairs(a.bonus_actions), re: pairs(a.reactions), la: pairs(a.legendary_actions),
    });
    let res;
    if (a.monster_id) {
      const row = homebrew.byRef(ctx, actor, 'monstre', a.monster_id) || (() => { try { return homebrew.get(ctx, actor, a.monster_id); } catch { return null; } })();
      if (!row || row.kind !== 'monstre') throw localError(404, 'not_found', L('Monstre maison introuvable.', 'Homebrew monster not found.'));
      res = homebrew.update(ctx, actor, row.id, { data, published: a.published });
    } else res = homebrew.create(ctx, actor, { kind: 'monstre', data, published: a.published });
    const m = res.data;
    const named = (list) => list.map((p) => (Array.isArray(p) ? p[0] : p.n)).filter(Boolean);
    const blocks = [[L('Traits', 'Traits'), m.tr], [L('Actions', 'Actions'), m.ac_], [L('Actions bonus', 'Bonus Actions'), m.ba], [L('Réactions', 'Reactions'), m.re], [L('Actions légendaires', 'Legendary Actions'), m.la]].filter(([, x]) => x?.length);
    const out = [`**${monsterLabel(m)}** — ${a.monster_id ? L('monstre maison remplacé', 'homebrew monster replaced') : L('monstre maison créé', 'homebrew monster created')} · id \`${m.id}\` · ${res.published ? L('publié (visible des joueurs dans le compendium)', 'published (players see it in the compendium)') : L('non publié (MJ seul)', 'not published (GM only)')}`,
      '', `- ${[m.sz, m.ty].filter(Boolean).join(' ')}${m.al ? `, ${m.al}` : ''}`,
      `- ${L('FP', 'CR')} ${crLabel(m.cr)} (${numText(m.xp, lang)} XP) · ${L('CA', 'AC')} ${m.ac} · ${L('PV', 'HP')} ${m.hp}${m.hd ? ` (${m.hd})` : ''}${m.spd ? ` · ${m.spd}` : ''}`,
      `- ${['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'].map((k, i) => `${k} ${m.ab[i]}`).join(' · ')} · ${L('initiative', 'Initiative')} ${m.init >= 0 ? '+' : ''}${m.init}`];
    for (const [h, x] of blocks) out.push(`- ${h}${C}${list(named(x))}`);
    out.push('', L(`Pour une rencontre : prepare_encounter avec monster « ${m.id} ».`, `For an encounter: prepare_encounter with monster "${m.id}".`));
    return ok(out.join('\n'), { monster: { id: m.id, homebrewId: res.id, name: m.n, cr: m.cr, xp: m.xp, ac: m.ac, hp: m.hp, published: res.published } });
  });

  // ============================================================================================ rencontres (MJ)
  /**
   * Compagnie pour le budget : party_levels donnés ; sinon les personnages de la séance en cours (inscrits, ou ceux des
   * joueurs présents) ; sinon un personnage actif par joueur (celui qu'il a choisi, comme l'appli).
   */
  function partyOf(actor, levels) {
    if (levels?.length) return { size: levels.length, level: Math.round(levels.reduce((x, y) => x + y, 0) / levels.length), levels: [...levels], names: [] };
    const gms = gmIds(actor);
    const pcs = characters.list(ctx, actor, { status: 'active' }).filter((c) => !gms.has(c.ownerId));
    const live = sessions.live(ctx, actor)[0];
    let pick = [];
    if (live) {
      const users = new Set(Array.isArray(live.data?.present) ? live.data.present : []);
      const listed = new Set(Array.isArray(live.data?.characters) ? live.data.characters : []);
      pick = pcs.filter((c) => listed.has(c.id) || users.has(c.ownerId));
    }
    if (!pick.length) {
      const byOwner = new Map();
      for (const c of pcs) if (!byOwner.has(c.ownerId) || (c.active && !byOwner.get(c.ownerId).active)) byOwner.set(c.ownerId, c);
      pick = [...byOwner.values()];
    }
    const lv = pick.map((c) => Math.min(20, Math.max(1, Number(c.level) || 1)));
    return { size: lv.length, level: lv.length ? Math.round(lv.reduce((x, y) => x + y, 0) / lv.length) : 1, levels: lv, names: pick.map((c) => c.name) };
  }
  const srdOf = (l) => (typeof l?.srd === 'object' ? l.srd?.id : l?.srd) || null;
  function recsOf(actor, lines) {
    const m = new Map();
    for (const l of lines) { const id = srdOf(l); if (id && !m.has(id)) { const rec = monsterRec(actor, id); if (rec) m.set(id, rec); } }
    return m;
  }
  /** Total d'XP, difficulté indicative (si la table de budget figure dans les données de règles) et texte. */
  function encounterSummary(actor, data) {
    const lines = Array.isArray(data?.monsters) ? data.monsters : [];
    const byId = recsOf(actor, lines);
    const xp = totalXp(lines.map((l) => ({ ...l, srd: srdOf(l) })), byId);
    const party = data?.party && Number(data.party.size) ? data.party : null;
    const lv = party ? (Array.isArray(party.levels) && party.levels.length === Number(party.size) ? party.levels : Array.from({ length: Number(party.size) }, () => Number(party.level) || 1)) : [];
    let table = null;
    // la table « XP Budget per Character » est rangée avec les outils du MJ (srd-regles.json, k: 'outil') : l'appli lit tout le fichier
    try { const ruleset = srd.rulesetFor(ctx, actor.campaignId); table = budgetTable([...srd.all(ctx, 'outil', { ruleset }), ...srd.all(ctx, 'regle', { ruleset })]); } catch { table = null; }
    const budget = table && lv.length ? partyBudget(table, lv) : null;
    const diff = difficulty(xp, budget);
    const creatures = lines.map((l) => { const rec = byId.get(srdOf(l)); return `${l.name || monsterLabel(rec)} ×${Math.max(0, Number(l.count) || 0)}`; });
    return { xp, count: creatureCount(lines), diff, budget, lines, byId, party, creatures };
  }
  const diffText = (s) => (s.diff ? `${L('difficulté', 'difficulty')} ${L(DIFF[s.diff][0], DIFF[s.diff][1])} ${L(`pour ${s.party.size} personnage(s)`, `for ${s.party.size} character(s)`)} (${L('budget', 'budget')} ${numText(s.budget.low, lang)} / ${numText(s.budget.moderate, lang)} / ${numText(s.budget.high, lang)} XP)` : '');
  const STATUS = { ready: ['prête', 'ready'], used: ['jouée', 'used'] };

  tool('list_encounters', { hints: RO, description: D.list_encounters,
    input: { encounter_id: z.string().max(64).optional().describe(D.le_enc), campaign: campaignArg } },
  async ({ encounter_id, campaign }) => {
    if (!encounter_id) {
      const actor = actorIn(campaign);
      gmOnly(actor);
      const items = entries.list(ctx, actor, { type: 'encounter', owner: 'me', limit: 100, full: true }).items.map((e) => {
        const s = encounterSummary(actor, e.data);
        return { id: e.id, title: e.title, status: e.data?.status === 'used' ? 'used' : 'ready', xp: s.xp, creatures: s.count, difficulty: s.diff, text: s.creatures };
      });
      const out = [`# ${L('Rencontres', 'Encounters')} (${items.length})`, ''];
      for (const x of items) out.push(`- **${F.title(x.title)}** — ${L(STATUS[x.status][0], STATUS[x.status][1])} · ${list(x.text)} · ${numText(x.xp, lang)} XP${x.difficulty ? ` · ${L(DIFF[x.difficulty][0], DIFF[x.difficulty][1])}` : ''} — id \`${x.id}\``);
      if (!items.length) out.push(L('Aucune rencontre préparée : prepare_encounter pour en créer une.', 'No prepared encounter: create one with prepare_encounter.'));
      return ok(out.join('\n'), { encounters: items.map(({ text: _text, ...x }) => x) });
    }
    const actor = actorForEntry(encounter_id, campaign);
    gmOnly(actor);
    const e = entries.get(ctx, actor, encounter_id);
    if (e.type !== 'encounter') throw localError(400, 'bad_request', L('Cette entrée n’est pas une rencontre.', 'This entry is not an encounter.'));
    const s = encounterSummary(actor, e.data);
    const out = [`# ${F.title(e.title)}`, '', `- ${L(STATUS[e.data?.status === 'used' ? 'used' : 'ready'][0], STATUS[e.data?.status === 'used' ? 'used' : 'ready'][1])} · ${numText(s.xp, lang)} XP · ${L(`${s.count} créature(s)`, `${s.count} creature(s)`)}${s.diff ? ` · ${diffText(s)}` : ''} · id \`${e.id}\``, '', `## ${L('Créatures', 'Creatures')}`];
    for (const l of s.lines) {
      const rec = s.byId.get(srdOf(l));
      out.push(`- **${l.name || monsterLabel(rec)}** ×${Number(l.count) || 0} — ${L('PV', 'HP')} ${l.hp ?? rec?.hp ?? '?'} · ${L('CA', 'AC')} ${l.ac ?? rec?.ac ?? '?'}${rec ? ` · ${L('FP', 'CR')} ${crLabel(rec.cr)}` : ''}${l.hidden ? ` · ${L('cachée', 'hidden')}` : ''}${srdOf(l) ? ` · \`${srdOf(l)}\`` : ''}`);
    }
    if (e.data?.notes) out.push('', `## ${L('Notes', 'Notes')}`, '', F.member(F.clip(e.data.notes, 6000), e.ownerName));
    return ok(out.join('\n'), { encounter: { id: e.id, title: e.title, status: e.data?.status || 'ready', xp: s.xp, difficulty: s.diff, monsters: s.lines } });
  });

  tool('prepare_encounter', { hints: ADD, description: D.prepare_encounter,
    input: {
      encounter_id: z.string().max(64).optional().describe(D.le_enc),
      title: z.string().min(1).max(200).describe(D.pe_title),
      monsters: z.array(z.object({
        monster: z.string().max(120).optional(), name: z.string().max(70).optional(), count: z.number().int().min(1).max(30).default(1),
        hp: z.number().int().min(1).max(9999).optional(), ac: z.number().int().min(0).max(40).optional(), xp: z.number().int().min(0).max(1000000).optional(), hidden: z.boolean().optional(),
      })).min(1).max(30).describe(D.pe_monsters),
      notes: z.string().max(20000).optional().describe(D.pe_notes),
      party_levels: z.array(z.number().int().min(1).max(20)).min(1).max(12).optional().describe(D.pe_levels),
      campaign: campaignArg,
    } },
  async ({ encounter_id, title, monsters, notes, party_levels, campaign }) => {
    const actor = encounter_id ? actorForEntry(encounter_id, campaign) : actorIn(campaign);
    gmOnly(actor);
    const prev = encounter_id ? entries.get(ctx, actor, encounter_id) : null;
    if (prev && prev.type !== 'encounter') throw localError(400, 'bad_request', L('Cette entrée n’est pas une rencontre.', 'This entry is not an encounter.'));
    const lines = monsters.map((x) => {
      if (x.monster) {
        const rec = findMonster(actor, x.monster);
        return undef({ srd: rec.id, name: x.name || rec.n, count: x.count, hp: x.hp ?? rec.hp, ac: x.ac ?? rec.ac, hidden: x.hidden ? true : undefined });
      }
      if (!x.name) throw localError(400, 'bad_request', L('Chaque créature demande monster (identifiant ou nom) ou name (créature libre).', 'Each creature needs monster (id or name) or name (custom creature).'));
      return undef({ srd: null, name: x.name, count: x.count, hp: x.hp ?? 1, ac: x.ac ?? 10, xp: x.xp || undefined, hidden: x.hidden ? true : undefined });
    });
    const p = partyOf(actor, party_levels);
    const data = { ...(prev?.data || {}), monsters: lines, notes: notes ?? prev?.data?.notes ?? '', party: { size: p.size, level: p.level, ...(p.levels.length === p.size ? { levels: p.levels } : {}) }, status: prev?.data?.status === 'used' ? 'used' : 'ready' };
    const e = prev ? entries.update(ctx, actor, prev.id, { title, data }) : entries.create(ctx, actor, { type: 'encounter', title, visibility: 'private', data });
    const s = encounterSummary(actor, data);
    const out = [`**${F.title(e.title)}** — ${prev ? L('rencontre mise à jour', 'encounter updated') : L('rencontre préparée (privée)', 'encounter prepared (private)')} · id \`${e.id}\``, '',
      `- ${list(s.creatures)}`, `- ${numText(s.xp, lang)} XP${s.diff ? ` · ${diffText(s)}` : p.size ? ` · ${L(`compagnie : ${p.size} personnage(s), niveau moyen ${p.level}`, `party: ${p.size} character(s), average level ${p.level}`)}` : ''}`];
    if (p.names.length) out.push(`- ${L('Compagnie', 'Party')}${C}${list(p.names)}`);
    out.push('', L('La lancer : start_encounter (après accord du MJ).', 'To launch it: start_encounter (after the GM agrees).'));
    return ok(out.join('\n'), { encounter: { id: e.id, title: e.title, xp: s.xp, difficulty: s.diff, monsters: lines, party: data.party } });
  });

  /** Personnages joueurs par identifiant ou par nom (personnages actifs des joueurs de la campagne). */
  function playerCharIds(actor, names) {
    const chars = rollrequests.playerChars(ctx, actor.campaignId);
    return (names || []).map((q) => {
      if (chars.has(q)) return q;
      const m = [...chars.values()].filter((c) => norm(c.name) === norm(q));
      if (m.length === 1) return m[0].id;
      throw localError(400, 'bad_request', L(`Personnage joueur inconnu : « ${q} ». Personnages : ${list([...chars.values()].map((c) => `${c.name} (\`${c.id}\`)`)) || '—'}.`, `Unknown player character: "${q}". Characters: ${list([...chars.values()].map((c) => `${c.name} (\`${c.id}\`)`)) || '—'}.`));
    });
  }
  const combatLines = (cb) => (cb.order || []).map((c, i) => `${i + 1}. **${c.name}** — ${L('init.', 'init.')} ${c.init ?? '?'}${c.hp?.max != null ? ` · ${L('PV', 'HP')} ${c.hp.current}/${c.hp.max}` : ''}${c.ac != null && typeof c.ac !== 'object' ? ` · ${L('CA', 'AC')} ${c.ac}` : ''}${c.hidden ? ` · ${L('caché', 'hidden')}` : ''}`);

  tool('start_encounter', { hints: EDIT, description: D.start_encounter,
    input: {
      encounter_id: z.string().min(1).max(64).describe(D.le_enc),
      hidden: z.boolean().optional().describe(D.se_hidden),
      merge: z.boolean().optional().describe(D.se_merge),
      characters: z.array(z.string().min(1).max(80)).max(20).optional().describe(D.se_chars),
      campaign: campaignArg,
    } },
  async ({ encounter_id, hidden, merge, characters: chars, campaign }) => {
    const actor = actorForEntry(encounter_id, campaign);
    gmOnly(actor);
    const e = entries.get(ctx, actor, encounter_id);
    if (e.type !== 'encounter') throw localError(400, 'bad_request', L('Cette entrée n’est pas une rencontre.', 'This entry is not an encounter.'));
    // vérifications du connecteur (messages pour Claude) ; le lancement lui-même : services/encounters.js (commun avec
    // « Lancer la rencontre » d'une salle de donjon)
    const lines = Array.isArray(e.data?.monsters) ? e.data.monsters : [];
    const list2 = encounterCombatants(lines, { srd: recsOf(actor, lines), lang: tableLang(actor), rng: () => 10 });
    if (!list2.length) throw localError(400, 'bad_request', L('Cette rencontre n’a aucune créature.', 'This encounter has no creature.'));
    const pcIds = playerCharIds(actor, chars);
    const cur = combatSvc.current(ctx, actor);
    if (cur && !merge) throw localError(409, 'conflict', L(`Un combat est déjà en cours (« ${cur.name || '—'} », round ${cur.round || 1}) : rien n’a été lancé. Avec l’accord du MJ, rappelle start_encounter avec merge à true pour y ajouter les ${list2.length} créatures.`, `A combat is already running ("${cur.name || '—'}", round ${cur.round || 1}): nothing was launched. If the GM agrees, call start_encounter again with merge set to true to add the ${list2.length} creatures to it.`));
    const { combat } = await encounters.launch(ctx, actor, e.id, { hidden, merge, characterIds: pcIds });
    const out = [`**${F.title(e.title)}** — ${cur ? L(`${list2.length} créature(s) ajoutée(s) au combat en cours`, `${list2.length} creature(s) added to the running combat`) : L(`combat lancé avec ${list2.length} créature(s)`, `combat started with ${list2.length} creature(s)`)} (id \`${combat.id}\`)`, '', ...combatLines(combat)];
    if (pcIds.length) out.push('', L('Les joueurs lancent leur initiative dans l’appli.', 'Players roll their own initiative in the app.'));
    out.push('', L('Ensuite : get_combat pour suivre le combat, place_on_board (combatant) pour poser les jetons.', 'Next: get_combat to follow the combat, place_on_board (combatant) to place the pieces.'));
    return ok(out.join('\n'), { combat: { id: combat.id, name: combat.name, round: combat.round, order: (combat.order || []).map((c) => ({ id: c.id, name: c.name, init: c.init, kind: c.kind, hidden: !!c.hidden })) } });
  });

  // ============================================================================================ plateau d'une carte
  tool('place_on_board', { hints: EDIT, description: D.place_on_board,
    input: {
      map_id: z.string().min(1).max(64).describe(D.pb_map),
      add: z.array(z.object({
        name: z.string().max(60).optional(), cell: z.string().min(1).max(8), kind: z.enum(PIECE_KINDS).optional().describe(D.pb_kind), size: z.enum(SIZE_IDS).optional().describe(D.pb_size),
        hidden: z.boolean().optional(), color: z.enum(COLOR_IDS).optional().describe(D.pb_color), combatant: z.string().max(80).optional(), character_id: z.string().max(64).optional(), monster: z.string().max(80).optional(), note: z.string().max(500).optional(),
      })).max(60).optional().describe(D.pb_add),
      move: z.array(z.object({ piece: z.string().min(1).max(80), cell: z.string().min(1).max(8) })).max(60).optional().describe(D.pb_move),
      remove: z.array(z.string().min(1).max(80)).max(300).optional().describe(D.pb_remove),
      reveal: z.array(z.string().min(1).max(80)).max(300).optional().describe(D.pb_reveal),
      campaign: campaignArg,
    } },
  async ({ map_id, add, move, remove, reveal, campaign }) => {
    const actor = actorForEntry(map_id, campaign);
    const e = entries.get(ctx, actor, map_id);
    if (e.type !== 'map') throw localError(400, 'bad_request', L('Cette entrée n’est pas une carte.', 'This entry is not a map.'));
    if (!hasGrid(e.data)) throw localError(400, 'bad_request', L('Cette carte n’a pas de grille : pose les jetons depuis l’appli.', 'This map has no grid: place pieces in the app.'));
    const g = gridInfo(e.data.grid);
    const idx = cellIndexer(g);
    const at = (name, size) => {
      const i = idx(name);
      if (i < 0) throw localError(400, 'bad_request', L(`Case inconnue « ${name} » (de ${cellName(g, 0)} à ${cellName(g, g.n - 1)}).`, `Unknown cell "${name}" (from ${cellName(g, 0)} to ${cellName(g, g.n - 1)}).`));
      const [x, y] = cellCenter(g, i);
      return snapToken(g, x, y, size) || [x, y];
    };
    const view = boardSvc.get(ctx, actor, map_id);
    const piece = (q) => {
      const toks = view.board.tokens || [];
      const byId = toks.find((t) => t.id === q);
      if (byId) return byId;
      const m = toks.filter((t) => norm(t.name) === norm(q));
      if (m.length === 1) return m[0];
      throw localError(m.length ? 400 : 404, m.length ? 'ambiguous' : 'not_found', m.length ? L(`Plusieurs jetons « ${q} » : donne leur identifiant (${list(m.map((t) => `\`${t.id}\``))}).`, `Several pieces named "${q}": give their id (${list(m.map((t) => `\`${t.id}\``))}).`) : L(`Aucun jeton « ${q} » sur ce plateau.`, `No piece "${q}" on this board.`));
    };
    // tout est vérifié avant la première écriture (une case ou un nom faux n'écrit rien)
    const cb = add?.some((a) => a.combatant) ? combatSvc.current(ctx, actor) : null;
    const combatant = (q) => {
      if (!cb) throw localError(404, 'no_combat', L('Aucun combat en cours.', 'No combat is running.'));
      const m = (cb.order || []).filter((c) => c.id === q || norm(c.name) === norm(q));
      if (m.length !== 1) throw localError(400, 'bad_request', L(`Combattant inconnu ou ambigu : « ${q} » (get_combat).`, `Unknown or ambiguous combatant: "${q}" (get_combat).`));
      return m[0];
    };
    const tokens = (add || []).map((a) => {
      const fighter = a.combatant ? combatant(a.combatant) : null;
      const rec = a.monster ? findMonster(actor, a.monster) : null;
      // taille du bloc de stats : le monstre donné, ou celui du combattant (un Goblin Boss est Petit)
      const ofSize = rec || (fighter?.srd?.id ? monsterRec(actor, fighter.srd.id) : null);
      const size = a.size || (ofSize ? sizeFromSrd(ofSize.sz) : 'M');
      const [x, y] = at(a.cell, size);
      let t;
      if (fighter) {
        t = tokenFromCombatant(fighter, { id: newId(), x, y, size });
        if (!t) throw localError(400, 'bad_request', L('Les actions de repaire n’ont pas de jeton.', 'Lair actions have no piece.'));
      } else {
        t = { id: newId(), k: a.character_id ? 'pc' : rec ? 'monster' : 'marker', name: '', x, y, size };
        if (a.character_id) {
          const ch = characters.get(ctx, actor, a.character_id);
          Object.assign(t, { charId: ch.id, ctrl: ch.ownerId, color: playerColor(ch.ownerId), name: ch.name });
        }
        if (rec) { t.srd = rec.id; t.name = t.name || monsterName(rec, tableLang(actor)); }
      }
      if (a.name) t.name = a.name;
      if (a.kind) t.k = a.kind;
      if (a.hidden) t.hidden = true;
      if (a.color) t.color = a.color;
      if (a.note) t.note = a.note;
      return t;
    });
    const moves = (move || []).map((m) => { const t = piece(m.piece); const [x, y] = at(m.cell, t.size); return { id: t.id, x, y }; });
    const removeIds = (remove || []).map((q) => piece(q).id);
    const revealIds = (reveal || []).map((q) => piece(q).id);
    if (!tokens.length && !moves.length && !removeIds.length && !revealIds.length) throw localError(400, 'bad_request', L('Rien à faire : donne add, move, remove ou reveal (get_map montre le plateau).', 'Nothing to do: give add, move, remove or reveal (get_map shows the board).'));
    if (tokens.length) boardSvc.op(ctx, actor, map_id, { op: 'add', tokens });
    for (const m of moves) boardSvc.op(ctx, actor, map_id, { op: 'move', ...m });
    if (removeIds.length) boardSvc.op(ctx, actor, map_id, { op: 'remove', ids: removeIds });
    if (revealIds.length) boardSvc.op(ctx, actor, map_id, { op: 'reveal', ids: revealIds });
    const after = boardSvc.get(ctx, actor, map_id);
    const done = [tokens.length && L(`${tokens.length} posé(s)`, `${tokens.length} placed`), moves.length && L(`${moves.length} déplacé(s)`, `${moves.length} moved`), removeIds.length && L(`${removeIds.length} retiré(s)`, `${removeIds.length} removed`), revealIds.length && L(`${revealIds.length} révélé(s)`, `${revealIds.length} revealed`)].filter(Boolean);
    const out = [`**${F.title(e.title)}** — ${L('jetons', 'pieces')}${C}${list(done)}`, '', ...piecesLines(after.board, g, { lang, memberName: memberName(actor), title: F.title })];
    return ok(out.join('\n'), { board: { mapId: map_id, pieces: (after.board.tokens || []).map((t) => ({ id: t.id, name: t.name, kind: t.k, size: t.size, hidden: !!t.hidden })) } });
  });

  // ============================================================================================ demandes de jet
  const checkText = (term) => (term ? T(term.en, term.fr) : '?');
  function checkId(type, q) {
    const n = norm(q);
    if (type === 'skill') {
      const s = SKILLS.find((x) => x.id === n || norm(x.en) === n || norm(x.fr) === n);
      if (!s) throw localError(400, 'bad_request', L(`Compétence inconnue « ${q} ». Compétences : ${list(SKILLS.map((x) => x.id))}.`, `Unknown skill "${q}". Skills: ${list(SKILLS.map((x) => x.id))}.`));
      return s.id;
    }
    const a = ABILITIES.find((x) => x.id === n || norm(x.en) === n || norm(x.fr) === n || norm(x.abbr?.en) === n || norm(x.abbr?.fr) === n);
    if (!a) throw localError(400, 'bad_request', L(`Caractéristique inconnue « ${q} » (str, dex, con, int, wis, cha).`, `Unknown ability "${q}" (str, dex, con, int, wis, cha).`));
    return a.id;
  }

  tool('request_roll', { hints: ADD, description: D.request_roll,
    input: {
      check: z.enum(['skill', 'save', 'ability']).describe(D.rq_check),
      check_id: z.string().min(1).max(40).describe(D.rq_id),
      characters: z.array(z.string().min(1).max(80)).max(20).optional().describe(D.rq_chars),
      dc: z.number().int().min(1).max(40).optional().describe(D.rq_dc),
      show_dc: z.boolean().default(false).describe(D.rq_show),
      mode: z.enum(['adv', 'dis']).optional().describe(D.rq_mode),
      secret: z.boolean().default(false).describe(D.rq_secret),
      note: z.string().max(120).optional().describe(D.rq_note),
      campaign: campaignArg,
    } },
  async ({ check, check_id, characters: chars, dc, show_dc, mode, secret, note, campaign }) => {
    const actor = actorIn(campaign);
    meneJets(actor);
    const id = checkId(check, check_id);
    const targets = chars?.length ? playerCharIds(actor, chars) : 'present';
    const r = rollrequests.create(ctx, actor, undef({ check: { type: check, id }, targets, dc, showDc: show_dc, mode, secret, note }));
    const bits = [r.dc != null ? `${L('DD', 'DC')} ${r.dc} (${r.showDc ? L('montré', 'shown') : L('caché', 'hidden')})` : L('sans DD', 'no DC'), r.mode ? (r.mode === 'adv' ? T('Advantage', 'Avantage') : T('Disadvantage', 'Désavantage')) : null, r.secret ? L('secret (MJ seul)', 'secret (GM only)') : L('public', 'public')].filter(Boolean);
    const out = [`**${checkText(r.term)}** — ${L('demandé à', 'asked of')} ${list(r.targets.map((x) => x.name))}`, `- ${bits.join(' · ')} · id \`${r.id}\``, '', L('Les joueurs sont prévenus et répondent dans l’appli ; list_roll_requests montre les réponses.', 'Players are notified and answer in the app; list_roll_requests shows the answers.')];
    return ok(out.join('\n'), { request: { id: r.id, check: r.check, dc: r.dc, showDc: r.showDc, mode: r.mode, secret: r.secret, targets: r.targets.map((x) => ({ characterId: x.characterId, name: x.name })) } });
  });

  tool('list_roll_requests', { hints: RO, description: D.list_roll_requests, input: { campaign: campaignArg } },
  async ({ campaign }) => {
    const actor = actorIn(campaign);
    const items = rollrequests.list(ctx, actor);
    const out = [`# ${L('Demandes de jet', 'Roll requests')} (${items.length})`, ''];
    for (const r of items) {
      const head = [r.open ? L('ouverte', 'open') : L('close', 'closed'), r.dc != null ? `${L('DD', 'DC')} ${r.dc}${actor.isGm && !r.showDc ? ` (${L('caché', 'hidden')})` : ''}` : null, r.mode ? (r.mode === 'adv' ? T('Advantage', 'Avantage') : T('Disadvantage', 'Désavantage')) : null, r.secret ? L('secret', 'secret') : null].filter(Boolean);
      out.push(`## ${checkText(r.term)} — ${head.join(' · ')} — id \`${r.id}\``);
      if (r.note) out.push(F.member(r.note, null));
      for (const tgt of r.targets) {
        const a = r.answers.find((x) => x.characterId === tgt.characterId);
        out.push(`- ${tgt.name}${C}${a ? `${a.total ?? '?'}${a.nat != null ? ` (d20 ${a.nat})` : ''}${a.success === true ? ` — ${L('réussi', 'success')}` : a.success === false ? ` — ${L('raté', 'failure')}` : ''}` : L('pas encore répondu', 'no answer yet')}${!actor.isGm && !a && r.open && tgt.mine !== false ? ` → roll_dice \`${JSON.stringify({ character_id: tgt.characterId, request_id: r.id })}\`` : ''}`);
      }
      out.push('');
    }
    if (!items.length) out.push(actor.isGm ? L('Aucune demande ouverte ni récente.', 'No open or recent request.') : L('Aucune demande de jet pour tes personnages.', 'No roll request for your characters.'));
    return ok(out.join('\n').trimEnd(), { requests: items.map((r) => ({ id: r.id, check: r.check, open: r.open, dc: r.dc, targets: r.targets, answers: r.answers })) });
  });

  tool('close_roll_request', { hints: { ...EDIT, destructiveHint: false, idempotentHint: true }, description: D.close_roll_request,
    input: { request_id: z.string().min(1).max(64).describe(D.cr_id), campaign: campaignArg } },
  async ({ request_id, campaign }) => {
    const actor = actorIn(campaign);
    meneJets(actor);
    const r = rollrequests.close(ctx, actor, request_id);
    return ok(L(`**${checkText(r.term)}** — demande close (${r.answers.length}/${r.targets.length} réponse(s)).`, `**${checkText(r.term)}** — request closed (${r.answers.length}/${r.targets.length} answer(s)).`), { request: { id: r.id, open: r.open } });
  });
}
