/* MJ et Marches (2.0, chantier H) : gestes du MJ sur les personnages joueurs.
   - groupe du soir (QA B-13) : présents de la soirée, sinon personnages choisis par le MJ, sinon un par joueur ;
   - attribution d'XP (POST /xp-awards : MJ seulement, journalisée, notifiée) avec la proposition SRD du dernier
     combat (créatures vaincues : information ; le montant est saisi par le MJ, aucune règle de partage) ;
   - montée de niveau annoncée « aux jalons » (POST /milestones : notification seulement) ;
   - journal des attributions (retrait d'une erreur) ;
   - bonus du MJ (endpoint du chantier C : …/characters/:id/gm-bonuses) ;
   - fiche d'un PJ vue par le MJ (ce que le joueur lui montre, ses bonus du MJ, son XP).
   Toutes les écritures passent par le serveur, qui vérifie le rôle ; l'interface ne fait que proposer. */
import { esc } from '../core/util.js';
import { t, chargerAuGeste } from '../core/i18n.js';
import { sheet } from '../core/dom.js';
import { registerGlobalActions } from '../core/actions.js';
import { derive } from '../../../shared/rules/character.js';
import { SKILLS } from '../../../shared/i18n-terms.js';
import { gmIds, memberName, monstersKey, loadMergedMonsters } from './_mj.js';
import { indexMonsters } from './_mj-enc.js';
import { moduleOn } from '../core/modules.js';
import { go } from '../core/router.js';
import { printHref } from './_imprimer-logic.js';
import { chronicleHref } from './_chronique.js'; // 2.8 (J7)
import { partyFor, groupByPlayer, progressionOf, defeatedXp, bonusTargets, targetName, isLightSheet } from './_marches-logic.js';
import { commeMj } from './_table-joueurs.js'; // 4.0 (table-joueurs)

export const charsKey = (ctx) => ctx.path('/characters');
export const liveKey = (ctx) => ctx.path('/sessions/live');
export const xpJournalKey = (ctx) => ctx.path('/xp-awards?limit=60');
const bonusKey = (ctx, id) => ctx.path(`/characters/${id}/gm-bonuses`);
const sgn = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;

/** Groupe du soir (lecture réactive dans un rendu) : { list, others, source, live }. */
export function useParty(ctx) {
  const chars = ctx.use(charsKey(ctx)).data?.items || [];
  const live = (ctx.use(liveKey(ctx)).data?.items || [])[0] || null;
  const combat = ctx.use(ctx.path('/combat')).data?.current || null;
  return { ...partyFor({ chars, gmIds: gmIds(ctx), live, combat, selection: ctx.cprefs?.mjParty || null }), live };
}
/** Même calcul hors rendu (gestes, feuilles) : charge ce qui manque. */
async function partyNow(ctx) {
  const chars = ctx.store.get(charsKey(ctx))?.items || (await ctx.api.get(charsKey(ctx))).items || [];
  let live = (ctx.store.get(liveKey(ctx))?.items || null);
  if (!live) { try { live = (await ctx.api.get(liveKey(ctx))).items || []; } catch (e) { live = []; } }
  const combat = ctx.store.get(ctx.path('/combat'))?.current || null;
  return { chars, live: live[0] || null, ...partyFor({ chars, gmIds: gmIds(ctx), live: live[0] || null, combat, selection: ctx.cprefs?.mjParty || null }) };
}

/** Ce que le MJ sait de l'XP d'un personnage (fiche montrée en entier) : derive().xp ou null. */
export function xpOf(c) {
  if (!c?.sheet) return null;
  try { return derive(c.sheet).xp; } catch (e) { return null; }
}
const charLine = (ctx, c) => {
  const x = xpOf(c);
  return [c.level ? t('mj.level', { n: c.level }) : '', x && !isLightSheet(c.sheet) ? t('marches.xp.totalShort', { n: ctx.fmtNum(x.total) }) : ''].filter(Boolean).join(' · ');
};

// ------------------------------------------------------------ choix du groupe du soir
/** Le MJ choisit les personnages du soir (mémorisé dans ses préférences de campagne, sur tous ses appareils). */
export async function openPartyPicker(ctx) {
  const { chars } = await partyNow(ctx);
  const gms = gmIds(ctx);
  const active = chars.filter((c) => c.status === 'active' && !gms.has(c.ownerId));
  const sel = new Set(ctx.cprefs?.mjParty || []);
  const groups = groupByPlayer(active, (c) => c.ownerName || memberName(ctx, c.ownerId));
  const body = active.length ? `<p class="hint">${ctx.th('marches.party.pickHint')}</p>${groups.map((g) => `<fieldset class="field mh-pgroup"><legend>${esc(g.ownerName)}</legend>${g.chars.map((c) => `<label class="check"><input type="checkbox" name="pc" value="${esc(c.id)}"${sel.has(c.id) ? ' checked' : ''}><span>${esc(c.name)}<small>${esc(charLine(ctx, c))}</small></span></label>`).join('')}</fieldset>`).join('')}`
    : `<p class="muted">${ctx.th('mj.screen.noChars')}</p>`;
  return new Promise((res) => {
    const s = sheet({
      title: `${ctx.icon('users')} ${ctx.th('marches.party.pick')}`, body,
      foot: `<button type="button" class="btn ghost" data-clear>${ctx.th('marches.party.auto')}</button><button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('ui.save')}</span></button>`,
      onClose: (v) => res(v || null),
    });
    s.el.querySelector('[data-clear]').onclick = () => { ctx.setCampaignPrefs({ mjParty: null }); ctx.toast(t('marches.party.autoDone')); s.close('auto'); };
    s.el.querySelector('[data-ok]').onclick = () => {
      const ids = Array.from(s.el.querySelectorAll('input[name="pc"]:checked')).map((x) => x.value);
      ctx.setCampaignPrefs({ mjParty: ids.length ? ids : null });
      ctx.toast(ids.length ? t('marches.party.saved', { n: ids.length }) : t('marches.party.autoDone'), { type: 'ok' });
      s.close('saved');
    };
  });
}

// ------------------------------------------------------------ proposition SRD : dernier combat
/** Dernier combat de la campagne (en cours ou terminé) et XP SRD de ses créatures vaincues. */
async function lastCombatProposal(ctx, combatId) {
  try {
    const combat = combatId ? await ctx.api.get(ctx.path(`/combats/${combatId}`)) : ((await ctx.api.get(ctx.path('/combats?limit=1'))).items || [])[0];
    if (!combat) return null;
    const key = monstersKey();
    const mons = ctx.store.get(key) || await ctx.store.fetch(key, { loader: loadMergedMonsters });
    const encs = ctx.store.get(ctx.path('/entries?type=encounter&owner=me&limit=50&full=1'))?.items || [];
    const enc = encs.find((e) => e.data?.combatId === combat.id) || null;
    const p = defeatedXp(combat, indexMonsters(mons), enc);
    return p.lines.length ? { ...p, combat } : null;
  } catch (e) { return null; }
}

// ------------------------------------------------------------ attribution d'XP
/**
 * Feuille « Attribuer de l'XP ». o : { characterIds?, amount?, reason?, sessionId?, expeditionId?, combatId?, title? }.
 * Aux jalons, la feuille d'annonce de montée de niveau s'ouvre à la place. Résout la réponse du serveur ou null.
 */
export async function openXpAward(ctx, o = {}) {
  if (progressionOf(ctx.campaign?.settings) === 'milestones') return openMilestone(ctx, o);
  const { chars, list, live } = await partyNow(ctx);
  const gms = gmIds(ctx);
  const active = chars.filter((c) => c.status === 'active' && !gms.has(c.ownerId));
  const proposal = o.amount ? null : await lastCombatProposal(ctx, o.combatId);
  // personnages du combat proposé (QA MJ-09) : cochés d'office, plutôt que tout le groupe du soir
  const fought = (proposal?.combat?.order || []).filter((x) => x.kind === 'pc' && x.characterId).map((x) => x.characterId);
  const pre = new Set(o.characterIds?.length ? o.characterIds : fought.length ? fought : list.map((c) => c.id));
  const first = active.filter((c) => pre.has(c.id));
  const rest = active.filter((c) => !pre.has(c.id));
  // XP de ce combat déjà attribuée (même motif, après le début du combat) : signalée, pour ne pas la donner deux fois
  let given = null;
  if (proposal) {
    try {
      const j = (await ctx.api.get(xpJournalKey(ctx))).items || [];
      const name = String(proposal.combat.name || '').trim();
      const since = proposal.combat.createdAt || '';
      const lines = j.filter((x) => !x.removedAt && name && String(x.reason || '').trim() === name && (!since || x.createdAt >= since));
      if (lines.length) given = { n: lines.length, at: lines[0].createdAt };
    } catch (e) { given = null; }
  }
  let sessions = [];
  try { sessions = ((await ctx.api.get(ctx.path('/entries?type=session&limit=12'))).items || []); } catch (e) { sessions = []; }
  const sessionId = o.sessionId || live?.id || '';
  const row = (c) => `<li class="mh-xrow" data-key="x-${esc(c.id)}"><label class="check"><input type="checkbox" name="pc" value="${esc(c.id)}"${pre.has(c.id) ? ' checked' : ''}><span>${esc(c.name)}<small>${esc([c.ownerName || memberName(ctx, c.ownerId), charLine(ctx, c)].filter(Boolean).join(' · '))}</small></span></label>
      <label class="sr" for="mh-xa-${esc(c.id)}">${ctx.th('marches.xp.amountFor', { name: c.name })}</label><input id="mh-xa-${esc(c.id)}" class="mh-xamt" name="amt-${esc(c.id)}" type="number" inputmode="numeric" min="-100000" max="100000" step="1" value="${esc(o.amount ?? '')}" placeholder="XP"></li>`;
  const prop = proposal ? `<div class="banner mh-prop" data-key="prop" role="note">${ctx.icon('mjSwords')}<div class="grow"><b>${ctx.th('marches.xp.proposal', { name: proposal.combat.name || t('marches.rep.combat'), n: ctx.fmtNum(proposal.total) })}</b>
      <div class="small">${esc(proposal.lines.map((l) => `${l.name}${l.n > 1 ? ` ×${l.n}` : ''} (${ctx.fmtNum(l.xp)} XP)`).join(', '))}${proposal.unknown ? ` · ${esc(t('marches.xp.unknown', { n: proposal.unknown }))}` : ''}</div>
      <p class="hint">${ctx.th('marches.xp.proposalHint')}</p>${given ? `<p class="small"><span class="pill warn">${ctx.icon('warn')}${ctx.th('marches.xp.already', { n: given.n, date: ctx.fmtDate ? ctx.fmtDate(given.at) : String(given.at).slice(0, 10) })}</span></p>` : ''}</div>
      <div class="row wrap mh-propb"><button type="button" class="btn sm" data-use="${proposal.total}">${ctx.th('marches.xp.useEach', { n: ctx.fmtNum(proposal.total) })}</button><button type="button" class="btn sm" data-share="${proposal.total}">${ctx.th('marches.xp.useShare', { n: ctx.fmtNum(proposal.total) })}</button></div></div>` : '';
  const body = `<form class="stack" novalidate data-key="xpf">${prop}
    <div class="row mh-xall"><div class="field grow"><label for="mh-xp-all">${ctx.th('marches.xp.each')}</label><input id="mh-xp-all" name="all" type="number" inputmode="numeric" min="-100000" max="100000" step="1" value="${esc(o.amount ?? '')}" autofocus></div></div>
    <p class="hint">${ctx.th('marches.xp.eachHint')}</p>
    ${first.length ? `<ul class="list mh-xlist" aria-label="${ctx.th('marches.xp.who')}">${first.map(row).join('')}</ul>` : `<p class="muted small">${ctx.th('marches.party.none')}</p>`}
    ${rest.length ? `<details class="mh-xmore"><summary>${ctx.th('marches.party.others', { n: rest.length })}</summary><ul class="list mh-xlist">${rest.map(row).join('')}</ul></details>` : ''}
    <div class="form"><div class="field full"><label for="mh-xp-reason">${ctx.th('marches.xp.reason')}</label><input id="mh-xp-reason" name="reason" maxlength="200" value="${esc(o.reason || '')}" placeholder="${ctx.th('marches.xp.reasonPh')}" autocomplete="off"></div>
      <div class="field full"><label for="mh-xp-sess">${ctx.th('marches.xp.session')}</label><select id="mh-xp-sess" name="session"><option value="">${ctx.th('marches.xp.noSession')}</option>${sessions.map((x) => `<option value="${esc(x.id)}"${x.id === sessionId ? ' selected' : ''}>${esc(x.title)}${x.data?.status === 'live' ? ` · ${esc(t('marches.xp.live'))}` : ''}</option>`).join('')}</select></div></div>
    <p class="xsmall muted">${ctx.th(ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.xp.srdNote' : 'marches.xp.srdNote')}</p><div class="form-err" role="alert"></div></form>`;
  return new Promise((res) => {
    let result = null;
    const s = sheet({
      title: `${ctx.icon('star')} ${ctx.th(o.title ? 'marches.xp.titleFor' : 'marches.xp.title', { title: o.title || '' })}`, body, wide: true, cls: 'mh-xp',
      foot: `<button type="button" class="btn ghost" data-close>${ctx.th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${ctx.icon('check')}<span>${ctx.th('marches.xp.award')}</span></button>`,
      onClose: () => res(result),
    });
    const all = s.el.querySelector('#mh-xp-all');
    const amts = () => Array.from(s.el.querySelectorAll('.mh-xamt'));
    all.addEventListener('input', () => { for (const x of amts()) x.value = all.value; });
    s.el.querySelector('[data-use]')?.addEventListener('click', (ev) => { all.value = ev.currentTarget.dataset.use; all.dispatchEvent(new Event('input')); all.focus(); });
    // partage du total entre les personnages cochés (arrondi à l'entier inférieur) : le SRD ne fixe pas de règle, le MJ choisit
    s.el.querySelector('[data-share]')?.addEventListener('click', (ev) => {
      const n = s.el.querySelectorAll('input[name="pc"]:checked').length || 1;
      all.value = String(Math.floor(Number(ev.currentTarget.dataset.share) / n)); all.dispatchEvent(new Event('input')); all.focus();
    });
    const ok = s.el.querySelector('[data-ok]');
    ok.onclick = async () => {
      const err = (m) => { s.el.querySelector('.form-err').textContent = m; };
      const awards = Array.from(s.el.querySelectorAll('input[name="pc"]:checked')).map((x) => ({ characterId: x.value, amount: Math.trunc(Number(s.el.querySelector(`[name="amt-${CSS.escape(x.value)}"]`)?.value)) }));
      if (!awards.length) { err(t('marches.xp.needOne')); return; }
      if (awards.some((a) => !Number.isFinite(a.amount) || !a.amount)) { err(t('marches.xp.needAmount')); return; }
      ok.disabled = true;
      try {
        const r = await ctx.api.post(ctx.path('/xp-awards'), { awards, reason: s.el.querySelector('[name="reason"]').value.trim(), sessionId: s.el.querySelector('[name="session"]').value || undefined, expeditionId: o.expeditionId || undefined }, { queue: false, label: 'xp' });
        result = r;
        ctx.store.invalidate(charsKey(ctx));
        ctx.store.invalidate(xpJournalKey(ctx), { exact: true });
        s.close(true);
        const text = t('marches.xp.done', { list: r.items.map((x) => `${x.name} ${sgn(x.amount)}`).join(', ') });
        const undo = async () => { for (const x of r.items) { try { await ctx.api.del(ctx.path(`/xp-awards/${x.id}`), { queue: false }); } catch (e) { /* déjà retirée */ } } ctx.store.invalidate(charsKey(ctx)); ctx.store.invalidate(xpJournalKey(ctx), { exact: true }); };
        ctx.pushUndo(t('marches.xp.undoLabel'), undo);
        ctx.toast(text, { type: 'ok', action: { label: t('mj.undo'), run: undo } });
        ctx.play?.('ok');
        const up = r.items.filter((x) => x.levelUpAvailable).map((x) => x.name);
        if (up.length) ctx.announce(t('marches.xp.levelUp', { list: up.join(', ') }));
      } catch (e) { ok.disabled = false; err(e.message); }
    };
  });
}

/** Aux jalons : le MJ annonce une montée de niveau (notification aux joueurs ; aucune écriture dans les fiches). */
export async function openMilestone(ctx, o = {}) {
  const { chars, list } = await partyNow(ctx);
  const gms = gmIds(ctx);
  const active = chars.filter((c) => c.status === 'active' && !gms.has(c.ownerId));
  const pre = new Set(o.characterIds?.length ? o.characterIds : list.map((c) => c.id));
  const v = await ctx.form({
    title: t('marches.ms.title'),
    intro: `<p class="hint">${ctx.th('marches.ms.intro')}</p>`,
    fields: [...active.map((c) => ({ id: 'pc_' + c.id, label: `${c.name} · ${c.ownerName || memberName(ctx, c.ownerId)}${c.level ? ` · ${t('mj.level', { n: c.level })}` : ''}`, type: 'checkbox', value: pre.has(c.id), full: true })),
      { id: 'note', label: t('marches.ms.note'), maxlength: 200, full: true, value: o.reason || '', placeholder: t('marches.ms.notePh') }],
    ok: t('marches.ms.ok'),
    validate: (x) => (active.some((c) => x['pc_' + c.id]) ? '' : t('marches.xp.needOne')),
  });
  if (!v) return null;
  const ids = active.filter((c) => v['pc_' + c.id]).map((c) => c.id);
  const r = await ctx.api.post(ctx.path('/milestones'), { characterIds: ids, note: v.note }, { queue: false, label: 'xp' });
  ctx.toast(t('marches.ms.done', { n: r.items.length }), { type: 'ok' });
  return r;
}

/** Journal des attributions d'XP (MJ) : par lot, avec retrait d'une ligne saisie par erreur. */
export async function openXpJournal(ctx) {
  // XP inscrite par les joueurs eux-mêmes (audit 2.0, M-4) : visible du MJ sous ses attributions
  const players = (list) => (list?.length ? `<h3 class="mh-jh">${ctx.th('marches.xp.playerChanges')}</h3><ul class="list mh-journal">${list.map((x, i) => `<li data-key="p-${i}"><span class="grow">${esc(x.characterName)} <b class="num">${esc(sgn(x.amount))} XP</b>${x.reason ? ` · ${esc(x.reason)}` : ''}<br><span class="s">${x.at ? esc(ctx.fmtRel(x.at)) : ''}</span></span></li>`).join('')}</ul>` : '');
  let extra = [];
  const draw = (items) => {
    if (!items.length) return `<p class="muted">${ctx.th('marches.xp.journalEmpty')}</p>${players(extra)}`;
    const batches = [];
    for (const a of items) { const b = batches.find((x) => x.id === a.batchId); if (b) b.items.push(a); else batches.push({ id: a.batchId, at: a.createdAt, reason: a.reason, by: a.actorName, items: [a] }); }
    return `<ul class="list mh-journal">${batches.map((b) => `<li data-key="b-${esc(b.id)}" class="mh-jb"><div class="grow"><span class="t">${esc(b.reason || t('marches.xp.noReason'))}</span><br><span class="s">${esc(ctx.fmtRel(b.at))} · ${esc(b.by || '')}</span>
      <ul class="mh-jl">${b.items.map((a) => `<li data-key="a-${esc(a.id)}"${a.removedAt ? ' class="removed"' : ''}><span class="grow">${esc(a.characterName)} <b class="num">${esc(sgn(a.amount))} XP</b>${a.removedAt ? ` <span class="pill line">${ctx.th('marches.xp.removed')}</span>` : ''}</span>${a.removedAt ? '' : `<button type="button" class="iconbtn sm" data-rm="${esc(a.id)}" data-name="${esc(a.characterName)}" data-n="${a.amount}" aria-label="${ctx.th('marches.xp.remove', { name: a.characterName, n: sgn(a.amount) })}">${ctx.icon('trash')}</button>`}</li>`).join('')}</ul></div></li>`).join('')}</ul>${players(extra)}`;
  };
  const load = async () => { const r = await ctx.api.get(xpJournalKey(ctx)); extra = r.playerChanges || []; return r.items || []; };
  let items = [];
  try { items = await load(); } catch (e) { items = []; }
  const s = sheet({ title: `${ctx.icon('scroll')} ${ctx.th('marches.xp.journal')}`, body: draw(items), wide: true, cls: 'mh-xpj' });
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-rm]');
    if (!b) return;
    if (!(await ctx.confirm(t('marches.xp.removeQ', { name: b.dataset.name, n: sgn(Number(b.dataset.n)) }), { danger: true, ok: t('marches.xp.removeOk') }))) return;
    try {
      await ctx.api.del(ctx.path(`/xp-awards/${b.dataset.rm}`), { queue: false });
      ctx.store.invalidate(charsKey(ctx));
      ctx.toast(t('marches.xp.removedToast', { name: b.dataset.name }), { type: 'ok' });
      s.setBody(draw(await load()));
    } catch (e) { ctx.toast(e.message, { type: 'warn' }); }
  });
  return s;
}

// ------------------------------------------------------------ bonus du MJ et fiche d'un PJ vue par le MJ
const gmTargets = () => bonusTargets('gm', { skills: SKILLS });
function bonusesHtml(ctx, items) {
  if (!items.length) return `<p class="muted small">${ctx.th('marches.bonus.none')}</p>`;
  return `<ul class="list mh-bonuses">${items.map((b) => { const n = targetName(b.target, gmTargets()); return `<li data-key="gb-${esc(b.id)}"><span class="grow"><span class="t">${esc(ctx.termText(n.en, n.fr))} <b class="num">${esc(/^speed/.test(b.target) ? ctx.dist(Number(b.value) || 0, { sign: true }) : sgn(Number(b.value)))}</b></span><br><span class="s">${esc([b.label, b.note, b.at ? ctx.fmtRel(b.at) : ''].filter(Boolean).join(' · '))}</span></span>
    <button type="button" class="iconbtn sm" data-brm="${esc(b.id)}" aria-label="${ctx.th('marches.bonus.remove', { name: ctx.termText(n.en, n.fr) })}">${ctx.icon('trash')}</button></li>`; }).join('')}</ul>`;
}
function bonusFormHtml(ctx) {
  const opts = gmTargets();
  const groups = [['base', 'marches.bonus.g.base'], ['speed', 'marches.bonus.g.speed'], ['save', 'marches.bonus.g.save'], ['skill', 'marches.bonus.g.skill'], ['passive', 'marches.bonus.g.passive']];
  return `<form class="form mh-bform" data-key="bform" novalidate><div class="field"><label for="mh-b-target">${ctx.th('marches.bonus.target')}</label><select id="mh-b-target" name="target">${groups.map(([g, k]) => `<optgroup label="${ctx.th(k)}">${opts.filter((x) => x.group === g).map((x) => `<option value="${esc(x.id)}">${esc(ctx.termText(x.en, x.fr))}</option>`).join('')}</optgroup>`).join('')}</select></div>
    <div class="field"><label for="mh-b-value">${ctx.th('marches.bonus.value')}</label><input id="mh-b-value" name="value" type="number" inputmode="numeric" min="-100" max="100" step="1" placeholder="+2" required></div>
    <div class="field full"><label for="mh-b-label">${ctx.th('marches.bonus.label')}</label><input id="mh-b-label" name="label" maxlength="80" placeholder="${ctx.th('marches.bonus.labelPh')}" autocomplete="off"></div>
    <div class="field full"><label for="mh-b-note">${ctx.th('marches.bonus.note')}</label><input id="mh-b-note" name="note" maxlength="300" autocomplete="off"></div>
    <div class="row full"><button type="submit" class="btn primary">${ctx.icon('plus')}<span>${ctx.th('marches.bonus.add')}</span></button></div><div class="form-err full" role="alert"></div></form>`;
}

/** Fiche d'un personnage joueur vue par le MJ : ce que son joueur lui montre, son XP, ses bonus du MJ, gestes. */
export async function openCharacterGm(ctx, c) {
  const full = !!c.sheet;
  let d = null;
  if (full) { try { d = derive(c.sheet); } catch (e) { d = null; } }
  const light = full && isLightSheet(c.sheet);
  const xp = d && !light ? d.xp : null;
  const ms = progressionOf(ctx.campaign?.settings) === 'milestones';
  const stats = d ? `<div class="kv mh-kv"><div><span>${ctx.th('mj.hp')}</span><b class="num">${d.hp.current}/${d.hp.max}${d.hp.temp ? ` +${d.hp.temp}` : ''}</b></div><div><span>${ctx.th('mj.ac')}</span><b class="num">${d.ac}</b></div>
      <div><span>${ctx.th('mj.passive.perception')}</span><b class="num">${light ? '—' : d.passive.perception}</b></div><div><span>${ctx.th('mj.passive.insight')}</span><b class="num">${light ? '—' : d.passive.insight}</b></div>
      ${xp && !ms ? `<div><span>XP</span><b class="num">${ctx.fmtNum(xp.total)}${xp.next ? ` / ${ctx.fmtNum(xp.next)}` : ''}</b></div>` : ''}</div>
      ${xp && !ms && xp.levelUpAvailable ? `<p class="banner ok small">${ctx.icon('star')}<span>${ctx.th('marches.xp.levelUpOne', { level: xp.xpLevel })}</span></p>` : ''}`
    : `<p class="hint">${ctx.icon('eyeoff')} ${ctx.th('mj.screen.partialHint')}</p>`;
  // 2.8 (J7) : chronique (selon le partage choisi par le joueur) et fiche complète imprimable (fiche partagée en entier)
  const chronLink = moduleOn('chronique') && c.access !== 'name' ? `<a class="btn ghost" href="${esc(chronicleHref(ctx, c.id))}" data-close-go>${ctx.icon('hourglass')}<span>${ctx.th('chr.title')}</span></a>` : '';
  const body = (items) => `<p class="small muted">${esc([c.ownerName || memberName(ctx, c.ownerId), c.level ? t('mj.level', { n: c.level }) : ''].filter(Boolean).join(' · '))}</p>${stats}
    <div class="row wrap mh-pjtools"><button type="button" class="btn" data-xp>${ctx.icon('star')}<span>${ctx.th(ms ? 'marches.ms.short' : 'marches.xp.short')}</span></button>${chronLink}${full ? `<a class="btn ghost" href="${esc(printHref(ctx, 'fiche', c.id))}" data-close-go>${ctx.icon('printer')}<span>${ctx.th('pr.btn.fiche')}</span></a>` : ''}
      <button type="button" class="btn ghost" data-frise>${ctx.icon('hourglass')}<span>${ctx.th('jf.frise.open')}</span></button><button type="button" class="btn ghost" data-inconnus>${ctx.icon('gift')}<span>${ctx.th('jf.u.open')}</span></button></div>
    <h3 class="mj-sub">${ctx.th('marches.bonus.title')}</h3><p class="hint">${ctx.th('marches.bonus.hint')}</p>${items === null ? `<p class="muted">${ctx.th('mj.loading')}</p>` : bonusesHtml(ctx, items)}${bonusFormHtml(ctx)}`;
  const s = sheet({ title: `${ctx.icon('user')} ${esc(c.name)}`, body: body(null), wide: true, cls: 'mh-pj' });
  let items = [];
  const reload = async () => { try { items = (await ctx.api.get(bonusKey(ctx, c.id))).items || []; } catch (e) { items = []; } s.setBody(body(items)); };
  await reload();
  s.el.addEventListener('click', async (ev) => {
    const link = ev.target.closest('[data-close-go]');
    if (link) { ev.preventDefault(); s.close(); go(link.getAttribute('href')); return; } // la feuille se ferme, puis l'écran change
    if (ev.target.closest('[data-xp]')) { s.close(); await openXpAward(ctx, { characterIds: [c.id] }); return; }
    // 3.1 (lot 5) : frise de la fiche (JO5, selon ce que le joueur montre) et objets inconnus (JO11), chargées à la demande
    if (ev.target.closest('[data-frise]')) { (await chargerAuGeste('views/_fiche-frise.js', () => import('./_fiche-frise.js'))).openFrise(ctx, c); return; }
    if (ev.target.closest('[data-inconnus]')) { (await chargerAuGeste('views/_objets-inconnus.js', () => import('./_objets-inconnus.js'))).openInconnus(ctx, c); return; }
    const rm = ev.target.closest('[data-brm]');
    if (rm) {
      const b = items.find((x) => x.id === rm.dataset.brm);
      if (!b) return;
      const n = targetName(b.target, gmTargets());
      if (!(await ctx.confirm(t('marches.bonus.removeQ', { name: ctx.termText(n.en, n.fr), n: sgn(Number(b.value)), who: c.name }), { danger: true, ok: t('marches.bonus.removeOk') }))) return;
      try {
        await ctx.api.del(ctx.path(`/characters/${c.id}/gm-bonuses/${b.id}`), { queue: false });
        ctx.store.invalidate(charsKey(ctx));
        ctx.toast(t('marches.bonus.removed', { name: c.name }), { type: 'ok' });
        await reload();
      } catch (e) { ctx.toast(e.message, { type: 'warn' }); }
    }
  });
  s.el.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target.closest('form.mh-bform');
    if (!f) return;
    const errEl = f.querySelector('.form-err');
    const value = Math.trunc(Number(f.value.value));
    if (!Number.isFinite(value) || !value) { errEl.textContent = t('marches.bonus.needValue'); f.value.focus(); return; }
    const btn = f.querySelector('[type="submit"]'); btn.disabled = true;
    try {
      await ctx.api.post(bonusKey(ctx, c.id), { target: f.target.value, value, label: f.label.value.trim() || undefined, note: f.note.value.trim() }, { queue: false, label: 'bonus' });
      ctx.store.invalidate(charsKey(ctx));
      ctx.toast(t('marches.bonus.added', { name: c.name }), { type: 'ok' });
      await reload();
    } catch (e) { btn.disabled = false; errEl.textContent = e.message; }
  });
  return s;
}

// ------------------------------------------------------------ gestes accessibles partout (bilan de combat, rapport…)
registerGlobalActions({
  /** <button data-a="mh-xp-award" data-ids="id1,id2" data-amount="450" data-reason="…" data-combat="…" data-expedition="…"> */
  'mh-xp-award': (el, ctx) => {
    // 4.0 (table-joueurs) : dans une campagne tenue par les joueurs, tout joueur déclare l'XP du groupe
    if (ctx.role !== 'gm' && !commeMj(ctx, 'xp')) return;
    const ds = el?.dataset || {};
    return openXpAward(ctx, { characterIds: ds.ids ? ds.ids.split(',').filter(Boolean) : undefined, amount: ds.amount ? Number(ds.amount) : undefined, reason: ds.reason || '', combatId: ds.combat || undefined, expeditionId: ds.expedition || undefined, sessionId: ds.session || undefined });
  },
  'mh-pj-open': async (el, ctx) => {
    if (ctx.role !== 'gm') return;
    const c = (ctx.store.get(charsKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
    if (c) await openCharacterGm(ctx, c);
  },
});
