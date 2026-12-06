# -*- coding: utf-8 -*-
"""Lance les tests de bout en bout du client web.

Usage : python3 test/e2e/run.py [filtre] [--no-build] [--real] [--headed]
  filtre      ne lance que les tests dont le nom contient ce texte
  --no-build  n'assemble pas le client avant (node scripts/build.mjs)
  --real      lance aussi le vrai serveur (données de scripts/dev-seed.mjs dans un dossier temporaire)
              et les tests marqués real=True ; chaque fichier de scénarios repart d'une copie neuve de ces données
  --shared    avec --real : un seul serveur et les mêmes données pour toute la suite (plus rapide, mais les
              scénarios peuvent alors dépendre de l'ordre)
Captures : test/e2e/shots/. Code de sortie 1 si un test échoue.
"""
import glob, importlib.util, os, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.request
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
FLAGS = {a for a in sys.argv[1:] if a.startswith('--')}
lib.CFG['filter'] = args[0] if args else ''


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
        self.template = tempfile.mkdtemp(prefix='gdg-e2e-seed-')
        self.env = {**os.environ, 'DATA_DIR': self.template, 'LOG_LEVEL': 'warn'}
        # B-21 : toute la suite se connecte depuis 127.0.0.1 ; la limite de connexion par minute ne doit pas la ralentir
        self.env.setdefault('LOGIN_RATE_LIMIT', '1000')
        # 2.2.1 : pas de passage automatique des alertes pendant la suite (une alerte inattendue dans la cloche de julien
        # gênerait les autres scénarios) ; test_surveillance.py les déclenche à la main
        self.env.setdefault('ALERTS', '0')
        if DIST:
            self.env['WEB_DIST'] = DIST
        subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=lib.ROOT, env=self.env, check=True, capture_output=True)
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
        shutil.rmtree(self.template, ignore_errors=True)


def main():
    if '--no-build' not in FLAGS:
        benv = {**os.environ, **({'GDG_DIST': DIST} if DIST else {})}
        r = subprocess.run(['node', 'scripts/build.mjs'], cwd=lib.ROOT, capture_output=True, text=True, env=benv)
        print(r.stdout.strip().splitlines()[-1] if r.stdout.strip() else '', r.stderr.strip())
        if r.returncode:
            raise SystemExit('Assemblage en échec.')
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
    for f in sorted(glob.glob(os.path.join(HERE, 'scenarios', '*.py'))):
        spec = importlib.util.spec_from_file_location(os.path.basename(f)[:-3], f)
        mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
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
    ok = sum(1 for r in lib.RESULTS if r[1] == 'OK')
    bad = [r for r in lib.RESULTS if r[1] == 'ÉCHEC']
    print(f'\n{ok} réussi(s), {len(bad)} échec(s), {sum(1 for r in lib.RESULTS if r[1] == "IGNORÉ")} ignoré(s) en {round(time.time() - t0)} s')
    for r in bad:
        print(f'\n--- ÉCHEC : {r[0]}\n{r[3]}')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
