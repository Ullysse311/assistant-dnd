# -*- coding: utf-8 -*-
"""2.3 (lot « Soirée de jeu », M4) outils de sécurité à la table, contre le VRAI serveur (run.py --real).
julien (joueur, français, téléphone 390) note une ligne et un voile dans Réglages → Sécurité de la table ; sarah aussi
(par l'API) ; noah (MJ, anglais, PC 1366) ne lit que la synthèse sans nom. En soirée, julien touche « Carte X » avec
pause : noah voit le bandeau « X-card » (sans nom) et la pause, « Got it » puis « Resume ». Après la séance, julien
répond au bilan anonyme sur l'accueil, sarah aussi ; noah voit les totaux et les mots. Contraste AA, pas de
débordement à 390 px, aucune erreur console."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Demander|Jet|Réponses|réussite|échec|Clore|remarque)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + Array.from(document.querySelectorAll('dialog[open], .toast')).map((d) => d.innerText).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def toasts(p):
    return ' '.join(p.locator('.toast').all_inner_texts())




@test('sécurité de la table : lignes et voiles privés (synthèse sans nom), carte X anonyme avec pause, bilan anonyme de fin de séance', real=True)
def t_securite(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    B = f'/api/campaigns/{cid}'
    sess = None
    try:
        # julien : ses lignes et voiles, en privé
        go(pJ, f'#/c/{cid}/settings/securite')
        pJ.wait_for_selector('[data-key="safe-rows"]', timeout=8000); settle(pJ, 400)
        assert 'pas même le MJ' in pJ.inner_text('#ou-s-securite')
        pJ.click('[data-key="sr-#spiders"] label:has(input[value="line"])')
        pJ.wait_for_function("() => /Enregistré, en privé/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pJ.fill('#safe-new', 'Noyade en mer')
        pJ.click('[data-a="safe-add"][data-v="veil"]')
        pJ.wait_for_selector('[data-key="sr-noyade en mer"] input[value="veil"]:checked', timeout=8000)
        settle(pJ, 300)
        table = pJ.inner_text('[data-key="safe-table"]')
        assert 'Araignées' in table and 'Noyade en mer' in table, table
        no_overflow(pJ, 'réglages sécurité 390')
        assert not low_contrast(pJ, '#ou-s-securite'), low_contrast(pJ, '#ou-s-securite')
        shot(pJ, 'securite_reglages_390_fr')
        # sarah, par l'API : même ligne
        assert api(pS, 'PUT', f'{B}/safety', {'lines': ['#spiders'], 'veils': []})['status'] == 200
        # noah : la synthèse, sans nom, en anglais
        go(pN, f'#/c/{cid}/settings/securite')
        pN.wait_for_selector('[data-key="safe-table"] .safe-chip', timeout=8000); settle(pN, 400)
        t = pN.inner_text('[data-key="safe-table"]')
        assert 'Spiders ×2' in t and 'Noyade en mer' in t, t
        for name in ('julien', 'Julien', 'sarah', 'Sarah', 'Tobin', 'Saz'):
            assert name not in pN.inner_text('#ou-s-securite'), name
        assert not french_left(pN, '#ou-s-securite [data-key="safe-mine"]'), french_left(pN, '#ou-s-securite [data-key="safe-mine"]')
        assert not low_contrast(pN, '#ou-s-securite'), low_contrast(pN, '#ou-s-securite')
        shot(pN, 'securite_synthese_1366_en')
        # soirée : julien et sarah présents ; julien touche « Carte X » avec pause (la soirée de démo est d'abord close)
        for old in api(pN, 'GET', f'{B}/sessions/live')['body']['items']:
            api(pN, 'POST', f'{B}/sessions/{old["id"]}/end', {})
        sess = api(pN, 'POST', f'{B}/sessions', {'title': 'Night at the docks'})['body']['id']
        for p in (pJ, pS):
            assert api(p, 'POST', f'{B}/sessions/{sess}/join', {})['status'] == 200
        go(pN, f'#/c/{cid}/ecran-mj')
        go(pJ, f'#/c/{cid}')
        pJ.wait_for_selector('.sv-head [data-a="safe-x"]', timeout=8000)
        no_overflow(pJ, 'mode Soirée 390')
        pJ.click('.sv-head [data-a="safe-x"]')
        pJ.wait_for_selector('dialog.safe-xsheet [data-safe-x="2"]', timeout=5000); settle(pJ, 300)
        assert 'ne saura pas qui' in pJ.inner_text('dialog.safe-xsheet')
        assert not low_contrast(pJ, 'dialog.sheet[open]'), low_contrast(pJ, 'dialog.sheet[open]')
        shot(pJ, 'securite_carte_x_390_fr')
        pJ.click('dialog.safe-xsheet [data-safe-x="2"]')
        pJ.wait_for_function("() => /la session est en pause/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        # noah : bandeau « X-card » sans nom, et la pause
        pN.wait_for_selector('.safe-xbar', timeout=8000)
        pN.wait_for_selector('.sv-pausebar', timeout=8000); settle(pN, 300)
        bar = pN.inner_text('.safe-xbar')
        assert 'X-card' in bar and 'change direction' in bar, bar
        for name in ('julien', 'Julien', 'Tobin'):
            assert name not in bar, name
        assert not low_contrast(pN, '.safe-xbar'), low_contrast(pN, '.safe-xbar')
        shot(pN, 'securite_bandeau_mj_1366_en')
        pN.click('.safe-xbar [data-a="safe-x-seen"]')
        pN.wait_for_selector('.safe-xbar', state='detached', timeout=8000)
        pN.click('.sv-pausebar [data-a="sv-pause"][data-on="0"]')
        pN.wait_for_selector('.sv-pausebar', state='detached', timeout=8000)
        # fin de séance : julien répond au bilan sur l'accueil
        assert api(pN, 'POST', f'{B}/sessions/{sess}/end', {})['status'] == 200
        sess = None
        go(pJ, f'#/c/{cid}/fiche'); go(pJ, f'#/c/{cid}')
        pJ.wait_for_selector('[data-key="safe-ask"]', timeout=8000); settle(pJ, 300)
        assert 'Night at the docks' in pJ.inner_text('[data-key="safe-ask"]')
        assert pJ.locator('[data-key="safe-ask"] [data-a="safe-fb"][disabled]').count() == 1, 'envoi grisé tant que rien n’est choisi'
        pJ.click('[data-key="sm-uneasy"]')
        pJ.wait_for_selector('[data-key="safe-ask"] [data-a="safe-fb"]:not([disabled])', timeout=5000)
        pJ.fill('#safe-note', 'La crypte était longue.')
        no_overflow(pJ, 'bilan 390')
        assert not low_contrast(pJ, '[data-key="safe-ask"]'), low_contrast(pJ, '[data-key="safe-ask"]')
        shot(pJ, 'securite_bilan_390_fr')
        pJ.click('[data-key="safe-ask"] [data-a="safe-fb"]')
        pJ.wait_for_function("() => /anonymement/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pJ.wait_for_selector('[data-key="safe-ask"]', state='detached', timeout=8000)
        assert api(pS, 'POST', f'{B}/safety/feedback', {'sessionId': api(pS, 'GET', f'{B}/safety')['body']['ask']['sessionId'], 'mood': 'good', 'note': 'Great dragon!'})['status'] == 200
        # noah : totaux et mots
        go(pN, f'#/c/{cid}/settings/securite')
        pN.wait_for_selector('[data-key="safe-fb"] .safe-counts', timeout=8000); settle(pN, 300)
        fb = pN.inner_text('[data-key="safe-fb"]')
        assert 'Good: 1' in fb and 'Uneasy: 1' in fb and 'Mixed: 0' in fb, fb
        assert '“La crypte était longue.”' in fb and '“Great dragon!”' in fb, fb
        assert not low_contrast(pN, '#ou-s-securite'), low_contrast(pN, '#ou-s-securite')
        shot(pN, 'securite_bilans_1366_en')
        assert 'Le MJ' not in toasts(pN)
        clean(pN); clean(pJ); clean(pS)
        assert_clean(pN, 'noah'); assert_clean(pJ, 'julien'); assert_clean(pS, 'sarah')
    finally:
        if sess:
            try:
                api(pN, 'POST', f'{B}/sessions/{sess}/end', {})
            except Exception:  # noqa: BLE001
                pass
        cN.close(); cJ.close(); cS.close()
