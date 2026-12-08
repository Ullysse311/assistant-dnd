/* Réglages → « Apparence des dés » : apparence des dés de chaque joueur (et du MJ), vue par les autres sur l'écran de table et
   dans l'historique des jets. Couleur (par défaut « Ma couleur », sinon celle que la campagne attribue), matière
   (styles originaux), couleur des chiffres, avec aperçu ; animation de mes jets et son des dés (facultatifs).
   3.0 (VP4, VP23) : dés en 3D (oui par défaut, repli sur les dés dessinés), voir rouler les dés des autres, signature du
   critique (vue par tous) avec aperçu, grands moments complets ou réduits à un simple éclat.
   Enregistré dans user.prefs.diceLook (PATCH /api/me, vérifié par le serveur : shared/dicelook.js cleanLook). */
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { DICE_PALETTE, DICE_STYLES, DICE_INK_IDS, DICE_SIGNATURES, cleanLook, contrast, normalizeLook } from '../../../shared/dicelook.js';
import { dieSvg, lookStyle, myLook, looksKey, showMyRoll, rollSound, diceMotion, d3Possible, afterRoll } from './_des-fx.js';
import { cardOfResult } from './_des-logic.js';

/** Change une partie de l’apparence des dés (undefined retire le choix : retour à la valeur par défaut). */
function setLook(patch) {
  const cur = userPrefs().diceLook || {};
  const next = cleanLook({ ...cur, ...patch });
  setUserPrefs({ diceLook: next });
}
// couleur libre (<input type="color">) : l'évènement « change » de ce champ n'est pas dans la délégation commune
let installed = false;
function install() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('change', (e) => { const el = e.target; if (el?.matches?.('input[type="color"][data-dz-custom]')) setLook({ color: el.value }); });
}

const SAMPLE = [{ f: 20, v: 17 }, { f: 12, v: 9 }, { f: 10, v: 4 }, { f: 8, v: 6 }, { f: 6, v: 3 }, { f: 4, v: 2 }];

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
  const anim = prefs.diceAnim !== false;
  const sound = prefs.diceSound === true || (prefs.diceSound === undefined && !!prefs.sounds);
  return `<p class="hint">${th('dz.set.hint')}</p>
    <div class="sec dz-set" data-key="dz-look">${preview}
      <div class="row"><button type="button" class="btn" data-a="dz-try">${icon('dice')}<span>${th('dz.set.try')}</span></button>${cleanLook(raw) ? `<button type="button" class="btn ghost" data-a="dz-reset">${icon('undo')}<span>${th('dz.set.reset')}</span></button>` : ''}</div></div>
    <div class="sec" data-key="dz-color"><h3>${th('dz.set.color')}</h3>${colors}</div>
    <div class="sec" data-key="dz-style"><h3>${th('dz.set.style')}</h3>${styles}</div>
    <div class="sec" data-key="dz-ink"><h3>${th('dz.set.ink')}</h3>${inks}${low}</div>
    <div class="sec" data-key="dz-opts"><h3>${th('dz.set.options')}</h3>
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="diceAnim"${anim ? ' checked' : ''}><span>${th('dz.set.anim')}<small>${th('dz.set.animHint')}</small></span></label>
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="diceSound"${sound ? ' checked' : ''}><span>${th('dz.set.sound')}<small>${th('dz.set.soundHint')}</small></span></label></div>
    ${d3Html(ctx, look)}`;
}

// 3.0 : dés 3D, jets des autres, signature du critique, grands moments
const SIG_COLOR = { flames: '#e0662a', frost: '#7cc4e8', lightning: '#8fb3ff', petals: '#e889b0', shadows: '#5b3a8a' };
function slowFlag() { try { const at = Number(localStorage.getItem('gdg.des3d.lent')); return !!at && Date.now() - at < 30 * 86400000; } catch (e) { return false; } }
function d3Html(ctx, look) {
  const { th, esc } = ctx;
  const prefs = ctx.prefs || {};
  const on = prefs.dice3d !== false;
  const webgl = typeof window !== 'undefined' && typeof window.WebGL2RenderingContext !== 'undefined';
  const state = !webgl ? `<p class="hint warn" data-key="d3-absent">${th('d3.set.absent')}</p>`
    : slowFlag() ? `<p class="hint warn" data-key="d3-slow">${th('d3.set.slow')} <button type="button" class="btn sm" data-a="d3-retry">${th('d3.set.retry')}</button></p>`
      : diceMotion() !== 'normal' ? `<p class="hint" data-key="d3-reduced">${th('d3.set.reduced')}</p>` : '';
  const sigs = `<div class="dz-sigs" role="radiogroup" aria-label="${th('d3.set.sig')}">${DICE_SIGNATURES.map((k) => `<label class="dz-sig" data-key="d3s-${k}" style="--sig:${SIG_COLOR[k]}"><input type="radio" name="d3-sig" value="${k}" data-a="dz-sig"${look.sig === k ? ' checked' : ''}><span class="dz-sig-ic" aria-hidden="true"></span><span>${th('d3.sig.' + k)}</span></label>`).join('')}</div>`;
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
  'dz-reset': (el, ctx) => { setUserPrefs({ diceLook: null }); ctx.toast(ctx.t('dz.set.resetDone'), { type: 'ok' }); },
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
  // aperçu de ma signature (ou de l'échec critique), seulement ici : il ne compte pas dans « un grand moment par minute »
  'd3-preview': async (el, ctx) => {
    const fumble = el.dataset.f === '1';
    const { grandMoment } = await import('../core/des3d/signature.js');
    grandMoment({ sig: myLook(ctx).sig, fumble, total: fumble ? 1 : 20, titre: fumble ? ctx.t('dz.fumble') : ctx.termText('Critical Hit', 'Coup critique'), motion: diceMotion() });
  },
  'd3-retry': (el, ctx) => { try { localStorage.removeItem('gdg.des3d.lent'); } catch (e) { /* */ } ctx.toast(ctx.t('d3.set.retried'), { type: 'ok' }); ctx.render(); },
};
