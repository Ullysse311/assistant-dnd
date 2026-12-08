/* Chuchotements à la table (3.0, lot 4, JO4) : pendant la soirée, un échange privé et éphémère entre deux à quatre
   membres (deux ou trois joueurs, ou avec le MJ). Le serveur décide de tout (services/chuchotements.js) : seuls les
   participants lisent (le MJ non participant ne voit rien), soirée en cours obligatoire, effacement à la fin de la
   soirée par une tâche durable. Temps réel `{ kind: 'whisper' }` : le store applique le chuchotement reçu, un toast
   prévient d'un nouveau message quand la conversation n'est pas ouverte.
   Carte « Chuchotements » (vue Soirée et mode Soirée) ; conversation et nouveau chuchotement dans une feuille.
   Fichier « _ » : pas une vue. */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { sheet, toast, confirm, announce } from '../core/dom.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { app } from '../core/app.js';
import { store } from '../core/store.js';
import { CHUCHO } from '../../../shared/emojisfil.js';

/** Clé de mes chuchotements de la soirée en cours (GET …/whispers → { items, sessionId, table, limits }). */
export const whisperKey = (ctx) => ctx.path('/whispers');
const keyOf = (cid) => `/api/campaigns/${cid}/whispers`;
const isGuest = (ctx) => ctx.role === 'guest' || !ctx.role;
/** Dernier message vu par chuchotement (en mémoire : un point « nouveau » tant que la conversation n'est pas ouverte). */
const seen = new Map();
/** Conversation ouverte : { cid, id, s (feuille), off (désabonnement) }. */
let open = null;

const others = (ctx, w) => w.members.filter((m) => m.id !== ctx.me?.id);
const namesOf = (ctx, w) => others(ctx, w).map((m) => (m.gm ? `${m.name} (${t('ch.gm')})` : m.name)).join(', ');
const lastOf = (w) => w.messages[w.messages.length - 1] || null;
const unread = (w) => { const l = lastOf(w); return !!l && !l.mine && seen.get(w.id) !== l.id; };

/** Carte « Chuchotements » : mes conversations de la soirée et « Chuchoter… ». Rien pour un invité. */
export function chuchoCardHtml(ctx, s, { key = 'ch-card' } = {}) {
  if (!s || isGuest(ctx)) return '';
  const q = ctx.use(whisperKey(ctx));
  const items = q.data?.items || [];
  const list = items.length ? `<ul class="ch-list" role="list">${items.map((w) => {
    const l = lastOf(w);
    const names = namesOf(ctx, w);
    return `<li data-key="chw-${esc(w.id)}"><button type="button" class="ch-item${unread(w) ? ' unread' : ''}" data-a="ch-open" data-id="${esc(w.id)}" aria-label="${th('ch.open', { names })}">
      <span class="ch-who">${icon('chat')}<b>${esc(names)}</b>${unread(w) ? `<span class="pill brand sm">${th('ch.unread')}</span>` : ''}</span>
      <span class="ch-last">${l ? `${esc(l.mine ? t('ch.you') : l.name)} : ${esc(l.body.length > 90 ? l.body.slice(0, 89) + '…' : l.body)}` : th('ch.noMsg')}</span></button></li>`;
  }).join('')}</ul>` : `<p class="muted small">${th('ch.empty')}</p>`;
  return `<section class="card ch-card" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h">
    <div class="card-h"><h2 id="${esc(key)}-h">${icon('chat')}<span>${th('ch.title')}</span></h2>
      <button type="button" class="btn sm" data-a="ch-new">${icon('plus')}<span>${th('ch.new')}</span></button></div>
    ${q.loading && !q.data ? '' : list}<p class="hint">${icon('lock')} ${th('ch.private')}</p></section>`;
}

/** Corps de la conversation (feuille). */
function threadBody(ctx, w) {
  const msgs = w.messages.length ? `<ol class="ch-msgs" aria-live="polite">${w.messages.map((m) => `<li class="ch-msg${m.mine ? ' mine' : ''}" data-key="chm-${esc(m.id)}">
      <small>${esc(m.mine ? t('ch.you') : m.name)} · ${esc(ctx.fmtDate(m.at, 'time'))}</small><p>${esc(m.body)}</p></li>`).join('')}</ol>` : `<p class="muted">${th('ch.noMsg')}</p>`;
  return `<p class="hint">${icon('lock')} ${th('ch.private')}</p>${msgs}
    <form class="ch-form" data-ch="say" autocomplete="off"><label class="sr" for="ch-say">${th('ch.msg')}</label>
      <input id="ch-say" name="body" type="text" maxlength="${CHUCHO.texte}" enterkeyhint="send" placeholder="${th('ch.ph')}" required>
      <button type="submit" class="btn primary" aria-label="${th('ch.send')}">${icon('send')}</button></form>
    <div class="row end"><button type="button" class="btn ghost sm danger" data-ch="leave">${icon('logout')}<span>${th('ch.leave')}</span></button></div>`;
}

function closeThread() { if (open) { open.off?.(); open = null; } }

/** Ouvre la conversation `id` (mise à jour en direct tant qu'elle est ouverte). */
export function openThread(ctx, id) {
  const key = whisperKey(ctx);
  const find = () => (store.get(key)?.items || []).find((x) => x.id === id) || null;
  const w = find();
  if (!w) { toast(t('ch.gone'), { type: 'warn' }); return; }
  closeThread();
  const l = lastOf(w); if (l) seen.set(w.id, l.id);
  const s = sheet({
    title: `${icon('chat')} ${esc(t('ch.with', { names: namesOf(ctx, w) }))}`,
    label: t('ch.with', { names: namesOf(ctx, w) }),
    body: threadBody(ctx, w),
    cls: 'ch-sheet',
    onClose: () => { if (open?.s === s) closeThread(); app.render(); },
  });
  const scroll = () => { const ol = s.el.querySelector('.ch-msgs'); if (ol) ol.scrollTop = ol.scrollHeight; };
  setTimeout(() => { scroll(); s.el.querySelector('#ch-say')?.focus(); }, 30);
  const off = store.onChange((k) => {
    if (k !== key || open?.s !== s) return;
    const cur = find();
    if (!cur) { s.close(); toast(t('ch.gone'), { type: 'warn' }); return; }
    const last = lastOf(cur); if (last) seen.set(cur.id, last.id);
    const typed = s.el.querySelector('#ch-say')?.value || '';
    s.setBody(threadBody(ctx, cur));
    const inp = s.el.querySelector('#ch-say'); if (inp && typed && !inp.value) inp.value = typed;
    scroll();
  });
  open = { cid: ctx.cid, id, s, off };
  s.el.addEventListener('submit', async (ev) => {
    const f = ev.target.closest('form[data-ch="say"]');
    if (!f) return;
    ev.preventDefault();
    const inp = f.querySelector('input[name="body"]');
    const body = inp.value.trim();
    if (!body) return;
    const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
    try {
      const r = await api.post(ctx.path(`/whispers/${encodeURIComponent(id)}/messages`), { body }, { queue: false, label: 'note' });
      inp.value = '';
      putWhisper(ctx.cid, r);
    } catch (e) {
      if (e.status === 404 || e.status === 409) { store.invalidate(key, { exact: true }); s.close(); toast(e.message || t('ch.gone'), { type: 'warn' }); } else throw e;
    } finally { if (btn.isConnected) btn.disabled = false; }
  });
  s.el.addEventListener('click', async (ev) => {
    if (!ev.target.closest('[data-ch="leave"]')) return;
    if (!(await confirm(t('ch.leaveQ'), { danger: true, ok: t('ch.leave') }))) return;
    await api.post(ctx.path(`/whispers/${encodeURIComponent(id)}/leave`), {}, { queue: false });
    store.patch(key, (cur) => (cur ? { ...cur, items: (cur.items || []).filter((x) => x.id !== id) } : cur));
    s.close();
    announce(t('ch.left'));
  });
}

/** Feuille « Chuchoter à… » : 1 à 3 personnes de la table, premier message ; pre : déjà cochées (portrait, VP43). */
async function openNew(ctx, pre = []) {
  const key = whisperKey(ctx);
  let data = store.get(key);
  if (!data) { try { data = await store.fetch(key); } catch (e) { data = null; } }
  const table = data?.table || [];
  const maxOthers = (data?.limits?.max || CHUCHO.max) - 1;
  const s = sheet({
    title: `${icon('chat')} ${th('ch.newTitle')}`,
    label: t('ch.newTitle'),
    cls: 'ch-sheet',
    body: `<form class="ch-new" data-ch="new" autocomplete="off">
      <fieldset class="ch-pick"><legend>${th('ch.pick', { n: maxOthers })}</legend>
        ${table.map((m) => `<label class="check" data-key="chp-${esc(m.id)}"><input type="checkbox" name="with" value="${esc(m.id)}"${pre.includes(m.id) ? ' checked' : ''}><span>${esc(m.name)}${m.gm ? ` <small class="pill sm">${th('ch.gm')}</small>` : ''}</span></label>`).join('')}
      </fieldset>
      <label class="field"><span>${th('ch.msg')}</span><input name="body" type="text" maxlength="${CHUCHO.texte}" placeholder="${th('ch.ph')}" required></label>
      <p class="form-err" role="alert"></p>
      <div class="row end"><button type="submit" class="btn primary">${icon('send')}<span>${th('ch.send')}</span></button></div></form>
      <p class="hint">${icon('lock')} ${th('ch.private')}</p>`,
  });
  s.el.addEventListener('submit', async (ev) => {
    const f = ev.target.closest('form[data-ch="new"]');
    if (!f) return;
    ev.preventDefault();
    const err = f.querySelector('.form-err');
    const ids = [...f.querySelectorAll('input[name="with"]:checked')].map((x) => x.value);
    if (!ids.length) { err.textContent = t('ch.pickOne'); return; }
    if (ids.length > maxOthers) { err.textContent = t('ch.tooMany', { n: maxOthers }); return; }
    const body = f.querySelector('input[name="body"]').value.trim();
    const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
    try {
      const w = await api.post(ctx.path('/whispers'), { with: ids, body }, { queue: false, label: 'note' });
      putWhisper(ctx.cid, w);
      s.close();
      setTimeout(() => openThread(ctx, w.id), 180);
    } catch (e) {
      err.textContent = e.message || String(e);
    } finally { if (btn.isConnected) btn.disabled = false; }
  });
}

/** Range un chuchotement reçu (réponse ou temps réel) dans le cache, en tête. */
function putWhisper(cid, w) {
  const key = keyOf(cid);
  const cur = store.get(key);
  if (!cur) { store.invalidate(key, { exact: true }); return; }
  const items = [w, ...(cur.items || []).filter((x) => x.id !== w.id)].sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
  store.set(key, { ...cur, items });
}
function dropWhisper(cid, id) {
  const key = keyOf(cid);
  const cur = store.get(key);
  if (cur) store.set(key, { ...cur, items: (cur.items || []).filter((x) => x.id !== id) });
}

// Temps réel : le serveur n'envoie l'avis qu'aux participants, avec le chuchotement tel que chacun le lit.
api.events.on((evt) => {
  if (!evt || evt.kind !== 'whisper' || !evt.cid) return;
  const live = typeof evt.seq === 'number' && !evt.replay;
  if (live && evt.item && typeof evt.item === 'object') {
    putWhisper(evt.cid, evt.item);
    const l = lastOf(evt.item);
    const shown = open && open.cid === evt.cid && open.id === evt.item.id;
    if (l && !l.mine && !shown) toast(t('ch.new1', { name: l.name }), { action: { label: t('ch.title'), run: () => openThread(app.ctx(), evt.item.id) } });
  } else if (live && (evt.gone || evt.action === 'deleted')) dropWhisper(evt.cid, evt.id);
  else store.invalidate(keyOf(evt.cid), { exact: true });
});
// fin de la soirée (ou soirée qui change) : la liste se relit
api.events.on((evt) => {
  if (evt?.kind === 'entry' && evt.type === 'session' && evt.cid) store.invalidate(keyOf(evt.cid), { exact: true });
  if (evt?.kind === 'resync' && evt.cid) store.invalidate(keyOf(evt.cid), { exact: true });
});

registerGlobalActions({
  'ch-new': (el, ctx) => openNew(ctx, el.dataset.with ? [el.dataset.with] : []),
  'ch-open': (el, ctx) => openThread(ctx, el.dataset.id),
});
