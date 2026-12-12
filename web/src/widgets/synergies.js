/* Module « Synergies » (id synergies) : ce que mes alliés apportent à mon personnage (les apports qui comptent pour
   ma classe d'abord) et ce qui manque au groupe, déduit des fiches partagées (shared/synergies.js : heuristiques, le
   MJ tranche). Les alliés : les présents de la session en cours, sinon tous les personnages actifs. */
import * as S from '../views/_soiree.js';
import { synergiesFor } from '../../../shared/synergies.js';

/** Alliés : personnages présents ce soir (session en cours), sinon tous les personnages actifs ; sans les miens. */
export function allies(ctx) {
  const all = S.useChars(ctx).list.filter((c) => c.status === 'active' && !c.mine);
  const s = S.useLive(ctx).session;
  const ids = new Set(s?.data?.characters || []);
  const users = new Set(s?.data?.present || []);
  const tonight = !!s && (ids.size > 0 || users.size > 1);
  // un joueur présent sans personnage déclaré : son personnage actif (celui qu'il a choisi, QA joueur J-39), pas tous
  const mainOf = new Map();
  for (const c of all) { const b = mainOf.get(c.ownerId); if (!b || (c.active && !b.active) || (!!c.active === !!b.active && String(c.updatedAt || '') > String(b.updatedAt || ''))) mainOf.set(c.ownerId, c); }
  const list = tonight ? all.filter((c) => ids.has(c.id) || (users.has(c.ownerId) && !all.some((x) => x.ownerId === c.ownerId && ids.has(x.id)) && mainOf.get(c.ownerId) === c)) : all;
  // seul ce soir : on montre toute la compagnie
  return list.length || !tonight ? { list, tonight } : { list: all, tonight: false };
}
/** Fiche (même partielle) d'un allié pour le calcul des synergies : fiche complète, sinon classes et espèce partagées. */
const sheetOf = (c) => c.sheet || { classes: c.classes || [], species: c.species || '', level: c.level || 1 };

/** Bloc HTML des synergies pour mon personnage actif. */
export function synergyBlock(ctx, list, { max = 6 } = {}) {
  const { th, esc, icon } = ctx;
  const me = ctx.character;
  // le MJ n'a pas de personnage : pas de « ton personnage actif » (QA MJ-17) ; la compagnie reste listée par le module
  if (!me?.sheet) return S.isGm(ctx) ? '' : `<p class="muted small">${th('soiree.syn.noChar')}</p>`;
  if (!list.length) return '';
  const r = synergiesFor({ id: me.id, name: me.name, sheet: me.sheet }, list.map((c) => ({ id: c.id, name: c.name, sheet: sheetOf(c) })));
  const L = ctx.lang === 'en' ? 'en' : 'fr';
  const top = r.list.slice(0, max);
  const items = top.length ? `<ul class="so-syn">${top.map((x) => `<li data-key="sy-${esc(x.cap)}" class="${x.relevant ? 'so-rel' : ''}">${icon(x.relevant ? 'star' : 'plus')}<span><b>${esc(x[L])}</b><br><span class="small muted">${esc(x.allies.join(', '))}</span></span></li>`).join('')}</ul>` : `<p class="muted small">${th('soiree.syn.none')}</p>`;
  const miss = r.missing.length ? `<p class="small"><b>${th('soiree.syn.missing')}</b> ${esc(r.missing.map((m) => m[L]).join(' · '))}</p>` : '';
  return `<div class="so-synblock" data-key="syn"><h3 class="so-h3">${icon('spark')}${th('soiree.syn.forMe', { name: me.name })}</h3>${items}${miss}<p class="xsmall muted">${th('soiree.syn.hint')}</p></div>`;
}

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'synergies', title: 'soiree.w.syn.title', desc: 'soiree.w.syn.desc', icon: 'spark', sizes: ['m', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc } = ctx;
    const chars = S.useChars(ctx);
    if (chars.loading) return S.skel(3);
    if (chars.error) return `<p class="wd-err">${esc(chars.error.message)}</p>`;
    const { list, tonight } = allies(ctx);
    return `<p class="hint">${th(tonight ? 'soiree.w.groupe.tonight' : 'soiree.w.groupe.all')}</p>${list.length ? synergyBlock(ctx, list, { max: ctx.size === 'l' ? 12 : 6 }) : `<p class="muted small">${th('soiree.w.groupe.none')}</p>`}`;
  },
};
