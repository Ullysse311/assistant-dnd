// Version anglaise native du serveur : messages, exports, succès, notifications
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, party } from './helpers.js';
import { tr, KNOWN_MESSAGES } from '../../server/lib/i18n.js';
import { render } from '../../server/services/notifications.js';

let srv, P, hugo;
before(async () => {
  srv = await startServer(); P = await party(srv);
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'player' })).body;
  hugo = srv.client();
  const r = await hugo.post(`/api/invites/${inv.token}/accept`, { username: 'hugo', password: 'motdepasse-solide', displayName: 'Hugo', lang: 'en' });
  hugo.user = r.body.user;
});
after(async () => { await srv.close(); });

const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|introuvable|réservé|invité|élément|fichier)\b/i;

test('chaque message d’erreur du serveur a sa traduction anglaise', () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js') && !p.includes(`${path.sep}mcp${path.sep}`)) files.push(p); } };
  walk(fileURLToPath(new URL('../../server', import.meta.url)));
  const missing = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\b(?:bad|forbidden|notFound|conflict|unauthorized|tooLarge)\('([^']+)'/g)) if (tr(m[1], 'en') === m[1]) missing.push(`${path.basename(f)}: ${m[1]}`);
    for (const m of src.matchAll(/new AppError\(\d+, '[a-z_]+', '([^']+)'/g)) if (tr(m[1], 'en') === m[1]) missing.push(`${path.basename(f)}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
  for (const k of KNOWN_MESSAGES) assert.ok(!FRENCH.test(tr(k, 'en')), `traduction encore française : ${tr(k, 'en')}`);
  assert.equal(tr('Champ « titre » trop long (300 caractères maximum).', 'en'), 'The title is too long (at most 300 characters).');
  assert.equal(tr('Réservé au MJ.', 'fr'), 'Réservé au MJ.');
});

// 4.2 (traductions) : les messages écrits en gabarit (`… ${x} …`) aussi ; chaque ${…} reçoit tour à tour des valeurs
// d'essai (nombre, nombre décimal, mot, liste, nom, formules des messages du quota d'IA) : l'une d'elles doit être traduite
test('traductions (4.2) : chaque message d’erreur en gabarit a sa traduction anglaise', () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js') && !p.includes(`${path.sep}mcp${path.sep}`)) files.push(p); } };
  walk(fileURLToPath(new URL('../../server', import.meta.url)));
  const ESSAIS = ['12', '12,5', 'abc', 'black, timer', 'Zora', 'sheet', 'coût', 'demande au MJ', '12,5 $'];
  const traduit = (tpl, vals) => { let i = 0; const msg = tpl.replace(/\$\{[^}]*\}/g, () => vals[Math.min(i++, vals.length - 1)]); const en = tr(msg, 'en'); return en !== msg && !/[éèêàùçôîœ«»]/.test(vals.reduce((t, v) => t.replaceAll(v, ''), en)); };
  // toutes les combinaisons de valeurs d'essai (trois emplacements au plus : au-delà, le dernier essai est répété)
  const combis = (n) => (n <= 0 ? [[]] : combis(n - 1).flatMap((c) => ESSAIS.map((v) => [...c, v])));
  const missing = [];
  let seen = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const re = /\b(?:bad|forbidden|notFound|conflict|unauthorized|tooLarge)\(`([^`]*)`|new AppError\(\d+, '[a-z_]+', `([^`]*)`/g;
    for (const m of src.matchAll(re)) {
      const tpl = m[1] ?? m[2];
      seen++;
      const n = (tpl.match(/\$\{/g) || []).length;
      const ok = ESSAIS.some((v) => traduit(tpl, [v])) || combis(Math.min(n, 3)).some((c) => traduit(tpl, c));
      if (!ok) missing.push(`${path.basename(f)}: ${tpl}`);
    }
  }
  assert.ok(seen > 60, `${seen} gabarits lus`);
  assert.deepEqual(missing, []);
  assert.equal(tr('Minuteur : de 0 à 180 minutes.', 'en'), 'Timer: from 0 to 180 minutes.');
  assert.equal(tr('Déclencheur : opening, combat ou rien.', 'en'), 'Trigger: opening, combat or none.');
});

test('revue serveur (2.10) : messages des tables (MSG…), des ternaires et des valeurs par défaut traduits aussi', () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js') && !p.includes(`${path.sep}mcp${path.sep}`)) files.push(p); } };
  walk(fileURLToPath(new URL('../../server', import.meta.url)));
  const looksLikeMessage = (x) => x.length >= 8 && / /.test(x) && /^[A-ZÀ-Ý«]/.test(x) && /[.!?»]$/.test(x) && !x.includes('${');
  const missing = [];
  let seen = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    // toute chaîne d'un appel d'erreur, même dans un ternaire ou après ||
    for (const m of src.matchAll(/\b(?:bad|forbidden|notFound|conflict|unauthorized|tooLarge)\(([^;\n]*)/g)) {
      if (/\bL\(actor,/.test(m[1])) continue; // déjà écrit dans les deux langues (gifts.js)
      for (const q of m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (looksLikeMessage(q[1])) { seen++; if (tr(q[1], 'en') === q[1]) missing.push(`${path.basename(f)}: ${q[1]}`); }
    }
    // tables de messages d'erreur des services (MSG, OP_MSG, PERIOD_MSG…)
    for (const b of src.matchAll(/const ([A-Z_]*MSG[A-Z_]*) = (?:Object\.freeze\()?\{([\s\S]*?)\n\}/g)) {
      for (const q of b[2].matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (looksLikeMessage(q[1])) { seen++; if (tr(q[1], 'en') === q[1]) missing.push(`${path.basename(f)} ${b[1]}: ${q[1]}`); }
    }
  }
  assert.ok(seen > 300, `${seen} messages lus`);
  assert.deepEqual(missing, []);
});

test('erreurs en anglais pour un joueur anglophone, en français pour les autres', async () => {
  const E = `/api/campaigns/${P.cid}/entries`;
  const a = await hugo.post(E, { type: 'dragon', title: 'x' });
  assert.equal(a.status, 400);
  assert.equal(a.body.error.message, 'Invalid value for type.');
  const b = await hugo.post(E, { type: 'note', title: 'x'.repeat(400) });
  assert.equal(b.body.error.message, 'The title is too long (at most 300 characters).');
  const c = await P.julien.post(E, { type: 'dragon', title: 'x' });
  assert.equal(c.body.error.message, 'Valeur invalide pour « type ».');
  const anon = srv.client();
  assert.equal((await anon.get('/api/me', { 'accept-language': 'en-GB,en;q=0.9' })).body.error.message, 'Please sign in.');
  assert.equal((await anon.get('/api/me', { 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' })).body.error.message, 'Connexion requise.');
  const priv = (await P.julien.post(E, { type: 'note', title: 'secret' })).body;
  assert.equal((await hugo.get(`${E}/${priv.id}`)).body.error.message, 'Item not found.');
});

test('actions de personnage et dés : libellés selon la langue du joueur', async () => {
  const C = `/api/campaigns/${P.cid}/characters`;
  const ch = (await hugo.post(C, { name: 'Alyiosha', options: { name: 'Alyiosha', class: 'ranger', level: 4 } })).body;
  const r = await hugo.post(`${C}/${ch.id}/actions`, { action: 'damage', args: { amount: 3 } });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.q, 'un libellé est renvoyé');
  const d = await hugo.post(`/api/campaigns/${P.cid}/dice`, { expr: '1d20+5', label: 'Stealth' });
  assert.equal(d.status, 201);
  assert.equal((await hugo.post(`/api/campaigns/${P.cid}/dice`, { expr: 'abc' })).status, 400);
});

test('exports, succès et notifications en anglais', async () => {
  await hugo.post(`/api/campaigns/${P.cid}/entries`, { type: 'npc', title: 'Bluegon', body: 'Scaly and blue.' });
  await hugo.post(`/api/campaigns/${P.cid}/entries`, { type: 'session', title: 'Beach', visibility: 'group', data: { date: '2026-12-09', time: '19:30' } });
  const z = await fetch(`${srv.base}/api/campaigns/${P.cid}/export?format=md`, { headers: { cookie: hugo.cookie } });
  const s = Buffer.from(await z.arrayBuffer()).toString('utf8');
  assert.ok(s.includes('Grimoire/NPCs/Bluegon.md'));
  assert.ok(s.includes('Grimoire/README.md'));
  assert.ok(!s.includes('LISEZMOI'));
  const ics = await (await fetch(`${srv.base}/api/campaigns/${P.cid}/export?format=ics`, { headers: { cookie: hugo.cookie } })).text();
  assert.match(ics, /SUMMARY:Session: Beach/);
  const ach = (await hugo.get(`/api/campaigns/${P.cid}/achievements`)).body.items;
  assert.ok(ach.every((a) => !FRENCH.test(a.title) && !FRENCH.test(a.detail || '')), JSON.stringify(ach.map((a) => a.title)));
  assert.equal(ach.find((a) => a.id === 'first-dragon').title, 'First dragon');
  assert.deepEqual(render('your_turn', { name: 'Tobin', round: 2 }, 'en'), { title: 'Your turn!', body: 'Tobin — round 2' });
  assert.equal(render('your_turn', { name: 'Tobin', round: 2 }, 'fr').title, 'À toi de jouer !');
});

test('Accept-Language : valeurs q et joker', async () => {
  const { fromAcceptLanguage } = await import('../../server/lib/i18n.js');
  assert.equal(fromAcceptLanguage('*'), 'fr');
  assert.equal(fromAcceptLanguage(''), 'fr');
  assert.equal(fromAcceptLanguage('en;q=0.5, fr;q=0.9'), 'fr');
  assert.equal(fromAcceptLanguage('de-DE, en;q=0.8'), 'en');
  assert.equal(fromAcceptLanguage('fr-CA'), 'fr');
});

test('fil d’activité : une action de personnage se lit dans la langue du lecteur, avec les mêmes dés', async () => {
  const C = `/api/campaigns/${P.cid}/characters`;
  const ch = (await P.julien.post(C, { name: 'Lefty', options: { name: 'Lefty', class: 'rogue', level: 4 }, shareGroup: 'full' })).body;
  const r = await P.julien.post(`${C}/${ch.id}/actions`, { action: 'damage', args: { amount: 4 } });
  assert.equal(r.status, 200, r.text);
  const fr = (await P.remy.get(`/api/campaigns/${P.cid}/activity`)).body.items.find((a) => a.characterId === ch.id && a.verb === 'character_action');
  const en = (await hugo.get(`/api/campaigns/${P.cid}/activity`)).body.items.find((a) => a.characterId === ch.id && a.verb === 'character_action');
  assert.ok(fr.detail.q && en.detail.q);
  assert.notEqual(fr.detail.q, en.detail.q);
  assert.ok(!FRENCH.test(`${en.detail.q} ${en.detail.d || ''}`), `${en.detail.q} ${en.detail.d}`);
  assert.equal(en.detail.i18n, undefined);
  // dés de vie : même résultat dans les deux langues
  await P.julien.post(`${C}/${ch.id}/actions`, { action: 'shortRest', args: {} });
  const hd = await P.julien.post(`${C}/${ch.id}/actions`, { action: 'spendHitDice', args: { count: 1 } });
  if (hd.status === 200) {
    const a1 = (await P.remy.get(`/api/campaigns/${P.cid}/activity`)).body.items.find((a) => a.characterId === ch.id);
    const a2 = (await hugo.get(`/api/campaigns/${P.cid}/activity`)).body.items.find((a) => a.characterId === ch.id);
    const nums = (s) => (String(s).match(/\d+/g) || []).join(',');
    assert.equal(nums(a1.detail.d), nums(a2.detail.d), `${a1.detail.d} / ${a2.detail.d}`);
  }
});
