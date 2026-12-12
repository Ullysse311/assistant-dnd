/* Module « Règles » (équipe Outils) : recherche instantanée dans le SRD 5.2.1 et règles favorites ; chaque
   résultat ouvre sa fiche dans l'onglet Règles. Attribution CC-BY-4.0 visible. */
import { useIndex, favorites, entryHref } from '../views/regles.js';
import { searchIndex, srdSub, skel } from '../views/_outils.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'regles', title: 'outils.w.rules.title', desc: 'outils.w.rules.desc', icon: 'book', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const idx = useIndex(ctx);
    const key = `ouwq-${ctx.wid}`;
    const q = String(ctx.ui[key] || '');
    const input = `<div class="ou-search sm" data-key="s"><label class="sr" for="ou-wr-${esc(ctx.wid)}">${th('outils.srd.search')}</label>${icon('search')}<input id="ou-wr-${esc(ctx.wid)}" type="search" data-bind="${esc(key)}" value="${esc(q)}" placeholder="${th('outils.w.rules.ph')}" autocomplete="off" data-keep="1"></div>`;
    if (idx.loading) return `${input}${skel(3)}`;
    if (idx.error) return `${input}<p class="wd-err">${th('outils.loadError')}</p>`;
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 10 : 6;
    let list;
    if (q.trim()) list = searchIndex(idx.list, q, { limit: max });
    else {
      const byKey = new Map(idx.list.map((r) => [`${r.kind}:${r.id}`, r]));
      list = favorites(ctx).map((k) => byKey.get(k)).filter(Boolean).slice(0, max);
    }
    const head = q.trim() ? '' : `<p class="small muted" data-key="h">${icon('star')} ${th(list.length ? 'outils.w.rules.favs' : 'outils.w.rules.noFavs')}</p>`;
    const items = list.length ? `<ul class="list" data-key="l">${list.map((r) => `<li data-key="${esc(r.kind)}-${esc(r.id)}"><a class="li-link" href="${esc(entryHref(ctx, r))}"><span class="t">${ctx.srdTerm({ n: r.en, fr: r.fr })}</span><span class="s">${esc(srdSub(r, ctx.lang))}</span></a></li>`).join('')}</ul>`
      : (q.trim() ? `<p class="small muted">${th('outils.srd.none', { q })}</p>` : '');
    return `${input}${head}${items}<p class="ou-wattrib">${th('outils.srd.short')}</p>`;
  },
};
