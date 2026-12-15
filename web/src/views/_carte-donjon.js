/* 2.5 (M6 + M8) : salles de donjon et pièges (vue Carte, mode « Voir », MJ). Données : fiches des salles dans
   map.data.rooms (clé du MJ, écrite par l'éditeur : ED.setRoom, annulable), pièges posés, écran de table et dernier
   lancement dans le donjon de la carte (GET/POST …/entries/:id/dungeon, services/dungeon.js), catalogue des pièges
   (GET …/traps : SRD de la version de règles de la campagne et pièges maison). Logique dans shared/rooms.js et
   shared/traps.js.
   - Carte « Salles et pièges » de la colonne : salles (nom, badges), fiche d'une salle (texte à lire, description,
     rencontre liée, trésor, pièges), « Révéler » (brouillard de la salle, annonce, écran de table et texte à lire),
     « Lancer la rencontre » (combat et jetons dans la salle, annulable), « Poser un piège ».
   - Carte d'un piège : tranche, état, DD de détection et de désamorçage (« Demander » ouvre la demande de jet M1),
     « Déclencher » (en combat : feuille Dégâts de zone M3 ; hors combat : sauvegarde demandée et dégâts tirés par le
     serveur, rien n'est appliqué aux fiches), texte du SRD.
   - Sous la case choisie : la salle de la case, les pièges posés là, « Poser un piège ici ». */
import { esc } from '../core/util.js';
import { P } from '../core/icons.js';
import { roomCells, roomAt, cellName, palOf } from '../../../shared/mapdata.js';
import { roomName } from '../../../shared/rooms.js';
import { tierOf, checkDc, checkRequest, triggerPlan, TRAP_LIMITS } from '../../../shared/traps.js';
import { checkTerm } from '../../../shared/rollrequest.js';
import { pcDue } from '../../../shared/zone.js';
import { SKILLS, ABILITIES, DAMAGE_TYPES, CONDITIONS } from '../../../shared/i18n-terms.js';
import { tokenCells } from '../../../shared/board.js';
import { ED, chargerEditeur } from './_carte-editeur-pont.js'; // 4.0 (poids-2) : éditeur chargé au geste
import { isGm, entryHref } from './_mj.js';
import { useParty } from './_mj-pj.js';
import { openAsk } from './_jets.js';
import { openZone } from './_combat-zone.js';

// icônes (24 × 24, trait, dessins originaux)
Object.assign(P, {
  djTrap: 'M3 17h18M5 17l2-6M19 17l-2-6M7 11l2 3 3-4 3 4 2-3M12 6v4M9.5 6h5',
  djRoom: 'M4 4h16v16H4zM4 11h5v9M15 4v5h5',
  djChest: 'M4 10h16v9H4zM4 10l2-5h12l2 5M11 13h2v3h-2z',
});

export const dungeonKey = (ctx, id) => ctx.path(`/entries/${id}/dungeon`);
export const trapsKey = (ctx) => ctx.path('/traps');
const encKey = (ctx) => ctx.path('/entries?type=encounter&owner=me&limit=50&full=1');
const combatKey = (ctx) => ctx.path('/combat');
const boardKey = (ctx, id) => ctx.path(`/entries/${id}/board`);
const rqKey = (ctx) => ctx.path('/roll-requests');
/** 4.3 (plans-peuples) : écran « Peupler ce donjon » de la carte (zone d'une salle en avant). */
const ppHref = (ctx, id, zone) => ctx.href({ cid: ctx.cid, view: 'peuplement', id, params: zone ? { zone } : null });

/** Donjon de la carte (MJ, carte quadrillée de donjon) : { dz, cat } ; null sinon (terrain d'extérieur : la région). */
export function useDungeon(ctx, map, m) {
  if (!map || !m || !isGm(ctx) || palOf(m) !== 'dungeon') return null;
  const dz = ctx.use(dungeonKey(ctx, map.id)).data || null;
  const cat = ctx.use(trapsKey(ctx)).data || null;
  return { dz, cat };
}
/** Salles de la carte : celles de l'éditeur s'il est ouvert (fiche juste modifiée), sinon celles de la carte. */
const roomsOf = (map, m) => (ED.peekEditor(map.id)?.m || m)?.rooms || [];
const rName = (ctx, r, k) => roomName(r, k, (n) => ctx.t('dj.roomN', { n }));
/** Piège d'une référence dans le catalogue (SRD de la campagne ou maison), ou null. */
function trapOf(cat, ref) {
  if (!cat || !ref) return null;
  return (ref.startsWith('hb:') ? cat.homebrew : cat.items)?.find((x) => x.ref === ref) || null;
}
const trapTitle = (ctx, trap) => (!trap ? '?' : trap.hb ? trap.name : ctx.termText(trap.en, trap.fr));
const placedTitle = (ctx, p, trap) => p.name || trapTitle(ctx, trap);
const SEV = { nuisance: ['Nuisance', 'Gênant'], deadly: ['Deadly', 'Mortel'] };
const sevText = (ctx, sev) => (SEV[sev] ? ctx.termText(SEV[sev][0], SEV[sev][1]) : '');
const dmgTerm = (ctx, id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? ctx.termText(d.en, d.fr) : ''; };
const condTerm = (ctx, id) => { const c = CONDITIONS.find((x) => x.id === id); return c ? ctx.termText(c.en, c.fr) : id; };
const checkText = (ctx, c) => { const tm = checkTerm(checkRequest(c)); return tm ? ctx.termText(tm.en, tm.fr) : ''; };
const saveText = (ctx, ab) => { const tm = checkTerm({ type: 'save', id: ab }); return tm ? ctx.termText(tm.en, tm.fr) : ''; };
const L = (ctx, o) => (o ? (ctx.lang === 'en' ? o.en : o.fr || o.en) : '');
const levelsText = (ctx, t) => (t?.lv ? ctx.t('dj.levels', { a: t.lv[0], b: t.lv[1] }) : '');
const dmgLine = (ctx, list, per) => (list || []).map((x) => `${x.dice ? `${x.avg} (${x.dice})` : x.avg} ${dmgTerm(ctx, x.type)}`).join(' + ') + (per && list?.length ? ` ${ctx.t('dj.perDart')}` : '');
const STATE_ICON = { armed: 'djTrap', found: 'eye', disarmed: 'check', spent: 'x' };
const fail = (ctx, e) => ctx.toast(e.message, { type: 'warn' });

async function send(ctx, map, body) {
  const res = await ctx.api.post(dungeonKey(ctx, map.id), body, { queue: false, label: 'dungeon' });
  ctx.store.set(dungeonKey(ctx, map.id), res);
  return res;
}

// ------------------------------------------------------------ carte « Salles et pièges »
function roomBadges(ctx, r, traps) {
  const b = [];
  if (r.read) b.push(`<span class="dj-badge" title="${ctx.th('dj.room.read')}">${ctx.icon('scroll')}<span class="sr">${ctx.th('dj.room.read')}</span></span>`);
  if (r.enc) b.push(`<span class="dj-badge" title="${ctx.th('dj.room.enc')}">${ctx.icon('mjSwords')}<span class="sr">${ctx.th('dj.room.enc')}</span></span>`);
  if (r.loot) b.push(`<span class="dj-badge" title="${ctx.th('dj.room.loot')}">${ctx.icon('djChest')}<span class="sr">${ctx.th('dj.room.loot')}</span></span>`);
  if (traps) b.push(`<span class="dj-badge dj-badge-trap" title="${ctx.th('dj.trapsN', { n: traps })}">${ctx.icon('djTrap')}${traps}<span class="sr">${ctx.th('dj.trapsN', { n: traps })}</span></span>`);
  return b.join('');
}
/** Part révélée d'une salle : 'all' | 'some' | 'none' (sans brouillard : 'all'). */
function revealedOf(m, r) {
  if (!m.fogOn || !m.rev) return 'all';
  const cells = roomCells(m, r);
  const n = cells.filter((i) => m.rev[i] === 'r').length;
  return n === 0 ? 'none' : n >= cells.length ? 'all' : 'some';
}
/** Salle choisie dans la carte : { r, k } (par identifiant, ou par place pour une salle sans fiche). */
function selRoom(ctx, rooms) {
  const s = ctx.ui.djRoom;
  if (s == null) return null;
  const k = typeof s === 'number' ? s : rooms.findIndex((r) => r.id === s);
  return k >= 0 && rooms[k] ? { r: rooms[k], k } : null;
}

export function panel(ctx, map, m, dj) {
  if (!dj || !m) return '';
  const { th, icon } = ctx;
  const rooms = roomsOf(map, m);
  const traps = dj.dz?.traps || [];
  // un jeton de piège choisi sur le plateau : sa carte de piège
  const tokTrap = ctx.ui.tok ? traps.find((p) => p.tok && p.tok === ctx.ui.tok) : null;
  // 4.3 (plans-peuples) : « Peupler ce donjon » (écran chargé à la demande views/peuplement.js), même sans salle (grotte)
  const peupler = `<a class="btn sm" href="${esc(ppHref(ctx, map.id))}">${icon('dice')}<span>${th('pp.open')}</span></a>`;
  if (!rooms.length && !traps.length) {
    return map.data?.gen?.type === 'cave' ? `<section class="card inner dj-card" data-key="dj" aria-labelledby="dj-h"><h2 id="dj-h" class="mj-h3">${icon('djRoom')} ${th('dj.title')}</h2><p class="small muted">${th('dj.noRooms')}</p><div class="row wrap dj-btns">${peupler}</div></section>` : '';
  }
  const cur = selRoom(ctx, rooms);
  const openTrap = tokTrap || (ctx.ui.djTrap ? traps.find((p) => p.id === ctx.ui.djTrap) : null);
  let body;
  if (openTrap) body = trapCard(ctx, map, m, dj, openTrap, rooms);
  else if (cur) body = roomCard(ctx, map, m, dj, cur.r, cur.k, traps);
  else {
    const list = rooms.map((r, k) => {
      const n = traps.filter((p) => p.room && p.room === r.id).length;
      const rv = revealedOf(m, r);
      return `<li data-key="djr-${k}"><button type="button" class="dj-row" data-a="dj-room" data-k="${k}"><span class="dj-row-t">${icon('djRoom')}<b>${esc(rName(ctx, r, k))}</b></span><span class="dj-badges">${roomBadges(ctx, r, n)}${m.fogOn ? `<span class="dj-badge${rv === 'none' ? ' muted' : ''}" title="${th('dj.rev.' + rv)}">${icon(rv === 'none' ? 'eyeoff' : 'eye')}<span class="sr">${th('dj.rev.' + rv)}</span></span>` : ''}</span></button></li>`;
    }).join('');
    const loose = traps.filter((p) => !p.room || !rooms.some((r) => r.id === p.room));
    const looseHtml = loose.length ? `<h3 class="mj-h4">${th('dj.looseTraps')}</h3><ul class="list dj-list">${loose.map((p) => trapRow(ctx, dj, p)).join('')}</ul>` : '';
    body = `${rooms.length ? `<ul class="list dj-list" data-key="dj-rooms">${list}</ul>` : `<p class="small muted">${th('dj.noRooms')}</p>`}${looseHtml}
      <div class="row wrap dj-btns"><button type="button" class="btn sm" data-a="dj-trap-new">${icon('djTrap')}<span>${th('dj.placeTrap')}</span></button>${peupler}<button type="button" class="btn sm ghost" data-a="dj-hb">${icon('book')}<span>${th('dj.hb.title')}</span></button></div>`;
  }
  const tv = dj.dz?.tv;
  const tvRoom = tv ? rooms.find((r) => r.id === tv.room) : null;
  const tvBox = tv && map.visibility === 'group' ? `<p class="small dj-tvline" data-key="dj-tv">${icon('ctTv')}<span>${th(tv.text ? 'dj.tv.onText' : 'dj.tv.on', { room: tvRoom ? rName(ctx, tvRoom, rooms.indexOf(tvRoom)) : '?' })}</span><button type="button" class="btn sm ghost" data-a="dj-tv-clear">${th('dj.tv.clear')}</button></p>` : '';
  return `<section class="card inner dj-card" data-key="dj" aria-labelledby="dj-h"><h2 id="dj-h" class="mj-h3">${icon('djRoom')} ${th('dj.title')}</h2>${tvBox}${body}</section>`;
}

function trapRow(ctx, dj, p) {
  const trap = trapOf(dj.cat, p.ref);
  const t = tierOf(trap, p.tier);
  return `<li data-key="djt-${esc(p.id)}"><button type="button" class="dj-row" data-a="dj-trap" data-id="${esc(p.id)}"><span class="dj-row-t">${ctx.icon(STATE_ICON[p.st] || 'djTrap')}<b>${esc(placedTitle(ctx, p, trap))}</b></span><span class="dj-badges"><span class="pill dj-st dj-st-${esc(p.st)}">${ctx.th('dj.st.' + p.st)}</span>${t?.lv ? `<span class="small muted">${esc(levelsText(ctx, t))}</span>` : ''}</span></button></li>`;
}

function roomCard(ctx, map, m, dj, r, k, traps) {
  const { th, icon } = ctx;
  const gm = !!dj.dz?.canGm;
  const here = traps.filter((p) => p.room && p.room === r.id);
  const rv = revealedOf(m, r);
  const encs = ctx.use(encKey(ctx)).data?.items || [];
  const enc = r.enc ? encs.find((e) => e.id === r.enc) : null;
  const launch = dj.dz?.launch && dj.dz.launch.room === r.id ? dj.dz.launch : null;
  const group = map.visibility === 'group';
  const acts = [
    m.fogOn && rv !== 'all' ? `<button type="button" class="btn sm primary" data-a="dj-reveal" data-k="${k}">${icon('eye')}<span>${th('dj.reveal')}</span></button>` : '',
    gm && group && (!m.fogOn || rv !== 'none') ? `<button type="button" class="btn sm" data-a="dj-tv" data-k="${k}">${icon('ctTv')}<span>${th('dj.tv.show')}</span></button>` : '',
    gm && r.enc ? `<button type="button" class="btn sm${m.fogOn && rv !== 'all' ? '' : ' primary'}" data-a="dj-launch" data-k="${k}">${icon('mjSwords')}<span>${th('dj.launch')}</span></button>` : '',
    `<button type="button" class="btn sm ghost" data-a="dj-room-edit" data-k="${k}">${icon('edit')}<span>${th('dj.room.edit')}</span></button>`,
    `<button type="button" class="btn sm ghost" data-a="dj-trap-new" data-k="${k}">${icon('djTrap')}<span>${th('dj.placeTrap')}</span></button>`,
    gm && r.id ? `<a class="btn sm ghost" href="${esc(ppHref(ctx, map.id, r.id))}">${icon('bolt')}<span>${th('pp.zone.inMap')}</span></a>` : '', // 4.3 (plans-peuples) : zone qui réagit
  ].filter(Boolean).join('');
  const read = r.read ? `<figure class="dj-read" data-key="dj-read"><figcaption class="small">${icon('scroll')} ${th('dj.room.read')}</figcaption><blockquote class="prose">${ctx.md(r.read)}</blockquote></figure>` : '';
  const note = r.note ? `<div class="dj-note" data-key="dj-note"><p class="small"><b>${th('dj.room.note')}</b></p><div class="prose small">${ctx.md(r.note)}</div></div>` : '';
  const encHtml = r.enc ? `<p class="small" data-key="dj-enc">${icon('mjSwords')} <b>${th('dj.room.enc')}</b> · ${enc ? `<a href="${esc(entryHref(ctx, enc.id))}">${esc(enc.title)}</a>${enc.data?.status === 'used' ? ` <span class="pill line">${th('dj.encUsed')}</span>` : ''}` : `<span class="muted">${th('dj.encMissing')}</span>`}</p>` : '';
  const launchHtml = launch ? `<p class="small dj-launch" data-key="dj-launch"><span>${th('dj.launched', { n: launch.tokens })}</span><button type="button" class="btn sm ghost" data-a="dj-launch-undo">${icon('undo')}<span>${th('dj.launchUndo')}</span></button></p>` : '';
  const loot = r.loot ? `<p class="small" data-key="dj-loot">${icon('djChest')} <b>${th('dj.room.loot')}</b> · ${esc(r.loot)}</p>` : '';
  const empty = !r.read && !r.note && !r.enc && !r.loot ? `<p class="small muted">${th('dj.room.empty')}</p>` : '';
  const trapsHtml = here.length ? `<h3 class="mj-h4">${th('dj.trapsN', { n: here.length })}</h3><ul class="list dj-list">${here.map((p) => trapRow(ctx, dj, p)).join('')}</ul>` : '';
  return `<div class="dj-room" data-key="djroom-${k}"><div class="row between"><button type="button" class="btn sm ghost dj-back" data-a="dj-back">${icon('chevl')}<span>${th('dj.allRooms')}</span></button>${m.fogOn ? `<span class="pill line">${icon(rv === 'none' ? 'eyeoff' : 'eye')}${th('dj.rev.' + rv)}</span>` : ''}</div>
    <h3 class="dj-room-h">${esc(rName(ctx, r, k))} <span class="small muted">${esc(ctx.t('dj.roomSize', { w: r.w, h: r.h, cell: cellName(m, r.y * m.cols + r.x) }))}</span></h3>
    <div class="row wrap dj-btns">${acts}</div>${launchHtml}${read}${note}${encHtml}${loot}${empty}${trapsHtml}</div>`;
}

const ACTS = { search: ['Search', 'Chercher'], study: ['Study', 'Étudier'] };
function checkRow(ctx, trap, p, c, i) {
  const dc = checkDc(trap, c, p.tier);
  const what = esc(L(ctx, c.what));
  if (c.none) return `<li class="dj-check"><span class="grow">${ctx.icon('check')} ${what || ctx.th('dj.hb.noCheck')}${c.spell ? ` <span class="pill line">${ctx.th('dj.dcN', { n: c.dc })}</span>` : ''}</span></li>`;
  const act = c.act === 'action' ? ` · ${ctx.th('dj.act.action')}` : ACTS[c.act] ? ` · ${ctx.th('dj.act.named', { name: ctx.termText(...ACTS[c.act]) })}` : '';
  return `<li class="dj-check"><span class="grow"><b>${ctx.th('dj.dcN', { n: dc })}</b> ${esc(checkText(ctx, c))}${c.tools ? ` <span class="small muted">${ctx.th('dj.tools', { tools: ctx.termText('Thieves’ Tools', 'outils de voleur') })}</span>` : ''}<small>${what}${act}${c.fail ? ` · ${ctx.th('dj.failTriggers')}` : ''}</small></span>
    <button type="button" class="btn sm" data-a="dj-ask" data-id="${esc(p.id)}" data-i="${i}" aria-label="${ctx.th('dj.askOf', { what: L(ctx, c.what) })}">${ctx.icon('search')}<span>${ctx.th('dj.ask')}</span></button></li>`;
}
const KIND_ORDER = ['detect', 'study', 'disarm', 'escape', 'slow', 'set', 'other'];

function trapCard(ctx, map, m, dj, p, rooms) {
  const { th, icon } = ctx;
  const trap = trapOf(dj.cat, p.ref);
  if (!trap) return `<div class="dj-trap"><button type="button" class="btn sm ghost dj-back" data-a="dj-back">${icon('chevl')}<span>${th('dj.back')}</span></button><p class="small muted">${dj.cat ? th('dj.trapGone') : th('dj.loading')}</p></div>`;
  const t = tierOf(trap, p.tier);
  const room = p.room ? rooms.find((r) => r.id === p.room) : null;
  const gm = !!dj.dz?.canGm;
  const tiers = trap.tiers.length > 1 ? `<fieldset class="field dj-tiers"><legend class="small">${th('dj.tier')}</legend><span class="seg sm" role="radiogroup">${trap.tiers.map((x, i) => `<label><input type="radio" name="dj-tier-${esc(p.id)}" value="${i}" data-a="dj-tier" data-id="${esc(p.id)}"${i === p.tier ? ' checked' : ''}><span>${esc(levelsText(ctx, x))}</span></label>`).join('')}</span></fieldset>` : '';
  const sev = t?.sev ? `<span class="pill dj-sev-${esc(t.sev)}">${esc(sevText(ctx, t.sev))}</span>` : '';
  const head = `<div class="row between"><button type="button" class="btn sm ghost dj-back" data-a="dj-back">${icon('chevl')}<span>${th(room ? 'dj.backRoom' : 'dj.back', { room: room ? rName(ctx, room, rooms.indexOf(room)) : '' })}</span></button><span class="pill dj-st dj-st-${esc(p.st)}">${icon(STATE_ICON[p.st] || 'djTrap')}${th('dj.st.' + p.st)}</span></div>
    <h3 class="dj-room-h">${icon('djTrap')} ${esc(placedTitle(ctx, p, trap))}</h3>
    <p class="small">${sev}${t?.lv ? ` <span class="muted">${esc(levelsText(ctx, t))}</span>` : ''}${trap.magic ? ` <span class="pill line">${th('dj.magic')}</span>` : ''}${trap.hb ? ` <span class="pill line">${th('dj.hb.badge')}</span>` : ''}</p>`;
  const lines = [];
  if (L(ctx, trap.trigger)) lines.push(`<li><b>${th('dj.trigger')}</b> ${esc(L(ctx, trap.trigger))}</li>`);
  if (L(ctx, trap.duration)) lines.push(`<li><b>${th('dj.duration')}</b> ${esc(L(ctx, trap.duration))}</li>`);
  const fx = [];
  if (t?.save) fx.push(`${th('dj.dcN', { n: t.save.dc })} ${esc(saveText(ctx, t.save.ab))}`);
  if (t?.dmg?.length) fx.push(esc(dmgLine(ctx, t.dmg, trap.per)));
  if (trap.per) fx.push(esc(ctx.t('dj.darts', { dice: trap.per.dice })));
  if (t?.save && t.dmg?.length) fx.push(th('dj.onSave.' + (trap.onSave || 'half')));
  if (t?.area) fx.push(esc(L(ctx, t.area)));
  if (t?.depth) fx.push(esc(ctx.t('dj.depth', { ft: t.depth })));
  for (const c of trap.conds || []) fx.push(`${esc(condTerm(ctx, c.id))}${c.dur ? ` (${esc(L(ctx, c.dur))})` : ''}${c.when === 'always' ? '' : ` ${th('dj.ifFail')}`}`);
  if (trap.init) fx.push(esc(ctx.t('dj.init', { n: trap.init })));
  if (trap.atk) fx.push(esc(ctx.t('dj.atk', { b: trap.atk.bonus, n: trap.atk.n })));
  if (fx.length) lines.push(`<li><b>${th('dj.effect')}</b> ${fx.join(' · ')}</li>`);
  const fxText = L(ctx, trap.fx);
  const checks = trap.checks.map((c, i) => [c, i]).sort((a, b) => KIND_ORDER.indexOf(a[0].k) - KIND_ORDER.indexOf(b[0].k));
  const groups = KIND_ORDER.map((kind) => {
    const list = checks.filter(([c]) => c.k === kind);
    return list.length ? `<p class="small dj-kind"><b>${th('dj.k.' + kind)}</b></p><ul class="list dj-checks">${list.map(([c, i]) => checkRow(ctx, trap, p, c, i)).join('')}</ul>` : '';
  }).join('');
  const st = p.st;
  const stateBtns = [
    st === 'armed' ? `<button type="button" class="btn sm" data-a="dj-st" data-id="${esc(p.id)}" data-st="found">${icon('eye')}<span>${th('dj.markFound')}</span></button>` : '',
    st === 'armed' || st === 'found' ? `<button type="button" class="btn sm" data-a="dj-st" data-id="${esc(p.id)}" data-st="disarmed">${icon('check')}<span>${th('dj.markDisarmed')}</span></button>` : '',
    st === 'disarmed' || st === 'spent' ? `<button type="button" class="btn sm ghost" data-a="dj-st" data-id="${esc(p.id)}" data-st="armed">${icon('undo')}<span>${th('dj.rearm')}</span></button>` : '',
  ].filter(Boolean).join('');
  const trigger = gm && st !== 'disarmed' ? `<button type="button" class="btn sm danger" data-a="dj-trigger" data-id="${esc(p.id)}">${icon('flame')}<span>${th('dj.triggerBtn')}</span></button>` : '';
  const last = (p.log || []).slice().reverse();
  const logHtml = last.length ? `<details class="dj-log" data-key="djlog-${esc(p.id)}"${last[0]?.k === 'trigger' ? ' open' : ''}><summary class="small">${th('dj.log', { n: last.length })}</summary><ul class="list small">${last.map((l) => `<li>${logLine(ctx, l)}</li>`).join('')}</ul></details>` : '';
  const text = trap.text ? `<details class="dj-srd" data-key="djsrd-${esc(p.id)}"><summary class="small">${th('dj.srdText', { source: dj.cat?.source || 'SRD' })}</summary><div class="prose small" lang="en">${ctx.md(trap.text)}</div><p class="hint small">${esc(dj.cat?.source || '')} · ${esc(dj.cat?.license || '')}</p></details>` : '';
  const note = p.note ? `<p class="small dj-pnote">${icon('note')} ${esc(p.note)}</p>` : '';
  return `<div class="dj-trap" data-key="djtrap-${esc(p.id)}">${head}${tiers}<ul class="dj-facts small">${lines.join('')}</ul>${fxText ? `<p class="small dj-fx">${esc(fxText)}</p>` : ''}${note}
    ${groups}<div class="row wrap dj-btns">${trigger}${stateBtns}<button type="button" class="btn sm ghost" data-a="dj-trap-edit" data-id="${esc(p.id)}">${icon('edit')}<span>${th('dj.trapEdit')}</span></button><button type="button" class="iconbtn sm" data-a="dj-trap-del" data-id="${esc(p.id)}" aria-label="${th('dj.trapDel')}">${icon('trash')}</button></div>
    ${logHtml}${text}${trap.hb ? '' : `<p class="hint small">${th('dj.frNote')}</p>`}</div>`;
}

/** Ligne du journal d'un piège : demande envoyée, déclenchement (dégâts, dus de chacun d'après ses réponses), état. */
function logLine(ctx, l) {
  const when = l.at ? `<span class="muted">${esc(ctx.fmtDate(l.at, 'time'))}</span> ` : '';
  if (l.k === 'search' || l.k === 'disarm') return `${when}${ctx.th('dj.logAsk.' + l.k, { dc: l.dc ?? '—' })}${reqTally(ctx, l)}`;
  if (l.k === 'trigger') {
    const head = l.combat ? ctx.th('dj.logZone', { n: l.total ?? '—' }) : l.total != null ? ctx.th('dj.logTrigger', { n: l.total, type: dmgTerm(ctx, l.type) }) : ctx.th('dj.logTriggerNo');
    return `${when}${head}${l.n ? ` · ${ctx.th('dj.logDarts', { n: l.n })}` : ''}${l.detail ? ` <span class="muted">(${esc(l.detail)})</span>` : ''}${l.ab ? ` · ${ctx.th('dj.dcN', { n: l.dc })} ${esc(saveText(ctx, l.ab))}` : ''}${dues(ctx, l)}`;
  }
  return `${when}${ctx.th('dj.logSt.' + l.k)}`;
}
function reqOf(ctx, id) { return id ? (ctx.use(rqKey(ctx)).data?.items || []).find((r) => r.id === id) || null : null; }
function reqTally(ctx, l) {
  const r = reqOf(ctx, l.req);
  if (!r) return '';
  const ok = (r.answers || []).filter((a) => a.success === true).map((a) => a.name || r.targets.find((x) => x.characterId === a.characterId)?.name).filter(Boolean);
  const answered = (r.answers || []).length;
  return ` · ${ctx.th('dj.tally', { a: answered, n: r.targets.length })}${ok.length ? ` · ${ctx.th('dj.tallyOk', { list: ok.join(', ') })}` : ''}`;
}
/** Dégâts dus par personnage après un déclenchement hors combat (le joueur les reporte sur sa fiche). */
function dues(ctx, l) {
  if (l.total == null || !l.chars?.length) return '';
  const r = reqOf(ctx, l.req);
  const zone = { total: l.total, ab: l.ab || '', half: l.onSave === 'half' };
  const out = l.chars.map((id) => {
    const tg = r?.targets.find((x) => x.characterId === id);
    const a = r?.answers?.find((x) => x.characterId === id);
    const success = l.onSave === 'full' ? false : a ? (a.success === true ? 1 : a.success === false ? 0 : null) : null;
    const due = l.ab ? (l.onSave === 'full' ? l.total : pcDue(zone, success)) : l.total;
    return `${esc(tg?.name || '?')} : ${due == null ? ctx.th('dj.waiting') : esc(String(due))}`;
  });
  return `<br><span class="small">${ctx.th('dj.dues')} ${out.join(' · ')}</span>`;
}

// ------------------------------------------------------------ sous la case choisie
export function cellHtml(ctx, map, m, dj, i) {
  if (!dj || i == null) return '';
  const { th, icon } = ctx;
  const rooms = roomsOf(map, m);
  const k = roomAt({ ...m, rooms }, i);
  const traps = (dj.dz?.traps || []).filter((p) => Number.isInteger(p.x) && p.y * m.cols + p.x === i);
  const parts = [];
  if (k >= 0) parts.push(`<p class="small">${icon('djRoom')} <b>${esc(rName(ctx, rooms[k], k))}</b> <button type="button" class="btn sm ghost" data-a="dj-room" data-k="${k}">${th('dj.openRoom')}</button></p>`);
  for (const p of traps) parts.push(`<p class="small">${icon('djTrap')} <button type="button" class="mj-linkbtn" data-a="dj-trap" data-id="${esc(p.id)}">${esc(placedTitle(ctx, p, trapOf(dj.cat, p.ref)))}</button> <span class="pill dj-st dj-st-${esc(p.st)}">${th('dj.st.' + p.st)}</span></p>`);
  parts.push(`<div class="row"><button type="button" class="btn sm" data-a="dj-trap-new" data-cell="${i}"${k >= 0 ? ` data-k="${k}"` : ''}>${icon('djTrap')}<span>${th('dj.placeTrapHere')}</span></button></div>`);
  return `<div class="dj-cell" data-key="djc-${i}">${parts.join('')}</div>`;
}
/** Cases de la salle choisie, encadrées sur la carte (mode « Voir »). */
export function pickOf(ctx, map, m) {
  if (!m || !isGm(ctx) || ctx.ui.djRoom == null) return null;
  const cur = selRoom(ctx, roomsOf(map, m));
  return cur ? { cells: roomCells(m, cur.r) } : null;
}

// ------------------------------------------------------------ feuilles
/** Fiche d'une salle : nom, texte à lire, description, rencontre liée, trésor (dans l'éditeur : annulable). */
async function editRoom(ctx, env, map, k) {
  if (!(await chargerEditeur())) return;
  const ed = ED.editorOf(map);
  const r = ed.m.rooms?.[k];
  if (!r) return;
  const encs = ctx.store.get(encKey(ctx))?.items || (await ctx.api.get(encKey(ctx)).catch(() => ({ items: [] }))).items || [];
  const v = await ctx.form({
    title: ctx.t('dj.room.editTitle', { name: rName(ctx, r, k) }), wide: true, ok: ctx.t('ui.save'),
    fields: [
      { id: 'name', label: ctx.t('dj.room.name'), value: r.name || '', maxlength: 80, placeholder: ctx.t('dj.room.namePh'), full: true },
      { id: 'read', label: ctx.t('dj.room.read'), type: 'textarea', rows: 4, value: r.read || '', maxlength: 2000, hint: ctx.t('dj.room.readHint'), full: true },
      { id: 'note', label: ctx.t('dj.room.note'), type: 'textarea', rows: 4, value: r.note || '', maxlength: 2000, hint: ctx.t('dj.room.noteHint'), full: true },
      { id: 'enc', label: ctx.t('dj.room.enc'), type: 'select', value: r.enc || '', options: [['', ctx.t('dj.room.encNone')], ...encs.map((e) => [e.id, e.title || '—'])], hint: encs.length ? '' : ctx.t('dj.room.encHint'), full: true },
      { id: 'loot', label: ctx.t('dj.room.loot'), type: 'textarea', rows: 2, value: r.loot || '', maxlength: 600, full: true },
    ],
  });
  if (!v) return;
  ED.setRoom(ed, k, v);
  env.scheduleSave(ctx, map.id, 50);
  ctx.set({ djRoom: ed.m.rooms[k].id, djTrap: null });
  ctx.toast(ctx.t('dj.room.saved'), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => env.historyStep(ctx, map, -1) } });
}
/** Identifiant de la salle (posé et enregistré au besoin : les pièges et l'écran la désignent par lui). */
async function roomIdNow(ctx, env, map, k) {
  if (!(await chargerEditeur())) return null;
  const ed = ED.editorOf(map);
  const r = ed.m.rooms?.[k];
  if (!r) return null;
  const fresh = !r.id;
  if (fresh) ED.roomIdOf(ed, k);
  if (ed.dirty || ed.timer || fresh) { env.scheduleSave(ctx, map.id, 0); await env.flush(ctx, map.id); }
  return ed.m.rooms[k]?.id || null;
}

async function revealRoom(ctx, env, map, m, k) {
  if (!(await chargerEditeur())) return;
  const ed = ED.editorOf(map);
  const r = ed.m.rooms?.[k];
  if (!r) return;
  const group = map.visibility === 'group';
  const gm = isGm(ctx);
  const fields = group && gm ? [
    { id: 'announce', label: ctx.t('dj.rv.announce'), type: 'checkbox', value: true, full: true },
    { id: 'tv', label: ctx.t('dj.rv.tv'), type: 'checkbox', value: true, hint: ctx.t('dj.rv.tvHint'), full: true },
    ...(r.read ? [{ id: 'text', label: ctx.t('dj.rv.text'), type: 'checkbox', value: true, full: true }] : []),
  ] : [];
  let v = {};
  if (fields.length) {
    v = await ctx.form({ title: ctx.t('dj.rv.title', { name: rName(ctx, r, k) }), fields, ok: ctx.t('dj.reveal'), intro: esc(ctx.t('dj.rv.intro')) });
    if (!v) return;
  }
  const n = ED.revealRoom(ed, k);
  if (!r.id) ED.roomIdOf(ed, k);
  if (v.announce) ed.announce = true;
  env.scheduleSave(ctx, map.id, 0);
  await env.flush(ctx, map.id);
  let tvSent = false;
  if (v.tv) {
    try { await send(ctx, map, { op: 'tv', room: ed.m.rooms[k].id, text: !!v.text }); tvSent = true; } catch (e) { fail(ctx, e); }
  }
  ctx.set({ djRoom: ed.m.rooms[k]?.id ?? k });
  ctx.toast(ctx.t(n ? 'dj.rv.done' : 'dj.rv.already', { name: rName(ctx, r, k) }), {
    type: 'ok',
    action: n || tvSent ? { label: ctx.t('cartes.undo'), run: async () => { if (n) await env.historyStep(ctx, map, -1); if (tvSent) await send(ctx, map, { op: 'tvClear' }).catch(() => {}); } } : undefined,
  });
}

async function showOnTv(ctx, env, map, k) {
  if (!(await chargerEditeur())) return;
  const rooms = ED.editorOf(map).m.rooms || [];
  const r = rooms[k];
  if (!r) return;
  const fields = [
    ...(r.read ? [{ id: 'text', label: ctx.t('dj.rv.text'), type: 'checkbox', value: true, full: true }] : []),
    ...(r.name ? [{ id: 'title', label: ctx.t('dj.rv.title2'), type: 'checkbox', value: false, full: true }] : []),
  ];
  const v = fields.length ? await ctx.form({ title: ctx.t('dj.tv.show'), fields, ok: ctx.t('dj.tv.send'), intro: esc(ctx.t('dj.tv.intro')) }) : {};
  if (!v) return;
  const id = await roomIdNow(ctx, env, map, k);
  if (!id) return;
  try {
    await send(ctx, map, { op: 'tv', room: id, text: !!v.text, title: !!v.title });
    ctx.toast(ctx.t('dj.tv.sent'), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => send(ctx, map, { op: 'tvClear' }).catch((e) => fail(ctx, e)) } });
  } catch (e) { fail(ctx, e); }
}

async function launchRoom(ctx, env, map, k) {
  if (!(await chargerEditeur())) return;
  const rooms = ED.editorOf(map).m.rooms || [];
  const r = rooms[k];
  if (!r?.enc) return;
  const encs = ctx.store.get(encKey(ctx))?.items || [];
  const enc = encs.find((e) => e.id === r.enc);
  const combat = ctx.store.get(combatKey(ctx))?.current || (await ctx.store.fetch(combatKey(ctx), { force: true }).catch(() => null))?.current || null;
  const party = useParty(ctx).list || [];
  const lines = enc?.data?.monsters || [];
  const fields = [
    { id: 'hidden', label: ctx.t('dj.ln.hidden'), type: 'checkbox', value: lines.length > 0 && lines.every((l) => l.hidden), hint: ctx.t('dj.ln.hiddenHint'), full: true },
    ...party.map((c) => ({ id: `pc_${c.id}`, label: ctx.t('dj.ln.pc', { name: c.name }), type: 'checkbox', value: !combat, full: true })),
    ...(combat ? [{ id: 'merge', label: ctx.t('dj.ln.merge', { name: combat.name || '—' }), type: 'checkbox', value: true, full: true }] : []),
  ];
  const v = await ctx.form({ title: ctx.t('dj.ln.title', { name: enc?.title || ctx.t('dj.room.enc') }), fields, ok: ctx.t('dj.launch'), intro: esc(ctx.t('dj.ln.intro', { room: rName(ctx, r, k) })) });
  if (!v) return;
  if (combat && !v.merge) { ctx.toast(ctx.t('dj.ln.busy'), { type: 'warn' }); return; }
  const id = await roomIdNow(ctx, env, map, k);
  if (!id) return;
  try {
    const hidden = v.hidden ? true : lines.some((l) => l.hidden) ? undefined : false;
    const res = await send(ctx, map, { op: 'encounter', room: id, hidden, merge: !!v.merge, chars: party.filter((c) => v[`pc_${c.id}`]).map((c) => c.id) });
    ctx.store.invalidate(combatKey(ctx));
    ctx.store.invalidate(boardKey(ctx, map.id), { exact: true });
    ctx.store.invalidate(encKey(ctx), { exact: true });
    ctx.toast(ctx.t(res.combat?.created ? 'dj.ln.started' : 'dj.ln.added', { n: res.combat?.added ?? 0, t: res.placed ?? 0 }), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => undoLaunch(ctx, map) } });
  } catch (e) { fail(ctx, e); }
}
async function undoLaunch(ctx, map) {
  try {
    await send(ctx, map, { op: 'encounterUndo' });
    ctx.store.invalidate(combatKey(ctx));
    ctx.store.invalidate(boardKey(ctx, map.id), { exact: true });
    ctx.store.invalidate(encKey(ctx), { exact: true });
    ctx.toast(ctx.t('dj.ln.undone'), { type: 'ok' });
  } catch (e) { fail(ctx, e); }
}

/** Choisir un piège à poser (SRD de la campagne, maison) : dans une salle, sur une case, ou à part. */
async function newTrap(ctx, env, map, m, { k = null, cell = null } = {}) {
  const cat = ctx.store.get(trapsKey(ctx)) || (await ctx.store.fetch(trapsKey(ctx), { force: true }).catch(() => null));
  if (!cat) return;
  const rooms = roomsOf(map, m);
  const where = k != null && rooms[k] ? rName(ctx, rooms[k], k) : cell != null ? cellName(m, cell) : '';
  const opt = (t) => {
    const lv = t.tiers?.[0]?.lv ? ` · ${levelsText(ctx, t.tiers[0])}${t.tiers.length > 1 ? '…' : ''}` : '';
    const sev = t.tiers?.[0]?.sev ? ` · ${sevText(ctx, t.tiers[0].sev)}` : '';
    return [t.ref, `${trapTitle(ctx, t)}${sev}${lv}`];
  };
  const fields = [
    { id: 'ref', label: ctx.t('dj.pick.trap'), type: 'select', value: cat.items[0]?.ref || '', options: [...cat.items.map(opt), ...cat.homebrew.map((t) => [t.ref, `${t.name} · ${ctx.t('dj.hb.badge')}`])], full: true, hint: ctx.t('dj.pick.hint', { source: cat.source }) },
    { id: 'tier', label: ctx.t('dj.tier'), type: 'select', value: 'auto', options: [['auto', ctx.t('dj.pick.tierAuto')], ['0', ctx.t('dj.pick.tierN', { n: 1 })], ['1', ctx.t('dj.pick.tierN', { n: 2 })], ['2', ctx.t('dj.pick.tierN', { n: 3 })], ['3', ctx.t('dj.pick.tierN', { n: 4 })]], hint: ctx.t('dj.pick.tierHint'), full: true },
    { id: 'name', label: ctx.t('dj.pick.name'), value: '', maxlength: TRAP_LIMITS.name, placeholder: ctx.t('dj.pick.namePh'), full: true },
    ...(m ? [{ id: 'token', label: ctx.t('dj.pick.token'), type: 'checkbox', value: true, hint: ctx.t('dj.pick.tokenHint'), full: true }] : []),
  ];
  const v = await ctx.form({ title: where ? ctx.t('dj.pick.titleIn', { where }) : ctx.t('dj.placeTrap'), fields, ok: ctx.t('dj.pick.ok') });
  if (!v || !v.ref) return;
  const room = k != null ? await roomIdNow(ctx, env, map, k) : null;
  try {
    const res = await send(ctx, map, { op: 'trapAdd', ref: v.ref, ...(v.tier !== 'auto' ? { tier: Number(v.tier) } : {}), ...(room ? { room } : {}), ...(v.name ? { name: v.name } : {}), token: !!v.token, ...(cell != null ? { cell } : {}) });
    if (v.token) ctx.store.invalidate(boardKey(ctx, map.id), { exact: true });
    ctx.set({ djTrap: res.trap.id, tok: null });
    ctx.toast(ctx.t('dj.placed'), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => removeTrap(ctx, map, res.trap.id, { quiet: true }) } });
  } catch (e) { fail(ctx, e); }
}
async function removeTrap(ctx, map, id, { quiet = false } = {}) {
  try {
    const res = await send(ctx, map, { op: 'trapRemove', id });
    ctx.store.invalidate(boardKey(ctx, map.id), { exact: true });
    ctx.set({ djTrap: null, tok: null });
    if (!quiet) {
      const p = res.removed;
      ctx.toast(ctx.t('dj.removed'), { action: { label: ctx.t('cartes.undo'), run: () => send(ctx, map, { op: 'trapAdd', ref: p.ref, tier: p.tier, ...(p.room ? { room: p.room } : {}), ...(p.name ? { name: p.name } : {}), ...(p.note ? { note: p.note } : {}), token: !!p.tok, ...(Number.isInteger(p.x) ? { cell: p.y * (ctx.ui.djCols || 0) + p.x } : {}) }).then(() => ctx.store.invalidate(boardKey(ctx, map.id), { exact: true })).catch((e) => fail(ctx, e)) } });
    }
  } catch (e) { fail(ctx, e); }
}

/** Demande de jet préremplie pour un test du piège (Chercher, Désamorcer…), notée dans son journal. */
async function askCheck(ctx, map, p, trap, i) {
  const c = trap.checks[i];
  const check = checkRequest(c);
  if (!check) return;
  const dc = checkDc(trap, c, p.tier);
  const req = await openAsk(ctx, { check, dc, showDc: false, note: `${placedTitle(ctx, p, trap)} · ${L(ctx, c.what)}`.slice(0, 120) });
  if (!req) return;
  await send(ctx, map, { op: 'trapLog', id: p.id, k: c.k === 'disarm' ? 'disarm' : 'search', req: req.id, dc }).catch(() => {});
}

/** Combattants dont le jeton est dans la salle du piège (cibles proposées en combat). */
function combatantsInRoom(ctx, map, m, room) {
  const toks = ctx.store.get(boardKey(ctx, map.id))?.board?.tokens || [];
  if (!room) return [];
  const cells = new Set(roomCells(m, room));
  return toks.filter((t) => t.combatantId && tokenCells(m, t).some((i) => cells.has(i))).map((t) => t.combatantId);
}
async function trigger(ctx, map, m, p, trap, rooms) {
  const room = p.room ? rooms.find((r) => r.id === p.room) : null;
  const combat = ctx.store.get(combatKey(ctx))?.current || (await ctx.store.fetch(combatKey(ctx), { force: true }).catch(() => null))?.current || null;
  const darts = trap.per ? 2 : 1;
  const plan = triggerPlan(trap, p.tier, { darts });
  const name = placedTitle(ctx, p, trap);
  if (combat && combat.canDrive) {
    // en combat : la feuille « Dégâts de zone » (M3) ; une sauvegarde qui n'enlève pas les dégâts se demande à part
    const z = await openZone(ctx, { name, targets: combatantsInRoom(ctx, map, m, room), expr: trap.per ? damageOfDarts(trap, p.tier) : plan.expr, ab: plan.onSave === 'full' ? '' : plan.ab, dc: plan.onSave === 'full' ? null : plan.dc, type: plan.type, half: plan.half });
    if (!z) return;
    await send(ctx, map, { op: 'trapLog', id: p.id, k: 'trigger', combat: combat.id, total: z.total }).catch(() => {});
    if (plan.onSave === 'full' && plan.ab) ctx.toast(ctx.t('dj.tr.saveApart', { save: saveText(ctx, plan.ab), dc: plan.dc }), { type: 'warn' });
    return;
  }
  // hors combat : sauvegarde demandée aux personnages touchés, dégâts tirés par le serveur
  const party = useParty(ctx);
  const chars = [...(party.list || []), ...(party.others || [])];
  const toks = ctx.store.get(boardKey(ctx, map.id))?.board?.tokens || [];
  const inRoom = room ? new Set(toks.filter((t) => t.charId && tokenCells(m, t).some((i) => roomCells(m, room).includes(i))).map((t) => t.charId)) : new Set();
  const pre = inRoom.size ? inRoom : new Set((party.list || []).map((c) => c.id));
  const abOpts = [['', ctx.t('zone.noSave')], ...ABILITIES.map((a) => [a.id, ctx.termText(a.en, a.fr)])];
  const fields = [
    ...chars.map((c) => ({ id: `pc_${c.id}`, label: c.name, type: 'checkbox', value: pre.has(c.id), full: false })),
    { id: 'expr', label: ctx.t('zone.expr'), value: trap.per ? '' : plan.expr, maxlength: 40, hint: trap.per ? ctx.t('dj.tr.dartsHint', { dice: trap.per.dice, each: trap.tiers[p.tier]?.dmg?.[0]?.dice || '' }) : '' },
    { id: 'type', label: ctx.t('zone.type'), type: 'select', value: plan.type, options: [['', ctx.t('zone.typeNone')], ...DAMAGE_TYPES.map((d) => [d.id, ctx.termText(d.en, d.fr)])] },
    { id: 'ab', label: ctx.t('zone.save'), type: 'select', value: plan.ab, options: abOpts },
    { id: 'dc', label: ctx.t('rq.dc').replace(/\s*\(.*\)$/, ''), type: 'number', min: 1, max: 40, value: plan.dc ?? '' },
    { id: 'onSave', label: ctx.t('dj.tr.onSave'), type: 'seg', value: plan.onSave, options: [['half', ctx.t('dj.onSave.half')], ['none', ctx.t('dj.onSave.none')], ['full', ctx.t('dj.onSave.full')]], full: true },
  ];
  const v = await ctx.form({
    title: ctx.t('dj.tr.title', { name }), fields, wide: true, ok: ctx.t('dj.tr.ok'), intro: esc(ctx.t('dj.tr.intro')),
    validate: (x) => (x.ab && !(Number(x.dc) >= 1 && Number(x.dc) <= 40) ? ctx.t('rq.badDc', { min: 1, max: 40 }) : ''),
  });
  if (!v) return;
  try {
    const body = { op: 'trapTrigger', id: p.id, targets: chars.filter((c) => v[`pc_${c.id}`]).map((c) => c.id), type: v.type, ab: v.ab, onSave: v.onSave, ...(v.ab ? { dc: Number(v.dc) } : {}) };
    if (!trap.per || v.expr) body.expr = v.expr;
    const res = await send(ctx, map, body);
    if (res.request) ctx.store.invalidate(rqKey(ctx), { exact: true });
    const total = res.roll ? ctx.t('dj.tr.rolled', { n: res.roll.total, detail: res.roll.detail }) : ctx.t('dj.tr.noRoll');
    ctx.toast(`${total}${res.request ? ` · ${ctx.t('dj.tr.asked', { n: res.request.targets.length })}` : ''}`, { type: 'ok' });
  } catch (e) { fail(ctx, e); }
}
/** Fléchettes en combat : 1d3 lancé ici, puis autant de dés de dégâts (la feuille de zone prend une expression). */
function damageOfDarts(trap, tier) {
  const n = 1 + Math.floor(Math.random() * 3);
  return triggerPlan(trap, tier, { darts: n }).expr;
}

async function editPlaced(ctx, map, p) {
  const v = await ctx.form({
    title: ctx.t('dj.trapEdit'), ok: ctx.t('ui.save'),
    fields: [
      { id: 'name', label: ctx.t('dj.pick.name'), value: p.name || '', maxlength: TRAP_LIMITS.name, full: true },
      { id: 'note', label: ctx.t('dj.pick.note'), type: 'textarea', rows: 3, value: p.note || '', maxlength: TRAP_LIMITS.note, full: true },
    ],
  });
  if (!v) return;
  try { await send(ctx, map, { op: 'trapUpdate', id: p.id, patch: { name: v.name, note: v.note } }); } catch (e) { fail(ctx, e); }
}

// ------------------------------------------------------------ pièges maison
const ckOpts = (ctx, withNone) => [['', ctx.t('dj.hb.noTest')], ...(withNone ? [['none', ctx.t('dj.hb.noCheck')]] : []), ...SKILLS.map((s) => [`skill:${s.id}`, ctx.termText(s.en, s.fr)]), ...ABILITIES.map((a) => [`ab:${a.id}`, ctx.termText(`${a.en} Check`, `Test de ${a.fr}`)])];
const ckValue = (c) => (!c ? '' : c.none ? 'none' : c.skill ? `skill:${c.skill}` : c.ab ? `ab:${c.ab}` : '');
function ckFrom(v, dc, k, what) {
  if (!v) return null;
  if (v === 'none') return { k, none: true, what };
  const [kind, id] = v.split(':');
  return kind === 'skill' ? { k, skill: id, dc: Number(dc) || 10, what } : { k, ab: id, dc: Number(dc) || 10, what };
}
async function homebrewForm(ctx, cur = null) {
  const t0 = cur?.tiers?.[0] || {};
  const det = cur?.checks?.find((c) => c.k === 'detect');
  const dis = cur?.checks?.find((c) => c.k === 'disarm');
  const d0 = t0.dmg?.[0], d1 = t0.dmg?.[1];
  const dmgOpts = [['', ctx.t('zone.typeNone')], ...DAMAGE_TYPES.map((d) => [d.id, ctx.termText(d.en, d.fr)])];
  const v = await ctx.form({
    title: ctx.t(cur ? 'dj.hb.editTitle' : 'dj.hb.newTitle'), wide: true, ok: ctx.t('ui.save'), intro: esc(ctx.t('dj.hb.intro')),
    fields: [
      { id: 'name', label: ctx.t('dj.hb.name'), value: cur?.name || '', maxlength: TRAP_LIMITS.name, required: true, full: true },
      { id: 'sev', label: ctx.t('dj.hb.sev'), type: 'seg', value: t0.sev || '', options: [['', ctx.t('dj.hb.sevNone')], ['nuisance', sevText(ctx, 'nuisance')], ['deadly', sevText(ctx, 'deadly')]], full: true },
      { id: 'lv0', label: ctx.t('dj.hb.lvFrom'), type: 'number', min: 1, max: 20, value: t0.lv?.[0] ?? '' },
      { id: 'lv1', label: ctx.t('dj.hb.lvTo'), type: 'number', min: 1, max: 20, value: t0.lv?.[1] ?? '' },
      { id: 'trigger', label: ctx.t('dj.trigger'), value: L(ctx, cur?.trigger), maxlength: TRAP_LIMITS.text, full: true },
      { id: 'fx', label: ctx.t('dj.effect'), type: 'textarea', rows: 3, value: L(ctx, cur?.fx), maxlength: TRAP_LIMITS.fx, full: true },
      { id: 'det', label: ctx.t('dj.k.detect'), type: 'select', value: ckValue(det) || 'skill:perception', options: ckOpts(ctx, false) },
      { id: 'detDc', label: ctx.t('dj.hb.detDc'), type: 'number', min: 1, max: 40, value: det?.dc ?? 15 },
      { id: 'dis', label: ctx.t('dj.k.disarm'), type: 'select', value: ckValue(dis), options: ckOpts(ctx, true) },
      { id: 'disDc', label: ctx.t('dj.hb.disDc'), type: 'number', min: 1, max: 40, value: dis?.dc ?? 15 },
      { id: 'ab', label: ctx.t('zone.save'), type: 'select', value: t0.save?.ab || '', options: [['', ctx.t('zone.noSave')], ...ABILITIES.map((a) => [a.id, ctx.termText(a.en, a.fr)])] },
      { id: 'dc', label: ctx.t('dj.hb.saveDc'), type: 'number', min: 1, max: 40, value: t0.save?.dc ?? '' },
      { id: 'dice', label: ctx.t('zone.expr'), value: d0 ? d0.dice || String(d0.avg) : '', maxlength: 20, placeholder: '2d10' },
      { id: 'type', label: ctx.t('zone.type'), type: 'select', value: d0?.type || '', options: dmgOpts },
      { id: 'dice2', label: ctx.t('dj.hb.dice2'), value: d1 ? d1.dice || String(d1.avg) : '', maxlength: 20 },
      { id: 'type2', label: ctx.t('zone.type'), type: 'select', value: d1?.type || '', options: dmgOpts },
      { id: 'onSave', label: ctx.t('dj.tr.onSave'), type: 'seg', value: cur?.onSave || 'half', options: [['half', ctx.t('dj.onSave.half')], ['none', ctx.t('dj.onSave.none')], ['full', ctx.t('dj.onSave.full')]], full: true },
      { id: 'cond', label: ctx.t('dj.hb.cond'), type: 'select', value: cur?.conds?.[0]?.id || '', options: [['', ctx.t('dj.hb.condNone')], ...CONDITIONS.map((c) => [c.id, ctx.termText(c.en, c.fr)])], full: true },
      { id: 'magic', label: ctx.t('dj.magic'), type: 'checkbox', value: !!cur?.magic, full: true },
    ],
    validate: (x) => {
      if ((x.lv0 === '') !== (x.lv1 === '') || (x.lv0 !== '' && !(x.lv0 >= 1 && x.lv1 <= 20 && x.lv0 <= x.lv1))) return ctx.t('dj.hb.badLv');
      if (x.ab && !(x.dc >= 1 && x.dc <= 40)) return ctx.t('rq.badDc', { min: 1, max: 40 });
      if ((x.dice && !x.type) || (x.dice2 && !x.type2)) return ctx.t('dj.hb.needType');
      return '';
    },
  });
  if (!v) return null;
  const one = (s) => ({ en: s, fr: s });
  const dmg = [[v.dice, v.type], [v.dice2, v.type2]].filter(([d, t]) => d && t).map(([dice, type]) => ({ dice, type }));
  return {
    name: v.name, magic: v.magic, trigger: one(v.trigger), fx: one(v.fx), onSave: v.onSave,
    checks: [ckFrom(v.det, v.detDc, 'detect', one('')), ckFrom(v.dis, v.disDc, 'disarm', one(''))].filter(Boolean),
    conds: v.cond ? [{ id: v.cond, when: 'fail' }] : [],
    tiers: [{ lv: v.lv0 !== '' ? [v.lv0, v.lv1] : null, sev: v.sev || null, save: v.ab ? { ab: v.ab, dc: v.dc } : null, dmg }],
  };
}
async function homebrewSheet(ctx) {
  const cat = await ctx.store.fetch(trapsKey(ctx), { force: true }).catch(() => null);
  if (!cat) return;
  const list = cat.homebrew || [];
  const v = await ctx.form({
    title: ctx.t('dj.hb.title'), ok: ctx.t('dj.hb.go'), intro: esc(ctx.t('dj.hb.listIntro', { n: list.length })),
    fields: [{ id: 'pick', label: ctx.t('dj.hb.pick'), type: 'select', value: '', options: [['', ctx.t('dj.hb.new')], ...list.map((t) => [t.entryId, t.name])], full: true },
      ...(list.length ? [{ id: 'del', label: ctx.t('dj.hb.del'), type: 'checkbox', value: false, full: true }] : [])],
  });
  if (!v) return;
  const cur = v.pick ? list.find((t) => t.entryId === v.pick) : null;
  if (cur && v.del) {
    if (!(await ctx.confirm(ctx.t('dj.hb.delQ', { name: cur.name }), { danger: true, ok: ctx.t('mj.delete') }))) return;
    try { await ctx.api.del(ctx.path(`/traps/${cur.entryId}`), { queue: false }); ctx.store.invalidate(trapsKey(ctx), { exact: true }); ctx.toast(ctx.t('dj.hb.deleted'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
    return;
  }
  const body = await homebrewForm(ctx, cur);
  if (!body) return;
  try {
    if (cur) await ctx.api.put(ctx.path(`/traps/${cur.entryId}`), body, { queue: false });
    else await ctx.api.post(ctx.path('/traps'), body, { queue: false });
    ctx.store.invalidate(trapsKey(ctx), { exact: true });
    ctx.toast(ctx.t('dj.hb.saved'), { type: 'ok' });
  } catch (e) { fail(ctx, e); }
}

// ------------------------------------------------------------ actions
/** env : { curMap, model(ctx, map), scheduleSave(ctx, id, delay), flush(ctx, id), historyStep(ctx, map, dir) }. */
export function dungeonActions(env) {
  const cur = (ctx) => {
    const map = env.curMap(ctx);
    const m = map ? env.model(ctx, map) : null;
    if (!map || !m) return null;
    ctx.ui.djCols = m.cols;
    const dz = ctx.store.get(dungeonKey(ctx, map.id));
    const cat = ctx.store.get(trapsKey(ctx));
    return { map, m, dz, cat, rooms: roomsOf(map, m) };
  };
  const placedOf = (c, id) => (c.dz?.traps || []).find((p) => p.id === id) || null;
  return {
    'dj-room': (el, ctx) => { const k = Number(el.dataset.k); const c = cur(ctx); if (!c) return; const r = c.rooms[k]; ctx.set({ djRoom: r?.id ?? k, djTrap: null, tok: null, cell: null }); },
    'dj-back': (el, ctx) => {
      const c = cur(ctx);
      const p = c && ctx.ui.djTrap ? placedOf(c, ctx.ui.djTrap) : null;
      if (p && ctx.ui.djTrap && p.room && ctx.ui.djRoom === p.room) { ctx.set({ djTrap: null, tok: null }); return; }
      ctx.set({ djRoom: ctx.ui.djTrap || ctx.ui.tok ? ctx.ui.djRoom : null, djTrap: null, tok: null });
    },
    'dj-trap': (el, ctx) => ctx.set({ djTrap: el.dataset.id, tok: null }),
    'dj-room-edit': (el, ctx) => { const c = cur(ctx); if (c) editRoom(ctx, env, c.map, Number(el.dataset.k)); },
    'dj-reveal': (el, ctx) => { const c = cur(ctx); if (c) revealRoom(ctx, env, c.map, c.m, Number(el.dataset.k)); },
    'dj-tv': (el, ctx) => { const c = cur(ctx); if (c) showOnTv(ctx, env, c.map, Number(el.dataset.k)); },
    'dj-tv-clear': async (el, ctx) => { const c = cur(ctx); if (!c) return; try { await send(ctx, c.map, { op: 'tvClear' }); ctx.toast(ctx.t('dj.tv.cleared'), { type: 'ok' }); } catch (e) { fail(ctx, e); } },
    'dj-launch': (el, ctx) => { const c = cur(ctx); if (c) launchRoom(ctx, env, c.map, Number(el.dataset.k)); },
    'dj-launch-undo': (el, ctx) => { const c = cur(ctx); if (c) undoLaunch(ctx, c.map); },
    'dj-trap-new': (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const k = el.dataset.k !== undefined ? Number(el.dataset.k) : null;
      const cell = el.dataset.cell !== undefined ? Number(el.dataset.cell) : null;
      newTrap(ctx, env, c.map, c.m, { k, cell });
    },
    'dj-hb': (el, ctx) => homebrewSheet(ctx),
    'dj-tier': async (el, ctx) => { const c = cur(ctx); if (!c) return; try { await send(ctx, c.map, { op: 'trapUpdate', id: el.dataset.id, patch: { tier: Number(el.value) } }); } catch (e) { fail(ctx, e); } },
    'dj-st': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const p = placedOf(c, el.dataset.id); if (!p) return;
      const prev = p.st;
      try {
        await send(ctx, c.map, { op: 'trapUpdate', id: p.id, patch: { st: el.dataset.st } });
        ctx.toast(ctx.t('dj.stDone.' + el.dataset.st), { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => send(ctx, c.map, { op: 'trapUpdate', id: p.id, patch: { st: prev } }).catch((e) => fail(ctx, e)) } });
      } catch (e) { fail(ctx, e); }
    },
    'dj-ask': (el, ctx) => { const c = cur(ctx); if (!c) return; const p = placedOf(c, el.dataset.id); const trap = p && trapOf(c.cat, p.ref); if (trap) askCheck(ctx, c.map, p, trap, Number(el.dataset.i)); },
    'dj-trigger': (el, ctx) => { const c = cur(ctx); if (!c) return; const p = placedOf(c, el.dataset.id); const trap = p && trapOf(c.cat, p.ref); if (trap) trigger(ctx, c.map, c.m, p, trap, c.rooms); },
    'dj-trap-edit': (el, ctx) => { const c = cur(ctx); if (!c) return; const p = placedOf(c, el.dataset.id); if (p) editPlaced(ctx, c.map, p); },
    'dj-trap-del': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      const p = placedOf(c, el.dataset.id); if (!p) return;
      if (!(await ctx.confirm(ctx.t('dj.trapDelQ', { name: placedTitle(ctx, p, trapOf(c.cat, p.ref)) }), { danger: true, ok: ctx.t('dj.trapDel') }))) return;
      removeTrap(ctx, c.map, p.id);
    },
  };
}
