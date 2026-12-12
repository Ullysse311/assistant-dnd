/* Calendrier et disponibilités (remplace le sondage du mercredi) : le MJ ou un joueur propose des créneaux (entrée
   calendar), chacun répond oui / peut-être / non d'un seul geste (fusion des réponses si deux personnes répondent en
   même temps), tableau récapitulatif, choix du créneau → session planifiée (entrée session, status planned, date et
   heure), annonce Slack après confirmation montrant le texte exact, lien d'agenda (ICS). */
import { isGm, canCreate, head, skel, errBox, emptyBox, byline, activeMembers, memberName, patchData, refreshEntries, confirmPublish, slackConfirm, slackConfigured, slackReady, icsLink, fmtSlot, todayIso, visPill } from './_mj.js';
import { esc } from '../core/util.js';
import { sheet } from '../core/dom.js';

const listKey = (ctx) => ctx.path('/entries?type=calendar&limit=50&full=1');
const ANS = ['yes', 'maybe', 'no'];
const ANS_ICON = { yes: 'check', maybe: 'question', no: 'x' };
const answersOf = (e) => (e.data?.answers && typeof e.data.answers === 'object' ? e.data.answers : {});
export const slotsOf = (e) => (Array.isArray(e.data?.slots) ? e.data.slots : []);
/** Décompte d'un créneau. */
export function tally(e, i) {
  const out = { yes: 0, maybe: 0, no: 0, who: { yes: [], maybe: [], no: [] } };
  for (const [uid, a] of Object.entries(answersOf(e))) { const v = a?.[i]; if (ANS.includes(v)) { out[v]++; out.who[v].push(uid); } }
  return out;
}
/** Meilleur créneau : le plus de « oui », puis de « peut-être », puis le moins de « non ». */
export function bestSlot(e) {
  let best = -1, score = -1;
  slotsOf(e).forEach((s, i) => { const t = tally(e, i); const sc = t.yes * 100 + t.maybe * 10 - t.no; if (t.yes + t.maybe > 0 && sc > score) { score = sc; best = i; } });
  return best;
}
export async function answer(ctx, e, i, v) {
  const me = ctx.me.id;
  await patchData(ctx, e, (d) => { d.answers = { ...(d.answers || {}) }; d.answers[me] = { ...(d.answers[me] || {}), [i]: v }; return d; }, { label: 'note' });
}

function myAnswerSeg(ctx, e, i) {
  const mine = answersOf(e)[ctx.me?.id]?.[i];
  const slot = slotsOf(e)[i];
  return `<div class="mj-ans" role="group" aria-label="${ctx.th('mj.dispo.myAnswer', { when: fmtSlot(ctx, slot?.date, slot?.time) })}">${ANS.map((v) => `<button type="button" class="btn sm mj-ans-${v}${mine === v ? ' on' : ''}" aria-pressed="${mine === v}" data-a="dispo-ans" data-id="${esc(e.id)}" data-i="${i}" data-v="${v}">${ctx.icon(ANS_ICON[v])}<span>${ctx.th('mj.dispo.ans.' + v)}</span></button>`).join('')}</div>`;
}

function poll(ctx, e) {
  const { th, icon } = ctx;
  const slots = slotsOf(e);
  const chosen = Number.isInteger(e.data?.chosen) ? e.data.chosen : null;
  const best = bestSlot(e);
  const canChoose = (isGm(ctx) || e.mine) && chosen == null && e.visibility === 'group';
  const people = activeMembers(ctx);
  const can = canCreate(ctx) && chosen == null;
  const rows = slots.map((s, i) => {
    const t = tally(e, i);
    const past = s.date && s.date < todayIso();
    return `<li class="mj-slot${i === best && chosen == null ? ' best' : ''}${i === chosen ? ' chosen' : ''}${past ? ' past' : ''}" data-key="s-${i}">
      <div class="mj-slot-h"><b>${esc(fmtSlot(ctx, s.date, s.time))}</b>${i === chosen ? `<span class="pill ok">${icon('check')}${th('mj.dispo.chosen')}</span>` : i === best && chosen == null ? `<span class="pill brand">${icon('star')}${th('mj.dispo.best')}</span>` : ''}</div>
      <div class="small mj-tally">${ANS.map((v) => `<span class="mj-t-${v}" title="${esc(t.who[v].map((u) => memberName(ctx, u)).join(', '))}">${icon(ANS_ICON[v])} ${t[v]}</span>`).join('')}<span class="muted">${esc(t.who.yes.map((u) => memberName(ctx, u)).join(', '))}</span></div>
      ${can ? myAnswerSeg(ctx, e, i) : ''}
      ${canChoose ? `<button type="button" class="btn sm ghost" data-a="dispo-choose" data-id="${esc(e.id)}" data-i="${i}">${icon('calendar')}<span>${th('mj.dispo.choose')}</span></button>` : ''}
    </li>`;
  }).join('');
  const table = `<div class="mj-scroll"><table class="mj-table"><caption class="sr">${th('mj.dispo.recap')}</caption><thead><tr><th scope="col">${th('mj.dispo.who')}</th>${slots.map((s, i) => `<th scope="col"${i === best ? ' class="best"' : ''}>${esc(fmtSlot(ctx, s.date, s.time))}</th>`).join('')}</tr></thead>
    <tbody>${people.map((m) => `<tr><th scope="row">${esc(m.displayName || m.username)}</th>${slots.map((s, i) => { const v = answersOf(e)[m.id]?.[i]; return `<td class="mj-c-${v || 'none'}">${v ? `${icon(ANS_ICON[v])}<span class="sr">${th('mj.dispo.ans.' + v)}</span>` : `<span aria-label="${th('mj.dispo.noAnswer')}">·</span>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  return `<article class="card mj-poll" data-key="p-${esc(e.id)}" aria-labelledby="pt-${esc(e.id)}">
    <div class="row between"><h3 id="pt-${esc(e.id)}">${icon('calendar')} ${esc(e.title)}</h3><span class="row">${e.visibility !== 'group' ? visPill(ctx, e) : ''}${e.mine ? `<button type="button" class="iconbtn sm" data-a="dispo-del" data-id="${esc(e.id)}" aria-label="${th('mj.dispo.delete', { title: e.title })}">${icon('trash')}</button>` : ''}</span></div>
    ${e.body ? `<p class="small">${esc(e.body)}</p>` : ''}${byline(ctx, e)}
    ${e.mine && e.visibility !== 'group' ? `<p><button type="button" class="btn sm primary" data-a="dispo-publish" data-id="${esc(e.id)}">${icon('users')}<span>${th('mj.publish.ok')}</span></button></p>` : ''}
    <ol class="mj-slots">${rows}</ol>
    <details class="mj-recap"${ctx.ui.recap ? ' open' : ''}><summary>${th('mj.dispo.recap')}</summary>${table}</details>
    ${chosen != null ? `<div class="row">${icsLink(ctx)}${(isGm(ctx) || e.mine) && slackConfigured(ctx) ? `<button type="button" class="btn sm" data-a="dispo-slack" data-id="${esc(e.id)}">${icon('send')}<span>${th('mj.slack.announce')}</span></button>` : ''}</div>` : ''}
  </article>`;
}

function nextDay(dow, from = new Date()) { const d = new Date(from); d.setDate(d.getDate() + ((7 + dow - d.getDay()) % 7 || 7)); return d.toISOString().slice(0, 10); }

/** Feuille « Proposer des créneaux » : lignes date + heure ajoutables. */
function proposeSheet(ctx) {
  const rows = [{ date: nextDay(5), time: '20:00' }, { date: nextDay(6), time: '14:00' }, { date: nextDay(0), time: '14:00' }];
  const defVis = ctx.prefs.defaultVisibility === 'group' ? 'group' : 'private';
  const rowHtml = (r, i) => `<li class="row nowrap" data-key="r-${i}"><label class="sr" for="sl-d-${i}">${ctx.th('mj.dispo.date', { n: i + 1 })}</label><input id="sl-d-${i}" type="date" data-r="${i}" data-f="date" value="${esc(r.date)}"><label class="sr" for="sl-t-${i}">${ctx.th('mj.dispo.time', { n: i + 1 })}</label><input id="sl-t-${i}" type="time" data-r="${i}" data-f="time" value="${esc(r.time)}"><button type="button" class="iconbtn sm" data-rm="${i}" aria-label="${ctx.th('mj.dispo.removeSlot', { n: i + 1 })}"${rows.length < 2 ? ' disabled' : ''}>${ctx.icon('x')}</button></li>`;
  const body = () => `<form class="stack" novalidate>
    <div class="field"><label for="dp-title">${ctx.th('mj.titleField')} <span class="req" aria-hidden="true">*</span></label><input id="dp-title" name="title" maxlength="160" value="${esc(ctx.t('mj.dispo.defaultTitle'))}" data-keep="1" required></div>
    <fieldset class="field"><legend>${ctx.th('mj.dispo.slots')}</legend><ol class="mj-slot-edit">${rows.map(rowHtml).join('')}</ol><button type="button" class="btn sm" data-addrow>${ctx.icon('plus')}<span>${ctx.th('mj.dispo.addSlot')}</span></button></fieldset>
    <div class="field"><label for="dp-note">${ctx.th('mj.dispo.note')}</label><input id="dp-note" name="note" maxlength="300" data-keep="1"></div>
    <fieldset class="field"><legend>${ctx.th('mj.visibility')}</legend><div class="seg"><label><input type="radio" name="vis" value="private"${defVis === 'private' ? ' checked' : ''}><span>${ctx.icon('lock')}${ctx.th('mj.exp.draft')}</span></label><label><input type="radio" name="vis" value="group"${defVis === 'group' ? ' checked' : ''}><span>${ctx.icon('users')}${ctx.th('vis.group')}</span></label></div></fieldset>
    <div class="form-err" role="alert"></div></form>`;
  const s = sheet({ title: `${ctx.icon('calendar')} ${ctx.th('mj.dispo.propose')}`, body: body(), wide: true, foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('mj.dispo.proposeOk')}</span></button>` });
  setTimeout(() => s.el.querySelector('#dp-title')?.select(), 40);
  s.el.addEventListener('input', (ev) => { const r = ev.target.dataset?.r; if (r != null) rows[Number(r)][ev.target.dataset.f] = ev.target.value; });
  s.el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-addrow') && rows.length < 12) { const last = rows[rows.length - 1]; const d = new Date(`${last?.date || todayIso()}T12:00:00`); d.setDate(d.getDate() + 1); rows.push({ date: d.toISOString().slice(0, 10), time: last?.time || '20:00' }); s.setBody(body()); s.el.querySelector(`#sl-d-${rows.length - 1}`)?.focus(); }
    else if (b.dataset.rm != null && rows.length > 1) { rows.splice(Number(b.dataset.rm), 1); s.setBody(body()); }
  });
  s.el.querySelector('[data-ok]').onclick = async (ev) => {
    const btn = ev.currentTarget;
    const title = s.el.querySelector('#dp-title').value.trim();
    const err = (m) => { s.el.querySelector('.form-err').textContent = m; };
    const slots = rows.filter((r) => r.date).map((r) => ({ date: r.date, time: r.time || '' }));
    if (!title) { err(ctx.t('ui.required', { label: ctx.t('mj.titleField') })); return; }
    if (!slots.length) { err(ctx.t('mj.dispo.needSlot')); return; }
    const visibility = s.el.querySelector('input[name="vis"]:checked')?.value === 'group' ? 'group' : 'private';
    if (visibility === 'group' && !(await confirmPublish(ctx, ctx.t('mj.dispo.publishConfirm')))) return;
    btn.disabled = true;
    try {
      await ctx.api.post(ctx.path('/entries'), { type: 'calendar', title, body: s.el.querySelector('#dp-note').value.trim(), visibility, collab: true, data: { slots, answers: {}, chosen: null } }, { label: 'note' });
      refreshEntries(ctx);
      s.close(true);
      ctx.toast(ctx.t('mj.dispo.proposed'), { type: 'ok' });
    } catch (x) { btn.disabled = false; err(x.message); }
  };
}

function slackText(ctx, e, sessionTitle) {
  const i = e.data?.chosen;
  const slot = slotsOf(e)[i] || {};
  const t = tally(e, i);
  return [ctx.t('mj.dispo.slack.head', { title: sessionTitle || e.title }), ctx.t('mj.dispo.slack.when', { when: fmtSlot(ctx, slot.date, slot.time) }),
    t.yes ? ctx.t('mj.dispo.slack.who', { who: t.who.yes.map((u) => memberName(ctx, u)).join(', ') }) : '', ctx.t('mj.dispo.slack.foot')].filter(Boolean).join('\n');
}
const findPoll = (ctx, id) => (ctx.store.get(listKey(ctx))?.items || []).find((x) => x.id === id);

export const lazy = { id: 'dispos', title: 'nav.dispos', icon: 'calendar', nav: true, order: 33 };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    const tools = `${canCreate(ctx) ? `<button type="button" class="btn primary" data-a="dispo-new">${icon('plus')}<span>${th('mj.dispo.propose')}</span></button>` : ''}${icsLink(ctx, 'btn ghost onbg')}`;
    if (q.loading) return `${head(ctx, 'nav.dispos', 'mj.dispo.intro', tools)}${skel(3)}`;
    if (q.error) return `${head(ctx, 'nav.dispos', 'mj.dispo.intro', tools)}${errBox(ctx, q.error)}`;
    const items = q.data?.items || [];
    const open = items.filter((e) => !Number.isInteger(e.data?.chosen));
    const closed = items.filter((e) => Number.isInteger(e.data?.chosen));
    return `${head(ctx, 'nav.dispos', 'mj.dispo.intro', tools)}
      ${open.length ? `<div class="stack" data-key="open">${open.map((e) => poll(ctx, e)).join('')}</div>` : emptyBox(ctx, 'mj.dispo.empty', canCreate(ctx) ? `<button type="button" class="btn primary" data-a="dispo-new">${icon('plus')}<span>${th('mj.dispo.propose')}</span></button>` : '')}
      ${closed.length ? `<details class="card mj-archive" data-key="closed"${ctx.ui.showClosed ? ' open' : ''}><summary><b>${th('mj.dispo.closed', { n: closed.length })}</b></summary><div class="stack tight">${closed.map((e) => poll(ctx, e)).join('')}</div></details>` : ''}`;
  },
  actions: {
    'dispo-new': (el, ctx) => proposeSheet(ctx),
    'dispo-ans': async (el, ctx) => {
      const e = findPoll(ctx, el.dataset.id);
      if (!e) return;
      // retour immédiat : le bouton s'allume tout de suite, le serveur suit
      el.closest('.mj-ans')?.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', String(b === el)); });
      await answer(ctx, e, Number(el.dataset.i), el.dataset.v);
      ctx.play('tap');
    },
    'dispo-publish': async (el, ctx) => {
      const e = findPoll(ctx, el.dataset.id);
      if (!e || !(await confirmPublish(ctx, ctx.t('mj.dispo.publishConfirm')))) return;
      await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'group', collab: true }, { queue: false });
      refreshEntries(ctx);
    },
    'dispo-choose': async (el, ctx) => {
      const e = findPoll(ctx, el.dataset.id);
      if (!e) return;
      const i = Number(el.dataset.i);
      const slot = slotsOf(e)[i];
      const v = await ctx.form({
        title: ctx.t('mj.dispo.chooseTitle', { when: fmtSlot(ctx, slot.date, slot.time) }),
        intro: `<p>${ctx.th('mj.dispo.chooseIntro')}</p>`,
        fields: [{ id: 'title', label: ctx.t('mj.dispo.sessionTitle'), value: e.title, required: true, maxlength: 160 }],
        ok: ctx.t('mj.dispo.chooseOk'),
      });
      if (!v) return;
      const ses = await ctx.api.post(ctx.path('/entries'), { type: 'session', title: v.title, visibility: 'group', data: { status: 'planned', date: slot.date, time: slot.time || null, fromPoll: e.id, present: tally(e, i).who.yes } }, { queue: false, label: 'note' });
      await patchData(ctx, e, (d) => ({ ...d, chosen: i, sessionId: ses.id }), { label: 'note' });
      ctx.toast(ctx.t('mj.dispo.planned', { when: fmtSlot(ctx, slot.date, slot.time) }), { type: 'ok' });
      ctx.set({ showClosed: true });
      const fresh = await ctx.api.get(ctx.path(`/entries/${e.id}`));
      if (await slackReady(ctx) && await ctx.confirm(ctx.t('mj.dispo.announceQ'), { title: ctx.t('mj.slack.announce'), ok: ctx.t('mj.exp.announceYes'), cancel: ctx.t('mj.later') })) await slackConfirm(ctx, slackText(ctx, fresh, v.title));
    },
    'dispo-slack': async (el, ctx) => { const e = findPoll(ctx, el.dataset.id); if (e) await slackConfirm(ctx, slackText(ctx, e)); },
    'dispo-del': async (el, ctx) => {
      const e = findPoll(ctx, el.dataset.id);
      if (!e || !(await ctx.confirm(ctx.t('mj.dispo.deleteQ', { title: e.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${e.id}`), { queue: false });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      ctx.pushUndo(ctx.t('mj.dispo.deleted'), restore);
      ctx.toast(ctx.t('mj.dispo.deleted'), { action: { label: ctx.t('mj.undo'), run: restore } });
    },
  },
};
