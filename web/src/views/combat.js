/* Vue « Combat » (id combat) : le combat partagé de la table.
   Joueur : ordre d'initiative, round, tour en cours, bandeau « C'est à toi ! » (son + vibration), « Fin de mon tour »,
   rejoindre avec son personnage et son jet (1d20 + initiative de la fiche, ou saisi), ses états, l'état des alliés.
   Meneur (MJ ou lanceur) : monstres du SRD (PV et CA pré-remplis, réservés au meneur), groupes « Gobelin ×4 »,
   cachés / révélés, dégâts rapides, états, suivant / précédent, fin. Conflits 409 : rechargement et reprise silencieux. */
import * as S from './_soiree.js';
import { groupCombatants, logEntry, currentTurn, monsterInitMod, monsterName, encounterCombatants, myCombatant } from './_soiree-logic.js';
import { CONDITIONS, knownTerm } from '../../../shared/i18n-terms.js';
import { derive } from '../../../shared/rules/character.js';
import { rand } from '../core/util.js';
import { openHpPad } from '../core/hppad.js';
import { glisseAttrs } from '../core/gestes-logique.js';
import * as E from './_espace.js';
import { act, rollDice, rollHtml, commandBar } from './_espace.js';
import { sneakDice, critExpr } from './_espace-logic.js';
import { myTurnHtml, effectsHtml, attackOptionsHtml, savageDamage, bilanPromptHtml, rollInitiative, joinCombat, freshChar } from './_soiree-tour.js';
import { openGmBilan, endedCombatsHtml } from './_mj-bilan.js';
import { physicalDice } from './_soiree-des.js';
import { srdApi } from '../core/ruleset.js';
import { srdRef, peekAttr, peekCond, peekName, condRule, ruleOf } from './_peek.js';
import { monHtml, monActions } from './_combat-monstres.js';
import { zoneCardHtml } from './_combat-zone.js';
import { tourBtn, actsCardHtml, chipBar, groupSel, groupTargets, canAct } from './_combat-tour-monstre.js'; // 3.0 (lot 4, MJ2)
import { difficulteCardHtml } from './_combat-difficulte.js'; // 3.0 (lot 4, MJ9) : difficulté en direct (MJ)
import { portraitHtml } from '../core/portrait.js'; // 3.1 (lot 5, VP3)
import { vignetteHtml, visuelsParFiche } from './_visuels-icones.js'; // 4.0 (finitions-b) : visuel du monstre

const condLabel = (ctx, id, level) => S.condText(id, level);
/** États proposés d'un toucher sur la carte « Mon personnage » (les autres : « Tous les états »). */
const COMMON_CONDS = ['prone', 'poisoned', 'frightened', 'grappled', 'restrained', 'invisible', 'blinded'];
const signA = (n) => (n >= 0 ? '+' : '-') + Math.abs(n);
const crText = (cr) => ({ 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[cr] || String(cr));
const fmtMod = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

function myInitMod(ctx, char) {
  try { if (!char?.sheet) return 0; const d = derive(char.sheet); return d.init - d.d20malus; } catch (e) { return 0; } // épuisement : −2 × niveau (SRD p. 181)
}

// ------------------------------------------------------------ lignes de l'ordre d'initiative
function hpHtml(ctx, c, lead) {
  const { esc, th } = ctx;
  if (c.hp && c.hp.max != null) {
    const pct = c.hp.max ? Math.max(0, Math.min(100, Math.round((100 * c.hp.current) / c.hp.max))) : 0;
    const tone = c.hpState === 'down' || c.hpState === 'dead' ? 'bad' : pct <= 50 ? 'warn' : '';
    return `<span class="so-hp ${tone}"><b class="num">${esc(c.hp.current)}</b><span class="muted">/${esc(c.hp.max)} ${th('w.perso.hp')}</span>${c.hp.temp ? ` <span class="muted">+${esc(c.hp.temp)}</span>` : ''}</span>`;
  }
  if (!c.hpState) return '';
  // créature d'un personnage (2.5, J3) : sa santé se lit comme celle d'un personnage (selon ce que son joueur partage)
  // suivant (2.9, M12) : sa santé se lit selon ce que le MJ en montre (calculé par le serveur)
  if (c.kind !== 'pc' && !c.creature && !c.follower && !lead && !['down', 'dead'].includes(c.hpState)) return '';
  return `<span class="pill ${S.hpTone(c.hpState)} so-state">${c.kind !== 'pc' && ['down', 'dead'].includes(c.hpState) ? ctx.th('soiree.combat.defeated') : S.hpWord(c.hpState)}</span>`;
}
/** Durée d'un état (meneur seulement, QA MJ-10) : la durée posée sur cet état, ou null. */
const timerOf = (c, x) => (c.timers || []).find((t) => S.condText(t.cond) === S.condText(x)) || null;
/** Texte court d'une durée : « 2 rounds », « fin de ce tour », « écoulée ». */
function timerShort(ctx, t) {
  if (!t) return '';
  if (t.expired) return ctx.t('q2.cond.expired');
  return t.left ? ctx.t('q2.cond.left', { n: t.left }) : ctx.t(t.edge === 'start' ? 'q2.cond.startNow' : 'q2.cond.endNow');
}
/** Texte complet : « 1 round : jusqu'à la fin du tour de Goblin (round 3) ». */
function timerLong(ctx, t) {
  if (!t) return '';
  const who = t.refName || ctx.t('q2.cond.someone');
  return ctx.t(t.edge === 'start' ? 'q2.cond.untilStart' : 'q2.cond.untilEnd', { name: who, round: t.round, n: t.rounds });
}
/** Nom d'une attaque relié à sa règle (arme, objet magique ; frappe à mains nues : glossaire) : bouton, l'appui ouvre la fiche. */
function atkRef(ctx, w, html) {
  const r = ruleOf(ctx, [w.nameEn, w.name, w.unarmed ? 'Unarmed Strike' : ''], w.unarmed ? ['glossaire', 'action'] : ['equipement', 'objet']);
  return r ? srdRef(ctx, r.kind, r.id, html, { link: false }) : html;
}
function condsHtml(ctx, c) {
  return (c.conditions || []).length ? `<span class="so-conds">${c.conditions.map((x) => {
    const tm = timerOf(c, x);
    const label = condLabel(ctx, x, x === 'exhaustion' ? c.exhaustion : 0);
    const r = condRule(ctx, x);
    return `<span class="pill line${tm?.expired ? ' warn' : ''}"${tm ? ` title="${ctx.esc(timerLong(ctx, tm))}"` : ''}>${r ? srdRef(ctx, r.kind, r.id, ctx.esc(label), { link: false }) : ctx.esc(label)}${tm ? ` <span class="so-timer">${ctx.icon('hourglass')}${ctx.esc(timerShort(ctx, tm))}</span>` : ''}</span>`;
  }).join('')}</span>` : '';
}
/** Rappel du meneur : durées écoulées (l'état reste tant que le meneur ne le retire pas). */
function expiredHtml(ctx, combat) {
  if (!combat.canDrive) return '';
  const list = [];
  for (const c of combat.order || []) for (const t of c.timers || []) if (t.expired && (c.conditions || []).some((x) => S.condText(x) === S.condText(t.cond))) list.push({ c, t });
  if (!list.length) return '';
  const { th, esc, icon } = ctx;
  return `<section class="banner warn so-expired" data-key="expired" role="status" aria-live="polite">${icon('hourglass')}<div class="grow"><b>${th('q2.cond.overTitle')}</b>
    <ul class="list">${list.map(({ c, t }) => `<li data-key="ex-${esc(c.id)}-${esc(t.cond)}"><span class="grow">${th('q2.cond.overLine', { cond: condLabel(ctx, t.cond), name: c.name })}<br><span class="s">${esc(timerLong(ctx, t))}</span></span>
      <span class="row nowrap"><button type="button" class="btn sm primary" data-a="cb-timer-drop" data-id="${esc(c.id)}" data-cond="${esc(t.cond)}">${icon('x')}<span>${th('q2.cond.drop')}</span></button>
      <button type="button" class="btn sm ghost" data-a="cb-timer-keep" data-id="${esc(c.id)}" data-cond="${esc(t.cond)}">${th('q2.cond.keep')}</button></span></li>`).join('')}</ul></div></section>`;
}
/** 4.0 (finitions-b) : vignette d'un monstre : pour le meneur (référence du bloc de stats c.srd), visuel de la campagne
    sinon son icône ; pour un joueur, le visuel que la projection du serveur lui donne (c.visual), sinon l'icône générique. */
function monsterThumb(ctx, c) {
  if (!c.srd?.id && c.visual?.url) return `<span class="vis-thumb vis-img cb-vis" aria-hidden="true"><img src="${ctx.esc(c.visual.url)}?v=${ctx.esc(c.visual.v || '')}" alt="" loading="lazy" decoding="async"></span>`;
  if (!c.srd?.id || !ctx.cid || !ctx.role) return '';
  const ic = ctx.use(ctx.path('/visuels/icones'), { ttl: 24 * 3600 * 1000 }).data;
  if (!ic) return '';
  return vignetteHtml(ic, visuelsParFiche(ctx.use(ctx.path('/visuels')).data), c.srd.kind || 'monstre', c.srd.id, 'cb-vis');
}
function kindIcon(ctx, c) {
  const k = c.kind === 'pc' ? 'user' : c.kind === 'ally' ? 'shield' : c.kind === 'lair' ? 'castle' : 'skull';
  const th = c.kind !== 'pc' ? monsterThumb(ctx, c) : '';
  if (th) return `<span class="so-kindic" title="${ctx.th('soiree.combat.kind.' + c.kind)}">${th}<span class="sr">${ctx.th('soiree.combat.kind.' + c.kind)}</span></span>`;
  // 3.1 (VP3) : un personnage joueur montre son portrait (ce que l'on en voit selon son partage), plus l'icône générique
  const pc = c.kind === 'pc' && c.characterId ? (ctx.store.get(ctx.path('/characters'))?.items || []).find((x) => x.id === c.characterId) : null;
  return `<span class="so-kindic" title="${ctx.th('soiree.combat.kind.' + c.kind)}">${pc ? portraitHtml(pc, { taille: 'xs', cid: ctx.cid }) : ctx.icon(k)}<span class="sr">${ctx.th('soiree.combat.kind.' + c.kind)}</span></span>`;
}

/** Bloc de stats d'une créature (pour les puces d'actions légendaires du suivi), s'il est chargé. */
const monRec = (ctx, c) => (c.srd?.id ? S.useMonsters(ctx).data?.get?.(c.srd.id) : null);
/** Groupe : suivi du membre dont c'est le tour, sinon du premier membre qui a quelque chose à suivre. */
function groupMon(ctx, g, o) {
  if (!o.lead) return '';
  const m = g.members.find((x) => x.id === o.curId && x.mon) || g.members.find((x) => x.mon && x.mon.concAsk) || null;
  return m ? `<p class="so-mon-who small muted">${ctx.th('mon.of', { name: m.name })}</p>${monHtml(ctx, m, monRec(ctx, m))}` : '';
}

function rowHtml(ctx, combat, c, { lead, curId }) {
  const { esc, th, icon } = ctx;
  const mine = c.ownerId === ctx.me?.id;
  const isCur = c.id === curId;
  const canInit = lead || mine;
  const tools = [];
  // 3.0 (lot 4, MJ2) : tour de monstre en un geste (action du bloc, cibles ; le serveur lance et applique)
  if (lead) { const tb = tourBtn(ctx, combat, c); if (tb) tools.push(tb); }
  if (lead && c.kind !== 'pc') {
    tools.push(`<button type="button" class="btn sm so-hpbtn" data-a="cb-dmg" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.hpOf', { name: c.name })}">${icon('heart')}<span>±</span></button>`);
    if (!c.creature && !c.follower) tools.push(`<button type="button" class="iconbtn sm bordered" data-a="cb-hide" data-id="${esc(c.id)}" aria-pressed="${!!c.hidden}" aria-label="${th(c.hidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: c.name })}" title="${th(c.hidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: c.name })}">${icon(c.hidden ? 'eyeoff' : 'eye')}</button>`);
  }
  // égalité d'initiative (SRD p. 13) : le meneur choisit l'ordre des ex aequo
  if (lead && c.init != null) {
    const ord = combat.order || [], i = ord.findIndex((x) => x.id === c.id);
    const tie = (j) => ord[j] && ord[j].init === c.init;
    if (tie(i - 1)) tools.push(`<button type="button" class="iconbtn sm" data-a="cb-tie" data-id="${esc(c.id)}" data-dir="up" aria-label="${th('soiree.combat.tieUp', { name: c.name })}" title="${th('soiree.combat.tieUp', { name: c.name })}">${icon('up')}</button>`);
    if (tie(i + 1)) tools.push(`<button type="button" class="iconbtn sm" data-a="cb-tie" data-id="${esc(c.id)}" data-dir="down" aria-label="${th('soiree.combat.tieDown', { name: c.name })}" title="${th('soiree.combat.tieDown', { name: c.name })}">${icon('down')}</button>`);
  }
  if (lead) tools.push(`<button type="button" class="iconbtn sm bordered" data-a="cb-edit" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.editOf', { name: c.name })}" title="${th('soiree.combat.editOf', { name: c.name })}">${icon('more')}</button>`);
  else if (mine && (c.creature || c.follower)) {
    // ma créature (2.5, J3) : PV et états écrits sur ma fiche ; un suivant qu'on m'a confié (2.9, M12) : sur la sienne
    tools.push(`<button type="button" class="btn sm so-hpbtn" data-a="cb-dmg" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.hpOf', { name: c.name })}">${icon('heart')}<span>±</span></button>`);
    tools.push(`<button type="button" class="btn sm" data-a="cb-edit" data-id="${esc(c.id)}" aria-label="${th('soiree.combat.condsOf', { name: c.name })}">${icon('flame')}<span>${th('soiree.combat.condsBtn')}</span></button>`);
  } else if (mine) tools.push(`<button type="button" class="btn sm" data-a="cb-conds-all" data-char="${esc(c.characterId || '')}" aria-label="${th('soiree.combat.condsOf', { name: c.name })}">${icon('flame')}<span>${th('soiree.combat.condsBtn')}</span></button>`);
  // 3.0 (lot 3, UX5) : au doigt, la ligne d'une créature dont on tient les PV glisse : à gauche les dégâts, à droite les
  // soins (même pavé que le bouton ±, même annulation) ; data-sel : mise en évidence dans une autre fenêtre (carte, combat)
  const hpOk = (lead && c.kind !== 'pc') || (mine && (c.creature || c.follower));
  const glisse = hpOk ? ` data-id="${esc(c.id)}"${glisseAttrs(esc, { g: { a: 'cb-glisse-dmg', lib: th('w.perso.damage'), ic: 'sword', ton: 'bad' }, d: { a: 'cb-glisse-heal', lib: th('w.perso.heal'), ic: 'heart', ton: 'ok' } })}` : '';
  return `<li class="so-cb${isCur ? ' so-cur' : ''}${c.hidden ? ' so-hidden' : ''}${mine ? ' so-mine' : ''}" data-key="c-${esc(c.id)}" data-sel="combattant:${esc(c.id)}"${glisse}${isCur ? ' aria-current="true"' : ''}>
    <button type="button" class="so-init" data-a="cb-init" data-id="${esc(c.id)}"${canInit ? '' : ' disabled'} aria-label="${th('soiree.combat.initOf', { name: c.name, n: c.init ?? '—' })}">${c.init ?? '—'}</button>
    <div class="grow so-cb-main"><div class="so-cb-n">${kindIcon(ctx, c)}<b>${c.srd?.id ? srdRef(ctx, 'monstre', c.srd.id, esc(c.name), { link: false }) : esc(c.name)}</b>${isCur ? `<span class="pill brand">${icon('hourglassTurn')}${th('soiree.combat.now')}</span>` : ''}${c.hidden ? `<span class="pill warn">${icon('eyeoff')}${th('soiree.combat.hidden')}</span>` : ''}${lead && c.ac != null ? `<span class="pill line">${th('w.perso.ac')} ${esc(c.ac)}</span>` : ''}</div>
      <div class="so-cb-s">${hpHtml(ctx, c, lead)}${condsHtml(ctx, c)}${lead && c.note ? `<span class="small muted">${esc(c.note)}</span>` : ''}</div>${lead && c.mon ? monHtml(ctx, c, monRec(ctx, c)) : ''}</div>
    ${tools.length ? `<div class="so-cb-a">${tools.join('')}</div>` : ''}
  </li>`;
}

function groupHtml(ctx, combat, g, o) {
  const { esc, th, icon } = ctx;
  if (g.single) return rowHtml(ctx, combat, g.members[0], o);
  const down = g.members.filter((m) => ['down', 'dead'].includes(m.hpState)).length;
  const isCur = g.members.some((m) => m.id === o.curId);
  const anyHidden = g.members.some((m) => m.hidden);
  const sel = o.lead ? groupSel(g.key) : null;
  const chips = g.members.map((m) => {
    const hp = m.hp && m.hp.max != null ? `${m.hp.current}/${m.hp.max}` : ['down', 'dead'].includes(m.hpState) ? th('soiree.combat.defeated') : '';
    // états du membre (À terre…) : visibles de tous, sous forme courte dans la puce
    const cond = (m.conditions || []).map((x) => { const tm = o.lead ? timerOf(m, x) : null; return `${condLabel(ctx, x, x === 'exhaustion' ? m.exhaustion : 0)}${tm ? ` (${timerShort(ctx, tm)})` : ''}`; }).join(', ');
    const lab = `${m.name}${hp ? ' · ' + hp : ''}${cond ? ' · ' + cond : ''}`;
    // 3.0 (lot 4, MJ2) : grille de PV individuels ; mode « choisir » (un toucher choisit), sinon un toucher édite et
    // glisser la puce ouvre le pavé de PV de ce monstre (gauche : dégâts, droite : soins), annulable
    const picking = !!sel;
    const glisse = o.lead && m.hp ? glisseAttrs(esc, { g: { a: 'cbm-glisse-dmg', lib: th('w.perso.damage'), ic: 'sword', ton: 'bad' }, d: { a: 'cbm-glisse-heal', lib: th('w.perso.heal'), ic: 'heart', ton: 'ok' } }) : '';
    return o.lead
      ? `<button type="button" class="chip so-mchip${m.id === o.curId ? ' on' : ''}${['down', 'dead'].includes(m.hpState) ? ' so-down' : ''}${m.hidden ? ' so-hidden' : ''}${picking && sel.has(m.id) ? ' cbm-picked' : ''}" data-a="${picking ? 'cbm-pick' : 'cb-edit'}" data-id="${esc(m.id)}" data-group="${esc(g.key)}" data-key="m-${esc(m.id)}"${picking ? ` aria-pressed="${sel.has(m.id)}"` : glisse} aria-label="${th(picking ? 'cd.grid.pickOf' : 'soiree.combat.editOf', { name: lab })}">${m.hidden ? icon('eyeoff') : ''}${esc(m.name.replace(g.base, '').trim() || m.name)}${hp ? ` <span class="num">${esc(hp)}</span>` : ''}${cond ? ` <span class="small">${esc(cond)}</span>` : ''}${chipBar(m)}</button>`
      : `<span class="pill line${['down', 'dead'].includes(m.hpState) ? ' so-down' : ''}" data-key="m-${esc(m.id)}">${esc(m.name.replace(g.base, '').trim() || m.name)}${hp ? ` · ${esc(hp)}` : ''}${cond ? ` · ${esc(cond)}` : ''}</span>`;
  }).join('');
  const ac = o.lead && g.members[0].ac != null ? `<span class="pill line">${th('w.perso.ac')} ${esc(g.members[0].ac)}</span>` : '';
  // glisser le groupe (hors des puces) : pavé de PV une fois pour la sélection, sinon pour ceux encore debout
  const many = o.lead ? groupTargets(g) : [];
  const gGlisse = many.length ? ` data-ids="${esc(many.join(','))}"${glisseAttrs(esc, { g: { a: 'cbm-glisse-dmg', lib: th('cd.grid.dmgAll', { n: many.length }), ic: 'sword', ton: 'bad' }, d: { a: 'cbm-glisse-heal', lib: th('cd.grid.healAll', { n: many.length }), ic: 'heart', ton: 'ok' } })}` : '';
  const actor = o.lead ? g.members.find((m) => m.id === o.curId && canAct(combat, m)) || g.members.find((m) => canAct(combat, m) && m.hp && m.hp.current > 0) : null;
  const gTools = o.lead ? [actor ? tourBtn(ctx, combat, actor) : '',
    `<button type="button" class="iconbtn sm bordered cbm-selbtn" data-a="cbm-selmode" data-group="${esc(g.key)}" aria-pressed="${!!sel}" aria-label="${th('cd.grid.pick', { name: g.name })}" title="${th('cd.grid.pick', { name: g.name })}">${icon('check')}</button>`,
    sel && sel.size ? `<button type="button" class="btn sm so-hpbtn" data-a="cbm-glisse-dmg" data-ids="${esc([...sel].join(','))}" aria-label="${th('cd.grid.hpSel', { n: sel.size })}">${icon('heart')}<span>± ${sel.size}</span></button>` : ''].join('') : '';
  return `<li class="so-cb so-group${isCur ? ' so-cur' : ''}${anyHidden ? ' so-hidden' : ''}" data-key="g-${esc(g.key)}"${gGlisse}${isCur ? ' aria-current="true"' : ''}>
    <button type="button" class="so-init" data-a="cb-init" data-id="${esc(g.members[0].id)}" data-group="${esc(g.members.map((m) => m.id).join(','))}"${o.lead ? '' : ' disabled'} aria-label="${th('soiree.combat.initOf', { name: g.name, n: g.init ?? '—' })}">${g.init ?? '—'}</button>
    <div class="grow so-cb-main"><div class="so-cb-n">${kindIcon(ctx, g.members[0])}<b>${g.members[0].srd?.id ? srdRef(ctx, 'monstre', g.members[0].srd.id, esc(g.name), { link: false }) : esc(g.name)} ×${g.members.length}</b>${isCur ? `<span class="pill brand">${icon('hourglassTurn')}${th('soiree.combat.now')}</span>` : ''}${down ? `<span class="pill bad">${th('soiree.combat.groupDown', { n: down })}</span>` : ''}${ac}</div>
      <div class="so-mchips${o.lead ? ' cbm-grid' : ''}">${chips}</div>${sel ? `<p class="hint small cbm-selhint">${th('cd.grid.pickHint')}</p>` : ''}${groupMon(ctx, g, o)}</div>
    ${o.lead ? `<div class="so-cb-a">${gTools}<button type="button" class="iconbtn sm bordered" data-a="cb-hide-group" data-ids="${esc(g.members.map((m) => m.id).join(','))}" aria-pressed="${anyHidden}" aria-label="${th(anyHidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: g.name })}" title="${th(anyHidden ? 'soiree.combat.reveal' : 'soiree.combat.hide', { name: g.name })}">${icon(anyHidden ? 'eyeoff' : 'eye')}</button></div>` : ''}
  </li>`;
}

// ------------------------------------------------------------ cartes
function joinHtml(ctx, combat) {
  const { th, esc, icon } = ctx;
  if (S.isGuest(ctx)) return '';
  const inIds = new Set(combat.order.map((c) => c.characterId).filter(Boolean));
  const mine = S.myChars(ctx).filter((c) => !inIds.has(c.id));
  if (!mine.length) return '';
  const pick = mine.find((c) => c.id === ctx.ui.joinChar) || mine.find((c) => c.id === ctx.character?.id) || mine[0];
  const mod = myInitMod(ctx, pick);
  return `<section class="card so-joincb" data-key="join" aria-labelledby="so-join-h">
    <div class="card-h"><h2 id="so-join-h">${icon('user')}<span>${th('soiree.combat.join', { name: pick.name })}</span></h2></div>
    ${mine.length > 1 ? `<label class="sr" for="cb-joinchar">${th('soiree.session.withChar')}</label><select id="cb-joinchar" data-a="cb-joinchar">${mine.map((c) => `<option value="${esc(c.id)}"${c.id === pick.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
    <div class="so-joinrow">
      <button type="button" class="btn primary lg" data-a="cb-roll-join" data-char="${esc(pick.id)}">${icon('d20')}<span>${physicalDice(ctx) ? th('soir.init.rolledExpr', { expr: `1d20${fmtMod(mod)}` }) : th('soiree.combat.rollJoin', { expr: `1d20${fmtMod(mod)}` })}</span></button>
      <form class="row nowrap so-initform" data-form="cb-join"><label class="sr" for="cb-init-in">${th('soiree.combat.myInit')}</label>
        <input id="cb-init-in" name="init" type="number" inputmode="numeric" min="-20" max="60" placeholder="${th('soiree.combat.myInit')}" data-keep="1">
        <input type="hidden" name="characterId" value="${esc(pick.id)}">
        <button type="submit" class="btn">${th('soiree.combat.joinWith')}</button></form>
    </div></section>`;
}

function addHtml(ctx) {
  const { th, esc, icon } = ctx;
  const q = String(ctx.ui.q || '').trim();
  const mons = S.useMonsters(ctx).data;
  const res = q.length >= 2 ? ctx.use(srdApi(`/search?kind=monstre&limit=8&q=${encodeURIComponent(q)}`)) : null;
  const sub = (r) => {
    if (ctx.lang === 'fr') return r.sub || '';
    const m = mons?.get?.(r.id);
    return m ? `CR ${crText(m.cr)} · ${m.ty}` : '';
  };
  const list = res ? (res.loading ? S.skel(2) : (res.data?.items || []).length ? `<ul class="list so-srd">${res.data.items.map((r) => `<li data-key="r-${esc(r.id)}"><button type="button" class="so-pick" data-a="cb-pick" data-id="${esc(r.id)}"${peekAttr('monstre', r.id)}><span class="t">${ctx.srdTerm(r)}</span><span class="s">${esc(sub(r))}</span></button></li>`).join('')}</ul>` : `<p class="muted small">${th('soiree.combat.noResult')}</p>`) : '';
  const p = ctx.ui.pick;
  const picked = p ? `<form class="so-picked card inner" data-form="cb-add" data-key="pick-${esc(p.id || 'custom')}">
      <div class="field full"><label for="cb-name">${th('soiree.combat.name')}</label><input id="cb-name" name="name" type="text" maxlength="70" value="${esc(p.name)}" required></div>
      <div class="so-fields">
        <div class="field"><label for="cb-count">${th('soiree.combat.count')}</label><input id="cb-count" name="count" type="number" inputmode="numeric" min="1" max="20" value="${esc(p.count || 1)}"></div>
        <div class="field"><label for="cb-hp">${th('w.perso.hp')}</label><input id="cb-hp" name="hp" type="number" inputmode="numeric" min="0" max="9999" value="${esc(p.hp ?? '')}"></div>
        <div class="field"><label for="cb-ac">${th('w.perso.ac')}</label><input id="cb-ac" name="ac" type="number" inputmode="numeric" min="0" max="40" value="${esc(p.ac ?? '')}"></div>
        <div class="field"><label for="cb-init">${th('soiree.combat.init')}</label><input id="cb-init" name="init" type="number" inputmode="numeric" min="-20" max="60" placeholder="${th('soiree.combat.initAuto', { mod: fmtMod(p.mod || 0) })}" value=""></div>
      </div>
      <label class="check"><input type="checkbox" name="hidden"${p.hidden ? ' checked' : ''}><span>${th('soiree.combat.addHidden')}<small>${th('soiree.combat.addHiddenHint')}</small></span></label>
      <div class="row end"><button type="button" class="btn ghost" data-a="cb-unpick">${th('ui.cancel')}</button><button type="submit" class="btn primary">${icon('plus')}<span>${th('soiree.combat.addGo')}</span></button></div>
      ${p.id ? `<p class="xsmall muted">${th('settings.srd')}</p>` : ''}
    </form>` : '';
  return `<section class="card so-add" data-key="add" aria-labelledby="so-add-h">
    <div class="card-h"><h2 id="so-add-h">${icon('skull')}<span>${th('soiree.combat.addTitle')}</span></h2><span class="pill line">${icon('lock')}${th('soiree.combat.leadOnly')}</span></div>
    ${picked || `<label class="sr" for="cb-q">${th('soiree.combat.search')}</label><input id="cb-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('soiree.combat.searchPh')}" autocomplete="off" data-keep="1">
    ${list}<div class="row"><button type="button" class="btn ghost sm" data-a="cb-custom">${icon('plus')}<span>${th('soiree.combat.custom')}</span></button>${addPcHtml(ctx)}</div>`}
  </section>`;
}
/** Le meneur peut inscrire les personnages qui ne sont pas encore dans le combat (joueur sans téléphone). */
function addPcHtml(ctx) {
  const combat = S.useCombat(ctx).combat;
  const inIds = new Set((combat?.order || []).map((c) => c.characterId).filter(Boolean));
  const rest = S.useChars(ctx).list.filter((c) => c.status === 'active' && !inIds.has(c.id));
  if (!rest.length) return '';
  return `<button type="button" class="btn ghost sm" data-a="cb-addpc">${ctx.icon('users')}<span>${ctx.th('soiree.combat.addPc')}</span></button>`;
}

/** 4.0 (table-joueurs-2) : le personnage hors Grimoire de ce combattant (tenu par la table, pas par son créateur), ou null. */
const horsDe = (ctx, c) => (c.kind === 'pc' && c.characterId ? S.useChars(ctx).list.find((x) => x.id === c.characterId && x.hors) || null : null);
const horsQui = (ctx, h) => (h.hors.joueur ? ctx.th('tj.hors.by', { name: h.hors.joueur }) : ctx.th('tj.hors.pill'));

function alliesHtml(ctx, combat) {
  const { th, esc, icon } = ctx;
  const allies = combat.order.filter((c) => (c.kind === 'pc' || c.kind === 'ally') && (c.ownerId !== ctx.me?.id || horsDe(ctx, c)));
  if (!allies.length) return '';
  // pour le MJ, ce sont les personnages des joueurs (pas « ses » alliés)
  return `<section class="card so-allies" data-key="allies" aria-labelledby="so-al-h"><div class="card-h"><h2 id="so-al-h">${icon('users')}<span>${th(S.isGm(ctx) ? 'table.combat.characters' : 'soiree.combat.allies')}</span></h2></div>
    <ul class="list">${allies.map((c) => `<li data-key="a-${esc(c.id)}"><span><span class="t">${esc(c.name)}</span>${horsDe(ctx, c) ? `<span class="s"> · ${horsQui(ctx, horsDe(ctx, c))}</span>` : c.ownerId ? `<span class="s"> · ${esc(S.memberName(ctx, c.ownerId))}</span>` : ''}<br>${condsHtml(ctx, c)}</span>${hpHtml(ctx, c, false) || `<span class="muted small">${th('soiree.combat.notShared')}</span>`}</li>`).join('')}</ul>
    <p class="hint">${th('soiree.combat.alliesHint')}</p></section>`;
}

// ------------------------------------------------------------ « Mon personnage » : tout mon tour sur cet écran
/** Mon personnage inscrit au combat (fiche complète, à moi) : { c (combattant), char } ou null. */
function myEntry(ctx, combat) {
  if (S.isGuest(ctx)) return null;
  const c = myCombatant(combat, ctx.me?.id, ctx.character?.id);
  if (!c) return null;
  const char = S.useChars(ctx).list.find((x) => x.id === c.characterId && x.mine && x.sheet);
  return char ? { c, char } : null;
}
const charById = (ctx, id) => S.useChars(ctx).list.find((x) => x.id === id && x.mine && x.sheet) || null;

function meCard(ctx, combat) {
  const { th, esc, icon } = ctx;
  const me = myEntry(ctx, combat);
  if (!me) return '';
  const { c, char } = me;
  let d;
  try { d = derive(char.sheet); } catch (e) { return ''; }
  const hp = d.hp;
  const pct = hp.max ? Math.max(0, Math.min(100, Math.round((100 * hp.current) / hp.max))) : 0;
  const tone = pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : '';
  const isTurn = combat.turnId === c.id;
  const cid = esc(char.id);
  const state = d.dead ? `<span class="pill bad">${icon('skull')}${th('table.me.dead')}</span>` : d.dying ? `<span class="pill bad">${th('table.me.dying')}</span>` : hp.current * 2 <= hp.max ? `<span class="pill warn">${ctx.term('Bloodied', 'En péril')}</span>` : '';
  const hpRow = `<div class="tb-hp" data-key="tb-hp">
      <div class="tb-hpline"><span class="tb-hpn num" aria-live="polite">${esc(hp.current)}</span><span class="tb-hpm">/ ${esc(hp.max)} ${th('w.perso.hp')}${hp.temp ? ` · <b>+${esc(hp.temp)}</b> ${th('w.perso.temp')}` : ''}</span>${state}<span class="pill line tb-ac">${th('w.perso.ac')} ${esc(d.ac)}</span></div>
      <div class="bar ${tone}" role="meter" aria-label="${th('w.perso.hp')}" aria-valuemin="0" aria-valuemax="${esc(hp.max)}" aria-valuenow="${esc(hp.current)}"><i style="width:${pct}%"></i></div>
      <div class="tb-hpbtns"><button type="button" class="btn lg tb-dmg" data-a="tb-hp" data-k="damage" data-id="${esc(c.id)}">${icon('minus')}<span>${th('w.perso.damage')}</span></button>
        <button type="button" class="btn lg primary tb-heal" data-a="tb-hp" data-k="heal" data-id="${esc(c.id)}">${icon('plus')}<span>${th('w.perso.heal')}</span></button>
        <button type="button" class="btn tb-tmp" data-a="tb-hp" data-k="temp" data-id="${esc(c.id)}">${icon('shield')}<span>${th('table.hp.m.temp')}</span></button></div></div>`;
  const ds = char.sheet.deathSaves || {};
  const death = hp.current === 0 && !d.dead ? `<div class="banner bad tb-death" data-key="tb-death">${icon('skull')}<div class="grow"><b>${ctx.term('Death Saving Throws', 'Jets de sauvegarde contre la mort')}</b> · ${th('table.me.deathOk', { n: ds.success || 0 })} · ${th('table.me.deathKo', { n: ds.failure || 0 })}
      <div class="row"><button type="button" class="btn primary" data-a="cb-ds-roll" data-char="${cid}">${icon('d20')}<span>${th('table.me.deathRoll')}</span></button><button type="button" class="btn sm" data-a="cb-ds" data-k="success" data-char="${cid}">${th('table.me.success')}</button><button type="button" class="btn sm" data-a="cb-ds" data-k="failure" data-char="${cid}">${th('table.me.failure')}</button></div></div></div>` : '';
  // états en un toucher (la fiche est la seule vérité), épuisement, inspiration, concentration
  const on = new Set(d.conditions.map((x) => x.id));
  const show = [...CONDITIONS.filter((k) => on.has(k.id)), ...CONDITIONS.filter((k) => !on.has(k.id) && COMMON_CONDS.includes(k.id))];
  const custom = d.conditions.filter((x) => !CONDITIONS.some((k) => k.id === x.id));
  const exh = d.exhaustion;
  // QA joueur J-33 : les états se replient sous une ligne « États : aucun » (dépliés s'il y en a un, ou un épuisement)
  const condSum = [...d.conditions.map((x) => ctx.termText(x.en, x.fr)), ...(exh ? [`${ctx.termText('Exhaustion', 'Épuisement')} ${exh}`] : [])].join(', ') || ctx.t('q1.conds.none');
  const conds = `<details class="tb-sec q1-conds" data-key="tb-conds"${d.conditions.length || exh ? ' open' : ''}><summary><h3 class="so-h3">${icon('flame')}${th('table.me.conditions')}<span class="q1-conds-sum"> : ${esc(condSum)}</span></h3></summary>
      <div class="chips tb-conds">${show.map((k) => `<button type="button" class="chip${on.has(k.id) ? ' on' : ''}" aria-pressed="${on.has(k.id)}" data-a="cb-cond" data-char="${cid}" data-id="${k.id}"${peekCond(ctx, k.id)}>${ctx.term(k.en, k.fr, { bold: false })}</button>`).join('')}
        ${custom.map((x) => `<button type="button" class="chip on" aria-pressed="true" data-a="cb-cond" data-char="${cid}" data-name="${esc(x.name || x.id)}"${peekCond(ctx, x.name || x.id)}>${esc(x.name || x.id)}</button>`).join('')}
        <button type="button" class="chip tb-more" data-a="cb-conds-all" data-char="${cid}">${icon('plus')}<span>${th('table.me.allConds')}</span></button></div>
      <div class="row between tb-exh"><span><b>${ctx.term('Exhaustion', 'Épuisement', { bold: false })}</b> <span class="num">${exh}/6</span></span><span class="row nowrap"><button type="button" class="iconbtn bordered" data-a="cb-exh" data-d="-1" data-char="${cid}"${exh > 0 ? '' : ' disabled'} aria-label="${th('table.me.exhLess')}">${icon('minus')}</button><button type="button" class="iconbtn bordered" data-a="cb-exh" data-d="1" data-char="${cid}"${exh < 6 ? '' : ' disabled'} aria-label="${th('table.me.exhMore')}">${icon('plus')}</button></span></div>
      <div class="chips tb-toggles"><button type="button" class="chip${char.sheet.inspiration ? ' on' : ''}" aria-pressed="${!!char.sheet.inspiration}" data-a="cb-insp" data-char="${cid}">${icon('star')}<span>${ctx.term('Heroic Inspiration', 'Inspiration héroïque')}</span></button>
        ${d.concentration ? `<button type="button" class="chip on" aria-pressed="true" data-a="cb-conc-off" data-char="${cid}" aria-label="${th('table.me.concEnd', { spell: d.concentration.spell })}"${peekName(ctx, [d.concentration.spell], ['sort'])}>${icon('focus')}<span>${esc(ctx.termText('Concentration', 'Concentration'))}${ctx.lang === 'en' ? ': ' : ' : '}${esc(d.concentration.spell)}</span>${icon('x')}</button>` : ''}</div></details>`;
  // attaques en un toucher : jet pour toucher, puis dégâts (Sneak Attack proposée au roublard, critique doublé)
  const sa = sneakDice(d);
  const sneakOn = !!ctx.ui.sneak;
  const wname = (w) => (ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn);
  // dés physiques : un 1 saisi avec la Chance halfeline n'est pas relancé d'office, la relance est proposée (bouton)
  const luckBtn = ctx.ui.tbRoll?.cid === char.id && (ctx.ui.tbRoll.offers || []).includes('luck-reroll') && ctx.ui.tbReq ? `<button type="button" class="btn sm primary sv-luck" data-a="sv-luck" data-char="${cid}">${icon('star')}<span>${th('soir.dice.luck', { luck: ctx.termText('Luck', 'Chance') })}</span></button>` : '';
  const roll = ctx.ui.tbRoll && ctx.ui.tbRoll.cid === char.id ? rollHtml(ctx, ctx.ui.tbRoll, { key: 'tb-roll' }) + luckBtn : '';
  const atks = d.attacks.length ? `<div class="tb-sec" data-key="tb-atks"><h3 class="so-h3">${icon('sword')}${th('table.me.attacks')}</h3>
      ${sa ? `<button type="button" class="chip tb-sneak${sneakOn ? ' on' : ''}" aria-pressed="${sneakOn}" data-a="cb-sneak">${icon('target')}<span>${ctx.term('Sneak Attack', 'Attaque sournoise')} ${esc(sa)}</span></button>` : ''}
      <ul class="list tb-atklist">${d.attacks.map((w, i) => `<li data-key="tb-atk-${i}"><span class="tb-atk-n"><b>${atkRef(ctx, w, esc(wname(w)))}</b><small class="muted">${esc([w.range ? ctx.distText(w.range) : '', w.mastery && w.masteryActive !== false ? ((k) => (k ? ctx.termText(k.en, k.fr) : w.mastery))(knownTerm(w.mastery)) : ''].filter(Boolean).join(' · '))}</small>${attackOptionsHtml(ctx, char, d, w, i)}</span>
        <span class="row nowrap"><button type="button" class="btn tb-hit" data-a="cb-atk" data-char="${cid}" data-i="${i}" aria-label="${th('table.me.rollHit', { name: wname(w), bonus: signA(w.hit - d.d20malus) })}">${icon('target')}<span>${esc(signA(w.hit - d.d20malus))}</span></button>
        <button type="button" class="btn primary tb-wdmg${ctx.ui.tbHit === `${char.id}:${i}` ? ' tb-next' : ''}" data-a="cb-dmg" data-char="${cid}" data-i="${i}" aria-label="${th('table.me.rollDmg', { name: wname(w), dmg: w.dmg })}${ctx.ui.tbHit === `${char.id}:${i}` ? ` · ${th('table.me.dmgNow')}` : ''}">${icon('sword')}<span>${esc(w.dmg)}${sneakOn && sa ? ` + ${esc(sa)}` : ''}</span></button></span></li>`).join('')}</ul>
      <div data-key="tb-rollzone" class="tb-rollzone">${roll}</div></div>` : '';
  // 2.0 (chantier F) : « Mon tour » (cases, actions du SRD, action bonus et réaction de la fiche, rappels, phrase à
  // dire), puis les effets en cours ; les propositions du moteur restent visibles (gestionnaire commun, chantier G1)
  const turn = myTurnHtml(ctx, char, { combat, key: 'tb-turn', inMe: true });
  const offers = typeof E.offersHtml === 'function' ? E.offersHtml(ctx, char, { key: 'tb-offers' }) || '' : '';
  return `<section class="card tb-me${isTurn ? ' tb-myturn' : ''}" data-key="tb-me" aria-labelledby="tb-me-h">
    <div class="card-h"><h2 id="tb-me-h">${icon('user')}<span>${esc(char.name)}</span></h2><span class="pill${isTurn ? ' brand' : ' line'}">${th(isTurn ? 'table.me.yourTurn' : 'table.me.title')}</span></div>
    ${hpRow}${death}${offers}${turn}${atks}${conds}${effectsHtml(ctx, char, { key: 'tb-fx' })}
    <div class="tb-sec tb-cmd" data-key="tb-cmd">${commandBar(ctx, { id: 'combat', hint: false })}<p class="hint">${th('table.me.cmdHint')}</p></div>
  </section>`;
}

/** QA joueur J-33 : le résultat d'un jet de la carte « Mon personnage » aussi en toast (dés physiques compris). */
const rollToast = (ctx, r) => { if (r) ctx.toast(`${r.label || r.expr} → ${r.total}${r.crit ? ` · ${ctx.t('w.des.crit')}` : r.fumble ? ` · ${ctx.t('w.des.fumble')}` : ''}`, { ms: 6000 }); };

function logHtml(ctx, combat) {
  const { th, esc, icon } = ctx;
  const lead = combat.canDrive;
  const names = new Set(combat.order.map((c) => c.name));
  const lines = (combat.log || []).slice().reverse().map((l) => ({ l, p: logEntry(l) }))
    .filter(({ p }) => lead || ((!p.name || names.has(p.name)) && p.code !== 'added'));
  if (!lines.length) return '';
  const text = ({ p }) => (p.code === 'raw' ? p.text : ctx.t('soiree.log.' + p.code, { name: p.name || '', n: p.n ?? '' }));
  return `<details class="card so-log" data-key="log"><summary><h2>${icon('scroll')}<span>${th('soiree.combat.log', { n: lines.length })}</span></h2></summary>
    <ol class="so-logl">${lines.slice(0, 40).map((x, i) => `<li data-key="l-${i}-${esc(x.l.t)}"><span class="muted num">${esc(ctx.fmtDate(x.l.t, 'time'))}</span> ${esc(text(x))}${x.l.by ? ` <span class="muted small">· ${esc(S.memberName(ctx, x.l.by))}</span>` : ''}</li>`).join('')}</ol></details>`;
}

// ------------------------------------------------------------ rendu
/** Retour vers la carte (2.2) : plateaux reliés à ce combat que le lecteur peut voir (liste donnée par le serveur). */
function mapLinks(ctx, combat) {
  const { th, icon, esc } = ctx;
  const maps = (combat.maps || []).slice(0, 3);
  return maps.map((m) => `<a class="btn sm so-tomap" data-key="tomap-${esc(m.id)}" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: m.id }))}" title="${th('plateau.fight.toMapTitle', { name: m.title })}">${icon('map')}<span>${th('plateau.fight.toMap')}${maps.length > 1 ? ` · ${esc(m.title)}` : ''}</span></a>`).join('');
}

function renderCombat(ctx, combat) {
  const { th, icon, esc } = ctx;
  const lead = combat.canDrive;
  const cur = currentTurn(combat);
  // « C'est à toi ! » (son, vibration, Fin de mon tour) : le bandeau fixe de la coquille, sous l'en-tête, partout et ici
  const groups = groupCombatants(combat.order);
  const o = { lead, curId: combat.turnId };
  const turnLine = cur ? th('soiree.combat.turnOf', { name: cur.name }) : th('soiree.combat.waiting');
  const turn = `<section class="card so-turn" data-key="turn" aria-live="polite">
      <div class="so-turn-l"><span class="pill brand so-round">${th('soiree.combat.round', { n: combat.round })}</span><b class="so-turnname">${esc(turnLine)}</b></div>
      ${lead ? `<div class="row nowrap so-turnbtns">${S.isGm(ctx) ? `<button type="button" class="btn sv-callbtn" data-a="sv-callinit" title="${th('soir.gm.callInitHint')}">${icon('d20')}<span class="so-hide-sm">${th('soir.gm.callInit')}</span><span class="sr">${th('soir.gm.callInit')}</span></button>` : ''}<button type="button" class="btn" data-a="zone-open" title="${th('zone.title')}">${icon('flame')}<span class="so-hide-sm">${th('zone.short')}</span><span class="sr">${th('zone.title')}</span></button><button type="button" class="btn" data-a="cb-prev" aria-label="${th('soiree.combat.prev')}">${icon('chevl')}<span class="so-hide-sm">${th('soiree.combat.prev')}</span></button>
        <button type="button" class="btn primary lg" data-a="cb-next">${th('soiree.combat.next')}${icon('chev')}</button></div>` : ''}
    </section>`;
  // 3.0 (UX4) : rejoindre, ajouter, alliés, journal et fin regroupés (.so-side) : colonne de droite à partir de la
  // tablette (mise-en-page-combat.css) ; au téléphone, le groupe s'efface (display: contents) et l'ordre reste le même
  const order = combat.order.length
    ? `<ol class="so-order" data-mvt-flip aria-label="${th('soiree.combat.order')}">${groups.map((g) => groupHtml(ctx, combat, g, o)).join('')}</ol>`
    : `<div class="empty"><p>${th('soiree.combat.emptyOrder')}</p></div>`;
  return `${turn}
    ${expiredHtml(ctx, combat)}
    ${meCard(ctx, combat)}
    ${lead ? zoneCardHtml(ctx, combat) : ''}
    ${lead ? actsCardHtml(ctx, combat) : ''}
    <section class="card so-ordercard" data-key="order" aria-labelledby="so-ord-h"><div class="card-h"><h2 id="so-ord-h">${icon('sword')}<span>${esc(combat.name || th('soiree.combat.order'))}</span></h2>${lead ? `<span class="pill line">${icon('shield')}${th('soiree.combat.youLead')}</span>` : ''}${mapLinks(ctx, combat)}</div>${order}</section>
    <div class="so-side" data-key="side">${joinHtml(ctx, combat)}
    ${S.isGm(ctx) ? difficulteCardHtml(ctx, combat) : ''}
    ${lead ? addHtml(ctx) : ''}
    ${alliesHtml(ctx, combat)}
    ${logHtml(ctx, combat)}
    ${lead ? `<div class="row end so-endrow" data-key="endrow"><button type="button" class="btn ghost danger" data-a="cb-end">${icon('flag')}<span>${th('soiree.combat.end')}</span></button></div>` : ''}</div>`;
}

// ------------------------------------------------------------ feuilles (gestes du meneur et du joueur)
function findC(ctx, id) { return (S.useCombat(ctx).combat?.order || []).find((c) => c.id === id) || (ctx.store.get(ctx.path('/combat'))?.current?.order || []).find((c) => c.id === id); }

/**
 * Tour suivant. 3.0 (UX6) : pour le meneur, annulable (retour au combattant d'avant, même si le serveur a sauté des
 * créatures vaincues) et rétablissable. Un joueur qui finit son propre tour ne revient pas en arrière (seul le meneur
 * recule le tour, comme sur le serveur) : rien n'est poussé dans la pile. Exporté pour la palette (UX1).
 */
export async function nextTurn(ctx) {
  const before = ctx.store.get(ctx.path('/combat'))?.current;
  const res = await S.combatOp(ctx, 'next');
  if (!before?.canDrive || !before.turnId) return res;
  const fromId = before.turnId;
  const fromRound = before.round || 1;
  const name = before.order?.find((x) => x.id === fromId)?.name || '';
  const back = async () => {
    for (let i = 0; i < Math.max(1, before.order?.length || 1); i++) {
      const r = await S.combatOp(ctx, 'prev');
      if (!r || (r.turnId === fromId && (r.round || 1) === fromRound) || (r.round || 1) < fromRound) break;
    }
  };
  ctx.pushUndo(ctx.t('soiree.combat.undoNext', { name }), back, { redo: () => S.combatOp(ctx, 'next') });
  return res;
}

/** Dégâts ou soins d'un monstre (meneur) : le pavé de PV commun, sans PV temporaires. Annulable. */
async function hpSheet(ctx, c, mode = 'damage') {
  const r = await openHpPad({ title: `${ctx.icon('heart')} ${ctx.th('table.hp.title', { name: c.name })}`, mode, modes: ['damage', 'heal'], hp: c.hp || null });
  if (!r) return;
  const { n } = r;
  const heal = r.mode === 'heal';
  const before = c.hp ? { ...c.hp } : null;
  const args = heal && c.hp ? { id: c.id, hp: { current: Math.min(c.hp.max, c.hp.current + n), max: c.hp.max }, log: true } : { id: c.id, damage: heal ? -n : n };
  try {
    const res = await S.combatOp(ctx, 'update', args);
    const after = res?.order?.find((x) => x.id === c.id);
    ctx.toast(ctx.t(heal ? 'soiree.combat.healed' : 'soiree.combat.damaged', { name: c.name, n, hp: after?.hp ? `${after.hp.current}/${after.hp.max}` : '?' }), { type: 'ok' });
    // 3.0 (UX6) : annuler remet les PV d'avant ; rétablir rejoue le même geste
    if (before) ctx.pushUndo(ctx.t('soiree.combat.undoHp', { name: c.name }), () => S.combatOp(ctx, 'update', { id: c.id, hp: before, log: true }), { redo: () => S.combatOp(ctx, 'update', args) });
    ctx.play('tap');
  } catch (err) { ctx.toast(err.message, { type: 'error' }); }
}

/** États d'un combattant non joueur (meneur) : un toucher ajoute ou retire, tout de suite (annulable). Épuisement compris. */
function condSheet(ctx, c) {
  const norm = (x) => (String(x).toLowerCase() === 'exhaustion' ? 'exhaustion' : CONDITIONS.find((y) => y.id === x || y.en.toLowerCase() === String(x).toLowerCase())?.id || x);
  const cur = () => (findC(ctx, c.id)?.conditions || c.conditions || []).map(norm);
  const list = [...CONDITIONS.map((x) => [x.id, ctx.term(x.en, x.fr)]), ['exhaustion', ctx.term('Exhaustion', 'Épuisement')]];
  // durées (QA MJ-10) : le meneur, pour une créature qui n'est pas un personnage joueur
  const lead = !!(S.useCombat(ctx).combat || ctx.store.get(ctx.path('/combat'))?.current)?.canDrive && c.kind !== 'pc';
  const durations = () => {
    const fresh = findC(ctx, c.id) || c;
    const on = cur().filter((x) => x !== 'exhaustion');
    if (!lead || !on.length) return '';
    return `<h3 class="so-h3">${ctx.icon('hourglass')}${ctx.th('q2.cond.durations')}</h3><p class="hint">${ctx.th('q2.cond.durHint')}</p>
      <ul class="list so-durs">${on.map((x) => { const tm = timerOf(fresh, x); return `<li data-key="d-${ctx.esc(x)}"><span class="grow"><span class="t">${ctx.esc(condLabel(ctx, x))}</span><br><span class="s">${tm ? ctx.esc(`${timerShort(ctx, tm)} · ${timerLong(ctx, tm)}`) : ctx.th('q2.cond.noDur')}</span></span>
        <button type="button" class="btn sm" data-dur="${ctx.esc(x)}">${ctx.icon('hourglass')}<span>${ctx.th(tm ? 'q2.cond.change' : 'q2.cond.set')}</span></button>${tm ? `<button type="button" class="iconbtn sm" data-durclear="${ctx.esc(x)}" aria-label="${ctx.th('q2.cond.clearOf', { cond: condLabel(ctx, x) })}" title="${ctx.th('q2.cond.clearOf', { cond: condLabel(ctx, x) })}">${ctx.icon('x')}</button>` : ''}</li>`; }).join('')}</ul>`;
  };
  const body = () => { const on = new Set(cur()); return `<p class="hint">${ctx.th('soiree.combat.condsHint')}</p><div class="chips so-condchips">${list.map(([id, label]) => `<button type="button" class="chip" data-cond="${ctx.esc(id)}" aria-pressed="${on.has(id)}"${peekCond(ctx, id)}>${label}</button>`).join('')}</div>${durations()}`; };
  const s = ctx.sheet({
    title: `${ctx.icon('flame')} ${ctx.th('soiree.combat.condsOf', { name: c.name })}`,
    body: body(),
    foot: `<button type="button" class="btn primary" data-close>${ctx.th('ui.close')}</button>`,
  });
  s.el.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-dur], [data-durclear]');
    if (d && !d.disabled) {
      d.disabled = true;
      try {
        if (d.dataset.durclear) await S.combatOp(ctx, 'condTimer', { id: c.id, cond: d.dataset.durclear, clear: true });
        else await timerForm(ctx, findC(ctx, c.id) || c, d.dataset.dur);
      } catch (err) { ctx.toast(err.message, { type: 'error' }); }
      s.setBody(body());
      return;
    }
    const b = e.target.closest('[data-cond]');
    if (!b || b.disabled) return;
    const prev = cur();
    const id = b.dataset.cond;
    const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
    b.setAttribute('aria-pressed', String(!prev.includes(id)));
    b.disabled = true;
    try {
      await S.combatOp(ctx, 'conditions', { id: c.id, conditions: next });
      ctx.announce(ctx.t('soiree.combat.condsSaved', { name: c.name }));
      ctx.pushUndo(ctx.t('soiree.combat.undoConds', { name: c.name }), () => S.combatOp(ctx, 'conditions', { id: c.id, conditions: prev }), { redo: () => S.combatOp(ctx, 'conditions', { id: c.id, conditions: next }) });
      ctx.play('tap');
    } catch (err) { ctx.toast(err.message, { type: 'error' }); }
    b.disabled = false;
    s.setBody(body());
  });
}

/**
 * Durée d'un état d'une créature (meneur) : N rounds, jusqu'au début ou à la fin du tour d'un combattant. Par défaut :
 * 1 round, jusqu'à la fin du tour de la créature elle-même (« until the end of its next turn », formule fréquente du SRD).
 */
async function timerForm(ctx, c, cond) {
  const combat = S.useCombat(ctx).combat || ctx.store.get(ctx.path('/combat'))?.current;
  const tm = timerOf(c, cond);
  const who = (combat?.order || []).map((x) => [x.id, x.id === c.id ? ctx.t('q2.cond.itself', { name: x.name }) : x.name]);
  const v = await ctx.form({
    title: ctx.t('q2.cond.formTitle', { cond: condLabel(ctx, cond), name: c.name }),
    intro: `<p class="hint">${ctx.th('q2.cond.formHint')}</p>`,
    fields: [
      { id: 'rounds', label: ctx.t('q2.cond.rounds'), type: 'number', min: 1, max: 100, value: tm?.rounds ?? 1, required: true, autofocus: true, hint: ctx.t('q2.cond.roundsHint') },
      { id: 'edge', label: ctx.t('q2.cond.edge'), type: 'seg', value: tm?.edge || 'end', options: [['end', ctx.t('q2.cond.edgeEnd')], ['start', ctx.t('q2.cond.edgeStart')]], full: true },
      { id: 'ref', label: ctx.t('q2.cond.ref'), type: 'select', value: tm?.ref || c.id, options: who, full: true },
    ],
    ok: ctx.t('ui.save'),
  });
  if (!v) return;
  const rounds = Math.max(1, Math.min(100, Math.trunc(Number(v.rounds)) || 1));
  await S.combatOp(ctx, 'condTimer', { id: c.id, cond, rounds, edge: v.edge === 'start' ? 'start' : 'end', ref: v.ref || c.id });
  ctx.announce(ctx.t('q2.cond.saved', { cond: condLabel(ctx, cond), name: c.name }));
}

/** États de MON personnage (sa fiche, la seule vérité) : un toucher ajoute ou retire par le moteur, annulable. */
function charCondSheet(ctx, charId) {
  const get = () => charById(ctx, charId) || (ctx.store.get(ctx.path('/characters'))?.items || []).find((x) => x.id === charId && x.mine && x.sheet);
  const char = get();
  if (!char) return;
  const body = () => {
    const ch = get() || char;
    const on = new Set((ch.sheet?.conditions || []).map((x) => x.id));
    const exh = Number(ch.sheet?.exhaustion) || 0;
    return `<p class="hint">${ctx.th('table.me.condsHint')}</p><div class="chips so-condchips">${CONDITIONS.map((x) => `<button type="button" class="chip" data-cond="${ctx.esc(x.id)}" aria-pressed="${on.has(x.id)}"${peekCond(ctx, x.id)}>${ctx.term(x.en, x.fr)}</button>`).join('')}</div>
      <div class="row between tb-exh"><span><b>${ctx.term('Exhaustion', 'Épuisement', { bold: false })}</b> <span class="num">${exh}/6</span></span><span class="row nowrap"><button type="button" class="iconbtn bordered" data-exh="-1"${exh > 0 ? '' : ' disabled'} aria-label="${ctx.th('table.me.exhLess')}">${ctx.icon('minus')}</button><button type="button" class="iconbtn bordered" data-exh="1"${exh < 6 ? '' : ' disabled'} aria-label="${ctx.th('table.me.exhMore')}">${ctx.icon('plus')}</button></span></div>`;
  };
  const s = ctx.sheet({
    title: `${ctx.icon('flame')} ${ctx.th('soiree.combat.condsOf', { name: char.name })}`,
    body: body(),
    foot: `<button type="button" class="btn primary" data-close>${ctx.th('ui.close')}</button>`,
  });
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cond], [data-exh]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      if (b.dataset.cond) await act(ctx, get(), 'condition', { id: b.dataset.cond });
      else await act(ctx, get(), 'exhaustion', { delta: Number(b.dataset.exh) });
    } catch (err) { ctx.toast(err.message, { type: 'error' }); }
    s.setBody(body());
  });
}

function editSheet(ctx, c) {
  const combat = S.useCombat(ctx).combat || ctx.store.get(ctx.path('/combat'))?.current;
  const lead = combat?.canDrive;
  if (!lead) { if (c.kind === 'pc' && c.ownerId === ctx.me?.id) charCondSheet(ctx, c.characterId); else condSheet(ctx, c); return; }
  const npc = c.kind !== 'pc';
  const mine = c.kind === 'pc' && c.ownerId === ctx.me?.id;
  const { th, esc, icon } = ctx;
  // les états d'un personnage joueur sont ceux de sa fiche : seul son joueur les change (le MJ les voit en direct)
  const s = ctx.sheet({
    title: `${icon('more')} ${esc(c.name)}`,
    body: `${npc || mine ? `<div class="row so-editq">${npc ? `<button type="button" class="btn" data-x="hp">${icon('heart')}<span>${th('soiree.combat.hpBtn')}</span></button>` : ''}
        <button type="button" class="btn" data-x="cond">${icon('flame')}<span>${th('soiree.combat.condsBtn')}</span></button>
        ${npc && !c.creature && !c.follower ? `<button type="button" class="btn" data-x="hide">${icon(c.hidden ? 'eye' : 'eyeoff')}<span>${th(c.hidden ? 'soiree.combat.revealShort' : 'soiree.combat.hideShort')}</span></button>` : ''}</div>`
      : `<p class="hint tb-pchint">${icon('flame')} ${th('table.combat.pcCondsHint', { name: c.name })}</p>`}
      <form class="form" data-edit-form>
        <div class="field"><label for="cbe-name">${th('soiree.combat.name')}</label><input id="cbe-name" name="name" type="text" maxlength="80" value="${esc(c.name)}"></div>
        ${npc ? `<div class="field"><label for="cbe-hpmax">${th('soiree.combat.hpMax')}</label><input id="cbe-hpmax" name="hpmax" type="number" min="0" max="9999" value="${esc(c.hp?.max ?? '')}"></div>
        <div class="field"><label for="cbe-ac">${th('w.perso.ac')}</label><input id="cbe-ac" name="ac" type="number" min="0" max="40" value="${esc(c.ac ?? '')}"></div>
        <label class="check full"><input type="checkbox" name="showHp"${c.showHp ? ' checked' : ''}><span>${th('soiree.combat.showHp')}<small>${th('soiree.combat.showHpHint')}</small></span></label>
        <div class="field full"><label for="cbe-note">${th('soiree.combat.note')}</label><input id="cbe-note" name="note" type="text" maxlength="500" value="${esc(c.note || '')}"></div>` : ''}
        <button type="submit" hidden></button></form>`,
    foot: `<button type="button" class="btn ghost danger" data-remove>${icon('trash')}<span>${th('soiree.combat.remove')}</span></button><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-save>${th('ui.save')}</button>`,
  });
  s.el.querySelectorAll('[data-x]').forEach((b) => {
    b.onclick = async () => {
      s.close(null);
      if (b.dataset.x === 'hp') await hpSheet(ctx, c);
      else if (b.dataset.x === 'cond') { if (mine) charCondSheet(ctx, c.characterId); else condSheet(ctx, c); }
      else await toggleHidden(ctx, [c.id], !c.hidden).catch((e) => ctx.toast(e.message, { type: 'error' }));
    };
  });
  const save = async (e) => {
    e?.preventDefault();
    const f = s.el.querySelector('[data-edit-form]');
    const args = { id: c.id };
    const name = f.name.value.trim();
    if (name && name !== c.name) args.name = name;
    if (npc) {
      const max = f.hpmax.value === '' ? null : Math.trunc(Number(f.hpmax.value));
      if (max != null && max !== c.hp?.max) args.hp = { current: Math.min(c.hp?.current ?? max, max), max };
      const ac = f.ac.value === '' ? null : Math.trunc(Number(f.ac.value));
      if (ac != null && ac !== c.ac) args.ac = ac;
      if (f.showHp.checked !== !!c.showHp) args.showHp = f.showHp.checked;
      if (f.note.value.trim() !== (c.note || '')) args.note = f.note.value.trim();
    }
    s.close(true);
    if (Object.keys(args).length > 1) { await S.combatOp(ctx, 'update', args).catch((err) => ctx.toast(err.message, { type: 'error' })); ctx.toast(ctx.t('ui.saved'), { type: 'ok' }); }
  };
  s.el.querySelector('[data-edit-form]').addEventListener('submit', save);
  s.el.querySelector('[data-save]').onclick = save;
  s.el.querySelector('[data-remove]').onclick = async () => {
    s.close(null);
    if (!(await ctx.confirm(ctx.t('soiree.combat.removeQ', { name: c.name }), { danger: true, ok: ctx.t('soiree.combat.remove') }))) return;
    await S.combatOp(ctx, 'remove', { id: c.id });
    ctx.toast(ctx.t('soiree.combat.removed', { name: c.name }));
  };
}

async function toggleHidden(ctx, ids, hidden) {
  for (const id of ids) await S.combatOp(ctx, 'update', { id, hidden });
  const c = findC(ctx, ids[0]);
  ctx.toast(ctx.t(hidden ? 'soiree.combat.hiddenDone' : 'soiree.combat.revealedDone', { name: c ? (ids.length > 1 ? c.name.replace(/\s+\d+$/, '') : c.name) : '' }), { type: 'ok' });
}

/** « Mon tour » : pendant mon tour, un jet d'attaque coche l'action Attaque (sauf si une autre action est déjà choisie). */
async function checkAttack(ctx, ch) {
  const combat = S.useCombat(ctx).combat;
  const me = combat?.order?.find((c) => c.characterId === ch.id);
  if (!me || combat.turnId !== me.id) return;
  const c = freshChar(ctx, ch.id) || ch;
  const turn = c.sheet?.combat?.active ? c.sheet.combat.turn || {} : null;
  if (!turn || turn['act.attack'] || Object.keys(turn).some((k) => k.startsWith('act.') && turn[k])) return;
  await act(ctx, c, 'combatFlag', { key: 'act.attack', on: true }, { quiet: true });
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'combat', scope: 'campaign', title: 'nav.combat', icon: 'sword', nav: true, order: 12 };
export default {
  ...lazy,

  render(ctx) {
    const { th, icon } = ctx;
    const { combat, loading, error } = S.useCombat(ctx);
    const head = `<header class="view-h" data-key="head"><div><h1>${th('soiree.combat.title')}</h1><p>${combat ? th(combat.canDrive ? 'soiree.combat.subLead' : 'soiree.combat.subPlayer') : th('soiree.combat.sub')}</p></div>${S.headTools(ctx)}</header>`;
    if (loading) return `${head}<section class="card" data-key="load">${S.skel(5)}</section>`;
    if (error) return `${head}<section class="card" data-key="err">${S.errBox(ctx, error, 'cb-retry')}</section>`;
    if (!combat) {
      const mineOpen = S.myChars(ctx).find((c) => c.sheet?.combat?.active);
      return `${head}${mineOpen ? bilanPromptHtml(ctx, mineOpen) : ''}<section class="card empty so-none" data-key="none"><p class="so-big">${icon('sword')}</p><p>${th('soiree.combat.none')}</p>
        ${S.isGm(ctx) ? `<button type="button" class="btn" data-a="sv-callinit">${icon('d20')}<span>${th('soir.gm.callInit')}</span></button>` : ''}
        ${S.isGuest(ctx) ? '' : `<button type="button" class="btn primary lg" data-a="cb-start">${icon('sword')}<span>${th('soiree.combat.start')}</span></button><p class="hint">${th(ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.combat.startHint' : 'soiree.combat.startHint')}</p>`}</section>
        ${endedCombatsHtml(ctx)}`;
    }
    return head + renderCombat(ctx, combat);
  },

  actions: {
    ...monActions,
    'cb-retry': (el, ctx) => { ctx.store.invalidate(ctx.path('/combat')); ctx.render(); },
    'cb-start': async (el, ctx) => {
      el.disabled = true;
      try {
        const res = await ctx.api.post(ctx.path('/combats'), { name: '', combatants: [] }, { queue: false });
        ctx.store.set(ctx.path('/combat'), { current: res });
        ctx.toast(ctx.t('soiree.combat.started'), { type: 'ok' });
      } catch (e) {
        if (e.status === 409) { ctx.store.invalidate(ctx.path('/combat')); ctx.toast(ctx.t('soiree.combat.already'), { type: 'warn' }); } else throw e;
      } finally { el.disabled = false; }
    },
    'cb-next': async (el, ctx) => {
      el.disabled = true;
      try { await nextTurn(ctx); ctx.play('tap'); } finally { el.disabled = false; }
    },
    'cb-prev': async (el, ctx) => { await S.combatOp(ctx, 'prev'); },
    'cb-end': async (el, ctx) => {
      const combat = S.useCombat(ctx).combat; if (!combat) return;
      if (!(await ctx.confirm(ctx.t('soiree.combat.endQ'), { danger: true, ok: ctx.t('soiree.combat.end') }))) return;
      const ended = await S.combatOp(ctx, 'end');
      // bilan du MJ : combat relu tel qu'il est terminé (dégâts sur tout le journal) ; rouvrable ensuite (QA MJ-11)
      if (S.isGm(ctx)) openGmBilan(ctx, ended && ended.order ? ended : combat).catch(() => {});
      const id = combat.id;
      const reopen = async () => {
        const r = await ctx.api.post(ctx.path(`/combats/${id}/ops`), { action: 'reopen', args: {} }, { queue: false });
        ctx.store.set(ctx.path('/combat'), { current: r });
      };
      ctx.toast(ctx.t('soiree.combat.ended'), { action: { label: ctx.t('undo.short'), run: () => reopen().catch((e) => ctx.toast(e.message, { type: 'error' })) } });
      ctx.pushUndo(ctx.t('soiree.combat.undoEnd'), reopen);
    },
    'cb-joinchar': (el, ctx) => ctx.set({ joinChar: el.value }),
    'cb-roll-join': async (el, ctx) => {
      const char = S.myChars(ctx).find((c) => c.id === el.dataset.char); if (!char) return;
      el.disabled = true;
      try {
        const r = await rollInitiative(ctx, char);
        if (!r) return; // son et petite carte du jet : afterRoll (_des-fx.js), dans rollInitiative
        await joinCombat(ctx, char, r.total);
      } finally { el.disabled = false; }
    },
    'cb-tie': (el, ctx) => S.combatOp(ctx, 'tieMove', { id: el.dataset.id, dir: el.dataset.dir }),
    // durée écoulée (QA MJ-10) : retirer l'état, ou le garder sans durée
    'cb-timer-drop': async (el, ctx) => {
      const c = findC(ctx, el.dataset.id); if (!c) return;
      const prev = c.conditions || [];
      const next = prev.filter((x) => S.condText(x) !== S.condText(el.dataset.cond));
      await S.combatOp(ctx, 'conditions', { id: c.id, conditions: next });
      ctx.toast(ctx.t('q2.cond.dropped', { cond: condLabel(ctx, el.dataset.cond), name: c.name }), { type: 'ok' });
      ctx.pushUndo(ctx.t('soiree.combat.undoConds', { name: c.name }), () => S.combatOp(ctx, 'conditions', { id: c.id, conditions: prev }));
    },
    'cb-timer-keep': async (el, ctx) => { await S.combatOp(ctx, 'condTimer', { id: el.dataset.id, cond: el.dataset.cond, clear: true }); },
    'cb-init': async (el, ctx) => {
      const c = findC(ctx, el.dataset.id); if (!c) return;
      const ids = el.dataset.group ? el.dataset.group.split(',') : [c.id];
      const v = await ctx.form({ title: ctx.t(c.init == null ? 'soiree.combat.initFor' : 'soiree.combat.initOf', { name: ids.length > 1 ? c.name.replace(/\s+\d+$/, '') : c.name, n: c.init ?? '' }), fields: [{ id: 'init', label: ctx.t('soiree.combat.init'), type: 'number', min: -20, max: 60, value: c.init ?? '', required: true, autofocus: true }], ok: ctx.t('ui.save') });
      if (!v || v.init === '') return;
      for (const id of ids) await S.combatOp(ctx, 'setInit', { id, init: Math.trunc(v.init) });
    },
    // carte « Mon personnage » : tout passe par l'API d'actions de personnage (moteur, toast, annulation)
    'cb-cond': (el, ctx) => { const ch = charById(ctx, el.dataset.char); if (!ch) return null; return act(ctx, ch, 'condition', el.dataset.id ? { id: el.dataset.id } : { name: el.dataset.name, on: false }); },
    'cb-conds-all': (el, ctx) => { const id = el.dataset.char || myEntry(ctx, S.useCombat(ctx).combat || {})?.char?.id; if (id) charCondSheet(ctx, id); },
    'cb-exh': (el, ctx) => { const ch = charById(ctx, el.dataset.char); return ch ? act(ctx, ch, 'exhaustion', { delta: Number(el.dataset.d) }) : null; },
    // inspiration : on/off explicite (pas de bascule qui retirerait ce qu'on vient de cocher)
    'cb-insp': (el, ctx) => { const ch = charById(ctx, el.dataset.char); return ch ? act(ctx, ch, 'inspiration', { on: !ch.sheet.inspiration }) : null; },
    'cb-conc-off': (el, ctx) => { const ch = charById(ctx, el.dataset.char); return ch ? act(ctx, ch, 'concentration', { on: false }) : null; },
    'cb-ds': (el, ctx) => { const ch = charById(ctx, el.dataset.char); return ch ? act(ctx, ch, 'deathSave', { result: el.dataset.k }) : null; },
    'cb-ds-roll': async (el, ctx) => {
      const ch = charById(ctx, el.dataset.char); if (!ch) return;
      const req = { expr: '1d20', label: ctx.termText('Death Saving Throw', 'Jet de sauvegarde contre la mort'), o: { characterId: ch.id, kind: 'death', sheet: ch.sheet } };
      const r = await rollDice(ctx, req.expr, req.label, req.o);
      if (!r) return;
      ctx.ui.tbReq = null; // jet contre la mort : la valeur part tout de suite au moteur (qui propose lui-même la Chance)
      ctx.set({ tbRoll: { ...r, cid: ch.id } });
      await act(ctx, ch, 'deathSave', { roll: r.nat ?? r.total });
    },
    'cb-sneak': (el, ctx) => ctx.set({ sneak: !ctx.ui.sneak }),
    // Chance halfeline (SRD 5.2.1 p. 85, « you can reroll the die ») : relance du 1 naturel, proposée au joueur
    'sv-luck': async (el, ctx) => {
      const ch = charById(ctx, el.dataset.char); const req = ctx.ui.tbReq; if (!ch || !req) return;
      const r = await rollDice(ctx, req.expr, `${req.label} · ${ctx.termText('Luck', 'Chance')}`, { ...req.o, sheet: ch.sheet, luck: false });
      if (!r) return;
      ctx.ui.critNext = !!r.crit;
      ctx.ui.tbReq = null;
      ctx.set({ tbRoll: { ...r, offers: [], cid: ch.id }, ...(req.hit ? { tbHit: req.hit } : {}) });
    },
    'cb-atk': async (el, ctx) => {
      const ch = charById(ctx, el.dataset.char); if (!ch) return;
      const d = derive(ch.sheet); const i = Number(el.dataset.i); const w = d.attacks[i]; if (!w) return;
      const total = w.hit - d.d20malus;
      const name = ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn;
      const req = { expr: `1d20${total ? signA(total) : ''}`, label: ctx.t('espace.atk.hitLabel', { name }), o: { characterId: ch.id, kind: 'attack', sheet: ch.sheet, weapon: { ability: w.abilityUsed, heavyDis: w.heavyDis }, critOn: w.critOn }, hit: `${ch.id}:${i}` };
      const r = await rollDice(ctx, req.expr, req.label, req.o);
      if (!r) return;
      ctx.ui.tbReq = req;
      ctx.ui.critNext = !!r.crit;
      ctx.set({ tbRoll: { ...r, cid: ch.id }, tbHit: `${ch.id}:${i}` });
      rollToast(ctx, r);
      // « Mon tour » : un jet d'attaque coche l'action Attaque (pendant mon tour, si elle ne l'est pas déjà)
      checkAttack(ctx, ch).catch(() => {});
    },
    // glisser la ligne d'une créature (3.0, lot 3, UX5) : le pavé s'ouvre sur les dégâts ou sur les soins
    'cb-glisse-dmg': async (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) await hpSheet(ctx, c, 'damage'); },
    'cb-glisse-heal': async (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) await hpSheet(ctx, c, 'heal'); },
    'cb-dmg': async (el, ctx) => {
      if (el.dataset.id) { const c = findC(ctx, el.dataset.id); if (c) await hpSheet(ctx, c); return; }
      const ch = charById(ctx, el.dataset.char); if (!ch) return;
      const d = derive(ch.sheet); const w = d.attacks[Number(el.dataset.i)]; if (!w) return;
      let expr = String(w.dmg).replace(/\s+/g, '');
      const sneak = ctx.ui.sneak && sneakDice(d);
      if (sneak) expr += '+' + sneak;
      const crit = !!ctx.ui.critNext;
      if (crit) expr = critExpr(expr);
      const name = ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn;
      const label = ctx.t(crit ? 'espace.atk.dmgCritLabel' : 'espace.atk.dmgLabel', { name }) + (sneak ? ` + ${ctx.termText('Sneak Attack', 'Attaque sournoise')}` : '');
      // Savage Attacker (R11) : deux jets des dés de l'arme, le meilleur proposé ; une fois par tour
      const savage = !!ctx.ui.svSavage && (w.options || []).includes('savage-attacker');
      const gwf = { nature: 'damage', ...(w.minDie ? { minDie: w.minDie } : {}) }; // Great Weapon Fighting (N12) ; dégâts pour l'écran de table
      const r = savage ? await savageDamage(ctx, ch, expr, label, gwf) : await rollDice(ctx, expr, label, { characterId: ch.id, ...gwf });
      if (!r) return;
      if (savage) ctx.ui.svSavage = false;
      ctx.ui.critNext = false;
      ctx.set({ tbRoll: { ...r, cid: ch.id }, tbHit: null, ...(sneak ? { sneak: false } : {}) });
      rollToast(ctx, r);
    },
    'cb-res-use': (el, ctx) => { const ch = charById(ctx, el.dataset.char); return ch ? act(ctx, ch, 'useResource', { id: el.dataset.id }) : null; },
    'cb-edit': (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) editSheet(ctx, c); },
    'cb-hide': async (el, ctx) => { const c = findC(ctx, el.dataset.id); if (c) await toggleHidden(ctx, [c.id], !c.hidden); },
    'cb-hide-group': async (el, ctx) => {
      const ids = el.dataset.ids.split(',');
      const any = ids.some((id) => findC(ctx, id)?.hidden);
      await toggleHidden(ctx, ids, !any);
    },
    'cb-pick': async (el, ctx) => {
      const map = await S.loadMonsters();
      const rec = map.get(el.dataset.id);
      ctx.set({ pick: { id: el.dataset.id, name: monsterName(rec, S.tableLang(ctx)) || el.textContent.trim(), hp: rec?.hp ?? '', ac: rec?.ac ?? '', mod: monsterInitMod(rec), count: 1, hidden: false } });
      setTimeout(() => document.getElementById('cb-count')?.focus(), 40);
    },
    'cb-custom': (el, ctx) => { ctx.set({ pick: { id: null, name: String(ctx.ui.q || '').trim(), hp: '', ac: '', mod: 0, count: 1, hidden: false } }); setTimeout(() => document.getElementById('cb-name')?.focus(), 40); },
    'cb-unpick': (el, ctx) => ctx.set({ pick: null }),
    'cb-addpc': async (el, ctx) => {
      const combat = S.useCombat(ctx).combat;
      const inIds = new Set((combat?.order || []).map((c) => c.characterId).filter(Boolean));
      const rest = S.useChars(ctx).list.filter((c) => c.status === 'active' && !inIds.has(c.id));
      if (!rest.length) return;
      const v = await ctx.form({
        title: ctx.t('soiree.combat.addPc'),
        fields: [{ id: 'characterId', label: ctx.t('soiree.combat.who'), type: 'select', options: rest.map((c) => [c.id, `${c.name} (${c.hors ? (c.hors.joueur ? ctx.t('tj.hors.by', { name: c.hors.joueur }) : ctx.t('tj.hors.pill')) : c.ownerName})`]), value: rest[0].id }, { id: 'init', label: ctx.t('soiree.combat.init'), type: 'number', min: -20, max: 60, required: true, autofocus: true }],
        ok: ctx.t('soiree.combat.addGo'),
      });
      if (!v) return;
      const c = rest.find((x) => x.id === v.characterId);
      await S.combatOp(ctx, 'add', { combatants: [{ kind: 'pc', characterId: v.characterId, name: c?.name || '', init: Math.trunc(v.init) }] });
      ctx.toast(ctx.t('soiree.combat.pcAdded', { name: c?.name || '' }), { type: 'ok' });
    },
  },

  forms: {
    'cb-join': async (form, ctx, values) => {
      const init = String(values.init ?? '').trim();
      if (init === '' || !Number.isFinite(Number(init))) { ctx.toast(ctx.t('soiree.combat.initMissing'), { type: 'warn' }); form.querySelector('#cb-init-in')?.focus(); return; }
      const char = S.myChars(ctx).find((x) => x.id === values.characterId);
      if (char) await joinCombat(ctx, char, Math.trunc(Number(init)));
    },
    'cb-add': async (form, ctx, values) => {
      const p = ctx.ui.pick; if (!p) return;
      const name = String(values.name || '').trim();
      if (!name) { form.querySelector('#cb-name')?.focus(); return; }
      const srd = p.id ? await S.loadMonsters() : new Map();
      const m = { srd: p.id || null, name, count: values.count, hp: values.hp === '' ? null : values.hp, ac: values.ac === '' ? null : values.ac, init: values.init === '' ? null : values.init, hidden: !!form.querySelector('[name="hidden"]')?.checked };
      const combatants = encounterCombatants([m], { srd, lang: S.tableLang(ctx), rng: rand });
      if (!combatants.length) return;
      await S.combatOp(ctx, 'add', { combatants });
      ctx.set({ pick: null, q: '' });
      ctx.toast(ctx.t(m.hidden ? 'soiree.combat.addedHidden' : 'soiree.combat.added', { n: combatants.length, name, init: combatants[0].init }), { type: 'ok' });
      ctx.play('ok');
      setTimeout(() => document.getElementById('cb-q')?.focus(), 40);
    },
  },
};
