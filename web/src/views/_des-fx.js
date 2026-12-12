/* Dés animés : dessin des dés (SVG original, six matières), carte d'un jet, animation (les dés roulent puis se
   figent, le total apparaît en grand ; critique et échec critique mis en valeur ; dé écarté barré), calque des
   cartes de l'écran de table et petite carte du lanceur dans l'appli. Aucune bibliothèque : SVG, CSS et JS natifs.
   Animations réduites (réglage « Animations » de l'appli ou de l'appareil) : la carte s'affiche d'un coup, valeurs
   finales, sans dés qui roulent. Fichier « _ » : pas une vue (tv.js, des.js, _espace.js, settings.js).
   3.0 (VP4, VP23, VP36) : quand l'appareil le permet, les dés roulent en 3D (core/des3d, chargé au premier jet : graine
   du serveur, même dé partout), puis la carte se pose ; critique et échec critique : grand moment à la signature du
   joueur ou simple éclat (core/des3d/signature.js) ; « Revoir » et ralenti du soir. Repli : les dés SVG ci-dessous. */
import { esc } from '../core/util.js';
import { t, th, term, termText } from '../core/i18n.js';
import { motionLevel } from '../core/theme.js';
import { play } from '../core/sound.js';
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { announce } from '../core/dom.js';
import { buzz } from '../core/motion.js';
import { userPrefs, getMe } from '../core/prefs.js';
import { mix, readableOn, normalizeLook, facesOf, natureOf, EARNED_SIGNATURES } from '../../../shared/dicelook.js';
import { symbolePath } from '../../../shared/des-symboles.js';
import { createRollQueue, layoutFor, badgesOf, cardOfResult, cardOfItem, wants3d, momentDe } from './_des-logic.js';
// 3.0 (VP30) : chiffres flottants des dégâts et des soins, branchés ici (noyau) sans toucher à l'écran du combat
import { installerFlottants, noterCritique } from '../core/flottants.js';

// ------------------------------------------------------------ dessin d'un dé
/** Formes (viewBox 0 0 100 100) : contour, facettes, hauteur du chiffre. */
const SHAPES = {
  4: { d: 'M50 6 L95 90 L5 90 Z', ty: 66, facets: '' },
  6: { d: 'M24 8 H76 Q92 8 92 24 V76 Q92 92 76 92 H24 Q8 92 8 76 V24 Q8 8 24 8 Z', ty: 51, facets: 'M26 18 H74 Q82 18 82 26 V74 Q82 82 74 82 H26 Q18 82 18 74 V26 Q18 18 26 18 Z' },
  8: { d: 'M50 4 L95 50 L50 96 L5 50 Z', ty: 51, facets: 'M50 20 L79 50 L50 80 L21 50 Z' },
  10: { d: 'M50 4 L94 40 L82 78 L50 96 L18 78 L6 40 Z', ty: 50, facets: 'M50 4 L50 18 M6 40 L24 46 M94 40 L76 46 M18 78 L32 70 M82 78 L68 70 M50 96 L50 84' },
  12: { d: 'M50 5 L93 36 L77 89 L23 89 L7 36 Z', ty: 54, facets: 'M50 22 L76 41 L66 72 L34 72 L24 41 Z' },
  20: { d: 'M50 4 L91 27 L91 73 L50 96 L9 73 L9 27 Z', ty: 55, facets: 'M50 14 L86 74 L14 74 Z M50 14 L50 4 M50 14 L9 27 M50 14 L91 27 M86 74 L91 27 M86 74 L91 73 M86 74 L50 96 M14 74 L9 27 M14 74 L9 73 M14 74 L50 96' },
  0: { d: 'M50 6 A44 44 0 1 1 49.99 6 Z', ty: 51, facets: '' },
};
SHAPES[100] = SHAPES[10];
const shapeOf = (f) => SHAPES[f] || SHAPES[0];
// étoiles du « ciel étoilé » : positions fixes (x, y, rayon, opacité)
const STARS = [[22, 30, 1.6, 0.9], [34, 18, 1, 0.7], [70, 22, 1.8, 0.95], [80, 40, 1.1, 0.7], [26, 58, 1.2, 0.8], [62, 72, 1.5, 0.85], [44, 84, 1, 0.6], [78, 64, 1, 0.7], [15, 44, 0.9, 0.6], [56, 12, 1.1, 0.75], [88, 54, 0.9, 0.6], [36, 70, 0.8, 0.55]];
let seq = 0;
const uid = () => `dz${(++seq).toString(36)}`;

/** Peinture d'une matière : définitions, remplissage du contour, motif posé dessus (dans la découpe), bord.
    3.1 (VP38) : seconde couleur facultative (look.color2) pour les veines, reflets, nébuleuses ; sans elle, à l'identique. */
function paint(look, u) {
  const c = look.color;
  const c2 = look.color2 || null;
  const edge = mix(c, '#000000', 0.42);
  const sheen = `<linearGradient id="${u}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></linearGradient>`;
  const sheenRect = `<rect width="100" height="100" fill="url(#${u}g)"/>`;
  switch (look.style) {
    case 'marble': {
      const v1 = c2 || '#fff', v2 = c2 || '#fff';
      return { defs: sheen, fill: c, edge, over: `<path d="M-6 28 C18 14 34 46 58 30 S92 16 108 34" fill="none" stroke="${v1}" stroke-opacity="${c2 ? '.8' : '.55'}" stroke-width="3.2"/><path d="M-6 64 C14 54 30 78 52 64 S86 52 108 72" fill="none" stroke="${v2}" stroke-opacity="${c2 ? '.6' : '.36'}" stroke-width="2.2"/><path d="M22 -4 C28 20 14 38 30 60 S42 90 34 108" fill="none" stroke="${mix(c, '#000000', 0.5)}" stroke-opacity=".5" stroke-width="1.6"/><path d="M70 -4 C64 18 80 34 70 52" fill="none" stroke="${v1}" stroke-opacity=".3" stroke-width="1.4"/>${sheenRect}` };
    }
    case 'pearl':
      return { defs: `<radialGradient id="${u}r" cx=".32" cy=".28" r=".78"><stop offset="0" stop-color="#fff" stop-opacity=".78"/><stop offset=".45" stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><linearGradient id="${u}s" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${mix(c, '#ffb8dc', 0.6)}"/><stop offset=".5" stop-color="${c2 ? mix(c2, '#ffffff', 0.25) : mix(c, '#fff4c8', 0.6)}"/><stop offset="1" stop-color="${mix(c, '#a8dcff', 0.6)}"/></linearGradient>`,
        fill: look.face, edge, over: `<rect width="100" height="100" fill="url(#${u}s)" opacity="${c2 ? '.5' : '.34'}"/><rect width="100" height="100" fill="url(#${u}r)"/>` };
    case 'metal':
      return { defs: `<linearGradient id="${u}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(c, '#ffffff', 0.55)}"/><stop offset=".3" stop-color="${c}"/><stop offset=".52" stop-color="${mix(c2 || c, '#000000', 0.38)}"/><stop offset=".74" stop-color="${mix(c2 || c, '#ffffff', 0.4)}"/><stop offset="1" stop-color="${mix(c, '#000000', 0.28)}"/></linearGradient>`,
        fill: `url(#${u}m)`, edge: mix(c, '#000000', 0.5), over: [14, 26, 38, 50, 62, 74, 86].map((y) => `<path d="M0 ${y} H100" stroke="#fff" stroke-opacity=".09" stroke-width="1"/>`).join('') };
    case 'glass':
      return { defs: sheen, fill: c, fillOpacity: 0.62, edge: c2 || mix(c, '#ffffff', 0.55), edgeW: 4, over: `<ellipse cx="34" cy="27" rx="22" ry="9" fill="#fff" fill-opacity=".42" transform="rotate(-24 34 27)"/><ellipse cx="70" cy="76" rx="12" ry="4" fill="#fff" fill-opacity=".18" transform="rotate(-24 70 76)"/>` };
    case 'starry':
      return { defs: `<radialGradient id="${u}n" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="${c2 || c}" stop-opacity=".75"/><stop offset="1" stop-color="${c2 || c}" stop-opacity="0"/></radialGradient>`,
        fill: look.face, edge: mix(c, '#000000', 0.6), over: `<rect width="100" height="100" fill="url(#${u}n)"/>${STARS.map(([x, y, r, o]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity="${o}"/>`).join('')}` };
    default:
      if (c2) {
        return { defs: `${sheen}<linearGradient id="${u}d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`, fill: `url(#${u}d)`, edge, over: sheenRect };
      }
      return { defs: sheen, fill: c, edge, over: sheenRect };
  }
}

/** Chiffre gravé (3.1, VP38) : classique, en creux (liseré sombre épais), en contour (chiffre évidé), en relief. */
function engraved(L, v, ty, fs, halo) {
  const at = `x="50" y="${ty}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="800"`;
  switch (L.engrave) {
    case 'deep':
      return `<text class="dz-v" ${at} fill="${L.inkHex}" stroke="${mix(L.face || L.color, '#000000', 0.62)}" stroke-width="5.5" paint-order="stroke">${esc(v)}</text>`;
    case 'hollow':
      return `<text class="dz-v" ${at} fill="${mix(L.face || L.color, '#000000', 0.18)}" fill-opacity=".55" stroke="${L.inkHex}" stroke-width="3.2" paint-order="fill">${esc(v)}</text>`;
    case 'raised':
      return `<text ${at} fill="#000" fill-opacity=".38" transform="translate(1.6 2)" aria-hidden="true">${esc(v)}</text><text class="dz-v" ${at} fill="${L.inkHex}" stroke="${mix(L.face || L.color, '#ffffff', 0.55)}" stroke-width="2.4" paint-order="stroke">${esc(v)}</text>`;
    default:
      return `<text class="dz-v" ${at} fill="${L.inkHex}" stroke="${halo}" stroke-width="3" paint-order="stroke">${esc(v)}</text>`;
  }
}

/**
 * SVG d'un dé : face { f (faces), v (valeur affichée ; '' = sans chiffre), x (écarté) } dans l'apparence look.
 * Purement décoratif (aria-hidden) : le texte de la carte dit le résultat.
 * 3.1 (VP38) : un 20 sur le d20 montre le symbole personnel du joueur s'il en a choisi un (le texte dit toujours 20).
 */
export function dieSvg(face, look, { id } = {}) {
  const L = look?.color ? look : normalizeLook(look);
  const u = id || uid();
  const s = shapeOf(Number(face.f));
  const p = paint(L, u);
  const v = face.v === '' || face.v == null ? '' : String(face.v);
  const fs = v.length >= 3 ? 27 : v.length === 2 ? 36 : 42;
  const lightInk = readableOn(L.inkHex) === '#1b1b1f';
  const halo = lightInk ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.5)';
  const facet = readableOn(L.face) === '#ffffff' ? 'rgba(255,255,255,.32)' : 'rgba(0,0,0,.24)';
  const sym = Number(face.f) === 20 && v === '20' && L.symbol && L.symbol !== 'none' ? symbolePath(L.symbol) : '';
  return `<svg class="dz-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>${p.defs}<clipPath id="${u}c"><path d="${s.d}"/></clipPath></defs>`
    + `<g clip-path="url(#${u}c)"><path d="${s.d}" fill="${p.fill}"${p.fillOpacity ? ` fill-opacity="${p.fillOpacity}"` : ''}/>${p.over}</g>`
    + (s.facets ? `<path d="${s.facets}" fill="none" stroke="${facet}" stroke-width="1.6" stroke-linejoin="round"/>` : '')
    + `<path d="${s.d}" fill="none" stroke="${p.edge}" stroke-width="${p.edgeW || 3}" stroke-linejoin="round"/>`
    // dé écarté : barré SOUS le chiffre, qui reste lisible (on voit quel dé a été écarté et sa valeur)
    + (face.x ? '<path class="dz-strike" d="M14 86 L86 14"/>' : '')
    + (sym ? `<path class="dz-sym" d="${sym}" transform="translate(30 35) scale(.4)" fill="${L.inkHex}" fill-rule="evenodd" stroke="${halo}" stroke-width="6" paint-order="stroke"/>`
      : v ? engraved(L, v, s.ty, fs, halo) : '')
    + '</svg>';
}

/** Variables CSS d'une apparence (bandeau du nom à la couleur du joueur, texte lisible dessus). */
export function lookStyle(look) {
  const L = look?.color ? look : normalizeLook(look);
  return `--dz-c:${L.color};--dz-band-ink:${readableOn(L.color)};--dz-soft:${mix(L.color, '#ffffff', 0.82)};--dz-deep:${mix(L.color, '#000000', 0.35)}`;
}

// ------------------------------------------------------------ textes d'une carte
const NATURE_TERMS = {
  attack: ['Attack Roll', 'Jet d’attaque'], damage: ['Damage', 'Dégâts'], save: ['Saving Throw', 'Jet de sauvegarde'],
  check: ['Ability Check', 'Test de caractéristique'], init: ['Initiative', 'Initiative'], death: ['Death Saving Throw', 'Jet de sauvegarde contre la mort'], heal: ['Healing', 'Soins'],
};
/** Nature d'un jet en HTML (terme de jeu, ou texte d'interface pour une compétence ou un jet libre). */
export function natureHtml(nature) {
  const tm = NATURE_TERMS[nature];
  if (tm) return term(tm[0], tm[1], { bold: false });
  return th(nature === 'skill' ? 'dz.nature.skill' : 'dz.nature.roll');
}
export function natureText(nature) {
  const tm = NATURE_TERMS[nature];
  return tm ? termText(tm[0], tm[1]) : t(nature === 'skill' ? 'dz.nature.skill' : 'dz.nature.roll');
}
const BADGE = {
  crit: () => term('Critical Hit', 'Coup critique', { bold: false }), nat20: () => th('dz.nat20'), fumble: () => th('dz.fumble'), nat1: () => th('dz.nat1'),
  adv: () => term('Advantage', 'Avantage', { bold: false }), dis: () => term('Disadvantage', 'Désavantage', { bold: false }), physical: () => th('dz.physical'),
};
const BADGE_TEXT = {
  crit: () => termText('Critical Hit', 'Coup critique'), nat20: () => t('dz.nat20'), fumble: () => t('dz.fumble'), nat1: () => t('dz.nat1'),
  adv: () => termText('Advantage', 'Avantage'), dis: () => termText('Disadvantage', 'Désavantage'), physical: () => t('dz.physical'),
};
/** Le libellé du jet n'apporte-t-il rien de plus que sa nature (« Initiative » sous « Initiative ») ? */
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Résumé lu par un lecteur d'écran (les dés dessinés sont décoratifs). */
export function cardSummary(roll) {
  const who = roll.who?.character || roll.who?.name || '';
  const what = [natureText(roll.nature), roll.label && !sameText(roll.label, natureText(roll.nature)) ? roll.label : ''].filter(Boolean).join(', ');
  const dice = (roll.faces || []).map((f) => `d${f.f} ${f.v}${f.x ? ` (${t('dz.dropped')})` : ''}`).join(', ');
  const extra = badgesOf(roll).map((b) => BADGE_TEXT[b]()).join(', ');
  return [who ? t('dz.sr.card', { who, what, total: roll.total }) : t('dz.sr.mine', { what, total: roll.total }), dice, extra].filter(Boolean).join(' · ');
}

/** Surnom entre guillemets (« Lefty ») : jamais de guillemet seul en début ou en fin de ligne. */
const keepQuotes = (s) => String(s).replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»');

/**
 * Carte d'un jet (HTML). roll : { id, who: { name, character, gm }, look, nature, label, expr, total, crit, fumble,
 * nat20, nat1, adv, dis, physical, faces, more }. o.mini : petite carte du lanceur (sans bandeau de nom).
 */
export function cardHtml(roll, { mini = false, who: withWho = false } = {}) {
  const look = roll.look?.color ? roll.look : normalizeLook(roll.look);
  const who = roll.who || {};
  const title = keepQuotes(who.character || who.name || '');
  const sub = who.character && who.name ? who.name : '';
  const nat = natureText(roll.nature);
  const label = roll.label && !sameText(roll.label, nat) ? roll.label : '';
  const faces = roll.faces || [];
  const dice = faces.map((f, i) => `<span class="dz-die${f.x ? ' dz-x' : ''}${f.n ? ' dz-neg' : ''}${f.f === 20 && !f.x && (roll.crit || roll.nat20) ? ' dz-hi' : ''}${f.f === 20 && !f.x && (roll.fumble || roll.nat1) ? ' dz-lo' : ''}" data-f="${esc(f.f)}" data-v="${esc(f.v)}" style="--i:${i}">${dieSvg(f, look)}</span>`).join('')
    + (roll.more ? `<span class="dz-more">${th('dz.more', { n: roll.more })}</span>` : '');
  const badges = badgesOf(roll).map((b) => `<span class="dz-badge dz-b-${b}">${BADGE[b]()}</span>`).join('');
  const cls = ['dz-card', mini ? 'dz-mini' : 'tvd-card', roll.crit ? 'dz-crit' : '', roll.fumble ? 'dz-fumble' : '', who.gm ? 'dz-isgm' : ''].filter(Boolean).join(' ');
  return `<article class="${cls}" data-id="${esc(roll.id)}" data-geste="${roll.crit ? 'critique' : roll.fumble ? 'echec' : 'normal'}" style="${lookStyle(look)}">`
    + (mini && !withWho ? '' : `<header class="dz-who"><span class="dz-name">${esc(title)}</span>${sub ? `<span class="dz-player">${esc(sub)}</span>` : ''}${who.gm ? `<span class="dz-gm">${th('dz.gm')}</span>` : ''}</header>`)
    + `<p class="dz-what" aria-hidden="true"><span class="dz-nature">${natureHtml(roll.nature)}</span>${label ? `<span class="dz-label">${esc(label)}</span>` : ''}</p>`
    + `<div class="dz-row" aria-hidden="true">${dice ? `<div class="dz-dice">${dice}</div>` : ''}<div class="dz-total"><span class="dz-num num geste-chiffre">${esc(roll.total ?? '—')}</span></div></div>`
    + (badges ? `<div class="dz-badges" aria-hidden="true">${badges}</div>` : '')
    + `<p class="sr">${esc(cardSummary(roll))}</p></article>`;
}

// ------------------------------------------------------------ animation
const fromHtml = (html) => { const tpl = document.createElement('template'); tpl.innerHTML = html.trim(); return tpl.content.firstElementChild; };
/** Animations permises (réglage de l'appli et de l'appareil). */
export const diceMotion = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : motionLevel());

/**
 * Anime une carte posée dans le document : les dés roulent (chiffres qui défilent) pendant `ms`, se figent sur leurs
 * valeurs, puis le total apparaît ; critique et échec critique mis en valeur. Sans animation : tout est figé tout de
 * suite (data-motion="reduced"). Renvoie une promesse résolue quand les dés sont figés.
 */
export function animateCard(el, { ms = 1000, motion = diceMotion() } = {}) {
  if (!el) return Promise.resolve();
  if (motion !== 'normal') { el.dataset.motion = 'reduced'; el.classList.add('dz-still', 'dz-landed', 'geste-joue'); return Promise.resolve(); }
  el.dataset.motion = 'normal';
  el.classList.add('dz-rolling');
  const dice = [...el.querySelectorAll('.dz-die')];
  const texts = dice.map((d) => d.querySelector('.dz-v'));
  const tick = setInterval(() => {
    dice.forEach((d, i) => { const f = Number(d.dataset.f) || 6; if (texts[i]) texts[i].textContent = String(1 + Math.floor(Math.random() * (f === 100 ? 100 : f))); });
  }, 70);
  return new Promise((resolve) => {
    setTimeout(() => {
      clearInterval(tick);
      dice.forEach((d, i) => { if (texts[i]) texts[i].textContent = d.dataset.v; });
      el.classList.remove('dz-rolling');
      el.classList.add('dz-landed', 'geste-joue');
      resolve();
    }, ms);
  });
}

// ------------------------------------------------------------ son
/** Son d'un jet : réglage « Son des dés » (prefs.diceSound) ; à défaut, suit « Sons ». Accord sur un 20 naturel (ou un
    critique), deux notes qui tombent sur un 1 naturel. */
export function rollSound(prefs = {}, r = {}, { phase = '' } = {}) {
  if (prefs.diceSound === false) return;
  // dés 3D : le roulement au lancer, l'accord du critique (ou les deux notes du 1) quand le dé se pose
  const special = r.crit || r.nat20 ? 'crit' : r.fumble || r.nat1 ? 'fumble' : '';
  const name = phase === 'start' ? 'dice' : phase === 'land' ? special : special || 'dice';
  if (name) play(name, { force: prefs.diceSound === true });
}

// ------------------------------------------------------------ petite carte du lanceur (appli)
let mineEl = null;
let mineTimer = null;
/**
 * Montre le jet que je viens de faire : petite carte animée (mes dés), discrète, qui ne bloque rien (aucun clic
 * intercepté) et disparaît seule. Le résultat est déjà annoncé aux lecteurs d'écran par l'appelant.
 */
export function showMyRoll(card, { ms, landed = false, who = false } = {}) {
  if (typeof document === 'undefined' || !card) return null;
  if (mineTimer) { clearTimeout(mineTimer); mineTimer = null; }
  if (!mineEl || !mineEl.isConnected) {
    mineEl = document.createElement('div');
    mineEl.className = 'dz-mine';
    mineEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(mineEl);
  }
  const el = fromHtml(cardHtml(card, { mini: true, who }));
  mineEl.replaceChildren(el);
  const motion = diceMotion();
  // après les dés 3D : la carte se pose directement (les dés ont déjà roulé)
  if (landed && motion === 'normal') { el.dataset.motion = 'normal'; el.classList.add('dz-landed', 'geste-joue'); } else animateCard(el, { ms: 650, motion });
  const stay = ms || ((card.crit || card.fumble) ? 3600 : 2600) + (motion === 'normal' ? 650 : 0);
  mineTimer = setTimeout(() => {
    el.classList.add('dz-out');
    setTimeout(() => { if (el.isConnected) el.remove(); }, motion === 'normal' ? 260 : 0);
  }, stay);
  return el;
}

/** Retire la petite carte du lanceur (s'il y en a une). */
export function hideMyRoll() {
  if (mineTimer) { clearTimeout(mineTimer); mineTimer = null; }
  mineEl?.replaceChildren();
}

/** Clé de l'apparence des dés des membres (GET …/dice/looks). */
export const looksKey = (cid) => `/api/campaigns/${cid}/dice/looks`;
/**
 * Mes dés : mon réglage (« Apparence des dés », sinon « Ma couleur »), sinon la couleur que la campagne m'attribue (réponse du
 * serveur au jet, ou apparences des membres en cache), sinon une couleur stable.
 */
export function myLook(ctx, serverLook = null) {
  const prefs = ctx?.prefs || {};
  const cached = ctx?.cid ? store.get(looksKey(ctx.cid))?.items?.find((x) => x.userId === ctx.me?.id)?.look : null;
  const base = serverLook || cached;
  const L = normalizeLook(prefs.diceLook, { color: prefs.color || base?.color, seed: ctx?.me?.id || '', gm: ctx?.role === 'gm' });
  // 3.1 (VP39) : une signature gagnée ailleurs, pas encore débloquée dans cette campagne : la signature par défaut (comme
  // la voient les autres, services/dice.js)
  const sigs = EARNED_SIGNATURES.includes(L.sig) && ctx?.cid ? store.get(`/api/campaigns/${ctx.cid}/prestige`)?.unlocked?.sigs : null;
  return sigs && !sigs.includes(L.sig) ? { ...L, sig: ctx?.role === 'gm' ? 'shadows' : 'flames' } : L;
}
/**
 * Après un jet fait dans l'appli : son des dés (facultatif) et petite carte animée (sauf réglage « Animer mes jets »
 * coupé, ou o.float = false quand l'écran montre déjà le jet animé, comme l'écran Dés).
 */
export function afterRoll(ctx, r, { look = null, nature, float = true, onLand = null } = {}) {
  if (!r) return;
  const prefs = ctx?.prefs || {};
  const { list, more } = facesOf(r, 8);
  const L = myLook(ctx, look);
  const card = cardOfResult(r, { faces: list, more, nature: nature || natureOf(r), look: L });
  if (card.crit) noterCritique();
  // 3.0 (VP4) : les dés roulent en 3D (même sans petite carte : l'écran Dés montre le résultat une fois les dés posés)
  if (d3Wanted(prefs, card)) {
    r.d3 = true;
    hideMyRoll();
    rollSound(prefs, r, { phase: 'start' });
    present3d(r, card, L, { prefs, float, onLand });
    return;
  }
  rollSound(prefs, r);
  // pas de petite carte pour ce jet : celle d'un jet précédent (un autre résultat) s'en va tout de suite
  if (!float || prefs.diceAnim === false) { hideMyRoll(); stageAfterSvg(card, null, L, prefs, onLand, ctx); return; }
  const el = showMyRoll(card);
  stageAfterSvg(card, el, L, prefs, onLand, ctx);
}

// ------------------------------------------------------------ 3.0 : dés 3D, grands moments, revoir (VP4, VP23, VP36)
const loadD3 = () => import('../core/des3d/index.js');
const loadFx = () => import('../core/des3d/signature.js');
const MOMENT_KEY = 'gdg.moment.at';
const SLOW_KEY = 'gdg.des3d.lent';
const lastMoment = () => { try { return Number(localStorage.getItem(MOMENT_KEY)) || 0; } catch (e) { return 0; } };
const noteMoment = () => { try { localStorage.setItem(MOMENT_KEY, String(Date.now())); } catch (e) { /* stockage indisponible */ } };
/** Dés 3D possibles sur cet appareil, sans rien charger : WebGL 2 connu du navigateur, appareil pas jugé trop lent. */
export function d3Possible() {
  if (typeof window === 'undefined' || typeof window.WebGL2RenderingContext === 'undefined') return false;
  try { const at = Number(localStorage.getItem(SLOW_KEY)); if (at && Date.now() - at < 30 * 86400000) return false; } catch (e) { /* */ }
  return true;
}
/** Les dés de ce jet rouleront-ils en 3D ? (réglages de la personne, animations, appareil) */
export const d3Wanted = (prefs, card) => wants3d(prefs, { motion: diceMotion(), roll: card }) && d3Possible();

/** Point d'écran du dé décisif d'une carte SVG posée (pour l'éclat et la signature). */
function pointOf(el) {
  const d = el?.querySelector?.('.dz-die:not(.dz-x)') || el?.querySelector?.('.dz-die');
  const r = d?.getBoundingClientRect();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 } : null;
}
/** Après le repli SVG : mise en scène une fois les dés de la carte figés. */
function stageAfterSvg(card, el, look, prefs, onLand, ctx) {
  const motion = diceMotion();
  setTimeout(() => { onLand?.(); stage(card, { look, point: pointOf(el), prefs, motion, who: ctx?.me?.displayName }); }, motion === 'normal' && el ? 700 : 0);
}

/**
 * Fait rouler un jet en 3D. Résout le point d'écran du dé décisif une fois posé, ou null si les dés 3D ne sont pas
 * disponibles (pas de WebGL 2, appareil lent : la carte SVG prend le relais).
 */
export async function roll3d(jet, card, look, { rect = null, slow = false } = {}) {
  let m;
  try { m = await loadD3(); } catch (e) { return null; }
  if (m.etat() !== 'ok') return null;
  const res = m.jouer(jet, { look, rect, crit: !!card.crit, fumble: !!card.fumble, slow });
  if (!res) return null;
  const pts = await res.atterri;
  const hero = pts.find((p) => p.kind === 'd20' && !p.x_) || pts[0];
  return hero ? { x: hero.x, y: hero.y, r: hero.r } : { x: window.innerWidth / 2, y: window.innerHeight / 2, r: 30 };
}
async function present3d(jet, card, look, { prefs, float, onLand, who = false }) {
  const motion = diceMotion();
  const slow = !!card.crit && momentDe(card, { prefs, motion, lastAt: lastMoment() }) === 'full';
  const pt = await roll3d(jet, card, look, { slow });
  rollSound(prefs, card, { phase: pt ? 'land' : '' });
  onLand?.();
  let el = null;
  if (float !== false && prefs.diceAnim !== false) el = showMyRoll(card, { landed: !!pt, who });
  if (pt) stage(card, { look, point: pt, prefs, motion });
  else stageAfterSvg(card, el, look, prefs, null, null);
}

/**
 * Mise en scène d'un jet posé (VP23) : grand moment à la signature du lanceur (critique, échec critique ; au plus un par
 * minute et par personne, sinon un simple éclat ; réglage « un simple éclat »), ou éclat d'un 20 / 1 naturel. Phrase
 * pour les lecteurs d'écran au grand moment. Renvoie 'full' | 'flash' | 'none'.
 */
export async function stage(card, { look = null, point = null, prefs = userPrefs(), motion = diceMotion(), sr = true, who = '' } = {}) {
  const m = momentDe(card, { prefs, motion, lastAt: lastMoment() });
  if (m === 'none') return m;
  let fx;
  try { fx = await loadFx(); } catch (e) { return 'none'; }
  if (m === 'full') {
    noteMoment();
    buzz('crit');
    const titre = card.fumble ? t('dz.fumble') : termText('Critical Hit', 'Coup critique');
    if (sr) announce(t('d3.sr.moment', { what: titre, total: card.total ?? '', who: who || card.who?.character || card.who?.name || '' }).replace(/\s+·\s*$/, ''));
    await fx.grandMoment({ sig: look?.sig || card.look?.sig, fumble: !!card.fumble, total: card.total, titre, x: point?.x, y: point?.y, motion });
  } else if (point) fx.eclat({ ...point, kind: card.crit || card.nat20 ? 'crit' : 'fumble' });
  return m;
}

/** Forme d'un jet pour les dés 3D (graine et faces), d'où qu'il vienne (historique, écran de table, moments). */
export const jetOf = (it = {}) => ({ id: it.id, seed: it.seed ?? it.result?.seed ?? null, faces: Array.isArray(it.faces) ? it.faces : it.result?.faces || [], physical: !!(it.physical ?? it.result?.physical) });

/**
 * Revoit un jet en 3D (historique : « Revoir » ; ralenti du soir : o.ralenti, plusieurs angles au ralenti). Le même dé,
 * la même trajectoire qu'au premier lancer. Renvoie false si les dés 3D ne sont pas disponibles ici (le bouton le dit).
 */
export async function revoir(it, { ralenti = false, angles, titre = '' } = {}) {
  if (!d3Possible() || diceMotion() !== 'normal') return false;
  let m;
  try { m = await loadD3(); } catch (e) { return false; }
  if (m.etat() !== 'ok') return false;
  const nature = it.nature || natureOf(it);
  const card = it.result ? cardOfItem(it, { nature }) : it;
  const look = it.look?.color ? it.look : normalizeLook(it.look);
  const res = m.rejouer(jetOf(it), { look, angles: angles ?? (ralenti ? 3 : ['haut']), vitesse: ralenti ? 0.4 : 1, titre: titre || t(ralenti ? 'd3.ralenti.title' : 'd3.replay.title'), libelle: t('d3.replay.skip'), holdMs: ralenti ? 1800 : 900 });
  if (!res) return false;
  if (ralenti) announce(t('d3.sr.ralenti', { total: card.total ?? '' }));
  res.atterri.then((pts) => { const h = pts.find((p) => p.kind === 'd20' && !p.x_) || pts[0]; if (h && (card.crit || card.fumble || card.nat20 || card.nat1)) loadFx().then((fx) => fx.eclat({ x: h.x, y: h.y, r: h.r, kind: card.crit || card.nat20 ? 'crit' : 'fumble' })).catch(() => {}); });
  return true;
}

// ------------------------------------------------------------ jets des autres en direct (réglage « Voir rouler les dés des autres »)
let othersOn = false;
function installOthers() {
  if (othersOn || typeof window === 'undefined' || !api?.events?.on) return;
  othersOn = true;
  api.events.on((evt) => {
    if (!evt || evt.kind !== 'dice' || evt.action !== 'created' || evt.replay || !evt.item || typeof evt.item !== 'object') return;
    const it = evt.item;
    // un coup critique d'un autre (public) : le prochain chiffre de dégâts sera « critique » (VP30)
    if (it.userId !== getMe()?.id && Date.now() - Date.parse(it.createdAt || 0) < 15000 && cardOfItem(it, { nature: natureOf(it) }).crit) noterCritique();
    const prefs = userPrefs();
    if (prefs.diceOthers !== true || it.userId === getMe()?.id || it.visibility !== 'group') return;
    if (Date.now() - Date.parse(it.createdAt || 0) > 15000 || document.hidden) return;
    const { list, more } = facesOf(it.result || {}, 8);
    const card = cardOfItem(it, { faces: list, more, nature: natureOf(it) });
    const look = it.look?.color ? it.look : normalizeLook(it.look);
    card.look = look;
    if (d3Wanted(prefs, card)) present3d(jetOf(it), card, look, { prefs, float: true, who: true });
    else if (prefs.diceAnim !== false) { const el = showMyRoll(card, { who: true }); stageAfterSvg(card, el, look, prefs, null, null); }
  });
}
installOthers();
installerFlottants();

/**
 * Dés d'un jet posés dans une vue (écran Dés) : animation en CSS seulement (les dés tournent, le chiffre apparaît),
 * jouée une fois quand l'élément arrive (clé propre au jet : un nouveau rendu ne la relance pas).
 */
export function inlineDiceHtml(r, look, { key = 'dzi', still = false } = {}) {
  if (!r) return '';
  const { list, more } = facesOf(r, 10);
  if (!list.length) return '';
  const L = look?.color ? look : normalizeLook(look);
  return `<div class="dz-inline${still ? ' dz-still' : ''}" data-key="${esc(key)}-${esc(r.id || r.t || '')}" aria-hidden="true" style="${lookStyle(L)}">${list.map((f, i) => `<span class="dz-die${f.x ? ' dz-x' : ''}" style="--i:${i}">${dieSvg(f, L, { id: `${key}${String(r.id || 'l').replace(/[^\w-]/g, '')}${i}` })}</span>`).join('')}${more ? `<span class="dz-more">${th('dz.more', { n: more })}</span>` : ''}</div>`;
}

// ------------------------------------------------------------ calque de l'écran de table
const FIRST_LOAD_MS = 3000;
/**
 * Calque des cartes de l'écran de table (posé sur <body>, hors du rendu de la vue : un nouveau rendu ne coupe pas
 * une animation). push(items, serverNow) : jets reçus (les plus récents d'abord) ; les nouveaux s'animent, les autres
 * vont seulement à l'historique. configure(settings) : réglages du MJ (durée, taille). destroy() à la sortie.
 */
export function createTvLayer() {
  const root = document.createElement('div');
  root.className = 'tvd-layer';
  root.setAttribute('role', 'log');
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-label', t('dz.layer'));
  const grid = document.createElement('div');
  grid.className = 'tvd-grid';
  root.appendChild(grid);
  document.body.appendChild(root);
  let settings = { size: 'm', duration: 6, show: true };
  const queue = createRollQueue(settings);
  let timer = null;
  let first = true;

  const schedule = (nextAt) => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (nextAt) timer = setTimeout(sync, Math.max(30, nextAt - Date.now()));
  };
  function exit(el) {
    if (diceMotion() !== 'normal') { el.remove(); return; }
    el.classList.add('tvd-out');
    setTimeout(() => el.remove(), 320);
  }
  function render(visible) {
    const ids = visible.map((c) => c.roll.id);
    for (const el of [...grid.children]) if (!el.classList.contains('tvd-out') && !ids.includes(el.dataset.id)) exit(el);
    const live = () => [...grid.children].filter((el) => !el.classList.contains('tvd-out'));
    visible.forEach((c, i) => {
      let el = live().find((x) => x.dataset.id === c.roll.id);
      if (!el) {
        el = fromHtml(cardHtml(c.roll));
        const ref = live()[i] || null;
        grid.insertBefore(el, ref);
        tvAnimate(el, c.roll);
      } else if (live()[i] !== el) grid.insertBefore(el, live()[i] || null);
    });
    const L = layoutFor(visible.length, settings.size);
    grid.style.setProperty('--tvd-cols', String(L.cols));
    // historique « Derniers jets » à droite (grand écran) : les cartes se centrent à sa gauche, sans le recouvrir
    const hist = visible.length ? document.querySelector('.tvd-hist')?.getBoundingClientRect() : null;
    root.style.paddingRight = hist && hist.width && hist.left > window.innerWidth / 2 ? `${Math.round(window.innerWidth - hist.left + 16)}px` : '';
    root.classList.toggle('on', visible.length > 0);
    root.dataset.count = String(visible.length);
  }
  // 3.0 (VP4) : les dés du jet roulent en 3D sur la carte (même graine, même trajectoire que chez le lanceur), puis la
  // carte se pose ; sinon les dés SVG roulent comme avant. Critique : grand moment à la signature du joueur.
  function tvAnimate(el, roll) {
    const look = roll.look?.color ? roll.look : normalizeLook(roll.look);
    const after = () => stage(roll, { look, point: pointOf(el), prefs: {}, sr: false });
    if (!(d3Wanted({}, roll) && Number.isSafeInteger(roll.seed))) { animateCard(el, { ms: 1000 }).then(after); return; }
    el.classList.add('dz-await', 'dz-rolling');
    const slow = !!roll.crit && momentDe(roll, { prefs: {}, motion: diceMotion(), lastAt: lastMoment() }) === 'full';
    roll3d(jetOf(roll), roll, look, { rect: () => el.getBoundingClientRect(), slow }).then((pt) => {
      el.classList.remove('dz-await', 'dz-rolling');
      if (!pt) { animateCard(el, { ms: 1000 }).then(after); return; }
      el.dataset.motion = 'normal';
      el.classList.add('dz-landed', 'geste-joue');
      if (el.isConnected) stage(roll, { look, point: pt, prefs: {}, sr: false });
    });
  }
  function sync() {
    const res = queue.step(Date.now());
    render(res.visible);
    schedule(res.nextAt);
  }
  return {
    root,
    configure(s = {}) {
      settings = { ...settings, ...s };
      root.dataset.size = settings.size || 'm';
      queue.configure(settings);
      if (settings.show === false) { queue.clear(); render([]); schedule(null); }
    },
    push(items = [], serverNow = null) {
      const now = serverNow ? Date.parse(serverNow) : Date.now();
      // les plus anciens d'abord : l'ordre d'arrivée est celui des jets
      const list = [...items].reverse();
      if (first) {
        first = false;
        // premier chargement (écran allumé, page rechargée) : les jets déjà faits vont seulement à l'historique ; seul
        // un jet de ces toutes dernières secondes (lancé pendant le chargement) s'anime
        queue.markSeen(list.filter((r) => now - Date.parse(r.at) > FIRST_LOAD_MS).map((r) => r.id));
      }
      let added = false;
      for (const r of list) if (queue.push(r, { age: Math.max(0, now - Date.parse(r.at)) }) === 'queued') added = true;
      if (added) sync();
    },
    clear() { queue.clear(); render([]); schedule(null); },
    destroy() { schedule(null); root.remove(); },
  };
}

/** Historique des jets sur le côté de l'écran de table (HTML, rendu par la vue). */
export function tvHistoryHtml(items = [], { max = 6 } = {}) {
  if (!items.length) return '';
  const rows = items.slice(0, max).map((x) => {
    const who = keepQuotes(x.who?.character || x.who?.name || '');
    const nat = natureText(x.nature);
    const what = [nat, x.label && !sameText(x.label, nat) ? x.label : ''].filter(Boolean).join(' · ');
    return `<li class="tvd-h${x.crit ? ' crit' : ''}${x.fumble ? ' fumble' : ''}" data-key="dh-${esc(x.id)}" style="${lookStyle(x.look)}">`
      + `<span class="tvd-hdie">${dieSvg({ f: (x.faces?.find((f) => !f.x) || x.faces?.[0])?.f || 20, v: '' }, x.look, { id: `h${esc(x.id)}` })}</span>`
      + `<span class="tvd-hw"><span class="tvd-hn">${esc(who)}${x.who?.gm ? ` <span class="dz-gm">${th('dz.gm')}</span>` : ''}</span><small>${esc(what)}</small></span>`
      + `<span class="tvd-ht num">${esc(x.total ?? '—')}</span></li>`;
  }).join('');
  return `<aside class="tv-panel tvd-hist" data-key="tvd-hist" aria-labelledby="tvd-hist-h"><h2 id="tvd-hist-h">${th('dz.hist')}</h2><ol>${rows}</ol></aside>`;
}
