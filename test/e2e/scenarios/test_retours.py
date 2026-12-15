# -*- coding: utf-8 -*-
"""4.3 (rail, boucle de retours) : retours de la table sur l'appli, contre le VRAI serveur (run.py --real).
Après une session, Sarah (joueuse, anglais, téléphone 390) répond sur l'accueil à « What helped you tonight? » puis, du
menu « … », signale un souci ; Noah (MJ) voit aussi les deux questions, mais rien de ce que Sarah a écrit ; Julien
(administrateur, français, PC 1366) lit les deux retours dans Réglages → Administration → Retours de la table, signés,
avec l'écran et la version, puis « Tout marquer lu ». Anglais sans mot français, pas de débordement à 390 px, contraste
AA, aucune erreur console."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Retour|Souci|Envoyer|Plus tard)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Grimoire de la Guilde', 'Toulouse']


def french_left(p, sel):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def toasts(p):
    return ' '.join(p.locator('.toast').all_inner_texts())


def page_as(b, user, w, h, lang):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    return c, p


@test('retours de la table : deux questions après la session, « Signaler un souci », lecture par l’administrateur', real=True)
def t_retours(b):
    cN, pN = page_as(b, 'noah', 1366, 900, 'en')
    cS, pS = page_as(b, 'sarah', 390, 844, 'en')
    cJ, pJ = page_as(b, 'julien', 1366, 900, 'fr')
    sess = None
    try:
        camps = api(pN, 'GET', '/api/campaigns')['body']
        items = camps['items'] if isinstance(camps, dict) else camps
        cid = next(c['id'] for c in items if c['name'] == 'Mages de Toulouse')
        B = f'/api/campaigns/{cid}'
        # une session terminée où Sarah était (la soirée de démo est d'abord close)
        for old in api(pN, 'GET', f'{B}/sessions/live')['body']['items']:
            api(pN, 'POST', f'{B}/sessions/{old["id"]}/end', {})
        sess = api(pN, 'POST', f'{B}/sessions', {'title': 'Night of the lanterns'})['body']['id']
        assert api(pS, 'POST', f'{B}/sessions/{sess}/join', {})['status'] == 200
        assert api(pN, 'POST', f'{B}/sessions/{sess}/end', {})['status'] == 200
        sess = None
        # Sarah : la carte de l'accueil, en anglais
        go(pS, f'#/c/{cid}/fiche'); go(pS, f'#/c/{cid}')
        pS.wait_for_selector('[data-key="rt-ask"]', timeout=8000); settle(pS, 300)
        card = pS.inner_text('[data-key="rt-ask"]')
        assert 'Night of the lanterns' in card and 'What helped you tonight?' in card and 'with your name' in card, card
        assert not french_left(pS, '[data-key="rt-ask"]'), french_left(pS, '[data-key="rt-ask"]')
        no_overflow(pS, 'questions d’après session 390')
        assert not low_contrast(pS, '[data-key="rt-ask"]'), low_contrast(pS, '[data-key="rt-ask"]')
        pS.fill('#rt-helped', 'The shared dice tray.')
        shot(pS, 'retours_questions_390_en')
        pS.click('[data-key="rt-ask"] [data-a="rt-send"]')
        pS.wait_for_function("() => /Thanks, noted/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        pS.wait_for_selector('[data-key="rt-ask"]', state='detached', timeout=8000)
        # Sarah : « Report a problem » du menu « … »
        pS.click('#top [data-a="menu-open"]')
        pS.wait_for_selector('dialog.sheet[open] [data-a="souci-open"]', timeout=4000)
        pS.click('dialog.sheet[open] [data-a="souci-open"]')
        pS.wait_for_selector('dialog.sheet[open] #souci-texte', timeout=8000); settle(pS, 300)
        sheet = pS.inner_text('dialog.sheet[open]')
        assert 'Report a problem' in sheet and 'with your name' in sheet and '#/c/:id' in sheet, sheet
        assert not french_left(pS, 'dialog.sheet[open]'), french_left(pS, 'dialog.sheet[open]')
        assert not low_contrast(pS, 'dialog.sheet[open]'), low_contrast(pS, 'dialog.sheet[open]')
        no_overflow(pS, 'signaler un souci 390')
        pS.fill('#souci-texte', 'The map stays blank on my phone.')
        shot(pS, 'retours_souci_390_en')
        pS.click('dialog.sheet[open] [data-envoyer]')
        pS.wait_for_function("() => /sent to the administrator/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        # Noah (MJ, pas administrateur) : ses deux questions, mais rien de ce que Sarah a écrit ; pas de panneau
        go(pN, f'#/c/{cid}/fiche'); go(pN, f'#/c/{cid}')
        pN.wait_for_selector('[data-key="rt-ask"]', timeout=8000)
        assert 'dice tray' not in pN.inner_text('#view')
        assert api(pN, 'GET', '/api/admin/app-feedback')['status'] == 403
        pN.errors[:] = [e for e in pN.errors if 'status of 403' not in e]  # le refus voulu ci-dessus
        # Julien (administrateur) : les deux retours, signés, avec l'écran et la version
        go(pJ, '#/settings/admin')
        pJ.wait_for_selector('#ou-s-admin [data-key="ad-retours"] .adm-retours', timeout=10000); settle(pJ, 400)
        panel = pJ.inner_text('[data-key="ad-retours"]')
        assert 'Retours de la table' in panel and 'Après la session' in panel and 'Souci signalé' in panel, panel
        assert 'The shared dice tray.' in panel and 'The map stays blank on my phone.' in panel, panel
        assert 'Sarah' in panel or 'sarah' in panel, panel
        assert 'Écran #/c/:id' in panel, panel
        assert not low_contrast(pJ, '[data-key="ad-retours"]'), low_contrast(pJ, '[data-key="ad-retours"]')
        pJ.locator('[data-key="ad-retours"]').scroll_into_view_if_needed(); settle(pJ, 300)
        shot(pJ, 'retours_admin_1366_fr')
        pJ.click('[data-key="ad-retours"] [data-a="adm-rt-seen-all"]')
        pJ.wait_for_function("() => /Tout est lu/.test(document.querySelector('[data-key=\"rt-count\"]')?.innerText || '')", timeout=8000)
        assert 'Le MJ' not in toasts(pJ)
        clean(pN); clean(pS); clean(pJ)
        assert_clean(pN, 'noah'); assert_clean(pS, 'sarah'); assert_clean(pJ, 'julien')
    finally:
        if sess:
            try:
                api(pN, 'POST', f'{B}/sessions/{sess}/end', {})
            except Exception:  # noqa: BLE001
                pass
        cN.close(); cS.close(); cJ.close()
