/* Phrases « à dire » (R13) : morceaux d'interface réutilisables (fichier « _ » : pas une vue).
   - usePhrases(ctx, character) : { common, mine, features } calculés par shared/phrases.js depuis derive()
     (mémorisés par version de fiche), avec les données SRD des classes (noms FR des aptitudes, textes).
   - phraseLi(ctx, p) : une ligne de liste (situation, phrase anglaise, traduction, coût, Écouter, Copier).
   - sayButtons(ctx, text) : « Écouter » et « Copier » pour n'importe quelle phrase anglaise.
   - featureLi(ctx, f) : une aptitude de « Mes aptitudes » (type d'action, coût, résumé SRD, lien vers la fiche SRD).
   Prévu pour la fiche et la carte de combat (phase 2) : sayButtons(ctx, phraseById(list, 's-atk-…').en). */
import { phrasesFor, localize } from '../../../shared/phrases.js';
import { useData, canSpeak, enPhrase, speakEn } from './_outils.js';
import { registerGlobalActions } from '../core/actions.js';
import { toast } from '../core/dom.js';
import { t } from '../core/i18n.js';

// « Écouter » utilisable partout (fiche, combat, modules) : synthèse vocale anglaise
registerGlobalActions({ 'reg-speak': (el) => { if (!speakEn(el.dataset.text)) toast(t('outils.lex.noSpeech'), { type: 'warn' }); } });

const memo = new WeakMap();
/** Phrases d'un personnage (fiche complète, accès propriétaire ou « full ») et socle commun. */
export function usePhrases(ctx, character) {
  const srd = useData(ctx, 'srd-classes.json').data || null;
  const sheet = character?.sheet || null;
  const style = ctx.prefs?.termsStyle || 'bilingual';
  const key = sheet || memo;
  const hit = memo.get(key);
  if (hit && hit.srd === srd && hit.style === style) return hit.value;
  const value = phrasesFor(sheet, { termsStyle: style, srd });
  memo.set(key, { srd, style, value });
  return value;
}
export const phraseById = (list, id) => (list || []).find((p) => p.id === id) || null;

/** Boutons Écouter (synthèse vocale anglaise) et Copier. */
export function sayButtons(ctx, text) {
  const say = enPhrase(text);
  return `<span class="reg-say">${canSpeak() ? `<button type="button" class="iconbtn sm" data-a="reg-speak" data-text="${ctx.esc(say)}" aria-label="${ctx.th('outils.lex.speak', { text: say })}" title="${ctx.th('outils.lex.speakShort')}">${ctx.icon('speak')}</button>` : ''}<button type="button" class="iconbtn sm" data-a="ou-copy" data-text="${ctx.esc(say)}" aria-label="${ctx.th('reg.say.copy', { text: say })}" title="${ctx.th('reg.say.copyShort')}">${ctx.icon('copy')}</button></span>`;
}
/** Ligne d'une phrase. */
export function phraseLi(ctx, p, i = 0) {
  const l = localize(p, ctx.lang);
  const en = ctx.lang === 'en';
  return `<li data-key="ph-${ctx.esc(p.id || i)}" class="reg-phrase"><span class="grow"><span class="s">${ctx.esc(l.sit)}</span>${l.cost ? ` <span class="pill line reg-cost">${ctx.esc(l.cost)}</span>` : ''}<br><b lang="en">${ctx.esc(enPhrase(l.say))}</b>${en || !l.tr ? '' : `<br><span class="small muted" lang="fr">${ctx.esc(l.tr)}</span>`}</span>${sayButtons(ctx, l.say)}</li>`;
}
/** Filtre texte (sans accents) sur une phrase, dans la langue de l'interface. */
export function phraseMatch(ctx, p, q) {
  const n = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const f = n(q).trim();
  if (!f) return true;
  return [p.en, p.sit?.[ctx.lang === 'en' ? 'en' : 'fr'], ctx.lang === 'en' ? '' : p.fr].some((x) => n(x).includes(f));
}
const ACT = { bonus: ['Bonus Action', 'Action bonus'], reaction: ['Reaction', 'Réaction'], magic: ['Magic', 'Magie'] };
/** Une aptitude de « Mes aptitudes ». srdHref(kind, id) : lien vers la fiche du compendium (ou null). */
export function featureLi(ctx, f, srdHref) {
  const { esc } = ctx;
  const act = f.act && ACT[f.act] ? `<span class="pill reg-act reg-act-${esc(f.act)}">${ctx.term(ACT[f.act][0], ACT[f.act][1], { bold: false })}</span>` : '';
  const cost = f.cost ? `<span class="pill line reg-cost">${esc(ctx.lang === 'en' ? f.cost.en : f.cost.fr)}</span>` : '';
  const lv = f.lv ? `<span class="small muted">${ctx.th('outils.srd.level', { n: f.lv })}</span>` : '';
  const href = f.srd && srdHref ? srdHref(f.srd.kind, f.srd.id) : '';
  const name = ctx.term(f.en, f.fr);
  return `<li data-key="ft-${esc(f.id)}" class="reg-feat"><span class="grow"><span class="reg-feat-t">${href ? `<a href="${esc(href)}">${name}</a>` : name} ${lv}</span>
    ${act || cost ? `<span class="reg-feat-m">${act}${cost}</span>` : ''}${f.sum ? `<span class="small muted reg-feat-s" lang="en">${esc(f.sum)}</span>` : ''}</span></li>`;
}
