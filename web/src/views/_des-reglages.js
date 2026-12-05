/* Réglages → « Apparence des dés » : apparence des dés de chaque joueur (et du MJ), vue par les autres sur l'écran de table et
   dans l'historique des jets. Couleur (par défaut « Ma couleur », sinon celle que la campagne attribue), matière
   (styles originaux), couleur des chiffres, avec aperçu ; animation de mes jets et son des dés (facultatifs).
   Enregistré dans user.prefs.diceLook (PATCH /api/me, vérifié par le serveur : shared/dicelook.js cleanLook). */
import { setUserPrefs, userPrefs } from '../core/prefs.js';
import { DICE_PALETTE, DICE_STYLES, DICE_INK_IDS, cleanLook, contrast, normalizeLook } from '../../../shared/dicelook.js';
import { dieSvg, lookStyle, myLook, looksKey, showMyRoll, rollSound } from './_des-fx.js';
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
      <label class="check"><input type="checkbox" data-a="set-pref" data-k="diceSound"${sound ? ' checked' : ''}><span>${th('dz.set.sound')}<small>${th('dz.set.soundHint')}</small></span></label></div>`;
}

export const desActions = {
  'dz-color': (el) => setLook({ color: el.value || undefined }),
  'dz-style': (el) => setLook({ style: el.value }),
  'dz-ink': (el) => setLook({ ink: el.value }),
  'dz-reset': (el, ctx) => { setUserPrefs({ diceLook: null }); ctx.toast(ctx.t('dz.set.resetDone'), { type: 'ok' }); },
  'dz-try': (el, ctx) => {
    // jet d'essai, seulement sur cet appareil (rien n'est enregistré) : un d20 et un d6, parfois un 20 naturel
    const a = 1 + Math.floor(Math.random() * 20), b = 1 + Math.floor(Math.random() * 6);
    const r = { id: `try-${Date.now()}`, total: a + b, nat20: a === 20, nat1: a === 1, label: ctx.t('dz.set.tryLabel') };
    rollSound(ctx.prefs || {}, { nat20: a === 20, nat1: a === 1 }); // même règle que les vrais jets
    showMyRoll(cardOfResult(r, { faces: [{ f: 20, v: a }, { f: 6, v: b }], nature: 'roll', look: myLook(ctx) }));
  },
};
