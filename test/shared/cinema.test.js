// Écran de table cinématique et régie (3.0, lot 4, ecran-cinema) : logique pure partagée (shared/cinema.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tvReduce, emptyRegie, cleanRegie, cleanQueueItem, queueOp, timerLeft, fmtTimer, gateMoment, momentsBetween, chooseShot, frameAround,
  camTransform, tensionRaw, nextTension, autoDecision, autoFades, cleanLevel, levelOf, openingFresh, prologueMs, prologueText,
  REGIE, MOMENT_GAP_MS, TARGET_RECENT_MS,
} from '../../shared/cinema.js';

const ID = 'abcdefABCDEF';
const ID2 = 'zyxwvuZYXWVU';
const seq = () => { let x = 12345; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; };

test('état de la régie : vide par défaut, donnée abîmée tolérée, bornes', () => {
  const e = emptyRegie();
  assert.equal(e.black, false); assert.deepEqual(e.camera, { mode: 'auto', shot: 'overview' }); assert.deepEqual(e.queue, []);
  assert.deepEqual(e.auto, { ambiance: true, tension: true, voice: false });
  assert.deepEqual(cleanRegie(null), e);
  assert.deepEqual(cleanRegie('x'), e);
  const s = cleanRegie({ black: 'oui', camera: { mode: 'drone', shot: 'loin' }, timer: { endsAt: 'demain' }, npc: { name: '', line: 'x', at: '2026-12-08T20:00:00Z' }, show: { id: 'court', at: '2026-12-08T20:00:00Z' }, auto: { ambiance: false, voice: 1 } });
  assert.equal(s.black, false); assert.deepEqual(s.camera, { mode: 'auto', shot: 'overview' });
  assert.equal(s.timer, null); assert.equal(s.npc, null); assert.equal(s.show, null);
  assert.deepEqual(s.auto, { ambiance: false, tension: true, voice: false });
  const q = Array.from({ length: 30 }, (_, i) => ({ id: `q${String(i).padStart(4, '0')}`, kind: 'shot', shot: 'active' }));
  assert.equal(cleanRegie({ queue: [...q, q[0]] }).queue.length, REGIE.queue);
  const n = cleanRegie({ npc: { id: ID, name: 'Ignoré', line: '  Bonsoir\n\tvoyageurs  ', at: '2026-12-08T20:00:00Z', n: 3 } }).npc;
  assert.deepEqual(n, { id: ID, name: '', line: 'Bonsoir voyageurs', at: '2026-12-08T20:00:00Z', n: 3 });
});

test('élément de la file : révélation, ambiance, plan, réplique ; refus des formes invalides', () => {
  assert.equal(cleanQueueItem({ kind: 'reveal' }), null);
  assert.equal(cleanQueueItem({ kind: 'bidule', ref: ID }), null);
  assert.deepEqual(cleanQueueItem({ kind: 'reveal', ref: ID, label: 'La tour' }), { id: '', kind: 'reveal', ref: ID, label: 'La tour' });
  assert.equal(cleanQueueItem({ kind: 'shot', shot: 'drone' }), null);
  assert.equal(cleanQueueItem({ kind: 'shot', shot: 'target' }).shot, 'target');
  assert.equal(cleanQueueItem({ kind: 'npc', name: 'Passeur' }), null, 'réplique obligatoire');
  assert.equal(cleanQueueItem({ kind: 'npc', line: 'Halte !' }), null, 'qui parle ?');
  const it = cleanQueueItem({ kind: 'npc', name: '  Le passeur ', line: 'Trois pièces.' });
  assert.equal(it.name, 'Le passeur'); assert.equal(it.ref, null);
  assert.equal(cleanQueueItem({ kind: 'npc', ref: ID, name: 'x', line: 'Bonjour' }).name, '');
  assert.equal(cleanQueueItem({ kind: 'npc', name: 'A'.repeat(200), line: 'B'.repeat(900) }).line.length, REGIE.line);
});

test('file de la régie : ajouter, déplacer, retirer, prendre le suivant ; l’état d’entrée est intact', () => {
  const rng = seq();
  let s = emptyRegie();
  const r1 = queueOp(s, 'add', { item: { kind: 'reveal', ref: ID, label: 'PNJ' } }, rng);
  assert.ok(r1.ok); assert.match(r1.item.id, /^q[a-z0-9]{9}$/);
  assert.equal(s.queue.length, 0, 'pas de mutation');
  s = r1.state;
  s = queueOp(s, 'add', { item: { kind: 'ambiance', ref: ID2 } }, rng).state;
  s = queueOp(s, 'add', { item: { kind: 'shot', shot: 'active' } }, rng).state;
  assert.deepEqual(s.queue.map((x) => x.kind), ['reveal', 'ambiance', 'shot']);
  s = queueOp(s, 'move', { id: s.queue[2].id, dir: -1 }).state;
  assert.deepEqual(s.queue.map((x) => x.kind), ['reveal', 'shot', 'ambiance']);
  s = queueOp(s, 'move', { id: s.queue[0].id, dir: -1 }).state;
  assert.equal(s.queue[0].kind, 'reveal', 'en tête, il y reste');
  const t = queueOp(s, 'take');
  assert.equal(t.item.kind, 'reveal'); assert.equal(t.state.queue.length, 2);
  const t2 = queueOp(t.state, 'take', { id: t.state.queue[1].id });
  assert.equal(t2.item.kind, 'ambiance');
  assert.equal(queueOp(t2.state, 'remove', { id: 'qinconnu00' }).error, 'no_item');
  assert.equal(queueOp(emptyRegie(), 'take').error, 'no_item');
  assert.equal(queueOp(s, 'add', { item: { kind: 'shot' } }).error, 'bad_item');
  assert.deepEqual(queueOp(s, 'clear').state.queue, []);
  let full = emptyRegie();
  for (let i = 0; i < REGIE.queue; i++) full = queueOp(full, 'add', { item: { kind: 'shot', shot: 'overview' } }, rng).state;
  assert.equal(queueOp(full, 'add', { item: { kind: 'shot', shot: 'overview' } }, rng).error, 'queue_full');
  assert.equal(new Set(full.queue.map((x) => x.id)).size, REGIE.queue, 'identifiants uniques');
});

test('minuteur : secondes restantes et affichage', () => {
  const now = Date.parse('2026-12-08T20:00:00Z');
  assert.equal(timerLeft({ endsAt: '2026-12-08T20:05:00Z' }, now), 300);
  assert.equal(timerLeft({ endsAt: '2026-12-08T19:59:00Z' }, now), 0);
  assert.equal(timerLeft(null, now), 0);
  assert.equal(fmtTimer(65), '01:05'); assert.equal(fmtTimer(3725), '1:02:05'); assert.equal(fmtTimer(-3), '00:00');
});

test('un grand moment par minute : sinon un simple éclat ; réglage « réduire » : toujours l’éclat', () => {
  const t = 1_000_000;
  assert.equal(gateMoment(null, t), 'big');
  assert.equal(gateMoment(t - 10_000, t), 'flash');
  assert.equal(gateMoment(t - MOMENT_GAP_MS, t), 'big');
  assert.equal(gateMoment(t - MOMENT_GAP_MS + 1, t), 'flash');
  assert.equal(gateMoment(null, t, { reduce: true }), 'flash');
});

test('moments entre deux états de l’écran : intro, tour, révélation, ouverture, générique, PNJ', () => {
  assert.deepEqual(momentsBetween(null, { combat: { id: 'c1' } }), [], 'premier état : rien (écran rouvert)');
  const a = { combat: null, reveal: null };
  assert.deepEqual(momentsBetween(a, { combat: { id: 'c1', started: false } }).map((m) => m.kind), ['intro']);
  assert.deepEqual(momentsBetween({ combat: { id: 'c1', started: false } }, { combat: { id: 'c1', started: true, turnId: 'x' } }).map((m) => m.kind), ['intro']);
  const b = { combat: { id: 'c1', started: true, turnId: 'x', round: 1 } };
  assert.deepEqual(momentsBetween(b, { combat: { id: 'c1', started: true, turnId: 'y', round: 1 } }).map((m) => m.kind), ['turn']);
  assert.deepEqual(momentsBetween(b, b), []);
  const m = momentsBetween({ reveal: 'r1', opening: null }, { reveal: 'r2', opening: 'o1', credits: 'k1', npc: 'n1' }).map((x) => x.kind);
  assert.deepEqual(m, ['reveal', 'opening', 'credits', 'npc']);
});

test('caméra réalisée : choix du plan en automatique et en mode réalisateur', () => {
  const now = 50_000;
  assert.equal(chooseShot({ mode: 'auto', active: false }), 'overview');
  assert.equal(chooseShot({ mode: 'auto', active: true }), 'active');
  assert.equal(chooseShot({ mode: 'auto', active: true, targetAt: now - 2000, nowMs: now }), 'target');
  assert.equal(chooseShot({ mode: 'auto', active: true, targetAt: now - TARGET_RECENT_MS - 1, nowMs: now }), 'active', 'cible trop ancienne');
  assert.equal(chooseShot({ mode: 'director', shot: 'overview', active: true, targetAt: now, nowMs: now }), 'overview', 'le MJ a la main');
  assert.equal(chooseShot({ mode: 'director', shot: 'target', active: true, targetAt: null }), 'active', 'pas de cible : gros plan');
  assert.equal(chooseShot({ mode: 'director', shot: 'active', active: false }), 'overview');
  assert.equal(chooseShot({ mode: 'director', shot: 'target', targetAt: 1, nowMs: 9e9 }), 'target', 'réalisateur : même ancienne');
});

test('caméra : cadre au rapport de l’écran, dans la carte ; transformation qui remplit la vue sans en sortir', () => {
  const f = frameAround({ x0: 100, y0: 100, x1: 110, y1: 110 }, { minW: 320, minH: 180, mapW: 2000, mapH: 1000 });
  assert.ok(Math.abs(f.w / f.h - 16 / 9) < 0.01); assert.ok(f.w >= 320 && f.h >= 180);
  assert.equal(f.x, 0, 'collé au bord gauche plutôt que hors de la carte');
  const g = frameAround({ x0: 0, y0: 0, x1: 5000, y1: 5000 }, { minW: 10, minH: 10, mapW: 1000, mapH: 800 });
  assert.ok(g.w <= 1000 && g.h <= 800);
  const view = { x: 0, y: 0, w: 1600, h: 900 };
  assert.deepEqual(camTransform(view, view), { s: 1, tx: 0, ty: 0 });
  const t = camTransform(view, { x: 400, y: 225, w: 800, h: 450 });
  assert.equal(t.s, 2); assert.equal(t.tx, -800); assert.equal(t.ty, -450);
  // cadre minuscule : agrandissement plafonné à 4
  assert.equal(camTransform(view, { x: 10, y: 10, w: 1, h: 1 }).s, 4);
  // cadre au bord : la vue agrandie ne montre rien hors de la vue d'ensemble
  const e = camTransform(view, { x: 0, y: 0, w: 400, h: 225 });
  assert.equal(e.tx, 0); assert.equal(e.ty, 0);
  assert.deepEqual(camTransform(view, { x: 0, y: 0, w: 0, h: 0 }), { s: 1, tx: 0, ty: 0 });
});

test('tension du combat : seuils (PV du groupe, combattants à terre, boss blessé)', () => {
  const pc = (hp, max = 40, down = false) => ({ side: 'party', hp, max, down });
  assert.equal(tensionRaw([]), 0);
  assert.equal(tensionRaw([pc(40), pc(35)]), 0);
  assert.equal(tensionRaw([pc(20), pc(20)]), 1, 'moitié des PV');
  assert.equal(tensionRaw([pc(10), pc(10)]), 2, 'quart des PV');
  assert.equal(tensionRaw([pc(40), pc(0, 40, true)]), 1, 'un à terre');
  assert.equal(tensionRaw([pc(40), pc(0, 40, true), pc(0, 40, true), pc(40), pc(40), pc(40)]), 2, 'deux à terre');
  const boss = (hp) => ({ side: 'foe', hp, max: 200 });
  const sbire = { side: 'foe', hp: 7, max: 7 };
  assert.equal(tensionRaw([pc(40), boss(150), sbire]), 0);
  assert.equal(tensionRaw([pc(40), boss(90), sbire]), 1, 'boss à moitié');
  assert.equal(tensionRaw([pc(40), boss(40), sbire]), 2, 'boss au quart');
  assert.equal(tensionRaw([pc(40), { side: 'foe', hp: 5, max: 30 }, { side: 'foe', hp: 30, max: 30 }]), 0, 'pas de boss sans écart net');
  assert.equal(tensionRaw([pc(40), { side: 'foe', hp: 5, max: 30, boss: true }, { side: 'foe', hp: 30, max: 30 }]), 2, 'boss marqué');
  assert.equal(tensionRaw([pc(40), { side: 'foe', hp: 0, max: 200, down: true }]), 0, 'boss vaincu : la tension retombe');
});

test('tension suivie : monte tout de suite, redescend d’un cran après le délai', () => {
  let t = nextTension(null, 2, 1000);
  assert.deepEqual(t, { level: 2, at: 1000 });
  t = nextTension(t, 0, 5000);
  assert.equal(t.level, 2, 'pas au premier soin');
  t = nextTension(t, 0, 21_000);
  assert.deepEqual(t, { level: 1, at: 21_000 }, 'un cran');
  t = nextTension(t, 0, 30_000);
  assert.equal(t.level, 1);
  t = nextTension(t, 0, 41_000);
  assert.equal(t.level, 0);
  assert.equal(nextTension(t, 9, 41_001).level, 2, 'borné à 2');
});

test('ambiance qui suit la soirée : scène, ouverture, combat et retour ; le MJ garde la main', () => {
  assert.equal(autoDecision({ event: 'scene', auto: false, scene: ID }), null, 'automatique coupé');
  assert.deepEqual(autoDecision({ event: 'scene', scene: ID, current: null }), { play: ID, reason: 'scene' });
  assert.equal(autoDecision({ event: 'scene', scene: ID, current: ID }), null, 'joue déjà');
  assert.equal(autoDecision({ event: 'scene', scene: null, current: ID2 }), null, 'scène sans ambiance : rien ne change');
  assert.deepEqual(autoDecision({ event: 'opening', opening: ID }), { play: ID, reason: 'opening' });
  assert.deepEqual(autoDecision({ event: 'combat-start', combat: ID2, current: ID }), { play: ID2, reason: 'combat', resume: ID });
  assert.deepEqual(autoDecision({ event: 'combat-end', combat: ID2, current: ID2, autoPlayed: ID2, resume: ID }), { play: ID, reason: 'after' });
  assert.deepEqual(autoDecision({ event: 'combat-end', combat: ID2, current: ID2, autoPlayed: ID2, resume: null }), { stop: true, reason: 'after' });
  assert.equal(autoDecision({ event: 'combat-end', combat: ID2, current: ID2, autoPlayed: null, resume: ID }), null, 'lancée par le MJ : elle reste');
  assert.equal(autoDecision({ event: 'combat-end', combat: ID2, current: ID, autoPlayed: ID2, resume: ID }), null, 'le MJ a changé entre-temps');
  assert.equal(autoDecision({ event: 'inconnu' }), null);
});

test('fondus d’une ambiance lancée toute seule : jamais de coupure nette', () => {
  const t = autoFades([{ role: 'bed', fadeIn: 0, fadeOut: 0 }, { role: 'bed', fadeIn: 8, fadeOut: 10 }, { role: 'fx', fadeIn: 0, fadeOut: 0 }]);
  assert.deepEqual(t.map((x) => [x.fadeIn, x.fadeOut]), [[2, 3], [8, 10], [0, 0]]);
});

test('PNJ qui parle : niveau de voix borné, calculé sur place', () => {
  assert.equal(cleanLevel(2), 1); assert.equal(cleanLevel(-1), 0); assert.equal(cleanLevel('x'), 0); assert.equal(cleanLevel(0.4567), 0.46);
  assert.equal(levelOf(new Float32Array(256)), 0, 'silence');
  const loud = new Float32Array(256).map((_, i) => (i % 2 ? 0.2 : -0.2));
  assert.ok(levelOf(loud) > 0.5 && levelOf(loud) <= 1);
  assert.equal(levelOf([]), 0);
});

test('ouverture de la soirée : fraîcheur, durée du prologue, texte nettoyé', () => {
  const at = '2026-12-08T20:00:00Z';
  const t0 = Date.parse(at);
  assert.equal(openingFresh({ at }, t0 + 60_000), true);
  assert.equal(openingFresh({ at }, t0 + REGIE.openingMin * 60_000 + 1), false);
  assert.equal(openingFresh(null, t0), false);
  assert.equal(prologueMs('court'), 8000);
  assert.equal(prologueMs('x'.repeat(5000)), 40000);
  assert.equal(prologueMs('x'.repeat(5000), true), 12000);
  const txt = prologueText('# Titre\nLe **groupe** a vu [[Hamlin|le passeur]] et entry:abcdefABCDEF.\n\n\n\n![img](x.png)Fin.');
  assert.equal(txt, 'Titre\nLe groupe a vu le passeur et .\n\nFin.');
  const long = prologueText('Une phrase. '.repeat(300), 200);
  assert.ok(long.length <= 205 && long.endsWith('…'));
});

test('tvReduce : état réduit de l’écran, puis moments joués d’un état à l’autre', () => {
  assert.equal(tvReduce(null), null);
  const base = { combat: null, revealed: null, regie: { opening: null, credits: null, npc: null }, recap: null };
  const a = tvReduce(base);
  assert.deepEqual(a, { combat: null, reveal: null, opening: null, place: null, credits: null, npc: null });
  const fight = { ...base, combat: { id: 'c1', started: false, round: 1, order: [{ id: 'x', current: false }] } };
  assert.deepEqual(momentsBetween(a, tvReduce(fight)).map((m) => m.kind), ['intro']);
  const started = { ...fight, combat: { ...fight.combat, started: true, order: [{ id: 'x', current: true }] } };
  assert.deepEqual(momentsBetween(tvReduce(fight), tvReduce(started)).map((m) => m.kind), ['intro']);
  const turn2 = { ...started, combat: { ...started.combat, order: [{ id: 'x', current: false }, { id: 'y', current: true }] } };
  assert.deepEqual(momentsBetween(tvReduce(started), tvReduce(turn2)).map((m) => m.kind), ['turn']);
  const rev = { ...base, revealed: { type: 'npc', id: 'n1', revealedAt: '2026-01-01T00:00:00Z' } };
  assert.equal(tvReduce(rev).reveal, 'npc:n1:2026-01-01T00:00:00Z');
  // bilan envoyé à l'écran : générique ; rejoué par le MJ : nouvelle clé
  const rc = { ...base, recap: { session: { id: 's1' } } };
  assert.equal(tvReduce(rc).credits, 'recap:s1');
  assert.deepEqual(momentsBetween(a, tvReduce(rc)).map((m) => m.kind), ['credits']);
  const again = { ...rc, regie: { ...rc.regie, credits: { at: '2026-01-01T01:00:00Z' } } };
  assert.deepEqual(momentsBetween(tvReduce(rc), tvReduce(again)).map((m) => m.kind), ['credits']);
  const op = { ...base, regie: { ...base.regie, opening: { at: 'o1', place: { at: 'p1' } }, npc: { n: 3 } } };
  assert.deepEqual(tvReduce(op).place, 'p1');
  assert.deepEqual(momentsBetween(a, tvReduce(op)).map((m) => m.kind), ['opening', 'npc']);
});

