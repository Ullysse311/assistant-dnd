// Recherche instantanée (3.1, lot 6, UX11, chantier recherche-wiki-direct) : web/src/views/_recherche.js, sans DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chercheur, surligne, urlRecherche, paramsFiltre, FILTRES } from '../../web/src/views/_recherche.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Minuteries à la main : tick() déclenche les rappels en attente. */
function horloge() {
  let id = 0;
  const attente = new Map();
  let t = 0;
  return {
    setTimer: (fn) => { attente.set(++id, fn); return id; },
    clearTimer: (i) => attente.delete(i),
    maintenant: () => t,
    avancer(ms) { t += ms; },
    async tick() { const fns = [...attente.values()]; attente.clear(); for (const fn of fns) fn(); await new Promise((r) => setImmediate(r)); },
    get enAttente() { return attente.size; },
  };
}

/** get() dont on règle soi-même chaque réponse. */
function serveur() {
  const demandes = [];
  return {
    demandes,
    get: (url, { signal }) => new Promise((resolve, reject) => {
      const d = { url, signal, resolve, reject };
      demandes.push(d);
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'aborted' })));
    }),
  };
}

test('urlRecherche : filtres traduits en paramètres, soirée et auteur sans règles', () => {
  assert.equal(urlRecherche('/api/campaigns/c1', { q: 'dragn' }), '/api/campaigns/c1/search?q=dragn&limit=40');
  const u = new URL('http://x' + urlRecherche('/api/campaigns/c1', { q: 'phénix', filtre: 'fil', session: 's1', limit: 12 }));
  assert.equal(u.pathname, '/api/campaigns/c1/search');
  assert.equal(u.searchParams.get('q'), 'phénix');
  assert.equal(u.searchParams.get('kinds'), 'e,c');
  assert.equal(u.searchParams.get('types'), 'event,session');
  assert.equal(u.searchParams.get('session'), 's1');
  assert.equal(u.searchParams.get('srd'), '0');
  assert.equal(u.searchParams.get('limit'), '12');
  const a = new URL('http://x' + urlRecherche('/b', { q: 'x', auteur: 'me' }));
  assert.equal(a.searchParams.get('author'), 'me');
  assert.equal(a.searchParams.get('srd'), '0', 'un auteur choisi : pas de règles');
  assert.equal(new URL('http://x' + urlRecherche('/b', { q: 'x', filtre: 'regles' })).searchParams.get('kinds'), 'r');
  assert.equal(new URL('http://x' + urlRecherche('/b', { q: 'x', filtre: 'inconnu' })).searchParams.get('kinds'), null, 'filtre inconnu : tout');
  for (const f of FILTRES) assert.equal(typeof paramsFiltre(f), 'object');
});

test('surligne : texte échappé, passages du serveur en <mark>, passages faux ignorés', () => {
  assert.equal(surligne(esc, 'Le dragon <rouge>', [[3, 9]]), 'Le <mark>dragon</mark> &lt;rouge&gt;');
  assert.equal(surligne(esc, 'Évêque et évêché', [[10, 16], [0, 6]]), '<mark>Évêque</mark> et <mark>évêché</mark>');
  assert.equal(surligne(esc, 'abc', [[0, 2], [1, 3]]), '<mark>ab</mark>c', 'chevauchement : ignoré');
  assert.equal(surligne(esc, 'abc', [[2, 9], [-1, 1], [2, 2]]), 'abc', 'hors du texte ou vide : ignoré');
  assert.equal(surligne(esc, '<b>', null), '&lt;b&gt;');
});

test('chercheur : pause entre deux frappes, une seule requête pour la dernière saisie', async () => {
  const h = horloge();
  const s = serveur();
  const c = chercheur({ get: s.get, ...h });
  const vus = [];
  for (const q of ['d', 'dr', 'dra', 'drag']) c.lancer('/s?q=' + q, (e, d, u) => vus.push([e, d, u]));
  assert.equal(h.enAttente, 1, 'une seule minuterie : les frappes précédentes oubliées');
  await h.tick();
  assert.deepEqual(s.demandes.map((d) => d.url), ['/s?q=drag']);
  s.demandes[0].resolve({ n: 1 });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vus, [[null, { n: 1 }, '/s?q=drag']]);
  assert.equal(c.stats.requetes, 1);
});

test('chercheur : la requête dépassée est annulée et sa réponse jetée, la dernière seule rappelée', async () => {
  const h = horloge();
  const s = serveur();
  const c = chercheur({ get: s.get, ...h });
  const vus = [];
  const rappel = (e, d, u) => vus.push([e && e.code, d, u]);
  c.lancer('/s?q=dr', rappel);
  await h.tick();
  c.lancer('/s?q=dragon', rappel);
  await h.tick();
  assert.equal(s.demandes.length, 2);
  assert.equal(s.demandes[0].signal.aborted, true, 'la saisie dépassée : requête annulée');
  assert.equal(c.stats.annulees, 1);
  s.demandes[1].resolve({ q: 'dragon' });
  s.demandes[0].resolve({ q: 'dr' }); // réponse en retard (déjà rejetée par l'annulation) : jetée
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vus, [[null, { q: 'dragon' }, '/s?q=dragon']]);
});

test('chercheur : réponse gardée rendue sans requête (retour en arrière dans la saisie), puis redemandée après la durée', async () => {
  const h = horloge();
  const s = serveur();
  const c = chercheur({ get: s.get, ...h, duree: 1000 });
  const vus = [];
  c.lancer('/s?q=drag', (e, d) => vus.push(d));
  await h.tick();
  s.demandes[0].resolve({ v: 1 });
  await new Promise((r) => setImmediate(r));
  c.lancer('/s?q=drago', () => {});
  c.lancer('/s?q=drag', (e, d) => vus.push(d));
  assert.equal(h.enAttente, 0, 'gardée : rendue tout de suite');
  assert.deepEqual(vus, [{ v: 1 }, { v: 1 }]);
  assert.equal(c.stats.gardees, 1);
  h.avancer(1500);
  c.lancer('/s?q=drag', (e, d) => vus.push(d));
  assert.equal(h.enAttente, 1, 'trop ancienne : redemandée');
  await h.tick();
  assert.equal(s.demandes.at(-1).url, '/s?q=drag');
  c.vider();
});

test('chercheur : erreur rendue à la dernière saisie ; annuler() n\'appelle plus rien', async () => {
  const h = horloge();
  const s = serveur();
  const c = chercheur({ get: s.get, ...h });
  const vus = [];
  c.lancer('/s?q=x', (e) => vus.push(e.message));
  await h.tick();
  s.demandes[0].reject(new Error('boom'));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vus, ['boom']);
  c.lancer('/s?q=y', () => vus.push('jamais'));
  await h.tick();
  c.annuler();
  assert.equal(s.demandes[1].signal.aborted, true);
  assert.equal(c.derniere, '');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(vus, ['boom']);
});
