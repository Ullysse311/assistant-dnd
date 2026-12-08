# -*- coding: utf-8 -*-
"""Chantier « gestes-panneaux » (3.0, lot 3) contre le VRAI serveur (run.py --real).
- UX5 gestes tactiles (téléphone 390, écran tactile, gestes envoyés au navigateur par le protocole de Chrome) : glisser la
  ligne d'une créature du combat pour des dégâts puis annuler (MJ), glisser vers la droite pour les soins ; appui long sur
  une page du wiki (menu, « Publier au groupe ») ; tirer pour actualiser (relecture par le store, sans double lecture) ;
  au PC, clic droit sur une carte du wiki (menu au point du clic).
- UX17 panneau latéral (PC 1366) : une page du wiki ouverte à côté, une règle ouverte à côté de la fiche (deux onglets),
  Échap ferme, état gardé dans les réglages et rétabli au rechargement ; le cadre est l'appli sans sa coquille.
- UX17 seconde fenêtre : deux pages du même navigateur ; changer de campagne dans l'une y emmène l'autre ; un réglage
  (taille du texte) suit ; aucun message renvoyé (pas d'écho)."""
import json
import os
import shutil
from lib import test, new_page, login, settle, go, shot, set_prefs, contact_sheet, PASSWORD

ROUGE = 'status of 401'


def clean(p):
    p.errors[:] = [e for e in p.errors if ROUGE not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', touch=False):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch, reduced=False)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    p.wait_for_function("window.__GDG && window.__GDG.gp", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


class Doigt:
    """Un doigt sur l'écran tactile (Input.dispatchTouchEvent : Chrome en tire les Pointer Events et les événements de
    toucher, avec touch-action, le défilement natif et l'annulation, comme sur un téléphone)."""

    def __init__(self, ctx, p):
        self.p = p
        self.cdp = ctx.new_cdp_session(p)

    def _t(self, kind, x=None, y=None):
        pts = [] if kind in ('touchEnd', 'touchCancel') else [{'x': x, 'y': y, 'id': 1, 'radiusX': 4, 'radiusY': 4, 'force': 1}]
        self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': pts})

    def glisser(self, x0, y0, x1, y1, steps=12, ms=16, garder=False):
        self._t('touchStart', x0, y0)
        for i in range(1, steps + 1):
            self.p.wait_for_timeout(ms)
            self._t('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
        if not garder:
            self.p.wait_for_timeout(ms)
            self._t('touchEnd')

    def lever(self):
        self._t('touchEnd')

    def appui_long(self, x, y, ms=800):
        self._t('touchStart', x, y)
        self.p.wait_for_timeout(ms)
        self._t('touchEnd')


def centre(p, sel):
    p.locator(sel).first.scroll_into_view_if_needed()
    p.wait_for_timeout(150)
    r = p.locator(sel).first.bounding_box()
    assert r, f'introuvable : {sel}'
    return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2, r


@test('gestes : glisser une créature du combat (dégâts puis annuler, soins), MJ au téléphone', real=True)
def t_glisser_creature(b):
    cN, pN, cid = open_as(b, 'noah', lang='en', touch=True)
    B = f'/api/campaigns/{cid}'
    try:
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Swipe test', 'combatants': [{'kind': 'npc', 'name': 'Bandit', 'init': 12, 'hp': 20, 'ac': 12}]})
        assert cb['status'] == 201, cb
        bid = next(x['id'] for x in api(pN, 'GET', f'{B}/combat')['body']['current']['order'] if x['name'] == 'Bandit')
        hp = lambda: next(x for x in api(pN, 'GET', f'{B}/combat')['body']['current']['order'] if x['id'] == bid)['hp']['current']  # noqa: E731
        go(pN, f'#/c/{cid}/combat')
        row = f'li.so-cb[data-sel="combattant:{bid}"]'
        pN.wait_for_selector(f'{row}[data-glisse-g="cb-glisse-dmg"][data-glisse-d="cb-glisse-heal"]', timeout=8000)
        settle(pN, 300)
        x, y, r = centre(pN, row)
        d = Doigt(cN, pN)
        # vers la gauche : la ligne suit, la bande « Damage » est découverte ; relâché au-delà du seuil : le pavé des PV
        d.glisser(x + 60, y, x - 90, y, garder=True)
        settle(pN, 60)
        bande = pN.evaluate("(() => { const b = document.querySelector('.gp-bande'); return b && { t: b.textContent.trim(), cote: b.dataset.cote, pret: b.classList.contains('pret'), w: b.getBoundingClientRect().width } })()")
        assert bande and bande['cote'] == 'g' and 'Damage' in bande['t'] and bande['pret'] and bande['w'] > 60, bande
        tx = pN.evaluate(f"getComputedStyle(document.querySelector('{row}')).transform")
        assert tx not in ('none', ''), 'la ligne suit le doigt'
        shot(pN, 'gp-glisser-creature')
        d.lever()
        pN.wait_for_selector('dialog.sheet[open] [data-hp-amount]', timeout=5000)
        assert pN.evaluate("document.querySelector('dialog.sheet[open] .hp-modes input[value=\"damage\"]')?.checked") is True
        pN.fill('dialog.sheet[open] [data-hp-amount]', '5')
        pN.click('dialog.sheet[open] [data-ok]')
        pN.wait_for_function(f"(() => {{ const r = document.querySelector('{row}'); return r && /15/.test(r.textContent) }})()", timeout=8000)
        assert hp() == 15
        settle(pN, 500)
        assert not pN.query_selector('.gp-bande'), 'la bande disparaît'
        # annuler : appui long sur la ligne → menu (feuille du bas) → « Undo: … » (pile commune)
        x, y, r = centre(pN, row)
        d.appui_long(x - 40, y)
        pN.wait_for_selector('dialog.sheet[open] .gp-menu [data-gp-i]', timeout=5000)
        labels = pN.eval_on_selector_all('dialog.sheet[open] .gp-menu [data-gp-i]', 'els => els.map((e) => e.textContent.trim())')
        assert 'Damage' in labels and 'Heal' in labels, labels
        undo = [l for l in labels if l.startswith('Undo')]
        assert undo, labels
        shot(pN, 'gp-menu-creature')
        pN.click(f'dialog.sheet[open] .gp-menu [data-gp-i]:has-text("{undo[0]}")')
        pN.wait_for_function(f"(() => {{ const r = document.querySelector('{row}'); return r && /20/.test(r.textContent) }})()", timeout=8000)
        assert hp() == 20, 'annulé : PV rétablis'
        # vers la droite : le pavé s'ouvre sur les soins ; fermé sans rien changer
        settle(pN, 400)
        x, y, r = centre(pN, row)
        d.glisser(x - 60, y, x + 100, y)
        pN.wait_for_selector('dialog.sheet[open] [data-hp-amount]', timeout=5000)
        assert pN.evaluate("document.querySelector('dialog.sheet[open] .hp-modes input[value=\"heal\"]')?.checked") is True
        pN.keyboard.press('Escape')
        settle(pN, 300)
        # un défilement vertical sur la ligne ne lance rien
        d.glisser(x, y + 10, x + 6, y - 120)
        settle(pN, 400)
        assert not pN.query_selector('dialog.sheet[open]'), 'défilement : aucun geste'
        assert hp() == 20
        clean(pN)
        assert not pN.errors, pN.errors
    finally:
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cN.close()


@test('gestes : appui long sur une page du wiki (menu, publier au groupe) et tirer pour actualiser, au téléphone', real=True)
def t_appui_long_wiki(b):
    cJ, pJ, cid = open_as(b, 'julien', touch=True)
    B = f'/api/campaigns/{cid}'
    try:
        e = api(pJ, 'POST', f'{B}/entries', {'type': 'place', 'title': 'Le grand chêne', 'body': 'Un trésor y serait enterré.', 'visibility': 'private'})['body']
        go(pJ, f'#/c/{cid}/wiki')
        card = f'li[data-key="e-{e["id"]}"]'
        pJ.wait_for_selector(card, timeout=8000)
        settle(pJ, 300)
        x, y, r = centre(pJ, card)
        d = Doigt(cJ, pJ)
        d.appui_long(x, y)
        pJ.wait_for_selector('dialog.sheet[open] .gp-menu [data-gp-i]', timeout=5000)
        assert '#/c/' in pJ.evaluate('location.hash') and '/wiki/' not in pJ.evaluate('location.hash'), 'le doigt levé n’ouvre pas la page'
        labels = pJ.eval_on_selector_all('dialog.sheet[open] .gp-menu [data-gp-i]', 'els => els.map((e) => e.textContent.trim())')
        assert labels[:1] == ['Publier au groupe'] and 'Ouvrir' in labels and 'Copier le lien' in labels and 'Ouvrir dans une autre fenêtre' in labels, labels
        assert 'Ouvrir à côté' not in labels, 'pas de panneau latéral au téléphone'
        # le titre de la feuille est le nom de la carte (pas tout son texte)
        assert pJ.get_attribute('dialog.sheet[open] .gp-menu', 'aria-label') == 'Actions : Le grand chêne', pJ.get_attribute('dialog.sheet[open] .gp-menu', 'aria-label')
        shot(pJ, 'gp-menu-wiki')
        pJ.click('dialog.sheet[open] .gp-menu [data-gp-i]:has-text("Publier au groupe")')
        # première publication : la confirmation commune
        try:
            pJ.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=2500)
            pJ.click('dialog.sheet[open] [data-ok]')
        except Exception:  # noqa: BLE001 — déjà accordée sur cet appareil
            pass
        pJ.wait_for_function(f"(async () => (await (await fetch('{B}/entries/{e['id']}', {{ credentials: 'same-origin' }})).json()).visibility === 'group')()", timeout=8000)
        # rien n'a été publié par un autre geste : le menu d'une page déjà publiée n'offre plus « Publier au groupe »
        settle(pJ, 600)
        x, y, r = centre(pJ, card)
        d.appui_long(x, y)
        pJ.wait_for_selector('dialog.sheet[open] .gp-menu [data-gp-i]', timeout=5000)
        labels = pJ.eval_on_selector_all('dialog.sheet[open] .gp-menu [data-gp-i]', 'els => els.map((e) => e.textContent.trim())')
        assert 'Publier au groupe' not in labels, labels
        assert any(l.startswith('Annuler') for l in labels), labels
        pJ.keyboard.press('Escape')
        settle(pJ, 400)
        # tirer pour actualiser : relit les données de l'écran une fois chacune (le store ne double pas une lecture)
        pJ.evaluate('window.scrollTo(0, 0)')
        settle(pJ, 200)
        assert pJ.evaluate('scrollY') == 0
        reqs = []
        pJ.on('request', lambda rq: reqs.append(rq.url) if '/api/campaigns/' in rq.url and rq.method == 'GET' else None)
        y0 = pJ.locator('#view').bounding_box()['y'] + 40
        d.glisser(195, y0, 200, y0 + 260, steps=16, garder=True)
        settle(pJ, 60)
        ind = pJ.evaluate("(() => { const e = document.querySelector('.gp-tirer'); return e && { t: e.textContent.trim(), pret: e.classList.contains('pret') } })()")
        assert ind and ind['pret'] and 'Relâche' in ind['t'], ind
        shot(pJ, 'gp-tirer')
        d.lever()
        pJ.wait_for_function("document.getElementById('sr-live')?.textContent.includes('Écran actualisé')", timeout=8000)
        lus = [u.split('?')[0] for u in reqs]
        assert lus, 'des données ont été relues'
        assert len(lus) == len(set(lus)), f'aucune lecture en double : {lus}'
        settle(pJ, 400)
        assert not pJ.query_selector('.gp-tirer'), 'l’indicateur disparaît'
        # tiré depuis l'en-tête (intégration du lot 3) : la palette (UX1) s'ouvre et l'écran n'est pas actualisé en plus
        pJ.evaluate("document.getElementById('sr-live').textContent = ''")
        reqs.clear()
        yt = pJ.locator('#top').bounding_box()['y'] + 12
        d.glisser(195, yt, 200, yt + 260, steps=16, garder=True)
        settle(pJ, 60)
        d.lever()
        pJ.wait_for_selector('dialog.sheet[open] #pal-q', timeout=8000)
        settle(pJ, 500)
        assert 'Écran actualisé' not in (pJ.evaluate("document.getElementById('sr-live')?.textContent") or ''), 'pas d’actualisation en plus de la palette'
        pJ.keyboard.press('Escape')
        settle(pJ, 400)
        # l'aide du guide (clé « gestes ») : lien profond vers la section
        go(pJ, f'#/c/{cid}/aide/joueur/gestes')
        pJ.wait_for_selector('[id^="aide-s-gestes"]', timeout=8000)
        sec = pJ.inner_text('[id^="aide-s-gestes"]')
        assert 'Gestes, menu et pages à côté' in sec and 'Glisser une ligne' in sec, sec[:200]
        clean(pJ)
        assert not pJ.errors, pJ.errors
    finally:
        cJ.close()


@test('panneau latéral : clic droit au PC, page du wiki et règle à côté de la fiche, deux onglets, Échap, état gardé', real=True)
def t_panneau(b):
    cJ, pJ, cid = open_as(b, 'julien', w=1366, h=900)
    B = f'/api/campaigns/{cid}'
    try:
        pJ.evaluate("window.__GDG.prefs.setUserPrefs({ panneau: null })")
        e = api(pJ, 'POST', f'{B}/entries', {'type': 'npc', 'title': 'Aubergiste Brunehaut', 'body': 'Tient le Sanglier Fendu.', 'visibility': 'private'})['body']
        tobin = next(c['id'] for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        go(pJ, f'#/c/{cid}/wiki')
        card = f'li[data-key="e-{e["id"]}"]'
        pJ.wait_for_selector(card, timeout=8000)
        settle(pJ, 300)
        # clic droit : menu posé au point du clic, focus sur la première entrée
        x, y, r = centre(pJ, card)
        pJ.mouse.click(x, y, button='right')
        pJ.wait_for_selector('.gp-menu-p [data-gp-i]', timeout=4000)
        m = pJ.locator('.gp-menu-p').bounding_box()
        assert abs(m['x'] - x) < 30 and abs(m['y'] - y) < 40, (m, x, y)
        labels = pJ.eval_on_selector_all('.gp-menu-p [data-gp-i]', 'els => els.map((e) => e.textContent.trim())')
        assert 'Ouvrir à côté' in labels and 'Publier au groupe' in labels, labels
        assert pJ.evaluate("document.activeElement?.matches('.gp-menu-p [data-gp-i]')"), 'focus dans le menu'
        assert pJ.inner_text('.gp-menu-p .gp-menu-t') == 'Aubergiste Brunehaut', pJ.inner_text('.gp-menu-p .gp-menu-t')
        shot(pJ, 'gp-clic-droit')
        pJ.keyboard.press('Escape')
        assert not pJ.query_selector('.gp-menu-p'), 'Échap ferme le menu'
        # Maj+clic droit : menu du navigateur gardé (rien de notre côté)
        pJ.keyboard.down('Shift'); pJ.mouse.click(x, y, button='right'); pJ.keyboard.up('Shift')
        settle(pJ, 150)
        assert not pJ.query_selector('.gp-menu-p')
        pJ.mouse.click(x, y, button='right')
        pJ.click('.gp-menu-p [data-gp-i]:has-text("Ouvrir à côté")')
        pJ.wait_for_selector('#panneau-gp:not([hidden]) iframe.gp-pn-cadre:not(.gp-pn-charge)', timeout=15000)
        assert pJ.evaluate("document.documentElement.classList.contains('gp-pn-ouvert')")
        fr = pJ.frame_locator('#panneau-gp iframe')
        fr.locator('#view h1').first.wait_for(timeout=10000)
        assert 'Aubergiste Brunehaut' in fr.locator('#view h1').first.inner_text()
        frame = pJ.frame(url=lambda u: 'panneau=1' in u)
        assert frame.evaluate("document.documentElement.classList.contains('gp-enfant')")
        assert frame.evaluate("getComputedStyle(document.querySelector('.rail')).display") == 'none', 'le cadre n’a pas la coquille'
        assert frame.evaluate("getComputedStyle(document.querySelector('.top')).display") == 'none'
        # la page laisse la place au panneau
        app_r = pJ.evaluate("document.querySelector('.app').getBoundingClientRect().right")
        pn_l = pJ.evaluate("document.getElementById('panneau-gp').getBoundingClientRect().left")
        assert app_r <= pn_l + 1, (app_r, pn_l)
        # la fiche, et une règle à côté (Maj+Entrée de la palette : même fonction exportée)
        go(pJ, f'#/c/{cid}/fiche/{tobin}')
        pJ.wait_for_selector('#panneau-gp:not([hidden])', timeout=5000)
        ok = pJ.evaluate("window.__GDG.gp.ouvrirPanneau({ type: 'rule', kind: 'sort', id: 'acid-arrow' })")
        assert ok is True
        pJ.wait_for_function("document.querySelectorAll('#panneau-gp .gp-pn-t').length === 2", timeout=5000)
        pJ.wait_for_function("document.querySelector('#panneau-gp .gp-pn-t[aria-selected=\"true\"]')?.dataset.k.endsWith('/rule/sort:acid-arrow')", timeout=5000)
        frame = pJ.frame(url=lambda u: 'panneau=1' in u)
        pJ.wait_for_function("(() => { const f = document.querySelector('#panneau-gp iframe'); try { return f.contentWindow.location.hash.includes('/regles/sort/acid-arrow') } catch (e) { return false } })()", timeout=10000)
        assert '/fiche/' in pJ.evaluate('location.hash'), 'la fiche reste affichée'
        # l'onglet prend le nom de la règle ouverte (le détail), pas le titre de l'écran des règles
        pJ.wait_for_function("document.querySelector('#panneau-gp .gp-pn-t[aria-selected=\"true\"]')?.textContent.includes('Acid Arrow')", timeout=8000)
        settle(pJ, 800)
        shot(pJ, 'gp-panneau-deux-onglets')
        # onglets au clavier : flèche gauche → la page du wiki
        pJ.focus('#panneau-gp .gp-pn-t[aria-selected="true"]')
        pJ.keyboard.press('ArrowLeft')
        pJ.wait_for_function("(() => { const f = document.querySelector('#panneau-gp iframe'); try { return f.contentWindow.location.hash.includes('/wiki/') } catch (e) { return false } })()", timeout=8000)
        # largeur au clavier (poignée) : flèche gauche = plus large, gardée dans les réglages
        l0 = pJ.evaluate("document.getElementById('panneau-gp').getBoundingClientRect().width")
        pJ.focus('#panneau-gp .gp-pn-poignee')
        pJ.keyboard.press('Shift+ArrowLeft')
        settle(pJ, 200)
        l1 = pJ.evaluate("document.getElementById('panneau-gp').getBoundingClientRect().width")
        assert l1 > l0 + 40, (l0, l1)
        # Échap (focus dans la page) : le panneau se ferme, le focus revient dans la page
        pJ.focus('#view')
        pJ.keyboard.press('Escape')
        pJ.wait_for_function("!document.documentElement.classList.contains('gp-pn-ouvert')", timeout=4000)
        assert pJ.evaluate("document.getElementById('panneau-gp').hidden")
        st = pJ.evaluate("window.__GDG.prefs.userPrefs().panneau")
        assert st['ouvert'] is False and len(st['onglets']) == 2 and st['largeur'] >= l1 - 2, st
        # gardé sur le compte (serveur), nettoyé
        srv = api(pJ, 'GET', '/api/me')['body']
        srv = (srv.get('user') or srv)['prefs']['panneau']
        assert srv['ouvert'] is False and [o['type'] for o in srv['onglets']] == ['entry', 'rule'], srv
        # rouvert puis page rechargée : le panneau revient tel quel
        pJ.evaluate(f"window.__GDG.gp.ouvrirPanneau({{ type: 'npc', id: '{e['id']}' }})")
        pJ.wait_for_selector('#panneau-gp:not([hidden])', timeout=5000)
        settle(pJ, 1200)
        pJ.reload()
        pJ.wait_for_selector('body.ready', timeout=15000)
        pJ.wait_for_selector('#panneau-gp:not([hidden]) iframe', timeout=15000)
        assert pJ.evaluate("document.querySelectorAll('#panneau-gp .gp-pn-t').length") == 2
        # Échap depuis le cadre lui-même ferme aussi le panneau
        pJ.wait_for_selector('#panneau-gp iframe.gp-pn-cadre:not(.gp-pn-charge)', timeout=15000)
        frame = pJ.frame(url=lambda u: 'panneau=1' in u)
        frame.evaluate("document.getElementById('view').focus()")
        frame.press('#view', 'Escape')
        pJ.wait_for_function("!document.documentElement.classList.contains('gp-pn-ouvert')", timeout=4000)
        # écran plus étroit que 1180 px : « Ouvrir à côté » n'est plus proposé, ouvrirPanneau mène à l'écran visé
        pJ.set_viewport_size({'width': 1000, 'height': 800})
        settle(pJ, 300)
        ok = pJ.evaluate(f"window.__GDG.gp.ouvrirPanneau({{ type: 'npc', id: '{e['id']}' }})")
        assert ok is False
        pJ.wait_for_function(f"location.hash.includes('/wiki/{e['id']}')", timeout=5000)
        clean(pJ)
        assert not pJ.errors, pJ.errors
    finally:
        try:
            pJ.evaluate("window.__GDG.prefs.setUserPrefs({ panneau: null })")
            settle(pJ, 300)
        except Exception:  # noqa: BLE001
            pass
        cJ.close()


@test('fenêtres : deux pages du même navigateur synchronisées (campagne, réglage), sans écho', real=True)
def t_fenetres(b):
    cJ, pA, cid = open_as(b, 'julien', w=1366, h=900)
    try:
        c2 = api(pA, 'POST', '/api/campaigns', {'name': 'Seconde table'})
        assert c2['status'] in (200, 201), c2
        cid2 = c2['body']['id']
        pB = cJ.new_page()
        pB.errors = []
        pB.on('console', lambda m: pB.errors.append(m.text) if m.type == 'error' else None)
        url = pA.url.split('#')[0]
        pB.goto(f'{url}#/c/{cid}/wiki')
        pB.wait_for_selector('body.ready', timeout=15000)
        pB.wait_for_function("window.__GDG && window.__GDG.gp && window.__GDG.gp.etatFenetres().canal", timeout=10000)
        go(pA, f'#/c/{cid}/wiki')
        settle(pB, 500)
        # changer de campagne dans A : B suit (même écran, nouvelle campagne)
        go(pA, f'#/c/{cid2}/wiki')
        pB.wait_for_function(f"location.hash.startsWith('#/c/{cid2}/wiki')", timeout=8000)
        settle(pB, 600)
        # B a suivi sans rediffuser : A n'a reçu aucun message « campagne » (pas d'écho, pas de va-et-vient)
        recusA = pA.evaluate("window.__GDG.gp.etatFenetres().recus.filter((m) => m.t === 'campagne').length")
        assert recusA == 0, recusA
        assert pA.evaluate('location.hash').startswith(f'#/c/{cid2}/wiki')
        # un réglage du compte changé dans B (taille du texte) : A le relit
        pB.evaluate("window.__GDG.prefs.setUserPrefs({ textSize: 'l' })")
        pA.wait_for_function("document.documentElement.dataset.text === 'l'", timeout=6000)
        pB.evaluate("window.__GDG.prefs.setUserPrefs({ textSize: 'm' })")
        pA.wait_for_function("!document.documentElement.dataset.text", timeout=6000)
        # retour à la première campagne depuis B : A suit
        go(pB, f'#/c/{cid}/wiki')
        pA.wait_for_function(f"location.hash.startsWith('#/c/{cid}/wiki')", timeout=8000)
        shot(pA, 'gp-fenetres')
        clean(pA)
        pB.errors[:] = [e for e in pB.errors if ROUGE not in e and 'fonts.g' not in e]
        assert not pA.errors and not pB.errors, (pA.errors, pB.errors)
    finally:
        cJ.close()


@test('gestes : une ligne du sac, une notification (marquer lue puis annuler), glisser entre onglets, au téléphone', real=True)
def t_sac_notif_onglets(b):
    cN, pN, cid = open_as(b, 'noah', lang='en', w=1366, h=900)
    cJ, pJ, _ = open_as(b, 'julien', touch=True)
    B = f'/api/campaigns/{cid}'
    try:
        d = Doigt(cJ, pJ)
        # ---- sac : glisser vers la droite = « Utiliser 1 » (la quantité baisse, le message propose « Annuler »)
        go(pJ, f'#/c/{cid}/sac')
        pJ.wait_for_selector('li.esp-item[data-glisse-d="sac-use"]', timeout=8000)
        settle(pJ, 300)
        # un objet en plusieurs exemplaires (à 0, une ligne peut quitter la liste)
        key = pJ.evaluate("Array.from(document.querySelectorAll('li.esp-item[data-glisse-d=\"sac-use\"]')).find((li) => Number((li.querySelector('.esp-qty')?.textContent || '').replace('×', '')) > 1)?.dataset.key")
        if not key:
            c = next(c['id'] for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
            api(pJ, 'POST', f'{B}/characters/{c}/actions', {'action': 'itemAdd', 'args': {'name': 'Torche', 'qty': 5}})
            settle(pJ, 800)
            key = pJ.evaluate("Array.from(document.querySelectorAll('li.esp-item[data-glisse-d=\"sac-use\"]')).find((li) => Number((li.querySelector('.esp-qty')?.textContent || '').replace('×', '')) > 1)?.dataset.key")
        assert key, 'un objet en plusieurs exemplaires'
        row = f'li.esp-item[data-key="{key}"]'
        q0 = int(pJ.inner_text(f'{row} .esp-qty').strip('×'))
        x, y, r = centre(pJ, row)
        d.glisser(x - 80, y, x + 80, y)
        pJ.wait_for_function(f"(() => {{ const q = document.querySelector('{row} .esp-qty'); return q && q.textContent.replace('×', '') === '{q0 - 1}' }})()", timeout=8000)
        undo = pJ.locator('#toasts .toast button:has-text("Annuler")').last
        undo.wait_for(timeout=4000)
        settle(pJ, 300)  # la réponse du serveur (l'action à annuler) est arrivée
        undo.click()
        try:
            pJ.wait_for_function(f"(() => {{ const q = document.querySelector('{row} .esp-qty'); return q && q.textContent.replace('×', '') === '{q0}' }})()", timeout=8000)
        except Exception:
            raise AssertionError(f"annuler : {pJ.inner_text(row + ' .esp-qty')} au lieu de {q0} ; messages : {pJ.evaluate('Array.from(document.querySelectorAll(&quot;#toasts .toast&quot;)).map((t) => t.textContent)'.replace('&quot;', chr(34)))}")
        # la ligne a aussi « Retirer » vers la gauche (avec sa confirmation : on renonce)
        settle(pJ, 300)
        x, y, r = centre(pJ, row)
        d.glisser(x + 80, y, x - 90, y)
        pJ.wait_for_selector('dialog.sheet[open]', timeout=4000)
        pJ.keyboard.press('Escape')
        settle(pJ, 400)
        assert pJ.query_selector(row), 'rien n’est retiré sans confirmation'
        # ---- glisser entre onglets (Mon espace) : vers la gauche → l'onglet suivant
        pJ.evaluate('window.scrollTo(0, 0)')
        settle(pJ, 200)
        h0 = pJ.evaluate('location.hash')
        hb = pJ.locator('#view h1').first.bounding_box()
        d.glisser(330, hb['y'] + hb['height'] / 2, 90, hb['y'] + hb['height'] / 2 + 6, steps=10)
        pJ.wait_for_function(f"location.hash !== {json.dumps(h0)}", timeout=5000)
        assert '/carnet' in pJ.evaluate('location.hash'), pJ.evaluate('location.hash')
        pJ.wait_for_function("document.getElementById('sr-live')?.textContent.includes('Onglet')", timeout=4000)
        # ---- notification : Noah mentionne Julien ; glisser la notification vers la droite = lue ; « Annuler » = non lue
        api(pN, 'POST', f'{B}/entries', {'type': 'note', 'title': 'Pour Julien', 'body': 'Merci @julien pour la carte', 'visibility': 'group'})
        unread = lambda: api(pJ, 'GET', f'/api/notifications?campaign={cid}')['body']['unread']  # noqa: E731
        n0 = unread()
        assert n0 >= 1
        pJ.click('#top [data-a="so-notif-open"]')
        pJ.wait_for_selector('dialog.sheet[open] li[data-glisse-d="so-notif-lue"]', state='attached', timeout=8000)
        # en jeu (session en cours dans les données), les notifications non urgentes sont repliées « jusqu'à la pause »
        if pJ.query_selector('dialog.sheet[open] details.sv-held:not([open])'):
            pJ.click('dialog.sheet[open] details.sv-held > summary')
        pJ.wait_for_selector('dialog.sheet[open] li[data-glisse-d="so-notif-lue"]', timeout=4000)
        settle(pJ, 400)
        nid = pJ.get_attribute('dialog.sheet[open] li[data-glisse-d="so-notif-lue"] >> nth=0', 'data-id')
        x, y, r = centre(pJ, f'dialog.sheet[open] li[data-id="{nid}"]')
        d.glisser(x - 100, y, x + 90, y)
        pJ.wait_for_function(f"!document.querySelector('dialog.sheet[open] li[data-id=\"{nid}\"][data-glisse-d]')", timeout=8000)
        assert unread() == n0 - 1
        shot(pJ, 'gp-notif-lue')
        # la feuille est modale (le message éphémère est dessous) : la ligne garde son propre « Annuler »
        pJ.click(f'dialog.sheet[open] li[data-key="{nid}"] [data-a="so-notif-unread"]')
        pJ.wait_for_function(f"!!document.querySelector('dialog.sheet[open] li[data-id=\"{nid}\"][data-glisse-d]')", timeout=8000)
        assert unread() == n0, 'annulé : de nouveau non lue'
        clean(pJ); clean(pN)
        assert not pJ.errors, pJ.errors
    finally:
        cJ.close(); cN.close()


# Captures du chantier (planche), seulement à la demande : GDG_CAPTURES=<dossier> python3 test/e2e/run.py "captures : gestes"
# --real --isolated. Deux familles de thèmes (Registre clair, Forge sombre) à 390, 1024 et 1366 px.
CAPTURES = os.environ.get('GDG_CAPTURES')
if CAPTURES:
    @test('captures : gestes et panneau, 390/1024/1366 px, Registre et Forge', real=True)
    def t_captures(b):
        os.makedirs(CAPTURES, exist_ok=True)
        files = []

        def garder(p, nom):
            f = shot(p, nom)
            shutil.copy(f, os.path.join(CAPTURES, nom + '.png'))
            files.append(f)

        cN, pN, cid = open_as(b, 'noah', touch=True)
        B = f'/api/campaigns/{cid}'
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        api(pN, 'POST', f'{B}/combats', {'name': 'Captures', 'combatants': [{'kind': 'npc', 'name': 'Bandit', 'init': 12, 'hp': 20, 'ac': 12}, {'kind': 'npc', 'name': 'Loup', 'init': 9, 'hp': 11, 'ac': 13}]})
        bid = next(x['id'] for x in api(pN, 'GET', f'{B}/combat')['body']['current']['order'] if x['name'] == 'Bandit')
        cJ, pJ, _ = open_as(b, 'julien', touch=True)
        e = api(pJ, 'POST', f'{B}/entries', {'type': 'place', 'title': 'Le grand chêne', 'body': 'Un trésor y serait enterré.', 'visibility': 'private'})['body']
        cP, pP, _ = open_as(b, 'julien', w=1366, h=900)
        tobin = next(c['id'] for c in api(pP, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        try:
            for theme in ('registre', 'forge'):
                # 390, tactile : ligne d'une créature à mi-glisser (bande « Dégâts »), relâchée en arrière (rien ne se passe)
                set_prefs(pN, theme=theme)
                go(pN, f'#/c/{cid}/combat')
                row = f'li.so-cb[data-sel="combattant:{bid}"]'
                pN.wait_for_selector(row, timeout=8000)
                settle(pN, 400)
                x, y, r = centre(pN, row)
                d = Doigt(cN, pN)
                d.glisser(x + 60, y, x - 90, y, garder=True)
                settle(pN, 120)
                garder(pN, f'gp-{theme}-390-glisser')
                d._t('touchMove', x + 60, y)
                settle(pN, 60)
                d.lever()
                settle(pN, 500)
                if pN.query_selector('dialog.sheet[open]'):
                    pN.keyboard.press('Escape')
                    settle(pN, 300)
                # 390, tactile : appui long sur une page du wiki (feuille du bas), tirer pour actualiser
                set_prefs(pJ, theme=theme)
                go(pJ, f'#/c/{cid}/wiki')
                card = f'li[data-key="e-{e["id"]}"]'
                pJ.wait_for_selector(card, timeout=8000)
                settle(pJ, 400)
                x, y, r = centre(pJ, card)
                dj = Doigt(cJ, pJ)
                dj.appui_long(x, y)
                pJ.wait_for_selector('dialog.sheet[open] .gp-menu [data-gp-i]', timeout=5000)
                settle(pJ, 500)
                garder(pJ, f'gp-{theme}-390-menu')
                pJ.keyboard.press('Escape')
                settle(pJ, 400)
                pJ.evaluate('window.scrollTo(0, 0)')
                settle(pJ, 200)
                y0 = pJ.locator('#view').bounding_box()['y'] + 40
                dj.glisser(195, y0, 200, y0 + 260, steps=16, garder=True)
                settle(pJ, 120)
                garder(pJ, f'gp-{theme}-390-tirer')
                dj._t('touchMove', 200, y0)
                settle(pJ, 60)
                dj.lever()
                settle(pJ, 600)
                # 1024 (souris, pas de panneau sous 1180 px) : clic droit sur une carte du wiki, menu au point du clic
                set_prefs(pP, theme=theme, panneau=None)
                pP.set_viewport_size({'width': 1024, 'height': 768})
                go(pP, f'#/c/{cid}/wiki')
                pP.wait_for_selector(card, timeout=8000)
                settle(pP, 400)
                x, y, r = centre(pP, card)
                pP.mouse.click(x, y, button='right')
                pP.wait_for_selector('.gp-menu-p [data-gp-i]', timeout=4000)
                settle(pP, 300)
                garder(pP, f'gp-{theme}-1024-clic-droit')
                pP.keyboard.press('Escape')
                # 1366 : clic droit (« Ouvrir à côté »), puis la fiche avec la page et une règle à côté (deux onglets)
                pP.set_viewport_size({'width': 1366, 'height': 900})
                settle(pP, 400)
                x, y, r = centre(pP, card)
                pP.mouse.click(x, y, button='right')
                pP.wait_for_selector('.gp-menu-p [data-gp-i]', timeout=4000)
                settle(pP, 300)
                garder(pP, f'gp-{theme}-1366-clic-droit')
                pP.click('.gp-menu-p [data-gp-i]:has-text("Ouvrir à côté")')
                pP.wait_for_selector('#panneau-gp:not([hidden]) iframe.gp-pn-cadre:not(.gp-pn-charge)', timeout=15000)
                go(pP, f'#/c/{cid}/fiche/{tobin}')
                pP.evaluate("window.__GDG.gp.ouvrirPanneau({ type: 'rule', kind: 'sort', id: 'acid-arrow' })")
                pP.wait_for_function("(() => { const f = document.querySelector('#panneau-gp iframe'); try { return f.contentWindow.location.hash.includes('/regles/sort/acid-arrow') } catch (e) { return false } })()", timeout=10000)
                settle(pP, 1500)
                garder(pP, f'gp-{theme}-1366-panneau')
                pP.evaluate("window.__GDG.prefs.setUserPrefs({ panneau: null })")
                pP.reload()
                pP.wait_for_selector('body.ready', timeout=15000)
                settle(pP, 600)
            out = contact_sheet(files, 'planche_gestes_panneaux', cols=6, width=300)
            from PIL import Image
            Image.open(out).convert('RGB').save(os.path.join(CAPTURES, 'planche-gestes-panneaux.jpg'), quality=82)
        finally:
            for p in (pN, pJ, pP):
                try:
                    set_prefs(p, theme='registre')
                except Exception:  # noqa: BLE001
                    pass
            cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
            if cur:
                api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
            cN.close(); cJ.close(); cP.close()
