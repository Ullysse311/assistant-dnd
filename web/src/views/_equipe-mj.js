/* 2.6 (M13) Plusieurs MJ par campagne : morceaux du client autour du MJ d'une sortie (fichier « _ » : non enregistré).
   - ligne « MJ de la sortie » sur la carte d'une expédition (MJ de la campagne ou MJ invité, sa période) ;
   - « Espace MJ » de la sortie (GET /expeditions/:id/gm) : notes de sortie (« MJ de la sortie et tous les MJ » ou
     « moi seul », avec leur auteur), soirée de la sortie, passation (écrite par le MJ de la sortie une fois la sortie
     terminée, lue par les autres MJ, à côté du rapport du chroniqueur) ;
   - désignation (MJ de la campagne seulement) : un autre MJ, soi-même (« Je la mène ») ou un joueur / un invité comme
     MJ invité, du … au … ;
   - bandeau du MJ invité.
   Le serveur vérifie chaque geste (services/gmteam.js) ; un joueur ne voit jamais l'espace MJ d'une sortie. */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { defaultPeriod, handoverOf, leadOf } from '../../../shared/gmteam.js';
import { members, memberName, refreshEntries, entryHref, hasView } from './_mj.js';
import { campaignToday, leadState, myGuestOutings, dayLabel } from './_equipe-mj-logic.js';

export const gmKey = (ctx, id) => ctx.path(`/expeditions/${id}/gm`);
const OPEN = new Set();
const lang = () => (getLang() === 'en' ? 'en' : 'fr');
const day = (d) => dayLabel(d, lang());
export const todayOf = (ctx) => campaignToday(ctx.campaign?.settings);

/** État « MJ de la sortie » d'une expédition pour moi (voir _equipe-mj-logic.js leadState). */
export const stateOf = (ctx, e) => leadState(e, { members: members(ctx), today: todayOf(ctx), userId: ctx.me?.id, role: ctx.role });
/** Ai-je les gestes de MJ sur cette sortie ? MJ de la campagne, ou MJ invité dans sa période. */
export const outingGm = (ctx, e) => ctx.role === 'gm' || stateOf(ctx, e).mine;
/** Je mène cette sortie comme MJ invité (joueur ou invité de la campagne). */
export const guestHere = (ctx, e) => stateOf(ctx, e).guestMine;
/** Ouvre l'espace MJ d'une sortie (après la clôture, pour écrire la passation). */
export const openGmSpace = (id) => OPEN.add(id);

/** Ligne « MJ de la sortie » de la carte (tout lecteur de l'expédition), et l'explication pour celui qui la mène. */
export function leadLineHtml(ctx, e) {
  const st = stateOf(ctx, e);
  const { lead } = st;
  if (!lead) return '';
  const name = memberName(ctx, lead.userId);
  const gmView = ctx.role === 'gm';
  let line = '';
  if (!lead.guest) line = st.active || gmView ? th('gmt.lead', { name }) : '';
  else if (st.active) line = th('gmt.leadGuest', { name, from: day(lead.from || lead.at?.slice(0, 10) || ''), until: day(lead.until) });
  else if (gmView) line = th('gmt.leadGuestOff', { name, from: day(lead.from || ''), until: day(lead.until) });
  if (!line) return '';
  const mine = st.mine ? `<p class="small gt-you">${ctx.icon('key')} ${st.guestMine ? th('gmt.youGuest', { until: day(lead.until) }) : th('gmt.youLead')}</p>` : '';
  return `<p class="small gt-lead${st.active ? '' : ' muted'}" data-key="gtl-${esc(e.id)}">${ctx.icon('mjScreen')} ${line}</p>${mine}`;
}

/** Bandeau du MJ invité (tableau des expéditions) : les sorties qu'il mène aujourd'hui. */
export function guestBannerHtml(ctx, items) {
  const list = myGuestOutings(items, { members: members(ctx), today: todayOf(ctx), userId: ctx.me?.id, role: ctx.role });
  if (!list.length) return '';
  return `<div class="banner gt-banner" data-key="gt-banner" role="status">${ctx.icon('key')}<div class="grow">${list.map((e) => `<p>${th('gmt.bannerGuest', { title: e.title, until: day(leadOf(e.data)?.until) })}</p>`).join('')}</div></div>`;
}

const visPill = (ctx, n) => (n.visibility === 'private'
  ? `<span class="pill line gt-vis">${ctx.icon('lock')}${th('gmt.vis.me')}</span>`
  : `<span class="pill line gt-vis">${ctx.icon('eye')}${th('gmt.vis.gm')}</span>`);

/** Bouton « Espace MJ » et, ouvert, le panneau de la sortie (MJ de la campagne et MJ de la sortie seulement). */
export function gmSpaceHtml(ctx, e) {
  if (!outingGm(ctx, e) || e.deletedAt) return '';
  const open = OPEN.has(e.id);
  const d = e.data || {};
  const flag = d.status === 'done' && !handoverOf(d) && stateOf(ctx, e).mine ? `<span class="pill warn">${th('gmt.handover')}</span>` : '';
  const btn = `<button type="button" class="btn sm${open ? ' on' : ''}" data-a="gt-toggle" data-id="${esc(e.id)}" aria-expanded="${open}"${open ? ` aria-controls="gt-${esc(e.id)}"` : ''}>${ctx.icon('mjScreen')}<span>${th('gmt.space')}</span>${flag}</button>`;
  return `<div class="gt" data-key="gt-${esc(e.id)}">${btn}${open ? panel(ctx, e) : ''}</div>`;
}

function panel(ctx, e) {
  const id = esc(e.id);
  const q = ctx.use(gmKey(ctx, e.id));
  if (q.loading && !q.data) return `<div class="gt-panel" id="gt-${id}"><span class="skel"></span><span class="skel"></span></div>`;
  if (q.error) return `<div class="gt-panel" id="gt-${id}"><p class="banner bad">${esc(q.error.message)}</p></div>`;
  const v = q.data || {};
  const d = e.data || {};
  const st = d.status || 'proposed';
  const icon = ctx.icon;
  // MJ de la sortie (désignation : MJ de la campagne seulement)
  const lead = v.gm;
  const leadTxt = !lead ? th('gmt.nobody') : lead.guest ? th('gmt.guestShort', { name: lead.name || memberName(ctx, lead.userId) }) : th('gmt.leadShort', { name: lead.name || memberName(ctx, lead.userId) });
  const assign = v.canAssign && (st === 'proposed' || st === 'scheduled') ? `<div class="row wrap gt-btns">
      <button type="button" class="btn sm" data-a="gt-assign" data-id="${id}">${icon('users')}<span>${th('gmt.assign')}</span></button>
      ${lead?.userId !== ctx.me?.id ? `<button type="button" class="btn sm ghost" data-a="gt-take" data-id="${id}">${icon('key')}<span>${th('gmt.take')}</span></button>` : ''}</div>` : '';
  const leadSec = `<section class="gt-sec" aria-labelledby="gt-${id}-l"><h4 id="gt-${id}-l">${th('gmt.assign')}</h4><p class="small">${esc(leadTxt)}${lead?.guest && lead.until ? ` · ${th('gmt.untilShort', { until: day(lead.until) })}${lead.inPeriod ? '' : ` <span class="pill warn">${th('gmt.outOfPeriod')}</span>`}` : ''}</p>${assign}</section>`;
  // notes de sortie
  const notes = (v.notes || []).map((n) => `<li class="gt-note" data-key="gtn-${esc(n.id)}">
      <div class="row between"><a class="t" href="${esc(entryHref(ctx, n.id))}">${esc(n.title || t('mj.untitled'))}</a>${visPill(ctx, n)}</div>
      ${n.body ? `<div class="prose small mj-clamp-6">${ctx.md(n.body)}</div>` : ''}
      <span class="small muted">${th('gmt.by', { name: n.ownerName || memberName(ctx, n.ownerId) })} · ${esc(ctx.fmtRel(n.updatedAt || n.createdAt))}</span></li>`).join('');
  const notesSec = `<section class="gt-sec" aria-labelledby="gt-${id}-n"><h4 id="gt-${id}-n">${th('gmt.notes')}</h4>
      ${notes ? `<ul class="gt-notes">${notes}</ul>` : `<p class="small muted">${th('gmt.notesNone')}</p>`}
      ${st !== 'cancelled' ? `<div class="row wrap gt-btns"><button type="button" class="btn sm" data-a="gt-note" data-id="${id}">${icon('plus')}<span>${th('gmt.noteAdd')}</span></button>${hasView('scenes') ? `<a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'scenes', params: { exp: e.id } }))}">${icon('mjChecklist')}<span>${th('scn.expLink')}</span></a>` : ''}</div>` : ''}</section>`;
  // soirée de la sortie
  const s = v.session;
  const live = s && s.status === 'live';
  const sessHref = live ? ctx.href({ cid: ctx.cid, view: 'session' }) : s ? entryHref(ctx, s.id) : '';
  const sessSec = s || st === 'scheduled' ? `<section class="gt-sec" aria-labelledby="gt-${id}-s"><h4 id="gt-${id}-s">${th('gmt.session')}</h4>
      ${s ? `<p class="small">${icon('calendar')} <a href="${esc(sessHref)}">${th(live ? 'gmt.sessionLive' : 'gmt.sessionPlayed', { title: s.title })}</a></p>${live ? `<p class="hint">${th('gmt.sessionHint')}</p><div class="row wrap gt-btns"><a class="btn sm" href="${esc(sessHref)}">${icon('flame')}<span>${th('gmt.sessionGo')}</span></a><button type="button" class="btn sm" data-a="gt-pause" data-id="${esc(s.id)}" data-exp="${id}" data-on="${s.paused ? '0' : '1'}">${icon(s.paused ? 'flame' : 'clock')}<span>${th(s.paused ? 'soir.gm.resume' : 'soir.gm.pause')}</span></button></div>` : ''}` : ''}
      ${st === 'scheduled' && !live ? `<div class="row wrap gt-btns"><button type="button" class="btn sm primary" data-a="gt-session" data-id="${id}">${icon('flame')}<span>${th('gmt.sessionStart')}</span></button></div>` : ''}</section>` : '';
  // passation (une fois la sortie terminée), à côté du rapport du chroniqueur
  const h = v.handover;
  const report = d.reportId ? `<p class="small">${icon('scroll')} <a href="${esc(entryHref(ctx, d.reportId))}">${th('gmt.report')}</a></p>` : '';
  let hand = '';
  if (h) {
    const mineH = h.ownerId === ctx.me?.id;
    const threads = Array.isArray(h.data?.threads) ? h.data.threads.length : 0;
    const secrets = Array.isArray(h.data?.secrets) ? h.data.secrets.length : 0;
    hand = `<p class="small">${icon('feather')} <a href="${esc(entryHref(ctx, h.id))}">${th('gmt.handoverBy', { name: h.ownerName || memberName(ctx, h.ownerId) })}</a>${threads ? ` · ${th('gmt.threadsN', { n: threads })}` : ''}${secrets ? ` · ${th('gmt.secretsN', { n: secrets })}` : ''}</p>
      <div class="row wrap gt-btns"><a class="btn sm" href="${esc(entryHref(ctx, h.id))}">${icon('eye')}<span>${th('gmt.handoverRead')}</span></a>${mineH ? `<button type="button" class="btn sm" data-a="gt-handover" data-id="${id}">${icon('edit')}<span>${th('gmt.handoverEdit')}</span></button>` : ''}</div>`;
  } else if (st === 'done') {
    hand = `<div class="row wrap gt-btns"><button type="button" class="btn sm${v.isLead ? ' primary' : ''}" data-a="gt-handover" data-id="${id}">${icon('feather')}<span>${th('gmt.handoverWrite')}</span></button></div>`;
  } else hand = `<p class="small muted">${th('gmt.handoverNone')}</p>`;
  const handSec = `<section class="gt-sec" aria-labelledby="gt-${id}-h"><h4 id="gt-${id}-h">${th('gmt.handover')}</h4>${hand}${report}</section>`;
  return `<div class="gt-panel" id="gt-${id}">${leadSec}${notesSec}${sessSec}${handSec}</div>`;
}

// ------------------------------------------------------------ gestes
async function refresh(ctx, id, exp) {
  ctx.store.invalidate(gmKey(ctx, id), { exact: true });
  if (exp) ctx.store.invalidate(ctx.path(`/entries/${id}`), { exact: true });
  refreshEntries(ctx);
}

/** Feuille « Qui mène la sortie ? » (MJ de la campagne) : un MJ, personne, ou un joueur / invité du … au …. */
async function assignForm(ctx, e) {
  const today = todayOf(ctx);
  const lead = leadOf(e.data);
  const def = lead?.guest && lead.until && lead.until >= today ? { from: lead.from && lead.from > today ? lead.from : today, until: lead.until } : defaultPeriod(e.data?.date, today);
  const ms = members(ctx);
  const roleOf = (uid) => ms.find((m) => m.id === uid)?.role || null;
  const name = (m) => m.displayName || m.username || '?';
  const options = [['', t('gmt.nobody')], ...ms.filter((m) => m.role === 'gm').map((m) => [m.id, t('gmt.asGm', { name: name(m) })]), ...ms.filter((m) => m.role !== 'gm').map((m) => [m.id, t('gmt.asGuest', { name: name(m) })])];
  const isGuest = (uid) => !!uid && roleOf(uid) !== 'gm';
  const v = await ctx.form({
    title: t('gmt.assignTitle', { title: e.title }),
    intro: `<p class="hint">${th('gmt.assignIntro')}</p>`,
    fields: [
      { id: 'userId', label: t('gmt.who'), type: 'select', options, value: lead?.userId || '', full: true },
      { id: 'from', label: t('gmt.from'), type: 'date', value: def.from, min: today },
      { id: 'until', label: t('gmt.until'), type: 'date', value: def.until, min: today, hint: t('gmt.periodHint') },
    ],
    ok: t('ui.save'),
    validate: (x) => (isGuest(x.userId) && (!x.until || x.until < today) ? t('gmt.err.until') : ''),
    onMount: (s) => {
      const sel = s.el.querySelector('#f-userId');
      const sync = () => { for (const f of ['from', 'until']) { const box = s.el.querySelector(`#f-${f}`)?.closest('.field'); if (box) box.hidden = !isGuest(sel?.value); } };
      sel?.addEventListener('change', sync);
      sync();
    },
  });
  if (!v) return;
  const body = { userId: v.userId || null, ...(isGuest(v.userId) ? { from: v.from || today, until: v.until } : {}) };
  await ctx.api.post(gmKey(ctx, e.id), body, { queue: false, label: 'expedition' });
  await refresh(ctx, e.id, true);
  ctx.toast(v.userId ? t('gmt.assigned', { name: memberName(ctx, v.userId) }) : t('gmt.unassigned'), { type: 'ok' });
}

/** Note de sortie : « MJ de la sortie et tous les MJ » ou « moi seul ». */
async function noteForm(ctx, e) {
  const v = await ctx.form({
    title: t('gmt.noteTitle'), wide: true,
    fields: [
      { id: 'title', label: t('mj.titleField'), maxlength: 200, full: true, autofocus: true },
      { id: 'body', label: t('mj.textField'), type: 'textarea', rows: 6, maxlength: 100000, full: true },
      { id: 'visibility', label: t('gmt.vis.who'), type: 'seg', options: [['gm', t('gmt.vis.outing')], ['private', t('gmt.vis.me')]], value: 'gm', full: true, hint: t('gmt.vis.outingHint') },
    ],
    ok: t('ui.save'),
    validate: (x) => (!x.title && !x.body ? t('gmt.handoverEmpty') : ''),
  });
  if (!v) return;
  await ctx.api.post(ctx.path(`/expeditions/${e.id}/notes`), { title: v.title, body: v.body, visibility: v.visibility === 'private' ? 'private' : 'gm' }, { queue: false, label: 'note' });
  await refresh(ctx, e.id);
  ctx.toast(t('gmt.noteSaved'), { type: 'ok' });
}

/** Passation : ce qui s'est passé côté MJ, fils laissés ouverts, secrets découverts (une ligne chacun). */
async function handoverForm(ctx, e) {
  let cur = null;
  try { cur = (await ctx.api.get(gmKey(ctx, e.id))).handover; } catch { cur = null; }
  const lines = (a) => (Array.isArray(a) ? a.join('\n') : '');
  // le texte libre est ce qui précède les sous-titres (la note reste lisible telle quelle dans le wiki)
  const text = cur ? String(cur.body || '').split(/\n## /)[0].trim() : '';
  return new Promise((res) => {
    const s = sheet({
      title: `${ctx.icon('feather')} ${th('gmt.handoverTitle', { title: e.title })}`, wide: true, cls: 'gt-hand',
      body: `<form class="form" novalidate>
        <p class="hint full">${th('gmt.handoverIntro')}</p>
        <div class="field full"><label for="gt-h-text">${th('gmt.handoverText')}</label><textarea id="gt-h-text" name="text" rows="6" maxlength="20000">${esc(text)}</textarea></div>
        <div class="field full"><label for="gt-h-threads">${th('gmt.handoverThreads')}</label><textarea id="gt-h-threads" name="threads" rows="3" maxlength="6000">${esc(lines(cur?.data?.threads))}</textarea></div>
        <div class="field full"><label for="gt-h-secrets">${th('gmt.handoverSecrets')}</label><textarea id="gt-h-secrets" name="secrets" rows="3" maxlength="6000">${esc(lines(cur?.data?.secrets))}</textarea></div>
        <div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`,
      foot: `<span class="pill line">${ctx.icon('eye')}${th('gmt.vis.gm')}</span><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${th('ui.save')}</span></button>`,
      onClose: (v) => res(v === true),
    });
    const f = s.el.querySelector('form');
    const ok = s.el.querySelector('[data-ok]');
    setTimeout(() => f.querySelector('#gt-h-text')?.focus(), 40);
    const save = async (ev) => {
      ev?.preventDefault();
      const val = (n) => f.querySelector(`[name="${n}"]`).value;
      const body = { text: val('text'), threads: val('threads').split('\n'), secrets: val('secrets').split('\n') };
      if (!body.text.trim() && !body.threads.some((x) => x.trim()) && !body.secrets.some((x) => x.trim())) { f.querySelector('.form-err').textContent = t('gmt.handoverEmpty'); return; }
      ok.disabled = true;
      try {
        await ctx.api.post(ctx.path(`/expeditions/${e.id}/handover`), body, { queue: false, label: 'note' });
        await refresh(ctx, e.id, true);
        s.close(true);
        ctx.toast(t(cur ? 'gmt.handoverUpdated' : 'gmt.handoverSaved'), { type: 'ok' });
      } catch (x) { ok.disabled = false; f.querySelector('.form-err').textContent = x.message; }
    };
    f.addEventListener('submit', save);
    ok.onclick = save;
  });
}

/** Gestes de l'espace MJ, à étaler dans les actions d'une vue ; find(ctx, id) → l'expédition. */
export function gmActions(find) {
  return {
    'gt-toggle': (el, ctx) => { const id = el.dataset.id; if (OPEN.has(id)) OPEN.delete(id); else OPEN.add(id); ctx.set({}); },
    'gt-assign': async (el, ctx) => { const e = find(ctx, el.dataset.id); if (e) await assignForm(ctx, e); },
    'gt-take': async (el, ctx) => {
      const e = find(ctx, el.dataset.id);
      if (!e) return;
      await ctx.api.post(gmKey(ctx, e.id), { userId: ctx.me.id }, { queue: false, label: 'expedition' });
      await refresh(ctx, e.id, true);
      ctx.toast(t('gmt.assigned', { name: memberName(ctx, ctx.me.id) }), { type: 'ok' });
    },
    'gt-note': async (el, ctx) => { const e = find(ctx, el.dataset.id); if (e) await noteForm(ctx, e); },
    'gt-handover': async (el, ctx) => { const e = find(ctx, el.dataset.id); if (e) await handoverForm(ctx, e); },
    'gt-session': async (el, ctx) => {
      const e = find(ctx, el.dataset.id);
      if (!e) return;
      el.disabled = true;
      try {
        await ctx.api.post(ctx.path(`/expeditions/${e.id}/session`), { title: e.title }, { queue: false, label: 'session' });
        await refresh(ctx, e.id, true);
        ctx.store.invalidate(ctx.path('/sessions'));
        ctx.toast(t('gmt.sessionStarted'), { type: 'ok', action: { label: t('nav.session'), run: () => ctx.go(ctx.href({ cid: ctx.cid, view: 'session' })) } });
      } finally { el.disabled = false; }
    },
    'gt-pause': async (el, ctx) => {
      el.disabled = true;
      const on = el.dataset.on !== '0';
      try { await ctx.api.post(ctx.path(`/sessions/${el.dataset.id}/pause`), { on }, { queue: false }); ctx.toast(t(on ? 'soir.gm.pause' : 'soir.gm.resume'), { type: 'ok' }); await refresh(ctx, el.dataset.exp); ctx.store.invalidate(ctx.path('/sessions')); } finally { el.disabled = false; }
    },
  };
}
