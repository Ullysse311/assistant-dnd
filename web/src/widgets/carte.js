/* Module « Carte » : aperçu de la carte (grille dessinée, image, repères visibles) et lien vers la carte collaborative.
   Ce que le serveur envoie est déjà filtré (brouillard) : un joueur ne voit que les cases révélées. 4.0 (poids-2) : le
   moteur de dessin arrive à la demande ; le cadre (proportions du modèle) est posé tout de suite, le dessin le rejoint. */
import { skelLines, assetUrl, isGm } from '../views/_mj.js';
import { esc } from '../core/util.js';
import { modelOf } from '../views/_carte-modele.js';
import { moteurCarte } from '../views/_carte-moteur-pont.js'; // 4.0 (poids-2) : moteur de dessin chargé à la demande

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'carte', title: 'mj.w.carte.title', desc: 'mj.w.carte.desc', icon: 'map', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(ctx.path('/entries?type=map&limit=50&full=1'));
    if (q.loading) return skelLines(3);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const map = (q.data?.items || []).find((m) => m.visibility === 'group') || (q.data?.items || [])[0];
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte' }))}">${th('mj.open')}${icon('chev')}</a>`;
    if (!map) return { tools: link, body: `<p class="muted small">${th('mj.map.empty')}</p>` };
    const pins = ctx.use(ctx.path(`/entries?type=pin&parent=${encodeURIComponent(map.id)}&limit=500&full=1`)).data?.items || [];
    const shown = pins.filter((p) => p.visibility === 'group' && !(Array.isArray(p.data?.path) && p.data.path.length > 1));
    const m = modelOf(map);
    const W = m ? m.width : Number(map.data?.width) || 4, H = m ? m.height : Number(map.data?.height) || 3;
    const full = map.mine || isGm(ctx);
    const M = m ? moteurCarte() : null;
    const grid = M ? M.mapSvg(m, { key: `w-${ctx.wid || 'x'}-${map.id}`, view: full ? 'full' : 'player', overlay: !!map.data?.image, showGm: full, cls: 'ct-wsvg', lang: ctx.lang }) : '';
    return { tools: link, body: `<a class="mj-wmap" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: map.id }))}" style="aspect-ratio:${W} / ${H}" aria-label="${th('mj.map.stageLabel', { title: map.title })}">
      ${map.data?.image ? `<img src="${esc(assetUrl(ctx, map.data.image))}" alt="" loading="lazy" decoding="async">` : ''}${grid}${shown.map((p) => `<i class="mj-wpin" style="left:${(p.data.x * 100).toFixed(2)}%;top:${(p.data.y * 100).toFixed(2)}%" aria-hidden="true"></i>`).join('')}</a>
      <p class="small"><b>${esc(map.title)}</b> · ${th('mj.map.pinsShown', { n: shown.length })}</p>` };
  },
};
