// Campagnes : MJ autonomes, quotas et cycle de vie (2.6, lot 5, A13 + A8) — logique pure partagée
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mbOf, sizeText, usageState, periodKey, clonePick, cloneSettings, cloneData, remapIds, remapJson, unlinkMissing, draftPlan, clonePlanData,
  exportEntry, exportRoll, exportAsset, exportComment, archiveName, freeUsername, GRANT_DEFAULTS, AI_PERIODS,
} from '../../shared/campagnes.js';

const MB = 1024 * 1024;

test('tailles et consommation : Mo/Ko selon la langue, seuils d’alerte', () => {
  assert.equal(mbOf(1.25 * MB), 1.3);
  assert.equal(sizeText(12.5 * MB), '12,5 Mo');
  assert.equal(sizeText(12.5 * MB, 'en'), '12.5 MB');
  assert.equal(sizeText(1536), '1,5 Ko');
  assert.equal(sizeText(0, 'en'), '0 KB');
  assert.equal(sizeText(10), '0,1 Ko', 'un fichier minuscule ne s’affiche pas « 0 »');
  assert.deepEqual(usageState(5, null), { state: 'none', pct: null });
  assert.deepEqual(usageState(10, 100), { state: 'ok', pct: 10 });
  assert.deepEqual(usageState(80, 100), { state: 'warn', pct: 80 });
  assert.deepEqual(usageState(100, 100), { state: 'full', pct: 100 });
  assert.deepEqual(usageState(150, 100), { state: 'full', pct: 100 });
  assert.deepEqual(usageState(0, 0), { state: 'full', pct: 100 }, 'quota nul : fermé');
  assert.equal(periodKey('2026-12-06', 'day'), '2026-12-06');
  assert.equal(periodKey('2026-12-06', 'month'), '2026-12');
  assert.deepEqual(AI_PERIODS, ['day', 'month']);
  assert.ok(GRANT_DEFAULTS.maxCampaigns >= 1 && Object.isFrozen(GRANT_DEFAULTS));
});

test('clone : squelette du wiki et outils du MJ, rien de privé d’un autre ni de la partie', () => {
  const o = { gmIds: ['gm1', 'gm2'], actorId: 'gm1' };
  const e = (type, visibility, owner_id, extra = {}) => ({ type, visibility, owner_id, collab: 0, deleted_at: null, ...extra });
  assert.ok(clonePick(e('npc', 'group', 'p1'), o), 'page publiée par un joueur');
  assert.ok(clonePick(e('npc', 'gm', 'gm2'), o), 'préparation d’un autre MJ');
  assert.ok(clonePick(e('place', 'private', 'gm1'), o), 'brouillon du MJ qui clone');
  assert.ok(!clonePick(e('place', 'private', 'gm2'), o), 'brouillon d’un autre MJ');
  assert.ok(!clonePick(e('npc', 'private', 'p1'), o), 'fiche privée d’un joueur');
  assert.ok(!clonePick(e('npc', 'gm', 'p1'), o), 'fiche d’un joueur montrée au MJ');
  assert.ok(!clonePick(e('npc', 'custom', 'p1'), o));
  assert.ok(!clonePick(e('npc', 'group', 'gm1', { deleted_at: '2026-01-01' }), o), 'corbeille');
  assert.ok(clonePick(e('note', 'group', 'p1', { collab: 1 }), o), 'page commune du wiki');
  assert.ok(!clonePick(e('note', 'group', 'p1'), o), 'note publiée personnelle');
  assert.ok(clonePick(e('table', 'gm', 'gm1'), o));
  assert.ok(clonePick(e('shop', 'group', 'gm2'), o));
  assert.ok(!clonePick(e('table', 'group', 'p1'), o), 'table d’un joueur');
  for (const t of ['session', 'event', 'expedition', 'rumor', 'clue', 'theory', 'debt', 'loot', 'stash', 'reminder', 'downtime', 'question']) assert.ok(!clonePick(e(t, 'group', 'gm1'), o), t);
  assert.deepEqual(cloneSettings({ ruleset: 'srd-5.2.1', gameDate: { y: 1 }, clock: {}, display: {}, secret: 'x', tz: 'Europe/Paris' }), { ruleset: 'srd-5.2.1', tz: 'Europe/Paris' });
  assert.deepEqual(cloneData('map', { image: 'a', board: {}, region: {}, dungeon: {} }), { image: 'a' });
  assert.deepEqual(cloneData('quest', { status: 'done' }), { status: 'open' });
  assert.deepEqual(cloneData('quest', { status: 'personal' }), { status: 'personal' });
  assert.deepEqual(cloneData('npc', { signups: [1], present: [2], reportId: 'x', role: 'maire' }), { role: 'maire' });
  assert.deepEqual(cloneData('npc', null), {});
});

test('clone (2.10) : ambiances et plans de séance pas encore joués, remis à neuf ; ni horloges, sondages, intermèdes, suivants', () => {
  const o = { gmIds: ['gm1', 'gm2'], actorId: 'gm1' };
  const e = (type, visibility, owner_id, extra = {}) => ({ type, visibility, owner_id, collab: 0, deleted_at: null, ...extra });
  const sc = (id, status, extra = {}) => ({ id, title: id, status, ...extra });
  const draft = { status: 'draft', scenes: [sc('s1aaaa', 'todo'), sc('s2aaaa', 'skipped')] };
  assert.ok(clonePick(e('ambiance', 'gm', 'gm2'), o));
  assert.ok(!clonePick(e('ambiance', 'gm', 'p1'), o), 'pas celle d’un joueur');
  assert.ok(clonePick(e('plan', 'gm', 'gm2', { data: JSON.stringify(draft) }), o), 'brouillon d’un autre MJ, partagé aux MJ');
  assert.ok(clonePick(e('plan', 'private', 'gm1', { data: JSON.stringify(draft) }), o), 'son propre brouillon');
  assert.ok(!clonePick(e('plan', 'private', 'gm2', { data: JSON.stringify(draft) }), o), 'brouillon « moi seul » d’un autre MJ');
  assert.ok(!clonePick(e('plan', 'gm', 'gm1', { data: JSON.stringify({ status: 'live', scenes: [] }) }), o), 'plan en cours');
  assert.ok(!clonePick(e('plan', 'gm', 'gm1', { data: JSON.stringify({ status: 'draft', scenes: [sc('s1aaaa', 'played')] }) }), o), 'scène déjà jouée');
  assert.ok(clonePick(e('plan', 'gm', 'gm1', { data: '{' }), o), 'donnée abîmée : lue comme un brouillon vide');
  assert.equal(draftPlan({ status: 'closed', scenes: [] }), false);
  for (const t of ['clock', 'poll', 'downtime', 'follower']) assert.ok(!clonePick(e(t, 'gm', 'gm1'), o), t);
  const keep = new Set(['placeAAAAAA1', 'encAAAAAAAA1']);
  const d = clonePlanData({
    status: 'draft', sessionId: 'sessAAAAAAA1', expeditionId: 'expAAAAAAAA1', planned: 'sessAAAAAAA1', tv: { id: 'placeAAAAAA1', at: '2026-01-01T00:00:00Z' },
    found: [{ id: 'clueAAAAAAA1', scene: null, at: '2026-01-01T00:00:00Z' }], clues: ['clueAAAAAAA1'], from: { id: 'planAAAAAAA1', title: 'Avant' },
    scenes: [sc('s1aaaa', 'skipped', { place: 'placeAAAAAA1', npcs: ['npcAAAAAAAA1'], encounters: ['encAAAAAAAA1'], clues: ['clueAAAAAAA1'], spent: 90, minutes: 20, notes: 'n', from: { id: 'planAAAAAAA1', title: 'Avant' } }), sc('s2aaaa', 'slipped')],
  }, keep);
  assert.deepEqual([d.status, d.sessionId, d.expeditionId, d.planned, d.tv, d.found, d.clues, d.from, d.current], ['draft', null, null, null, null, [], [], null, null]);
  assert.equal(d.scenes.length, 1, 'scène glissée vers un autre plan : pas reprise');
  assert.deepEqual([d.scenes[0].status, d.scenes[0].spent, d.scenes[0].place, d.scenes[0].npcs, d.scenes[0].encounters, d.scenes[0].clues, d.scenes[0].from, d.scenes[0].minutes, d.scenes[0].notes],
    ['todo', 0, 'placeAAAAAA1', [], ['encAAAAAAAA1'], [], null, 20, 'n']);
  assert.deepEqual(cloneData('plan', { status: 'draft', scenes: [sc('s1aaaa', 'todo', { place: 'placeAAAAAA1' })] }, { keep }).scenes[0].place, 'placeAAAAAA1');
});

test('identifiants : remplacés seulement quand ils sont isolés et connus ; liens vers des fiches absentes retirés', () => {
  const map = new Map([['abcdefghijk2', 'ZZZZZZZZZZZ9']]);
  assert.equal(remapIds('voir abcdefghijk2 et xabcdefghijk2', map), 'voir ZZZZZZZZZZZ9 et xabcdefghijk2');
  assert.equal(remapIds('[[entry:abcdefghijk2|Moulin]]', map), '[[entry:ZZZZZZZZZZZ9|Moulin]]');
  assert.equal(remapIds('mot ordinaire de douze lettres : enchantement', map), 'mot ordinaire de douze lettres : enchantement');
  assert.equal(remapIds(null, map), null);
  assert.deepEqual(remapJson({ portrait: 'abcdefghijk2', list: ['abcdefghijk2'] }, map), { portrait: 'ZZZZZZZZZZZ9', list: ['ZZZZZZZZZZZ9'] });
  const keep = new Set(['ZZZZZZZZZZZ9']);
  assert.equal(unlinkMissing('A [[entry:ZZZZZZZZZZZ9|Moulin]] B [[entry:qqqqqqqqqqq2|Secret]] C [[entry:rrrrrrrrrrr2]]', keep), 'A [[entry:ZZZZZZZZZZZ9|Moulin]] B Secret C ');
});

test('export : ce que la table ou les MJ voient part toujours, le privé seulement avec accord', () => {
  const consent = new Set(['p1']);
  assert.ok(exportEntry({ visibility: 'group', owner_id: 'p2' }, consent));
  assert.ok(exportEntry({ visibility: 'gm', owner_id: 'p2' }, consent));
  assert.ok(exportEntry({ visibility: 'private', owner_id: 'p1' }, consent));
  assert.ok(!exportEntry({ visibility: 'private', owner_id: 'p2' }, consent));
  assert.ok(!exportEntry({ visibility: 'custom', owner_id: 'p2' }, consent));
  assert.ok(!exportEntry({ visibility: 'group', owner_id: 'p1', deleted_at: 'x' }, consent), 'corbeille : jamais');
  assert.ok(exportRoll({ visibility: 'gm', user_id: 'p2' }, consent));
  assert.ok(!exportRoll({ visibility: 'private', user_id: 'p2' }, consent));
  assert.ok(exportAsset({ visibility: 'private', owner_id: 'p1' }, consent));
  assert.ok(!exportAsset({ visibility: 'private', owner_id: 'p2' }, consent));
  assert.ok(exportComment({ vis: null, author_id: 'p2' }, consent));
  assert.ok(!exportComment({ vis: 'private', author_id: 'p2' }, consent));
  assert.ok(!exportComment({ vis: 'group', author_id: 'p1', deleted_at: 'x' }, consent));
  assert.equal(archiveName('Mages de Toulouse !', new Date('2026-12-06T10:00:00Z')), 'grimoire-campagne-mages-de-toulouse-2026-12-06.tar.gz');
  assert.equal(archiveName('Ἀθῆναι', new Date('2026-12-06T10:00:00Z')), 'grimoire-campagne-campagne-2026-12-06.tar.gz');
  assert.equal(freeUsername('remy', ['Remy']), 'remy-2');
  assert.equal(freeUsername('remy', ['remy', 'remy-2']), 'remy-3');
  assert.equal(freeUsername('lea', []), 'lea');
  assert.equal(freeUsername('é', []), 'joueur');
  assert.equal(freeUsername('ab', []), 'ab0-2', 'trois caractères au moins');
});
