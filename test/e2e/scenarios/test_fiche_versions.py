# -*- coding: utf-8 -*-
"""Chantier T4 « La fiche suit la version de règles de la campagne » contre le VRAI serveur (run.py --real) :
- rémy (français, téléphone 390 px) crée en guidé un magicien SRD 5.1 (espèce, historique, classe, caractéristiques,
  équipement, sorts de la version) puis le monte au niveau 4 (sous-classe au niveau 2, sorts au grimoire, amélioration de
  caractéristique au niveau 4) ; la fiche montre sa version, sa table de classe et ce qui reste à appliquer à la main ;
  l'écran du MJ montre les mêmes PV et la même CA ;
- julien (français, 390 px) crée un Mécaniste Black Flag (BFRD), équipement de la classe dans le sac, montée au niveau 4
  avec la sous-classe du niveau 3 et une amélioration de caractéristique ;
- noah (MJ, anglais) autorise les dons de la version dans ses réglages (fiches par version), sarah (anglaise, 390 px) crée
  une Maréchale A5E et monte au niveau 2, sans un mot de français ; noah repasse la campagne en SRD 5.2.1 : les fiches
  gardent leur version, la fiche le dit.
Aucun débordement ; console propre ; captures « versions_fiche_* » regardées."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, fiche_menu

S = 'dialog.sheet[open]'
TOP = 'dialog.sheet[open]:not(.out)'
FRENCH_WORDS = ['Personnage', 'Rechercher', 'Annuler', 'Ajouter', 'Niveau', 'Sorts', 'Espèce', 'Historique', 'Caractéristiques', 'Équipement',
                'Finitions', 'Suivant', 'Retour', 'Compétences', 'Monter de niveau', 'Récapitulatif', 'Choix', 'Classe', 'Sous-classe', 'Plus tard',
                'Tableau standard', 'Version de règles', 'Règles 2014', 'à la main', 'Augmentations', 'au choix', 'Outils', 'Langues', 'Aperçu',
                'Dons de la version', 'Fiches de la campagne', 'Création guidée']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def french_left(p):
    txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ')")
    return [w for w in FRENCH_WORDS if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil, .view-fiche', timeout=10000)
    settle(p, 400)
    return ctx, p


def set_ruleset(p, rs, **more):
    r = api(p, 'PATCH', f'/api/campaigns/{cid(p)}', {'settings': {'ruleset': rs, **more}})
    assert r['status'] == 200, r


def chars(p):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items']


def char(p, name):
    return next(c for c in chars(p) if c['name'] == name)


def click(p, sel, ms=200):
    p.click(f'{S} {sel}')
    settle(p, ms)


def pick_n(p, name, n):
    for _ in range(n):
        loc = p.locator(f'{S} label.g2-pick:has(input[name="{name}"]:not(:checked):not(:disabled))')
        if not loc.count():
            break
        loc.first.click()
        settle(p, 150)


def radio(p, name, value):
    p.locator(f'{S} label:has(input[name="{name}"][value="{value}"])').first.click()
    settle(p, 200)


def step_name(p):
    return p.inner_text(f'{S} .g2-steph')


def next_step(p):
    click(p, '[data-sa="next"]', 350)
    err = p.locator(f'{S} [data-key="step-err"], {S} .form-err[role="alert"]:not(:empty)')
    assert not err.count() or not err.first.inner_text().strip(), f'étape « {step_name(p)} » : {err.first.inner_text()}'


def open_guided(p, name):
    """« Nouveau personnage » → assistant court → « Création guidée » (par défaut) → création de la version."""
    go(p, f'#/c/{cid(p)}/fiche'); settle(p, 500)
    if p.locator('[data-a="f-menu"]').count():
        fiche_menu(p, 'esp-new-char')
    else:
        p.click('[data-a="esp-new-char"] >> nth=0')
    p.wait_for_selector(S)
    p.fill(f'{S} #f-name', name)
    assert p.locator(f'{S} [data-key="wiz-classic"]').count() == 1, 'la saisie libre est dite en règles 2024'
    assert p.locator(f'{S} input[name="mode"][value="guided"]:checked').count() == 1
    click(p, '[data-sa="next"]', 900)
    p.wait_for_selector('dialog.sheet[open].cl-create', timeout=10000)
    settle(p, 400)


def set_ability(p, ab, value):
    p.select_option(f'{S} select[data-sc="std"][data-ab="{ab}"]', str(value))
    settle(p, 150)


def level_up(p, choose, label):
    """Ouvre la montée de niveau depuis la fiche (fiche classique : parcours de la version) et la valide."""
    p.click('[data-a="f-lvl"]'); p.wait_for_selector(f'{S}.cl-lvl', timeout=10000); settle(p, 600)
    for _ in range(6):
        choose(p, step_name(p))
        if p.locator(f'{S} [data-sa="go"]').count():
            break
        next_step(p)
        assert p.evaluate("document.activeElement?.classList.contains('g2-steph')"), 'focus perdu après « Suivant »'
    no_overflow(p, label)
    assert p.locator(f'{S} [data-sa="go"]:not([disabled])').count() == 1, p.inner_text(f'{S} .sheet-b')[:800]
    recap = p.inner_text(f'{S} .sheet-b')
    shot(p, label)
    click(p, '[data-sa="go"]', 1600)
    assert not p.locator(f'{S}.cl-lvl').count(), 'feuille fermée après la montée'
    return recap


@test('versions (fiche) : magicien SRD 5.1 créé en guidé au téléphone, monté au niveau 4, mêmes chiffres pour le MJ', real=True)
def t_wizard(b):
    cg, pg = open_as(b, 'noah', w=1366, h=900, lang='en')
    set_ruleset(pg, 'srd51')
    cp, p = open_as(b, 'remy')
    try:
        open_guided(p, 'Ysolde')
        assert 'Règles 2014 (SRD 5.1)' in p.inner_text(f'{S} [data-key="ver"]')
        assert p.locator(f'{S} input[name="species"][value="srd51/high-elf"]').count() == 1, 'espèces de la version'
        assert not p.locator(f'{S} input[name="species"][value="goliath"]').count(), 'pas d’espèce 2024'
        radio(p, 'species', 'srd51/high-elf')
        assert 'Trance' in p.inner_text(f'{S} [data-key="species-srd51/high-elf"]'), 'traits de la version'
        assert p.locator(f'{S} [data-key="sp-more"] details[data-key="sp-tr"]').count() == 1, 'texte des traits'
        no_overflow(p, 'espèce 2014')
        shot(p, 'versions_fiche_espece_fr_390')
        next_step(p)
        radio(p, 'bg', 'srd51/acolyte')
        next_step(p)
        assert p.locator(f'{S} input[name="cls"][value="srd51/wizard"]').count() == 1
        radio(p, 'cls', 'srd51/wizard')
        # religion et perspicacité (Acolyte) déjà données : grisées
        assert p.locator(f'{S} input[name="clSkills"][value="religion"]:disabled').count() == 1
        pick_n(p, 'clSkills', 2)
        shot(p, 'versions_fiche_classe_fr_390')
        next_step(p)
        set_ability(p, 'int', 15)  # échange avec la Force (tableau standard)
        txt = p.inner_text(f'{S} [data-key="inc-species"]')
        assert 'Dextérité) +2' in txt and 'Intelligence +1' in txt, txt
        assert '16' in p.inner_text(f'{S} [data-key="ab-int"]')
        no_overflow(p, 'caractéristiques 2014')
        shot(p, 'versions_fiche_carac_fr_390')
        next_step(p)
        assert p.locator(f'{S} input[name="eq-0"]').count() >= 2, 'options de l’équipement lues dans le texte de la classe'
        next_step(p)
        pick_n(p, 'cantrips', 3)
        pick_n(p, 'spellbook', 6)
        pick_n(p, 'spells', 4)
        assert p.locator(f'{S} input[name="spells"]:checked').count() == 4, 'Int 16 → 3 + niveau 1 = 4 sorts préparés'
        no_overflow(p, 'sorts 2014')
        shot(p, 'versions_fiche_sorts_fr_390')
        next_step(p)
        pick_n(p, 'languages', 2)
        settle(p, 300)
        prev = p.inner_text(f'{S} [data-key="preview"]')
        assert 'Règles 2014 (SRD 5.1)' in prev and 'Arcane Recovery' in prev, prev
        no_overflow(p, 'aperçu 2014')
        shot(p, 'versions_fiche_apercu_fr_390')
        click(p, '[data-sa="create"]', 1500)
        p.wait_for_selector('.view-fiche', timeout=10000); settle(p, 800)
        c = char(p, 'Ysolde')
        s = c['sheet']
        assert s['ruleset'] == 'srd51' and s['rules']['ruleset'] == 'srd51', s.get('ruleset')
        assert s['abilities']['int'] == 16 and s['abilities']['dex'] == 16 and s['hp']['max'] == 7, (s['abilities'], s['hp'])
        assert len([x for x in s['spells'] if x.get('book')]) == 6
        feats = p.inner_text('[data-key="feats"]')
        assert 'Règles de la fiche : Règles 2014 (SRD 5.1)' in feats, feats
        assert 'À appliquer à la main' in feats and 'Trance' in feats, feats
        assert 'System Reference Document 5.1' in feats, 'attribution de la version'
        no_overflow(p, 'fiche 2014')
        shot(p, 'versions_fiche_fiche_fr_390', full_page=True)
        # niveaux 2 à 4 : sous-classe, deux sorts au grimoire par niveau, amélioration de caractéristique au niveau 4
        def l2(pg2, name):
            if pg2.locator(f'{S} input[name="sub"]').count() and not pg2.locator(f'{S} input[name="sub"]:checked').count():
                pg2.locator(f'{S} label:has(input[name="sub"])').first.click(); settle(pg2, 200)
            pick_n(pg2, 'spellbook', 2)
        r2 = level_up(p, l2, 'versions_fiche_niv2_fr_390')
        assert 'Niveau 1 → 2' in r2 and '7 → 12' in r2 and 'Façonneur de sorts' in r2, r2
        level_up(p, lambda pg2, n: pick_n(pg2, 'spellbook', 2), 'versions_fiche_niv3_fr_390')

        def l4(pg2, name):
            if pg2.locator(f'{S} input[name="feat"]').count() and not pg2.locator(f'{S} input[name="feat"]:checked').count():
                pg2.locator(f'{S} label:has(input[name="feat"][value="asi"])').click(); settle(pg2, 200)
                assert 'dons de la version ne sont pas autorisés' in pg2.inner_text(f'{S} [data-key="feat"]')
                pg2.select_option(f'{S} select[name="asiA"]', 'int'); settle(pg2, 200)
            pick_n(pg2, 'cantrips', 1)
            pick_n(pg2, 'spellbook', 2)
        r4 = level_up(p, l4, 'versions_fiche_niv4_fr_390')
        assert re.search(r'Intelligence[^\n]*\n?\s*16\s*→\s*18', r4), r4
        s = char(p, 'Ysolde')['sheet']
        assert sum(x['level'] for x in s['classes']) == 4 and s['abilities']['int'] == 18, (s['classes'], s['abilities'])
        assert s['hp']['max'] == 7 + 3 * 5, s['hp']
        assert s['classes'][0]['subclass'], 'sous-classe notée'
        # écran du MJ : mêmes PV et même CA que la fiche (Dex 16, sans armure : 13 ; PV 7 + 3 × (4 + 1))
        go(pg, f'#/c/{cid(pg)}/ecran-mj'); settle(pg, 1500)
        pg.evaluate("(id) => document.querySelector(`[data-a=\"mh-pj-open\"][data-id=\"${id}\"]`)?.click()", char(p, 'Ysolde')['id'])
        pg.wait_for_selector('dialog.sheet[open].mh-pj', timeout=8000); settle(pg, 500)
        gm = pg.inner_text('dialog.sheet[open].mh-pj')
        assert re.search(r'HP\s*\n?\s*22/22', gm) and re.search(r'AC\s*\n?\s*13', gm), gm[:800]
        shot(pg, 'versions_fiche_ecran_mj_en_1366')
        pg.keyboard.press('Escape'); settle(pg, 300)
        clean(p); assert_clean(p, 'rémy')
        clean(pg); assert_clean(pg, 'noah')
    finally:
        set_ruleset(pg, 'srd52')
        cp.close(); cg.close()


@test('versions (fiche) : Mécaniste Black Flag créé au téléphone, équipement dans le sac, niveau 4 avec sous-classe et amélioration', real=True)
def t_mechanist(b):
    cg, pg = open_as(b, 'noah', w=1366, h=900, lang='en')
    set_ruleset(pg, 'bfrd')
    cp, p = open_as(b, 'julien')
    try:
        open_guided(p, 'Rouage')
        assert 'Black Flag BFRD 0.2' in p.inner_text(f'{S} [data-key="ver"]')
        radio(p, 'species', 'bfrd/hill-dwarf')
        next_step(p)
        radio(p, 'bg', 'bfrd/acolyte')
        next_step(p)
        assert p.locator(f'{S} input[name="cls"][value="bfrd/mechanist"]').count() == 1, 'le Mécaniste est proposé'
        radio(p, 'cls', 'bfrd/mechanist')
        pick_n(p, 'clSkills', 2)
        pick_n(p, 'clTools', 2)
        assert "Tinker" in p.inner_text(f'{S} [data-key="cl-tf"]') or 'bricoleur' in p.inner_text(f'{S} [data-key="cl-tf"]').lower()
        shot(p, 'versions_fiche_mecaniste_classe_fr_390')
        next_step(p)
        set_ability(p, 'int', 15)
        set_ability(p, 'con', 14)
        next_step(p)
        assert p.locator(f'{S} input[name="eq-0"]').count() == 2 and p.locator(f'{S} input[name="eq-2"]').count() == 2
        radio(p, 'eq-0', '0')  # arme de guerre et bouclier
        radio(p, 'eq-2', '0')  # armure d'écailles
        no_overflow(p, 'équipement BFRD')
        shot(p, 'versions_fiche_mecaniste_equipement_fr_390')
        next_step(p)
        assert 'Sorts' not in step_name(p), 'pas d’étape de sorts pour le Mécaniste'
        pick_n(p, 'languages', 2)
        prev = p.inner_text(f'{S} [data-key="preview"]')
        hp = re.search(r'Points de vie\s*\n?\s*(\d+)', prev) or re.search(r'PV\s*\n?\s*(\d+)', prev)
        shot(p, 'versions_fiche_mecaniste_apercu_fr_390')
        click(p, '[data-sa="create"]', 1500)
        p.wait_for_selector('.view-fiche', timeout=10000); settle(p, 800)
        s = char(p, 'Rouage')['sheet']
        assert s['ruleset'] == 'bfrd' and s['classes'][0]['id'] == 'bfrd/mechanist', s['classes']
        # d10 + Con (14 + 2 = 16 → +3) + Ténacité naine (+1)
        assert s['hp']['max'] == 14, s['hp']
        if hp:
            assert int(hp.group(1)) == 14, prev
        inv = [x['nameEn'] for x in s['inventory']]
        assert 'Shield' in inv and 'Scale Mail' in inv and 'Light Crossbow' in inv, inv
        assert any(x.get('equipped') and x.get('armor', {}).get('type') == 'shield' for x in s['inventory'])
        tools = [t['id'] for t in s['tools']]
        assert 'tinkers-tools' in tools and len(tools) == 3, tools
        assert 'Black Flag BFRD 0.2' in p.inner_text('[data-key="feats"]')
        no_overflow(p, 'fiche BFRD')

        def l3(pg2, name):
            if pg2.locator(f'{S} input[name="sub"]').count() and not pg2.locator(f'{S} input[name="sub"]:checked').count():
                pg2.locator(f'{S} label:has(input[name="sub"])').first.click(); settle(pg2, 200)

        def l4(pg2, name):
            if pg2.locator(f'{S} input[name="feat"]').count() and not pg2.locator(f'{S} input[name="feat"]:checked').count():
                pg2.locator(f'{S} label:has(input[name="feat"][value="asi"])').click(); settle(pg2, 200)
                pg2.locator(f'{S} label:has(input[name="asiMode"][value="two"])').click(); settle(pg2, 200)
                pg2.select_option(f'{S} select[name="asiA"]', 'int'); settle(pg2, 150)
                pg2.select_option(f'{S} select[name="asiB"]', 'con'); settle(pg2, 150)
        level_up(p, lambda pg2, n: None, 'versions_fiche_mecaniste_niv2_fr_390')
        level_up(p, l3, 'versions_fiche_mecaniste_niv3_fr_390')
        r4 = level_up(p, l4, 'versions_fiche_mecaniste_niv4_fr_390')
        assert 'Constitution' in r4, r4
        s = char(p, 'Rouage')['sheet']
        assert s['classes'][0]['level'] == 4 and s['classes'][0]['subclass'], s['classes']
        assert s['abilities']['int'] == 16 and s['abilities']['con'] == 17, s['abilities']
        # PV : 14, puis 3 niveaux à 6 + 3 + 1 = 10 (Con 16), Con 17 : +1 PV par niveau déjà acquis (4)
        assert s['hp']['max'] == 14 + 30, s['hp']
        clean(p); assert_clean(p, 'julien')
        clean(pg); assert_clean(pg, 'noah')
    finally:
        set_ruleset(pg, 'srd52')
        cp.close(); cg.close()


@test('versions (fiche, en) : noah allows feats, sarah creates an A5E Marshal on a phone and levels up, no French word; back to SRD 5.2.1', real=True)
def t_english(b):
    cg, pg = open_as(b, 'noah', w=1366, h=900, lang='en')
    set_ruleset(pg, 'a5e')
    cp, p = open_as(b, 'sarah', lang='en')
    try:
        go(pg, f'#/c/{cid(pg)}/settings/campagne'); pg.wait_for_selector('[data-key="mh-cfeats"]', timeout=8000); settle(pg, 700)
        pg.locator('[data-key="mh-cfeats"]').scroll_into_view_if_needed()
        assert 'Rules version feats' in pg.inner_text('[data-key="mh-cfeats"]')
        pg.click('[data-key="mh-cfeats"] label.check'); settle(pg, 900)
        assert api(pg, 'GET', f'/api/campaigns/{cid(pg)}')['body']['settings'].get('classicFeats') is True
        assert not french_left(pg), french_left(pg)
        shot(pg, 'versions_fiche_reglages_en_1366')
        open_guided(p, 'Wren')
        assert 'Level Up A5E' in p.inner_text(f'{S} [data-key="ver"]')
        radio(p, 'species', 'a5e/human')
        assert not french_left(p), ('species', french_left(p))
        no_overflow(p, 'species A5E')
        shot(p, 'versions_fiche_a5e_species_en_390')
        next_step(p)
        radio(p, 'bg', 'a5e/soldier')
        pick_n(p, 'bgSkills', 9)
        pick_n(p, 'bgTools', 9)
        assert not french_left(p), ('background', french_left(p))
        next_step(p)
        assert p.locator(f'{S} input[name="cls"][value="a5e/marshal"]').count() == 1, 'the Marshal is offered'
        radio(p, 'cls', 'a5e/marshal')
        pick_n(p, 'clSkills', 2)
        assert not french_left(p), ('class', french_left(p))
        shot(p, 'versions_fiche_a5e_class_en_390')
        next_step(p)
        set_ability(p, 'str', 15)
        bg = p.locator(f'{S} [data-key="inc-background"]')
        assert bg.count() == 1, 'A5E background increases'
        loc = p.locator(f'{S} [data-key="inc-background"] label.g2-pick:has(input:not(:disabled))')
        loc.first.click(); settle(p, 200)
        assert not french_left(p), ('abilities', french_left(p))
        shot(p, 'versions_fiche_a5e_abilities_en_390')
        next_step(p)
        p.locator(f'{S} label:has(input[name="eqGold"][value="gold"])').click(); settle(p, 200)
        assert '200 gp' in p.inner_text(f'{S} [data-key="eq-gold"]')
        assert not french_left(p), ('equipment', french_left(p))
        next_step(p)
        pick_n(p, 'languages', 9)
        assert not french_left(p), ('finish', french_left(p))
        no_overflow(p, 'finish A5E')
        shot(p, 'versions_fiche_a5e_finish_en_390')
        click(p, '[data-sa="create"]', 1500)
        p.wait_for_selector('.view-fiche', timeout=10000); settle(p, 800)
        s = char(p, 'Wren')['sheet']
        assert s['ruleset'] == 'a5e' and s['classes'][0]['id'] == 'a5e/marshal', s['classes']
        assert s['money']['gp'] >= 200, s['money']
        assert 'Sheet rules: Level Up A5E.' in p.inner_text('[data-key="feats"]')
        assert not french_left(p), ('sheet', french_left(p))
        recap = level_up(p, lambda pg2, n: None, 'versions_fiche_a5e_level2_en_390')
        assert 'Level 1 → 2' in recap and '12 → 20' in recap and 'To apply by hand: Combat Maneuvers' in recap, recap
        assert not french_left(p), ('after level up', french_left(p))
        # retour au SRD 5.2.1 par les réglages : confirmation qui compte les fiches gardées dans leur version
        go(pg, f'#/c/{cid(pg)}/settings/campagne'); pg.wait_for_selector('[data-key="mh-rules"]', timeout=8000); settle(pg, 700)
        assert 'Level Up A5E: 1 sheet' in pg.inner_text('[data-key="mh-rules-sheets"]'), pg.inner_text('[data-key="mh-rules"]')
        pg.click('[data-key="mh-rules"] label:has(input[value="srd52"])')
        pg.wait_for_selector(TOP, timeout=6000); settle(pg, 200)
        q = pg.locator(TOP).last.inner_text()
        assert 'Existing sheets keep their version' in q and 'Level Up A5E: 1 sheet' in q, q
        pg.locator(TOP).last.locator('[data-ok]').click(); settle(pg, 900)
        assert api(pg, 'GET', f'/api/campaigns/{cid(pg)}')['body']['settings']['ruleset'] == 'srd52'
        go(p, f'#/c/{cid(p)}/fiche'); settle(p, 1200)
        drift = p.inner_text('[data-key="cl-drift"]')
        assert 'Level Up A5E' in drift and 'SRD 5.2.1' in drift, drift
        assert char(p, 'Wren')['sheet']['ruleset'] == 'a5e', 'la fiche garde sa version'
        assert not french_left(p), ('drift', french_left(p))
        no_overflow(p, 'sheet after switch')
        shot(p, 'versions_fiche_a5e_drift_en_390')
        clean(p); assert_clean(p, 'sarah')
        clean(pg); assert_clean(pg, 'noah')
    finally:
        set_ruleset(pg, 'srd52')
        cp.close(); cg.close()
