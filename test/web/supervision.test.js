// Supervision et usage (3.2, lot 8) côté client : courbes SVG dessinées à la main (échappement, trous, plafond rond),
// séries du tableau de bord, durées, adresse du journal filtré, sélection des comptes, lot des mesures d'usage
// (identifiant d'écran seulement, jamais d'adresse ni d'identifiant), refus du membre et de l'administrateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  courbe, plafond, jourCourt, seriesServeur, dureeTexte, adresseJournal, comptesFiltres, selectionValide, GROUPES_JOURNAL, nomEcran,
} from '../../web/src/views/_surveillance-logic.js';
import { ecranDe, lotNeuf, noterEcran, noterChargement, mesurer } from '../../web/src/core/mesures.js';
import parts from '../../web/src/i18n/parts/supervision-usage.js';

test('courbe : SVG accessible, textes échappés, jour sans mesure qui coupe la ligne, axe au plafond rond', () => {
  const pts = [{ label: '1/12', value: 3 }, { label: '2/12', value: 4 }, { label: '3/12', value: null }, { label: '4/12', value: 7 }, { label: '<b>', value: 8 }];
  const svg = courbe(pts, { titre: 'Requêtes <script>', fmt: (v) => `${v} r`, id: 'x"y' });
  assert.match(svg, /^<svg class="sv-chart" viewBox="0 0 320 120" role="img" aria-labelledby="x&quot;y-t"/);
  assert.match(svg, /<title id="x&quot;y-t">Requêtes &lt;script&gt;<\/title>/);
  assert.ok(!svg.includes('<script>') && !svg.includes('<b>'), 'aucun texte non échappé');
  assert.match(svg, /&lt;b&gt;/, 'étiquette du dernier jour échappée');
  // deux segments (le trou du 3/12 coupe la ligne) : deux « M » dans la ligne
  const ligne = /<path class="sv-line" d="([^"]+)"/.exec(svg)[1];
  assert.equal((ligne.match(/M/g) || []).length, 2);
  assert.match(svg, />10 r</, 'plafond rond (8 → 10)');
  assert.match(svg, />0 r</);
  assert.match(svg, />8 r<\/text>/, 'dernière valeur écrite');
  // série vide : un tiret, pas de ligne
  const vide = courbe([{ label: 'a', value: null }, { label: 'b', value: null }], { titre: 't' });
  assert.ok(!vide.includes('sv-line') && vide.includes('>—<'));
  assert.equal(courbe([], {}).includes('<svg'), true);
});

test('plafond rond, jours courts, durées lisibles', () => {
  assert.deepEqual([0, -3, NaN, 1, 7, 23, 240, 1200, 0.3].map(plafond), [1, 1, 1, 1, 10, 25, 250, 2000, 0.5]);
  assert.equal(jourCourt('2026-12-09', 'fr'), '9/12');
  assert.equal(jourCourt('2026-12-09', 'en'), '12/9');
  assert.equal(jourCourt('n’importe', 'fr'), 'n’importe');
  assert.equal(dureeTexte(120.4), '120 ms');
  assert.equal(dureeTexte(1234, 'fr'), '1,2 s');
  assert.equal(dureeTexte(1234, 'en'), '1.2 s');
  assert.equal(dureeTexte(65000, 'fr'), '65 s');
  assert.equal(dureeTexte(null), '—');
});

test('séries du tableau de bord : une valeur par jour ou null, disque en pourcentage', () => {
  const items = [
    { day: '2026-12-08', requests: 10, errors: 1, p95: 80, users: 2, db: 1000, diskFree: 25, diskTotal: 100 },
    { day: '2026-12-09', requests: null, errors: null, p95: null, users: null, db: null, diskFree: null, diskTotal: null },
  ];
  const s = Object.fromEntries(seriesServeur(items).map((x) => [x.id, x.values.map((v) => v.value)]));
  assert.deepEqual(Object.keys(s), ['requests', 'p95', 'users', 'errors', 'db', 'disk']);
  assert.deepEqual(s.requests, [10, null]);
  assert.deepEqual(s.disk, [75, null]);
  assert.deepEqual(seriesServeur(null)[0].values, []);
});

test('adresse du journal filtré : seulement les filtres remplis, dates valides, même filtre pour la recherche et le CSV', () => {
  const f = { who: '  Rémy ', action: 'user_', from: '2026-12-01', to: '12/09/2026', q: '' };
  assert.equal(adresseJournal('/api/admin/audit/csv', f), '/api/admin/audit/csv?who=R%C3%A9my&action=user_&from=2026-12-01');
  assert.equal(adresseJournal('/api/admin/audit/search', { ...f, limit: 50 }), '/api/admin/audit/search?who=R%C3%A9my&action=user_&from=2026-12-01&limit=50');
  assert.equal(adresseJournal('/x', {}), '/x');
  for (const g of GROUPES_JOURNAL) assert.ok(/^[a-z]+_$/.test(g), g);
});

test('santé des comptes : filtre par drapeau, sélection limitée aux comptes montrés', () => {
  const items = [{ id: 'a', flags: ['inactive'] }, { id: 'b', flags: ['no2fa', 'inactive'] }, { id: 'c', flags: [] }];
  assert.deepEqual(comptesFiltres(items, 'all').map((u) => u.id), ['a', 'b', 'c']);
  assert.deepEqual(comptesFiltres(items, 'no2fa').map((u) => u.id), ['b']);
  assert.deepEqual(selectionValide(['a', 'zz', 'c'], comptesFiltres(items, 'inactive')), ['a']);
  assert.deepEqual(selectionValide(undefined, items), []);
});

test('mesures d’usage du navigateur : identifiant d’écran seulement, lot borné, refus respectés', () => {
  assert.equal(ecranDe({ name: 'campaign', cid: 'Xk3sCampagne', view: 'fiche', id: 'secret123456' }), 'fiche');
  assert.equal(ecranDe({ name: 'campaign', cid: 'Xk3s', view: null }), 'dashboard');
  assert.equal(ecranDe({ name: 'settings' }), 'settings');
  assert.equal(ecranDe({ name: 'Nom Bizarre' }), null);
  assert.equal(ecranDe(null), null);
  const lot = lotNeuf();
  noterEcran(lot, 'fiche'); noterEcran(lot, 'fiche'); noterEcran(lot, 'wiki'); noterEcran(lot, '<x>'); noterEcran(lot, null);
  noterChargement(lot, 'boot', 812.6); noterChargement(lot, 'view', -1); noterChargement(lot, 'autre', 5); noterChargement(lot, 'view', 999999);
  assert.deepEqual(lot, { screens: { fiche: 2, wiki: 1 }, loads: [{ k: 'boot', ms: 813 }] });
  const json = JSON.stringify(lot);
  assert.ok(!json.includes('Xk3s') && !json.includes('secret'), 'ni campagne ni identifiant dans le lot');
  for (let i = 0; i < 60; i++) noterEcran(lot, `e${i}`);
  assert.ok(Object.keys(lot.screens).length <= 40);
  const me = { id: 'u' };
  assert.equal(mesurer({ features: { usage: true }, prefs: {}, me }), true);
  assert.equal(mesurer({ features: { usage: false }, prefs: {}, me }), false, 'coupées par l’administrateur');
  assert.equal(mesurer({ features: { usage: true }, prefs: { usageOptOut: true }, me }), false, 'refusées par le membre');
  assert.equal(mesurer({ features: { usage: true }, prefs: {}, me: null }), false, 'personne de connecté');
  assert.equal(mesurer({ features: { usage: true }, prefs: {}, me, mock: true }), false, 'démo');
});

test('textes de la supervision : mêmes clés en français et en anglais, anglais sans mot français', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  const FR = /[éèêàùçôîœ]|\b(le|la|les|des|une|ton|ta|tes|et|pour|avec)\b/i;
  for (const [k, v] of Object.entries(parts.en)) for (const s of typeof v === 'string' ? [v] : Object.values(v)) assert.doesNotMatch(s, FR, `${k} : ${s}`);
});

test('mesures d\'usage : nom d\'un écran par le titre de sa vue, jamais une clé absente demandée', () => {
  const dict = { 'espace.nav.fiche': 'Character sheet', 'nav.wiki': 'Campaign wiki', 'nav.campaigns': 'Campaigns' };
  const demandees = [];
  const o = {
    views: new Map([['fiche', { title: 'x.fiche', navTitle: 'espace.nav.fiche' }], ['wiki', { title: 'nav.wiki' }], ['vide', { title: 'cle.absente' }]]),
    has: (k) => k in dict,
    t: (k) => { demandees.push(k); return dict[k] ?? k; },
  };
  assert.equal(nomEcran('fiche', o), 'Character sheet'); // navTitle d'abord
  assert.equal(nomEcran('wiki', o), 'Campaign wiki');
  assert.equal(nomEcran('campaigns', o), 'Campaigns'); // sans vue : nav.<écran>
  assert.equal(nomEcran('vide', o), 'vide'); // titre sans clé : l'identifiant
  assert.equal(nomEcran('zzz', o), 'zzz');
  assert.deepEqual(demandees, ['espace.nav.fiche', 'nav.wiki', 'nav.campaigns'], 'aucune clé absente demandée');
});
