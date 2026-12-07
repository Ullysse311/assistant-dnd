// Pages HTML du serveur d'autorisation (connexion, consentement, erreur), en français ou en anglais.
// Autonomes : CSS dans une balise <style> (la CSP autorise les styles en ligne), AUCUN script (interdit par la CSP).

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Paramètres de la demande d'autorisation recopiés dans chaque formulaire (re-validés à chaque POST et couverts par le jeton CSRF).
 * ui_lang : langue choisie avec le lien de bascule FR/EN (facultatif).
 */
export const PARAM_KEYS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource', 'ui_lang'];

const T = {
  fr: {
    langNav: 'Langue', switchTo: 'English', other: 'en',
    loginTitle: 'Connexion', loginH1: 'Connecte-toi pour autoriser Claude',
    loginIntro: 'Une application demande l’accès à ton Grimoire. Connecte-toi d’abord ; tu verras ensuite exactement ce qu’elle pourra faire avant de décider.',
    app: 'Application', returnTo: 'Retour vers', noName: 'Application sans nom',
    localApp: (host) => `une application sur ton ordinateur (<code>${host}</code>, par exemple Claude Code)`,
    username: 'Identifiant', password: 'Mot de passe', signIn: 'Se connecter', pwNote: 'Ton mot de passe reste sur ce serveur : Claude ne le voit jamais.',
    consentTitle: 'Autoriser Claude', consentH1: (name) => `Autoriser «&nbsp;${name}&nbsp;» à accéder à ton Grimoire&nbsp;?`, thisApp: 'cette application',
    loopWarn: '<strong>Attention :</strong> le retour se fait vers une adresse locale de ton ordinateur. N’autorise que si c’est toi qui viens de lancer la connexion (par exemple depuis Claude Code).',
    signedInAs: (d, u) => `Connecté en tant que <strong>${d}</strong> <span class="muted">(${u})</span>.`,
    canDo: 'Ce que Claude pourra faire',
    read: (gm) => `<strong>Lire ce que tu peux lire</strong> : tes notes privées, ce qui est partagé avec toi, la base commune${gm ? ', l’antre du MJ de tes campagnes' : ''}, tes personnages et la référence SRD.`,
    write: (guest) => `<strong>Écrire en ton nom</strong>${guest ? ' (aucune écriture possible : tu es invité)' : ''} : créer ou modifier des notes, les publier si tu le lui demandes, commenter, lancer des dés et appliquer des actions de jeu à tes personnages.`,
    never: '<strong>Jamais plus que tes droits</strong> : Claude ne voit pas les notes privées des autres joueurs ni ce que le MJ garde pour lui.',
    campaigns: 'Campagnes concernées', noCampaign: 'Tu ne fais encore partie d’aucune campagne.',
    revoke: 'Tu peux retirer cet accès à tout moment depuis le Grimoire (Réglages, Connecteur Claude) ou depuis Claude.',
    allow: 'Autoriser', deny: 'Refuser', notYou: 'Ce n’est pas toi&nbsp;? Changer de compte',
    roles: { gm: 'MJ', player: 'joueur', guest: 'invité' },
    loginErrors: { bad_login: 'Identifiant ou mot de passe incorrect.', session_expired: 'Ta session a expiré : reconnecte-toi.', account_disabled: 'Ce compte est bloqué : contacte l’administrateur du Grimoire.', bad_code: 'Code incorrect.', mfa_expired: 'Étape de connexion expirée ou trop d’essais : redonne ton mot de passe.' },
    // 2.7 (A4) : double authentification
    codeTitle: 'Code de connexion', codeH1: 'Saisis ton code de connexion',
    codeIntro: 'Ton compte est protégé par la double authentification. Ouvre ton appli d’authentification et saisis le code à six chiffres affiché pour le Grimoire.',
    codeLabel: 'Code à six chiffres, ou code de secours', codeHint: 'Un code de secours s’écrit comme ceci : abcde-12345. Chacun ne sert qu’une fois.',
    codeSubmit: 'Valider', restart: 'Recommencer avec le mot de passe',
    passkeyLink: 'Se connecter avec une clé d’accès', passkeyNote: 'S’ouvre dans le Grimoire (empreinte, visage ou code de l’appareil), puis revient ici.',
    errTitle: 'Demande d’autorisation invalide',
    errHint: 'Retourne dans Claude et relance la connexion du connecteur. Si le problème persiste, préviens l’administrateur du Grimoire.',
    errors: {
      missing_client_id: 'Paramètre client_id manquant.',
      unknown_client: 'Application inconnue : ce client_id n’est pas (ou plus) enregistré. Retire puis ajoute à nouveau le connecteur dans Claude.',
      missing_redirect_uri: 'Paramètre redirect_uri manquant.',
      bad_redirect_uri: 'Adresse de retour (redirect_uri) non enregistrée pour cette application.',
      state_too_long: 'Paramètre state trop long.',
      bad_form: 'Formulaire invalide.',
      unknown_action: 'Action inconnue.',
    },
    special: {
      csrf: { title: 'Session de connexion expirée', message: 'Le jeton de sécurité du formulaire est absent, expiré ou invalide.', hint: 'Relance la connexion depuis Claude. Si cela se reproduit, vérifie que ton navigateur accepte les cookies de ce site.' },
      rate: { title: 'Trop de tentatives', message: 'Trop de tentatives de connexion.', hint: 'Patiente une minute puis relance la connexion depuis Claude.' },
      mfa_required: { title: 'Double authentification à activer', message: 'La double authentification est obligatoire pour ton compte, et elle n’est pas encore activée.', hint: 'Active-la dans le Grimoire (l’appli te guide), puis relance la connexion depuis Claude.', link: 'Ouvrir le Grimoire' },
    },
  },
  en: {
    langNav: 'Language', switchTo: 'Français', other: 'fr',
    loginTitle: 'Sign in', loginH1: 'Sign in to authorize Claude',
    loginIntro: 'An application is asking for access to your Grimoire. Sign in first; you will then see exactly what it will be able to do before you decide.',
    app: 'Application', returnTo: 'Returns to', noName: 'Unnamed application',
    localApp: (host) => `an application on your computer (<code>${host}</code>, for example Claude Code)`,
    username: 'Username', password: 'Password', signIn: 'Sign in', pwNote: 'Your password stays on this server: Claude never sees it.',
    consentTitle: 'Authorize Claude', consentH1: (name) => `Allow "${name}" to access your Grimoire?`, thisApp: 'this application',
    loopWarn: '<strong>Caution:</strong> the response goes to a local address on your computer. Only allow this if you have just started the connection yourself (for example from Claude Code).',
    signedInAs: (d, u) => `Signed in as <strong>${d}</strong> <span class="muted">(${u})</span>.`,
    canDo: 'What Claude will be able to do',
    read: (gm) => `<strong>Read what you can read</strong>: your private notes, what is shared with you, the shared campaign wiki${gm ? ', the GM lair of your campaigns' : ''}, your characters and the SRD reference.`,
    write: (guest) => `<strong>Write on your behalf</strong>${guest ? ' (no writing possible: you are a guest)' : ''}: create or edit notes, publish them when you ask, comment, roll dice and apply game actions to your characters.`,
    never: '<strong>Never more than your own rights</strong>: Claude cannot see the other players\' private notes or what the GM keeps to themselves.',
    campaigns: 'Campaigns covered', noCampaign: 'You are not a member of any campaign yet.',
    revoke: 'You can withdraw this access at any time from the Grimoire (Settings, Claude connector) or from Claude.',
    allow: 'Allow', deny: 'Deny', notYou: 'Not you? Switch account',
    roles: { gm: 'GM', player: 'player', guest: 'guest' },
    loginErrors: { bad_login: 'Wrong username or password.', session_expired: 'Your session has expired: please sign in again.', account_disabled: 'This account is blocked: contact the Grimoire’s administrator.', bad_code: 'Wrong code.', mfa_expired: 'Sign-in step expired or too many attempts: enter your password again.' },
    // 2.7 (A4): two-step verification
    codeTitle: 'Sign-in code', codeH1: 'Enter your sign-in code',
    codeIntro: 'Your account is protected by two-step verification. Open your authenticator app and enter the six-digit code shown for the Grimoire.',
    codeLabel: 'Six-digit code, or backup code', codeHint: 'A backup code looks like this: abcde-12345. Each one works only once.',
    codeSubmit: 'Confirm', restart: 'Start again with the password',
    passkeyLink: 'Sign in with a passkey', passkeyNote: 'Opens in the Grimoire (fingerprint, face or device code), then comes back here.',
    errTitle: 'Invalid authorization request',
    errHint: 'Go back to Claude and start the connector sign-in again. If the problem persists, tell the Grimoire administrator.',
    errors: {
      missing_client_id: 'Missing client_id parameter.',
      unknown_client: 'Unknown application: this client_id is not (or no longer) registered. Remove the connector in Claude and add it again.',
      missing_redirect_uri: 'Missing redirect_uri parameter.',
      bad_redirect_uri: 'This return address (redirect_uri) is not registered for this application.',
      state_too_long: 'The state parameter is too long.',
      bad_form: 'Invalid form.',
      unknown_action: 'Unknown action.',
    },
    special: {
      csrf: { title: 'Sign-in session expired', message: 'The security token of the form is missing, expired or invalid.', hint: 'Start the sign-in again from Claude. If it happens again, check that your browser accepts cookies from this site.' },
      rate: { title: 'Too many attempts', message: 'Too many sign-in attempts.', hint: 'Wait a minute, then start the sign-in again from Claude.' },
      mfa_required: { title: 'Two-step verification required', message: 'Two-step verification is required for your account, and it is not turned on yet.', hint: 'Turn it on in the Grimoire (the app guides you), then start the sign-in again from Claude.', link: 'Open the Grimoire' },
    },
  },
};
const tr = (lang) => T[lang] || T.fr;

const CSS = `
:root{color-scheme:light dark;--bg:#efe5cf;--surface:#fbf5e6;--ink:#2a2017;--muted:#6a5843;--brand:#7b3a1c;--brand-ink:#fff8ec;--accent:#9a6b12;
--line:#d6c4a0;--ok:#2f6b3a;--warn:#8a5a00;--bad:#9b2c20;--focus:#1f5fbf;--radius:14px;--shadow:0 10px 30px rgba(60,40,10,.15)}
@media (prefers-color-scheme:dark){:root{--bg:#17130e;--surface:#231d16;--ink:#f0e6d0;--muted:#b9a88a;--brand:#e3a76a;--brand-ink:#1b130c;--accent:#d8b35a;
--line:#43372a;--ok:#7fc08b;--warn:#e0b25c;--bad:#f08a7c;--focus:#8bb8ff;--shadow:0 10px 30px rgba(0,0,0,.45)}}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Georgia,"Iowan Old Style","Palatino Linotype",Palatino,serif}
body{min-height:100vh;display:flex;align-items:flex-start;justify-content:center;padding:clamp(12px,4vw,48px)}
main{width:100%;max-width:34rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:clamp(18px,4vw,32px)}
.top{display:flex;align-items:center;justify-content:space-between;gap:.75rem;margin:0 0 .75rem}
.brand{display:flex;align-items:center;gap:.6rem;color:var(--muted);font-size:.9rem;letter-spacing:.04em;text-transform:uppercase;margin:0}
.brand svg{width:1.6rem;height:1.6rem;flex:none}
.lang a{color:var(--muted);font-size:.85rem;text-decoration:underline;text-underline-offset:2px;padding:.25rem .35rem;border-radius:6px}
.lang a:hover{color:var(--brand)}
h1{font-size:1.45rem;line-height:1.25;margin:0 0 .75rem}
h2{font-size:1.05rem;margin:1.25rem 0 .4rem}
p{margin:.5rem 0}
ul{margin:.4rem 0 .4rem 1.2rem;padding:0}
li{margin:.25rem 0}
.muted{color:var(--muted)}
.card{border:1px solid var(--line);border-radius:10px;padding:.75rem 1rem;margin:.75rem 0;background:color-mix(in srgb,var(--surface) 85%,var(--bg))}
.kv{display:grid;grid-template-columns:auto 1fr;gap:.25rem .9rem;margin:0}
.kv dt{color:var(--muted)}
.kv dd{margin:0;overflow-wrap:anywhere;font-weight:600}
.warn{border-color:var(--warn);color:var(--ink)}
.warn strong{color:var(--warn)}
.error{border-color:var(--bad)}
.error strong{color:var(--bad)}
label{display:block;font-weight:600;margin:.9rem 0 .3rem}
.alt{margin-top:1rem}
.alt a{color:var(--brand);text-underline-offset:2px;display:inline-block;min-height:44px;padding:.6rem 0}
input.code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:1.25rem;letter-spacing:.12em}
input[type=text],input[type=password]{width:100%;font:inherit;padding:.6rem .75rem;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)}
.actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1.25rem}
button{font:inherit;font-weight:700;padding:.65rem 1.2rem;border-radius:10px;border:1px solid var(--brand);cursor:pointer;min-height:44px}
button.primary{background:var(--brand);color:var(--brand-ink)}
button.secondary{background:transparent;color:var(--brand)}
button.link{border:0;background:none;color:var(--brand);text-decoration:underline;padding:0;min-height:0;font-weight:400}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em}
footer{margin-top:1.25rem;font-size:.85rem;color:var(--muted)}
@media (prefers-reduced-motion:no-preference){button{transition:filter .15s}button:hover{filter:brightness(1.08)}}
`;

const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 21.5A2.5 2.5 0 0 1 6.5 19H20v3H6.5"/><path d="M12 6l1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 12.2 9.5 13.6l.6-2.8L8 8.9l2.8-.3z"/></svg>';

/** Lien discret vers la même page dans l'autre langue (GET /authorize avec ui_lang ; le formulaire suivant reçoit un nouveau jeton CSRF). */
function langSwitch(lang, params) {
  const t = tr(lang);
  const q = new URLSearchParams(PARAM_KEYS.filter((k) => k !== 'ui_lang' && params?.[k] != null && params[k] !== '').map((k) => /** @type {[string, string]} */ ([k, String(params[k])])));
  q.set('ui_lang', t.other);
  return `<nav class="lang" aria-label="${t.langNav}"><a href="/authorize?${esc(q.toString())}" lang="${t.other}" hreflang="${t.other}">${t.switchTo}</a></nav>`;
}

function layout(lang, title, body, params) {
  return `<!doctype html>
<html lang="${lang === 'en' ? 'en' : 'fr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(title)} · Grimoire de la Guilde</title>
<style>${CSS}</style>
</head>
<body>
<main>
<div class="top"><p class="brand">${LOGO}<span>Grimoire de la Guilde</span></p>${params ? langSwitch(lang, params) : ''}</div>
${body}
</main>
</body>
</html>`;
}

function hidden(params, csrf) {
  const fields = PARAM_KEYS.filter((k) => params[k] != null && params[k] !== '').map((k) => `<input type="hidden" name="${k}" value="${esc(params[k])}">`);
  fields.push(`<input type="hidden" name="csrf" value="${esc(csrf)}">`);
  return fields.join('\n');
}

function clientBlock(t, client, redirect) {
  const where = redirect.loopback ? t.localApp(esc(redirect.host)) : `<code>${esc(redirect.host)}</code>`;
  return `<div class="card"><dl class="kv">
<dt>${t.app}</dt><dd>${esc(client.name || t.noName)}</dd>
<dt>${t.returnTo}</dt><dd>${where}</dd>
</dl></div>`;
}

/** Formulaire de connexion (aucune session). `error` : clé de T[lang].loginErrors. */
/** Lien vers la connexion par clé d'accès dans l'appli (le navigateur gère la clé ; retour à /authorize ensuite). */
const passkeyAlt = (t, href) => (href ? `<p class="alt"><a href="${esc(href)}">${t.passkeyLink}</a><br><span class="muted">${t.passkeyNote}</span></p>` : '');

/**
 * @param {{ lang?: string, params?: any, csrf?: string, client?: any, redirect?: any, error?: string, username?: string, passkeyHref?: string }} o
 */
export function loginPage({ lang = 'fr', params, csrf, client, redirect, error, username, passkeyHref }) {
  const t = tr(lang);
  const err = error ? `<div class="card error" role="alert"><strong>${esc(t.loginErrors[error] || error)}</strong></div>` : '';
  return layout(lang, t.loginTitle, `
<h1>${t.loginH1}</h1>
<p>${t.loginIntro}</p>
${clientBlock(t, client, redirect)}
${err}
<form method="post" action="/authorize" autocomplete="on">
${hidden(params, csrf)}
<input type="hidden" name="action" value="login">
<label for="username">${t.username}</label>
<input type="text" id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="64" value="${esc(username || '')}"${error || !username ? ' autofocus' : ''}>
<label for="password">${t.password}</label>
<input type="password" id="password" name="password" autocomplete="current-password" required maxlength="200">
<div class="actions"><button type="submit" class="primary">${t.signIn}</button></div>
</form>
${passkeyAlt(t, passkeyHref)}
<footer>${t.pwNote}</footer>`, params);
}

/**
 * 2.7 (A4) : 2e temps de la connexion (double authentification active) : code de l'appli ou code de secours. token :
 * jeton de l'étape (courte, en mémoire côté serveur) ; passkeyHref : connexion par clé d'accès dans l'appli.
 * @param {{ lang?: string, params?: any, csrf?: string, client?: any, redirect?: any, token?: string, error?: string, passkeyHref?: string }} o
 */
export function codePage({ lang = 'fr', params, csrf, client, redirect, token, error, passkeyHref }) {
  const t = tr(lang);
  const err = error ? `<div class="card error" role="alert"><strong>${esc(t.loginErrors[error] || error)}</strong></div>` : '';
  const q = new URLSearchParams(PARAM_KEYS.filter((k) => params?.[k] != null && params[k] !== '').map((k) => /** @type {[string, string]} */ ([k, String(params[k])])));
  return layout(lang, t.codeTitle, `
<h1>${t.codeH1}</h1>
<p>${t.codeIntro}</p>
${clientBlock(t, client, redirect)}
${err}
<form method="post" action="/authorize" autocomplete="off">
${hidden(params, csrf)}
<input type="hidden" name="action" value="mfa">
<input type="hidden" name="mfa_token" value="${esc(token)}">
<label for="code">${t.codeLabel}</label>
<input type="text" class="code" id="code" name="code" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" required maxlength="16" autofocus aria-describedby="code-hint">
<p class="muted" id="code-hint">${t.codeHint}</p>
<div class="actions"><button type="submit" class="primary">${t.codeSubmit}</button></div>
</form>
${passkeyAlt(t, passkeyHref)}
<p class="alt"><a href="/authorize?${esc(q.toString())}">${t.restart}</a></p>`, params);
}

/**
 * Écran de consentement.
 * @param {{ lang?: string, params?: any, csrf?: string, client?: any, redirect?: any, user?: any, campaigns?: any[] }} o
 */
export function consentPage({ lang = 'fr', params, csrf, client, redirect, user, campaigns }) {
  const t = tr(lang);
  const camps = campaigns.length
    ? `<ul>${campaigns.map((c) => `<li>${esc(c.name)} <span class="muted">(${esc(t.roles[c.role] || c.role)})</span></li>`).join('')}</ul>`
    : `<p class="muted">${t.noCampaign}</p>`;
  const guestOnly = campaigns.length > 0 && campaigns.every((c) => c.role === 'guest');
  const loopWarn = redirect.loopback ? `<div class="card warn" role="note">${t.loopWarn}</div>` : '';
  return layout(lang, t.consentTitle, `
<h1>${t.consentH1(esc(client.name || t.thisApp))}</h1>
${clientBlock(t, client, redirect)}
${loopWarn}
<p>${t.signedInAs(esc(user.displayName), esc(user.username))}</p>
<h2>${t.canDo}</h2>
<ul>
<li>${t.read(campaigns.some((c) => c.role === 'gm'))}</li>
<li>${t.write(guestOnly)}</li>
<li>${t.never}</li>
</ul>
<h2>${t.campaigns}</h2>
${camps}
<p class="muted">${t.revoke}</p>
<form method="post" action="/authorize">
${hidden(params, csrf)}
<div class="actions">
<button type="submit" name="action" value="allow" class="primary">${t.allow}</button>
<button type="submit" name="action" value="deny" class="secondary">${t.deny}</button>
</div>
<p><button type="submit" name="action" value="switch" class="link">${t.notYou}</button></p>
</form>`, params);
}

/**
 * Erreur affichée sans redirection. `kind` : clé de T[lang].errors (demande invalide) ou de T[lang].special (csrf, rate).
 * `params` (facultatif) : paramètres de la demande, pour le lien de bascule de langue.
 * @param {{ lang?: string, kind: string, params?: any, href?: string }} o
 */
export function errorPage({ lang = 'fr', kind, params, href }) {
  const t = tr(lang);
  const s = t.special[kind] || { title: t.errTitle, message: t.errors[kind] || t.errors.bad_form, hint: t.errHint };
  return layout(lang, s.title, `
<h1>${esc(s.title)}</h1>
<div class="card error" role="alert"><strong>${esc(s.message)}</strong></div>
<p class="muted">${esc(s.hint)}</p>${href && s.link ? `\n<p class="alt"><a href="${esc(href)}">${esc(s.link)}</a></p>` : ''}`, params);
}
