/* Bibliothèque du MJ (3.2, lot 10, MJ6) : morceaux partagés par l'écran « Ma bibliothèque », la page d'une fiche du
   wiki (PNJ, carte, piège) et le panneau « Contenu maison » des réglages (monstre, objet).
   « Envoyer à ma bibliothèque » copie l'élément de la campagne dans le compte du MJ (services/bibliotheque.js :
   MJ de la campagne seulement ; ce qui y est déjà est mis à jour). La bibliothèque n'est lisible que de son
   propriétaire : jamais d'un autre compte, ni d'un joueur, ni de l'écran de table (QA5). */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { registerGlobalActions } from '../core/actions.js';
import { icon } from '../core/icons.js';
import { LIB_KINDS } from '../../../shared/bibliotheque.js';
import { isGm } from './_mj.js'; // et les icônes du MJ (mjShelf)

export const LIB_KEY = '/api/me/library';
export const sourcesKey = (ctx) => ctx.path('/library');
/** Éléments de la campagne qu'on peut envoyer à sa bibliothèque (ce bouton n'est montré qu'au MJ). */
export const LIB_SOURCE_TYPES = Object.freeze({ npc: 'npc', map: 'map', trap: 'trap' });
export const libRefresh = (ctx) => { store.invalidate(LIB_KEY); store.invalidate(sourcesKey(ctx)); };

/** Bouton « Envoyer à ma bibliothèque » d'un élément de la campagne (MJ, campagne active ou archivée). */
export function sendButton(ctx, kind, id, title, { small = true } = {}) {
  if (!isGm(ctx) || !LIB_KINDS.includes(kind)) return '';
  return `<button type="button" class="btn ghost${small ? ' sm' : ''}" data-a="lib-send" data-kind="${esc(kind)}" data-id="${esc(id)}">${icon('mjShelf')}<span>${th('lib.sendTo')}</span><span class="sr"> — ${esc(t('lib.sendOneA', { title }))}</span></button>`; // 4.0 (socle-v4) : nom accessible = texte visible d'abord (axe)
}

/** Envoie un élément à la bibliothèque du compte ; renvoie la réponse du serveur ({ item, created }). */
export async function sendToLibrary(ctx, kind, id) {
  const r = await ctx.api.post(sourcesKey(ctx), { kind, id }, { queue: false, label: 'library' });
  libRefresh(ctx);
  const title = r?.item?.title || '';
  const here = ctx.view?.id === 'bibliotheque';
  ctx.toast(t(r?.created ? 'lib.sent' : 'lib.updated', { title }), {
    type: 'ok',
    action: here ? undefined : { label: t('lib.see'), run: () => ctx.go(ctx.href({ cid: ctx.cid, view: 'bibliotheque' })) },
  });
  return r;
}

/** Contenu de la feuille « Envoyer depuis cette campagne » : les éléments par genre, avec « déjà dans ta bibliothèque ». */
export function sourcesHtml(ctx, data) {
  const items = data?.items || [];
  if (!items.length) return `<p class="muted" data-key="none">${th('lib.sendNone')}</p>`;
  const groups = LIB_KINDS.map((k) => [k, items.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
  return `<p class="hint">${th('lib.sendIntro')}</p>${groups.map(([k, l]) => `<section class="lib-src-g" data-key="g-${k}" aria-labelledby="lib-src-${k}">
    <h3 class="mj-sub" id="lib-src-${k}">${th('lib.kind.' + k)} <span class="muted small">(${ctx.fmtNum(l.length)})</span></h3>
    <ul class="list lib-src">${l.map((x) => {
      const name = k === 'monstre' || k === 'objet' ? ctx.term(x.title, x.sub, { bold: false }) : esc(x.title);
      const label = k === 'monstre' || k === 'objet' ? ctx.termText(x.title, x.sub) : x.title;
      return `<li data-key="s-${esc(x.id)}"><span class="grow"><span class="t">${name}</span>${x.inLibrary ? `<span class="s">${icon('check')} ${th('lib.inLib')}</span>` : ''}</span>
        <button type="button" class="btn sm${x.inLibrary ? ' ghost' : ''}" data-a="lib-send" data-kind="${esc(k)}" data-id="${esc(x.id)}" data-in-sheet="1">${icon(x.inLibrary ? 'refresh' : 'mjShelf')}<span>${th(x.inLibrary ? 'lib.update' : 'lib.sendOne')}</span><span class="sr"> — ${esc(t('lib.sendOneA', { title: label }))}</span></button></li>`;
    }).join('')}</ul></section>`).join('')}`;
}

let openSheet = null;
/** Feuille « Envoyer depuis cette campagne » (relue à chaque envoi : « déjà dans ta bibliothèque » se met à jour). */
export async function openSendSheet(ctx) {
  const s = sheet({ title: `${icon('mjShelf')} ${esc(t('lib.sendTo'))}`, body: `<div class="card" aria-busy="true"><span class="skel"></span><span class="skel"></span></div>`, wide: true, cls: 'lib-send-sheet', onClose: () => { openSheet = null; } });
  openSheet = s;
  try {
    const data = await api.get(sourcesKey(ctx));
    if (openSheet === s) s.setBody(sourcesHtml(ctx, data));
  } catch (e) {
    if (openSheet === s) s.setBody(`<p class="bad">${esc(e.message)}</p>`);
  }
  return s;
}

registerGlobalActions({
  'lib-send': async (el, ctx) => {
    if (!ctx.cid) return;
    el.disabled = true;
    try {
      await sendToLibrary(ctx, el.dataset.kind, el.dataset.id);
      if (el.dataset.inSheet && openSheet) {
        const s = openSheet;
        const data = await api.get(sourcesKey(ctx));
        if (openSheet === s) s.setBody(sourcesHtml(ctx, data));
      }
    } finally { if (el.isConnected) el.disabled = false; }
  },
  'lib-send-open': (el, ctx) => openSendSheet(ctx),
});
