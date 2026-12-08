/* DOM : patch sans perte de focus (morph), feuilles modales (<dialog>), formulaires, toasts, confirmation.
   Repris de Tobin HQ src/01-dom.js, corrigé : focus et sélection conservés quand un nœud clé bouge,
   retour du focus à l'ouvreur après une feuille, textes traduits, champs mot de passe et radios accessibles. */
import { esc } from './util.js';
import { t, th } from './i18n.js';
import { icon } from './icons.js';
import { animateSpring } from './motion.js';
import { motionLevel } from './theme.js';
import { play } from './sound.js';

// ------------------------------------------------------------ morph
// clé de réconciliation : data-key. Un élément marqué data-keep garde la valeur saisie ; data-own, son contenu.
const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);
const same = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.tagName === b.tagName && keyOf(a) === keyOf(b)));

function patchAttrs(a, b) {
  for (const at of Array.from(a.attributes)) {
    if (at.name === 'open' && (a.tagName === 'DETAILS' || a.tagName === 'DIALOG')) continue;
    // titre focalisé par programme (tabindex="-1" posé après une navigation) : un nouveau rendu ne lui retire pas le focus
    if (at.name === 'tabindex' && a === document.activeElement) continue;
    if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  }
  for (const at of Array.from(b.attributes)) {
    if (at.name === 'open' && a.tagName === 'DETAILS') { if (!a.dataset.touched && !a.hasAttribute('open')) a.setAttribute('open', ''); continue; }
    if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  }
}
function patchNode(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  patchAttrs(a, b);
  // 3.1 (BK8) : contenu tenu par un script (calque des curseurs de l'édition à plusieurs) : un nouveau rendu n'y touche pas
  if (a.hasAttribute('data-own')) return;
  const tag = a.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    const focused = a === document.activeElement;
    if (tag === 'INPUT' && (a.type === 'checkbox' || a.type === 'radio')) a.checked = b.hasAttribute('checked');
    else if (!focused && !a.dataset.keep) {
      const v = tag === 'TEXTAREA' ? b.textContent : (tag === 'SELECT' ? null : b.getAttribute('value') ?? '');
      if (v !== null && a.value !== v) a.value = v;
    }
    if (tag === 'SELECT') { patchChildren(a, b); const sel = b.querySelector('option[selected]'); if (sel && !focused) a.value = sel.value; }
    else if (tag === 'TEXTAREA' && focused) { /* on ne touche pas au texte en cours de saisie */ }
    return;
  }
  patchChildren(a, b);
}
function patchChildren(parent, src) {
  const old = Array.from(parent.childNodes);
  const keyed = new Map();
  for (const n of old) { const k = keyOf(n); if (k != null && !keyed.has(k)) keyed.set(k, n); }
  const used = new Set();
  let ref = parent.firstChild;
  for (const nb of Array.from(src.childNodes)) {
    while (ref && used.has(ref)) ref = ref.nextSibling;
    const k = keyOf(nb);
    let na = null;
    if (k != null) { na = keyed.get(k) || null; if (na && used.has(na)) na = null; }
    else if (ref && keyOf(ref) == null) na = ref;
    if (na && same(na, nb)) {
      if (na !== ref) parent.insertBefore(na, ref);
      patchNode(na, nb);
      used.add(na);
      ref = na.nextSibling;
    } else {
      parent.insertBefore(nb, ref);
      used.add(nb);
    }
  }
  for (const n of old) if (!used.has(n) && n.parentNode === parent) parent.removeChild(n);
}
/** Remplace le contenu de el par html en ne modifiant que ce qui change (focus et saisie conservés). */
export function morph(el, html) {
  if (!el) return;
  const active = document.activeElement;
  const sel = active && 'selectionStart' in active ? (() => { try { return [active.selectionStart, active.selectionEnd]; } catch (e) { return null; } })() : null;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  patchChildren(el, tpl.content);
  if (active && active !== document.body && active.isConnected && document.activeElement !== active && el.contains(active)) {
    active.focus({ preventScroll: true });
    if (sel) { try { active.setSelectionRange(sel[0], sel[1]); } catch (e) { /* type sans sélection */ } }
  }
}

// ------------------------------------------------------------ toasts
let toastRoot;
let last = null;
/** Dernier message affiché : { el, at, hasAction, addAction(action, ms) } (sert au bouton « Annuler » automatique). */
export const lastToast = () => last;
/** Message bref. o : { type: ''|'ok'|'warn'|'error', action: { label, run }, ms } */
export function toast(msg, o = {}) {
  toastRoot = toastRoot?.isConnected ? toastRoot : document.getElementById('toasts');
  if (!toastRoot) return null;
  const el = document.createElement('div');
  el.className = 'toast ' + (o.type || '');
  // une seule annonce par message : l'erreur s'annonce d'elle-même (alert), le reste passe par la région live permanente
  if (o.type === 'error') el.setAttribute('role', 'alert'); else announce(msg);
  const txt = document.createElement('div');
  txt.className = 'toast-t';
  txt.textContent = msg;
  el.appendChild(txt);
  const actBtn = (a) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm toast-a';
    b.textContent = a.label;
    b.onclick = () => { el.remove(); a.run(); };
    return b;
  };
  if (o.action) el.appendChild(actBtn(o.action));
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'iconbtn sm';
  x.setAttribute('aria-label', t('ui.close'));
  x.innerHTML = icon('x');
  x.onclick = () => el.remove();
  el.appendChild(x);
  toastRoot.appendChild(el);
  while (toastRoot.children.length > 3) toastRoot.firstChild.remove();
  // durée : en pause tant que le pointeur ou le focus est sur le toast (le temps de toucher « Annuler »)
  const ms = o.ms || (o.type === 'error' ? 9000 : o.action ? 7000 : 3800);
  let left = ms, started = Date.now(), timer = null;
  const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  const run = () => { started = Date.now(); timer = setTimeout(hide, left); };
  const pause = () => { if (timer) { clearTimeout(timer); timer = null; left = Math.max(1500, left - (Date.now() - started)); } };
  el.addEventListener('pointerenter', pause); el.addEventListener('focusin', pause);
  el.addEventListener('pointerleave', () => { if (!timer && !el.contains(document.activeElement)) run(); });
  el.addEventListener('focusout', (e) => { if (!timer && !el.contains(e.relatedTarget)) run(); });
  run();
  last = {
    el, at: Date.now(), hasAction: !!o.action,
    // ajoute une action (« Annuler ») à un message déjà affiché et lui laisse au moins `ms` pour être touchée
    addAction(a, minMs = 6000) {
      if (this.hasAction || !el.isConnected) return;
      this.hasAction = true;
      el.insertBefore(actBtn(a), x);
      pause(); left = Math.max(left, minMs); if (!el.matches(':hover') && !el.contains(document.activeElement)) run();
    },
  };
  return el;
}

// ------------------------------------------------------------ feuilles modales
const stack = [];
// bouton « retour » (geste Android, retour du navigateur) : il ferme la feuille du dessus au lieu de changer la page
// derrière. Chaque feuille ajoute une entrée d'historique à la même adresse. Fermée autrement, son entrée est
// neutralisée sur place (replaceState, jamais history.back() : un recul différé pourrait annuler un changement
// d'écran fait juste après la fermeture) ; le retour suivant saute ces entrées neutralisées.
let sheetSeq = 0;
let prev = { dead: false, url: '' };
const noteState = () => { prev = { dead: !!history.state?.gdgDead, url: location.href }; };
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    const top = stack[stack.length - 1];
    if (top && top.historyId && history.state?.gdgSheet !== top.historyId) { top.close(null, { fromBack: true }); noteState(); return; }
    // entrée neutralisée (feuille déjà fermée), ou on la quitte vers la même adresse : on passe, sans rien montrer
    if (!top && (history.state?.gdgDead || (prev.dead && prev.url === location.href))) { prev = { dead: false, url: location.href }; history.back(); return; }
    noteState();
  });
}

/**
 * Ouvre une feuille modale. title, body et foot sont du HTML (échapper les données !).
 * Renvoie { el, body, close(v), setBody(html), setTitle(html) }.
 */
export function sheet({ title = '', body = '', foot = '', wide = false, cls = '', onMount, onClose, label } = {}) {
  const opener = document.activeElement;
  const d = document.createElement('dialog');
  d.className = 'sheet' + (wide ? ' wide' : '') + (cls ? ' ' + cls : '');
  const tl = document.createElement('template'); tl.innerHTML = title; // contenu inerte : rien ne s'exécute
  d.setAttribute('aria-label', label || tl.content.textContent.trim());
  d.innerHTML = `<div class="sheet-h"><span class="sheet-grip" aria-hidden="true"></span><h2>${title}</h2><button type="button" class="iconbtn" data-close aria-label="${th('ui.close')}">${icon('x')}</button></div>
    <div class="sheet-b">${body}</div>${foot ? `<div class="sheet-f">${foot}</div>` : ''}`;
  document.body.appendChild(d);
  let closed = false;
  const historyId = `s${Date.now().toString(36)}${++sheetSeq}`;
  try { const st = { ...(history.state || {}), gdgSheet: historyId }; delete st.gdgDead; history.pushState(st, ''); noteState(); } catch (e) { /* bac à sable */ }
  const api = {
    el: d,
    historyId,
    body: d.querySelector('.sheet-b'),
    close(v, { fromBack = false } = {}) {
      if (closed) return; closed = true;
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
      // fermée autrement que par « retour » : son entrée d'historique est neutralisée sur place
      if (!fromBack && history.state?.gdgSheet === historyId) {
        try { const st = { ...history.state, gdgDead: true }; delete st.gdgSheet; history.replaceState(st, ''); noteState(); } catch (e) { /* */ }
      }
      d.classList.add('out');
      setTimeout(() => { try { d.close(); } catch (e) { /* déjà fermée */ } d.remove(); }, 160);
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
      onClose && onClose(v);
    },
    setBody: (h) => morph(d.querySelector('.sheet-b'), h),
    setTitle: (h) => { d.querySelector('.sheet-h h2').innerHTML = h; },
  };
  d.addEventListener('cancel', (e) => { e.preventDefault(); api.close(null); });
  d.addEventListener('click', (e) => {
    if (e.target === d) api.close(null);
    else if (e.target.closest('[data-close]')) api.close(null);
  });
  stack.push(api);
  try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  play('paper'); // 3.0 (VP6) : une page qu'on tourne (seulement si « Sons » est activé)
  dragToDismiss(d, api);
  onMount && onMount(api);
  // focus initial : le champ marqué autofocus, sinon le titre de la feuille (lu par le lecteur d'écran ; la
  // tabulation repart de là) plutôt que la croix de fermeture
  const f = d.querySelector('[autofocus]');
  // focus différé (après l'animation d'ouverture) : jamais volé à un champ où l'on a déjà commencé à écrire
  const untouched = () => !d.contains(document.activeElement) || document.activeElement === d || document.activeElement === d.querySelector('.sheet-h [data-close]') || document.activeElement === f;
  if (f) setTimeout(() => { if (untouched()) f.focus(); }, 30);
  else {
    const h = d.querySelector('.sheet-h h2');
    if (h) { h.setAttribute('tabindex', '-1'); setTimeout(() => { if (untouched()) h.focus({ preventScroll: true }); }, 30); }
  }
  return api;
}
/**
 * Feuille du bas (téléphone) : on la tire par sa poignée ou son en-tête. Vers le bas (≥ 90 px, ou lancée d'un geste
 * rapide) elle se ferme, vers le haut (≥ 40 px) elle passe en plein écran. 3.0 (VP5) : elle suit le doigt (résistance
 * vers le haut), relâchée elle revient en ressort (core/motion.js animateSpring, vitesse gardée) ou part vers le bas.
 * Les boutons de l'en-tête gardent leur rôle ; le clavier ferme par Échap.
 */
function dragToDismiss(d, api) {
  const head = d.querySelector('.sheet-h');
  if (!head || typeof matchMedia !== 'function') return;
  let y0 = null, dy = 0, id = null, spring = null;
  let trail = []; // derniers points (temps, y) : vitesse au relâcher
  const place = (y) => { d.style.transform = Math.abs(y) < 0.5 ? '' : `translateY(${y}px)`; };
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, select, textarea') || matchMedia('(min-width: 720px)').matches) return;
    spring?.stop(); spring = null;
    const cur = new DOMMatrixReadOnly(getComputedStyle(d).transform === 'none' ? undefined : getComputedStyle(d).transform).m42 || 0;
    y0 = e.clientY - cur; dy = cur; id = e.pointerId; trail = [[e.timeStamp, e.clientY]];
    try { head.setPointerCapture(id); } catch (err) { /* */ }
    d.classList.add('dragging');
  });
  head.addEventListener('pointermove', (e) => {
    if (y0 === null || e.pointerId !== id) return;
    dy = e.clientY - y0;
    trail.push([e.timeStamp, e.clientY]); if (trail.length > 6) trail.shift();
    // vers le haut : résistance (la feuille ne quitte pas le bas de l'écran), vers le bas : elle suit le doigt
    place(dy > 0 ? dy : -Math.sqrt(-dy) * 3);
  });
  const end = (e) => {
    if (y0 === null || (e && e.pointerId !== id)) return;
    y0 = null;
    d.classList.remove('dragging');
    const [t0, ya] = trail[0] || [0, 0];
    const [t1, yb] = trail[trail.length - 1] || [0, 0];
    const v = t1 > t0 ? (yb - ya) / (t1 - t0) : 0; // px/ms
    const shown = dy > 0 ? dy : -Math.sqrt(-dy) * 3;
    if (dy > 90 || (v > 0.6 && dy > 24)) {
      if (motionLevel() === 'normal') { d.classList.add('mvt-flung'); place(Math.max(shown, 0) + d.offsetHeight); }
      else place(0);
      api.close(null);
      return;
    }
    if (dy < -40) d.classList.add('full');
    spring = animateSpring({ from: shown, to: 0, velocity: v * 1000, spring: 'vif', onUpdate: (y) => place(y), onDone: () => { place(0); spring = null; } });
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}
export const topSheet = () => stack[stack.length - 1];
export const closeAllSheets = () => { while (stack.length) stack[stack.length - 1].close(null); };

/** Confirmation : résout true ou false. */
export function confirm(text, o = {}) {
  return new Promise((res) => {
    const s = sheet({
      title: esc(o.title || t('ui.confirm')),
      body: `<p class="lead">${esc(text)}</p>`,
      // o.careful : action vue de toute la table (publier au groupe…) ou destructrice : Entrée ne la déclenche pas d'emblée
      foot: `<button type="button" class="btn ghost" data-close${o.careful || o.danger ? ' autofocus' : ''}>${esc(o.cancel || t('ui.cancel'))}</button><button type="button" class="btn ${o.danger ? 'danger' : 'primary'}" data-ok${o.careful || o.danger ? '' : ' autofocus'}>${esc(o.ok || t('ui.confirm'))}</button>`,
      onClose: (v) => res(v === true),
    });
    s.el.querySelector('[data-ok]').onclick = () => s.close(true);
  });
}

// ------------------------------------------------------------ formulaires
/**
 * HTML d'un champ. f : { id, label, type, value, options:[[v,l]], placeholder, required, min, max, step,
 * hint, full, rows, autocomplete, autofocus, maxlength, minlength, keep (faux : la valeur suit le rendu) }
 * Par défaut la saisie de l'utilisateur est conservée lors d'un nouveau rendu (data-keep).
 * Types : text, password (avec bouton afficher), email, number, date, time, search, textarea, select,
 * checkbox, seg (radios segmentés).
 */
export function fieldHtml(f) {
  const id = 'f-' + f.id;
  const req = f.required ? ' required aria-required="true"' : '';
  const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : '';
  const hintId = f.hint ? ` aria-describedby="${id}-h"` : '';
  const hint = f.hint ? `<div class="hint" id="${id}-h">${esc(f.hint)}</div>` : '';
  const ac = ` autocomplete="${esc(f.autocomplete || 'off')}"`;
  const lim = (f.maxlength ? ` maxlength="${Number(f.maxlength)}"` : '') + (f.minlength ? ` minlength="${Number(f.minlength)}"` : '') + (f.keep === false ? '' : ' data-keep="1"');
  if (f.type === 'checkbox') return `<label class="check${f.full ? ' full' : ''}"><input type="checkbox" id="${id}" name="${esc(f.id)}"${f.value ? ' checked' : ''}${hintId}><span>${esc(f.label)}${f.hint ? `<small id="${id}-h">${esc(f.hint)}</small>` : ''}</span></label>`;
  if (f.type === 'seg') {
    return `<fieldset class="field${f.full ? ' full' : ''}"><legend>${esc(f.label)}</legend><div class="seg${f.wide ? ' full' : ''}">${(f.options || []).map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<label><input type="radio" name="${esc(f.id)}" value="${esc(v)}"${String(v) === String(f.value ?? '') ? ' checked' : ''}><span>${esc(l)}</span></label>`; }).join('')}</div>${hint}</fieldset>`;
  }
  let input;
  if (f.type === 'textarea') input = `<textarea id="${id}" name="${esc(f.id)}" rows="${f.rows || 3}"${ph}${req}${hintId}${lim}${f.autofocus ? ' autofocus' : ''}>${esc(f.value ?? '')}</textarea>`;
  else if (f.type === 'select') input = `<select id="${id}" name="${esc(f.id)}"${req}${hintId}>${(f.options || []).map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(f.value ?? '') ? ' selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  else {
    const tp = f.type || 'text';
    const extra = (f.min !== undefined ? ` min="${esc(f.min)}"` : '') + (f.max !== undefined ? ` max="${esc(f.max)}"` : '') + (f.step !== undefined ? ` step="${esc(f.step)}"` : '') + (tp === 'number' ? ' inputmode="numeric"' : '') + (f.autofocus ? ' autofocus' : '') + lim;
    input = `<input id="${id}" name="${esc(f.id)}" type="${esc(tp)}" value="${esc(f.value ?? '')}"${ph}${req}${extra}${ac}${hintId}${tp === 'text' || tp === 'password' ? ' autocapitalize="none" spellcheck="false"' : ''}>`;
    if (tp === 'password') input = `<div class="pw">${input}<button type="button" class="iconbtn sm" data-a="pw-toggle" aria-controls="${id}" aria-pressed="false" aria-label="${th('ui.showPassword')}">${icon('eye')}</button></div>`;
  }
  return `<div class="field${f.full ? ' full' : ''}"><label for="${id}">${esc(f.label)}${f.required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>${input}${hint}</div>`;
}
/** Lit les valeurs d'un formulaire selon la liste de champs (types respectés). */
export function readForm(form, fields) {
  const v = {};
  for (const f of fields) {
    const el = form.querySelector(`[name="${CSS.escape(f.id)}"]`);
    if (f.type === 'checkbox') v[f.id] = !!el?.checked;
    else if (f.type === 'seg') v[f.id] = form.querySelector(`[name="${CSS.escape(f.id)}"]:checked`)?.value ?? '';
    else v[f.id] = String(el?.value ?? '').trim();
    if (f.type === 'number' && v[f.id] !== '') v[f.id] = Number(v[f.id]);
  }
  return v;
}
/** Formulaire dans une feuille ; résout l'objet des valeurs, ou null si annulé. */
export function form({ title, fields, ok, intro = '', validate, wide, onMount }) {
  return new Promise((res) => {
    const body = `${intro ? `<div class="intro">${intro}</div>` : ''}<form class="form" novalidate>${fields.map(fieldHtml).join('')}<div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
    const s = sheet({
      title: esc(title), body, wide,
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${esc(ok || t('ui.save'))}</button>`,
      onClose: (v) => res(v && typeof v === 'object' ? v : null), onMount,
    });
    const f = s.el.querySelector('form');
    const submit = (e) => {
      e && e.preventDefault();
      const v = readForm(f, fields);
      const miss = fields.find((x) => x.required && (v[x.id] === '' || v[x.id] === undefined));
      const msg = miss ? t('ui.required', { label: miss.label }) : (validate ? validate(v) : '');
      if (msg) { f.querySelector('.form-err').textContent = msg; return; }
      s.close(v);
    };
    f.addEventListener('submit', submit);
    s.el.querySelector('[data-ok]').onclick = submit;
    f.addEventListener('input', () => { f.querySelector('.form-err').textContent = ''; });
  });
}

/** Copie dans le presse-papiers, avec repli. */
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(t('ui.copied')); return true; } catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    ta.remove(); toast(ok ? t('ui.copied') : t('ui.copyFailed'), { type: ok ? '' : 'warn' }); return ok;
  }
}

/** Annonce pour les lecteurs d'écran (région aria-live dédiée). */
/** Annonce pour lecteur d'écran. { urgent: true } : région « assertive » (« C'est à toi ! » passe avant le fil). */
export function announce(msg, { urgent = false } = {}) {
  const id = urgent ? 'sr-live-urgent' : 'sr-live';
  let r = document.getElementById(id);
  if (!r) { r = document.createElement('div'); r.id = id; r.className = 'sr'; r.setAttribute('aria-live', urgent ? 'assertive' : 'polite'); document.body.appendChild(r); }
  r.textContent = '';
  setTimeout(() => { r.textContent = msg; }, 30);
}

export const UI = { morph, toast, sheet, topSheet, closeAllSheets, confirm, form, fieldHtml, readForm, copy, announce };
