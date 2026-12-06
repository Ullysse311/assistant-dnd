/* 2.4 (lot 4, M6) : salle montrée sur l'écran de table par le MJ (services/dungeon.js, tvExtra : le serveur ne l'envoie
   que si la salle est au moins en partie révélée et que la carte est à l'écran). La carte se cadre sur la salle (une
   case de marge) et son texte à lire s'affiche en grand à côté, si le MJ l'a choisi. */

/** Cadre de la salle montrée (unités de carte, une case de marge) : { x0, y0, x1, y1 }, ou null. */
export function focusFrame(m, bv) {
  const f = bv?.focus;
  if (!m || !f || ![f.x, f.y, f.w, f.h].every(Number.isFinite)) return null;
  const pad = m.cell;
  return { x0: f.x - pad, y0: f.y - pad, x1: f.x + f.w + pad, y1: f.y + f.h + pad };
}
/** Panneau « À lire » : nom de la salle et texte (Markdown échappé), ou ''. */
export function readHtml(ctx, bv) {
  const r = bv?.read;
  if (!r || (!r.text && !r.title)) return '';
  const { esc, th, icon } = ctx;
  const text = String(r.text || '');
  return `<section class="tv-panel tv-read${text.length > 520 ? ' tv-read-long' : ''}" aria-labelledby="tv-read-h" data-key="tv-read"><h2 id="tv-read-h">${icon('scroll')}${th('dj.tv.read')}</h2>${r.title ? `<h3 class="tv-revt">${esc(r.title)}</h3>` : ''}${text ? `<div class="prose tv-readtext">${ctx.md(text)}</div>` : ''}</section>`;
}
