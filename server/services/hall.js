// Accueil des campagnes (4.0.2, chantier accueil-campagnes) : ce que chaque carte de l'écran « Campagnes » montre pour
// donner envie d'entrer, calculé ici avec les droits du compte dans CHAQUE campagne dont il est membre (actorFor : rien
// d'une campagne dont il n'est pas membre). Pour chacune :
// - couverture : l'image publiée choisie par la couverture de « Ce soir » (services/couverture.js, même règle), sinon la
//   carte de région ou du monde publiée que le client dessine (shared/hall.js choisirCarte, même règle que « Ce soir ») ;
// - ses personnages (actifs, les siens : portrait, nom, classes et niveau), les autres membres (nom, rôle, et le portrait
//   de leur personnage actif tel que le compte le voit : characters.project, partage du joueur respecté) ;
// - session en cours, prochaine session (publiées à la table, couverture.js), sinon sondage de dates ouvert (publié) ;
// - dernière activité lisible par le compte (fil d'activité filtré : activity.listActivity).
// Une campagne archivée ou la campagne d'essai n'y figurent pas (l'écran les range à part). Logique pure : shared/hall.js.
import { parseJson } from '../db/index.js';
import { actorFor, entryReadableSql, sqlParams } from '../lib/perms.js';
import { offTypesSql, moduleOn } from '../lib/modules.js';
import { campaignTz, localDate } from '../lib/fuseau.js';
import { couverture } from './couverture.js';
import { project } from './characters.js';
import { listActivity } from './activity.js';
import { bacDe } from '../../shared/bacasable.js';
import { choisirCarte, sondageOuvert, trier, PERSOS_MAX, MEMBRES_MAX } from '../../shared/hall.js';

/** Ce qu'une carte de l'accueil dit d'un personnage (projection selon le partage de son joueur). */
function persoCourt(p) {
  if (!p) return null;
  return { id: p.id, campaignId: p.campaignId, ownerId: p.ownerId, name: p.name, portrait: p.portrait || null, portraitLook: p.portraitLook || null,
    ...(p.access === 'name' ? {} : { classes: p.classes || [], level: p.level ?? null }) };
}

/**
 * Résumé d'une campagne pour l'accueil, vu par l'acteur.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} settings
 * @param {number} now
 */
function resume(ctx, actor, settings, now) {
  const cid = actor.campaignId;
  const tz = campaignTz(settings);
  const today = localDate(now, tz);
  const c = couverture(ctx, actor, { now });
  const p = { cid, ...sqlParams(actor) };
  const pub = `e.campaign_id = @cid AND e.visibility = 'group' AND ${entryReadableSql('e')}${offTypesSql(ctx, cid)}`;

  // carte à dessiner (seulement sans image publiée) : identifiant et version, le client la lit avec ses droits
  let carte = null;
  if (!c.fond?.assetId) {
    const cartes = ctx.db.prepare(`SELECT e.id, e.version, e.visibility, e.data, e.updated_at FROM entries e WHERE ${pub} AND e.type = 'map' ORDER BY e.updated_at DESC LIMIT 12`).all(p)
      .map((r) => ({ id: r.id, version: r.version, visibility: r.visibility, updatedAt: r.updated_at, data: parseJson(r.data) }));
    const k = choisirCarte(cartes);
    if (k) carte = { id: k.id, version: k.version, updatedAt: k.updatedAt };
  }

  // personnages : les miens (le personnage actif choisi d'abord), puis le personnage actif de chaque autre membre
  const membres = ctx.db.prepare(`SELECT u.id, u.display_name AS name, m.role, m.prefs FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.campaign_id = ? ORDER BY CASE m.role WHEN 'gm' THEN 0 WHEN 'player' THEN 1 ELSE 2 END, u.display_name COLLATE NOCASE`).all(cid);
  const actifDe = new Map(membres.map((m) => [m.id, parseJson(m.prefs)?.activeCharacter || null]));
  const rows = ctx.db.prepare(`SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id
      WHERE c.campaign_id = ? AND c.status = 'active' AND json_extract(c.sheet, '$.hors') IS NULL ORDER BY c.updated_at DESC, c.id`).all(cid);
  const vus = rows.map((r) => project(actor, r)).filter((x) => !x.pregen?.free);
  const premier = (uid) => { const l = vus.filter((x) => x.ownerId === uid); return l.find((x) => x.id === actifDe.get(uid)) || l[0] || null; };
  const miens = vus.filter((x) => x.ownerId === actor.userId);
  const moi = premier(actor.userId);
  const persos = (moi ? [moi, ...miens.filter((x) => x !== moi)] : miens).slice(0, PERSOS_MAX).map(persoCourt);
  const autres = membres.filter((m) => m.id !== actor.userId);
  const membresVus = autres.slice(0, MEMBRES_MAX).map((m) => ({ id: m.id, name: m.name, role: m.role, perso: persoCourt(premier(m.id)) }));

  // prochaine session (couverture) ; sinon un sondage de dates ouvert (module « Disponibilités »)
  let sondage = null;
  if (!c.prochaine && !c.enCours && moduleOn(ctx, cid, 'dispos')) {
    const cal = ctx.db.prepare(`SELECT e.id, e.title, e.visibility, e.data FROM entries e WHERE ${pub} AND e.type = 'calendar' ORDER BY e.created_at DESC LIMIT 30`).all(p)
      .map((r) => ({ ...r, data: parseJson(r.data) }));
    sondage = sondageOuvert(cal, today);
  }

  const act = listActivity(ctx, actor, { limit: 1 })[0] || null;
  return {
    id: cid,
    today,
    couverture: { image: c.fond?.assetId ? { assetId: c.fond.assetId, entryId: c.fond.entryId, title: c.fond.title || '' } : null, carte },
    persos,
    membres: membresVus,
    membresTotal: autres.length,
    enCours: c.enCours,
    prochaine: c.enCours ? null : c.prochaine,
    sondage,
    activite: act?.createdAt || null,
  };
}

/**
 * GET /api/me/hall : { at, items } — une ligne par campagne active (ni archivée, ni campagne d'essai) dont le compte est
 * membre, dans l'ordre de l'accueil (session en cours, prochaine session, activité récente).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ now?: number }} [opts]
 */
export function hall(ctx, user, { now = Date.now() } = {}) {
  const camps = ctx.db.prepare(`SELECT c.id, c.name, c.settings FROM campaigns c JOIN memberships m ON m.campaign_id = c.id AND m.user_id = ?
      WHERE c.archived_at IS NULL ORDER BY c.created_at`).all(user.id);
  const items = [];
  for (const r of camps) {
    const s = parseJson(r.settings);
    if (bacDe(s)) continue;
    items.push({ name: r.name, ...resume(ctx, actorFor(ctx, user, r.id), s, now) });
  }
  return { at: new Date(now).toISOString(), items: trier(items).map(({ name: _n, ...x }) => x) };
}
