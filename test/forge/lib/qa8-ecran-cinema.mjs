// Forge, couche QA8, chantier ecran-cinema (3.0, lot 4) : projection des avis de la régie de l'écran de table, sur le
// monde de la Forge (campagne E1 : soirée en cours), flux SSE de chaque acteur. Pour chaque événement temps réel ajouté :
// - `change` { kind: 'tv', action: 'regie' } : aux MJ et aux écrans de table seulement, sans objet (ils relisent
//   GET …/regie ou /display/:token) ;
// - `change` { kind: 'tv', action: 'opening' } : aux membres (jamais à l'écran, qui l'a dans son état), sans contenu :
//   le résumé de la soirée d'avant ne voyage que par GET …/regie/ouverture, avec les droits du membre ;
// - `change` { kind: 'tv', action: 'sting', type: 'level' } : un niveau gagné, à l'écran de table seulement, sans
//   identifiant de personnage (3.1, VP22 : nom et niveau seulement si la fiche est partagée, qa8-heros-prestige.mjs) ;
// - `voix` (éphémère) { l, n } : seulement aux écrans de table, seulement si le MJ l'a permis et pendant qu'un PNJ parle ;
//   un niveau, rien d'autre (ni son ni nom).
// Appelé par test/forge/couches/qa8-temps-reel.mjs avec ses outils (flux, attendre, fermer, pause).

const changesTv = (fx, action) => fx.events.filter((e) => e.event === 'change' && e.data?.kind === 'tv' && e.data?.action === action);

/**
 * @param {any} m monde de la Forge @param {any} f campagne E1 @param {{ ok: Function }} v collecteur
 * @param {Record<string, number>} chiffres
 * @param {{ flux: Function, attendre: Function, fermer: Function, pause: Function }} o
 */
export async function regieDiffusion(m, f, v, chiffres, { flux, attendre, fermer, pause }) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const ou = 'test/forge/lib/qa8-ecran-cinema.mjs';
  const tous = ['mj', 'mj2', 'joueur', 'autre', 'invite', 'ecran'];
  const membres = ['joueur', 'autre', 'invite'];
  const fx = await flux(m, f, tous);
  try {
    // ---- tv/regie : écran noir allumé par le MJ
    v.ok('régie : geste du MJ accepté', (await c.mj.post(`${C}/regie`, { action: 'black', on: true })).status === 200, '', ou);
    for (const a of ['mj2', 'ecran']) {
      const e = await attendre(() => changesTv(fx[a], 'regie')[0]);
      v.ok(`régie : avis reçu (${a})`, !!e, '', ou);
      v.ok(`régie : avis sans objet (${a})`, e && e.data.item === undefined, JSON.stringify(e?.data || null).slice(0, 160), ou);
    }
    await pause(300);
    for (const a of membres) v.ok(`régie : rien pour un membre qui n'est pas MJ (${a})`, changesTv(fx[a], 'regie').length === 0, '', ou);
    await c.mj.post(`${C}/regie`, { action: 'black', on: false });

    // ---- tv/opening : ouverture de la soirée en cours rejouée par le MJ
    const op = await c.mj.post(`${C}/regie`, { action: 'opening' });
    v.ok('ouverture : rejouée pendant la soirée', op.status === 200, String(op.status), ou);
    for (const a of membres) {
      const e = await attendre(() => changesTv(fx[a], 'opening')[0]);
      v.ok(`ouverture : avis reçu (${a})`, !!e, '', ou);
      const cles = Object.keys(e?.data || {}).filter((k) => !['kind', 'action', 'seq', 'id', 'type'].includes(k));
      v.ok(`ouverture : avis sans contenu (${a})`, e && cles.length === 0, cles.join(', '), ou);
    }
    await pause(300);
    v.ok('ouverture : pas d’avis à l’écran de table (il la lit dans son état)', changesTv(fx.ecran, 'opening').length === 0, '', ou);
    for (const a of membres) {
      const r = await c[a].get(`${C}/regie/ouverture`);
      v.ok(`ouverture : lue par un membre avec ses droits (${a})`, r.status === 200 && r.body && 'opening' in r.body, String(r.status), ou);
    }

    // ---- voix : refusée tant que le MJ ne la partage pas ; puis seulement à l'écran
    const avant = await c.mj.post(`${C}/regie/voix`, { level: 0.8 });
    v.ok('voix : refusée sans permission du MJ', avant.status === 200 && avant.body?.ok === false, JSON.stringify(avant.body || null), ou);
    await c.mj.post(`${C}/regie`, { action: 'auto', voice: true });
    await c.mj.post(`${C}/regie`, { action: 'npc', name: 'QA8 voix du puits', line: 'QA8 réplique' });
    const apres = await c.mj.post(`${C}/regie/voix`, { level: 0.8 });
    v.ok('voix : relayée une fois permise, pendant qu’un PNJ parle', apres.body?.ok === true, JSON.stringify(apres.body || null), ou);
    const voix = await attendre(() => fx.ecran.events.find((e) => e.event === 'voix'));
    v.ok('voix : reçue par l’écran de table', !!voix, '', ou);
    v.ok('voix : un niveau et un repère, rien d’autre', voix && Object.keys(voix.data).sort().join(',') === 'l,n' && voix.data.l > 0.5 && voix.data.l <= 1, JSON.stringify(voix?.data || null), ou);
    await pause(300);
    for (const a of ['mj', 'mj2', ...membres]) {
      if (!v.ok(`voix : rien chez un membre (${a})`, !fx[a].events.some((e) => e.event === 'voix'), '', ou)) chiffres.fuites++;
    }
    await c.mj.post(`${C}/regie`, { action: 'quiet' });
    await c.mj.post(`${C}/regie`, { action: 'auto', voice: false });

    // ---- tv/sting : un niveau gagné (le niveau change dans la fiche, puis la fiche est écrite)
    const perso = f.perso;
    await c.joueur.post(`${C}/characters/${perso}/actions`, { action: 'damage', args: { amount: 1 } });
    await pause(150);
    m.ctx.db.prepare("UPDATE characters SET sheet = json_set(sheet, '$.level', COALESCE(json_extract(sheet, '$.level'), 1) + 1) WHERE id = ?").run(perso);
    await c.joueur.post(`${C}/characters/${perso}/actions`, { action: 'heal', args: { amount: 1 } });
    const st = await attendre(() => changesTv(fx.ecran, 'sting')[0]);
    v.ok('ponctuation : niveau gagné annoncé à l’écran de table', st && st.data.type === 'level', JSON.stringify(st?.data || null), ou);
    v.ok('ponctuation : ni nom ni identifiant de personnage', st && !JSON.stringify(st.data).includes(perso), JSON.stringify(st?.data || null), ou);
    await pause(300);
    for (const a of ['mj', 'mj2', ...membres]) v.ok(`ponctuation : écran seulement (${a})`, changesTv(fx[a], 'sting').length === 0, '', ou);
    chiffres.evenements += Object.values(fx).reduce((t, x) => t + x.events.length, 0);
  } finally { fermer(fx); }
}
