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


def chars(p, B):
    return api(p, 'GET', f'{B}/characters')['body']['items']


@test('notifications : regroupées par sujet, « pendant ton absence », don accepté depuis le centre, réglage par type', real=True)
def t_notifs(b):
    # le MJ clôt la session en cours des données de démonstration (julien n'est plus « en jeu » : rien n'est retenu)
    ctxN, n, cid = open_as(b, 'noah', w=1366, h=900)
    B = f'/api/campaigns/{cid}'
    for s in api(n, 'GET', f'{B}/sessions/live')['body']['items']:
        assert api(n, 'POST', f'{B}/sessions/{s["id"]}/end', {})['status'] == 200
    ctxN.close()
    # rémy (joueur) prépare un don pour Tobin et commente deux fois la page de julien
    ctxR, r, _ = open_as(b, 'remy', w=1366, h=900)
    ctxJ, j, _ = open_as(b, 'julien', w=390, h=844)
    page = api(j, 'POST', f'{B}/entries', {'type': 'note', 'title': 'Carnet de route de Tobin', 'visibility': 'group', 'body': 'Ce que nous savons de la crypte.'})
    assert page['status'] == 201, page
    pid = page['body']['id']
    mass = next(c for c in chars(r, B) if c.get('mine'))
    tobin = next(c for c in chars(r, B) if c['name'].startswith('Tobin'))
    assert api(r, 'POST', f'{B}/characters/{mass["id"]}/actions', {'action': 'itemAdd', 'args': {'id': 'corde-e2e', 'name': 'Corde en soie', 'nameEn': 'Silk rope', 'qty': 2, 'cat': 'gear'}})['status'] == 200
    g = api(r, 'POST', f'{B}/gifts', {'characterId': mass['id'], 'to': tobin['id'], 'itemId': 'corde-e2e', 'qty': 1, 'note': 'Pour la crypte'})
    assert g['status'] == 201, g
    for txt in ('La porte nord est piégée.', 'Et la clé est chez le prêtre.'):
        assert api(r, 'POST', f'{B}/entries/{pid}/comments', {'body': txt})['status'] == 201
    # julien revient après 5 heures d'absence (dernière visite gardée par l'appareil)
    uid = api(j, 'GET', '/api/me')['body']['user']['id']
    j.evaluate("([k]) => localStorage.setItem(k, JSON.stringify(new Date(Date.now() - 5 * 3600e3).toISOString()))", [f'gdg.vu.{uid}.{cid}'])
    j.reload(); j.wait_for_selector('#top .so-bell', timeout=10000); settle(j, 500)
    go(j, f'#/c/{cid}')
    card = j.locator('[data-key="nc-away"]')
    card.wait_for(timeout=8000)
    txt = card.inner_text()
    assert 'Pendant ton absence' in txt and re.search(r'\d+ nouvelles notifications', txt), txt
    assert '1 chose t’attend' in txt, txt
    assert not low_contrast(j, '[data-key="nc-away"]'), low_contrast(j, '[data-key="nc-away"]')
    shot(j, 'nh-absence-accueil-390')
    # le centre : « À faire » (le don, avec ses boutons), puis les groupes ; les deux commentaires sur une seule ligne
    card.locator('[data-a="so-notif-open"]').click()
    j.wait_for_selector('dialog.sheet[open] .nc-todo [data-a="gift-accept"]', timeout=8000)
    j.wait_for_selector('dialog.sheet[open] .nc-group .so-notifs li', timeout=8000)
    settle(j, 300)
    sheet = j.locator('dialog.sheet[open]')
    todo = sheet.locator('.nc-todo').text_content()
    assert 'te donne' in todo and 'Corde en soie' in todo and 'Pour la crypte' in todo, todo
    ligne = sheet.locator('.so-notifs li:has-text("Carnet de route de Tobin")')
    assert ligne.count() == 1, f'un seul sujet pour les deux commentaires : {ligne.count()}'
    assert '×2' in ligne.text_content(), ligne.text_content()
    assert sheet.locator('.nc-group .nc-h:has-text("Session : Session 2")').count() == 1, 'groupe de la session'
    assert sheet.locator('.nc-group .nc-h').count() >= 1
    assert j.evaluate("() => { const d = document.querySelector('dialog.sheet[open]'); return d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth + 1; }"), 'centre sans débordement à 390 px'
    small = j.evaluate("() => [...document.querySelectorAll('dialog.sheet[open] .nc-todo button, dialog.sheet[open] .so-notif')].filter((e) => e.getBoundingClientRect().height < 44).length")
    assert small == 0, f'cibles de moins de 44 px : {small}'
    assert not low_contrast(j, 'dialog.sheet[open]'), low_contrast(j, 'dialog.sheet[open]')
    shot(j, 'nh-centre-390')
    # action directe : accepter le don depuis la notification (même route et mêmes droits que le bandeau)
    sheet.locator('.nc-todo [data-a="gift-accept"]').click()
    j.wait_for_function("() => !document.querySelector('dialog.sheet[open] .nc-todo [data-a=\"gift-accept\"]')", timeout=8000)
    gifts = api(j, 'GET', f'{B}/gifts')['body']['items']
    assert any(x['id'] == g['body']['gift']['id'] and x['status'] == 'accepted' for x in gifts), gifts
    inv = api(j, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet']['inventory']
    assert any(i.get('name') == 'Corde en soie' for i in inv), 'la corde est dans le sac de Tobin'
    # ouvrir la ligne marque lu tout le sujet (les deux commentaires)
    sheet.locator('.so-notifs li:has-text("Carnet de route de Tobin") [data-a="so-notif-go"]').click()
    j.wait_for_function(f"() => location.hash.includes('{pid}')", timeout=8000)
    settle(j, 600)
    items = api(j, 'GET', f'/api/notifications?campaign={cid}&limit=50')['body']['items']
    com = [n for n in items if n['kind'] == 'comment' and n['payload'].get('entryId') == pid]
    assert len(com) == 2 and all(n['readAt'] for n in com), com
    # « Vu » : la carte de l'accueil s'efface
    go(j, f'#/c/{cid}')
    if j.locator('[data-key="nc-away"] [data-a="nc-away-ok"]').count():
        j.click('[data-key="nc-away"] [data-a="nc-away-ok"]'); settle(j, 300)
    assert j.locator('[data-key="nc-away"]').count() == 0
    # réglage par type : « Dons et compagnons » coupé → un nouveau don n'apparaît pas dans la cloche, mais reste à faire
    go(j, '#/settings/notifications')
    j.wait_for_selector('[data-key="nct-dons"] input[value="off"]', state='attached', timeout=8000)
    assert j.locator('[data-key="nct-table"] input[value="mail"]').count() == 0, 'pas de courriel pour la table'
    assert j.locator('[data-key="nct-compte"] input').count() == 0, 'compte et sécurité : jamais coupé'
    j.click('[data-key="nct-dons"] label:has(input[value="off"])')
    j.wait_for_function("() => true", timeout=1000); settle(j, 800)
    me = api(j, 'GET', '/api/me')['body']
    assert me['user']['prefs'].get('notifTopics', {}).get('dons') == 'off', me['user']['prefs'].get('notifTopics')
    assert not low_contrast(j, '[data-key="n-topics"]'), low_contrast(j, '[data-key="n-topics"]')
    shot(j, 'nh-reglages-390')
    avant = api(j, 'GET', f'/api/notifications?campaign={cid}&limit=50')['body']['items']
    g2 = api(r, 'POST', f'{B}/gifts', {'characterId': mass['id'], 'to': tobin['id'], 'itemId': 'corde-e2e', 'qty': 1})
    assert g2['status'] == 201, g2
    apres = api(j, 'GET', f'/api/notifications?campaign={cid}&limit=50')['body']['items']
    assert len(apres) == len(avant), 'don coupé : rien dans la cloche'
    go(j, f'#/c/{cid}')
    j.click('#top [data-a="so-notif-open"]')
    j.wait_for_selector('dialog.sheet[open] .nc-todo [data-a="gift-accept"]', timeout=8000)
    j.click('dialog.sheet[open] [data-close]'); settle(j, 300)
    api(j, 'PATCH', '/api/me', {'prefs': {**me['user']['prefs'], 'notifTopics': {}}})
    clean(j); assert_clean(j, 'notifications joueur')
    clean(r); assert_clean(r, 'notifications rémy')
    ctxJ.close(); ctxR.close()


@test('notifications : centre à 1366 px en thème sombre (captures)', real=True)
def t_notifs_sombre(b):
    ctx, p, cid = open_as(b, 'julien', w=1366, h=900, scheme='dark')
    p.click('#top [data-a="so-notif-open"]')
    p.wait_for_selector('dialog.sheet[open] .so-notifs, dialog.sheet[open] .empty', state='attached', timeout=8000)
    settle(p, 400)
    assert not low_contrast(p, 'dialog.sheet[open]'), low_contrast(p, 'dialog.sheet[open]')
    shot(p, 'nh-centre-1366-sombre')
    p.click('dialog.sheet[open] [data-close]')
    go(p, '#/settings/notifications')
    p.wait_for_selector('[data-key="n-topics"]', timeout=8000)
    settle(p, 300)
    assert not low_contrast(p, '[data-key="n-topics"]'), low_contrast(p, '[data-key="n-topics"]')
    shot(p, 'nh-reglages-1366-sombre')
    clean(p); assert_clean(p, 'centre sombre')
    ctx.close()


def sw_ready(p):
    """Le service worker prend la main (coquille, dictionnaire et copies de lecture du compte)."""
    p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=10000)
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    settle(p, 600)


def queue_len(p):
    return p.evaluate("(JSON.parse(localStorage.getItem('gdg.queue') || '[]')).length")


def conflicts_len(p):
    return p.evaluate("(JSON.parse(localStorage.getItem('gdg.conflits') || '[]')).length")


@test('hors ligne de table : fiche et notes lues sans réseau, modifications en file visible, retour sans doublon, conflit tranché', real=True)
def t_horsligne(b):
    uniq = str(abs(hash('nh')) % 100000)
    ctx, p, cid = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    sw_ready(p)
    tobin = next(c for c in chars(p, B) if 'Tobin' in c['name'])
    note = api(p, 'POST', f'{B}/entries', {'type': 'note', 'title': f'Carnet de table {uniq}', 'body': 'Indice : la clé est sous le tonneau.', 'visibility': 'private'})['body']
    pnj = api(p, 'POST', f'{B}/entries', {'type': 'npc', 'title': f'Passeur du gué {uniq}', 'body': 'Bourru mais honnête.', 'visibility': 'group'})['body']
    # ce que julien lit est gardé pour SON compte (rien n'est lu à l'avance)
    go(p, f'#/c/{cid}/fiche/{tobin["id"]}'); settle(p, 1500)
    go(p, f'#/c/{cid}/wiki/{note["id"]}'); settle(p, 1000)
    go(p, f'#/c/{cid}/wiki/{pnj["id"]}'); settle(p, 1000)
    me = api(p, 'GET', '/api/me')['body']['user']['id']
    caches = p.evaluate("caches.keys()")
    assert f'gdg-api-{me}' in caches, caches
    assert [k for k in caches if k.startswith('gdg-api-')] == [f'gdg-api-{me}'], caches
    # coupure, puis rechargement : l'appli démarre sur la copie (pas l'écran « Pas de réseau »)
    sans_copie = []
    p.on('response', lambda r: sans_copie.append(r.url.split('/api/', 1)[-1]) if r.status == 503 and '/api/' in r.url and r.request.method == 'GET' else None)
    ctx.set_offline(True)
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    settle(p, 800)
    assert p.locator('[data-key="offline-start"]').count() == 0, 'démarrage sur la copie du compte'
    go(p, f'#/c/{cid}/fiche/{tobin["id"]}'); settle(p, 1500)
    assert 'Tobin' in p.inner_text('#view'), 'fiche lue sans réseau'
    assert p.evaluate("document.getElementById('sync').dataset.state") in ('offline', 'pending')
    go(p, f'#/c/{cid}/wiki/{note["id"]}'); settle(p, 1200)
    assert 'la clé est sous le tonneau' in p.inner_text('#view'), 'note lue sans réseau'
    # modifier la note hors ligne : gardée en file, l'écran montre déjà le nouveau texte
    p.click('[data-a="wk-edit"]'); p.wait_for_selector('#wk-body')
    p.fill('#wk-body', 'Indice : la clé est sous le tonneau. Le passeur ment.')
    p.click('form[data-form="wk-save"] button[type="submit"]'); settle(p, 900)
    assert 'Hors ligne' in p.inner_text('#toasts'), p.inner_text('#toasts')
    assert 'Le passeur ment.' in p.inner_text('#view')
    # deux fois de suite : une seule modification en file (fusionnée)
    p.click('[data-a="wk-edit"]'); p.wait_for_selector('#wk-body')
    p.fill('#wk-body', 'Indice : la clé est sous le tonneau. Le passeur ment. Il craint l’eau.')
    p.click('form[data-form="wk-save"] button[type="submit"]'); settle(p, 900)
    assert queue_len(p) == 1, queue_len(p)
    # la page commune, que le MJ va changer pendant ce temps
    go(p, f'#/c/{cid}/wiki/{pnj["id"]}'); settle(p, 1000)
    p.click('[data-a="wk-edit"]'); p.wait_for_selector('#wk-body')
    p.fill('#wk-body', 'Bourru mais honnête. Il connaît le gué secret.')
    p.click('form[data-form="wk-save"] button[type="submit"]'); settle(p, 900)
    assert queue_len(p) == 2
    # file visible : nombre et contenu, « Retirer » de 44 px
    p.click('#sync'); p.wait_for_selector('dialog.sheet.fe-sheet[open]', timeout=8000); settle(p, 400)
    txt = p.inner_text('dialog.sheet.fe-sheet')
    assert 'En attente d’envoi' in txt and '(2)' in txt, txt
    assert f'Carnet de table {uniq}' in txt and f'Passeur du gué {uniq}' in txt, txt
    assert 'Lecture hors ligne' in txt, txt
    for bb in p.locator('dialog.sheet.fe-sheet [data-fe="remove"]').all():
        assert bb.bounding_box()['height'] >= 44
    shot(p, 'nh-file-390')
    p.click('dialog.sheet.fe-sheet .sheet-f [data-close]'); settle(p, 300)
    # pendant ce temps, le MJ (en ligne) modifie la page commune
    ctxN, n, _ = open_as(b, 'noah', w=1366, h=900)
    cur = api(n, 'GET', f'{B}/entries/{pnj["id"]}')['body']
    assert api(n, 'PATCH', f'{B}/entries/{pnj["id"]}', {'body': 'Bourru mais honnête. Il doit de l’argent à la guilde.', 'ifVersion': cur['version']})['status'] == 200
    # retour du réseau : la file repart dans l'ordre, sans doublon ; le conflit garde les deux versions
    ctx.set_offline(False)
    p.evaluate("() => window.dispatchEvent(new Event('online'))")
    p.wait_for_function("(JSON.parse(localStorage.getItem('gdg.queue') || '[]')).length === 0", timeout=15000)
    p.wait_for_function("(JSON.parse(localStorage.getItem('gdg.conflits') || '[]')).length === 1", timeout=15000)
    srv_note = api(p, 'GET', f'{B}/entries/{note["id"]}')['body']
    assert srv_note['body'] == 'Indice : la clé est sous le tonneau. Le passeur ment. Il craint l’eau.', srv_note['body']
    assert srv_note['version'] == note['version'] + 1, 'une seule écriture pour deux saisies hors ligne'
    settle(p, 600)
    assert 'changé pendant que tu étais hors ligne' in p.inner_text('#toasts'), p.inner_text('#toasts')
    p.click('#sync'); p.wait_for_selector('dialog.sheet.fe-sheet[open] .fe-c', timeout=8000); settle(p, 400)
    txt = p.inner_text('dialog.sheet.fe-sheet')
    assert 'ta version' in txt.lower() and 'leur version' in txt.lower(), txt
    assert 'Il connaît le gué secret.' in txt and 'Il doit de l’argent à la guilde.' in txt, txt
    for sel in ('[data-fe="mine"]', '[data-fe="theirs"]'):
        assert p.locator(f'dialog.sheet.fe-sheet {sel}').bounding_box()['height'] >= 44, sel
    assert low_contrast(p, 'dialog.sheet.fe-sheet') == [], low_contrast(p, 'dialog.sheet.fe-sheet')
    shot(p, 'nh-conflit-390')
    p.click('dialog.sheet.fe-sheet [data-fe="mine"]'); settle(p, 900)
    assert conflicts_len(p) == 0
    srv_pnj = api(p, 'GET', f'{B}/entries/{pnj["id"]}')['body']
    assert srv_pnj['body'] == 'Bourru mais honnête. Il connaît le gué secret.', srv_pnj['body']
    p.click('dialog.sheet.fe-sheet .sheet-f [data-close]'); settle(p, 300)
    # toutes les lectures faites pendant la coupure (fiche, chronique, notes, pages, messages…) avaient leur copie
    lus = sorted(set(sans_copie))
    assert lus == [], f'lectures sans copie hors ligne : {lus}'
    # sans réseau, le navigateur note chaque 503 rendu par le service worker (écritures mises en file, édition à
    # plusieurs) et le 504 d'une police jamais chargée avant la coupure (italique : repli sur celle du système) : attendus
    p.errors[:] = [e for e in p.errors if 'status of 503' not in e and 'status of 504' not in e]
    clean(p); assert_clean(p, 'hors ligne julien')
    # déconnexion : aucune copie de lecture ne reste sur l'appareil (appareil partagé)
    p.evaluate("() => { const x = document.createElement('button'); x.dataset.a = 'logout'; document.body.appendChild(x); x.click(); x.remove(); }")
    p.wait_for_selector('form[data-form="login"]', timeout=8000)
    settle(p, 500)
    left = [k for k in p.evaluate("caches.keys()") if k.startswith('gdg-api-')]
    assert left == [], left
    ctxN.close(); ctx.close()
