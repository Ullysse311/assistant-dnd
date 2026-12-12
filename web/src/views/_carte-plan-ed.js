/* 4.0 (chantier plans-lieux) : éditeur des plans de bâtiments dans l'écran Carte — options des outils (ouverture,
   objet, sol), carte de l'objet choisi (tourner, nommer, secret, lumière, escalier relié), étages d'un bâtiment
   (barre des étages, « Ajouter un étage ») et import d'un fichier Universal VTT (.dd2vtt, .uvtt, .df2vtt) dans la feuille
   « Nouvelle carte ». La donnée et ses bornes : shared/plan.js et shared/uvtt.js ; le serveur revérifie tout. */
import { esc } from '../core/util.js';
import { getLang } from '../core/i18n.js';
import { MOBILIER, MOBILIER_CATS, SOL_IDS, MOBILIER_IDS, itemLight, encodePlan, emptyPlan, itemBox as itemBoxOf } from '../../../shared/plan.js';
import { parseUvtt, readUvttText, UvttError, UVTT_EXT } from '../../../shared/uvtt.js';
import { gridInfo, rleEncode } from '../../../shared/mapdata.js';
import { ED } from './_carte-editeur-pont.js'; // 4.0 (poids-2) : éditeur chargé au geste (ici, toujours ouvert avant)

/** Nom d'un objet du plan : son nom donné, sinon le nom du modèle (en anglais, ou anglais puis français). */
export const itemName = (ctx, it) => esc(it?.nom || objName(ctx, it?.t));
// le mobilier n'est pas un terme de jeu : son nom suit la langue de l'interface
const objName = (ctx, t) => { const d = MOBILIER[t]; return d ? (getLang() === 'en' ? d.en : d.fr) : String(t || ''); };

/** Options de l'outil du bâtiment choisi (ouverture, objet, sol). */
export function toolOpts(ctx, tool) {
  if (!tool?.plan) return '';
  const { th } = ctx;
  if (tool.plan === 'door') {
    const cur = ED.OPENINGS.includes(ctx.ui.opening) ? ctx.ui.opening : 'd';
    return `<fieldset class="ct-seg"><legend class="sr">${th('plan.opening')}</legend><div class="seg" role="radiogroup" aria-label="${th('plan.opening')}">${ED.OPENINGS.map((c) => `<label><input type="radio" name="pl-opening" value="${c}" data-a="pl-opening"${c === cur ? ' checked' : ''}><span>${th('plan.door.kind.' + c)}</span></label>`).join('')}</div></fieldset>`;
  }
  if (tool.plan === 'item') {
    const cur = MOBILIER[ctx.ui.furn] ? ctx.ui.furn : 'table';
    const groups = MOBILIER_CATS.map((cat) => `<optgroup label="${th('plan.cat.' + cat)}">${MOBILIER_IDS.filter((id) => MOBILIER[id].cat === cat).sort((a, b) => objName(ctx, a).localeCompare(objName(ctx, b))).map((id) => `<option value="${id}"${id === cur ? ' selected' : ''}>${esc(objName(ctx, id))}</option>`).join('')}</optgroup>`).join('');
    return `<div class="ct-symrow"><label for="pl-furn">${th('plan.furn')}</label><select id="pl-furn" data-a="pl-furn">${groups}</select><svg class="vis-ico pl-furn-ico" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><use href="/icones/${esc(MOBILIER[cur].icone)}.svg#i"></use></svg></div>`;
  }
  if (tool.plan === 'sol') {
    const cur = SOL_IDS.includes(ctx.ui.sol) ? ctx.ui.sol : 'parquet';
    return `<div class="ct-symrow"><label for="pl-sol">${th('plan.sol')}</label><select id="pl-sol" data-a="pl-sol">${SOL_IDS.map((id) => `<option value="${id}"${id === cur ? ' selected' : ''}>${th('plan.sol.' + id)}</option>`).join('')}</select></div>`;
  }
  return '';
}

/** Boutons propres à un objet choisi (tourner ; lumière d'une cheminée, d'un brasero…). */
export function itemActs(ctx, it) {
  const { th, icon } = ctx;
  const lum = MOBILIER[it.t]?.lum ? `<button type="button" class="btn sm" data-a="pl-light" aria-pressed="${!it.off}">${icon('flame')}<span>${th(it.off ? 'plan.item.lightOn' : 'plan.item.lightOff')}</span></button>` : '';
  return `<button type="button" class="btn sm" data-a="pl-rot">${icon('plRot')}<span>${th('plan.item.rotate')}</span></button>${lum}`;
}

/** Fiche d'un objet : nom, secret (MJ seulement), escalier relié à une autre carte (étage). Renvoie vrai si modifié. */
export async function itemForm(ctx, ed, it, maps) {
  const passage = MOBILIER[it.t]?.cat === 'passage';
  const v = await ctx.form({
    title: ctx.t('plan.item.edit', { name: objName(ctx, it.t) }),
    fields: [
      { id: 't', label: ctx.t('plan.furn'), type: 'select', value: it.t, options: MOBILIER_IDS.map((id) => [id, objName(ctx, id)]), full: true },
      { id: 'nom', label: ctx.t('plan.item.name'), maxlength: 60, value: it.nom || '', full: true, hint: ctx.t('plan.item.nameHint') },
      { id: 'gm', label: ctx.t('cartes.secret'), type: 'checkbox', value: !!it.gm, hint: ctx.t('plan.item.secretHint') },
      ...(passage ? [{ id: 'to', label: ctx.t('plan.item.to'), type: 'select', value: it.to || '', options: [['', ctx.t('plan.item.toNone')], ...maps.map((m) => [m.id, m.title])], full: true, hint: ctx.t('plan.item.toHint') }] : []),
    ],
    ok: ctx.t('ui.save'),
  });
  if (!v) return false;
  return ED.patchItem(ed, 'pitem', it.id, { t: MOBILIER[v.t] ? v.t : it.t, nom: String(v.nom || '').trim().slice(0, 60), gm: !!v.gm, ...(passage ? { to: v.to || '' } : {}) });
}

// ------------------------------------------------------------ étages
/** Cartes du même bâtiment (étage commun), rangées par niveau : [{ id, title, n, nom }]. */
export function floorsOf(maps, b) {
  if (!b) return [];
  return (maps || []).filter((x) => x?.data?.plan?.etage?.b === b).map((x) => ({ id: x.id, title: x.title, n: Number(x.data.plan.etage.n) || 0, nom: x.data.plan.etage.nom || '' })).sort((a, c) => a.n - c.n || a.title.localeCompare(c.title));
}
/** Nom d'un niveau : nom donné, sinon « Rez-de-chaussée », « Étage 1 », « Sous-sol 1 »… */
export const floorName = (ctx, f) => esc(f.nom || (f.n === 0 ? ctx.t('plan.floor.ground') : f.n > 0 ? ctx.t('plan.floor.up', { n: f.n }) : ctx.t('plan.floor.down', { n: -f.n })));
/** Barre des étages (mode « Voir » et éditeur) : un lien par étage du bâtiment que le lecteur peut lire. */
export function floorBar(ctx, map, maps) {
  const b = map?.data?.plan?.etage?.b;
  const list = floorsOf(maps, b);
  if (list.length < 2) return '';
  return `<nav class="row wrap pl-floors" data-key="pl-floors" aria-label="${ctx.th('plan.floors')}"><span class="small muted">${ctx.icon('plStairs')}${ctx.th('plan.floors')}</span>${list.map((f) => `<a class="btn sm${f.id === map.id ? ' primary' : ''}" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: f.id }))}"${f.id === map.id ? ' aria-current="page"' : ''} data-a="pl-floor" data-id="${esc(f.id)}" data-prevent="1">${floorName(ctx, f)}</a>`).join('')}</nav>`;
}
/** Boutons « Étage » de la palette du bâtiment (éditeur). */
export function etageBtns(ctx, map, ed) {
  const { th, icon } = ctx;
  const e = ed?.m?.plan?.etage;
  return `<button type="button" class="btn sm" data-a="pl-etage">${icon('plStairs')}<span>${e ? th('plan.floor.edit', { name: floorName(ctx, { n: e.n, nom: e.nom }) }) : th('plan.floor.set')}</span></button><button type="button" class="btn sm" data-a="pl-etage-new">${icon('plus')}<span>${th('plan.floor.add')}</span></button>`;
}

// ------------------------------------------------------------ Universal VTT
/** Message lisible d'une erreur d'import. */
export const uvttMessage = (ctx, e) => (e instanceof UvttError ? ctx.t('plan.uvtt.err.' + e.code, { detail: e.code === 'tooMany' ? ctx.t('plan.uvtt.what.' + e.detail) : '' }) : ctx.t('plan.uvtt.err.format'));
/** Extension acceptée par le champ fichier. */
export const UVTT_ACCEPT = [...UVTT_EXT, '.json'].join(',');
/**
 * Lit un fichier Universal VTT et prépare la carte : { file (image, Blob), data (grille, plan, dimensions), stats }.
 * L'image part ensuite par le service des fichiers (uploadFile), comme toute image de carte.
 */
export async function readUvttFile(file) {
  const text = await file.text();
  const r = parseUvtt(readUvttText(text));
  const bin = atob(r.image.base64);
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  const ext = r.image.mime === 'image/png' ? 'png' : r.image.mime === 'image/jpeg' ? 'jpg' : 'webp';
  const img = new File([bytes], `${String(file.name || 'carte').replace(/\.[^.]+$/, '')}.${ext}`, { type: r.image.mime });
  const g = gridInfo(r.grid);
  const plan = encodePlan({ ...emptyPlan(g), eh: r.plan.eh, ev: r.plan.ev, lights: r.plan.lights });
  const data = { width: r.width, height: r.height, grid: { ...r.grid, cells: rleEncode('_'.repeat(g.n)) }, ...(plan ? { plan } : {}) };
  return { file: img, data, stats: r.stats };
}

// ------------------------------------------------------------ actions
/** Actions du bâtiment (éditeur et mode « Voir »). env : { curMap, scheduleSave, flush, allMaps, create }. */
export function planActions(env) {
  const edOf = (ctx) => { const map = env.curMap(ctx); return map ? { map, ed: ED.peekEditor(map.id) } : {}; };
  return {
    'pl-opening': (el, ctx) => ctx.set({ opening: ED.OPENINGS.includes(el.value) ? el.value : 'd' }),
    'pl-furn': (el, ctx) => ctx.set({ furn: MOBILIER[el.value] ? el.value : 'table' }),
    'pl-sol': (el, ctx) => ctx.set({ sol: SOL_IDS.includes(el.value) ? el.value : 'parquet' }),
    'pl-rot': (el, ctx) => { const { map, ed } = edOf(ctx); const sel = ed && ED.selection(ed); if (sel?.t === 'pitem' && ED.rotateItem(ed, sel.item.id)) env.scheduleSave(ctx, map.id, 300); ctx.render(); },
    'pl-light': (el, ctx) => {
      const { map, ed } = edOf(ctx); const sel = ed && ED.selection(ed);
      if (sel?.t !== 'pitem' || !MOBILIER[sel.item.t]?.lum) return;
      if (ED.patchItem(ed, 'pitem', sel.item.id, { off: !!itemLight(sel.item) })) env.scheduleSave(ctx, map.id, 300);
      ctx.render();
    },
    'pl-floor': (el, ctx) => {
      const id = el.dataset.id; if (!id) return;
      const map = env.curMap(ctx);
      if (map?.id === id) return;
      if (map && ED.peekEditor(map.id)) env.flush(ctx, map.id);
      // même geste que le choix d'une carte dans la liste ; l'éditeur reste ouvert s'il l'était (palette du bâtiment)
      ctx.set({ mapId: id, sel: null, mode: '', draft: [], cell: null, calib: null, tok: null, bt: '', ruler: null, tplDraft: null });
    },
    'pl-etage': async (el, ctx) => {
      const { map, ed } = edOf(ctx); if (!ed) return;
      const e = ed.m.plan?.etage || null;
      const v = await ctx.form({
        title: ctx.t('plan.floor.title'),
        fields: [
          { id: 'n', label: ctx.t('plan.floor.level'), type: 'number', min: -9, max: 99, value: String(e?.n ?? 0), hint: ctx.t('plan.floor.levelHint') },
          { id: 'nom', label: ctx.t('plan.floor.name'), maxlength: 60, value: e?.nom || '', full: true },
        ],
        ok: ctx.t('ui.save'),
      });
      if (!v) return;
      const n = Math.max(-9, Math.min(99, Math.round(Number(v.n) || 0)));
      // 4.0 (lieux-batiments) : les autres clés de l'étage (genre du bâtiment généré, `bat`) restent
      const { nom: _nom, ...reste } = e || {};
      ED.setEtage(ed, { ...reste, b: e?.b || ED.newSmallId('b'), n, ...(String(v.nom || '').trim() ? { nom: String(v.nom).trim().slice(0, 60) } : {}) });
      env.scheduleSave(ctx, map.id, 100);
      ctx.render();
    },
    'pl-etage-new': async (el, ctx) => {
      const { map, ed } = edOf(ctx); if (!ed) return;
      const m = ed.m;
      // le bâtiment reçoit son identifiant (et cette carte son niveau) au premier étage ajouté
      let e = m.plan?.etage;
      if (!e) { ED.setEtage(ed, { b: ED.newSmallId('b'), n: 0 }); e = ed.m.plan.etage; env.scheduleSave(ctx, map.id, 50); }
      const floors = floorsOf(env.allMaps(ctx), e.b);
      const n = Math.max(e.n, ...floors.map((f) => f.n)) + 1;
      const g = { kind: 'square', cols: m.cols, rows: m.rows, cell: m.cell, ox: m.ox || 0, oy: m.oy || 0, cells: rleEncode('.'.repeat(m.n)) };
      const data = { grid: g, width: m.width, height: m.height, fog: m.fogOn ? { on: true, rev: rleEncode('h'.repeat(m.n)) } : { on: false }, plan: { v: 1, etage: { b: e.b, n } } };
      const title = `${map.title} · ${ctx.t('plan.floor.up', { n })}`.slice(0, 160);
      await env.flush(ctx, map.id);
      const created = await env.create(ctx, { title, visibility: map.visibility === 'group' ? 'group' : 'private', data });
      if (!created) return;
      ctx.toast(ctx.t('plan.floor.added', { title }), { type: 'ok' });
      ED.dropEditor(created.id);
      ED.editorOf(created);
      ctx.set({ mapId: created.id, sel: null, cell: null, ct: 'draw', pal: 'plan', tool: 'p-room' });
    },
  };
}

/** Objets de la case choisie (mode « Voir ») : leur nom, et « Prendre l'escalier » vers l'étage relié s'il est lisible. */
export function cellItems(ctx, m, i, maps) {
  const items = m?.plan?.items || [];
  if (!items.length || !(i >= 0 && i < m.n) || ctx.ui.ct) return '';
  const c = i % m.cols, r = (i - c) / m.cols;
  const here = items.filter((it) => { const b = itemBoxOf(it); return c >= b.c && c < b.c + b.w && r >= b.r && r < b.r + b.h; });
  if (!here.length) return '';
  const { th, icon } = ctx;
  return `<div class="row wrap pl-here" data-key="pl-here-${i}">${here.map((it) => {
    const to = it.to ? (maps || []).find((x) => x.id === it.to) : null;
    return `<span class="pill line">${itemName(ctx, it)}</span>${to ? `<button type="button" class="btn sm" data-a="pl-floor" data-id="${esc(to.id)}">${icon('plStairs')}<span>${th('plan.item.go', { title: to.title })}</span></button>` : ''}`;
  }).join('')}</div>`;
}
