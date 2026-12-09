/* 3.2 (lot 8, AD10) : identité de l'instance sur l'écran de connexion (module léger, chargé avec le socle) : nom,
   emblème et couleurs réglés par l'administrateur (GET /api/instance, sans connexion), et la page d'accueil publique
   quand elle est allumée (texte de l'administrateur, campagnes que leur MJ a demandé de montrer). Réglages :
   views/_admin-identite.js. */
import { t, th, getLang } from '../core/i18n.js';
import { emblem } from '../core/icons.js';
import { esc } from '../core/util.js';
import { EMBLEMES } from '../../../shared/identite.js';

export const INSTANCE = '/api/instance';

/** Emblème de l'instance (dessiné ou image importée), taille d'emblème de l'appli. */
export function emblemeHtml(i, size = 'xl') {
  if (i?.emblem?.kind === 'image' && i.emblem.data) return `<span class="emblem ${size} adr-emb-img" aria-hidden="true"><img src="${esc(i.emblem.data)}" alt=""></span>`;
  return emblem(EMBLEMES.includes(i?.emblem?.id) ? i.emblem.id : 'blason', size);
}
export const varsCouleurs = (i) => (i?.colors ? `--inst-1:${esc(i.colors.primary)};--inst-2:${esc(i.colors.accent)}` : '');

/**
 * En-tête de l'écran de connexion : identité de l'instance si elle a un nom, sinon `repli` (en-tête habituel).
 * @param {any} ctx
 * @param {string} sous sous-titre
 * @param {string} repli
 */
export function enteteInstance(ctx, sous, repli) {
  if (ctx.api.mock.enabled) return repli;
  const i = ctx.use(INSTANCE, { ttl: 300000 }).data;
  if (!i?.name) return repli;
  return `<header class="auth-h adr-inst" data-key="auth-h" style="${varsCouleurs(i)}">${emblemeHtml(i, 'xl')}<h1>${esc(i.name)}</h1>${sous ? `<p>${esc(sous)}</p>` : ''}<p class="small adr-inst-by">${th('adr.id.by')}</p></header>`;
}

/** Page d'accueil publique (sous le formulaire de connexion), si l'administrateur l'a allumée. */
export function pageAccueil(ctx) {
  if (ctx.api.mock.enabled) return '';
  const i = ctx.use(INSTANCE, { ttl: 300000 }).data;
  const p = i?.publicPage;
  if (!p) return '';
  const texte = (getLang() === 'en' ? p.text?.en || p.text?.fr : p.text?.fr || p.text?.en) || '';
  const camps = (p.campaigns || []).map((c) => `<li><span class="t">${esc(c.name)}</span>${c.pitch ? `<br><span class="s">${esc(c.pitch)}</span>` : ''}</li>`).join('');
  return `<section class="card adr-accueil" data-key="adr-accueil" aria-labelledby="adr-accueil-h" style="${varsCouleurs(i)}">
    <h2 id="adr-accueil-h">${th('adr.id.welcome', { name: i.name || t('app.name') })}</h2>
    ${texte ? `<p class="adr-accueil-txt">${esc(texte)}</p>` : ''}
    ${camps ? `<h3>${th('adr.id.campaigns')}</h3><ul class="list">${camps}</ul>` : ''}
    <p class="small muted">${th('adr.id.inviteOnly')}</p></section>`;
}

