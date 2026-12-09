/* Annonces vers Discord (3.2, lot 10, BK9) : bouton « Annoncer sur Discord » d'une soirée planifiée ou d'un résumé
   publié, et feuille de confirmation qui montre le texte EXACT qui partira (composé par le serveur), son nombre de
   caractères, la variante d'un résumé bilingue et un avertissement si la soirée a déjà été annoncée. Rien ne part sans
   le bouton « Envoyer » de cette feuille ; le serveur recompose le texte à l'envoi et refuse s'il a changé.
   Fichier « _ » : non enregistré comme vue ; actions globales dc-* (marchent partout). */
import { esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { toast, sheet } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { app } from '../core/app.js';

/** État Discord de la campagne : { configured, off? } (jamais l'adresse du webhook). */
export function useDiscord(ctx) {
  const q = ctx.use(ctx.path('/discord'), { ttl: 10 * 60 * 1000 });
  return { configured: !!q.data?.configured, loading: q.loading };
}

/** Qui peut annoncer cette soirée : le MJ ou son auteur, soirée publiée au groupe, dans le bon état. */
export function discordEvent(ctx, e) {
  if (!e || e.type !== 'session' || e.visibility !== 'group' || !ctx.role || ctx.role === 'guest') return null;
  if (ctx.role !== 'gm' && e.ownerId !== ctx.me?.id) return null;
  const st = e.data?.status;
  if (st === 'planned') return 'session_planned';
  if (st === 'ended' && String(e.body || '').trim()) return 'recap_published';
  return null;
}

/** Bouton « Annoncer sur Discord » (vide si Discord n'est pas réglé, ou si l'acteur ne peut pas annoncer). */
export function discordButton(ctx, e, { cls = 'btn' } = {}) {
  const ev = discordEvent(ctx, e);
  if (!ev) return '';
  const d = useDiscord(ctx);
  if (!d.configured) return '';
  return `<button type="button" class="${cls}" data-a="dc-open" data-id="${esc(e.id)}" data-event="${ev}">${icon('send')}<span>${th(ev === 'session_planned' ? 'dc.announce' : 'dc.announceRecap')}</span></button>`;
}

const previewUrl = (ctx, ev, id, variant, lang) => ctx.path(`/discord/preview?event=${encodeURIComponent(ev)}&id=${encodeURIComponent(id)}&variant=${encodeURIComponent(variant)}${lang ? `&lang=${lang}` : ''}`);

/**
 * Feuille de confirmation : charge l'aperçu du serveur, montre le texte exact, envoie seulement sur « Envoyer ».
 * Renvoie une promesse : true si l'annonce est partie.
 */
export async function confirmDiscord(ctx, { event, id }) {
  let p;
  try { p = await api.get(previewUrl(ctx, event, id, 'all')); } catch (e) { toast(e.message, { type: 'error' }); return false; }
  return new Promise((resolve) => {
    let sent = false;
    const body = () => `<p>${th(event === 'session_planned' ? 'dc.intro.planned' : 'dc.intro.recap')}</p>
      ${p.variants.length > 1 ? `<span class="seg sm" role="radiogroup" aria-label="${th('dc.which')}">${p.variants.map((v) => `<label><input type="radio" name="dc-v" value="${esc(v)}"${v === p.variant ? ' checked' : ''}><span>${th('dc.variant.' + v)}</span></label>`).join('')}</span>` : ''}
      <pre class="so-pre dc-pre" data-discord-text tabindex="0" aria-label="${th('dc.exact')}">${esc(p.text)}</pre>
      <p class="hint" data-discord-count>${th(p.clipped ? 'dc.countClipped' : 'dc.count', { n: p.chars, max: p.max })}</p>
      <p class="hint">${th('dc.hint')}</p>
      ${p.postedAt ? `<p class="banner warn" role="note">${th('dc.already', { when: ctx.fmtDate(p.postedAt, 'datetime') })}</p>` : ''}
      ${p.configured ? '' : `<p class="banner warn" role="note">${th('dc.unconfigured')}</p>`}`;
    const s = sheet({
      title: `${icon('send')} ${th('dc.title')}`,
      body: body(),
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-discord-send${p.configured ? '' : ' disabled'}>${icon('send')}<span>${th('dc.send')}</span></button>`,
      onClose: () => resolve(sent),
    });
    s.el.addEventListener('change', async (ev) => {
      if (ev.target.name !== 'dc-v') return;
      try { p = await api.get(previewUrl(ctx, event, id, ev.target.value, p.lang)); s.setBody(body()); } catch (e) { toast(e.message, { type: 'error' }); }
    });
    const btn = s.el.querySelector('[data-discord-send]');
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api.post(ctx.path('/discord'), { event, id, variant: p.variant, lang: p.lang, text: p.text, confirm: true }, { queue: false });
        sent = true;
        toast(t('dc.sent'), { type: 'ok' });
        s.close(true);
      } catch (e) {
        btn.disabled = false;
        if (e.code === 'discord_changed' && typeof e.current === 'string') {
          // la soirée a changé depuis l'aperçu : montrer le nouveau texte, à confirmer de nouveau
          p = { ...p, text: e.current, chars: e.current.length };
          s.setBody(body());
          toast(t('dc.changed'), { type: 'warn' });
          return;
        }
        toast(e.code === 'discord_unconfigured' ? t('dc.unconfigured') : e.message, { type: 'error' });
      }
    };
  });
}

registerGlobalActions({
  'dc-open': (el, ctx) => confirmDiscord(ctx, { event: el.dataset.event, id: el.dataset.id }).then((ok) => { if (ok) app.render(); }),
});
