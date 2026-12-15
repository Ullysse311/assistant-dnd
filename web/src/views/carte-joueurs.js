/* 4.3 (chantier cartographes) : « Carte des joueurs ». Ce dont la table se souvient, tracé de mémoire par les membres
   par-dessus une carte : la carte du MJ (montrée en pâle telle que la table la voit, jamais modifiée) ou une carte des
   joueurs seule (entrée `map` avec data.joueurs : parchemin vierge ou image déposée, quand le MJ dessine sur papier).
   Repères (point, nom, note) et tracés à main levée (rivière, chemin, autre), signés, datés, sûrs ou incertains ; deux
   souvenirs différents restent côte à côte. Chacun corrige ou retire les siens ; le MJ ou un organisateur retire un
   élément déplacé et masque le calque d'un geste. Une écriture par geste (POST …/entries/:id/calque ; droits côté
   serveur : services/calque.js) ; les autres sont rafraîchis par le temps réel (avis `calque`, projeté pour chacun).
   Téléphone d'abord : un doigt trace, deux doigts déplacent et zooment (scène commune _carte-stage.js, cadre
   data-cth="cj"). Écran à part, chargé à la demande : la vue Carte, déjà lourde, n'en porte qu'un lien. */
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { esc } from '../core/util.js';
import { isGm, canCreate, head, skel, errBox, emptyBox, assetUrl, uploadFile, imageSize, MAX_MB, pzTools } from './_mj.js';
import { installStage, stStyle, stState, stZoom, stReset, stPan, stFocus, boite } from './_carte-stage.js';
import { modelOf } from './_carte-modele.js';
import { moteurCarte } from './_carte-moteur-pont.js';
import { alleger } from '../core/alleger.js';
import { projectMapData } from '../../../shared/mapdata.js';
import { simplifierTrace, GENRES_TRACE, CALQUE } from '../../../shared/calque.js';
import { initiales, pts100, milieu, cartesJoueurs, longueurPx, traceProche, centreRelatif, inverse } from './_carte-joueurs-logic.js';

const mapsKey = (ctx) => ctx.path('/entries?type=map&limit=50&full=1');
const calqueKey = (ctx, id) => ctx.path(`/entries/${id}/calque`);
const stageId = (id) => `cj-${id}`;
const pct = (v) => `${(v * 100).toFixed(2)}%`;
const cartesDe = (ctx, items) => cartesJoueurs(items, ctx.route.id);
function carteCourante(ctx, maps) {
  if (ctx.route.id && ctx.route.id !== ctx.ui.routeId) Object.assign(ctx.ui, { routeId: ctx.route.id, mapId: ctx.route.id, sel: null, deplace: null, retrace: null });
  const id = ctx.ui.mapId || ctx.route.id;
  return maps.find((m) => m.id === id) || maps.find((m) => m.data?.joueurs === true) || maps[0] || null;
}
const carteActive = (ctx) => (ctx?.view?.id === 'carte-joueurs' ? carteCourante(ctx, cartesDe(ctx, ctx.store.get(mapsKey(ctx))?.items || [])) : null);
const calqueDe = (ctx, map) => (map ? ctx.store.get(calqueKey(ctx, map.id)) || null : null);
/** Outil en cours : « voir » pour qui ne trace pas. */
const outilDe = (ctx, d) => (d?.canWrite ? ctx.ui.outil || 'voir' : 'voir');

// ------------------------------------------------------------ écritures (une par geste)
async function envoyer(ctx, map, body) {
  try {
    const res = await ctx.api.post(calqueKey(ctx, map.id), body, { queue: false });
    ctx.store.set(calqueKey(ctx, map.id), res);
    return res;
  } catch (e) {
    ctx.toast(e.message, { type: 'warn' });
    return null;
  }
}
/** Écriture suivie d'un message avec « Annuler » (le geste inverse, toujours une écriture du même membre). avant :
 *  l'élément tel qu'il était (correction). */
async function geste(ctx, map, body, okKey, avant = null, patch = {}) {
  const res = await envoyer(ctx, map, body);
  if (!res) return null;
  if (Object.keys(patch).length || res.item) ctx.set({ ...patch, ...(patch.sel === undefined && res.item ? { sel: res.item } : {}) });
  const inv = inverse(body, res, avant);
  ctx.toast(ctx.t(okKey), { type: 'ok', ...(inv ? { action: { label: ctx.t('mj.undo'), run: () => envoyer(ctx, map, inv).then((r) => r && (inv.op === 'restore' ? ctx.toast(ctx.t('cj.ok.restore'), { type: 'ok' }) : ctx.set({ sel: inv.op === 'remove' ? null : ctx.ui.sel }))) } } : {}) });
  return res;
}

/** Formulaire d'un repère (nouveau ou corrigé) ou d'un tracé corrigé. */
function formElement(ctx, e = null, k = 'p') {
  const trace = (e?.k || k) === 't';
  return ctx.form({
    title: ctx.t(e ? (trace ? 'cj.t.edit' : 'cj.p.edit') : 'cj.p.new'), ok: e ? ctx.t('ui.save') : ctx.t('cj.f.ok'),
    fields: [
      { id: 'nom', label: ctx.t(trace ? 'cj.f.nomT' : 'cj.f.nom'), required: !trace, maxlength: CALQUE.nom, value: e?.nom || '', placeholder: ctx.t('cj.f.nomPh'), autofocus: true, full: true },
      ...(trace ? [{ id: 'g', label: ctx.t('cj.genre'), type: 'seg', options: GENRES_TRACE.map((g) => [g, ctx.t(`cj.g.${g}`)]), value: e?.g || 'autre', full: true }] : []),
      { id: 'note', label: ctx.t('cj.f.note'), type: 'textarea', rows: 3, maxlength: CALQUE.note, value: e?.note || '', placeholder: ctx.t('cj.f.notePh'), full: true },
      { id: 'sur', label: ctx.t('cj.certitude'), type: 'seg', options: [['1', ctx.t('cj.sur')], ['0', ctx.t('cj.incertain')]], value: e ? (e.sur ? '1' : '0') : ctx.ui.sur || '1', full: true },
    ],
  });
}
async function nouveauRepere(ctx, map, pt) {
  const v = await formElement(ctx);
  if (!v) return;
  await geste(ctx, map, { op: 'add', k: 'p', x: pt.x, y: pt.y, nom: v.nom, note: v.note, sur: v.sur !== '0' }, 'cj.ok.p');
}
async function corriger(ctx, map, e) {
  const v = await formElement(ctx, e);
  if (!v) return;
  await geste(ctx, map, { op: 'edit', id: e.id, nom: v.nom, note: v.note, sur: v.sur !== '0', ...(e.k === 't' ? { g: v.g } : {}) }, 'cj.ok.edit', e, { sel: e.id });
}
/** Tracé fini : simplifié, puis enregistré (nouveau, ou en remplacement d'un tracé que l'on retrace). */
async function finirTrace(ctx, map, pts, el) {
  const rect = el?.querySelector(':scope > .mj-pz-layer')?.getBoundingClientRect();
  if (pts.length < 2 || longueurPx(pts, rect?.width || 1, rect?.height || 1) < 10) { toucher(ctx, el, { x: pts[0][0], y: pts[0][1] }); return; }
  const net = simplifierTrace(pts, 0.0015);
  const d = calqueDe(ctx, map);
  const ancien = ctx.ui.retrace ? d?.calque.items.find((e) => e.id === ctx.ui.retrace) : null;
  if (ancien) {
    await geste(ctx, map, { op: 'edit', id: ancien.id, pts: net }, 'cj.ok.redraw', ancien, { sel: ancien.id, retrace: null });
    return;
  }
  await geste(ctx, map, { op: 'add', k: 't', g: GENRES_TRACE.includes(ctx.ui.genre) ? ctx.ui.genre : 'riviere', sur: ctx.ui.sur !== '0', pts: net }, 'cj.ok.t');
}
/** Toucher sur la carte : déplacer le repère choisi, poser un repère, ou lire le tracé touché. */
function toucher(ctx, el, pt) {
  const map = carteActive(ctx);
  const d = calqueDe(ctx, map);
  if (!map || !d) return;
  const dep = ctx.ui.deplace && d.calque.items.find((e) => e.id === ctx.ui.deplace);
  if (dep && d.canWrite) {
    geste(ctx, map, { op: 'edit', id: dep.id, x: pt.x, y: pt.y }, 'cj.ok.move', dep, { sel: dep.id, deplace: null });
    return;
  }
  if (outilDe(ctx, d) === 'p') { nouveauRepere(ctx, map, pt); return; }
  const r = el?.querySelector(':scope > .mj-pz-layer')?.getBoundingClientRect();
  ctx.set({ sel: traceProche(d.calque.items, pt, r?.width || 0, r?.height || 0)?.id || null });
}

// ------------------------------------------------------------ gestes de la scène (un doigt trace, deux déplacent)
const TRAIT = { pts: null, map: '' };
function brouillon(el) {
  const pl = el?.querySelector('.cj-brouillon');
  if (pl) pl.setAttribute('points', TRAIT.pts ? pts100(TRAIT.pts) : '');
}
installStage({
  kind(ctx) {
    const map = carteActive(ctx);
    const d = calqueDe(ctx, map);
    if (!d) return null;
    return d.canWrite && (outilDe(ctx, d) === 't' || ctx.ui.retrace) ? 'paint' : 'tap';
  },
  start(ctx, el, pt) { TRAIT.pts = [[pt.x, pt.y]]; TRAIT.map = carteActive(ctx)?.id || ''; brouillon(el); },
  move(ctx, el, pt) {
    const der = TRAIT.pts?.[TRAIT.pts.length - 1];
    if (!der || TRAIT.pts.length >= 4000 || Math.hypot(pt.x - der[0], pt.y - der[1]) < 0.001) return;
    TRAIT.pts.push([pt.x, pt.y]);
    brouillon(el);
  },
  end(ctx, el, pt) {
    const pts = TRAIT.pts;
    const map = carteActive(ctx);
    TRAIT.pts = null;
    if (pts && map && map.id === TRAIT.map) {
      const der = pts[pts.length - 1];
      if (Math.hypot(pt.x - der[0], pt.y - der[1]) >= 0.001) pts.push([pt.x, pt.y]);
      finirTrace(ctx, map, pts, el).finally(() => brouillon(el));
    } else brouillon(el);
  },
  cancel(ctx, el) { TRAIT.pts = null; brouillon(el); },
  tap(ctx, el, pt) { toucher(ctx, el, pt); },
  grab() { return false; },
}, 'cj');

// temps réel : chacun reçoit le calque tel qu'il le voit (masqué : rien d'autre que le masque)
api.events.on((evt) => {
  if (evt?.kind !== 'calque' || !evt.cid || !evt.id) return;
  const key = `/api/campaigns/${evt.cid}/entries/${evt.id}/calque`;
  if (typeof evt.seq === 'number' && !evt.replay && evt.item && typeof evt.item === 'object') store.set(key, evt.item);
  else store.invalidate(key, { exact: true });
});

// ------------------------------------------------------------ affichage
/** Fond : la carte du MJ telle que la table la voit (en pâle), ou le fond d'une carte des joueurs seule. */
function fond(ctx, map) {
  const joueurs = map.data?.joueurs === true;
  const data = !joueurs && (map.mine || isGm(ctx)) ? projectMapData(map.data || {}) : map.data || {};
  const m = modelOf({ ...map, id: `cj-${map.id}`, data });
  const W = m ? m.width : Number(data.width) || 1200, H = m ? m.height : Number(data.height) || 900;
  const M = m ? moteurCarte() : null;
  const img = data.image ? `<img src="${esc(assetUrl(ctx, data.image))}" alt="" draggable="false" decoding="async">` : '';
  const dessin = M ? M.mapSvg(m, { key: `cj-${map.id}`, view: 'player', overlay: !!data.image, showGm: false, attrs: 'aria-hidden="true" focusable="false"', t: ctx.t, lang: ctx.lang })
    : !m && !img ? `<svg class="cj-parchemin" viewBox="0 0 100 ${Math.round((100 * H) / W)}" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="cj-grille" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="currentColor" stroke-width=".25"/></pattern></defs><rect width="100%" height="100%" fill="url(#cj-grille)"/></svg>` : '';
  return { html: `<div class="cj-fond${joueurs ? '' : ' cj-pale'}">${img}${dessin}</div>`, W, H, attente: !!m && !M };
}

function scene(ctx, map, d, outil) {
  const id = stageId(map.id);
  const st = stState(id);
  st.t = 0; st.r = 0; // jamais en relief : on trace à plat
  const items = d.calque.items;
  const me = ctx.me?.id;
  const sel = ctx.ui.sel;
  const f = fond(ctx, map);
  const traces = items.filter((e) => e.k === 't').map((e) => `<g class="cj-tr cj-g-${esc(e.g)}${e.sur ? '' : ' cj-doute'}${e.id === sel ? ' cj-sel' : ''}"><polyline class="cj-halo" points="${pts100(e.pts)}" vector-effect="non-scaling-stroke"/><polyline class="cj-ligne" points="${pts100(e.pts)}" vector-effect="non-scaling-stroke"/></g>`).join('');
  const signes = items.filter((e) => e.k === 't').map((e) => { const [x, y] = milieu(e); return `<span class="cj-sig${e.id === sel ? ' cj-sel' : ''}" style="left:${pct(x)};top:${pct(y)}" aria-hidden="true">${esc(initiales(d.auteurs[e.by]))}</span>`; }).join('');
  const reperes = items.filter((e) => e.k === 'p').map((e) => {
    const qui = d.auteurs[e.by] || '?';
    const label = `${e.nom || ''} — ${ctx.t('cj.par', { name: qui })}${e.sur ? '' : ` (${ctx.t('cj.incertain').toLowerCase()})`}`;
    return `<button type="button" class="cj-rep${e.by === me ? ' cj-mien' : ''}${e.sur ? '' : ' cj-doute'}${e.id === sel ? ' cj-sel' : ''}" style="left:${pct(e.x)};top:${pct(e.y)}" data-a="cj-sel" data-id="${esc(e.id)}" aria-label="${esc(label)}" aria-pressed="${e.id === sel}"><span aria-hidden="true">${esc(initiales(qui))}</span></button><span class="cj-nom" style="left:${pct(e.x)};top:${pct(e.y)}" aria-hidden="true">${esc(e.nom || '')}</span>`;
  }).join('');
  const draft = TRAIT.pts && TRAIT.map === map.id ? pts100(TRAIT.pts) : '';
  const nb = { p: items.filter((e) => e.k === 'p').length, t: items.filter((e) => e.k === 't').length };
  const vise = outil !== 'voir' || ctx.ui.deplace || ctx.ui.retrace;
  return `<div class="cj-scene" data-key="cj-scene-${esc(map.id)}">
    <div class="ct-pz cj-pz${outil === 't' || ctx.ui.retrace ? ' cj-trace' : ''}${vise ? ' tool-paint' : ''}" data-ct="${esc(id)}" data-cth="cj" tabindex="0" data-keys="cj" role="application" aria-roledescription="${ctx.th('cj.roledesc')}" aria-label="${ctx.th('cj.stage', { title: map.title })}" aria-describedby="cj-desc"${f.attente ? ' aria-busy="true"' : ''} style="aspect-ratio:${f.W} / ${f.H};width:min(100%, calc(var(--ct-h, 72vh) * ${(f.W / f.H).toFixed(4)}))">
      <div class="mj-pz-layer" style="${stStyle(id)}">${f.html}<svg class="cj-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${traces}<polyline class="cj-brouillon" points="${draft}" vector-effect="non-scaling-stroke"/></svg>${signes}${reperes}</div>
    </div><p class="sr" id="cj-desc">${ctx.th('cj.desc', nb)}</p></div>`;
}

function barre(ctx, d, outil) {
  const { th, icon } = ctx;
  const seg = (nom, val, label, opts) => `<span class="seg sm" role="radiogroup" aria-label="${th(label)}">${opts.map(([v, k, ic]) => `<label><input type="radio" name="cj-${nom}" value="${v}" data-a="cj-${nom}"${v === val ? ' checked' : ''}><span>${ic ? icon(ic) : ''}${th(k)}</span></label>`).join('')}</span>`;
  if (!d.canWrite) return d.calque.masque ? '' : `<p class="hint" data-key="cj-hint">${th('cj.hint.lecture')}</p>`;
  const opts = outil === 't' ? seg('genre', GENRES_TRACE.includes(ctx.ui.genre) ? ctx.ui.genre : 'riviere', 'cj.genre', GENRES_TRACE.map((g) => [g, `cj.g.${g}`])) : '';
  const sur = outil !== 'voir' ? seg('sur', ctx.ui.sur === '0' ? '0' : '1', 'cj.certitude', [['1', 'cj.sur'], ['0', 'cj.incertain']]) : '';
  const centre = outil === 'p' ? `<button type="button" class="btn sm ghost" data-a="cj-centre">${icon('plus')}<span>${th('cj.centre')}</span></button>` : '';
  const mode = ctx.ui.deplace ? 'cj.hint.deplace' : ctx.ui.retrace ? 'cj.hint.retrace' : `cj.hint.${outil}`;
  const stop = ctx.ui.deplace || ctx.ui.retrace ? `<button type="button" class="btn sm" data-a="cj-stop">${th('cj.stop')}</button>` : '';
  return `<div class="cj-barre" data-key="cj-barre"><div class="row">${seg('outil', outil, 'cj.outils', [['voir', 'cj.outil.voir', 'eye'], ['p', 'cj.outil.p', 'pin'], ['t', 'cj.outil.t', 'feather']])}</div>
    ${opts || sur || centre ? `<div class="row">${opts}${sur}${centre}</div>` : ''}
    <p class="hint cj-hint" data-key="cj-hint" aria-live="polite">${th(mode)}</p>${stop ? `<div class="row">${stop}</div>` : ''}</div>`;
}

const legende = (ctx) => `<p class="small cj-leg" data-key="cj-leg"><b>${ctx.th('cj.legende')}</b> ${GENRES_TRACE.map((g) => `<span class="cj-leg-i"><i class="cj-trait cj-g-${g}" aria-hidden="true"></i>${ctx.th(`cj.g.${g}`)}</span>`).join('')}<span class="cj-leg-i"><i class="cj-trait cj-doute" aria-hidden="true"></i>${ctx.th('cj.leg.doute')}</span></p>`;

function detail(ctx, d, e) {
  if (!e) return '';
  const { th, icon } = ctx;
  const mien = e.by === ctx.me?.id && d.canWrite;
  const quoi = th(e.k === 'p' ? 'cj.k.p' : `cj.g.${e.g}`);
  const b = (a, ic, k) => `<button type="button" class="btn sm" data-a="${a}" data-id="${esc(e.id)}">${icon(ic)}<span>${th(k)}</span></button>`;
  const btns = [mien ? b('cj-corriger', 'edit', 'cj.corriger') : '', mien ? b(e.k === 'p' ? 'cj-deplacer' : 'cj-retracer', e.k === 'p' ? 'pin' : 'feather', e.k === 'p' ? 'cj.deplacer' : 'cj.retracer') : '',
    mien || d.canModerate ? b('cj-retirer', 'trash', 'cj.retirer') : ''].join('');
  return `<section class="card cj-detail" data-key="cj-detail" aria-labelledby="cj-detail-h">
    <div class="row between"><h2 class="cj-h2" id="cj-detail-h">${quoi}${e.nom ? ` · ${esc(e.nom)}` : ''}</h2><button type="button" class="iconbtn" data-a="cj-fermer" aria-label="${th('ui.close')}">${icon('x')}</button></div>
    <p class="small">${th('cj.signe', { name: d.auteurs[e.by] || '?', when: ctx.fmtRel(e.at) })}${e.maj ? ` · ${th('cj.corrige', { when: ctx.fmtRel(e.maj) })}` : ''} · <span class="cj-pill${e.sur ? '' : ' cj-doute'}">${th(e.sur ? 'cj.sur' : 'cj.incertain')}</span></p>
    ${e.note ? `<p class="cj-note">${esc(e.note)}</p>` : ''}${btns ? `<div class="row">${btns}</div>` : ''}</section>`;
}

function liste(ctx, d) {
  const { th } = ctx;
  const items = d.calque.items.slice().sort((a, b) => String(b.maj || b.at).localeCompare(String(a.maj || a.at)));
  if (d.calque.masque && !d.canModerate) return ''; // masquée : le bandeau le dit déjà
  if (!items.length) return `<p class="muted cj-vide" data-key="cj-vide">${th('cj.liste.vide')}</p>`;
  const n = { p: items.filter((e) => e.k === 'p').length, t: items.filter((e) => e.k === 't').length, a: new Set(items.map((e) => e.by)).size };
  return `<section class="cj-liste" data-key="cj-liste" aria-labelledby="cj-liste-h"><h2 class="cj-h2" id="cj-liste-h">${th('cj.liste')}</h2><p class="small muted">${th('cj.compte', n)}</p>
    <ul>${items.map((e) => `<li><button type="button" class="cj-li${e.id === ctx.ui.sel ? ' cj-sel' : ''}" data-a="cj-sel" data-id="${esc(e.id)}" data-focus="1" aria-pressed="${e.id === ctx.ui.sel}"><i class="cj-trait cj-g-${e.k === 'p' ? 'p' : esc(e.g)}${e.sur ? '' : ' cj-doute'}" aria-hidden="true"></i><span><b>${e.nom ? esc(e.nom) : th(`cj.g.${e.g}`)}</b><small>${th(e.k === 'p' ? 'cj.k.p' : `cj.g.${e.g}`)} · ${th('cj.par', { name: d.auteurs[e.by] || '?' })}${e.sur ? '' : ` · ${th('cj.incertain')}`}</small></span></button></li>`).join('')}</ul></section>`;
}

function render(ctx) {
  const { th, icon } = ctx;
  const q = ctx.use(mapsKey(ctx));
  const tools = canCreate(ctx) ? `<button type="button" class="btn primary" data-a="cj-new">${icon('plus')}<span>${th('cj.new')}</span></button>` : '';
  const h = head(ctx, 'cj.title', 'cj.intro', tools, 'map');
  if (!q.data && q.loading) return h + skel(2);
  if (!q.data && q.error) return h + errBox(ctx, q.error);
  const maps = cartesDe(ctx, q.data?.items || []);
  const map = carteCourante(ctx, maps);
  if (!map) return h + emptyBox(ctx, 'cj.empty', tools);
  const picker = maps.length > 1 ? `<label class="sr" for="cj-pick">${th('cj.choose')}</label><select id="cj-pick" class="cj-pick" data-a="cj-pick">${maps.map((m) => `<option value="${esc(m.id)}"${m.id === map.id ? ' selected' : ''}>${m.data?.joueurs ? th('cj.opt.joueurs', { title: m.title }) : esc(m.title)}</option>`).join('')}</select>` : '';
  const cq = ctx.use(calqueKey(ctx, map.id));
  const d = cq.data;
  const masque = !!d?.calque?.masque;
  const mod = d?.canModerate && !ctx.campaign?.archivedAt ? `<button type="button" class="btn sm" data-a="cj-masque" aria-pressed="${masque}">${icon(masque ? 'eye' : 'eyeoff')}<span>${th(masque ? 'cj.montrer' : 'cj.masquer')}</span></button>` : '';
  const gm = map.data?.joueurs ? '' : `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: map.id }))}">${icon('map')}<span>${th('cj.gmMap')}</span></a>`;
  const tete = `<div class="row between cj-tete" data-key="cj-tete"><div class="row">${picker}<h2 class="mj-h2">${esc(map.title)}</h2></div><div class="row">${gm}${mod}</div></div>`;
  if (!d && cq.loading) return h + tete + skel(2);
  if (!d && cq.error) return h + tete + errBox(ctx, cq.error);
  if (!d) return h + tete;
  const outil = outilDe(ctx, d);
  const items = d.calque.items;
  if (ctx.ui.sel && !items.some((e) => e.id === ctx.ui.sel)) ctx.ui.sel = null;
  const sel = items.find((e) => e.id === ctx.ui.sel) || null;
  const banniere = masque ? `<div class="banner warn" role="status" data-key="cj-masque">${icon('eyeoff')}<span>${th(d.canModerate ? 'cj.masque.bannerMod' : 'cj.masque.banner')}</span></div>` : '';
  // la carte d'abord (téléphone : visible sans défiler), les outils juste dessous, sous le pouce ; au PC, à côté
  return `${h}${tete}${banniere}<div class="cj-corps" data-key="cj-corps">
    <div class="cj-col" data-key="cj-col"><div class="row between cj-zoom" data-key="cj-zoom">${pzTools(ctx, stageId(map.id))}</div>${scene(ctx, map, d, outil)}</div>
    <div class="cj-cote" data-key="cj-cote">${barre(ctx, d, outil)}${masque && !d.canModerate ? '' : legende(ctx)}${detail(ctx, d, sel)}${liste(ctx, d)}</div></div>`;
}

/** Nouvelle carte des joueurs : parchemin vierge ou image déposée (visible de toute la table, qui y trace). */
async function nouvelleCarte(ctx) {
  const v = await ctx.form({
    title: ctx.t('cj.new'), ok: ctx.t('cj.new.ok'), intro: `<p class="hint">${ctx.th('cj.new.hint')}</p>`,
    fields: [
      { id: 'title', label: ctx.t('cj.new.nom'), required: true, maxlength: 160, placeholder: ctx.t('cj.new.nomPh'), autofocus: true, full: true },
      { id: 'fond', label: ctx.t('cj.new.fond'), type: 'seg', options: [['vierge', ctx.t('cj.new.vierge')], ['image', ctx.t('cj.new.image')]], value: 'vierge', full: true },
    ],
    onMount: (s) => {
      const form = s.el.querySelector('form');
      const champ = document.createElement('div');
      champ.className = 'field full';
      champ.hidden = true;
      champ.innerHTML = `<label for="cj-fichier">${ctx.th('cj.new.fichier')}</label><input id="cj-fichier" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"><span class="hint">${ctx.th('mj.map.imageHint', { n: MAX_MB })}</span>`;
      form.querySelector('.form-err')?.before(champ);
      form.addEventListener('change', () => { champ.hidden = form.querySelector('input[name="fond"]:checked')?.value !== 'image'; });
      NOUVELLE.input = champ.querySelector('input');
    },
    validate: (x) => (x.fond === 'image' && !NOUVELLE.input?.files?.[0] ? ctx.t('cj.new.sansImage') : ''),
  });
  const choisi = v?.fond === 'image' ? NOUVELLE.input?.files?.[0] || null : null;
  NOUVELLE.input = null;
  if (!v) return;
  const data = { joueurs: true, width: 1200, height: 900 };
  try {
    if (choisi) {
      const file = (await alleger(choisi, 'carte')).file;
      if (file.size > MAX_MB * 1024 * 1024) { ctx.toast(ctx.t('mj.doc.tooBig', { n: MAX_MB }), { type: 'warn' }); return; }
      const size = await imageSize(file);
      const a = await uploadFile(ctx, file, 'group');
      Object.assign(data, { image: a.id }, size || {});
    }
    const e = await ctx.api.post(ctx.path('/entries'), { type: 'map', title: v.title, visibility: 'group', data }, { queue: false, label: 'note' });
    ctx.store.invalidate(mapsKey(ctx), { exact: true });
    ctx.toast(ctx.t('cj.new.done'), { type: 'ok' });
    ctx.go(ctx.href({ cid: ctx.cid, view: 'carte-joueurs', id: e.id }));
  } catch (err) { ctx.toast(err.message, { type: 'warn' }); }
}
const NOUVELLE = { input: /** @type {HTMLInputElement|null} */ (null) };

/** Point au centre de ce que montre la scène (pose d'un repère au clavier). */
function centreVue(map) {
  const id = stageId(map.id);
  const el = document.querySelector(`.ct-pz[data-ct="${CSS.escape(id)}"]`);
  if (!el) return { x: 0.5, y: 0.5 };
  return centreRelatif(boite(el), stState(id));
}
const elementDe = (ctx, el) => { const map = carteActive(ctx); const e = calqueDe(ctx, map)?.calque.items.find((x) => x.id === el.dataset.id); return e ? { map, e } : null; };

// 4.3 : écran chargé à la demande, hors du menu (on y entre depuis la carte : bouton « Carte des joueurs »)
export const lazy = { id: 'carte-joueurs', title: 'cj.title', icon: 'map', nav: false };
export default {
  ...lazy,
  render,
  keys: {
    cj: (ev, el, ctx) => {
      const id = el.dataset.ct;
      const k = ev.key;
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (dirs[k]) { stPan(id, -dirs[k][0] * 50, -dirs[k][1] * 50); return true; }
      if (k === '+' || k === '=') { stZoom(id, 1.25); return true; }
      if (k === '-' || k === '_') { stZoom(id, 1 / 1.25); return true; }
      if (k === '0') { stReset(id); return true; }
      if (k === 'Escape' && (ctx.ui.sel || ctx.ui.deplace || ctx.ui.retrace)) { ctx.set({ sel: null, deplace: null, retrace: null }); return true; }
      return false;
    },
  },
  actions: {
    'mj-pz': (el) => { const id = el.dataset.pzId; if (el.dataset.op === 'in') stZoom(id, 1.4); else if (el.dataset.op === 'out') stZoom(id, 1 / 1.4); else stReset(id); },
    'cj-pick': (el, ctx) => ctx.go(ctx.href({ cid: ctx.cid, view: 'carte-joueurs', id: el.value })),
    'cj-outil': (el, ctx) => ctx.set({ outil: el.value, deplace: null, retrace: null }),
    'cj-genre': (el, ctx) => ctx.set({ genre: el.value }),
    'cj-sur': (el, ctx) => ctx.set({ sur: el.value }),
    'cj-new': (el, ctx) => nouvelleCarte(ctx),
    'cj-stop': (el, ctx) => ctx.set({ deplace: null, retrace: null }),
    'cj-fermer': (el, ctx) => ctx.set({ sel: null, deplace: null, retrace: null }),
    'cj-centre': (el, ctx) => { const map = carteActive(ctx); if (map) nouveauRepere(ctx, map, centreVue(map)); },
    'cj-sel': (el, ctx) => {
      const x = elementDe(ctx, el);
      if (!x) return;
      // un repère touché pendant « Déplacer » : c'est l'endroit visé qui compte, pas le repère
      ctx.set({ sel: x.e.id });
      if (el.dataset.focus) { const [fx, fy] = x.e.k === 'p' ? [x.e.x, x.e.y] : milieu(x.e); stFocus(stageId(x.map.id), fx, fy, 1.5); }
    },
    'cj-corriger': (el, ctx) => { const x = elementDe(ctx, el); if (x) corriger(ctx, x.map, x.e); },
    'cj-deplacer': (el, ctx) => { const x = elementDe(ctx, el); if (x) ctx.set({ deplace: x.e.id, retrace: null }); },
    'cj-retracer': (el, ctx) => { const x = elementDe(ctx, el); if (x) ctx.set({ retrace: x.e.id, deplace: null }); },
    'cj-retirer': (el, ctx) => { const x = elementDe(ctx, el); if (x) geste(ctx, x.map, { op: 'remove', id: x.e.id }, 'cj.ok.remove', null, { sel: null }); },
    'cj-masque': (el, ctx) => {
      const map = carteActive(ctx);
      const on = !calqueDe(ctx, map)?.calque.masque;
      if (map) geste(ctx, map, { op: 'mask', on }, on ? 'cj.masque.on' : 'cj.masque.off');
    },
  },
};
