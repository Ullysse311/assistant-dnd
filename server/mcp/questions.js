// Connecteur Claude (3.1, lot 7, IA5) : questions au joueur PENDANT un outil (élicitation, spécification 2025-11-25,
// mode formulaire). Crochet avant l'outil, sans toucher au corps des outils :
// - publish_entry, et create_entry avec une visibilité autre que « private » : confirmer la publication (action partagée) ;
// - cast_spell sans level ni pact, quand plusieurs emplacements conviennent : lequel ;
// - buy_from_shop, et roll_dice avec check, sans character_id, quand le joueur a plusieurs personnages actifs : lequel.
// La question part seulement si le client l'annonce (capacité « elicitation ») et si l'appel répond en flux (index.js) ;
// sinon l'outil se comporte exactement comme avant (Claude demande dans la conversation, comme le disent les consignes).
// Refus ou abandon : l'outil ne fait rien et le dit. La question ne contient que ce que le membre voit déjà (ses entrées,
// ses personnages, ses emplacements) et ne demande jamais d'information sensible (pas de mot de passe, pas de jeton).
// Une réponse n'est remise qu'à l'appel du même compte et de la même famille de jetons (connexions.js).
import { ElicitResultSchema } from '@modelcontextprotocol/sdk/types.js';
import * as entries from '../services/entries.js';
import * as characters from '../services/characters.js';
import { peutDemander, DELAI_QUESTION_MS } from './connexions.js';

/** Révision à partir de laquelle « mode: "form" » et les choix titrés (oneOf) existent ; avant : enum + enumNames. */
export const REVISION_FORMULAIRE = '2025-11-25';
const recente = (v) => String(v || '') >= REVISION_FORMULAIRE;

/**
 * Pose une question au joueur ; null si c'est impossible (client sans élicitation, appel sans flux, délai dépassé, erreur).
 * @param {any} extra contexte de la requête MCP (sendRequest relié à l'appel en cours)
 * @param {{ caps?: any, version?: string, flux?: boolean }} conn
 * @param {{ message: string, schema: any }} q
 * @returns {Promise<{ action: 'accept'|'decline'|'cancel', content?: Record<string, any> } | null>}
 */
export async function demander(extra, conn, { message, schema }) {
  if (typeof extra?.sendRequest !== 'function' || !conn?.flux || !peutDemander(conn.caps)) return null;
  /** @type {any} */
  const params = { message, requestedSchema: schema };
  if (recente(conn.version)) params.mode = 'form';
  try {
    const r = await extra.sendRequest({ method: 'elicitation/create', params }, ElicitResultSchema, { timeout: DELAI_QUESTION_MS });
    return r && ['accept', 'decline', 'cancel'].includes(r.action) ? /** @type {any} */ (r) : null;
  } catch {
    return null;
  }
}

/**
 * Champ « un choix parmi » dans la forme que comprend le client.
 * @param {string} version @param {string} title @param {{ value: string, label: string }[]} choix @param {string} [def]
 */
export function champChoix(version, title, choix, def) {
  const d = def != null ? { default: def } : {};
  if (recente(version)) return { type: 'string', title, oneOf: choix.map((c) => ({ const: c.value, title: c.label })), ...d };
  return { type: 'string', title, enum: choix.map((c) => c.value), enumNames: choix.map((c) => c.label), ...d };
}

/**
 * Crochet avant l'outil.
 * @param {{ ctx: any, lang: string, T?: (en: string, fr: string) => string, conn: { caps?: any, version?: string, flux?: boolean }, actorIn: (c?: string) => any, actorForEntry: (id: string, c?: string) => any, actorForCharacter: (id: string, c?: string) => any }} B
 */
export function crochetQuestions(B) {
  const en = B.lang === 'en';
  const L = (fr, e) => (en ? e : fr);
  const actif = () => !!B.conn?.flux && peutDemander(B.conn?.caps);
  const version = String(B.conn?.version || '');
  const cible = (v) => ({ group: L('tout le groupe', 'the whole group'), gm: L('le MJ', 'the GM'), custom: L('les membres choisis', 'the chosen members') })[v] || v;
  /** Résultat « rien n'a été fait » (pas de structuredContent : forme d'erreur, que tout schéma de sortie accepte). */
  const annule = (quoi) => ({ isError: true, content: [{ type: 'text', text: L(`Annulé par le joueur (cancelled) : ${quoi} Ne recommence pas sans qu’il le demande.`, `Cancelled by the player: ${quoi} Do not retry unless they ask.`) }] });

  /** Confirmation d'une publication ; null = continuer, sinon le résultat à rendre. */
  async function confirmer(extra, message, rien) {
    const champ = L('Confirmer', 'Confirm');
    const r = await demander(extra, B.conn, { message, schema: { type: 'object', properties: { confirmer: { type: 'boolean', title: champ, default: true } }, required: ['confirmer'] } });
    if (!r) return null; // pas de réponse : comportement d'avant (Claude a déjà demandé dans la conversation)
    if (r.action === 'accept' && r.content?.confirmer === true) return null;
    return annule(rien);
  }

  /** Personnages actifs du joueur dans la campagne visée (les siens seulement). */
  function mesPersonnages(actor) {
    try { return characters.list(B.ctx, actor, { owner: 'me', status: 'active' }); } catch { return []; }
  }
  async function choisirPersonnage(extra, actor, args) {
    const mine = mesPersonnages(actor);
    if (mine.length < 2) return { args };
    const r = await demander(extra, B.conn, {
      message: L('Pour quel personnage ?', 'For which character?'),
      schema: { type: 'object', properties: { personnage: champChoix(version, L('Personnage', 'Character'), mine.map((c) => ({ value: c.id, label: c.name }))) }, required: ['personnage'] },
    });
    if (!r) return { args };
    const id = r.content?.personnage;
    if (r.action !== 'accept' || !mine.some((c) => c.id === id)) return { fin: annule(L('aucun personnage choisi, rien n’a été fait.', 'no character chosen, nothing was done.')) };
    return { args: { ...args, character_id: id } };
  }

  return {
    /**
     * @param {string} name @param {any} args @param {any} extra
     * @returns {Promise<{ args: any, fin?: undefined } | { fin: any, args?: undefined }>}
     */
    async avant(name, args, extra) {
      if (!actif() || !extra) return { args };
      try {
        if (name === 'publish_entry' && args.visibility && args.visibility !== 'private') {
          let titre = '';
          try { titre = entries.get(B.ctx, B.actorForEntry(args.id, args.campaign), args.id, { withContext: false }).title || ''; } catch { return { args }; }
          const fin = await confirmer(extra, L(`Publier « ${titre} » pour ${cible(args.visibility)} ? Ils la verront.`, `Publish “${titre}” to ${cible(args.visibility)}? They will see it.`), L('rien n’a été publié.', 'nothing was published.'));
          return fin ? { fin } : { args };
        }
        if (name === 'create_entry' && args.visibility && args.visibility !== 'private') {
          const fin = await confirmer(extra, L(`Créer « ${String(args.title || '').slice(0, 200)} » visible par ${cible(args.visibility)} ?`, `Create “${String(args.title || '').slice(0, 200)}” visible to ${cible(args.visibility)}?`), L('rien n’a été créé.', 'nothing was created.'));
          return fin ? { fin } : { args };
        }
        if (name === 'cast_spell' && args.level == null && !args.pact && !args.ritual && !args.free && args.character_id) return await emplacement(extra, args);
        if (name === 'buy_from_shop' && !args.character_id) return await choisirPersonnage(extra, B.actorForEntry(args.shop_id, args.campaign), args);
        if (name === 'roll_dice' && args.check && !args.character_id && !args.request_id && !args.saved) return await choisirPersonnage(extra, B.actorIn(args.campaign), args);
      } catch {
        // une question impossible (droits, objet absent) : l'outil rend lui-même l'erreur habituelle
        return { args };
      }
      return { args };
    },
  };

  /** cast_spell : plusieurs emplacements possibles → lequel (niveaux restants et emplacement de pacte). */
  async function emplacement(extra, args) {
    const actor = B.actorForCharacter(args.character_id, args.campaign);
    const c = characters.get(B.ctx, actor, args.character_id);
    if (!c.mine || !c.sheet) return { args };
    const R = await characters.loadRules();
    const e = R.findSpell?.(c.sheet, args.spell, args.class_id);
    if (!e || !R.castOptions) return { args };
    const o = R.castOptions(c.sheet, e);
    if (!o.ok || o.cantrip) return { args };
    const left = (l) => { const v = c.sheet.slots?.[l] || {}; return (v.max || 0) + (v.extra || 0) - (v.used || 0); };
    const choix = (o.levels || []).map((l) => ({ value: `slot:${l}`, label: L(`Niveau ${l} (${left(l)} restant${left(l) > 1 ? 's' : ''})`, `Level ${l} (${left(l)} left)`) }));
    if (o.pact != null) choix.push({ value: 'pact', label: L(`Emplacement de pacte (niveau ${o.pact})`, `Pact slot (level ${o.pact})`) });
    if (choix.length < 2) return { args };
    // nom du sort selon la langue et la préférence des termes du compte (« Bless (Bénédiction) » par défaut en français)
    const nom = B.T ? B.T(e.nameEn || e.name || args.spell, e.name || e.nameEn || args.spell) : en ? e.nameEn || e.name || args.spell : e.name || args.spell;
    const r = await demander(extra, B.conn, {
      message: L(`Lancer ${nom} avec quel emplacement ?`, `Cast ${nom} with which slot?`),
      schema: { type: 'object', properties: { emplacement: champChoix(version, L('Emplacement', 'Slot'), choix, choix[0].value) }, required: ['emplacement'] },
    });
    if (!r) return { args };
    const v = r.content?.emplacement;
    if (r.action !== 'accept' || !choix.some((x) => x.value === v)) return { fin: annule(L('aucun emplacement choisi, le sort n’a pas été lancé.', 'no slot chosen, the spell was not cast.')) };
    return { args: v === 'pact' ? { ...args, pact: true } : { ...args, level: Number(String(v).slice(5)) } };
  }
}
