/* Révélation d'un objet identifié (3.1, lot 5, chantier fiche-sac-sorts, JO1 ; l'identification elle-même est JO11,
   chantier journal-fiche). Un objet que cet appareil a vu « non identifié » et qui ne l'est plus se dévoile une fois :
   - grand moment (3 à 4 s, se passe d'un toucher) : le parchemin de l'objet se déroule, son nom et sa rareté
     apparaissent dans un reflet ; il passe par le compteur commun des grands moments de l'appareil
     (localStorage['gdg.moment.at'], gateMoment : un au plus par minute ; « un simple éclat » s'il y en a eu un, ou si
     le joueur a réglé « Grands moments : un simple éclat ») ;
   - éclat : la case ou la ligne de l'objet brille un instant ;
   - « Animations : Aucune » : rien ne bouge, la phrase est dite au lecteur d'écran (et montrée dans un message). */
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';
import { sorteMoment, dire } from './_fss-moment.js';

/**
 * Joue la révélation des objets `items` (déjà identifiés). nom(it) : nom à montrer ; rarete(it) : texte de rareté.
 * Rend 'big' | 'flash' | 'none' (ce qui a été joué).
 */
export function reveler(items, { nom, rarete, toast } = {}) {
  if (!items?.length || typeof document === 'undefined') return 'none';
  const it = items[0];
  const phrase = t('fss.sac.revealed', { name: nom(it) });
  dire(phrase);
  const sorte = sorteMoment();
  if (sorte === 'none') { toast?.(phrase, { type: 'ok' }); return 'none'; }
  const eclat = () => {
    for (const x of items) lueurRarete(document.querySelector(`[data-key="gt-${CSS.escape(x.id)}"], [data-key="it-${CSS.escape(x.id)}"]`), x.rarity);
  };
  if (sorte === 'flash') { eclat(); return 'flash'; }
  const layer = document.createElement('div');
  layer.className = 'fss-rev';
  layer.setAttribute('role', 'presentation');
  layer.innerHTML = `<div class="fss-rev-p"><span class="fss-rev-k">${esc(t('fss.sac.revealKicker'))}</span><b class="fss-rev-n">${esc(nom(it))}</b>${rarete(it) ? `<span class="fss-rev-r" data-rarity="${esc(it.rarity || '')}">${esc(rarete(it))}</span>` : ''}${items.length > 1 ? `<span class="fss-rev-more">${esc(t('fss.sac.revealMore', { n: items.length - 1 }))}</span>` : ''}</div>`;
  document.body.appendChild(layer);
  const fin = () => { if (!layer.isConnected) return; layer.classList.add('out'); setTimeout(() => layer.remove(), 380); eclat(); };
  layer.addEventListener('click', fin);
  const esc2 = (e) => { if (e.key === 'Escape') { fin(); document.removeEventListener('keydown', esc2); } };
  document.addEventListener('keydown', esc2);
  setTimeout(fin, 3600);
  return 'big';
}

/** Teinte de la lueur de chaque rareté (jetons du thème, comme le liseré du sac : mise-en-page-fiche.css). */
const TEINTE = {
  common: 'color-mix(in oklch, var(--ink) 45%, var(--surface))',
  uncommon: 'color-mix(in oklch, var(--ok) 85%, var(--ink))',
  rare: 'color-mix(in oklch, oklch(.55 .16 255) 85%, var(--ink))',
  'very-rare': 'color-mix(in oklch, oklch(.5 .18 305) 85%, var(--ink))',
  legendary: 'color-mix(in oklch, var(--or) 70%, oklch(.6 .17 55))',
  artifact: 'color-mix(in oklch, var(--bad) 80%, var(--ink))',
};
/**
 * Lueur d'un objet qui se révèle (3.2, VP27 : aussi le butin qui s'ouvre, views/_souvenirs-moments.js) : un halo de la
 * couleur de sa rareté (l'or si elle est inconnue), animation Web de 0,9 s (survit à un rendu). Rien si l'élément manque.
 * @param {Element|null} el @param {string} [rarity]
 */
export function lueurRarete(el, rarity) {
  const c = TEINTE[rarity] || 'var(--or)';
  el?.animate?.([{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: `0 0 0 4px ${c}, 0 0 18px 4px ${c}` }, { boxShadow: '0 0 0 0 transparent' }], { duration: 900, easing: 'ease-out' });
}
