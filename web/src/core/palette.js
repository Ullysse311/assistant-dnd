/* Palette de commandes universelle (3.0, UX1, chantier palette-annuler). Chargée au premier usage (import() depuis
   core/actions.js : rien dans le socle au-delà du raccourci et des boutons) : Ctrl+K (⌘K), loupe de l'en-tête, bouton
   de la barre de commande, geste « tirer depuis le haut » (gestes-panneaux, évènement gdg:geste), bouton « une main ».

   Un seul champ (role="combobox", liste role="listbox", aria-activedescendant, nombre de résultats annoncé) réunit :
   Aller à (écrans permis), Faire (barre de commande de la fiche : commandPreview/runCommand de views/_espace.js,
   réutilisés tels quels ; annuler, rétablir ; suggestions de l'écran), Chercher (GET …/search, mise en forme de
   views/recherche.js) et Lancer (dés, jets de la fiche). L'analyse est pure : core/palette-logic.js.
   Une commande qui modifie passe par les mêmes routes, confirmations et annulations (pile commune, UX6) que l'écran.
   Entrée ouvre le résultat choisi (sans résultat choisi : la saisie part comme une commande, et la barre dit si elle ne
   la comprend pas) ; Maj+Entrée l'ouvre dans le panneau latéral (UX17) quand il existe ; Échap ou Ctrl+K referment.
   Compatible avec la barre de commande d'avant (formulaire .esp-cmd, aperçu #esp-cmd-p-global) pour qui peut écrire. */
import { app, views } from './app.js';
import { sheet, toast, morph } from './dom.js';
import { t, th, getLang, DICTS, termText } from './i18n.js';
import { go, href } from './router.js';
import { ls, esc } from './util.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { canUndo, lastUndoLabel, canRedo, lastRedoLabel } from './undo.js';
import { undoLast, redoLast } from './actions.js';
import { navViews } from './shell.js';
import { analyse, mergeSearch, defaultIndex, step, suggestionsFor, pushRecent, panelTarget, checkTerm } from './palette-logic.js';
import { commandPreview, runCommand, rollDice, shownChar, writable } from '../views/_espace.js';
import { results as searchResults, openSrd } from '../views/recherche.js';
import { chercheur, urlRecherche } from '../views/_recherche.js';
import { derive } from '../../../shared/rules/index.js';
import { store } from './store.js';
import { vignetteHtml, visuelsParFiche } from '../views/_visuels-icones.js'; // 4.0 (finitions-b) : vignettes des fiches
import { userPrefs } from './prefs.js';
// 3.2 (lot 10, UX14) : commandes vocales (reconnaissance sur l'appareil seulement ; phrase montrée, puis confirmée)
import { etatVoix, iconeEtatVoix, surEtatVoix, installerVoix, ecouterVoix } from './voix.js';
import { versCommande } from './voix-logic.js';

const recentKey = (ctx) => `gdg.pal.recent.${ctx.me?.id || 'anon'}.${ctx.cid}`;
/** Écrans hors des onglets que la palette propose aussi (si le rôle les permet). */
const EXTRA_VIEWS = ['corbeille'];
const GROUP_ICON = { go: 'right', do: 'bolt', search: 'search', roll: 'dice', recent: 'clock' };

let cur = null; // palette ouverte : { s, ctx, q, items, sel, seq, found }

/** Ouvre la palette (ou y remet le curseur). o.q : texte de départ. */
export function openPalette(ctx, o = {}) {
  ctx = ctx || app.ctx();
  if (!ctx?.cid) return null;
  if (cur) { const i = input(); if (i) { if (o.q) { i.value = o.q; update(); } i.focus(); } return cur.s; }
  const canAct = writable(ctx);
  const voix = userPrefs().voiceCommands === true; // coupées par défaut (Réglages › Apparence)
  const form = `<form class="${canAct ? 'esp-cmd ' : ''}pal-form" data-key="pal-form" role="search" aria-label="${th('pal.title')}" novalidate>
      <span class="esp-cmd-i pal-i" aria-hidden="true">${icon('search')}</span>
      <label class="sr" for="pal-q">${th('pal.label')}</label>
      <input id="pal-q" name="q" type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" aria-describedby="pal-count pal-keys"
        autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" placeholder="${th(canAct ? 'pal.ph' : 'pal.phGuest')}" value="${esc(o.q || '')}" autofocus>
      ${voix ? micHtml(etatVoix(), false) : ''}
      ${canAct ? `<button type="submit" class="btn primary sm">${th('espace.cmd.go')}</button>
      <button type="button" class="iconbtn sm" data-a="esp-cmd-help" aria-label="${th('espace.cmd.help')}" title="${th('espace.cmd.help')}">${icon('question')}</button>` : ''}
    </form>
    ${voix ? `<div class="pal-voix" id="pal-voix" data-key="pal-voix">${voixBloc(etatVoix())}</div><p class="pal-voix-dit" id="pal-voix-dit" aria-live="polite"></p>` : ''}
    ${canAct ? '<p class="esp-cmd-prev pal-prev" id="esp-cmd-p-global" aria-live="polite"></p>' : ''}
    <p class="sr" id="pal-count" aria-live="polite" aria-atomic="true"></p>
    <div class="pal-list" id="pal-list" role="listbox" aria-label="${th('pal.results')}"></div>
    <p class="hint pal-keys" id="pal-keys"><kbd>↑</kbd> <kbd>↓</kbd> ${th('pal.k.move')} · <kbd>${th('wiki.search.enterKey')}</kbd> ${th('pal.k.open')} · <kbd>${th('pal.k.shift')}</kbd>+<kbd>${th('wiki.search.enterKey')}</kbd> ${th('pal.k.side')} · <kbd>${th('pal.k.esc')}</kbd> ${th('pal.k.close')}</p>`;
  const s = sheet({ title: `${icon('search')} ${th('pal.title')}`, label: t('pal.title'), cls: 'pal-sheet', body: form, onClose: () => { if (cur?.s === s) { finVoix(); cur = null; } } });
  cur = { s, ctx, q: null, items: [], sel: -1, seq: 0, found: [] };
  if (voix) brancherVoix(s);
  const i = input();
  i.addEventListener('input', update);
  i.addEventListener('keydown', onKey);
  s.el.querySelector('.pal-form').addEventListener('submit', (ev) => { ev.preventDefault(); activate(cur?.sel ?? -1, { side: false }); });
  const list = s.el.querySelector('#pal-list');
  list.addEventListener('click', (ev) => {
    const op = ev.target.closest('[role="option"]');
    if (op) { ev.preventDefault(); activate(Number(op.dataset.i), { side: ev.shiftKey }); }
  });
  list.addEventListener('mousemove', (ev) => {
    const op = ev.target.closest('[role="option"]');
    if (op && Number(op.dataset.i) !== cur.sel) select(Number(op.dataset.i));
  });
  update();
  return s;
}

const input = () => cur?.s?.el?.querySelector('#pal-q');

// ------------------------------------------------------------ 3.2 (lot 10, UX14) : commandes vocales
/** Bouton micro : actif seulement quand la reconnaissance est prête sur l'appareil ; sinon grisé (raison dessous). */
function micHtml(e, on) {
  const ok = e === 'available';
  const lab = th(on ? 'voix.stop' : ok ? 'voix.dire' : 'voix.direGrise');
  return `<button type="button" class="iconbtn sm pal-mic${on ? ' on' : ''}" data-voix="ecouter" aria-pressed="${on}" aria-label="${lab}" title="${lab}" aria-describedby="pal-voix"${ok ? '' : ' disabled'}>${icon('mic')}</button>`;
}
/** État de la reconnaissance (raison quand c'est grisé, bouton d'installation quand elle peut l'être). */
function voixBloc(e) {
  if (e === 'available') return `<p class="hint voix-etat sr" data-etat="available">${th('voix.etat.available')}</p>`;
  const btn = e === 'downloadable' ? `<button type="button" class="btn block voix-inst" data-voix="installer">${icon('plus')}<span class="grow"><b>${th('voix.installer')}</b> <small>${th('voix.installerNote')}</small></span></button>` : '';
  return `<p class="hint voix-etat" data-etat="${e}">${icon(iconeEtatVoix(e))} <span>${th('voix.etat.' + e)}</span></p>${btn}`;
}
function dit(msg) { const p = cur?.s?.el?.querySelector('#pal-voix-dit'); if (p) p.textContent = msg || ''; }
function dessinerVoix() {
  const el = cur?.s?.el;
  if (!el) return;
  const e = etatVoix();
  const mic = el.querySelector('.pal-mic');
  if (mic) { // en place : le focus reste sur le bouton
    const on = !!cur.stop;
    const lab = t(on ? 'voix.stop' : e === 'available' ? 'voix.dire' : 'voix.direGrise');
    mic.disabled = e !== 'available';
    mic.classList.toggle('on', on);
    mic.setAttribute('aria-pressed', String(on));
    mic.setAttribute('aria-label', lab);
    mic.title = lab;
  }
  const b = el.querySelector('#pal-voix');
  if (b) b.innerHTML = voixBloc(e);
}
function brancherVoix(s) {
  cur.offVoix = surEtatVoix(() => dessinerVoix());
  s.el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-voix]');
    if (!b || b.disabled) return;
    ev.preventDefault();
    if (b.dataset.voix === 'installer') installerVoix(); // geste explicite : le navigateur télécharge la reconnaissance
    else if (b.dataset.voix === 'ecouter') basculerEcoute();
  });
  dessinerVoix();
}
function finVoix() { try { cur?.stop?.(); } catch (e) { /* déjà arrêtée */ } cur?.offVoix?.(); }
/** Écoute une phrase : elle devient le texte de la palette, MONTRÉ, et rien ne part avant Entrée (ou un résultat choisi). */
function basculerEcoute() {
  if (!cur) return;
  if (cur.stop) { cur.stop(); return; }
  const stop = ecouterVoix({
    onTexte: (x) => {
      const cmd = versCommande(x, getLang());
      const i = input();
      if (!i || !cmd) return;
      i.value = cmd;
      update();
      i.focus();
      dit(t('voix.entendu', { text: cmd }));
    },
    onErreur: (code) => dit(t(code === 'no-speech' ? 'voix.err.rien' : code === 'not-allowed' ? 'voix.err.micro' : code === 'aborted' ? 'voix.err.arret' : 'voix.err.autre')),
    onFin: () => { if (cur) { cur.stop = null; dessinerVoix(); } },
  });
  if (!stop) { dit(t('voix.err.autre')); return; }
  cur.stop = stop;
  dessinerVoix();
  dit(t('voix.ecoute'));
}

/** Contexte de l'analyse : écrans permis, droits, fiche affichée, écran courant, récents, pile d'annulation. */
function envOf(ctx) {
  const canAct = writable(ctx);
  const c = canAct ? safe(() => shownChar(ctx)) : null;
  const list = navViews(ctx).filter((v) => v && v.id !== 'recherche');
  for (const id of EXTRA_VIEWS) {
    const v = views.get(id);
    if (v && !list.some((x) => x.id === id) && (!v.roles || v.roles.includes(ctx.role))) list.push(v);
  }
  const names = (v) => [v.navTitle, v.title].filter(Boolean).flatMap((k) => [t(k), DICTS.fr?.[k], DICTS.en?.[k]]).filter((x) => typeof x === 'string');
  const combat = ctx.store?.get(ctx.path('/combat'))?.current || null;
  const turn = combat?.order?.find((x) => x.id === combat.turnId) || null;
  const screen = ctx.view?.id || '';
  const env = {
    lang: getLang(), canAct, canRoll: canAct, sheet: c?.sheet || null,
    names: c ? [c.name, String(c.name).split(/[\s«»"]+/)[0]].filter(Boolean) : [],
    views: list.map((v) => ({ id: v.id, names: names(v), def: v })),
    recents: ls.get(recentKey(ctx), []) || [],
    undo: canUndo() ? lastUndoLabel() : null, redo: canRedo() ? lastRedoLabel() : null,
  };
  env.suggestions = suggestionsFor(screen, {
    lang: env.lang, canAct, canRoll: canAct, hasSheet: !!c?.sheet,
    combat: screen === 'combat' && combat ? { canDrive: !!combat.canDrive, turnId: combat.turnId, turnName: turn?.name || '', canHp: !!combat.canDrive || (!!turn && turn.ownerId === ctx.me?.id) } : null,
  });
  return env;
}
function safe(fn) { try { return fn(); } catch (e) { return null; } }

/** Nouvelle saisie : analyse, aperçu de la commande, liste, recherche (différée). */
function update() {
  if (!cur) return;
  const ctx = app.ctx() || cur.ctx;
  cur.ctx = ctx;
  const q = input()?.value || '';
  if (q === cur.q && cur.items.length) return;
  cur.q = q;
  cur.env = envOf(ctx);
  const a = analyse(q, cur.env);
  cur.primary = a.primary;
  cur.base = a.items;
  cur.found = [];
  cur.items = a.items;
  cur.sel = defaultIndex(cur.items);
  cur.pv = null;
  if (cur.s.el.querySelector('#esp-cmd-p-global')) { try { cur.pv = commandPreview(ctx, q); } catch (e) { cur.pv = null; } }
  draw();
  const seq = ++cur.seq;
  if (q.trim().length >= 1 && a.items.some((x) => x.kind === 'searchPage')) search(ctx, q.trim(), seq);
  else chercheurPalette.annuler();
}

// 3.1 (UX11) : recherche instantanée dès la première lettre ; une requête à la fois (celle d'une saisie dépassée est
// annulée), courte pause entre deux frappes, réponses gardées (views/_recherche.js)
const chercheurPalette = chercheur({ get: (url, o) => api.get(url, o), delai: 120 });
/** Recherche (wiki, notes, fil, commentaires, personnages, fiches, règles), au plus 8 résultats. */
function search(ctx, q, seq) {
  chercheurPalette.lancer(urlRecherche(ctx.path(''), { q, limit: 12 }), (err, data) => {
    if (err || !cur || seq !== cur.seq) return;
    // un commentaire ouvre sa page, un passage d'une fiche ouvre la fiche
    const found = searchResults(ctx, data, q).slice(0, 8).map((r) => ({
      id: 'sr:' + r.id, kind: r.kind === 'comment' ? 'entry' : r.kind === 'fiche' ? 'char' : r.kind, html: r.html, href: r.href, srd: r.srd,
      entryId: r.entryId, charId: r.charId,
      label: plain(r.html),
    }));
    if (!found.length) return;
    const keep = cur.items[cur.sel]?.id;
    cur.found = found;
    cur.items = mergeSearch(cur.base, found, cur.primary);
    const at = keep ? cur.items.findIndex((x) => x.id === keep) : -1;
    cur.sel = at >= 0 ? at : defaultIndex(cur.items);
    draw();
  });
}
/** Texte d'un résultat mis en forme par views/recherche.js (document inerte : rien ne s'exécute). */
const plain = (html) => { const d = new DOMParser().parseFromString(String(html || ''), 'text/html'); return (d.body.querySelector('.t')?.textContent || d.body.textContent || '').trim(); };

/** Libellé, détail et icône d'un résultat. */
function face(it) {
  const ctx = cur.ctx;
  switch (it.kind) {
    case 'nav': {
      const v = cur.env.views.find((x) => x.id === it.view)?.def || views.get(it.view);
      return { label: v ? t(v.navTitle || v.title) : it.view, sub: t('pal.go'), ic: v?.icon || 'right' };
    }
    case 'cmd': {
      if (it.sid) return { label: t('pal.s.' + it.sid), sub: it.text, ic: it.sid === 'longRest' ? 'moon' : 'hourglass' };
      let pv = null;
      try { pv = commandPreview(ctx, it.text); } catch (e) { pv = null; }
      return { label: `« ${it.text} »`, sub: pv?.text?.replace(/^→\s*/, '') || t('pal.do'), ic: 'bolt', warn: !!pv?.warn };
    }
    case 'prefill': return { label: t('pal.s.' + it.sid), sub: t('pal.prefill', { text: it.text.trim() }), ic: it.sid === 'heal' ? 'heart' : it.sid === 'damage' ? 'flame' : 'feather' };
    case 'roll': return { label: t('pal.roll', { expr: it.expr }) + (it.adv ? ` · ${termText('Advantage', 'Avantage')}` : it.dis ? ` · ${termText('Disadvantage', 'Désavantage')}` : ''), sub: t('pal.rollSub'), ic: 'dice' };
    case 'check': {
      const n = checkTerm(it);
      const name = n ? termText(n.en, n.fr) : it.ref;
      const b = checkBonus(it);
      const w = it.adv ? ` · ${termText('Advantage', 'Avantage')}` : it.dis ? ` · ${termText('Disadvantage', 'Désavantage')}` : '';
      return { label: t('pal.check.' + it.type, { name }) + w, sub: b ? `1d20${b.total ? (b.total > 0 ? '+' : '') + b.total : ''} · ${b.name}` : t('espace.cmd.noChar'), ic: 'dice', warn: !b };
    }
    case 'action': return it.action === 'combat-next' ? { label: t('pal.s.next'), sub: t('nav.combat'), ic: 'hourglass' } : { label: t('pal.s.dmg', { name: it.name }), sub: t('nav.combat'), ic: 'heart' };
    case 'undo': return { label: t('undo.label', { label: it.label }), sub: 'Ctrl+Z', ic: 'undo' };
    case 'redo': return { label: t('undo.redoLabel', { label: it.label }), sub: t('pal.k.redo'), ic: 'redo' };
    case 'searchPage': return { label: t('pal.searchAll', { q: it.q }), sub: t('nav.recherche'), ic: 'search' };
    default: return { label: it.label || '', sub: '', ic: it.kind === 'srd' ? 'book' : it.kind === 'char' ? 'shield' : 'note' };
  }
}

/** Bonus du personnage affiché pour un jet de la fiche, ou null sans fiche. */
function checkBonus(it) {
  const c = safe(() => shownChar(cur.ctx));
  if (!c?.sheet) return null;
  const d = safe(() => derive(c.sheet));
  if (!d) return null;
  const raw = it.type === 'skill' ? d.skills?.[it.ref]?.bonus : it.type === 'save' ? d.saves?.[it.ref]?.bonus : d.mods?.[it.ref];
  if (raw == null) return null;
  return { total: raw - (d.d20malus || 0), name: c.name, c, d };
}

/** Dessine la liste (groupes avec titre, option choisie) et annonce le nombre de résultats. */
/**
 * 4.0 (finitions-b) : vignette d'une fiche de règles dans les résultats (visuel de la campagne que ce compte voit, sinon
 * son icône) ; la carte des icônes et les visuels sont lus une fois (cache du store), la liste se redessine à leur arrivée.
 */
function srdThumb(it) {
  const ctx = cur?.ctx;
  if (it.kind !== 'srd' || !it.srd?.kind || !ctx?.cid || !ctx.role || !ctx.path) return '';
  const ki = ctx.path('/visuels/icones'), kv = ctx.path('/visuels');
  const ic = store.get(ki);
  if (!ic || !store.get(kv)) {
    if (!cur.visLoading) { cur.visLoading = true; Promise.all([store.fetch(ki), store.fetch(kv)]).then(() => { if (cur?.s?.el?.isConnected) draw(); }).catch(() => {}); }
    if (!ic) return '';
  }
  return vignetteHtml(ic, visuelsParFiche(store.get(kv)), it.srd.kind, it.srd.id, 'pal-vis');
}

function draw() {
  const list = cur.s.el.querySelector('#pal-list');
  const i = input();
  let html = '';
  let group = null;
  cur.items.forEach((it, n) => {
    if (it.group !== group) {
      if (group !== null) html += '</div>';
      group = it.group;
      const gl = group === 'do' && !cur.q?.trim() ? t('pal.g.here') : t('pal.g.' + group);
      html += `<div class="pal-g" role="group" aria-labelledby="pal-g-${group}"><div class="pal-gh" id="pal-g-${group}" role="presentation">${icon(GROUP_ICON[group] || 'right')}<span>${esc(gl)}</span></div>`;
    }
    const f = it.html ? null : face(it);
    const vis = srdThumb(it);
    const inner = it.html ? `${vis}<span class="pal-r">${it.html}</span>` : `${vis || `<span class="pal-oi" aria-hidden="true">${icon(f.ic)}</span>`}<span class="grow"><span class="t">${esc(f.label)}</span>${f.sub ? `<span class="s${f.warn ? ' warn' : ''}">${esc(f.sub)}</span>` : ''}</span>`;
    html += `<div class="pal-o${n === cur.sel ? ' on' : ''}" role="option" id="pal-o-${n}" data-i="${n}" aria-selected="${n === cur.sel}">${inner}</div>`;
  });
  if (group !== null) html += '</div>';
  morph(list, html || `<p class="pal-none muted" data-key="none">${th(cur.q?.trim() ? 'pal.none' : 'pal.empty')}</p>`);
  if (cur.sel >= 0) i?.setAttribute('aria-activedescendant', `pal-o-${cur.sel}`); else i?.removeAttribute('aria-activedescendant');
  const n = cur.items.length;
  cur.s.el.querySelector('#pal-count').textContent = cur.q?.trim() ? t('pal.count', { n }) : '';
  preview();
  list.querySelector('.pal-o.on')?.scrollIntoView?.({ block: 'nearest' });
}

/**
 * Aperçu de la barre de commande (ce que la saisie fera, avant Entrée). « Pas une commande » ne s'affiche que si Entrée
 * lancerait vraiment la saisie comme commande (aucun résultat choisi) : avec un écran ou une fiche choisis, il tromperait.
 */
function preview() {
  const p = cur?.s?.el?.querySelector('#esp-cmd-p-global');
  if (!p) return;
  const pv = cur.pv && (!cur.pv.warn || cur.sel < 0) ? cur.pv : null;
  p.textContent = pv?.text || '';
  p.classList.toggle('warn', !!pv?.warn);
}

function select(n) {
  if (!cur) return;
  cur.sel = n;
  const list = cur.s.el.querySelector('#pal-list');
  list.querySelectorAll('.pal-o').forEach((el) => { const on = Number(el.dataset.i) === n; el.classList.toggle('on', on); el.setAttribute('aria-selected', String(on)); });
  const i = input();
  if (n >= 0) i?.setAttribute('aria-activedescendant', `pal-o-${n}`); else i?.removeAttribute('aria-activedescendant');
  list.querySelector('.pal-o.on')?.scrollIntoView?.({ block: 'nearest' });
  preview();
}

function onKey(ev) {
  if (!cur || ev.isComposing) return;
  const n = cur.items.length;
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); select(step(cur.sel, ev.key === 'ArrowDown' ? 1 : -1, n)); return; }
  if (ev.key === 'PageDown' || ev.key === 'PageUp') { ev.preventDefault(); if (n) select(ev.key === 'PageDown' ? n - 1 : 0); return; }
  if (ev.key === 'Enter' && ev.shiftKey) { ev.preventDefault(); activate(cur.sel, { side: true }); }
}

function close() { const s = cur?.s; cur = null; s?.close(null); }

/** Lance un résultat (ou, sans résultat choisi, la saisie comme commande). */
async function activate(n, { side = false } = {}) {
  if (!cur) return;
  const ctx = app.ctx() || cur.ctx;
  const it = cur.items[n];
  const q = (input()?.value || '').trim();
  if (!it) {
    if (!q || !writable(ctx)) return;
    const ok = await safeRun(() => runCommand(ctx, q));
    if (ok) close();
    return;
  }
  const label = it.label || face(it).label; // avant de refermer (face lit la palette ouverte)
  const remember = () => ls.set(recentKey(ctx), pushRecent(ls.get(recentKey(ctx), []) || [], { ...it, label }));
  switch (it.kind) {
    case 'prefill': {
      const i = input();
      i.value = it.text; i.focus(); i.setSelectionRange?.(it.text.length, it.text.length);
      update();
      return;
    }
    case 'nav': remember(); close(); go(href({ cid: ctx.cid, view: it.view === 'dashboard' ? '' : it.view })); return;
    case 'searchPage': close(); go(href({ cid: ctx.cid, view: 'recherche' }, { q: it.q })); return;
    case 'undo': close(); await undoLast(); return;
    case 'redo': close(); await redoLast(); return;
    case 'entry': case 'char': case 'srd': {
      remember();
      const target = side ? panelTarget(it) : null;
      close();
      if (target && await openSide(target)) return;
      if (it.kind === 'srd') openSrd(ctx, it.srd);
      else if (it.href) go(it.href);
      return;
    }
    case 'cmd': {
      if (it.opensUi) { close(); remember(); await safeRun(() => runCommand(app.ctx() || ctx, it.text)); return; }
      const ok = await safeRun(() => runCommand(ctx, it.text));
      if (ok) { remember(); close(); }
      return;
    }
    case 'roll': {
      const ok = await safeRun(() => runCommand(ctx, it.text || it.expr));
      if (ok) { remember(); close(); }
      return;
    }
    case 'check': {
      const b = checkBonus(it);
      if (!b) { toast(t('espace.cmd.noChar'), { type: 'warn' }); return; }
      remember(); close();
      const n2 = checkTerm(it);
      const name = termText(n2.en, n2.fr);
      const label = it.type === 'save' ? t('espace.roll.saveLabel', { name }) : name;
      const sk = it.type === 'skill' ? b.d.skills?.[it.ref] : null;
      const r = await safeRun(() => rollDice(ctx, `1d20${b.total ? (b.total > 0 ? '+' : '') + b.total : ''}`, label, {
        characterId: b.c.id, kind: it.type === 'save' ? 'save' : 'check', sheet: b.c.sheet, ability: sk ? sk.ab : it.ref, skill: sk ? it.ref : undefined, proficient: !!sk?.prof,
        ...(it.adv ? { adv: true } : {}), ...(it.dis ? { dis: true } : {}),
      }));
      if (r) toast(`${label} → ${r.total}${r.crit ? ' · ' + t('w.des.crit') : r.fumble ? ' · ' + t('w.des.fumble') : ''} (${r.detail || r.expr || ''})`, { type: r.crit ? 'ok' : r.fumble ? 'error' : '' });
      return;
    }
    case 'action': {
      const v = ctx.view;
      const fn = v?.actions?.[it.action === 'combat-next' ? 'cb-next' : 'cb-dmg'];
      close();
      if (fn) await safeRun(() => fn({ dataset: it.target ? { id: it.target } : {}, disabled: false }, ctx));
      return;
    }
    default: break;
  }
}

/** Maj+Entrée : panneau latéral de gestes-panneaux (ouvrirPanneau) s'il est là ; sinon ouverture normale. */
async function openSide(target) {
  try {
    const m = await import('./panneau.js');
    return typeof m.ouvrirPanneau === 'function' ? !!(await m.ouvrirPanneau(target)) : false;
  } catch (e) { return false; }
}

async function safeRun(fn) {
  try { return await fn(); } catch (e) {
    console.error(e);
    toast(e?.message ? t('app.actionError', { msg: e.message }) : t('app.renderError'), { type: 'error' });
    return null;
  }
}
