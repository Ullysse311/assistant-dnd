# -*- coding: utf-8 -*-
"""2.10 : journal de toutes les versions dans l'aide, contre le VRAI serveur (run.py --real).
remy (joueur, français, téléphone 390) : Aide → Journal des versions (entrée sous les guides), version en service
marquée, points « En bref », points du MJ repliés, « Pour les développeurs » et « Tests » absents, détail déplié à la
demande, « Tout », versions précédentes, recherche « carte » (mots surlignés) puis une version entière, lien depuis
Aide → Nouveautés et depuis la fenêtre « Quoi de neuf ». noah (MJ, anglais, PC 1366) : toutes les versions en
anglais jusqu'à la 0.1.0, sans un mot de français, filtre selon son rôle, recherche « spells », 2.0.0 en détail.
julien (administrateur) : les puces des développeurs et des tests montrées avec « Ce qui me concerne ».
Pas de débordement à 390 px, contraste AA (thème clair et thème de nuit)."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Aide|Guide|Joueurs?|Réglages|Tout|Journal|Version précédente|Voir)\b')
# noms propres de la démo et des journaux (campagne, personnages, sauvegardes importées) : pas du texte d'interface
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Château-Suif', 'Maître', 'Orvil', 'Grimoire de la Guilde', 'Toulouse']
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + (document.querySelector('#top')?.innerText || '') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def open_as(b, user, w=390, h=844, lang='fr', query=''):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, query=query)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def cards(p):
    return p.locator('.jr-list > .jr-v').evaluate_all('(els) => els.map((e) => e.dataset.version)')


def wait_cards(p, n):
    p.wait_for_function(f"document.querySelectorAll('.jr-list > .jr-v').length >= {n}", timeout=10000); settle(p, 300)


def open_detail(p, v):
    btn = f'.jr-v[data-version="{v}"] [data-a="jr-detail"]'
    p.locator(btn).scroll_into_view_if_needed()
    p.click(btn)
    p.wait_for_selector(f'.jr-v[data-version="{v}"] .jr-detail .jr-g', timeout=8000); settle(p, 300)
    assert p.get_attribute(btn, 'aria-expanded') == 'true'


def night(p, theme='registre-nuit'):
    """Thème de nuit (ou retour au thème automatique) : étiquettes, mots surlignés et version en service lisibles."""
    p.evaluate("(t) => window.__GDG.prefs.setUserPrefs({ theme: t })", theme); settle(p, 600)


def search(p, q):
    p.fill('#jr-q', q)
    p.press('#jr-q', 'Enter')
    p.wait_for_selector('.jr-hit, [data-key="jcount"]', timeout=8000); settle(p, 500)


@test('journal : remy (joueur, FR, téléphone) — versions, filtre, détail, recherche, liens des nouveautés', real=True)
def t_remy(b):
    ctx, p, cid = open_as(b, 'remy')
    try:
        version = p.evaluate('window.__GDG.app.features.version')
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-guides .aide-guide'); settle(p, 300)
        assert p.locator('.aide-jlink').count() == 1, 'entrée « Journal des versions » sous les guides'
        assert 'Journal des versions' in p.inner_text('.aide-jlink')
        p.click('.aide-jlink'); p.wait_for_selector('.jr-list > .jr-v'); wait_cards(p, 5)
        assert p.evaluate('location.hash') == f'#/c/{cid}/aide/journal'
        assert 'Journal des versions' in p.inner_text('.view-aide h1')
        assert cards(p)[:1] == [version] and len(cards(p)) == 5, cards(p)
        cur = f'.jr-v[data-version="{version}"]'
        assert 'En service' in p.inner_text(f'{cur} .jr-vh'), 'version en service marquée'
        assert p.locator('.jr-cur').count() == 1
        assert p.is_checked('input[name="jr-f"][value="me"]'), '« Ce qui me concerne » par défaut'
        assert 'joueur' in p.inner_text('.jr-hint')
        # points « En bref » : ceux du joueur et de tous ; ceux du MJ repliés ; ni développeurs ni tests
        assert p.locator(f'{cur} .jr-brief > .jr-l .jr-it').count() >= 1
        assert p.locator('.jr-kind').count() == 0
        no_overflow(p, 'journal 390')
        assert not low_contrast(p), low_contrast(p)
        shot(p, 'journal_fr_390_liste')
        # le détail se déplie à la demande ; les puces des développeurs n'y sont pas pour un joueur
        open_detail(p, version)
        assert p.locator(f'{cur} .jr-detail .jr-it').count() >= 1
        assert 'développeurs' not in p.inner_text(f'{cur} .jr-detail').lower()
        no_overflow(p, 'détail 390')
        shot(p, 'journal_fr_390_detail')
        # « Tout » : plus rien de replié, les points des développeurs et des tests apparaissent, avec leur étiquette
        p.click('.jr-seg label:has(input[value="all"])'); settle(p, 500)
        assert p.locator(f'{cur} .jr-other').count() == 0
        assert p.locator(f'{cur} .jr-kind').count() >= 1, 'étiquette « Développeurs »'
        assert p.locator(f'{cur} .jr-role[data-role="gm"]').count() >= 1, 'étiquette « MJ »'
        assert 'Tous les points' in p.inner_text('.jr-hint')
        assert not low_contrast(p), low_contrast(p)
        shot(p, 'journal_fr_390_tout')
        night(p)
        assert not low_contrast(p), ('nuit', low_contrast(p))
        shot(p, 'journal_fr_390_tout_nuit')
        night(p, 'auto')
        p.click('.jr-seg label:has(input[value="me"])'); settle(p, 400)
        # versions précédentes : la page suivante s'ajoute, sa première version prend le focus
        p.locator('[data-a="jr-more"]').scroll_into_view_if_needed()
        p.click('[data-a="jr-more"]'); wait_cards(p, 10)
        assert len(cards(p)) == 10 and len(set(cards(p))) == 10, cards(p)
        p.wait_for_function("document.activeElement && document.activeElement.id && document.activeElement.id.startsWith('jr-h-')", timeout=5000)
        focused = p.evaluate('document.activeElement.closest(".jr-v").dataset.version')
        assert focused == cards(p)[5], (focused, cards(p))
        # la 2.9.0 a des points du MJ et un point des joueurs : elle sert de repère, quelle que soit la version en service
        # (vérifiée une fois sa page chargée : chaque page montre 5 versions, et chaque nouvelle version la repousse)
        v29 = '.jr-v[data-version="2.9.0"]'
        for _ in range(8):
            if p.locator(v29).count() or not p.locator('[data-a="jr-more"]').count():
                break
            n = len(cards(p))
            p.locator('[data-a="jr-more"]').scroll_into_view_if_needed()
            p.click('[data-a="jr-more"]'); wait_cards(p, n + 1)
        summ = p.inner_text(f'{v29} .jr-other > summary')
        assert re.search(r'\d+ points? pour d’autres rôles \(MJ', summ), summ
        assert not p.is_visible(f'{v29} .jr-other .jr-it'), 'repliés tant qu’on ne les ouvre pas'
        no_overflow(p, 'pages 390')
        # recherche d'un mot dans toutes les versions : seulement les points trouvés, surlignés
        p.locator('#jr-q').scroll_into_view_if_needed()
        search(p, 'carte')
        count = p.inner_text('[data-key="jcount"]')
        assert re.search(r'\d+ versions parlent de « carte »', count), count
        assert p.locator('.jr-hit').count() >= 3
        assert p.locator('.jr-hit mark').count() >= 3, 'mots trouvés surlignés'
        assert all('carte' in m.lower() for m in p.locator('.jr-hit mark').all_text_contents()[:10])
        no_overflow(p, 'recherche 390')
        assert not low_contrast(p), low_contrast(p)
        shot(p, 'journal_fr_390_recherche')
        night(p)
        assert not low_contrast(p), ('nuit', low_contrast(p))
        shot(p, 'journal_fr_390_recherche_nuit')
        night(p, 'auto')
        first = p.get_attribute('.jr-hit', 'data-version')
        p.click('.jr-hit [data-a="jr-open"]'); settle(p, 900)
        assert p.evaluate('location.hash') == f'#/c/{cid}/aide/journal/{first}'
        p.wait_for_selector('.jr-v .jr-detail', timeout=8000); settle(p, 300)
        assert p.locator('.jr-v').count() == 1 and p.get_attribute('.jr-v', 'data-version') == first
        assert p.input_value('#jr-q') == '', 'la recherche s’efface'
        assert 'Journal des versions' in p.inner_text('.aide-crumbs')
        no_overflow(p, 'version 390')
        shot(p, 'journal_fr_390_version')
        # version inconnue
        go(p, f'#/c/{cid}/aide/journal/9.9.9'); settle(p, 800)
        assert 'n’est pas dans le journal' in p.inner_text('.view-aide')
        # Aide → Nouveautés : « Voir toutes les versions »
        go(p, f'#/c/{cid}/aide/nouveautes'); p.wait_for_selector('[data-key="news-journal"] a'); settle(p, 300)
        p.click('[data-key="news-journal"] a'); p.wait_for_selector('.jr-list > .jr-v'); settle(p, 300)
        assert p.evaluate('location.hash') == f'#/c/{cid}/aide/journal'
        # fenêtre « Quoi de neuf » après une mise à jour : lien vers toutes les versions, qui la ferme
        p.evaluate("window.__GDG.prefs.setUserPrefs({ tour20: true, seenVersion: '2.0.1' })"); settle(p, 900)
        p.goto(p.url.split('?')[0] + '?e2e=1&news=1#' + f'/c/{cid}/dashboard'); p.wait_for_selector('body.ready')
        p.wait_for_selector(f'{TOP}.aide-news-sheet', timeout=8000); settle(p, 300)
        assert 'Voir toutes les versions' in p.inner_text(f'{TOP} [data-news-journal]')
        no_overflow(p, 'nouveautés 390')
        shot(p, 'journal_fr_390_quoi_de_neuf')
        p.click(f'{TOP} [data-news-journal]'); settle(p, 900)
        p.wait_for_selector('.jr-list > .jr-v', timeout=8000)
        assert p.locator(f'{TOP}.aide-news-sheet').count() == 0, 'la fenêtre se ferme'
        assert p.evaluate('window.__GDG.prefs.userPrefs().seenVersion') == version, 'version marquée vue'
        assert not p.evaluate('Array.from(window.__GDG.i18n.missing)')
        clean(p)
        p.errors[:] = [e for e in p.errors if 'status of 404' not in e]  # la version 9.9.9 demandée ci-dessus
        assert_clean(p, 'journal remy')
    finally:
        ctx.close()


@test('journal : noah (MJ, EN, PC) — toutes les versions en anglais, sans mot français, filtre du MJ, recherche', real=True)
def t_noah(b):
    ctx, p, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    try:
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-guides .aide-guide'); settle(p, 300)
        assert 'Release history' in p.inner_text('.aide-jlink')
        assert 'See all versions' in p.inner_text('[data-key="news-journal"]'), 'lien depuis la carte des nouveautés'
        p.click('[data-key="news-journal"]'); p.wait_for_selector('.jr-list > .jr-v'); wait_cards(p, 5)
        assert 'Release history' in p.inner_text('.view-aide h1')
        assert 'GM' in p.inner_text('.jr-hint')
        # le MJ voit ses points ; ceux des joueurs sont repliés
        top = p.locator('.jr-list > .jr-v').first
        assert top.locator('.jr-role[data-role="gm"]').count() >= 1
        left = french_left(p); assert not left, f'journal : {left}'
        no_overflow(p, 'journal 1366')
        assert not low_contrast(p), low_contrast(p)
        shot(p, 'journal_en_1366_liste')
        # toutes les pages jusqu'à la toute première version, toutes en anglais
        for _ in range(8):
            if not p.locator('[data-a="jr-more"]').count():
                break
            n = len(cards(p))
            p.click('[data-a="jr-more"]'); wait_cards(p, n + 1)
        assert p.locator('.jr-end').count() == 1 and 'very first version' in p.inner_text('.jr-end')
        # repère : la 2.9.0 (points des joueurs repliés pour le MJ), sur une page suivante depuis la 3.0
        assert 'other roles (player' in p.inner_text('.jr-v[data-version="2.9.0"] .jr-other > summary')
        all_v = cards(p)
        assert all_v[-1] == '0.1.0' and len(all_v) >= 21, all_v
        assert p.locator('.jr-v[lang="fr"]').count() == 0, 'aucune version repliée sur le français'
        left = french_left(p); assert not left, f'toutes les versions : {left}'
        # 2.0.0 en détail : sous-sections en anglais
        go(p, f'#/c/{cid}/aide/journal/2.0.0'); p.wait_for_selector('.jr-v .jr-detail .jr-g', timeout=8000); settle(p, 400)
        heads = p.locator('.jr-detail .jr-g h3').all_inner_texts()
        assert 'For the GM' in heads and 'Security' in heads, heads
        assert 'other roles (player' in p.inner_text('.jr-v'), 'la sous-section des joueurs repliée pour le MJ'
        p.click('.jr-seg label:has(input[value="all"])'); settle(p, 500)
        left = french_left(p); assert not left, f'2.0.0 : {left}'
        no_overflow(p, '2.0.0 1366')
        shot(p, 'journal_en_1366_version')
        # recherche
        p.click('.jr-seg label:has(input[value="me"])'); settle(p, 300)
        search(p, 'spells')
        assert re.search(r'\d+ versions mention “spells”', p.inner_text('[data-key="jcount"]'))
        assert p.locator('.jr-hit mark').count() >= 2
        left = french_left(p); assert not left, f'search : {left}'
        shot(p, 'journal_en_1366_recherche')
        assert not p.evaluate('Array.from(window.__GDG.i18n.missing)')
        clean(p); assert_clean(p, 'journal noah')
    finally:
        ctx.close()


@test('journal : julien (administrateur) — puces des développeurs et des tests avec « Ce qui me concerne »', real=True)
def t_julien(b):
    ctx, p, cid = open_as(b, 'julien')
    try:
        version = p.evaluate('window.__GDG.app.features.version')
        go(p, f'#/c/{cid}/aide/journal'); wait_cards(p, 5)
        assert p.is_checked('input[name="jr-f"][value="me"]')
        assert 'administrateur' in p.inner_text('.jr-hint')
        open_detail(p, version)
        assert p.locator(f'.jr-v[data-version="{version}"] .jr-detail .jr-kind').count() >= 1, 'puces des développeurs montrées à l’administrateur'
        clean(p); assert_clean(p, 'journal julien')
    finally:
        ctx.close()
