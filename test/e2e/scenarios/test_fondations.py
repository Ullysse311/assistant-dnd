# -*- coding: utf-8 -*-
"""Chantier A « Fondations » (2.0) : navigation en cinq espaces, adresses d'espace et anciennes adresses, bandeau du
personnage (HUD), fiche « l'essentiel d'abord », menu de l'en-tête, visite des nouveautés, ambiance de nuit,
réglage des animations, focus sans cadre au doigt. Téléphone (390 × 844) et PC (1366 × 900), FR et EN."""
import json
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, set_prefs, fiche_menu, contact_sheet

SHOTS = []


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def view(p, name):
    go(p, f'#/c/{cid(p)}/{name}')
    settle(p, 600)


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


def snap(p, name, full=False):
    SHOTS.append(shot(p, name, full_page=full))


def bar(p):
    return p.evaluate("Array.from(document.querySelectorAll('#tabs .tab')).map((a) => a.dataset.space + (a.getAttribute('aria-current') ? '*' : ''))")


def stabs(p):
    return p.evaluate("Array.from(document.querySelectorAll('#subnav .stab')).map((a) => a.textContent.trim() + (a.getAttribute('aria-current') ? '*' : ''))")


@test('fondations : cinq espaces (téléphone), onglets d’espace, regroupements, adresses d’espace, anciennes adresses, mémoire', real=True)
def t_spaces_phone(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_selector('.view-dashboard', timeout=10000); settle(p, 600)
    c = cid(p)
    before = api(p, 'GET', '/api/me')['body']['user'].get('prefs') or {}
    try:
        assert bar(p) == ['soir*', 'perso', 'compagnie', 'marches', 'plus'], bar(p)
        assert p.inner_text('#tabs').split('\n')[:5] == ['Ce soir', 'Personnage', 'Compagnie', 'Marches', 'Plus'], p.inner_text('#tabs')
        assert stabs(p)[0] == 'Accueil*', stabs(p)
        snap(p, 'fd_soir_390')
        # anciennes adresses : chaque écran garde la sienne ; l'espace et l'onglet s'allument
        view(p, 'rumeurs')
        assert p.locator('.view-rumeurs').count() == 1
        assert bar(p)[2] == 'compagnie*' and 'Rumeurs*' in stabs(p), (bar(p), stabs(p))
        assert p.locator('.wk-subnav:visible').count() == 0, 'l’ancienne sous-navigation de la base commune est remplacée'
        # Salle des trophées : un onglet, trois écrans en second rang
        view(p, 'succes')
        assert 'Salle des trophées*' in stabs(p), stabs(p)
        seg = p.evaluate("Array.from(document.querySelectorAll('#subnav .sseg')).map((a) => a.textContent.trim() + (a.getAttribute('aria-current') ? '*' : ''))")
        assert len(seg) == 3 and seg[1].endswith('*'), seg
        snap(p, 'fd_trophees_390')
        no_overflow(p, 'trophées')
        # Expéditions à venir : Expéditions + Disponibilités
        view(p, 'dispos')
        assert bar(p)[3] == 'marches*' and 'Expéditions à venir*' in stabs(p), (bar(p), stabs(p))
        assert p.locator('#subnav .sseg').count() == 2
        # adresse d'un espace : le dernier écran ouvert dans cet espace ; 3.0 (UX2) : Compagnie et MJ ont un hub à leur
        # adresse, qui propose de reprendre le dernier écran ouvert
        go(p, f'#/c/{c}/compagnie'); settle(p, 800)
        assert p.evaluate('location.hash').endswith('/compagnie') and p.locator('.view-compagnie .hub-grid').count() == 1, p.evaluate('location.hash')
        assert p.get_attribute('.hub-resume', 'href').endswith('/succes'), p.get_attribute('.hub-resume', 'href')
        go(p, f'#/c/{c}/marches'); settle(p, 800)
        assert p.evaluate('location.hash').endswith('/dispos'), p.evaluate('location.hash')
        # la barre rouvre le dernier écran d'un autre espace ; l'espace courant ramène à son premier écran (3.0 : à son
        # hub pour Compagnie, dont la première carte mène au premier écran)
        p.click('#tabs .tab[data-space="compagnie"]'); settle(p, 700)
        assert p.evaluate('location.hash').endswith('/succes')
        p.click('#tabs .tab[data-space="compagnie"]'); settle(p, 700)
        assert p.evaluate('location.hash').endswith('/compagnie'), p.evaluate('location.hash')
        p.click('.hub-grid > li:first-child .hub-link'); settle(p, 700)
        assert p.evaluate('location.hash').endswith('/wiki'), p.evaluate('location.hash')
        # la fiche d'une entrée du wiki (#/c/…/e/…) reste dans Compagnie
        # réglage « onglets visibles » : un écran retiré de son espace ; l'ancien réglage 1.x est relu
        set_prefs(p, hiddenTabs=['rumeurs'])
        view(p, 'wiki')
        assert not any(t.startswith('Rumeurs') for t in stabs(p)), stabs(p)
        # 3.0 (UX2) : Rumeurs n'est plus épinglée par défaut ; le hub (la liste complète) ne la montre pas non plus
        go(p, f'#/c/{c}/compagnie'); p.wait_for_selector('.view-compagnie .hub-grid'); settle(p, 400)
        assert p.locator('.hub-i[data-tab="rumeurs"]').count() == 0 and p.locator('.hub-i[data-tab="citations"]').count() == 1
        view(p, 'wiki')
        set_prefs(p, hiddenTabs=None, tabs=['dashboard', 'fiche', 'wiki', 'settings'])
        assert not any(t.startswith('Quêtes') for t in stabs(p)), stabs(p)
        # un écran arrivé après la 1.x (Intermèdes, 2.4) reste visible avec l'ancien réglage : Marches demeure
        assert 'marches' in bar(p)
        set_prefs(p, tabs=None, hiddenTabs=['carte', 'expeditions', 'dispos', 'intermedes'])
        assert 'marches' not in bar(p), 'un espace sans écran visible disparaît'
        set_prefs(p, tabs=None, hiddenTabs=[])
        assert 'marches' in bar(p)
        # menu de l'en-tête : plan complet de la campagne, ambiance de nuit, nouveautés
        p.click('#top [data-a="menu-open"]'); p.wait_for_selector('dialog.sheet[open] .menu-sheet'); settle(p, 300)
        assert p.locator('dialog.sheet[open] .nav-more-s').count() == 5
        assert p.locator('dialog.sheet[open] a.nav-more-i[href$="/armoiries"]').count() == 1
        snap(p, 'fd_menu_390')
        no_overflow(p, 'menu')
        p.click('dialog.sheet[open] a.nav-more-i[href$="/carte"]'); settle(p, 800)
        assert p.locator('dialog.sheet[open]').count() == 0 and p.evaluate('location.hash').endswith('/carte')
        clean(p); assert_clean(p, 'espaces 390')
    finally:
        api(p, 'PATCH', '/api/me', {'prefs': {**before, 'hiddenTabs': before.get('hiddenTabs'), 'tabs': before.get('tabs')}})
    ctx.close()
    # MJ : « MJ » dans la barre, « Plus » passe dans le menu ; en anglais
    ctx, p = new_page(b, w=390, h=844, real=True, lang='en')
    login(p, 'noah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 900)
    assert bar(p)[:5] == ['soir', 'perso', 'compagnie', 'marches', 'mj*'] or bar(p)[4].startswith('mj'), bar(p)
    assert 'GM' in p.inner_text('#tabs') and 'Tonight' in p.inner_text('#tabs'), p.inner_text('#tabs')
    p.click('#top [data-a="menu-open"]'); p.wait_for_selector('dialog.sheet[open] .menu-sheet')
    assert p.locator('dialog.sheet[open] a.nav-more-i[href$="/settings"]').count() == 1, 'Réglages atteignables par le MJ au téléphone'
    txt = p.inner_text('dialog.sheet[open]')
    assert 'Night mode' in txt and 'More' in txt, txt
    p.keyboard.press('Escape'); settle(p, 300)
    snap(p, 'fd_mj_en_390')
    clean(p); assert_clean(p, 'noah 390')
    ctx.close()


@test('fondations : barre latérale du PC (256 px, repliable en rail de 72 px), onglets d’espace, en-tête', real=True)
def t_spaces_pc(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'noah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 900)
    before = api(p, 'GET', '/api/me')['body']['user'].get('prefs') or {}
    try:
        rail = p.evaluate("Array.from(document.querySelectorAll('#rail .rail-nav .rail-i')).map((a) => a.dataset.space)")
        assert rail == ['soir', 'perso', 'compagnie', 'marches', 'mj', 'plus'], rail
        # 4.0 premium : barre latérale ouverte (256 px) dès 1000 px, repliable en rail compact de 72 px
        w = p.evaluate("document.getElementById('rail').getBoundingClientRect().width")
        assert 250 <= w <= 257, w
        view(p, 'preparation')
        assert 'Prep*' in stabs(p), stabs(p)
        assert p.locator('#top #subnav .stab.on').inner_text().strip() == 'Prep', 'onglet courant dans l’en-tête'
        snap(p, 'fd_rail_wide_1366')
        p.click('#rail [data-a="rail-toggle"]'); settle(p, 500)
        w = p.evaluate("document.getElementById('rail').getBoundingClientRect().width")
        assert 70 <= w <= 73, w
        # libellés courts sur une ligne dans le rail compact
        tall = p.evaluate("Array.from(document.querySelectorAll('#rail .rail-nav .rail-i > span')).filter((s) => s.getBoundingClientRect().height > 22).map((s) => s.textContent)")
        assert not tall, f'libellés sur deux lignes : {tall}'
        assert 'Prep*' in stabs(p), stabs(p)
        snap(p, 'fd_rail_1366')
        p.click('#rail [data-a="rail-toggle"]'); settle(p, 500)
        no_overflow(p, 'rail')
        clean(p); assert_clean(p, 'rail PC')
    finally:
        api(p, 'PATCH', '/api/me', {'prefs': {**before, 'navReplie': before.get('navReplie')}})
    ctx.close()


@test('fondations : bandeau du personnage (PV, CA, états visibles sans défiler ; pavé ; annuler ; inspiration ; nuit)', real=True)
def t_hud(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 600)
    c = cid(p)
    tobin = next(x for x in api(p, 'GET', f'/api/campaigns/{c}/characters?owner=me')['body']['items'] if x['name'].startswith('Tobin'))
    hp0 = tobin['sheet']['hp']['current']
    view(p, 'fiche')
    p.wait_for_selector('#top .hud')
    hud = p.locator('#top .hud').bounding_box()
    assert hud['y'] + hud['height'] < 300, hud
    assert int(p.inner_text('#top .hud-hpn b')) == hp0
    ac = p.text_content('#top .hud-ac .sr')  # 4.0 : le détail suit le texte visible (nom accessible, axe)
    assert 'Classe d’armure' in ac, ac
    # 2.0 : la CA du bandeau ouvre le détail du calcul
    acv = p.inner_text('#top .hud-ac b').strip()
    p.click('#top .hud-ac'); p.wait_for_selector('dialog.sheet[open]')
    det = p.inner_text('dialog.sheet[open]')
    assert acv in det and ('Dex' in det or 'armure' in det.lower()), det[:300]
    p.keyboard.press('Escape'); settle(p, 500)
    snap(p, 'fd_hud_fiche_390')
    # dégâts au pavé du bandeau, puis « Annuler » dans le message
    p.click('#top .hud-hp'); p.wait_for_selector('dialog.sheet[open] [data-hp-amount]')
    p.click('dialog.sheet[open] [data-hpk="3"]'); p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
    assert int(p.inner_text('#top .hud-hpn b')) == hp0 - 3, p.inner_text('#top .hud')
    p.wait_for_selector('.toast .toast-a', timeout=4000)
    snap(p, 'fd_hud_toast_undo_390')
    p.click('.toast:last-child .toast-a'); settle(p, 1200)
    assert int(p.inner_text('#top .hud-hpn b')) == hp0, 'annulé depuis le message'
    # état (icône + mot) par la barre de commande, retiré par le bandeau
    p.fill('#esp-cmd-fiche', 'empoisonné'); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 1000)
    chip = p.locator('#top .hud-cond')
    assert chip.count() == 1 and 'Poisoned' in chip.inner_text() and chip.locator('svg').count() == 1, p.inner_text('#top .hud')
    snap(p, 'fd_hud_state_390')
    p.click('#top [data-a="undo"]'); settle(p, 1000)
    assert p.locator('#top .hud-cond').count() == 0
    # inspiration héroïque
    insp = p.get_attribute('#top .hud-insp', 'aria-pressed')
    p.click('#top .hud-insp'); settle(p, 900)
    assert p.get_attribute('#top .hud-insp', 'aria-pressed') != insp
    p.click('#top [data-a="undo"]'); settle(p, 900)
    assert p.get_attribute('#top .hud-insp', 'aria-pressed') == insp
    # ambiance de nuit d'un geste
    p.click('#top .hud-night'); settle(p, 400)
    assert p.evaluate('document.documentElement.dataset.ambient') == 'night'
    snap(p, 'fd_hud_nuit_390')
    p.click('#top .hud-night'); settle(p, 400)
    assert p.evaluate('document.documentElement.dataset.ambient') is None
    # présent dans Ce soir (combat compris), absent de Compagnie
    for v, has in (('combat', 1), ('dashboard', 1), ('wiki', 0), ('sac', 1)):
        view(p, v)
        assert p.locator('#top .hud').count() == has, v
    no_overflow(p, 'bandeau')
    clean(p); assert_clean(p, 'bandeau')
    ctx.close()
    # invité : pas de bandeau
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'visiteur')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 600)
    assert p.locator('#top .hud').count() == 0
    ctx.close()


@test('fondations : fiche « l’essentiel d’abord » (menu ⋯, compétences maîtrisées d’abord, libellé de classe, B-04)', real=True)
def t_fiche(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 600)
    c = cid(p)
    view(p, 'fiche')
    head = p.inner_text('.esp-fiche-h')
    assert 'Rogue (Roublard) 4 · Thief (Voleur)' in head and '))' not in head, head
    # les contrôles secondaires ne sont plus dans l'en-tête : menu « ⋯ »
    for a in ('f-paper', 'f-history', 'f-settings'):
        assert p.locator(f'#view [data-a="{a}"]').count() == 0, a
    p.click('[data-a="f-menu"]'); p.wait_for_selector('dialog.sheet[open].fd-fiche-menu')
    for a in ('f-paper', 'f-history', 'f-settings', 'esp-new-char'):
        assert p.locator(f'dialog.sheet[open] [data-a="{a}"]').count() == 1, a
    assert p.locator('dialog.sheet[open] input[name="fmode"]').count() == 2
    snap(p, 'fd_fiche_menu_390')
    p.keyboard.press('Escape'); settle(p, 300)
    fiche_menu(p, 'f-history'); p.wait_for_selector('dialog.sheet[open]'); settle(p, 600)
    assert 'Tobin' in p.inner_text('dialog.sheet[open] .sheet-h'), 'historique ouvert depuis le menu'
    p.keyboard.press('Escape'); settle(p, 300)
    # compétences maîtrisées d'abord, les autres repliées
    first = p.evaluate("Array.from(document.querySelectorAll('[data-key=\"sk-mine\"] .esp-skill')).map((b) => b.classList.contains('prof'))")
    assert first and all(first), first
    assert p.locator('details.fd-skill-more:not([open])').count() == 1
    snap(p, 'fd_fiche_390', full=True)
    no_overflow(p, 'fiche')
    # B-04 : un guerrier de niveau 4 a « Attaques par action Attaque 1 », pas « Extra Attack 1 »
    r = api(p, 'POST', f'/api/campaigns/{c}/characters', {'name': 'Brann QA', 'options': {'class': 'fighter', 'species': 'dwarf', 'level': 4}})
    fid = r['body']['id']
    try:
        go(p, f'#/c/{c}/fiche/{fid}'); settle(p, 900)
        txt = p.inner_text('.esp-card[data-key="res"]')
        assert 'Extra Attack' not in txt and 'Attaques par action Attaque' in txt, txt
    finally:
        # quitter sa fiche avant de le supprimer (« Personnage » rouvrirait le dernier affiché) : sinon l'écran relit la
        # chronique d'un personnage disparu (404 dans la console)
        go(p, f'#/c/{c}/wiki'); settle(p, 600)
        api(p, 'DELETE', f'/api/campaigns/{c}/characters/{fid}')
        settle(p, 600)
    clean(p); assert_clean(p, 'fiche')
    ctx.close()


@test('fondations : visite des nouveautés (3 écrans, une fois par compte, rejouable), FR et EN')
def t_tour(b):
    for lang, done in (('fr', 'C’est parti'), ('en', 'Let’s go')):
        ctx, p = new_page(b, query='?mock=1&tour=1', lang=lang)
        login(p, 'julien' if lang == 'fr' else 'sarah')
        if p.evaluate("location.hash.startsWith('#/campaigns')"):
            p.click('a.ccard >> nth=0'); settle(p, 500)
        p.wait_for_selector('dialog.sheet[open].tour-sheet', timeout=5000)
        for i in (1, 2, 3):
            assert p.get_attribute('dialog.sheet[open] .tour', 'data-step') == str(i)
            snap(p, f'fd_tour_{i}_{lang}_390')
            no_overflow(p, f'visite {i}')
            p.click('dialog.sheet[open] [data-tour="next"], dialog.sheet[open] [data-tour="done"]'); settle(p, 300)
        assert p.locator('dialog.sheet[open].tour-sheet').count() == 0
        assert p.evaluate('window.__GDG.prefs.userPrefs().tour20') is True
        # une seule fois : un rechargement ne la rouvre pas ; le menu la rejoue
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 1500)
        assert p.locator('dialog.sheet[open].tour-sheet').count() == 0
        p.click('#top [data-a="menu-open"]'); p.wait_for_selector('dialog.sheet[open] .menu-sheet')
        p.click('dialog.sheet[open] [data-a="tour-open"]'); p.wait_for_selector('dialog.sheet[open].tour-sheet'); settle(p, 300)
        p.keyboard.press('ArrowRight'); settle(p, 200)
        assert p.get_attribute('dialog.sheet[open] .tour', 'data-step') == '2', 'flèches du clavier'
        p.keyboard.press('ArrowRight'); settle(p, 200)
        assert done in p.inner_text('dialog.sheet[open] .sheet-f'), (lang, p.get_attribute('dialog.sheet[open] .tour', 'data-step'), p.inner_text('dialog.sheet[open] .sheet-f'))
        assert not p.evaluate('Array.from(window.__GDG.i18n.missing)')
        assert_clean(p, f'visite {lang}')
        ctx.close()


@test('fondations : réglage Animations, ambiance de nuit dans les réglages, focus sans cadre au doigt mais visible au clavier')
def t_motion_focus(b):
    ctx, p = new_page(b, reduced=False)
    login(p)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> nth=0'); settle(p, 500)
    c = cid(p)
    assert p.evaluate('document.documentElement.dataset.motion') == 'normal'
    go(p, f'#/c/{c}/settings'); settle(p, 600)
    p.click('label:has(input[name="motion"][value="none"])'); settle(p, 300)
    assert p.evaluate('document.documentElement.dataset.motion') == 'none'
    assert p.evaluate("getComputedStyle(document.querySelector('.btn')).transitionDuration") in ('0s', '0s, 0s, 0s, 0s')
    p.click('label:has(input[name="motion"][value="reduced"])'); settle(p, 300)
    assert p.evaluate('document.documentElement.dataset.motion') == 'reduced'
    p.check('input[data-a="ambient-toggle"]'); settle(p, 300)
    assert p.evaluate('document.documentElement.dataset.ambient') == 'night'
    snap(p, 'fd_settings_nuit_390')
    p.uncheck('input[data-a="ambient-toggle"]'); settle(p, 300)
    # navigation au doigt : le titre reçoit le focus, sans cadre
    p.click('#tabs .tab[data-space="compagnie"]'); settle(p, 700)
    assert p.evaluate("document.activeElement.tagName") == 'H1'
    assert p.evaluate("getComputedStyle(document.activeElement).outlineStyle") == 'none'
    # au clavier : le même focus est visible
    p.focus('#tabs .tab[data-space="marches"]'); p.keyboard.press('Enter'); settle(p, 700)
    assert p.evaluate("document.activeElement.tagName") == 'H1'
    assert p.evaluate("getComputedStyle(document.activeElement).outlineStyle") != 'none'
    assert_clean(p, 'animations et focus')
    ctx.close()


@test('fondations : captures 390 et 1366, FR et EN, trois thèmes (planche)', real=True)
def t_shots(b):
    for user, lang in (('julien', 'fr'), ('sarah', 'en')):
        for w, h in ((390, 844), (1366, 900)):
            ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
            login(p, user)
            p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(p, 700)
            for th in ('registre', 'registre-nuit', 'tobin' if user == 'julien' else 'sombre'):
                set_prefs(p, theme=th)
                for v in ('fiche', 'wiki'):
                    view(p, v)
                    no_overflow(p, f'{user} {th} {v} {w}')
                    snap(p, f'fd_{user}_{th}_{v}_{w}')
            set_prefs(p, theme='auto')
            clean(p); assert_clean(p, f'{user} {w}')
            ctx.close()
    mine = [f for f in SHOTS if '/fd_julien_' in f or '/fd_sarah_' in f]
    contact_sheet([f for f in mine if f.endswith('_390.png')], 'planche_fondations_390', cols=6, width=240)
    contact_sheet([f for f in mine if f.endswith('_1366.png')], 'planche_fondations_1366', cols=4, width=420)
