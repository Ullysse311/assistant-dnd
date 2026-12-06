/* Marches de l'Ouest (2.0, chantier H) : gestes autour des expéditions.
   - clôture : le MJ (ou l'auteur d'une expédition validée) la marque terminée, la relie à la soirée jouée et désigne
     un chroniqueur parmi les inscrits (rotation proposée : celui qui a le moins écrit) ; XP proposée ensuite (MJ) ;
   - rapport d'expédition (vision C3) : le chroniqueur reçoit un brouillon pré-rempli (fil commun, combats, butin,
     cases de carte révélées : seulement ce que le groupe peut lire, filtré par le serveur), le complète et le publie ;
     le brouillon est une note privée du chroniqueur (dans son carnet) jusqu'à la publication ; liens
     expédition ↔ session ↔ rapport ;
   - équité des sorties (vision C6) : dernière sortie, nombre de sorties par personnage, « prioritaire » (affichage).
   Le serveur vérifie chaque geste (routes/marches.js). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { confirmGroupPublish } from '../core/publish.js';
import { gmIds, memberName, refreshEntries } from './_mj.js';
import { equity, proposeChronicler, reportDraft, signupsOf, progressionOf } from './_marches-logic.js';
import { openXpAward } from './_mj-pj.js';
import { outingGm } from './_equipe-mj.js';

const draftsKey = (ctx) => ctx.path('/entries?type=note&owner=me&tag=rapport&limit=50&full=1&withChildren=1');
const COIN_ORDER = ['pp', 'gp', 'ep', 'sp', 'cp'];
const coinsText = (c) => COIN_ORDER.filter((k) => Number(c?.[k]) > 0).map((k) => `${c[k]} ${t('wiki.coin.' + k)}`).join(' ');

// ------------------------------------------------------------ équité des sorties
/** Bloc « Équité des sorties » du tableau des expéditions (affichage seulement). */
export function equityHtml(ctx, expeditions, chars) {
  const rows = equity(expeditions, chars, gmIds(ctx));
  if (!rows.length) return '';
  const pr = rows.filter((r) => r.priority).length;
  return `<details class="card mh-equity" data-key="equity"><summary><b>${ctx.icon('users')} ${ctx.th('marches.eq.title')}</b>${pr ? ` <span class="pill warn">${ctx.th('marches.eq.priorityN', { n: pr })}</span>` : ''}</summary>
    <p class="hint">${ctx.th('marches.eq.hint')}</p>
    <ul class="list mh-eqlist">${rows.map((r) => `<li data-key="eq-${esc(r.characterId)}"><span class="grow"><span class="t">${esc(r.name)}</span> <span class="s">${esc(r.ownerName || memberName(ctx, r.ownerId))}</span><br>
      <span class="s">${r.outings ? `${ctx.th('marches.eq.outings', { n: r.outings })}${r.last ? ` · ${ctx.th('marches.eq.last', { when: ctx.fmtRel(`${r.last}T12:00:00`) })}` : ''}` : ctx.th('marches.eq.never')}</span></span>${r.priority ? `<span class="pill warn">${ctx.th('marches.eq.priority')}</span>` : ''}</li>`).join('')}</ul></details>`;
}

// ------------------------------------------------------------ clôture et chroniqueur
/** Session proposée pour une expédition : celle qui est en cours, sinon celle du même jour, sinon la plus récente. */
function proposedSession(sessions, e) {
  return sessions.find((s) => s.data?.status === 'live') || sessions.find((s) => e.data?.date && s.data?.date === e.data.date) || sessions[0] || null;
}
/** Feuille « Expédition terminée » : soirée jouée, chroniqueur (rotation proposée), XP ensuite (MJ). */
export async function closeExpedition(ctx, e, all = []) {
  const gms = gmIds(ctx);
  let sessions = [];
  try { sessions = (await ctx.api.get(ctx.path('/entries?type=session&limit=20'))).items || []; } catch (err) { sessions = []; }
  sessions.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const sess = e.data?.sessionId ? sessions.find((s) => s.id === e.data.sessionId) : proposedSession(sessions, e);
  const users = [...new Set(signupsOf(e).map((s) => s.userId))].filter((u) => !gms.has(u));
  const proposed = e.data?.chronicler?.userId || proposeChronicler(e, all, gms);
  const chars = ctx.store.get(ctx.path('/characters'))?.items || [];
  const charOf = (u) => chars.find((c) => c.id === signupsOf(e).find((s) => s.userId === u)?.characterId);
  const ms = progressionOf(ctx.campaign?.settings) === 'milestones';
  const v = await ctx.form({
    title: t('marches.exp.closeTitle', { title: e.title }),
    intro: `<p class="hint">${ctx.th('marches.exp.closeIntro')}</p>`,
    fields: [
      { id: 'session', label: t('marches.exp.session'), type: 'select', full: true, value: sess?.id || '', options: [['', t('marches.xp.noSession')], ...sessions.map((s) => [s.id, `${s.title}${s.data?.date ? ` · ${ctx.fmtDate(`${s.data.date}T12:00:00`, 'medium')}` : ''}`])] },
      { id: 'chronicler', label: t('marches.exp.chronicler'), type: 'select', full: true, value: proposed || '', hint: t('marches.exp.chroniclerHint'),
        options: [['', t('marches.exp.noChronicler')], ...users.map((u) => [u, `${memberName(ctx, u)}${charOf(u) ? ` (${charOf(u).name})` : ''}${u === proposed && !e.data?.chronicler ? ` · ${t('marches.exp.proposed')}` : ''}`])] },
      ...(ctx.role === 'gm' ? [{ id: 'xp', label: t(ms ? 'marches.exp.thenMilestone' : 'marches.exp.thenXp'), type: 'checkbox', value: !e.data?.doneAt, full: true }] : []),
    ],
    ok: t(e.data?.status === 'done' ? 'ui.save' : 'marches.exp.close'),
  });
  if (!v) return null;
  const r = await ctx.api.post(ctx.path(`/expeditions/${e.id}/close`), { sessionId: v.session || null, chroniclerId: v.chronicler || null }, { queue: false, label: 'expedition' });
  refreshEntries(ctx);
  ctx.toast(v.chronicler ? t('marches.exp.closedWith', { name: memberName(ctx, v.chronicler) }) : t('marches.exp.closed'), { type: 'ok' });
  if (v.xp) await openXpAward(ctx, { characterIds: signupsOf(e).map((s) => s.characterId).filter(Boolean), reason: e.title, sessionId: v.session || undefined, expeditionId: e.id, title: e.title });
  return r;
}

// ------------------------------------------------------------ rapport d'expédition
/** Brouillon du chroniqueur pour cette expédition (note privée), s'il existe. */
async function myReport(ctx, e) {
  let list = [];
  try { list = (await ctx.api.get(draftsKey(ctx))).items || []; } catch (err) { list = []; }
  return list.find((n) => n.data?.expeditionId === e.id && !n.deletedAt) || null;
}
async function buildDraft(ctx, e) {
  const m = await ctx.api.get(ctx.path(`/expeditions/${e.id}/report-material`));
  return reportDraft(m, {
    t, chroniclerName: ctx.me?.displayName || '', coins: coinsText,
    fmtDate: (d) => ctx.fmtDate(`${d}T12:00:00`, 'long'), fmtTime: (iso) => (iso ? ctx.fmtDate(iso, 'time') : ''),
  });
}
/**
 * Le chroniqueur écrit son rapport : brouillon pré-rempli (créé en note privée la première fois), enregistrer,
 * refaire le brouillon, publier au groupe (puis relié à l'expédition, le groupe est prévenu).
 */
export async function openReport(ctx, e) {
  let note = await myReport(ctx, e);
  if (note && note.visibility === 'group') { ctx.go(ctx.href({ cid: ctx.cid, view: 'wiki', id: note.id })); return note; }
  if (!note) {
    const d = await buildDraft(ctx, e);
    note = await ctx.api.post(ctx.path('/entries'), { type: 'note', title: d.title, body: d.body, visibility: 'private', ...(e.data?.sessionId ? { sessionId: e.data.sessionId } : {}), data: { kind: 'expedition-report', expeditionId: e.id, tags: ['rapport'] } }, { queue: false, label: 'note' });
    ctx.store.invalidate(ctx.path('/entries'));
  }
  let preview = false;
  const body = (title, text) => `<form class="stack mh-report" novalidate data-key="rep">
      <p class="hint">${ctx.th('marches.rep.editHint')}</p>
      <div class="field"><label for="mh-rep-title">${ctx.th('wiki.f.title')}</label><input id="mh-rep-title" name="title" maxlength="300" value="${esc(title)}" autocomplete="off"></div>
      <div class="row between"><label for="mh-rep-body" class="wk-lbl">${ctx.th('marches.rep.body')}</label><button type="button" class="btn ghost sm" data-preview aria-pressed="${preview}">${ctx.icon('eye')}<span>${ctx.th('wiki.edit.preview')}</span></button></div>
      <textarea id="mh-rep-body" name="body" rows="16" maxlength="100000"${preview ? ' hidden' : ''}>${esc(text)}</textarea>
      ${preview ? `<div class="card inner prose mh-rep-prev" aria-live="polite">${ctx.md(text)}</div>` : ''}
      <p class="hint">${ctx.th('wiki.edit.mdHint')}</p><div class="form-err" role="alert"></div></form>`;
  let cur = { title: note.title, body: note.body || '' };
  return new Promise((res) => {
    const s = sheet({
      title: `${ctx.icon('scroll')} ${ctx.th('marches.rep.title')}`, body: body(cur.title, cur.body), wide: true, cls: 'mh-rep',
      foot: `<button type="button" class="btn ghost" data-redo>${ctx.icon('refresh')}<span>${ctx.th('marches.rep.redo')}</span></button><button type="button" class="btn" data-save>${ctx.icon('check')}<span>${ctx.th('marches.rep.saveDraft')}</span></button><button type="button" class="btn primary" data-publish>${ctx.icon('users')}<span>${ctx.th('marches.rep.publish')}</span></button>`,
      onClose: () => res(note),
    });
    const read = () => { const ti = s.el.querySelector('[name="title"]'); const tx = s.el.querySelector('[name="body"]'); if (ti) cur.title = ti.value.trim() || cur.title; if (tx && !tx.hidden) cur.body = tx.value; };
    const err = (m) => { const x = s.el.querySelector('.form-err'); if (x) x.textContent = m; };
    const save = async () => {
      read();
      for (let i = 0; i < 2; i++) {
        try { note = await ctx.api.patch(ctx.path(`/entries/${note.id}`), { title: cur.title, body: cur.body, ifVersion: note.version }, { queue: false, label: 'note' }); return true; } catch (x) {
          if (x.status === 409 && x.current) { note = x.current; continue; }
          err(x.message); return false;
        }
      }
      return false;
    };
    s.el.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-preview')) { read(); preview = !preview; s.setBody(body(cur.title, cur.body)); return; }
      if (b.hasAttribute('data-save')) { b.disabled = true; if (await save()) ctx.toast(t('marches.rep.saved'), { type: 'ok' }); b.disabled = false; return; }
      if (b.hasAttribute('data-redo')) {
        if (!(await ctx.confirm(t('marches.rep.redoQ'), { ok: t('marches.rep.redo') }))) return;
        try { const d = await buildDraft(ctx, e); cur = { title: cur.title || d.title, body: d.body }; preview = false; s.setBody(body(cur.title, cur.body)); } catch (x) { err(x.message); }
        return;
      }
      if (b.hasAttribute('data-publish')) {
        b.disabled = true;
        if (!(await save())) { b.disabled = false; return; }
        if (!(await confirmGroupPublish({ title: cur.title }))) { b.disabled = false; return; }
        try {
          await ctx.api.post(ctx.path(`/entries/${note.id}/visibility`), { visibility: 'group' }, { queue: false, label: 'note' });
          await ctx.api.post(ctx.path(`/expeditions/${e.id}/report`), { reportId: note.id }, { queue: false, label: 'note' });
          refreshEntries(ctx);
          s.close(note);
          ctx.toast(t('marches.rep.published'), { type: 'ok', action: { label: t('marches.rep.read'), run: () => ctx.go(ctx.href({ cid: ctx.cid, view: 'wiki', id: note.id })) } });
          ctx.play?.('ok');
        } catch (x) { b.disabled = false; err(x.message); }
      }
    });
  });
}

/** Lignes et boutons « Marches » d'une carte d'expédition : soirée, chroniqueur, rapport, XP. */
export function expeditionExtras(ctx, e) {
  const d = e.data || {};
  if (d.status !== 'done') return { info: '', buttons: '' };
  const gm = ctx.role === 'gm';
  const outing = outingGm(ctx, e); // 2.6 (M13) : MJ de la campagne ou MJ invité de cette sortie (les XP restent au MJ)
  const mineChron = d.chronicler?.userId === ctx.me?.id;
  const sessions = ctx.store.get(ctx.path('/entries?type=session&limit=300'))?.items || [];
  const sess = d.sessionId ? sessions.find((s) => s.id === d.sessionId) : null;
  const info = [
    d.sessionId ? `<span>${ctx.icon('calendar')} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: d.sessionId }))}">${esc(sess?.title || t('marches.exp.sessionLink'))}</a></span>` : '',
    d.chronicler ? `<span>${ctx.icon('feather')} ${ctx.th('marches.exp.chroniclerIs', { name: memberName(ctx, d.chronicler.userId) })}</span>` : '',
    d.reportId ? `<span>${ctx.icon('scroll')} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: d.reportId }))}">${ctx.th('marches.rep.read')}</a></span>` : d.chronicler ? `<span class="muted">${ctx.th('marches.rep.waiting')}</span>` : '',
    // passation (note « MJ » : le serveur ne la montre qu'aux MJ de la campagne et au MJ invité de la sortie)
    outing && d.handover?.id ? `<span>${ctx.icon('feather')} <a href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: d.handover.id }))}">${ctx.th('gmt.handover')}</a></span>` : '',
  ].filter(Boolean).join('');
  const ids = signupsOf(e).map((s) => s.characterId).filter(Boolean);
  const buttons = [
    mineChron && !d.reportId ? `<button type="button" class="btn sm primary" data-a="mh-exp-report" data-id="${esc(e.id)}">${ctx.icon('feather')}<span>${ctx.th('marches.rep.write')}</span></button>` : '',
    outing || e.mine ? `<button type="button" class="btn sm" data-a="mh-exp-close" data-id="${esc(e.id)}">${ctx.icon('feather')}<span>${ctx.th(d.chronicler ? 'marches.exp.changeChronicler' : 'marches.exp.pickChronicler')}</span></button>` : '',
    gm && ids.length ? `<button type="button" class="btn sm" data-a="mh-xp-award" data-ids="${esc(ids.join(','))}" data-reason="${esc(e.title)}" data-expedition="${esc(e.id)}"${d.sessionId ? ` data-session="${esc(d.sessionId)}"` : ''}>${ctx.icon('star')}<span>${ctx.th(progressionOf(ctx.campaign?.settings) === 'milestones' ? 'marches.ms.short' : 'marches.xp.short')}</span></button>` : '',
  ].filter(Boolean).join('');
  return { info: info ? `<div class="mj-exp-meta small mh-exp-done">${info}</div>` : '', buttons };
}
