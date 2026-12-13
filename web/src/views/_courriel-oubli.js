/* Courriels facultatifs (2.7, A6) : ce que lisent les écrans publics du socle (à part depuis la 4.0, poids-3) : lien
   « Mot de passe oublié ? » de l'écran de connexion, état des courriels du serveur (écran views/oubli.js). Le reste
   (réglages, administration) est dans views/_courriels.js, hors du socle. */
import { th } from '../core/i18n.js';
import { icon } from '../core/icons.js';

export const MAIL_STATUS = '/api/mail/status';

// ------------------------------------------------------------ écran de connexion
/** « Mot de passe oublié ? » sous le formulaire de connexion, si les courriels sont réglés. */
export function forgotLink(ctx) {
  const q = ctx.use(MAIL_STATUS, { ttl: 10 * 60 * 1000 });
  if (!q.data?.enabled) return '';
  return `<p class="center ml-forgot" data-key="ml-forgot"><a class="btn ghost onbg" href="#/oubli">${icon('key')}<span>${th('mail.forgot.link')}</span></a></p>`;
}

