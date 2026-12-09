// 3.2 (UX13, socle sous 600 Ko) : QR code chargé à la demande. Le dessin (shared/qr.js, 5 Ko) ne sert qu'à activer
// l'appli d'authentification ou à inviter depuis l'écran de table : il ne fait plus partie du socle. Passer par ce
// module de core/ (import dynamique) garde le chargement sans le noyau de campagne, comme l'écran obligatoire de la
// double authentification qui l'utilise.
export { qrSvg } from '../../../shared/qr.js';
