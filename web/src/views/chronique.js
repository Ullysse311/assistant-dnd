/* Chronique du personnage (2.8, J7) : la frise de sa vie, construite toute seule par le serveur (sorties avec leur date
   en jeu, niveaux, objets magiques, ennemis vaincus, chutes à 0 PV, distinctions, succès, cadeaux, intermèdes…), puis
   enrichie par son joueur : ajouter une ligne, masquer une ligne générée, lui donner une légende (action « chronicle »
   du moteur : révision, historique et annulation comme toute action de fiche).
   Routes :
     #/c/<cid>/chronique             les personnages de la campagne (lien vers chaque chronique)
     #/c/<cid>/chronique/<perso>     la chronique d'un personnage (GET …/characters/:id/chronicle)
   Le serveur décide de ce que chacun voit (partage de la fiche, modules éteints, rien de réservé au MJ ni de privé). */
import { act, charsKey } from './_espace.js';
import { skel, errBox, emptyBox } from './_mj.js';
import { portraitHtml } from '../core/portrait.js';
import { printHref } from './_imprimer-logic.js';
import { chronicleKey, chronicleHref, countsHtml, timelineHtml, lineText, whenText, flatLines, classLineOf } from './_chronique.js';

// 3.1 (VP3) : portrait dessiné ou photo recadrée, cadre selon le niveau
const portrait = (ctx, c) => portraitHtml(c, { cid: ctx.cid, cls: 'chr-portrait' });
const statusPill = (ctx, c) => (c?.status === 'dead' ? `<span class="pill bad">${ctx.th('espace.status.dead')}</span>` : c?.status === 'retired' ? `<span class="pill line">${ctx.th('espace.status.retired')}</span>` : '');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Liste des personnages (sans identifiant dans l'adresse). */
function pickHtml(ctx) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(charsKey(ctx));
  const head = `<header class="view-h" data-key="head"><div><h1>${th('chr.pick.title')}</h1><p>${th('chr.pick.intro')}</p></div></header>`;
  if (q.loading && !q.data) return `${head}${skel(3)}`;
  if (q.error) return `${head}${errBox(ctx, q.error)}`;
  const items = (q.data?.items || []).slice().sort((a, b) => Number(b.mine) - Number(a.mine) || String(a.name).localeCompare(String(b.name), ctx.lang));
  if (!items.length) return `${head}${emptyBox(ctx, 'chr.pick.none')}`;
  return `${head}<ul class="list chr-pick" data-key="pick">${items.map((c) => {
    const open = c.access !== 'name';
    const sub = [classLineOf(ctx, c), c.hors ? ctx.t('tj.hors.pill') : c.ownerName].filter(Boolean).join(' · ');
    const inner = `${portrait(ctx, c)}<span class="grow"><span class="t">${esc(c.name)}</span>${sub ? `<span class="s">${esc(sub)}</span>` : ''}</span>${statusPill(ctx, c)}`;
    return `<li data-key="pk-${esc(c.id)}">${open ? `<a class="li-link chr-pick-a" href="${esc(chronicleHref(ctx, c.id))}">${inner}${icon('right')}</a>` : `<div class="li-link chr-pick-a off" aria-disabled="true">${inner}<span class="small muted">${th('chr.pick.private')}</span></div>`}</li>`;
  }).join('')}</ul>`;
}

function render(ctx) {
  const { th, esc, icon } = ctx;
  const id = ctx.route.id;
  if (!id) return pickHtml(ctx);
  const q = ctx.use(chronicleKey(ctx, id));
  const back = `<a class="btn ghost sm" href="${esc(chronicleHref(ctx))}">${icon('chevl')}<span>${th('chr.back')}</span></a>`;
  if (q.loading && !q.data) return `<div class="row chr-tools" data-key="tools">${back}</div>${skel(5)}`;
  if (q.error) {
    const msg = q.error.status === 403 || q.error.status === 404 ? `<div class="card" data-key="err"><p>${icon('eyeoff')} ${esc(q.error.message)}</p></div>` : errBox(ctx, q.error, 'err');
    return `<div class="row chr-tools" data-key="tools">${back}</div>${msg}`;
  }
  const data = q.data || {};
  const c = data.character || {};
  const owner = !!data.editable;
  // le joueur agit sur sa fiche par le moteur : la liste des personnages (avec la fiche) doit être là
  if (owner) ctx.use(charsKey(ctx));
  const sub = [classLineOf(ctx, c), c.level && (c.classes?.length || 0) > 1 ? ctx.t('mj.level', { n: c.level }) : '' /* revue-ecrans : une seule classe, son niveau est déjà dit */, c.hors ? ctx.t('tj.hors.pill') : c.access === 'owner' ? '' : c.ownerName].filter(Boolean).join(' · ');
  const tools = `<div class="row wrap chr-tools" data-key="tools">${back}<span class="grow"></span>
    ${owner ? `<button type="button" class="btn primary" data-a="chr-add">${icon('plus')}<span>${th('chr.add')}</span></button>` : ''}
    <a class="btn" href="${esc(printHref(ctx, 'chronique', c.id || id))}">${icon('printer')}<span>${th('chr.print')}</span></a></div>`;
  const head = `<header class="view-h chr-h" data-key="head"><div class="perso-h">${portrait(ctx, c)}<div><h1>${th('chr.titleOf', { name: c.name || '' })}</h1>
      ${sub ? `<p class="chr-classline">${esc(sub)}</p>` : ''}${statusPill(ctx, c)}${c.epitaph ? `<p class="esp-epitaph">« ${esc(c.epitaph)} »</p>` : ''}</div></div></header>
    <p class="muted chr-intro">${owner ? th('chr.intro') : th('chr.introOther', { name: c.name || '' })}</p>`;
  const items = Array.isArray(data.items) ? data.items : [];
  const body = items.length ? timelineHtml(ctx, items, { owner }) : `<section class="card empty" data-key="empty"><p>${icon('hourglass')}</p><p>${th('chr.empty')}</p></section>`;
  const hidden = owner && Array.isArray(data.hidden) && data.hidden.length ? `<details class="card chr-hidden" data-key="hidden"${ctx.ui.hiddenOpen ? ' open' : ''}><summary data-a="chr-hidden-t">${icon('eyeoff')}<span>${th('chr.hidden', { n: data.hidden.length })}</span></summary>
      <ul class="list">${data.hidden.map((f) => { const tx = lineText(ctx, f); return `<li data-key="hd-${esc(f.key)}"><span class="grow"><span class="t">${esc(tx.title)}</span><span class="s">${esc([whenText(ctx, f), tx.sub].filter(Boolean).join(' · '))}</span></span>
        <button type="button" class="btn sm" data-a="chr-show" data-k="${esc(f.key)}" aria-label="${th('chr.hidden.showSr', { title: tx.title.slice(0, 80) })}">${icon('eye')}<span>${th('chr.hidden.show')}</span></button></li>`; }).join('')}</ul></details>` : '';
  return `${tools}${head}${countsHtml(ctx, data.counts)}${body}${hidden}`;
}

// ------------------------------------------------------------ gestes du joueur
const cur = (ctx) => ctx.store.get(chronicleKey(ctx, ctx.route.id));
/** Ligne de la frise (chapitre ou ligne rangée dedans) par sa clé. */
const lineOf = (ctx, key) => flatLines(cur(ctx)?.items).map((x) => x.f).find((f) => f.key === key) || null;
async function send(ctx, args) {
  const id = ctx.route.id;
  const c = (ctx.store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || (await ctx.api.get(ctx.path(`/characters/${id}`)));
  const res = await act(ctx, c, 'chronicle', args, { offers: false });
  ctx.store.invalidate(chronicleKey(ctx, id));
  return res;
}
const lineFields = (ctx, f = {}) => [
  { id: 'date', label: ctx.t('chr.f.date'), type: 'date', value: f.date || today(), required: true },
  { id: 'text', label: ctx.t('chr.f.text'), type: 'textarea', rows: 3, value: f.text || '', maxlength: 300, required: true, placeholder: ctx.t('chr.f.textPh'), autofocus: true },
  { id: 'game', label: ctx.t('chr.f.game'), value: f.game?.text || '', maxlength: 60, hint: ctx.t('chr.f.gameHint') },
];

async function legend(ctx, f) {
  const v = await ctx.form({ title: ctx.t('chr.legendTitle'), intro: `<p class="small muted">${ctx.esc(lineText(ctx, f).title)}</p>`, fields: [{ id: 'text', label: ctx.t('chr.f.legend'), type: 'textarea', rows: 2, value: f.legend || '', maxlength: 300, hint: ctx.t('chr.f.legendHint'), autofocus: true }], ok: ctx.t('ui.save') });
  if (!v) return;
  await send(ctx, { op: 'note', key: f.key, text: v.text });
}
async function edit(ctx, f) {
  const fields = lineFields(ctx, f);
  const v = await ctx.form({ title: ctx.t('chr.editTitle'), fields, ok: ctx.t('ui.save') });
  if (!v) return;
  await send(ctx, { op: 'edit', id: f.id, date: v.date, text: v.text, game: v.game });
}

export const lazy = { id: 'chronique', scope: 'campaign', title: 'chr.title', icon: 'hourglass', nav: false };
export default {
  ...lazy,
  render,
  actions: {
    'chr-add': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('chr.addTitle'), fields: lineFields(ctx), ok: ctx.t('chr.add') });
      if (!v) return;
      await send(ctx, { op: 'add', date: v.date, text: v.text, ...(v.game ? { game: v.game } : {}) });
    },
    'chr-line': (el, ctx) => {
      const f = lineOf(ctx, el.dataset.k);
      if (!f) return;
      const { th, icon, esc } = ctx;
      const title = lineText(ctx, f).title;
      const btn = (op, ic, label, cls = '') => `<div class="menu-row"><button type="button" class="btn block ghost menu-i${cls}" data-op="${op}">${icon(ic)}<span>${label}</span></button></div>`;
      const body = f.kind === 'manual'
        ? `<div class="menu-sheet"><section class="menu-sec">${btn('edit', 'edit', th('chr.line.edit'))}${btn('remove', 'trash', th('chr.line.remove'), ' danger')}</section></div>`
        : `<div class="menu-sheet"><section class="menu-sec">${btn('legend', 'feather', th(f.legend ? 'chr.line.legendEdit' : 'chr.line.legend'))}${btn('hide', 'eyeoff', th('chr.line.hide'))}<p class="hint">${th('chr.line.hideHint')}</p></section></div>`;
      const s = ctx.sheet({ title: `${icon('spQuill')} ${esc(title.slice(0, 80))}`, body, cls: 'chr-menu' });
      s.el.addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-op]');
        if (!b) return;
        s.close(null);
        const op = b.dataset.op;
        if (op === 'legend') await legend(ctx, f);
        else if (op === 'hide') await send(ctx, { op: 'hide', key: f.key });
        else if (op === 'edit') await edit(ctx, f);
        else if (op === 'remove') {
          if (!(await ctx.confirm(ctx.t('chr.line.removeQ', { text: String(f.text || '').slice(0, 80) }), { danger: true, ok: ctx.t('chr.line.removeOk') }))) return;
          await send(ctx, { op: 'remove', id: f.id });
        }
      });
    },
    'chr-show': async (el, ctx) => { await send(ctx, { op: 'show', key: el.dataset.k }); },
    'chr-hidden-t': (el, ctx) => ctx.set({ hiddenOpen: !ctx.ui.hiddenOpen }),
  },
};
