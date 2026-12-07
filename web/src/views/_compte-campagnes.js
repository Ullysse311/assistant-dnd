/* Compte et administration (2.8, A9 + A12) — compléments de « Campagnes du serveur » (Réglages → Administration) :
   dernière soirée, dernière activité, « En sommeil », IA du mois, plafond de coût dans le formulaire des quotas.
   Petit fichier à part : _campagnes.js est chargé avec l'écran des campagnes (socle), le reste du compte à la demande. */
import { t, th, fmtDate, getLang as lang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { usdText, centsText, parseUsd } from '../../../shared/aicost.js';

const usd = (x) => usdText(x, lang());
const cents = (x) => centsText(x, lang());
/** Montant en centièmes → texte d'un champ (« 2,50 » / « 2.50 »), vide sans valeur. */
export const centsField = (c) => (c == null ? '' : (lang() === 'en' ? (c / 100).toFixed(2) : (c / 100).toFixed(2).replace('.', ',')));

/** Ligne du résumé d'une campagne : dernière soirée, dernière activité. */
export function campaignFactsLine(c) {
  const sess = c.lastSessionDay ? t('cpt.camp.lastSession', { date: fmtDate(`${c.lastSessionDay}T12:00:00Z`, 'medium') }) : t('cpt.camp.noSession');
  const act = c.lastActivityAt ? t('cpt.camp.lastActivity', { when: fmtDate(c.lastActivityAt, 'medium') }) : '';
  return esc([sess, act].filter(Boolean).join(' · '));
}
/** Pastille « En sommeil » (campagne active sans soirée ni activité depuis 90 jours). */
export const asleepPill = (c) => (c.asleep && !c.archivedAt ? ` <span class="pill warn" data-key="asleep">${th('cpt.camp.asleep')}</span>` : '');
/** IA du mois d'une campagne (clés partagées, coût estimé, plafond). */
export function campaignAiLine(c) {
  if (!c.ai) return '';
  const cap = c.ai.costCap != null ? ` · ${t('cpt.camp.aiCap', { cost: cents(c.ai.costCap) })}` : '';
  return `<p class="small" data-key="cc-ai-${esc(c.id)}">${icon('sparkle')} ${esc(t('cpt.camp.ai', { calls: t('cpt.n.calls', { n: c.ai.calls || 0 }), cost: usd(c.ai.usd || 0) }) + cap)}</p>`;
}
/** Champ du plafond de coût dans le formulaire des quotas d'une campagne (cv-adm-quota). */
export const quotaCostField = (usage) => ({ id: 'aiCostCents', label: t('cpt.camp.quotaCost'), value: centsField(usage?.ai?.costCents ?? null), maxlength: 12, hint: t('cpt.camp.quotaCostHint') });
/** Valeur du champ ci-dessus → centièmes (null : vide ; NaN : invalide). */
export const quotaCostValue = (v) => parseUsd(v);
