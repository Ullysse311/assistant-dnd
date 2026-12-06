/* 2.4 (lot 3, J2) : préparer l'expédition. Module pur, partagé par le serveur (services/packing.js, rappel de la veille)
   et le client (views/_preparer.js).

   Sur une expédition validée, une liste commune aux inscrits : ce dont le groupe a besoin (rations et outres pour la
   durée prévue, lumière, soins, corde, plus les lignes ajoutées par l'organisateur ou le MJ), ce que chaque personnage
   apporte (promesse du joueur, préremplie depuis son sac) et ce qui manque. Méthode propre au Grimoire : une ration par
   personne et par jour (une ration = un jour de nourriture), une outre par personne, deux sources de lumière, une potion
   de guérison par personne, une trousse de soins et une corde pour le groupe ; l'organisateur ajuste.

   data.packing de l'expédition : { days, off: [id de base retirés], custom: [{ id, label, need }],
   pledges: { [characterId]: { userId, items: { [id]: qty }, at } } } — écrit par les routes /packing seulement. */

export const PACK_LIMITS = Object.freeze({ days: 60, custom: 10, label: 60, need: 99, qty: 999 });
/** Besoins de base : par personne et par jour, par personne, ou pour le groupe. names : noms d'objets reconnus dans un sac. */
export const PACK_BASE = Object.freeze([
  Object.freeze({ id: 'rations', fr: 'Rations', en: 'Rations', per: 'person-day', names: ['Rations', 'Ration', 'Rations (1 day)', 'Rations (1 jour)'] }),
  Object.freeze({ id: 'water', fr: 'Outres d’eau', en: 'Waterskins', per: 'person', names: ['Waterskin', 'Outre', 'Outre d’eau', 'Gourde'] }),
  Object.freeze({ id: 'light', fr: 'Lumière (torches, lanterne)', en: 'Light (torches, lantern)', per: 'group', need: 2, names: ['Torch', 'Torche', 'Lantern', 'Lanterne', 'Hooded Lantern', 'Lanterne à capote', 'Bullseye Lantern', 'Lanterne sourde', 'Lamp', 'Lampe'] }),
  Object.freeze({ id: 'healing', fr: 'Potions de guérison', en: 'Potions of Healing', per: 'person', names: ['Potion of Healing', 'Potion de guérison', 'Potion de soins'] }),
  Object.freeze({ id: 'healerkit', fr: 'Trousse de soins', en: 'Healer’s Kit', per: 'group', need: 1, names: ["Healer's Kit", 'Healer’s Kit', 'Trousse de soins', 'Kit de soins'] }),
  Object.freeze({ id: 'rope', fr: 'Corde', en: 'Rope', per: 'group', need: 1, names: ['Rope', 'Corde', 'Corde de chanvre', 'Corde en soie'] }),
]);
/** Capacités dont l'absence est signalée (shared/synergies.js). */
export const PACK_GAPS = Object.freeze(['healer', 'darkvision', 'scout']);

const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const nrm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (s) => nrm(s).replace(/ /g, '-').slice(0, 40);

/** data.packing normalisé (valeurs par défaut, bornes). */
export function packingOf(data) {
  const p = data?.packing && typeof data.packing === 'object' ? data.packing : {};
  return {
    days: Math.max(1, Math.min(PACK_LIMITS.days, int(p.days, 1) || 1)),
    off: Array.isArray(p.off) ? p.off.filter((id) => PACK_BASE.some((b) => b.id === id)) : [],
    custom: (Array.isArray(p.custom) ? p.custom : []).filter((c) => c && String(c.label || '').trim()).slice(0, PACK_LIMITS.custom)
      .map((c) => ({ id: String(c.id || `c-${slug(c.label)}`), label: String(c.label).trim().slice(0, PACK_LIMITS.label), need: Math.max(1, Math.min(PACK_LIMITS.need, int(c.need, 1) || 1)) })),
    pledges: p.pledges && typeof p.pledges === 'object' && !Array.isArray(p.pledges) ? p.pledges : {},
  };
}
/** Le groupe a-t-il commencé à préparer (promesse, durée ou liste changée) ? */
export const packingStarted = (data) => !!(data?.packing && typeof data.packing === 'object' && (Object.keys(data.packing.pledges || {}).length || data.packing.days || (data.packing.custom || []).length || (data.packing.off || []).length));

/** Besoins de l'expédition : [{ id, label: { fr, en }, need, custom }]. people : nombre d'inscrits. */
export function packNeeds(data, people) {
  const p = packingOf(data);
  const n = Math.max(1, int(people, 1));
  const base = PACK_BASE.filter((b) => !p.off.includes(b.id)).map((b) => ({
    id: b.id, label: { fr: b.fr, en: b.en }, custom: false,
    need: b.per === 'person-day' ? n * p.days : b.per === 'person' ? n : b.need || 1,
  }));
  return [...base, ...p.custom.map((c) => ({ id: c.id, label: { fr: c.label, en: c.label }, need: c.need, custom: true }))];
}

/** Quantité d'un besoin de base dans un inventaire de fiche (noms français ou anglais). */
export function bagCount(inventory, id) {
  const b = PACK_BASE.find((x) => x.id === id);
  if (!b) return 0;
  const names = new Set(b.names.map(nrm));
  return (Array.isArray(inventory) ? inventory : []).reduce((t, it) => t + ([it?.name, it?.nameEn].some((x) => x && names.has(nrm(x))) ? Math.max(0, int(it.qty, 1)) : 0), 0);
}
/** Promesse préremplie depuis un sac : { id: qty } pour les besoins de base (plafonnée au besoin du groupe). */
export function prefill(inventory, needs) {
  const out = {};
  for (const n of needs) { if (!n.custom) { const q = Math.min(bagCount(inventory, n.id), n.need); if (q) out[n.id] = q; } }
  return out;
}

/**
 * État de la liste : [{ id, label, need, have, missing, who: [{ characterId, qty }] }].
 * signups : inscrits [{ userId, characterId }] — seules les promesses des personnages inscrits comptent.
 */
export function packStatus(data, signups) {
  const list = Array.isArray(signups) ? signups.filter((s) => s && s.characterId) : [];
  const p = packingOf(data);
  const needs = packNeeds(data, list.length);
  const inParty = new Set(list.map((s) => s.characterId));
  return needs.map((n) => {
    const who = Object.entries(p.pledges).filter(([cid, pl]) => inParty.has(cid) && int(pl?.items?.[n.id]) > 0).map(([characterId, pl]) => ({ characterId, qty: Math.min(PACK_LIMITS.qty, int(pl.items[n.id])) }));
    const have = who.reduce((t, w) => t + w.qty, 0);
    return { ...n, have, missing: Math.max(0, n.need - have), who };
  });
}
/** Ce qui manque encore : [{ id, label, n }]. */
export const packMissing = (data, signups) => packStatus(data, signups).filter((x) => x.missing > 0).map((x) => ({ id: x.id, label: x.label, n: x.missing }));
/** Texte court de ce qui manque dans une langue : « Rations ×4, Corde ». */
export const missingText = (missing, lang = 'fr') => (missing || []).map((m) => `${m.label?.[lang === 'en' ? 'en' : 'fr'] || m.label?.fr || ''}${m.n > 1 ? ` ×${m.n}` : ''}`).join(', ');

/** Nettoie une promesse reçue : { id: qty } pour les besoins connus (0 retiré). */
export function cleanPledge(items, needs) {
  const ids = new Set(needs.map((n) => n.id));
  const out = {};
  if (!items || typeof items !== 'object' || Array.isArray(items)) return out;
  for (const [k, v] of Object.entries(items)) {
    const q = int(v, 0);
    if (ids.has(k) && q > 0) out[k] = Math.min(PACK_LIMITS.qty, q);
  }
  return out;
}
