/* Réglages → Notifications : un canal par type de notification (3.2, lot 10, UX8 ; logique : shared/notifs.js).
   Dans l'appli (cloche, temps réel, et push sur les appareils où il est activé), par courriel (cloche sans push, et au
   plus un courriel par heure avec celles qui restent non lues ; demande une adresse vérifiée), ou coupé. Le serveur
   nettoie le réglage (services/users.js cleanPrefs) et l'applique à chaque notification (services/notifications.js). */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { NOTIF_TOPICS, channelOf } from '../../../shared/notifs.js';
import { MAIL, mailOn } from './_courriels.js';

const sub = (title, body, key) => `<div class="sec" data-key="${key}"><h3>${title}</h3>${body}</div>`;

/** Bloc « Par type de notification » (Réglages → Notifications). */
export function notifTopicsBlock(ctx) {
  const prefs = ctx.prefs || {};
  const mailFeature = mailOn(ctx);
  const verified = mailFeature ? !!ctx.use(MAIL).data?.verified : false;
  const rows = NOTIF_TOPICS.map((tp) => {
    const label = t('nc.topic.' + tp.id);
    const desc = th('nc.topic.' + tp.id + '.d');
    if (tp.locked) {
      return `<div class="nct-row" data-key="nct-${tp.id}"><div class="nct-l"><b>${esc(label)}</b><small>${desc}</small></div><span class="pill line">${icon('lock')}<span>${th('nc.set.locked')}</span></span></div>`;
    }
    // canal en vigueur pour ce sujet (le premier genre du sujet le dit : un sujet n'a qu'un réglage)
    const cur = channelOf(prefs, tp.kinds.find((k) => k !== 'safety_x') || tp.kinds[0]);
    // sans courriels sur ce serveur (SMTP non réglé), le choix « par courriel » n'est pas proposé
    const opts = [['app', 'nc.ch.app'], ...(tp.noMail || (!mailFeature && cur !== 'mail') ? [] : [['mail', 'nc.ch.mail']]), ['off', 'nc.ch.off']];
    const seg = `<span class="seg nct-seg" role="radiogroup" aria-label="${esc(label)}">${opts.map(([v, l]) => {
      const dis = v === 'mail' && !verified && cur !== 'mail';
      return `<label${dis ? ' class="dis"' : ''}><input type="radio" name="nct-${tp.id}" value="${v}" data-a="nc-topic" data-topic="${tp.id}"${v === cur ? ' checked' : ''}${dis ? ' disabled' : ''}><span>${th(l)}</span></label>`;
    }).join('')}</span>`;
    const notes = [tp.noMail ? th('nc.set.noMail') : '', tp.id === 'table' ? th('nc.set.safety') : ''].filter(Boolean).join(' ');
    return `<div class="nct-row" data-key="nct-${tp.id}"><div class="nct-l"><b>${esc(label)}</b><small>${desc}${notes ? ` ${notes}` : ''}</small></div>${seg}</div>`;
  }).join('');
  const need = mailFeature && !verified ? `<p class="hint" data-key="nct-need">${icon('lock')} ${th('nc.set.needMail')}</p>` : '';
  return sub(`${icon('bell')} ${th('nc.set.title')}`, `<p class="hint">${th(mailFeature ? 'nc.set.hint' : 'nc.set.hintNoMail')}</p>${need}<div class="nct-list" data-key="nct-list">${rows}</div>`, 'n-topics');
}

registerGlobalActions({
  'nc-topic': (el) => {
    const id = el.dataset.topic;
    if (!id || !el.checked) return;
    const cur = { ...(userPrefs().notifTopics || {}) };
    if (el.value === 'app') delete cur[id]; else cur[id] = el.value;
    setUserPrefs({ notifTopics: cur });
  },
});
