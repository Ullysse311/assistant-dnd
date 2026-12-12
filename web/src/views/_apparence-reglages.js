// Socle 4.0 (chantier socle-v4) : Réglages → Apparence. Apparence de jour et de nuit (seulement les apparences actives
// du registre : les « à venir » ne sont jamais proposées), jour ou nuit (appareil, jour, nuit, à l'heure), couleur des
// actions (6 par apparence), densité, contraste renforcé, et un aperçu vivant : le même extrait de fiche et de carte, de
// jour et de nuit, posé avec les attributs de l'apparence (les couleurs viennent des feuilles générées, rien n'est écrit
// en dur). La préférence vit dans prefs.look (nettoyée par le serveur). 4.0 premium (premium-socle) : la matière et les
// repères décoratifs ne sont plus proposés (plus de costume) ; leurs valeurs enregistrées restent lues, puis ignorées.
// 4.0 premium (premium-ecrans, prototype « Réglages ») : chaque apparence se choisit sur une vraie carte, dessinée par le
// moteur des cartes (mapSvg) à l'encre de l'apparence, de jour ou de nuit ; l'aperçu vivant pose l'extrait de fiche en
// verre sur cette carte (noms de lieux dans la serif de l'apparence) ; jour ou nuit, couleur, densité et contraste en
// rangées (libellé et aide à gauche, réglage à droite). Les dix vignettes sont des images (SVG autonome en Blob, sans
// noms de lieux : illisibles à cette taille, et une image n'a pas les polices de la page), dessinées une à une juste
// après l'affichage puis gardées ; les deux cartes de l'aperçu sont en SVG dans la page. Styles :
// styles/apparence-reglages.css.
import { app } from '../core/app.js';
import { registerGlobalActions } from '../core/actions.js';
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { prechargerApparences } from '../core/theme.js';
import { apparencesActives, accentsDe, lookDesPrefs, MODES, DENSITES } from '../../../shared/apparences.js';
import { decodeMap } from '../../../shared/mapdata.js';
import { encreDe } from '../../../shared/encres.js';
import { ABILITIES } from '../../../shared/i18n-terms.js';
import { moteurCarte } from './_carte-moteur-pont.js'; // 4.0 (poids-2) : moteur de dessin chargé à la demande

const nomDe = (a, lang) => a.noms[lang === 'en' ? 'en' : 'fr'];
const parleDe = (a, lang) => a.parle[lang === 'en' ? 'en' : 'fr'];

/** Carte de l'aperçu : une petite région générée (mapgen, graine « brumes », 12 × 7), gardée telle quelle pour ne pas
 *  charger le générateur ; noms de lieux inventés, ni français ni anglais et sans accent (l'aperçu est le même dans les deux langues), posés à gauche, là où
 *  la fiche de l'aperçu ne les couvre pas. */
const CARTE_APERCU = {
  grid: { kind: 'hex', cols: 12, rows: 7, cell: 24, ox: 0, oy: 0, orient: 'flat',
    cells: 'mp3f2p9hf3sp3fp2h2f3sw4p2h2fh2fw4ph3m3hpw2sm2h2m4pw2sm4h2mhp3f', feat: 'a3bab3da4b2aba7ba11da47' },
  fog: { on: false },
  labels: [
    { id: 'l1', x: 24, y: 145.5, text: 'Escarac', size: 1, k: 'v' },
    { id: 'l2', x: 122, y: 80, text: 'Morvane', size: 2, k: 'f' },
    { id: 'l3', x: 348, y: 166.3, text: 'Ondevere', size: 2, k: 'w' },
    { id: 'l4', x: 84, y: 236, text: 'Belacorne', size: 2, k: 'm' },
  ],
  symbols: [{ id: 's1', i: 80, s: 'castle' }],
  width: 444, height: 312,
};
/** @type {any} */
let modele = null;
/** Modèle décodé (une fois) ; sansNoms : copie sans étiquettes, pour les vignettes. */
function carte(sansNoms = false) {
  if (!modele) { modele = decodeMap(CARTE_APERCU); modele.fogOn = false; }
  return sansNoms ? { ...modele, labels: [] } : modele;
}
/** Le dessin couvre son cadre (comme object-fit: cover), au lieu d'être étiré. */
const couvrir = (svg) => svg.replace('preserveAspectRatio="none"', 'preserveAspectRatio="xMidYMid slice"');

const prets = new Map(); // clé → URL d'image (vignette) ou SVG (aperçu) ; '' si le dessin a échoué
/** @type {{ cle: string, faire: (M: any) => string }[]} */
const file = []; // dessins à faire
let tache = 0;
/** Dessine la file un dessin par tour (la page reste fluide), puis redessine les réglages une fois. 4.0 (poids-2) : le
 *  moteur de dessin arrive à la demande ; à son arrivée, l'écran se redessine et la file reprend. */
function suite() {
  tache = 0;
  const M = moteurCarte();
  if (!M) return;
  const j = file.shift();
  if (!j) { app.render(); return; }
  let v = '';
  try { v = j.faire(M); } catch (e) { console.error(e); v = ''; }
  prets.set(j.cle, v);
  tache = setTimeout(suite, 0);
}
/** Valeur prête, ou null (le dessin est mis en file). */
function pret(cle, faire) {
  if (prets.has(cle)) return prets.get(cle);
  if (!file.some((j) => j.cle === cle)) file.push({ cle, faire });
  if (!tache) tache = setTimeout(suite, 0);
  return null;
}

/** Vignette d'une apparence dans un mode : image (URL de Blob) du SVG autonome, à l'encre de l'apparence. */
function vignetteUrl(id, mode) {
  return pret(`v|${id}|${mode}`, (M) => {
    if (typeof Blob === 'undefined' || typeof XMLSerializer === 'undefined' || !URL.createObjectURL) return '';
    const svg = couvrir(M.mapSvg(carte(true), { key: `apv-${id}-${mode}`, view: 'player', showGm: false, encre: encreDe(id, mode), echelle: false, cadre: false, style: M.SVG_RULES }));
    // relu par l'analyseur HTML puis réécrit en XML : une image SVG doit être du XML bien formé (espace de noms, attributs
    // uniques : le HTML tolère un attribut en double, une image non)
    const t = document.createElement('template');
    t.innerHTML = svg;
    const el = t.content.firstElementChild;
    return el ? URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(el)], { type: 'image/svg+xml' })) : '';
  });
}
/** Carte de l'aperçu vivant (SVG dans la page : les noms de lieux prennent la serif de l'apparence). */
function carteApercu(ctx, id, mode) {
  return pret(`a|${id}|${mode}|${ctx.lang}`, (M) => couvrir(M.mapSvg(carte(), { key: `apa-${mode}`, view: 'player', showGm: false, encre: encreDe(id, mode), lang: ctx.lang, t: ctx.t, echelle: false, cadre: false, cls: 'ap-carte-svg' })));
}

const ICONE_MODE = { jour: 'sun', nuit: 'night', horaire: 'clock' };
/** Une rangée de choix exclusifs (segments) sur une clé de prefs.look. */
function segLook(ctx, k, options, value, labelKey) {
  return `<span class="seg" role="radiogroup" aria-label="${ctx.th(labelKey)}">${options.map(([v, l]) => `<label><input type="radio" name="look-${k}" value="${ctx.esc(String(v))}" data-a="look-set" data-k="${k}"${String(v) === String(value) ? ' checked' : ''}><span>${k === 'mode' && ICONE_MODE[v] ? ctx.icon(ICONE_MODE[v]) : ''}${typeof l === 'string' ? ctx.th(l) : ctx.esc(l.t)}</span></label>`).join('')}</span>`;
}

/** Une rangée de réglage (prototype : libellé et aide à gauche, réglage à droite ; empilés au téléphone). */
const ligne = (ctx, key, titre, aide, reglage) => `<div class="sec ap-ligne" data-key="${key}"><div class="ap-ligne-t"><h3 id="ap-h-${key}">${ctx.th(titre)}</h3>${aide ? `<p class="hint" id="ap-d-${key}">${aide}</p>` : ''}</div><div class="ap-ligne-r">${reglage}</div></div>`;

/** Cartes de choix d'une apparence (jour ou nuit) : la carte de l'apparence, son nom dans sa serif, ce qu'elle évoque. */
function choixApparence(ctx, k, value) {
  return `<div class="ap-choix" role="radiogroup" aria-label="${ctx.th('socle.ap.' + k)}">${apparencesActives().map((a) => {
    const src = vignetteUrl(a.id, k);
    return `<label class="ap-carte-choix" data-key="ap-${k}-${ctx.esc(a.id)}">
      <input type="radio" name="look-${k}" value="${ctx.esc(a.id)}" data-a="look-set" data-k="${k}"${a.id === value ? ' checked' : ''}>
      <span class="ap-vignette" data-apparence="${ctx.esc(a.id)}" data-mode="${k}" aria-hidden="true">${src ? `<img class="ap-vignette-carte" src="${ctx.esc(src)}" alt="" decoding="async">` : ''}<span class="ap-palette"><i></i><i></i><i></i></span></span>
      <span class="ap-coche" aria-hidden="true">${ctx.icon('check')}</span>
      <span class="ap-carte-t"><b style="--ap-serif:'${ctx.esc(a.serif)}', Georgia, serif">${ctx.esc(nomDe(a, ctx.lang))}</b><small>${ctx.esc(parleDe(a, ctx.lang))}</small></span></label>`;
  }).join('')}</div>`;
}

/** Pastilles de la couleur des actions : chaque pastille porte les attributs de l'apparence, la couleur vient des jetons.
 *  Le nom de chaque teinte est le nom de son choix (lu par les lecteurs d'écran, en bulle au survol) ; celui de la teinte
 *  choisie s'écrit à côté. */
function choixAccent(ctx, look, mode) {
  const accents = accentsDe(look.jour);
  const nom = (x) => x.noms[ctx.lang === 'en' ? 'en' : 'fr'];
  const choisi = accents.find((x) => x.id === look.accent) || accents[0];
  return `<div class="ap-accents-l"><div class="ap-accents" role="radiogroup" aria-label="${ctx.th('socle.ap.accent')}">${accents.map((x) => `<label class="ap-accent" data-key="ac-${ctx.esc(x.id)}" title="${ctx.esc(nom(x))}">
      <input type="radio" name="look-accent" value="${ctx.esc(x.id)}" data-a="look-set" data-k="accent"${x.id === look.accent ? ' checked' : ''}>
      <span class="ap-pastille" data-apparence="${ctx.esc(look.jour)}" data-mode="${mode}" data-accent="${ctx.esc(x.id)}" aria-hidden="true"></span>
      <span class="sr">${ctx.esc(nom(x))}</span></label>`).join('')}</div>${choisi ? `<span class="ap-accent-nom" aria-hidden="true">${ctx.esc(nom(choisi))}</span>` : ''}</div>`;
}

// trois caractéristiques de l'extrait, abrégées dans la langue de l'écran (FOR/SAG en français, STR/WIS en anglais)
const CARS_APERCU = [['str', '+1'], ['dex', '+4'], ['wis', '+2']];
const abrev = (k, lang) => ABILITIES.find((a) => a.id === k)?.abbr[lang === 'en' ? 'en' : 'fr'] || k;

/** Aperçu : un extrait de fiche en verre sur la carte, posé dans une apparence et un mode. */
function apercu(ctx, look, mode) {
  const { th, icon } = ctx;
  const id = mode === 'nuit' ? look.nuit : look.jour;
  const svg = carteApercu(ctx, id, mode);
  return `<figure class="ap-apercu" data-apparence="${ctx.esc(id)}" data-mode="${mode}" data-accent="${ctx.esc(look.accent)}" data-matiere="0" data-densite="${look.densite}" data-contraste="${look.contraste}" data-ecritures="sobres">
    <div class="ap-carte" role="img" aria-label="${th('socle.ap.ex.carte')}">${svg || ''}</div>
    <figcaption>${icon(mode === 'nuit' ? 'night' : 'sun')}<span>${th('socle.ap.apercu.' + mode)}</span></figcaption>
    <div class="ap-fiche card heros">
      <div class="ap-tete"><b class="ap-nom">${th('socle.ap.ex.nom')}</b><span class="ap-classe">${th('socle.ap.ex.classe')}</span></div>
      <div class="ap-pv"><span class="ap-pv-n">27</span><span class="ap-pv-m">/ 34 ${th('socle.ap.ex.pv')}</span></div>
      <div class="ap-barre" aria-hidden="true"><i></i></div>
      <div class="ap-cars">${CARS_APERCU.map(([k, v]) => `<span><small>${ctx.esc(abrev(k, ctx.lang))}</small><b>${v}</b></span>`).join('')}</div>
      <div class="ap-actes"><span class="btn primary sm">${icon('sword')}<span>${th('socle.ap.ex.attaque')}</span></span><span class="btn sm">${th('socle.ap.ex.sort')}</span><span class="pill ok">${th('socle.ap.ex.etat')}</span></div>
    </div>
  </figure>`;
}

/** Bloc « Apparence » des réglages (rendu par views/settings.js). */
export function apparenceBloc(ctx, sub) {
  const look = lookDesPrefs(ctx.prefs || {});
  prechargerApparences();
  const modeVu = document.documentElement.dataset.mode === 'nuit' ? 'nuit' : 'jour';
  const modeAide = `${ctx.th('pe.ap.modeHint')}${look.mode === 'horaire' ? ` ${ctx.th('socle.ap.modeHint', { debut: look.heures[0], fin: look.heures[1] })}` : ''}`;
  const contraste = `<label class="check ap-switch"><input type="checkbox" role="switch" data-a="look-set" data-k="contraste" aria-labelledby="ap-h-a-contraste" aria-describedby="ap-d-a-contraste"${look.contraste === 'fort' ? ' checked' : ''}><span class="ap-switch-piste" aria-hidden="true"></span></label>`;
  return `<p class="ap-intro">${ctx.th('pe.ap.intro')}</p>
    ${sub(th0(ctx, 'socle.ap.apercu'), `<p class="hint">${ctx.th('socle.ap.apercuHint')}</p><div class="ap-apercus" data-key="ap-apercus">${apercu(ctx, look, 'jour')}${apercu(ctx, look, 'nuit')}</div>`, 'a-apercu')}
    ${ligne(ctx, 'a-mode', 'socle.ap.mode', modeAide, segLook(ctx, 'mode', MODES.map((m) => [m, 'socle.ap.mode.' + m]), look.mode, 'socle.ap.mode'))}
    ${sub(th0(ctx, 'socle.ap.jour'), choixApparence(ctx, 'jour', look.jour), 'a-jour')}
    ${sub(th0(ctx, 'socle.ap.nuit'), choixApparence(ctx, 'nuit', look.nuit), 'a-nuit')}
    ${ligne(ctx, 'a-accent', 'socle.ap.accent', ctx.th('socle.ap.accentHint'), choixAccent(ctx, look, modeVu))}
    ${ligne(ctx, 'a-density', 'socle.ap.densite', ctx.th('pe.ap.densiteHint'), segLook(ctx, 'densite', DENSITES.map((d) => [d, 'socle.ap.densite.' + d]), look.densite, 'socle.ap.densite'))}
    ${ligne(ctx, 'a-contraste', 'socle.ap.contraste', ctx.th('socle.ap.contrasteHint'), contraste)}`;
}
const th0 = (ctx, k) => ctx.th(k);

/** Valeur d'un contrôle du bloc pour la clé de prefs.look. */
function valeur(el) {
  const k = el.dataset.k;
  if (k === 'contraste') return el.checked ? 'fort' : 'normal';
  return el.value;
}

registerGlobalActions({
  /** Un choix d'apparence : écrit prefs.look entier (forme nettoyée) ; la densité garde l'ancien réglage en phase. */
  'look-set': (el) => {
    const p = userPrefs();
    const look = { ...lookDesPrefs(p), [el.dataset.k]: valeur(el) };
    const patch = { look };
    if (el.dataset.k === 'densite') patch.density = look.densite === 'compacte' ? 'compact' : 'comfy';
    setUserPrefs(patch);
  },
});
