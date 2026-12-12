/* Tableau des expéditions (West Marches) : un joueur propose (but, lieu, date souhaitée, places), les autres
   s'inscrivent avec leur personnage (data.signups, fusion sur conflit), le MJ valide une date (gmApproved,
   status scheduled), puis terminée ou annulée. Annonce Slack après confirmation montrant le texte exact ; ajout à
   l'agenda (export ICS). Une proposition est publiée au groupe (sinon le MJ ne la voit pas), après la confirmation
   de première publication ; celui qui propose y est inscrit d'office. Un brouillon privé reste possible. */
import { isGm, canCreate, head, skel, errBox, emptyBox, byline, memberName, patchData, refreshEntries, slackConfirm, slackConfigured, slackReady, icsLink, fmtSlot, todayIso, datalist, findByTitle, entryHref, visPill } from './_mj.js';
import { esc } from '../core/util.js';
import { confirmFirstGroup } from './_espace.js';
import { mdEntry } from './_shared.js';
// 2.0 (chantier H) : clôture avec chroniqueur, rapport d'expédition, équité des sorties, XP aux participants
import { closeExpedition, openReport, expeditionExtras, equityHtml } from './_marches.js';
import { equity, priorityIds } from './_marches-logic.js';
import { gmIds } from './_mj.js';
import { packingHtml, packingActions } from './_preparer.js';
import { expFollowersHtml } from './_suivants.js'; // 2.9 (M12) : suivants et mercenaires de la sortie
import { fmtSpan } from './_temps-logic.js';
import { moduleOn } from '../core/modules.js';
// 2.6 (M13) : MJ de la sortie (MJ de la campagne ou MJ invité le temps d'une sortie), espace MJ, filtre « mes sorties »
import { leadLineHtml, gmSpaceHtml, gmActions, guestBannerHtml, outingGm, guestHere, openGmSpace } from './_equipe-mj.js';
import { outingFilter } from './_equipe-mj-logic.js';

const listKey = (ctx) => ctx.path('/entries?type=expedition&limit=100&full=1');
const placesKey = (ctx) => ctx.path('/entries?type=place&limit=300&sort=title');
const STATUS = ['proposed', 'scheduled', 'done', 'cancelled'];
const myChars = (ctx) => (ctx.use(ctx.path('/characters')).data?.items || []).filter((c) => c.mine && c.status === 'active');
export const signupsOf = (e) => (Array.isArray(e.data?.signups) ? e.data.signups : []);
export const isSigned = (ctx, e) => signupsOf(e).some((s) => s.userId === ctx.me?.id);
export const isFull = (e) => Number(e.data?.max) > 0 && signupsOf(e).length >= Number(e.data.max);

/** Texte Slack (dans la langue de l'interface de celui qui l'envoie ; modifiable avant l'envoi). */
export function slackText(ctx, e, chars) {
  const d = e.data || {};
  const who = signupsOf(e).map((s) => `${chars.find((c) => c.id === s.characterId)?.name || '?'} (${memberName(ctx, s.userId)})`).join(', ');
  return [
    ctx.t('mj.exp.slack.head', { title: e.title }),
    d.date ? ctx.t('mj.exp.slack.when', { when: fmtSlot(ctx, d.date, d.time) }) : '',
    d.place ? ctx.t('mj.exp.slack.where', { place: d.place }) : '',
    d.goal ? ctx.t('mj.exp.slack.goal', { goal: d.goal }) : '',
    ctx.t('mj.exp.slack.party', { n: signupsOf(e).length, max: d.max || '∞', who: who || '—' }),
    ctx.t('mj.exp.slack.foot'),
  ].filter(Boolean).join('\n');
}

/** Inscription en un geste (choix du personnage s'il y en a plusieurs). Partagé avec le module. */
export async function signUp(ctx, e) {
  const chars = (ctx.store.get(ctx.path('/characters'))?.items || []).filter((c) => c.mine && c.status === 'active');
  if (!chars.length) { ctx.toast(ctx.t('mj.exp.noChar'), { type: 'warn' }); return; }
  let characterId = ctx.character?.id && chars.some((c) => c.id === ctx.character.id) ? ctx.character.id : chars[0].id;
  if (chars.length > 1) {
    const v = await ctx.form({ title: ctx.t('mj.exp.signupTitle', { title: e.title }), fields: [{ id: 'characterId', label: ctx.t('mj.exp.withChar'), type: 'select', options: chars.map((c) => [c.id, c.name]), value: characterId }], ok: ctx.t('mj.exp.signup') });
    if (!v) return;
    characterId = v.characterId;
  }
  const me = ctx.me.id;
  await patchData(ctx, e, (d) => {
    const list = Array.isArray(d.signups) ? d.signups.filter((s) => s.userId !== me) : [];
    if (Number(d.max) > 0 && list.length >= Number(d.max)) throw new Error(ctx.t('mj.exp.fullErr'));
    list.push({ userId: me, characterId, at: new Date().toISOString() });
    d.signups = list;
    return d;
  }, { label: 'note' });
  ctx.toast(ctx.t('mj.exp.signedUp', { title: e.title }), { type: 'ok' });
  ctx.play('ok');
}
export async function signOff(ctx, e) {
  const me = ctx.me.id;
  await patchData(ctx, e, (d) => { d.signups = (d.signups || []).filter((s) => s.userId !== me); return d; }, { label: 'note' });
  ctx.toast(ctx.t('mj.exp.signedOff'));
}

function card(ctx, e, chars, places, prio = new Set()) {
  const { th, icon } = ctx;
  const d = e.data || {};
  const st = STATUS.includes(d.status) ? d.status : 'proposed';
  const signed = isSigned(ctx, e);
  const full = isFull(e);
  // gm : gestes de MJ sur CETTE sortie (MJ de la campagne, ou MJ invité dans sa période ; 2.6, M13) ; le MJ invité
  // ne s'y inscrit pas comme joueur. Les XP et la réouverture d'une sortie annulée restent aux MJ de la campagne.
  const gm = outingGm(ctx, e);
  const owner = e.mine;
  const place = d.placeId ? places.find((p) => p.id === d.placeId) : null;
  const playing = canCreate(ctx) && !isGm(ctx) && !guestHere(ctx, e) && e.visibility === 'group' && (st === 'proposed' || st === 'scheduled');
  const signups = signupsOf(e);
  const extra = expeditionExtras(ctx, e);
  const open = st === 'proposed' || st === 'scheduled';
  return `<article class="card mj-exp mj-exp-${st}" data-key="x-${esc(e.id)}" aria-labelledby="xt-${esc(e.id)}">
    <div class="row between"><h3 id="xt-${esc(e.id)}">${icon('mjCompass')} ${esc(e.title)}</h3><span class="row">${e.visibility !== 'group' ? visPill(ctx, e) : ''}<span class="pill ${st === 'scheduled' ? 'ok' : st === 'cancelled' ? 'bad' : st === 'done' ? '' : 'line'}">${th('mj.exp.status.' + st)}</span></span></div>
    ${d.goal ? `<p><b>${th('mj.exp.goal')}</b> ${esc(d.goal)}</p>` : ''}
    ${leadLineHtml(ctx, e)}
    <div class="mj-exp-meta small">${d.place ? `<span>${icon('pin')} ${place ? `<a href="${esc(entryHref(ctx, place.id))}">${esc(d.place)}</a>` : esc(d.place)}</span>` : ''}
      ${d.date ? `<span>${icon('calendar')} ${esc(fmtSlot(ctx, d.date, d.time))}${d.gmApproved ? ` <b class="ok">${th('mj.exp.confirmed')}</b>` : ` <span class="muted">${th('mj.exp.wished')}</span>`}</span>` : ''}
      <span>${icon('users')} ${th('mj.exp.places', { n: signups.length, max: d.max || '∞' })}</span></div>
    ${e.body ? `<div class="prose small">${mdEntry(ctx, e)}</div>` : ''}
    ${signups.length ? `<ul class="chips mj-signups" aria-label="${th('mj.exp.party')}">${signups.map((s) => `<li class="pill${s.userId === ctx.me?.id ? ' brand' : ''}">${esc(chars.find((c) => c.id === s.characterId)?.name || '?')} <span class="small">· ${esc(memberName(ctx, s.userId))}</span>${open && prio.has(s.characterId) ? ` <span class="mh-prio" title="${th('marches.eq.priorityHint')}">${th('marches.eq.priority')}</span>` : ''}</li>`).join('')}</ul>` : `<p class="small muted">${th('mj.exp.noSignups')}</p>`}
    ${extra.info}
    ${expFollowersHtml(ctx, e, { lead: gm })}
    ${d.route?.mapId ? `<p class="small mj-exp-route" data-key="xr-${esc(e.id)}">${icon('mjRoute')} ${th(d.route.end ? 'rg.expRouteDone' : 'rg.expRoute', { n: d.route.n, time: fmtSpan(d.route.min, ctx.lang === 'en' ? 'en' : 'fr') })} · <a href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: d.route.mapId }))}">${th('rg.seeMap')}</a></p>` : ''}
    ${st === 'scheduled' && e.visibility === 'group' ? packingHtml(ctx, e) : ''}
    ${gmSpaceHtml(ctx, e)}
    ${e.visibility === 'group' ? byline(ctx, e) : `<span class="small muted mj-by">${ctx.icon('lock')} ${ctx.th(e.visibility === 'gm' ? 'liens.exp.toGm' : 'liens.exp.draft')}</span>`}
    <div class="row end">
      ${playing ? (signed ? `<button type="button" class="btn sm ghost" data-a="exp-off" data-id="${esc(e.id)}">${icon('x')}<span>${th('mj.exp.signoff')}</span></button>` : `<button type="button" class="btn sm primary" data-a="exp-on" data-id="${esc(e.id)}"${full ? ' disabled' : ''}>${icon('mjHand')}<span>${th(full ? 'mj.exp.full' : 'mj.exp.signup')}</span></button>`) : ''}
      ${owner && e.visibility !== 'group' ? `<button type="button" class="btn sm" data-a="exp-publish" data-id="${esc(e.id)}">${icon('users')}<span>${th('mj.publish.ok')}</span></button>` : ''}
      ${gm && st === 'proposed' && e.visibility === 'group' ? `<button type="button" class="btn sm primary" data-a="exp-approve" data-id="${esc(e.id)}">${icon('check')}<span>${th('mj.exp.approve')}</span></button>` : ''}
      ${st === 'scheduled' ? icsLink(ctx) : ''}
      ${(gm || owner) && st === 'scheduled' ? `${slackConfigured(ctx) ? `<button type="button" class="btn sm" data-a="exp-slack" data-id="${esc(e.id)}">${icon('send')}<span>${th('mj.slack.announce')}</span></button>` : ''}<button type="button" class="btn sm" data-a="exp-done" data-id="${esc(e.id)}">${icon('check')}<span>${th('mj.exp.markDone')}</span></button>` : ''}
      ${(gm || owner) && (st === 'proposed' || st === 'scheduled') ? `<button type="button" class="btn sm ghost danger" data-a="exp-cancel" data-id="${esc(e.id)}">${th('mj.exp.cancel')}</button>` : ''}
      ${extra.buttons}
      ${(st === 'done' ? gm : isGm(ctx) && st === 'cancelled') ? `<button type="button" class="btn sm ghost" data-a="exp-reopen" data-id="${esc(e.id)}">${icon('undo')}<span>${th('mj.exp.reopen')}</span></button>` : ''}
    </div></article>`;
}

async function proposeForm(ctx) {
  const places = ctx.store.get(placesKey(ctx))?.items || [];
  const chars = (ctx.store.get(ctx.path('/characters'))?.items || []).filter((c) => c.mine && c.status === 'active');
  const v = await ctx.form({
    title: ctx.t('mj.exp.propose'), wide: true,
    intro: `<p class="hint">${ctx.th('mj.exp.proposeIntro')}</p>${datalist(ctx, 'exp-places', places)}`,
    fields: [
      { id: 'title', label: ctx.t('mj.exp.titleLabel'), required: true, maxlength: 160, autofocus: true, full: true, placeholder: ctx.t('mj.exp.titlePh') },
      { id: 'goal', label: ctx.t('mj.exp.goalLabel'), maxlength: 300, full: true, placeholder: ctx.t('mj.exp.goalPh') },
      { id: 'place', label: ctx.t('mj.exp.placeLabel'), maxlength: 160, placeholder: ctx.t('mj.exp.placePh') },
      { id: 'date', label: ctx.t('mj.exp.dateLabel'), type: 'date' },
      { id: 'time', label: ctx.t('mj.exp.timeLabel'), type: 'time', value: '20:00' },
      { id: 'max', label: ctx.t('mj.exp.maxLabel'), type: 'number', min: 1, max: 12, value: 5 },
      { id: 'body', label: ctx.t('mj.exp.details'), type: 'textarea', rows: 3, full: true, maxlength: 4000 },
      { id: 'visibility', label: ctx.t('mj.visibility'), type: 'seg', options: [['group', ctx.t('liens.exp.visGroup')], ['private', ctx.t('mj.exp.draft')]], value: 'group', full: true, hint: ctx.t('liens.exp.visHint') },
      ...(chars.length > 1 && !isGm(ctx) ? [{ id: 'characterId', label: ctx.t('mj.exp.withChar'), type: 'select', options: chars.map((c) => [c.id, c.name]), value: ctx.character?.id || chars[0].id }] : []),
    ],
    ok: ctx.t('mj.exp.proposeOk'),
    validate: (x) => (x.date && x.date < todayIso() ? ctx.t('mj.exp.pastDate') : ''),
    onMount: (s) => s.el.querySelector('#f-place')?.setAttribute('list', 'exp-places'),
  });
  if (!v) return;
  const visibility = v.visibility === 'group' ? 'group' : 'private';
  if (visibility === 'group' && !(await confirmFirstGroup(ctx, { title: v.title }))) return;
  const place = findByTitle(places, v.place);
  // celui qui propose part avec : inscrit d'office avec son personnage (le MJ n'a pas de place à prendre)
  const charId = chars.some((c) => c.id === v.characterId) ? v.characterId : (ctx.character?.id && chars.some((c) => c.id === ctx.character.id) ? ctx.character.id : chars[0]?.id);
  const signups = !isGm(ctx) && charId ? [{ userId: ctx.me.id, characterId: charId, at: new Date().toISOString() }] : [];
  const data = { status: 'proposed', goal: v.goal, place: v.place, placeId: place?.id || null, date: v.date || null, time: v.time || null, max: Number(v.max) || 0, signups, gmApproved: false };
  const res = await ctx.api.post(ctx.path('/entries'), { type: 'expedition', title: v.title, body: v.body, visibility, collab: true, data }, { label: 'note' });
  refreshEntries(ctx);
  ctx.toast(res.queued ? ctx.t('sync.queuedToast') : ctx.t(visibility === 'group' ? 'mj.exp.proposed' : 'mj.exp.drafted'), { type: res.queued ? 'warn' : 'ok' });
}

const findExp = (ctx, id) => (ctx.store.get(listKey(ctx))?.items || []).find((x) => x.id === id);

export const lazy = { id: 'expeditions', title: 'nav.expeditions', icon: 'mjCompass', nav: true, order: 32 };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    const chars = ctx.use(ctx.path('/characters')).data?.items || [];
    const places = ctx.use(placesKey(ctx)).data?.items || [];
    myChars(ctx);
    const tools = `${canCreate(ctx) ? `<button type="button" class="btn primary" data-a="exp-new">${icon('mjFlag')}<span>${th('mj.exp.propose')}</span></button>` : ''}${icsLink(ctx, 'btn ghost onbg')}`;
    // 2.6 (M13) : « Mes sorties » (celles que je mène) pour les MJ de la campagne
    const mine = isGm(ctx) && ctx.ui.gtMine === true;
    const filter = isGm(ctx) ? `<div class="seg sm gt-filter" role="radiogroup" aria-label="${th('gmt.filter')}" data-key="gt-filter"><label><input type="radio" name="gt-f" value="all" data-a="gt-filter"${mine ? '' : ' checked'}><span>${th('gmt.filter.all')}</span></label><label><input type="radio" name="gt-f" value="mine" data-a="gt-filter"${mine ? ' checked' : ''}><span>${th('gmt.filter.mine')}</span></label></div>` : '';
    if (q.loading) return `${head(ctx, 'nav.expeditions', 'mj.exp.intro', tools)}${skel(3)}`;
    if (q.error) return `${head(ctx, 'nav.expeditions', 'mj.exp.intro', tools)}${errBox(ctx, q.error)}`;
    const all = q.data?.items || [];
    const items = outingFilter(all, { mine, userId: ctx.me?.id });
    // équité des sorties (affichage) : seulement si le MJ la garde (2.6, A14)
    const fair = moduleOn('equite');
    const prio = fair ? priorityIds(equity(all, chars, gmIds(ctx))) : new Set();
    if (all.some((e) => e.data?.sessionId)) ctx.use(ctx.path('/entries?type=session&limit=300')); // soirée reliée (chantier H)
    const by = (s) => items.filter((e) => (STATUS.includes(e.data?.status) ? e.data.status : 'proposed') === s).sort((a, b) => String(a.data?.date || '9999').localeCompare(String(b.data?.date || '9999')));
    const col = (s, open = true) => {
      const list = by(s);
      const inner = list.length ? `<div class="stack tight">${list.map((e) => card(ctx, e, chars, places, prio)).join('')}</div>` : `<p class="muted small">${th('mj.exp.none.' + s)}</p>`;
      return open ? `<section class="mj-col" data-key="col-${s}" aria-labelledby="xc-${s}"><h2 id="xc-${s}" class="mj-h2">${th('mj.exp.col.' + s)} <span class="pill line">${list.length}</span></h2>${inner}</section>`
        : `<details class="mj-col mj-col-closed" data-key="col-${s}"><summary class="mj-h2">${th('mj.exp.col.' + s)} <span class="pill line">${list.length}</span></summary>${inner}</details>`;
    };
    const old = [...by('done'), ...by('cancelled')];
    return `${head(ctx, 'nav.expeditions', 'mj.exp.intro', tools)}${guestBannerHtml(ctx, all)}${filter}
      ${mine && !items.length ? `<p class="muted gt-none" data-key="gt-none">${th('gmt.mineNone')}</p>` : ''}
      ${items.length ? `${fair ? equityHtml(ctx, all, chars) : ''}<div class="mj-board" data-key="board">${col('proposed')}${col('scheduled')}</div>
        ${old.length ? `<details class="card mj-archive" data-key="archive"><summary><b>${th('mj.exp.archive', { n: old.length })}</b></summary><div class="stack tight">${old.map((e) => card(ctx, e, chars, places, prio)).join('')}</div></details>` : ''}`
        : mine ? '' : emptyBox(ctx, 'mj.exp.empty', canCreate(ctx) ? `<button type="button" class="btn primary" data-a="exp-new">${icon('mjFlag')}<span>${th('mj.exp.propose')}</span></button>` : '')}`;
  },
  actions: {
    ...packingActions,
    ...gmActions(findExp),
    'gt-filter': (el, ctx) => ctx.set({ gtMine: el.value === 'mine' }),
    'exp-new': (el, ctx) => proposeForm(ctx),
    'exp-on': async (el, ctx) => { const e = findExp(ctx, el.dataset.id); if (e) await signUp(ctx, e); },
    'exp-off': async (el, ctx) => { const e = findExp(ctx, el.dataset.id); if (e) await signOff(ctx, e); },
    'exp-publish': async (el, ctx) => {
      const e = findExp(ctx, el.dataset.id);
      if (!e || !(await confirmFirstGroup(ctx, { title: e.title }))) return;
      await ctx.api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: 'group', collab: true }, { queue: false });
      refreshEntries(ctx);
      ctx.toast(ctx.t('mj.exp.proposed'), { type: 'ok' });
    },
    'exp-approve': async (el, ctx) => {
      const e = findExp(ctx, el.dataset.id);
      if (!e) return;
      const v = await ctx.form({
        title: ctx.t('mj.exp.approveTitle', { title: e.title }),
        intro: e.data?.date ? `<p class="hint">${ctx.th('liens.exp.wishedWas', { when: fmtSlot(ctx, e.data.date, e.data.time) })}</p>` : '',
        fields: [{ id: 'date', label: ctx.t('liens.exp.dateFixed'), type: 'date', value: e.data?.date || '', required: true }, { id: 'time', label: ctx.t('mj.exp.timeLabel'), type: 'time', value: e.data?.time || '20:00', required: true }],
        ok: ctx.t('mj.exp.approve'),
      });
      if (!v) return;
      await patchData(ctx, e, (d) => ({ ...d, date: v.date, time: v.time, gmApproved: true, status: 'scheduled', approvedAt: new Date().toISOString() }), { label: 'note' });
      ctx.toast(ctx.t('mj.exp.approved', { title: e.title }), { type: 'ok' });
      const fresh = await ctx.api.get(ctx.path(`/entries/${e.id}`));
      const chars = ctx.store.get(ctx.path('/characters'))?.items || [];
      // annonce Slack proposée seulement si Slack est configuré (QA MJ-15)
      if (await slackReady(ctx) && await ctx.confirm(ctx.t('mj.exp.announceQ'), { title: ctx.t('mj.slack.announce'), ok: ctx.t('mj.exp.announceYes'), cancel: ctx.t('mj.later') })) await slackConfirm(ctx, slackText(ctx, fresh, chars));
    },
    'exp-slack': async (el, ctx) => {
      const e = findExp(ctx, el.dataset.id);
      if (e) await slackConfirm(ctx, slackText(ctx, e, ctx.store.get(ctx.path('/characters'))?.items || []));
    },
    // « Terminée » : soirée jouée, chroniqueur désigné (rotation proposée), XP ensuite (chantier H, routes/marches.js)
    'exp-done': async (el, ctx) => {
      const e = findExp(ctx, el.dataset.id);
      if (!e) return;
      const r = await closeExpedition(ctx, e, ctx.store.get(listKey(ctx))?.items || []);
      if (r && outingGm(ctx, e)) { openGmSpace(e.id); ctx.set({}); } // 2.6 (M13) : la passation s'écrit dans l'espace MJ
      if (r && isGm(ctx)) ctx.pushUndo(ctx.t('mj.exp.markDone'), async () => { const cur = await ctx.api.get(ctx.path(`/entries/${e.id}`)); await patchData(ctx, cur, (d) => ({ ...d, status: 'scheduled' })); });
    },
    'mh-exp-close': async (el, ctx) => { const e = findExp(ctx, el.dataset.id); if (e) await closeExpedition(ctx, e, ctx.store.get(listKey(ctx))?.items || []); },
    'mh-exp-report': async (el, ctx) => { const e = findExp(ctx, el.dataset.id); if (e) await openReport(ctx, e); },
    'exp-cancel': async (el, ctx) => {
      const e = findExp(ctx, el.dataset.id);
      if (!e || !(await ctx.confirm(ctx.t('mj.exp.cancelQ', { title: e.title }), { danger: true, ok: ctx.t('mj.exp.cancel'), cancel: ctx.t('mj.keep') }))) return;
      const prev = e.data?.status || 'proposed';
      await patchData(ctx, e, (d) => ({ ...d, status: 'cancelled' }), { label: 'note' });
      ctx.pushUndo(ctx.t('mj.exp.cancel'), async () => { const cur = await ctx.api.get(ctx.path(`/entries/${e.id}`)); await patchData(ctx, cur, (d) => ({ ...d, status: prev })); });
    },
    'exp-reopen': async (el, ctx) => {
      const e = findExp(ctx, el.dataset.id);
      if (e) await patchData(ctx, e, (d) => ({ ...d, status: d.gmApproved ? 'scheduled' : 'proposed' }), { label: 'note' });
    },
  },
};
