/* Vue « Fiche » (id fiche) : la fiche du personnage, en suivi léger (PV, CA, états, inspiration, ressources
   choisies) ou en fiche complète (caractéristiques, sauvegardes, compétences, attaques, aptitudes de classe et
   d'espèce, emplacements de sorts et magie de pacte, concentration, ressources, dés de vie, jets contre la mort,
   épuisement, repos guidés, montée de niveau, multiclassage). Toute modification de jeu passe par le moteur de
   règles (act) avec annulation ; l'édition libre par PUT …/sheet. La photo de la fiche papier reste à portée
   de doigt (bouton flottant).
   2.0 « l'essentiel d'abord » : PV, CA, états sont dans le bandeau du personnage (core/hud.js) en haut de l'écran ;
   l'en-tête de la fiche est compact, les contrôles secondaires (photo, portrait, historique, réglages, suivi
   léger/complet, personnage actif, nouveau personnage) passent dans le menu « ⋯ » ; les compétences maîtrisées
   d'abord, les autres repliées. Cette vue fournit au bandeau l'écriture de la fiche (setHudHooks).
   2.2 (vues personnalisées) : en fiche complète, les sections sous les PV se réordonnent et se replient (« ⋯ » →
   Réorganiser la fiche, ou le chevron de chaque section) ; mémorisé par campagne (préférence `ficheSections`). */
import { derive, ABILITIES, SKILLS, srdWeapon } from '../../../shared/rules/index.js';
import { aVerifier, bottesMax, bottesNotees } from '../../../shared/rules/a-verifier.js'; // 4.2 (bilan-fiche)
import { getClass } from '../../../shared/rules/classes.js';
import { loadData, sousListe, texte, langue } from '../core/srd-vf.js';
import {
  myChars, shownChar, act, rollDice, rollHtml, espNav, commandBar, skel, saveSheet, offersHtml, patchChar, errorBox, charsKey, writable,
} from './_espace.js';
// 4.0 (poids-2) : parcours chargés au geste (_fiche-parcours.js), petits morceaux d'interface dans le noyau (_fiche-rendus.js)
import {
  newCharacterWizard, shortRestFlow, longRestFlow, levelUpFlow, historyFlow, settingsFlow, paperFlow, portraitFlow,
  editSheetFlow, conditionsFlow, resourceAddFlow,
} from './_fiche-parcours.js';
import { classLine, prettySlug } from './_fiche-rendus.js';
import { trackingMode, pips, sneakDice, critExpr } from './_espace-logic.js';
import { portraitHtml as corePortrait, niveauDe, cadreDuNiveau, classKey, emblemeSvg } from '../core/portrait.js'; // 3.1 (VP3) : portraits dessinés, cadres
import { knownTerm } from '../../../shared/i18n-terms.js';
import { printHref } from './_imprimer-logic.js';
import { keysHtml, openHpPad, hpAction, rememberAmount } from '../core/hppad.js';
import { CLASS_STATS } from '../../../shared/i18n-terms.js';
import { srdRef, peekCond, peekName, peekKnown, peekLocal, knownRef, ruleOf } from './_peek.js';
import { setHudHooks } from '../core/hud.js';
import './_pretires.js'; // 3.2 (JO8) : gestes « Rendre » du prétiré
import { xpCardHtml } from './_perso-acces.js'; // G2 : XP (total, barre, montée disponible, journal) ; parcours chargés à la demande (2.7)
// 3.2 (JO8) : la fiche que je peux jouer : la mienne (pas en lecture seule), ou le prétiré que je joue, même invité
// (le serveur laisse un invité jouer la fiche qu'il a prise, et rien d'autre)
const ownSheet = (ctx, c) => c?.access === 'owner' && !ctx.campaign?.archivedAt && (writable(ctx) || !!c?.pregen);
/** Pastille « Prétiré » de l'en-tête (3.2, JO8) : libre (MJ) ou joué pour la session, avec « Rendre » pour qui le joue. */
function pregenPill(ctx, c) {
  if (!c?.pregen) return '';
  const { th, esc, icon } = ctx;
  const playing = !c.pregen.free && c.access === 'owner';
  const back = playing && !ctx.campaign?.archivedAt ? ` <button type="button" class="btn sm ghost" data-a="pt-release" data-id="${esc(c.id)}">${icon('undo')}<span>${th('jp.pt.giveBack')}</span></button>` : '';
  return `<p class="row pt-pill" data-key="pt-pill"><span class="pill brand">${icon('users')}${th(c.pregen.free ? 'jp.pt.pillFree' : playing ? 'jp.pt.pillYou' : 'jp.pt.pill')}</span>${back}</p>`;
}
import { hooks as shellHooks } from '../core/shell.js';
// 2.0 (chantier G1) : équipement porté, aptitudes en un geste, réserves, bonus et détail des calculs, propositions, phrases
import { stockRowHtml, weaponLine, armorLine, inactiveWhy, explainLabel, targetText } from './_fiche-rendus.js';
import { bonusValueText, bonusScaleText } from './_g1-logic.js';
import { splitDistName } from '../core/units.js';
import { usePhrases, phraseLi } from './_dire.js';
import { app } from '../core/app.js';
import { tier, ficheColumns } from '../core/mise-en-page.js';
import { registerGlobalActions } from '../core/actions.js';
import { go } from '../core/router.js';
import { dataUrl, rulesetId, rulesetName, RULESETS } from '../../../shared/rulesets.js';
import { orderSections, moveInList, cleanFicheSections } from '../../../shared/layouts.js';
import { creaturesSection, wildFormHtml } from './_creatures.js'; // 2.5 (J3) : créatures du personnage
import { chronicleKey, chronicleHref, countsHtml, lastLines, lineText, whenText, KIND_ICON } from './_chronique.js'; // 2.8 (J7)
import { moduleOn } from '../core/modules.js';
import { odometerHtml, bleedHtml, hpAttrs, digitsOf } from '../core/motion.js'; // 3.0 (VP5) : compteur mécanique, barre qui saigne

// le bandeau du personnage écrit la fiche par le moteur de règles (toast, annulation) et choisit les états ici ;
// sur la fiche et le sac, il montre le personnage affiché (pas seulement le personnage actif)
setHudHooks({ act, conditions: conditionsFlow });
shellHooks.hudCharacter = (ctx) => (['fiche', 'sac', 'sorts'].includes(ctx.view?.id) ? shownChar(ctx) : null);
// menu ⋯ : « Imprimer… » mène à l'écran d'impression (chargé à la demande depuis la 2.7, d'où l'action ici) ;
// la feuille se ferme d'abord, puis on change d'écran
registerGlobalActions({ 'pr-go': (el) => { if (el.dataset.href) go(el.dataset.href); } });

const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const signA = (n) => (n >= 0 ? '+' : '-') + Math.abs(n);
// finitions-b : même clé et même lecture que les autres écrans (loadData : textes officiels français joints, relus quand
// la langue change)
const SRD_KEY = 'data:/data/srd-classes.json';
const loadSrd = () => loadData('/data/srd-classes.json');

/** Portrait (photo recadrée ou portrait dessiné, cadre selon le niveau : core/portrait.js, 3.1 VP3) ; signature d'avant
    gardée pour les écrans qui l'importent (« esp-plg » : grand portrait de l'en-tête). */
export function portraitHtml(ctx, c, cls = '') {
  return corePortrait(c, { taille: /\besp-plg\b/.test(cls) ? 'l' : 'm', cid: ctx.cid, cls });
}
/**
 * En-tête « parchemin vivant » (3.1, VP9) : grand portrait encadré selon le niveau, pastille du niveau (le métal du cadre
 * dit en toutes lettres pour les lecteurs d'écran), emblème de la classe principale devant la ligne de classe.
 */
function enteteHtml(ctx, c, d) {
  const { esc } = ctx;
  const n = niveauDe(c) || d.level || 0;
  const metal = cadreDuNiveau(n);
  // 4.0 premium : une pastille au chiffre du niveau (le niveau et le métal du cadre restent dits en toutes lettres)
  const ruban = n ? `<span class="fss-ruban" data-cadre="${metal}" title="${esc(ctx.t('fss.pt.frame', { metal: ctx.t('fss.pt.metal.' + metal), n }))}"><span aria-hidden="true">${n}</span><span class="sr">${esc(ctx.t('fss.pt.frame', { metal: ctx.t('fss.pt.metal.' + metal), n }))}</span></span>` : '';
  return `<span class="fss-h-pt">${portraitHtml(ctx, c, 'esp-plg')}${ruban}</span>`;
}
/**
 * Harmonisation visible (3.1, VP9) : une gemme par place (allumée si un objet y est harmonisé), le compte en toutes
 * lettres pour les lecteurs d'écran. Rien quand aucune place n'est prise.
 */
export function harmoGemmes(ctx, n, max) {
  const m = Math.max(0, Number(max) || 0);
  if (!m || !n) return '';
  const lab = `${ctx.termText('Attunement', 'Harmonisation')} ${n}/${m}`;
  return `<span class="fss-harmo" role="img" aria-label="${ctx.esc(lab)}" title="${ctx.esc(lab)}">${Array.from({ length: m }, (_, i) => `<i${i < n ? ' class="on"' : ''}></i>`).join('')}</span>`;
}
const classEmbleme = (c) => { const k = classKey(c.sheet?.classes || c.classes); return k ? emblemeSvg(k, 'fss-emb') : ''; };
const statusPill = (ctx, c) => (c.status === 'active' ? '' : `<span class="pill ${c.status === 'dead' ? 'bad' : 'line'}">${ctx.icon(c.status === 'dead' ? 'skull' : 'moon')}${ctx.th('espace.status.' + c.status)}</span>`);

// ------------------------------------------------------------ blocs
// 4.0 premium (premium-ecrans) : apresJauge, posé juste sous la jauge (CA, initiative et vitesse de la fiche complète,
// comme le prototype : en cartes sous le nombre de PV, avant la saisie des dégâts ; ordre de lecture = ordre visuel)
function hpBlock(ctx, c, d, { big = true, apresJauge = '' } = {}) {
  const { th, icon } = ctx;
  const hp = d.hp;
  const pct = hp.max ? Math.round((100 * hp.current) / hp.max) : 0;
  const tone = pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : '';
  const own = ownSheet(ctx, c);
  return `<div class="esp-hpblock" data-key="hp"${hpAttrs(c.id, hp.current)}>
    <div class="hp"><div><span class="hp-n esp-hp-n">${odometerHtml(hp.current, { places: digitsOf(hp.max) })}</span> <span class="hp-m">/ ${hp.max} ${th('w.perso.hp')}${hp.temp ? ` · <b class="esp-temp">+${hp.temp}</b> ${th('w.perso.temp')}` : ''}</span></div>
      ${d.dead ? `<span class="pill bad">${icon('skull')}${th('espace.hp.dead')}</span>` : d.dying ? `<span class="pill bad">${th('espace.hp.dying')}</span>` : d.stable ? `<span class="pill warn">${ctx.term('Stable', 'Stabilisé')}</span>` : hp.current * 2 <= hp.max ? `<span class="pill warn">${ctx.term('Bloodied', 'En péril')}</span>` : `<span class="hp-etat">${th(hp.current >= hp.max ? 'aa.pv.indemne' : 'aa.pv.blesse')}</span>`}</div>
    <div class="bar ${tone}" role="meter" aria-label="${th('w.perso.hp')}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}">${bleedHtml(pct)}<i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>
    ${apresJauge}${own && d.dead ? deadBlock(ctx, c) : ''}${own && !d.dead ? `<form class="esp-hpform tb-hpform" data-form="f-hp" data-key="hpform" data-hppad>
      <label class="sr" for="hp-amt">${th('w.perso.amount')}</label>
      <input id="hp-amt" name="amount" type="number" inputmode="numeric" min="0" max="999" placeholder="${th('espace.hp.amountPh')}" data-keep="1" data-hp-amount autocomplete="off"${big ? '' : ' class="sm"'}>
      <button type="submit" class="btn chipbtn esp-dmg" name="kind" value="damage">${icon('minus')}<span>${th('w.perso.damage')}</span></button>
      <button type="submit" class="btn primary esp-heal" name="kind" value="heal">${icon('plus')}<span>${th('w.perso.heal')}</span></button>
      <button type="submit" class="btn esp-tmp" name="kind" value="temp">${icon('shield')}<span>${th('espace.hp.temp')}</span></button>
      <div class="tb-padkeys">${keysHtml({ compact: true })}</div>
    </form>${reactionsRow(ctx, c)}` : ''}</div>`;
}

/** QA joueur J-31 : personnage mort (3 échecs, dégâts massifs, épuisement 6) : les deux issues à portée de doigt, au lieu
    d'une « action revive » invisible : annuler la dernière modification (côté serveur : marche après un rechargement) ou
    « Ramené à la vie » (un sort ou le MJ : action revive du moteur, PV choisis). */
function deadBlock(ctx, c) {
  const { th, icon, esc } = ctx;
  return `<div class="banner bad q1-dead" id="q1-dead" data-key="q1-dead" role="group" aria-labelledby="q1-dead-h">${icon('skull')}<div class="grow">
    <p id="q1-dead-h"><b>${th('q1.dead.title', { name: c.name })}</b></p><p class="small">${th('q1.dead.hint')}</p>
    <div class="row q1-dead-acts"><button type="button" class="btn sm" data-a="q1-dead-undo" data-char="${esc(c.id)}">${icon('undo')}<span>${th('q1.dead.undo')}</span></button>
    <button type="button" class="btn sm primary" data-a="q1-revive" data-char="${esc(c.id)}">${icon('heartplus')}<span>${th('q1.dead.revive')}</span></button></div></div></div>`;
}

/** Moine : Deflect Attacks (niveau 3) et Slow Fall (niveau 4), réactions que le joueur DÉCIDE d'utiliser (« you can ») ;
    cochées, elles s'appliquent au prochain dégât saisi ici (action damage : deflect, slowFall). */
function reactionsRow(ctx, c) {
  const monk = (c.sheet.classes || []).filter((e) => e.id === 'monk').reduce((t, e) => t + (Number(e.level) || 0), 0);
  if (monk < 3) return '';
  const chip = (k, en, fr) => `<button type="button" class="chip esp-sm${ctx.ui[`g1r:${k}`] ? ' on' : ''}" aria-pressed="${!!ctx.ui[`g1r:${k}`]}" data-a="g1-react" data-k="${k}">${ctx.icon('shield')}<span>${ctx.esc(ctx.termText(en, fr))}</span></button>`;
  return `<div class="row g1-react" data-key="g1-react">${chip('deflect', 'Deflect Attacks', 'Déviation d’assaut')}${monk >= 4 ? chip('slowFall', 'Slow Fall', 'Chute ralentie') : ''}<small class="muted">${ctx.th('g1.react.hint')}</small></div>`;
}

function deathSaves(ctx, c, d) {
  if (d.hp.current > 0 || d.dead) return '';
  const ds = c.sheet.deathSaves || {};
  const dots = (n, cls) => [0, 1, 2].map((i) => `<i class="esp-pip ${cls}${i < n ? ' on' : ''}" aria-hidden="true"></i>`).join('');
  const b = (k, l) => `<button type="button" class="btn sm" data-a="f-ds" data-k="${k}">${l}</button>`;
  return `<section class="card esp-death" data-key="death" aria-labelledby="ds-h"><div class="card-h"><h2 id="ds-h">${ctx.icon('skull')}${ctx.term('Death Saving Throws', 'Jets de sauvegarde contre la mort')}</h2></div>
    <div class="row between"><span>${ctx.th('espace.ds.success')} ${dots(ds.success || 0, 'ok')}</span><span>${ctx.th('espace.ds.failure')} ${dots(ds.failure || 0, 'bad')}</span></div>
    <div class="row">${b('success', ctx.th('espace.ds.success'))}${b('failure', ctx.th('espace.ds.failure'))}${b('nat20', ctx.th('espace.ds.nat20'))}${b('nat1', ctx.th('espace.ds.nat1'))}${b('stable', ctx.term('Stable', 'Stabilisé'))}
    <button type="button" class="btn primary sm" data-a="f-ds-roll">${ctx.icon('dice')}<span>${ctx.th('espace.ds.roll')}</span></button></div></section>`;
}

function conditionsRow(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const list = d.conditions.map((x) => `<button type="button" class="chip on esp-sm esp-cond" data-a="f-cond-off" data-id="${ctx.esc(x.id)}"${peekCond(ctx, x)}${own ? '' : ' disabled'} title="${ctx.th('espace.cond.remove', { name: ctx.termText(x.en, x.fr) })}">${ctx.esc(ctx.termText(x.en, x.fr))}${own ? ctx.icon('x') : ''}</button>`).join('');
  const exh = d.exhaustion ? `<span class="pill warn"${peekCond(ctx, 'exhaustion')}>${ctx.esc(ctx.termText('Exhaustion', 'Épuisement'))} ${d.exhaustion}</span>` : '';
  return `<div class="chips esp-condrow" data-key="conds">${list}${exh}${own ? `<button type="button" class="chip esp-dashed esp-cond-add" data-a="f-conds">${ctx.icon('plus')}<span>${ctx.th('espace.cond.add')}</span></button>` : ''}${!list && !exh ? `<span class="muted small">${ctx.th('w.perso.noCondition')}</span>` : ''}</div>`;
}

function toggles(ctx, c, d) {
  const { icon, th } = ctx;
  const conc = d.concentration;
  return `<div class="row esp-toggles" data-key="toggles">
    <button type="button" class="chip${c.sheet.inspiration ? ' on' : ''}" aria-pressed="${!!c.sheet.inspiration}" data-a="f-insp">${icon('star')}<span>${ctx.term('Heroic Inspiration', 'Inspiration héroïque')}</span></button>
    ${conc ? `<button type="button" class="chip on esp-conc" aria-pressed="true" data-a="f-conc-off" title="${th('espace.conc.end')}"${peekName(ctx, [conc.spell], ['sort'])}>${icon('focus')}<span>${ctx.esc(ctx.termText('Concentration', 'Concentration'))}${ctx.lang === 'en' ? ': ' : ' : '}${ctx.esc(conc.spell)}</span>${icon('x')}</button>`
    : `<button type="button" class="chip" aria-pressed="false" data-a="f-conc">${icon('focus')}<span>${ctx.term('Concentration', 'Concentration')}</span></button>`}</div>`;
}

function slotsBlock(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const rows = d.slots.map((s) => `<div class="esp-slotrow" data-key="sl-${s.level}"><span class="esp-slot-l">${ctx.th('espace.slot.level', { n: s.level })}</span><span class="esp-pips">${pips(s.max + s.extra, s.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="f-slot" data-l="${s.level}" data-on="${on ? 1 : 0}"${own ? '' : ' disabled'} aria-label="${ctx.th(on ? 'espace.slot.use' : 'espace.slot.recover', { n: s.level, i: i + 1 })}"></button>`).join('')}</span><small class="muted">${s.available}/${s.max + s.extra}</small></div>`).join('');
  const pact = d.pact.max ? `<div class="esp-slotrow" data-key="sl-pact"><span class="esp-slot-l">${ctx.term('Pact Magic', 'Magie de pacte')} <small>(${ctx.th('espace.slot.level', { n: d.pact.level })})</small></span><span class="esp-pips">${pips(d.pact.max, d.pact.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="f-pact" data-on="${on ? 1 : 0}"${own ? '' : ' disabled'} aria-label="${ctx.th(on ? 'espace.slot.usePact' : 'espace.slot.recoverPact', { i: i + 1 })}"></button>`).join('')}</span><small class="muted">${d.pact.available}/${d.pact.max}</small></div>` : '';
  return rows + pact;
}

function resourcesBlock(ctx, c, d, { only } = {}) {
  const own = ownSheet(ctx, c);
  const list = d.resources.filter((r) => !only || only.includes(r.id));
  return list.map((r) => {
    if (r.kind === 'stock') return stockRowHtml(ctx, c, r); // réserve (R8) : jauge, ±, humeur
    const name = ctx.esc(ctx.termText(r.en, r.fr));
    const rec = ctx.th('espace.rec.' + r.recover);
    if (r.pool || r.max > 12) {
      return `<div class="esp-res pool" data-key="r-${ctx.esc(r.id)}"><span><b>${name}</b><small class="muted"> · ${rec}</small></span><span class="esp-stepper"><button type="button" class="iconbtn bordered" data-a="f-res" data-id="${ctx.esc(r.id)}" data-d="-1"${own && r.value > 0 ? '' : ' disabled'} aria-label="${ctx.th('espace.res.use', { name: ctx.termText(r.en, r.fr) })}">${ctx.icon('minus')}</button><b class="num">${r.value}/${r.max}</b><button type="button" class="iconbtn bordered" data-a="f-res" data-id="${ctx.esc(r.id)}" data-d="1"${own && r.used > 0 ? '' : ' disabled'} aria-label="${ctx.th('espace.res.recover', { name: ctx.termText(r.en, r.fr) })}">${ctx.icon('plus')}</button></span></div>`;
    }
    return `<div class="esp-res" data-key="r-${ctx.esc(r.id)}"><span><b>${name}</b><small class="muted"> · ${rec}</small></span><span class="esp-pips">${pips(r.max, r.used).map((on, i) => `<button type="button" class="esp-pip-b${on ? ' on' : ''}" data-a="f-res" data-id="${ctx.esc(r.id)}" data-d="${on ? -1 : 1}"${own ? '' : ' disabled'} aria-label="${ctx.th(on ? 'espace.res.useOne' : 'espace.res.recoverOne', { name: ctx.termText(r.en, r.fr), i: i + 1 })}"></button>`).join('')}</span></div>`;
  }).join('');
}

function statsRow(ctx, d) {
  const cell = (label, value, title) => `<div${title ? ` title="${ctx.esc(title)}"` : ''}><span>${label}</span><b>${ctx.esc(value)}</b></div>`;
  // G1 : CA, initiative et vitesse ouvrent le détail du calcul (derive().breakdown)
  // 4.0 (socle-v4) : nom accessible = texte visible, puis le geste en texte masqué (axe : label-content-name-mismatch)
  const ex = (k, label, value) => `<button type="button" class="g1-kv" data-a="g1-explain" data-k="${k}"><span>${label}</span><b>${ctx.esc(value)}</b><span class="sr"> — ${ctx.th('g1.ex.tap', { what: explainLabel(k), value })}</span></button>`;
  return `<div class="kv esp-kv" data-key="kv">${ex('ac', ctx.th('w.perso.ac'), d.ac)}${ex('init', ctx.esc(ctx.termText('Initiative', 'Initiative')), sign(d.init - d.d20malus))}${ex('speed', ctx.th('espace.speed'), ctx.dist(d.speed))}
    ${cell(ctx.th('espace.pb'), sign(d.pb), ctx.termText('Proficiency Bonus', 'Bonus de maîtrise'))}${cell(ctx.th('espace.passive'), d.passive.perception, ctx.termText('Passive Perception', 'Perception passive'))}${cell(ctx.th('w.perso.hitDice'), d.hitDice.map((h) => `${h.available}/${h.max} ${h.die}`).join(' · ') || '—')}</div>`;
}

function abilitiesCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  return `<section class="card esp-card" data-key="abil" aria-labelledby="ab-h"><div class="card-h"><h2 id="ab-h">${ctx.icon('user')}${ctx.th('espace.abilities')}</h2><span class="row nowrap"><button type="button" class="iconbtn sm" data-a="g1-explain" data-k="save.str" aria-label="${ctx.th('g1.ex.saves')}" title="${ctx.th('g1.ex.saves')}">${ctx.icon('sliders')}</button>${own ? `<button type="button" class="iconbtn sm" data-a="f-edit" data-s="abilities" aria-label="${ctx.th('espace.edit.title', { what: ctx.t('espace.abilities') })}">${ctx.icon('edit')}</button>` : ''}</span></div>
    <div class="esp-abils">${ABILITIES.map((a) => {
      const sv = d.saves[a.id];
      return `<div class="esp-abil" data-key="ab-${a.id}"><button type="button" class="esp-abil-b" data-a="f-roll" data-kind="check" data-id="${a.id}" ><small>${ctx.esc(a.abbr[ctx.lang === 'en' ? 'en' : 'fr'])}</small><b>${sign(d.mods[a.id])}</b><span>${d.abilities[a.id]}</span><span class="sr">${ctx.th('espace.roll.checkSr', { name: ctx.lang === 'en' ? a.en : deName(a.fr) })}</span></button>
        <button type="button" class="esp-save${sv.prof ? ' prof' : ''}" data-a="f-roll" data-kind="save" data-id="${a.id}" ><i aria-hidden="true"></i>${ctx.th('espace.saveShort')} ${sign(sv.bonus)}<span class="sr">${ctx.th('espace.roll.saveSr', { name: ctx.lang === 'en' ? a.en : deName(a.fr) })}</span></button></div>`;
    }).join('')}</div></section>`;
}

function skillsCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const item = (k) => {
    const s = d.skills[k.id];
    return `<li data-key="sk-${k.id}"><button type="button" class="esp-skill${s.prof ? ' prof' : ''}${s.prof === 2 ? ' exp' : ''}" data-a="f-roll" data-kind="skill" data-id="${k.id}" ><i aria-hidden="true"></i><span>${ctx.term(k.en, k.fr, { bold: false })}</span><b>${sign(s.bonus)}</b></button></li>`;
  };
  // l'essentiel d'abord : les compétences maîtrisées (expertise en tête), les autres repliées
  const mine = SKILLS.filter((k) => d.skills[k.id]?.prof).sort((a, b) => (d.skills[b.id].prof - d.skills[a.id].prof));
  const rest = SKILLS.filter((k) => !d.skills[k.id]?.prof);
  const list = mine.length ? `<ul class="esp-skills" data-key="sk-mine">${mine.map(item).join('')}</ul>` : '';
  const more = rest.length ? `<details class="fd-skill-more" data-key="sk-more"${mine.length ? '' : ' open'}><summary>${ctx.th('fd.fiche.otherSkills', { n: rest.length })}</summary><ul class="esp-skills">${rest.map(item).join('')}</ul></details>` : '';
  return `<section class="card esp-card" data-key="skills" aria-labelledby="sk-h"><div class="card-h"><h2 id="sk-h">${ctx.icon('star')}${ctx.term('Skills', 'Compétences')}</h2>${own ? `<button type="button" class="iconbtn sm" data-a="f-edit" data-s="skills" aria-label="${ctx.th('espace.edit.title', { what: ctx.termText('Skills', 'Compétences') })}">${ctx.icon('edit')}</button>` : ''}</div>
    ${list}${more}</section>`;
}

/** Nom d'une attaque relié à sa règle (arme du SRD ou objet magique ; frappe à mains nues : glossaire) : aperçu. */
function atkRef(ctx, w, html) {
  const r = ruleOf(ctx, [w.nameEn, w.name, w.unarmed ? 'Unarmed Strike' : ''], w.unarmed ? ['glossaire', 'action'] : ['equipement', 'objet']);
  return r ? srdRef(ctx, r.kind, r.id, html) : html;
}

function attacksCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const sa = sneakDice(d);
  const sneakOn = !!ctx.ui.sneak;
  const name = (w) => (ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn);
  // J-07 : la botte d'arme (Weapon Mastery) seulement si le personnage peut s'en servir (moteur : masteryActive false =
  // classe sans Weapon Mastery, ou type d'arme non choisi) ; null = aptitude présente sans choix enregistré
  const rows = d.attacks.map((w, i) => `<li data-key="atk-${i}" class="esp-atk"><span class="esp-atk-n"><b>${atkRef(ctx, w, ctx.esc(name(w)))}</b>${w.source === 'item' ? ` <span class="pill line g1-src">${ctx.th('g1.atk.fromBag')}</span>` : ''}<small class="muted">${ctx.esc([knownList(ctx, w.dmgType || w.type), rangeText(ctx, w.range), w.masteryActive === false ? '' : known(ctx, w.mastery), w.martialArtsFor ? `${ctx.termText('Martial Arts', 'Arts martiaux')} : ${ctx.t('g1.atk.maInstead', { die: String(w.dmg).match(/^\d+d\d+/)?.[0] || '', base: w.martialArtsFor })}` : '', w.unarmed && d.grapple ? grappleText(ctx, d.grapple) : ''].filter(Boolean).join(' · '))}</small></span>
      <span class="row nowrap"><button type="button" class="btn sm" data-a="f-atk" data-i="${i}">${ctx.icon('target')}<span>${sign(w.hit - d.d20malus)}</span><span class="sr"> — ${ctx.th('espace.atk.rollHit', { name: name(w), bonus: sign(w.hit - d.d20malus) })}</span></button>
      <button type="button" class="btn sm primary" data-a="f-dmg" data-i="${i}">${ctx.icon('sword')}<span>${ctx.esc(w.dmg)}</span><span class="sr"> — ${ctx.th('espace.atk.rollDmg', { name: name(w), dmg: w.dmg })}</span></button>${w.dmgVersatile && w.dmgVersatile !== w.dmg ? `<button type="button" class="btn sm ghost g1-vers" data-a="f-dmg" data-i="${i}" data-v="1" title="${ctx.th('g1.atk.versatile')}">${ctx.icon('sword')}<span>${ctx.esc(w.dmgVersatile)}</span><span class="sr"> — ${ctx.th('g1.atk.versatileLong', { name: name(w), dmg: w.dmgVersatile })}</span></button>` : ''}</span></li>`).join('');
  return `<section class="card esp-card" data-key="atks" aria-labelledby="atk-h"><div class="card-h"><h2 id="atk-h">${ctx.icon('sword')}${ctx.th('espace.atk.title')}</h2>${own ? `<button type="button" class="iconbtn sm" data-a="f-edit" data-s="weapons" aria-label="${ctx.th('espace.atk.edit')}">${ctx.icon('edit')}</button>` : ''}</div>
    ${sa ? `<div class="esp-sneak tb-sneakrow"><button type="button" class="chip tb-sneak${sneakOn ? ' on' : ''}" aria-pressed="${sneakOn}" data-a="f-sneak" aria-describedby="sa-hint">${ctx.icon('target')}<span>${ctx.term('Sneak Attack', 'Attaque sournoise')} (${ctx.esc(sa)})</span></button><small class="muted" id="sa-hint">${ctx.th('espace.atk.sneakHint')}</small></div>` : ''}
    ${rows ? `<ul class="list">${rows}</ul>` : `<p class="muted">${ctx.th('espace.atk.none')}</p>`}
    ${masteriesLine(ctx, c, own)}
    ${d.spellAttack != null ? `<p class="small muted">${ctx.term('Spell Attack', 'Attaque de sort')} ${sign(d.spellAttack)} · ${ctx.term('Spell Save DC', 'DD de sauvegarde des sorts')} ${d.spellDc}</p>` : ''}</section>`;
}

/**
 * 4.2 (bilan-fiche) : bottes d'arme notées (« Dague, Épée longue · 2 sur 4 ») et, pour le propriétaire, le bouton qui ouvre
 * leur section d'édition (_espace-flows.js). Rien pour une fiche sans classe à bottes ni botte notée (version classique
 * comprise : bottesMax y vaut 0).
 */
function masteriesLine(ctx, c, own) {
  const s = c.sheet || {};
  const max = bottesMax(s), have = bottesNotees(s);
  if (!max && !have) return '';
  const names = Object.keys(s.masteries || {}).map((k) => { const w = srdWeapon(k); return w ? ctx.termText(w.en, w.fr) : k; });
  return `<div class="row esp-wm" data-key="wm"><small class="muted grow">${ctx.term('Weapon Mastery', 'Bottes d’arme')}${ctx.esc(ctx.t('ui.colon'))}${ctx.esc(names.join(', ') || ctx.t('bf.wm.noneChosen'))}${max ? ` · ${ctx.th('bf.wm.count', { n: have, m: max })}` : ''}</small>${own ? `<button type="button" class="btn sm ghost" data-a="f-edit" data-s="masteries">${ctx.icon('edit')}<span>${ctx.th(have ? 'bf.wm.change' : 'bf.wm.choose')}</span><span class="sr"> ${ctx.esc(ctx.termText('Weapon Mastery', 'Bottes d’arme'))}</span></button>` : ''}</div>`;
}

/**
 * 4.2 (bilan-fiche) : encart « À vérifier », pour le seul propriétaire de la fiche (ni lecteur, ni personnage hors Grimoire,
 * ni version classique : aVerifier rend [] pour elles) : incohérences probables (shared/rules/a-verifier.js), chacune avec
 * « Corriger », qui ouvre la section d'édition voulue. Calculé à chaque rendu : un point corrigé disparaît tout de suite.
 */
function aVerifierHtml(ctx, c, own) {
  if (!own || c.hors) return '';
  const pts = aVerifier(c.sheet);
  if (!pts.length) return '';
  const text = (p) => (p.id === 'speed' ? [ctx.t('bf.av.speed', { saisie: ctx.dist(p.saisie), espece: ctx.dist(p.espece) }), ctx.t('bf.av.speedHint')]
    : p.id === 'masteries' ? [ctx.t('bf.av.masteries', { n: p.n, have: p.have, total: p.total }), '']
      : [ctx.t('bf.av.languages', { have: p.have, min: p.min }), ctx.t('bf.av.languagesHint')]);
  return `<section class="card esp-card fd-averifier" data-key="a-verifier" aria-labelledby="av-h"><div class="card-h"><h2 id="av-h">${ctx.icon('question')}${ctx.th('bf.av.title')}</h2></div>
    <p class="small muted">${ctx.th('bf.av.intro')}</p><ul class="list">${pts.map((p) => {
    const [m, h] = text(p);
    return `<li class="row" data-key="av-${p.id}"><span class="grow">${ctx.esc(m)}${h ? `<br><small class="muted">${ctx.esc(h)}</small>` : ''}</span><button type="button" class="btn sm" data-a="f-edit" data-s="${p.section}" aria-label="${ctx.th('bf.av.fixLong', { what: m })}">${ctx.icon('edit')}<span>${ctx.th('bf.av.fix')}</span></button></li>`;
  }).join('')}</ul></section>`;
}

function magicCard(ctx, c, d) {
  if (!d.slots.length && !d.pact.max && d.spellDc == null) return '';
  return `<section class="card esp-card" data-key="magic" id="fd-magie" aria-labelledby="mg-h"><div class="card-h"><h2 id="mg-h">${ctx.icon('wand')}${ctx.th('espace.magic.title')}</h2>${d.spellDc != null ? `<span class="pill">${ctx.th('espace.magic.dc', { dc: d.spellDc, atk: sign(d.spellAttack) })}</span>` : ''}<a class="btn sm" data-key="g2-mysp" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'sorts', id: c.id }))}">${ctx.icon('wand')}<span>${ctx.th('g2.nav.sorts')}</span></a></div>
    ${slotsBlock(ctx, c, d) || `<p class="muted small">${ctx.th('espace.magic.noSlots')}</p>`}</section>`;
}

function resourcesCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const stats = Object.entries(d.classStats).flatMap(([cid, st]) => Object.entries(st).filter(([k]) => !['dc', 'sneakDice', 'divineSparkDice', 'weaponMastery'].includes(k)).map(([k, v]) => [cid, k, v]));
  // B-04 : « attacks » est le nombre d'attaques par action Attaque (1 avant Extra Attack), pas « Extra Attack 1 »
  const SHOWN = ['sneakAttack', 'rageDamage', 'attacks', 'martialArts', 'unarmoredMovement', 'inspirationDie', 'invocations', 'divineSpark'];
  // J-09 : DD des aptitudes (moine : Monk's Focus, Sag ; roublard : Cunning Strike, Dex), affiché dans les statistiques
  // le DD du roublard ne sert qu'à Cunning Strike (niveau 5, p. 62) : pas avant
  const dcs = Object.entries(d.classStats).filter(([cid, st]) => Number.isFinite(st.dc) && !(cid === 'rogue' && (d.classes.find((e) => e.id === 'rogue')?.level || 0) < 5));
  const dcHtml = dcs.map(([cid, st]) => { const cl = d.classes.find((e) => e.id === cid); return `<span class="pill line q1-dc" data-key="dc-${ctx.esc(cid)}">${ctx.esc(ctx.termText('Feature save DC', 'DD des aptitudes'))}${dcs.length > 1 && cl ? ` (${ctx.esc(ctx.termText(cl.en, cl.fr))})` : ''} ${st.dc}</span>`; }).join('');
  // J-08 : Unarmored Movement est une vitesse (en pieds dans le SRD) : unité du compte
  const statVal = (k, v) => (k === 'unarmoredMovement' && Number.isFinite(Number(v)) ? ctx.dist(Number(v), { sign: true }) : v);
  const statHtml = dcHtml + stats.filter(([, k]) => SHOWN.includes(k) && CLASS_STATS[k]).map(([, k, v]) => `<span class="pill line">${ctx.esc(ctx.termText(CLASS_STATS[k].en, CLASS_STATS[k].fr))} ${ctx.esc(statVal(k, v))}</span>`).join('');
  return `<section class="card esp-card" data-key="res" aria-labelledby="rs-h"><div class="card-h"><h2 id="rs-h">${ctx.icon('flame')}${ctx.th('espace.res.title')}</h2>${own ? `<span class="row nowrap"><button type="button" class="btn ghost sm" data-a="g1-stock-add" data-char="${ctx.esc(c.id)}">${ctx.icon('plus')}<span>${ctx.th('g1.stock.add')}</span></button><button type="button" class="btn ghost sm" data-a="f-res-add">${ctx.icon('plus')}<span>${ctx.th('espace.res.addShort')}</span></button></span>` : ''}</div>
    ${statHtml ? `<div class="chips esp-stats">${statHtml}</div>` : ''}
    ${resourcesBlock(ctx, c, d) || `<p class="muted small">${ctx.th('espace.res.none')}</p>`}</section>`;
}

// 2.10 (T4) : fiche d'une version de règles de 2014 (SRD 5.1, A5E, BFRD) : sa version, ses tables de classe, ses aptitudes
// (textes de la version) et ce qui reste « à appliquer à la main » ; avertissement si la campagne a changé de version depuis
const GENERIC_TRAITS = /^(ability score increases?|age|alignment|size|speed|languages?|subraces?)$/i;
function classicFeaturesCard(ctx, c, d) {
  const info = d.classic;
  const url = dataUrl(info.ruleset, 'srd-classes.json');
  const q = ctx.use(`data:${url}`, { loader: () => fetch(url, { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }), ttl: 24 * 3600 * 1000 });
  const raw = q.data && !Array.isArray(q.data) ? q.data : {};
  const camp = rulesetId(ctx.campaign?.settings?.ruleset);
  const name = rulesetName(info.ruleset, ctx.lang);
  const out = [`<p class="banner small cl-ver" data-key="cl-ver">${ctx.icon('book')}<span>${ctx.th('cl.f.version', { name })}</span></p>`];
  if (camp !== info.ruleset) out.push(`<p class="banner warn small" data-key="cl-drift">${ctx.icon('bolt')}<span>${ctx.th('cl.f.drift', { sheet: name, campaign: rulesetName(camp, ctx.lang) })}</span></p>`);
  const text = (r, f) => { const x = (r?.f || []).find((y) => y.n === f.en && Number(y.lv) === Number(f.level) && (!f.sub || y.sub === f.sub)) || (r?.f || []).find((y) => y.n === f.en); return x?.d ? `<div class="prose" lang="en">${ctx.md(x.d)}</div>` : `<p class="muted small">${ctx.th('cl.noText')}</p>`; };
  for (const cl of info.classes) {
    const e = d.classes.find((x) => x.id === cl.classId);
    const def = getClass(cl.classId);
    if (!e || !def) continue;
    const r = (raw.classes || []).find((x) => x.id === def.base);
    const sub = e.subclass ? def.subclasses?.[e.subclass] : null;
    out.push(`<h3 class="esp-feat-h">${ctx.esc(ctx.termText(e.en, e.fr))} ${e.level}${e.subclass ? ` · ${ctx.esc(sub ? ctx.termText(sub.en, sub.fr) : prettySlug(e.subclass))}` : ''}</h3>`);
    const cols = (cl.cols || []).filter((x) => x.v && x.v !== '—');
    if (cols.length) out.push(`<p class="chips cl-cols" data-key="cl-cols-${ctx.esc(cl.classId)}" aria-label="${ctx.th('cl.f.table', { n: e.level })}">${cols.map((x) => `<span class="pill line"><span lang="en">${ctx.esc(x.n)}</span> ${ctx.esc(x.v)}</span>`).join('')}</p>`);
    if (cl.noList) out.push(`<p class="hint">${ctx.th('cl.cr.listFree')}</p>`);
    out.push(cl.features.map((f, i) => `<details class="esp-feat" data-key="cf-${ctx.esc(cl.classId)}-${i}"><summary>${ctx.term(f.en, f.fr)} <small class="muted">${ctx.th('espace.feat.level', { n: f.level })}</small>${f.auto ? '' : ` <span class="pill warn">${ctx.th('cl.manualShort')}</span>`}</summary>${text(r, f)}</details>`).join(''));
  }
  const sp = c.sheet.rules?.species;
  if (sp) {
    const rs = (raw.species || []).find((x) => x.id === sp.base);
    const parent = rs?.of ? (raw.species || []).find((x) => x.id === rs.of) : null;
    const seen = new Set();
    const tr = [...(parent?.tr || []), ...(rs?.tr || [])].filter((x) => !GENERIC_TRAITS.test(String(x.n || '')) && !seen.has(x.n) && seen.add(x.n));
    if (tr.length) {
      out.push(`<h3 class="esp-feat-h">${ctx.esc(ctx.termText(sp.en, sp.fr))}</h3>`);
      out.push(tr.map((f, i) => `<details class="esp-feat" data-key="cs-${i}"><summary>${ctx.term(f.n, f.fr)}</summary><div class="prose" lang="en">${ctx.md(f.d || '')}</div></details>`).join(''));
    }
  }
  const manual = info.manual || [];
  if (manual.length) out.push(`<section class="g2-sub cl-manual" data-key="cl-manual"><h3>${ctx.icon('note')}${ctx.th('cl.manual')}</h3><p class="hint">${ctx.th('cl.f.manualHint')}</p><ul class="cl-manlist">${manual.map((m) => `<li>${ctx.term(m.en, m.fr)} <small class="muted">${ctx.th('espace.feat.level', { n: m.level })}</small></li>`).join('')}</ul></section>`);
  return `<section class="card esp-card esp-feats" data-key="feats" aria-labelledby="ft-h"><div class="card-h"><h2 id="ft-h">${ctx.icon('book')}${ctx.th('espace.feat.title')}</h2></div>${q.loading ? skel(2) : ''}${out.join('')}<p class="xsmall muted esp-srd" lang="en">${ctx.esc(RULESETS[info.ruleset]?.attribution || '')}</p></section>`;
}

/** 4.0 (atelier-import) : aptitudes d'une sous-classe maison jusqu'au niveau de classe : texte lu dans le contenu maison de la
    campagne (référence fusionnée), sinon les noms de l'instantané de la fiche ; sorts de sa table introuvables (à créer par le MJ). */
function maisonFeats(ctx, c, e) {
  const snap = c.sheet?.maison?.sousclasses?.[e.subclass] || null;
  const q = ctx.path ? ctx.use(ctx.path(`/reference/sousclasse/${encodeURIComponent(e.subclass)}`)) : null;
  const item = q?.data?.item;
  const feats = item ? sousListe(ctx.lang, item, 'f').filter((f) => Number(f.lv) <= e.level).map((f) => ({ n: f.n, fr: f.fr, lv: Number(f.lv) || 1, d: texte(ctx.lang, f, 'd') || '', hb: true })) // 4.2 : traduction (vf/ven)
    : (snap?.f || []).filter(([lv]) => lv <= e.level).map(([lv, n, fr]) => ({ n, fr, lv, d: '', hb: true }));
  const missing = (snap?.missing || []).filter(([lv]) => lv <= e.level).map(([, n]) => n);
  return { feats, missing };
}

function featuresCard(ctx, c, d) {
  if (d.classic) return classicFeaturesCard(ctx, c, d);
  const q = ctx.use(SRD_KEY, { loader: loadSrd, ttl: 24 * 3600 * 1000 });
  let body;
  if (q.loading) body = skel(3);
  else if (q.error || !q.data) body = `<p class="muted small">${ctx.th('espace.feat.unavailable')}</p>`;
  else {
    const out = [];
    for (const e of d.classes) {
      const cl = (q.data.classes || []).find((x) => x.id === e.id);
      if (!cl) continue;
      const subEn = getClass(e.id)?.subclasses?.[e.subclass]?.en || '';
      // 4.0 (atelier-import) : sous-classe maison de la campagne : ses aptitudes jusqu'au niveau, avec leur texte (contenu maison)
      const hb = e.homebrew ? maisonFeats(ctx, c, e) : null;
      // classe et sous-classe mêlées, par niveau (les aptitudes du Voleur de niveau 3 avant celles de niveau 5)
      const feats = [...sousListe(ctx.lang, cl, 'f').filter((f) => f.lv <= e.level && (!f.sub || (subEn && f.sub === subEn)) && !/Subclass$/.test(f.n) && f.n !== 'Ability Score Improvement'), ...(hb?.feats || [])]
        .map((f, i) => [f, i]).sort((a, b) => (a[0].lv - b[0].lv) || (a[1] - b[1])).map(([f]) => f);
      out.push(`<h3 class="esp-feat-h">${ctx.esc(ctx.termText(e.en, e.fr))} ${e.level}${e.subclass ? ` · ${ctx.esc(subEn ? ctx.termText(subEn, e.subclassFr) : e.homebrew ? ctx.termText(e.subclassEn, e.subclassFr) : prettySlug(e.subclass))}` : ''}${hb ? ` <span class="pill line ai-hb-pill">${ctx.th('ai.sheet.hb')}</span>` : ''}</h3>`);
      out.push(feats.map((f) => (f.hb ? `<details class="esp-feat" data-key="ft-hb-${ctx.esc(f.n)}-${f.lv}"><summary>${ctx.esc(ctx.termText(f.n, f.fr || f.n))} <small class="muted">${ctx.th('espace.feat.level', { n: f.lv })}</small></summary>${f.d ? `<div class="prose">${ctx.md(f.d)}</div>` : `<p class="muted small">${ctx.th('ai.sheet.noText')}</p>`}</details>`
        : `<details class="esp-feat" data-key="ft-${ctx.esc(f.id || f.n)}"><summary${peekKnown(ctx, 'aptitude', f.id)}>${ctx.term(f.n, f.fr)} <small class="muted">${ctx.th('espace.feat.level', { n: f.lv })}</small></summary><div class="prose" lang="${langue(ctx.lang, f, 'd')}">${ctx.md(texte(ctx.lang, f, 'd') || '')}</div></details>`)).join(''));
      if (hb?.missing.length) out.push(`<p class="hint ai-missing" data-key="hb-miss-${ctx.esc(e.id)}">${ctx.th('ai.sheet.missing', { list: hb.missing.join(', ') })}</p>`);
    }
    const sp = (q.data.species || []).find((x) => x.id === d.species?.id);
    if (sp) {
      out.push(`<h3 class="esp-feat-h">${ctx.esc(ctx.termText(d.species.en, d.species.fr))}</h3>`);
      // J-24 : « Darkvision (Vision dans le noir) · 36 m » (distance à part, dans l'unité du compte), pas de parenthèses imbriquées
      const trName = (f) => { const x = splitDistName(f.n, f.fr); return `${ctx.term(x.en, x.fr)}${x.ft ? ` <small class="muted">· ${ctx.esc(ctx.dist(x.ft))}</small>` : ''}`; };
      const spRef = knownRef(ctx, 'espece', sp.id, [sp.n]);
      out.push(sousListe(ctx.lang, sp, 'tr').map((f, i) => `<details class="esp-feat" data-key="sp-${i}"><summary${peekLocal({ kind: `${ctx.t('peek.trait')} · ${ctx.termText(sp.n, d.species.fr)}`, name: ctx.termText(f.n, f.fr), text: texte(ctx.lang, f, 'd') || '', textEn: langue(ctx.lang, f, 'd') === 'en', ref: spRef ? `${spRef.kind}:${spRef.id}` : '' })}>${trName(f)}</summary><div class="prose" lang="${langue(ctx.lang, f, 'd')}">${ctx.md(texte(ctx.lang, f, 'd') || '')}</div></details>`).join(''));
    }
    out.push(maisonOrigine(ctx, c, d));
    body = out.join('') || `<p class="muted small">${ctx.th('espace.feat.none')}</p>`;
  }
  return `<section class="card esp-card esp-feats" data-key="feats" aria-labelledby="ft-h"><div class="card-h"><h2 id="ft-h">${ctx.icon('book')}${ctx.th('espace.feat.title')}</h2></div>${body}<p class="xsmall muted esp-srd">${ctx.th('espace.srd')}</p></section>`;
}

/** 4.0 (finitions-b) : espèce et dons maison de la campagne pris à la création ou à la montée de niveau : leur texte (fiche
    maison publiée, lue par la référence fusionnée), à appliquer à la main ; le nom noté sur la fiche sert de repli. */
function maisonOrigine(ctx, c, d) {
  if (!ctx.path) return '';
  const out = [];
  const item = (kind, id) => ctx.use(ctx.path(`/reference/${kind}/${encodeURIComponent(id)}`))?.data?.item || null;
  // 4.2 (contenu-bilingue) : textes de la traduction de la fiche maison dans la langue du lecteur (vf/ven)
  const pairs = (x) => sousListe(ctx.lang, x || {}, 'tr').map((p) => (Array.isArray(p) ? { n: p[0], d: p[1] } : p ? { ...p, d: texte(ctx.lang, p, 'd') } : {}));
  const block = (key, name, x) => `<details class="esp-feat" data-key="${key}"><summary>${ctx.esc(name)} <span class="pill line ai-hb-pill">${ctx.th('ai.sheet.hb')}</span></summary>${x?.d || x?.tr?.length || x?.pre
    ? `<div class="prose">${x.pre ? `<p><b>${ctx.th('fb.lvl.hbPre')}</b> ${ctx.esc(x.pre)}</p>` : ''}${ctx.md(texte(ctx.lang, x, 'd') || '')}${pairs(x).map((p) => `<p><b>${ctx.esc(ctx.termText(p.n || '', p.fr || p.n || ''))}.</b> ${ctx.esc(p.d || '')}</p>`).join('')}</div>`
    : `<p class="muted small">${ctx.th('ai.sheet.noText')}</p>`}<p class="hint">${ctx.th('fb.sheet.hbManual')}</p></details>`;
  if (d.species?.hb) {
    out.push(`<h3 class="esp-feat-h">${ctx.esc(ctx.termText(d.species.en, d.species.fr))}</h3>`);
    out.push(block('sp-hb', ctx.termText(d.species.en, d.species.fr), item('espece', d.species.id)));
  }
  const feats = (c.sheet?.feats || []).filter((id) => String(id).startsWith('hb-'));
  if (feats.length) {
    out.push(`<h3 class="esp-feat-h">${ctx.th('fb.sheet.hbFeats')}</h3>`);
    for (const id of feats) {
      const hb = (c.sheet.build?.feats?.[id] || []).find((x) => x?.hb)?.hb;
      const x = item('don', id);
      out.push(block(`ft-hbd-${ctx.esc(id)}`, x ? ctx.termText(x.n, x.fr || x.n) : hb ? ctx.termText(hb.n, hb.fr || hb.n) : prettySlug(id), x));
    }
  }
  return out.join('');
}

/** Terme connu (alignement, historique, langue, propriété ou botte d'arme, type de dégâts) au format de la langue :
    « Criminal (Criminel) » en français bilingue, « Criminal » en anglais ; texte libre inchangé. */
const known = (ctx, v) => { const k = v ? knownTerm(v) : null; return k ? ctx.termText(k.en, k.fr) : String(v || ''); };
/** J-09 : options Grapple et Shove de la frappe à mains nues (SRD p. 190 ; Dex permise par Martial Arts, p. 50). */
const grappleText = (ctx, g) => `${ctx.termText('Grapple', 'Empoigner')} / ${ctx.termText('Shove', 'Pousser')} : ${ctx.t('q1.dc', { dc: g.dc })}`;
/** Portée d'une arme (« 80/320 », en pieds) selon la préférence d'unités (J-08). */
const rangeText = (ctx, r) => (r ? ctx.distText(r) : '');
const knownList = (ctx, v) => String(v || '').split(/\s*,\s*/).filter(Boolean).map((x) => known(ctx, x)).join(', ');

function detailsCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const s = c.sheet;
  // dons : nom anglais du SRD et VF 2024 (données de classes, déjà en cache pour la carte des aptitudes)
  const srd = ctx.use(SRD_KEY, { loader: loadSrd, ttl: 24 * 3600 * 1000 }).data;
  // dons et historique reliés à leur règle (aperçu au survol, au focus ou à l'appui long)
  const featName = (id) => {
    // 2.10 (T4) : don d'une version de 2014 (« a5e-athletic ») : son nom, noté à la montée de niveau
    const cf = (s.build?.classicFeats || []).find((x) => `${s.ruleset}-${x.id}` === id);
    if (cf) return ctx.esc(ctx.termText(cf.en, cf.fr));
    // 4.0 (finitions-b) : don maison de la campagne (nom noté par le moteur dans build.feats)
    const hb = String(id).startsWith('hb-') ? (s.build?.feats?.[id] || []).find((x) => x?.hb)?.hb : null;
    if (hb) return `${ctx.esc(ctx.termText(hb.n, hb.fr || hb.n))} <span class="pill line ai-hb-pill">${ctx.th('ai.sheet.hb')}</span>`;
    const f = (srd?.feats || []).find((x) => x.id === id || x.n?.toLowerCase() === String(id).toLowerCase());
    const label = ctx.esc(f ? ctx.termText(f.n, f.fr) : prettySlug(id));
    const r = knownRef(ctx, 'don', f?.id || id, [f?.n || String(id)]);
    return r ? srdRef(ctx, r.kind, r.id, label) : label;
  };
  const line = (label, v) => (v ? `<div><dt>${label}</dt><dd>${ctx.esc(v)}</dd></div>` : '');
  const lineH = (label, html) => (html ? `<div><dt>${label}</dt><dd>${html}</dd></div>` : '');
  const bg = s.background ? ruleOf(ctx, [s.background, knownTerm(s.background)?.en || ''], ['historique']) : null;
  const tools = (d.tools || []).map((x) => `${ctx.lang === 'en' ? x.en : x.fr} ${sign(x.bonus)}`).join(', ');
  return `<section class="card esp-card" data-key="details" aria-labelledby="dt-h"><div class="card-h"><h2 id="dt-h">${ctx.icon('scroll')}${ctx.th('espace.details')}</h2>
    ${own ? `<span class="row nowrap"><button type="button" class="iconbtn sm" data-a="f-edit" data-s="identity" aria-label="${ctx.th('espace.edit.identity')}">${ctx.icon('edit')}</button><button type="button" class="iconbtn sm" data-a="f-edit" data-s="profs" aria-label="${ctx.th('espace.edit.profs')}">${ctx.icon('globe')}</button><button type="button" class="iconbtn sm" data-a="f-edit" data-s="notes" aria-label="${ctx.th('espace.edit.notes')}">${ctx.icon('note')}</button></span>` : ''}</div>
    <dl class="esp-dl">${lineH(ctx.th('espace.background'), s.background ? (bg ? srdRef(ctx, bg.kind, bg.id, ctx.esc(known(ctx, s.background))) : ctx.esc(known(ctx, s.background))) : '')}${line(ctx.th('espace.alignment'), known(ctx, s.alignment))}${line(ctx.th('espace.languages'), (s.languages || []).map((x) => known(ctx, x)).join(', '))}${line(ctx.th('espace.tools'), tools)}${lineH(ctx.th('espace.feats'), (s.feats || []).map(featName).join(', '))}${line(ctx.th('espace.player'), s.player)}</dl>
    ${s.notes ? `<div class="prose esp-sheetnotes">${ctx.md(s.notes)}</div>` : ''}</section>`;
}

function restsCard(ctx, c, d) {
  const { icon, th } = ctx;
  if (ctx.campaign?.archivedAt) return `<p class="muted small" data-key="rests">${icon('lock')} ${th('cv.archived.sub')}</p>`; // lecture seule (2.10)
  const light = trackingMode(c.sheet) === 'light';
  return `<div class="row esp-rests" data-key="rests">
    <button type="button" class="btn" data-a="f-short">${icon('campfire')}<span>${ctx.esc(ctx.termText('Short Rest', 'Repos court'))}</span></button>
    <button type="button" class="btn" data-a="f-long">${icon('bed')}<span>${ctx.esc(ctx.termText('Long Rest', 'Repos long'))}</span></button>
    ${d.level < 20 ? `<button type="button" class="btn" data-a="f-lvl">${icon('levelup')}<span>${th('espace.lvl.short')}</span></button>` : ''}
    ${light ? '' : `<button type="button" class="btn ghost" data-a="f-edit" data-s="combat">${icon('shield')}<span>${th('espace.edit.combat')}</span></button>`}</div>`;
}

// ------------------------------------------------------------ 2.0 (chantier G1) : équipement, aptitudes, bonus, phrases
const ACT_KEYS = { bonus: ['Bonus Action', 'Action bonus'], reaction: ['Reaction', 'Réaction'], action: ['Action', 'Action'], magic: ['Magic action', 'Action Magie'] };
/** Équipement porté : armure, bouclier, armes et objets équipés du sac (une armure 1.x reste réglée dans « Combat »),
    et ce que le moteur signale (formation aux armures, maîtrise des armes, Force requise). */
function equipmentCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const inv = (c.sheet.inventory || []).filter((x) => x.equipped && x.qty > 0);
  const nm = (x) => (ctx.lang === 'en' ? x.nameEn || x.name : x.name || x.nameEn);
  const off = (x) => (own ? `<button type="button" class="btn ghost sm" data-a="g1-item-equip" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(x.id)}" aria-label="${ctx.th('g1.item.unequipLong', { name: nm(x) })}">${ctx.icon('x')}<span>${ctx.th('g1.item.unequip')}</span></button>` : '');
  const open = (x, sub) => `<button type="button" class="g1-eq-n" data-a="g1-item-open" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(x.id)}"><b>${ctx.esc(nm(x))}</b>${sub ? `<small class="muted">${ctx.esc(sub)}</small>` : ''}</button>`;
  const rows = [];
  const w = d.armor?.worn, sh = d.armor?.shield;
  const armorItem = w?.itemId ? inv.find((x) => x.id === w.itemId) : null;
  const rar = (x) => (x?.rarity ? ` data-rarity="${ctx.esc(x.rarity)}"` : ''); // 3.1 (VP9) : couleur de rareté
  if (armorItem) rows.push(`<li data-key="eq-armor"${rar(armorItem)}><span class="g1-eq-k">${ctx.th('g1.eq.armor')}</span>${open(armorItem, armorLine(armorItem.armor))}${off(armorItem)}</li>`);
  // J-15 : armure de l'ancienne fiche : « Relier au sac » (un geste) en fait un objet du sac équipé ; la CA ne change pas
  else if (w) rows.push(`<li data-key="eq-armor"><span class="g1-eq-k">${ctx.th('g1.eq.armor')}</span><span class="g1-eq-n"><b>${ctx.esc(ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn)}</b><small class="muted">${ctx.th('g1.eq.legacy')}</small></span>${own ? `<button type="button" class="btn primary sm" data-a="q1-armor-link" data-char="${ctx.esc(c.id)}" aria-label="${ctx.th('q1.armor.linkLong')}">${ctx.icon('bag')}<span>${ctx.th('q1.armor.link')}</span></button>` : ''}</li>`);
  else rows.push(`<li data-key="eq-armor"><span class="g1-eq-k">${ctx.th('g1.eq.armor')}</span><span class="g1-eq-n muted">${ctx.th('g1.eq.noArmor')}</span></li>`);
  const shieldItem = sh?.itemId ? inv.find((x) => x.id === sh.itemId) : null;
  if (shieldItem) rows.push(`<li data-key="eq-shield"${rar(shieldItem)}><span class="g1-eq-k">${ctx.th('g1.eq.shield')}</span>${open(shieldItem, armorLine(shieldItem.armor))}${off(shieldItem)}</li>`);
  else if (sh) rows.push(`<li data-key="eq-shield"><span class="g1-eq-k">${ctx.th('g1.eq.shield')}</span><span class="g1-eq-n"><b>${ctx.esc(ctx.termText('Shield', 'Bouclier'))}</b><small class="muted">${ctx.th('g1.eq.legacy')}</small></span>${own && !(w && !armorItem) ? `<button type="button" class="btn primary sm" data-a="q1-armor-link" data-char="${ctx.esc(c.id)}" aria-label="${ctx.th('q1.armor.linkLong')}">${ctx.icon('bag')}<span>${ctx.th('q1.armor.link')}</span></button>` : ''}</li>`);
  for (const x of inv.filter((y) => y.weapon)) rows.push(`<li data-key="eq-${ctx.esc(x.id)}"${rar(x)}><span class="g1-eq-k">${ctx.th('g1.eq.weapon')}</span>${open(x, weaponLine(x.weapon))}${off(x)}</li>`);
  for (const x of inv.filter((y) => !y.weapon && !y.armor)) rows.push(`<li data-key="eq-${ctx.esc(x.id)}"${rar(x)}><span class="g1-eq-k">${ctx.th('g1.eq.other')}</span>${open(x, (c.sheet.attuned || []).includes(x.id) ? ctx.termText('Attuned', 'Harmonisé') : '')}${off(x)}</li>`);
  const warn = (d.warnings || []).map((x) => `<li data-key="wn-${ctx.esc(x.code)}${x.id ? '-' + ctx.esc(x.id) : ''}">${ctx.icon('g1Alert')}<span>${ctx.esc(ctx.lang === 'en' ? x.en : x.fr)}</span></li>`).join('');
  return `<section class="card esp-card g1-equip" data-key="g1-equip" aria-labelledby="eq-h"><div class="card-h"><h2 id="eq-h">${ctx.icon('shield')}${ctx.th('g1.eq.title')}</h2>${harmoGemmes(ctx, (c.sheet.attuned || []).length, d.attunementMax)}<a class="btn ghost sm" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'sac', id: c.id }))}">${ctx.icon('bag')}<span>${ctx.th('g1.eq.openBag')}</span></a></div>
    <ul class="list g1-eq">${rows.join('')}</ul>${warn ? `<ul class="g1-warn" aria-label="${ctx.th('g1.warn.title')}">${warn}</ul>` : ''}</section>`;
}

/** Aptitudes en un geste (R9) : chaque aptitude du SRD que la fiche possède, avec son type d'action, son coût, ce qu'il
    reste, et « Utiliser » (action feature). Les déclencheurs (initiative, 0 PV, coup réussi) sont rappelés ; le moteur
    les propose aussi au bon moment (propositions). */
function featuresActCard(ctx, c, d) {
  const list = d.features || [];
  if (!list.length) return '';
  const own = ownSheet(ctx, c);
  const down = d.hp.current === 0 && !d.dead;
  const rows = list.map((f) => {
    const name = ctx.termText(f.en, f.fr);
    const act = ACT_KEYS[f.action] ? `<span class="pill reg-act reg-act-${ctx.esc(f.action)}">${ctx.esc(ctx.termText(...ACT_KEYS[f.action]))}</span>` : '';
    const trig = f.trigger ? `<span class="pill line">${ctx.th('g1.trig.' + f.trigger)}</span>` : '';
    const uses = f.uses ? `<b class="num g1-uses" aria-label="${ctx.th('g1.feat.usesLong', { n: f.uses.value, max: f.uses.max })}">${f.uses.value}/${f.uses.max}</b>` : '';
    const cost = f.cost > 1 ? `<small class="muted">${ctx.th('g1.feat.cost', { n: f.cost })}</small>` : '';
    const disabled = !own || !f.available || (f.trigger === 'zero-hp' && !down);
    const noFocus = ['patient-defense', 'step-of-the-wind'].includes(f.id) && own
      ? `<button type="button" class="btn sm ghost" data-a="g1-feat" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(f.id)}" data-nofocus="1" aria-label="${ctx.th('g1.feat.noFocusLong', { name })}">${ctx.th('g1.feat.noFocus')}</button>` : '';
    const fr = ruleOf(ctx, [f.en], ['aptitude', 'don', 'action', 'glossaire']);
    return `<li data-key="fa-${ctx.esc(f.id)}" class="g1-feat"><span class="grow"><b>${fr ? srdRef(ctx, fr.kind, fr.id, ctx.term(f.en, f.fr)) : ctx.term(f.en, f.fr)}</b> <span class="g1-feat-m">${act}${trig}${cost}</span></span>
      <span class="row nowrap">${uses}${noFocus}<button type="button" class="btn sm${disabled ? '' : ' primary'}" data-a="g1-feat" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(f.id)}"${disabled ? ' disabled' : ''} aria-label="${ctx.th('g1.feat.useLong', { name })}">${ctx.icon('bolt')}<span>${ctx.th('g1.feat.use')}</span></button></span></li>`;
  }).join('');
  return `<section class="card esp-card g1-feats" data-key="g1-feats" aria-labelledby="fa-h"><div class="card-h"><h2 id="fa-h">${ctx.icon('bolt')}${ctx.th('g1.feat.title')}</h2></div>
    <p class="hint">${ctx.th('g1.feat.intro')}</p><ul class="list">${rows}</ul></section>`;
}

/** Bonus : ceux du MJ (lecture seule, signés), les miens (modifiables), ceux des objets, les anciens champs 1.x ;
    « Détail des calculs » ouvre CA, vitesse, initiative, PV max, sauvegardes et sorts expliqués. */
function bonusesCard(ctx, c, d) {
  const own = ownSheet(ctx, c);
  const s = c.sheet;
  const all = d.bonuses || [];
  const nm = (it) => (ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
  const tl = (b) => targetText(b.target);
  const line = (b) => { const sc = bonusScaleText(b, ctx.t); return `${ctx.esc(tl(b))} <b class="num">${ctx.esc(bonusValueText(b, ctx.lang))}</b>${sc ? ` <small class="muted" data-key="bscale">${ctx.esc(sc)}</small>` : ''}`; };
  const state = (b) => { const why = b.legacy ? '' : inactiveWhy(b, s); return why ? ` <span class="pill line">${ctx.th('g1.bon.inactive')} : ${ctx.esc(why)}</span>` : ''; };
  const gm = all.filter((b) => b.source === 'gm');
  const mine = all.filter((b) => b.source !== 'gm' && !b.legacy && !b.itemId);
  const items = all.filter((b) => b.source !== 'gm' && !b.legacy && b.itemId);
  const legacy = all.filter((b) => b.legacy);
  const sec = (title, list, fn) => (list.length ? `<h3 class="g1-h3">${title}</h3><ul class="list g1-bonus">${list.map(fn).join('')}</ul>` : '');
  const gmHtml = sec(ctx.th('g1.bon.gm'), gm, (b) => `<li data-key="bg-${ctx.esc(b.id)}"><span class="grow">${line(b)}${b.label ? ` · ${ctx.esc(b.label)}` : ''}${state(b)}<br><small class="muted">${ctx.esc(b.byName ? ctx.t('g1.bon.gmBy', { name: b.byName, date: b.at ? ctx.fmtDate(b.at, 'medium') : '' }) : ctx.t('g1.bon.gmAnon'))}${b.note ? ` — ${ctx.esc(b.note)}` : ''}</small></span><span class="pill line" title="${ctx.th('g1.bon.gmRead')}">${ctx.icon('lock')}<span class="sr">${ctx.th('g1.bon.gmRead')}</span></span></li>`);
  const mineHtml = sec(ctx.th('g1.bon.mine'), mine, (b) => `<li data-key="bm-${ctx.esc(b.id)}"><span class="grow">${line(b)}${b.label ? ` · ${ctx.esc(b.label)}` : ''} <span class="pill line">${ctx.th('g1.src.' + (b.source || 'other'))}</span>${state(b)}${b.note ? `<br><small class="muted">${ctx.esc(b.note)}</small>` : ''}</span>${own ? `<button type="button" class="iconbtn sm" data-a="g1-bonus-edit" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(b.id)}" aria-label="${ctx.th('g1.bon.editLong', { what: tl(b) })}">${ctx.icon('edit')}</button>` : ''}</li>`);
  const itemsHtml = sec(ctx.th('g1.bon.items'), items, (b) => { const it = (s.inventory || []).find((x) => x.id === b.itemId); return `<li data-key="bi-${ctx.esc(b.id)}"><span class="grow">${line(b)} · ${ctx.esc(b.label || (it ? nm(it) : ''))}${state(b)}</span>${own && it ? `<button type="button" class="iconbtn sm" data-a="g1-item-edit" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(it.id)}" aria-label="${ctx.th('espace.inv.editOne', { name: nm(it) })}">${ctx.icon('edit')}</button>` : ''}</li>`; });
  const legacyHtml = sec(ctx.th('g1.bon.legacy'), legacy, (b) => `<li data-key="bl-${ctx.esc(b.id)}"><span class="grow">${line(b)}</span>${own ? `<button type="button" class="btn ghost sm" data-a="g1-bonus-convert" data-char="${ctx.esc(c.id)}" data-id="${ctx.esc(b.id)}">${ctx.th('g1.bon.convert')}</button>` : ''}</li>`);
  const body = gmHtml + mineHtml + itemsHtml + legacyHtml || `<p class="muted small">${ctx.th('g1.bon.none')}</p>`;
  return `<section class="card esp-card g1-bonuses" data-key="g1-bonuses" aria-labelledby="bn-h"><div class="card-h"><h2 id="bn-h">${ctx.icon('sliders')}${ctx.th('g1.bon.title')}</h2>
    <span class="row nowrap"><button type="button" class="btn ghost sm" data-a="g1-explain" data-char="${ctx.esc(c.id)}" data-k="ac">${ctx.icon('sliders')}<span>${ctx.th('g1.bon.explain')}</span></button>${own ? `<button type="button" class="btn ghost sm" data-a="g1-bonus-add" data-char="${ctx.esc(c.id)}">${ctx.icon('plus')}<span>${ctx.th('g1.bon.addShort')}</span></button>` : ''}</span></div>${body}</section>`;
}

/** Phrases à dire (R13, shared/phrases.js) : celles de la fiche, par situation ; le lexique complet est dans les Règles. */
const SAY_CATS = ['combat', 'attack', 'bonus', 'reaction', 'magic', 'check', 'rest'];
function phrasesCard(ctx, c) {
  let mine = [];
  try { mine = usePhrases(ctx, c).mine || []; } catch (e) { mine = []; }
  if (!mine.length) return '';
  const present = SAY_CATS.filter((k) => mine.some((p) => p.cat === k));
  if (!present.length) return '';
  const cat = present.includes(ctx.ui.g1SayCat) ? ctx.ui.g1SayCat : present[0];
  const list = mine.filter((p) => p.cat === cat).slice(0, 8);
  return `<section class="card esp-card g1-say" data-key="g1-say" aria-labelledby="sy-h"><div class="card-h"><h2 id="sy-h">${ctx.icon('speak')}${ctx.th('g1.say.title')}</h2><a class="btn ghost sm" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'regles', params: { tab: 'lexique' } }))}">${ctx.th('g1.say.more')}</a></div>
    <div class="chips" role="group" aria-label="${ctx.th('reg.lex.cats')}">${present.map((k) => `<button type="button" class="chip${k === cat ? ' on' : ''}" aria-pressed="${k === cat}" data-a="g1-saycat" data-c="${k}">${ctx.th('reg.lex.cat.' + k)}</button>`).join('')}</div>
    <ul class="list reg-phrases">${list.map((p, i) => phraseLi(ctx, p, i)).join('')}</ul></section>`;
}

// ------------------------------------------------------------ rendu
function noCharacter(ctx) {
  const { th, icon } = ctx;
  return `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.fiche')}</h1><p>${th('espace.fiche.intro')}</p></div></header>${espNav(ctx, 'fiche')}
    <section class="card empty esp-empty" data-key="none"><p>${icon('paper')}</p><p><b>${th('espace.fiche.none')}</b></p><p>${th(ctx.role === 'guest' ? 'espace.moi.guest' : 'espace.fiche.noneHint')}</p>
    ${!writable(ctx) ? '' : `<div class="row" style="justify-content:center"><button type="button" class="btn primary" data-a="esp-new-char">${icon('plus')}<span>${th('espace.char.new')}</span></button><a class="btn ghost" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'carnet' }))}">${icon('feather')}<span>${th('espace.fiche.notesOnly')}</span></a></div>`}</section>`;
}

function switcher(ctx, list, c) {
  if (list.length < 2) return '';
  return `<div class="esp-switch" data-key="switch" role="group" aria-label="${ctx.th('espace.char.mine')}">${list.map((x) => `<a class="chip${x.id === c.id ? ' on' : ''}" href="${ctx.esc(ctx.href({ cid: ctx.cid, view: 'fiche', id: x.id }))}"${x.id === c.id ? ' aria-current="page"' : ''} data-key="sw-${ctx.esc(x.id)}">${x.status === 'dead' ? ctx.icon('skull') : x.status === 'retired' ? ctx.icon('moon') : ctx.icon('user')}<span>${ctx.esc(x.name)}</span></a>`).join('')}
    <button type="button" class="chip esp-dashed" data-a="esp-new-char">${ctx.icon('plus')}<span>${ctx.th('espace.char.new')}</span></button></div>`;
}

// ------------------------------------------------------------ sections de la fiche complète (2.2 : ordre et repli)
/** 2.8 (J7) : la chronique en bref (compteurs, dernières lignes) et le lien vers l'écran « Chronique ». */
function chronicleSection(ctx, c) {
  if (!moduleOn('chronique')) return '';
  const { th, esc, icon } = ctx;
  const q = ctx.use(chronicleKey(ctx, c.id));
  if (q.error) return '';
  let body;
  if (q.loading && !q.data) body = '<span class="skel" style="width:70%"></span>';
  else {
    const last = lastLines(q.data?.items, 3);
    body = `${countsHtml(ctx, q.data?.counts)}${last.length ? `<h3 class="chr-sec-h">${th('chr.sec.last')}</h3><ul class="list chr-last">${last.map((f) => { const tx = lineText(ctx, f); return `<li data-key="cl-${esc(f.key)}"><span class="chr-dot" aria-hidden="true">${icon(KIND_ICON[f.kind] || 'feather')}</span><span class="grow"><span class="t">${esc(tx.title)}</span><span class="s">${esc(whenText(ctx, f))}</span></span></li>`; }).join('')}</ul>` : `<p class="muted small">${th('chr.sec.empty')}</p>`}`;
  }
  return `<section class="card esp-card chr-sec" data-key="chron" aria-labelledby="chr-h"><div class="card-h"><h2 id="chr-h">${icon('hourglass')}${th('chr.title')}</h2><a class="btn ghost sm" href="${esc(chronicleHref(ctx, c.id))}">${icon('right')}<span>${th('chr.sec.open')}</span></a></div>${body}</section>`;
}
const restSection = (ctx, c, d) => `<section class="card esp-card" data-key="rest" aria-labelledby="rt-h"><div class="card-h"><h2 id="rt-h">${ctx.icon('campfire')}${ctx.th('espace.rest.title')}</h2></div>${restsCard(ctx, c, d)}</section>`;
/** Sections sous les PV, dans l'ordre d'origine : [id, icône, titre(ctx), rendu]. */
export const FICHE_SECTIONS = [
  ['atks', 'sword', (ctx) => ctx.t('espace.atk.title'), attacksCard],
  ['equip', 'shield', (ctx) => ctx.t('g1.eq.title'), equipmentCard],
  ['magic', 'wand', (ctx) => ctx.t('espace.magic.title'), magicCard],
  ['actfeats', 'bolt', (ctx) => ctx.t('g1.feat.title'), featuresActCard],
  ['res', 'flame', (ctx) => ctx.t('espace.res.title'), resourcesCard],
  ['creatures', 'crPaw', (ctx) => ctx.t('cr.title'), (ctx, c) => creaturesSection(ctx, c)],
  ['rest', 'campfire', (ctx) => ctx.t('espace.rest.title'), restSection],
  ['xp', 'star', (ctx) => ctx.t('g2.xp.title'), xpCardHtml],
  ['abil', 'user', (ctx) => ctx.t('espace.abilities'), abilitiesCard],
  ['skills', 'star', (ctx) => ctx.termText('Skills', 'Compétences'), skillsCard],
  ['bonuses', 'sliders', (ctx) => ctx.t('g1.bon.title'), bonusesCard],
  ['say', 'speak', (ctx) => ctx.t('g1.say.title'), phrasesCard],
  ['details', 'scroll', (ctx) => ctx.t('espace.details'), detailsCard],
  ['feats', 'book', (ctx) => ctx.t('espace.feat.title'), featuresCard],
  ['chron', 'hourglass', (ctx) => ctx.t('chr.title'), chronicleSection], // 2.8 (J7)
];
const SEC_IDS = FICHE_SECTIONS.map((x) => x[0]);
const secPrefs = (ctx) => cleanFicheSections(ctx.cprefs?.ficheSections) || { order: [], collapsed: [], hidden: [] };
const secName = (ctx, id) => (FICHE_SECTIONS.find((x) => x[0] === id)?.[2] || (() => id))(ctx);
/** Sections repliées ouvertes pour un coup d'œil, le temps de la visite (la préférence ne change pas). */
const secPeek = new Set();
/**
 * Sections dans l'ordre du joueur. Une section masquée n'est pas affichée ; une section repliée n'est qu'une ligne
 * (titre et chevron) qui s'ouvre d'une touche. open : section forcée ouverte (lien direct vers la magie).
 */
function sectionParts(ctx, c, d, { open } = {}) {
  const pref = secPrefs(ctx);
  const byId = new Map(FICHE_SECTIONS.map((x) => [x[0], x]));
  const one = (id) => {
    if (pref.hidden.includes(id) && id !== open) return '';
    const [, ic, title, fn] = byId.get(id);
    const out = fn(ctx, c, d);
    if (!out) return '';
    if (!pref.collapsed.includes(id) || id === open) return out;
    const name = title(ctx);
    if (!secPeek.has(id)) {
      return `<section class="card esp-card fd-folded" data-key="fold-${id}" aria-labelledby="fdh-${id}"><h2 id="fdh-${id}"><button type="button" class="fd-fold" data-a="fd-sec-peek" data-sec="${id}" aria-expanded="false">${ctx.icon(ic)}<span>${ctx.esc(name)}</span><span class="sr"> · ${ctx.th('fd.secs.folded')}</span>${ctx.icon('chevd', 'fd-fold-chev')}</button></h2></section>`;
    }
    return out.replace('</h2>', `</h2><button type="button" class="iconbtn sm fd-fold-x" data-a="fd-sec-peek" data-sec="${id}" aria-expanded="true" aria-label="${ctx.th('fd.secs.fold', { name })}" title="${ctx.th('fd.secs.foldShort')}">${ctx.icon('chevu')}</button>`);
  };
  const parts = orderSections(SEC_IDS, pref.order).map((id) => ({ id, html: one(id) })).filter((x) => x.html);
  const nHidden = pref.hidden.filter((id) => SEC_IDS.includes(id) && id !== open).length;
  const note = nHidden ? `<section class="card esp-card fd-secs-note" data-key="fd-hidden"><p>${ctx.icon('eyeoff')}<span>${ctx.th('fd.secs.hiddenNote', { n: nHidden })}</span></p><button type="button" class="btn ghost sm" data-a="fd-secs-open">${ctx.icon('layout')}<span>${ctx.th('fd.secs.menu')}</span></button></section>` : '';
  return { parts, note };
}
function sectionsHtml(ctx, c, d, o = {}) {
  const { parts, note } = sectionParts(ctx, c, d, o);
  return parts.map((x) => x.html).join('') + note;
}
/**
 * 3.0 (UX3, UX4) : fiche complète en colonnes à partir de la tablette (core/mise-en-page.js). PC (4.0 premium,
 * premium-finitions, prototype 02-fiche-atlas-jour) : les vitaux en rangée (tuile des PV, tuiles CA, initiative,
 * vitesse…, états), la bande des six caractéristiques sur toute la largeur, puis deux colonnes (compétences et détail |
 * attaques, ressources, sorts, équipement) ; tablette : combat puis sorts et sac, identité. Mêmes sections, mêmes
 * attributs, dans l'ordre du joueur à l'intérieur de chaque colonne. null au téléphone.
 */
function columnsHtml(ctx, c, d, { lead, top, open, vitaux, apres }) {
  const { parts, note } = sectionParts(ctx, c, d, { open });
  const t = tier();
  const cols = ficheColumns(t, parts.map((x) => x.id), { custom: secPrefs(ctx).order.length > 0 });
  if (!cols) return null;
  const byId = new Map(parts.map((x) => [x.id, x.html]));
  if (t === 'pc') {
    const [bande, ...deux] = cols;
    const html = deux.map((col) => `<div class="fd-col fd-col-${col.id}" data-key="col-${col.id}">${col.ids.map((id) => byId.get(id)).join('')}${col.id === 'combat' ? note : ''}</div>`).join('');
    return `<div class="esp-grid fd-cols fd-pc" data-mode="full" data-cols="2" data-key="grid-pc">${top}${vitaux}${apres}${bande.ids.length ? `<div class="fd-bande" data-key="bande">${bande.ids.map((id) => byId.get(id)).join('')}</div>` : ''}${html}</div>`;
  }
  const html = cols.map((col) => `<div class="fd-col fd-col-${col.id}" data-key="col-${col.id}">${col.id === 'combat' ? lead : ''}${col.ids.map((id) => byId.get(id)).join('')}${col.id === 'combat' ? note : ''}</div>`).join('');
  return `<div class="esp-grid fd-cols" data-mode="full" data-cols="${cols.length}" data-key="grid-cols-${cols.length}">${top}${html}</div>`;
}
/** Feuille « Réorganiser la fiche » : monter, descendre, replier, masquer chaque section ; rétablir l'ordre d'origine. */
function sectionsSheetBody(ctx) {
  const { th, esc, icon } = ctx;
  const pref = secPrefs(ctx);
  const ids = orderSections(SEC_IDS, pref.order);
  const byId = new Map(FICHE_SECTIONS.map((x) => [x[0], x]));
  const changed = pref.order.length || pref.collapsed.length || pref.hidden.length;
  return `<p class="muted small">${th('fd.secs.intro')}</p><ul class="list fd-secs">${ids.map((id, i) => {
    const [, ic, title] = byId.get(id);
    const name = title(ctx);
    const hidden = pref.hidden.includes(id);
    return `<li data-key="fs-${id}"${hidden ? ' class="off"' : ''}><span class="grow fd-secs-name">${icon(ic)}<b>${esc(name)}</b></span>
      <span class="row nowrap fd-secs-ctl"><label class="check"><input type="checkbox" data-a="fd-sec-show" data-sec="${id}"${hidden ? '' : ' checked'}><span>${th('fd.secs.shown')}<span class="sr"> ${esc(name)}</span></span></label>
      <label class="check"><input type="checkbox" data-a="fd-sec-col" data-sec="${id}"${pref.collapsed.includes(id) ? ' checked' : ''}${hidden ? ' disabled' : ''}><span>${th('fd.secs.foldedShort')}<span class="sr"> ${esc(name)}</span></span></label>
      <button type="button" class="iconbtn sm" data-a="fd-sec-move" data-sec="${id}" data-d="-1" aria-label="${th('dash.moveUp', { title: name })}"${i === 0 ? ' disabled' : ''}>${icon('up')}</button>
      <button type="button" class="iconbtn sm" data-a="fd-sec-move" data-sec="${id}" data-d="1" aria-label="${th('dash.moveDown', { title: name })}"${i === ids.length - 1 ? ' disabled' : ''}>${icon('down')}</button></span></li>`;
  }).join('')}</ul><div class="row"><button type="button" class="btn ghost sm" data-a="fd-secs-reset"${changed ? '' : ' disabled'}>${icon('refresh')}<span>${th('fd.secs.reset')}</span></button></div>`;
}
function saveSections(ctx, next, label) {
  const prev = ctx.cprefs?.ficheSections ?? null;
  ctx.setCampaignPrefs({ ficheSections: next });
  if (label) ctx.pushUndo(label, () => ctx.setCampaignPrefs({ ficheSections: prev }));
}

function render(ctx) {
  const { th, esc, icon } = ctx;
  const { q, list } = myChars(ctx);
  if (q.loading) return `<div class="card">${skel(4)}</div>`;
  if (q.error) return errorBox(ctx, q.error, charsKey(ctx));
  const c = shownChar(ctx);
  if (!c) return noCharacter(ctx);
  if (!c.sheet) return `${noCharacter(ctx)}`;
  const d = derive(c.sheet);
  const mode = ctx.ui[`mode:${c.id}`] || trackingMode(c.sheet);
  const own = ownSheet(ctx, c);
  const paper = c.sheet.paperPhoto;
  // lien « emplacements » du bandeau (?at=magie) : la carte de la magie à l'écran
  const at = ctx.route?.params?.get('at');
  // ?at=mort (puce « Mort » du bandeau, J-31) : les issues d'un personnage mort à l'écran
  if (at && ctx.ui._at !== at + c.id) { ctx.ui._at = at + c.id; setTimeout(() => document.getElementById(at === 'mort' ? 'q1-dead' : 'fd-magie')?.scrollIntoView({ block: 'center' }), 60); }
  // en-tête compact : portrait, nom, classe et espèce ; les contrôles secondaires sont dans le menu « ⋯ »
  const head = `<header class="view-h esp-fiche-h fd-fiche-h" data-key="head">
      <div class="perso-h" data-vt="c-${esc(c.id)}">${enteteHtml(ctx, c, d)}
        <div><h1>${esc(c.name)}</h1><p class="fd-classline">${classEmbleme(c)}${esc([classLine(d), d.species ? ctx.termText(d.species.en, d.species.fr) : ''].filter(Boolean).join(' · ') || th('espace.mode.light'))}</p>${statusPill(ctx, c)}${pregenPill(ctx, c)}${c.status === 'dead' && c.sheet.epitaph ? `<p class="esp-epitaph">« ${esc(c.sheet.epitaph)} »</p>` : ''}</div></div>
      <button type="button" class="iconbtn bordered" data-a="f-menu" aria-haspopup="dialog" aria-label="${th('fd.fiche.menu')}" title="${th('fd.fiche.menu')}">${icon('more')}</button></header>`;
  const roll = ctx.ui.lastRoll && ctx.ui.lastRoll.cid === c.id ? rollHtml(ctx, ctx.ui.lastRoll, { key: 'lastroll' }) : '';
  const vitals = `<section class="card esp-card esp-vitals" data-key="vitals" aria-labelledby="vt-h"><div class="card-h"><h2 id="vt-h">${icon('heart')}${th('espace.vitals')}</h2><button type="button" class="pill g1-acpill" data-a="g1-explain" data-k="ac">${th('w.perso.ac')} ${d.ac}<span class="sr"> — ${th('g1.ex.tap', { what: explainLabel('ac'), value: d.ac })}</span></button></div>
      ${hpBlock(ctx, c, d, { apresJauge: mode === 'full' ? statsRow(ctx, d) : '' })}${toggles(ctx, c, d)}${conditionsRow(ctx, c, d)}</section>${offersHtml(ctx, c, { key: 'g1-offers' })}${wildFormHtml(ctx, c)}`;
  const cmd = own ? `<div class="fd-cmd" data-key="fd-cmd">${commandBar(ctx, { id: 'fiche', hint: false })}</div>` : '';
  // avantage / désavantage pour le prochain d20 de la fiche (ex. le nain contre Empoisonné), remis à « normal » après le jet
  const rm = ['normal', 'adv', 'dis'].includes(ctx.ui.rollMode) ? ctx.ui.rollMode : 'normal';
  const rollMode = own ? `<div class="row esp-rollmode fd-rollmode" data-key="rollmode"><span class="seg sm" role="radiogroup" aria-label="${th('espace.roll.nextMode')}">${['normal', 'adv', 'dis'].map((m) => `<label><input type="radio" name="f-rollmode" value="${m}" data-a="f-rollmode"${m === rm ? ' checked' : ''}><span>${th('soiree.dice.' + m)}</span></label>`).join('')}</span><small class="muted">${th('espace.roll.nextModeHint')}</small></div>` : '';
  let main;
  if (mode === 'light') {
    const pinned = Array.isArray(c.sheet.pinnedRes) ? c.sheet.pinnedRes : null;
    const res = resourcesBlock(ctx, c, d, { only: pinned || undefined });
    main = `<div class="esp-grid" data-mode="light" data-key="grid-light">${vitals}${deathSaves(ctx, c, d)}${cmd}
      <section class="card esp-card" data-key="lres" aria-labelledby="lr-h"><div class="card-h"><h2 id="lr-h">${icon('flame')}${th('espace.res.chosen')}</h2>${own ? `<span class="row nowrap"><button type="button" class="btn ghost sm" data-a="f-res-pick">${icon('sliders')}<span>${th('espace.res.pick')}</span></button><button type="button" class="btn ghost sm" data-a="g1-stock-add" data-char="${esc(c.id)}">${icon('plus')}<span>${th('g1.stock.add')}</span></button><button type="button" class="btn ghost sm" data-a="f-res-add">${icon('plus')}<span>${th('espace.res.addShort')}</span></button></span>` : ''}</div>
        ${res || `<p class="muted small">${th('espace.res.lightNone')}</p>`}${slotsBlock(ctx, c, d)}</section>
      <section class="card esp-card" data-key="lrest">${restsCard(ctx, c, d)}<p class="hint">${th('espace.mode.lightHint')}</p></section></div>`;
  } else {
    // l'essentiel d'abord : PV et états (bandeau + carte) ; puis les sections dans l'ordre du joueur (2.2), par défaut
    // attaques, magie, ressources, repos, puis jets et détails
    const open = at === 'magie' ? 'magic' : null;
    // PC : la tuile des PV et, à côté, les tuiles (CA, initiative, vitesse, maîtrise, perception passive, dés de vie) et
    // les états ; mêmes boutons et data-a que le bloc des vitaux de la tablette et du téléphone
    const vitaux = `<section class="card esp-card esp-vitals fd-vitaux" data-key="vitals" aria-labelledby="vt-h"><div class="fd-pv"><div class="card-h"><h2 id="vt-h">${icon('heart')}${th('espace.vitals')}</h2><button type="button" class="pill g1-acpill" data-a="g1-explain" data-k="ac">${th('w.perso.ac')} ${d.ac}<span class="sr"> — ${th('g1.ex.tap', { what: explainLabel('ac'), value: d.ac })}</span></button></div>
      ${hpBlock(ctx, c, d)}</div><div class="fd-tuiles">${statsRow(ctx, d)}${toggles(ctx, c, d)}${conditionsRow(ctx, c, d)}${rollMode}</div></section>${offersHtml(ctx, c, { key: 'g1-offers' })}${wildFormHtml(ctx, c)}`;
    // 4.2 (bilan-fiche) : « À vérifier » sous les PV (propriétaire, fiche complète)
    const check = aVerifierHtml(ctx, c, own);
    main = columnsHtml(ctx, c, d, { lead: `${vitals}${deathSaves(ctx, c, d)}${check}${rollMode}`, top: cmd, open, vitaux, apres: `${deathSaves(ctx, c, d)}${check}` })
      || `<div class="esp-grid" data-mode="full" data-key="grid-full">${vitals}${deathSaves(ctx, c, d)}${check}${cmd}${rollMode}
      ${sectionsHtml(ctx, c, d, { open })}</div>`;
  }
  const fab = paper ? `<button type="button" class="esp-fab" data-a="f-paper-view" aria-label="${th('espace.paper.open')}" title="${th('espace.paper.open')}" data-key="fab">${icon('paper')}</button>` : '';
  return `${head}${espNav(ctx, 'fiche')}${switcher(ctx, list, c)}<div data-key="rollzone" class="esp-rollzone">${roll}</div>${main}${fab}`;
}

/** Menu « ⋯ » de la fiche : suivi léger ou complet, photo de la fiche papier, portrait, historique, réglages,
    personnage actif, nouveau personnage. Chaque entrée garde l'action (data-a) qu'elle avait dans l'en-tête 1.x. */
function ficheMenu(ctx, c) {
  const { th, icon, esc } = ctx;
  const own = ownSheet(ctx, c);
  const mode = ctx.ui[`mode:${c.id}`] || trackingMode(c.sheet);
  const isActive = ctx.character?.id === c.id;
  const paper = c.sheet?.paperPhoto;
  const item = (a, ic, label, extra = '') => `<div class="menu-row"><button type="button" class="btn block ghost menu-i" data-a="${a}"${extra}>${icon(ic)}<span>${label}</span></button></div>`;
  const modes = own ? `<fieldset class="field fd-modes"><legend>${th('fd.fiche.mode')}</legend><span class="seg full" role="radiogroup" aria-label="${th('espace.mode.label')}">${['light', 'full'].map((m) => `<label><input type="radio" name="fmode" value="${m}" data-a="f-mode"${mode === m ? ' checked' : ''}><span>${icon(m === 'light' ? 'heart' : 'shield')}${th('espace.mode.' + m)}</span></label>`).join('')}</span></fieldset>` : '';
  const body = `<div class="menu-sheet">${modes}<section class="menu-sec">
    ${own ? item('f-paper', paper ? 'paper' : 'camera', th(paper ? 'espace.paper.open' : 'espace.paper.add')) : ''}
    ${own ? item('f-portrait', 'user', th('espace.portrait.change')) : ''}
    ${item('f-history', 'clock', th('espace.hist.open'))}
    ${mode === 'full' ? item('fd-secs-open', 'layout', th('fd.secs.menu')) : ''}
    ${c.sheet ? item('pr-go', 'printer', th('pr.btn.aide'), ` data-href="${esc(printHref(ctx, 'aide', c.id))}"`) : ''}
    ${c.sheet ? item('pr-go', 'printer', th('pr.btn.fiche'), ` data-href="${esc(printHref(ctx, 'fiche', c.id))}"`) : ''}
    ${moduleOn('chronique') ? item('pr-go', 'hourglass', th('chr.title'), ` data-href="${esc(chronicleHref(ctx, c.id))}"`) : ''}
    ${own ? item('f-settings', 'gear', th('espace.char.settingsShort')) : ''}
    ${own && !isActive && c.status === 'active' ? item('esp-set-active', 'check', th('espace.char.makeActive'), ` data-id="${esc(c.id)}"`) : ''}
    ${isActive ? `<p class="menu-user"><span class="pill ok">${icon('check')}${th('espace.char.active')}</span></p>` : ''}
    ${writable(ctx) ? item('esp-new-char', 'plus', th('espace.char.new')) : ''}</section></div>`;
  const s = ctx.sheet({ title: `${icon('spQuill')} ${th('fd.fiche.menuTitle', { name: c.name })}`, body, cls: 'fd-fiche-menu' });
  // une entrée ouvre sa propre feuille : le menu se ferme d'abord (le changement de suivi le laisse ouvert)
  s.el.addEventListener('click', (e) => { const el = e.target.closest('button[data-a]'); if (el && !el.disabled) s.close(null); }, true);
  s.el.addEventListener('change', (e) => { if (e.target.name === 'fmode') setTimeout(() => s.close(null), 150); });
  return s;
}

/** « de Force », « d’Intelligence » (élision devant une voyelle). */
const deName = (fr) => (/^[aeiouyàâéèêîôûh]/i.test(String(fr || '')) ? `d’${fr}` : `de ${fr}`);

// ------------------------------------------------------------ actions
const cur = (ctx) => shownChar(ctx);
async function doRoll(ctx, expr, label, o = {}) {
  const c = cur(ctx);
  // mode choisi au-dessus de la zone de jet : seulement pour un d20, une seule fois
  const m = /^\s*1d20\b/i.test(expr) ? ctx.ui.rollMode : null;
  if (m === 'adv') o = { ...o, adv: true }; else if (m === 'dis') o = { ...o, dis: true };
  if (m && m !== 'normal') ctx.ui.rollMode = 'normal';
  const r = await rollDice(ctx, expr, label, { characterId: c?.id, ...o });
  if (!r) return null; // jet annulé (dés physiques : « J'ai lancé » refermé)
  ctx.set({ lastRoll: { ...r, cid: c?.id } });
  // sur téléphone, la zone du jet (en haut de la fiche) peut être hors de l'écran : le résultat en toast (sauf si la
  // petite carte animée du jet, « Animer mes jets », le montre déjà)
  if (ctx.prefs?.diceAnim !== false) return r;
  setTimeout(() => {
    const z = document.querySelector('.esp-rollzone');
    const rc = z?.getBoundingClientRect();
    if (rc && (rc.bottom < 60 || rc.top > window.innerHeight - 60)) ctx.toast(`${r.label || label || expr} → ${r.total}${r.crit ? ' ★' : ''}`, { ms: 6000 });
  }, 80);
  return r;
}

export default {
  id: 'fiche', scope: 'campaign', title: 'espace.nav.fiche', navTitle: 'espace.nav.fiche', icon: 'shield', nav: true, order: 11, roles: ['gm', 'player'],
  onEnter(ctx) {
    // ?new=1 (lien « Nouveau personnage ») : l'assistant s'ouvre une fois, puis l'adresse est nettoyée (B-14 : un
    // rechargement ne le rouvre plus)
    if (ctx.route?.params?.get('new') === '1') {
      ctx.go(ctx.href({ cid: ctx.cid, view: 'fiche', id: ctx.route.id || undefined }), { replace: true });
      setTimeout(() => newCharacterWizard(ctx), 200);
    }
  },
  render,
  /** Fil d'Ariane (3.0, UX2) : le nom du personnage affiché quand l'adresse en désigne un. */
  crumb: (ctx) => shownChar(ctx)?.name || null,
  actions: {
    // sections de la fiche (2.2) : replier / déplier, réorganiser, rétablir
    'fd-sec-peek': (el, ctx) => {
      const id = el.dataset.sec;
      if (secPeek.has(id)) secPeek.delete(id); else secPeek.add(id);
      ctx.announce(ctx.t(secPeek.has(id) ? 'fd.secs.openedSay' : 'fd.secs.foldedSay', { name: secName(ctx, id) }));
      app.renderNow();
      document.querySelector(`[data-a="fd-sec-peek"][data-sec="${id}"]`)?.focus();
    },
    'fd-secs-open': (el, ctx) => {
      const s = ctx.sheet({ title: `${ctx.icon('layout')} ${ctx.th('fd.secs.title')}`, body: sectionsSheetBody(ctx), cls: 'fd-secs-sheet' });
      const off = ctx.store.onChange(() => { if (s.el.isConnected) s.setBody(sectionsSheetBody(app.ctx())); else off?.(); });
    },
    'fd-sec-move': (el, ctx) => {
      const pref = secPrefs(ctx);
      const ids = orderSections(SEC_IDS, pref.order);
      const id = el.dataset.sec;
      const to = ids.indexOf(id) + Number(el.dataset.d);
      if (to < 0 || to >= ids.length) return;
      saveSections(ctx, { ...pref, order: moveInList(ids, id, to) }, ctx.t('fd.secs.undo'));
      ctx.announce(ctx.t('dash.moved', { pos: to + 1, n: ids.length }));
      setTimeout(() => { const b = document.querySelector(`.fd-secs [data-a="fd-sec-move"][data-sec="${id}"][data-d="${el.dataset.d}"]`); (b && !b.disabled ? b : document.querySelector(`.fd-secs [data-sec="${id}"]`))?.focus(); }, 30);
    },
    'fd-sec-col': (el, ctx) => {
      const pref = secPrefs(ctx);
      const id = el.dataset.sec;
      saveSections(ctx, { ...pref, collapsed: el.checked ? [...new Set([...pref.collapsed, id])] : pref.collapsed.filter((x) => x !== id) }, ctx.t('fd.secs.undo'));
    },
    'fd-sec-show': (el, ctx) => {
      const pref = secPrefs(ctx);
      const id = el.dataset.sec;
      saveSections(ctx, { ...pref, hidden: el.checked ? pref.hidden.filter((x) => x !== id) : [...new Set([...pref.hidden, id])] }, ctx.t('fd.secs.undo'));
      ctx.announce(ctx.t(el.checked ? 'fd.secs.shownSay' : 'fd.secs.hiddenSay', { name: secName(ctx, id) }));
    },
    'fd-secs-reset': (el, ctx) => { saveSections(ctx, { order: [], collapsed: [], hidden: [] }, ctx.t('fd.secs.undo')); ctx.toast(ctx.t('fd.secs.resetDone'), { type: 'ok' }); },
    'f-menu': (el, ctx) => { const c = cur(ctx); if (c) ficheMenu(ctx, c); },
    'f-mode': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      ctx.set({ [`mode:${c.id}`]: el.value });
      if (c.access === 'owner' && c.sheet && trackingMode(c.sheet) !== el.value) await saveSheet(ctx, c, { ...c.sheet, tracking: el.value }, ctx.t('espace.mode.saved', { mode: ctx.t('espace.mode.' + el.value) }));
    },
    'f-insp': (el, ctx) => act(ctx, cur(ctx), 'inspiration', {}),
    'f-conc': async (el, ctx) => {
      const v = await ctx.form({ title: ctx.t('espace.conc.title'), fields: [{ id: 'spell', label: ctx.t('espace.conc.spell'), required: true, autofocus: true, maxlength: 60 }], ok: ctx.t('espace.conc.start') });
      if (v) await act(ctx, cur(ctx), 'concentration', { on: true, spell: v.spell });
    },
    'f-conc-off': (el, ctx) => act(ctx, cur(ctx), 'concentration', { on: false }),
    'f-cond-off': (el, ctx) => act(ctx, cur(ctx), 'condition', { id: el.dataset.id, on: false }),
    'f-conds': (el, ctx) => conditionsFlow(ctx, cur(ctx)),
    'f-slot': (el, ctx) => act(ctx, cur(ctx), el.dataset.on === '1' ? 'useSlot' : 'recoverSlot', { level: Number(el.dataset.l) }, { quiet: false }),
    'f-pact': (el, ctx) => act(ctx, cur(ctx), el.dataset.on === '1' ? 'useSlot' : 'recoverSlot', { pact: true }),
    'f-res': (el, ctx) => act(ctx, cur(ctx), Number(el.dataset.d) < 0 ? 'useResource' : 'recoverResource', { id: el.dataset.id, n: 1 }),
    'f-res-add': (el, ctx) => resourceAddFlow(ctx, cur(ctx)),
    'f-res-pick': async (el, ctx) => {
      const c = cur(ctx); const d = derive(c.sheet);
      const pinned = new Set(Array.isArray(c.sheet.pinnedRes) ? c.sheet.pinnedRes : d.resources.map((r) => r.id));
      if (!d.resources.length) { ctx.toast(ctx.t('espace.res.lightNone')); return; }
      const v = await ctx.form({ title: ctx.t('espace.res.pick'), fields: d.resources.map((r) => ({ id: 'r_' + r.id, label: ctx.termText(r.en, r.fr), type: 'checkbox', value: pinned.has(r.id) })) });
      if (!v) return;
      await saveSheet(ctx, c, { ...c.sheet, pinnedRes: d.resources.filter((r) => v['r_' + r.id]).map((r) => r.id) }, ctx.t('espace.res.pick'));
    },
    'f-short': (el, ctx) => shortRestFlow(ctx, cur(ctx)),
    'f-long': (el, ctx) => longRestFlow(ctx, cur(ctx)),
    'f-lvl': (el, ctx) => levelUpFlow(ctx, cur(ctx)),
    'f-history': (el, ctx) => historyFlow(ctx, cur(ctx)),
    'f-settings': (el, ctx) => settingsFlow(ctx, cur(ctx)),
    'f-paper': (el, ctx) => paperFlow(ctx, cur(ctx)),
    'f-paper-view': (el, ctx) => paperFlow(ctx, cur(ctx)),
    'f-portrait': (el, ctx) => portraitFlow(ctx, cur(ctx)),
    'f-edit': (el, ctx) => editSheetFlow(ctx, cur(ctx), el.dataset.s),
    'f-ds': (el, ctx) => act(ctx, cur(ctx), 'deathSave', { result: el.dataset.k }),
    'f-ds-roll': async (el, ctx) => {
      const r = await doRoll(ctx, '1d20', ctx.termText('Death Saving Throw', 'Jet de sauvegarde contre la mort'), { kind: 'death', sheet: cur(ctx)?.sheet });
      if (!r) return;
      await act(ctx, cur(ctx), 'deathSave', { roll: r.nat ?? r.total });
    },
    'f-sneak': (el, ctx) => ctx.set({ sneak: !ctx.ui.sneak }),
    // J-31 : personnage mort
    'q1-dead-undo': async (el, ctx) => {
      const c = cur(ctx); if (!c) return;
      let last = null;
      try { last = (await ctx.api.get(ctx.path(`/characters/${c.id}/history?limit=1`))).items?.[0] || null; } catch (e) { last = null; }
      if (!last) { ctx.toast(ctx.t('q1.dead.undoNone'), { type: 'warn', action: { label: ctx.t('q1.dead.history'), run: () => historyFlow(ctx, c) } }); return; }
      if (!(await ctx.confirm(ctx.t('espace.hist.undoConfirm', { what: last.q || '' }), { ok: ctx.t('espace.hist.undoLast'), careful: true }))) return;
      const r = await ctx.api.post(ctx.path(`/characters/${c.id}/undo`), {}, { queue: false });
      if (r?.character) patchChar(ctx, c.id, r.character, true);
      ctx.toast(ctx.t('espace.hist.undone'), { type: 'ok' });
    },
    'q1-revive': async (el, ctx) => {
      const c = cur(ctx); if (!c?.sheet) return;
      const max = Number(c.sheet.hp?.max) || 1;
      const v = await ctx.form({ title: ctx.t('q1.dead.reviveTitle', { name: c.name }), fields: [
        { id: 'hp', label: ctx.t('q1.dead.reviveHp'), type: 'number', min: 1, max, value: 1, required: true, autofocus: true, hint: ctx.t('q1.dead.reviveHpHint') },
        { id: 'reason', label: ctx.t('q1.dead.reviveWhy'), maxlength: 80, placeholder: ctx.t('q1.dead.reviveWhyPh') },
      ], ok: ctx.t('q1.dead.revive') });
      if (!v) return;
      await act(ctx, c, 'revive', { hp: Math.max(1, Math.min(max, Number(v.hp) || 1)), ...(v.reason ? { reason: v.reason } : {}) }, { sound: 'ok' });
    },
    'g1-react': (el, ctx) => ctx.set({ [`g1r:${el.dataset.k}`]: !ctx.ui[`g1r:${el.dataset.k}`] }),
    'g1-saycat': (el, ctx) => ctx.set({ g1SayCat: el.dataset.c }),
    'f-rollmode': (el, ctx) => ctx.set({ rollMode: el.value }),
    'f-roll': (el, ctx) => {
      const c = cur(ctx); const d = derive(c.sheet);
      const id = el.dataset.id;
      let bonus, label;
      if (el.dataset.kind === 'skill') { const k = SKILLS.find((x) => x.id === id); bonus = d.skills[id].bonus; label = ctx.termText(k.en, k.fr); }
      else if (el.dataset.kind === 'save') { const a = ABILITIES.find((x) => x.id === id); bonus = d.saves[id].bonus; label = ctx.t('espace.roll.saveLabel', { name: ctx.termText(a.en, a.fr) }); }
      else { const a = ABILITIES.find((x) => x.id === id); bonus = d.mods[id]; label = ctx.termText(a.en, a.fr); }
      const total = bonus - d.d20malus;
      const skill = el.dataset.kind === 'skill' ? d.skills[id] : null; // effets propres à la caractéristique ou à la compétence (moteur B1)
      return doRoll(ctx, `1d20${total ? signA(total) : ''}`, label, { kind: el.dataset.kind === 'save' ? 'save' : 'check', sheet: c.sheet, ability: skill ? skill.ab : id, skill: skill ? id : undefined, proficient: !!skill?.prof });
    },
    'f-atk': async (el, ctx) => {
      const c = cur(ctx); const d = derive(c.sheet); const w = d.attacks[Number(el.dataset.i)]; if (!w) return;
      const total = w.hit - d.d20malus;
      const r = await doRoll(ctx, `1d20${total ? signA(total) : ''}`, ctx.t('espace.atk.hitLabel', { name: ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn }), { kind: 'attack', sheet: c.sheet, weapon: { ability: w.abilityUsed, heavyDis: w.heavyDis }, critOn: w.critOn });
      if (!r) return;
      ctx.ui.critNext = !!r.crit;
    },
    'f-dmg': async (el, ctx) => {
      const c = cur(ctx); const d = derive(c.sheet); const w = d.attacks[Number(el.dataset.i)]; if (!w) return;
      let expr = String(el.dataset.v === '1' && w.dmgVersatile ? w.dmgVersatile : w.dmg).replace(/\s+/g, ''); // G1 : à deux mains (Versatile)
      const sneak = ctx.ui.sneak && sneakDice(d);
      if (sneak) expr += '+' + sneak;
      const crit = !!ctx.ui.critNext;
      if (crit) expr = critExpr(expr);
      const name = ctx.lang === 'en' ? w.nameEn || w.name : w.name || w.nameEn;
      const minDie = el.dataset.v === '1' && w.dmgVersatile ? w.minDieVersatile : w.minDie; // Great Weapon Fighting (N12)
      const r = await doRoll(ctx, expr, ctx.t(crit ? 'espace.atk.dmgCritLabel' : 'espace.atk.dmgLabel', { name }) + (sneak ? ` + ${ctx.termText('Sneak Attack', 'Attaque sournoise')}` : ''), { nature: 'damage', ...(minDie ? { minDie } : {}) });
      if (!r) return;
      ctx.ui.critNext = false;
      if (sneak) ctx.set({ sneak: false });
    },
  },
  forms: {
    // pavé de PV commun : montant (touches ou clavier) puis Dégâts / Soins / PV temp. ; sans montant, la feuille du pavé
    'f-hp': async (form, ctx, values, ev) => {
      const c = cur(ctx);
      const kind = ev?.submitter?.value || 'damage';
      const n = Number(values.amount);
      const input = form.querySelector('input[name="amount"]');
      if (!values.amount || !Number.isFinite(n) || n < 0 || (kind !== 'temp' && n < 1)) {
        const r = await openHpPad({ title: `${ctx.icon('heart')} ${ctx.th('table.hp.title', { name: c.name })}`, mode: kind, hp: c.sheet?.hp });
        if (r) { const [action, args] = hpAction(r); await act(ctx, c, action, args, { sound: r.mode === 'heal' ? 'ok' : 'tap' }); }
        return;
      }
      if (input) input.value = '';
      rememberAmount(n);
      // réactions du moine cochées (G1) : appliquées à ce dégât puis décochées
      const react = kind === 'damage' ? { ...(ctx.ui['g1r:deflect'] ? { deflect: true } : {}), ...(ctx.ui['g1r:slowFall'] ? { slowFall: true } : {}) } : {};
      if (kind === 'temp') await act(ctx, c, 'tempHp', { amount: n });
      else await act(ctx, c, kind, { amount: n, ...react }, { sound: kind === 'heal' ? 'ok' : 'tap' });
      if (Object.keys(react).length) ctx.set({ 'g1r:deflect': false, 'g1r:slowFall': false });
      input?.focus();
    },
  },
};

