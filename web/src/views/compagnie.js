/* Hub de l'espace Compagnie (3.0, UX2) : #/c/<cid>/compagnie, la page d'accueil de l'espace en grille (views/_hub.js). */
import { hubRender, hubActions } from './_hub.js';

// écran chargé à la demande ; hub: true : page d'accueil de son espace, jamais un onglet (core/spaces.js)
export const lazy = { id: 'compagnie', title: 'fd.space.compagnie', icon: 'spBook', nav: false, hub: true, space: 'compagnie' };
export default {
  ...lazy,
  render: (ctx) => hubRender(ctx, 'compagnie'),
  actions: hubActions,
};
