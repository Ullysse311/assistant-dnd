/* Double authentification et clés d'accès (2.7, A4) : morceaux d'interface partagés (fichier « _ » : pas une vue).
   - Réglages → Connexion et sécurité (mfaSection) et écran d'activation obligatoire (views/double-auth.js) : appli
     d'authentification (QR code maison, secret en texte, premier code), codes de secours montrés une seule fois, clés
     d'accès (le navigateur les gère : navigator.credentials, aucune bibliothèque).
   - 2e temps de la connexion (stepHtml / submitStep) : écran de connexion et lien de réinitialisation.
   - Réglages → Administration (adminMfaPanel) : obligation, état de chaque compte, réinitialisation d'un membre.
   Le serveur décide de tout (services/mfa.js) ; ici, rien n'est gardé au-delà de l'écran : le secret et les codes de
   secours ne vivent qu'en mémoire, liés au compte affiché, et partent dès qu'on a fini (ou au bout de 15 minutes). */
import { registerGlobalActions } from '../core/actions.js';
import { fieldHtml, sheet } from '../core/dom.js';
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon, P } from '../core/icons.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { getMe, setMe } from '../core/prefs.js';
import { acceptMe, app } from '../core/app.js';
import { copyBtn, skel, loadError, deviceName } from './_outils.js';
import { creationOptions, requestOptions, credentialJson, passkeysUsable, groupSecret, backupText, factorState } from './_double-auth-logic.js';

// icône de Réglages → Connexion et sécurité (dessin original, 24×24, trait)
Object.assign(P, { fingerprint: 'M5.5 9a7 7 0 0 1 13 0M8 12a4 4 0 0 1 8 0v2a8 8 0 0 1-1.2 4.5M12 12v2.5a11 11 0 0 1-2 6M8 15.5a12 12 0 0 1-1.5 4M18.6 13a13 13 0 0 1-.6 4' });

export const MFA = '/api/me/2fa';
export const METHODS = '/api/auth/methods';
export const ADMIN_MFA = '/api/admin/mfa';

// ------------------------------------------------------------ navigateur
export const hasWebAuthn = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && typeof navigator !== 'undefined' && !!navigator.credentials?.create;
/** Clés d'accès proposées sur cet appareil (serveur en HTTPS avec un nom de domaine ou localhost, adresse du site). */
export const passkeyReady = (rpId) => passkeysUsable(rpId, typeof location !== 'undefined' ? location.hostname : '', hasWebAuthn());
/** Erreur du navigateur (annulé, délai, clé déjà là) → message lisible ; null si l'utilisateur a seulement annulé. */
function browserError(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return null;
  if (e?.name === 'InvalidStateError') return t('mfa.pk.already');
  if (e?.name === 'SecurityError') return t('mfa.pk.security');
  if (e?.name === 'NotSupportedError') return t('mfa.pk.unsupported');
  return e?.message || t('mfa.pk.failed');
}
/** navigator.credentials.create() avec les options du serveur → JSON à renvoyer ; null si annulé. */
export async function createPasskey(options) {
  try { return credentialJson(await navigator.credentials.create({ publicKey: creationOptions(options) })); } catch (e) {
    const msg = browserError(e);
    if (msg === null) return null;
    throw new Error(msg);
  }
}
/** navigator.credentials.get() avec les options du serveur → JSON à renvoyer ; null si annulé. */
export async function getPasskey(options) {
  try { return credentialJson(await navigator.credentials.get({ publicKey: requestOptions(options) })); } catch (e) {
    const msg = browserError(e);
    if (msg === null) return null;
    throw new Error(msg);
  }
}

// ------------------------------------------------------------ secrets montrés une fois (mémoire seule, liés au compte)
const SECRET_TTL = 15 * 60_000;
let shown = null; // { owner, setup: { secret, uri }, codes: [..], at }
const mine = () => (shown && shown.owner === getMe()?.id && Date.now() - shown.at < SECRET_TTL ? shown : null);
const keep = (patch) => { shown = { ...(mine() || { owner: getMe()?.id }), ...patch, at: Date.now() }; app.render(); };
/** Fait venir les codes de secours à l'écran (la page a raccourci : le formulaire d'activation est parti). */
const showCodes = () => setTimeout(() => document.querySelector('[data-key="mfa-codes"]')?.scrollIntoView({ block: 'start', behavior: 'auto' }), 120);
/** Des codes de secours sont à l'écran (pas encore notés). */
export const codesShown = () => !!mine()?.codes;
const forget = (what) => { if (!shown) return; if (what) delete shown[what]; if (!what || (!shown.setup && !shown.codes)) shown = null; app.render(); };

/** Après un changement : état relu (Réglages) et compte relu (l'obligation d'activer peut avoir changé). */
async function refresh() {
  store.invalidate(MFA, { exact: true });
  try { const r = await api.get('/api/me'); acceptMe(r); if (r?.user) setMe(r.user); } catch { /* plus tard */ }
}

// ------------------------------------------------------------ petite feuille de saisie (mot de passe non rogné)
/**
 * Feuille avec des champs (fieldHtml). o : { title, intro, ok, danger, fields, onSubmit }. Sans onSubmit : résout les
 * valeurs brutes (un mot de passe n'est jamais rogné) ou null. Avec onSubmit(v) (asynchrone) : la feuille reste ouverte
 * pendant l'envoi ; une erreur (mot de passe faux, code faux) s'affiche dans la feuille, qui attend une correction ;
 * résout le résultat de onSubmit, ou null si l'on ferme.
 */
export function askForm({ title, intro = '', ok, danger = false, fields, onSubmit }) {
  return new Promise((res) => {
    const body = `${intro ? `<div class="intro">${intro}</div>` : ''}<form class="form" novalidate>${fields.map((f) => (f.html ? f.html : fieldHtml(f))).join('')}<div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
    let result = null;
    const s = sheet({
      title: esc(title), body, cls: 'mfa-sheet',
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok || t('ui.ok'))}</button>`,
      onClose: () => res(result),
    });
    const f = s.el.querySelector('form');
    const err = f.querySelector('.form-err');
    const btn = s.el.querySelector('[data-ok]');
    let busy = false;
    const submit = async (e) => {
      e?.preventDefault();
      if (busy) return;
      const v = {};
      for (const fl of fields) { const el = f.querySelector(`[name="${fl.id}"]`); v[fl.id] = el ? (fl.type === 'password' ? el.value : el.value.trim()) : ''; }
      const miss = fields.find((fl) => fl.required && !v[fl.id]);
      if (miss) { err.textContent = t('ui.required', { label: miss.label }); f.querySelector(`[name="${miss.id}"]`)?.focus(); return; }
      if (!onSubmit) { result = v; s.close(v); return; }
      busy = true; btn.disabled = true; btn.setAttribute('aria-busy', 'true');
      try {
        result = (await onSubmit(v)) ?? v;
        s.close(result);
      } catch (x) {
        err.textContent = x?.offline ? t('api.err.offline') : x?.message || t('api.err.error');
        const pw = f.querySelector('[name="password"]');
        const bad = x?.code === 'bad_password' ? pw : x?.code === 'bad_code' ? f.querySelector('[name="code"]') : null;
        if (bad) { bad.value = ''; bad.focus(); }
      } finally { busy = false; btn.disabled = false; btn.removeAttribute('aria-busy'); }
    };
    f.addEventListener('submit', submit);
    btn.onclick = submit;
    f.addEventListener('input', () => { err.textContent = ''; });
  });
}
const pwField = (autofocus = true) => ({ id: 'password', label: t('mfa.pw'), type: 'password', required: true, autofocus, autocomplete: 'current-password', maxlength: 200, full: true });
/** Champ d'un code à six chiffres (ou de secours) : clavier numérique au téléphone, remplissage par le système. */
export function codeInput({ id = 'mfaCode', label, backup = false, autofocus = false, describedBy = '' }) {
  return `<div class="field full mfa-code-f"><label for="f-${id}">${esc(label)}</label>
    <input id="f-${id}" name="${id}" class="mfa-code" type="text" inputmode="${backup ? 'text' : 'numeric'}" ${backup ? '' : 'pattern="[0-9 ]*" '}autocomplete="one-time-code" autocapitalize="none" spellcheck="false" maxlength="16" required aria-required="true"${autofocus ? ' autofocus' : ''}${describedBy ? ` aria-describedby="${describedBy}"` : ''}></div>`;
}

// ------------------------------------------------------------ codes de secours
function codesHtml(ctx, codes, { done = 'mfa-codes-done' } = {}) {
  const me = ctx.me || {};
  const text = backupText(codes, { title: t('mfa.codes.fileTitle'), account: `${me.displayName || ''} (@${me.username || ''})`, date: ctx.fmtDate(new Date().toISOString(), 'medium'), note: t('mfa.codes.fileNote') });
  return `<div class="banner ok mfa-codes" role="status" data-key="mfa-codes">${icon('key')}<div class="grow">
      <b>${th('mfa.codes.title')}</b><p class="hint">${th('mfa.codes.hint')}</p>
      <ol class="mfa-codelist" data-key="codelist">${codes.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
      <div class="row wrap">${copyBtn(text, t('mfa.codes.copy'))}<button type="button" class="btn sm" data-a="mfa-codes-dl" data-text="${esc(text)}">${icon('down')}<span>${th('mfa.codes.download')}</span></button></div>
      <div class="row"><button type="button" class="btn primary" data-a="${done}">${icon('check')}<span>${th('mfa.codes.done')}</span></button></div></div></div>`;
}

// ------------------------------------------------------------ appli d'authentification
// 3.2 (UX13) : le dessin du QR code (core/qr.js) n'est chargé qu'au moment d'activer l'appli, hors du socle ; sans lui,
// le secret à recopier et le lien « Ouvrir l'appli » suffisent
/** @type {null | ((text: string, o?: { label?: string }) => string)} */
let qrSvg = null;
const chargerQr = async () => {
  if (qrSvg) return;
  try { qrSvg = (await import('../core/qr.js')).qrSvg; } catch { /* hors ligne ou morceau introuvable : sans QR code */ }
};
function setupHtml(ctx, setup) {
  const label = t('mfa.totp.qrLabel');
  let qr = '';
  try { qr = qrSvg ? qrSvg(setup.uri, { label }) : ''; } catch { qr = ''; }
  return `<div class="mfa-setup" data-key="mfa-setup">
    <ol class="mfa-steps">
      <li>${th('mfa.totp.step1')}</li>
      <li>${th('mfa.totp.step2')}
        <div class="mfa-qr" data-key="qr">${qr}</div>
        <p class="hint">${th('mfa.totp.manual')}</p>
        <div class="ou-copybox mfa-secret"><code class="grow" data-key="secret">${esc(groupSecret(setup.secret))}</code>${copyBtn(setup.secret)}</div>
        <p class="hint small">${th('mfa.totp.manualHint')}</p>
        <p><a class="btn sm ghost" href="${esc(setup.uri)}">${icon('link')}<span>${th('mfa.totp.openApp')}</span></a></p></li>
      <li>${th('mfa.totp.step3')}
        <form class="form mfa-confirm" data-form="mfa-confirm" data-key="f-mfa-confirm" novalidate>
          ${codeInput({ label: t('mfa.code6') })}
          <div class="form-err" role="alert">${esc(ctx.ui.mfaErr || '')}</div>
          <div class="row full"><button type="submit" class="btn primary">${icon('check')}<span>${th('mfa.totp.confirm')}</span></button>
          <button type="button" class="btn ghost" data-a="mfa-setup-cancel">${th('ui.cancel')}</button></div>
        </form></li>
    </ol></div>`;
}
function totpBlock(ctx, s, sec) {
  if (sec?.setup && !s.totp.enabled) return setupHtml(ctx, sec.setup);
  if (s.totp.enabled) {
    return `<p class="mfa-state ok" data-key="totp-on">${icon('check')}<span>${th('mfa.totp.on', { date: ctx.fmtDate(s.totp.since, 'medium') })}</span></p>
      <div class="row wrap"><button type="button" class="btn ghost danger" data-a="mfa-totp-off">${icon('x')}<span>${th('mfa.totp.disable')}</span></button></div>`;
  }
  return `<p class="hint">${th('mfa.totp.intro')}</p>
    <div class="row wrap"><button type="button" class="btn primary" data-a="mfa-totp-start">${icon('shield')}<span>${th('mfa.totp.start')}</span></button></div>`;
}

// ------------------------------------------------------------ clés d'accès
function passkeysBlock(ctx, s) {
  const list = s.passkeys || [];
  const ready = s.passkeysAvailable && passkeyReady(s.rpId);
  const rows = list.length ? `<ul class="list mfa-keys" data-key="keys">${list.map((k) => `<li data-key="pk-${esc(k.id)}"><span class="grow"><span class="t">${icon('key')} ${esc(k.name)}</span>${k.backedUp ? ` <span class="pill line">${th('mfa.pk.synced')}</span>` : ''}<br>
      <span class="s">${th('mfa.pk.added', { date: ctx.fmtDate(k.createdAt, 'medium') })} · ${k.lastUsedAt ? th('mfa.pk.used', { when: ctx.fmtRel(k.lastUsedAt) }) : th('mfa.pk.never')}</span></span>
      <span class="row mfa-key-acts"><button type="button" class="btn sm ghost" data-a="mfa-pk-rename" data-id="${esc(k.id)}" data-name="${esc(k.name)}">${icon('edit')}<span>${th('mfa.pk.rename')}<span class="sr"> ${esc(k.name)}</span></span></button>
      <button type="button" class="btn sm ghost danger" data-a="mfa-pk-remove" data-id="${esc(k.id)}" data-name="${esc(k.name)}">${icon('trash')}<span>${th('mfa.pk.remove')}<span class="sr"> ${esc(k.name)}</span></span></button></span></li>`).join('')}</ul>` : '';
  let add;
  if (!s.passkeysAvailable) add = `<p class="hint" data-key="pk-off">${icon('lock')} ${th('mfa.pk.serverOff')}</p>`;
  else if (!ready) add = `<p class="hint" data-key="pk-here">${icon('lock')} ${th(hasWebAuthn() ? 'mfa.pk.otherAddress' : 'mfa.pk.browserOff', { site: s.rpId })}</p>`;
  else add = list.length >= (s.limits?.passkeys || 20) ? `<p class="hint">${th('mfa.pk.max', { n: s.limits?.passkeys || 20 })}</p>` : `<div class="row wrap"><button type="button" class="btn${list.length || s.totp.enabled ? '' : ' primary'}" data-a="mfa-pk-add">${icon('plus')}<span>${th('mfa.pk.add')}</span></button></div>`;
  return `<p class="hint">${th('mfa.pk.intro')}</p>${rows}${add}`;
}

// ------------------------------------------------------------ section complète
/**
 * État et réglages de la double authentification du compte. o.forced : écran d'activation obligatoire (pas de
 * désactivation, pas de gestion des codes : seulement activer).
 */
export function mfaBody(ctx, { forced = false } = {}) {
  if (ctx.api.mock.enabled) return `<p class="hint">${th('mfa.mock')}</p>`;
  const q = ctx.use(MFA);
  if (q.loading) return skel(3);
  if (q.error) return loadError(q.error, MFA);
  const s = q.data || {};
  const sec = mine();
  const st = factorState(s);
  const pills = `<span class="pill ${s.enabled ? 'ok' : 'line'}" data-key="mfa-pill">${icon(s.enabled ? 'check' : 'lock')}${th(s.enabled ? 'mfa.on' : 'mfa.off')}</span>${s.required ? ` <span class="pill ${s.mustEnroll ? 'warn' : 'line'}" data-key="mfa-req">${th('mfa.required')}</span>` : ''}`;
  const status = `<div class="mfa-status" data-key="mfa-status"><p>${pills}</p><p class="hint">${th(`mfa.state.${st}`)}${s.mustEnroll ? ` ${th('mfa.mustEnroll')}` : s.required ? ` ${th('mfa.requiredHint')}` : forced ? '' : ` ${th('mfa.optional')}`}</p></div>`;
  const codes = sec?.codes ? codesHtml(ctx, sec.codes) : '';
  const backup = s.enabled && !forced ? `<div class="sec" data-key="mfa-backup"><h3>${th('mfa.backup.title')}</h3>
      <p class="hint">${th('mfa.backup.left', { n: s.backupLeft })} ${th('mfa.backup.hint')}</p>
      ${s.backupLeft <= 3 ? `<p class="banner warn" role="status">${th('mfa.backup.low')}</p>` : ''}
      <div class="row wrap"><button type="button" class="btn" data-a="mfa-backup-new">${icon('refresh')}<span>${th('mfa.backup.new')}</span></button></div></div>` : '';
  return `${status}${codes}
    <div class="sec" data-key="mfa-totp"><h3>${icon('shield')} ${th('mfa.totp.title')}</h3>${forced && s.totp.enabled ? `<p class="mfa-state ok">${icon('check')}<span>${th('mfa.totp.on', { date: ctx.fmtDate(s.totp.since, 'medium') })}</span></p>` : totpBlock(ctx, s, sec)}</div>
    <div class="sec" data-key="mfa-keys"><h3>${icon('key')} ${th('mfa.pk.title')}</h3>${passkeysBlock(ctx, s)}</div>
    ${backup}`;
}

/** Réglages → Connexion et sécurité. */
export const mfaSection = (ctx) => `<p class="hint">${th('mfa.intro')}</p>${mfaBody(ctx)}`;

// ------------------------------------------------------------ actions (globales : Réglages, écran obligatoire)
const status = () => store.get(MFA) || {};
registerGlobalActions({
  'mfa-totp-start': async (el, ctx) => {
    const r = await askForm({ title: t('mfa.totp.start'), intro: `<p>${th('mfa.pwWhy')}</p>`, ok: t('mfa.continue'), fields: [pwField()],
      onSubmit: (v) => api.post(`${MFA}/totp/start`, { password: v.password }, { queue: false }) });
    if (!r) return;
    ctx.ui.mfaErr = '';
    await chargerQr();
    keep({ setup: { secret: r.secret, uri: r.uri } });
    setTimeout(() => document.querySelector('[data-key="mfa-setup"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  },
  'mfa-setup-cancel': () => forget('setup'),
  'mfa-codes-done': () => forget('codes'),
  'mfa-codes-dl': (el) => {
    const blob = new Blob([el.dataset.text || ''], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = t('mfa.codes.fileName');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  'mfa-totp-off': async (el, ctx) => {
    const s = status();
    const intro = `<p>${th('mfa.totp.disableWhy')}</p>${s.passkeys?.length ? `<p class="hint">${th('mfa.totp.disableKeys')}</p>` : `<p class="hint">${th('mfa.totp.disableCodes')}</p>`}`;
    const r = await askForm({ title: t('mfa.totp.disable'), intro, ok: t('mfa.totp.disableGo'), danger: true, fields: [pwField(), { id: 'code', html: codeInput({ id: 'code', label: t('mfa.codeAny'), backup: true }), label: t('mfa.codeAny'), required: true }],
      onSubmit: (v) => api.post(`${MFA}/totp/disable`, { password: v.password, code: v.code }, { queue: false }) });
    if (!r) return;
    await refresh();
    ctx.toast(t('mfa.totp.disabled'), { type: 'ok' });
  },
  'mfa-backup-new': async (el, ctx) => {
    const r = await askForm({ title: t('mfa.backup.new'), intro: `<p>${th('mfa.backup.newWhy')}</p>`, ok: t('mfa.backup.newGo'), fields: [pwField()],
      onSubmit: (v) => api.post(`${MFA}/backup-codes`, { password: v.password }, { queue: false }) });
    if (!r) return;
    keep({ codes: r.backupCodes });
    showCodes();
    await refresh();
    ctx.toast(t('mfa.backup.made'), { type: 'ok' });
  },
  'mfa-pk-add': async (el, ctx) => {
    // mot de passe vérifié par le serveur, puis l'appareil crée la clé (empreinte, visage, code), puis le serveur la vérifie
    const r = await askForm({ title: t('mfa.pk.add'), intro: `<p>${th('mfa.pk.addWhy')}</p>`, ok: t('mfa.continue'), fields: [
      { id: 'name', label: t('mfa.pk.name'), value: deviceName(navigator.userAgent), maxlength: 60, required: true, hint: t('mfa.pk.nameHint'), full: true, autocomplete: 'off' },
      pwField(false)],
    onSubmit: async (v) => {
      const o = await api.post(`${MFA}/passkeys/options`, { password: v.password }, { queue: false });
      const credential = await createPasskey(o);
      if (!credential) return { cancelled: true };
      return api.post(`${MFA}/passkeys`, { credential, name: v.name }, { queue: false });
    } });
    if (!r) return;
    if (r.cancelled) { ctx.toast(t('mfa.pk.cancelled')); return; }
    if (r.backupCodes) { keep({ codes: r.backupCodes }); showCodes(); }
    await refresh();
    ctx.toast(t('mfa.pk.added.toast', { name: r.passkey?.name || '' }), { type: 'ok' });
  },
  'mfa-pk-rename': async (el, ctx) => {
    const r = await askForm({ title: t('mfa.pk.rename'), ok: t('ui.save'), fields: [{ id: 'name', label: t('mfa.pk.name'), value: el.dataset.name || '', maxlength: 60, required: true, autofocus: true, full: true }],
      onSubmit: (v) => api.patch(`${MFA}/passkeys/${encodeURIComponent(el.dataset.id)}`, { name: v.name }, { queue: false }) });
    if (!r) return;
    store.invalidate(MFA, { exact: true });
    ctx.toast(t('ui.saved'), { type: 'ok' });
  },
  'mfa-pk-remove': async (el, ctx) => {
    const r = await askForm({ title: t('mfa.pk.removeQ', { name: el.dataset.name || '' }), intro: `<p>${th('mfa.pk.removeWhy')}</p>`, ok: t('mfa.pk.remove'), danger: true, fields: [pwField()],
      onSubmit: (v) => api.post(`${MFA}/passkeys/${encodeURIComponent(el.dataset.id)}/remove`, { password: v.password }, { queue: false }) });
    if (!r) return;
    await refresh();
    ctx.toast(t('mfa.pk.removed', { name: el.dataset.name || '' }), { type: 'ok' });
  },
  // ---- administration
  'adm-mfa-policy': async (el, ctx) => {
    const k = el.dataset.k;
    const on = el.checked;
    const q = t(`mfa.adm.policyQ.${k}.${on ? 'on' : 'off'}`);
    if (!(await ctx.confirm(q, { ok: t(on ? 'mfa.adm.require' : 'mfa.adm.relax') }))) { el.checked = !on; return; }
    try {
      await api.put(`${ADMIN_MFA}/policy`, { [k]: on, confirm: true }, { queue: false });
    } catch (e) { el.checked = !on; throw e; }
    store.invalidate(ADMIN_MFA, { exact: true });
    store.invalidate('/api/admin/audit');
    await refresh(); // l'administrateur lui-même peut être concerné
    ctx.toast(t('mfa.adm.policySaved'), { type: 'ok' });
  },
  'adm-mfa-reset': async (el, ctx) => {
    const name = el.dataset.name || '';
    if (!(await ctx.confirm(t('mfa.adm.resetQ', { name }), { title: t('mfa.adm.reset'), danger: true, ok: t('mfa.adm.resetGo') }))) return;
    await api.post(`/api/admin/users/${encodeURIComponent(el.dataset.uid)}/2fa/reset`, { confirm: true }, { queue: false });
    store.invalidate(ADMIN_MFA, { exact: true });
    store.invalidate('/api/admin/audit');
    ctx.toast(t('mfa.adm.resetDone', { name }), { type: 'ok' });
  },
});

export const mfaForms = {
  async 'mfa-confirm'(form, ctx, v) {
    const code = String(v.mfaCode || '').trim();
    if (!code) { ctx.set({ mfaErr: t('mfa.codeMissing') }); form.querySelector('#f-mfaCode')?.focus(); return; }
    try {
      const r = await api.post(`${MFA}/totp/confirm`, { code }, { queue: false });
      ctx.ui.mfaErr = '';
      keep({ setup: null, codes: r.backupCodes });
      showCodes();
      await refresh();
      ctx.toast(t('mfa.totp.enabled'), { type: 'ok' });
    } catch (e) {
      ctx.set({ mfaErr: e.message });
      const f = document.getElementById('f-mfaCode');
      if (f) { f.value = ''; f.focus(); }
    }
  },
};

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

// ------------------------------------------------------------ administration
/** Réglages → Administration : obligation (administrateurs, MJ), comptes protégés, réinitialisation d'un membre. */
export function adminMfaPanel(ctx) {
  const q = ctx.use(ADMIN_MFA, { ttl: 20000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, ADMIN_MFA);
  const { policy = {}, items = [] } = q.data || {};
  const box = (k) => `<label class="check" data-key="pol-${k}"><input type="checkbox" data-a="adm-mfa-policy" data-k="${k}"${policy[k] ? ' checked' : ''}><span>${th(`mfa.adm.req.${k}`)}<small>${th(`mfa.adm.req.${k}.h`)}</small></span></label>`;
  const shownList = items.filter((u) => u.enabled || u.required);
  const others = items.length - shownList.length;
  const on = items.filter((u) => u.enabled).length, missing = items.filter((u) => u.required && !u.enabled && !u.disabled).length;
  const row = (u) => {
    const name = u.displayName || u.username;
    const me = u.id === ctx.me?.id;
    const pills = [
      u.totp ? `<span class="pill line">${icon('shield')}${th('mfa.adm.app')}</span>` : '',
      u.passkeys ? `<span class="pill line">${icon('key')}${th('mfa.adm.keys', { n: u.passkeys })}</span>` : '',
      u.enabled ? `<span class="pill line">${th('mfa.adm.codes', { n: u.backupLeft })}</span>` : '',
      u.required && !u.enabled ? `<span class="pill warn">${th('mfa.adm.missing')}</span>` : '',
      u.disabled ? `<span class="pill bad">${icon('lock')}${th('adm.u.blocked')}</span>` : '',
    ].join('');
    const btn = u.enabled && !me ? `<button type="button" class="btn sm ghost danger" data-a="adm-mfa-reset" data-uid="${esc(u.id)}" data-name="${esc(name)}">${icon('refresh')}<span>${th('mfa.adm.reset')}<span class="sr"> ${esc(name)}</span></span></button>` : me && u.enabled ? `<span class="small muted">${th('mfa.adm.self')}</span>` : '';
    return `<li data-key="mu-${esc(u.id)}"><span class="grow"><span class="t">${esc(name)}</span> <span class="s">@${esc(u.username)}${me ? ` · ${th('adm.u.you')}` : ''}</span><br><span class="mfa-pills">${pills}</span></span>${btn}</li>`;
  };
  return `<p class="hint">${th('mfa.adm.hint')}</p>
    <fieldset class="field" data-key="mfa-policy"><legend>${th('mfa.adm.policy')}</legend>${box('admins')}${box('gms')}<p class="hint">${th('mfa.adm.players')}</p></fieldset>
    <p class="small muted" role="status" data-key="mfa-count">${th('mfa.adm.count', { n: on, total: items.length })}${missing ? ` · ${th('mfa.adm.missingN', { n: missing })}` : ''}</p>
    ${shownList.length ? `<ul class="list mfa-users" data-key="mfa-users">${shownList.map(row).join('')}</ul>` : ''}
    ${others ? `<p class="hint small">${th('mfa.adm.others', { n: others })}</p>` : ''}
    <p class="hint small">${th('mfa.adm.cli')}</p>`;
}
