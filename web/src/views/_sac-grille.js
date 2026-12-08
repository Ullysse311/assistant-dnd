/* Sac en grille (3.1, lot 5, chantier fiche-sac-sorts, JO1) : chaque objet est une case (icône de sa catégorie, liseré
   de sa rareté, quantité, charges, harmonisation, « non identifié »), à côté de la liste (bascule retenue sur
   l'appareil). Toucher une case ouvre l'objet (fiche de l'objet, comme dans la liste) ; l'appui long et le survol
   gardent l'aperçu ; à la souris, une case se glisse sur la silhouette ; « Équiper sur… » pour le clavier et le doigt.
   Icônes de catégorie : tracés originaux (24 × 24, au trait). */
import { inconnu, emplacementsVisibles, RANG_RARETE } from './_sac-logic.js';
import { ITEM_CATEGORIES } from '../../../shared/rules/index.js';

const ICONES = {
  weapon: '<path d="M5 19L15 9M15 9l3-5 2 2-5 3M4 20l2-2M7 14l3 3"/>',
  ammo: '<path d="M4 20L18 6M18 6h-5M18 6v5M6 14l3 3M4 16l3 3"/>',
  armor: '<path d="M7 4h10l3 4-2 2v9l-6 2-6-2v-9L4 8zM9 4l3 3 3-3"/>',
  tool: '<path d="M13 7l4 4M11 9l6-6 4 4-6 6M11 9l-7 7a2 2 0 0 0 3 3l7-7"/>',
  consumable: '<path d="M9 3h6M10 3v5l-5 9a3 3 0 0 0 3 4h8a3 3 0 0 0 3-4l-5-9V3M7 14h10"/>',
  gear: '<path d="M8 7V5a4 4 0 0 1 8 0v2M5 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM9 13h6v4H9z"/>',
  magic: '<path d="M12 3l2.4 5.6L20 9.5l-4.3 3.9 1.2 6.1L12 16.6l-4.9 2.9 1.2-6.1L4 9.5l5.6-.9z"/>',
  treasure: '<path d="M4 8c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 8v4c0 1.7 3.6 3 8 3s8-1.3 8-3V8M4 12v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4"/>',
  quest: '<path d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM7 4a2 2 0 0 0-2 2v2h2M10 9h6M10 13h4"/><circle cx="16" cy="16" r="2"/>',
  personal: '<path d="M12 21a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM9.5 11.6L12 5l2.5 6.6"/>',
  misc: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>',
  inconnu: '<path d="M6 9h12l-1 11H7zM9 9V7a3 3 0 0 1 6 0v2"/><path d="M10.6 13.2a1.6 1.6 0 1 1 2 1.6c-.4.2-.6.5-.6.9v.5M12 18.2v.01"/>',
};
/** Icône d'une catégorie d'objet (SVG au trait de la couleur du texte). */
export function iconeObjet(cat, cls = 'fss-ic') {
  const d = ICONES[cat] || ICONES.misc;
  return `<svg class="${cls}" viewBox="0 0 24 24" focusable="false" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`;
}
export const CATS_ICONES = Object.keys(ICONES);

/**
 * Grille des objets. o : { own, attuned (Set), peek(it) → attributs d'aperçu, nom(it), revele (Set d'ids qui viennent
 * d'être identifiés) }. Les objets non identifiés montrent « Objet inconnu », sans rareté ni effets.
 */
export function grilleHtml(ctx, c, inv, o) {
  const { esc, th, icon } = ctx;
  const rang = (it) => RANG_RARETE[it.rarity] || 0;
  const ordre = ITEM_CATEGORIES.map((x) => x.id);
  const list = [...inv].sort((a, b) => (ordre.indexOf(a.cat || 'misc') - ordre.indexOf(b.cat || 'misc')) || (rang(b) - rang(a)));
  const tile = (it) => {
    const x = inconnu(it);
    const nm = x ? ctx.t('fss.sac.unknown') : o.nom(it);
    const at = o.attuned.has(it.id);
    const ch = !x && it.charges ? `<span class="fss-t-ch" aria-hidden="true">${Array.from({ length: Math.min(10, it.charges.max) }, (_, i) => `<i${i < it.charges.value ? ' class="on"' : ''}></i>`).join('')}${it.charges.max > 10 ? '…' : ''}</span>` : '';
    const sr = [
      x ? ctx.t('fss.sac.unknownSr') : it.rarity ? ctx.t('g1.rarity.' + it.rarity) : '',
      it.qty > 1 ? `×${it.qty}` : '',
      it.equipped ? ctx.t('g1.item.equippedPill') : '',
      at ? ctx.termText('Attuned', 'Harmonisé') : '',
      !x && it.charges ? ctx.t('g1.item.chargesShort', { n: it.charges.value, max: it.charges.max }) : '',
    ].filter(Boolean).join(', ');
    // un objet inconnu se porte s'il se voit arme ou armure (emplacementsVisibles)
    const portable = emplacementsVisibles(it).length > 0;
    const drag = o.own && portable ? ` data-fss-drag="${esc(it.id)}"` : '';
    // « Équiper sur… » : seulement pour un objet qui se porte (ou déjà équipé, pour le retirer)
    const menu = o.own && (portable || it.equipped);
    // 3.1 (contact journal-fiche, JO11) : « Identifier » un objet inconnu du sac (action globale jf-identify : la feuille
    // des moyens ouverts par le MJ, ou « seul le MJ peut le révéler ») ; seulement sur la projection du serveur (unknownId)
    const ident = o.own && x && it.unknownId;
    return `<li class="fss-tile${it.equipped ? ' eq' : ''}${menu || ident ? ' m' : ''}${x ? ' fss-inconnu' : ''}${o.revele?.has(it.id) ? ' fss-revele' : ''}" data-key="gt-${esc(it.id)}"${!x && it.rarity ? ` data-rarity="${esc(it.rarity)}"` : ''}${x ? ' data-unidentified="true"' : ''}${drag}>
      <button type="button" class="fss-t-b" data-a="g1-item-open" data-char="${esc(c.id)}" data-id="${esc(it.id)}" aria-label="${esc(ctx.t('g1.item.open', { name: nm }) + (sr ? ` (${sr})` : ''))}"${x ? '' : o.peek(it)}>
        ${iconeObjet(x ? 'inconnu' : it.cat || 'misc')}<span class="fss-t-n">${esc(nm)}</span>${it.qty > 1 ? `<b class="fss-t-q num" aria-hidden="true">×${it.qty}</b>` : ''}${ch}
        ${it.equipped ? `<span class="fss-t-eq" aria-hidden="true">${icon('check')}</span>` : ''}${at ? `<span class="fss-t-at" aria-hidden="true">${icon('spark')}</span>` : ''}</button>
      ${ident ? `<button type="button" class="fss-t-id iconbtn sm" data-a="jf-identify" data-char="${esc(c.id)}" data-item="${esc(it.id)}" aria-label="${esc(ctx.t('fss.sac.identifyLong'))}" title="${esc(ctx.t('fss.sac.identify'))}">${icon('search')}</button>` : ''}
      ${menu ? `<button type="button" class="fss-t-menu iconbtn sm" data-a="fss-equip-on" data-id="${esc(it.id)}" aria-label="${esc(ctx.t('fss.sac.equipOnLong', { name: nm }))}" title="${esc(ctx.t('fss.sac.equipOn'))}">${icon('shield')}</button>` : ''}</li>`;
  };
  return list.length ? `<ul class="fss-grille" data-key="fss-grille" aria-label="${esc(ctx.t('fss.sac.gridLabel', { n: list.length }))}">${list.map(tile).join('')}</ul>`
    : `<div class="empty"><p>${th('espace.inv.empty')}</p></div>`;
}
