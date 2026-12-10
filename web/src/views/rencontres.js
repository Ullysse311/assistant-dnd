/* Rencontres (MJ) : préparées à partir des créatures du SRD 5.2.1 (données locales /data/srd-monstres.json) ou de
   PNJ maison ; composition créature × nombre, total d'XP, difficulté indicative 2024 SEULEMENT si la table de budget
   figure dans les règles SRD locales (sinon le total d'XP seul : on n'invente pas de valeurs), notes, lancement dans le
   combat partagé en un clic (initiative tirée, créatures cachées ou non). Jamais de statistiques côté joueurs.
   « Rencontre aléatoire » : tirage par milieu et difficulté dans le budget du groupe (_mj-random.js), puis ouverture
   du composeur pré-rempli. */
import { isGm, gmOnly, head, skel, errBox, emptyBox, refreshEntries, useMonsters, useRules, srdAttribHtml, monstersKey } from './_mj.js';
import { useParty, openPartyPicker } from './_mj-pj.js';
import { levelsOf } from './_marches-logic.js';
import { launchEncounter, crText } from './_mj-flows.js';
import { indexMonsters, totalXp, creatureCount, budgetTable, partyBudget, difficulty } from './_mj-enc.js';
import { ENVIRONMENTS, DIFFICULTIES, generate } from './_mj-random.js';
import { esc, norm } from '../core/util.js';
import { sheet } from '../core/dom.js';
import { srdRef } from './_peek.js';
import { hiddenRefs } from '../core/ruleset.js';
import { withoutHidden } from './_masquer-logic.js';
import { printBtn } from './_imprimer-logic.js';
import { vignetteHtml, visuelsParFiche } from './_visuels-icones.js'; // 4.0 (finitions-b) : visuels des monstres

const listKey = (ctx) => ctx.path('/entries?type=encounter&owner=me&limit=100&full=1');

/**
 * Groupe pris en compte pour le budget (QA B-13) : les présents de la soirée, sinon les personnages choisis par le MJ
 * sur son écran, sinon un personnage actif par joueur (en West Marches, chacun peut en avoir plusieurs).
 */
function partyOf(ctx) {
  const { list, source } = useParty(ctx);
  const levels = levelsOf(list);
  return { size: list.length, level: levels.length ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : 1, levels, source };
}

function summary(ctx, data, byId, table) {
  const lines = data?.monsters || [];
  const xp = totalXp(lines, byId);
  const size = Number(data?.party?.size) || 0;
  const level = Number(data?.party?.level) || 1;
  // budget par personnage selon SON niveau (SRD p. 201) : les niveaux réels quand ils sont connus
  const lv = Array.isArray(data?.party?.levels) && data.party.levels.length === size ? data.party.levels : Array.from({ length: size }, () => level);
  const budget = table && size ? partyBudget(table, lv) : null;
  const diff = difficulty(xp, budget);
  return { xp, perChar: size ? Math.round(xp / size) : null, budget, diff, count: creatureCount(lines) };
}
function diffHtml(ctx, s) {
  if (s.diff) return `<span class="pill ${s.diff === 'beyond' || s.diff === 'high' ? 'bad' : s.diff === 'moderate' ? 'warn' : 'ok'}">${ctx.th('mj.enc.diff.' + s.diff)}</span>`;
  return '';
}

function card(ctx, e, byId, table) {
  const { th, icon } = ctx;
  // 4.0 (finitions-b) : visuels des monstres (carte des icônes et visuels de la campagne, mis en cache pour l'éditeur)
  const ic = ctx.cid && ctx.role ? ctx.use(ctx.path('/visuels/icones'), { ttl: 24 * 3600 * 1000 }).data : null;
  const vis = visuelsParFiche(ctx.cid && ctx.role ? ctx.use(ctx.path('/visuels')).data : null);
  const s = summary(ctx, e.data, byId, table);
  const used = e.data?.status === 'used';
  return `<article class="card mj-enc${used ? ' used' : ''}" data-key="e-${esc(e.id)}" aria-labelledby="et-${esc(e.id)}">
    <div class="row between"><h3 id="et-${esc(e.id)}">${esc(e.title)}</h3><span class="pill ${used ? 'line' : 'ok'}">${th(used ? 'mj.enc.used' : 'mj.enc.ready')}</span></div>
    <ul class="mj-comp">${(e.data?.monsters || []).map((l) => { const m = l.srd ? byId.get(l.srd) : null; return `<li>${m && ic ? vignetteHtml(ic, vis, 'monstre', m.id, 'mj-vis sm') : ''}<b>${Number(l.count) || 0}×</b> ${m ? srdRef(ctx, 'monstre', m.id, ctx.srdTerm(m)) : esc(l.name)}${m ? ` <span class="small muted">${th('mj.cr')} ${esc(crText(m.cr))}</span>` : ''}</li>`; }).join('')}</ul>
    <div class="row"><span class="pill brand">${ctx.fmtNum(s.xp)} XP</span>${s.perChar != null ? `<span class="small muted">${th('mj.enc.perChar', { n: ctx.fmtNum(s.perChar), size: e.data?.party?.size, level: e.data?.party?.level })}</span>` : ''}${diffHtml(ctx, s)}</div>
    ${e.data?.notes ? `<p class="small mj-clamp">${esc(e.data.notes)}</p>` : ''}
    <div class="row end"><button type="button" class="iconbtn sm" data-a="enc-del" data-id="${esc(e.id)}" aria-label="${th('mj.enc.delete', { title: e.title })}">${icon('trash')}</button>
      <button type="button" class="iconbtn sm" data-a="enc-dup" data-id="${esc(e.id)}" aria-label="${th('mj.enc.duplicate', { title: e.title })}">${icon('copy')}</button>
      ${printBtn(ctx, 'rencontre', e.id, '', { cls: 'iconbtn sm', aria: ctx.t('pr.btn.enc', { title: e.title }) })}
      <button type="button" class="btn sm" data-a="enc-edit" data-id="${esc(e.id)}">${icon('edit')}<span>${th('mj.edit')}</span></button>
      <button type="button" class="btn sm primary" data-a="enc-launch" data-id="${esc(e.id)}">${icon('mjSwords')}<span>${th(used ? 'mj.enc.relaunch' : 'mj.enc.launch')}</span></button></div>
  </article>`;
}

/** Composeur de rencontre (feuille) : recherche dans le SRD, nombre, PNJ maison, groupe, notes. */
function builder(ctx, e, monsters, table, party) {
  const byId = indexMonsters(monsters);
  const st = {
    title: e?.title || '', notes: e?.data?.notes || '', q: '',
    lines: (e?.data?.monsters || []).map((l) => ({ ...l })),
    size: Number(e?.data?.party?.size) || party.size || 4, level: Number(e?.data?.party?.level) || party.level || 1,
    levels: e ? (Array.isArray(e.data?.party?.levels) ? e.data.party.levels : null) : party.levels,
  };
  const results = () => {
    const n = norm(st.q);
    if (n.length < 2) return [];
    return monsters.filter((m) => norm(`${m.n} ${m.fr || ''}`).includes(n)).slice(0, 8);
  };
  // 4.0 (finitions-b) : vignette de chaque monstre (visuel de la campagne, sinon son icône), lue du cache
  const ic = ctx.store.get(ctx.path('/visuels/icones'));
  const vis = visuelsParFiche(ctx.store.get(ctx.path('/visuels')));
  const lineRow = (l, i) => {
    const m = l.srd ? byId.get(l.srd) : null;
    return `<li data-key="l-${i}">${m && ic ? vignetteHtml(ic, vis, 'monstre', m.id, 'mj-vis') : ''}<span class="grow"><b>${m ? srdRef(ctx, 'monstre', m.id, ctx.srdTerm(m), { link: false }) : esc(l.name)}</b><br><span class="small muted">${ctx.th('mj.enc.hpAc', { hp: l.hp ?? m?.hp ?? '?', ac: l.ac ?? m?.ac ?? '?' })}${m ? ` · ${ctx.th('mj.cr')} ${esc(crText(m.cr))} · ${ctx.fmtNum(m.xp)} XP` : l.xp ? ` · ${ctx.fmtNum(l.xp)} XP` : ''}</span></span>
      <span class="mj-stepper" role="group" aria-label="${ctx.th('mj.enc.count', { name: l.name })}"><button type="button" class="iconbtn sm bordered" data-step="-1" data-i="${i}" aria-label="${ctx.th('mj.enc.less')}">${ctx.icon('minus')}</button><b class="num" aria-live="polite">${l.count}</b><button type="button" class="iconbtn sm bordered" data-step="1" data-i="${i}" aria-label="${ctx.th('mj.enc.more')}">${ctx.icon('plus')}</button></span>
      <button type="button" class="iconbtn sm" data-rm="${i}" aria-label="${ctx.th('mj.enc.remove', { name: l.name })}">${ctx.icon('x')}</button></li>`;
  };
  const body = () => {
    const s = summary(ctx, { monsters: st.lines, party: { size: st.size, level: st.level, levels: st.levels } }, byId, table);
    const res = results();
    return `<form class="stack" novalidate data-key="encf">
      <div class="form"><div class="field full"><label for="enc-title">${ctx.th('mj.enc.name')} <span class="req" aria-hidden="true">*</span></label><input id="enc-title" name="title" maxlength="200" value="${esc(st.title)}" data-keep="1" autocomplete="off" required></div>
        <div class="field"><label for="enc-size">${ctx.th('mj.enc.partySize')}</label><input id="enc-size" name="size" type="number" min="1" max="12" value="${st.size}" inputmode="numeric"></div>
        <div class="field"><label for="enc-level">${ctx.th('mj.enc.partyLevel')}</label><input id="enc-level" name="level" type="number" min="1" max="20" value="${st.level}" inputmode="numeric"></div></div>
      <div class="field"><label for="enc-q">${ctx.th('mj.enc.search')}</label><input id="enc-q" name="q" type="search" value="${esc(st.q)}" data-keep="1" placeholder="${ctx.th('mj.enc.searchPh')}" autocomplete="off"></div>
      ${res.length ? `<ul class="list mj-srd-list" data-key="res">${res.map((m) => `<li data-key="r-${esc(m.id)}"><span class="grow"><span class="t">${ctx.srdTerm(m)}</span><br><span class="s">${ctx.th('mj.cr')} ${esc(crText(m.cr))} · ${ctx.fmtNum(m.xp)} XP · ${ctx.th('mj.enc.hpAc', { hp: m.hp, ac: m.ac })}</span></span><button type="button" class="btn sm" data-add="${esc(m.id)}">${ctx.icon('plus')}<span>${ctx.th('mj.add')}</span></button></li>`).join('')}</ul>` : st.q.length >= 2 ? `<p class="small muted">${ctx.th('mj.srd.none')}</p>` : ''}
      <details class="mj-custom"><summary>${ctx.th('mj.enc.custom')}</summary><div class="form">
        <div class="field"><label for="enc-cn">${ctx.th('mj.enc.customName')}</label><input id="enc-cn" name="cname" maxlength="60" data-keep="1"></div>
        <div class="field"><label for="enc-chp">${ctx.th('mj.hp')}</label><input id="enc-chp" name="chp" type="number" min="1" max="999" data-keep="1"></div>
        <div class="field"><label for="enc-cac">${ctx.th('mj.ac')}</label><input id="enc-cac" name="cac" type="number" min="1" max="30" data-keep="1"></div>
        <div class="field"><label for="enc-cxp">XP</label><input id="enc-cxp" name="cxp" type="number" min="0" max="200000" data-keep="1"></div>
        <div class="row full"><button type="button" class="btn sm" data-custom>${ctx.icon('plus')}<span>${ctx.th('mj.add')}</span></button></div></div></details>
      <h3 class="mj-sub">${ctx.th('mj.enc.composition')}</h3>
      ${st.lines.length ? `<ul class="list mj-lines">${st.lines.map(lineRow).join('')}</ul>` : `<p class="muted small">${ctx.th('mj.enc.compEmpty')}</p>`}
      <div class="card inner mj-total" aria-live="polite"><div class="row between"><b>${ctx.th('mj.enc.total')}</b><span class="row"><span class="pill brand">${ctx.fmtNum(s.xp)} XP</span>${diffHtml(ctx, s)}</span></div>
        <p class="small">${ctx.th('mj.enc.totalLine', { n: s.count, per: ctx.fmtNum(s.perChar || 0), size: st.size })}</p>
        ${s.budget ? `<p class="small">${ctx.th('mj.enc.budget', { low: ctx.fmtNum(s.budget.low), moderate: ctx.fmtNum(s.budget.moderate), high: ctx.fmtNum(s.budget.high) })}</p>` : `<p class="small muted">${ctx.th('mj.enc.noBudget')}</p>`}</div>
      <div class="field"><label for="enc-notes">${ctx.th('mj.enc.notes')}</label><textarea id="enc-notes" name="notes" rows="3" maxlength="4000" data-keep="1">${esc(st.notes)}</textarea></div>
      <p class="xsmall muted">${srdAttribHtml(ctx)}</p>
      <div class="form-err" role="alert"></div></form>`;
  };
  const s = sheet({
    title: `${ctx.icon('mjSwords')} ${ctx.th(e?.id ? 'mj.enc.editTitle' : 'mj.enc.new')}`, wide: true, body: body(),
    foot: `<span class="small muted q2-footnote">${ctx.icon('lock')}<span>${ctx.th('q2.enc.private')}</span></span><button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('ui.save')}</span></button>`,
  });
  const redraw = () => s.setBody(body());
  const val = (n) => s.el.querySelector(`[name="${n}"]`)?.value ?? '';
  setTimeout(() => s.el.querySelector(e?.id ? '#enc-q' : '#enc-title')?.focus(), 40);
  s.el.addEventListener('input', (ev) => {
    const n = ev.target.name;
    if (n === 'title') st.title = ev.target.value;
    else if (n === 'notes') st.notes = ev.target.value;
    else if (n === 'q') { st.q = ev.target.value; redraw(); }
    else if (n === 'size') { st.size = Math.max(1, Math.min(12, Number(ev.target.value) || 1)); st.levels = null; redraw(); }
    else if (n === 'level') { st.level = Math.max(1, Math.min(20, Number(ev.target.value) || 1)); st.levels = null; redraw(); }
  });
  s.el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.name === 'q') { ev.preventDefault(); const first = results()[0]; if (first) s.el.querySelector(`[data-add="${CSS.escape(first.id)}"]`)?.click(); } });
  s.el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.add) {
      const m = byId.get(b.dataset.add);
      const ex = st.lines.find((l) => l.srd === m.id);
      if (ex) ex.count += 1; else st.lines.push({ srd: m.id, name: m.n, count: 1, hp: m.hp, ac: m.ac });
      st.q = '';
      redraw();
      const q = s.el.querySelector('#enc-q');
      if (q) { q.value = ''; q.focus(); }
      ctx.announce(ctx.t('mj.enc.added', { name: m.n }));
    } else if (b.dataset.step) {
      const l = st.lines[Number(b.dataset.i)];
      if (l) { l.count = Math.max(1, Math.min(30, l.count + Number(b.dataset.step))); redraw(); }
    } else if (b.dataset.rm) { st.lines.splice(Number(b.dataset.rm), 1); redraw(); }
    else if (b.hasAttribute('data-custom')) {
      const name = val('cname').trim();
      if (!name) { s.el.querySelector('[name="cname"]').focus(); return; }
      st.lines.push({ srd: null, name, count: 1, hp: Number(val('chp')) || 1, ac: Number(val('cac')) || 10, xp: Number(val('cxp')) || 0 });
      for (const n of ['cname', 'chp', 'cac', 'cxp']) s.el.querySelector(`[name="${n}"]`).value = '';
      redraw();
    }
  });
  const ok = s.el.querySelector('[data-ok]');
  ok.onclick = async () => {
    st.title = val('title').trim() || st.title.trim();
    st.notes = val('notes');
    const err = (m) => { s.el.querySelector('.form-err').textContent = m; };
    if (!st.title) { err(ctx.t('ui.required', { label: ctx.t('mj.enc.name') })); s.el.querySelector('#enc-title')?.focus(); return; }
    if (!st.lines.length) { err(ctx.t('mj.enc.needOne')); s.el.querySelector('#enc-q')?.focus(); return; }
    const data = { ...(e?.data || {}), monsters: st.lines.map((l) => ({ srd: l.srd || null, name: l.name, count: l.count, hp: l.hp, ac: l.ac, ...(l.xp ? { xp: l.xp } : {}) })), notes: st.notes, party: { size: st.size, level: st.level, ...(st.levels && st.levels.length === st.size ? { levels: st.levels } : {}) }, status: e?.data?.status === 'used' ? 'used' : 'ready' };
    ok.disabled = true;
    try {
      if (e?.id) await ctx.api.patch(ctx.path(`/entries/${e.id}`), { title: st.title, data, ifVersion: e.version }, { queue: false, label: 'note' });
      else await ctx.api.post(ctx.path('/entries'), { type: 'encounter', title: st.title, visibility: 'private', data }, { label: 'note' });
      refreshEntries(ctx);
      s.close(true);
      ctx.toast(ctx.t('mj.enc.saved', { title: st.title }), { type: 'ok' });
    } catch (x) { ok.disabled = false; err(x.status === 409 ? ctx.t('mj.err.conflict') : x.message); }
  };
}

/** Rencontre aléatoire (feuille) : milieu, difficulté, groupe ; « Relancer » ; « Préparer cette rencontre » ouvre le composeur. */
const lastRandom = new Map(); // cid → { env, diff }
function randomSheet(ctx, monsters, table, party) {
  const byId = indexMonsters(monsters);
  const st = { ...(lastRandom.get(ctx.cid) || { env: 'any', diff: 'moderate' }), size: party.size || 4, level: party.level || 1, levels: party.levels, result: null };
  const budget = () => (table ? partyBudget(table, Array.isArray(st.levels) && st.levels.length === st.size ? st.levels : Array.from({ length: st.size }, () => st.level)) : null);
  // fiches masquées par le MJ (settings.hiddenRefs) : jamais tirées
  const roll = () => { st.result = generate({ monsters: withoutHidden(monsters, hiddenRefs(), 'monstre'), env: st.env, budget: budget(), level: st.level, difficulty: st.diff }); };
  const body = () => {
    const b = budget();
    const r = st.result;
    const res = !table ? `<p class="muted">${ctx.th('mj.enc.noBudget')}</p>`
      : !r ? `<p class="muted" data-key="rnd-none">${ctx.th('rnd.none')}</p>`
        : `<div class="card inner" data-key="rnd-result" aria-live="polite"><ul class="list mj-lines">${r.lines.map((l) => { const m = byId.get(l.srd); return `<li data-key="rl-${esc(l.srd)}"><span class="grow"><b>${l.count}×</b> ${m ? srdRef(ctx, 'monstre', m.id, ctx.srdTerm(m), { link: false }) : esc(l.name)}</span><span class="small muted">${ctx.th('mj.cr')} ${esc(crText(m?.cr))} · ${ctx.fmtNum((m?.xp || 0) * l.count)} XP</span></li>`; }).join('')}</ul>
          <div class="row between"><span class="small muted">${ctx.th('rnd.pattern.' + r.pattern)}</span><span class="row"><span class="pill brand">${ctx.fmtNum(r.xp)} XP</span>${diffHtml(ctx, { diff: difficulty(r.xp, b) })}</span></div></div>`;
    return `<div class="stack" data-key="rndf">
      <div class="form"><div class="field"><label for="rnd-env">${ctx.th('rnd.env')}</label><select id="rnd-env" name="env">${ENVIRONMENTS.map((x) => `<option value="${x}"${x === st.env ? ' selected' : ''}>${ctx.th('rnd.env.' + x)}</option>`).join('')}</select></div>
        <fieldset class="field"><legend>${ctx.th('rnd.diff')}</legend><span class="seg" role="radiogroup" aria-label="${ctx.th('rnd.diff')}">${DIFFICULTIES.map((x) => `<label><input type="radio" name="diff" value="${x}"${x === st.diff ? ' checked' : ''}><span>${ctx.th('mj.enc.diff.' + x)}</span></label>`).join('')}</span></fieldset>
        <div class="field"><label for="rnd-size">${ctx.th('mj.enc.partySize')}</label><input id="rnd-size" name="size" type="number" min="1" max="12" value="${st.size}" inputmode="numeric"></div>
        <div class="field"><label for="rnd-level">${ctx.th('mj.enc.partyLevel')}</label><input id="rnd-level" name="level" type="number" min="1" max="20" value="${st.level}" inputmode="numeric"></div></div>
      ${b ? `<p class="small muted">${ctx.th('mj.enc.budget', { low: ctx.fmtNum(b.low), moderate: ctx.fmtNum(b.moderate), high: ctx.fmtNum(b.high) })}</p>` : ''}
      ${res}
      <p class="xsmall muted">${ctx.th('rnd.habitats')}</p></div>`;
  };
  roll();
  const s = sheet({
    title: `${ctx.icon('dice')} ${ctx.th('rnd.title')}`, wide: true, body: body(),
    foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn" data-roll>${ctx.icon('dice')}<span>${ctx.th('rnd.reroll')}</span></button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('rnd.use')}</span></button>`,
  });
  const ok = s.el.querySelector('[data-ok]');
  const redraw = () => { s.setBody(body()); ok.disabled = !st.result; };
  ok.disabled = !st.result;
  const reroll = () => { roll(); redraw(); ctx.play('dice'); ctx.announce(ctx.t(st.result ? 'rnd.rolled' : 'rnd.none')); };
  s.el.addEventListener('change', (ev) => {
    const n = ev.target.name;
    if (n === 'env' && ENVIRONMENTS.includes(ev.target.value)) st.env = ev.target.value;
    else if (n === 'diff' && DIFFICULTIES.includes(ev.target.value)) st.diff = ev.target.value;
    else if (n === 'size') { st.size = Math.max(1, Math.min(12, Number(ev.target.value) || 1)); st.levels = null; }
    else if (n === 'level') { st.level = Math.max(1, Math.min(20, Number(ev.target.value) || 1)); st.levels = null; }
    else return;
    lastRandom.set(ctx.cid, { env: st.env, diff: st.diff });
    reroll();
  });
  s.el.querySelector('[data-roll]').onclick = reroll;
  ok.onclick = () => {
    if (!st.result) return;
    const draft = { title: ctx.t('rnd.titleOf', { env: ctx.t('rnd.env.' + st.env).toLowerCase() }), data: { monsters: st.result.lines.map((l) => ({ ...l })), party: { size: st.size, level: st.level, ...(Array.isArray(st.levels) && st.levels.length === st.size ? { levels: st.levels } : {}) } } };
    s.close(true);
    setTimeout(() => builder(ctx, draft, monsters, table, party), 180);
  };
}

/** Tirage aléatoire ouvert depuis ailleurs (carte de région, 2.4) : milieu et difficulté proposés. */
export function randomEncounter(ctx, { env, diff } = {}) {
  if (ENVIRONMENTS.includes(env)) lastRandom.set(ctx.cid, { env, diff: DIFFICULTIES.includes(diff) ? diff : 'moderate' });
  randomSheet(ctx, ctx.store.get(monstersKey()) || [], budgetTable(ctx.store.get('/data/srd-regles.json')), partyOf(ctx));
}

const findEnc = (ctx, id) => (ctx.store.get(listKey(ctx))?.items || []).find((x) => x.id === id);

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'rencontres', title: 'nav.rencontres', icon: 'mjSwords', nav: true, order: 62, roles: ['gm'] };
export default {
  ...lazy,
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    if (!isGm(ctx)) return gmOnly(ctx);
    const { th, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    const mq = useMonsters(ctx);
    const rq = useRules(ctx);
    const party = partyOf(ctx);
    const table = budgetTable(rq.data);
    const byId = indexMonsters(mq.data);
    const tools = `<button type="button" class="btn" data-a="enc-random"${mq.data ? '' : ' disabled'}>${icon('dice')}<span>${th('rnd.title')}</span></button><button type="button" class="btn primary" data-a="enc-new"${mq.data ? '' : ' disabled'}>${icon('plus')}<span>${th('mj.enc.new')}</span></button>`;
    let list;
    if (q.loading || mq.loading) list = skel(3);
    else if (q.error || mq.error) list = errBox(ctx, q.error || mq.error);
    else {
      const items = (q.data?.items || []).slice().sort((a, b) => (a.data?.status === 'used' ? 1 : 0) - (b.data?.status === 'used' ? 1 : 0));
      list = items.length ? `<div class="mj-encs">${items.map((e) => card(ctx, e, byId, table)).join('')}</div>`
        : emptyBox(ctx, 'mj.enc.empty', `<button type="button" class="btn primary" data-a="enc-new">${icon('plus')}<span>${th('mj.enc.new')}</span></button>`);
    }
    return `${head(ctx, 'nav.rencontres', 'mj.enc.intro', tools)}
      <p class="banner small" data-key="party">${icon('users')}<span class="grow">${th('mj.enc.party', { n: party.size, level: party.level })} ${party.source !== 'none' ? `<span class="muted">${th('marches.party.srcShort.' + party.source)}</span>` : ''}${table ? '' : ` ${th('mj.enc.noBudgetShort')}`}</span><button type="button" class="btn sm ghost" data-a="mh-party-pick">${icon('users')}<span>${th('marches.party.pickShort')}</span></button></p>
      ${list}<p class="xsmall muted mj-attrib" data-key="attrib">${srdAttribHtml(ctx)}</p>`;
  },
  actions: {
    'enc-new': (el, ctx) => {
      const mons = ctx.store.get(monstersKey()) || [];
      builder(ctx, null, mons, budgetTable(ctx.store.get('/data/srd-regles.json')), partyOf(ctx));
    },
    'enc-random': (el, ctx) => {
      const mons = ctx.store.get(monstersKey()) || [];
      randomSheet(ctx, mons, budgetTable(ctx.store.get('/data/srd-regles.json')), partyOf(ctx));
    },
    'enc-edit': (el, ctx) => {
      const e = findEnc(ctx, el.dataset.id);
      if (e) builder(ctx, e, ctx.store.get(monstersKey()) || [], budgetTable(ctx.store.get('/data/srd-regles.json')), partyOf(ctx));
    },
    'enc-dup': async (el, ctx) => {
      const e = findEnc(ctx, el.dataset.id);
      if (!e) return;
      await ctx.api.post(ctx.path('/entries'), { type: 'encounter', title: ctx.t('mj.enc.copyOf', { title: e.title }), visibility: 'private', data: { ...e.data, status: 'ready', launchedAt: null, combatId: null } }, { label: 'note' });
      refreshEntries(ctx);
      ctx.toast(ctx.t('mj.enc.duplicated'), { type: 'ok' });
    },
    'enc-del': async (el, ctx) => {
      const e = findEnc(ctx, el.dataset.id);
      if (!e || !(await ctx.confirm(ctx.t('mj.enc.deleteQ', { title: e.title }), { danger: true, ok: ctx.t('mj.delete') }))) return;
      await ctx.api.del(ctx.path(`/entries/${e.id}`), { label: 'note' });
      refreshEntries(ctx);
      const restore = async () => { await ctx.api.post(ctx.path(`/entries/${e.id}/restore`), {}, { queue: false }); refreshEntries(ctx); };
      ctx.pushUndo(ctx.t('mj.enc.deleted'), restore);
      ctx.toast(ctx.t('mj.enc.deleted'), { action: { label: ctx.t('mj.undo'), run: restore } });
    },
    'enc-launch': async (el, ctx) => { const e = findEnc(ctx, el.dataset.id); if (e) await launchEncounter(ctx, e); },
    'mh-party-pick': (el, ctx) => openPartyPicker(ctx),
  },
};
