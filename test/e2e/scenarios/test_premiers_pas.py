# -*- coding: utf-8 -*-
"""Premiers pas (3.2, lot 10, chantier accessibilite-premiers-pas ; vrai serveur : run.py --real).
1. Campagne d'essai en joueur (UX7), FR au téléphone : offre du hall, un geste pour l'ouvrir, guide pas à pas (fiche, dés,
   combat, PNJ, carte, fin) avec « Y aller » et « C'est fait », isolée (un autre compte ne la lit pas, l'administrateur ne
   la voit pas parmi les campagnes du serveur), puis supprimée d'un geste depuis le bandeau du guide.
2. Campagne d'essai en MJ, EN au PC : étapes du MJ (PNJ, carte, combat, écran du MJ…), suppression d'un geste depuis le
   hall ; l'entrée directe dans la seule vraie campagne n'est pas gênée par l'essai.
Captures (après) : téléphone 390 px et PC 1366 px, une famille claire et une sombre."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, low_contrast, assert_clean, PASSWORD


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def connecter(b, user, w=390, h=844, lang='fr', touch=True, scheme='light'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch, scheme=scheme)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    settle(p, 500)
    p.errors.clear()  # 401 de GET /api/me avant la connexion
    return ctx, p


def bandeau(p):
    p.wait_for_selector('.bac-guide', timeout=10000)
    return p.locator('.bac-guide')


def etape(p):
    return p.get_attribute('.bac-guide', 'data-step')


def petites_cibles(p):
    return p.evaluate("""() => Array.from(document.querySelectorAll('.bac-guide button, .bac-guide a.btn, .bac-hall button, .bac-hall a.btn'))
      .filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()).filter((r) => r.width < 43.5 || r.height < 43.5).length""")


def faire(p, attendue, vue):
    """Étape attendue : « Y aller » mène à son écran (« Tu y es »), puis « C'est fait »."""
    assert etape(p) == attendue, (etape(p), attendue)
    lien = p.locator('.bac-guide [data-key="bac-go"]')
    if lien.count():
        lien.click()
        p.wait_for_function("(v) => location.hash.split('/')[3] === v", arg=vue, timeout=10000)
        settle(p, 500)
    assert re.match(rf'#/c/[^/]+/{vue}\b', p.evaluate('location.hash')), (p.evaluate('location.hash'), vue)
    assert p.locator('.bac-guide [data-key="bac-go"]').count() == 0, 'sur place : plus de « Y aller »'
    p.click('.bac-guide [data-a="bac-done"]')
    p.wait_for_function("(s) => { const e = document.querySelector('.bac-guide'); return !e || e.dataset.step !== s; }", arg=attendue, timeout=10000)
    settle(p, 300)


@test('premiers-pas : campagne d’essai en joueur, guidée pas à pas, isolée, supprimée d’un geste (FR, téléphone)', real=True)
def t_essai_joueur(b):
    ctx, p = connecter(b, 'remy')
    go(p, '#/campaigns')
    p.wait_for_selector('.bac-offer')
    # l'offre est repliée (le compte a déjà une vraie campagne) ; dépliée, deux rôles
    assert p.locator('.bac-offer[open]').count() == 0
    p.click('.bac-offer > summary')
    settle(p, 200)
    assert p.locator('[data-a="bac-open"]').count() == 2
    assert petites_cibles(p) == 0, 'cibles de 44 px au doigt'
    shot(p, 'premiers-pas-hall-fr-390')
    p.click('[data-a="bac-open"][data-role="player"]')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=15000)
    cid = p.evaluate("location.hash.split('/')[2]")
    g = bandeau(p)
    assert 'Essai · étape 1 sur 6' in g.inner_text(), g.inner_text()
    assert p.locator('.bac-dots li').count() == 6
    # 4.0 premium : l'en-tête montre l'écran puis la campagne (en petit)
    assert p.locator('.top-t small').inner_text() == 'Campagne d’essai'
    # pas de visite de l'interface par-dessus le guide
    assert p.locator('dialog.sheet[open]').count() == 0
    no_overflow(p, 'essai (téléphone)')
    assert petites_cibles(p) == 0
    assert not low_contrast(p, '#top .bac-guide'), low_contrast(p, '#top .bac-guide')
    shot(p, 'premiers-pas-guide-fr-390')
    # 1. la fiche de Lysa
    faire(p, 'fiche', 'fiche')
    assert 'Lysa' in p.locator('#view').inner_text()
    # 2. les dés, 3. le combat (déjà lancé), 4. le PNJ, 5. la carte
    faire(p, 'des', 'des')
    faire(p, 'combat', 'combat')
    assert 'Gobelin 1' in p.locator('#view').inner_text()
    faire(p, 'pnj', 'e')
    assert 'Orvane' in p.locator('#view').inner_text()
    faire(p, 'carte', 'carte')
    # fin : supprimer ou garder
    assert etape(p) == 'fin'
    assert p.locator('.bac-guide [data-a="bac-del"]').count() == 1
    # isolée : un autre compte ne la lit pas, l'administrateur ne la voit pas parmi les campagnes du serveur
    ctx2, p2 = connecter(b, 'julien', w=1366, h=900, touch=False)
    assert api(p2, 'GET', f'/api/campaigns/{cid}')['status'] == 404
    assert cid not in str(api(p2, 'GET', '/api/admin/campaigns')['body'])
    ctx2.close()
    # supprimée d'un geste (confirmation), retour au hall, plus rien
    p.click('.bac-guide [data-a="bac-del"]')
    p.wait_for_selector('dialog.sheet[open] [data-ok]')
    p.click('dialog.sheet[open] [data-ok]')
    p.wait_for_function("location.hash.startsWith('#/campaigns')", timeout=10000)
    p.wait_for_selector('.bac-offer', timeout=10000)
    assert api(p, 'GET', '/api/me/sandbox')['body']['sandbox'] is None
    assert api(p, 'GET', f'/api/campaigns/{cid}')['status'] == 404
    p.errors[:] = [e for e in p.errors if '404' not in e]  # la lecture ci-dessus, refusée comme attendu
    assert_clean(p, 'premiers pas (joueur)')
    ctx.close()


@test('premiers-pas : campagne d’essai en MJ, étapes du MJ, supprimée depuis le hall (EN, PC, thème sombre)', real=True)
def t_essai_mj(b):
    ctx, p = connecter(b, 'noah', w=1366, h=900, lang='en', touch=False, scheme='dark')
    p.evaluate("() => window.__GDG.prefs.setUserPrefs({ theme: 'forge' })")
    settle(p, 300)
    # le compte n'a qu'une vraie campagne : il y entre tout droit
    assert p.evaluate("location.hash.startsWith('#/c/')")
    go(p, '#/campaigns')
    p.click('.bac-offer > summary')
    p.click('[data-a="bac-open"][data-role="gm"]')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=15000)
    cid = p.evaluate("location.hash.split('/')[2]")
    g = bandeau(p)
    assert 'Practice · step 1 of 6' in g.inner_text(), g.inner_text()
    assert etape(p) == 'pnj'
    no_overflow(p, 'practice (PC)')
    shot(p, 'premiers-pas-guide-en-1366-forge')
    faire(p, 'pnj', 'e')
    assert 'Orvane' in p.locator('#view').inner_text()
    faire(p, 'carte', 'carte')
    faire(p, 'combat', 'combat')
    faire(p, 'ecran', 'ecran-mj')
    # le hall : l'essai rangé à part, reprendre ou supprimer ; il n'est pas parmi les vraies campagnes
    go(p, '#/campaigns')
    p.wait_for_selector('.bac-hall[data-key="bac-hall"]')
    assert 'Step 5 of 6' in p.locator('.bac-hall').inner_text(), p.locator('.bac-hall').inner_text()
    assert p.locator(f'a.ccard[data-key="{cid}"]').count() == 0
    shot(p, 'premiers-pas-hall-en-1366-forge')
    p.click('.bac-hall [data-a="bac-del"]')
    p.click('dialog.sheet[open] [data-ok]')
    p.wait_for_selector('.bac-offer', timeout=10000)
    assert api(p, 'GET', f'/api/campaigns/{cid}')['status'] == 404
    p.errors[:] = [e for e in p.errors if '404' not in e]  # la lecture ci-dessus, refusée comme attendu
    assert_clean(p, 'premiers pas (MJ)')
    ctx.close()
