/* Module « Lexique » (équipe Outils, R13) : une phrase de table en anglais au hasard, avec sa traduction en français,
   à écouter (synthèse vocale) ou copier. Les phrases viennent du socle commun et de la fiche du personnage actif
   (shared/phrases.js : attaques, DD, ressources, aptitudes, chiffres à jour). */
import { skel, enPhrase } from '../views/_outils.js';
import { usePhrases, sayButtons } from '../views/_dire.js';
import { localize } from '../../../shared/phrases.js';

/** Phrases proposées : celles de mon personnage actif d'abord, puis le socle commun. */
function pool(ctx) {
  const c = ctx.character?.sheet && ctx.character.access === 'owner' ? ctx.character : null;
  const { common, mine } = usePhrases(ctx, c);
  return [...mine.filter((p) => !p.id.startsWith('s-save-') && !p.id.startsWith('s-skill-')), ...common];
}

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'lexique', title: 'outils.w.lex.title', desc: 'outils.w.lex.desc', icon: 'chat', sizes: ['s', 'm'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const list = pool(ctx);
    if (!list.length) return skel(2);
    const key = `ouLex:${ctx.wid}`;
    if (ctx.ui[key] == null || ctx.ui[key] >= list.length) ctx.ui[key] = Math.floor(Math.random() * list.length);
    const p = list[ctx.ui[key]];
    const l = localize(p, ctx.lang);
    const en = ctx.lang === 'en';
    return `<figure class="ou-wlex" data-key="ph-${esc(p.id)}">${ctx.size === 's' ? '' : `<figcaption class="small muted">${esc(l.sit)}</figcaption>`}
        <blockquote lang="en">${esc(enPhrase(l.say))}</blockquote>${en || !l.tr ? '' : `<p class="small muted" lang="fr">${esc(l.tr)}</p>`}</figure>
      <div class="row">${sayButtons(ctx, l.say)}
      <button type="button" class="btn sm ghost" data-a="ou-wlex-next" data-n="${list.length}">${icon('refresh')}<span>${th('outils.w.lex.next')}</span></button></div>`;
  },
  actions: {
    'ou-wlex-next': (el, ctx) => {
      const key = `ouLex:${ctx.wid}`;
      const n = Number(el.dataset.n) || 1;
      let i = Math.floor(Math.random() * n);
      if (n > 1 && i === ctx.ui[key]) i = (i + 1) % n;
      ctx.ui[key] = i;
      ctx.render();
    },
  },
};
