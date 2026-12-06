// 2.7 (chantier T2) : écrans et parcours chargés à la demande (squelette, message hors ligne ou après une mise à jour).
// Mêmes clés en français et en anglais.
const fr = {
  'app.lazy.loading': 'Chargement de l’écran…',
  'app.lazy.offlineTitle': 'Écran pas encore disponible hors ligne',
  'app.lazy.offline': 'Cet écran n’a pas encore été mis de côté sur cet appareil. Ouvre-le une fois avec du réseau : il restera disponible sans réseau ensuite.',
  'app.lazy.failTitle': 'Écran indisponible',
  'app.lazy.fail': 'Cet écran n’a pas pu être chargé. Une nouvelle version du Grimoire vient peut-être d’être installée : recharge la page.',
  'app.lazy.retry': 'Réessayer',
  'app.lazy.partOffline': 'Pas encore disponible hors ligne sur cet appareil : réessaie avec du réseau.',
  'app.lazy.partFail': 'Cette fonction n’a pas pu être chargée. Recharge la page (une nouvelle version vient peut-être d’être installée).',
};
const en = {
  'app.lazy.loading': 'Loading screen…',
  'app.lazy.offlineTitle': 'Screen not available offline yet',
  'app.lazy.offline': 'This screen has not been saved on this device yet. Open it once while online: it will then stay available without a network.',
  'app.lazy.failTitle': 'Screen unavailable',
  'app.lazy.fail': 'This screen could not be loaded. A new version of the Grimoire may just have been installed: reload the page.',
  'app.lazy.retry': 'Try again',
  'app.lazy.partOffline': 'Not available offline on this device yet: try again while online.',
  'app.lazy.partFail': 'This feature could not be loaded. Reload the page (a new version may just have been installed).',
};
export default { fr, en };
