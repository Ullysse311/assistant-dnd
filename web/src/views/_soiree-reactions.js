/* Réactions sur les lignes du fil de la soirée (3.0, lot 4, JO4) : un emoji d'une liste fermée, compté, avec le nom
   de qui a réagi (pas de réaction anonyme). Le serveur tient tout (services/reactionsfil.js) : droits (joueurs et MJ
   qui lisent la ligne ; un invité lit sans réagir), liste fermée, temps réel `{ kind: 'reaction' }` appliqué par le
   store. Toucher une réaction déjà mise la retire (la bascule est son propre « annuler »).
   Fichier « _ » : pas une vue. */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { store } from '../core/store.js';
import { announce } from '../core/dom.js';
import { EMOJIS_FIL, emojiFil } from '../../../shared/emojisfil.js';

/** Clé des réactions d'une soirée (GET …/sessions/:id/reactions → { items: { [ligne]: [{ code, n, names, mine }] } }). */
export const reactKey = (ctx, sid) => ctx.path(`/sessions/${sid}/reactions`);
const nom = (e) => (getLang() === 'en' ? e.en : e.fr);
const isGuest = (ctx) => ctx.role === 'guest' || !ctx.role;

/** Réactions d'une ligne du fil (sous son texte) ; rien pour une ligne d'attente ou hors soirée. */
export function reactionsHtml(ctx, e) {
  if (!e?.sessionId || e.type === 'poll' || e.pending || String(e.id).startsWith('tmp-')) return '';
  const list = ctx.use(reactKey(ctx, e.sessionId)).data?.items?.[e.id] || [];
  const guest = isGuest(ctx);
  const chips = list.map((r) => {
    const em = emojiFil(r.code);
    if (!em) return '';
    const label = t('rf.by', { emoji: nom(em), names: (r.names || []).join(', ') });
    const inner = `<span aria-hidden="true">${esc(em.glyph)}</span><b>${esc(String(r.n))}</b>`;
    return guest ? `<span class="rf-chip" title="${esc(label)}" role="img" aria-label="${esc(label)}" data-key="rf-${esc(e.id)}-${esc(r.code)}">${inner}</span>`
      : `<button type="button" class="rf-chip${r.mine ? ' on' : ''}" data-a="rf-toggle" data-id="${esc(e.id)}" data-sid="${esc(e.sessionId)}" data-emoji="${esc(r.code)}" aria-pressed="${r.mine ? 'true' : 'false'}" title="${esc(label)}" aria-label="${esc(label)}" data-key="rf-${esc(e.id)}-${esc(r.code)}">${inner}</button>`;
  }).join('');
  const add = guest ? '' : `<details class="rf-add" data-key="rf-add-${esc(e.id)}"><summary class="rf-chip rf-plus" aria-label="${th('rf.add')}" title="${th('rf.add')}">${icon('plus')}</summary>
    <div class="rf-pick" role="group" aria-label="${th('rf.pick')}">${EMOJIS_FIL.map((em) => `<button type="button" class="rf-em" data-a="rf-toggle" data-id="${esc(e.id)}" data-sid="${esc(e.sessionId)}" data-emoji="${esc(em.code)}" data-close="1" title="${esc(nom(em))}" aria-label="${esc(nom(em))}"><span aria-hidden="true">${esc(em.glyph)}</span></button>`).join('')}</div></details>`;
  if (!chips && !add) return '';
  return `<div class="rf-bar" data-key="rf-${esc(e.id)}">${chips}${add}</div>`;
}

/** Met à jour les réactions d'une ligne dans le cache de la soirée. */
function putLine(key, entryId, reactions) {
  const cur = store.get(key);
  if (!cur) { store.invalidate(key, { exact: true }); return; }
  store.set(key, { ...cur, items: { ...(cur.items || {}), [entryId]: reactions } });
}

registerGlobalActions({
  'rf-toggle': async (el, ctx) => {
    if (el.disabled) return;
    const id = el.dataset.id;
    const em = emojiFil(el.dataset.emoji);
    if (!id || !em) return;
    el.disabled = true;
    try {
      const r = await ctx.api.post(ctx.path(`/entries/${encodeURIComponent(id)}/reactions`), { emoji: em.code }, { queue: false, label: 'note' });
      putLine(reactKey(ctx, r.sessionId || el.dataset.sid), id, r.reactions || []);
      const mine = (r.reactions || []).some((x) => x.code === em.code && x.mine);
      announce(t(mine ? 'rf.on' : 'rf.off', { emoji: nom(em) }));
    } finally {
      if (el.isConnected) el.disabled = false;
      if (el.dataset.close) el.closest('details')?.removeAttribute('open');
    }
  },
});
