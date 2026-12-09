/* Réglages → Administration → Mise à jour (3.2, AD2 réduit, décision 6 du plan : aucun agent sur l'hôte). L'appli ne
   lance rien sur le serveur : elle montre les archives de version DÉPOSÉES (node scripts/serveur.mjs deposer, rangées
   dans DATA_DIR/maj/) avec leurs notes de version, la commande EXACTE à copier, où en est une mise à jour en cours
   (repère écrit par deploy/update.sh) et la commande de retour pendant la fenêtre de retour. Données échappées (esc). */
import { registerGlobalActions } from '../core/actions.js';
import { th, fmtDate, fmtRel, getLang as lang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { store } from '../core/store.js';
import { skel, loadError, copyBtn } from './_outils.js';
import { bytesText } from './_q2-logic.js';

export const MAJ = '/api/admin/maj';

/** Étapes montrées (dans l'ordre) ; « redemarrage » (sans bascule) prend la place de « bascule ». */
const ETAPES = ['sauvegarde', 'construction', 'bascule', 'fenetre', 'termine'];
const rang = (phase) => ({ debut: 0, sauvegarde: 1, construction: 2, bascule: 3, redemarrage: 3, fenetre: 4, termine: 5 })[phase] ?? -1;

const boite = (cmd, key) => `<div class="ou-copybox" data-key="${esc(key)}"><code class="grow">${esc(cmd)}</code>${copyBtn(cmd)}</div>`;

/** Où en est la mise à jour (repère de deploy/update.sh) : étapes, fenêtre de retour, échec. */
function etatHtml(e, c) {
  if (!e) return '';
  const vers = e.versionNouvelle ? th('maj.vers', { avant: e.versionAvant || '?', apres: e.versionNouvelle }) : '';
  const quand = `${esc(fmtDate(e.date, 'datetime'))} · ${esc(fmtRel(e.date))}`;
  if (e.phase === 'echec') {
    return `<div class="banner bad maj-etat" role="alert" data-key="maj-echec">${icon('shield')}<div class="grow"><b>${th('maj.echec')}</b> ${vers}<br><span class="small">${quand}</span>
      <p class="small">${th('maj.echecText')}</p>${c.restaurer ? boite(c.restaurer, 'maj-cmd-restaurer') : ''}</div></div>`;
  }
  if (e.phase === 'retour') return `<p class="banner warn maj-etat" data-key="maj-retour">${icon('undo')}<span class="grow">${th('maj.retourFait')} ${vers} <span class="small">${quand}</span></span></p>`;
  if (!e.enCours && !e.fenetre) {
    return e.phase === 'termine' ? `<p class="small muted maj-etat" data-key="maj-fini">${icon('check')} ${th('maj.fini', { date: fmtDate(e.date, 'datetime') })} ${vers}</p>` : '';
  }
  const r = rang(e.phase);
  const etapes = ETAPES.map((s, i) => {
    const n = i + 1;
    const cls = n < r || (n === r && s === 'termine') ? 'fait' : n === r ? 'encours' : 'avenir';
    const lib = s === 'bascule' && e.phase === 'redemarrage' ? 'redemarrage' : s;
    return `<li class="${cls}"${cls === 'encours' ? ' aria-current="step"' : ''}>${cls === 'fait' ? icon('check') : ''}<span>${th(`maj.etape.${lib}`)}</span></li>`;
  }).join('');
  const fenetre = e.fenetre
    ? `<div class="banner warn" data-key="maj-fenetre">${icon('undo')}<div class="grow"><b>${th('maj.fenetre', { heure: e.fin ? fmtDate(e.fin, 'time') : '?' })}</b>
        <p class="small">${th('maj.fenetreText')}</p>${boite(c.retour, 'maj-cmd-retour')}<p class="small muted">${th('maj.fenetrePc')} <code>${esc(c.retourPc)}</code></p>
        <p class="small muted">${th('maj.terminer')} <code>${esc(c.terminer)}</code></p></div></div>`
    : '';
  return `<div class="maj-etat" data-key="maj-encours" role="status" aria-live="polite"><p><b>${th('maj.enCours')}</b> ${vers} <span class="small muted">${quand}</span></p>
    <ol class="maj-etapes">${etapes}</ol>${fenetre}<p class="small muted">${th('maj.suivi')} <code>${esc(c.etat)}</code></p></div>`;
}

function archiveHtml(a, i) {
  const pill = a.error ? `<span class="pill bad">${th('maj.illisible')}</span>`
    : a.sens > 0 ? `<span class="pill ok">${th('maj.plusRecente')}</span>`
      : a.sens === 0 ? `<span class="pill">${th('maj.dejaEnService')}</span>`
        : a.sens < 0 ? `<span class="pill warn">${th('maj.plusAncienne')}</span>` : '';
  const titre = a.version ? th('maj.version', { v: a.version }) : esc(a.name);
  const notes = a.notes
    ? `<details class="maj-notes"${i === 0 ? ' open' : ''}><summary>${th('maj.notes')}</summary><div class="maj-notes-texte">${esc(a.notes)}</div></details>`
    : `<p class="small muted">${th(a.error ? 'maj.erreur' : 'maj.sansNotes', { err: a.error || '' })}</p>`;
  return `<li data-key="maj-${esc(a.name)}"><div class="grow">
      <p class="t">${titre} ${pill}</p>
      <p class="s"><code>${esc(a.name)}</code> · ${esc(bytesText(a.bytes, lang()))} · ${th('maj.deposee', { when: fmtRel(a.date) })}</p>
      ${notes}
      ${a.error ? '' : `<p class="small">${th(a.sens < 0 ? 'maj.commandeAncienne' : 'maj.commande')}</p>${boite(a.commande, `maj-cmd-${a.name}`)}
      <p class="small muted">${th('maj.commandePc')} <code>${esc(a.commandePc)}</code></p>`}
    </div></li>`;
}

export function majPanel(ctx) {
  const q = ctx.use(MAJ, { ttl: 15000 });
  if (q.loading) return skel(2);
  if (q.error) return loadError(q.error, MAJ);
  const d = q.data || {};
  const c = d.commandes || {};
  const e = d.etat;
  // pendant une mise à jour : la page se relit toute seule toutes les 5 s (le serveur peut redémarrer entre-temps)
  if (e && (e.enCours || e.fenetre) && !ctx.ui.majSuivi) {
    ctx.ui.majSuivi = setTimeout(() => { ctx.ui.majSuivi = null; store.invalidate(MAJ, { exact: true }); ctx.render(); }, 5000);
  }
  const archives = d.archives || [];
  const liste = archives.length
    ? `<ul class="list maj-archives">${archives.map(archiveHtml).join('')}</ul>`
    : `<p class="muted" data-key="maj-aucune">${th('maj.aucune')}</p>`;
  return `<p class="hint">${th('maj.hint')}</p>
    <p data-key="maj-service">${icon('clock')} ${th('maj.enService', { v: d.enService || '?' })}</p>
    ${etatHtml(e, c)}
    ${liste}
    <details class="maj-deposer" data-key="maj-deposer"${archives.length ? '' : ' open'}><summary>${th('maj.deposerTitre')}</summary>
      <p class="small">${th('maj.deposerText', { dossier: d.depot || '' })}</p>${boite(c.deposer || '', 'maj-cmd-deposer')}</details>
    <div class="row"><button type="button" class="btn sm ghost" data-a="adm-maj-relire">${icon('refresh')}<span>${th('maj.relire')}</span></button></div>
    <p class="small muted">${icon('lock')} ${th('maj.rien')}</p>`;
}

registerGlobalActions({
  'adm-maj-relire': (el, ctx) => { store.invalidate(MAJ, { exact: true }); ctx.render(); },
});
