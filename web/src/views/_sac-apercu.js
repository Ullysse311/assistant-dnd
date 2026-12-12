/* Aperçu d'un objet du sac (survol, focus, appui long), commun à la vue « sac » et au module « inventaire » du tableau
   de bord. 3.1 (lot 5) : sorti de views/sac.js quand la vue est passée à la demande, pour que le module du tableau de
   bord (noyau) ne l'y ramène pas. */
import { COINS, ITEM_CATEGORIES } from '../../../shared/rules/index.js';
import { weaponLine, armorLine } from './_fiche-rendus.js';
import { fmtWeight, bestUnit } from './_g1-logic.js';
import { peekName } from './_peek.js';
import { bareName } from './_peek-logic.js';

const nameOf = (ctx, it) => (ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
const coinLabel = (ctx, id) => COINS.find((x) => x.id === id)?.[ctx.lang === 'en' ? 'en' : 'fr'] || id;
const valueText = (ctx, gp) => { const [n, u] = bestUnit(gp); return `${ctx.fmtNum(n)} ${coinLabel(ctx, u)}`; };

/**
 * Aperçu d'un objet du sac (survol, focus, appui long) : la règle du même nom (objet magique ou équipement de la version
 * de la campagne, contenu maison compris), sinon l'objet tel que le joueur l'a décrit (objet personnalisé).
 */
export function itemPeek(ctx, it, { attuned = false } = {}) {
  const lang = ctx.lang === 'en' ? 'en' : 'fr';
  const kinds = it.cat === 'magic' || it.rarity || it.attunement ? ['objet', 'equipement'] : ['equipement', 'objet'];
  return peekName(ctx, [it.nameEn, it.name].map(bareName), kinds, () => {
    const cat = ITEM_CATEGORIES.find((x) => x.id === (it.cat || 'misc'));
    const facts = [
      it.rarity ? [ctx.termText('Rarity', 'Rareté'), ctx.t('g1.rarity.' + it.rarity)] : null,
      it.weapon ? [ctx.termText('Damage', 'Dégâts'), weaponLine(it.weapon)] : null,
      it.armor ? [ctx.termText('Armor Class', 'Classe d’armure'), armorLine(it.armor)] : null,
      it.weight !== undefined ? [ctx.termText('Weight', 'Poids'), fmtWeight(it.weight, lang)] : null,
      it.value ? [ctx.termText('Cost', 'Prix'), valueText(ctx, it.value)] : null,
    ].filter(Boolean);
    const tags = [attuned ? ctx.termText('Attuned', 'Harmonisé') : it.attunement ? ctx.termText('Requires Attunement', 'Harmonisation requise') : '', it.equipped ? ctx.t('g1.item.equippedPill') : '',
      it.charges ? ctx.t('g1.item.chargesShort', { n: it.charges.value, max: it.charges.max }) : ''].filter(Boolean);
    return { kind: `${ctx.t('peek.custom')}${cat ? ` · ${cat[lang]}` : ''}`, name: nameOf(ctx, it), facts, tags, text: it.desc || it.note || '' };
  });
}
