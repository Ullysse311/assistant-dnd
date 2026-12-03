/* Chantier F (2.0) « Soirée » : dés physiques (vision A3). Réglage par joueur ctx.prefs.dice = 'physical' | 'app'
   (absent = 'app'). Avec les dés physiques, chaque jet de la fiche et du combat demande « J'ai lancé : __ » (deux
   champs en avantage ou désavantage, un champ par dé pour les autres dés) ; le moteur ajoute les bonus de la fiche,
   signale le 20 et le 1 naturels et propose la relance de la Chance halfeline (shared/rules/dice.js : given, dice).
   Fichier « _ » : pas une vue. Utilisé par _espace.js (rollDice, jets de la fiche et du combat) et des.js (lanceur). */
import { givenFields, readGivenValues } from './_soiree-logic.js';
import { sheet } from '../core/dom.js';
import { t, th, termText } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/util.js';
import { userPrefs } from '../core/prefs.js';

/** Le joueur lance-t-il ses vrais dés ? */
export const physicalDice = (ctx) => ((ctx?.prefs || userPrefs() || {}).dice === 'physical');
/** Bascule du réglage (enregistré avec les préférences du compte). */
export const setPhysicalDice = (ctx, on) => ctx.setPrefs({ dice: on ? 'physical' : 'app' });
export { givenFields, readGivenValues };

const MAX_FIELDS = 12;
const numInput = (name, label, max, autofocus) => `<label class="sv-die"><span>${label}</span><input name="${esc(name)}" type="number" inputmode="numeric" min="1" max="${max}" step="1" required${autofocus ? ' autofocus' : ''} enterkeyhint="done" autocomplete="off"></label>`;

/**
 * Feuille « J'ai lancé : __ ». o : { expr, label, adv, dis, kind }. Résout { given?, dice? } (valeurs saisies),
 * undefined (« Lancer avec l'appli ») ou null (annulé). Sans dé à saisir (expression sans dé), undefined tout de suite.
 */
export function askGiven(ctx, { expr, label = '', adv = false, dis = false, kind = '' } = {}) {
  const fields = givenFields(expr, { adv, dis });
  if (!fields || (!fields.d20 && !fields.dice.length) || fields.dice.length > MAX_FIELDS * 2) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const mode = fields.d20 === 2 ? (adv ? 'adv' : 'dis') : '';
    const d20 = fields.d20 ? `<fieldset class="sv-dice"><legend>${fields.d20 === 2 ? th('soir.dice.twoD20', { mode: termText(adv ? 'Advantage' : 'Disadvantage', adv ? 'Avantage' : 'Désavantage') }) : th('soir.dice.oneD20')}</legend>
        <div class="sv-dierow">${numInput('g0', fields.d20 === 2 ? t('soir.dice.dieN', { n: 1 }) : 'd20', 20, true)}${fields.d20 === 2 ? numInput('g1', t('soir.dice.dieN', { n: 2 }), 20, false) : ''}</div>
        ${mode ? `<p class="hint">${th(mode === 'adv' ? 'soir.dice.keepHigh' : 'soir.dice.keepLow')}</p>` : ''}</fieldset>` : '';
    const others = fields.dice.length ? `<fieldset class="sv-dice"><legend>${th(fields.d20 ? 'soir.dice.otherDice' : 'soir.dice.theDice')}</legend>
        <div class="sv-dierow">${fields.dice.map((x, k) => numInput('dv' + x.i, `d${x.f}`, x.f, !fields.d20 && k === 0)).join('')}</div>
        ${fields.d20 ? `<p class="hint">${th('soir.dice.othersHint')}</p>` : ''}</fieldset>` : '';
    const s = sheet({
      title: `${icon('d20')} ${th('soir.dice.title')}`,
      cls: 'sv-given',
      body: `<form class="stack tight" data-given novalidate>
        <p class="sv-given-l"><b>${esc(label || expr)}</b> <span class="muted num">${esc(expr)}</span></p>
        ${d20}${others}
        <p class="hint">${th(kind === 'attack' ? 'soir.dice.hintAttack' : 'soir.dice.hint')}</p>
        <div class="form-err" role="alert" data-err></div>
        <button type="submit" hidden></button></form>`,
      foot: `<button type="button" class="btn ghost" data-app>${icon('d20')}<span>${th('soir.dice.useApp')}</span></button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th('soir.dice.ok')}</span></button>`,
      onClose: (v) => finish(v === undefined ? null : v),
    });
    const form = s.el.querySelector('[data-given]');
    const submit = (e) => {
      e?.preventDefault();
      const values = Object.fromEntries(new FormData(form).entries());
      const r = readGivenValues(values, fields);
      if (!r.ok) {
        const err = s.el.querySelector('[data-err]');
        if (err) err.textContent = r.error === 'die' ? t('soir.dice.errDie', { f: r.f }) : r.error === 'partial' ? t('soir.dice.errPartial') : t('soir.dice.errD20');
        form.querySelector(`[name="${r.field}"]`)?.focus();
        return;
      }
      s.close({ given: r.given, dice: r.dice });
    };
    form.addEventListener('submit', submit);
    s.el.querySelector('[data-ok]').onclick = submit;
    s.el.querySelector('[data-app]').onclick = () => { done = true; resolve(undefined); s.close(undefined); };
    setTimeout(() => form.querySelector('input')?.focus(), 60);
  });
}

/** Champ « J'ai lancé » à poser dans une autre feuille (aptitude à dé, jet d'initiative) : un ou deux d20. */
export function givenFieldHtml({ id = 'given', adv = false, dis = false, label = '' } = {}) {
  const two = adv !== dis;
  return `<div class="sv-dierow" data-given-field="${esc(id)}"><span class="sv-dielab">${esc(label || t('soir.dice.rolled'))}</span>${numInput(id + '0', two ? t('soir.dice.dieN', { n: 1 }) : 'd20', 20, false)}${two ? numInput(id + '1', t('soir.dice.dieN', { n: 2 }), 20, false) : ''}</div>`;
}
/** Lit un champ posé par givenFieldHtml : [n] ou [n1, n2], ou null (vide ou invalide). */
export function readGiven(root, id = 'given') {
  const vals = [0, 1].map((i) => root.querySelector(`[name="${id}${i}"]`)).filter(Boolean).map((el) => Number(el.value));
  if (!vals.length || vals.some((n) => !Number.isInteger(n) || n < 1 || n > 20)) return null;
  return vals;
}
