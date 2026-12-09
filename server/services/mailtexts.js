// Textes des courriels (2.7, A6), en français et en anglais (langue du destinataire). Chaque modèle rend
// { subject, text, html } : le texte brut d'abord (lisible partout), puis un HTML simple (styles en ligne, aucune
// image ni ressource extérieure). Toute donnée venue d'un membre (nom, titre, campagne) est échappée dans le HTML.
// Pied de page : pourquoi ce courriel arrive, lien vers les préférences et lien de désinscription.

export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const L = (lang) => (lang === 'en' ? 'en' : 'fr');
const colon = (lang) => (lang === 'en' ? ':' : ' :');

/** « jeudi 3 décembre » / « Thursday 3 December » (date AAAA-MM-JJ, sans fuseau : c'est déjà la date locale). */
export function dayText(date, lang) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return String(date || '');
  try { return new Date(`${date}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return date; }
}
/** Date et heure (ISO) en clair dans la langue du destinataire, fuseau donné. */
export function whenText(iso, lang, tz = 'Europe/Paris') {
  try { return new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz }); } catch { return String(iso || ''); }
}

const ROLE = { fr: { player: 'joueur', gm: 'MJ', guest: 'invité (lecture seule)' }, en: { player: 'player', gm: 'GM', guest: 'guest (read-only)' } };

const FOOT = {
  fr: {
    member: 'Tu reçois ce courriel parce que ton adresse est vérifiée dans ton compte du Grimoire.',
    prefs: 'Choisir ce que tu reçois',
    unsub: 'Ne plus recevoir ces courriels',
    invite: 'Ce courriel t’arrive parce qu’un MJ a saisi ton adresse pour t’inviter ; le Grimoire ne la garde pas.',
    asked: 'Tu reçois ce courriel parce qu’une demande a été faite depuis le Grimoire.',
  },
  en: {
    member: 'You are receiving this email because your address is verified in your Grimoire account.',
    prefs: 'Choose what you receive',
    unsub: 'Stop these emails',
    invite: 'You are receiving this email because a GM entered your address to invite you; the Grimoire does not keep it.',
    asked: 'You are receiving this email because a request was made from the Grimoire.',
  },
};

/**
 * Mise en page commune. blocks : [{ p } | { button: { url, label } } | { h } | { list: [texte] } | { note }].
 * foot : { why, prefsUrl?, unsubUrl? }.
 */
function layout(lang, { title, blocks, foot }) {
  const F = FOOT[L(lang)];
  const text = [];
  const html = [];
  for (const b of blocks) {
    if (b.h) { text.push('', b.h.toUpperCase()); html.push(`<h2 style="font-size:17px;margin:22px 0 8px;color:#3b2a1a">${escHtml(b.h)}</h2>`); }
    if (b.p) { text.push('', b.p); html.push(`<p style="margin:0 0 12px;line-height:1.5">${escHtml(b.p)}</p>`); }
    if (b.note) { text.push('', b.note); html.push(`<p style="margin:0 0 12px;line-height:1.5;color:#5c5249;font-size:14px">${escHtml(b.note)}</p>`); }
    if (b.list?.length) {
      text.push('', ...b.list.map((x) => `- ${x}`));
      html.push(`<ul style="margin:0 0 12px;padding-left:20px;line-height:1.5">${b.list.map((x) => `<li>${escHtml(x)}</li>`).join('')}</ul>`);
    }
    if (b.button) {
      text.push('', `${b.button.label}${colon(lang)} ${b.button.url}`);
      html.push(`<p style="margin:16px 0"><a href="${escHtml(b.button.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#7a3b1d;color:#ffffff;text-decoration:none;font-weight:bold">${escHtml(b.button.label)}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#5c5249;word-break:break-all">${escHtml(b.button.url)}</p>`);
    }
  }
  const footText = [foot?.why || F.asked];
  const footHtml = [escHtml(foot?.why || F.asked)];
  if (foot?.prefsUrl) { footText.push(`${F.prefs}${colon(lang)} ${foot.prefsUrl}`); footHtml.push(`<a href="${escHtml(foot.prefsUrl)}" style="color:#5c5249">${escHtml(F.prefs)}</a>`); }
  if (foot?.unsubUrl) { footText.push(`${F.unsub}${colon(lang)} ${foot.unsubUrl}`); footHtml.push(`<a href="${escHtml(foot.unsubUrl)}" style="color:#5c5249">${escHtml(F.unsub)}</a>`); }
  return {
    text: `${text.join('\n').trim()}\n\n-- \n${footText.join('\n')}\n`,
    html: `<!DOCTYPE html><html lang="${L(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4efe6;color:#2b2118;font-family:Georgia,'Times New Roman',serif;font-size:16px">
<div style="max-width:560px;margin:0 auto;padding:24px 18px">
<p style="margin:0 0 18px;font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:#7a3b1d">Grimoire de la Guilde</p>
<div style="background:#ffffff;border:1px solid #e2d7c5;border-radius:10px;padding:22px 20px">
<h1 style="font-size:20px;margin:0 0 16px;color:#3b2a1a">${escHtml(title)}</h1>
${html.join('\n')}
</div>
<p style="margin:18px 4px 0;font-size:12px;line-height:1.5;color:#5c5249">${footHtml.join(' · ')}</p>
</div></body></html>`,
  };
}

const T = {
  fr: {
    verify: (v) => ({
      subject: 'Confirme ton adresse pour le Grimoire de la Guilde',
      title: 'Confirme ton adresse',
      blocks: [
        { p: `Bonjour ${v.name},` },
        { p: `Pour recevoir les courriels du Grimoire (mot de passe oublié, résumé de la semaine, rappels), confirme cette adresse en ouvrant ce lien, valable ${v.hours} heures :` },
        { button: { url: v.url, label: 'Confirmer mon adresse' } },
        { note: 'Si tu n’as rien demandé, ignore ce courriel : l’adresse ne sera pas utilisée.' },
      ],
    }),
    reset: (v) => ({
      subject: 'Mot de passe oublié : ton lien pour en choisir un nouveau',
      title: 'Choisir un nouveau mot de passe',
      blocks: [
        { p: `Bonjour ${v.name},` },
        { p: `Une demande de nouveau mot de passe a été faite pour le compte « ${v.username} ». Ouvre ce lien pour en choisir un (valable ${v.minutes} minutes, une seule fois) :` },
        { button: { url: v.url, label: 'Choisir un nouveau mot de passe' } },
        { note: 'Si tu n’as rien demandé, ignore ce courriel : ton mot de passe ne change pas. Choisir un nouveau mot de passe déconnecte tous tes appareils et le connecteur Claude.' },
      ],
    }),
    invite: (v) => ({
      subject: `${v.by} t’invite dans « ${v.campaign} »`,
      title: `Invitation dans « ${v.campaign} »`,
      blocks: [
        { p: 'Bonjour,' },
        { p: `${v.by} t’invite à rejoindre la campagne « ${v.campaign} » sur le Grimoire de la Guilde (rôle : ${ROLE.fr[v.role] || v.role}). Ouvre ce lien pour créer ton compte, ou entrer avec le tien ; il sert une seule fois, jusqu’au ${v.until} :` },
        { button: { url: v.url, label: 'Rejoindre la campagne' } },
        ...(v.message ? [{ note: `Mot de ${v.by} : ${v.message}` }] : []),
      ],
    }),
    digest: (v) => ({
      subject: 'Ta semaine dans le Grimoire',
      title: 'Ta semaine dans le Grimoire',
      blocks: [
        { p: `Bonjour ${v.name}, voici ce qui s’est passé depuis ${v.since} dans tes campagnes.` },
        ...v.campaigns.flatMap((c) => [
          { h: c.name },
          ...(c.lines.length ? [{ list: c.more ? [...c.lines, `… et ${c.more} autre(s) nouveauté(s)`] : c.lines }] : [{ note: 'Rien de neuf cette semaine.' }]),
          ...(c.upcoming.length ? [{ p: 'À venir :' }, { list: c.upcoming }] : []),
          { button: { url: c.url, label: 'Ouvrir la campagne' } },
        ]),
      ],
    }),
    // 3.2 (lot 10, UX8) : notifications des sujets réglés « par courriel », non lues (au plus un courriel par heure)
    notifs: (v) => ({
      subject: v.total > 1 ? `${v.total} notifications t’attendent dans le Grimoire` : 'Une notification t’attend dans le Grimoire',
      title: 'Tes notifications',
      blocks: [
        { p: `Bonjour ${v.name}, voici ce qui t’attend dans le Grimoire :` },
        ...v.campaigns.flatMap((c) => [
          { h: c.name },
          { list: c.more ? [...c.lines, `… et ${c.more} autre(s)`] : c.lines },
          { button: { url: c.url, label: 'Ouvrir le Grimoire' } },
        ]),
        { note: 'Ces notifications arrivent par courriel parce que tu l’as choisi dans Réglages → Notifications ; celles que tu as déjà lues n’y sont pas.' },
      ],
    }),
    reminder: (v) => ({
      subject: `${v.what === 'session' ? 'Session' : 'Expédition'} ${v.when === 'soon' ? 'bientôt' : v.when === 'today' ? 'aujourd’hui' : 'demain'}${v.time ? ` à ${v.time}` : ''} : ${v.title}`,
      title: v.title,
      blocks: [
        { p: `${v.what === 'session' ? 'Session prévue' : 'Expédition prévue'} ${v.day}${v.time ? ` à ${v.time}` : ''}, dans « ${v.campaign} ».` },
        ...(v.missing ? [{ p: `Il manque encore : ${v.missing}.` }] : []),
        { button: { url: v.url, label: 'Voir dans le Grimoire' } },
        { note: 'Ce rappel t’arrive par courriel parce qu’aucune notification n’est active sur tes appareils.' },
      ],
    }),
    // 3.2 (lot 8, AD7) : réponse à une demande d'accès d'un MJ
    access_answer: (v) => ({
      subject: v.accepted ? 'Ta demande pour héberger ta campagne est acceptée' : 'Réponse à ta demande pour héberger ta campagne',
      title: v.accepted ? 'Demande acceptée' : 'Demande refusée',
      blocks: [
        { p: `Bonjour ${v.name},` },
        { p: v.accepted ? `Ta demande pour « ${v.campaign} » est acceptée : tu peux créer ${v.max} campagne(s) sur ce Grimoire.` : `Ta demande pour « ${v.campaign} » n’a pas été acceptée.` },
        ...(v.reply ? [{ p: `Le mot de l’administrateur : ${v.reply}` }] : []),
        { button: { url: v.url, label: 'Ouvrir le Grimoire' } },
      ],
    }),
    test: (v) => ({
      subject: 'Courriel d’essai du Grimoire de la Guilde',
      title: 'Les courriels fonctionnent',
      blocks: [{ p: `Bonjour ${v.name},` }, { p: `Ce courriel d’essai est parti du Grimoire (${v.base}) le ${v.at}. Si tu le lis, les réglages d’envoi sont bons.` }],
    }),
  },
  en: {
    verify: (v) => ({
      subject: 'Confirm your address for the Grimoire',
      title: 'Confirm your address',
      blocks: [
        { p: `Hello ${v.name},` },
        { p: `To receive emails from the Grimoire (forgotten password, weekly summary, reminders), confirm this address by opening this link, valid for ${v.hours} hours:` },
        { button: { url: v.url, label: 'Confirm my address' } },
        { note: 'If you did not ask for this, ignore this email: the address will not be used.' },
      ],
    }),
    reset: (v) => ({
      subject: 'Forgotten password: your link to choose a new one',
      title: 'Choose a new password',
      blocks: [
        { p: `Hello ${v.name},` },
        { p: `A new password was requested for the account “${v.username}”. Open this link to choose one (valid for ${v.minutes} minutes, once):` },
        { button: { url: v.url, label: 'Choose a new password' } },
        { note: 'If you did not ask for this, ignore this email: your password stays the same. Choosing a new password signs out all your devices and the Claude connector.' },
      ],
    }),
    invite: (v) => ({
      subject: `${v.by} invites you to “${v.campaign}”`,
      title: `Invitation to “${v.campaign}”`,
      blocks: [
        { p: 'Hello,' },
        { p: `${v.by} invites you to join the campaign “${v.campaign}” on the Grimoire (role: ${ROLE.en[v.role] || v.role}). Open this link to create your account, or sign in with yours; it works once, until ${v.until}:` },
        { button: { url: v.url, label: 'Join the campaign' } },
        ...(v.message ? [{ note: `A word from ${v.by}: ${v.message}` }] : []),
      ],
    }),
    digest: (v) => ({
      subject: 'Your week in the Grimoire',
      title: 'Your week in the Grimoire',
      blocks: [
        { p: `Hello ${v.name}, here is what happened in your campaigns since ${v.since}.` },
        ...v.campaigns.flatMap((c) => [
          { h: c.name },
          ...(c.lines.length ? [{ list: c.more ? [...c.lines, `… and ${c.more} more`] : c.lines }] : [{ note: 'Nothing new this week.' }]),
          ...(c.upcoming.length ? [{ p: 'Coming up:' }, { list: c.upcoming }] : []),
          { button: { url: c.url, label: 'Open the campaign' } },
        ]),
      ],
    }),
    // 3.2 (lot 10, UX8): notifications of the topics set to “by email”, still unread (at most one email an hour)
    notifs: (v) => ({
      subject: v.total > 1 ? `${v.total} notifications are waiting for you in the Grimoire` : 'A notification is waiting for you in the Grimoire',
      title: 'Your notifications',
      blocks: [
        { p: `Hello ${v.name}, here is what is waiting for you in the Grimoire:` },
        ...v.campaigns.flatMap((c) => [
          { h: c.name },
          { list: c.more ? [...c.lines, `… and ${c.more} more`] : c.lines },
          { button: { url: c.url, label: 'Open the Grimoire' } },
        ]),
        { note: 'These notifications come by email because you chose it in Settings → Notifications; the ones you already read are not included.' },
      ],
    }),
    reminder: (v) => ({
      subject: `${v.what === 'session' ? 'Session' : 'Expedition'} ${v.when === 'soon' ? 'soon' : v.when === 'today' ? 'today' : 'tomorrow'}${v.time ? ` at ${v.time}` : ''}: ${v.title}`,
      title: v.title,
      blocks: [
        { p: `${v.what === 'session' ? 'Session planned' : 'Expedition planned'} on ${v.day}${v.time ? ` at ${v.time}` : ''}, in “${v.campaign}”.` },
        ...(v.missing ? [{ p: `Still missing: ${v.missing}.` }] : []),
        { button: { url: v.url, label: 'Open in the Grimoire' } },
        { note: 'This reminder comes by email because no notifications are turned on on your devices.' },
      ],
    }),
    // 3.2 (lot 8, AD7): answer to a GM's access request
    access_answer: (v) => ({
      subject: v.accepted ? 'Your request to host your campaign was accepted' : 'Answer to your request to host your campaign',
      title: v.accepted ? 'Request accepted' : 'Request declined',
      blocks: [
        { p: `Hello ${v.name},` },
        { p: v.accepted ? `Your request for “${v.campaign}” was accepted: you can create ${v.max} campaign(s) on this Grimoire.` : `Your request for “${v.campaign}” was not accepted.` },
        ...(v.reply ? [{ p: `A word from the administrator: ${v.reply}` }] : []),
        { button: { url: v.url, label: 'Open the Grimoire' } },
      ],
    }),
    test: (v) => ({
      subject: 'Test email from the Grimoire',
      title: 'Emails work',
      blocks: [{ p: `Hello ${v.name},` }, { p: `This test email was sent by the Grimoire (${v.base}) on ${v.at}. If you can read it, the sending settings are right.` }],
    }),
  },
};

/** Courriel prêt à envoyer : { subject, text, html }. foot : { kind: 'member'|'invite'|'asked', prefsUrl?, unsubUrl? }. */
export function renderMail(kind, lang, vars, foot = {}) {
  const l = L(lang);
  const tpl = T[l][kind];
  if (!tpl) throw new Error(`modèle de courriel inconnu : ${kind}`);
  const m = tpl(vars);
  const why = FOOT[l][foot.kind || 'asked'] || FOOT[l].asked;
  const body = layout(l, { title: m.title, blocks: m.blocks, foot: { why, prefsUrl: foot.prefsUrl, unsubUrl: foot.unsubUrl } });
  return { subject: m.subject, ...body };
}
export const roleLabel = (role, lang) => ROLE[L(lang)][role] || role;
