// 4.3 (chantier cartographes) : la « Carte des joueurs », calque que les membres tracent de mémoire par-dessus une carte
// (logique dans shared/calque.js). Le calque vit dans map.data.calque mais n'est jamais écrit par PATCH de la carte
// (services/cartes.js guardMapWrite le garde) ni servi avec elle (projectEntryData le retire) : routes
// …/entries/:id/calque, comme le plateau, la région et le donjon. La carte du MJ n'est jamais touchée.
// Lecture = droit de lire la carte (jamais l'écran de table). Écriture = membre joueur ou MJ qui lit la carte (jamais
// un invité, un acteur en lecture seule ni l'écran de table) ; chacun corrige et retire les siens ; le MJ, ou un
// organisateur d'une campagne tenue par les joueurs (geste `calque`, shared/tenue.js), retire un élément d'un autre et
// masque le calque. Une écriture ne change pas la version de la carte (l'éditeur du MJ n'est pas dérangé) ; temps réel :
// { kind: 'calque', id } à qui lit la carte, avec le calque tel qu'il le voit.
import { newId, now } from '../lib/ids.js';
import { notFound, forbidden, bad } from '../lib/errors.js';
import { assertReadEntry, canReadEntry, peutCommeMj } from '../lib/perms.js';
import { parseJson, toJson } from '../db/index.js';
import { donneesPretes } from '../schemas/index.js';
import { appliquerCalque, projeterCalque, CalqueError } from '../../shared/calque.js';

/** Messages des refus (codes de shared/calque.js CalqueError), traduits à la sortie (server/lib/i18n.js). */
const MSG_CALQUE = {
  op: 'Opération inconnue sur la carte des joueurs.',
  position: 'Position hors de la carte.',
  trace: 'Tracé illisible : au moins deux points sur la carte, 200 au plus.',
  nom: 'Un repère a besoin d’un nom.',
  plein: 'La carte des joueurs est pleine : retirez d’abord des repères ou des tracés.',
  points: 'La carte des joueurs a trop de points de tracé : retirez d’abord des tracés.',
  inconnu: 'Repère ou tracé introuvable.',
  auteur: 'Seul son auteur corrige un repère ou un tracé ; le MJ ou un organisateur peut seulement le retirer.',
  masque: 'Le MJ a masqué la carte des joueurs.',
  moderateur: 'Seuls le MJ et les organisateurs masquent la carte des joueurs.',
  retour: 'Ce repère ou ce tracé ne peut plus être remis.',
};

/** Le MJ (ou un organisateur, dans une campagne tenue par les joueurs) modère le calque. */
export const peutModerer = (ctx, actor) => peutCommeMj(ctx, actor, 'calque');
/** Membre qui écrit sur le calque : joueur ou MJ, jamais un invité, un acteur en lecture seule ni l'écran de table. */
const ecrivain = (actor) => !!actor && !actor.readOnly && !actor.display && (actor.role === 'player' || actor.role === 'gm');

function mapRow(ctx, actor, id) {
  if (!actor || actor.display) throw forbidden('L’écran de table ne montre pas la carte des joueurs.');
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  assertReadEntry(ctx, actor, row);
  if (row.type !== 'map') throw notFound('Élément introuvable.');
  return row;
}

/** Noms des auteurs (identifiant → nom affiché ; « Ancien membre » pour un compte supprimé). */
function auteurs(ctx, items) {
  const ids = [...new Set(items.map((e) => e.by))];
  if (!ids.length) return {};
  const rows = ctx.db.prepare(`SELECT id, display_name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  const out = Object.fromEntries(ids.map((id) => [id, '?']));
  for (const r of rows) out[r.id] = r.display_name || '?';
  return out;
}

/** Vue d'un lecteur : calque projeté, noms des auteurs, droits. */
function present(ctx, actor, row, data = parseJson(row.data) || {}, extra = {}) {
  const moderateur = peutModerer(ctx, actor);
  const calque = projeterCalque(data.calque, { moderateur });
  return {
    id: row.id, calque, auteurs: auteurs(ctx, calque.items), joueurs: data.joueurs === true,
    canWrite: ecrivain(actor) && (!calque.masque || moderateur), canModerate: moderateur, ...extra,
  };
}

/** Calque d'une carte lisible, tel que l'acteur le voit. */
export function get(ctx, actor, mapId) { return present(ctx, actor, mapRow(ctx, actor, mapId)); }

/** Une opération (voir appliquerCalque) ; rend la vue de l'acteur avec `item` (identifiant de l'élément touché). */
export function op(ctx, actor, mapId, body = {}) {
  const row = mapRow(ctx, actor, mapId);
  if (!ecrivain(actor)) throw forbidden('Un invité ne trace rien sur la carte des joueurs.');
  const t = now();
  let res = null, data = null;
  ctx.db.transaction(() => {
    // relue dans la transaction : deux gestes simultanés ne s'écrasent jamais (chacun part de la carte enregistrée)
    const cur = ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(row.id);
    const avant = parseJson(cur?.data) || {};
    try {
      res = appliquerCalque(avant.calque, body, { userId: actor.userId, moderateur: peutModerer(ctx, actor), now: t, newId: () => newId(10) });
    } catch (e) {
      if (!(e instanceof CalqueError)) throw e;
      const msg = MSG_CALQUE[/** @type {keyof typeof MSG_CALQUE} */ (e.code)] || MSG_CALQUE.op;
      if (e.code === 'inconnu') throw notFound(msg);
      if (['auteur', 'masque', 'moderateur'].includes(e.code)) throw forbidden(msg);
      throw bad(msg, e.code === 'plein' || e.code === 'points' ? 'calque_plein' : 'bad_calque');
    }
    // la data de la carte passe par son schéma de domaine (clé `calque` documentée) ; le reste est gardé tel quel
    data = donneesPretes('map', { ...avant, calque: res.calque }, { avant });
    ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(toJson(data), row.id);
  })();
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  // temps réel : seuls ceux qui lisent la carte l'apprennent, chacun avec le calque tel qu'il le voit
  ctx.hub?.publish(row.campaign_id, { kind: 'calque', id: row.id, action: 'updated' }, (a) => !a.display && canReadEntry(ctx, a, after), {
    project: (a) => { if (a.display || !canReadEntry(ctx, a, after)) return null; return { item: present(ctx, a, after, data) }; },
  });
  return present(ctx, actor, after, data, res?.item ? { item: res.item.id } : {});
}

/** Calque d'une carte pour le connecteur Claude (lecture seule, mêmes droits) ; null si l'acteur ne le lit pas. */
export function pourLecteur(ctx, actor, mapId) {
  try { return get(ctx, actor, mapId); } catch { return null; }
}
