/* « Après la session » (4.0, chantier table-joueurs-2) : onglet de la vue Session (#/c/<cid>/session/apres?s=<id>).
   1. on choisit la session (terminée), on colle ses notes, ou on les tape en réécoutant une de ses notes vocales ;
   2. « Repérer les noms » : le serveur relie les noms déjà connus (fiches que je lis) et propose les nouveaux par type,
      sans IA (services/apres-session.js, shared/apres-session.js) ; je coche, corrige le nom ou le type ;
   3. « Créer et compléter le journal » : pages communes créées en lot, résumé (liens compris) ajouté au journal de la
      session ; le texte tapé à côté d'une note vocale rejoint la note (privée).
   Les deux modes (campagne normale et tenue par les joueurs). Rien pour un invité. Fichier « _ » : pas une vue. */
import * as S from './_soiree.js';
import { voiceKey } from './_notes-vocales.js';
import { fmtDuration } from '../../../shared/notesvocales.js';
import { MAX_TEXTE, MAX_NOM, TYPES_NOUVEAUX } from '../../../shared/apres-session.js';

const SESSIONS = (ctx) => ctx.path('/entries?type=session&limit=30&sort=created');
const draft = (sid) => `apres-${sid}`;
/** Lien « Après la session » vers une session (bouton de la fin de session et de « Précédemment… »). */
export function apresLien(ctx, sid, cls = 'btn ghost') {
  if (S.isGuest(ctx) || !sid) return '';
  return `<a class="${cls}" data-key="ap-link" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'session', id: 'apres', params: { s: sid } }))}">${ctx.icon('feather')}<span>${ctx.th('ap.tab')}</span></a>`;
}

/** Session retenue : celle de l'adresse ou choisie, sinon la plus récente qui n'est pas en cours. */
function choisie(ctx, list) {
  const want = ctx.ui.apSid || ctx.route.params.get('s');
  return list.find((x) => x.id === want) || list.find((x) => x.data?.status !== 'live') || list[0] || null;
}
const typeLabel = (ctx, ty) => ctx.th(`wiki.type.${ty}`);

function selectHtml(ctx, list, s) {
  if (list.length < 2) return `<p class="hint" data-key="ap-one">${ctx.esc(s.title)}</p>`;
  return `<div class="field full" data-key="ap-sel"><label for="ap-sid">${ctx.th('ap.session')}</label><select id="ap-sid" data-a="ap-sid">${list.map((x) => `<option value="${ctx.esc(x.id)}"${x.id === s.id ? ' selected' : ''}>${ctx.esc(x.title)}${x.data?.date ? ` · ${ctx.esc(ctx.fmtDate(x.data.date, 'medium'))}` : ''}</option>`).join('')}</select></div>`;
}

function voixHtml(ctx, sid) {
  const { th, esc } = ctx;
  const mine = (ctx.use(voiceKey(ctx, sid)).data?.items || []).filter((n) => n.mine);
  if (!mine.length) return '';
  const cur = ctx.ui.apVoice && mine.some((n) => n.id === ctx.ui.apVoice) ? ctx.ui.apVoice : '';
  const opt = (id, label, extra = '') => `<label class="check" data-key="apv-${esc(id || 'none')}"><input type="radio" name="apVoice" value="${esc(id)}" data-a="ap-voice"${cur === id ? ' checked' : ''}><span>${label}</span></label>${extra}`;
  return `<fieldset class="full ap-voix" data-key="ap-voix"><legend>${th('ap.voice')}</legend>
    ${opt('', th('ap.voiceNone'))}
    ${mine.map((n) => opt(n.id, `${esc(n.title)} · ${esc(fmtDuration(n.durationS))}`, cur === n.id ? `<audio class="vn-audio" controls preload="none" src="${esc(n.url)}" aria-label="${esc(ctx.t('jp.vn.audio', { title: n.title }))}"></audio>` : '')).join('')}
    <p class="hint">${th('ap.voiceHint')}</p></fieldset>`;
}

function notesHtml(ctx, s) {
  const { th, icon } = ctx;
  return `<form class="form" data-form="ap-spot" data-key="ap-f1" novalidate>
    ${voixHtml(ctx, s.id)}
    <div class="field full"><label for="ap-notes">${th('ap.notes')}</label>
      <textarea id="ap-notes" name="notes" rows="10" maxlength="${MAX_TEXTE}" data-keep="1" data-draft="${draft(s.id)}" placeholder="${th('ap.notesPh')}" aria-describedby="ap-notes-h"></textarea>
      <div class="hint" id="ap-notes-h">${th('ap.notesHint')}</div></div>
    <div class="row full end"><button type="submit" class="btn primary lg"${ctx.ui.apBusy ? ' disabled' : ''}>${icon('search')}<span>${th('ap.spot')}</span></button></div>
  </form>`;
}

function connusHtml(ctx, r) {
  const { th, esc, icon } = ctx;
  const rows = r.connus.map((c) => {
    const notes = [typeLabel(ctx, c.type), c.n > 1 ? th('ap.times', { n: c.n }) : '', c.ambigu ? th('ap.ambiguous') : !c.lien ? th('ap.private') : ''].filter(Boolean).join(' · ');
    return `<li data-key="apk-${esc(c.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: c.id }))}"><span class="t">${c.lien ? icon('link') : ''}${esc(c.title)}</span><span class="s">${notes}</span></a></li>`;
  }).join('');
  return `<section class="card" data-key="ap-known" aria-labelledby="ap-known-h"><div class="card-h"><h2 id="ap-known-h">${icon('book')}<span>${th('ap.known', { n: r.connus.length })}</span></h2></div>
    ${r.connus.length ? `<ul class="list ap-connus">${rows}</ul>` : `<p class="muted">${th('ap.knownNone')}</p>`}</section>`;
}

function revueHtml(ctx, s, r) {
  const { th, esc, icon } = ctx;
  const types = r.types?.length ? r.types : TYPES_NOUVEAUX;
  // une ligne par nom : case « Créer la page », puis nom et type (côte à côte sur un écran large : grille .form)
  const items = r.items.map((it, i) => `<li data-key="apn-${i}" class="ap-nouveau"><div class="grow">
      <label class="check"><input type="checkbox" name="on" value="${i}" data-keep="1"${it.on ? ' checked' : ''}><span class="t">${th('ap.keep', { name: it.nom })}</span></label>
      <div class="form">
        <div class="field"><label for="ap-nom-${i}">${th('ap.name')}</label><input id="ap-nom-${i}" name="nom-${i}" maxlength="${MAX_NOM}" value="${esc(it.nom)}" data-keep="1" autocomplete="off"></div>
        <div class="field"><label for="ap-type-${i}">${th('ap.type')}</label><select id="ap-type-${i}" name="type-${i}" data-keep="1">${types.map((ty) => `<option value="${ty}"${ty === it.type ? ' selected' : ''}>${typeLabel(ctx, ty)}</option>`).join('')}</select></div>
      </div>
      ${it.extrait ? `<p class="s small muted">${esc(it.extrait)}</p>` : ''}</div></li>`).join('');
  return `${connusHtml(ctx, r)}
  <form class="card form" data-form="ap-create" data-key="ap-f2" novalidate aria-labelledby="ap-new-h">
    <div class="card-h full"><h2 id="ap-new-h">${icon('plus')}<span>${th('ap.new', { n: r.items.length })}</span></h2></div>
    ${r.items.length ? `<p class="hint full">${th('ap.newHint')}</p><ul class="list full ap-nouveaux">${items}</ul>` : `<p class="muted full">${th('ap.newNone')}</p>`}
    <div class="field full"><label for="ap-resume">${th('ap.summary')}</label>
      <textarea id="ap-resume" name="resume" rows="8" maxlength="${MAX_TEXTE}" data-keep="1" aria-describedby="ap-resume-h">${esc(r.texte)}</textarea>
      <div class="hint" id="ap-resume-h">${th('ap.summaryHint', { title: s.title })}</div></div>
    <div class="row full end"><button type="button" class="btn ghost" data-a="ap-back">${th('ap.back')}</button>
      <button type="submit" class="btn primary lg"${ctx.ui.apBusy ? ' disabled' : ''}>${icon('check')}<span>${th('ap.go')}</span></button></div>
  </form>`;
}

function finHtml(ctx, s, d) {
  const { th, esc, icon } = ctx;
  const lien = (p) => `<li data-key="apd-${esc(p.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: p.id }))}"><span class="t">${esc(p.title)}</span><span class="s">${typeLabel(ctx, p.type)}</span></a></li>`;
  return `<section class="card ap-fin" data-key="ap-done" aria-labelledby="ap-done-h">
    <div class="card-h"><h2 id="ap-done-h">${icon('check')}<span>${th('ap.doneTitle')}</span></h2></div>
    <p role="status">${th(d.journal ? 'ap.done' : 'ap.doneNoJournal', { n: d.crees.length, k: d.lies })}</p>
    ${d.noteVocale ? `<p class="hint">${icon('mic')} ${th('ap.voiceSaved')}</p>` : ''}
    ${d.crees.length ? `<h3>${th('ap.created')}</h3><ul class="list ap-crees">${d.crees.map(lien).join('')}</ul>` : ''}
    ${d.reprises.length ? `<h3>${th('ap.reused')}</h3><ul class="list">${d.reprises.map(lien).join('')}</ul>` : ''}
    <div class="row wrap"><a class="btn primary" href="${esc(ctx.href({ cid: ctx.cid, view: 'wiki', id: s.id }))}">${icon('scroll')}<span>${th('ap.journal')}</span></a>
      <button type="button" class="btn ghost" data-a="ap-again">${icon('feather')}<span>${th('ap.again')}</span></button></div>
  </section>`;
}

/** Contenu de l'onglet « Après la session ». */
export function apresHtml(ctx) {
  const { th, esc, icon } = ctx;
  if (S.isGuest(ctx)) return `<section class="card" data-key="ap-guest"><p class="hint">${th('ap.guest')}</p></section>`;
  const q = ctx.use(SESSIONS(ctx));
  if (q.loading) return `<section class="card" data-key="ap-load">${S.skel(4)}</section>`;
  if (q.error) return `<section class="card" data-key="ap-err">${S.errBox(ctx, q.error)}</section>`;
  const list = q.data?.items || [];
  const s = choisie(ctx, list);
  if (!s) return `<section class="card empty" data-key="ap-none"><p>${th('ap.noSession')}</p><a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'session' }))}">${icon('campfire')}<span>${th('soiree.session.tabNow')}</span></a></section>`;
  const head = `<section class="card" data-key="ap-head"><p class="hint">${th('ap.claude')}</p>${selectHtml(ctx, list, s)}</section>`;
  if (s.data?.status === 'live') {
    return `${head}<div class="banner warn" data-key="ap-live" role="status">${icon('clock')}<div class="grow"><p>${th('ap.live', { title: s.title })}</p>
      <a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'session' }))}">${icon('campfire')}<span>${th('ap.toLive')}</span></a></div></div>`;
  }
  const done = ctx.ui.apDone?.sid === s.id ? ctx.ui.apDone : null;
  if (done) return head + finHtml(ctx, s, done);
  const r = ctx.ui.apRes?.sid === s.id ? ctx.ui.apRes : null;
  return head + (r ? revueHtml(ctx, s, r) : `<section class="card" data-key="ap-notes-c">${notesHtml(ctx, s)}</section>`);
}

const sessionDe = (ctx) => choisie(ctx, ctx.store.get(SESSIONS(ctx))?.items || []);
function oublierBrouillon(ctx, sid) {
  try { localStorage.removeItem(`gdg.draft:${ctx.me?.id}:${ctx.cid || '-'}:${draft(sid)}`); } catch (e) { /* stockage interdit */ }
}

export const APRES_ACTIONS = {
  'ap-sid': (el, ctx) => ctx.set({ apSid: el.value, apRes: null, apDone: null, apVoice: '' }),
  'ap-voice': (el, ctx) => ctx.set({ apVoice: el.value }),
  'ap-back': (el, ctx) => ctx.set({ apRes: null }),
  'ap-again': (el, ctx) => ctx.set({ apDone: null, apRes: null, apVoice: '' }),
};

export const APRES_FORMS = {
  async 'ap-spot'(form, ctx) {
    const s = sessionDe(ctx); if (!s) return;
    const ta = form.querySelector('#ap-notes');
    const texte = String(ta?.value || '');
    if (!texte.trim()) { ctx.toast(ctx.t('ap.empty'), { type: 'warn' }); ta?.focus(); return; }
    const noteVocaleId = ctx.ui.apVoice || undefined;
    ctx.set({ apBusy: true });
    try {
      const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/apres`), { texte, ...(noteVocaleId ? { noteVocaleId } : {}) }, { queue: false });
      ctx.set({ apRes: { sid: s.id, texte, noteVocaleId: noteVocaleId || null, connus: res.connus || [], types: res.types || [], items: (res.nouveaux || []).map((n) => ({ ...n, on: true })) } });
      setTimeout(() => document.getElementById('ap-known-h')?.scrollIntoView({ block: 'start' }), 60);
    } finally { ctx.set({ apBusy: false }); }
  },
  async 'ap-create'(form, ctx) {
    const s = sessionDe(ctx); const r = ctx.ui.apRes;
    if (!s || !r || r.sid !== s.id) return;
    const on = new Set([...form.querySelectorAll('input[name="on"]:checked')].map((x) => Number(x.value)));
    const items = r.items.map((it, i) => ({ i, nom: String(form.querySelector(`[name="nom-${i}"]`)?.value || it.nom).trim(), type: String(form.querySelector(`[name="type-${i}"]`)?.value || it.type), extrait: it.extrait || '' }))
      .filter((it) => on.has(it.i) && it.nom).map(({ i: _i, ...it }) => it);
    const resume = String(form.querySelector('#ap-resume')?.value ?? '');
    if (!items.length && !resume.trim() && !r.noteVocaleId) { ctx.toast(ctx.t('ap.nothing'), { type: 'warn' }); return; }
    if (!(await ctx.confirm(ctx.t('ap.confirm', { n: items.length }), { ok: ctx.t('ap.go') }))) return;
    ctx.set({ apBusy: true });
    try {
      const res = await ctx.api.post(ctx.path(`/sessions/${s.id}/apres/creer`), { texte: r.texte, resume, items, ...(r.noteVocaleId ? { noteVocaleId: r.noteVocaleId } : {}) }, { queue: false });
      oublierBrouillon(ctx, s.id);
      ctx.store.invalidate(ctx.path('/entries'));
      if (r.noteVocaleId) ctx.store.invalidate(voiceKey(ctx, s.id), { exact: true });
      ctx.set({ apRes: null, apDone: { sid: s.id, ...res } });
      ctx.toast(ctx.t(res.journal ? 'ap.done' : 'ap.doneNoJournal', { n: res.crees.length, k: res.lies }), { type: 'ok' });
      ctx.play('ok');
      window.scrollTo(0, 0);
    } finally { ctx.set({ apBusy: false }); }
  },
};
