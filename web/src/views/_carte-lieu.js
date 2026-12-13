/* 4.0 (chantier lieux-batiments) : « Générer un lieu » depuis l'écran Carte (MJ seulement).
   Feuille : type (taverne, boutique, maison, temple, château), variante, taille, niveaux (cave, étage, cour), graine, nom proposé
   (modifiable), aperçu de chaque niveau dans l'encre de la page, résumé du contenu. Deux sorties :
     « Préparer »      tout est créé privé : une carte par niveau (escaliers et trappes reliés), la fiche du lieu (personnel,
                       carte des consommations aux prix du SRD 5.2.1, rumeurs ; château : garnison et salles notables, dont
                       la rencontre ou le piège suggérés vont aussi dans la fiche de la salle), une fiche par PNJ, la boutique et son stock,
                       un repère caché au MJ sur le rez-de-chaussée qui mène à la fiche du lieu ;
     « Ouvrir en jeu » la même chose, puis les cartes sont montrées à la table (brouillard plein), les jetons des
                       personnages actifs posés dans la rue devant l'entrée et la vision allumée (lever au passage) : les
                       joueurs ne voient que ce que leurs personnages voient, portes fermées comprises.
   Depuis un repère d'atlas (« Générer un lieu ici »), le repère mène ensuite au rez-de-chaussée (le bâtiment se range
   sous la carte du repère). Le serveur garde les droits : entrées privées, repère caché, plateau réservé au MJ.
   Nouvelle génération d'un bâtiment (outil « Générer » de l'éditeur) : tous ses niveaux ensemble, retouches gardées
   (regenMerge de shared/mapgen.js → fusionnerPlan de shared/lieux.js). */
import { sheet } from '../core/dom.js';
import { esc } from '../core/util.js';
import { mapSvg } from './_carte-render.js';
import * as ED from './_carte-edit.js';
import { genererBatiment, relierEtages, casesEntree, caseRepere, TYPES_BATIMENT, VARIANTES, TAILLES, OPTIONS_TYPE, optionsParDefaut } from '../../../shared/lieux.js';
import { generate, modelToData, regenMerge, handmade, hashSeed } from '../../../shared/mapgen.js';
import { decodeMap, cellCenter } from '../../../shared/mapdata.js';
import { snapToken, playerColor, BOARD_LIMITS } from '../../../shared/board.js';
import { contenuLieu, corpsLieu, reglagesBoutique } from './_lieu-contenu.js';
import { nomCreature, texteSuggestion } from './_lieu-chateau.js';
import { generateShop } from './_marchand-logic.js';
import { loadPools, SHOPS_KEY } from './_marchand.js';
import { charsKey } from './_mj-pj.js';
import { refreshEntries, confirmPublish, patchData } from './_mj.js';
import { seeded } from './_mj-tables.js';

// pour « Entrer » d'un lieu de ville (carte.js → views/_lieu-entrer.js presetBatiment)
export { TYPES_BATIMENT, VARIANTES };
const AMB = ['clock', 'bright', 'dim', 'dark'];
const tablesKey = (ctx) => ctx.path('/entries?type=table&owner=me&limit=200&full=1');
const newTokId = () => `t${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 7)}`;
const langOf = (ctx) => (ctx.lang === 'en' ? 'en' : 'fr');
/** Nom d'un niveau dans la liste (nom du générateur, sinon rez-de-chaussée, étage n, sous-sol n). */
const nomNiveau = (ctx, nv) => nv.nom || (nv.n === 0 ? ctx.t('plan.floor.ground') : nv.n > 0 ? ctx.t('plan.floor.up', { n: nv.n }) : ctx.t('plan.floor.down', { n: -nv.n }));

// ------------------------------------------------------------ feuille « Générer un lieu »
function champsHtml(ctx, v) {
  const { th } = ctx;
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([val, label]) => `<label><input type="radio" name="${name}" value="${esc(val)}"${String(val) === String(cur) ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div>`;
  // château : souterrains, étages (étage et sommet du donjon), douves et pont-levis
  const libOpt = (k) => (v.type === 'chateau' ? { cave: 'lieu.opt.souterrains', etage: 'lieu.opt.etages', cour: 'lieu.opt.douves' }[k] : k === 'cave' && v.type === 'temple' ? 'lieu.opt.crypte' : 'lieu.opt.' + k);
  const opts = OPTIONS_TYPE[v.type].map((k) => `<label class="check"><input type="checkbox" name="lo-${k}"${v.options[k] ? ' checked' : ''}><span>${th(libOpt(k))}</span></label>`).join('');
  return `<fieldset class="field full"><legend>${th('lieu.type')}</legend>${seg('ltype', TYPES_BATIMENT.map((k) => [k, th('lieu.type.' + k)]), v.type)}</fieldset>
    <div class="field"><label for="lieu-var">${th('lieu.var')}</label><select id="lieu-var" name="lvar">${VARIANTES[v.type].map((k) => `<option value="${k}"${k === v.variante ? ' selected' : ''}>${th('lieu.var.' + k)}</option>`).join('')}</select></div>
    <fieldset class="field"><legend>${th('lieu.size')}</legend>${seg('lsize', TAILLES.map((k) => [k, th('lieu.size.' + k)]), v.taille)}</fieldset>
    <fieldset class="field full lieu-opts"><legend>${th('lieu.opts')}</legend><div class="row wrap">${opts}</div></fieldset>
    <div class="ct-seedrow full"><div class="field"><label for="lieu-seed">${th('cartes.gen.seed')}</label><input id="lieu-seed" name="lseed" maxlength="40" value="${esc(v.graine)}" autocomplete="off" spellcheck="false"><span class="hint">${th('cartes.gen.seedHint')}</span></div>
      <button type="button" class="btn" data-lieu-reseed>${ctx.icon('dice')}<span>${th('cartes.gen.reseed')}</span></button></div>
    <div class="field full"><label for="lieu-nom">${th('lieu.name')}</label><input id="lieu-nom" name="lnom" maxlength="120" value="" autocomplete="off"><span class="hint">${th('lieu.nameHint')}</span></div>`;
}
function lire(f) {
  const val = (n) => f.querySelector(`[name="${n}"]:checked`)?.value ?? f.querySelector(`[name="${n}"]`)?.value;
  const type = TYPES_BATIMENT.includes(val('ltype')) ? val('ltype') : 'taverne';
  const variante = VARIANTES[type].includes(val('lvar')) ? val('lvar') : VARIANTES[type][0];
  const taille = TAILLES.includes(val('lsize')) ? val('lsize') : 'm';
  const options = {};
  for (const k of OPTIONS_TYPE[type]) options[k] = !!f.querySelector(`[name="lo-${k}"]`)?.checked;
  return { type, variante, taille, options, graine: String(val('lseed') || '').trim() || ED.randomSeedSafe(), nom: String(f.querySelector('[name="lnom"]')?.value || '').trim().slice(0, 120) };
}

/**
 * Feuille « Générer un lieu ». env : { allMaps(ctx) } ; o.pin : repère d'atlas d'où l'on part (il mènera au lieu).
 */
export function lieuSheet(ctx, env, o = {}) {
  const { th, icon } = ctx;
  // o.preset (repère d'un lieu de ville, views/_lieu-entrer.js presetBatiment) : type, variante, taille, graine et nom du lieu
  const pr = o.preset && TYPES_BATIMENT.includes(o.preset.type) ? o.preset : null;
  const type0 = pr ? pr.type : 'taverne', var0 = pr && VARIANTES[type0].includes(pr.variante) ? pr.variante : VARIANTES[type0][0], t0 = pr && TAILLES.includes(pr.taille) ? pr.taille : 'm';
  const v0 = { type: type0, variante: var0, taille: t0, options: optionsParDefaut(type0, var0, t0), graine: pr?.graine || ED.randomSeedSafe() };
  const s = sheet({
    title: `${icon('home')} ${th('lieu.new')}`, wide: true, cls: 'ct-newmap lieu-new',
    body: `<form class="form one ct-genf lieu-form" novalidate><p class="hint">${th('lieu.newHint')}</p>
      <div class="lieu-grille"><div class="lieu-gauche"><div class="form lieu-champs" data-lieu-champs>${champsHtml(ctx, v0)}</div>
        <fieldset class="field"><legend>${th('lieu.light')}</legend><div class="seg">${AMB.map((a) => `<label><input type="radio" name="lamb" value="${a}"${a === 'clock' ? ' checked' : ''}><span>${th('vis.amb.' + a)}</span></label>`).join('')}</div></fieldset>
        <p class="hint">${icon('lock')} ${th('lieu.private')} ${th('lieu.openHint')}</p></div>
        <div class="lieu-apercu"><fieldset class="field" data-lieu-niv-box><legend>${th('lieu.level')}</legend><div class="seg" data-lieu-niv></div></fieldset>
          <div class="ct-gen-prev lieu-prev" data-lieu-prev aria-hidden="true"></div><p class="hint" data-lieu-prevtxt aria-live="polite"></p>
          <div class="card inner lieu-contenu" data-lieu-contenu aria-live="polite"></div></div></div>
      <div class="form-err" role="alert"></div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn" data-lieu-prep>${icon('lock')}<span>${th('lieu.prepare')}</span></button><button type="button" class="btn primary" data-lieu-open>${icon('users')}<span>${th('lieu.open')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const champs = f.querySelector('[data-lieu-champs]');
  const nomEl = () => f.querySelector('[name="lnom"]');
  let nomTouche = !!pr?.nom;
  if (pr?.nom) nomEl().value = pr.nom;
  let niveau = 0;
  let cur = null; // { choix, res, contenu }
  // tables du MJ (rumeurs) : lues une fois, le tirage reste reproductible par graine
  let tables = ctx.store.get(tablesKey(ctx))?.items || [];
  ctx.store.fetch(tablesKey(ctx)).then((d) => { if (d?.items) { tables = d.items; draw(); } }).catch(() => { /* tables du Grimoire */ });
  const draw = () => {
    const choix = lire(f);
    const lang = langOf(ctx);
    const res = genererBatiment({ ...choix, lang });
    const contenu = contenuLieu({ ...choix, options: res.options, lang, tables, pieces: res.pieces });
    cur = { choix, res, contenu };
    if (!nomTouche) nomEl().value = contenu.nom;
    if (!res.niveaux.some((x) => x.n === niveau)) niveau = 0;
    const nivBox = f.querySelector('[data-lieu-niv]');
    nivBox.innerHTML = res.niveaux.map((nv) => `<label><input type="radio" name="lniv" value="${nv.n}"${nv.n === niveau ? ' checked' : ''}><span>${esc(nomNiveau(ctx, nv))}</span></label>`).join('');
    f.querySelector('[data-lieu-niv-box]').hidden = res.niveaux.length < 2;
    const nv = res.niveaux.find((x) => x.n === niveau) || res.niveaux[0];
    const m = { ...nv.model, fogOn: false };
    const box = f.querySelector('[data-lieu-prev]');
    box.style.aspectRatio = `${m.width} / ${m.height}`;
    box.innerHTML = mapSvg(m, { key: 'lieu-prev', view: 'full', showGm: true, echelle: false, lang });
    const pieces = res.pieces.length;
    f.querySelector('[data-lieu-prevtxt]').textContent = ctx.t('lieu.prevTxt', { cols: res.cols, rows: res.rows, rooms: pieces, levels: res.niveaux.length, n: res.niveaux.length });
    const c = contenu;
    const lignes = [th('lieu.content.people', { list: c.personnel.map((p) => `${p.nom} (${p.role.toLocaleLowerCase(lang)})`).join(', ') })];
    if (c.menu.length) lignes.push(th('lieu.content.menu', { n: c.menu.length }));
    if (c.boutique) lignes.push(th('lieu.content.stock', { kind: ctx.t('shop.kind.' + c.boutique.kind) }));
    if (c.garnison?.length) lignes.push(th('lieu.content.garrison', { n: c.garnison.reduce((s, g) => s + g.n, 0) }));
    if (c.salles?.length) lignes.push(th('lieu.content.rooms', { n: c.salles.length }));
    if (c.rumeurs.length) lignes.push(th('lieu.content.rumors', { n: c.rumeurs.length }));
    f.querySelector('[data-lieu-contenu]').innerHTML = `<b>${th('lieu.content')}</b><ul class="list tight small">${lignes.map((l) => `<li>${l}</li>`).join('')}</ul>`;
  };
  let timer = null;
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(draw, ms); };
  f.addEventListener('change', (e) => {
    const n = e.target.name;
    if (n === 'ltype' || n === 'lvar' || n === 'lsize') {
      // autre type, variante ou taille : les niveaux proposés reviennent à ceux du lieu choisi
      const v = lire(f);
      const variante = n === 'ltype' ? VARIANTES[v.type][0] : v.variante;
      champs.innerHTML = champsHtml(ctx, { ...v, variante, options: optionsParDefaut(v.type, variante, v.taille) });
      if (!nomTouche) nomEl().value = '';
      niveau = 0;
    }
    if (n === 'lniv') niveau = Number(e.target.value) || 0;
    if (n === 'lamb' || n === 'lnom') return;
    later(30);
  });
  f.addEventListener('input', (e) => {
    if (e.target.name === 'lnom') { nomTouche = !!e.target.value.trim(); return; }
    if (e.target.name === 'lseed') later(250);
  });
  s.el.addEventListener('click', (e) => {
    if (!e.target.closest('[data-lieu-reseed]')) return;
    const el = f.querySelector('[name="lseed"]');
    if (el) el.value = ED.randomSeedSafe();
    draw();
  });
  draw();
  const err = (msg) => { f.querySelector('.form-err').textContent = msg; };
  const boutons = [s.el.querySelector('[data-lieu-prep]'), s.el.querySelector('[data-lieu-open]')];
  const go = async (jouer) => {
    if (!cur) return;
    err('');
    const nom = String(nomEl().value || '').trim().slice(0, 120) || cur.contenu.nom;
    if (jouer && !(await confirmPublish(ctx, ctx.t('lieu.openQ', { name: nom })))) return;
    boutons.forEach((b) => { b.disabled = true; });
    ctx.announce?.(ctx.t('lieu.creating'));
    try {
      const ambient = f.querySelector('[name="lamb"]:checked')?.value || 'clock';
      const out = await creerLieu(ctx, { ...cur.choix, nom, tables }, { jouer, ambient, pin: o.pin || null });
      s.close(true);
      ctx.set({ mapId: out.rdc, routeId: out.rdc, sel: null, mode: '', cell: null, ct: '', calib: null, tok: null, bt: '', asPlayers: false });
      // 4.0 (finitions-3) : le lieu a sa propre adresse (rechargement, lien partagé, « Retour » vers la ville)
      ctx.go(ctx.href({ cid: ctx.cid, view: 'carte', id: out.rdc }));
      if (o.pin) ctx.toast(ctx.t('lieu.pinLinked', { name: nom }), { type: 'ok' });
      ctx.toast(jouer ? (out.jetons ? ctx.t('lieu.opened', { name: nom, n: out.jetons }) : ctx.t('lieu.openedNoPc', { name: nom })) : ctx.t('lieu.created', { name: nom, n: out.cartes.length }), { type: 'ok' });
    } catch (x) {
      boutons.forEach((b) => { b.disabled = false; });
      err(ctx.t('lieu.err', { msg: x?.message || String(x) }));
    }
  };
  boutons[0].onclick = () => go(false);
  boutons[1].onclick = () => go(true);
}

// ------------------------------------------------------------ création (cartes, fiches, boutique, plateau)
/**
 * Crée le lieu. ch : { type, variante, taille, options, graine, nom, tables } ; o : { jouer, ambient, pin }.
 * Renvoie { rdc (carte du rez-de-chaussée), cartes: [ids], lieu (fiche du lieu), pnj: [ids], boutique, jetons }.
 */
export async function creerLieu(ctx, ch, o = {}) {
  const lang = langOf(ctx);
  const post = (body) => ctx.api.post(ctx.path('/entries'), body, { queue: false, label: 'note' });
  const res = genererBatiment({ type: ch.type, variante: ch.variante, taille: ch.taille, graine: ch.graine, options: ch.options, b: ED.newSmallId('b'), lang });
  const c = contenuLieu({ type: res.type, variante: res.variante, taille: res.taille, graine: res.graine, options: res.options, lang, tables: ch.tables || [], pieces: res.pieces });
  const nom = ch.nom || c.nom;
  const visibility = o.jouer ? 'group' : 'private';
  const t = (k, v) => ctx.t(k, v);
  // château : la rencontre ou le piège suggérés vont dans la fiche de la salle (texte du MJ, jamais montré aux joueurs)
  for (const x of c.salles || []) {
    const salle = res.niveaux.find((nv) => nv.n === x.n)?.model.rooms?.find((r) => r.id === x.id);
    if (salle && !salle.note) salle.note = texteSuggestion(x, lang, t).slice(0, 2000);
  }
  // 1. une carte par niveau : rez-de-chaussée d'abord (c'est lui que la barre des étages et l'atlas montrent)
  const ordre = [...res.niveaux].sort((a, b) => (a.n === 0 ? -1 : b.n === 0 ? 1 : a.n - b.n));
  const ids = {};
  const cartes = [];
  for (const nv of ordre) {
    const title = (nv.n === 0 ? nom : `${nom} · ${nomNiveau(ctx, nv)}`).slice(0, 160);
    const created = await post({ type: 'map', title, visibility, data: modelToData(nv.model, { fog: true }) });
    ids[nv.n] = created.id;
    cartes.push({ id: created.id, nom: title, n: nv.n, entry: created });
  }
  // 2. escaliers, échelles et trappes : chaque passage mène à la carte de l'autre niveau
  if (res.niveaux.length > 1) {
    relierEtages(res.niveaux, ids);
    for (const nv of res.niveaux) {
      if (!(nv.model.plan.items || []).some((it) => it.to)) continue;
      const cte = cartes.find((x) => x.n === nv.n);
      await patchData(ctx, cte.entry, (d) => ({ ...d, plan: modelToData(nv.model, { fog: true }).plan }), { label: 'note' });
    }
  }
  const rdc = ids[0];
  const rdcModel = res.niveaux.find((x) => x.n === 0).model;
  const chef = c.personnel[0];
  // 3. boutique : stock tiré par le marchand du Grimoire (équipement, objets, sorts de la version de règles)
  let boutique = null;
  if (c.boutique) {
    const pools = await loadPools(ctx);
    const shop = generateShop({ ...pools, ...reglagesBoutique(res.variante, res.taille), keeper: chef?.nom || '', lang, rng: seeded(hashSeed(`stock|${res.graine}`)) });
    const { lines, ...meta } = shop;
    const e = await post({ type: 'shop', title: nom, body: '', visibility: 'private', data: { ...meta, lines } });
    boutique = { id: e.id, titre: nom };
    ctx.store.invalidate(SHOPS_KEY(ctx));
  }
  // 4. fiche du lieu, puis une fiche par personne (liée au lieu), puis le corps du lieu avec ses liens
  const liens = { cartes: [...cartes].sort((a, b) => a.n - b.n).map((x) => ({ id: x.id, nom: x.nom, n: x.n })), boutique };
  const lieuData = { lieu: { type: res.type, variante: res.variante, taille: res.taille, graine: res.graine, b: res.b, cartes: cartes.map((x) => x.id) } };
  const lieu = await post({ type: 'place', title: nom, body: corpsLieu(c, t, liens), visibility: 'private', data: lieuData });
  const pnj = [];
  for (const p of c.personnel) {
    const body = [`${p.role} — **${t('lieu.body.place')}** [[entry:${lieu.id}|${nom.replace(/[[\]|]/g, '')}]]`, '', `**${t('lieu.body.trait')}** ${p.trait}.`, '', `_${t('lieu.body.hook')}_ ${p.accroche}.`,
      ...(p.srd ? ['', `**${t('lieu.body.profile')}** ${nomCreature(p.srd, lang)}`] : [])].join('\n');
    const e = await post({ type: 'npc', title: p.nom, body, visibility: 'private' });
    pnj.push({ id: e.id, nom: p.nom });
  }
  await ctx.api.patch(ctx.path(`/entries/${lieu.id}`), { body: corpsLieu(c, t, { ...liens, pnj }), ifVersion: lieu.version }, { queue: false, label: 'note' }).catch(() => null);
  // 5. repère caché au MJ, dans la pièce d'entrée du rez-de-chaussée (près du milieu, à côté de son nom) : il mène à la
  // fiche du lieu
  const S = rdcModel.cell, ir = caseRepere(rdcModel, res.entree);
  const [cr, rr] = ir >= 0 ? [ir % rdcModel.cols, Math.floor(ir / rdcModel.cols)] : [res.entree.c, res.entree.r];
  const px = (rdcModel.ox || 0) + (cr + 0.5) * S, py = (rdcModel.oy || 0) + (rr + 0.5) * S;
  await post({ type: 'pin', title: nom, body: '', visibility: 'gm', parentId: rdc, data: { x: px / rdcModel.width, y: py / rdcModel.height, entryId: lieu.id, revealed: false, kind: 'pin' } }).catch(() => null);
  // 6. repère d'atlas d'où l'on venait : il mène maintenant au rez-de-chaussée
  if (o.pin) await patchData(ctx, o.pin, (d) => ({ ...d, entryId: rdc }), { label: 'note' });
  // 7. en jeu : jetons des personnages actifs dans la rue devant l'entrée, vision allumée (brouillard levé au passage)
  let jetons = 0;
  if (o.jouer) {
    const chars = ((await ctx.store.fetch(charsKey(ctx)).catch(() => null))?.items || []).filter((x) => x.ownerId && x.status !== 'retired' && x.status !== 'dead').slice(0, 12);
    const boardUrl = ctx.path(`/entries/${rdc}/board`);
    if (chars.length) {
      const cells = casesEntree(rdcModel, res.entree, chars.length);
      const tokens = chars.map((x, k) => {
        const i = cells[k] ?? cells[0] ?? (res.entree.r * rdcModel.cols + res.entree.c);
        const [cx, cy] = cellCenter(rdcModel, i);
        const at = snapToken(rdcModel, cx, cy, 'M') || [cx, cy];
        return { id: newTokId(), k: 'pc', name: String(x.name || '').slice(0, BOARD_LIMITS.name), size: 'M', ctrl: x.ownerId, charId: x.id, color: playerColor(x.ownerId), x: at[0], y: at[1] };
      });
      await ctx.api.post(boardUrl, { op: 'add', tokens }, { queue: false, label: 'note' });
      jetons = tokens.length;
    }
    const b = await ctx.api.post(boardUrl, { op: 'vision', on: true, reveal: true, ambient: AMB.includes(o.ambient) ? o.ambient : 'clock' }, { queue: false, label: 'note' });
    ctx.store.set(boardUrl, b);
  }
  refreshEntries(ctx);
  return { rdc, cartes: cartes.map((x) => x.id), lieu: lieu.id, pnj: pnj.map((x) => x.id), boutique: boutique?.id || null, jetons };
}

// ------------------------------------------------------------ nouvelle génération d'un bâtiment
/** Carte d'un bâtiment généré (paramètres du générateur de lieux dans data.gen). */
export const estLieuGenere = (m) => m?.gen?.type === 'building';

/**
 * Générer de nouveau un bâtiment : graine et taille, ce qui est gardé ; tous ses niveaux ensemble (ce niveau dans
 * l'éditeur, annulable ; les autres enregistrés directement). env : { allMaps(ctx), scheduleSave, historyStep }.
 */
export function regenBatimentSheet(ctx, map, ed, env) {
  const { th, icon } = ctx;
  const g = ed.m.gen;
  const b = ed.m.plan?.etage?.b;
  const freres = b ? env.allMaps(ctx).filter((x) => x.id !== map.id && x.data?.plan?.etage?.b === b && x.data?.gen?.type === 'building') : [];
  const hm = handmade(ed.m);
  const manual = hm.labels + hm.symbols + hm.notes;
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  const s = sheet({
    title: `${icon('dice')} ${th('lieu.regen.title')}`, wide: true,
    body: `<form class="form ct-genf" novalidate><p class="hint full">${th('lieu.regen.floors', { n: freres.length + 1 })}</p>
      <fieldset class="field full"><legend>${th('cartes.regen.keep')}</legend>${seg('keep', [['items', th('cartes.regen.items')], ['cells', th('cartes.regen.cells')], ['none', th('cartes.regen.none')]], 'items')}<span class="hint" data-keephint>${th('cartes.regen.itemsHint', { n: manual })}</span></fieldset>
      <fieldset class="field"><legend>${th('lieu.size')}</legend>${seg('lsize', TAILLES.map((k) => [k, th('lieu.size.' + k)]), g.sz || 'm')}</fieldset>
      <div class="ct-seedrow full"><div class="field"><label for="lieu-rseed">${th('cartes.gen.seed')}</label><input id="lieu-rseed" name="lseed" maxlength="40" value="${esc(g.seed || '')}" autocomplete="off" spellcheck="false"><span class="hint">${th('cartes.gen.seedHint')}</span></div>
        <button type="button" class="btn" data-lieu-reseed>${icon('dice')}<span>${th('cartes.gen.reseed')}</span></button></div>
      <div class="field full"><div class="ct-gen-prev lieu-prev" data-lieu-prev aria-hidden="true"></div></div></form>`,
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('dice')}<span>${th('cartes.gen.ok')}</span></button>`,
  });
  const f = s.el.querySelector('form');
  const params = () => ({ sz: f.querySelector('[name="lsize"]:checked')?.value || g.sz || 'm', seed: String(f.querySelector('[name="lseed"]').value || '').trim() || ED.randomSeedSafe() });
  const draw = () => {
    const p = params();
    const m = { ...generate({ ...g, ...p }), fogOn: false };
    const box = f.querySelector('[data-lieu-prev]');
    box.style.aspectRatio = `${m.width} / ${m.height}`;
    box.innerHTML = mapSvg(m, { key: 'lieu-regen', view: 'full', showGm: true, echelle: false, lang: g.lang });
  };
  let timer = null;
  f.addEventListener('change', (e) => {
    if (e.target.name === 'keep') {
      const v = e.target.value;
      const hint = f.querySelector('[data-keephint]');
      hint.textContent = ctx.t(v === 'cells' ? 'cartes.regen.cellsHint' : v === 'none' ? 'cartes.regen.noneHint' : 'cartes.regen.itemsHint', { n: manual });
      hint.classList.toggle('bad', v === 'none');
      return;
    }
    clearTimeout(timer); timer = setTimeout(draw, 30);
  });
  f.addEventListener('input', (e) => { if (e.target.name === 'lseed') { clearTimeout(timer); timer = setTimeout(draw, 250); } });
  s.el.addEventListener('click', (e) => { if (e.target.closest('[data-lieu-reseed]')) { f.querySelector('[name="lseed"]').value = ED.randomSeedSafe(); draw(); } });
  draw();
  s.el.querySelector('[data-ok]').onclick = async () => {
    const p = params();
    let keep = f.querySelector('input[name="keep"]:checked')?.value || 'items';
    if (keep === 'none' && !(await ctx.confirm(ctx.t('cartes.regen.noneQ'), { danger: true, ok: ctx.t('cartes.regen.noneOk') }))) return;
    if (keep === 'cells' && p.sz !== (g.sz || 'm')) keep = 'items';
    const kept = ED.regenerate(ed, { ...g, ...p }, keep);
    s.close(true);
    env.scheduleSave(ctx, map.id, 300);
    let autres = 0;
    for (const x of freres) {
      try {
        await patchData(ctx, x, (d) => {
          const { m } = regenMerge(decodeMap(d), generate({ ...d.gen, ...p }), keep);
          return { ...d, ...modelToData(m) };
        }, { label: 'note' });
        if (ED.peekEditor(x.id)) ED.dropEditor(x.id);
        autres++;
      } catch { /* niveau illisible ou supprimé : il garde son plan */ }
    }
    const n = (kept.labels || 0) + (kept.symbols || 0) + (kept.notes || 0) + (kept.items || 0);
    const msg = `${ctx.t(n ? 'lieu.regen.done' : 'lieu.regen.doneZero', { n })}${autres ? ` ${ctx.t('lieu.regen.others', { n: autres })}` : ''}`;
    ctx.toast(keep === 'none' ? `${ctx.t('cartes.regen.doneNone')}${autres ? ` ${ctx.t('lieu.regen.others', { n: autres })}` : ''}` : msg, { type: 'ok', action: { label: ctx.t('cartes.undo'), run: () => env.historyStep(ctx, map, -1) } });
  };
}
