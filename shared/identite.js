// 3.2 (lot 8, AD10) : identité de l'instance, logique pure partagée par le serveur (validation, services/identite.js)
// et le client (réglages, écran de connexion, page d'accueil publique).
// Identité : nom, emblème (un des emblèmes dessinés de l'appli, ou une petite image importée en PNG/WebP/JPEG, jamais du
// SVG), deux couleurs (#rrggbb). Page d'accueil publique : COUPÉE par défaut ; une campagne n'y figure que si son MJ l'a
// demandé (nom et présentation écrits par lui), jamais autre chose.

/** Emblèmes dessinés (mêmes noms que web/src/core/icons.js MOTIFS ; test/web/identite.test.js le vérifie). */
export const EMBLEMES = Object.freeze(['blason', 'livre', 'boussole', 'enclume', 'lune', 'chope', 'botte', 'coffre', 'crochets',
  'baguette', 'lampe', 'totem', 'oeil', 'spirale', 'fleur', 'feuille', 'epi', 'sceau', 'bougie']);
export const NOM_MAX = 60;
export const TEXTE_MAX = 1000;
export const PITCH_MAX = 300;
/** Image importée : data URL de 96 Ko au plus (le navigateur la réduit à 256 px avant l'envoi). */
export const IMAGE_MAX = 96 * 1024;
const IMAGE_RE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const COULEUR_RE = /^#[0-9a-f]{6}$/;

export const IDENTITE_DEFAUT = Object.freeze({
  name: '', emblem: Object.freeze({ kind: 'builtin', id: 'blason' }), colors: Object.freeze({ primary: '#7a4b2a', accent: '#c9a227' }),
  publicPage: Object.freeze({ on: false, text: Object.freeze({ fr: '', en: '' }) }),
});

/** Couleur valide (#rrggbb, minuscules) ou null. */
export const couleur = (v) => { const s = String(v ?? '').trim().toLowerCase(); return COULEUR_RE.test(s) ? s : null; };

/**
 * Valide une identité envoyée : { ok: true, value } ou { ok: false, field, reason }. Champs absents : valeur actuelle.
 * @param {any} input
 * @param {any} [actuelle]
 */
export function validerIdentite(input, actuelle = IDENTITE_DEFAUT) {
  const cur = lireIdentite(actuelle);
  const v = { ...cur, colors: { ...cur.colors }, publicPage: { ...cur.publicPage, text: { ...cur.publicPage.text } } };
  const i = input && typeof input === 'object' ? input : {};
  if (i.name !== undefined) {
    const n = String(i.name ?? '').replace(/\s+/g, ' ').trim();
    if (n.length > NOM_MAX) return { ok: false, field: 'name', reason: 'too_long' };
    v.name = n;
  }
  if (i.emblem !== undefined) {
    const e = i.emblem;
    if (e && e.kind === 'builtin' && EMBLEMES.includes(e.id)) v.emblem = { kind: 'builtin', id: e.id };
    else if (e && e.kind === 'image' && typeof e.data === 'string' && e.data.length <= IMAGE_MAX && IMAGE_RE.test(e.data)) v.emblem = { kind: 'image', data: e.data };
    else return { ok: false, field: 'emblem', reason: 'invalid' };
  }
  if (i.colors !== undefined) {
    for (const k of ['primary', 'accent']) {
      if (i.colors?.[k] === undefined) continue;
      const c = couleur(i.colors[k]);
      if (!c) return { ok: false, field: `colors.${k}`, reason: 'invalid' };
      v.colors[k] = c;
    }
  }
  if (i.publicPage !== undefined) {
    const p = i.publicPage || {};
    if (p.on !== undefined) v.publicPage.on = p.on === true;
    for (const lg of ['fr', 'en']) {
      if (p.text?.[lg] === undefined) continue;
      const t = String(p.text[lg] ?? '').trim();
      if (t.length > TEXTE_MAX) return { ok: false, field: `publicPage.text.${lg}`, reason: 'too_long' };
      v.publicPage.text[lg] = t;
    }
  }
  return { ok: true, value: v };
}

/** Identité rangée (JSON ou objet), complétée par les valeurs par défaut ; tout champ abîmé reprend sa valeur par défaut. */
export function lireIdentite(raw) {
  let o = raw;
  if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch { o = null; } }
  if (!o || typeof o !== 'object') o = {};
  const d = IDENTITE_DEFAUT;
  const e = o.emblem;
  const emblem = e?.kind === 'builtin' && EMBLEMES.includes(e.id) ? { kind: 'builtin', id: e.id }
    : e?.kind === 'image' && typeof e.data === 'string' && e.data.length <= IMAGE_MAX && IMAGE_RE.test(e.data) ? { kind: 'image', data: e.data } : { ...d.emblem };
  return {
    name: typeof o.name === 'string' ? o.name.slice(0, NOM_MAX) : '',
    emblem,
    colors: { primary: couleur(o.colors?.primary) || d.colors.primary, accent: couleur(o.colors?.accent) || d.colors.accent },
    publicPage: { on: o.publicPage?.on === true, text: { fr: String(o.publicPage?.text?.fr ?? '').slice(0, TEXTE_MAX), en: String(o.publicPage?.text?.en ?? '').slice(0, TEXTE_MAX) } },
  };
}
