/* Cartes souvenirs (3.2, lot 9, chantier souvenirs-saison, VP15) : point d'entrée, chargé à la demande
   (import('../core/souvenirs/index.js')) par un geste : bouton « Carte souvenir » d'un critique public (écran Dés), d'un
   niveau gagné (montée de niveau), d'une quête accomplie, des cartes de la rétrospective. La carte est dessinée dans le
   navigateur (rendu.js), montrée dans une feuille, puis téléchargée en PNG (ou partagée par le menu du système, là où il
   existe) SEULEMENT sur un toucher de la personne : rien ne part tout seul, rien n'est envoyé au serveur. */
import { t, th } from '../i18n.js';
import { esc } from '../util.js';
import { icon, P } from '../icons.js';
import { sheet, toast, announce } from '../dom.js';
import { currentTheme, themeInfo } from '../theme.js';
import { contenuSouvenir, souvenirPermis, nomFichier } from './logique.js';
import { dessinerSouvenir } from './rendu.js';

// icônes au trait (originales, 24 × 24) : télécharger, partager
Object.assign(P, {
  download: P.download || 'M12 4v11M7 10l5 5 5-5M5 20h14',
  ssShare: 'M12 15V4M8 8l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7',
});

/** Télécharge un Blob sous ce nom (lien temporaire cliqué dans le même geste). */
export function telecharger(blob, nom) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nom; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

/**
 * Ouvre la carte souvenir (aperçu, Télécharger, Partager) ; rend la feuille, ou null si ce souvenir n'est pas permis
 * (critique privé ou « au MJ », quête non publiée : QA5).
 * @param {string} kind 'crit' | 'level' | 'character' | 'quest' | 'season' | 'player'
 * @param {any} data champs de la liste fermée de logique.js contenuSouvenir
 */
export async function ouvrirSouvenir(kind, data = {}) {
  if (!souvenirPermis(kind, data)) { toast(t('ss.card.notAllowed'), { type: 'warn' }); return null; }
  const contenu = contenuSouvenir(kind, data, t);
  const id = currentTheme() || 'registre';
  const info = themeInfo(id);
  const nom = nomFichier(contenu, kind);
  const s = sheet({ title: `${icon('spark')} ${th('ss.card.title')}`, cls: 'ss-sheet', body: `<div class="ss-apercu" aria-busy="true"><span class="skel"></span></div>`,
    foot: `<button type="button" class="btn primary" data-ss-dl disabled>${icon('download')}<span>${th('ss.card.download')}</span></button>${typeof navigator !== 'undefined' && navigator.canShare ? `<button type="button" class="btn" data-ss-share disabled>${icon('ssShare')}<span>${th('ss.card.share')}</span></button>` : ''}<button type="button" class="btn ghost" data-close>${th('ui.close')}</button>` });
  let blob = null;
  try {
    blob = await dessinerSouvenir(contenu, { kind, famille: info.famille, sombre: !!info.dark, cle: data.key || '' });
  } catch (e) {
    s.setBody(`<p class="banner bad" role="alert">${th('ss.card.fail')}</p>`);
    return s;
  }
  const url = URL.createObjectURL(blob);
  const alt = [contenu.surtitre, contenu.titre, contenu.grand, contenu.sousGrand, ...(contenu.lignes || [])].filter(Boolean).join(' · ');
  s.setBody(`<figure class="ss-apercu" data-kind="${esc(kind)}"><img class="ss-img" src="${esc(url)}" alt="${esc(alt)}" width="1080" height="1350"><figcaption class="small muted">${th('ss.card.hint')}</figcaption></figure>`);
  const dl = s.el.querySelector('[data-ss-dl]');
  const share = s.el.querySelector('[data-ss-share]');
  if (dl) {
    dl.disabled = false;
    dl.addEventListener('click', () => { telecharger(blob, nom); toast(t('ss.card.done'), { type: 'ok' }); announce(t('ss.card.done')); });
  }
  if (share) {
    let file = null;
    try { file = new File([blob], nom, { type: 'image/png' }); } catch (e) { file = null; }
    if (file && navigator.canShare({ files: [file] })) {
      share.disabled = false;
      share.addEventListener('click', () => { navigator.share({ files: [file], title: contenu.titre || t('ss.card.title') }).catch(() => {}); });
    } else share.remove();
  }
  const fin = new MutationObserver(() => { if (!s.el.isConnected) { URL.revokeObjectURL(url); fin.disconnect(); } });
  fin.observe(document.body, { childList: true });
  return s;
}
