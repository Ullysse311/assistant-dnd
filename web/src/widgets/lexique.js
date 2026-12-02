/* Module « Lexique » (équipe Outils) : une phrase de table au hasard, en anglais (et sa traduction en français),
   avec prononciation par la synthèse vocale du navigateur. */
import { useData, skel, speakEn, canSpeak, enPhrase } from '../views/_outils.js';

export default {
  id: 'lexique',
  title: 'outils.w.lex.title',
  desc: 'outils.w.lex.desc',
  icon: 'chat',
  sizes: ['s', 'm'],
  size: 's',
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = useData(ctx, 'lexique.json');
    if (!q.data) return q.error ? `<p class="wd-err">${th('outils.loadError')}</p>` : skel(2);
    const list = q.data.phrases || [];
    if (!list.length) return `<p class="muted">${th('outils.lex.none')}</p>`;
    const key = `ouLex:${ctx.wid}`;
    if (ctx.ui[key] == null || ctx.ui[key] >= list.length) ctx.ui[key] = Math.floor(Math.random() * list.length);
    const p = list[ctx.ui[key]];
    const en = ctx.lang === 'en';
    return `<figure class="ou-wlex" data-key="ph-${ctx.ui[key]}">${en || ctx.size === 's' ? '' : `<figcaption class="small muted">${esc(p.sit)}</figcaption>`}
        <blockquote lang="en">${esc(enPhrase(p.en))}</blockquote>${en ? '' : `<p class="small muted" lang="fr">${esc(p.fr)}</p>`}</figure>
      <div class="row">${canSpeak() ? `<button type="button" class="btn sm" data-a="ou-wlex-speak" data-text="${esc(enPhrase(p.en))}">${icon('speak')}<span>${th('outils.lex.speakShort')}</span></button>` : ''}
      <button type="button" class="btn sm ghost" data-a="ou-wlex-next">${icon('refresh')}<span>${th('outils.w.lex.next')}</span></button></div>`;
  },
  actions: {
    'ou-wlex-speak': (el, ctx) => { if (!speakEn(el.dataset.text)) ctx.toast(ctx.t('outils.lex.noSpeech'), { type: 'warn' }); },
    'ou-wlex-next': (el, ctx) => {
      const key = `ouLex:${ctx.wid}`;
      const n = ctx.store.get('data:/data/lexique.json')?.phrases?.length || 1;
      let i = Math.floor(Math.random() * n);
      if (n > 1 && i === ctx.ui[key]) i = (i + 1) % n;
      ctx.ui[key] = i;
      ctx.render();
    },
  },
};
