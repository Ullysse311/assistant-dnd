# -*- coding: utf-8 -*-
"""2.9 (M12) suivants et mercenaires, contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) engage un garde pour une expédition validée depuis l'écran « Hirelings » (bloc de la
référence, demi-part du butin, confié à julien, avance demandée au groupe) ; un porteur payé par la caisse de la guilde
s'ajoute. julien (Tobin, français, téléphone 390) voit le garde et la demande de paiement : rien n'est débité avant qu'il
paie lui-même, de la bourse de Tobin. En combat, julien fait entrer le garde depuis Mon tour (initiative lancée) ; noah
le blesse depuis la ligne du combat (les PV de sa fiche suivent) ; au tour du garde, julien passe le tour. Fin de la
sortie : noah solde (jours servis, demi-part notée sur le butin) ; julien voit la part du garde dans le butin.
Pas de débordement à 390 ni à 1366, contraste AA, aucun mot français chez noah (hors noms propres)."""
import datetime
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, low_contrast, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Suivants?|Engager|Porteur|Garde|Salaire|Payer|Refuser|jours?|Solder)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse', 'Tobin']
TOP = 'dialog.sheet[open]:not(.out)'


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


def cp_of(m):
    m = m or {}
    return int(m.get('cp', 0)) + 10 * int(m.get('sp', 0)) + 50 * int(m.get('ep', 0)) + 100 * int(m.get('gp', 0)) + 1000 * int(m.get('pp', 0))


@test('suivants : engager un garde, payer avec l’accord du joueur, combat avec le garde, solder la sortie', real=True)
def t_suivants(b):
    cJ, pJ, cid = open_as(b, 'julien', lang='fr')
    cN, pN, _ = open_as(b, 'noah', w=1366, h=900, lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        tobin = [c for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c['mine'] and c['status'] == 'active'][0]
        jid = tobin['ownerId']
        r = api(pJ, 'POST', f'{B}/characters/{tobin["id"]}/actions', {'action': 'money', 'args': {'amount': 20, 'unit': 'gp'}})
        assert r['status'] == 200, r
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        day = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
        e = api(pJ, 'POST', f'{B}/entries', {'type': 'expedition', 'title': 'Durnhold Mines', 'visibility': 'group', 'collab': True,
                'data': {'status': 'proposed', 'goal': 'Map the old mines', 'date': day, 'time': '20:00', 'max': 4, 'signups': [{'userId': jid, 'characterId': tobin['id']}], 'gmApproved': False}})
        assert e['status'] == 201, e
        e = e['body']
        r = api(pN, 'PATCH', f"{B}/entries/{e['id']}", {'data': {**e['data'], 'status': 'scheduled', 'gmApproved': True}, 'ifVersion': e['version']})
        assert r['status'] == 200, r
        sec = f'[data-key="fl-sec-{e["id"]}"]'

        # ---- noah (anglais, 1366) : engager un garde depuis l'écran
        go(pN, f'#/c/{cid}/suivants')
        pN.wait_for_selector('.view-h [data-a="fl-hire"]', timeout=10000); settle(pN, 400)
        pN.click('.view-h [data-a="fl-hire"]')
        pN.wait_for_selector(f'{TOP} [name="role"]', timeout=8000); settle(pN, 300)
        pN.select_option(f'{TOP} [name="exp"]', e['id'])
        pN.select_option(f'{TOP} [name="role"]', 'guard'); settle(pN, 200)
        assert pN.get_attribute(f'{TOP} [name="mon"]', 'placeholder') == 'Guard', pN.get_attribute(f'{TOP} [name="mon"]', 'placeholder')
        assert pN.input_value(f'{TOP} [name="wage"]') == '2', 'salaire qualifié proposé : 2 po par jour'
        pN.fill(f'{TOP} [name="days"]', '2')
        pN.click(f'{TOP} label:has(input[name="share"][value="parts"])')
        pN.select_option(f'{TOP} [name="parts"]', '0.5')
        pN.select_option(f'{TOP} [name="ctrl"]', jid)
        pN.check(f'{TOP} [name="advance"]')
        settle(pN, 200)
        assert '4 gp' in pN.inner_text(f'{TOP} .fl-plan'), pN.inner_text(f'{TOP} .fl-plan')
        left = french_left(pN, TOP); assert not left, f'engager : {left}'
        shot(pN, 'suivants_engager_1366_en')
        pN.click(f'{TOP} [data-ok]')
        pN.wait_for_selector(f'{TOP} [name="role"]', state='detached', timeout=8000)
        pN.wait_for_selector(f'{sec} .fl-item', timeout=10000); settle(pN, 400)
        items = api(pN, 'GET', f'{B}/followers')['body']['items']
        guard = next(f for f in items if f['role'] == 'guard')
        assert guard['ctrl'] == jid and guard['share'] == {'kind': 'parts', 'parts': 0.5} and guard['days'] == 2, guard
        assert guard['cr']['ref'] == 'guard' and guard['wage']['cp'] == 200, guard
        assert guard['pendingCp'] == 400 and guard['paidCp'] == 0, guard
        # un porteur payé par la caisse de la guilde (sans formulaire : par l'API, comme un deuxième engagement)
        r = api(pN, 'POST', f'{B}/followers', {'expeditionId': e['id'], 'role': 'porter', 'days': 2, 'payer': {'kind': 'guild'}, 'advance': True})
        assert r['status'] == 201, r
        porter = r['body']['items'][0]
        assert porter['carry'] > 0 and porter['paidCp'] == porter['contractCp'], porter
        pN.wait_for_selector(f'{sec} [data-key="fl-{porter["id"]}"]', timeout=10000); settle(pN, 400)
        txt = pN.inner_text(sec)
        assert 'Guard' in txt and 'Porter' in txt and 'Controlled by' in txt and 'Paid from the guild coffers' in txt, txt
        left = french_left(pN); assert not left, f'suivants MJ : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        no_overflow(pN, 'suivants MJ 1366')
        shot(pN, 'suivants_mj_1366_en')

        # ---- julien (français, 390) : la demande de paiement ; rien n'est débité avant son accord
        before = cp_of(api(pJ, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet'].get('money'))
        go(pJ, f'#/c/{cid}/suivants')
        pJ.wait_for_selector('.fl-pay [data-a="fl-pay"]', timeout=10000); settle(pJ, 500)
        pay = pJ.inner_text('.fl-pay')
        assert 'Paiements demandés' in pay and 'Guard' in pay and '4 po' in pay and 'bourse de Tobin' in pay, pay
        txt = pJ.inner_text(sec)
        assert 'Tu le contrôles' in txt and 'Porteur' in txt and 'Garde' in txt, txt
        assert cp_of(api(pJ, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet'].get('money')) == before
        assert not low_contrast(pJ), low_contrast(pJ)
        no_overflow(pJ, 'suivants joueur 390')
        shot(pJ, 'suivants_joueur_390_fr')
        pJ.click('.fl-pay [data-a="fl-pay"]')
        pJ.wait_for_selector(f'{TOP} [data-ok]', timeout=5000); settle(pJ, 200)
        assert 'bourse de Tobin' in pJ.inner_text(TOP)
        pJ.click(f'{TOP} [data-ok]')
        pJ.wait_for_selector('.fl-pay', state='detached', timeout=10000); settle(pJ, 400)
        after = cp_of(api(pJ, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet'].get('money'))
        assert after == before - 400, (before, after)
        g = api(pN, 'GET', f'{B}/followers/{guard["id"]}')['body']
        assert g['paidCp'] == 400 and g['pendingCp'] == 0, g

        # ---- la carte de l'expédition et ses préparatifs : les suivants, la charge du porteur
        go(pJ, f'#/c/{cid}/expeditions')
        card = f'[data-key="x-{e["id"]}"]'
        pJ.wait_for_selector(f'{card} .fl-expline', timeout=10000); settle(pJ, 300)
        line = pJ.inner_text(f'{card} .fl-expline')
        assert '2 suivants' in line and 'Guard' in line and 'Porter' in line, line
        pJ.click(f'{card} [data-a="pk-toggle"]')
        pJ.wait_for_selector(f'{card} .pk-fl', timeout=8000); settle(pJ, 300)
        pk = pJ.inner_text(f'{card} .pk-fl')
        assert '2 suivants' in pk and re.search(r'\+\s?150 lb', pk), pk
        no_overflow(pJ, 'préparatifs 390')
        pJ.locator(f'{card} .pk-fl').scroll_into_view_if_needed(); settle(pJ, 200)
        shot(pJ, 'suivants_preparatifs_390_fr')

        # ---- combat : Tobin entre, puis le garde depuis Mon tour (julien le contrôle)
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Goblin den', 'combatants': [{'kind': 'npc', 'name': 'Goblin', 'init': 25, 'hp': 7, 'ac': 15}]})
        assert cb['status'] == 201, cb
        cbid = cb['body']['id']
        r = api(pJ, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'join', 'args': {'characterId': tobin['id'], 'init': 15}})
        assert r['status'] == 200, r
        go(pJ, f'#/c/{cid}/combat')
        sel_join = f'.fl-turnsec [data-a="fl-join"][data-id="{guard["id"]}"]'
        pJ.wait_for_selector(sel_join, timeout=10000); settle(pJ, 400)
        assert 'Mes suivants' in pJ.inner_text('.fl-turnsec'), pJ.inner_text('.fl-turnsec')
        assert pJ.locator(f'.fl-turnsec [data-id="{porter["id"]}"]').count() == 0, 'le porteur n’est pas confié à julien'
        pJ.locator(sel_join).scroll_into_view_if_needed()
        pJ.click(sel_join)
        pJ.wait_for_function(f"() => !document.querySelector('{sel_join}')", timeout=10000); settle(pJ, 500)
        order = api(pN, 'GET', f'{B}/combat')['body']['current']['order']
        ally = next(x for x in order if (x.get('follower') or {}).get('id') == guard['id'])
        assert ally['kind'] == 'ally' and ally['init'] is not None and ally['ownerId'] == jid, ally
        r = api(pN, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'setInit', 'args': {'id': ally['id'], 'init': 10}})
        assert r['status'] == 200, r
        # noah blesse le garde depuis la ligne du combat : les PV de sa fiche suivent
        go(pN, f'#/c/{cid}/combat')
        row = f'.so-cb:has([data-a="cb-init"][data-id="{ally["id"]}"])'
        pN.wait_for_selector(f'{row} [data-a="cb-dmg"]', timeout=10000); settle(pN, 400)
        assert pN.locator(f'{row} [data-a="cb-hide"]').count() == 0, 'un suivant ne se cache pas'
        hp0 = api(pN, 'GET', f'{B}/followers/{guard["id"]}')['body']['cr']['hp']
        pN.click(f'{row} [data-a="cb-dmg"]')
        pad(pN, 3, mode='damage')
        pN.wait_for_function(f"() => /{hp0['max'] - 3}\\s*\\/\\s*{hp0['max']}/.test(document.querySelector('{row}')?.innerText || '')", timeout=8000); settle(pN, 400)
        g = api(pN, 'GET', f'{B}/followers/{guard["id"]}')['body']
        assert g['cr']['hp']['current'] == hp0['max'] - 3, g['cr']['hp']
        left = french_left(pN); assert not left, f'combat MJ : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        no_overflow(pN, 'combat MJ 1366')
        shot(pN, 'suivants_combat_mj_1366_en')
        # le tour du garde : julien le voit (PV à jour) et le passe
        for _ in range(2):
            r = api(pN, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'next', 'args': {}})
            assert r['status'] == 200, r
        assert r['body']['turnId'] == ally['id'], r['body'].get('turnId')
        pJ.wait_for_selector('.fl-turnsec [data-a="fl-end"]', timeout=10000); settle(pJ, 500)
        tour = pJ.inner_text('.fl-turnsec')
        assert 'Fin du tour de Guard' in tour and re.search(rf"{hp0['max'] - 3}\s*/\s*{hp0['max']}", tour), tour
        pJ.locator('.fl-turnsec .cr-turn').scroll_into_view_if_needed(); settle(pJ, 200)
        assert not low_contrast(pJ, '.fl-turnsec'), low_contrast(pJ, '.fl-turnsec')
        no_overflow(pJ, 'tour du garde 390')
        shot(pJ, 'suivants_tour_390_fr')
        pJ.click('.fl-turnsec [data-a="fl-end"]')
        pJ.wait_for_selector('.fl-turnsec [data-a="fl-end"]', state='detached', timeout=8000)
        now = api(pN, 'GET', f'{B}/combat')['body']['current']
        assert now['turnId'] != ally['id'] and now['round'] == 2, (now['turnId'], now['round'])
        api(pN, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'end', 'args': {}})

        # ---- moral (règle maison, éteinte par défaut) : noah l'allume ; le test est tiré et seulement montré
        go(pN, f'#/c/{cid}/suivants')
        pN.wait_for_selector('.fl-rules > summary', timeout=10000); settle(pN, 300)
        assert pN.locator('.fl-mo').count() == 0, 'moral éteint par défaut'
        pN.click('.fl-rules > summary'); settle(pN, 200)
        pN.click('.fl-rules [data-a="fl-mo-rule"]')
        gcard = f'[data-key="fl-{guard["id"]}"]'
        pN.wait_for_selector(f'{gcard} .fl-mo [data-op="test"]', timeout=10000); settle(pN, 300)
        assert 'Morale 7/12' in pN.inner_text(f'{gcard} .fl-mo').replace('\n', ' ').replace(' /', '/'), pN.inner_text(f'{gcard} .fl-mo')
        pN.click(f'{gcard} .fl-mo [data-op="test"]')
        pN.wait_for_selector(f'{gcard} .fl-mo-test', timeout=8000); settle(pN, 300)
        assert '2d6' in pN.inner_text(f'{gcard} .fl-mo-test')
        g = api(pN, 'GET', f'{B}/followers/{guard["id"]}')['body']
        assert g['status'] == 'hired' and g['morale']['value'] == 7 and g['morale']['test'], g.get('morale')
        left = french_left(pN); assert not left, f'moral : {left}'
        assert not low_contrast(pN, gcard), low_contrast(pN, gcard)
        no_overflow(pN, 'moral 1366')
        pN.locator(f'{gcard} .fl-mo').scroll_into_view_if_needed(); settle(pN, 200)
        shot(pN, 'suivants_moral_1366_en')
        pN.click(f'{gcard} .fl-mo-test [data-outcome="hold"]')
        pN.wait_for_selector(f'{gcard} .fl-mo-test', state='detached', timeout=8000)

        # ---- fin de la sortie : un butin, puis « Settle the outing » (demi-part du garde notée)
        lt = api(pJ, 'POST', f'{B}/entries', {'type': 'loot', 'title': 'Durnhold hoard', 'visibility': 'group', 'collab': True, 'data': {'coins': {'gp': 100}, 'items': [], 'participants': [jid], 'settled': False}})
        assert lt['status'] == 201, lt
        go(pN, f'#/c/{cid}/suivants')
        pN.wait_for_selector(f'{sec} [data-a="fl-settle"]', timeout=10000); settle(pN, 400)
        pN.click(f'{sec} [data-a="fl-settle"]')
        pN.wait_for_selector(f'{TOP} [name="loot"]', timeout=8000); settle(pN, 300)
        pN.select_option(f'{TOP} [name="loot"]', lt['body']['id'])
        settle(pN, 200)
        assert 'Will be requested from the payers' in pN.inner_text(f'{TOP} .fl-plan'), pN.inner_text(f'{TOP} .fl-plan')
        left = french_left(pN, TOP); assert not left, f'solder : {left}'
        no_overflow(pN, 'solder 1366')
        shot(pN, 'suivants_solder_1366_en')
        pN.click(f'{TOP} [data-ok]')
        pN.wait_for_selector(f'{TOP} [name="loot"]', state='detached', timeout=8000)
        pN.wait_for_selector(f'{sec} .fl-gone', timeout=10000); settle(pN, 400)
        g = api(pN, 'GET', f'{B}/followers/{guard["id"]}')['body']
        assert g['status'] == 'ended' and g['shares'][0]['lootId'] == lt['body']['id'], g
        loot = api(pN, 'GET', f"{B}/entries/{lt['body']['id']}")['body']
        assert any(x['id'] == guard['id'] and x['kind'] == 'parts' for x in loot['data']['followers']), loot['data']
        # julien : la part du garde sort du partage, dans le butin
        go(pJ, f'#/c/{cid}/butin')
        pJ.wait_for_selector(f'[data-key="l-{lt["body"]["id"]}"] .fl-lootshares', timeout=10000); settle(pJ, 400)
        card = pJ.inner_text(f'[data-key="l-{lt["body"]["id"]}"]')
        assert 'Parts des suivants' in card and 'Guard' in card, card
        no_overflow(pJ, 'butin 390')
        pJ.locator(f'[data-key="l-{lt["body"]["id"]}"]').scroll_into_view_if_needed(); settle(pJ, 200)
        shot(pJ, 'suivants_butin_390_fr')

        # ---- les mêmes écrans dans l'autre format : julien au PC, noah au téléphone
        pJ.set_viewport_size({'width': 1366, 'height': 900})
        go(pJ, f'#/c/{cid}/suivants')
        pJ.wait_for_selector(f'{sec} .fl-gone', timeout=10000); settle(pJ, 400)
        pJ.click(f'{sec} .fl-gone > summary'); settle(pJ, 300)
        assert 'Contrat terminé' in pJ.inner_text(sec), pJ.inner_text(sec)
        no_overflow(pJ, 'suivants joueur 1366')
        shot(pJ, 'suivants_joueur_1366_fr')
        pN.set_viewport_size({'width': 390, 'height': 844})
        go(pN, f'#/c/{cid}/suivants')
        pN.wait_for_selector(f'{sec} .fl-gone', timeout=10000); settle(pN, 400)
        pN.click(f'{sec} .fl-gone > summary'); settle(pN, 300)
        left = french_left(pN); assert not left, f'suivants MJ 390 : {left}'
        no_overflow(pN, 'suivants MJ 390')
        shot(pN, 'suivants_mj_390_en')
        clean(pN); clean(pJ)
        assert_clean(pN, 'noah'); assert_clean(pJ, 'julien')
    finally:
        cN.close(); cJ.close()
