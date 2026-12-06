/* Créateur d'armoiries (dessins originaux : formes d'écu, partitions, émaux héraldiques, meubles simples).
   Guilde : campaign.settings.arms (MJ). Personnage : sheet.arms (son joueur, PUT de la fiche avec une ligne
   d'historique). Ce qui est stocké est une DESCRIPTION validée (jamais du SVG brut) ; export SVG et PNG. */
import { isGm, canCreate, head, skel, errBox } from './_mj.js';
import { armsSvg, normalize, tinctureClash, blazon, TINCTURES, SHAPE_IDS, DIVISION_IDS, CHARGE_IDS, TINCTURE_IDS, DEFAULT_ARMS } from './_mj-arms.js';
import { esc } from '../core/util.js';
import { vocabWord } from '../../../shared/modules.js';

const campKey = (ctx) => `/api/campaigns/${ctx.cid}`;
const charsKey = (ctx) => ctx.path('/characters');

function targets(ctx) {
  const chars = ctx.use(charsKey(ctx)).data?.items || [];
  const guildName = vocabWord(ctx.campaign?.settings, 'guild', ctx.lang) || ctx.campaign?.name || ctx.t('mj.arms.guild');
  const list = [{ id: 'guild', name: guildName, arms: ctx.campaign?.settings?.arms || null, canEdit: isGm(ctx), guild: true }];
  for (const c of chars) {
    if (!c.sheet && !c.mine) continue;
    if (!c.mine && !c.sheet?.arms) continue;
    list.push({ id: c.id, name: c.name, arms: c.sheet?.arms || null, canEdit: c.mine && canCreate(ctx), owner: c.ownerName });
  }
  return list;
}
/** Cible courante : celle choisie, sinon mon personnage actif, sinon mon premier personnage, sinon la guilde. */
const pickTarget = (ctx, list) => list.find((x) => x.id === ctx.ui.target) || list.find((x) => x.id === ctx.character?.id && x.canEdit) || list.find((x) => x.canEdit && !x.guild) || list[0];
const names = (ctx) => Object.fromEntries([...DIVISION_IDS.map((d) => [d, ctx.t('mj.arms.div.' + d)]), ...CHARGE_IDS.map((c) => [c, ctx.t('mj.arms.charge.' + c)])]);
const tName = (ctx, id) => ctx.t('mj.arms.tin.' + id);

function swatches(ctx, name, value, label) {
  return `<fieldset class="field mj-sw"><legend>${ctx.th(label)}</legend><div class="mj-swatches" role="radiogroup">${TINCTURE_IDS.map((t) => `<label class="mj-swatch" title="${esc(tName(ctx, t))}"><input type="radio" name="${name}" value="${t}" data-a="arms-set" data-k="${name}"${t === value ? ' checked' : ''}><span style="--sw:${TINCTURES[t].hex}"><i aria-hidden="true"></i><b class="mj-sw-t">${esc(tName(ctx, t))}</b></span></label>`).join('')}</div></fieldset>`;
}

function editor(ctx, tg) {
  const { th, icon } = ctx;
  const a = normalize(ctx.ui.draft?.target === tg.id ? ctx.ui.draft.arms : tg.arms || DEFAULT_ARMS);
  const dirty = JSON.stringify(a) !== JSON.stringify(normalize(tg.arms || DEFAULT_ARMS)) || !tg.arms;
  const clash = tinctureClash(a);
  const svg = armsSvg(a, { id: 'edit', title: th('mj.arms.of', { name: tg.name }) });
  const ro = !tg.canEdit;
  return `<section class="card mj-arms-ed" data-key="ed-${esc(tg.id)}" aria-labelledby="arms-ed-h">
    <div class="card-h"><h2 id="arms-ed-h">${icon('mjArms')}${th('mj.arms.of', { name: tg.name })}</h2>${tg.arms ? '' : `<span class="pill line">${th('mj.arms.unsaved')}</span>`}</div>
    <div class="mj-arms-grid">
      <figure class="mj-arms-preview">${svg}<figcaption class="small muted">${esc(blazon(a, ctx.lang, names(ctx), (id) => tName(ctx, id)))}</figcaption></figure>
      ${ro ? `<p class="muted">${th('mj.arms.readOnly')}</p>` : `<form class="stack tight" data-form="arms-save" aria-label="${th('mj.arms.editor')}">
        <fieldset class="field"><legend>${th('mj.arms.shape')}</legend><div class="seg">${SHAPE_IDS.map((s) => `<label><input type="radio" name="shape" value="${s}" data-a="arms-set" data-k="shape"${a.shape === s ? ' checked' : ''}><span>${th('mj.arms.shape.' + s)}</span></label>`).join('')}</div></fieldset>
        <div class="form">
          <div class="field"><label for="arms-div">${th('mj.arms.division')}</label><select id="arms-div" data-a="arms-set" data-k="division">${DIVISION_IDS.map((d) => `<option value="${d}"${a.division === d ? ' selected' : ''}>${th('mj.arms.div.' + d)}</option>`).join('')}</select></div>
          <div class="field"><label for="arms-ch">${th('mj.arms.charge')}</label><select id="arms-ch" data-a="arms-set" data-k="charge">${CHARGE_IDS.map((c) => `<option value="${c}"${a.charge === c ? ' selected' : ''}>${th('mj.arms.charge.' + c)}</option>`).join('')}</select></div>
        </div>
        ${swatches(ctx, 't1', a.t1, 'mj.arms.t1')}
        ${a.division !== 'plain' ? swatches(ctx, 't2', a.t2, 'mj.arms.t2') : ''}
        ${a.charge !== 'none' ? swatches(ctx, 't3', a.t3, 'mj.arms.t3') : ''}
        <div class="field"><label for="arms-motto">${th('mj.arms.motto')}</label><input id="arms-motto" name="motto" maxlength="40" value="${esc(a.motto)}" data-bind="armsMotto" placeholder="${th('mj.arms.mottoPh')}" autocomplete="off"></div>
        ${clash ? `<p class="banner warn small" role="status">${icon('question')}<span>${th('mj.arms.clash')}</span></p>` : ''}
        <div class="row between"><button type="button" class="btn ghost" data-a="arms-random">${icon('dice')}<span>${th('mj.arms.random')}</span></button>
          <span class="row">${dirty && tg.arms ? `<button type="button" class="btn ghost" data-a="arms-reset">${icon('undo')}<span>${th('mj.arms.reset')}</span></button>` : ''}<button type="submit" class="btn primary">${icon('check')}<span>${th(tg.guild ? 'mj.arms.saveGuild' : 'mj.arms.saveChar')}</span></button></span></div>
      </form>`}
    </div>
    <div class="row mj-arms-export"><span class="small muted">${th('mj.arms.export')}</span><button type="button" class="btn sm" data-a="arms-svg">${icon('mjDownload')}<span>SVG</span></button><button type="button" class="btn sm" data-a="arms-png">${icon('mjDownload')}<span>PNG</span></button></div></section>`;
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const fileName = (s) => String(s || 'arms').normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'arms';

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'armoiries', title: 'nav.armoiries', icon: 'mjArms', nav: true, order: 76 };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(charsKey(ctx));
    if (q.loading || !ctx.campaign) return `${head(ctx, 'nav.armoiries', 'mj.arms.intro')}${skel(2)}`;
    if (q.error) return `${head(ctx, 'nav.armoiries', 'mj.arms.intro')}${errBox(ctx, q.error)}`;
    const list = targets(ctx);
    const cur = pickTarget(ctx, list);
    const gallery = `<ul class="mj-arms-gal" role="list" data-key="gal">${list.map((x) => `<li data-key="t-${esc(x.id)}"><button type="button" class="card mj-arms-card${x.id === cur.id ? ' on' : ''}" data-a="arms-pick" data-id="${esc(x.id)}" aria-pressed="${x.id === cur.id}">
      ${x.arms ? armsSvg(x.arms, { id: 'g-' + x.id }) : `<span class="mj-arms-none" aria-hidden="true">${icon('mjArms')}</span>`}<b>${esc(x.name)}</b><span class="small muted">${x.guild ? th('mj.arms.guild') : esc(x.owner || '')}${x.arms ? '' : ` · ${th('mj.arms.none')}`}</span></button></li>`).join('')}</ul>`;
    return `${head(ctx, 'nav.armoiries', 'mj.arms.intro')}${gallery}${editor(ctx, cur)}`;
  },
  binds: {
    armsMotto: (val, ctx) => {
      const list = targets(ctx);
      const cur = pickTarget(ctx, list);
      const base = ctx.ui.draft?.target === cur.id ? ctx.ui.draft.arms : normalize(cur.arms || DEFAULT_ARMS);
      ctx.ui.draft = { target: cur.id, arms: { ...base, motto: val } };
    },
  },
  actions: {
    'arms-pick': (el, ctx) => ctx.set({ target: el.dataset.id, draft: null }),
    'arms-set': (el, ctx) => {
      const list = targets(ctx);
      const cur = pickTarget(ctx, list);
      const base = ctx.ui.draft?.target === cur.id ? ctx.ui.draft.arms : normalize(cur.arms || DEFAULT_ARMS);
      ctx.set({ target: cur.id, draft: { target: cur.id, arms: { ...base, [el.dataset.k]: el.value } } });
    },
    'arms-random': (el, ctx) => {
      const list = targets(ctx);
      const cur = pickTarget(ctx, list);
      const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
      const metals = TINCTURE_IDS.filter((t) => TINCTURES[t].metal), colours = TINCTURE_IDS.filter((t) => !TINCTURES[t].metal);
      const t1 = pick(colours), t2 = pick(metals);
      const motto = ctx.ui.draft?.arms?.motto ?? cur.arms?.motto ?? '';
      ctx.set({ target: cur.id, draft: { target: cur.id, arms: { shape: pick(SHAPE_IDS), division: pick(DIVISION_IDS), t1, t2, charge: pick(CHARGE_IDS.filter((c) => c !== 'none')), t3: pick(metals.filter((m) => m !== t2).concat(metals)), motto } } });
    },
    'arms-reset': (el, ctx) => ctx.set({ draft: null }),
    'arms-svg': (el, ctx) => {
      const list = targets(ctx);
      const cur = pickTarget(ctx, list);
      const a = normalize(ctx.ui.draft?.target === cur.id ? ctx.ui.draft.arms : cur.arms || DEFAULT_ARMS);
      download(`${fileName(cur.name)}.svg`, new Blob([armsSvg(a, { id: 'x', title: cur.name, size: 600 })], { type: 'image/svg+xml' }));
    },
    'arms-png': async (el, ctx) => {
      const list = targets(ctx);
      const cur = pickTarget(ctx, list);
      const a = normalize(ctx.ui.draft?.target === cur.id ? ctx.ui.draft.arms : cur.arms || DEFAULT_ARMS);
      const svg = armsSvg(a, { id: 'x', title: cur.name, size: 600 });
      const h = a.motto ? 852 : 720;
      const im = new Image();
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await im.decode();
      const c = document.createElement('canvas');
      c.width = 600; c.height = h;
      c.getContext('2d').drawImage(im, 0, 0, 600, h);
      await new Promise((res) => c.toBlob((b) => { if (b) download(`${fileName(cur.name)}.png`, b); res(); }, 'image/png'));
    },
  },
  forms: {
    'arms-save': async (form, ctx) => {
      const list = targets(ctx);
      const cur = pickTarget(ctx, list);
      if (!cur?.canEdit) return;
      const arms = normalize({ ...(ctx.ui.draft?.target === cur.id ? ctx.ui.draft.arms : cur.arms || DEFAULT_ARMS), motto: form.querySelector('[name="motto"]')?.value || '' });
      if (cur.guild) {
        await ctx.api.patch(campKey(ctx), { settings: { arms } }, { queue: false, label: 'prefs' });
        ctx.store.invalidate(campKey(ctx), { exact: true });
        ctx.toast(ctx.t('mj.arms.savedGuild'), { type: 'ok' });
      } else {
        const ch = await ctx.api.get(ctx.path(`/characters/${cur.id}`));
        if (!ch.sheet) return;
        const prev = ch.sheet.arms || null;
        try {
          await ctx.api.put(ctx.path(`/characters/${cur.id}/sheet`), { sheet: { ...ch.sheet, arms }, ifVersion: ch.version, label: ctx.t('mj.arms.historyLabel') }, { queue: false, label: 'character' });
        } catch (e) { if (e.status === 409) { ctx.toast(ctx.t('mj.err.conflict'), { type: 'warn' }); ctx.store.invalidate(charsKey(ctx)); return; } throw e; }
        ctx.store.invalidate(charsKey(ctx));
        ctx.toast(ctx.t('mj.arms.savedChar', { name: cur.name }), { type: 'ok' });
        ctx.pushUndo(ctx.t('mj.arms.historyLabel'), async () => {
          const c2 = await ctx.api.get(ctx.path(`/characters/${cur.id}`));
          const sheet = { ...c2.sheet }; if (prev) sheet.arms = prev; else delete sheet.arms;
          await ctx.api.put(ctx.path(`/characters/${cur.id}/sheet`), { sheet, ifVersion: c2.version, label: ctx.t('mj.arms.historyLabel') }, { queue: false });
          ctx.store.invalidate(charsKey(ctx));
        });
      }
      ctx.set({ draft: null });
      ctx.play('ok');
    },
  },
};
