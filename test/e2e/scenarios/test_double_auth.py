# -*- coding: utf-8 -*-
"""2.7 (lot 6, A4) double authentification et clés d'accès, contre le VRAI serveur (run.py --real).
1. Rémy (joueur, français, téléphone 390) active l'appli d'authentification : mot de passe redemandé, QR code et clé
   en texte, premier code (calculé ici comme le ferait l'appli), dix codes de secours montrés une fois. Connexion en
   deux temps au téléphone (code de l'appli), au PC 1366 (code de secours), code de secours rejoué refusé ; page
   /authorize du connecteur Claude : mot de passe, puis page du code, puis consentement.
2. Julien (administrateur, PC) réinitialise la double authentification de Rémy (journal, notification) puis la rend
   obligatoire pour les MJ : Noah (MJ, anglais, téléphone) est conduit à l'écran d'activation, en anglais sans mot
   français, l'active et continue vers le Grimoire.
3. Sarah (anglais) ajoute une clé d'accès avec l'authentificateur virtuel de Chrome (protocole DevTools, WebAuthn),
   puis se connecte avec la clé seule, puis en second facteur après son mot de passe.
Pas de débordement à 390 px ni à 1366 px, contraste AA, captures regardées."""
import base64
import hashlib
import hmac
import json
import re
import struct
import time
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast, CFG, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|clé|appli|code de secours|Connexion)\b')


def totp(secret, offset=0):
    """Code à six chiffres de l'appli (RFC 6238, SHA-1, 30 s) pour le pas courant + offset."""
    key = base64.b32decode(secret.replace(' ', '').upper() + '=' * (-len(secret.replace(' ', '')) % 8))
    step = int(time.time() // 30) + offset
    h = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return str((struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1000000).zfill(6)


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'status of 403' not in e and 'status of 400' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def password_step(p, user, pw=PASSWORD):
    """Identifiant et mot de passe : la page du code (2e temps) s'affiche, sans session."""
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user)
    p.fill('#f-password', pw)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_selector('form[data-form="mfa-step"]', timeout=8000)
    settle(p, 300)


def signed_in(p):
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    settle(p, 400)


def sheet_password(p, pw=PASSWORD):
    p.wait_for_selector('dialog.mfa-sheet[open] [name="password"]', timeout=5000)
    settle(p, 250)
    p.fill('dialog.mfa-sheet[open] [name="password"]', pw)
    p.click('dialog.mfa-sheet[open] [data-ok]')
    p.wait_for_selector('dialog.mfa-sheet[open]', state='detached', timeout=5000)


def enable_app(p, label):
    """Réglages → Connexion et sécurité (ou écran obligatoire) : active l'appli, renvoie (secret, codes de secours)."""
    p.click('[data-a="mfa-totp-start"]')
    sheet_password(p)
    p.wait_for_selector('[data-key="mfa-setup"] .mfa-qr svg', timeout=8000)
    settle(p, 300)
    secret = p.inner_text('[data-key="mfa-setup"] [data-key="secret"]').replace(' ', '')
    assert re.fullmatch(r'[A-Z2-7]{32}', secret), secret
    assert p.get_attribute('#f-mfaCode', 'inputmode') == 'numeric'
    assert p.get_attribute('#f-mfaCode', 'autocomplete') == 'one-time-code'
    no_overflow(p, f'{label} : QR code')
    shot(p, f'{label}_qr')
    p.fill('#f-mfaCode', totp(secret))
    p.click('form[data-form="mfa-confirm"] button[type="submit"]')
    p.wait_for_selector('[data-key="mfa-codes"] .mfa-codelist li', timeout=8000)
    settle(p, 300)
    codes = [c.strip() for c in p.locator('[data-key="mfa-codes"] .mfa-codelist code').all_inner_texts()]
    assert len(codes) == 10 and all(re.fullmatch(r'[a-z2-9]{5}-[a-z2-9]{5}', c) for c in codes), codes
    no_overflow(p, f'{label} : codes de secours')
    shot(p, f'{label}_codes')
    p.click('[data-a="mfa-codes-done"]')
    p.wait_for_selector('[data-key="mfa-codes"]', state='detached', timeout=5000)
    settle(p, 300)
    return secret, codes


def logout(p):
    api(p, 'POST', '/api/auth/logout', {})
    p.evaluate("localStorage.clear(); location.hash = '#/login'; location.reload()")
    p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_selector('form[data-form="login"]', timeout=8000)


@test('double authentification : activation de l’appli (QR code, premier code, codes de secours), connexion en deux temps au téléphone et au PC, code de secours rejoué refusé, page du connecteur', real=True)
def t_activation(b):
    cr, pr = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pr, 'remy')
    try:
        go(pr, '#/settings/connexion')
        pr.wait_for_selector('[data-key="s-connexion"] [data-a="mfa-totp-start"]', timeout=10000)
        settle(pr, 400)
        sec = pr.inner_text('[data-key="s-connexion"]')
        assert 'Connexion et sécurité' in sec and 'désactivée' in sec, sec
        no_overflow(pr, 'connexion et sécurité 390')
        shot(pr, 'double_auth_reglages_390_fr')
        # mot de passe faux : refusé dans la feuille, qui attend une correction ; rien ne s'affiche derrière
        pr.click('[data-a="mfa-totp-start"]')
        pr.wait_for_selector('dialog.mfa-sheet[open] [name="password"]', timeout=5000); settle(pr, 250)
        pr.fill('dialog.mfa-sheet[open] [name="password"]', 'pas-le-bon')
        pr.click('dialog.mfa-sheet[open] [data-ok]')
        pr.wait_for_function("document.querySelector('dialog.mfa-sheet[open] .form-err')?.textContent.includes('Mot de passe incorrect')", timeout=5000)
        assert pr.input_value('dialog.mfa-sheet[open] [name="password"]') == ''
        no_overflow(pr, 'feuille du mot de passe 390')
        shot(pr, 'double_auth_motdepasse_390_fr')
        pr.keyboard.press('Escape')
        pr.wait_for_selector('dialog.mfa-sheet[open]', state='detached', timeout=5000)
        assert pr.locator('[data-key="mfa-setup"]').count() == 0
        settle(pr, 300)
        secret, codes = enable_app(pr, 'double_auth_appli_390_fr')
        sec = pr.inner_text('[data-key="s-connexion"]')
        assert 'activée' in sec and 'Il te reste 10 codes de secours' in sec, sec
        bad = low_contrast(pr, '[data-key="s-connexion"]')
        assert not bad, bad
        # le secret ne se réaffiche pas en revenant
        go(pr, '#/settings/profil'); go(pr, '#/settings/connexion'); settle(pr, 300)
        assert secret not in pr.content()
        clean(pr); assert_clean(pr, 'activation')

        # connexion en deux temps au téléphone : code de l'appli (pas suivant : le premier code a déjà servi)
        logout(pr)
        password_step(pr, 'remy')
        assert pr.evaluate("document.cookie.includes('gdg_session')") is False
        step = pr.inner_text('form[data-form="mfa-step"]')
        assert 'Code de connexion' in step and 'Utiliser un code de secours' in step, step
        no_overflow(pr, '2e temps 390')
        shot(pr, 'double_auth_code_390_fr')
        pr.fill('#f-mfaCode', '000000' if totp(secret) != '000000' else '111111')
        pr.click('form[data-form="mfa-step"] button[type="submit"]')
        pr.wait_for_function("document.querySelector('form[data-form=\"mfa-step\"] .form-err')?.textContent.includes('incorrect')", timeout=5000)
        pr.fill('#f-mfaCode', totp(secret, 1))
        pr.click('form[data-form="mfa-step"] button[type="submit"]')
        signed_in(pr)

        # PC : code de secours, puis le même code rejoué ailleurs est refusé
        cp, pp = new_page(b, w=1366, h=900, real=True, lang='fr')
        try:
            password_step(pp, 'remy')
            pp.click('[data-a="mfa-step-mode"]'); settle(pp, 250)
            assert pp.get_attribute('#f-mfaCode', 'inputmode') == 'text'
            assert 'Code de secours' in pp.inner_text('form[data-form="mfa-step"]')
            no_overflow(pp, '2e temps 1366')
            shot(pp, 'double_auth_secours_1366_fr')
            pp.fill('#f-mfaCode', codes[0].upper())
            pp.click('form[data-form="mfa-step"] button[type="submit"]')
            signed_in(pp)
            st = api(pp, 'GET', '/api/me/2fa')['body']
            assert st['backupLeft'] == 9, st
            go(pp, '#/settings/connexion')
            pp.wait_for_selector('[data-key="mfa-backup"]', timeout=8000); settle(pp, 300)
            assert 'Il te reste 9 codes de secours' in pp.inner_text('[data-key="mfa-backup"]')
            no_overflow(pp, 'réglages 1366')
            shot(pp, 'double_auth_reglages_1366_fr')
            clean(pp); assert_clean(pp, 'PC')
        finally:
            cp.close()
        c3, p3 = new_page(b, w=390, h=844, real=True, lang='fr')
        try:
            password_step(p3, 'remy')
            p3.click('[data-a="mfa-step-mode"]'); settle(p3, 200)
            p3.fill('#f-mfaCode', codes[0])
            p3.click('form[data-form="mfa-step"] button[type="submit"]')
            p3.wait_for_function("document.querySelector('form[data-form=\"mfa-step\"] .form-err')?.textContent.includes('incorrect')", timeout=5000)
            assert p3.evaluate("location.hash").startswith('#/login')

            # page /authorize du connecteur Claude : mot de passe, page du code, consentement (sans script)
            reg = p3.evaluate('''async () => { const r = await fetch('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }) }); return r.json(); }''')
            q = {'response_type': 'code', 'client_id': reg['client_id'], 'redirect_uri': 'https://claude.ai/api/mcp/auth_callback', 'code_challenge': 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', 'code_challenge_method': 'S256', 'state': 'e2e', 'scope': 'grimoire offline_access'}
            from urllib.parse import urlencode
            p3.goto(f"{CFG['real']}/authorize?{urlencode(q)}")
            p3.wait_for_selector('input[name="password"]', timeout=8000)
            p3.fill('input[name="username"]', 'remy')
            p3.fill('input[name="password"]', PASSWORD)
            p3.click('button[type="submit"]')
            p3.wait_for_selector('input[name="code"]', timeout=8000)
            assert 'Saisis ton code de connexion' in p3.inner_text('body')
            no_overflow(p3, '/authorize code 390')
            shot(p3, 'double_auth_connecteur_390_fr')
            p3.fill('input[name="code"]', codes[1])
            p3.click('button[type="submit"]')
            p3.wait_for_selector('button[value="allow"]', timeout=8000)
            assert 'Rémy' in p3.inner_text('body') or 'remy' in p3.inner_text('body')
        finally:
            c3.close()
    finally:
        cr.close()


@test('double authentification : réinitialisation par l’administrateur (journal, notification), obligation pour les MJ, écran d’activation en anglais', real=True)
def t_admin(b):
    cj, pj = new_page(b, w=1366, h=900, real=True, lang='fr')
    login(pj, 'julien')
    try:
        # Rémy a l'appli d'authentification (scénario précédent du fichier ; sinon il l'active ici par l'API)
        remy = [u for u in api(pj, 'GET', '/api/admin/mfa')['body']['items'] if u['username'] == 'remy'][0]
        remy_id = remy['id']
        if not remy['totp']:
            cr, pr = new_page(b, w=390, h=844, real=True, lang='fr')
            login(pr, 'remy')
            s = api(pr, 'POST', '/api/me/2fa/totp/start', {'password': PASSWORD})['body']
            assert api(pr, 'POST', '/api/me/2fa/totp/confirm', {'code': totp(s['secret'])})['status'] == 200
            cr.close()
        go(pj, '#/settings/admin')
        pj.wait_for_selector(f'[data-key="ad-mfa"] [data-key="mu-{remy_id}"]', timeout=10000)
        pj.locator('[data-key="ad-mfa"]').scroll_into_view_if_needed(); settle(pj, 300)
        row = pj.inner_text(f'[data-key="mu-{remy_id}"]')
        assert 'Appli' in row and 'codes de secours' in row, row
        assert '1 compte protégé sur' in pj.inner_text('[data-key="mfa-count"]')
        no_overflow(pj, 'administration 1366')
        shot(pj, 'double_auth_admin_1366_fr')
        pj.click(f'[data-key="mu-{remy_id}"] [data-a="adm-mfa-reset"]')
        pj.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=5000); settle(pj, 250)
        assert 'Réinitialiser la double authentification de' in pj.inner_text('dialog.sheet[open]')
        pj.click('dialog.sheet[open] [data-ok]')
        pj.wait_for_selector(f'[data-key="mu-{remy_id}"]', state='detached', timeout=8000)
        settle(pj, 400)
        audit = pj.inner_text('[data-key="ad-audit"]')
        assert 'a réinitialisé la double authentification de Rémy' in audit, audit
        # Rémy : connexion avec le seul mot de passe, et une notification
        c2, p2 = new_page(b, w=390, h=844, real=True, lang='fr')
        try:
            login(p2, 'remy')
            notes = api(p2, 'GET', '/api/notifications?limit=10')['body']
            items = notes.get('items', notes) if isinstance(notes, dict) else notes
            assert any(n.get('kind') == 'mfa_reset' for n in items), notes
        finally:
            c2.close()

        # obligation pour les MJ (confirmée), journalisée
        pj.check('[data-key="pol-gms"] input')
        pj.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=5000); settle(pj, 250)
        assert 'obligatoire pour les MJ' in pj.inner_text('dialog.sheet[open]')
        pj.click('dialog.sheet[open] [data-ok]')
        pj.wait_for_function("document.querySelector('[data-key=\"ad-audit\"]')?.innerText.includes('obligation de la double authentification')", timeout=8000)
        assert api(pj, 'GET', '/api/admin/mfa')['body']['policy'] == {'admins': False, 'gms': True}

        # Noah (MJ, anglais, téléphone) : conduit à l'écran d'activation, rien d'autre
        cn, pn = new_page(b, w=390, h=844, real=True, lang='en')
        try:
            pn.wait_for_selector('form[data-form="login"]')
            pn.fill('#f-username', 'noah'); pn.fill('#f-password', PASSWORD)
            pn.click('form[data-form="login"] button[type="submit"]')
            pn.wait_for_function("location.hash === '#/double-auth'", timeout=10000)
            pn.wait_for_selector('.view-double-auth [data-a="mfa-totp-start"]', timeout=8000); settle(pn, 400)
            # (le sélecteur de langue « Français » mis à part)
            txt = pn.inner_text('#view .auth-h') + pn.inner_text('[data-key="mfa-force"]')
            assert 'Protect your account to continue' in txt, txt
            assert not FRENCH.search(txt), FRENCH.search(txt)
            assert pn.locator('[data-a="mfa-force-continue"]').count() == 0
            assert pn.locator('[data-a="mfa-force-logout"]').count() == 1
            # une autre adresse de l'appli ramène ici ; le serveur refuse le reste
            go(pn, '#/campaigns'); pn.wait_for_function("location.hash === '#/double-auth'", timeout=5000)
            assert api(pn, 'GET', '/api/campaigns')['body']['error']['code'] == 'mfa_required'
            no_overflow(pn, 'activation obligatoire 390')
            bad = low_contrast(pn, '#view')
            assert not bad, bad
            shot(pn, 'double_auth_obligatoire_390_en')
            secret, _codes = enable_app(pn, 'double_auth_obligatoire_appli_390_en')
            txt = pn.inner_text('[data-key="mfa-force"]')
            assert not FRENCH.search(txt), FRENCH.search(txt)
            pn.click('[data-a="mfa-force-continue"]')
            pn.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
            settle(pn, 400)
            assert api(pn, 'GET', '/api/campaigns')['status'] == 200
            clean(pn); assert_clean(pn, 'Noah')
        finally:
            cn.close()
        clean(pj); assert_clean(pj, 'julien')
    finally:
        cj.close()


@test('clés d’accès : ajout avec l’authentificateur virtuel de Chrome, connexion sans mot de passe, puis en second facteur', real=True)
def t_passkey(b):
    # les clés d'accès veulent un nom de domaine : le serveur (BASE_URL 127.0.0.1) les offre pour « localhost »
    cs, ps = new_page(b, w=390, h=844, real=True, lang='en')
    try:
        base = CFG['real'].replace('127.0.0.1', 'localhost')
        cdp = cs.new_cdp_session(ps)
        cdp.send('WebAuthn.enable')
        auth = cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True, 'hasUserVerification': True, 'isUserVerified': True, 'automaticPresenceSimulation': True}})
        ps.goto(f'{base}/?e2e=1#/login')
        ps.wait_for_selector('body.ready', timeout=15000)
        ps.wait_for_selector('[data-a="login-passkey"]', timeout=8000)
        login(ps, 'sarah')
        go(ps, '#/settings/connexion')
        ps.wait_for_selector('[data-key="s-connexion"] [data-a="mfa-pk-add"]', timeout=10000); settle(ps, 300)
        ps.click('[data-a="mfa-pk-add"]')
        ps.wait_for_selector('dialog.mfa-sheet[open] [name="name"]', timeout=5000); settle(ps, 250)
        ps.fill('dialog.mfa-sheet[open] [name="name"]', 'Test phone')
        sheet_password(ps)
        ps.wait_for_selector('[data-key="mfa-keys"] .mfa-keys li', timeout=10000); settle(ps, 400)
        assert 'Test phone' in ps.inner_text('[data-key="mfa-keys"]')
        assert ps.locator('[data-key="mfa-codes"] .mfa-codelist li').count() == 10, 'premiers codes de secours avec la première clé'
        no_overflow(ps, 'clé ajoutée 390')
        shot(ps, 'double_auth_cle_390_en')
        ps.click('[data-a="mfa-codes-done"]'); settle(ps, 300)
        txt = ps.inner_text('[data-key="s-connexion"]')
        assert not FRENCH.search(txt), FRENCH.search(txt)
        creds = cdp.send('WebAuthn.getCredentials', {'authenticatorId': auth['authenticatorId']})['credentials']
        assert len(creds) == 1 and creds[0]['isResidentCredential'], creds
        # connexion avec la clé seule (sans identifiant ni mot de passe)
        logout(ps)
        shot(ps, 'double_auth_login_cle_390_en')
        ps.click('[data-a="login-passkey"]')
        signed_in(ps)
        assert api(ps, 'GET', '/api/me')['body']['user']['username'] == 'sarah'
        # second facteur après le mot de passe : « Use my passkey »
        logout(ps)
        password_step(ps, 'sarah')
        assert ps.locator('[data-a="mfa-step-passkey"]').count() == 1
        assert ps.locator('#f-mfaCode').count() == 1, 'codes de secours possibles aussi'
        ps.click('[data-a="mfa-step-passkey"]')
        signed_in(ps)
        st = api(ps, 'GET', '/api/me/2fa')['body']
        assert st['passkeys'][0]['lastUsedAt'], st
        clean(ps); assert_clean(ps, 'Sarah')
    finally:
        cs.close()
