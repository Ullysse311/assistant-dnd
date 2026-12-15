# -*- coding: utf-8 -*-
"""4.3 (chantier cartographes) « Carte des joueurs », contre le VRAI serveur (run.py --real).
Une région en hexagones publiée par noah (MJ, anglais) ; julien (joueur, français, téléphone 390) y pose un repère
incertain et trace une rivière à la souris ; sarah (joueuse, anglais, PC 1366) trace la même rivière autrement : les deux
restent côte à côte, signées, et julien voit arriver le tracé de sarah sans recharger. sarah ne peut pas retirer le
repère de julien ; noah le peut, et masque la carte des joueurs d'un geste (julien ne la voit plus), puis la montre.
Puis une carte des joueurs seule (parchemin vierge) créée par sarah au téléphone, regardée par l'invité au PC (français).
Captures : test/e2e/shots/cj_*.png."""
import math
from lib import test, new_page, login, settle, go, shot, no_overflow, low_contrast, assert_clean


def rle(s):
    out, i = [], 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out.append(s[i] + (str(j - i) if j - i > 1 else ''))
        i = j
    return ''.join(out)


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def region(pn, cid):
    """Petite région en hexagones (plaine, forêt, collines, montagnes, eau, marais), publiée au groupe."""
    HC, HR, HS = 12, 8, 34
    hw, hh = round(HS * (1.5 * HC + 0.5)), round(HS * math.sqrt(3) * (HR + 0.5))
    rows = ['ppppffffhhmm', 'pppfffffhhmm', 'ppwwffphhhmm', 'pwwwpppphhhm', 'ppwpppsshhhm', 'pppppsssshhh', 'ffpppssspphh', 'fffppppppphh']
    m = api(pn, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'map', 'title': 'Vale of Reeds', 'visibility': 'group', 'data': {
        'grid': {'kind': 'hex', 'orient': 'flat', 'cols': HC, 'rows': HR, 'cell': HS, 'ox': 0, 'oy': 0, 'cells': rle(''.join(rows))}, 'width': hw, 'height': hh}})
    assert m['status'] == 201, m
    return m['body']['id']


def ouvrir(p, cid, mid=''):
    go(p, f'#/c/{cid}/carte-joueurs' + (f'/{mid}' if mid else ''))
    p.wait_for_selector('.cj-pz', timeout=10000)
    settle(p, 500)


def boite(p):
    b = p.locator('.cj-pz').bounding_box()
    assert b and b['width'] > 200, b
    return b


def outil(p, v):
    p.locator(f'.cj-barre label:has(input[name="cj-outil"][value="{v}"])').click()
    settle(p, 200)


def certitude(p, v):
    p.locator(f'.cj-barre label:has(input[name="cj-sur"][value="{v}"])').click()
    settle(p, 150)


def tracer(p, b, y0, amp=0.04):
    """Un trait à la souris de gauche à droite (une rivière qui ondule)."""
    p.mouse.move(b['x'] + b['width'] * 0.08, b['y'] + b['height'] * y0)
    p.mouse.down()
    for i in range(1, 26):
        p.mouse.move(b['x'] + b['width'] * (0.08 + 0.034 * i), b['y'] + b['height'] * (y0 + amp * math.sin(i / 3)), steps=2)
    p.mouse.up()


def verifier(p, label, nom):
    no_overflow(p, label)
    lc = low_contrast(p)
    assert lc == [], f'{label} : contrastes {lc}'
    # cibles tactiles : repères et éléments de la liste font 44 px au moins
    petits = p.evaluate('''() => [...document.querySelectorAll('.cj-rep, .cj-li, .cj-pick, .cj-barre .seg label > span, .cj-barre .btn, .cj-detail .btn, .cj-detail .iconbtn, .cj-zoom .iconbtn, .cj-tete .btn')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map((e) => e.className + ' ' + Math.round(e.getBoundingClientRect().height))''')
    assert petits == [], f'{label} : cibles trop petites {petits}'
    # au téléphone, la capture montre la carte et ses outils (sous l'en-tête)
    p.evaluate("() => { const z = document.querySelector('.cj-zoom'); if (z && innerWidth < 900) scrollTo(0, z.getBoundingClientRect().top + scrollY - 110); }")
    settle(p, 200)
    shot(p, nom)
    clean(p)
    assert_clean(p, label)


@test('cartographes : repère et rivière (390 FR), même rivière autrement (1366 EN), temps réel, retrait et masque du MJ', real=True)
def t_calque(b):
    ctxs = []
    try:
        cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
        ctxs.append(cn)
        login(pn, 'noah')
        pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
        cid = pn.evaluate("location.hash.split('/')[2]")
        mid = region(pn, cid)
        # la carte mène à la carte des joueurs
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('.view-carte a[href*="carte-joueurs"]', timeout=10000)

        # ---- julien, téléphone, français : un repère incertain et une rivière
        cj, pj = new_page(b, w=390, h=844, real=True)
        ctxs.append(cj)
        login(pj, 'julien'); settle(pj, 400)
        ouvrir(pj, cid, mid)
        assert pj.locator('.cj-pz .cj-fond.cj-pale').count() == 1, 'carte du MJ en pâle dessous'
        haut = pj.evaluate("document.querySelector('.cj-pz').getBoundingClientRect().top")
        assert haut < 844 * 0.55, f'au téléphone, la carte se voit sans défiler (haut à {haut} px)'
        pj.wait_for_selector('.cj-fond svg', timeout=10000)
        outil(pj, 'p')
        bx = boite(pj)
        pj.mouse.click(bx['x'] + bx['width'] * 0.3, bx['y'] + bx['height'] * 0.35)
        pj.wait_for_selector('dialog.sheet[open] #f-nom', timeout=8000)
        pj.fill('dialog.sheet[open] #f-nom', 'Gué du Loup')
        pj.fill('dialog.sheet[open] #f-note', 'Vu de loin, au crépuscule.')
        pj.locator('dialog.sheet[open] label:has(input[name="sur"][value="0"])').click()
        pj.click('dialog.sheet[open] [data-ok]')
        pj.wait_for_selector('.cj-rep', timeout=8000); settle(pj, 300)
        rep = pj.locator('.cj-rep').first
        assert 'Gué du Loup' in rep.get_attribute('aria-label') and 'cj-doute' in rep.get_attribute('class')
        outil(pj, 't')
        tracer(pj, boite(pj), 0.6)
        pj.wait_for_selector('.cj-tr', timeout=8000); settle(pj, 400)
        assert pj.locator('.cj-tr.cj-g-riviere').count() == 1
        pj.locator('.cj-li').first.click(); settle(pj, 300)
        assert pj.locator('.cj-detail').count() == 1 and 'Julien' in pj.locator('.cj-detail').inner_text()
        verifier(pj, 'julien 390 fr', 'cj_joueur_fr_390')

        # ---- sarah, PC, anglais : la même rivière, autrement (incertaine) ; julien la voit arriver
        cs, ps = new_page(b, w=1366, h=900, real=True, lang='en')
        ctxs.append(cs)
        login(ps, 'sarah'); settle(ps, 400)
        ouvrir(ps, cid, mid)
        ps.wait_for_selector('.cj-tr', timeout=8000)
        outil(ps, 't')
        certitude(ps, '0')
        tracer(ps, boite(ps), 0.66, amp=0.06)
        ps.wait_for_function("document.querySelectorAll('.cj-tr').length === 2", timeout=8000); settle(ps, 300)
        assert ps.locator('.cj-tr.cj-doute').count() == 1, 'son tracé incertain, en pointillés'
        sigs = sorted(ps.locator('.cj-sig').all_inner_texts())
        assert sigs == ['J', 'S'], sigs
        pj.wait_for_function("document.querySelectorAll('.cj-tr').length === 2", timeout=8000)
        # le repère de julien : sarah le lit, sans pouvoir le corriger ni le retirer
        outil(ps, 'voir')
        ps.locator('.cj-li', has_text='Gué du Loup').click(); settle(ps, 300)
        assert ps.locator('.cj-detail').count() == 1
        assert ps.locator('.cj-detail [data-a="cj-retirer"], .cj-detail [data-a="cj-corriger"]').count() == 0
        verifier(ps, 'sarah 1366 en', 'cj_joueur_en_1366')

        # ---- noah (MJ) : retire le repère mal placé (Annuler le remet), masque d'un geste, puis montre
        ouvrir(pn, cid, mid)
        pn.wait_for_function("document.querySelectorAll('.cj-tr').length === 2", timeout=8000)
        pn.locator('.cj-li', has_text='Gué du Loup').click(); settle(pn, 300)
        assert pn.locator('.cj-detail [data-a="cj-corriger"]').count() == 0, 'le MJ ne réécrit pas le souvenir d’un joueur'
        pn.click('.cj-detail [data-a="cj-retirer"]')
        pn.wait_for_function("document.querySelectorAll('.cj-rep').length === 0", timeout=8000)
        pn.locator('.toast .toast-a').first.click()
        pn.wait_for_selector('.cj-rep', timeout=8000)
        pn.click('[data-a="cj-masque"]')
        pn.wait_for_selector('[data-key="cj-masque"]', timeout=8000); settle(pn, 300)
        assert pn.locator('.cj-tr').count() == 2, 'le MJ voit toujours la carte des joueurs'
        pj.wait_for_selector('[data-key="cj-masque"]', timeout=8000); settle(pj, 300)
        assert pj.locator('.cj-tr').count() == 0 and pj.locator('.cj-rep').count() == 0 and pj.locator('.cj-barre').count() == 0
        verifier(pn, 'noah 1366 en (masquée)', 'cj_mj_en_1366_masque')
        verifier(pj, 'julien 390 fr (masquée)', 'cj_joueur_fr_390_masque')
        pn.click('[data-a="cj-masque"]')
        pj.wait_for_function("document.querySelectorAll('.cj-tr').length === 2", timeout=8000)
        # la carte du MJ n'a pas bougé (même version)
        e = api(pn, 'GET', f'/api/campaigns/{cid}/entries/{mid}')['body']
        assert e['version'] == 1 and 'calque' not in (e.get('data') or {}), e.get('version')
        # retour à la carte : ses gestes répondent toujours (gestionnaire de la carte, pas celui de la carte des joueurs)
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('.view-carte .ct-pz', timeout=10000); settle(pn, 400)
        bc = pn.locator('.view-carte .ct-pz').bounding_box()
        pn.mouse.move(bc['x'] + bc['width'] / 2, bc['y'] + bc['height'] / 2); pn.mouse.down()
        pn.mouse.move(bc['x'] + bc['width'] / 2 + 60, bc['y'] + bc['height'] / 2 + 20, steps=6); pn.mouse.up(); settle(pn, 200)
        clean(pn); assert_clean(pn, 'carte du MJ après la carte des joueurs')
    finally:
        for c in ctxs:
            c.close()


@test('cartographes : carte des joueurs seule sur parchemin vierge (390 EN), regardée par l’invité (1366 FR)', real=True)
def t_seule(b):
    ctxs = []
    try:
        cs, ps = new_page(b, w=390, h=844, real=True, lang='en')
        ctxs.append(cs)
        login(ps, 'sarah'); settle(ps, 400)
        cid = ps.evaluate("location.hash.split('/')[2]")
        go(ps, f'#/c/{cid}/carte-joueurs')
        ps.wait_for_selector('[data-a="cj-new"]', timeout=10000)
        ps.click('[data-a="cj-new"]')
        ps.wait_for_selector('dialog.sheet[open] #f-title', timeout=8000)
        ps.fill('dialog.sheet[open] #f-title', 'What we remember')
        ps.click('dialog.sheet[open] [data-ok]')
        ps.wait_for_selector('.cj-pz .cj-parchemin', timeout=10000); settle(ps, 400)
        assert ps.locator('.cj-pale').count() == 0, 'une carte des joueurs seule n’est pas pâlie'
        mid = ps.evaluate("location.hash.split('/')[4]")
        outil(ps, 'p')
        bx = boite(ps)
        ps.mouse.click(bx['x'] + bx['width'] * 0.55, bx['y'] + bx['height'] * 0.45)
        ps.wait_for_selector('dialog.sheet[open] #f-nom', timeout=8000)
        ps.fill('dialog.sheet[open] #f-nom', 'Old mill')
        ps.click('dialog.sheet[open] [data-ok]')
        ps.wait_for_selector('.cj-rep', timeout=8000); settle(ps, 300)
        outil(ps, 't')
        ps.locator('.cj-barre label:has(input[name="cj-genre"][value="chemin"])').click()
        tracer(ps, boite(ps), 0.7, amp=0.08)
        ps.wait_for_selector('.cj-tr.cj-g-chemin', timeout=8000); settle(ps, 300)
        verifier(ps, 'sarah 390 en (seule)', 'cj_seule_en_390')

        cv, pv = new_page(b, w=1366, h=900, real=True)
        ctxs.append(cv)
        login(pv, 'visiteur'); settle(pv, 400)
        ouvrir(pv, cid, mid)
        pv.wait_for_selector('.cj-rep', timeout=8000)
        assert pv.locator('.cj-tr').count() == 1 and pv.locator('[data-a="cj-new"]').count() == 0
        assert pv.locator('input[name="cj-outil"]').count() == 0, 'un invité regarde sans tracer'
        pv.locator('.cj-li', has_text='Old mill').click(); settle(pv, 300)
        assert pv.locator('.cj-detail [data-a="cj-retirer"]').count() == 0
        verifier(pv, 'invité 1366 fr', 'cj_invite_fr_1366')
        r = api(pv, 'POST', f'/api/campaigns/{cid}/entries/{mid}/calque', {'op': 'add', 'k': 'p', 'x': 0.1, 'y': 0.1, 'nom': 'x'})
        assert r['status'] == 403, r
        clean(pv)
    finally:
        for c in ctxs:
            c.close()
