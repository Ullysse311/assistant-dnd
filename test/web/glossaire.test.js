// UX12 (3.0) : le glossaire de l'interface (docs/GLOSSAIRE.md) appliqué aux textes du client : variantes refusées
// (FR et EN), résumé ≠ bilan d'une langue à l'autre, libellés trop longs pour leur place (boutons, onglets, espaces).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import parts from '../../web/src/i18n/parts/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GLOSSAIRE = fs.readFileSync(path.join(ROOT, 'docs/GLOSSAIRE.md'), 'utf8');
const F = { ...fr };
const E = { ...en };
for (const p of parts) { Object.assign(F, p.fr); Object.assign(E, p.en); }
const textes = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).filter((x) => typeof x === 'string') : []);
// les variables ({email}, {title}…) ne sont pas des mots de l'interface
const sansVariables = (s) => s.replace(/\{[\w.]+\}/g, '');

/**
 * Variantes refusées : [langue, motif, terme du glossaire, masque (tournure permise retirée avant le test), clés permises].
 * Chaque terme refusé est écrit dans docs/GLOSSAIRE.md (vérifié plus bas).
 */
const REFUSEES = [
  ['fr', /\bséances?\b/i, 'session', null, []],
  ['fr', /\bsoirées?\b/i, 'session', /\b[Mm]ode Soirée\b/g, ['recap.dist.peak.t', 'recap.dist.voice.t', 'soiree.feed.ph.quote']],
  ['fr', /\bsorties?\b/i, 'expédition', null, ['amb.t.fadeOut', 'cpt.ai.tokens', 'cpt.adm.prices.outputLabel', 'mod.voc.expeditions.h']],
  ['fr', /\be-?mails?\b/i, 'courriel', null, []],
  ['fr', /\bparamètres?\b/i, 'réglages', null, []],
  ['fr', /\bma[iî]tres? du jeu\b/i, 'MJ', null, []],
  ['fr', /\bPJs?\b/, 'personnage', null, []],
  ['en', /\bgame nights?\b/i, 'session', /\bgame night mode\b/gi, []],
  ['en', /\boutings?\b/i, 'expedition', null, ['mod.voc.expeditions.h']],
  ['en', /\be-mails?\b/i, 'email', null, []],
  ['en', /(?<!(shared|session|the|a) )\blog(ged)? (in|out)\b/i, 'sign in / sign out', null, []], // « the shared log in one line » est un fil
  ['en', /\bDMs?\b|\bgame masters?\b/i, 'GM', null, []],
];

test('variantes refusées : aucun texte du client ne les emploie (hors tournures et clés permises)', () => {
  const fautes = [];
  for (const [lang, motif, terme, masque, permises] of REFUSEES) {
    const L = lang === 'fr' ? F : E;
    for (const [k, v] of Object.entries(L)) {
      if (permises.includes(k)) continue;
      for (const s of textes(v)) {
        const t = masque ? sansVariables(s).replace(masque, '') : sansVariables(s);
        if (motif.test(t)) { fautes.push(`${lang} ${k} : « ${s.slice(0, 90)} » (glossaire : ${terme})`); break; }
      }
    }
  }
  assert.deepEqual(fautes, []);
});

test('les clés permises existent et emploient bien la tournure qui les justifie (sinon la permission ne sert plus)', () => {
  for (const [lang, motif, , , permises] of REFUSEES) {
    for (const k of permises) {
      const v = (lang === 'fr' ? F : E)[k];
      assert.ok(v != null, `${lang} ${k} : clé disparue, retire-la des permises`);
      assert.ok(textes(v).some((s) => motif.test(s)), `${lang} ${k} : n'emploie plus la variante, retire-la des permises`);
    }
  }
});

test('chaque variante refusée et chaque terme retenu figurent dans docs/GLOSSAIRE.md', () => {
  for (const mot of ['séance', 'soirée', 'sortie', 'e-mail', 'paramètres', 'maître du jeu', 'PJ', 'game night', 'outing', 'log in', 'DM', 'Game Master',
    'session', 'expédition', 'courriel', 'réglages', 'MJ', 'personnage', 'expedition', 'email', 'sign in', 'GM', 'mode Soirée', 'game night mode']) {
    assert.ok(GLOSSAIRE.toLowerCase().includes(mot.toLowerCase()), `docs/GLOSSAIRE.md ne parle pas de « ${mot} »`);
  }
});

test('résumé (texte écrit) = summary, bilan de session (chiffres) = recap : jamais l’un pour l’autre', () => {
  const fautes = [];
  for (const k of Object.keys(F)) {
    const f = textes(F[k]).join(' ');
    const e = textes(E[k]).join(' ');
    if (/\brésumés?\b/i.test(f) && !/\bbilans?\b/i.test(f) && /\brecaps?\b/i.test(e)) fautes.push(`${k} : « ${f.slice(0, 60)} » / « ${e.slice(0, 60)} »`);
    if (/\bbilans? de (la )?session\b/i.test(f) && /\bsummar(y|ies)\b/i.test(e) && !/\brésumés?\b/i.test(f)) fautes.push(`${k} : « ${f.slice(0, 60)} » / « ${e.slice(0, 60)} »`);
  }
  assert.deepEqual(fautes, []);
});

// ---- longueur des libellés selon leur place (variables comptées pour 4 caractères), en français et en anglais
const longueur = (s) => s.replace(/\{[\w.]+\}/g, 'XXXX').length;
const plusLong = (k) => Math.max(...textes(F[k]).concat(textes(E[k])).map(longueur));
const LIMITES = { bouton: 40, onglet: 20, espaceCourt: 10, espace: 12 };

/** Clés écrites directement dans un <button> des vues (le premier texte du bouton), hors boutons-cartes à sous-texte. */
function clesDeBoutons() {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : x.name.endsWith('.js') ? [path.join(d, x.name)] : []));
  const out = new Map();
  for (const f of walk(path.join(ROOT, 'web/src')).filter((x) => !x.includes(`${path.sep}i18n${path.sep}`))) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/<button\b[^>]*>((?:(?!<\/button>)[\s\S]){0,260}?)<\/button>/g)) {
      if (/<small|<span class="(sub|hint|muted|xsmall)/.test(m[1])) continue;
      const k = /\$\{\s*(?:th|t)\(\s*'([\w.-]+)'/.exec(m[1])?.[1];
      if (k && F[k] != null && !out.has(k)) out.set(k, path.relative(ROOT, f));
    }
  }
  return out;
}

test('libellés de boutons : 40 caractères au plus (le bouton tient sur un téléphone de 390 px)', () => {
  const b = clesDeBoutons();
  assert.ok(b.size > 300, `extraction des boutons trop maigre (${b.size}) : le motif ne reconnaît plus les vues`);
  const longs = [...b].filter(([k]) => plusLong(k) > LIMITES.bouton).map(([k, f]) => `${k} (${plusLong(k)}, ${f}) : « ${textes(F[k])[0]} » / « ${textes(E[k])[0]} »`);
  assert.deepEqual(longs, []);
});

test('onglets et espaces : onglets 20 caractères, noms courts de la barre du bas 10, noms d’espace 12', () => {
  const longs = [];
  for (const k of Object.keys(F)) {
    const lim = /^fd\.tab\.[\w-]+$/.test(k) ? LIMITES.onglet : /^fd\.space\.[\w-]+\.short$/.test(k) ? LIMITES.espaceCourt : /^fd\.space\.[\w-]+$/.test(k) ? LIMITES.espace : 0;
    if (lim && plusLong(k) > lim) longs.push(`${k} (${plusLong(k)} > ${lim}) : « ${F[k]} » / « ${E[k]} »`);
  }
  assert.deepEqual(longs, []);
  assert.ok(Object.keys(F).filter((k) => /^fd\.tab\./.test(k)).length >= 3, 'onglets introuvables (clés fd.tab.*)');
});
