/* Réglages → « Apparence des dés » : apparence des dés de chaque joueur (et du MJ), vue par les autres sur l'écran de table et
   dans l'historique des jets. Couleur (par défaut « Ma couleur », sinon celle que la campagne attribue), matière
   (styles originaux), couleur des chiffres, avec aperçu ; animation de mes jets et son des dés (facultatifs).
   3.0 (VP4, VP23) : dés en 3D (oui par défaut, repli sur les dés dessinés), voir rouler les dés des autres, signature du
   critique (vue par tous) avec aperçu, grands moments complets ou réduits à un simple éclat.
   Enregistré dans user.prefs.diceLook (PATCH /api/me, vérifié par le serveur : shared/dicelook.js cleanLook).
   3.1 (VP38, atelier de dés) : boîte à dés (plusieurs jeux nommés, un actif : user.prefs.diceBox, cleanBox ; le jeu actif
   est recopié dans diceLook, que lisent l'écran de table et les autres), seconde couleur, gravure des chiffres, symbole
   personnel sur la face 20 (dessins originaux, shared/des-symboles.js), traînée au lancer, aperçu 3D qui tourne
   (core/des3d/apercu.js, chargé à la demande ; repli : l'aperçu dessiné). VP39 : signatures gagnées par les succès de la
   campagne (GET …/prestige), jamais achetées. */
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { DICE_PALETTE, DICE_STYLES, DICE_INK_IDS, DICE_SIGNATURES, EARNED_SIGNATURES, DICE_ENGRAVINGS, DICE_SYMBOLS, DICE_TRAILS, BOX_MAX, cleanLook, cleanBox, cleanSetName, contrast, normalizeLook } from '../../../shared/dicelook.js';
import { symbolePath } from '../../../shared/des-symboles.js';
import { succesDe } from '../../../shared/prestige.js';
import { dieSvg, lookStyle, myLook, looksKey, showMyRoll, rollSound, diceMotion, d3Possible, afterRoll } from './_des-fx.js';
import { cardOfResult } from './_des-logic.js';

/** Boîte à dés enregistrée (null : un seul jeu, l'apparence des dés d'avant la 3.1). */
const boxOf = (prefs) => cleanBox(prefs?.diceBox);
/** Identifiant d'un nouveau jeu (8 caractères a-z0-9). */
const newSetId = () => Array.from({ length: 8 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
/** Change une partie de l’apparence des dés (undefined retire le choix : retour à la valeur par défaut) ; 3.1 : celle
    du jeu actif de la boîte, s'il y en a une (le serveur garde les deux d'accord). */
function setLook(patch) {
  const prefs = userPrefs();
  const next = cleanLook({ ...(prefs.diceLook || {}), ...patch });
  const box = boxOf(prefs);
  if (!box) { setUserPrefs({ diceLook: next }); return; }
  setUserPrefs({ diceLook: next, diceBox: { ...box, sets: box.sets.map((x) => (x.id === box.active ? { ...x, look: next || {} } : x)) } });
}
/** Range la boîte (et l'apparence du jeu actif). */
function setBox(box) {
  const b = cleanBox(box);
  setUserPrefs({ diceBox: b, diceLook: b ? cleanLook(b.sets.find((x) => x.id === b.active)?.look) : userPrefs().diceLook || null });
}
// couleur libre (<input type="color">) : l'évènement « change » de ce champ n'est pas dans la délégation commune
let installed = false;
function install() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el?.matches?.('input[type="color"][data-dz-custom]')) setLook({ color: el.value });
    else if (el?.matches?.('input[type="color"][data-dz-custom2]')) setLook({ color2: el.value });
  });
}

const SAMPLE = [{ f: 20, v: 20 }, { f: 12, v: 9 }, { f: 10, v: 4 }, { f: 8, v: 6 }, { f: 6, v: 3 }, { f: 4, v: 2 }];

// ------------------------------------------------------------ 3.1 (VP38) : aperçu 3D qui tourne
let preview3d = null; // { canvas, api, key }
let apercuMod = null; // import à la demande, une seule fois
/** Monte (ou met à jour) l'aperçu 3D sur le canvas de l'atelier, une fois l'écran dessiné. */
function mountPreview(look) {
  setTimeout(async () => {
    const cv = document.querySelector('canvas[data-dz-3d]');
    if (!cv) { preview3d?.api?.arreter(); preview3d = null; return; }
    const key = JSON.stringify(look);
    if (preview3d && preview3d.canvas === cv) { if (preview3d.key !== key) { preview3d.key = key; preview3d.api?.maj(look); } return; }
    preview3d?.api?.arreter();
    const mine = { canvas: cv, api: null, key };
    preview3d = mine;
    try {
      apercuMod ||= import('../core/des3d/apercu.js');
      const { apercu } = await apercuMod;
      if (preview3d !== mine || !cv.isConnected) return;
      const font = getComputedStyle(document.body).getPropertyValue('--font-num').trim() || undefined;
      mine.api = apercu(cv, JSON.parse(mine.key), { font });
      if (!mine.api) cv.closest('.dz-3dbox')?.setAttribute('hidden', '');
    } catch (e) { apercuMod = null; cv.closest('.dz-3dbox')?.setAttribute('hidden', ''); }
  }, 0);
}

/** Boîte à dés : les jeux rangés (petit d20 de chacun), l'actif marqué ; ranger, dupliquer, renommer, retirer. */
function boxHtml(ctx, prefs, look) {
  const { th, esc, icon } = ctx;
  const box = boxOf(prefs);
  const sets = box ? box.sets : [{ id: '', name: '', look: prefs.diceLook || {} }];
  const activeId = box ? box.active : '';
  const nameOf = (x, i) => x.name || ctx.t('dz.box.unnamed', { n: i + 1 });
  const items = sets.map((x, i) => {
    const L = x.id === activeId ? look : normalizeLook(x.look, { color: look.color });
    const on = x.id === activeId;
    return `<li class="dz-set-i${on ? ' on' : ''}" data-key="set-${esc(x.id || 'seul')}"><span class="dz-set-die" aria-hidden="true">${dieSvg({ f: 20, v: 20 }, L, { id: `dzb${i}` })}</span>
      <span class="dz-set-n">${esc(nameOf(x, i))}</span>${on ? `<span class="pill ok">${th('dz.box.active')}</span>` : `<button type="button" class="btn sm" data-a="dz-box-use" data-id="${esc(x.id)}">${th('dz.box.use')}</button>`}</li>`;
  }).join('');
  const full = box && box.sets.length >= BOX_MAX;
  return `<div class="sec dz-box" data-key="dz-box"><h3>${icon('coffre')} ${th('dz.box.title')}</h3><p class="hint">${th('dz.box.hint', { n: BOX_MAX })}</p>
    <ul class="dz-sets" aria-label="${th('dz.box.title')}">${items}</ul>
    <div class="row wrap"><button type="button" class="btn" data-a="dz-box-new"${full ? ' disabled' : ''}>${icon('plus')}<span>${th('dz.box.new')}</span></button>
      <button type="button" class="btn ghost" data-a="dz-box-dup"${full ? ' disabled' : ''}>${icon('copy')}<span>${th('dz.box.dup')}</span></button>
      <button type="button" class="btn ghost" data-a="dz-box-rename">${icon('edit')}<span>${th('dz.box.rename')}</span></button>
      ${box && box.sets.length > 1 ? `<button type="button" class="btn ghost" data-a="dz-box-del">${icon('trash')}<span>${th('dz.box.remove')}</span></button>` : ''}</div></div>`;
}

/** Atelier (3.1) : seconde couleur, gravure, symbole de la face 20, traînée. */
function atelierHtml(ctx, prefs, look) {
  const { th, esc, icon } = ctx;
  const raw = prefs.diceLook || {};
  const c2 = raw.color2 || '';
  const color2 = `<div class="sec" data-key="dz-color2"><h3>${th('dz.ws.color2')}</h3><p class="hint">${th('dz.ws.color2Hint')}</p>
    <div class="row wrap"><label class="dz-custom"><input type="color" value="${esc(c2 || look.color)}" data-dz-custom2="1" aria-label="${th('dz.ws.color2')}"${c2 ? ' data-on="1"' : ''}><span>${th(c2 ? 'dz.ws.color2On' : 'dz.ws.color2Pick')}</span></label>
    ${c2 ? `<button type="button" class="btn sm ghost" data-a="dz-color2" data-v="">${icon('undo')}<span>${th('dz.ws.color2Off')}</span></button>` : ''}</div></div>`;
  const engrave = `<div class="sec" data-key="dz-engrave"><h3>${th('dz.ws.engrave')}</h3><div class="dz-engraves" role="radiogroup" aria-label="${th('dz.ws.engrave')}">${DICE_ENGRAVINGS.map((k) => {
    const L = { ...look, engrave: k, symbol: 'none' };
    return `<label class="dz-style dz-eng" data-key="dze-${k}"><input type="radio" name="dz-engrave" value="${k}" data-a="dz-engrave"${look.engrave === k ? ' checked' : ''}><span class="dz-stile">${dieSvg({ f: 8, v: 8 }, L, { id: `dze${k}` })}</span><span>${th('dz.eng.' + k)}</span></label>`;
  }).join('')}</div></div>`;
  const symbols = `<div class="sec" data-key="dz-symbol"><h3>${th('dz.ws.symbol')}</h3><p class="hint">${th('dz.ws.symbolHint')}</p><div class="dz-symbols" role="radiogroup" aria-label="${th('dz.ws.symbol')}">${DICE_SYMBOLS.map((k) => `<label class="dz-sym-i" data-key="dzy-${k}"><input type="radio" name="dz-symbol" value="${k}" data-a="dz-symbol"${look.symbol === k ? ' checked' : ''}><span class="dz-sym-ic" aria-hidden="true">${k === 'none' ? '<b class="num">20</b>' : `<svg viewBox="0 0 100 100"><path d="${symbolePath(k)}" fill="currentColor" fill-rule="evenodd"/></svg>`}</span><span>${th('dz.sym.' + k)}</span></label>`).join('')}</div></div>`;
  const trails = `<div class="sec" data-key="dz-trail"><h3>${th('dz.ws.trail')}</h3><p class="hint">${th('dz.ws.trailHint')}</p><span class="seg wrap" role="radiogroup" aria-label="${th('dz.ws.trail')}">${DICE_TRAILS.map((k) => `<label><input type="radio" name="dz-trail" value="${k}" data-a="dz-trail"${look.trail === k ? ' checked' : ''}><span>${th('dz.trail.' + k)}</span></label>`).join('')}</span></div>`;
  return color2 + engrave + symbols + trails;
}

/** Corps de la section « Apparence des dés ». */
export function desSection(ctx) {
  install();
  const { th, esc, icon } = ctx;
  const prefs = ctx.prefs || {};
  const raw = prefs.diceLook || {};
  const lq = ctx.cid ? ctx.use(looksKey(ctx.cid)) : null;
  const server = lq?.data?.items?.find((x) => x.userId === ctx.me?.id)?.look || null;
  const look = myLook(ctx, server);
  // couleur par défaut : « Ma couleur » si elle existe, sinon celle que la campagne m'attribue
  const defColor = prefs.color || server?.color || normalizeLook(null, { seed: ctx.me?.id }).color;
  const chosen = raw.color || '';
  const custom = chosen && !DICE_PALETTE.some(([, h]) => h === chosen) ? chosen : '';
  const sw = (value, hex, label, extra = '') => `<label class="ou-sw dz-sw" style="--sw:${esc(hex)}"><input type="radio" name="dz-color" value="${esc(value)}" data-a="dz-color"${chosen === value ? ' checked' : ''}><span aria-hidden="true">${extra}</span><span class="sr">${esc(label)}</span></label>`;
  const colors = `<div class="ou-swatches dz-colors" role="radiogroup" aria-label="${th('dz.set.color')}">`
    + sw('', defColor, ctx.t(prefs.color ? 'dz.set.colorMine' : 'dz.set.colorAuto'), icon('star'))
    + DICE_PALETTE.map(([n, hex]) => sw(hex, hex, ctx.t('outils.color.' + n))).join('')
    + `<label class="dz-custom"><input type="color" value="${esc(custom || look.color)}" data-dz-custom="1" aria-label="${th('dz.set.custom')}"${custom ? ' data-on="1"' : ''}><span>${th('dz.set.custom')}</span></label></div>`
    + `<p class="hint">${th(prefs.color ? 'dz.set.colorMineHint' : 'dz.set.colorAutoHint')}</p>`;
  const styles = `<div class="dz-styles" role="radiogroup" aria-label="${th('dz.set.style')}">${DICE_STYLES.map((st) => {
    const L = normalizeLook({ ...raw, color: look.color, style: st, ink: look.ink });
    return `<label class="dz-style" data-key="dzs-${st}"><input type="radio" name="dz-style" value="${st}" data-a="dz-style"${look.style === st ? ' checked' : ''}><span class="dz-stile">${dieSvg({ f: 20, v: 20 }, L, { id: `dzs${st}` })}</span><span>${th('dz.style.' + st)}</span></label>`;
  }).join('')}</div>`;
  const inks = `<span class="seg" role="radiogroup" aria-label="${th('dz.set.ink')}">${DICE_INK_IDS.map((k) => `<label><input type="radio" name="dz-ink" value="${k}" data-a="dz-ink"${look.ink === k ? ' checked' : ''}><span>${th('dz.ink.' + k)}</span></label>`).join('')}</span>`;
  const low = contrast(look.inkHex, look.face) < 3 ? `<p class="hint warn" data-key="dz-low">${icon('eye')} ${th('dz.set.lowContrast')}</p>` : '';
  const preview = `<div class="dz-preview" data-key="dz-prev" style="${lookStyle(look)}" role="img" aria-label="${th('dz.set.previewLabel', { style: ctx.t('dz.style.' + look.style) })}">${SAMPLE.map((f, i) => `<span class="dz-die" style="--i:${i}">${dieSvg(f, look, { id: `dzp${i}` })}</span>`).join('')}</div>`;
  // 3.1 (VP38) : aperçu 3D qui tourne (dés 3D possibles et animations normales), sinon l'aperçu dessiné seul
  const can3d = prefs.dice3d !== false && d3Possible() && diceMotion() === 'normal';
  const prev3d = can3d ? `<div class="dz-3dbox" data-key="dz-3d"><canvas class="dz-3d" data-dz-3d tabindex="0" role="img" aria-label="${th('dz.ws.preview3d')}"></canvas><p class="hint small">${th('dz.ws.preview3dHint')}</p></div>` : '';
  if (can3d) mountPreview(look); else { preview3d?.api?.arreter(); preview3d = null; }
  const anim = prefs.diceAnim !== false;
  const sound = prefs.diceSound === true || (prefs.diceSound === undefined && !!prefs.sounds);
  return `<p class="hint">${th('dz.set.hint')}</p>
    ${boxHtml(ctx, prefs, look)}
    <div class="sec dz-set" data-key="dz-look">${prev3d}${preview}
      <div class="row"><button type="button" class="btn" data-a="dz-try">${icon('dice')}<span>${th('dz.set.try')}</span></button>${cleanLook(raw) ? `<button type="button" class="btn ghost" data-a="dz-reset">${icon('undo')}<span>${th('dz.set.reset')}</span></button>` : ''}</div></div>
    <div class="sec" data-key="dz-color"><h3>${th('dz.set.color')}</h3>${colors}</div>
    <div class="sec" data-key="dz-style"><h3>${th('dz.set.style')}</h3>${styles}</div>
    <div class="sec" data-key="dz-ink"><h3>${th('dz.set.ink')}</h3>${inks}${low}</div>
    ${atelierHtml(ctx, prefs, look)}
    <div class="sec" data-key="dz-opts"><h3>${th('dz.set.options')}</h3>
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="diceAnim"${anim ? ' checked' : ''}><span>${th('dz.set.anim')}<small>${th('dz.set.animHint')}</small></span></label>
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="diceSound"${sound ? ' checked' : ''}><span>${th('dz.set.sound')}<small>${th('dz.set.soundHint')}</small></span></label></div>
    ${d3Html(ctx, look)}`;
}

// 3.0 : dés 3D, jets des autres, signature du critique, grands moments
const SIG_COLOR = { flames: '#e0662a', frost: '#7cc4e8', lightning: '#8fb3ff', petals: '#e889b0', shadows: '#5b3a8a', stars: '#e8d38a', gold: '#d6a028' };
function slowFlag() { try { const at = Number(localStorage.getItem('gdg.des3d.lent')); return !!at && Date.now() - at < 30 * 86400000; } catch (e) { return false; } }
function d3Html(ctx, look) {
  const { th, esc } = ctx;
  const prefs = ctx.prefs || {};
  const on = prefs.dice3d !== false;
  const webgl = typeof window !== 'undefined' && typeof window.WebGL2RenderingContext !== 'undefined';
  const state = !webgl ? `<p class="hint warn" data-key="d3-absent">${th('d3.set.absent')}</p>`
    : slowFlag() ? `<p class="hint warn" data-key="d3-slow">${th('d3.set.slow')} <button type="button" class="btn sm" data-a="d3-retry">${th('d3.set.retry')}</button></p>`
      : diceMotion() !== 'normal' ? `<p class="hint" data-key="d3-reduced">${th('d3.set.reduced')}</p>` : '';
  // 3.1 (VP39) : signatures gagnées par les succès de la campagne : débloquées ici, sinon montrées avec le succès à obtenir
  const pq = ctx.cid ? ctx.use(ctx.path('/prestige')) : null;
  const earned = pq?.data?.unlocked?.sigs || [];
  const sigLabel = (k, locked) => `<label class="dz-sig${locked ? ' locked' : ''}" data-key="d3s-${k}" style="--sig:${SIG_COLOR[k]}"><input type="radio" name="d3-sig" value="${k}" data-a="dz-sig"${look.sig === k ? ' checked' : ''}${locked ? ' disabled' : ''}><span class="dz-sig-ic" aria-hidden="true"></span><span>${th('d3.sig.' + k)}${locked ? `<small>${th('hp.lockedBy', { name: pq?.data?.names?.[succesDe('sigs', k)] || succesDe('sigs', k) })}</small>` : ''}</span></label>`;
  const sigs = `<div class="dz-sigs" role="radiogroup" aria-label="${th('d3.set.sig')}">${DICE_SIGNATURES.map((k) => sigLabel(k, false)).join('')}${EARNED_SIGNATURES.map((k) => sigLabel(k, !earned.includes(k))).join('')}</div>`;
  const moments = prefs.diceMoments === 'flash' ? 'flash' : 'full';
  return `<div class="sec" data-key="d3-opts"><h3>${th('d3.set.title')}</h3>
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="dice3d"${on ? ' checked' : ''}${d3Possible() ? '' : ' disabled'}><span>${th('d3.set.on')}<small>${th('d3.set.onHint')}</small></span></label>${state}
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="diceOthers"${prefs.diceOthers === true ? ' checked' : ''}><span>${th('d3.set.others')}<small>${th('d3.set.othersHint')}</small></span></label></div>
    <div class="sec" data-key="d3-sig"><h3>${th('d3.set.sig')}</h3><p class="hint">${th('d3.set.sigHint')}</p>${sigs}
      <div class="row"><button type="button" class="btn" data-a="d3-preview">${ctx.icon('star')}<span>${th('d3.set.preview')}</span></button><button type="button" class="btn ghost" data-a="d3-preview" data-f="1">${th('d3.set.previewFumble')}</button></div></div>
    <div class="sec" data-key="d3-moments"><h3>${th('d3.set.moments')}</h3><p class="hint">${th('d3.set.momentsHint')}</p>
      <span class="seg" role="radiogroup" aria-label="${th('d3.set.moments')}">${['full', 'flash'].map((k) => `<label><input type="radio" name="d3-moments" value="${k}" data-a="set-pref" data-k="diceMoments"${moments === k ? ' checked' : ''}><span>${th('d3.moments.' + k)}</span></label>`).join('')}</span>${esc('')}</div>`;
}

export const desActions = {
  'dz-color': (el) => setLook({ color: el.value || undefined }),
  'dz-style': (el) => setLook({ style: el.value }),
  'dz-ink': (el) => setLook({ ink: el.value }),
  'dz-reset': (el, ctx) => {
    // 3.1 : avec une boîte à dés, seul le jeu actif revient à l'apparence par défaut (le client envoie toujours les deux)
    const box = boxOf(userPrefs());
    if (box) setUserPrefs({ diceLook: null, diceBox: { ...box, sets: box.sets.map((x) => (x.id === box.active ? { ...x, look: {} } : x)) } });
    else setUserPrefs({ diceLook: null });
    ctx.toast(ctx.t('dz.set.resetDone'), { type: 'ok' });
  },
  'dz-try': (el, ctx) => {
    // jet d'essai, seulement sur cet appareil (rien n'est enregistré) : un d20 et un d6, parfois un 20 naturel ;
    // 3.0 : en 3D quand l'appareil le permet (même chemin que les vrais jets, graine locale : rien ne part)
    const a = 1 + Math.floor(Math.random() * 20), b = 1 + Math.floor(Math.random() * 6);
    const r = { id: `try-${Date.now()}`, total: a + b, nat20: a === 20, nat1: a === 1, label: ctx.t('dz.set.tryLabel'), faces: [{ f: 20, v: a }, { f: 6, v: b }], seed: 1 + Math.floor(Math.random() * 0x7ffffffe), kind: 'check' };
    if (!(ctx.prefs?.dice3d !== false && d3Possible() && diceMotion() === 'normal')) {
      rollSound(ctx.prefs || {}, { nat20: a === 20, nat1: a === 1 }); // même règle que les vrais jets
      showMyRoll(cardOfResult(r, { faces: r.faces, nature: 'roll', look: myLook(ctx) }));
      return;
    }
    afterRoll(ctx, r, { nature: 'check' });
  },
  'dz-sig': (el) => setLook({ sig: el.value }),
  // 3.1 (VP38) : atelier
  'dz-color2': (el) => setLook({ color2: el.dataset.v || el.value || undefined }),
  'dz-engrave': (el) => setLook({ engrave: el.value }),
  'dz-symbol': (el) => setLook({ symbol: el.value }),
  'dz-trail': (el) => setLook({ trail: el.value }),
  'dz-box-use': (el, ctx) => {
    const box = boxOf(userPrefs());
    if (!box || !box.sets.some((x) => x.id === el.dataset.id)) return;
    const before = box.active;
    setBox({ ...box, active: el.dataset.id });
    const name = box.sets.find((x) => x.id === el.dataset.id)?.name || '';
    ctx.toast(ctx.t('dz.box.used', { name: name || ctx.t('dz.box.thisSet') }), { type: 'ok' });
    ctx.pushUndo(ctx.t('dz.box.useUndo'), () => { const b = boxOf(userPrefs()); if (b) setBox({ ...b, active: before }); }, { redo: () => { const b = boxOf(userPrefs()); if (b) setBox({ ...b, active: el.dataset.id }); } });
  },
  'dz-box-new': async (el, ctx) => {
    const prefs = userPrefs();
    const box = boxOf(prefs) || { sets: [{ id: newSetId(), name: ctx.t('dz.box.first'), look: cleanLook(prefs.diceLook) || {} }], active: '' };
    if (box.sets.length >= BOX_MAX) return;
    const v = await ctx.form({ title: ctx.t('dz.box.new'), fields: [{ id: 'name', label: ctx.t('dz.box.name'), value: ctx.t('dz.box.newName', { n: box.sets.length + 1 }), maxlength: 40, required: true, autofocus: true }], ok: ctx.t('dz.box.create') });
    if (!v) return;
    const id = newSetId();
    setBox({ sets: [...box.sets, { id, name: cleanSetName(v.name), look: {} }], active: id });
    ctx.toast(ctx.t('dz.box.created'), { type: 'ok' });
  },
  'dz-box-dup': (el, ctx) => {
    const prefs = userPrefs();
    const box = boxOf(prefs) || { sets: [{ id: newSetId(), name: ctx.t('dz.box.first'), look: cleanLook(prefs.diceLook) || {} }], active: '' };
    if (box.sets.length >= BOX_MAX) return;
    const src = box.sets.find((x) => x.id === box.active) || box.sets[0];
    const id = newSetId();
    setBox({ sets: [...box.sets, { id, name: cleanSetName(ctx.t('dz.box.copyOf', { name: src.name || ctx.t('dz.box.thisSet') })), look: cleanLook(prefs.diceLook) || src.look }], active: id });
    ctx.toast(ctx.t('dz.box.duplicated'), { type: 'ok' });
  },
  'dz-box-rename': async (el, ctx) => {
    const prefs = userPrefs();
    const box = boxOf(prefs) || { sets: [{ id: newSetId(), name: '', look: cleanLook(prefs.diceLook) || {} }], active: '' };
    const cur = box.sets.find((x) => x.id === box.active) || box.sets[0];
    const v = await ctx.form({ title: ctx.t('dz.box.rename'), fields: [{ id: 'name', label: ctx.t('dz.box.name'), value: cur.name || '', maxlength: 40, required: true, autofocus: true }], ok: ctx.t('ui.save') });
    if (!v) return;
    setBox({ ...box, active: cur.id, sets: box.sets.map((x) => (x.id === cur.id ? { ...x, name: cleanSetName(v.name) } : x)) });
  },
  'dz-box-del': (el, ctx) => {
    const box = boxOf(userPrefs());
    if (!box || box.sets.length < 2) return;
    const i = box.sets.findIndex((x) => x.id === box.active);
    const gone = box.sets[i];
    const rest = box.sets.filter((x) => x.id !== box.active);
    setBox({ sets: rest, active: rest[Math.max(0, i - 1)].id });
    ctx.toast(ctx.t('dz.box.removed', { name: gone.name || ctx.t('dz.box.thisSet') }), { type: 'ok' });
    ctx.pushUndo(ctx.t('dz.box.removeUndo'), () => { const b = boxOf(userPrefs()); if (!b) return; const sets = [...b.sets]; sets.splice(i, 0, gone); setBox({ sets, active: gone.id }); });
  },
  // aperçu de ma signature (ou de l'échec critique), seulement ici : il ne compte pas dans « un grand moment par minute »
  'd3-preview': async (el, ctx) => {
    const fumble = el.dataset.f === '1';
    const { grandMoment } = await import('../core/des3d/signature.js');
    grandMoment({ sig: myLook(ctx).sig, fumble, total: fumble ? 1 : 20, titre: fumble ? ctx.t('dz.fumble') : ctx.termText('Critical Hit', 'Coup critique'), motion: diceMotion() });
  },
  'd3-retry': (el, ctx) => { try { localStorage.removeItem('gdg.des3d.lent'); } catch (e) { /* */ } ctx.toast(ctx.t('d3.set.retried'), { type: 'ok' }); ctx.render(); },
};
