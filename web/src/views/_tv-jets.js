/* 4.3 (table-joueurs-complete) : jet annoncé sur l'écran de table d'une campagne entre joueurs.
   Le serveur (GET /api/display/:jeton → `jets`, services/rollrequests.pourEcran) ne donne que le dernier jet annoncé
   (jamais secret), son DD s'il est montré et des NOMBRES : demandés, lancés, réussites, échecs. Aucun nom, aucun total :
   « 3 sur 5 ont réussi » se lit à 3 m ; sans DD, « 3 sur 5 ont lancé ». Absent en campagne avec un MJ. */
import { termText } from '../core/i18n.js';

const nb = (v) => Math.max(0, Math.trunc(Number(v) || 0));

/** Panneau du jet annoncé ('' sans jet). */
export function jetsTvHtml(ctx, j) {
  if (!j || !j.check) return '';
  const { th, esc, icon } = ctx;
  const asked = nb(j.asked), answered = Math.min(asked, nb(j.answered));
  const withDc = j.dc != null && j.success != null;
  const ok = withDc ? Math.min(answered, nb(j.success)) : 0;
  const ko = withDc ? Math.min(answered - ok, nb(j.failure)) : 0;
  const name = j.term ? termText(j.term.en || '', j.term.fr || '') : '';
  const big = withDc ? th('tjc.tv.success', { n: ok, total: asked }) : th('tjc.tv.rolled', { n: answered, total: asked });
  const waiting = asked - answered;
  const sub = [
    withDc && ko ? th('tjc.tv.failed', { n: ko }) : '',
    !j.open ? th('tjc.tv.closed') : waiting ? th('tjc.tv.waiting', { n: waiting }) : th('tjc.tv.all'),
  ].filter(Boolean).join(' · ');
  // une pastille par personnage visé, dans l'ordre réussites, échecs, lancés sans DD, en attente (aucun nom)
  const pips = Array.from({ length: Math.min(asked, 20) }, (_, i) => {
    const k = withDc ? (i < ok ? 'ok' : i < ok + ko ? 'ko' : i < answered ? 'done' : 'wait') : i < answered ? 'done' : 'wait';
    return `<span class="tjtv-pip tjtv-${k}"></span>`;
  }).join('');
  return `<section class="tv-panel tjtv-jets${j.open ? '' : ' tjtv-closed'}" aria-labelledby="tjtv-h" data-key="tjtv-${esc(j.id)}">
    <h2 id="tjtv-h">${icon('d20')}${th('tjc.tv.title')}</h2>
    <p class="tjtv-check"><b>${esc(name)}</b>${j.dc != null ? `<span class="tjtv-dc">${th('tjc.tv.dc', { n: nb(j.dc) })}</span>` : ''}${j.mode ? `<span class="tjtv-mode">${th(j.mode === 'dis' ? 'tjc.tv.dis' : 'tjc.tv.adv')}</span>` : ''}</p>
    <p class="tjtv-big" aria-live="polite">${big}</p>
    ${asked ? `<p class="tjtv-pips" aria-hidden="true">${pips}</p>` : ''}
    <p class="tv-muted tjtv-sub">${sub}</p></section>`;
}
