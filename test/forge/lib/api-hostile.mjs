// Forge (QA4) : données hostiles. Chaque route déclarée reçoit, au nom d'un acteur qui a le droit (sinon la requête
// serait refusée avant d'être lue), des corps, paramètres de chemin et paramètres de requête abîmés : mauvais types,
// chaînes énormes, nombres limites, clés __proto__ / constructor, Unicode (sens de droite à gauche, caractères sans
// largeur, émojis composés, demi-paires), dates impossibles, tableaux à la place d'objets, corps vide ou illisible.
// Attendu : jamais de 500 (ni de connexion coupée), jamais de pollution du prototype, aucune erreur serveur journalisée
// en silence (table error_log), et le serveur répond encore à la fin.
import { NOMS_ACTEURS, ETATS, PNG, creerCampagne } from './api-monde.mjs';
import { attenduPour, conforme, estSucces } from './api-attendus.mjs';
import { construireChemin } from './api-matrice.mjs';

const SENTINELLE = 'forgePollue';
const UNICODE = ['‮esrever‬', 'a​b‍c﻿', '👩‍👩‍👧‍👦🏳️‍🌈', 'é́́́', 'demi\uD800paire', '\u0000nul', 'ﷺ﷽'];
const DATES = ['2026-02-30', '2026-13-01', '0000-00-00', '9999-12-31T25:61:61Z', '-271821-04-20', 'demain', '2026-02-29'];
const NOMBRES = [0, -1, -0.5, 1.5, 2 ** 31, 2 ** 53, -(2 ** 53), 1e308, -1e308];
const TYPES = [null, true, false, '', '0', [], {}, [1, 2], { a: { b: { c: {} } } }, 123];

/** Valeurs hostiles d'un champ. `long` : taille des chaînes énormes (caractères de 2 octets). */
export function valeursHostiles(niveau) {
  if (niveau === 'nuit') return [...TYPES, ...NOMBRES, ...UNICODE, ...DATES, 'é'.repeat(750_000), ['é'.repeat(10_000)], { x: 'é'.repeat(100_000) }];
  return [null, true, '', [], {}, -1, 2 ** 53, 1.5, UNICODE.slice(0, 5).join(' '), '2026-02-30', 'é'.repeat(20_000)];
}

/** Paramètres de chemin hostiles (bruts : certains ne sont volontairement pas encodés). */
const PARAMS_HOSTILES = [
  { v: '__proto__' }, { v: 'constructor' }, { v: '0' }, { v: '-1' }, { v: '1e309' }, { v: 'a'.repeat(3000) },
  { v: '👩‍👩‍👧‍👦' }, { v: "x' OR '1'='1" }, { v: '..' }, { brut: '%2e%2e%2f%2e%2e' }, { brut: '%E0%A4%A' }, { brut: '%' }, { brut: 'forge%00' },
];
/** Paramètres de requête hostiles : clés répétées (tableaux), nombres et dates impossibles. */
const CLES_REQUETE = ['q', 'limit', 'before', 'after', 'offset', 'format', 'scope', 'type', 'status', 'kind', 'since', 'until', 'page', 'owner', 'tag', 'id', 'ruleset', 'stream', 'mode', 'days', 'cursor', 'lang', 'level'];
function requetesHostiles(niveau) {
  const tableaux = new URLSearchParams();
  for (const k of CLES_REQUETE) { tableaux.append(k, 'a'); tableaux.append(k, '-1'); }
  const valeurs = new URLSearchParams();
  for (const k of CLES_REQUETE) valeurs.append(k, k === 'limit' ? '99999999999999999999' : k === 'before' || k === 'since' ? '2026-02-30T99:99' : '__proto__');
  const out = [tableaux.toString(), valeurs.toString(), 'limit=-5&offset=-5&days=NaN', `q=${encodeURIComponent(UNICODE.filter((u) => !u.includes('\uD800')).join(''))}%ED%A0%80`, 'q[__proto__][x]=1&constructor[prototype][forgePollue]=1'];
  if (niveau === 'nuit') out.push(`q=${'%C3%A9'.repeat(40_000)}`, CLES_REQUETE.map((k) => `${k}=%FF%FE`).join('&'));
  return out;
}

/** Corps JSON (texte) avec des clés __proto__ / constructor à la racine et dans chaque champ objet. */
function corpsProto(valide) {
  const pollue = `{"__proto__":{"${SENTINELLE}":"oui"},"constructor":{"prototype":{"${SENTINELLE}":"oui"}}}`;
  const base = valide && typeof valide === 'object' && !Array.isArray(valide) ? valide : {};
  const champs = Object.keys(base).map((k) => `${JSON.stringify(k)}:${base[k] && typeof base[k] === 'object' ? pollue : JSON.stringify(base[k])}`);
  return `{"__proto__":{"${SENTINELLE}":"oui"},"constructor":{"prototype":{"${SENTINELLE}":"oui"}}${champs.length ? ',' + champs.join(',') : ''}}`;
}

/** Variantes hostiles d'un corps valide : liste de { nom, corps? , brut?, sans? }. */
export function corpsHostiles(valide, niveau) {
  const out = [
    { nom: 'sans corps', sans: true }, { nom: 'objet vide', corps: {} }, { nom: 'tableau vide', corps: [] },
    { nom: 'tableau à la place de l’objet', corps: [valide ?? {}] }, { nom: 'null', brut: 'null' }, { nom: 'chaîne', brut: '"forge"' },
    { nom: 'nombre', brut: '42' }, { nom: 'JSON coupé', brut: '{"a":' }, { nom: '__proto__ et constructor', brut: corpsProto(valide) },
    { nom: 'jeu de caractères inconnu', brut: '{}', type: 'application/json; charset=klingon' },
    { nom: 'compression annoncée, octets bruts', brut: 'forge', entetes: { 'content-encoding': 'gzip' } },
    { nom: 'compression inconnue', brut: '{}', entetes: { 'content-encoding': 'forge' } },
  ];
  const vals = valeursHostiles(niveau);
  if (valide && typeof valide === 'object' && !Array.isArray(valide)) {
    for (const [k, v0] of Object.entries(valide)) {
      for (const v of vals) out.push({ nom: `${k} = ${apercu(v)}`, corps: { ...valide, [k]: v } });
      // un niveau plus bas (nuit) : chaque champ d'un objet imbriqué
      if (niveau === 'nuit' && v0 && typeof v0 === 'object' && !Array.isArray(v0)) {
        for (const k2 of Object.keys(v0)) for (const v of vals.slice(0, 14)) out.push({ nom: `${k}.${k2} = ${apercu(v)}`, corps: { ...valide, [k]: { ...v0, [k2]: v } } });
      }
    }
    // champs inconnus
    out.push({ nom: 'champs inconnus', corps: { ...valide, forgeInconnu: vals[vals.length - 1], id: '__proto__', campaignId: 'forgeAutre00', ownerId: 'forgeAutre00' } });
  }
  return out;
}
const apercu = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 24 ? `${s.slice(0, 20)}… (${s.length})` : s; };

/** Acteur autorisé de la route en E1 (sa requête est lue par le service) ; défaut : le MJ. */
export function acteurAutorise(d, route) {
  const ordre = ['mj', 'joueur', 'admin', 'autre', 'mj2', 'mjinv', 'invite', 'ecran', 'anonyme', 'ancien', 'bloque'];
  const etat = ETATS.E1;
  for (const a of ordre) {
    let v;
    try { v = attenduPour(d, route, a, 'E1', etat); } catch { continue; }
    if (estSucces(v) || (d.ok !== undefined && String(v) === String(d.ok))) return a;
  }
  return 'mj';
}

/** Instantané du prototype des objets (noms propres) et de la sentinelle. */
const instantane = () => Object.getOwnPropertyNames(Object.prototype).sort().join(',');
const pollution = (avant) => {
  const p = [];
  // eslint-disable-next-line no-prototype-builtins
  if ({}[SENTINELLE] !== undefined || Object.prototype.hasOwnProperty(SENTINELLE)) p.push(`Object.prototype.${SENTINELLE}`);
  if (instantane() !== avant) p.push(`Object.prototype a changé : ${instantane()}`);
  return p;
};
const erreursJournal = (ctx) => ctx.db.prepare("SELECT COALESCE(SUM(count), 0) n FROM error_log WHERE source = 'server'").get().n;

/**
 * Lance les données hostiles sur les routes déclarées (monde dédié : les écritures hostiles peuvent le changer).
 * @param {object} m monde
 * @param {{ routes: any[], decl: Map<string, any>, niveau?: string, journal?: Function, budgetMs?: number }} o
 */
export async function hostile(m, { routes, decl, niveau = 'chantier', journal = () => {}, budgetMs = Infinity }) {
  const t0 = Date.now();
  const problemes = [];
  const chiffres = { requetes: 0, routes: 0, erreurs500: 0, pollutions: 0, journalServeur: 0, statuts: {} };
  const proto0 = instantane();
  const f0 = m.campagnes.E1 || Object.values(m.campagnes)[0];
  const ordre = (r) => (r.methode === 'GET' ? -1000 : 0) + (decl.get(r.cle)?.ordre || 0);
  const liste = routes.filter((r) => decl.has(r.cle) && !decl.get(r.cle).sauter).sort((a, b) => ordre(a) - ordre(b));
  const requetes = requetesHostiles(niveau);
  for (const route of liste) {
    if (Date.now() - t0 > budgetMs) { problemes.push({ message: `données hostiles arrêtées au budget de temps (${Math.round(budgetMs / 1000)} s) : ${liste.length - chiffres.routes} routes non essayées`, ou: route.cle }); break; }
    const d0 = decl.get(route.cle);
    const d = d0.variantes ? { ...d0, ...d0.variantes[0], variantes: undefined } : d0;
    const acteur = acteurAutorise(d, route);
    let f = f0;
    if (d.isole) f = { ...f0, ...(await creerCampagne(m, { etat: ETATS.E1, nom: 'Forge hostile', leger: !d.isolePleine })) };
    const err0 = erreursJournal(m.ctx);
    chiffres.routes++;
    const envoyerUne = async ({ nom, corps, brut, sans, form, chemin, requete, type, entetes }) => {
      let prep = {};
      if (d.avant) { try { prep = (await d.avant(m, f, acteur, { etat: ETATS.E1, nomEtat: 'E1' })) || {}; } catch (e) { prep = { echecPreparation: e.message }; } }
      let url = chemin;
      if (!url) {
        const ch = construireChemin(route.chemin, d, f, acteur, m, prep);
        if (ch.erreur) return;
        url = ch.chemin;
      }
      const q = requete ?? (prep.requete || (typeof d.requete === 'function' ? d.requete(f, acteur, m) : d.requete));
      if (q && typeof q === 'object' && Object.keys(q).length) url += `?${new URLSearchParams(q)}`;
      else if (typeof q === 'string') url += `?${q}`;
      const cookie = prep.cookie !== undefined ? prep.cookie : m.cookies[acteur] || '';
      const c = m.client(acteur, cookie);
      const o = { headers: { ...(d.entetes || {}), ...(entetes || {}) }, flux: !!d.flux, timeout: 20_000 };
      if (form) o.form = form;
      else if (brut !== undefined) { o.raw = brut; o.type = type || 'application/json'; } else if (!sans && corps !== undefined) o.body = corps;
      const r = await c.req(route.methode, url, o);
      chiffres.requetes++;
      chiffres.statuts[r.status] = (chiffres.statuts[r.status] || 0) + 1;
      const code = r.body?.error?.code || '';
      if (r.status === 500 || r.status === 0 || (r.status > 500 && !conforme(d.ok ?? '2xx', r.status, code))) {
        chiffres.erreurs500++;
        problemes.push({ message: `erreur ${r.status} (données hostiles : ${nom}) : ${route.cle} [${NOMS_ACTEURS[acteur]}] ${r.text.slice(0, 160)}`, ou: `${route.methode} ${url.slice(0, 200)}`, bloque: true, genre: '500', corps: brut ?? (corps === undefined ? null : JSON.stringify(corps).slice(0, 400)) });
      }
    };

    // 1. corps
    if (route.methode !== 'GET') {
      if (d.formulaire) {
        const fd = (champs, buf = PNG, nom = 'forge.png') => { const x = new FormData(); x.append('file', new Blob([buf], { type: 'image/png' }), nom); for (const [k, v] of Object.entries(champs)) x.append(k, String(v)); return x; };
        await envoyerUne({ nom: 'formulaire attendu, JSON reçu', corps: {} });
        await envoyerUne({ nom: 'fichier vide', form: fd({}, Buffer.alloc(0)) });
        await envoyerUne({ nom: 'octets au hasard', form: fd({}, Buffer.from('forge'.repeat(50)), 'x.png') });
        await envoyerUne({ nom: 'formulaire coupé', brut: '--forge\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\nabc', type: 'multipart/form-data; boundary=forge' });
        await envoyerUne({ nom: 'formulaire sans frontière', brut: 'abc', type: 'multipart/form-data' });
        await envoyerUne({ nom: 'deux fichiers', form: (() => { const x = fd({}); x.append('file', new Blob([PNG], { type: 'image/png' }), 'b.png'); return x; })() });
        await envoyerUne({ nom: 'fichier sous un autre nom de champ', form: (() => { const x = new FormData(); x.append('autre', new Blob([PNG], { type: 'image/png' }), 'c.png'); return x; })() });
        for (const v of valeursHostiles(niveau).filter((x) => typeof x !== 'object' || x === null)) await envoyerUne({ nom: `champs = ${apercu(v)}`, form: fd({ name: v, visibility: v, role: v, loop: v }) });
      } else if (d.brut) {
        for (const b of [Buffer.alloc(0), Buffer.from('{"__proto__":{}}'), Buffer.alloc(70_000, 0xff)]) await envoyerUne({ nom: `octets (${b.length})`, brut: b });
      } else {
        let valide = typeof d.corps === 'function' ? d.corps(f, acteur, m) : d.corps;
        if (valide === undefined) valide = {};
        for (const v of corpsHostiles(valide, niveau)) await envoyerUne(v);
      }
    }
    // 2. paramètres de chemin
    const noms = route.chemin.split('/').filter((s) => s.startsWith(':')).map((s) => s.slice(1));
    for (const p of noms) {
      for (const h of PARAMS_HOSTILES) {
        const ch = construireChemin(route.chemin, { ...d, params: { ...(d.params || {}), [p]: () => '\u0001FORGE\u0001' } }, f, acteur, m, {});
        if (ch.erreur) continue;
        const valeur = h.brut ?? encodeURIComponent(h.v);
        await envoyerUne({ nom: `paramètre ${p} = ${apercu(h.brut ?? h.v)}`, chemin: ch.chemin.replace(encodeURIComponent('\u0001FORGE\u0001'), valeur), corps: typeof d.corps === 'function' ? d.corps(f, acteur, m) : d.corps });
      }
    }
    // 3. paramètres de requête (toutes les routes : un paramètre inattendu ne doit rien casser)
    for (const q of requetes) await envoyerUne({ nom: `requête ${q.slice(0, 40)}`, requete: q, corps: typeof d.corps === 'function' ? d.corps(f, acteur, m) : d.corps });

    if (d.apresHostile) { try { await d.apresHostile(m, f); } catch { /* */ } }
    // pollution du prototype et erreurs serveur avalées, route par route
    for (const p of pollution(proto0)) { chiffres.pollutions++; problemes.push({ message: `pollution du prototype après ${route.cle} : ${p}`, ou: route.cle, bloque: true, genre: 'pollution' }); }
    const err1 = erreursJournal(m.ctx);
    if (err1 > err0) {
      chiffres.journalServeur += err1 - err0;
      const der = m.ctx.db.prepare("SELECT message, place FROM error_log WHERE source = 'server' ORDER BY last_at DESC LIMIT 1").get();
      problemes.push({ message: `erreur serveur journalisée pendant les données hostiles de ${route.cle} : ${der?.message?.slice(0, 160)}`, ou: der?.place || route.cle, bloque: true, genre: 'journal' });
    }
  }
  // le serveur répond encore
  const sante = await m.anonyme.get('/api/health');
  if (sante.status !== 200) problemes.push({ message: `le serveur ne répond plus après les données hostiles (santé ${sante.status})`, ou: 'GET /api/health', bloque: true });
  journal(`QA4 données hostiles (${niveau}) : ${chiffres.requetes} requêtes sur ${chiffres.routes} routes en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { problemes, chiffres };
}
