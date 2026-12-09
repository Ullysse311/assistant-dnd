// UX12 étendu au serveur et au connecteur Claude (3.1, lot 7, chantier outils-claude) : le glossaire de l'interface
// (docs/GLOSSAIRE.md) s'applique aussi aux textes que le serveur envoie (messages d'erreur et leur traduction anglaise,
// courriels, notifications, exports) et à ce que le connecteur Claude montre au modèle (instructions, titres et
// descriptions des outils, des paramètres, des schémas de sortie et des modèles de conversation, réponses).
// - Lecture statique : chaque chaîne littérale de server/**/*.js (analyseur d'ESLint, dépendance de développement),
//   hors chemins d'import ; les tournures permises sont listées avec leur raison et doivent encore servir.
// - Lecture vivante : le catalogue du connecteur tel qu'un compte français et un compte anglais le reçoivent.
// - Résumé (texte écrit) = summary, bilan de session (chiffres) = recap, dans le dictionnaire des messages du serveur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { KNOWN_MESSAGES, tr } from '../../server/lib/i18n.js';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';
import { buildServer } from '../../server/mcp/tools.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GLOSSAIRE = fs.readFileSync(path.join(ROOT, 'docs/GLOSSAIRE.md'), 'utf8');

// bornes de mot qui comprennent les lettres accentuées (\b de JavaScript ne connaît que l'ASCII)
const mot = (s, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${s})(?![\\p{L}\\p{N}_])`, flags);

/** Variantes refusées (les mêmes que test/web/glossaire.test.js) : [motif, terme du glossaire]. */
const REFUSEES = [
  [mot('séances?'), 'session'],
  [mot('soirées?'), 'session'],
  [mot('sorties?'), 'expédition'],
  [mot('PJs?', 'u'), 'personnage'],
  [mot('e-mails?'), 'courriel / email'],
  [mot('paramètres?'), 'réglages'],
  [mot('ma[iî]tres? du jeu'), 'MJ'],
  [mot('game nights?'), 'session'],
  [mot('outings?'), 'expedition'],
  [/(?<!(shared|session|the|a) )\blog(ged)? (in|out)\b/i, 'sign in / sign out'],
  [mot('DMs?', 'u'), 'GM'],
  [mot('game masters?'), 'GM'],
];

/**
 * Tournures permises, retirées avant le test : [fichier (relatif à la racine, '*' = partout), motif, raison].
 * Chacune doit encore servir (test plus bas) : sinon la retirer.
 */
const PERMISES = [
  ['*', /\bmode Soirée\b/gu, 'nom du mode du téléphone (glossaire)'],
  ['*', /\bgame night mode\b/giu, 'nom du mode du téléphone (glossaire)'],
  ['server/index.js', /aucune sortie\)/gu, 'sens « output » : environnement d’essai, rien ne part'],
  ['server/lib/essai.js', /sortie « \{\} » coupée/gu, 'sens « output » : courriel ou avis coupé en essai'],
  ['server/lib/i18n.js', /prix de sortie/gu, 'sens « output » : prix des jetons de sortie de l’IA'],
  ['server/services/aiusage.js', /prix de sortie/gu, 'sens « output » : prix des jetons de sortie de l’IA'],
  ['server/mcp/tools.js', /sortie hors schéma/gu, 'sens « output » : réponse d’outil hors de son schéma (journal)'],
  ['server/services/gmteam.js', /^sortie$/gu, 'étiquette des notes de sortie déjà enregistrées (donnée, pas un texte)'],
  ['server/mcp/pages.js', /\bParamètre (client_id|redirect_uri|state)\b/gu, 'paramètre technique d’une adresse OAuth, pas les réglages'],
  ['server/services/ai.js', /\b[Tt]he Game Master\b/gu, 'consigne en anglais au modèle, jamais affichée'],
];

/** Chaînes littérales d'un fichier (littéraux et gabarits ; une variable de gabarit devient « {} »), hors chemins d'import. */
function chaines(code) {
  const out = [];
  const linter = new Linter();
  const source = (n) => ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(n.parent?.type) && n.parent.source === n;
  linter.defineRule('collecte', { create: () => ({
    Literal(n) { if (typeof n.value === 'string' && !source(n)) out.push({ ligne: n.loc.start.line, texte: n.value }); },
    TemplateLiteral(n) { out.push({ ligne: n.loc.start.line, texte: n.quasis.map((q) => q.value.cooked ?? q.value.raw).join('{}') }); },
  }) });
  const msgs = linter.verify(code, { parserOptions: { ecmaVersion: 'latest', sourceType: 'module' }, rules: { collecte: 'error' } });
  const fatal = msgs.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return out;
}

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : x.name.endsWith('.js') ? [path.join(d, x.name)] : []));
const FICHIERS = walk(path.join(ROOT, 'server')).map((f) => path.relative(ROOT, f).split(path.sep).join('/')).sort();
const CHAINES = FICHIERS.flatMap((f) => chaines(fs.readFileSync(path.join(ROOT, f), 'utf8')).map((c) => ({ f, ...c })));
const servies = new Set();
const masquer = (f, s) => {
  let t = s;
  for (const [i, [ou, motif]] of PERMISES.entries()) {
    if (ou !== '*' && ou !== f) continue;
    const u = t.replace(motif, '');
    if (u !== t) { servies.add(i); t = u; }
  }
  return t;
};
const fautesDe = (f, s) => {
  const t = masquer(f, s);
  return REFUSEES.filter(([motif]) => motif.test(t)).map(([motif, terme]) => `« ${motif.exec(t)[0]} » (glossaire : ${terme})`);
};

test('la lecture des chaînes du serveur voit bien les textes (sinon le test ne prouverait rien)', () => {
  assert.ok(FICHIERS.length > 150, `trop peu de fichiers lus (${FICHIERS.length})`);
  assert.ok(CHAINES.length > 10000, `trop peu de chaînes lues (${CHAINES.length})`);
  const textes = new Set(CHAINES.map((c) => c.texte));
  for (const t of ['Aucune session en cours.', 'No session in progress.', 'Réservé aux MJ de l’expédition.', 'Only the expedition’s GMs can do this.']) assert.ok(textes.has(t), `chaîne attendue absente : ${t}`);
  assert.ok(KNOWN_MESSAGES.length > 500, 'dictionnaire des messages du serveur introuvable');
});

test('textes du serveur et du connecteur (statique) : aucune variante refusée hors tournures permises', () => {
  const fautes = [];
  for (const { f, ligne, texte } of CHAINES) for (const x of fautesDe(f, texte)) fautes.push(`${f}:${ligne} ${x} : « ${texte.slice(0, 100).replace(/\n/g, ' ')} »`);
  assert.deepEqual(fautes, []);
});

test('chaque tournure permise sert encore (sinon la retirer de la liste)', () => {
  for (const { f, texte } of CHAINES) masquer(f, texte);
  const inutiles = PERMISES.filter((_, i) => !servies.has(i) && PERMISES[i][0] !== '*').map(([f, m, r]) => `${f} ${m} (${r})`);
  assert.deepEqual(inutiles, []);
});

test('messages du serveur : résumé (texte écrit) = summary, bilan de session (chiffres) = recap, jamais l’un pour l’autre', () => {
  const fautes = [];
  for (const f of KNOWN_MESSAGES) {
    const e = tr(f, 'en');
    if (/(?<!\p{L})résumés?(?!\p{L})/iu.test(f) && !/\bbilans?\b/i.test(f) && /\brecaps?\b/i.test(e)) fautes.push(`« ${f} » / « ${e} »`);
    if (/\bbilans? de (la )?session\b/i.test(f) && /\bsummar(y|ies)\b/i.test(e) && !/(?<!\p{L})résumés?(?!\p{L})/iu.test(f)) fautes.push(`« ${f} » / « ${e} »`);
  }
  assert.deepEqual(fautes, []);
});

test('les termes retenus pour le serveur figurent dans docs/GLOSSAIRE.md, qui ne dit plus qu’ils restent à aligner', () => {
  for (const m of ['plan de session', 'fil de la session', 'résumé de session', 'expédition', 'expedition', 'session']) assert.ok(GLOSSAIRE.includes(m), m);
  const reste = GLOSSAIRE.split(/^## /m).find((s) => s.startsWith('Ce qui reste à aligner')) || '';
  assert.doesNotMatch(reste, /Textes du serveur/);
});

// ---- le catalogue vivant, tel que le reçoit un compte de chaque langue
let dossier, ctx;
const vus = {};
before(async () => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-glossaire-'));
  ctx = createContext(loadConfig({ DATA_DIR: dossier, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0' }));
  for (const lang of ['fr', 'en']) {
    const serveur = buildServer(ctx, { id: `gloss${lang}0000000`.slice(0, 12), username: 'glossaire', displayName: 'Glossaire', lang, prefs: {} });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await serveur.connect(a);
    const client = new Client({ name: 'grimoire-glossaire', version: '1.0.0' });
    await client.connect(b);
    const { tools } = await client.listTools();
    const { prompts } = await client.listPrompts();
    const messages = [];
    for (const p of prompts) {
      const args = Object.fromEntries((p.arguments || []).filter((x) => x.required).map((x) => [x.name, 'x']));
      const r = await client.getPrompt({ name: p.name, arguments: args }).catch(() => null);
      for (const m of r?.messages || []) if (m.content?.type === 'text') messages.push({ ou: `modèle ${p.name}`, texte: m.content.text });
    }
    vus[lang] = { instructions: client.getInstructions() || '', tools, prompts, messages };
    await client.close().catch(() => {});
  }
});
after(() => { ctx?.db.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

/** Tous les textes d'une valeur JSON (descriptions, titres, énumérations…), avec leur chemin. */
function textesDe(v, ou, out = []) {
  if (typeof v === 'string') out.push({ ou, texte: v });
  else if (Array.isArray(v)) v.forEach((x, i) => textesDe(x, `${ou}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) textesDe(x, `${ou}.${k}`, out);
  return out;
}

for (const lang of ['fr', 'en']) {
  test(`connecteur (${lang}, vivant) : instructions, outils, schémas et modèles sans variante refusée`, () => {
    const { instructions, tools, prompts, messages } = vus[lang];
    assert.ok(tools.length >= 79 && prompts.length >= 3, `catalogue incomplet (${tools.length} outils, ${prompts.length} modèles)`);
    const textes = [{ ou: 'instructions', texte: instructions }, ...textesDe(tools, 'tools'), ...textesDe(prompts, 'prompts'), ...messages];
    const fautes = [];
    for (const { ou, texte } of textes) for (const x of fautesDe('*', texte)) fautes.push(`${ou} ${x} : « ${texte.slice(0, 100).replace(/\n/g, ' ')} »`);
    assert.deepEqual(fautes, []);
  });
}
