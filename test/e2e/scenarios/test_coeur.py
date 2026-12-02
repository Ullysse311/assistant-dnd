# -*- coding: utf-8 -*-
"""Cœur intégré (après les cinq équipes) : navigation groupée, cloche de l'en-tête, barre de commande Ctrl+K."""
from lib import test, new_page, login, settle, go, shot, assert_clean, no_overflow


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


@test('cœur : navigation groupée (PC et téléphone), cloche dans l’en-tête, barre de commande Ctrl+K', real=True)
def t_core(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, query='?nosw=1')
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    cid = cid_of(p)
    # rail : groupes repliables
    assert p.locator('#rail .rail-g').count() >= 5, p.inner_text('#rail')
    assert p.locator('#top .so-bell').count() == 1, 'cloche dans l’en-tête'
    p.click('#rail .rail-gh[data-g="commune"]'); settle(p, 500)
    assert p.locator('#rail .rail-g[data-key="rg-commune"] .rail-i').count() == 0, 'groupe replié'
    p.click('#rail .rail-gh[data-g="commune"]'); settle(p, 500)
    assert p.locator('#rail .rail-g[data-key="rg-commune"] .rail-i').count() >= 5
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
    # téléphone : 4 onglets essentiels + Plus groupé ; invité sans barre de commande
    ctx, p = new_page(b, w=390, h=844, real=True, query='?nosw=1')
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    assert p.locator('#tabs .tab').count() == 5, p.inner_text('#tabs')
    p.click('#tabs [data-a="nav-more"]'); settle(p, 500)
    assert p.locator('dialog.sheet[open] .nav-more-h').count() >= 4
    no_overflow(p, 'plus groupé')
    shot(p, 'coeur_plus_390')
    p.keyboard.press('Escape')
    ctx.close()
    ctx, p = new_page(b, w=390, h=844, real=True, query='?nosw=1')
    login(p, 'visiteur')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    p.keyboard.press('Control+k'); settle(p, 300)
    assert p.locator('dialog.sheet[open] .esp-cmd').count() == 0, 'pas de barre de commande pour un invité'
    ctx.close()
