# -*- coding: utf-8 -*-
"""Lot 3 (UX2) « Navigation par hubs » : hubs Compagnie et MJ en grille (compteurs, nouveautés depuis la dernière visite),
quatre onglets épinglés au choix de chacun, « Tout », adresses anciennes, fil d'Ariane sous l'en-tête, « Récents » dans
le menu. Téléphone (390 × 844) et PC (1366 × 900), FR et EN."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

SHOTS = []


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def stabs(p):
    return p.evaluate("Array.from(document.querySelectorAll('#subnav .stab')).map((a) => a.textContent.trim() + (a.getAttribute('aria-current') ? '*' : ''))")


def clean(p, forbidden=0):
    """Retire les 401 (session) et les `forbidden` refus 403 provoqués exprès par le scénario."""
    out = []
    for e in p.errors:
        if 'status of 401' in e:
            continue
        if forbidden and 'status of 403' in e:
            forbidden -= 1
            continue
        out.append(e)
    p.errors[:] = out


@test('hubs : hub Compagnie (grille, compteurs, épingler, Tout, adresses anciennes), fil d’Ariane, récents (téléphone)', real=True)
def t_hub_compagnie(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    c = cid(p)
    # le hub : l'adresse de l'espace, une carte par rubrique
    go(p, f'#/c/{c}/compagnie'); p.wait_for_selector('.view-compagnie .hub-grid', timeout=10000); settle(p, 600)
    assert p.locator('.view-compagnie h1').inner_text().strip() == 'Compagnie'
    n = p.locator('.hub-grid > li').count()
    assert n >= 12, n
    # compteurs servis en une requête, avec les droits du joueur
    p.wait_for_selector('.hub-i[data-tab="wiki"] .hub-n', timeout=8000)
    assert int(p.locator('.hub-i[data-tab="wiki"] .hub-n b').inner_text().replace(' ', '').replace(' ', '')) >= 1
    r = api(p, 'GET', f'/api/campaigns/{c}/hubs/compagnie')
    assert r['status'] == 200 and 'wiki' in r['body']['items'], r
    assert api(p, 'GET', f'/api/campaigns/{c}/hubs/mj')['status'] == 403, 'hub MJ refusé à un joueur'
    # onglets : quatre épinglés par défaut, puis « Tout » (courant sur le hub)
    assert stabs(p) == ['Base commune', 'Quoi de neuf', 'Quêtes', 'Chronologie', 'Tout*'], stabs(p)
    SHOTS.append(shot(p, 'hub_compagnie_390'))
    no_overflow(p, 'hub 390')
    # épingler Rumeurs : plein (quatre) → message ; retirer Chronologie puis épingler Rumeurs
    assert p.get_attribute('.hub-i[data-tab="rumeurs"] [data-a="hub-pin"]', 'data-full') == '1'
    p.click('.hub-i[data-tab="rumeurs"] [data-a="hub-pin"]'); settle(p, 300)
    assert p.locator('.toast').count() >= 1 and 'Quatre onglets' in p.inner_text('#toasts')
    p.click('.hub-i[data-tab="chronologie"] [data-a="hub-pin"]'); settle(p, 400)
    assert p.evaluate("document.activeElement?.dataset?.id") == 'chronologie', 'le focus reste sur l’épingle'
    p.click('.hub-i[data-tab="rumeurs"] [data-a="hub-pin"]'); settle(p, 600)
    assert p.get_attribute('.hub-i[data-tab="rumeurs"] [data-a="hub-pin"]', 'aria-pressed') == 'true'
    assert stabs(p) == ['Base commune', 'Quoi de neuf', 'Quêtes', 'Rumeurs', 'Tout*'], stabs(p)
    # réglage gardé (préférences de campagne) après rechargement
    p.wait_for_function("(window.__GDG?.store.get(`/api/campaigns/${location.hash.split('/')[2]}/prefs`)?.hubPins?.compagnie || []).includes('rumeurs')", timeout=4000)
    settle(p, 800)
    p.reload(); p.wait_for_selector('.view-compagnie .hub-grid', timeout=10000); settle(p, 800)
    assert stabs(p) == ['Base commune', 'Quoi de neuf', 'Quêtes', 'Rumeurs', 'Tout*'], stabs(p)
    # écran non épinglé : son onglet apparaît tant qu'il est affiché (adresse ancienne gardée)
    go(p, f'#/c/{c}/citations'); p.wait_for_selector('.view-citations', timeout=10000); settle(p, 500)
    assert 'Citations*' in stabs(p) and stabs(p)[-1] == 'Tout', stabs(p)
    # chaque ancienne adresse reste valable
    for v in ['wiki', 'activite', 'quetes', 'chronologie', 'butin', 'rumeurs', 'relations', 'documents', 'boite', 'pantheon', 'succes', 'armoiries', 'livre']:
        go(p, f'#/c/{c}/{v}'); p.wait_for_selector(f'.view-{v}', timeout=10000)
    # « Tout » ramène au hub ; la barre : l'espace courant ramène au hub
    settle(p, 400)
    p.click('#subnav .stab-tout'); p.wait_for_selector('.view-compagnie', timeout=8000); settle(p, 400)
    assert p.evaluate('location.hash').endswith('/compagnie')
    # « Reprendre » : le dernier écran ouvert dans l'espace
    assert p.locator('.hub-resume').count() == 1
    assert p.get_attribute('.hub-resume', 'href').endswith('/livre'), p.get_attribute('.hub-resume', 'href')
    # fil d'Ariane : sur une fiche du wiki (trois maillons), le premier mène au hub
    go(p, f'#/c/{c}/wiki'); p.wait_for_selector('.wk-card', timeout=10000); settle(p, 400)
    assert p.locator('#subnav .crumbs').count() == 0 or not p.locator('#subnav .crumbs').is_visible(), 'au téléphone, pas de fil à deux maillons'
    p.locator('.wk-card').first.click(); p.wait_for_selector('.wk-head', timeout=10000); settle(p, 600)
    title = p.locator('.wk-head h1').inner_text().strip()
    crumbs = p.evaluate("Array.from(document.querySelectorAll('#subnav .crumbs li')).map((l) => l.innerText.trim())")
    assert crumbs[0] == 'Compagnie' and crumbs[-1] == title and len(crumbs) == 3, crumbs
    assert p.get_attribute('#subnav .crumbs li:last-child [aria-current]', 'aria-current') == 'page'
    assert p.get_attribute('#subnav .crumbs a >> nth=0', 'href').endswith('/compagnie')
    SHOTS.append(shot(p, 'hub_fil_390'))
    no_overflow(p, 'fil 390')
    # récents : le menu de l'en-tête liste les écrans ouverts avant (la fiche du wiki y a son titre)
    go(p, f'#/c/{c}/quetes'); p.wait_for_selector('.view-quetes', timeout=10000); settle(p, 500)
    p.click('#top [data-a="menu-open"]'); p.wait_for_selector('dialog.sheet[open] .nav-recents', timeout=5000); settle(p, 300)
    rec = p.evaluate("Array.from(document.querySelectorAll('dialog.sheet[open] .nav-recents li')).map((l) => l.innerText.trim())")
    assert rec and title in rec[0], rec
    assert len(rec) <= 8
    SHOTS.append(shot(p, 'hub_recents_390'))
    p.click('dialog.sheet[open] .nav-recents a >> nth=0'); p.wait_for_selector('.wk-head', timeout=8000)
    clean(p, forbidden=1); assert_clean(p, 'hub compagnie 390')
    ctx.close()


@test('hubs : hub MJ (6 rubriques, compteurs du MJ), rail déplié, fil d’Ariane au PC, en anglais', real=True)
def t_hub_mj(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'noah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 900)
    c = cid(p)
    go(p, f'#/c/{c}/mj'); p.wait_for_selector('.view-mj .hub-grid', timeout=10000); settle(p, 700)
    assert p.locator('.view-mj h1').inner_text().strip() == 'GM'
    tabs = p.evaluate("Array.from(document.querySelectorAll('.hub-grid > li')).map((l) => l.dataset.tab)")
    assert tabs[:1] == ['ecran-mj'] and 'rencontres' in tabs and 'generateurs' in tabs and len(tabs) >= 6, tabs
    assert stabs(p)[-1] == 'All*' and len(stabs(p)) == 5, stabs(p)
    r = api(p, 'GET', f'/api/campaigns/{c}/hubs/mj')
    assert r['status'] == 200, r
    SHOTS.append(shot(p, 'hub_mj_1366_en'))
    no_overflow(p, 'hub mj 1366')
    # la barre : un clic sur l'espace courant ramène au hub
    p.click('#rail .rail-i[data-space="mj"]'); settle(p, 600)
    assert p.evaluate('location.hash').endswith('/mj'), p.evaluate('location.hash')
    # rail replié comme barre latérale ouverte (4.0 premium) : les onglets épinglés et « All » restent dans l'en-tête
    p.click('#rail [data-a="rail-toggle"]'); settle(p, 500)
    rs = p.evaluate("Array.from(document.querySelectorAll('#top #subnav .stab')).map((a) => a.innerText.trim())")
    assert rs[-1] == 'All' and len(rs) == 5, rs
    p.click('#rail [data-a="rail-toggle"]'); settle(p, 400)
    # au PC, le fil d'Ariane dès deux maillons quand il part d'un hub
    p.click('.hub-i[data-tab="rencontres"] .hub-link'); p.wait_for_selector('.view-rencontres', timeout=10000); settle(p, 600)
    crumbs = p.evaluate("Array.from(document.querySelectorAll('#subnav .crumbs li')).map((l) => l.innerText.trim())")
    assert crumbs[0] == 'GM' and len(crumbs) == 2, crumbs
    assert p.locator('#subnav .crumbs').is_visible()
    # … mais pas dans un espace sans hub : deux maillons y répéteraient la barre des espaces et les onglets
    go(p, f'#/c/{c}/carte'); p.wait_for_selector('.view-carte', timeout=10000); settle(p, 600)
    assert p.locator('#subnav .crumbs').count() == 0 or not p.locator('#subnav .crumbs').is_visible(), 'pas de fil à deux maillons hors hub'
    clean(p); assert_clean(p, 'hub mj 1366')
    ctx.close()
