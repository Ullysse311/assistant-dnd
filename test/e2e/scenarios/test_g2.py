# -*- coding: utf-8 -*-
"""Chantier G2 « Personnage : sorts, création, montée de niveau, XP » contre le VRAI serveur (run.py --real) :
création guidée des 8 classes lanceuses et d'un non-lanceur, Mes sorts (préparer, lancer au niveau choisi, rituel,
concentration dans le bandeau, emplacements), montée de niveau avec ses choix (PV fixes justes pour un nain : B-08 ;
saisie invalide signalée : B-09 ; amélioration de caractéristique ; récapitulatif ; question au MJ), XP (journal, barre,
montée disponible, mode jalons), en français (julien, 390 px) et en anglais (sarah, 1366 px), plusieurs thèmes."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, fiche_menu

FRENCH_WORDS = ['Personnage', 'Rechercher', 'Annuler', 'Ajouter', 'Lancer', 'Niveau', 'Sorts', 'Sort mineur', 'Préparés', 'Préparer', 'Grimoire',
                'Concentration sur', 'Emplacement', 'Espèce', 'Historique', 'Caractéristiques', 'Équipement', 'Finitions', 'Suivant', 'Retour',
                'Conseillé', 'Compétences', 'Monter de niveau', 'Récapitulatif', 'Choix', 'Points de vie', 'Expérience', 'Journal', 'Progression de la classe',
                'Aucun', 'Classe', 'Sous-classe', 'Don', 'Plus tard', 'Demander au MJ', 'Tableau standard', 'Achat de points', 'Tirage']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def french_left(p):
    txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ')")
    return [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def view(p, name, extra=''):
    go(p, f'#/c/{cid(p)}/{name}{extra}')
    p.wait_for_selector(f'.view-{name}', timeout=8000)
    settle(p, 500)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def chars(p):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items']


def char(p, name):
    return next(c for c in chars(p) if c['name'] == name)


def toast_text(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast-t')).map((e) => e.textContent).join(' | ')")


def close_toasts(p):
    p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")


def cleanup(p, keep):
    """Supprime les personnages créés par le test (les autres équipes testent ensuite sur le même serveur)."""
    for c in chars(p):
        if c['id'] not in keep:
            api(p, 'DELETE', f'/api/campaigns/{cid(p)}/characters/{c["id"]}')


S = 'dialog.sheet[open]'


def click(p, sel, ms=180):
    p.click(f'{S} {sel}')
    settle(p, ms)


def pick_n(p, name, n):
    """Coche n puces libres (compétences, sorts, langues…) de la feuille ouverte."""
    for _ in range(n):
        loc = p.locator(f'{S} label.g2-pick:has(input[name="{name}"]:not(:checked):not(:disabled))')
        if not loc.count():
            break
        loc.first.click()
        settle(p, 150)


def first_radio(p, name):
    """Choisit la première option d'un groupe de boutons radio s'il n'y en a pas de cochée."""
    if p.locator(f'{S} input[name="{name}"]:checked').count():
        return
    loc = p.locator(f'{S} label:has(input[name="{name}"])')
    if loc.count():
        loc.first.click()
        settle(p, 150)


def first_select(p, sel):
    loc = p.locator(f'{S} {sel}')
    if loc.count() and not loc.first.input_value():
        vals = loc.first.evaluate("(s) => Array.from(s.options).filter((o) => o.value && !o.disabled).map((o) => o.value)")
        if vals:
            loc.first.select_option(vals[0])
            settle(p, 150)


def step_name(p):
    return p.inner_text(f'{S} .g2-steph')


def next_step(p):
    click(p, '[data-sa="next"]', 300)
    err = p.locator(f'{S} [data-key="step-err"]')
    assert not err.count(), f'étape « {step_name(p)} » : {err.inner_text()}'


def open_guided(p, name):
    """« Nouveau personnage » (menu de la fiche) → assistant court → « Création guidée » (par défaut)."""
    if p.locator('[data-a="f-menu"]').count():
        fiche_menu(p, 'esp-new-char')
    else:
        p.click('[data-a="esp-new-char"] >> nth=0')
    p.wait_for_selector(S)
    p.fill(f'{S} #f-name', name)
    assert p.locator(f'{S} input[name="mode"][value="guided"]:checked').count() == 1, 'création guidée proposée par défaut'
    click(p, '[data-sa="next"]', 600)
    p.wait_for_selector('dialog.sheet[open].g2-create', timeout=8000)
    settle(p, 300)


def guided_create(p, name, species, bg, cls, shots=None):
    """Parcourt la création guidée en prenant des choix valables (conseillés quand le SRD en donne)."""
    open_guided(p, name)
    # 1. espèce et ses choix
    click(p, f'label:has(input[name="species"][value="{species}"])', 300)
    for n in ['size', 'o-ancestry', 'o-giant', 'o-legacy', 'o-lineage', 'o-sa', 'o-ks']:
        first_radio(p, n)
    first_select(p, '#g2-skillful')
    if p.locator(f'{S} input[name="o-vf"]').count():
        click(p, 'label:has(input[name="o-vf"][value="skilled"])')
        pick_n(p, 'vskills', 3)
    if shots:
        shot(p, f'{shots}_species')
    next_step(p)
    # 2. historique
    click(p, f'label:has(input[name="bg"][value="{bg}"])', 300)
    first_radio(p, 'gs')
    next_step(p)
    # 3. classe : compétences, outils, ordre, style de combat
    click(p, f'label:has(input[name="cls"][value="{cls}"])', 300)
    n = int(re.search(r'(\d+)', p.inner_text(f'{S} [data-key="cl-sk"] legend')).group(1))
    pick_n(p, 'skills', n)
    if p.locator(f'{S} [data-key="cl-tools"]').count():
        need = int(re.search(r'\((\d+)\)', p.inner_text(f'{S} [data-key="cl-tools"] legend')).group(1))
        pick_n(p, 'tools', need)
    first_radio(p, 'ord')
    if p.locator(f'{S} input[name="fs"]').count():
        click(p, 'label:has(input[name="fs"][value="defense"])')
    # R2 (N3) : choix du niveau 1 des aptitudes de classe (Expertise, bottes d'arme, invocation)
    if p.locator(f'{S} [data-key="cl-exp"]').count():
        pick_n(p, 'expertise', 2)
    if p.locator(f'{S} [data-key="cl-wm"]').count():
        pick_n(p, 'masteries', int(re.search(r'(\d+)', p.inner_text(f'{S} [data-key="cl-wm"] legend')).group(1)))
    if p.locator(f'{S} #g2-inv').count():
        p.fill(f'{S} #g2-inv', 'Pact of the Tome'); settle(p, 150)
    if shots:
        shot(p, f'{shots}_class')
    next_step(p)
    # 4. caractéristiques : tableau standard (répartition du SRD), +2/+1 de l'historique
    vals = p.locator(f'{S} select[data-sc="b2"]').first.evaluate("(s) => Array.from(s.options).filter((o) => o.value).map((o) => o.value)")
    p.locator(f'{S} select[data-sc="b2"]').select_option(vals[0]); settle(p, 150)
    p.locator(f'{S} select[data-sc="b1"]').select_option(vals[1]); settle(p, 150)
    if shots:
        shot(p, f'{shots}_abilities')
    next_step(p)
    # 5. équipement : option A et ses précisions
    first_select(p, '#g2-inst')
    first_radio(p, 'holy')
    first_select(p, '#g2-mt')
    if shots:
        shot(p, f'{shots}_equipment')
    next_step(p)
    # 6. sorts (lanceurs, Initié à la magie)
    if 'Sorts' in step_name(p) or 'Spells' in step_name(p):
        if p.locator(f'{S} [data-sa="recspells"]').count():
            click(p, '[data-sa="recspells"]', 250)
            for n in ('cantrips', 'spellbook', 'spells'):  # conseillés d'abord, puis de quoi compléter (Mage : un sort mineur de plus)
                pick_n(p, n, 9)
        for key in ['mi', 'vmi']:
            if p.locator(f'{S} [data-key="{key}"]').count():
                first_radio(p, f'{key}-ab')
                pick_n(p, f'{key}Cantrips', 2)
                pick_n(p, f'{key}Spell', 1)
        if shots:
            shot(p, f'{shots}_spells')
        next_step(p)
    # 7. finitions : langues, aperçu, création
    pick_n(p, 'languages', 2)
    pick_n(p, 'classLanguages', 1)
    assert p.locator(f'{S} [data-key="preview"]').count() == 1, p.inner_text(f'{S} .sheet-b')[:600]
    if shots:
        shot(p, f'{shots}_finish', full_page=False)
    click(p, '[data-sa="create"]', 300)
    p.wait_for_function(f"document.querySelector('.esp-fiche-h h1')?.textContent === {json.dumps(name)}", timeout=10000)
    settle(p, 700)
    return char(p, name)


def level_up(p, choose=None, method='fixed'):
    """Ouvre la montée de niveau depuis la fiche et la valide (choose(p, étape) remplit les choix)."""
    p.click('[data-a="f-lvl"]'); p.wait_for_selector(f'{S}.g2-sheet'); settle(p, 600)
    for _ in range(6):
        name = step_name(p)
        if choose:
            choose(p, name)
        # choix restants pris d'office : compétences, expertise, langues, sous-classe, sorts (sinon « plus tard »)
        for n in ('skills', 'expertise', 'languages', 'tools', 'masteries', 'cantrips', 'spells', 'spellbook', 'fspells', 'prepare'):
            pick_n(p, n, 9)
        first_radio(p, 'sub')
        if p.locator(f'{S} input[name="feat"]').count() and not p.locator(f'{S} input[name="feat"]:checked').count():
            click(p, 'label:has(input[name="feat"][value="later"])')
        if p.locator(f'{S} [data-sa="go"]').count():
            break
        next_step(p)
        # A1 (audit accessibilité) : le focus suit l'étape (titre « Étape n sur m »)
        assert p.evaluate("document.activeElement?.classList.contains('g2-steph')"), 'focus perdu après « Suivant »'
        assert 'sur' in step_name(p) or 'of' in step_name(p), step_name(p)
    assert p.locator(f'{S} [data-sa="go"]:not([disabled])').count() == 1, p.inner_text(f'{S} .sheet-b')[:800]
    recap = p.inner_text(f'{S} .sheet-b')
    click(p, '[data-sa="go"]', 1500)
    return recap


CASTERS = [  # (nom, espèce, historique, classe, sort de niveau 1 lancé)
    ('Aube', 'human', 'acolyte', 'cleric', 'bless'),
    ('Brume', 'elf', 'sage', 'wizard', 'magic-missile'),
    ('Chardon', 'dwarf', 'soldier', 'druid', 'cure-wounds'),
    ('Dorée', 'tiefling', 'criminal', 'bard', 'healing-word'),
    ('Écume', 'dragonborn', 'soldier', 'paladin', 'heroism'),
    ('Fougère', 'gnome', 'criminal', 'ranger', 'cure-wounds'),
    ('Givre', 'goliath', 'sage', 'sorcerer', 'burning-hands'),
    ('Houle', 'halfling', 'acolyte', 'warlock', 'hex'),
]


@test('g2 (fr) : création guidée des 8 classes lanceuses et d’un non-lanceur, Mes sorts, lancer, concentration, rituel', real=True)
def t_g2_creation(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    keep = {c['id'] for c in chars(p)}
    try:
        view(p, 'fiche')
        # non-lanceur : guerrier orc, armure et armes équipées comme objets v2 (pas d'attaque en double)
        f = guided_create(p, 'Iris', 'orc', 'soldier', 'fighter', shots='g2_create_fighter_390')
        inv = f['sheet']['inventory']
        assert any(i.get('armor') and i.get('equipped') for i in inv), 'armure équipée'
        assert all(not w.get('nameEn') or not any(i.get('weapon') and i.get('nameEn') == w['nameEn'] for i in inv) for w in f['sheet'].get('weapons', [])), 'pas d’attaque en double'
        assert 'Fighter' in p.inner_text('.esp-fiche-h') and p.locator('.esp-atk').count() >= 4, p.inner_text('[data-key="atks"]')
        assert 'defense' in f['sheet']['feats'] and f['sheet']['skills'], f['sheet']['feats']
        shot(p, 'g2_fiche_fighter_390', full_page=True)
        no_overflow(p, 'fiche guerrier 390')
        assert len(f['sheet'].get('masteries') or {}) == 3, f['sheet'].get('masteries')
        view(p, 'sorts')
        assert p.locator('[data-key="nocaster"]').count() == 1, 'non-lanceur : message clair'
        # R2 (N3) : roublard halfelin, Expertise (Discrétion +7 au niveau 1 si choisie), langue au choix, bottes d'arme
        view(p, 'fiche')
        r = guided_create(p, 'Pipo', 'halfling', 'criminal', 'rogue', shots='g2_create_rogue_390')
        rs = r['sheet']
        assert sum(1 for v in rs['skills'].values() if v == 2) == 2, rs['skills']
        assert "Thieves' Cant" in rs['languages'] and len(rs['languages']) == 5, rs['languages']
        assert len(rs.get('masteries') or {}) == 2, rs.get('masteries')
        no_overflow(p, 'fiche roublard 390')
        # les 8 lanceurs : création, Mes sorts, un sort mineur et un sort de niveau 1 lancés
        for name, sp, bg, cls, spell in CASTERS:
            view(p, 'fiche')
            c = guided_create(p, name, sp, bg, cls, shots='g2_create_wizard_390' if cls == 'wizard' else None)
            assert c['sheet'].get('spells'), f'{cls} : sorts de départ'
            p.click('[data-key="g2-mysp"]'); p.wait_for_selector('.view-sorts'); settle(p, 900)
            assert name in p.inner_text('.g2-sp-head'), p.inner_text('.g2-sp-head')
            assert p.locator('.g2-class').count() == 1, f'{cls} : carte d’incantation'
            card = p.inner_text('.g2-class')
            assert re.search(r'DD \d+', card) and 'Attaque +' in card, card
            # sort mineur (si la classe en a) : un geste, rien à dépenser
            cantrip = p.locator('[data-key="lvl-0"] [data-a="g2-cast"]')
            if cantrip.count():
                close_toasts(p); cantrip.first.click(); settle(p, 1100)
                assert 'Sort mineur' in toast_text(p), toast_text(p)
            # sort de niveau 1 : feuille « Lancer », emplacement de niveau 1
            row = p.locator(f'.g2-sp[data-key="sp-{cls}-{spell}"]')
            assert row.count() == 1, f'{cls} : {spell} prêt à lancer ({p.inner_text(".g2-sp-body")[:300]})'
            before = sum(s['used'] for s in char(p, name)['sheet'].get('slots', {}).values()) + (char(p, name)['sheet'].get('pactSlots') or {}).get('used', 0)
            row.locator('[data-a="g2-cast"]').click(); p.wait_for_selector(S); settle(p, 400)
            if cls == 'wizard':
                shot(p, 'g2_cast_sheet_390')
            click(p, '[data-sa="go"]', 1300)
            after = char(p, name)['sheet']
            used = sum(s['used'] for s in after.get('slots', {}).values()) + (after.get('pactSlots') or {}).get('used', 0)
            assert used == before + 1, (cls, before, used)
            if cls in ('cleric', 'warlock'):  # Bless, Hex : concentration dans le bandeau, en « EN (FR) »
                p.wait_for_selector('.hud-conc', timeout=5000)
                assert ('Bless (Bénédiction)' if cls == 'cleric' else 'Hex (Maléfice)') in p.inner_text('.hud-conc'), p.inner_text('.hud-conc')
                assert p.locator('[data-key="conc"]').count() == 1
            if cls == 'wizard':
                shot(p, 'g2_sorts_wizard_390', full_page=True)
                # rituel du grimoire sans préparation, déplier une fiche de sort
                p.click('label:has(input[name="g2tab"][value="all"])'); settle(p, 500)
                assert p.locator('.g2-sp').count() >= 6, 'grimoire'
                p.click('.g2-sp >> nth=0 >> .g2-sp-name'); settle(p, 400)
                assert p.locator('.g2-sp-card .g2-facts').count() == 1
                shot(p, 'g2_sorts_wizard_book_390', full_page=True)
                # ajouter un sort au grimoire depuis la liste de classe (recherche sans accents)
                p.click('label:has(input[name="g2tab"][value="add"])'); settle(p, 900)
                p.fill('#g2-q', 'simulacre de vie'); settle(p, 600)
                p.click('.g2-sp[data-key="sp-wizard-false-life"] [data-a="g2-add"]'); settle(p, 1100)
                assert any(s['id'] == 'false-life' and s.get('book') for s in char(p, name)['sheet']['spells'])
                assert p.locator('.g2-sp[data-key="sp-wizard-false-life"] .pill.ok').count() == 1, 'déjà sur la fiche'
                shot(p, 'g2_sorts_wizard_add_390', full_page=True)
                no_overflow(p, 'Mes sorts 390')
        clean(p)
        assert_clean(p, 'création guidée')
    finally:
        cleanup(p, keep)
    ctx.close()


@test('g2 (fr) : montée de niveau avec choix (B-08 nain, B-09 saisie invalide, amélioration, récapitulatif, question au MJ), XP et jalons', real=True)
def t_g2_levelup(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    keep = {c['id'] for c in chars(p)}
    camp = api(p, 'GET', f'/api/campaigns/{cid(p)}')['body']
    try:
        view(p, 'fiche')
        guided_create(p, 'Saule', 'dwarf', 'sage', 'wizard')
        # B-09 : un d6 qui donne 7 est refusé avec un message, et le message suit la saisie
        p.click('[data-a="f-lvl"]'); p.wait_for_selector(f'{S}.g2-sheet'); settle(p, 600)
        click(p, 'label:has(input[name="method"][value="roll"])', 300)
        p.fill(f'{S} #g2-roll', '7'); settle(p, 300)
        assert '1 à 6' in p.inner_text(f'{S} #g2-hp-err'), p.inner_text(f'{S} #g2-hp-err')
        click(p, '[data-sa="next"]', 300)
        assert 'Classe' in step_name(p), 'saisie invalide : on reste à l’étape'
        p.fill(f'{S} #g2-roll', '4'); settle(p, 300)
        assert p.inner_text(f'{S} #g2-hp-err').strip() == ''
        # B-08 : PV fixes d'un nain magicien (4 + Con + 1 de Ténacité naine) annoncés comme gagnés
        click(p, 'label:has(input[name="method"][value="fixed"])', 300)
        fixed = int(re.search(r'\+(\d+)', p.inner_text(f'{S} label:has(input[name="method"][value="fixed"])')).group(1))
        shot(p, 'g2_levelup_class_390')
        hp0 = char(p, 'Saule')['sheet']['hp']['max']
        p.keyboard.press('Escape'); settle(p, 300)

        def wizard_choices(pg, name):
            if 'Sorts' in name:
                pick_n(pg, 'spellbook', 2)
                pick_n(pg, 'prepare', 1)
        recap = level_up(p, wizard_choices)
        assert 'Avant → après' in recap and 'PV maximum' in recap, recap
        s = char(p, 'Saule')['sheet']
        assert s['hp']['max'] == hp0 + fixed, (hp0, fixed, s['hp']['max'])
        assert sum(1 for x in s['spells'] if x.get('book')) == 8, 'deux sorts écrits au grimoire'
        # niveau 3 puis 4 : sous-classe du SRD, puis amélioration de caractéristique (+2 Int)
        def choices3(pg, name):
            if 'Choix' in name:
                first_radio(pg, 'sub')
            if 'Sorts' in name:
                pick_n(pg, 'spellbook', 2)
                pick_n(pg, 'prepare', 1)
        level_up(p, choices3)
        int0 = char(p, 'Saule')['sheet']['abilities']['int']

        def choices4(pg, name):
            if 'Choix' in name:
                click(pg, 'label:has(input[name="feat"][value="asi"])', 300)
                pg.locator(f'{S} select[data-sc="asiA"]').select_option('int'); settle(pg, 200)
                shot(pg, 'g2_levelup_asi_390')
            if 'Sorts' in name:
                pick_n(pg, 'cantrips', 1)
                pick_n(pg, 'spellbook', 2)
                pick_n(pg, 'prepare', 1)
            if 'Récapitulatif' in name:
                shot(pg, 'g2_levelup_recap_390', full_page=False)
                # question au MJ en un geste (note « Au MJ »)
                click(pg, '[data-sa="askgm"]', 500)
                pg.fill('dialog.sheet[open] textarea', 'Puis-je échanger un sort contre un autre de mon livre ?')
                pg.click('dialog.sheet[open] [data-ok]'); settle(pg, 1200)
        level_up(p, choices4)
        s = char(p, 'Saule')['sheet']
        assert s['abilities']['int'] == int0 + 2 and s['level'] == 4, (int0, s['abilities'], s['level'])
        notes = api(p, 'GET', f'/api/campaigns/{cid(p)}/entries?type=note&owner=me&limit=20')['body']['items']
        assert any(n['visibility'] == 'gm' and 'Saule' in n['title'] for n in notes), [n['title'] for n in notes]
        # XP : carte de la fiche, journal, montée disponible quand le seuil est franchi
        p.wait_for_selector('[data-key="g2-xp"]')
        p.click('[data-a="g2-xp-log"]'); p.wait_for_selector(S); settle(p, 400)
        p.fill(f'{S} #g2-xpn', '6600'); p.fill(f'{S} #g2-xpr', 'Le gué des gobelins')
        click(p, 'form[data-sf="add"] button[type="submit"]', 1200)
        assert 'Le gué des gobelins' in p.inner_text(f'{S} .g2-xplog')
        shot(p, 'g2_xp_log_390')
        p.keyboard.press('Escape'); settle(p, 400)
        assert 'niveau 5 est disponible' in p.inner_text('[data-key="g2-xp"]'), p.inner_text('[data-key="g2-xp"]')
        assert p.locator('[data-key="g2-xp"] [data-a="g2-lvl-open"]').count() == 1
        shot(p, 'g2_xp_card_390')
        # progression de la classe sur 20 niveaux
        p.click('[data-key="g2-xp"] [data-a="g2-prog"]'); p.wait_for_selector(S); settle(p, 400)
        assert p.locator(f'{S} .g2-prow').count() == 20 and p.locator(f'{S} .g2-prow.cur').count() == 1
        shot(p, 'g2_progression_390')
        p.keyboard.press('Escape'); settle(p, 300)
        # jalons (réglage de campagne posé par le MJ, chantier H) : pas de barre ni de « disponible »
        api(p, 'PATCH', f'/api/campaigns/{cid(p)}', {'settings': {**(camp.get('settings') or {}), 'progression': 'milestones'}})
        p.reload(); p.wait_for_selector('[data-key="g2-xp"]', timeout=10000); settle(p, 800)
        txt = p.inner_text('[data-key="g2-xp"]')
        assert 'jalons' in txt and p.locator('[data-key="g2-xp"] .g2-xpbar').count() == 0, txt
        no_overflow(p, 'fiche XP 390')
        clean(p)
        assert_clean(p, 'montée de niveau')
    finally:
        api(p, 'PATCH', f'/api/campaigns/{cid(p)}', {'settings': {**(camp.get('settings') or {}), 'progression': (camp.get('settings') or {}).get('progression') or 'xp'}})
        for n in api(p, 'GET', f'/api/campaigns/{cid(p)}/entries?type=note&owner=me&limit=50')['body']['items']:
            if 'Saule' in n['title']:
                api(p, 'DELETE', f'/api/campaigns/{cid(p)}/entries/{n["id"]}')
        cleanup(p, keep)
    ctx.close()


@test('g2 (en) : sarah, Mes sorts, guided creation and level up in native English (no French word), 1366 px', real=True)
def t_g2_english(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    keep = {c['id'] for c in chars(p)}
    try:
        view(p, 'fiche')
        open_guided(p, 'Rowan')
        for step in range(2):
            left = french_left(p); assert not left, f'creation step {step}: {left}'
            if step == 0:
                click(p, 'label:has(input[name="species"][value="elf"])', 300)
                first_radio(p, 'o-lineage'); first_radio(p, 'o-sa'); first_radio(p, 'o-ks')
                left = french_left(p); assert not left, f'species choices: {left}'
                shot(p, 'g2_en_create_species_1366')
            if step == 1:
                click(p, 'label:has(input[name="bg"][value="acolyte"])', 300)
            next_step(p)
        click(p, 'label:has(input[name="cls"][value="cleric"])', 300)
        left = french_left(p); assert not left, f'class: {left}'
        shot(p, 'g2_en_create_class_1366')
        p.keyboard.press('Escape'); settle(p, 400)
        # Saz (druid, dwarf 4): My spells and level up in English
        view(p, 'sorts')
        assert 'My spells' in p.inner_text('.g2-sp-head'), p.inner_text('.g2-sp-head')
        left = french_left(p); assert not left, f'My spells: {left}'
        p.click('label:has(input[name="g2tab"][value="add"])'); settle(p, 900)
        p.fill('#g2-q', 'cure'); settle(p, 600)
        p.click('.g2-sp[data-key="sp-druid-cure-wounds"] [data-a="g2-add"]'); settle(p, 1100)
        p.click('label:has(input[name="g2tab"][value="ready"])'); settle(p, 600)
        p.click('.g2-sp[data-key="sp-druid-cure-wounds"] .g2-sp-name'); settle(p, 400)
        left = french_left(p); assert not left, f'spell card: {left}'
        shot(p, 'g2_en_sorts_1366', full_page=True)
        no_overflow(p, 'My spells 1366')
        view(p, 'fiche')
        p.click('[data-a="f-lvl"]'); p.wait_for_selector(f'{S}.g2-sheet'); settle(p, 600)
        # B-08 : Saz is a dwarf druid 4 → fixed HP = 5 + Con + 1 (Dwarven Toughness)
        fixed_label = p.inner_text(f'{S} label:has(input[name="method"][value="fixed"])')
        con = (char(p, 'Saz')['sheet']['abilities']['con'] - 10) // 2
        assert f'+{5 + con + 1}' in fixed_label, (fixed_label, con)
        left = french_left(p); assert not left, f'level up: {left}'
        shot(p, 'g2_en_levelup_1366')
        p.keyboard.press('Escape'); settle(p, 300)
        clean(p)
        assert_clean(p, 'english')
    finally:
        cleanup(p, keep)
    ctx.close()


@test('g2 : Mes sorts et création guidée dans les thèmes Registre, Registre de nuit, Tobin et Saz (390 et 1366 px)', real=True)
def t_g2_themes(b):
    for w, h in ((390, 844), (1366, 900)):
        ctx, p = new_page(b, w=w, h=h, real=True)
        login(p, 'julien')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        keep = {c['id'] for c in chars(p)}
        try:
            view(p, 'fiche')
            c = guided_create(p, 'Thym', 'tiefling', 'acolyte', 'warlock')
            for theme in ('registre', 'registre-nuit', 'tobin', 'saz'):
                p.evaluate("(t) => window.__GDG.prefs.setUserPrefs({ theme: t })", theme); settle(p, 400)
                go(p, f'#/c/{cid(p)}/sorts/{c["id"]}'); p.wait_for_selector('.view-sorts'); settle(p, 900)
                no_overflow(p, f'Mes sorts {theme} {w}')
                shot(p, f'g2_theme_{theme}_sorts_{w}', full_page=True)
                go(p, f'#/c/{cid(p)}/fiche/{c["id"]}'); p.wait_for_selector('.view-fiche'); settle(p, 700)
                p.locator('[data-key="g2-xp"]').scroll_into_view_if_needed()
                shot(p, f'g2_theme_{theme}_xp_{w}')
            clean(p)
            assert_clean(p, f'thèmes {w}')
        finally:
            p.evaluate("() => window.__GDG.prefs.setUserPrefs({ theme: 'auto' })")
            cleanup(p, keep)
        ctx.close()
