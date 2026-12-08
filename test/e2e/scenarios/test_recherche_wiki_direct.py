# -*- coding: utf-8 -*-
"""Chantier « recherche-wiki-direct » (3.1, lot 6) contre le VRAI serveur (run.py --real).
Captures avant/après seulement à la demande : GDG_CAPTURES=<dossier> python3 test/e2e/run.py "captures : recherche"
--real --isolated (Registre clair et Forge sombre ; 390, 1366 et 1920×1080)."""
import json
import os
import shutil
from lib import test, new_page, login, settle, go, shot, set_prefs

ROUGE = 'status of 401'


def clean(p):
    p.errors[:] = [e for e in p.errors if ROUGE not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', touch=False):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch, reduced=True)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def chercher(p, cid, q, ms=900):
    go(p, f'#/c/{cid}/recherche')
    p.wait_for_selector('#wk-sq', timeout=8000)
    p.fill('#wk-sq', q)
    settle(p, ms)


def resultats(p):
    return p.evaluate("[...document.querySelectorAll('#wk-slist .wk-sr .t')].map((x) => x.innerText)")


def etat(p):
    """Pour un message d'échec : adresse, saisie et texte de l'écran."""
    return p.evaluate("[location.hash, document.getElementById('wk-sq')?.value, document.getElementById('view')?.innerText.slice(0, 900)]")


def attendre(p, js, arg=None, timeout=8000):
    try:
        p.wait_for_function(js, arg=arg, timeout=timeout)
    except Exception as e:
        raise AssertionError(f'{js[:120]} ({arg}) : {etat(p)}') from e


def attendre_resultat(p, texte, timeout=8000):
    attendre(p, "(t) => [...document.querySelectorAll('#wk-slist .wk-sr')].some((x) => x.innerText.includes(t)) && !document.querySelector('#wk-slist.rwd-busy')", texte, timeout)


@test('recherche instantanée : « dragn » trouve le dragon (passage surligné), note privée introuvable, palette dès la 1re lettre', real=True)
def t_recherche(b):
    cJ, pJ, cid = open_as(b, 'julien', w=1366, h=900)
    cR, pR, _ = open_as(b, 'remy', w=390, h=844)
    B = f'/api/campaigns/{cid}'
    try:
        d = api(pJ, 'POST', f'{B}/entries', {'type': 'creature', 'title': 'Le dragon rouge du Mont Brûlé', 'visibility': 'group',
                                             'body': 'Il dort depuis cent ans sur un tas d’or, au fond de la caverne des Soupirs.'})
        assert d['status'] == 201, d
        n = api(pJ, 'POST', f'{B}/entries', {'type': 'note', 'title': 'Mes soupçons', 'visibility': 'private', 'body': 'Zorglubio est un traître.'})
        assert n['status'] == 201, n
        # Rémy (téléphone) : une faute de frappe, le dragon est trouvé, le mot surligné, « approchant » signalé
        chercher(pR, cid, 'dragn', ms=200)
        attendre_resultat(pR, 'dragon rouge')
        marks = pR.evaluate("[...document.querySelectorAll('#wk-slist .wk-sr .t mark')].map((m) => m.innerText.toLowerCase())")
        assert 'dragon' in marks, marks
        assert pR.locator('[data-key="approx"]').count() == 1
        # dans le texte : un extrait surligné
        chercher(pR, cid, 'caverne soupirs', ms=200)
        attendre_resultat(pR, 'dragon rouge')
        ex = pR.inner_text('#wk-slist .rwd-ex')
        assert 'caverne' in ex and 'Soupirs' in ex, ex
        marks = pR.evaluate("[...document.querySelectorAll('#wk-slist .wk-sr')].filter((x) => x.innerText.includes('dragon rouge')).flatMap((x) => [...x.querySelectorAll('.rwd-ex mark')].map((m) => m.innerText))")
        assert marks == ['caverne', 'Soupirs'], marks
        # la note privée de Julien : introuvable pour Rémy, même avec une faute ; trouvée par Julien
        for q in ('zorglubio', 'zorglubo', 'soupcons'):
            chercher(pR, cid, q, ms=900)
            assert 'Zorglubio' not in pR.inner_text('#view') and 'Mes soupçons' not in pR.inner_text('#view'), q
        chercher(pJ, cid, 'zorglubo', ms=200)
        attendre_resultat(pJ, 'Mes soupçons')
        # une lettre : déjà des résultats (titres) ; la saisie suivante remplace la précédente
        go(pJ, f'#/c/{cid}/recherche')
        pJ.fill('#wk-sq', '')
        pJ.type('#wk-sq', 'drag', delay=30)
        attendre_resultat(pJ, 'dragon rouge')
        assert pJ.input_value('#wk-sq') == 'drag'
        # palette Ctrl+K : dès la première lettre, groupe « Chercher »
        go(pJ, f'#/c/{cid}/wiki')
        pJ.keyboard.press('Control+k')
        pJ.wait_for_selector('dialog.pal-sheet[open] input', timeout=6000)
        pJ.keyboard.type('d')
        attendre(pJ, "document.querySelectorAll('dialog.pal-sheet[open] .pal-o .pal-r').length > 0")
        assert pJ.locator('#pal-g-search').count() == 1
        pJ.keyboard.type('rag', delay=40)
        attendre(pJ, "[...document.querySelectorAll('dialog.pal-sheet[open] .pal-o')].some((o) => o.innerText.includes('dragon rouge'))")
        pJ.keyboard.press('Escape')
        for p in (pJ, pR):
            clean(p)
            assert not p.errors, p.errors
    finally:
        cJ.close(); cR.close()


@test('recherche : chercher dans une session (depuis l’écran de session), filtres auteur et type, retour « partout »', real=True)
def t_recherche_soiree(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900)
    cR, pR, _ = open_as(b, 'remy', w=1366, h=900)
    B = f'/api/campaigns/{cid}'
    try:
        live = api(pN, 'GET', f'{B}/sessions/live')['body']['items']
        s = live[0] if live else api(pN, 'POST', f'{B}/sessions', {'title': 'Soirée des cendres'})['body']
        assert api(pN, 'POST', f'{B}/sessions/{s["id"]}/feed', {'body': 'Le phénix renaît de ses cendres sous nos yeux.', 'kind': 'other', 'visibility': 'group'})['status'] == 201
        assert api(pR, 'POST', f'{B}/entries', {'type': 'note', 'title': 'Phénix', 'visibility': 'group', 'body': 'Un autre phénix, loin de toute soirée.'})['status'] == 201
        # depuis l'écran de la soirée : « Chercher dans cette soirée »
        go(pR, f'#/c/{cid}/session')
        pR.wait_for_selector('a.rwd-insess', timeout=8000)
        pR.click('a.rwd-insess')
        pR.wait_for_selector('#wk-sq', timeout=8000)
        assert pR.locator('[data-key="dans"]').count() == 1
        pR.fill('#wk-sq', 'phenix')
        attendre_resultat(pR, 'phénix renaît')
        assert 'loin de toute soirée' not in pR.inner_text('#wk-slist'), 'seulement la soirée'
        # partout : les deux
        pR.click('[data-a="rwd-session-off"]')
        attendre_resultat(pR, 'Phénix')
        txt = pR.inner_text('#wk-slist')
        assert 'renaît' in txt and 'Phénix' in txt, txt
        # auteur : moi (Rémy) → seulement sa note
        pR.select_option('#rwd-auteur', 'me')
        attendre(pR, "!document.querySelector('#wk-slist.rwd-busy') && !document.querySelector('#wk-slist').innerText.includes('renaît')", timeout=8000)
        assert 'Phénix' in pR.inner_text('#wk-slist')
        pR.select_option('#rwd-auteur', '')
        # type : fil des soirées
        pR.click('[data-a="rwd-filtre"][data-f="fil"]')
        attendre(pR, "!document.querySelector('#wk-slist.rwd-busy') && document.querySelector('#wk-slist').innerText.includes('renaît') && !document.querySelector('#wk-slist').innerText.includes('loin de toute')", timeout=8000)
        assert pR.get_attribute('[data-a="rwd-filtre"][data-f="fil"]', 'aria-pressed') == 'true'
        for p in (pN, pR):
            clean(p)
            assert not p.errors, p.errors
    finally:
        cN.close(); cR.close()



def valeur(p):
    return p.input_value('#wk-body')


def ouvrir_edition(p, cid, eid):
    go(p, f'#/c/{cid}/wiki/{eid}')
    p.wait_for_selector('[data-a="wk-edit"]', timeout=8000)
    p.click('[data-a="wk-edit"]')
    p.wait_for_selector('#wk-body', timeout=8000)
    attendre(p, "document.querySelector('#cw-bar .cw-etat')")  # édition à plusieurs branchée


def caret(p, ou):
    p.focus('#wk-body')
    p.evaluate("""(ou) => { const t = document.getElementById('wk-body'); const i = ou === 'fin' ? t.value.length : t.value.indexOf(ou) + ou.length; t.setSelectionRange(i, i); t.dispatchEvent(new Event('select')); }""", ou)


@test('wiki à plusieurs : deux joueurs écrivent la même page en même temps (curseurs, même texte, révision, annulation)', real=True)
def t_coedition(b):
    cJ, pJ, cid = open_as(b, 'julien', w=1366, h=900)
    cR, pR, _ = open_as(b, 'remy', w=390, h=844)
    B = f'/api/campaigns/{cid}'
    try:
        e = api(pJ, 'POST', f'{B}/entries', {'type': 'place', 'title': 'Volière de Nashkel', 'visibility': 'group', 'collab': True,
                                             'body': 'Ligne 1 : des corbeaux.\nLigne 2 : des pies.'})['body']
        avant = len(api(pJ, 'GET', f'{B}/entries/{e["id"]}/revisions')['body']['items'])
        ouvrir_edition(pJ, cid, e['id'])
        ouvrir_edition(pR, cid, e['id'])
        # chacun voit l'autre dans le bandeau, à sa couleur
        attendre(pJ, "document.querySelector('#cw-bar').innerText.includes('Rémy')")
        attendre(pR, "document.querySelector('#cw-bar').innerText.includes('Julien')")
        # en même temps : Julien complète la ligne 1, Rémy ajoute une ligne 3 (frappes entremêlées)
        caret(pJ, 'des corbeaux')
        caret(pR, 'fin')
        a, r = ' et un hibou', '\nLigne 3 : des chouettes.'
        for k in range(max(len(a), len(r))):
            if k < len(a):
                pJ.keyboard.type(a[k])
            if k < len(r):
                pR.keyboard.type(r[k])
        final = 'Ligne 1 : des corbeaux et un hibou.\nLigne 2 : des pies.\nLigne 3 : des chouettes.'
        for p in (pJ, pR):
            attendre(p, "(t) => document.getElementById('wk-body').value === t", final)
        assert valeur(pJ) == valeur(pR) == final
        # le curseur de Rémy est dessiné chez Julien, avec son prénom
        attendre(pJ, "document.querySelector('#cw-calque .cw-car[data-n=\"Rémy\"]')")
        attendre(pR, "document.querySelector('#cw-calque .cw-car[data-n=\"Julien\"]')")
        shot(pJ, 'rwd-coedition-1366')
        shot(pR, 'rwd-coedition-390')
        # Ctrl+Z chez Julien : SON ajout disparaît chez les deux, la ligne de Rémy reste ; Ctrl+Maj+Z le remet
        pJ.focus('#wk-body')
        pJ.keyboard.press('Control+z')
        sans = 'Ligne 1 : des corbeaux.\nLigne 2 : des pies.\nLigne 3 : des chouettes.'
        for p in (pJ, pR):
            attendre(p, "(t) => document.getElementById('wk-body').value === t", sans)
        pJ.keyboard.press('Control+Shift+z')
        for p in (pJ, pR):
            attendre(p, "(t) => document.getElementById('wk-body').value === t", final)
        # Rémy termine, Julien enregistre : le texte est dans l'entrée (Markdown), des révisions sont notées
        pR.click('[data-a="wk-cancel"]')
        pR.wait_for_selector('form[data-form="wk-save"]', state='detached', timeout=8000)
        pJ.click('form[data-form="wk-save"] button[type="submit"]')
        pJ.wait_for_selector('form[data-form="wk-save"]', state='detached', timeout=8000)
        srv = api(pJ, 'GET', f'{B}/entries/{e["id"]}')['body']
        assert srv['body'] == final, srv['body']
        revs = api(pJ, 'GET', f'{B}/entries/{e["id"]}/revisions')['body']['items']
        assert len(revs) > avant, (avant, len(revs))
        assert 'hibou' in pJ.inner_text('.wk-body') and 'chouettes' in pR.inner_text('.wk-body')
        for p in (pJ, pR):
            clean(p)
            assert not p.errors, p.errors
    finally:
        cJ.close(); cR.close()


@test('wiki à plusieurs : hors ligne, les frappes attendent et partent au retour du réseau', real=True)
def t_coedition_hors_ligne(b):
    cJ, pJ, cid = open_as(b, 'julien', w=1366, h=900)
    cR, pR, _ = open_as(b, 'remy', w=1366, h=900)
    B = f'/api/campaigns/{cid}'
    try:
        e = api(pJ, 'POST', f'{B}/entries', {'type': 'note', 'title': 'Carnet commun', 'visibility': 'group', 'collab': True, 'body': 'Début.'})['body']
        ouvrir_edition(pJ, cid, e['id'])
        ouvrir_edition(pR, cid, e['id'])
        cJ.set_offline(True)
        caret(pJ, 'fin')
        pJ.keyboard.type(' Écrit sans réseau.', delay=20)
        attendre(pJ, "document.querySelector('#cw-bar .cw-etat.warn')")
        settle(pR, 800)
        assert 'sans réseau' not in valeur(pR)
        cJ.set_offline(False)
        pJ.evaluate("window.dispatchEvent(new Event('online'))")
        attendre(pR, "document.getElementById('wk-body').value.includes('Écrit sans réseau.')", timeout=15000)
        attendre(pJ, "!document.querySelector('#cw-bar .cw-etat.warn')", timeout=15000)
        pJ.click('[data-a="wk-cancel"]')
        pJ.wait_for_selector('form[data-form="wk-save"]', state='detached', timeout=8000)
        assert api(pJ, 'GET', f'{B}/entries/{e["id"]}')['body']['body'] == 'Début. Écrit sans réseau.'
        pR.click('[data-a="wk-cancel"]')
        for p in (pJ, pR):
            # hors ligne : le service worker répond 503 aux requêtes qui n'ont pas pu partir (attendu)
            p.errors[:] = [x for x in p.errors if 'status of 503' not in x and 'ERR_INTERNET_DISCONNECTED' not in x and 'net::' not in x]
            clean(p)
            assert not p.errors, p.errors
    finally:
        cJ.close(); cR.close()

CAPTURES = os.environ.get('GDG_CAPTURES')
if CAPTURES:
    @test('captures : recherche et wiki à plusieurs, 390/1366/1920, Registre et Forge', real=True)
    def t_captures(b):
        os.makedirs(CAPTURES, exist_ok=True)

        def garder(p, nom):
            f = shot(p, nom)
            shutil.copy(f, os.path.join(CAPTURES, nom + '.png'))

        cJ, pJ, cid = open_as(b, 'julien', w=1366, h=900)
        cP, pP, _ = open_as(b, 'julien', w=390, h=844)
        cT, pT, _ = open_as(b, 'julien', w=1920, h=1080)
        cR, pR, _ = open_as(b, 'remy', w=1366, h=900)
        B = f'/api/campaigns/{cid}'
        corbeau = api(pJ, 'POST', f'{B}/entries', {'type': 'npc', 'title': 'Corbin, dresseur de corbeaux', 'visibility': 'group',
                                                   'body': 'Corbin dresse des corbeaux messagers pour la guilde.\n\nOn le dit lié au Corbeau de Vermeillon.\n\nIl doit de l’argent à la guilde.'})['body']
        try:
            for theme in ('registre', 'forge'):
                for p in (pJ, pP, pT, pR):
                    set_prefs(p, theme=theme)
                chercher(pJ, cid, 'corbeau')
                garder(pJ, f'rwd-{theme}-1366-recherche')
                chercher(pJ, cid, 'corbaeu')
                garder(pJ, f'rwd-{theme}-1366-faute')
                chercher(pP, cid, 'corb')
                garder(pP, f'rwd-{theme}-390-recherche')
                chercher(pT, cid, 'corbeau')
                garder(pT, f'rwd-{theme}-1920-recherche')
                # palette (Ctrl+K) : une seule lettre
                go(pJ, f'#/c/{cid}/wiki')
                pJ.keyboard.press('Control+k')
                pJ.wait_for_selector('dialog.pal-sheet[open] input', timeout=6000)
                pJ.keyboard.type('c')
                settle(pJ, 900)
                garder(pJ, f'rwd-{theme}-1366-palette')
                pJ.keyboard.press('Escape')
                settle(pJ, 300)
                # page du wiki modifiée par deux joueurs en même temps
                for p in (pJ, pR):
                    go(p, f'#/c/{cid}/wiki/{corbeau["id"]}')
                    p.wait_for_selector('[data-a="wk-edit"]', timeout=8000)
                    p.click('[data-a="wk-edit"]')
                    p.wait_for_selector('#wk-body', timeout=8000)
                    settle(p, 300)
                pR.click('#wk-body')
                pR.keyboard.press('Control+End')
                settle(pR, 300)
                pJ.click('#wk-body')
                pJ.keyboard.press('Control+Home')
                settle(pJ, 1200)
                garder(pJ, f'rwd-{theme}-1366-edition')
                for p in (pJ, pR):
                    btn = p.query_selector('[data-a="wk-cancel"]')
                    if btn:
                        btn.click()
                        settle(p, 400)
                    if p.query_selector('dialog[open]'):
                        p.keyboard.press('Escape')
                        settle(p, 300)
        finally:
            for c in (cJ, cP, cT, cR):
                c.close()
