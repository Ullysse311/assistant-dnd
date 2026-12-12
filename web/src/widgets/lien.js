/* Module « Lien » (id lien) : un lien externe à portée de doigt (fiche de personnage en ligne, playlist de la table…),
   ouvert dans un nouvel onglet (rel="noopener noreferrer") ; seulement http(s). */
import { wcfg, setWcfg } from '../views/_espace.js';
import { safeUrl, hostOf } from '../views/_espace-logic.js';

async function configure(ctx) {
  const cur = wcfg(ctx);
  const v = await ctx.form({
    title: ctx.t('espace.w.lien.config'),
    fields: [{ id: 'url', label: ctx.t('espace.w.lien.url'), type: 'url', value: cur.url || '', required: true, autofocus: true, placeholder: 'https://…' }, { id: 'label', label: ctx.t('espace.w.lien.label'), value: cur.label || '', maxlength: 60 }],
    validate: (x) => (safeUrl(x.url) ? '' : ctx.t('espace.w.lien.bad')),
  });
  if (v) setWcfg(ctx, { url: safeUrl(v.url), label: v.label });
}

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'lien', title: 'espace.w.lien.title', desc: 'espace.w.lien.desc', icon: 'ext', sizes: ['s', 'm'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const cfg = wcfg(ctx);
    const url = safeUrl(cfg.url);
    if (!url) return `<div class="empty esp-wempty"><p>${th('espace.w.lien.empty')}</p><button type="button" class="btn sm primary" data-a="wk-config">${icon('link')}<span>${th('espace.w.lien.config')}</span></button></div>`;
    return {
      title: cfg.label || hostOf(url),
      tools: `<button type="button" class="iconbtn sm" data-a="wk-config" aria-label="${th('espace.w.lien.config')}" title="${th('espace.w.lien.config')}">${icon('edit')}</button>`,
      body: `<a class="btn primary block esp-extlink" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('ext')}<span>${esc(cfg.label || hostOf(url))}</span><span class="sr"> ${th('espace.w.lien.newTab')}</span></a><p class="small muted esp-host">${esc(hostOf(url))}</p>`,
    };
  },
  actions: { 'wk-config': (el, ctx) => configure(ctx) },
};
