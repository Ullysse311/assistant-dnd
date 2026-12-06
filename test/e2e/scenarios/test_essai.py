# -*- coding: utf-8 -*-
"""Chantier A5 (2.7) « environnement d'essai » : un serveur lancé avec GRIMOIRE_ESSAI=1 marque la page d'accueil d'une
balise <meta name="grimoire-essai"> (testé dans test/server/essai.test.js). Ici, la balise est posée sur la page du vrai
serveur des scénarios (même contenu que celui du serveur d'essai) : bandeau « Environnement d'essai » en haut de chaque
écran, connexion comprise, dans la langue de l'interface, titre de l'onglet préfixé ; rien de tel sans la balise.
Téléphone (390 × 844) en français, PC (1366 × 900) en anglais sans un mot de français."""
import re
from lib import test, new_page, login, settle, shot, no_overflow, assert_clean

COPIE = '2026-12-05T21:30:00.000Z'
FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|rien|copie|données)\b', re.I)


def essai_page(b, **kw):
    """Page servie comme par un serveur d'essai (balise ajoutée à la page d'accueil), sans service worker."""
    ctx, p = new_page(b, real=True, query='?e2e=1&nosw', **kw)

    def marquer(route):
        r = route.fetch()
        html = r.text().replace('<head>', f'<head>\n<meta name="grimoire-essai" content="{COPIE}">', 1)
        route.fulfill(response=r, body=html)
    ctx.route(re.compile(r'^https?://[^/]+/(\?[^#]*)?$'), marquer)
    p.reload()
    p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_selector('#essai-bandeau', timeout=5000)
    settle(p)
    return ctx, p


def bandeau(p):
    return p.locator('#essai-bandeau').inner_text()


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


@test('essai : bandeau « Environnement d’essai » dès la connexion, puis sur Ce soir ; titre préfixé ; 390 FR', real=True)
def t_essai_fr(b):
    ctx, p = essai_page(b, w=390, h=844)
    t = bandeau(p)
    assert 'Environnement d’essai' in t and '5 décembre 2026' in t and 'Rien ne part' in t, t
    assert p.locator('#essai-bandeau[role="note"]').count() == 1
    assert p.evaluate("document.documentElement.classList.contains('essai')")
    box = p.locator('#essai-bandeau').bounding_box()
    assert box['y'] <= 1 and box['width'] >= 389, box
    no_overflow(p, 'connexion 390')
    shot(p, 'essai_connexion_390')
    login(p, 'julien')
    p.wait_for_selector('#view [data-view="dashboard"]', timeout=15000)
    settle(p, 400)
    assert p.locator('#essai-bandeau').count() == 1, 'un seul bandeau après la connexion'
    assert p.title().startswith('Essai · '), p.title()
    # la barre du haut reste sous le bandeau, puis collée en haut quand la page défile
    top = p.locator('#top').bounding_box()
    assert top['y'] >= box['height'] - 1, (top, box)
    no_overflow(p, 'ce soir 390')
    shot(p, 'essai_soir_390')
    clean(p)
    assert_clean(p, 'essai FR')
    ctx.close()


@test('essai : bandeau et titre en anglais sans un mot de français, puis en français au changement de langue ; 1366 EN', real=True)
def t_essai_en(b):
    ctx, p = essai_page(b, w=1366, h=900, lang='en')
    t = bandeau(p)
    assert 'Trial environment' in t and '5 December 2026' in t and 'Nothing is sent' in t, t
    assert not FRENCH.search(t), t
    login(p, 'noah')
    settle(p, 600)
    assert p.title().startswith('Trial · '), p.title()
    assert not FRENCH.search(bandeau(p)), bandeau(p)
    shot(p, 'essai_noah_1366')
    p.evaluate("window.__GDG.i18n.setLang('fr')")
    p.wait_for_function("document.getElementById('essai-bandeau').textContent.includes('Environnement d’essai')", timeout=5000)
    settle(p, 400)
    assert p.title().startswith('Essai · '), p.title()
    p.evaluate("window.__GDG.i18n.setLang('en')")
    p.wait_for_function("document.getElementById('essai-bandeau').textContent.includes('Trial environment')", timeout=5000)
    clean(p)
    assert_clean(p, 'essai EN')
    ctx.close()
    # sans la balise (vrai serveur ordinaire) : ni bandeau ni préfixe
    ctx, p = new_page(b, w=390, h=844, real=True)
    settle(p, 400)
    assert p.locator('#essai-bandeau').count() == 0
    assert not p.evaluate("document.documentElement.classList.contains('essai')")
    assert not p.title().startswith('Essai'), p.title()
    ctx.close()
