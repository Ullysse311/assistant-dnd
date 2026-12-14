/* Équipe « Mon espace » : parcours guidés autour d'une fiche (création, repos court et long, montée de niveau,
   historique, réglages de partage et de statut, thème, portrait, photo de la fiche papier, édition libre).
   Chaque parcours s'ouvre dans une feuille (dialog) ; les modifications de jeu passent par act() (moteur de
   règles + serveur + annulation), l'édition libre par saveSheet() (PUT …/sheet avec ifVersion). */
import { icon } from '../core/icons.js';
import { t, th, termText, fmtDate, fmtRel } from '../core/i18n.js';
import { esc, rand } from '../core/util.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { sheet as openSheet, toast, confirm, fieldHtml } from '../core/dom.js';
import { href, go } from '../core/router.js';
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { themePicker } from './_shared.js';
import {
  derive, apply as applyRule, CLASSES, SPECIES, getClass, getSpecies, fixedHp, ABILITIES, SKILLS, ARMORS, COINS, CONDITIONS, findItem,
} from '../../../shared/rules/index.js';
import { act, saveSheet, patchCharMeta, patchChar, charsKey, hooks, uploadAsset, assetUrl, choose } from './_espace.js';
import { STANDARD_ARRAY } from './_espace-logic.js';
import { isClassic, rulesetName } from '../../../shared/rulesets.js';
import { itemEditor } from './_g1-flows.js';
import { prettySlug, classLine } from './_fiche-rendus.js'; // 4.0 (poids-2) : dans le noyau, sans les parcours
import { peekCond } from './_peek.js';
import { knownTerm } from '../../../shared/i18n-terms.js';
import { bottesEtat, bottesBascule, bottesBloquee, bottesChangements, bottesTropDeChangements, bottesSuivantes, BOTTES_GROUPES } from './_bottes-logic.js'; // 4.2 (bilan-fiche)

const LANG = () => (document.documentElement.lang === 'en' ? 'en' : 'fr');
const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const abilityName = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? termText(a.en, a.fr) : id; };
const abilityAbbr = (id) => { const a = ABILITIES.find((x) => x.id === id); return a ? a.abbr[LANG()] : id; };

/** Petit outil : feuille dont le corps se redessine (étapes) ; handlers via data-sa dans la feuille. */
function stepSheet({ title, wide = false, render, handlers = {}, onClose }) {
  const s = openSheet({ title, wide, body: render(), onClose });
  s.redraw = () => { s.setBody(render()); const f = s.el.querySelector('[data-autofocus]'); if (f) setTimeout(() => f.focus(), 20); };
  s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-sa]'); if (b && handlers[b.dataset.sa]) { ev.preventDefault(); handlers[b.dataset.sa](b, s, ev); } });
  s.el.addEventListener('submit', (ev) => { ev.preventDefault(); const f = ev.target.closest('form[data-sf]'); if (f && handlers[f.dataset.sf]) handlers[f.dataset.sf](f, s, ev); });
  s.el.addEventListener('change', (ev) => { const b = ev.target.closest('[data-sc]'); if (b && handlers[b.dataset.sc]) handlers[b.dataset.sc](b, s, ev); });
  const f = s.el.querySelector('[data-autofocus]'); if (f) setTimeout(() => f.focus(), 40);
  return s;
}
const seg = (name, options, value, label) => `<span class="seg" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, l]) => `<label><input type="radio" name="${esc(name)}" value="${esc(v)}"${String(v) === String(value) ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</span>`;
const val = (root, name) => root.querySelector(`[name="${name}"]:checked`)?.value ?? root.querySelector(`[name="${name}"]`)?.value ?? '';

// ------------------------------------------------------------ création d'un personnage
const CLASS_LIST = () => Object.values(CLASSES).map((c) => [c.id, termText(c.en, c.fr)]).sort((a, b) => a[1].localeCompare(b[1]));
const SPECIES_LIST = () => Object.values(SPECIES).map((s) => [s.id, termText(s.en, s.fr)]).sort((a, b) => a[1].localeCompare(b[1]));
const subOptions = (classId) => { const c = getClass(classId); return c ? Object.entries(c.subclasses).map(([id, s]) => [id, termText(s.en, s.fr)]) : []; };

/** Assistant court : nom, niveau de suivi, espèce, classe(s), niveau, caractéristiques. */
export function newCharacterWizard(ctx, { onDone, mode } = {}) {
  // 2.0 (G2) : « Création guidée » (règles du SRD, pas à pas) par défaut ; « Saisie libre » (personnage existant) et suivi léger restent ici
  const guided = !!hooks.guidedCreation;
  const st = { step: 1, name: '', mode: mode === 'light' ? 'light' : guided ? 'guided' : 'full', hp: '', ac: '', species: 'human', classes: [{ id: 'fighter', level: 1, subclass: '' }], abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, busy: false };
  const read = (root) => {
    const f = root.querySelector('form');
    if (!f) return;
    if (st.step === 1) { st.name = String(f.elements.name?.value || '').trim(); st.mode = val(f, 'mode') || st.mode; }
    if (st.step === 2 && st.mode === 'light') { st.hp = f.elements.hp?.value || ''; st.ac = f.elements.ac?.value || ''; }
    if (st.step === 2 && st.mode === 'full') {
      st.species = f.elements.species?.value || st.species;
      st.classes = Array.from(f.querySelectorAll('[data-cls-row]')).map((r) => ({ id: r.querySelector('select[name="cls"]').value, level: Math.max(1, Math.min(20, Number(r.querySelector('input[name="lvl"]').value) || 1)), subclass: String(r.querySelector('input[name="subFree"]')?.value || '').trim() || r.querySelector('select[name="sub"]')?.value || '' }));
    }
    if (st.step === 3) for (const a of ABILITIES) st.abilities[a.id] = Math.max(1, Math.min(30, Number(f.elements['ab-' + a.id]?.value) || 10));
  };
  const total = () => st.classes.reduce((n, c) => n + c.level, 0);
  const render = () => {
    const dots = `<ol class="esp-steps" aria-label="${th('espace.wiz.steps')}">${[1, 2, 3].filter((n) => st.mode === 'full' || n < 3).map((n) => `<li${n === st.step ? ' aria-current="step" class="on"' : ''}>${n}</li>`).join('')}</ol>`;
    let body = '';
    if (st.step === 1) {
      body = `<p class="muted">${th('espace.wiz.intro')}</p>
        ${fieldHtml({ id: 'name', label: t('espace.wiz.name'), value: st.name, required: true, maxlength: 80, autofocus: true, full: true, keep: false })}
        <fieldset class="field full"><legend>${th('espace.wiz.level')}</legend><div class="esp-modes">
          ${[...(guided ? [['guided', 'spark', 'g2.wiz.guided', 'g2.wiz.guidedHint']] : []), ['full', 'shield', guided ? 'g2.wiz.free' : 'espace.mode.full', guided ? 'g2.wiz.freeHint' : 'espace.wiz.fullHint'], ['light', 'heart', 'espace.mode.light', 'espace.wiz.lightHint']].map(([v, ic, l, h]) => `<label class="esp-mode"><input type="radio" name="mode" value="${v}"${st.mode === v ? ' checked' : ''}><span>${icon(ic)}<b>${th(l)}</b><small>${th(h)}</small></span></label>`).join('')}
        </div>${isClassic(ctx.campaign?.settings?.ruleset) ? `<p class="hint" data-key="wiz-classic">${th('cl.wiz.hint', { name: rulesetName(ctx.campaign.settings.ruleset, ctx.lang) })}</p>` : ''}</fieldset>`;
    } else if (st.step === 2 && st.mode === 'light') {
      body = `<p class="muted">${th('espace.wiz.lightIntro')}</p>
        ${fieldHtml({ id: 'hp', label: t('espace.hp.max'), type: 'number', min: 1, max: 999, value: st.hp, autofocus: true, keep: false, hint: t('espace.wiz.optional') })}
        ${fieldHtml({ id: 'ac', label: t('espace.ac'), type: 'number', min: 0, max: 40, value: st.ac, keep: false, hint: t('espace.wiz.optional') })}`;
    } else if (st.step === 2) {
      const rows = st.classes.map((c, i) => `<div class="esp-clsrow" data-cls-row data-key="cr-${i}">
          <div class="field"><label for="w-cls-${i}">${th(i ? 'espace.wiz.multiclass' : 'espace.wiz.class')}</label><select id="w-cls-${i}" name="cls" data-sc="cls">${CLASS_LIST().map(([v, l]) => `<option value="${v}"${v === c.id ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          <div class="field"><label for="w-lvl-${i}">${th('espace.level')}</label><input id="w-lvl-${i}" name="lvl" type="number" inputmode="numeric" min="1" max="20" value="${c.level}" data-sc="cls"></div>
          <div class="field"><label for="w-sub-${i}">${th('espace.subclass')}</label><select id="w-sub-${i}" name="sub"><option value="">${th('espace.wiz.subNone')}</option>${subOptions(c.id).map(([v, l]) => `<option value="${v}"${v === c.subclass ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          <div class="field"><label for="w-subf-${i}">${th('espace.wiz.subFree')}</label><input id="w-subf-${i}" name="subFree" maxlength="60" autocomplete="off" value="${esc(c.subclass && !subOptions(c.id).some(([v]) => v === c.subclass) ? prettySlug(c.subclass) : '')}" placeholder="${th('espace.wiz.subFreePh')}"></div>
          ${i ? `<button type="button" class="iconbtn" data-sa="rmcls" data-i="${i}" aria-label="${th('espace.wiz.rmClass')}">${icon('trash')}</button>` : ''}</div>`).join('');
      body = `<div class="field"><label for="w-species">${th('espace.species')}</label><select id="w-species" name="species" data-autofocus>${SPECIES_LIST().map(([v, l]) => `<option value="${v}"${v === st.species ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="stack tight">${rows}</div>
        <button type="button" class="btn ghost sm" data-sa="addcls"${total() >= 20 ? ' disabled' : ''}>${icon('plus')}<span>${th('espace.wiz.addClass')}</span></button>
        <p class="hint">${th('espace.wiz.total', { n: total() })}</p>`;
    } else {
      const prim = getClass(st.classes[0]?.id)?.primary || [];
      body = `<p class="muted">${th('espace.wiz.abIntro')}</p>
        <div class="esp-abgrid">${ABILITIES.map((a) => `<div class="field"><label for="w-ab-${a.id}">${esc(termText(a.en, a.fr))}${prim.includes(a.id) ? ' ★' : ''}</label><input id="w-ab-${a.id}" name="ab-${a.id}" type="number" inputmode="numeric" min="1" max="30" value="${st.abilities[a.id]}"${a.id === 'str' ? ' data-autofocus' : ''}></div>`).join('')}</div>
        <button type="button" class="btn ghost sm" data-sa="std">${icon('dice')}<span>${th('espace.wiz.standard')}</span></button>
        <p class="hint">${th('espace.wiz.hpAuto')}</p>`;
    }
    const last = (st.mode === 'light' && st.step === 2) || st.step === 3;
    return `${dots}<form class="form one esp-wiz" data-sf="next" novalidate>${body}<div class="form-err" role="alert"></div><button type="submit" hidden></button></form>
      <div class="row between esp-wiz-f">${st.step > 1 ? `<button type="button" class="btn ghost" data-sa="back">${icon('chevl')}<span>${th('espace.wiz.back')}</span></button>` : '<span></span>'}
      <button type="button" class="btn primary" data-sa="next"${st.busy ? ' disabled' : ''}>${last ? icon('check') : icon('chev')}<span>${th(last ? 'espace.wiz.create' : 'espace.wiz.next')}</span></button></div>`;
  };
  const create = async (s) => {
    st.busy = true; s.redraw();
    const options = st.mode === 'light'
      ? { name: st.name, tracking: 'light', ...(Number(st.hp) > 0 ? { hp: Number(st.hp) } : {}), ...(st.ac !== '' ? { ac: Number(st.ac) } : {}) }
      : { name: st.name, tracking: 'full', species: st.species, classes: st.classes, abilities: st.abilities };
    try {
      const c = await api.post(ctx.path('/characters'), { name: st.name, options, shareGroup: 'status', shareGm: 'full' }, { queue: false });
      store.patch(charsKey(ctx), (d) => ({ ...(d || {}), items: [...(d?.items || []).filter((x) => x.id !== c.id), c] }));
      store.invalidate(charsKey(ctx));
      ctx.setCampaignPrefs({ activeCharacter: c.id });
      // fiche complète : l'assistant ne choisit ni les compétences de classe ni le don du niveau 4 → on le dit
      toast(st.mode === 'full' ? `${t('espace.wiz.created', { name: c.name })} ${t('espace.wiz.nextSteps')}` : t('espace.wiz.created', { name: c.name }), { type: 'ok', ms: st.mode === 'full' ? 9000 : undefined });
      s.close(c);
      if (onDone) onDone(c); else go(href({ cid: ctx.cid, view: 'fiche', id: c.id }));
    } catch (e) { st.busy = false; s.redraw(); s.el.querySelector('.form-err').textContent = e.message; }
  };
  const next = (b, s) => {
    read(s.el);
    if (st.step === 1 && !st.name) { s.el.querySelector('.form-err').textContent = t('ui.required', { label: t('espace.wiz.name') }); s.el.querySelector('#f-name')?.focus(); return; }
    if (st.step === 1 && st.mode === 'guided' && hooks.guidedCreation) { s.close(null); hooks.guidedCreation(ctx, { name: st.name, onDone }); return; }
    const last = (st.mode === 'light' && st.step === 2) || st.step === 3;
    if (last) { create(s); return; }
    st.step += 1; s.redraw();
  };
  const s = stepSheet({
    title: `${icon('user')} ${th('espace.wiz.title')}`, render,
    handlers: {
      next, back: (b, s2) => { read(s2.el); st.step = Math.max(1, st.step - 1); s2.redraw(); },
      addcls: (b, s2) => { read(s2.el); const used = new Set(st.classes.map((c) => c.id)); st.classes.push({ id: Object.keys(CLASSES).find((x) => !used.has(x)) || 'fighter', level: 1, subclass: '' }); s2.redraw(); },
      rmcls: (b, s2) => { read(s2.el); st.classes.splice(Number(b.dataset.i), 1); s2.redraw(); },
      cls: (sel, s2) => { read(s2.el); s2.redraw(); },
      std: (b, s2) => {
        read(s2.el);
        const prim = getClass(st.classes[0]?.id)?.primary || [];
        const order = [...prim, 'con', 'dex', 'wis', 'cha', 'int', 'str'].filter((x, i, a) => a.indexOf(x) === i);
        order.forEach((ab, i) => { st.abilities[ab] = STANDARD_ARRAY[i]; });
        s2.redraw();
      },
    },
  });
  return s;
}

// ------------------------------------------------------------ dégâts, soins, PV temporaires (saisie en 5 secondes)
export async function hpFlow(ctx, c, kind) {
  const titles = { damage: 'espace.hp.damageTitle', heal: 'espace.hp.healTitle', temp: 'espace.hp.tempTitle' };
  const v = await ctx.form({
    title: t(titles[kind], { name: c.name }),
    fields: [{ id: 'amount', label: t('w.perso.amount'), type: 'number', min: kind === 'temp' ? 0 : 1, max: 999, required: true, autofocus: true },
      ...(kind === 'damage' ? [{ id: 'crit', label: t('espace.hp.critHit'), type: 'checkbox' }] : [])],
    ok: t(kind === 'damage' ? 'w.perso.damage' : kind === 'heal' ? 'w.perso.heal' : 'espace.hp.temp'),
    validate: (x) => (Number.isFinite(x.amount) && x.amount >= (kind === 'temp' ? 0 : 1) ? '' : t('w.perso.amountInvalid')),
  });
  if (!v) return null;
  if (kind === 'temp') return act(ctx, c, 'tempHp', { amount: v.amount });
  return act(ctx, c, kind, { amount: v.amount, ...(v.crit ? { crit: true } : {}) }, { sound: kind === 'heal' ? 'ok' : 'tap' });
}

// ------------------------------------------------------------ repos
/** Repos court guidé : dés de vie à dépenser (lancés pour moi ou saisis), ce qui revient. */
export function shortRestFlow(ctx, c) {
  const d = derive(c.sheet);
  const st = { counts: Object.fromEntries(d.hitDice.map((h) => [h.die, 0])), manual: false };
  const recover = d.resources.filter((r) => (r.recover === 'short' || r.recover === 'short1') && r.used > 0).map((r) => termText(r.en, r.fr));
  if (d.pact.used) recover.push(t('espace.pact'));
  const conMod = d.mods.con;
  const render = () => `<p class="muted">${th('espace.rest.shortIntro')}</p>
    <p><b>${th('espace.hp.label')}</b> ${d.hp.current} / ${d.hp.max}</p>
    ${d.hitDice.length ? `<div class="stack tight">${d.hitDice.map((h) => `<div class="row between esp-hd" data-key="hd-${h.die}"><span><b>${esc(h.die)}</b> · ${th('espace.rest.available', { n: h.available, max: h.max })} <small class="muted">(${sign(conMod)} ${th('espace.rest.each')})</small></span>
      <span class="esp-stepper"><button type="button" class="iconbtn bordered" data-sa="dec" data-die="${h.die}" aria-label="${th('espace.rest.less', { die: h.die })}"${st.counts[h.die] <= 0 ? ' disabled' : ''}>${icon('minus')}</button><b class="num" aria-live="polite">${st.counts[h.die]}</b><button type="button" class="iconbtn bordered" data-sa="inc" data-die="${h.die}" aria-label="${th('espace.rest.more', { die: h.die })}"${st.counts[h.die] >= h.available ? ' disabled' : ''}>${icon('plus')}</button></span></div>`).join('')}</div>
      <label class="check"><input type="checkbox" data-sc="manual"${st.manual ? ' checked' : ''}><span>${th('espace.rest.manual')}</span></label>
      ${st.manual ? `<div class="stack tight">${Object.entries(st.counts).flatMap(([die, n]) => Array.from({ length: n }, (_, i) => `<div class="field"><label for="hd-${die}-${i}">${esc(die)} #${i + 1}</label><input id="hd-${die}-${i}" name="roll" data-die="${die}" type="number" inputmode="numeric" min="1" max="${die.slice(1)}" required></div>`)).join('')}</div>` : ''}`
    : `<p class="muted">${th('espace.rest.noDice')}</p>`}
    ${recover.length ? `<p class="hint">${th('espace.rest.recovers', { list: recover.join(', ') })}</p>` : ''}
    <div class="form-err" role="alert"></div>
    <div class="row end esp-wiz-f"><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-sa="go">${icon('campfire')}<span>${th('espace.rest.shortGo')}</span></button></div>`;
  stepSheet({
    title: `${icon('campfire')} ${esc(termText('Short Rest', 'Repos court'))}`, render,
    handlers: {
      inc: (b, s) => { st.counts[b.dataset.die]++; s.redraw(); },
      dec: (b, s) => { st.counts[b.dataset.die] = Math.max(0, st.counts[b.dataset.die] - 1); s.redraw(); },
      manual: (b, s) => { st.manual = b.checked; s.redraw(); },
      go: async (b, s) => {
        const rolls = [];
        if (st.manual) {
          for (const inp of s.el.querySelectorAll('input[name="roll"]')) {
            const f = Number(inp.dataset.die.slice(1)), v = Number(inp.value);
            if (!(v >= 1 && v <= f)) { s.el.querySelector('.form-err').textContent = t('espace.rest.badRoll', { die: inp.dataset.die }); inp.focus(); return; }
            rolls.push({ die: inp.dataset.die, value: v });
          }
        } else {
          for (const [die, n] of Object.entries(st.counts)) for (let i = 0; i < n; i++) rolls.push({ die, value: rand(Number(die.slice(1))) });
        }
        s.close(true);
        await act(ctx, c, 'shortRest', rolls.length ? { rolls } : {}, { sound: 'ok' });
      },
    },
  });
}
/** Repos long : ce qui sera rendu, ration (si le sac en contient), confirmation. */
export async function longRestFlow(ctx, c) {
  const d = derive(c.sheet);
  const ration = findItem(c.sheet.inventory || [], 'rations', false, ctx.lang) || findItem(c.sheet.inventory || [], 'ration', false, ctx.lang);
  const items = [t('espace.rest.l.hp', { max: d.hp.max }), t('espace.rest.l.hd'), d.slots.length || d.pact.max ? t('espace.rest.l.slots') : '', d.resources.length ? t('espace.rest.l.res') : '', d.exhaustion ? t('espace.rest.l.exh', { from: d.exhaustion, to: d.exhaustion - 1 }) : '', d.concentration ? t('espace.rest.l.conc', { spell: d.concentration.spell }) : ''].filter(Boolean);
  const v = await new Promise((res) => {
    const s = openSheet({
      title: `${icon('bed')} ${esc(termText('Long Rest', 'Repos long'))}`,
      body: `<p class="muted">${th('espace.rest.longIntro')}</p><ul class="prose">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${ration ? `<label class="check"><input type="checkbox" name="ration" checked><span>${th('espace.rest.ration', { n: ration.qty })}</span></label>` : ''}`,
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok autofocus>${icon('bed')}<span>${th('espace.rest.longGo')}</span></button>`,
      onClose: (x) => res(x && typeof x === 'object' ? x : null),
    });
    s.el.querySelector('[data-ok]').onclick = () => s.close({ ration: !!s.el.querySelector('input[name="ration"]')?.checked });
  });
  if (!v) return null;
  const res = await act(ctx, c, 'longRest', { ration: v.ration }, { sound: 'ok' });
  // 4.2 (bilan-fiche) : le moteur rappelle qu'on peut changer ses bottes d'arme : un bouton ouvre leur section d'édition
  // (après le message du repos, qui garde « Annuler »)
  if (res?.character && (res.msgs || []).some((m) => m?.code === 'weapon-mastery-swap') && bottesEtat(res.character.sheet || c.sheet).rows.length) {
    const fresh = { ...c, ...res.character };
    setTimeout(() => toast(t('bf.wm.restToast'), { action: { label: t('bf.wm.change'), run: () => masteriesFlow(ctx, fresh) } }), 160);
  }
  return res;
}

// ------------------------------------------------------------ montée de niveau
/** Montée de niveau guidée : classe (ou multiclassage), sous-classe au niveau 3, PV fixes / au dé / saisis, aperçu. */
export function levelUpFlow(ctx, c) {
  if (hooks.guidedLevelUp) return hooks.guidedLevelUp(ctx, c); // 2.0 (G2) : montée de niveau avec ses choix (_perso-niveau.js)
  const d = derive(c.sheet);
  const light = !c.sheet.classes?.length;
  const st = { classId: d.classes[0]?.id || '', other: '', subclass: '', method: 'fixed', roll: '', hp: '' };
  const preview = () => {
    const args = argsOf();
    if (!args) return null;
    try { return applyRule(c.sheet, 'levelUp', args, { lang: ctx.lang }); } catch (e) { return { error: e.message }; }
  };
  const argsOf = () => {
    if (light) return Number(st.hp) >= 0 && st.hp !== '' ? { hp: Number(st.hp) } : null;
    const classId = st.classId === '__new' ? st.other : st.classId;
    if (!classId) return null;
    const a = { classId };
    // sous-classe hors SRD (ex. Circle of the Shepherd) : saisie libre, gardée telle quelle
    const free = String(st.subFree || '').trim();
    if (free) a.subclass = free; else if (st.subclass) a.subclass = st.subclass;
    if (st.method === 'roll') { if (st.roll === '') return null; a.hp = 'roll'; a.roll = Number(st.roll); } else if (st.method === 'manual') { if (st.hp === '') return null; a.hp = Number(st.hp); } else a.hp = 'fixed';
    return a;
  };
  const render = () => {
    if (light) {
      const p = preview();
      return `<p class="muted">${th('espace.lvl.lightIntro', { n: (c.sheet.level || 1) + 1 })}</p>
        <form class="form one" data-sf="go">${fieldHtml({ id: 'hp', label: t('espace.lvl.hpGained'), type: 'number', min: 0, max: 99, value: st.hp, autofocus: true, keep: false })}</form>
        ${p && !p.error ? `<p class="banner ok">${icon('levelup')}<span>${esc(p.q)} · ${esc(p.d)}</span></p>` : p?.error ? `<p class="banner bad">${esc(p.error)}</p>` : ''}
        <div class="row end esp-wiz-f"><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-sa="go"${p && !p.error ? '' : ' disabled'}>${icon('levelup')}<span>${th('espace.lvl.go')}</span></button></div>`;
    }
    const classId = st.classId === '__new' ? st.other : st.classId;
    const cls = getClass(classId);
    const cur = d.classes.find((x) => x.id === classId);
    const nextLvl = (cur?.level || 0) + 1;
    const needSub = cls && nextLvl >= 3 && !cur?.subclass;
    const hd = cls?.hd || 8;
    const fixed = cls ? fixedHp(cls.id, d.mods.con) : 0;
    const p = preview();
    const others = Object.values(CLASSES).filter((x) => !d.classes.some((y) => y.id === x.id));
    return `<p class="muted">${th('espace.lvl.intro', { from: d.level, to: d.level + 1 })}</p>
      <fieldset class="field"><legend>${th('espace.lvl.whichClass')}</legend><div class="stack tight">
        ${d.classes.map((x) => `<label class="check"><input type="radio" name="cls" value="${x.id}" data-sc="cls"${st.classId === x.id ? ' checked' : ''}><span>${esc(termText(x.en, x.fr))} ${x.level} → ${x.level + 1}</span></label>`).join('')}
        <label class="check"><input type="radio" name="cls" value="__new" data-sc="cls"${st.classId === '__new' ? ' checked' : ''}><span>${th('espace.lvl.newClass')}</span></label>
        ${st.classId === '__new' ? `<select name="other" data-sc="other" aria-label="${th('espace.wiz.class')}"><option value="">—</option>${others.map((x) => `<option value="${x.id}"${st.other === x.id ? ' selected' : ''}>${esc(termText(x.en, x.fr))}</option>`).join('')}</select><p class="hint">${th('espace.lvl.multiHint')}</p>` : ''}
      </div></fieldset>
      ${needSub ? `<div class="field"><label for="lv-sub">${th('espace.lvl.subclass')}</label><select id="lv-sub" name="sub" data-sc="sub"><option value="">${th('espace.lvl.subLater')}</option>${subOptions(classId).map(([v, l]) => `<option value="${v}"${st.subclass === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="field"><label for="lv-subf">${th('espace.wiz.subFree')}</label><input id="lv-subf" name="subFree" maxlength="60" autocomplete="off" value="${esc(st.subFree || '')}" placeholder="${th('espace.wiz.subFreePh')}"></div>` : ''}
      ${cls ? `<fieldset class="field"><legend>${th('espace.lvl.hp')}</legend>${seg('method', [['fixed', t('espace.lvl.fixed', { n: fixed })], ['roll', t('espace.lvl.roll', { die: 'd' + hd })], ['manual', t('espace.lvl.manual')]], st.method, t('espace.lvl.hp'))}
        ${st.method === 'roll' ? `<div class="row"><input name="roll" type="number" inputmode="numeric" min="1" max="${hd}" value="${esc(st.roll)}" aria-label="${th('espace.lvl.rollValue', { die: 'd' + hd })}" style="max-width:120px" data-autofocus><button type="button" class="btn sm" data-sa="rollme">${icon('dice')}<span>${th('espace.lvl.rollForMe')}</span></button></div>` : ''}
        ${st.method === 'manual' ? `<input name="hp" type="number" inputmode="numeric" min="0" max="99" value="${esc(st.hp)}" aria-label="${th('espace.lvl.hpGained')}" style="max-width:120px" data-autofocus>` : ''}</fieldset>` : ''}
      ${p && !p.error ? `<div class="banner ok">${icon('levelup')}<div><b>${esc(p.q)}</b><br>${esc(p.d)}${(p.msgs || []).map((m) => `<br><small>${esc(m.m)}</small>`).join('')}</div></div>` : p?.error ? `<p class="banner bad">${esc(p.error)}</p>` : ''}
      <div class="row end esp-wiz-f"><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-sa="go"${p && !p.error ? '' : ' disabled'}>${icon('levelup')}<span>${th('espace.lvl.go')}</span></button></div>`;
  };
  const readInputs = (s) => {
    const r = s.el.querySelector('input[name="roll"]'); if (r) st.roll = r.value;
    const h = s.el.querySelector('input[name="hp"]'); if (h) st.hp = h.value;
    const m = s.el.querySelector('input[name="method"]:checked'); if (m) st.method = m.value;
    const f = s.el.querySelector('input[name="subFree"]'); if (f) st.subFree = f.value;
  };
  const s = stepSheet({
    title: `${icon('levelup')} ${th('espace.lvl.title', { name: c.name })}`, render,
    handlers: {
      cls: (el, s2) => { st.classId = el.value; st.subclass = ''; readInputs(s2); s2.redraw(); },
      other: (el, s2) => { st.other = el.value; readInputs(s2); s2.redraw(); },
      sub: (el, s2) => { st.subclass = el.value; readInputs(s2); s2.redraw(); },
      rollme: (b, s2) => { const cls = getClass(st.classId === '__new' ? st.other : st.classId); st.roll = String(rand(cls?.hd || 8)); s2.redraw(); },
      go: async (b, s2) => { readInputs(s2); const a = argsOf(); if (!a) return; s2.close(true); await act(ctx, c, 'levelUp', a, { sound: 'ok' }); },
    },
  });
  s.el.addEventListener('input', () => { readInputs(s); const btn = s.el.querySelector('[data-sa="go"]'); const p = preview(); if (btn) btn.disabled = !(p && !p.error); });
  s.el.addEventListener('change', (ev) => { if (ev.target.name === 'method') { readInputs(s); s.redraw(); } });
  return s;
}

// ------------------------------------------------------------ historique
export async function historyFlow(ctx, c) {
  const s = openSheet({ title: `${icon('clock')} ${th('espace.hist.title', { name: c.name })}`, wide: true, body: '<span class="skel"></span><span class="skel"></span><span class="skel"></span>' });
  try {
    const res = await api.get(ctx.path(`/characters/${c.id}/history?limit=80`));
    const items = res.items || [];
    // l'annulation du serveur : elle marche aussi après un rechargement (la pile ↶ de l'appli vit en mémoire)
    const own = c.mine || c.ownerId === ctx.me?.id;
    // 3.1 (JO5) : la frise de la fiche (grands moments, voir, comparer, revenir), chargée à la demande
    const frise = `<button type="button" class="btn sm" data-a="jf-frise" data-id="${esc(c.id)}">${icon('hourglass')}<span>${th('jf.frise.open')}</span></button>`;
    s.setBody(items.length ? `<p class="muted">${th('espace.hist.intro')}</p><p class="row wrap">${frise}${own ? `<button type="button" class="btn ghost sm" data-hist-undo>${icon('undo')}<span>${th('espace.hist.undoLast')}</span></button>` : ''}</p><ul class="list esp-hist">${items.map((h) => `<li data-key="h-${esc(h.id)}"><span><span class="t">${esc(h.q)}</span>${h.d ? `<br><span class="s">${esc(h.d)}</span>` : ''}</span><small class="muted nowrap" title="${esc(fmtDate(h.createdAt, 'datetime'))}">${esc(fmtRel(h.createdAt))}</small></li>`).join('')}</ul>`
      : `<div class="empty"><p>${th('espace.hist.empty')}</p><p>${frise}</p></div>`);
    const btn = s.el.querySelector('[data-hist-undo]');
    if (btn) {
      btn.onclick = async () => {
        if (!(await confirm(t('espace.hist.undoConfirm', { what: items[0]?.q || '' }), { ok: t('espace.hist.undoLast'), careful: true }))) return;
        btn.disabled = true;
        try {
          const r = await api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false });
          if (r?.character) patchChar(ctx, c.id, r.character, true);
          toast(t('espace.hist.undone'), { type: 'ok' });
          s.close();
        } catch (e) { btn.disabled = false; toast(e.message, { type: 'bad' }); }
      };
    }
  } catch (e) { s.setBody(`<p class="bad">${esc(e.message)}</p>`); }
}

// ------------------------------------------------------------ réglages du personnage
const SHARE_GROUP = ['full', 'status', 'name'];
const SHARE_GM = ['full', 'status'];
/** Partage (groupe, MJ), statut (actif, retiré, mort → épitaphe), thème du personnage, suivi du thème. */
export function settingsFlow(ctx, c) {
  const st = { shareGroup: c.shareGroup || 'status', shareGm: c.shareGm || 'full', status: c.status || 'active', epitaph: c.sheet?.epitaph || '', theme: c.theme || '' };
  const render = () => `<div class="stack esp-set" data-char="${esc(c.id)}">
    <section><h3>${icon('users')} ${th('espace.share.group')}</h3><p class="hint">${th('espace.share.groupIntro')}</p>
      <div class="stack tight" role="radiogroup" aria-label="${th('espace.share.group')}">${SHARE_GROUP.map((v) => `<label class="esp-visopt"><input type="radio" name="sg" value="${v}"${st.shareGroup === v ? ' checked' : ''}><span><b>${th('espace.share.' + v)}</b><small>${th('espace.share.g.' + v)}</small></span></label>`).join('')}</div></section>
    <section><h3>${icon('castle')} ${th('espace.share.gm')}</h3><p class="hint">${th('espace.share.gmIntro')}</p>
      <div class="stack tight" role="radiogroup" aria-label="${th('espace.share.gm')}">${SHARE_GM.map((v) => `<label class="esp-visopt"><input type="radio" name="sm" value="${v}"${st.shareGm === v ? ' checked' : ''}><span><b>${th('espace.share.' + v)}</b><small>${th('espace.share.m.' + v)}</small></span></label>`).join('')}</div></section>
    <section><h3>${icon('heart')} ${th('espace.status.title')}</h3>${seg('status', [['active', t('espace.status.active')], ['retired', t('espace.status.retired')], ['dead', t('espace.status.dead')]], st.status, t('espace.status.title'))}
      ${st.status === 'dead' ? `<div class="field"><label for="ep">${th('espace.status.epitaph')}</label><textarea id="ep" name="epitaph" rows="2" maxlength="500" placeholder="${th('espace.status.epitaphPh')}">${esc(st.epitaph)}</textarea><p class="hint">${th('espace.status.pantheon')}</p></div>` : ''}</section>
    <section><h3>${icon('brush')} ${th('espace.theme.title')}</h3>
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="themeFollowsCharacter"${userPrefs().themeFollowsCharacter ? ' checked' : ''}><span>${th('settings.theme.follow')}<small>${th('espace.theme.followHint')}</small></span></label>
      <label class="check"><input type="radio" name="ctheme" value=""${!st.theme ? ' checked' : ''}><span>${th('espace.theme.none')}</span></label>
      ${themePicker({ value: st.theme || '__none', compact: true, withAuto: false, action: 'esp-noop', name: 'ctheme' })}</section>
    <div class="row between esp-wiz-f"><button type="button" class="btn ghost danger" data-sa="delete">${icon('trash')}<span>${th('espace.char.delete')}</span></button><span class="row"><button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-sa="save">${icon('check')}<span>${th('ui.save')}</span></button></span></div></div>`;
  const read = (s) => {
    st.shareGroup = val(s.el, 'sg') || st.shareGroup; st.shareGm = val(s.el, 'sm') || st.shareGm;
    st.status = s.el.querySelector('input[name="status"]:checked')?.value || st.status;
    const ep = s.el.querySelector('textarea[name="epitaph"]'); if (ep) st.epitaph = ep.value;
    const th0 = s.el.querySelector('input[name="ctheme"]:checked'); if (th0) st.theme = th0.value;
  };
  const s = stepSheet({
    title: `${icon('gear')} ${th('espace.char.settings', { name: c.name })}`, wide: true, render,
    handlers: {
      save: async (b, s2) => {
        read(s2);
        const patch = { shareGroup: st.shareGroup, shareGm: st.shareGm, status: st.status, theme: st.theme || null };
        if (st.status === 'dead') patch.epitaph = st.epitaph;
        const undoPatch = { shareGroup: c.shareGroup, shareGm: c.shareGm, status: c.status, theme: c.theme || null };
        s2.close(true);
        await patchCharMeta(ctx, c, patch, { label: t(st.status === 'dead' && c.status !== 'dead' ? 'espace.status.diedToast' : 'espace.char.saved', { name: c.name }), undoPatch });
      },
      delete: async (b, s2) => {
        if (!(await confirm(t('espace.char.deleteQ', { name: c.name }), { danger: true, ok: t('espace.char.delete') }))) return;
        s2.close(true);
        await api.del(ctx.path(`/characters/${c.id}`), { queue: false });
        store.patch(charsKey(ctx), (dd) => dd && ({ ...dd, items: dd.items.filter((x) => x.id !== c.id) }));
        if (ctx.cprefs?.activeCharacter === c.id) ctx.setCampaignPrefs({ activeCharacter: null });
        toast(t('espace.char.deleted', { name: c.name }));
        go(href({ cid: ctx.cid, view: 'moi' }));
      },
    },
  });
  s.el.addEventListener('change', (ev) => { if (ev.target.name === 'status') { read(s); s.redraw(); } });
  return s;
}

// ------------------------------------------------------------ portrait et photo de la fiche papier
function pickFile(accept = 'image/*', capture = '') {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; if (capture) inp.setAttribute('capture', capture);
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { res(inp.files?.[0] || null); inp.remove(); }, { once: true });
    inp.click();
    setTimeout(() => { if (inp.isConnected && !inp.files?.length) { /* sélection annulée : on laisse l'élément jusqu'au prochain clic */ } }, 60000);
  });
}
/** Envoie une photo de la fiche papier puis l'enregistre dans sheet.paperPhoto. */
export async function setPaperPhoto(ctx, c, file) {
  if (!file) return null;
  toast(t('espace.paper.sending'));
  const a = await uploadAsset(ctx, file, 'private');
  const cur = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === c.id) || c;
  return saveSheet(ctx, cur, { ...cur.sheet, paperPhoto: a.id }, t('espace.paper.label'));
}
export async function paperFlow(ctx, c) {
  if (c.sheet?.paperPhoto) {
    const s = openSheet({
      title: `${icon('paper')} ${th('espace.paper.title', { name: c.name })}`, cls: 'esp-full', wide: true,
      body: `<div class="esp-photo"><img src="${esc(assetUrl(ctx, c.sheet.paperPhoto))}" alt="${th('espace.paper.title', { name: c.name })}"></div>`,
      foot: `<button type="button" class="btn ghost danger" data-rm>${icon('trash')}<span>${th('espace.paper.remove')}</span></button><button type="button" class="btn" data-new>${icon('camera')}<span>${th('espace.paper.replace')}</span></button><button type="button" class="btn primary" data-close>${th('ui.close')}</button>`,
    });
    s.el.querySelector('[data-new]').onclick = async () => { s.close(); const f = await pickFile('image/*', 'environment'); if (f) await setPaperPhoto(ctx, c, f); };
    s.el.querySelector('[data-rm]').onclick = async () => {
      s.close();
      const cur = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === c.id) || c;
      const next = { ...cur.sheet }; delete next.paperPhoto;
      await saveSheet(ctx, cur, next, t('espace.paper.removed'));
    };
    return;
  }
  const f = await pickFile('image/*,application/pdf', 'environment');
  if (f) await setPaperPhoto(ctx, c, f);
}
export async function portraitFlow(ctx, c) {
  // 3.1 (VP3) : recadrage et gravure de la photo, retour au portrait dessiné (chargé à la demande)
  const { portraitSheet } = await import('./_portrait-recadrage.js');
  return portraitSheet(ctx, c);
}

// ------------------------------------------------------------ édition libre de la fiche (PUT …/sheet)
const ARMOR_LIST = () => Object.entries(ARMORS).map(([id, a]) => [id, termText(a.en, a.fr)]);
/** Formulaires d'édition par section : identity | abilities | skills | combat | weapons | masteries (4.2) | profs | notes. */
export async function editSheetFlow(ctx, c, section) {
  const s0 = c.sheet || {};
  const d = derive(s0);
  let fields = [];
  let title = '';
  if (section === 'identity') {
    title = t('espace.edit.identity');
    fields = [
      { id: 'name', label: t('espace.wiz.name'), value: s0.name || c.name, required: true, maxlength: 80, full: true },
      { id: 'species', label: t('espace.species'), type: 'select', value: getSpecies(s0.species)?.id || '', options: [['', '—'], ...SPECIES_LIST()] },
      { id: 'background', label: t('espace.background'), value: s0.background || '', maxlength: 80 },
      { id: 'alignment', label: t('espace.alignment'), value: s0.alignment || '', maxlength: 60 },
      { id: 'player', label: t('espace.player'), value: s0.player || '', maxlength: 60 },
    ];
  } else if (section === 'abilities') {
    title = t('espace.abilities');
    fields = ABILITIES.map((a) => ({ id: a.id, label: termText(a.en, a.fr), type: 'number', min: 1, max: 30, value: s0.abilities?.[a.id] ?? 10 }));
  } else if (section === 'combat') {
    title = t('espace.edit.combat');
    fields = [
      { id: 'acMode', label: t('espace.edit.acMode'), type: 'seg', value: d.acMode, options: [['auto', t('espace.edit.acAuto')], ['manual', t('espace.edit.acManual')]], full: true },
      { id: 'ac', label: t('espace.edit.acValue'), type: 'number', min: 0, max: 50, value: d.ac },
      { id: 'armor', label: t('espace.edit.armor'), type: 'select', value: s0.armor?.id || (s0.armor ? '__custom' : ''), options: [['', t('espace.edit.noArmor')], ...ARMOR_LIST(), ...(s0.armor && !s0.armor.id ? [['__custom', s0.armor.name || '?']] : [])] },
      { id: 'shield', label: t('espace.edit.shield'), type: 'checkbox', value: !!s0.shield },
      { id: 'acBonus', label: t('espace.edit.acBonus'), type: 'number', min: -10, max: 10, value: s0.acBonus || 0 },
      { id: 'hpMax', label: t('espace.hp.max'), type: 'number', min: 1, max: 999, value: s0.hp?.max || 1 },
      { id: 'speed', label: t('espace.speed'), type: 'number', min: 0, max: 200, value: s0.speed ?? 30, hint: t('espace.edit.feet') },
      { id: 'initBonus', label: t('espace.edit.initBonus'), type: 'number', min: -10, max: 20, value: s0.initBonus || 0 },
    ];
  } else if (section === 'profs') {
    title = t('espace.edit.profs');
    fields = [
      { id: 'languages', label: t('espace.languages'), value: (s0.languages || []).join(', '), full: true, hint: t('espace.edit.comma') },
      { id: 'feats', label: t('espace.feats'), value: (s0.feats || []).join(', '), full: true, hint: t('espace.edit.comma') },
    ];
  } else if (section === 'notes') {
    title = t('espace.edit.notes');
    fields = [{ id: 'notes', label: t('espace.edit.notes'), type: 'textarea', rows: 8, value: s0.notes || '', full: true }];
  }
  if (section === 'skills') return skillsFlow(ctx, c);
  if (section === 'weapons') return weaponsFlow(ctx, c);
  if (section === 'masteries') return masteriesFlow(ctx, c);
  const v = await ctx.form({ title, fields, ok: t('ui.save'), wide: section === 'combat' });
  if (!v) return null;
  const next = { ...s0 };
  if (section === 'identity') Object.assign(next, { name: v.name, species: v.species || s0.species || '', background: v.background, alignment: v.alignment, player: v.player });
  if (section === 'abilities') next.abilities = Object.fromEntries(ABILITIES.map((a) => [a.id, Math.max(1, Math.min(30, Number(v[a.id]) || 10))]));
  if (section === 'combat') {
    next.acMode = v.acMode === 'manual' ? 'manual' : 'auto';
    if (next.acMode === 'manual') next.ac = Number(v.ac) || 0;
    next.armor = v.armor === '__custom' ? s0.armor : v.armor ? { id: v.armor, name: ARMORS[v.armor].fr, base: ARMORS[v.armor].base, type: ARMORS[v.armor].type } : null;
    next.shield = v.shield ? 2 : 0;
    next.acBonus = Number(v.acBonus) || 0;
    next.hp = { ...(s0.hp || {}), max: Math.max(1, Number(v.hpMax) || 1), current: Math.min(s0.hp?.current ?? 1, Math.max(1, Number(v.hpMax) || 1)) };
    next.speed = Number(v.speed) || 0;
    next.initBonus = Number(v.initBonus) || 0;
  }
  if (section === 'profs') { next.languages = v.languages.split(',').map((x) => x.trim()).filter(Boolean); next.feats = v.feats.split(',').map((x) => x.trim()).filter(Boolean); }
  if (section === 'notes') next.notes = v.notes;
  return saveSheet(ctx, c, next, title);
}
function skillsFlow(ctx, c) {
  const s0 = c.sheet || {};
  const lv = (id) => Number(s0.skills?.[id] === true ? 1 : s0.skills?.[id] || 0);
  const s = openSheet({
    title: `${icon('star')} ${esc(termText('Skills', 'Compétences'))}`, wide: true,
    body: `<p class="muted">${th('espace.edit.skillsIntro')}</p><ul class="list esp-skedit">${SKILLS.map((k) => `<li data-key="sk-${k.id}"><span>${esc(termText(k.en, k.fr))} <small class="muted">${esc(abilityAbbr(k.ab))}</small></span>${seg('sk-' + k.id, [['0', '—'], ['1', t('espace.prof')], ['2', t('espace.expertise')]], lv(k.id), termText(k.en, k.fr))}</li>`).join('')}</ul>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${th('ui.save')}</button>`,
  });
  s.el.querySelector('[data-ok]').onclick = async () => {
    const skills = {};
    for (const k of SKILLS) { const v = Number(s.el.querySelector(`input[name="sk-${k.id}"]:checked`)?.value || 0); if (v) skills[k.id] = v; }
    s.close(true);
    await saveSheet(ctx, c, { ...s0, skills }, termText('Skills', 'Compétences'));
  };
}
function weaponsFlow(ctx, c) {
  const s0 = c.sheet || {};
  const list = (s0.weapons || []).map((w) => ({ ...w }));
  const row = (w, i) => `<fieldset class="esp-weapon" data-i="${i}" data-key="wp-${i}"><legend class="sr">${th('espace.atk.weapon')} ${i + 1}</legend>
    <div class="field"><label for="wn-${i}">${th('espace.atk.name')}</label><input id="wn-${i}" name="name" value="${esc(LANG() === 'en' ? w.nameEn || w.name || '' : w.name || w.nameEn || '')}" maxlength="60"></div>
    <div class="field"><label for="wd-${i}">${th('espace.atk.die')}</label><input id="wd-${i}" name="die" value="${esc(w.die || '1d6')}" maxlength="20" placeholder="1d8"></div>
    <div class="field"><label for="wa-${i}">${th('espace.atk.ability')}</label><select id="wa-${i}" name="ability">${[['str', abilityName('str')], ['dex', abilityName('dex')], ['finesse', t('espace.atk.finesse')], ...ABILITIES.filter((a) => !['str', 'dex'].includes(a.id)).map((a) => [a.id, abilityName(a.id)])].map(([v, l]) => `<option value="${v}"${(w.ability || 'str') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
    <div class="field"><label for="wb-${i}">${th('espace.atk.bonus')}</label><input id="wb-${i}" name="bonus" type="number" min="-5" max="10" value="${esc(w.bonus || 0)}"></div>
    <div class="field"><label for="wt-${i}">${th('espace.atk.type')}</label><input id="wt-${i}" name="type" value="${esc(w.type || '')}" maxlength="30"></div>
    <div class="field"><label for="wr-${i}">${th('espace.atk.range')}</label><input id="wr-${i}" name="range" value="${esc(w.range || '')}" maxlength="20"></div>
    <label class="check"><input type="checkbox" name="ranged"${w.ranged || /ammunition|munition/i.test(w.props || '') ? ' checked' : ''}><span>${th('espace.atk.ranged')}</span></label>
    <button type="button" class="btn ghost danger sm" data-rmw="${i}">${icon('trash')}<span>${th('espace.atk.remove')}</span></button></fieldset>`;
  const s = openSheet({
    title: `${icon('sword')} ${th('espace.atk.edit')}`, wide: true,
    body: `<p class="hint">${th('g1.atk.editHint')}</p><div class="stack esp-weapons">${list.map(row).join('') || `<p class="muted">${th('espace.atk.none')}</p>`}</div><button type="button" class="btn ghost" data-addw>${icon('plus')}<span>${th('espace.atk.add')}</span></button>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${th('ui.save')}</button>`,
  });
  // B-07 : la lecture garde toutes les lignes (index = data-i) ; les lignes sans nom ne sont écartées qu'à l'enregistrement
  const collect = (keepEmpty = false) => Array.from(s.el.querySelectorAll('fieldset.esp-weapon')).map((fs) => {
    const i = Number(fs.dataset.i);
    const w = list[i] || {};
    const name = fs.querySelector('[name="name"]').value.trim();
    const ranged = fs.querySelector('[name="ranged"]').checked;
    // nom vidé : la ligne reste vide (B-07), elle sera écartée à l'enregistrement
    return { ...w, id: w.id || 'w' + Date.now().toString(36) + i, ...(LANG() === 'en' ? { nameEn: name, name: name ? w.name || name : '' } : { name, nameEn: name ? w.nameEn || '' : '' }), die: fs.querySelector('[name="die"]').value.trim() || '1d4', ability: fs.querySelector('[name="ability"]').value, bonus: Number(fs.querySelector('[name="bonus"]').value) || 0, type: fs.querySelector('[name="type"]').value.trim(), range: fs.querySelector('[name="range"]').value.trim(), ranged };
  }).filter((w) => keepEmpty || w.name || w.nameEn);
  const redraw = () => { s.setBody(`<p class="hint">${th('g1.atk.editHint')}</p><div class="stack esp-weapons">${list.map(row).join('') || `<p class="muted">${th('espace.atk.none')}</p>`}</div><button type="button" class="btn ghost" data-addw>${icon('plus')}<span>${th('espace.atk.add')}</span></button>`); };
  s.el.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-addw]')) { const cur = collect(true); list.length = 0; list.push(...cur, { name: '', die: '1d6', ability: 'str', bonus: 0 }); redraw(); s.el.querySelector('fieldset.esp-weapon:last-of-type input')?.focus(); }
    const rm = ev.target.closest('[data-rmw]');
    if (rm) { const cur = collect(true); list.length = 0; list.push(...cur.filter((_, i) => i !== Number(rm.dataset.rmw))); redraw(); }
  });
  s.el.querySelector('[data-ok]').onclick = async () => { const weapons = collect(); s.close(true); await saveSheet(ctx, c, { ...s0, weapons }, t('espace.atk.edit')); };
}

/** Groupes de la liste des bottes d'arme (table « Weapons », SRD 5.2.1 p. 91). */
const BOTTES_TITRES = { 'simple-melee': ['Simple Melee Weapons', 'Armes courantes de corps à corps'], 'simple-ranged': ['Simple Ranged Weapons', 'Armes courantes à distance'],
  'martial-melee': ['Martial Melee Weapons', 'Armes de guerre de corps à corps'], 'martial-ranged': ['Martial Ranged Weapons', 'Armes de guerre à distance'] };
/**
 * 4.2 (bilan-fiche) : bottes d'arme (Weapon Mastery) de la fiche : armes permises par ses classes (cases à cocher), « N sur
 * M choisies », plafond = somme des weaponMasteryCount ; une clé inconnue des données (arme maison) reste listée et peut
 * être décochée. Le texte rappelle ce que chaque classe change après un repos long (SRD 5.2.1 : un choix pour le barbare
 * et le guerrier, p. 29 et 48 ; leurs choix pour le paladin, le rôdeur et le roublard, p. 54, 58 et 62) ; l'écran n'impose
 * pas le nombre de changements, il l'indique. Enregistré par saveSheet (une révision, « Annuler »).
 */
function masteriesFlow(ctx, c) {
  const s0 = c.sheet || {};
  const etat = bottesEtat(s0);
  let chosen = [...etat.initial];
  const masteryName = (m) => { const k = m ? knownTerm(m) : null; return k ? termText(k.en, k.fr) : String(m || ''); };
  const names = (swap) => etat.classes.filter((x) => x.swap === swap).map((x) => termText(x.en, x.fr)).join(', ');
  const rules = [names('one') ? th('bf.wm.ruleOne', { classes: names('one') }) : '', names('all') ? th('bf.wm.ruleAll', { classes: names('all') }) : ''].filter(Boolean);
  const box = (r) => {
    const on = chosen.includes(r.key);
    const off = bottesBloquee(etat, chosen, r.key);
    return `<label class="g2-pick${on ? ' on' : ''}${off ? ' off' : ''}" data-key="wm-${esc(r.key)}"><input type="checkbox" name="wm" value="${esc(r.key)}"${on ? ' checked' : ''}${off ? ' disabled' : ''}><span>${esc(termText(r.en, r.fr))}${r.mastery ? ` <small class="muted">${esc(masteryName(r.mastery))}</small>` : ''}${r.extra ? ` <small class="muted">${th('bf.wm.extra')}</small>` : ''}</span></label>`;
  };
  const groups = BOTTES_GROUPES.map((g) => [g, etat.rows.filter((r) => r.group === g)]).filter(([, rows]) => rows.length);
  const status = () => {
    const n = chosen.length;
    const ch = bottesChangements(etat, chosen);
    return `<b>${th('bf.wm.count', { n, m: etat.max })}</b>${n > etat.max ? ` · ${th('bf.wm.over', { n: n - etat.max })}` : ''}${ch ? ` · ${th('bf.wm.changes', { n: ch })}` : ''}${bottesTropDeChangements(etat, chosen) ? ` · ${th('bf.wm.tooMany')}` : ''}`;
  };
  const body = !etat.rows.length ? `<p class="muted">${th('bf.wm.none')}</p>`
    : `<p class="hint">${th('bf.wm.intro')}</p>${rules.length ? `<ul class="prose small" data-key="wm-rules">${rules.map((x) => `<li>${x}</li>`).join('')}<li class="muted">${th('bf.wm.ruleTable')}</li></ul>` : ''}
      <p class="small" data-key="wm-count" data-wm-count role="status">${status()}</p>
      ${groups.map(([g, rows]) => `<fieldset class="field" data-key="wm-g-${g}"><legend>${g === 'other' ? th('bf.wm.extraTitle') : esc(termText(...BOTTES_TITRES[g]))}</legend><div class="g2-picks" role="group">${rows.map(box).join('')}</div></fieldset>`).join('')}`;
  const s = openSheet({
    title: `${icon('sword')} ${esc(termText('Weapon Mastery', 'Bottes d’arme'))}`, wide: true, body,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button>${etat.rows.length ? `<button type="button" class="btn primary" data-ok>${th('ui.save')}</button>` : ''}`,
  });
  // mise à jour sur place (le focus reste sur la case touchée) : cases cochées, cases hors d'atteinte, compte
  s.el.addEventListener('change', (ev) => {
    const inp = ev.target.closest('input[name="wm"]');
    if (!inp) return;
    chosen = bottesBascule(etat, chosen, inp.value, inp.checked);
    for (const x of s.el.querySelectorAll('input[name="wm"]')) {
      const on = chosen.includes(x.value), off = bottesBloquee(etat, chosen, x.value);
      x.checked = on; x.disabled = off;
      x.closest('.g2-pick')?.classList.toggle('on', on); x.closest('.g2-pick')?.classList.toggle('off', off);
    }
    const st = s.el.querySelector('[data-wm-count]');
    if (st) st.innerHTML = status();
  });
  const ok = s.el.querySelector('[data-ok]');
  if (ok) ok.onclick = async () => { const masteries = bottesSuivantes(etat, chosen, s0); s.close(true); await saveSheet(ctx, c, { ...s0, masteries }, termText('Weapon Mastery', 'Bottes d’arme')); };
}

// ------------------------------------------------------------ états (tous les états du SRD, épuisement)
export function conditionsFlow(ctx, c) {
  const render = () => {
    const cur = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === c.id) || c;
    const on = new Set((cur.sheet?.conditions || []).map((x) => x.id));
    const exh = cur.sheet?.exhaustion || 0;
    return `<p class="muted">${th('espace.cond.intro')}</p><div class="chips esp-conds">${CONDITIONS.map((k) => `<button type="button" class="chip${on.has(k.id) ? ' on' : ''}" aria-pressed="${on.has(k.id)}" data-sa="cond" data-id="${k.id}"${peekCond(ctx, k.id)}>${esc(termText(k.en, k.fr))}</button>`).join('')}</div>
      <div class="row between esp-exh"><span><b>${esc(termText('Exhaustion', 'Épuisement'))}</b> ${exh} / 6</span><span class="esp-stepper"><button type="button" class="iconbtn bordered" data-sa="exh" data-d="-1" aria-label="${th('espace.cond.exhLess')}"${exh <= 0 ? ' disabled' : ''}>${icon('minus')}</button><button type="button" class="iconbtn bordered" data-sa="exh" data-d="1" aria-label="${th('espace.cond.exhMore')}"${exh >= 6 ? ' disabled' : ''}>${icon('plus')}</button></span></div>`;
  };
  stepSheet({
    title: `${icon('bolt')} ${th('espace.cond.title', { name: c.name })}`, render,
    handlers: {
      cond: async (b, s) => { b.disabled = true; await act(ctx, c, 'condition', { id: b.dataset.id }); s.redraw(); },
      exh: async (b, s) => { await act(ctx, c, 'exhaustion', { delta: Number(b.dataset.d) }); s.redraw(); },
    },
  });
}

// ------------------------------------------------------------ ressource suivie personnalisée (suivi léger)
export async function resourceAddFlow(ctx, c) {
  const v = await ctx.form({
    title: t('espace.res.addTitle'),
    fields: [
      { id: 'name', label: t('espace.res.name'), required: true, autofocus: true, maxlength: 60, placeholder: t('espace.res.namePh') },
      { id: 'max', label: t('espace.res.max'), type: 'number', min: 1, max: 99, value: 1, required: true },
      { id: 'recover', label: t('espace.res.recharge'), type: 'select', value: 'long', options: [['long', termText('Long Rest', 'Repos long')], ['short', termText('Short Rest', 'Repos court')], ['short1', t('espace.res.short1')], ['none', t('espace.res.manual')]] },
    ],
    ok: t('dash.add'),
  });
  if (!v) return null;
  return act(ctx, c, 'setResource', { name: v.name, max: v.max, recover: v.recover });
}

// ------------------------------------------------------------ bourse
export async function moneyFlow(ctx, c, mode = 'gain') {
  const units = COINS.map((x) => [x.id, x[LANG()]]);
  if (mode === 'convert') {
    const v = await ctx.form({
      title: t('espace.money.convert'),
      fields: [{ id: 'amount', label: t('espace.money.amount'), type: 'number', min: 1, required: true, autofocus: true }, { id: 'from', label: t('espace.money.from'), type: 'select', value: 'sp', options: units }, { id: 'to', label: t('espace.money.to'), type: 'select', value: 'gp', options: units }],
      ok: t('espace.money.convertGo'),
    });
    return v ? act(ctx, c, 'convert', v) : null;
  }
  const v = await ctx.form({
    title: t(mode === 'gain' ? 'espace.money.gain' : 'espace.money.pay'),
    fields: [{ id: 'amount', label: t('espace.money.amount'), type: 'number', min: 1, required: true, autofocus: true }, { id: 'unit', label: t('espace.money.unit'), type: 'seg', value: 'gp', options: units }, { id: 'reason', label: t('espace.money.reason'), maxlength: 80 }],
    ok: t(mode === 'gain' ? 'espace.money.gainGo' : 'espace.money.payGo'),
  });
  if (!v) return null;
  return act(ctx, c, 'money', { amount: mode === 'gain' ? v.amount : -v.amount, unit: v.unit || 'gp', reason: v.reason || '' }, { sound: mode === 'gain' ? 'ok' : 'tap' });
}

// ------------------------------------------------------------ objets
/** Ajout ou modification d'un objet : éditeur complet des objets v2 (chantier G1, _g1-flows.js). */
export function itemEditFlow(ctx, c, it) { return itemEditor(ctx, c, it || null); }

// ------------------------------------------------------------ branchements
// 4.0 (poids-2) : points d'accroche (hooks), actions globales et avis « objet inconnu reçu » : _fiche-parcours.js (dans
// le noyau), qui charge ce module au premier geste.
export const ACTIONS = {
  'esp-new-char': (el, ctx) => newCharacterWizard(ctx),
  'esp-hp': (el, ctx) => { const c = (store.get(charsKey(ctx))?.items || []).find((x) => x.id === el.dataset.id); if (c) hpFlow(ctx, c, el.dataset.k); },
};

export { patchChar, choose, setUserPrefs, classLine as charClassLine };
