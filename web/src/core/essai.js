/* Environnement d'essai (2.7, chantier A5). Le serveur lancé avec GRIMOIRE_ESSAI=1 marque la page d'accueil d'une balise
   <meta name="grimoire-essai" content="<date de la copie des données | 1>"> (server/lib/essai.js). Le client affiche
   alors en haut de chaque écran, connexion comprise, un bandeau « Environnement d'essai » (dans la langue de l'interface,
   redessiné quand elle change) et préfixe le titre de l'onglet : personne ne confond la copie avec le vrai Grimoire. */
import { t, fmtDate, onLang } from './i18n.js';
import { esc } from './util.js';

/** Contenu de la balise : date de la copie (ISO), « 1 » sans date, null hors essai. */
export function essaiInfo(doc = globalThis.document) {
  const v = doc?.querySelector?.('meta[name="grimoire-essai"]')?.getAttribute('content');
  return v ? String(v) : null;
}
const info = essaiInfo();
export const estEssai = () => info !== null;

/** Préfixe du titre de l'onglet (« Essai · »), vide hors essai. */
export const titrePrefixe = () => (info === null ? '' : `${t('essai.short')} · `);

/** Texte du bandeau (HTML échappé). */
export function bandeauHtml(contenu) {
  const d = contenu && contenu !== '1' && !Number.isNaN(Date.parse(contenu)) ? fmtDate(contenu, { dateStyle: 'long', timeStyle: 'short' }) : '';
  return `<strong>${esc(t('essai.title'))}</strong> <span>${esc(d ? t('essai.copyOf', { date: d }) : t('essai.copy'))} ${esc(t('essai.nothing'))}</span>`;
}

/** Pose le bandeau (une fois, après le premier affichage : dictionnaire chargé), redessiné quand la langue change. */
export function installEssai() {
  if (info === null || typeof document === 'undefined') return;
  document.documentElement.classList.add('essai');
  let el = document.getElementById('essai-bandeau');
  if (!el) {
    el = document.createElement('div');
    el.id = 'essai-bandeau';
    el.className = 'essai-bandeau';
    el.setAttribute('role', 'note');
    document.body.prepend(el);
  }
  const draw = () => { el.innerHTML = bandeauHtml(info); };
  draw();
  onLang(draw); // le titre de l'onglet suit tout seul (core/app.js le recalcule à chaque affichage)
}
