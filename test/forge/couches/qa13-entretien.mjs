// Forge, couche QA13 « Entretien et sécurité » (4.3, chantier forge-express), au niveau Nuit seulement :
//   1. dependances : audit des dépendances (`npm audit`, toutes puis celles de production seules) et retards
//      (`npm outdated`), par le registre npm ;
//   2. oauth : revue du connecteur Claude (server/mcp/oauth.js) : durée et révocation des jetons, portées, adresses de
//      retour, enregistrement des clients, ce qui est vérifié par un test (et lequel) et ce qui ne l'est pas.
// Ce qu'elle trouve devient une REMARQUE au rapport (avertissement, section « Entretien et sécurité ») : la couche ne
// corrige jamais rien elle-même (pas de `npm audit fix`, pas de mise à jour) et ne fait pas échouer la nuit ; seule une
// revue impossible à mener (code du connecteur illisible) est un problème. Registre injoignable : remarque, audit sauté.
// Seule : node test/forge/couches/qa13-entretien.mjs [--parties=dependances,oauth]
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PARTIES = ['dependances', 'oauth'];
export const couche = { code: 'QA13', nom: { fr: 'Entretien et sécurité', en: 'Maintenance and security' }, niveaux: ['nuit'], ordre: 85, parties: PARTIES };

const GRAVITES = ['critical', 'high', 'moderate', 'low', 'info'];
const NOMS_GRAVITE = { critical: 'critique', high: 'haute', moderate: 'moyenne', low: 'basse', info: 'info' };

/** Lance `npm <args> --json` (lecture seule) : { code, json, texte }. Le code 1 de npm veut dire « trouvé quelque chose ». */
export function npmJson(racine, args, { delai = 120_000 } = {}) {
  return new Promise((ok) => {
    execFile('npm', [...args, '--json'], { cwd: racine, timeout: delai, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, npm_config_fund: 'false', npm_config_update_notifier: 'false' } }, (err, stdout, stderr) => {
      let json = null;
      try { json = JSON.parse(stdout || 'null'); } catch { json = null; }
      ok({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, json, texte: `${stdout || ''}\n${stderr || ''}`.trim().slice(-2000) });
    });
  });
}

/** Erreur de npm (registre injoignable, pas de fichier de verrouillage…) dans une réponse JSON, ou null. */
export function erreurNpm(r) {
  const e = r?.json?.error;
  if (e) return `${e.code || 'erreur'} : ${String(e.summary || e.detail || '').split('\n')[0].slice(0, 200)}`;
  if (!r?.json) return `réponse illisible (code ${r?.code}) : ${String(r?.texte || '').split('\n').slice(-1)[0].slice(0, 200)}`;
  return null;
}

/**
 * Rapport de `npm audit --json` (format 2) → { compte: { critical, high, … }, total, liste: [{ paquet, gravite, directe,
 * versions, avis: [{ titre, url }], correctif }] } (les plus graves d'abord).
 */
export function lireAudit(json) {
  const m = json?.metadata?.vulnerabilities || {};
  const compte = Object.fromEntries(GRAVITES.map((g) => [g, Number(m[g]) || 0]));
  const liste = Object.values(json?.vulnerabilities || {}).map((v) => {
    const avis = (v.via || []).filter((x) => x && typeof x === 'object').map((x) => ({ titre: String(x.title || x.name || ''), url: String(x.url || '') }));
    const par = (v.via || []).filter((x) => typeof x === 'string');
    const f = v.fixAvailable;
    const correctif = f === true ? 'npm audit fix' : f && typeof f === 'object' ? `${f.name} ${f.version}${f.isSemVerMajor ? ' (version majeure)' : ''}` : 'aucun pour l’instant';
    return { paquet: String(v.name), gravite: GRAVITES.includes(v.severity) ? v.severity : 'info', directe: !!v.isDirect, versions: String(v.range || ''), avis, par, correctif };
  }).sort((a, b) => GRAVITES.indexOf(a.gravite) - GRAVITES.indexOf(b.gravite) || a.paquet.localeCompare(b.paquet));
  return { compte, total: Number(m.total) || liste.length, liste };
}

const majeure = (v) => Number(String(v || '').replace(/^[^\d]*/, '').split('.')[0]);
/**
 * `npm outdated --json` → [{ paquet, actuelle, voulue, derniere, genre: 'dev'|'prod', retard: 'majeure'|'dans la plage' }] :
 * « dans la plage » = une version permise par package.json n'est pas installée (verrou en retard) ; « majeure » = la
 * dernière version change de numéro majeur (mise à jour à décider, jamais faite ici).
 * @param {any} json @param {{ dependencies?: Record<string,string>, devDependencies?: Record<string,string> }} pkg
 */
export function lireObsoletes(json, pkg = {}) {
  const dev = new Set(Object.keys(pkg.devDependencies || {}));
  return Object.entries(json && typeof json === 'object' && !json.error ? json : {}).map(([paquet, v]) => ({
    paquet, actuelle: v.current || null, voulue: v.wanted || null, derniere: v.latest || null, genre: dev.has(paquet) ? 'dev' : 'prod',
    retard: v.current && v.latest && majeure(v.latest) > majeure(v.current) ? 'majeure' : 'dans la plage',
  })).sort((a, b) => (a.retard === b.retard ? 0 : a.retard === 'majeure' ? -1 : 1) || a.paquet.localeCompare(b.paquet));
}

/** Partie 1 : audit et retards ; remarques au rapport, rien n'est mis à jour. */
export async function auditDependances({ racine, npm = npmJson, journal = () => {} }) {
  const avertissements = [], chiffres = {};
  const ou = 'package-lock.json';
  const tout = await npm(racine, ['audit']);
  const prod = await npm(racine, ['audit', '--omit=dev']);
  const details = { date: new Date().toISOString(), audit: null, auditProd: null, obsoletes: [], erreur: null };
  const err = erreurNpm(tout);
  if (err) {
    details.erreur = err;
    avertissements.push({ message: `audit des dépendances impossible (registre npm injoignable ?) : ${err}`, ou });
  } else {
    const a = lireAudit(tout.json);
    const p = erreurNpm(prod) ? null : lireAudit(prod.json);
    details.audit = a; details.auditProd = p;
    for (const g of GRAVITES) chiffres[`vulnerabilites_${g}`] = a.compte[g];
    chiffres.vulnerabilites_production = p ? p.total : -1;
    const enProd = new Set((p?.liste || []).map((x) => x.paquet));
    for (const v of a.liste) {
      avertissements.push({
        message: `dépendance vulnérable (${NOMS_GRAVITE[v.gravite]}, ${enProd.has(v.paquet) ? 'en production' : 'outils de développement seulement'}${v.directe ? ', directe' : v.par.length ? `, par ${v.par.join(', ')}` : ', indirecte'}) : ${v.paquet} ${v.versions}${v.avis.length ? ` — ${v.avis.map((x) => `${x.titre}${x.url ? ` (${x.url})` : ''}`).join(' ; ')}` : ''} ; correctif : ${v.correctif}`,
        ou,
      });
    }
    journal(`QA13 audit : ${a.total} vulnérabilité(s) (${GRAVITES.filter((g) => a.compte[g]).map((g) => `${a.compte[g]} ${NOMS_GRAVITE[g]}`).join(', ') || 'aucune'}), dont ${p ? p.total : '?'} en production`);
  }
  const o = await npm(racine, ['outdated']);
  if (o.json && !o.json.error) {
    let pkg = {};
    try { pkg = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8')); } catch { /* lu par npm de toute façon */ }
    const l = lireObsoletes(o.json, pkg);
    details.obsoletes = l;
    const maj = l.filter((x) => x.retard === 'majeure'), plage = l.filter((x) => x.retard !== 'majeure');
    chiffres.retards_majeurs = maj.length;
    chiffres.retards_dans_la_plage = plage.length;
    if (maj.length) avertissements.push({ message: `${maj.length} dépendance(s) en retard d’une version majeure (à décider, jamais mises à jour par la Forge) : ${maj.map((x) => `${x.paquet} ${x.actuelle} → ${x.derniere} (${x.genre})`).join(', ')}`, ou: 'package.json' });
    if (plage.length) avertissements.push({ message: `${plage.length} dépendance(s) derrière la version que permet package.json (verrou à rafraîchir) : ${plage.slice(0, 12).map((x) => `${x.paquet} ${x.actuelle} → ${x.voulue}`).join(', ')}${plage.length > 12 ? '…' : ''}`, ou });
    journal(`QA13 retards : ${maj.length} majeur(s), ${plage.length} dans la plage`);
  } else if (!err) avertissements.push({ message: `retards des dépendances non lus : ${erreurNpm(o)}`, ou: 'package.json' });
  return { avertissements, chiffres, details };
}

// ---------------------------------------------------------------- revue OAuth du connecteur

/** Valeurs lues dans le code du connecteur (server/mcp/oauth.js), sur une configuration d'essai. */
export async function lireFaitsOAuth(racine) {
  const m = await import(pathToFileURL(path.join(racine, 'server/mcp/oauth.js')).href);
  const ctx = { config: { baseUrl: 'https://grimoire.exemple', extraRedirectUris: [] } };
  const source = fs.readFileSync(path.join(racine, 'server/mcp/oauth.js'), 'utf8');
  const meta = m.authorizationServerMetadata(ctx);
  const retours = {};
  for (const [nom, uri] of Object.entries(ADRESSES_ESSAI)) retours[nom] = m.isAllowedRedirect(ctx, uri);
  const limite = /oauthRegisterRateLimit \?\? (\d+), (\d+) \* 60_000/.exec(source);
  return {
    acces: m.ACCESS_TTL, refresh: m.REFRESH_TTL, code: m.CODE_TTL, grace: m.REFRESH_GRACE_MS, portees: [...m.SCOPES],
    pkce: meta.code_challenge_methods_supported, grants: meta.grant_types_supported, revocation: !!meta.revocation_endpoint,
    retours, empreintes: /sha256\(access\)/.test(source) && /sha256\(refresh\)/.test(source),
    enregistrement: limite ? { n: Number(limite[1]), minutes: Number(limite[2]) } : null,
    supplementaires: String(process.env.OAUTH_EXTRA_REDIRECT_URIS || '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

/** Adresses de retour essayées contre la politique du serveur (attendu : acceptée ou refusée). */
export const ADRESSES_ESSAI = {
  claude_ai: 'https://claude.ai/api/mcp/auth_callback',
  claude_com: 'https://claude.com/api/mcp/auth_callback',
  boucle_locale: 'http://127.0.0.1:43123/callback',
  autre_hote: 'https://exemple.invalid/api/mcp/auth_callback',
  boucle_https_autre: 'https://localhost.exemple.invalid/callback',
  schema_javascript: 'javascript:alert(1)',
  fragment: 'https://claude.ai/api/mcp/auth_callback#x',
};
const RETOURS_ATTENDUS = { claude_ai: true, claude_com: true, boucle_locale: true, autre_hote: false, boucle_https_autre: false, schema_javascript: false, fragment: false };

const T = (fichier, titre) => ({ fichier, titre });
/**
 * Points de la revue : sujet, constat (d'après les faits), écarts (règles non tenues → remarques) et preuves (tests dont
 * le titre doit exister : sinon le point n'est plus vérifié, remarque). `preuves: []` : rien ne le vérifie (dit tel quel).
 */
export const POINTS_OAUTH = [
  {
    sujet: 'Jeton d’accès',
    constat: (f) => `${f.acces / 60} min, porté en en-tête seulement, lié à la ressource /mcp`,
    ecarts: (f) => (f.acces > 3600 ? [`durée du jeton d’accès ${f.acces} s (plus d’une heure)`] : []),
    preuves: [T('test/server/oauth.test.js', /^expiration : jeton d’accès, refresh et code expirés refusés/), T('test/forge/lib/mcp-oauth.mjs', /^expiration : /)],
  },
  {
    sujet: 'Refresh',
    constat: (f) => `${f.refresh / 86400} jours, nouveau à chaque usage (l’ancien sert une fois de plus pendant ${f.grace / 1000} s, puis coupe toute la connexion) ; durée glissante : une connexion utilisée au moins une fois tous les ${f.refresh / 86400} jours n’expire jamais (aucune durée maximale)`,
    ecarts: (f) => [...(f.refresh > 90 * 86400 ? [`durée du refresh ${f.refresh / 86400} jours (plus de 90)`] : []), ...(f.grace > 120_000 ? [`délai de grâce du refresh ${f.grace / 1000} s (plus de 2 min)`] : [])],
    preuves: [T('test/server/oauth.test.js', /^refresh tournant/), T('test/server/oauth.test.js', /^refresh : deux rafraîchissements simultanés/), T('test/forge/lib/mcp-oauth.mjs', /^refresh tournant/)],
  },
  {
    sujet: 'Code d’autorisation',
    constat: (f) => `${f.code / 60} min, usage unique (un second échange coupe les jetons du premier), PKCE ${f.pkce.join(', ')} obligatoire`,
    ecarts: (f) => [...(f.code > 600 ? [`code valable ${f.code} s (plus de 10 min)`] : []), ...(JSON.stringify(f.pkce) !== '["S256"]' ? [`méthodes PKCE ${f.pkce.join(', ')} (S256 seule attendue)`] : []),
      ...(f.grants.some((g) => ['implicit', 'password', 'client_credentials'].includes(g)) ? [`flux annoncés : ${f.grants.join(', ')}`] : [])],
    preuves: [T('test/server/oauth.test.js', /^code réutilisé/), T('test/server/oauth.test.js', /^erreurs après validation de redirect_uri : renvoyées au client \(PKCE obligatoire/), T('test/forge/lib/mcp-oauth.mjs', /^autorisation : PKCE S256 obligatoire/)],
  },
  {
    sujet: 'Portées',
    constat: (f) => `${f.portees.join(', ')} ; « grimoire » toujours accordée, une portée inconnue ignorée, un refresh jamais plus large ; refresh émis même sans « offline_access » (choix assumé, pour Claude)`,
    ecarts: (f) => (f.portees.some((p) => !['grimoire', 'offline_access'].includes(p)) ? [`portées nouvelles : ${f.portees.join(', ')} (revoir ce que chacune ouvre)`] : []),
    preuves: [T('test/forge/lib/mcp-oauth.mjs', /^portées : /), T('test/server/oauth.test.js', /offline_access non demandé → refresh_token quand même/)],
  },
  {
    sujet: 'Adresses de retour',
    constat: (f) => `acceptées : adresses de Claude (claude.ai, claude.com), boucle locale http sur tout port (RFC 8252)${f.supplementaires.length ? `, et OAUTH_EXTRA_REDIRECT_URIS : ${f.supplementaires.join(', ')}` : ', OAUTH_EXTRA_REDIRECT_URIS vide ici (à relire sur le serveur)'} ; refusées : autre hôte, javascript:, fragment ; adresse exacte exigée à l’autorisation (port libre pour la boucle locale)`,
    ecarts: (f) => Object.entries(RETOURS_ATTENDUS).filter(([k, v]) => f.retours[k] !== v).map(([k, v]) => `adresse de retour ${ADRESSES_ESSAI[k]} ${v ? 'refusée' : 'acceptée'} (attendu : ${v ? 'acceptée' : 'refusée'})`),
    preuves: [T('test/server/oauth.test.js', /^DCR : adresses Claude et boucles locales/), T('test/server/oauth.test.js', /^boucle locale \(Claude Code\)/), T('test/forge/lib/mcp-oauth.mjs', /^enregistrement dynamique/)],
  },
  {
    sujet: 'Enregistrement des clients',
    constat: (f) => `ouvert à tous (RFC 7591, sans jeton initial)${f.enregistrement ? `, ${f.enregistrement.n} par ${f.enregistrement.minutes} min et par adresse` : ''} ; un client jamais utilisé est effacé après un jour`,
    ecarts: () => [],
    preuves: [T('test/server/oauth.test.js', /^DCR : /), T('test/server/oauth-m5.test.js', /^M5\.2 refresh d’un client purgé/)],
    nonVerifie: 'la limite d’enregistrements par adresse',
  },
  {
    sujet: 'Révocation',
    constat: (f) => `${f.revocation ? '/revoke (RFC 7009) annoncé, ' : ''}un jeton révoqué coupe toute la connexion ; aussi depuis l’appli (Réglages → Claude), par l’administrateur (bloquer, déconnecter partout, lien de réinitialisation), au changement de mot de passe et à la suppression du compte`,
    ecarts: (f) => (f.revocation ? [] : ['point de révocation absent des métadonnées']),
    preuves: [T('test/server/oauth.test.js', /^révocation \(RFC 7009\)/), T('test/server/oauth-m5.test.js', /^M5\.3 \/revoke d’un jeton d’accès coupe toute la connexion/), T('test/server/oauth.test.js', /^API \/api\/me\/connector : .*révocation/),
      T('test/server/admin.test.js', /^déconnecter partout : site et Claude/), T('test/server/admin.test.js', /^lien de réinitialisation : .*coupe toutes les connexions/)],
    // le changement de mot de passe par le joueur coupe aussi les jetons de Claude (server/routes/auth.js) : un test qui
    // l'affirme appelle /api/me/password et regarde les jetons de Claude (oauth_tokens ou /mcp) dans le même test
    preuvesTest: [{ sujet: 'coupure des jetons de Claude au changement de mot de passe (server/routes/auth.js, POST /api/me/password)', tous: [/\/api\/me\/password/, /oauth_tokens|\/mcp\b|access_token/] }],
  },
  {
    sujet: 'Compte bloqué, supprimé ou sans double authentification',
    constat: () => 'jeton refusé pour un compte bloqué ou supprimé ; « mfa_required » tant que la double authentification exigée n’est pas active',
    ecarts: () => [],
    preuves: [T('test/server/oauth.test.js', /^compte désactivé : jeton refusé/), T('test/forge/lib/mcp-oauth.mjs', /^compte bloqué par l’administrateur/)],
    preuvesTest: [{ sujet: 'connecteur en attente de la double authentification (mfa_required)', tous: [/mfa_required/, /\/mcp\b/] }],
  },
  {
    sujet: 'Jetons au repos',
    constat: (f) => (f.empreintes ? 'seule leur empreinte SHA-256 est gardée (jetons d’accès et refresh)' : 'empreinte SHA-256 introuvable dans le code'),
    ecarts: (f) => (f.empreintes ? [] : ['jetons gardés sans empreinte ?']),
    preuves: [],
    nonVerifie: 'constaté dans le code, aucun test ne relit la base',
  },
];

const TITRE_TEST = /(?:^|\s)(?:test|V\.verif)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gm;
/** Titres des tests d'un fichier (test('…') et V.verif('…') des bancs de la Forge). */
export function titresDeTests(texte) {
  return [...String(texte).matchAll(TITRE_TEST)].map((m) => m[2].replace(/\\(.)/g, '$1'));
}

/** Tests d'un fichier, chacun avec son corps (du titre au test suivant) : [{ titre, corps }]. */
export function blocsDeTests(texte) {
  const t = String(texte);
  const debuts = [...t.matchAll(/^(?:test|V\.verif)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gm)];
  return debuts.map((m, i) => ({ titre: m[2], corps: t.slice(m.index, i + 1 < debuts.length ? debuts[i + 1].index : t.length) }));
}

/**
 * Revue : [{ sujet, constat, statut: 'vérifié'|'en partie'|'non vérifié', preuves: ['fichier « titre »'], manques: [], ecarts: [] }].
 * @param {{ racine: string, faits: any }} o
 */
export function revueOAuth({ racine, faits }) {
  const cache = new Map();
  const lire = (f) => { if (!cache.has(f)) { try { cache.set(f, fs.readFileSync(path.join(racine, f), 'utf8')); } catch { cache.set(f, null); } } return cache.get(f); };
  // les tests de l'appli seulement : ceux de la Forge (forge-*.test.js) portent ces motifs en exemples, pas en preuves
  const testsServeur = () => { try { return fs.readdirSync(path.join(racine, 'test/server')).filter((f) => f.endsWith('.test.js') && !f.startsWith('forge-')).map((f) => `test/server/${f}`); } catch { return []; } };
  return POINTS_OAUTH.map((p) => {
    const preuves = [], manques = [];
    for (const x of p.preuves) {
      const t = titresDeTests(lire(x.fichier) || '').find((n) => x.titre.test(n));
      if (t) preuves.push(`${x.fichier} « ${t.slice(0, 90)}${t.length > 90 ? '…' : ''} »`); else manques.push(`${x.fichier} : ${x.titre.source}`);
    }
    for (const x of p.preuvesTest || []) {
      let trouve = null;
      for (const f of testsServeur()) {
        const b = blocsDeTests(lire(f) || '').find((bb) => x.tous.every((re) => re.test(bb.corps)));
        if (b) { trouve = `${f} « ${b.titre.slice(0, 90)}${b.titre.length > 90 ? '…' : ''} »`; break; }
      }
      if (trouve) preuves.push(trouve); else manques.push(x.sujet);
    }
    if (p.nonVerifie) manques.push(p.nonVerifie);
    const statut = !manques.length && preuves.length ? 'vérifié' : preuves.length ? 'en partie' : 'non vérifié';
    return { sujet: p.sujet, constat: p.constat(faits), statut, preuves, manques, ecarts: p.ecarts(faits) };
  });
}

/**
 * @param {{ racine: string, niveau?: string, journal?: (t: string) => void, parties?: string[]|string, npm?: typeof npmJson, faits?: any }} o
 */
export async function lancer({ racine, journal = () => {}, parties = PARTIES, npm = npmJson, faits = null }) {
  const liste = Array.isArray(parties) ? parties : String(parties || '').split(',').map((x) => x.trim()).filter(Boolean);
  const problemes = [], avertissements = [], chiffres = {}, couvre = [];
  const details = { entretien: {} };
  if (liste.includes('dependances')) {
    const d = await auditDependances({ racine, npm, journal });
    avertissements.push(...d.avertissements);
    Object.assign(chiffres, d.chiffres);
    details.entretien.dependances = d.details;
  }
  if (liste.includes('oauth')) {
    try {
      const points = revueOAuth({ racine, faits: faits || await lireFaitsOAuth(racine) });
      details.entretien.oauth = points;
      for (const p of points) {
        for (const e of p.ecarts) avertissements.push({ message: `revue OAuth, ${p.sujet} : ${e}`, ou: 'server/mcp/oauth.js' });
        // un point attendu vérifié qui ne l'est plus (test renommé ou retiré) ou jamais vérifié par un test
        for (const m of p.manques.filter((x) => !POINTS_OAUTH.find((q) => q.sujet === p.sujet)?.nonVerifie?.includes(x))) avertissements.push({ message: `revue OAuth, ${p.sujet} : non vérifié par un test (${m})`, ou: 'test/server/oauth.test.js' });
      }
      chiffres.oauth_points = points.length;
      chiffres.oauth_verifies = points.filter((p) => p.statut === 'vérifié').length;
      chiffres.oauth_ecarts = points.reduce((s, p) => s + p.ecarts.length, 0);
      couvre.push('revue:oauth');
      journal(`QA13 revue OAuth : ${chiffres.oauth_verifies} point(s) vérifié(s) sur ${points.length}, ${chiffres.oauth_ecarts} écart(s)`);
    } catch (e) {
      problemes.push({ message: `revue OAuth impossible : ${e?.message || e}`, ou: 'server/mcp/oauth.js' });
    }
  }
  chiffres.remarques = avertissements.length;
  return { ok: !problemes.length, chiffres, problemes, avertissements, couvre, details };
}

// ---- lancement seul
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const parties = process.argv.find((a) => a.startsWith('--parties='))?.slice(10) || PARTIES.join(',');
  const r = await lancer({ racine, journal: (t) => console.log(t), parties });
  for (const x of r.problemes) console.log(`✗ ${x.message}`);
  for (const x of r.avertissements) console.log(`! ${x.message}`);
  for (const p of r.details.entretien.oauth || []) console.log(`- ${p.sujet} [${p.statut}] : ${p.constat}${p.manques.length ? ` — non vérifié : ${p.manques.join(' ; ')}` : ''}`);
  console.log(JSON.stringify(r.chiffres, null, 2));
  process.exitCode = r.ok ? 0 : 1;
}
