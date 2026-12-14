/* Info-bulles et aperçus de règles : un sort, un état, un monstre, un objet… cité dans un texte (« [[Boule de feu]] ») ou
   dans un écran (sac, attaques, sorts, aptitudes, dons, états, combat, rencontres, butin, trésor) montre l'essentiel en
   un coup d'œil, sans aller chercher dans les Règles.
   Trois marquages :
   - data-srd="genre:id" (srdRef) : le nom est un lien vers la règle. PC : un clic ouvre la fiche des Règles ; téléphone,
     ou lien data-srd-sheet (combat, « Mon tour », feuilles) : un appui ouvre la fiche complète dans une feuille.
   - data-peek="genre:id" (peekAttr, peekName, peekCond) : posé sur un élément qui garde sa propre action (bouton du sac,
     puce d'état, « Lancer »…) : l'aperçu s'ajoute, le clic ne change pas.
   - data-peek-local='{…}' (peekLocal) : carte fournie par l'écran (objet personnalisé, trait d'espèce), sans requête.
   Comportement : survol à la souris (délai court) ou focus au clavier → aperçu placé au-dessous ou au-dessus de
   l'élément (jamais dessus), qui reste ouvert quand la souris passe dessus ; Échap le ferme ; « Épingler » le garde
   ouvert (fermé par ✕, Échap ou un appui ailleurs). Téléphone : un appui long ouvre l'aperçu épinglé (jamais de survol
   obligatoire). Un seul aperçu à la fois ; fiches gardées en cache ; aucune requête pour une fiche masquée côté joueur ;
   statistiques des monstres selon le réglage du MJ (useSrdStats). Toujours dans la version de règles de la campagne
   et son contenu maison (srdApi). Logique pure : _peek-logic.js ; corps des fiches : regles.js. */
import { app } from '../core/app.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { sheet } from '../core/dom.js';
import { th, term, termText, srdTerm, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { setRefResolver, srdApi, homebrewOnly, hiddenRefs, isRefHidden, refKey, refUrl } from '../core/ruleset.js';
import { texte, vfOf } from '../core/srd-vf.js';
import { useRefData, loadJson, srdSub, skel, attributionHtml } from './_outils.js';
import { KINDS, nameMap, resolveName, refByNames, parseRef, excerpt, factsOf, tagsOf, effectsOf, conditionName, localCard, nameKey } from './_peek-logic.js';
import { castTimeText, rangeText, durationText, componentsText } from './_perso-logic.js';
import { facetsOf, facetLabel } from './_regles-filtres-logic.js';
import { CONDITIONS, COINS, knownTerm } from '../../../shared/i18n-terms.js';
import * as W from './_wiki.js';
import { gpIcon } from '../core/gestes.js';
import { enPanneau } from '../core/fenetres.js';
import { cibleDeLien, PANNEAU } from '../../../shared/panneau.js';
import { vignetteHtml, visuelsParFiche } from './_visuels-icones.js'; // 4.0 (chantier visuels)

const EMPTY = Object.freeze([]);
const SHOW_DELAY = 300;
const HIDE_DELAY = 220;
const LONG_PRESS = 480;
const POP_ID = 'srd-peek';
const TARGET = '[data-srd], [data-peek], [data-peek-local]';
/** Libellés des caractéristiques de l'aperçu : termes de jeu (anglais, français), selon le style de termes du compte. */
const FACT_TERMS = {
  time: ['Casting Time', 'Temps d’incantation'], range: ['Range', 'Portée'], components: ['Components', 'Composantes'], duration: ['Duration', 'Durée'],
  ac: ['AC', 'CA'], hp: ['HP', 'PV'], speed: ['Speed', 'Vitesse'], cost: ['Cost', 'Prix'], damage: ['Damage', 'Dégâts'], armor: ['Armor Class', 'Classe d’armure'],
  type: ['Type', 'Type'], rarity: ['Rarity', 'Rareté'], properties: ['Properties', 'Propriétés'], mastery: ['Mastery', 'Botte d’arme'],
  strength: ['Strength', 'Force'], stealth: ['Stealth', 'Discrétion'], weight: ['Weight', 'Poids'], prereq: ['Prerequisite', 'Prérequis'],
};
const TAG_TERMS = { conc: ['Concentration', 'Concentration'], ritual: ['Ritual', 'Rituel'], attune: ['Requires Attunement', 'Harmonisation requise'] };
/** Catégories d'équipement du SRD (la plus précise d'abord). */
const EQ_TYPES = [
  ['Simple Melee Weapons', 'Arme courante de corps à corps'], ['Simple Ranged Weapons', 'Arme courante à distance'],
  ['Martial Melee Weapons', 'Arme de guerre de corps à corps'], ['Martial Ranged Weapons', 'Arme de guerre à distance'],
  ['Light Armor', 'Armure légère'], ['Medium Armor', 'Armure intermédiaire'], ['Heavy Armor', 'Armure lourde'], ['Shields', 'Bouclier'],
  ['Ammunition', 'Munitions'], ['Arcane Focus', 'Focaliseur arcanique'], ['Druidic Focus', 'Focaliseur druidique'], ['Holy Symbol', 'Symbole sacré'],
  ["Artisan's Tools", 'Outils d’artisan'], ['Gaming Set', 'Jeu'], ['Musical Instrument', 'Instrument de musique'], ['Tools', 'Outils'],
  ['Mounts and Vehicles', 'Montures et véhicules'], ['Adventuring Gear', 'Équipement d’aventurier'],
];

// ------------------------------------------------------------ index de la campagne
/** Lignes d'index de la référence de la campagne : { rows (srd-index.json), hb (contenu maison), only }. */
function refIndex(ctx) {
  const raw = useRefData(ctx, 'srd-index.json');
  const hb = ctx.cid && ctx.role ? ctx.use(ctx.path('/homebrew/index')) : null;
  return { rows: raw.data || EMPTY, hb: hb?.data?.items || EMPTY, only: hb?.data?.only || homebrewOnly(), ready: !!raw.data, hidden: ctx.role === 'gm' ? null : hiddenRefs() };
}
/** Fiche de la version masquée par le MJ, vue par un joueur : pas d'aperçu, pas de requête (le serveur répondrait 404). */
const hiddenFor = (ctx, ref) => ctx?.role !== 'gm' && !String(ref.id).startsWith('hb-') && isRefHidden(ref.kind, ref.id);
function mapOf(ctx) {
  if (!ctx?.cid) return null;
  const ix = refIndex(ctx);
  if (!ix.ready && !ix.hb.length) return null;
  return nameMap(ix.rows, ix.hb, ix.only, ix.hidden);
}
/** « [[Nom]] » → { kind, id } de la règle du même nom, ou null (index pas encore chargé : null, rendu suivant). */
export function resolveRule(ctx, label) {
  const r = resolveName(mapOf(ctx), label);
  return r ? { kind: r.kind, id: r.id } : null;
}
/** Règle d'un nom affiché par un écran (objet du sac, arme, aptitude…), cherchée dans certains genres : { kind, id } ou null. */
export function ruleOf(ctx, names, kinds = null) {
  const r = refByNames(mapOf(ctx), names, kinds);
  return r ? { kind: r.kind, id: r.id } : null;
}
const idSets = new WeakMap();
/** La fiche genre:id existe-t-elle dans la version de la campagne (ou son contenu maison), visible de ce compte ? */
function hasRef(ctx, kind, id) {
  const ix = refIndex(ctx);
  const sid = String(id);
  if (sid.startsWith('hb-')) return ix.hb.some((r) => r.kind === kind && r.id === sid);
  if (ix.hidden?.get(kind)?.has(sid) || (ix.only || []).includes(kind)) return false;
  let set = idSets.get(ix.rows);
  if (!set) { set = new Set(ix.rows.map((r) => `${r[0]}:${r[1]}`)); idSets.set(ix.rows, set); }
  return set.has(`${kind}:${sid}`);
}
/**
 * Règle d'un identifiant connu d'un écran (sort de la fiche, aptitude de classe : identifiants du SRD 5.2.1) : la fiche
 * elle-même si la version de la campagne l'a, sinon la fiche du même nom dans ce genre, sinon null.
 */
export function knownRef(ctx, kind, id, names = []) {
  if (!ctx?.cid || !KINDS.has(kind)) return null;
  if (id && hasRef(ctx, kind, id)) return { kind, id: String(id) };
  return names.length ? ruleOf(ctx, names, [kind]) : null;
}
/** Ligne d'index d'une règle (nom anglais et français, sous-titre), ou null. */
function indexRow(ctx, ref) {
  const ix = refIndex(ctx);
  const h = ix.hb.find((r) => r.kind === ref.kind && r.id === ref.id);
  if (h) return h;
  const r = ix.rows.find((x) => x[0] === ref.kind && x[1] === ref.id);
  return r ? { kind: r[0], id: r[1], en: r[2], fr: r[3] || '', sub: r[4] || '' } : null;
}

// ------------------------------------------------------------ marquages pour les écrans
/**
 * Nom d'une règle avec aperçu : lien vers les Règles. link: false (feuille, combat, « Mon tour ») : le clic ouvre la
 * fiche complète dans une feuille, au PC aussi, sans quitter l'écran (lien en ligne : pas de cible de 44 px exigée).
 */
export function srdRef(ctx, kind, id, html, { link = true } = {}) {
  if (!id || !KINDS.has(kind) || !ctx?.cid) return html;
  const ref = esc(`${kind}:${id}`);
  return `<a class="srdref" href="${esc(ctx.href({ cid: ctx.cid, view: 'regles', id: kind, rest: [String(id)] }))}" data-srd="${ref}"${link ? '' : ' data-srd-sheet'}>${html}</a>`;
}
/** Attribut d'aperçu pour un élément qui garde sa propre action (bouton, puce) : ' data-peek="genre:id"', ou ''. */
export function peekAttr(kind, id) {
  const r = parseRef(`${kind}:${id}`);
  return r ? ` data-peek="${esc(`${r.kind}:${r.id}`)}"` : '';
}
/** Attribut d'une carte locale (objet personnalisé, trait d'espèce : textes déjà traduits), ou ''. */
export function peekLocal(card) {
  const c = localCard(card);
  return c ? ` data-peek-local="${esc(JSON.stringify(c))}"` : '';
}
/**
 * Attribut d'aperçu d'un nom : la règle du même nom dans les genres donnés (nom anglais d'abord), sinon la carte locale
 * (local : objet ou fonction qui la construit), sinon ''.
 */
export function peekName(ctx, names, kinds, local = null) {
  const r = ctx?.cid ? ruleOf(ctx, names, kinds) : null;
  if (r) return peekAttr(r.kind, r.id);
  const card = typeof local === 'function' ? local() : local;
  return card ? peekLocal(card) : '';
}
/** Attribut d'aperçu d'un identifiant connu (voir knownRef), ou ''. */
export function peekKnown(ctx, kind, id, names = []) {
  const r = knownRef(ctx, kind, id, names);
  return r ? peekAttr(r.kind, r.id) : '';
}
/** Fiche d'un état du moteur (« prone », « exhaustion », nom libre) dans la version de la campagne : { kind, id } ou null. */
export function condRule(ctx, id) {
  const en = conditionName(id, CONDITIONS);
  return en ? ruleOf(ctx, [en, String(id?.name || '')], ['etat']) : null;
}
/** Attribut d'aperçu d'un état (puce d'état de la fiche, du combat, de la soirée), ou ''. */
export function peekCond(ctx, id) {
  const r = condRule(ctx, id);
  return r ? peekAttr(r.kind, r.id) : '';
}

// ------------------------------------------------------------ données d'une fiche (cache)
const pending = new Map();
/** Fiche de la référence de la campagne (cache du store d'abord : le compendium a pu la charger). */
function fetchRef(kind, id) {
  const url = srdApi(`/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`);
  const known = store.get(url);
  if (known) return Promise.resolve(known);
  if (!pending.has(url)) {
    if (pending.size > 300) pending.delete(pending.keys().next().value);
    const p = api.get(url).then((r) => r || null).catch(() => null);
    pending.set(url, p);
    p.then((r) => { if (!r) pending.delete(url); });
  }
  return pending.get(url);
}

/** Index de la version de la campagne chargé (pour le nom et le sous-titre de l'aperçu ouvert hors d'un rendu). */
function indexReady(ctx) {
  if (refIndex(ctx).ready) return Promise.resolve();
  const file = 'srd-index.json';
  return store.fetch(refKey(file), { loader: () => loadJson(refUrl(file)) }).catch(() => null);
}

/** 4.0 (chantier visuels) : icône ou visuel de la fiche, lus du cache (chargés une fois à l'ouverture d'un aperçu). */
const visKeys = (ctx) => [ctx.path('/visuels/icones'), ctx.path('/visuels')];
function visReady(ctx) {
  return Promise.all(visKeys(ctx).map((k) => (store.get(k) ? null : store.fetch(k).catch(() => null))));
}
function peekVis(ctx, ref) {
  const [ki, kv] = visKeys(ctx);
  const ic = store.get(ki);
  return ic ? vignetteHtml(ic, visuelsParFiche(store.get(kv)), ref.kind, ref.id, 'peek-vis') : '';
}

// ------------------------------------------------------------ contenu de l'aperçu
const L = () => (getLang() === 'en' ? 'en' : 'fr');
const coin = (u) => { const c = COINS.find((x) => x.id === String(u || '').toLowerCase()); return c ? c[L()] : String(u || ''); };
const kt = (v) => { const k = knownTerm(v); return k ? termText(k.en, k.fr) : null; };
/** Valeur d'une caractéristique, traduite quand on sait le faire : { html, en } (en : laissée en anglais). */
function factValue(kind, key, v, it) {
  const lang = L();
  const tr = (s) => ({ html: esc(s), en: false });
  const raw = { html: esc(v), en: true };
  // 4.0 : temps, portée, composantes et durée officiels du SRD français (it.vf), sinon traduits depuis l'anglais
  const vf = vfOf(lang, it);
  const own = { time: 'ct', range: 'rng', components: 'cmp', duration: 'dur' }[key];
  if (vf && own && vf[own]) return tr(vf[own]);
  switch (key) {
    case 'time': return lang === 'en' ? raw : tr(castTimeText(v, lang, termText));
    case 'range': return lang === 'en' ? raw : tr(rangeText(v, lang, termText));
    case 'components': return { html: esc(componentsText(v)) + (it.mat ? ` <span class="small muted" lang="en">(${esc(it.mat)})</span>` : ''), en: false };
    case 'duration': return lang === 'en' ? raw : tr(durationText(v, lang));
    case 'rarity': return lang === 'fr' && it.rarfr ? tr(it.rarfr) : raw;
    case 'prereq': return lang === 'fr' && it.prereqFr ? tr(it.prereqFr) : raw;
    case 'weight': return tr(`${String(Math.round(Number(v) * 100) / 100).replace('.', lang === 'en' ? '.' : ',')} lb`);
    case 'cost': { const m = /^([\d.,]+)\s*(\w*)$/.exec(v); return m ? tr(`${m[1]} ${coin(m[2] || 'gp')}`) : raw; }
    case 'stealth': return /^disadvantage$/i.test(v) ? tr(termText('Disadvantage', 'Désavantage')) : raw;
    case 'mastery': { const k = kt(v); return k ? tr(k) : raw; }
    case 'damage': {
      const m = /^(\S+)\s+(.+)$/.exec(v);
      const k = m ? kt(m[2]) : null;
      return k ? tr(`${m[1]} ${k}`) : raw;
    }
    case 'properties': {
      const parts = v.split(/\s*,\s*(?![^()]*\))/).map((p) => { const m = /^([^(]+?)\s*(\(.*\))?$/.exec(p); const k = m ? kt(m[1]) : null; return k ? `${k}${m[2] ? ` ${m[2].replace(/Range\s*/i, '')}` : ''}` : null; });
      return parts.every(Boolean) ? tr(parts.join(', ')) : raw;
    }
    case 'type': {
      if (kind === 'objet') { const f = facetsOf('objet', it); if (f?.cat) { const [en, fr] = facetLabel('cat', f.cat); return tr(termText(en, fr)); } return raw; }
      if (kind === 'equipement') {
        const cats = Array.isArray(it.cat) ? it.cat : [it.cat];
        const hit = EQ_TYPES.find(([en]) => cats.includes(en));
        return hit ? tr(termText(hit[0], hit[1])) : raw;
      }
      return raw;
    }
    default: return raw;
  }
}
const pill = (cls, html) => `<span class="pill sm ${cls}">${html}</span>`;
function headHtml(kindLabel, sub, extra, pinned, name) {
  const btn = pinned
    ? `<button type="button" class="iconbtn sm peek-x" data-peek-close aria-label="${th('peek.close')}">${icon('x')}</button>`
    : `<button type="button" class="iconbtn sm peek-pinbtn" data-peek-pin aria-label="${th('peek.pin')}" title="${th('peek.pin')}">${icon('thumbtack')}</button>`;
  return `<div class="peek-h"><p class="peek-kind">${kindLabel}${sub ? ` · <span>${esc(sub)}</span>` : ''}${extra}</p>${btn}</div><p class="peek-name" id="${POP_ID}-n">${name}</p>`;
}
// 3.0 (lot 3, UX17) : au PC (ou depuis le panneau lui-même), la règle s'ouvre aussi dans le panneau latéral
const besideOk = () => enPanneau() || (typeof innerWidth === 'number' && innerWidth >= PANNEAU.ecranMin);
function footHtml(href, hintKey, pinned) {
  const open = href ? `<a class="btn sm peek-open" href="${esc(href)}" data-close>${icon('book')}<span>${th('peek.openEntry')}</span></a>` : '';
  const beside = href && besideOk() && cibleDeLien(href) ? `<button type="button" class="btn sm ghost peek-cote" data-peek-cote="${esc(href)}">${gpIcon('cote')}<span>${th('pn.peekBeside')}</span></button>` : '';
  const hint = hintKey && !pinned ? `<p class="peek-hint xsmall muted">${th(hintKey)}</p>` : '';
  return open || hint ? `<div class="peek-f">${open}${beside}${hint}</div>` : '';
}
function cardHtml(ctx, ref, row, res, { hint = '', pinned = false } = {}) {
  const it = res?.item || null;
  const name = it ? srdTerm(it) : row ? srdTerm({ n: row.en, fr: row.fr }) : esc(ref.id);
  const ownFacts = ref.kind === 'objet' || ref.kind === 'equipement';
  const sub0 = row?.sub && !ownFacts ? srdSub(row, ctx.lang) : '';
  const sub = sub0 && nameKey(sub0) !== nameKey(th('outils.srd.k.' + ref.kind)) ? sub0 : ''; // « État · État » : une fois
  const extra = `${res?.homebrew ? ` · ${pill('line', th('hb.pill'))}` : ''}${res?.hidden ? ` · ${pill('warn', th('hid.pill'))}` : ''}`;
  const hidden = hiddenFor(ctx, ref);
  let stats = true;
  let body = '';
  if (ref.kind === 'monstre') stats = W.useSrdStats(ctx).canSee(ref.id);
  if (hidden) body = `<p class="small muted">${icon('eyeoff')} ${th('hid.peek')}</p>`;
  else if (res === null) body = `<span class="skel"></span><span class="skel" style="width:70%"></span>`;
  else if (!it) body = `<p class="small muted">${th('outils.srd.notFound')}</p>`;
  else {
    // 4.2 (contenu-bilingue) : une fiche maison traduite se lit comme le SRD français (vf, ou ven pour un lecteur anglais)
    const vf = vfOf(L(), it);
    const lang = vf ? ` lang="${L() === 'en' ? 'en' : 'fr'}"` : res.homebrew ? '' : ' lang="en"';
    const tags = tagsOf(ref.kind, it);
    if (tags.length) body += `<p class="peek-tags">${tags.map((k) => pill(k === 'conc' ? 'warn' : 'line', esc(termText(...TAG_TERMS[k])))).join(' ')}</p>`;
    if (ref.kind === 'monstre') body += vf?.ty ? `<p class="small" lang="fr">${esc(vf.ty)}</p>` : `<p class="small"${lang}>${esc([it.sz, it.ty, it.al].filter(Boolean).join(' · '))}</p>`;
    if (ref.kind === 'etat') {
      const c = CONDITIONS.find((x) => nameKey(x.en) === nameKey(it.n));
      if (c?.brief) body += `<p class="peek-brief">${esc(c.brief[L()] || c.brief.en)}</p>`;
    }
    const facts = factsOf(ref.kind, it, { stats });
    if (facts.length) {
      body += `<dl class="peek-kv">${facts.map(([k, v]) => {
        const fv = res.homebrew ? { html: esc(v), en: false } : factValue(ref.kind, k, v, it);
        return `<div><dt>${term(...FACT_TERMS[k], { bold: false })}</dt><dd${fv.en ? lang : ''}>${fv.html}</dd></div>`;
      }).join('')}</dl>`;
    }
    if (ref.kind === 'monstre' && !stats) body += `<p class="small muted">${icon('lock')} ${th('peek.hidden')}</p>`;
    const d = texte(L(), it, 'd');
    const fx = ref.kind === 'etat' ? effectsOf(d || '') : [];
    if (fx.length) body += `<ul class="peek-fx"${lang}>${fx.map((e) => `<li>${e.t ? `<b>${esc(e.t)}.</b> ` : ''}${esc(e.d)}</li>`).join('')}</ul>`;
    else {
      const text = ref.kind === 'monstre' ? '' : excerpt(d || '');
      if (text) body += `<p class="peek-text"${lang}>${esc(text)}</p>`;
    }
  }
  const href = hidden ? '' : ctx.href({ cid: ctx.cid, view: 'regles', id: ref.kind, rest: [String(ref.id)] });
  return `${headHtml(th('outils.srd.k.' + ref.kind), sub, extra, pinned, `${hidden ? '' : peekVis(ctx, ref)}${name}`)}${body}${footHtml(href, hint, pinned)}`;
}
/** Carte locale (objet personnalisé, trait d'espèce) : textes déjà traduits par l'écran. */
function localHtml(ctx, c, { pinned = false } = {}) {
  const ref = c.ref ? parseRef(c.ref) : null;
  const href = ref && !hiddenFor(ctx, ref) ? ctx.href({ cid: ctx.cid, view: 'regles', id: ref.kind, rest: [ref.id] }) : '';
  const tags = c.tags.length ? `<p class="peek-tags">${c.tags.map((x) => pill('line', esc(x))).join(' ')}</p>` : '';
  const facts = c.facts.length ? `<dl class="peek-kv">${c.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '';
  const text = c.text ? `<p class="peek-text"${c.textEn ? ' lang="en"' : ''}>${esc(c.text)}</p>` : '';
  return `${headHtml(esc(c.kind), '', '', pinned, esc(c.name))}${tags}${facts}${text}${footHtml(href, '', pinned)}`;
}

// ------------------------------------------------------------ élément de l'aperçu
let pop = null;
let anchor = null;
let pinned = false;
let showTimer = 0;
let hideTimer = 0;
let seq = 0;
let lastRender = null;
const hasPopover = () => typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
/**
 * Élément de l'aperçu, placé dans la feuille ouverte qui contient le lien (sinon dans la page) : hors d'une feuille
 * modale, il serait inerte. Affiché dans la couche supérieure (popover) pour passer au-dessus des feuilles.
 */
function popEl(host) {
  if (!pop) {
    pop = document.createElement('div');
    pop.id = POP_ID;
    pop.className = 'peek';
    pop.setAttribute('role', 'tooltip');
    if (hasPopover()) pop.setAttribute('popover', 'manual');
    pop.hidden = true;
    pop.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    pop.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && canHover() && !pinned) laterHide(); });
    pop.addEventListener('click', (e) => {
      const cote = e.target instanceof Element ? e.target.closest('[data-peek-cote]') : null;
      if (cote) {
        e.preventDefault();
        e.stopPropagation();
        const c = cibleDeLien(cote.dataset.peekCote);
        hidePeek();
        if (c) import('../core/panneau.js').then((m) => m.ouvrirPanneau(c, { cid: c.cid })).catch((err) => console.error(err));
        return;
      }
      const b = e.target instanceof Element ? e.target.closest('[data-peek-pin], [data-peek-close]') : null;
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      if (b.hasAttribute('data-peek-close')) closePinned();
      else pin();
    });
  }
  if (pop.parentNode !== host) { closePop(); host.appendChild(pop); }
  return pop;
}
function openPop() {
  pop.hidden = false;
  if (hasPopover() && !pop.matches(':popover-open')) { try { pop.showPopover(); } catch (e) { /* déjà ouvert ou détaché */ } }
}
function closePop() {
  if (!pop) return;
  if (hasPopover() && pop.matches(':popover-open')) { try { pop.hidePopover(); } catch (e) { /* déjà fermé */ } }
  pop.hidden = true;
}
/** Place l'aperçu sous l'élément, ou au-dessus s'il y a plus de place : il ne le recouvre jamais (hauteur bornée). */
function place() {
  if (!pop || !anchor || pop.hidden) return;
  const r = anchor.getBoundingClientRect();
  const m = 8, gap = 6;
  const below = innerHeight - r.bottom - gap - m;
  const above = r.top - gap - m;
  pop.style.maxHeight = '';
  const natural = pop.offsetHeight;
  const down = natural <= below || below >= above;
  const room = Math.max(96, Math.min(420, down ? below : above));
  pop.style.maxHeight = `${Math.round(room)}px`;
  const h = pop.offsetHeight, w = pop.offsetWidth;
  const top = down ? r.bottom + gap : r.top - gap - h;
  const left = Math.max(m, Math.min(r.left, innerWidth - w - m));
  pop.style.top = `${Math.round(Math.max(m, top))}px`;
  pop.style.left = `${Math.round(left)}px`;
}
function render(html) {
  pop.innerHTML = html;
  pop.setAttribute('role', pinned ? 'dialog' : 'tooltip');
  if (pinned) pop.setAttribute('aria-labelledby', `${POP_ID}-n`); else pop.removeAttribute('aria-labelledby');
  place();
}
/** Montre l'aperçu d'un élément marqué. o.pin : épinglé d'emblée (appui long). */
async function show(el, { pin: pinNow = false } = {}) {
  const ctx = app.ctx?.();
  if (!ctx?.cid || !el?.isConnected) return;
  const local = el.dataset.peekLocal;
  const ref = local ? null : parseRef(el.dataset.srd || el.dataset.peek);
  let card = null;
  if (local) { try { card = localCard(JSON.parse(local)); } catch (e) { card = null; } }
  if (!ref && !card) return;
  clearTimeout(hideTimer);
  clearTimeout(showTimer);
  if (anchor && anchor !== el) anchor.removeAttribute('aria-describedby');
  anchor = el;
  pinned = pinNow;
  const my = ++seq;
  popEl(el.closest('dialog[open]') || document.body);
  // indice du clic : un lien data-srd mène aux Règles (PC) ou ouvre la fiche complète ; data-peek garde son action
  const hint = el.hasAttribute('data-srd') ? (el.tagName === 'A' && !el.hasAttribute('data-srd-sheet') ? 'peek.hint' : 'peek.hintSheet') : '';
  const row = ref ? indexRow(ctx, ref) : null;
  lastRender = card ? () => localHtml(ctx, card, { pinned }) : () => cardHtml(ctx, ref, row, null, { hint, pinned });
  openPop();
  render(lastRender());
  el.setAttribute('aria-describedby', POP_ID);
  if (card || hiddenFor(ctx, ref)) return;
  const [res] = await Promise.all([fetchRef(ref.kind, ref.id), row ? null : indexReady(ctx), visReady(ctx)]);
  if (my !== seq || anchor !== el) return;
  const row2 = row || indexRow(ctx, ref);
  lastRender = () => cardHtml(ctx, ref, row2, res || { item: null }, { hint, pinned });
  render(lastRender());
}
/** Épingle l'aperçu ouvert : il reste jusqu'à ✕, Échap ou un appui ailleurs. */
function pin() {
  if (!anchor || !pop || pop.hidden) return;
  pinned = true;
  clearTimeout(hideTimer);
  if (lastRender) render(lastRender());
  pop.querySelector('[data-peek-close]')?.focus({ preventScroll: true });
}
let quietFocus = null;
/** Ferme l'aperçu ; le focus qui était dedans revient à l'élément, sans rouvrir l'aperçu. */
function closePinned() {
  const back = anchor;
  const inside = pop && pop.contains(document.activeElement);
  hidePeek();
  if (inside && back?.isConnected && typeof back.focus === 'function') {
    quietFocus = back;
    try { back.focus({ preventScroll: true }); } finally { quietFocus = null; }
  }
}
export function hidePeek() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  seq++;
  if (anchor) anchor.removeAttribute('aria-describedby');
  anchor = null;
  pinned = false;
  lastRender = null;
  closePop();
}
const laterHide = () => { clearTimeout(hideTimer); hideTimer = setTimeout(hidePeek, HIDE_DELAY); };
const canHover = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

// ------------------------------------------------------------ fiche complète (téléphone, bouton)
let bodyOf = null;
async function openSheet(el) {
  const ref = parseRef(el.dataset.srd);
  const ctx = app.ctx?.();
  if (!ref || !ctx?.cid) return;
  const row = indexRow(ctx, ref);
  const title = row ? srdTerm({ n: row.en, fr: row.fr }) : esc(el.textContent.trim());
  const url = ctx.href({ cid: ctx.cid, view: 'regles', id: ref.kind, rest: [ref.id] });
  const s = sheet({
    title: `${icon('book')} ${title}`, wide: true, body: skel(4),
    foot: `<a class="btn" href="${esc(url)}" data-close data-key="peek-open">${icon('book')}<span>${th('peek.open')}</span></a><button type="button" class="btn primary" data-close>${th('ui.close')}</button>`,
  });
  s.el?.classList?.add('peek-sheet');
  if (hiddenFor(ctx, ref)) { s.setBody(`<p class="ou-hidden-msg">${icon('eyeoff')} ${th('hid.forPlayer')}</p>`); return; }
  const res = await fetchRef(ref.kind, ref.id);
  if (!res?.item) { s.setBody(`<p class="bad">${th('outils.srd.notFound')}</p>`); return; }
  s.setTitle(`${icon('book')} ${srdTerm(res.item)}`);
  // 4.0 (poids-3) : body peut rendre une promesse (écran Règles chargé à la demande) ; à défaut, le texte brut de la fiche
  let body = null;
  try { body = bodyOf ? await bodyOf(ctx, ref.kind, ref.id, res.item) : null; } catch (e) { body = null; }
  if (typeof body !== 'string') body = `<div class="prose" lang="en">${ctx.md(res.item.d || '')}</div>`;
  s.setBody(`<div class="ou-entry peek-entry" data-key="peek-${esc(ref.kind)}-${esc(ref.id)}"><p class="ou-kind">${th('outils.srd.k.' + ref.kind)}</p>${body}
    ${res.homebrew ? `<p class="ou-attrib hb-src">${th('hb.source')}</p>` : attributionHtml()}</div>`);
}

// ------------------------------------------------------------ installation (une fois, par src/noyau.js ; 4.0, poids-3)
let installed = false;
/** Branche les info-bulles : body(ctx, genre, id, fiche) → HTML du corps d'une fiche (ou sa promesse : peekBody de regles.js). */
export function installPeek({ body } = {}) {
  if (body) bodyOf = body;
  setRefResolver(resolveRule);
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const target = (e) => {
    const el = e.target instanceof Element ? e.target.closest(TARGET) : null;
    return el && !el.closest('.peek') && !el.matches(':disabled') ? el : null;
  };
  const inPop = (n) => !!(pop && n instanceof Node && pop.contains(n));
  // souris : survol (délai court), l'aperçu reste ouvert quand la souris passe dessus
  // (téléphone : Chrome envoie de faux mouvements de souris après un toucher quand la page change sous le doigt)
  let lastTouch = 0;
  const mouseOk = (e) => e.pointerType === 'mouse' && canHover() && Date.now() - lastTouch > 1000;
  // 4.0 (finitions-c) : seul un vrai mouvement de la souris ouvre un aperçu. Quand la page bouge sous une souris immobile
  // (une feuille qui grandit après un clic, une liste qui s'allonge), le navigateur annonce un survol de l'élément qui
  // arrive sous le pointeur : l'aperçu s'ouvrait alors sans geste, par-dessus les boutons voisins, et prenait leurs clics
  // (durée d'un état, q2). Un tel survol est mis en attente : il ouvre l'aperçu si la souris bouge ensuite sur l'élément.
  // Un élément cliqué n'en ouvre plus tant que la souris ne l'a pas quitté.
  let px = NaN, py = NaN;
  let attente = null;
  let calme = null;
  const programme = (el) => {
    if (calme && calme.isConnected && calme.contains(el)) return;
    if (el === anchor) { clearTimeout(hideTimer); return; }
    if (pinned) return; // un aperçu épinglé n'est remplacé que par un geste explicite
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    showTimer = setTimeout(() => show(el), SHOW_DELAY);
  };
  document.addEventListener('pointerover', (e) => {
    if (!mouseOk(e)) return;
    const el = target(e);
    attente = null;
    if (!el) return;
    if (e.clientX === px && e.clientY === py && el !== anchor) { attente = el; return; } // la page a bougé, pas la souris
    programme(el);
  });
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const bouge = e.clientX !== px || e.clientY !== py;
    px = e.clientX; py = e.clientY;
    if (!bouge) return;
    const dans = (n) => e.target instanceof Node && n.contains(e.target);
    if (calme && !dans(calme)) calme = null;
    if (attente && attente.isConnected && dans(attente) && mouseOk(e)) { const el = attente; attente = null; programme(el); }
  }, { passive: true, capture: true });
  document.addEventListener('pointerout', (e) => {
    if (!mouseOk(e)) return;
    const el = target(e);
    if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return;
    clearTimeout(showTimer);
    if (anchor && !pinned && !inPop(e.relatedTarget)) laterHide();
  });
  // clavier : le focus ouvre, Échap ferme
  document.addEventListener('focusin', (e) => {
    const el = target(e);
    if (el && el !== anchor && el !== quietFocus && el.matches(':focus-visible')) show(el);
  });
  document.addEventListener('focusout', (e) => {
    if (!anchor || pinned || !target(e) || inPop(e.relatedTarget)) return;
    hidePeek();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !anchor) return;
    e.preventDefault();
    e.stopPropagation();
    closePinned();
  }, true);
  // téléphone : appui long → aperçu épinglé ; le clic qui suit est absorbé (l'action de l'élément n'a pas lieu)
  let lp = null;
  let swallowUntil = 0;
  let swallowEl = null;
  const clearLp = () => { if (lp) clearTimeout(lp.timer); lp = null; };
  document.addEventListener('pointerdown', (e) => {
    if (pinned && !inPop(e.target) && !(anchor && anchor.contains(e.target))) hidePeek();
    if (e.pointerType === 'mouse') return;
    lastTouch = Date.now();
    const el = target(e);
    clearLp();
    if (!el) return;
    const cur = { el, x: e.clientX, y: e.clientY, fired: false, timer: 0 };
    cur.timer = setTimeout(() => { cur.fired = true; swallowEl = el; swallowUntil = Date.now() + 1500; show(el, { pin: true }); }, LONG_PRESS);
    lp = cur;
  }, true);
  document.addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) clearLp(); }, true);
  document.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') lastTouch = Date.now(); if (lp?.fired) swallowUntil = Date.now() + 450; clearLp(); }, true);
  document.addEventListener('pointercancel', () => { if (lp?.fired) swallowUntil = Date.now() + 450; clearLp(); }, true);
  document.addEventListener('contextmenu', (e) => { if (target(e) && (lp || Date.now() < swallowUntil)) e.preventDefault(); }, true);
  window.addEventListener('click', (e) => {
    if (swallowEl && Date.now() < swallowUntil && e.target instanceof Node && swallowEl.contains(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      swallowEl = null;
    }
  }, true);
  document.addEventListener('click', (e) => {
    const el = target(e);
    if (!el || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (e.detail > 0) calme = el; // un clic de souris ou un toucher (pas la touche Entrée) : plus d'aperçu au survol ici
    // élément avec sa propre action (souvent déjà traitée par core/actions.js, qui empêche le comportement par défaut :
    // l'ordre des écouteurs dépend du chargement du noyau, 3.0) : l'aperçu se ferme, rien d'autre ne change
    if (!el.hasAttribute('data-srd')) { if (!pinned) hidePeek(); return; }
    if (e.defaultPrevented) return;
    hidePeek();
    if (el.tagName === 'A' && canHover() && !el.hasAttribute('data-srd-sheet')) return; // PC : le lien mène aux Règles
    e.preventDefault();
    openSheet(el);
  });
  let raf = 0;
  window.addEventListener('scroll', (e) => {
    if (!anchor || inPop(e.target)) return;
    // au survol, la page qui défile ferme l'aperçu ; épinglé ou ouvert au clavier (le focus fait défiler), il suit l'élément
    if (!pinned && document.activeElement !== anchor) { hidePeek(); return; }
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(place);
  }, true);
  window.addEventListener('resize', () => { if (anchor) { if (pinned) place(); else hidePeek(); } });
  window.addEventListener('hashchange', hidePeek);
}
