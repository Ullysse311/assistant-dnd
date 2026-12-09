/* Annonces du combat pour les lecteurs d'écran (3.2, lot 10, UX9) — logique pure. Entre deux états du combat vus par le
   joueur (GET /combat, déjà filtré par le serveur : jamais un combattant caché ni des PV que le joueur ne lit pas), la
   liste des phrases à dire, dans l'ordre : début du combat, nouveau round, tour d'un autre combattant (« C'est ton
   tour » vient de l'alerte du tour, views/_soiree.js), PV de mes combattants, combattant à terre, fin du combat.
   Chaque phrase est { cle, p } (clé de texte « a11y.cb.<cle> » et ses paramètres) : la vue la traduit. */

/**
 * Instantané utile d'un combat : { id, active, name, round, turnId, cur: { id, name, mine } | null, hp: { id: [current, max] },
 * etats: { id: hpState }, noms: { id: name } }. me : identifiant du compte.
 */
export function instantane(combat, me) {
  if (!combat || combat.status !== 'active') return { id: combat?.id || null, active: false };
  const order = Array.isArray(combat.order) ? combat.order : [];
  const cur = order.find((c) => c.id === combat.turnId) || null;
  const hp = {}, etats = {}, noms = {};
  for (const c of order) {
    noms[c.id] = String(c.name || '');
    if (c.ownerId && c.ownerId === me && c.hp && c.hp.current != null && c.hp.max != null) hp[c.id] = [Number(c.hp.current), Number(c.hp.max)];
    if (c.hpState) etats[c.id] = c.hpState;
  }
  return {
    id: combat.id, active: true, name: String(combat.name || ''), round: Number(combat.round) || 1, turnId: combat.turnId || null,
    cur: cur ? { id: cur.id, name: String(cur.name || ''), mine: !!me && cur.ownerId === me } : null, hp, etats, noms,
  };
}

const A_TERRE = new Set(['down', 'dead']);

/**
 * Phrases à annoncer en passant de l'instantané `avant` à `apres` (null : rien avant, premier passage). Au premier
 * passage, rien n'est dit sauf si un combat est en cours et que c'est le tour d'un autre : on dit à qui c'est le tour.
 * @returns {{ cle: string, p: Record<string, string|number> }[]}
 */
export function annonces(avant, apres) {
  const out = [];
  if (!apres) return out;
  if (!avant) {
    if (apres.active && apres.cur && !apres.cur.mine) out.push({ cle: 'turn', p: { name: apres.cur.name } });
    return out;
  }
  // fin (ou combat retiré) : une phrase, et rien d'autre
  if (avant.active && (!apres.active || apres.id !== avant.id)) {
    out.push({ cle: 'end', p: {} });
    if (!apres.active) return out;
    avant = { active: false };
  }
  if (!apres.active) return out;
  const neuf = !avant.active;
  if (neuf) out.push(apres.name ? { cle: 'start', p: { name: apres.name } } : { cle: 'startAnon', p: {} });
  if (!neuf && apres.round !== avant.round) out.push({ cle: 'round', p: { round: apres.round } });
  if (apres.cur && (neuf || apres.turnId !== avant.turnId || apres.round !== avant.round) && !apres.cur.mine) out.push({ cle: 'turn', p: { name: apres.cur.name } });
  if (!neuf) {
    for (const [id, [hp, max]] of Object.entries(apres.hp)) {
      const v = avant.hp?.[id];
      if (v && v[0] !== hp) out.push({ cle: hp < v[0] ? 'hpDown' : 'hpUp', p: { name: apres.noms[id] || '', hp, max, n: Math.abs(hp - v[0]) } });
    }
    for (const [id, st] of Object.entries(apres.etats)) {
      if (A_TERRE.has(st) && !A_TERRE.has(avant.etats?.[id]) && apres.noms[id]) out.push({ cle: st === 'dead' ? 'dead' : 'down', p: { name: apres.noms[id] } });
    }
  }
  return out;
}
