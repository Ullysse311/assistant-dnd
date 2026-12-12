/* Intermèdes entre les sorties (2.4, lot 3, J1), onglet de l'espace Marches.
   Joueur : « Déclarer un intermède » pour un de ses personnages (fabriquer, apprendre un outil ou une langue,
   travailler, chercher des rumeurs, faire des achats chez un marchand du MJ, autre), avec une durée en jours de jeu et
   l'estimation du coût ou du gain selon la version de règles ; il suit ses demandes, continue un projet en cours
   (fabrication, formation) ou retire une demande. MJ : la liste « À valider » de tous les joueurs ; « Valider » ouvre
   l'ajustement (jours, coût, gain, note ; rumeurs à écrire ; terminer le projet), « Refuser » demande une note ; il
   règle les valeurs de la campagne (coûts, durées). Le serveur applique les effets (services/downtime.js). */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { play } from '../core/sound.js';
import { DT_ACTIVITIES, DT_LIMITS, DT_RULE_KEYS, DT_RULE_BOUNDS, DT_SOURCES, dtRules, craftPlan, stepMoney, dtProgress, dtTitle, hasProgress, craftTools, knowsTool, knowsLanguage } from '../../../shared/downtime.js';
import { TOOLS } from '../../../shared/rules/tools.js';
import { LANGUAGES } from '../../../shared/rules/creation.js';
import { moneyText } from './_registres-logic.js';
import { srdItems, srdMatch } from './_fiche-rendus.js';
import { srdItemArgs, srdSearch } from './_g1-logic.js';
import { listCp, remaining } from './_marchand-logic.js';
import { charsKey, choose, patchChar } from './_espace.js';
import { head, skel, errBox, isGm, memberName, refreshEntries } from './_mj.js';

export const DT_KEY = (ctx) => ctx.path('/entries?type=downtime&limit=200&full=1');
const SHOPS_KEY = (ctx) => ctx.path('/entries?type=shop&limit=50&full=1');
const ICON = { craft: 'hammer', learn: 'book', work: 'coin', rumors: 'chat', shop: 'bag', other: 'feather' };
const money = (cp) => moneyText(cp, getLang());
const lang = () => (getLang() === 'en' ? 'en' : 'fr');
const rulesOf = (ctx) => dtRules(ctx.campaign?.settings || {});
const myChars = (ctx) => (store.get(charsKey(ctx))?.items || []).filter((c) => c.mine && c.status === 'active' && c.access !== 'read');
const nameIn = (o) => (lang() === 'en' ? o?.nameEn || o?.name : o?.name || o?.nameEn) || '';
const toolName = (id) => (TOOLS[id] ? (lang() === 'en' ? TOOLS[id].en : TOOLS[id].fr) : id);

// ------------------------------------------------------------ cartes
function statusPill(d) {
  const cls = { pending: 'warn', progress: '', done: 'ok', rejected: 'bad', cancelled: '' }[d.status] || '';
  return `<span class="pill ${cls}">${th('dt.st.' + (d.status || 'pending'))}</span>`;
}
function moneyLine(d) {
  const parts = [];
  if (d.costCp) parts.push(th('dt.costIs', { v: money(d.costCp) }));
  if (d.earnedCp) parts.push(th('dt.earnIs', { v: money(d.earnedCp) }));
  return parts.join(' · ');
}
function detailLine(ctx, d) {
  switch (d.activity) {
    case 'craft': return [d.tool ? th('dt.withTool', { tool: nameIn(d.tool) }) : '', d.helpers ? th('dt.helpersN', { n: d.helpers }) : '', d.recipe === 'scroll' && d.spell ? esc(d.spell) : ''].filter(Boolean).join(' · ');
    case 'work': return esc(d.job || '');
    case 'shop': return (d.buy || []).map((x) => `${esc(nameIn(x))} ×${x.qty}`).join(', ');
    default: return '';
  }
}
function card(ctx, e, { gm }) {
  const d = e.data || {};
  const p = dtProgress(d);
  const mine = e.ownerId === ctx.me?.id;
  const bar = p.need !== null ? `<div class="dt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${p.need}" aria-valuenow="${p.done}" aria-label="${th('dt.progressAria', { done: p.done, need: p.need })}"><i style="width:${p.pct}%"></i></div><small class="muted">${th('dt.progress', { done: p.done, need: p.need })}</small>` : '';
  const ask = d.status === 'pending' ? `<p class="dt-ask">${th('dt.asks', { n: d.ask })}${moneyLine(d) ? ` · ${moneyLine(d)}` : ''}</p>` : '';
  const last = Array.isArray(d.log) && d.log.length ? d.log[d.log.length - 1] : null;
  const gmNote = d.gmNote ? `<p class="dt-gmnote">${th('dt.gmSays', { note: d.gmNote })}</p>` : '';
  const lastLine = last && last.decision === 'approved' && d.status !== 'pending' ? `<small class="muted">${th('dt.lastStep', { n: last.days })}${last.costCp ? ` · −${esc(money(last.costCp))}` : ''}${last.earnedCp ? ` · +${esc(money(last.earnedCp))}` : ''}</small>` : '';
  const btns = [];
  if (gm && d.status === 'pending') btns.push(`<button type="button" class="btn sm primary" data-a="dt-ok" data-id="${esc(e.id)}">${th('dt.approve')}</button>`, `<button type="button" class="btn sm" data-a="dt-no" data-id="${esc(e.id)}">${th('dt.reject')}</button>`);
  if (mine && d.status === 'progress') btns.push(`<button type="button" class="btn sm primary" data-a="dt-more" data-id="${esc(e.id)}">${th('dt.resume')}</button>`);
  if (mine && d.status === 'pending') btns.push(`<button type="button" class="btn sm ghost" data-a="dt-cancel" data-id="${esc(e.id)}">${th('dt.cancel')}</button>`);
  return `<li class="dt-card" data-key="dt-${esc(e.id)}">
    <div class="row between dt-top"><span class="dt-t">${ctx.icon(ICON[d.activity] || 'feather')}<b>${esc(dtTitle(d, lang()))}</b></span>${statusPill(d)}</div>
    <small class="muted">${esc(d.characterName || '')}${gm && !mine ? ` · ${esc(memberName(ctx, e.ownerId))}` : ''}</small>
    ${detailLine(ctx, d) ? `<p class="dt-detail">${detailLine(ctx, d)}</p>` : ''}
    ${e.body ? `<p class="dt-note">${esc(e.body)}</p>` : ''}
    ${ask}${bar}${lastLine}${gmNote}
    ${btns.length ? `<div class="row wrap dt-btns">${btns.join('')}</div>` : ''}
  </li>`;
}
function section(ctx, key, title, list, o) {
  if (!list.length) return '';
  return `<section class="card dt-sec" data-key="${key}"><h2 class="h3">${esc(title)} <small>${list.length}</small></h2><ul class="dt-list">${list.map((e) => card(ctx, e, o)).join('')}</ul></section>`;
}

// ------------------------------------------------------------ réglages du MJ
function rulesCard(ctx) {
  const r = rulesOf(ctx);
  const src = DT_SOURCES[r.edition];
  const val = (k) => (k.endsWith('Cp') ? money(r[k]) : String(r[k]));
  const rows = DT_RULE_KEYS.map((k) => `<li><span>${th('dt.rule.' + k)}</span><b>${esc(val(k))}</b><small class="muted">${th(r.custom.includes(k) ? 'dt.src.gm' : src[k] === 'rules' ? (r.edition === '2014' ? 'dt.src.srd51' : 'dt.src.srd52') : 'dt.src.house')}</small></li>`).join('');
  return `<details class="card dt-rules" data-key="dt-rules"><summary><b>${th('dt.rules.title')}</b> <small class="muted">${th(r.edition === '2014' ? 'dt.rules.ed2014' : 'dt.rules.ed2024')}</small></summary>
    <p class="hint">${th(r.edition === '2014' ? 'dt.rules.hint2014' : 'dt.rules.hint2024')}</p>
    <ul class="dt-rlist">${rows}</ul>
    <div class="row wrap"><button type="button" class="btn sm" data-a="dt-rules-edit">${ctx.icon('edit')}<span>${th('dt.rules.edit')}</span></button>${r.custom.length ? `<button type="button" class="btn sm ghost" data-a="dt-rules-reset">${th('dt.rules.reset')}</button>` : ''}</div>
  </details>`;
}

// ------------------------------------------------------------ déclarer
async function pickChar(ctx) {
  const mine = myChars(ctx);
  if (!mine.length) { ctx.toast(t('dt.noChar'), { type: 'warn' }); return null; }
  if (mine.length === 1) return mine[0];
  const active = mine.find((c) => c.id === ctx.character?.id);
  const ordered = active ? [active, ...mine.filter((c) => c !== active)] : mine;
  const id = await choose(ctx, { title: t('dt.pickChar'), options: ordered.map((c, i) => [c.id, c.name, i === 0 ? 'primary' : '']) });
  return id ? mine.find((c) => c.id === id) : null;
}
const knownTools = (c) => (Array.isArray(c?.sheet?.tools) ? c.sheet.tools : []).filter((x) => (Number(x.prof) || 0) >= 1);
const langList = () => [...LANGUAGES.standard, ...LANGUAGES.rare];

async function send(ctx, body) {
  let res;
  try { res = await api.post(ctx.path('/downtime'), body, { queue: false }); } catch (e) { ctx.toast(e.message, { type: 'warn' }); play('error'); return null; }
  store.invalidate(DT_KEY(ctx), { exact: true });
  refreshEntries(ctx);
  play('ok');
  ctx.toast(t('dt.sent', { title: dtTitle(res.data, lang()) }), { type: 'ok', ms: 6000 });
  return res;
}

/** Résumé en direct d'un formulaire (durée nécessaire, coût, outil). */
function planHtml(r, html) { return `<p class="dt-plan" aria-live="polite">${html}</p>`; }

async function craftFlow(ctx, c, r) {
  const { equip } = await srdItems();
  const recipes = r.recipes ? [['item', t('dt.recipe.item')], ['potion', t('dt.recipe.potion')], ['scroll', t('dt.recipe.scroll')]] : null;
  const listId = 'dt-items';
  const opts = equip.map((x) => `<option value="${esc(lang() === 'en' ? x.n : x.fr || x.n)}"></option>`).join('');
  const tools = knownTools(c);
  const fields = [
    recipes ? { id: 'recipe', label: t('dt.recipe'), type: 'seg', options: recipes, value: 'item', full: true } : null,
    { id: 'item', label: t('dt.item'), placeholder: t('dt.itemPh'), maxlength: 120, full: true, autofocus: true },
    { id: 'price', label: t('dt.price'), type: 'number', min: 0, step: 0.01, hint: t('dt.priceHint') },
    r.recipes ? { id: 'spell', label: t('dt.spell'), maxlength: 80 } : null,
    r.recipes ? { id: 'level', label: t('dt.spellLevel'), type: 'select', value: '1', options: Array.from({ length: 10 }, (_, i) => [String(i), i ? t('dt.levelN', { n: i }) : t('dt.cantrip')]) } : null,
    r.maxHelpers > 0 ? { id: 'helpers', label: t('dt.helpers'), type: 'number', min: 0, max: r.maxHelpers, value: 0, hint: t(r.maxHelpers === 1 ? 'dt.helpersHint1' : 'dt.helpersHint', { n: r.maxHelpers }) } : null,
    { id: 'tool', label: t('dt.tool'), type: 'select', value: '', options: [['', t('dt.toolNone')], ...tools.map((x, i) => [String(i), nameIn({ name: x.name || x.fr, nameEn: x.nameEn || x.en })])] },
    { id: 'days', label: t('dt.daysAsk'), type: 'number', min: 1, max: DT_LIMITS.days, value: 1, required: true },
    { id: 'note', label: t('dt.note'), type: 'textarea', rows: 2, maxlength: DT_LIMITS.note, placeholder: t('dt.notePh'), full: true },
  ].filter(Boolean);
  let match = null;
  const read = (f) => {
    const g = (n) => f.querySelector(`[name="${n}"]`);
    const recipe = f.querySelector('[name="recipe"]:checked')?.value || 'item';
    return { recipe, item: g('item')?.value.trim() || '', price: Number(g('price')?.value) || 0, helpers: Number(g('helpers')?.value) || 0, level: Number(g('level')?.value ?? 1), tool: g('tool')?.value ?? '' };
  };
  const update = async (s, ev) => {
    const f = s.el.querySelector('form');
    const v = read(f);
    for (const n of ['item', 'price']) f.querySelector(`[name="${n}"]`)?.closest('.field')?.toggleAttribute('hidden', v.recipe !== 'item');
    for (const n of ['spell', 'level']) f.querySelector(`[name="${n}"]`)?.closest('.field')?.toggleAttribute('hidden', v.recipe !== 'scroll');
    f.querySelector('[name="helpers"]')?.closest('.field')?.toggleAttribute('hidden', v.recipe !== 'item');
    if (ev?.target?.name === 'item' || !ev) {
      match = v.item.length >= 2 ? (srdSearch(equip, v.item, 1).find((x) => x.score === 0)?.rec || null) : null;
      const cp = match ? listCp(match) : null;
      if (match && cp !== null && ev) f.querySelector('[name="price"]').value = String(cp / 100);
    }
    const priceCp = Math.round((v.recipe === 'item' ? Number(f.querySelector('[name="price"]').value) || 0 : 0) * 100);
    const plan = craftPlan({ recipe: v.recipe, priceCp, helpers: v.helpers, spellLevel: v.level }, r);
    const need = v.recipe === 'potion' ? ['herbalism-kit'] : v.recipe === 'scroll' ? ['calligraphers-supplies'] : craftTools(match);
    const toolTxt = need.length ? need.map((id) => `${esc(toolName(id))} ${knowsTool(c.sheet, id, [TOOLS[id]?.en, TOOLS[id]?.fr]) ? `<span class="pill ok">${th('dt.known')}</span>` : `<span class="pill warn">${th('dt.unknown')}</span>`}`).join(' · ') : th('dt.toolGm');
    const daysEl = f.querySelector('[name="days"]');
    if (ev?.target?.name !== 'days') daysEl.value = String(plan.needDays);
    s.el.querySelector('.dt-plan').innerHTML = `${th('dt.plan.craft', { n: plan.needDays, cost: money(plan.materialsCp) })}<br>${th('dt.plan.tool')} ${toolTxt}`;
    // outil suggéré : le premier maîtrisé parmi ceux qui fabriquent l'objet
    if (ev?.target?.name === 'item' || ev?.target?.name === 'recipe') {
      const k = tools.findIndex((x) => need.some((id) => knowsTool({ tools: [x] }, id, [TOOLS[id]?.en, TOOLS[id]?.fr])));
      if (k >= 0) f.querySelector('[name="tool"]').value = String(k);
    }
  };
  const v = await ctx.form({
    title: t('dt.craftTitle', { name: c.name }), wide: true, ok: t('dt.send'),
    intro: `<p class="hint">${th(r.edition === '2014' ? 'dt.craftIntro2014' : 'dt.craftIntro2024')}</p>${planHtml(r, '')}<datalist id="${listId}">${opts}</datalist>`,
    fields,
    onMount: (s) => {
      s.el.querySelector('[name="item"]')?.setAttribute('list', listId);
      s.el.querySelector('form').addEventListener('input', (ev) => update(s, ev));
      s.el.querySelector('form').addEventListener('change', (ev) => update(s, ev));
      update(s, null);
    },
    validate: (x) => {
      const recipe = x.recipe || 'item';
      if (recipe === 'item' && !x.item) return t('dt.err.item');
      if (recipe === 'item' && !(x.price >= 0)) return t('dt.err.price');
      if (recipe === 'scroll' && !x.spell) return t('dt.err.spell');
      return Number.isInteger(x.days) && x.days >= 1 && x.days <= DT_LIMITS.days ? '' : t('dt.err.days');
    },
  });
  if (!v) return null;
  const recipe = v.recipe || 'item';
  let item;
  if (recipe === 'potion') {
    const m = await srdMatch('Potion of Healing');
    item = m ? srdItemArgs(m.rec, m.kind, lang()) : { name: 'Potion de guérison', nameEn: 'Potion of Healing', cat: 'consumable' };
  } else if (recipe === 'scroll') {
    item = { name: `Parchemin de sort (${v.spell})`, nameEn: `Spell Scroll (${v.spell})`, cat: 'consumable' };
  } else {
    const m = await srdMatch(v.item);
    item = m && m.kind === 'equip' ? srdItemArgs(m.rec, m.kind, lang()) : { name: v.item, cat: 'gear' };
    delete item.qty;
  }
  const tl = v.tool !== '' ? tools[Number(v.tool)] : null;
  return send(ctx, {
    characterId: c.id, activity: 'craft', recipe, item, priceCp: recipe === 'item' ? Math.round(v.price * 100) : undefined,
    helpers: v.helpers || 0, spell: v.spell || undefined, spellLevel: recipe === 'scroll' ? Number(v.level) : undefined,
    tool: tl ? { id: tl.id || null, name: tl.name || tl.fr || tl.nameEn, nameEn: tl.nameEn || tl.en || tl.name } : null, days: v.days, note: v.note || '',
  });
}

async function learnFlow(ctx, c, r) {
  const tools = Object.entries(TOOLS).filter(([id]) => !knowsTool(c.sheet, id, [TOOLS[id].en, TOOLS[id].fr]));
  const langs = langList().filter((l) => !knowsLanguage(c.sheet, [l.en, l.fr]));
  const fields = [
    { id: 'kind', label: t('dt.learnKind'), type: 'seg', value: 'tool', options: [['tool', t('dt.kind.tool')], ['language', t('dt.kind.language')]], full: true },
    { id: 'tool', label: t('dt.kind.tool'), type: 'select', options: tools.map(([id, x]) => [id, lang() === 'en' ? x.en : x.fr]), value: tools[0]?.[0] || '' },
    { id: 'language', label: t('dt.kind.language'), type: 'select', options: [...langs.map((l) => [l.id, lang() === 'en' ? l.en : l.fr]), ['other', t('dt.otherLang')]], value: langs[0]?.id || 'other' },
    { id: 'other', label: t('dt.otherLangName'), maxlength: 80 },
    { id: 'days', label: t('dt.daysAsk'), type: 'number', min: 1, max: DT_LIMITS.days, value: Math.min(r.learnDays, DT_LIMITS.days), required: true },
    { id: 'note', label: t('dt.note'), type: 'textarea', rows: 2, maxlength: DT_LIMITS.note, placeholder: t('dt.learnNotePh'), full: true },
  ];
  const update = (s) => {
    const f = s.el.querySelector('form');
    const kind = f.querySelector('[name="kind"]:checked')?.value || 'tool';
    f.querySelector('[name="tool"]').closest('.field').toggleAttribute('hidden', kind !== 'tool');
    f.querySelector('[name="language"]').closest('.field').toggleAttribute('hidden', kind !== 'language');
    f.querySelector('[name="other"]').closest('.field').toggleAttribute('hidden', !(kind === 'language' && f.querySelector('[name="language"]').value === 'other'));
    const n = Number(f.querySelector('[name="days"]').value) || 0;
    s.el.querySelector('.dt-plan').innerHTML = th('dt.plan.learn', { need: r.learnDays, cost: money(r.learnGpPerDay * 100), n, total: money(stepMoney({ activity: 'learn' }, r, n).costCp) });
  };
  const v = await ctx.form({
    title: t('dt.learnTitle', { name: c.name }), ok: t('dt.send'),
    intro: `<p class="hint">${th(r.edition === '2014' ? 'dt.learnIntro2014' : 'dt.learnIntro2024')}</p>${planHtml(r, '')}`,
    fields,
    onMount: (s) => { const f = s.el.querySelector('form'); f.addEventListener('input', () => update(s)); f.addEventListener('change', () => update(s)); update(s); },
    validate: (x) => (x.kind === 'language' && x.language === 'other' && !x.other ? t('dt.err.lang') : x.kind === 'tool' && !x.tool ? t('dt.err.tool') : Number.isInteger(x.days) && x.days >= 1 ? '' : t('dt.err.days')),
  });
  if (!v) return null;
  let learn;
  if (v.kind === 'tool') learn = { kind: 'tool', id: v.tool, name: TOOLS[v.tool].fr, nameEn: TOOLS[v.tool].en };
  else if (v.language === 'other') learn = { kind: 'language', name: v.other, nameEn: v.other };
  else { const l = langList().find((x) => x.id === v.language); learn = { kind: 'language', id: l.id, name: l.fr, nameEn: l.en }; }
  return send(ctx, { characterId: c.id, activity: 'learn', learn, days: v.days, note: v.note || '' });
}

async function simpleFlow(ctx, c, r, activity) {
  const F = {
    work: [{ id: 'job', label: t('dt.job'), placeholder: t('dt.jobPh'), maxlength: DT_LIMITS.topic, full: true, autofocus: true }, { id: 'skilled', label: t('dt.skilled'), type: 'checkbox', hint: t('dt.skilledHint') }],
    rumors: [{ id: 'topic', label: t('dt.topic'), placeholder: t('dt.topicPh'), maxlength: DT_LIMITS.topic, full: true, autofocus: true }],
    other: [{ id: 'text', label: t('dt.text'), type: 'textarea', rows: 3, maxlength: DT_LIMITS.text, required: true, placeholder: t('dt.textPh'), full: true, autofocus: true }],
  }[activity];
  const fields = [...F, { id: 'days', label: t('dt.daysAsk'), type: 'number', min: 1, max: DT_LIMITS.days, value: activity === 'rumors' ? 1 : 5, required: true }, ...(activity === 'other' ? [] : [{ id: 'note', label: t('dt.note'), type: 'textarea', rows: 2, maxlength: DT_LIMITS.note, full: true }])];
  const update = (s) => {
    const f = s.el.querySelector('form');
    const n = Number(f.querySelector('[name="days"]').value) || 0;
    const m = stepMoney({ activity, skilled: !!f.querySelector('[name="skilled"]')?.checked }, r, n);
    s.el.querySelector('.dt-plan').innerHTML = activity === 'work' ? th(r.edition === '2014' ? 'dt.plan.work2014' : 'dt.plan.work', { v: money(m.earnedCp) })
      : activity === 'rumors' ? th('dt.plan.rumors', { v: money(m.costCp) }) : th('dt.plan.other');
  };
  const v = await ctx.form({
    title: t(`dt.${activity}Title`, { name: c.name }), ok: t('dt.send'),
    intro: `<p class="hint">${th(`dt.${activity}Intro`)}</p>${planHtml(r, '')}`,
    fields,
    onMount: (s) => { const f = s.el.querySelector('form'); f.addEventListener('input', () => update(s)); f.addEventListener('change', () => update(s)); update(s); },
    validate: (x) => (Number.isInteger(x.days) && x.days >= 1 && x.days <= DT_LIMITS.days ? '' : t('dt.err.days')),
  });
  if (!v) return null;
  return send(ctx, { characterId: c.id, activity, days: v.days, note: v.note || '', job: v.job, skilled: v.skilled === true, topic: v.topic, text: v.text });
}

async function shopFlow(ctx, c) {
  let shops = store.get(SHOPS_KEY(ctx))?.items;
  if (!shops) { try { shops = (await api.get(SHOPS_KEY(ctx))).items || []; } catch { shops = []; } }
  shops = shops.filter((s) => (s.data?.lines || []).length);
  if (!shops.length) { ctx.toast(t(ctx.campaign?.tenue?.joueurs ? 'tj2.dt.noShop' : 'dt.noShop'), { type: 'warn' }); return null; } // 4.0 : boutique notée par un joueur
  const id = shops.length === 1 ? shops[0].id : await choose(ctx, { title: t('dt.pickShop'), options: shops.map((s, i) => [s.id, s.title, i === 0 ? 'primary' : '']) });
  const shop = shops.find((s) => s.id === id);
  if (!shop) return null;
  const lines = (shop.data.lines || []).map((l, i) => ({ l, i, left: remaining(l) })).filter((x) => x.left === null || x.left > 0).slice(0, 60);
  if (!lines.length) { ctx.toast(t('dt.shopEmpty'), { type: 'warn' }); return null; }
  const fields = [
    ...lines.map(({ l, i, left }) => ({ id: `q${i}`, label: `${lang() === 'en' ? l.n || l.fr : l.fr || l.n} · ${money(l.cp)}${left !== null ? ` · ${t('dt.left', { n: left })}` : ''}`, type: 'number', min: 0, max: left ?? 999, value: 0 })),
    { id: 'days', label: t('dt.daysAsk'), type: 'number', min: 1, max: DT_LIMITS.days, value: 1, required: true },
    { id: 'note', label: t('dt.note'), type: 'textarea', rows: 2, maxlength: DT_LIMITS.note, full: true },
  ];
  const total = (f) => lines.reduce((s, { l, i }) => s + (Number(f.querySelector(`[name="q${i}"]`)?.value) || 0) * (Number(l.cp) || 0), 0);
  const v = await ctx.form({
    title: t('dt.shopTitle', { shop: shop.title }), wide: true, ok: t('dt.send'),
    intro: `<p class="hint">${th('dt.shopIntro')}</p>${planHtml(null, '')}`,
    fields,
    onMount: (s) => { const f = s.el.querySelector('form'); const up = () => { s.el.querySelector('.dt-plan').innerHTML = th('dt.plan.shop', { v: money(total(f)) }); }; f.addEventListener('input', up); up(); },
    validate: (x) => (!lines.some(({ i }) => Number(x[`q${i}`]) > 0) ? t('dt.err.buy') : Number.isInteger(x.days) && x.days >= 1 ? '' : t('dt.err.days')),
  });
  if (!v) return null;
  const buy = lines.filter(({ i }) => Number(v[`q${i}`]) > 0).map(({ i }) => ({ i, qty: Math.trunc(Number(v[`q${i}`])) }));
  return send(ctx, { characterId: c.id, activity: 'shop', shopId: shop.id, buy, days: v.days, note: v.note || '' });
}

export async function declareFlow(ctx) {
  const c = await pickChar(ctx);
  if (!c) return null;
  const r = rulesOf(ctx);
  const activity = await choose(ctx, { title: t('dt.newFor', { name: c.name }), text: t('dt.chooseText'), wide: true, options: DT_ACTIVITIES.map((a, i) => [a, t('dt.act.' + a), i === 0 ? 'primary' : '']) });
  if (!activity) return null;
  if (activity === 'craft') return craftFlow(ctx, c, r);
  if (activity === 'learn') return learnFlow(ctx, c, r);
  if (activity === 'shop') return shopFlow(ctx, c);
  return simpleFlow(ctx, c, r, activity);
}

// ------------------------------------------------------------ réponses
const entryOf = (ctx, id) => (store.get(DT_KEY(ctx))?.items || []).find((e) => e.id === id);
async function post(ctx, id, path, body, okKey) {
  let res;
  try { res = await api.post(ctx.path(`/downtime/${id}/${path}`), body, { queue: false }); } catch (e) { ctx.toast(e.message, { type: 'warn' }); play('error'); return null; }
  store.invalidate(DT_KEY(ctx), { exact: true });
  refreshEntries(ctx);
  if (res.character) patchChar(ctx, res.character.id, res.character);
  play('ok');
  if (okKey) ctx.toast(t(okKey), { type: 'ok' });
  return res;
}
async function approveFlow(ctx, e) {
  const d = e.data || {};
  const prog = hasProgress(d.activity);
  const fields = [
    { id: 'days', label: t('dt.daysOk'), type: 'number', min: 0, max: DT_LIMITS.days, value: d.ask, required: true },
    prog ? { id: 'need', label: t('dt.need'), type: 'number', min: 1, max: DT_LIMITS.need, value: d.need, hint: t('dt.needHint') } : null,
    d.activity !== 'shop' ? { id: 'cost', label: t('dt.cost'), type: 'number', min: 0, step: 0.01, value: (d.costCp || 0) / 100 } : null,
    d.activity !== 'shop' ? { id: 'earned', label: t('dt.earned'), type: 'number', min: 0, step: 0.01, value: (d.earnedCp || 0) / 100 } : null,
    ...(d.activity === 'rumors' ? [1, 2, 3].map((n) => ({ id: `rumor${n}`, label: t('dt.rumorN', { n }), type: 'textarea', rows: 2, maxlength: DT_LIMITS.rumor, full: true, placeholder: n === 1 ? t('dt.rumorPh') : '' })) : []),
    prog ? { id: 'finish', label: t('dt.finish'), type: 'checkbox', hint: t('dt.finishHint') } : null,
    { id: 'note', label: t('dt.gmNote'), maxlength: DT_LIMITS.note, full: true, placeholder: t('dt.gmNotePh') },
  ].filter(Boolean);
  const v = await ctx.form({
    title: t('dt.approveTitle', { title: dtTitle(d, lang()), name: d.characterName || '' }), ok: t('dt.approve'), wide: d.activity === 'rumors',
    intro: `<p class="hint">${th(`dt.approveIntro.${d.activity}`, { item: nameIn(d.item), name: nameIn(d.learn) })}</p>${d.activity === 'shop' ? `<p class="hint">${th('dt.approveShop')}</p>` : ''}${e.body ? `<p class="dt-note">${esc(e.body)}</p>` : ''}`,
    fields,
    validate: (x) => (Number.isInteger(x.days) && x.days >= 0 ? (prog && !(Number.isInteger(x.need) && x.need >= 1) ? t('dt.err.need') : '') : t('dt.err.days')),
  });
  if (!v) return null;
  const body = { decision: 'approve', days: v.days, note: v.note || '' };
  if (prog) { body.need = v.need; body.finish = v.finish === true; }
  if (d.activity !== 'shop') { body.costCp = Math.round((Number(v.cost) || 0) * 100); body.earnedCp = Math.round((Number(v.earned) || 0) * 100); }
  if (d.activity === 'rumors') body.rumors = [v.rumor1, v.rumor2, v.rumor3].filter(Boolean);
  const res = await post(ctx, e.id, 'review', body, null);
  if (res) ctx.toast(t(res.entry.data.status === 'done' ? 'dt.doneToast' : 'dt.progressToast', { title: dtTitle(d, lang()), name: d.characterName || '' }), { type: 'ok', ms: 6000 });
  return res;
}

// ------------------------------------------------------------ vue
// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'intermedes', scope: 'campaign', title: 'dt.title', navTitle: 'dt.nav', icon: 'hammer', nav: true, order: 33, roles: ['gm', 'player'], space: 'marches', spaceAfter: 'expeditions' };
export default {
  ...lazy,
  render(ctx) {
    const gm = isGm(ctx);
    const canDeclare = myChars(ctx).length > 0;
    const tools = canDeclare ? `<button type="button" class="btn primary" data-a="dt-new">${ctx.icon('plus')}<span>${th('dt.new')}</span></button>` : '';
    const top = head(ctx, 'dt.title', gm ? 'dt.introGm' : 'dt.intro', tools);
    ctx.use(charsKey(ctx));
    const q = ctx.use(DT_KEY(ctx));
    if (q.loading && !q.data) return `${top}${skel(3)}`;
    if (q.error) return `${top}${errBox(ctx, q.error)}`;
    const items = (q.data?.items || []).filter((e) => e.type === 'downtime');
    const by = (st) => items.filter((e) => (Array.isArray(st) ? st : [st]).includes(e.data?.status));
    const pending = by('pending'), progress = by('progress'), closed = by(['done', 'rejected', 'cancelled']).slice(0, 30);
    const empty = !items.length ? `<div class="card empty" data-key="dt-none"><p>${ctx.icon('hammer')}</p><p>${th(gm ? 'dt.noneGm' : 'dt.none')}</p>${canDeclare ? `<p><button type="button" class="btn" data-a="dt-new">${th('dt.new')}</button></p>` : ''}</div>` : '';
    return `${top}<div class="stack dt-view">
      ${empty}
      ${section(ctx, 'dt-pending', t(gm ? 'dt.sec.toReview' : 'dt.sec.pending'), pending, { gm })}
      ${section(ctx, 'dt-progress', t('dt.sec.progress'), progress, { gm })}
      ${closed.length ? `<details class="card dt-sec" data-key="dt-closed"><summary><b>${th('dt.sec.closed')}</b> <small>${closed.length}</small></summary><ul class="dt-list">${closed.map((e) => card(ctx, e, { gm })).join('')}</ul></details>` : ''}
      ${gm ? rulesCard(ctx) : ''}
    </div>`;
  },
  actions: {
    'dt-new': (el, ctx) => declareFlow(ctx),
    'dt-ok': (el, ctx) => { const e = entryOf(ctx, el.dataset.id); return e ? approveFlow(ctx, e) : null; },
    'dt-no': async (el, ctx) => {
      const e = entryOf(ctx, el.dataset.id); if (!e) return;
      const v = await ctx.form({ title: t('dt.rejectTitle', { title: dtTitle(e.data, lang()) }), ok: t('dt.reject'), fields: [{ id: 'note', label: t('dt.rejectWhy'), maxlength: DT_LIMITS.note, full: true, autofocus: true }] });
      if (v) await post(ctx, e.id, 'review', { decision: 'reject', note: v.note || '' }, 'dt.rejectedToast');
    },
    'dt-more': async (el, ctx) => {
      const e = entryOf(ctx, el.dataset.id); if (!e) return;
      const p = dtProgress(e.data);
      const v = await ctx.form({ title: t('dt.resumeTitle', { title: dtTitle(e.data, lang()) }), ok: t('dt.send'), intro: `<p class="hint">${th('dt.progress', { done: p.done, need: p.need })}</p>`,
        fields: [{ id: 'days', label: t('dt.daysAsk'), type: 'number', min: 1, max: DT_LIMITS.days, value: Math.max(1, Math.min(p.left || 1, DT_LIMITS.days)), required: true, autofocus: true }],
        validate: (x) => (Number.isInteger(x.days) && x.days >= 1 ? '' : t('dt.err.days')) });
      if (v) await post(ctx, e.id, 'resume', { days: v.days }, 'dt.resumedToast');
    },
    'dt-cancel': async (el, ctx) => {
      const e = entryOf(ctx, el.dataset.id); if (!e) return;
      if (await ctx.confirm(t('dt.cancelQ', { title: dtTitle(e.data, lang()) }), { ok: t('dt.cancel') })) await post(ctx, e.id, 'cancel', {}, 'dt.cancelledToast');
    },
    'dt-rules-edit': async (el, ctx) => {
      const r = rulesOf(ctx);
      const fields = DT_RULE_KEYS.map((k) => ({ id: k, label: t('dt.rule.' + k) + (k.endsWith('Cp') ? ` (${t('dt.inCp')})` : ''), type: 'number', min: DT_RULE_BOUNDS[k][0], max: DT_RULE_BOUNDS[k][1], value: r[k], required: true }));
      const v = await ctx.form({ title: t('dt.rules.title'), ok: t('ui.save'), intro: `<p class="hint">${th('dt.rules.editHint')}</p>`, fields });
      if (!v) return;
      const res = await api.patch(ctx.path(''), { settings: { downtime: v } }, { queue: false }).catch((e) => { ctx.toast(e.message, { type: 'warn' }); return null; });
      if (res) { store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res }); ctx.toast(t('dt.rules.saved'), { type: 'ok' }); ctx.set({}); }
    },
    'dt-rules-reset': async (el, ctx) => {
      const res = await api.patch(ctx.path(''), { settings: { downtime: null } }, { queue: false }).catch((e) => { ctx.toast(e.message, { type: 'warn' }); return null; });
      if (res) { store.set(ctx.path(''), { ...(ctx.campaign || {}), ...res }); ctx.toast(t('dt.rules.resetDone'), { type: 'ok' }); ctx.set({}); }
    },
  },
};
