# -*- coding: utf-8 -*-
"""Tableau de bord : modèles, catalogue, tailles, déplacement (boutons, clavier, glisser-déposer), retrait et
annulation, pages, enregistrement (rechargement), modules d'exemple (personnage, dés, notes, quêtes)."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, first_campaign_dashboard


def order(p):
    return p.evaluate("Array.from(document.querySelectorAll('#dash-grid > .wd')).filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.dataset.wType)")


def saved_types(p):
    return p.evaluate("""() => { const d = window.__GDG.store.get('/api/campaigns/c_mages00000/prefs')?.dashboard; const pg = d.pages.find((x) => x.id === d.active); return pg.widgets.map((w) => w.type + ':' + w.size); }""")


@test('tableau de bord : modèle, catalogue, tailles, déplacements, retrait, annulation, rechargement')
def t_dash(b):
    ctx, p = new_page(b)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="combat"]'); settle(p, 600)
    assert order(p) == ['perso', 'des', 'initiative', 'etats'], order(p)
    assert p.locator('.wd-placeholder').count() == 0, 'tous les modules du modèle existent'
    shot(p, 'dash_combat_mobile', full_page=True)
    # mode édition
    p.click('[data-a="dash-edit"]'); settle(p)
    assert p.locator('.dash.editing').count() == 1
    assert len(order(p)) == 4, order(p)
    # catalogue : ajout des quêtes
    p.click('.dash-bar [data-a="w-add-open"]')
    p.wait_for_selector('dialog.sheet[open] .cat')
    assert p.locator('dialog.sheet[open] .cat li').count() >= 4
    p.click('dialog.sheet[open] [data-a="w-add"][data-type="quetes"]'); settle(p, 500)
    assert order(p)[-1] == 'quetes', order(p)
    # taille
    p.click('.wd[data-w-type="perso"] label:has(input[value="s"])'); settle(p)
    assert 'wd-s' in p.get_attribute('.wd[data-w-type="perso"]', 'class')
    # boutons ↑
    p.click('.wd[data-w-type="quetes"] [data-a="w-move"][data-d="-1"]'); settle(p)
    o = order(p); assert o.index('quetes') == 3, o
    # clavier sur la poignée : Début
    p.focus('.wd[data-w-type="quetes"] .wd-grip')
    p.keyboard.press('Home'); settle(p)
    assert order(p)[0] == 'quetes', order(p)
    assert p.evaluate("document.activeElement.classList.contains('wd-grip')"), 'focus gardé sur la poignée'
    p.keyboard.press('ArrowDown'); settle(p)
    assert order(p)[1] == 'quetes', order(p)
    shot(p, 'dash_edit_mobile', full_page=True)
    # glisser-déposer : « des » avant « perso » (les deux à l'écran ; 2.2 : outils sur deux lignes au téléphone, œil compris)
    p.set_viewport_size({'width': 390, 'height': 1800}); p.evaluate('scrollTo(0, 0)'); settle(p)
    src = p.locator('.wd[data-w-type="des"] .wd-grip').bounding_box()
    dst = p.locator('.wd[data-w-type="perso"]').bounding_box()
    p.mouse.move(src['x'] + src['width'] / 2, src['y'] + src['height'] / 2)
    p.mouse.down()
    p.mouse.move(src['x'] + 10, src['y'] - 20, steps=4)
    p.mouse.move(dst['x'] + 20, dst['y'] + 12, steps=10)
    settle(p, 100)
    p.mouse.up(); settle(p, 300)
    o = order(p); assert o.index('des') < o.index('perso'), o
    p.set_viewport_size({'width': 390, 'height': 844}); settle(p)
    before = saved_types(p)
    # retrait + annulation par le toast
    p.click('.wd[data-w-type="des"] [data-a="w-remove"]'); settle(p)
    assert 'des' not in order(p)
    p.click('.toast .btn'); settle(p, 300)
    assert 'des' in order(p), order(p)
    assert saved_types(p) == before
    # annulation par l'en-tête : défait le dernier déplacement (glisser-déposer)
    p.click('#top [data-a="undo"]'); settle(p, 300)
    o = order(p); assert o.index('des') > o.index('perso'), o
    p.click('[data-a="dash-edit"]'); settle(p)
    final = saved_types(p)
    settle(p, 800)  # enregistrement différé
    p.reload(); p.wait_for_selector('.view-dashboard .wd'); settle(p, 500)
    assert saved_types(p) == final, (saved_types(p), final)
    assert p.locator('.wd[data-w-type="perso"].wd-s').count() == 1
    assert_clean(p)
    ctx.close()


@test('tableau de bord : pages, modèles en nouvelle page, suppression')
def t_pages(b):
    ctx, p = new_page(b, w=1366, h=900)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="complet"]'); settle(p, 600)
    shot(p, 'dash_complet_desktop', full_page=True)
    no_overflow(p, 'complet 1366')
    p.click('[data-a="dash-edit"]'); settle(p)
    p.click('[data-a="tpl-open"]')
    p.wait_for_selector('dialog.sheet[open] .tpls')
    p.click('dialog.sheet[open] .tpl[data-id="chroniqueur"]'); settle(p, 500)
    assert p.locator('.ptab').count() == 2
    assert p.get_attribute('.ptab[aria-selected="true"]', 'data-id') != p.get_attribute('.ptab >> nth=0', 'data-id')
    shot(p, 'dash_edit_desktop', full_page=True)
    p.click('[data-a="page-del"]'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 400)
    assert p.locator('.ptab').count() == 1
    assert_clean(p)
    ctx.close()


@test('modules : personnage (dégâts, annulation), dés, note privée')
def t_widgets(b):
    ctx, p = new_page(b, w=768, h=1024)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="complet"]'); settle(p, 700)
    assert p.inner_text('.wd[data-w-type="perso"] .hp-n') == '35'
    p.click('[data-a="perso-damage"]')
    p.wait_for_selector('dialog.sheet[open] #f-amount')
    p.fill('#f-amount', '7'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 600)
    assert p.inner_text('.wd[data-w-type="perso"] .hp-n') == '28', p.inner_text('.wd[data-w-type="perso"] .hp-n')
    p.click('#top [data-a="undo"]'); settle(p, 700)
    assert p.inner_text('.wd[data-w-type="perso"] .hp-n') == '35'
    # dés
    p.click('.wd[data-w-type="des"] [data-e="1d20"]'); settle(p, 400)
    n = int(p.inner_text('.wd[data-w-type="des"] .roll-n'))
    assert 1 <= n <= 20
    # note privée
    p.fill('form[data-form="note-add"] textarea', 'Lionel regarde mes pieds. **Suspect.**')
    p.click('form[data-form="note-add"] label:has(input[value="private"])')
    p.click('form[data-form="note-add"] button[type="submit"]'); settle(p, 600)
    first = p.locator('.wd[data-w-type="notes"] .note-i').first
    assert 'priv' in first.get_attribute('class')
    assert 'Suspect' in first.inner_text() and first.locator('strong').count() == 1
    shot(p, 'dash_widgets_tablet', full_page=True)
    no_overflow(p, 'modules 768')
    assert_clean(p)
    ctx.close()


@test('temps réel : un événement SSE recharge le module concerné')
def t_sse(b):
    ctx, p = new_page(b)
    login(p)
    first_campaign_dashboard(p)
    p.click('.tpl[data-id="complet"]'); settle(p, 600)
    p.evaluate("""() => { const db = window.__GDG.api.mock.db(); db.entries.push({ ...db.entries[0], id: 'e_quest_new1', title: 'Le phare oublié', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      window.__GDG.api.mock.emit('c_mages00000', { kind: 'entry', id: 'e_quest_new1', action: 'created' }); }""")
    p.wait_for_selector('.wd[data-w-type="quetes"] >> text=Le phare oublié', timeout=4000)
    assert_clean(p)
    ctx.close()
