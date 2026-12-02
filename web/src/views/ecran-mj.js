/* Écran du MJ (MJ seulement) : tout sur un écran, PC d'abord, utilisable sur tablette.
   Initiative en cours (lecture, tour suivant / précédent, lien vers le combat complet de l'équipe « soirée »),
   état des personnages selon ce que chaque joueur montre au MJ, boîte « Au MJ » (non lues), révélations prêtes,
   rencontres prêtes à lancer, notes de préparation et liste de la prochaine session, compendium SRD rapide. */
import { derive } from '../../../shared/rules/character.js';
import { getClass } from '../../../shared/rules/classes.js';
import { CONDITIONS } from '../../../shared/i18n-terms.js';
import { termText } from '../core/i18n.js';
import { isGm, gmOnly, skel, head, skelLines, errBox, memberName, hasView, pzAction } from './_mj.js';
import { revealHandout, launchEncounter, boxState, qUnread, qOpen, checklistKey, checklistHtml, checklistToggle, checklistAdd, srdResults, srdSheet } from './_mj-flows.js';
import { totalXp, indexMonsters } from './_mj-enc.js';
import { useMonsters } from './_mj.js';

const HP_TONE = { unhurt: 'ok', hurt: '', bloodied: 'warn', down: 'bad', dead: 'bad' };
const condName = (c) => { const id = typeof c === 'string' ? c : c?.id || c?.name; const x = CONDITIONS.find((y) => y.id === id || y.en === id || y.fr === id); return x ? termText(x.en, x.fr) : String(c?.name || id || ''); };
export const classLine = (c) => (c.classes || []).map((x) => { const k = getClass(x.id); return `${k ? termText(k.en, k.fr) : x.id} ${x.level || ''}`.trim(); }).join(' / ');

function panel(ctx, id, iconName, titleKey, body, tools = '', vars) {
  return `<section class="card mj-panel mj-p-${id}" data-key="p-${id}" aria-labelledby="mjp-${id}"><div class="card-h"><h2 id="mjp-${id}">${ctx.icon(iconName)}${ctx.th(titleKey, vars)}</h2>${tools}</div>${body}</section>`;
}
const link = (ctx, view, key, params) => (hasView(view) ? `<a class="btn sm ghost" href="${ctx.esc(ctx.href({ cid: ctx.cid, view, params }))}">${ctx.th(key)}${ctx.icon('chev')}</a>` : '');
/** Lien compact d'en-tête de panneau (icône, libellé accessible). */
const hlink = (ctx, view) => (hasView(view) ? `<a class="iconbtn bordered" href="${ctx.esc(ctx.href({ cid: ctx.cid, view }))}" aria-label="${ctx.th('mj.screen.goto', { name: ctx.t('nav.' + view) })}" title="${ctx.th('mj.screen.goto', { name: ctx.t('nav.' + view) })}">${ctx.icon('chev')}</a>` : '');

// ------------------------------------------------------------ initiative
function initiativePanel(ctx) {
  const { esc, th } = ctx;
  const q = ctx.use(ctx.path('/combat'));
  let body;
  if (q.loading) body = skelLines(3);
  else if (q.error) body = errBox(ctx, q.error);
  else {
    const c = q.data?.current;
    if (!c) {
      body = `<p class="muted">${th('mj.screen.noCombat')}</p>${link(ctx, 'rencontres', 'mj.screen.toEncounters')}`;
    } else {
      const order = c.order || [];
      const cur = order.findIndex((x) => x.id === c.turnId);
      body = `<div class="row between"><span class="pill brand">${th('mj.screen.round', { n: c.round })}</span>${cur >= 0 ? `<b class="mj-turn">${th('mj.screen.turnOf', { name: order[cur].name })}</b>` : ''}</div>
        <ol class="mj-order">${order.map((x, i) => `<li data-key="o-${esc(x.id)}" class="${i === cur ? 'on' : ''}${x.hidden ? ' hid' : ''}"><span class="mj-init num">${x.init ?? '—'}</span><span class="grow"><b>${esc(x.name)}</b>${x.hidden ? ` <span class="pill line">${ctx.icon('eyeoff')}${th('mj.hidden')}</span>` : ''}</span>${x.hp ? `<span class="num small">${x.hp.current}/${x.hp.max}</span>` : x.hpState ? `<span class="pill ${HP_TONE[x.hpState] || ''}">${th('mj.hpState.' + x.hpState)}</span>` : ''}</li>`).join('')}</ol>
        ${c.canDrive ? `<div class="row"><button type="button" class="btn" data-a="mj-turn" data-op="prev" data-id="${esc(c.id)}" data-v="${c.version}">${ctx.icon('mjPrev')}<span>${th('mj.screen.prev')}</span></button><button type="button" class="btn primary" data-a="mj-turn" data-op="next" data-id="${esc(c.id)}" data-v="${c.version}">${ctx.icon('mjNext')}<span>${th('mj.screen.next')}</span></button></div>` : ''}`;
    }
    body += link(ctx, 'combat', 'mj.screen.openCombat');
  }
  return panel(ctx, 'init', 'mjSwords', 'mj.screen.initiative', body);
}

// ------------------------------------------------------------ personnages
function partyPanel(ctx) {
  const { esc, th } = ctx;
  const q = ctx.use(ctx.path('/characters'));
  let body;
  if (q.loading) body = skelLines(3);
  else if (q.error) body = errBox(ctx, q.error);
  else {
    const list = (q.data?.items || []).filter((c) => c.status === 'active');
    if (!list.length) body = `<p class="muted">${th('mj.screen.noChars')}</p>`;
    else {
      body = `<ul class="mj-party">${list.map((c) => {
        let d = null;
        if (c.sheet) { try { d = derive(c.sheet); } catch (e) { d = null; } }
        const hp = c.sheet?.hp;
        const pct = hp?.max ? Math.max(0, Math.min(100, Math.round((100 * hp.current) / hp.max))) : 0;
        const conds = (c.sheet?.conditions || c.conditions || []).map(condName).filter(Boolean);
        const stats = d ? `<div class="mj-stats"><span title="${th('mj.ac')}"><small>${th('mj.ac')}</small><b>${d.ac}</b></span><span title="${th('mj.passive.perception')}"><small>${th('mj.passive.perceptionShort')}</small><b>${d.passive?.perception ?? '—'}</b></span><span title="${th('mj.passive.insight')}"><small>${th('mj.passive.insightShort')}</small><b>${d.passive?.insight ?? '—'}</b></span></div>` : '';
        const hpHtml = hp ? `<div class="row between nowrap"><span class="num"><b>${hp.current}</b>/${hp.max}${hp.temp ? ` +${hp.temp}` : ''} ${th('mj.hp')}</span><span class="pill ${HP_TONE[c.hpState] || ''}">${th('mj.hpState.' + (c.hpState || 'unhurt'))}</span></div><div class="bar ${pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : ''}" role="meter" aria-label="${th('mj.hp')} ${esc(c.name)}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}"><i style="width:${pct}%"></i></div>`
          : c.hpState ? `<span class="pill ${HP_TONE[c.hpState] || ''}">${th('mj.hpState.' + c.hpState)}</span>` : '';
        return `<li data-key="c-${esc(c.id)}"><div class="row between"><span><b>${esc(c.name)}</b> <span class="small muted">${esc(c.ownerName || memberName(ctx, c.ownerId))}</span></span>${c.access !== 'full' && c.access !== 'owner' ? `<span class="pill line" title="${th('mj.screen.partialHint')}">${ctx.icon('eyeoff')}${th('mj.screen.partial')}</span>` : ''}</div>
          <div class="small muted">${esc([classLine(c), c.level ? ctx.t('mj.level', { n: c.level }) : ''].filter(Boolean).join(' · '))}</div>${hpHtml}${stats}${conds.length ? `<div class="chips mj-conds">${conds.map((x) => `<span class="pill warn">${esc(x)}</span>`).join('')}</div>` : ''}</li>`;
      }).join('')}</ul>`;
    }
  }
  return panel(ctx, 'party', 'users', 'mj.screen.party', body);
}

// ------------------------------------------------------------ boîte « Au MJ »
function inboxPanel(ctx) {
  const { esc, th } = ctx;
  const q = ctx.use(ctx.path('/entries?type=question&limit=100&full=1'));
  let body, count = 0;
  if (q.loading) body = skelLines(2);
  else if (q.error) body = errBox(ctx, q.error);
  else {
    const st = boxState(ctx);
    const open = (q.data?.items || []).filter((e) => !e.mine && qOpen(ctx, e, st));
    const unread = open.filter((e) => qUnread(ctx, e, st));
    count = unread.length;
    body = open.length ? `<ul class="list">${open.slice(0, 5).map((e) => `<li data-key="q-${esc(e.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'boite', params: { q: e.id } }))}"><span class="t">${qUnread(ctx, e, st) ? `<span class="mj-dot" aria-label="${th('mj.unread')}"></span>` : ''}${esc(e.title)}</span><span class="s">${esc(e.ownerName)} · ${esc(ctx.fmtRel(e.createdAt))}</span></a><span class="pill line">${th('mj.box.kind.' + (e.data?.kind || 'question'))}</span></li>`).join('')}</ul>${open.length > 5 ? `<p class="small muted">${th('mj.more', { n: open.length - 5 })}</p>` : ''}`
      : `<p class="muted">${th('mj.box.gmEmpty')}</p>`;
  }
  return panel(ctx, 'inbox', 'mjInbox', 'mj.screen.inbox', body, `<span class="row nowrap">${count ? `<span class="pill brand">${th('mj.box.unreadN', { n: count })}</span>` : ''}${hlink(ctx, 'boite')}</span>`);
}

// ------------------------------------------------------------ révélations prêtes
function revealsPanel(ctx) {
  const { esc, th } = ctx;
  const q = ctx.use(ctx.path('/entries?type=handout&owner=me&visibility=gm&limit=50'));
  let body;
  if (q.loading) body = skelLines(2);
  else if (q.error) body = errBox(ctx, q.error);
  else {
    const today = new Date().toISOString().slice(0, 10);
    const list = (q.data?.items || []).slice().sort((a, b) => String(a.data?.revealAt || '9999').localeCompare(String(b.data?.revealAt || '9999')));
    body = list.length ? `<ul class="list">${list.slice(0, 6).map((e) => {
      const due = e.data?.revealAt && e.data.revealAt <= today;
      return `<li data-key="h-${esc(e.id)}"><span class="grow"><span class="t">${esc(e.title)}</span><br><span class="s">${e.data?.revealAt ? `${due ? `<b class="warn">${th('mj.doc.due')}</b> · ` : ''}${esc(ctx.fmtDate(e.data.revealAt, 'medium'))}` : th('mj.doc.noDate')}</span></span><button type="button" class="btn sm primary" data-a="mj-reveal" data-id="${esc(e.id)}">${ctx.icon('eye')}<span>${th('mj.doc.reveal')}</span></button></li>`;
    }).join('')}</ul>` : `<p class="muted">${th('mj.screen.noReveals')}</p>`;
  }
  return panel(ctx, 'reveals', 'mjLetter', 'mj.screen.reveals', body, hlink(ctx, 'documents'));
}

// ------------------------------------------------------------ rencontres prêtes
function encountersPanel(ctx) {
  const { esc, th } = ctx;
  const q = ctx.use(ctx.path('/entries?type=encounter&owner=me&limit=50&full=1'));
  const mq = useMonsters(ctx);
  const byId = indexMonsters(mq.data);
  let body;
  if (q.loading) body = skelLines(2);
  else if (q.error) body = errBox(ctx, q.error);
  else {
    const list = (q.data?.items || []).filter((e) => e.data?.status !== 'used');
    body = list.length ? `<ul class="list">${list.slice(0, 6).map((e) => `<li data-key="e-${esc(e.id)}"><span class="grow"><span class="t">${esc(e.title)}</span><br><span class="s">${esc((e.data?.monsters || []).map((m) => `${m.count}× ${m.name}`).join(', '))}${mq.data ? ` · ${ctx.fmtNum(totalXp(e.data?.monsters, byId))} XP` : ''}</span></span><button type="button" class="btn sm primary" data-a="mj-launch" data-id="${esc(e.id)}">${ctx.icon('mjSwords')}<span>${th('mj.enc.launch')}</span></button></li>`).join('')}</ul>`
      : `<p class="muted">${th('mj.screen.noEncounters')}</p>`;
  }
  return panel(ctx, 'enc', 'mjSwords', 'mj.screen.encounters', body, hlink(ctx, 'rencontres'));
}

// ------------------------------------------------------------ préparation
function prepPanel(ctx) {
  const { esc, th } = ctx;
  const notes = ctx.use(ctx.path('/entries?type=note&owner=me&tag=prep&withChildren=1&limit=6'));
  const ck = ctx.use(checklistKey(ctx));
  const entry = ck.data?.items?.[0] || null;
  const list = notes.loading ? skelLines(2) : notes.error ? errBox(ctx, notes.error) : (notes.data?.items || []).length
    ? `<ul class="list">${notes.data.items.slice(0, 4).map((e) => `<li data-key="n-${esc(e.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'preparation', params: { n: e.id } }))}"><span class="t">${esc(e.title)}</span><span class="s">${esc(e.excerpt || '')}</span></a></li>`).join('')}</ul>`
    : `<p class="muted small">${th('mj.prep.none')}</p>`;
  const body = `<h3 class="mj-sub">${th('mj.prep.checklist')}</h3>${ck.loading ? skelLines(1) : checklistHtml(ctx, entry, { compact: true })}
    <form class="row nowrap mj-add" data-form="mj-check-add"><label class="sr" for="mj-ck-new">${th('mj.prep.checkAdd')}</label><input id="mj-ck-new" name="text" maxlength="300" placeholder="${th('mj.prep.checkPh')}" data-keep="1" required><button type="submit" class="iconbtn bordered" aria-label="${th('mj.prep.checkAdd')}">${ctx.icon('plus')}</button></form>
    <h3 class="mj-sub">${th('mj.prep.notes')}</h3>${list}`;
  return panel(ctx, 'prep', 'scroll', 'mj.screen.prep', body, hlink(ctx, 'preparation'));
}

// ------------------------------------------------------------ compendium
function compendiumPanel(ctx) {
  const { esc, th } = ctx;
  const qv = String(ctx.ui.srdq || '').trim();
  let res = '';
  if (qv.length >= 2) {
    const q = ctx.use(`/api/srd/search?q=${encodeURIComponent(qv)}&limit=8`);
    res = q.loading ? skelLines(2) : q.error ? errBox(ctx, q.error) : (q.data?.items || []).length ? srdResults(ctx, q.data.items) : `<p class="muted small">${th('mj.srd.none')}</p>`;
  }
  const body = `<label class="sr" for="mj-srdq">${th('mj.srd.search')}</label><input id="mj-srdq" type="search" data-bind="srdq" value="${esc(ctx.ui.srdq || '')}" placeholder="${th('mj.srd.placeholder')}" autocomplete="off">${res}<p class="xsmall muted mj-attrib">${th('mj.srdAttribShort')}</p>`;
  return panel(ctx, 'srd', 'book', 'mj.screen.compendium', body);
}

export default {
  id: 'ecran-mj', title: 'nav.ecran-mj', icon: 'mjScreen', nav: true, order: 8, roles: ['gm'],
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    if (!isGm(ctx)) return gmOnly(ctx);
    return `${head(ctx, 'nav.ecran-mj', 'mj.screen.intro', '', '')}
      <div class="mj-screen" data-key="screen">${initiativePanel(ctx)}${partyPanel(ctx)}${inboxPanel(ctx)}${revealsPanel(ctx)}${encountersPanel(ctx)}${prepPanel(ctx)}${compendiumPanel(ctx)}</div>`;
  },
  actions: {
    'mj-turn': async (el, ctx) => {
      el.disabled = true;
      try {
        await ctx.api.post(ctx.path(`/combats/${el.dataset.id}/ops`), { action: el.dataset.op, args: {}, ifVersion: Number(el.dataset.v) }, { queue: false, label: 'combat' });
      } catch (e) { if (e.status !== 409) throw e; ctx.toast(ctx.t('mj.screen.combatChanged'), { type: 'warn' }); }
      ctx.store.invalidate(ctx.path('/combat'));
    },
    'mj-reveal': async (el, ctx) => {
      const e = (ctx.store.get(ctx.path('/entries?type=handout&owner=me&visibility=gm&limit=50'))?.items || []).find((x) => x.id === el.dataset.id);
      if (e) await revealHandout(ctx, e);
    },
    'mj-launch': async (el, ctx) => {
      const e = (ctx.store.get(ctx.path('/entries?type=encounter&owner=me&limit=50&full=1'))?.items || []).find((x) => x.id === el.dataset.id);
      if (e) await launchEncounter(ctx, e);
    },
    'mj-check': async (el, ctx) => {
      const entry = ctx.store.get(checklistKey(ctx))?.items?.[0];
      if (entry) await checklistToggle(ctx, entry, el.dataset.id);
    },
    'mj-srd-open': (el, ctx) => srdSheet(ctx, el.dataset.kind, el.dataset.id),
    'mj-pz': (el) => pzAction(el),
  },
  forms: {
    'mj-check-add': async (form, ctx, v) => {
      const text = String(v.text || '').trim();
      if (!text) return;
      await checklistAdd(ctx, ctx.store.get(checklistKey(ctx))?.items?.[0] || null, text);
      form.reset();
      form.querySelector('input')?.focus();
    },
  },
};
