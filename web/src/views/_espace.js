/* Équipe « Mon espace » : morceaux d'interface partagés par les vues moi, fiche, sac, carnet, collections,
   objectifs et par les modules du tableau de bord (fichier « _ » : non enregistré comme vue).
   - icônes propres à l'équipe (ajoutées au jeu commun) ;
   - personnages : liste, personnage affiché, actions du moteur de règles (affichage local optimiste, serveur,
     toast, annulation), jets de dés ;
   - entrées : puce de visibilité (Privé / Au MJ / Groupe / Choisis…), publication avec confirmation et
     proposition de témoignage, enregistrement avec gestion du conflit 409 ;
   - privateNotesPanel(ctx, entryId) : encart « Ce que je sais en privé », réutilisable par l'équipe wiki ;
   - barre de commande (parseCommand + helpFor du moteur) ;
   - réglages des modules (cprefs.espaceWidgets), envoi de fichiers. */
import { P, icon } from '../core/icons.js';
import { registerGlobalActions, undoLast, openPalette } from '../core/actions.js';
import { confirmGroupPublish } from '../core/publish.js';
import { app, views } from '../core/app.js';
import { t, th, has, getLang, term, termText } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { sheet as openSheet, toast, announce, confirm as confirmSheet } from '../core/dom.js';
import { href, go, route } from '../core/router.js';
import { pushUndo, canUndo, lastUndoLabel } from '../core/undo.js';
import { play } from '../core/sound.js';
import { feedback } from '../core/motion.js'; // 3.0 (VP6) : vibration et chandelle du repos long
import { inkFresh } from '../core/motion-encre.js'; // 3.0 (VP20) : encre qui sèche
import { apply as applyRule, hpState, parseCommand, helpFor, isAction, actionLabel, roll as rollLocal } from '../../../shared/rules/index.js';
import { noteTitle, extractTags, sameTitle, templateData, nextNumber, fieldDefs, mainField, d20Mods } from './_espace-logic.js';
export { d20Mods };
import { mdEntry } from './_shared.js';
import { sansMj } from './_table-joueurs.js'; // revue-ecrans : pas de « MJ » entre joueurs
import { offersOf, CONFIRM_CODES } from './_g1-logic.js';
import { physicalDice, askGiven } from './_soiree-des.js'; // chantier F : dés physiques (« J'ai lancé : __ »)
import { afterRoll } from './_des-fx.js'; // dés animés : petite carte du lanceur et son des dés
import { viewOn } from '../core/modules.js';
import { erreurHtml } from './_vide.js';

// ------------------------------------------------------------ icônes (dessins originaux 24×24)
Object.assign(P, {
  boot: 'M8 3h6v9l4.6 2.1A3 3 0 0 1 20.5 17v2H4.5v-4.2L8 13.5zM4.5 19v1.6h16V19M8 7h6',
  sock: 'M9 3h7v8.5l-4.6 7a3.2 3.2 0 0 1-5.4-3.4L9 11zM9 6.5h7',
  camera: 'M4 8h3.2l1.8-3h6l1.8 3H20v11H4zM12 10.2a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M9 21h6',
  tag: 'M3 12.5V4h8.5l9 9-8.5 8.5zM7.5 7.5h.01',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20.5a2 2 0 0 0 4 0',
  checklist: 'M4 6.5l2 2 3-3.5M4 13.5l2 2 3-3.5M12 7h8M12 14h8M5 20h15',
  tally: 'M5 5v14M9 5v14M13 5v14M17 5v14M3 15.5 21 8',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v3.5M8.5 20.5h7M10 16.5h4v4h-4z',
  scar: 'M4 17.5c4-1 6-4 8-6s5-5 8-6.5M7 12l3 3M10.2 8.8l3 3M13.4 5.6l3 3',
  bread: 'M5.5 19.5C2.4 17 8 8.6 14 4.4c3-2 7 .8 5 4-3.8 6.2-10.6 13.4-13.5 11.1zM9 13.5l2 2M12 10.2l2 2M15 7l2 2',
  skull: 'M12 3a7 7 0 0 0-7 7c0 3 1.5 4.6 3 5.6V19h8v-3.4c1.5-1 3-2.6 3-5.6a7 7 0 0 0-7-7zM9.2 11h.01M14.8 11h.01M10.5 19v2M13.5 19v2',
  campfire: 'M5 20.5 19 17M5 17l14 3.5M12 3c2 3 4 4.2 4 7.2a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-2-1-4 0-6.2z',
  bed: 'M3 18.5V7M3 13.5h18v5M21 18.5v-5M7 13.5V10h5a3 3 0 0 1 3 3.5M5.5 10.5h.01',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 11.5h.01',
  wand: 'M4 20.5 14.5 10M16 3.5v3M19.5 5 17.4 7.1M20.5 10h-3M13 6l1.2 1.2',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  paper: 'M6 3h9l4 4v14H6zM15 3v4h4M9 11.5h7M9 15.5h7M9 7.5h3',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  levelup: 'M12 20V8.5M7 13.5l5-5 5 5M5 4h14',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  restore: 'M4.5 12a7.5 7.5 0 1 0 2.6-5.7M4.5 4v4h4',
  terminal: 'M4 5h16v14H4zM7.5 10l3 2-3 2M12.5 15h4.5',
  potion: 'M10 3h4M10.5 3v5.2l-4.3 7A4 4 0 0 0 9.6 21h4.8a4 4 0 0 0 3.4-5.8l-4.3-7V3M7.2 14.5h9.6',
  coins: 'M9 5a6 3 0 1 0 0 6 6 3 0 0 0 0-6zM3 8v4c0 1.7 2.7 3 6 3M3 12v4c0 1.7 2.7 3 6 3M15 11a6 3 0 1 0 0 6 6 3 0 0 0 0-6zM9 14v4c0 1.7 2.7 3 6 3s6-1.3 6-3v-4',
  focus: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2v3M12 19v3M2 12h3M19 12h3',
  heartplus: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 1-.2 1.8-.6 2.6M17.5 15v6M14.5 18h6',
  shoe2: 'M3 15.5c0-2 1-3 3-3.5l4-1 2-3.5 3 .5-.5 3 6.5 2.5c1 .4 1.5 1.3 1.5 2.3V18H3zM3 18v1.5h18V18M13 12.2l1.2 1.3',
});

// ------------------------------------------------------------ personnages
export const charsKey = (ctx) => ctx.path('/characters');
/** Peut écrire dans son espace : ni invité, ni campagne archivée (lecture seule, 2.6 ; revue de l'interface, 2.10). */
export const writable = (ctx) => !!ctx.role && ctx.role !== 'guest' && !ctx.campaign?.archivedAt;
/** Mes personnages (tous statuts) et l'état de chargement. */
export function myChars(ctx) {
  const q = ctx.use(charsKey(ctx));
  return { q, list: (q.data?.items || []).filter((c) => c.mine) };
}
/** Personnage affiché par une vue : celui de l'URL s'il est à moi, sinon le personnage actif, sinon mon premier. */
export function shownChar(ctx, id = ctx.route?.id) {
  const { list } = myChars(ctx);
  return (id && list.find((c) => c.id === id)) || (ctx.character && list.find((c) => c.id === ctx.character.id)) || list.find((c) => c.status === 'active') || list[0] || null;
}
/** Remplace (ou complète) un personnage dans la liste en cache. */
export function patchChar(ctx, id, data, replace = false) {
  store.patch(charsKey(ctx), (d) => d && ({ ...d, items: (d.items || []).map((x) => (x.id === id ? (replace ? { ...x, ...data } : { ...x, ...data }) : x)) }));
}
const charOf = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((c) => c.id === id) || null;

/** Messages du moteur qui méritent d'être lus (avertissements, dangers). */
const importantMsgs = (msgs) => (msgs || []).filter((m) => m && (m.t === 'warn' || m.t === 'danger')).map((m) => m.m).filter(Boolean);
/** Rappels utiles à la table (avantage d'espèce, résistance, bottes d'arme…) : montés dans le toast, sans l'alarme d'un avertissement. */
// 2.0 (G1) : objet non fusionné (B-20), armure retirée en en équipant une autre, résistance, parade, etc.
const USEFUL_INFO = new Set(['species-advantage', 'species-resistance', 'weapon-mastery-swap', 'inspiration-already', 'temp-absorbed', 'wake-prone',
  'item-not-merged', 'item-unequipped', 'resistance', 'deflect', 'slow-fall', 'temp-keep-highest', 'concentration-replaced', 'level-up-available', 'pickup-later']);

// ------------------------------------------------------------ propositions du moteur (gestionnaire commun, chantier G1)
/* Une proposition est un message du moteur { code: 'offer-…', m, offer: { action, args } } (Relentless Endurance à 0 PV,
   Uncanny Metabolism à l'initiative, renvoi de Deflect Attacks, ramassage des armes lancées…). Quand le SRD dit « can »,
   rien n'est appliqué sans le geste du joueur : act() montre chaque proposition en toast (« Oui ») et la garde en attente
   pour le personnage (carte offersHtml) jusqu'à « Oui », « Non merci », l'annulation de l'action qui l'a produite ou
   10 minutes. « Oui » rejoue act(ctx, c, offer.action, offer.args). */
const PENDING = new Map(); // id du personnage → [{ id, code, text, action, args, at, batch, toastEl }]
const OFFER_TTL = 10 * 60 * 1000;
let offerSeq = 0;
/** Propositions en attente d'un personnage (les plus anciennes d'abord). */
export function pendingOffers(charId) {
  const now = Date.now();
  const list = (PENDING.get(charId) || []).filter((o) => now - o.at < OFFER_TTL);
  if (list.length) PENDING.set(charId, list); else PENDING.delete(charId);
  return list;
}
function dropOffers(charId, pred) {
  const list = PENDING.get(charId) || [];
  const gone = list.filter(pred);
  if (!gone.length) return;
  for (const o of gone) o.toastEl?.remove?.();
  const rest = list.filter((o) => !gone.includes(o));
  if (rest.length) PENDING.set(charId, rest); else PENDING.delete(charId);
  app.render();
}
/** Affiche les propositions d'une réponse du moteur (toast « Oui » + attente). Renvoie les propositions ajoutées. */
export function showOffers(ctx, c, msgs, { batch = null } = {}) {
  const list = offersOf(msgs);
  if (!list.length || !c?.id) return [];
  // une même proposition (même code) remplace la précédente
  dropOffers(c.id, (o) => list.some((x) => x.code === o.code));
  const added = list.map((x) => ({ ...x, id: `of${++offerSeq}`, at: Date.now(), batch, charId: c.id }));
  PENDING.set(c.id, [...pendingOffers(c.id), ...added]);
  // après le message de l'action (qui reçoit « Annuler ») : chaque proposition a son propre message
  setTimeout(() => {
    for (const o of added) {
      if (!pendingOffers(c.id).includes(o)) continue;
      o.toastEl = toast(o.text, { action: { label: t('g1.offer.yes'), run: () => acceptOffer(app.ctx(), c.id, o.id) }, ms: 15000 });
    }
  }, 140);
  app.render();
  return added;
}
/** « Oui » : applique la proposition (par act, avec toast et annulation). */
export async function acceptOffer(ctx, charId, id) {
  const o = pendingOffers(charId).find((x) => x.id === id);
  if (!o) return null;
  dropOffers(charId, (x) => x.id === id);
  const c = charOf(ctx, charId);
  return c ? act(ctx, c, o.action, o.args, { sound: 'ok' }) : null;
}
/** « Non merci » : la proposition disparaît, rien n'est appliqué. */
export function dismissOffer(charId, id) { dropOffers(charId, (x) => x.id === id); }
/** Carte des propositions en attente d'un personnage (fiche, combat, Ce soir) ; '' s'il n'y en a pas. */
export function offersHtml(ctx, c, { key = 'offers' } = {}) {
  if (!c?.id || c.access !== 'owner' || !writable(ctx)) return '';
  const list = pendingOffers(c.id);
  if (!list.length) return '';
  return `<section class="card g1-offers" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h"><div class="card-h"><h2 id="${esc(key)}-h">${icon('spark')}${th('g1.offer.title')}</h2></div>
    <ul class="list g1-offer-list">${list.map((o) => `<li data-key="of-${esc(o.id)}"><span class="grow">${esc(o.text)}</span><span class="row nowrap">
      <button type="button" class="btn sm primary" data-a="g1-offer-ok" data-char="${esc(c.id)}" data-id="${esc(o.id)}">${icon('check')}<span>${th('g1.offer.yes')}</span></button>
      <button type="button" class="btn sm ghost" data-a="g1-offer-no" data-char="${esc(c.id)}" data-id="${esc(o.id)}" aria-label="${th('g1.offer.noLong', { text: o.text })}">${th('g1.offer.no')}</button></span></li>`).join('')}</ul></section>`;
}
/** Retour des gestes (3.0, VP6) : action du moteur → effet (core/motion.js feedback). */
const GESTURES = { damage: 'damage', heal: 'heal', drinkPotion: 'heal', tempHp: 'heal', spendHitDice: 'heal', longRest: 'rest', shortRest: 'heal' };
/** Messages du moteur qui annoncent une mort sur le coup (dégâts massifs) : à confirmer avant d'appliquer (J-31). */
const DEATH_CODES = ['massive-damage', 'instant-death'];
const usefulInfo = (msgs) => (msgs || []).filter((m) => m && m.t === 'info' && USEFUL_INFO.has(m.code)).map((m) => m.m).filter(Boolean);

/**
 * Action de jeu sur un personnage : moteur local (affichage immédiat, { lang: ctx.lang }), puis serveur
 * (POST …/actions), toast « ce qui a changé », annulation (…/undo + ctx.pushUndo).
 * o : { silent, quiet (pas de toast si tout va bien), sound, offers (false : pas d'affichage des propositions),
 *   confirm (false : pas de demande de confirmation), ref (références d'une fiche classique pour le moteur local : dons
 *   et sorts de sa version, réglage des dons ; le serveur prend les siennes) } — renvoie la réponse du serveur, ou null.
 * Propositions du moteur (msgs[].offer) : toast « Oui » + carte offersHtml (voir plus haut), jamais appliquées d'office.
 * Erreurs du moteur à confirmer (CONFIRM_CODES : hp-full, points-capped) : confirmation, puis l'action est rejouée
 * avec confirm: true.
 */
export async function act(ctx, c, action, args = {}, o = {}) {
  const cur = charOf(ctx, c?.id) || c;
  // 4.0 (table-joueurs-2) : un personnage hors Grimoire est tenu par la table (le serveur vérifie horsModifiable)
  if (!cur?.sheet || !(cur.access === 'owner' || (cur.hors && cur.canEdit))) return null;
  const key = charsKey(ctx);
  const prev = store.get(key);
  let local = null;
  try {
    local = applyRule(cur.sheet, action, args, { lang: ctx.lang, ...(o.ref ? { ref: o.ref } : {}) });
    // QA joueur J-31 : des dégâts qui tuent sur le coup (dégâts massifs, SRD 5.2.1 p. 18) se confirment avant d'être
    // appliqués : une faute de frappe (« -60 » pour « -6 ») ne tue plus personne sans un second geste
    const fatal = action === 'damage' && !o.deathOk && o.confirm !== false ? (local.msgs || []).find((m) => DEATH_CODES.includes(m.code)) : null;
    if (fatal) {
      play('error');
      if (!(await confirmSheet(t('q1.death.confirm', { name: cur.name, msg: fatal.m }), { ok: t('q1.death.ok'), careful: true }))) return null;
      return act(ctx, cur, action, args, { ...o, deathOk: true });
    }
    patchChar(ctx, cur.id, { sheet: local.sheet, hpState: hpState(local.sheet) });
  } catch (e) {
    if (e && e.name === 'RuleError') {
      // le moteur demande une confirmation (potion à PV max, conversion à perte…) : on la demande, puis on rejoue
      if (CONFIRM_CODES.includes(e.code) && !args?.confirm && o.confirm !== false) {
        play('error');
        if (await confirmSheet(e.message, { ok: t('g1.confirm.anyway'), careful: true })) return act(ctx, cur, action, { ...args, confirm: true }, o);
        return null;
      }
      toast(e.message, { type: 'warn' }); play('error'); return null;
    }
  }
  const batch = `b${++offerSeq}`;
  try {
    const res = await api.post(ctx.path(`/characters/${cur.id}/actions`), { action, args }, { label: 'character', meta: { title: `${cur.name || ''} · ${actionLabel(action, ctx.lang)}` } });
    if (res.queued) {
      toast(t('sync.queuedToast'), { type: 'warn' });
      if (o.offers !== false) showOffers(ctx, cur, local?.msgs, { batch });
      // 3.2 (UX10) : annuler retire le geste de la file d'envoi tant qu'il attend (et que c'est le dernier de la fiche)
      if (!o.noUndo && res.id) {
        const url = ctx.path(`/characters/${cur.id}/actions`);
        pushUndo(actionLabel(action, ctx.lang), () => {
          const last = api.queue.list().filter((x) => x.url === url).pop();
          if (last?.id !== res.id || !api.queue.remove(res.id)) { toast(t('nc.q.tooLate'), { type: 'warn' }); return; }
          if (prev) store.set(key, prev);
        });
      }
      return res;
    }
    if (res.character) patchChar(ctx, cur.id, res.character, true);
    const extra = importantMsgs(res.msgs);
    const info = usefulInfo(res.msgs);
    const text = [[res.q, res.d].filter(Boolean).join(' · '), ...extra, ...info].filter(Boolean).join(' — ');
    if (!o.silent && (!o.quiet || extra.length)) toast(text || t('ui.saved'), { type: extra.length ? 'warn' : '', ms: extra.length || info.length ? 9000 : undefined });
    else announce(text); // le toast s'annonce lui-même : pas de double lecture
    // 3.0 (UX6) : rétablir rejoue le même geste par la même route (mêmes confirmations) ; 3.1 (BK4) : un geste qui
    // lance un dé (repos, potion, dés de vie, jet contre la mort) se rétablit exactement, avec les mêmes dés, par le
    // journal de la fiche (…/redo), tant que la fiche n'a pas changé depuis l'annulation
    if (!o.noUndo) {
      const refaire = NO_REDO.has(action) ? {} : RANDOM_ACTIONS.has(action) ? { redo: () => redoExact(ctx, cur.id) }
        : { redo: () => act(ctx, charOf(ctx, cur.id) || cur, action, args, { ...o, noUndo: true, offers: false }) };
      pushUndo(res.q || actionLabel(action, ctx.lang), async () => {
        dropOffers(cur.id, (x) => x.batch === batch); // les propositions de l'action annulée n'ont plus de sens
        const r = await api.post(ctx.path(`/characters/${cur.id}/undo`), {}, { queue: false });
        if (r.character) patchChar(ctx, cur.id, r.character, true);
      }, refaire);
    }
    if (o.offers !== false) showOffers(ctx, cur, res.msgs, { batch });
    play(o.sound || 'tap');
    // 3.0 (VP6) : retour du geste (vibration si voulue, chandelle du repos long) ; secousse et halo des PV : core/motion.js
    const fb = GESTURES[action];
    if (fb) feedback(fb, { sound: false });
    return res;
  } catch (e) {
    if (prev) store.set(key, prev);
    throw e;
  }
}

/**
 * 3.1 (BK4) : rétablit exactement la dernière annulation de la fiche (POST …/redo : l'état d'avant l'annulation, lu dans
 * le journal). La fiche a changé depuis : le serveur refuse (409), le message le dit et rien n'est rétabli.
 */
async function redoExact(ctx, id) {
  try {
    const r = await api.post(ctx.path(`/characters/${id}/redo`), {}, { queue: false });
    if (r.character) patchChar(ctx, id, r.character, true);
  } catch (e) {
    toast(e?.code === 'nothing_to_redo' || !e?.message ? t('jf.redo.stale') : e.message, { type: 'warn' });
    throw e;
  }
}

/** Modifie les réglages d'un personnage (nom, statut, partage, thème, portrait, épitaphe) : PATCH, avec annulation. */
export async function patchCharMeta(ctx, c, patch, { label, undoPatch } = {}) {
  const res = await api.patch(ctx.path(`/characters/${c.id}`), patch, { label: 'character' });
  if (res.queued) { toast(t('sync.queuedToast'), { type: 'warn' }); return res; }
  patchChar(ctx, c.id, res, true);
  if (label) {
    toast(label, { type: 'ok' });
    if (undoPatch) pushUndo(label, async () => { const r = await api.patch(ctx.path(`/characters/${c.id}`), undoPatch, { queue: false }); patchChar(ctx, c.id, r, true); });
  }
  return res;
}

/**
 * Édition libre de la fiche (PUT …/sheet, ifVersion). Conflit 409 : garder la mienne, prendre la leur.
 * Renvoie le personnage à jour ou null.
 */
export async function saveSheet(ctx, c, sheet, label) {
  try {
    const res = await api.put(ctx.path(`/characters/${c.id}/sheet`), { sheet, ifVersion: c.version, label }, { label: 'character' });
    if (res.queued) { toast(t('sync.queuedToast'), { type: 'warn' }); return null; }
    patchChar(ctx, c.id, res, true);
    toast(t('espace.sheet.saved', { label }), { type: 'ok' });
    pushUndo(label, async () => { const r = await api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false }); if (r.character) patchChar(ctx, c.id, r.character, true); });
    return res;
  } catch (e) {
    if (e.status !== 409) throw e;
    const cur = e.current;
    const pick = await choose(ctx, {
      title: t('espace.conflict.title'), text: t('espace.conflict.sheet'),
      options: [['mine', t('espace.conflict.mine'), 'primary'], ['theirs', t('espace.conflict.theirs'), '']],
    });
    if (pick === 'mine' && cur) return saveSheet(ctx, { ...c, version: cur.version }, sheet, label);
    if (cur) patchChar(ctx, c.id, cur, true);
    else store.invalidate(charsKey(ctx));
    return null;
  }
}

// ------------------------------------------------------------ dés
/** Visibilité des jets faits depuis mon espace (préférence) : private | group. */
export const rollVis = (ctx) => (ctx.prefs?.espaceRollVis === 'group' ? 'group' : 'private');
/** Lance des dés (serveur : enregistré et visible selon la préférence ; hors ligne : jet local). */
export async function rollDice(ctx, expr, label = '', o = {}) {
  let r;
  // un d20 du personnage : Chance halfeline et états de la fiche, sauf choix explicite de l'appelant
  if (o.kind && o.sheet) {
    // moteur (B1) : avantage et désavantage s'annulent ; le libellé dit pourquoi (B-19)
    const m = d20Mods(o.sheet, o.kind, o);
    o = { ...o, adv: m.adv, dis: m.dis, luck: o.luck ?? m.luck };
    const why = (list) => list.map((w) => termText(w.en, w.fr)).join(', ');
    if (m.autoFail) label = `${label} · ${t('moteur.roll.autoFail')} (${why(m.failWhy)})`;
    if (m.cancelled && (m.advWhy.length || m.disWhy.length)) label = `${label} · ${termText('Advantage', 'Avantage')} + ${termText('Disadvantage', 'Désavantage')}${m.disWhy.length ? ` (${why(m.disWhy)})` : ''} → ${t('moteur.roll.cancel')}`;
    // « Désavantage : Poisoned (Empoisonné) » plutôt que des parenthèses imbriquées (QA J-24)
    else if (m.advWhy.length && m.adv) label = `${label} · ${termText('Advantage', 'Avantage')}${t('ui.colon')}${why(m.advWhy)}`;
    else if (m.disWhy.length && m.dis) label = `${label} · ${termText('Disadvantage', 'Désavantage')}${t('ui.colon')}${why(m.disWhy)}`;
  }
  // chantier F : dés physiques — « J'ai lancé : __ » ; le moteur ajoute les bonus (given, dice). Annulé : null.
  if (!o.given && !o.dice && physicalDice(ctx)) {
    const g = await askGiven(ctx, { expr, label, adv: !!o.adv, dis: !!o.dis, kind: o.kind });
    if (g === null) return null;
    if (g) o = { ...o, ...g };
  }
  const phys = { given: o.given, dice: o.dice, kind: o.kind && o.kind !== 'd20' ? o.kind : undefined, critOn: o.critOn, ...(o.minDie ? { minDie: o.minDie } : {}) };
  // nature du jet pour l'écran de table (attaque, dégâts, sauvegarde, compétence…) : sans effet sur le calcul
  const nature = o.nature || (o.skill ? 'skill' : o.kind && o.kind !== 'd20' ? o.kind : undefined);
  // Great Weapon Fighting (p. 88, audit 2.0 N12) : les 1 et 2 des dés de dégâts comptent pour 3
  if (o.minDie) label = `${label} · ${termText('Great Weapon Fighting', 'Armes à deux mains')}`;
  // réponse à une demande du MJ (2.3) : le serveur refait le jet d'après la fiche ; jamais de jet local hors ligne
  const req = o.requestId ? { requestId: o.requestId, ...(o.luckReroll ? { luckReroll: true } : {}) } : {};
  try {
    const res = await api.post(ctx.path('/dice'), { expr, label, visibility: o.visibility || rollVis(ctx), characterId: o.characterId || null, adv: !!o.adv, dis: !!o.dis, luck: !!o.luck, ...phys, ...(nature ? { nature } : {}), ...req }, { queue: false });
    r = { ...res.result, label, expr: res.expr || res.result?.expr || expr, local: false, look: res.look, ...(res.answer ? { answer: res.answer } : {}) };
    store.invalidate(ctx.path('/dice'));
  } catch (e) {
    if (!e.offline) throw e;
    if (o.requestId) throw new Error(t('rq.offline'));
    r = { ...rollLocal(expr, { label, adv: o.adv, dis: o.dis, luck: !!o.luck, lang: ctx.lang, ...phys }), label, local: true, ...(nature ? { nature } : {}) };
  }
  // 20 et 1 naturels : coup critique et échec automatique seulement pour une attaque (SRD 5.2.1 p. 7, audit B2)
  if (o.kind && o.kind !== 'attack') r = { ...r, crit: false, fumble: false };
  else if (o.kind === 'attack' && o.critOn && r.nat >= o.critOn) r = { ...r, crit: true }; // Improved/Superior Critical (Champion, p. 49)
  // Chance halfeline (SRD 5.2.1 p. 85, « you can reroll the die ») : un 1 saisi aux dés physiques n'est pas relancé d'office ;
  // la relance est proposée ici, pour tous les jets (fiche, Mon tour, Dés…), et le nouveau résultat est gardé (QA J-01)
  if (!o.noLuckOffer && (r.offers || []).includes('luck-reroll')) {
    if (await offerLuck(ctx)) return rollDice(ctx, expr, `${label} · ${termText('Luck', 'Chance')}`, { ...o, sheet: undefined, given: undefined, dice: undefined, luck: false, ...(o.requestId ? { luckReroll: true } : {}) });
    r = { ...r, offers: r.offers.filter((x) => x !== 'luck-reroll') }; // le 1 est gardé : la proposition ne revient pas
  }
  afterRoll(ctx, r, { look: r.look, nature });
  announce(t('espace.roll.announce', { label: label || expr, total: r.total }));
  return r;
}
/** Proposition de la Chance halfeline après un 1 naturel saisi : relancer (le nouveau dé compte) ou garder le 1. */
export function offerLuck(_ctx) {
  return confirmSheet(t('espace.luck.body'), { title: t('espace.luck.title'), ok: t('espace.luck.reroll'), cancel: t('espace.luck.keep') });
}
/** Affichage d'un jet (résultat en grand, détail, critique). */
export function rollHtml(ctx, r, { key = 'roll' } = {}) {
  if (!r) return '';
  // 4.0 (apparences-a) : contrat des gestes signature (data-geste, geste-joue, geste-chiffre recréé à chaque jet)
  return `<div class="roll esp-roll geste-joue${r.crit ? ' crit' : r.fumble ? ' fumble' : ''}" data-key="${esc(key)}" data-geste="${r.crit ? 'critique' : r.fumble ? 'echec' : 'normal'}" aria-live="polite"><span class="roll-n geste-chiffre" data-key="${esc(key)}-${esc(r.id || r.t || r.total)}">${esc(r.total)}</span>
    <span class="roll-d"><b>${esc(r.label || r.expr)}</b>${r.crit ? ' · ' + th('w.des.crit') : r.fumble ? ' · ' + th('w.des.fumble') : ''}<br>${esc(r.expr)} · ${esc(r.detail || '')}${r.local ? ' · ' + th('w.des.local') : ''}</span></div>`;
}

// ------------------------------------------------------------ entrées : cache léger par identifiant
const SEEN = new Map();
/** Retient une entrée affichée (pour retrouver l'objet complet depuis une action data-id). */
export function remember(e) { if (e?.id) SEEN.set(e.id, e); return e; }
export async function entryById(ctx, id) {
  if (SEEN.has(id)) return SEEN.get(id);
  return remember(await api.get(ctx.path(`/entries/${id}`)));
}
export const entriesKey = (ctx) => ctx.path('/entries');
export const refreshEntries = (ctx) => store.invalidate(entriesKey(ctx));

/** Crée une entrée (privée par défaut, ou selon la préférence) ; saisie rapide : mise en file hors ligne. */
export async function createEntry(ctx, input, o = {}) {
  const body = { visibility: o.visibility || 'private', ...input };
  const res = await api.post(ctx.path('/entries'), body, { label: o.label || 'note' });
  if (res.queued) { toast(t('sync.queuedToast'), { type: 'warn' }); return res; }
  remember(res);
  refreshEntries(ctx);
  if (o.undo !== false) {
    // 3.0 (UX6) : annuler met la nouvelle entrée à la corbeille ; rétablir la restaure (même identifiant)
    pushUndo(o.undoLabel || t('espace.undo.create', { title: res.title }), async () => {
      await api.del(ctx.path(`/entries/${res.id}`), { queue: false });
      refreshEntries(ctx);
    }, { redo: async () => { await api.post(ctx.path(`/entries/${res.id}/restore`), {}, { queue: false }); refreshEntries(ctx); } });
  }
  return res;
}

/** Modifie une entrée (PATCH avec ifVersion). Conflit 409 : garder la mienne / prendre la leur / fusionner. */
export async function savePatch(ctx, e, patch, o = {}) {
  try {
    const res = await api.patch(ctx.path(`/entries/${e.id}`), { ...patch, ifVersion: e.version }, { label: o.label || 'note' });
    if (res.queued) { toast(t('sync.queuedToast'), { type: 'warn' }); return null; }
    remember(res);
    refreshEntries(ctx);
    return res;
  } catch (err) {
    if (err.status !== 409) throw err;
    return resolveConflict(ctx, e, patch, err.current, o);
  }
}
async function resolveConflict(ctx, e, patch, current, o) {
  const options = [['mine', t('espace.conflict.mine'), 'primary'], ['theirs', t('espace.conflict.theirs'), '']];
  if (patch.body !== undefined && current?.body !== undefined) options.push(['merge', t('espace.conflict.merge'), '']);
  const pick = await choose(ctx, {
    title: t('espace.conflict.title'), text: t('espace.conflict.entry', { title: current?.title || e.title }),
    extra: patch.body !== undefined && current ? `<div class="esp-conflict"><div><b>${th('espace.conflict.theirsShort')}</b><div class="prose">${ctx.md(current.body || '')}</div></div><div><b>${th('espace.conflict.mineShort')}</b><div class="prose">${ctx.md(patch.body || '')}</div></div></div>` : '',
    options,
  });
  if (!current) { refreshEntries(ctx); return null; }
  if (pick === 'mine') return savePatch(ctx, current, patch, o);
  if (pick === 'merge') {
    const merged = `${current.body || ''}\n\n${patch.body || ''}`.trim();
    const v = await ctx.form({ title: t('espace.conflict.merge'), fields: [{ id: 'body', label: t('espace.note.text'), type: 'textarea', rows: 10, value: merged, full: true }], ok: t('ui.save') });
    if (!v) { refreshEntries(ctx); return null; }
    return savePatch(ctx, current, { ...patch, body: v.body }, o);
  }
  remember(current);
  refreshEntries(ctx);
  toast(t('espace.conflict.tookTheirs'));
  return current;
}

/** Feuille de choix : résout l'identifiant choisi (ou null). options : [[id, libellé, classe]]. */
export function choose(ctx, { title, text = '', extra = '', options = [], wide = false }) {
  return new Promise((res) => {
    const s = openSheet({
      title: esc(title), wide,
      body: `${text ? `<p class="lead">${esc(text)}</p>` : ''}${extra}`,
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button>${options.map(([id, l, c], i) => `<button type="button" class="btn ${c || ''}" data-pick="${esc(id)}"${i === 0 ? ' autofocus' : ''}>${esc(l)}</button>`).join('')}`,
      onClose: (v) => res(typeof v === 'string' ? v : null),
    });
    s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-pick]'); if (b) s.close(b.dataset.pick); });
  });
}

// ------------------------------------------------------------ visibilité
export const VIS = ['private', 'gm', 'group', 'custom'];
const VIS_ICON = { private: 'lock', gm: 'eye', group: 'users', custom: 'user' };
export const visLabel = (v) => t(v === 'gm' ? 'espace.vis.gm' : v === 'custom' ? 'espace.vis.custom' : 'vis.' + (VIS.includes(v) ? v : 'private'));
export const visIcon = (v) => icon(VIS_ICON[v] || 'lock');
/** Puce de visibilité : modifiable d'un geste par l'auteur ; sinon « publié par … ». */
export function visChip(ctx, e, { small = true } = {}) {
  remember(e);
  const v = VIS.includes(e.visibility) ? e.visibility : 'private';
  if (!e.mine) return `<span class="pill line esp-by">${icon('user')}${th('espace.vis.by', { name: e.ownerName || '?' })}</span>`;
  if (ctx.role === 'guest') return `<span class="pill esp-vis-${v}">${visIcon(v)}${esc(visLabel(v))}</span>`;
  return `<button type="button" class="esp-vis esp-vis-${v}${small ? ' sm' : ''}" data-a="esp-vis" data-id="${esc(e.id)}" aria-label="${th('espace.vis.change', { vis: visLabel(v) })}" title="${th('espace.vis.change', { vis: visLabel(v) })}">${visIcon(v)}<span>${esc(visLabel(v))}</span></button>`;
}

/** Feuille « Qui peut lire ? » : Privé, Au MJ, Groupe, Choisis… (membres cochés). Applique le choix. */
export async function openVisibility(ctx, e) {
  const v = await pickVisibility(ctx, e);
  return v ? setVisibility(ctx, e, v.vis, v.acl) : null;
}
/** Même feuille, sans rien appliquer : résout { vis, acl } (ou null si annulé ou inchangé). */
export async function pickVisibility(ctx, e) {
  const members = (ctx.campaign?.members || []).filter((m) => m.id !== ctx.me?.id);
  const cur = VIS.includes(e.visibility) ? e.visibility : 'private';
  const acl = new Set(e.acl || []);
  const opt = (v) => `<label class="esp-visopt" data-key="vo-${v}"><input type="radio" name="vis" value="${v}"${v === cur ? ' checked' : ''}><span>${visIcon(v)}<b>${esc(visLabel(v))}</b><small>${th('espace.vis.long.' + v)}</small></span></label>`;
  const who = members.length ? `<fieldset class="esp-acl" data-key="acl"><legend>${th('espace.vis.pick')}</legend>${members.map((m) => `<label class="check"><input type="checkbox" name="acl" value="${esc(m.id)}"${acl.has(m.id) ? ' checked' : ''}><span>${esc(m.displayName || m.username)} <small>${th('role.' + m.role)}</small></span></label>`).join('')}</fieldset>` : '';
  const v = await new Promise((res) => {
    const s = openSheet({
      title: `${icon('eye')} ${th('espace.vis.title')}`,
      body: `<p class="muted">${th('espace.vis.intro', { title: e.title || t('espace.untitled') })}</p><div class="stack tight esp-visopts" role="radiogroup" aria-label="${th('espace.vis.title')}">${sansMj(ctx, VIS, cur).map(opt).join('')}</div>${who}`,
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${th('ui.save')}</button>`,
      onClose: (x) => res(x && typeof x === 'object' ? x : null),
    });
    const sync = () => { const w = s.el.querySelector('.esp-acl'); if (w) w.hidden = s.el.querySelector('input[name="vis"]:checked')?.value !== 'custom'; };
    sync();
    s.el.addEventListener('change', sync);
    s.el.querySelector('[data-ok]').onclick = () => {
      const vis = s.el.querySelector('input[name="vis"]:checked')?.value || cur;
      const list = Array.from(s.el.querySelectorAll('input[name="acl"]:checked')).map((x) => x.value);
      s.close({ vis, acl: list });
    };
  });
  if (!v) return null;
  if (v.vis === cur && (v.vis !== 'custom' || [...acl].sort().join() === v.acl.sort().join())) return null;
  return v;
}

/** Confirmation avant la toute première publication au groupe (puis plus jamais). */
export async function confirmFirstGroup(ctx, e) {
  // 2.0 : la confirmation commune (même texte partout, une seule fois par compte) : core/publish.js
  return confirmGroupPublish({ title: e.title || t('espace.untitled') });
}

/** Une page commune du même type et du même titre existe-t-elle déjà (publiée par quelqu'un d'autre ou par moi) ? */
export async function findTwin(ctx, type, title, exceptId) {
  if (!['npc', 'place'].includes(type) || !title) return null;
  try {
    const res = await api.get(ctx.path(`/entries?type=${type}&visibility=group&limit=20&q=${encodeURIComponent(title)}`));
    return (res.items || []).find((x) => x.id !== exceptId && sameTitle(x.title, title)) || null;
  } catch (err) { return null; }
}
/** Témoignage : entrée fille publiée d'une page commune (note, data.testimony). */
export async function addTestimony(ctx, parent, { title, body }) {
  const res = await createEntry(ctx, { type: 'note', title: title || parent.title, body: body || '', parentId: parent.id, data: { testimony: true, tags: extractTags(body) } }, { visibility: 'group', undoLabel: t('espace.testimony.undo', { title: parent.title }) });
  if (res?.id) toast(t('espace.testimony.added', { title: parent.title }), { type: 'ok', action: { label: t('espace.open'), run: () => go(href({ cid: ctx.cid, view: 'wiki', id: parent.id })) } });
  return res;
}

/**
 * Change la visibilité d'une de mes entrées (POST …/visibility) : confirmation la première fois qu'on publie
 * au groupe, proposition de témoignage si un PNJ ou un lieu du même nom est déjà dans la base commune.
 */
export async function setVisibility(ctx, e, vis, acl = []) {
  if (vis === 'group') {
    if (!(await confirmFirstGroup(ctx, e))) return null;
    const twin = await findTwin(ctx, e.type, e.title, e.id);
    if (twin) {
      const pick = await choose(ctx, {
        title: t('espace.testimony.title'), text: t('espace.testimony.found', { title: twin.title, name: twin.ownerName || '?' }),
        options: [['testimony', t('espace.testimony.add'), 'primary'], ['dup', t('espace.testimony.publishAnyway'), '']],
      });
      if (!pick) return null;
      if (pick === 'testimony') return addTestimony(ctx, twin, { title: e.title, body: e.body ?? '' });
    }
  }
  const before = { visibility: e.visibility, acl: e.acl || [] };
  const res = await api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: vis, ...(vis === 'custom' ? { acl } : {}) }, { label: 'note' });
  if (res.queued) { toast(t('sync.queuedToast'), { type: 'warn' }); return null; }
  remember(res);
  refreshEntries(ctx);
  const label = t('espace.vis.now', { title: e.title || t('espace.untitled'), vis: visLabel(vis) });
  toast(label, { type: 'ok' });
  pushUndo(label, async () => {
    await api.post(ctx.path(`/entries/${e.id}/visibility`), { visibility: before.visibility, ...(before.visibility === 'custom' ? { acl: before.acl } : {}) }, { queue: false });
    refreshEntries(ctx);
  });
  play('ok');
  return res;
}

// ------------------------------------------------------------ navigation de l'espace
export const ESPACE_VIEWS = [
  ['moi', 'home'], ['fiche', 'shield'], ['sac', 'bag'], ['carnet', 'feather'], ['collections', 'boot'], ['objectifs', 'quest'],
];
/** Sous-navigation de l'espace privé (puces). */
export function espNav(ctx, cur) {
  return `<nav class="esp-nav" aria-label="${th('espace.nav.label')}" data-key="esp-nav">${ESPACE_VIEWS.map(([id, ic]) => `<a class="chip${id === cur ? ' on' : ''}" href="${esc(href({ cid: ctx.cid, view: id }))}"${id === cur ? ' aria-current="page"' : ''} data-key="en-${id}">${icon(ic)}<span>${th('espace.nav.' + id)}</span></a>`).join('')}</nav>`;
}
/** Libellé propre au thème s'il existe (ex. theme.tobin.priv), sinon la clé par défaut. */
export const flavor = (ctx, suffix, fallback) => (has(`theme.${ctx.theme}.${suffix}`) ? t(`theme.${ctx.theme}.${suffix}`) : t(fallback));
/** État de chargement (squelette). */
export const skel = (n = 3) => Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[70, 100, 55, 85][i % 4]}%"></span>`).join('');
/** Message d'erreur compréhensible avec bouton « Réessayer ». */
export const errorBox = (ctx, e, key) => erreurHtml(e, { forme: 'bandeau', key: `err-${key || 'x'}`, retry: { a: 'esp-retry', path: key || '' } });

// ------------------------------------------------------------ fichiers
export const assetUrl = (ctx, id) => (id ? ctx.path(`/assets/${encodeURIComponent(id)}`) : '');
/** Envoie un fichier (image ou PDF) : POST …/assets (multipart). Pas de file hors ligne pour un fichier. */
export async function uploadAsset(ctx, file, visibility = 'private') {
  if (!file) return null;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('name', file.name || 'photo');
  fd.append('visibility', visibility);
  return api.post(ctx.path('/assets'), fd, { queue: false });
}
/** Photo plein écran (feuille) : la fiche papier ou un portrait. */
export function photoViewer(ctx, url, title) {
  openSheet({ title: `${icon('paper')} ${esc(title)}`, cls: 'esp-full', wide: true, body: `<div class="esp-photo"><img src="${esc(url)}" alt="${esc(title)}"></div>` });
}

// ------------------------------------------------------------ réglages des modules du tableau de bord
export const wcfg = (ctx) => ctx.cprefs?.espaceWidgets?.[ctx.wid] || {};
export function setWcfg(ctx, patch) {
  const all = { ...(ctx.cprefs?.espaceWidgets || {}) };
  all[ctx.wid] = { ...(all[ctx.wid] || {}), ...patch };
  ctx.setCampaignPrefs({ espaceWidgets: all });
}

// ------------------------------------------------------------ collections (utilisées par la barre de commande et le carnet)
/** Mon Registre des chaussures gauches : la collection du modèle « lefty » (ou importée de Tobin HQ). */
export function isShoeCollection(c) {
  return c?.type === 'collection' && (c.data?.template === 'lefty' || (Array.isArray(c.data?.fields) && c.data.fields.includes('piece')));
}
export async function ensureShoeCollection(ctx) {
  const res = await api.get(ctx.path('/entries?type=collection&owner=me&limit=100'));
  const found = (res.items || []).find(isShoeCollection);
  if (found) return found;
  const made = await createEntry(ctx, { type: 'collection', title: t('espace.col.tpl.lefty'), body: '', data: templateData('lefty') }, { undo: false });
  return made?.id ? made : null;
}
/** Ajoute une pièce à une collection (titre = champ principal). */
export async function addCollectionItem(ctx, col, values, o = {}) {
  const defs = fieldDefs(col);
  const main = mainField(defs);
  let items = o.items;
  if (!items) { try { items = (await api.get(ctx.path(`/entries?parent=${col.id}&type=collection_item&limit=500`))).items || []; } catch (e) { items = []; } }
  const data = { ...values, n: nextNumber(items) };
  const title = String(values[main.key] || '').trim() || t('espace.col.piece', { n: data.n });
  data[main.key] = title;
  const res = await createEntry(ctx, { type: 'collection_item', title, body: o.body || '', parentId: col.id, data }, { visibility: o.visibility || (col.visibility === 'custom' ? 'private' : col.visibility) || 'private', label: 'note', undoLabel: t('espace.col.undoAdd', { title }) });
  if (res?.id) { toast(t('espace.col.added', { title, n: data.n, col: col.title }), { type: 'ok' }); play('ok'); }
  return res;
}

// ------------------------------------------------------------ compteurs (clics rapides : valeur locale, envoi groupé)
const COUNTER_LOCAL = new Map();
const COUNTER_TIMERS = new Map();
/** Valeur affichée d'un compteur (valeur locale en attente d'envoi, sinon celle du serveur). */
export const counterValue = (e) => (COUNTER_LOCAL.has(e.id) ? COUNTER_LOCAL.get(e.id) : Number(e.data?.value) || 0);
/** +/− sur un compteur : affichage immédiat, PATCH regroupé (dernière valeur gagne, file hors ligne) ; o.to : valeur imposée. */
export function counterStep(ctx, e, dir, o = {}) {
  const step = Number(e.data?.step) || 1;
  let v = o.to !== undefined ? Number(o.to) || 0 : counterValue(e) + dir * step;
  if (e.data?.min !== undefined && e.data.min !== '' && v < Number(e.data.min)) v = Number(e.data.min);
  if (e.data?.max !== undefined && e.data.max !== '' && v > Number(e.data.max)) v = Number(e.data.max);
  COUNTER_LOCAL.set(e.id, v);
  app.render();
  play('tap');
  clearTimeout(COUNTER_TIMERS.get(e.id));
  COUNTER_TIMERS.set(e.id, setTimeout(async () => {
    const before = Number(e.data?.value) || 0;
    try {
      const res = await api.patch(ctx.path(`/entries/${e.id}`), { data: { ...(e.data || {}), value: v } }, { label: 'note', collapse: true });
      if (!res.queued) { remember(res); refreshEntries(ctx); }
      announce(t('espace.counter.now', { title: e.title, n: v }));
      const setTo = (n) => async () => { await api.patch(ctx.path(`/entries/${e.id}`), { data: { ...(e.data || {}), value: n } }, { queue: false }); COUNTER_LOCAL.delete(e.id); refreshEntries(ctx); };
      pushUndo(t('espace.counter.undo', { title: e.title }), setTo(before), { redo: setTo(v) });
    } finally { setTimeout(() => { if (COUNTER_LOCAL.get(e.id) === v) COUNTER_LOCAL.delete(e.id); app.render(); }, 600); }
  }, 450));
}

// ------------------------------------------------------------ notes rapides
/** Crée une note (titre = première ligne, mots-clés #tag) ; visibilité par défaut : préférence, sinon privée. */
export async function quickNote(ctx, body, o = {}) {
  const text = String(body || '').trim();
  if (!text) return null;
  const vis = o.visibility || (['private', 'gm', 'group'].includes(ctx.prefs?.defaultVisibility) ? ctx.prefs.defaultVisibility : 'private');
  if (vis === 'group' && !(await confirmFirstGroup(ctx, { title: noteTitle(text) }))) return null;
  // titre lisible : « @Jacob » et « [[Jacob]] » (liés par le serveur) s'écrivent « Jacob »
  const title = noteTitle(text).replace(/\[\[(?!entry:)([^[\]|\n]+)\]\]/g, '$1').replace(/(^|[\s(])@(?=[\p{L}\p{N}])/gu, '$1');
  const res = await createEntry(ctx, { type: 'note', title: title || t('espace.note.untitled'), body: text, data: { tags: extractTags(text), ...(o.data || {}) }, ...(o.parentId ? { parentId: o.parentId } : {}), ...(o.characterId ? { characterId: o.characterId } : {}) }, { visibility: vis, undoLabel: t('espace.note.undo') });
  if (res?.id) { toast(t('w.notes.saved', { vis: visLabel(vis) }), { type: 'ok' }); play('quill'); inkFresh(res.id); }
  return res;
}

// ------------------------------------------------------------ encart « Ce que je sais en privé » (réutilisable)
/**
 * Encart à placer sur une fiche publique (PNJ, lieu, quête…) : mes notes privées rattachées à cette entrée
 * (parentId), avec ajout rapide d'une note privée. À appeler PENDANT le rendu d'une vue (lecture réactive).
 * o : { title (texte du titre), open (déplié), limit }. Renvoie '' pour un invité.
 */
export function privateNotesPanel(ctx, entryId, o = {}) {
  if (!ctx?.cid || !entryId || ctx.role === 'guest') return '';
  const key = ctx.path(`/entries?parent=${encodeURIComponent(entryId)}&owner=me&full=1&limit=${o.limit || 50}`);
  const q = ctx.use(key);
  const title = o.title || flavor(ctx, 'priv', 'espace.pn.title');
  // seulement les notes : une fiche rattachée d'un autre type (suivant d'une expédition, repère d'une carte…) n'est pas
  // « ce que je sais en privé »
  const items = (q.data?.items || []).filter((e) => e.type === 'note' && e.visibility !== 'group' && !e.deletedAt).map(remember);
  const list = q.loading ? skel(2) : q.error ? `<p class="wd-err">${esc(q.error.message)}</p>`
    : items.length ? `<ul class="esp-pn-list">${items.map((e) => `<li data-key="pn-${esc(e.id)}"><div class="prose">${mdEntry(ctx, e, e.body || e.title)}</div>
        <div class="row between"><small class="muted">${esc(ctx.fmtRel(e.updatedAt))}</small><span class="row nowrap">${visChip(ctx, e)}
        <button type="button" class="iconbtn sm" data-a="esp-pn-del" data-id="${esc(e.id)}" aria-label="${th('espace.note.trash')}" title="${th('espace.note.trash')}">${icon('trash')}</button></span></div></li>`).join('')}</ul>`
      : `<p class="muted small">${th('espace.pn.empty')}</p>`;
  return `<section class="esp-pn priv" data-key="esp-pn-${esc(entryId)}" aria-labelledby="pn-h-${esc(entryId)}">
    <h2 id="pn-h-${esc(entryId)}">${icon('lock')}<span>${esc(title)}</span>${items.length ? ` <span class="pill">${items.length}</span>` : ''}</h2>
    ${list}
    <form class="esp-qadd" data-esp-form="pn-add" data-parent="${esc(entryId)}" data-key="pn-form">
      <label class="sr" for="pn-in-${esc(entryId)}">${th('espace.pn.add')}</label>
      <input id="pn-in-${esc(entryId)}" name="body" type="text" maxlength="4000" placeholder="${th('espace.pn.placeholder')}" autocomplete="off" data-keep="1" enterkeyhint="send">
      <button type="submit" class="btn primary sm">${icon('lock')}<span>${th('espace.pn.addShort')}</span></button>
    </form></section>`;
}

// ------------------------------------------------------------ barre de commande
/** Points d'accroche remplis par _espace-flows.js (montée de niveau, repos guidés). */
export const hooks = {};
const NAV_TO = { status: 'fiche', sheet: 'fiche', inventory: 'sac', collection: 'collections', journal: 'carnet', history: 'fiche' };
const NAV_OTHER = { rules: ['regles', 'srd', 'compendium'], map: ['carte', 'map'], dice: ['des', 'dashboard'] };

/** Aperçu courant de chaque barre de commande (survit aux nouveaux rendus). */
const PREVIEW = new Map();
/** HTML de la barre de commande (formulaire autonome : Entrée valide) et de son aperçu. */
export function commandBar(ctx, { id = 'cmd', hint = true } = {}) {
  if (!writable(ctx)) return '';
  const prev = PREVIEW.get(id) || null;
  return `<form class="esp-cmd" data-esp-form="cmd" data-cmd-id="${esc(id)}" data-key="esp-cmd-${esc(id)}" role="search" aria-label="${th('espace.cmd.label')}">
    <span class="esp-cmd-i" aria-hidden="true">${icon('terminal')}</span>
    <label class="sr" for="esp-cmd-${esc(id)}">${th('espace.cmd.label')}</label>
    <input id="esp-cmd-${esc(id)}" name="q" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" data-keep="1" placeholder="${th('espace.cmd.placeholder')}" aria-describedby="esp-cmd-p-${esc(id)} esp-cmd-h-${esc(id)}">
    <button type="submit" class="btn primary sm">${th('espace.cmd.go')}</button>
    <button type="button" class="iconbtn sm" data-a="esp-cmd-help" aria-label="${th('espace.cmd.help')}" title="${th('espace.cmd.help')}">${icon('question')}</button>
  </form><p class="esp-cmd-prev${prev?.warn ? ' warn' : ''}" id="esp-cmd-p-${esc(id)}" data-key="esp-cmd-p-${esc(id)}" aria-live="polite">${esc(prev?.text || '')}</p>${hint ? `<p class="hint esp-cmd-hint" id="esp-cmd-h-${esc(id)}" data-key="esp-cmd-h-${esc(id)}">${th('espace.cmd.hint')}</p>` : `<span class="sr" id="esp-cmd-h-${esc(id)}">${th('espace.cmd.hint')}</span>`}`;
}

/** Actions dont le résultat dépend d'un jet de dés : l'aperçu les nomme sans les simuler. */
const RANDOM_ACTIONS = new Set(['drinkPotion', 'spendHitDice', 'shortRest', 'longRest', 'deathSave', 'levelUp']);
/** 3.0 (UX6) : actions qui s'annulent mais ne se rejouent pas d'un « Rétablir » (création guidée, dons, échanges). */
const NO_REDO = new Set(['levelUp', 'revive', 'chronicle', 'feature']);
/** Mot « avantage » / « désavantage » d'un jet (terme de jeu). */
const advWord = (args) => (args?.adv ? termText('Advantage', 'Avantage') : args?.dis ? termText('Disadvantage', 'Désavantage') : '');
/**
 * Ce que la commande va faire, avant Entrée : { text, warn } ou null. Les actions de fiche passent par le moteur
 * local (apply, { lang }) sur une copie : « → −7 PV · 23 → 16 ».
 */
export function commandPreview(ctx, text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const c = shownChar(ctx);
  const names = c ? [c.name, String(c.name).split(/[\s«»"]+/)[0]].filter(Boolean) : [];
  const r = parseCommand(raw, getLang(), { sheet: c?.sheet, names });
  if (!r) return null;
  const arrow = (s) => ({ text: `→ ${s}` });
  switch (r.c) {
    case 'undo': return arrow(canUndo() ? t('undo.label', { label: lastUndoLabel() }) : t('undo.none'));
    case 'help': return arrow(t('liens.cmd.prev.help'));
    case 'roll': { const w = advWord(r.args); return arrow(t('liens.cmd.prev.roll', { expr: r.args.expr }) + (w ? ` · ${w}` : '') + (r.args.crit ? ` · ${t('w.des.crit')}` : '')); }
    case 'note': return arrow(t('liens.cmd.prev.note', { text: noteTitle(r.args.text) }));
    case 'nav': {
      const to = NAV_TO[r.args.to] || (NAV_OTHER[r.args.to] || []).find((v) => views.has(v) && viewOn(v));
      const v = to ? views.get(to) : null;
      return arrow(v ? t('liens.cmd.prev.open', { name: t(v.navTitle || v.title) }) : t('liens.cmd.prev.nav'));
    }
    case 'collection': return r.args.side === 'right' ? { text: t('espace.cmd.rightShoe'), warn: true } : arrow(t('liens.cmd.prev.collection'));
    case 'ai': case 'aiTurn': return arrow(t('liens.cmd.prev.ai'));
    case 'potion': return c?.sheet ? arrow(actionLabel('drinkPotion', ctx.lang)) : { text: t('espace.cmd.noChar'), warn: true };
    case 'unknown': return { text: t('liens.cmd.prev.unknown'), warn: true };
    default: break;
  }
  if (r.c === 'concentration' && r.args.on !== false && !r.args.spell && !c?.sheet?.concentration) return arrow(t('liens.cmd.prev.concAsk'));
  if (!isAction(r.c)) return arrow(t('liens.cmd.prev.other'));
  if (!c?.sheet) return { text: t('espace.cmd.noChar'), warn: true };
  if (RANDOM_ACTIONS.has(r.c)) return arrow(actionLabel(r.c, ctx.lang));
  // J-32 : une réaction cochée (Deflect Attacks, Slow Fall) lance un dé : l'aperçu la nomme sans la simuler
  const react = r.c === 'damage' ? checkedReactions(ctx) : {};
  if (Object.keys(react).length) return arrow(`−${r.args.amount} ${t('w.perso.hp')} · ${[react.deflect ? termText('Deflect Attacks', 'Déviation d’assaut') : '', react.slowFall ? termText('Slow Fall', 'Chute ralentie') : ''].filter(Boolean).join(', ')}`);
  try {
    const res = applyRule(c.sheet, r.c, r.args, { lang: ctx.lang });
    const hp = new RegExp(`^${ctx.lang === 'en' ? 'HP' : 'PV'} `);
    const main = [res.q, String(res.d || '').replace(hp, '')].filter(Boolean).join(' · ');
    const extra = importantMsgs(res.msgs)[0] || '';
    return { text: `→ ${main.length > 160 ? main.slice(0, 159) + '…' : main}${extra ? ` — ${extra}` : ''}`, warn: !!extra };
  } catch (e) {
    if (e?.name === 'RuleError') return { text: e.message, warn: true };
    return null;
  }
}
/** Aide de la barre de commande (exemples dans la langue de l'interface). */
export function commandHelp(_ctx) {
  const rows = helpFor(getLang());
  openSheet({
    title: `${icon('terminal')} ${th('espace.cmd.helpTitle')}`, wide: true,
    body: `<p class="muted">${th('espace.cmd.helpIntro')}</p><dl class="esp-help">${rows.map(([ex, d]) => `<div><dt><kbd>${esc(ex)}</kbd></dt><dd>${esc(d)}</dd></div>`).join('')}
      <div><dt><kbd>${esc(t('espace.cmd.exShoe'))}</kbd></dt><dd>${th('espace.cmd.exShoeD')}</dd></div></dl>`,
  });
}

/** Exécute une saisie de la barre de commande. Renvoie vrai si quelque chose s'est passé. */
export async function runCommand(ctx, text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  const c = shownChar(ctx);
  const names = c ? [c.name, String(c.name).split(/[\s«»"]+/)[0]].filter(Boolean) : [];
  const r = parseCommand(raw, getLang(), { sheet: c?.sheet, names });
  if (!r) return false;
  const need = () => { if (!c?.sheet) { toast(t('espace.cmd.noChar'), { type: 'warn' }); return false; } return true; };
  switch (r.c) {
    case 'undo': await undoLast(); return true;
    case 'help': commandHelp(ctx); return true;
    case 'roll': {
      const res = await rollDice(ctx, r.args.expr, '', { adv: r.args.adv, dis: r.args.dis, characterId: c?.id, ...(/^\s*1d20\b/i.test(r.args.expr || '') && c?.sheet ? { kind: 'd20', sheet: c.sheet } : {}) });
      if (!res) return true; // dés physiques : saisie annulée
      const w = advWord(r.args);
      toast(`${res.expr}${w ? ` (${w})` : ''} → ${res.total}${res.crit ? ' · ' + t('w.des.crit') : res.fumble ? ' · ' + t('w.des.fumble') : ''} (${res.detail || ''})`, { type: res.crit ? 'ok' : res.fumble ? 'error' : '' });
      return true;
    }
    case 'concentration': {
      if (!need()) return true;
      // « concentration » seul : on demande le sort (sinon la fiche indiquerait « sort »)
      if (r.args.on === false || r.args.spell || c.sheet.concentration) break;
      const v = await ctx.form({ title: t('liens.cmd.concTitle'), fields: [{ id: 'spell', label: termText('Spell', 'Sort'), required: true, autofocus: true, maxlength: 80, placeholder: t('liens.cmd.concPh') }], ok: t('liens.cmd.concOk') });
      if (!v?.spell?.trim()) return false;
      return !!(await act(ctx, c, 'concentration', { on: true, spell: v.spell.trim() }));
    }
    case 'potion': return need() && !!(await act(ctx, c, 'drinkPotion', {}, { sound: 'ok' }));
    case 'note': return !!(await quickNote(ctx, r.args.text, { characterId: c?.id }));
    case 'nav': {
      const to = NAV_TO[r.args.to];
      if (to) { go(href({ cid: ctx.cid, view: to })); if (r.args.to === 'history' && hooks.history && c) setTimeout(() => hooks.history(app.ctx(), c), 80); return true; }
      const other = (NAV_OTHER[r.args.to] || []).find((v) => views.has(v) && viewOn(v));
      if (other) { go(href({ cid: ctx.cid, view: other === 'dashboard' ? '' : other })); return true; }
      toast(t('espace.cmd.noView'), { type: 'warn' });
      return true;
    }
    case 'collection': {
      if (r.args.side === 'right') { toast(t('espace.cmd.rightShoe'), { type: 'warn' }); play('error'); return true; }
      const col = await ensureShoeCollection(ctx);
      if (!col) return true;
      const kind = t('espace.cmd.kind.' + (['chaussette', 'sock'].includes(r.args.type) ? 'sock' : ['botte', 'boot'].includes(r.args.type) ? 'boot' : 'shoe'));
      const rest = String(r.args.text || '').replace(/^(de|d'|du|des|of|from)\s+/i, '');
      await addCollectionItem(ctx, col, { piece: rest ? `${kind} — ${rest}` : kind, proprietaire: /^(de|d'|du|of|from)\s/i.test(r.args.text || '') ? rest : '' });
      return true;
    }
    case 'levelUp': if (!need()) return true; if (hooks.levelUp) hooks.levelUp(ctx, c); else go(href({ cid: ctx.cid, view: 'fiche', id: c.id })); return true;
    case 'shortRest': if (!need()) return true; if (hooks.shortRest) { hooks.shortRest(ctx, c); return true; } break;
    case 'aiTurn': case 'ai':
      if (views.has('claude') && viewOn('claude')) { go(href({ cid: ctx.cid, view: 'claude' })); return true; }
      toast(t('espace.cmd.noAi'), { type: 'warn' });
      return true;
    case 'unknown': {
      // R23 (chantier J, _commande-ia.js) : avec l'IA dans l'appli, Claude propose une commande, appliquée après confirmation
      if (hooks.unknownCommand && await hooks.unknownCommand(ctx, raw, c)) return false;
      toast(t('espace.cmd.unknown', { text: raw }), { type: 'warn', action: { label: t('espace.cmd.asNote'), run: () => quickNote(app.ctx(), raw) } });
      return false;
    }
    default: break;
  }
  if (isAction(r.c)) {
    if (!need()) return true;
    // QA joueur J-32 : les réactions du moine cochées sur la fiche (Deflect Attacks, Slow Fall) valent aussi pour des
    // dégâts tapés dans la barre de commande, puis se décochent, comme avec le pavé de PV
    const react = r.c === 'damage' ? checkedReactions(ctx) : {};
    const res = await act(ctx, c, r.c, { ...r.args, ...react });
    if (res && Object.keys(react).length) ctx.set({ 'g1r:deflect': false, 'g1r:slowFall': false });
    return !!res;
  }
  toast(t('espace.cmd.unknown', { text: raw }), { type: 'warn' });
  return false;
}
/** Réactions cochées sur la fiche (état de la vue) : { deflect?, slowFall? }. */
function checkedReactions(ctx) {
  return { ...(ctx.ui?.['g1r:deflect'] ? { deflect: true } : {}), ...(ctx.ui?.['g1r:slowFall'] ? { slowFall: true } : {}) };
}

// ------------------------------------------------------------ formulaires autonomes (data-esp-form) et actions globales
const FORMS = {
  async cmd(f, ctx, v) {
    const input = f.querySelector('input[name="q"]');
    const id = f.dataset.cmdId || 'cmd';
    const inSheet = !!f.closest('dialog');
    const r = parseCommand(String(v.q || ''), getLang(), {});
    // commandes qui ouvrent un écran ou une feuille : la barre (Ctrl+K) se ferme d'abord
    if (inSheet && r && OPENS_UI.has(r.c)) closeCmdSheet();
    const ok = await runCommand(ctx, v.q);
    if (!ok) return;
    PREVIEW.delete(id);
    const p = document.getElementById(`esp-cmd-p-${id}`);
    if (p) { p.textContent = ''; p.classList.remove('warn'); }
    if (input) input.value = '';
    if (inSheet) closeCmdSheet();
    else if (input) input.focus();
  },
  async 'pn-add'(f, ctx, v) {
    const input = f.querySelector('input[name="body"]');
    const res = await quickNote(ctx, v.body, { parentId: f.dataset.parent, visibility: 'private' });
    if (res && input) { input.value = ''; input.focus(); }
  },
};
const OPENS_UI = new Set(['help', 'nav', 'levelUp', 'shortRest', 'ai', 'aiTurn', 'concentration']);
let cmdSheet = null;
function closeCmdSheet() { const s = cmdSheet; cmdSheet = null; s?.close(null); }

/** Ajoute des formulaires autonomes (utilisables dans n'importe quelle vue, même d'une autre équipe). */
export function registerEspForms(obj) { Object.assign(FORMS, obj); }

function runSafe(p) {
  Promise.resolve().then(p).catch((e) => { console.error(e); toast(e?.message ? t('app.actionError', { msg: e.message }) : t('app.renderError'), { type: 'error' }); });
}
const MY_VIEWS = new Set(ESPACE_VIEWS.map(([id]) => id));
if (typeof document !== 'undefined' && !globalThis.__espaceInstalled) {
  globalThis.__espaceInstalled = true;
  document.addEventListener('submit', (ev) => {
    const f = ev.target.closest?.('form[data-esp-form]');
    if (!f) return;
    ev.preventDefault();
    const fn = FORMS[f.dataset.espForm];
    if (fn) runSafe(() => fn(f, app.ctx(), Object.fromEntries(new FormData(f).entries()), ev));
  });
  // aperçu de la commande à la frappe (moteur local, sur une copie de la fiche)
  document.addEventListener('input', (ev) => {
    const input = ev.target;
    if (input?.name !== 'q' || !input.closest?.('form[data-esp-form="cmd"]')) return;
    const id = input.closest('form').dataset.cmdId || 'cmd';
    let pv = null;
    try { pv = commandPreview(app.ctx(), input.value); } catch (e) { pv = null; }
    if (pv) PREVIEW.set(id, pv); else PREVIEW.delete(id);
    const p = document.getElementById(`esp-cmd-p-${id}`);
    if (p) { p.textContent = pv?.text || ''; p.classList.toggle('warn', !!pv?.warn); }
  });
  // « / » : place le curseur dans la barre de commande (écrans de mon espace)
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    const r = route();
    if (r.name !== 'campaign' || !MY_VIEWS.has(r.view)) return;
    const input = document.querySelector('.esp-cmd input[name="q"]');
    if (input) { ev.preventDefault(); input.focus(); }
  });
}

registerGlobalActions({
  // propositions du moteur (carte offersHtml) : « Oui » applique, « Non merci » écarte
  'g1-offer-ok': (el, ctx) => acceptOffer(ctx, el.dataset.char, el.dataset.id),
  'g1-offer-no': (el) => dismissOffer(el.dataset.char, el.dataset.id),
  // barre de commande accessible partout (bouton de l'en-tête) : -7 gobelin, +12 po, repos long… 3.0 (UX1) : c'est la
  // palette de commandes (core/palette.js), qui réunit cette barre, la recherche, la navigation et les dés
  'cmd-open': (_el, ctx) => { if (ctx?.cid) openPalette(ctx); },
  'esp-vis': async (el, ctx) => { const e = await entryById(ctx, el.dataset.id); if (e) await openVisibility(ctx, e); },
  'esp-pn-del': async (el, ctx) => {
    const id = el.dataset.id;
    await api.del(ctx.path(`/entries/${id}`), { label: 'note' });
    refreshEntries(ctx);
    // 3.0 (UX6) : pile commune, rétablissable
    pushUndo(t('espace.note.trashUndo'), async () => { await api.post(ctx.path(`/entries/${id}/restore`), {}, { queue: false }); refreshEntries(ctx); },
      { redo: async () => { await api.del(ctx.path(`/entries/${id}`), { queue: false }); refreshEntries(ctx); } });
    toast(t('espace.note.trashed'));
  },
  'esp-cmd-help': (el, ctx) => commandHelp(ctx),
  'esp-counter': async (el, ctx) => { const e = await entryById(ctx, el.dataset.id); if (e) counterStep(ctx, e, Number(el.dataset.d) || 1); },
  'esp-retry': (el, ctx) => { if (el.dataset.path) store.invalidate(el.dataset.path); else refreshEntries(ctx); },
  /** Ouvre la photo de la fiche papier du personnage (data-id) ou du personnage actif. */
  'esp-paper': (el, ctx) => {
    const c = el.dataset.id ? charOf(ctx, el.dataset.id) : shownChar(ctx);
    if (c?.sheet?.paperPhoto) photoViewer(ctx, assetUrl(ctx, c.sheet.paperPhoto), t('espace.paper.title', { name: c.name }));
    else if (c && hooks.paper) hooks.paper(ctx, c);
  },
});

export { term, getLang };
