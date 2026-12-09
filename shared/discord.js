/* Annonces vers Discord (3.2, lot 10, BK9) : texte exact d'une annonce, logique pure partagée par le serveur
   (services/discord.js, qui compose et envoie) et les tests. Aucun DOM, aucun accès à Node.

   Une annonce part d'un événement choisi par le MJ (ou l'auteur de la soirée) :
   - « soirée planifiée » (session_planned) : une entrée `session` au statut `planned`, publiée au groupe ;
   - « résumé publié » (recap_published) : une entrée `session` terminée, publiée au groupe, dont le corps est le résumé.
   Le texte est toujours composé par le serveur à partir de ce que tout le groupe peut lire (titre, date, heure, corps)
   et montré tel quel avant l'envoi ; le serveur le recompose à l'envoi et refuse s'il a changé entre-temps.

   Sûreté du texte :
   - aucune mention ne sonne : @everyone, @here, <@…>, <@&…>, <#…> sont neutralisés par une espace sans chasse (et
     l'envoi demande allowed_mentions: { parse: [] }) ;
   - le titre est échappé (ni gras, ni lien, ni code venus d'un titre) ;
   - les liens internes [[entry:id|libellé]] et [libellé](entry:id) deviennent leur libellé ;
   - caractères de contrôle retirés ; 2000 caractères au plus (limite de Discord), coupés proprement avec « … » et le
     lien vers la page de la soirée. */

/* global Intl */
export const DISCORD_MAX = 2000;
export const DISCORD_EVENTS = Object.freeze(['session_planned', 'recap_published']);
export const DISCORD_VARIANTS = Object.freeze(['all', 'first', 'second']);

const ZW = '\u200b';
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g;

/** Neutralise toute mention Discord (idempotent : une mention déjà neutralisée ne change plus). */
export function neutralize(s) {
  return String(s ?? '')
    .replace(/@(everyone|here)/gi, `@${ZW}$1`)
    .replace(/<(@[!&]?|#)(?=[^\u200b!&])/g, `<$1${ZW}`)
    .replace(/<\/(?!\u200b)/g, `</${ZW}`);
}

/** Échappe la mise en forme Discord d'un texte court (titre) : rien de gras, de barré, de code ni de lien n'en sort. */
export function escapeInline(s) {
  return String(s ?? '').replace(CONTROL, '').replace(/[\r\n]+/g, ' ').replace(/([\\*_~`|[\]<>])/g, '\\$1').trim();
}

/** Corps Markdown du Grimoire → Markdown Discord (liens internes réduits à leur libellé, titres profonds en gras). */
export function toDiscord(md) {
  return String(md ?? '').replace(/\r\n?/g, '\n').replace(CONTROL, '').split('\n').map((l) => {
    const x = l
      .replace(/\[\[entry:[A-Za-z0-9_-]+\|([^\]]+)\]\]/g, '$1')
      .replace(/\[\[entry:[A-Za-z0-9_-]+\]\]/g, '')
      .replace(/\[([^\]]+)\]\(entry:[A-Za-z0-9_-]+\)/g, '$1');
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(x);
    if (h) return h[1].length <= 3 ? `${h[1]} ${h[2].trim()}` : `**${h[2].trim()}**`;
    return x;
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Résumé bilingue (deux parties séparées par une ligne « --- ») : { first, second } (second vide sinon). */
export function splitBilingual(text) {
  const s = String(text ?? '');
  const m = s.split(/\n\s*-{3,}\s*\n/);
  if (m.length < 2) return { first: s.trim(), second: '' };
  return { first: m[0].trim(), second: m.slice(1).join('\n---\n').trim() };
}

/** Variantes proposées pour un résumé : 'all' toujours, 'first' et 'second' s'il est bilingue. */
export function variantsOf(body) {
  return splitBilingual(body).second ? ['all', 'first', 'second'] : ['all'];
}

/** Coupe un texte à n unités sans couper une paire de substitution (emoji). */
function cut(s, n) {
  if (s.length <= n) return s;
  let out = s.slice(0, Math.max(0, n));
  if (/[\ud800-\udbff]$/.test(out)) out = out.slice(0, -1);
  return out;
}

/** Date AAAA-MM-JJ en toutes lettres (« samedi 12 décembre 2026 », « Saturday, 12 December 2026 »). */
export function longDate(date, lang) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return '';
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

const L = {
  fr: { planned: 'Prochaine session', recap: 'Résumé de la session', on: (d) => `Le ${d}`, at: (t) => ` à ${t}`, tbd: 'Date à fixer', more: 'Suite', page: 'Sur le Grimoire' },
  en: { planned: 'Next session', recap: 'Session summary', on: (d) => `On ${d}`, at: (t) => ` at ${t}`, tbd: 'Date to be set', more: 'Read more', page: 'On the Grimoire' },
};

/**
 * Texte exact d'une annonce. src : { event, title, date?, time?, body?, url, campaign? }, lang 'fr' | 'en',
 * variant 'all' | 'first' | 'second' (résumé bilingue). Renvoie { text, clipped }.
 */
export function discordText(src, { lang = 'fr', variant = 'all' } = {}) {
  const T = L[lang === 'en' ? 'en' : 'fr'];
  const sep = lang === 'en' ? ': ' : ' : ';
  const title = escapeInline(src?.title) || '—';
  const url = String(src?.url || '');
  const camp = src?.campaign ? ` · ${escapeInline(src.campaign)}` : '';
  if (src?.event === 'session_planned') {
    const day = longDate(src.date, lang);
    const time = /^\d{2}:\d{2}$/.test(String(src.time || '')) ? src.time : '';
    const when = day ? `${T.on(day)}${time ? T.at(time) : ''}.` : `${T.tbd}.`;
    const text = neutralize(`**${T.planned}${camp}${sep}${title}**\n${when}${url ? `\n${T.page}${sep}<${url}>` : ''}`);
    return { text: cut(text, DISCORD_MAX), clipped: text.length > DISCORD_MAX };
  }
  const parts = splitBilingual(src?.body);
  const raw = variant === 'first' ? parts.first : variant === 'second' && parts.second ? parts.second : String(src?.body ?? '');
  const body = neutralize(toDiscord(raw));
  const head = neutralize(`**${T.recap}${camp}${sep}${title}**`);
  const tail = url ? `\n\n${T.page}${sep}<${url}>` : '';
  const whole = `${head}\n\n${body}${tail}`;
  if (whole.length <= DISCORD_MAX) return { text: whole, clipped: false };
  const moreTail = url ? `\n\n${T.more}${sep}<${url}>` : '';
  const room = DISCORD_MAX - head.length - 2 - moreTail.length - 1;
  // couper à la dernière fin de ligne ou espace raisonnable, sans casser une mention neutralisée
  let b = cut(body, Math.max(0, room));
  const sp = Math.max(b.lastIndexOf('\n'), b.lastIndexOf(' '));
  if (sp > room * 0.6) b = b.slice(0, sp);
  b = b.replace(/[\s\u200b]+$/, '');
  return { text: `${head}\n\n${b}…${moreTail}`, clipped: true };
}
