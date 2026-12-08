// Forge, couche QA8, chantier heros-prestige (3.1, lot 5, VP22) : la ponctuation « niveau gagné » de l'écran de table
// (`change` { kind: 'tv', action: 'sting', type: 'level' }) porte désormais, pour la bannière de l'écran, le nom et le
// nouveau niveau du personnage (`hero` { name, level }) : seulement si le joueur partage au moins l'état de sa fiche avec
// le groupe ; partage « nom seul » : ponctuation anonyme comme en 3.0. Jamais d'identifiant, de PV ni rien d'autre de la
// fiche ; toujours à l'écran de table seulement (ni MJ, ni membres).
// Appelé par test/forge/couches/qa8-temps-reel.mjs avec ses outils (flux, attendre, fermer, pause).

const stings = (fx) => fx.events.filter((e) => e.event === 'change' && e.data?.kind === 'tv' && e.data?.action === 'sting');

/**
 * @param {any} m monde de la Forge @param {any} f campagne E1 @param {{ ok: Function }} v collecteur
 * @param {Record<string, number>} chiffres
 * @param {{ flux: Function, attendre: Function, fermer: Function, pause: Function }} o
 */
export async function niveauEcran(m, f, v, chiffres, { flux, attendre, fermer, pause }) {
  const c = m.clients;
  const C = `/api/campaigns/${f.cid}`;
  const ou = 'test/forge/lib/qa8-heros-prestige.mjs';
  const perso = f.perso;
  const row = m.ctx.db.prepare('SELECT name, share_group FROM characters WHERE id = ?').get(perso);
  const partage = row?.share_group;
  const tous = ['mj', 'mj2', 'joueur', 'autre', 'invite', 'ecran'];
  // un niveau gagné : le niveau change dans la fiche, puis la fiche est écrite (avis character → régie)
  const monter = async () => {
    await c.joueur.post(`${C}/characters/${perso}/actions`, { action: 'damage', args: { amount: 1 } });
    await pause(150);
    m.ctx.db.prepare("UPDATE characters SET sheet = json_set(sheet, '$.level', COALESCE(json_extract(sheet, '$.level'), 1) + 1) WHERE id = ?").run(perso);
    await c.joueur.post(`${C}/characters/${perso}/actions`, { action: 'heal', args: { amount: 1 } });
  };
  const niveau = () => Number(JSON.parse(m.ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(perso).sheet).level) || 0;
  try {
    for (const [mode, nomVisible] of [['name', false], ['status', true], ['full', true]]) {
      m.ctx.db.prepare('UPDATE characters SET share_group = ? WHERE id = ?').run(mode, perso);
      const fx = await flux(m, f, tous);
      try {
        await monter();
        const st = await attendre(() => stings(fx.ecran)[0]);
        const brut = JSON.stringify(st?.data || null);
        v.ok(`niveau gagné (partage ${mode}) : annoncé à l’écran de table`, st && st.data.type === 'level', brut, ou);
        v.ok(`niveau gagné (partage ${mode}) : jamais l’identifiant du personnage`, st && !brut.includes(perso), brut, ou);
        const hero = st?.data?.hero;
        if (nomVisible) {
          v.ok(`niveau gagné (partage ${mode}) : nom et nouveau niveau pour la bannière`, !!hero && hero.name === row.name && hero.level === niveau(), brut, ou);
          v.ok(`niveau gagné (partage ${mode}) : rien d’autre de la fiche`, !!hero && Object.keys(hero).sort().join(',') === 'level,name'
            && Object.keys(st.data).filter((k) => k !== 'seq').sort().join(',') === 'action,hero,kind,type', brut, ou);
        } else if (!v.ok(`niveau gagné (partage ${mode}) : anonyme`, st && hero === undefined && !brut.includes(String(row?.name || '§')), brut, ou)) chiffres.fuites++;
        await pause(300);
        for (const a of ['mj', 'mj2', 'joueur', 'autre', 'invite']) {
          if (!v.ok(`niveau gagné (partage ${mode}) : écran seulement (${a})`, stings(fx[a]).length === 0, '', ou)) chiffres.fuites++;
        }
        chiffres.evenements += Object.values(fx).reduce((t, x) => t + x.events.length, 0);
      } finally { fermer(fx); }
    }
  } finally {
    m.ctx.db.prepare('UPDATE characters SET share_group = ? WHERE id = ?').run(partage, perso);
  }
}
