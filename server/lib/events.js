// Diffusion temps réel (Server-Sent Events) : chaque connexion n'apprend que ce qu'elle peut lire
export function createHub() {
  /** @type {Map<string, Set<{res:any, actor:any}>>} */
  const byCampaign = new Map();
  return {
    add(actor, res) {
      if (!byCampaign.has(actor.campaignId)) byCampaign.set(actor.campaignId, new Set());
      const c = { res, actor };
      byCampaign.get(actor.campaignId).add(c);
      return () => byCampaign.get(actor.campaignId)?.delete(c);
    },
    /** Envoie l'événement aux connexions de la campagne pour lesquelles allow(actor) est vrai. */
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
    /** Coupe les connexions d'un membre (rôle changé ou retiré) : son client se reconnecte avec ses nouveaux droits. */
    dropUser(campaignId, userId) {
      const set = byCampaign.get(campaignId);
      if (!set) return 0;
      let n = 0;
      for (const c of [...set]) if (c.actor.userId === userId) { set.delete(c); try { c.res.end(); } catch { /* */ } n++; }
      return n;
    },
    count(campaignId) { return byCampaign.get(campaignId)?.size || 0; },
    pingAll() { for (const set of byCampaign.values()) for (const c of set) { try { c.res.write('event: ping\ndata: {}\n\n'); } catch { /* */ } } },
    closeAll() { for (const set of byCampaign.values()) for (const c of set) { try { c.res.end(); } catch { /* */ } } byCampaign.clear(); },
  };
}
