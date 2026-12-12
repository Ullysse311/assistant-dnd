// Socle 4.0 (chantier socle-v4) : Réglages → Apparence. Apparence de jour et de nuit (seulement les apparences actives
// du registre : les « à venir » ne sont jamais proposées), jour ou nuit (appareil, jour, nuit, à l'heure), couleur des
// actions (6 par apparence), matière 0 à 3, densité, contraste renforcé, repères décoratifs, et un aperçu vivant : le même
// extrait de fiche et de carte, de jour et de nuit, posé avec les attributs de l'apparence (les couleurs viennent des
// feuilles générées, rien n'est écrit en dur). La préférence vit dans prefs.look (nettoyée par le serveur).
import { registerGlobalActions } from '../core/actions.js';
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { prechargerApparences } from '../core/theme.js';
import { apparence, apparencesActives, accentsDe, lookDesPrefs, MODES, DENSITES } from '../../../shared/apparences.js';

const nomDe = (a, lang) => a.noms[lang === 'en' ? 'en' : 'fr'];
const parleDe = (a, lang) => a.parle[lang === 'en' ? 'en' : 'fr'];

/** Une rangée de choix exclusifs (segments) sur une clé de prefs.look. */
function segLook(ctx, k, options, value, labelKey) {
  return `<span class="seg" role="radiogroup" aria-label="${ctx.th(labelKey)}">${options.map(([v, l]) => `<label><input type="radio" name="look-${k}" value="${ctx.esc(String(v))}" data-a="look-set" data-k="${k}"${String(v) === String(value) ? ' checked' : ''}><span>${typeof l === 'string' ? ctx.th(l) : ctx.esc(l.t)}</span></label>`).join('')}</span>`;
}
const checkLook = (ctx, k, on, label, hint) => `<label class="check"><input type="checkbox" data-a="look-set" data-k="${k}"${on ? ' checked' : ''}><span>${ctx.th(label)}<small>${typeof hint === 'string' ? ctx.th(hint) : ctx.esc(hint.t)}</small></span></label>`;

/** Cartes de choix d'une apparence (jour ou nuit). */
function choixApparence(ctx, k, value) {
  return `<div class="ap-choix" role="radiogroup" aria-label="${ctx.th('socle.ap.' + k)}">${apparencesActives().map((a) => `<label class="ap-carte-choix" data-key="ap-${k}-${ctx.esc(a.id)}">
      <input type="radio" name="look-${k}" value="${ctx.esc(a.id)}" data-a="look-set" data-k="${k}"${a.id === value ? ' checked' : ''}>
      <span class="ap-vignette" data-apparence="${ctx.esc(a.id)}" data-mode="${k}" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="ap-carte-t"><b>${ctx.esc(nomDe(a, ctx.lang))}</b><small>${ctx.esc(parleDe(a, ctx.lang))}</small></span></label>`).join('')}</div>`;
}

/** Pastilles de la couleur des actions : chaque pastille porte les attributs de l'apparence, la couleur vient des jetons. */
function choixAccent(ctx, look, mode) {
  return `<div class="ap-accents" role="radiogroup" aria-label="${ctx.th('socle.ap.accent')}">${accentsDe(look.jour).map((x) => `<label class="ap-accent" data-key="ac-${ctx.esc(x.id)}">
      <input type="radio" name="look-accent" value="${ctx.esc(x.id)}" data-a="look-set" data-k="accent"${x.id === look.accent ? ' checked' : ''}>
      <span class="ap-pastille" data-apparence="${ctx.esc(look.jour)}" data-mode="${mode}" data-accent="${ctx.esc(x.id)}" aria-hidden="true"></span>
      <span>${ctx.esc(x.noms[ctx.lang === 'en' ? 'en' : 'fr'])}</span></label>`).join('')}</div>`;
}

/** Aperçu : un extrait de fiche et de carte, posé dans une apparence et un mode. */
function apercu(ctx, look, mode) {
  const { th, icon } = ctx;
  const id = mode === 'nuit' ? look.nuit : look.jour;
  return `<figure class="ap-apercu" data-apparence="${ctx.esc(id)}" data-mode="${mode}" data-accent="${ctx.esc(look.accent)}" data-matiere="${look.matiere}" data-densite="${look.densite}" data-contraste="${look.contraste}"${look.ecritures ? '' : ' data-ecritures="sobres"'}>
    <figcaption>${th('socle.ap.apercu.' + mode)}</figcaption>
    <div class="ap-fiche card heros">
      <div class="ap-tete"><b class="ap-nom">${th('socle.ap.ex.nom')}</b><span class="ap-classe">${th('socle.ap.ex.classe')}</span></div>
      <div class="ap-pv"><span class="ap-pv-n">27</span><span class="ap-pv-m">/ 34 ${th('socle.ap.ex.pv')}</span></div>
      <div class="ap-barre" aria-hidden="true"><i></i></div>
      <div class="ap-cars"><span><small>FOR</small><b>+1</b></span><span><small>DEX</small><b>+4</b></span><span><small>SAG</small><b>+2</b></span></div>
      <div class="ap-actes"><span class="btn primary sm">${icon('sword')}<span>${th('socle.ap.ex.attaque')}</span></span><span class="btn sm">${th('socle.ap.ex.sort')}</span><span class="pill ok">${th('socle.ap.ex.etat')}</span></div>
    </div>
    <div class="ap-carte" role="img" aria-label="${th('socle.ap.ex.carte')}"><span class="ap-piste"></span><span class="ap-jeton"></span></div>
  </figure>`;
}

/** Bloc « Apparence » des réglages (rendu par views/settings.js). */
export function apparenceBloc(ctx, sub) {
  const look = lookDesPrefs(ctx.prefs || {});
  prechargerApparences();
  const modeVu = document.documentElement.dataset.mode === 'nuit' ? 'nuit' : 'jour';
  // 4.0 (apparences-b) : crans de matière et aides propres à l'apparence de jour (comme les couleurs des actions), s'il y en a
  const reg = apparence(look.jour)?.reglages || {}, L = ctx.lang === 'en' ? 'en' : 'fr';
  return `${sub(th0(ctx, 'socle.ap.apercu'), `<p class="hint">${ctx.th('socle.ap.apercuHint')}</p><div class="ap-apercus" data-key="ap-apercus">${apercu(ctx, look, 'jour')}${apercu(ctx, look, 'nuit')}</div>`, 'a-apercu')}
    ${sub(th0(ctx, 'socle.ap.mode'), `${segLook(ctx, 'mode', MODES.map((m) => [m, 'socle.ap.mode.' + m]), look.mode, 'socle.ap.mode')}${look.mode === 'horaire' ? `<p class="hint">${ctx.th('socle.ap.modeHint', { debut: look.heures[0], fin: look.heures[1] })}</p>` : ''}`, 'a-mode')}
    ${sub(th0(ctx, 'socle.ap.jour'), choixApparence(ctx, 'jour', look.jour), 'a-jour')}
    ${sub(th0(ctx, 'socle.ap.nuit'), choixApparence(ctx, 'nuit', look.nuit), 'a-nuit')}
    ${sub(th0(ctx, 'socle.ap.accent'), `${choixAccent(ctx, look, modeVu)}<p class="hint">${reg.aideAccent ? ctx.esc(reg.aideAccent[L]) : ctx.th('socle.ap.accentHint')}</p>`, 'a-accent')}
    ${sub(th0(ctx, 'socle.ap.matiere'), `${segLook(ctx, 'matiere', [0, 1, 2, 3].map((n) => [n, reg.matiere ? { t: reg.matiere[L][n] } : 'socle.ap.matiere.' + n]), look.matiere, 'socle.ap.matiere')}<p class="hint">${reg.aideMatiere ? ctx.esc(reg.aideMatiere[L]) : ctx.th('socle.ap.matiereHint')}</p>`, 'a-matiere')}
    ${sub(th0(ctx, 'socle.ap.densite'), segLook(ctx, 'densite', DENSITES.map((d) => [d, 'socle.ap.densite.' + d]), look.densite, 'socle.ap.densite'), 'a-density')}
    ${sub(th0(ctx, 'socle.ap.contraste'), checkLook(ctx, 'contraste', look.contraste === 'fort', 'socle.ap.contraste', 'socle.ap.contrasteHint'), 'a-contraste')}
    ${sub(th0(ctx, 'socle.ap.ecritures'), checkLook(ctx, 'ecritures', look.ecritures, 'socle.ap.ecritures', reg.aideEcritures ? { t: reg.aideEcritures[L] } : 'socle.ap.ecrituresHint'), 'a-ecritures')}`;
}
const th0 = (ctx, k) => ctx.th(k);

/** Valeur d'un contrôle du bloc pour la clé de prefs.look. */
function valeur(el) {
  const k = el.dataset.k;
  if (k === 'contraste') return el.checked ? 'fort' : 'normal';
  if (k === 'ecritures') return !!el.checked;
  if (k === 'matiere') return Number(el.value);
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
