/* Atlas à plusieurs niveaux (3.1, lot 6, MJ5) : navigation entre les cartes imbriquées de l'écran Carte.
   Fil d'Ariane (monde › région › ville › donjon), cartes « plus près » (celles où mènent les repères de la carte
   affichée), bouton « Entrer » du repère choisi, niveau de la carte (MJ ou auteur). Zoom de l'une à l'autre avec la
   transition nommée du lot 2 (VP5 : mêmes noms mvt-hero et mêmes règles que core/motion.js ; seulement en mouvement
   complet, sinon l'écran change sans animation) : on entre par le repère, la carte grandit depuis lui ; on revient, elle
   se replie dans le repère de la carte plus large. Les repères se dessinent avec les marqueurs existants (carte.js).
   Le graphe vient du serveur (GET …/atlas, services/atlas.js), déjà réduit à ce que le lecteur voit : une carte non
   publiée pour lui n'y est pas, et un repère vers une fiche cachée n'a plus de lien (services/cartes.js). */
import { esc } from '../core/util.js';
import { P } from '../core/icons.js';
import { app } from '../core/app.js';
import { go } from '../core/router.js';
import { motionLevel } from '../core/theme.js';
import { patchData } from './_mj.js';
import { NIVEAUX, niveauDe, chemin, pas } from '../../../shared/atlas.js';

// icônes des niveaux (24 × 24, trait, dessins originaux) : monde = globe, région = map (existants)
Object.assign(P, {
  atVille: 'M3 21V11l4-3 4 3v10M11 21V7l5-4 5 4v14M3 21h18M6.5 14h1M15.5 10h1M15.5 14h1',
  atDonjon: 'M4 21V10a8 8 0 0 1 16 0v11M4 21h16M9 21v-6a3 3 0 0 1 6 0v6M8 9h.01M16 9h.01',
});
const ICONE = { world: 'globe', region: 'map', city: 'atVille', dungeon: 'atDonjon' };

export const atlasKey = (ctx) => ctx.path('/atlas');
const carteHref = (ctx, id) => ctx.href({ cid: ctx.cid, view: 'carte', id });
const noeud = (atlas, id) => (atlas?.cartes || []).find((c) => c.id === id) || null;

/** Lien vers une carte de l'atlas (lien véritable : ouvrir dans un nouvel onglet marche ; le clic passe par le zoom). */
function lien(ctx, c, { sens, pin = '', cls = '', label = '' } = {}) {
  const { th, icon } = ctx;
  return `<a class="at-lien${cls}" href="${esc(carteHref(ctx, c.id))}" data-a="at-aller" data-prevent="1" data-id="${esc(c.id)}" data-sens="${sens}"${pin ? ` data-pin="${esc(pin)}"` : ''}${sens === 'out' ? ` title="${th('monde.at.back', { title: c.title })}"` : ''}>${icon(ICONE[c.niveau] || 'map')}<span>${esc(label || c.title)}</span><span class="sr"> (${th('monde.at.niv.' + c.niveau)})</span></a>`;
}

/**
 * Bandeau de l'atlas au-dessus de la carte : fil d'Ariane et cartes plus précises ; niveau choisi par le MJ ou l'auteur.
 * Rien quand la carte n'est reliée à aucune autre et que le lecteur ne peut pas la ranger.
 */
export function barHtml(ctx, map, { canEdit = false } = {}) {
  const { th, icon } = ctx;
  const atlas = ctx.use(atlasKey(ctx)).data;
  const n = noeud(atlas, map.id);
  const path = n ? chemin(atlas, map.id) : [];
  const enfants = n ? n.enfants.map((e) => ({ ...noeud(atlas, e.id), pin: e.pin })).filter((c) => c.id) : [];
  const relie = path.length > 1 || enfants.length > 0;
  if (!relie && !canEdit) return '';
  const fil = path.length > 1 ? `<ol class="at-fil">${path.map((id, i) => {
    const c = noeud(atlas, id);
    if (!c) return '';
    if (id === map.id) return `<li aria-current="page"><span class="at-ici">${icon(ICONE[c.niveau] || 'map')}<span>${esc(c.title)}</span><span class="sr"> (${th('monde.at.niv.' + c.niveau)})</span></span></li>`;
    // le parent direct : le repère qui mène ici (zoom arrière vers lui)
    const pin = i === path.length - 2 ? (c.enfants.find((e) => e.id === path[i + 1])?.pin || '') : '';
    return `<li>${lien(ctx, c, { sens: 'out', pin })}</li>`;
  }).join('')}</ol>` : '';
  const pres = enfants.length ? `<div class="at-pres"><span class="small muted">${th('monde.at.closer')}</span>${enfants.map((c) => lien(ctx, c, { sens: 'in', pin: c.pin, cls: ' chip' })).join('')}</div>` : '';
  const niv = niveauDe(map.data);
  const choix = canEdit ? `<label class="at-niv small"><span>${th('monde.at.niveau')}</span><select data-a="at-niveau" data-id="${esc(map.id)}">
      <option value=""${map.data?.level ? '' : ' selected'}>${th('monde.at.auto', { niv: th('monde.at.niv.' + niveauDe({ ...map.data, level: null })) })}</option>
      ${NIVEAUX.map((l) => `<option value="${l}"${map.data?.level === l ? ' selected' : ''}>${th('monde.at.niv.' + l)}</option>`).join('')}</select></label>` : '';
  const hint = canEdit && !relie ? `<p class="hint small">${th('monde.at.hint')}</p>` : '';
  return `<nav class="at-bar" data-key="at-bar" data-niveau="${niv}" aria-label="${th('monde.at.fil')}">${fil}${pres}${choix}</nav>${hint}`;
}

/** Dans le détail d'un repère : « Entrer » quand il mène à une carte que le lecteur voit. */
export function pinHtml(ctx, sel) {
  const id = sel?.data?.entryId;
  if (!id) return '';
  const c = noeud(ctx.store.get(atlasKey(ctx)), id);
  if (!c) return '';
  return `<p class="at-entrer">${lien(ctx, c, { sens: 'in', pin: sel.id, cls: ' btn sm primary', label: ctx.t('monde.at.enter', { title: c.title }) })}</p>`;
}
// 4.0 (cartes-v4-2) : repères dessinés. Un repère qui mène à une carte de l'atlas se dessine à l'encre de la carte
// (papier, trait, accent : variables --ct-* posées sur le calque) selon le niveau de la carte où il mène : globe
// cerclé pour le monde, blason pour une région, tour crénelée pour une ville, porte herse baissée pour un donjon.
// Dessins originaux (40 × 50, pied du repère en bas au centre), tracés à la main.
const T = 'stroke="var(--ct-ink, var(--ink))" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"';
const F = 'fill="var(--ct-paper, var(--surface))"';
const A = 'stroke="var(--ct-accent, var(--brand))"';
const DESSIN = {
  world: `<path d="M20 38v10M13 48h14" fill="none" ${T}/><circle cx="20" cy="22" r="15" ${F} ${T}/>`
    + `<path d="M20 7c-7 4-7 26 0 30M20 7c7 4 7 26 0 30M6 18h28M6 26h28" fill="none" ${T} stroke-width="1.3"/>`
    + `<path d="M20 1.5v4.5" fill="none" ${A} stroke-width="2.2" stroke-linecap="round"/>`,
  region: `<path d="M20 40v8M14 48h12" fill="none" ${T}/><path d="M7 5h26v15c0 11-6 18-13 22C13 38 7 31 7 20z" ${F} ${T}/>`
    + `<path d="M7 25l13-10 13 10" fill="none" ${A} stroke-width="3.2" stroke-linejoin="miter"/>`
    + `<path d="M20 30.5l2.2 4.2-2.2 3.3-2.2-3.3z" fill="var(--ct-ink, var(--ink))"/><path d="M11 9h18" fill="none" ${T} stroke-width="1"/>`,
  city: `<path d="M5 48h30" fill="none" ${T}/><path d="M20 11V2l7 2.6-7 2.6" fill="none" ${A} stroke-width="2"/>`
    + `<path d="M12 48V20h-2v-9h4v3h3.5v-3h5v3H26v-3h4v9h-2v28z" ${F} ${T}/>`
    + `<path d="M10 20h20" fill="none" ${T} stroke-width="1.3"/><path d="M17 48v-7a3 3 0 0 1 6 0v7" fill="var(--ct-ink, var(--ink))" ${T}/>`
    + `<path d="M19.2 26h1.6v5h-1.6z" fill="var(--ct-ink, var(--ink))"/><path d="M14 33h3M23 36h3M15 42h-1.5" fill="none" ${T} stroke-width="1"/>`,
  dungeon: `<path d="M3 48h34" fill="none" ${T}/><path d="M6 48V23a14 14 0 0 1 28 0v25z" ${F} ${T}/>`
    + `<path d="M11.5 48V24a8.5 8.5 0 0 1 17 0v24z" fill="var(--ct-ink, var(--ink))" fill-opacity=".82" ${T}/>`
    + `<path d="M15.5 18v30M20 15.5V48M24.5 18v30M11.5 30h17M11.5 38h17" fill="none" ${F.replace('fill', 'stroke')} stroke-width="1.4"/>`
    + `<path d="M6 23h5.5M28.5 23H34M9 13l4.4 4M31 13l-4.4 4M20 9v6.5" fill="none" ${T} stroke-width="1.3"/>`
    + `<path d="M15.5 48l-1.5 0M24.5 48h1.5" fill="none" ${A} stroke-width="2"/>`,
};
/** Le repère dessiné d'un repère qui mène à une carte de l'atlas, ou '' (repère ordinaire). */
export function repereDessine(ctx, p) {
  const id = p?.data?.entryId;
  if (!id) return null;
  const c = noeud(ctx.store.get(atlasKey(ctx)), id);
  if (!c || !DESSIN[c.niveau]) return null;
  return { niveau: c.niveau, svg: `<svg class="at-rep" viewBox="0 0 40 50" width="40" height="50" aria-hidden="true" focusable="false">${DESSIN[c.niveau]}</svg>` };
}
/** La cible d'un repère est-elle une carte de l'atlas ? (carte.js : ne la cherche pas parmi les fiches du wiki) */
export const pinVersCarte = (ctx, p) => !!(p?.data?.entryId && noeud(ctx.store.get(atlasKey(ctx)), p.data.entryId));

// ------------------------------------------------------------ zoom d'une carte à l'autre
const NOM = 'mvt-hero'; // nom de la transition nommée du lot 2 (styles/mouvement.css)
const nommer = (el, nom) => { if (el?.style) el.style.viewTransitionName = nom; };
const repere = (pin) => (pin ? document.querySelector(`#view .mj-pin[data-id="${CSS.escape(pin)}"]`) : null);
const pleine = () => document.querySelector('#view .mj-map-main');

/**
 * Va à une carte de l'atlas : nouvelle adresse (#/c/…/carte/<id>, retour arrière possible), état de l'écran remis à zéro,
 * puis rendu dans une transition de vue. Les repères de la carte d'arrivée sont demandés d'abord (au plus 400 ms) pour
 * que la carte grandisse déjà dessinée.
 */
export async function aller(ctx, id, { sens = 'to', pin = '', pinsKey = null, avant = null } = {}) {
  if (!id) return;
  const atlas = ctx.store.get(atlasKey(ctx));
  const de = ctx.ui.mapId || ctx.route.id;
  const t = pas(atlas, de, id);
  const s = sens === 'in' || sens === 'out' ? sens : t.sens;
  const p = pin || t.pin || '';
  try { await avant?.(); } catch { /* l'éditeur garde sa copie : rien de perdu */ }
  if (pinsKey) await Promise.race([ctx.store.fetch(pinsKey(id)).catch(() => {}), new Promise((ok) => setTimeout(ok, 400))]);
  const h = carteHref(ctx, id);
  const appliquer = () => {
    if (location.hash !== h) history.pushState(history.state, '', h);
    go(h, { replace: true }); // la route courante suit tout de suite (même adresse : aucun événement de plus)
    Object.assign(ctx.ui, { mapId: id, routeId: id, sel: null, mode: '', draft: [], cell: null, ct: '', calib: null, asPlayers: false, pal: null, tool: null, tok: null, bt: '', ruler: null, tplDraft: null, djRoom: null, djTrap: null });
    app.renderNow();
  };
  const c = noeud(atlas, id);
  const dire = () => { if (c) ctx.announce?.(ctx.t('monde.at.now', { title: c.title })); };
  const doc = document;
  if (motionLevel() !== 'normal' || typeof doc.startViewTransition !== 'function' || doc.visibilityState !== 'visible' || doc.querySelector('dialog[open]')) { appliquer(); dire(); return; }
  // entrer : du repère à la carte entière ; revenir : de la carte entière au repère qui y mène sur la carte plus large
  const src = s === 'in' ? repere(p) || pleine() : pleine();
  if (!src) { appliquer(); dire(); return; }
  nommer(src, NOM);
  doc.documentElement.dataset.vt = motionLevel();
  doc.documentElement.dataset.atZoom = s;
  let dest = null;
  try {
    const vt = doc.startViewTransition(() => {
      nommer(src, '');
      appliquer();
      dest = s === 'out' ? repere(p) || pleine() : pleine();
      nommer(dest, NOM);
    });
    vt.ready?.catch?.(() => {});
    vt.updateCallbackDone?.catch?.(() => {});
    vt.finished.catch(() => {}).finally(() => {
      nommer(dest, '');
      delete doc.documentElement.dataset.vt;
      delete doc.documentElement.dataset.atZoom;
      dire();
    });
  } catch {
    nommer(src, ''); delete doc.documentElement.dataset.vt; delete doc.documentElement.dataset.atZoom;
    appliquer(); dire();
  }
}

/** Actions de l'atlas (écran Carte). deps : { curMap, pinsKey, flush(ctx, mapId) } fournis par carte.js. */
export function atlasActions({ curMap, pinsKey, flush }) {
  return {
    'at-aller': (el, ctx) => {
      const prev = curMap(ctx);
      return aller(ctx, el.dataset.id, { sens: el.dataset.sens, pin: el.dataset.pin || '', pinsKey: (id) => pinsKey(ctx, id), avant: prev ? () => flush(ctx, prev.id) : null });
    },
    'at-niveau': async (el, ctx) => {
      const map = curMap(ctx);
      if (!map || map.id !== el.dataset.id) return;
      const level = NIVEAUX.includes(el.value) ? el.value : null;
      await patchData(ctx, map, (d) => { if (level) d.level = level; else delete d.level; return d; }, { label: 'note' });
      ctx.store.invalidate(atlasKey(ctx));
      ctx.toast(ctx.t('monde.at.saved', { niv: ctx.t('monde.at.niv.' + niveauDe({ ...map.data, level })) }), { type: 'ok' });
    },
  };
}
