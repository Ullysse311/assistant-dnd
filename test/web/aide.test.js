// Aide intégrée, logique du client (views/_aide-logic.js) : tutoriels par rôle (textes FR/EN, écrans, éléments
// montrés), premiers pas reliés aux tutoriels, boutons « Ouvrir l'écran » selon le rôle, adresses des liens profonds,
// extraits surlignés, recherche dans les tutoriels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import parts from '../../web/src/i18n/parts/aide.js';
import {
  TUTOS, tutoById, tutoKeys, tutoSteps, tutoGroups, tutoForView, searchTutos, STEP_INFO, stepInfo, stepLabelKey, VIEW_OF_KEY,
  chipsFor, helpHash, sectionRef, guideOrder, snippetParts, GUIDES, NEWS_ID,
} from '../../web/src/views/_aide-logic.js';
import { FIRST_STEPS, snippet, parseGuide } from '../../shared/help.js';

const VIEWS = new URL('../../web/src/views/', import.meta.url);
const viewIds = new Set(fs.readdirSync(VIEWS).filter((f) => f.endsWith('.js') && !f.startsWith('_') && f !== 'index.js').map((f) => f.slice(0, -3)));
const sources = fs.readdirSync(VIEWS).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(f, VIEWS), 'utf8')).join('\n');
const settingsSrc = fs.readFileSync(new URL('settings.js', VIEWS), 'utf8');
const SETTINGS = [...settingsSrc.matchAll(/\{ id: '([a-z]+)', icon:/g)].map((m) => m[1]);
const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|ton|ta|tes|et|pour|avec)\b/i;

test('chaque tutoriel a ses textes en français et en anglais (anglais sans mot français)', () => {
  assert.ok(TUTOS.length >= 12);
  for (const tuto of TUTOS) {
    for (const k of tutoKeys(tuto)) {
      assert.ok(parts.fr[k], `FR manquant : ${k}`);
      assert.ok(parts.en[k], `EN manquant : ${k}`);
      assert.doesNotMatch(parts.en[k], FRENCH, `${k} : ${parts.en[k]}`);
    }
  }
  for (const g of GUIDES) for (const k of [`aide.guide.${g.id}`, `aide.guide.desc.${g.id}`]) assert.ok(parts.fr[k] && parts.en[k], k);
  for (const role of ['gm', 'player']) for (const id of FIRST_STEPS[role]) assert.ok(parts.fr[stepLabelKey(role, id)] && parts.en[stepLabelKey(role, id)], `${role}:${id}`);
});

test('tutoriels du MJ et des joueurs : écrans existants, éléments montrés présents dans les écrans', () => {
  const ids = new Set();
  // éléments dont l'attribut est construit par l'écran (section des réglages, panneau de l'écran du MJ)
  const dynamic = { 'ou-h-campagne': 'id="ou-h-${s.id}"', 'p-tv': "panel(ctx, 'tv'" };
  for (const tuto of TUTOS) {
    assert.ok(!ids.has(tuto.id), `tutoriel en double : ${tuto.id}`); ids.add(tuto.id);
    assert.ok(['gm', 'player'].includes(tuto.role), tuto.id);
    assert.ok(tuto.steps.length >= 3, `${tuto.id} : au moins trois étapes`);
    for (const s of tuto.steps) {
      assert.ok(s.view === 'dashboard' || viewIds.has(s.view), `${tuto.id}.${s.k} : écran ${s.view}`);
      if (s.view === 'settings' && s.id) assert.ok(SETTINGS.includes(s.id), `${tuto.id}.${s.k} : réglages « ${s.id} »`);
      for (const sel of String(s.target || '').split(',').map((x) => x.trim()).filter(Boolean)) {
        const val = /"([^"]+)"/.exec(sel)?.[1] || /^#([\w-]+)/.exec(sel)?.[1];
        assert.ok(val, `${tuto.id}.${s.k} : sélecteur ${sel}`);
        assert.ok(sources.includes(dynamic[val] || val), `${tuto.id}.${s.k} : « ${val} » introuvable dans les écrans`);
      }
    }
  }
  assert.equal(tutoById('mj-ecran').steps[0].target, '[data-key="p-tv"]');
  assert.equal(tutoById('inconnu'), null);
});

test('tutoriels proposés selon le rôle ; étape « administrateur » à la place de son équivalent', () => {
  assert.deepEqual(tutoGroups('gm').map((g) => g.role), ['gm', 'player'], 'le MJ voit aussi ceux des joueurs');
  assert.deepEqual(tutoGroups('player').map((g) => g.role), ['player']);
  assert.ok(tutoGroups('player')[0].list.every((x) => x.role === 'player'));
  assert.deepEqual(tutoGroups('guest'), [], 'un invité (lecture seule) n’a pas de tutoriel');
  const camp = tutoById('mj-campagne');
  assert.equal(tutoSteps(camp, { isAdmin: true })[0].k, 'admin');
  assert.equal(tutoSteps(camp, { isAdmin: false })[0].k, 'exists');
  assert.equal(tutoSteps(camp, { isAdmin: true }).length, tutoSteps(camp, { isAdmin: false }).length);
  // aide de l'écran : le tutoriel qui commence sur cet écran, sinon celui qui y passe
  assert.equal(tutoForView('ecran-mj', 'gm').id, 'mj-ecran');
  assert.equal(tutoForView('rencontres', 'gm').id, 'mj-rencontre');
  assert.equal(tutoForView('des', 'player').id, 'j-des');
  assert.equal(tutoForView('combat', 'player').id, 'j-soiree');
  assert.equal(tutoForView('des', 'guest'), null);
  assert.equal(tutoForView('ecran-mj', 'player'), null, 'pas de tutoriel du MJ pour un joueur');
  // 2.2 : « Personnaliser son interface » — l'aide de l'Accueil le propose au joueur ; le MJ garde l'écran de table d'abord
  assert.equal(tutoForView('dashboard', 'player').id, 'j-vues');
  assert.equal(tutoById('mj-vues').role, 'gm');
  assert.equal(tutoById('mj-vues').steps[0].view, 'ecran-mj');
  assert.deepEqual(searchTutos(TUTOS, 'personnaliser', (k) => parts.fr[k]).map((x) => x.id), ['j-vues']);
  assert.deepEqual(searchTutos(TUTOS, 'customizing interface', (k) => parts.en[k]).map((x) => x.id), ['j-vues']);
  const tr = (k) => parts.fr[k] || k;
  assert.deepEqual(searchTutos(tutoGroups('player')[0].list, 'initiative', tr).map((x) => x.id), ['j-soiree']);
  assert.deepEqual(searchTutos(TUTOS, 'écran de table', (k) => parts.fr[k]).map((x) => x.id), ['mj-ecran']);
  assert.deepEqual(searchTutos(TUTOS, '', tr), []);
});

test('premiers pas : chaque étape a son tutoriel et son écran', () => {
  for (const role of ['gm', 'player']) {
    assert.deepEqual(Object.keys(STEP_INFO[role]).sort(), [...FIRST_STEPS[role]].sort(), role);
    for (const id of FIRST_STEPS[role]) {
      const info = stepInfo(role, id);
      assert.ok(tutoById(info.tuto), `${role}:${id} → ${info.tuto}`);
      assert.equal(tutoById(info.tuto).role, role, `${role}:${id} : tutoriel du même rôle`);
      assert.ok(viewIds.has(info.view), `${role}:${id} → ${info.view}`);
    }
  }
  assert.equal(stepLabelKey('gm', 'soiree'), 'aide.step.soiree.gm');
  assert.equal(stepLabelKey('player', 'des'), 'aide.step.des');
});

test('« Ouvrir l’écran » d’une section : écrans tirés des clés, selon le rôle et les droits', () => {
  assert.deepEqual(chipsFor(['tv', 'xp', 'bonus']), [{ view: 'ecran-mj', id: null }], 'sans doublon');
  assert.deepEqual(chipsFor(['settings/claude']), [{ view: 'settings', id: 'claude' }]);
  assert.deepEqual(chipsFor(['versions', 'maison'], { role: 'player' }), [], 'réglages de campagne : MJ seulement');
  assert.deepEqual(chipsFor(['versions'], { role: 'gm' }), [{ view: 'settings', id: 'campagne' }]);
  assert.deepEqual(chipsFor(['sauvegardes'], { role: 'gm', isAdmin: false }), []);
  assert.deepEqual(chipsFor(['sauvegardes'], { isAdmin: true }), [{ view: 'settings', id: 'admin' }]);
  assert.deepEqual(chipsFor(['accueil', 'aide', 'imprimer', 'e']), [], 'pas de bouton vers un écran qui ne s’ouvre pas seul');
  assert.deepEqual(chipsFor(['ecran-mj', 'rencontres'], { has: (v) => v !== 'ecran-mj' }), [{ view: 'rencontres', id: null }], 'écran que le rôle n’a pas');
  assert.equal(chipsFor(['session', 'combat', 'voyage', 'carte', 'des']).length, 3, 'trois au plus');
  for (const to of Object.values(VIEW_OF_KEY)) assert.ok(viewIds.has(to.split('/')[0]), to);
});

test('adresses du centre d’aide et liens profonds', () => {
  assert.equal(helpHash('c1'), '#/c/c1/aide');
  assert.equal(helpHash('c1', 'joueur'), '#/c/c1/aide/joueur');
  assert.equal(helpHash('c1', 'joueur', 'sac'), '#/c/c1/aide/joueur/sac');
  assert.equal(helpHash('c1', null, 'sac'), '#/c/c1/aide', 'pas de section sans guide');
  assert.equal(helpHash('c1', NEWS_ID), '#/c/c1/aide/nouveautes');
  assert.equal(helpHash('c 1', 'mj', 'é t'), '#/c/c%201/aide/mj/%C3%A9%20t');
  const g = parseGuide('## 4. Ton personnage\n<!-- aide: moi -->\nx\n## Sans clé\ny');
  assert.equal(sectionRef(g.sections[0]), 'moi', 'la clé stable plutôt que le titre (même lien en français et en anglais)');
  assert.equal(sectionRef(g.sections[1]), 'sans-cle');
  assert.equal(sectionRef(null), null);
  const list = [{ id: 'connecteur' }, { id: 'joueur' }, { id: 'mj' }];
  assert.deepEqual(guideOrder(list, 'gm').map((x) => x.id), ['mj', 'joueur', 'connecteur']);
  assert.deepEqual(guideOrder(list, 'player').map((x) => x.id), ['joueur', 'connecteur', 'mj']);
});

test('extrait surligné découpé en morceaux', () => {
  const sn = snippet('Lance tes vrais dés puis tape le total.', ['vrais', 'des']);
  const p = snippetParts(sn);
  assert.equal(p.map((x) => x.text).join(''), sn.text);
  assert.deepEqual(p.filter((x) => x.hit).map((x) => x.text), ['vrais', 'dés']);
  assert.deepEqual(snippetParts({ text: 'abc', hits: [] }), [{ text: 'abc', hit: false }]);
  assert.deepEqual(snippetParts(null), []);
});
