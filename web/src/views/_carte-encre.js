/* 4.0 (chantier cartes-v4) : l'encre active des cartes, lue sur la page. L'apparence et le mode viennent de
   <html data-apparence="…" data-mode="jour|nuit"> (posés par le socle de la 4.0) ; sans eux : « topo », jour.
   Sélecteur provisoire (captures, essais, tant que les apparences n'ont pas de réglage) : paramètre d'adresse
   `?encre=carnet:nuit` (ou `carnet-nuit`, `carnet`), sinon `localStorage['grimoire.encre']` quand la page n'a pas
   d'apparence. Un changement d'apparence ou de mode redessine les cartes ouvertes (surCangementEncre). */
import { encreDe, lireEncre, ENCRE_DEFAUT } from '../../../shared/encres.js';

const lireAdresse = () => {
  try { return lireEncre(new URLSearchParams(globalThis.location?.search || '').get('encre')); } catch { return null; }
};
const lireMemoire = () => {
  try { return lireEncre(globalThis.localStorage?.getItem('grimoire.encre')); } catch { return null; }
};

/** { apparence, mode } en vigueur pour les cartes. */
export function choixEncre() {
  const html = globalThis.document?.documentElement;
  const url = lireAdresse();
  const app = html?.dataset?.apparence || null, mode = html?.dataset?.mode || null;
  const mem = app ? null : lireMemoire();
  const a = url?.apparence || app || mem?.apparence || ENCRE_DEFAUT.apparence;
  const md = url?.mode || mode || mem?.mode || ENCRE_DEFAUT.mode;
  return { apparence: a, mode: md === 'nuit' ? 'nuit' : 'jour' };
}
/** Encre en vigueur (objet de shared/encres.js). */
export function encreActive() {
  const c = choixEncre();
  return encreDe(c.apparence, c.mode);
}

let obs = null;
const abonnes = new Set();
/** Appelle fn quand l'apparence ou le mode de la page change (une seule observation pour toute la page). */
export function surChangementEncre(fn) {
  abonnes.add(fn);
  if (!obs && typeof MutationObserver !== 'undefined' && globalThis.document) {
    obs = new MutationObserver(() => { for (const f of [...abonnes]) { try { f(); } catch { /* une vue fermée */ } } });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-apparence', 'data-mode'] });
  }
  return () => abonnes.delete(fn);
}
