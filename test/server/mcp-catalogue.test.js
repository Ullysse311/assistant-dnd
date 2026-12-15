// 3.1 (IA4, IA7) catalogue du connecteur Claude : version, groupes par domaine (chaque outil dans un seul groupe),
// ordre fixe, outil dépassé annoncé (alias gardé une version), schéma de sortie de chaque outil, erreurs normalisées,
// comptage approché des jetons (sans appel à une API).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';
import { catalogueVu } from '../../scripts/mcp-jetons.mjs';
import { CATALOGUE_VERSION, GROUPES, DEPASSES, REGROUPES, groupeDe, avisDepasse, avisRegroupe, schemaEntree } from '../../server/mcp/catalogue.js';
import { SORTIES, sortieJson, ecartSortie } from '../../server/mcp/sorties.js';
import { erreurOutil, codeAide, remede, CODES_AIDE } from '../../server/mcp/erreurs.js';
import { jetonsApproches, jetonsOutil, bilanCatalogue } from '../../server/mcp/jetons.js';
import { z } from 'zod';

let dossier, ctx, fr, en;
before(async () => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-catalogue-'));
  ctx = createContext(loadConfig({ DATA_DIR: dossier, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0' }));
  fr = await catalogueVu(ctx, 'fr');
  en = await catalogueVu(ctx, 'en');
});
after(() => { ctx?.db.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

const TOUS = () => Object.values(GROUPES).flatMap((g) => g.outils);

test('version du catalogue : « majeure.mineure », donnée à chaque outil', () => {
  assert.match(CATALOGUE_VERSION, /^\d+\.\d+$/);
  for (const t of fr.tools) assert.equal(t._meta?.['grimoire/catalogue'], CATALOGUE_VERSION, t.name);
});

test('groupes : chaque outil du serveur est dans exactement un groupe, aucun groupe ne nomme un outil absent', () => {
  const tous = TOUS();
  assert.equal(new Set(tous).size, tous.length, `outil en double dans GROUPES : ${tous.filter((x, i) => tous.indexOf(x) !== i)}`);
  const offerts = fr.tools.map((t) => t.name);
  assert.deepEqual([...offerts].sort(), [...tous].sort());
  for (const t of fr.tools) assert.equal(t._meta['grimoire/groupe'], groupeDe(t.name), t.name);
  for (const [id, g] of Object.entries(GROUPES)) {
    assert.ok(g.fr && g.en && g.fr !== g.en, `${id} : nom FR/EN`);
    // 4.3 : « Compte et notifications » garde trois outils depuis que list_campaigns est regroupé dans whoami
    assert.ok(g.outils.length >= 3, `${id} : au moins trois outils`);
  }
  assert.equal(groupeDe('outil_inconnu'), null);
});

test('ordre fixe : tools/list suit l’ordre des groupes, le même dans les deux langues', () => {
  assert.deepEqual(fr.tools.map((t) => t.name), TOUS());
  assert.deepEqual(en.tools.map((t) => t.name), TOUS());
});

test('outil dépassé : annoncé en tête de description, remplaçant offert, _meta de retrait ; l’alias marche encore', () => {
  // 4.3 : aucun outil dépassé pour l'instant (list_campaigns est passé dans REGROUPES) ; la règle reste pour le suivant
  for (const [nom, d] of Object.entries(DEPASSES)) {
    assert.ok(TOUS().includes(nom), `${nom} : gardé une version (alias)`);
    assert.ok(TOUS().includes(d.remplacant), `${nom} : remplaçant ${d.remplacant} offert`);
    assert.match(d.retireEn, /^\d+\.\d+$/);
    const f = fr.tools.find((t) => t.name === nom), e = en.tools.find((t) => t.name === nom);
    assert.ok(f.description.startsWith(`DÉPASSÉ (retiré en ${d.retireEn}) : utilise ${d.comment.fr}.`), f.description);
    assert.ok(e.description.startsWith(`DEPRECATED (removed in ${d.retireEn}): use ${d.comment.en}.`), e.description);
    assert.deepEqual(f._meta['grimoire/depasse'], { remplacant: d.remplacant, depuis: d.depuis, retireEn: d.retireEn });
  }
  assert.equal(avisDepasse('whoami', 'fr'), '');
  for (const t of fr.tools.filter((x) => !DEPASSES[x.name])) {
    assert.doesNotMatch(t.description, /^DÉPASSÉ/, t.name);
    assert.equal(t._meta['grimoire/depasse'], undefined, t.name);
  }
});

test('outils regroupés (4.3) : absents de tools/list et des groupes, outil d’accueil offert, avis FR/EN, schéma de sortie gardé', () => {
  assert.deepEqual(Object.keys(REGROUPES).sort(), ['expedition_report_context', 'list_campaigns', 'list_clocks']);
  for (const [nom, r] of Object.entries(REGROUPES)) {
    assert.ok(!TOUS().includes(nom), `${nom} : plus dans un groupe`);
    assert.ok(!fr.tools.some((t) => t.name === nom) && !en.tools.some((t) => t.name === nom), `${nom} : plus annoncé`);
    assert.ok(TOUS().includes(r.dans), `${nom} : ${r.dans} offert`);
    assert.match(r.retireEn, /^\d+\.\d+$/);
    assert.equal(avisRegroupe(nom, 'fr'), `Note : ${nom} est regroupé dans ${r.dans} et sera retiré en ${r.retireEn} : utilise ${r.comment.fr}.`);
    assert.equal(avisRegroupe(nom, 'en'), `Note: ${nom} is now part of ${r.dans} and will be removed in ${r.retireEn}: use ${r.comment.en}.`);
    assert.ok(SORTIES[nom], `${nom} : sa sortie reste vérifiée tant qu'il répond`);
  }
  assert.equal(avisRegroupe('whoami', 'fr'), '');
  assert.equal(fr.tools.length, 81);
  assert.equal(en.tools.length, 81);
});

test('schéma d’entrée : JSON Schema 2020-12 sans $schema ; sans paramètre, objet fermé', () => {
  assert.deepEqual(schemaEntree({}), { type: 'object', additionalProperties: false });
  assert.deepEqual(schemaEntree(undefined), { type: 'object', additionalProperties: false });
  const js = schemaEntree({ q: z.string().describe('texte'), n: z.number().int().default(3) });
  assert.equal(js.$schema, undefined);
  assert.equal(js.type, 'object');
  assert.deepEqual(js.required, ['q']);
  for (const t of fr.tools) {
    assert.equal(t.inputSchema?.type, 'object', t.name);
    assert.equal(t.inputSchema.$schema, undefined, t.name);
  }
});

test('schéma de sortie : chaque outil en a un, objet décrit dans la langue du compte, sans reste du convertisseur', () => {
  for (const nom of TOUS()) assert.ok(SORTIES[nom], `${nom} : schéma de sortie (server/mcp/sorties.js ou v4.js)`);
  for (const [cat, lang] of [[fr, 'fr'], [en, 'en']]) {
    for (const t of cat.tools) {
      assert.equal(t.outputSchema?.type, 'object', `${t.name} (${lang})`);
      assert.equal(t.outputSchema.$schema, undefined, t.name);
      const s = JSON.stringify(t.outputSchema);
      assert.doesNotMatch(s, /"additionalProperties":\{\}/, `${t.name} : additionalProperties vide retiré`);
      assert.ok(t.outputSchema.description, `${t.name} : description`);
    }
  }
  assert.match(sortieJson('whoami', 'fr').description, /donnée/);
  assert.match(sortieJson('whoami', 'en').description, /data/);
  assert.equal(sortieJson('whoami', 'fr'), sortieJson('whoami', 'fr'), 'mis en cache');
});

test('écart de sortie : une sortie conforme passe, une sortie fausse est décrite en une ligne', () => {
  assert.equal(ecartSortie('list_clocks', { items: [] }), null);
  assert.equal(ecartSortie('list_clocks', { items: [], autre: 1 }), null, 'objets lâches : une clé en plus est permise');
  const m = ecartSortie('list_clocks', { items: 'pas une liste' });
  assert.equal(typeof m, 'string');
  assert.match(m, /items/);
  assert.doesNotMatch(m, /\n/);
  assert.equal(ecartSortie('outil_sans_schema', { x: 1 }), null);
});

test('erreurs normalisées : code, cause, remède dans la langue du membre ; _meta pour un programme ; pas de contenu structuré', () => {
  const f = erreurOutil({ code: 'not_found', status: 404, cause: 'Élément introuvable.', lang: 'fr' });
  assert.equal(f.isError, true);
  assert.equal(f.structuredContent, undefined);
  assert.match(f.content[0].text, /^Erreur \(not_found\) : Élément introuvable\.\nRemède : Vérifie l’identifiant/);
  assert.deepEqual(Object.keys(f._meta['grimoire/erreur']).sort(), ['aide', 'cause', 'code', 'remede', 'statut']);
  const e = erreurOutil({ code: 'campaign_archived', status: 403, cause: 'Campaign archived.', lang: 'en', suite: ' Read-only.' });
  assert.match(e.content[0].text, /^Error \(campaign_archived\): Campaign archived\. Read-only\.\nFix: The campaign is archived/);
  assert.equal(e._meta['grimoire/erreur'].aide, 'archived');
  // codes du serveur rangés sous un code d'aide ; statut sans code connu
  assert.equal(codeAide({ code: 'module_off_scenes' }), 'module_off');
  assert.equal(codeAide({ code: 'bad_request' }), 'invalid');
  assert.equal(codeAide({ code: 'srd_unavailable' }), 'unavailable');
  assert.equal(codeAide({ code: 'zzz', status: 403 }), 'forbidden');
  assert.equal(codeAide({ code: 'zzz', status: 502 }), 'error');
  assert.equal(codeAide({ code: 'zzz' }), 'invalid');
  for (const a of CODES_AIDE) {
    assert.ok(remede(a, 'fr') && remede(a, 'en') && remede(a, 'fr') !== remede(a, 'en'), `${a} : remède FR et EN`);
    assert.doesNotMatch(remede(a, 'fr'), /séance|soirée/, `${a} : glossaire (session)`);
  }
});

test('jetons approchés : stables, sans appel, comptés pour un mot, un nombre, un accent, une ponctuation', () => {
  assert.equal(jetonsApproches(''), 0);
  assert.equal(jetonsApproches(null), 0);
  assert.equal(jetonsApproches('the'), 1);
  assert.equal(jetonsApproches('character'), 3);
  assert.equal(jetonsApproches('2024'), 2);
  assert.equal(jetonsApproches('épée'), 2);
  assert.equal(jetonsApproches('a, b.'), 4);
  assert.equal(jetonsApproches('un\ndeux'), 3);
  const long = 'Lance un jet de dés pour le personnage. '.repeat(20);
  assert.equal(jetonsApproches(long), jetonsApproches(long), 'déterministe');
  assert.ok(jetonsApproches(long) > jetonsApproches(long.slice(0, 100)));
  const t = { name: 'roll_dice', description: 'Lance des dés.', inputSchema: { type: 'object' } };
  assert.equal(jetonsOutil(t), jetonsApproches(JSON.stringify({ name: t.name, description: t.description, input_schema: t.inputSchema })));
});

test('bilan du catalogue : total = instructions + outils, détail trié du plus lourd, schémas de sortie comptés à part', () => {
  const b = bilanCatalogue(fr);
  assert.equal(b.nombre, fr.tools.length);
  assert.equal(b.total, b.instructions + b.outils);
  assert.equal(b.outils, b.parOutil.reduce((s, x) => s + x.jetons, 0));
  for (let i = 1; i < b.parOutil.length; i++) assert.ok(b.parOutil[i - 1].jetons >= b.parOutil[i].jetons);
  assert.ok(b.sorties > 0);
  assert.ok(b.instructions > 0);
  // plafonds du catalogue (IA7) : 3.0 (59 outils) 34 298 jetons approchés en français, 31 708 en anglais ; 3.1 (80
  // outils, descriptions raccourcies) en dessous. Une description qui regonfle se voit ici.
  const be = bilanCatalogue(en);
  assert.ok(b.total < 35000, `catalogue FR : ${b.total} jetons approchés`);
  assert.ok(be.total < 33000, `catalogue EN : ${be.total} jetons approchés`);
  for (const cat of [fr, en]) {
    for (const t of cat.tools) {
      assert.ok(jetonsApproches(t.description) <= 450, `${t.name} : description de ${jetonsApproches(t.description)} jetons (à raccourcir)`);
      for (const [k, v] of Object.entries(t.inputSchema.properties || {})) {
        if (v.description) assert.ok(jetonsApproches(v.description) <= 60, `${t.name}.${k} : description de ${jetonsApproches(v.description)} jetons`);
      }
    }
  }
});
