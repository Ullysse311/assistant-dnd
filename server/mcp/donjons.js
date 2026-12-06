/* 2.4 (lot 4, M6 + M8) : connecteur Claude, salles de donjon et pièges (MJ). La logique est celle de l'appli :
   services/dungeon.js (catalogue, pièges posés, jeton caché) et shared/traps.js, shared/rooms.js ; rien n'est recopié.
   - list_traps : pièges du SRD de la version de règles de la campagne et pièges maison ; un piège en détail (tranches,
     DD de détection et de désamorçage) ; ceux posés sur une carte.
   - place_trap : pose un piège dans une salle ou sur une case (tranche selon le niveau du groupe, jeton caché).
   - get_room : salles d'une carte, ou la fiche d'une salle (texte à lire, description, rencontre, trésor, pièges). */
import { z } from 'zod';
import * as entries from '../services/entries.js';
import * as dungeon from '../services/dungeon.js';
import { gridInfo, cellName, hasGrid, roomCells, rleDecode, REV_CODES } from '../../shared/mapdata.js';
import { roomById, newRoomId } from '../../shared/rooms.js';
import { tierOf, checkDc, checkRequest } from '../../shared/traps.js';
import { checkTerm } from '../../shared/rollrequest.js';
import { DAMAGE_TYPES, CONDITIONS } from '../../shared/i18n-terms.js';
import { cellIndexer } from './board-text.js';

export const TITLES_DJ = {
  list_traps: { fr: 'Pièges du SRD et maison (MJ)', en: 'SRD and homebrew traps (GM)' },
  place_trap: { fr: 'Poser un piège sur une carte (MJ)', en: 'Place a trap on a map (GM)' },
  get_room: { fr: 'Salles d’une carte de donjon (MJ)', en: 'Rooms of a dungeon map (GM)' },
};
const DESC = {
  en: {
    list_traps: 'GM only: the traps of the campaign’s rules version (SRD 5.2.1: the 8 example traps with their level tiers; SRD 5.1 for a 2014 campaign) and the campaign’s homebrew traps. With trap (id like srd:hidden-pit, hb:…, or name): its trigger, effect, detection and disarm DCs, save and damage for each level tier. With map_id: the traps placed on that map (state, tier, room, cell). Read-only.',
    lt_trap: 'A trap: its id (srd:…, hb:…) or its name', lt_map: 'Id of a map entry: list the traps placed on it',
    place_trap: 'GM only: place a trap on a dungeon map, like “Place a trap” in the app: in a room (by name, number or id) and/or on a cell (named as get_map names them, e.g. C4). The level tier follows the party level unless given; a hidden trap token goes on the board (players never see it). Nothing is rolled and no sheet changes. Ask the GM first.',
    pt_map: 'Id of the map entry', pt_trap: 'The trap: its id (srd:…, hb:…) or its name (list_traps)', pt_room: 'Room: its name, its number (1, 2…) or its id', pt_cell: 'Cell, e.g. C4 (default: a free cell of the room)',
    pt_tier: 'Level tier, 1 to 4 (default: from the party level)', pt_token: 'Put a hidden trap token on the board (default true)', pt_name: 'Displayed name (optional)', pt_note: 'GM note (optional)',
    get_room: 'GM only: the rooms of a dungeon map (name, size, what their sheet holds, traps). With room (name, number or id): its sheet — read-aloud text, GM description, linked encounter, treasure, traps placed there, how much is revealed. Read-only; players never see room sheets.',
    gr_map: 'Id of the map entry', gr_room: 'Room: its name, its number (1, 2…) or its id',
  },
  fr: {
    list_traps: 'Réservé au MJ : les pièges de la version de règles de la campagne (SRD 5.2.1 : les 8 pièges d’exemple avec leurs tranches de niveaux ; SRD 5.1 pour une campagne en règles 2014) et les pièges maison de la campagne. Avec trap (identifiant comme srd:hidden-pit, hb:…, ou nom) : déclencheur, effet, DD de détection et de désamorçage, sauvegarde et dégâts de chaque tranche. Avec map_id : les pièges posés sur cette carte (état, tranche, salle, case). Lecture seule.',
    lt_trap: 'Un piège : son identifiant (srd:…, hb:…) ou son nom', lt_map: 'Identifiant d’une entrée « carte » : liste les pièges qui y sont posés',
    place_trap: 'Réservé au MJ : pose un piège sur une carte de donjon, comme « Poser un piège » dans l’appli : dans une salle (par nom, numéro ou identifiant) et/ou sur une case (nommée comme get_map, par ex. C4). La tranche de niveaux suit le niveau du groupe sauf si elle est donnée ; un jeton de piège caché va sur le plateau (les joueurs ne le voient jamais). Rien n’est lancé et aucune fiche ne change. Demande d’abord au MJ.',
    pt_map: 'Identifiant de l’entrée « carte »', pt_trap: 'Le piège : son identifiant (srd:…, hb:…) ou son nom (list_traps)', pt_room: 'Salle : son nom, son numéro (1, 2…) ou son identifiant', pt_cell: 'Case, par ex. C4 (par défaut : une case libre de la salle)',
    pt_tier: 'Tranche de niveaux, de 1 à 4 (par défaut : d’après le niveau du groupe)', pt_token: 'Poser un jeton de piège caché sur le plateau (vrai par défaut)', pt_name: 'Nom affiché (facultatif)', pt_note: 'Note du MJ (facultative)',
    get_room: 'Réservé au MJ : les salles d’une carte de donjon (nom, taille, contenu de leur fiche, pièges). Avec room (nom, numéro ou identifiant) : sa fiche — texte à lire, description du MJ, rencontre liée, trésor, pièges posés, part révélée. Lecture seule ; les joueurs ne voient jamais les fiches des salles.',
    gr_map: 'Identifiant de l’entrée « carte »', gr_room: 'Salle : son nom, son numéro (1, 2…) ou son identifiant',
  },
};

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Enregistre les outils « salles et pièges » (mêmes aides que registerV3). */
export function registerDungeon(K) {
  const { ctx, lang, T, tool, ok, localError, actorIn, actorForEntry, campaignArg, RO, ADD } = K;
  const D = DESC[lang];
  const L = (fr, en) => (lang === 'en' ? en : fr);
  const C = L(' : ', ': ');
  const gmOnly = (actor) => { if (!actor.isGm) throw localError(403, 'forbidden', L('Réservé au MJ de la campagne.', 'Only the campaign’s GM can do this.')); };
  const tx = (o) => (o ? (lang === 'en' ? o.en : o.fr || o.en) || '' : '');
  const trapLabel = (t) => (t.hb ? t.name : T(t.en, t.fr));
  const dmgTerm = (id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? T(d.en, d.fr) : id; };
  const condTerm = (id) => { const c = CONDITIONS.find((x) => x.id === id); return c ? T(c.en, c.fr) : id; };
  const checkName = (c) => { const tm = checkTerm(checkRequest(c)); return tm ? T(tm.en, tm.fr) : ''; };
  const saveName = (ab) => { const tm = checkTerm({ type: 'save', id: ab }); return tm ? T(tm.en, tm.fr) : ab; };
  const SEV = { nuisance: ['Nuisance', 'Gênant'], deadly: ['Deadly', 'Mortel'] };
  const ST = { armed: ['armé', 'armed'], found: ['repéré', 'found'], disarmed: ['désamorcé', 'disarmed'], spent: ['déclenché', 'sprung'] };
  const levels = (t) => (t?.lv ? L(`niveaux ${t.lv[0]} à ${t.lv[1]}`, `levels ${t.lv[0]}–${t.lv[1]}`) : '');
  const dmgLine = (list) => (list || []).map((x) => `${x.dice ? `${x.avg} (${x.dice})` : x.avg} ${dmgTerm(x.type)}`).join(' + ');

  function mapOf(actor, mapId) {
    const e = entries.get(ctx, actor, mapId);
    if (e.type !== 'map') throw localError(400, 'bad_request', L('Cette entrée n’est pas une carte.', 'This entry is not a map.'));
    return e;
  }
  function findTrap(cat, q) {
    const all = [...cat.items, ...cat.homebrew];
    const hit = all.find((t) => t.ref === q) || all.find((t) => t.id === q) || all.filter((t) => [t.en, t.fr, t.name].some((n) => n && norm(n) === norm(q)));
    const one = Array.isArray(hit) ? (hit.length === 1 ? hit[0] : null) : hit;
    if (one) return one;
    throw localError(404, 'not_found', L(`Aucun piège « ${q} » (list_traps les liste).`, `No trap "${q}" (list_traps lists them).`));
  }
  /** Salle par identifiant, numéro (1, 2… ou « Salle 2 ») ou nom exact. */
  function findRoom(rooms, q) {
    const s = String(q || '').trim();
    const byId = roomById(rooms, s);
    if (byId) return byId;
    const num = s.match(/^(?:salle|room|#)?\s*(\d{1,3})$/i);
    if (num && rooms[Number(num[1]) - 1]) return { room: rooms[Number(num[1]) - 1], k: Number(num[1]) - 1 };
    const named = rooms.map((room, k) => ({ room, k })).filter((x) => x.room.name && norm(x.room.name) === norm(s));
    if (named.length === 1) return named[0];
    throw localError(404, 'not_found', L(`Aucune salle « ${s} » sur cette carte (get_room les liste).`, `No room "${s}" on this map (get_room lists them).`));
  }
  const roomLabel = (r, k) => r.name || L(`Salle ${k + 1}`, `Room ${k + 1}`);
  function revealedOf(e, g, r) {
    const fog = e.data?.fog;
    if (!fog?.on) return 'all';
    let rev = '';
    try { rev = fog.rev ? rleDecode(fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n); } catch { return 'none'; }
    const cells = roomCells(g, r);
    const n = cells.filter((i) => rev[i] === 'r').length;
    return n === 0 ? 'none' : n >= cells.length ? 'all' : 'some';
  }
  const REV = { all: ['révélée', 'revealed'], some: ['en partie révélée', 'partly revealed'], none: ['cachée', 'hidden'] };
  const placedLine = (cat, g, rooms, p) => {
    const t = [...cat.items, ...cat.homebrew].find((x) => x.ref === p.ref);
    const hit = p.room ? roomById(rooms, p.room) : null;
    const where = [hit ? roomLabel(hit.room, hit.k) : '', Number.isInteger(p.x) && g ? cellName(g, p.y * g.cols + p.x) : ''].filter(Boolean).join(', ');
    const tier = t ? tierOf(t, p.tier) : null;
    return `- ${p.name || (t ? trapLabel(t) : '?')} (\`${p.id}\`)${C}${L(...ST[p.st] || ST.armed)}${tier?.lv ? `, ${levels(tier)}` : ''}${where ? ` · ${where}` : ''}`;
  };
  function trapDetail(t) {
    const out = [`**${trapLabel(t)}** (\`${t.ref}\`)${t.magic ? ` · ${L('magique', 'magical')}` : ''}${t.hb ? ` · ${L('maison', 'homebrew')}` : ''}`];
    if (tx(t.trigger)) out.push(`- ${L('Déclencheur', 'Trigger')}${C}${tx(t.trigger)}`);
    if (tx(t.duration)) out.push(`- ${L('Durée', 'Duration')}${C}${tx(t.duration)}`);
    if (tx(t.fx)) out.push(`- ${L('Effet', 'Effect')}${C}${tx(t.fx)}`);
    for (const c of t.checks || []) {
      const what = tx(c.what);
      out.push(`- ${c.none ? `${what || L('sans jet', 'no roll')}` : `${L('DD', 'DC')} ${checkDc(t, c, 0)} ${checkName(c)}${what ? ` (${what})` : ''}`}`);
    }
    for (const c of t.conds || []) out.push(`- ${condTerm(c.id)}${c.when === 'always' ? '' : ` ${L('en cas d’échec', 'on a failure')}`}`);
    t.tiers.forEach((tier, i) => {
      const bits = [tier.sev && SEV[tier.sev] ? T(...SEV[tier.sev]) : '', levels(tier), tier.save ? `${L('DD', 'DC')} ${tier.save.dc} ${saveName(tier.save.ab)}` : '', dmgLine(tier.dmg)].filter(Boolean);
      out.push(`- ${L('Tranche', 'Tier')} ${i + 1}${C}${bits.join(' · ') || '—'}`);
    });
    if (!t.hb) out.push('', L('Noms et textes en français : traduction de l’appli.', 'Values from the reference text of the campaign’s rules version.'));
    return out;
  }

  tool('list_traps', { hints: RO, description: D.list_traps, input: { trap: z.string().max(80).optional().describe(D.lt_trap), map_id: z.string().max(64).optional().describe(D.lt_map), campaign: campaignArg } },
    async ({ trap, map_id, campaign }) => {
      const actor = map_id ? actorForEntry(map_id, campaign) : actorIn(campaign);
      gmOnly(actor);
      const cat = dungeon.catalog(ctx, actor);
      if (map_id) {
        const e = mapOf(actor, map_id);
        const dz = dungeon.get(ctx, actor, e.id);
        const g = hasGrid(e.data) ? gridInfo(e.data.grid) : null;
        const rooms = Array.isArray(e.data?.rooms) ? e.data.rooms : [];
        const lines = dz.traps.map((p) => placedLine(cat, g, rooms, p));
        return ok([`**${e.title}**${C}${L(`${lines.length} piège(s) posé(s)`, `${lines.length} trap(s) placed`)}`, ...lines].join('\n'), { mapId: e.id, traps: dz.traps });
      }
      if (trap) { const t = findTrap(cat, trap); return ok(trapDetail(t).join('\n'), { trap: t }); }
      const row = (t) => `- ${trapLabel(t)} (\`${t.ref}\`)${t.tiers?.[0]?.sev && SEV[t.tiers[0].sev] ? ` · ${T(...SEV[t.tiers[0].sev])}` : ''}${t.tiers?.length > 1 ? ` · ${L(`${t.tiers.length} tranches`, `${t.tiers.length} tiers`)}` : ''}`;
      const out = [`## ${cat.source}`, ...cat.items.map(row), '', `## ${L('Pièges maison', 'Homebrew traps')}`, ...(cat.homebrew.length ? cat.homebrew.map(row) : [L('(aucun)', '(none)')])];
      return ok(out.join('\n'), { edition: cat.edition, items: cat.items.map((t) => t.ref), homebrew: cat.homebrew.map((t) => t.ref) });
    });

  tool('place_trap', { hints: ADD, description: D.place_trap,
    input: {
      map_id: z.string().min(1).max(64).describe(D.pt_map), trap: z.string().min(1).max(80).describe(D.pt_trap), room: z.string().max(80).optional().describe(D.pt_room),
      cell: z.string().max(8).optional().describe(D.pt_cell), tier: z.number().int().min(1).max(4).optional().describe(D.pt_tier), token: z.boolean().optional().describe(D.pt_token),
      name: z.string().max(80).optional().describe(D.pt_name), note: z.string().max(300).optional().describe(D.pt_note), campaign: campaignArg,
    } },
  async ({ map_id, trap, room, cell, tier, token = true, name, note, campaign }) => {
    const actor = actorForEntry(map_id, campaign);
    gmOnly(actor);
    let e = mapOf(actor, map_id);
    const cat = dungeon.catalog(ctx, actor);
    const t = findTrap(cat, trap);
    const g = hasGrid(e.data) ? gridInfo(e.data.grid) : null;
    let i = null;
    if (cell) {
      if (!g) throw localError(400, 'bad_request', L('Cette carte n’a pas de grille.', 'This map has no grid.'));
      i = cellIndexer(g)(cell);
      if (i < 0) throw localError(400, 'bad_request', L(`Case inconnue « ${cell} » (de ${cellName(g, 0)} à ${cellName(g, g.n - 1)}).`, `Unknown cell "${cell}" (from ${cellName(g, 0)} to ${cellName(g, g.n - 1)}).`));
    }
    let hit = null;
    if (room) {
      const rooms = Array.isArray(e.data?.rooms) ? e.data.rooms : [];
      hit = findRoom(rooms, room);
      if (!hit.room.id) {
        // une salle sans identifiant (jamais ouverte dans l'appli) en reçoit un, enregistré avec la carte (version suivante)
        const id = newRoomId(rooms);
        e = entries.update(ctx, actor, e.id, { data: { ...e.data, rooms: rooms.map((r, k) => (k === hit.k ? { ...r, id } : r)) }, ifVersion: e.version });
        hit = { room: e.data.rooms[hit.k], k: hit.k };
      }
    }
    if (!hit && i === null && token) throw localError(400, 'bad_request', L('Donne une salle ou une case pour le jeton du piège.', 'Give a room or a cell for the trap token.'));
    const res = await dungeon.op(ctx, actor, e.id, { op: 'trapAdd', ref: t.ref, ...(tier ? { tier: tier - 1 } : {}), ...(hit ? { room: hit.room.id } : {}), ...(i !== null ? { cell: i } : {}), token: !!token && !!g, ...(name ? { name } : {}), ...(note ? { note } : {}) });
    const p = res.trap;
    const tr = tierOf(t, p.tier);
    const where = [hit ? roomLabel(hit.room, hit.k) : '', Number.isInteger(p.x) && g ? cellName(g, p.y * g.cols + p.x) : ''].filter(Boolean).join(', ');
    const det = (t.checks || []).filter((c) => c.k === 'detect' && !c.none).map((c) => `${L('DD', 'DC')} ${checkDc(t, c, p.tier)} ${checkName(c)}`);
    return ok([`${L('Piège posé', 'Trap placed')}${C}**${p.name || trapLabel(t)}** (\`${p.id}\`)${where ? ` · ${where}` : ''}`,
      `- ${L('Tranche', 'Tier')} ${p.tier + 1}${tr?.lv ? ` (${levels(tr)})` : ''}${tr?.save ? ` · ${L('DD', 'DC')} ${tr.save.dc} ${saveName(tr.save.ab)}` : ''}${tr?.dmg?.length ? ` · ${dmgLine(tr.dmg)}` : ''}`,
      ...(det.length ? [`- ${L('Repérer', 'Detect')}${C}${det.join(', ')}`] : []),
      `- ${p.tok ? L('Jeton caché posé sur le plateau (invisible des joueurs).', 'Hidden token placed on the board (players never see it).') : L('Sans jeton.', 'No token.')}`].join('\n'), { trap: p });
  });

  tool('get_room', { hints: RO, description: D.get_room, input: { map_id: z.string().min(1).max(64).describe(D.gr_map), room: z.string().max(80).optional().describe(D.gr_room), campaign: campaignArg } },
    async ({ map_id, room, campaign }) => {
      const actor = actorForEntry(map_id, campaign);
      gmOnly(actor);
      const e = mapOf(actor, map_id);
      const rooms = Array.isArray(e.data?.rooms) ? e.data.rooms : [];
      const g = hasGrid(e.data) ? gridInfo(e.data.grid) : null;
      const dz = dungeon.get(ctx, actor, e.id);
      const cat = dungeon.catalog(ctx, actor);
      const trapsIn = (r) => (r.id ? dz.traps.filter((p) => p.room === r.id) : []);
      const size = (r) => `${r.w} × ${r.h}${g ? `, ${cellName(g, r.y * g.cols + r.x)}` : ''}`;
      if (!room) {
        if (!rooms.length) return ok(L(`**${e.title}**${C}aucune salle (dessine-les dans l’appli, outil « Pièce »).`, `**${e.title}**: no rooms (draw them in the app with the Room tool).`), { mapId: e.id, rooms: [] });
        const lines = rooms.map((r, k) => {
          const has = [r.read ? L('texte à lire', 'read-aloud text') : '', r.note ? L('description', 'description') : '', r.enc ? L('rencontre', 'encounter') : '', r.loot ? L('trésor', 'treasure') : ''].filter(Boolean);
          const n = trapsIn(r).length;
          return `${k + 1}. ${roomLabel(r, k)} (${size(r)}${g ? `, ${L(...REV[revealedOf(e, g, r)])}` : ''})${has.length ? ` · ${has.join(', ')}` : ''}${n ? ` · ${L(`${n} piège(s)`, `${n} trap(s)`)}` : ''}`;
        });
        return ok([`**${e.title}**${C}${L(`${rooms.length} salle(s)`, `${rooms.length} room(s)`)}`, ...lines].join('\n'), { mapId: e.id, rooms: rooms.map((r, k) => ({ k, id: r.id || null, name: r.name || null })) });
      }
      const { room: r, k } = findRoom(rooms, room);
      const out = [`**${roomLabel(r, k)}** (${L('salle', 'room')} ${k + 1}, ${size(r)}${g ? `, ${L(...REV[revealedOf(e, g, r)])}` : ''})`];
      if (r.read) out.push('', `${L('Texte à lire', 'Read-aloud text')}${C}`, ...String(r.read).split('\n').map((x) => `> ${x}`));
      if (r.note) out.push('', `${L('Description (MJ)', 'Description (GM)')}${C}${r.note}`);
      if (r.enc) {
        let enc = null;
        try { enc = entries.get(ctx, actor, r.enc); } catch { enc = null; }
        out.push('', `${L('Rencontre', 'Encounter')}${C}${enc ? `${enc.title} (\`${enc.id}\`, ${enc.data?.status === 'used' ? L('jouée', 'used') : L('prête', 'ready')})` : L('introuvable', 'not found')}`);
      }
      if (r.loot) out.push('', `${L('Trésor', 'Treasure')}${C}${r.loot}`);
      const here = trapsIn(r);
      if (here.length) out.push('', `${L('Pièges', 'Traps')}${C}`, ...here.map((p) => placedLine(cat, g, rooms, p)));
      if (!r.read && !r.note && !r.enc && !r.loot && !here.length) out.push('', L('Fiche vide.', 'Empty room sheet.'));
      return ok(out.join('\n'), { mapId: e.id, room: { k, ...r }, traps: here });
    });
}
