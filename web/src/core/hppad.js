/* Pavé de PV unique (dégâts, soins, PV temporaires), le même partout : écran Combat, bandeau « C'est à toi »,
   module Personnage, fiche. Grosses touches 1 à 10 (la valeur), +5 et +10 (ajoutés), les 3 dernières valeurs
   de l'appareil, Entrée valide, Échap ferme. Deux formes :
   - openHpPad(o) : feuille modale → Promise<{ mode, n, crit } | null> (l'appelant applique, avec annulation) ;
   - keysHtml() + data-hppad : touches posées dans un formulaire existant (fiche), qui garde ses boutons d'envoi.
   Aucune écriture ici : hpAction(r) donne l'action du moteur de règles ([action, args]). */
import { t, th } from './i18n.js';
import { icon } from './icons.js';
import { sheet } from './dom.js';
import { ls } from './util.js';

export const MODES = ['damage', 'heal', 'temp'];
/** Pavé des PV de mon personnage (myHpPad de views/_soiree.js, posé par le noyau de campagne) : le bouton du mode une main
 *  (core/pouce.js) l'appelle sans importer _soiree.js (4.0, poids-3 : un import() de ce module du noyau créait un cycle
 *  d'évaluation avec le noyau). */
export const hpPads = { mine: null };
const RECENT_KEY = 'gdg.hppad.recent';
const MODE_ICON = { damage: 'minus', heal: 'plus', temp: 'shield' };

/** Les 3 dernières valeurs validées sur cet appareil (plus récente d'abord). */
export function recentAmounts() {
  const a = ls.get(RECENT_KEY, []);
  return (Array.isArray(a) ? a : []).filter((n) => Number.isInteger(n) && n > 0 && n < 1000).slice(0, 3);
}
/** Mémorise une valeur validée. */
export function rememberAmount(n) {
  const v = Math.trunc(Number(n));
  if (!(v > 0 && v < 1000)) return;
  ls.set(RECENT_KEY, [v, ...recentAmounts().filter((x) => x !== v)].slice(0, 3));
}

/** Valeur après un toucher : « 7 » donne 7, « +5 » et « +10 » ajoutent, « C » efface. */
export function keyValue(cur, key) {
  const c = Math.max(0, Math.trunc(Number(cur) || 0));
  if (key === '+5') return Math.min(999, c + 5);
  if (key === '+10') return Math.min(999, c + 10);
  if (key === 'C') return 0;
  const n = Math.trunc(Number(key));
  return n > 0 ? Math.min(999, n) : c;
}

/** PV après l'action (aperçu) : les PV temporaires absorbent d'abord ; les PV temporaires ne s'additionnent pas. */
export function preview(hp, mode, n) {
  const cur = Number(hp?.current) || 0, max = Number(hp?.max) || 0, temp = Number(hp?.temp) || 0;
  if (mode === 'damage') { const abs = Math.min(temp, n); return { current: Math.max(0, cur - (n - abs)), temp: temp - abs, max }; }
  if (mode === 'heal') return { current: max ? Math.min(max, cur + n) : cur + n, temp, max };
  return { current: cur, temp: Math.max(temp, n), max };
}

/** Action du moteur de règles pour un résultat du pavé : [action, args]. */
export function hpAction(r) {
  if (r.mode === 'temp') return ['tempHp', { amount: r.n }];
  if (r.mode === 'heal') return ['heal', { amount: r.n }];
  return ['damage', { amount: r.n, ...(r.crit ? { crit: true } : {}) }];
}

/** Touches du pavé (à poser dans un élément [data-hppad] qui contient un champ [data-hp-amount]). */
export function keysHtml({ compact = false } = {}) {
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="hp-k" data-hpk="${n}">${n}</button>`).join('');
  const recent = recentAmounts();
  return `<div class="hp-keys${compact ? ' hp-compact' : ''}" role="group" aria-label="${th('table.hp.keys')}">${keys}
    <button type="button" class="hp-k hp-add" data-hpk="+5" aria-label="${th('table.hp.add', { n: 5 })}">+5</button>
    <button type="button" class="hp-k hp-add" data-hpk="+10" aria-label="${th('table.hp.add', { n: 10 })}">+10</button></div>
    ${recent.length ? `<div class="hp-recent" role="group" aria-label="${th('table.hp.recent')}"><span class="hp-recent-l" aria-hidden="true">${th('table.hp.recent')}</span>${recent.map((n) => `<button type="button" class="chip hp-rec" data-hpk="${n}" aria-label="${th('table.hp.recentN', { n })}">${n}</button>`).join('')}</div>` : ''}`;
}

const hpLine = (hp, key = 'table.hp.now') => (hp && hp.max != null ? `${th(key, { cur: hp.current ?? 0, max: hp.max })}${hp.temp ? ` · ${th('table.hp.temp', { n: hp.temp })}` : ''}` : '');

/**
 * Feuille du pavé. o : { title (HTML échappé), mode ('damage' par défaut), modes (MODES), hp ({ current, max, temp }) }.
 * Résout { mode, n, crit } ou null (annulé). Le bouton principal ([data-ok]) dit ce qui va se passer.
 */
export function openHpPad({ title = '', mode = 'damage', modes = MODES, hp = null } = {}) {
  return new Promise((resolve) => {
    let cur = modes.includes(mode) ? mode : modes[0];
    let done = null;
    const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
    const body = `<form class="hppad" data-hppad novalidate>
      ${hp ? `<p class="hp-now">${hpLine(hp)}</p>` : ''}
      ${modes.length > 1 ? `<div class="seg full hp-modes" role="radiogroup" aria-label="${th('table.hp.mode')}">${modes.map((m) => `<label><input type="radio" name="mode" value="${m}"${m === cur ? ' checked' : ''}><span>${icon(MODE_ICON[m])}${th('table.hp.m.' + m)}</span></label>`).join('')}</div>` : ''}
      <div class="hp-amt"><label for="f-amount">${th('table.hp.amount')}</label>
        <input id="f-amount" name="amount" type="number" inputmode="numeric" pattern="[0-9]*" min="0" max="999" step="1" data-hp-amount autocomplete="off" enterkeyhint="done"${fine ? ' autofocus' : ''}></div>
      ${keysHtml()}
      ${hp && Number(hp.current) === 0 ? `<label class="check hp-crit" data-for="damage"><input type="checkbox" name="crit"><span>${th('table.hp.crit')}</span></label>` : ''}
      <p class="hp-prev" aria-live="polite"></p>
      <p class="form-err" role="alert"></p>
      <button type="submit" hidden></button></form>`;
    const s = sheet({
      title, body, cls: 'hp-sheet',
      foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary lg hp-ok" data-ok>${th('table.hp.go.none')}</button>`,
      onClose: () => resolve(done),
    });
    const f = s.el.querySelector('form');
    const input = f.querySelector('[data-hp-amount]');
    const ok = s.el.querySelector('[data-ok]');
    const sync = () => {
      const n = Math.trunc(Number(input.value)) || 0;
      ok.textContent = n > 0 || (cur === 'temp' && input.value !== '') ? t('table.hp.go.' + cur, { n }) : t('table.hp.go.none');
      const crit = f.querySelector('.hp-crit');
      if (crit) crit.hidden = cur !== 'damage';
      const prev = f.querySelector('.hp-prev');
      if (prev) prev.textContent = hp && hp.max != null && n > 0 ? t('table.hp.after', { cur: preview(hp, cur, n).current, max: hp.max }) + (cur !== 'heal' && preview(hp, cur, n).temp ? ` · ${t('table.hp.temp', { n: preview(hp, cur, n).temp })}` : '') : '';
      f.querySelector('.form-err').textContent = '';
    };
    const submit = () => {
      const n = Math.trunc(Number(input.value));
      if (!Number.isFinite(n) || n < (cur === 'temp' ? 0 : 1) || n > 999 || input.value === '') {
        f.querySelector('.form-err').textContent = t('table.hp.invalid');
        if (fine) input.focus();
        return;
      }
      rememberAmount(n);
      done = { mode: cur, n, crit: !!f.querySelector('input[name="crit"]')?.checked && cur === 'damage' };
      s.close(true);
    };
    f.addEventListener('change', (e) => { if (e.target.name === 'mode') { cur = e.target.value; sync(); } });
    f.addEventListener('input', sync);
    f.addEventListener('hppad', sync);
    f.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    ok.onclick = submit;
    sync();
  });
}

// Touches : un seul écouteur pour tous les pavés (feuilles et formulaires), comme la délégation du cœur.
if (typeof document !== 'undefined' && !globalThis.__hppadInstalled) {
  globalThis.__hppadInstalled = true;
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest?.('[data-hpk]');
    if (!b) return;
    const root = b.closest('[data-hppad]');
    const input = root?.querySelector('[data-hp-amount]');
    if (!input) return;
    ev.preventDefault();
    input.value = String(keyValue(input.value, b.dataset.hpk));
    root.dispatchEvent(new Event('hppad', { bubbles: true }));
  });
}
