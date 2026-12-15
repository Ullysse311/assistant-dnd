# -*- coding: utf-8 -*-
"""Lance les tests de bout en bout du client web.

Usage : python3 test/e2e/run.py [filtre] [--no-build] [--real] [--headed]
  filtre      ne lance que les tests dont le nom contient ce texte
  --no-build  n'assemble pas le client avant (node scripts/build.mjs)
  --real      lance aussi le vrai serveur (données de scripts/dev-seed.mjs dans un dossier temporaire)
              et les tests marqués real=True ; chaque fichier de scénarios repart d'une copie neuve de ces données
  --shared    avec --real : un seul serveur et les mêmes données pour toute la suite (plus rapide, mais les
              scénarios peuvent alors dépendre de l'ordre)
  --jobs[=N]  répartit les fichiers de scénarios sur N navigateurs en parallèle (sans N : selon les processeurs, 4 au
              plus) ; chacun a son serveur statique et, avec --real, son vrai serveur ; les fichiers les plus longs partent
              d'abord (durées de la dernière suite, gardées dans test/e2e/shots/.durees.json) et chaque navigateur prend
              le fichier suivant encore libre quand il a fini le sien (4.3 : répartition au fil de l'eau, plus de lots
              fixés d'avance)
Captures : test/e2e/shots/. Code de sortie 1 si un test échoue.
"""
import glob, importlib.util, json, os, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.request
from functools import partial
import re
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

args = [a for a in sys.argv[1:] if not a.startswith('--')]
# --isolated : assemble dans un dossier temporaire (GDG_DIST) pour ne pas gêner d'autres développeurs
DIST = os.environ.get('GDG_DIST') or (tempfile.mkdtemp(prefix='gdg-dist-') if '--isolated' in sys.argv else '')
FLAGS = {a.split('=', 1)[0] for a in sys.argv[1:] if a.startswith('--')}
OPTS = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--') and '=' in a)
lib.CFG['filter'] = args[0] if args else ''
# T3 : un processus « ouvrier » ne lance que les fichiers reçus (--files) et écrit ses résultats (--results) ;
# 4.3 : avec --claims=<dossier>, il les prend dans l'ordre reçu, chacun seulement s'il est encore libre (un fichier vide
# créé dans ce dossier par le premier processus qui le commence)
ONLY = [f for f in OPTS.get('files', '').split(',') if f]
CLAIMS = OPTS.get('claims', '')
DURATIONS = os.path.join(lib.SHOTS, '.durees.json')


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json',
                      '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css', '.map': 'application/json'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *a):  # silencieux
        pass

    def translate_path(self, path):
        # page d'accueil : dist/index.html comme le vrai serveur (préchargements et, 3.0, manifeste des paquets : sans lui,
        # ni les feuilles du noyau et des écrans ni les thèmes ne seraient chargés)
        if path.split('?')[0] in ('/', '/index.html'):
            built = os.path.join(DIST or os.path.join(lib.ROOT, 'web', 'dist'), 'index.html')
            if os.path.exists(built):
                return built
        # /lang/fr.json : dictionnaire d'interface (comme la route du vrai serveur)
        m = re.match(r'^/lang/(fr|en)\.json$', path.split('?')[0])
        if m:
            return os.path.join(DIST or os.path.join(lib.ROOT, 'web', 'dist'), f'i18n-{m.group(1)}.json')
        # GDG_DIST : le client assemblé vit hors de web/dist (assemblages parallèles)
        if DIST and path.split('?')[0].startswith('/dist/'):
            return os.path.join(DIST, path.split('?')[0][len('/dist/'):])
        return super().translate_path(path)

    def do_GET(self):
        if self.path.startswith('/api/'):
            # le serveur statique n'a pas d'API : comme le vrai serveur sans session
            body = b'{"error":{"code":"unauthorized","message":"Connexion requise."}}'
            self.send_response(401); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
            return
        if self.path.startswith('/src/'):
            self.send_error(404); return
        super().do_GET()


def start_static():
    port = free_port()
    srv = ThreadingHTTPServer(('127.0.0.1', port), partial(Handler, directory=os.path.join(lib.ROOT, 'web')))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{port}'


class RealServer:
    """Vrai serveur des scénarios : données semées une fois (modèle), puis une copie neuve par fichier de scénarios."""

    def __init__(self):
        # --jobs : les données sont semées une fois par le processus principal (GDG_E2E_SEED), chaque ouvrier en fait ses copies
        self.shared = os.environ.get('GDG_E2E_SEED') or None
        self.template = self.shared or tempfile.mkdtemp(prefix='gdg-e2e-seed-')
        self.env = {**os.environ, 'DATA_DIR': self.template, 'LOG_LEVEL': 'warn'}
        # B-21 : toute la suite se connecte depuis 127.0.0.1 ; la limite de connexion par minute ne doit pas la ralentir
        self.env.setdefault('LOGIN_RATE_LIMIT', '1000')
        # 2.2.1 : pas de passage automatique des alertes pendant la suite (une alerte inattendue dans la cloche de julien
        # gênerait les autres scénarios) ; test_surveillance.py les déclenche à la main
        self.env.setdefault('ALERTS', '0')
        # 3.2 (BK9) : les annonces Discord partent vers un FAUX webhook local (http://127.0.0.1:…), jamais le vrai Discord
        self.env.setdefault('GRIMOIRE_TEST_DISCORD', '1')
        # 4.0 (musique) : Spotify remplacé par une doublure locale (server/lib/spotify-doublure.js), jamais le vrai Spotify ;
        # identifiant client factice pour que la fonction existe
        self.env.setdefault('GRIMOIRE_TEST_SPOTIFY', '1')
        self.env.setdefault('SPOTIFY_CLIENT_ID', 'e2e-client')
        if DIST:
            self.env['WEB_DIST'] = DIST
        if not self.shared:
            seed(self.template, self.env)
        self.port = free_port()
        self.url = f'http://127.0.0.1:{self.port}'
        # toutes les connexions des scénarios viennent de 127.0.0.1 : la limite des échecs de connexion ne doit pas
        # bloquer la suite (QA B-21) ; la limite elle-même est testée dans test/server
        self.env.update({'PORT': str(self.port), 'BASE_URL': self.url, 'TRUST_PROXY': '0'})
        self.proc = None
        self.data = None

    def start(self, data):
        self.proc = subprocess.Popen(['node', 'server/index.js'], cwd=lib.ROOT, env={**self.env, 'DATA_DIR': data},
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for _ in range(120):
            if self.proc.poll() is not None:
                break
            try:
                urllib.request.urlopen(self.url + '/api/health', timeout=1)
                return self.url
            except Exception:  # noqa: BLE001
                time.sleep(0.15)
        self.proc.kill()
        raise SystemExit('Le vrai serveur ne démarre pas : ' + self.proc.stdout.read().decode()[-2000:])

    def stop(self):
        if self.proc:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.proc.kill(); self.proc.wait()
            self.proc = None
        if self.data and self.data != self.template:
            shutil.rmtree(self.data, ignore_errors=True)

    def fresh(self):
        """Arrête le serveur, repart d'une copie neuve des données semées, relance (même adresse)."""
        self.stop()
        self.data = tempfile.mkdtemp(prefix='gdg-e2e-')
        shutil.copytree(self.template, self.data, dirs_exist_ok=True)
        return self.start(self.data)

    def close(self):
        self.stop()
        if not self.shared:
            shutil.rmtree(self.template, ignore_errors=True)


def seed(folder, env):
    """Données de démonstration semées dans folder (modèle copié pour chaque fichier de scénarios)."""
    subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=lib.ROOT, env={**env, 'DATA_DIR': folder}, check=True, capture_output=True)


def load_scenarios(names=None):
    """Importe les fichiers de scénarios (tous, ou seulement ceux nommés, sans .py) ; leurs @test remplissent lib.TESTS.
    Une liste garde son ordre (4.3 : les plus longs d'abord avec --jobs) ; un ensemble, l'ordre alphabétique."""
    files = sorted(glob.glob(os.path.join(HERE, 'scenarios', '*.py')))
    if isinstance(names, list):
        by_name = {os.path.basename(f)[:-3]: f for f in files}
        files = [by_name[n] for n in names if n in by_name]
    for f in files:
        name = os.path.basename(f)[:-3]
        if names is not None and name not in names:
            continue
        spec = importlib.util.spec_from_file_location(name, f)
        mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)


def claim_file(folder, mod):
    """Réserve le fichier de scénarios mod pour ce processus (création exclusive : le premier qui le demande l'a)."""
    try:
        os.close(os.open(os.path.join(folder, mod), os.O_CREAT | os.O_EXCL | os.O_WRONLY))
        return True
    except FileExistsError:
        return False


def jobs_count():
    v = OPTS.get('jobs')
    if v:
        return max(1, int(v))
    return max(1, min(4, (os.cpu_count() or 2) - 1))


def run_parallel():
    """--jobs : répartit les fichiers de scénarios sur plusieurs processus ouvriers (run.py --files=… --claims=…), un
    navigateur et des serveurs chacun ; les plus longs d'abord (durées de la dernière suite), chaque processus prenant le
    fichier suivant encore libre dès qu'il a fini le sien. Avant la 4.3, les fichiers étaient répartis d'avance en lots
    de même durée estimée : une estimation fausse laissait un processus finir dix minutes après les autres."""
    load_scenarios()
    flt = lib.CFG['filter']
    count = {}
    for t in lib.TESTS:
        if flt and not any(f in t['name'] for f in flt.split('||')):
            continue
        count[t['mod']] = count.get(t['mod'], 0) + 1
    if not count:
        print('Aucun scénario ne correspond.'); return 0
    try:
        with open(DURATIONS, encoding='utf-8') as fh:
            known = json.load(fh)
    except Exception:  # noqa: BLE001
        known = {}
    weight = {m: (known.get(m) if not flt and isinstance(known.get(m), (int, float)) else n * 12.0) for m, n in count.items()}
    n = min(jobs_count(), len(count))
    order = sorted(count, key=lambda k: (-weight[k], k))
    tmp = tempfile.mkdtemp(prefix='gdg-e2e-jobs-')
    claims = os.path.join(tmp, 'claims')
    os.makedirs(claims)
    env = {**os.environ, **({'GDG_DIST': DIST} if DIST else {})}
    if '--real' in FLAGS:
        env['GDG_E2E_SEED'] = os.path.join(tmp, 'seed')
        os.makedirs(env['GDG_E2E_SEED'])
        seed(env['GDG_E2E_SEED'], {**os.environ, 'LOG_LEVEL': 'warn', **({'WEB_DIST': DIST} if DIST else {})})
    keep = [a for a in sys.argv[1:] if a.startswith('--') and a.split('=', 1)[0] not in ('--jobs', '--isolated', '--files', '--results', '--claims')]
    print(f'{n} navigateurs en parallèle, {sum(count.values())} scénarios dans {len(count)} fichiers', flush=True)
    t0 = time.time()
    procs, lock = [], threading.Lock()

    def pump(k, proc):
        for line in proc.stdout:
            with lock:
                print(f'[{k + 1}] {line.rstrip()}', flush=True)

    for k in range(n):
        out = os.path.join(tmp, f'res-{k}.json')
        cmd = [sys.executable, os.path.abspath(__file__), *([flt] if flt else []), '--no-build', *keep, '--files=' + ','.join(order), '--claims=' + claims, '--results=' + out]
        proc = subprocess.Popen(cmd, cwd=lib.ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')
        th = threading.Thread(target=pump, args=(k, proc), daemon=True); th.start()
        procs.append((proc, th, out))
    results, crashed = [], []
    for k, (proc, th, out) in enumerate(procs):
        proc.wait(); th.join()
        try:
            with open(out, encoding='utf-8') as fh:
                results += json.load(fh)
        except Exception:  # noqa: BLE001
            crashed.append(k + 1)
    shutil.rmtree(tmp, ignore_errors=True)
    if not flt:
        spent = dict(known)
        for r in results:
            spent[r['mod']] = 0
        for r in results:
            spent[r['mod']] += r['s']
        try:
            with open(DURATIONS, 'w', encoding='utf-8') as fh:
                json.dump(spent, fh, indent=0, sort_keys=True)
        except OSError:
            pass
    ok = sum(1 for r in results if r['st'] == 'OK')
    bad = [r for r in results if r['st'] == 'ÉCHEC']
    print(f'\n{ok} réussi(s), {len(bad)} échec(s), {sum(1 for r in results if r["st"] == "IGNORÉ")} ignoré(s) en {round(time.time() - t0)} s ({n} navigateurs)')
    for r in bad:
        print(f'\n--- ÉCHEC : {r["name"]}\n{r["detail"]}')
    for k in crashed:
        print(f'\n--- ÉCHEC : le processus {k} s\'est arrêté sans rendre ses résultats (voir ses lignes [{k}] plus haut)')
    return 1 if bad or crashed else 0


def main():
    if '--no-build' not in FLAGS:
        benv = {**os.environ, **({'GDG_DIST': DIST} if DIST else {})}
        r = subprocess.run(['node', 'scripts/build.mjs'], cwd=lib.ROOT, capture_output=True, text=True, env=benv)
        print(r.stdout.strip().splitlines()[-1] if r.stdout.strip() else '', r.stderr.strip())
        if r.returncode:
            raise SystemExit('Assemblage en échec.')
    if '--jobs' in FLAGS and not ONLY and jobs_count() > 1:
        sys.exit(run_parallel())
    srv, lib.CFG['base'] = start_static()
    real = None
    if '--real' in FLAGS:
        real = RealServer()
        lib.CFG['real'] = real.fresh()
        if '--shared' not in FLAGS:
            # le premier fichier part déjà de données neuves : on ne relance qu'à partir du suivant
            started = {'first': True}

            def fresh():
                if started.pop('first', False):
                    return
                real.fresh()
            lib.CFG['fresh'] = fresh
        print('vrai serveur :', lib.CFG['real'], '(données partagées par toute la suite)' if '--shared' in FLAGS else '(données neuves pour chaque fichier de scénarios)')
    load_scenarios((ONLY if CLAIMS else set(ONLY)) if ONLY else None)
    if CLAIMS:
        lib.CFG['claim'] = partial(claim_file, CLAIMS)
    t0 = time.time()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=lib.CHROME, headless='--headed' not in FLAGS, args=['--no-sandbox'])
        try:
            lib.run_all(browser)
        finally:
            browser.close()
            srv.shutdown()
            if real:
                real.close()
    if OPTS.get('results'):
        mods = {t['name']: t['mod'] for t in lib.TESTS}
        with open(OPTS['results'], 'w', encoding='utf-8') as fh:
            json.dump([{'name': r[0], 'st': r[1], 's': r[2], 'detail': r[3], 'mod': mods.get(r[0], '')} for r in lib.RESULTS], fh, ensure_ascii=False)
    ok = sum(1 for r in lib.RESULTS if r[1] == 'OK')
    bad = [r for r in lib.RESULTS if r[1] == 'ÉCHEC']
    print(f'\n{ok} réussi(s), {len(bad)} échec(s), {sum(1 for r in lib.RESULTS if r[1] == "IGNORÉ")} ignoré(s) en {round(time.time() - t0)} s')
    for r in bad:
        print(f'\n--- ÉCHEC : {r[0]}\n{r[3]}')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
