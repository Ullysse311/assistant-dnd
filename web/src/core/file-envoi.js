/* File d'envoi visible (3.2, lot 10, UX10 « hors ligne de table ») : chargée à la demande par l'indicateur de synchro
   (action sync-info de core/actions.js). Montre :
   - l'état (hors ligne, envoi en cours…) et, si l'écran est lu sur la copie hors ligne, la date de cette copie ;
   - les modifications refusées parce que l'entrée a changé entre-temps (conflits) : les deux versions côte à côte, et
     le choix « Garder la mienne » (elle repart sur la version actuelle) ou « Prendre la leur » (la mienne est abandonnée) ;
   - chaque saisie en attente, dans l'ordre d'envoi : ce que c'est, son titre, l'heure ; « Retirer » (sauf pendant son
     envoi), annulable par la pile commune (UX6).
   Tout texte venu des membres (titres, corps) est échappé (esc) ; rien n'est interprété. */
import { esc } from './util.js';
import { t, th, has, fmtRel, fmtDate } from './i18n.js';
import { sheet, toast } from './dom.js';
import { icon } from './icons.js';
import { api } from './api.js';
import { decrire } from './file-logique.js';
import { pushUndo } from './undo.js';
import { renderSync } from './shell.js';
import { store } from './store.js';

/** Ce que l'écran montre de la ressource d'une opération retirée (relu : copie hors ligne ou serveur). */
function relireRessource(op) {
  const m = /^(\/api\/campaigns\/[^/]+\/[^/?]+)(\/[^/?]+)?/.exec(op.url || '');
  if (!m) return;
  store.invalidate(m[1], { exact: true });
  if (m[2]) store.invalidate(m[1] + m[2], { exact: true });
}

const EXTRAIT = 1200;
const extrait = (s) => { const x = String(s ?? ''); return x.length > EXTRAIT ? x.slice(0, EXTRAIT) + '…' : x; };
const genre = (label) => (label && has('sync.kind.' + label) ? t('sync.kind.' + label) : t('nc.q.kind'));

function versionHtml(cls, titre, v, sous) {
  return `<div class="fe-v ${cls}"><h4>${esc(titre)}</h4>${sous ? `<p class="s">${esc(sous)}</p>` : ''}
    <p class="t">${esc(v.title || '')}</p><div class="fe-txt">${esc(extrait(v.body)) || `<span class="s">${th('nc.q.empty')}</span>`}</div></div>`;
}

function conflitHtml(c) {
  const quand = c.theirs.updatedAt ? fmtRel(c.theirs.updatedAt) : '';
  return `<li class="fe-c" data-key="conflit-${esc(c.id)}">
    <p class="fe-ct"><b>${esc(c.title || c.mine.title || genre(c.label))}</b><br><span class="s">${th('nc.q.conflictWhy')}</span></p>
    <div class="fe-vs">${versionHtml('mine', t('nc.q.mine'), c.mine, t('nc.q.mineSub'))}${versionHtml('theirs', t('nc.q.theirs'), c.theirs, quand ? t('nc.q.theirsSub', { when: quand }) : '')}</div>
    <div class="row fe-choix"><button type="button" class="btn primary" data-fe="mine" data-id="${esc(c.id)}">${th('nc.q.keepMine')}</button>
    <button type="button" class="btn" data-fe="theirs" data-id="${esc(c.id)}">${th('nc.q.takeTheirs')}</button></div></li>`;
}

function opHtml(op, n) {
  const d = decrire(op);
  const envoi = api.queue.sending(op.id);
  return `<li data-key="op-${esc(op.id)}"><span class="fe-n" aria-hidden="true">${n}</span>
    <span class="fe-op"><span class="t">${esc(genre(d.kind))}${d.title ? ` · ${esc(d.title)}` : ''}</span>
    <br><span class="s">${d.at ? esc(fmtRel(d.at)) + ' · ' : ''}${esc(d.method)} ${esc(d.path)}</span></span>
    ${envoi ? `<span class="badge">${th('nc.q.sending')}</span>` : `<button type="button" class="btn ghost sm" data-fe="remove" data-id="${esc(op.id)}" aria-label="${esc(t('nc.q.removeAria', { what: d.title || genre(d.kind) }))}">${th('nc.q.remove')}</button>`}</li>`;
}

/** Corps de la feuille (relu à chaque changement de la file). */
export function fileHtml() {
  const s = api.sync.get();
  const q = api.queue.list();
  const cs = api.queue.conflicts();
  return `<p data-key="fe-etat">${th('sync.' + s.state, { n: s.pending })}</p>
    ${s.copyAt ? `<p class="notice fe-copie" data-key="fe-copie">${icon('clock')} ${th('nc.q.copy', { when: fmtDate(s.copyAt, 'datetime') })}</p>` : ''}
    ${cs.length ? `<h3>${th('nc.q.conflicts', { n: cs.length })}</h3><ul class="fe-cs">${cs.map(conflitHtml).join('')}</ul>` : ''}
    ${q.length ? `<h3>${th('nc.q.waiting', { n: q.length })}</h3><ol class="list fe-q">${q.map((op, i) => opHtml(op, i + 1)).join('')}</ol>` : `<p class="s" data-key="fe-vide">${th('nc.q.none')}</p>`}
    <p class="hint">${th('sync.help')}</p>`;
}

/** Ouvre la file d'envoi visible. */
export function ouvrirFile() {
  let off = null;
  const s = sheet({
    title: `${icon('refresh')} ${esc(t('sync.title'))}`, body: fileHtml(), cls: 'fe-sheet',
    foot: `<button type="button" class="btn ghost" data-close>${esc(t('ui.close'))}</button><button type="button" class="btn primary" data-sync-now>${esc(t('sync.retry'))}</button>`,
    onClose: () => { if (off) off(); },
  });
  const relire = () => { s.setBody(fileHtml()); renderSync(); };
  off = api.sync.on(relire);
  s.el.querySelector('[data-sync-now]').onclick = async () => { await api.queue.flush(); relire(); };
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-fe]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.fe === 'remove') {
      const op = api.queue.get(id);
      if (!op || !api.queue.remove(id)) { toast(t('nc.q.tooLate'), { type: 'warn' }); relire(); return; }
      const d = decrire(op);
      relireRessource(op);
      pushUndo(t('nc.q.removed', { what: d.title || genre(d.kind) }), () => api.queue.restore(op), { redo: () => { api.queue.remove(op.id); relireRessource(op); } });
      toast(t('nc.q.removed', { what: d.title || genre(d.kind) }));
      relire();
      return;
    }
    if (b.dataset.fe === 'mine' || b.dataset.fe === 'theirs') {
      b.disabled = true;
      try {
        const r = await api.queue.resolve(id, b.dataset.fe);
        if (r.conflict) toast(t('nc.q.again'), { type: 'warn' });
        else toast(t(b.dataset.fe === 'mine' ? 'nc.q.keptMine' : 'nc.q.tookTheirs'));
      } catch (err) { toast(err.message, { type: 'error' }); }
      relire();
    }
  });
  return s;
}
