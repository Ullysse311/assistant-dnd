// 2.4 (lot 3, M5) : carte de région vivante (logique dans shared/region.js). La région vit dans map.data.region mais
// n'est jamais écrite par PATCH de la carte (services/cartes.js guardMapWrite la garde) ni servie avec elle
// (projectEntryData la retire) : routes …/entries/:id/region. Lecture = droit de lire la carte, puis projection pour qui
// n'en est ni l'auteur ni MJ (jets de rencontre, événements secrets et cases cachées retirés). Écriture = auteur de la
// carte ou MJ. Un pas ou un départ dégage le brouillard autour du groupe (fog.rev de la carte : version suivante, la
// table voit les cases s'ouvrir) ; une route reliée à une expédition résume son trajet dans data.route de l'expédition.
import { randomInt } from 'node:crypto';
import { newId, now } from '../lib/ids.js';
import { notFound, forbidden, bad, conflict } from '../lib/errors.js';
import { assertReadEntry, canReadEntry } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import { parseJson, toJson } from '../db/index.js';
import { gridInfo, rleDecode, rleEncode, alphabetOf, FEAT_CODES, REV_CODES, UNKNOWN, isFogged } from '../../shared/mapdata.js';
import { regionOf, projectRegion, applyRegionOp, RegionError, currentRoute, routeSummary } from '../../shared/region.js';
import { gameNow, hasGameTime } from '../../shared/gametime.js';
import { fullMapView } from './cartes.js';
import * as entries from './entries.js';

function mapRow(ctx, actor, id) {
  assertModule(ctx, actor, 'region'); // 2.6 (A14)
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  assertReadEntry(ctx, actor, row);
  if (row.type !== 'map') throw notFound('Élément introuvable.');
  return row;
}
/** Grille décodée de la carte (lettres, routes et villages, brouillard), ou null sans grille lisible. */
function gridOf(data) {
  if (!data?.grid) return null;
  try {
    const g = gridInfo(data.grid);
    const cells = rleDecode(data.grid.cells ?? '_' + g.n, g.n, alphabetOf(g) + UNKNOWN);
    const feat = data.grid.feat ? rleDecode(data.grid.feat, g.n, FEAT_CODES) : 'a'.repeat(g.n);
    const rev = isFogged(data) ? (data.fog.rev ? rleDecode(data.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n)) : null;
    return { g, cells, feat, rev };
  } catch { return null; }
}
function present(ctx, actor, row, data = parseJson(row.data), extra = {}) {
  const grid = gridOf(data);
  const full = fullMapView(actor, row);
  const reg = regionOf(data, grid ? grid.g.n : 0);
  return { id: row.id, region: projectRegion(reg, { full, rev: grid?.rev || null }), grid: !!grid, canEdit: full && !actor.readOnly && !!grid, ...extra };
}

export function get(ctx, actor, mapId) { return present(ctx, actor, mapRow(ctx, actor, mapId)); }

/** Résumé du trajet sur l'expédition reliée (data.route, écrit seulement ici ; services/entries.js le protège). */
function syncExpedition(ctx, actor, campaignId, mapId, route, t) {
  if (!route?.exp) return;
  const row = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'expedition' AND deleted_at IS NULL").get(route.exp, campaignId);
  if (!row) return;
  const d = parseJson(row.data) || {};
  const next = route.steps.length ? routeSummary(mapId, route) : null;
  if (JSON.stringify(d.route ?? null) === JSON.stringify(next)) return;
  const data = { ...d };
  if (next) data.route = next; else delete data.route;
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  entries.notify(ctx, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id), 'updated');
}

/** Une opération sur la région (voir applyRegionOp) ; renvoie la région vue par l'acteur, et le jet ou la proposition. */
export function op(ctx, actor, mapId, body = {}) {
  const row = mapRow(ctx, actor, mapId);
  if (actor.readOnly || actor.display || !fullMapView(actor, row)) throw forbidden('Seuls le MJ et l’auteur de la carte la font vivre.');
  const data = parseJson(row.data) || {};
  const grid = gridOf(data);
  if (!grid) throw bad('Cette carte n’a pas de grille : dessine-la ou cale une grille sur l’image d’abord.');
  // une expédition reliée doit être lisible par l'acteur, dans la campagne
  if (body.op === 'start' && body.exp) {
    const e = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'expedition' AND deleted_at IS NULL").get(String(body.exp), row.campaign_id);
    if (!e || !canReadEntry(ctx, actor, e)) throw notFound('Expédition introuvable.');
    assertModule(ctx, actor, 'expeditions');
    if (!String(body.title || '').trim()) body = { ...body, title: e.title };
  }
  const campaign = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(row.campaign_id);
  const settings = parseJson(campaign?.settings) || {};
  const before = regionOf(data, grid.g.n);
  const prevRoute = currentRoute(before) || before.routes[before.routes.length - 1] || null;
  let res;
  try {
    res = applyRegionOp(before, body, { ...grid, now: gameNowOrNull(settings), userId: actor.userId, newId: () => newId(10), rng: (n) => randomInt(1, n + 1) });
  } catch (e) {
    if (e instanceof RegionError) {
      if (e.code === 'conflict') throw conflict(e.message);
      if (e.code === 'not_found') throw notFound(e.message);
      throw bad(e.message, 'bad_region');
    }
    throw e;
  }
  // brouillard : les cases découvertes se dégagent pour tout le monde
  let fog = data.fog;
  let opened = 0;
  if (grid.rev && res.reveal.length) {
    const rev = grid.rev.split('');
    for (const i of res.reveal) if (rev[i] !== 'r') { rev[i] = 'r'; opened++; }
    if (opened) fog = { ...data.fog, rev: rleEncode(rev.join('')) };
  }
  const t = now();
  const nextData = { ...data, region: res.region, ...(opened ? { fog } : {}) };
  if (opened) ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(nextData), t, row.id);
  else ctx.db.prepare('UPDATE entries SET data = ?, updated_at = ? WHERE id = ?').run(toJson(nextData), t, row.id);
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  entries.notify(ctx, after, 'updated');
  // résumé sur l'expédition reliée (route en cours, ou celle qu'on vient de terminer ou de défaire)
  const routes = res.region.routes;
  const touched = currentRoute(res.region) || (prevRoute && routes.find((r) => r.id === prevRoute.id)) || null;
  if (touched) syncExpedition(ctx, actor, row.campaign_id, row.id, touched, t);
  else if (prevRoute && !routes.some((r) => r.id === prevRoute.id)) syncExpedition(ctx, actor, row.campaign_id, row.id, { ...prevRoute, steps: [] }, t);
  if (body.op === 'start' && prevRoute && prevRoute.id !== touched?.id) syncExpedition(ctx, actor, row.campaign_id, row.id, routes.find((r) => r.id === prevRoute.id) || prevRoute, t);
  return present(ctx, actor, after, nextData, { opened, ...(res.offer ? { offer: res.offer } : {}), ...(res.roll ? { roll: res.roll } : {}) });
}

const gameNowOrNull = (settings) => { const n = hasGameTime(settings) ? gameNow(settings) : null; return Number.isFinite(n) ? n : null; };
