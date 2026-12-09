// La Forge (QA1) : relevé des routes de l'API réellement appelées par les tests unitaires.
// Chargé par le lanceur avec `NODE_OPTIONS=--import=<ce fichier>` et `FORGE_TRACES=<dossier>` pendant `npm test` :
// chaque processus de test (un par fichier sous node --test) écrit à sa sortie la liste « MÉTHODE chemin déclaré »
// des routes de /api (et de /api/v1, notées « /v1/… ») servies, avec le fichier de test qui l'a lancé. Rien n'est chargé hors de ce cas (jamais en production).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const dossier = process.env.FORGE_TRACES;
const fichierTest = process.argv.slice(1).find((a) => /\.test\.(m?js)$/.test(a));
if (dossier && fichierTest) {
  let Route = null;
  try { Route = createRequire(path.join(process.cwd(), 'package.json'))('router/lib/route.js'); } catch { /* pas d'Express ici */ }
  if (Route?.prototype?.dispatch) {
    const vues = new Set();
    const avant = Route.prototype.dispatch;
    Route.prototype.dispatch = function dispatch(req, res, done) {
      // 3.1 (lot 7, BK6) : /api/v1, monté à part, noté « /v1/… » (clé d'inventaire relative à /api)
      if ((req.baseUrl === '/api' || req.baseUrl === '/api/v1') && typeof this.path === 'string') vues.add(`${req.method === 'HEAD' ? 'GET' : req.method} ${req.baseUrl === '/api/v1' ? '/v1' : ''}${this.path}`);
      return avant.call(this, req, res, done);
    };
    process.on('exit', () => {
      if (!vues.size) return;
      try {
        fs.mkdirSync(dossier, { recursive: true });
        const rel = path.relative(process.cwd(), path.resolve(fichierTest)).split(path.sep).join('/');
        fs.writeFileSync(path.join(dossier, `routes-${process.pid}.json`), JSON.stringify({ fichier: rel, routes: [...vues].sort() }));
      } catch { /* un relevé perdu ne fait jamais échouer un test */ }
    });
  }
}
