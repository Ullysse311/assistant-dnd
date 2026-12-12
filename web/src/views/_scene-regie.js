/* Régie de l'écran de table : bloc « Scène illustrée » (4.0, lot E, chantier immersion-scenes). Fichier « _ ».
   La scène en cours du plan de séance (celle que le MJ conduit) se montre plein écran à l'écran de table d'un toucher
   (« Montrer la scène ») ou dès qu'elle commence (réglage de la campagne, oui par défaut) ; « Revenir à la carte » la
   retire de l'écran (elle reste la scène en cours des téléphones). Mouvements à l'écran (caméra lente, document qui se
   pose) : réglage de la campagne ; les animations réduites de l'écran les coupent toujours. Données : GET …/regie (scene). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import './_scene-tv.js'; // pictogrammes de l'immersion

/** Bloc « Scène illustrée » du panneau Régie. r : état de la régie (GET …/regie). */
export function sceneRegieBlock(ctx, r) {
  const { th, icon } = ctx;
  const sc = r?.scene;
  if (!sc) return '';
  const head = `<h3 id="rg-scn-h" class="cin-rg-h">${icon('immImage')}<span>${th('imm.rg.title')}</span></h3>`;
  if (!sc.module) return `<section class="mh-sub" aria-labelledby="rg-scn-h" data-key="rg-scn">${head}<p class="muted small">${th('imm.rg.off')}</p></section>`;
  const sh = sc.shown;
  const c = sc.candidate;
  const titre = (x) => (x ? esc(x) : th('imm.rg.untitled'));
  const shown = sh
    ? `<p class="cin-rg-line" data-key="rg-scn-shown">${icon(sh.tv ? 'eye' : 'eyeoff')}<span>${th(sh.tv ? 'imm.rg.shown' : 'imm.rg.shownOff')} <b>${titre(sh.title)}</b></span>
        ${sh.tv ? `<button type="button" class="btn sm ghost" data-a="rg-scn-back">${icon('map')}<span>${th('imm.rg.back')}</span></button>` : ''}</p>`
    : '';
  let cur;
  if (!c) cur = `<p class="muted small" data-key="rg-scn-none">${th('imm.rg.none')}</p>`;
  else if (!c.illustrated) cur = `<p class="cin-rg-line" data-key="rg-scn-cur"><span>${th('imm.rg.cur', { title: c.title || '—' })}</span></p><p class="hint">${th('imm.rg.noImage')}</p>`;
  else {
    cur = `<p class="cin-rg-line" data-key="rg-scn-cur"><span>${th('imm.rg.cur', { title: c.title || '—' })}${c.from === 'place' ? ` <span class="pill line">${th('imm.rg.fromPlace')}</span>` : ''}</span>
      ${c.shown ? '' : `<button type="button" class="btn sm primary" data-a="rg-scn-show" data-plan="${esc(c.plan)}" data-scene="${esc(c.id)}">${icon('eye')}<span>${th('imm.rg.show')}</span></button>`}</p>
      <p class="hint">${th('imm.rg.tableTitle')} <b>${titre(c.caption)}</b></p>`;
  }
  const s = sc.settings || {};
  return `<section class="mh-sub" aria-labelledby="rg-scn-h" data-key="rg-scn">${head}${shown}${cur}
    <label class="check"><input type="checkbox" data-a="rg-scn-set" data-k="autoScene"${s.autoScene !== false ? ' checked' : ''}><span>${th('imm.rg.auto')}<small>${th('imm.rg.autoHint')}</small></span></label>
    <label class="check"><input type="checkbox" data-a="rg-scn-set" data-k="tvMouvement"${s.tvMouvement !== false ? ' checked' : ''}><span>${th('imm.rg.move')}<small>${th('imm.rg.moveHint')}</small></span></label></section>`;
}

/** Gestes du bloc (ajoutés aux gestes de la régie). send(ctx, body) : POST …/regie et mise à jour du cache. */
export function sceneRegieActions(send) {
  return {
    'rg-scn-show': async (el, ctx) => {
      el.disabled = true;
      try { await send(ctx, { action: 'scene', plan: el.dataset.plan, scene: el.dataset.scene }); ctx.toast(t('imm.rg.shownDone'), { type: 'ok' }); } finally { el.disabled = false; }
    },
    'rg-scn-back': async (el, ctx) => {
      el.disabled = true;
      try { await send(ctx, { action: 'scene', on: false }); ctx.announce(t('imm.rg.backDone')); } finally { el.disabled = false; }
    },
    'rg-scn-set': async (el, ctx) => {
      const cur = ctx.store.get(ctx.path('/regie'))?.scene?.settings || {};
      const next = { autoScene: cur.autoScene !== false, tvMouvement: cur.tvMouvement !== false, [el.dataset.k]: !!el.checked };
      el.disabled = true;
      try {
        await ctx.api.patch(ctx.path(''), { settings: { immersion: next } }, { queue: false, label: 'campaign' });
        ctx.store.invalidate(ctx.path('/regie'), { exact: true });
        ctx.toast(t('ui.saved'), { type: 'ok' });
      } catch (e) { el.checked = !el.checked; throw e; } finally { el.disabled = false; }
    },
  };
}
