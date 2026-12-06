# -*- coding: utf-8 -*-
"""Aide intégrée contre le VRAI serveur (run.py --real) : centre d'aide tiré des guides (recherche plein texte, liens
profonds, sommaire), tutoriels pas à pas (bulle qui suit d'écran en écran, élément entouré), « ? » de l'en-tête et
touche ?, premiers pas cochés tout seuls et rangeables, nouveautés proposées une fois après une mise à jour.
julien en français sur téléphone (390 px), noah (MJ) en anglais sur PC (1366 px) sans un mot de français, sarah
(joueuse non administratrice) sans le guide du MJ ni le déploiement."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Aide|Guide|Joueur|Réglages|Suivant|Précédent|Étape|Sommaire|Tutoriel)\b')
# noms propres de la démo (campagne, personnages, lieux) : pas du texte d'interface
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Château-Suif', 'Maître', 'Orvil', 'Français', 'Grimoire de la Guilde', 'Toulouse']


def clean(p):
    # 401 attendu au démarrage sans session (GET /api/me) ; polices Google refusées par la CSP du serveur
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') + ' ' + (document.querySelector('#top')?.innerText || '') + ' ' + Array.from(document.querySelectorAll('dialog[open], .toast, #coach')).map((d) => d.innerText).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def cid_of(p):
    return p.evaluate("location.hash.split('/')[2]")


def open_as(b, user, w=390, h=844, lang='fr', query=''):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, query=query)
    login(p, user)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 500)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    p.evaluate(f"window.__GDG.i18n.setLang('{lang}')")
    settle(p, 500)
    return ctx, p, cid_of(p)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def in_view(p, sel):
    return p.evaluate("(s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 40; }", sel)


def coach_title(p):
    return p.inner_text('#coach .coach-t')


@test('aide : julien (FR, téléphone) — centre d’aide, recherche, lien profond, tutoriel « Lancer des dés », touche ?', real=True)
def t_julien(b):
    ctx, p, cid = open_as(b, 'julien')
    try:
        # « ? » à côté du nom de l'écran, sur chaque écran principal
        assert p.locator('#top [data-a="help-here"]').count() == 1, 'bouton « ? » de l’en-tête'
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-guides .aide-guide'); settle(p, 400)
        assert p.locator('#top [data-a="help-here"]').count() == 0, 'pas de « ? » sur le centre d’aide lui-même'
        txt = p.inner_text('.view-aide')
        for needle in ('Premiers pas', 'Tutoriels pas à pas', 'Guide du joueur', 'Connecteur Claude', 'Nouveautés', 'Qui peut lire quoi', 'SRD 5.2.1'):
            assert needle in txt, needle
        assert p.locator('.aide-steps .aide-step').count() == 6, 'premiers pas du joueur'
        assert p.locator('.aide-tutos [data-a="tuto-start"]').count() == 6, 'les six tutoriels des joueurs (julien est joueur dans cette campagne ; 2.2 : « Personnaliser son interface »)'
        no_overflow(p, 'aide 390')
        shot(p, 'aide_fr_390_accueil')
        # recherche plein texte, sans accents
        p.fill('#aide-q', 'vrais des'); settle(p, 700)
        p.wait_for_selector('.aide-hits .aide-hit')
        first = p.inner_text('.aide-hits li:first-child')
        assert 'Guide du joueur' in first or 'Connecteur' in first, first
        assert p.locator('.aide-hits mark').count() >= 2, 'mots trouvés surlignés'
        assert 'résultat' in p.inner_text('.aide-count')
        no_overflow(p, 'recherche 390')
        shot(p, 'aide_fr_390_recherche')
        p.click('.aide-hits li:first-child a'); settle(p, 900)
        assert re.search(r'#/c/[^/]+/aide/(joueur|connecteur)/', p.evaluate('location.hash')), p.evaluate('location.hash')
        p.wait_for_selector('.aide-chapter')
        assert p.locator('.aide-hits').count() == 0, 'la recherche s’efface en ouvrant un résultat'
        # lien profond vers une sous-section (clé stable) : défilement jusqu'à son titre, lien à copier
        go(p, f'#/c/{cid}/aide/joueur/sac'); settle(p, 900)
        p.wait_for_selector('#aide-s-sac-et-objets')
        assert in_view(p, '#aide-s-sac-et-objets h2'), 'la section « Sac et objets » est à l’écran'
        assert p.inner_text('.view-aide h1').startswith('4.'), 'le chapitre entier (« 4. Ton personnage ») est affiché'
        assert p.locator('#aide-s-sac-et-objets [data-a="aide-copy"]').count() == 1
        assert p.get_attribute('#aide-s-sac-et-objets [data-a="aide-copy"]', 'data-href').endswith('/aide/joueur/sac')
        chip = p.locator('#aide-s-sac-et-objets .aide-chips a')
        assert chip.count() == 1 and 'Sac' in chip.inner_text(), 'bouton « Ouvrir : Sac »'
        assert p.locator('.aide-pager a[rel="next"]').count() == 1
        no_overflow(p, 'chapitre 390')
        shot(p, 'aide_fr_390_chapitre')
        # section inconnue : le guide quand même, avec un mot
        go(p, f'#/c/{cid}/aide/joueur/nulle-part'); settle(p, 600)
        assert 'n’existe plus' in p.inner_text('.view-aide')
        # sommaire du guide
        go(p, f'#/c/{cid}/aide/joueur'); settle(p, 600)
        assert p.locator('.aide-toc > li').count() >= 8
        # tutoriel « Lancer des dés » : la bulle mène à l'écran, entoure le champ, suit d'écran en écran
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-tutos'); settle(p, 300)
        p.click('.aide-tutos [data-a="tuto-start"][data-id="j-des"]'); settle(p, 1200)
        p.wait_for_selector('#coach')
        assert '/des' in p.evaluate('location.hash'), p.evaluate('location.hash')
        assert 'Étape 1 sur 3' in p.inner_text('#coach') and coach_title(p) == 'L’écran Dés'
        p.wait_for_selector('.coach-ring:not([hidden])', timeout=4000)
        ring = p.evaluate("(() => { const a = document.querySelector('.coach-ring').getBoundingClientRect(); const b = document.getElementById('ds-expr').getBoundingClientRect(); return [a.left <= b.left, a.right >= b.right, a.top <= b.top, a.bottom >= b.bottom]; })()")
        assert all(ring), f'l’anneau entoure le champ de formule : {ring}'
        no_overflow(p, 'tutoriel 390')
        shot(p, 'aide_fr_390_tutoriel')
        # le dernier bouton de la page reste atteignable au-dessus de la bulle
        p.click('#coach [data-coach="next"]'); settle(p, 600)
        assert coach_title(p) == 'Tes vrais dés'
        p.click('#coach [data-coach="min"]'); settle(p, 300)
        assert p.locator('#coach.min').count() == 1 and p.locator('#coach .coach-b').count() == 0, 'bulle réduite'
        p.click('#coach [data-coach="min"]'); settle(p, 300)
        p.click('#coach [data-coach="next"]'); settle(p, 1200)
        assert '/fiche' in p.evaluate('location.hash'), 'étape suivante sur la fiche'
        assert 'Étape 3 sur 3' in p.inner_text('#coach')
        # la bulle survit à un rechargement (état gardé pour l'onglet)
        p.reload(); p.wait_for_selector('body.ready'); p.wait_for_selector('#coach', timeout=8000); settle(p, 600)
        assert 'Étape 3 sur 3' in p.inner_text('#coach')
        p.click('#coach [data-coach="prev"]'); settle(p, 900)
        assert coach_title(p) == 'Tes vrais dés'
        p.click('#coach [data-coach="next"]'); settle(p, 900)
        p.click('#coach [data-coach="done"]'); settle(p, 600)
        assert p.locator('#coach').count() == 0 and p.locator('.coach-ring').count() == 0
        assert 'Tutoriel terminé' in p.inner_text('#toasts')
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-tutos'); settle(p, 300)
        assert 'Refaire' in p.inner_text('[data-key="tu-j-des"]'), 'tutoriel marqué fait'
        # touche ? : aide de l'écran affiché (ici, Dés), avec son tutoriel
        go(p, f'#/c/{cid}/des'); settle(p, 800)
        p.keyboard.press('?')
        p.wait_for_selector('dialog.sheet[open].aide-here-sheet .aide-prose', timeout=5000); settle(p, 300)
        sh = p.inner_text('dialog.sheet[open].aide-here-sheet')
        assert 'Aide · Dés' in sh and 'Guide du joueur' in sh, sh[:300]
        assert p.locator('dialog.sheet[open] [data-a="tuto-start"][data-id="j-des"]').count() == 1
        no_overflow(p, 'aide de l’écran 390')
        shot(p, 'aide_fr_390_ecran')
        p.click('dialog.sheet[open] .sheet-f a[href*="/aide/"]'); settle(p, 900)
        assert '/aide/joueur/' in p.evaluate('location.hash'), 'lire la suite dans le centre d’aide'
        assert p.locator('dialog.sheet[open]').count() == 0
        # écran Fiche : le « ? » de l'en-tête
        go(p, f'#/c/{cid}/fiche'); settle(p, 900)
        p.click('#top [data-a="help-here"]')
        p.wait_for_selector('dialog.sheet[open].aide-here-sheet .aide-prose', timeout=5000)
        assert 'La fiche' in p.inner_text('dialog.sheet[open]')
        p.keyboard.press('Escape'); settle(p, 300)
        # la touche ? ne s'ouvre pas pendant une saisie
        go(p, f'#/c/{cid}/des'); settle(p, 600)
        p.click('#ds-expr'); p.keyboard.type('?'); settle(p, 400)
        assert p.locator('dialog.sheet[open].aide-here-sheet').count() == 0
        assert not p.evaluate('Array.from(window.__GDG.i18n.missing)')
        clean(p); assert_clean(p, 'aide julien')
    finally:
        ctx.close()


@test('aide : noah (MJ, EN, PC) — premiers pas, aide de l’écran du MJ et tutoriel de l’écran de table, sans un mot de français', real=True)
def t_noah(b):
    ctx, p, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    try:
        go(p, f'#/c/{cid}/ecran-mj'); p.wait_for_selector('.view-ecran-mj .mj-screen'); settle(p, 900)
        p.wait_for_selector('.aide-mini', timeout=6000)
        mini = p.inner_text('.aide-mini')
        assert 'First steps' in mini and 'Next step' in mini, mini
        left = french_left(p, '.aide-mini'); assert not left, f'GM screen : {left}'  # le reste de l'écran montre les textes des joueurs
        shot(p, 'aide_en_1366_ecran_mj')
        # « ? » de l'en-tête : la partie du guide du MJ sur cet écran, et le tutoriel de l'écran de table
        p.click('#top [data-a="help-here"]')
        p.wait_for_selector('dialog.sheet[open].aide-here-sheet .aide-prose', timeout=5000); settle(p, 300)
        sh = p.inner_text('dialog.sheet[open]')
        assert 'Help · GM screen' in sh and 'GM guide' in sh and 'GM screen' in sh, sh[:300]
        left = french_left(p, 'dialog.sheet[open]'); assert not left, f'GM screen help : {left}'
        shot(p, 'aide_en_1366_aide_ecran')
        p.click('dialog.sheet[open] [data-a="tuto-start"][data-id="mj-ecran"]'); settle(p, 1200)
        p.wait_for_selector('#coach')
        assert p.locator('dialog.sheet[open]').count() == 0
        assert coach_title(p) == 'Create a screen link'
        p.wait_for_selector('.coach-ring:not([hidden])', timeout=6000); settle(p, 1200)
        ring = p.evaluate("(() => { const a = document.querySelector('.coach-ring').getBoundingClientRect(); const b = document.querySelector('[data-key=\"p-tv\"]').getBoundingClientRect(); return Math.abs(a.left + 6 - b.left) < 3 && Math.abs(a.width - 12 - b.width) < 3; })()")
        assert ring, 'l’anneau entoure le panneau « Table screen »'
        box = p.evaluate("(() => { const r = document.getElementById('coach').getBoundingClientRect(); return [r.right <= innerWidth, r.bottom <= innerHeight, r.width < 460]; })()")
        assert all(box), f'bulle en bas à droite sur PC : {box}'
        left = french_left(p, '#coach'); assert not left, f'coach : {left}'
        shot(p, 'aide_en_1366_tutoriel')
        p.click('#coach [data-coach="next"]'); settle(p, 500)
        p.click('#coach [data-coach="next"]'); settle(p, 1200)
        assert '/combat' in p.evaluate('location.hash'), 'la bulle mène au combat'
        assert coach_title(p) == 'Combat'
        p.click('#coach [data-coach="next"]'); settle(p, 1200)
        assert '/carte' in p.evaluate('location.hash')
        p.click('#coach [data-coach="close"]'); settle(p, 400)
        assert p.locator('#coach').count() == 0
        # premiers pas : « Show me » lance le tutoriel de l'étape ; ranger puis remettre en vue
        go(p, f'#/c/{cid}/ecran-mj'); p.wait_for_selector('.aide-mini'); settle(p, 500)
        p.click('.aide-mini [data-a="tuto-start"]'); settle(p, 1200)
        p.wait_for_selector('#coach')
        left = french_left(p, '#coach'); assert not left, f'coach : {left}'
        p.click('#coach [data-coach="close"]'); settle(p, 300)
        go(p, f'#/c/{cid}/ecran-mj'); p.wait_for_selector('.aide-mini'); settle(p, 400)
        p.click('.aide-mini [data-a="steps-hide"]'); settle(p, 600)
        assert p.locator('.aide-mini').count() == 0, 'liste rangée'
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-steps'); settle(p, 400)
        assert p.locator('.aide-steps [data-a="steps-unhide"]').count() == 1
        assert p.locator('.aide-steps .aide-step').count() == 7, 'les sept étapes du MJ'
        p.click('.aide-steps [data-a="steps-unhide"]'); settle(p, 500)
        # centre d'aide en anglais : le MJ voit d'abord ses tutoriels et son guide
        assert p.locator('.aide-tutos [data-a="tuto-start"]').count() == 14  # 8 du MJ, 6 des joueurs (2.2 : vues)
        assert p.inner_text('.aide-guide-l li:first-child').startswith('GM guide')
        assert [x.strip() for x in p.locator('.aide-guide .t').all_inner_texts()] == ['GM guide', 'Player guide', 'Claude connector'], 'noah n’est pas administrateur : pas de déploiement'
        left = french_left(p); assert not left, f'help centre : {left}'
        no_overflow(p, 'help 1366')
        shot(p, 'aide_en_1366_accueil', full_page=True)
        p.fill('#aide-q', 'table screen'); settle(p, 700)
        p.wait_for_selector('.aide-hits .aide-hit')
        assert 'table screen' in p.inner_text('.aide-hits li:first-child').lower()
        assert p.locator('[data-key="rt-mj-ecran"]').count() == 1, 'le tutoriel trouvé aussi'
        left = french_left(p); assert not left, f'search : {left}'
        shot(p, 'aide_en_1366_recherche')
        p.fill('#aide-q', ''); settle(p, 400)
        for h in ('aide/mj', 'aide/mj/tv', 'aide/mj/versions', 'aide/joueur/sac', 'aide/nouveautes', 'aide/connecteur/settings%2Fclaude', 'aide/deploiement'):
            go(p, f'#/c/{cid}/{h}'); settle(p, 800)
            assert p.locator('.view-aide h1').count() == 1, h
            left = french_left(p); assert not left, f'{h} : {left}'
            no_overflow(p, h)
        go(p, f'#/c/{cid}/aide/mj/tv'); settle(p, 700)
        assert 'table screen' in p.inner_text('.view-aide h1').lower()
        assert p.locator('.aide-chapter .aide-chips a[href$="/ecran-mj"]').count() == 1, 'Open: GM screen'
        shot(p, 'aide_en_1366_chapitre')
        go(p, f'#/c/{cid}/aide/nouveautes'); settle(p, 700)
        # la version en cours et son journal (contenu propre à chaque version : on ne cherche pas un titre précis)
        ver = p.evaluate('window.__GDG.app.features.version')
        assert ver in p.inner_text('.view-aide'), ver
        assert len(p.inner_text('.aide-news')) > 200, p.inner_text('.aide-news')[:200]
        assert not p.evaluate('Array.from(window.__GDG.i18n.missing)')
        clean(p); assert_clean(p, 'aide noah')
    finally:
        ctx.close()


@test('aide : sarah (joueuse non administratrice, EN) — ni guide du MJ ni déploiement, y compris par l’adresse', real=True)
def t_sarah(b):
    ctx, p, cid = open_as(b, 'sarah', lang='en')
    try:
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('.aide-guides .aide-guide'); settle(p, 400)
        assert [x.strip() for x in p.locator('.aide-guide .t').all_inner_texts()] == ['Player guide', 'Claude connector']
        assert p.locator('.aide-tutos [data-a="tuto-start"]').count() == 6
        left = french_left(p); assert not left, f'help : {left}'
        no_overflow(p, 'help 390 en')
        shot(p, 'aide_en_390_accueil')
        for g in ('deploiement', 'mj'):
            go(p, f'#/c/{cid}/aide/{g}'); settle(p, 600)
            assert 'not available to your account' in p.inner_text('.view-aide'), g
            assert api(p, 'GET', f'/api/docs/{g}')['status'] == 403
        go(p, f'#/c/{cid}/aide'); p.wait_for_selector('#aide-q')
        p.fill('#aide-q', 'restore backup'); settle(p, 700)
        hits = p.locator('.aide-hits .aide-hit-g').all_inner_texts()
        assert not any('Deployment' in h or 'GM guide' in h for h in hits), hits
        clean(p)
        p.errors[:] = [e for e in p.errors if 'status of 403' not in e]  # les deux refus demandés ci-dessus
        assert_clean(p, 'aide sarah')
    finally:
        ctx.close()


@test('aide : nouveautés proposées une fois après une mise à jour, puis gardées dans l’aide', real=True)
def t_news(b):
    ctx, p, cid = open_as(b, 'sarah', lang='en')
    try:
        version = p.evaluate('window.__GDG.app.features.version')
        before = p.evaluate('window.__GDG.prefs.userPrefs().seenVersion || null')
        # compte qui a déjà vu la visite de la 2.0 et la version précédente
        p.evaluate("window.__GDG.prefs.setUserPrefs({ tour20: true, seenVersion: '2.0.1' })"); settle(p, 900)
        p.goto(p.url.split('?')[0] + '?e2e=1&news=1' + '#' + p.url.split('#', 1)[1]); p.wait_for_selector('body.ready')
        p.wait_for_selector('dialog.sheet[open].aide-news-sheet', timeout=8000); settle(p, 300)
        sh = p.inner_text('dialog.sheet[open]')
        short = '.'.join(version.split('.')[:2])  # 2.7 (A7) : « What’s new in 2.6 », puis la version complète dans le texte
        assert f'version {version}' in sh and f'new in {short}' in sh, sh[:300]
        assert p.locator('dialog.sheet[open] li').count() >= 1, 'les points forts de la version'
        left = french_left(p, 'dialog.sheet[open]'); assert not left, f'news : {left}'
        shot(p, 'aide_en_390_nouveautes')
        p.click('dialog.sheet[open] [data-close]:not(.iconbtn)'); settle(p, 700)
        assert p.evaluate('window.__GDG.prefs.userPrefs().seenVersion') == version
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 2200)
        assert p.locator('dialog.sheet[open].aide-news-sheet').count() == 0, 'une seule fois'
        go(p, f'#/c/{cid}/aide/nouveautes'); settle(p, 700)
        assert version in p.inner_text('.view-aide') and len(p.inner_text('.aide-news')) > 200
        # un compte neuf ne reçoit pas les nouveautés d'une version qu'il n'a jamais connue : la visite marque la version
        p.evaluate("window.__GDG.prefs.setUserPrefs({ tour20: false, seenVersion: null })"); settle(p, 900)
        p.reload(); p.wait_for_selector('body.ready')
        p.wait_for_selector('dialog.sheet[open].tour-sheet', timeout=8000)
        p.click('dialog.sheet[open] [data-tour="skip"]'); settle(p, 700)
        assert p.evaluate('window.__GDG.prefs.userPrefs().seenVersion') == version
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 2200)
        assert p.locator('dialog.sheet[open]').count() == 0
        clean(p); assert_clean(p, 'nouveautés')
    finally:
        try:
            p.evaluate('(v) => window.__GDG.prefs.setUserPrefs({ tour20: true, seenVersion: v })', before); settle(p, 600)
        except Exception:  # noqa: BLE001
            pass
        ctx.close()
