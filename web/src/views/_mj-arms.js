/* Armoiries : description normalisée → SVG. Dessins originaux (formes d'écu, partitions, meubles simples),
   couleurs héraldiques ; aucune image sous droits. Logique pure (sans DOM) : testée par test/web/mj.test.js.
   Une description : { v: 1, shape, division, t1, t2, charge, t3, motto }. Toute valeur inconnue est remplacée
   par la valeur par défaut ; la devise est échappée : le SVG produit peut être inséré tel quel. */
import { esc } from '../core/util.js';

export const TINCTURES = {
  or: { hex: '#e8b62c', metal: true, en: 'Or', fr: 'Or' },
  argent: { hex: '#f3f1ea', metal: true, en: 'Argent', fr: 'Argent' },
  gules: { hex: '#c0262d', metal: false, en: 'Gules', fr: 'Gueules' },
  azure: { hex: '#2456a6', metal: false, en: 'Azure', fr: 'Azur' },
  vert: { hex: '#23804a', metal: false, en: 'Vert', fr: 'Sinople' },
  purpure: { hex: '#77307f', metal: false, en: 'Purpure', fr: 'Pourpre' },
  sable: { hex: '#1d1b1a', metal: false, en: 'Sable', fr: 'Sable' },
};
export const SHAPES = {
  heater: { d: 'M6 6H94V54C94 84 73 104 50 114C27 104 6 84 6 54Z' },
  french: { d: 'M6 6H94V94Q94 104 84 104H60L50 114L40 104H16Q6 104 6 94Z' },
  round: { d: 'M50 12A47 47 0 1 1 49.99 12Z' },
  kite: { d: 'M50 4L94 28Q94 78 50 116Q6 78 6 28Z' },
  banner: { d: 'M8 6H92V112H8Z' },
};
// partitions (champ 1 partout, puis ce qui est en champ 2)
export const DIVISIONS = {
  plain: '',
  perPale: '<rect x="50" y="0" width="50" height="120"/>',
  perFess: '<rect x="0" y="58" width="100" height="62"/>',
  perBend: '<path d="M0 0L100 120H0Z"/>',
  perBendSinister: '<path d="M100 0L0 120H100Z"/>',
  quarterly: '<rect x="50" y="0" width="50" height="58"/><rect x="0" y="58" width="50" height="62"/>',
  perSaltire: '<path d="M0 0L50 58L0 120ZM100 0L50 58L100 120Z"/>',
  perChevron: '<path d="M0 120L50 52L100 120Z"/>',
  chief: '<rect x="0" y="0" width="100" height="32"/>',
  pale: '<rect x="37" y="0" width="26" height="120"/>',
  fess: '<rect x="0" y="45" width="100" height="26"/>',
  bend: '<path d="M-6 6L6 -6L106 114L94 126Z"/>',
  cross: '<rect x="41" y="0" width="18" height="120"/><rect x="0" y="47" width="100" height="18"/>',
  saltire: '<path d="M-4 4L4 -4L104 116L96 124ZM104 4L96 -4L-4 116L4 124Z"/>',
  bordure: 'BORDURE',
};
function star(cx, cy, r1, r2, n = 5) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r2 : r1, a = -Math.PI / 2 + (i * Math.PI) / n;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}
// meubles : tracés remplis (centre vers 50,56), règle de remplissage, détails sombres facultatifs
export const CHARGES = {
  none: null,
  mullet: { d: star(50, 56, 20, 8.5) },
  crescent: { d: 'M35.16 49.81A18 18 0 1 0 64.84 49.81A15 15 0 1 1 35.16 49.81Z' },
  bezant: { d: 'M50 40A16 16 0 1 1 49.99 40Z' },
  annulet: { d: 'M50 38A18 18 0 1 1 49.99 38ZM50 46A10 10 0 1 0 50.01 46Z', rule: 'evenodd' },
  tower: { d: 'M36 80V46H33V34h6v5h5v-5h6v5h5v-5h6v12h-3v34Z', detail: 'M46 80V70a4 4 0 0 1 8 0v10ZM42 50h3v6h-3ZM55 50h3v6h-3Z' },
  key: { d: 'M50 28A9 9 0 1 1 49.99 28ZM50 32A5 5 0 1 0 50.01 32ZM47.5 46h5v32h-5ZM52.5 66h8v4h-8ZM52.5 73h6v4h-6Z', rule: 'evenodd' },
  sword: { d: 'M47.5 64V34l2.5-8 2.5 8V64ZM39 64h22v5H39ZM48 69h4v9h-4ZM50 77A3.5 3.5 0 1 1 49.99 77Z' },
  tree: { d: 'M46.5 66h7v15h-7ZM50 30c10 0 17 7 17 16 0 9-7 16-17 16s-17-7-17-16c0-9 7-16 17-16Z', detail: 'M50 62v-10M50 52l-5-5M50 55l6-6' },
  flame: { d: 'M50 28c4 9 15 13 15 27a15 15 0 0 1-30 0c0-7 4-11 6-16 2 3 3 6 3 9 0-8 2-14 6-20Z' },
  tankard: { d: 'M37 42h22v34a3 3 0 0 1-3 3H40a3 3 0 0 1-3-3ZM59 49h5a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-5v-4h5a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-5ZM35 37h26v6H35Z', detail: 'M43 48v24M50 48v24' },
  crown: { d: 'M32 72V44l9 10 9-16 9 16 9-10v28Z', detail: 'M32 66h36' },
  feather: { d: 'M62 28C46 32 36 48 38 76l3 6 3-8c18-6 24-26 18-46Z', detail: 'M41 80L58 36' },
};
export const SHAPE_IDS = Object.keys(SHAPES);
export const DIVISION_IDS = Object.keys(DIVISIONS);
export const CHARGE_IDS = Object.keys(CHARGES);
export const TINCTURE_IDS = Object.keys(TINCTURES);

export const DEFAULT_ARMS = { v: 1, shape: 'heater', division: 'perBend', t1: 'azure', t2: 'or', charge: 'mullet', t3: 'argent', motto: '' };

/** Description validée (liste blanche) : on peut la stocker et la redessiner sans risque. */
export function normalize(a) {
  const x = a && typeof a === 'object' ? a : {};
  const ok = (v, list, def) => (list.includes(v) ? v : def);
  return {
    v: 1,
    shape: ok(x.shape, SHAPE_IDS, DEFAULT_ARMS.shape),
    division: ok(x.division, DIVISION_IDS, DEFAULT_ARMS.division),
    t1: ok(x.t1, TINCTURE_IDS, DEFAULT_ARMS.t1),
    t2: ok(x.t2, TINCTURE_IDS, DEFAULT_ARMS.t2),
    charge: ok(x.charge, CHARGE_IDS, DEFAULT_ARMS.charge),
    t3: ok(x.t3, TINCTURE_IDS, DEFAULT_ARMS.t3),
    motto: String(x.motto || '').replace(/\s+/g, ' ').trim().slice(0, 40),
  };
}

/** Règle des émaux : pas de métal sur métal ni de couleur sur couleur (le meuble contre le champ). */
export function tinctureClash(a) {
  const n = normalize(a);
  if (n.charge === 'none') return n.division !== 'plain' && n.division !== 'bordure' && ['chief', 'pale', 'fess', 'bend', 'cross', 'saltire'].includes(n.division) && TINCTURES[n.t1].metal === TINCTURES[n.t2].metal;
  const under = ['pale', 'fess', 'cross', 'saltire', 'bend'].includes(n.division) ? n.t2 : n.t1;
  return TINCTURES[n.t3].metal === TINCTURES[under].metal;
}

/** Le SVG complet. o : { id (pour les dégradés et le masque, unique dans la page), size, title } */
export function armsSvg(a, { id = 'arms', title = '', size = null } = {}) {
  const n = normalize(a);
  const uid = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
  const shape = SHAPES[n.shape].d;
  const c1 = TINCTURES[n.t1].hex, c2 = TINCTURES[n.t2].hex, c3 = TINCTURES[n.t3].hex;
  const outline = n.t3 === 'sable' ? '#f3f1ea' : '#1d1b1a';
  let field = `<rect x="0" y="0" width="100" height="120" fill="${c1}"/>`;
  if (n.division === 'bordure') field += `<path d="${shape}" fill="none" stroke="${c2}" stroke-width="18"/>`;
  else if (DIVISIONS[n.division]) field += `<g fill="${c2}">${DIVISIONS[n.division]}</g>`;
  const ch = CHARGES[n.charge];
  const charge = ch ? `<path d="${ch.d}" fill="${c3}" fill-rule="${ch.rule || 'nonzero'}" stroke="${outline}" stroke-width="1.3" stroke-linejoin="round"/>${ch.detail ? `<path d="${ch.detail}" fill="${outline}" stroke="${outline}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>` : ''}` : '';
  const motto = n.motto ? `<g class="arms-motto"><path d="M8 124h84l-6 7 6 7H8l6-7z" fill="#f3f1ea" stroke="#1d1b1a" stroke-width="1.2"/><text x="50" y="134.2" text-anchor="middle" font-family="Georgia, serif" font-size="${n.motto.length > 24 ? 6 : 8}" fill="#1d1b1a">${esc(n.motto)}</text></g>` : '';
  const h = n.motto ? 142 : 120;
  const dim = size ? ` width="${Number(size)}" height="${Math.round((Number(size) * h) / 100)}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${h}"${dim} role="img"${title ? ` aria-label="${esc(title)}"` : ' aria-hidden="true"'} class="arms-svg">`
    + `${title ? `<title>${esc(title)}</title>` : ''}<defs><clipPath id="cl-${uid}"><path d="${shape}"/></clipPath>`
    + `<linearGradient id="sh-${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient></defs>`
    + `<g clip-path="url(#cl-${uid})">${field}${charge}<rect x="0" y="0" width="100" height="120" fill="url(#sh-${uid})"/></g>`
    + `<path d="${shape}" fill="none" stroke="#1d1b1a" stroke-width="2.4" stroke-linejoin="round"/>${motto}</svg>`;
}

/** Blason en mots (aide à la lecture d'écran) : « Azure, per bend Or, a mullet Argent ». */
export function blazon(a, lang = 'fr', names = {}, tincture = null) {
  const n = normalize(a);
  const tn = tincture || ((id) => TINCTURES[id][lang === 'en' ? 'en' : 'fr']);
  const parts = [tn(n.t1)];
  if (n.division !== 'plain') parts.push(`${names[n.division] || n.division} ${tn(n.t2)}`);
  if (n.charge !== 'none') parts.push(`${names[n.charge] || n.charge} ${tn(n.t3)}`);
  return parts.join(', ');
}
