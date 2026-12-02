/* Module « Groupe » (id groupe) : état des alliés présents ce soir (selon ce que chacun partage : PV chiffrés ou
   état en un mot) et synergies (shared/synergies.js) : ce que mes alliés apportent à mon personnage, ce qui manque. */
import * as S from '../views/_soiree.js';
import { allies, synergyBlock } from './synergies.js';

export default {
  id: 'groupe',
  title: 'soiree.w.groupe.title',
  desc: 'soiree.w.groupe.desc',
  icon: 'users',
  sizes: ['m', 'l'],
  size: 'm',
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
      return `<li data-key="g-${esc(c.id)}"><span><span class="t">${esc(c.name)}</span> <span class="s">${esc(c.ownerName || '')}</span>${conds}</span>${state}</li>`;
    }).join('')}</ul>` : `<p class="muted small">${th('soiree.w.groupe.none')}</p>`;
    const syn = ctx.size === 'l' ? synergyBlock(ctx, list, { max: 6 }) : synergyBlock(ctx, list, { max: 3 });
    return { body: `<p class="hint">${th(tonight ? 'soiree.w.groupe.tonight' : 'soiree.w.groupe.all')}</p>${rows}${syn}` };
  },
};
