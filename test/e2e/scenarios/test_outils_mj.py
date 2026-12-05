# -*- coding: utf-8 -*-
"""Outils de table de l'écran du MJ contre le VRAI serveur (run.py --real) : Noah (MJ, anglais, PC) lance un minuteur
d'une minute (l'horloge tourne sans rechargement), le met en pause, ajoute une minute, le réinitialise ; un minuteur
« 0:02 · Crypt » sonne à la fin (message, horloge rouge, « Restart ») ; un minuteur lancé continue sur un autre écran
et après un rechargement. Monnaie : 1 pp 2 po 3 pa 4 pc → total, le moins de pièces, valeur en or, partage entre 3,
poids. Compteurs : « Guards alerted » créé, +2, remis à 0, supprimé puis rendu. En français au téléphone : onglets,
monnaie et minuteur sans débordement. Console propre ; captures « outils_mj_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
P = '[data-key="p-tools"]'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def screen(p, cid):
    go(p, f'#/c/{cid}/ecran-mj')
    p.wait_for_selector(P, timeout=10000); settle(p, 400)


def tab(p, name):
    p.click(f'{P} label:has(input[name="mjt-tab"][value="{name}"])'); settle(p, 400)


def clock(p):
    return p.inner_text(f'{P} [data-key="mjt-clock"]').strip()


def secs(txt):
    parts = [int(x) for x in txt.split(':')]
    return parts[0] * 60 + parts[1] if len(parts) == 2 else parts[0] * 3600 + parts[1] * 60 + parts[2]


@test('outils du MJ : minuteur (pause, +1 min, fin qui sonne, continue ailleurs et après rechargement), monnaie, compteurs', real=True)
def t_outils_mj(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    pn.evaluate(f"localStorage.removeItem('gdg.mjTimer.{cid}')")
    for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=counter&owner=me&limit=100')['body']['items']:
        api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{e['id']}")
    screen(pn, cid)
    # minuteur : réglage rapide d'une minute, l'horloge tourne seule
    assert 'Pick a duration' in pn.inner_text(f'{P} [data-key="mjt-state"]')
    assert pn.locator(f'{P} [data-a="mjt-reset"]').is_disabled()
    pn.click(f'{P} [data-a="mjt-set"][data-ms="60000"]'); settle(pn, 300)
    c0 = secs(clock(pn))
    assert 58 <= c0 <= 60, clock(pn)
    assert 'running' in pn.inner_text(f'{P} [data-key="mjt-state"]')
    pn.wait_for_timeout(2300)
    c1 = secs(clock(pn))
    assert c1 <= c0 - 2, f'horloge figée : {c0} → {c1}'
    # pause : plus rien ne bouge ; +1 min ; réinitialiser
    pn.click(f'{P} [data-a="mjt-go"]'); settle(pn, 300)
    assert 'paused' in pn.inner_text(f'{P} [data-key="mjt-state"]') and 'Resume' in pn.inner_text(f'{P} [data-a="mjt-go"]')
    cp = secs(clock(pn)); pn.wait_for_timeout(1300)
    assert secs(clock(pn)) == cp, 'en pause, l’horloge ne bouge pas'
    pn.click(f'{P} [data-a="mjt-add"]'); settle(pn, 300)
    assert secs(clock(pn)) == cp + 60, clock(pn)
    pn.click(f'{P} [data-a="mjt-reset"]'); settle(pn, 300)
    assert clock(pn) == '2:00' and 'Start' in pn.inner_text(f'{P} [data-a="mjt-go"]'), clock(pn)
    no_overflow(pn, 'outils au PC')
    shot(pn, 'outils_mj_minuteur_en_1366')
    # durée saisie avec un motif : la fin sonne
    pn.fill('#mjt-dur', 'soon'); pn.click(f'{P} .mjt-custom [type="submit"]'); settle(pn, 300)
    pn.wait_for_selector('.toast:has-text("Unreadable duration")', timeout=4000)
    pn.fill('#mjt-dur', '0:02'); pn.fill('#mjt-label', 'Crypt'); pn.click(f'{P} .mjt-custom [type="submit"]'); settle(pn, 300)
    assert 'Crypt' in pn.inner_text(f'{P} [data-key="mjt-state"]')
    pn.wait_for_selector('.toast:has-text("Time’s up: Crypt")', timeout=5000)
    settle(pn, 400)
    assert clock(pn) == '0:00' and pn.locator(f'{P} .mjt-face.done').count() == 1
    assert 'Restart' in pn.inner_text(f'{P} [data-a="mjt-go"]')
    shot(pn, 'outils_mj_fin_en_1366')
    # il continue sur un autre écran, puis après un rechargement
    pn.fill('#mjt-dur', '3 s'); pn.fill('#mjt-label', 'Elsewhere'); pn.click(f'{P} .mjt-custom [type="submit"]'); settle(pn, 300)
    go(pn, f'#/c/{cid}/dashboard'); pn.wait_for_selector('.view-dashboard', timeout=8000)
    pn.wait_for_selector('.toast:has-text("Time’s up: Elsewhere")', timeout=6000)
    screen(pn, cid)
    pn.click(f'{P} [data-a="mjt-set"][data-ms="300000"]'); settle(pn, 300)
    pn.reload(); pn.wait_for_selector(P, timeout=12000); settle(pn, 1200)
    assert 'running' in pn.inner_text(f'{P} [data-key="mjt-state"]') and 4 * 60 < secs(clock(pn)) <= 300, clock(pn)
    pn.click(f'{P} [data-a="mjt-reset"]'); settle(pn, 300)

    # monnaie
    tab(pn, 'coins')
    assert 'Enter some coins' in pn.inner_text(f'{P} [data-key="mjt-coins"]')
    for c, v in (('pp', '1'), ('gp', '2'), ('sp', '3'), ('cp', '4')):
        pn.fill(f'#mjtc-{c}', v)
    pn.fill('#mjtc-n', '3'); settle(pn, 500)
    assert pn.inner_text(f'{P} [data-key="mjtc-total"]') == '12 gp 3 sp 4 cp', pn.inner_text(f'{P} [data-key="mjtc-total"]')
    assert pn.inner_text(f'{P} [data-key="mjtc-fewest"]') == '1 pp · 2 gp · 3 sp · 4 cp'
    assert '12.34 gp' in pn.inner_text(f'{P} [data-key="mjtc-in-gp"]') and '1,234 cp' in pn.inner_text(f'{P} [data-key="mjtc-in-cp"]'), pn.inner_text(f'{P} [data-key="mjtc-res"]')
    assert pn.inner_text(f'{P} [data-key="mjtc-share"]') == '4 gp 1 sp 1 cp each · 1 cp left over', pn.inner_text(f'{P} [data-key="mjtc-share"]')
    assert pn.inner_text(f'{P} [data-key="mjtc-weight"]') == '0.2 lb'
    shot(pn, 'outils_mj_monnaie_en_1366')
    pn.click(f'{P} [data-a="mjtc-clear"]'); settle(pn, 400)
    assert pn.input_value('#mjtc-pp') == '' and 'Enter some coins' in pn.inner_text(f'{P} [data-key="mjt-coins"]')

    # compteurs
    tab(pn, 'counters')
    assert pn.locator(f'{P} [data-key="mjc-none"]').count() == 1
    pn.fill('#mjc-title', 'Guards alerted'); pn.click(f'{P} .mjt-cadd [type="submit"]')
    pn.wait_for_selector(f'{P} .mjt-counters li:has-text("Guards alerted")', timeout=6000); settle(pn, 300)
    row = pn.locator(f'{P} .mjt-counters li:has-text("Guards alerted")')
    row.locator('[data-a="esp-counter"][data-d="1"]').click(); row.locator('[data-a="esp-counter"][data-d="1"]').click(); settle(pn, 1600)
    assert row.locator('.mjt-cv').inner_text() == '2'
    cnt = api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=counter&owner=me&limit=100')['body']['items']
    assert len(cnt) == 1 and cnt[0]['data']['value'] == 2 and cnt[0]['visibility'] == 'private', cnt
    row.locator('[data-a="mjc-reset"]').click(); settle(pn, 1600)
    assert row.locator('.mjt-cv').inner_text() == '0'
    assert api(pn, 'GET', f"/api/campaigns/{cid}/entries/{cnt[0]['id']}")['body']['data']['value'] == 0
    shot(pn, 'outils_mj_compteurs_en_1366')
    row.locator('[data-a="mjc-del"]').click()
    pn.wait_for_selector('.toast:has-text("counter deleted") .toast-a', timeout=6000)
    pn.wait_for_selector(f'{P} [data-key="mjc-none"]', timeout=6000)
    pn.click('.toast:has-text("counter deleted") .toast-a')
    pn.wait_for_selector(f'{P} .mjt-counters li:has-text("Guards alerted")', timeout=6000)
    clean(pn); assert_clean(pn, 'noah PC')
    api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{cnt[0]['id']}")
    cn.close()

    # en français au téléphone
    cf, pf = new_page(b, w=390, h=844, real=True, lang='en')
    login(pf, 'noah')
    pf.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pf, 400)
    pf.evaluate("window.__GDG.i18n.setLang('fr')")
    screen(pf, cid)
    assert 'Minuteur' in pf.inner_text(f'{P} [data-key="mjt-tabs"]') and 'Outils' in pf.inner_text(f'{P} h2')
    pf.click(f'{P} [data-a="mjt-set"][data-ms="180000"]'); settle(pf, 300)
    assert 'en cours' in pf.inner_text(f'{P} [data-key="mjt-state"]')
    no_overflow(pf, 'minuteur au téléphone')
    shot(pf, 'outils_mj_minuteur_fr_390')
    pf.click(f'{P} [data-a="mjt-reset"]'); settle(pf, 300)
    tab(pf, 'coins')
    pf.fill('#mjtc-gp', '15'); pf.fill('#mjtc-sp', '7'); pf.fill('#mjtc-n', '2'); settle(pf, 500)
    assert pf.inner_text(f'{P} [data-key="mjtc-total"]') == '15 po 7 pa'
    assert pf.inner_text(f'{P} [data-key="mjtc-share"]') == '7 po 8 pa 5 pc chacun', pf.inner_text(f'{P} [data-key="mjtc-share"]')
    assert '15,7 po' in pf.inner_text(f'{P} [data-key="mjtc-in-gp"]'), pf.inner_text(f'{P} [data-key="mjtc-in-gp"]')
    no_overflow(pf, 'monnaie au téléphone')
    shot(pf, 'outils_mj_monnaie_fr_390')
    clean(pf); assert_clean(pf, 'noah téléphone')
    cf.close()
