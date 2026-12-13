// Couverture de campagne (3.2, lot 9, VP10, chantier couverture-livre) : ce que montre l'accueil d'une campagne quand il
// prend l'allure d'une couverture de livre. Tout est choisi ici, au serveur, avec les droits du lecteur ET une règle
// plus stricte : seulement ce qui est publié à la table (visibility 'group'), même pour un MJ (une couverture peut se
// montrer à l'écran de table ou en partage d'écran : jamais une carte, une ligne du fil ni une citation non publiées).
// - fond : carte publiée (région ou monde d'abord) dont l'image servie aux joueurs (l'image masquée sous le brouillard,
//   publicImageOf) est un fichier publié de la campagne ; sinon une illustration publiée (document remis) ; sinon rien ;
// - prochaine soirée : séance planifiée ou sortie confirmée publiée, heure locale de la campagne convertie en instant ;
// - soirée en cours ; frise des derniers événements publiés (lignes du fil, séances) ; citation publiée la plus récente.
// Logique pure dans shared/couverture.js (testée dans test/shared/couverture.test.js).
import { parseJson } from '../db/index.js';
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { offTypesSql } from '../lib/modules.js';
import { campaignTz, localDate, zonedToUtc } from '../lib/fuseau.js';
import { publicImageOf } from '../../shared/mapdata.js';
import { prochaineSoiree, choisirFond, frise, texteCourt, sansGuillemets } from '../../shared/couverture.js';
import { vocabWord } from '../../shared/modules.js';

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ now?: number }} [opts]
 */
export function couverture(ctx, actor, { now = Date.now() } = {}) {
  const cid = actor.campaignId;
  const camp = ctx.db.prepare('SELECT name, settings FROM campaigns WHERE id = ?').get(cid);
  const settings = parseJson(camp?.settings);
  const tz = campaignTz(settings);
  const today = localDate(now, tz);
  const p = { cid, ...sqlParams(actor) };
  // publié ET lisible par ce lecteur (modules éteints exclus) : la seule porte de ce service
  const pub = `e.campaign_id = @cid AND e.visibility = 'group' AND ${entryReadableSql('e')}${offTypesSql(ctx, cid)}`;
  const asset = ctx.db.prepare('SELECT id, visibility, mime FROM assets WHERE id = ? AND campaign_id = ?');

  // ---- fond : cartes publiées, puis illustrations publiées
  const cands = [];
  for (const r of ctx.db.prepare(`SELECT e.id, e.type, e.title, e.visibility, e.data, e.updated_at FROM entries e WHERE ${pub} AND e.type IN ('map', 'handout') ORDER BY e.updated_at DESC LIMIT 60`).all(p)) {
    const d = parseJson(r.data);
    const img = r.type === 'map' ? publicImageOf(d) : d.assetId;
    if (!img) continue;
    const a = asset.get(String(img), cid);
    cands.push({ id: r.id, title: r.title, kind: r.type === 'map' ? 'map' : 'handout', visibility: r.visibility, level: r.type === 'map' ? d.level || null : null, updatedAt: r.updated_at, asset: a || null });
  }
  const fond = choisirFond(cands);

  // ---- prochaine soirée et soirée en cours
  const soirees = ctx.db.prepare(`SELECT e.id, e.type, e.title, e.visibility, e.data FROM entries e WHERE ${pub} AND e.type IN ('session', 'expedition')
      AND (e.data_date IS NULL OR e.data_date >= @hier) ORDER BY e.data_date LIMIT 200`).all({ ...p, hier: localDate(now - 86400e3, tz) })
    .map((r) => ({ ...r, data: parseJson(r.data) }));
  const prochaine = prochaineSoiree(soirees, { today, now, toUtc: (date, time) => zonedToUtc(date, time || '00:00', tz) });
  const live = ctx.db.prepare(`SELECT e.id, e.title FROM entries e WHERE ${pub} AND e.type = 'session' AND json_extract(e.data, '$.status') = 'live' ORDER BY e.created_at DESC LIMIT 1`).get(p);

  // ---- frise : lignes du fil et séances publiées (lancées ou terminées : une séance planifiée n'est pas un événement)
  const lignes = ctx.db.prepare(`SELECT e.id, e.type, e.title, e.body, e.visibility, e.data, e.created_at FROM entries e WHERE ${pub} AND (e.type = 'event'
      OR (e.type = 'session' AND COALESCE(json_extract(e.data, '$.status'), 'ended') IN ('live', 'ended'))) ORDER BY e.created_at DESC LIMIT 24`).all(p)
    .map((r) => { const d = parseJson(r.data); return { id: r.id, type: r.type, title: r.type === 'session' ? r.title : '', body: r.type === 'session' ? '' : r.body || r.title, visibility: r.visibility, createdAt: r.created_at, kind: r.type === 'session' ? 'session' : d.kind || null }; });

  // ---- citation publiée la plus récente
  const q = ctx.db.prepare(`SELECT e.title, e.body, e.data FROM entries e WHERE ${pub} AND e.type = 'quote' ORDER BY e.created_at DESC LIMIT 1`).get(p);
  const citation = q ? { text: sansGuillemets(texteCourt(q.title, q.body, 200)), author: String(parseJson(q.data).author || '').slice(0, 80) || null } : null;

  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  return {
    name: camp?.name || '',
    guild: vocabWord(settings, 'guild', lang) || null,
    tz,
    today,
    fond,
    prochaine,
    enCours: live ? { id: live.id, title: live.title } : null,
    frise: frise(lignes),
    citation: citation?.text ? citation : null,
  };
}
