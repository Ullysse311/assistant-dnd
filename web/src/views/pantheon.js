/* Panthéon : les personnages tombés ou retirés (GET …/pantheon), leur épitaphe et leurs exploits. Le joueur d'un
   personnage écrit son épitaphe (PATCH du personnage) et ajoute des exploits (PUT de la fiche, ligne d'historique). */
import { canCreate, head, skel, errBox, emptyBox } from './_mj.js';
import { classLine } from './ecran-mj.js';
import { esc } from '../core/util.js';
import { moduleOn } from '../core/modules.js';
import { chronicleHref } from './_chronique.js'; // 2.8 (J7)
import { portraitVitrine, titreTexte, chargerPortrait } from './_heros-portrait.js'; // 3.1 (VP24)

const key = (ctx) => ctx.path('/pantheon');

function stele(ctx, c, mine) {
  const { th, icon } = ctx;
  // 2.8 (J7) : la chronique du personnage, quand son joueur la partage (le serveur refuse sinon)
  const chron = moduleOn('chronique') && c.access && c.access !== 'name';
  const deeds = (Array.isArray(c.deeds) ? c.deeds : []).map((d) => (typeof d === 'string' ? d : d?.text || '')).filter(Boolean);
  const dead = c.status === 'dead';
  // 3.1 (VP24) : un personnage mort devient une stèle gravée (pierre, portrait dans sa vitrine passé au gris, titre,
  // épitaphe gravée) ; un personnage retiré garde sa carte, avec son portrait
  const titre = titreTexte(ctx, c.vitrine);
  const pt = `<div class="hr-stele-pt">${portraitVitrine(ctx, c, { taille: 'l', cls: 'hr-stele-vit' })}</div>`;
  return `<article class="card mj-stele mj-stele-${dead ? 'dead' : 'retired'}${dead ? ' hr-stele' : ''}" data-key="c-${esc(c.id)}" aria-labelledby="ph-${esc(c.id)}">
    ${dead ? `<p class="hr-stele-ci" aria-hidden="true">${th('hp.st.here')}</p>` : ''}${pt}
    <div class="mj-stele-h"><div><h3 id="ph-${esc(c.id)}">${dead ? `<span class="sr">${th('hp.st.here')} </span>` : ''}${esc(c.name)}</h3>${titre ? `<p class="hr-stele-titre">${esc(titre)}</p>` : ''}<p class="small muted">${esc([classLine(c), c.level ? ctx.t('mj.level', { n: c.level }) : '', c.ownerName].filter(Boolean).join(' · '))}</p></div></div>
    <p class="pill ${dead ? 'bad' : 'line'}">${th(dead ? 'mj.pan.fell' : 'mj.pan.retired')}${c.at ? ` · ${esc(ctx.fmtDate(c.at, 'medium'))}` : ''}</p>
    ${c.epitaph ? `<blockquote class="mj-epitaph${dead ? ' hr-stele-epi' : ''}">${esc(c.epitaph)}</blockquote>` : `<p class="muted small">${th('mj.pan.noEpitaph')}</p>`}
    ${deeds.length ? `<h4 class="mj-sub">${th('mj.pan.deeds')}</h4><ul class="mj-deeds">${deeds.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    ${mine || chron ? `<div class="row end wrap">${chron ? `<a class="btn sm ghost" href="${esc(chronicleHref(ctx, c.id))}">${icon('hourglass')}<span>${th('chr.title')}</span></a>` : ''}${mine ? `<button type="button" class="btn sm" data-a="pan-deed" data-id="${esc(c.id)}">${icon('star')}<span>${th('mj.pan.addDeed')}</span></button><button type="button" class="btn sm" data-a="pan-epitaph" data-id="${esc(c.id)}">${icon('edit')}<span>${th('mj.pan.writeEpitaph')}</span></button>` : ''}</div>` : ''}
  </article>`;
}

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'pantheon', title: 'nav.pantheon', icon: 'mjTomb', nav: true, order: 72 };
export default {
  ...lazy,
  render(ctx) {
    // 3.1 : le portrait de VP3 (core/portrait.js) dès qu'il est là, comme la vitrine et la carte de héros
    chargerPortrait(() => ctx.render());
    const q = ctx.use(key(ctx));
    const mine = new Set((ctx.use(ctx.path('/characters?owner=me')).data?.items || []).map((c) => c.id));
    let body;
    if (q.loading) body = skel(2);
    else if (q.error) body = errBox(ctx, q.error);
    else {
      const items = q.data?.items || [];
      const fallen = items.filter((c) => c.status === 'dead');
      const retired = items.filter((c) => c.status !== 'dead');
      body = items.length ? `${fallen.length ? `<section class="stack tight" data-key="fallen" aria-labelledby="pan-f"><h2 id="pan-f" class="mj-h2">${ctx.th('mj.pan.fallen', { n: fallen.length })}</h2><div class="mj-steles">${fallen.map((c) => stele(ctx, c, mine.has(c.id) && canCreate(ctx))).join('')}</div></section>` : ''}
        ${retired.length ? `<section class="stack tight" data-key="retired" aria-labelledby="pan-r"><h2 id="pan-r" class="mj-h2">${ctx.th('mj.pan.retiredH', { n: retired.length })}</h2><div class="mj-steles">${retired.map((c) => stele(ctx, c, mine.has(c.id) && canCreate(ctx))).join('')}</div></section>` : ''}`
        : emptyBox(ctx, 'mj.pan.empty');
    }
    return `${head(ctx, 'nav.pantheon', 'mj.pan.intro')}${body}`;
  },
  actions: {
    'pan-epitaph': async (el, ctx) => {
      const c = (ctx.store.get(key(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!c) return;
      const v = await ctx.form({ title: ctx.t('mj.pan.epitaphTitle', { name: c.name }), fields: [{ id: 'epitaph', label: ctx.t('mj.pan.epitaph'), type: 'textarea', rows: 3, value: c.epitaph || '', maxlength: 500, autofocus: true }], ok: ctx.t('ui.save') });
      if (!v) return;
      await ctx.api.patch(ctx.path(`/characters/${c.id}`), { epitaph: v.epitaph }, { label: 'character' });
      ctx.store.invalidate(key(ctx));
      ctx.toast(ctx.t('mj.pan.epitaphSaved'), { type: 'ok' });
    },
    'pan-deed': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('mj.pan.addDeed'), fields: [{ id: 'text', label: ctx.t('mj.pan.deed'), required: true, maxlength: 200, autofocus: true }], ok: ctx.t('mj.add') });
      if (!v) return;
      const ch = await ctx.api.get(ctx.path(`/characters/${el.dataset.id}`));
      if (!ch.sheet) return;
      const sheet = { ...ch.sheet, deeds: [...(Array.isArray(ch.sheet.deeds) ? ch.sheet.deeds : []), v.text] };
      try {
        await ctx.api.put(ctx.path(`/characters/${ch.id}/sheet`), { sheet, ifVersion: ch.version, label: ctx.t('mj.pan.deedLabel') }, { queue: false, label: 'character' });
      } catch (e) { if (e.status === 409) { ctx.toast(ctx.t('mj.err.conflict'), { type: 'warn' }); return; } throw e; }
      ctx.store.invalidate(key(ctx));
      ctx.toast(ctx.t('mj.pan.deedSaved', { name: ch.name }), { type: 'ok' });
    },
  },
};
