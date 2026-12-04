/* Aide (équipe Outils) : raccourcis clavier, barre de commande, visibilités expliquées, questions fréquentes,
   guide du joueur (servi par le serveur s'il existe), version, crédits et attribution SRD. */
import { commandsHtml } from './regles.js';
import { guideBlock } from './settings.js';
import { attributionHtml } from './_outils.js';

const VIS = ['private', 'gm', 'group', 'custom'];
const FAQ = ['read', 'claude', 'offline', 'chars', 'gm', 'ai', 'publish', 'delete'];

export default {
  id: 'aide', scope: 'campaign', title: 'nav.aide', icon: 'question', nav: true, order: 95,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const k = (s) => s.split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join('+');
    const mod = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';
    const K = (id) => ctx.t('outils.kbd.' + id);
    const keys = [[k(`${mod}+Z`), 'undo'], [k(K('esc')), 'close'], [k(K('enter')), 'enter'], [k(`${K('shift')}+${K('enter')}`), 'newline'], [k(K('tab')), 'tab'], [`${k('↑')} ${k('↓')} ${k(K('home'))} ${k(K('end'))}`, 'grip']];
    const shortcuts = `<section class="card" aria-labelledby="ou-help-keys" data-key="keys"><div class="card-h"><h2 id="ou-help-keys">${icon('type')}${th('outils.help.keys')}</h2></div>
      <table class="ou-table"><tbody>${keys.map(([kk, id]) => `<tr data-key="k-${id}"><td class="nowrap">${kk}</td><td>${th('outils.help.key.' + id)}</td></tr>`).join('')}</tbody></table></section>`;
    const vis = `<section class="card" aria-labelledby="ou-help-vis" data-key="vis"><div class="card-h"><h2 id="ou-help-vis">${icon('lock')}${th('outils.help.vis')}</h2></div>
      <p class="hint">${th('outils.help.visHint')}</p>
      <div class="ou-tablewrap"><table class="ou-table ou-vis"><thead><tr><th scope="col">${th('outils.help.vis.col.vis')}</th><th scope="col">${th('outils.help.vis.col.read')}</th><th scope="col">${th('outils.help.vis.col.write')}</th><th scope="col">${th('outils.help.vis.col.when')}</th></tr></thead>
      <tbody>${VIS.map((v) => `<tr data-key="v-${v}"><th scope="row">${icon(v === 'private' ? 'lock' : v === 'gm' ? 'eye' : v === 'group' ? 'users' : 'user')} ${th('outils.help.vis.' + v)}</th><td data-label="${th('outils.help.vis.col.read')}">${th('outils.help.vis.' + v + '.read')}</td><td data-label="${th('outils.help.vis.col.write')}">${th('outils.help.vis.' + v + '.write')}</td><td data-label="${th('outils.help.vis.col.when')}">${th('outils.help.vis.' + v + '.when')}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">${th('outils.help.visGm')}</p></section>`;
    const faq = `<section class="card" aria-labelledby="ou-help-faq" data-key="faq"><div class="card-h"><h2 id="ou-help-faq">${icon('question')}${th('outils.help.faq')}</h2></div>
      <div class="stack tight">${FAQ.map((f) => `<details class="ou-details" data-key="f-${f}"><summary>${th('outils.help.q.' + f)}</summary><div class="prose"><p>${th('outils.help.a.' + f)}</p>
        ${f === 'claude' ? `<p><a class="btn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'claude' }))}">${icon('spark')}<span>${th('outils.s.claude')}</span></a></p>` : ''}</div></details>`).join('')}</div></section>`;
    const guide = `<section class="card" aria-labelledby="ou-help-guide" data-key="guide"><div class="card-h"><h2 id="ou-help-guide">${icon('book')}${th('outils.help.guide')}</h2></div>
      ${ctx.ui.guide ? guideBlock(ctx, ctx.ui.guide === 'mj' ? 'mj' : 'joueur') : `<p class="hint">${th('outils.help.guideHint')}</p><div class="row wrap"><button type="button" class="btn" data-a="ou-help-guide" data-g="joueur">${icon('book')}<span>${th('outils.help.guideOpen')}</span></button>${ctx.role === 'gm' ? `<button type="button" class="btn" data-a="ou-help-guide" data-g="mj">${icon('book')}<span>${th('outils.help.guideGm')}</span></button>` : ''}</div>`}</section>`;
    const about = `<section class="card" aria-labelledby="ou-help-about" data-key="about"><div class="card-h"><h2 id="ou-help-about">${icon('star')}${th('outils.help.about')}</h2></div>
      <p>${th('settings.aboutText')}</p>
      <p><span class="pill">${th('settings.version', { v: ctx.features?.version || '—' })}</span></p>
      <p class="small">${th('outils.help.credits')}</p>
      <p class="small muted">${th('outils.help.noBrand')}</p>
      ${attributionHtml()}</section>`;
    // 2.0 (chantier A) : la visite des nouveautés se rejoue d'ici (action globale tour-open, core/tour.js)
    const tour = `<section class="card" aria-labelledby="ou-help-tour" data-key="tour"><div class="card-h"><h2 id="ou-help-tour">${icon('tour')}${th('fd.tour.title')}</h2></div>
      <button type="button" class="btn" data-a="tour-open">${icon('tour')}<span>${th('fd.tour.again')}</span></button></section>`;
    return `<header class="view-h" data-key="head"><div><h1>${th('outils.help.title')}</h1><p>${th('outils.help.intro')}</p></div></header>
      <div class="ou-help">${tour}${faq}${vis}${shortcuts}${commandsHtml(ctx)}${guide}${about}</div>`;
  },
  actions: {
    'ou-help-guide': (el, ctx) => ctx.set({ guide: el.dataset.g === 'mj' ? 'mj' : 'joueur' }),
  },
};
