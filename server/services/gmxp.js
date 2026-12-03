// XP attribuée par le MJ (2.0, chantier J pour l'outil `award_xp` du connecteur Claude ; réutilisable par la route du MJ
// du chantier H). Sur le modèle de services/bonuses.js : c'est l'un des rares cas où un MJ écrit dans la fiche d'un
// joueur de sa campagne, et seulement dans le registre d'XP (action `xp` du moteur : sheet.xp et sheet.xpLog).
// Chaque attribution garde une révision de la fiche (le joueur voit l'historique et peut annuler), une ligne d'activité
// bilingue et une notification au joueur. Le MJ ne lit rien de la fiche par ce chemin : le résultat ne donne le total
// et la montée de niveau disponible que pour une fiche que le MJ peut déjà lire en entier (partage « MJ : fiche complète »).
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import { canReadEntry } from '../lib/perms.js';
import { loadRules, saveSheetAs } from './characters.js';
import { notifyUser } from './notifications.js';

const MAX_CHARS = 30;

function rowOf(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT c.*, u.display_name AS owner_name, u.lang AS owner_lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  return row;
}

/** Numéro de séance (data.number) d'une entrée « session » lisible par le MJ, sinon null. */
function sessionNumber(ctx, actor, sessionId) {
  if (!sessionId) return null;
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(sessionId));
  if (!row || row.type !== 'session' || !canReadEntry(ctx, actor, row)) throw bad('Session introuvable.');
  const n = parseJson(row.data)?.number;
  return n !== undefined && n !== null && n !== '' ? String(n) : null;
}

/**
 * Attribue `amount` XP à chacun des personnages `characterIds` de la campagne (MJ seulement).
 * input : { characterIds: string[], amount: entier 1..1 000 000, reason?, sessionId? }.
 * Renvoie { items: [{ characterId, name, amount, xp?, level?, levelUp? }] } (xp, level et levelUp seulement si le MJ
 * voit la fiche complète).
 */
export async function award(ctx, actor, input = {}) {
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  const R = await loadRules();
  const ids = [...new Set((Array.isArray(input.characterIds) ? input.characterIds : [input.characterIds]).filter(Boolean).map(String))];
  if (!ids.length) throw bad('Champ « personnages » obligatoire.', 'missing_field', { field: 'personnages' });
  if (ids.length > MAX_CHARS) throw bad(`${MAX_CHARS} personnages au plus.`);
  const amount = int(input.amount, { name: 'XP', min: 1, max: 1000000 });
  const reason = str(input.reason ?? '', { name: 'motif', max: 200 });
  const session = sessionNumber(ctx, actor, input.sessionId);
  const gmName = actor.user?.displayName || '';
  // tout est vérifié avant d'écrire : un identifiant inconnu n'attribue rien à personne
  const rows = ids.map((id) => rowOf(ctx, actor, id));
  const items = [];
  for (const r0 of rows) {
    let done = null;
    for (let attempt = 0; attempt < 4 && !done; attempt++) {
      const row = attempt ? rowOf(ctx, actor, r0.id) : r0;
      const args = { amount, reason, by: gmName || undefined, ...(session ? { session } : {}) };
      const at = new Date().toISOString();
      let res;
      try { res = R.apply(parseJson(row.sheet), 'xp', args, { lang: row.owner_lang === 'en' ? 'en' : 'fr', now: at }); } catch (e) {
        if (e?.name === 'RuleError') throw bad(e.message, 'rule');
        throw e;
      }
      const alt = R.apply(parseJson(row.sheet), 'xp', args, { lang: row.owner_lang === 'en' ? 'fr' : 'en', now: at });
      const lang = row.owner_lang === 'en' ? 'en' : 'fr';
      const label = (q, d, l) => ({ q: l === 'en' ? `${q} (GM)` : `${q} (MJ)`, d });
      const i18n = { [lang]: label(res.q, res.d, lang), [lang === 'en' ? 'fr' : 'en']: label(alt.q, alt.d, lang === 'en' ? 'fr' : 'en') };
      const ok = ctx.db.transaction(() => {
        const cur = ctx.db.prepare('SELECT version FROM characters WHERE id = ?').get(row.id);
        if (!cur || cur.version !== row.version) return false;
        // l'historique de la fiche est lu par son joueur : libellé dans sa langue
        saveSheetAs(ctx, actor, row, res.sheet, { q: i18n[lang].q, d: i18n[lang].d, i18n });
        return true;
      })();
      if (ok) done = { row, res };
    }
    if (!done) throw conflict('La fiche change trop vite : réessaie.');
    const { row, res } = done;
    const full = row.share_gm === 'full' || row.owner_id === actor.userId;
    const levelUp = (res.msgs || []).some((m) => m.code === 'level-up-available');
    const item = { characterId: row.id, name: row.name, amount };
    if (full) Object.assign(item, { xp: res.sheet.xp, level: res.sheet.level || 1, levelUp });
    items.push(item);
    if (row.owner_id !== actor.userId) {
      const title = `XP +${amount}${reason ? ` (${reason})` : ''}`;
      notifyUser(ctx, row.owner_id, actor.campaignId, 'gm_xp', { characterId: row.id, name: row.name, amount, reason, by: gmName, title, levelUp });
    }
  }
  return { items };
}
