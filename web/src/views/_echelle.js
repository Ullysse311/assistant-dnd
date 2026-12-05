/* Mise à l'échelle d'un monstre et FP estimé (MJ, fiche d'un monstre dans les Règles) : la logique est dans
   _mj-scale.js. « Adapter à un autre FP » ouvre une feuille (FP visé, avant/après, noms) qui crée un monstre maison en
   brouillon ; une fiche de monstre maison montre au MJ le FP estimé par le Grimoire. */
import { sheet } from '../core/dom.js';
import { esc } from '../core/util.js';
import { srdApi } from '../core/ruleset.js';
import { useRefData } from './_outils.js';
import { CR_LIST, XP_BY_CR, crText, crIndex, benchmarks, estimateCr, scaleMonster } from './_mj-scale.js';

const monstersOf = (ctx) => useRefData(ctx, 'srd-monstres.json').data || null;

/** Outils du MJ sous la fiche d'un monstre : FP estimé (monstre maison) et bouton « Adapter à un autre FP ». */
export function scaleTools(ctx, id, x, { homebrew = false } = {}) {
  const { th, icon } = ctx;
  const list = monstersOf(ctx);
  let est = '';
  if (homebrew && list) {
    const e = estimateCr(x, benchmarks(list));
    if (e) {
      const parts = th(e.off == null ? 'sc.estDef' : 'sc.estBoth', { def: crText(e.def), off: crText(e.off) });
      est = `<p class="small sc-est" data-key="sc-est">${icon('mjSwords')} ${th('sc.estimate', { cr: crText(e.cr) })} <span class="muted">(${parts}${String(e.cr) !== String(x.cr) ? ` · ${th('sc.chosen', { cr: crText(x.cr) })}` : ''})</span></p>`;
    }
  }
  return `<div class="row wrap sc-tools" data-key="sc-tools">${est}<button type="button" class="btn sm" data-a="reg-scale" data-id="${esc(id)}"${list ? '' : ' disabled'}>${icon('mjWand')}<span>${th('sc.open')}</span></button></div>`;
}

const fmtDpr = (ctx, v) => (v == null ? '—' : ctx.fmtNum(v));
function compare(ctx, r) {
  const { th } = ctx;
  const row = (label, a, b) => `<tr><th scope="row">${label}</th><td>${a}</td><td><b>${b}</b></td></tr>`;
  const L = (en, fr) => ctx.term(en, fr, { bold: false });
  const B = r.before, A = r.after;
  return `<table class="sc-table" data-key="sc-compare"><thead><tr><th scope="col"><span class="sr">${th('sc.stat')}</span></th><th scope="col">${th('sc.before')}</th><th scope="col">${th('sc.after')}</th></tr></thead><tbody>
    ${row(L('Challenge Rating', 'Facteur de puissance'), `${esc(crText(B.cr))} · ${ctx.fmtNum(B.xp)} XP`, `${esc(crText(A.cr))} · ${ctx.fmtNum(A.xp)} XP`)}
    ${row(L('Armor Class', 'Classe d’armure'), esc(B.ac ?? '—'), esc(A.ac ?? '—'))}
    ${row(L('Hit Points', 'Points de vie'), `${esc(B.hp ?? '—')}`, `${esc(A.hp ?? '—')} <span class="small muted">(${esc(r.data.hd)})</span>`)}
    ${B.atk != null ? row(L('Attack Bonus', 'Bonus d’attaque'), `+${esc(B.atk)}`, `+${esc(A.atk)}`) : ''}
    ${B.dc != null ? row(L('Save DC', 'DD de sauvegarde'), esc(B.dc), esc(A.dc)) : ''}
    ${row(th('sc.dpr'), fmtDpr(ctx, B.dpr), fmtDpr(ctx, A.dpr))}
    ${row(L('Proficiency Bonus', 'Bonus de maîtrise'), `+${esc(B.pb)}`, `+${esc(A.pb)}`)}
  </tbody></table>`;
}

/** Feuille « Adapter à un autre FP » : crée un monstre maison (brouillon) et ouvre sa fiche. */
export async function openScale(ctx, id) {
  const { t, th, icon } = ctx;
  const rec = ctx.store.get(srdApi(`/monstre/${encodeURIComponent(id)}`))?.item;
  const list = monstersOf(ctx);
  if (!rec || !list) return;
  const bench = benchmarks(list);
  const from = crIndex(rec.cr);
  let to = Math.min(CR_LIST.length - 1, from + (from < 4 ? 1 : 3));
  const nameEn = (cr) => `${rec.n} (${t('sc.suffixEn', { cr: crText(cr) })})`;
  const nameFr = (cr) => (rec.fr ? `${rec.fr} (${t('sc.suffixFr', { cr: crText(cr) })})` : '');
  const s = sheet({
    title: `${icon('mjWand')} ${th('sc.title', { name: ctx.termText(rec.n, rec.fr) })}`,
    wide: true,
    body: `<p class="hint">${th('sc.hint')}</p>
      <label class="field"><span>${th('sc.target')}</span><select id="sc-cr" data-key="sc-cr">${CR_LIST.map((c, i) => `<option value="${i}"${i === to ? ' selected' : ''}${i === from ? ' disabled' : ''}>${esc(t('sc.crOpt', { cr: crText(c), xp: ctx.fmtNum(XP_BY_CR[c]) }))}</option>`).join('')}</select></label>
      <div data-key="sc-preview" aria-live="polite"></div>
      <label class="field"><span>${th('sc.nameEn')}</span><input type="text" id="sc-n" maxlength="120" value="${esc(nameEn(CR_LIST[to]))}"></label>
      <label class="field"><span>${th('sc.nameFr')}</span><input type="text" id="sc-fr" maxlength="120" value="${esc(nameFr(CR_LIST[to]))}"></label>
      <p class="small muted">${th('sc.draft')}</p><p class="form-err bad small" role="alert"></p>`,
    foot: `<button type="button" class="btn" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('plus')}<span>${th('sc.create')}</span></button>`,
  });
  const $ = (sel) => s.el.querySelector(sel);
  let touched = false;
  const preview = () => { $('[data-key="sc-preview"]').innerHTML = compare(ctx, scaleMonster(rec, CR_LIST[to], bench)); };
  preview();
  s.el.addEventListener('input', (ev) => { if (ev.target.id === 'sc-n' || ev.target.id === 'sc-fr') touched = true; });
  s.el.addEventListener('change', (ev) => {
    if (ev.target.id !== 'sc-cr') return;
    to = Number(ev.target.value);
    if (!touched) { $('#sc-n').value = nameEn(CR_LIST[to]); $('#sc-fr').value = nameFr(CR_LIST[to]); }
    preview();
  });
  $('[data-ok]').onclick = async () => {
    const n = $('#sc-n').value.trim();
    if (!n) { $('.form-err').textContent = t('ui.required', { label: t('sc.nameEn') }); $('#sc-n').focus(); return; }
    const btn = $('[data-ok]');
    btn.disabled = true;
    try {
      const r = scaleMonster(rec, CR_LIST[to], bench, { n, fr: $('#sc-fr').value.trim() });
      const res = await ctx.api.post(ctx.path('/homebrew'), { kind: 'monstre', data: r.data, published: false }, { queue: false });
      ctx.store.invalidate(ctx.path('/homebrew'));
      ctx.store.invalidate(ctx.path('/reference'));
      s.close();
      ctx.toast(t('sc.created', { name: n }), { type: 'ok' });
      ctx.go(ctx.href({ cid: ctx.cid, view: 'regles', id: 'monstre', rest: [res.ref] }));
    } catch (e) {
      btn.disabled = false;
      $('.form-err').textContent = e.message;
    }
  };
  return s;
}

export const scaleActions = {
  'reg-scale': (el, ctx) => openScale(ctx, el.dataset.id),
};
