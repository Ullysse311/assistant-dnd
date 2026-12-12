# -*- coding: utf-8 -*-
"""Contre le VRAI serveur (run.py --real : scripts/dev-seed.mjs + server/index.js) : vérifie que le client suit
le contrat de docs/API.md (formes des objets, préférences, SSE, dés, notes)."""
from lib import test, new_page, login, settle, go, shot, assert_clean


def clean(p):
    # le serveur n'autorise pas encore Google Fonts dans sa CSP : ces refus sont signalés au coordinateur
    p.errors[:] = [e for e in p.errors if 'fonts.googleapis.com' not in e and 'fonts.gstatic.com' not in e and 'Content Security Policy' not in e]
    # 401 attendu au démarrage sans session (GET /api/me)
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


@test('vrai serveur : connexion, tableau de bord enregistré, thème, dés, note, temps réel', real=True)
def t_real(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000)
    settle(p, 600)
    assert 'Mages de Toulouse' in p.inner_text('#top'), p.inner_text('#top')
    # 2.0 (chantier F) : julien est présent à la soirée de démonstration, « Ce soir » ouvre le mode Soirée ; le tableau
    # de bord reste à un toucher (choix mémorisé pour cette soirée)
    if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
        p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 600)
    # d'autres scénarios ont pu composer le tableau de bord de julien : on repart d'un tableau vierge
    if p.locator('.tpl[data-id="complet"]').count() == 0:
        p.evaluate("""async () => { const cid = location.hash.split('/')[2]; await fetch(`/api/campaigns/${cid}/prefs`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-grimoire': '1' }, body: JSON.stringify({ dashboard: null }) }); localStorage.clear(); }""")
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 800)
        if p.locator('[data-a="sv-mode"][data-to="dash"]').count():
            p.click('[data-a="sv-mode"][data-to="dash"]'); settle(p, 600)
        p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 800)
    p.click('.tpl[data-id="complet"]'); settle(p, 1500)
    assert p.locator('.wd-err').count() == 0, p.inner_text('#view')
    assert p.locator('.wd[data-w-type="perso"] .hp-n').count() == 1, p.inner_text('.wd[data-w-type="perso"]')
    assert p.locator('.wd[data-w-type="quetes"] .list li').count() >= 1, p.inner_text('.wd[data-w-type="quetes"]')
    p.wait_for_function("document.getElementById('sync').dataset.state === 'online'", timeout=8000)
    # dés
    p.click('.wd[data-w-type="des"] [data-e="1d20"]'); settle(p, 800)
    n = int(p.inner_text('.wd[data-w-type="des"] .roll-n'))
    assert 1 <= n <= 20
    # note
    p.fill('form[data-form="note-add"] textarea', 'Note de test e2e (vrai serveur)')
    p.click('form[data-form="note-add"] button[type="submit"]'); settle(p, 1200)
    assert 'Note de test e2e' in p.inner_text('.wd[data-w-type="notes"]')
    # dégâts puis annulation (moteur de règles côté serveur)
    hp0 = p.inner_text('.wd[data-w-type="perso"] .hp-n')
    p.click('[data-a="perso-damage"]'); p.fill('#f-amount', '3'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
    assert int(p.inner_text('.wd[data-w-type="perso"] .hp-n')) == int(hp0) - 3
    p.click('#top [data-a="undo"]'); settle(p, 1200)
    assert p.inner_text('.wd[data-w-type="perso"] .hp-n') == hp0
    # apparence enregistrée sur le compte (4.0 : Réglages → Apparence, prefs.look ; plus de choix parmi les anciens thèmes)
    go(p, p.evaluate("location.hash.replace(/dashboard.*$/, 'settings/apparence')"))
    p.wait_for_selector('.ap-accents', timeout=8000)
    p.click('.seg label:has(> input[name="look-mode"][value="nuit"])'); settle(p, 400)
    p.click('.ap-accent:has(input[value="cuivre"])'); settle(p, 1200)
    shot(p, 'real_settings_taverne')
    p.reload(); p.wait_for_selector('body.ready'); settle(p, 1200)
    d = p.evaluate("({ ...document.documentElement.dataset })")
    assert d.get('mode') == 'nuit' and d.get('accent') == 'cuivre', d
    look = p.evaluate("window.__GDG.app.me.prefs.look")
    assert look and look['mode'] == 'nuit' and look['accent'] == 'cuivre', ('préférence relue depuis /api/me', look)
    go(p, p.evaluate("location.hash.replace(/settings.*$/, 'dashboard')"))
    settle(p, 1000)
    assert p.locator('.wd[data-w-type="perso"]').count() == 1, 'disposition relue depuis /api/campaigns/:cid/prefs'
    shot(p, 'real_dashboard_taverne')
    clean(p)
    assert_clean(p, 'vrai serveur')
    ctx.close()


@test('vrai serveur : compte anglophone (sarah) en anglais', real=True)
def t_real_en(b):
    ctx, p = new_page(b, real=True)
    login(p, 'sarah')
    p.wait_for_selector('.view-dashboard', timeout=10000)
    settle(p, 600)
    assert p.evaluate('document.documentElement.lang') == 'en'
    assert 'Tonight' in p.inner_text('#tabs'), p.inner_text('#tabs')
    clean(p)
    assert_clean(p, 'sarah')
    ctx.close()
