# -*- coding: utf-8 -*-
"""Marchand contre le VRAI serveur (run.py --real) : Noah (MJ, anglais, PC) tire une officine de village aux prix chers
dans Générateurs → Marchand, retire un article, l'enregistre et suit le lien vers Butin → Marchands ; la boutique est
fermée (privée) ; le scénario fixe ses articles (Corde, Potion de guérison, Torche à stock illimité) pour la suite ;
Noah l'ouvre à la table et passe la Corde à 1,5 po. Julien (joueur, français, téléphone) voit la bourse de Tobin, achète
deux Cordes (bourse et sac à jour), annule depuis le message (argent rendu, stock remis), se voit refuser la Potion trop
chère, achète trois Torches. Noah voit la vente « Sold: Tobin… ×3 » et ferme la boutique (annulable). Aucun débordement ; console
propre ; captures « marchand_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
ROPE = {'k': 'equipement', 'id': 'rope', 'n': 'Rope', 'fr': 'Corde', 'cp': 100, 'qty': 3, 'args': {'name': 'Corde', 'nameEn': 'Rope', 'cat': 'gear', 'weight': 5, 'value': 1}}
POTION = {'k': 'objet', 'id': 'potion-of-healing', 'n': 'Potion of Healing', 'fr': 'Potion de guérison', 'cp': 5000, 'qty': 1, 'rar': 'common',
          'args': {'name': 'Potion de guérison', 'nameEn': 'Potion of Healing', 'cat': 'consumable', 'rarity': 'common'}}
TORCH = {'k': 'equipement', 'id': 'torch', 'n': 'Torch', 'fr': 'Torche', 'cp': 1, 'qty': None, 'args': {'name': 'Torche', 'nameEn': 'Torch', 'cat': 'consumable', 'weight': 1}}


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e
                   and 'status of 400 (Bad Request)' not in e]  # refus attendu : Potion trop chère


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click(); settle(p, 900)


def shops(p, cid):
    return api(p, 'GET', f'/api/campaigns/{cid}/entries?type=shop&limit=100')['body']['items']


def tobin(p, cid):
    return next(c for c in api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']['items'] if c['mine'] and c['name'].startswith('Tobin'))


def purse_cp(c):
    m = c['sheet'].get('money') or {}
    return (m.get('pp', 0) * 1000) + (m.get('gp', 0) * 100) + (m.get('ep', 0) * 50) + (m.get('sp', 0) * 10) + m.get('cp', 0)


def qty_of(c, name_en):
    return sum(int(x.get('qty') or 1) for x in c['sheet'].get('inventory') or [] if x.get('nameEn') == name_en)


def merchants(p, cid, sid):
    go(p, f'#/c/{cid}/butin?shop={sid}')
    p.wait_for_selector(f'[data-key="shop-{sid}"]', timeout=8000); settle(p, 600)


@test('marchand : boutique tirée selon le lieu, enregistrée, ouverte à la table ; achat dans le sac, annulation, refus, vente vue par le MJ', real=True)
def t_marchand(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    for s in shops(pn, cid):
        api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{s['id']}")
    sid = None
    try:
        # Générateurs → Marchand : officine de village, prix chers
        go(pn, f'#/c/{cid}/generateurs?kind=shop')
        pn.wait_for_selector('[data-key="panel-shop"] [data-a="shop-roll"]:not([disabled])', timeout=10000); settle(pn, 300)
        assert pn.locator('.ptab[aria-selected="true"]').inner_text().strip() == 'Merchant'
        pn.select_option('#shop-size', 'village'); settle(pn, 300)
        assert 'Mundane items up to 50 gp' in pn.inner_text('[data-key="shop-info"]'), pn.inner_text('[data-key="shop-info"]')
        pn.select_option('#shop-kind', 'alchemist'); settle(pn, 200)
        pn.click('label:has(input[name="shop-markup"][value="dear"])'); settle(pn, 200)
        pn.click('[data-a="shop-roll"]'); settle(pn, 500)
        pv = pn.locator('[data-key="shop-preview"]')
        assert 'Apothecary' in pn.inner_text('[data-key="shop-title"]') and 'Village · Dear' in pv.inner_text(), pv.inner_text()
        n = pn.locator('[data-key="shop-lines"] > li').count()
        assert n >= 3, f'{n} articles seulement'
        prices = pn.locator('[data-key="shop-lines"] .shop-price').all_inner_texts()
        assert all(any(u in x for u in ('gp', 'sp', 'cp', 'pp')) for x in prices), prices
        pn.locator('[data-a="shop-drop"]').first.click(); settle(pn, 300)
        assert pn.locator('[data-key="shop-lines"] > li').count() == n - 1
        no_overflow(pn, 'marchand générateur au PC')
        shot(pn, 'marchand_tirage_en_1366')
        pn.click('[data-a="shop-save"]'); settle(pn, 900)
        pn.wait_for_selector('.toast', timeout=6000)
        assert 'Shop saved (private)' in pn.inner_text('.toast'), pn.inner_text('.toast')
        saved = shops(pn, cid)
        assert len(saved) == 1 and saved[0]['visibility'] == 'private' and len(saved[0]['data']['lines']) == n - 1, saved
        sh = saved[0]; sid = sh['id']
        assert all(isinstance(x.get('cp'), int) and x['cp'] > 0 and x.get('args', {}).get('name') for x in sh['data']['lines']), sh['data']['lines']
        pn.click('[data-key="shop-open"]'); settle(pn, 900)
        pn.wait_for_selector(f'[data-key="shop-{sid}"]', timeout=8000)
        assert pn.locator('input[name="wktab"][value="shops"]').is_checked()
        # articles fixés pour la suite (le tirage est aléatoire)
        r = api(pn, 'PATCH', f'/api/campaigns/{cid}/entries/{sid}', {'data': {**sh['data'], 'lines': [ROPE, POTION, TORCH]}, 'ifVersion': sh['version']})
        assert r['status'] == 200, r
        pn.reload(); settle(pn, 1200)
        merchants(pn, cid, sid)
        card = pn.locator(f'[data-key="shop-{sid}"]')
        assert 'Closed shop' in card.inner_text(), card.inner_text()
        # ouverte à la table, Corde à 1,5 po
        card.locator('[data-a="wk-vis"]').click()
        top(pn).locator('label.wk-visopt:has(input[value="group"])').click(); ok(pn)
        if pn.locator(TOP).count():
            ok(pn)  # confirmation « visible par le groupe », une seule fois par compte
        pn.wait_for_function(f"!document.querySelector('[data-key=\"shop-{sid}\"] [data-key=\"shop-closed\"]')", timeout=6000)
        card.locator('[data-a="shop-price"][data-i="0"]').click()
        d = top(pn)
        assert 'Price of Rope' in d.inner_text()
        d.locator('#f-gp').fill('1.5'); d.locator('#f-left').fill('3'); ok(pn)
        pn.wait_for_selector(f'[data-key="shop-{sid}"] [data-key="sp-0"]:has-text("1 gp 5 sp")', timeout=6000)
        assert 'unlimited' not in card.inner_text() and 'in stock' in card.locator('[data-key="si-2-torch"]').inner_text()
        line = shops(pn, cid)[0]['data']['lines'][0]
        assert line['cp'] == 150 and line['qty'] == 3, line

        # Julien (téléphone, français) : bourse de Tobin, deux Cordes
        cj, pj = new_page(b, w=390, h=844, real=True)
        login(pj, 'julien'); settle(pj, 800)
        t0 = tobin(pj, cid)
        cp0, rope0, torch0 = purse_cp(t0), qty_of(t0, 'Rope'), qty_of(t0, 'Torch')
        assert cp0 >= 300, f'bourse de Tobin : {cp0} pc'
        merchants(pj, cid, sid)
        assert 'Bourse de Tobin' in pj.inner_text('[data-key="shop-buyer"]'), pj.inner_text('[data-key="shop-buyer"]')
        c = pj.locator(f'[data-key="shop-{sid}"]')
        assert 'Corde' in c.inner_text() and '1 po 5 pa' in c.inner_text() and 'Potion de guérison' in c.inner_text(), c.inner_text()
        assert c.locator('[data-a="shop-price"]').count() == 0 and c.locator('[data-a="shop-del"]').count() == 0, 'pas d’outils du MJ pour un joueur'
        no_overflow(pj, 'marchands au téléphone')
        shot(pj, 'marchand_boutique_fr_390')
        c.locator('[data-a="shop-buy"][data-i="0"]').click()
        d = top(pj)
        assert 'Acheter Corde' in d.inner_text() and '1 po 5 pa l’unité' in d.inner_text(), d.inner_text()
        d.locator('#f-qty').fill('2'); ok(pj)
        pj.wait_for_selector('.toast .toast-a', timeout=6000)
        assert 'achète Corde ×2 pour 3 po' in pj.inner_text('.toast'), pj.inner_text('.toast')
        t1 = tobin(pj, cid)
        assert purse_cp(t1) == cp0 - 300 and qty_of(t1, 'Rope') == rope0 + 2, (purse_cp(t1), qty_of(t1, 'Rope'))
        pj.wait_for_selector(f'[data-key="shop-{sid}"] [data-key="si-0-rope"]:has-text("1 en stock")', timeout=6000)
        shot(pj, 'marchand_achat_fr_390')
        # annulation depuis le message : argent rendu, Corde retirée, stock remis
        pj.click('.toast .toast-a'); settle(pj, 1200)
        pj.wait_for_selector(f'[data-key="shop-{sid}"] [data-key="si-0-rope"]:has-text("3 en stock")', timeout=6000)
        t2 = tobin(pj, cid)
        assert purse_cp(t2) == cp0 and qty_of(t2, 'Rope') == rope0, (purse_cp(t2), qty_of(t2, 'Rope'))
        # Potion trop chère : refus, rien vendu
        if cp0 < 5000:
            c.locator('[data-a="shop-buy"][data-i="1"]').click()
            assert 'Acheter Potion de guérison pour 50 po (Tobin' in top(pj).inner_text(), top(pj).inner_text()
            ok(pj)
            pj.wait_for_selector('.toast:has-text("Pas assez d’argent")', timeout=6000)
            assert purse_cp(tobin(pj, cid)) == cp0
            assert not (shops(pj, cid)[0]['data']['lines'][1].get('sold') or []), 'rien vendu'
        # trois Torches (stock illimité)
        c.locator('[data-a="shop-buy"][data-i="2"]').click()
        d = top(pj); d.locator('#f-qty').fill('3'); ok(pj)
        pj.wait_for_selector('.toast:has-text("Torche ×3 pour 3 pc")', timeout=6000)
        assert qty_of(tobin(pj, cid), 'Torch') == torch0 + 3
        clean(pj); assert_clean(pj, 'julien')

        # Noah voit la vente, puis ferme la boutique (annulable)
        pn.reload(); settle(pn, 1200)
        merchants(pn, cid, sid)
        sold = pn.inner_text(f'[data-key="shop-{sid}"] [data-key="si-2-torch"]')
        assert 'Sold: Tobin' in sold and '×3' in sold, sold
        assert pn.locator(f'[data-key="shop-{sid}"] [data-a="shop-buy"]').count() == 0, 'le MJ n’achète pas dans sa boutique'
        no_overflow(pn, 'marchands au PC')
        shot(pn, 'marchand_mj_en_1366')
        sale = shops(pn, cid)[0]['data']['lines'][2]['sold'][0]
        r = api(pj, 'POST', f'/api/campaigns/{cid}/shops/{sid}/refund', {'i': 2, 'saleId': sale['id']})
        assert r['status'] == 200, r
        assert qty_of(tobin(pj, cid), 'Torch') == torch0 and purse_cp(tobin(pj, cid)) == cp0
        pn.locator(f'[data-key="shop-{sid}"] [data-a="shop-del"]').click(); ok(pn)
        pn.wait_for_selector('.toast:has-text("deleted")', timeout=6000)
        pn.wait_for_selector('[data-key="shop-none"]', timeout=6000)
        sid = None
        clean(pn); assert_clean(pn, 'noah')
        cj.close()
    finally:
        if sid:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{sid}')
        cn.close()
