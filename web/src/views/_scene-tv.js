/* Écran de table : scène illustrée plein écran (4.0, lot E, chantier immersion-scenes). Fichier « _ » : pas une vue.
   - Le serveur décide de ce qui se montre (services/display.js : scène montrée par le MJ ou d'office au début de la scène,
     rien de plus récent devant elle) ; views/tv.js appelle sceneTvHtml quand l'état porte `scene`.
   - Image plein cadre, lent mouvement de caméra (Ken Burns, shared/immersion.js kenBurns : même scène, même mouvement),
     titre montré à la table dans la police de titre de l'apparence, sur un voile dont l'opacité est CALCULÉE : l'image
     est échantillonnée sous le titre (canvas, image de la même origine) et voileRequis donne l'opacité minimale pour 4,5:1
     (AA) entre le texte et chaque pixel voilé ; avant la mesure, un voile de repli fort. Le bloc porte l'apparence de
     l'écran en mode nuit : texte et voile prennent les rôles --texte et --fond de nuit (rien en dur).
   - Fondu enchaîné d'une scène à la suivante (l'ancienne image reste dessous le temps du fondu) ; animations réduites
     (appareil ou appli) ou mouvements coupés par la campagne : image fixe et simple fondu. */
import { kenBurns, voileRequis, mouvementsPermis } from '../../../shared/immersion.js';
import { motionLevel, currentLookDe } from '../core/theme.js';
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { P } from '../core/icons.js';
import { app } from '../core/app.js';

// pictogrammes de l'immersion (traits 24 × 24, comme core/icons.js)
Object.assign(P, {
  immImage: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15.5 9.5h.01',
  immPlein: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  immSortir: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
});

/** Durée du fondu enchaîné (ms) : la feuille scene-tv.css a la même (--scn-fondu). */
export const FONDU_MS = 900;
/** Opacité du voile avant la mesure (ou si l'image ne se lit pas) : assez forte pour toute image. */
export const VOILE_REPLI = 0.72;
/** Attente maximale de l'image suivante avant le fondu (ms) : passé ce délai, la scène change quand même. */
const ATTENTE_MAX_MS = 2500;
const mem = { key: '', image: '', kb: null, prev: null, timer: null, sc: null };
// images déjà chargées : le fondu enchaîné attend que l'image suivante soit là (sinon il fondrait vers un plan vide)
const pretes = new Set();
const enCharge = new Set();
function precharger(url) {
  if (enCharge.has(url)) return;
  enCharge.add(url);
  const fin = () => { if (pretes.has(url)) return; pretes.add(url); app.render(); };
  const im = new Image();
  im.onload = fin;
  im.onerror = fin;
  setTimeout(fin, ATTENTE_MAX_MS);
  im.src = url;
}
const voiles = new Map();
const mesurees = new Set();

/** Style d'une image animée (variables lues par la feuille : départ, arrivée, durée). */
const kbStyle = (kb) => (kb ? `--kb-s0:${kb.from.s};--kb-x0:${kb.from.x}%;--kb-y0:${kb.from.y}%;--kb-s1:${kb.to.s};--kb-x1:${kb.to.x}%;--kb-y1:${kb.to.y}%;--kb-ms:${kb.ms}ms` : '');

/**
 * Écran de table occupé par la scène illustrée. s : état de l'écran (s.scene : { key, at, title, image, mouvement }) ;
 * tools : boutons de l'écran (son, nuit, plein écran), montrés au survol ou au focus seulement.
 * @param {any} ctx @param {any} s @param {{ tools?: string }} [o]
 */
export function sceneTvHtml(ctx, s, { tools = '' } = {}) {
  let sc = s.scene;
  const deja = typeof document !== 'undefined' && !!document.querySelector('.scn-tv');
  // une autre scène arrive alors qu'une scène est à l'écran : on garde l'ancienne le temps de charger la nouvelle image
  if (sc.key !== mem.key && deja && mem.sc && sc.image && !pretes.has(sc.image)) {
    precharger(sc.image);
    sc = mem.sc;
  }
  mem.sc = sc;
  if (sc.key !== mem.key) {
    clearTimeout(mem.timer);
    // une scène en remplace une autre à l'écran : l'ancienne reste dessous le temps du fondu
    mem.prev = deja && mem.key ? { key: mem.key, image: mem.image, kb: mem.kb } : null;
    if (mem.prev) mem.timer = setTimeout(() => { mem.prev = null; app.render(); }, FONDU_MS + 250);
    Object.assign(mem, { key: sc.key, image: sc.image, kb: kenBurns(sc.key) });
  } else if (sc.image !== mem.image) mem.image = sc.image;
  const mv = mouvementsPermis({ motion: motionLevel(), tv: true, campagne: { tvMouvement: sc.mouvement !== false } });
  const look = currentLookDe() || {};
  // le voile dépend de l'image et des couleurs de nuit de l'apparence : une mesure par scène et par apparence
  const vk = `${sc.key}|${look.apparence || ''}|${look.contraste || ''}`;
  const a = voiles.get(vk);
  if (a == null && typeof document !== 'undefined') setTimeout(() => mesurer(vk, sc.image), 0);
  const attrs = `data-apparence="${esc(look.apparence || 'registre')}" data-mode="nuit"${look.accent ? ` data-accent="${esc(look.accent)}"` : ''} data-matiere="${esc(look.matiere ?? 2)}"${look.contraste ? ` data-contraste="${esc(look.contraste)}"` : ''}`;
  const plan = (p, cls) => `<div class="scn-tv-plan ${cls}" data-key="scn-pl-${esc(p.key)}"><img class="scn-tv-img${mv.camera ? ' scn-kb' : ''}" src="${esc(p.image)}" alt="" decoding="async" style="${mv.camera ? kbStyle(p.kb) : ''}"></div>`;
  const sous = s.session?.title || s.campaign?.name || '';
  const titre = sc.title
    ? `<div class="scn-tv-bas" data-key="scn-bas-${esc(sc.key)}"><p class="scn-tv-kicker">${esc(sous)}</p><h1 id="scn-tv-t" class="scn-tv-titre">${esc(sc.title)}</h1></div>`
    : `<h1 id="scn-tv-t" class="sr">${th('imm.tv.untitled')}</h1>`;
  return `<div class="tv tv-scene" data-key="tv-scene">
    <section class="scn-tv${mv.camera ? '' : ' scn-fixe'}" ${attrs} aria-labelledby="scn-tv-t" data-voile="${a == null ? 'repli' : 'mesure'}" style="--scn-voile-a:${a ?? VOILE_REPLI}" data-key="scn-tv">
      <div class="scn-tv-plans" aria-hidden="true">${mem.prev ? plan(mem.prev, 'scn-sort') : ''}${plan(mem, 'scn-entre')}</div>
      ${sc.title ? '<div class="scn-tv-voile" aria-hidden="true"></div>' : ''}
      ${titre}
      <p class="sr" aria-live="polite" data-key="scn-sr">${esc(t('imm.tv.sr', { title: sc.title || t('imm.tv.untitled') }))}</p>
      ${tools ? `<div class="scn-tv-outils">${tools}</div>` : ''}
    </section></div>`;
}

// ------------------------------------------------------------ voile calculé
/** Couleur d'un rôle de l'apparence, en [r, g, b], lue sur l'élément (oklch et color-mix compris, par un canvas). */
function rgbDe(el, nom) {
  const probe = document.createElement('i');
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${nom})`;
  (el || document.body).appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.fillStyle = c;
  g.fillRect(0, 0, 1, 1);
  const [r, v, b] = g.getImageData(0, 0, 1, 1).data;
  return [r, v, b];
}
/**
 * Mesure l'image sous le titre (bas du cadre, cadrage « cover » de l'écran, un peu plus haut que le titre pour couvrir le
 * mouvement de caméra) et retient l'opacité du voile pour cette scène ; puis redessine.
 * @param {string} key @param {string} url
 */
function mesurer(key, url) {
  if (mesurees.has(key) || !url) return;
  mesurees.add(key);
  const fin = (a) => { voiles.set(key, a); app.render(); };
  const im = new Image();
  im.decoding = 'async';
  im.onerror = () => fin(VOILE_REPLI);
  im.onload = () => {
    try {
      const sec = document.querySelector('.scn-tv');
      const fw = sec?.clientWidth || innerWidth, fh = sec?.clientHeight || innerHeight;
      const iw = im.naturalWidth, ih = im.naturalHeight;
      if (!iw || !ih || !fw || !fh) { fin(VOILE_REPLI); return; }
      const k = Math.max(fw / iw, fh / ih);
      const sw = fw / k, sh = fh / k;
      const W = 128, H = Math.max(24, Math.round((128 * fh) / fw));
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H);
      const y0 = Math.floor(H * 0.5);
      const d = g.getImageData(0, y0, W, H - y0).data;
      const px = [];
      for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
      const texte = rgbDe(sec, '--texte'), voile = rgbDe(sec, '--fond');
      fin(texte && voile ? voileRequis(px, { texte, voile }) : VOILE_REPLI);
    } catch (e) { fin(VOILE_REPLI); }
  };
  im.src = url;
}
/** Opacité du voile retenue pour une scène (tests de bout en bout, planches). @param {string} key */
export const voileDe = (key) => voiles.get(key) ?? null;
