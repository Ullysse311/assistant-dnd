# -*- coding: utf-8 -*-
"""Santé du serveur (Réglages → Administration) contre le VRAI serveur : réservée à l'administrateur, bilan par points,
problèmes d'abord, marche à suivre affichée, version anglaise native, téléphone sans débordement."""
import os
from lib import test, new_page, login, settle, go, shot, no_overflow, SHOTS


def shot_path(name):
    return os.path.join(SHOTS, name + '.png')


def admin_health(p, cid):
    go(p, f'#/c/{cid}/settings/admin'); settle(p, 600)
    p.wait_for_selector('[data-key="ad-health"] [data-a="ou-health"]', timeout=8000)
    p.click('[data-key="ad-health"] [data-a="ou-health"]')
    p.wait_for_selector('.ou-health > li', timeout=10000)
    settle(p, 300)


@test('santé du serveur : administrateur (julien), bilan par points, problèmes d\'abord, anglais natif, téléphone', real=True)
def t_sante(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    admin_health(p, cid)
    levels = p.eval_on_selector_all('.ou-health > li', 'els => els.map(e => e.dataset.level)')
    assert len(levels) >= 10, levels
    rank = {'error': 0, 'warn': 1, 'ok': 2}
    assert [rank[x] for x in levels] == sorted(rank[x] for x in levels), f'ordre : {levels}'
    text = p.inner_text('[data-key="ad-health"]')
    assert 'Base de données' in text and 'Schéma à jour' in text, text[:400]
    # chaque point à regarder ou à corriger dit quoi faire
    for li in p.query_selector_all('.ou-health > li[data-level="warn"], .ou-health > li[data-level="error"]'):
        assert 'Marche à suivre' in li.inner_text(), li.inner_text()
    p.locator('[data-key="ad-health"]').scroll_into_view_if_needed(); settle(p, 200)
    p.locator('[data-key="ad-health"]').screenshot(path=shot_path('sante-pc'))
    # écran des campagnes : l'administrateur a « Créer une campagne », qui mène au formulaire
    go(p, '#/campaigns'); settle(p, 500)
    p.click('a[href^="#/settings/admin"]'); settle(p, 900)
    p.wait_for_selector('#f-admCampName', timeout=8000)
    p.wait_for_function("document.activeElement && document.activeElement.id === 'f-admCampName'", timeout=5000)
    # un joueur n'a pas la section Administration
    ctx2, p2 = new_page(b, w=390, h=844, real=True)
    login(p2, 'remy')
    go(p2, f'#/c/{cid}/settings'); settle(p2, 600)
    assert p2.locator('[data-key="ad-health"]').count() == 0
    go(p2, '#/campaigns'); settle(p2, 500)
    assert p2.locator('a[href^="#/settings/admin"]').count() == 0, 'pas de création de campagne pour un joueur'
    ctx2.close()
    # anglais natif, téléphone
    ctx3, p3 = new_page(b, w=390, h=844, real=True, lang='en')
    login(p3, 'julien')
    p3.evaluate("window.__GDG.i18n.setLang('en')"); settle(p3, 300)
    p3.evaluate("window.__GDG.api.patch('/api/me', {lang:'en'})"); settle(p3, 400)
    admin_health(p3, cid)
    t = p3.inner_text('[data-key="ad-health"]')
    assert 'Server health' in t and 'Database' in t, t[:300]
    for w in ['Base de données', 'Schéma', 'Marche à suivre', 'Vérifié', 'sauvegarde']:
        assert w not in t, f'mot français « {w} » : {t[:300]}'
    no_overflow(p3, 'santé 390 px')
    p3.locator('[data-key="ad-health"]').scroll_into_view_if_needed(); settle(p3, 200)
    shot(p3, 'sante-tel-en')
    p3.evaluate("window.__GDG.api.patch('/api/me', {lang:'fr'})"); settle(p3, 300)
    ctx3.close()
    ctx.close()


@test('fuseau horaire de la campagne : le MJ (noah) le choisit, il est enregistré', real=True)
def t_fuseau(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'noah')
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/settings/campagne'); settle(p, 600)
    p.wait_for_selector('#f-campTz', timeout=8000)
    assert p.eval_on_selector('#f-campTz', 'e => e.value') == 'Europe/Paris'
    assert p.eval_on_selector('#f-campTz', 'e => e.options.length') > 50
    p.select_option('#f-campTz', 'America/Toronto')
    p.click('form[data-form="ou-camp"] button[type="submit"]'); settle(p, 800)
    tz = p.evaluate(f"window.__GDG.api.get('/api/campaigns/{cid}').then(c => c.settings.timezone)")
    assert tz == 'America/Toronto', tz
    p.select_option('#f-campTz', 'Europe/Paris')
    p.click('form[data-form="ou-camp"] button[type="submit"]'); settle(p, 600)
    ctx.close()


@test('démarrage sans réseau : écran « Pas de réseau » (pas la connexion), reprise seule au retour du réseau ; #/login déjà connecté suit next', real=True)
def t_offline_start(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    # le service worker prend la main (coquille et dictionnaire en cache)
    p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=10000)
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    settle(p, 600)
    # 3.2 (lot 10, UX10) : avec une copie de lecture du compte, l'appli démarre sur la copie (test_notifications_horsligne) ;
    # ici, l'appareil n'en a pas (jamais lue, ou effacée) : écran « Pas de réseau »
    p.evaluate("caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gdg-api-')).map((k) => caches.delete(k))))")
    ctx.set_offline(True)
    p.reload(); p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_selector('[data-key="offline-start"]', timeout=8000)
    txt = p.inner_text('[data-key="offline-start"]')
    assert 'Pas de réseau' in txt and 'déconnecté' in txt, txt
    assert p.locator('form[data-form="login"]').count() == 0, 'pas d’écran de connexion hors ligne'
    shot(p, 'sante-hors-ligne-390')
    ctx.set_offline(False)
    # reprise automatique (événement « online ») ; sinon le bouton « Réessayer »
    settle(p, 1500)
    if p.locator('[data-a="offline-retry"]').count():
        p.click('[data-a="offline-retry"]')
    p.wait_for_function("!document.querySelector('[data-key=\"offline-start\"]') && document.querySelector('.view') && !document.querySelector('form[data-form=\"login\"]')", timeout=15000)
    # connecté, #/login?next=… mène à next
    go(p, f"#/login?next=%23%2Fc%2F{cid}%2Fcarnet"); settle(p, 600)
    p.wait_for_function("location.hash.endsWith('/carnet')", timeout=8000)
    ctx.close()


@test('bouton retour : ferme d’abord la fenêtre ouverte (la page derrière ne change pas), puis revient à l’écran précédent', real=True)
def t_back_closes_sheet(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/wiki'); settle(p, 500)
    go(p, f'#/c/{cid}/carnet'); settle(p, 600)
    p.click('[data-a="c-big"]'); p.wait_for_selector('dialog.sheet[open]', timeout=6000)
    p.go_back(); settle(p, 500)
    assert p.locator('dialog.sheet[open]').count() == 0, 'la fenêtre est fermée'
    assert p.evaluate('location.hash').endswith('/carnet'), p.evaluate('location.hash')
    # fermée par « Annuler » : pas d'entrée d'historique fantôme, le retour suivant change bien d'écran
    p.click('[data-a="c-big"]'); p.wait_for_selector('dialog.sheet[open]', timeout=6000)
    p.click('dialog.sheet[open] [data-close] >> nth=0'); settle(p, 500)
    p.go_back(); settle(p, 600)
    assert p.evaluate('location.hash').endswith('/wiki'), p.evaluate('location.hash')
    ctx.close()


@test('wiki : bouton retour pendant une modification non enregistrée → confirmation ; « Annuler » garde le texte', real=True)
def t_wiki_leave_guard(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/wiki'); settle(p, 700)
    p.click('.view-wiki a[href*="/wiki/"] >> nth=0'); settle(p, 900)
    page_hash = p.evaluate('location.hash')
    p.click('[data-a="wk-edit"]'); settle(p, 500)
    # 3.1 (BK8) : le texte s'écrit à plusieurs en direct et part au serveur au fil de la frappe ; le titre, lui, ne
    # part qu'à « Terminer » : c'est lui que le retour protège
    p.wait_for_function("document.querySelector('#cw-bar .cw-etat')", timeout=8000)
    titre = p.input_value('#f-title')
    p.fill('#f-title', titre + ' (titre non enregistré)')
    p.go_back(); settle(p, 600)
    p.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=6000)
    p.click('dialog.sheet[open] .sheet-f [data-close]'); settle(p, 500)
    assert p.evaluate('location.hash') == page_hash, p.evaluate('location.hash')
    assert p.input_value('#f-title') == titre + ' (titre non enregistré)'
    # on confirme : on part, sans enregistrer
    p.go_back(); settle(p, 600)
    p.wait_for_selector('dialog.sheet[open] [data-ok]', timeout=6000)
    p.click('dialog.sheet[open] [data-ok]'); settle(p, 800)
    assert p.evaluate('location.hash') != page_hash
    ctx.close()


@test('carnet hors ligne : la note en attente est visible (grisée) puis rejoint la liste au retour du réseau', real=True)
def t_pending_note(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/carnet'); settle(p, 800)
    ctx.set_offline(True)
    box = '#carnet-in'
    p.fill(box, 'Note écrite sans réseau 🌧️'); p.press(box, 'Enter'); settle(p, 800)
    p.wait_for_selector('[data-key="pending"]', timeout=6000)
    assert 'Note écrite sans réseau' in p.inner_text('[data-key="pending"]')
    ctx.set_offline(False)
    p.wait_for_function("!document.querySelector('[data-key=\"pending\"]')", timeout=20000)
    p.wait_for_selector('.esp-note:has-text("Note écrite sans réseau")', timeout=8000)
    ctx.close()


@test('brouillons : la ligne du carnet et la question au MJ survivent à un rechargement, puis s’effacent à l’envoi', real=True)
def t_drafts(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/carnet'); settle(p, 800)
    p.fill('#carnet-in', 'Idée à ne pas perdre')
    go(p, f'#/c/{cid}/boite'); settle(p, 800)
    p.fill('#mj-q-title', 'Prix des bottes gauches ?'); p.fill('#mj-q-body', 'Au marché de Maerin')
    p.reload(); p.wait_for_selector('body.ready', timeout=15000); settle(p, 900)
    p.wait_for_selector('#mj-q-title', timeout=8000)
    assert p.input_value('#mj-q-title') == 'Prix des bottes gauches ?' and p.input_value('#mj-q-body') == 'Au marché de Maerin'
    p.click('form[data-form="box-write"] button[type="submit"]'); settle(p, 1200)
    go(p, f'#/c/{cid}/carnet'); settle(p, 800)
    assert p.input_value('#carnet-in') == 'Idée à ne pas perdre'
    p.press('#carnet-in', 'Enter'); settle(p, 1200)
    p.reload(); p.wait_for_selector('body.ready', timeout=15000); settle(p, 900)
    p.wait_for_selector('#carnet-in', timeout=8000)
    assert p.input_value('#carnet-in') == '', 'brouillon effacé après l’envoi'
    go(p, f'#/c/{cid}/boite'); settle(p, 800)
    assert p.input_value('#mj-q-title') == ''
    ctx.close()
