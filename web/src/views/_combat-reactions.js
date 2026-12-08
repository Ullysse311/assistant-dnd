/* Réactions proposées hors tour (3.0, lot 4, JO3 ; chantier combat-direct) : bandeau du joueur, sous l'en-tête, partout.
   - « Gobelin te touche (Cimeterre) : 7 dégâts » : le coup attend son geste (rien n'est écrit sur la fiche sans lui) ;
     « Subir 7 dégâts » l'applique sur la fiche (résistances, PV temporaires, concentration) ; annulable.
   - Avec la réaction que la fiche permet (Bouclier si +5 CA fait rater, Esquive instinctive, Déviation), un délai discret
     (barre qui se vide) : la proposition disparaît d'elle-même ; le coup reste à subir.
   - « Mage lance Boule de feu : Contresort ? », « Gobelin quitte ta portée : attaque d'opportunité ? » : même délai.
   Le serveur décide de tout (occasions, réactions possibles, dés) ; un joueur ne reçoit que SES coups et propositions. */
import { esc } from '../core/util.js';
import { t, th, termText } from '../core/i18n.js';
import { toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { play } from '../core/sound.js';
import { DAMAGE_TYPES } from '../../../shared/i18n-terms.js';
import { directOp, flottant } from './_combat-direct.js';

const combatKey = (ctx) => ctx.path('/combat');
const typeText = (id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? termText(d.en, d.fr) : ''; };
/** « 5 Slashing (tranchant) + 2 Poison » : les parties d'un coup. */
export const partsText = (parts) => (parts || []).map((p) => `${p.n}${p.type ? ` ${typeText(p.type)}` : ''}`).join(' + ');

// délai d'une proposition : échéance locale posée à la première lecture (le serveur donne ce qui reste, en ms)
const deadlines = new Map();
const timers = new Set();
const deadline = (o) => { if (!deadlines.has(o.id)) { deadlines.set(o.id, Date.now() + Math.max(0, Number(o.ms) || 0)); play('tap'); } return deadlines.get(o.id); };
function refreshAt(ctx, id, at) {
  if (timers.has(id) || typeof setTimeout !== 'function') return;
  timers.add(id);
  setTimeout(() => { timers.delete(id); ctx.render?.(); }, Math.max(200, at - Date.now() + 150));
}

/** Libellé d'une réaction proposée : nom du SRD (anglais, puis français) et ce qu'elle change. */
export function optionLabel(o, opt) {
  const name = termText(opt.en, opt.fr);
  if (opt.id === 'shield') return th('cd.opt.shield', { name, ac: opt.gain ?? '' });
  if (opt.id === 'uncanny-dodge') return th('cd.opt.half', { name, n: Math.floor((o.n || 0) / 2) });
  if (opt.id === 'deflect' || opt.id === 'deflect-missiles') return th('cd.opt.deflect', { name });
  if (opt.id === 'counterspell') return th('cd.opt.counter', { name });
  return esc(name);
}
const timerHtml = (left, total = 30000) => `<span class="cd-timer" role="timer" aria-label="${th('cd.offer.left', { n: Math.max(1, Math.round(left / 1000)) })}"><i style="animation-duration:${Math.max(0, Math.round(left))}ms;width:${Math.max(0, Math.min(100, Math.round((100 * left) / total)))}%"></i></span>`;

function hitBar(h, o, left) {
  const id = esc(h.id);
  const from = h.from || t('cd.someone');
  const sub = [h.ca != null ? th('cd.hit.vs', { total: h.total, ac: h.ca }) : th('cd.hit.total', { total: h.total }), h.crit ? th('cd.hit.crit') : '', esc(partsText(h.parts))].filter(Boolean).join(' · ');
  const opts = o ? o.options.map((opt) => `<button type="button" class="btn tb-btn tb-main cd-react" data-a="cd-react" data-offer="${esc(o.id)}" data-option="${esc(opt.id)}" data-hit="${id}" data-char="${esc(h.characterId)}">${icon('shield')}<span>${optionLabel(o, opt)}</span></button>`).join('') : '';
  return `<section class="tb-turn cd-bar cd-hit" data-key="cd-hit-${id}" aria-labelledby="cd-hit-${id}-t"${o ? ' role="alert"' : ''}>
    <div class="tb-txt">${icon('sword')}<b id="cd-hit-${id}-t">${th('cd.hit.title', { from, what: h.what, name: h.name, n: h.n })}</b><span>${sub}</span>${o ? timerHtml(left) : ''}</div>
    <div class="tb-acts">${opts}${o ? `<button type="button" class="btn tb-btn" data-a="cd-decline" data-offer="${esc(o.id)}">${th('cd.offer.no')}</button>` : ''}
      <button type="button" class="btn tb-btn${o ? '' : ' tb-main'} cd-take" data-a="cd-take" data-hit="${id}" data-char="${esc(h.characterId)}" data-n="${esc(h.n)}" data-what="${esc(h.what)}">${icon('heart')}<span>${th('cd.hit.take', { n: h.n })}</span></button></div></section>`;
}
function offerBar(o, left) {
  const id = esc(o.id);
  const title = o.kind === 'sort' ? th('cd.offer.cast', { from: o.from || t('cd.someone'), spell: o.what, level: o.level ?? '' }) : th('cd.offer.leave', { from: o.from || t('cd.someone'), name: o.name });
  return `<section class="tb-turn cd-bar cd-offer" data-key="cd-offer-${id}" aria-labelledby="cd-offer-${id}-t" role="alert">
    <div class="tb-txt">${icon(o.kind === 'sort' ? 'bolt' : 'target')}<b id="cd-offer-${id}-t">${title}</b><span>${th(o.kind === 'sort' ? 'cd.offer.castSub' : 'cd.offer.leaveSub')}</span>${timerHtml(left)}</div>
    <div class="tb-acts">${o.options.map((opt) => `<button type="button" class="btn tb-btn tb-main cd-react" data-a="cd-react" data-offer="${id}" data-option="${esc(opt.id)}" data-char="${esc(o.characterId)}">${icon(o.kind === 'sort' ? 'bolt' : 'sword')}<span>${optionLabel(o, opt)}</span></button>`).join('')}
      <button type="button" class="btn tb-btn" data-a="cd-decline" data-offer="${id}">${th('cd.offer.no')}</button></div></section>`;
}

/** Bandeau des coups reçus et des propositions de réaction (joueurs, et MJ pour ses propres personnages). */
export function reactionBanner(ctx) {
  if (ctx.role === 'guest' || ctx.display) return '';
  const combat = ctx.use(combatKey(ctx)).data?.current;
  if (!combat) return '';
  const now = Date.now();
  const offers = (combat.offers || []).filter((o) => deadline(o) > now);
  for (const o of offers) refreshAt(ctx, o.id, deadlines.get(o.id));
  const out = [];
  for (const h of (combat.hits || []).filter((x) => x.mine).slice(-3)) {
    const o = offers.find((x) => x.hit === h.id);
    out.push(hitBar(h, o, o ? deadlines.get(o.id) - now : 0));
  }
  for (const o of offers.filter((x) => !x.hit).slice(-2)) out.push(offerBar(o, deadlines.get(o.id) - now));
  return out.join('');
}

// ------------------------------------------------------------ actions (globales : bandeau de la coquille)
const busy = async (el, fn) => { el.disabled = true; try { await fn(); } finally { el.disabled = false; } };
const refreshChar = (ctx, id) => { if (!id) return; ctx.store.invalidate(ctx.path(`/characters/${id}`)); ctx.store.invalidate(ctx.path('/characters'), { exact: true }); };
/** Annule sur la fiche (dernière modification du joueur) puis remet le coup « à subir » dans le combat. */
async function undoOnSheet(ctx, charId, hitId) {
  await ctx.api.post(ctx.path(`/characters/${charId}/undo`), {}, { queue: false });
  if (hitId) await directOp(ctx, 'hitBack', { hit: hitId });
  refreshChar(ctx, charId);
}
registerGlobalActions({
  'cd-take': (el, ctx) => busy(el, async () => {
    const d = el.dataset;
    await directOp(ctx, 'hitTake', { hit: d.hit });
    refreshChar(ctx, d.char);
    flottant({ cible: document.querySelector('.tb-hpn') || null, valeur: -Number(d.n || 0), type: 'degats' });
    play('tap');
    toast(t('cd.hit.taken', { n: d.n, what: d.what || '' }), { type: 'ok' });
    ctx.pushUndo?.(t('cd.undo.take', { what: d.what || '' }), () => undoOnSheet(ctx, d.char, d.hit), { redo: () => directOp(ctx, 'hitTake', { hit: d.hit }).then(() => refreshChar(ctx, d.char)) });
  }),
  'cd-react': (el, ctx) => busy(el, async () => {
    const d = el.dataset;
    const res = await directOp(ctx, 'react', { offer: d.offer, choice: 'accept', option: d.option });
    refreshChar(ctx, d.char);
    play('ok');
    const line = (res?.log || []).filter((l) => l.code === 'react' || l.code === 'countered').at(-1);
    toast(d.option === 'opportunity' ? t('cd.opp.go') : line?.q || t('cd.offer.done'), { type: 'ok', ms: 7000 });
    ctx.pushUndo?.(t('cd.undo.react'), () => undoOnSheet(ctx, d.char, d.hit || null));
  }),
  'cd-decline': (el, ctx) => busy(el, async () => { await directOp(ctx, 'react', { offer: el.dataset.offer, choice: 'decline' }); }),
});
