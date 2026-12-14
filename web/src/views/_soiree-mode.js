/* Chantier F (2.0) « Soirée » : accueil selon le moment (vision G2) et mode Soirée (vision A2).
   - Pendant une session (« live ») : « Ce soir » réunit le bandeau du personnage (coquille), « Mon tour », les effets en
     cours, le combat (résumé, rejoindre), le fil commun et, pour le MJ, ses gestes vers les téléphones (« Lancez
     l'initiative », « Pause » / « Reprise »). L'écran reste allumé (Screen Wake Lock, réglable, repli silencieux) ; les
     notifications non urgentes attendent la pause (cloche, _soiree.js ; push retenus côté serveur).
   - Avant : prochaine sortie, quoi de neuf, à faire. Après : la dernière soirée, l'XP reçue, le butin à partager.
   Le tableau de bord personnalisable reste à un toucher (« Tableau de bord »). Fichier « _ » : pas une vue. */
import * as S from './_soiree.js';
import { feedKey, feedItem, joinSession } from './_session-fil.js'; // 4.0 (poids-3) : l'écran Session est à la demande
import { chuchoCardHtml } from './_soiree-chuchotements.js'; // 3.0 (JO4) : chuchotements à la table
import { myTurnHtml, effectsHtml, bilanPromptHtml } from './_soiree-tour.js';
import { momentOf, pauseOf, FEED_KINDS, FEED_ICONS, myCombatant, currentTurn } from './_soiree-logic.js';
import { lastEndedSession } from './_shared.js';
import { recapsKey, tientBilan, bilanEntreJoueurs } from './_bilan.js';
import { gmRequestsHtml } from './_jets.js';
import { tableClocksHtml } from './_horloges.js'; // 2.4 (M7)
import { pendantCardHtml } from './_pendant.js'; // 3.1 (lot 6, MJ4) : « pendant ce temps… » publié avant la session
import { xCardButton } from './_securite.js';
import { pollSlotHtml, askButton, usePoll, betweenCardHtml, canAskBetween } from './_sondage.js'; // sondage éclair (2.8, J8) ; entre deux soirées (3.2, JO10)
import { pretiresCardHtml } from './_pretires.js'; // 3.2 (JO8) : personnages prétirés
import { voiceCardHtml } from './_notes-vocales.js'; // 3.2 (JO9) : notes vocales de session
import { sceneCardHtml, immersionButton } from './_scene-joueur.js'; // 4.0 (immersion-scenes) : scène en cours, mode immersion
import { derive } from '../../../shared/rules/character.js';
import { registerGlobalActions } from '../core/actions.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, ls } from '../core/util.js';
import { app } from '../core/app.js';
import { viewOn } from '../core/modules.js';

// ------------------------------------------------------------ écran allumé (Screen Wake Lock)
const WAKE_KEY = 'gdg.soir.wake';
/** L'écran doit-il rester allumé pendant la soirée ? (réglage de l'appareil, oui par défaut) */
export const wakeWanted = () => ls.get(WAKE_KEY, true) !== false;
export const wakeSupported = () => typeof navigator !== 'undefined' && !!navigator.wakeLock?.request;
let lock = null;
let wanted = false;
/** Demande (ou relâche) le verrou d'écran ; échec ou absence de prise en charge : rien (repli silencieux). */
export async function holdWake(on) {
  wanted = !!on;
  if (!on) { try { await lock?.release(); } catch (e) { /* déjà relâché */ } lock = null; return false; }
  if (lock || !wakeSupported() || document.visibilityState !== 'visible') return !!lock;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener?.('release', () => { lock = null; });
    return true;
  } catch (e) { lock = null; return false; }
}
export const wakeHeld = () => !!lock;
if (typeof document !== 'undefined') {
  // le navigateur relâche le verrou quand l'onglet est caché : on le reprend au retour
  document.addEventListener('visibilitychange', () => { if (wanted && document.visibilityState === 'visible') holdWake(true).then(() => app.render()); });
}

// ------------------------------------------------------------ moment
/** Moment de la soirée pour cette campagne : { moment, live (session), last (dernière terminée), here (présent), mode }. */
export function useMoment(ctx) {
  const live = S.useLive(ctx);
  const last = lastEndedSession(ctx);
  const moment = momentOf({ live: live.session, lastEnded: last.entry });
  const here = moment === 'live' && (live.session.data?.present || []).includes(ctx.me?.id);
  // soirée oubliée (lancée il y a plus de 12 h) : pas de bascule automatique, la carte « soirée en cours » suffit
  const fresh = moment === 'live' && Date.now() - (Date.parse(live.session.data?.startedAt || live.session.createdAt || '') || 0) < 12 * 3600000;
  // mode Soirée : pour les joueurs présents (une West Marches ne joue pas au complet), sauf s'ils ont choisi le tableau de
  // bord ; le MJ garde son tableau de bord (ses gestes y sont, en tête) et ouvre le mode Soirée d'un toucher
  const mode = moment === 'live' && ((here && fresh && !S.isGm(ctx)) || !!ctx.ui.svForce) && !dashChosen(live.session) && !ctx.ui.svDash;
  return { moment, live: live.session, loading: live.loading, last: last.entry, here, mode };
}
const DASH_KEY = 'gdg.soir.dash';
/** « Tableau de bord » choisi pendant cette soirée (mémorisé sur l'appareil, par session). */
const dashChosen = (s) => !!s && ls.get(DASH_KEY, null) === s.id;

const card = (key, title, iconName, body, extra = '') => `<section class="card sv-card" data-key="${key}" aria-labelledby="${key}-h"><div class="card-h"><h2 id="${key}-h">${icon(iconName)}<span>${title}</span></h2>${extra}</div>${body}</section>`;

/**
 * 4.0 premium (premium-ecrans) : la session en cours pour le panneau givré de la carte héroïque de l'accueil
 * (_couverture.js) : les mêmes gestes que la carte « Une session est en cours » (Je suis là, gestes du MJ, Mode Soirée,
 * sondage, plus discret : il passe en dernier), et les personnages présents. null hors session (ou pour un invité).
 */
export function liveHeros(ctx, m) {
  if (!m || m.moment !== 'live' || !m.live || ctx.role === 'guest') return null;
  const s = m.live;
  const gm = S.isGm(ctx);
  const p = pauseOf(s);
  const gest = gm ? `<button type="button" class="btn" data-a="sv-pause" data-on="${p ? '0' : '1'}">${icon(p ? 'flame' : 'clock')}<span>${th(p ? 'soir.gm.resume' : 'soir.gm.pause')}</span></button><button type="button" class="btn" data-a="sv-callinit">${icon('d20')}<span>${th('soir.gm.callInit')}</span></button>` : '';
  const actions = `${m.here || gm ? '' : `<button type="button" class="btn primary" data-a="sv-join">${icon('user')}<span>${th('soiree.session.join')}</span></button>`}
      ${gest}<button type="button" class="btn${m.here && !gm ? ' primary' : ''}" data-a="sv-mode" data-to="soir">${icon('campfire')}<span>${th('soir.mode.back')}</span></button>${askButton(ctx, { cls: 'btn ghost' })}`;
  const ids = new Set(s.data?.characters || []);
  return {
    titre: s.title, depuis: p ? p.at : s.data?.startedAt || s.createdAt, pause: !!p,
    texte: m.here || gm ? '' : th('pe.live.hint'), actions, presents: S.useChars(ctx).list.filter((c) => ids.has(c.id)),
  };
}

/**
 * Carte « Avant la soirée » / « Après la soirée » en tête du tableau de bord. heros : la session en cours est déjà
 * posée sur la carte héroïque de l'accueil (liveHeros) : seules les cartes qui l'accompagnent restent ici.
 */
export function momentHtml(ctx, m, { heros = false } = {}) {
  if (!m) return '';
  // 3.2 (JO10) : sondages entre deux sessions (ouverts ou tout juste clos), pour tous les membres, invité compris (sans vote)
  // 3.2 (JO8) : prétirés (le choisir, le rendre ; pour le MJ : les reprendre, les donner)
  const between = betweenCardHtml(ctx) + pretiresCardHtml(ctx);
  if (ctx.role === 'guest') return between;
  if (m.moment === 'live') {
    // une soirée est en cours : y entrer (« Je suis là ») ou revenir au mode Soirée
    const s = m.live;
    const gm = S.isGm(ctx);
    const p = pauseOf(s);
    const gest = gm ? `<button type="button" class="btn" data-a="sv-pause" data-on="${p ? '0' : '1'}">${icon(p ? 'flame' : 'clock')}<span>${th(p ? 'soir.gm.resume' : 'soir.gm.pause')}</span></button><button type="button" class="btn" data-a="sv-callinit">${icon('d20')}<span>${th('soir.gm.callInit')}</span></button>` : '';
    const body = `<p>${gm ? esc(s.title) : th('soir.mo.liveText', { title: s.title })}</p><div class="row sv-gmbtns">${m.here || gm ? '' : `<button type="button" class="btn primary" data-a="sv-join">${icon('user')}<span>${th('soiree.session.join')}</span></button>`}
      ${gest}${askButton(ctx)}<button type="button" class="btn${m.here && !gm ? ' primary' : ''}" data-a="sv-mode" data-to="soir">${icon('campfire')}<span>${th('soir.mode.back')}</span></button></div>`;
    return (heros ? '' : card('sv-moment', th('soir.mo.live'), 'campfire', body)) + pollSlotHtml(ctx, { key: 'mo-poll' }) + voiceCardHtml(ctx, { sessionId: s.id }) + between;
  }
  const { esc: e } = ctx;
  const items = [];
  const loots = (ctx.use(ctx.path('/entries?type=loot&limit=30&full=1')).data?.items || []).filter((l) => !l.data?.settled && (l.data?.participants || []).includes(ctx.me?.id));
  if (m.moment === 'after' && m.last) {
    items.push(`<li data-key="mo-last"><a class="li-link" href="${e(ctx.href({ cid: ctx.cid, view: 'session', id: 'brief' }))}"><span class="t">${icon('scroll')} ${th('soir.mo.lastSession', { title: m.last.title })}</span><span class="s">${th(m.last.body || m.last.data?.recap ? 'soir.mo.recapRead' : 'soir.mo.recapWrite')}</span></a></li>`);
    // bilan de la soirée : le MJ le prépare (retirer, écran de table, journal) ; les joueurs le lisent une fois publié ;
    // 4.2 (bilan-fiche) : dans une campagne entre joueurs, chaque joueur le prépare
    const recapHref = e(ctx.href({ cid: ctx.cid, view: 'bilan', id: m.last.id }));
    const recapPub = (ctx.use(recapsKey(ctx)).data?.items || []).some((x) => x.sessionId === m.last.id && x.published);
    if (S.isGm(ctx) || (tientBilan(ctx) && !recapPub)) items.push(`<li data-key="mo-recap"><a class="li-link" href="${recapHref}"><span class="t">${icon('rcLaurel')} ${th('recap.mo.gm')}</span><span class="s">${th(bilanEntreJoueurs(ctx) ? 'bf.recap.moHint' : 'recap.mo.gmHint')}</span></a></li>`);
    else if (recapPub) items.push(`<li data-key="mo-recap"><a class="li-link" href="${recapHref}"><span class="t">${icon('rcLaurel')} ${th('recap.mo.read')}</span><span class="s">${th('recap.mo.readHint')}</span></a></li>`);
    const c = ctx.character;
    if (c?.sheet) {
      const since = m.last.data?.startedAt || m.last.createdAt || '';
      const gained = (Array.isArray(c.sheet.xpLog) ? c.sheet.xpLog : []).filter((x) => String(x.at || '') >= since).reduce((n, x) => n + (Number(x.amount) || 0), 0);
      let up = false; try { up = !!derive(c.sheet).xp?.levelUpAvailable; } catch (err) { up = false; }
      if (gained || up) items.push(`<li data-key="mo-xp"><a class="li-link" href="${e(ctx.href({ cid: ctx.cid, view: 'fiche', id: c.id }))}"><span class="t">${icon('star')} ${gained ? th('soir.mo.xp', { n: gained, name: c.name }) : th('soir.mo.levelUp', { name: c.name })}</span>${gained && up ? `<span class="s">${th('soir.mo.levelUp', { name: c.name })}</span>` : ''}</a></li>`);
    }
  }
  if (m.moment === 'before' && viewOn('expeditions')) { // expéditions éteintes par le MJ (2.6, A14) : rien à proposer
    const ex = (ctx.use(ctx.path('/entries?type=expedition&limit=100&full=1')).data?.items || [])
      .filter((x) => ['proposed', 'scheduled'].includes(x.data?.status || 'proposed') && x.visibility === 'group' && (!x.data?.date || x.data.date >= new Date().toISOString().slice(0, 10)))
      .sort((a, b) => String(a.data?.date || '9999').localeCompare(String(b.data?.date || '9999')))[0];
    items.push(ex
      ? `<li data-key="mo-exp"><a class="li-link" href="${e(ctx.href({ cid: ctx.cid, view: 'expeditions' }))}"><span class="t">${icon('spCompass')} ${th('soir.mo.next', { title: ex.title })}</span><span class="s">${ex.data?.date ? e(ctx.fmtDate(ex.data.date + 'T12:00:00', 'long')) : th('soir.mo.noDate')}${ex.data?.status === 'scheduled' ? ` · ${th('mj.exp.confirmed')}` : ''}</span></a></li>`
      : `<li data-key="mo-exp"><a class="li-link" href="${e(ctx.href({ cid: ctx.cid, view: 'expeditions' }))}"><span class="t">${icon('spCompass')} ${th('soir.mo.noNext')}</span><span class="s">${th('soir.mo.propose')}</span></a></li>`);
  }
  if (m.moment === 'before') items.push(`<li data-key="mo-news"><a class="li-link" href="${e(ctx.href({ cid: ctx.cid, view: 'activite' }))}"><span class="t">${icon('bell')} ${th('soir.mo.news')}</span><span class="s">${th('soir.mo.newsHint')}</span></a></li>`);
  if (loots.length) items.push(`<li data-key="mo-loot"><a class="li-link" href="${e(ctx.href({ cid: ctx.cid, view: 'butin' }))}"><span class="t">${icon('coin')} ${th('soir.mo.loot', { n: loots.length })}</span><span class="s">${e(loots.slice(0, 3).map((l) => l.title).join(' · '))}</span></a></li>`);
  // 3.2 (JO10) : « Où va-t-on la prochaine fois ? » : un sondage entre deux sessions, d'un geste
  if (canAskBetween(ctx) && !between.includes('data-key="pl-between"')) items.push(`<li data-key="mo-poll"><button type="button" class="li-link" data-a="pl-ask-between"><span class="t">${icon('plPoll')} ${th('jp.pl.ask')}</span><span class="s">${th('jp.pl.askLine')}</span></button></li>`);
  // notes vocales de la dernière session, à réécouter (rien quand il n'y en a pas)
  const voices = m.moment === 'after' && m.last ? voiceCardHtml(ctx, { sessionId: m.last.id, record: false, title: 'jp.vn.lastTitle' }) : '';
  if (!items.length) return voices + between;
  return card('sv-moment', th(m.moment === 'after' ? 'soir.mo.after' : 'soir.mo.before'), m.moment === 'after' ? 'scroll' : 'spCompass', `<ul class="list sv-molist">${items.join('')}</ul>`) + voices + between;
}

// ------------------------------------------------------------ mode Soirée
function headHtml(ctx, s) {
  const { th: h } = ctx;
  const p = pauseOf(s);
  const since = s.data?.startedAt || s.createdAt;
  const wake = wakeWanted();
  const wakeBtn = wakeSupported() ? `<button type="button" class="chip sv-wake${wake ? ' on' : ''}" data-a="sv-wake" aria-pressed="${wake}" title="${h('soir.mode.wakeHint')}">${icon('sun')}<span>${h('soir.mode.wake')}</span></button>` : '';
  return `<header class="view-h sv-head" data-key="head"><div><h1>${h('soir.mode.title')}</h1><p>${esc(s.title)} · ${h(p ? 'soir.mode.paused' : 'soir.mode.since', { t: ctx.fmtDate(p ? p.at : since, 'time') })}</p></div>
    <div class="row sv-headtools">${xCardButton(ctx)}${askButton(ctx, { cls: 'btn sm', short: true })}${wakeBtn}${immersionButton(ctx, { cls: 'btn sm' })}<button type="button" class="btn sm ghost" data-a="sv-mode" data-to="dash">${icon('layout')}<span>${h('soir.mode.toDash')}</span></button></div></header>`;
}

function partyHtml(ctx, s) {
  const ids = new Set(s.data?.characters || []);
  const list = S.useChars(ctx).list.filter((c) => ids.has(c.id));
  if (!list.length) return '';
  return `<ul class="list sv-party" aria-label="${th('soir.gm.party')}">${list.map((c) => `<li data-key="pc-${esc(c.id)}"><span class="grow"><span class="t">${esc(c.name)}</span> <span class="s">· ${esc(S.memberName(ctx, c.ownerId) || c.ownerName || '')}</span>${(c.conditionIds || c.conditions || []).length ? `<br><span class="s">${esc((c.conditionIds || []).map((x, i) => (x ? S.condText(x) : c.conditions[i])).filter(Boolean).join(', '))}</span>` : ''}</span>${c.hpState ? `<span class="pill ${S.hpTone(c.hpState)}">${S.hpWord(c.hpState)}</span>` : ''}</li>`).join('')}</ul>`;
}

function gmHtml(ctx, s, combat) {
  if (!S.isGm(ctx)) return '';
  const p = pauseOf(s);
  const present = (s.data?.present || []).filter((u) => u !== ctx.me?.id).map((u) => S.memberName(ctx, u)).filter(Boolean);
  return card('sv-gm', th('soir.gm.title'), 'spScreen', `<div class="row sv-gmbtns">
      <button type="button" class="btn lg${p ? ' primary' : ''}" data-a="sv-pause" data-on="${p ? '0' : '1'}">${icon(p ? 'flame' : 'clock')}<span>${th(p ? 'soir.gm.resume' : 'soir.gm.pause')}</span></button>
      <button type="button" class="btn lg" data-a="sv-callinit">${icon('d20')}<span>${th('soir.gm.callInit')}</span></button>
      <a class="btn lg" href="${esc(ctx.href({ cid: ctx.cid, view: 'combat' }))}">${icon('sword')}<span>${th(combat ? 'soir.mode.toCombat' : 'soiree.session.toCombat')}</span></a></div>
    <p class="hint">${th('soir.gm.hint')}</p>
    <section class="sv-rq" data-key="sv-rq" aria-labelledby="sv-rq-h"><h3 id="sv-rq-h" class="sv-rqh">${icon('d20')}<span>${th('rq.title')}</span></h3>${gmRequestsHtml(ctx, { limitClosed: 1 })}</section>
    <p class="small">${present.length ? th('soir.gm.present', { list: present.join(', ') }) : th('soiree.session.nobody')}</p>${partyHtml(ctx, s)}`);
}

function combatHtml(ctx, combat, char) {
  if (!combat) return '';
  const cur = currentTurn(combat);
  const me = char ? myCombatant(combat, ctx.me?.id, char.id) : null;
  const pos = me ? combat.order.findIndex((c) => c.id === me.id) + 1 : 0;
  const join = !me && char && !S.isGm(ctx) ? `<button type="button" class="btn primary" data-a="sv-init-roll" data-char="${esc(char.id)}">${icon('d20')}<span>${th(ctx.prefs?.dice === 'physical' ? 'soir.init.rolled' : 'soir.init.rollJoin')}</span></button>` : '';
  return card('sv-combat', esc(combat.name || t('soiree.combat.title')), 'sword', `<p class="sv-cbline"><span class="pill brand">${th('soiree.combat.round', { n: combat.round })}</span> <b>${esc(cur ? t('soiree.combat.turnOf', { name: cur.name }) : t('soiree.combat.waiting'))}</b></p>
    <ol class="sv-mini">${combat.order.slice(0, 8).map((c) => `<li class="${c.id === combat.turnId ? 'on' : ''}${me && c.id === me.id ? ' me' : ''}" data-key="mi-${esc(c.id)}"><span class="num">${c.init ?? '—'}</span> ${esc(c.name)}</li>`).join('')}${combat.order.length > 8 ? `<li class="muted">…</li>` : ''}</ol>
    ${me ? `<p class="small muted">${th('soir.mode.myPos', { n: pos, of: combat.order.length })}</p>` : ''}
    <div class="row">${join}<a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'combat' }))}">${icon('sword')}<span>${th('soir.mode.toCombat')}</span></a></div>`);
}

function feedHtml(ctx, s) {
  const fq = ctx.use(feedKey(ctx, s.id));
  // le sondage du moment est déjà en tête du mode Soirée : pas une seconde fois dans le fil
  const cur = usePoll(ctx)?.id;
  const items = (fq.data?.items || []).filter((e) => !(e.type === 'poll' && e.id === cur)).reverse().slice(0, 6);
  const kind = FEED_KINDS.includes(ctx.ui.svKind) ? ctx.ui.svKind : 'note';
  const form = S.isGuest(ctx) ? '' : `<form class="so-quick sv-quick" data-form="sv-feed" data-key="sv-feedform" autocomplete="off">
      <div class="so-kinds sv-kinds" role="radiogroup" aria-label="${th('soiree.feed.kind')}">${['note', 'loot', 'kill', 'quote', 'clue', 'npc'].map((k) => `<label class="so-kind" data-key="svk-${k}"><input type="radio" name="kind" value="${k}" data-a="sv-kind"${k === kind ? ' checked' : ''}><span>${icon(FEED_ICONS[k])}<b>${th('soiree.kind.' + k)}</b></span></label>`).join('')}</div>
      <div class="so-line"><label class="sr" for="sv-feed-in">${th('soiree.feed.line')}</label><input id="sv-feed-in" name="body" type="text" maxlength="1000" enterkeyhint="send" placeholder="${th('soiree.feed.ph.' + kind)}" data-keep="1" autocomplete="off">
        <input type="hidden" name="visibility" value="group"><button type="submit" class="btn primary" aria-label="${th('soiree.feed.add')}">${icon('send')}</button></div></form>`;
  const list = fq.loading ? S.skel(2) : items.length ? `<ol class="so-feed" aria-label="${th('soiree.feed.title')}" aria-live="polite">${items.map((e) => feedItem(ctx, e, { tools: false })).join('')}</ol>` : `<p class="muted small">${th('soiree.feed.empty')}</p>`;
  return card('sv-feed', th('soiree.feed.title'), 'scroll', `${form}${list}<div class="row end"><a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'session' }))}">${th('soir.mode.toSession')}${icon('chev')}</a></div>`);
}

/** Le mode Soirée (session en cours). */
export function soireeModeHtml(ctx, s) {
  const combat = S.useCombat(ctx).combat;
  const present = (s.data?.present || []).includes(ctx.me?.id);
  const char = ctx.character?.sheet && (ctx.character.mine || ctx.character.access === 'owner') ? ctx.character : null;
  // l'écran reste allumé tant que le mode Soirée est affiché (réglage de l'appareil)
  setTimeout(() => holdWake(wakeWanted()), 0);
  const join = !present && !S.isGm(ctx) && !S.isGuest(ctx)
    ? card('sv-join', th('soir.mode.joinTitle'), 'user', `<p>${th('soir.mode.joinText')}</p><button type="button" class="btn primary lg" data-a="sv-join">${icon('user')}<span>${char ? th('soiree.session.joinAs', { name: char.name }) : th('soiree.session.join')}</span></button>`) : '';
  const turn = char && !S.isGm(ctx) ? myTurnHtml(ctx, char, { combat, key: 'sv-turn' }) : '';
  const fighting = !!combat || !!char?.sheet?.combat?.active;
  // effets en cours : en combat, ou s'il y en a (hors combat, l'ajout reste sur l'écran Combat et la fiche)
  const fx = char && !S.isGm(ctx) && (fighting || (char.sheet.effects || []).length) ? `<section class="card sv-card" data-key="sv-fxcard">${effectsHtml(ctx, char, { key: 'sv-fx' })}</section>` : '';
  const bilan = char && !combat ? bilanPromptHtml(ctx, char) : '';
  // en combat : mon tour d'abord ; sinon le fil commun d'abord, « Mon tour » replié en aide-mémoire
  // deux colonnes sur PC (une seule au téléphone, dans cet ordre)
  // sondage éclair (2.8) : en tête tant qu'il est ouvert, puis son résultat deux minutes
  const poll = pollSlotHtml(ctx, { key: 'sv-poll' });
  const scene = sceneCardHtml(ctx); // 4.0 (immersion-scenes) : la scène que le MJ a montrée à la table
  const col1 = fighting ? `${join}${poll}${gmHtml(ctx, s, combat)}${bilan}${combatHtml(ctx, combat, char)}${turn}${fx}` : `${join}${poll}${scene}${gmHtml(ctx, s, combat)}${bilan}${feedHtml(ctx, s)}`;
  const clocks = tableClocksHtml(ctx, { key: 'sv-clocks' }) + pendantCardHtml(ctx);
  const whispers = chuchoCardHtml(ctx, s, { key: 'sv-ch' });
  const voices = voiceCardHtml(ctx, { sessionId: s.id }); // 3.2 (JO9) : notes vocales (privées)
  const col2 = fighting ? `${scene}${feedHtml(ctx, s)}${whispers}${voices}${clocks}` : `${turn}${fx}${whispers}${voices}${clocks}`;
  return `${headHtml(ctx, s)}<div class="sv-mode${fighting ? ' sv-fighting' : ''}" data-key="sv-mode"><div class="sv-col" data-key="sv-col1">${col1}</div><div class="sv-col" data-key="sv-col2">${col2}</div></div>`;
}

registerGlobalActions({
  'sv-mode': (el, ctx) => {
    const dash = el.dataset.to === 'dash';
    const s = S.useLive(ctx).session;
    ls.set(DASH_KEY, dash && s ? s.id : null);
    ctx.set({ svDash: false, svForce: !dash });
    if (dash) holdWake(false);
  },
  'sv-wake': async (el, ctx) => {
    const on = !wakeWanted();
    ls.set(WAKE_KEY, on);
    const ok = await holdWake(on);
    ctx.toast(t(on ? (ok ? 'soir.mode.wakeOn' : 'soir.mode.wakeNo') : 'soir.mode.wakeOff'), { type: on && !ok ? 'warn' : '' });
    ctx.render();
  },
  'sv-join': async (el, ctx) => { el.disabled = true; try { ls.set(DASH_KEY, null); await joinSession(ctx); ctx.set({ svForce: true }); } finally { el.disabled = false; } },
  'sv-kind': (el, ctx) => { ctx.ui.svKind = el.value; ctx.render(); setTimeout(() => document.getElementById('sv-feed-in')?.focus({ preventScroll: true }), 30); },
});
