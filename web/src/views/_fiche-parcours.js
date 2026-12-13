/* 4.0 (poids-2) : parcours en feuilles de la fiche chargés au geste, comme la montée de niveau guidée (_perso-acces.js).
   _g1-flows.js (objets, bonus, réserves, aptitudes, détail des calculs) et _espace-flows.js (nouveau personnage, PV,
   repos, états, argent, réglages, historique, feuille papier, portrait, retouches) sont des morceaux à part, mis en
   cache hors ligne par le service worker comme les écrans à la demande ; ce pont, dans le noyau, garde leurs actions
   globales, leurs points d'accroche et des fonctions de même nom qui les chargent puis les appellent. Le morceau part
   dès que le doigt se pose sur un bouton qui y mène. Échec (hors ligne sans copie, nouvelle version installée) : un
   message clair, rien d'autre ne change. Les gestes sans feuille (réserve ±, charge d'un objet, « Ouvrir le sac »,
   armure liée, personnage actif, frise, objet inconnu) restent ici. */
import { t, chargerAuGeste } from '../core/i18n.js';
import { toast } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { app } from '../core/app.js';
import { href, go } from '../core/router.js';
import { registerGlobalActions } from '../core/actions.js';
import { act, charsKey, hooks } from './_espace.js';
import { charOfEl } from './_fiche-rendus.js';

// 4.0 (poids-3) : chaque morceau arrive avec ses textes (zone « au geste », core/i18n.js chargerAuGeste)
const objets = () => chargerAuGeste('views/_g1-flows.js', () => import('./_g1-flows.js'));
const espace = () => chargerAuGeste('views/_espace-flows.js', () => import('./_espace-flows.js'));
const frise = () => chargerAuGeste('views/_fiche-frise.js', () => import('./_fiche-frise.js'));
const inconnus = () => chargerAuGeste('views/_objets-inconnus.js', () => import('./_objets-inconnus.js'));

/** Charge un morceau de parcours ; en cas d'échec, le dit (hors ligne ou non) et rend null. */
async function part(loader) {
  try { return await loader(); } catch (e) {
    console.error(e);
    toast(t(typeof navigator !== 'undefined' && navigator.onLine === false ? 'app.lazy.partOffline' : 'app.lazy.partFail'), { type: 'error' });
    return null;
  }
}
/** Fonction d'un parcours : charge son morceau puis l'appelle (promesse de son résultat, ou undefined en cas d'échec). */
const parcours = (loader, nom) => async (...args) => (await part(loader))?.[nom](...args);

// ------------------------------------------------------------ parcours appelés par la fiche, le sac, Mon espace, l'accueil, les modules
export const itemEditor = parcours(objets, 'itemEditor');
export const newCharacterWizard = parcours(espace, 'newCharacterWizard');
export const hpFlow = parcours(espace, 'hpFlow');
export const shortRestFlow = parcours(espace, 'shortRestFlow');
export const longRestFlow = parcours(espace, 'longRestFlow');
export const levelUpFlow = parcours(espace, 'levelUpFlow');
export const historyFlow = parcours(espace, 'historyFlow');
export const settingsFlow = parcours(espace, 'settingsFlow');
export const paperFlow = parcours(espace, 'paperFlow');
export const portraitFlow = parcours(espace, 'portraitFlow');
export const editSheetFlow = parcours(espace, 'editSheetFlow');
export const conditionsFlow = parcours(espace, 'conditionsFlow');
export const resourceAddFlow = parcours(espace, 'resourceAddFlow');
export const moneyFlow = parcours(espace, 'moneyFlow');

// ------------------------------------------------------------ branchements
hooks.levelUp = levelUpFlow;
hooks.shortRest = shortRestFlow;
hooks.history = historyFlow;
hooks.paper = paperFlow;

/** Actions globales tenues par chaque morceau (ACTIONS) : vérifiées par test/web/poids-2.test.js. */
export const ACTIONS_OBJETS = ['item-take', 'g1-take-pick', 'g1-item-new', 'g1-item-open', 'g1-item-edit', 'g1-item-equip', 'g1-bonus-add', 'g1-bonus-edit',
  'g1-bonus-convert', 'g1-explain', 'g1-stock-add', 'g1-stock-edit', 'g1-feat'];
export const ACTIONS_ESPACE = ['esp-new-char', 'esp-hp'];
const relais = (loader, noms) => Object.fromEntries(noms.map((k) => [k, async (el, ctx, ev) => (await part(loader))?.ACTIONS[k](el, ctx, ev)]));

registerGlobalActions({
  ...relais(objets, ACTIONS_OBJETS),
  ...relais(espace, ACTIONS_ESPACE),
  // gestes sans feuille
  'g1-stock': (el, ctx) => act(ctx, charOfEl(ctx, el), 'stock', { id: el.dataset.id, delta: Number(el.dataset.d) || 1 }),
  'g1-item-charge': (el, ctx) => act(ctx, charOfEl(ctx, el), 'itemCharges', { id: el.dataset.id, op: el.dataset.op || 'use', n: 1 }),
  'g1-open-bag': (el, ctx) => { const c = charOfEl(ctx, el); go(href({ cid: ctx.cid, view: 'sac', id: c?.id })); },
  // J-15 : l'armure de l'ancienne fiche devient un objet du sac équipé (un geste, annulable)
  'q1-armor-link': (el, ctx) => act(ctx, charOfEl(ctx, el), 'armorLink', {}),
  'esp-noop': () => {},
  // 3.1 (lot 5, journal-fiche) : frise de la fiche (JO5) et identification d'un objet inconnu (JO11), à la demande.
  // <button data-a="jf-frise" data-id="<personnage>"> ; <button data-a="jf-identify" data-char="<personnage>" data-item="<objet du sac>">
  'jf-frise': async (el, ctx) => { const c = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === el.dataset.id); if (c) (await frise()).openFrise(ctx, c); },
  'jf-identify': async (el, ctx) => {
    const c = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === el.dataset.char);
    const it = (c?.sheet?.inventory || []).find((x) => x.id === el.dataset.item);
    if (c && it) (await inconnus()).identifierFlow(ctx, c, it);
  },
  'esp-set-active': (el, ctx) => { ctx.setCampaignPrefs({ activeCharacter: el.value || el.dataset.id }); toast(t('espace.char.activeNow', { name: (store.get(charsKey(ctx))?.items || []).find((x) => x.id === (el.value || el.dataset.id))?.name || '' })); },
});

// 3.1 (JO11) : un objet inconnu reçu sur son personnage : un message au joueur, avec « Identifier » (la feuille dit aussi
// quand seul le MJ peut le révéler). Le MJ, qui reçoit le même avis, n'a pas de message (c'est lui qui l'a donné).
api.events.on((evt) => {
  if (!evt || evt.kind !== 'unknown' || evt.action !== 'given') return;
  const ctx = app.ctx();
  if (!ctx?.cid || evt.cid !== ctx.cid) return;
  const mien = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === evt.characterId && x.access === 'owner');
  if (!mien) return;
  toast(t('jf.i.received', { name: mien.name }), { type: 'ok', ms: 12000, action: { label: t('jf.i.ok'), run: async () => {
    const c = await api.get(ctx.path(`/characters/${evt.characterId}`));
    const it = (c?.sheet?.inventory || []).find((x) => x.id === evt.itemId);
    if (it) (await inconnus()).identifierFlow(ctx, c, it);
  } } });
});

// boutons qui mènent aux parcours (fiche, sac, Mon espace, modules, accueil) : le morceau part dès que le doigt s'y pose
const VERS_OBJETS = new Set([...ACTIONS_OBJETS, 'sac-edit']);
const VERS_ESPACE = new Set([...ACTIONS_ESPACE, 'f-conds', 'f-res-add', 'f-short', 'f-long', 'f-lvl', 'f-history', 'f-settings', 'f-paper', 'f-paper-view',
  'f-portrait', 'f-edit', 'ew-conds', 'ew-hp', 'ew-short', 'ew-long', 'ew-money', 'sac-money', 'moi-new', 'ou-wel-full', 'hud-conds']);
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (ev) => {
    const a = ev.target.closest?.('[data-a]')?.dataset.a;
    if (VERS_OBJETS.has(a)) objets().catch(() => {});
    else if (VERS_ESPACE.has(a)) espace().catch(() => {});
  }, { passive: true, capture: true });
}
