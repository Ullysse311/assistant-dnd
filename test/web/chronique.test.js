// Chronique du personnage (2.8, J7) : textes des lignes (views/_chronique.js) dans les deux langues, date en jeu
// (calendrier, jour du monde, texte libre), compteurs, lignes à plat et dernières lignes, rendu échappé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fr from '../../web/src/i18n/parts/chronique.js';
import wiki from '../../web/src/i18n/parts/wiki.js';
import {
  KIND_ICON, COUNT_KEYS, countsList, gameText, whenText, lineText, flatLines, lastLines, lineHtml, timelineHtml, classLineOf, chronicleKey, chronicleHref,
} from '../../web/src/views/_chronique.js';
import { CHRONICLE_KINDS } from '../../shared/chronicle.js';
import { P } from '../../web/src/core/icons.js';

// dictionnaire d'une langue : morceau de la chronique + textes du calendrier (format [fr, en] du morceau wiki)
function dict(lang) {
  return { ...fr[lang], ...wiki[lang] };
}
function fakeCtx(lang = 'fr', settings = {}) {
  const D = dict(lang);
  const t = (k, vars = {}) => {
    let v = D[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) v = Number(vars.n) === 1 ? v.one : v.other;
    if (v == null) return k;
    return String(v).replace(/\{(\w+)\}/g, (m, x) => (vars[x] != null ? String(vars[x]) : m));
  };
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return {
    lang, t, th: (k, v) => esc(t(k, v)), esc, icon: (n) => `<i data-ic="${n}"></i>`, cid: 'c1',
    termText: (en, frx) => (lang === 'en' ? en : en === frx ? frx : `${en} (${frx})`),
    fmtDate: (d) => `D:${String(d).slice(0, 10)}`, fmtNum: (n) => String(n),
    path: (p) => `/api/campaigns/c1${p}`, href: (o) => `#/c/${o.cid}/${o.view}${o.id ? `/${o.id}` : ''}`,
    campaign: { settings },
  };
}
const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec|reçu|ajouté|niveau|soirée)\b/i;

test('chaque sorte de ligne a une icône connue et un texte', () => {
  for (const k of CHRONICLE_KINDS) {
    assert.ok(KIND_ICON[k], `icône de ${k}`);
    assert.ok(P[KIND_ICON[k]], `dessin ${KIND_ICON[k]}`);
  }
  for (const lang of ['fr', 'en']) {
    const ctx = fakeCtx(lang);
    for (const k of CHRONICLE_KINDS) {
      const { title } = lineText(ctx, { kind: k, key: `${k}:1`, text: 'x', level: 2, amount: 10 });
      assert.ok(title && !/^chr\./.test(title), `${lang} ${k} : ${title}`);
    }
  }
});

test('textes des lignes, en français et sans un mot de français en anglais', () => {
  const lines = [
    { kind: 'created', level: 1 },
    { kind: 'expedition', title: 'La crique', goal: 'Trouver l’épave', number: 3 },
    { kind: 'session', title: '', number: 4, live: true },
    { kind: 'combat', name: 'Embuscade', rounds: 3, defeated: [{ name: 'Giant Crab', n: 2, of: 3 }, { name: 'Bandit', n: 1, of: 1 }] },
    { kind: 'fall', damage: 12 },
    { kind: 'level', level: 4, classId: 'rogue', classLevel: 4 },
    { kind: 'item', source: 'sheet', name: { fr: 'Cape elfique', en: 'Cloak of Elvenkind' }, qty: 1 },
    { kind: 'gift', from: 'Rémy', name: { en: 'Rope' }, qty: 2 },
    { kind: 'xp', amount: 300, reason: '', gm: true },
    { kind: 'distinction', id: 'stars', n: 2, who: ['Tobin'] },
    { kind: 'downtime', title: { fr: 'Formation', en: 'Training' }, days: 5, progress: true },
    { kind: 'retired' }, { kind: 'death' },
  ];
  const frx = fakeCtx('fr');
  const L = (f) => lineText(frx, f);
  assert.deepEqual(L(lines[0]), { title: 'Début de l’aventure', sub: 'au niveau 1' });
  assert.equal(L(lines[1]).title, 'La crique');
  assert.equal(L(lines[1]).sub, 'Expédition · Trouver l’épave · Session 3');
  assert.deepEqual(L(lines[2]), { title: 'Session 4', sub: 'Session de jeu · en cours' });
  assert.equal(L(lines[3]).sub, 'Vaincus : 2 × Giant Crab, Bandit · 3 rounds');
  assert.deepEqual(L(lines[4]), { title: 'Chute à 0 PV', sub: 'après 12 dégâts' });
  assert.deepEqual(L(lines[5]), { title: 'Niveau 4', sub: 'Rogue (Roublard) 4' });
  assert.equal(L(lines[6]).title, 'Cape elfique');
  assert.equal(L(lines[7]).title, 'Rope ×2', 'langue absente : l’autre');
  assert.equal(L(lines[7]).sub, 'Cadeau · reçu de Rémy');
  assert.equal(L(lines[8]).title, '+300 XP');
  assert.equal(L(lines[9]).title, 'Faveur des étoiles');
  assert.match(L(lines[9]).sub, /Tobin : 2 vingts naturels/);
  assert.equal(L(lines[10]).sub, 'Intermède · 5 jours · en cours');
  const en = fakeCtx('en');
  for (const f of lines) {
    const { title, sub } = lineText(en, f);
    // les noms propres et les noms d'objets restent ceux de la fiche ; le reste est en anglais
    const words = `${title} ${sub}`.replace(/La crique|Trouver l’épave|Rémy|Embuscade/g, '');
    assert.ok(!FRENCH.test(words), `anglais : ${title} / ${sub}`);
  }
  assert.equal(lineText(en, lines[6]).title, 'Cloak of Elvenkind');
  assert.equal(lineText(en, lines[5]).sub, 'Rogue 4');
  assert.equal(lineText(en, lines[9]).title, 'Starfavoured', 'distinction : titre anglais du bilan (shared/recap.js)');
});

test('date en jeu : calendrier par défaut ou du MJ, jour du monde, texte libre', () => {
  const ctx = fakeCtx('fr');
  assert.equal(gameText(ctx, null), '');
  assert.equal(gameText(ctx, { text: 'Lune des moissons' }), 'Lune des moissons');
  assert.equal(gameText(ctx, { day: 0 }), 'Jour 1 en jeu');
  assert.equal(gameText(fakeCtx('en'), { day: 41 }), 'In-game day 42');
  const d = gameText(ctx, { year: 1492, dayOfYear: 45 });
  assert.match(d, /1492/);
  const custom = fakeCtx('fr', { calendar: { months: [{ name: 'Givre', days: 30 }, { name: 'Dégel', days: 30 }], era: 'CV' } });
  assert.match(gameText(custom, { year: 3, dayOfYear: 35 }), /Dégel.*3 CV|5.*Dégel/);
});

test('date réelle : jour choisi pour une ligne écrite, sinon la date de la ligne, sinon « Sans date »', () => {
  const ctx = fakeCtx('fr');
  assert.equal(whenText(ctx, { date: '2026-03-04', at: '2026-03-04T23:59:00.000Z' }), 'D:2026-03-04', 'pas de décalage de fuseau');
  assert.equal(whenText(ctx, { at: '2026-05-01T20:00:00.000Z' }), 'D:2026-05-01');
  assert.equal(whenText(ctx, { at: null }), 'Sans date');
});

test('compteurs non nuls, dans l’ordre, au pluriel', () => {
  const ctx = fakeCtx('fr');
  const list = countsList(ctx, { outings: 2, levels: 0, items: 1, defeated: 5, falls: 1, manual: 3, unknown: 9 });
  assert.deepEqual(list.map((x) => x.k), ['outings', 'items', 'defeated', 'falls', 'manual']);
  assert.deepEqual(list.map((x) => x.text), ['2 expéditions', '1 objet magique', '5 ennemis vaincus', '1 chute à 0 PV', '3 lignes écrites à la main']);
  assert.deepEqual(countsList(ctx, null), []);
  assert.ok(COUNT_KEYS.every((k) => fr.fr[`chr.c.${k}`] && fr.en[`chr.c.${k}`]));
});

test('lignes à plat, dernières lignes', () => {
  const items = [
    { key: 'created:sheet', kind: 'created', at: '2026-01-01T10:00:00Z', children: [] },
    { key: 'session:s1', kind: 'session', at: '2026-02-01T19:00:00Z', children: [{ key: 'fall:1', kind: 'fall', at: '2026-02-01T21:00:00Z' }, { key: 'level:2', kind: 'level', level: 2, at: '2026-02-01T23:00:00Z' }] },
    { key: 'deed:0', kind: 'deed', at: null, text: 'Héros', children: [] },
  ];
  assert.deepEqual(flatLines(items).map((x) => [x.f.key, x.depth]), [['created:sheet', 0], ['session:s1', 0], ['fall:1', 1], ['level:2', 1], ['deed:0', 0]]);
  assert.deepEqual(lastLines(items, 2).map((f) => f.key), ['level:2', 'fall:1'], 'les plus récentes, sans les lignes non datées');
  assert.deepEqual(flatLines(null), []);
});

test('rendu : texte échappé, boutons du joueur seulement, lien du rapport, impression sans bouton', () => {
  const ctx = fakeCtx('fr');
  const f = { key: 'manual:m1', kind: 'manual', id: 'm1', date: '2026-01-02', at: '2026-01-02T23:59:00.000Z', text: '<script>x</script>', legend: '"ok" & <b>', children: [] };
  const html = lineHtml(ctx, f, { owner: true });
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(html, /&quot;ok&quot; &amp; &lt;b&gt;/);
  assert.match(html, /data-a="chr-line" data-k="manual:m1"/);
  assert.ok(!lineHtml(ctx, f).includes('data-a="chr-line"'), 'lecteur : aucun bouton');
  assert.ok(!lineHtml(ctx, f, { owner: true, print: true }).includes('data-a='), 'impression : aucun bouton');
  const exp = { key: 'exp:e1', kind: 'expedition', title: 'Crique', reportId: 'r1', at: '2026-01-03T19:00:00Z', children: [{ key: 'fall:9', kind: 'fall', at: '2026-01-03T20:00:00Z' }] };
  const h2 = timelineHtml(ctx, [exp]);
  assert.match(h2, /href="#\/c\/c1\/e\/r1"/);
  assert.match(h2, /class="chr-kids"/);
  assert.match(h2, /chr-it k-fall child/);
  assert.ok(!timelineHtml(ctx, [exp], { print: true }).includes('href='));
  assert.equal(chronicleKey(ctx, 'abc'), '/api/campaigns/c1/characters/abc/chronicle');
  assert.equal(chronicleHref(ctx, 'abc'), '#/c/c1/chronique/abc');
  assert.equal(classLineOf(ctx, { classes: [{ id: 'rogue', level: 3 }, { id: 'homebrew', level: 1 }] }), 'Rogue (Roublard) 3 / homebrew 1');
});
