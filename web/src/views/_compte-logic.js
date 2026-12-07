/* Compte et administration (2.8, A9 + A10 + A12) — textes calculés sans navigateur (testés dans test/web/compte.test.js) :
   mois lisibles, chiffres et durées de conservation de « Tes données ». L'interface est dans _compte.js. */
import { t, getLang as lang } from '../core/i18n.js';
import { sizeText } from '../../../shared/campagnes.js';

export const LOCALE = () => (lang() === 'en' ? 'en-GB' : 'fr-FR');

/** « 2026-11 » → « nov. 2026 » ; narrow : « N » (barres du tableau de bord). */
export function monthLabel(m, style = 'short') {
  const [y, mo] = String(m || '').split('-').map(Number);
  if (!y || !mo) return String(m || '');
  const opts = style === 'narrow' ? { month: 'narrow', timeZone: 'UTC' } : style === 'long' ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'short', year: 'numeric', timeZone: 'UTC' };
  return new Intl.DateTimeFormat(LOCALE(), opts).format(new Date(Date.UTC(y, mo - 1, 15)));
}
/** Chiffres d'une catégorie de « Tes données » (texte brut, à échapper). */
export function countText(id, d) {
  const c = d?.counts || {};
  const a = d?.account || {};
  switch (id) {
    case 'account': return `@${a.username || ''} · ${a.email || t('cpt.data.noEmail')}`;
    case 'security': return [c.totp ? t('cpt.data.totp') : '', c.passkeys ? t('cpt.n.passkeys', { n: c.passkeys }) : ''].filter(Boolean).join(' · ') || t('cpt.data.noMfa');
    case 'devices': return t('cpt.n.sessions', { n: c.sessions || 0 });
    case 'connector': return t('cpt.n.apps', { n: c.connectorApps || 0 });
    case 'notifications': return t('cpt.n.notifications', { n: c.notifications || 0 });
    case 'memberships': return t('cpt.n.campaigns', { n: c.campaigns || 0 });
    case 'characters': return t('cpt.n.characters', { n: c.characters || 0 });
    case 'notes': return `${t('cpt.n.privateF', { n: c.entries?.private || 0 })}, ${t('cpt.n.sharedF', { n: c.entries?.shared || 0 })}`;
    case 'comments': return t('cpt.n.comments', { n: c.comments || 0 });
    case 'rolls': return `${t('cpt.n.private', { n: c.rolls?.private || 0 })}, ${t('cpt.n.shown', { n: c.rolls?.shared || 0 })}`;
    case 'files': return `${t('cpt.n.private', { n: c.files?.private || 0 })}, ${t('cpt.n.shared', { n: c.files?.shared || 0 })} · ${sizeText(c.files?.bytes || 0, lang())}`;
    case 'ai': return `${t('cpt.n.aiOwn', { n: c.aiCalls?.own || 0 })}, ${t('cpt.n.aiShared', { n: c.aiCalls?.shared || 0 })}${c.ownKey ? ` · ${t('cpt.data.ownKey')}` : ''}`;
    case 'journal': return t('cpt.n.lines', { n: c.journal || 0 });
    default: return '';
  }
}
/** Durée de conservation d'une catégorie (texte brut). */
export function keepText(id, d) {
  const r = d?.retention || {};
  if (id === 'devices') return t('cpt.cat.devices.keep', { n: r.sessionDays || 60 });
  if (id === 'ai') return t('cpt.cat.ai.keep', { n: r.aiMonths || 13 });
  return t(`cpt.cat.${id}.keep`);
}
