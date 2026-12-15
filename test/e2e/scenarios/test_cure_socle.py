# -*- coding: utf-8 -*-
"""4.3 (cure du socle) : le socle (code de démarrage, feuille commune, amorce, textes du socle) passe sous 540 Ko sans
rien changer à ce que voit l'utilisateur. Ce qui n'agit que dans une campagne (bandeau du personnage, présence, lumière,
encre, tableaux d'en-tête, effets des gestes, version de règles de la campagne) arrive avec le noyau de campagne.
Vérifié ici : l'écran de connexion s'affiche et change de langue avec le noyau refusé par le réseau (il est préchargé
pendant la saisie, jamais attendu par cet écran ; téléphone, français puis anglais) ; après la connexion, la fiche a son
bandeau ; un lien direct vers la fiche (#/c/<id>/fiche) ouvert au premier chargement s'affiche complet, bandeau compris
(PC, anglais)."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, low_contrast, assert_clean

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Connexion|Mot de passe|Identifiant)\b')


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def build(p):
    return p.evaluate("fetch('dist/build.json', { cache: 'no-store' }).then((r) => r.json())")


def fichiers(p):
    """Fichiers du client chargés par la page (chemins sous dist/)."""
    return p.evaluate("""() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname)
      .filter((x) => x.startsWith('/dist/')).map((x) => x.replace(/^\\/dist\\//, ''))""")


def clean(p):
    """Erreur attendue : 401 de /api/me avant la connexion."""
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


def wait_view(p, view, timeout=15000):
    p.wait_for_function("(v) => { const el = document.querySelector('#view [data-view=\"' + v + '\"]'); return !!el && !el.querySelector('.lazy-wait'); }", arg=view, timeout=timeout)
    settle(p, 500)


def francais(p):
    """Mots français restés dans l'écran anglais : hors noms des langues (lang="fr") et nom de l'appli."""
    txt = p.evaluate("""() => { const v = document.querySelector('#view').cloneNode(true); v.querySelectorAll('[lang]:not([lang^="en"])').forEach((e) => e.remove());
      return v.innerText.replace(/Grimoire de la Guilde/g, ''); }""")
    return sorted(set(txt[max(0, m.start() - 15):m.end() + 15] for m in FRENCH.finditer(txt)))


NOYAU = re.compile(r'.*/dist/chunks/noyau-[A-Z0-9]+\.js(\?.*)?$')


def contraste(p, label):
    bad = low_contrast(p, '#view')
    assert not bad, f'{label} : contraste insuffisant {bad[:4]}'


@test('cure du socle : connexion sans le noyau (390, FR puis EN), puis la fiche et son bandeau après la connexion', real=True)
def t_connexion(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    # le noyau de campagne refusé par le réseau : l'écran de connexion vient du socle seul
    refus = []

    def refuse(route):
        refus.append(route.request.url)
        route.abort()
    ctx.route(NOYAU, refuse)
    p.reload()
    p.wait_for_selector('body.ready', timeout=15000)
    p.wait_for_selector('form[data-form="login"]')
    settle(p, 600)
    assert p.locator('#view input[name="lang"][value="en"]').count() == 1, 'choix de la langue à l’écran de connexion'
    assert p.evaluate("document.documentElement.lang") == 'fr'
    no_overflow(p, 'connexion 390 FR')
    contraste(p, 'connexion 390 FR')
    shot(p, 'cs_connexion_390_fr')
    # changement de langue sur l'écran de connexion : textes anglais, toujours sans le noyau
    p.click('#view label:has(input[name="lang"][value="en"])')
    p.wait_for_function("document.documentElement.lang === 'en'", timeout=8000)
    settle(p, 400)
    left = francais(p)
    assert not left, left
    assert p.locator('form[data-form="login"] button[type="submit"]').is_enabled()
    no_overflow(p, 'connexion 390 EN')
    contraste(p, 'connexion 390 EN')
    shot(p, 'cs_connexion_390_en')
    # rien d'autre que le noyau refusé (préchargement manqué : message réseau seulement)
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'ERR_FAILED' not in e and 'noyau' not in e and 'Failed to fetch' not in e]
    assert_clean(p, 'connexion sans le noyau')
    ctx.close()
    # connexion (réseau normal) : le noyau arrive, la fiche a son bandeau du personnage (posé par le noyau)
    ctx, p = new_page(b, w=390, h=844, real=True)
    bj = build(p)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    settle(p, 600)
    assert all(f in fichiers(p) for f in bj['noyau']), 'noyau chargé après la connexion'
    go(p, f'#/c/{cid(p)}/fiche')
    wait_view(p, 'fiche')
    p.wait_for_selector('#top .hud', timeout=8000)
    assert p.inner_text('#top .hud-hpn b').strip().lstrip('-').isdigit(), p.inner_text('#top .hud')
    no_overflow(p, 'fiche 390 FR')
    contraste(p, 'fiche 390 FR')
    shot(p, 'cs_fiche_390_fr')
    clean(p)
    assert_clean(p, 'connexion puis fiche 390')
    ctx.close()


@test('cure du socle : lien direct vers la fiche (#/c/<id>/fiche) au premier chargement, bandeau compris ; 1366 EN', real=True)
def t_lien_direct(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    settle(p, 400)
    c = cid(p)
    # nouvel onglet ouvert directement sur la fiche (session déjà là) : premier chargement complet de la page
    base = p.url.split('#')[0]
    p.goto('about:blank')
    p.goto(f'{base}#/c/{c}/fiche')
    p.wait_for_selector('body.ready', timeout=15000)
    wait_view(p, 'fiche')
    assert p.evaluate("location.hash") == f'#/c/{c}/fiche', p.evaluate("location.hash")
    assert p.evaluate("document.documentElement.lang") == 'en'
    p.wait_for_selector('#top .hud', timeout=8000)
    assert p.locator('#top .hud-ac b').count() >= 1, p.inner_text('#top .hud')
    assert p.locator('#view .lazy-wait, #view .lazy-fail').count() == 0
    no_overflow(p, 'fiche 1366 EN')
    contraste(p, 'fiche 1366 EN')
    shot(p, 'cs_fiche_lien_1366_en')
    # l'écran de connexion au PC, en anglais (même socle)
    ctx2, p2 = new_page(b, w=1366, h=900, real=True, lang='en')
    p2.wait_for_selector('form[data-form="login"]')
    settle(p2, 400)
    left = francais(p2)
    assert not left, left
    no_overflow(p2, 'connexion 1366 EN')
    contraste(p2, 'connexion 1366 EN')
    shot(p2, 'cs_connexion_1366_en')
    clean(p2)
    assert_clean(p2, 'connexion 1366 EN')
    ctx2.close()
    clean(p)
    assert_clean(p, 'lien direct 1366 EN')
    ctx.close()
