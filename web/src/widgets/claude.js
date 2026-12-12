/* Module « Claude » (équipe Outils) : une question rapide à Claude depuis le tableau de bord, réponse en flux
   (arrêt possible), suite de la conversation dans l'onglet Claude. IA indisponible : lien vers les explications. */
import { ask, convOf, stop } from '../views/claude.js';
import { skel, richMd } from '../views/_outils.js';

const lastKey = (ctx) => `ouClaude:${ctx.wid}`;

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'claude', title: 'outils.w.claude.title', desc: 'outils.w.claude.desc', icon: 'spark', sizes: ['m', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const st = ctx.use(ctx.path('/ai'));
    if (st.loading) return skel(2);
    const open = esc(ctx.href({ cid: ctx.cid, view: 'claude' }));
    if (!st.data?.available) {
      return `<p class="small">${th('outils.w.claude.off')}</p><a class="btn sm" href="${open}">${icon('question')}<span>${th('outils.w.claude.how')}</span></a>`;
    }
    const conv = convOf(ctx.cid);
    const m = conv.messages.find((x) => x.id === ctx.ui[lastKey(ctx)]);
    const busy = !!conv.ctrl;
    const answer = m ? `<div class="ou-wans${m.streaming ? ' live' : ''}" aria-live="polite" data-key="ans">${m.content ? `<div class="prose">${richMd(ctx, m.content)}</div>` : `<p class="muted small">${th('outils.ai.thinking')}</p>`}
        ${m.error ? `<p class="bad small" role="alert">${esc(m.error)}</p>` : ''}${m.stopped ? `<p class="small muted">${th('outils.ai.stoppedNote')}</p>` : ''}
        <div class="row">${m.streaming ? `<button type="button" class="btn sm danger" data-a="ou-w-stop">${icon('stop')}<span>${th('outils.ai.stop')}</span></button>` : ''}<a class="btn sm ghost" href="${open}">${icon('chat')}<span>${th('outils.w.claude.continue')}</span></a></div></div>` : '';
    return `<form class="stack tight" data-form="ou-wq" data-key="form"><label class="sr" for="ou-wq-${esc(ctx.wid)}">${th('outils.w.claude.label')}</label>
      <div class="row nowrap"><input id="ou-wq-${esc(ctx.wid)}" name="q" type="text" maxlength="2000" placeholder="${th('outils.w.claude.ph')}" autocomplete="off" data-keep="1">
      <button type="submit" class="btn primary"${busy ? ' disabled' : ''} aria-label="${th('outils.ai.send')}">${icon('send')}</button></div></form>${answer}`;
  },
  actions: {
    'ou-w-stop': (el, ctx) => stop(ctx.cid),
  },
  forms: {
    'ou-wq': async (form, ctx, v) => {
      const input = String(v.q || '').trim();
      if (!input) { form.querySelector('input')?.focus(); return; }
      form.querySelector('input').value = '';
      const conv = convOf(ctx.cid);
      const p = ask(ctx, { mode: 'ask', input });
      // le message de réponse est le dernier ajouté à la conversation
      ctx.ui[lastKey(ctx)] = conv.messages.at(-1)?.id;
      ctx.render();
      await p;
    },
  },
};
