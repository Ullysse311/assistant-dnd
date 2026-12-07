/* Journal de toutes les versions dans l'aide (2.10) : Aide → Journal des versions (#/c/<cid>/aide/journal, et
   #/c/<cid>/aide/journal/<version> pour une version entière). Lu par pages (GET /api/help/changelog, 5 versions,
   « Voir les versions précédentes ») ; le détail d'une version est demandé quand on le déplie ; la recherche d'un mot
   se fait sur le serveur (toutes les versions) ; filtre « Ce qui me concerne » (par défaut, d'après les rôles du
   compte rendus par le serveur) ou « Tout » (shared/help.js filterBlocks). Hors ligne : comme l'index de l'aide, les
   pages déjà lues restent dans le cache de l'onglet. Branché dans la vue aide.js (rendu, actions, formulaire). */
import { JOURNAL_ID, JOURNAL_PAGE, journalKey, filterBlocks, isVersion, tokens, helpHash, stripRoleTag, markHtml } from './_aide-logic.js';
import { introBody, useHelp } from './_aide.js';

const TTL = 30 * 60 * 1000;
const SEARCH_PAGE = 10;
const vid = (v) => String(v).replace(/[^0-9a-z]+/gi, '-');
const lang = (ctx) => (ctx.lang === 'en' ? 'en' : 'fr');
const cap = (s) => { const v = String(s || ''); return v ? v[0].toLocaleUpperCase() + v.slice(1) : v; };
const useKey = (ctx, k) => ctx.use(k, { ttl: TTL });

// ------------------------------------------------------------ morceaux
function crumbs(ctx, inVersion) {
  const { th, esc, icon } = ctx;
  return `<nav class="aide-crumbs small" aria-label="${th('aide.guide.crumbs')}" data-key="crumbs"><a href="${esc(helpHash(ctx.cid))}">${icon('chevl')}<span>${th('outils.help.title')}</span></a>${inVersion ? `<span aria-hidden="true">›</span><a href="${esc(helpHash(ctx.cid, JOURNAL_ID))}">${th('jr.title')}</a>` : ''}</nav>`;
}
const header = (ctx) => `<header class="view-h" data-key="head"><div><h1>${ctx.icon('scroll')} ${ctx.th('jr.title')}</h1><p>${ctx.th('jr.intro')}</p></div></header>`;

function toolbar(ctx, roles) {
  const { th, esc, icon, t } = ctx;
  const mode = ctx.ui.jf === 'all' ? 'all' : 'me';
  const who = (roles || []).map((r) => t(`jr.roleWho.${r}`)).join(', ');
  const hint = mode === 'all' ? th('jr.filter.hintAll')
    : `${roles ? th('jr.filter.hint', { roles: who }) : ''}${roles && !roles.includes('admin') ? ` ${th('jr.filter.hintDev')}` : ''}`;
  return `<section class="card jr-tools" data-key="tools" aria-label="${th('jr.filter.label')}">
    <form class="aide-search jr-search" role="search" data-form="jr-search" data-key="jsearch" novalidate>
      <label class="sr" for="jr-q">${th('jr.search.label')}</label>${icon('search')}
      <input id="jr-q" name="q" type="search" data-bind="jq" data-keep="1" value="${esc(ctx.ui.jq || '')}" placeholder="${th('jr.search.ph')}" autocomplete="off" spellcheck="false" enterkeyhint="search">
    </form>
    <div class="seg jr-seg" role="radiogroup" aria-label="${th('jr.filter.label')}" data-key="jseg">
      ${['me', 'all'].map((m) => `<label><input type="radio" name="jr-f" value="${m}" data-a="jr-filter"${m === mode ? ' checked' : ''}><span>${th(`jr.filter.${m}`)}</span></label>`).join('')}
    </div>
    <p class="small muted jr-hint" data-key="jhint">${hint}</p></section>`;
}

function pills(ctx, b) {
  const { th } = ctx;
  const out = (b.roles || []).map((r) => `<span class="pill jr-role" data-role="${r}">${th(`jr.role.${r}`)}</span>`);
  if (b.kind) out.push(`<span class="pill jr-kind">${th(`jr.kind.${b.kind}`)}</span>`);
  return out.length ? `<span class="jr-pills">${out.join('')}</span>` : '';
}
/** Texte d'un bloc (Markdown sûr, mots cherchés surlignés), ses étiquettes de rôle en tête du premier paragraphe. */
function blockBody(ctx, index, b, toks) {
  const tags = pills(ctx, b);
  if (b.md == null) return `<p>${tags}<strong>${markHtml(ctx.esc(b.text), toks)}</strong></p>`;
  const html = markHtml(introBody(ctx, index, stripRoleTag(b.md)), toks);
  return html.startsWith('<p>') ? `<p>${tags}${html.slice(3)}` : `${tags ? `<p>${tags}</p>` : ''}${html}`;
}
/** Blocs (puces et paragraphes) dans l'ordre : puces regroupées en listes, paragraphes à part. */
function seqHtml(ctx, index, blocks, toks) {
  let out = ''; let ul = '';
  const close = () => { if (ul) { out += `<ul class="jr-l">${ul}</ul>`; ul = ''; } };
  for (const b of blocks) {
    if (b.type === 'p') { close(); out += `<div class="jr-p prose aide-prose">${blockBody(ctx, index, b, toks)}</div>`; }
    else ul += `<li class="jr-it"><div class="jr-md prose aide-prose">${blockBody(ctx, index, b, toks)}</div></li>`;
  }
  close();
  return out;
}
/** Blocs filtrés (« Ce qui me concerne » / « Tout ») : ceux du compte, puis ceux des autres rôles repliés. */
function blocksHtml(ctx, index, blocks, { roles, toks, key, emptyHint = true }) {
  const mode = ctx.ui.jf === 'all' ? 'all' : 'me';
  const f = filterBlocks(blocks, { roles: roles || ['player'], mode });
  const names = f.foldedRoles.map((r) => ctx.t(`jr.roleWho.${r}`)).join(', ');
  const folded = f.folded.length ? `<details class="jr-other" data-key="fo-${key}"><summary>${ctx.icon('chev')}<span>${ctx.th('jr.folded', { n: f.folded.length, roles: names })}</span></summary>${seqHtml(ctx, index, f.folded, toks)}</details>` : '';
  if (!f.shown.length && !folded) return emptyHint && f.hidden ? `<p class="small muted jr-empty">${ctx.th('jr.empty')}</p>` : '';
  return `${seqHtml(ctx, index, f.shown, toks)}${folded}`;
}

function linkBtn(ctx, v) {
  const { th, esc, icon } = ctx;
  const url = helpHash(ctx.cid, JOURNAL_ID, v);
  return `<button type="button" class="iconbtn sm aide-link" data-a="aide-copy" data-href="${esc(url)}" aria-label="${th('jr.link', { v })}" title="${th('jr.link', { v })}">${icon('link')}</button>`;
}
function versionHead(ctx, r, { level = 'h2', link = true } = {}) {
  const { th, esc } = ctx;
  const id = `jr-h-${vid(r.version)}`;
  const tags = `${r.current ? ` <span class="pill ok">${th('jr.current')}</span>` : ''}${r.fallback ? ` <span class="pill warn" lang="${esc(r.lang)}">${th('jr.otherLang')}</span>` : ''}`;
  return `<header class="jr-vh"><div class="jr-vt"><${level} id="${id}" tabindex="-1"><span class="jr-num">${esc(r.version)}</span>${tags}</${level}>
      ${r.date ? `<span class="small muted jr-date">${esc(r.date)}</span>` : ''}</div>${link ? linkBtn(ctx, r.version) : ''}</header>
    ${r.title ? `<p class="jr-title"${r.fallback ? ` lang="${esc(r.lang)}"` : ''}>${esc(cap(r.title))}</p>` : ''}`;
}
function detailHtml(ctx, index, full, roles) {
  return full.detail.map((g, i) => {
    const body = blocksHtml(ctx, index, g.blocks, { roles, toks: [], key: `${vid(full.version)}-${i}`, emptyHint: false });
    if (!body) return '';
    return `<section class="jr-g" data-key="g-${i}">${g.head ? `<h3>${ctx.esc(g.head)}</h3>` : ''}${body}</section>`;
  }).join('') || `<p class="small muted jr-empty">${ctx.th('jr.empty')}</p>`;
}

/** Carte d'une version : en-tête, points « En bref » filtrés, détail à déplier (chargé à la demande). */
function versionCard(ctx, index, r, roles, { open = false, full = null } = {}) {
  const { th, esc, icon } = ctx;
  const v = r.version;
  const isOpen = open || !!ctx.ui.jopen?.[v];
  const n = full ? full.detail.reduce((k, g) => k + g.blocks.length, 0) : r.nDetail || 0;
  let detail = '';
  if (isOpen && n) {
    const q = full ? { data: { items: [full] } } : useKey(ctx, journalKey(lang(ctx), { version: v }));
    const it = q.data?.items?.[0];
    detail = it ? detailHtml(ctx, index, it, roles)
      : q.error ? `<p class="bad small">${th('jr.error')}</p>` : `<p class="small muted" aria-busy="true">${th('jr.detailLoading')}</p>`;
  }
  const brief = blocksHtml(ctx, index, r.brief || [], { roles, toks: [], key: `b-${vid(v)}` });
  const toggle = n && !open ? `<button type="button" class="btn sm ghost jr-more" data-a="jr-detail" data-v="${esc(v)}" aria-expanded="${isOpen}" aria-controls="jr-d-${vid(v)}">${icon(isOpen ? 'chevu' : 'chevd')}<span>${th('jr.detailN', { n })}</span></button>` : '';
  return `<article class="card jr-v${r.current ? ' jr-cur' : ''}" data-key="v-${esc(v)}" data-version="${esc(v)}" aria-labelledby="jr-h-${vid(v)}"${r.fallback ? ` lang="${esc(r.lang)}"` : ''}>
    ${versionHead(ctx, r)}
    <div class="jr-brief${(r.brief || []).length > 6 && r.brief.every((b) => b.md == null) ? ' jr-titles' : ''}" data-key="brief">${brief}</div>
    ${toggle}${n ? `<div class="jr-detail" id="jr-d-${vid(v)}" data-key="detail"${isOpen ? '' : ' hidden'}>${detail}</div>` : ''}</article>`;
}

// ------------------------------------------------------------ écrans
function listHtml(ctx, index) {
  const { th, esc, icon } = ctx;
  const pages = ctx.ui.jpages?.length ? ctx.ui.jpages : [''];
  const items = []; let next = null; let roles = null; let pending = false; let error = null;
  for (const before of pages) {
    const q = useKey(ctx, journalKey(lang(ctx), { before }));
    if (!q.data) { pending = !q.error; error = q.error; break; }
    // page tout juste demandée par « Voir les versions précédentes » : sa première version prendra le focus
    if (before && ctx.ui.jfocusPage === before) { ctx.ui.jfocusPage = null; ctx.ui.jfocus = q.data.items[0]?.version || null; ctx.announce(ctx.t('jr.olderSr', { n: q.data.items.length })); }
    items.push(...q.data.items); next = q.data.next; roles = q.data.roles;
  }
  const cards = items.map((r) => versionCard(ctx, index, r, roles)).join('');
  const foot = error ? `<p class="bad" role="alert" data-key="err">${th('jr.error')}</p>`
    : pending ? `<div class="card" aria-busy="true" data-key="loading"><p class="small muted">${th('jr.loading')}</p><span class="skel"></span><span class="skel" style="width:70%"></span></div>`
      : next ? `<div class="row jr-pager" data-key="pager"><button type="button" class="btn" data-a="jr-more" data-next="${esc(next)}">${icon('chevd')}<span>${th('jr.older')}</span></button></div>`
        : items.length ? `<p class="small muted jr-end" data-key="end">${th('jr.end')}</p>` : '';
  focusPending(ctx);
  return `${toolbar(ctx, roles)}<div class="jr-list" data-key="list" aria-live="off">${cards}</div>${foot}`;
}

function searchHtml(ctx, index, text) {
  const { th, esc, icon } = ctx;
  const sp = ctx.ui.jsp?.q === text ? ctx.ui.jsp.pages : [''];
  const items = []; let next = null; let roles = null; let total = null; let pending = false; let error = null;
  for (const before of sp) {
    const q = useKey(ctx, journalKey(lang(ctx), { q: text, before, limit: SEARCH_PAGE }));
    if (!q.data) { pending = !q.error; error = q.error; break; }
    items.push(...q.data.items); next = q.data.next; roles = q.data.roles; total = q.data.total;
  }
  const toks = tokens(text);
  const count = total == null ? '' : `<p class="aide-count small muted" role="status" aria-live="polite" data-key="jcount">${total ? th('jr.search.count', { n: total, q: text }) : th('jr.search.none', { q: text })}</p>`;
  const cards = items.map((r) => `<article class="card jr-v jr-hit${r.current ? ' jr-cur' : ''}" data-key="h-${esc(r.version)}" data-version="${esc(r.version)}" aria-labelledby="jr-h-${vid(r.version)}"${r.fallback ? ` lang="${esc(r.lang)}"` : ''}>
      ${versionHead(ctx, r, { link: false })}
      <div class="jr-brief">${blocksHtml(ctx, index, r.hits, { roles, toks, key: `s-${vid(r.version)}` })}</div>
      <a class="btn sm ghost" href="${esc(helpHash(ctx.cid, JOURNAL_ID, r.version))}" data-a="jr-open">${icon('right')}<span>${th('jr.seeVersion', { v: r.version })}</span></a></article>`).join('');
  const foot = error ? `<p class="bad" role="alert">${th('jr.error')}</p>`
    : pending ? `<p class="small muted" aria-busy="true" data-key="sloading">${th('jr.loading')}</p>`
      : next ? `<div class="row jr-pager" data-key="spager"><button type="button" class="btn" data-a="jr-smore" data-next="${esc(next)}">${icon('chevd')}<span>${th('jr.search.more')}</span></button></div>` : '';
  return `${toolbar(ctx, roles)}${count}<div class="jr-list" data-key="slist">${cards}</div>${foot}`;
}

function oneHtml(ctx, index, v) {
  const { th, esc, icon } = ctx;
  const q = useKey(ctx, journalKey(lang(ctx), { version: v }));
  const back = `<div class="row jr-pager" data-key="back"><a class="btn" href="${esc(helpHash(ctx.cid, JOURNAL_ID))}">${icon('scroll')}<span>${th('jr.all')}</span></a></div>`;
  if (q.error) return `${toolbar(ctx, null)}<div class="card empty" data-key="missing"><p>${th(q.error.status === 404 ? 'jr.missing' : 'jr.error')}</p></div>${back}`;
  const it = q.data?.items?.[0];
  if (!it) return `${toolbar(ctx, null)}<div class="card" aria-busy="true"><span class="skel" style="width:40%"></span><span class="skel"></span></div>`;
  return `${toolbar(ctx, q.data.roles)}${versionCard(ctx, index, it, q.data.roles, { open: true, full: it })}${back}`;
}

// focus sur la première version d'une page tout juste chargée (« Voir les versions précédentes »)
function focusPending(ctx) {
  const v = ctx.ui.jfocus;
  if (!v) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = document.getElementById(`jr-h-${vid(v)}`);
    if (!el) return;
    ctx.ui.jfocus = null;
    el.focus({ preventScroll: true });
    el.closest('.jr-v')?.scrollIntoView({ block: 'start' });
  }));
}

/** Écran du journal (vue aide.js) : liste, recherche, ou une version entière (rest[0] = « X.Y.Z »). */
export function journalHtml(ctx) {
  const index = useHelp(ctx).data || null; // pour les liens vers les guides lisibles par le compte
  const v = ctx.route.rest?.[0];
  const text = String(ctx.ui.jqs || '').trim();
  const body = text.length >= 2 ? searchHtml(ctx, index, text) : isVersion(v) ? oneHtml(ctx, index, v) : listHtml(ctx, index);
  return `${crumbs(ctx, isVersion(v) && text.length < 2)}${header(ctx)}${body}`;
}

// ------------------------------------------------------------ gestes
let commitTimer = null;
const commit = (ctx) => { clearTimeout(commitTimer); commitTimer = null; ctx.ui.jqs = String(ctx.ui.jq || '').trim(); ctx.render(); };
export const journalBinds = {
  // recherche lancée 350 ms après la dernière touche (une requête par mot, pas par lettre)
  jq: (val, ctx) => { clearTimeout(commitTimer); commitTimer = setTimeout(() => commit(ctx), 350); },
};
export const journalForms = {
  'jr-search': (form, ctx, v) => { ctx.ui.jq = String(v.q ?? ctx.ui.jq ?? ''); commit(ctx); },
};
export const journalActions = {
  'jr-filter': (el, ctx) => ctx.set({ jf: el.value === 'all' ? 'all' : 'me' }),
  'jr-detail': (el, ctx) => { const v = el.dataset.v; ctx.set({ jopen: { ...(ctx.ui.jopen || {}), [v]: !ctx.ui.jopen?.[v] } }); },
  'jr-more': (el, ctx) => {
    const pages = ctx.ui.jpages?.length ? ctx.ui.jpages : [''];
    const next = el.dataset.next;
    if (!next || pages.includes(next)) return;
    ctx.set({ jpages: [...pages, next], jfocusPage: next });
  },
  'jr-smore': (el, ctx) => {
    const text = String(ctx.ui.jqs || '').trim();
    const cur = ctx.ui.jsp?.q === text ? ctx.ui.jsp.pages : [''];
    if (el.dataset.next && !cur.includes(el.dataset.next)) ctx.set({ jsp: { q: text, pages: [...cur, el.dataset.next] } });
  },
  // une version ouverte depuis un résultat : la recherche s'efface (le lien mène à la version)
  'jr-open': (el, ctx) => { ctx.ui.jq = ''; ctx.ui.jqs = ''; const i = document.getElementById('jr-q'); if (i) i.value = ''; },
};
export { JOURNAL_ID, JOURNAL_PAGE };
