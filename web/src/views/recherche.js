/* Recherche globale (GET /api/campaigns/:cid/search) : entrées lisibles (plein texte), commentaires, personnages
   visibles, contenu des fiches que je vois en entier, règles de la version de la campagne ; résultats groupés et
   surlignés ; clavier (↑ ↓ Entrée, Échap) ; raccourci « / » depuis n'importe quel écran de la campagne. Rien de ce que
   je ne peux pas lire n'apparaît : le serveur filtre.
   3.1 (UX11) : recherche instantanée dès la première lettre (une requête à la fois, la dépassée annulée : _recherche.js),
   accents et fautes de frappe (« dragn » trouve le dragon, passages surlignés par le serveur), filtres (type de résultat,
   auteur, soirée), « chercher dans cette soirée » (#/c/<id>/recherche?session=<id>, depuis la soirée et sa page). */
import { views } from '../core/app.js';
import { go, href, route } from '../core/router.js';
import { topSheet } from '../core/dom.js';
import { ls } from '../core/util.js';
import { api } from '../core/api.js';
import { has, t } from '../core/i18n.js';
import * as W from './_wiki.js';
import { markHtml, plainText } from './_wikilib.js';
import { monsterBody } from './regles.js';
import { srdApi } from '../core/ruleset.js';
import { chercheur, surligne, urlRecherche, FILTRES } from './_recherche.js';

const ORDER = ['npc', 'place', 'faction', 'item', 'creature', 'clue', 'quest', 'rumor', 'theory', 'quote', 'session', 'loot', 'stash', 'debt', 'relation', 'note', 'event', 'handout', 'map', 'pin', 'question'];
const CHAR_VIEWS = ['personnage', 'perso', 'personnages', 'fiche', 'groupe'];
const recentKey = (ctx) => `gdg.wiki.recent.${ctx.me?.id || 'anon'}.${ctx.cid}`;
const ch = chercheur({ get: (url, o) => api.get(url, o) });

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

/** Titre surligné : passages du serveur (accents, fautes), sinon les mots de la saisie. */
const titreHtml = (ctx, titre, match, q) => (match?.title?.length ? surligne(ctx.esc, titre, match.title) : markHtml(ctx.esc(titre), q));
/** Extrait surligné du serveur, ou ''. */
const extraitHtml = (ctx, match) => (match?.extrait?.texte ? surligne(ctx.esc, match.extrait.texte, match.extrait.hl) : '');

/** Résultats aplatis (ordre d'affichage) : [{ kind, group, id, href?, srd?, entryId?, charId?, html }]. */
export function results(ctx, data, q) {
  const { esc, icon, th } = ctx;
  const out = [];
  const entries = data?.entries || [];
  const types = [...new Set(entries.map((e) => e.type))].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
  for (const tp of types) {
    for (const e of entries.filter((x) => x.type === tp)) {
      const ex = extraitHtml(ctx, e.match);
      const sub = ex ? '' : e.data?.summary || plainText(e.excerpt || '');
      out.push({
        kind: 'entry', group: 'e-' + tp, id: e.id, entryId: e.id, href: W.entryHref(ctx, e.id),
        html: `${W.portraitHtml(ctx, e, 'sm')}<span class="grow"><span class="t">${titreHtml(ctx, e.title || t('wiki.untitled'), e.match, q)}</span>${ex ? `<span class="s rwd-ex">${ex}</span>` : sub ? `<span class="s">${markHtml(esc(sub.slice(0, 200)), q)}</span>` : ''}<span class="small muted">${th('wiki.by', { name: e.ownerName || '?' })}${e.visibility !== 'group' ? ` · ${icon('lock')} ${esc(W.visLabel(e.visibility))}` : ''}</span></span>`,
      });
    }
  }
  for (const c of data?.comments || []) {
    out.push({
      kind: 'comment', group: 'comments', id: 'c-' + c.id, entryId: c.entryId, href: W.entryHref(ctx, c.entryId),
      html: `<span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon('chat')}</span><span class="grow"><span class="t">${esc(c.entryTitle || t('wiki.untitled'))}</span><span class="s rwd-ex">${extraitHtml(ctx, c.match)}</span><span class="small muted">${th('rwd.commentBy', { name: c.authorName || '?' })}</span></span>`,
    });
  }
  const cv = CHAR_VIEWS.find((v) => views.has(v));
  for (const c of data?.characters || []) {
    const line = [c.level ? t('wiki.search.level', { n: c.level }) : '', c.ownerName ? t('wiki.by', { name: c.ownerName }) : ''].filter(Boolean).join(' · ');
    out.push({ kind: 'char', group: 'chars', id: c.id, charId: c.id, href: cv ? href({ cid: ctx.cid, view: cv, id: c.id }) : null, html: `<span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon('shield')}</span><span class="grow"><span class="t">${markHtml(esc(c.name), q)}</span><span class="small muted">${esc(line)}</span></span>` });
  }
  for (const f of data?.fiche || []) {
    const champ = has('rwd.champ.' + f.champ) ? t('rwd.champ.' + f.champ) : f.champ;
    out.push({ kind: 'fiche', group: 'fiche', id: 'f-' + f.id, charId: f.characterId, href: cv ? href({ cid: ctx.cid, view: cv, id: f.characterId }) : null, html: `<span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon('scroll')}</span><span class="grow"><span class="t">${esc(f.name)} · ${esc(champ)}</span><span class="s rwd-ex">${extraitHtml(ctx, f.match)}</span></span>` });
  }
  // règles : plein texte (avec extrait) puis les noms trouvés par la recherche de la référence (fiches maison comprises)
  const vus = new Set();
  const srdLine = (r, ex) => {
    const kindLabel = has('wiki.srd.kind.' + r.kind) ? t('wiki.srd.kind.' + r.kind) : r.kind;
    return `<span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon('book')}</span><span class="grow"><span class="t">${ctx.srdTerm(r)}</span>${ex ? `<span class="s rwd-ex" lang="en">${ex}</span>` : ''}<span class="small muted">${esc(kindLabel)}${ctx.lang === 'fr' && r.sub ? ` · ${esc(r.sub)}` : ''}${r.hidden ? ` · ${icon('eyeoff')} ${th('rwd.hiddenRef')}` : ''}</span></span>`;
  };
  for (const r of data?.regles || []) {
    vus.add(`${r.kind}:${r.id}`);
    out.push({ kind: 'srd', group: 'srd', id: `${r.kind}:${r.id}`, srd: r, html: srdLine(r, extraitHtml(ctx, r.match)) });
  }
  for (const r of data?.srd || []) {
    if (vus.has(`${r.kind}:${r.id}`)) continue;
    out.push({ kind: 'srd', group: 'srd', id: `${r.kind}:${r.id}`, srd: r, html: srdLine(r, '') });
  }
  return out;
}
export function groupLabel(ctx, g) {
  if (g === 'chars') return t('wiki.search.chars');
  if (g === 'srd') return t('wiki.search.srd');
  if (g === 'comments') return t('rwd.g.comments');
  if (g === 'fiche') return t('rwd.g.fiche');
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

const filtreDe = (ctx) => (FILTRES.includes(ctx.ui.filtre) ? ctx.ui.filtre : 'tout');
const urlDe = (ctx, q) => (q ? urlRecherche(ctx.path(''), { q, filtre: filtreDe(ctx), auteur: ctx.ui.auteur || '', session: ctx.ui.session || '' }) : '');

/** Lance (ou reprend dans la mémoire du chercheur) la recherche de l'adresse ; rend la réponse connue la plus récente. */
function reponse(ctx, url) {
  const cid = ctx.cid;
  if (!url) { ch.annuler(); return null; }
  if (ch.derniere !== url) {
    let pendant = true;
    ch.lancer(url, (err, data, u) => {
      ctx.ui._res = { cid, url: u, data, error: err };
      // réponse arrivée plus tard : nouveau rendu si l'écran est toujours là
      if (!pendant && route().view === 'recherche' && route().cid === cid) ctx.render();
    });
    pendant = false;
  }
  const r = ctx.ui._res;
  return r && r.cid === cid ? r : null;
}

/** Puces de filtre, auteur, soirée. */
function filtresHtml(ctx, filtre, sessions) {
  const { th, esc, icon } = ctx;
  const chips = FILTRES.map((f) => `<button type="button" class="chip" data-a="rwd-filtre" data-f="${f}" aria-pressed="${f === filtre}">${th('rwd.f.' + f)}</button>`).join('');
  const membres = W.members(ctx);
  const auteur = String(ctx.ui.auteur || '');
  const session = String(ctx.ui.session || '');
  const optsA = [['', th('rwd.anyone')], ['me', th('rwd.me')], ...membres.filter((m) => m.id !== ctx.me?.id).map((m) => [m.id, esc(m.displayName || m.name || '?')])]
    .map(([v, l]) => `<option value="${esc(v)}"${v === auteur ? ' selected' : ''}>${l}</option>`).join('');
  const liste = sessions.some((s) => s.id === session) || !session ? sessions : [{ id: session, title: t('rwd.thisSession') }, ...sessions];
  const optsS = [['', th('rwd.anySession')], ...liste.map((s) => [s.id, esc(s.title || t('wiki.untitled'))])]
    .map(([v, l]) => `<option value="${esc(v)}"${v === session ? ' selected' : ''}>${l}</option>`).join('');
  return `<div class="rwd-filtres" data-key="filtres">
    <div class="chips rwd-chips" role="group" aria-label="${th('rwd.f.label')}">${chips}</div>
    <div class="rwd-sel">
      <label class="rwd-l"><span>${icon('user')}<span>${th('rwd.author')}</span></span><select id="rwd-auteur" data-a="rwd-auteur">${optsA}</select></label>
      <label class="rwd-l"><span>${icon('calendar')}<span>${th('rwd.session')}</span></span><select id="rwd-session" data-a="rwd-session">${optsS}</select></label>
    </div>
  </div>`;
}
/** Quitter « dans cette soirée » : l'adresse ne la garde plus non plus (pas de rendu avant : l'adresse encore porteuse
 *  de ?session= la ferait reprendre aussitôt). */
function sansSoiree(ctx, extra = {}) {
  const patch = { session: '', _ps: '', sel: 0, ...extra };
  if (!ctx.route.params.get('session')) { ctx.set(patch); return; }
  Object.assign(ctx.ui, patch);
  go(href({ cid: ctx.cid, view: 'recherche' }, ctx.ui.q ? { q: ctx.ui.q } : {}));
}

export const lazy = { id: 'recherche', title: 'nav.recherche', icon: 'search', nav: true, order: 28 };
export default {
  ...lazy,
  onEnter() { setTimeout(() => document.getElementById('wk-sq')?.focus(), 60); },
  render(ctx) {
    const { th, esc, icon } = ctx;
    const pq = ctx.route.params.get('q');
    if (pq && ctx.ui._pq !== pq) { ctx.ui._pq = pq; ctx.ui.q = pq; }
    const ps = ctx.route.params.get('session');
    if (ps && ctx.ui._ps !== ps) { ctx.ui._ps = ps; ctx.ui.session = ps; }
    const q = String(ctx.ui.q || '').trim();
    const filtre = filtreDe(ctx);
    const sessions = ctx.use(ctx.path('/entries?type=session&limit=40&sort=created')).data?.items || [];
    const sessionNom = ctx.ui.session ? (sessions.find((s) => s.id === ctx.ui.session)?.title || t('rwd.thisSession')) : '';
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.recherche')}</h1><p>${th('wiki.search.intro')}</p></div></header>`;
    const url = urlDe(ctx, q);
    const res = reponse(ctx, url);
    let list = [];
    let body;
    if (!q) {
      const recent = ls.get(recentKey(ctx), []) || [];
      body = `<div class="card wk-shint" data-key="hint"><p>${th('rwd.hint')}</p><p class="small muted">${th('wiki.search.shortcut')} <kbd>/</kbd> · <kbd>Ctrl</kbd>+<kbd>K</kbd> · <kbd>↑</kbd> <kbd>↓</kbd> <kbd>${th('wiki.search.enterKey')}</kbd></p>
        ${recent.length ? `<p class="small"><b>${th('wiki.search.recent')}</b></p><div class="chips">${recent.map((x) => `<button type="button" class="chip" data-a="wk-s-recent" data-q="${esc(x)}">${icon('clock')}<span>${esc(x)}</span></button>`).join('')}</div>` : ''}</div>`;
    } else if (!res) body = W.skelCards(2);
    else if (res.error && res.url === url) body = W.errHtml(ctx, res.error, '');
    else {
      // réponse d'une saisie précédente pendant que la suivante arrive : gardée, marquée « en cours » (pas de clignotement)
      const busy = res.url !== url;
      list = res.error ? [] : results(ctx, res.data, q);
      const sel = Math.max(0, Math.min(list.length - 1, Number(ctx.ui.sel) || 0));
      ctx.ui.sel = sel;
      if (!list.length) {
        body = busy ? W.skelCards(1) : `<div class="card empty" data-key="none"><p>${th('wiki.search.none', { q })}</p>${ctx.ui.session || ctx.ui.auteur || filtre !== 'tout' ? `<p><button type="button" class="btn ghost sm" data-a="rwd-tout">${th('rwd.everywhere')}</button></p>` : ''}</div>`;
      } else {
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
        const approx = res.data?.fuzzy ? `<p class="small rwd-approx" data-key="approx">${icon('spark')}<span>${th('rwd.approx', { q })}</span></p>` : '';
        body = `<p class="small muted" aria-live="polite" data-key="n">${th('wiki.search.count', { n: list.length })}</p>${approx}<div class="wk-sres${busy ? ' rwd-busy' : ''}" id="wk-slist" role="region" aria-label="${th('wiki.search.results')}"${busy ? ' aria-busy="true"' : ''} data-key="res">${html}</div>`;
      }
    }
    const dans = ctx.ui.session ? `<p class="rwd-dans" data-key="dans">${icon('calendar')}<span>${th('rwd.inSession', { name: sessionNom })}</span><button type="button" class="btn ghost sm" data-a="rwd-session-off">${th('rwd.everywhere')}</button></p>` : '';
    const box = `<div class="card wk-sbox" data-key="box"><div class="wk-search lg"><label class="sr" for="wk-sq">${th('wiki.search.label')}</label>${icon('search')}
      <input id="wk-sq" type="search" data-bind="q" data-keys="wk-search" value="${esc(ctx.ui.q || '')}" placeholder="${th('wiki.search.placeholderAll')}" autocomplete="off" enterkeyhint="search"${body.includes('id="wk-slist"') ? ' aria-controls="wk-slist"' : ''}></div>${dans}${filtresHtml(ctx, filtre, sessions)}</div>`;
    ctx.ui._list = list;
    ctx.ui._srdRule = W.useSrdStats(ctx);
    return `${head}${W.subnav(ctx, 'recherche')}${box}${body}`;
  },
  // chaque frappe : recherche lancée tout de suite (la pause et l'annulation sont celles du chercheur), rendu ensuite
  binds: { q: (v, ctx) => { ctx.ui.sel = 0; reponse(ctx, urlDe(ctx, String(v || '').trim())); } },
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
    'rwd-filtre': (el, ctx) => { ctx.set({ filtre: el.dataset.f, sel: 0 }); document.getElementById('wk-sq')?.focus(); },
    'rwd-auteur': (el, ctx) => ctx.set({ auteur: el.value, sel: 0 }),
    'rwd-session': (el, ctx) => { if (el.value) ctx.set({ session: el.value, sel: 0 }); else sansSoiree(ctx); },
    'rwd-session-off': (el, ctx) => sansSoiree(ctx),
    'rwd-tout': (el, ctx) => sansSoiree(ctx, { auteur: '', filtre: 'tout' }),
  },
};
