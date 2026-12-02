/* Route générique d'une entrée : #/c/<cid>/e/<id> affiche la même page que la base commune
   (#/c/<cid>/wiki/<id>), pour tous les types (note, quête, rumeur, session, butin…), selon les droits de lecture. */
import { renderWiki, wikiActions, wikiForms, wikiKeys } from './wiki.js';

export default {
  id: 'e', title: 'nav.wiki', icon: 'book', nav: false,
  render: renderWiki,
  actions: wikiActions, forms: wikiForms, keys: wikiKeys,
};
