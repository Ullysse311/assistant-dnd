// Pages HTML du serveur d'autorisation (connexion, consentement, erreur).
// Autonomes : CSS dans une balise <style> (la CSP autorise les styles en ligne), AUCUN script (interdit par la CSP).

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Paramètres de la demande d'autorisation recopiés dans chaque formulaire (re-validés à chaque POST). */
export const PARAM_KEYS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];

const CSS = `
:root{color-scheme:light dark;--bg:#efe5cf;--surface:#fbf5e6;--ink:#2a2017;--muted:#6a5843;--brand:#7b3a1c;--brand-ink:#fff8ec;--accent:#9a6b12;
--line:#d6c4a0;--ok:#2f6b3a;--warn:#8a5a00;--bad:#9b2c20;--focus:#1f5fbf;--radius:14px;--shadow:0 10px 30px rgba(60,40,10,.15)}
@media (prefers-color-scheme:dark){:root{--bg:#17130e;--surface:#231d16;--ink:#f0e6d0;--muted:#b9a88a;--brand:#e3a76a;--brand-ink:#1b130c;--accent:#d8b35a;
--line:#43372a;--ok:#7fc08b;--warn:#e0b25c;--bad:#f08a7c;--focus:#8bb8ff;--shadow:0 10px 30px rgba(0,0,0,.45)}}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Georgia,"Iowan Old Style","Palatino Linotype",Palatino,serif}
body{min-height:100vh;display:flex;align-items:flex-start;justify-content:center;padding:clamp(12px,4vw,48px)}
main{width:100%;max-width:34rem;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:clamp(18px,4vw,32px)}
.brand{display:flex;align-items:center;gap:.6rem;color:var(--muted);font-size:.9rem;letter-spacing:.04em;text-transform:uppercase;margin:0 0 .75rem}
.brand svg{width:1.6rem;height:1.6rem;flex:none}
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

function layout(title, body) {
  return `<!doctype html>
<html lang="fr">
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
<p class="brand">${LOGO}<span>Grimoire de la Guilde</span></p>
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

function clientBlock(client, redirect) {
  const where = redirect.loopback
    ? `une application sur ton ordinateur (<code>${esc(redirect.host)}</code>, par exemple Claude Code)`
    : `<code>${esc(redirect.host)}</code>`;
  return `<div class="card"><dl class="kv">
<dt>Application</dt><dd>${esc(client.name || 'Application sans nom')}</dd>
<dt>Retour vers</dt><dd>${where}</dd>
</dl></div>`;
}

/** Formulaire de connexion (aucune session). */
export function loginPage({ params, csrf, client, redirect, error, username }) {
  const err = error ? `<div class="card error" role="alert"><strong>${esc(error)}</strong></div>` : '';
  return layout('Connexion', `
<h1>Connecte-toi pour autoriser Claude</h1>
<p>Une application demande l’accès à ton Grimoire. Connecte-toi d’abord ; tu verras ensuite exactement ce qu’elle pourra faire avant de décider.</p>
${clientBlock(client, redirect)}
${err}
<form method="post" action="/authorize" autocomplete="on">
${hidden(params, csrf)}
<input type="hidden" name="action" value="login">
<label for="username">Identifiant</label>
<input type="text" id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="64" value="${esc(username || '')}"${error || !username ? ' autofocus' : ''}>
<label for="password">Mot de passe</label>
<input type="password" id="password" name="password" autocomplete="current-password" required maxlength="200">
<div class="actions"><button type="submit" class="primary">Se connecter</button></div>
</form>
<footer>Ton mot de passe reste sur ce serveur : Claude ne le voit jamais.</footer>`);
}

const ROLE_FR = { gm: 'MJ', player: 'joueur', guest: 'invité' };

/** Écran de consentement. */
export function consentPage({ params, csrf, client, redirect, user, campaigns }) {
  const camps = campaigns.length
    ? `<ul>${campaigns.map((c) => `<li>${esc(c.name)} <span class="muted">(${esc(ROLE_FR[c.role] || c.role)})</span></li>`).join('')}</ul>`
    : '<p class="muted">Tu ne fais encore partie d’aucune campagne.</p>';
  const isGuestOnly = campaigns.length > 0 && campaigns.every((c) => c.role === 'guest');
  const loopWarn = redirect.loopback
    ? `<div class="card warn" role="note"><strong>Attention :</strong> le retour se fait vers une adresse locale de ton ordinateur. N’autorise que si c’est toi qui viens de lancer la connexion (par exemple depuis Claude Code).</div>`
    : '';
  return layout('Autoriser Claude', `
<h1>Autoriser «&nbsp;${esc(client.name || 'cette application')}&nbsp;» à accéder à ton Grimoire&nbsp;?</h1>
${clientBlock(client, redirect)}
${loopWarn}
<p>Connecté en tant que <strong>${esc(user.displayName)}</strong> <span class="muted">(${esc(user.username)})</span>.</p>
<h2>Ce que Claude pourra faire</h2>
<ul>
<li><strong>Lire ce que tu peux lire</strong> : tes notes privées, ce qui est partagé avec toi, la base commune${campaigns.some((c) => c.role === 'gm') ? ', l’antre du MJ de tes campagnes' : ''}, tes personnages et la référence SRD.</li>
<li><strong>Écrire en ton nom</strong>${isGuestOnly ? ' (aucune écriture possible : tu es invité)' : ''} : créer ou modifier des notes, les publier si tu le lui demandes, commenter, lancer des dés et appliquer des actions de jeu à tes personnages.</li>
<li><strong>Jamais plus que tes droits</strong> : Claude ne voit pas les notes privées des autres joueurs ni ce que le MJ garde pour lui.</li>
</ul>
<h2>Campagnes concernées</h2>
${camps}
<p class="muted">Tu peux retirer cet accès à tout moment depuis le Grimoire (Réglages, Connecteur Claude) ou depuis Claude.</p>
<form method="post" action="/authorize">
${hidden(params, csrf)}
<div class="actions">
<button type="submit" name="action" value="allow" class="primary">Autoriser</button>
<button type="submit" name="action" value="deny" class="secondary">Refuser</button>
</div>
<p><button type="submit" name="action" value="switch" class="link">Ce n’est pas toi&nbsp;? Changer de compte</button></p>
</form>`);
}

/** Erreur affichée sans redirection (demande invalide avant validation de l'adresse de retour, ou session expirée). */
export function errorPage({ title = 'Demande d’autorisation invalide', message, hint }) {
  return layout(title, `
<h1>${esc(title)}</h1>
<div class="card error" role="alert"><strong>${esc(message)}</strong></div>
<p class="muted">${esc(hint || 'Retourne dans Claude et relance la connexion du connecteur. Si le problème persiste, préviens l’administrateur du Grimoire.')}</p>`);
}
