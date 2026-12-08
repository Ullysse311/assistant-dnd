/* Route générique d'une entrée : #/c/<cid>/e/<id> affiche la même page que la base commune
   (#/c/<cid>/wiki/<id>), pour tous les types (note, quête, rumeur, session, butin…), selon les droits de lecture. */
import { renderWiki, wikiActions, wikiForms, wikiKeys, wikiCrumb } from './wiki.js';

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'e', title: 'nav.wiki', icon: 'book', nav: false };
export default {
  ...lazy,
  render: renderWiki,
  crumb: wikiCrumb,
  actions: wikiActions, forms: wikiForms, keys: wikiKeys,
};
