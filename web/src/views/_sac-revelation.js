/* Révélation d'un objet identifié (3.1, lot 5, chantier fiche-sac-sorts, JO1 ; l'identification elle-même est JO11,
   chantier journal-fiche). Un objet que cet appareil a vu « non identifié » et qui ne l'est plus se dévoile une fois :
   - grand moment (3 à 4 s, se passe d'un toucher) : le parchemin de l'objet se déroule, son nom et sa rareté
     apparaissent dans un reflet ; il passe par le compteur commun des grands moments de l'appareil
     (localStorage['gdg.moment.at'], gateMoment : un au plus par minute ; « un simple éclat » s'il y en a eu un, ou si
     le joueur a réglé « Grands moments : un simple éclat ») ;
   - éclat : la case ou la ligne de l'objet brille un instant ;
   - « Animations : Aucune » : rien ne bouge, la phrase est dite au lecteur d'écran (et montrée dans un message). */
import { gateMoment } from '../../../shared/cinema.js';
import { userPrefs } from '../core/prefs.js';
import { motionLevel } from '../core/theme.js';
import { esc } from '../core/util.js';
import { t } from '../core/i18n.js';

const MOMENT_KEY = 'gdg.moment.at';
const dernier = () => { try { const v = Number(localStorage.getItem(MOMENT_KEY)); return v > 0 ? v : null; } catch (e) { return null; } };
const marquer = () => { try { localStorage.setItem(MOMENT_KEY, String(Date.now())); } catch (e) { /* stockage refusé */ } };

function dire(texte) {
  let lr = document.getElementById('fss-live');
  if (!lr) { lr = document.createElement('div'); lr.id = 'fss-live'; lr.className = 'sr'; lr.setAttribute('aria-live', 'polite'); document.body.appendChild(lr); }
  lr.textContent = '';
  setTimeout(() => { lr.textContent = texte; }, 30);
}

/**
 * Joue la révélation des objets `items` (déjà identifiés). nom(it) : nom à montrer ; rarete(it) : texte de rareté.
 * Rend 'big' | 'flash' | 'none' (ce qui a été joué).
 */
export function reveler(items, { nom, rarete, toast } = {}) {
  if (!items?.length || typeof document === 'undefined') return 'none';
  const it = items[0];
  const phrase = t('fss.sac.revealed', { name: nom(it) });
  dire(phrase);
  const motion = motionLevel();
  if (motion === 'none') { toast?.(phrase, { type: 'ok' }); return 'none'; }
  let reduce = motion === 'reduced';
  try { reduce = reduce || userPrefs().diceMoments === 'flash'; } catch (e) { /* préférences absentes */ }
  const sorte = gateMoment(dernier(), Date.now(), { reduce });
  const eclat = () => {
    for (const x of items) {
      const el = document.querySelector(`[data-key="gt-${CSS.escape(x.id)}"], [data-key="it-${CSS.escape(x.id)}"]`);
      el?.animate?.([{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: '0 0 0 4px var(--or), 0 0 18px 4px var(--or)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 900, easing: 'ease-out' });
    }
  };
  if (sorte === 'flash') { eclat(); return 'flash'; }
  marquer();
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
