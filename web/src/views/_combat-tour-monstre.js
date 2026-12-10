/* Tour de monstre en un geste (3.0, lot 4, MJ2 ; chantier combat-direct).
   Le meneur choisit l'action du bloc de stats (attaque, effet à sauvegarde, capacité, sort), la ou les cibles (liste de
   l'ordre d'initiative, ou jeton choisi sur la carte) ; le SERVEUR lance l'attaque contre la CA de chaque cible, les
   dégâts, et les applique (résistances, PV temporaires, concentration). Un personnage joueur reçoit un coup à subir
   (rien sur sa fiche sans lui). Annulation par la pile commune (UX6) et par la carte « Derniers gestes ».
   Groupes de monstres : grille de PV individuels ; glisser (UX5) un monstre, ou le groupe (tous, ou la sélection),
   ouvre le pavé de PV une fois pour tous (opération hpMany), annulable. */
import { esc } from '../core/util.js';
import { t, th, termText } from '../core/i18n.js';
import { sheet, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { play } from '../core/sound.js';
import { pushUndo } from '../core/undo.js';
import { openHpPad } from '../core/hppad.js';
import { ABILITIES, DAMAGE_TYPES } from '../../../shared/i18n-terms.js';
import { actionsDuBloc, TOUR_LIMITES } from '../../../shared/attaque-monstre.js';
import { legendaryCost, baseName } from '../../../shared/monsteruses.js';
import { nomCapacite } from '../../../shared/srd-fr.js';
import { loadMonsters as loadAll } from './_soiree.js';
import { directOp, currentCombat, flottant } from './_combat-direct.js';

const sign = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const abText = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const typeText = (id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? termText(d.en, d.fr) : ''; };
const loadMonsters = () => loadAll();
/** Combattant que le meneur peut faire agir (créature du meneur avec un bloc de stats). */
export const canAct = (combat, c) => !!(combat?.canDrive && c && c.kind !== 'pc' && c.kind !== 'lair' && !c.creature && !c.follower && c.srd?.id && c.canEdit !== false);

/** Bouton « Agir » d'une ligne de l'ordre d'initiative (meneur). */
export function tourBtn(ctx, combat, c) {
  if (!canAct(combat, c)) return '';
  return `<button type="button" class="btn sm cbm-act" data-a="cbm-tour" data-id="${esc(c.id)}" aria-label="${th('cd.tour.actOf', { name: c.name })}" title="${th('cd.tour.actOf', { name: c.name })}">${icon('sword')}<span>${th('cd.tour.act')}</span></button>`;
}

/** Résumé d'une action du bloc : « +4 · 1d6+2 Slashing », « DD 21 Dextérité · 17d6 Fire », capacité. */
function actSummary(a) {
  if (a.genre === 'attaque') return [sign(a.att.hit), [a.att.dmg, typeText(a.att.type)].filter(Boolean).join(' '), ...(a.att.plus || []).map((p) => `+ ${p.dmg} ${typeText(p.type)}`.trim())].join(' · ');
  if (a.genre === 'zone') return [a.zone.ab ? th('cd.tour.save', { ab: abText(a.zone.ab), dc: a.zone.dc }) : '', a.zone.expr ? `${a.zone.expr} ${typeText(a.zone.type)}`.trim() : ''].filter(Boolean).join(' · ');
  return t('cd.tour.other');
}
/** Pourquoi une action ne peut pas partir (Recharge, usages, actions légendaires), ou ''. */
function spentWhy(c, a) {
  const m = c.mon;
  if (!m) return '';
  const nom = baseName(a.nom).toLowerCase();
  if (a.liste === 'la' && m.la && m.la.left < legendaryCost(a.nom)) return t('cd.tour.noLa');
  const r = (m.rech || []).find((x) => x.name.toLowerCase() === nom);
  if (r && !r.ready) return t('cd.tour.notReady');
  const u = (m.uses || []).find((x) => x.name.toLowerCase() === nom);
  if (u && !(u.left > 0)) return t('cd.tour.noUse');
  return '';
}

function bodyHtml(ctx, combat, c, actions, o, rec = null) {
  // 4.0 : nom français officiel de la capacité (SRD français) pour un meneur en français ; la valeur reste le nom anglais
  const nomAff = (a) => baseName(nomCapacite(ctx.lang, rec, a.liste, a.nom)) || a.nom;
  const mons = combat.order.filter((x) => canAct(combat, x));
  const others = combat.order.filter((x) => x.id !== c.id && x.kind !== 'lair');
  const pre = new Set(o.targets || []);
  const listes = [['ac_', 'cd.tour.actions'], ['ba', 'cd.tour.bonus'], ['la', 'cd.tour.legendary']];
  const choix = listes.map(([k, lab]) => {
    const rows = actions.filter((a) => a.liste === k);
    if (!rows.length) return '';
    return `<h3 class="mj-h4">${th(lab)}</h3><div class="cbm-acts">${rows.map((a) => {
      const why = spentWhy(c, a);
      return `<label class="cbm-choice${why ? ' so-spent' : ''}"><input type="radio" name="cbm-a" value="${esc(a.k)}" data-genre="${a.genre}" data-fois="${a.fois}"${why ? ' disabled' : ''}${o.action === a.k ? ' checked' : ''}><span><b>${esc(nomAff(a))}${a.fois > 1 ? ` ×${a.fois}` : ''}${a.liste === 'la' && legendaryCost(a.nom) > 1 ? ` <small>(${th('cd.tour.cost', { n: legendaryCost(a.nom) })})</small>` : ''}</b><small>${esc(why || actSummary(a))}</small></span></label>`;
    }).join('')}</div>`;
  }).join('');
  const spells = (c.mon?.spells || []).length ? `<h3 class="mj-h4">${th('cd.tour.spells')}</h3><div class="chips cbm-spells">${c.mon.spells.map((s) => `<button type="button" class="chip esp-sm" data-cbm-cast="${esc(s)}">${icon('bolt')}<span>${esc(s)}</span></button>`).join('')}</div><p class="hint small">${th('cd.tour.spellHint')}</p>` : '';
  const row = (x) => `<li data-key="cbmt-${esc(x.id)}"><label class="check"><input type="checkbox" name="cbm-t" value="${esc(x.id)}"${pre.has(x.id) ? ' checked' : ''}><span>${esc(x.name)}${x.hidden ? `<small>${th('soiree.combat.hidden')}</small>` : ''}${x.ac != null ? `<small>${th('w.perso.ac')} ${esc(x.ac)}</small>` : ''}${x.hp && x.hp.max ? `<small>${esc(`${x.hp.current}/${x.hp.max}`)}</small>` : ''}</span></label></li>`;
  const pcs = others.filter((x) => x.kind === 'pc' || x.kind === 'ally'), foes = others.filter((x) => !(x.kind === 'pc' || x.kind === 'ally'));
  return `<form class="stack cbm-form" novalidate data-key="cbmf">
    ${mons.length > 1 ? `<div class="field"><label for="cbm-who">${th('cd.tour.who')}</label><select id="cbm-who" name="who">${mons.map((x) => `<option value="${esc(x.id)}"${x.id === c.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : ''}
    ${choix || `<p class="muted">${th('cd.tour.noAction')}</p>`}${spells}
    <fieldset class="cbm-who"><legend>${th('cd.tour.targets')}</legend>
      ${pcs.length ? `<h3 class="mj-h4">${th('zone.pcs')}</h3><ul class="list zn-targets">${pcs.map(row).join('')}</ul>` : ''}
      ${foes.length ? `<h3 class="mj-h4">${th('zone.creatures')}</h3><ul class="list zn-targets">${foes.map(row).join('')}</ul>` : ''}
      <p class="hint small">${th('cd.tour.pcHint')}</p></fieldset>
    <div class="form">
      <div class="field"><label for="cbm-mode">${th('cd.tour.mode')}</label><select id="cbm-mode" name="mode"><option value="">${th('cd.tour.normal')}</option><option value="adv">${esc(termText('Advantage', 'Avantage'))}</option><option value="dis">${esc(termText('Disadvantage', 'Désavantage'))}</option></select></div>
      <div class="field"><label for="cbm-count">${th('cd.tour.count')}</label><input id="cbm-count" name="count" type="number" min="1" max="${TOUR_LIMITES.repetitions}" inputmode="numeric" value="" placeholder="${th('cd.tour.countAuto')}"></div>
      <div class="field"><label for="cbm-d20">${th('cd.tour.d20')}</label><input id="cbm-d20" name="d20" inputmode="numeric" autocomplete="off" placeholder="${th('cd.tour.d20Ph')}"></div>
    </div>
    <div class="form-err" role="alert"></div></form>`;
}

/** Résultat d'un geste en une ligne (toast) : les lignes « atk » du journal qui viennent d'arriver. */
function resultText(res, before) {
  const lines = (res?.log || []).filter((l) => ['atk', 'act', 'cast', 'zone'].includes(l.code) && !before.has(`${l.t}|${l.q}`));
  return lines.map((l) => l.q).slice(0, 6).join(' — ');
}

/** Feuille du tour de monstre : o = { id (créature), targets: [ids], action }. */
export async function openTour(ctx, o = {}) {
  const combat = currentCombat(ctx) || (await ctx.store.fetch(ctx.path('/combat'), { force: true }))?.current;
  if (!combat?.canDrive) { toast(t('soiree.combat.none'), { type: 'warn' }); return null; }
  const pickC = (id) => combat.order.find((x) => x.id === id && canAct(combat, x));
  const cur = combat.order.find((x) => x.id === combat.turnId);
  let c = pickC(o.id) || (canAct(combat, cur) ? cur : null) || combat.order.find((x) => canAct(combat, x));
  if (!c) { toast(t('cd.tour.noMonster'), { type: 'warn' }); return null; }
  const map = await loadMonsters();
  const actionsOf = (x) => actionsDuBloc(map.get(x.srd.id) || null);
  let actions = actionsOf(c);
  return new Promise((done) => {
    let result = null;
    const s = sheet({
      title: `${icon('sword')} ${th('cd.tour.title', { name: c.name })}`, body: bodyHtml(ctx, combat, c, actions, o, map.get(c.srd.id) || null), wide: true, cls: 'cbm-sheet',
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('d20')}<span>${th('cd.tour.go')}</span></button>`,
      onClose: () => done(result),
    });
    const $ = (q) => s.el.querySelector(q);
    const err = (m) => { const e = $('.form-err'); if (e) e.textContent = m; };
    const keepTargets = () => Array.from(s.el.querySelectorAll('input[name="cbm-t"]:checked')).map((x) => x.value);
    s.el.addEventListener('change', (e) => {
      if (e.target?.id !== 'cbm-who') return;
      const nc = pickC(e.target.value); if (!nc) return;
      const targets = keepTargets().filter((x) => x !== nc.id);
      c = nc; actions = actionsOf(c);
      s.setTitle(`${icon('sword')} ${th('cd.tour.title', { name: c.name })}`);
      s.setBody(bodyHtml(ctx, combat, c, actions, { ...o, targets }, map.get(c.srd.id) || null));
    });
    const run = async (action, args, label) => {
      const ok = $('[data-ok]'); if (ok) ok.disabled = true;
      const seen = new Set((currentCombat(ctx)?.log || []).map((l) => `${l.t}|${l.q}`));
      try {
        const res = await directOp(ctx, action, args);
        const act = (res?.acts || []).at(-1);
        result = act || true;
        s.close(true);
        play('dice');
        const txt = resultText(res, seen);
        toast(txt || t('cd.tour.done', { name: c.name }), { type: 'ok', ms: 9000 });
        for (const x of (res?.order || [])) {
          const was = combat.order.find((y) => y.id === x.id);
          if (was?.hp && x.hp && x.hp.current < was.hp.current) flottant({ cible: document.querySelector(`[data-sel="combattant:${CSS.escape(x.id)}"]`), valeur: x.hp.current - was.hp.current, type: 'degats' });
        }
        if (act) pushUndo(label, () => directOp(ctx, 'monsterUndo', { act: act.id }));
        if (action === 'monsterAct' && res?.zones?.some((z) => z.req)) ctx.store.invalidate(ctx.path('/roll-requests'), { exact: true });
      } catch (e2) { if (ok) ok.disabled = false; err(e2.message); }
    };
    s.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cbm-cast]');
      if (b) run('monsterCast', { id: c.id, spell: b.dataset.cbmCast }, t('cd.undo.cast', { name: c.name, spell: b.dataset.cbmCast }));
    });
    $('[data-ok]').onclick = () => {
      const a = s.el.querySelector('input[name="cbm-a"]:checked');
      if (!a) { err(t('cd.tour.pick')); return; }
      const targets = keepTargets();
      if (a.dataset.genre !== 'autre' && !targets.length) { err(t('zone.needOne')); return; }
      if (targets.length > TOUR_LIMITES.cibles) { err(t('cd.tour.tooMany', { n: TOUR_LIMITES.cibles })); return; }
      const d20 = String($('#cbm-d20')?.value || '').split(/[\s,;]+/).map((x) => Math.trunc(Number(x))).filter((x) => x >= 1 && x <= 20);
      const count = $('#cbm-count')?.value ? Math.trunc(Number($('#cbm-count').value)) : undefined;
      const act = actions.find((x) => x.k === a.value);
      run('monsterAct', { id: c.id, action: a.value, targets, ...($('#cbm-mode')?.value ? { mode: $('#cbm-mode').value } : {}), ...(count ? { count } : {}), ...(d20.length ? { d20 } : {}) }, t('cd.undo.act', { name: c.name, what: baseName(act?.nom || '') || act?.nom || '' }));
    };
  });
}

// ------------------------------------------------------------ carte « Derniers gestes » (meneur)
/** Gestes du tour de monstre annulables, coups en attente des joueurs, sorts et leur Contresort. */
export function actsCardHtml(ctx, combat) {
  if (!combat?.canDrive) return '';
  const acts = (combat.acts || []).slice(-TOUR_LIMITES.garde).reverse();
  const hits = combat.hits || [];
  const casts = (combat.casts || []).filter((x) => x.result || x.ms > 0).slice(-2);
  if (!acts.length && !hits.length && !casts.length) return '';
  const castTxt = (x) => (x.result === 'countered' ? th('cd.cast.countered', { spell: x.spell, by: x.by || '' }) : x.result === 'resisted' ? th('cd.cast.resisted', { spell: x.spell, by: x.by || '' }) : x.result === 'gm' ? th('cd.cast.gm', { spell: x.spell, by: x.by || '' }) : th('cd.cast.window', { spell: x.spell, n: Math.ceil((x.ms || 0) / 1000) }));
  return `<details class="card cbm-recent" data-key="cbm-recent"${hits.length || casts.some((x) => !x.result) ? ' open' : ''}><summary><h2>${icon('clock')}<span>${th('cd.recent.title')}</span>${hits.length ? `<span class="pill warn">${th('cd.recent.pending', { n: hits.length })}</span>` : ''}</h2></summary>
    ${hits.length ? `<ul class="list cbm-hits">${hits.map((h) => `<li data-key="cbmh-${esc(h.id)}"><span class="grow">${th('cd.recent.hit', { name: h.name, what: h.what, n: h.n })}</span><span class="small muted">${th('cd.recent.waiting')}</span></li>`).join('')}</ul>` : ''}
    ${casts.length ? `<ul class="list cbm-casts">${casts.map((x) => `<li data-key="cbmc-${esc(x.id)}">${icon('bolt')}<span class="grow">${castTxt(x)}</span></li>`).join('')}</ul>` : ''}
    ${acts.length ? `<ul class="list cbm-acts-l">${acts.map((a) => `<li data-key="cbma-${esc(a.id)}"><span class="grow"><b>${esc(a.name)}</b> · ${esc(a.what)}${a.n ? ` <span class="small muted">${th('cd.recent.lines', { n: a.n, hits: a.hits })}</span>` : ''}</span><button type="button" class="btn sm ghost" data-a="cbm-undo" data-act="${esc(a.id)}">${icon('undo')}<span>${th('cd.recent.undo')}</span></button></li>`).join('')}</ul>` : ''}
  </details>`;
}

// ------------------------------------------------------------ groupe de monstres : grille et glisser
/** Barre de PV d'une puce de groupe (grille). */
export function chipBar(m) {
  if (!m.hp || !m.hp.max) return '';
  const pct = Math.max(0, Math.min(100, Math.round((100 * m.hp.current) / m.hp.max)));
  return `<span class="cbm-bar${pct <= 25 ? ' bad' : pct <= 50 ? ' warn' : ''}" aria-hidden="true"><i style="width:${pct}%"></i></span>`;
}
const selected = new Map(); // clé du groupe → Set d'identifiants choisis
export const groupSel = (key) => selected.get(key) || null;
/** Membres visés par un glisser du groupe : la sélection, sinon ceux qui tiennent encore debout. */
export function groupTargets(g) {
  const sel = selected.get(g.key);
  const ids = sel && sel.size ? g.members.filter((m) => sel.has(m.id)) : g.members.filter((m) => m.hp && m.hp.current > 0);
  return ids.map((m) => m.id);
}

/** Pavé de PV une fois, appliqué à plusieurs créatures (hpMany), annulable (PV d'avant rétablis). */
async function manyHp(ctx, ids, mode) {
  const combat = currentCombat(ctx);
  const list = ids.map((id) => combat?.order.find((x) => x.id === id)).filter((x) => x && x.hp);
  if (!list.length) return;
  const r = await openHpPad({ title: `${icon('heart')} ${th('cd.many.title', { n: list.length })}`, mode, modes: ['damage', 'heal'], hp: list.length === 1 ? list[0].hp : null });
  if (!r) return;
  const before = list.map((x) => ({ id: x.id, hp: { ...x.hp } }));
  const items = list.map((x) => ({ id: x.id, damage: r.mode === 'heal' ? -r.n : r.n }));
  try {
    const res = await directOp(ctx, 'hpMany', { items });
    for (const x of list) { const a = res?.order?.find((y) => y.id === x.id); if (a?.hp && a.hp.current !== x.hp.current) flottant({ cible: document.querySelector(`[data-key="m-${CSS.escape(x.id)}"]`), valeur: a.hp.current - x.hp.current, type: r.mode === 'heal' ? 'soins' : 'degats' }); }
    toast(t(r.mode === 'heal' ? 'cd.many.healed' : 'cd.many.damaged', { n: r.n, count: list.length }), { type: 'ok' });
    pushUndo(t('cd.undo.many', { count: list.length }), () => directOp(ctx, 'hpMany', { items: before }), { redo: () => directOp(ctx, 'hpMany', { items }) });
    play('tap');
  } catch (e) { toast(e.message, { type: 'error' }); }
}

registerGlobalActions({
  'cbm-tour': async (el, ctx) => { await openTour(ctx, { id: el.dataset.id, targets: el.dataset.target ? [el.dataset.target] : [] }); },
  'cbm-undo': async (el, ctx) => {
    el.disabled = true;
    try { await directOp(ctx, 'monsterUndo', { act: el.dataset.act }); toast(t('cd.recent.undone'), { type: 'ok' }); } catch (e) { toast(e.message, { type: 'error' }); } finally { el.disabled = false; }
  },
  // grille d'un groupe : mode « choisir », un toucher choisit ou retire une créature
  'cbm-selmode': (el, ctx) => { const k = el.dataset.group; if (selected.has(k)) selected.delete(k); else selected.set(k, new Set()); ctx.render(); },
  'cbm-pick': (el, ctx) => { const set = selected.get(el.dataset.group); if (!set) return; const id = el.dataset.id; if (set.has(id)) set.delete(id); else set.add(id); ctx.render(); },
  'cbm-glisse-dmg': (el, ctx) => manyHp(ctx, String(el.dataset.ids || el.dataset.id || '').split(',').filter(Boolean), 'damage'),
  'cbm-glisse-heal': (el, ctx) => manyHp(ctx, String(el.dataset.ids || el.dataset.id || '').split(',').filter(Boolean), 'heal'),
});
