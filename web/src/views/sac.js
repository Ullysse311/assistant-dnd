/* Vue « Sac » (id sac) : inventaire par catégories (quantités, objets suivis et consommables avec gros boutons
   −1/+1, objets magiques et harmonisation) et bourse (pp, po, pe, pa, pc : gain, paiement avec rendu de monnaie,
   change). Tout passe par les actions du moteur (itemAdd, itemUse, itemSet, itemUpdate, itemRemove, attune,
   money, convert), avec annulation.
   2.0 (chantier G1, objets v2) : poids porté et capacité de port (derive().carry), ajout rapide avec les objets du SRD
   proposés à la frappe (poids, prix, profil d'arme ou d'armure), éditeur complet d'objet personnalisé, fiche d'un objet
   (description repliable, charges, effets déclarés), équiper / déséquiper, harmonisation seulement si l'objet la
   demande, « Depuis la campagne » (fiches « objet » du wiki et butins). */
import { derive, COINS, ITEM_CATEGORIES, totalCp, cpStr } from '../../../shared/rules/index.js';
import { myChars, shownChar, act, espNav, commandBar, skel } from './_espace.js';
import { moneyFlow, itemEditor } from './_fiche-parcours.js'; // 4.0 (poids-2) : chargés au geste
import { normTitle } from './_espace-logic.js';
import { srdItems, srdMatch, equippable, weaponLine, armorLine } from './_fiche-rendus.js';
import { carryInfo, fmtWeight, bestUnit, srdItemArgs, missingWeights, plainName, legacyArmorItem } from './_g1-logic.js';
import { knownTerm } from '../../../shared/i18n-terms.js';
import { glisseAttrs } from '../core/gestes-logique.js';
import { giftsCard } from './_dons.js'; // 2.4 (J4) : « Donner à… »
// 3.1 (lot 5, JO1) : sac en grille, silhouette d'équipement, jauge selon la version de règles, objets non identifiés
import { inconnu, jaugePoids, vueSac, retenirVue, revelations, emplacementsVisibles } from './_sac-logic.js';
import { grilleHtml } from './_sac-grille.js';
import { silhouetteHtml, equiperSurMenu, emplacementMenu, brancherGlisser } from './_sac-silhouette.js';
import { reveler } from './_sac-revelation.js';
// 3.1 : l'aperçu d'un objet sert aussi au module « inventaire » du tableau de bord (noyau) : il vit à part, la vue « sac »
// se charge à la demande (budget du noyau, QA9)
import { itemPeek } from './_sac-apercu.js';

export { itemPeek };

const nameOf = (ctx, it) => (ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
/** J-37 : attaque calculée par la fiche pour un objet du sac (arme équipée, ou arme de l'ancienne fiche du même nom). */
const attackOf = (d, it) => (d.attacks || []).find((a) => (a.itemId && a.itemId === it.id) || (!a.itemId && !a.unarmed && [a.nameEn, a.name].some((n) => n && [it.nameEn, it.name].some((m) => m && normTitle(m) === normTitle(n))))) || null;
const sgn = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
const itemTerm = (ctx, it) => (it.nameEn && it.name && normTitle(it.nameEn) !== normTitle(it.name) ? ctx.term(it.nameEn, it.name) : ctx.esc(nameOf(ctx, it)));
const coinLabel = (ctx, id) => COINS.find((x) => x.id === id)?.[ctx.lang === 'en' ? 'en' : 'fr'] || id;
const valueText = (ctx, gp) => { const [n, u] = bestUnit(gp); return `${ctx.fmtNum(n)} ${coinLabel(ctx, u)}`; };

function purse(ctx, c) {
  const { th, esc, icon } = ctx;
  const m = c.sheet.money || {};
  const lang = ctx.lang === 'en' ? 'en' : 'fr';
  const own = c.access === 'owner';
  return `<section class="card esp-purse" data-key="purse" aria-labelledby="pu-h"><div class="card-h"><h2 id="pu-h">${icon('coins')}${th('espace.money.title')}</h2><span class="pill" title="${th('espace.money.total')}">≈ ${esc(cpStr(totalCp(m), lang))}</span></div>
    <div class="esp-coins">${COINS.map((x) => `<div class="esp-coin esp-coin-${x.id}" data-key="co-${x.id}"><b class="num">${ctx.fmtNum(m[x.id] || 0)}</b><span>${esc(x[lang])}</span></div>`).join('')}</div>
    ${own ? `<div class="row"><button type="button" class="btn primary" data-a="sac-money" data-m="gain">${icon('plus')}<span>${th('espace.money.gain')}</span></button><button type="button" class="btn" data-a="sac-money" data-m="pay">${icon('minus')}<span>${th('espace.money.pay')}</span></button><button type="button" class="btn ghost" data-a="sac-money" data-m="convert">${icon('refresh')}<span>${th('espace.money.convert')}</span></button>${ctx.role === 'player' ? `<button type="button" class="btn ghost" data-a="gift-money" data-char="${esc(c.id)}">${icon('gift')}<span>${th('gift.giveMoney')}</span></button>` : ''}</div>` : ''}</section>`;
}

/** Index des équipements du SRD par nom simplifié (FR et EN), chargé une fois ; la vue se redessine quand il arrive. */
let EQ = null, eqLoading = false;
function eqIndex(ctx) {
  if (EQ || eqLoading) return EQ;
  eqLoading = true;
  srdItems().then(({ equip }) => {
    EQ = new Map();
    for (const r of equip) for (const k of [r.n, r.fr]) if (k && !EQ.has(plainName(k))) EQ.set(plainName(k), r);
    ctx.set({});
  }).catch(() => { eqLoading = false; });
  return null;
}
/** Poids porté et capacité de port (SRD 5.2.1 p. 178) : jauge, avec les pièces (50 pièces = 1 lb). Les objets sans poids
 *  (fiches 1.x, imports) sont estimés au poids du SRD quand leur nom correspond, avec un geste pour l'inscrire (QA J-02). */
function carry(ctx, d, c) {
  const miss = missingWeights(c?.sheet?.inventory, eqIndex(ctx));
  const k = carryInfo({ ...d.carry, weight: (Number(d.carry?.weight) || 0) + miss.extra });
  if (!k.capacity) return '';
  const lang = ctx.lang === 'en' ? 'en' : 'fr';
  const est = miss.fill.length || miss.unknown ? `<p class="small g1-carry-est">${[
    miss.fill.length ? ctx.th('g1.carry.estimated', { n: miss.fill.length }) : '',
    miss.unknown ? ctx.th('g1.carry.unknown', { n: miss.unknown }) : '',
  ].filter(Boolean).join(' · ')}${miss.fill.length && c.access === 'owner' ? ` <button type="button" class="btn sm" data-a="sac-fillw">${ctx.icon('check')}<span>${ctx.th('g1.carry.fill', { n: miss.fill.length })}</span></button>` : ''}</p>` : '';
  return `<section class="card g1-carry${k.tone ? ' ' + k.tone : ''}" data-key="carry" aria-labelledby="ca-h"><div class="card-h"><h2 id="ca-h">${ctx.icon('bag')}${ctx.th('g1.carry.title')}</h2><b class="num">${ctx.esc(fmtWeight(k.weight, lang))} / ${ctx.esc(fmtWeight(k.capacity, lang))}</b></div>
    <div class="bar ${k.tone}" role="meter" aria-label="${ctx.th('g1.carry.meter', { w: fmtWeight(k.weight, lang), cap: fmtWeight(k.capacity, lang) })}" aria-valuemin="0" aria-valuemax="${k.capacity}" aria-valuenow="${Math.min(k.weight, k.capacity)}"><i style="width:${Math.min(100, k.pct)}%"></i>${marksHtml(ctx, d, c, lang)}</div>
    ${marksLegend(ctx, d, c, lang)}<p class="hint">${ctx.th(k.weight > k.capacity ? 'g1.carry.over' : 'g1.carry.hint', { drag: fmtWeight(k.drag, lang) })}</p>${est}</section>`;
}

/** 3.1 (JO1) : repères de la jauge selon la version de règles (variante « encombrement » des règles de 2014). */
function marksHtml(ctx, d, c) {
  const j = jaugePoids(d.carry, c.sheet.ruleset);
  return (j?.marks || []).map((m) => `<span class="fss-mark" data-mark="${m.key}" style="left:${m.at}%" aria-hidden="true"></span>`).join('');
}
function marksLegend(ctx, d, c, lang) {
  const j = jaugePoids(d.carry, c.sheet.ruleset);
  if (!j?.marks.length) return '';
  const zone = j.weight > j.marks[1].value ? 'heavy' : j.weight > j.marks[0].value ? 'enc' : '';
  return `<p class="small fss-marks-l" data-key="fss-marks">${ctx.th('fss.sac.variant', { enc: fmtWeight(j.marks[0].value, lang), heavy: fmtWeight(j.marks[1].value, lang) })}${zone ? ` <b>${ctx.th('fss.sac.zone.' + zone)}</b>` : ''}</p>`;
}

/** 3.1 (JO1) : suivis et silhouette d'équipement, dans une colonne : sur grand écran, la silhouette reste en vue à côté
    de l'inventaire (glisser un objet dessus) ; elle n'apparaît que si le sac contient un objet qui se porte. */
function cote(ctx, c, inv) {
  const portable = inv.some((it) => it.equipped || emplacementsVisibles(it).length);
  const t = tracked(ctx, c, inv);
  return t || portable ? `<div class="fss-cote" data-key="fss-cote">${t}${portable ? silhouetteHtml(ctx, c) : ''}</div>` : '';
}

function tracked(ctx, c, inv) {
  const { th, esc, icon } = ctx;
  const list = inv.filter((it) => it.tracked || it.cat === 'consumable' || it.cat === 'ammo').filter((it) => it.tracked || it.qty > 1);
  if (!list.length) return '';
  return `<section class="card" data-key="tracked" aria-labelledby="tr-h"><div class="card-h"><h2 id="tr-h">${icon('tally')}${th('espace.inv.trackedTitle')}</h2></div>
    <div class="esp-trackgrid">${list.map((it) => `<div class="esp-track${it.qty <= 3 ? ' low' : ''}" data-key="tk-${esc(it.id)}"><span class="esp-track-n">${itemTerm(ctx, it)}</span>
      <div class="esp-track-c"><button type="button" class="btn lg chipbtn" data-a="sac-use" data-id="${esc(it.id)}"${it.qty > 0 ? '' : ' disabled'} aria-label="${th('espace.inv.useOne', { name: nameOf(ctx, it) })}">−1</button><b class="num esp-track-q" aria-live="polite">${it.qty}</b><button type="button" class="btn lg primary" data-a="sac-plus" data-id="${esc(it.id)}" aria-label="${th('espace.inv.addOne', { name: nameOf(ctx, it) })}">+1</button></div></div>`).join('')}</div></section>`;
}

let DL = { lang: '', html: '' };
/** Suggestions du SRD pour l'ajout rapide (datalist), calculées une fois par langue. */
function srdDatalistHtml(ctx) {
  const q = ctx.use('g1:srd-items', { loader: srdItems, ttl: 24 * 3600 * 1000 });
  if (!q.data) return '<datalist id="sac-srd"></datalist>';
  if (DL.lang !== ctx.lang) {
    const seen = new Set();
    const opts = [];
    for (const rec of [...q.data.equip, ...q.data.magic]) {
      for (const n of ctx.lang === 'en' ? [rec.n] : [rec.fr, rec.n]) {
        const k = String(n || '').toLowerCase();
        if (!n || seen.has(k)) continue;
        seen.add(k);
        opts.push(`<option value="${ctx.esc(n)}"></option>`);
      }
    }
    DL = { lang: ctx.lang, html: `<datalist id="sac-srd">${opts.join('')}</datalist>` };
  }
  return DL.html;
}

function inventory(ctx, c, inv, d) {
  const { th, esc, icon } = ctx;
  const own = c.access === 'owner';
  const qn = normTitle(ctx.ui.q || '');
  const shown = qn ? inv.filter((it) => normTitle(`${it.name} ${it.nameEn} ${it.note} ${it.desc || ''}`).includes(qn)) : inv;
  const attuned = new Set(c.sheet.attuned || []);
  const bonuses = c.sheet.bonuses || [];
  const lang = ctx.lang === 'en' ? 'en' : 'fr';
  const cats = ITEM_CATEGORIES.map((cat) => [cat, shown.filter((it) => (it.cat || 'misc') === cat.id)]).filter(([, l]) => l.length);
  const legacyId = own ? legacyArmorItem(c.sheet)?.id : null;
  const row = (it) => {
    // 3.1 (JO1) : objet non identifié (projection du serveur, chantier journal-fiche) : nom générique, ni rareté ni effets ;
    // les gestes qui ne disent rien de l'objet restent (utiliser, donner, retirer ; équiper s'il se voit arme ou armure),
    // plus « Identifier » (action globale jf-identify du chantier journal-fiche, seulement sur sa projection : unknownId)
    if (inconnu(it)) {
      const nmI = ctx.t('fss.sac.unknown');
      const eqI = own && emplacementsVisibles(it).length > 0;
      const glisseI = own ? glisseAttrs(esc, { g: { a: 'sac-rm', lib: th('espace.inv.remove'), ic: 'trash', ton: 'bad' }, d: it.qty > 0 ? { a: 'sac-use', lib: th('gp.sw.useOne'), ic: 'minus' } : null }) : '';
      return `<li class="esp-item fss-inconnu" data-key="it-${esc(it.id)}" data-unidentified="true"${glisseI}${eqI ? ` data-fss-drag="${esc(it.id)}"` : ''}><div class="grow"><button type="button" class="g1-item-n t" data-a="g1-item-open" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-label="${th('g1.item.open', { name: nmI })}">${th('fss.sac.unknown')}</button> <span class="pill warn">${th('fss.sac.unknownPill')}</span>${it.equipped ? ` <span class="pill ok">${icon('check')}${th('g1.item.equippedPill')}</span>` : ''}</div>
      <div class="row nowrap esp-item-c">${own && it.unknownId ? `<button type="button" class="btn sm fss-identify" data-a="jf-identify" data-char="${esc(c.id)}" data-item="${esc(it.id)}" aria-label="${th('fss.sac.identifyLong')}">${icon('search')}<span>${th('fss.sac.identify')}</span></button>` : ''}${own ? `<button type="button" class="iconbtn bordered" data-a="sac-use" data-id="${esc(it.id)}"${it.qty > 0 ? '' : ' disabled'} aria-label="${th('espace.inv.useOne', { name: nmI })}">${icon('minus')}</button>` : ''}<b class="num esp-qty">×${it.qty}</b>${own ? `
        ${eqI ? `<button type="button" class="iconbtn${it.equipped ? ' on' : ''}" data-a="g1-item-equip" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-pressed="${!!it.equipped}" aria-label="${th(it.equipped ? 'g1.item.unequipLong' : 'g1.item.equipLong', { name: nmI })}" title="${th(it.equipped ? 'g1.item.unequipLong' : 'g1.item.equipLong', { name: nmI })}">${icon('shield')}</button>` : ''}
        ${ctx.role === 'player' && it.qty > 0 ? `<button type="button" class="iconbtn" data-a="gift-item" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-label="${th('gift.giveOne', { name: nmI })}" title="${th('gift.giveOne', { name: nmI })}">${icon('gift')}</button>` : ''}
        <button type="button" class="iconbtn" data-a="sac-rm" data-id="${esc(it.id)}" aria-label="${th('espace.inv.removeOne', { name: nmI })}">${icon('trash')}</button>` : ''}</div></li>`;
    }
    const nm = nameOf(ctx, it);
    const pills = [
      it.equipped ? `<span class="pill ok">${icon('check')}${th('g1.item.equippedPill')}</span>` : '',
      attuned.has(it.id) ? `<span class="pill ok">${icon('spark')}${ctx.term('Attuned', 'Harmonisé')}</span>` : it.attunement ? `<span class="pill warn">${th('g1.item.attunePill')}</span>` : '',
      it.rarity ? `<span class="pill line">${th('g1.rarity.' + it.rarity)}</span>` : '',
      it.tracked ? `<span class="pill line">${th('espace.inv.trackedShort')}</span>` : '',
    ].join(' ');
    // J-37 : chiffres calculés par la fiche (attaque à jour au niveau du personnage) ; la note importée reste une note
    const atk = attackOf(d, it);
    const dmgT = atk ? knownTerm(atk.dmgType || '') : null;
    const facts = [
      atk ? ctx.t('q1.item.atk', { hit: sgn(atk.hit - (d.d20malus || 0)), dmg: `${atk.dmg}${atk.dmgType ? ` ${dmgT ? ctx.termText(dmgT.en, dmgT.fr) : atk.dmgType}` : ''}` }) : '',
      it.weapon ? weaponLine(it.weapon) : '', it.armor ? armorLine(it.armor) : '',
      it.weight !== undefined ? (it.qty > 1 ? th('g1.item.weightEach', { w: fmtWeight(it.weight, lang) }) : esc(fmtWeight(it.weight, lang))) : '',
      it.value ? th('g1.item.valueEach', { v: valueText(ctx, it.value) }) : '',
    ].filter(Boolean);
    const charges = it.charges ? `<span class="g1-ch">${th('g1.item.chargesShort', { n: it.charges.value, max: it.charges.max })}${own ? ` <button type="button" class="iconbtn sm bordered" data-a="g1-item-charge" data-char="${esc(c.id)}" data-id="${esc(it.id)}" data-op="use"${it.charges.value > 0 ? '' : ' disabled'} aria-label="${th('g1.item.chargeUse', { name: nm })}">${icon('minus')}</button><button type="button" class="iconbtn sm bordered" data-a="g1-item-charge" data-char="${esc(c.id)}" data-id="${esc(it.id)}" data-op="recover"${it.charges.value < it.charges.max ? '' : ' disabled'} aria-label="${th('g1.item.chargeRecover', { name: nm })}">${icon('plus')}</button>` : ''}</span>` : '';
    const nb = bonuses.filter((b) => b.itemId === it.id).length;
    const canEquip = own && equippable(it, bonuses);
    // J-15 : l'objet qui correspond à l'armure de l'ancienne fiche se relie (et s'équipe) d'un geste
    const legacy = own && legacyId === it.id;
    // l'harmonisation n'est proposée que si l'objet la demande (ou s'il l'est déjà, ou objet magique 1.x sans détails)
    const canAttune = own && (it.attunement || attuned.has(it.id) || (it.cat === 'magic' && !it.rarity && !it.attunement && !it.desc));
    // 3.0 (lot 3, UX5) : au doigt, la ligne glisse : à droite « Utiliser 1 », à gauche « Retirer » (les boutons de la ligne,
    // mêmes confirmations, même annulation)
    const glisse = own ? glisseAttrs(esc, { g: { a: 'sac-rm', lib: th('espace.inv.remove'), ic: 'trash', ton: 'bad' }, d: it.qty > 0 ? { a: 'sac-use', lib: th('gp.sw.useOne'), ic: 'minus' } : null }) : '';
    const drag = own && emplacementsVisibles(it).length ? ` data-fss-drag="${esc(it.id)}"` : '';
    return `<li class="esp-item" data-key="it-${esc(it.id)}"${it.rarity ? ` data-rarity="${esc(it.rarity)}"` : ''}${glisse}${drag}><div class="grow"><button type="button" class="g1-item-n t" data-a="g1-item-open" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-label="${th('g1.item.open', { name: nm })}"${itemPeek(ctx, it, { attuned: attuned.has(it.id) })}>${itemTerm(ctx, it)}</button> ${pills}
      ${facts.length || charges || nb ? `<br><span class="s g1-facts-line">${facts.map((x) => `<span>${x.startsWith('<') ? x : esc(x)}</span>`).join('')}${nb ? `<span>${th('g1.item.effectsN', { n: nb })}</span>` : ''}</span>${charges}` : ''}
      ${it.note ? `<br><span class="s q1-note">${th('q1.item.note', { note: it.note })}</span>` : ''}
      ${it.desc ? `<details class="g1-desc-d"><summary>${th('g1.item.desc')}</summary><div class="prose g1-desc">${ctx.md(it.desc)}</div></details>` : ''}</div>
    <div class="row nowrap esp-item-c">${own ? `<button type="button" class="iconbtn bordered" data-a="sac-use" data-id="${esc(it.id)}"${it.qty > 0 ? '' : ' disabled'} aria-label="${th('espace.inv.useOne', { name: nm })}">${icon('minus')}</button>` : ''}<b class="num esp-qty">×${it.qty}</b>${own ? `<button type="button" class="iconbtn bordered" data-a="sac-plus" data-id="${esc(it.id)}" aria-label="${th('espace.inv.addOne', { name: nm })}">${icon('plus')}</button>
      ${legacy ? `<button type="button" class="iconbtn bordered" data-a="q1-armor-link" data-char="${esc(c.id)}" aria-label="${th('q1.armor.linkItem', { name: nm })}" title="${th('q1.armor.linkItem', { name: nm })}">${icon('shield')}</button>` : ''}
      ${canEquip ? `<button type="button" class="iconbtn${it.equipped ? ' on' : ''}" data-a="g1-item-equip" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-pressed="${!!it.equipped}" aria-label="${th(it.equipped ? 'g1.item.unequipLong' : 'g1.item.equipLong', { name: nm })}" title="${th(it.equipped ? 'g1.item.unequipLong' : 'g1.item.equipLong', { name: nm })}">${icon('shield')}</button>` : ''}
      ${canAttune ? `<button type="button" class="iconbtn${attuned.has(it.id) ? ' on' : ''}" data-a="sac-attune" data-id="${esc(it.id)}" aria-pressed="${attuned.has(it.id)}" aria-label="${th(attuned.has(it.id) ? 'espace.inv.unattune' : 'espace.inv.attune', { name: nm })}" title="${th(attuned.has(it.id) ? 'espace.inv.unattune' : 'espace.inv.attune', { name: nm })}">${icon('spark')}</button>` : ''}
      ${ctx.role === 'player' && it.qty > 0 ? `<button type="button" class="iconbtn" data-a="gift-item" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-label="${th('gift.giveOne', { name: nm })}" title="${th('gift.giveOne', { name: nm })}">${icon('gift')}</button>` : ''}
      <button type="button" class="iconbtn" data-a="sac-edit" data-id="${esc(it.id)}" aria-label="${th('espace.inv.editOne', { name: nm })}">${icon('edit')}</button>
      <button type="button" class="iconbtn" data-a="sac-rm" data-id="${esc(it.id)}" aria-label="${th('espace.inv.removeOne', { name: nm })}">${icon('trash')}</button>` : ''}</div></li>`;
  };
  const magicCount = attuned.size || inv.some((it) => it.attunement || it.cat === 'magic') ? `<span class="pill">${ctx.term('Attunement', 'Harmonisation')} ${attuned.size}/${d.attunementMax}</span>` : '';
  const vue = vueSac();
  const bascule = `<span class="seg sm fss-vue" role="radiogroup" aria-label="${th('fss.sac.view')}">${['liste', 'grille'].map((v) => `<label><input type="radio" name="fss-vue" value="${v}" data-a="fss-vue"${vue === v ? ' checked' : ''}><span>${icon(v === 'grille' ? 'grid' : 'menu')}<span class="sr">${th('fss.sac.view.' + v)}</span></span></label>`).join('')}</span>`;
  const revele = new Set((ctx.ui.fssRevele || []).map((x) => x.id));
  return `<section class="card" data-key="inv" aria-labelledby="iv-h"><div class="card-h"><h2 id="iv-h">${icon('bag')}${th('espace.inv.title')}</h2><span class="row nowrap">${magicCount}<span class="pill line">${th('espace.moi.items', { n: inv.length })}</span>${bascule}</span></div>
    ${own ? `<form class="esp-additem" data-form="sac-add" data-key="addform"><label class="sr" for="sac-name">${th('espace.inv.name')}</label><input id="sac-name" name="name" type="text" maxlength="80" placeholder="${th('espace.inv.addPh')}" autocomplete="off" data-keep="1" enterkeyhint="done" list="sac-srd" aria-describedby="sac-add-h">
      <label class="sr" for="sac-qty">${th('espace.inv.qty')}</label><input id="sac-qty" name="qty" type="number" inputmode="numeric" min="1" max="9999" value="1" class="esp-num">
      <label class="sr" for="sac-cat">${th('espace.inv.cat')}</label><select id="sac-cat" name="cat">${ITEM_CATEGORIES.map((x) => `<option value="${x.id}"${x.id === (ctx.ui.lastCat || 'gear') ? ' selected' : ''}>${esc(ctx.termText(x.en, x.fr))}</option>`).join('')}</select>
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button></form>${srdDatalistHtml(ctx)}
      <p class="hint" id="sac-add-h">${th('g1.sac.addHint')}</p>
      <div class="row g1-sac-more" data-key="sac-more"><button type="button" class="btn ghost sm" data-a="g1-item-new" data-char="${esc(c.id)}">${icon('edit')}<span>${th('g1.sac.full')}</span></button><button type="button" class="btn ghost sm" data-a="g1-take-pick" data-char="${esc(c.id)}">${icon('book')}<span>${th('g1.take.fromCampaign')}</span></button></div>` : ''}
    ${inv.length > 6 ? `<label class="sr" for="sac-q">${th('espace.inv.search')}</label><input id="sac-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('espace.inv.search')}" autocomplete="off" class="esp-search">` : ''}
    ${vue === 'grille' ? grilleHtml(ctx, c, shown, { own, attuned, nom: (it) => nameOf(ctx, it), peek: (it) => itemPeek(ctx, it, { attuned: attuned.has(it.id) }), revele })
    : cats.length ? cats.map(([cat, l]) => `<h3 class="esp-cat" data-key="cat-${cat.id}">${esc(ctx.termText(cat.en, cat.fr))} <small class="esp-cat-n" title="${th('espace.moi.items', { n: l.length })}"><span aria-hidden="true">${l.length}</span><span class="sr">${th('espace.moi.items', { n: l.length })}</span></small></h3><ul class="list esp-items" data-key="cl-${cat.id}">${l.map(row).join('')}</ul>`).join('')
    : `<div class="empty"><p>${th(inv.length ? 'espace.inv.noMatch' : 'espace.inv.empty')}</p></div>`}</section>`;
}

// 3.1 (lot 5) : vue chargée à la demande, comme « Mes sorts » (sac en grille, silhouette : le noyau reste sous son plafond)
export const lazy = { id: 'sac', scope: 'campaign', title: 'espace.nav.sac', navTitle: 'espace.nav.sac', icon: 'bag', nav: false, order: 13, roles: ['gm', 'player'] };

export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const { q } = myChars(ctx);
    const c = shownChar(ctx);
    const head = `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.sac')}</h1><p>${c ? esc(c.name) : th('espace.sac.intro')}</p></div></header>`;
    if (q.loading) return `${head}<div class="card">${skel(4)}</div>`;
    if (q.error) return `${head}<div class="card"><p class="bad">${esc(q.error.message)}</p></div>`;
    if (!c?.sheet) {
      return `${head}${espNav(ctx, 'sac')}<section class="card empty" data-key="none"><p>${icon('bag')}</p><p>${th(ctx.role === 'guest' ? 'espace.moi.guest' : 'espace.sac.none')}</p>${ctx.role === 'guest' ? '' : `<button type="button" class="btn primary" data-a="esp-new-char">${icon('plus')}<span>${th('espace.char.new')}</span></button>`}</section>`;
    }
    const inv = (c.sheet.inventory || []).filter(Boolean);
    const d = derive(c.sheet);
    if (c.access === 'owner') {
      brancherGlisser(ctx, c);
      // 3.1 (JO1) : objets identifiés depuis la dernière visite → révélation (une fois, par appareil)
      const rev = revelations(c.id, inv);
      if (rev.length) {
        ctx.ui.fssRevele = rev;
        setTimeout(() => reveler(rev, { nom: (it) => nameOf(ctx, it), rarete: (it) => (it.rarity ? ctx.t('g1.rarity.' + it.rarity) : ''), toast: ctx.toast }), 350);
        setTimeout(() => { ctx.ui.fssRevele = null; }, 5000);
      }
    }
    return `${head}${espNav(ctx, 'sac')}${c.access === 'owner' ? commandBar(ctx, { id: 'sac', hint: false }) : ''}<div class="esp-sac">${c.access === 'owner' ? giftsCard(ctx) : ''}${purse(ctx, c)}${carry(ctx, d, c)}${cote(ctx, c, inv)}${inventory(ctx, c, inv, d)}</div>`;
  },
  actions: {
    // 3.1 (JO1) : liste ou grille (retenue sur l'appareil), « Équiper sur… », emplacement de la silhouette
    'fss-vue': (el, ctx) => { retenirVue(el.value); ctx.set({}); },
    'fss-equip-on': (el, ctx) => { const c = shownChar(ctx); if (c?.access === 'owner') equiperSurMenu(ctx, c, el.dataset.id); },
    'fss-slot': (el, ctx) => { const c = shownChar(ctx); if (c?.access === 'owner') emplacementMenu(ctx, c, el.dataset.slot); },
    'sac-money': (el, ctx) => moneyFlow(ctx, shownChar(ctx), el.dataset.m),
    // poids du SRD inscrits sur les objets qui n'en ont pas (fiches 1.x, imports) : un geste du joueur, chaque ligne annulable
    'sac-fillw': async (el, ctx) => {
      const c = shownChar(ctx); if (!c || c.access !== 'owner') return;
      const miss = missingWeights(c.sheet?.inventory, EQ);
      if (!miss.fill.length) return;
      el.disabled = true;
      try {
        for (const f of miss.fill) await act(ctx, shownChar(ctx), 'itemUpdate', { id: f.id, weight: f.weight }, { silent: true });
        ctx.toast(ctx.t('g1.carry.filled', { n: miss.fill.length }), { type: 'ok' });
      } finally { el.disabled = false; }
    },
    'sac-use': (el, ctx) => act(ctx, shownChar(ctx), 'itemUse', { id: el.dataset.id, n: 1 }),
    'sac-plus': (el, ctx) => {
      const c = shownChar(ctx);
      const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id);
      if (it) return act(ctx, c, 'itemSet', { id: it.id, qty: (it.qty || 0) + 1 });
      return null;
    },
    'sac-attune': (el, ctx) => act(ctx, shownChar(ctx), 'attune', { id: el.dataset.id }),
    // 2.0 : l'éditeur complet (objets v2) remplace la petite fenêtre 1.x
    'sac-edit': (el, ctx) => { const c = shownChar(ctx); const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id); if (it) itemEditor(ctx, c, it); },
    'sac-rm': async (el, ctx) => {
      const c = shownChar(ctx); const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id); if (!it) return;
      if (!(await ctx.confirm(ctx.t('espace.inv.removeQ', { name: nameOf(ctx, it), n: it.qty }), { danger: true, ok: ctx.t('espace.inv.remove') }))) return;
      await act(ctx, c, 'itemRemove', { id: it.id });
    },
  },
  forms: {
    'sac-add': async (form, ctx, v) => {
      const name = String(v.name || '').trim();
      if (!name) { form.querySelector('[name="name"]')?.focus(); return; }
      const qty = Math.max(1, Math.min(9999, Math.trunc(Number(v.qty)) || 1));
      if (!(Number(v.qty) >= 1 && Number(v.qty) <= 9999)) { ctx.toast(ctx.t('g1.err.qty'), { type: 'warn' }); form.querySelector('[name="qty"]')?.focus(); return; }
      ctx.ui.lastCat = v.cat;
      // objet du SRD reconnu par son nom (FR ou EN) : poids, prix, catégorie et profil d'arme ou d'armure ; sinon objet libre
      // (un objet du même nom déjà dans le sac garde sa ligne : la quantité s'ajoute, comme en 1.x)
      const c = shownChar(ctx);
      const same = (c?.sheet?.inventory || []).find((x) => [x.name, x.nameEn].some((n) => normTitle(n) && normTitle(n) === normTitle(name)));
      let m = await srdMatch(name);
      const done = (res) => { if (res) { const n = form.querySelector('[name="name"]'); n.value = ''; form.querySelector('[name="qty"]').value = '1'; n.focus(); } };
      if (same) {
        // même objet déjà dans le sac : un objet du SRD rejoint sa ligne (sa catégorie est celle du SRD, pas la catégorie
        // restée sélectionnée, QA J-17) ; un objet libre dans une AUTRE catégorie fait une nouvelle ligne, et le message le dit (B-20)
        const srdCat = m ? srdItemArgs(m.rec, m.kind, ctx.lang).cat : null;
        if (same.cat === (v.cat || 'gear') || (srdCat && srdCat === same.cat)) return done(await act(ctx, c, 'itemSet', { id: same.id, qty: (Number(same.qty) || 0) + qty }));
        return done(await act(ctx, c, 'itemAdd', { name, qty, cat: v.cat || 'gear' }));
      }
      // un nom qui est aussi celui d'un objet MAGIQUE du SRD : on demande (un objet maison ne devient pas magique en douce, QA J-04)
      if (m?.kind === 'magic') {
        const srdName = ctx.lang === 'en' ? m.rec.n : `${m.rec.n}${m.rec.fr ? ` (${m.rec.fr})` : ''}`;
        const useSrd = await ctx.confirm(ctx.t('g1.quick.magicAsk', { name, srd: srdName }), { title: ctx.t('g1.quick.magicTitle'), ok: ctx.t('g1.quick.useSrd'), cancel: ctx.t('g1.quick.useMine') });
        if (!useSrd) m = null;
      }
      const args = m ? { ...srdItemArgs(m.rec, m.kind, ctx.lang), qty } : { name, qty, cat: v.cat || 'gear' };
      done(await act(ctx, c, 'itemAdd', args));
    },
  },
};
