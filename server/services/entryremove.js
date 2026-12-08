// Revue serveur (2.10) : supprimer une entrée par la route commune (DELETE /entries/:id, outil delete_entry du
// connecteur) passe par le service de son type quand il en a un : un sondage ouvert est fermé (il ne revient pas ouvert
// de la corbeille), une ambiance diffusée quitte l'écran de table, un suivant est retiré par qui le gère. Les droits
// sont alors ceux de ce service.
import { canReadEntry } from '../lib/perms.js';
import * as entries from './entries.js';
import * as polls from './polls.js';
import * as ambiance from './ambiance.js';
import * as followers from './followers.js';
import * as morceaux from './morceaux.js';

// handout (3.1, MJ10) : un document en morceaux part à la corbeille avec ses morceaux (sinon, comme une entrée)
const BY_TYPE = { poll: polls.remove, ambiance: ambiance.remove, follower: followers.remove, handout: morceaux.retirer };

export function removeEntry(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL').get(String(id || ''), actor.campaignId);
  // ce que l'acteur ne lit pas reste à entries.remove (404, sans rien dire du type)
  const fn = row && canReadEntry(ctx, actor, row) ? BY_TYPE[row.type] : null;
  return fn ? fn(ctx, actor, id) : entries.remove(ctx, actor, id);
}
