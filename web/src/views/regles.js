/* Règles (équipe Outils) : compendium SRD 5.2.1 en français et en anglais (recherche instantanée sans accents,
   filtres par genre, fiches détaillées bien mises en forme, favoris), lexique de table (phrases, actions, termes,
   compétences, prononciation anglaise) et aide de la barre de commande. Attribution CC-BY-4.0 toujours visible.
   Routes : #/c/<cid>/regles · #/c/<cid>/regles/<genre>/<id> (fiche) · ?tab=lexique|commandes */
import { helpFor } from '../../../shared/rules/parser.js';
import { SKILLS, ABILITIES } from '../../../shared/i18n-terms.js';
import { blocks, L, kv, monsterBody } from './_bloc-stats.js';
import { setUserPrefs } from '../core/prefs.js';
import { useData, useRefData, rulesetBadge, buildIndex, searchIndex, srdSub, SRD_FILTERS, attributionHtml, skel, speakEn, canSpeak, CLASS_FR_EN } from './_outils.js';
import { usePhrases, phraseLi, phraseMatch, featureLi } from './_dire.js';
import * as W from './_wiki.js';
import { myChars, act } from './_espace.js';
import { srdItemArgs } from './_g1-logic.js';
import { srdApi, currentRuleset, homebrewOnly, hiddenRefs, isRefHidden } from '../core/ruleset.js';
import { texte, langue, vfOf, sousListe } from '../core/srd-vf.js';
import { applyHidden } from './_masquer-logic.js';
import { scaleTools, scaleActions } from './_echelle.js';
import { FACET_KINDS, FACET_FILE, FACETS, facetMap, facetOptions, facetLabel, cleanCriteria, applyFacets } from './_regles-filtres-logic.js';
import { crText } from './_mj-scale.js';
import { listsPanel, addToListBtn, listActions, useLists } from './_listes.js';
import { toggleHidden } from './_masquer.js';
import { printBtn } from './_imprimer-logic.js';
import { equipType, damageText, propsText, knownText, costText, weightText, sizeText, ruleTags } from './_traductions-logic.js';
import { getClass } from '../../../shared/rules/classes.js';
import { splitDistName } from '../core/units.js';
import { figureVisuel, vignette, useIcones, useVisuels, visuelsActions, visuelsBouton, creditsPage } from './_visuels.js';

const normKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
import { rulesetName } from '../../../shared/rulesets.js';

const TABS = ['srd', 'lexique', 'commandes'];
/** Exemples de recherche proposés sur l'écran d'accueil du compendium (genre:id de l'index SRD). */
const START_EXAMPLES = ['aptitude:rogue-sneak-attack', 'aptitude:rogue_sneak-attack', 'sort:fireball', 'etat:g-grappled-condition', 'monstre:goblin-warrior', 'monstre:goblin', 'equipement:potion-of-healing'];
const favKey = (kind, id) => `${kind}:${id}`;
export const favorites = (ctx) => (Array.isArray(ctx.prefs.srdFavs) ? ctx.prefs.srdFavs : []);
export function toggleFav(ctx, kind, id) {
  const k = favKey(kind, id);
  const cur = favorites(ctx);
  const on = !cur.includes(k);
  setUserPrefs({ srdFavs: on ? [k, ...cur].slice(0, 100) : cur.filter((x) => x !== k) });
  return on;
}
/** Index SRD (srd-index.json + classes) prêt pour la recherche, ou null pendant le chargement. */
export function useIndex(ctx) {
  const raw = useRefData(ctx, 'srd-index.json');
  const cls = useRefData(ctx, 'srd-classes.json');
  // contenu maison de la campagne (version personnalisée) : ajouté en tête ; genres « maison seulement » : SRD retiré
  const hb = ctx.cid && ctx.role ? ctx.use(ctx.path('/homebrew/index')) : null;
  if (raw.error) return { error: raw.error };
  if (!raw.data) return { loading: true };
  const only = new Set(hb?.data?.only || homebrewOnly());
  const mine = (hb?.data?.items || []).map((r) => ({ ...r, key: normKey(`${r.en} ${r.fr || ''}`) }));
  // fiches masquées par le MJ (settings.hiddenRefs) : retirées pour les joueurs, marquées pour le MJ
  const base = applyHidden(buildIndex(raw.data, cls.data).filter((r) => !only.has(r.kind)), hiddenRefs(), { gm: ctx.role === 'gm' });
  return { list: [...mine, ...base] };
}
export const entryHref = (ctx, r) => ctx.href({ cid: ctx.cid, view: 'regles', id: r.kind, rest: [r.id] });

// ------------------------------------------------------------ mise en forme des fiches
// 3.1 (lot 7, IA1) : aides de mise en forme et bloc de statistiques dans _bloc-stats.js (pur : aussi la vue MCP Apps)
export { monsterBody };

// 4.0 : un joueur en français lit les textes officiels du SRD français (x.vf, joints par le serveur ou core/srd-vf.js)
const T = (ctx, x, k) => texte(ctx.lang, x, k);
const LG = (ctx, x, k) => langue(ctx.lang, x, k);
function spellBody(ctx, x) {
  const { esc } = ctx;
  const level = x.lvl === 0 ? ctx.th('outils.srd.cantrip') : ctx.th('outils.srd.level', { n: x.lvl });
  const school = ctx.term(x.sch, x.schfr);
  const vf = vfOf(ctx.lang, x);
  const cmp = vf?.cmp ? `<span lang="fr">${esc(vf.cmp)}</span>` : esc(x.cmp) + (x.mat ? ` <span class="small muted">(${esc(x.mat)})</span>` : '');
  return `<p class="ou-sub">${level} · ${school}${x.rit ? ` · ${L(ctx, 'Ritual', 'Rituel')}` : ''}</p>
    ${kv(ctx, [[L(ctx, 'Casting Time', 'Temps d’incantation'), esc(T(ctx, x, 'ct'))], [L(ctx, 'Range', 'Portée'), esc(T(ctx, x, 'rng'))], [L(ctx, 'Components', 'Composantes'), cmp],
      [L(ctx, 'Duration', 'Durée'), esc(T(ctx, x, 'dur'))], [L(ctx, 'Concentration', 'Concentration'), x.conc ? ctx.th('outils.srd.yes') : ctx.th('outils.srd.no')], [ctx.th('outils.srd.classes'), esc((x.cls || []).map((c) => ctx.termText(c, Object.keys(CLASS_FR_EN).find((k) => CLASS_FR_EN[k] === c) || '')).join(', '))]])}
    <div class="prose" lang="${LG(ctx, x, 'd')}">${ctx.md(T(ctx, x, 'd') || '')}</div>
    ${T(ctx, x, 'hl') ? `<div class="prose" lang="${LG(ctx, x, 'hl')}"><p><b>${L(ctx, 'Using a Higher-Level Spell Slot', 'Emplacement de niveau supérieur')}.</b> ${esc(String(T(ctx, x, 'hl')).replace(/\*\*/g, ''))}</p></div>` : ''}`;
}
function itemBody(ctx, x) {
  const { esc } = ctx;
  const vf = vfOf(ctx.lang, x);
  const sub = vf?.ty ? `<p class="ou-sub" lang="fr">${esc(vf.ty)}</p>` : `<p class="ou-sub">${esc(x.cat || '')} · ${ctx.term(x.rar, x.rarfr)}${x.att ? ` · ${L(ctx, 'Requires Attunement', 'Harmonisation requise')}` : ''}</p>`;
  return `${sub}<div class="prose" lang="${LG(ctx, x, 'd')}">${ctx.md(T(ctx, x, 'd') || '')}</div>`;
}
// 4.2 (traductions) : catégorie, dégâts, propriétés, botte, prix, poids et portée d'un équipement dans la langue du
// lecteur (termes de jeu selon son style, distances selon ses unités) ; une valeur inconnue reste en anglais, marquée
function equipBody(ctx, x) {
  const { esc } = ctx;
  const tm = (en, fr) => ctx.term(en, fr, { bold: false });
  const en = (v) => (v ? `<span lang="en">${esc(v)}</span>` : '');
  const cat = equipType(x.cat, tm) || en((x.cat || []).slice(0, 2).join(' · '));
  const rg = x.rg ? (x.pr || []).some((p) => /^(Ammunition|Thrown)\b/.test(p)) || !/^\d+$/.test(String(x.rg)) ? esc(ctx.distText(x.rg)) : esc(ctx.dist(Number(x.rg))) : '';
  return `<p class="ou-sub">${cat}</p>
    ${kv(ctx, [[L(ctx, 'Cost', 'Prix'), esc(costText(x.q, x.u, ctx.lang))], [L(ctx, 'Weight', 'Poids'), esc(weightText(x.w, ctx.lang))], [L(ctx, 'Damage', 'Dégâts'), x.dmg ? damageText(x.dmg, tm, esc) || en(x.dmg) : ''],
      [L(ctx, 'Armor Class', 'Classe d’armure'), esc(x.ca || '')], [L(ctx, 'Properties', 'Propriétés'), x.pr?.length ? propsText(x.pr, { lang: ctx.lang, termText: tm, dist: ctx.distText, esc }) || en(x.pr.join(', ')) : ''],
      [L(ctx, 'Mastery', 'Botte'), x.ma ? knownText(x.ma, tm) || en(x.ma) : ''], [L(ctx, 'Range', 'Portée'), rg]])}
    ${T(ctx, x, 'd') ? `<div class="prose" lang="${LG(ctx, x, 'd')}">${ctx.md(T(ctx, x, 'd'))}</div>` : ''}`;
}
/** « Ajouter au sac » : un objet ou un équipement du SRD va dans le sac d'un de mes personnages (moteur : itemAdd, annulable). */
function toBagHtml(ctx, kind, id, x) {
  const mine = myChars(ctx).list.filter((c) => c.access === 'owner' && c.status !== 'dead' && c.status !== 'retired');
  if (!mine.length || !x?.n) return '';
  const { esc, icon, th } = ctx;
  const btn = (c) => `<button type="button" class="btn sm" data-a="reg-tobag" data-kind="${esc(kind)}" data-id="${esc(id)}" data-char="${esc(c.id)}">${icon('plus')}<span>${th('reg.srd.toBag', { name: c.name })}</span></button>`;
  return `<div class="row wrap reg-tobag" data-key="tobag" role="group" aria-label="${th('reg.srd.toBagShort')}">${mine.slice(0, 4).map(btn).join('')}</div>`;
}
/** Nom français d'une sous-classe du SRD d'après sa classe et son nom anglais (shared/rules/classes.js), ou ''. */
const subFr = (cls, sub) => Object.values(getClass(cls)?.subclasses || {}).find((v) => v.en === sub)?.fr || '';
function classBody(ctx, x) {
  const { th } = ctx;
  // finitions-b : texte officiel français de chaque aptitude (vf, d'après sa place dans la classe)
  const feats = sousListe(ctx.lang, x, 'f').slice().sort((a, b) => (a.lv || 0) - (b.lv || 0));
  return `<p class="ou-sub">${th('outils.srd.hitDie', { d: x.hd })}</p>
    <div class="stack tight">${feats.map((f, i) => `<details class="ou-details" data-key="cf-${i}"><summary><span class="pill line">${th('outils.srd.level', { n: f.lv })}</span> ${ctx.term(f.n, f.fr)}${f.sub ? ` <span class="small muted">(${ctx.term(f.sub, subFr(x.n, f.sub), { bold: false })})</span>` : ''}</summary><div class="prose" lang="${LG(ctx, f, 'd')}">${ctx.md(T(ctx, f, 'd') || '')}</div></details>`).join('')}</div>`;
}
/** Nom d'un trait d'espèce : « Darkvision (60 ft.) » → terme sans la distance, puis la distance selon les unités du compte
 *  (4.2, traductions : plus de « Darkvision (60 ft.) (Vision dans le noir) » pour un joueur en français). */
function traitName(ctx, t) {
  const s = splitDistName(t.n, t.fr);
  return `${ctx.termText(s.en, s.fr)}${s.ft ? ` (${ctx.dist(s.ft)})` : ''}`;
}
function genericBody(ctx, kind, x) {
  const { esc, th } = ctx;
  const meta = [];
  // 4.2 (traductions) : classe, sous-classe et devise d'une sous-classe en français (nom officiel, devise du SRD français)
  const clsFr = (c) => Object.keys(CLASS_FR_EN).find((k) => CLASS_FR_EN[k] === c) || '';
  if (kind === 'aptitude') meta.push(`${ctx.term(x.cls, clsFr(x.cls))} · ${th('outils.srd.level', { n: x.lv })}${x.sub ? ` · ${ctx.term(x.sub, subFr(x.cls, x.sub))}` : ''}`);
  if (kind === 'sousclasse') meta.push(`${ctx.term(x.cls, clsFr(x.cls))}${T(ctx, x, 'sum') ? ` · <span lang="${LG(ctx, x, 'sum')}">${esc(T(ctx, x, 'sum'))}</span>` : ''}`);
  // 4.0 : catégorie et prérequis d'un don, type d'un poison, tels que le SRD français les écrit (vf.ty)
  const vty = vfOf(ctx.lang, x)?.ty;
  if (kind === 'don' && vty) meta.push(`<span lang="fr">${esc(vty)}</span>`);
  else if (kind === 'don' && x.ty) meta.push(`${L(ctx, 'Feat', 'Don')} · <span lang="en">${esc(x.ty)}</span>`);
  if (kind === 'espece') meta.push(`${sizeText(x.sz, { lang: ctx.lang, termText: (en, fr) => ctx.term(en, fr, { bold: false }) }) || `<span lang="en">${esc(x.sz || '')}</span>`}${x.spd ? ` · ${L(ctx, 'Speed', 'Vitesse')} ${esc(ctx.dist(Number(x.spd) || 0))}` : ''}`);
  if (kind === 'poison' && vty) meta.push(`<span lang="fr">${esc(vty)}</span>${x.cost ? ` · ${esc(x.cost)} po` : ''}`);
  else if (kind === 'poison') meta.push(`<span lang="en">${esc(x.ty || '')}${x.cost ? ` · ${esc(x.cost)} gp` : ''}</span>`);
  if (x.tag || x.src) meta.push(ruleTags(x, ctx.lang).map((v) => `<span lang="${v.lang}">${esc(v.text)}</span>`).join(' · '));
  // traits d'espèce et aptitudes de sous-classe : texte officiel français d'après leur place (finitions-b) ; les traits
  // d'un monstre (vf.tr déjà rangée) restent lus par T()
  const tr = kind === 'espece' ? sousListe(ctx.lang, x, 'tr').map((t) => (Array.isArray(t) ? { n: t[0], d: t[1] } : t)).map((t) => (t && typeof t === 'object' && (t.n || t.d) ? `<div class="ou-trait"><div class="prose" lang="${LG(ctx, t, 'd')}">${ctx.md(`**${traitName(ctx, t).replace(/\*/g, '')}.** ${T(ctx, t, 'd') || ''}`)}</div></div>` : '')).join('') : blocks(ctx, T(ctx, x, 'tr'));
  return `${meta.length ? `<p class="ou-sub">${meta.join(' · ')}</p>` : ''}<div class="prose" lang="${LG(ctx, x, 'd')}">${ctx.md(T(ctx, x, 'd') || '')}</div>${tr}
    ${Array.isArray(x.f) && x.f.length ? `<div class="stack tight">${sousListe(ctx.lang, x, 'f').map((f, i) => `<details class="ou-details" data-key="sf-${i}"><summary>${f.lv ? `<span class="pill line">${th('outils.srd.level', { n: f.lv })}</span> ` : ''}${ctx.term(f.n, f.fr)}</summary><div class="prose" lang="${LG(ctx, f, 'd')}">${ctx.md(T(ctx, f, 'd') || '')}</div></details>`).join('')}</div>` : ''}`;
}

/**
 * Monstre : statistiques selon le réglage du MJ (jamais / après révélation / toujours), même règle que la recherche et
 * le bestiaire (useSrdStats). Le MJ voit tout et règle le mode ; chacun peut ajouter la créature à la base commune.
 */
function monsterGate(ctx, id, x, { tools = true, homebrew = false } = {}) {
  const { th, icon } = ctx;
  const rule = W.useSrdStats(ctx);
  const add = tools && W.canCreate(ctx) ? `<p><button type="button" class="btn sm" data-a="reg-bestiary" data-id="${ctx.esc(id)}" data-en="${ctx.esc(x.n || '')}" data-fr="${ctx.esc(x.fr || '')}">${icon('plus')}<span>${th('reg.srd.toBestiary')}</span></button></p>` : '';
  const scale = tools && W.isGm(ctx) ? scaleTools(ctx, id, x, { homebrew }) : '';
  if (rule.canSee(id)) return `${tools && W.isGm(ctx) ? srdModeHtml(ctx, rule.mode) : ''}${monsterBody(ctx, x)}${scale}${add}`;
  return `<p class="ou-sub" lang="en">${ctx.esc(x.sz || '')} ${ctx.esc(x.ty || '')}</p><p class="muted wk-nostats">${icon('lock')} ${th(rule.mode === 'never' ? 'reg.srd.hiddenNever' : 'reg.srd.hiddenRevealed')}</p>${add}`;
}
/** Réglage du MJ : statistiques des monstres pour les joueurs. */
export function srdModeHtml(ctx, mode, where = 'd') {
  const { th, esc } = ctx;
  return `<fieldset class="card inner reg-srdmode" data-key="srdmode-${where}"><legend>${th('reg.srd.modeTitle')}</legend><div class="seg sm">${W.SRD_MODES.map((m) => `<label><input type="radio" name="srdStats-${where}" value="${m}" data-a="reg-srdmode"${m === mode ? ' checked' : ''}><span>${th('reg.srd.mode.' + m)}</span></label>`).join('')}</div><p class="hint small">${esc(ctx.t('reg.srd.modeHint.' + mode))}</p></fieldset>`;
}

/** Corps d'une fiche hors des Règles (info-bulles, _peek.js) : même mise en forme, sans les boutons propres à l'écran. */
export function peekBody(ctx, kind, id, x) {
  if (kind === 'sort') return spellBody(ctx, x);
  if (kind === 'monstre') return monsterGate(ctx, id, x, { tools: false });
  if (kind === 'objet') return itemBody(ctx, x);
  if (kind === 'equipement') return equipBody(ctx, x);
  if (kind === 'classe') return classBody(ctx, x);
  return genericBody(ctx, kind, x);
}

/** Fiche masquée par le MJ, ouverte par un joueur (lien d'un texte, favori, liste) : explication, sans requête. */
function hiddenDetail(ctx, back) {
  const { th, icon } = ctx;
  return `<article class="card ou-entry" data-key="det-hidden">${back}<p class="ou-hidden-msg" role="status">${icon('eyeoff')} ${th('hid.forPlayer')}</p></article>`;
}
/** MJ : la fiche est-elle masquée, et bouton pour la masquer ou la ré-afficher (fiches de la version seulement). */
function hideTools(ctx, kind, id, x, q) {
  const { th, esc, icon } = ctx;
  if (!ctx.cid || ctx.role !== 'gm' || q.data?.homebrew || !x?.n) return { btn: '', banner: '' };
  const on = isRefHidden(kind, id);
  const btn = `<button type="button" class="btn sm${on ? ' primary' : ''}" data-a="hid-toggle" data-kind="${esc(kind)}" data-id="${esc(id)}" data-name="${esc(ctx.lang === 'fr' && x.fr ? x.fr : x.n)}" data-on="${on ? '0' : '1'}" aria-pressed="${on}">${icon(on ? 'eye' : 'eyeoff')}<span>${th(on ? 'hid.show' : 'hid.hide')}</span></button>`;
  const banner = on ? `<p class="banner warn hid-banner" data-key="hid-banner">${icon('eyeoff')}<span>${th('hid.banner')}</span></p>` : '';
  return { btn, banner };
}
function detail(ctx, kind, id) {
  const { th, esc, icon } = ctx;
  const back = `<a class="btn ghost sm ou-back" href="${esc(ctx.href({ cid: ctx.cid, view: 'regles' }))}">${icon('chevl')}<span>${th('outils.srd.back')}</span></a>`;
  // fiche de la version masquée par le MJ : un joueur ne la demande même pas au serveur (qui répondrait 404 ref_hidden)
  if (ctx.cid && ctx.role !== 'gm' && !String(id).startsWith('hb-') && isRefHidden(kind, id)) return hiddenDetail(ctx, back);
  const q = ctx.use(srdApi(`/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`), { ttl: 24 * 3600 * 1000 });
  if (q.error?.code === 'ref_hidden') return hiddenDetail(ctx, back);
  if (q.loading) return `<article class="card ou-entry" data-key="det">${back}${skel(5)}</article>`;
  if (q.error) return `<article class="card ou-entry" data-key="det">${back}<p class="bad">${th(q.error.status === 404 ? 'outils.srd.notFound' : 'outils.loadError')}</p></article>`;
  const x = q.data?.item || {};
  const fav = favorites(ctx).includes(favKey(kind, id));
  let body;
  if (kind === 'sort') body = spellBody(ctx, x);
  else if (kind === 'monstre') body = monsterGate(ctx, id, x, { homebrew: !!q.data?.homebrew });
  else if (kind === 'objet') body = itemBody(ctx, x) + toBagHtml(ctx, kind, id, x);
  else if (kind === 'equipement') body = equipBody(ctx, x) + toBagHtml(ctx, kind, id, x);
  else if (kind === 'classe') body = classBody(ctx, x);
  else body = genericBody(ctx, kind, x);
  const hid = hideTools(ctx, kind, id, x, q);
  // 4.0 (finitions-c) : geste « créature découverte » (contrat des gestes, styles/apparences/traitements.css § 4) : la
  // fiche d'un monstre dont les statistiques se voient porte data-geste ; .geste-joue quand elles viennent d'être révélées
  const rule = kind === 'monstre' ? W.useSrdStats(ctx) : null;
  const vue = !!rule && !x.statsHidden && rule.canSee(id);
  const geste = vue ? { cls: rule.decouverte(id) ? ' geste-joue' : '', attr: ' data-geste="decouverte"' } : { cls: '', attr: '' };
  return `<article class="card ou-entry${geste.cls}" data-key="det-${esc(kind)}-${esc(id)}"${geste.attr} aria-labelledby="ou-det-h">
    <div class="row between wrap">${back}<div class="row wrap ou-det-tools">${hid.btn}${addToListBtn(ctx, kind, id, x)}${kind === 'sort' ? printBtn(ctx, 'sort', id, ctx.t('pr.btn.card')) : vue ? printBtn(ctx, 'monstre', id, ctx.t('pr.btn.block')) : ''}<button type="button" class="btn sm${fav ? ' primary' : ''}" data-a="ou-fav" data-kind="${esc(kind)}" data-id="${esc(id)}" aria-pressed="${fav}">${icon('star')}<span>${th(fav ? 'outils.srd.faved' : 'outils.srd.fav')}</span></button></div></div>
    <p class="ou-kind">${th('outils.srd.k.' + kind)}</p>
    <h2 id="ou-det-h" tabindex="-1">${ctx.srdTerm(x)}</h2>
    ${hid.banner}${figureVisuel(ctx, kind, id, x)}${body}
    ${q.data?.homebrew ? `<p class="ou-attrib hb-src" data-key="hb-src">${th('hb.source')}${W.isGm(ctx) ? ` <a href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'campagne' }))}">${th('hb.manage')}</a>` : ''}</p>` : attributionHtml()}</article>`;
}

// ------------------------------------------------------------ filtres multicritères (sorts, monstres, objets magiques)
const FLT_PAGE = 100;
/** Critères de chaque fiche du genre (version de règles de la campagne + contenu maison) et valeurs proposées. */
function useFacets(ctx, kind, idx) {
  const q = useRefData(ctx, FACET_FILE[kind]);
  const hb = ctx.cid && ctx.role ? ctx.use(ctx.path('/homebrew/index')).data?.items : null;
  if (!q.data) return { loading: !q.error, error: q.error };
  const map = facetMap(kind, q.data, hb || []);
  // valeurs proposées : celles des fiches réellement listées (genres « maison seulement » compris)
  const present = new Map();
  for (const r of idx.list) if (r.kind === kind && map.has(r.id)) present.set(r.id, map.get(r.id));
  return { map, options: facetOptions(kind, present) };
}
function facetBar(ctx, kind, fac, crit, raw) {
  const { th, esc, t } = ctx;
  if (fac.error) return '';
  if (fac.loading) return `<div class="reg-flt" data-key="flt-${kind}" aria-busy="true"><p class="small muted">${th('flt.loading')}</p></div>`;
  const o = fac.options;
  const term = (f, v) => { const [en, fr] = facetLabel(f, v); return ctx.termText(en, fr); };
  const sel = (f, opts, any) => {
    const cur = raw?.[f] ?? '';
    return `<label class="reg-flt-f" for="flt-${f}"><span>${th('flt.f.' + f)}</span><select id="flt-${f}" data-a="reg-flt" data-f="${f}">
      <option value=""${String(cur) === '' ? ' selected' : ''}>${th(any)}</option>${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  };
  const yn = (f) => sel(f, [['yes', t(`flt.${f}.yes`)], ['no', t(`flt.${f}.no`)]], 'flt.indiff');
  const vals = (f, src = f) => (o[src] || []).map((v) => [v, term(f, v)]);
  const fields = [];
  for (const f of FACETS[kind]) {
    if (f === 'lvl') fields.push(sel(f, (o.lvl || []).map((v) => [v, v === 0 ? t('outils.srd.cantrip') : t('flt.levelN', { n: v })]), 'flt.any.m'));
    else if (f === 'crMin' || f === 'crMax') fields.push(sel(f, (o.cr || []).map((v) => [v, crText(v)]), f === 'crMin' ? 'flt.crFrom' : 'flt.crTo'));
    else if (f === 'conc' || f === 'att') fields.push(yn(f));
    else if (f === 'rit') fields.push(`<label class="reg-flt-f reg-flt-chk"><input type="checkbox" data-a="reg-flt" data-f="rit"${raw?.rit ? ' checked' : ''}><span>${th('flt.ritOnly')}</span></label>`);
    else if (f === 'ty') fields.push(sel(f, vals(f), 'flt.any.m'));
    else fields.push(sel(f, vals(f), 'flt.any.f'));
  }
  const n = Object.keys(crit).length;
  return `<div class="reg-flt" role="group" aria-label="${th('flt.title.' + kind)}" data-key="flt-${kind}">${fields.join('')}
    ${n ? `<button type="button" class="btn sm ghost reg-flt-reset" data-a="reg-flt-reset">${ctx.icon('x')}<span>${th('flt.reset', { n })}</span></button>` : ''}</div>`;
}

function results(ctx, idx) {
  const { th, esc, icon } = ctx;
  const filter = ctx.ui.filter || 'all';
  const q = String(ctx.ui.q || '');
  const favs = favorites(ctx);
  const fk = FACET_KINDS.includes(filter) ? filter : null;
  const fac = fk ? useFacets(ctx, fk, idx) : null;
  const rawCrit = fk ? ctx.ui.flt?.[fk] || {} : {};
  const crit = fk ? cleanCriteria(fk, rawCrit) : {};
  let list, total = null;
  if (filter === 'lists') list = [];
  else if (filter === 'favs') {
    const byKey = new Map(idx.list.map((r) => [favKey(r.kind, r.id), r]));
    list = favs.map((k) => byKey.get(k)).filter(Boolean);
    if (q) { const keep = new Set(searchIndex(list, q, { limit: 500 })); list = list.filter((r) => keep.has(r)); }
  } else if (fk && fac?.map) {
    // genre filtrable : toutes les fiches (ou celles de la recherche), critères appliqués ; sans recherche, rangées par
    // niveau, FP ou rareté, puis par nom ; affichées par pages de 100
    const rows = q ? searchIndex(idx.list, q, { kinds: [fk], limit: 5000 }) : idx.list.filter((r) => r.kind === fk);
    const all = applyFacets(fk, rows, crit, fac.map, { sorted: !q, lang: ctx.lang });
    total = all.length;
    list = all.slice(0, Math.max(FLT_PAGE, Number(ctx.ui.fltLimit) || 0));
  } else {
    const kinds = SRD_FILTERS.find(([k]) => k === filter)?.[1] || null;
    list = searchIndex(idx.list, q, { kinds, limit: 60 });
  }
  const chips = `<div class="chips ou-filters" role="group" aria-label="${th('outils.srd.filters')}" data-key="filters">${[...SRD_FILTERS.map(([k]) => k), 'favs', ...(ctx.cid && ctx.role ? ['lists'] : [])].map((k) => { const n = k === 'favs' ? favs.length : k === 'lists' ? useLists(ctx).items.length : 0; return `<button type="button" class="chip${k === filter ? ' on' : ''}" data-a="ou-srd-filter" data-f="${k}" aria-pressed="${k === filter}">${k === 'favs' ? icon('star') : k === 'lists' ? icon('note') : ''}${th('outils.srd.f.' + k)}${n ? ` <span class="ou-count">${ctx.fmtNum(n)}</span>` : ''}</button>`; }).join('')}</div>`;
  let body;
  if (filter === 'lists') return `${chips}${listsPanel(ctx, idx)}`;
  // 4.0 (visuels) : vignette de chaque fiche (visuel de la campagne, sinon icône par défaut)
  const vv = { icones: useIcones(ctx), vis: useVisuels(ctx) };
  if (!q && filter === 'all') {
    // exemples de recherche : vrais noms du SRD, dans la langue et le style de termes du joueur (QA B-29)
    const byKey = new Map(idx.list.map((r) => [favKey(r.kind, r.id), r]));
    const ex = START_EXAMPLES.map((k) => byKey.get(k)).filter(Boolean).slice(0, 5);
    body = `<div class="ou-srd-start" data-key="start"><p class="muted">${th('outils.srd.start')}</p><div class="chips">${ex.map((r) => `<button type="button" class="chip" data-a="ou-srd-try" data-q="${esc(ctx.lang === 'fr' && r.fr ? r.fr : r.en)}">${icon('search')}${ctx.srdTerm({ n: r.en, fr: r.fr }, { bold: false })}</button>`).join('')}</div></div>`;
  }
  else if (!list.length && total != null && !q) body = `<div class="empty" data-key="none"><p>${th('flt.none')}</p></div>`;
  else if (!list.length) body = `<div class="empty" data-key="none"><p>${th(filter === 'favs' && !(favs.length && q) ? 'outils.srd.noFavs' : 'outils.srd.none', { q })}</p></div>`;
  else body = `<ul class="list ou-results" data-key="res" aria-label="${th('outils.srd.results', { n: list.length })}">${list.map((r) => `<li data-key="r-${esc(r.kind)}-${esc(r.id)}"><a class="li-link vis-li" href="${esc(entryHref(ctx, r))}">${vignette(ctx, r.kind, r.id, vv)}<span class="vis-li-t"><span class="t">${ctx.srdTerm({ n: r.en, fr: r.fr })}${r.hb ? ` <span class="pill line hb-pill">${th('hb.pill')}</span>` : ''}${r.draft ? ` <span class="pill warn">${th('hb.draft')}</span>` : ''}${r.hidden ? ` <span class="pill warn hid-pill">${icon('eyeoff')}${th('hid.pill')}</span>` : ''}</span><span class="s">${esc(ctx.t('outils.srd.k.' + r.kind))} · ${esc(srdSub(r, ctx.lang))}</span></span></a>${favs.includes(favKey(r.kind, r.id)) ? `<span class="ou-star" aria-label="${th('outils.srd.faved')}" role="img">${icon('star')}</span>` : ''}</li>`).join('')}</ul>
    ${total != null ? (total > list.length ? `<button type="button" class="btn sm reg-flt-more" data-a="reg-flt-more" data-key="flt-more">${th('flt.more', { n: Math.min(FLT_PAGE, total - list.length) })}</button>` : '')
    : list.length >= 60 ? `<p class="small muted">${th('outils.srd.more')}</p>` : ''}`;
  const count = total != null && (q || Object.keys(crit).length) ? `<p class="small muted reg-flt-n" data-key="flt-n" role="status">${th('outils.srd.results', { n: total })}</p>` : '';
  // réglage du MJ : dans la liste (filtre Monstres) seulement si aucune fiche de monstre n'est ouverte (elle le porte déjà)
  const gmSet = W.isGm(ctx) && (filter === 'monstre' || ctx.route.params.get('srdset')) && ctx.route.id !== 'monstre' ? srdModeHtml(ctx, W.useSrdStats(ctx).mode, 'l') : '';
  const bar = fk && fac ? facetBar(ctx, fk, fac, crit, rawCrit) : '';
  return `${chips}${bar}${gmSet}${count || ''}${body}`;
}

function compendium(ctx) {
  const { th, esc, icon } = ctx;
  const idx = useIndex(ctx);
  const kind = ctx.route.id && ctx.route.rest?.[0] ? ctx.route.id : null;
  const id = kind ? ctx.route.rest[0] : null;
  const search = `<div class="ou-search" data-key="search"><label class="sr" for="ou-srd-q">${th('outils.srd.search')}</label>${icon('search')}
    <input id="ou-srd-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('outils.srd.ph')}" autocomplete="off" spellcheck="false" data-keep="1" enterkeyhint="search"></div>`;
  let left;
  if (idx.loading) left = `${search}${skel(5)}`;
  else if (idx.error) left = `${search}<p class="bad">${th('outils.loadError')}</p>`;
  else left = `${search}${results(ctx, idx)}`;
  return `<div class="ou-srd${kind ? ' has-detail' : ''}" data-key="srd"><section class="card ou-srd-list" aria-label="${th('outils.srd.title')}" data-key="list"><div class="row wrap between vis-head">${rulesetBadge(ctx)}${visuelsBouton(ctx)}</div>${left}${kind ? '' : attributionHtml()}${kind ? '' : `<p class="small ou-attrib vis-attrib" data-key="vis-attrib"><a href="${esc(ctx.href({ cid: ctx.cid, view: 'regles' }))}?tab=credits">${th('visu.credits')}</a> · <span lang="en">game-icons.net, CC BY 3.0</span></p>`}</section>
    ${kind ? detail(ctx, kind, id) : ''}</div>`;
}

// ------------------------------------------------------------ lexique de table
function speakBtn(ctx, text) {
  if (!canSpeak()) return '';
  return `<button type="button" class="iconbtn sm" data-a="ou-speak" data-text="${ctx.esc(text)}" aria-label="${ctx.th('outils.lex.speak', { text })}" title="${ctx.th('outils.lex.speakShort')}">${ctx.icon('speak')}</button>`;
}
/** Mes personnages avec une fiche lisible (le personnage actif d'abord). */
function lexChars(ctx) {
  const list = (ctx.use(ctx.path('/characters')).data?.items || []).filter((c) => c.mine && c.sheet && c.status !== 'dead');
  const act = ctx.character?.id;
  return list.sort((a, b) => (b.id === act) - (a.id === act) || (b.status === 'active') - (a.status === 'active'));
}
const LEX_CATS = ['all', 'combat', 'attack', 'bonus', 'reaction', 'magic', 'check', 'rest'];
/** « Mon personnage » : phrases chiffrées tirées de la fiche (shared/phrases.js) et « Mes aptitudes ». */
function myLexicon(ctx, match) {
  const { th, esc } = ctx;
  if (ctx.role === 'guest') return '';
  const chars = lexChars(ctx);
  if (!chars.length) return `<section class="card ou-lexsec reg-mine" data-key="lx-mine"><div class="card-h"><h2>${th('reg.lex.mine')}</h2></div><p class="muted">${th('reg.lex.noChar')}</p></section>`;
  const c = chars.find((x) => x.id === ctx.ui.lexChar) || chars[0];
  const { mine, features } = usePhrases(ctx, c);
  const cat = LEX_CATS.includes(ctx.ui.lexCat) ? ctx.ui.lexCat : 'all';
  const inCat = (p) => cat === 'all' || p.cat === cat || (cat === 'combat' && ['action', 'table'].includes(p.cat)) || (cat === 'check' && p.cat === 'trait');
  const present = new Set(mine.map((p) => (['action', 'table'].includes(p.cat) ? 'combat' : p.cat === 'trait' ? 'check' : p.cat)));
  const phrases = mine.filter((p) => inCat(p) && match(p));
  const pick = chars.length > 1 ? `<label class="sr" for="reg-lexchar">${th('reg.lex.char')}</label><select id="reg-lexchar" data-a="reg-lexchar">${chars.map((x) => `<option value="${esc(x.id)}"${x.id === c.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '';
  const chips = `<div class="chips reg-lexcats" role="group" aria-label="${th('reg.lex.cats')}">${LEX_CATS.filter((k) => k === 'all' || present.has(k)).map((k) => `<button type="button" class="chip${k === cat ? ' on' : ''}" data-a="reg-lexcat" data-c="${k}" aria-pressed="${k === cat}">${th('reg.lex.cat.' + k)}</button>`).join('')}</div>`;
  const feats = features.filter((f) => match({ en: f.en, fr: f.fr, sit: { fr: f.fr, en: f.en } }));
  const srdHref = (kind, id) => ctx.href({ cid: ctx.cid, view: 'regles', id: kind, rest: [id] });
  return `<section class="card ou-lexsec reg-mine" aria-labelledby="ou-lx-mine" data-key="lx-mine"><div class="card-h"><h2 id="ou-lx-mine">${th('reg.lex.mineOf', { name: c.name })}</h2>${pick}</div>
      <p class="hint">${th('reg.lex.mineHint')}</p>${chips}
      <ul class="list ou-phrases reg-phrases">${phrases.map((p, i) => phraseLi(ctx, p, i)).join('') || `<li>${th('outils.lex.none')}</li>`}</ul></section>
    <section class="card ou-lexsec reg-feats" aria-labelledby="ou-lx-feats" data-key="lx-feats"><div class="card-h"><h2 id="ou-lx-feats">${th('reg.lex.features')}</h2></div>
      <p class="hint">${th('reg.lex.featuresHint')}</p><ul class="list reg-featlist">${feats.map((f) => featureLi(ctx, f, srdHref)).join('') || `<li>${th('outils.lex.none')}</li>`}</ul></section>`;
}
function lexique(ctx) {
  const { th, esc } = ctx;
  const q = useData(ctx, 'lexique.json');
  if (q.loading || (!q.data && !q.error)) return `<section class="card">${skel(5)}</section>`;
  if (q.error) return `<section class="card"><p class="bad">${th('outils.loadError')}</p></section>`;
  const d = q.data || {};
  const en = ctx.lang === 'en';
  const filt = String(ctx.ui.lq || '').trim();
  const norm = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const match = (...s) => !filt || s.some((x) => norm(x).includes(norm(filt)));
  const pmatch = (p) => phraseMatch(ctx, p, filt);
  const { common } = usePhrases(ctx, null);
  const sec = (key, inner) => `<section class="card ou-lexsec" aria-labelledby="ou-lx-${key}" data-key="lx-${key}"><div class="card-h"><h2 id="ou-lx-${key}">${th('outils.lex.' + key)}</h2></div>${inner}</section>`;
  const phr = sec('phrases', `<p class="hint">${th('outils.lex.phrasesHint')}</p><ul class="list ou-phrases">${common.filter(pmatch).map((p, i) => phraseLi(ctx, p, i)).join('') || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  let acts;
  if (en) {
    const idx = useIndex(ctx);
    const byName = new Map((idx.list || []).filter((r) => r.kind === 'action').map((r) => [r.en.toLowerCase(), r]));
    acts = (d.actions || []).filter((a) => match(a.en, a.brefEn)).map((a, i) => { const r = byName.get(String(a.en).toLowerCase()); return `<li data-key="ac-${i}"><span class="grow">${r ? `<a href="${esc(entryHref(ctx, r))}"><b lang="en">${esc(a.en)}</b></a>` : `<b lang="en">${esc(a.en)}</b>`}${a.brefEn ? `<br><span class="s">${esc(a.brefEn)}</span>` : ''}</span>${speakBtn(ctx, a.en)}</li>`; }).join('');
  } else acts = (d.actions || []).filter((a) => match(a.en, a.fr, a.bref)).map((a, i) => `<li data-key="ac-${i}"><span class="grow">${ctx.term(a.en, a.fr)}<br><span class="s">${esc(a.bref)}</span></span>${speakBtn(ctx, a.en)}</li>`).join('');
  const actions = sec('actions', `<ul class="list">${acts || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  const terms = en ? '' : sec('terms', `<ul class="list">${(d.termes || []).filter((x) => match(x.en, x.fr)).map((x, i) => `<li data-key="te-${i}"><span class="grow"><b lang="en">${esc(x.en)}</b><br><span class="s" lang="fr">${esc(x.fr)}</span></span>${speakBtn(ctx, x.en.replace(/\(.*?\)/g, ''))}</li>`).join('') || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  const skills = en
    ? sec('skills', `<p class="hint">${th('outils.lex.skillsHint')}</p><ul class="list">${(d.competences || []).filter((x) => match(x.need, x.en)).map((x, i) => `<li data-key="sk-${i}"><span class="grow"><span class="s">${esc(x.need || '')}</span><br><b lang="en">${esc(x.en)}</b></span>${speakBtn(ctx, x.en)}</li>`).join('') || SKILLS.filter((s) => match(s.en)).map((s) => `<li data-key="sk-${s.id}"><span class="grow"><b lang="en">${esc(s.en)}</b> <span class="s">${esc(ABILITIES.find((a) => a.id === s.ab)?.en || '')}</span></span>${speakBtn(ctx, s.en)}</li>`).join('')}</ul>`)
    : sec('skills', `<p class="hint">${th('outils.lex.skillsHint')}</p><ul class="list">${(d.competences || []).filter((x) => match(x.besoin, x.en)).map((x, i) => `<li data-key="sk-${i}"><span class="grow"><span class="s">${esc(x.besoin)}</span><br><b lang="en">${esc(x.en)}</b></span>${speakBtn(ctx, x.en)}</li>`).join('') || `<li>${th('outils.lex.none')}</li>`}</ul>`);
  const convText = en ? d.conversionsEn : d.conversions;
  const conv = convText ? sec('conv', `<div class="prose">${String(convText).split('\n').map((l) => `<p>${esc(l)}</p>`).join('')}</div>`) : '';
  return `<div class="ou-search card" data-key="lsearch"><label class="sr" for="ou-lex-q">${th('outils.lex.search')}</label>${ctx.icon('search')}<input id="ou-lex-q" type="search" data-bind="lq" value="${esc(ctx.ui.lq || '')}" placeholder="${th('outils.lex.ph')}" autocomplete="off" data-keep="1"></div>
    ${canSpeak() ? '' : `<p class="hint">${th('outils.lex.noSpeech')}</p>`}
    <div class="reg-lexmine">${myLexicon(ctx, pmatch)}</div>
    <div class="ou-lexgrid">${phr}${actions}${terms}${skills}${conv}</div>`;
}

// ------------------------------------------------------------ barre de commande
export function commandsHtml(ctx) {
  const { th, esc } = ctx;
  return `<section class="card" aria-labelledby="ou-cmd-h" data-key="cmds"><div class="card-h"><h2 id="ou-cmd-h">${ctx.icon('bolt')}${th('outils.cmd.title')}</h2></div>
    <p class="hint">${th('outils.cmd.hint')}</p>
    <table class="ou-table"><thead><tr><th scope="col">${th('outils.cmd.example')}</th><th scope="col">${th('outils.cmd.does')}</th></tr></thead>
    <tbody>${helpFor(ctx.lang).map(([ex, desc], i) => `<tr data-key="c-${i}"><td><code>${esc(ex)}</code></td><td>${esc(desc)}</td></tr>`).join('')}</tbody></table></section>`;
}

export const lazy = { id: 'regles', scope: 'campaign', title: 'nav.regles', icon: 'book', nav: true, order: 65 };
export default {
  ...lazy,
  // 4.0 (poids-3) : corps des fiches complètes des aperçus (_peek.js), demandé par src/noyau.js une fois l'écran chargé
  peekBody,
  onEnter(ctx) {
    const tab = ctx.route.params.get('tab');
    if (tab === 'lexique' || tab === 'commandes' || tab === 'credits') ctx.ui.tab = tab;
    const q = ctx.route.params.get('q');
    if (q) { ctx.ui.q = q; ctx.ui.tab = 'srd'; }
    const list = ctx.route.params.get('list');
    if (list) { ctx.ui.filter = 'lists'; ctx.ui.list = list; ctx.ui.tab = 'srd'; ctx.ui.q = ''; }
  },
  render(ctx) {
    const { th, icon } = ctx;
    const detailOpen = !!(ctx.route.id && ctx.route.rest?.[0]);
    // 4.0 (visuels) : lien « Crédits des icônes » suivi depuis les Règles mêmes (onEnter ne repasse pas) : une fois par adresse
    if (ctx.route.params.get('tab') === 'credits' && ctx.ui.tabParam !== ctx.route.hash) { ctx.ui.tab = 'credits'; ctx.ui.tabParam = ctx.route.hash; }
    const tab = detailOpen ? 'srd' : (TABS.includes(ctx.ui.tab) || ctx.ui.tab === 'credits' ? ctx.ui.tab : 'srd');
    // une fiche ouverte : le titre prend le focus (navigation au clavier et lecteurs d'écran)
    if (detailOpen && ctx.ui.focused !== ctx.route.hash) { ctx.ui.focused = ctx.route.hash; setTimeout(() => document.getElementById('ou-det-h')?.focus({ preventScroll: matchMedia('(min-width: 1100px)').matches }), 120); }
    const tabs = `<div class="ptabs" role="tablist" aria-label="${th('outils.rules.tabs')}" data-key="tabs">${[...TABS, ...(tab === 'credits' ? ['credits'] : [])].map((x) => `<button type="button" role="tab" class="ptab" id="ou-tab-${x}" aria-controls="ou-panel" data-a="ou-rtab" data-t="${x}" aria-selected="${x === tab}" data-key="t-${x}">${icon(x === 'srd' ? 'book' : x === 'lexique' ? 'chat' : x === 'credits' ? 'feather' : 'bolt')} ${x === 'credits' ? th('visu.creditsTab') : th('outils.rules.tab.' + x)}</button>`).join('')}</div>`;
    const panel = tab === 'srd' ? compendium(ctx) : tab === 'lexique' ? lexique(ctx) : tab === 'credits' ? creditsPage(ctx) : commandsHtml(ctx);
    return `<header class="view-h" data-key="head"><div><h1>${th('outils.rules.title')}</h1><p>${currentRuleset() === 'srd52' ? th('outils.rules.intro') : th('outils.rules.introOther', { name: rulesetName(currentRuleset(), ctx.lang) })}</p></div></header>
      ${tabs}<div id="ou-panel" role="tabpanel" aria-labelledby="ou-tab-${tab}" data-key="panel-${tab}">${panel}</div>`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    ...scaleActions,
    ...listActions(useIndex),
    ...visuelsActions,
    'ou-rtab': (el, ctx) => {
      ctx.ui.tab = el.dataset.t;
      if (ctx.route.id) ctx.go(ctx.href({ cid: ctx.cid, view: 'regles' })); else ctx.render();
    },
    'ou-srd-filter': (el, ctx) => { ctx.set({ filter: el.dataset.f, fltLimit: 0, list: null }); },
    'reg-flt': (el, ctx) => {
      const kind = ctx.ui.filter;
      if (!FACET_KINDS.includes(kind)) return;
      const cur = { ...(ctx.ui.flt?.[kind] || {}), [el.dataset.f]: el.type === 'checkbox' ? el.checked : el.value };
      ctx.set({ flt: { ...(ctx.ui.flt || {}), [kind]: cur }, fltLimit: 0 });
    },
    'reg-flt-reset': (el, ctx) => {
      const kind = ctx.ui.filter;
      // le bouton disparaît : le focus passe au premier critère, déjà remis à zéro (un champ qui a le focus n'est pas
      // réécrit par le rendu)
      document.querySelectorAll('.reg-flt select').forEach((x) => { x.value = ''; });
      document.querySelectorAll('.reg-flt input[type=checkbox]').forEach((x) => { x.checked = false; });
      document.querySelector('.reg-flt select')?.focus();
      ctx.set({ flt: { ...(ctx.ui.flt || {}), [kind]: {} }, fltLimit: 0 });
    },
    'reg-flt-more': (el, ctx) => { ctx.set({ fltLimit: Math.max(FLT_PAGE, Number(ctx.ui.fltLimit) || 0) + FLT_PAGE }); },
    'ou-srd-try': (el, ctx) => { ctx.set({ q: el.dataset.q }); const i = document.getElementById('ou-srd-q'); if (i) { i.value = el.dataset.q; i.focus(); } },
    'ou-fav': (el, ctx) => {
      const on = toggleFav(ctx, el.dataset.kind, el.dataset.id);
      ctx.toast(ctx.t(on ? 'outils.srd.favAdded' : 'outils.srd.favRemoved'));
    },
    'ou-speak': (el, ctx) => { if (!speakEn(el.dataset.text)) ctx.toast(ctx.t('outils.lex.noSpeech'), { type: 'warn' }); },
    'reg-lexchar': (el, ctx) => ctx.set({ lexChar: el.value }),
    'reg-srdmode': (el, ctx) => W.setSrdStatsMode(ctx, el.value),
    'reg-bestiary': async (el, ctx) => {
      // « Au bestiaire » : une fiche de créature liée à ce monstre (MJ : visible du MJ ; joueur : sa visibilité par défaut)
      const title = ctx.lang === 'fr' && el.dataset.fr ? el.dataset.fr : el.dataset.en;
      const vis = W.newVis(ctx);
      if (vis === 'group' && !(await W.confirmGroup(ctx))) return;
      const res = await W.createEntry(ctx, { type: 'creature', title, body: '', data: { srd: { kind: 'monstre', id: el.dataset.id }, status: 'met' }, visibility: vis });
      if (res?.id) { ctx.toast(ctx.t('reg.srd.added', { title }), { type: 'ok' }); ctx.go(W.entryHref(ctx, res.id)); }
    },
    'reg-lexcat': (el, ctx) => ctx.set({ lexCat: el.dataset.c }),
    'hid-toggle': (el, ctx) => toggleHidden(ctx, el.dataset.kind, el.dataset.id, el.dataset.on === '1', el.dataset.name),
    'reg-tobag': async (el, ctx) => {
      const c = myChars(ctx).list.find((x) => x.id === el.dataset.char);
      const rec = ctx.store.get(srdApi(`/${encodeURIComponent(el.dataset.kind)}/${encodeURIComponent(el.dataset.id)}`))?.item;
      if (!c || !rec) return;
      const args = srdItemArgs(rec, el.dataset.kind === 'objet' ? 'magic' : 'equip', ctx.lang);
      if (!args) return;
      el.disabled = true;
      try {
        // un objet du même nom déjà dans le sac garde sa ligne : la quantité s'ajoute (comme l'ajout depuis le sac)
        const same = (c.sheet?.inventory || []).find((it) => [it.nameEn, it.name].some((n) => n && [args.nameEn, args.name].includes(n)));
        await (same ? act(ctx, c, 'itemSet', { id: same.id, qty: (Number(same.qty) || 0) + 1 }) : act(ctx, c, 'itemAdd', args));
      } finally { el.disabled = false; }
    },
  },
};
