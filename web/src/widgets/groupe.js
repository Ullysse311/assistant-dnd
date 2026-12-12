/* Module « Groupe » (id groupe) : état des alliés présents ce soir (selon ce que chacun partage : PV chiffrés ou
   état en un mot) et synergies (shared/synergies.js) : ce que mes alliés apportent à mon personnage, ce qui manque. */
import * as S from '../views/_soiree.js';
import { allies, synergyBlock } from './synergies.js';
import { horsSous, horsBouton, horsEditBouton, xpBouton } from '../views/_table-joueurs.js'; // 4.0 (table-joueurs) : personnages hors Grimoire

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'groupe', title: 'soiree.w.groupe.title', desc: 'soiree.w.groupe.desc', icon: 'users', sizes: ['m', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc } = ctx;
    const chars = S.useChars(ctx);
    if (chars.loading) return S.skel(3);
    if (chars.error) return `<p class="wd-err">${esc(chars.error.message)}</p>`;
    const { list, tonight } = allies(ctx);
    const rows = list.length ? `<ul class="list so-wgroup">${list.map((c) => {
      const hp = c.sheet?.hp;
      const state = hp && c.access !== 'status' ? `<span class="num small"><b>${esc(hp.current)}</b>/${esc(hp.max)} ${th('w.perso.hp')}</span>` : c.hpState ? `<span class="pill ${S.hpTone(c.hpState)}">${S.hpWord(c.hpState)}</span>` : `<span class="muted small">${th('soiree.combat.notShared')}</span>`;
      const conds = (c.conditions || []).length ? `<span class="s"> · ${esc(c.conditions.map(S.condText).join(', '))}</span>` : '';
      // 4.0 (table-joueurs) : un personnage hors Grimoire montre son joueur (texte libre) et se modifie d'ici
      return `<li data-key="g-${esc(c.id)}"><span><span class="t">${esc(c.name)}</span> <span class="s">${esc(c.hors ? horsSous(c) : c.ownerName || '')}</span>${conds}</span>${state}${horsEditBouton(ctx, c)}</li>`;
    }).join('')}</ul>` : `<p class="muted small">${th('soiree.w.groupe.none')}</p>`;
    const syn = ctx.size === 'l' ? synergyBlock(ctx, list, { max: 6 }) : synergyBlock(ctx, list, { max: 3 });
    const add = `${horsBouton(ctx)}${xpBouton(ctx)}`;
    return { body: `<p class="hint">${th(tonight ? 'soiree.w.groupe.tonight' : 'soiree.w.groupe.all')}</p>${rows}${add ? `<div class="row wrap">${add}</div>` : ''}${syn}` };
  },
};
