// Faux Docker, faux Caddy, faux curl (et quelques outils du système) pour jouer deploy/update.sh sans Docker (2.13, SV1).
// L'état (images, conteneurs, amont de Caddy) est un fichier JSON ; chaque appel est noté. Après chaque appel, le faux
// Docker vérifie que Caddy sert une version en bonne santé : sinon il compte une « coupure » (avec sa raison). Un conteneur
// recréé, ou le relais retiré, pendant que Caddy l'envoie à lui compte aussi comme une coupure.
// Scénarios (clés de `scenario` dans l'état) : nouvelleMalade, constructionEchoue, caddyReloadEchoue, caddyConfigFigee,
// reseauCoupe, sondeFigee, caddyfileAncien, adminMuet, adminLocalhostMuet (3.0.1 : API d'administration de Caddy).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const FAUX_DOCKER = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const crypto = require('node:crypto');
const F = process.env.FAUX_ETAT;
const E = JSON.parse(fs.readFileSync(F, 'utf8'));
const args = process.argv.slice(2);
const sortie = [];
let code = 0;
const dire = (t) => sortie.push(t);
const noter = (t) => E.journal.push(t);
const nouvelId = (p) => p + crypto.randomBytes(6).toString('hex');
const info = (img) => E.infos[img] || { version: '?', retrait: false };
const sain = (c) => c && c.health === 'healthy';
const sert = () => E.caddy.running && sain(E.conteneurs[E.caddy.amont]);
function creer(svc) {
  const img = E.images['grimoire-app:latest'];
  const i = info(img);
  if (E.conteneurs[svc] && E.caddy.amont === svc && E.caddy.running) { E.coupures.push(svc + ' recréé pendant que Caddy l’envoie à lui'); }
  E.conteneurs[svc] = { id: nouvelId(svc + '-'), image: img, health: i.malade ? 'unhealthy' : 'healthy', retire: false, signaux: [] };
  noter('création ' + svc + ' ' + i.version);
}
const empreinte = () => (E.caddyfileChemin && fs.existsSync(E.caddyfileChemin) ? crypto.createHash('sha256').update(fs.readFileSync(E.caddyfileChemin)).digest('hex') : 'empreinte-caddyfile');
function caddyRecreer() {
  E.caddyRedemarrages++;
  E.caddy = { running: true, amont: 'app', fichier: empreinte() };
  noter('caddy recréé');
}
function compose(a) {
  let profil = false;
  while (a.length && a[0].startsWith('-')) {
    const o = a.shift();
    if (o === '--profile') { profil = a.shift() === 'bascule'; } else a.shift();
  }
  const cmd = a.shift();
  const opts = a.filter((x) => x.startsWith('-'));
  const AVEC_VALEUR = ['--status', '--tail', '-t', '--timeout'];
  const svcs = cmd === 'exec' ? [] : a.filter((x, i) => !x.startsWith('-') && !AVEC_VALEUR.includes(a[i - 1]));
  noter('compose ' + cmd + ' ' + a.join(' '));
  switch (cmd) {
    case 'version': dire('Docker Compose version v5.0.0'); return;
    case 'config': dire(['app', 'caddy', ...(profil && E.composeRelais ? ['relais'] : [])].join('\n')); return;
    case 'ps': {
      const s = svcs[0];
      const c = s === 'caddy' ? (E.caddy.running ? { id: 'caddy-1' } : null) : E.conteneurs[s];
      if (c && (s !== 'relais' || profil || true)) dire(c.id);
      return;
    }
    case 'build':
      if (E.scenario.constructionEchoue) { code = 1; return; }
      E.images['grimoire-app:latest'] = nouvelId('sha256:');
      E.infos[E.images['grimoire-app:latest']] = { version: E.versionNouvelle, retrait: E.retraitNouvelle, malade: !!E.scenario.nouvelleMalade };
      noter('image construite ' + E.versionNouvelle);
      return;
    case 'pull': return;
    case 'logs': return;
    case 'up': {
      const force = opts.includes('--force-recreate');
      const cibles = svcs.length ? svcs : ['app', 'caddy'];
      for (const s of cibles) {
        if (s === 'caddy') { if (force || !E.caddy.running) caddyRecreer(); continue; }
        const c = E.conteneurs[s];
        if (!c || force || c.image !== E.images['grimoire-app:latest']) creer(s);
      }
      return;
    }
    case 'rm': case 'stop': {
      for (const s of svcs) {
        if (!E.conteneurs[s]) continue;
        if (E.caddy.amont === s && E.caddy.running) E.coupures.push(s + ' arrêté pendant que Caddy l’envoie à lui');
        if (cmd === 'rm') delete E.conteneurs[s]; else E.conteneurs[s].health = 'exited';
        noter((cmd === 'rm' ? 'retrait ' : 'arrêt ') + s);
      }
      return;
    }
    case 'exec': {
      while (a[0] && a[0].startsWith('-')) { const o = a.shift(); if (o === '-e') a.shift(); }
      const s = a.shift();
      const c = a;
      if (s === 'caddy') {
        if (c[0] === 'env' && c[2] === 'caddy' && c[3] === 'reload') {
          if (E.scenario.caddyReloadEchoue) { code = 1; noter('caddy reload refusé'); return; }
          E.caddy.amont = c[1].split('=')[1];
          noter('caddy → ' + E.caddy.amont);
          return;
        }
        if (c[0] === 'caddy' && c[1] === 'reload') { E.caddy.amont = 'app'; noter('caddy → app (sans UPSTREAM_HOST)'); return; }
        if (c[0] === 'wget' && c.join(' ').includes('2019/config')) {
          // API d'administration : adminMuet = illisible ; adminLocalhostMuet = « localhost » mène à ::1, où Caddy
          // n'écoute pas (serveur avec IPv6, passage réel du 8 décembre 2026) : seule 127.0.0.1 répond
          const adresse = (/http:\/\/([^/]+):2019\//.exec(c.join(' ')) || [])[1];
          if (E.scenario.adminMuet || (E.scenario.adminLocalhostMuet && adresse !== '127.0.0.1')) { code = 1; return; }
          const amont = E.scenario.caddyConfigFigee ? 'app' : E.caddy.amont;
          dire(JSON.stringify({ apps: { http: { servers: { srv0: { routes: [{ handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: amont + ':3000' }] }] }] } } } } }));
          return;
        }
        if (c[0] === 'wget') {
          const m = /http:\/\/(\w+):3000\/api\/health/.exec(c.join(' '));
          const cible = m && E.conteneurs[m[1]];
          if (!E.scenario.reseauCoupe && sain(cible)) dire(JSON.stringify({ ok: true, version: info(cible.image).version })); else code = 1;
          return;
        }
        if (c[0] === 'grep') { code = E.scenario.caddyfileAncien ? 1 : 0; return; }
        if (c[0] === 'sha256sum') { dire(E.caddy.fichier + '  /etc/caddy/Caddyfile'); return; }
        if (c[0] === 'test') return;
        code = 1; return;
      }
      const cont = E.conteneurs[s];
      if (!cont || cont.health === 'exited') { code = 1; return; }
      if (c[0] === 'test' && c[2] === 'server/lib/relais.js') { code = info(cont.image).retrait ? 0 : 1; return; }
      if (c[0] === 'node' && c[1] === '-e') { dire(info(cont.image).version); return; }
      if (c[0] === 'node' && /admin\.mjs/.test(c[1] || '')) { dire('Bilan de santé : rien à signaler (' + s + ', ' + info(cont.image).version + ')'); return; }
      return;
    }
    default: noter('compose ' + cmd + ' non simulé'); return;
  }
}
const a = [...args];
const quoi = a.shift();
if (quoi === 'compose') compose(a);
else if (quoi === 'image' && a[0] === 'inspect') { const id = E.images[a[a.length - 1]]; if (id) dire(id); else code = 1; }
else if (quoi === 'image' && a[0] === 'tag') {
  const src = E.images[a[1]] || (Object.values(E.images).includes(a[1]) || E.infos[a[1]] ? a[1] : null);
  if (src) { E.images[a[2]] = src; noter('étiquette ' + a[2] + ' → ' + info(src).version); } else code = 1;
}
else if (quoi === 'image' && a[0] === 'prune') noter('prune');
else if (quoi === 'inspect') {
  const id = a[a.length - 1];
  const c = Object.values(E.conteneurs).find((x) => x.id === id);
  if (!c) code = 1; else if (a[1].includes('.Image')) dire(c.image); else dire(c.health);
}
else if (quoi === 'kill') {
  const sig = a[a.indexOf('-s') + 1];
  const id = a[a.length - 1];
  const [svc, c] = Object.entries(E.conteneurs).find(([, x]) => x.id === id) || [];
  if (!c) code = 1; else { c.signaux.push(sig); if (sig === 'USR2') c.retire = true; if (sig === 'HUP') c.retire = false; noter('signal ' + sig + ' → ' + svc); }
}
else { noter('docker ' + args.join(' ') + ' non simulé'); }
if (!sert()) E.sansService.push(args.slice(0, 4).join(' '));
fs.writeFileSync(F, JSON.stringify(E, null, 1));
if (sortie.length) process.stdout.write(sortie.join('\n') + '\n');
process.exit(code);
`;

// curl : seulement /api/health par Caddy (version de l'amont s'il est sain)
const FAUX_CURL = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const E = JSON.parse(fs.readFileSync(process.env.FAUX_ETAT, 'utf8'));
const a = process.argv.slice(2);
const url = a.find((x) => /^https?:/.test(x)) || '';
E.journal.push('curl ' + url + (a.includes('--resolve') ? ' (local)' : ''));
fs.writeFileSync(process.env.FAUX_ETAT, JSON.stringify(E, null, 1));
if (!/\/api\/health$/.test(url)) process.exit(22);
const amont = E.scenario.sondeFigee ? 'app' : E.caddy.amont;
const c = E.caddy.running && E.conteneurs[amont];
if (!c || c.health !== 'healthy') process.exit(7);
if (a.includes('/dev/null')) process.exit(0);
process.stdout.write(JSON.stringify({ ok: true, version: (E.infos[c.image] || {}).version }));
`;

const SCRIPTS = {
  docker: FAUX_DOCKER,
  curl: FAUX_CURL,
  'systemd-run': '#!/bin/bash\necho "systemd-run $*" >>"$FAUX_ETAT.systemd"\nexit 0\n',
  systemctl: '#!/bin/bash\n[[ $1 == cat ]] && exit 1\necho "systemctl $*" >>"$FAUX_ETAT.systemd"\nexit 0\n',
  // root pour need_root, sans l'être
  id: '#!/bin/bash\nif [[ $1 == -u ]]; then echo 0; else exec /usr/bin/id "$@"; fi\n',
  // rsync -a [--delete] [--chown=…] [--exclude=…] SRC/ DST/ : copie simple (les exclusions ne sont pas dans l'archive),
  // chaque fichier écrit à côté puis renommé, comme le vrai rsync : un script en cours d'exécution (update.sh, que bash
  // lit au fur et à mesure) garde son ancien contenu
  rsync: [
    '#!/bin/bash', 'src="" dst=""',
    'for x in "$@"; do case $x in -*) ;; *) if [[ -z $src ]]; then src=$x; else dst=$x; fi ;; esac; done',
    'src=${src%/} dst=${dst%/}',
    '(cd "$src" && find . -type d) | while read -r d; do mkdir -p "$dst/$d"; done',
    '(cd "$src" && find . -type f) | while read -r f; do cp -p "$src/$f" "$dst/$f.rsync-tmp" && mv -f "$dst/$f.rsync-tmp" "$dst/$f"; done', '',
  ].join('\n'),
};

/**
 * Écrit les faux outils dans `bin` et l'état de départ dans `etat` : une version en service dans « app », Caddy vers app.
 * @param {string} bin @param {string} etat
 * @param {{ versionAncienne?: string, retraitAncienne?: boolean, versionNouvelle?: string, retraitNouvelle?: boolean,
 *   composeRelais?: boolean, caddyfile?: string, scenario?: Record<string, boolean> }} [o]  caddyfile : chemin du Caddyfile monté
 */
export function installerFauxDocker(bin, etat, o = {}) {
  fs.mkdirSync(bin, { recursive: true });
  for (const [nom, texte] of Object.entries(SCRIPTS)) fs.writeFileSync(path.join(bin, nom), texte, { mode: 0o755 });
  const ancienne = 'sha256:ancienne000001';
  // Caddyfile monté dans le conteneur de Caddy : son empreinte est celle du fichier au moment où le conteneur est créé
  const fichier = o.caddyfile && fs.existsSync(o.caddyfile) ? crypto.createHash('sha256').update(fs.readFileSync(o.caddyfile)).digest('hex') : 'empreinte-caddyfile';
  const e = {
    images: { 'grimoire-app:latest': ancienne },
    infos: { [ancienne]: { version: o.versionAncienne ?? '2.13.0', retrait: o.retraitAncienne ?? true } },
    conteneurs: { app: { id: 'app-ancien', image: ancienne, health: 'healthy', retire: false, signaux: [] } },
    caddy: { running: true, amont: 'app', fichier },
    caddyfileChemin: o.caddyfile ?? null,
    versionNouvelle: o.versionNouvelle ?? '2.14.0', retraitNouvelle: o.retraitNouvelle ?? true,
    composeRelais: o.composeRelais ?? true, scenario: o.scenario ?? {},
    journal: [], coupures: [], sansService: [], caddyRedemarrages: 0,
  };
  fs.writeFileSync(etat, JSON.stringify(e, null, 1));
  return e;
}

/** État courant du faux Docker. @param {string} etat */
export const lireFauxDocker = (etat) => JSON.parse(fs.readFileSync(etat, 'utf8'));
/** Modifie l'état (simuler un redémarrage du serveur, un conteneur arrêté…). @param {string} etat @param {(e: any) => void} f */
export function changerFauxDocker(etat, f) { const e = lireFauxDocker(etat); f(e); fs.writeFileSync(etat, JSON.stringify(e, null, 1)); }
