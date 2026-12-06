/* Objets maison de la campagne (2.0, chantier H) : fiche « objet » (type 'item') du wiki STRUCTURÉE.
   data.item = { cat, type, rarity, attunement, attunementNote, weight, value, charges: { max, reset, note },
                 weapon: { die, versatile, dmgType, props[], category, kind, range, mastery, magic },
                 armor: { type, base, maxDex, magic, str, stealth }, bonuses: [{ target, value, label, requires }] }
   (mêmes noms que les objets v2 du sac, shared/rules/items.js normItemV2 ; accord avec G1 qui fait « Prendre ») ;
   data.nameEn : nom anglais facultatif ; la description est le texte de la fiche (Markdown) ; l'image est le portrait
   crédité du wiki (chantier E). Tout champ est facultatif : une fiche « objet » 1.x s'ouvre et s'affiche comme avant.
   Aucune mécanique hors de ce que le MJ déclare : l'objet ne fait que ce que sa fiche dit, et ses effets ne
   s'appliquent qu'une fois dans le sac d'un personnage (équipé / harmonisé selon les conditions déclarées).
   « Donner » (MJ) : ajoute l'objet à un butin (ligne avec entryId) ou révèle la fiche au groupe.
   « Prendre » : bouton data-a="item-take" data-entry="<id>" (action de G1 : l'objet arrive dans le sac avec entryId). */
import { esc, uid } from '../core/util.js';
import { fieldHtml } from '../core/dom.js';
import { DAMAGE_TYPES, WEAPON_PROPERTIES, SKILLS } from '../../../shared/i18n-terms.js';
import { bonusTargets, targetName, effectValue } from './_marches-logic.js';
import { confirmGroupPublish } from '../core/publish.js';
import { moduleOn } from '../core/modules.js';

export const RARITIES = [['common', 'Common', 'Courant'], ['uncommon', 'Uncommon', 'Peu courant'], ['rare', 'Rare', 'Rare'], ['very-rare', 'Very Rare', 'Très rare'], ['legendary', 'Legendary', 'Légendaire'], ['artifact', 'Artifact', 'Artefact'], ['varies', 'Varies', 'Variable']];
/** Catégories d'objets magiques du SRD 5.2.1 (« Magic Items », p. 204). */
export const MAGIC_TYPES = [['armor', 'Armor', 'Armure'], ['potion', 'Potion', 'Potion'], ['ring', 'Ring', 'Anneau'], ['rod', 'Rod', 'Sceptre'], ['scroll', 'Scroll', 'Parchemin'], ['staff', 'Staff', 'Bâton'], ['wand', 'Wand', 'Baguette'], ['weapon', 'Weapon', 'Arme'], ['wondrous', 'Wondrous Item', 'Objet merveilleux']];
const ARMOR_TYPES = [['light', 'Light Armor', 'Armure légère'], ['medium', 'Medium Armor', 'Armure intermédiaire'], ['heavy', 'Heavy Armor', 'Armure lourde'], ['shield', 'Shield', 'Bouclier']];
const PROPS = ['ammunition', 'finesse', 'heavy', 'light', 'loading', 'reach', 'thrown', 'two-handed', 'versatile'];
const MASTERIES = ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex'];
const CATS = ['magic', 'weapon', 'armor', 'consumable', 'gear', 'tool', 'treasure', 'quest', 'misc'];
const RESETS = ['manual', 'long'];
const MAX_BONUSES = 8;

const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const int = (v) => { const n = num(v); return n === null ? null : Math.trunc(n); };
const term = (list, id) => list.find((x) => x[0] === id || x.id === id);
const W = (id) => WEAPON_PROPERTIES.find((x) => x.id === id);

/** Données structurées d'une fiche « objet » (lecture tolérante : champs dans data.item ou à plat dans data). */
export function itemOf(entry) {
  const d = entry?.data || {};
  const src = d.item && typeof d.item === 'object' && !Array.isArray(d.item) ? d.item : d;
  const it = {};
  if (CATS.includes(src.cat)) it.cat = src.cat;
  if (MAGIC_TYPES.some(([k]) => k === src.type)) it.type = src.type;
  if (RARITIES.some(([k]) => k === src.rarity)) it.rarity = src.rarity;
  if (src.attunement === true) { it.attunement = true; if (src.attunementNote) it.attunementNote = String(src.attunementNote).slice(0, 120); }
  if (num(src.weight) !== null && num(src.weight) >= 0) it.weight = num(src.weight);
  if (num(src.value) !== null && num(src.value) >= 0) it.value = num(src.value);
  const ch = src.charges;
  if (ch && typeof ch === 'object' && int(ch.max) > 0) it.charges = { max: Math.min(999, int(ch.max)), reset: ch.reset === 'long' ? 'long' : 'manual', ...(ch.note ? { note: String(ch.note).slice(0, 120) } : {}) };
  const w = src.weapon;
  if (w && typeof w === 'object' && (w.die || w.dmgType || (Array.isArray(w.props) && w.props.length) || w.magic)) {
    it.weapon = {
      ...(w.die ? { die: String(w.die).slice(0, 20) } : {}), ...(w.versatile ? { versatile: String(w.versatile).slice(0, 20) } : {}),
      ...(DAMAGE_TYPES.some((x) => x.id === w.dmgType) ? { dmgType: w.dmgType } : {}),
      props: (Array.isArray(w.props) ? w.props : []).filter((p) => PROPS.includes(p)),
      ...(['simple', 'martial'].includes(w.category) ? { category: w.category } : {}), ...(['melee', 'ranged'].includes(w.kind) ? { kind: w.kind } : {}),
      ...(w.range ? { range: String(w.range).slice(0, 20) } : {}), ...(MASTERIES.includes(w.mastery) ? { mastery: w.mastery } : {}),
      ...(int(w.magic) ? { magic: Math.max(-10, Math.min(10, int(w.magic))) } : {}),
    };
  }
  const a = src.armor;
  if (a && typeof a === 'object' && ARMOR_TYPES.some(([k]) => k === a.type)) {
    it.armor = { type: a.type, base: Math.max(0, Math.min(30, int(a.base) ?? (a.type === 'shield' ? 2 : 10))),
      ...(int(a.maxDex) !== null && a.type === 'medium' ? { maxDex: Math.max(0, Math.min(10, int(a.maxDex))) } : {}),
      ...(int(a.magic) ? { magic: Math.max(-10, Math.min(10, int(a.magic))) } : {}), ...(int(a.str) > 0 ? { str: Math.min(30, int(a.str)) } : {}),
      ...(a.stealth === true ? { stealth: true } : {}) };
  }
  const bs = (Array.isArray(src.bonuses) ? src.bonuses : []).filter((b) => b && b.target && int(b.value)).slice(0, MAX_BONUSES)
    .map((b) => ({ target: String(b.target), value: int(b.value), ...(b.label ? { label: String(b.label).slice(0, 80) } : {}), ...(b.requires?.attuned ? { requires: { attuned: true } } : b.requires?.equipped ? { requires: { equipped: true } } : {}) }));
  if (bs.length) it.bonuses = bs;
  return it;
}
export const hasItemData = (it) => Object.keys(it || {}).length > 0;

const tt = (ctx, en, fr) => ctx.termText(en, fr);
const rarityName = (ctx, id) => { const r = term(RARITIES, id); return r ? tt(ctx, r[1], r[2]) : ''; };
const typeName = (ctx, id) => { const r = term(MAGIC_TYPES, id); return r ? tt(ctx, r[1], r[2]) : ''; };
const sgn = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
const itemTargets = () => bonusTargets('item', { skills: SKILLS, damageTypes: DAMAGE_TYPES });

/** Ligne de présentation à la manière du SRD : « Objet merveilleux, rare (harmonisation requise) ». */
export function itemLine(ctx, it) {
  const parts = [];
  const head = it.type ? typeName(ctx, it.type) : it.cat ? ctx.t('marches.item.cat.' + it.cat) : '';
  const rar = it.rarity ? rarityName(ctx, it.rarity) : '';
  const first = [head, rar ? (head ? rar.toLowerCase() : rar) : ''].filter(Boolean).join(', ');
  if (first) parts.push(first);
  if (it.attunement) parts.push(`(${it.attunementNote ? ctx.t('marches.item.attuneBy', { who: it.attunementNote }) : ctx.t('marches.item.attuneReq')})`);
  return parts.join(' ');
}
/** Dégâts d'une arme déclarée : « 1d8 (1d10 à deux mains) tranchant, +1 ». */
function weaponText(ctx, w) {
  const dt = w.dmgType ? DAMAGE_TYPES.find((x) => x.id === w.dmgType) : null;
  const dmg = [w.die ? `${w.die}${w.magic ? sgn(w.magic) : ''}` : '', w.versatile ? ctx.t('marches.item.versatileDie', { die: w.versatile }) : '', dt ? tt(ctx, dt.en, dt.fr).toLowerCase() : ''].filter(Boolean).join(' ');
  return dmg;
}

/** Lignes [libellé, html] des caractéristiques déclarées (affichage de la fiche). */
export function itemRows(ctx, entry) {
  const it = itemOf(entry);
  const rows = [];
  const add = (k, html) => { if (html) rows.push([ctx.t(k), html]); };
  if (entry?.data?.nameEn && ctx.lang !== 'en') add('marches.item.nameEn', esc(entry.data.nameEn));
  add('marches.item.kind', esc(itemLine(ctx, it)));
  if (it.charges) add('marches.item.charges', esc(`${it.charges.max} · ${ctx.t('marches.item.reset.' + it.charges.reset)}${it.charges.note ? ` · ${it.charges.note}` : ''}`));
  if (it.weapon) {
    const w = it.weapon;
    const cat = [w.category ? ctx.t('marches.item.wcat.' + w.category) : '', w.kind ? ctx.t('marches.item.wkind.' + w.kind) : ''].filter(Boolean).join(', ');
    add('marches.item.weapon', esc([cat, weaponText(ctx, w), w.magic && !w.die ? ctx.t('marches.item.magicBonus', { n: sgn(w.magic) }) : ''].filter(Boolean).join(' · ')));
    if (w.props?.length || w.range) add('marches.item.props', esc([...w.props.map((p) => { const x = W(p); return x ? tt(ctx, x.en, x.fr) : p; }), w.range ? ctx.t('marches.item.rangeOf', { r: w.range }) : ''].filter(Boolean).join(', ')));
    if (w.mastery) { const m = W(w.mastery); add('marches.item.mastery', esc(m ? tt(ctx, m.en, m.fr) : w.mastery)); }
  }
  if (it.armor) {
    const a = it.armor; const at = term(ARMOR_TYPES, a.type);
    const ac = a.type === 'shield' ? ctx.t('marches.item.acShield', { n: a.base + (a.magic || 0) }) : ctx.t(a.type === 'heavy' ? 'marches.item.acHeavy' : a.type === 'medium' ? 'marches.item.acMedium' : 'marches.item.acLight', { n: a.base + (a.magic || 0), max: a.maxDex ?? 2 });
    add('marches.item.armor', esc([at ? tt(ctx, at[1], at[2]) : '', ac, a.str ? ctx.t('marches.item.strReq', { n: a.str }) : '', a.stealth ? ctx.t('marches.item.stealthDis') : ''].filter(Boolean).join(' · ')));
  }
  if (it.bonuses?.length) {
    const list = itemTargets();
    add('marches.item.effects', it.bonuses.map((b) => { const n = targetName(b.target, list); return `${esc(tt(ctx, n.en, n.fr))} ${esc(/^resist\./.test(b.target) ? '' : typeof b.value === 'number' ? effectValue(b.target, b.value, ctx.lang) : sgn(b.value))}${b.requires ? ` <span class="muted">(${esc(ctx.t(b.requires.attuned ? 'marches.item.ifAttuned' : 'marches.item.ifEquipped'))})</span>` : ''}`.trim(); }).join(' · '));
  }
  if (it.weight != null) add('marches.item.weight', esc(ctx.t('marches.item.lb', { n: ctx.fmtNum(it.weight) })));
  if (it.value != null) add('marches.item.value', esc(ctx.t('marches.item.gp', { n: ctx.fmtNum(it.value) })));
  return rows;
}

// ------------------------------------------------------------ formulaire (édition de la fiche dans le wiki)
const sel = (id, label, value, options, hint) => fieldHtml({ id, label, type: 'select', value: value ?? '', options, hint });
/** Champs structurés de la fiche « objet », insérés dans le formulaire d'édition du wiki (grille .form). */
export function itemFormHtml(ctx, entry) {
  const { t } = ctx;
  const it = itemOf(entry);
  const d = entry?.data || {};
  const w = it.weapon || {}; const a = it.armor || {};
  const none = ['', '—'];
  const targets = itemTargets();
  const bonuses = [...(it.bonuses || [])];
  const rows = Math.min(MAX_BONUSES, Math.max(2, bonuses.length + 1));
  const bonusRow = (b, i) => `<div class="mh-brow" data-key="ib-${i}">
      <label class="sr" for="f-it_bt${i}">${esc(t('marches.item.bTarget', { n: i + 1 }))}</label><select id="f-it_bt${i}" name="it_bt${i}"><option value="">${esc(t('marches.item.bNone'))}</option>${targets.map((x) => `<option value="${esc(x.id)}"${x.id === b?.target ? ' selected' : ''}>${esc(tt(ctx, x.en, x.fr))}</option>`).join('')}</select>
      <label class="sr" for="f-it_bv${i}">${esc(t('marches.item.bValue', { n: i + 1 }))}</label><input id="f-it_bv${i}" name="it_bv${i}" type="number" inputmode="numeric" min="-20" max="20" step="1" value="${esc(b?.value ?? '')}" data-keep="1" placeholder="+1">
      <label class="sr" for="f-it_br${i}">${esc(t('marches.item.bReq', { n: i + 1 }))}</label><select id="f-it_br${i}" name="it_br${i}">${[['', t('marches.item.always')], ['equipped', t('marches.item.ifEquipped')], ['attuned', t('marches.item.ifAttuned')]].map(([v, l]) => `<option value="${v}"${(b?.requires?.attuned ? 'attuned' : b?.requires?.equipped ? 'equipped' : '') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  return `<fieldset class="field full mh-itemf" data-key="itemf"><legend>${esc(t('marches.item.form'))}</legend><p class="hint">${esc(t('marches.item.formHint'))}</p><div class="form">
    ${fieldHtml({ id: 'it_nameEn', label: t('marches.item.nameEn'), value: d.nameEn || '', maxlength: 120, hint: t('marches.item.nameEnHint') })}
    ${sel('it_cat', t('marches.item.catLabel'), it.cat, [none, ...CATS.map((c) => [c, t('marches.item.cat.' + c)])])}
    ${sel('it_type', t('marches.item.typeLabel'), it.type, [none, ...MAGIC_TYPES.map(([k, en, fr]) => [k, tt(ctx, en, fr)])])}
    ${sel('it_rarity', t('marches.item.rarity'), it.rarity, [none, ...RARITIES.map(([k, en, fr]) => [k, tt(ctx, en, fr)])])}
    ${fieldHtml({ id: 'it_att', label: t('marches.item.attuneReq'), type: 'checkbox', value: !!it.attunement })}
    ${fieldHtml({ id: 'it_attNote', label: t('marches.item.attuneNote'), value: it.attunementNote || '', maxlength: 120, placeholder: t('marches.item.attuneNotePh') })}
    ${fieldHtml({ id: 'it_weight', label: t('marches.item.weightLb'), type: 'number', min: 0, max: 10000, step: 0.1, value: it.weight ?? '' })}
    ${fieldHtml({ id: 'it_value', label: t('marches.item.valueGp'), type: 'number', min: 0, max: 10000000, step: 0.01, value: it.value ?? '' })}
    ${fieldHtml({ id: 'it_chMax', label: t('marches.item.chargesMax'), type: 'number', min: 0, max: 999, step: 1, value: it.charges?.max ?? '' })}
    ${sel('it_chReset', t('marches.item.chargesReset'), it.charges?.reset || 'manual', RESETS.map((r) => [r, t('marches.item.reset.' + r)]), t('marches.item.chargesResetHint'))}
    ${fieldHtml({ id: 'it_chNote', label: t('marches.item.chargesNote'), value: it.charges?.note || '', maxlength: 120, placeholder: t('marches.item.chargesNotePh'), full: true })}
    </div>
    <details class="mh-sub"${it.weapon ? ' open' : ''}><summary>${esc(tt(ctx, 'Weapon', 'Arme'))}</summary><div class="form">
      ${fieldHtml({ id: 'it_wDie', label: t('marches.item.die'), value: w.die || '', maxlength: 20, placeholder: '1d8' })}
      ${fieldHtml({ id: 'it_wVers', label: t('marches.item.versatile'), value: w.versatile || '', maxlength: 20, placeholder: '1d10' })}
      ${sel('it_wDmg', t('marches.item.dmgType'), w.dmgType, [none, ...DAMAGE_TYPES.map((x) => [x.id, tt(ctx, x.en, x.fr)])])}
      ${sel('it_wCat', t('marches.item.wcatLabel'), w.category, [none, ['simple', t('marches.item.wcat.simple')], ['martial', t('marches.item.wcat.martial')]])}
      ${sel('it_wKind', t('marches.item.wkindLabel'), w.kind, [none, ['melee', t('marches.item.wkind.melee')], ['ranged', t('marches.item.wkind.ranged')]])}
      ${fieldHtml({ id: 'it_wRange', label: t('marches.item.range'), value: w.range || '', maxlength: 20, placeholder: '20/60' })}
      ${sel('it_wMast', tt(ctx, 'Weapon Mastery', 'Botte d’arme'), w.mastery, [none, ...MASTERIES.map((m) => { const x = W(m); return [m, tt(ctx, x.en, x.fr)]; })])}
      ${fieldHtml({ id: 'it_wMagic', label: t('marches.item.magic'), type: 'number', min: -10, max: 10, step: 1, value: w.magic ?? '', hint: t('marches.item.magicHint') })}
      <fieldset class="field full"><legend>${esc(t('marches.item.props'))}</legend><div class="mh-checks">${PROPS.map((p) => { const x = W(p); return `<label class="check"><input type="checkbox" name="it_wp" value="${p}"${(w.props || []).includes(p) ? ' checked' : ''}><span>${esc(tt(ctx, x.en, x.fr))}</span></label>`; }).join('')}</div></fieldset>
    </div></details>
    <details class="mh-sub"${it.armor ? ' open' : ''}><summary>${esc(t('marches.item.armorOrShield'))}</summary><div class="form">
      ${sel('it_aType', t('marches.item.aType'), a.type, [none, ...ARMOR_TYPES.map(([k, en, fr]) => [k, tt(ctx, en, fr)])])}
      ${fieldHtml({ id: 'it_aBase', label: t('marches.item.aBase'), type: 'number', min: 0, max: 30, step: 1, value: a.base ?? '', hint: t('marches.item.aBaseHint') })}
      ${fieldHtml({ id: 'it_aDex', label: t('marches.item.aDex'), type: 'number', min: 0, max: 10, step: 1, value: a.maxDex ?? '' })}
      ${fieldHtml({ id: 'it_aMagic', label: t('marches.item.magic'), type: 'number', min: -10, max: 10, step: 1, value: a.magic ?? '' })}
      ${fieldHtml({ id: 'it_aStr', label: t('marches.item.aStr'), type: 'number', min: 0, max: 30, step: 1, value: a.str ?? '' })}
      ${fieldHtml({ id: 'it_aStealth', label: t('marches.item.stealthDis'), type: 'checkbox', value: !!a.stealth })}
    </div></details>
    <details class="mh-sub"${bonuses.length ? ' open' : ''}><summary>${esc(t('marches.item.effects'))}</summary><p class="hint">${esc(t('marches.item.effectsHint'))}</p>
      <div class="mh-brows">${Array.from({ length: rows }, (_, i) => bonusRow(bonuses[i], i)).join('')}</div></details>
  </fieldset>`;
}

/** Lit le formulaire : renvoie la nouvelle data (data.item, data.nameEn ; le reste de data est gardé). */
export function readItemForm(form, data = {}) {
  const v = (n) => form.querySelector(`[name="${n}"]`);
  const val = (n) => String(v(n)?.value ?? '').trim();
  const out = { ...data };
  const nameEn = val('it_nameEn');
  if (nameEn) out.nameEn = nameEn.slice(0, 120); else delete out.nameEn;
  const raw = {
    cat: val('it_cat'), type: val('it_type'), rarity: val('it_rarity'), attunement: !!v('it_att')?.checked, attunementNote: val('it_attNote'),
    weight: val('it_weight'), value: val('it_value'),
    charges: { max: val('it_chMax'), reset: val('it_chReset'), note: val('it_chNote') },
    weapon: { die: val('it_wDie'), versatile: val('it_wVers'), dmgType: val('it_wDmg'), category: val('it_wCat'), kind: val('it_wKind'), range: val('it_wRange'), mastery: val('it_wMast'), magic: val('it_wMagic'),
      props: Array.from(form.querySelectorAll('[name="it_wp"]:checked')).map((x) => x.value) },
    armor: { type: val('it_aType'), base: val('it_aBase'), maxDex: val('it_aDex'), magic: val('it_aMagic'), str: val('it_aStr'), stealth: !!v('it_aStealth')?.checked },
    bonuses: Array.from({ length: MAX_BONUSES }, (_, i) => (v(`it_bt${i}`) ? { target: val(`it_bt${i}`), value: val(`it_bv${i}`), requires: val(`it_br${i}`) ? { [val(`it_br${i}`)]: true } : undefined } : null)).filter((b) => b && b.target),
  };
  const it = itemOf({ data: { item: raw } });
  if (hasItemData(it)) out.item = it; else delete out.item;
  // l'ancienne case « magique » (1.x) suit une rareté ou une catégorie « objet magique » déclarée
  if (it.rarity || it.cat === 'magic' || it.attunement) out.magic = true;
  return out;
}

// ------------------------------------------------------------ « Donner » (MJ) et « Prendre » (joueur)
/** Boutons d'action de la fiche « objet » : « Prendre » (personnage du lecteur) et « Donner » (MJ). */
/** Le lecteur a-t-il un personnage actif à qui donner l'objet ? (le MJ sans personnage : pas de « Prendre », QA MJ-27) */
export const hasOwnCharacter = (ctx) => (ctx.use(ctx.path('/characters')).data?.items || []).some((c) => c.mine && c.status === 'active');
export function itemActionsHtml(ctx, entry) {
  if (!entry || entry.type !== 'item' || entry.deletedAt || !ctx.role || ctx.role === 'guest') return '';
  const take = ctx.role !== 'guest' && hasOwnCharacter(ctx) ? `<button type="button" class="btn" data-a="item-take" data-entry="${esc(entry.id)}">${ctx.icon('bag')}<span>${ctx.th('marches.item.take')}</span></button>` : '';
  // butin éteint par le MJ (2.6, A14) : « Donner » ne sert plus qu'à révéler une fiche à lui
  const give = ctx.role === 'gm' && (moduleOn('butin') || (entry.visibility !== 'group' && entry.mine)) ? `<button type="button" class="btn" data-a="mh-item-give" data-id="${esc(entry.id)}">${ctx.icon('mjGem')}<span>${ctx.th('marches.item.give')}</span></button>` : '';
  return take + give;
}

const lootListKey = (ctx) => ctx.path('/entries?type=loot&limit=60&full=1');
/**
 * « Donner » : le MJ ajoute l'objet à un butin (existant ou nouveau ; ligne { name, qty, value, magic, entryId })
 * ou révèle simplement la fiche au groupe. Une fiche encore privée ou « MJ » est révélée en même temps qu'un butin
 * publié au groupe (sinon les joueurs ne pourraient pas la lire pour « Prendre »).
 */
export async function giveItem(ctx, entry) {
  const { t } = ctx;
  const lootOn = moduleOn('butin');
  let loots = [];
  if (lootOn) { try { loots = (await ctx.api.get(lootListKey(ctx))).items || []; } catch (e) { loots = []; } }
  loots = loots.filter((l) => l.canWrite && !l.deletedAt).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 30);
  let live = null;
  try { live = ((await ctx.api.get(ctx.path('/sessions/live'))).items || [])[0] || null; } catch (e) { live = null; }
  const it = itemOf(entry);
  const hidden = entry.visibility !== 'group';
  const canReveal = hidden && entry.mine;
  if (!lootOn && !canReveal) return false;
  const v = await ctx.form({
    title: t('marches.item.giveTitle', { name: entry.title }),
    intro: `<p class="hint">${ctx.th('marches.item.giveIntro')}</p>${hidden && !canReveal ? `<p class="banner warn small">${ctx.th('marches.item.giveNotMine')}</p>` : ''}`,
    fields: [
      { id: 'how', label: t('marches.item.giveHow'), type: 'seg', full: true, value: lootOn ? 'loot' : 'reveal', options: [...(lootOn ? [['loot', t('marches.item.giveLoot')]] : []), ...(canReveal ? [['reveal', t('marches.item.giveReveal')]] : [])] },
      ...(lootOn ? [{ id: 'loot', label: t('marches.item.giveWhich'), type: 'select', full: true, value: '', options: [['', t('marches.item.giveNewLoot')], ...loots.map((l) => [l.id, `${l.title}${l.visibility !== 'group' ? ` (${t('vis.' + (l.visibility === 'custom' ? 'private' : l.visibility))})` : ''}`])] },
      { id: 'title', label: t('marches.item.giveLootTitle'), maxlength: 200, value: live ? t('marches.item.lootOf', { title: live.title }) : t('marches.item.lootOf', { title: entry.title }), hint: t('marches.item.giveLootTitleHint') },
      { id: 'qty', label: t('marches.item.qty'), type: 'number', min: 1, max: 999, value: 1 }] : []),
      ...(canReveal && lootOn ? [{ id: 'reveal', label: t('marches.item.giveAlsoReveal'), type: 'checkbox', value: true, full: true }] : []),
    ],
    ok: t('marches.item.give'),
  });
  if (!v) return false;
  if (!lootOn) v.how = 'reveal';
  const reveal = canReveal && (v.how === 'reveal' || v.reveal);
  if (reveal && !(await confirmGroupPublish({ title: entry.title }))) return false;
  if (reveal) await ctx.api.post(ctx.path(`/entries/${entry.id}/visibility`), { visibility: 'group' }, { queue: false, label: 'reveal' });
  if (v.how === 'reveal') {
    ctx.store.invalidate(ctx.path('/entries'));
    ctx.toast(t('marches.item.revealed', { name: entry.title }), { type: 'ok' });
    return true;
  }
  const qty = Math.max(1, Math.min(999, Math.trunc(Number(v.qty) || 1)));
  const line = { id: uid('i'), name: entry.title, qty, value: it.value ?? 0, carrier: null, ...(it.rarity || it.cat === 'magic' || entry.data?.magic ? { magic: true } : {}), entryId: entry.id };
  const target = loots.find((l) => l.id === v.loot);
  if (target) {
    let cur = target;
    for (let i = 0; i < 3; i++) {
      try {
        await ctx.api.patch(ctx.path(`/entries/${cur.id}`), { data: { ...(cur.data || {}), items: [...(cur.data?.items || []), line] }, ifVersion: cur.version }, { queue: false, label: 'loot' });
        break;
      } catch (e) {
        if (e.status === 409 && e.current && i < 2) { cur = e.current; continue; }
        throw e;
      }
    }
  } else {
    const title = String(v.title || '').trim() || t('marches.item.lootOf', { title: entry.title });
    await ctx.api.post(ctx.path('/entries'), { type: 'loot', title, visibility: 'group', ...(live ? { sessionId: live.id } : {}), data: { coins: {}, items: [line], participants: [] } }, { queue: false, label: 'loot' });
  }
  ctx.store.invalidate(ctx.path('/entries'));
  ctx.toast(t('marches.item.given', { name: entry.title, loot: target ? target.title : String(v.title || '').trim() }), { type: 'ok' });
  ctx.play?.('ok');
  return true;
}
