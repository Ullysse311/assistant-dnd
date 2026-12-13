// 3.2 (lot 9, VP10) couverture de campagne : prochaine soirée (fuseaux, soirée passée), compte à rebours, choix du fond
// (publié seulement), frise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prochaineSoiree, compteRebours, choisirFond, frise, texteCourt, sansGuillemets, joursEntre, GRACE_MS } from '../../shared/couverture.js';
import { zonedToUtc } from '../../server/lib/fuseau.js';

const NOW = Date.parse('2026-12-09T18:00:00Z');
const toUtcIn = (tz) => (date, time) => zonedToUtc(date, time || '00:00', tz);
const S = (id, date, time, extra = {}) => ({ id, type: 'session', title: id, visibility: 'group', data: { status: 'planned', date, time }, ...extra });

test('joursEntre : jours de calendrier, dates invalides', () => {
  assert.equal(joursEntre('2026-12-09', '2026-12-16'), 7);
  assert.equal(joursEntre('2026-12-31', '2027-01-01'), 1);
  assert.equal(joursEntre('2026-03-28', '2026-03-30'), 2); // changement d'heure : toujours des jours entiers
  assert.equal(joursEntre('2026-12-09', '2026-12-08'), -1);
  assert.equal(joursEntre('', '2026-12-08'), null);
  assert.equal(joursEntre('2026-12-09', 'demain'), null);
});

test('prochaine soirée : publiée, planifiée ou confirmée, la plus proche ; passée ou non publiée écartée', () => {
  const items = [
    S('passee', '2026-12-01', '20:00'),
    S('secrete', '2026-12-10', '20:00', { visibility: 'gm' }),
    S('privee', '2026-12-10', '19:00', { visibility: 'private' }),
    { id: 'proposee', type: 'expedition', title: 'proposée', visibility: 'group', data: { status: 'proposed', date: '2026-12-10' } },
    S('lancee', '2026-12-10', '18:00', { data: { status: 'live', date: '2026-12-10', time: '18:00' } }),
    S('bonne', '2026-12-12', '20:30'),
    { id: 'sortie', type: 'expedition', title: 'sortie', visibility: 'group', data: { status: 'scheduled', date: '2026-12-15' } },
  ];
  const p = prochaineSoiree(items, { today: '2026-12-09', now: NOW, toUtc: toUtcIn('Europe/Paris') });
  assert.equal(p.id, 'bonne');
  assert.equal(p.time, '20:30');
  assert.equal(p.at, '2026-12-12T19:30:00.000Z'); // 20 h 30 à Paris en hiver = 19 h 30 UTC
  // sans la séance : la sortie confirmée (date sans heure)
  const q = prochaineSoiree(items.filter((x) => x.id !== 'bonne'), { today: '2026-12-09', now: NOW, toUtc: toUtcIn('Europe/Paris') });
  assert.equal(q.id, 'sortie');
  assert.equal(q.time, null);
  assert.equal(prochaineSoiree([], { today: '2026-12-09', now: NOW, toUtc: toUtcIn('Europe/Paris') }), null);
  assert.equal(prochaineSoiree(null, { today: '2026-12-09', now: NOW, toUtc: toUtcIn('Europe/Paris') }), null);
});

test('prochaine soirée : fuseau de la campagne (même date et heure, instants différents)', () => {
  const items = [S('a', '2026-12-10', '20:00')];
  const paris = prochaineSoiree(items, { today: '2026-12-09', now: NOW, toUtc: toUtcIn('Europe/Paris') });
  const ny = prochaineSoiree(items, { today: '2026-12-09', now: NOW, toUtc: toUtcIn('America/New_York') });
  const tokyo = prochaineSoiree(items, { today: '2026-12-09', now: NOW, toUtc: toUtcIn('Asia/Tokyo') });
  assert.equal(paris.at, '2026-12-10T19:00:00.000Z');
  assert.equal(ny.at, '2026-12-11T01:00:00.000Z');
  assert.equal(tokyo.at, '2026-12-10T11:00:00.000Z');
  // en été (heure d'été à Paris)
  const ete = prochaineSoiree([S('b', '2026-07-01', '20:00')], { today: '2026-06-30', now: Date.parse('2026-06-30T12:00:00Z'), toUtc: toUtcIn('Europe/Paris') });
  assert.equal(ete.at, '2026-07-01T18:00:00.000Z');
});

test('soirée passée : gardée 6 h après son heure (en retard), puis écartée', () => {
  const at = Date.parse('2026-12-09T19:00:00Z'); // 20 h à Paris
  const items = [S('ce-soir', '2026-12-09', '20:00')];
  const opts = (now) => ({ today: '2026-12-09', now, toUtc: toUtcIn('Europe/Paris') });
  assert.equal(prochaineSoiree(items, opts(at + 3600e3))?.id, 'ce-soir');
  assert.equal(prochaineSoiree(items, opts(at + GRACE_MS + 1)), null);
  // sans heure : toute la journée locale, plus rien le lendemain
  const jour = [{ ...S('jour', '2026-12-09', undefined) }];
  assert.equal(prochaineSoiree(jour, opts(NOW))?.id, 'jour');
  assert.equal(prochaineSoiree(jour, { ...opts(NOW + 86400e3), today: '2026-12-10' }), null);
});

test('compte à rebours : jours, heures, minutes, maintenant, aujourd’hui, passé', () => {
  const soiree = (at, time = '20:00', date = '2026-12-12') => ({ at: new Date(at).toISOString(), date, time });
  assert.deepEqual(compteRebours(soiree(NOW + 3 * 86400e3 + 2 * 3600e3 + 15 * 60e3), { now: NOW }), { etat: 'jours', jours: 3, heures: 2, minutes: 15 });
  assert.deepEqual(compteRebours(soiree(NOW + 2 * 3600e3 + 59 * 60e3 + 30e3), { now: NOW }), { etat: 'heures', jours: 0, heures: 3, minutes: 0 }); // arrondi au-dessus
  assert.deepEqual(compteRebours(soiree(NOW + 20e3), { now: NOW }), { etat: 'heures', jours: 0, heures: 0, minutes: 1 });
  assert.equal(compteRebours(soiree(NOW - 3600e3), { now: NOW }).etat, 'maintenant');
  assert.equal(compteRebours(soiree(NOW - GRACE_MS - 1), { now: NOW }).etat, 'passe');
  assert.equal(compteRebours(null).etat, 'passe');
  assert.equal(compteRebours({ at: 'n’importe quoi', date: '2026-12-12', time: '20:00' }, { now: NOW }).etat, 'passe');
  // date sans heure : jours de calendrier dans le fuseau de la campagne
  assert.deepEqual(compteRebours({ at: '2026-12-11T23:00:00.000Z', date: '2026-12-12', time: null }, { now: NOW, today: '2026-12-09' }), { etat: 'jours', jours: 3, heures: 0, minutes: 0 });
  assert.equal(compteRebours({ at: '2026-12-08T23:00:00.000Z', date: '2026-12-09', time: null }, { now: NOW, today: '2026-12-09' }).etat, 'aujourdhui');
  assert.equal(compteRebours({ at: '2026-12-07T23:00:00.000Z', date: '2026-12-08', time: null }, { now: NOW, today: '2026-12-09' }).etat, 'passe');
});

test('fond : publié seulement (carte ET fichier), image seulement ; région d’abord, puis le plus récent', () => {
  const img = (id, visibility = 'group', mime = 'image/png') => ({ id, visibility, mime });
  const c = (id, extra) => ({ id, title: id, kind: 'map', visibility: 'group', level: null, updatedAt: '2026-12-01', asset: img('a-' + id), ...extra });
  assert.equal(choisirFond([]), null);
  assert.equal(choisirFond(null), null);
  // jamais une carte non publiée, ni un fichier non publié, ni autre chose qu'une image
  assert.equal(choisirFond([c('gm', { visibility: 'gm', level: 'region' }), c('priv', { visibility: 'private' }), c('custom', { visibility: 'custom' })]), null);
  assert.equal(choisirFond([c('fic', { asset: img('x', 'gm') }), c('pdf', { asset: img('y', 'group', 'application/pdf') }), c('sans', { asset: null })]), null);
  const choix = choisirFond([
    c('ville', { level: 'city', updatedAt: '2026-12-08' }),
    c('secret', { visibility: 'gm', level: 'region', updatedAt: '2026-12-09' }),
    c('region', { level: 'region', updatedAt: '2026-11-01' }),
    { id: 'lettre', title: 'Lettre', kind: 'handout', visibility: 'group', updatedAt: '2026-12-09', asset: img('a-lettre') },
  ]);
  assert.deepEqual(choix, { assetId: 'a-region', entryId: 'region', title: 'region', kind: 'map' });
  assert.equal(choisirFond([c('v1', { updatedAt: '2026-12-01' }), c('v2', { updatedAt: '2026-12-05' })]).entryId, 'v2');
  // aucune carte : l'illustration publiée
  assert.equal(choisirFond([{ id: 'lettre', title: 'Lettre', kind: 'handout', visibility: 'group', asset: img('a-lettre') }]).kind, 'handout');
});

test('frise : publiée seulement, du plus ancien au plus récent, 6 au plus, texte court sans Markdown', () => {
  const ev = (i, extra = {}) => ({ id: 'e' + i, type: 'event', body: `Ligne **${i}**`, visibility: 'group', createdAt: `2026-12-0${i}T20:00:00Z`, kind: 'note', ...extra });
  const items = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ev(i)).concat([ev(9, { visibility: 'gm', body: 'secret' }), ev(9, { id: 'p', visibility: 'private', body: 'privé' })]);
  const f = frise(items);
  assert.equal(f.length, 6);
  assert.deepEqual(f.map((x) => x.id), ['e3', 'e4', 'e5', 'e6', 'e7', 'e8']);
  assert.equal(f[0].text, 'Ligne 3');
  assert.ok(!f.some((x) => /secret|privé/.test(x.text)));
  assert.deepEqual(frise(null), []);
  assert.equal(texteCourt('', 'Première ligne\nseconde'), 'Première ligne');
  assert.equal(texteCourt('Titre', 'corps'), 'Titre');
  assert.equal(texteCourt('', `Voir [[entry:abc123def456]] ${'x'.repeat(200)}`).length, 90);
});

// 4.0.2 (revue-ecrans) : la couverture met la citation entre guillemets ; ceux qu'un membre a tapés ne se doublent plus
test('sansGuillemets : retire une paire de guillemets autour de la citation, rien d’autre', () => {
  assert.equal(sansGuillemets('“Never trust a dry ferryman.”'), 'Never trust a dry ferryman.');
  assert.equal(sansGuillemets('« Le gué ne pardonne pas »'), 'Le gué ne pardonne pas');
  assert.equal(sansGuillemets('"Run!"'), 'Run!');
  assert.equal(sansGuillemets('„Wer da?“'), 'Wer da?');
  assert.equal(sansGuillemets('Sans guillemets'), 'Sans guillemets');
  assert.equal(sansGuillemets('Il a dit « non » deux fois'), 'Il a dit « non » deux fois', 'guillemets au milieu : gardés');
  assert.equal(sansGuillemets('« Début seulement'), '« Début seulement', 'un seul guillemet : gardé');
  assert.equal(sansGuillemets('l’orage’'), 'l’orage’', 'apostrophes : gardées');
  assert.equal(sansGuillemets('“”'), '“”', 'rien entre les guillemets : gardé');
  assert.equal(sansGuillemets(null), '');
});
