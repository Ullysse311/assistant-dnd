// Environnement d'essai (2.7, chantier A5) : une nouvelle version tourne sur une COPIE des données, à une adresse à part
// (node scripts/serveur.mjs essai <archive>), avant le vrai déploiement. Variable GRIMOIRE_ESSAI=1 (config.essai) :
// rien ne sort de l'instance. Toute sortie vers l'extérieur passe par sortieCoupee() avant de partir :
//   - notifications push (services/notifications.js) : coupées ; la cloche de l'appli marche (copie locale) ;
//   - Slack (services/slack.js) : refusé avec un message clair ;
//   - Claude dans l'appli (services/secrets.js) : seulement avec la clé personnelle de qui s'en sert (jamais celle du
//     serveur ni celle d'une campagne, payées par d'autres) ;
//   - rappels d'expédition et alertes automatiques aux administrateurs (server/index.js, config.alerts) : pas lancés ;
//   - courriels (services/mail.js) : file et courriel d'essai appellent sortieCoupee(ctx, 'courriel') et n'envoient rien ;
//     le résumé de la semaine et les rappels par courriel ne sont pas lancés (server/index.js).
// Le client affiche un bandeau « Environnement d'essai » (balise <meta name="grimoire-essai"> de la page, server/app.js).

/** L'instance est-elle un environnement d'essai ? */
export const estEssai = (ctx) => ctx?.config?.essai === true;

const dejaDit = new WeakMap();
/**
 * Sortie coupée ? Vrai dans un environnement d'essai (une ligne au journal la première fois pour chaque genre de sortie).
 * quoi : 'push', 'slack', 'courriel', 'ia'…
 */
export function sortieCoupee(ctx, quoi) {
  if (!estEssai(ctx)) return false;
  let vus = dejaDit.get(ctx);
  if (!vus) { vus = new Set(); dejaDit.set(ctx, vus); }
  if (!vus.has(quoi)) { vus.add(quoi); ctx.log?.info?.(`Environnement d'essai : sortie « ${quoi} » coupée (rien ne part).`); }
  return true;
}

/** Contenu de la balise <meta name="grimoire-essai"> : date de la copie des données (ISO) ou « 1 ». */
export function metaEssai(ctx) {
  const d = ctx?.config?.essaiCopie;
  return typeof d === 'string' && !Number.isNaN(Date.parse(d)) ? new Date(d).toISOString() : '1';
}

/** Page d'accueil de l'essai : la balise du bandeau ajoutée juste après <head> (texte échappé). */
export function pageEssai(html, contenu) {
  const tag = `<meta name="grimoire-essai" content="${String(contenu).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}">\n<meta name="robots" content="noindex, nofollow">`;
  return /<head>/i.test(html) ? html.replace(/<head>/i, (m) => `${m}\n${tag}`) : `${tag}\n${html}`;
}
