# -*- coding: utf-8 -*-
"""2.2.1 (lot « Serveur serein ») contre le VRAI serveur : alertes automatiques (essai, vérification manuelle, cloche
qui mène à Réglages → Administration) et journal des erreurs (erreur du navigateur signalée, endroit sans identifiant,
rapport à copier, « Tout marquer comme vu »), réservés à l'administrateur ; anglais natif au téléphone."""
from lib import test, new_page, login, settle, go, shot, no_overflow


def admin_page(p, cid):
    go(p, f'#/c/{cid}/settings/admin'); settle(p, 600)
    p.wait_for_selector('[data-key="ad-alerts"] [data-a="adm-al-test"]', timeout=10000)
    p.wait_for_selector('[data-key="ad-errors"] p.hint', timeout=10000)


@test('alertes et journal des erreurs : administrateur (julien), essai, vérification, cloche, erreur du navigateur', real=True)
def t_surveillance(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    admin_page(p, cid)
    txt = p.inner_text('[data-key="ad-alerts"]')
    assert 'Alertes automatiques' in txt and 'ALERTS=0' in txt, txt[:400]
    # alerte d'essai : toast en temps réel, puis la cloche la garde et y mène
    p.click('[data-key="ad-alerts"] [data-a="adm-al-test"]')
    p.wait_for_selector('.toast:has-text("Essai")', timeout=8000)
    go(p, f'#/c/{cid}/wiki'); settle(p, 500)
    p.click('#top [data-a="so-notif-open"]')
    p.wait_for_selector('.so-notifs button', state='attached', timeout=8000)
    # julien joue la soirée de démo en cours : les avis non urgents sont repliés sous « retenues jusqu'à la pause »
    if p.locator('.sv-held summary').count():
        p.click('.sv-held summary'); settle(p, 200)
    p.wait_for_selector('.so-notifs button:has-text("Essai")', timeout=8000)
    p.click('.so-notifs button:has-text("Essai")')
    p.wait_for_function("location.hash.endsWith('/settings/admin')", timeout=8000)
    admin_page(p, cid)
    # vérification manuelle : la démo n'a pas de sauvegarde de la nuit (aucune sauvegarde, ou seulement celles faites
    # depuis l'appli par un autre scénario) : le problème est listé, quel que soit l'ordre des scénarios
    p.click('[data-key="ad-alerts"] [data-a="adm-al-run"]')
    p.wait_for_selector('[data-key="ad-alerts"] [data-key^="al-backup"]', timeout=8000)
    assert 'auvegarde' in p.inner_text('[data-key="ad-alerts"] [data-key^="al-backup"]')
    assert 'Dernière vérification' in p.inner_text('[data-key="ad-alerts"]')
    # en jeu : pas de toast pour une vraie alerte (elle attend dans la cloche) ; la cloche l'a bien reçue
    p.wait_for_function("window.__GDG.api.get('/api/notifications?limit=30').then(d => d.items.some(n => n.kind === 'admin_alert' && String(n.payload.check).startsWith('backup')))", timeout=8000)
    # erreur inattendue du navigateur : signalée au journal, sans identifiant de campagne
    p.evaluate("setTimeout(() => { throw new Error('Erreur de test e2e 2.2.1') }, 0)")
    p.wait_for_function("window.__GDG.api.get('/api/admin/errors').then(d => d.items.some(e => e.message.includes('Erreur de test e2e')))", timeout=8000)
    p.evaluate("window.__GDG.store.invalidate('/api/admin/errors')"); settle(p, 600)
    row = p.locator('.adm-errors li', has_text='Erreur de test e2e')
    row.wait_for(timeout=8000)
    rt = row.inner_text()
    assert 'navigateur' in rt and '#/c/:id/settings/admin' in rt and cid not in rt, rt
    row.locator('summary').click(); settle(p, 200)
    assert row.locator('[data-a="ou-copy"]').count() == 1
    assert 'Erreur de test e2e' in row.locator('[data-a="ou-copy"]').get_attribute('data-text')
    p.locator('[data-key="ad-errors"]').scroll_into_view_if_needed(); settle(p, 200)
    shot(p, 'surveillance-pc')
    p.click('[data-key="ad-errors"] [data-a="adm-el-seen-all"]')
    p.wait_for_function("document.querySelector('[data-key=\"ad-errors\"]').textContent.includes('Tout est vu')", timeout=8000)
    # un joueur n'a ni la section ni les routes
    ctx2, p2 = new_page(b, w=390, h=844, real=True)
    login(p2, 'remy')
    go(p2, f'#/c/{cid}/settings'); settle(p2, 600)
    assert p2.locator('[data-key="ad-alerts"], [data-key="ad-errors"]').count() == 0
    st = p2.evaluate("window.__GDG.api.get('/api/admin/errors').then(() => 200, e => e.status)")
    assert st == 403, st
    ctx2.close()
    # anglais natif, téléphone
    ctx3, p3 = new_page(b, w=390, h=844, real=True, lang='en')
    login(p3, 'julien')
    p3.evaluate("window.__GDG.i18n.setLang('en')"); settle(p3, 300)
    p3.evaluate("window.__GDG.api.patch('/api/me', {lang:'en'})"); settle(p3, 400)
    admin_page(p3, cid)
    t = p3.inner_text('[data-key="ad-alerts"]') + p3.inner_text('[data-key="ad-errors"]')
    assert 'Automatic alerts' in t and 'Error log' in t, t[:300]
    for w in ['Alertes', 'Journal', 'Vérifier', 'erreur', 'Sauvegardes']:
        assert w not in t, f'mot français « {w} » : {t[:400]}'
    no_overflow(p3, 'surveillance 390 px')
    p3.locator('[data-key="ad-alerts"]').scroll_into_view_if_needed(); settle(p3, 200)
    shot(p3, 'surveillance-tel-en')
    p3.evaluate("window.__GDG.api.patch('/api/me', {lang:'fr'})"); settle(p3, 300)
    ctx3.close()
    ctx.close()
