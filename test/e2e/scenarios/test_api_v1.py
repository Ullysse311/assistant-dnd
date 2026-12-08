# -*- coding: utf-8 -*-
"""3.1 (lot 7, BK6) jetons d'API personnels et /api/v1, contre le VRAI serveur (run.py --real).
1. Rémy (joueur, français, téléphone 390) crée un jeton dans Réglages → Jetons d'API (nom, portée Dés, mot de passe
   redemandé, faux mot de passe refusé) : le jeton est montré UNE fois, avec un exemple d'appel. Un script (ici, Python
   sans navigateur ni cookie) s'en sert : /api/v1/me, la liste des campagnes, un jet de dés ; une écriture hors de ses
   portées est refusée (403 insufficient_scope). Après « C'est noté » et un rechargement, le jeton n'est plus nulle part
   à l'écran ; la liste montre ses quatre derniers caractères, ses appels, puis Rémy le révoque : le script est refusé
   (401).
2. Noah (MJ, anglais, PC 1366) crée un jeton : écran en anglais sans mot français. Julien (administrateur, PC) le voit
   dans Réglages → Administration → Jetons d'API (jamais le jeton lui-même), le révoque (journal d'administration),
   coupe tous les jetons (un autre jeton de Noah est refusé, Noah voit pourquoi), puis les permet de nouveau.
Pas de débordement à 390 px ni à 1366 px, contraste AA, captures regardées."""
import json
import re
import urllib.error
import urllib.request
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast, CFG, PASSWORD

TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|jeton|portée|campagne|Révoquer)\b')
TOKEN = re.compile(r'gdg_[A-Za-z0-9_-]{43}')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 400' not in e and 'status of 401' not in e and 'status of 403' not in e]


def script(method, path, token, body=None):
    """Appel d'un script : en-tête Authorization seulement (ni cookie ni X-Grimoire)."""
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{CFG['real']}/api/v1{path}", data=data, method=method, headers={'Authorization': f'Bearer {token}', **({'Content-Type': 'application/json'} if data else {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read() or b'null'), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'null'), dict(e.headers)


def ok(p):
    p.wait_for_selector(f'{TOP} [data-ok]', timeout=6000); settle(p, 200)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 700)


def no_french(p, sel):
    txt = p.inner_text(sel)
    assert txt.strip(), f'{sel} : rien à lire'
    left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
    assert not left, left


def create(p, name, scopes=(), pw=PASSWORD):
    """Remplit et envoie le formulaire ; renvoie le jeton montré (ou None si refusé)."""
    p.fill('#f-apiName', name)
    for s in scopes:
        p.check(f'[data-key="api-scopes"] input[value="{s}"]')
    p.fill('#f-apiPassword', pw)
    p.click('form[data-form="api-token-new"] button[type="submit"]')
    settle(p, 600)


def open_section(p):
    go(p, '#/settings/api')
    p.wait_for_selector('[data-key="s-api"] form[data-form="api-token-new"]', timeout=10000)
    settle(p, 400)


@test('jetons d’API : création montrée une fois, utilisation par un script, portée refusée, révocation (téléphone, français)', real=True)
def t_jeton_joueur(b):
    c, p = new_page(b, w=390, h=844, real=True, lang='fr')
    login(p, 'remy')
    try:
        open_section(p)
        sec = p.inner_text('[data-key="s-api"]')
        assert 'Jetons d’API' in sec and 'jamais plus de droits que ton compte' in sec and 'Aucun jeton' in sec, sec
        assert p.is_checked('[data-key="api-scopes"] input[value="read"]') and p.is_disabled('[data-key="api-scopes"] input[value="read"]')
        no_overflow(p, 'jetons 390')
        shot(p, 'api_v1_reglages_390_fr')
        # faux mot de passe : refusé, rien n'est créé
        create(p, 'Robot du groupe', ['dice'], pw='pas-le-bon')
        p.wait_for_function("document.querySelector('form[data-form=\"api-token-new\"] .form-err')?.textContent.includes('Mot de passe')", timeout=5000)
        assert not p.query_selector('[data-key="api-new"]')
        # le bon : le jeton est montré une fois, avec l'exemple d'appel
        p.fill('#f-apiPassword', PASSWORD)
        p.click('form[data-form="api-token-new"] button[type="submit"]')
        p.wait_for_selector('[data-key="api-new"] [data-key="api-token"]', timeout=8000)
        settle(p, 400)
        token = p.inner_text('[data-key="api-new"] [data-key="api-token"]').strip()
        assert TOKEN.fullmatch(token), token
        curl = p.inner_text('[data-key="api-new"] [data-key="api-curl"]')
        assert f'Bearer {token}' in curl and '/api/v1/me' in curl, curl
        assert 'plus jamais affiché' in p.inner_text('[data-key="api-new"]')
        assert p.input_value('#f-apiPassword') == '' and p.input_value('#f-apiName') == '', 'formulaire vidé'
        no_overflow(p, 'jeton montré 390')
        assert not low_contrast(p, '[data-key="s-api"]'), low_contrast(p, '[data-key="s-api"]')
        shot(p, 'api_v1_jeton_montre_390_fr')

        # un script s'en sert (sans navigateur ni cookie)
        st, me, h = script('GET', '/me', token)
        assert st == 200 and me['user']['username'] == 'remy', (st, me)
        assert me['token']['scopes'] == ['read', 'dice'], me
        assert 'RateLimit-Remaining' in h or 'ratelimit-remaining' in {k.lower() for k in h}, h
        st, camps, _ = script('GET', '/campaigns', token)
        assert st == 200 and camps and camps[0]['role'] == 'player', camps
        cid = camps[0]['id']
        st, roll, _ = script('POST', f'/campaigns/{cid}/dice', token, {'expr': '1d20+2', 'label': 'Essai du robot'})
        assert st == 201 and 3 <= roll['result']['total'] <= 22 and roll['label'] == 'Essai du robot', (st, roll)
        # hors de ses portées : refusé, avec la portée qui manque
        st, err, _ = script('POST', f'/campaigns/{cid}/entries', token, {'type': 'note', 'title': 'Note du robot'})
        assert st == 403 and err['error']['code'] == 'insufficient_scope' and 'entries:write' in err['error']['message'], (st, err)

        # « C'est noté » puis rechargement : le jeton n'est plus nulle part à l'écran
        p.click('[data-a="api-new-done"]')
        p.wait_for_selector('[data-key="api-new"]', state='detached', timeout=5000)
        p.reload(); p.wait_for_selector('body.ready', timeout=15000)
        open_section(p)
        assert token not in p.content(), 'jeton encore affiché'
        row = p.locator('[data-key="api-list"] li').first
        txt = row.inner_text()
        assert 'Robot du groupe' in txt and f'…{token[-4:]}' in txt and 'Actif' in txt and 'Dés' in txt, txt
        assert re.search(r'Utilisé .* · [1-9]\d* appels?', txt), txt
        shot(p, 'api_v1_liste_390_fr')

        # révocation : confirmée, puis le script est refusé
        row.locator('[data-a="api-revoke"]').click()
        ok(p)
        p.wait_for_function("document.querySelector('[data-key=\"api-list\"] li')?.innerText.includes('Révoqué')", timeout=6000)
        settle(p, 300)
        assert not p.query_selector('[data-key="api-list"] [data-a="api-revoke"]')
        st, err, h = script('GET', '/me', token)
        assert st == 401 and err['error']['code'] == 'invalid_token', (st, err)
        shot(p, 'api_v1_revoque_390_fr')
        clean(p)
        assert_clean(p, 'jetons joueur')
    finally:
        c.close()


@test('jetons d’API : écran en anglais, l’administrateur voit, révoque et coupe tous les jetons (PC)', real=True)
def t_jeton_admin(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    cj = None
    try:
        open_section(pn)
        no_french(pn, '[data-key="s-api"]')
        create(pn, 'Session dashboard', ['entries:write', 'gm'])
        pn.wait_for_selector('[data-key="api-new"] [data-key="api-token"]', timeout=8000)
        t1 = pn.inner_text('[data-key="api-new"] [data-key="api-token"]').strip()
        assert TOKEN.fullmatch(t1)
        no_french(pn, '[data-key="s-api"]')
        no_overflow(pn, 'tokens 1366 en')
        shot(pn, 'api_v1_jeton_1366_en')
        pn.click('[data-a="api-new-done"]'); settle(pn, 300)
        create(pn, 'Spare bot')
        pn.wait_for_selector('[data-key="api-new"] [data-key="api-token"]', timeout=8000)
        t2 = pn.inner_text('[data-key="api-new"] [data-key="api-token"]').strip()
        assert script('GET', '/me', t1)[0] == 200 and script('GET', '/me', t2)[0] == 200

        # l'administrateur : les jetons de Noah, jamais le jeton lui-même
        cj, pj = new_page(b, w=1366, h=900, real=True, lang='fr')
        login(pj, 'julien')
        go(pj, '#/settings/admin')
        pj.wait_for_selector('[data-key="ad-api"] [data-key="api-adm-list"]', timeout=10000)
        pj.locator('[data-key="ad-api"]').scroll_into_view_if_needed(); settle(pj, 300)
        panel = pj.inner_text('[data-key="ad-api"]')
        assert 'Session dashboard' in panel and 'Spare bot' in panel and '@noah' in panel, panel
        assert t1 not in pj.content() and t2 not in pj.content()
        assert pj.is_checked('[data-key="api-policy"] input')
        shot(pj, 'api_v1_admin_1366_fr')
        pj.locator('[data-key="ad-api"] li', has_text='Session dashboard').locator('[data-a="adm-api-revoke"]').click()
        ok(pj)
        pj.wait_for_function("Array.from(document.querySelectorAll('[data-key=\"ad-api\"] li')).some((l) => l.innerText.includes('Session dashboard') && l.innerText.includes('Révoqué'))", timeout=6000)
        assert script('GET', '/me', t1)[0] == 401 and script('GET', '/me', t2)[0] == 200
        # journal d'administration
        go(pj, '#/settings/admin'); settle(pj, 600)
        pj.wait_for_function("document.querySelector('[data-key=\"ad-audit\"]')?.innerText.includes('Session dashboard')", timeout=8000)
        assert 'a révoqué le jeton d’API « Session dashboard »' in pj.inner_text('[data-key="ad-audit"]')

        # tout couper : l'autre jeton de Noah est refusé, Noah voit pourquoi ; puis tout permettre de nouveau
        pj.uncheck('[data-key="api-policy"] input')
        ok(pj)
        pj.wait_for_selector('[data-key="api-adm-off"]', timeout=6000)
        st, err, _ = script('GET', '/me', t2)
        assert st == 403 and err['error']['code'] == 'api_tokens_off', (st, err)
        shot(pj, 'api_v1_admin_coupe_1366_fr')
        pn.reload(); pn.wait_for_selector('body.ready', timeout=15000)
        go(pn, '#/settings/api')
        pn.wait_for_selector('[data-key="api-off"]', timeout=10000)
        assert not pn.query_selector('form[data-form="api-token-new"]')
        assert 'Revoked by the administrator' in pn.inner_text('[data-key="api-list"]')
        no_french(pn, '[data-key="s-api"]')
        shot(pn, 'api_v1_coupe_1366_en')
        pj.check('[data-key="api-policy"] input')
        ok(pj)
        pj.wait_for_selector('[data-key="api-adm-off"]', state='detached', timeout=6000)
        assert script('GET', '/me', t2)[0] == 200 and script('GET', '/me', t1)[0] == 401
        go(pj, '#/settings/admin'); settle(pj, 600)
        pj.wait_for_function("document.querySelector('[data-key=\"ad-audit\"]')?.innerText.includes('a permis les jetons')", timeout=8000)
        assert 'a coupé les jetons d’API du serveur' in pj.inner_text('[data-key="ad-audit"]')
        clean(pn); clean(pj)
        assert_clean(pn, 'jetons MJ'); assert_clean(pj, 'jetons admin')
    finally:
        cn.close()
        if cj:
            cj.close()
