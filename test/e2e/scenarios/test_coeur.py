# -*- coding: utf-8 -*-
"""Cœur intégré : navigation en espaces (2.0 ; PC et téléphone), cloche de l'en-tête, barre de commande Ctrl+K."""
from lib import test, new_page, login, settle, go, shot, assert_clean, no_overflow


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


@test('cœur : espaces (rail compact du PC, barre du téléphone), cloche dans l’en-tête, barre de commande Ctrl+K', real=True)
def t_core(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, query='?nosw=1')
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    cid = cid_of(p)
    # rail : les cinq espaces d'un joueur (pas de MJ), dépliable
    spaces = p.evaluate("Array.from(document.querySelectorAll('#rail .rail-nav .rail-i')).map((a) => a.dataset.space)")
    assert spaces == ['soir', 'perso', 'compagnie', 'marches', 'plus'], spaces
    assert p.locator('#top .so-bell').count() == 1, 'cloche dans l’en-tête'
    assert p.evaluate("document.getElementById('rail').getBoundingClientRect().width") <= 73, 'rail compact de 72 px'
    p.click('#rail [data-a="rail-toggle"]'); settle(p, 500)
    assert p.locator('#app.rail-wide').count() == 1
    assert p.evaluate("document.getElementById('rail').getBoundingClientRect().width") > 200
    assert p.locator('#rail .rail-sub .rail-s').count() >= 4, 'onglets de l’espace courant dans le rail déplié'
    p.click('#rail [data-a="rail-toggle"]'); settle(p, 500)
    assert p.locator('#app.rail-wide').count() == 0
    # Ctrl+K depuis la base commune : dégâts puis annulation
    go(p, f'#/c/{cid}/wiki'); settle(p, 800)
    p.keyboard.press('Control+k'); settle(p, 400)
    assert p.locator('dialog.sheet[open] .esp-cmd input[name="q"]').count() == 1, 'barre de commande ouverte'
    p.keyboard.type('-1 rat'); p.keyboard.press('Enter'); settle(p, 1200)
    assert p.locator('.toast').count() >= 1
    p.keyboard.press('Escape'); settle(p, 300)
    p.click('#top [data-a="undo"]'); settle(p, 1000)
    shot(p, 'coeur_rail_1366')
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]  # GET /api/me avant connexion
    assert_clean(p, 'cœur PC')
    ctx.close()
    # téléphone : cinq espaces dans la barre, le menu de l'en-tête donne le plan de la campagne
    ctx, p = new_page(b, w=390, h=844, real=True, query='?nosw=1')
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    assert p.locator('#tabs .tab').count() == 5, p.inner_text('#tabs')
    p.click('#top [data-a="menu-open"]'); settle(p, 500)
    assert p.locator('dialog.sheet[open] .nav-more-s').count() == 5, 'plan : un groupe par espace'
    no_overflow(p, 'menu')
    shot(p, 'coeur_menu_390')
    p.keyboard.press('Escape')
    ctx.close()
    ctx, p = new_page(b, w=390, h=844, real=True, query='?nosw=1')
    login(p, 'visiteur')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    p.keyboard.press('Control+k'); settle(p, 300)
    assert p.locator('dialog.sheet[open] .esp-cmd').count() == 0, 'pas de barre de commande pour un invité'
    ctx.close()
