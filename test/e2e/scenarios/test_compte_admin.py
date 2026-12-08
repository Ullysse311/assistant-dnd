# -*- coding: utf-8 -*-
"""2.8 (lot 7, A9 + A10 + A12) compte et administration, contre le VRAI serveur (run.py --real).
1. Léa (joueuse invitée pour l'occasion, français, téléphone 390) lit « Tes données » (une ligne par catégorie, export
   de sa campagne), se trompe de mot de passe puis d'identifiant, et supprime son compte : déconnectée, connexion
   refusée ; ses notes communes, son commentaire et sa ligne du fil restent signés « Ancien membre » (« Former member »
   chez Noah), sa note privée a disparu, le journal d'administration le dit. Noah (MJ, anglais, 390), seul MJ de sa
   campagne, voit pourquoi il ne peut pas supprimer son compte, sans mot français. Julien (PC 1366) voit la page.
2. Julien (administrateur, téléphone 390) supprime le compte de Tom depuis sa fiche (son mot de passe, l'identifiant
   recopié), le compte disparaît, le journal le dit ; la suppression de Noah est refusée (seul MJ), pas de bouton sur
   son propre compte.
3. Serveur à part, clé du serveur et faux service Anthropic local (aucune requête réseau) : Noah et Julien interrogent
   l'IA, Noah (anglais, 390) voit sa consommation et celle de la campagne par membre, règle puis retire un plafond
   mensuel (requête refusée au-delà) ; Julien (PC) règle le prix estimé d'un modèle (journal) et un plafond de coût
   pour la campagne (requête refusée au-delà), puis lit le tableau de bord (390, 1366, anglais sans mot français).
Pas de débordement à 390 px ni à 1366 px, contraste AA, captures regardées."""
import atexit
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from lib import CFG, ROOT, PASSWORD, test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

# mots français, et la typographie française (espace avant « : » ou « ; ») restée dans un texte anglais
FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|pour|avec|données|compte|supprimer|requêtes|coût|mois|Réglages)\b|\s[:;](\s|$)')
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    keep = ('fonts.g', 'Content Security Policy', 'status of 401', 'status of 403', 'status of 404', 'status of 409', 'status of 429')
    p.errors[:] = [e for e in p.errors if not any(k in e for k in keep)]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def no_french(p, sel, allow=()):
    txt = p.evaluate("(s) => Array.from(document.querySelectorAll(s)).map((r) => r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder],[data-tip]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder'), e.getAttribute('data-tip')].filter(Boolean).join(' ')).join(' ')).join(' ')", sel)
    assert txt.strip(), f'{sel} : rien à lire'
    for a in allow:
        txt = txt.replace(a, '')
    left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
    assert not left, left


def ok(p):
    p.wait_for_selector(f'{TOP} [data-ok]', timeout=6000); settle(p, 200)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 700)


def section(p, name, cid=None):
    go(p, '#/campaigns'); settle(p, 200)
    go(p, f'#/c/{cid}/settings/{name}' if cid else f'#/settings/{name}')
    p.wait_for_selector(f'#ou-s-{name}', timeout=8000)
    settle(p, 600)


def view(p, sel, name):
    """Capture de l'élément mis en haut de l'écran."""
    p.locator(sel).first.evaluate('(e) => e.scrollIntoView({ block: "start" })'); settle(p, 250)
    shot(p, name)


def targets(p, sel):
    """Boutons et liens visibles de moins de 44 px de haut dans sel."""
    return p.evaluate('''(s) => Array.from(document.querySelectorAll(s + ' button, ' + s + ' a.btn, ' + s + ' summary')).filter((e) => e.offsetParent !== null)
      .map((e) => [e.getBoundingClientRect().height, e.outerHTML.slice(0, 80)]).filter(([h]) => h < 43.5)''', sel)


def cid_of(p):
    for c in api(p, 'GET', '/api/campaigns')['body']['items']:
        if c['name'] == 'Mages de Toulouse':
            return c['id']
    raise AssertionError('campagne de démonstration absente')


def uid_of(p, username):
    items = api(p, 'GET', f'/api/admin/users?q={username}')['body']['items']
    return next((u['id'] for u in items if u['username'] == username), None)


def audit_text(p):
    """Lignes du journal d'administration telles que l'écran les écrit (Réglages → Administration)."""
    section(p, 'admin')
    p.wait_for_selector('#ou-s-admin .adm-audit li', timeout=8000)
    return p.inner_text('#ou-s-admin .adm-audit')


# ------------------------------------------------------------ 1. Tes données, suppression de son compte
@test('compte : Tes données (390, 1366, anglais), suppression de son compte, « Ancien membre », MJ seul retenu', real=True)
def t_tes_donnees(b):
    cj, pj = new_page(b, w=1366, h=900, real=True, lang='fr')
    login(pj, 'julien')
    cid = cid_of(pj)
    inv = api(pj, 'POST', f'/api/campaigns/{cid}/invites', {'role': 'player'})['body']
    cl, pl = new_page(b, w=390, h=844, real=True, lang='fr', hash='#/invite/' + inv['token'])
    try:
        pl.wait_for_selector('form[data-form="register"]')
        pl.fill('#f-displayName', 'Léa'); pl.fill('#f-username', 'lea'); pl.fill('#f-password', 'mot de passe de lea')
        pl.click('form[data-form="register"] button[type="submit"]')
        pl.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000); settle(pl, 500)
        # ce que Léa laisse dans la campagne : une note commune commentée, une note privée, une ligne du fil de la soirée
        base = f'/api/campaigns/{cid}'
        shared = api(pl, 'POST', f'{base}/entries', {'type': 'note', 'title': 'Carnet commun de Léa', 'body': 'Le pont est piégé.', 'visibility': 'group'})
        assert shared['status'] == 201, shared
        sid = shared['body']['id']
        priv = api(pl, 'POST', f'{base}/entries', {'type': 'note', 'title': 'Secret de Léa', 'body': 'Je trahirai la guilde.', 'visibility': 'private'})
        assert priv['status'] == 201, priv
        assert api(pl, 'POST', f'{base}/entries/{sid}/comments', {'body': 'Vu de mes yeux.'})['status'] == 201
        live = api(pl, 'GET', f'{base}/sessions/live')['body']['items']
        assert live, 'soirée de démonstration en cours absente'
        assert api(pl, 'POST', f"{base}/sessions/{live[0]['id']}/feed", {'body': 'Léa allume un feu de camp.', 'kind': 'note'})['status'] == 201

        # Tes données au téléphone
        section(pl, 'confidentialite')
        pl.wait_for_selector('[data-key="c-data"] .cpt-cat', timeout=8000); settle(pl, 300)
        assert pl.locator('[data-key="c-data"] li.cpt-cat').count() == 13
        data = pl.inner_text('[data-key="c-data"]')
        for frag in ['Tes données', '@lea', '1 privée, 2 partagées', '1 commentaire', 'Effacé', 'Gardé', 'Mages de Toulouse', '60 jours']:
            assert frag in data, (frag, data)
        assert pl.locator('[data-key="c-data"] .cpt-exports a[download]').count() == 2
        href = pl.get_attribute('[data-key="c-data"] .cpt-exports a[download]', 'href')
        assert 'scope=mine' in href and cid in href, href
        no_overflow(pl, 'Tes données 390')
        bad = low_contrast(pl, '[data-key="c-data"], [data-key="c-delete"]')
        assert not bad, bad
        small = targets(pl, '[data-key="c-data"]') + targets(pl, '[data-key="c-delete"]')
        assert not small, small
        view(pl, '[data-key="c-data"]', 'compte_donnees_390_fr')
        pl.locator('[data-key="cat-ai"]').evaluate('(e) => e.scrollIntoView({ block: "start" })'); settle(pl, 200)
        shot(pl, 'compte_donnees_suite_390_fr')

        # suppression : mot de passe faux (refusé, champ vidé), identifiant mal recopié (refusé sans appel), puis le bon
        pl.click('[data-a="cpt-del-open"]'); settle(pl, 300)
        pl.wait_for_selector('form[data-form="cpt-delete"]', timeout=5000)
        assert 'Recopie ton identifiant : lea' in pl.inner_text('form[data-form="cpt-delete"]')
        pl.fill('#f-cptDelPw', 'pas-le-bon'); pl.fill('#f-cptDelConfirm', 'lea')
        pl.click('form[data-form="cpt-delete"] button[type="submit"]')
        ok(pl)
        pl.wait_for_function("document.querySelector('[data-key=\"cpt-del-err\"]')?.textContent.includes('Mot de passe incorrect')", timeout=5000)
        assert pl.input_value('#f-cptDelPw') == ''
        no_overflow(pl, 'suppression 390')
        view(pl, '[data-key="c-delete"]', 'compte_suppression_390_fr')
        pl.fill('#f-cptDelPw', 'mot de passe de lea'); pl.fill('#f-cptDelConfirm', 'Léa')
        pl.click('form[data-form="cpt-delete"] button[type="submit"]'); settle(pl, 300)
        assert 'Recopie' in pl.inner_text('[data-key="cpt-del-err"]'), pl.inner_text('[data-key="cpt-del-err"]')
        assert pl.locator(TOP).count() == 0, 'aucune question tant que l’identifiant ne correspond pas'
        pl.fill('#f-cptDelPw', 'mot de passe de lea'); pl.fill('#f-cptDelConfirm', ' LEA ')
        pl.click('form[data-form="cpt-delete"] button[type="submit"]')
        p_text = pl.locator(TOP).last.inner_text(timeout=5000)
        assert 'sans retour' in p_text, p_text
        ok(pl)
        pl.wait_for_selector('form[data-form="login"]', timeout=10000)
        clean(pl); assert_clean(pl, 'Léa')
        # connexion refusée ensuite
        pl.fill('#f-username', 'lea'); pl.fill('#f-password', 'mot de passe de lea')
        pl.click('form[data-form="login"] button[type="submit"]'); settle(pl, 800)
        assert pl.evaluate('location.hash').startswith('#/login')
    finally:
        cl.close()

    # ce qui reste, vu par Julien (français) : « Ancien membre », note privée effacée, journal
    base = f'/api/campaigns/{cid}'
    e = api(pj, 'GET', f'{base}/entries/{sid}')['body']
    assert e['ownerName'] == 'Ancien membre' and e['title'] == 'Carnet commun de Léa', e
    assert [c['authorName'] for c in e['comments']] == ['Ancien membre'], e['comments']
    assert api(pj, 'GET', f"{base}/entries/{priv['body']['id']}")['status'] == 404
    feed = api(pj, 'GET', f"{base}/sessions/{live[0]['id']}/feed")['body']['items']
    fire = [x for x in feed if 'feu de camp' in (x.get('body') or '')]
    assert fire and fire[0]['ownerName'] == 'Ancien membre', fire
    assert uid_of(pj, 'lea') is None
    assert 'Léa (@lea) a supprimé son compte' in audit_text(pj)
    # Julien au PC : sa page « Tes données »
    section(pj, 'confidentialite')
    pj.wait_for_selector('[data-key="c-data"] .cpt-cat', timeout=8000); settle(pj, 300)
    assert 'Mages de Toulouse' in pj.inner_text('[data-key="c-data"]')
    no_overflow(pj, 'Tes données 1366')
    view(pj, '[data-key="c-data"]', 'compte_donnees_1366_fr')
    clean(pj); assert_clean(pj, 'Julien')
    cj.close()

    # Noah (anglais) : seul MJ de sa campagne, suppression retenue ; « Former member » dans le fil
    cn, pn = new_page(b, w=390, h=844, real=True, lang='en')
    try:
        login(pn, 'noah')
        feed = api(pn, 'GET', f"{base}/sessions/{live[0]['id']}/feed")['body']['items']
        assert [x['ownerName'] for x in feed if 'feu de camp' in (x.get('body') or '')] == ['Former member']
        section(pn, 'confidentialite')
        pn.wait_for_selector('[data-key="c-data"] .cpt-cat', timeout=8000)
        pn.wait_for_selector('[data-key="c-delete"] [data-key="cpt-blocked"]', timeout=8000); settle(pn, 300)
        blk = pn.inner_text('[data-key="c-delete"]')
        assert 'you are the only GM of “Mages de Toulouse”' in blk, blk
        assert pn.locator('[data-key="c-delete"] [data-a="cpt-del-open"]').count() == 0
        no_french(pn, '[data-key="c-data"], [data-key="c-delete"]', allow=('Mages de Toulouse',))
        no_overflow(pn, 'Your data 390')
        bad = low_contrast(pn, '[data-key="c-data"], [data-key="c-delete"]')
        assert not bad, bad
        view(pn, '[data-key="c-data"]', 'compte_donnees_390_en')
        view(pn, '[data-key="c-delete"]', 'compte_suppression_bloquee_390_en')
        # le serveur refuse aussi
        r = api(pn, 'POST', '/api/me/delete', {'password': PASSWORD, 'confirmText': 'noah'})
        assert r['status'] == 409 and r['body']['error']['code'] == 'only_gm', r
        clean(pn); assert_clean(pn, 'Noah')
    finally:
        cn.close()


# ------------------------------------------------------------ 2. l'administrateur supprime le compte d'un autre
@test('compte : l’administrateur supprime le compte d’un autre (identité redemandée, MJ seul refusé, journal)', real=True)
def t_suppression_admin(b):
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    try:
        login(pj, 'julien')
        inv = api(pj, 'POST', '/api/admin/invites', {'makeAdmin': False})['body']
        ct, pt = new_page(b, w=390, h=844, real=True, hash='#/invite/' + inv['token'])
        pt.wait_for_selector('form[data-form="register"]')
        pt.fill('#f-displayName', 'Tom'); pt.fill('#f-username', 'tom'); pt.fill('#f-password', 'mot de passe de tom')
        pt.click('form[data-form="register"] button[type="submit"]')
        pt.wait_for_function("location.hash.startsWith('#/campaigns')", timeout=10000); settle(pt, 400)
        tom, noah, me = uid_of(pj, 'tom'), uid_of(pj, 'noah'), uid_of(pj, 'julien')
        section(pj, 'admin')
        pj.wait_for_selector(f'#ou-s-admin li[data-key="u-{tom}"]', timeout=8000)
        # pas de bouton de suppression sur son propre compte (il passe par « Tes données »)
        assert pj.locator(f'li[data-key="u-{me}"] [data-a="cpt-adm-open"]').count() == 0
        # Noah, seul MJ de sa campagne : refus expliqué
        pj.click(f'li[data-key="u-{noah}"] > details > summary'); settle(pj, 300)
        pj.click(f'li[data-key="u-{noah}"] [data-a="cpt-adm-open"]')
        pj.wait_for_selector(f'[data-key="cpt-adm-del-{noah}"] [data-key="cpt-blocked"]', timeout=8000); settle(pj, 300)
        assert 'seul MJ de « Mages de Toulouse »' in pj.inner_text(f'[data-key="cpt-adm-del-{noah}"]')
        pj.click(f'[data-key="cpt-adm-del-{noah}"] [data-a="cpt-adm-open"]'); settle(pj, 300)
        assert pj.locator(f'[data-key="cpt-adm-del-{noah}"]').count() == 0
        # Tom : formulaire dans sa fiche
        pj.click(f'li[data-key="u-{tom}"] > details > summary'); settle(pj, 300)
        pj.click(f'li[data-key="u-{tom}"] [data-a="cpt-adm-open"]')
        pj.wait_for_selector('form[data-form="cpt-adm-delete"]', timeout=8000); settle(pj, 300)
        box = pj.inner_text(f'[data-key="cpt-adm-del-{tom}"]')
        assert 'Supprimer le compte de Tom' in box and 'Recopie l’identifiant du compte : tom' in box, box
        no_overflow(pj, 'suppression par l’administrateur 390')
        bad = low_contrast(pj, f'[data-key="cpt-adm-del-{tom}"]')
        assert not bad, bad
        small = targets(pj, f'[data-key="cpt-adm-del-{tom}"]')
        assert not small, small
        view(pj, f'li[data-key="u-{tom}"]', 'compte_adm_suppression_390_fr')
        pj.fill('#f-cptAdmPw', PASSWORD); pj.fill('#f-cptAdmConfirm', 'tom')
        pj.click('form[data-form="cpt-adm-delete"] button[type="submit"]')
        ok(pj)
        pj.wait_for_selector(f'li[data-key="u-{tom}"]', state='detached', timeout=8000)
        assert uid_of(pj, 'tom') is None
        assert 'Julien (@julien) a supprimé le compte de Tom (@tom)' in audit_text(pj)
        # la session de Tom est coupée
        pt.reload(); pt.wait_for_selector('form[data-form="login"]', timeout=10000)
        ct.close()
        clean(pj); assert_clean(pj, 'Julien')
    finally:
        cj.close()


# ------------------------------------------------------------ 3. IA (serveur à part, faux service Anthropic) et tableau de bord
class FakeAnthropic:
    """Répond à POST /v1/messages comme l'API (réponse courte, jetons comptés) ; garde le nombre d'appels."""

    def __init__(self):
        self.calls = 0
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):  # silencieux
                pass

            def do_POST(self):
                n = int(self.headers.get('content-length') or 0)
                body = json.loads(self.rfile.read(n) or b'{}')
                outer.calls += 1
                out = json.dumps({'id': f'msg_e2e_{outer.calls}', 'type': 'message', 'role': 'assistant', 'model': body.get('model', 'claude-sonnet-5-5'),
                                  'content': [{'type': 'text', 'text': 'Réponse d’essai.'}], 'stop_reason': 'end_turn', 'stop_sequence': None,
                                  'usage': {'input_tokens': 120000, 'output_tokens': 20000, 'cache_creation_input_tokens': 0, 'cache_read_input_tokens': 0}}).encode()
                self.send_response(200)
                self.send_header('content-type', 'application/json')
                self.send_header('request-id', f'req_e2e_{outer.calls}')
                self.send_header('content-length', str(len(out)))
                self.end_headers()
                self.wfile.write(out)

        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.srv.daemon_threads = True
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def close(self):
        self.srv.shutdown(); self.srv.server_close()


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


class AiServer:
    """Serveur du Grimoire à part (données de démonstration neuves) avec une clé du serveur et le faux service."""

    def __init__(self):
        self.fake = FakeAnthropic()
        self.data = tempfile.mkdtemp(prefix='gdg-e2e-ia-')
        self.port = free_port()
        self.url = f'http://127.0.0.1:{self.port}'
        import __main__
        dist = os.environ.get('GDG_DIST') or getattr(__main__, 'DIST', '') or ''
        self.env = {**os.environ, 'DATA_DIR': self.data, 'LOG_LEVEL': 'warn', 'LOGIN_RATE_LIMIT': '1000', 'ALERTS': '0', 'TRUST_PROXY': '0',
                    'PORT': str(self.port), 'BASE_URL': self.url, 'ANTHROPIC_API_KEY': 'sk-ant-e2e-faux',
                    'ANTHROPIC_BASE_URL': f'http://127.0.0.1:{self.fake.port}', 'NO_PROXY': '127.0.0.1,localhost', 'no_proxy': '127.0.0.1,localhost',
                    **({'WEB_DIST': dist} if dist else {})}
        subprocess.run(['node', 'scripts/dev-seed.mjs', '--reset'], cwd=ROOT, env=self.env, check=True, capture_output=True)
        self.proc = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        atexit.register(self.close)
        for _ in range(120):
            try:
                urllib.request.urlopen(self.url + '/api/health', timeout=1)
                return
            except Exception:  # noqa: BLE001
                if self.proc.poll() is not None:
                    break
                time.sleep(0.15)
        self.close()
        raise AssertionError('serveur de l’IA absent')

    def page(self, b, **kw):
        old = CFG['real']
        CFG['real'] = self.url
        try:
            return new_page(b, real=True, **kw)
        finally:
            CFG['real'] = old

    def close(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None
        try:
            self.fake.close()
        except Exception:  # noqa: BLE001
            pass
        shutil.rmtree(self.data, ignore_errors=True)


def ask(p, cid):
    return api(p, 'POST', f'/api/campaigns/{cid}/ai', {'mode': 'ask', 'input': 'Que sait-on du pont ?'})


@test('compte : suivi de l’IA (consommation, plafonds du MJ et de l’administrateur, prix estimés) et tableau de bord (390, 1366, anglais)', real=True)
def t_ia_tableau(b):
    srv = AiServer()
    try:
        cn, pn = srv.page(b, w=390, h=844, lang='en')
        cj, pj = srv.page(b, w=1366, h=900, lang='fr')
        login(pn, 'noah'); login(pj, 'julien')
        cid = cid_of(pj)
        for _ in range(3):
            r = ask(pn, cid)
            assert r['status'] == 200 and r['body']['text'] == 'Réponse d’essai.', r
        assert ask(pj, cid)['status'] == 200
        assert srv.fake.calls == 4

        # Noah (anglais, 390) : sa consommation, celle de la campagne par membre
        section(pn, 'ia', cid)
        pn.wait_for_selector('[data-key="ia-mine"] .cpt-months li', timeout=8000)
        pn.wait_for_selector('[data-key="ia-camp"] [data-key="cpt-cur"]', timeout=8000); settle(pn, 300)
        mine = pn.inner_text('[data-key="ia-mine"]')
        assert '3 requests' in mine and '$1.32' in mine, mine
        camp = pn.inner_text('[data-key="ia-camp"]')
        assert 'This month: 4 requests, about $1.76' in camp and 'Noah' in camp and 'Julien' in camp, camp
        no_french(pn, '[data-key="ia-mine"], [data-key="ia-camp"]')
        no_overflow(pn, 'AI usage 390')
        bad = low_contrast(pn, '[data-key="ia-mine"], [data-key="ia-camp"]')
        assert not bad, bad
        small = targets(pn, '[data-key="ia-camp"]')
        assert not small, small
        view(pn, '[data-key="ia-mine"]', 'compte_ia_390_en')
        view(pn, '[data-key="ia-camp"] form[data-form="cpt-cap"]', 'compte_ia_plafond_390_en')
        # plafond du MJ : 4 requêtes par mois → la suivante est refusée (message en anglais), puis plafond retiré
        pn.fill('#f-cptCapCalls', '4'); pn.fill('#f-cptCapCost', '')
        pn.click('form[data-form="cpt-cap"] button[type="submit"]'); settle(pn, 600)
        assert api(pn, 'GET', f'/api/campaigns/{cid}/ai-usage')['body']['caps']['gmCalls'] == 4
        r = ask(pn, cid)
        assert r['status'] == 429 and r['body']['error']['code'] == 'quota_ai', r
        assert r['body']['error']['message'].startswith('Campaign monthly AI cap reached: 4 requests out of 4'), r
        pn.fill('#f-cptCapCalls', '')
        pn.click('form[data-form="cpt-cap"] button[type="submit"]'); settle(pn, 600)
        assert api(pn, 'GET', f'/api/campaigns/{cid}/ai-usage')['body']['caps']['gmCalls'] is None
        assert srv.fake.calls == 4, 'requête refusée avant tout appel'
        clean(pn); assert_clean(pn, 'Noah IA')

        # Julien (PC) : IA du serveur, prix estimé d'un modèle (journal), plafond de coût de la campagne
        section(pj, 'admin')
        pj.wait_for_selector('[data-key="ad-ai"] .cpt-prices li', timeout=8000); settle(pj, 300)
        sonnet = '[data-key="ad-ai"] li[data-key="pr-claude-sonnet-5-5"]'
        row = pj.inner_text(sonnet)
        assert 'modèle du serveur' in row and 'déjà utilisé' in row and '2,00 $ / 10,00 $' in row, row
        assert '4 requêtes' in pj.inner_text('[data-key="ad-ai"] .cpt-months'), pj.inner_text('[data-key="ad-ai"] .cpt-months')
        pj.click(f'{sonnet} [data-a="cpt-price"]')
        pj.wait_for_selector(f'{TOP} #f-input', timeout=5000); settle(pj, 200)
        pj.fill(f'{TOP} #f-input', '3'); pj.fill(f'{TOP} #f-output', '15')
        ok(pj)
        pj.wait_for_function("document.querySelector('[data-key=\"pr-claude-sonnet-5-5\"]')?.innerText.includes('3,00 $ / 15,00 $')", timeout=6000)
        assert 'réglé ici' in pj.inner_text(sonnet)
        assert pj.locator(f'{sonnet} [data-a="cpt-price-reset"]').count() == 1
        assert 'a réglé le prix estimé de claude-sonnet-5-5 : 3,00 $ / 15,00 $' in audit_text(pj)
        no_overflow(pj, 'IA du serveur 1366')
        view(pj, '[data-key="ad-ai"]', 'compte_ia_admin_1366_fr')
        # plafond de coût de la campagne (formulaire des quotas) : 1,00 $ → la requête suivante est refusée
        cc = f'li[data-key="cc-{cid}"]'
        pj.click(f'{cc} > details > summary'); settle(pj, 300)
        facts = pj.inner_text(f'{cc} [data-key="cc-facts"]')
        assert 'Dernière session' in facts and 'Dernière activité' in facts, facts
        pj.click(f'{cc} [data-a="cv-adm-quota"]')
        pj.wait_for_selector(f'{TOP} #f-aiCostCents', timeout=5000); settle(pj, 200)
        pj.fill(f'{TOP} #f-aiCostCents', 'beaucoup')
        pj.locator(TOP).last.locator('[data-ok]').click(); settle(pj, 300)
        assert pj.locator(f'{TOP} #f-aiCostCents').count() == 1, 'montant invalide : la fenêtre reste ouverte'
        pj.fill(f'{TOP} #f-aiCostCents', '1,00')
        ok(pj)
        pj.wait_for_function(f"document.querySelector('[data-key=\"cc-ai-{cid}\"]')?.innerText.includes('plafond 1,00 $')", timeout=6000)
        ai_line = pj.inner_text(f'[data-key="cc-ai-{cid}"]')
        assert 'IA ce mois-ci : 4 requêtes' in ai_line, ai_line
        view(pj, cc, 'compte_campagnes_1366_fr')
        r = ask(pn, cid)
        assert r['status'] == 429 and r['body']['error']['code'] == 'quota_ai_cost', r
        assert 'ask the administrator' in r['body']['error']['message'], r

        # tableau de bord (PC, français) : tuiles, deux séries de 12 mois, tableau dépliable
        section(pj, 'admin')
        pj.wait_for_selector('[data-key="ad-dash"] .cpt-tile', timeout=8000); settle(pj, 300)
        dash = pj.inner_text('[data-key="ad-dash"]')
        for frag in ['Actifs (30 jours)', 'Campagnes', 'Base de données', 'Sessions par mois', 'Coût estimé de l’IA partagée par mois']:
            assert frag in dash, (frag, dash)
        assert int(pj.inner_text('[data-key="ad-dash"] [data-key="ta"] .cpt-tile-v')) >= 2
        assert pj.locator('[data-key="ch-sessions"] li.cpt-bar').count() == 12
        assert pj.locator('[data-key="ch-ai"] li.cpt-bar').count() == 12
        h = pj.evaluate("parseFloat(document.querySelector('[data-key=\"ch-ai\"] li.cpt-bar.cur .cpt-bar-v').style.height)")
        assert h == 100, h
        tip = pj.get_attribute('[data-key="ch-ai"] li.cpt-bar.cur', 'data-tip')
        assert '$' in tip, tip
        pj.click('[data-key="ch-ai-t"] summary'); settle(pj, 200)
        assert pj.locator('[data-key="ch-ai-t"] tbody tr').count() == 12
        no_overflow(pj, 'tableau de bord 1366')
        bad = low_contrast(pj, '[data-key="ad-dash"]')
        assert not bad, bad
        pj.locator('[data-key="ch-ai"] li.cpt-bar.cur').hover(); settle(pj, 200)
        view(pj, '[data-key="ad-dash"]', 'compte_tableau_1366_fr')
        clean(pj); assert_clean(pj, 'Julien PC')
        cj.close()

        # tableau de bord au téléphone (français), puis en anglais au PC
        c3, p3 = srv.page(b, w=390, h=844, lang='fr')
        login(p3, 'julien')
        section(p3, 'admin')
        p3.wait_for_selector('[data-key="ad-dash"] .cpt-tile', timeout=8000); settle(p3, 300)
        no_overflow(p3, 'tableau de bord 390')
        small = targets(p3, '[data-key="ad-dash"]') + targets(p3, '[data-key="ad-ai"]')
        assert not small, small
        view(p3, '[data-key="ad-dash"]', 'compte_tableau_390_fr')
        view(p3, '[data-key="ch-sessions"]', 'compte_tableau_series_390_fr')
        view(p3, '[data-key="ad-ai"]', 'compte_ia_admin_390_fr')
        no_overflow(p3, 'IA du serveur 390')
        api(p3, 'PATCH', '/api/me', {'lang': 'en'})
        c3.close()
        c4, p4 = srv.page(b, w=1366, h=900, lang='en')
        login(p4, 'julien')
        section(p4, 'admin')
        p4.wait_for_selector('[data-key="ad-dash"] .cpt-tile', timeout=8000)
        p4.wait_for_selector('[data-key="ad-ai"] .cpt-prices li', timeout=8000); settle(p4, 300)
        no_french(p4, '[data-key="ad-dash"], [data-key="ad-ai"]', allow=('Mages de Toulouse',))
        no_overflow(p4, 'dashboard 1366 en')
        view(p4, '[data-key="ad-dash"]', 'compte_tableau_1366_en')
        clean(p4); assert_clean(p4, 'Julien EN')
        c4.close()
        cn.close()
    finally:
        srv.close()
