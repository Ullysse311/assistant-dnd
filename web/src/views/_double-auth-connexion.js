/* Double authentification : 2e temps de la connexion (2.7, A4 ; à part depuis la 4.0, poids-3). Écran de connexion et
   lien de réinitialisation (écrans publics du socle) : code de l'appli, code de secours ou clé d'accès. Le reste (réglages,
   activation obligatoire, administration) est dans views/_double-auth.js, hors du socle. */
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { requestOptions, credentialJson, passkeysUsable } from './_double-auth-logic.js';

export const METHODS = '/api/auth/methods';

// ------------------------------------------------------------ navigateur
export const hasWebAuthn = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && typeof navigator !== 'undefined' && !!navigator.credentials?.create;
/** Clés d'accès proposées sur cet appareil (serveur en HTTPS avec un nom de domaine ou localhost, adresse du site). */
export const passkeyReady = (rpId) => passkeysUsable(rpId, typeof location !== 'undefined' ? location.hostname : '', hasWebAuthn());
/** Erreur du navigateur (annulé, délai, clé déjà là) → message lisible ; null si l'utilisateur a seulement annulé. */
export function browserError(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return null;
  if (e?.name === 'InvalidStateError') return t('mfa.pk.already');
  if (e?.name === 'SecurityError') return t('mfa.pk.security');
  if (e?.name === 'NotSupportedError') return t('mfa.pk.unsupported');
  return e?.message || t('mfa.pk.failed');
}
/** navigator.credentials.get() avec les options du serveur → JSON à renvoyer ; null si annulé. */
export async function getPasskey(options) {
  try { return credentialJson(await navigator.credentials.get({ publicKey: requestOptions(options) })); } catch (e) {
    const msg = browserError(e);
    if (msg === null) return null;
    throw new Error(msg);
  }
}

/** Champ d'un code à six chiffres (ou de secours) : clavier numérique au téléphone, remplissage par le système. */
export function codeInput({ id = 'mfaCode', label, backup = false, autofocus = false, describedBy = '' }) {
  return `<div class="field full mfa-code-f"><label for="f-${id}">${esc(label)}</label>
    <input id="f-${id}" name="${id}" class="mfa-code" type="text" inputmode="${backup ? 'text' : 'numeric'}" ${backup ? '' : 'pattern="[0-9 ]*" '}autocomplete="one-time-code" autocapitalize="none" spellcheck="false" maxlength="16" required aria-required="true"${autofocus ? ' autofocus' : ''}${describedBy ? ` aria-describedby="${describedBy}"` : ''}></div>`;
}

// ------------------------------------------------------------ 2e temps de la connexion (écran de connexion, réinitialisation)
/**
 * Formulaire du code demandé après le mot de passe. step : { token, methods, backup (mode code de secours) }, rpId :
 * site des clés d'accès (GET /api/auth/methods). Formulaire data-form="mfa-step" de la vue.
 */
export function stepHtml(ctx, step, { rpId = null, busy = false, error = '' } = {}) {
  const m = step.methods || [];
  const backup = step.backup || !m.includes('totp');
  const pk = m.includes('passkey') && passkeyReady(rpId);
  const canCode = m.includes('totp') || m.includes('backup');
  return `<form class="card form one mfa-step" data-form="mfa-step" novalidate data-key="mfa-step" aria-labelledby="mfa-step-h">
      <h2 id="mfa-step-h">${icon('shield')} ${th('mfa.step.title')}</h2>
      <p class="hint" id="mfa-step-i">${th(backup ? 'mfa.step.introBackup' : 'mfa.step.intro')}</p>
      ${canCode ? codeInput({ label: t(backup ? 'mfa.step.backupLabel' : 'mfa.code6'), backup, autofocus: !pk || m.includes('totp'), describedBy: 'mfa-step-i' }) : ''}
      <div class="form-err" role="alert" data-key="err">${esc(error)}</div>
      ${canCode ? `<button type="submit" class="btn primary lg block"${busy ? ' disabled aria-busy="true"' : ''}>${th(busy ? 'auth.signingIn' : 'mfa.step.go')}</button>` : ''}
      ${pk ? `<button type="button" class="btn lg block${canCode ? '' : ' primary'}" data-a="mfa-step-passkey">${icon('key')}<span>${th('mfa.step.passkey')}</span></button>` : ''}
      <div class="row wrap mfa-step-alt">
        ${m.includes('totp') && m.includes('backup') ? `<button type="button" class="btn ghost sm" data-a="mfa-step-mode">${th(backup ? 'mfa.step.useApp' : 'mfa.step.useBackup')}</button>` : ''}
        <button type="button" class="btn ghost sm" data-a="mfa-step-restart">${icon('undo')}<span>${th('mfa.step.restart')}</span></button>
      </div>
      <p class="hint small">${th('mfa.step.lost')}</p>
    </form>`;
}
/** 2e temps : { code } ou { credential } ; renvoie { user } (la session est ouverte par le serveur). */
export const submitStep = (step, payload) => api.post('/api/auth/login/2fa', { token: step.token, ...payload }, { queue: false, noAuthRedirect: true });
/** Clé d'accès en 2e temps (clés du compte), ou seule (sans token : clé résidente choisie par le navigateur). */
export async function passkeySignIn(step = null) {
  const o = await api.post('/api/auth/passkey/options', step ? { token: step.token } : {}, { queue: false, noAuthRedirect: true });
  const credential = await getPasskey(o);
  if (!credential) return null;
  return step ? submitStep(step, { credential }) : api.post('/api/auth/passkey/login', { credential }, { queue: false, noAuthRedirect: true });
}

/**
 * Actions et formulaire du 2e temps pour une vue (connexion, réinitialisation). done(ctx, { user }) : session ouverte ;
 * restart(ctx) : « Recommencer ». L'étape vit dans ctx.ui.step ; erreurs dans ctx.ui.error.
 */
export function stepHandlers({ done, restart }) {
  /** Code ou clé refusé : on reste au 2e temps tant qu'il reste des essais, sinon retour au mot de passe. */
  const failed = (ctx, e) => {
    const left = e.data?.error?.triesLeft;
    const over = e.code === 'mfa_step_expired' || e.code === 'account_disabled' || left === 0;
    // le code refusé s'efface tout de suite (avant le rendu) : un code saisi juste après l'erreur n'est plus effacé
    const f = document.getElementById('f-mfaCode');
    if (f) f.value = '';
    ctx.set({ busy: false, error: e.offline ? t('api.err.offline') : e.message, ...(over ? { step: null } : {}) });
    setTimeout(() => document.getElementById('f-mfaCode')?.focus(), 30);
  };
  return {
    actions: {
      async 'mfa-step-passkey'(el, ctx) {
        ctx.set({ error: '' });
        try { const res = await passkeySignIn(ctx.ui.step); if (res) await done(ctx, res); } catch (e) { failed(ctx, e); }
      },
      'mfa-step-mode': (el, ctx) => { ctx.ui.step = { ...ctx.ui.step, backup: !ctx.ui.step?.backup }; ctx.set({ error: '' }); setTimeout(() => document.getElementById('f-mfaCode')?.focus(), 30); },
      'mfa-step-restart': (el, ctx) => restart(ctx),
    },
    forms: {
      async 'mfa-step'(form, ctx, v) {
        const code = String(v.mfaCode || '').trim();
        if (!code) { ctx.set({ error: t('mfa.codeMissing') }); form.querySelector('#f-mfaCode')?.focus(); return; }
        ctx.set({ busy: true, error: '' });
        try { await done(ctx, await submitStep(ctx.ui.step, { code })); } catch (e) { failed(ctx, e); }
      },
    },
  };
}
