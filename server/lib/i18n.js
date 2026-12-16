// Langue des messages du serveur : français par défaut, anglais natif pour les utilisateurs `lang: 'en'`.
// Les services écrivent en français ; la traduction se fait à la sortie (erreurs, notifications, exports).

import { offMessageEn } from '../../shared/modules.js';
import { raisonEn } from '../schemas/outils.js';

/** Langue préférée d'un en-tête Accept-Language (valeurs q respectées, « * » ignoré) : fr par défaut. */
export function fromAcceptLanguage(header) {
  if (!header || !String(header).trim()) return 'fr';
  const items = String(header).split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const qp = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
    return { tag: tag.trim().toLowerCase(), q: qp ? Number(qp.slice(2)) : 1, i };
  }).filter((x) => x.tag && x.tag !== '*' && Number.isFinite(x.q) && x.q > 0);
  if (!items.length) return 'fr';
  items.sort((a, b) => b.q - a.q || a.i - b.i);
  return items[0].tag.startsWith('fr') ? 'fr' : 'en';
}

/** Langue d'une requête : l'utilisateur connecté, sinon l'en-tête Accept-Language. */
export function langOf(req) {
  if (req?.user?.lang === 'en' || req?.user?.lang === 'fr') return req.user.lang;
  return fromAcceptLanguage(req?.get?.('accept-language'));
}

const FIELDS = {
  'CA': 'AC', 'campagne': 'campaign', 'événement': 'event', 'variante': 'variant', 'PV max': 'max HP', 'PV': 'HP', 'client': 'client', 'commentaire': 'comment', 'données': 'data', 'durée': 'duration', 'dégâts': 'damage',
  'expression': 'expression', 'fiche': 'sheet', 'format': 'format', 'identifiant': 'username', 'initiative': 'initiative', 'langue': 'language', 'limite': 'limit',
  'message': 'message', 'mode': 'mode', 'mot de passe': 'password', 'nom affiché': 'display name', 'nom': 'name', 'partage MJ': 'GM sharing', 'partage groupe': 'group sharing',
  'portée': 'scope', 'préférences': 'preferences', 'recherche': 'search', 'réglages': 'settings', 'rôle': 'role', 'statut': 'status', 'texte': 'text', 'titre': 'title',
  'type de secret': 'secret type', 'type': 'type', 'valeur': 'value', 'visibilité': 'visibility', 'vote': 'vote', 'champ': 'field', 'nombre': 'number', 'objet': 'object',
  'cible': 'target', 'libellé': 'label', 'note': 'note', 'motif': 'reason', // motif : XP du MJ (chantier H)
  'taille': 'size', // dés sur l'écran de table
  'écran': 'screen', // vues personnalisées
  'type de jet': 'roll type', 'DD': 'DC', // demander un jet
  'sauvegarde': 'saving throw', // dégâts de zone
  'réponse': 'answer', 'mot': 'comment', // bilan de fin de séance
  'nom de la campagne': 'campaign name', 'joueurs': 'players', // demandes d'accès des MJ (3.2, AD7)
  'campagnes': 'number of campaigns', 'place': 'storage', 'requêtes IA': 'AI requests', 'période': 'period', // MJ autonomes et quotas (2.6, A13)
  'niveau': 'level', // message à tous (2.7, A7)
  'lien': 'link', 'coin': 'corner', // musique (4.0)
  'apparence': 'appearance', 'base': 'base item', 'catégorie': 'category', 'effets': 'effects', 'moyen': 'way', // objets non identifiés (3.1, JO11)
  'salaire': 'wage', 'charge': 'carrying capacity', 'part': 'loot share', // suivants (2.9, M12)
  'prix d’entrée': 'input price', 'prix de sortie': 'output price', 'plafond de requêtes': 'request cap', 'plafond de coût': 'cost cap', 'coût IA': 'AI cost', // suivi de l'IA (2.8, A9)
  'genre': 'kind', 'consigne': 'brief', // bibliothèque, carnet de bord et brouillon du MJ (3.2, lot 10, mj-carnet)
  'traduction': 'translation', 'titre traduit': 'translated title', 'texte traduit': 'translated text', // pages traduisibles (4.2, contenu-bilingue)
  'ce qui a servi': 'what helped', 'ce qui a gêné': 'what got in the way', 'souci': 'problem description', // retours de la table (4.3, rail)
};
const f = (n) => FIELDS[n] || n;

const EXACT = {
  // 4.2 (contenu-bilingue) : pages traduisibles
  'La traduction doit être dans l’autre langue que l’original.': 'The translation must be in the other language than the original.',
  'Une seule traduction par fiche maison : vf (français, pour une fiche écrite en anglais) ou ven (anglais, pour une fiche écrite en français).': 'One translation per homebrew sheet: vf (French, for a sheet written in English) or ven (English, for a sheet written in French).',
  // 3.2 (lot 10, UX7) : campagne d'essai (bac à sable)
  'La campagne d’essai reste privée : ni invitation, ni transmission, ni copie.': 'The practice campaign stays private: no invitations, no handover, no copy.',
  'Tu as déjà une campagne d’essai.': 'You already have a practice campaign.',
  'Trop de campagnes d’essai aujourd’hui : réessaie demain.': 'Too many practice campaigns today: try again tomorrow.',
  'Pas de campagne d’essai ici.': 'This is not a practice campaign.',
  'Liste d’étapes attendue.': 'A list of steps is expected.',
  'Pas de campagne d’essai.': 'No practice campaign.',
  'Seule une campagne d’essai s’efface ainsi.': 'Only a practice campaign can be deleted this way.',
  // 3.2 (lot 8, supervision-usage) : limites, journal d'audit, santé des comptes, mesures d'usage, sonde
  'Réponse trop grande : affine la demande (filtre, page suivante).': 'Response too large: narrow the request (filter, next page).',
  'Place par membre : un nombre entier de Mo (0 = sans limite).': 'Storage per member: a whole number of MB (0 = no limit).',
  'Conservation du journal : de 30 à 3650 jours (0 = tout garder).': 'Log retention: from 30 to 3650 days (0 = keep everything).',
  'Geste inconnu : déconnexion ou rappel.': 'Unknown action: sign out or reminder.',
  'Liste de comptes invalide (200 au plus).': 'Invalid list of accounts (200 at most).',
  'Les courriels ne sont pas réglés sur ce serveur : aucun rappel ne peut partir.': 'Email is not set up on this server: no reminder can be sent.',
  // 3.1 (lot 7, BK6) : jetons d'API personnels et /api/v1
  'Les jetons d’API sont coupés sur ce serveur par l’administrateur.': 'API tokens are turned off on this server by the administrator.',
  'Portée inconnue.': 'Unknown scope.',
  'Trop de jetons actifs : révoque d’abord un jeton dont tu ne te sers plus.': 'Too many active tokens: first revoke a token you no longer use.',
  'Jeton d’API invalide, révoqué ou expiré.': 'Invalid, revoked or expired API token.',
  'Trop de requêtes pour ce jeton : attends un peu.': 'Too many requests for this token: wait a little.',
  'Jeton d’API requis (en-tête Authorization: Bearer).': 'API token required (Authorization: Bearer header).',
  // 2.8 (lot 7, A9) : suivi de l'IA et de son coût
  'Identifiant de modèle invalide.': 'Invalid model identifier.',
  'L’IA payée par la campagne ou le serveur est fermée ce mois-ci : ajoute ta propre clé Anthropic dans tes réglages.': 'AI paid for by the campaign or the server is closed this month: add your own Anthropic key in your settings.',
  // 2.8 (lot 7, A10) : « Tes données » et suppression d'un compte
  'Saisis un code de ton appli d’authentification (ou un code de secours), ou utilise ta clé d’accès.': 'Enter a code from your authenticator app (or a backup code), or use your passkey.',
  'Tu es le dernier administrateur du serveur : nomme d’abord un autre administrateur.': 'You are the last administrator of the server: make someone else an administrator first.',
  'Dernier administrateur du serveur : nomme d’abord un autre administrateur.': 'Last administrator of the server: make someone else an administrator first.',
  'Recopie l’identifiant du compte pour confirmer la suppression.': 'Type the account username to confirm the deletion.',
  'Pour ton propre compte, passe par Réglages → Confidentialité et partage → Tes données.': 'For your own account, use Settings → Privacy and sharing → Your data.',
  // 2.7 (lot 6, A4) : double authentification et clés d'accès
  'Clés d’accès indisponibles sur ce serveur : il faut une adresse en HTTPS avec un nom de domaine.': 'Passkeys are unavailable on this server: it needs an HTTPS address with a domain name.',
  'La double authentification est obligatoire pour ton compte : active-la pour continuer.': 'Two-step verification is required for your account: turn it on to continue.',
  'Trop d’essais. Réessaie dans quelques minutes.': 'Too many attempts. Try again in a few minutes.',
  'L’appli d’authentification est déjà activée.': 'The authenticator app is already turned on.',
  'Aucune activation en cours (ou commencée il y a trop longtemps) : recommence avec « Activer ».': 'No setup in progress (or it was started too long ago): start again with “Turn on”.',
  'Code incorrect : vérifie que l’heure du téléphone est juste, puis recommence.': 'Wrong code: check that the time on your phone is right, then try again.',
  'L’appli d’authentification n’est pas activée.': 'The authenticator app is not turned on.',
  'La double authentification est obligatoire pour ton compte : ajoute d’abord une clé d’accès, ou garde l’appli.': 'Two-step verification is required for your account: add a passkey first, or keep the app.',
  'Code incorrect.': 'Wrong code.',
  'Active d’abord la double authentification.': 'Turn on two-step verification first.',
  'Clés d’accès : 20 au plus par compte. Retire-en une d’abord.': 'Passkeys: at most 20 per account. Remove one first.',
  'Clé d’accès refusée : recommence.': 'Passkey rejected: try again.',
  'Cette clé d’accès est déjà enregistrée.': 'This passkey is already registered.',
  'Clé d’accès introuvable.': 'Passkey not found.',
  'La double authentification est obligatoire pour ton compte : active d’abord l’appli d’authentification ou ajoute une autre clé.': 'Two-step verification is required for your account: turn on the authenticator app or add another passkey first.',
  'Aucune clé d’accès sur ce compte : saisis un code.': 'No passkey on this account: enter a code.',
  'Clé d’accès refusée : réessaie, ou connecte-toi avec ton mot de passe.': 'Passkey rejected: try again, or sign in with your password.',
  'Étape de connexion expirée : reconnecte-toi avec ton mot de passe.': 'Sign-in step expired: sign in again with your password.',
  'Clé d’accès refusée. Trop d’essais : reconnecte-toi avec ton mot de passe.': 'Passkey rejected. Too many attempts: sign in again with your password.',
  'Clé d’accès refusée : réessaie, ou saisis un code.': 'Passkey rejected: try again, or enter a code.',
  'Code incorrect. Trop d’essais : reconnecte-toi avec ton mot de passe.': 'Wrong code. Too many attempts: sign in again with your password.',
  'Pour ton propre compte, passe par Réglages → Connexion et sécurité (ou par la ligne de commande du serveur).': 'For your own account, use Settings → Sign-in security (or the server command line).',
  // 2.6 (A13 + A8) : MJ autonomes, quotas et cycle de vie des campagnes
  'Campagne archivée : lecture seule. Le MJ ou l’administrateur peut la désarchiver.': 'Archived campaign: read-only. The GM or the administrator can unarchive it.',
  'L’IA payée par la campagne ou le serveur n’est pas ouverte à cette campagne : ajoute ta propre clé Anthropic dans tes réglages.': 'AI paid for by the campaign or the server is not open to this campaign: add your own Anthropic key in your settings.',
  'Choisis un autre membre que toi.': 'Pick a member other than yourself.',
  'Import introuvable ou expiré.': 'Import not found or expired.',
  'Taille de l’archive invalide.': 'Invalid archive size.',
  'Morceau vide.': 'Empty chunk.', 'Morceau trop gros.': 'Chunk too large.', 'Morceau inattendu : reprends l’envoi.': 'Unexpected chunk: resume the upload.',
  'L’archive dépasse la taille annoncée.': 'The archive is larger than announced.',
  'Archive incomplète : l’envoi n’est pas terminé.': 'Incomplete archive: the upload has not finished.',
  'Archive de campagne trop volumineuse.': 'Campaign archive too large.',
  'Fichier trop volumineux dans l’archive.': 'A file in the archive is too large.',
  'Ce fichier n’est pas une archive de campagne du Grimoire.': 'This file is not a Grimoire campaign archive.',
  'Archive de campagne illisible (campaign.json).': 'Unreadable campaign archive (campaign.json).',
  'Archive faite par une version plus récente du Grimoire : mets d’abord ce serveur à jour.': 'Archive made by a newer version of the Grimoire: update this server first.',
  'Archive de campagne abîmée : aucun MJ.': 'Damaged campaign archive: no GM.',
  'Fais d’abord l’aperçu de l’archive.': 'Preview the archive first.',
  'Archive illisible.': 'Unreadable archive.',
  'Archive trop volumineuse une fois décompressée.': 'Archive too large once unpacked.',
  'Archive illisible (en-tête abîmé).': 'Unreadable archive (damaged header).',
  'Archive illisible (taille).': 'Unreadable archive (size).',
  'Archive illisible (ce n’est pas un fichier .tar.gz).': 'Unreadable archive (not a .tar.gz file).',
  'Archive incomplète (téléversement interrompu ?).': 'Incomplete archive (interrupted upload?).',
  // 2.6 (A14) : modules activables et vocabulaire
  'Réglage des modules invalide.': 'Invalid modules setting.', 'Vocabulaire de la campagne invalide.': 'Invalid campaign vocabulary.',
  // 2.4 (J4) : « Donner à… »
  'Seuls les joueurs donnent à leurs personnages.': 'Only players give things to their characters.', 'Choisis le personnage actif d’un joueur.': 'Pick a player’s active character.',
  'Somme invalide.': 'Invalid amount.', 'Dette introuvable.': 'Debt not found.', 'Cette dette n’est pas la tienne envers ce joueur.': 'This is not your debt to that player.',
  'Cette dette est déjà réglée.': 'This debt is already settled.', 'Seule une somme règle une dette.': 'Only money can settle a debt.', 'Objet introuvable.': 'Item not found.',
  'Don introuvable.': 'Gift not found.', 'Ce don a déjà reçu une réponse.': 'This gift has already been answered.', 'Seul celui qui reçoit le don peut répondre.': 'Only the recipient can answer this gift.',
  'Seul le donneur peut annuler son don.': 'Only the giver can cancel their gift.', 'Seul celui qui a reçu le don peut le rendre.': 'Only the recipient can give this gift back.',
  'Ce don n’a pas été accepté.': 'This gift was not accepted.', 'Entre tes personnages, donne-le simplement dans l’autre sens.': 'Between your own characters, just give it the other way.',
  'Requête invalide.': 'Invalid request.', 'Butin introuvable.': 'Loot not found.', 'Objet du butin introuvable.': 'Loot item not found.',
  'Un invité ne peut rien prendre.': 'A guest can’t take anything.', 'Choisis un de tes personnages.': 'Pick one of your characters.',
  'Prise introuvable.': 'Take not found.', 'Quantité invalide.': 'Invalid quantity.', 'Seul celui qui l’a pris (ou le MJ) peut le rendre.': 'Only whoever took it (or the GM) can give it back.', 'Connexion requise.': 'Please sign in.', 'Action non autorisée.': 'Not allowed.', 'Introuvable.': 'Not found.',
  'Conflit : la donnée a changé entre-temps.': 'Conflict: the data changed in the meantime.', 'Trop volumineux.': 'Too large.',
  'Abonnement push invalide.': 'Invalid push subscription.',
  'Adresse de webhook Slack invalide (https://hooks.slack.com/services/…).': 'Invalid Slack webhook URL (https://hooks.slack.com/services/…).',
  'Application inconnue.': 'Unknown application.', 'Campagne introuvable.': 'Campaign not found.', 'Ce combat est terminé.': 'This combat has ended.',
  'Ce fichier n’est pas une sauvegarde Tobin HQ.': 'This file is not a Tobin HQ backup.', 'Ce n’est pas ton tour.': 'It’s not your turn.',
  'Ce personnage est déjà dans le combat.': 'This character is already in the combat.', 'Cet identifiant est déjà pris.': 'This username is already taken.',
  'Cette session n’est pas en cours.': 'This session is not live.', 'Clé Anthropic invalide (elle commence par sk-ant-).': 'Invalid Anthropic key (it starts with sk-ant-).',
  'Combat introuvable.': 'Combat not found.', 'Combattant introuvable.': 'Combatant not found.', 'Commentaire introuvable.': 'Comment not found.',
  'Confirmation requise avant l’envoi sur Slack.': 'Confirmation required before posting to Slack.', 'En-tête X-Grimoire manquant.': 'Missing X-Grimoire header.',
  'Fiche SRD introuvable.': 'SRD entry not found.', 'Fichier introuvable.': 'File not found.', 'Fichier vide.': 'Empty file.',
  'Format non pris en charge (PNG, JPEG, WebP, GIF, AVIF ou PDF).': 'Unsupported format (PNG, JPEG, WebP, GIF, AVIF or PDF).',
  'Identifiant : 3 à 32 caractères parmi lettres, chiffres, point, tiret et souligné.': 'Username: 3 to 32 characters (letters, digits, dot, hyphen or underscore).',
  'Identifiant ou mot de passe incorrect.': 'Wrong username or password.', 'Invitation introuvable ou déjà utilisée.': 'Invitation not found or already used.',
  'Invitation invalide ou expirée.': 'Invalid or expired invitation.', 'La campagne doit garder au moins un MJ.': 'The campaign must keep at least one GM.',
  'La fiche a changé entre-temps (autre appareil ?).': 'The sheet changed in the meantime (another device?).', 'La fiche change trop vite : réessaie.': 'The sheet is changing too fast: try again.',
  'Le combat a changé entre-temps.': 'The combat changed in the meantime.', 'Membre introuvable.': 'Member not found.', 'Message vide.': 'Empty message.',
  'Mot de passe actuel incorrect.': 'Current password is incorrect.', 'Nom requis.': 'Name required.', 'Personnage introuvable.': 'Character not found.',
  'Quelqu’un a modifié cet élément entre-temps. Recharge pour voir sa version.': 'Someone changed this item in the meantime. Reload to see their version.',
  'Rien à annuler.': 'Nothing to undo.', 'Hub inconnu.': 'Unknown hub.', 'Réservé au MJ.': 'GM only.', 'Réservé à l’administrateur.': 'Administrator only.', 'Session introuvable.': 'Session not found.',
  'Session requise.': 'Session required.', 'Seul le MJ ou l’administrateur invite dans cette campagne.': 'Only the GM or the administrator can invite to this campaign.',
  'Seul le joueur de ce personnage peut le modifier.': 'Only this character’s player can change it.', 'Seul le meneur du combat peut faire ça.': 'Only the combat leader can do that.', 'Aucune égalité d’initiative à départager.': 'No initiative tie to settle.',
  'Seul l’administrateur crée une campagne.': 'Only the administrator can create a campaign.',
  'Seul l’auteur peut changer la visibilité ou la nature de cet élément.': 'Only the author can change this item’s visibility or type.',
  'Données de carte illisibles.': 'Unreadable map data.', 'Cette image est couverte par le brouillard de la carte.': 'This picture is covered by the map’s fog.', // cartes (chantier D)
  'Plateau illisible.': 'Unreadable board.', 'Jeton introuvable.': 'Token not found.', 'Un invité ne touche pas au plateau.': 'Guests cannot change the board.', // plateau de jeu (2.2)
  'Seul le MJ ou l’auteur de la carte modifie ce plateau.': 'Only the GM or the map’s author can change this board.', 'Tu ne peux déplacer que ton propre jeton, si le MJ le permet.': 'You can only move your own token, if the GM allows it.', 'Un mur ou une porte fermée barre le passage.': 'A wall or a closed door blocks the way.',
  'Seul le MJ choisit la carte de l’écran de table.': 'Only the GM picks the table screen map.',
  'Seul l’auteur peut changer la visibilité.': 'Only the author can change the visibility.', 'Seul l’auteur peut modifier ce fichier.': 'Only the author can change this file.',
  'Seul l’auteur peut supprimer ce commentaire.': 'Only the author can delete this comment.', 'Seul l’auteur peut supprimer ce fichier.': 'Only the author can delete this file.',
  'Seul l’auteur peut supprimer cet élément.': 'Only the author can delete this item.', 'Seuls les présents ou le MJ terminent la session.': 'Only attendees or the GM can end the session.',
  'Trop de combattants.': 'Too many combatants.', 'Tu fais déjà partie de cette campagne.': 'You are already in this campaign.',
  'Tu ne peux inscrire que ton personnage.': 'You can only add your own character.', 'Tu peux lire cet élément, mais pas le modifier.': 'You can read this item but not edit it.',
  'Type inconnu.': 'Unknown type.', 'Un combat est déjà en cours.': 'Combat is already underway.', 'Un invité ne lance pas de combat.': 'Guests cannot start a combat.',
  'Un invité ne lance pas de session.': 'Guests cannot start a session.', 'Seul le MJ met la session en pause.': 'Only the GM can call a break.', 'Un invité ne modifie pas la session.': 'Guests cannot change the session.',
  'Un invité ne modifie pas le combat.': 'Guests cannot change the combat.', 'Un invité ne peut pas commenter.': 'Guests cannot comment.', 'Un invité ne peut pas voter.': 'Guests cannot vote.',
  'Un invité ne peut rien créer.': 'Guests cannot create anything.', 'Un invité ne peut utiliser que les questions.': 'Guests can only ask questions.',
  'Un invité ne publie pas sur Slack.': 'Guests cannot post to Slack.', 'Un élément ne peut pas être son propre parent.': 'An item cannot be its own parent.',
  'Utilisateur introuvable.': 'User not found.', 'Élément introuvable dans ta corbeille.': 'Item not found in your trash.', 'Un invité ne supprime rien.': 'Guests cannot delete anything.', // corbeille unique (3.0, UX6)
  'Élément parent introuvable.': 'Parent item not found.', 'Idempotency-Key trop longue.': 'Idempotency-Key too long.',
  'Cette opération est déjà en cours d’envoi : réessaie dans un instant.': 'This operation is already being sent: try again in a moment.',
  'La clé Anthropic est refusée. Vérifie-la dans tes réglages.': 'The Anthropic key was rejected. Check it in your settings.',
  'Le service IA est surchargé : réessaie dans un instant.': 'The AI service is overloaded: try again in a moment.',
  'L’IA dans l’appli n’est pas activée : ajoute ta clé Anthropic dans tes réglages (ou utilise le connecteur Claude).': 'In-app AI is not enabled: add your Anthropic key in your settings (or use the Claude connector).',
  'L’IA est très sollicitée : réessaie dans un instant.': 'The AI is very busy: try again in a moment.', 'L’IA n’a pas pu répondre.': 'The AI could not answer.',
  'Environnement d’essai : rien n’est envoyé sur Slack.': 'Trial environment: nothing is sent to Slack.',
  'Environnement d’essai : aucun courriel n’est envoyé.': 'Trial environment: no email is sent.',
  // 3.2 (lot 10, BK9) : annonces vers Discord
  'Adresse de webhook Discord invalide (https://discord.com/api/webhooks/…).': 'Invalid Discord webhook URL (https://discord.com/api/webhooks/…).',
  'Confirmation requise avant l’envoi sur Discord.': 'Confirmation required before posting to Discord.',
  'Un invité n’annonce rien sur Discord.': 'Guests cannot post to Discord.',
  'Seuls le MJ et l’auteur de la session l’annoncent sur Discord.': 'Only the GM and the session’s author can announce it on Discord.',
  'Publie d’abord la session au groupe : une annonce ne montre que ce que tout le groupe peut lire.': 'Share the session with the group first: an announcement only shows what the whole group can read.',
  'Cette session n’est plus planifiée.': 'This session is no longer planned.', 'Cette session n’est pas terminée.': 'This session has not ended.',
  'Cette session n’a pas encore de résumé.': 'This session has no summary yet.',
  'Discord n’est pas configuré pour cette campagne (le MJ ajoute un webhook dans les réglages).': 'Discord is not set up for this campaign (the GM adds a webhook in the settings).',
  'La session a changé depuis l’aperçu : relis le texte avant de l’envoyer.': 'The session changed since the preview: read the text again before sending it.',
  'Environnement d’essai : rien n’est envoyé sur Discord.': 'Trial environment: nothing is sent to Discord.', 'Discord ne répond pas.': 'Discord is not responding.',
  'Slack ne répond pas.': 'Slack is not responding.', 'Slack n’est pas configuré pour cette campagne (le MJ ajoute un webhook dans les réglages).': 'Slack is not set up for this campaign (the GM adds a webhook in the settings).',
  'Erreur interne du serveur.': 'Internal server error.', 'Le disque du serveur est plein : rien n’a été enregistré. Préviens l’administrateur.': 'The server’s disk is full: nothing was saved. Please tell the administrator.', 'Fichier trop volumineux.': 'File too large.', 'JSON invalide.': 'Invalid JSON.', 'Requête trop volumineuse.': 'Request too large.',
  'Route inconnue.': 'Unknown route.', 'Trop de requêtes. Patiente un instant.': 'Too many requests. Please wait a moment.', 'Trop de tentatives. Réessaie dans une minute.': 'Too many attempts. Try again in a minute.',
  // 2.0 : administration, réinitialisation, écran de table, bonus du MJ, import « … HQ »
  'Trop de tentatives sur ce compte. Réessaie dans quelques minutes.': 'Too many attempts on this account. Try again in a few minutes.',
  'Confirmation requise.': 'Confirmation required.', 'Lien de réinitialisation invalide ou expiré.': 'Invalid or expired reset link.',
  'Tu ne peux pas bloquer ton propre compte.': 'You cannot block your own account.',
  'C’est le dernier administrateur actif : nomme d’abord un autre administrateur.': 'This is the last active administrator: make someone else an administrator first.',
  'Pour te retirer l’administration, retape ton identifiant.': 'To remove your own administrator rights, type your username again.',
  'Ce compte est bloqué.': 'This account is blocked.', 'Écran de table introuvable ou révoqué.': 'Table screen not found or revoked.',
  'Trop d’écrans de table actifs : révoque d’abord un ancien lien.': 'Too many active table screens: revoke an old link first.',
  'Cible de bonus inconnue.': 'Unknown bonus target.', 'Un bonus de 0 ne change rien.': 'A bonus of 0 changes nothing.',
  'Trop de bonus du MJ sur cette fiche.': 'Too many GM bonuses on this sheet.', 'Bonus introuvable.': 'Bonus not found.',
  'Ce fichier n’est pas une sauvegarde « … HQ » (Tobin HQ, Mass Baf’ HQ…).': 'This file is not a “… HQ” backup (Tobin HQ, Mass Baf’ HQ…).',
  // 2.0 (chantier H) : XP du MJ, jalons, expéditions et rapport
  'Cette campagne progresse aux jalons : pas d’attribution d’XP.': 'This campaign uses milestones: no XP awards.', 'Choisis au moins un personnage.': 'Choose at least one character.',
  'Trop de personnages à la fois.': 'Too many characters at once.', 'Un personnage apparaît deux fois.': 'A character appears twice.', 'Un montant d’XP de 0 ne change rien.': 'An XP amount of 0 changes nothing.',
  'Attribution introuvable.': 'Award not found.', 'Expédition introuvable.': 'Expedition not found.', 'Cette expédition est annulée.': 'This expedition was cancelled.',
  'Chroniqueur introuvable.': 'Chronicler not found.', 'Seul le chroniqueur relie le rapport.': 'Only the chronicler can link the report.', 'Rapport introuvable.': 'Report not found.',
  'Publie d’abord le rapport au groupe.': 'Share the report with the group first.',
  // audit de sécurité 2.0 (chantier S)
  'Cette XP a été accordée par le MJ : seul le MJ peut la retirer.': 'This XP was awarded by the GM: only the GM can remove it.',
  'Tu ne peux ajouter une entrée qu’à tes propres registres.': 'You can only add entries to your own registers.',
  'Sauvegarde trop volumineuse pour un import.': 'This backup is too large to import.',
  'Trop d’imports en peu de temps : réessaie plus tard.': 'Too many imports in a short time: try again later.',
  // QA 2.0 du MJ et de l'administrateur (chantier Q2) : compte bloqué, sauvegardes depuis l'appli
  'Ce compte est bloqué : contacte l’administrateur.': 'This account is blocked: contact the administrator.',
  'Une sauvegarde est déjà en cours.': 'A backup is already running.', 'Sauvegarde introuvable.': 'Backup not found.',
  'Une sauvegarde vient d’être faite : réessaie dans quelques secondes.': 'A backup was just made: try again in a few seconds.',
  'Place insuffisante pour une sauvegarde : libère de la place sur le serveur.': 'Not enough free space for a backup: free some space on the server.',
  'Mot de passe incorrect.': 'Wrong password.',
  'Les effets d’un personnage joueur se suivent sur sa fiche (effets en cours).': 'A player character’s effects are tracked on their sheet (ongoing effects).',
  'Cet état n’est pas sur ce combattant.': 'This condition is not on this combatant.',
  'Expression de dés invalide.': 'Invalid dice expression.', 'Guide introuvable.': 'Guide not found.', 'Seul le MJ peut trancher.': 'Only the GM can decide this.', 'Tu ne peux inscrire que toi-même.': 'You can only sign yourself up.', 'Tu ne peux modifier que ta propre réponse.': 'You can only change your own answer.', 'Seul l’un des deux joueurs concernés solde une dette.': 'Only one of the two players involved can settle a debt.', 'Un invité utilise seulement sa propre clé.': 'Guests can only use their own key.', 'Tu as beaucoup sollicité l’IA : réessaie dans un moment.': 'You have been using the AI a lot: try again later.', 'Service de notifications non reconnu.': 'Unrecognized push service.', 'Aucune notification indiquée.': 'No notification given.', 'Masqué par le MJ.': 'Hidden by the GM.', 'Aucune campagne.': 'No campaign.',
  // contenu maison (versions de règles, lot 2)
  'Fiche introuvable.': 'Entry not found.', 'Fiche maison introuvable.': 'Homebrew entry not found.', 'Seul le MJ modifie la fiche d’un autre.': 'Only the GM edits someone else’s entry.', 'Seul le MJ retire la fiche d’un autre.': 'Only the GM removes someone else’s entry.', 'Un joueur ne crée que des sorts, sous-classes, dons, espèces et historiques.': 'A player only creates spells, subclasses, feats, species and backgrounds.', 'un joueur ne crée que des sorts, sous-classes, dons, espèces et historiques.': 'a player only creates spells, subclasses, feats, species and backgrounds.', 'Don maison introuvable dans la campagne.': 'Homebrew feat not found in the campaign.',
  'Réglage « contenu maison seulement » : liste attendue.': 'The “homebrew only” setting must be a list.',
  // fiches masquées (settings.hiddenRefs)
  'Réglage « fiches masquées » : objet attendu.': 'The “hidden entries” setting must be an object.',
  'Réglage « fiches masquées » : liste d’identifiants attendue par genre.': 'The “hidden entries” setting needs a list of ids for each kind.',
  'Réglage « fiches masquées » : identifiant de fiche invalide.': 'The “hidden entries” setting contains an invalid entry id.',
  'Fiche masquée par le MJ pour cette campagne.': 'The GM has hidden this entry for this campaign.',
  'Seul le MJ masque une fiche.': 'Only the GM can hide an entry.',
  'Caractéristiques : six valeurs attendues (FOR, DEX, CON, INT, SAG, CHA).': 'Ability scores: six values expected (STR, DEX, CON, INT, WIS, CHA).',
  'Facteur de puissance : 0, 1/8, 1/4, 1/2 ou un entier de 1 à 30.': 'Challenge rating: 0, 1/8, 1/4, 1/2 or a whole number from 1 to 30.',
  'Fichier de contenu maison : liste « items » attendue.': 'Homebrew file: an “items” list is expected.',
  // marchand
  'Seul le MJ tient une boutique.': 'Only the GM runs a shop.', 'Seul le MJ ouvre une boutique.': 'Only the GM can open a shop.',
  'Boutique introuvable.': 'Shop not found.', 'Cette boutique n’est pas tenue par le MJ.': 'This shop is not run by the GM.',
  'Article introuvable.': 'Item not found in this shop.', 'Un invité ne peut rien acheter.': 'Guests cannot buy anything.',
  'Achat introuvable.': 'Purchase not found.', 'Seul l’acheteur peut annuler son achat.': 'Only the buyer can cancel a purchase.',
  'Réglages des dés de l’écran de table invalides.': 'Invalid dice settings for the table screen.',
  // vues personnalisées
  'Vue : JSON illisible.': 'View: unreadable JSON.', 'Cette vue est faite pour un autre écran.': 'This view is made for another screen.',
  'Vue vide : aucun panneau.': 'Empty view: no panels.', 'Vue : panneau inconnu ou mal formé.': 'View: unknown or malformed panel.',
  'Ce fichier n’est pas une vue du Grimoire.': 'This file is not a Grimoire view.', 'Seul le MJ propose une vue au groupe.': 'Only the GM can suggest a view to the group.',
  'Vue proposée introuvable.': 'Suggested view not found.',
  // bilan de la soirée
  'Le bilan de cette session n’est pas encore publié.': 'This session’s recap hasn’t been published yet.',
  'Cette session n’a pas encore commencé.': 'This session hasn’t started yet.', 'Liste de lignes invalide.': 'Invalid list of lines.',
  // combat des monstres (2.3)
  'Choisis entre 1 et 40 cibles.': 'Pick between 1 and 40 targets.', 'Zone introuvable ou déjà appliquée.': 'Area not found or already applied.',
  'Ce personnage n’est pas dans cette zone.': 'This character is not in this area.', 'Dégâts déjà subis.': 'Damage already taken.',
  'Fais d’abord ta sauvegarde (demande de jet).': 'Make your saving throw first (roll request).',
  'Ce combattant n’est pas une créature.': 'This combatant is not a creature.', 'Rien à suivre pour cette créature.': 'Nothing to track for this creature.',
  'Plus d’action légendaire avant son prochain tour.': 'No legendary action left before its next turn.', 'Plus de résistance légendaire aujourd’hui.': 'No legendary resistance left today.',
  'Usage inconnu.': 'Unknown use.', 'Plus d’usage aujourd’hui.': 'No use left today.', 'Cette créature n’a pas de repaire dans son bloc de stats.': 'This creature has no lair in its stat block.',
  // demander un jet (2.3)
  'Seul le MJ demande un jet.': 'Only the GM can ask for a roll.', 'Jet demandé inconnu.': 'Unknown roll requested.',
  // ralenti du soir (3.0, VP36)
  'Seul le MJ choisit le moment du soir.': 'Only the GM picks the moment of the night.', 'Jet introuvable.': 'Roll not found.', 'Ce jet n’a pas été tiré par l’application : il ne se rejoue pas.': 'This roll was not drawn by the app: it cannot be replayed.',
  'Liste de personnages invalide.': 'Invalid list of characters.', 'Aucun personnage à qui demander ce jet.': 'No character to ask for this roll.',
  'Demande de jet introuvable.': 'Roll request not found.', 'Le MJ a clos cette demande de jet.': 'The GM has closed this roll request.',
  'Personnage manquant pour répondre à la demande.': 'Character missing to answer the request.', 'Ce jet n’est pas demandé à ce personnage.': 'This roll isn’t asked of this character.',
  'Ce personnage a déjà répondu à cette demande.': 'This character has already answered this request.', 'Fiche illisible : impossible de calculer ce jet.': 'Unreadable sheet: this roll can’t be worked out.',
  // outils de sécurité à la table (2.3)
  'Un invité ne participe pas à la sécurité de la table.': 'A guest doesn’t take part in the table’s safety tools.',
  'Carte X déjà envoyée : le MJ est prévenu.': 'X-card already sent: the GM knows.', 'Carte X déjà envoyée : la table est prévenue.': 'X-card already sent: the table knows.', 'Seul le MJ peut faire ça.': 'Only the GM can do that.',
  'Session introuvable ou trop ancienne.': 'Session not found or too old.', 'Tu n’étais pas à cette session.': 'You weren’t at this session.',
  'Tu as déjà répondu pour cette session.': 'You’ve already answered for this session.',
  // retours de la table sur l'appli (4.3, rail)
  'Un invité ne donne pas de retour sur une session.': 'A guest doesn’t give feedback on a session.', 'Écris au moins une des deux réponses.': 'Write at least one of the two answers.',
  'Tu as déjà signalé plusieurs soucis cette heure-ci : réessaie un peu plus tard.': 'You’ve already reported several problems this hour: try again a little later.', 'Retour introuvable.': 'Feedback not found.',
  // 2.4 (J1) : intermèdes entre les sorties
  'Un intermède se déclare depuis l’écran Intermèdes.': 'Downtime activities are declared from the Downtime screen.', 'Un intermède se modifie depuis l’écran Intermèdes.': 'Downtime activities are changed from the Downtime screen.',
  'Intermède introuvable.': 'Downtime activity not found.', 'Un invité ne déclare pas d’intermède.': 'Guests cannot declare downtime.', 'Activité inconnue.': 'Unknown activity.',
  'Objet à fabriquer manquant.': 'The item to craft is missing.', 'Objet à fabriquer trop long.': 'The item to craft is too long.', 'Cette recette n’existe pas dans la version de règles de la campagne.': 'This recipe does not exist in the campaign’s rules version.',
  'Choisis un outil ou une langue à apprendre.': 'Pick a tool or a language to learn.', 'Choisis au moins un article.': 'Pick at least one item.', 'Décris l’activité.': 'Describe the activity.',
  'Seul le joueur qui l’a déclaré continue cet intermède.': 'Only the player who declared it can continue this downtime activity.', 'Cet intermède n’est pas en cours.': 'This downtime activity is not in progress.',
  'Seul le joueur qui l’a déclaré retire cette demande.': 'Only the player who declared it can withdraw this request.', 'Cet intermède a déjà reçu une réponse.': 'This downtime activity has already been answered.',
  'Seul le MJ valide un intermède.': 'Only the GM can approve downtime.', 'Décision inconnue.': 'Unknown decision.', 'Le personnage de cet intermède n’appartient plus à ce joueur.': 'The character of this downtime activity no longer belongs to that player.',
  'Réglages des intermèdes invalides.': 'Invalid downtime settings.',
  // 2.4 (J2) : préparer l'expédition
  // 2.5 (J3) : créatures du personnage
  'Créature introuvable dans la référence de la campagne.': 'Creature not found in the campaign’s reference.',
  'Le MJ n’a pas révélé les statistiques de cette créature : demande-lui de l’ajouter.': 'The GM hasn’t revealed this creature’s statistics: ask the GM to add it.',
  'Seul le joueur de ce personnage ou le MJ peut modifier cette créature.': 'Only this character’s player or the GM can change this creature.',
  'Tu ne peux inscrire que tes créatures.': 'You can only add your own creatures.', 'Cette créature n’est plus sur la fiche du personnage.': 'This creature is no longer on the character sheet.',
  'Cette créature est déjà dans le combat.': 'This creature is already in the combat.', 'Cette créature est hors de combat (0 PV ou absente).': 'This creature is out of the fight (0 HP or gone).',
  // 2.8 (J7) : chronique du personnage
  'Le joueur de ce personnage ne partage pas sa chronique.': 'This character’s player does not share their chronicle.',
  // 2.4 (M5) : carte de région vivante
  'Seuls le MJ et l’auteur de la carte la font vivre.': 'Only the GM and the map’s author can bring it to life.', 'Cette carte n’a pas de grille : dessine-la ou cale une grille sur l’image d’abord.': 'This map has no grid: draw it or fit a grid on the image first.',
  'Case hors de la carte.': 'Cell outside the map.', 'Rythme inconnu.': 'Unknown pace.', 'Active d’abord la carte de région.': 'Turn on the region map first.', 'Place d’abord le groupe sur la carte.': 'Place the party on the map first.',
  'Le groupe avance d’une case à la fois.': 'The party moves one cell at a time.', 'Aucun jet de rencontre en attente.': 'No encounter roll pending.', 'Le jet de rencontre de cette case est déjà fait.': 'The encounter roll for this cell has already been made.',
  'Aucune route en cours.': 'No route in progress.', 'Danger : de 0 à 3.': 'Danger: from 0 to 3.', 'Écris ce qui s’est passé.': 'Write what happened.', 'Trop de cases notées sur cette carte.': 'Too many cells noted on this map.',
  'Événement introuvable.': 'Event not found.', 'Opération inconnue.': 'Unknown operation.', 'Réglage du jet de rencontre inconnu.': 'Unknown encounter roll setting.',
  'Inscris d’abord ton personnage à cette expédition.': 'Sign your character up for this expedition first.', 'Seuls l’organisateur et le MJ changent la liste.': 'Only the organiser and the GM can change the list.', 'Liste invalide.': 'Invalid list.',
  // 4.3 (cartographes) : carte des joueurs (services/calque.js)
  'Opération inconnue sur la carte des joueurs.': 'Unknown operation on the players’ map.', 'Position hors de la carte.': 'Position outside the map.',
  'Tracé illisible : au moins deux points sur la carte, 200 au plus.': 'Unreadable line: at least two points on the map, 200 at most.', 'Un repère a besoin d’un nom.': 'A marker needs a name.',
  'La carte des joueurs est pleine : retirez d’abord des repères ou des tracés.': 'The players’ map is full: remove some markers or lines first.',
  'La carte des joueurs a trop de points de tracé : retirez d’abord des tracés.': 'The players’ map has too many line points: remove some lines first.',
  'Repère ou tracé introuvable.': 'Marker or line not found.', 'Le MJ a masqué la carte des joueurs.': 'The GM has hidden the players’ map.',
  'Seul son auteur corrige un repère ou un tracé ; le MJ ou un organisateur peut seulement le retirer.': 'Only its author can correct a marker or a line; the GM or an organizer can only remove it.',
  'Seuls le MJ et les organisateurs masquent la carte des joueurs.': 'Only the GM and the organizers can hide the players’ map.', 'Ce repère ou ce tracé ne peut plus être remis.': 'This marker or line can no longer be put back.',
  'L’écran de table ne montre pas la carte des joueurs.': 'The table screen does not show the players’ map.', 'Un invité ne trace rien sur la carte des joueurs.': 'Guests cannot draw on the players’ map.',
  // 2.5 (M6, M8) : salles de donjon et pièges
  'Un piège maison se crée depuis la carte (Salles et pièges).': 'Homebrew traps are created from the map (Rooms and traps).', 'Un piège maison se modifie depuis la carte (Salles et pièges).': 'Homebrew traps are changed from the map (Rooms and traps).',
  'Seul le MJ lance une rencontre.': 'Only the GM can launch an encounter.', 'Cette entrée n’est pas une rencontre.': 'This entry is not an encounter.', 'Cette rencontre n’a aucune créature.': 'This encounter has no creature.',
  'Seul le MJ crée un piège maison.': 'Only the GM can create a homebrew trap.', 'Seul le MJ modifie un piège maison.': 'Only the GM can change a homebrew trap.', 'Seul le MJ supprime un piège maison.': 'Only the GM can delete a homebrew trap.',
  'Piège maison introuvable.': 'Homebrew trap not found.', 'Seuls le MJ et l’auteur de la carte voient ses salles et ses pièges.': 'Only the GM and the map’s author can see its rooms and traps.',
  'Salle introuvable : enregistre la carte, puis réessaie.': 'Room not found: save the map, then try again.', 'Piège inconnu.': 'Unknown trap.',
  'Cette carte n’a pas de grille : pose le piège sans jeton.': 'This map has no grid: place the trap without a piece.', 'Choisis une case ou une salle pour le jeton du piège.': 'Pick a cell or a room for the trap’s piece.',
  'Piège introuvable sur cette carte.': 'Trap not found on this map.', 'État de piège inconnu.': 'Unknown trap state.', 'Action de piège inconnue.': 'Unknown trap action.',
  'Seul le MJ déclenche un piège.': 'Only the GM can trigger a trap.', 'Sauvegarde inconnue.': 'Unknown saving throw.', 'DD de la sauvegarde : entre 1 et 40.': 'Save DC: between 1 and 40.',
  'Seul le MJ choisit ce que montre l’écran de table.': 'Only the GM chooses what the table screen shows.', 'Publie d’abord la carte au groupe pour la montrer sur l’écran de table.': 'Publish the map to the group first to show it on the table screen.',
  'Aucune rencontre liée à cette salle.': 'No encounter is linked to this room.', 'Aucun lancement à annuler.': 'No launch to undo.',
  'Piège maison : nom obligatoire.': 'Homebrew trap: a name is required.', 'Dégâts du piège : dés au format 2d10 (ou un nombre).': 'Trap damage: dice like 2d10 (or a number).',
  'Dégâts du piège : type de dégâts inconnu.': 'Trap damage: unknown damage type.', 'Test du piège : compétence inconnue.': 'Trap check: unknown skill.', 'Test du piège : caractéristique inconnue.': 'Trap check: unknown ability.',
  'Sauvegarde du piège : caractéristique inconnue.': 'Trap save: unknown ability.', 'Test du piège : DD entre 1 et 40.': 'Trap check: DC between 1 and 40.', 'Sauvegarde du piège : DD entre 1 et 40.': 'Trap save: DC between 1 and 40.',
  // 2.6 (M13) : plusieurs MJ par campagne (MJ d'une sortie, MJ invité, notes de sortie, passation)
  'Seul un MJ de la campagne désigne le MJ d’une expédition.': 'Only a GM of the campaign can pick an expedition’s GM.', 'Réservé aux MJ de l’expédition.': 'Only the expedition’s GMs can do this.',
  'Publie d’abord l’expédition (au groupe ou aux MJ) pour lui confier un MJ invité.': 'Publish the expedition first (to the group or the GMs) to give it a guest GM.',
  'Période du MJ invité : dates invalides (jusqu’au… obligatoire).': 'Guest GM period: invalid dates (an end date is required).', 'Période du MJ invité : la fin précède le début.': 'Guest GM period: the end comes before the start.',
  'Période du MJ invité : la fin est déjà passée.': 'Guest GM period: the end date has already passed.', 'Période du MJ invité : 90 jours au plus.': 'Guest GM period: 90 days at most.',
  'Écris un titre ou un texte.': 'Write a title or some text.', 'La passation s’écrit une fois l’expédition terminée.': 'The handover is written once the expedition is over.', 'La passation est vide.': 'The handover is empty.',
  'Une passation existe déjà pour cette expédition : seul son auteur la complète.': 'This expedition already has a handover: only its author can add to it.', 'Valide d’abord la date de l’expédition.': 'Confirm the expedition’s date first.',
  'La session de cette expédition est déjà lancée.': 'This expedition’s session has already started.',
  // 2.7 (A6) : courriels facultatifs
  'Adresse de courriel invalide.': 'Invalid email address.', 'Trop de courriels demandés : réessaie dans une heure.': 'Too many emails requested: try again in an hour.',
  'Vérifie d’abord ton adresse de courriel.': 'Verify your email address first.', 'Aucune adresse à vérifier.': 'No address to verify.',
  'Lien de vérification invalide ou expiré.': 'Invalid or expired verification link.', 'Trop de demandes. Réessaie dans quelques minutes.': 'Too many requests. Try again in a few minutes.',
  'Écris ton identifiant ou ton adresse de courriel.': 'Enter your username or your email address.', 'Trop d’invitations envoyées : réessaie demain.': 'Too many invitations sent: try again tomorrow.',
  'Envoi impossible pour le moment : réessaie plus tard.': 'Cannot send right now: try again later.', 'Lien de désinscription invalide.': 'Invalid unsubscribe link.',
  'Ajoute d’abord ton adresse de courriel dans Réglages → Profil.': 'First add your email address in Settings → Profile.',
  'Trop de courriels d’essai : réessaie dans quelques minutes.': 'Too many test emails: try again in a few minutes.',
  // 2.7 (A7) : message à tous
  'Écris le message.': 'Write the message.', 'Date de fin invalide.': 'Invalid end date.', 'La date de fin est déjà passée.': 'The end date has already passed.',
  'Message introuvable.': 'Message not found.',
  // 2.8 (J8) : sondage éclair à la table
  'Écris la question du sondage.': 'Write the poll question.', 'Question trop longue (200 caractères au plus).': 'Question too long (at most 200 characters).',
  'Un sondage propose de 2 à 6 réponses différentes.': 'A poll offers 2 to 6 different answers.', 'Réponse trop longue (80 caractères au plus).': 'Answer too long (at most 80 characters).',
  'Durée invalide : 30 s, 1 min, 2 min ou fermé à la main.': 'Invalid duration: 30 s, 1 min, 2 min or closed by hand.', 'Sondage introuvable.': 'Poll not found.',
  'Un invité ne pose pas de sondage.': 'Guests cannot ask a poll.', 'Un invité ne vote pas.': 'Guests cannot vote.',
  'Aucune session en cours : un sondage se pose pendant la session.': 'No session in progress: polls are asked during the session.',
  'Un sondage est déjà ouvert : attends sa fin ou ferme-le.': 'A poll is already open: wait for it to end or close it.', 'Ce sondage est fermé.': 'This poll is closed.',
  'Seuls l’auteur du sondage et le MJ le ferment.': 'Only the poll’s author and the GM can close it.', 'Seuls l’auteur du sondage et le MJ le retirent.': 'Only the poll’s author and the GM can remove it.',
  'Un sondage se pose depuis la session en cours.': 'Polls are asked from the session in progress.', 'Un sondage ne se modifie pas : retire-le et pose-en un autre.': 'A poll cannot be edited: remove it and ask another one.',
  'Un sondage se vote depuis la session en cours.': 'Polls are answered from the session in progress.',
  // 3.2 (lot 9, JO8 à JO10) : prétirés, notes vocales de session, sondages entre deux sessions
  'Seul le MJ prépare des prétirés.': 'Only the GM prepares pregenerated characters.',
  'Seul le MJ qui a préparé ce personnage le marque prétiré.': 'Only the GM who prepared this character can mark it as pregenerated.',
  'Le MJ ne prend pas de prétiré : il les prépare.': 'The GM does not take a pregenerated character: they prepare them.',
  'Seuls le MJ et celui qui le joue rendent ce prétiré.': 'Only the GM and the person playing it can hand this pregenerated character back.',
  'Seul le MJ donne un prétiré pour de bon.': 'Only the GM can give a pregenerated character for good.',
  'Ce personnage n’est pas un prétiré.': 'This character is not a pregenerated character.',
  'Ce prétiré vient de changer (quelqu’un l’a pris ?) : recharge la liste.': 'This pregenerated character just changed (did someone take it?): reload the list.',
  'Ce prétiré est déjà pris.': 'This pregenerated character is already taken.',
  'Tu joues déjà un prétiré : rends-le avant d’en prendre un autre.': 'You already play a pregenerated character: hand it back before taking another one.',
  'Ce prétiré est déjà libre.': 'This pregenerated character is already free.',
  'Personne ne joue ce prétiré : il faut qu’un joueur le prenne avant de le lui donner.': 'Nobody plays this pregenerated character: a player must take it before you can give it to them.',
  'Un invité ne garde pas de personnage : fais-en d’abord un joueur (Réglages → Membres), ou reprends le prétiré.': 'A guest does not keep a character: make them a player first (Settings → Members), or take the pregenerated character back.',
  'Ce prétiré appartient au MJ : son statut et son partage restent les siens.': 'This pregenerated character belongs to the GM: its status and sharing stay theirs.',
  'Ce prétiré appartient au MJ : rends-le plutôt.': 'This pregenerated character belongs to the GM: hand it back instead.',
  'Un invité n’enregistre pas de note vocale.': 'Guests cannot record voice notes.', 'Enregistrement vide.': 'Empty recording.',
  'Son non reconnu (WebM/Opus, OGG/Opus, M4A, MP3 ou WAV).': 'Unrecognised sound (WebM/Opus, OGG/Opus, M4A, MP3 or WAV).',
  'Note vocale introuvable.': 'Voice note not found.', 'Seul l’auteur partage sa note vocale.': 'Only its author can share a voice note.',
  'Partage : « gm » ou « private ».': 'Sharing: “gm” or “private”.', 'Seul l’auteur supprime sa note vocale.': 'Only its author can delete a voice note.',
  'Aucune session en cours : une note vocale se rattache à une session.': 'No session in progress: a voice note belongs to a session.',
  'Une note vocale s’enregistre pendant la session.': 'Voice notes are recorded during the session.',
  'Une note vocale se partage depuis la session (Mes notes vocales).': 'A voice note is shared from the session (My voice notes).',
  'Le fichier d’une note vocale suit sa note : partage-la ou supprime-la depuis tes notes vocales.': 'A voice note’s file follows its note: share or delete it from your voice notes.',
  'Date de fin invalide : entre 10 minutes et 30 jours à partir de maintenant.': 'Invalid end date: between 10 minutes and 30 days from now.',
  // 2.9 (M10) : plan de séance en scènes
  'Scène introuvable dans ce plan.': 'Scene not found in this plan.', 'Indice introuvable dans ce plan.': 'Clue not found in this plan.',
  'Ordre des scènes invalide.': 'Invalid scene order.', 'Ce plan est clos : rouvre-le d’abord.': 'This plan is closed: reopen it first.', 'Geste inconnu.': 'Unknown action.',
  'Plan de session introuvable.': 'Session plan not found.',
  'Fiche liée introuvable : vérifie le lieu, les PNJ, les rencontres, les documents et les indices de la scène.': 'Linked entry not found: check the scene’s place, NPCs, encounters, handouts and clues.',
  'Un plan de session compte 40 scènes au plus.': 'A session plan holds at most 40 scenes.', 'Un plan de session garde 40 indices à placer au plus.': 'A session plan keeps at most 40 clues to place.',
  'Trop de fiches reliées à une scène : 12 PNJ, 4 rencontres, 8 documents et 12 indices au plus.': 'Too many entries linked to a scene: at most 12 NPCs, 4 encounters, 8 handouts and 12 clues.',
  'Quelqu’un a modifié ce plan entre-temps. Recharge pour voir sa version.': 'Someone changed this plan in the meantime. Reload to see their version.',
  'Choisis un autre plan.': 'Pick another plan.', 'Indice introuvable.': 'Clue not found.',
  'Trop d’indices au même endroit : 12 par scène et 40 par plan au plus.': 'Too many clues in one place: at most 12 per scene and 40 per plan.',
  'Seul un lieu ou un PNJ se montre sur l’écran de table.': 'Only a place or an NPC can be shown on the table screen.',
  'Publie d’abord cette fiche au groupe : l’écran de table ne montre que ce que la table peut lire.': 'Publish this entry to the group first: the table screen only shows what the table can read.',
  // 3.0 (lot 4, MJ1) : régie de l'écran de table ; ambiance attachée à une scène (MJ11)
  'Fiche introuvable : seuls un PNJ, un lieu, un document ou une carte se montrent sur l’écran de table.': 'Entry not found: only an NPC, a place, a handout or a map can be shown on the table screen.',
  'PNJ introuvable.': 'NPC not found.', 'Champ « nom » obligatoire : qui parle ?': 'Field “name” is required: who is speaking?',
  'Campagne archivée : lecture seule.': 'Archived campaign: read-only.', 'Aucune session en cours.': 'No session in progress.',
  'Caméra : mode auto ou director, plan overview, active ou target.': 'Camera: mode auto or director, shot overview, active or target.',
  'Élément de la file invalide.': 'Invalid queue item.', 'Élément introuvable dans la file.': 'Item not found in the queue.',
  'Ambiance introuvable : choisis une ambiance de la campagne.': 'Ambience not found: pick an ambience of the campaign.',
  'Un plan de session se prépare depuis l’écran Scènes.': 'Session plans are prepared from the Scenes screen.', 'Un plan de session se modifie depuis l’écran Scènes.': 'Session plans are edited from the Scenes screen.',
  // 2.9 (M11) : ambiance sonore sur l'écran de table
  'Fichier audio non reconnu (MP3, OGG/Opus, M4A/AAC, WAV ou FLAC).': 'Audio file not recognized (MP3, OGG/Opus, M4A/AAC, WAV or FLAC).',
  'Un fichier audio s’envoie depuis l’écran Ambiance (MJ).': 'Audio files are uploaded from the Ambient sound screen (GM).',
  'Seul le MJ envoie des fichiers audio.': 'Only the GM can upload audio files.',
  'Un fichier audio reste réservé aux MJ : la table ne l’entend que diffusé par l’écran de table.': 'An audio file stays GM-only: the table only hears it when it plays on the table screen.',
  'Une ambiance se crée depuis l’écran Ambiance (MJ).': 'Ambiences are created from the Ambient sound screen (GM).',
  'Une ambiance se modifie depuis l’écran Ambiance (MJ).': 'Ambiences are edited from the Ambient sound screen (GM).',
  'Fichier audio introuvable.': 'Audio file not found.', 'Ambiance introuvable.': 'Ambience not found.', 'Piste introuvable.': 'Track not found.',
  'Pistes : liste attendue.': 'Tracks: a list is expected.', 'Piste : fichier audio introuvable dans cette campagne.': 'Track: audio file not found in this campaign.',
  // 2.9 (M12) : suivants et mercenaires
  'Suivant introuvable.': 'Follower not found.', 'Seul le MJ mène les suivants.': 'Only the GM runs the followers.', 'Seul le MJ engage des suivants.': 'Only the GM hires followers.',
  'Choisis un joueur de la campagne.': 'Choose a player of the campaign.', 'Payeur invalide : un personnage, le groupe ou la caisse de la guilde.': 'Invalid payer: a character, the party or the guild treasury.',
  'Part du butin invalide.': 'Invalid loot share.', 'Trop de suivants dans cette campagne (200 au plus) : retire les anciens.': 'Too many followers in this campaign (at most 200): remove old ones.',
  'Seuls le MJ et le joueur qui le contrôle changent ce suivant.': 'Only the GM and the player who controls this follower can change it.',
  'Seuls le MJ et le joueur qui contrôle ce suivant le modifient.': 'Only the GM and the player who controls this follower can change it.', 'Un invité ne modifie rien.': 'Guests cannot change anything.',
  'Seuls le MJ et le joueur qui le contrôle l’inscrivent au combat.': 'Only the GM and the player who controls it can add it to the combat.',
  'Ce suivant ne peut pas combattre (hors de service ou à 0 PV).': 'This follower cannot fight (out of service or at 0 HP).', 'Ce suivant est déjà dans le combat.': 'This follower is already in the combat.',
  'Personne à qui demander ce paiement : inscris des personnages à l’expédition ou choisis un payeur.': 'Nobody to ask for this payment: sign characters up for the expedition or choose a payer.',
  'Trop de demandes de paiement en attente pour ce suivant.': 'Too many pending payment requests for this follower.', 'Rien à payer : le salaire de ce suivant est nul.': 'Nothing to pay: this follower’s wage is zero.',
  'Demande de paiement introuvable.': 'Payment request not found.', 'Seul le joueur à qui elle est adressée répond à cette demande.': 'Only the player it is addressed to can answer this request.',
  'Cette demande de paiement est déjà réglée.': 'This payment request is already settled.', 'Seul le MJ solde les suivants.': 'Only the GM settles the followers.',
  'Ce butin est déjà partagé : rouvre-le d’abord.': 'This loot is already shared: reopen it first.', 'Un suivant mort ne se réengage pas.': 'A dead follower cannot be hired again.',
  'Ce suivant est déjà engagé.': 'This follower is already hired.', 'Proposition introuvable.': 'Suggestion not found.',
  'Le moral des suivants est une règle maison éteinte : le MJ l’allume dans les réglages des suivants.': 'Follower morale is a house rule that is turned off: the GM turns it on in the follower settings.',
  'Un suivant s’engage depuis l’écran Suivants.': 'Followers are hired from the Followers screen.', 'Un suivant se modifie depuis l’écran Suivants.': 'Followers are edited from the Followers screen.',
  'Réglages des suivants invalides.': 'Invalid follower settings.',
  // 2.10 : journal de toutes les versions dans l'aide
  'Version introuvable.': 'Version not found.',
  // fiches des versions de 2014 (2.10, T4)
  'Cette version de règles utilise le moteur 2024 : pas de création classique.': 'This rules version uses the 2024 engine: no classic creation.',
  'Réglage « dons de la version » : oui ou non attendu.': 'The “feats of the rules version” setting must be yes or no.',
  // temps réel v2 : présence et gestes en direct (2.13, BK1)
  'Un invité n’apparaît pas dans la présence.': 'Guests do not appear in presence.', 'Onglet invalide.': 'Invalid tab.', 'Écran invalide.': 'Invalid screen.', 'Jeton invalide.': 'Invalid token.',
  // wiki écrit à plusieurs en direct (3.1, lot 6, BK8)
  'Lecture seule.': 'Read only.', 'Cet élément se modifie depuis son propre écran.': 'This item is edited from its own screen.',
  'Tu peux modifier cet élément, mais pas à plusieurs en direct.': 'You can edit this item, but not live with others.',
  'Éditeur invalide.': 'Invalid editor.', 'Curseur invalide.': 'Invalid cursor.', 'Éditeur déjà pris.': 'Editor already taken.',
  'Trop d’éditeurs sur cet élément.': 'Too many editors on this item.', 'Trop d’opérations d’un coup.': 'Too many operations at once.',
  'Texte trop long.': 'Text too long.', 'Le document a été recréé : reprends-le.': 'The document was recreated: reload it.',
  // combat en direct (3.0, lot 4 : tour de monstre en un geste, réactions hors tour)
  'Le combat change trop vite : réessaie.': 'The combat is changing too fast: try again.',
  'Ce combattant n’est pas une créature du meneur.': 'This combatant is not one of the leader’s creatures.',
  'Pas de bloc de stats pour cette créature : lie-la à un monstre du SRD ou du contenu maison.': 'No stat block for this creature: link it to an SRD or homebrew monster.',
  'Action introuvable dans le bloc de stats.': 'Action not found in the stat block.', 'Une créature ne s’attaque pas elle-même.': 'A creature does not attack itself.',
  'Plus d’emplacement de ce niveau.': 'No slot of this level left.',
  'Geste introuvable (trop ancien ou déjà annulé).': 'Gesture not found (too old or already undone).',
  'Seulement les créatures du meneur (avec des PV).': 'Only the leader’s creatures (with hit points).',
  'Coup introuvable (annulé par le meneur ?).': 'Hit not found (undone by the leader?).', 'Coup déjà subi.': 'Hit already taken.', 'Déjà répondu.': 'Already answered.',
  'Réaction inconnue pour cette proposition.': 'Unknown reaction for this offer.', 'Proposition introuvable ou expirée.': 'Offer not found or expired.',
  'Seul le joueur de ce personnage peut répondre.': 'Only this character’s player can answer.', 'Trop tard : la proposition a expiré.': 'Too late: the offer has expired.',
  'Ce sort est déjà résolu.': 'This spell is already resolved.', 'Effet déjà appliqué : corrige les PV à la main.': 'Effect already applied: fix the hit points by hand.',
  // chuchotements et réactions du fil (3.0, lot 4, JO4)
  'Un chuchotement réunit de 2 à 4 membres, toi compris.': 'A whisper brings together 2 to 4 members, you included.',
  'Participant inconnu : seuls les joueurs et les MJ de la campagne chuchotent.': 'Unknown participant: only the campaign’s players and GMs can whisper.',
  'Trop de chuchotements pendant cette session.': 'Too many whispers during this session.', 'Ce chuchotement est plein : commences-en un autre.': 'This whisper is full: start another one.',
  'Aucune session en cours : on chuchote pendant la session.': 'No session in progress: whispers happen during the session.',
  'Un invité ne chuchote pas.': 'Guests cannot whisper.', 'Chuchotement introuvable.': 'Whisper not found.',
  'Un invité ne réagit pas.': 'Guests cannot react.', 'Ligne du fil introuvable.': 'Feed line not found.', 'Réaction inconnue.': 'Unknown reaction.',
  // journal de la fiche et frise (3.1, lot 5, BK4 et JO5)
  'Seuls le joueur de ce personnage et le MJ voient sa frise.': 'Only this character’s player and the GM can see its timeline.',
  'Moment introuvable dans la frise.': 'Moment not found in the timeline.', 'La fiche n’a pas encore d’histoire à cette date.': 'The sheet has no history yet at this date.',
  'Le joueur ne te montre que l’état de ce personnage.': 'The player only shows you this character’s status.', 'Cet état n’est plus gardé.': 'This state is no longer kept.',
  'Ce moment n’est plus gardé en détail : choisis-en un plus récent.': 'This moment is no longer kept in detail: choose a more recent one.',
  'Rien à rétablir : la fiche a changé depuis l’annulation.': 'Nothing to redo: the sheet has changed since the undo.',
  // objets non identifiés (3.1, lot 5, JO11)
  'Objet inconnu introuvable.': 'Unknown item not found.', 'Décris le vrai objet (item).': 'Describe the real item (item).', 'Objet invalide.': 'Invalid item.',
  'Trop d’objets inconnus en attente dans cette campagne.': 'Too many unknown items waiting in this campaign.', 'Objet inconnu non posé.': 'Unknown item not placed.',
  'Objet déjà identifié.': 'Item already identified.', 'L’objet a changé de sac : réessaie.': 'The item has changed bags: try again.',
  'Le MJ n’a pas ouvert ce moyen d’identifier cet objet.': 'The GM has not opened this way of identifying this item.',
  'Ce moyen n’est pas ouvert pour cet objet.': 'This way is not open for this item.',
  'L’objet n’est plus dans un sac (jeté, vendu ou en cours de don).': 'The item is no longer in a bag (dropped, sold or being given).',
  // cosmétiques gagnés en jouant (3.1, lot 5, VP39)
  'Seul le joueur de ce personnage choisit sa vitrine.': 'Only this character’s player chooses its showcase.',
  'Ce cosmétique n’est pas encore débloqué dans cette campagne.': 'This cosmetic is not unlocked in this campaign yet.',
  'Seul le MJ crée un titre maison.': 'Only the GM creates a custom title.', 'Seul le MJ accorde un titre maison.': 'Only the GM grants a custom title.',
  'Titre introuvable.': 'Title not found.',
  // 3.1 (lot 6, monde-atlas) : « pendant ce temps… » (MJ4), atlas (MJ5), documents à révéler par morceaux (MJ10)
  'Seul le MJ prépare « Pendant ce temps… ».': 'Only the GM prepares “Meanwhile…”.',
  'Règle d’abord le temps de jeu (Temps et voyage) : « Pendant ce temps… » compte les jours écoulés.': 'Set the game time first (Time and travel): “Meanwhile…” counts the days that went by.',
  'Ce « pendant ce temps… » n’existe plus.': 'This “meanwhile…” no longer exists.',
  'Seul le MJ qui a préparé ce « pendant ce temps… » le publie.': 'Only the GM who prepared this “meanwhile…” can publish it.',
  'Ce « pendant ce temps… » est déjà publié.': 'This “meanwhile…” is already published.',
  'Fiche liée introuvable.': 'Linked entry not found.',
  'Document introuvable.': 'Document not found.',
  'Donne au moins une réponse attendue.': 'Give at least one accepted answer.',
  'Nature inconnue (lettre, carte ou énigme).': 'Unknown kind (letter, map or riddle).',
  'Donne un titre au document.': 'Give the document a title.',
  'Au moins deux morceaux.': 'At least two pieces.',
  'Image de morceau introuvable.': 'Piece image not found.',
  'Morceau introuvable.': 'Piece not found.',
  'Un document en morceaux suit ses morceaux : donne-les un par un.': 'A document in pieces follows its pieces: give them one by one.',
  'Joueur inconnu dans cette campagne.': 'Unknown player in this campaign.',
  'À qui ? (toute la table, certains joueurs, ou le garder).': 'To whom? (the whole table, some players, or keep it).',
  'Ce document n’est pas une énigme.': 'This document is not a riddle.',
  'Propose une réponse.': 'Give an answer.',
  'Morceau sans image.': 'This piece has no image.',
  'Au plus 12 morceaux.': 'At most 12 pieces.',
  'Trop de propositions : réessaie dans un moment.': 'Too many attempts: try again in a moment.',
  'Un document en morceaux reste un document.': 'A document in pieces stays a document.',
  // 3.2 (lot 8, chantier administration-deleguee) : rôles délégués (AD4), demandes d'accès (AD7), restauration ciblée (AD3),
  // données personnelles (AD8), identité de l'instance (AD10)
  'Un co-administrateur ne modifie pas le compte d’un administrateur.': 'A co-administrator cannot change an administrator’s account.',
  // 3.2 (AD3) : restauration ciblée
  'Cette sauvegarde ne contient pas de base de données.': 'This backup contains no database.',
  'Cette entrée n’est pas dans la sauvegarde.': 'This entry is not in the backup.',
  'La campagne de cette entrée n’existe plus : rends d’abord la campagne.': 'This entry’s campaign no longer exists: restore the campaign first.',
  'Le journal de la fiche ne remonte pas jusqu’à cette date.': 'The sheet’s log does not go back to that date.',
  'Ce personnage n’est pas dans la sauvegarde.': 'This character is not in the backup.',
  'La campagne de ce personnage n’existe plus : rends d’abord la campagne.': 'This character’s campaign no longer exists: restore the campaign first.',
  'Le joueur de ce personnage n’existe plus.': 'This character’s player no longer exists.',
  'Cette campagne n’est pas dans la sauvegarde.': 'This campaign is not in the backup.',
  'Date invalide.': 'Invalid date.',
  // 3.2 (AD8) : données personnelles
  'Contact trop long (200 caractères au plus).': 'Contact too long (200 characters at most).',
  // 3.2 (AD10) : identité de l'instance
  'Identité de l’instance invalide.': 'Invalid instance identity.',
  'Tu ne peux pas changer tes propres rôles.': 'You cannot change your own roles.',
  'Ce compte est déjà administrateur : il a tous les droits.': 'This account is already an administrator: it has every right.',
  'Rôles invalides.': 'Invalid roles.',
  'Tu peux déjà créer tes campagnes.': 'You can already create your campaigns.',
  'Ta demande est déjà en attente.': 'Your request is already waiting.',
  'Trop de demandes ce mois-ci : attends la réponse de l’administrateur.': 'Too many requests this month: wait for the administrator’s answer.',
  'Demande introuvable ou déjà traitée.': 'Request not found or already answered.',
  'Demande introuvable.': 'Request not found.',
  'Cette demande a déjà été traitée.': 'This request was already answered.',
  'Ce compte est bloqué ou supprimé.': 'This account is blocked or deleted.',
  'Tu ne réponds pas à ta propre demande.': 'You cannot answer your own request.',
  // 3.2 (lot 9, souvenirs-saison) : rétrospective « La saison »
  'Année invalide.': 'Invalid year.',
  // 3.2 (lot 10, mj-carnet) : bibliothèque du MJ (MJ6)
  'Élément de bibliothèque introuvable.': 'Library item not found.',
  'Élément introuvable.': 'Item not found.',
  'Piège maison illisible.': 'Unreadable homebrew trap.',
  'Élément trop gros pour la bibliothèque.': 'Item too large for the library.',
  // 3.2 (lot 10, MJ7) : carnet de bord du MJ
  'Ce personnage n’est pas à ce joueur.': 'This character does not belong to that player.',
  'Joueur introuvable dans cette campagne.': 'Player not found in this campaign.',
  'Choisis le joueur qui a brillé.': 'Choose the player who shone.',
  'Écris quelques mots.': 'Write a few words.',
  'Marque du carnet introuvable.': 'Logbook mark not found.',
  'Ta bibliothèque garde 500 éléments au plus : retires-en d\'abord.': 'Your library keeps at most 500 items: remove some first.',
  'Ta bibliothèque est pleine (images) : retires-en une carte ou un portrait d’abord.': 'Your library is full (images): remove a map or a portrait first.',
  // 4.0 (chantier atelier-import) : babioles du MJ
  'Babioles du MJ invalides : une liste de textes (100 au plus) attendue.': 'Invalid GM trinkets: a list of texts (at most 100) is expected.',
  // 4.0 (chantier visuels) : visuels des fiches de règles
  'Identifiant de fiche invalide.': 'Invalid entry id.',
  'Source : une adresse https:// est attendue.': 'Source: an https:// address is expected.',
  'Une source demande un crédit (auteur ou ayant droit).': 'A source needs a credit (author or rights holder).',
  'Licence inconnue.': 'Unknown license.',
  'Un visuel est une image (PNG, JPEG, WebP, GIF ou AVIF).': 'A picture must be an image (PNG, JPEG, WebP, GIF or AVIF).',
  'Cette fiche a déjà un visuel.': 'This entry already has a picture.',
  'Tu as déjà 20 propositions en attente : attends la réponse du MJ.': 'You already have 20 suggestions waiting: wait for the GM’s answer.',
  'Seul le MJ gère les visuels des fiches.': 'Only the GM manages entry pictures.',
  'Visuel introuvable.': 'Picture not found.',
  'Ce visuel n’est plus affiché.': 'This picture is no longer shown.',
  'Cette proposition a déjà reçu une réponse.': 'This suggestion has already been answered.',
  'Réglage « visuels acceptés d’office » : oui ou non attendu.': 'Setting “accept pictures automatically”: yes or no expected.',
  // 4.0 (chantier musique) : compte Spotify lié, régie, playlists de campagne, YouTube sur l'écran de table
  'Spotify n’est pas configuré sur ce serveur.': 'Spotify is not set up on this server.',
  'Lie d’abord ton compte Spotify (Réglages → Musique).': 'Link your Spotify account first (Settings → Music).',
  'Les commandes de lecture demandent un compte Spotify Premium.': 'Playback controls need a Spotify Premium account.',
  'Aucun appareil Spotify actif : ouvre Spotify sur la télé ou l’enceinte, puis choisis-la ici.': 'No active Spotify device: open Spotify on the TV or speaker, then pick it here.',
  'Spotify a refusé l’accès : lie de nouveau ton compte (Réglages → Musique).': 'Spotify refused access: link your account again (Settings → Music).',
  'Spotify refuse ce compte : l’administrateur doit l’ajouter aux utilisateurs de son application Spotify.': 'Spotify refuses this account: the administrator must add it to the users of their Spotify app.',
  'Spotify reçoit trop de demandes : réessaie dans un instant.': 'Spotify is getting too many requests: try again in a moment.',
  'Spotify a refusé la demande.': 'Spotify refused the request.',
  'Spotify ne répond pas.': 'Spotify is not answering.',
  'Environnement d’essai : rien n’est envoyé à Spotify.': 'Test environment: nothing is sent to Spotify.',
  'Choisis d’abord la playlist de la campagne.': 'Choose the campaign playlist first.',
  'Aucune vidéo YouTube sur l’écran de table.': 'No YouTube video on the table screen.',
  'Appareil Spotify inconnu.': 'Unknown Spotify device.',
  'Lien Spotify invalide (playlist, album ou morceau).': 'Invalid Spotify link (playlist, album or track).',
  'Choisis un appareil Spotify.': 'Choose a Spotify device.',
  'Playlist Spotify inconnue.': 'Unknown Spotify playlist.',
  'Morceaux : de 1 à 10 à la fois.': 'Tracks: from 1 to 10 at a time.',
  'Lien YouTube invalide (vidéo ou playlist).': 'Invalid YouTube link (video or playlist).',
  // 4.0 (table-joueurs) : campagne tenue par les joueurs, personnages hors Grimoire, XP déclarée
  'Campagne tenue par les joueurs : pour donner la direction à un MJ, passe-la en mode normal (Réglages → Campagne).': 'Campaign run by the players: to hand it to a GM, switch it back to normal mode (Settings → Campaign).',
  'Campagne tenue par les joueurs : on n’y invite pas de MJ (passe-la d’abord en mode normal).': 'Campaign run by the players: you cannot invite a GM (switch it back to normal mode first).',
  'La campagne doit garder au moins un organisateur.': 'The campaign must keep at least one organizer.',
  'Réservé aux organisateurs de la campagne.': 'Campaign organizers only.',
  // télécommande du conteur (après la 4.3.1)
  'Télécommande introuvable ou éteinte.': 'Remote not found or switched off.',
  'Cette télécommande est déjà tenue par un autre appareil : demande un nouveau lien à un organisateur.': 'This remote is already held by another device: ask an organizer for a new link.',
  'La télécommande du conteur sert aux campagnes tenues par les joueurs.': 'The storyteller’s remote is for campaigns run by the players.',
  'Trop de télécommandes en service : coupe d’abord une ancienne.': 'Too many remotes in use: switch an old one off first.',
  'Trop de gestes. Patiente un instant.': 'Too many actions. Wait a moment.',
  'Fiche introuvable : seuls un PNJ, un lieu, un document ou une carte publiés se montrent sur l’écran de table.': 'Entry not found: only a published NPC, place, handout or map can be shown on the table screen.',
  'Seul un joueur peut organiser la campagne.': 'Only a player can organize the campaign.',
  'Au plus 10 organisateurs.': 'At most 10 organizers.',
  'La campagne a déjà un MJ sur le Grimoire.': 'The campaign already has a GM on the Grimoire.',
  'La campagne est déjà tenue par les joueurs.': 'The campaign is already run by the players.',
  'Choisis un joueur de la campagne comme organisateur.': 'Choose a player of the campaign as organizer.',
  'Image introuvable.': 'Image not found.',
  'Un invité ne modifie pas les personnages de la table.': 'A guest cannot edit the table’s characters.',
  'Seul celui qui a déclaré cette XP (ou un organisateur) la retire.': 'Only whoever declared this XP (or an organizer) can remove it.',
  // 4.0 (table-joueurs-2) : après la session (repérage des noms, création en lot, journal)
  'Réservé aux membres qui écrivent dans la campagne.': 'Only members who write in the campaign can do this.',
  'Liste de pages attendue.': 'A list of pages is expected.',
  'Rien à créer ni à ajouter au journal.': 'Nothing to create or to add to the journal.',
  'Tu ne peux pas écrire dans le journal de cette session.': 'You cannot write in this session’s journal.',
  'Cette session est en cours : termine-la d’abord (son résumé remplace le journal).': 'This session is live: end it first (its summary replaces the journal).',
  // 4.0 (lot E, immersion-scenes) : scène illustrée, réglages d'immersion
  'Réglages d’immersion invalides.': 'Invalid immersion settings.',
  'Aucune scène montrée.': 'No scene is being shown.',
  'Commence d’abord cette scène dans le plan de session : seule la scène en cours se montre à la table.': 'Start this scene in the session plan first: only the current scene can be shown to the table.',
  'Cette scène n’a pas d’image : ajoute-en une dans le plan de session, ou publie le portrait de son lieu.': 'This scene has no image: add one in the session plan, or publish its place’s portrait.',
  'Image introuvable : choisis une image (PNG, JPEG, WebP, GIF ou AVIF) envoyée dans la campagne.': 'Image not found: choose an image (PNG, JPEG, WebP, GIF or AVIF) uploaded to the campaign.',
  // 4.3 (plans-peuples) : peupler un donjon, zones qui réagissent, remplir les Marches
  'Peupler : seulement une carte de souterrain quadrillée (donjon, grotte).': 'Populate: only a gridded underground map (dungeon, cave).',
  'Graine : lettres et chiffres, 32 au plus.': 'Seed: letters and digits, 32 at most.',
  'Milieu inconnu.': 'Unknown setting.',
  'Aucune salle à peupler sur cette carte.': 'No room to populate on this map.',
  'Aucun brouillon : peuple d’abord le donjon.': 'No draft: populate the dungeon first.',
  'Rencontre : quatre lignes au plus.': 'Encounter: four lines at most.',
  'Monstre inconnu.': 'Unknown monster.',
  'Le plan a changé depuis le tirage : peuple-le à nouveau.': 'The plan changed since the draw: populate it again.',
  'Remplir les Marches : seulement une carte de région quadrillée.': 'Fill the Marches: only a gridded region map.',
  'Choisis au moins un lieu.': 'Pick at least one place.',
  // 4.3 (Bureau des scribes) : file des travaux d'écriture et pack de compétences Claude
  'Travail introuvable.': 'Job not found.',
  'Un invité ne demande pas de travail d’écriture.': 'A guest doesn’t request writing jobs.',
  'Seule une page publiée au groupe va dans la file : le Claude d’un autre membre ne lit que ce que voit le groupe.': 'Only a page published to the group can go in the queue: another member’s Claude only reads what the group sees.',
  'Un résumé de session se demande pour une session.': 'A session summary can only be requested for a session.',
  'Cette page ne se traduit pas par la file des travaux.': 'This page can’t be translated through the job queue.',
  'Cette session n’a pas encore commencé : rien à résumer.': 'This session hasn’t started yet: there is nothing to sum up.',
  'Ce travail est déjà dans la file.': 'This job is already in the queue.',
  'Un invité ne prend pas de travail d’écriture.': 'A guest doesn’t take writing jobs.',
  'Cette page n’est plus publiée au groupe : le travail ne peut plus être pris.': 'This page is no longer published to the group: the job can no longer be taken.',
  'Ce travail est déjà pris par un autre membre.': 'Another member has already taken this job.',
  'Ce travail n’est plus libre.': 'This job is no longer open.',
  'Seul le membre qui a pris ce travail rend sa proposition.': 'Only the member who took this job can submit its proposal.',
  'Ce travail n’a pas de proposition à accepter.': 'This job has no proposal to accept.',
  'Tu peux lire cette page, mais pas la modifier : un membre qui le peut acceptera la proposition.': 'You can read this page but not change it: a member who can will accept the proposal.',
  'Ce travail est déjà tranché.': 'This job has already been decided.',
  'Seuls le demandeur et les membres qui peuvent modifier la page refusent ce travail.': 'Only the requester and the members who can change the page can refuse this job.',
  'Compétence introuvable.': 'Skill not found.',
};
/** Raisons d'une opération refusée de l'édition à plusieurs (shared/coedition.js, opValide et appliquer). */
const COEDIT_RAISONS = {
  'opération illisible': 'unreadable operation', 'effacement illisible': 'unreadable deletion', 'effacement trop grand': 'deletion too large',
  'insertion illisible': 'unreadable insertion', 'site étranger': 'foreign site', 'identifiants déjà pris': 'identifiers already taken',
  'origine inconnue': 'unknown origin', 'caractère inconnu': 'unknown character',
};
/** Raisons d'échec du client SMTP (server/lib/smtp.js), pour le courriel d'essai de l'administrateur. */
/** @type {[RegExp, (m: RegExpMatchArray) => string][]} */
const SMTP_EN = [
  [/^Connexion impossible au serveur de courriel \((.+)\)\.$/, (m) => `Cannot connect to the mail server (${m[1]}).`],
  [/^Le serveur de courriel ne répond pas \(délai dépassé\)\.$/, () => 'The mail server does not answer (timed out).'],
  [/^Envoi trop long : abandonné\.$/, () => 'Sending took too long: given up.'],
  [/^Connexion fermée par le serveur de courriel\.$/, () => 'The mail server closed the connection.'],
  [/^Chiffrement refusé \((.+)\)\.$/, (m) => `Encryption refused (${m[1]}).`],
  [/^Le serveur de courriel ne propose pas STARTTLS : .+$/s, () => 'The mail server does not offer STARTTLS: use smtps:// (port 465), or add ?tls=off for a local relay without encryption.'],
  [/^Adresse d’expéditeur invalide \(MAIL_FROM\)\.$/, () => 'Invalid sender address (MAIL_FROM).'],
  [/^Adresse invalide\.$/, () => 'Invalid address.'],
  [/^SMTP_URL .+$/s, (m) => m[0].replace('illisible', 'cannot be read').replace('doit commencer par', 'must start with').replace('hôte manquant', 'missing host').replace('attendu', 'expected').replace('utilisateur', 'user').replace('motdepasse', 'password').replace('hôte', 'host')],
  [/^(Accueil du serveur|EHLO|STARTTLS|Authentification|Expéditeur refusé|Destinataire refusé|DATA|Message refusé) : (.+)$/s, (m) => `${{ 'Accueil du serveur': 'Server greeting', Authentification: 'Authentication', 'Expéditeur refusé': 'Sender refused', 'Destinataire refusé': 'Recipient refused', 'Message refusé': 'Message refused' }[m[1]] || m[1]}: ${m[2]}`],
];
const smtpEn = (s) => { for (const [re, fn] of SMTP_EN) { const m = String(s).match(re); if (m) return fn(m); } return s; };
const PATTERNS = [
  // 4.0 (chantier atelier-import) : sous-classe maison (ressources, table de sorts)
  [/^Ressource « (.+) » : maximum illisible \(un nombre, pb, level, une caractéristique comme wis, ou des paliers 3:1, 7:2\)\.$/s, (m) => `Resource “${m[1]}”: unreadable maximum (a number, pb, level, an ability such as wis, or steps 3:1, 7:2).`],
  [/^Champ « (.+) » : 12 sorts au plus par niveau\.$/, (m) => `Field “${m[1]}”: at most 12 spells per level.`],
  // 3.2 (lot 10, MJ7) : carnet de bord du MJ
  [/^Le carnet garde (\d+) marques par session au plus\.$/, (m) => `The logbook keeps at most ${m[1]} marks per session.`],
  [/^Le carnet garde (\d+) marques ouvertes au plus : marque-en d’abord comme faites\.$/, (m) => `The logbook keeps at most ${m[1]} open marks: mark some as done first.`],
  // 3.2 (lot 9, JO8 à JO10) : prétirés, notes vocales de session, sondages entre deux sessions
  [/^Note vocale trop lourde \((\d+) Mo au plus\)\.$/, (m) => `Voice note too large (at most ${m[1]} MB).`],
  [/^Durée invalide : (\d+) minutes au plus\.$/, (m) => `Invalid duration: at most ${m[1]} minutes.`],
  [/^Déjà (\d+) notes vocales pour cette session : supprimes-en une\.$/, (m) => `Already ${m[1]} voice notes for this session: delete one.`],
  [/^(.+) joue ce prétiré : reprends-le d’abord\.$/s, (m) => `${m[1]} plays this pregenerated character: take it back first.`],
  [/^Déjà (\d+) sondages ouverts entre deux sessions : attends la fin de l’un d’eux ou ferme-le\.$/, (m) => `Already ${m[1]} polls open between sessions: wait for one to end or close it.`],
  // 3.2 (lot 8, SV10) : place maximale par membre
  [/^Ta place pour les fichiers est épuisée : ([\d,]+) Mo utilisés sur (\d+) Mo\. .+$/s, (m) => `Your file storage is full: ${m[1].replace(',', '.')} MB used of ${m[2]} MB. Delete files or ask the administrator for more space.`],
  // modules activables (2.6, A14) : nom du module traduit d'après le catalogue (shared/modules.js)
  [/^Module « (.+) » désactivé dans cette campagne : le MJ peut le réactiver dans Réglages → Modules\.$/, (m) => offMessageEn(m[1])],
  // pièges (2.5, M8)
  // combat en direct (3.0, lot 4)
  [/^Choisis entre 1 et (\d+) (cibles|créatures)\.$/, (m) => `Pick between 1 and ${m[1]} ${m[2] === 'cibles' ? 'targets' : 'creatures'}.`],
  [/^(.+) : pas encore rechargée\.$/, (m) => `${m[1]}: not recharged yet.`],
  [/^Pièges maison : (\d+) au plus par campagne\.$/, (m) => `Homebrew traps: at most ${m[1]} per campaign.`],
  [/^Pièges posés : (\d+) au plus par carte\.$/, (m) => `Placed traps: at most ${m[1]} per map.`],
  [/^Peupler : (\d+) salles au plus\.$/, (m) => `Populate: at most ${m[1]} rooms.`], // 4.3 (plans-peuples)
  [/^Piège maison : (\d+) (tests|tranches|états) au plus\.$/, (m) => `Homebrew trap: at most ${m[1]} ${{ tests: 'checks', tranches: 'level bands', états: 'conditions' }[m[2]]}.`],
  [/^Tranche (\d+) : liste de dégâts attendue\.$/, (m) => `Level band ${m[1]}: a list of damage is expected.`],
  [/^Tranche (\d+) : (\d+) lignes de dégâts au plus\.$/, (m) => `Level band ${m[1]}: at most ${m[2]} damage lines.`],
  [/^Tranche (\d+) : niveaux de 1 à 20 \(du plus petit au plus grand\)\.$/, (m) => `Level band ${m[1]}: levels from 1 to 20 (lowest first).`],
  [/^Champ « (.+) » obligatoire\.$/, (m) => `The ${f(m[1])} is required.`],
  [/^Champ « (.+) » : texte attendu\.$/, (m) => `The ${f(m[1])} must be text.`],
  [/^Champ « (.+) » trop court \((\d+) caractères minimum\)\.$/, (m) => `The ${f(m[1])} is too short (at least ${m[2]} characters).`],
  [/^Champ « (.+) » trop long \((\d+) caractères maximum\)\.$/, (m) => `The ${f(m[1])} is too long (at most ${m[2]} characters).`],
  [/^Valeur invalide pour « (.+) »\.$/, (m) => `Invalid value for ${f(m[1])}.`],
  // 3.1 (lot 7, BK6) : /api/v1
  [/^Requête invalide : (.+)\.$/, (m) => `Invalid request: ${m[1]}.`],
  [/^Ce jeton n’a pas la portée « (.+) »\.$/, (m) => `This token does not have the “${m[1]}” scope.`],
  [/^Champ « (.+) » : nombre entier entre (-?[\d.e+]+) et (-?[\d.e+]+) attendu\.$/, (m) => `The ${f(m[1])} must be a whole number between ${m[2]} and ${m[3]}.`],
  [/^Champ « (.+) » : objet attendu\.$/, (m) => `The ${f(m[1])} must be an object.`],
  [/^Champ « (.+) » trop volumineux\.$/, (m) => `The ${f(m[1])} is too large.`],
  [/^Action inconnue : (.+)\.$/, (m) => `Unknown action: ${m[1]}.`],
  [/^Au plus (\d+) sujets de (\d+) caractères par liste\.$/, (m) => `At most ${m[1]} topics of ${m[2]} characters per list.`],
  // butin pris (QA joueur J-36)
  [/^Il ne reste que (\d+) « (.+) » dans ce butin\.$/, (m) => `Only ${m[1]} “${m[2]}” left in this loot.`],
  [/^« (.+) » a déjà été pris par (.+)\.$/, (m) => `“${m[1]}” has already been taken by ${m[2]}.`],
  [/^« (.+) » a déjà été pris\.$/, (m) => `“${m[1]}” has already been taken.`],
  // marchand
  [/^Il ne reste que (\d+) « (.+) »\.$/, (m) => `Only ${m[1]} “${m[2]}” left.`],
  [/^« (.+) » est épuisé\.$/, (m) => `“${m[1]}” is sold out.`],
  [/^Valeur interdite : « (.+) »\.$/, (m) => `Forbidden value: "${m[1]}".`],
  [/^Fichier trop gros \((\d+) Mo maximum\)\.$/, (m) => `File too large (${m[1]} MB maximum).`],
  [/^Slack a refusé le message \((\d+)\)\.$/, (m) => `Slack rejected the message (${m[1]}).`],
  [/^Discord a refusé le message \((\d+)\)\.$/, (m) => `Discord rejected the message (${m[1]}).`],
  [/^La sauvegarde a échoué : (.+)$/s, (m) => `The backup failed: ${m[1]}`],
  [/^Champ « (.+) » : nombre entre (-?[\d.e+]+) et (-?[\d.e+]+) attendu\.$/, (m) => `The ${f(m[1])} must be a number between ${m[2]} and ${m[3]}.`],
  [/^Champ « (.+) » : (\d+) éléments au plus\.$/, (m) => `The ${f(m[1])} has at most ${m[2]} items.`],
  [/^Champ « (.+) » : liste de (\d+) éléments au plus\.$/, (m) => `The ${f(m[1])} must be a list of at most ${m[2]} items.`],
  // 4.2 (contenu-bilingue) : traduction d'une fiche maison
  [/^Champ « (.+) » : une traduction par élément de la fiche \((\d+) au plus\)\.$/, (m) => `Field “${m[1]}”: one translation per item of the sheet (at most ${m[2]}).`],
  [/^Réglage « fiches masquées » : (\d+) fiches au plus\.$/, (m) => `The “hidden entries” setting holds at most ${m[1]} entries.`],
  [/^Contenu maison : (\d+) fiches au plus par campagne\.$/, (m) => `Homebrew: at most ${m[1]} entries per campaign.`],
  [/^Import : (\d+) fiches au plus à la fois\.$/, (m) => `Import: at most ${m[1]} entries at a time.`],
  [/^Fiche n° (\d+) : (.+)$/s, (m) => `Entry #${m[1]}: ${tr(m[2], 'en')}`],
  // vues personnalisées
  [/^Vue trop volumineuse \((\d+) Ko au plus\)\.$/, (m) => `View too large (at most ${m[1]} KB).`],
  [/^Vue : (\d+) panneaux au plus\.$/, (m) => `View: at most ${m[1]} panels.`],
  [/^Vues proposées : (\d+) au plus, retire-en une d’abord\.$/, (m) => `Suggested views: at most ${m[1]}; remove one first.`],
  // dons (2.4, J4)
  [/^Déjà (\d+) dons en attente : attends leurs réponses\.$/, (m) => `Already ${m[1]} gifts waiting: wait for their answers.`],
  [/^Durée invalide : de (\d+) à (\d+) jours\.$/, (m) => `Invalid duration: from ${m[1]} to ${m[2]} days.`],
  [/^Montant invalide : prix de l’objet\.$/, () => 'Invalid amount: item price.'],
  [/^Montant invalide : coût\.$/, () => 'Invalid amount: cost.'],
  [/^Montant invalide : gain\.$/, () => 'Invalid amount: earnings.'],
  [/^Taille de case invalide : de 1 à (\d+) milles\.$/, (m) => `Invalid cell size: from 1 to ${m[1]} miles.`],
  [/^Route trop longue : (\d+) cases au plus\.$/, (m) => `Route too long: ${m[1]} cells at most.`],
  [/^Texte trop long : (\d+) caractères au plus\.$/, (m) => `Text too long: ${m[1]} characters at most.`],
  // wiki écrit à plusieurs (3.1, BK8) : raison venue de shared/coedition.js
  [/^Opération refusée : (.+)\.$/, (m) => `Operation refused: ${COEDIT_RAISONS[m[1]] || 'unreadable operation'}.`],
  [/^Opération sans origine connue \((.+)\) : reprends le document\.$/, (m) => `Operation without a known origin (${COEDIT_RAISONS[m[1]] || 'unknown'}): reload the document.`],
  [/^Liste invalide : (\d+) lignes au plus\.$/, (m) => `Invalid list: ${m[1]} lines at most.`],
  // MJ autonomes, quotas et cycle de vie des campagnes (2.6, A13 + A8)
  [/^Limite atteinte : (\d+) campagne\(s\) active\(s\) au plus\. Archive une campagne terminée ou demande à l’administrateur\.$/, (m) => `Limit reached: at most ${m[1]} active campaign(s). Archive a finished campaign or ask the administrator.`],
  [/^Limite de campagnes actives atteinte pour (.+) : archive une autre campagne ou demande à l’administrateur\.$/s, (m) => `Active campaign limit reached for ${m[1]}: archive another campaign or ask the administrator.`],
  [/^Place de la campagne épuisée : ([\d,]+) Mo utilisés sur (\d+) Mo\. Supprime des fichiers ou demande plus de place à l’administrateur\.$/, (m) => `Campaign storage full: ${m[1].replace(',', '.')} MB used out of ${m[2]} MB. Delete files or ask the administrator for more storage.`],
  [/^Les fichiers du modèle \(([\d,]+) Mo\) dépassent la place de la nouvelle campagne \((\d+) Mo\)\.$/, (m) => `The template's files (${m[1].replace(',', '.')} MB) exceed the new campaign's storage (${m[2]} MB).`],
  [/^Quota d’IA de la campagne atteint : (\d+) requêtes sur (\d+) aujourd’hui\. Réessaie demain, ajoute ta propre clé Anthropic ou demande à l’administrateur\.$/, (m) => `Campaign AI quota reached: ${m[1]} requests out of ${m[2]} today. Try again tomorrow, add your own Anthropic key or ask the administrator.`],
  [/^Quota d’IA de la campagne atteint : (\d+) requêtes sur (\d+) ce mois-ci\. Réessaie le mois prochain, ajoute ta propre clé Anthropic ou demande à l’administrateur\.$/, (m) => `Campaign AI quota reached: ${m[1]} requests out of ${m[2]} this month. Try again next month, add your own Anthropic key or ask the administrator.`],
  [/^(.+) est déjà MJ de cette campagne\.$/s, (m) => `${m[1]} is already a GM of this campaign.`],
  [/^Présentation trop longue : (\d+) caractères au plus\.$/, (m) => `Pitch too long: ${m[1]} characters at most.`],
  [/^Délai de purge : de (\d+) à (\d+) jours\.$/, (m) => `Purge delay: from ${m[1]} to ${m[2]} days.`],
  [/^Sauvegarde illisible : (.*)$/s, (m) => `Unreadable backup: ${m[1]}`],
  [/^Restauration annulée : la sauvegarde automatique a échoué \((.*)\)\.$/s, (m) => `Restore cancelled: the automatic backup failed (${tr(m[1], 'en')}).`],
  [/^Archive trop grosse : (\d+) Mo au plus \(réglage MAX_CAMPAIGN_IMPORT_MB du serveur\)\.$/, (m) => `Archive too large: ${m[1]} MB at most (server setting MAX_CAMPAIGN_IMPORT_MB).`],
  [/^Archive de campagne abîmée \(([a-z]+) : compte inconnu\)\.$/, (m) => `Damaged campaign archive (${m[1]}: unknown account).`],
  [/^Archive de campagne abîmée \(donnée trop volumineuse\)\.$/, () => 'Damaged campaign archive (value too large).'],
  [/^Archive de campagne abîmée \(([a-z]+)\)\.$/, (m) => `Damaged campaign archive (${m[1]}).`],
  [/^Archive de campagne trop volumineuse \(([a-z]+)\)\.$/, (m) => `Campaign archive too large (${m[1]}).`],
  [/^Fiche maison n° (\d+) : (.+)$/s, (m) => `Homebrew entry #${m[1]}: ${tr(m[2], 'en')}`],
  [/^Import impossible : (.+)$/s, (m) => `Import failed: ${tr(m[1], 'en')}`],
  [/^Nom trop long pour l'archive : (.+)$/s, (m) => `Name too long for the archive: ${m[1]}`],
  // suivi de l'IA et de son coût (2.8, A9)
  [/^Plafond mensuel d’IA de la campagne atteint : (\d+) requêtes sur (\d+) ce mois-ci\. Réessaie le mois prochain, ajoute ta propre clé Anthropic ou (demande au MJ|demande à l’administrateur)\.$/, (m) => `Campaign monthly AI cap reached: ${m[1]} requests out of ${m[2]} this month. Try again next month, add your own Anthropic key or ${m[3] === 'demande au MJ' ? 'ask the GM' : 'ask the administrator'}.`],
  [/^Plafond mensuel d’IA de la campagne atteint : environ ([\d,]+) \$ sur ([\d,]+) \$ ce mois-ci \(coût estimé\)\. Réessaie le mois prochain, ajoute ta propre clé Anthropic ou (demande au MJ|demande à l’administrateur)\.$/, (m) => `Campaign monthly AI cap reached: about $${m[1].replace(',', '.')} out of $${m[2].replace(',', '.')} this month (estimated cost). Try again next month, add your own Anthropic key or ${m[3] === 'demande au MJ' ? 'ask the GM' : 'ask the administrator'}.`],
  // suppression d'un compte (2.8, A10)
  [/^Tu es le seul MJ de (.+) : transmets d’abord la campagne à un autre membre \(Réglages → Campagne\) ou archive-la\.$/s, (m) => `You are the only GM of ${m[1].replace(/« ([^»]*) »/g, '“$1”')}: hand the campaign over to another member first (Settings → Campaign) or archive it.`],
  [/^Seul MJ de (.+) : transmets d’abord la campagne à un autre membre ou archive-la \(Campagnes du serveur\)\.$/s, (m) => `Only GM of ${m[1].replace(/« ([^»]*) »/g, '“$1”')}: hand the campaign over to another member first or archive it (Campaigns on this server).`],
  // ambiance sonore (2.9, M11)
  [/^Ambiance : (\d+) pistes au plus\.$/, (m) => `Ambience: at most ${m[1]} tracks.`],
  [/^Ambiances : (\d+) au plus par campagne\.$/, (m) => `Ambiences: at most ${m[1]} per campaign.`],
  // courriels et message à tous (2.7, A6 + A7)
  [/^Le courriel n’est pas parti : (.+)$/s, (m) => `The email was not sent: ${smtpEn(m[1])}`],
  [/^Message trop long : (\d+) caractères au plus\.$/, (m) => `Message too long: at most ${m[1]} characters.`],
  [/^Date de fin : (\d+) jours au plus\.$/, (m) => `End date: at most ${m[1]} days ahead.`],
  // schémas de domaine (2.13, BK3) : data d'une entrée ou fiche de personnage refusée, champ et raison
  [/^Données invalides \(([a-z_]+)\) : (.+) — (.+)\.$/s, (m) => `Invalid data (${m[1]}): ${m[2]} — ${raisonEn(m[3])}.`],
  [/^Fiche invalide : (.+) — (.+)\.$/s, (m) => `Invalid character sheet: ${m[1]} — ${raisonEn(m[2])}.`],
  // régie de l'écran de table (3.0, lot 4, MJ1)
  [/^La file de la régie garde (\d+) éléments au plus\.$/, (m) => `The control room queue holds at most ${m[1]} items.`],
  // 4.0 (table-joueurs-2) : après la session
  [/^Type inconnu : (.{1,20})\.$/s, (m) => `Unknown kind: ${m[1]}.`],
  [/^Au plus (\d+) pages à la fois\.$/, (m) => `At most ${m[1]} pages at a time.`],
  // 4.2 (traductions) : messages en gabarit encore rendus en français à un compte anglais (régie, ambiance)
  [/^Action : ([a-z, ]+)\.$/, (m) => `Action: ${m[1]}.`],
  [/^Minuteur : de 0 à (\d+) minutes\.$/, (m) => `Timer: from 0 to ${m[1]} minutes.`],
  [/^Déclencheur : ([a-z, ]+) ou rien\.$/, (m) => `Trigger: ${m[1]} or none.`],
  [/^Ta bibliothèque garde (\d+) éléments au plus : retires-en d'abord\.$/, (m) => `Your library keeps at most ${m[1]} items: remove some first.`],
  // 4.3 (Bureau des scribes)
  [/^La file garde (\d+) travaux ouverts au plus : attends qu’ils soient faits\.$/, (m) => `The queue holds at most ${m[1]} open jobs: wait until they are done.`],
];

/** Traduit un message du serveur dans la langue voulue (inchangé en français ou s'il est inconnu). */
export function tr(message, lang) {
  if (lang !== 'en' || !message) return message;
  if (EXACT[message]) return EXACT[message];
  for (const [re, fn] of PATTERNS) { const m = String(message).match(re); if (m) return fn(m); }
  return message;
}
export const KNOWN_MESSAGES = Object.keys(EXACT);
