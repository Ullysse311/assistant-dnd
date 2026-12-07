// Accès des routes de server/routes/presence.js (temps réel v2, 2.13 : présence et gestes en direct sur la carte).
// La présence : tout membre qui écrit (l'invité n'y figure pas : 403) ; un onglet sans flux ouvert est accepté (tabs: 0).
// Le geste en direct : le curseur est réservé au MJ (ou à l'auteur de la carte) ; un joueur ne glisse que son jeton.
export default {
  'POST /campaigns/:cid/presence': { attendu: 'ecrivain', corps: { tab: 'forge-onglet', screen: { view: 'session' } } },
  'POST /campaigns/:cid/entries/:id/board/live': { attendu: 'mj', params: { id: 'carte' }, corps: { cursor: { x: 10, y: 12 } } },
};
