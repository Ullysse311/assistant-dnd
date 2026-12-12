/* Module « Sorts » (id sorts) : DD et attaque de sort, emplacements (et magie de pacte) en pastilles,
   concentration, et la liste libre des sorts de la fiche (sheet.spells) si elle existe. */
import { wChar, noChar, loading, slotPips, concChip, charActions, derive } from '../views/_espace-widgets.js';

const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'sorts', title: 'espace.w.sorts.title', desc: 'espace.w.sorts.desc', icon: 'wand', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const d = derive(c.sheet);
    const slots = slotPips(ctx, d);
    const spells = Array.isArray(c.sheet.spells) ? c.sheet.spells.filter((s) => s && (s.name || s.n)) : [];
    if (!slots && d.spellDc == null && !spells.length) return `<p class="muted small">${th('espace.magic.noSlots')}</p><div class="row">${concChip(ctx, d)}</div>`;
    return `${d.spellDc != null ? `<div class="kv esp-kv2"><div><span>${esc(ctx.termText('Spell Save DC', 'DD de sauvegarde des sorts'))}</span><b>${d.spellDc}</b></div><div><span>${esc(ctx.termText('Spell Attack', 'Attaque de sort'))}</span><b>${sign(d.spellAttack)}</b></div></div>` : ''}
      <div class="row">${concChip(ctx, d)}</div>${slots ? `<div class="esp-wsec">${slots}</div>` : ''}
      ${spells.length && ctx.size !== 's' ? `<ul class="list small">${spells.slice(0, 20).map((s, i) => `<li data-key="sp-${i}"><span>${esc(s.name || s.n)}</span>${s.level != null ? `<span class="pill line">${th('espace.slot.level', { n: s.level })}</span>` : ''}</li>`).join('')}</ul>` : ''}`;
  },
  actions: { ...charActions },
};
