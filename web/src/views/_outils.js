/* Équipe « Outils, réglages et Claude » : morceaux partagés par ses vues et ses modules (fichier « _ » : non
   enregistré comme vue). Icônes propres, chargement des données SRD statiques, recherche sans accents, lecture
   d'un flux SSE de l'IA (fetch + ReadableStream), préparation des guides Markdown, petites aides d'affichage. */
import { P } from '../core/icons.js';
import { esc } from '../core/util.js';
import { deviceLabel } from './_outils-logic.js';

export { SRD_FILTERS, CLASS_FR_EN, srdSub, buildIndex, searchIndex, parseSSE, mdPrep, deviceLabel, mdCode } from './_outils-logic.js';
import { parseSSE, mdCode } from './_outils-logic.js';

/** Markdown du cœur (liens [[entry:ID]] compris) + code en ligne. */
export const richMd = (ctx, text) => mdCode(ctx.md(text));
import { t, th, getLang } from '../core/i18n.js';
import { loadData, SRD52_ATTRIBUTION_FR } from '../core/srd-vf.js';
import { registerGlobalActions } from '../core/actions.js';
import { copy } from '../core/dom.js';
import { store } from '../core/store.js';
import { refKey, refUrl, currentRuleset, currentRulesetInfo } from '../core/ruleset.js';
import { RULESETS, rulesetName } from '../../../shared/rulesets.js';

// actions communes à mes vues et modules (préfixe ou-)
registerGlobalActions({
  'ou-copy': (el) => copy(el.dataset.text || ''),
  'ou-retry': (el) => { if (el.dataset.keyPath) store.invalidate(el.dataset.keyPath, { exact: true }); },
});

// ------------------------------------------------------------ icônes (dessins originaux, 24×24, trait)
// 4.0 (poids-3) : « upload » et « wand » viennent de views/_espace.js (noyau), dont le dessin était déjà celui affiché
// (ce fichier était évalué avant lui dans le socle) ; les redéfinir ici les changerait selon l'ordre d'évaluation
Object.assign(P, {
  printer: 'M7 9V3h10v6M7 17H4v-7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7h-3M7 14h10v7H7zM17 12h.01',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M9 21h6',
  stop: 'M7 7h10v10H7z',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  palette: 'M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8zM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  device: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  speak: 'M4 9h4l5-4v14l-5-4H4zM17 8.5a5 5 0 0 1 0 7',
  languages: 'M4 5h9M8.5 3v2M6 5c.5 3 2.5 5.5 5 7M11 5c-.5 3.5-3 6.5-6.5 8M13 21l4-10 4 10M14.3 18h5.4',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
});

// ------------------------------------------------------------ données statiques (web/data)
/** Lit un fichier JSON servi par le site (données SRD, lexique) ; 4.0 : en français, avec les textes du SRD français (vf). */
export async function loadJson(url) {
  return loadData(url);
}
/** Lecture réactive d'un fichier de web/data (mis en cache par le magasin et le service worker). */
export const useData = (ctx, file) => ctx.use(`data:/data/${file}`, { loader: () => loadJson(`/data/${file}`), ttl: 24 * 3600 * 1000 });

/** Lecture réactive d'un fichier de référence de la version de règles de la campagne (core/ruleset.js). */
export const useRefData = (ctx, file) => ctx.use(refKey(file), { loader: () => loadJson(refUrl(file)), ttl: 24 * 3600 * 1000 });

/** Attribution CC-BY-4.0 du SRD 5.2.1 (texte officiel, en anglais, tel que demandé par la licence). */
export const SRD_ATTRIBUTION = RULESETS.srd52.attribution;
/**
 * Attribution de la version de règles de la campagne affichée (texte exigé par sa licence) : en anglais, sauf le SRD 5.2.1
 * lu en français (4.0 : mention officielle du SRD français, page « Informations légales » du PDF français).
 */
export const attributionHtml = () => {
  const fr = currentRuleset() === 'srd52' && getLang() !== 'en';
  return `<p class="ou-attrib" data-key="srd-attrib-${esc(currentRuleset())}${fr ? '-fr' : ''}">${th(currentRuleset() === 'srd52' ? 'outils.srd.attrib' : 'outils.srd.attribOther', { name: currentRulesetInfo().short })} ${fr ? `<span lang="fr">${esc(SRD52_ATTRIBUTION_FR)}</span>` : `<span lang="en">${currentRulesetInfo().attribution.split('\n\n').map(esc).join('<br>')}</span>`}</p>`;
};
/** Pastille « version de règles » en tête du compendium (rien pour le SRD 5.2.1, la version historique). */
export const rulesetBadge = (ctx) => (currentRuleset() === 'srd52' ? '' : `<p class="pill line ou-ruleset" data-key="ruleset">${ctx.icon('book')}${ctx.th('outils.srd.ruleset', { name: rulesetName(currentRuleset(), ctx.lang) })}</p>`);

// ------------------------------------------------------------ flux SSE de l'IA
/**
 * Appelle l'IA en flux : POST <path>?stream=1 et lit les événements text / done / error au fil de l'eau.
 * o : { signal (AbortController), onText(texteComplet, delta) }. Résout { text, done } ; rejette avec { status, code }.
 */
export async function streamAI(path, body, { signal, onText } = {}) {
  const res = await fetch(`${path}?stream=1`, {
    method: 'POST', credentials: 'same-origin', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Grimoire': '1' },
    body: JSON.stringify(body),
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.includes('event-stream')) {
    let data = null;
    try { data = await res.json(); } catch (e) { /* corps illisible */ }
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status; err.code = data?.error?.code || (res.status === 0 ? 'offline' : 'error');
    throw err;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '', done = null;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    const r = parseSSE(end ? buf + '\n\n' : buf);
    buf = end ? '' : r.rest;
    for (const ev of r.events) {
      if (ev.event === 'text') { const d = ev.data?.d ?? ''; text += d; onText?.(text, d); }
      else if (ev.event === 'done') { done = ev.data || {}; if (typeof done.text === 'string' && done.text.length >= text.length) text = done.text; }
      else if (ev.event === 'error') { const err = new Error(ev.data?.message || 'error'); err.code = ev.data?.code || 'ai_error'; err.partial = text; throw err; }
    }
    if (end) break;
  }
  return { text, done };
}
/** Message d'erreur IA traduit côté client (les messages du flux SSE arrivent en français). */
export function aiErrorText(e) {
  if (e?.name === 'AbortError') return t('outils.ai.stopped');
  const code = e?.code || 'ai_error';
  const known = ['ai_unavailable', 'ai_auth', 'ai_rate', 'ai_overloaded', 'ai_error', 'offline', 'forbidden', 'rate_limited'];
  return known.includes(code) ? t('outils.ai.err.' + code) : (e?.message || t('outils.ai.err.ai_error'));
}

// ------------------------------------------------------------ petites aides
/** Appareil lisible depuis un User-Agent (navigateur · système). */
export const deviceName = (ua) => deviceLabel(ua) || t('outils.device.unknown');
/** Bouton « copier » (data-a="ou-copy" lit data-text). */
export const copyBtn = (text, label = t('outils.copy'), cls = 'btn sm') => `<button type="button" class="${cls}" data-a="ou-copy" data-text="${esc(text)}">${'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + P.copy + '"/></svg>'}<span>${esc(label)}</span></button>`;
/** Squelette de chargement (n lignes). */
export const skel = (n = 3) => Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${[70, 90, 55, 80][i % 4]}%"></span>`).join('');
/** Erreur de chargement lisible (message du serveur, déjà traduit, ou message générique). */
export const loadError = (e, retry = '') => `<div class="banner bad" role="alert"><span>${th('outils.loadError')}${e?.message ? ` <span class="small muted">${esc(e.message)}</span>` : ''}</span>${retry ? `<button type="button" class="btn sm" data-a="ou-retry" data-key-path="${esc(retry)}">${th('ui.retry')}</button>` : ''}</div>`;
/** Nom d'un type d'entrée. */
export const typeName = (type, n = 1) => t('outils.type.' + type, { n });
/** Base64 URL → Uint8Array (clé VAPID). */
export function b64ToU8(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** Phrase de table anglaise : les repères français entre crochets (« [nom] ») deviennent anglais. */
export const enPhrase = (s) => String(s || '').replace(/\[nom\]/gi, '[name]');

/** Synthèse vocale en anglais (prononciation des phrases de table). */
export function speakEn(text) {
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return false;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/\[([^\]]+)\]/g, '$1'));
    u.lang = 'en-GB';
    const v = speechSynthesis.getVoices().find((x) => /^en(-|_)GB/i.test(x.lang)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    u.rate = 0.92;
    speechSynthesis.speak(u);
    return true;
  } catch (e) { return false; }
}
export const canSpeak = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';

/** Dictée vocale (Web Speech API) dans un champ : renvoie une fonction d'arrêt, ou null si indisponible. */
export function dictate(field, lang, onEnd) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !field) return null;
  const r = new SR();
  r.lang = lang === 'en' ? 'en-GB' : 'fr-FR';
  r.interimResults = false; r.continuous = true;
  const base = field.value ? field.value.replace(/\s*$/, ' ') : '';
  let said = '';
  r.onresult = (ev) => { for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) said += ev.results[i][0].transcript + ' '; field.value = base + said.trim(); field.dispatchEvent(new Event('input', { bubbles: true })); };
  r.onend = () => onEnd?.();
  r.onerror = () => onEnd?.();
  try { r.start(); } catch (e) { return null; }
  return () => { try { r.stop(); } catch (e) { /* déjà arrêtée */ } };
}
/** Dictée possible : l'API existe ET la page a le droit d'utiliser le micro (en-tête Permissions-Policy). */
export const canDictate = () => {
  if (typeof window === 'undefined' || !(window.SpeechRecognition || window.webkitSpeechRecognition)) return false;
  const pp = document.permissionsPolicy || document.featurePolicy;
  try { return pp?.allowsFeature ? pp.allowsFeature('microphone') !== false : true; } catch (e) { return true; }
};

/** Date en jeu lisible, dans la langue de l'interface (calendrier de la campagne). */
export function gameDateText(date, cal, describe, weekday) {
  if (!date || !cal) return '';
  const x = describe(date, cal);
  const wd = weekday(date, cal);
  const era = cal.era ? ` ${cal.era}` : '';
  const main = x.festival ? t('outils.cal.festivalDate', { name: x.festival, day: x.day, year: x.year }) : t('outils.cal.date', { day: x.day, month: x.monthName, year: x.year });
  return `${wd ? wd + ', ' : ''}${main}${era}`;
}
