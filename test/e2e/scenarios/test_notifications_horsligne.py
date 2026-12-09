# -*- coding: utf-8 -*-
"""3.2 (lot 10, chantier notifications-horsligne), contre le VRAI serveur (run.py --real).

- BK9 Discord : noah (MJ, anglais) règle le webhook Discord de la campagne (un FAUX webhook local, jamais le vrai
  Discord : GRIMOIRE_TEST_DISCORD=1), planifie une soirée publiée au groupe, ouvre « Announce on Discord » : la
  feuille montre le texte exact et son nombre de caractères ; rien ne part avant « Send » ; après, le faux webhook a reçu
  exactement ce texte, sans mention active. Une seconde ouverture dit « déjà annoncée » ; annuler n'envoie rien. julien
  (joueur, qui n'a pas écrit la soirée) n'a pas le bouton."""
import json
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from lib import test, new_page, settle, go, shot, assert_clean, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Annoncer|Envoyer)\b')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 409' not in e and 'status of 403' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', scheme='light', query=''):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, scheme=scheme, query=query)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


class FauxDiscord:
    """Faux webhook Discord local : garde chaque message reçu, répond 204 comme Discord. Rien ne sort de la machine."""

    def __init__(self):
        recus = self.recus = []

        class H(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802
                n = int(self.headers.get('content-length') or 0)
                recus.append({'path': self.path, 'body': json.loads(self.rfile.read(n) or b'{}')})
                self.send_response(204); self.end_headers()

            def log_message(self, *a):
                pass
        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f'http://127.0.0.1:{self.srv.server_address[1]}/api/webhooks/4242/faux-jeton-e2e'

    def close(self):
        self.srv.shutdown()


@test('discord : le MJ règle le webhook, annonce une soirée planifiée après avoir vu le texte exact (faux webhook local)', real=True)
def t_discord(b):
    faux = FauxDiscord()
    try:
        ctx, p, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
        B = f'/api/campaigns/{cid}'
        # 1. webhook réglé dans Réglages → Campagne (champ propre à Discord ; jamais réaffiché en clair)
        go(p, f'#/c/{cid}/settings/campagne')
        p.wait_for_selector('form[data-kind="discord_webhook"]', state='attached', timeout=8000)
        det = p.locator('details:has(form[data-kind="discord_webhook"])')
        if det.count() and not det.first.evaluate('d => d.open'):
            det.first.locator('summary').click()
        p.fill('#f-cs-discord_webhook', faux.url)
        p.click('form[data-kind="discord_webhook"] button[type="submit"]')
        p.wait_for_function("() => /…|\\.\\.\\./.test(document.querySelector('form[data-kind=\"discord_webhook\"]')?.textContent || '') && !document.querySelector('#f-cs-discord_webhook')?.value", timeout=8000)
        assert faux.url not in p.inner_text('#view'), 'adresse du webhook jamais réaffichée'
        # 2. soirée planifiée, publiée au groupe (un titre qui tente une mention)
        s = api(p, 'POST', f'{B}/entries', {'type': 'session', 'title': 'Session 9 @everyone', 'visibility': 'group', 'data': {'status': 'planned', 'date': '2026-12-19', 'time': '20:30'}})
        assert s['status'] == 201, s
        sid = s['body']['id']
        go(p, f'#/c/{cid}/wiki/{sid}')
        btn = p.locator('[data-a="dc-open"]')
        btn.wait_for(timeout=8000)
        assert 'Announce on Discord' in btn.inner_text()
        btn.click()
        pre = p.locator('dialog.sheet[open] pre[data-discord-text]')
        pre.wait_for(timeout=8000)
        settle(p, 300)
        texte = pre.text_content()
        assert texte.startswith('**Next session · Mages de Toulouse: Session 9 @​everyone**\nOn Saturday, 19 December 2026 at 20:30.'), texte
        assert f'#/c/{cid}/wiki/{sid}' in texte
        sheet_txt = p.inner_text('dialog.sheet[open]')
        assert re.search(r'\d+ characters out of 2000', sheet_txt), sheet_txt
        assert not FRENCH.search(sheet_txt), f'feuille en anglais sans un mot français : {sheet_txt}'
        assert faux.recus == [], 'rien ne part avant « Send »'
        assert not low_contrast(p, 'dialog.sheet[open]'), low_contrast(p, 'dialog.sheet[open]')
        shot(p, 'nh-discord-confirm-1366')
        p.click('dialog.sheet[open] [data-discord-send]')
        p.wait_for_function('() => !document.querySelector("dialog.sheet[open] pre[data-discord-text]")', timeout=8000)
        settle(p, 300)
        assert len(faux.recus) == 1, faux.recus
        assert faux.recus[0]['path'] == '/api/webhooks/4242/faux-jeton-e2e'
        assert faux.recus[0]['body'] == {'content': texte, 'allowed_mentions': {'parse': []}}, faux.recus[0]
        # 3. seconde ouverture, au téléphone : « déjà annoncée », la feuille tient en 390 px ; annuler n'envoie rien
        p.set_viewport_size({'width': 390, 'height': 844})
        settle(p, 300)
        p.click('[data-a="dc-open"]')
        p.wait_for_selector('dialog.sheet[open] pre[data-discord-text]', timeout=8000)
        assert 'Already announced on Discord' in p.inner_text('dialog.sheet[open]')
        assert p.evaluate("() => { const d = document.querySelector('dialog.sheet[open]'); return d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth + 1; }"), 'feuille sans débordement à 390 px'
        shot(p, 'nh-discord-deja-390')
        p.click('dialog.sheet[open] [data-close]')
        settle(p, 300)
        assert len(faux.recus) == 1, 'annuler n’envoie rien'
        clean(p); assert_clean(p, 'discord MJ')
        # 4. julien (joueur, pas l'auteur de la soirée) : pas de bouton ; le serveur refuse aussi
        ctx2, j, _ = open_as(b, 'julien', w=390, h=844)
        go(j, f'#/c/{cid}/wiki/{sid}')
        j.wait_for_selector('.wk-kv', timeout=8000)
        assert j.locator('[data-a="dc-open"]').count() == 0
        r = api(j, 'GET', f'{B}/discord/preview?event=session_planned&id={sid}')
        assert r['status'] == 403, r
        # (la page d'une soirée déborde déjà à 390 px sur main, à cause des onglets de l'espace : hors de ce chantier)
        clean(j); assert_clean(j, 'discord joueur')
        ctx2.close(); ctx.close()
    finally:
        faux.close()
