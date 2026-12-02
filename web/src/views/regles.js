/* Règles (équipe Outils) : compendium SRD 5.2.1 en français et en anglais (recherche instantanée sans accents,
   filtres par genre, fiches détaillées bien mises en forme, favoris), lexique de table (phrases, actions, termes,
   compétences, prononciation anglaise) et aide de la barre de commande. Attribution CC-BY-4.0 toujours visible.
   Routes : #/c/<cid>/regles · #/c/<cid>/regles/<genre>/<id> (fiche) · ?tab=lexique|commandes */
import { helpFor } from '../../../shared/rules/parser.js';
import { SKILLS, ABILITIES } from '../../../shared/i18n-terms.js';
import { setUserPrefs } from '../core/prefs.js';
import { useData, buildIndex, searchIndex, srdSub, SRD_FILTERS, attributionHtml, skel, speakEn, canSpeak, CLASS_FR_EN, enPhrase } from './_outils.js';

const TABS = ['srd', 'lexique', 'commandes'];
const favKey = (kind, id) => `${kind}:${id}`;
export const favorites = (ctx) => (Array.isArray(ctx.prefs.srdFavs) ? ctx.prefs.srdFavs : []);
export function toggleFav(ctx, kind, id) {
  const k = favKey(kind, id);
  const cur = favorites(ctx);
  const on = !cur.includes(k);
  setUserPrefs({ srdFavs: on ? [k, ...cur].slice(0, 100) : cur.filter((x) => x !== k) });
  return on;
}
/** Index SRD (srd-index.json + classes) prêt pour la recherche, ou null pendant le chargement. */
export function useIndex(ctx) {
  const raw = useData(ctx, 'srd-index.json');
  const cls = useData(ctx, 'srd-classes.json');
  if (raw.error) return { error: raw.error };
  if (!raw.data) return { loading: true };
  return { list: buildIndex(raw.data, cls.data) };
}
export const entryHref = (ctx, r) => ctx.href({ cid: ctx.cid, view: 'regles', id: r.kind, rest: [r.id] });

// ------------------------------------------------------------ mise en forme des fiches
const fmtCr = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));
const modOf = (n) => { const m = Math.floor((Number(n) - 10) / 2); return (m >= 0 ? '+' : '−') + Math.abs(m); };
/** Paires [nom, texte] ou objets { n, d } → liste de paragraphes « **Nom.** texte ». */
const blocks = (ctx, arr) => (Array.isArray(arr) ? arr : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x)).filter((x) => x && (x.n || x.d))
  .map((x) => `<div class="ou-trait"><div class="prose">${ctx.md(`**${String(x.n || '').replace(/\*/g, '')}.** ${x.d || ''}`)}</div></div>`).join('');
const L = (ctx, en, fr) => ctx.term(en, fr, { bold: false });
const kv = (ctx, items) => `<dl class="ou-kv">${items.filter(([, v]) => v !== '' && v != null && v !== false).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;

function spellBody(ctx, x) {
  const { esc } = ctx;
  const level = x.lvl === 0 ? ctx.th('outils.srd.cantrip') : ctx.th('outils.srd.level', { n: x.lvl });
  const school = ctx.term(x.sch, x.schfr);
  return `<p class="ou-sub">${level} · ${school}${x.rit ? ` · ${L(ctx, 'Ritual', 'Rituel')}` : ''}</p>
    ${kv(ctx, [[L(ctx, 'Casting Time', 'Temps d’incantation'), esc(x.ct)], [L(ctx, 'Range', 'Portée'), esc(x.rng)], [L(ctx, 'Components', 'Composantes'), esc(x.cmp) + (x.mat ? ` <span class="small muted">(${esc(x.mat)})</span>` : '')],
      [L(ctx, 'Duration', 'Durée'), esc(x.dur)], [L(ctx, 'Concentration', 'Concentration'), x.conc ? ctx.th('outils.srd.yes') : ctx.th('outils.srd.no')], [ctx.th('outils.srd.classes'), esc((x.cls || []).join(', '))]])}
    <div class="prose" lang="en">${ctx.md(x.d || '')}</div>
    ${x.hl ? `<div class="prose" lang="en"><p><b>${L(ctx, 'Using a Higher-Level Spell Slot', 'Emplacement de niveau supérieur')}.</b> ${esc(x.hl)}</p></div>` : ''}`;
}
function monsterBody(ctx, x) {
  const { esc } = ctx;
  const abil = ABILITIES.map((a, i) => `<div><dt>${esc(ctx.lang === 'en' ? a.abbr.en : (ctx.prefs.termsStyle === 'french' ? a.abbr.fr : a.abbr.en))}</dt><dd>${esc(x.ab?.[i] ?? '—')} <span class="small muted">(${esc(modOf(x.ab?.[i] ?? 10))})</span></dd></div>`).join('');
  const sec = (en, fr, arr) => (Array.isArray(arr) && arr.length ? `<h4 class="ou-h4">${L(ctx, en, fr)}</h4>${blocks(ctx, arr)}` : '');
  return `<p class="ou-sub" lang="en">${esc(x.sz)} ${esc(x.ty)}, ${esc(x.al)}</p>
    <div class="ou-statblock">
    ${kv(ctx, [[L(ctx, 'Armor Class', 'Classe d’armure'), esc(x.ac)], [L(ctx, 'Hit Points', 'Points de vie'), `${esc(x.hp)} <span class="small muted">(${esc(x.hd)})</span>`], [L(ctx, 'Speed', 'Vitesse'), esc(x.spd)],
      [L(ctx, 'Challenge Rating', 'Facteur de puissance'), `${esc(fmtCr(x.cr))} <span class="small muted">(${esc(ctx.fmtNum(x.xp))} XP · ${L(ctx, 'PB', 'BM')} +${esc(x.pb)})</span>`]])}
    <dl class="ou-abil">${abil}</dl>
    ${kv(ctx, [[L(ctx, 'Saving Throws', 'Jets de sauvegarde'), esc(x.sv)], [L(ctx, 'Skills', 'Compétences'), esc(x.sk)], [L(ctx, 'Vulnerabilities', 'Vulnérabilités'), esc(x.vul)], [L(ctx, 'Resistances', 'Résistances'), esc(x.res)],
      [L(ctx, 'Immunities', 'Immunités'), esc([x.imm, x.ci].filter(Boolean).join(' ; '))], [L(ctx, 'Senses', 'Sens'), esc(x.sen)], [L(ctx, 'Languages', 'Langues'), esc(x.lng)]])}
    <div lang="en">${sec('Traits', 'Traits', x.tr)}${sec('Actions', 'Actions', x.ac_)}${sec('Bonus Actions', 'Actions bonus', x.ba)}${sec('Reactions', 'Réactions', x.re)}${sec('Legendary Actions', 'Actions légendaires', x.la)}</div></div>`;
}
function itemBody(ctx, x) {
  const { esc } = ctx;
  return `<p class="ou-sub">${esc(x.cat || '')} · ${ctx.term(x.rar, x.rarfr)}${x.att ? ` · ${L(ctx, 'Requires Attunement', 'Harmonisation requise')}` : ''}</p><div class="prose" lang="en">${ctx.md(x.d || '')}</div>`;
}
function equipBody(ctx, x) {
  const { esc } = ctx;
  return `<p class="ou-sub" lang="en">${esc((x.cat || []).slice(0, 2).join(' · '))}</p>
    ${kv(ctx, [[L(ctx, 'Cost', 'Prix'), x.q != null ? `${esc(x.q)} ${esc(x.u || '')}` : ''], [L(ctx, 'Weight', 'Poids'), x.w != null ? `${esc(x.w)} lb` : ''], [L(ctx, 'Damage', 'Dégâts'), esc(x.dmg || '')],
      [L(ctx, 'Armor Class', 'Classe d’armure'), esc(x.ca || '')], [L(ctx, 'Properties', 'Propriétés'), esc((x.pr || []).join(', '))], [L(ctx, 'Mastery', 'Botte'), esc(x.ma || '')], [L(ctx, 'Range', 'Portée'), esc(x.rg || '')]])}
    ${x.d ? `<div class="prose" lang="en">${ctx.md(x.d)}</div>` : ''}`;
}
function classBody(ctx, x) {
  const { esc, th } = ctx;
  const feats = (x.f || []).slice().sort((a, b) => (a.lv || 0) - (b.lv || 0));
  return `<p class="ou-sub">${th('outils.srd.hitDie', { d: x.hd })}</p>
    <div class="stack tight">${feats.map((f, i) => `<details class="ou-details" data-key="cf-${i}"><summary><span class="pill line">${th('outils.srd.level', { n: f.lv })}</span> ${ctx.term(f.n, f.fr)}${f.sub ? ` <span class="small muted" lang="en">(${esc(f.sub)})</span>` : ''}</summary><div class="prose" lang="en">${ctx.md(f.d || '')}</div></details>`).join('')}</div>`;
}
function genericBody(ctx, kind, x) {
  const { esc, th } = ctx;
  const meta = [];
  if (kind === 'aptitude') { const fr = Object.keys(CLASS_FR_EN).find((k) => CLASS_FR_EN[k] === x.cls) || ''; meta.push(`${ctx.term(x.cls, fr)} · ${th('outils.srd.level', { n: x.lv })}${x.sub ? ` · <span lang="en">${esc(x.sub)}</span>` : ''}`); }
  if (kind === 'sousclasse') meta.push(`<span lang="en">${esc(x.cls)}${x.sum ? ` · ${esc(x.sum)}` : ''}</span>`);
  if (kind === 'don' && x.ty) meta.push(`${L(ctx, 'Feat', 'Don')} · <span lang="en">${esc(x.ty)}</span>`);
  if (kind === 'espece') meta.push(`<span lang="en">${esc(x.sz || '')}${x.spd ? ` · ${L(ctx, 'Speed', 'Vitesse')} ${esc(x.spd)} ft.` : ''}</span>`);
  if (kind === 'poison') meta.push(`<span lang="en">${esc(x.ty || '')}${x.cost ? ` · ${esc(x.cost)} gp` : ''}</span>`);
  if (x.tag || x.src) meta.push(`<span lang="en">${esc([x.tag, x.src].filter(Boolean).join(' · '))}</span>`);
  return `${meta.length ? `<p class="ou-sub">${meta.join(' · ')}</p>` : ''}<div class="prose" lang="en">${ctx.md(x.d || '')}</div>${blocks(ctx, x.tr)}
    ${Array.isArray(x.f) && x.f.length ? `<div class="stack tight">${x.f.map((f, i) => `<details class="ou-details" data-key="sf-${i}"><summary>${f.lv ? `<span class="pill line">${th('outils.srd.level', { n: f.lv })}</span> ` : ''}${ctx.term(f.n, f.fr)}</summary><div class="prose" lang="en">${ctx.md(f.d || '')}</div></details>`).join('')}</div>` : ''}`;
}

function detail(ctx, kind, id) {
  const { th, esc, icon } = ctx;
  const q = ctx.use(`/api/srd/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, { ttl: 24 * 3600 * 1000 });
  const back = `<a class="btn ghost sm ou-back" href="${esc(ctx.href({ cid: ctx.cid, view: 'regles' }))}">${icon('chevl')}<span>${th('outils.srd.back')}</span></a>`;
  if (q.loading) return `<article class="card ou-entry" data-key="det">${back}${skel(5)}</article>`;
  if (q.error) return `<article class="card ou-entry" data-key="det">${back}<p class="bad">${th(q.error.status === 404 ? 'outils.srd.notFound' : 'outils.loadError')}</p></article>`;
  const x = q.data?.item || {};
  const fav = favorites(ctx).includes(favKey(kind, id));
  let body;
  if (kind === 'sort') body = spellBody(ctx, x);
  else if (kind === 'monstre') body = monsterBody(ctx, x);
  else if (kind === 'objet') body = itemBody(ctx, x);
  else if (kind === 'equipement') body = equipBody(ctx, x);
  else if (kind === 'classe') body = classBody(ctx, x);
  else body = genericBody(ctx, kind, x);
  return `<article class="card ou-entry" data-key="det-${esc(kind)}-${esc(id)}" aria-labelledby="ou-det-h">
    <div class="row between">${back}<button type="button" class="btn sm${fav ? ' primary' : ''}" data-a="ou-fav" data-kind="${esc(kind)}" data-id="${esc(id)}" aria-pressed="${fav}">${icon('star')}<span>${th(fav ? 'outils.srd.faved' : 'outils.srd.fav')}</span></button></div>
    <p class="ou-kind">${th('outils.srd.k.' + kind)}</p>
    <h2 id="ou-det-h" tabindex="-1">${ctx.srdTerm(x)}</h2>
    ${body}
    ${attributionHtml()}</article>`;
}

function results(ctx, idx) {
  const { th, esc, icon } = ctx;
  const filter = ctx.ui.filter || 'all';
  const q = String(ctx.ui.q || '');
  const favs = favorites(ctx);
  let list;
  if (filter === 'favs') {
    const byKey = new Map(idx.list.map((r) => [favKey(r.kind, r.id), r]));
    list = favs.map((k) => byKey.get(k)).filter(Boolean);
    if (q) { const keep = new Set(searchIndex(list, q, { limit: 500 })); list = list.filter((r) => keep.has(r)); }
  } else {
    const kinds = SRD_FILTERS.find(([k]) => k === filter)?.[1] || null;
    list = searchIndex(idx.list, q, { kinds, limit: 60 });
  }
  const chips = `<div class="chips ou-filters" role="group" aria-label="${th('outils.srd.filters')}" data-key="filters">${[...SRD_FILTERS.map(([k]) => k), 'favs'].map((k) => `<button type="button" class="chip${k === filter ? ' on' : ''}" data-a="ou-srd-filter" data-f="${k}" aria-pressed="${k === filter}">${k === 'favs' ? icon('star') : ''}${th('outils.srd.f.' + k)}${k === 'favs' && favs.length ? ` <span class="ou-count">${ctx.fmtNum(favs.length)}</span>` : ''}</button>`).join('')}</div>`;
  let body;
  if (!q && filter === 'all') body = `<div class="ou-srd-start" data-key="start"><p class="muted">${th('outils.srd.start')}</p><div class="chips">${['sneak attack', 'fireball', 'grappled', 'goblin', 'potion of healing'].map((s) => `<button type="button" class="chip" data-a="ou-srd-try" data-q="${esc(s)}">${icon('search')}${esc(s)}</button>`).join('')}</div></div>`;
  else if (!list.length) body = `<div class="empty" data-key="none"><p>${th(filter === 'favs' && !(favs.length && q) ? 'outils.srd.noFavs' : 'outils.srd.none', { q })}</p></div>`;
  else body = `<ul class="list ou-results" data-key="res" aria-label="${th('outils.srd.results', { n: list.length })}">${list.map((r) => `<li data-key="r-${esc(r.kind)}-${esc(r.id)}"><a class="li-link" href="${esc(entryHref(ctx, r))}"><span class="t">${ctx.srdTerm({ n: r.en, fr: r.fr })}</span><span class="s">${esc(ctx.t('outils.srd.k.' + r.kind))} · ${esc(srdSub(r, ctx.lang))}</span></a>${favs.includes(favKey(r.kind, r.id)) ? `<span class="ou-star" aria-label="${th('outils.srd.faved')}" role="img">${icon('star')}</span>` : ''}</li>`).join('')}</ul>
    ${list.length >= 60 ? `<p class="small muted">${th('outils.srd.more')}</p>` : ''}`;
  return `${chips}${body}`;
}

function compendium(ctx) {
  const { th, esc, icon } = ctx;
  const idx = useIndex(ctx);
  const kind = ctx.route.id && ctx.route.rest?.[0] ? ctx.route.id : null;
  const id = kind ? ctx.route.rest[0] : null;
  const search = `<div class="ou-search" data-key="search"><label class="sr" for="ou-srd-q">${th('outils.srd.search')}</label>${icon('search')}
    <input id="ou-srd-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('outils.srd.ph')}" autocomplete="off" spellcheck="false" data-keep="1" enterkeyhint="search"></div>`;
  let left;
  if (idx.loading) left = `${search}${skel(5)}`;
  else if (idx.error) left = `${search}<p class="bad">${th('outils.loadError')}</p>`;
  else left = `${search}${results(ctx, idx)}`;
  return `<div class="ou-srd${kind ? ' has-detail' : ''}" data-key="srd"><section class="card ou-srd-list" aria-label="${th('outils.srd.title')}" data-key="list">${left}${kind ? '' : attributionHtml()}</section>
    ${kind ? detail(ctx, kind, id) : ''}</div>`;
}

// ------------------------------------------------------------ lexique de table
function speakBtn(ctx, text) {
  if (!canSpeak()) return '';
  return `<button type="button" class="iconbtn sm" data-a="ou-speak" data-text="${ctx.esc(text)}" aria-label="${ctx.th('outils.lex.speak', { text })}" title="${ctx.th('outils.lex.speakShort')}">${ctx.icon('speak')}</button>`;
}
function lexique(ctx) {
  const { th, esc } = ctx;
  const q = useData(ctx, 'lexique.json');
  if (q.loading || (!q.data && !q.error)) return `<section class="card">${skel(5)}</section>`;
  if (q.error) return `<section class="card"><p class="bad">${th('outils.loadError')}</p></section>`;
  const d = q.data || {};
  const en = ctx.lang === 'en';
  const filt = String(ctx.ui.lq || '').trim();
  const match = (...s) => !filt || s.some((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(filt.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()));
  const phrases = (d.phrases || []).filter((p) => match(p.en, en ? '' : p.fr, en ? '' : p.sit));
  const sec = (key, inner) => `<section class="card ou-lexsec" aria-labelledby="ou-lx-${key}" data-key="lx-${key}"><div class="card-h"><h2 id="ou-lx-${key}">${th('outils.lex.' + key)}</h2></div>${inner}</section>`;
  const phr = sec('phrases', `<p class="hint">${th('outils.lex.phrasesHint')}</p><ul class="list ou-phrases">${phrases.map((p, i) => `<li data-key="ph-${i}"><span class="grow">${en ? '' : `<span class="s">${esc(p.sit)}</span><br>`}<b lang="en">${esc(enPhrase(p.en))}</b>${en ? '' : `<br><span class="small muted" lang="fr">${esc(p.fr)}</span>`}</span>${speakBtn(ctx, enPhrase(p.en))}</li>`).join('') || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  let acts;
  if (en) {
    const idx = useIndex(ctx);
    const byName = new Map((idx.list || []).filter((r) => r.kind === 'action').map((r) => [r.en.toLowerCase(), r]));
    acts = (d.actions || []).filter((a) => match(a.en)).map((a, i) => { const r = byName.get(String(a.en).toLowerCase()); return `<li data-key="ac-${i}"><span class="grow">${r ? `<a href="${esc(entryHref(ctx, r))}"><b lang="en">${esc(a.en)}</b></a>` : `<b lang="en">${esc(a.en)}</b>`}</span>${speakBtn(ctx, a.en)}</li>`; }).join('');
  } else acts = (d.actions || []).filter((a) => match(a.en, a.fr, a.bref)).map((a, i) => `<li data-key="ac-${i}"><span class="grow">${ctx.term(a.en, a.fr)}<br><span class="s">${esc(a.bref)}</span></span>${speakBtn(ctx, a.en)}</li>`).join('');
  const actions = sec('actions', `<ul class="list">${acts || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  const terms = en ? '' : sec('terms', `<ul class="list">${(d.termes || []).filter((x) => match(x.en, x.fr)).map((x, i) => `<li data-key="te-${i}"><span class="grow"><b lang="en">${esc(x.en)}</b><br><span class="s" lang="fr">${esc(x.fr)}</span></span>${speakBtn(ctx, x.en.replace(/\(.*?\)/g, ''))}</li>`).join('') || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  const skills = en
    ? sec('skills', `<ul class="list">${SKILLS.filter((s) => match(s.en)).map((s) => `<li data-key="sk-${s.id}"><span class="grow"><b lang="en">${esc(s.en)}</b> <span class="s">${esc(ABILITIES.find((a) => a.id === s.ab)?.en || '')}</span></span>${speakBtn(ctx, s.en)}</li>`).join('')}</ul>`)
    : sec('skills', `<p class="hint">${th('outils.lex.skillsHint')}</p><ul class="list">${(d.competences || []).filter((x) => match(x.besoin, x.en)).map((x, i) => `<li data-key="sk-${i}"><span class="grow"><span class="s">${esc(x.besoin)}</span><br><b lang="en">${esc(x.en)}</b></span>${speakBtn(ctx, x.en)}</li>`).join('') || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  const conv = en || !d.conversions ? '' : sec('conv', `<div class="prose">${String(d.conversions).split('\n').map((l) => `<p>${esc(l)}</p>`).join('')}</div>`);
  return `<div class="ou-search card" data-key="lsearch"><label class="sr" for="ou-lex-q">${th('outils.lex.search')}</label>${ctx.icon('search')}<input id="ou-lex-q" type="search" data-bind="lq" value="${esc(ctx.ui.lq || '')}" placeholder="${th('outils.lex.ph')}" autocomplete="off" data-keep="1"></div>
    ${canSpeak() ? '' : `<p class="hint">${th('outils.lex.noSpeech')}</p>`}
    <div class="ou-lexgrid">${phr}${actions}${terms}${skills}${conv}</div>`;
}

// ------------------------------------------------------------ barre de commande
export function commandsHtml(ctx) {
  const { th, esc } = ctx;
  return `<section class="card" aria-labelledby="ou-cmd-h" data-key="cmds"><div class="card-h"><h2 id="ou-cmd-h">${ctx.icon('bolt')}${th('outils.cmd.title')}</h2></div>
    <p class="hint">${th('outils.cmd.hint')}</p>
    <table class="ou-table"><thead><tr><th scope="col">${th('outils.cmd.example')}</th><th scope="col">${th('outils.cmd.does')}</th></tr></thead>
    <tbody>${helpFor(ctx.lang).map(([ex, desc], i) => `<tr data-key="c-${i}"><td><code>${esc(ex)}</code></td><td>${esc(desc)}</td></tr>`).join('')}</tbody></table></section>`;
}

export default {
  id: 'regles', scope: 'campaign', title: 'nav.regles', icon: 'book', nav: true, order: 65,
  onEnter(ctx) {
    const tab = ctx.route.params.get('tab');
    if (tab === 'lexique' || tab === 'commandes') ctx.ui.tab = tab === 'lexique' ? 'lexique' : 'commandes';
    const q = ctx.route.params.get('q');
    if (q) { ctx.ui.q = q; ctx.ui.tab = 'srd'; }
  },
  render(ctx) {
    const { th, icon } = ctx;
    const detailOpen = !!(ctx.route.id && ctx.route.rest?.[0]);
    const tab = detailOpen ? 'srd' : (TABS.includes(ctx.ui.tab) ? ctx.ui.tab : 'srd');
    // une fiche ouverte : le titre prend le focus (navigation au clavier et lecteurs d'écran)
    if (detailOpen && ctx.ui.focused !== ctx.route.hash) { ctx.ui.focused = ctx.route.hash; setTimeout(() => document.getElementById('ou-det-h')?.focus({ preventScroll: matchMedia('(min-width: 1100px)').matches }), 120); }
    const tabs = `<div class="ptabs" role="tablist" aria-label="${th('outils.rules.tabs')}" data-key="tabs">${TABS.map((x) => `<button type="button" role="tab" class="ptab" id="ou-tab-${x}" aria-controls="ou-panel" data-a="ou-rtab" data-t="${x}" aria-selected="${x === tab}" data-key="t-${x}">${icon(x === 'srd' ? 'book' : x === 'lexique' ? 'chat' : 'bolt')} ${th('outils.rules.tab.' + x)}</button>`).join('')}</div>`;
    const panel = tab === 'srd' ? compendium(ctx) : tab === 'lexique' ? lexique(ctx) : commandsHtml(ctx);
    return `<header class="view-h" data-key="head"><div><h1>${th('outils.rules.title')}</h1><p>${th('outils.rules.intro')}</p></div></header>
      ${tabs}<div id="ou-panel" role="tabpanel" aria-labelledby="ou-tab-${tab}" data-key="panel-${tab}">${panel}</div>`;
  },
  actions: {
    'ou-rtab': (el, ctx) => {
      ctx.ui.tab = el.dataset.t;
      if (ctx.route.id) ctx.go(ctx.href({ cid: ctx.cid, view: 'regles' })); else ctx.render();
    },
    'ou-srd-filter': (el, ctx) => { ctx.set({ filter: el.dataset.f }); },
    'ou-srd-try': (el, ctx) => { ctx.set({ q: el.dataset.q }); const i = document.getElementById('ou-srd-q'); if (i) { i.value = el.dataset.q; i.focus(); } },
    'ou-fav': (el, ctx) => {
      const on = toggleFav(ctx, el.dataset.kind, el.dataset.id);
      ctx.toast(ctx.t(on ? 'outils.srd.favAdded' : 'outils.srd.favRemoved'));
    },
    'ou-speak': (el, ctx) => { if (!speakEn(el.dataset.text)) ctx.toast(ctx.t('outils.lex.noSpeech'), { type: 'warn' }); },
  },
};
