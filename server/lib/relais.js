// Bascule sans coupure (2.13, SV1) : « retrait » de la version remplacée pendant la fenêtre de retour.
// deploy/update.sh démarre la nouvelle version à côté de l'ancienne (service « relais »), bascule Caddy vers elle quand
// elle est en bonne santé, puis envoie SIGUSR2 au conteneur de l'ancienne : celle-ci ferme ses flux temps réel (les
// navigateurs se reconnectent aussitôt, par Caddy, à la nouvelle version) et suspend ses minuteries (rappels, courriels,
// alertes, ménage : jamais faits deux fois par deux processus), tout en continuant de répondre : la commande de retour
// (update.sh --retour) rebascule Caddy vers elle sans redémarrage et lui envoie SIGHUP, qui relance ses minuteries.
// La présence de ce fichier dans l'image dit à update.sh que la version sait se mettre en retrait (sinon : arrêt
// classique de l'ancienne version juste après la bascule, sans fenêtre de retour).

/**
 * Branche les signaux de retrait (SIGUSR2) et de reprise (SIGHUP) sur le processus.
 * @param {{ log: { info: (...a: any[]) => void, warn: (...a: any[]) => void }, fermerFlux: () => void,
 *   arreter: () => void, reprendre: () => void, processus?: { on: (sig: string, f: () => void) => any } }} o
 */
export function installerRetrait({ log, fermerFlux, arreter, reprendre, processus = process }) {
  let retire = false;
  const retrait = () => {
    if (retire) return;
    retire = true;
    log.info('Retrait (une nouvelle version a pris le relais) : flux temps réel fermés, minuteries suspendues ; le serveur répond toujours.');
    try { arreter(); } catch (e) { log.warn('retrait : minuteries', /** @type {any} */ (e)?.message); }
    try { fermerFlux(); } catch (e) { log.warn('retrait : flux', /** @type {any} */ (e)?.message); }
  };
  const reprise = () => {
    if (!retire) return;
    retire = false;
    log.info('Reprise (retour à cette version) : minuteries relancées.');
    try { reprendre(); } catch (e) { log.warn('reprise : minuteries', /** @type {any} */ (e)?.message); }
  };
  processus.on('SIGUSR2', retrait);
  processus.on('SIGHUP', reprise);
  return { retrait, reprise, retire: () => retire };
}
