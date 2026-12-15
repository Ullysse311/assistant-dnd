/* Deux questions sur l'appli après une session (4.3, rail, boucle de retours ; serveur : services/retours.js).
   Carte de l'accueil, à côté du bilan anonyme de la sécurité : « Qu'est-ce qui t'a servi ce soir ? », « Qu'est-ce qui
   t'a gêné ? ». Proposée trois jours à qui était présent (MJ compris), une réponse par session. Signée, lue par
   l'administrateur du Grimoire seul (Réglages → Administration → Retours de la table) ; rien n'est montré à la table.
   « Plus tard » la range sur cet appareil jusqu'à la session suivante. Rien pour un invité. Fichier « _ » : pas une vue. */
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/dom.js';
import { esc, ls } from '../core/util.js';

export const retoursKey = (cid) => `/api/campaigns/${cid}/app-feedback`;
const LATER_KEY = 'gdg.retours.later';
const MAX = 1000;

/** Carte « Et l'appli, pendant … ? » (vide s'il n'y a rien à demander). */
export function retoursSoirHtml(ctx) {
  if (!ctx.cid || ctx.role === 'guest' || ctx.campaign?.archivedAt) return '';
  const ask = ctx.use(retoursKey(ctx.cid))?.data?.ask;
  if (!ask || ls.get(LATER_KEY, null) === ask.sessionId) return '';
  return `<section class="card sv-card rt-ask" data-key="rt-ask" aria-labelledby="rt-ask-h"><div class="card-h"><h2 id="rt-ask-h">${icon('chat')}<span>${th('retours.ask.title', { title: ask.title })}</span></h2></div>
    <label class="field"><span>${th('retours.ask.helped')}</span><textarea id="rt-helped" rows="2" maxlength="${MAX}" data-keep="1"></textarea></label>
    <label class="field"><span>${th('retours.ask.bothered')}</span><textarea id="rt-bothered" rows="2" maxlength="${MAX}" data-keep="1"></textarea></label>
    <p class="small muted">${icon('lock')} ${th('retours.ask.hint')}</p>
    <div class="row"><button type="button" class="btn primary" data-a="rt-send" data-session="${esc(ask.sessionId)}">${icon('send')}<span>${th('retours.ask.send')}</span></button>
      <button type="button" class="btn ghost" data-a="rt-later" data-session="${esc(ask.sessionId)}">${th('retours.ask.later')}</button></div></section>`;
}

registerGlobalActions({
  'rt-send': async (el, ctx) => {
    const helped = String(document.getElementById('rt-helped')?.value || '').trim();
    const bothered = String(document.getElementById('rt-bothered')?.value || '').trim();
    if (!helped && !bothered) { document.getElementById('rt-helped')?.focus(); return; }
    el.disabled = true;
    try {
      await api.post(retoursKey(ctx.cid), { sessionId: el.dataset.session, helped, bothered }, { queue: false });
      store.invalidate(retoursKey(ctx.cid), { exact: true });
      toast(t('retours.ask.thanks'), { type: 'ok' });
    } catch (e) {
      // déjà répondu (autre appareil) : la carte s'en va
      if (e.status === 409) { store.invalidate(retoursKey(ctx.cid), { exact: true }); toast(e.message, { type: 'ok' }); } else throw e;
    } finally { el.disabled = false; }
  },
  'rt-later': (el, ctx) => { ls.set(LATER_KEY, el.dataset.session); ctx.render(); },
});

// une session qui se termine ouvre les deux questions
api.events.on((evt) => {
  if (evt?.cid && evt.kind === 'entry' && evt.type === 'session') store.invalidate(retoursKey(evt.cid), { exact: true });
});
