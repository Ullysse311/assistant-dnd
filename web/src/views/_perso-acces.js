/* Accès à la montée de niveau et à la création guidée depuis la fiche (2.7, chantier T2).
   La carte XP de la fiche reste dans le premier paquet ; les parcours eux-mêmes (_perso-niveau.js, _perso-creation.js,
   plus de 100 Ko) sont chargés au premier geste qui les ouvre (import() : morceau à part, mis en cache hors ligne par
   le service worker comme les écrans chargés à la demande). Le morceau part dès que le doigt se pose sur un bouton qui
   y mène. Échec (hors ligne sans copie, nouvelle version installée) : un message clair, rien d'autre ne change. */
import { t, th, chargerAuGeste } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/dom.js';
import { store } from '../core/store.js';
import { registerGlobalActions } from '../core/actions.js';
import { charsKey, hooks } from './_espace.js';
import { progressionMode, xpView, pendingFeats } from './_perso-logic.js';
import { isClassic } from '../../../shared/rulesets.js';
import { currentRuleset } from '../core/ruleset.js';

// 4.0 (poids-3) : chaque parcours arrive avec ses textes (zone « au geste », core/i18n.js chargerAuGeste)
const niveau = () => chargerAuGeste('views/_perso-niveau.js', () => import('./_perso-niveau.js'));
const creation = () => chargerAuGeste('views/_perso-creation.js', () => import('./_perso-creation.js'));
// 2.10 (T4) : fiches des versions de règles de 2014 (SRD 5.1, A5E, BFRD) : création et montée de niveau à part
const classique = () => chargerAuGeste('views/_perso-classique.js', () => import('./_perso-classique.js'));
const classicCampaign = (ctx) => isClassic(ctx?.campaign?.settings?.ruleset);

/** Charge un parcours ; en cas d'échec, le dit (hors ligne ou non) et rend null. */
async function part(loader) {
  try { return await loader(); } catch (e) {
    console.error(e);
    toast(t(typeof navigator !== 'undefined' && navigator.onLine === false ? 'app.lazy.partOffline' : 'app.lazy.partFail'), { type: 'error' });
    return null;
  }
}

const charOf = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || null;
/** Ouvre un parcours de _perso-niveau.js pour le personnage du bouton. */
const open = (fn, extra = () => []) => async (el, ctx) => {
  const c = charOf(ctx, el.dataset.id);
  if (!c) return null;
  if (fn === 'guidedLevelUp') return hooks.guidedLevelUp(ctx, c);
  const m = await part(niveau);
  return m ? m[fn](ctx, c, ...extra(c)) : null;
};

// branchements utilisés par _espace-flows.js (« Monter de niveau », « Nouveau personnage » → création guidée)
// fiche classique (instantané sheet.rules) ou campagne en version classique : parcours de _perso-classique.js
hooks.guidedLevelUp = async (ctx, c) => (c?.sheet?.rules ? (await part(classique))?.classicLevelUp(ctx, c) : (await part(niveau))?.guidedLevelUp(ctx, c));
hooks.guidedCreation = async (ctx, o) => (classicCampaign(ctx) ? (await part(classique))?.classicCreation(ctx, o) : (await part(creation))?.guidedCreation(ctx, o));
registerGlobalActions({
  'g2-lvl-open': open('guidedLevelUp'),
  'g2-xp-log': open('xpLogFlow'),
  'g2-feat': open('featTakeFlow'),
  'g2-prog': open('progressionFlow', (c) => [c.sheet?.classes?.[0]?.id]),
});
// boutons qui mènent aux parcours (fiche, Sorts, Mon espace, accueil d'un nouveau joueur)
const LEVEL_UP = new Set(['g2-lvl-open', 'g2-feat', 'g2-xp-log', 'g2-prog', 'f-lvl', 'g2-lvl']);
const CREATE = new Set(['esp-new-char', 'moi-new', 'ou-wel-full']);
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (ev) => {
    const a = ev.target.closest?.('[data-a]')?.dataset.a;
    // campagne en version classique : le morceau des fiches de 2014 part aussi (une ancienne fiche 2024 garde le sien)
    const classic = isClassic(currentRuleset());
    if (LEVEL_UP.has(a)) { niveau().catch(() => {}); if (classic) classique().catch(() => {}); } else if (CREATE.has(a)) (classic ? classique : creation)().catch(() => {});
  }, { passive: true, capture: true });
}

// ------------------------------------------------------------ XP côté joueur
/** Carte XP de la fiche : total, barre vers le prochain seuil, montée disponible ; en jalons, une phrase sans barre. */
export function xpCardHtml(ctx, c, d) {
  if (!c?.sheet || !(c.sheet.classes || []).length) return '';
  const mode = progressionMode(ctx.campaign);
  const x = xpView(d, mode);
  const own = c.access === 'owner' && ctx.role !== 'guest';
  const log = (c.sheet.xpLog || []).length;
  const pend = pendingFeats(c.sheet);
  const bar = mode === 'xp' && !x.max ? `<div class="bar g2-xpbar" role="meter" aria-label="${th('g2.xp.bar', { n: d.level + 1 })}" aria-valuemin="${x.from}" aria-valuemax="${x.next}" aria-valuenow="${Math.min(x.total, x.next)}" aria-valuetext="${th('g2.xp.of', { n: ctx.fmtNum(x.total), next: ctx.fmtNum(x.next) })}"><i style="width:${x.pct}%"></i></div>` : '';
  const line = mode === 'milestones' ? th('g2.xp.milestones') : x.max ? th('g2.xp.max', { n: ctx.fmtNum(x.total) })
    : x.available ? th('g2.xp.ready', { n: ctx.fmtNum(x.total), lv: d.level + 1 }) : th('g2.xp.toNext', { n: ctx.fmtNum(x.total), next: ctx.fmtNum(x.next), left: ctx.fmtNum(x.toNext), lv: d.level + 1 });
  return `<section class="card esp-card g2-xp${x.available ? ' ready' : ''}" data-key="g2-xp" aria-labelledby="g2-xp-h">
    <div class="card-h"><h2 id="g2-xp-h">${icon('star')}${th(mode === 'milestones' ? 'g2.xp.titleMilestones' : 'g2.xp.title')}</h2><span class="pill">${th('g2.xp.level', { n: d.level })}</span></div>
    <p class="g2-xpline${x.available ? ' ok' : ''}">${line}</p>${bar}
    <div class="row g2-xpacts">${own && x.available ? `<button type="button" class="btn primary" data-a="g2-lvl-open" data-id="${esc(c.id)}">${icon('levelup')}<span>${th('g2.xp.levelUp', { n: d.level + 1 })}</span></button>` : ''}
      ${own && pend ? `<button type="button" class="btn sm" data-a="g2-feat" data-id="${esc(c.id)}">${icon('star')}<span>${th('g2.feat.pending', { n: pend })}</span></button>` : ''}
      <button type="button" class="btn ghost sm" data-a="g2-xp-log" data-id="${esc(c.id)}">${icon('clock')}<span>${th('g2.xp.log', { n: log })}</span></button>
      <button type="button" class="btn ghost sm" data-a="g2-prog" data-id="${esc(c.id)}">${icon('scroll')}<span>${th('g2.prog.open')}</span></button></div></section>`;
}
