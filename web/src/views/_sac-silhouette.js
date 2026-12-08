/* Silhouette d'équipement du sac (3.1, lot 5, chantier fiche-sac-sorts, JO1).
   - Une poupée de papier (dessin original) entourée de ses emplacements (tête, cou, épaules, corps, poignets, gants,
     taille, anneaux, pieds, main directrice, autre main, autre) : ce qui y est porté, en un coup d'œil.
   - Équiper : glisser un objet du sac (grille ou liste) sur un emplacement, à la souris ou au stylet ; au clavier et au
     lecteur d'écran, le menu « Équiper sur… » de chaque objet, ou un emplacement de la silhouette (objets possibles,
     avec ce que le moteur en dit : « +1 CA si tu équipes ceci », ce qui serait retiré). Au doigt : l'appui long garde
     l'aperçu, le glissé de ligne garde ses gestes (UX5) ; le menu « Équiper sur… » est à portée de pouce.
   - Le moteur décide (itemEquip avec `slot`, shared/rules/emplacements.js) ; annulable comme toute action de fiche. */
import { act, charsKey } from './_espace.js';
import { store } from '../core/store.js';
import { sheet as openSheet } from '../core/dom.js';
import { EMPLACEMENTS, emplacementDe, emplacementsVisibles, placement, siEquipe, candidats, inconnu } from './_sac-logic.js';

/** Personnage à jour (après un geste, la fiche affichée a pu changer). */
const charOf = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || null;
const nom = (ctx, it) => (inconnu(it) ? ctx.t('fss.sac.unknown') : ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
// nom d'emplacement dans la langue de l'interface (des mots de tous les jours, pas des termes de règles)
const lib = (ctx, slot) => { const e = EMPLACEMENTS.find((x) => x.id === slot); return e ? (ctx.lang === 'en' ? e.en : e.fr) : slot; };
const GAUCHE = ['head', 'neck', 'shoulders', 'body', 'wrists', 'main'];
const DROITE = ['hands', 'waist', 'ring', 'feet', 'off', 'other'];

// dessin original : une silhouette de face, chaque zone porte son emplacement (data-zone) ; « on » quand elle est prise
const ZONES = {
  shoulders: '<path d="M27 47Q50 37 73 47L78 60H22Z"/>',
  body: '<path d="M31 50H69L65 99H35Z"/>',
  head: '<circle cx="50" cy="22" r="13"/>',
  neck: '<path d="M44 34H56V44H44Z"/>',
  wrists: '<path d="M16 84L24 86L22 95L14 93ZM84 84L76 86L78 95L86 93Z"/>',
  hands: '<circle cx="17" cy="103" r="6"/><circle cx="83" cy="103" r="6"/>',
  waist: '<path d="M34 98H66V107H34Z"/>',
  feet: '<path d="M37 171H49V181H31ZM51 171H63L69 181H51Z"/>',
  ring: '<circle cx="88" cy="109" r="2.6"/>',
};
const FIGURE = '<path class="fss-fig-b" d="M31 52L17 94M69 52L83 94M36 106L39 171H49L50 122L51 171H61L64 106"/>';
function figureSvg(occ) {
  const z = Object.entries(ZONES).map(([k, d]) => `<g class="fss-z${occ[k]?.length ? ' on' : ''}" data-zone="${k}">${d}</g>`).join('');
  const arme = (k, x) => (occ[k]?.length ? `<g class="fss-z on fss-z-arme" data-zone="${k}"><path d="M${x} 112V140M${x - 5} 114H${x + 5}"/></g>` : `<g class="fss-z" data-zone="${k}"><path d="M${x} 112V124"/></g>`);
  return `<svg class="fss-fig" viewBox="0 0 100 190" focusable="false" aria-hidden="true">${FIGURE}${z}${arme('main', 17)}${arme('off', 83)}</svg>`;
}

/** Carte « Équipement » du sac : la silhouette et ses emplacements (boutons, cibles du glisser). */
export function silhouetteHtml(ctx, c) {
  const { esc, th, icon } = ctx;
  const own = c.access === 'owner';
  const occ = placement(c.sheet.inventory);
  const slot = (k) => {
    const items = occ[k] || [];
    const v = items.length ? items.map((it) => esc(nom(ctx, it))).join(', ') : th('fss.sac.empty');
    const label = ctx.t(own ? 'fss.sac.slotOwn' : 'fss.sac.slot', { slot: lib(ctx, k), items: items.length ? items.map((it) => nom(ctx, it)).join(', ') : ctx.t('fss.sac.empty') });
    const tag = own ? 'button type="button"' : 'div';
    return `<${tag} class="fss-slot${items.length ? ' on' : ''}" data-key="sl-${k}" data-slot="${k}"${own ? ` data-a="fss-slot" data-drop-slot="${k}"` : ''} aria-label="${esc(label)}">`
      + `<span class="fss-slot-k">${esc(lib(ctx, k))}</span><span class="fss-slot-v">${v}</span></${own ? 'button' : 'div'}>`;
  };
  return `<section class="card fss-equip" data-key="fss-equip" aria-labelledby="fss-eq-h"><div class="card-h"><h2 id="fss-eq-h">${icon('shield')}${th('fss.sac.equipTitle')}</h2></div>
    <div class="fss-poupee"><div class="fss-col">${GAUCHE.map(slot).join('')}</div>${figureSvg(occ)}<div class="fss-col">${DROITE.map(slot).join('')}</div></div>
    ${own ? `<p class="hint">${th('fss.sac.dragHint')}</p>` : ''}</section>`;
}

/** Texte de ce que change le geste (moteur) : « +1 CA · retire : Bottes… » ; '' si rien à dire. */
export function effetTexte(ctx, r) {
  if (r.erreur) return r.erreur;
  const parts = [];
  if (r.delta) parts.push(ctx.t('fss.sac.acDelta', { d: (r.delta > 0 ? '+' : '−') + Math.abs(r.delta) }));
  if (r.retires.length) parts.push(ctx.t('fss.sac.replaces', { names: r.retires.map((x) => nom(ctx, x)).join(', ') }));
  return parts.join(' · ');
}

/** Équipe un objet à un emplacement (le moteur décide ; message du moteur si c'est refusé). */
export async function equiperSur(ctx, c, id, slot) {
  const cur = charOf(ctx, c.id) || c;
  const it = (cur.sheet?.inventory || []).find((x) => x.id === id);
  if (!it) return null;
  const slots = emplacementsVisibles(it);
  if (inconnu(it) && !slots.length) { ctx.toast(ctx.t('fss.sac.unknownNoEquip'), { type: 'warn' }); return null; }
  if (!slots.includes(slot)) { ctx.toast(ctx.t('fss.sac.notThere', { name: nom(ctx, it), slot: lib(ctx, slot) }), { type: 'warn' }); return null; }
  return act(ctx, cur, 'itemEquip', { id, on: true, slot });
}

/** Menu « Équiper sur… » d'un objet : ses emplacements possibles, chacun avec l'effet calculé par le moteur. */
export function equiperSurMenu(ctx, c, id) {
  const { esc, th, icon } = ctx;
  const it = (c.sheet?.inventory || []).find((x) => x.id === id);
  if (!it) return;
  const slots = emplacementsVisibles(it);
  const ici = it.equipped ? emplacementDe(it) : null;
  const rows = slots.map((k) => {
    const r = siEquipe(c.sheet, id, k);
    const eff = effetTexte(ctx, r);
    const on = ici === k;
    return `<li><button type="button" class="fss-pick${on ? ' on' : ''}" data-pick="${esc(k)}"${on ? ' aria-current="true" disabled' : ''}${r.erreur ? ' aria-disabled="true"' : ''}><b>${esc(lib(ctx, k))}</b>${on ? `<small>${th('fss.sac.here')}</small>` : eff ? `<small${r.delta > 0 ? ' class="ok"' : ''}>${esc(eff)}</small>` : ''}</button></li>`;
  }).join('');
  const body = slots.length ? `<p class="small muted">${th('fss.sac.equipOnHint', { name: nom(ctx, it) })}</p><ul class="fss-picks">${rows}</ul>` : `<p>${th(inconnu(it) ? 'fss.sac.unknownNoEquip' : 'fss.sac.notWearable', { name: nom(ctx, it) })}</p>`;
  const foot = `${it.equipped ? `<button type="button" class="btn" data-pick="__off">${icon('x')}<span>${th('g1.item.unequip')}</span></button>` : ''}<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button>`;
  const s = openSheet({ title: `${icon('shield')} ${th('fss.sac.equipOn')}`, body, foot, label: ctx.t('fss.sac.equipOnLong', { name: nom(ctx, it) }) });
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-pick]');
    if (!b || b.disabled) return;
    s.close(true);
    if (b.dataset.pick === '__off') await act(ctx, charOf(ctx, c.id) || c, 'itemEquip', { id, on: false });
    else await equiperSur(ctx, c, id, b.dataset.pick);
  });
}

/** Emplacement touché sur la silhouette : ce qui y est porté (à retirer) et les objets du sac qui peuvent y aller. */
export function emplacementMenu(ctx, c, slot) {
  const { esc, th, icon } = ctx;
  const inv = c.sheet?.inventory || [];
  const ici = placement(inv)[slot] || [];
  const cands = candidats(inv, slot);
  const now = ici.map((it) => `<li><button type="button" class="fss-pick on" data-off="${esc(it.id)}"><b>${esc(nom(ctx, it))}</b><small>${th('fss.sac.takeOff')}</small></button></li>`).join('');
  const list = cands.map((it) => {
    const r = siEquipe(c.sheet, it.id, slot);
    const eff = effetTexte(ctx, r);
    return `<li><button type="button" class="fss-pick" data-pick="${esc(it.id)}"${r.erreur ? ' aria-disabled="true"' : ''}><b>${esc(nom(ctx, it))}</b>${eff ? `<small${r.delta > 0 ? ' class="ok"' : ''}>${esc(eff)}</small>` : ''}</button></li>`;
  }).join('');
  const body = `${now ? `<h3 class="small">${th('fss.sac.wornHere')}</h3><ul class="fss-picks">${now}</ul>` : ''}
    <h3 class="small">${th('fss.sac.canGo')}</h3>${list ? `<ul class="fss-picks">${list}</ul>` : `<p class="muted">${th('fss.sac.nothingFits')}</p>`}`;
  const s = openSheet({ title: `${icon('shield')} ${esc(lib(ctx, slot))}`, body, foot: `<button type="button" class="btn ghost" data-close>${th('ui.close')}</button>` });
  s.el.addEventListener('click', async (ev) => {
    const off = ev.target.closest('[data-off]');
    const b = ev.target.closest('[data-pick]');
    if (off) { s.close(true); await act(ctx, charOf(ctx, c.id) || c, 'itemEquip', { id: off.dataset.off, on: false }); }
    else if (b && b.getAttribute('aria-disabled') !== 'true') { s.close(true); await equiperSur(ctx, c, b.dataset.pick, slot); }
  });
}

// ------------------------------------------------------------ glisser-déposer (souris, stylet)
let installe = false;
let courant = null; // { ctx, c } du dernier rendu du sac
/** À appeler à chaque rendu du sac : le glisser lit le personnage affiché. */
export function brancherGlisser(ctx, c) {
  courant = { ctx, c };
  if (installe || typeof document === 'undefined') return;
  installe = true;
  let g = null; // { id, x, y, src, ghost, ok: [slots], over }
  const fin = () => {
    if (!g) return;
    g.ghost?.remove();
    document.querySelectorAll('.fss-slot.fss-ok, .fss-slot.fss-over').forEach((el) => el.classList.remove('fss-ok', 'fss-over'));
    document.documentElement.classList.remove('fss-glisse');
    g = null;
  };
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.pointerType !== 'mouse' && e.pointerType !== 'pen')) return;
    const src = /** @type {Element} */ (e.target).closest?.('[data-fss-drag]');
    if (!src || !courant || !document.querySelector('.fss-equip')) return;
    g = { id: src.getAttribute('data-fss-drag'), x: e.clientX, y: e.clientY, src, ghost: null, ok: [], over: null };
  });
  document.addEventListener('pointermove', (e) => {
    if (!g) return;
    if (!g.ghost) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 8) return;
      const it = (courant.c.sheet?.inventory || []).find((x) => x.id === g.id);
      g.ok = it ? emplacementsVisibles(it) : [];
      if (!g.ok.length) { g = null; return; }
      g.ghost = document.createElement('div');
      g.ghost.className = 'fss-ghost';
      g.ghost.textContent = nom(courant.ctx, it);
      g.ghost.setAttribute('aria-hidden', 'true');
      document.body.appendChild(g.ghost);
      document.documentElement.classList.add('fss-glisse');
      for (const k of g.ok) document.querySelector(`.fss-slot[data-drop-slot="${k}"]`)?.classList.add('fss-ok');
    }
    g.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
    // près du bord de la fenêtre, la page défile (l'emplacement visé peut être plus haut ou plus bas)
    if (e.clientY < 56) window.scrollBy(0, -16); else if (e.clientY > window.innerHeight - 56) window.scrollBy(0, 16);
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-drop-slot]') || null;
    if (over !== g.over) { g.over?.classList.remove('fss-over'); g.over = over; }
    // un rendu de la page pendant le geste (fiche mise à jour en direct) peut avoir retiré les marques : remises
    over?.classList.add('fss-over');
    for (const k of g.ok) document.querySelector(`.fss-slot[data-drop-slot="${k}"]:not(.fss-ok)`)?.classList.add('fss-ok');
  });
  document.addEventListener('pointerup', (e) => {
    if (!g) return;
    const moved = !!g.ghost;
    const over = moved ? document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-drop-slot]') : null;
    const id = g.id;
    fin();
    if (!moved) return;
    // le clic qui suit un glisser n'ouvre pas l'objet
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 0);
    if (over && courant) equiperSur(courant.ctx, courant.c, id, over.getAttribute('data-drop-slot'));
  });
  document.addEventListener('pointercancel', fin);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fin(); });
}
