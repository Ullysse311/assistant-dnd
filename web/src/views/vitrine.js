/* Vitrine (3.1, VP39 « cosmétiques gagnés en jouant ») : cadres de portrait, auras et titres débloqués par les succès du
   groupe (GET …/prestige), choisis pour chacun de mes personnages (PUT …/characters/:id/vitrine, vérifié par le serveur).
   Ce qui n'est pas encore gagné se montre avec le succès qui le donne ; rien ne s'achète, jamais. Le MJ crée des titres
   maison et les accorde à des personnages (POST/PUT …/prestige/titles). Écran chargé à la demande, lié depuis Succès,
   la carte de héros et l'atelier de dés. */
import { head, skel, errBox, canCreate } from './_mj.js';
import { esc } from '../core/util.js';
import { portraitVitrine, cadreGagne, titreTexte, chargerPortrait } from './_heros-portrait.js';

const key = (ctx) => ctx.path('/prestige');
const charsKey = (ctx) => ctx.path('/characters');

/** Une option de la vitrine (radio) : gagnée, ou montrée avec le succès à obtenir. */
function option(ctx, c, genre, id, { label, preview = '', checked, locked, by }) {
  const name = `hr-${genre}-${c.id}`;
  return `<label class="hr-opt${locked ? ' locked' : ''}" data-key="o-${esc(genre)}-${esc(id || 'none')}"><input type="radio" name="${esc(name)}" value="${esc(id)}" data-a="hr-vit" data-char="${esc(c.id)}" data-genre="${esc(genre)}"${checked ? ' checked' : ''}${locked ? ' disabled' : ''}>`
    + `${preview ? `<span class="hr-opt-p" aria-hidden="true">${preview}</span>` : ''}<span class="hr-opt-t">${esc(label)}${locked ? `<small>${ctx.th('hp.lockedBy', { name: by })}</small>` : ''}</span></label>`;
}

function persoCard(ctx, data, c, full) {
  const { th, icon } = ctx;
  const v = c.vitrine || {};
  const names = data.names || {};
  const by = (x) => names[x.by] || x.by;
  const p = { ...full, ...c, vitrine: c.vitrine };
  const title = titreTexte(ctx, v);
  const LEG = { frame: 'hp.vit.frame', aura: 'hp.vit.aura', title: 'hp.vit.titleG' };
  const group = (genre, items) => `<fieldset class="hr-group" data-key="g-${genre}"><legend>${th(LEG[genre])}</legend><div class="hr-opts" role="radiogroup">${items.join('')}</div></fieldset>`;
  const frames = [option(ctx, c, 'frame', '', { label: ctx.t('hp.vit.none'), checked: !v.frame }), ...data.catalogue.frames.map((x) => option(ctx, c, 'frame', x.id, { label: ctx.t('hp.f.' + x.id), preview: `<span class="hr-mini">${cadreGagne(x.id)}</span>`, checked: v.frame === x.id, locked: !x.earned, by: by(x) }))];
  const auras = [option(ctx, c, 'aura', '', { label: ctx.t('hp.vit.noneF'), checked: !v.aura }), ...data.catalogue.auras.map((x) => option(ctx, c, 'aura', x.id, { label: ctx.t('hp.a.' + x.id), preview: `<span class="hr-swatch" data-aura="${esc(x.id)}"></span>`, checked: v.aura === x.id, locked: !x.earned, by: by(x) }))];
  const titles = [option(ctx, c, 'title', '', { label: ctx.t('hp.vit.none'), checked: !v.title }),
    ...(c.maison || []).map((m) => option(ctx, c, 'title', m.id, { label: m.text, preview: icon('star'), checked: v.title === m.id })),
    ...data.catalogue.titles.map((x) => option(ctx, c, 'title', x.id, { label: ctx.t('hp.t.' + x.id), checked: v.title === x.id, locked: !x.earned, by: by(x) }))];
  const dead = c.status === 'dead';
  return `<article class="card hr-vcard" data-key="c-${esc(c.id)}" aria-labelledby="hv-${esc(c.id)}">
    <div class="hr-vhead">${portraitVitrine(ctx, p, { taille: 'xl' })}<div><h2 id="hv-${esc(c.id)}" class="mj-h3">${esc(c.name)}</h2>${title ? `<p class="hr-title">${esc(title)}</p>` : `<p class="small muted">${th('hp.vit.noTitle')}</p>`}
      <div class="row wrap"><a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'heros', id: c.id }))}">${icon('star')}<span>${th('hp.card.open')}</span></a></div></div></div>
    ${dead ? `<p class="hint">${th('hp.vit.dead')}</p>` : ''}
    ${group('frame', frames)}${group('aura', auras)}${group('title', titles)}
  </article>`;
}

function titresMj(ctx, data) {
  const { th, icon } = ctx;
  const chars = ctx.use(charsKey(ctx)).data?.items || [];
  const nameOf = (id) => chars.find((x) => x.id === id)?.name || '';
  const items = (data.titles || []).map((t) => {
    const who = t.chars.map(nameOf).filter(Boolean);
    return `<li class="hr-tm" data-key="t-${esc(t.id)}"><span class="hr-tm-ic" aria-hidden="true">${icon('star')}</span><div class="grow"><b>${esc(t.text)}</b><div class="small muted">${who.length ? esc(who.join(', ')) : th('hp.tm.nobody')}</div></div>
      <button type="button" class="btn sm ghost" data-a="hr-title-edit" data-id="${esc(t.id)}">${icon('edit')}<span>${th('hp.tm.edit')}</span></button></li>`;
  }).join('');
  return `<section class="card" data-key="titres" aria-labelledby="hv-tm"><h2 id="hv-tm" class="mj-h3">${th('hp.tm.title')}</h2><p class="hint">${th('hp.tm.hint')}</p>
    ${items ? `<ul class="hr-tms">${items}</ul>` : `<p class="muted">${th('hp.tm.empty')}</p>`}
    <div class="row"><button type="button" class="btn" data-a="hr-title-new">${icon('plus')}<span>${th('hp.tm.new')}</span></button></div></section>`;
}

function sigsHtml(ctx, data) {
  const { th, icon } = ctx;
  const items = data.catalogue.sigs.map((x) => `<li data-key="s-${esc(x.id)}"${x.earned ? '' : ' class="locked"'}>${icon(x.earned ? 'check' : 'lock')}<span>${th('d3.sig.' + x.id)}${x.earned ? '' : ` · ${th('hp.lockedBy', { name: data.names?.[x.by] || x.by })}`}</span></li>`).join('');
  return `<section class="card" data-key="sigs" aria-labelledby="hv-sg"><h2 id="hv-sg" class="mj-h3">${th('hp.vit.sigs')}</h2><p class="hint">${th('hp.vit.sigsHint')}</p><ul class="hr-sigs">${items}</ul>
    <div class="row"><a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'des' }))}">${icon('dice')}<span>${th('hp.vit.toDice')}</span></a></div></section>`;
}

/** Formulaire d'un titre maison (MJ) : texte et personnages qui le portent. */
async function titreForm(ctx, t = null) {
  const chars = (await ctx.api.get(charsKey(ctx)))?.items || [];
  const fields = [{ id: 'text', label: ctx.t('hp.tm.text'), value: t?.text || '', required: true, maxlength: 60, autofocus: true },
    ...chars.map((c) => ({ id: `c_${c.id}`, type: 'checkbox', label: c.ownerName ? `${c.name} (${c.ownerName})` : c.name, value: !!t?.chars?.includes(c.id) }))];
  const v = await ctx.form({ title: ctx.t(t ? 'hp.tm.edit' : 'hp.tm.new'), intro: esc(ctx.t('hp.tm.formHint')), fields, ok: ctx.t(t ? 'ui.save' : 'hp.tm.create') });
  if (!v) return null;
  return { text: v.text, chars: chars.filter((c) => v[`c_${c.id}`]).map((c) => c.id) };
}

export const lazy = { id: 'vitrine', scope: 'campaign', title: 'hp.vit.title', icon: 'star', nav: false };
export default {
  ...lazy,
  // relue à chaque visite : un titre maison accordé par le MJ, un succès obtenu entre-temps
  onEnter(ctx) { ctx.store.invalidate(key(ctx)); },
  render(ctx) {
    chargerPortrait(() => ctx.render());
    const q = ctx.use(key(ctx));
    const intro = head(ctx, 'hp.vit.title', 'hp.vit.intro', `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'succes' }))}">${ctx.icon('mjTrophy')}<span>${ctx.th('nav.succes')}</span></a>`);
    if (q.loading && !q.data) return `${intro}${skel(3)}`;
    if (q.error) return `${intro}${errBox(ctx, q.error)}`;
    const data = q.data;
    if (data.off) return `${intro}<p class="banner" data-key="off">${ctx.icon('lock')}<span>${ctx.th('hp.vit.off')}</span></p>`;
    const full = new Map((ctx.use(charsKey(ctx)).data?.items || []).map((c) => [c.id, c]));
    const mine = data.characters || [];
    const cards = mine.length ? mine.map((c) => persoCard(ctx, data, c, full.get(c.id) || {})).join('')
      : ctx.role === 'gm' ? '' : `<p class="banner" data-key="nochar">${ctx.icon('user')}<span>${ctx.th('hp.vit.noChar')}</span></p>`;
    return `${intro}<p class="hint" data-key="never">${ctx.icon('gift')} ${ctx.th('hp.vit.never')}</p>
      ${ctx.role === 'gm' && canCreate(ctx) ? titresMj(ctx, data) : ''}<div class="hr-vcards">${cards}</div>${sigsHtml(ctx, data)}`;
  },
  actions: {
    'hr-vit': async (el, ctx) => {
      const data = ctx.store.get(key(ctx));
      const c = data?.characters?.find((x) => x.id === el.dataset.char);
      if (!c) return;
      const before = { frame: c.vitrine?.frame || '', aura: c.vitrine?.aura || '', title: c.vitrine?.title || '' };
      const next = { ...before, [el.dataset.genre]: el.value };
      const put = (body) => ctx.api.put(ctx.path(`/characters/${c.id}/vitrine`), body, { queue: false, label: 'character' });
      try { await put(next); } catch (e) { ctx.store.invalidate(key(ctx)); throw e; }
      ctx.store.invalidate(key(ctx)); ctx.store.invalidate(charsKey(ctx));
      ctx.toast(ctx.t('hp.vit.saved', { name: c.name }), { type: 'ok' });
      ctx.pushUndo(ctx.t('hp.vit.undo'), async () => { await put(before); ctx.store.invalidate(key(ctx)); }, { redo: async () => { await put(next); ctx.store.invalidate(key(ctx)); } });
    },
    'hr-title-new': async (el, ctx) => {
      const v = await titreForm(ctx);
      if (!v) return;
      await ctx.api.post(ctx.path('/prestige/titles'), v, { queue: false });
      ctx.store.invalidate(key(ctx));
      ctx.toast(ctx.t('hp.tm.created', { text: v.text }), { type: 'ok' });
    },
    'hr-title-edit': async (el, ctx) => {
      const t = ctx.store.get(key(ctx))?.titles?.find((x) => x.id === el.dataset.id);
      if (!t) return;
      const v = await titreForm(ctx, t);
      if (!v) return;
      await ctx.api.put(ctx.path(`/prestige/titles/${t.id}`), v, { queue: false });
      ctx.store.invalidate(key(ctx)); ctx.store.invalidate(charsKey(ctx));
      ctx.toast(ctx.t('hp.tm.saved', { text: v.text }), { type: 'ok' });
    },
  },
};
