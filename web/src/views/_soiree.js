/* Équipe « Soirée et combat » : morceaux partagés par les vues session, combat, des, voyage et leurs modules
   (fichier « _ » : non enregistré comme vue).
   - temps réel : le cache des sessions suit les événements d'entrées ; « C'est à toi » (toast, son, vibration) partout ;
   - startEncounter(ctx, entry) : lance (ou complète) le combat partagé depuis une rencontre préparée par le MJ ;
   - notificationsButton(ctx) : cloche + liste des notifications (actions globales so-notif-*) ;
   - outils : opérations de combat avec reprise sur conflit 409, flux de l'IA, envoi Slack confirmé, puces de visibilité. */
import { app } from '../core/app.js';
import { hooks as shellHooks } from '../core/shell.js';
import { registerGlobalActions } from '../core/actions.js';
import { confirmGroupPublish } from '../core/publish.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { t, th, term, termText, DICTS } from '../core/i18n.js';
import { CONDITIONS } from '../../../shared/i18n-terms.js';
import { P, icon } from '../core/icons.js';
import { toast, sheet, copy, announce, confirm } from '../core/dom.js';
import { annoncerCombat } from './_combat-annonces.js'; // 3.2 (lot 10, UX9)
import { route, go, href } from '../core/router.js';
import { play } from '../core/sound.js';
import { userPrefs } from '../core/prefs.js';
import { openHpPad, hpAction, hpPads } from '../core/hppad.js';
import { esc, rand, ls } from '../core/util.js';
import { pushUndo } from '../core/undo.js';
import { actionsGestes } from '../core/gestes.js';
import { encounterCombatants, notifText, notifTarget, parseSse, pickLive, turnKey, currentTurn, onDeckFor, myCombatant, VIS, HP_STATES, isUrgent, pauseOf, inPlay } from './_soiree-logic.js';
import { act } from './_espace.js';
import { requestBanner } from './_jets.js'; // « Le MJ demande un jet » (2.3)
import { giftBanner } from './_dons.js'; // « Tobin te donne : … » (2.4, J4)
import { zoneBanner } from './_combat-zone.js'; // dégâts de zone à subir (2.3)
import { reactionBanner } from './_combat-reactions.js'; // coups reçus et réactions proposées hors tour (3.0, JO3)
import { xBanner } from './_securite.js'; // carte X, pour le MJ (2.3)
import './_sondage.js'; // sondage éclair (2.8, J8) ; 4.0 : pastille de l'en-tête (shellHooks.pills, posée par _sondage.js)
import { presenceBarHtml } from './_presence-barre.js'; // portraits de la table en direct (3.0, VP43)
import { notifKey, noteVisit, groupsHtml, centerTopHtml, centerKeys, centerWatches } from './_notifs.js'; // centre repensé (3.2, UX8)
import { loadMergedMonsters, monstersKey } from './_mj.js';
import { commeMj, sansMj } from './_table-joueurs.js'; // 4.0 (table-joueurs) : un joueur reprend la session

// ------------------------------------------------------------ icônes de l'équipe (dessins originaux 24×24)
Object.assign(P, {
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  skull: 'M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.4 3 5.6V19a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-3.4c1.8-1.2 3-3.2 3-5.6a7 7 0 0 0-7-7zM8 10.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M13 10.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M12 14l-1 2h2zM10.5 20v-2M13.5 20v-2',
  d20: 'M12 2.5 20.5 7.3v9.4L12 21.5l-8.5-4.8V7.3zM12 2.5 7 11h10zM7 11l5 10.5L17 11M3.5 7.3 7 11M20.5 7.3 17 11M3.5 16.7 7 11M20.5 16.7 17 11',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  hourglassTurn: 'M7 3h10M7 21h10M8 3c0 4 4 5 4 9s-4 5-4 9M16 3c0 4-4 5-4 9s4 5 4 9',
  boot: 'M8 3h6v9l5 3a2 2 0 0 1 1 2v2H5V15l3-3z M5 19h15',
  campfire: 'M12 3c1.5 2.5 4 4 4 7a4 4 0 0 1-8 0c0-1.5.7-2.5 1.5-3.3.3 1.3 1 2 2 2.3-.5-2 .5-4 .5-6zM4 20l16-3M4 17l16 3',
});

export { VIS, HP_STATES };
/** Points d'accroche posés par _soiree-tour.js (évite un import circulaire) : turnStart(ctx, combat, cur) au début de mon tour. */
export const soirHooks = { turnStart: null };
const cpath = (cid, p = '') => `/api/campaigns/${cid}${p}`;

// ------------------------------------------------------------ temps réel
// Le cache commun ne connaît pas les routes de session : une entrée « session » ou « event » qui change recharge
// la session en cours et son fil. « your_turn » arrive au seul joueur concerné : bandeau fixe sous l'en-tête (coquille),
// son selon la préférence, vibration si permise. « on_deck » : « Tu es le prochain ». Les gestes du MJ (révélation,
// réponse à une question) donnent un toast avec « Ouvrir », en plus de la cloche.
let lastAlert = '';
let lastDeck = '';
/** Vibration si l'appareil le permet et si le joueur ne l'a pas coupée (préférence vibrate: false). */
export function buzz(pattern) {
  if (userPrefs()?.vibrate === false) return;
  try { navigator.vibrate?.(pattern); } catch (e) { /* vibration non permise */ }
}
/**
 * Alerte « C'est à toi » (une seule fois par tour) : son (préférence « Sons »), vibration, annonce. Le bandeau de la
 * coquille reste affiché tant que c'est le tour du joueur ; toastIt (faux par défaut) ajoute un toast hors de l'appli.
 * key : turnKey(combatId, round, name).
 */
export function yourTurnAlert({ key, name, round, toastIt = false } = {}) {
  if (key && key === lastAlert) return false;
  lastAlert = key || String(Date.now());
  play('ok');
  setTimeout(() => play('ok'), 260);
  buzz([140, 70, 140]);
  const r = route();
  if (toastIt && !(r.name === 'campaign' && r.view === 'combat')) {
    toast(t('soiree.turn.toast', { name: name || '', round: round ?? '' }), {
      type: 'ok', ms: 10000,
      action: r.cid ? { label: t('soiree.turn.open'), run: () => go(href({ cid: r.cid, view: 'combat' })) } : undefined,
    });
  }
  // 3.2 (UX9) : « C'est ton tour, <nom> » dans la région polie des annonces du combat (views/_combat-annonces.js)
  annoncerCombat(name ? t('a11y.cb.mine', { name }) : t('a11y.cb.mineAnon'));
  return true;
}
/** Alerte douce « Tu es le prochain » (une fois par tour). */
export function onDeckAlert({ key } = {}) {
  if (key && key === lastDeck) return false;
  lastDeck = key || String(Date.now());
  play('tap');
  buzz(60);
  announce(t('table.deck.banner'));
  return true;
}
/** Toast d'un geste du MJ (révélation, réponse) : « Ouvrir » mène à l'élément ; la cloche garde la notification. */
function gmGestureToast(cid, n) {
  const x = notifText(n, t);
  const tg = notifTarget(n);
  play('ok');
  buzz([90, 60, 90]);
  toast(x.body ? `${x.title} — ${x.body}` : x.title, {
    type: 'ok', ms: 12000,
    action: { label: t('table.notif.open'), run: () => go(href({ cid, view: tg.view === 'dashboard' ? '' : tg.view, id: tg.id, ...(tg.rest ? { rest: tg.rest } : {}) })) },
  });
}
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  // 2.13 (BK1) : un événement numéroté qui porte l'entrée est appliqué par le store (fil de la soirée, soirées en cours,
  // listes) ; ici, seulement ce qu'il ne tient pas (bilan de fin de soirée) ; sinon (rejeu, serveur 2.12) : tout relire
  const applied = evt.kind === 'entry' && typeof evt.seq === 'number' && !evt.replay && (evt.item || evt.gone || evt.action === 'deleted');
  if (evt.kind === 'entry' && ['session', 'event', 'loot', 'handout'].includes(evt.type)) {
    const p = cpath(evt.cid, '/sessions');
    if (applied) store.invalidateWhere((k) => k.startsWith(p + '/') && !k.endsWith('/feed') && k !== p + '/live');
    else store.invalidate(p);
  }
  if (evt.kind === 'entry' && evt.type === 'session' && !applied) store.invalidate(cpath(evt.cid, '/entries'));
  const n = evt.kind === 'notification' ? evt.notification : null;
  if (n?.kind === 'your_turn') {
    const p = n.payload || {};
    yourTurnAlert({ key: turnKey(p.combatId, p.round, p.name), name: p.name, round: p.round });
  }
  if (n?.kind === 'on_deck') {
    const p = n.payload || {};
    onDeckAlert({ key: turnKey(p.combatId, p.round, p.name) });
    store.invalidate(cpath(evt.cid, '/combat'));
  }
  if (n && (n.kind === 'revealed' || n.kind === 'gm_answer' || n.kind === 'recap')) gmGestureToast(evt.cid, n);
  // 2.2.1 : alerte d'administration (la cloche la garde ; « Voir » ouvre Réglages → Administration)
  // pendant le jeu (présent à la soirée, hors pause), l'alerte attend dans la cloche comme les autres avis non urgents ;
  // l'alerte d'essai, demandée à l'instant, s'affiche toujours
  const playingHere = () => !!app.me && inPlay(pickLive(store.get(cpath(evt.cid, '/sessions/live'))?.items), app.me.id);
  if (n?.kind === 'admin_alert' && (n.payload?.action === 'test' || !playingHere())) {
    const x = notifText(n, t);
    play(n.payload?.action === 'resolved' || n.payload?.action === 'test' ? 'tap' : 'ok');
    toast(x.body ? `${x.title} — ${x.body}` : x.title, {
      type: n.payload?.action === 'resolved' || n.payload?.action === 'test' ? 'ok' : 'warn', ms: 12000,
      action: { label: t('alert.see'), run: () => go(href({ cid: evt.cid, view: 'settings', id: 'admin' })) },
    });
  }
  // 2.0 (chantier F) : gestes du MJ vers les téléphones
  if (n?.kind === 'init_call') {
    store.invalidate(cpath(evt.cid, '/combat'));
    play('ok'); buzz([120, 60, 120, 60, 120]);
    announce(t('soir.init.banner'), { urgent: true });
  }
  if (n?.kind === 'pause') {
    store.invalidate(cpath(evt.cid, '/sessions'));
    store.invalidate('/api/notifications');
    const paused = n.payload?.action !== 'resumed';
    play(paused ? 'ok' : 'tap'); buzz(paused ? [200] : [80, 40, 80]);
    if (paused) setTimeout(() => {
      const held = heldCount(evt.cid);
      toast(held ? t('soir.pause.toastHeld', { n: held }) : t('soir.pause.toast'), { type: 'ok', ms: 10000, action: held ? { label: t('soir.pause.see'), run: () => document.querySelector('#top [data-a="so-notif-open"]')?.click() } : undefined });
    }, 400);
    else toast(t('soir.pause.resumedToast'), { type: 'ok' });
  }
});

// ------------------------------------------------------------ données partagées
/** Session en cours : { session, loading, error }. */
export function useLive(ctx) {
  const q = ctx.use(ctx.path('/sessions/live'));
  return { session: pickLive(q.data?.items), loading: q.loading, error: q.error && q.error.status !== 404 ? q.error : null, raw: q };
}
/** Combat actif (vue du serveur pour moi) : { combat, loading, error }. */
export function useCombat(ctx) {
  const q = ctx.use(ctx.path('/combat'));
  return { combat: q.data?.current || null, loading: q.loading, error: q.error && q.error.status !== 404 ? q.error : null };
}
/** Personnages de la campagne (vue selon le partage). */
export function useChars(ctx) {
  const q = ctx.use(ctx.path('/characters'));
  return { list: q.data?.items || [], loading: q.loading, error: q.error };
}
/** Mes personnages actifs. */
export const myChars = (ctx) => useChars(ctx).list.filter((c) => c.mine && c.status === 'active');
/** Nom affiché d'un membre de la campagne. */
export function memberName(ctx, uid) {
  const m = (ctx.campaign?.members || []).find((x) => x.id === uid);
  return m ? m.displayName || m.username : '';
}
export const isGm = (ctx) => ctx.role === 'gm';
export const isGuest = (ctx) => ctx.role === 'guest' || !ctx.role;

/** État de l'IA (GET …/ai) : disponible ou non (une erreur vaut « indisponible »). */
export function useAi(ctx) {
  const q = ctx.use(ctx.path('/ai'), { ttl: 10 * 60 * 1000 });
  return { available: !!q.data?.available, loading: q.loading, known: !!q.data || !!q.error };
}
/** Slack configuré pour la campagne ? */
export function useSlack(ctx) {
  const q = ctx.use(ctx.path('/slack'), { ttl: 10 * 60 * 1000 });
  return { configured: !!q.data?.configured, loading: q.loading };
}

// ------------------------------------------------------------ monstres du SRD (fiches complètes, réservées au meneur)
/** Fiches de monstres (version de règles de la campagne et monstres maison, _mj.js) en Map id → fiche. */
export const loadMonsters = () => loadMergedMonsters().then((arr) => new Map((Array.isArray(arr) ? arr : []).map((m) => [m.id, m]))).catch(() => new Map());
export const useMonsters = (ctx) => ctx.use(`${monstersKey()}&map=1`.replace(/^([^?]*)&map=1$/, '$1?map=1'), { loader: loadMonsters, ttl: Infinity });

// ------------------------------------------------------------ combat
/**
 * Opération sur le combat actif (POST …/combats/:id/ops) avec ifVersion. Sur un conflit 409 (quelqu'un a agi
 * entre-temps), on recharge silencieusement et on réapplique (deux fois au plus). Met le cache à jour.
 */
export async function combatOp(ctx, action, args = {}) {
  const key = ctx.path('/combat');
  for (let attempt = 0; ; attempt++) {
    let cur = ctx.store.get(key)?.current;
    if (!cur) cur = (await ctx.store.fetch(key, { force: true }))?.current;
    if (!cur) throw new Error(t('soiree.combat.none'));
    try {
      const res = await ctx.api.post(ctx.path(`/combats/${cur.id}/ops`), { action, args, ifVersion: cur.version }, { queue: false });
      ctx.store.set(key, { current: res?.status === 'active' ? res : null });
      return res;
    } catch (e) {
      const retry = e.status === 409 && attempt < 2 && (e.current || action !== 'join');
      if (!retry) throw e;
      if (e.current) ctx.store.set(key, { current: e.current });
      else await ctx.store.fetch(key, { force: true });
    }
  }
}

/** Langue des noms de monstres : celle du contenu partagé de la campagne (la table joue en anglais par défaut). */
export const tableLang = (ctx) => (ctx.campaign?.settings?.lang === 'fr' ? 'fr' : 'en');

/**
 * Lance une rencontre préparée (entrée de type « encounter », data.monsters = [{ srd, name, count, hp, ac, init, hidden }])
 * dans le combat partagé : crée le combat (nommé d'après l'entrée) s'il n'y en a pas, sinon ajoute les monstres au combat
 * en cours (si je le mène). PV et CA viennent de la fiche SRD quand la rencontre ne les donne pas ; une initiative
 * (1d20 + Dex) par groupe de monstres identiques. o : { navigate (vrai par défaut : ouvre l'écran Combat) }.
 * Renvoie la vue du combat. Lève une erreur traduite si la rencontre est vide ou si un autre mène le combat en cours.
 */
export async function startEncounter(ctx, entry, { navigate = true } = {}) {
  const srd = await loadMonsters();
  const combatants = encounterCombatants(entry?.data?.monsters || [], { srd, lang: tableLang(ctx), rng: rand });
  if (!combatants.length) throw new Error(t('soiree.enc.empty'));
  const key = ctx.path('/combat');
  const cur = (await ctx.store.fetch(key, { force: true }))?.current;
  let res;
  if (cur && !cur.canDrive) throw new Error(t('soiree.enc.busy'));
  if (cur) {
    // jamais de fusion silencieuse : le meneur confirme l'ajout au combat déjà en cours
    const ok = await confirm(t('table.enc.mergeQ', { name: cur.name || t('soiree.combat.order'), round: cur.round || 1, n: combatants.length, enc: entry?.title || '' }), { title: t('table.enc.mergeTitle'), ok: t('table.enc.mergeOk') });
    if (!ok) { const e = new Error(t('table.enc.notMerged')); e.cancelled = true; throw e; }
    res = await combatOp(ctx, 'add', { combatants });
  } else {
    res = await ctx.api.post(ctx.path('/combats'), { name: String(entry?.title || '').slice(0, 120), combatants }, { queue: false });
    ctx.store.set(key, { current: res });
  }
  ctx.toast(t('soiree.enc.started', { name: entry?.title || '', n: combatants.length }), { type: 'ok' });
  ctx.play('ok');
  if (navigate && ctx.cid) ctx.go(ctx.href({ cid: ctx.cid, view: 'combat' }));
  return res;
}

// ------------------------------------------------------------ puces et petits morceaux
/** Puce de visibilité (radios) : Privé / MJ / Groupe. */
export function visSeg(ctx, { name, value, action, options = VIS, label = t('soiree.vis.label') }) {
  options = sansMj(ctx, options, value); // revue-ecrans : pas de « MJ » entre joueurs
  return `<span class="seg sm so-vis" role="radiogroup" aria-label="${esc(label)}">${options.map((v) => `<label><input type="radio" name="${esc(name)}" value="${v}" data-a="${esc(action)}"${v === value ? ' checked' : ''}><span>${icon(v === 'private' ? 'lock' : v === 'gm' ? 'eye' : 'users')}${th('vis.' + v)}</span></label>`).join('')}</span>`;
}
/** Icône + texte court de visibilité d'un élément partagé. */
export const visBadge = (v) => (v && v !== 'group' ? `<span class="pill line so-visb">${icon(v === 'private' ? 'lock' : 'eye')}${th('vis.' + v)}</span>` : '');

/** Confirmation avant la première publication au groupe (une fois par compte). */
export async function confirmGroupOnce() {
  // 2.0 : la confirmation commune (même texte partout, une seule fois par compte) : core/publish.js
  return confirmGroupPublish();
}

/** Mot d'état de santé (« En péril » est un terme de jeu). */
export function hpWord(state) {
  if (!HP_STATES.includes(state)) return '';
  if (state === 'bloodied') return term('Bloodied', 'En péril');
  return th('soiree.hp.' + state);
}
export const hpTone = (state) => (state === 'down' || state === 'dead' ? 'bad' : state === 'bloodied' ? 'warn' : state === 'hurt' ? '' : 'ok');

/** Nom d'un état (id, nom anglais ou français, « exhaustion ») en terme de jeu, texte. level : niveau d'épuisement. */
export function condText(x, level) {
  const s = String(x || '').trim().toLowerCase();
  if (s === 'exhaustion' || s === 'épuisement') return `${termText('Exhaustion', 'Épuisement')}${level ? ` ${level}` : ''}`;
  const c = CONDITIONS.find((y) => y.id === s || y.en.toLowerCase() === s || String(y.fr).toLowerCase() === s);
  return c ? termText(c.en, c.fr) : String(x || '');
}

/**
 * Traduction dans une langue donnée (celle du CONTENU de la campagne, pas forcément celle de l'interface) :
 * même règles que t() (variables {x}, pluriels { one, other }).
 */
export function tIn(lang) {
  const d = DICTS[lang === 'en' ? 'en' : 'fr'];
  const loc = lang === 'en' ? 'en-GB' : 'fr-FR';
  return (key, vars) => {
    let v = key in d ? d[key] : DICTS.fr[key];
    if (v == null) return key;
    if (typeof v === 'object') v = v[new Intl.PluralRules(loc).select(Number(vars?.n ?? 0))] ?? v.other ?? '';
    return vars ? String(v).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (k === 'n' && typeof vars.n === 'number' ? new Intl.NumberFormat(loc).format(vars.n) : String(vars[k] ?? '')) : m)) : String(v);
  };
}
/** Langue des contenus partagés de la campagne (réglage lang), sinon celle de l'interface. */
export const contentLang = (ctx) => (['fr', 'en'].includes(ctx.campaign?.settings?.lang) ? ctx.campaign.settings.lang : ctx.lang);

/** Squelette de chargement. */
export const skel = (n = 3) => Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[70, 100, 55, 85][i % 4]}%"></span>`).join('');

/** Message d'erreur lisible (avec bouton Réessayer). */
export const errBox = (ctx, e, retry = 'so-retry') => `<div class="banner bad" role="alert">${icon('x')}<div class="grow"><p>${esc(e?.message || t('api.err.error'))}</p><button type="button" class="btn sm" data-a="${retry}">${icon('refresh')}<span>${th('ui.retry')}</span></button></div></div>`;

// ------------------------------------------------------------ IA en flux
/**
 * Demande à l'IA (POST …/ai?stream=1) et suit le flux SSE (event: text {d}, done {text}, error {message}).
 * onText(textComplet) est appelé à chaque morceau. Renvoie le texte final. Lève une erreur (status, code) sinon.
 */
export async function streamAi(ctx, body, { onText, signal } = {}) {
  const res = await fetch(`/api/campaigns/${encodeURIComponent(ctx.cid)}/ai?stream=1`, {
    method: 'POST', credentials: 'same-origin', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Grimoire': '1' },
    body: JSON.stringify({ lang: ctx.lang, ...body }),
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.includes('event-stream')) {
    let j = null; try { j = await res.json(); } catch (e) { /* corps illisible */ }
    const err = new Error(j?.error?.message || t('soiree.ai.error'));
    err.status = res.status; err.code = j?.error?.code || 'ai_error';
    throw err;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', full = '';
  const handle = (events) => {
    for (const ev of events) {
      if (ev.event === 'text') { full += ev.data?.d ?? ''; onText?.(full); }
      else if (ev.event === 'done') { if (typeof ev.data?.text === 'string' && ev.data.text) full = ev.data.text; onText?.(full); }
      else if (ev.event === 'error') { const err = new Error(ev.data?.message || t('soiree.ai.error')); err.code = ev.data?.code || 'ai_error'; throw err; }
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const { events, rest } = parseSse(buf);
    buf = rest;
    handle(events);
  }
  if (buf.trim()) handle(parseSse(buf + '\n\n').events);
  return full;
}

// ------------------------------------------------------------ Slack : jamais sans confirmation montrant le texte exact
/**
 * Ouvre la confirmation d'envoi sur Slack. variants : [{ id, label, text }] (le premier est choisi) ; rien n'est envoyé
 * avant le clic sur « Envoyer ». Résout true si envoyé.
 */
export function confirmSlack(ctx, variants, { sessionId = null, postedAt = null } = {}) {
  return new Promise((resolve) => {
    let cur = variants[0];
    let sent = false;
    const channel = ctx.campaign?.settings?.slackChannelName;
    const bodyHtml = () => `<p>${th(channel ? 'soiree.slack.intro.channel' : 'soiree.slack.intro', { channel: channel || '' })}</p>
      ${variants.length > 1 ? `<span class="seg sm" role="radiogroup" aria-label="${th('soiree.slack.which')}">${variants.map((v) => `<label><input type="radio" name="so-slack-v" value="${esc(v.id)}"${v.id === cur.id ? ' checked' : ''}><span>${esc(v.label)}</span></label>`).join('')}</span>` : ''}
      <pre class="so-pre" data-slack-text tabindex="0" aria-label="${th('soiree.slack.exact')}">${esc(cur.text)}</pre>
      <p class="hint">${th('soiree.slack.hint')}</p>${postedAt ? `<p class="banner warn" role="note">${th('soiree.slack.already', { when: ctx.fmtDate(postedAt, 'datetime') })}</p>` : ''}`;
    const s = sheet({
      title: `${icon('send')} ${th('soiree.slack.title')}`,
      body: bodyHtml(),
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-slack-send>${icon('send')}<span>${th('soiree.slack.send')}</span></button>`,
      onClose: () => resolve(sent),
    });
    s.el.addEventListener('change', (e) => {
      if (e.target.name !== 'so-slack-v') return;
      cur = variants.find((v) => v.id === e.target.value) || cur;
      s.el.querySelector('[data-slack-text]').textContent = cur.text;
    });
    const btn = s.el.querySelector('[data-slack-send]');
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        // avec sessionId, le serveur note la publication (évite qu'un autre joueur la refasse)
        await ctx.api.post(ctx.path('/slack'), { text: cur.text, confirm: true, ...(sessionId ? { sessionId } : {}) }, { queue: false });
        sent = true;
        toast(t('soiree.slack.sent'), { type: 'ok' });
        s.close(true);
      } catch (e) {
        btn.disabled = false;
        toast(e.code === 'slack_unconfigured' ? t('soiree.slack.unconfigured') : e.message, { type: 'error' });
      }
    };
  });
}
export { copy };

// ------------------------------------------------------------ notifications (cloche)
// 3.2 (lot 10, UX8) : clé, regroupement, « À faire » et « pendant ton absence » dans _notifs.js
export { notifKey };

/**
 * Bouton cloche avec le nombre de notifications non lues (à poser dans l'en-tête de la coquille, ou d'un écran).
 * Les actions so-notif-* sont globales : le bouton marche partout. o : { cls } classes du bouton.
 */
/** Suis-je « en jeu » (présent à la soirée en cours, hors pause) dans cette campagne ? Les avis non urgents attendent. */
function playing(ctx) {
  if (!ctx?.cid || !ctx.me) return false;
  const live = pickLive(store.get(cpath(ctx.cid, '/sessions/live'))?.items);
  return inPlay(live, ctx.me.id);
}
/** Notifications non lues retenues (non urgentes) dans le cache de la cloche. */
function heldCount(cid) {
  return (store.get(notifKey(cid))?.items || []).filter((x) => !x.readAt && !isUrgent(x)).length;
}
export function notificationsButton(ctx, { cls = 'iconbtn' } = {}) {
  if (!ctx.me) return '';
  const q = ctx.use(notifKey(ctx.cid));
  if (ctx.cid) ctx.use(ctx.path('/sessions/live'));
  noteVisit(ctx); // 3.2 (UX8) : dernière visite de la campagne sur cet appareil (« pendant ton absence »)
  // pendant le jeu, la pastille ne compte que l'urgent ; le reste attend la pause (chantier F, mode Soirée)
  const held = playing(ctx) ? (q.data?.items || []).filter((x) => !x.readAt && !isUrgent(x)).length : 0;
  const n = Math.max(0, (Number(q.data?.unread) || 0) - held);
  const label = n ? t('soiree.notif.unread', { n }) : t('soiree.notif.title');
  return `<button type="button" class="${esc(cls)} so-bell" data-a="so-notif-open" aria-label="${esc(label)}" title="${esc(label)}" data-key="so-bell">${icon('bell')}${n ? `<span class="so-badge" aria-hidden="true">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
}

function notifListHtml(ctx) {
  const cid = ctx?.cid;
  const d = store.get(notifKey(cid));
  const items = d?.items || [];
  if (!d) return skel(3);
  const recent = justRead && Date.now() - justRead.at < 10000 ? justRead : null;
  // 3.2 (UX8) : « pendant ton absence » et « À faire » (dons, jets, sondages : actions directes) en tête
  const top = centerTopHtml(ctx, items);
  if (!items.length) return `${top}<div class="empty"><p>${th('soiree.notif.none')}</p></div>`;
  const me = app.me;
  const live = cid ? pickLive(store.get(cpath(cid, '/sessions/live'))?.items) : null;
  // en jeu : l'urgent d'abord, le reste replié (« retenues jusqu'à la pause »)
  if (me && inPlay(live, me.id)) {
    const held = items.filter((n) => !n.readAt && !isUrgent(n));
    const rest = items.filter((n) => !held.includes(n));
    if (held.length) return `${top}${rest.length ? groupsHtml(ctx, rest, { recent }) : ''}<details class="sv-held" data-key="held"><summary>${th('soir.notif.held', { n: held.length })}</summary>${groupsHtml(ctx, held, { recent })}</details>`;
  }
  return top + groupsHtml(ctx, items, { recent });
}
// notification qu'on vient de glisser (« marquer lue ») : la ligne garde un bouton « Annuler » quelques secondes (le message
// éphémère est sous la feuille modale, hors d'atteinte tant qu'elle est ouverte) ; 3.2 (UX8) : tout le sujet
let justRead = null; // { id, ids, at }
const idsOf = (el) => { const l = String(el.dataset.ids || '').split(',').filter(Boolean); return l.length ? l : [el.dataset.id].filter(Boolean); };
let notifSheet = null;
let notifWatch = null; // désabonnement du store pendant que le centre est ouvert
/** Remet des notifications en « non lues » (annuler le glisser) puis redessine la liste. */
async function unread(ctx, ids, refresh) {
  if (justRead && ids.includes(justRead.id)) justRead = null;
  await api.post('/api/notifications/unread', { ids }, { queue: false });
  await refresh();
}
async function markRead(ids) {
  if (!ids.length) return;
  try { await api.post('/api/notifications/read', { ids }, { queue: true }); } catch (e) { /* hors ligne : réessayé plus tard */ }
  store.invalidate('/api/notifications');
}
registerGlobalActions({
  'so-notif-open': async (el, ctx) => {
    const key = notifKey(ctx.cid);
    notifWatch?.();
    notifSheet = sheet({
      title: `${icon('bell')} ${th('soiree.notif.title')}`,
      body: notifListHtml(ctx),
      foot: `<button type="button" class="btn ghost" data-a="so-notif-all">${icon('check')}<span>${th('soiree.notif.allRead')}</span></button><button type="button" class="btn primary" data-close>${th('ui.close')}</button>`,
      onClose: () => { notifSheet = null; notifWatch?.(); notifWatch = null; },
    });
    // 3.2 (UX8) : le centre suit les caches qu'il montre (un don accepté, un vote, une demande close, une notification)
    let pending = 0;
    notifWatch = store.onChange((k) => {
      if (!notifSheet || pending || !centerWatches(ctx, k)) return;
      pending = setTimeout(() => { pending = 0; notifSheet?.setBody(notifListHtml(ctx)); }, 30);
    });
    await Promise.all([key, ...centerKeys(ctx)].map((k) => store.fetch(k, { force: k === key }).catch(() => null)));
    notifSheet?.setBody(notifListHtml(ctx));
  },
  'so-notif-all': async (el, ctx) => {
    try { await api.post('/api/notifications/read', { ids: 'all' }, { queue: true }); } catch (e) { /* */ }
    store.invalidate('/api/notifications');
    try { await store.fetch(notifKey(ctx.cid), { force: true }); } catch (e) { /* */ }
    notifSheet?.setBody(notifListHtml(ctx));
    announce(t('soiree.notif.allReadDone'));
  },
  'so-notif-unread': async (el, ctx) => {
    const ids = idsOf(el);
    if (!ids.length) return;
    await unread(ctx, ids, async () => {
      store.invalidate('/api/notifications');
      try { await store.fetch(notifKey(ctx.cid), { force: true }); } catch (e) { /* liste gardée */ }
      notifSheet?.setBody(notifListHtml(ctx));
    });
    announce(t('undo.done', { label: t('gp.sw.readUndo') }));
  },
  'so-notif-go': async (el, ctx) => {
    const d = store.get(notifKey(ctx.cid));
    const n = (d?.items || []).find((x) => x.id === el.dataset.id);
    if (!n) return;
    const cid = n.campaignId || ctx.cid;
    // 3.2 (UX8) : ouvrir une ligne marque lu tout son sujet (même don, même page…)
    const ids = idsOf(el).filter((id) => (d?.items || []).some((x) => x.id === id && !x.readAt));
    if (ids.length) markRead(ids);
    notifSheet?.close(null);
    const tg = notifTarget(n);
    // hors campagne (alertes d'administration) : dans la campagne ouverte s'il y en a une, sinon les réglages généraux
    if (cid) go(href({ cid, view: tg.view === 'dashboard' ? '' : tg.view, id: tg.id, ...(tg.rest ? { rest: tg.rest } : {}) }));
    else if (tg.global) go(href({ view: tg.view, id: tg.id }));
  },
});

/** Outils d'en-tête des écrans de l'équipe (cloche). */
// la cloche vit dans l'en-tête de l'appli (core/shell.js, point d'extension « bell ») : plus de doublon dans les écrans
export const headTools = () => '';
shellHooks.bell = (ctx) => notificationsButton(ctx);

// ------------------------------------------------------------ bandeau « C'est à toi » / « Tu es le prochain » (coquille)
/** Mon personnage (fiche complète, à moi) pour un combattant. */
export function charOfCombatant(ctx, c) {
  if (!c?.characterId) return null;
  return (store.get(ctx.path('/characters'))?.items || []).find((x) => x.id === c.characterId && x.mine && x.sheet) || null;
}
/**
 * Bandeau fixe sous l'en-tête, partout dans la campagne, tant que c'est mon tour (« C'est à toi ! » : PV, Voir le combat,
 * Fin de mon tour) ; un tour avant, « Tu es le prochain ». Calculé à partir de l'ordre visible (vue du serveur pour moi).
 */
export function turnBanner(ctx) {
  if (isGuest(ctx)) return '';
  // sondage éclair (2.8) : même pendant la pause (« pizza ou sushis ? »)
  // 3.0 (VP43) : les portraits de ceux qui sont là (pendant une session en cours), en tête
  return presenceBarHtml(ctx) + xBanner(ctx) + (pauseBanner(ctx) || requestBanner(ctx) + giftBanner(ctx) + reactionBanner(ctx) + zoneBanner(ctx) + initCallBanner(ctx) + combatBanner(ctx));
}
/** « Pause » (geste du MJ) : bandeau pour les présents et le MJ, avec les notifications retenues ; « Reprise » pour le MJ. */
function pauseBanner(ctx) {
  const live = useLive(ctx).session;
  const p = pauseOf(live);
  if (!p || !(isGm(ctx) || (live.data?.present || []).includes(ctx.me?.id))) return '';
  const q = ctx.use(notifKey(ctx.cid));
  const held = (q.data?.items || []).filter((x) => !x.readAt && !isUrgent(x)).length;
  return `<section class="tb-turn sv-pausebar" data-key="sv-pause" aria-labelledby="sv-pause-t">
    <div class="tb-txt">${icon('clock')}<b id="sv-pause-t">${th('soir.pause.banner')}</b><span>${th('soir.pause.since', { t: fmtTime(p.at) })}</span></div>
    <div class="tb-acts">${held ? `<button type="button" class="btn tb-btn" data-a="so-notif-open">${icon('bell')}<span>${th('soir.pause.held', { n: held })}</span></button>` : ''}
      ${isGm(ctx) || commeMj(ctx, 'session.pause') ? `<button type="button" class="btn tb-btn tb-main" data-a="sv-pause" data-on="0">${icon('flame')}<span>${th('soir.gm.resume')}</span></button>` : ''}</div></section>`;
}
const fmtTime = (iso) => { try { return new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch (e) { return ''; } };
const dismissedCalls = new Set();
// glisser une notification (3.0, lot 3, UX5 : action des gestes, sans bouton) : marquée lue, annulable
// (POST /api/notifications/unread)
actionsGestes({
  'so-notif-lue': async (el, ctx) => {
    const id = el.dataset.id;
    if (!id) return;
    const ids = idsOf(el); // 3.2 (UX8) : tout le sujet de la ligne
    const refresh = async () => {
      store.invalidate('/api/notifications');
      try { await store.fetch(notifKey(ctx.cid), { force: true }); } catch (e) { /* liste gardée */ }
      notifSheet?.setBody(notifListHtml(ctx));
    };
    justRead = { id, ids, at: Date.now() };
    await markRead(ids);
    await refresh();
    toast(t('gp.sw.readDone'), { type: 'ok' });
    pushUndo(t('gp.sw.readUndo'), () => unread(ctx, ids, refresh));
  },
});
registerGlobalActions({ 'sv-init-later': (el) => { dismissedCalls.add(el.dataset.k); app.render(); } });
/**
 * « Lancez l'initiative ! » (geste du MJ) : tant que mon personnage actif n'est pas dans l'ordre, un bandeau propose
 * de lancer (ou « J'ai lancé : __ » avec les dés physiques) ; il disparaît à l'inscription ou sur « Plus tard ».
 */
function initCallBanner(ctx) {
  const { combat } = useCombat(ctx);
  if (!combat?.initCall || combat.status !== 'active' || isGm(ctx)) return '';
  const k = `${combat.id}:${combat.initCall.n}`;
  if (dismissedCalls.has(k)) return '';
  const inIds = new Set(combat.order.map((c) => c.characterId).filter(Boolean));
  const mine = myChars(ctx).filter((c) => c.sheet);
  const pick = mine.find((c) => c.id === ctx.character?.id) || mine[0];
  if (!pick || inIds.has(pick.id)) return '';
  return `<section class="tb-turn sv-initbar" data-key="sv-init" aria-labelledby="sv-init-t">
    <div class="tb-txt">${icon('d20')}<b id="sv-init-t">${th('soir.init.banner')}</b><span>${th('soir.init.sub', { name: pick.name })}</span></div>
    <div class="tb-acts"><button type="button" class="btn tb-btn tb-main" data-a="sv-init-roll" data-char="${esc(pick.id)}">${icon('d20')}<span>${th(userPrefs()?.dice === 'physical' ? 'soir.init.rolled' : 'soir.init.roll')}</span></button>
      <button type="button" class="btn tb-btn" data-a="sv-init-later" data-k="${esc(k)}">${th('soir.init.later')}</button></div></section>`;
}
function combatBanner(ctx) {
  const { combat } = useCombat(ctx);
  if (!combat || combat.status !== 'active') return '';
  const me = ctx.me?.id;
  const cur = currentTurn(combat);
  const onCombat = ctx.view?.id === 'combat';
  const open = onCombat ? '' : `<a class="btn tb-btn" data-key="tb-open" href="${esc(href({ cid: ctx.cid, view: 'combat' }))}">${icon('sword')}<span>${th('soiree.turn.open')}</span></a>`;
  if (cur && cur.ownerId === me) {
    const key = turnKey(combat.id, combat.round, cur.name);
    if (key !== lastAlert) setTimeout(() => yourTurnAlert({ key, name: cur.name, round: combat.round }), 0);
    // début de mon tour (chantier F) : la réaction revient, les effets avancent (une fois par tour, voir _soiree-tour.js)
    if (soirHooks.turnStart) setTimeout(() => soirHooks.turnStart(ctx, combat, cur), 0);
    const hasSheet = !!charOfCombatant(ctx, cur);
    return `<section class="tb-turn tb-now" data-key="tb-now" aria-labelledby="tb-now-t">
      <div class="tb-txt">${icon('hourglassTurn')}<b id="tb-now-t">${th('soiree.turn.banner')}</b><span>${th('soiree.turn.bannerSub', { name: cur.name, round: combat.round })}</span></div>
      <div class="tb-acts">${hasSheet ? `<button type="button" class="btn tb-btn" data-a="tb-hp" data-id="${esc(cur.id)}" aria-label="${th('table.banner.hpOf', { name: cur.name })}">${icon('heart')}<span>${th('table.banner.hp')}</span></button>` : ''}${open}
        <button type="button" class="btn tb-btn tb-main" data-a="tb-end">${icon('check')}<span>${th('soiree.turn.end')}</span></button></div></section>`;
  }
  const deck = onDeckFor(combat, me);
  if (deck) {
    // même clé que la notification on_deck du serveur (round du tour à venir) : une seule alerte
    const ids = combat.order.map((x) => x.id);
    const key = turnKey(combat.id, (combat.round || 1) + (ids.indexOf(deck.id) <= ids.indexOf(cur?.id) ? 1 : 0), deck.name);
    if (key !== lastDeck) setTimeout(() => onDeckAlert({ key }), 0);
    return `<section class="tb-turn tb-next" data-key="tb-next" aria-labelledby="tb-next-t">
      <div class="tb-txt">${icon('hourglassTurn')}<b id="tb-next-t">${th('table.deck.banner')}</b><span>${th('table.deck.sub', { name: deck.name, cur: cur?.name || '' })}</span></div>
      ${open ? `<div class="tb-acts">${open}</div>` : ''}</section>`;
  }
  return '';
}
shellHooks.banner = (ctx) => turnBanner(ctx);
shellHooks.liveCombat = (ctx) => !!useCombat(ctx).combat;

/** Pavé de PV pour mon personnage (combattant c) : dégâts par défaut ; moteur de règles, toast, annulation. */
hpPads.mine = (ctx, char, mode) => myHpPad(ctx, char, mode); // mode une main (core/pouce.js)
export async function myHpPad(ctx, char, mode = 'damage') {
  if (!char?.sheet) return null;
  const r = await openHpPad({ title: `${icon('heart')} ${th('table.hp.title', { name: char.name })}`, mode, hp: char.sheet.hp });
  if (!r) return null;
  const [action, args] = hpAction(r);
  return act(ctx, char, action, args, { sound: r.mode === 'damage' ? 'tap' : 'ok' });
}

registerGlobalActions({
  'tb-end': async (el, ctx) => {
    el.disabled = true;
    try { await combatOp(ctx, 'next'); ctx.play('tap'); announce(t('table.banner.ended')); } finally { el.disabled = false; }
    // le bandeau disparaît avec le bouton : le focus va sur le titre de l'écran (pas sur <body>)
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body && document.contains(document.activeElement)) return;
      const h1 = document.querySelector('#view h1') || document.getElementById('view');
      if (!h1) return;
      if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    });
  },
  'tb-hp': async (el, ctx) => {
    const combat = useCombat(ctx).combat || store.get(ctx.path('/combat'))?.current;
    const c = (combat?.order || []).find((x) => x.id === el.dataset.id) || myCombatant(combat, ctx.me?.id, ctx.character?.id);
    const char = charOfCombatant(ctx, c) || (ctx.character?.sheet && ctx.character.access === 'owner' ? ctx.character : null);
    if (char) await myHpPad(ctx, char, el.dataset.k || 'damage');
  },
});

/** Valeur mémorisée sur l'appareil (par campagne). */
export const memo = {
  get: (ctx, k, def) => ls.get(`gdg.so.${ctx.cid}.${k}`, def),
  set: (ctx, k, v) => ls.set(`gdg.so.${ctx.cid}.${k}`, v),
};

export { app };

// accroche pour les tests de bout en bout (?e2e=1 ou ?mock=1) : l'intégration documentée de startEncounter
if (typeof window !== 'undefined' && /[?&](e2e|mock)=/.test(window.location?.search || '')) window.__soiree = { startEncounter, combatOp, yourTurnAlert, onDeckAlert };
