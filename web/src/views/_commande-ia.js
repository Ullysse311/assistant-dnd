/* R23 (2.0, chantier J) : commande inconnue dans la barre → Claude (IA dans l'appli) PROPOSE une commande.
   Branché sur la barre de commande par le point d'accroche hooks.unknownCommand de _espace.js : quand l'IA est
   disponible (clé du joueur, de la campagne ou du serveur), le toast « Je n'ai pas compris » offre « Demander à Claude ».
   La feuille montre le texte saisi, la commande proposée (vérifiée par le serveur avec la barre du moteur), une
   explication et l'aperçu calculé localement ; RIEN n'est appliqué avant « Appliquer » (qui passe par runCommand, donc
   par le même chemin qu'une commande tapée : moteur, serveur, toast « Annuler »). Importé par views/claude.js. */
import { hooks, commandPreview, runCommand, quickNote } from './_espace.js';
import { sheet as openSheet, toast } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { app } from '../core/app.js';
import { suggestionView } from './_commande-ia-logic.js';

let applying = false;

/** L'IA dans l'appli est-elle disponible pour ce joueur ? (vrai en cache, sinon relu : une clé a pu être ajoutée) */
export async function aiAvailable(ctx) {
  if (!ctx?.cid || ctx.role === 'guest') return false;
  const key = ctx.path('/ai');
  if (store.get(key)?.available === true) return true;
  try { return (await store.fetch(key, { force: true }))?.available === true; } catch (e) { return false; }
}

/** Feuille « Claude propose une commande » : texte saisi, proposition, aperçu ; Appliquer / En note / Annuler. */
export async function suggestFlow(ctx, raw, c) {
  const typed = `<p class="muted">${th('cmdia.typed', { text: raw })}</p>`;
  const s = openSheet({
    title: `${icon('spark')} ${th('cmdia.title')}`,
    body: `${typed}<p class="cmdia-wait" role="status">${th('cmdia.wait')}</p>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn" data-cmdia="note">${th('cmdia.note')}</button><button type="button" class="btn primary" data-cmdia="apply" disabled>${th('cmdia.apply')}</button>`,
  });
  let proposal = null;
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cmdia]');
    if (!b || b.disabled) return;
    if (b.dataset.cmdia === 'note') { s.close('note'); await quickNote(app.ctx(), raw, { characterId: c?.id }); return; }
    if (b.dataset.cmdia === 'apply' && proposal) {
      s.close('apply');
      applying = true;
      try { await runCommand(app.ctx(), proposal); } finally { applying = false; }
    }
  });
  let res;
  try {
    res = await api.post(ctx.path('/ai'), { mode: 'command', input: raw, characterId: c?.id || undefined, lang: ctx.lang }, { queue: false, label: 'ai' });
  } catch (e) {
    s.setBody(`${typed}<p class="bad" role="alert">${esc(e?.message || t('cmdia.error'))}</p>`);
    return;
  }
  const v = suggestionView(res, (cmd) => commandPreview(app.ctx(), cmd));
  proposal = v.command;
  if (!v.command) {
    s.setBody(`${typed}<p role="status">${esc(v.explanation || t('cmdia.none'))}</p>`);
    return;
  }
  s.setBody(`${typed}<p class="lead">${th('cmdia.proposal')}</p><p class="cmdia-cmd"><kbd lang="${esc(ctx.lang)}">${esc(v.command)}</kbd></p>`
    + `${v.explanation ? `<p>${esc(v.explanation)}</p>` : ''}${v.preview ? `<p class="${v.preview.warn ? 'warn' : 'muted'}" role="status">${esc(v.preview.text)}</p>` : ''}`
    + `<p class="hint small">${th('cmdia.confirm')}</p>`);
  const btn = s.el.querySelector('[data-cmdia="apply"]');
  if (btn) { btn.disabled = false; btn.focus(); }
}

// point d'accroche de la barre de commande : vrai si l'on a pris la main (toast avec « Demander à Claude »)
hooks.unknownCommand = async (ctx, raw, c) => {
  if (applying || !(await aiAvailable(ctx))) return false;
  toast(t('espace.cmd.unknown', { text: raw }), { type: 'warn', action: { label: t('cmdia.ask'), run: () => suggestFlow(app.ctx(), raw, c) } });
  return true;
};
