/* Wiki écrit à plusieurs en direct (3.1, lot 6, BK8) : branchement de la session (_coedition-logic.js) sur la zone de
   texte de l'éditeur du wiki (views/wiki.js). Chaque frappe devient des opérations ; ce que les autres écrivent arrive
   par l'événement « coedit » du flux et s'insère sans déplacer mon curseur ; les curseurs et sélections des autres
   sont dessinés à leur couleur dans un calque posé exactement sur la zone de texte (même police, mêmes marges, même
   défilement), avec leur prénom. Ctrl+Z / Ctrl+Maj+Z (ou Ctrl+Y) dans la zone : annulent et rétablissent MES gestes
   seulement. Pendant une composition (accent, saisie asiatique), ce qui arrive attend la fin de la composition (les
   opérations commutent : rien n'est perdu). Hors ligne : bandeau « tes modifications partiront au retour du réseau ».
   Pas de session (démo, droits, erreur) : rien n'est branché, l'éditeur classique reste. */
import { api, TAB } from '../core/api.js';
import { onRoute } from '../core/router.js';
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { creerSession, calqueHtml } from './_coedition-logic.js';

const stockage = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* plein : en mémoire seulement */ } },
  remove: (k) => { try { localStorage.removeItem(k); } catch (e) { /* */ } },
};

/** Styles de la zone de texte recopiés sur le calque (même mise en page du texte). */
const STYLES = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'textIndent', 'tabSize',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'boxSizing', 'direction'];

/**
 * Branche l'édition à plusieurs sur la zone de texte. Rend le contrôleur { session, quitter(), arreter() } une fois le
 * document rejoint, ou null (pas d'édition à plusieurs : démo, droits, réseau).
 * @param {any} ctx @param {{ id: string }} entry
 * @param {{ ta: HTMLTextAreaElement, calque?: HTMLElement|null, barre?: HTMLElement|null, surFin?: (raison: string) => void }} o
 */
export async function coediter(ctx, entry, { ta, calque = null, barre = null, surFin = () => {} }) {
  if (!ta || api.mock?.enabled) return null;
  let compose = false;
  /** @type {any[]} */
  const file = [];
  const s = creerSession({
    entryId: entry.id, url: ctx.path(`/entries/${entry.id}/coedit`), tab: TAB, stockage,
    post: (u, b) => api.post(u, b, { queue: false }),
    surChangement: (q) => { if (q.etat || q.editeurs) dessinerBarre(); if (q.ferme && q.ferme !== 'left' && q.ferme !== 'stopped') fin(q.ferme); },
  });
  try { await s.rejoindre(); } catch (e) { return null; }
  if (!ta.isConnected) { s.quitter(); return null; }

  let garde = null; // ancres de ma sélection, prises avant d'appliquer ce qui arrive
  /** @type {any} */
  let ctl = null;

  // ---- affichage du texte (sans déplacer mon curseur ni le défilement)
  function afficher() {
    const t2 = s.texte();
    if (ta.value === t2) { dessiner(); return; }
    const focus = document.activeElement === ta;
    const top = ta.scrollTop;
    ta.value = t2;
    if (garde) { const p = s.positions(garde); if (p && focus) ta.setSelectionRange(p.debut, p.fin); }
    ta.scrollTop = top;
    dessiner();
  }
  // calque : son contenu (un seul enfant, .cw-texte) est tenu ici ; le calque lui-même est rendu par la page (data-own)
  let texte = null;
  function interieur() {
    if (!calque || !calque.isConnected) return null;
    if (!texte || texte.parentNode !== calque) { texte = document.createElement('div'); texte.className = 'cw-texte'; calque.replaceChildren(texte); copierStyle(); }
    return texte;
  }
  function copierStyle() {
    if (!texte) return;
    const cs = getComputedStyle(ta);
    for (const k of STYLES) texte.style[k] = cs[k];
    texte.style.borderColor = 'transparent';
    texte.style.borderStyle = 'solid';
    texte.style.width = ta.offsetWidth + 'px';
    texte.style.minHeight = ta.offsetHeight + 'px';
    texte.style.top = ta.offsetTop + 'px';
    texte.style.left = ta.offsetLeft + 'px';
    // barre de défilement de la zone : la largeur utile du calque est la même
    const bord = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
    const barreDef = Math.max(0, ta.offsetWidth - ta.clientWidth - bord);
    texte.style.paddingRight = (parseFloat(cs.paddingRight) + barreDef) + 'px';
  }
  const defiler = () => { if (texte) texte.style.transform = `translateY(${-ta.scrollTop}px)`; };
  function dessiner() {
    const el = interieur();
    if (!el) return;
    const autres = s.autres();
    el.innerHTML = autres.some((a) => a.debut != null) ? calqueHtml(s.texte(), autres) : '';
    defiler();
  }
  function dessinerBarre() {
    if (!barre || !barre.isConnected) return;
    const autres = s.autres();
    const etat = s.etat === 'offline' ? `<span class="cw-etat warn">${esc(t('rwd.co.offline'))}</span>` : s.etat === 'on' ? `<span class="cw-etat">${esc(t('rwd.co.live'))}</span>` : '';
    const qui = autres.length ? `<span class="cw-qui">${autres.map((a) => `<span class="cw-pers cw-c${a.couleur}"><i aria-hidden="true"></i>${esc(a.name || '?')}</span>`).join('')}</span>
      <span class="small muted">${esc(t(autres.length > 1 ? 'rwd.co.othersMany' : 'rwd.co.othersOne'))}</span>` : `<span class="small muted">${esc(t('rwd.co.alone'))}</span>`;
    barre.innerHTML = `${etat}${qui}`;
    dessiner();
  }

  // ---- saisie locale
  const surSaisie = () => { if (compose) return; s.saisie(ta.value); s.selection(ta.selectionStart, ta.selectionEnd); dessiner(); };
  const surSelection = () => { if (document.activeElement === ta && !compose) s.selection(ta.selectionStart, ta.selectionEnd); };
  const geste = (fn) => { if (fn()) { garde = s.ancres(ta.selectionStart, ta.selectionEnd); afficher(); } };
  const surTouche = (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const k = ev.key.toLowerCase();
    if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); ev.stopPropagation(); geste(() => s.annuler()); }
    else if ((k === 'z' && ev.shiftKey) || k === 'y') { ev.preventDefault(); ev.stopPropagation(); geste(() => s.retablir()); }
    else if (k === 'enter') s.couper();
  };
  const surAvant = (ev) => {
    if (ev.inputType === 'historyUndo') { ev.preventDefault(); geste(() => s.annuler()); }
    else if (ev.inputType === 'historyRedo') { ev.preventDefault(); geste(() => s.retablir()); }
  };
  const surCompose = () => { compose = true; };
  const finCompose = () => { compose = false; setTimeout(() => { surSaisie(); vider(); }, 0); };
  const surDefil = () => defiler();
  ta.addEventListener('input', surSaisie);
  ta.addEventListener('select', surSelection);
  ta.addEventListener('keyup', surSelection);
  ta.addEventListener('mouseup', surSelection);
  ta.addEventListener('keydown', surTouche);
  ta.addEventListener('beforeinput', surAvant);
  ta.addEventListener('compositionstart', surCompose);
  ta.addEventListener('compositionend', finCompose);
  ta.addEventListener('scroll', surDefil, { passive: true });
  document.addEventListener('selectionchange', surSelection);

  // ---- ce qui arrive
  function appliquer(ev) {
    garde = document.activeElement === ta ? s.ancres(ta.selectionStart, ta.selectionEnd) : null;
    const r = s.recevoir(ev);
    if (r?.texte) afficher(); else if (r?.editeurs) dessinerBarre();
  }
  function vider() { while (file.length && !compose) appliquer(file.shift()); }
  const offEv = api.events.on((ev) => {
    if (ev.kind === 'coedit' && ev.id === entry.id) { if (compose) file.push(ev); else appliquer(ev); }
    else if (ev.kind === 'hello') s.reprendre().then(() => afficher());
  });
  const surEnLigne = () => { s.reprendre().then(() => afficher()); };
  window.addEventListener('online', surEnLigne);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { copierStyle(); dessiner(); }) : null;
  ro?.observe(ta);
  // écran quitté (lien, retour) : la session se termine d'elle-même, le texte est enregistré
  const offRoute = onRoute(() => setTimeout(() => { if (!ta.isConnected && !fini) ctl.quitter().then(() => surFin('route')); }, 0));

  let fini = false;
  function debrancher() {
    if (fini) return;
    fini = true;
    offEv(); offRoute(); ro?.disconnect();
    window.removeEventListener('online', surEnLigne);
    document.removeEventListener('selectionchange', surSelection);
    for (const [n, f] of [['input', surSaisie], ['select', surSelection], ['keyup', surSelection], ['mouseup', surSelection], ['keydown', surTouche], ['beforeinput', surAvant], ['compositionstart', surCompose], ['compositionend', finCompose], ['scroll', surDefil]]) ta.removeEventListener(n, f);
    if (calque) calque.replaceChildren();
    if (barre) barre.innerHTML = '';
  }
  function fin(raison) { debrancher(); surFin(raison); }

  ctl = {
    session: s,
    /** Termine : ce qui attend part, le texte est enregistré. Rend { ok, version } ou { ok: false, offline }. */
    async quitter() {
      if (document.activeElement === ta) s.saisie(ta.value);
      const r = await s.quitter();
      if (r.ok) debrancher();
      return r;
    },
    arreter() { s.arreter(); debrancher(); },
    afficher,
  };
  copierStyle();
  afficher();
  dessinerBarre();
  s.selection(ta.selectionStart, ta.selectionEnd);
  return ctl;
}
