/* Combat des monstres complet (2.3, lot « Soirée de jeu », M2) : suivi d'une créature pour son meneur, sous sa ligne
   dans l'ordre d'initiative. Actions légendaires (une puce par action du bloc de stats, avec son coût), résistances
   légendaires, Recharge (prête ou non ; relancée par le serveur au début du tour de la créature), usages par jour,
   concentration (sauvegarde lancée par le serveur quand la créature subit des dégâts), repaire, nouveau jour.
   Tout passe par l'opération « monster » du combat (services/combat.js), réservée au meneur de la créature. */
import * as S from './_soiree.js';
import { legendaryCost, baseName } from '../../../shared/monsteruses.js';
import { nomCapacite } from '../../../shared/srd-fr.js';
import { zoneDataAttrs } from './_combat-zone.js';
import { useRefData } from './_outils.js';

/** Texte d'une action du bloc de stats d'après son nom (sans « (Recharge 5–6) »). */
const actText = (rec, name) => { for (const k of ['ac_', 'ba', 'la', 're', 'tr']) for (const p of (Array.isArray(rec?.[k]) ? rec[k] : [])) if (Array.isArray(p) && baseName(p[0]) === name) return String(p[1] || ''); return ''; };
/** Nom affiché d'une capacité (nom de base anglais) : 4.0, nom officiel français pour un meneur en français. */
const nomAff = (ctx, rec, name) => {
  for (const k of ['ac_', 'ba', 'la', 're', 'tr']) for (const p of (Array.isArray(rec?.[k]) ? rec[k] : [])) if (Array.isArray(p) && baseName(p[0]) === name) return baseName(nomCapacite(ctx.lang, rec, k, p[0])) || name;
  return name;
};
const pips = (left, max) => `${'●'.repeat(Math.max(0, left))}${'○'.repeat(Math.max(0, max - left))}`;
const useLabel = (ctx, name) => { const m = /^slot:(\d)$/.exec(String(name || '')); return m ? ctx.t('mon.slot', { n: m[1] }) : String(name || ''); };
/** 4.0 (srd-francais) : sorts de la référence par nom anglais → nom officiel français (index de la campagne). */
const sortsFr = new WeakMap();
/** Nom d'un sort pour un MJ en français (« Fireball » → « Boule de feu ») ; le moteur garde le nom anglais. */
const nomSort = (ctx, name) => {
  if (ctx.lang === 'en' || !name) return name;
  const rows = useRefData(ctx, 'srd-index.json').data;
  if (!Array.isArray(rows)) return name;
  if (!sortsFr.has(rows)) sortsFr.set(rows, new Map(rows.filter((r) => Array.isArray(r) && r[0] === 'sort' && r[3]).map((r) => [r[2], r[3]])));
  return sortsFr.get(rows).get(name) || name;
};
/** Nom affiché d'une utilisation limitée : capacité du bloc (en français si rangée), sinon sort de la référence. */
const nomUse = (ctx, rec, name) => { const n = nomAff(ctx, rec, name); return n === name ? nomSort(ctx, name) : n; };

/** Suivi d'une créature (ligne de l'ordre d'initiative, meneur seulement) ; rec : bloc de stats si chargé. */
export function monHtml(ctx, c, rec) {
  const m = c.mon;
  if (!m) return '';
  const { esc, th, icon } = ctx;
  const id = esc(c.id);
  const parts = [];
  if (m.concAsk) {
    parts.push(`<div class="so-mon-ask" role="alert" data-key="mon-ask-${id}">${icon('bolt')}<span class="grow">${th('mon.concAsk', { roll: m.concAsk.roll, dc: m.concAsk.dc, left: m.lr?.left ?? 0 })}</span>
      <button type="button" class="btn sm primary" data-a="cb-mon" data-id="${id}" data-act="concAsk" data-uselr="1">${th('mon.useLr')}</button><button type="button" class="btn sm" data-a="cb-mon" data-id="${id}" data-act="concAsk" data-uselr="0">${th('mon.breakConc')}</button></div>`);
  }
  if (m.la) {
    const acts = (Array.isArray(rec?.la) ? rec.la : []).map((p) => String(p?.[0] || '')).filter((n) => n && !/^legendary action uses/i.test(n));
    const chips = acts.length
      ? acts.map((n) => { const cost = legendaryCost(n); const nm = baseName(nomCapacite(ctx.lang, rec, 'la', n)) || n; return `<button type="button" class="chip esp-sm" data-a="cb-mon" data-id="${id}" data-act="la" data-what="${esc(n)}"${m.la.left < cost ? ' disabled' : ''} aria-label="${th('mon.laUse', { name: nm, n: cost })}">${esc(nm)}${cost > 1 ? ` <small>×${cost}</small>` : ''}</button>`; }).join('')
      : `<button type="button" class="chip esp-sm" data-a="cb-mon" data-id="${id}" data-act="la" data-d="-1"${m.la.left < 1 ? ' disabled' : ''}>${th('mon.use')}</button>`;
    parts.push(`<div class="so-mon-g" data-key="mon-la-${id}"><span class="so-mon-l">${th('mon.la')}</span><span class="so-pips" role="img" aria-label="${th('mon.left', { n: m.la.left, max: m.la.max })}">${pips(m.la.left, m.la.max)}</span>${chips}
      <button type="button" class="iconbtn sm" data-a="cb-mon" data-id="${id}" data-act="la" data-d="1"${m.la.left >= m.la.max ? ' disabled' : ''} aria-label="${th('mon.laBack')}" title="${th('mon.laBack')}">${icon('plus')}</button></div>`);
  }
  if (m.lr) {
    parts.push(`<div class="so-mon-g" data-key="mon-lr-${id}"><span class="so-mon-l">${th('mon.lr')}</span><span class="so-pips" role="img" aria-label="${th('mon.left', { n: m.lr.left, max: m.lr.max })}">${pips(m.lr.left, m.lr.max)}</span>
      <button type="button" class="chip esp-sm" data-a="cb-mon" data-id="${id}" data-act="lr"${m.lr.left ? '' : ' disabled'}>${th('mon.use')}</button>
      <button type="button" class="iconbtn sm" data-a="cb-mon" data-id="${id}" data-act="lr" data-d="1"${m.lr.left >= m.lr.max ? ' disabled' : ''} aria-label="${th('mon.lrBack')}" title="${th('mon.lrBack')}">${icon('plus')}</button></div>`);
  }
  const rech = (m.rech || []).map((r) => {
    // un souffle (sauvegarde et dégâts dans le texte) : « Zone » ouvre les dégâts de zone préremplis (M3)
    const za = c.canEdit !== false ? zoneDataAttrs(r.name, actText(rec, r.name)) : '';
    return `<button type="button" class="chip esp-sm${r.ready ? ' on' : ''}" aria-pressed="${r.ready}" data-a="cb-mon" data-id="${id}" data-act="rech" data-k="${esc(r.k)}" data-ready="${r.ready ? '0' : '1'}" aria-label="${th(r.ready ? 'mon.rechUse' : 'mon.rechSet', { name: nomAff(ctx, rec, r.name) })}">${esc(nomAff(ctx, rec, r.name))} · ${r.ready ? th('mon.ready') : th('mon.recharge', { min: r.min === 6 ? '6' : `${r.min}–6` })}</button>${za ? `<button type="button" class="iconbtn sm bordered" data-a="zone-open"${za} aria-label="${th('zone.from', { name: r.name })}" title="${th('zone.from', { name: r.name })}">${icon('flame')}</button>` : ''}`;
  });
  const uses = (m.uses || []).map((u) => `<button type="button" class="chip esp-sm${u.left ? '' : ' so-spent'}" data-a="cb-mon" data-id="${id}" data-act="use" data-k="${esc(u.k)}" data-d="${u.left ? '-1' : String(u.max)}" aria-label="${th(u.left ? 'mon.useOne' : 'mon.useBack', { name: nomUse(ctx, rec, useLabel(ctx, u.name)), n: u.left, max: u.max })}">${esc(nomUse(ctx, rec, useLabel(ctx, u.name)))} <span class="num">${u.left}/${u.max}</span></button>`);
  if (rech.length || uses.length) parts.push(`<div class="so-mon-g" data-key="mon-u-${id}">${rech.join('')}${uses.join('')}</div>`);
  const tail = [];
  tail.push(m.conc
    ? `<button type="button" class="chip esp-sm on" aria-pressed="true" data-a="cb-mon" data-id="${id}" data-act="conc" aria-label="${th('mon.concEnd', { spell: nomSort(ctx, m.conc.spell) })}">${icon('hudConc')}<span>${th('mon.conc', { spell: nomSort(ctx, m.conc.spell) })}</span>${icon('x')}</button>`
    : `<button type="button" class="chip esp-sm" data-a="cb-mon-conc" data-id="${id}">${icon('hudConc')}<span>${th('mon.concStart')}</span></button>`);
  if (m.hasLair) tail.push(`<button type="button" class="chip esp-sm${m.lair ? ' on' : ''}" aria-pressed="${!!m.lair}" data-a="cb-mon" data-id="${id}" data-act="lair" data-on="${m.lair ? '0' : '1'}"${m.lairActs ? ` title="${th('mon.lairActs')}"` : ''}>${th('mon.lair')}</button>`);
  tail.push(`<button type="button" class="chip esp-sm esp-dashed" data-a="cb-mon" data-id="${id}" data-act="rest" aria-label="${th('mon.restHint', { name: c.name })}" title="${th('mon.restHint', { name: c.name })}">${icon('sun')}<span>${th('mon.rest')}</span></button>`);
  parts.push(`<div class="so-mon-g" data-key="mon-t-${id}">${tail.join('')}</div>`);
  return `<div class="so-mon" data-key="mon-${id}" aria-label="${th('mon.title', { name: c.name })}" role="group">${parts.join('')}</div>`;
}

/** Choix du sort de concentration : sorts du bloc de stats, ou un nom libre. */
async function concSheet(ctx, c) {
  const spells = c.mon?.spells || [];
  const v = await ctx.form({
    title: ctx.t('mon.concTitle', { name: c.name }),
    fields: [
      ...(spells.length ? [{ id: 'spell', label: ctx.t('mon.concSpell'), type: 'select', options: [['', ctx.t('mon.concOther')], ...spells.map((x) => [x, nomSort(ctx, x)])], value: spells[0] }] : []),
      { id: 'other', label: spells.length ? ctx.t('mon.concOtherName') : ctx.t('mon.concSpell'), type: 'text', maxlength: 80, autofocus: !spells.length },
    ],
    ok: ctx.t('mon.concGo'),
  });
  if (!v) return;
  const spell = String(v.other || '').trim() || String(v.spell || '').trim();
  if (spell) await S.combatOp(ctx, 'monster', { id: c.id, act: 'conc', spell });
}

/** Actions du suivi (à fusionner dans celles de la vue Combat). */
export const monActions = {
  'cb-mon': async (el, ctx) => {
    const d = el.dataset;
    const args = { id: d.id, act: d.act };
    if (d.d !== undefined) args.d = Number(d.d);
    if (d.k) args.k = d.k;
    if (d.what) args.what = d.what;
    if (d.ready !== undefined) args.ready = d.ready === '1';
    if (d.on !== undefined) args.on = d.on === '1';
    if (d.uselr !== undefined) args.useLr = d.uselr === '1';
    el.disabled = true;
    try { await S.combatOp(ctx, 'monster', args); ctx.play?.('tap'); } finally { el.disabled = false; }
  },
  'cb-mon-conc': async (el, ctx) => {
    const c = (S.useCombat(ctx).combat?.order || []).find((x) => x.id === el.dataset.id);
    if (c) await concSheet(ctx, c);
  },
};
