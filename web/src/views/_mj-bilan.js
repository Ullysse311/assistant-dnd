/* Bilan de combat du meneur (QA 2.0 MJ-11) : rounds, dégâts infligés (PV réellement perdus, et le total annoncé quand
   les PV restants l'ont plafonné), créatures vaincues et XP des blocs du SRD (information), geste « Attribuer l'XP ».
   Rouvrable : depuis la vue Combat (combats terminés) et l'écran du MJ, pas seulement au moment de « Fin du combat ».
   Remplace openGmBilan de _soiree-tour.js (même contenu, dégâts corrigés) ; rien n'est attribué sans validation. */
import * as S from './_soiree.js';
import { defeatedXp } from './_soiree-logic.js';
import { dealtOf, dealtText } from './_q2-logic.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { t, th, fmtDate, fmtRel, chargerAuGeste } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { sheet, toast } from '../core/dom.js';

/** Le bilan du meneur, pour un combat (projection du MJ : PV et fiches SRD des créatures). */
export async function openGmBilan(ctx, combat) {
  if (!combat) return;
  const monsters = await S.loadMonsters();
  const xp = defeatedXp(combat.order, monsters);
  const d = dealtOf(combat);
  const when = combat.updatedAt || combat.createdAt;
  const s = sheet({
    title: `${icon('flag')} ${th('soir.gmb.title')}${combat.name ? ` — ${esc(combat.name)}` : ''}`,
    body: `${when ? `<p class="small muted">${esc(fmtDate(when, 'medium'))} · ${esc(fmtRel(when))}</p>` : ''}
      <ul class="list sv-bilan"><li><span class="t">${th('soir.bilan.rounds')}</span><b class="num">${esc(combat.round)}</b></li>
      <li><span class="t">${th('q2.bilan.dealt')}</span><b class="num">${esc(dealtText(d, t))}</b></li></ul>
      ${d.asked > d.real ? `<p class="hint">${th('q2.bilan.dealtHint')}</p>` : ''}
      <h3 class="so-h3">${icon('skull')}${th('soir.gmb.defeated')}</h3>
      ${xp.list.length ? `<ul class="list sv-xp">${xp.list.map((x) => `<li data-key="xp-${esc(x.name)}"><span class="t">${esc(x.name)}${x.n > 1 ? ` ×${x.n}` : ''}</span><b class="num">${x.known ? `${x.xp} XP` : '—'}</b></li>`).join('')}</ul>
        <p class="sv-xptotal"><b>${th('soir.gmb.total', { n: xp.total })}</b></p><p class="hint">${th('soir.gmb.xpHint')}</p>` : `<p class="muted">${th('soir.gmb.none')}</p>`}
      ${combat.id ? '<div class="jf-bilan-slot" data-key="jf-bilan"></div>' : ''}`,
    // attribution de l'XP : feuille du MJ (_mj-pj.js) avec la proposition calculée pour ce combat ; rien n'est attribué sans validation
    foot: `${xp.total ? `<button type="button" class="btn" data-a="mh-xp-award" data-combat="${esc(combat.id || '')}" data-reason="${esc(combat.name || '')}">${icon('star')}<span>${th('soir.gmb.award')}</span></button>` : ''}<button type="button" class="btn primary" data-close>${th('ui.close')}</button>`,
  });
  // 3.1 (BK4) : dégâts infligés, reçus et soins par combattant, lus dans le journal du combat (chargé à la demande)
  const slot = s.el.querySelector('.jf-bilan-slot');
  if (slot) chargerAuGeste('views/_fiche-frise.js', () => import('./_fiche-frise.js')).then((m) => m.remplirBilanCombat(slot, ctx, combat.id)).catch(() => { slot.remove(); });
}

/** Combats terminés (meneur) : pour rouvrir leur bilan. */
export function endedCombatsHtml(ctx, { limit = 5, key = 'ended' } = {}) {
  if (!S.isGm(ctx)) return '';
  const q = ctx.use(ctx.path(`/combats?limit=${limit + 1}`));
  const list = (q.data?.items || []).filter((c) => c.status === 'ended').slice(0, limit);
  if (!list.length) return '';
  return `<section class="card so-ended" data-key="${esc(key)}" aria-labelledby="so-ended-h"><div class="card-h"><h2 id="so-ended-h">${icon('flag')}<span>${th('q2.bilan.ended')}</span></h2></div>
    <ul class="list">${list.map((c) => `<li data-key="e-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name || t('q2.bilan.unnamed'))}</span><br><span class="s">${esc(fmtDate(c.updatedAt || c.createdAt, 'medium'))} · ${th('q2.bilan.rounds', { n: c.round })}</span></span>
      <button type="button" class="btn sm" data-a="cb-bilan" data-id="${esc(c.id)}">${icon('scroll')}<span>${th('q2.bilan.open')}</span></button></li>`).join('')}</ul></section>`;
}

/** Bouton « Bilan du dernier combat » (écran du MJ, sans combat en cours), ou rien. */
export function lastBilanButton(ctx) {
  if (!S.isGm(ctx)) return '';
  const last = (ctx.use(ctx.path('/combats?limit=6')).data?.items || []).find((c) => c.status === 'ended');
  return last ? `<button type="button" class="btn sm" data-a="cb-bilan" data-id="${esc(last.id)}">${icon('scroll')}<span>${th('q2.bilan.last')}</span></button>` : '';
}

registerGlobalActions({
  // rouvrir le bilan d'un combat terminé (relu en entier : PV et fiches SRD des créatures, vue du MJ)
  'cb-bilan': async (el, ctx) => {
    const id = el.dataset.id;
    try {
      const combat = id ? await api.get(ctx.path(`/combats/${encodeURIComponent(id)}`)) : null;
      await openGmBilan(ctx, combat);
    } catch (e) { toast(e.message, { type: 'error' }); }
  },
});
