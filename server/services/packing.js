// 2.4 (lot 3, J2) : préparer l'expédition. Sur une expédition validée, la liste commune des inscrits : besoins du groupe
// (shared/packing.js), promesses de chaque personnage inscrit (« J'apporte », préremplies depuis son sac côté client),
// ce qui manque, et les manques du groupe tirés des synergies (personne ne soigne, ne voit dans le noir, n'éclaire la
// route), calculés ici sur les fiches des inscrits (seuls les libellés sortent). data.packing ne s'écrit que par ce
// service (services/entries.js le protège) ; le rappel de la veille dit ce qui reste à apporter (services/reminders.js).
import { now } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry, leadsExpedition } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import * as entries from './entries.js';
import { packingSummary } from './followers.js';
import { capabilities, CAPS } from '../../shared/synergies.js';
import { PACK_BASE, PACK_GAPS, PACK_LIMITS, packingOf, packNeeds, packStatus, cleanPledge } from '../../shared/packing.js';

const int = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const signupsOf = (d) => (Array.isArray(d?.signups) ? d.signups.filter((s) => s && s.userId && s.characterId) : []);

function loadExp(ctx, actor, id) {
  assertModule(ctx, actor, 'expeditions'); // 2.6 (A14)
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.type !== 'expedition' || row.deleted_at || row.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, row)) throw notFound('Expédition introuvable.');
  return row;
}
function save(ctx, actor, row, packing) {
  const t = now();
  const data = { ...(parseJson(row.data) || {}), packing };
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  entries.notify(ctx, after, 'updated');
  return after;
}
/** Seules les promesses des personnages encore inscrits sont gardées. */
const keepParty = (p, d) => { const party = new Set(signupsOf(d).map((s) => s.characterId)); return Object.fromEntries(Object.entries(p.pledges || {}).filter(([cid]) => party.has(cid))); };

/** Manques du groupe (capacités que personne parmi les inscrits n'apporte). */
function gapsOf(ctx, row, d) {
  const ids = signupsOf(d).map((s) => s.characterId);
  if (!ids.length) return [];
  const have = new Set();
  for (const id of ids) {
    const c = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ? AND campaign_id = ?').get(id, row.campaign_id);
    for (const k of capabilities(parseJson(c?.sheet) || {})) have.add(k);
  }
  return PACK_GAPS.filter((k) => !have.has(k)).map((cap) => ({ cap, fr: CAPS[cap].fr, en: CAPS[cap].en }));
}

/** La liste vue par un membre qui lit l'expédition. */
export function view(ctx, actor, id) {
  const row = loadExp(ctx, actor, id);
  const d = parseJson(row.data) || {};
  const p = packingOf(d);
  const party = signupsOf(d);
  const names = Object.fromEntries(party.map((s) => [s.characterId, ctx.db.prepare('SELECT name FROM characters WHERE id = ?').get(s.characterId)?.name || '?']));
  return {
    days: p.days, off: p.off, custom: p.custom, people: party.length,
    items: packStatus(d, party).map((x) => ({ ...x, who: x.who.map((w) => ({ ...w, name: names[w.characterId] || '?' })) })),
    gaps: gapsOf(ctx, row, d),
    mine: party.filter((s) => s.userId === actor.userId).map((s) => ({ characterId: s.characterId, name: names[s.characterId], items: p.pledges[s.characterId]?.items || {} })),
    canEdit: actor.isGm || leadsExpedition(actor, row.id) || row.owner_id === actor.userId, // 2.6 (M13) : MJ invité de la sortie
    status: d.status || 'proposed',
    // 2.9 (M12) : porteurs (charge ajoutée à celle du groupe), porte-torches et guides engagés pour la sortie
    followers: packingSummary(ctx, actor, row),
  };
}

/** « J'apporte » : la promesse d'un personnage inscrit (le sien). */
export function pledge(ctx, actor, id, b = {}) {
  const row = loadExp(ctx, actor, id);
  const d = parseJson(row.data) || {};
  const s = signupsOf(d).find((x) => x.characterId === String(b.characterId || ''));
  if (!s || s.userId !== actor.userId) throw forbidden('Inscris d’abord ton personnage à cette expédition.');
  const p = packingOf(d);
  const items = cleanPledge(b.items, packNeeds(d, signupsOf(d).length));
  const pledges = { ...keepParty(p, d) };
  if (Object.keys(items).length) pledges[s.characterId] = { userId: actor.userId, items, at: now() };
  else delete pledges[s.characterId];
  save(ctx, actor, row, { ...(d.packing || {}), days: p.days, off: p.off, custom: p.custom, pledges });
  return view(ctx, actor, id);
}

/** Durée prévue et liste des besoins : l'organisateur ou un MJ. */
export function setup(ctx, actor, id, b = {}) {
  const row = loadExp(ctx, actor, id);
  if (!actor.isGm && !leadsExpedition(actor, row.id) && row.owner_id !== actor.userId) throw forbidden('Seuls l’organisateur et le MJ changent la liste.');
  const d = parseJson(row.data) || {};
  const p = packingOf(d);
  const next = { ...(d.packing || {}), days: p.days, off: p.off, custom: p.custom, pledges: keepParty(p, d) };
  if (b.days !== undefined) {
    const n = int(b.days);
    if (n === null || n < 1 || n > PACK_LIMITS.days) throw bad(`Durée invalide : de 1 à ${PACK_LIMITS.days} jours.`);
    next.days = n;
  }
  if (b.off !== undefined) {
    if (!Array.isArray(b.off)) throw bad('Liste invalide.');
    next.off = [...new Set(b.off.map(String))].filter((x) => PACK_BASE.some((y) => y.id === x));
  }
  if (b.custom !== undefined) {
    if (!Array.isArray(b.custom) || b.custom.length > PACK_LIMITS.custom) throw bad(`Liste invalide : ${PACK_LIMITS.custom} lignes au plus.`);
    next.custom = packingOf({ packing: { custom: b.custom } }).custom;
    const ids = new Set();
    next.custom = next.custom.map((c) => { let k = c.id; for (let i = 2; ids.has(k); i++) k = `${c.id}-${i}`; ids.add(k); return { ...c, id: k }; });
  }
  save(ctx, actor, row, next);
  return view(ctx, actor, id);
}
