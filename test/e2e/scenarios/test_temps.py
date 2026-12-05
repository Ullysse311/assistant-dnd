# -*- coding: utf-8 -*-
"""Temps qui passe et météo contre le VRAI serveur (run.py --real) : Noah (MJ, anglais, PC) met l'horloge en route
dans Voyage (21 h 30, climat aride, en été d'après la date), suit une torche, Armure du mage et une durée libre,
fait passer 10 minutes puis un repos long (nouveau jour, météo du jour, tout s'éteint), règle l'heure, avance le
calendrier d'un jour (la météo suit) et retrouve la carte sur l'écran du MJ. Julien (joueur, français, téléphone) voit
l'heure, la lumière et la météo en français, sans commande du MJ, avec « Manger une ration ». Aucun débordement ;
console propre ; captures « temps_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
C = '[data-key="tm-card"]'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click(); settle(p, 900)


def voyage(p, cid):
    go(p, f'#/c/{cid}/voyage')
    p.wait_for_selector('[data-key="tmcard"]', timeout=10000); settle(p, 500)


def toast_text(p, needle, timeout=6000):
    p.wait_for_selector(f'.toast:has-text("{needle}")', timeout=timeout)
    return p.locator(f'.toast:has-text("{needle}")').last.inner_text()


def settings(p, cid):
    return api(p, 'GET', f'/api/campaigns/{cid}')['body']['settings']


@test('temps : horloge, lumière, météo selon climat et saison, torches et sorts qui s’éteignent, calendrier ; vu par la table', real=True)
def t_temps(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    before = settings(pn, cid)
    api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'clock': None, 'gameDate': {'year': 1, 'dayOfYear': 170}}})
    try:
        voyage(pn, cid)
        assert 'Start the clock' in pn.inner_text('[data-key="tm-none"]')
        pn.click('[data-a="tm-start"]')
        d = top(pn)
        d.locator('#f-time').fill('21:30'); d.locator('#f-climate').select_option('arid'); ok(pn)
        pn.wait_for_selector(C, timeout=6000); settle(pn, 600)
        assert pn.inner_text(f'{C} [data-key="tm-time"]') == '9:30 pm' and pn.inner_text(f'{C} [data-key="tm-phase"]') == 'evening'
        assert pn.locator(f'{C} .tm-now .srdref', has_text='Darkness').count() == 1, pn.inner_text(f'{C} .tm-now')
        assert 'summer · arid (desert)' in pn.inner_text(f'{C} [data-key="tm-weather"] h3'), pn.inner_text(f'{C} [data-key="tm-weather"] h3')
        w0 = pn.inner_text(f'{C} [data-key="tm-wtext"]')
        assert '°F' in w0, w0
        assert pn.locator('[data-key="tm-line"]').count() == 1 and '9:30 pm' in pn.inner_text('[data-key="tm-line"]')
        # torche, Armure du mage, durée libre
        pn.click(f'{C} [data-a="tm-light"][data-kind="torch"]')
        assert 'Torch (1 h)' in top(pn).inner_text()
        top(pn).locator('#f-who').fill('Tobin'); ok(pn)
        pn.wait_for_selector(f'{C} .tm-tk:has-text("Tobin")', timeout=6000)
        pn.click(f'{C} [data-a="tm-spell"]')
        d = top(pn)
        assert d.locator('datalist#tm-spells option').count() > 150
        d.locator('#f-spell').fill('Mage Armr'); d.locator('#f-who').fill('Saz')
        d.locator('[data-ok]').click(); settle(pn, 400)
        assert 'Unknown spell' in d.inner_text()
        d.locator('#f-spell').fill('Mage Armor'); ok(pn)
        pn.wait_for_selector(f'{C} .tm-tk:has-text("Mage Armor")', timeout=6000)
        assert '8 h left' in pn.inner_text(f'{C} .tm-tk:has-text("Mage Armor")')
        assert pn.locator(f'{C} .tm-tk:has-text("Mage Armor") .srdref').count() == 1, 'lien vers le sort'
        pn.click(f'{C} [data-a="tm-custom"]')
        d = top(pn); d.locator('#f-label').fill('Rope trick'); d.locator('#f-dur').fill('45 min'); ok(pn)
        pn.wait_for_selector(f'{C} .tm-tk:has-text("Rope trick")', timeout=6000)
        st = settings(pn, cid)['clock']
        assert [x['kind'] for x in st['trackers']] == ['torch', 'spell', 'custom'] and st['trackers'][1]['ref'] == 'mage-armor', st['trackers']
        # +10 min
        pn.click(f'{C} [data-a="tm-add"][data-min="10"]'); settle(pn, 600)
        assert '10 min pass: it’s 9:40 pm.' in toast_text(pn, '10 min pass')
        assert '50 min left' in pn.inner_text(f'{C} .tm-tk:has-text("Tobin")')
        no_overflow(pn, 'temps au PC')
        shot(pn, 'temps_voyage_en_1366')
        # repos long : nouveau jour, météo du jour, tout s'éteint
        pn.click(f'{C} [data-a="tm-add"][data-rest="long"]'); settle(pn, 800)
        t = toast_text(pn, 'Long rest over')
        assert 'it’s 5:40 am' in t and 'A new day dawns.' in t and 'Torch (Tobin) burns out.' in t and 'Mage Armor (Saz) ends.' in t, t
        assert pn.inner_text(f'{C} [data-key="tm-phase"]') == 'dawn' and pn.locator(f'{C} .tm-now .srdref', has_text='Dim Light').count() == 1
        assert pn.locator(f'{C} [data-key="tm-notk"]').count() == 1
        st = settings(pn, cid)
        assert st['gameDate'] == {'year': 1, 'dayOfYear': 171} and st['clock']['weather']['day'] % 360 == 171 % 360, st
        # météo tirée de nouveau, heure réglée
        pn.click(f'{C} [data-a="tm-roll"]'); settle(pn, 700)
        assert settings(pn, cid)['clock']['weather']['day'] == st['clock']['weather']['day']
        pn.click(f'{C} [data-a="tm-set"]')
        top(pn).locator('#f-time').fill('12:00'); ok(pn)
        pn.wait_for_selector(f'{C} [data-key="tm-time"]:has-text("12:00 pm")', timeout=6000)
        assert pn.inner_text(f'{C} [data-key="tm-phase"]') == 'midday' and pn.locator(f'{C} .tm-now .srdref', has_text='Bright Light').count() == 1
        # calendrier +1 jour : l'horloge suit (météo du nouveau jour, torche éteinte)
        pn.click(f'{C} [data-a="tm-light"][data-kind="torch"]'); ok(pn)
        pn.wait_for_selector(f'{C} .tm-tk', timeout=6000)
        pn.click('[data-key="calcard"] [data-a="cal-add"][data-n="1"]'); settle(pn, 900)
        assert 'One tracked duration ended.' in toast_text(pn, 'tracked duration')
        st2 = settings(pn, cid)
        assert st2['gameDate'] == {'year': 1, 'dayOfYear': 172} and st2['clock']['weather']['day'] == st['clock']['weather']['day'] + 1 and st2['clock']['minute'] == 720, st2
        assert pn.locator(f'{C} [data-key="tm-notk"]').count() == 1
        # une durée retirée à la main
        pn.click(f'{C} [data-a="tm-light"][data-kind="lantern"]'); top(pn).locator('#f-who').fill('Saz'); ok(pn)
        pn.wait_for_selector(f'{C} .tm-tk:has-text("Saz")', timeout=6000)
        assert '6 h left' in pn.inner_text(f'{C} .tm-tk:has-text("Saz")')
        clean(pn); assert_clean(pn, 'noah voyage')
        # écran du MJ
        go(pn, f'#/c/{cid}/ecran-mj'); pn.wait_for_selector('[data-key="p-time"] [data-key="tm-card"]', timeout=10000); settle(pn, 400)
        assert '12:00 pm' in pn.inner_text('[data-key="p-time"]') and 'Lantern' in pn.inner_text('[data-key="p-time"]')
        shot(pn, 'temps_ecran_mj_en_1366')

        # Julien, joueur francophone au téléphone
        cj, pj = new_page(b, w=390, h=844, real=True)
        login(pj, 'julien'); settle(pj, 800)
        voyage(pj, cid)
        card = pj.locator(C)
        assert pj.inner_text(f'{C} [data-key="tm-time"]') == '12 h 00' and pj.inner_text(f'{C} [data-key="tm-phase"]') == 'midi'
        assert '°C' in pj.inner_text(f'{C} [data-key="tm-wtext"]'), pj.inner_text(f'{C} [data-key="tm-wtext"]')
        assert 'Lanterne' in card.inner_text() and 'reste 6 h' in card.inner_text(), card.inner_text()
        assert card.locator('[data-a^="tm-"]').count() == 0, 'aucune commande du MJ pour un joueur'
        assert card.locator('[data-a="tr-eat"]').count() == 1
        assert '12 h 00' in pj.inner_text('[data-key="tm-line"]')
        no_overflow(pj, 'temps au téléphone')
        pj.locator('[data-key="tmcard"]').scroll_into_view_if_needed(); settle(pj, 300)
        shot(pj, 'temps_voyage_fr_390')
        clean(pj); assert_clean(pj, 'julien')
        cj.close()
    finally:
        api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'clock': before.get('clock'), 'gameDate': before.get('gameDate')}})
        cn.close()
