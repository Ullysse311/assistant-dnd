/* Inscription par invitation : #/invite/<token>. Trois champs (nom affiché, identifiant, mot de passe) et un bouton.
   La langue suit l'appareil (bascule discrète sous le formulaire, comme à la connexion) ; le thème se choisit ensuite,
   dans l'accueil, avec le personnage. Les textes distinguent : compte seul (sans campagne), administrateur, MJ,
   joueur, invité (lecture seule). */
import { fieldHtml } from '../core/dom.js';
import { signedIn, acceptMe } from '../core/app.js';
import { langSeg, authHead } from './_shared.js';

const USER_RE = /^[a-z0-9._-]{3,32}$/;

// 4.0 (poids-3) : écran public secondaire chargé à la demande (hors du socle : squelette bref à la première ouverture)
export const lazy = { id: 'invite', scope: 'global', auth: false, layout: 'bare', title: 'invite.title' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, t } = ctx;
    const token = ctx.route.token;
    const q = ctx.use(`/api/invites/${encodeURIComponent(token)}`, { ttl: 60000 });
    const ui = ctx.ui;
    if (q.loading) return `<div class="auth">${authHead(ctx.theme, t('invite.title'), '')}<div class="card"><span class="skel"></span><span class="skel" style="width:60%"></span></div></div>`;
    if (q.error) {
      return `<div class="auth">${authHead(ctx.theme, t('invite.title'), '')}<div class="card empty"><p>${th('invite.invalid')}</p><a class="btn primary" href="#/login">${th('auth.signIn')}</a></div></div>`;
    }
    const inv = q.data || {};
    const role = ['gm', 'player', 'guest'].includes(inv.role) ? inv.role : 'player';
    // compte seul (sans campagne, éventuellement administrateur), ou adhésion à une campagne avec un rôle (QA B-15)
    const account = !!inv.accountOnly || !inv.campaignName;
    const title = account ? t('adm.inv.welcomeApp', { app: t('app.name') }) : t('invite.welcome', { campaign: inv.campaignName });
    const lead = account ? t(inv.admin ? 'adm.inv.asAdmin' : 'adm.inv.asAccount') : `${t('invite.as.' + role)}${inv.admin ? ` ${t('adm.inv.alsoAdmin')}` : ''}`;
    const after = account ? (inv.admin ? 'adm.inv.afterAdmin' : 'adm.inv.afterAccount') : role === 'guest' ? 'adm.inv.afterGuest' : role === 'gm' ? 'adm.inv.afterGm' : 'liens.invite.after';
    return `<div class="auth">${authHead(ctx.theme, title, lead)}
      <form class="card form one" data-form="register" novalidate data-key="reg-form" aria-labelledby="reg-h">
        <h2 id="reg-h">${th('invite.create')}</h2>
        ${fieldHtml({ id: 'displayName', label: t('invite.displayName'), hint: t('invite.displayNameHint'), required: true, autocomplete: 'nickname', maxlength: 60, autofocus: true })}
        ${fieldHtml({ id: 'username', label: t('auth.username'), hint: t('invite.usernameHint'), required: true, autocomplete: 'username', maxlength: 32 })}
        ${fieldHtml({ id: 'password', label: t('auth.password'), type: 'password', hint: t('invite.passwordHint'), required: true, autocomplete: 'new-password', minlength: 8, maxlength: 200 })}
        <div class="form-err" role="alert" data-key="err">${esc(ui.error || '')}</div>
        <button type="submit" class="btn primary lg block"${ui.busy ? ' disabled aria-busy="true"' : ''}>${th(ui.busy ? 'invite.creating' : account ? 'adm.inv.createBtn' : 'invite.join')}</button>
        <p class="hint center" data-key="after">${th(after)}</p>
        <p class="hint center">${th('invite.already')} <a href="#/login">${th('auth.signIn')}</a></p>
      </form>
      <div class="auth-f">${langSeg()}</div></div>`;
  },
  forms: {
    async register(form, ctx, v) {
      const err = (msg, field) => { ctx.set({ error: msg }); if (field) document.getElementById('f-' + field)?.focus(); };
      const displayName = String(v.displayName || '').trim();
      const username = String(v.username || '').trim().toLowerCase();
      const password = String(v.password || '');
      if (!displayName) return err(ctx.t('ui.required', { label: ctx.t('invite.displayName') }), 'displayName');
      if (!USER_RE.test(username)) return err(ctx.t('invite.usernameHint'), 'username');
      if (password.length < 8) return err(ctx.t('invite.passwordHint'), 'password');
      ctx.set({ busy: true, error: '' });
      try {
        const res = await ctx.api.post(`/api/invites/${encodeURIComponent(ctx.route.token)}/accept`, { displayName, username, password, lang: ctx.lang }, { queue: false, noAuthRedirect: true });
        try { acceptMe(await ctx.api.get('/api/me', { noAuthRedirect: true })); } catch (e) { /* plus tard */ }
        ctx.ui.busy = false;
        await signedIn(res.user, { campaignId: res.campaignId });
        ctx.toast(ctx.t('invite.done'), { type: 'ok' });
      } catch (e) {
        err(e.offline ? ctx.t('api.err.offline') : e.message);
        ctx.ui.busy = false; ctx.render();
      }
    },
  },
};
