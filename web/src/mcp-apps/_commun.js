/* 3.1 (lot 7, IA1) : socle commun des vues MCP Apps : textes FR/EN (préfixe mar.*), échappement, thème du membre,
   dessin de la vue à chaque résultat d'outil. Tout texte venu du serveur passe par esc() : le texte des membres est une
   donnée, affichée, jamais interprétée. */
import D from '../i18n/parts/mcp-apps-ressources.js';
import PL from '../i18n/parts/sondage.js';
import { esc } from '../core/util.js';
import { isTheme, AUTO } from '../core/theme.js';
import { pont } from './_hote.js';

export { esc };
/** Nom de l'appli (nom propre, le même dans les deux langues), au pied de chaque vue. */
const MARQUE = 'Grimoire de la Guilde';
let lang = 'fr';
export const langue = () => lang;
/** Change la langue des textes (tests). @param {'fr'|'en'} l */
export const choisirLangue = (l) => { lang = l === 'en' ? 'en' : 'fr'; };

/** Texte d'interface (clés mar.* et, pour le résumé d'un sondage, pl.*), {variables} remplacées ; pluriels { one, other }. */
export function t(k, v = {}) {
  let s = D[lang]?.[k] ?? PL[lang]?.[k] ?? D.fr[k] ?? PL.fr[k] ?? k;
  if (s && typeof s === 'object') s = new Intl.PluralRules(lang).select(Number(v.n) || 0) === 'one' ? s.one : s.other;
  return String(s).replace(/\{(\w+)\}/g, (m, n) => (v[n] ?? m));
}
export const th = (k, v) => esc(t(k, v));
/** Bonus signé (« +3 », « −1 ») ; tiret si inconnu. */
export const sgn = (n) => (n == null || !Number.isFinite(Number(n)) ? '—' : `${Number(n) >= 0 ? '+' : '−'}${Math.abs(Number(n))}`);
/** Nombre à la française ou à l'anglaise. */
export const nb = (n) => (n == null ? '—' : new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'fr-FR').format(Number(n)));

/**
 * Thème affiché : celui choisi par le membre dans l'appli ; « auto » suit le thème clair ou sombre de l'hôte.
 * @param {string|undefined} pref @param {string|undefined} hote 'light' | 'dark'
 */
export function themeDe(pref, hote) {
  if (pref && pref !== 'auto' && isTheme(pref)) return pref;
  if (hote === 'dark') return AUTO.dark;
  if (hote === 'light') return AUTO.light;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? AUTO.dark : AUTO.light;
}

/**
 * Langue de la vue : celle du compte (donnée par le serveur avec le résultat), sinon celle de l'hôte.
 * @param {any} meta @param {any} contexte
 */
export const langueDe = (meta, contexte) => (meta?.lang === 'en' || meta?.lang === 'fr' ? meta.lang : String(contexte?.locale || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr');

/**
 * Démarre une vue : dialogue avec l'hôte, puis rendre() à chaque résultat d'outil.
 * @param {{ nom: string, rendre: (v: { meta: any, donnees: any, resultat: any, args: any, h: any, redessiner: () => void }) => string, apres?: (racine: any, v: any) => void }} o
 */
export function demarrerVue({ nom, rendre, apres }) {
  /** @type {{ args: any, resultat: any, contexte: any, annule: boolean, h: any, redessiner: () => void }} */
  const etat = { args: null, resultat: null, contexte: {}, annule: false, h: null, redessiner: () => {} };
  const racine = document.getElementById('vue');
  const redessiner = () => {
    const meta = etat.resultat?._meta?.['grimoire/vue'] || null;
    choisirLangue(langueDe(meta, etat.contexte));
    document.documentElement.lang = lang;
    document.documentElement.className = `theme-${themeDe(meta?.theme, etat.contexte?.theme)} mcp-app`;
    const v = { meta, donnees: meta?.donnees ?? null, resultat: etat.resultat, args: etat.args || {}, h: etat.h, redessiner };
    let html;
    if (etat.annule) html = `<p class="mv-note">${th('mar.annule')}</p>`;
    else if (!etat.resultat) html = `<p class="mv-note mv-attente">${th('mar.attente')}</p>`;
    else if (etat.resultat.isError) html = `<p class="mv-note">${th('mar.erreur')}</p>`;
    else html = rendre(v) || `<p class="mv-note">${th('mar.vide')}</p>`;
    racine.innerHTML = `${html}<p class="mv-pied">${esc(MARQUE)}</p>`;
    apres?.(racine, v);
    etat.h?.taille();
  };
  etat.redessiner = redessiner;
  etat.h = pont({
    win: window, nom: `grimoire-${nom}`,
    surEntree: (a) => { etat.args = a; },
    surResultat: (r) => { etat.resultat = r; etat.annule = false; redessiner(); },
    surContexte: (c) => { etat.contexte = c || {}; redessiner(); },
    surAnnulation: () => { etat.annule = true; redessiner(); },
  });
  // un lien dans la vue ne navigue jamais dans le cadre (pas de réseau) : il est ignoré
  racine.addEventListener('click', (ev) => { const a = /** @type {any} */ (ev.target)?.closest?.('a[href]'); if (a) ev.preventDefault(); });
  redessiner();
  etat.h.demarrer().then((c) => { etat.contexte = c || {}; redessiner(); }).catch(() => {});
  return etat;
}
