# -*- coding: utf-8 -*-
"""2.7 (lot 6, A6 + A7) courriels facultatifs, message à tous et nouveautés par rôle, contre le VRAI serveur.

Les scénarios « courriels » lancent leur propre serveur (données de démonstration neuves) réglé sur un faux serveur
SMTP local (ce fichier, sur 127.0.0.1) : aucune requête réseau réelle. Julien (administrateur, français, téléphone
390 puis PC 1366) ajoute son adresse, la vérifie par le lien reçu, coche le résumé de la semaine, se désinscrit par le
lien d'un courriel, demande un lien « mot de passe oublié » depuis l'écran de connexion et l'ouvre ; Noah (MJ, anglais)
envoie une invitation par courriel ; Julien envoie un courriel d'essai depuis le bilan de santé.
Les scénarios « message à tous » et « nouveautés » tournent sur le serveur de la suite (sans courriels : aucune
fonction de courriel n'apparaît) : bandeau de l'administrateur reçu en direct par Noah, fermé chez lui seulement,
retiré ; message du MJ à sa table ; « Quoi de neuf dans la X.Y » une fois après une mise à jour, puces gardées pour le
rôle, puis plus jamais. Pas de débordement à 390 px, contraste AA, aucun mot français chez Noah."""
import atexit, email, email.policy, json, os, re, shutil, socket, socketserver, subprocess, tempfile, threading, time, urllib.request
from urllib.parse import quote
from lib import CFG, ROOT, test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Réglages|courriel|Fermer|Envoyer)\b')
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p, extra=()):
    keep = ('fonts.g', 'Content Security Policy', 'status of 401', 'status of 404') + tuple(extra)
    p.errors[:] = [e for e in p.errors if not any(k in e for k in keep)]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def no_french(p, sel, allow=()):
    txt = p.evaluate("(s) => Array.from(document.querySelectorAll(s)).map((r) => r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' ')).join(' ')).join(' ')", sel)
    for a in allow:
        txt = txt.replace(a, '')
    left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
    assert not left, left


def confirm_sheet(p):
    p.wait_for_selector(f'{TOP} [data-ok]', timeout=5000)
    p.click(f'{TOP} [data-ok]')
    settle(p, 400)


# ------------------------------------------------------------ faux serveur SMTP (local, sans réseau)
class FakeSmtp:
    """Parle juste assez de SMTP pour le client du Grimoire (EHLO, MAIL, RCPT, DATA, QUIT ; ni STARTTLS ni AUTH :
    autorisé en clair vers 127.0.0.1) et garde les messages reçus."""

    def __init__(self):
        self.messages = []
        outer = self

        class H(socketserver.StreamRequestHandler):
            def handle(self):
                w = lambda s: self.wfile.write((s + '\r\n').encode())  # noqa: E731
                w('220 faux.smtp ESMTP')
                rcpt, data = [], None
                while True:
                    line = self.rfile.readline()
                    if not line:
                        return
                    s = line.decode('utf-8', 'replace').rstrip('\r\n')
                    if data is not None:
                        if s == '.':
                            outer.messages.append({'to': rcpt[:], 'raw': '\r\n'.join(x[1:] if x.startswith('..') else x for x in data)})
                            data, rcpt = None, []
                            w('250 OK')
                        else:
                            data.append(s)
                        continue
                    cmd = s[:4].upper()
                    if cmd in ('EHLO', 'HELO'):
                        self.wfile.write(b'250-faux.smtp\r\n250 8BITMIME\r\n')
                    elif cmd == 'MAIL':
                        w('250 OK')
                    elif cmd == 'RCPT':
                        rcpt.append(s.split(':', 1)[1].strip(' <>')); w('250 OK')
                    elif cmd == 'DATA':
                        data = []; w('354 go')
                    elif cmd == 'QUIT':
                        w('221 bye'); return
                    else:
                        w('250 OK')

        socketserver.ThreadingTCPServer.allow_reuse_address = True
        self.srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), H)
        self.srv.daemon_threads = True
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def close(self):
        self.srv.shutdown(); self.srv.server_close()

    def to(self, addr, timeout=8):
        """Messages reçus pour cette adresse (attend le premier) : [{ subject, text, html, headers }]."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            got = [m for m in self.messages if addr in m['to']]
            if got:
                return [parse(m['raw']) for m in got]
            time.sleep(0.1)
        raise AssertionError(f'aucun courriel pour {addr} ; reçus : {[m["to"] for m in self.messages]}')


def parse(raw):
    msg = email.message_from_string(raw, policy=email.policy.default)
    text = msg.get_body(preferencelist=('plain',)).get_content()
    html = msg.get_body(preferencelist=('html',)).get_content() if msg.get_body(preferencelist=('html',)) else ''
    return {'subject': str(msg['subject']), 'text': text, 'html': html, 'headers': msg}


def token(text, kind):
    m = re.search(r'#/' + kind + r'/([A-Za-z0-9._-]+)', text)
    assert m, f'lien #/{kind}/ absent : {text[:400]}'
    return m.group(1)


# ------------------------------------------------------------ serveur réglé sur le faux SMTP
def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); return port


class MailServer:
    def __init__(self):
        self.smtp = FakeSmtp()
        self.data = tempfile.mkdtemp(prefix='gdg-e2e-mail-')
        self.port = free_port()
        self.url = f'http://127.0.0.1:{self.port}'
        import __main__
        dist = os.environ.get('GDG_DIST') or getattr(__main__, 'DIST', '') or ''
        self.env = {**os.environ, 'DATA_DIR': self.data, 'LOG_LEVEL': 'warn', 'LOGIN_RATE_LIMIT': '1000', 'ALERTS': '0', 'TRUST_PROXY': '0',
                    'PORT': str(self.port), 'BASE_URL': self.url, 'SMTP_URL': f'smtp://127.0.0.1:{self.smtp.port}',
                    'MAIL_FROM': 'Grimoire de la Guilde <grimoire@exemple.fr>', **({'WEB_DIST': dist} if dist else {})}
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
        raise AssertionError('serveur des courriels absent')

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
            self.smtp.close()
        except Exception:  # noqa: BLE001
            pass
        shutil.rmtree(self.data, ignore_errors=True)


def open_settings(p, section, cid=None):
    go(p, f'#/c/{cid}/settings/{section}' if cid else f'#/settings/{section}')
    p.wait_for_selector(f'#ou-s-{section}', timeout=8000)
    settle(p, 500)


def verify_address(p, srv, addr, pw='grimoire-demo'):
    """Adresse saisie dans Profil (mot de passe redemandé), lien reçu, ouvert, confirmé."""
    p.wait_for_selector('form[data-form="mail-address"]', timeout=8000)
    p.fill('#f-mailEmail', addr)
    p.fill('#f-mailPw', pw)
    p.click('form[data-form="mail-address"] button[type="submit"]')
    p.wait_for_selector('[data-key="ml-pend"]', timeout=8000)
    m = srv.smtp.to(addr)[-1]
    return token(m['text'], 'courriel'), m


# ------------------------------------------------------------ scénarios
@test('courriels : adresse vérifiée par lien, résumé de la semaine, désinscription, mot de passe oublié (390 et 1366)', real=True)
def t_mail_member(b):
    srv = MailServer()
    try:
        c, p = srv.page(b, w=390, h=844, lang='fr')
        # écran de connexion : « Mot de passe oublié ? » (courriels réglés)
        p.wait_for_selector('[data-key="ml-forgot"] a', timeout=8000)
        no_overflow(p, 'connexion 390')
        shot(p, 'courriels-connexion-390')
        login(p, 'julien')
        cid = p.evaluate("location.hash.split('/')[2]") if p.evaluate("location.hash.startsWith('#/c/')") else None
        open_settings(p, 'profil', cid)
        blk = p.locator('[data-key="p-mail"]')
        assert blk.count() == 1, 'bloc « Adresse de courriel » dans Profil'
        assert 'Aucune adresse' in blk.inner_text()
        # mauvais mot de passe : refusé, rien ne part
        p.fill('#f-mailEmail', 'julien@exemple.fr'); p.fill('#f-mailPw', 'faux-mot-de-passe')
        p.click('form[data-form="mail-address"] button[type="submit"]')
        p.wait_for_function("document.querySelector('[data-key=\"ml-err\"]')?.textContent.includes('incorrect')", timeout=5000)
        assert not srv.smtp.messages
        tok, m = verify_address(p, srv, 'julien@exemple.fr')
        assert m['subject'].startswith('Confirme ton adresse'), m['subject']
        p.locator('[data-key="p-mail"]').scroll_into_view_if_needed(); settle(p, 300)
        no_overflow(p, 'profil 390 (adresse en attente)')
        shot(p, 'courriels-profil-attente-390')
        # le lien reçu (même appareil) : confirmer
        go(p, f'#/courriel/{tok}')
        p.wait_for_selector('[data-a="verify-go"]', timeout=8000)
        no_overflow(p, 'lien de vérification 390')
        p.click('[data-a="verify-go"]')
        p.wait_for_selector('[data-key="verify-ok"]', timeout=8000)
        assert 'julien@exemple.fr' in p.inner_text('[data-key="verify-ok"]')
        shot(p, 'courriels-verifiee-390')
        # un lien déjà servi ne vaut plus
        go(p, '#/campaigns'); go(p, f'#/courriel/{tok}')
        p.wait_for_selector('[data-a="verify-go"]'); p.click('[data-a="verify-go"]')
        p.wait_for_selector('[data-key="verify-bad"]', timeout=8000)
        # Notifications : résumé de la semaine coché
        open_settings(p, 'notifications', cid)
        p.wait_for_selector('[data-key="n-mail"] input[data-k="digest"]:not([disabled])', timeout=8000)
        p.check('[data-key="n-mail"] input[data-k="digest"]')
        p.wait_for_function("document.querySelector('[data-key=\"n-mail\"] input[data-k=\"digest\"]')?.checked", timeout=5000)
        settle(p, 500)
        assert api(p, 'GET', '/api/me/mail')['body']['digest'] is True
        p.locator('[data-key="n-mail"]').scroll_into_view_if_needed(); settle(p, 300)
        no_overflow(p, 'notifications 390')
        shot(p, 'courriels-notifications-390')
        bad = low_contrast(p, '[data-key="n-mail"], [data-key="p-mail"]')
        assert not bad, bad
        # désinscription par le lien d'un courriel (sans connexion : nouvel appareil)
        uc, up = srv.page(b, w=390, h=844, lang='fr', hash='#/login')
        utok = re.search(r'/#/desinscription/([^>\s]+)', str(m['headers'].get('list-unsubscribe') or '')) or None
        # le courriel de vérification n'a pas d'en-tête List-Unsubscribe (demandé par le membre) : celui du mot de passe oublié en a un
        assert utok is None
        # mot de passe oublié depuis l'écran de connexion (appareil sans session)
        up.click('[data-key="ml-forgot"] a')
        up.wait_for_selector('form[data-form="forgot"]', timeout=8000)
        no_overflow(up, 'mot de passe oublié 390')
        shot(up, 'courriels-oubli-390')
        up.fill('#f-forgotLogin', 'julien')
        up.click('form[data-form="forgot"] button[type="submit"]')
        up.wait_for_selector('[data-key="forgot-done"]', timeout=8000)
        shot(up, 'courriels-oubli-envoye-390')
        # même réponse pour un compte inconnu
        go(up, '#/login'); go(up, '#/oubli')
        up.wait_for_selector('form[data-form="forgot"]'); up.fill('#f-forgotLogin', 'personne'); up.click('form[data-form="forgot"] button[type="submit"]')
        up.wait_for_selector('[data-key="forgot-done"]', timeout=8000)
        resets = [x for x in srv.smtp.to('julien@exemple.fr') if 'Mot de passe oublié' in x['subject']]
        assert len(resets) == 1, [x['subject'] for x in srv.smtp.to('julien@exemple.fr')]
        r = resets[0]
        assert re.match(r'^<http://127\.0\.0\.1:\d+/#/desinscription/[^>]+>$', str(r['headers']['list-unsubscribe'])), r['headers']['list-unsubscribe']
        go(up, f'#/reset/{token(r["text"], "reset")}')
        up.wait_for_selector('form[data-form="reset-pw"]', timeout=8000)
        assert 'julien' in up.inner_text('.auth-h')
        # désinscription (lien signé de l'en-tête List-Unsubscribe)
        u = str(r['headers']['list-unsubscribe']).strip('<>')
        go(up, '#/desinscription/' + quote(u.split('#/desinscription/')[1], safe='._-'))
        up.wait_for_selector('[data-a="unsub-go"]', timeout=8000)
        no_overflow(up, 'désinscription 390')
        up.click('[data-a="unsub-go"]')
        up.wait_for_selector('[data-key="unsub-done"]', timeout=8000)
        shot(up, 'courriels-desinscription-390')
        assert api(p, 'GET', '/api/me/mail')['body']['digest'] is False, 'résumé coupé par le lien'
        clean(up, ('status of 429',)); assert_clean(up, 'appareil sans session')
        uc.close()
        # PC 1366 : Profil (adresse vérifiée) et Notifications
        p.set_viewport_size({'width': 1366, 'height': 900})
        open_settings(p, 'profil', cid)
        p.wait_for_selector('[data-key="p-mail"] .pill.ok', timeout=8000)
        p.locator('[data-key="p-mail"]').scroll_into_view_if_needed(); settle(p, 300)
        no_overflow(p, 'profil 1366')
        shot(p, 'courriels-profil-1366')
        clean(p, ('status of 400',)); assert_clean(p, 'julien')  # 400 : le mauvais mot de passe essayé au début
        c.close()
    finally:
        srv.close()


@test('courriels : invitation par courriel du MJ (anglais, sans mot français) et courriel d’essai de l’administrateur', real=True)
def t_mail_gm_admin(b):
    srv = MailServer()
    try:
        cn, pn = srv.page(b, w=390, h=844, lang='en')
        login(pn, 'noah')
        pn.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pn, 400)
        cid = pn.evaluate("location.hash.split('/')[2]")
        open_settings(pn, 'campagne', cid)
        pn.locator('form[data-form="ou-invite"]').scroll_into_view_if_needed()
        pn.click('form[data-form="ou-invite"] button[type="submit"]')
        pn.wait_for_selector('form[data-form="mail-invite"]', timeout=8000)
        pn.fill('#f-invMail', 'friend@example.org')
        pn.fill('#f-invMailNote', 'We play on Thursday!')
        pn.locator('form[data-form="mail-invite"]').scroll_into_view_if_needed(); settle(pn, 200)
        no_overflow(pn, 'invitation par courriel 390 (EN)')
        no_french(pn, '[data-key="k-inv"]')
        shot(pn, 'courriels-invitation-en-390')
        pn.click('form[data-form="mail-invite"] button[type="submit"]')
        pn.wait_for_selector('.toast >> text=Invitation sent to friend@example.org', timeout=8000)
        m = srv.smtp.to('friend@example.org')[-1]
        assert m['subject'] == 'Noah invites you to “Mages de Toulouse”', m['subject']
        assert '#/invite/' in m['text'] and 'We play on Thursday!' in m['text']
        assert not FRENCH.search(m['subject'] + m['text'].replace('Grimoire de la Guilde', '').replace('Mages de Toulouse', '')), m['text']
        # Notifications et Profil en anglais : blocs de courriel sans mot français
        open_settings(pn, 'profil', cid)
        no_french(pn, '[data-key="p-mail"]')
        open_settings(pn, 'notifications', cid)
        no_french(pn, '[data-key="n-mail"]')
        clean(pn); assert_clean(pn, 'noah')
        cn.close()
        # administrateur : adresse vérifiée, puis courriel d'essai (bilan de santé)
        cj, pj = srv.page(b, w=1366, h=900, lang='fr')
        login(pj, 'julien')
        cid = pj.evaluate("location.hash.split('/')[2]") if pj.evaluate("location.hash.startsWith('#/c/')") else None
        open_settings(pj, 'profil', cid)
        tok, _ = verify_address(pj, srv, 'admin@exemple.fr')
        assert api(pj, 'POST', '/api/mail/verify', {'token': tok})['status'] == 200
        open_settings(pj, 'admin', cid)
        pj.evaluate("window.__GDG.store.invalidate('/api/me/mail')"); settle(pj, 400)
        pj.click('[data-a="ou-health"]')
        pj.wait_for_selector('[data-key="h-mail"]', timeout=10000)
        assert 'Courriels réglés' in pj.inner_text('[data-key="h-mail"]')
        pj.wait_for_selector('[data-a="mail-test"]', timeout=8000)
        pj.click('[data-a="mail-test"]')
        confirm_sheet(pj)
        pj.wait_for_selector('.toast >> text=admin@exemple.fr', timeout=10000)
        assert any('essai' in x['subject'] for x in srv.smtp.to('admin@exemple.fr'))
        pj.locator('[data-key="ml-test"]').scroll_into_view_if_needed(); settle(pj, 300)
        no_overflow(pj, 'administration 1366')
        shot(pj, 'courriels-essai-1366')
        # le compte de Noah dans l'administration : son adresse n'existe pas ; celle de julien est vérifiée
        users = api(pj, 'GET', '/api/admin/users')['body']['items']
        me = next(u for u in users if u['username'] == 'julien')
        assert me['email'] == 'admin@exemple.fr' and me['emailVerified'] is True
        clean(pj); assert_clean(pj, 'julien')
        cj.close()
    finally:
        srv.close()


@test('message à tous : bandeau de l’administrateur en direct chez Noah, fermé chez lui seul, retiré ; message du MJ à sa table', real=True)
def t_notice(b):
    cj, pj = new_page(b, w=1366, h=900, real=True, lang='fr')
    # serveur sans courriels : aucune fonction de courriel n'apparaît
    pj.wait_for_selector('form[data-form="login"]')
    settle(pj, 400)
    assert pj.locator('[data-key="ml-forgot"]').count() == 0, 'pas de « Mot de passe oublié » sans courriels'
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    cid = pj.evaluate("location.hash.split('/')[2]")
    cn, pn = new_page(b, w=390, h=844, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pn, 600)
    try:
        open_settings(pj, 'profil', cid)
        assert pj.locator('[data-key="p-mail"]').count() == 0, 'pas d’adresse de courriel sans courriels'
        # l'administrateur publie (texte exact confirmé)
        open_settings(pj, 'admin', cid)
        form = 'form[data-form="ann-post"][data-scope="all"]'
        pj.locator(form).scroll_into_view_if_needed()
        pj.fill('#f-annText_all', 'Coupure ce soir à 23 h pour la mise à jour.')
        pj.check(f'{form} input[value="warn"]', force=True)
        pj.click(f'{form} button[type="submit"]')
        pj.wait_for_selector(f'{TOP} >> text=Coupure ce soir à 23 h', timeout=5000)
        confirm_sheet(pj)
        pj.wait_for_selector('#top .gdg-notice.warn', timeout=8000)
        assert 'Coupure ce soir' in pj.inner_text('#top .gdg-notice')
        pj.locator('[data-key="ad-ann"]').scroll_into_view_if_needed(); settle(pj, 300)
        no_overflow(pj, 'administration 1366 (message)')
        shot(pj, 'annonce-admin-1366')
        # Noah le reçoit en direct (sans recharger), en anglais autour du texte
        pn.wait_for_selector('#top .gdg-notice', timeout=8000)
        settle(pn, 300)
        assert 'Message from the administrator' in pn.inner_text('#top .gdg-notice')
        no_french(pn, '#top .gdg-notice', allow=('Coupure ce soir à 23 h pour la mise à jour.',))
        no_overflow(pn, 'bandeau 390 (EN)')
        bad = low_contrast(pn, '#top .gdg-notice')
        assert not bad, bad
        shot(pn, 'annonce-bandeau-en-390')
        # fermé chez Noah : disparaît chez lui, reste chez julien ; revient pas après rechargement
        pn.click('#top .gdg-notice [data-a="notice-close"]')
        pn.wait_for_selector('#top .gdg-notice', state='detached', timeout=5000)
        settle(pn, 900)
        pn.reload(); pn.wait_for_selector('body.ready'); settle(pn, 1200)
        assert pn.locator('#top .gdg-notice').count() == 0, 'fermé chez Noah : ne revient pas'
        assert pj.locator('#top .gdg-notice').count() == 1
        # le MJ écrit à sa table (Réglages → Campagne) : julien le voit en direct ; Noah aussi (nouveau message)
        open_settings(pn, 'campagne', cid)
        cform = 'form[data-form="ann-post"][data-scope="campaign"]'
        pn.locator(cform).scroll_into_view_if_needed()
        no_french(pn, '[data-key="k-ann"]')
        pn.fill('#f-annText_campaign', 'Session moved to Friday.')
        pn.click(f'{cform} button[type="submit"]')
        confirm_sheet(pn)
        pn.wait_for_selector('#top .gdg-notice >> text=Session moved to Friday.', timeout=8000)
        assert 'Message from the GM' in pn.inner_text('#top')
        shot(pn, 'annonce-mj-en-390')
        pj.wait_for_selector('#top .gdg-notice >> text=Session moved to Friday.', timeout=8000)
        assert 'Message du MJ' in pj.inner_text('#top')
        # julien (joueur dans cette campagne) n'a pas le panneau du MJ ; le serveur refuse
        assert api(pj, 'POST', f'/api/campaigns/{cid}/announcements', {'text': 'x'})['status'] == 403
        # téléphone de julien : deux bandeaux sans débordement
        pj.set_viewport_size({'width': 390, 'height': 844}); go(pj, f'#/c/{cid}'); settle(pj, 600)
        no_overflow(pj, 'deux bandeaux 390')
        shot(pj, 'annonce-deux-bandeaux-390')
        # retrait par l'administrateur : le bandeau du serveur disparaît en direct
        pj.set_viewport_size({'width': 1366, 'height': 900})
        open_settings(pj, 'admin', cid)
        pj.click('[data-key="ad-ann"] [data-a="ann-remove"]')
        confirm_sheet(pj)
        pj.wait_for_function("!Array.from(document.querySelectorAll('#top .gdg-notice')).some((n) => n.innerText.includes('Coupure'))", timeout=8000)
        audit = api(pj, 'GET', '/api/admin/audit?limit=10')['body']['items']
        assert [a['action'] for a in audit[:2]] == ['announcement_removed', 'announcement_posted'], [a['action'] for a in audit[:3]]
        clean(pj)
        pj.errors[:] = [e for e in pj.errors if 'status of 403' not in e]  # le refus demandé ci-dessus
        assert_clean(pj, 'julien')
        clean(pn); assert_clean(pn, 'noah')
    finally:
        cj.close(); cn.close()


@test('nouveautés : « Quoi de neuf » une fois après une mise à jour, puces gardées pour le rôle, lien vers Aide, plus jamais ensuite', real=True)
def t_news(b):
    for who, lang, w, roles in (('remy', 'fr', 390, {'all', 'player'}), ('noah', 'en', 1366, {'all', 'gm'})):
        c, p = new_page(b, w=w, h=844 if w == 390 else 900, real=True, lang=lang, query='?e2e=1&news=1')
        login(p, who)
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(p, 400)
        version = p.evaluate('window.__GDG.app.features.version')
        short = '.'.join(version.split('.')[:2])
        # le compte a vu une version plus ancienne : à la prochaine ouverture, la fenêtre des nouveautés
        p.evaluate("(v) => window.__GDG.prefs.setUserPrefs({ tour20: true, seenVersion: '2.5.0' })", version)
        settle(p, 900)
        # (échec rare sous forte charge, pas encore expliqué : l'état utile est joint à l'erreur pour la prochaine fois)
        trace = []
        p.on('response', lambda r: trace.append((r.status, r.request.method, r.url.split('/api/')[-1][:50])) if ('/api/me' in r.url or '/api/help/news' in r.url) else None)
        p.reload(); p.wait_for_selector('body.ready')
        try:
            p.wait_for_selector('dialog.sheet[open].aide-news-sheet', timeout=10000)
        except Exception as e:
            etat = p.evaluate("""() => { const u = window.__GDG.prefs.userPrefs(); return { vue: u.seenVersion, visite: u.tour20, version: window.__GDG.app.features && window.__GDG.app.features.version,
              adresse: location.hash, ouverts: Array.from(document.querySelectorAll('dialog[open]')).map((d) => d.className) }; }""")
            raise AssertionError(f'nouveautés absentes ({who}) : {etat} ; réponses {trace}') from e
        settle(p, 400)
        title = p.inner_text('dialog.sheet[open].aide-news-sheet .sheet-h, dialog.sheet[open].aide-news-sheet h2') if p.locator('dialog.sheet[open].aide-news-sheet h2').count() else p.inner_text('dialog.sheet[open].aide-news-sheet')
        assert (f'Quoi de neuf dans la {short}' if lang == 'fr' else f'What’s new in {short}') in p.inner_text('dialog.sheet[open].aide-news-sheet'), title
        groups = set(p.evaluate("Array.from(document.querySelectorAll('dialog.sheet[open] .aide-news-g')).map((g) => g.dataset.role)"))
        assert groups and groups <= roles, (who, groups)
        assert p.locator('dialog.sheet[open] .aide-news-l li').count() >= 1
        assert p.locator('dialog.sheet[open] [data-news-all]').count() == 1, 'lien vers Aide → Quoi de neuf'
        no_overflow(p, f'nouveautés {who} {w}')
        if lang == 'en':
            no_french(p, 'dialog.sheet[open] .sheet-f, dialog.sheet[open] .aide-news-sheet > header, dialog.sheet[open] p.hint')
        shot(p, f'nouveautes-{who}-{w}')
        # fermée : la version est mémorisée par compte, la fenêtre ne revient plus
        p.click('dialog.sheet[open] [data-close]')
        settle(p, 900)
        assert p.evaluate('window.__GDG.prefs.userPrefs().seenVersion') == version
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 2200)
        assert p.locator('dialog.sheet[open].aide-news-sheet').count() == 0, 'déjà vue : plus de fenêtre'
        clean(p); assert_clean(p, who)
        c.close()
