/* Écran du MJ (MJ seulement) : tout sur un écran, PC d'abord, utilisable sur tablette.
   Initiative en cours (lecture, tour suivant / précédent, lien vers le combat complet de l'équipe « soirée »),
   état des personnages selon ce que chaque joueur montre au MJ, boîte « Au MJ » (non lues), révélations prêtes,
   rencontres prêtes à lancer, notes de préparation et liste de la prochaine session, compendium SRD rapide.
   2.0 (chantier H) : personnages du groupe du soir seulement (présents de la soirée ou du combat, sinon choisis par le
   MJ, sinon un par joueur ; QA B-13), regroupés par joueur ; suivi léger sans Perception ni Intuition inventées (B-18) ;
   XP (attribution, journal) ou jalons ; fiche d'un PJ vue par le MJ avec ses bonus du MJ ; écran de table (jetons).
   Outils de table (_mj-outils.js) : minuteur, monnaie (conversion, partage, poids), compteurs du MJ.
   Temps qui passe (_temps.js) : heure, lumière, météo, torches et sorts à durée.
   2.2 (vues personnalisées, _vues.js) : le MJ range ses panneaux comme il veut (ordre, taille, masqués, grille ou
   colonnes) dans plusieurs vues ; sans réglage, l'écran par défaut (tous les panneaux, trois colonnes au PC).
   2.3 (lot « Soirée de jeu ») : panneau « Demandes de jet » (_jets.js) : demander un jet, suivre les réponses, « Qui
   remarque ? ».
   2.9 (M10) : panneau « Scène en cours » (_scenes-live.js) : la scène du plan de séance de la soirée et ses gestes.
   3.0 (lot 4, MJ1) : panneau « Régie » (_regie.js) : ce que montre l'écran de table et ce qu'il montrera ensuite. */
import { logbookPanel } from './_carnet-bord.js'; // 3.2 (lot 10, MJ7) : carnet de bord de la session
import { derive } from '../../../shared/rules/character.js';
import { getClass } from '../../../shared/rules/classes.js';
import { CONDITIONS } from '../../../shared/i18n-terms.js';
import { termText } from '../core/i18n.js';
import { isGm, gmOnly, skel, head, skelLines, errBox, memberName, hasView, pzAction } from './_mj.js';
import { revealHandout, launchEncounter, boxState, qUnread, qOpen, checklistKey, checklistHtml, checklistToggle, checklistAdd, srdResults, srdSheet } from './_mj-flows.js';
import { totalXp, indexMonsters } from './_mj-enc.js';
import { useMonsters } from './_mj.js';
import { useParty, openPartyPicker, openXpAward, openXpJournal } from './_mj-pj.js';
import { tvPanelBody, tvActions, tvForms } from './_mj-tv.js';
import { regiePanelBody, regieActions, regieForms } from './_regie.js'; // 3.0 (lot 4, MJ1) : régie de l'écran de table
import { lastBilanButton } from './_mj-bilan.js';
import { groupByPlayer, isLightSheet, progressionOf } from './_marches-logic.js';
import { srdApi } from '../core/ruleset.js';
import { outilsBody, outilsActions, outilsForms } from './_mj-outils.js';
import { tempsCard, tempsActions } from './_temps.js';
import { firstStepsMini } from './_aide.js';
import { srdRef } from './_peek.js';
import { activePage, slotFrame, gridAttrs, isFolded } from '../core/dashboard.js';
import { gmRequestsHtml, noticeHtml, jetsForms } from './_jets.js';
import { pollPanelHtml } from './_sondage.js'; // sondage éclair (2.8, J8)
import { currentBody as scenePanelBody, liveActions as sceneActions } from './_scenes-live.js'; // scène en cours (2.9, M10)
import { MJ, layoutOf, headButtons, viewTabs, editBar, editingLine, gripHelp, layoutActions, layoutKeys, installLayoutDrag } from './_vues.js';
import { panelOn } from '../core/modules.js';
// 3.0 (UX3) : grille libre (places en cases, souris et clavier) ; à la tablette et au téléphone, ordre de lecture
import { settle, flowOrder, freeRows } from '../../../shared/grille-libre.js';
import { installFreeDrag } from './_grille-libre-ui.js';
import { tier } from '../core/mise-en-page.js';
import { sceneOffer, sceneOfferActions } from './_offre-scene.js';
// 2.6 (M13, plusieurs MJ) : notes partagées entre MJ et sorties à venir (« Mes sorties » / « Toutes ») dans le panneau
// « Préparation »
import { upcomingOutings, campaignToday, leadNow } from './_equipe-mj-logic.js';
import { leadOf } from '../../../shared/gmteam.js';
import { gmIds, fmtSlot } from './_mj.js';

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
      // bilan du dernier combat terminé, rouvrable (QA MJ-11)
      body = `<p class="muted">${th('mj.screen.noCombat')}</p><div class="row">${lastBilanButton(ctx)}${link(ctx, 'rencontres', 'mj.screen.toEncounters')}</div>`;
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

// ------------------------------------------------------------ personnages (groupe du soir, B-13 ; suivi léger, B-18)
function charCard(ctx, c) {
  const { esc, th } = ctx;
  let d = null;
  if (c.sheet) { try { d = derive(c.sheet); } catch (e) { d = null; } }
  // suivi léger : pas de caractéristiques, donc ni Perception ni Intuition calculées (QA B-18)
  const light = !!c.sheet && isLightSheet(c.sheet);
  const hp = c.sheet?.hp;
  const pct = hp?.max ? Math.max(0, Math.min(100, Math.round((100 * hp.current) / hp.max))) : 0;
  const conds = (c.sheet?.conditions || c.conditions || []).map(condName).filter(Boolean);
  const xp = d && !light && progressionOf(ctx.campaign?.settings) === 'xp' ? d.xp : null;
  const stats = d ? `<div class="mj-stats"><span title="${th('mj.ac')}"><small>${th('mj.ac')}</small><b>${d.ac}</b></span><span title="${th('mj.passive.perception')}"><small>${th('mj.passive.perceptionShort')}</small><b>${light ? '—' : d.passive?.perception ?? '—'}</b></span><span title="${th('mj.passive.insight')}"><small>${th('mj.passive.insightShort')}</small><b>${light ? '—' : d.passive?.insight ?? '—'}</b></span>${xp ? `<span title="XP"><small>XP</small><b>${ctx.fmtNum(xp.total)}</b></span>` : ''}</div>` : '';
  const hpHtml = hp ? `<div class="row between nowrap"><span class="num"><b>${hp.current}</b>/${hp.max}${hp.temp ? ` +${hp.temp}` : ''} ${th('mj.hp')}</span><span class="pill ${HP_TONE[c.hpState] || ''}">${th('mj.hpState.' + (c.hpState || 'unhurt'))}</span></div><div class="bar ${pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : ''}" role="meter" aria-label="${th('mj.hp')} ${esc(c.name)}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}"><i style="width:${pct}%"></i></div>`
    : c.hpState ? `<span class="pill ${HP_TONE[c.hpState] || ''}">${th('mj.hpState.' + c.hpState)}</span>` : '';
  return `<li data-key="c-${esc(c.id)}"><div class="row between nowrap"><span class="grow"><b>${esc(c.name)}</b>${xp?.levelUpAvailable ? ` <span class="pill ok" title="${th('marches.xp.levelUpOne', { level: xp.xpLevel })}">${ctx.icon('star')}${th('marches.xp.levelUpShort')}</span>` : ''}</span>${c.access !== 'full' && c.access !== 'owner' ? `<span class="pill line" title="${th('mj.screen.partialHint')}">${ctx.icon('eyeoff')}${th('mj.screen.partial')}</span>` : ''}
      <button type="button" class="iconbtn sm bordered" data-a="mh-pj-open" data-id="${esc(c.id)}" aria-label="${th('marches.pj.open', { name: c.name })}" title="${th('marches.pj.open', { name: c.name })}">${ctx.icon('more')}</button></div>
    <div class="small muted">${esc([classLine(c), c.level && (c.classes || []).length !== 1 ? ctx.t('mj.level', { n: c.level }) : ''].filter(Boolean).join(' · '))}</div>${hpHtml}${stats}${conds.length ? `<div class="chips mj-conds">${conds.map((x) => `<span class="pill warn">${esc(x)}</span>`).join('')}</div>` : ''}</li>`;
}
function partyPanel(ctx) {
  const { esc, th } = ctx;
  const q = ctx.use(ctx.path('/characters'));
  const party = useParty(ctx);
  const ms = progressionOf(ctx.campaign?.settings) === 'milestones';
  let body;
  if (q.loading) body = skelLines(3);
  else if (q.error) body = errBox(ctx, q.error);
  else if (!party.list.length && !party.others.length) body = `<p class="muted">${th('mj.screen.noChars')}</p>`;
  else {
    // regroupés par joueur (un joueur peut avoir plusieurs personnages en West Marches)
    const groups = groupByPlayer(party.list, (c) => c.ownerName || memberName(ctx, c.ownerId));
    body = `<p class="small mh-psrc" data-key="psrc">${ctx.icon(party.source === 'present' ? 'mjFlag' : party.source === 'selected' ? 'check' : 'users')} ${th('marches.party.src.' + party.source, { n: party.list.length })}</p>
      ${groups.map((g) => `<section class="mh-pg" data-key="g-${esc(g.ownerId)}" aria-label="${esc(g.ownerName)}">${groups.length > 1 || g.chars.length > 1 ? `<h3 class="mh-pgh">${esc(g.ownerName)}</h3>` : ''}<ul class="mj-party">${g.chars.map((c) => charCard(ctx, c)).join('')}</ul></section>`).join('')}
      ${party.others.length ? `<details class="mh-others" data-key="others"><summary>${th('marches.party.others', { n: party.others.length })}</summary><ul class="list">${party.others.map((c) => `<li data-key="o-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}</span> <span class="s">${esc([c.ownerName || memberName(ctx, c.ownerId), c.level ? ctx.t('mj.level', { n: c.level }) : ''].filter(Boolean).join(' · '))}</span></span><button type="button" class="iconbtn sm" data-a="mh-pj-open" data-id="${esc(c.id)}" aria-label="${th('marches.pj.open', { name: c.name })}">${ctx.icon('more')}</button></li>`).join('')}</ul></details>` : ''}`;
  }
  const tools = `<span class="row nowrap mh-ptools"><button type="button" class="btn sm" data-a="mh-party-pick">${ctx.icon('users')}<span>${th('marches.party.pickShort')}</span></button><button type="button" class="btn sm primary" data-a="mh-xp-award">${ctx.icon('star')}<span>${th(ms ? 'marches.ms.short' : 'marches.xp.short')}</span></button>${ms ? '' : `<button type="button" class="iconbtn sm bordered" data-a="mh-xp-journal" aria-label="${th('marches.xp.journal')}" title="${th('marches.xp.journal')}">${ctx.icon('scroll')}</button>`}</span>`;
  return panel(ctx, 'party', 'users', 'mj.screen.party', body, tools);
}

// ------------------------------------------------------------ écran de table (jetons « affichage »)
function tvPanel(ctx) { return panel(ctx, 'tv', 'mjScreen', 'marches.tv.title', tvPanelBody(ctx)); }
// 3.0 (lot 4, MJ1) : régie (miniature en direct, file de ce qui sera montré, écran noir, minuteur, PNJ qui parle)
function regiePanel(ctx) { return panel(ctx, 'regie', 'mjScreen', 'cin.rg.title', regiePanelBody(ctx)); }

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
    body = list.length ? `<ul class="list">${list.slice(0, 6).map((e) => `<li data-key="e-${esc(e.id)}"><span class="grow"><span class="t">${esc(e.title)}</span><br><span class="s">${(e.data?.monsters || []).map((m) => { const r = m.srd ? byId.get(m.srd) : null; return `${esc(m.count)}× ${r ? srdRef(ctx, 'monstre', r.id, esc(m.name), { link: false }) : esc(m.name)}`; }).join(', ')}${mq.data ? ` · ${ctx.fmtNum(totalXp(e.data?.monsters, byId))} XP` : ''}</span></span><button type="button" class="btn sm primary" data-a="mj-launch" data-id="${esc(e.id)}">${ctx.icon('mjSwords')}<span>${th('mj.enc.launch')}</span></button></li>`).join('')}</ul>`
      : `<p class="muted">${th('mj.screen.noEncounters')}</p>`;
  }
  return panel(ctx, 'enc', 'mjSwords', 'mj.screen.encounters', body, hlink(ctx, 'rencontres'));
}

// ------------------------------------------------------------ préparation
function prepPanel(ctx) {
  const { esc, th } = ctx;
  const notes = ctx.use(ctx.path('/entries?type=note&owner=me&tag=prep&withChildren=1&limit=6'));
  // 2.6 (M13) : notes de préparation « Tous les MJ » des autres MJ, avec leur auteur
  const shared = ctx.use(ctx.path('/entries?type=note&visibility=gm&tag=prep&withChildren=1&limit=12'));
  const ck = ctx.use(checklistKey(ctx));
  const entry = ck.data?.items?.[0] || null;
  const gms = gmIds(ctx);
  const others = (shared.data?.items || []).filter((e) => e.ownerId !== ctx.me?.id && gms.has(e.ownerId));
  const all = [...(notes.data?.items || []), ...others].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 5);
  const list = notes.loading ? skelLines(2) : notes.error ? errBox(ctx, notes.error) : all.length
    ? `<ul class="list">${all.map((e) => `<li data-key="n-${esc(e.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'preparation', params: { n: e.id } }))}"><span class="t">${esc(e.title)}</span><span class="s">${e.ownerId !== ctx.me?.id ? `${th('gmt.by', { name: e.ownerName || memberName(ctx, e.ownerId) })} · ` : e.visibility === 'gm' ? `${th('gmt.vis.gm')} · ` : ''}${esc(e.excerpt || '')}</span></a></li>`).join('')}</ul>`
    : `<p class="muted small">${th('mj.prep.none')}</p>`;
  const body = `<h3 class="mj-sub">${th('mj.prep.checklist')}</h3>${ck.loading ? skelLines(1) : checklistHtml(ctx, entry, { compact: true })}
    <form class="row nowrap mj-add" data-form="mj-check-add"><label class="sr" for="mj-ck-new">${th('mj.prep.checkAdd')}</label><input id="mj-ck-new" name="text" maxlength="300" placeholder="${th('mj.prep.checkPh')}" data-keep="1" required><button type="submit" class="iconbtn bordered" aria-label="${th('mj.prep.checkAdd')}">${ctx.icon('plus')}</button></form>
    <h3 class="mj-sub">${th('mj.prep.notes')}</h3>${list}${outingsHtml(ctx)}`;
  return panel(ctx, 'prep', 'scroll', 'mj.screen.prep', body, hlink(ctx, 'preparation'));
}
/** 2.6 (M13) : sorties à venir et qui les mène ; « Mes sorties » ne garde que celles que je mène. */
function outingsHtml(ctx) {
  const { esc, th } = ctx;
  if (!hasView('expeditions')) return '';
  const q = ctx.use(ctx.path('/entries?type=expedition&limit=100&full=1'));
  const mine = ctx.ui.gtMine === true;
  const today = campaignToday(ctx.campaign?.settings);
  const members = ctx.campaign?.members || [];
  const list = upcomingOutings(q.data?.items || [], { today, mine, userId: ctx.me?.id });
  const who = (e) => {
    const lead = leadOf(e.data);
    if (!lead) return th('gmt.noLeadShort');
    const active = leadNow(e, { members, today });
    const name = memberName(ctx, lead.userId);
    return lead.guest ? `${th('gmt.guestShort', { name })}${active ? '' : ` (${th('gmt.outOfPeriod')})`}` : th('gmt.leadShort', { name });
  };
  const filter = `<div class="seg sm gt-filter" role="radiogroup" aria-label="${th('gmt.filter')}"><label><input type="radio" name="gt-mf" value="all" data-a="gt-filter"${mine ? '' : ' checked'}><span>${th('gmt.filter.all')}</span></label><label><input type="radio" name="gt-mf" value="mine" data-a="gt-filter"${mine ? ' checked' : ''}><span>${th('gmt.filter.mine')}</span></label></div>`;
  const items = q.loading ? skelLines(2) : q.error ? errBox(ctx, q.error) : list.length
    ? `<ul class="list gt-upcoming">${list.map((e) => `<li data-key="o-${esc(e.id)}"><a class="li-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'expeditions' }))}"><span class="t">${esc(e.title)}</span><span class="s">${e.data?.date ? `${esc(fmtSlot(ctx, e.data.date, e.data.time))} · ` : ''}${esc(who(e))}</span></a></li>`).join('')}</ul>`
    : `<p class="muted small">${th(mine ? 'gmt.mineNone' : 'gmt.upcomingNone')}</p>`;
  return `<div class="row between wrap gt-sub"><h3 class="mj-sub">${th('gmt.upcoming')}</h3>${filter}</div>${items}`;
}

// ------------------------------------------------------------ outils de table (minuteur, monnaie, compteurs)
const toolsPanel = (ctx) => panel(ctx, 'tools', 'hourglass', 'mjt.title', outilsBody(ctx));
// temps qui passe et météo (_temps.js)
const timePanel = (ctx) => panel(ctx, 'time', 'clock', 'tm.title', tempsCard(ctx), hlink(ctx, 'voyage'));

// ------------------------------------------------------------ compendium
function compendiumPanel(ctx) {
  const { esc, th } = ctx;
  const qv = String(ctx.ui.srdq || '').trim();
  let res = '';
  if (qv.length >= 2) {
    const q = ctx.use(srdApi(`/search?q=${encodeURIComponent(qv)}&limit=8`));
    res = q.loading ? skelLines(2) : q.error ? errBox(ctx, q.error) : (q.data?.items || []).length ? srdResults(ctx, q.data.items) : `<p class="muted small">${th('mj.srd.none')}</p>`;
  }
  const body = `<label class="sr" for="mj-srdq">${th('mj.srd.search')}</label><input id="mj-srdq" type="search" data-bind="srdq" value="${esc(ctx.ui.srdq || '')}" placeholder="${th('mj.srd.placeholder')}" autocomplete="off">${res}<p class="xsmall muted mj-attrib">${th('mj.srdAttribShort')}</p>`;
  return panel(ctx, 'srd', 'book', 'mj.screen.compendium', body);
}

// ------------------------------------------------------------ demander un jet (2.3) et « Qui remarque ? »
// sondage éclair (2.8) : en tête du panneau pendant la soirée (poser, suivre, fermer)
const rollsPanel = (ctx) => panel(ctx, 'rolls', 'd20', 'rq.title', `${pollPanelHtml(ctx)}${gmRequestsHtml(ctx)}${noticeHtml(ctx)}`);
// 2.9 (M10) : scène en cours du plan de séance (fiches de la scène, gestes d'un toucher, scène suivante, glissement)
const scenePanel = (ctx) => panel(ctx, 'scene', 'mjChecklist', 'scn.panel', scenePanelBody(ctx, { panel: true }));

// 3.2 (MJ7) : carnet de bord de la session, dans la même carte que les autres panneaux (rien pour un joueur)
const logPanel = (ctx) => { const body = logbookPanel(ctx); return body ? panel(ctx, 'log', 'mjLogbook', 'lgb.panel', body) : ''; };

/** Panneaux de l'écran, par type (shared/layouts.js : ECRAN_MJ_PANELS). */
const PANELS = { init: initiativePanel, party: partyPanel, scene: scenePanel, rolls: rollsPanel, tools: toolsPanel, time: timePanel, inbox: inboxPanel, reveals: revealsPanel, enc: encountersPanel, prep: prepPanel, tv: tvPanel, regie: regiePanel, srd: compendiumPanel, log: logPanel };

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'ecran-mj', title: 'nav.ecran-mj', icon: 'mjScreen', nav: true, order: 8, roles: ['gm'] };
export default {
  ...lazy,
  onEnter() { installLayoutDrag(MJ); installFreeDrag(MJ); },
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    if (!isGm(ctx)) return gmOnly(ctx);
    const editing = !!ctx.ui.editing;
    const d = layoutOf(ctx, MJ);
    const page = activePage(d);
    // 3.0 (UX3) grille libre : au PC, chaque panneau à sa place ; plus étroit, l'ordre de lecture de ces places, en deux
    // colonnes à la tablette (UX4) et une au téléphone
    const t = tier();
    const free = page.layout === 'free' ? (t === 'pc' ? 'grid' : 'flow') : null;
    const list = free === 'grid' ? settle(page.widgets) : free === 'flow' ? flowOrder(page.widgets) : page.widgets;
    // un panneau masqué n'est ni dessiné ni chargé (sauf en mode « Personnaliser », sans son contenu)
    const n = list.length;
    // panneau d'un module éteint par le MJ (2.6) : ni dessiné ni chargé
    const slot = (w, i) => (PANELS[w.type] && panelOn(w.type) && (editing || !w.hidden)
      ? slotFrame({ w, title: MJ.item(ctx, w.type).title, iconName: MJ.item(ctx, w.type).icon, inner: w.hidden || isFolded(w, editing) ? '' : PANELS[w.type](ctx), editing, index: i, count: n, free }) : '');
    // grille libre : les panneaux masqués ne prennent pas de place ; en mode « Personnaliser », ils sont rangés sous la
    // grille (trois par ligne) pour pouvoir les réafficher
    const below = freeRows(list);
    let k = 0;
    const slots = list.map((w, i) => {
      if (free !== 'grid' || !w.hidden) return slot(w, i);
      if (!editing) return '';
      const at = k++;
      return slot({ ...w, x: (at % 3) * 4, y: below + Math.floor(at / 3) * 2, w: 4, h: 2 }, i);
    }).join('');
    const empty = !page.widgets.some((w) => PANELS[w.type] && panelOn(w.type) && !w.hidden) && !editing
      ? `<div class="card empty" data-key="mj-empty"><p>${ctx.th('lay.allHidden')}</p><button type="button" class="btn primary" data-a="dash-edit">${ctx.icon('sliders')}<span>${ctx.th('lay.customize')}</span></button></div>` : '';
    const attrs = free === 'grid' ? ' lay-free" data-flow="free' : free === 'flow' ? ` lay-cols lay-c${t === 'tablet' ? 2 : 1}" data-flow="col` : gridAttrs(page);
    return `${head(ctx, 'nav.ecran-mj', 'mj.screen.intro', headButtons(ctx, MJ, d, { editing }), '')}${editing ? editingLine(ctx, d) : firstStepsMini(ctx)}${viewTabs(ctx, MJ, d, { editing })}${editing ? editBar(ctx, MJ, d) : sceneOffer(ctx, d)}
      ${empty}<div class="lay${editing ? ' editing' : ''}" data-key="screen-wrap"${editing ? ' data-lay-edit="1"' : ''}><div class="mj-screen${attrs}" id="mj-screen" data-key="screen-${ctx.esc(page.id)}-${free || 'std'}">${slots}</div></div>${gripHelp(ctx)}`;
  },
  keys: layoutKeys(MJ),
  actions: {
    ...layoutActions(MJ),
    ...sceneOfferActions,
    'gt-filter': (el, ctx) => ctx.set({ gtMine: el.value === 'mine' }), // 2.6 (M13) : « Mes sorties » / « Toutes »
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
    // groupe du soir, XP, journal (chantier H)
    'mh-party-pick': (el, ctx) => openPartyPicker(ctx),
    'mh-xp-award': (el, ctx) => openXpAward(ctx),
    'mh-xp-journal': (el, ctx) => openXpJournal(ctx),
    ...tvActions,
    ...regieActions,
    ...outilsActions,
    ...tempsActions,
    ...sceneActions,
  },
  forms: {
    ...tvForms,
    ...regieForms,
    ...outilsForms,
    ...jetsForms,
    'mj-check-add': async (form, ctx, v) => {
      const text = String(v.text || '').trim();
      if (!text) return;
      await checklistAdd(ctx, ctx.store.get(checklistKey(ctx))?.items?.[0] || null, text);
      form.reset();
      form.querySelector('input')?.focus();
    },
  },
};
