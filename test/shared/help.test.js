// Aide intégrée, logique pure (shared/help.js) : découpage des guides, clés stables, recherche plein texte, liens
// profonds et liens entre guides, journal des versions, droits de lecture par rôle, premiers pas ; puis les vrais
// guides de docs/ (mêmes clés en français et en anglais, sections attendues).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GUIDES, CHANGELOG_FILES, NEWS_ID, canReadGuide, guidesFor, orderGuides, fold, stripMd, slug, plainText, parseGuide,
  findSection, sectionForKeys, helpKeysOf, guideOfFile, rewriteDocLinks, tokens, snippet, searchHelp, parseChangelog,
  releaseNotes, highlights, newerVersion, FIRST_STEPS, firstSteps, stepsProgress,
  roleOfWord, rolesOfTag, roleItems, newsRolesOf, newsFor,
} from '../../shared/help.js';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');
const read = (f) => fs.readFileSync(path.join(DOCS, f), 'utf8');

const SAMPLE = `# Guide du joueur — Grimoire

Le Grimoire est la mémoire de la table.

> *English version: \`PLAYER_GUIDE.en.md\`.*

## 1. Premiers pas
<!-- aide: accueil -->

Ouvre le lien d'invitation.

## 4. Ton personnage
<!-- aide: moi -->

### Créer ton personnage
<!-- aide: creation, fiche -->

**Personnage → Fiche → ⋯ → Nouveau personnage** puis la création guidée.

\`\`\`bash
# Ceci n'est pas un titre
sudo docker compose ps
\`\`\`

### Sac et objets
<!-- aide: sac -->

| Geste | Effet |
| --- | --- |
| **Équiper** | l'arme apparaît dans tes attaques |

Tape un nom dans **Inventaire** puis **Ajouter** : un objet du SRD est reconnu (poids, prix, arme ou armure).

## 4. Ton personnage

Doublon volontaire.
`;

test('texte plié, titres sans Markdown, ancres et texte brut', () => {
  assert.equal(fold('Évocation À l’aube'), "evocation a l'aube");
  assert.equal(fold('Œuvre').length, 'Œuvre'.length, 'un caractère pour un caractère (positions des extraits)');
  assert.equal(stripMd('**Gras** et _italique_, `code` et [lien](GUIDE_MJ.md) <!-- aide: x -->'), 'Gras et italique, code et lien');
  assert.equal(slug('10. Mises à jour'), '10-mises-a-jour');
  assert.equal(slug('« Ce qui suit » la version'), 'ce-qui-suit-la-version');
  assert.equal(slug('***'), 'section');
  assert.equal(plainText('| **A** | b |\n| --- | --- |\n- puce **forte**\n```\ncode\n```'), 'A — b puce forte code');
});

test('découpage d’un guide : titre, introduction, sections ## et ###, clés, blocs de code, doublons', () => {
  const g = parseGuide(SAMPLE);
  assert.equal(g.title, 'Guide du joueur — Grimoire');
  assert.equal(g.intro, 'Le Grimoire est la mémoire de la table.', 'le renvoi vers l’autre langue est retiré');
  assert.deepEqual(g.sections.map((s) => [s.id, s.level, s.parent]), [
    ['1-premiers-pas', 2, null], ['4-ton-personnage', 2, null], ['creer-ton-personnage', 3, '4-ton-personnage'],
    ['sac-et-objets', 3, '4-ton-personnage'], ['4-ton-personnage-2', 2, null],
  ]);
  assert.deepEqual(g.sections[2].keys, ['creation', 'fiche'], 'clés séparées par des espaces ou des virgules');
  assert.match(g.sections[2].md, /# Ceci n'est pas un titre/, 'un « # » dans un bloc de code reste du texte');
  assert.doesNotMatch(g.sections[0].md, /aide:/, 'le marqueur ne fait pas partie du texte');
  assert.equal(findSection(g, 'sac').title, 'Sac et objets');
  assert.equal(findSection(g, 'sac-et-objets').title, 'Sac et objets', 'par identifiant de titre aussi');
  assert.equal(findSection(g, 'nulle-part'), null);
});

test('aide d’un écran : clés de l’adresse, guides dans l’ordre du rôle', () => {
  assert.deepEqual(helpKeysOf('settings', 'claude'), ['settings/claude', 'settings']);
  assert.deepEqual(helpKeysOf('fiche', 'abc123'), ['fiche'], 'l’identifiant d’une fiche n’est pas une section');
  assert.deepEqual(helpKeysOf(null), []);
  const joueur = { id: 'joueur', ...parseGuide('## A\n<!-- aide: combat -->\nJoueur') };
  const mj = { id: 'mj', ...parseGuide('## B\n<!-- aide: combat -->\nMJ\n## C\n<!-- aide: settings -->\nRéglages') };
  assert.equal(sectionForKeys([mj, joueur], ['combat']).guide.id, 'mj');
  assert.equal(sectionForKeys([joueur, mj], ['combat']).guide.id, 'joueur');
  assert.equal(sectionForKeys([joueur, mj], ['settings/claude', 'settings']).section.title, 'C', 'repli sur la clé générale');
  assert.equal(sectionForKeys([joueur], ['carte']), null);
  assert.deepEqual(orderGuides(['joueur', 'mj', 'connecteur', 'deploiement'], 'gm'), ['mj', 'joueur', 'connecteur', 'deploiement']);
  assert.deepEqual(orderGuides(['deploiement', 'connecteur', 'mj', 'joueur'], 'player'), ['joueur', 'connecteur', 'mj', 'deploiement']);
});

test('qui lit quoi : guide du MJ pour un MJ ou un administrateur, déploiement pour un administrateur', () => {
  assert.deepEqual(guidesFor({}), ['joueur', 'connecteur']);
  assert.deepEqual(guidesFor({ isGm: true }), ['joueur', 'mj', 'connecteur']);
  assert.deepEqual(guidesFor({ isAdmin: true }), ['joueur', 'mj', 'connecteur', 'deploiement']);
  assert.equal(canReadGuide('deploiement', { isGm: true }), false);
  assert.equal(canReadGuide('inconnu', { isAdmin: true }), false);
});

test('liens entre guides : vers le centre d’aide si le compte peut lire le guide, sinon texte seul', () => {
  assert.equal(guideOfFile('docs/GUIDE_MJ.md'), 'mj');
  assert.equal(guideOfFile('PLAYER_GUIDE.en.md'), 'joueur');
  assert.equal(guideOfFile('CHANGELOG.en.md'), NEWS_ID);
  assert.equal(guideOfFile('API.md'), null);
  const href = (g, s) => (g === 'deploiement' ? null : `#/c/X/aide/${g}${s ? '/' + s : ''}`);
  const out = rewriteDocLinks('Voir le [guide du MJ](GUIDE_MJ.md), la [mise à jour](GUIDE_DEPLOIEMENT.md#10-mises-à-jour), l’[API](API.md) et [ça](GUIDE_JOUEUR.md#3-qui-voit-quoi).', href);
  assert.equal(out, 'Voir le [guide du MJ](#/c/X/aide/mj), la mise à jour, l’API et [ça](#/c/X/aide/joueur/3-qui-voit-quoi).');
});

test('recherche : sans accents, en début de mot, titre d’abord, tous les mots (ou tous sauf un), extraits surlignés', () => {
  const g = { ...parseGuide(SAMPLE), id: 'joueur', title: 'Guide' };
  assert.deepEqual(tokens('Comment créer un personnage ?'), ['creer', 'personnage'], 'mots vides retirés');
  assert.deepEqual(tokens('le la'), ['le', 'la'], 'que des mots vides : on les garde');
  const r = searchHelp([g], 'creer personnage');
  assert.equal(r[0].section, 'creer-ton-personnage', 'le titre compte plus que le texte');
  assert.ok(r.every((x) => x.guide === 'joueur' && x.guideTitle === 'Guide'));
  assert.equal(searchHelp([g], 'equiper')[0].section, 'sac-et-objets', 'texte d’un tableau trouvé, accent ignoré');
  assert.equal(searchHelp([g], 'quiper').length, 0, 'en début de mot seulement');
  const loose = searchHelp([g], 'inventaire licorne');
  assert.equal(loose[0].section, 'sac-et-objets', 'tous les mots sauf un quand aucune section n’a tout');
  assert.deepEqual(searchHelp([g], ''), []);
  const sn = snippet('Tape un nom dans Inventaire puis Ajouter.', ['inventaire', 'ajouter']);
  assert.deepEqual(sn.hits.map(([a, b]) => sn.text.slice(a, b)), ['Inventaire', 'Ajouter']);
  const long = snippet(`${'mot '.repeat(80)}Équiper la lance${' fin'.repeat(80)}`, ['equiper']);
  assert.ok(long.text.startsWith('…') && long.text.endsWith('…'), long.text);
  assert.equal(long.text.slice(...long.hits[0]), 'Équiper', 'positions justes dans le texte accentué');
  const other = { ...parseGuide('## Créer ton personnage\nAide du MJ pour créer un personnage.'), id: 'mj', title: 'MJ' };
  assert.equal(searchHelp([other, g], 'creer personnage', { prefer: ['joueur', 'mj'] })[0].guide, 'joueur', 'léger avantage au guide du rôle');
});

test('journal des versions : sections, notes de la version en service, points forts, comparaison de versions', () => {
  const md = `# Journal\n\n## Prochaine version (en préparation)\n\n- **Aide intégrée** : centre d'aide.\n\n## 2.1.0 (5 décembre 2026) — outils\n\nUne migration.\n\n- **Version de règles** : par campagne.\n- **Tests** : 300.\n- texte sans gras\n\n### Pour le MJ\n- **Trésor selon le FP**.\n\n## 2.0.1 (4 décembre 2026)\n\n- **Correctif**.`;
  const all = parseChangelog(md);
  assert.deepEqual(all.map((r) => r.version), [null, '2.1.0', '2.0.1']);
  assert.equal(all[1].date, '5 décembre 2026');
  assert.equal(all[1].title, 'outils');
  assert.match(all[1].md, /### Pour le MJ/, 'les sous-sections restent dans la version');
  const cur = releaseNotes(md, '2.1.0');
  assert.equal(cur.current, true);
  assert.deepEqual(cur.highlights, ['Version de règles', 'Trésor selon le FP'], '« Tests » n’est pas un point fort');
  const old = releaseNotes(md, '9.9.9');
  assert.equal(old.version, '2.1.0', 'à défaut, la dernière version publiée (jamais « Prochaine version »)');
  assert.equal(old.current, false);
  assert.equal(releaseNotes('# Vide', '1.0.0'), null);
  assert.deepEqual(highlights('- **Aide** : x\n* **Butin.** y\n- **Pour les développeurs** : z'), ['Aide', 'Butin']);
  assert.deepEqual(highlights('- **Vues** : x\n  - **Glisser** : détail\n    * **Clavier** : détail\n- **Bilan** : y'), ['Vues', 'Bilan'], 'sous-puces ignorées');
  assert.deepEqual(highlights('En bref :\n\n- **Alertes** : a\n- **Journal** : b\n\nEn détail :\n\n- **Alertes** (admin) : x\n- **Écran de table** : y'), ['Alertes', 'Journal'], 'le résumé seulement');
  assert.deepEqual(highlights('- **Aide** : x\n- **Aide** : y\n- **Butin** : z'), ['Aide', 'Butin'], 'sans doublon');
  assert.equal(newerVersion('2.10.0', '2.9.1'), true);
  assert.equal(newerVersion('2.1.0', '2.1.0'), false);
  assert.equal(newerVersion('', '1.0.0'), false);
});

// ------------------------------------------------------------ nouveautés par rôle (2.7, A7)
const TAGGED = `# Journal des versions

## 2.8.0 (1er janvier 2027) — plus tard

En bref :

- **Fiches plus rapides** : tout le monde en profite.

## 2.7.0 (20 décembre 2026) — courriels et nouveautés

**Migration 015, automatique et additive** : rien à faire.

En bref :

- **Mot de passe oublié** [joueurs, MJ] : un lien par courriel.
- **Invitation par courriel** (A6) [MJ] : le lien part à une adresse.
- **Courriels du serveur** [admin] : SMTP_URL et MAIL_FROM.
- **Message à tous** [tous] : un bandeau en haut de l’appli.
- **Pour l'administrateur** : la ligne « courriels » du bilan de santé.
- **Tests** : faux serveur SMTP.

En détail :

- **Mot de passe oublié** (A6) [joueurs] : détail qui ne compte pas.

## 2.6.0 (6 décembre 2026) — campagnes

En bref :

- **Modules au choix** : pour toute la table.

### Pour le MJ

- **Archiver une campagne** : lecture seule.
- Transmettre à un autre membre, sans titre en gras.

### Pour Claude

- **Outils** : rien pour les rôles.

### Pour les joueurs

- **Consentement** à l'export.

## 2.5.0 (1er décembre 2026) — donjons

- **Salles de donjon** : texte à lire.
`;

test('nouveautés par rôle : mots et étiquettes de rôle, sous-sections « Pour le MJ », puces sans marque pour tous', () => {
  assert.equal(roleOfWord('MJ'), 'gm');
  assert.equal(roleOfWord('Joueuses'), 'player');
  assert.equal(roleOfWord('administrateur'), 'admin');
  assert.equal(roleOfWord('GMs'), 'gm');
  assert.equal(roleOfWord('tous'), '*');
  assert.equal(roleOfWord('Claude'), null);
  assert.deepEqual(rolesOfTag('joueurs, MJ'), ['player', 'gm']);
  assert.deepEqual(rolesOfTag('players and GM'), ['player', 'gm']);
  assert.deepEqual(rolesOfTag('all'), []);
  assert.equal(rolesOfTag('voir plus bas'), null, 'une parenthèse ordinaire n’est pas une étiquette');
  const v27 = parseChangelog(TAGGED).find((r) => r.version === '2.7.0');
  assert.deepEqual(roleItems(v27.md), [
    { text: 'Mot de passe oublié', roles: ['player', 'gm'] },
    { text: 'Invitation par courriel', roles: ['gm'] },
    { text: 'Courriels du serveur', roles: ['admin'] },
    { text: 'Message à tous', roles: [] },
    { text: 'La ligne « courriels » du bilan de santé', roles: ['admin'] },
  ]);
  const v26 = parseChangelog(TAGGED).find((r) => r.version === '2.6.0');
  assert.deepEqual(roleItems(v26.md), [
    { text: 'Modules au choix', roles: [] },
    { text: 'Archiver une campagne', roles: ['gm'] },
    { text: 'Transmettre à un autre membre, sans titre en gras', roles: ['gm'] },
    { text: 'Consentement', roles: ['player'] },
  ]);
  assert.deepEqual(newsRolesOf({}), ['player']);
  assert.deepEqual(newsRolesOf({ isGm: true }), ['gm']);
  assert.deepEqual(newsRolesOf({ isGm: true, isPlayer: true, isAdmin: true }), ['player', 'gm', 'admin']);
});

test('nouveautés par rôle : versions depuis la dernière vue, groupes par rôle, rien de neuf, journal sans la version', () => {
  const player = newsFor(TAGGED, { version: '2.7.0', since: '2.6.0', roles: ['player'] });
  assert.equal(player.short, '2.7');
  assert.deepEqual(player.versions, ['2.7.0']);
  assert.deepEqual(player.groups, [{ role: 'all', items: ['Message à tous'] }, { role: 'player', items: ['Mot de passe oublié'] }]);
  const gm = newsFor(TAGGED, { version: '2.7.0', since: '2.6.0', roles: ['gm'] });
  assert.deepEqual(gm.groups, [{ role: 'all', items: ['Message à tous'] }, { role: 'gm', items: ['Mot de passe oublié', 'Invitation par courriel'] }]);
  const admin = newsFor(TAGGED, { version: '2.7.0', since: '2.6.0', roles: ['player', 'admin'] });
  assert.deepEqual(admin.groups.map((g) => g.role), ['all', 'player', 'admin']);
  assert.deepEqual(admin.groups.at(-1).items, ['Courriels du serveur', 'La ligne « courriels » du bilan de santé']);
  // plusieurs versions manquées : de la plus récente à la plus ancienne, jamais au-delà de la version en service
  const back = newsFor(TAGGED, { version: '2.7.0', since: '2.5.0', roles: ['gm'] });
  assert.deepEqual(back.versions, ['2.7.0', '2.6.0']);
  assert.deepEqual(back.groups[0], { role: 'all', items: ['Message à tous', 'Modules au choix'] });
  assert.ok(back.groups[1].items.includes('Archiver une campagne'));
  assert.ok(!JSON.stringify(back).includes('Fiches plus rapides'), 'une version plus récente que celle en service n’est pas montrée');
  // déjà vue, ou plus récente : rien ; jamais vue (compte neuf) : la version en service seule
  assert.equal(newsFor(TAGGED, { version: '2.7.0', since: '2.7.0', roles: ['gm'] }), null);
  assert.equal(newsFor(TAGGED, { version: '2.7.0', since: '2.8.0', roles: ['gm'] }), null);
  assert.deepEqual(newsFor(TAGGED, { version: '2.7.0', since: null, roles: ['gm'] }).versions, ['2.7.0']);
  assert.deepEqual(newsFor(TAGGED, { version: '2.7.0', since: 'n’importe quoi', roles: ['gm'] }).versions, ['2.7.0']);
  // version absente du journal ; rien pour ce rôle
  assert.equal(newsFor(TAGGED, { version: '2.9.0', since: '2.6.0', roles: ['gm'] }), null);
  assert.equal(newsFor('## 2.7.0 (x) — y\n\n- **Outils** [admin] : rien\n', { version: '2.7.0', roles: ['player'] }), null);
});

test('premiers pas : cases cochées d’après les faits, par rôle ; avancement', () => {
  const gm = firstSteps('gm', { campaign: true, invites: 2, encounters: 1, xp: 1 });
  assert.deepEqual(gm.map((s) => s.id), FIRST_STEPS.gm);
  assert.deepEqual(gm.filter((s) => s.done).map((s) => s.id), ['campagne', 'inviter', 'rencontre', 'butin']);
  const pl = firstSteps('player', { characters: 1, rolls: 3, comments: 1, attended: 1, sessions: 5 });
  assert.deepEqual(pl.filter((s) => s.done).map((s) => s.id), ['perso', 'des', 'wiki', 'soiree'], 'la soirée du joueur, c’est sa présence');
  assert.deepEqual(firstSteps('guest', { characters: 1 }), [], 'un invité n’a pas d’étapes');
  assert.deepEqual(stepsProgress(pl), { done: 4, total: 6, next: 'sac' });
  assert.deepEqual(stepsProgress(firstSteps('player', { characters: 1, rolls: 1, items: 1, notes: 1, shared: 1, attended: 1 })), { done: 6, total: 6, next: null });
});

test('vrais guides : chaque guide en français et en anglais, mêmes clés d’aide aux mêmes places', () => {
  for (const g of GUIDES) {
    const fr = parseGuide(read(g.files.fr));
    const en = parseGuide(read(g.files.en));
    assert.ok(fr.title && en.title, g.id);
    assert.ok(fr.sections.length > 3, `${g.id} : sections`);
    const keyed = (doc) => doc.sections.filter((s) => s.keys.length).map((s) => `${s.level}:${s.keys.join(' ')}`);
    assert.deepEqual(keyed(en), keyed(fr), `${g.id} : clés d’aide différentes entre ${g.files.fr} et ${g.files.en}`);
    const all = fr.sections.flatMap((s) => s.keys);
    assert.equal(new Set(all).size, all.length, `${g.id} : une clé ne sert qu’une fois par guide`);
  }
  // sections que l'appli ouvre par leur clé (aide de l'écran, premiers pas, guides)
  const mj = parseGuide(read('GUIDE_MJ.md'));
  for (const k of ['ecran-mj', 'tv', 'rencontres', 'xp', 'versions', 'maison', 'aide', 'vues-mj']) assert.ok(findSection(mj, k), `guide du MJ : clé ${k}`);
  const joueur = parseGuide(read('PLAYER_GUIDE.en.md'));
  for (const k of ['accueil', 'fiche', 'sac', 'sorts', 'session', 'des', 'wiki', 'aide']) assert.ok(findSection(joueur, k), `guide du joueur : clé ${k}`);
  // 2.2 : « Personnaliser son interface », pour le joueur et pour le MJ, en français et en anglais
  for (const [file, key, title, q] of [
    ['GUIDE_JOUEUR.md', 'vues', /Personnaliser son interface/, 'rétablir par défaut'], ['PLAYER_GUIDE.en.md', 'vues', /Customizing your interface/, 'restore default'],
    ['GUIDE_MJ.md', 'vues-mj', /Personnaliser l'écran du MJ/, 'proposer au groupe'], ['GM_GUIDE.en.md', 'vues-mj', /Customizing the GM screen/, 'suggest to the group'],
  ]) {
    const doc = parseGuide(read(file));
    const sec = findSection(doc, key);
    assert.ok(sec, `${file} : clé ${key}`);
    assert.match(sec.title, title, file);
    assert.equal(searchHelp([{ id: key, ...doc }], q)[0]?.section, sec.id, `${file} : « ${q} » mène à la section`);
  }
  assert.ok(findSection(parseGuide(read('CONNECTOR_CLAUDE.en.md')), 'settings/claude'));
});

test('vrais journaux : notes de la version en service en français et en anglais, sans mot français côté anglais', () => {
  const version = JSON.parse(fs.readFileSync(path.join(DOCS, '..', 'package.json'), 'utf8')).version;
  const fr = releaseNotes(read(CHANGELOG_FILES.fr), version);
  const en = releaseNotes(read(CHANGELOG_FILES.en), version);
  assert.equal(fr.version, version);
  assert.equal(en.version, version);
  assert.ok(fr.highlights.length >= 3 && en.highlights.length >= 3);
  assert.doesNotMatch(en.highlights.join(' '), /[éèêàùçôîœ]/, en.highlights.join(' | '));
});
