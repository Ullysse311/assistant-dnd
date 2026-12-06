# -*- coding: utf-8 -*-
"""Mesure du chargement au téléphone en 4G simulée (2.7, chantier T2).

Usage : python3 test/e2e/mesure.py [--racine <dossier du dépôt>] [--runs=3] [--profils=lent,rapide] [--json=<fichier>]
  --racine   dépôt à mesurer (défaut : celui-ci) ; son client doit être assemblé (npm run build)
  --runs     mesures par cas (la médiane est retenue)
  --profils  lent (préréglage « Slow 4G » de Chrome : 1,6 Mbit/s, 750 kbit/s, 562,5 ms) et/ou rapide (« Fast 4G » :
             9 Mbit/s, 1,5 Mbit/s, 170 ms) ; processeur ralenti ×4 dans les deux cas
  --json     écrit aussi les chiffres dans ce fichier

Comme en production, un mandataire HTTPS compresse à la volée ce que le serveur ne compresse pas lui-même (gzip, comme
l'« encode » de Caddy) et laisse passer ce qu'il a déjà compressé (Brotli des fichiers à empreinte, 2.7). Le Grimoire
tourne sur des données de démonstration (scripts/dev-seed.mjs) dans un dossier temporaire ; rien d'autre n'est touché.
Cas mesurés, cache vide, sans service worker : connexion (#/login), Ce soir (connecté), fiche, puis la carte ouverte
depuis Ce soir (écran chargé à la demande). Temps « vue » : l'écran est dessiné ; « complet » : plus aucun squelette.
"""
import gzip, http.client, json, os, shutil, socket, ssl, statistics, subprocess, sys, tempfile, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OPTS = dict((a[2:].split('=', 1) + [''])[:2] for a in sys.argv[1:] if a.startswith('--'))
POS = [a for a in sys.argv[1:] if not a.startswith('--')]
ROOT = os.path.abspath(OPTS.get('racine') or (POS[0] if POS else lib.ROOT))
RUNS = int(OPTS.get('runs') or 3)
PROFILS = {
    # préréglages de Chrome (DevTools) ; débits en octets par seconde, latence en millisecondes
    'lent': {'latency': 562.5, 'downloadThroughput': 1.6 * 1024 * 1024 / 8 * 0.9, 'uploadThroughput': 750 * 1024 / 8 * 0.9},
    'rapide': {'latency': 170, 'downloadThroughput': 9 * 1024 * 1024 / 8 * 0.9, 'uploadThroughput': 1.5 * 1024 * 1024 / 8 * 0.9},
}
CHOIX = [p for p in (OPTS.get('profils') or 'lent').split(',') if p in PROFILS]
COMPRESSIBLE = ('text/', 'application/javascript', 'application/json', 'application/manifest+json', 'application/xml', 'image/svg+xml')
HOP = {'connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authorization', 'proxy-authenticate'}


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


def proxy(upstream_port, certdir):
    """Mandataire HTTPS → http://127.0.0.1:<upstream_port> : gzip à la volée (niveau 5, comme Caddy) des réponses textuelles
    non compressées de plus de 1 Ko ; flux SSE relayés sans tampon."""
    class H(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *a):
            pass

        def handle_one(self):
            n = int(self.headers.get('Content-Length') or 0)
            body = self.rfile.read(n) if n else None
            hdrs = {k: v for k, v in self.headers.items() if k.lower() not in HOP and k.lower() != 'host'}
            hdrs['X-Forwarded-For'] = '127.0.0.1'; hdrs['X-Forwarded-Proto'] = 'https'; hdrs['Host'] = self.headers.get('Host', '')
            c = http.client.HTTPConnection('127.0.0.1', upstream_port, timeout=120)
            c.request(self.command, self.path, body=body, headers=hdrs)
            r = c.getresponse()
            ctype = r.getheader('Content-Type') or ''
            if 'text/event-stream' in ctype:
                self.send_response(r.status)
                for k, v in r.getheaders():
                    if k.lower() not in HOP and k.lower() != 'content-length':
                        self.send_header(k, v)
                self.send_header('Connection', 'close'); self.end_headers()
                try:
                    while True:
                        chunk = r.read1(4096)
                        if not chunk:
                            break
                        self.wfile.write(chunk); self.wfile.flush()
                except Exception:  # noqa: BLE001
                    pass
                self.close_connection = True
                return
            data = r.read()
            enc = r.getheader('Content-Encoding')
            zip_it = (not enc and 'gzip' in (self.headers.get('Accept-Encoding') or '') and len(data) >= 1024
                      and any(ctype.startswith(t) for t in COMPRESSIBLE) and self.command != 'HEAD')
            if zip_it:
                data = gzip.compress(data, compresslevel=5)
            self.send_response(r.status)
            for k, v in r.getheaders():
                if k.lower() in HOP or k.lower() == 'content-length' or (zip_it and k.lower() in ('content-encoding', 'etag')):
                    continue
                self.send_header(k, v)
            if zip_it:
                self.send_header('Content-Encoding', 'gzip'); self.send_header('Vary', 'Accept-Encoding')
            self.send_header('Content-Length', str(len(data))); self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(data)

        def do_GET(self):
            self.handle_one()
        do_POST = do_PATCH = do_PUT = do_DELETE = do_HEAD = do_GET

    port = free_port()
    srv = ThreadingHTTPServer(('127.0.0.1', port), H)
    srv.handle_error = lambda *a: None  # contexte fermé en cours de réponse : sans intérêt pour la mesure
    sc = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    sc.load_cert_chain(os.path.join(certdir, 'c.pem'), os.path.join(certdir, 'k.pem'))
    srv.socket = sc.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def sizes():
    """Tailles des fichiers du client assemblé : brut, gzip -9 et Brotli (s'il est précompressé) ; premier paquet à part."""
    dist = os.path.join(ROOT, 'web', 'dist')
    out = {}
    for f in sorted(os.listdir(dist)):
        p = os.path.join(dist, f)
        if not os.path.isfile(p) or not f.endswith(('.js', '.css', '.json')) or f == 'build.json':
            continue
        raw = open(p, 'rb').read()
        br = os.path.getsize(p + '.br') if os.path.exists(p + '.br') else None
        out[f] = {'brut': len(raw), 'gzip': len(gzip.compress(raw, 9)), 'br': br}
    chunks = os.path.join(dist, 'chunks')
    if os.path.isdir(chunks):
        tot = {'brut': 0, 'gzip': 0, 'br': 0, 'n': 0}
        for f in os.listdir(chunks):
            if not f.endswith('.js'):
                continue
            raw = open(os.path.join(chunks, f), 'rb').read()
            tot['brut'] += len(raw); tot['gzip'] += len(gzip.compress(raw, 9)); tot['n'] += 1
            b = os.path.join(chunks, f + '.br')
            tot['br'] += os.path.getsize(b) if os.path.exists(b) else 0
        out['chunks/*.js'] = tot
    return out


def main():
    if not os.path.exists(os.path.join(ROOT, 'web', 'dist', 'app.js')):
        raise SystemExit(f'Client non assemblé dans {ROOT} (npm run build).')
    tmp = tempfile.mkdtemp(prefix='gdg-mesure-')
    data = os.path.join(tmp, 'data')
    env = {**os.environ, 'DATA_DIR': data, 'LOG_LEVEL': 'warn', 'ALERTS': '0', 'LOGIN_RATE_LIMIT': '1000', 'VAPID_AUTO': '0'}
    for k in ('WEB_DIST', 'GDG_DIST', 'SECRET', 'ANTHROPIC_API_KEY'):
        env.pop(k, None)
    seed = subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=ROOT, env=env, check=True, capture_output=True, text=True)
    cid = json.loads(seed.stdout[seed.stdout.index('{'):])['campaignId']
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=127.0.0.1', '-days', '1',
                    '-keyout', os.path.join(tmp, 'k.pem'), '-out', os.path.join(tmp, 'c.pem')], check=True, capture_output=True)
    app_port = free_port()
    srv, pport = None, None
    srv_p = None
    try:
        srv, pport = proxy(app_port, tmp)
        base = f'https://127.0.0.1:{pport}'
        srv_p = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env={**env, 'PORT': str(app_port), 'BASE_URL': base, 'TRUST_PROXY': '1'},
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                urllib.request.urlopen(f'http://127.0.0.1:{app_port}/api/health', timeout=1); break
            except Exception:  # noqa: BLE001
                time.sleep(0.15)
        res = {'racine': ROOT, 'tailles': sizes(), 'profils': {}}
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=lib.CHROME, headless=True, args=['--no-sandbox', '--ignore-certificate-errors'])
            # session de julien (cookie) pour les cas « connecté »
            c0 = browser.new_context(ignore_https_errors=True)
            r = c0.request.post(f'{base}/api/auth/login', data={'username': 'julien', 'password': lib.PASSWORD}, headers={'X-Grimoire': '1'})
            assert r.ok, r.text()
            state = c0.storage_state(); c0.close()
            for prof in CHOIX:
                res['profils'][prof] = run_profile(browser, base, cid, state, PROFILS[prof])
            browser.close()
        report(res)
        if OPTS.get('json'):
            with open(OPTS['json'], 'w', encoding='utf-8') as fh:
                json.dump(res, fh, indent=1, ensure_ascii=False)
    finally:
        if srv_p:
            srv_p.terminate(); srv_p.wait(10)
        if srv:
            srv.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)


WAIT_VIEW = """(v) => { const el = document.querySelector('#view [data-view="' + v + '"]'); return !!el && !el.querySelector('.lazy-wait'); }"""
WAIT_FULL = """(v) => { const el = document.querySelector('#view [data-view="' + v + '"]'); return !!el && !el.querySelector('.lazy-wait') && !document.querySelector('#view .skel'); }"""


def one(browser, base, cid, state, net, case):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              ignore_https_errors=True, service_workers='block', storage_state=state if case != 'connexion' else None,
                              locale='fr-FR', bypass_csp=True)
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)
    cdp.send('Network.enable')
    cdp.send('Network.setCacheDisabled', {'cacheDisabled': False})
    cdp.send('Network.emulateNetworkConditions', {'offline': False, **net})
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    h = {'connexion': '#/login', 'ce-soir': f'#/c/{cid}', 'fiche': f'#/c/{cid}/fiche'}[case]
    view = {'connexion': 'login', 'ce-soir': 'dashboard', 'fiche': 'fiche'}[case]
    page.goto(f'{base}/{h}', wait_until='commit')
    page.wait_for_function(WAIT_VIEW, arg=view, timeout=120000, polling=50)
    t_view = page.evaluate('performance.now()')
    try:
        page.wait_for_function(WAIT_FULL, arg=view, timeout=60000, polling=100)
        t_full = page.evaluate('performance.now()')
    except Exception:  # noqa: BLE001
        t_full = None
    m = page.evaluate("""() => {
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const res = performance.getEntriesByType('resource'); const nav = performance.getEntriesByType('navigation')[0];
      const js = res.filter((r) => r.name.includes('/dist/') && r.name.endsWith('.js'));
      return { fcp: fcp ? fcp.startTime : null, octets: res.reduce((s, r) => s + (r.transferSize || 0), nav ? nav.transferSize : 0),
               js: js.reduce((s, r) => s + (r.transferSize || 0), 0), requetes: res.length + 1, jsFichiers: js.length };
    }""")
    out = {'vue': round(t_view), 'complet': round(t_full) if t_full else None, **{k: (round(v) if isinstance(v, float) else v) for k, v in m.items()}}
    if case == 'ce-soir':
        # écran rarement ouvert, chargé à la demande depuis la 2.7 : temps entre le clic et la carte dessinée
        t0 = page.evaluate('performance.now()')
        page.evaluate(f"location.hash = '#/c/{cid}/carte'")
        page.wait_for_function(WAIT_VIEW, arg='carte', timeout=120000, polling=50)
        out['carte'] = round(page.evaluate('performance.now()') - t0)
    ctx.close()
    return out


def run_profile(browser, base, cid, state, net):
    out = {}
    for case in ('connexion', 'ce-soir', 'fiche'):
        runs = [one(browser, base, cid, state, net, case) for _ in range(RUNS)]
        med = {}
        for k in runs[0]:
            vals = [r[k] for r in runs if isinstance(r.get(k), (int, float))]
            med[k] = round(statistics.median(vals)) if vals else None
        out[case] = {'mediane': med, 'mesures': runs}
    return out


def report(res):
    print(f"Dépôt mesuré : {res['racine']}")
    for f, s in res['tailles'].items():
        br = f", Brotli {s['br'] / 1024:.0f} Ko" if s.get('br') else ''
        n = f" ({s['n']} fichiers)" if 'n' in s else ''
        print(f"  {f}{n} : {s['brut'] / 1024:.0f} Ko brut, gzip {s['gzip'] / 1024:.0f} Ko{br}")
    for prof, cases in res['profils'].items():
        print(f'Profil {prof} (médiane de {RUNS}) :')
        for case, d in cases.items():
            m = d['mediane']
            extra = f", carte ouverte en {m['carte'] / 1000:.1f} s" if m.get('carte') else ''
            full = f"{m['complet'] / 1000:.1f} s" if m.get('complet') else '?'
            fcp = f"{m['fcp'] / 1000:.1f} s" if m.get('fcp') else '?'
            print(f"  {case:9} : FCP {fcp}, vue {m['vue'] / 1000:.1f} s, complet {full}, "
                  f"{m['octets'] / 1024:.0f} Ko transférés dont JS {m['js'] / 1024:.0f} Ko ({m['jsFichiers']} fichiers), {m['requetes']} requêtes{extra}")


if __name__ == '__main__':
    main()
