// 4.2 (contenu-bilingue) : lecture des pages traduites (views/_trad.js, logique pure). Le lecteur dont la langue
// d'interface est celle de la traduction lit la traduction ; les autres, l'original ; « Voir l'original » bascule une
// page ; rien ici ne change ce qui s'enregistre (e.title, e.body restent l'original).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { langueLecteur, langueOriginale, litTrad, titreLu, texteLu, extraitLu, langueLue, attrLangue, basculer, oublierChoix, etatMention, mentionHtml } from '../../web/src/views/_trad.js';

const FR = { lang: 'fr' }, EN = { lang: 'en' };
const page = () => ({ id: 'abcdefghijkl', lang: 'en', title: 'The Raven Inn', body: 'A quiet inn.', excerpt: 'A quiet inn.', trad: { lang: 'fr', title: 'L’auberge du Corbeau', body: 'Une auberge tranquille.', stale: false, byName: 'Noah' } });
beforeEach(() => oublierChoix());

test('langues : lecteur, original déclaré ou déduit de la traduction', () => {
  assert.equal(langueLecteur(EN), 'en');
  assert.equal(langueLecteur({}), 'fr');
  assert.equal(langueOriginale({ lang: 'fr' }), 'fr');
  assert.equal(langueOriginale({ trad: { lang: 'fr' } }), 'en');
  assert.equal(langueOriginale({ title: 'x' }), null);
});

test('lecteur français : traduction ; lecteur anglais : original', () => {
  const e = page();
  assert.equal(litTrad(FR, e), true);
  assert.equal(titreLu(FR, e), 'L’auberge du Corbeau');
  assert.equal(texteLu(FR, e), 'Une auberge tranquille.');
  assert.equal(langueLue(FR, e), 'fr');
  assert.equal(attrLangue(FR, e), '', 'texte dans la langue de l’interface : pas d’attribut lang');
  assert.equal(litTrad(EN, e), false);
  assert.equal(titreLu(EN, e), 'The Raven Inn');
  assert.equal(texteLu(EN, e), 'A quiet inn.');
  // entrée sans traduction : toujours l'original
  const nu = { id: 'x', title: 'T', body: 'B', excerpt: 'B' };
  assert.equal(titreLu(FR, nu), 'T');
  assert.equal(texteLu(FR, nu), 'B');
  assert.equal(extraitLu(FR, nu), 'B');
  assert.equal(etatMention(FR, nu), null);
  assert.equal(mentionHtml({ ...FR, th: (k) => k, icon: () => '', esc: String }, nu), '');
});

test('listes : extrait traduit ; lignes de lien { lang, trad: { lang, title } }', () => {
  const l = { id: 'l1', lang: 'en', title: 'The Raven Inn', excerpt: 'A quiet inn.', trad: { lang: 'fr', title: 'Le Corbeau', excerpt: 'Une auberge.' } };
  assert.equal(extraitLu(FR, l), 'Une auberge.');
  assert.equal(extraitLu(EN, l), 'A quiet inn.');
  const lien = { id: 'l2', title: 'Old Bram', lang: 'en', trad: { lang: 'fr', title: 'Le vieux Bram' } };
  assert.equal(titreLu(FR, lien), 'Le vieux Bram');
  assert.equal(titreLu(EN, lien), 'Old Bram');
});

test('« Voir l’original » : la bascule vaut pour la page, dans les deux sens, et attrLangue marque l’autre langue', () => {
  const e = page();
  assert.equal(basculer(FR, e), false, 'on lit maintenant l’original');
  assert.equal(titreLu(FR, e), 'The Raven Inn');
  assert.equal(attrLangue(FR, e), ' lang="en"');
  assert.equal(etatMention(FR, e).lu, 'orig');
  assert.equal(basculer(FR, e), true, 'retour à la traduction');
  assert.equal(titreLu(FR, e), 'L’auberge du Corbeau');
  // lecteur anglais : « Lire la traduction » montre le français
  oublierChoix();
  basculer(EN, e);
  assert.equal(titreLu(EN, e), 'L’auberge du Corbeau');
  assert.equal(attrLangue(EN, e), ' lang="fr"');
});

test('piège : lire la traduction ne change jamais l’entrée (titre, texte, data)', () => {
  const e = page();
  const avant = JSON.stringify(e);
  titreLu(FR, e); texteLu(FR, e); extraitLu(FR, e); basculer(FR, e); etatMention(FR, e);
  assert.equal(JSON.stringify(e), avant);
});

test('mention : « Traduit de l’anglais · Voir l’original », à revoir, original et traduction disponible', () => {
  const ctx = { ...FR, th: (k) => `[${k}]`, icon: (n) => `<i:${n}>`, esc: (s) => String(s).replace(/</g, '&lt;') };
  const e = page();
  e.trad.stale = true;
  const m = mentionHtml(ctx, e);
  assert.match(m, /\[cb\.from\.en\]/);
  assert.match(m, /\[cb\.seeOrig\]/);
  assert.match(m, /data-a="wk-trad-voir"/);
  assert.match(m, /aria-pressed="false"/);
  assert.match(m, /\[cb\.stale\]/);
  const en = mentionHtml({ ...ctx, lang: 'en' }, e);
  assert.match(en, /\[cb\.orig\.en\] · \[cb\.dispo\.fr\]/);
  assert.match(en, /\[cb\.seeTrad\]/);
  assert.doesNotMatch(en, /cb\.stale/, '« à revoir » seulement quand on lit la traduction');
  assert.deepEqual(etatMention(FR, e), { lu: 'trad', de: 'en', vers: 'fr', stale: true, par: 'Noah' });
});
