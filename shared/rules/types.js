// Types communs du moteur de règles, pour la vérification de types seulement (npm run typecheck, voir tsconfig.json) :
// des commentaires JSDoc, aucun code ; rien ne l'importe à l'exécution.
/**
 * Action d'un module du moteur, ajoutée à apply() (SPELL_ACTIONS, PROGRESSION_ACTIONS, CREATURE_ACTIONS,
 * CHRONICLE_ACTIONS) : nom, libellés, arguments attendus (texte d'aide), et run(fiche, arguments, contexte, api).
 * @typedef {{ name: string, fr: string, en: string, args?: string, run: (s: any, a: any, ctx?: any, api?: any) => any }} RuleAction
 */
export {};
