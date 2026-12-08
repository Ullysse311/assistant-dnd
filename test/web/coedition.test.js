// Wiki écrit à plusieurs en direct (3.1, lot 6, BK8) : session d'un éditeur (web/src/views/_coedition-logic.js) contre
// un serveur simulé (même structure, même relais que services/coedition.js) : frappes concurrentes livrées dans un ordre
// au hasard (graine affichée) → mêmes textes partout ; annulation sélective (mes gestes seulement) ; hors ligne puis
// retour (opérations gardées, renvoyées, sans doublon) ; onglet rechargé hors ligne (stockage) ; document recréé
// (nouvelle génération) → refusion ; calque des curseurs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc, fusionner } from '../../shared/coedition.js';
import { creerSession, calqueHtml, barreHtml, couleurDe, COULEURS } from '../../web/src/views/_coedition-logic.js';

/** Hasard reproductible (mulberry32). */
function hasard(graine) {
  let a = graine >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const coupure = () => Object.assign(new Error('offline'), { status: 0, code: 'offline' });

/**
 * Serveur simulé : un document, des éditeurs, des événements mis dans la boîte de chaque session (livrés quand le test
 * le décide). `enLigne` : faux = toute requête échoue comme une coupure du réseau.
 */
function serveur(texte = '') {
  const s = { doc: Doc.depuisTexte('srv0001', texte), gen: 'g1', version: 1, editeurs: new Map(), boites: new Map(), enLigne: true, requetes: 0 };
  s.relayer = (site, ev) => { for (const [x, boite] of s.boites) if (x !== site && s.editeurs.has(x)) boite.push({ id: 'E1', gen: s.gen, version: s.version, ...ev, editors: [...s.editeurs.values()] }); };
  s.post = (site) => async (url, body) => {
    s.requetes++;
    await Promise.resolve();
    if (!s.enLigne) throw coupure();
    if (url.endsWith('/join')) {
      s.editeurs.set(site, { site, userId: 'u-' + site, name: site, sel: body.sel || null });
      if (!s.boites.has(site)) s.boites.set(site, []);
      return { id: 'E1', gen: s.gen, version: s.version, state: s.doc.etat(), text: s.doc.texte(), editors: [...s.editeurs.values()].filter((e) => e.site !== site) };
    }
    if (url.endsWith('/ops')) {
      if (body.gen !== s.gen) throw Object.assign(new Error('resync'), { status: 409, code: 'coedit_resync' });
      const faites = [];
      for (const op of body.ops) if (s.doc.appliquer(op, { strict: true })) faites.push(op);
      if (body.sel !== undefined) s.editeurs.get(site).sel = body.sel;
      if (faites.length || body.sel !== undefined) s.relayer(site, { site, ...(faites.length ? { ops: faites } : {}) });
      return { ok: true, applied: faites.length, version: s.version };
    }
    if (url.endsWith('/leave')) { s.editeurs.delete(site); s.version++; return { ok: true, version: s.version }; }
    throw new Error('route ' + url);
  };
  return s;
}
/** Minuteries à la main. */
function minuteries() {
  const file = new Map(); let n = 0;
  return { setTimer: (fn) => { file.set(++n, fn); return n; }, clearTimer: (i) => file.delete(i), async tourner() { for (let k = 0; k < 50 && file.size; k++) { const fns = [...file.values()]; file.clear(); for (const fn of fns) await fn(); await new Promise((r) => setImmediate(r)); } } };
}
function memoire() { const m = new Map(); return { m, get: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), set: (k, v) => m.set(k, JSON.stringify(v)), remove: (k) => m.delete(k) }; }
function session(srv, site, h, extra = {}) {
  return creerSession({ entryId: 'E1', url: '/c/E1/coedit', post: srv.post(site), site, setTimer: h.setTimer, clearTimer: h.clearTimer, delai: 0, ...extra });
}
/** Livre à une session ce qui l'attend (dans l'ordre, ou mélangé). */
function livrer(srv, s, rnd = null) {
  const boite = srv.boites.get(s.site) || [];
  const evs = boite.splice(0);
  if (rnd) for (let i = evs.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [evs[i], evs[j]] = [evs[j], evs[i]]; }
  for (const ev of evs) s.recevoir(ev);
}

test('frappes concurrentes de trois éditeurs, livraisons dans le désordre : mêmes textes partout (graines affichées)', async () => {
  for (let graine = 1; graine <= 60; graine++) {
    const rnd = hasard(graine);
    const srv = serveur('Il était une fois.');
    const h = minuteries();
    const eds = ['aaaaaa', 'bbbbbb', 'cccccc'].map((x) => session(srv, x, h));
    for (const e of eds) await e.rejoindre();
    for (let pas = 0; pas < 40; pas++) {
      const e = eds[Math.floor(rnd() * eds.length)];
      const t = e.texte();
      const r = rnd();
      if (r < 0.55 || !t.length) { const i = Math.floor(rnd() * (t.length + 1)); e.saisie(t.slice(0, i) + 'xyzé'[Math.floor(rnd() * 4)] + t.slice(i)); }
      else if (r < 0.8) { const i = Math.floor(rnd() * t.length); const n = 1 + Math.floor(rnd() * 3); e.saisie(t.slice(0, i) + t.slice(i + n)); }
      else if (r < 0.9) e.annuler();
      else e.retablir();
      if (rnd() < 0.3) await h.tourner();
      if (rnd() < 0.3) livrer(srv, eds[Math.floor(rnd() * eds.length)], rnd);
    }
    await h.tourner();
    for (const e of eds) livrer(srv, e, rnd);
    const attendu = srv.doc.texte();
    for (const e of eds) assert.equal(e.texte(), attendu, `graine ${graine} : ${e.site}`);
    for (const e of eds) assert.equal(e.enAttente, 0, `graine ${graine}`);
  }
});

test('annulation sélective : Ctrl+Z défait mon dernier geste, le texte de l’autre reste ; rétablir le remet', async () => {
  const srv = serveur('Corbin');
  const h = minuteries();
  const A = session(srv, 'julien', h), B = session(srv, 'remyyy', h);
  await A.rejoindre(); await B.rejoindre();
  A.saisie('Corbin, dresseur');
  await h.tourner(); livrer(srv, B);
  B.saisie('Le vieux Corbin, dresseur');
  await h.tourner(); livrer(srv, A);
  assert.equal(A.texte(), 'Le vieux Corbin, dresseur');
  assert.ok(A.peutAnnuler);
  assert.equal(A.annuler(), true);
  await h.tourner(); livrer(srv, B);
  assert.equal(A.texte(), 'Le vieux Corbin');
  assert.equal(B.texte(), 'Le vieux Corbin', 'chez Rémy aussi');
  assert.equal(A.retablir(), true);
  await h.tourner(); livrer(srv, B);
  assert.equal(B.texte(), 'Le vieux Corbin, dresseur');
  // frappes rapprochées : un seul pas d'annulation ; après une pause : un autre
  let t = 0;
  const C = session(srv, 'cccccc', h, { maintenant: () => t });
  await C.rejoindre();
  C.saisie(C.texte() + ' d'); t += 100; C.saisie(C.texte() + 'e'); t += 5000; C.saisie(C.texte() + ' corbeaux');
  C.annuler();
  assert.equal(C.texte(), 'Le vieux Corbin, dresseur de');
  C.annuler();
  assert.equal(C.texte(), 'Le vieux Corbin, dresseur');
  assert.equal(C.annuler(), false, 'rien de plus à moi');
});

test('hors ligne : les frappes attendent (gardées), « hors ligne » signalé, renvoyées au retour sans doublon', async () => {
  const srv = serveur('abc');
  const h = minuteries();
  const st = memoire();
  const vus = [];
  const A = session(srv, 'julien', h, { stockage: st, surChangement: (q) => vus.push(q) });
  const B = session(srv, 'remyyy', h);
  await A.rejoindre(); await B.rejoindre();
  srv.enLigne = false;
  A.saisie('abcd'); A.saisie('abcde');
  await h.tourner();
  assert.equal(A.etat, 'offline');
  assert.ok(vus.some((q) => q.etat));
  assert.equal(A.enAttente, 2);
  assert.ok(st.get('gdg.coedit.E1').pending.length === 2, 'gardé dans le stockage de l’onglet');
  srv.enLigne = true;
  B.saisie('>abc'); await h.tourner();
  // retour du réseau : rejoindre, renvoyer
  await A.reprendre(); await h.tourner();
  livrer(srv, A); livrer(srv, B);
  assert.equal(srv.doc.texte(), '>abcde');
  assert.equal(A.texte(), '>abcde'); assert.equal(B.texte(), '>abcde');
  assert.equal(A.etat, 'on'); assert.equal(A.enAttente, 0);
  assert.equal(st.get('gdg.coedit.E1'), null, 'plus rien en attente : stockage vidé');
  // renvoi d'un même lot (réponse perdue) : sans effet
  const avant = srv.doc.texte();
  await A.reprendre(); await h.tourner();
  assert.equal(srv.doc.texte(), avant);
});

test('onglet rechargé hors ligne : la session suivante reprend les frappes gardées et les envoie', async () => {
  const srv = serveur('Le port');
  const h = minuteries();
  const st = memoire();
  const A = session(srv, 'julien', h, { stockage: st });
  await A.rejoindre();
  srv.enLigne = false;
  A.saisie('Le port brumeux');
  await h.tourner();
  // l'onglet est rechargé (session perdue) ; le réseau revient
  srv.enLigne = true;
  const A2 = creerSession({ entryId: 'E1', url: '/c/E1/coedit', post: srv.post('julien'), setTimer: h.setTimer, clearTimer: h.clearTimer, delai: 0, stockage: st });
  assert.equal(A2.site, 'julien', 'même éditeur (ses opérations portent son nom)');
  await A2.rejoindre(); await h.tourner();
  assert.equal(srv.doc.texte(), 'Le port brumeux');
  assert.equal(A2.texte(), 'Le port brumeux');
});

test('document recréé pendant la coupure (autre génération, texte changé ailleurs) : refusion, rien de perdu', async () => {
  const srv = serveur('Ligne 1\nLigne 2');
  const h = minuteries();
  const A = session(srv, 'julien', h);
  await A.rejoindre();
  srv.enLigne = false;
  A.saisie('Ligne 1 (Julien)\nLigne 2');
  await h.tourner();
  // le serveur a oublié le document ; quelqu'un a changé la ligne 2 par le formulaire classique
  srv.doc = Doc.depuisTexte('srv0002', 'Ligne 1\nLigne 2 (Rémy)');
  srv.gen = 'g2';
  srv.enLigne = true;
  await A.reprendre(); await h.tourner();
  assert.equal(srv.doc.texte(), 'Ligne 1 (Julien)\nLigne 2 (Rémy)');
  assert.equal(A.texte(), srv.doc.texte());
  assert.equal(A.stats.refusions, 1);
  assert.equal(fusionner('a', 'ab', 'ca'), 'cab');
});

test('pierres tombales : le serveur n’envoie pas le texte effacé ; après une reprise, Ctrl+Z remet quand même MON effacement', async () => {
  const srv = serveur('Corbin, dresseur de corbeaux');
  const h = minuteries();
  const A = session(srv, 'julien', h), B = session(srv, 'remyyy', h);
  await A.rejoindre(); await B.rejoindre();
  A.saisie('Corbin');
  await h.tourner(); livrer(srv, B);
  assert.equal(B.texte(), 'Corbin');
  // une nouvelle venue ne reçoit pas « , dresseur de corbeaux »
  const etat = await srv.post('cccccc')('/c/E1/coedit/join', { site: 'cccccc' });
  assert.ok(!JSON.stringify(etat.state).includes('dresseur'), JSON.stringify(etat.state));
  // A perd le réseau puis rejoint (état relu du serveur, sans texte des tombes) : son annulation remet son texte
  await A.reprendre();
  assert.equal(A.annuler(), true);
  await h.tourner(); livrer(srv, B);
  assert.equal(A.texte(), 'Corbin, dresseur de corbeaux');
  assert.equal(B.texte(), 'Corbin, dresseur de corbeaux');
  // B n'a jamais effacé ce texte : son annulation n'invente rien
  assert.equal(B.annuler(), false);
});

test('curseurs des autres : positions suivies par ancres ; calque échappé, sélection et prénom à leur couleur', async () => {
  const srv = serveur('Bonjour tout le monde');
  const h = minuteries();
  const A = session(srv, 'julien', h), B = session(srv, 'remyyy', h);
  await A.rejoindre(); await B.rejoindre();
  B.selection(8, 12); // « tout »
  await h.tourner(); livrer(srv, A);
  const [b] = A.autres();
  assert.deepEqual([b.debut, b.fin], [8, 12]);
  // Julien écrit avant : le curseur de Rémy suit son mot
  A.saisie('Oh ! Bonjour tout le monde');
  assert.deepEqual(A.autres().map((x) => [x.debut, x.fin]), [[13, 17]]);
  const html = calqueHtml('a<b> tout', [{ site: 'x', name: 'Rémy <script>', couleur: 3, debut: 5, fin: 9 }]);
  assert.ok(html.includes('a&lt;b&gt; <span class="cw-sel cw-c-3">tout</span><span class="cw-car cw-c-3" data-n="Rémy &lt;script&gt;"></span>'), html);
  assert.ok(!html.includes('<script>'));
  assert.equal(couleurDe('u1'), couleurDe('u1'));
  assert.ok(couleurDe('u2') >= 0 && couleurDe('u2') < COULEURS);
});

test('quitter : ce qui attend part d’abord, puis le serveur enregistre ; hors ligne : rien perdu, quitter refusé', async () => {
  const srv = serveur('x');
  const h = minuteries();
  const st = memoire();
  const A = session(srv, 'julien', h, { stockage: st });
  await A.rejoindre();
  srv.enLigne = false;
  A.saisie('xy');
  const r1 = await A.quitter();
  assert.deepEqual(r1, { ok: false, offline: true });
  assert.ok(st.get('gdg.coedit.E1'));
  srv.enLigne = true;
  const r2 = await A.quitter();
  assert.equal(r2.ok, true);
  assert.equal(srv.doc.texte(), 'xy');
  assert.equal(A.etat, 'closed');
  assert.equal(st.get('gdg.coedit.E1'), null);
});

test('bandeau des éditeurs : état, prénoms échappés à leur couleur, seul ou à plusieurs', () => {
  const tr = (k) => `[${k}]`;
  assert.ok(barreHtml('on', [], tr).includes('[rwd.co.live]') && barreHtml('on', [], tr).includes('[rwd.co.alone]'));
  assert.ok(barreHtml('offline', [], tr).includes('cw-etat warn'));
  const h = barreHtml('on', [{ name: '<img src=x onerror=alert(1)>', couleur: 3 }, { name: 'Rémy', couleur: '7"><b' }], tr);
  assert.ok(!h.includes('<img') && h.includes('&lt;img'), h);
  assert.ok(h.includes('cw-c-3') && h.includes('cw-c-0'), 'couleur non numérique : 0');
  assert.ok(h.includes('[rwd.co.othersMany]'));
  assert.ok(barreHtml('on', [{ name: 'Rémy', couleur: 1 }], tr).includes('[rwd.co.othersOne]'));
});
