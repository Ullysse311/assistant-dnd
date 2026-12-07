// Revue complète de l'interface (2.10) : nom de chaque type de fiche
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.document ??= { documentElement: { lang: '' } };
const { provideDicts, setLang, t, has } = await import('../../web/src/core/i18n.js');
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import parts from '../../web/src/i18n/parts/index.js';
import { TYPES } from '../../server/services/entries.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FR = { ...fr }, EN = { ...en };
for (const p of parts) { Object.assign(FR, p.fr); Object.assign(EN, p.en); }
provideDicts({ fr: FR, en: EN });

test('chaque type de fiche a un nom en français et en anglais (listes d’activité, recherche, liens, notifications)', () => {
  for (const lang of ['fr', 'en']) {
    setLang(lang);
    for (const type of TYPES) {
      const key = has('wiki.type.' + type) ? 'wiki.type.' + type : 'espace.type.' + type;
      assert.ok(has(key) && t(key) && t(key) !== key, `${lang} : type « ${type} » sans nom (wiki.type.${type} ou espace.type.${type})`);
      if (lang === 'en') assert.ok(key in EN, `en : ${key} manque (l’interface anglaise montrerait le français)`);
    }
  }
  setLang('fr');
});

test('fiches tenues depuis leur propre écran : icône et écran d’accueil connus du wiki', () => {
  const wiki = fs.readFileSync(path.join(ROOT, 'web/src/views/_wiki.js'), 'utf8');
  const icons = wiki.match(/const TYPE_ICON = \{([^}]+)\}/)[1];
  for (const type of ['poll', 'plan', 'ambiance', 'follower', 'downtime', 'trap', 'list', 'shop', 'clock']) assert.match(icons, new RegExp(`\\b${type}:`), `TYPE_ICON sans ${type}`);
  const view = fs.readFileSync(path.join(ROOT, 'web/src/views/wiki.js'), 'utf8');
  assert.match(view, /const OWN_SCREEN = new Set\(\[[^\]]*'poll'[^\]]*'follower'[^\]]*'ambiance'/);
});
