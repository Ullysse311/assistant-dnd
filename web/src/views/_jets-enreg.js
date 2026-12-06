/* Jets enregistrés (2.3, lot « Soirée de jeu », J6). Fichier « _ » : pas une vue.
   Formules avec références à la fiche (@dex, @maitrise, @roublard…), calculées au moment du jet (shared/savedrolls.js) ;
   enregistrées dans la fiche (actions rollSave / rollRemove du moteur). Dans Dés (carte « Mes jets enregistrés ») et
   dans Mon tour (rangée compacte). Le jet passe par rollDice (_espace.js) : dés physiques, Chance, visibilité,
   écran de table comme les autres jets. */
import { registerGlobalActions } from '../core/actions.js';
import { store } from '../core/store.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { sheet, toast, confirm } from '../core/dom.js';
import { esc } from '../core/util.js';
import { app } from '../core/app.js';
import { act, rollDice, rollVis } from './_espace.js';
import { derive } from '../../../shared/rules/character.js';
import { resolveExpr, rollPresets, REF_CHIPS, ROLL_KINDS, ROLL_LIMITS } from '../../../shared/savedrolls.js';

const charsKey = (cid) => `/api/campaigns/${cid}/characters`;
const safeDerive = (s) => { try { return derive(s); } catch (e) { return null; } };
const lang = () => (app.ctx()?.lang === 'en' ? 'en' : 'fr');
const KIND_ICON = { check: 'd20', attack: 'sword', damage: 'flame', other: 'dice' };
const freshChar = (ctx, id) => (store.get(charsKey(ctx.cid))?.items || []).find((c) => c.id === id) || (ctx.character?.id === id ? ctx.character : null);

/** Détail d'une formule pour une fiche : « 1d20+7 (Dextérité +4, Maîtrise +3) » ; null si illisible. */
export function explain(formula, d, lg = lang()) {
  try {
    const r = resolveExpr(formula, d, lg);
    const why = r.parts.map((p) => `${lg === 'en' ? p.en : p.fr} ${p.value >= 0 ? '+' : '−'}${Math.abs(p.value)}`).join(', ');
    return { expr: r.expr, why };
  } catch (e) { return { error: e.message }; }
}

/** Boutons des jets d'un personnage (compact : rangée de puces pour Mon tour). */
export function savedRollsHtml(ctx, char, { compact = false, key = 'sr' } = {}) {
  if (!char?.sheet) return '';
  const mine = char.mine || char.access === 'owner';
  const rolls = Array.isArray(char.sheet.rolls) ? char.sheet.rolls : [];
  const d = safeDerive(char.sheet);
  if (!d) return '';
  const cid = esc(char.id);
  const btn = (r) => {
    const x = explain(r.expr, d);
    return `<button type="button" class="chip sr-roll${compact ? '' : ' lg'}" data-a="sr-roll" data-char="${cid}" data-id="${esc(r.id)}"${x.error ? ' aria-disabled="true"' : ''} title="${esc(x.error || `${x.expr}${x.why ? ` (${x.why})` : ''}`)}">${icon(KIND_ICON[r.kind] || 'dice')}<span>${esc(r.name)}</span>${compact ? '' : ` <span class="num sr-expr">${esc(x.error ? '?' : x.expr)}</span>`}</button>`;
  };
  if (compact) {
    if (!rolls.length) return '';
    return `<div class="sr-row" data-key="${esc(key)}"><b class="small">${th('sr.mine')}</b><div class="chips sr-chips">${rolls.map(btn).join('')}</div></div>`;
  }
  const list = rolls.length ? `<div class="chips sr-chips" data-key="${esc(key)}-list">${rolls.map(btn).join('')}</div>` : `<p class="muted small">${th('sr.none')}</p>`;
  const tools = mine ? `<div class="row"><button type="button" class="btn sm" data-a="sr-new" data-char="${cid}">${icon('plus')}<span>${th('sr.new')}</span></button>${rolls.length ? `<button type="button" class="btn sm ghost" data-a="sr-manage" data-char="${cid}">${icon('edit')}<span>${th('sr.manage')}</span></button>` : ''}</div>` : '';
  return `<section class="card sr-card" data-key="${esc(key)}" aria-labelledby="${esc(key)}-h"><div class="card-h"><h2 id="${esc(key)}-h">${icon('spBook')}<span>${th('sr.title', { name: char.name })}</span></h2></div>
    <p class="hint">${th('sr.hint')}</p>${list}${tools}</section>`;
}

/** Jet enregistré prêt à lancer : { char, roll, expr, label } (formule calculée maintenant) ; null et avertissement sinon. */
export function savedRollFor(ctx, charId, rollId) {
  const char = freshChar(ctx, charId);
  const r = char?.sheet?.rolls?.find((x) => x.id === rollId);
  if (!r) return null;
  const d = safeDerive(char.sheet);
  const x = d ? explain(r.expr, d) : { error: t('sr.err') };
  if (x.error) { toast(x.error, { type: 'warn' }); return null; }
  return { char, roll: r, expr: x.expr, label: x.why ? `${r.name} · ${x.why}` : r.name };
}

/** Lance un jet enregistré : la formule est calculée maintenant, d'après la fiche à jour. */
async function rollSaved(ctx, char, r) {
  const d = safeDerive(char.sheet);
  const x = d ? explain(r.expr, d) : { error: t('sr.err') };
  if (x.error) { toast(x.error, { type: 'warn' }); return null; }
  const kind = r.kind === 'attack' || r.kind === 'check' ? r.kind : r.kind === 'damage' ? 'damage' : undefined;
  const d20 = /(^|[+-])1?d20\b/.test(x.expr);
  const label = (x.why ? `${r.name} · ${x.why}` : r.name).slice(0, 120);
  return rollDice(ctx, x.expr, label, { characterId: char.id, visibility: rollVis(ctx), ...(kind && (d20 || kind === 'damage') ? { kind, ...(d20 && kind !== 'damage' ? { sheet: char.sheet } : {}) } : {}), nature: r.kind === 'other' ? undefined : r.kind });
}

/** Feuille « Nouveau jet » / « Modifier » : nom, formule (références à toucher), nature, aperçu calculé, suggestions. */
function openEditor(ctx, char, cur = null) {
  const lg = lang();
  const d = safeDerive(char.sheet);
  const presets = d ? rollPresets(d) : [];
  const chips = REF_CHIPS.map((c) => `<button type="button" class="chip esp-sm" data-sr-ref="${esc(c.ref[lg])}" title="${esc(lg === 'en' ? c.en : c.fr)}">${esc(c.ref[lg])}</button>`).join('')
    + (d?.classes || []).map((c) => { const ref = `@${(lg === 'en' ? c.en : c.fr).toLowerCase().replace(/\s+/g, '')}`; return `<button type="button" class="chip esp-sm" data-sr-ref="${esc(ref)}" title="${esc(t('sr.classLevel', { cls: lg === 'en' ? c.en : c.fr }))}">${esc(ref)}</button>`; }).join('');
  const kinds = ROLL_KINDS.map((k) => `<option value="${k}"${(cur?.kind || 'other') === k ? ' selected' : ''}>${th('sr.kind.' + k)}</option>`).join('');
  const sug = !cur && presets.length ? `<div class="sr-presets"><b class="small">${th('sr.presets')}</b><div class="chips">${presets.map((p) => `<button type="button" class="chip esp-dashed" data-sr-preset="${esc(p.key)}">${esc(p.name[lg])}</button>`).join('')}</div></div>` : '';
  const s = sheet({
    title: th(cur ? 'sr.edit' : 'sr.new'),
    cls: 'sr-sheet',
    body: `${sug}<label class="field"><span>${th('sr.name')}</span><input id="sr-name" type="text" maxlength="${ROLL_LIMITS.name}" value="${esc(cur?.name || '')}" placeholder="${th('sr.namePh')}" autocomplete="off"></label>
      <label class="field"><span>${th('sr.expr')}</span><input id="sr-expr" type="text" maxlength="${ROLL_LIMITS.expr}" value="${esc(cur?.expr || '')}" placeholder="${esc(lg === 'en' ? '1d20+@dex+@pb' : '1d20+@dex+@maitrise')}" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
      <div class="chips sr-refs" role="group" aria-label="${th('sr.refs')}">${chips}</div>
      <p class="small sr-preview" id="sr-preview" aria-live="polite"></p>
      <label class="field"><span>${th('sr.kind')}</span><select id="sr-kind">${kinds}</select></label>
      <p class="hint">${th('sr.syntax')}</p>`,
    foot: `${cur ? `<button type="button" class="btn ghost danger" data-sr-del="1">${icon('trash')}<span>${th('sr.delete')}</span></button>` : ''}<button type="button" class="btn" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-sr-save="1">${icon('check')}<span>${th('sr.save')}</span></button>`,
    onMount: (api2) => {
      const el = api2.el;
      const name = el.querySelector('#sr-name'), expr = el.querySelector('#sr-expr'), kind = el.querySelector('#sr-kind'), prev = el.querySelector('#sr-preview');
      // Nature devinée tant que la personne n'y a pas touché : un d20, c'est un test.
      let kindSet = !!cur;
      kind.addEventListener('change', () => { kindSet = true; });
      const refresh = () => {
        if (!kindSet) kind.value = /d20(?!\d)/i.test(expr.value) ? 'check' : 'other';
        if (!expr.value.trim()) { prev.textContent = ''; prev.classList.remove('warn'); return; }
        const x = d ? explain(expr.value, d, lg) : { error: t('sr.err') };
        prev.textContent = x.error ? x.error : t('sr.preview', { expr: x.expr, why: x.why || t('sr.noRef') });
        prev.classList.toggle('warn', !!x.error);
      };
      expr.addEventListener('input', refresh);
      refresh();
      el.addEventListener('click', async (e) => {
        const ref = e.target.closest('[data-sr-ref]');
        if (ref) {
          const v = expr.value; const at = expr.selectionStart ?? v.length;
          const ins = `${at > 0 && !/[\s+(-]$/.test(v.slice(0, at)) ? '+' : ''}${ref.dataset.srRef}`;
          expr.value = v.slice(0, at) + ins + v.slice(at);
          expr.focus(); expr.setSelectionRange(at + ins.length, at + ins.length);
          refresh();
          return;
        }
        const pr = e.target.closest('[data-sr-preset]');
        if (pr) {
          const p = presets.find((x) => x.key === pr.dataset.srPreset);
          if (p) { name.value = p.name[lg]; expr.value = p.expr[lg]; kind.value = p.kind; kindSet = true; refresh(); }
          return;
        }
        if (e.target.closest('[data-sr-del]')) {
          if (!(await confirm(t('sr.deleteConfirm', { name: cur.name }), { danger: true, ok: t('sr.delete') }))) return;
          const r = await act(ctx, char, 'rollRemove', { id: cur.id });
          if (r) api2.close(true);
          return;
        }
        if (e.target.closest('[data-sr-save]')) {
          const n = name.value.trim(); const f = expr.value.trim();
          if (!n) { name.focus(); toast(t('sr.needName'), { type: 'warn' }); return; }
          const x = d ? explain(f, d, lg) : { error: t('sr.err') };
          if (!f || x.error) { expr.focus(); toast(x.error || t('sr.needExpr'), { type: 'warn' }); return; }
          const r = await act(ctx, char, 'rollSave', { ...(cur ? { id: cur.id } : {}), name: n, expr: f, kind: kind.value });
          if (r) { api2.close(true); toast(t('sr.saved', { name: n }), { type: 'ok' }); }
        }
      });
    },
  });
  setTimeout(() => s.el.querySelector('#sr-name')?.focus(), 40);
  return s;
}

/** Feuille « Gérer » : la liste, chaque jet à modifier. */
function openManage(ctx, char) {
  const rolls = char.sheet?.rolls || [];
  const d = safeDerive(char.sheet);
  const s = sheet({
    title: th('sr.manage'),
    body: `<ul class="list sr-manage">${rolls.map((r) => { const x = d ? explain(r.expr, d) : { error: '?' }; return `<li data-key="srm-${esc(r.id)}"><span class="grow"><span class="t">${esc(r.name)}</span><br><span class="s num">${esc(r.expr)}${x.error ? '' : ` → ${esc(x.expr)}`}</span></span><button type="button" class="btn sm" data-sr-edit="${esc(r.id)}">${icon('edit')}<span>${th('sr.edit')}</span></button></li>`; }).join('')}</ul>`,
    onMount: (api2) => api2.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sr-edit]');
      if (!b) return;
      const r = rolls.find((x) => x.id === b.dataset.srEdit);
      api2.close(true);
      if (r) setTimeout(() => openEditor(ctx, freshChar(ctx, char.id) || char, r), 180);
    }),
  });
  return s;
}

registerGlobalActions({
  'sr-roll': async (el, ctx) => {
    const char = freshChar(ctx, el.dataset.char);
    const r = char?.sheet?.rolls?.find((x) => x.id === el.dataset.id);
    if (!r) return;
    el.disabled = true;
    try { await rollSaved(ctx, char, r); } finally { el.disabled = false; }
  },
  'sr-new': (el, ctx) => { const char = freshChar(ctx, el.dataset.char); if (char) openEditor(ctx, char); },
  'sr-manage': (el, ctx) => { const char = freshChar(ctx, el.dataset.char); if (char) openManage(ctx, char); },
});
