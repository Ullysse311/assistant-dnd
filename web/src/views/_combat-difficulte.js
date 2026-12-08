/* Difficulté en direct (3.0, lot 4, MJ9) : carte du MJ dans la colonne du combat (.so-side). Le serveur calcule
   (services/difficulte.js, shared/difficulte-direct.js) : estimation de la version de règles de la campagne refaite avec
   les PV et les ressources qui restent, et suggestions (renfort, retraite, monstre affaibli). Rien n'est appliqué
   seul : « Affaiblir » est un geste du MJ (dégâts par hpMany, annulable par la pile commune).
   Relue quand le combat ou une fiche change (temps réel). Fichier « _ » : pas une vue. */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/dom.js';
import { pushUndo } from '../core/undo.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { directOp, currentCombat } from './_combat-direct.js';

export const diffKey = (ctx, id) => ctx.path(`/combats/${id}/difficulty`);
const LABEL = { low: 'cdf.d.low', moderate: 'cdf.d.moderate', high: 'cdf.d.high', beyond: 'cdf.d.beyond' };
const TONE = { low: 'ok', moderate: 'warn', high: 'bad', beyond: 'bad' };
const TREND = { harder: 'cdf.trend.harder', easier: 'cdf.trend.easier', same: 'cdf.trend.same' };
const nf = (n) => Number(n || 0).toLocaleString();
const pct = (x) => `${Math.round((Number(x) || 0) * 100)} %`;

function suggestionHtml(ctx, s) {
  if (s.kind === 'renfort') {
    const who = s.name && s.n ? t('cdf.s.renfortWho', { n: s.n, name: s.name }) : '';
    return `<li data-key="cdf-s-renfort">${icon('plus')}<span><b>${th('cdf.s.renfort')}</b> ${th('cdf.s.renfortXp', { xp: nf(s.xp) })}${who ? ` ${esc(who)}` : ''}</span></li>`;
  }
  if (s.kind === 'retraite') return `<li data-key="cdf-s-retraite">${icon('logout')}<span><b>${th('cdf.s.retraite')}</b> ${th(s.why === 'down' ? 'cdf.s.retraiteDown' : 'cdf.s.retraiteWhy')}</span></li>`;
  if (s.kind === 'affaiblir') {
    return `<li data-key="cdf-s-affaiblir">${icon('heart')}<span><b>${th('cdf.s.affaiblir', { name: s.name })}</b> ${th('cdf.s.affaiblirPv', { n: s.pv })}</span>
      <button type="button" class="btn sm" data-a="cdf-weaken" data-id="${esc(s.id)}" data-n="${esc(String(s.pv))}">${th('cdf.s.apply', { n: s.pv })}</button></li>`;
  }
  return '';
}

/** Carte « Difficulté en direct » (MJ seulement ; rien sans combat). */
export function difficulteCardHtml(ctx, combat) {
  if (!combat?.id) return '';
  const q = ctx.use(diffKey(ctx, combat.id));
  const e = q.data?.estimation;
  let body;
  if (q.error) body = `<p class="muted small">${esc(q.error.message || '')}</p>`;
  else if (!e) body = `<p class="muted small">${th('cdf.loading')}</p>`;
  else {
    const now = e.maintenant ? `<span class="pill ${TONE[e.maintenant]}">${th(LABEL[e.maintenant])}</span>` : '';
    const trend = e.tendance ? `<span class="muted small">${th(TREND[e.tendance])}${e.avant ? ` · ${th('cdf.from', { d: t(LABEL[e.avant]) })}` : ''}</span>` : '';
    const budget = e.budget.effectif ? `<li>${th('cdf.budget', { low: nf(e.budget.effectif.low), moderate: nf(e.budget.effectif.moderate), high: nf(e.budget.effectif.high) })}</li>` : '';
    const sugg = e.suggestions.length ? `<ul class="cdf-sugg" role="list">${e.suggestions.map((s) => suggestionHtml(ctx, s)).join('')}</ul><p class="hint">${th('cdf.never')}</p>` : `<p class="muted small">${th('cdf.hold')}</p>`;
    body = `${e.methode ? `<p class="cdf-now">${now} ${trend}</p>` : `<p class="muted small">${th('cdf.noMethod')}</p>`}
      <ul class="cdf-facts" role="list">
        <li>${th('cdf.xp', { left: nf(e.xp.restant), from: nf(e.xp.depart) })}${e.xp.inconnus ? ` <small class="muted">${th('cdf.unknown', { n: e.xp.inconnus })}</small>` : ''}</li>
        ${budget}
        <li>${th('cdf.party', { p: pct(e.groupe.etat) })}${e.groupe.aTerre ? ` · ${th('cdf.down', { n: e.groupe.aTerre })}` : ''}</li>
      </ul>${sugg}`;
  }
  return `<details class="card cdf-card" data-key="cdf" open><summary class="card-h"><h2>${icon('sliders')}<span>${th('cdf.title')}</span></h2><span class="pill line">${th('cdf.gmOnly')}</span></summary>${body}</details>`;
}

// Relue à chaque changement du combat ou d'une fiche (les PV et ressources du groupe en font partie)
api.events.on((evt) => {
  if (!evt?.cid || !['combat', 'character', 'resync'].includes(evt.kind)) return;
  store.invalidateWhere((k) => k.startsWith(`/api/campaigns/${evt.cid}/combats/`) && k.endsWith('/difficulty'));
});

registerGlobalActions({
  'cdf-weaken': async (el, ctx) => {
    const id = el.dataset.id;
    const n = Math.max(1, Number(el.dataset.n) || 0);
    const c = (currentCombat(ctx)?.order || []).find((x) => x.id === id);
    if (!c?.hp) return;
    el.disabled = true;
    const before = [{ id, hp: { ...c.hp } }];
    const items = [{ id, damage: n }];
    try {
      await directOp(ctx, 'hpMany', { items });
      toast(t('cdf.weakened', { name: c.name, n }), { type: 'ok' });
      pushUndo(t('cdf.undoWeaken', { name: c.name }), () => directOp(ctx, 'hpMany', { items: before }), { redo: () => directOp(ctx, 'hpMany', { items }) });
    } catch (e) { toast(e.message, { type: 'error' }); } finally { if (el.isConnected) el.disabled = false; }
  },
});
