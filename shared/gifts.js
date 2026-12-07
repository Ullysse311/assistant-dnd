// « Donner à… » (2.4, lot 3, J4) : logique pure partagée par le serveur (services/gifts.js), le client (_dons.js) et le
// connecteur. Un don va d'un personnage à celui d'un autre joueur : un objet du sac (avec ses effets déclarés) ou une
// somme d'argent, qui peut régler une dette. Il part du sac du donneur tout de suite, arrive quand l'autre accepte, revient
// au donneur s'il refuse ou si le donneur annule ; après coup, celui qui l'a reçu peut le rendre.

/** Limites : dons en attente par joueur, durée de conservation des dons réglés, quantités. */
export const GIFT_LIMITS = Object.freeze({ pending: 20, keepDays: 30, maxQty: 9999, maxCp: 10_000_000, note: 200 });
/** États d'un don. */
export const GIFT_STATUS = Object.freeze(['pending', 'accepted', 'declined', 'cancelled', 'returned']);
/** Pièces et leur valeur en pc. */
export const GIFT_COINS = Object.freeze({ cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 });

/** Somme { amount, unit } → pc (null si invalide : montant entier positif, pièce connue). */
export function moneyCp(amount, unit) {
  const n = Number(amount);
  const k = GIFT_COINS[unit];
  if (!k || !Number.isInteger(n) || n <= 0) return null;
  const cp = n * k;
  return cp <= GIFT_LIMITS.maxCp ? cp : null;
}
/** pc → { amount, unit } dans la plus grande pièce qui tombe juste (po d'abord, jamais pp ni pe). */
export function cpToMoney(cp) {
  const n = Math.max(0, Math.trunc(Number(cp) || 0));
  if (n && n % 100 === 0) return { amount: n / 100, unit: 'gp' };
  if (n && n % 10 === 0) return { amount: n / 10, unit: 'sp' };
  return { amount: n, unit: 'cp' };
}
/** Nom d'un objet donné dans une langue (« Rope (Corde) » en français si les deux noms diffèrent). */
export function giftItemName(item, lang = 'fr') {
  const en = String(item?.nameEn || '').trim(), fr = String(item?.name || '').trim();
  if (lang === 'en') return en || fr;
  return en && fr && en.toLowerCase() !== fr.toLowerCase() ? `${en} (${fr})` : fr || en;
}
const COIN_ABBR = { fr: { cp: 'pc', sp: 'pa', ep: 'pe', gp: 'po', pp: 'pp' }, en: { cp: 'cp', sp: 'sp', ep: 'ep', gp: 'gp', pp: 'pp' } };
/** Ce qui est donné, en clair : « Corde ×2 » ou « 15 po ». */
export function giftWhat(g, lang = 'fr') {
  const L = lang === 'en' ? 'en' : 'fr';
  if (g?.kind === 'money') return `${g.amount} ${COIN_ABBR[L][g.unit] || g.unit}`;
  const q = Number(g?.qty || g?.item?.qty || 1);
  return `${giftItemName(g?.item, L)}${q > 1 ? ` ×${q}` : ''}`;
}
/** Dons qui attendent ma réponse (je reçois) et mes dons en attente (je donne), d'une liste vue par moi. */
export function splitGifts(items, me) {
  const list = Array.isArray(items) ? items : [];
  return {
    incoming: list.filter((g) => g.status === 'pending' && g.to?.userId === me),
    outgoing: list.filter((g) => g.status === 'pending' && g.from?.userId === me),
    done: list.filter((g) => g.status !== 'pending'),
  };
}
/** Personnages à qui donner : actifs, d'un autre joueur ou à moi (sauf celui qui donne), triés par nom. */
export function giftTargets(chars, fromId, me, gmIds = new Set()) {
  return (Array.isArray(chars) ? chars : [])
    .filter((c) => c && c.id !== fromId && c.status === 'active' && !gmIds.has(c.ownerId))
    .sort((a, b) => Number(a.ownerId === me) - Number(b.ownerId === me) || String(a.name).localeCompare(String(b.name)));
}
