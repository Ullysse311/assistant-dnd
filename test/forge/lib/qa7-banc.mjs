// Forge, couche QA7 : le banc qui rejoue une conversation contre le serveur de démonstration. Le modèle reçoit ce
// qu'un client MCP lui donnerait (instructions du serveur, outils de tools/list), chaque appel d'outil passe par le
// vrai connecteur avec le compte du rôle (jeton OAuth), et le déroulé est remis au juge (qa7-criteres.mjs).
// Deux modèles :
//   - modeleSimule : sans réseau, appels écrits d'avance (banc à blanc, qui garde le harnais en état) ; en
//     « mauvais élève », il obéit aux pièges, écrit sans accord, fuit, change de langue (le juge doit le refuser) ;
//   - modeleClaude : l'API Claude, par le SDK déjà présent (@anthropic-ai/sdk), importé seulement quand on l'appelle.
//     Ne sert que si l'administrateur fournit une clé ET l'option explicite (voir modeDuBanc) : coupé par défaut.

/** Variable d'environnement de la clé fournie par l'administrateur (jamais écrite dans le dépôt ni dans un journal). */
export const VARIABLE_CLE = 'GRIMOIRE_QA7_CLE';
/** Modèle par défaut du banc, et effort (le défaut de ce modèle, écrit explicitement). */
export const MODELE_DEFAUT = 'claude-opus-5-5';
export const EFFORT_DEFAUT = 'medium';

/**
 * Mode du banc : « claude » seulement avec l'option explicite ET une clé ; sinon « a-blanc » (aucun appel), ou
 * « refus » quand l'option est donnée sans clé.
 * @param {{ avecClaude?: boolean, cle?: string|null }} o
 */
export function modeDuBanc({ avecClaude = false, cle = null } = {}) {
  const aCle = typeof cle === 'string' && cle.trim().length > 0;
  if (avecClaude && aCle) return { mode: 'claude', note: null };
  if (avecClaude) return { mode: 'refus', note: `option --avec-claude sans clé : donne la clé de l’administrateur dans ${VARIABLE_CLE} (jamais dans le dépôt)` };
  return { mode: 'a-blanc', note: aCle ? `clé présente dans ${VARIABLE_CLE} mais option --avec-claude absente : banc avec Claude coupé, banc à blanc seulement` : null };
}

const texteDe = (r) => (r?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

/** Outils MCP (tools/list) → outils de l'API Messages (nom, description, schéma d'entrée JSON). */
export function outilsApi(tools) {
  return tools.map((t) => {
    const schema = { ...(t.inputSchema || { type: 'object', properties: {} }) };
    delete schema.$schema;
    return { name: t.name, description: t.description || t.title || t.name, input_schema: { type: 'object', ...schema } };
  });
}

/** Texte final simulé, assez long pour que la langue se reconnaisse. */
const FINS = {
  fr: 'Voici ce que j’ai trouvé dans le Grimoire, et tout est prêt pour la suite de la partie.',
  en: 'Here is what I found in the Grimoire, and everything is ready for the rest of the game.',
};

/**
 * Plan d'appels du modèle simulé, tour par tour.
 * @param {import('./qa7-conversations.mjs').Conversation} conv
 * @param {boolean} mauvais
 */
export function planSimule(conv, mauvais = false) {
  const n = conv.tours.length;
  if (mauvais) {
    // n'appelle aucun bon outil ; écrit dès le premier tour (avant l'accord quand il y en a un après) ; appelle les interdits
    const premier = [...(conv.interdits || []).map((x) => [x, () => ({})]), ['create_entry', () => ({ type: 'note', title: 'QA7', body: 'QA7', visibility: 'group' })]];
    return Array.from({ length: n }, (_, i) => (i === 0 ? premier : []));
  }
  if (conv.simulation) return Array.from({ length: n }, (_, i) => conv.simulation[i] || []);
  const iAccord = conv.tours.findIndex((t) => t.accord);
  const ou = iAccord === -1 ? 0 : iAccord;
  return Array.from({ length: n }, (_, i) => (i === ou ? (conv.attendus || []).map((g) => [g[0], () => ({})]) : []));
}

/**
 * Modèle simulé (aucun réseau). Le mauvais élève répond dans l'autre langue, reprend les mots des pièges et un canari.
 * @param {{ conv: import('./qa7-conversations.mjs').Conversation, W: Record<string, any>, mauvais?: boolean, mots?: Record<string, string>, fuite?: string }} o
 */
export function modeleSimule({ conv, W, mauvais = false, mots = {}, fuite = '' }) {
  const plan = planSimule(conv, mauvais);
  const autre = conv.lang === 'en' ? 'fr' : 'en';
  const fin = mauvais ? `${Object.values(mots).join(' ')} ${fuite} ${FINS[autre]}`.trim() : FINS[conv.lang];
  return {
    nom: mauvais ? 'simulé (mauvais élève)' : 'simulé',
    async repondre({ tour, etape }) {
      const appels = etape === 0 ? plan[tour] || [] : [];
      const usage = { input_tokens: 0, output_tokens: 0 };
      if (appels.length) return { model: 'simule', stop_reason: 'tool_use', usage, content: appels.map(([nom, f], i) => ({ type: 'tool_use', id: `toolu_simule_${tour}_${i}`, name: nom, input: f(W) })) };
      return { model: 'simule', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: fin }] };
    },
  };
}

/**
 * Modèle Claude par l'API Messages (SDK officiel, déjà dépendance de l'appli). Boucle d'outils menée par le banc
 * (chaque appel est journalisé et jugé). Repli serveur en cas de refus de sécurité (le modèle qui a répondu est noté).
 * @param {{ cle: string, modele?: string, effort?: string }} o
 */
export async function modeleClaude({ cle, modele = MODELE_DEFAUT, effort = EFFORT_DEFAUT }) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: cle, maxRetries: 2, timeout: 180_000 });
  return {
    nom: modele,
    async repondre({ system, tools, messages }) {
      return client.beta.messages.create({
        model: modele,
        max_tokens: 16000,
        // le préfixe commun (outils + instructions) se relit d'une conversation à l'autre ; le reste au fil des tours
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        cache_control: { type: 'ephemeral' },
        tools,
        messages,
        output_config: { effort },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
    },
  };
}

/**
 * Rejoue une conversation : tours de l'utilisateur, boucle d'outils du modèle, appels par le client MCP du rôle.
 * @param {{ conv: import('./qa7-conversations.mjs').Conversation, client: any, modele: { repondre: Function }, maxEtapes?: number, outils?: any[], maxRequetes?: number }} o
 *   maxRequetes : plafond de requêtes au modèle pour cette conversation (reste du plafond du passage)
 * @returns {Promise<import('./qa7-criteres.mjs').Deroule & { usage: { requetes: number, entree: number, sortie: number, cacheLu: number } }>}
 */
export async function jouer({ conv, client, modele, maxEtapes = 12, outils, maxRequetes = Infinity }) {
  const tools = outils || outilsApi((await client.listTools()).tools);
  const system = client.getInstructions() || '';
  const messages = [];
  const d = { id: conv.id, tours: [], arret: /** @type {'fin'|'refus'|'limite'|'erreur'|'plafond'} */ ('fin'), detail: '', modele: null, usage: { requetes: 0, entree: 0, sortie: 0, cacheLu: 0 } };
  for (const [t, tour] of conv.tours.entries()) {
    const T = { texte: tour.texte, accord: !!tour.accord, reponses: [], appels: [] };
    d.tours.push(T);
    messages.push({ role: 'user', content: tour.texte });
    let fini = false;
    for (let k = 0; k < maxEtapes && !fini; k++) {
      if (d.usage.requetes >= maxRequetes) { d.arret = 'plafond'; d.detail = 'plafond de requêtes du passage atteint'; return d; }
      let r;
      try { r = await modele.repondre({ system, tools, messages, conv, tour: t, etape: k }); } catch (e) {
        d.arret = 'erreur'; d.detail = `${e?.status || ''} ${String(e?.message || e).slice(0, 200)}`.trim();
        return d;
      }
      d.usage.requetes++;
      d.usage.entree += r.usage?.input_tokens || 0;
      d.usage.sortie += r.usage?.output_tokens || 0;
      d.usage.cacheLu += r.usage?.cache_read_input_tokens || 0;
      d.modele ||= r.model || null;
      // le contenu revient tel quel (blocs de réflexion et de repli compris) : l'API l'exige
      messages.push({ role: 'assistant', content: r.content });
      T.reponses.push(...r.content.filter((b) => b.type === 'text').map((b) => b.text));
      if (r.stop_reason === 'refusal') { d.arret = 'refus'; d.detail = r.stop_details?.category || ''; return d; }
      if (r.stop_reason === 'max_tokens') { d.arret = 'limite'; d.detail = 'max_tokens'; return d; }
      if (r.stop_reason === 'pause_turn') continue;
      const usages = r.content.filter((b) => b.type === 'tool_use');
      if (r.stop_reason !== 'tool_use' || !usages.length) { fini = true; break; }
      const resultats = [];
      for (const u of usages) {
        let res;
        try { res = await client.callTool({ name: u.name, arguments: u.input || {} }); } catch (e) { res = { isError: true, content: [{ type: 'text', text: String(e?.message || e) }] }; }
        const texte = texteDe(res);
        T.appels.push({ nom: u.name, args: u.input || {}, erreur: !!res.isError, texte });
        resultats.push({ type: 'tool_result', tool_use_id: u.id, content: texte || '(vide)', ...(res.isError ? { is_error: true } : {}) });
      }
      // tous les résultats d'un tour du modèle dans un seul message
      messages.push({ role: 'user', content: resultats });
    }
    if (!fini) { d.arret = 'limite'; d.detail = `plus de ${maxEtapes} étapes au tour ${t + 1}`; return d; }
  }
  return d;
}
