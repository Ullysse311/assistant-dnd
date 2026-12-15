/* Module « Notes rapides » : écrire une note en deux secondes (visibilité par défaut des réglages, Entrée ou
   Ctrl+Entrée), mots-clés #tag, retrouver mes dernières notes (épinglées d'abord) avec leur puce de visibilité
   modifiable d'un geste ; les notes privées ont la bordure « privé » du thème. */
import { has } from '../core/i18n.js';
import { visChip, remember, refreshEntries } from '../views/_espace.js';
import { sansMj, visPermise } from '../views/_table-joueurs.js'; // revue-ecrans : pas de « MJ » entre joueurs
import { noteTitle, extractTags } from '../views/_espace-logic.js';
import { remplacerAttente } from '../views/_soiree-logic.js'; // 4.3.1 : ligne d'attente sans doublon

const VIS = ['private', 'gm', 'group'];
const listKey = (ctx) => ctx.path('/entries?type=note&owner=me&limit=6&full=1');

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'notes', title: 'w.notes.title', desc: 'w.notes.desc', icon: 'feather', sizes: ['m', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const flavor = `theme.${ctx.theme}.notes`;
    const title = has(flavor) ? ctx.t(flavor) : ctx.t('w.notes.title');
    const q = ctx.use(listKey(ctx));
    const vis = visPermise(ctx, ctx.ui[`notevis:${ctx.wid}`] || ctx.prefs.defaultVisibility || 'private');
    const guest = ctx.role === 'guest';
    const form = guest ? '' : `<form class="stack tight" data-form="note-add" data-key="form">
        <label class="sr" for="note-${esc(ctx.wid)}">${th('w.notes.new')}</label>
        <textarea id="note-${esc(ctx.wid)}" name="body" rows="2" maxlength="4000" placeholder="${th('w.notes.placeholder')}" data-keep="1" data-keys="note-enter" required></textarea>
        <div class="row between"><span class="seg sm" role="radiogroup" aria-label="${th('w.notes.visibility')}">${sansMj(ctx, VIS).map((v) => `<label><input type="radio" name="visibility" value="${v}" data-a="note-vis"${v === vis ? ' checked' : ''}><span>${icon(v === 'private' ? 'lock' : v === 'gm' ? 'eye' : 'users')}${th(v === 'gm' ? 'espace.vis.gm' : 'vis.' + v)}</span></label>`).join('')}</span>
        <button type="submit" class="btn primary sm">${icon('plus')}<span>${th('w.notes.add')}</span></button></div>
      </form>`;
    let list;
    if (q.loading) list = '<span class="skel"></span><span class="skel" style="width:70%"></span>';
    else if (q.error) list = `<p class="wd-err">${esc(q.error.message)}</p>`;
    else {
      const all = (q.data?.items || []).slice().sort((a, b) => (!!b.pinned - !!a.pinned));
      const items = all.slice(0, ctx.size === 'l' ? 6 : 3);
      list = items.length ? `<div class="stack tight">${items.map((e) => `<div class="note-i esp-wnote${e.visibility === 'private' ? ' priv' : ''}" data-key="${esc(e.id)}">${icon(e.pinned ? 'pin' : e.visibility === 'private' ? 'lock' : e.visibility === 'gm' ? 'eye' : 'users')}
          <div class="grow"><div class="prose">${ctx.md(e.body || e.excerpt || e.title)}</div><div class="row between"><small>${e.pending ? th('sync.pendingOne') : e.updatedAt ? esc(ctx.fmtRel(e.updatedAt)) : ''}</small>${e.pending || String(e.id).startsWith('tmp-') ? '' : visChip(ctx, remember(e))}</div></div></div>`).join('')}</div>`
        : `<p class="muted small">${th('w.notes.none')}</p>`;
    }
    const tools = `<a class="iconbtn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'carnet' }))}" aria-label="${th('espace.moi.allNotes')}" title="${th('espace.moi.allNotes')}">${icon('chev')}</a>`;
    return { title, tools, body: form + list };
  },
  actions: {
    'note-vis': (el, ctx) => { ctx.ui[`notevis:${ctx.wid}`] = el.value; },
  },
  keys: {
    /** Ctrl+Entrée (ou Cmd+Entrée) enregistre la note. */
    'note-enter'(ev, el) {
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { el.form?.requestSubmit(); return true; }
      return false;
    },
  },
  forms: {
    'note-add': async (form, ctx, values) => {
      const body = String(values.body || '').trim();
      if (!body) { form.querySelector('textarea')?.focus(); return; }
      const visibility = VIS.includes(values.visibility) ? values.visibility : 'private';
      if (visibility === 'group' && !ctx.prefs.espaceGroupOk) {
        if (!(await ctx.confirm(ctx.t('espace.vis.firstGroup', { title: noteTitle(body) }), { title: ctx.t('espace.vis.firstGroupTitle'), ok: ctx.t('espace.vis.publish') }))) return;
        ctx.setPrefs({ espaceGroupOk: true });
      }
      const key = listKey(ctx);
      const temp = { id: 'tmp-' + Date.now(), type: 'note', title: noteTitle(body), body, visibility, mine: true, pending: true, updatedAt: new Date().toISOString() };
      ctx.store.patch(key, (d) => ({ ...(d || {}), items: [temp, ...(d?.items || [])] }));
      form.reset();
      const res = await ctx.api.post(ctx.path('/entries'), { type: 'note', title: noteTitle(body), body, visibility, data: { tags: extractTags(body) } }, { label: 'note' });
      if (res.queued) { ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' }); return; }
      ctx.store.patch(key, (d) => ({ ...(d || {}), items: remplacerAttente(d?.items || [], temp.id, res) })); // 4.3.1 : pas de doublon si le temps réel l'a déjà ajoutée
      refreshEntries(ctx);
      ctx.toast(ctx.t('w.notes.saved', { vis: ctx.t(visibility === 'gm' ? 'espace.vis.gm' : 'vis.' + visibility) }), { type: 'ok' });
      ctx.pushUndo(ctx.t('espace.note.undo'), async () => { await ctx.api.del(ctx.path(`/entries/${res.id}`), { queue: false }); refreshEntries(ctx); });
      ctx.play('ok');
    },
  },
};
