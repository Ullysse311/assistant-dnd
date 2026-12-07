# -*- coding: utf-8 -*-
"""Mesure des relectures provoquées par le temps réel (2.13, BK1.7) sur une soirée type.

Usage : python3 test/e2e/mesure_temps_reel.py [--racine=<dépôt>] [--dist=<client assemblé>] [--json=<fichier>]
  --racine  dépôt dont on lance le serveur (défaut : celui-ci) ; --dist : son client assemblé (défaut : <racine>/web/dist)

Le Grimoire tourne sur les données de démonstration (scripts/dev-seed.mjs) dans un dossier temporaire. Quatre
navigateurs (contextes séparés d'un même Chrome) restent ouverts sur un écran de soirée : noah (MJ) sur Combat, julien
et remy sur Ce soir, sarah sur Combat. Puis une soirée type est jouée par l'API (hors des pages mesurées) : session
lancée, lignes du fil, jets publics, combat (ordre, PV, tours), dégâts sur les fiches, une fiche publiée. On compte
les requêtes GET /api que chaque page fait d'elle-même (relectures déclenchées par les événements temps réel), le flux
SSE exclu. Même scénario, mêmes données : on compare deux versions en lançant le script sur chacune.
"""
import json, os, shutil, socket, subprocess, sys, tempfile, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OPTS = dict((a[2:].split('=', 1) + [''])[:2] for a in sys.argv[1:] if a.startswith('--'))
ROOT = os.path.abspath(OPTS.get('racine') or lib.ROOT)
DIST = os.path.abspath(OPTS.get('dist') or os.path.join(ROOT, 'web', 'dist'))
PAUSE = float(OPTS.get('pause') or 1.2)


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


def start_server():
    data = tempfile.mkdtemp(prefix='gdg-mesure-rt-')
    env = {**os.environ, 'DATA_DIR': data, 'LOG_LEVEL': 'warn', 'LOGIN_RATE_LIMIT': '1000', 'ALERTS': '0', 'WEB_DIST': DIST}
    subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=ROOT, env=env, check=True, capture_output=True)
    port = free_port()
    url = f'http://127.0.0.1:{port}'
    env.update({'PORT': str(port), 'BASE_URL': url, 'TRUST_PROXY': '0'})
    proc = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(150):
        try:
            urllib.request.urlopen(url + '/api/health', timeout=1); return proc, url, data
        except Exception:  # noqa: BLE001
            time.sleep(0.15)
    proc.kill(); raise SystemExit('serveur muet : ' + proc.stdout.read().decode()[-1500:])


# requêtes de la soirée : faites par fetch avec l'en-tête X-Mesure (exclues du compte)
API = """async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1', 'X-Mesure': '1' }, body: b == null ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }"""


def main():
    proc, url, data = start_server()
    out = {'racine': ROOT, 'pages': {}, 'actions': 0}
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path=lib.CHROME, args=['--no-sandbox'])
            lib.CFG['real'] = url
            pages = {}
            for user, screen in [('noah', 'combat'), ('julien', 'session'), ('remy', 'session'), ('sarah', 'combat')]:
                ctx, p = lib.new_page(b, w=1366, h=900, real=True)
                lib.login(p, user)
                if p.evaluate("location.hash.startsWith('#/campaigns')"):
                    p.click('a.ccard >> text=Mages de Toulouse')
                p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
                cid = p.evaluate("location.hash.split('/')[2]")
                lib.go(p, f'#/c/{cid}/{screen}')
                p.wait_for_selector(f'.view-{screen}', timeout=10000)
                lib.settle(p, 800)
                pages[user] = {'page': p, 'n': 0, 'paths': {}}

                def on_req(r, rec=pages[user]):
                    if '/api/' not in r.url or r.method != 'GET' or r.url.split('?')[0].endswith('/events'):
                        return
                    if r.headers.get('x-mesure'):
                        return
                    rec['n'] += 1
                    k = r.url.split('/api/', 1)[1].split('?')[0]
                    k = '/'.join(('…' if len(s) == 12 and s.isalnum() and not s.isalpha() else s) for s in k.split('/'))
                    rec['paths'][k] = rec['paths'].get(k, 0) + 1
                p.on('request', on_req)
            gm = pages['noah']['page']
            api = lambda who, m, u, body=None: pages[who]['page'].evaluate(API, [m, u, body])  # noqa: E731
            C = f'/api/campaigns/{cid}'
            # préparation (hors compte) : soirée et combat de la démo clos
            for s in api('noah', 'GET', f'{C}/sessions/live')['body']['items']:
                api('noah', 'POST', f'{C}/sessions/{s["id"]}/end', {})
            cur = api('noah', 'GET', f'{C}/combat')['body']['current']
            if cur:
                api('noah', 'POST', f'{C}/combats/{cur["id"]}/ops', {'action': 'end', 'args': {}})
            chars = api('noah', 'GET', f'{C}/characters')['body']['items']
            mine = {w: next((c['id'] for c in api(w, 'GET', f'{C}/characters')['body']['items'] if c.get('mine') and c.get('status') == 'active'), None) for w in ('julien', 'remy', 'sarah')}
            time.sleep(PAUSE * 2)
            for rec in pages.values():
                rec['n'] = 0; rec['paths'] = {}
            actions = []

            def act(who, m, u, body=None):
                r = api(who, m, u, body)
                actions.append((who, m, u.replace(C, ''), r['status']))
                time.sleep(PAUSE)
                return r
            sess = act('noah', 'POST', f'{C}/sessions', {'title': 'Soirée mesurée'})['body']
            for w in ('julien', 'remy', 'sarah'):
                act(w, 'POST', f'{C}/sessions/{sess["id"]}/join', {})
            for i, w in enumerate(['julien', 'remy', 'sarah', 'julien', 'remy', 'noah']):
                act(w, 'POST', f'{C}/sessions/{sess["id"]}/feed', {'body': f'Ligne {i + 1} du fil', 'kind': 'note'})
            for i, w in enumerate(['julien', 'remy', 'sarah', 'julien', 'remy', 'sarah', 'noah', 'julien']):
                act(w, 'POST', f'{C}/dice', {'expr': '1d20+3', 'label': f'Jet {i + 1}', 'visibility': 'group'})
            pcs = [{'kind': 'pc', 'characterId': mine[w], 'init': 10 + k} for k, w in enumerate(('julien', 'remy', 'sarah')) if mine[w]]
            fight = act('noah', 'POST', f'{C}/combats', {'name': 'Crabes', 'combatants': pcs + [{'kind': 'npc', 'name': 'Crabe géant', 'init': 14, 'hp': 25, 'ac': 15}, {'kind': 'npc', 'name': 'Crabe tapi', 'init': 9, 'hp': 25, 'ac': 15, 'hidden': True}]})['body']
            npc = next(c for c in fight['order'] if c['name'] == 'Crabe géant')
            for k in range(4):
                act('noah', 'POST', f'{C}/combats/{fight["id"]}/ops', {'action': 'next', 'args': {}})
                act('noah', 'POST', f'{C}/combats/{fight["id"]}/ops', {'action': 'update', 'args': {'id': npc['id'], 'damage': 3}})
            for w in ('julien', 'remy', 'sarah', 'julien'):
                if mine[w]:
                    act(w, 'POST', f'{C}/characters/{mine[w]}/actions', {'action': 'damage', 'args': {'amount': 2}})
            act('noah', 'POST', f'{C}/combats/{fight["id"]}/ops', {'action': 'end', 'args': {}})
            act('remy', 'POST', f'{C}/entries', {'type': 'npc', 'title': 'Crabe-roi', 'body': 'Il parle.', 'visibility': 'group'})
            time.sleep(PAUSE * 2)
            out['actions'] = len(actions)
            out['echecs'] = [a for a in actions if a[3] >= 400]
            for w, rec in pages.items():
                out['pages'][w] = {'relectures': rec['n'], 'chemins': dict(sorted(rec['paths'].items(), key=lambda x: -x[1]))}
            out['total'] = sum(r['relectures'] for r in out['pages'].values())
            b.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(data, ignore_errors=True)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    if OPTS.get('json'):
        with open(OPTS['json'], 'w', encoding='utf-8') as fh:
            json.dump(out, fh, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
