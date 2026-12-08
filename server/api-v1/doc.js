// /api/v1 (3.1, lot 7, BK6) : partie GÉNÉRÉE de docs/API.md (tableau des routes de /api/v1), construite depuis le
// registre des routes (./routes.js), comme l'OpenAPI (./openapi.js). scripts/doc-api.mjs l'écrit entre les deux marqueurs
// ci-dessous ; test/server/api-v1-doc.test.js vérifie que docs/API.md, docs/openapi-v1.json et docs/openapi-v1.en.json
// sont à jour. Le reste de docs/API.md (routes de l'appli) reste écrit à la main : il décrit des centaines de routes avec
// leurs règles et le test api-doc.test.js le garde fidèle au serveur.
import { z } from 'zod';
import { ROUTES } from './routes.js';
import { PORTEES, TEXTES_PORTEES } from '../../shared/jetons-api.js';

export const MARQUE_DEBUT = '<!-- api-v1:debut (partie générée par `node scripts/doc-api.mjs` depuis server/api-v1/routes.js : ne pas modifier à la main) -->';
export const MARQUE_FIN = '<!-- api-v1:fin -->';

/** Échappe une cellule de tableau Markdown. */
const cellule = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');

/** Objet zod (en traversant optional, nullable, tableaux) ou null. */
function objetDe(s) {
  let x = s;
  for (let i = 0; i < 6 && x; i++) {
    if (x instanceof z.ZodObject) return x;
    if (x instanceof z.ZodOptional || x instanceof z.ZodNullable || x instanceof z.ZodDefault) x = x.unwrap?.() ?? x.def.innerType;
    else return null;
  }
  return null;
}
const facultatif = (s) => s.safeParse(undefined).success;

/** Forme courte d'un objet zod : « { type, title, body? } » ; tableaux « [ … ] ». */
export function forme(s, profondeur = 0) {
  if (s instanceof z.ZodArray) {
    const o = objetDe(s.element);
    return o && profondeur < 1 ? `[${forme(o, profondeur + 1)}]` : '[…]';
  }
  if (s instanceof z.ZodNullable) return forme(s.unwrap(), profondeur);
  const o = objetDe(s);
  if (!o) return '';
  const champs = Object.entries(o.shape).map(([k, v]) => {
    const enfant = v instanceof z.ZodArray && profondeur < 1 && objetDe(v.element) ? `: ${forme(v, profondeur + 1)}` : '';
    return `${k}${facultatif(v) ? '?' : ''}${enfant}`;
  });
  return `{ ${champs.join(', ')} }`;
}

/** Requête (query) : « ?type=&q=&limit= ». */
const requete = (q) => (q ? '?' + Object.keys(q.shape).map((k) => `${k}=`).join('&') : '');

/** La partie générée, marqueurs compris. */
export function docV1() {
  const lignes = [
    MARQUE_DEBUT,
    '',
    'Portées :',
    '',
    ...PORTEES.map((p) => `- \`${p}\` : ${TEXTES_PORTEES[p].fr}`),
    '',
    '| Méthode | Route | Portée | Corps / requête | Réponse |',
    '| --- | --- | --- | --- | --- |',
    '| GET | `/v1/openapi.json` | aucune (public) | `?lang=fr\\|en` | la description OpenAPI 3.1 (la même que `docs/openapi-v1.json`) |',
  ];
  for (const r of ROUTES) {
    const corps = r.corps ? forme(r.corps) : '';
    const req = requete(r.query);
    const entree = [req && `\`${req}\``, corps && `\`${corps}\``].filter(Boolean).join(' ; ');
    const sortie = forme(r.reponse.schema);
    const portee = `\`${r.portee}\`${r.mj ? ' + MJ' : ''}`;
    const texte = r.details ? `${r.resume.fr}. ${r.details.fr.replace(/\.$/, '')}` : r.resume.fr;
    const erreurs = r.erreurs.filter((c) => ![401, 429].includes(c)).join(', ');
    lignes.push(`| ${r.methode} | \`/v1${r.chemin}\` | ${portee} | ${cellule(entree)} | ${cellule(texte)} → ${r.reponse.statut}${sortie ? ` \`${cellule(sortie)}\`` : ''}${erreurs ? ` ; erreurs ${erreurs}` : ''} |`);
  }
  lignes.push('', MARQUE_FIN);
  return lignes.join('\n');
}

/** docs/API.md avec la partie générée remplacée (ou null si les marqueurs manquent). */
export function remplacerDoc(md) {
  const a = md.indexOf(MARQUE_DEBUT);
  const b = md.indexOf(MARQUE_FIN);
  if (a < 0 || b < a) return null;
  return md.slice(0, a) + docV1() + md.slice(b + MARQUE_FIN.length);
}
