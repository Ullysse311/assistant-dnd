// Atelier (3.0, chantier atelier-design), sans navigateur : familles de thèmes (chaque thème dans un et un seul fichier
// de famille, celui que nomme core/theme.js), jetons Atelier présents, grains plafonnés (VP2 : sur une surface claire, le
// grain ne dépasse pas 6 % d'opacité ; sur une surface sombre, il ne fait qu'assombrir), polices réduites à la charte
// (VP16), erreurs utiles (UX16 : cause + remède + action, dans les deux langues) et états vides (exemple « <clé>.ex »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.document ??= { documentElement: { lang: '' } };
const { provideDicts, setLang } = await import('../../web/src/core/i18n.js');
const { THEMES, FAMILLES, familleOf } = await import('../../web/src/core/theme.js');
const { codeAide, erreurAide, CODES_AIDE } = await import('../../web/src/core/erreurs-aide.js');
const { videHtml, erreurHtml, exempleDe } = await import('../../web/src/views/_vide.js');
const { COMPOSANTS } = await import('../../web/src/views/atelier.js');
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import part from '../../web/src/i18n/parts/atelier-design.js';

const ALL = { fr: { ...fr }, en: { ...en } };
for (const f of fs.readdirSync(new URL('../../web/src/i18n/parts/', import.meta.url)).filter((x) => x.endsWith('.js') && x !== 'index.js')) {
  const p = (await import(`../../web/src/i18n/parts/${f}`)).default;
  Object.assign(ALL.fr, p.fr);
  Object.assign(ALL.en, p.en);
}
provideDicts(ALL);
const themesDir = new URL('../../web/src/themes/', import.meta.url);
const css = (f) => fs.readFileSync(new URL(f, themesDir), 'utf8');
const base = css('base.css');

// 4.0 (socle-v4) : les familles de thèmes cèdent la place aux apparences (shared/apparences.js) ; chaque ancien thème se
// traduit en (apparence, mode, accent, emblème), et chaque apparence active a son fichier de jetons et sa feuille de personnalité.
const appDir = new URL('../../web/src/styles/apparences/', import.meta.url);
const acss = (f) => fs.readFileSync(new URL(f, appDir), 'utf8');
const { apparencesActives, depuisAncienTheme, estActive } = await import('../../shared/apparences.js');

test('apparences : un fichier de jetons et une feuille de personnalité par apparence active ; chaque ancien thème traduit', () => {
  assert.deepEqual(fs.readdirSync(themesDir).filter((f) => f.endsWith('.css')), ['base.css'], 'plus de feuille par famille');
  const fichiers = fs.readdirSync(appDir);
  for (const a of apparencesActives()) {
    assert.ok(fichiers.includes(`${a.id}.css`), `${a.id}.css`);
    assert.ok(fichiers.includes(`${a.id}-perso.css`), `${a.id}-perso.css`);
  }
  for (const t of THEMES) {
    assert.ok(FAMILLES.includes(t.famille), `${t.id} : famille ${t.famille}`);
    assert.equal(familleOf(t.id), t.famille);
    const l = depuisAncienTheme(t.id);
    assert.ok(l && estActive(l.apparence), `${t.id} traduit vers une apparence active`);
    assert.equal(l.mode, t.dark ? 'nuit' : 'jour', `${t.id} : mode`);
  }
});

// premium-socle : les échelles du contrat haut de gamme sont au socle ; chaque apparence fixe ses rôles, ses ombres et sa
// serif ; les anciens noms (--esp-*, --t-xs…, --fond, --action, --elev-*, --police-*, --courbe…) passent par la couche de
// correspondance, la même pour toutes les apparences (test adapté : il cherchait les anciens noms dans chaque feuille)
test('jetons du contrat : échelles communes au socle ; chaque apparence fixe ses rôles, ses ombres, sa serif ; les anciens noms dans la correspondance', () => {
  const socle = acss('socle.css');
  for (const v of ['--s-1', '--s-10', '--r-1', '--r-5', '--t-12', '--t-m', '--t-56', '--dur-1', '--dur-3', '--ease', '--h-ctrl', '--mesure', '--sans']) assert.match(socle, new RegExp(`${v}:`), v);
  for (const v of ['--prof-0', '--prof-4', '--matiere', '--teinte', '--chroma']) assert.match(base, new RegExp(`${v}:`), `base.css : ${v}`);
  for (const a of apparencesActives()) {
    const c = acss(a.id + '.css');
    for (const v of ['--bg:', '--surface:', '--text:', '--text-2:', '--text-3:', '--accent:', '--on-accent:', '--marque:', '--danger:', '--joueur-8:', '--e-1:', '--e-3:', '--serif:', '--titre-chasse:']) assert.ok(c.includes(v), `${a.id} : ${v}`);
  }
  const corr = acss('correspondance.css');
  for (const v of ['--esp-1:', '--esp-8:', '--t-xs:', '--t-4xl:', '--fond:', '--texte:', '--texte-2:', '--texte-3:', '--action:', '--sur-action:', '--pv:', '--elev-0:', '--elev-3:', '--police-titre:', '--police-texte:', '--courbe:', '--courbe-sortie:']) assert.ok(corr.includes(v), `correspondance : ${v}`);
});

test('matière (4.0) : les grains restent au socle, aucune apparence ne pose de grain sous le texte', () => {
  const grains = [...base.matchAll(/--(grain-[a-z]+): url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(grains.length >= 6, grains.join(' '));
  for (const a of apparencesActives()) for (const f of [`${a.id}.css`, `${a.id}-perso.css`]) assert.doesNotMatch(acss(f), /var\(--grain-/, f);
});

test('polices (VP16, 4.0) : seulement celles que nomment les apparences, chacune servie', () => {
  const faces = fs.readdirSync(new URL('../../web/fonts/', import.meta.url)).filter((f) => /^fonts(-[a-z-]+)?\.css$/.test(f))
    .map((f) => fs.readFileSync(new URL('../../web/fonts/' + f, import.meta.url), 'utf8')).join('\n');
  const served = new Set([...faces.matchAll(/font-family:'([^']+)'/g)].map((m) => m[1]));
  // premium-socle : la sans de l'outil (--sans, socle.css) et la serif de chaque apparence (--serif)
  const named = new Set([/--sans: '([^']+)'/.exec(acss('socle.css'))[1], ...apparencesActives().map((a) => /--serif: '([^']+)'/.exec(acss(a.id + '.css'))[1])]);
  for (const n of named) assert.ok(served.has(n), `police nommée mais absente : ${n}`);
  for (const s of served) assert.ok(named.has(s), `police servie mais nommée par aucune apparence : ${s}`);
  assert.ok(served.size <= 6, `${served.size} polices`);
});

test('erreurs utiles (UX16) : un code par cas, cause et remède dans les deux langues, message précis du serveur gardé', () => {
  assert.equal(codeAide({ status: 0, code: 'offline', offline: true }), 'offline');
  assert.equal(codeAide({ status: 401, code: 'unauthorized' }), 'unauthorized');
  assert.equal(codeAide({ status: 403, code: 'module_off' }), 'module_off');
  assert.equal(codeAide({ status: 413, code: 'quota_storage' }), 'too_large');
  assert.equal(codeAide({ status: 409, code: 'poll_closed' }), 'conflict');
  assert.equal(codeAide({ status: 500, code: 'error' }), 'error');
  assert.equal(codeAide(new Error('boum')), 'error');
  for (const lang of ['fr', 'en']) {
    setLang(lang);
    for (const c of CODES_AIDE) for (const k of ['cause', 'remede']) assert.ok(part[lang][`err.aide.${c}.${k}`], `${lang} : err.aide.${c}.${k}`);
    const off = erreurAide({ status: 0, code: 'offline', message: ALL[lang]['api.err.offline'] });
    assert.equal(off.cause, ALL[lang]['err.aide.offline.cause']);
    assert.equal(off.action, 'retry');
    assert.equal(off.detail, '', 'le message générique ne se répète pas');
  }
  setLang('fr');
  // le message du serveur (dans la langue du joueur) dit plus que le message type : il devient la cause
  const precis = erreurAide({ status: 409, code: 'poll_closed', message: 'Ce sondage est déjà clos.' });
  assert.equal(precis.cause, 'Ce sondage est déjà clos.');
  assert.equal(precis.remede, ALL.fr['err.aide.conflict.remede']);
  assert.equal(erreurAide({ status: 401, code: 'unauthorized', message: ALL.fr['api.err.unauthorized'] }).action, 'login');
});

test('états vides et erreurs : HTML échappé, exemple tiré de « <clé>.ex », boutons selon l’action', () => {
  const h = videHtml({ texte: '<b>vide</b>', exemple: 'a & b', action: '<button>x</button>', sujet: 'wiki' });
  assert.match(h, /class="card empty c-vide" data-key="empty" data-sujet="wiki"/);
  assert.match(h, /&lt;b&gt;vide&lt;\/b&gt;/);
  assert.match(h, /c-vide-ex">a &amp; b</);
  assert.equal(exempleDe('mj.enc.empty'), ALL.fr['mj.enc.empty.ex']);
  assert.equal(exempleDe('chr.pick.none'), '');
  // chaque exemple accompagne un texte vide qui existe
  for (const k of Object.keys(part.fr).filter((x) => x.endsWith('.ex'))) assert.ok(ALL.fr[k.slice(0, -3)], `${k} sans texte vide`);
  const off = erreurHtml({ status: 0, code: 'offline' }, { retry: { a: 'wk-retry', k: '/api/x"y' }, cls: 'wk-error' });
  assert.match(off, /class="card c-erreur wk-error" role="alert" data-key="err" data-code="offline"/);
  assert.match(off, /data-a="wk-retry" data-k="\/api\/x&quot;y"/);
  const login = erreurHtml({ status: 401, code: 'unauthorized' }, { forme: 'bandeau', retry: { a: 'mj-retry' } });
  assert.match(login, /class="banner bad c-erreur"/);
  assert.match(login, /href="#\/login"/);
  assert.doesNotMatch(login, /mj-retry/, 'se reconnecter, pas réessayer');
});

test('page Atelier : chaque composant a son nom et sa description dans les deux langues', () => {
  for (const lang of ['fr', 'en']) for (const c of COMPOSANTS) for (const k of [`atelier.comp.${c}`, `atelier.comp.${c}.desc`]) assert.ok(part[lang][k], `${lang} : ${k}`);
});
