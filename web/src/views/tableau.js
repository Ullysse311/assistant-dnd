/* Mon tableau de bord (3.1, JO7, chantier heros-prestige) : mes jets (moyenne réelle contre attendue, par dé),
   critiques, dégâts infligés et reçus, sorts favoris, « dé maudit », en graphiques SVG au trait légèrement tremblé
   (dessinés à la main, aux couleurs du thème). Seulement mes données de cette campagne (GET …/me/stats : mes jets,
   secrets compris ; l'historique de mes personnages). Chaque graphique a sa table (« Voir en tableau ») et une
   bulle au survol de chaque marque (<title>). Écran chargé à la demande (#/c/<cid>/tableau), lié depuis « Mon espace ». */
import { head, skel, errBox } from './_mj.js';
import { esc } from '../core/util.js';

const PERIODES = [30, 90, 365, 3650];
const key = (ctx) => {
  const p = new URLSearchParams();
  p.set('days', String(PERIODES.includes(Number(ctx.ui.hrTbDays)) ? Number(ctx.ui.hrTbDays) : 365));
  if (ctx.ui.hrTbChar) p.set('character', ctx.ui.hrTbChar);
  return ctx.path(`/me/stats?${p}`);
};
const r1 = (n) => Math.round(n * 10) / 10;

/** Trait « à la main » : un segment légèrement tremblé, toujours le même pour les mêmes points (pas de hasard). */
function trait(x1, y1, x2, y2, amp = 0.9) {
  const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / 18));
  let d = `M${r1(x1)} ${r1(y1)}`;
  for (let i = 1; i <= n; i++) {
    const t = i / n, w = i === n ? 0 : Math.sin((x1 + y1 + i * 7.3) * 1.7) * amp;
    const nx = -(y2 - y1), ny = x2 - x1, l = Math.hypot(nx, ny) || 1;
    d += ` L${r1(x1 + (x2 - x1) * t + (nx / l) * w)} ${r1(y1 + (y2 - y1) * t + (ny / l) * w)}`;
  }
  return d;
}
/** Barre horizontale au bout arrondi (4 px), ancrée à gauche, avec un contour tremblé. */
const barre = (x, y, w, h) => (w <= 0 ? '' : `<rect class="hr-tb-bar" x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(w, 4))}" height="${r1(h)}" rx="4"/><path class="hr-tb-sk" d="${trait(x, y + h, x + Math.max(w, 4), y + h, 0.6)}"/>`);

/** Moyenne réelle contre attendue, une ligne par dé (chacune sur son échelle, de 1 à f). */
function chartDes(ctx, des) {
  const { t, fmtNum } = ctx;
  const rows = des.filter((d) => d.n > 0);
  if (!rows.length) return `<p class="muted small">${ctx.th('hp.tb.noRolls')}</p>`;
  const W = 340, L = 44, R = 12, H = 34, top = 8;
  const plot = W - L - R;
  const x = (d, v) => L + ((v - 1) / (d.f - 1)) * plot;
  const svg = `<svg class="hr-tb-svg" viewBox="0 0 ${W} ${top + rows.length * H + 14}" role="img" aria-label="${esc(t('hp.tb.diceAria'))}">
    ${rows.map((d, i) => {
      const y = top + i * H;
      const tip = t('hp.tb.dieTip', { die: `d${d.f}`, avg: fmtNum(d.moyenne), exp: fmtNum(d.attendue), n: d.n });
      return `<g class="hr-tb-row" data-die="${d.f}"><title>${esc(tip)}</title><rect class="hr-tb-hit" x="0" y="${y}" width="${W}" height="${H}"/>
        <text class="hr-tb-lab" x="${L - 8}" y="${y + 17}" text-anchor="end">d${d.f}</text>
        <path class="hr-tb-axis" d="${trait(L, y + 22, L + plot, y + 22, 0.5)}"/>
        ${barre(L, y + 8, x(d, d.moyenne) - L, 12)}
        <path class="hr-tb-exp" d="${trait(x(d, d.attendue), y + 3, x(d, d.attendue), y + 27, 0.4)}"/>
        <text class="hr-tb-val" x="${L + plot}" y="${y + 33}" text-anchor="end">${esc(fmtNum(d.moyenne))}</text></g>`;
    }).join('')}
    <text class="hr-tb-note" x="${L}" y="${top + rows.length * H + 10}">${esc(t('hp.tb.expLegend'))}</text></svg>`;
  const table = `<details class="hr-tb-table"><summary>${ctx.th('hp.tb.asTable')}</summary><table><thead><tr><th scope="col">${ctx.th('hp.tb.die')}</th><th scope="col">${ctx.th('hp.tb.n')}</th><th scope="col">${ctx.th('hp.tb.avg')}</th><th scope="col">${ctx.th('hp.tb.exp')}</th></tr></thead>
    <tbody>${rows.map((d) => `<tr><th scope="row">d${d.f}</th><td>${esc(fmtNum(d.n))}</td><td>${esc(fmtNum(d.moyenne))}</td><td>${esc(fmtNum(d.attendue))}</td></tr>`).join('')}</tbody></table></details>`;
  return svg + table;
}

/** Les vingt faces du d20 : combien de fois chacune, et la hauteur attendue d'un dé équilibré. */
function chartD20(ctx, d20) {
  const { t, fmtNum } = ctx;
  if (!d20 || d20.n < 1) return '';
  const W = 340, H = 120, L = 8, B = 18, top = 8;
  const max = Math.max(...d20.compte, d20.n / 20, 1);
  const bw = (W - L * 2) / 20;
  const y = (v) => top + (H - top - B) * (1 - v / max);
  const exp = d20.n / 20;
  return `<svg class="hr-tb-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('hp.tb.d20Aria', { n: d20.n }))}">
    <path class="hr-tb-axis" d="${trait(L, H - B, W - L, H - B, 0.5)}"/>
    ${d20.compte.map((c, i) => {
      const x = L + i * bw + 1;
      const tip = t('hp.tb.faceTip', { face: i + 1, n: c });
      return `<g class="hr-tb-col${i === 0 ? ' one' : i === 19 ? ' twenty' : ''}"><title>${esc(tip)}</title><rect class="hr-tb-hit" x="${r1(L + i * bw)}" y="0" width="${r1(bw)}" height="${H}"/>
        ${c > 0 ? `<rect class="hr-tb-bar" x="${r1(x)}" y="${r1(y(c))}" width="${r1(bw - 2)}" height="${r1(H - B - y(c))}" rx="3"/>` : ''}
        ${i === 0 || i === 19 || i % 5 === 4 ? `<text class="hr-tb-lab" x="${r1(x + (bw - 2) / 2)}" y="${H - 4}" text-anchor="middle">${i + 1}</text>` : ''}</g>`;
    }).join('')}
    <path class="hr-tb-exp" d="${trait(L, y(exp), W - L, y(exp), 0.6)}"><title>${esc(t('hp.tb.expLine', { n: fmtNum(r1(exp)) }))}</title></path></svg>`;
}

/** Sorts favoris : barres horizontales, un seul ton, nombre écrit au bout. */
function chartSorts(ctx, sorts) {
  if (!sorts.length) return `<p class="muted small">${ctx.th('hp.tb.noSpells')}</p>`;
  const W = 340, L = 8, H = 30, max = Math.max(...sorts.map((s) => s.fois));
  const plot = W - L - 40;
  return `<svg class="hr-tb-svg" viewBox="0 0 ${W} ${sorts.length * H + 4}" role="img" aria-label="${esc(ctx.t('hp.tb.spellsAria'))}">
    ${sorts.map((s, i) => {
      const y = i * H;
      return `<g><title>${esc(ctx.t('hp.tb.spellTip', { name: s.nom, n: s.fois }))}</title><text class="hr-tb-name" x="${L}" y="${y + 11}">${esc(s.nom)}</text>
        ${barre(L, y + 15, (s.fois / max) * plot, 9)}<text class="hr-tb-val" x="${L + (s.fois / max) * plot + 6}" y="${y + 23}">${s.fois}</text></g>`;
    }).join('')}</svg>`;
}

const tuile = (ctx, k, v, sub = '', cls = '') => `<div class="hr-tb-tile${cls ? ` ${cls}` : ''}" data-key="tile-${k}"><span>${ctx.th('hp.tb.k.' + k)}</span><b>${esc(v)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;

export const lazy = { id: 'tableau', scope: 'campaign', title: 'hp.tb.title', icon: 'dice', nav: false, roles: ['gm', 'player'] };
export default {
  ...lazy,
  render(ctx) {
    const { th, t, icon, fmtNum } = ctx;
    const intro = head(ctx, 'hp.tb.title', 'hp.tb.intro', `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'moi' }))}">${icon('user')}<span>${th('espace.nav.moi')}</span></a>`);
    const q = ctx.use(key(ctx));
    if (q.loading && !q.data) return `${intro}${skel(3)}`;
    if (q.error) return `${intro}${errBox(ctx, q.error)}`;
    const s = q.data;
    const days = PERIODES.includes(Number(ctx.ui.hrTbDays)) ? Number(ctx.ui.hrTbDays) : 365;
    const filtres = `<div class="row wrap hr-tb-filters" data-key="filters">
      <span class="seg sm" role="radiogroup" aria-label="${th('hp.tb.period')}">${PERIODES.map((d) => `<label><input type="radio" name="hr-tb-days" value="${d}" data-a="hr-tb-days"${d === days ? ' checked' : ''}><span>${th('hp.tb.p' + d)}</span></label>`).join('')}</span>
      ${s.characters.length > 1 ? `<label class="hr-tb-char"><span class="sr">${th('hp.tb.char')}</span><select data-a="hr-tb-char"><option value="">${th('hp.tb.allChars')}</option>${s.characters.map((c) => `<option value="${esc(c.id)}"${c.id === s.character ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}</div>`;
    const d20 = s.des.find((d) => d.f === 20);
    const pct = (a, b) => (b ? `${fmtNum(Math.round((100 * a) / b))} %` : '—');
    const tiles = `<div class="hr-tb-tiles" data-key="tiles">
      ${tuile(ctx, 'rolls', fmtNum(s.jets))}
      ${tuile(ctx, 'nat20', fmtNum(s.crits.nat20), t('hp.tb.ofD20', { pct: pct(s.crits.nat20, s.crits.tests), n: fmtNum(s.crits.tests) }))}
      ${tuile(ctx, 'nat1', fmtNum(s.crits.nat1), t('hp.tb.ofD20', { pct: pct(s.crits.nat1, s.crits.tests), n: fmtNum(s.crits.tests) }))}
      ${tuile(ctx, 'dealt', fmtNum(s.degats.inflige), s.degats.coups ? t('hp.tb.hits', { n: fmtNum(s.degats.coups), max: fmtNum(s.degats.max) }) : '')}
      ${tuile(ctx, 'taken', fmtNum(s.degats.recus), s.degats.chutes ? t('hp.tb.falls', { n: s.degats.chutes }) : '')}
      ${tuile(ctx, 'healed', fmtNum(s.degats.soins))}
    </div>`;
    const maudit = s.maudit
      ? `<p class="banner warn hr-tb-maudit" data-key="maudit">${icon('dice')}<span>${th('hp.tb.cursed', { die: `d${s.maudit.f}`, avg: fmtNum(s.maudit.moyenne), exp: fmtNum(s.maudit.attendue), n: fmtNum(s.maudit.n) })}</span></p>`
      : `<p class="hint" data-key="maudit">${th('hp.tb.noCursed')}</p>`;
    return `${intro}<p class="hint" data-key="mine">${icon('lock')} ${th('hp.tb.mine')}</p>${filtres}${tiles}${maudit}
      <div class="hr-tb-grid">
        <section class="card" data-key="des" aria-labelledby="tb-des"><div class="card-h"><h2 id="tb-des">${icon('dice')}${th('hp.tb.dice')}</h2></div>${chartDes(ctx, s.des)}</section>
        ${d20?.n ? `<section class="card" data-key="d20" aria-labelledby="tb-d20"><div class="card-h"><h2 id="tb-d20">${icon('dice')}${th('hp.tb.d20')}</h2></div>${chartD20(ctx, d20)}</section>` : ''}
        <section class="card" data-key="sorts" aria-labelledby="tb-sorts"><div class="card-h"><h2 id="tb-sorts">${icon('spark')}${th('hp.tb.spells')}</h2></div>${chartSorts(ctx, s.sorts)}</section>
      </div>
      <p class="hint small" data-key="source">${th('hp.tb.source')}</p>`;
  },
  actions: {
    'hr-tb-days': (el, ctx) => { ctx.ui.hrTbDays = Number(el.value); ctx.render(); },
    'hr-tb-char': (el, ctx) => { ctx.ui.hrTbChar = el.value || ''; ctx.render(); },
  },
};
