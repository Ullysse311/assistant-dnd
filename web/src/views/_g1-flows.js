/* Chantier G1 « Personnage » : parcours en feuilles autour des objets, des bonus, des réserves et des aptitudes,
   et petits morceaux d'interface partagés par la fiche, le sac, « Mon espace » et les modules (fichier « _ » : pas une vue).
   - itemEditor : éditeur complet d'un objet v2 (objets personnalisés, demande de Julien) : nom (SRD proposé à la frappe),
     catégorie, quantité, valeur dans n'importe quelle pièce, poids, description Markdown, note, rareté, harmonisation
     requise et harmonisé, équipé, charges et remise à neuf, arme (dé, polyvalente, type, propriétés, catégorie, portée,
     botte, bonus magique), armure ou bouclier (base, type, Dex max, Force, Discrétion, bonus), effets déclarés (bonus
     liés à l'objet, actifs quand il est équipé et/ou harmonisé) ;
   - itemSheet : fiche d'un objet du sac (description, chiffres, équiper, harmoniser, charges, modifier, retirer) ;
   - « Prendre » un objet de la campagne : fiche « objet » du wiki (chantier H) ou ligne de butin → sac, avec entryId ;
   - bonus du joueur (éditeur), bonus du MJ en lecture seule, conversion des anciens bonus, détail des calculs ;
   - réserves (R8) : création, jauge, ± ; aptitudes en un geste (R9) : paramètres et dés physiques facultatifs.
   Toute écriture passe par act() (moteur local, serveur, toast, « Annuler », propositions) ; rien n'est appliqué
   sans geste du joueur, et un objet maison n'a que les effets déclarés (règle d'or 3). */
import { P, icon } from '../core/icons.js';
import { t, th, termText, getLang } from '../core/i18n.js';
import { esc, md } from '../core/util.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { sheet as openSheet, toast, confirm } from '../core/dom.js';
import { href, go } from '../core/router.js';
import { registerGlobalActions } from '../core/actions.js';
import { app } from '../core/app.js';
import { derive, ITEM_CATEGORIES, COINS, DAMAGE_TYPES, WEAPONS, ARMOR_RULES, ABILITIES, SKILLS } from '../../../shared/rules/index.js';
import { WEAPON_PROPERTIES } from '../../../shared/i18n-terms.js';
import { act, charsKey, shownChar, saveSheet, choose } from './_espace.js';
import {
  itemArgs, itemFormValues, srdGearProfile, srdItemArgs, srdSearch, itemFromEntry, itemFromLoot, bonusTargets, bonusTargetLabel,
  bonusValueText, bonusWhen, explainRows, stockGauge, fmtWeight, bestUnit, RARITIES, ARMOR_TYPES, PROP_IDS, MASTERY_IDS, signedKey,
  lootLeft, lootTakers,
} from './_g1-logic.js';
import { extendLastUndo } from '../core/undo.js';
import { giveItemFlow } from './_dons.js'; // 2.4 (J4) : « Donner à… »
import { wildShapeArgs } from './_creatures.js'; // 2.5 (J3) : formes connues de la Forme sauvage
import { dist, distNum, distText } from '../core/units.js';

// icônes propres au chantier (dessins originaux 24×24)
Object.assign(P, {
  g1Alert: 'M12 3.5 21.5 20h-19zM12 10v4.5M12 17.2h.01',
});

const LANG = () => (getLang() === 'en' ? 'en' : 'fr');
const charById = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || null;
/** Personnage visé par un bouton (data-char), sinon le personnage affiché. */
export const charOfEl = (ctx, el) => (el?.dataset?.char ? charById(ctx, el.dataset.char) : null) || shownChar(ctx);
const fresh = (ctx, c) => (c ? charById(ctx, c.id) || c : null);
const newItemId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const nameOf = (it) => (LANG() === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
const itemTermText = (it) => (it.nameEn && it.name && it.nameEn.trim().toLowerCase() !== it.name.trim().toLowerCase() ? termText(it.nameEn, it.name) : nameOf(it));
const catLabel = (id) => { const c = ITEM_CATEGORIES.find((x) => x.id === id); return c ? termText(c.en, c.fr) : id; };
const coinLabel = (id) => COINS.find((x) => x.id === id)?.[LANG()] || id;
const valueText = (gp) => { const [n, u] = bestUnit(gp); return `${String(n).replace('.', LANG() === 'en' ? '.' : ',')} ${coinLabel(u)}`; };
const dmgLabel = (id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? termText(d.en, d.fr) : String(id || ''); };
const propLabel = (id) => { const p = WEAPON_PROPERTIES.find((x) => x.id === id); return p ? termText(p.en, p.fr) : id; };
const physical = (ctx) => ctx?.prefs?.dice === 'physical';
/** Libellé d'une cible de bonus selon la langue et le style des termes (« Sauvegarde : Wisdom (Sagesse) »). */
export function targetText(target) {
  const [k, p] = String(target || '').split('.');
  if (k === 'save') { const a = ABILITIES.find((x) => x.id === p); if (a) return t('espace.roll.saveLabel', { name: termText(a.en, a.fr) }); }
  if (k === 'skill') { const x = SKILLS.find((y) => y.id === p); if (x) return termText(x.en, x.fr); }
  if (k === 'passive') { const x = SKILLS.find((y) => y.id === p); if (x) return t('g1.b.passive', { name: termText(x.en, x.fr) }); }
  if (k === 'resist') { const x = DAMAGE_TYPES.find((y) => y.id === p); if (x) return t('g1.b.resist', { name: termText(x.en, x.fr) }); }
  const l = bonusTargetLabel(target);
  return termText(l.en, l.fr);
}

// ------------------------------------------------------------ données du SRD (autocomplétion)
let srdP = null;
/** Équipement et objets magiques du SRD (chargés une fois) : { equip: [...], magic: [...] }. */
export function srdItems() {
  if (!srdP) {
    const get = (f) => fetch(`/data/${f}`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    srdP = Promise.all([get('srd-equipement.json'), get('srd-objets.json')]).then(([equip, magic]) => ({ equip: Array.isArray(equip) ? equip : [], magic: Array.isArray(magic) ? magic : [] }));
  }
  return srdP;
}
/** Objet du SRD dont le nom (FR ou EN) correspond exactement à une saisie : { rec, kind } ou null. */
export async function srdMatch(name) {
  const n = String(name || '').trim();
  if (n.length < 2) return null;
  const { equip, magic } = await srdItems();
  const hit = (list) => srdSearch(list, n, 1).find((x) => x.score === 0)?.rec || null;
  const e = hit(equip); if (e) return { rec: e, kind: 'equip' };
  const m = hit(magic); if (m) return { rec: m, kind: 'magic' };
  return null;
}
/** Options d'une liste de suggestions (datalist) : noms des objets du SRD dans la langue (et l'anglais en français). */
export async function srdDatalist(id) {
  const { equip, magic } = await srdItems();
  const seen = new Set();
  const opts = [];
  for (const rec of [...equip, ...magic]) {
    for (const n of LANG() === 'en' ? [rec.n] : [rec.fr, rec.n]) {
      const k = String(n || '').toLowerCase();
      if (!n || seen.has(k)) continue;
      seen.add(k);
      opts.push(`<option value="${esc(n)}"></option>`);
    }
  }
  return `<datalist id="${esc(id)}">${opts.join('')}</datalist>`;
}

// ------------------------------------------------------------ petits morceaux
const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`;
const field = (id, label, input, hint = '') => `<div class="field"><label for="${id}">${esc(label)}</label>${input}${hint ? `<p class="hint" id="${id}-h">${esc(hint)}</p>` : ''}</div>`;
const inp = (id, name, value, extra = '') => `<input id="${id}" name="${name}" value="${esc(value ?? '')}" autocomplete="off"${extra}>`;
const check = (name, label, on, extra = '') => `<label class="check"><input type="checkbox" name="${name}"${on ? ' checked' : ''}${extra}><span>${esc(label)}</span></label>`;

/** Sélecteur des cibles de bonus (groupes). */
function targetSelect(id, name, cur) {
  return `<select id="${id}" name="${name}">${bonusTargets().map((g) => `<optgroup label="${th('g1.bgroup.' + g.group)}">${g.items.map(([v]) => opt(v, targetText(v), cur)).join('')}</optgroup>`).join('')}</select>`;
}
const WHEN = ['equipped', 'attuned', 'both', 'always'];
function bonusRowHtml(b, i) {
  const id = `g1b-${i}`;
  const res = String(b.target || '').startsWith('resist.');
  return `<div class="g1-brow" data-id="${esc(b.id || '')}" data-key="br-${i}">
    ${field(`${id}-t`, t('g1.b.target'), targetSelect(`${id}-t`, 'bTarget', b.target || 'ac'))}
    <div class="field g1-bval"${res ? ' hidden' : ''}><label for="${id}-v">${th('g1.b.value')}</label>${inp(`${id}-v`, 'bValue', b.value ?? '', ` inputmode="text" maxlength="12" placeholder="+1" aria-describedby="${id}-vh"`)}<p class="hint" id="${id}-vh">${th('g1.b.valueHint')}</p></div>
    ${field(`${id}-l`, t('g1.b.label'), inp(`${id}-l`, 'bLabel', b.label || '', ' maxlength="80"'))}
    ${field(`${id}-w`, t('g1.b.when'), `<select id="${id}-w" name="bWhen">${WHEN.map((w) => opt(w, t('g1.when.' + w), b.when || 'equipped')).join('')}</select>`)}
    <button type="button" class="btn ghost danger sm" data-g1="rmb">${icon('trash')}<span>${th('g1.b.remove')}</span></button></div>`;
}

// ------------------------------------------------------------ éditeur d'objet
function itemFormHtml(v, { it, attuned, equipped, lang }) {
  const P = 'g1i';
  const units = COINS.map((x) => [x.id, x[lang]]);
  const wOpts = [['', t('g1.item.srdNone')], ...Object.entries(WEAPONS).map(([id, w]) => [id, termText(w.en, w.fr)])];
  const aOpts = [['', t('g1.item.srdNone')], ...Object.entries(ARMOR_RULES).map(([id, a]) => [id, termText(a.en, a.fr)])];
  const basics = `<fieldset class="g1-sec" data-key="sec-basics"><legend>${th('g1.item.sec.basics')}</legend>
      ${field(`${P}-name`, t('g1.item.name'), inp(`${P}-name`, 'name', v.name, ` required maxlength="80" list="g1-srd-names"${it ? '' : ` autofocus aria-describedby="${P}-name-h"`}`), it ? '' : t('g1.item.nameHint'))}
      <p class="small g1-srd-note" aria-live="polite"></p>
      ${lang === 'fr' ? field(`${P}-nameEn`, t('g1.item.nameEn'), inp(`${P}-nameEn`, 'nameEn', v.nameEn, ' maxlength="80" lang="en"')) : ''}
      <div class="g1-grid">
        ${field(`${P}-cat`, t('espace.inv.cat'), `<select id="${P}-cat" name="cat">${ITEM_CATEGORIES.map((x) => opt(x.id, termText(x.en, x.fr), v.cat)).join('')}</select>`).replace('class="field"', 'class="field q1-span"')}
        ${field(`${P}-qty`, t('espace.inv.qty'), inp(`${P}-qty`, 'qty', v.qty, ' type="number" inputmode="numeric" min="0" max="9999"'))}
        ${field(`${P}-weight`, t('g1.item.weight'), inp(`${P}-weight`, 'weight', v.weight, ' type="number" inputmode="decimal" min="0" step="any"'))}
        ${field(`${P}-value`, t('g1.item.value'), inp(`${P}-value`, 'value', v.value, ' type="number" inputmode="decimal" min="0" step="any"'))}
        ${field(`${P}-unit`, t('g1.item.unit'), `<select id="${P}-unit" name="unit">${units.map(([u, l]) => opt(u, l, v.unit)).join('')}</select>`)}
      </div>
      ${check('tracked', t('espace.inv.tracked'), v.tracked)}</fieldset>`;
  const text = `<fieldset class="g1-sec" data-key="sec-text"><legend>${th('g1.item.sec.text')}</legend>
      <div class="field"><label for="${P}-desc">${th('g1.item.desc')}</label><textarea id="${P}-desc" name="desc" rows="4" maxlength="4000" aria-describedby="${P}-desc-h">${esc(v.desc)}</textarea><p class="hint" id="${P}-desc-h">${th('g1.item.descHint')}</p></div>
      ${field(`${P}-note`, t('g1.item.note'), inp(`${P}-note`, 'note', v.note, ' maxlength="500"'))}</fieldset>`;
  const magic = `<fieldset class="g1-sec" data-key="sec-magic"><legend>${th('g1.item.sec.magic')}</legend>
      <div class="g1-grid">${field(`${P}-rarity`, t('g1.item.rarity'), `<select id="${P}-rarity" name="rarity">${opt('', '—', v.rarity)}${RARITIES.map((r) => opt(r, t('g1.rarity.' + r), v.rarity)).join('')}</select>`)}</div>
      ${check('attunement', t('g1.item.attunement'), v.attunement)}
      ${check('attuned', t('g1.item.attuned'), attuned, ` aria-describedby="${P}-att-h"`)}<p class="hint" id="${P}-att-h">${th('g1.item.attunedHint')}</p>
      ${check('equipped', t('g1.item.equipped'), equipped)}</fieldset>`;
  const charges = `<fieldset class="g1-sec" data-key="sec-charges"><legend>${th('g1.item.sec.charges')}</legend>
      ${check('chargesOn', t('g1.item.chargesOn'), v.chargesOn, ` data-g1-toggle="${P}-cblock"`)}
      <div class="g1-sub g1-grid" id="${P}-cblock"${v.chargesOn ? '' : ' hidden'}>
        ${field(`${P}-cmax`, t('g1.item.chargesMax'), inp(`${P}-cmax`, 'chargesMax', v.chargesMax, ' type="number" inputmode="numeric" min="1" max="999"'))}
        ${field(`${P}-cval`, t('g1.item.chargesValue'), inp(`${P}-cval`, 'chargesValue', v.chargesValue, ' type="number" inputmode="numeric" min="0" max="999"'))}
        ${field(`${P}-creset`, t('g1.item.chargesReset'), `<select id="${P}-creset" name="chargesReset">${opt('manual', t('g1.item.reset.manual'), v.chargesReset)}${opt('long', t('g1.item.reset.long'), v.chargesReset)}</select>`)}
      </div></fieldset>`;
  const weapon = `<fieldset class="g1-sec" data-key="sec-weapon"><legend>${th('g1.item.sec.weapon')}</legend>
      ${check('isWeapon', t('g1.item.isWeapon'), v.isWeapon, ` data-g1-toggle="${P}-wblock"`)}
      <div class="g1-sub" id="${P}-wblock"${v.isWeapon ? '' : ' hidden'}>
        ${field(`${P}-wsrd`, t('g1.item.srdModel'), `<select id="${P}-wsrd" name="wSrd" data-g1-model="weapon">${wOpts.map(([a, l]) => opt(a, l, v.wSrd)).join('')}</select>`, t('g1.item.srdModelHint'))}
        <div class="g1-grid">
          ${field(`${P}-wdie`, t('g1.item.wDie'), inp(`${P}-wdie`, 'wDie', v.wDie, ' maxlength="8" placeholder="1d8" autocapitalize="none" spellcheck="false"'))}
          ${field(`${P}-wvers`, t('g1.item.wVersatile'), inp(`${P}-wvers`, 'wVersatile', v.wVersatile, ' maxlength="8" placeholder="1d10" autocapitalize="none" spellcheck="false"'))}
          ${field(`${P}-wtype`, t('g1.item.wType'), `<select id="${P}-wtype" name="wType">${opt('', '—', v.wType)}${DAMAGE_TYPES.map((d) => opt(d.id, termText(d.en, d.fr), v.wType)).join('')}</select>`)}
          ${field(`${P}-wcat`, t('g1.item.wCategory'), `<select id="${P}-wcat" name="wCategory">${opt('simple', t('g1.wcat.simple'), v.wCategory)}${opt('martial', t('g1.wcat.martial'), v.wCategory)}</select>`)}
          ${field(`${P}-wkind`, t('g1.item.wKind'), `<select id="${P}-wkind" name="wKind">${opt('melee', t('g1.wkind.melee'), v.wKind)}${opt('ranged', t('g1.wkind.ranged'), v.wKind)}</select>`)}
          ${field(`${P}-wrange`, t('g1.item.wRange'), inp(`${P}-wrange`, 'wRange', v.wRange, ' maxlength="20" placeholder="20/60"'))}
          ${field(`${P}-wmast`, t('g1.item.wMastery'), `<select id="${P}-wmast" name="wMastery">${opt('', '—', v.wMastery)}${MASTERY_IDS.map((m) => opt(m, propLabel(m), v.wMastery)).join('')}</select>`)}
          ${field(`${P}-wmagic`, t('g1.item.wMagic'), inp(`${P}-wmagic`, 'wMagic', v.wMagic, ' type="number" inputmode="numeric" min="-10" max="10"'))}
          ${field(`${P}-wab`, t('g1.item.wAbility'), `<select id="${P}-wab" name="wAbility">${opt('', t('g1.item.abAuto'), v.wAbility)}${opt('str', termText('Strength', 'Force'), v.wAbility)}${opt('dex', termText('Dexterity', 'Dextérité'), v.wAbility)}</select>`)}
        </div>
        <fieldset class="field g1-props"><legend>${th('g1.item.wProps')}</legend><div class="chips">${PROP_IDS.map((p) => `<label class="check chipcheck"><input type="checkbox" name="wProps" value="${p}"${(v.wProps || []).includes(p) ? ' checked' : ''}><span>${esc(propLabel(p))}</span></label>`).join('')}</div></fieldset>
      </div></fieldset>`;
  const armor = `<fieldset class="g1-sec" data-key="sec-armor"><legend>${th('g1.item.sec.armor')}</legend>
      ${check('isArmor', t('g1.item.isArmor'), v.isArmor, ` data-g1-toggle="${P}-ablock"`)}
      <div class="g1-sub" id="${P}-ablock"${v.isArmor ? '' : ' hidden'}>
        ${field(`${P}-asrd`, t('g1.item.srdModel'), `<select id="${P}-asrd" name="aSrd" data-g1-model="armor">${aOpts.map(([a, l]) => opt(a, l, v.aSrd)).join('')}</select>`, t('g1.item.srdModelHint'))}
        <div class="g1-grid">
          ${field(`${P}-atype`, t('g1.item.aType'), `<select id="${P}-atype" name="aType">${ARMOR_TYPES.map((a) => opt(a, t('g1.armor.' + a), v.aType)).join('')}</select>`)}
          ${field(`${P}-abase`, t('g1.item.aBase'), inp(`${P}-abase`, 'aBase', v.aBase, ' type="number" inputmode="numeric" min="0" max="30"'))}
          ${field(`${P}-amax`, t('g1.item.aMaxDex'), inp(`${P}-amax`, 'aMaxDex', v.aMaxDex, ` type="number" inputmode="numeric" min="0" max="10" aria-describedby="${P}-amax-h"`), t('g1.item.aMaxDexHint'))}
          ${field(`${P}-astr`, t('g1.item.aStr'), inp(`${P}-astr`, 'aStr', v.aStr, ' type="number" inputmode="numeric" min="0" max="30"'))}
          ${field(`${P}-amagic`, t('g1.item.aMagic'), inp(`${P}-amagic`, 'aMagic', v.aMagic, ' type="number" inputmode="numeric" min="-10" max="10"'))}
        </div>
        ${check('aStealth', t('g1.item.aStealth'), v.aStealth)}
      </div></fieldset>`;
  const effects = `<fieldset class="g1-sec" data-key="sec-effects"><legend>${th('g1.item.sec.effects')}</legend>
      <p class="hint">${th('g1.item.effectsIntro')}</p>
      <div class="g1-brows">${(v.bonuses || []).map((b, i) => bonusRowHtml(b, i)).join('')}</div>
      <button type="button" class="btn ghost sm" data-g1="addb">${icon('plus')}<span>${th('g1.item.addEffect')}</span></button></fieldset>`;
  return `<form class="form one g1-itemform" novalidate>${basics}${text}${magic}${charges}${weapon}${armor}${effects}
    ${it?.entryId ? `<p class="small"><a href="${esc(href({ cid: app.ctx().cid, view: 'wiki', id: it.entryId }))}">${icon('book')}<span>${th('g1.item.entryOpen')}</span></a></p>` : ''}
    <div class="form-err" role="alert"></div><button type="submit" hidden></button></form><datalist id="g1-srd-names"></datalist>`;
}
/** Lit le formulaire d'objet (valeurs brutes pour itemArgs). */
function readItemForm(root) {
  const q = (n) => root.querySelector(`[name="${n}"]`);
  const val = (n) => q(n)?.value ?? '';
  const chk = (n) => !!q(n)?.checked;
  const v = {};
  for (const n of ['name', 'nameEn', 'qty', 'cat', 'value', 'unit', 'weight', 'desc', 'note', 'rarity', 'chargesMax', 'chargesValue', 'chargesReset',
    'wDie', 'wVersatile', 'wType', 'wCategory', 'wKind', 'wRange', 'wMastery', 'wMagic', 'wAbility', 'wSrd', 'aType', 'aBase', 'aMaxDex', 'aStr', 'aMagic', 'aSrd']) v[n] = val(n);
  for (const n of ['tracked', 'attunement', 'attuned', 'equipped', 'chargesOn', 'isWeapon', 'isArmor', 'aStealth']) v[n] = chk(n);
  v.wProps = Array.from(root.querySelectorAll('input[name="wProps"]:checked')).map((x) => x.value);
  v.bonuses = Array.from(root.querySelectorAll('.g1-brow')).map((r) => ({ id: r.dataset.id || '', target: r.querySelector('[name="bTarget"]').value, value: r.querySelector('[name="bValue"]').value, label: r.querySelector('[name="bLabel"]').value, when: r.querySelector('[name="bWhen"]').value }));
  return v;
}
/** Remplit le formulaire (SRD choisi à la frappe, modèle d'arme ou d'armure). */
function fillItemForm(root, v) {
  for (const [k, x] of Object.entries(v)) {
    if (k === 'bonuses' || k === 'wProps' || x === undefined) continue;
    const el = root.querySelector(`[name="${k}"]`);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!x; else el.value = x ?? '';
  }
  if (v.wProps) root.querySelectorAll('input[name="wProps"]').forEach((x) => { x.checked = v.wProps.includes(x.value); });
  syncToggles(root);
}
function syncToggles(root) {
  root.querySelectorAll('[data-g1-toggle]').forEach((c) => { const b = root.querySelector('#' + c.dataset.g1Toggle); if (b) b.hidden = !c.checked; });
  root.querySelectorAll('.g1-brow').forEach((r) => { const res = String(r.querySelector('[name="bTarget"]')?.value || '').startsWith('resist.'); const vb = r.querySelector('.g1-bval'); if (vb) vb.hidden = res; });
}
const ERR_FIELD = { name: 'name', qty: 'qty', value: 'value', weight: 'weight', charges: 'chargesMax', die: 'wDie', versatile: 'wVersatile', magic: 'wMagic', base: 'aBase', bonus: 'bValue' };

/**
 * Éditeur complet d'un objet : it (objet du sac) pour modifier, sinon ajout ; preset : arguments d'objet pré-remplis
 * (SRD, fiche du wiki). Enregistre par itemAdd / itemUpdate, puis itemEquip et attune si ces cases ont changé.
 */
export function itemEditor(ctx, c, it = null, preset = null) {
  const lang = LANG();
  const cur = fresh(ctx, c);
  if (!cur?.sheet) return null;
  const linked = it ? (cur.sheet.bonuses || []).filter((b) => b.itemId === it.id && b.source !== 'gm') : [];
  const v = itemFormValues(it || preset || { qty: 1, cat: ctx.ui?.lastCat || 'gear' }, it ? linked : preset?.bonuses || [], lang);
  if (preset?.bonuses) v.bonuses = preset.bonuses.map((b) => ({ target: b.target, value: b.value, label: b.label || '', when: bonusWhen(b) }));
  const attuned = it ? (cur.sheet.attuned || []).includes(it.id) : false;
  const equipped = !!it?.equipped;
  let srdUsed = preset || null;
  const s = openSheet({
    title: `${icon(it ? 'edit' : 'bag')} ${it ? th('g1.item.editTitle', { name: nameOf(it) }) : th('g1.item.addTitle')}`, wide: true, cls: 'g1-itemsheet',
    body: itemFormHtml(v, { it, attuned, equipped, lang }),
    foot: `<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${icon('check')}<span>${th(it ? 'ui.save' : 'dash.add')}</span></button>`,
  });
  const root = s.el;
  if (!it) srdDatalist('g1-srd-names').then((h) => { const dl = root.querySelector('#g1-srd-names'); if (dl) dl.outerHTML = h; }).catch(() => {});
  let nBonus = (v.bonuses || []).length;
  root.addEventListener('change', async (ev) => {
    const el = ev.target;
    if (el.dataset?.g1Toggle || el.name === 'bTarget') syncToggles(root);
    if ((el.name === 'isWeapon' || el.name === 'isArmor') && el.checked) {
      const cat = root.querySelector('[name="cat"]');
      if (cat && ['gear', 'misc'].includes(cat.value)) cat.value = el.name === 'isWeapon' ? 'weapon' : 'armor';
    }
    if (el.dataset?.g1Model === 'weapon' && el.value) { const p = srdGearProfile(WEAPONS[el.value]?.en); if (p?.weapon) fillItemForm(root, pick(itemFormValues({ weapon: p.weapon }, [], lang), 'w')); }
    if (el.dataset?.g1Model === 'armor' && el.value) { const p = srdGearProfile(ARMOR_RULES[el.value]?.en); if (p?.armor) fillItemForm(root, pick(itemFormValues({ armor: p.armor }, [], lang), 'a')); }
    // ajout : un nom du SRD remplit l'objet (poids, prix, profil d'arme ou d'armure, rareté et harmonisation)
    if (el.name === 'name' && !it) {
      const m = await srdMatch(el.value);
      const note = root.querySelector('.g1-srd-note');
      if (!m) { if (note) note.textContent = ''; return; }
      const a = srdItemArgs(m.rec, m.kind, lang);
      const fv = itemFormValues(a, [], lang);
      fv.qty = root.querySelector('[name="qty"]')?.value || 1;
      fillItemForm(root, fv);
      srdUsed = a;
      if (note) note.textContent = t('g1.item.srdFilled', { name: termText(m.rec.n, m.rec.fr) });
    }
  });
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-g1]');
    if (!b) return;
    if (b.dataset.g1 === 'addb') {
      const wrap = root.querySelector('.g1-brows');
      wrap.insertAdjacentHTML('beforeend', bonusRowHtml({ target: 'ac', value: '', when: root.querySelector('[name="attunement"]')?.checked ? 'attuned' : 'equipped' }, nBonus++));
      wrap.lastElementChild?.querySelector('select')?.focus();
    }
    if (b.dataset.g1 === 'rmb') { const row = b.closest('.g1-brow'); const next = row?.nextElementSibling || row?.previousElementSibling; row?.remove(); (next?.querySelector('select') || root.querySelector('[data-g1="addb"]'))?.focus(); }
  });
  const submit = async () => {
    const raw = readItemForm(root);
    const { args, errors } = itemArgs(raw, { update: !!it });
    const err = root.querySelector('.form-err');
    if (errors.length) {
      err.textContent = t('g1.err.' + errors[0]);
      root.querySelector(`[name="${ERR_FIELD[errors[0]] || 'name'}"]`)?.focus();
      return;
    }
    // nom : en français, name (+ nameEn facultatif) ; en anglais, le nom anglais de l'objet s'il en a un
    const base = it || srdUsed;
    if (lang === 'en') { if (base?.nameEn) { args.nameEn = args.name; args.name = base.name || args.name; } }
    else if (it) args.nameEn = String(raw.nameEn || '').trim();
    if (srdUsed && !it) { if (srdUsed.weapon && args.weapon) args.weapon.srd = args.weapon.srd || srdUsed.weapon.srd; if (srdUsed.armor && args.armor) args.armor.srd = args.armor.srd || srdUsed.armor.srd; }
    if (preset?.entryId && !it) args.entryId = preset.entryId;
    s.close(true);
    const c1 = fresh(ctx, c);
    let id = it?.id;
    if (it) {
      const fields = { ...args };
      const res = await act(ctx, c1, 'itemUpdate', { id, fields });
      if (!res) return;
    } else {
      id = newItemId();
      if (!args.bonuses?.length) delete args.bonuses;
      // une seule armure et un seul bouclier portés : sans conflit, l'objet arrive équipé ; sinon itemEquip retire l'autre
      const slot = args.armor ? (args.armor.type === 'shield' ? 'shield' : 'armor') : null;
      const clash = slot && (c1.sheet.inventory || []).some((x) => x.equipped && x.armor && ((x.armor.type === 'shield') === (slot === 'shield')));
      const res = await act(ctx, c1, 'itemAdd', { id, ...args, ...(raw.equipped && !clash ? { equipped: true } : {}) });
      if (!res) return;
      if (raw.equipped && clash) await act(ctx, fresh(ctx, c), 'itemEquip', { id, on: true }, { quiet: true });
      ctx.ui.lastCat = args.cat;
    }
    const c2 = fresh(ctx, c);
    const now = (c2.sheet.inventory || []).find((x) => x.id === id);
    if (it && now && !!now.equipped !== raw.equipped) await act(ctx, c2, 'itemEquip', { id, on: raw.equipped }, { quiet: true });
    const isAtt = (fresh(ctx, c).sheet.attuned || []).includes(id);
    if (now && raw.attuned !== isAtt) await act(ctx, fresh(ctx, c), 'attune', { id, on: raw.attuned }, { quiet: true });
    if (raw.equipped && raw.isWeapon) setTimeout(() => dupWeaponWarn(ctx, c, id), 200);
  };
  root.querySelector('[data-ok]').onclick = submit;
  root.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  root.querySelector('form').addEventListener('input', () => { root.querySelector('.form-err').textContent = ''; });
  return s;
}
/** Garde les champs d'arme (w…) ou d'armure (a…) d'un jeu de valeurs du formulaire. */
function pick(v, prefix) {
  const out = {};
  for (const [k, x] of Object.entries(v)) if (k.startsWith(prefix) && k.length > 1 && k[1] === k[1].toUpperCase()) out[k] = x;
  if (prefix === 'w') out.isWeapon = true;
  if (prefix === 'a') out.isArmor = true;
  return out;
}

/** Une arme du sac qu'on équipe alors qu'une attaque du même nom est saisie à la main (fiche 1.x) : l'attaque serait
    comptée deux fois ; on le dit (sans rien retirer : c'est au joueur de choisir). */
const nn = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export function dupWeaponWarn(ctx, c, id) {
  const cur = fresh(ctx, c);
  const it = (cur?.sheet?.inventory || []).find((x) => x.id === id);
  if (!it?.weapon || !it.equipped) return;
  const names = [nn(it.name), nn(it.nameEn)].filter(Boolean);
  const w = (cur.sheet.weapons || []).find((x) => !x.itemId && [nn(x.name), nn(x.nameEn)].some((n) => n && names.includes(n)));
  if (w) toast(t('g1.item.dupWeapon', { name: nameOf(it) }), { type: 'warn', ms: 9000 });
}

// ------------------------------------------------------------ fiche d'un objet du sac
/** Résumé d'une arme d'objet (« 1d8 Tranchant · Polyvalente (1d10) · Sape · +1 »). */
export function weaponLine(w) {
  if (!w) return '';
  const props = (w.props || []).filter((p) => p !== 'versatile').map(propLabel);
  return [
    `${w.die || ''}${w.dmgType ? ` ${dmgLabel(w.dmgType)}` : ''}`.trim(),
    w.versatile ? `${propLabel('versatile')} (${w.versatile})` : '',
    t(w.category === 'martial' ? 'g1.wcat.martial' : 'g1.wcat.simple'), w.kind === 'ranged' ? t('g1.wkind.ranged') : '',
    w.range ? `${t('g1.item.wRangeShort')} ${distText(w.range)}` : '', ...props, w.mastery ? propLabel(w.mastery) : '', w.magic ? `${w.magic > 0 ? '+' : '−'}${Math.abs(w.magic)}` : '',
  ].filter(Boolean).join(' · ');
}
/** Résumé d'une armure d'objet (« CA 16 · lourde · Force 13 · Discrétion : désavantage »). */
export function armorLine(a) {
  if (!a) return '';
  const ac = a.type === 'shield' ? `${t('w.perso.ac')} +${a.base}` : `${t('w.perso.ac')} ${a.base}${a.type === 'heavy' ? '' : a.maxDex !== undefined ? ` + ${t('g1.item.dexMax', { n: a.maxDex })}` : a.type === 'medium' ? ` + ${t('g1.item.dexMax', { n: 2 })}` : ` + ${termText('Dexterity', 'Dextérité')}`}`;
  return [ac, t('g1.armor.' + a.type), a.str ? t('g1.item.strReq', { n: a.str }) : '', a.stealth ? t('g1.item.stealthDis') : '', a.magic ? `${a.magic > 0 ? '+' : '−'}${Math.abs(a.magic)}` : ''].filter(Boolean).join(' · ');
}
/** Un objet peut-il s'équiper (arme, armure, objet magique, harmonisation ou effet « équipé ») ? */
export function equippable(it, bonuses = []) {
  return !!(it.weapon || it.armor || it.cat === 'magic' || it.attunement || it.equipped || bonuses.some((b) => b.itemId === it.id && b.requires?.equipped));
}
/** Pourquoi un bonus lié à un objet est inactif (texte), ou ''. */
export function inactiveWhy(b, s) {
  if (!b.itemId) return '';
  const it = (s.inventory || []).find((x) => x.id === b.itemId);
  if (!it || it.qty < 1) return t('g1.bon.why.missing');
  if (b.requires?.equipped && !it.equipped) return t('g1.bon.why.equipped');
  if (b.requires?.attuned && !(s.attuned || []).includes(it.id)) return t('g1.bon.why.attuned');
  return '';
}
function itemSheetBody(ctx, c, id) {
  const cur = fresh(ctx, c);
  const it = (cur?.sheet?.inventory || []).find((x) => x.id === id);
  if (!it) return `<p class="muted">${th('g1.item.gone')}</p>`;
  const s = cur.sheet;
  const own = cur.access === 'owner' && ctx.role !== 'guest';
  const attuned = (s.attuned || []).includes(it.id);
  const bonuses = (s.bonuses || []).filter((b) => b.itemId === it.id);
  const pills = [`<span class="pill line">${esc(catLabel(it.cat))}</span>`, it.rarity ? `<span class="pill">${th('g1.rarity.' + it.rarity)}</span>` : '',
    it.equipped ? `<span class="pill ok">${icon('check')}${th('g1.item.equippedPill')}</span>` : '', attuned ? `<span class="pill ok">${icon('spark')}${esc(termText('Attuned', 'Harmonisé'))}</span>` : it.attunement ? `<span class="pill warn">${th('g1.item.attunePill')}</span>` : ''].join('');
  const facts = [
    [t('espace.inv.qty'), `×${it.qty}`],
    it.weight !== undefined ? [t('g1.item.weightShort'), it.qty > 1 ? `${fmtWeight(it.weight, LANG())} · ${t('g1.item.total')} ${fmtWeight(it.weight * it.qty, LANG())}` : fmtWeight(it.weight, LANG())] : null,
    it.value !== undefined ? [t('g1.item.value'), valueText(it.value)] : null,
    it.weapon ? [t('g1.item.sec.weapon'), weaponLine(it.weapon)] : null,
    it.armor ? [t('g1.item.sec.armor'), armorLine(it.armor)] : null,
  ].filter(Boolean).map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('');
  const ch = it.charges ? `<div class="g1-charges" data-key="ch"><span><b>${th('g1.item.sec.charges')}</b> <b class="num">${it.charges.value}/${it.charges.max}</b> <small class="muted">${th(it.charges.reset === 'long' ? 'g1.item.reset.long' : 'g1.item.reset.manual')}</small></span>
    ${own ? `<span class="esp-stepper"><button type="button" class="iconbtn bordered" data-g1i="ch-use"${it.charges.value > 0 ? '' : ' disabled'} aria-label="${th('g1.item.chargeUse', { name: nameOf(it) })}">${icon('minus')}</button><button type="button" class="iconbtn bordered" data-g1i="ch-rec"${it.charges.value < it.charges.max ? '' : ' disabled'} aria-label="${th('g1.item.chargeRecover', { name: nameOf(it) })}">${icon('plus')}</button><button type="button" class="btn ghost sm" data-g1i="ch-reset"${it.charges.value < it.charges.max ? '' : ' disabled'}>${icon('restore')}<span>${th('g1.item.chargeResetShort')}</span></button></span>` : ''}</div>` : '';
  const eff = bonuses.length ? `<h3 class="g1-h3">${th('g1.item.sec.effects')}</h3><ul class="list g1-effs">${bonuses.map((b) => { const why = inactiveWhy(b, s); return `<li><span class="grow">${esc(targetText(b.target))} <b>${esc(bonusValueText(b, LANG()))}</b>${b.label ? ` <small class="muted">${esc(b.label)}</small>` : ''}</span>${why ? `<span class="pill line">${th('g1.bon.inactive')} : ${esc(why)}</span>` : `<span class="pill ok">${th('g1.bon.active')}</span>`}</li>`; }).join('')}</ul>` : '';
  const desc = it.desc ? `<div class="prose g1-desc">${md(it.desc)}</div>` : '';
  const entry = it.entryId ? `<p class="small"><a href="${esc(href({ cid: ctx.cid, view: 'wiki', id: it.entryId }))}" data-g1i="link">${icon('book')}<span>${th('g1.item.entryOpen')}</span></a></p>` : '';
  const acts = own ? `<div class="row g1-item-acts">
      ${equippable(it, s.bonuses || []) ? `<button type="button" class="btn${it.equipped ? '' : ' primary'}" data-g1i="equip" aria-pressed="${!!it.equipped}">${icon(it.equipped ? 'x' : 'check')}<span>${th(it.equipped ? 'g1.item.unequip' : 'g1.item.equip')}</span></button>` : ''}
      ${it.attunement || attuned || (it.cat === 'magic' && !it.rarity) ? `<button type="button" class="btn" data-g1i="attune" aria-pressed="${attuned}">${icon('spark')}<span>${esc(attuned ? t('g1.item.unattune') : t('g1.item.attune'))}</span></button>` : ''}
      ${ctx.role === 'player' && it.qty > 0 ? `<button type="button" class="btn" data-g1i="give">${icon('gift')}<span>${th('gift.giveShort')}</span></button>` : ''}
      <button type="button" class="btn" data-g1i="edit">${icon('edit')}<span>${th('g1.item.editShort')}</span></button>
      <button type="button" class="btn ghost danger" data-g1i="rm">${icon('trash')}<span>${th('espace.inv.remove')}</span></button></div>` : '';
  return `<div class="g1-itemview" data-key="iv-${esc(it.id)}"><p class="chips">${pills}</p>${it.note ? `<p class="small">${esc(it.note)}</p>` : ''}<dl class="esp-dl g1-facts">${facts}</dl>${ch}${eff}${desc}${entry}${acts}</div>`;
}
/** Fiche d'un objet du sac (feuille) : tout voir et tout faire au même endroit. */
export function itemSheet(ctx, c, id) {
  const it0 = (fresh(ctx, c)?.sheet?.inventory || []).find((x) => x.id === id);
  if (!it0) return null;
  const s = openSheet({ title: `${icon('bag')} ${esc(itemTermText(it0))}`, wide: true, cls: 'g1-itemsheet', body: itemSheetBody(ctx, c, id) });
  const redraw = () => s.setBody(itemSheetBody(ctx, c, id));
  s.el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-g1i]');
    if (!b || b.disabled) return;
    const k = b.dataset.g1i;
    const cur = fresh(ctx, c);
    const it = (cur.sheet.inventory || []).find((x) => x.id === id);
    if (!it) return;
    if (k === 'link') { s.close(null); return; }
    if (k === 'edit') { s.close(null); itemEditor(ctx, cur, it); return; }
    if (k === 'give') { s.close(null); giveItemFlow(ctx, cur, it); return; } // 2.4 (J4)
    if (k === 'rm') {
      if (!(await confirm(t('espace.inv.removeQ', { name: nameOf(it), n: it.qty }), { danger: true, ok: t('espace.inv.remove') }))) return;
      s.close(null);
      await act(ctx, cur, 'itemRemove', { id });
      return;
    }
    if (k === 'equip') { await act(ctx, cur, 'itemEquip', { id, on: !it.equipped }); setTimeout(() => dupWeaponWarn(ctx, c, id), 200); }
    if (k === 'attune') await act(ctx, cur, 'attune', { id, on: !(cur.sheet.attuned || []).includes(id) });
    if (k === 'ch-use') await act(ctx, cur, 'itemCharges', { id, op: 'use', n: 1 });
    if (k === 'ch-rec') await act(ctx, cur, 'itemCharges', { id, op: 'recover', n: 1 });
    if (k === 'ch-reset') await act(ctx, cur, 'itemCharges', { id, op: 'reset' });
    redraw();
  });
  return s;
}

// ------------------------------------------------------------ « Prendre » un objet de la campagne (fiche du wiki, butin)
/** Mes personnages avec une fiche (actifs d'abord), puis ceux hors Grimoire que la table tient (table-joueurs-2). */
const myCharsWithSheet = (ctx) => {
  const all = (store.get(charsKey(ctx))?.items || []).filter((x) => x.sheet && x.status !== 'dead');
  return [...all.filter((x) => x.mine && x.access === 'owner'), ...all.filter((x) => x.hors && x.canEdit)];
};
async function pickCharacter(ctx) {
  let list = myCharsWithSheet(ctx);
  if (!list.length) {
    try { const r = await api.get(charsKey(ctx)); store.set(charsKey(ctx), r); list = myCharsWithSheet(ctx); } catch (e) { list = []; }
  }
  if (!list.length) { toast(t('g1.take.noChar'), { type: 'warn' }); return null; }
  if (list.length === 1) return list[0];
  const active = list.find((x) => x.id === ctx.character?.id);
  const ordered = active ? [active, ...list.filter((x) => x !== active)] : list;
  const id = await choose(ctx, { title: t('g1.take.pickChar'), options: ordered.map((x, i) => [x.id, x.hors ? `${x.name} (${t('tj.hors.pill')})` : x.name, i === 0 ? 'primary' : '']) });
  return id ? list.find((x) => x.id === id) : null;
}
/** Confirme et ajoute au sac (quantité modifiable) ; args : arguments de itemAdd. */
async function takeConfirm(ctx, args, { max, loot = null } = {}) {
  const c = await pickCharacter(ctx);
  if (!c) return null;
  const summary = [catLabel(args.cat), args.rarity ? t('g1.rarity.' + args.rarity) : '', args.attunement ? t('g1.item.attunePill') : '', args.weapon ? weaponLine(args.weapon) : '', args.armor ? armorLine(args.armor) : '',
    args.charges ? `${t('g1.item.sec.charges')} ${args.charges.max}` : '', (args.bonuses || []).length ? t('g1.take.effects', { n: args.bonuses.length }) : ''].filter(Boolean).join(' · ');
  const v = await ctx.form({
    title: t('g1.take.title', { name: args.name }),
    intro: `<p>${esc(summary)}</p><p class="hint">${th('g1.take.intro', { name: c.name })}</p>`,
    fields: [{ id: 'qty', label: t('espace.inv.qty'), type: 'number', min: 1, max: max || 9999, value: args.qty || 1, required: true }],
    ok: t('g1.take.go'),
    validate: (x) => (Number.isInteger(x.qty) && x.qty >= 1 && (!max || x.qty <= max) ? '' : t('g1.err.qty')),
  });
  if (!v) return null;
  if (!loot) return act(ctx, fresh(ctx, c), 'itemAdd', { id: newItemId(), ...args, qty: v.qty }, { sound: 'ok' });
  // QA joueur J-36 : la prise est d'abord notée sur le butin (le serveur refuse si quelqu'un l'a déjà pris), puis l'objet
  // arrive dans le sac ; « Annuler » rend l'objet au butin
  let tk;
  try { tk = await api.post(ctx.path(`/loot/${encodeURIComponent(loot.id)}/take`), { i: Number(loot.i), qty: v.qty, characterId: c.id }, { queue: false }); } catch (e) { toast(e.message, { type: 'warn' }); store.invalidate(ctx.path('/entries')); return null; }
  const untake = () => api.post(ctx.path(`/loot/${encodeURIComponent(loot.id)}/untake`), { i: Number(loot.i), takeId: tk.take.id }, { queue: false }).finally(() => store.invalidate(ctx.path('/entries')));
  store.invalidate(ctx.path('/entries'));
  let res = null;
  try { res = await act(ctx, fresh(ctx, c), 'itemAdd', { id: newItemId(), ...args, qty: v.qty }, { sound: 'ok' }); } catch (e) { res = null; }
  if (!res) { await untake().catch(() => {}); return null; }
  extendLastUndo(untake);
  return res;
}
/** « Prendre » la fiche « objet » du wiki entryId (data-a="item-take" data-entry="…"). */
export async function takeEntryFlow(ctx, entryId, { qty } = {}) {
  let entry;
  try { entry = await api.get(ctx.path(`/entries/${encodeURIComponent(entryId)}`)); } catch (e) { toast(e.message, { type: 'error' }); return null; }
  return takeConfirm(ctx, itemFromEntry(entry, { qty }));
}
/** « Prendre » la ligne i du butin lootId (data-a="item-take" data-loot="…" data-i="…"). */
export async function takeLootFlow(ctx, lootId, i) {
  let loot;
  try { loot = await api.get(ctx.path(`/entries/${encodeURIComponent(lootId)}`)); } catch (e) { toast(e.message, { type: 'error' }); return null; }
  const row = loot?.data?.items?.[Number(i)];
  // J-36 : ce qui reste à prendre (le reste est déjà dans le sac de quelqu'un)
  const max = lootLeft(row);
  if (row && !max) { toast(t('q1.loot.allTaken', { name: row.name, who: lootTakers(row) }), { type: 'warn' }); return null; }
  const r = itemFromLoot(loot, i, { qty: Math.min(max, Math.max(1, Number(row?.qty) || 1)) });
  if (!r) { toast(t('g1.take.gone'), { type: 'warn' }); return null; }
  const where = { id: loot.id, i };
  if (r.fromLoot) {
    let entry;
    try { entry = await api.get(ctx.path(`/entries/${encodeURIComponent(r.entryId)}`)); } catch (e) { entry = null; }
    if (entry) return takeConfirm(ctx, itemFromEntry(entry, { qty: r.qty }), { max, loot: where });
    return takeConfirm(ctx, { name: row.name, qty: r.qty, cat: row.magic ? 'magic' : 'treasure', entryId: r.entryId }, { max, loot: where });
  }
  return takeConfirm(ctx, r, { max, loot: where });
}
/** Feuille « Depuis la campagne » (sac) : fiches « objet » du wiki et lignes de butin lisibles, avec « Prendre ». */
let takeSheet = null; // feuille « Depuis la campagne » ouverte : redessinée après une prise (J-36)
export async function campaignItemsFlow(ctx, c, s0 = null) {
  const s = s0 || openSheet({ title: `${icon('book')} ${th('g1.take.fromCampaign')}`, wide: true, body: '<span class="skel"></span><span class="skel"></span><span class="skel"></span>' });
  takeSheet = { s, c };
  let items = [], loots = [];
  try {
    const [a, b] = await Promise.all([api.get(ctx.path('/entries?type=item&limit=200&full=1')), api.get(ctx.path('/entries?type=loot&limit=100&full=1'))]);
    items = a.items || []; loots = (b.items || []).filter((l) => (l.data?.items || []).length);
  } catch (e) { s.setBody(`<p class="bad">${esc(e.message)}</p>`); return s; }
  const mine = new Set(((fresh(ctx, c)?.sheet?.inventory) || []).map((x) => x.entryId).filter(Boolean));
  const itemLi = (e) => { const a = itemFromEntry(e); return `<li data-key="ci-${esc(e.id)}"><span class="grow"><b>${esc(e.title)}</b>${a.rarity ? ` <span class="pill">${th('g1.rarity.' + a.rarity)}</span>` : ''}${a.attunement ? ` <span class="pill line">${th('g1.item.attunePill')}</span>` : ''}${mine.has(e.id) ? ` <span class="pill ok">${th('g1.take.inBag')}</span>` : ''}${e.excerpt ? `<br><span class="s">${esc(e.excerpt)}</span>` : ''}</span>
      <button type="button" class="btn sm primary" data-a="item-take" data-entry="${esc(e.id)}">${icon('plus')}<span>${th('g1.take.short')}</span></button></li>`; };
  // J-36 : « déjà pris par Tobin » ; une ligne entièrement prise ne se reprend plus
  const lootLi = (l) => (l.data.items || []).map((x, i) => (x && x.name ? `<li data-key="cl-${esc(l.id)}-${i}"><span class="grow"><b>${esc(x.name)}</b> ×${esc(x.qty || 1)}<br><span class="s">${esc(l.title)}</span>${lootTakers(x) ? `<br><span class="s q1-takenby">${th('q1.loot.takenBy', { who: lootTakers(x) })}</span>` : ''}</span>
      ${lootLeft(x) > 0 ? `<button type="button" class="btn sm" data-a="item-take" data-loot="${esc(l.id)}" data-i="${i}">${icon('plus')}<span>${th('g1.take.short')}</span></button>` : `<span class="pill ok q1-taken">${icon('check')}${th('q1.loot.takenShort')}</span>`}</li>` : '')).join('');
  s.setBody(`<p class="muted">${th('g1.take.pickIntro')}</p>
    <h3 class="g1-h3">${th('g1.take.wiki')}</h3>${items.length ? `<ul class="list g1-takelist">${items.map(itemLi).join('')}</ul>` : `<p class="muted small">${th('g1.take.noWiki')}</p>`}
    <h3 class="g1-h3">${th('g1.take.loot')}</h3>${loots.length ? `<ul class="list g1-takelist">${loots.map(lootLi).join('')}</ul>` : `<p class="muted small">${th('g1.take.noLoot')}</p>`}`);
  return s;
}

// ------------------------------------------------------------ bonus du joueur
/** Éditeur d'un bonus du joueur (cible, valeur, libellé, source, objet lié et condition, note). b : bonus existant. */
export function bonusEditor(ctx, c, b = null) {
  const cur = fresh(ctx, c);
  if (!cur?.sheet || b?.source === 'gm') return null;
  const inv = cur.sheet.inventory || [];
  const src = b?.source && b.source !== 'gm' ? b.source : 'other';
  const body = `<form class="form one g1-bonusform" novalidate>
    ${field('g1bn-t', t('g1.b.target'), targetSelect('g1bn-t', 'target', b?.target || 'ac'))}
    <div class="field g1-bval"${String(b?.target || '').startsWith('resist.') ? ' hidden' : ''}><label for="g1bn-v">${th('g1.b.value')}</label>${inp('g1bn-v', 'value', b ? b.value : '', ' maxlength="12" placeholder="+1" aria-describedby="g1bn-vh" autofocus')}<p class="hint" id="g1bn-vh">${th('g1.b.valueHint')}</p></div>
    ${field('g1bn-l', t('g1.b.label'), inp('g1bn-l', 'label', b?.label || '', ` maxlength="80" placeholder="${esc(t('g1.b.labelPh'))}"`))}
    <fieldset class="field"><legend>${th('g1.bon.source')}</legend><div class="seg">${['item', 'feat', 'other'].map((x) => `<label><input type="radio" name="source" value="${x}"${src === x ? ' checked' : ''}><span>${th('g1.src.' + x)}</span></label>`).join('')}</div></fieldset>
    ${field('g1bn-i', t('g1.bon.item'), `<select id="g1bn-i" name="itemId">${opt('', t('g1.item.srdNone'), b?.itemId || '')}${inv.map((x) => opt(x.id, nameOf(x), b?.itemId || '')).join('')}</select>`)}
    ${field('g1bn-w', t('g1.b.when'), `<select id="g1bn-w" name="when">${WHEN.map((w) => opt(w, t('g1.when.' + w), b ? bonusWhen(b) : 'equipped')).join('')}</select>`, t('g1.bon.whenHint'))}
    <div class="field"><label for="g1bn-n">${th('g1.bon.note')}</label><textarea id="g1bn-n" name="note" rows="2" maxlength="400">${esc(b?.note || '')}</textarea></div>
    <p class="hint">${th('g1.bon.rule')}</p><div class="form-err" role="alert"></div><button type="submit" hidden></button></form>`;
  const s = openSheet({
    title: `${icon('plus')} ${th(b ? 'g1.bon.editTitle' : 'g1.bon.addTitle')}`, body,
    foot: `${b ? `<button type="button" class="btn ghost danger" data-del>${icon('trash')}<span>${th('g1.bon.del')}</span></button>` : ''}<button type="button" class="btn ghost" data-close>${th('ui.cancel')}</button><button type="button" class="btn primary" data-ok>${th('ui.save')}</button>`,
  });
  const f = s.el.querySelector('form');
  const F = (n) => f.querySelector(`[name="${n}"]`);
  const sync = () => { const res = F('target').value.startsWith('resist.'); f.querySelector('.g1-bval').hidden = res; F('when').closest('.field').hidden = !F('itemId').value; };
  sync();
  f.addEventListener('change', (ev) => { if (ev.target.name === 'target' || ev.target.name === 'itemId') sync(); if (ev.target.name === 'itemId' && ev.target.value) { const r = f.querySelector('input[name="source"][value="item"]'); if (r) r.checked = true; } });
  const submit = async () => {
    const target = F('target').value;
    const res = target.startsWith('resist.');
    const raw = String(F('value')?.value || '').replace(/\s+/g, '');
    let value = 1;
    if (!res) {
      if (target === 'damage' && /^\+?\d*d\d+$/i.test(raw)) value = raw.replace(/^\+/, '').toLowerCase();
      else { value = Number(raw.replace(',', '.').replace('−', '-')); if (!Number.isInteger(value) || value === 0) { f.querySelector('.form-err').textContent = t('g1.err.bonus'); F('value').focus(); return; } }
    }
    const itemId = F('itemId').value;
    const when = F('when').value;
    const requires = !itemId ? {} : when === 'equipped' ? { equipped: true } : when === 'attuned' ? { attuned: true } : when === 'both' ? { equipped: true, attuned: true } : {};
    const source = f.querySelector('input[name="source"]:checked')?.value || 'other';
    s.close(true);
    await act(ctx, fresh(ctx, c), 'bonus', { op: b ? 'edit' : 'add', ...(b ? { id: b.id } : {}), target, value, label: F('label').value.trim(), source, note: F('note').value.trim(), itemId, requires });
  };
  s.el.querySelector('[data-ok]').onclick = submit;
  f.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  const del = s.el.querySelector('[data-del]');
  if (del) del.onclick = async () => { s.close(true); await act(ctx, fresh(ctx, c), 'bonus', { op: 'remove', id: b.id }); };
  return s;
}
/** Ancien bonus 1.x (acBonus, initBonus) → bonus sourcé (libellé et source demandés). */
export async function convertLegacyBonus(ctx, c, id) {
  const v = await ctx.form({
    title: t('g1.bon.convertTitle'), intro: `<p class="hint">${th('g1.bon.convertIntro')}</p>`,
    fields: [{ id: 'label', label: t('g1.b.label'), maxlength: 80, autofocus: true, placeholder: t('g1.b.labelPh') }, { id: 'source', label: t('g1.bon.source'), type: 'seg', value: 'other', options: ['item', 'feat', 'other'].map((x) => [x, t('g1.src.' + x)]) }],
    ok: t('g1.bon.convert'),
  });
  if (!v) return null;
  return act(ctx, fresh(ctx, c), 'bonus', { id, label: v.label, source: v.source || 'other' });
}

// ------------------------------------------------------------ détail des calculs
const EXPLAIN_KEYS = (d) => ['ac', 'speed', 'init', 'hpMax', ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map((a) => `save.${a}`), ...(d.spellcasting?.length ? ['spellDc', 'spellAttack'] : [])];
export function explainLabel(key) {
  if (key === 'ac') return termText('Armor Class', 'Classe d’armure');
  if (key === 'speed') return termText('Speed', 'Vitesse');
  if (key === 'init') return termText('Initiative', 'Initiative');
  if (key === 'hpMax') return termText('Hit Point maximum', 'PV maximum');
  if (key === 'spellDc') return termText('Spell Save DC', 'DD de sauvegarde des sorts');
  if (key === 'spellAttack') return termText('Spell Attack', 'Attaque de sort');
  return targetText(key);
}
const shownTotal = (key, total) => {
  if (key === 'speed') return dist(total); // J-08 : unités du compte
  if (signedKey(key)) return `${total >= 0 ? '+' : '−'}${Math.abs(total)}`;
  return String(total);
};
/** HTML du détail d'un calcul (une valeur). */
export function explainBlock(d, key, lang = LANG()) {
  const r = explainRows(d, key, lang);
  if (!r) return '';
  // J-26 : une part de modificateur (initiative, sauvegarde, attaque de sort) est toujours signée ; la base d'un total
  // (CA 10, vitesse, PV, DD 8) ne l'est pas. J-08 : la vitesse suit les unités du compte.
  const val = (p) => `${p.value < 0 ? '−' : p.kind === 'base' && !signedKey(key) ? '' : '+'}${key === 'speed' ? distNum(Math.abs(p.value), { lang }) : Math.abs(p.value)}`;
  return `<section class="g1-ex" id="g1-ex-${esc(key.replace('.', '-'))}" data-key="ex-${esc(key)}"><h3><span>${esc(explainLabel(key))}</span> <b class="num">${esc(shownTotal(key, r.total))}</b></h3>
    <ul class="g1-ex-parts">${r.parts.filter((p) => p.value !== 0 || p.kind === 'base').map((p) => `<li><b class="num">${esc(val(p))}</b><span>${esc(lang === 'en' ? p.en || p.fr : p.fr || p.en)}</span>${p.source === 'gm' ? `<span class="pill line">${th('g1.src.gm')}</span>` : ''}</li>`).join('')}</ul>
    <p class="small muted g1-ex-line">${esc(r.line)}</p></section>`;
}
/** Feuille « Détail des calculs » (CA, vitesse, initiative, PV max, sauvegardes, sorts) ; focus : la valeur touchée. */
export function explainFlow(ctx, c, focus = 'ac') {
  const cur = fresh(ctx, c);
  if (!cur?.sheet) return null;
  const d = derive(cur.sheet);
  const keys = EXPLAIN_KEYS(d);
  const first = keys.includes(focus) ? focus : 'ac';
  const order = [first, ...keys.filter((k) => k !== first)];
  const s = openSheet({
    title: `${icon('sliders')} ${th('g1.ex.title')}`, wide: true, cls: 'g1-exsheet',
    body: `<p class="muted">${th('g1.ex.intro')}</p>${order.map((k, i) => (i === 1 ? `<h3 class="g1-h3 g1-ex-others">${th('g1.ex.others')}</h3>` : '') + explainBlock(d, k)).join('')}`,
  });
  return s;
}

// ------------------------------------------------------------ réserves (R8)
/** Une réserve en jauge (fiche, « Mon espace », module) : icône, nom, jauge, valeur/plafond, humeur, −/+. */
export function stockRowHtml(ctx, c, r, { compact = false, key } = {}) {
  const own = c.access === 'owner' && ctx.role !== 'guest';
  const g = stockGauge(r);
  // J-29 : une réserve porte le nom que le joueur lui a donné (« Pain »), pas un terme de jeu bilingue (« Bread (Pain) »)
  const name = ctx.lang === 'en' ? r.en || r.fr : r.fr || r.en;
  return `<div class="g1-stock${compact ? ' compact' : ''}${g.empty ? ' empty' : ''}" data-key="${esc(key || `st-${r.id}`)}">
    <button type="button" class="g1-stock-n" data-a="g1-stock-edit" data-char="${esc(c.id)}" data-id="${esc(r.id)}"${own ? '' : ' disabled'} aria-label="${th('g1.stock.editTitle', { name })}">${r.icon ? `<span class="g1-stock-i" aria-hidden="true">${P[r.icon] ? icon(r.icon) : esc(r.icon)}</span>` : ''}<b>${esc(name)}</b></button>
    <span class="g1-gauge${g.over ? ' over' : ''}" role="meter" aria-label="${th('g1.stock.gauge', { name, n: r.value, max: r.max })}" aria-valuemin="0" aria-valuemax="${r.max}" aria-valuenow="${Math.min(r.value, r.max)}"><i style="width:${g.pct}%"></i></span>
    <span class="esp-stepper"><button type="button" class="iconbtn bordered${compact ? ' sm' : ''}" data-a="g1-stock" data-char="${esc(c.id)}" data-id="${esc(r.id)}" data-d="-1"${own && r.value > 0 ? '' : ' disabled'} aria-label="${th('g1.stock.less', { name })}">${icon('minus')}</button><b class="num">${r.value}<small>/${r.max}</small></b><button type="button" class="iconbtn bordered${compact ? ' sm' : ''}" data-a="g1-stock" data-char="${esc(c.id)}" data-id="${esc(r.id)}" data-d="1"${own ? '' : ' disabled'} aria-label="${th('g1.stock.more', { name })}">${icon('plus')}</button></span>
    ${r.mood && !compact ? `<p class="g1-mood small">${esc(r.mood)}</p>` : ''}</div>`;
}
/** Création ou réglage d'une réserve : nom, icône, plafond de la jauge, quantité, humeurs à 0, à 1, sinon. */
export async function stockFlow(ctx, c, id = null) {
  const cur = fresh(ctx, c);
  if (!cur?.sheet) return null;
  const r = id ? cur.sheet.resources?.[id] : null;
  const fields = [
    ...(r ? [] : [{ id: 'name', label: t('g1.stock.name'), required: true, autofocus: true, maxlength: 60, placeholder: t('g1.stock.namePh') }]),
    { id: 'icon', label: t('g1.stock.icon'), maxlength: 4, value: r?.icon || '', hint: t('g1.stock.iconHint') },
    { id: 'max', label: t('g1.stock.max'), type: 'number', min: 1, max: 999, value: r?.max ?? 6, required: true, hint: t('g1.stock.maxHint') },
    { id: 'value', label: t('g1.stock.value'), type: 'number', min: 0, max: 9999, value: r ? r.value : 6, required: true },
    { id: 'zero', label: t('g1.stock.mood0'), maxlength: 200, value: r?.moods?.zero || '', placeholder: t('g1.stock.mood0Ph') },
    { id: 'one', label: t('g1.stock.mood1'), maxlength: 200, value: r?.moods?.one || '', placeholder: t('g1.stock.mood1Ph') },
    { id: 'other', label: t('g1.stock.moodN'), maxlength: 200, value: r?.moods?.other || '', placeholder: t('g1.stock.moodNPh') },
  ];
  const name = r ? termText(r.nameEn || r.name, r.name) : '';
  const v = await ctx.form({
    title: r ? t('g1.stock.editTitle', { name }) : t('g1.stock.addTitle'), fields, ok: t(r ? 'ui.save' : 'dash.add'),
    intro: `<p class="hint">${th('g1.stock.intro')}</p>`,
    validate: (x) => (Number.isInteger(x.max) && x.max >= 1 && Number.isInteger(x.value) && x.value >= 0 ? '' : t('g1.err.stock')),
    onMount: r ? (s) => { s.el.querySelector('.sheet-f')?.insertAdjacentHTML('afterbegin', `<button type="button" class="btn ghost danger" data-g1-del>${icon('trash')}<span>${th('g1.stock.delete')}</span></button>`); s.el.querySelector('[data-g1-del]').onclick = () => { s.close(null); deleteStock(ctx, c, id); }; } : undefined,
  });
  if (!v) return null;
  const moods = { zero: v.zero, one: v.one, other: v.other };
  if (r) return act(ctx, fresh(ctx, c), 'setResource', { id, max: v.max, value: v.value, icon: v.icon, moods });
  return act(ctx, fresh(ctx, c), 'setResource', { name: v.name, kind: 'stock', max: v.max, value: v.value, icon: v.icon, moods }, { sound: 'ok' });
}
async function deleteStock(ctx, c, id) {
  const cur = fresh(ctx, c);
  const r = cur?.sheet?.resources?.[id];
  if (!r) return null;
  const name = r.nameEn && r.nameEn !== r.name ? termText(r.nameEn, r.name) : r.name;
  if (!(await confirm(t('g1.stock.deleteQ', { name }), { danger: true, ok: t('g1.stock.delete') }))) return null;
  const resources = { ...cur.sheet.resources };
  delete resources[id];
  return saveSheet(ctx, cur, { ...cur.sheet, resources }, t('g1.stock.deleted', { name }));
}

// ------------------------------------------------------------ aptitudes en un geste (R9)
/** Aptitudes dont l'effet lance des dés (le joueur peut saisir ses dés physiques). */
const ROLLS = new Set(['second-wind', 'uncanny-metabolism', 'wholeness-of-body', 'divine-spark', 'tireless', 'deflect-redirect']);
/**
 * Utilise une aptitude (action feature) : demande ce que le SRD laisse au joueur (points d'Imposition des mains,
 * cible, soin ou dégâts, forme, version sans point, déclencheur) et, en dés physiques, les valeurs lues sur la table.
 */
export async function featureFlow(ctx, c, id, o = {}) {
  const cur = fresh(ctx, c);
  if (!cur?.sheet) return null;
  const d = derive(cur.sheet);
  const f = (d.features || []).find((x) => x.id === id);
  if (!f) return null;
  const name = termText(f.en, f.fr);
  const fields = [];
  const args = { id };
  if (id === 'lay-on-hands') {
    const left = f.uses?.value ?? 0;
    fields.push({ id: 'cure', label: t('g1.feat.layCure'), type: 'checkbox' }, { id: 'n', label: t('g1.feat.layN', { n: left }), type: 'number', min: 1, max: Math.max(1, left), value: Math.min(5, Math.max(1, left)) },
      { id: 'target', label: t('g1.feat.target'), type: 'seg', value: 'self', options: [['self', t('g1.target.self')], ['other', t('g1.target.other')]] });
  }
  if (id === 'divine-spark') fields.push({ id: 'mode', label: t('g1.feat.mode'), type: 'seg', value: 'heal', options: [['heal', t('g1.mode.heal')], ['harm', t('g1.mode.harm')]] }, { id: 'target', label: t('g1.feat.target'), type: 'seg', value: 'other', options: [['self', t('g1.target.self')], ['other', t('g1.target.other')]] });
  // Forme sauvage (2.5, J3) : avec des formes connues sur la fiche, la forme se choisit dans la liste (sa carte suit l'effet)
  const knownForms = id === 'wild-shape' && (cur.sheet.creatures || []).some((x) => x.kind === 'wildshape');
  if (knownForms) { const extra = await wildShapeArgs(ctx, cur); if (extra === null) return null; Object.assign(args, extra); }
  if (id === 'wild-shape' && !knownForms) fields.push({ id: 'form', label: t('g1.feat.form'), maxlength: 60 });
  if (o.noFocus) args.focus = false;
  // Sorcellerie incarnée (ensorceleur 7, chantier R2 / N28) : plus d'utilisation, coût de remplacement sur confirmation
  if (f.alt && f.uses && f.uses.value < f.cost) {
    if (!(await confirm(t('g2.feat.altQ', { name, alt: termText(f.alt.en, f.alt.fr), n: f.alt.cost }), { ok: t('g2.feat.altOk', { n: f.alt.cost }) }))) return null;
    args.points = true;
  }
  const dice = ROLLS.has(id) || (id === 'patient-defense' && !o.noFocus && (cur.sheet.classes || []).some((e) => e.id === 'monk' && e.level >= 10));
  if (dice && physical(ctx)) fields.push({ id: 'given', label: t('g1.feat.physical'), maxlength: 40, hint: t('g1.feat.physicalHint'), placeholder: '7' });
  let intro = '';
  if (f.trigger === 'initiative') intro = t('g1.feat.initQ');
  else if (f.trigger === 'hit') intro = t('g1.feat.hitQ');
  if (fields.length || intro) {
    const v = await ctx.form({ title: name, intro: intro ? `<p class="lead">${esc(intro)}</p>` : '', fields: fields.length ? fields : [], ok: t('g1.feat.go'),
      validate: (x) => (x.given && !/^\s*\d+(\s*[,; ]\s*\d+)*\s*$/.test(x.given) ? t('g1.err.given') : '') });
    if (!v) return null;
    if (id === 'lay-on-hands') { if (v.cure) args.cure = true; else args.n = v.n; args.target = v.target || 'self'; }
    if (id === 'divine-spark') { args.mode = v.mode || 'heal'; args.target = v.target || 'other'; }
    if (id === 'wild-shape' && v.form) args.form = v.form;
    if (v.given) args.given = String(v.given).split(/[,; ]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (f.trigger === 'initiative') args.atInitiative = true;
  }
  return act(ctx, fresh(ctx, c), 'feature', args, { sound: 'ok' });
}

// ------------------------------------------------------------ branchements (actions globales : fiche, sac, Mon espace, modules)
registerGlobalActions({
  /** « Prendre » : fiche « objet » du wiki (data-entry) ou ligne de butin (data-loot, data-i) → sac, avec entryId. */
  'item-take': async (el, ctx) => {
    const res = await (el.dataset.loot ? takeLootFlow(ctx, el.dataset.loot, el.dataset.i) : el.dataset.entry ? takeEntryFlow(ctx, el.dataset.entry) : null);
    // J-36 : la liste « Depuis la campagne » restée ouverte montre tout de suite « Pris par … »
    if (takeSheet && takeSheet.s.el?.isConnected && takeSheet.s.el.open && el.closest('dialog') === takeSheet.s.el) campaignItemsFlow(ctx, takeSheet.c, takeSheet.s);
    return res;
  },
  'g1-take-pick': (el, ctx) => campaignItemsFlow(ctx, charOfEl(ctx, el)),
  'g1-item-new': (el, ctx) => itemEditor(ctx, charOfEl(ctx, el)),
  'g1-item-open': (el, ctx) => itemSheet(ctx, charOfEl(ctx, el), el.dataset.id),
  'g1-item-edit': (el, ctx) => { const c = charOfEl(ctx, el); const it = (c?.sheet?.inventory || []).find((x) => x.id === el.dataset.id); if (it) itemEditor(ctx, c, it); },
  'g1-item-equip': async (el, ctx) => { const c = charOfEl(ctx, el); const it = (c?.sheet?.inventory || []).find((x) => x.id === el.dataset.id); if (!it) return; await act(ctx, c, 'itemEquip', { id: it.id, on: !it.equipped }); setTimeout(() => dupWeaponWarn(ctx, c, it.id), 200); },
  'g1-item-charge': (el, ctx) => act(ctx, charOfEl(ctx, el), 'itemCharges', { id: el.dataset.id, op: el.dataset.op || 'use', n: 1 }),
  'g1-bonus-add': (el, ctx) => bonusEditor(ctx, charOfEl(ctx, el)),
  'g1-bonus-edit': (el, ctx) => { const c = charOfEl(ctx, el); const b = (c?.sheet?.bonuses || []).find((x) => x.id === el.dataset.id); if (b) bonusEditor(ctx, c, b); },
  'g1-bonus-convert': (el, ctx) => convertLegacyBonus(ctx, charOfEl(ctx, el), el.dataset.id),
  'g1-explain': (el, ctx) => explainFlow(ctx, charOfEl(ctx, el), el.dataset.k),
  'g1-stock': (el, ctx) => act(ctx, charOfEl(ctx, el), 'stock', { id: el.dataset.id, delta: Number(el.dataset.d) || 1 }),
  'g1-stock-add': (el, ctx) => stockFlow(ctx, charOfEl(ctx, el)),
  'g1-stock-edit': (el, ctx) => stockFlow(ctx, charOfEl(ctx, el), el.dataset.id),
  'g1-feat': (el, ctx) => featureFlow(ctx, charOfEl(ctx, el), el.dataset.id, { noFocus: el.dataset.nofocus === '1' }),
  'g1-open-bag': (el, ctx) => { const c = charOfEl(ctx, el); go(href({ cid: ctx.cid, view: 'sac', id: c?.id })); },
  // J-15 : l'armure de l'ancienne fiche devient un objet du sac équipé (un geste, annulable)
  'q1-armor-link': (el, ctx) => act(ctx, charOfEl(ctx, el), 'armorLink', {}),
});
