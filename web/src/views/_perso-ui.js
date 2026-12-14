/* Chantier G2 : morceaux d'interface communs à « Mes sorts », à la création guidée et à la montée de niveau
   (feuilles à étapes, segments, fiches de sort FR/EN, données SRD chargées à la demande). */
import { t, th, termText, term, getLang, onLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { sheet as openSheet, morph } from '../core/dom.js';
import { store } from '../core/store.js';
import { md } from '../core/util.js';
import { castTimeText, rangeText, durationText, componentsText } from './_perso-logic.js';
import { loadData, texte, vfOf, langue } from '../core/srd-vf.js';

const LANG = () => (getLang() === 'en' ? 'en' : 'fr');

// ------------------------------------------------------------ données SRD (même cache que les autres écrans : data:/data/…)
// 4.0 : en français, fiches avec les textes officiels du SRD français (vf, core/srd-vf.js)
const loadJson = (url) => loadData(url);
export const dataKey = (file) => `data:/data/${file}`;
/** Lecture réactive pendant un rendu de vue. */
export const useSrd = (ctx, file) => ctx.use(dataKey(file), { loader: () => loadJson(`/data/${file}`), ttl: 24 * 3600 * 1000 });
/** Chargement hors rendu (feuilles) : promesse des données, ou [] si le fichier ne vient pas (hors ligne). */
export async function srdData(file) {
  const cur = store.get(dataKey(file));
  if (cur) return cur;
  try { return await store.fetch(dataKey(file), { loader: () => loadJson(`/data/${file}`) }); } catch (e) { return []; }
}

// ------------------------------------------------------------ feuilles à étapes
/**
 * Feuille dont le corps se redessine (morph : le focus et la saisie en cours sont gardés). Gestionnaires :
 * data-sa (clic), data-sc (changement), data-si (saisie, sans redessin automatique), form[data-sf] (envoi).
 */
export function flowSheet({ title, wide = false, cls = '', render, handlers = {}, onClose, foot = '' }) {
  // 4.0 (finitions-b) : titre donné par une fonction : recalculé (avec le corps) quand des textes arrivent ou que la langue
  // change pendant que la feuille est ouverte (jamais de clé brute qui reste dans un titre)
  const titleOf = typeof title === 'function' ? title : () => title;
  let off = null;
  const s = openSheet({ title: titleOf(), wide, cls, body: render(), foot, onClose: (v) => { off?.(); onClose && onClose(v); } });
  off = onLang(() => { if (!s.el.isConnected) { off?.(); return; } if (typeof title === 'function') s.setTitle(titleOf()); s.redraw(); });
  s.redraw = () => { morph(s.el.querySelector('.sheet-b'), render()); const f = s.el.querySelector('[data-autofocus]'); if (f && !s.el.contains(document.activeElement)) setTimeout(() => f.focus(), 20); };
  s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-sa]'); if (b && !b.disabled && handlers[b.dataset.sa]) { ev.preventDefault(); handlers[b.dataset.sa](b, s, ev); } });
  s.el.addEventListener('submit', (ev) => { ev.preventDefault(); const f = ev.target.closest('form[data-sf]'); if (f && handlers[f.dataset.sf]) handlers[f.dataset.sf](f, s, ev); });
  s.el.addEventListener('change', (ev) => { const b = ev.target.closest('[data-sc]'); if (b && handlers[b.dataset.sc]) handlers[b.dataset.sc](b, s, ev); });
  s.el.addEventListener('input', (ev) => { const b = ev.target.closest('[data-si]'); if (b && handlers[b.dataset.si]) handlers[b.dataset.si](b, s, ev); });
  return s;
}
/** Groupe de boutons radio (segments du design v2). options : [[valeur, libellé]]. */
export const seg = (name, options, value, label, { sm = false, full = false, sc = '', a = '' } = {}) => `<span class="seg${sm ? ' sm' : ''}${full ? ' full' : ''}" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, l]) => `<label><input type="radio" name="${esc(name)}" value="${esc(v)}"${String(v) === String(value) ? ' checked' : ''}${sc ? ` data-sc="${esc(sc)}"` : ''}${a ? ` data-a="${esc(a)}"` : ''}><span>${esc(l)}</span></label>`).join('')}</span>`;
/** Case à cocher en puce (choix multiples : compétences, sorts, langues) ; peek : attribut d'aperçu (_peek.js). */
export const pick = (name, value, label, on, { disabled = false, sc = '', extra = '', badge = '', peek = '' } = {}) => `<label class="g2-pick${on ? ' on' : ''}${disabled ? ' off' : ''}"${peek}><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${on ? ' checked' : ''}${disabled && !on ? ' disabled' : ''}${sc ? ` data-sc="${esc(sc)}"` : ''}${extra}><span>${label}${badge}</span></label>`;
/** Points d'étapes (étape courante annoncée). */
export const stepsHtml = (steps, cur, labels) => `<ol class="g2-steps" aria-label="${th('g2.steps')}">${steps.map((s, i) => `<li${s === cur ? ' aria-current="step" class="on"' : steps.indexOf(cur) > i ? ' class="done"' : ''}><span class="sr">${esc(labels[s] || s)}</span><span aria-hidden="true">${i + 1}</span></li>`).join('')}</ol>`;

// ------------------------------------------------------------ sorts
/** Niveau d'un sort : « Sort mineur » ou « Niveau 3 ». */
export const spellLevelText = (lvl) => (Number(lvl) === 0 ? t('g2.sp.cantrip') : t('g2.sp.level', { n: lvl }));
/** Nom d'un sort au format du joueur (HTML). */
export const spellName = (v) => term(v.en, v.fr);
/** Petites étiquettes d'un sort : niveau, école, concentration, rituel. */
export function spellTags(v, { level = true } = {}) {
  return `<span class="g2-tags">${level ? `<span class="pill line">${esc(spellLevelText(v.level))}</span>` : ''}${v.school ? `<span class="pill line">${esc(termText(v.school, v.schoolFr))}</span>` : ''}${v.conc ? `<span class="pill warn" title="${esc(termText('Concentration', 'Concentration'))}">${esc(t('g2.sp.concShort'))}</span>` : ''}${v.ritual ? `<span class="pill" title="${esc(termText('Ritual', 'Rituel'))}">${esc(t('g2.sp.ritualShort'))}</span>` : ''}</span>`;
}
/** Ligne courte : temps d'incantation · portée. */
export const spellBrief = (v) => [castTimeText(v.ct, LANG(), termText), rangeText(v.rng, LANG(), termText)].filter(Boolean).join(' · ');
/**
 * Fiche complète d'un sort (temps, portée, composantes, durée, concentration, rituel, texte). 4.0 : en français, texte
 * officiel du SRD français quand le sort le porte (v.vf) ; sinon le texte anglais du SRD, signalé.
 */
export function spellCardHtml(v) {
  const L = (en, fr) => esc(termText(en, fr));
  const vf = vfOf(LANG(), v); // 4.2 : sort maison traduit (vf, ou ven pour un lecteur anglais)
  const rows = [
    [L('Casting Time', 'Temps d’incantation'), esc(vf?.ct || castTimeText(v.ct, LANG(), termText))],
    [L('Range', 'Portée'), esc(vf?.rng || rangeText(v.rng, LANG(), termText))],
    [L('Components', 'Composantes'), vf?.cmp ? esc(vf.cmp) : esc(componentsText(v.cmp)) + (v.mat ? ` <span class="small muted" lang="en">(${esc(v.mat)})</span>` : '')],
    [L('Duration', 'Durée'), esc(vf?.dur || durationText(v.dur, LANG()))],
    [L('Concentration', 'Concentration'), esc(t(v.conc ? 'g2.yes' : 'g2.no'))],
    [L('Ritual', 'Rituel'), esc(t(v.ritual ? 'g2.yes' : 'g2.no'))],
  ].filter(([, x]) => x);
  const d = texte(LANG(), v, 'd'), h = texte(LANG(), v, 'hl'), lg = langue(LANG(), v, 'd');
  const body = d ? `<div class="prose g2-sptext" lang="${lg}">${md(d)}</div>` : `<p class="muted small">${th('g2.sp.noText')}</p>`;
  const hl = h ? `<div class="prose g2-sptext" lang="${langue(LANG(), v, 'hl')}"><p><b>${L('Using a Higher-Level Spell Slot', 'Emplacement de niveau supérieur')}.</b> ${esc(String(h).replace(/\*\*/g, ''))}</p></div>` : '';
  return `<dl class="g2-facts">${rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${x}</dd></div>`).join('')}</dl>${body}${hl}${LANG() === 'fr' && v.d && !vf?.d ? `<p class="xsmall muted">${th('g2.sp.textEn')}</p>` : ''}`;
}
export { LANG };
