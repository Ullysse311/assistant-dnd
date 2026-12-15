// La Forge, couche QA13 « Entretien et sécurité » (4.3, la nuit) : audit des dépendances et retards (npm, simulé ici :
// aucun appel au registre pendant les tests), revue du connecteur Claude (valeurs lues dans server/mcp/oauth.js, tests
// qui vérifient chaque point), remarques au rapport et jamais de correction.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { couche, PARTIES, lancer, lireAudit, lireObsoletes, erreurNpm, lireFaitsOAuth, revueOAuth, POINTS_OAUTH, titresDeTests, blocsDeTests } from '../forge/couches/qa13-entretien.mjs';
import { ATTENDUES, COUCHES_PREVUES, codeDeFichier } from '../forge/lib/couches-prevues.mjs';
import { rapportMarkdown, rapportHtml } from '../forge/lib/rapport.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let D;
before(() => { D = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa13-')); });
after(() => fs.rmSync(D, { recursive: true, force: true }));

const AUDIT = {
  auditReportVersion: 2,
  vulnerabilities: {
    glob: { name: 'glob', severity: 'moderate', isDirect: false, via: [{ title: 'Motif ignoré <b>', url: 'https://github.com/advisories/GHSA-x' }], range: '<=14.0.5', fixAvailable: { name: 'eslint', version: '10.0.0', isSemVerMajor: true } },
    eslint: { name: 'eslint', severity: 'moderate', isDirect: true, via: ['glob'], range: '5 - 9', fixAvailable: { name: 'eslint', version: '10.0.0', isSemVerMajor: true } },
    express: { name: 'express', severity: 'high', isDirect: true, via: [{ title: 'Faille', url: 'https://github.com/advisories/GHSA-y' }], range: '<5.1.1', fixAvailable: true },
  },
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 2, high: 1, critical: 0, total: 3 } },
};
const AUDIT_PROD = { auditReportVersion: 2, vulnerabilities: { express: AUDIT.vulnerabilities.express }, metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 1, critical: 0, total: 1 } } };
const OUTDATED = { eslint: { current: '8.57.0', wanted: '8.57.1', latest: '10.17.0' }, helmet: { current: '8.3.0', wanted: '8.3.1', latest: '9.0.0' }, 'express-rate-limit': { current: '8.7.5', wanted: '8.7.6', latest: '8.7.6' } };
const PKG = { dependencies: { helmet: '^8', 'express-rate-limit': '^8' }, devDependencies: { eslint: '^8' } };

/** Faux npm : réponses par commande, chaque appel noté. */
function fauxNpm(reponses) {
  const appels = [];
  const npm = async (racine, args) => { appels.push(args.join(' ')); return reponses[args.join(' ')] ?? { code: 1, json: { error: { code: 'E404', summary: 'inconnue' } }, texte: '' }; };
  return { npm, appels };
}

test('QA13 : couche de la nuit seulement, prévue et attendue la nuit, deux parties', () => {
  assert.equal(couche.code, 'QA13');
  assert.deepEqual(couche.niveaux, ['nuit']);
  assert.deepEqual(PARTIES, ['dependances', 'oauth']);
  assert.ok(COUCHES_PREVUES.QA13);
  assert.ok(ATTENDUES.nuit.includes('QA13'));
  for (const n of ['eclair', 'chantier', 'version']) assert.ok(!ATTENDUES[n].includes('QA13'), n);
  assert.equal(codeDeFichier('qa13-entretien.mjs'), 'QA13');
});

test('audit et retards lus : comptes par gravité, les plus graves d’abord, correctif ; retard majeur ou dans la plage, dev ou prod', () => {
  const a = lireAudit(AUDIT);
  assert.deepEqual(a.compte, { critical: 0, high: 1, moderate: 2, low: 0, info: 0 });
  assert.deepEqual(a.liste.map((v) => v.paquet), ['express', 'eslint', 'glob']);
  assert.equal(a.liste[0].correctif, 'npm audit fix');
  assert.equal(a.liste[1].correctif, 'eslint 10.0.0 (version majeure)');
  assert.deepEqual(a.liste[1].par, ['glob']);
  assert.deepEqual(a.liste[2].avis, [{ titre: 'Motif ignoré <b>', url: 'https://github.com/advisories/GHSA-x' }]);
  assert.deepEqual(lireAudit({}).compte, { critical: 0, high: 0, moderate: 0, low: 0, info: 0 });
  const o = lireObsoletes(OUTDATED, PKG);
  assert.deepEqual(o.map((x) => [x.paquet, x.retard, x.genre]), [['eslint', 'majeure', 'dev'], ['helmet', 'majeure', 'prod'], ['express-rate-limit', 'dans la plage', 'prod']]);
  assert.deepEqual(lireObsoletes({ error: { code: 'ENOTFOUND' } }), []);
  assert.match(erreurNpm({ code: 1, json: { error: { code: 'ENOTFOUND', summary: 'getaddrinfo ENOTFOUND registry.npmjs.org' } } }), /^ENOTFOUND : getaddrinfo/);
  assert.match(erreurNpm({ code: 1, json: null, texte: 'npm ERR! boum' }), /réponse illisible/);
  assert.equal(erreurNpm({ code: 1, json: AUDIT }), null);
});

test('dépendances : chaque vulnérabilité et chaque retard devient une remarque, la couche reste verte, rien n’est corrigé', async () => {
  fs.writeFileSync(path.join(D, 'package.json'), JSON.stringify(PKG));
  const { npm, appels } = fauxNpm({ audit: { code: 1, json: AUDIT }, 'audit --omit=dev': { code: 1, json: AUDIT_PROD }, outdated: { code: 1, json: OUTDATED } });
  const r = await lancer({ racine: D, parties: ['dependances'], npm });
  assert.equal(r.ok, true);
  assert.deepEqual(r.problemes, []);
  assert.deepEqual(appels, ['audit', 'audit --omit=dev', 'outdated'], 'lecture seule : jamais « audit fix », « update » ni « install »');
  assert.equal(r.chiffres.vulnerabilites_high, 1);
  assert.equal(r.chiffres.vulnerabilites_moderate, 2);
  assert.equal(r.chiffres.vulnerabilites_production, 1);
  assert.equal(r.chiffres.retards_majeurs, 2);
  assert.equal(r.chiffres.retards_dans_la_plage, 1);
  const m = r.avertissements.map((x) => x.message);
  assert.ok(m.some((x) => /^dépendance vulnérable \(haute, en production, directe\) : express/.test(x)), m.join('\n'));
  assert.ok(m.some((x) => /^dépendance vulnérable \(moyenne, outils de développement seulement, directe\) : eslint 5 - 9 ; correctif : eslint 10\.0\.0 \(version majeure\)$/.test(x)), m.join('\n'));
  assert.ok(m.some((x) => /^dépendance vulnérable \(moyenne, outils de développement seulement, indirecte\) : glob <=14\.0\.5 — Motif ignoré <b> \(https:/.test(x)), m.join('\n'));
  assert.ok(m.some((x) => /2 dépendance\(s\) en retard d’une version majeure .*helmet 8\.3\.0 → 9\.0\.0 \(prod\)/.test(x)), m.join('\n'));
  assert.ok(m.some((x) => /1 dépendance\(s\) derrière la version que permet package\.json .*express-rate-limit 8\.7\.5 → 8\.7\.6/.test(x)), m.join('\n'));
  assert.equal(r.details.entretien.dependances.audit.total, 3);
});

test('registre injoignable : une remarque, pas d’échec', async () => {
  const hs = { code: 1, json: { error: { code: 'EAI_AGAIN', summary: 'request to https://registry.npmjs.org failed' } } };
  const { npm } = fauxNpm({ audit: hs, 'audit --omit=dev': hs, outdated: { code: 1, json: { error: { code: 'EAI_AGAIN', summary: 'x' } } } });
  const r = await lancer({ racine: D, parties: ['dependances'], npm });
  assert.equal(r.ok, true);
  assert.deepEqual(r.avertissements.map((x) => x.message), ['audit des dépendances impossible (registre npm injoignable ?) : EAI_AGAIN : request to https://registry.npmjs.org failed']);
  assert.match(r.details.entretien.dependances.erreur, /EAI_AGAIN/);
});

test('revue OAuth du dépôt : valeurs lues dans le code, aucun écart, chaque point dit par quoi il est vérifié (ou qu’il ne l’est pas)', async () => {
  const faits = await lireFaitsOAuth(ROOT);
  assert.equal(faits.acces, 3600);
  assert.equal(faits.refresh, 60 * 86400);
  assert.equal(faits.code, 600);
  assert.deepEqual(faits.pkce, ['S256']);
  assert.deepEqual(faits.portees, ['grimoire', 'offline_access']);
  assert.equal(faits.empreintes, true);
  assert.deepEqual(faits.enregistrement, { n: 60, minutes: 15 });
  const points = revueOAuth({ racine: ROOT, faits });
  assert.equal(points.length, POINTS_OAUTH.length);
  for (const p of points) {
    assert.ok(p.constat.length > 20, p.sujet);
    assert.deepEqual(p.ecarts, [], p.sujet);
    assert.ok(['vérifié', 'en partie', 'non vérifié'].includes(p.statut), p.sujet);
  }
  const par = Object.fromEntries(points.map((p) => [p.sujet, p]));
  for (const s of ['Jeton d’accès', 'Refresh', 'Code d’autorisation', 'Portées', 'Adresses de retour']) assert.equal(par[s].statut, 'vérifié', `${s} : ${par[s].manques.join(' ; ')}`);
  assert.equal(par['Jetons au repos'].statut, 'non vérifié', 'dit tel quel : constaté dans le code seulement');
  assert.ok(par.Refresh.constat.includes('aucune durée maximale'));
  // les tests de la Forge portent ces motifs en exemples : jamais des preuves
  for (const p of points) for (const x of p.preuves) assert.doesNotMatch(x, /test\/server\/forge-/, p.sujet);
});

test('revue OAuth : un écart (durée, PKCE, adresse acceptée à tort) ou une preuve disparue devient une remarque', async () => {
  const faits = { ...(await lireFaitsOAuth(ROOT)), acces: 7200, pkce: ['plain', 'S256'], retours: { ...(await lireFaitsOAuth(ROOT)).retours, autre_hote: true } };
  const r = await lancer({ racine: ROOT, parties: ['oauth'], faits });
  assert.equal(r.ok, true);
  const m = r.avertissements.map((x) => x.message);
  assert.ok(m.includes('revue OAuth, Jeton d’accès : durée du jeton d’accès 7200 s (plus d’une heure)'), m.join('\n'));
  assert.ok(m.includes('revue OAuth, Code d’autorisation : méthodes PKCE plain, S256 (S256 seule attendue)'), m.join('\n'));
  assert.ok(m.some((x) => /Adresses de retour : adresse de retour https:\/\/exemple\.invalid\/.* acceptée \(attendu : refusée\)/.test(x)), m.join('\n'));
  assert.equal(r.chiffres.oauth_ecarts, 3);
  // dépôt sans tests : rien n'est vérifié, chaque preuve attendue manque (remarque), les manques connus sont dits sans remarque
  const vide = path.join(D, 'vide');
  fs.mkdirSync(path.join(vide, 'test', 'server'), { recursive: true });
  fs.writeFileSync(path.join(vide, 'test', 'server', 'forge-exemple.test.js'), "test('exemple', () => { x('/api/me/password'); y('oauth_tokens'); });\n");
  const r2 = await lancer({ racine: vide, parties: ['oauth'], faits: await lireFaitsOAuth(ROOT) });
  assert.ok(r2.details.entretien.oauth.every((p) => p.statut === 'non vérifié'));
  assert.ok(r2.avertissements.some((x) => /^revue OAuth, Refresh : non vérifié par un test \(test\/server\/oauth\.test\.js : \^refresh tournant\)$/.test(x.message)), r2.avertissements.map((x) => x.message).join('\n'));
  assert.ok(!r2.avertissements.some((x) => /aucun test ne relit la base/.test(x.message)));
  assert.equal(r2.chiffres.oauth_verifies, 0);
});

test('titres et corps des tests : test(…) et V.verif(…), guillemets échappés', () => {
  const src = "test('a : l\\'un', async () => {\n  x('/api/me/password');\n});\n\ntest(\"b\", () => { y('oauth_tokens'); });\n  await V.verif('c « d »', async () => {});\n";
  assert.deepEqual(titresDeTests(src), ["a : l'un", 'b', 'c « d »']);
  const b = blocsDeTests(src);
  assert.deepEqual(b.map((x) => x.titre), ["a : l\\'un", 'b']);
  assert.match(b[0].corps, /\/api\/me\/password/);
  assert.doesNotMatch(b[0].corps, /oauth_tokens/, 'chaque test a son propre corps');
});

test('rapport : section « Entretien et sécurité » en Markdown et en HTML, échappée', async () => {
  fs.writeFileSync(path.join(D, 'package.json'), JSON.stringify(PKG));
  const audit = { ...AUDIT, vulnerabilities: { ...AUDIT.vulnerabilities, '<script>x</script>': { name: '<script>x</script>', severity: 'low', isDirect: false, via: [], range: '*', fixAvailable: false } } };
  const { npm } = fauxNpm({ audit: { code: 1, json: audit }, 'audit --omit=dev': { code: 1, json: AUDIT_PROD }, outdated: { code: 1, json: OUTDATED } });
  const res = await lancer({ racine: ROOT, npm });
  const r = {
    date: '2026-12-15T02:00:00.000Z', duree: 60, niveau: 'nuit', demandees: null, branche: 'main', commit: 'abc', base: 'main', absentes: [], erreursCouches: [], regressions: [], evolutions: [],
    porte: { evaluee: false, verte: false, raisons: [] },
    etapes: [{ code: 'QA13', type: 'couche', nom: { fr: 'Entretien et sécurité' }, etat: 'ok', duree: 20, chiffres: res.chiffres, problemes: [], avertissements: res.avertissements, details: res.details }],
  };
  const md = rapportMarkdown(r);
  assert.match(md, /## Entretien et sécurité \(QA13\)/);
  assert.match(md, /- Vulnérabilités : 1 haute, 2 moyenne ; en production : 1 haute/);
  assert.match(md, /### Revue du connecteur Claude \(OAuth\)/);
  assert.match(md, /\| Jeton d’accès \(vérifié\) \| 60 min/);
  const html = rapportHtml(r);
  assert.match(html, /<h2>Entretien et sécurité \(QA13\)<\/h2>/);
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;') && !html.includes('<script>x'), 'noms de paquets échappés');
  assert.ok(html.includes('Motif ignoré &lt;b&gt;'));
});
