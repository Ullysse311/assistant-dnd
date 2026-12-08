/* Recherche globale (GET /api/campaigns/:cid/search) : entrées lisibles (plein texte), personnages visibles,
   règles du SRD ; résultats groupés et surlignés ; clavier (↑ ↓ Entrée, Échap) ; raccourci « / » depuis
   n'importe quel écran de la campagne. Rien de ce que je ne peux pas lire n'apparaît : le serveur filtre. */
import { views } from '../core/app.js';
import { go, href, route } from '../core/router.js';
import { topSheet } from '../core/dom.js';
import { ls } from '../core/util.js';
import { has, t } from '../core/i18n.js';
import * as W from './_wiki.js';
import { markHtml, plainText } from './_wikilib.js';
import { monsterBody } from './regles.js';
import { srdApi } from '../core/ruleset.js';

const ORDER = ['npc', 'place', 'faction', 'item', 'creature', 'clue', 'quest', 'rumor', 'theory', 'quote', 'session', 'loot', 'stash', 'debt', 'relation', 'note', 'event', 'handout', 'map', 'pin', 'question'];
const CHAR_VIEWS = ['personnage', 'perso', 'personnages', 'fiche', 'groupe'];
const recentKey = (ctx) => `gdg.wiki.recent.${ctx.me?.id || 'anon'}.${ctx.cid}`;
const searchKey = (ctx, q) => ctx.path(`/search?q=${encodeURIComponent(q)}&limit=40`);

// raccourci « / » : ouvre la recherche (ou y place le curseur) depuis n'importe quel écran de la campagne.
// Traité juste après les autres écouteurs : si un écran l'a déjà pris (barre de commande de « Mon espace »), on s'efface.
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.defaultPrevented) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    if (topSheet() || document.querySelector('dialog[open]')) return;
    const r = route();
    if (r.name !== 'campaign' || !views.has('recherche')) return;
    setTimeout(() => {
      if (ev.defaultPrevented) return;
      if (r.view === 'recherche') document.getElementById('wk-sq')?.focus();
      else go(href({ cid: r.cid, view: 'recherche' }));
    }, 0);
  });
}

/** Résultats aplatis (ordre d'affichage) : [{ kind, group, id, href?, srd? , html }]. */
export function results(ctx, data, q) {
  const { esc, icon, th } = ctx;
  const out = [];
  const entries = data?.entries || [];
  const types = [...new Set(entries.map((e) => e.type))].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
  for (const tp of types) {
    for (const e of entries.filter((x) => x.type === tp)) {
      const sub = e.data?.summary || plainText(e.excerpt || '');
      out.push({
        kind: 'entry', group: 'e-' + tp, id: e.id, href: W.entryHref(ctx, e.id),
        html: `${W.portraitHtml(ctx, e, 'sm')}<span class="grow"><span class="t">${markHtml(esc(e.title || t('wiki.untitled')), q)}</span>${sub ? `<span class="s">${markHtml(esc(sub.slice(0, 200)), q)}</span>` : ''}<span class="small muted">${th('wiki.by', { name: e.ownerName || '?' })}${e.visibility !== 'group' ? ` · ${icon('lock')} ${esc(W.visLabel(e.visibility))}` : ''}</span></span>`,
      });
    }
  }
  const cv = CHAR_VIEWS.find((v) => views.has(v));
  for (const c of data?.characters || []) {
    const line = [c.level ? t('wiki.search.level', { n: c.level }) : '', c.ownerName ? t('wiki.by', { name: c.ownerName }) : ''].filter(Boolean).join(' · ');
    out.push({ kind: 'char', group: 'chars', id: c.id, href: cv ? href({ cid: ctx.cid, view: cv, id: c.id }) : null, html: `<span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon('shield')}</span><span class="grow"><span class="t">${markHtml(esc(c.name), q)}</span><span class="small muted">${esc(line)}</span></span>` });
  }
  for (const r of data?.srd || []) {
    const kindLabel = has('wiki.srd.kind.' + r.kind) ? t('wiki.srd.kind.' + r.kind) : r.kind;
    out.push({ kind: 'srd', group: 'srd', id: `${r.kind}:${r.id}`, srd: r, html: `<span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon('book')}</span><span class="grow"><span class="t">${ctx.srdTerm(r)}</span><span class="small muted">${esc(kindLabel)}${ctx.lang === 'fr' && r.sub ? ` · ${esc(r.sub)}` : ''}</span></span>` });
  }
  return out;
}
export function groupLabel(ctx, g) {
  if (g === 'chars') return t('wiki.search.chars');
  if (g === 'srd') return t('wiki.search.srd');
  return W.typesLabel(g.slice(2));
}

export async function openSrd(ctx, r, rule0 = null) {
  const { esc, th } = ctx;
  const kindLabel = has('wiki.srd.kind.' + r.kind) ? t('wiki.srd.kind.' + r.kind) : r.kind;
  const s = ctx.sheet({ title: `${ctx.icon('book')} ${ctx.srdTerm(r)}`, body: W.skel(4), wide: true });
  try {
    const rec = (await ctx.api.get(srdApi(`/${encodeURIComponent(r.kind)}/${encodeURIComponent(r.id)}`)))?.item || {};
    // statistiques de monstre : même règle que les Règles et le bestiaire (réglage du MJ : jamais / après révélation / toujours)
    const rule = r.kind === 'monstre' ? (rule0 || { mode: 'revealed', canSee: () => W.isGm(ctx) }) : null;
    const desc = rule ? (rule.canSee(r.id) ? monsterBody(ctx, rec) : `<p class="muted wk-nostats">${ctx.icon('lock')} ${th(rule.mode === 'never' ? 'reg.srd.hiddenNever' : 'reg.srd.hiddenRevealed')}</p>`)
      : rec?.d ? `<div class="prose" lang="en">${ctx.md(rec.d)}</div>` : '';
    const more = views.has('regles') ? `<p><a class="btn ghost sm" href="${esc(href({ cid: ctx.cid, view: 'regles', id: r.kind, rest: [r.id] }))}">${ctx.icon('book')}<span>${th('reg.srd.openRules')}</span></a></p>` : '';
    s.setBody(`<p class="small muted">${esc(kindLabel)}${ctx.lang === 'fr' && r.sub ? ` · ${esc(r.sub)}` : ''}</p>${desc}${more}<p class="attrib small muted">${th('settings.srd')}</p>`);
  } catch (e) {
    s.setBody(`<p class="bad">${esc(e.message)}</p>`);
  }
}
function activate(ctx, item) {
  if (!item) return;
  const q = String(ctx.ui.q || '').trim();
  if (q.length >= 2) {
    const list = [q, ...(ls.get(recentKey(ctx), []) || []).filter((x) => x !== q)].slice(0, 6);
    ls.set(recentKey(ctx), list);
  }
  if (item.kind === 'srd') { openSrd(ctx, item.srd, ctx.ui._srdRule); return; }
  if (item.href) go(item.href);
}

export default {
  id: 'recherche', title: 'nav.recherche', icon: 'search', nav: true, order: 28,
  onEnter() { setTimeout(() => document.getElementById('wk-sq')?.focus(), 60); },
  render(ctx) {
    const { th, esc, icon } = ctx;
    const pq = ctx.route.params.get('q');
    if (pq && ctx.ui._pq !== pq) { ctx.ui._pq = pq; ctx.ui.q = pq; }
    const q = String(ctx.ui.q || '').trim();
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.recherche')}</h1><p>${th('wiki.search.intro')}</p></div></header>`;
    let list = [];
    let body;
    if (q.length < 2) {
      const recent = ls.get(recentKey(ctx), []) || [];
      body = `<div class="card wk-shint" data-key="hint"><p>${th('wiki.search.hint')}</p><p class="small muted">${th('wiki.search.shortcut')} <kbd>/</kbd> · <kbd>↑</kbd> <kbd>↓</kbd> <kbd>${th('wiki.search.enterKey')}</kbd></p>
        ${recent.length ? `<p class="small"><b>${th('wiki.search.recent')}</b></p><div class="chips">${recent.map((x) => `<button type="button" class="chip" data-a="wk-s-recent" data-q="${esc(x)}">${icon('clock')}<span>${esc(x)}</span></button>`).join('')}</div>` : ''}</div>`;
    } else {
      const res = ctx.use(searchKey(ctx, q));
      if (res.loading) body = W.skelCards(2);
      else if (res.error) body = W.errHtml(ctx, res.error, ctx.path('/search'));
      else {
        list = results(ctx, res.data, q);
        const sel = Math.max(0, Math.min(list.length - 1, Number(ctx.ui.sel) || 0));
        ctx.ui.sel = sel;
        if (!list.length) body = `<div class="card empty" data-key="none"><p>${th('wiki.search.none', { q })}</p></div>`;
        else {
          let html = '';
          let cur = null;
          list.forEach((it, i) => {
            if (it.group !== cur) {
              if (cur !== null) html += '</ul></section>';
              cur = it.group;
              html += `<section class="wk-sgroup" aria-labelledby="sg-${esc(cur)}" data-key="sg-${esc(cur)}"><h2 class="wk-h3" id="sg-${esc(cur)}">${esc(groupLabel(ctx, cur))}</h2><ul class="wk-slist">`;
            }
            // simples titres et listes de liens (lecteurs d'écran) ; le résultat choisi aux flèches porte aria-current
            const attrs = `id="wk-sr-${i}"${i === sel ? ' aria-current="true"' : ''} class="wk-sr${i === sel ? ' on' : ''}" data-i="${i}"`;
            html += `<li data-key="r-${esc(it.id)}">${it.href ? `<a ${attrs} href="${esc(it.href)}" data-a="wk-s-go">${it.html}</a>` : it.kind === 'srd' ? `<button type="button" ${attrs} data-a="wk-s-go">${it.html}</button>` : `<div ${attrs}>${it.html}</div>`}</li>`;
          });
          html += '</ul></section>';
          body = `<p class="small muted" aria-live="polite" data-key="n">${th('wiki.search.count', { n: list.length })}</p><div class="wk-sres" id="wk-slist" role="region" aria-label="${th('wiki.search.results')}" data-key="res">${html}</div>`;
        }
      }
    }
    const box = `<div class="card wk-sbox" data-key="box"><div class="wk-search lg"><label class="sr" for="wk-sq">${th('wiki.search.label')}</label>${icon('search')}
      <input id="wk-sq" type="search" data-bind="q" data-keys="wk-search" value="${esc(ctx.ui.q || '')}" placeholder="${th('wiki.search.placeholderAll')}" autocomplete="off" enterkeyhint="search"${body.includes('id="wk-slist"') ? ' aria-controls="wk-slist"' : ''}></div></div>`;
    ctx.ui._list = list;
    ctx.ui._srdRule = W.useSrdStats(ctx);
    return `${head}${W.subnav(ctx, 'recherche')}${box}${body}`;
  },
  binds: { q: (_v, ctx) => { ctx.ui.sel = 0; } },
  keys: {
    'wk-search': (ev, el, ctx) => {
      const list = ctx.ui._list || [];
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        if (!list.length) return true;
        const n = list.length;
        ctx.ui.sel = ((Number(ctx.ui.sel) || 0) + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n;
        ctx.render();
        setTimeout(() => document.getElementById('wk-sr-' + ctx.ui.sel)?.scrollIntoView({ block: 'nearest' }), 30);
        return true;
      }
      if (ev.key === 'Enter') { activate(ctx, list[Number(ctx.ui.sel) || 0]); return true; }
      if (ev.key === 'Escape') { el.value = ''; ctx.set({ q: '', sel: 0 }); return true; }
      return false;
    },
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-s-go': (el, ctx) => {
      const it = (ctx.ui._list || [])[Number(el.dataset.i)];
      if (!it) return;
      if (it.kind === 'srd') openSrd(ctx, it.srd, ctx.ui._srdRule);
      else activate(ctx, { ...it, href: null }); // le lien navigue lui-même ; on mémorise la recherche
    },
    'wk-s-recent': (el, ctx) => { ctx.set({ q: el.dataset.q, sel: 0 }); const i = document.getElementById('wk-sq'); if (i) { i.value = el.dataset.q; i.focus(); } },
  },
};
