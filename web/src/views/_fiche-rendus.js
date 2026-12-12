/* 4.0 (poids-2) : petits morceaux d'interface de la fiche, sans les parcours en feuilles : résumés d'une arme et d'une
   armure, cible et état d'un bonus, libellé d'un calcul, jauge d'une réserve, objets du SRD (autocomplétion), ligne de
   classe. La fiche, le sac, « Mon espace », Mes sorts, les intermèdes, les objets inconnus et les modules les dessinent
   dans le noyau ; les parcours (_g1-flows.js, _espace-flows.js), chargés au geste par _fiche-parcours.js, s'en servent
   aussi. */
import { P, icon } from '../core/icons.js';
import { t, th, termText, getLang } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { store } from '../core/store.js';
import { DAMAGE_TYPES, ABILITIES, SKILLS } from '../../../shared/rules/index.js';
import { WEAPON_PROPERTIES } from '../../../shared/i18n-terms.js';
import { charsKey, shownChar } from './_espace.js';
import { srdSearch, bonusTargetLabel, stockGauge } from './_g1-logic.js';
import { distText } from '../core/units.js';

// icônes propres au chantier G1 (dessins originaux 24×24)
Object.assign(P, {
  g1Alert: 'M12 3.5 21.5 20h-19zM12 10v4.5M12 17.2h.01',
});

const LANG = () => (getLang() === 'en' ? 'en' : 'fr');
const charById = (ctx, id) => (store.get(charsKey(ctx))?.items || []).find((x) => x.id === id) || null;
/** Personnage visé par un bouton (data-char), sinon le personnage affiché. */
export const charOfEl = (ctx, el) => (el?.dataset?.char ? charById(ctx, el.dataset.char) : null) || shownChar(ctx);
/** Type de dégâts dans la langue et le style des termes. */
export const dmgLabel = (id) => { const d = DAMAGE_TYPES.find((x) => x.id === id); return d ? termText(d.en, d.fr) : String(id || ''); };
/** Propriété ou botte d'arme dans la langue et le style des termes. */
export const propLabel = (id) => { const p = WEAPON_PROPERTIES.find((x) => x.id === id); return p ? termText(p.en, p.fr) : id; };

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

// ------------------------------------------------------------ objets du sac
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

// ------------------------------------------------------------ détail des calculs
/** Libellé d'une valeur expliquée (CA, vitesse, initiative, PV max, sorts, ou une cible de bonus). */
export function explainLabel(key) {
  if (key === 'ac') return termText('Armor Class', 'Classe d’armure');
  if (key === 'speed') return termText('Speed', 'Vitesse');
  if (key === 'init') return termText('Initiative', 'Initiative');
  if (key === 'hpMax') return termText('Hit Point maximum', 'PV maximum');
  if (key === 'spellDc') return termText('Spell Save DC', 'DD de sauvegarde des sorts');
  if (key === 'spellAttack') return termText('Spell Attack', 'Attaque de sort');
  return targetText(key);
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

// ------------------------------------------------------------ classe
/** « circle-of-the-shepherd » → « Circle Of The Shepherd » (sous-classe hors SRD). */
// un texte saisi (espaces ou majuscules : sous-classe hors SRD depuis la 2.0) reste tel quel ; un ancien identifiant « domaine-de-la-forge » est mis en forme
export const prettySlug = (s) => (/[\s\p{Lu}]/u.test(String(s || '').trim()) ? String(s).trim() : String(s || '').replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, (m) => m.toUpperCase()).trim());
/** Nom affiché d'une classe ({ en, fr } de derive) et de sa sous-classe. */
export function classLine(d) {
  return (d?.classes || []).map((x) => {
    const sub = x.subclass ? (x.subclassEn && x.subclassEn !== x.subclass ? termText(x.subclassEn, x.subclassFr) : prettySlug(x.subclass)) : '';
    // « Rogue (Roublard) 4 · Thief (Voleur) » : sans parenthèses imbriquées (constat de production n° 2)
    return `${termText(x.en || x.id, x.fr)} ${x.level}${sub ? ` · ${sub}` : ''}`;
  }).join(' / ');
}
