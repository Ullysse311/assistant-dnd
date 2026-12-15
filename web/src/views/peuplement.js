/* 4.3 (plans-peuples) : « Peupler ce donjon », zones qui réagissent et « Remplir les Marches » (MJ). Écran chargé à la
   demande (#/c/<cid>/peuplement/<carte>), ouvert depuis la carte « Salles et pièges » d'une carte de souterrain ou la
   carte « Région » d'une carte d'extérieur (vue Carte). Rien n'est tiré dans le navigateur : les gabarits et les tirages
   restent sur le serveur (services/peuplement.js) ; cet écran montre le brouillon, envoie les corrections du MJ et
   « Ouvrir en jeu ».
   - Souterrain : tirage (milieu, langue, graine, contenu), brouillon salle par salle (texte à lire, note, rencontre et sa
     difficulté, piège, trésor ; retirer, changer les monstres, corriger les textes, laisser vide), ouverture en jeu ;
     zones des salles (brouillard, rencontre, écran de table, ambiance) armées une fois.
   - Région : lieux proposés sous le brouillard, cochés puis posés en repères cachés (rumeur, secret, rencontre). */
import { head, skel, errBox } from './_mj.js';
import { esc } from '../core/util.js';

const key = (ctx, id) => ctx.path(`/entries/${id}/peuplement`);
const mapKey = (ctx, id) => ctx.path(`/entries/${id}`);
const fail = (ctx, e) => ctx.toast(e.message, { type: 'warn' });
const CR = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };
const crText = (cr) => CR[cr] || String(cr ?? '—');
const roomName = (ctx, r, k) => r?.name || ctx.t('pp.roomN', { n: k + 1 });

/** Propositions de la région en cours (une carte à la fois) : { id, graine, nombre, lang, points, rumeurs, choix: Set }. */
let marches = null;

async function send(ctx, id, body, label = 'peuplement') {
  const res = await ctx.api.post(key(ctx, id), body, { queue: false, label });
  ctx.store.set(key(ctx, id), res);
  return res;
}

// ------------------------------------------------------------ souterrain : tirage et brouillon
function drawCard(ctx, d) {
  const { th, icon } = ctx;
  const b = d.brouillon;
  const ui = ctx.ui;
  const milieu = ui.ppMilieu || d.milieu;
  const lang = ui.ppLang || d.lang;
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${l}</option>`;
  const chk = (id, label) => `<label class="check"><input type="checkbox" id="pp-${id}"${ui['pp_' + id] === false ? '' : ' checked'} data-a="pp-opt" data-k="${id}"><span>${th(label)}</span></label>`;
  return `<section class="card pp-card" data-key="pp-draw" aria-labelledby="pp-draw-h"><h2 id="pp-draw-h" class="mj-h3">${icon('dice')} ${th('pp.draw.h')}</h2>
    <div class="pp-grid">
      <div class="field"><label for="pp-milieu">${th('pp.milieu')}</label><select id="pp-milieu" data-a="pp-milieu">${d.milieux.map((m) => opt(m, th('pp.m.' + m), milieu)).join('')}</select></div>
      <div class="field"><label for="pp-lang">${th('pp.lang')}</label><select id="pp-lang" data-a="pp-lang">${opt('fr', th('pp.lang.fr'), lang)}${opt('en', th('pp.lang.en'), lang)}</select></div>
      <div class="field"><label for="pp-seed">${th('pp.seed')}</label><input id="pp-seed" type="text" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(ui.ppSeed ?? '')}" data-bind="ppSeed" aria-describedby="pp-seed-h"><div class="hint" id="pp-seed-h">${th('pp.seedHint')}</div></div>
    </div>
    <fieldset class="field pp-with"><legend>${th('pp.with')}</legend><div class="row wrap">${chk('enc', 'pp.with.enc')}${chk('traps', 'pp.with.traps')}${chk('loot', 'pp.with.loot')}</div></fieldset>
    ${d.cave ? `<p class="small muted">${th('pp.cave')}</p>` : ''}
    <div class="row wrap pp-btns"><button type="button" class="btn ${b ? '' : 'primary'}" data-a="pp-draw">${icon('dice')}<span>${th(b ? 'pp.redraw' : 'pp.draw')}</span></button></div></section>`;
}

function encHtml(ctx, s) {
  const { th, icon } = ctx;
  if (!s.rencontre) return `<p class="small muted pp-line">${icon('mjSwords')}<span>${th('pp.encNone')}</span></p>`;
  const r = s.rencontre;
  const lignes = r.lignes.map((l) => `${l.count} × ${esc(l.name)} <span class="muted">(${th('pp.cr', { cr: crText(l.cr) })})</span>`).join(', ');
  return `<p class="small pp-line">${icon('mjSwords')}<span><b>${th('pp.enc')}</b> · ${lignes} <span class="pill pp-d-${esc(r.diff)}">${th('pp.diff.' + r.diff)}</span> <span class="muted num">${th('pp.xp', { xp: ctx.fmtNum(r.xp) })}</span></span></p>`;
}

function roomCard(ctx, d, s) {
  const { th, icon } = ctx;
  const name = s.nom || ctx.t('pp.roomN', { n: s.k + 1 });
  const role = s.role === 'entree' || s.role === 'fond' ? ` <span class="pill line">${th('pp.role.' + s.role)}</span>` : '';
  const h = `<h3 class="pp-room-h"><span class="pp-num" aria-hidden="true">${s.k + 1}</span><span>${esc(name)}</span>${role}${s.exclue ? ` <span class="pill">${th('pp.excluded')}</span>` : ''}</h3>`;
  if (s.garde) return `<li class="pp-room muted" data-key="pps-${s.k}">${h.replace(esc(name), esc(ctx.t('pp.roomN', { n: s.k + 1 })))}<p class="small">${th('pp.kept')}</p></li>`;
  const k = s.k;
  const btn = (a, ic, label, aria, extra = '') => `<button type="button" class="btn sm ghost" data-a="${a}" data-k="${k}"${aria ? ` aria-label="${esc(aria)}"` : ''}${extra}>${icon(ic)}<span>${th(label)}</span></button>`;
  const body = s.exclue ? '' : `<figure class="pp-read"><figcaption class="small">${icon('scroll')} ${th('pp.read')}</figcaption><blockquote lang="${esc(d.brouillon.lang)}">${esc(s.lire)}</blockquote></figure>
    <p class="small pp-note" lang="${esc(d.brouillon.lang)}"><b>${th('pp.note')}</b> · ${esc(s.note)}</p>
    ${encHtml(ctx, s)}
    ${s.piege ? `<p class="small pp-line">${icon('flame')}<span><b>${th('pp.trap')}</b> · ${esc(ctx.t('pp.trapTier', { name: s.piege.nom, n: s.piege.tier + 1 }))}</span></p>` : ''}
    ${s.tresor ? `<p class="small pp-line">${icon('coin')}<span><b>${th('pp.loot')}</b> · ${esc(s.tresor.texte)}</span></p>` : ''}`;
  const btns = s.exclue ? btn('pp-include', 'undo', 'pp.include', '')
    : [btn('pp-reroll', 'dice', 'pp.reroll', ctx.t('pp.rerollOf', { name })), btn('pp-change', 'mjSwords', 'pp.change', ctx.t('pp.changeOf', { name })), btn('pp-texts', 'edit', 'pp.texts', ctx.t('pp.textsOf', { name })),
      s.piege ? btn('pp-notrap', 'x', 'pp.noTrap', '') : '', s.tresor ? btn('pp-noloot', 'x', 'pp.noLoot', '') : '', btn('pp-exclude', 'eyeoff', 'pp.exclude', '')].join('');
  return `<li class="pp-room${s.exclue ? ' off' : ''}" data-key="pps-${k}">${h}${body}<div class="row wrap pp-btns">${btns}</div></li>`;
}

function draftCard(ctx, d) {
  const { th, icon } = ctx;
  const b = d.brouillon;
  if (!b) return `<section class="card pp-card" data-key="pp-none"><p class="muted">${th('pp.draft.none')}</p></section>`;
  const actives = b.salles.filter((s) => !s.garde && !s.exclue).length;
  return `<section class="card pp-card" data-key="pp-draft" aria-labelledby="pp-draft-h">
    <div class="row between wrap"><h2 id="pp-draft-h" class="mj-h3">${icon('castle')} ${esc(ctx.t('pp.draft.h', { name: b.nom }))}</h2><span class="small muted">${esc(ctx.t('pp.draft.sum', { n: b.salles.length, seed: b.graine }))}</span></div>
    <p class="small">${th('pp.party', { n: b.taille, lv: b.niveau })}</p>
    <div class="row wrap pp-btns"><button type="button" class="btn primary" data-a="pp-commit" data-n="${actives}">${icon('check')}<span>${th('pp.commit')}</span></button><button type="button" class="btn ghost" data-a="pp-drop">${icon('trash')}<span>${th('pp.drop')}</span></button></div>
    <ol class="pp-rooms" data-key="pp-rooms">${b.salles.map((s) => roomCard(ctx, d, s)).join('')}</ol></section>`;
}

// ------------------------------------------------------------ zones
function zonesCard(ctx, d, map) {
  const { th, icon } = ctx;
  const rooms = Array.isArray(map?.data?.rooms) ? map.data.rooms : [];
  const focus = ctx.route.params?.get?.('zone') || '';
  const rows = rooms.map((r, k) => {
    if (!r.id) return '';
    const z = d.zones?.[r.id];
    const name = roomName(ctx, r, k);
    const what = z ? [z.rev ? th('pp.zone.rev') : '', z.enc ? th('pp.zone.enc') : '', z.tv ? th('pp.zone.tv') : '', z.son ? esc((d.sons || []).find((x) => x.id === z.son)?.title || th('pp.zone.son')) : ''].filter(Boolean).join(' · ') : '';
    const state = z ? `<span class="pill ${z.fired ? 'line' : 'ok'}">${th(z.fired ? 'pp.zone.fired' : 'pp.zone.armed')}</span>` : '';
    return `<li class="pp-zone${focus === r.id ? ' on' : ''}" data-key="ppz-${esc(r.id)}" id="ppz-${esc(r.id)}"><div class="grow"><b>${esc(name)}</b> ${state}${what ? `<div class="small muted">${what}</div>` : ''}</div>
      <div class="row wrap pp-btns">${z?.fired ? `<button type="button" class="btn sm" data-a="pp-zone-rearm" data-id="${esc(r.id)}">${icon('refresh')}<span>${th('pp.zone.rearm')}</span></button>` : ''}<button type="button" class="btn sm${focus === r.id ? ' primary' : ''}" data-a="pp-zone" data-id="${esc(r.id)}" data-k="${k}" aria-label="${esc(ctx.t('pp.zone.setOf', { name }))}">${icon('bolt')}<span>${th('pp.zone.set')}</span></button></div></li>`;
  }).join('');
  const sansId = rooms.some((r) => !r.id);
  return `<section class="card pp-card" data-key="pp-zones" aria-labelledby="pp-zones-h"><h2 id="pp-zones-h" class="mj-h3">${icon('bolt')} ${th('pp.zones.h')}</h2><p class="small">${th('pp.zones.intro')}</p>
    ${rows ? `<ul class="pp-zones">${rows}</ul>` : `<p class="small muted">${th('pp.zones.none')}</p>`}${sansId ? `<p class="hint small">${th('pp.zones.noId')}</p>` : ''}</section>`;
}

// ------------------------------------------------------------ région : Marches
function marchesView(ctx, d, map) {
  const { th, icon } = ctx;
  const ui = ctx.ui;
  const lang = ui.ppLang || d.lang;
  const nombre = Number(ui.ppNombre) || 5;
  const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`;
  const form = `<section class="card pp-card" data-key="pp-mform" aria-labelledby="pp-mform-h"><h2 id="pp-mform-h" class="mj-h3">${icon('pin')} ${th('pp.marches.title')}</h2>
    <div class="pp-grid">
      <div class="field"><label for="pp-nombre">${th('pp.marches.count')}</label><select id="pp-nombre" data-a="pp-nombre">${[3, 4, 5, 6, 7, 8].map((n) => opt(n, n, nombre)).join('')}</select></div>
      <div class="field"><label for="pp-lang">${th('pp.lang')}</label><select id="pp-lang" data-a="pp-lang">${opt('fr', th('pp.lang.fr'), lang)}${opt('en', th('pp.lang.en'), lang)}</select></div>
      <div class="field"><label for="pp-seed">${th('pp.seed')}</label><input id="pp-seed" type="text" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(ui.ppSeed ?? '')}" data-bind="ppSeed" aria-describedby="pp-seed-h"><div class="hint" id="pp-seed-h">${th('pp.seedHint')}</div></div>
    </div>
    <div class="row wrap pp-btns"><button type="button" class="btn${marches ? '' : ' primary'}" data-a="pp-propose">${icon('dice')}<span>${th(marches ? 'pp.marches.again' : 'pp.marches.propose')}</span></button></div></section>`;
  const cur = marches && marches.id === map.id ? marches : null;
  if (!cur) return form;
  if (!cur.points.length) return `${form}<section class="card pp-card" data-key="pp-mnone"><p class="muted">${th('pp.marches.none')}</p></section>`;
  const n = cur.points.filter((p) => cur.choix.has(p.i)).length;
  const items = cur.points.map((p) => {
    const on = cur.choix.has(p.i);
    const dwell = p.rencontre ? `<p class="small pp-line">${icon('mjSwords')}<span><b>${th('pp.marches.dwellers')}</b> · ${p.rencontre.lignes.map((l) => `${l.count} × ${esc(l.name)}`).join(', ')} <span class="pill pp-d-${esc(p.rencontre.diff)}">${th('pp.diff.' + p.rencontre.diff)}</span></span></p>` : '';
    return `<li class="pp-room${on ? '' : ' off'}" data-key="ppm-${p.i}" lang="${esc(cur.lang)}">
      <label class="check pp-pick"><input type="checkbox" data-a="pp-pick" data-i="${p.i}"${on ? ' checked' : ''} aria-label="${esc(ctx.t('pp.marches.pick', { name: p.nom }))}"><span><b>${esc(p.nom)}</b> <span class="pill line">${th('pp.genre.' + p.genre)}</span></span></label>
      <p class="small">${esc(p.desc)}</p>
      <p class="small pp-note"><b>${th('pp.marches.secret')}</b> · ${esc(p.secret)}</p>
      <p class="small pp-line">${icon('chat')}<span><b>${th('pp.marches.rumor')}</b> · ${esc(p.rumeur)}</span></p>
      ${dwell}${p.tresor ? `<p class="small pp-line">${icon('coin')}<span><b>${th('pp.loot')}</b> · ${esc(p.tresor.texte)}</span></p>` : ''}</li>`;
  }).join('');
  return `${form}<section class="card pp-card" data-key="pp-mlist" aria-label="${th('pp.marches.title')}">${cur.rumeurs ? '' : `<p class="hint small">${th('pp.marches.noRumors')}</p>`}
    <ul class="pp-rooms">${items}</ul>
    <div class="row wrap pp-btns"><button type="button" class="btn primary" data-a="pp-accept"${n ? '' : ' disabled'}>${icon('pin')}<span>${n ? th('pp.marches.acceptN', { n }) : th('pp.marches.accept')}</span></button></div></section>`;
}

// ------------------------------------------------------------ écran
export const lazy = { id: 'peuplement', title: 'nav.carte', roles: ['gm'] }; // campagne, hors navigation (défauts) ; titre « Carte » déjà dans le socle : l'écran n'y ajoute que sa ligne de registre
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const id = ctx.route.id;
    const back = id ? `<a class="btn sm ghost pp-back" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id }))}">${icon('chevl')}<span>${th('pp.backMap')}</span></a>` : '';
    const q = id ? ctx.use(key(ctx, id)) : null;
    const mq = id ? ctx.use(mapKey(ctx, id)) : null;
    const terrain = !!q?.data?.terrain;
    const top = head(ctx, terrain ? 'pp.marches.title' : 'pp.title', terrain ? 'pp.marches.intro' : 'pp.intro', back, terrain ? 'pin' : 'castle');
    if (!id) return `${head(ctx, 'pp.title', 'pp.intro')}<p class="card muted" data-key="pp-nomap">${th('pp.noMap')}</p>`;
    if (q.loading || mq.loading) return `${top}${skel(3)}`;
    if (q.error) return `${top}${errBox(ctx, q.error)}`;
    const d = q.data;
    const map = mq.data;
    if (terrain) return `${top}${marchesView(ctx, d, map)}`;
    const cave = !d.brouillon && !(map?.data?.rooms || []).length;
    return `${top}${drawCard(ctx, { ...d, cave })}${draftCard(ctx, d)}${zonesCard(ctx, d, map)}`;
  },
  actions: {
    'pp-milieu': (el, ctx) => ctx.set({ ppMilieu: el.value }),
    'pp-lang': (el, ctx) => ctx.set({ ppLang: el.value }),
    'pp-nombre': (el, ctx) => ctx.set({ ppNombre: Number(el.value) }),
    'pp-opt': (el, ctx) => { ctx.ui['pp_' + el.dataset.k] = el.checked; },
    'pp-draw': async (el, ctx) => {
      const id = ctx.route.id;
      const d = ctx.store.get(key(ctx, id));
      const seed = String(document.getElementById('pp-seed')?.value ?? ctx.ui.ppSeed ?? '').trim();
      ctx.ui.ppSeed = seed;
      const body = { op: 'tirer', milieu: ctx.ui.ppMilieu || d?.milieu, lang: ctx.ui.ppLang || d?.lang, graine: seed, rencontres: ctx.ui.pp_enc !== false, pieges: ctx.ui.pp_traps !== false, tresors: ctx.ui.pp_loot !== false };
      try { await send(ctx, id, body); ctx.toast(ctx.t('pp.drawn'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
    },
    'pp-reroll': (el, ctx) => salle(ctx, Number(el.dataset.k), { retirer: true }),
    'pp-notrap': (el, ctx) => salle(ctx, Number(el.dataset.k), { sansPiege: true }),
    'pp-noloot': (el, ctx) => salle(ctx, Number(el.dataset.k), { sansTresor: true }),
    'pp-exclude': (el, ctx) => salle(ctx, Number(el.dataset.k), { exclue: true }),
    'pp-include': (el, ctx) => salle(ctx, Number(el.dataset.k), { exclue: false }),
    'pp-change': (el, ctx) => changer(ctx, Number(el.dataset.k)),
    'pp-texts': (el, ctx) => textes(ctx, Number(el.dataset.k)),
    'pp-commit': async (el, ctx) => {
      const id = ctx.route.id;
      if (!(await ctx.confirm(ctx.t('pp.commitQ', { n: Number(el.dataset.n) || 0 }), { ok: ctx.t('pp.commit') }))) return;
      try {
        const res = await send(ctx, id, { op: 'ouvrir' });
        const o = res.ouvert || {};
        ctx.store.invalidate(mapKey(ctx, id), { exact: true });
        ctx.toast(ctx.t('pp.committed', { s: o.salles || 0, e: o.rencontres || 0, t: o.pieges || 0, l: o.tresors || 0 }), { type: 'ok', action: { label: ctx.t('pp.backMap'), run: () => ctx.go(ctx.href({ cid: ctx.cid, view: 'carte', id })) } });
      } catch (e) { fail(ctx, e); }
    },
    'pp-drop': async (el, ctx) => {
      if (!(await ctx.confirm(ctx.t('pp.dropQ'), { danger: true, ok: ctx.t('pp.drop') }))) return;
      try { await send(ctx, ctx.route.id, { op: 'abandonner' }); ctx.toast(ctx.t('pp.dropped'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
    },
    'pp-zone': (el, ctx) => zone(ctx, el.dataset.id, Number(el.dataset.k)),
    'pp-zone-rearm': async (el, ctx) => {
      const d = ctx.store.get(key(ctx, ctx.route.id));
      const z = d?.zones?.[el.dataset.id];
      if (!z) return;
      try { await send(ctx, ctx.route.id, { op: 'zone', room: el.dataset.id, zone: { rev: z.rev, enc: z.enc, tv: z.tv, son: z.son || '' } }); ctx.toast(ctx.t('pp.zone.rearmed'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
    },
    'pp-propose': async (el, ctx) => {
      const id = ctx.route.id;
      const d = ctx.store.get(key(ctx, id));
      const seed = String(document.getElementById('pp-seed')?.value ?? '').trim();
      ctx.ui.ppSeed = seed;
      try {
        const res = await ctx.api.post(ctx.path(`/entries/${id}/marches`), { graine: seed, nombre: Number(ctx.ui.ppNombre) || 5, lang: ctx.ui.ppLang || d?.lang }, { queue: false, label: 'marches' });
        marches = { ...res, choix: new Set(res.points.map((p) => p.i)) };
        ctx.set({ ppTick: (ctx.ui.ppTick || 0) + 1 });
      } catch (e) { fail(ctx, e); }
    },
    'pp-pick': (el, ctx) => {
      if (!marches) return;
      const i = Number(el.dataset.i);
      if (el.checked) marches.choix.add(i); else marches.choix.delete(i);
      ctx.set({ ppTick: (ctx.ui.ppTick || 0) + 1 });
    },
    'pp-accept': async (el, ctx) => {
      const cur = marches;
      if (!cur || !cur.choix.size) return;
      try {
        const res = await ctx.api.post(ctx.path(`/entries/${cur.id}/marches`), { op: 'accepter', graine: cur.graine, nombre: cur.nombre, lang: cur.lang, choix: [...cur.choix] }, { queue: false, label: 'marches' });
        marches = null;
        ctx.set({ ppTick: (ctx.ui.ppTick || 0) + 1 });
        ctx.toast(ctx.t('pp.marches.done', { n: res.crees.length }), { type: 'ok', action: { label: ctx.t('pp.backMap'), run: () => ctx.go(ctx.href({ cid: ctx.cid, view: 'carte', id: cur.id })) } });
      } catch (e) { fail(ctx, e); }
    },
  },
};

// ------------------------------------------------------------ gestes d'une salle du brouillon
const salleDe = (ctx, k) => ctx.store.get(key(ctx, ctx.route.id))?.brouillon?.salles?.find((s) => s.k === k) || null;
async function salle(ctx, k, patch) {
  try { await send(ctx, ctx.route.id, { op: 'salle', k, ...patch }); } catch (e) { fail(ctx, e); }
}
async function changer(ctx, k) {
  const d = ctx.store.get(key(ctx, ctx.route.id));
  const s = salleDe(ctx, k);
  if (!d || !s) return;
  const pool = d.pool || [];
  const lignes = s.rencontre?.lignes || [];
  const options = [['', ctx.t('pp.none')], ...pool.map((m) => [m.id, `${m.n} · ${ctx.t('pp.cr', { cr: crText(m.cr) })} · ${ctx.t('pp.xp', { xp: m.xp })}`])];
  // un monstre de la rencontre absent de la liste du milieu reste proposé
  for (const l of lignes) if (!pool.some((m) => m.id === l.srd)) options.push([l.srd, l.name]);
  const fields = [];
  for (let i = 0; i < 2; i++) {
    fields.push({ id: `m${i}`, label: ctx.t('pp.monster', { n: i + 1 }), type: 'select', value: lignes[i]?.srd || '', options });
    fields.push({ id: `c${i}`, label: ctx.t('pp.count'), type: 'number', min: 1, max: 12, value: lignes[i]?.count || 1 });
  }
  const v = await ctx.form({ title: ctx.t('pp.changeOf', { name: s.nom }), fields, ok: ctx.t('ui.save') });
  if (!v) return;
  const out = [0, 1].map((i) => ({ srd: v[`m${i}`], count: Math.max(1, Math.min(12, Number(v[`c${i}`]) || 1)) })).filter((l) => l.srd);
  try { await send(ctx, ctx.route.id, { op: 'salle', k, lignes: out }); ctx.toast(ctx.t('pp.saved'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
}
async function textes(ctx, k) {
  const s = salleDe(ctx, k);
  if (!s) return;
  const v = await ctx.form({ title: ctx.t('pp.textsOf', { name: s.nom }), fields: [
    { id: 'nom', label: ctx.t('pp.name'), value: s.nom, maxlength: 80, required: true, full: true },
    { id: 'lire', label: ctx.t('pp.read'), type: 'textarea', rows: 4, value: s.lire, maxlength: 2000, full: true },
    { id: 'note', label: ctx.t('pp.note'), type: 'textarea', rows: 3, value: s.note, maxlength: 2000, full: true },
  ], ok: ctx.t('ui.save') });
  if (!v) return;
  try { await send(ctx, ctx.route.id, { op: 'salle', k, nom: v.nom, lire: v.lire, note: v.note }); ctx.toast(ctx.t('pp.saved'), { type: 'ok' }); } catch (e) { fail(ctx, e); }
}
async function zone(ctx, roomId, k) {
  const id = ctx.route.id;
  const d = ctx.store.get(key(ctx, id));
  const map = ctx.store.get(mapKey(ctx, id));
  const r = (map?.data?.rooms || [])[k];
  if (!d || !r || r.id !== roomId) return;
  const z = d.zones?.[roomId] || {};
  const name = roomName(ctx, r, k);
  const fields = [
    { id: 'rev', label: ctx.t('pp.zone.rev'), type: 'checkbox', value: z.rev ?? true, full: true },
    { id: 'enc', label: ctx.t(r.enc ? 'pp.zone.enc' : 'pp.zone.encNone'), type: 'checkbox', value: !!r.enc && (z.enc ?? true), full: true },
    ...(map.visibility === 'group' ? [{ id: 'tv', label: ctx.t('pp.zone.tv'), type: 'checkbox', value: !!z.tv, full: true }] : []),
    ...(d.sons ? [{ id: 'son', label: ctx.t('pp.zone.son'), type: 'select', value: z.son || '', options: [['', ctx.t('pp.zone.sonNone')], ...d.sons.map((x) => [x.id, x.title || '—'])], full: true }] : []),
  ];
  const v = await ctx.form({ title: ctx.t('pp.zone.title', { name }), fields, ok: ctx.t('ui.save') });
  if (!v) return;
  const zoneBody = { rev: !!v.rev, enc: !!v.enc && !!r.enc, tv: !!v.tv, son: v.son || '' };
  const vide = !zoneBody.rev && !zoneBody.enc && !zoneBody.tv && !zoneBody.son;
  try {
    await send(ctx, id, { op: 'zone', room: roomId, zone: vide ? null : zoneBody });
    ctx.toast(ctx.t(vide ? 'pp.zone.removed' : 'pp.zone.saved'), { type: 'ok' });
  } catch (e) { fail(ctx, e); }
}
