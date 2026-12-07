// La Forge (QA2) : insertions HTML sans échappement visible dans le client (heuristique, sur l'arbre syntaxique).
// Analyse chaque fichier de web/src avec l'analyseur d'ESLint (espree, déjà là pour le lint ; rien n'est ajouté) :
//   - gabarit HTML (`…<balise…${x}…`) : une valeur insérée qui est un champ écrit par les membres (x.title, x.name,
//     x.body…) sans passer par esc(), md(), th() ou une fonction qui fabrique du HTML ;
//   - t('clé', { v: x.name }) inséré tel quel : t() n'échappe pas ses variables (th() le fait) ;
//   - innerHTML / outerHTML / insertAdjacentHTML qui reçoivent une variable ou un champ (le gabarit est vu plus haut).
// Les cas justifiés vont dans test/forge/donnees/html-exceptions.json (fichier + extrait + raison).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/** Champs qui portent du texte écrit par les membres (titres, noms, corps, notes…). */
export const CHAMPS_MEMBRES = new Set(['title', 'name', 'body', 'displayName', 'display_name', 'username', 'text', 'note', 'notes', 'desc', 'description',
  'reason', 'message', 'comment', 'answer', 'question', 'summary', 'caption', 'epitaph', 'email', 'content', 'tags', 'author', 'authorName', 'ownerName', 'actorName', 'characterName']);
/** Fonctions qui rendent un texte sûr pour du HTML. */
export const SURES = new Set(['esc', 'md', 'th', 'attr', 'escAttr', 'encodeURIComponent', 'Number', 'parseInt', 'parseFloat', 'Math', 'JSON', 'icon', 'num', 'sign', 'mod', 'pad', 'fmtNum', 'Boolean']);
/** Méthodes de texte qui gardent le texte tel quel (le champ reste à échapper). */
const TRANSPARENTES = new Set(['trim', 'toUpperCase', 'toLowerCase', 'slice', 'substring', 'join', 'toString', 'replace', 'replaceAll', 'padStart', 'padEnd', 'at', 'normalize', 'concat', 'trimStart', 'trimEnd']);

let espree = null;
function analyseur(racine) {
  if (!espree) espree = createRequire(path.join(racine, 'node_modules', 'eslint', 'package.json'))('espree');
  return espree;
}

const estHtml = (tpl) => tpl.quasis.some((q) => /<[a-zA-Z!/]/.test(q.value.cooked ?? q.value.raw));
const nomAppel = (c) => (c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null);

/** Valeurs suspectes dans une expression insérée telle quelle dans du HTML. */
function suspects(n, out, { variables = false } = {}) {
  if (!n) return;
  switch (n.type) {
    case 'MemberExpression':
      if (n.object.type === 'Identifier' && /^[A-Z][A-Z0-9_]*$/.test(n.object.name)) return; // constante du code (LIMITS.name : un nombre)
      if (!n.computed && CHAMPS_MEMBRES.has(n.property.name)) out.push(n);
      else if (variables) out.push(n);
      return;
    case 'Identifier': if (variables && n.name !== 'undefined') out.push(n); return;
    case 'ChainExpression': suspects(n.expression, out, { variables }); return;
    case 'ConditionalExpression': suspects(n.consequent, out, { variables }); suspects(n.alternate, out, { variables }); return;
    case 'LogicalExpression': if (n.operator !== '&&') suspects(n.left, out, { variables }); suspects(n.right, out, { variables }); return;
    case 'BinaryExpression': if (n.operator === '+') { suspects(n.left, out, { variables }); suspects(n.right, out, { variables }); } return;
    case 'TemplateLiteral': if (!estHtml(n)) for (const e of n.expressions) suspects(e, out, { variables }); return; // gabarit HTML : vu pour lui-même
    case 'AwaitExpression': suspects(n.argument, out, { variables }); return;
    case 'CallExpression': {
      const nom = nomAppel(n.callee);
      if (nom && SURES.has(nom)) return;
      if (n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && SURES.has(n.callee.object.name)) return; // Math.round(…)
      if (nom === 't') { for (const a of n.arguments.slice(1)) if (a.type === 'ObjectExpression') for (const p of a.properties) if (p.type === 'Property') suspects(p.value, out); return; }
      if (nom === 'String') { for (const a of n.arguments) suspects(a, out, { variables }); return; }
      if (n.callee.type === 'MemberExpression' && TRANSPARENTES.has(nom)) { suspects(n.callee.object, out, { variables }); return; }
      return; // autre fonction : supposée fabriquer du HTML sûr (ses propres gabarits sont analysés)
    }
    default:
  }
}

/** Suspects d'un fichier source : [{ ligne, extrait, regle }]. */
export function analyserSource(source, racine, fichier = '?') {
  const E = analyseur(racine);
  let ast;
  try { ast = E.parse(source, { ecmaVersion: 'latest', sourceType: 'module', range: true, loc: true }); } catch (e) { return [{ ligne: e.lineNumber || 0, extrait: '', regle: 'analyse', message: `analyse impossible : ${e.message}` }]; }
  const out = [];
  const noter = (nodes, regle) => { for (const x of nodes) out.push({ debut: x.range[0], ligne: x.loc.start.line, extrait: source.slice(x.range[0], x.range[1]), regle }); };
  const visiter = (n) => {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'TemplateLiteral' && estHtml(n)) { const s = []; for (const e of n.expressions) suspects(e, s); noter(s, 'gabarit'); }
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && !n.left.computed && ['innerHTML', 'outerHTML'].includes(n.left.property.name)) {
      const s = []; suspects(n.right, s, { variables: true }); noter(s, n.left.property.name);
    }
    if (n.type === 'CallExpression' && nomAppel(n.callee) === 'insertAdjacentHTML' && n.arguments[1]) { const s = []; suspects(n.arguments[1], s, { variables: true }); noter(s, 'insertAdjacentHTML'); }
    // feuille (UI.sheet, ctx.sheet) : title, body et foot sont du HTML
    if (n.type === 'CallExpression' && nomAppel(n.callee) === 'sheet' && n.arguments[0]?.type === 'ObjectExpression') {
      const s = [];
      for (const p of n.arguments[0].properties) if (p.type === 'Property' && !p.computed && ['title', 'body', 'foot'].includes(p.key.name)) suspects(p.value, s);
      noter(s, 'sheet');
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === 'parent' || k === 'loc' || k === 'range') continue;
      if (Array.isArray(v)) v.forEach(visiter); else if (v && typeof v.type === 'string') visiter(v);
    }
  };
  visiter(ast);
  // un même extrait relevé deux fois (gabarit et innerHTML) : une seule ligne
  const vus = new Set();
  return out.filter((x) => { if (vus.has(x.debut)) return false; vus.add(x.debut); return true; }).map(({ debut: _d, ...x }) => ({ ...x, fichier }));
}

/** Tous les fichiers JS de web/src (sauf l'index généré). */
export function fichiersClient(racine) {
  const out = [];
  const marcher = (d) => {
    for (const e of fs.readdirSync(path.join(racine, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) marcher(rel);
      else if (/\.m?js$/.test(e.name)) out.push(rel);
    }
  };
  if (fs.existsSync(path.join(racine, 'web', 'src'))) marcher('web/src');
  return out.sort();
}
