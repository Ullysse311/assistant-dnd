// Diffusion temps réel (Server-Sent Events) : chaque connexion n'apprend que ce qu'elle peut lire
export function createHub() {
  /** @type {Map<string, Set<{ res: any, actor: any, check?: () => boolean }>>} */
  const byCampaign = new Map();
  return {
    /**
     * check() facultatif : rappelé au ping ; s'il renvoie false (session expirée ou fermée), la connexion est coupée.
     * @param {import('./types.js').Actor} actor
     * @param {any} res
     * @param {{ check?: () => boolean, max?: number }} [options]
     */
    add(actor, res, { check, max = 5 } = {}) {
      if (!byCampaign.has(actor.campaignId)) byCampaign.set(actor.campaignId, new Set());
      const set = byCampaign.get(actor.campaignId);
      // au plus `max` connexions par personne et par campagne : la plus ancienne cède sa place
      const mine = [...set].filter((x) => x.actor.userId === actor.userId);
      for (const old of mine.slice(0, Math.max(0, mine.length - max + 1))) { set.delete(old); try { old.res.end(); } catch { /* */ } }
      const c = { res, actor, check };
      set.add(c);
      return () => byCampaign.get(actor.campaignId)?.delete(c);
    },
    /** Coupe toutes les connexions d'une personne (déconnexion, changement de mot de passe). */
    dropUserEverywhere(userId) { let n = 0; for (const [cid] of byCampaign) n += this.dropUser(cid, userId); return n; },
    /**
     * Envoie l'événement aux connexions de la campagne pour lesquelles allow(actor) est vrai.
     * @param {string} campaignId
     * @param {any} payload
     * @param {(actor: any) => boolean} [allow]
     */
    publish(campaignId, payload, allow = () => true) {
      const set = byCampaign.get(campaignId);
      if (!set) return 0;
      let n = 0;
      const data = `event: change\ndata: ${JSON.stringify(payload)}\n\n`;
      for (const c of set) {
        try { if (allow(c.actor)) { c.res.write(data); n++; } } catch { /* connexion fermée */ }
      }
      return n;
    },
    /**
     * Envoie l'événement à toutes les connexions, toutes campagnes, pour lesquelles allow(actor) est vrai (refus par défaut).
     * @param {any} payload
     * @param {(actor: any) => boolean} [allow]
     */
    publishAll(payload, allow = () => false) {
      let n = 0;
      const data = `event: change\ndata: ${JSON.stringify(payload)}\n\n`;
      for (const set of byCampaign.values()) {
        for (const c of set) { try { if (allow(c.actor)) { c.res.write(data); n++; } } catch { /* connexion fermée */ } }
      }
      return n;
    },
    /** Coupe les connexions d'un membre (rôle changé ou retiré) : son client se reconnecte avec ses nouveaux droits. */
    dropUser(campaignId, userId) {
      const set = byCampaign.get(campaignId);
      if (!set) return 0;
      let n = 0;
      for (const c of [...set]) if (c.actor.userId === userId) { set.delete(c); try { c.res.end(); } catch { /* */ } n++; }
      return n;
    },
    /** Connexions ouvertes : d'une campagne, ou de toutes (sans argument). */
    count(campaignId) {
      if (campaignId === undefined) { let n = 0; for (const set of byCampaign.values()) n += set.size; return n; }
      return byCampaign.get(campaignId)?.size || 0;
    },
    pingAll() {
      for (const set of byCampaign.values()) for (const c of [...set]) {
        try {
          if (c.check && !c.check()) { set.delete(c); c.res.end(); continue; }
          c.res.write('event: ping\ndata: {}\n\n');
        } catch { /* */ }
      }
    },
    closeAll() { for (const set of byCampaign.values()) for (const c of set) { try { c.res.end(); } catch { /* */ } } byCampaign.clear(); },
  };
}
