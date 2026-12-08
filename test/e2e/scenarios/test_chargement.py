# -*- coding: utf-8 -*-
"""Chantier T2 (2.7) « chargement plus rapide au téléphone » : client découpé par esbuild. 3.0 (UX13) : le socle ne porte
plus que la coquille et les écrans publics (moins de 600 Ko) ; Ce soir et la fiche arrivent avec le noyau de campagne
(précompressé, préchargé d'un coup) ; les écrans rares (carte, réglages, base commune…) se chargent à la
demande, avec un squelette ; hors ligne, un écran jamais ouvert s'ouvre quand même (tous les morceaux sont mis en cache
par le service worker après la première visite) ; sinon un message clair avec « Réessayer ». Téléphone (390 × 844) en
français, PC (1366 × 900) en anglais sans un mot de français."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Écran|Réessayer|Recharger|écran)\b')


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def chunks(p):
    """Morceaux du client chargés par la page : { nom sans empreinte: (octets transférés, octets décodés) }."""
    return p.evaluate("""() => Object.fromEntries(performance.getEntriesByType('resource')
      .filter((e) => new URL(e.name).pathname.startsWith('/dist/') && e.name.endsWith('.js'))
      .map((e) => [new URL(e.name).pathname.replace(/^\\/dist\\//, '').replace(/-[A-Z0-9]{8}\\.js$/, ''), [e.encodedBodySize, e.decodedBodySize]]))""")


def fichiers(p):
    """Fichiers du client chargés par la page, avec leur empreinte : { chemin sous dist/: (octets transférés, octets décodés) }."""
    return p.evaluate("""() => Object.fromEntries(performance.getEntriesByType('resource')
      .filter((e) => new URL(e.name).pathname.startsWith('/dist/'))
      .map((e) => [new URL(e.name).pathname.replace(/^\\/dist\\//, ''), [e.encodedBodySize, e.decodedBodySize]]))""")


def clean(p, *extra):
    """Erreurs attendues : 401 de /api/me avant la connexion, et celles que le scénario provoque."""
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and not any(x in e for x in extra)]


def build(p):
    return p.evaluate("fetch('dist/build.json', { cache: 'no-store' }).then((r) => r.json())")


def wait_view(p, view, timeout=15000):
    p.wait_for_function("(v) => { const el = document.querySelector('#view [data-view=\"' + v + '\"]'); return !!el && !el.querySelector('.lazy-wait'); }", arg=view, timeout=timeout)
    settle(p, 400)


@test('chargement : Ce soir et la fiche sans les écrans rares (socle précompressé), la carte à la demande ; 390 FR', real=True)
def t_socle(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    wait_view(p, 'dashboard')
    bj = build(p)
    for v in ('carte', 'combat', 'settings', 'ecran-mj', 'wiki', 'tv'):
        assert v in bj['lazy'], (v, bj['lazy'])
    got = chunks(p)
    assert not any(k.startswith('chunks/carte') or k.startswith('chunks/settings') for k in got), sorted(got)
    # les morceaux arrivent compressés (Brotli du serveur, ou gzip de Caddy en production) ; 3.0 : le socle (préchargé
    # par index.html) tient sous 600 Ko, le gros du code (noyau de campagne) vient ensuite, préchargé d'un coup
    tous = fichiers(p)
    gros = max((k for k in tous if k.endswith('.js')), key=lambda k: tous[k][1])
    enc, dec = tous[gros]
    assert dec > 300_000 and enc < dec / 2.5, (gros, enc, dec)
    socle = sum(tous.get(f, (0, 0))[1] for f in [bj['entry']] + bj['preload'])
    assert 0 < socle < 600 * 1024, socle
    assert all(f in tous for f in bj['noyau']), (bj['noyau'], sorted(tous))
    assert p.locator('link[rel="modulepreload"]').count() >= 1
    shot(p, 'ch_soir_390')
    # la fiche : dans le noyau aussi
    go(p, f'#/c/{cid(p)}/fiche'); wait_view(p, 'fiche')
    assert p.locator('#view .lazy-wait, #view .lazy-fail').count() == 0
    assert not any(k.startswith('chunks/carte') for k in chunks(p))
    # la carte : chargée au premier passage (squelette le temps du morceau), puis l'écran complet
    go(p, f'#/c/{cid(p)}/carte'); wait_view(p, 'carte')
    assert any(k.startswith('chunks/carte') for k in chunks(p)), sorted(chunks(p))
    assert p.locator('#view .view-carte h1, #view .view-carte .card').count() >= 1
    assert p.evaluate("document.activeElement && document.activeElement.tagName") in ('H1', 'MAIN', 'BODY', 'DIV'), 'focus posé'
    no_overflow(p, 'carte 390')
    shot(p, 'ch_carte_390')
    # retour à Ce soir, puis de nouveau la carte : plus de squelette (définition complète en place)
    go(p, f'#/c/{cid(p)}'); wait_view(p, 'dashboard')
    go(p, f'#/c/{cid(p)}/carte')
    assert p.locator('#view .lazy-wait').count() == 0
    clean(p)
    assert_clean(p, 'socle 390')
    ctx.close()


@test('chargement : écran pas encore mis de côté hors ligne, ou morceau refusé → message clair et « Réessayer » (390 FR, 1366 EN)', real=True)
def t_fail(b):
    # téléphone, français, sans service worker : hors ligne, un écran jamais ouvert ne peut pas venir
    ctx, p = new_page(b, w=390, h=844, real=True, query='?e2e=1&nosw')
    login(p, 'julien')
    wait_view(p, 'dashboard')
    c = cid(p)
    ctx.set_offline(True)
    go(p, f'#/c/{c}/quetes')
    p.wait_for_selector('#view .lazy-fail', timeout=10000)
    txt = p.inner_text('#view .lazy-fail')
    assert 'Écran pas encore disponible hors ligne' in txt and 'Réessayer' in txt, txt
    for sel in ('[data-a="lazy-retry"]', '[data-a="lazy-reload"]'):
        assert p.locator(f'#view .lazy-fail {sel}').bounding_box()['height'] >= 44, sel
    no_overflow(p, 'hors ligne 390')
    shot(p, 'ch_horsligne_390')
    # retour du réseau : « Réessayer » ouvre l'écran
    ctx.set_offline(False)
    p.click('#view [data-a="lazy-retry"]')
    wait_view(p, 'quetes')
    assert p.locator('#view .lazy-fail').count() == 0
    clean(p, 'Failed to fetch', 'dynamically imported')
    assert_clean(p, 'hors ligne 390')
    ctx.close()

    # PC, anglais : le serveur refuse le morceau (version remplacée entre-temps, par exemple)
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en', query='?e2e=1&nosw')
    login(p, 'sarah')
    wait_view(p, 'dashboard')
    c = cid(p)
    refused = []

    def refuse(route):
        refused.append(route.request.url)
        route.fulfill(status=404, body='')
    ctx.route(re.compile(r'.*/dist/chunks/relations-[A-Z0-9]+\.js'), refuse)
    go(p, f'#/c/{c}/relations')
    p.wait_for_selector('#view .lazy-fail', timeout=10000)
    assert refused, 'le morceau a bien été demandé'
    txt = p.inner_text('#view .lazy-fail')
    assert 'Screen unavailable' in txt and 'Try again' in txt and 'Reload' in txt, txt
    left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
    assert not left, left
    shot(p, 'ch_refus_1366_en')
    ctx.unroute(re.compile(r'.*/dist/chunks/relations-[A-Z0-9]+\.js'))
    p.click('#view [data-a="lazy-retry"]')
    wait_view(p, 'relations')
    no_overflow(p, 'relations 1366')
    clean(p, 'status of 404', 'dynamically imported')
    assert_clean(p, 'refus 1366')
    ctx.close()


@test('chargement : hors ligne après une première visite, un écran jamais ouvert s’ouvre (tous les morceaux en cache) ; 390 FR', real=True)
def t_offline_cached(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    wait_view(p, 'dashboard')
    c = cid(p)
    # le service worker s'installe après le premier affichage : toute la version (socle et morceaux) entre en cache
    p.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)", timeout=20000)
    p.wait_for_function("!!navigator.serviceWorker.controller", timeout=20000)
    files = build(p)['files']
    assert any(f.startswith('chunks/pantheon-') for f in files), files
    p.wait_for_function("""async (files) => { for (const f of files) if (!(await caches.match('dist/' + f))) return false; return true; }""", arg=files, timeout=20000)
    assert not any(k.startswith('chunks/pantheon') for k in chunks(p)), 'écran jamais ouvert'
    ctx.set_offline(True)
    go(p, f'#/c/{c}/pantheon')
    wait_view(p, 'pantheon')
    assert p.locator('#view .lazy-fail').count() == 0
    no_overflow(p, 'panthéon hors ligne 390')
    shot(p, 'ch_horsligne_cache_390')
    # la montée de niveau (parcours chargé au premier geste) est aussi en cache
    assert p.evaluate("""async (files) => { const r = await Promise.all(files.filter((f) => f.startsWith('chunks/')).map((f) => caches.match('dist/' + f))); return r.every(Boolean); }""", files)
    ctx.set_offline(False)
    settle(p, 800)
    clean(p, 'status of 503', 'Failed to fetch')  # requêtes /api hors ligne (réponse « hors ligne » du service worker)
    assert_clean(p, 'hors ligne avec cache')
    ctx.close()
