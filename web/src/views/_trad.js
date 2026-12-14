/* 4.2 (contenu-bilingue) : lecture des pages traduites. Logique pure (sans DOM ni requête), testée par
   test/web/trad.test.js, et la petite mention affichée sur une page.

   Une entrée lue du serveur porte `lang` (langue de l'original) et, quand elle est traduite, `trad` = { lang, title,
   body (page) ou excerpt (listes), stale, byName, at } ; une ligne de lien (liens, rétroliens) porte au plus
   `trad` = { lang, title }. Le lecteur dont la langue d'interface est celle de la traduction lit la traduction, les
   autres l'original ; « Voir l'original » / « Lire la traduction » bascule une page (choix gardé pour la session de
   l'onglet). Rien ici ne modifie l'entrée : l'édition, les enregistrements et l'annulation partent toujours de
   e.title / e.body (l'original), jamais du texte affiché. */

/** Choix du lecteur pour une page : id → 'orig' | 'trad'. */
const choix = new Map();

/** Langue de lecture du contenu : celle de l'interface. */
export const langueLecteur = (ctx) => (ctx?.lang === 'en' ? 'en' : 'fr');
const autre = (l) => (l === 'en' ? 'fr' : 'en');
const valide = (l) => l === 'fr' || l === 'en';
/** Langue de l'original d'une entrée (ou d'une ligne de lien), ou null si on ne la connaît pas. */
export const langueOriginale = (e) => (valide(e?.lang) ? e.lang : e?.trad && valide(e.trad.lang) ? autre(e.trad.lang) : null);
/** La traduction est-elle dans la langue du lecteur (et l'original dans l'autre) ? */
export const tradPourLecteur = (ctx, e) => !!(e?.trad && e.trad.lang === langueLecteur(ctx) && langueOriginale(e) !== e.trad.lang);
/** Lit-on la traduction de cette entrée ? Choix du lecteur d'abord, sinon traduction dans sa langue. */
export function litTrad(ctx, e) {
  if (!e?.trad || !valide(e.trad.lang)) return false;
  const c = e.id ? choix.get(e.id) : undefined;
  if (c) return c === 'trad';
  return tradPourLecteur(ctx, e);
}
/** Titre affiché (traduit ou original). */
export const titreLu = (ctx, e) => (litTrad(ctx, e) && e.trad.title ? String(e.trad.title) : String(e?.title ?? ''));
/** Texte affiché (Markdown, traduit ou original). */
export const texteLu = (ctx, e) => (litTrad(ctx, e) ? String(e.trad.body ?? e.trad.excerpt ?? '') : String(e?.body ?? ''));
/** Extrait affiché d'une ligne de liste. */
export const extraitLu = (ctx, e) => (litTrad(ctx, e) && e.trad.excerpt != null ? String(e.trad.excerpt) : String(e?.excerpt ?? ''));
/** Langue du texte affiché (attribut lang du HTML), '' si inconnue. */
export const langueLue = (ctx, e) => (litTrad(ctx, e) ? e.trad.lang : langueOriginale(e) || '');
/** Attribut ` lang="…"` du texte affiché quand il n'est pas dans la langue de l'interface (sinon rien). */
export const attrLangue = (ctx, e) => { const l = langueLue(ctx, e); return l && l !== langueLecteur(ctx) ? ` lang="${l}"` : ''; };
/** Bascule original ↔ traduction pour une page ; rend vrai si l'on lit maintenant la traduction. */
export function basculer(ctx, e) {
  const t = !litTrad(ctx, e);
  choix.set(e.id, t ? 'trad' : 'orig');
  return t;
}
/** Oublie les choix (changement de compte, tests). */
export const oublierChoix = () => choix.clear();

/**
 * État de la mention d'une page : null (pas de traduction), sinon { lu: 'trad'|'orig', de (langue de l'original),
 * vers (langue de la traduction), stale, par }.
 */
export function etatMention(ctx, e) {
  if (!e?.trad || !valide(e.trad.lang)) return null;
  return { lu: litTrad(ctx, e) ? 'trad' : 'orig', de: langueOriginale(e) || autre(e.trad.lang), vers: e.trad.lang, stale: !!e.trad.stale, par: e.trad.byName || '' };
}

/**
 * Mention discrète d'une page traduite : « Traduit de l'anglais · Voir l'original » (et l'inverse), avec « à revoir »
 * quand l'original a changé depuis la traduction. action : l'action du bouton (data-a), qui appelle basculer().
 */
export function mentionHtml(ctx, e, { action = 'wk-trad-voir' } = {}) {
  const m = etatMention(ctx, e);
  if (!m) return '';
  const { th, icon } = ctx;
  const texte = m.lu === 'trad' ? th('cb.from.' + m.de) : `${th('cb.orig.' + m.de)} · ${th('cb.dispo.' + m.vers)}`;
  const bouton = `<button type="button" class="btn ghost sm" data-a="${action}" data-id="${ctx.esc(e.id)}" aria-pressed="${m.lu === 'orig'}">${th(m.lu === 'trad' ? 'cb.seeOrig' : 'cb.seeTrad')}</button>`;
  const stale = m.stale && m.lu === 'trad' ? `<span class="cb-stale small">${icon('question')} ${th('cb.stale')}</span>` : '';
  return `<p class="cb-mention small muted" data-key="cb-mention" role="note">${icon('globe')}<span>${texte}</span>${bouton}${stale}</p>`;
}
