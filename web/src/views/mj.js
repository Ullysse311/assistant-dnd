/* Hub de l'espace MJ (3.0, UX2) : #/c/<cid>/mj, la page d'accueil de l'espace en grille (views/_hub.js), MJ seulement. */
import { hubRender, hubActions } from './_hub.js';

// écran chargé à la demande ; hub: true : page d'accueil de son espace, jamais un onglet (core/spaces.js)
export const lazy = { id: 'mj', title: 'fd.space.mj', icon: 'spScreen', nav: false, hub: true, space: 'mj', roles: ['gm'] };
export default {
  ...lazy,
  render: (ctx) => hubRender(ctx, 'mj'),
  actions: hubActions,
};
