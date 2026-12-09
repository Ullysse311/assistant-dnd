// Accès des routes de server/routes/discord.js (annonces vers Discord, 3.2 lot 10 BK9). La Forge tourne en environnement
// d'essai : un envoi autorisé s'arrête à 409 essai (rien ne part, et le webhook posé n'est jamais appelé).
const WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/ForgeForgeForgeForgeForge_0123';

/**
 * Soirée planifiée neuve du MJ, publiée au groupe, et webhook Discord posé ; écrites par les services (une campagne
 * archivée ou un module éteint n'empêchent pas la préparation : c'est la requête qui doit être refusée).
 */
async function soireeNeuve(m, f) {
  const secrets = await m.imp('server/services/secrets.js');
  const entries = await m.imp('server/services/entries.js');
  const { actorFor } = await m.imp('server/lib/perms.js');
  secrets.setSecret(m.ctx, 'campaign', f.cid, 'discord_webhook', WEBHOOK);
  const mj = actorFor(m.ctx, m.comptes.mj, f.cid);
  const e = entries.create(m.ctx, mj, { type: 'session', title: 'Soirée annoncée par la Forge', visibility: 'group', data: { status: 'planned', date: '2026-12-19', time: '20:00' } });
  return { row: m.ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(e.id) };
}
const apercu = async (m, f) => ({ requete: { event: 'session_planned', id: (await soireeNeuve(m, f)).row.id } });
/** Corps de l'envoi : le texte exact composé par le serveur (en français pour tous les acteurs). */
const envoi = async (m, f) => {
  const { row } = await soireeNeuve(m, f);
  const discord = await m.imp('server/services/discord.js');
  const { text } = discord.texteAnnonce(m.ctx, f.cid, row, { event: 'session_planned', lang: 'fr' });
  return { corps: { event: 'session_planned', id: row.id, lang: 'fr', text, confirm: true } };
};

export default {
  'GET /campaigns/:cid/discord': { attendu: 'membre' },
  // le MJ (et l'auteur de la soirée, ici le MJ) : les autres membres 403, l'invité aussi
  'GET /campaigns/:cid/discord/preview': { attendu: 'mj', module: 'discord', avant: apercu, avantTous: true },
  'POST /campaigns/:cid/discord': { attendu: 'mj', module: 'discord', ok: '409 essai', avant: envoi, avantTous: true },
};
