# -*- coding: utf-8 -*-
"""2.3 (lot « Soirée de jeu », J5) « Prêt pour ce soir ? », contre le VRAI serveur (run.py --real).
noah (MJ) planifie une séance dans deux jours avec julien parmi les présents ; julien (français, téléphone 390) voit sur
l'accueil la carte « Prêt pour … ? » : Tobin blessé (repos long à faire), trop chargé ; chaque ligne mène à l'écran
qui règle le point ; après un repos long et l'objet retiré, la carte dit « Tout est prêt ». sarah (anglais), absente
de la liste des présents, ne voit pas la carte. Contraste AA, pas de débordement à 390 px."""
import re
import datetime
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD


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


@test('prêt pour ce soir : carte de l’accueil avant une séance planifiée, lignes qui mènent à la fiche et au sac, « tout est prêt » une fois réglé', real=True)
def t_pret(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    B = f'/api/campaigns/{cid}'
    planned = None
    try:
        # pas de soirée en cours (la soirée de démo est close)
        for old in api(pN, 'GET', f'{B}/sessions/live')['body']['items']:
            api(pN, 'POST', f'{B}/sessions/{old["id"]}/end', {})
        julien = api(pJ, 'GET', '/api/me')['body']
        jid = (julien.get('user') or julien)['id']
        day = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
        r = api(pN, 'POST', f'{B}/entries', {'type': 'session', 'title': 'La tour noyée', 'visibility': 'group', 'data': {'status': 'planned', 'date': day, 'time': '20:30', 'present': [jid]}})
        assert r['status'] == 201, r
        planned = r['body']['id']
        chars = api(pJ, 'GET', f'{B}/characters')['body']['items']
        tobin = next(c for c in chars if c['name'].startswith('Tobin'))
        A = f"{B}/characters/{tobin['id']}/actions"
        assert api(pJ, 'POST', A, {'action': 'damage', 'args': {'amount': 9}})['status'] == 200
        item = api(pJ, 'POST', A, {'action': 'itemAdd', 'args': {'name': 'Enclume de nain', 'qty': 1, 'cat': 'gear', 'weight': 900}})
        assert item['status'] == 200, item
        go(pJ, f'#/c/{cid}/fiche'); go(pJ, f'#/c/{cid}')
        pJ.wait_for_selector('[data-key="pret"]', timeout=8000); settle(pJ, 300)
        card = pJ.inner_text('[data-key="pret"]')
        assert re.search(r'Prêt pour \w+', card), card
        assert 'avant « La tour noyée » à 20:30' in card, card
        assert 'Repos long à faire ?' in card and 'PV ' in card, card
        assert 'Tu portes trop lourd' in card, card
        no_overflow(pJ, 'accueil 390')
        assert not low_contrast(pJ, '[data-key="pret"]'), low_contrast(pJ, '[data-key="pret"]')
        shot(pJ, 'pret_carte_390_fr')
        # la ligne « trop lourd » mène au sac, celle du repos à la fiche
        assert pJ.locator('[data-key="pr-carry"] a').get_attribute('href').endswith('/sac')
        pJ.click('[data-key="pr-rest"] a')
        pJ.wait_for_function("location.hash.includes('/fiche')", timeout=5000)
        # réglé : repos long, l'enclume retirée → « Tout est prêt »
        sheet = api(pJ, 'GET', f"{B}/characters/{tobin['id']}")['body']['sheet']
        anvil = next(i for i in sheet['inventory'] if i['name'] == 'Enclume de nain')
        assert api(pJ, 'POST', A, {'action': 'itemRemove', 'args': {'id': anvil['id']}})['status'] == 200
        assert api(pJ, 'POST', A, {'action': 'longRest', 'args': {}})['status'] == 200
        go(pJ, f'#/c/{cid}')
        pJ.wait_for_selector('[data-key="pret"].ok', timeout=8000); settle(pJ, 300)
        assert 'Tout est prêt pour « La tour noyée » à 20:30' in pJ.inner_text('[data-key="pret"]')
        assert not low_contrast(pJ, '[data-key="pret"]'), low_contrast(pJ, '[data-key="pret"]')
        shot(pJ, 'pret_tout_est_pret_390_fr')
        # sarah n'est pas dans les présents : pas de carte
        go(pS, f'#/c/{cid}'); settle(pS, 800)
        assert pS.locator('[data-key="pret"]').count() == 0
        clean(pN); clean(pJ); clean(pS)
        assert_clean(pN, 'noah'); assert_clean(pJ, 'julien'); assert_clean(pS, 'sarah')
    finally:
        if planned:
            try:
                api(pN, 'DELETE', f'{B}/entries/{planned}')
            except Exception:  # noqa: BLE001
                pass
        cN.close(); cJ.close(); cS.close()
