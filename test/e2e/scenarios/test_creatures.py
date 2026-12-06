# -*- coding: utf-8 -*-
"""2.4 (lot 4, J3) créatures du personnage, contre le VRAI serveur (run.py --real).
julien (Tobin, français, téléphone 390) ajoute un familier depuis la section « Créatures » de sa fiche (forme Chat,
Fée, nommé « Moustache ») : la carte montre ses PV, sa CA et ses attaques ; un dégât au pavé est porté sur la fiche.
En combat, julien fait entrer Moustache depuis « Mes créatures » (initiative lancée) ; noah (MJ, anglais, PC 1366)
soigne Moustache depuis la ligne du combat : les PV de la fiche suivent. Au tour de Moustache, julien voit
« Fin du tour de Moustache » et passe le tour. sarah (Saz, druide, anglais, téléphone 390) ajoute la forme Loup,
la prend (carte de la forme sauvage dans les vitals), puis la quitte (la carte disparaît). Pas de débordement à 390
ni à 1366, contraste AA, aucun mot français chez noah et chez sarah (hors noms propres)."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Créatures?|Familier|Forme|sauvage|Quitter|Prendre|Dégâts|Soins|Fin du tour)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse', 'Moustache']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).join(' ') }""", sel)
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


def pad(p, n, mode=None):
    """Pavé des PV (dialog.sheet) : le mode, le nombre (1 à 10), puis valider."""
    p.wait_for_selector('dialog.sheet[open] .hp-k', timeout=5000); settle(p, 200)
    if mode:
        p.click(f'dialog.sheet[open] label:has(input[name="mode"][value="{mode}"])')
    p.click(f'dialog.sheet[open] .hp-k[data-hpk="{n}"]')
    p.click('dialog.sheet[open] [data-ok]')
    p.wait_for_selector('dialog.sheet[open]', state='detached', timeout=5000)


def creature(p, B, char_id, name=None):
    sheet = api(p, 'GET', f'{B}/characters/{char_id}')['body']['sheet']
    crs = sheet.get('creatures') or []
    return next((c for c in crs if not name or c.get('name') == name), None), sheet


@test('créatures du personnage : familier sur la fiche, allié au combat soigné par le MJ, tour de la créature, forme sauvage prise et quittée', real=True)
def t_creatures(b):
    cJ, pJ, cid = open_as(b, 'julien')
    cN, pN, _ = open_as(b, 'noah', w=1366, h=900, lang='en')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        tobin = next(c['id'] for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c.get('mine') and c.get('status') == 'active')
        saz = next(c['id'] for c in api(pS, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        # ---- julien : la section « Créatures » de la fiche, ajout d'un familier
        go(pJ, f'#/c/{cid}/fiche/{tobin}')
        pJ.wait_for_selector('.view-fiche .cr-sec [data-a="cr-add"]', timeout=8000); settle(pJ, 500)
        assert 'Aucune créature' in pJ.inner_text('.cr-sec') or pJ.locator('.cr-sec .cr-item').count() == 0
        pJ.click('.cr-sec [data-a="cr-add"]')
        pJ.wait_for_selector('dialog.sheet[open] .cr-kind[data-kind="familiar"]', timeout=5000); settle(pJ, 300)
        txt = pJ.inner_text('dialog.sheet[open]')
        assert 'Familier' in txt and 'Destrier' in txt and 'Forme sauvage' in txt and 'Mort-vivant' in txt, txt
        no_overflow(pJ, 'genres de créatures 390')
        shot(pJ, 'creatures_genres_390_fr')
        pJ.click('dialog.sheet[open] .cr-kind[data-kind="familiar"]')
        pJ.wait_for_selector('dialog.sheet[open] #f-ref', timeout=8000); settle(pJ, 400)
        assert pJ.input_value('dialog.sheet[open] #f-ref') == 'bat', pJ.input_value('dialog.sheet[open] #f-ref')
        pJ.select_option('dialog.sheet[open] #f-ref', 'cat')
        pJ.click('dialog.sheet[open] .seg label:has(input[value="fey"])')
        pJ.fill('dialog.sheet[open] #f-name', 'Moustache')
        no_overflow(pJ, 'familier 390')
        shot(pJ, 'creatures_familier_form_390_fr')
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_selector('.cr-sec .cr-item', timeout=8000); settle(pJ, 500)
        card = pJ.inner_text('.cr-sec .cr-item')
        assert 'Moustache' in card and 'Familier' in card and 'Fée' in card, card
        assert re.search(r'2\s*/\s*2', card), card
        mou, _ = creature(pJ, B, tobin, 'Moustache')
        assert mou and mou['kind'] == 'familiar' and mou['type'] == 'fey' and mou['ref'] == 'cat' and mou['hp'] == {'current': 2, 'max': 2, 'temp': 0}, mou
        # les attaques du bloc, jouables depuis la carte
        pJ.click(f'.cr-sec [data-key="cr-more-{mou["id"]}"] summary'); settle(pJ, 300)
        assert pJ.locator(f'.cr-sec [data-a="cr-atk"][data-cr="{mou["id"]}"]').count() >= 1
        # un dégât au pavé : la fiche le garde
        pJ.click(f'.cr-sec [data-a="cr-hp"][data-k="damage"][data-cr="{mou["id"]}"]')
        pad(pJ, 1)
        pJ.wait_for_function("() => /1\\s*\\/\\s*2/.test(document.querySelector('.cr-sec .cr-item .cr-hp')?.innerText || '')", timeout=8000); settle(pJ, 300)
        mou, _ = creature(pJ, B, tobin, 'Moustache')
        assert mou['hp']['current'] == 1, mou
        assert not low_contrast(pJ, '.cr-sec'), low_contrast(pJ, '.cr-sec')
        no_overflow(pJ, 'fiche créatures 390')
        pJ.locator('.cr-sec').scroll_into_view_if_needed(); settle(pJ, 200)
        shot(pJ, 'creatures_fiche_390_fr')

        # ---- combat : noah ouvre, Tobin entre, Moustache entre depuis « Mes créatures »
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Goblin den', 'combatants': [{'kind': 'npc', 'name': 'Goblin', 'init': 25, 'hp': 7, 'ac': 15}]})
        assert cb['status'] == 201, cb
        cbid = cb['body']['id']
        j = api(pJ, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'join', 'args': {'characterId': tobin, 'init': 15}})
        assert j['status'] == 200, j
        go(pJ, f'#/c/{cid}/combat')
        sel_join = f'.cr-turnsec [data-a="cr-join"][data-cr="{mou["id"]}"]'
        pJ.wait_for_selector(sel_join, timeout=10000); settle(pJ, 400)
        assert 'Mes créatures' in pJ.inner_text('.cr-turnsec'), pJ.inner_text('.cr-turnsec')
        pJ.locator(sel_join).scroll_into_view_if_needed()
        pJ.click(sel_join)
        pJ.wait_for_function(f"() => !document.querySelector('{sel_join}')", timeout=10000); settle(pJ, 500)
        order = api(pN, 'GET', f'{B}/combat')['body']['current']['order']
        ally = next(x for x in order if x.get('creature', {}).get('id') == mou['id'])
        assert ally['kind'] == 'ally' and ally['init'] is not None and ally['name'] == 'Moustache', ally
        # ordre déterministe : Goblin 25, Tobin 15, Moustache 10
        r = api(pN, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'setInit', 'args': {'id': ally['id'], 'init': 10}})
        assert r['status'] == 200, r
        # ---- noah (anglais, 1366) : soigne Moustache depuis la ligne du combat ; les PV de la fiche suivent
        go(pN, f'#/c/{cid}/combat')
        row = f'.so-cb:has([data-a="cb-init"][data-id="{ally["id"]}"])'
        pN.wait_for_selector(f'{row} [data-a="cb-dmg"]', timeout=10000); settle(pN, 400)
        assert re.search(r'1\s*/\s*2', pN.inner_text(row)), pN.inner_text(row)
        assert pN.locator(f'{row} [data-a="cb-hide"]').count() == 0, 'une créature de joueur ne se cache pas'
        pN.click(f'{row} [data-a="cb-dmg"]')
        pad(pN, 1, mode='heal')
        pN.wait_for_function(f"() => /2\\s*\\/\\s*2/.test(document.querySelector('{row}')?.innerText || '')", timeout=8000); settle(pN, 400)
        mou, _ = creature(pJ, B, tobin, 'Moustache')
        assert mou['hp']['current'] == 2, mou
        left = french_left(pN); assert not left, f'combat MJ : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        no_overflow(pN, 'combat MJ 1366')
        shot(pN, 'creatures_combat_mj_1366_en')
        # ---- le tour de Moustache : julien le voit et le passe
        for _ in range(2):
            r = api(pN, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'next', 'args': {}})
            assert r['status'] == 200, r
        assert r['body']['turnId'] == ally['id'], r['body'].get('turnId')
        pJ.wait_for_selector(f'.cr-turnsec [data-a="cr-end"][data-cr="{mou["id"]}"]', timeout=10000); settle(pJ, 500)
        assert 'Fin du tour de Moustache' in pJ.inner_text('.cr-turnsec'), pJ.inner_text('.cr-turnsec')
        assert re.search(r'2\s*/\s*2', pJ.inner_text('.cr-turnsec')), pJ.inner_text('.cr-turnsec')
        pJ.locator('.cr-turnsec .cr-turn').scroll_into_view_if_needed(); settle(pJ, 200)
        assert not low_contrast(pJ, '.cr-turnsec'), low_contrast(pJ, '.cr-turnsec')
        no_overflow(pJ, 'tour de la créature 390')
        shot(pJ, 'creatures_tour_390_fr')
        pJ.click(f'.cr-turnsec [data-a="cr-end"][data-cr="{mou["id"]}"]')
        pJ.wait_for_selector(f'.cr-turnsec [data-a="cr-end"][data-cr="{mou["id"]}"]', state='detached', timeout=8000)
        now = api(pN, 'GET', f'{B}/combat')['body']['current']
        assert now['turnId'] != ally['id'] and now['round'] == 2, (now['turnId'], now['round'])
        api(pN, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'end', 'args': {}})
        # la fiche à 1366
        pJ.set_viewport_size({'width': 1366, 'height': 900})
        go(pJ, f'#/c/{cid}/fiche/{tobin}')
        pJ.wait_for_selector('.view-fiche .cr-sec .cr-item', timeout=8000); settle(pJ, 500)
        no_overflow(pJ, 'fiche créatures 1366')
        pJ.locator('.cr-sec').scroll_into_view_if_needed(); settle(pJ, 200)
        shot(pJ, 'creatures_fiche_1366_fr')

        # ---- sarah (Saz, druide 4, anglais, 390) : la forme Loup, prise puis quittée
        go(pS, f'#/c/{cid}/fiche/{saz}')
        pS.wait_for_selector('.view-fiche .cr-sec [data-a="cr-add"]', timeout=8000); settle(pS, 500)
        assert pS.locator('.cr-wild').count() == 0
        ac0 = int(pS.inner_text('.hud-ac b.num').strip())
        pS.click('.cr-sec [data-a="cr-add"]')
        pS.wait_for_selector('dialog.sheet[open] .cr-kind[data-kind="wildshape"]', timeout=5000); settle(pS, 300)
        left = french_left(pS, 'dialog.sheet[open]'); assert not left, f'genres : {left}'
        pS.click('dialog.sheet[open] .cr-kind[data-kind="wildshape"]')
        pS.wait_for_selector('dialog.sheet[open] #f-ref', timeout=8000); settle(pS, 400)
        opts = pS.eval_on_selector_all('dialog.sheet[open] #f-ref option', 'os => os.map(o => o.value)')
        assert 'wolf' in opts and 'brown-bear' not in opts, opts  # druide 4 : FP 1/2 au plus
        pS.select_option('dialog.sheet[open] #f-ref', 'wolf')
        left = french_left(pS, 'dialog.sheet[open]'); assert not left, f'forme : {left}'
        no_overflow(pS, 'forme sauvage 390')
        shot(pS, 'creatures_forme_form_390_en')
        pS.click('dialog.sheet[open] [data-ok]')
        pS.wait_for_selector('.cr-sec .cr-form [data-a="cr-ws-take"]', timeout=8000); settle(pS, 400)
        assert 'Wolf' in pS.inner_text('.cr-sec .cr-forms'), pS.inner_text('.cr-sec .cr-forms')
        pS.click('.cr-sec .cr-form [data-a="cr-ws-take"]')
        pS.wait_for_selector('.cr-wild [data-a="cr-ws-leave"]', timeout=8000); settle(pS, 500)
        wild = pS.inner_text('.cr-wild')
        assert 'Wolf' in wild and re.search(r'AC\s*12', wild), wild
        assert pS.inner_text('.hud-ac b.num').strip() == '12', pS.inner_text('.hud-ac')  # la CA de la bête dans le bandeau
        _, sheet = creature(pS, B, saz)
        assert any(e.get('creature') and 'Wild Shape: Wolf' in str(e) for e in sheet.get('effects') or []), sheet.get('effects')
        left = french_left(pS); assert not left, f'fiche de Saz : {left}'
        assert not low_contrast(pS, '.cr-wild'), low_contrast(pS, '.cr-wild')
        no_overflow(pS, 'carte forme sauvage 390')
        pS.locator('.cr-wild').scroll_into_view_if_needed(); settle(pS, 200)
        shot(pS, 'creatures_forme_prise_390_en')
        pS.click('.cr-wild [data-a="cr-ws-leave"]')
        pS.wait_for_selector('.cr-wild', state='detached', timeout=8000); settle(pS, 400)
        assert pS.inner_text('.hud-ac b.num').strip() == str(ac0), pS.inner_text('.hud-ac')
        _, sheet = creature(pS, B, saz)
        assert not any(e.get('creature') for e in sheet.get('effects') or []), sheet.get('effects')
        pS.locator('.cr-sec').scroll_into_view_if_needed(); settle(pS, 200)
        shot(pS, 'creatures_forme_quittee_390_en')
        for p in (pJ, pN, pS):
            clean(p)
        assert_clean(pJ, 'julien'); assert_clean(pN, 'noah'); assert_clean(pS, 'sarah')
    finally:
        cJ.close(); cN.close(); cS.close()
