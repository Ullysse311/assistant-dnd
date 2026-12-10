/* Textes officiels du SRD français côté client (4.0, chantier srd-francais ; shared/srd-fr.js).
   - loadData(url) : lit un fichier de web/data ; pour un joueur en français, lit aussi sa version française
     (web/data/fr/<fichier>, SRD 5.2.1 seulement) et joint à chaque fiche ses textes officiels (`vf`). Un joueur en anglais
     ne charge jamais les fichiers français. Les fiches anglaises restent la référence du moteur (portées, attaques…).
   - Changement de langue : les fichiers de règles déjà lus sont relus (textes français joints ou non).
   - Affichage : texte(lang, fiche, champ) et langue(lang, fiche, champ) de shared/srd-fr.js. */
import { getLang, onLang } from './i18n.js';
import { store } from './store.js';
import { frUrlOf, joinVf } from '../../../shared/srd-fr.js';

export { texte, langue, vfOf, nomFr, sousListe, SRD52_ATTRIBUTION_FR } from '../../../shared/srd-fr.js';

const getJson = async (url) => {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

/** Fichier de données (JSON) ; en français, avec les textes officiels du SRD français joints (fiche.vf). */
export async function loadData(url) {
  const fu = getLang() === 'en' ? null : frUrlOf(url);
  if (!fu) return getJson(url);
  // la version française manque (hors ligne, ancien serveur) : la fiche anglaise s'affiche comme avant
  const [data, fr] = await Promise.all([getJson(url), getJson(fu).catch(() => null)]);
  return joinVf(data, fr);
}

/** Clés du magasin qui portent des fiches de règles du SRD 5.2.1 (relues quand la langue change). */
export const isRulesKey = (k) => /^data:\/data\/srd-|^\/data\/srd-|\/homebrew\/monsters\?src=\/data\/srd-|\/(api\/srd|reference)\//.test(String(k));
onLang(() => store.invalidateWhere(isRulesKey));
