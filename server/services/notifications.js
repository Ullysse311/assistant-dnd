// Notifications : en base (cloche), en temps réel (SSE au seul destinataire) et en push (si configuré et accepté)
import { newId, now } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { bad } from '../lib/errors.js';
import { missingText } from '../../shared/packing.js';
import { isArchived } from '../lib/archived.js';
import { moduleOfNotif } from '../../shared/modules.js';
import { moduleOn } from '../lib/modules.js';
import { sortieCoupee } from '../lib/essai.js';
import { FORMER_NAME } from '../../shared/compte.js';
import { channelOf } from '../../shared/notifs.js';

let webpush = null;
async function pushLib(ctx) {
  if (!ctx.config.vapidPublic || !ctx.config.vapidPrivate) return null;
  if (!webpush) {
    const m = await import('web-push');
    webpush = m.default?.setVapidDetails ? m.default : m;
    webpush.setVapidDetails(ctx.config.vapidSubject, ctx.config.vapidPublic, ctx.config.vapidPrivate);
  }
  return webpush;
}

// rappels d'expédition (services/reminders.js) : payload.reminder = 'tomorrow' | 'today' | 'soon', payload.time = 'HH:MM' ou null
const REMIND = {
  fr: (p) => ({ tomorrow: p.time ? `Expédition demain à ${p.time}` : 'Expédition demain', today: p.time ? `Expédition aujourd'hui à ${p.time}` : "Expédition aujourd'hui", soon: p.time ? `Départ à ${p.time} : c'est bientôt` : "Départ bientôt" })[p.reminder] || 'Expédition',
  en: (p) => ({ tomorrow: p.time ? `Expedition tomorrow at ${p.time}` : 'Expedition tomorrow', today: p.time ? `Expedition today at ${p.time}` : 'Expedition today', soon: p.time ? `Setting off at ${p.time}: coming up soon` : 'Setting off soon' })[p.reminder] || 'Expedition',
};

// 2.6 (M13) : MJ d'une sortie (services/gmteam.js, entries.js) ; date de fin d'un MJ invité (AAAA-MM-JJ) lisible
const dayOf = (d, lang) => { try { return new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return String(d || ''); } };
const EXP_GM = {
  fr: (p) => ({ title: { assigned: p.guest ? 'Tu es MJ invité d’une expédition' : 'Tu mènes une expédition', removed: 'Tu ne mènes plus cette expédition', signup: `Inscription : ${p.by || ''}`, signoff: `Désinscription : ${p.by || ''}` }[p.action] || 'Expédition', body: `${p.title || ''}${p.action === 'assigned' && p.guest && p.until ? ` · jusqu’au ${dayOf(p.until, 'fr')}` : ''}` }),
  en: (p) => ({ title: { assigned: p.guest ? 'You are the guest GM of an expedition' : 'You are running an expedition', removed: 'You are no longer running this expedition', signup: `Sign-up: ${p.by || ''}`, signoff: `Dropped out: ${p.by || ''}` }[p.action] || 'Expedition', body: `${p.title || ''}${p.action === 'assigned' && p.guest && p.until ? ` · until ${dayOf(p.until, 'en')}` : ''}` }),
};

const ALERT_TITLE = {
  fr: { raised: 'Alerte', worse: 'Alerte aggravée', ongoing: 'Toujours en défaut', resolved: 'Réglé', test: 'Essai' },
  en: { raised: 'Alert', worse: 'Alert worsened', ongoing: 'Still failing', resolved: 'Resolved', test: 'Test' },
};

const TEXT = {
  fr: {
    your_turn: (p) => ({ title: 'À toi de jouer !', body: `${p.name} — round ${p.round}` }),
    on_deck: (p) => ({ title: 'Tu es le prochain', body: `${p.name} — prépare ton action` }),
    revealed: (p) => ({ title: 'Révélation du MJ', body: p.title || 'Nouvelle information' }),
    gm_answer: (p) => ({ title: p.title ? `Réponse du MJ : ${p.title}` : 'Réponse du MJ', body: p.answer ? `« ${p.answer} »` : p.title || '' }),
    comment: (p) => ({ title: `${p.by} a commenté`, body: p.title || '' }),
    mention: (p) => ({ title: `${p.by} t'a mentionné`, body: p.title || '' }),
    expedition: (p) => ({ title: p.reminder ? REMIND.fr(p) : 'Expédition', body: `${p.title || ''}${p.missing?.length ? ` · Il manque encore : ${missingText(p.missing, 'fr')}` : ''}` }),
    session: (p) => ({ title: p.action === 'started' ? 'La session commence' : 'Session', body: p.title || '' }),
    gm_bonus: (p) => ({ title: p.action === 'removed' ? 'Bonus du MJ retiré' : 'Bonus accordé par le MJ', body: [p.name, p.title].filter(Boolean).join(' — ') }),
    // 2.0 (chantier H) : XP du MJ, montée de niveau aux jalons, chronique d'expédition
    // 4.0 (table-joueurs) : XP de groupe déclarée par un joueur (p.declared) : jamais « du MJ »
    xp_award: (p) => (p.declared ? { title: p.action === 'removed' ? `XP de groupe retirée par ${p.by || ''}` : p.levelUpAvailable ? `XP de groupe déclarée par ${p.by || ''} : montée de niveau possible` : `XP de groupe déclarée par ${p.by || ''}`, body: p.title || '' }
      : { title: p.action === 'removed' ? 'XP retirée par le MJ' : p.levelUpAvailable ? 'XP du MJ : montée de niveau possible' : 'XP accordée par le MJ', body: p.title || '' }),
    milestone: (p) => ({ title: 'Montée de niveau annoncée', body: p.title || '' }),
    chronicle: (p) => ({ title: p.action === 'published' ? 'Rapport d’expédition publié' : 'Tu es chroniqueur', body: p.action === 'published' ? [p.title, p.by].filter(Boolean).join(' — ') : p.title || '' }),
    init_call: (p) => ({ title: 'Lancez l’initiative !', body: p.name ? `${p.name} : saisis ton dé ou lance` : '' }),
    pause: (p) => ({ title: p.action === 'resumed' ? 'Reprise de la session' : 'Pause', body: p.title || '' }),
    recap: (p) => ({ title: 'Bilan de la session publié', body: p.title || '' }),
    // 3.2 (lot 9, VP14) : le MJ annonce la rétrospective « La saison »
    season: (p) => ({ title: p.year ? `La saison ${p.year} est prête` : 'La saison est prête', body: p.title || '' }),
    // 2.2.1 (lot « Serveur serein ») : alertes automatiques aux administrateurs (services/alerts.js), hors campagne
    admin_alert: (p) => ({ title: `${ALERT_TITLE.fr[p.action] || 'Alerte'} : ${p.label || ''}`, body: p.text || '' }),
    // 2.3 (lot « Soirée de jeu ») : le MJ demande un jet (services/rollrequests.js)
    // 4.3 (table-joueurs-complete) : jet annoncé par un organisateur d'une campagne entre joueurs (`by`)
    roll_request: (p) => ({ title: p.by ? `${p.by} annonce un jet` : 'Le MJ demande un jet', body: [p.name, [p.check?.en && p.check?.fr && p.check.en !== p.check.fr ? `${p.check.en} (${p.check.fr})` : p.check?.en || p.check?.fr, p.dc ? `DD ${p.dc}` : ''].filter(Boolean).join(' · ')].filter(Boolean).join(' : ') }),
    // 2.3 (M4) : carte X d'un membre, sans dire qui (services/safety.js)
    // 2.4 (M7) : événement programmé atteint par le temps de jeu (services/gameevents.js)
    game_event: (p) => ({ title: `Événement : ${p.title || ''}`, body: 'Le temps de jeu l’a atteint.' }),
    // 2.4 (J4) : « Donner à… » (services/gifts.js)
    // 2.4 (J1) : intermèdes entre les sorties (services/downtime.js)
    downtime: (p) => ({ title: { declared: `Intermède à valider : ${p.by} · ${p.title?.fr || ''}`, resumed: `Intermède à valider : ${p.by} · ${p.title?.fr || ''}`, done: `Intermède validé : ${p.title?.fr || ''}`, progress: `Intermède validé (en cours) : ${p.title?.fr || ''}`, rejected: `Intermède refusé : ${p.title?.fr || ''}` }[p.action] || 'Intermède', body: p.note || (['declared', 'resumed'].includes(p.action) ? `${p.days || 0} jour(s) de jeu.` : '') }),
    gift: (p) => ({ title: { offered: `${p.by} te donne : ${p.what?.fr || ''}`, accepted: `${p.by} a accepté : ${p.what?.fr || ''}`, declined: `${p.by} a refusé : ${p.what?.fr || ''}`, returned: `${p.by} t’a rendu : ${p.what?.fr || ''}` }[p.action] || 'Don', body: p.action === 'offered' ? `Pour ${p.name || ''} : accepte ou refuse dans le Grimoire.` : '' }),
    // 2.9 (M12) : suivants et mercenaires (services/followers.js) : paiement demandé, payé ou refusé, suivant confié
    follower: (p) => ({ title: { pay: `Salaire à payer : ${p.name || ''} · ${p.amount?.fr || ''}`, paid: `${p.by} a payé ${p.name || ''} : ${p.amount?.fr || ''}`, refused: `${p.by} refuse de payer ${p.name || ''}`, entrusted: `Tu contrôles ${p.name || ''}` }[p.action] || 'Suivant', body: p.action === 'pay' ? `De la bourse de ${p.char || ''} : accepte ou refuse dans le Grimoire.` : p.action === 'entrusted' ? `Confié par ${p.by || ''} : au combat et sur le plateau.` : '' }),
    // 4.2.1 : `table` (campagne tenue par les joueurs) : l'avis va à toute la table, qui prévient le MJ hors Grimoire
    safety_x: (p) => ({ title: 'Carte X à la table', body: `${p.paused ? 'Quelqu’un a besoin qu’on change de direction. La session est en pause.' : 'Quelqu’un a besoin qu’on change de direction, sans en parler.'}${p.table ? ' Préviens le MJ, sans chercher qui.' : ''}` }),
    // 2.6 (A8) : campagne transmise à un nouveau MJ (services/lifecycle.js)
    campaign_transferred: (p) => ({ title: `Tu mènes maintenant « ${p.campaign || ''} »`, body: p.by ? `${p.by} t’a transmis la campagne : tu en es le MJ.` : 'La campagne t’a été transmise : tu en es le MJ.' }),
    // 4.0 (table-joueurs) : le MJ passe la campagne aux joueurs (services/tablejoueurs.js)
    campaign_players: (p) => ({ title: `« ${p.campaign || ''} » est maintenant tenue par les joueurs`, body: p.by ? `${p.by} a passé la campagne aux joueurs : chacun peut tenir le journal, la date, le butin et l’XP.` : 'Chacun peut tenir le journal, la date, le butin et l’XP.' }),
    // 2.6 (M13) : MJ d'une sortie, passation après la sortie (aux autres MJ)
    exp_gm: EXP_GM.fr,
    handover: (p) => ({ title: `Passation de ${p.by || 'un MJ'}`, body: p.title || '' }),
    // 2.7 (A4) : un administrateur a réinitialisé la double authentification du compte (hors campagne)
    access_request: (p) => ({ title: `Demande d’accès : ${p.by || ''}`, body: `Veut héberger « ${p.campaign || ''} » sur ce Grimoire.` }),
    app_feedback: (p) => ({ title: `Souci signalé par ${p.by || '?'}`, body: p.text || '' }), // 4.3 (rail) : aux administrateurs
    access_answer: (p) => ({ title: p.accepted ? 'Ta demande d’accès est acceptée' : 'Ta demande d’accès est refusée', body: p.reply || (p.accepted ? `Tu peux créer ${p.max || 1} campagne(s).` : '') }),
    // 3.2 (JO8) : prétiré pris ou rendu (aux MJ)
    pregen: (p) => ({ title: p.action === 'returned' ? `${p.by || '?'} a rendu ${p.name || ''}` : `${p.by || '?'} joue ${p.name || ''}`, body: p.action === 'returned' ? 'Le prétiré est de nouveau libre.' : 'Prétiré pris pour la session.' }),
    // 4.1 : contenu maison créé par un joueur pour son personnage (aux MJ ou aux organisateurs)
    homebrew_player: (p) => ({ title: p.count > 1 ? `${p.by || '?'} a ajouté ${p.count} fiches maison` : `${p.by || '?'} a ajouté « ${p.name?.fr || p.name?.n || ''} »`, body: 'Contenu maison créé pour son personnage : relis-le dans les Règles.' }),
    // 3.2 (JO10) : sondage entre deux soirées posé, puis son résultat (services/polls.js ; jamais de nom de votant)
    poll: (p) => (p.action === 'closed'
      ? { title: `Sondage clos : ${p.title || ''}`, body: p.total ? (p.winners?.length > 1 ? `Égalité : ${p.winners.join(', ')}` : `« ${p.winners?.[0] || ''} » l’emporte`) + ` (${p.total} vote${p.total > 1 ? 's' : ''})` : 'Aucun vote.' }
      : { title: `Sondage de ${p.by || '?'} : ${p.title || ''}`, body: 'À voter avant la prochaine session.' }),
    // 4.0 (chantier visuels) : visuel d'une fiche proposé par un joueur (aux MJ), accepté ou refusé (au joueur)
    visual: (p) => { const n = p.name?.fr || p.name?.en || ''; return { title: { proposed: `Visuel proposé par ${p.by || '?'} : ${n}`, auto: `Visuel ajouté par ${p.by || '?'} : ${n}`, accepted: `Ton visuel est accepté : ${n}`, refused: `Ton visuel est refusé : ${n}` }[p.action] || 'Visuel', body: p.action === 'refused' ? (p.reason ? `Motif : ${p.reason}` : '') : p.action === 'proposed' ? 'À accepter ou refuser dans les Règles.' : '' }; },
    mfa_reset: (p) => ({ title: 'Double authentification réinitialisée', body: `${p.by ? `${p.by} a retiré` : 'L’administrateur a retiré'} ton appli d’authentification, tes codes de secours et tes clés d’accès. Réactive-les dans Réglages → Connexion et sécurité.` }),
  },
  en: {
    your_turn: (p) => ({ title: 'Your turn!', body: `${p.name} — round ${p.round}` }),
    on_deck: (p) => ({ title: 'You’re up next', body: `${p.name} — get your action ready` }),
    revealed: (p) => ({ title: 'GM reveal', body: p.title || 'New information' }),
    gm_answer: (p) => ({ title: p.title ? `The GM answered: ${p.title}` : 'The GM answered', body: p.answer ? `“${p.answer}”` : p.title || '' }),
    comment: (p) => ({ title: `${p.by} commented`, body: p.title || '' }),
    mention: (p) => ({ title: `${p.by} mentioned you`, body: p.title || '' }),
    expedition: (p) => ({ title: p.reminder ? REMIND.en(p) : 'Expedition', body: `${p.title || ''}${p.missing?.length ? ` · Still missing: ${missingText(p.missing, 'en')}` : ''}` }),
    session: (p) => ({ title: p.action === 'started' ? 'The session is starting' : 'Session', body: p.title || '' }),
    gm_bonus: (p) => ({ title: p.action === 'removed' ? 'GM bonus removed' : 'Bonus granted by the GM', body: [p.name, p.title].filter(Boolean).join(' — ') }),
    xp_award: (p) => (p.declared ? { title: p.action === 'removed' ? `Group XP removed by ${p.by || ''}` : p.levelUpAvailable ? `Group XP declared by ${p.by || ''}: you can level up` : `Group XP declared by ${p.by || ''}`, body: p.title || '' }
      : { title: p.action === 'removed' ? 'XP removed by the GM' : p.levelUpAvailable ? 'XP from the GM: you can level up' : 'XP granted by the GM', body: p.title || '' }),
    milestone: (p) => ({ title: 'Level up announced', body: p.title || '' }),
    chronicle: (p) => ({ title: p.action === 'published' ? 'Expedition report published' : 'You are the chronicler', body: p.action === 'published' ? [p.title, p.by].filter(Boolean).join(' — ') : p.title || '' }),
    init_call: (p) => ({ title: 'Roll initiative!', body: p.name ? `${p.name}: enter your die or roll` : '' }),
    pause: (p) => ({ title: p.action === 'resumed' ? 'Back to the game' : 'Break', body: p.title || '' }),
    recap: (p) => ({ title: 'Session recap published', body: p.title || '' }),
    season: (p) => ({ title: p.year ? `The ${p.year} season is ready` : 'The season is ready', body: p.title || '' }),
    admin_alert: (p) => ({ title: `${ALERT_TITLE.en[p.action] || 'Alert'}: ${p.label || ''}`, body: p.text || '' }),
    roll_request: (p) => ({ title: p.by ? `${p.by} calls for a roll` : 'The GM asks for a roll', body: [p.name, [p.check?.en, p.check?.en && p.dc ? `DC ${p.dc}` : ''].filter(Boolean).join(' · ')].filter(Boolean).join(': ') }),
    game_event: (p) => ({ title: `Event: ${p.title || ''}`, body: 'Game time has reached it.' }),
    downtime: (p) => ({ title: { declared: `Downtime to review: ${p.by} · ${p.title?.en || ''}`, resumed: `Downtime to review: ${p.by} · ${p.title?.en || ''}`, done: `Downtime approved: ${p.title?.en || ''}`, progress: `Downtime approved (in progress): ${p.title?.en || ''}`, rejected: `Downtime declined: ${p.title?.en || ''}` }[p.action] || 'Downtime', body: p.note || (['declared', 'resumed'].includes(p.action) ? `${p.days || 0} game day(s).` : '') }),
    gift: (p) => ({ title: { offered: `${p.by} gives you: ${p.what?.en || ''}`, accepted: `${p.by} accepted: ${p.what?.en || ''}`, declined: `${p.by} declined: ${p.what?.en || ''}`, returned: `${p.by} gave back: ${p.what?.en || ''}` }[p.action] || 'Gift', body: p.action === 'offered' ? `For ${p.name || ''}: accept or decline in the Grimoire.` : '' }),
    follower: (p) => ({ title: { pay: `Wages to pay: ${p.name || ''} · ${p.amount?.en || ''}`, paid: `${p.by} paid ${p.name || ''}: ${p.amount?.en || ''}`, refused: `${p.by} refuses to pay ${p.name || ''}`, entrusted: `You control ${p.name || ''}` }[p.action] || 'Follower', body: p.action === 'pay' ? `From ${p.char || ''}’s purse: accept or decline in the Grimoire.` : p.action === 'entrusted' ? `Entrusted by ${p.by || ''}: in combat and on the board.` : '' }),
    safety_x: (p) => ({ title: 'X-card at the table', body: `${p.paused ? 'Someone needs the story to change direction. The session is on a break.' : 'Someone needs the story to change direction, no questions asked.'}${p.table ? ' Let the GM know, without looking for who.' : ''}` }),
    campaign_transferred: (p) => ({ title: `You now run “${p.campaign || ''}”`, body: p.by ? `${p.by} handed the campaign over to you: you are its GM.` : 'The campaign was handed over to you: you are its GM.' }),
    campaign_players: (p) => ({ title: `“${p.campaign || ''}” is now run by the players`, body: p.by ? `${p.by} handed the campaign to the players: everyone can keep the log, the date, the loot and the XP.` : 'Everyone can keep the log, the date, the loot and the XP.' }),
    exp_gm: EXP_GM.en,
    handover: (p) => ({ title: `Handover from ${p.by || 'a GM'}`, body: p.title || '' }),
    access_request: (p) => ({ title: `Access request: ${p.by || ''}`, body: `Wants to host “${p.campaign || ''}” on this Grimoire.` }),
    app_feedback: (p) => ({ title: `Problem reported by ${p.by || '?'}`, body: p.text || '' }),
    access_answer: (p) => ({ title: p.accepted ? 'Your access request was accepted' : 'Your access request was declined', body: p.reply || (p.accepted ? `You can create ${p.max || 1} campaign(s).` : '') }),
    pregen: (p) => ({ title: p.action === 'returned' ? `${p.by || '?'} handed back ${p.name || ''}` : `${p.by || '?'} is playing ${p.name || ''}`, body: p.action === 'returned' ? 'The pre-generated character is free again.' : 'Pre-generated character taken for the session.' }),
    homebrew_player: (p) => ({ title: p.count > 1 ? `${p.by || '?'} added ${p.count} homebrew entries` : `${p.by || '?'} added “${p.name?.n || ''}”`, body: 'Homebrew created for their character: review it in Rules.' }),
    poll: (p) => (p.action === 'closed'
      ? { title: `Poll closed: ${p.title || ''}`, body: p.total ? (p.winners?.length > 1 ? `Tie: ${p.winners.join(', ')}` : `“${p.winners?.[0] || ''}” wins`) + ` (${p.total} vote${p.total > 1 ? 's' : ''})` : 'No votes.' }
      : { title: `Poll from ${p.by || '?'}: ${p.title || ''}`, body: 'Vote before the next session.' }),
    visual: (p) => { const n = p.name?.en || ''; return { title: { proposed: `Picture suggested by ${p.by || '?'}: ${n}`, auto: `Picture added by ${p.by || '?'}: ${n}`, accepted: `Your picture was accepted: ${n}`, refused: `Your picture was declined: ${n}` }[p.action] || 'Picture', body: p.action === 'refused' ? (p.reason ? `Reason: ${p.reason}` : '') : p.action === 'proposed' ? 'Accept or decline it in Rules.' : '' }; },
    mfa_reset: (p) => ({ title: 'Two-step verification reset', body: `${p.by || 'The administrator'} removed your authenticator app, backup codes and passkeys. Set them up again in Settings → Sign-in security.` }),
  },
};
/** Titre et texte d'une notification dans la langue du destinataire (aussi utilisé par le client). */
export function render(kind, payload, lang = 'fr') {
  const T = TEXT[lang === 'en' ? 'en' : 'fr'];
  // 2.8 (A10) : geste d'un compte supprimé depuis (services/account.js remplace le nom recopié)
  const p = lang === 'en' && payload?.by === FORMER_NAME.fr ? { ...payload, by: FORMER_NAME.en } : payload;
  return (T[kind] || (() => ({ title: 'Grimoire', body: '' })))(p || {});
}

/** Extrait court et lisible (Markdown simplifié, liens [[entry:…]] réduits à leur libellé). */
export function excerpt(text, max = 140) {
  const s = String(text || '').replace(/\[\[entry:[A-Za-z0-9_-]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[entry:[A-Za-z0-9_-]+\]\]/g, '')
    .replace(/[*_`>#]+/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}
/**
 * Début de la réponse du MJ à une question « Au MJ » : son dernier commentaire, ou la réponse saisie en classant
 * la question (la plus récente des deux). Le destinataire est l'auteur de la question : il lit les deux.
 */
function gmAnswerText(ctx, entryId) {
  try {
    const e = ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(entryId);
    if (!e) return '';
    const d = parseJson(e.data);
    const c = ctx.db.prepare('SELECT body, created_at FROM comments WHERE entry_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1').get(entryId);
    const fromResolve = d.answer && (!c || String(d.resolvedAt || '') >= String(c.created_at)) ? d.answer : '';
    return excerpt(fromResolve || c?.body || d.answer || '');
  } catch { return ''; }
}

/** Avis urgents pendant le jeu (2.0) : les autres attendent la pause pour le push (ils restent dans la cloche). */
export const URGENT = ['your_turn', 'on_deck', 'revealed', 'gm_answer', 'init_call', 'pause', 'roll_request', 'safety_x'];
/** Le destinataire est-il présent à une soirée en cours, hors pause ? (les avis non urgents ne le dérangent pas) */
export function inPlay(ctx, userId, campaignId) {
  if (!campaignId) return false;
  try {
    const rows = ctx.db.prepare("SELECT data, created_at FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live'").all(campaignId);
    // une soirée « oubliée » (lancée il y a plus de 12 h, jamais terminée) ne retient plus rien (QA joueur J-39)
    const fresh = (d, r) => { const t0 = Date.parse(d.startedAt || r.created_at || ''); return !Number.isFinite(t0) || Date.now() - t0 < 12 * 3600000; };
    return rows.some((r) => { const d = parseJson(r.data); return (d.present || []).includes(userId) && !d.pause && fresh(d, r); });
  } catch { return false; }
}

/** Canal choisi par le destinataire pour ce genre (3.2, UX8 : shared/notifs.js) : 'app' | 'mail' | 'off'. */
export function channelFor(ctx, userId, kind) {
  const u = ctx.db.prepare('SELECT prefs FROM users WHERE id = ?').get(userId);
  return channelOf(parseJson(u?.prefs), kind);
}

/** Notifie un utilisateur. store=false : seulement temps réel + push (ex. « c'est ton tour »). */
export function notifyUser(ctx, userId, campaignId, kind, payload = {}, { push = true, store = true } = {}) {
  // 2.6 (A8) : une campagne archivée ne notifie plus personne (sauf le geste qui la transmet à un nouveau MJ)
  if (campaignId && kind !== 'campaign_transferred' && isArchived(ctx, campaignId)) return null;
  // 2.6 (A14) : notification d'un module éteint par le MJ (rappel d'expédition, intermède…) : rien n'est envoyé
  const mod = moduleOfNotif(kind);
  if (mod && campaignId && !moduleOn(ctx, campaignId, mod)) return null;
  // 3.2 (UX8) : sujet coupé par le destinataire : rien (ni cloche, ni temps réel, ni push) ; « par courriel » : dans la
  // cloche sans push, le courriel des notifications (services/maildigest.js runNotifMails) reprend les non lues
  const channel = channelFor(ctx, userId, kind);
  if (channel === 'off') return null;
  if (channel === 'mail') push = false;
  const id = newId();
  if (push && !URGENT.includes(kind) && inPlay(ctx, userId, campaignId)) push = false; // retenu jusqu'à la pause
  const t = now();
  if (kind === 'gm_answer' && payload?.entryId && !payload.answer) {
    const answer = gmAnswerText(ctx, payload.entryId);
    if (answer) payload = { ...payload, answer };
  }
  if (store) ctx.db.prepare('INSERT INTO notifications (id, user_id, campaign_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, userId, campaignId, kind, JSON.stringify(payload), t);
  const evt = { kind: 'notification', id, action: 'created', notification: { id, kind, payload, createdAt: t, campaignId: campaignId || null } };
  // hors campagne (alertes aux administrateurs) : à toutes les connexions du destinataire, quelle que soit la campagne ouverte
  if (campaignId) ctx.hub?.publish(campaignId, evt, (a) => a.userId === userId);
  else ctx.hub?.publishAll(evt, (a) => a.userId === userId);
  if (push) sendPush(ctx, userId, kind, payload, campaignId).catch((e) => ctx.log.warn('push', e?.message));
  return id;
}
/**
 * Notifie tous les membres d'une campagne sauf exclus, avec filtre facultatif.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} campaignId
 * @param {string} kind
 * @param {any} payload
 * @param {{ except?: string[], filter?: (member: { user_id: string, role: string }) => boolean, push?: boolean }} [options]
 */
export function notifyMembers(ctx, campaignId, kind, payload, { except = [], filter = () => true, push = true } = {}) {
  const members = ctx.db.prepare('SELECT user_id, role FROM memberships WHERE campaign_id = ?').all(campaignId);
  for (const m of members) if (!except.includes(m.user_id) && filter(m)) notifyUser(ctx, m.user_id, campaignId, kind, payload, { push });
}

async function sendPush(ctx, userId, kind, payload, campaignId) {
  if (sortieCoupee(ctx, 'push')) return; // 2.7 (A5) : environnement d'essai, rien ne part vers les téléphones
  const wp = ctx.webpush || await pushLib(ctx); // ctx.webpush : injectable pour les tests
  if (!wp) return;
  const urow = ctx.db.prepare('SELECT prefs, lang FROM users WHERE id = ?').get(userId);
  const prefs = parseJson(urow?.prefs);
  if (prefs.push === false || (prefs.pushKinds && prefs.pushKinds[kind] === false)) return;
  const subs = ctx.db.prepare('SELECT endpoint, keys FROM push_subscriptions WHERE user_id = ?').all(userId);
  const msg = render(kind, payload, urow?.lang);
  const url = campaignId ? `/#/c/${campaignId}` : kind === 'admin_alert' ? '/#/settings/admin' : kind === 'mfa_reset' ? '/#/settings/connexion' : kind === 'access_request' || kind === 'app_feedback' ? '/#/settings/admin' : kind === 'access_answer' ? '/#/campaigns' : '/#/';
  const body = JSON.stringify({ ...msg, kind, campaignId, payload, url });
  for (const s of subs) {
    try { await wp.sendNotification({ endpoint: s.endpoint, keys: JSON.parse(s.keys) }, body, { TTL: 3600 }); } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(s.endpoint);
    }
  }
}

/**
 * Notifications d'un compte : d'une campagne (et celles hors campagne, comme les alertes d'administration), ou toutes.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} userId
 * @param {{ campaignId?: string, unread?: boolean, limit?: number|string }} [options]
 */
export function list(ctx, userId, { campaignId, unread = false, limit = 50 } = {}) {
  const where = ['user_id = ?']; const p = [userId];
  if (campaignId) { where.push('(campaign_id = ? OR campaign_id IS NULL)'); p.push(campaignId); }
  if (unread) where.push('read_at IS NULL');
  return ctx.db.prepare(`SELECT id, campaign_id AS campaignId, kind, payload, read_at AS readAt, created_at AS createdAt FROM notifications WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).all(...p, Math.min(200, Number(limit) || 50))
    .map((n) => ({ ...n, payload: parseJson(n.payload) }));
}
export function unreadCount(ctx, userId, campaignId) {
  return ctx.db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL AND (? IS NULL OR campaign_id = ? OR campaign_id IS NULL)').get(userId, campaignId || null, campaignId || null).n;
}
export function markRead(ctx, userId, ids) {
  const t = now();
  if (ids === 'all') ctx.db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(t, userId);
  else for (const id of [].concat(ids || [])) ctx.db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?').run(t, String(id), userId);
  return { ok: true };
}
/**
 * Remet des notifications en « non lues » (3.0, lot 3, UX5 : annuler le glisser « marquer lue »). Seulement celles du
 * compte (une autre personne n'est jamais touchée), 200 au plus par appel.
 */
export function markUnread(ctx, userId, ids) {
  const list = [].concat(ids || []).map((x) => String(x)).filter((x) => x && x.length <= 40).slice(0, 200);
  if (!list.length) throw bad('Aucune notification indiquée.');
  const st = ctx.db.prepare('UPDATE notifications SET read_at = NULL WHERE id = ? AND user_id = ?');
  let n = 0;
  for (const id of list) n += st.run(id, userId).changes;
  return { ok: true, count: n };
}
/** Services de notification des navigateurs (seules destinations autorisées : pas de requête vers une adresse arbitraire). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function isPushEndpoint(endpoint, extra = []) {
  let u; try { u = new URL(String(endpoint)); } catch { return false; }
  if (u.protocol !== 'https:' || u.port) return false;
  return PUSH_HOSTS.some((re) => re.test(u.hostname)) || extra.includes(u.hostname);
}
export function subscribe(ctx, userId, sub) {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || String(sub.endpoint).length > 1000) throw bad('Abonnement push invalide.');
  if (!isPushEndpoint(sub.endpoint, ctx.config.pushHosts || [])) throw bad('Service de notifications non reconnu.');
  const existing = ctx.db.prepare('SELECT user_id FROM push_subscriptions WHERE endpoint = ?').get(sub.endpoint);
  if (existing && existing.user_id !== userId) {
    // un même appareil passé à un autre compte : l'ancien abonnement est retiré (jamais réattribué en silence)
    ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
  }
  ctx.db.prepare('INSERT INTO push_subscriptions (endpoint, user_id, keys, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET keys = excluded.keys').run(sub.endpoint, userId, JSON.stringify({ p256dh: String(sub.keys.p256dh).slice(0, 200), auth: String(sub.keys.auth).slice(0, 100) }), now());
  return { ok: true };
}
export function unsubscribe(ctx, userId, endpoint) {
  ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(String(endpoint || ''), userId);
  return { ok: true };
}
