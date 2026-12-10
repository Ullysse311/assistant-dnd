/* Musique (4.0, chantier musique) : Réglages → Musique (fichier « _ » : pas une vue). Lier son propre compte Spotify
   (tout utilisateur), voir à quel compte il est lié, le délier ; l'administrateur y lit l'adresse de retour à déclarer
   chez Spotify, et l'explication quand SPOTIFY_CLIENT_ID n'est pas réglé.
   Le serveur décide de tout (services/spotify.js : PKCE, jetons chiffrés, jamais renvoyés ici) : lier = demander au
   serveur l'adresse d'autorisation de Spotify, puis y aller ; Spotify revient sur le serveur, qui nous ramène ici. */
import { registerGlobalActions } from '../core/actions.js';
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { toast, confirm } from '../core/dom.js';
import { copyBtn, skel, loadError } from './_outils.js';

export const MINE = '/api/me/spotify';

/** Section visible : Spotify activé sur le serveur, ou administrateur (pour lui expliquer comment l'activer). */
export const musiqueVisible = (ctx) => !!ctx.features?.spotify || !!ctx.me?.isAdmin;

/** Réglages → Musique. */
export function musiqueSection(ctx) {
  const q = ctx.use(MINE);
  if (q.loading && !q.data) return skel(2);
  if (q.error) return loadError(q.error, MINE);
  const s = q.data || {};
  const redirect = s.redirectUri ? `<div class="field" data-key="mu-redirect"><span class="lbl">${th('mu.set.redirect')}</span><div class="ou-copybox"><code class="grow">${esc(s.redirectUri)}</code>${copyBtn(s.redirectUri)}</div></div>` : '';
  if (!s.available) return `<p class="muted" data-key="mu-off">${th('mu.set.off')}</p>${ctx.me?.isAdmin ? `<p class="hint">${th('mu.set.offAdmin')}</p>${redirect}` : ''}`;
  const essai = s.essai ? `<div class="banner warn" role="status" data-key="mu-essai">${icon('lock')}<div>${th('mu.set.essai')}</div></div>` : '';
  const failed = s.lastError && !s.linked ? `<div class="banner bad" role="alert" data-key="mu-failed">${icon('x')}<div>${th('mu.set.failed', { why: t(`mu.err.${s.lastError.code}`) })}</div></div>` : '';
  const state = s.linked
    ? `<p data-key="mu-linked"><span class="pill ok">${icon('check')}<span>${th('mu.set.linked', { name: s.linked.name || '—', date: ctx.fmtDate(s.linked.linkedAt, 'medium') })}</span></span></p>
       <div class="row"><button type="button" class="btn" data-a="mu-unlink">${icon('x')}<span>${th('mu.set.unlink')}</span></button></div>
       <p class="hint small">${th('mu.set.revoke')}</p>`
    : `<div class="row"><button type="button" class="btn primary" data-a="mu-link"${s.essai ? ' disabled' : ''}>${icon('link')}<span>${th('mu.set.link')}</span></button></div>`;
  return `<div class="sec" data-key="mu-acc"><h3>${th('mu.set.title')}</h3><p class="hint">${th('mu.set.intro')}</p>${essai}${failed}${state}<p class="hint small">${th('mu.set.premium')}</p>${redirect}</div>`;
}

registerGlobalActions({
  'mu-link': async (el) => {
    el.disabled = true;
    try {
      const r = await api.post(MINE + '/link', { retour: location.hash || '#/settings/musique' }, { queue: false, label: 'spotify' });
      toast(t('mu.set.linking'));
      location.assign(r.url);
    } catch (e) {
      if (el.isConnected) el.disabled = false;
      throw e;
    }
  },
  'mu-unlink': async () => {
    if (!(await confirm(t('mu.set.unlinkConfirm'), { danger: true, ok: t('mu.set.unlink') }))) return;
    const r = await api.del(MINE, { queue: false, label: 'spotify' });
    store.set(MINE, r);
    store.invalidateWhere((k) => k.includes('/musique'));
    toast(t('mu.set.unlinked'), { type: 'ok' });
  },
});
