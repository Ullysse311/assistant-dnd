# -*- coding: utf-8 -*-
"""Filtres multicritères du compendium contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) filtre les sorts
(niveau, école, classe, concentration, rituel), les monstres (FP de… à…, type, taille) et les objets magiques (rareté,
harmonisation) ; les critères restent posés quand on ouvre une fiche, se combinent avec la recherche et s'effacent d'un
bouton ; un sort maison répond aux mêmes critères. Julien (joueur francophone, téléphone) filtre les sorts mineurs du
magicien et les petites créatures. Aucun débordement ; console propre ; captures « filtres_* »."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, first_campaign_dashboard


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def chip(p, kind):
    p.click(f'[data-a="ou-srd-filter"][data-f="{kind}"]'); settle(p, 300)
    p.wait_for_selector(f'[data-key="flt-{kind}"] select', timeout=10000); settle(p, 300)


def pick(p, f, value):
    p.locator(f'#flt-{f}').select_option(value=value); settle(p, 350)


def subs(p):
    return [s.strip() for s in p.locator('.ou-results li .s').all_inner_texts()]


def names(p):
    return [re.sub(r'\s+(Homebrew|Maison)$', '', s.strip()) for s in p.locator('.ou-results li .t').all_inner_texts()]


def count(p):
    return int(re.sub(r'[^\d]', '', p.inner_text('[data-key="flt-n"]')))


@test('filtres : sorts, monstres et objets par critères ; sort maison ; critères gardés en ouvrant une fiche', real=True)
def t_filtres(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    H = f'/api/campaigns/{cid}/homebrew'
    hb = api(pn, 'POST', H, {'kind': 'sort', 'data': {'n': 'Cinder Spear', 'fr': 'Lance de cendre', 'lvl': 3, 'sch': 'Evocation', 'schfr': 'Évocation', 'ct': 'Action',
                                                      'rng': '60 feet', 'cmp': 'V S', 'dur': 'Instantaneous', 'cls': ['Wizard'], 'd': 'A spear of cinders.'}, 'published': True})
    assert hb['status'] == 201, hb
    try:
        go(pn, f'#/c/{cid}/regles'); pn.wait_for_selector('#ou-srd-q', timeout=8000); settle(pn, 600)
        # sorts : sans recherche, tous les sorts rangés par niveau, par pages de 100
        chip(pn, 'sort')
        assert pn.locator('.ou-results li').count() == 100
        assert subs(pn)[0].startswith('Spell · Cantrip'), subs(pn)[:3]
        assert 'Show 100 more' in pn.inner_text('[data-key="flt-more"]')
        pn.click('[data-a="reg-flt-more"]'); settle(pn, 400)
        assert pn.locator('.ou-results li').count() == 200
        # niveau 3, évocation, magicien
        pick(pn, 'lvl', '3'); pick(pn, 'sch', 'evocation'); pick(pn, 'cls', 'wizard')
        n = names(pn)
        assert 'Fireball' in n and 'Lightning Bolt' in n and 'Cinder Spear' in n, n
        assert all(s.startswith('Spell · Level 3 · Evocation') for s in subs(pn)), subs(pn)
        assert count(pn) == len(n)
        assert 'Homebrew' in pn.inner_text('.ou-results li:has-text("Cinder Spear")')
        no_overflow(pn, 'filtres des sorts')
        shot(pn, 'filtres_sorts_en_1366')
        # concentration : non ; puis rituels seulement → aucune fiche
        pick(pn, 'conc', 'no')
        assert 'Fireball' in names(pn)
        pn.locator('.reg-flt input[data-f="rit"]').check(); settle(pn, 350)
        assert names(pn) == ['Tiny Hut'], names(pn)
        pick(pn, 'conc', 'yes')
        assert pn.locator('.ou-results li').count() == 0
        assert 'No entry matches these criteria' in pn.inner_text('[data-key="none"]')
        pn.locator('.reg-flt input[data-f="rit"]').uncheck(); settle(pn, 350)
        pick(pn, 'conc', 'no')
        # recherche + critères
        pn.fill('#ou-srd-q', 'fire'); settle(pn, 700)
        assert names(pn) == ['Fireball'], names(pn)
        pn.fill('#ou-srd-q', ''); settle(pn, 600)
        # ouvrir une fiche : les critères restent posés à côté
        pn.locator('.ou-results a', has_text='Lightning Bolt').first.click()
        pn.wait_for_selector('[data-key="det-sort-lightning-bolt"]', timeout=8000); settle(pn, 600)
        assert pn.locator('#flt-lvl').input_value() == '3' and pn.locator('#flt-cls').input_value() == 'wizard'
        assert 'Fireball' in names(pn)
        pn.go_back(); settle(pn, 600)
        # effacer : tout revient
        assert 'Clear the 4 criteria' in pn.inner_text('[data-a="reg-flt-reset"]')
        pn.click('[data-a="reg-flt-reset"]'); settle(pn, 400)
        assert pn.locator('#flt-lvl').input_value() == '' and pn.locator('[data-a="reg-flt-reset"]').count() == 0
        assert pn.locator('.ou-results li').count() == 100
        # monstres : FP 5 à 9, géants, très grands ; rangés par FP
        chip(pn, 'monstre')
        pick(pn, 'crMin', '5'); pick(pn, 'crMax', '9'); pick(pn, 'ty', 'giant')
        s = subs(pn)
        assert s and all(re.match(r'^Monster · CR [5-9] · giant$', x) for x in s), s
        crs = [int(re.search(r'CR (\d+)', x).group(1)) for x in s]
        assert crs == sorted(crs), crs
        pick(pn, 'sz', 'huge')
        assert 0 < len(names(pn)) <= len(s)
        assert 'Size' in pn.inner_text('[data-key="flt-monstre"]') and 'CR up to' in pn.inner_text('[data-key="flt-monstre"]')
        no_overflow(pn, 'filtres des monstres')
        shot(pn, 'filtres_monstres_en_1366')
        # objets magiques : légendaires à harmonisation
        chip(pn, 'objet')
        pick(pn, 'rar', 'legendary'); pick(pn, 'att', 'yes')
        s, n = subs(pn), names(pn)
        assert s and all('Legendary' in x for x in s), s
        assert 'Holy Avenger' in n and 'Sovereign Glue' not in n, n
        pick(pn, 'att', 'no')
        n = names(pn)
        assert 'Sovereign Glue' in n and 'Holy Avenger' not in n, n
        # les critères de chaque genre sont gardés en changeant de filtre
        chip(pn, 'monstre')
        assert pn.locator('#flt-ty').input_value() == 'giant'
    finally:
        api(pn, 'DELETE', f"{H}/{hb['body']['id']}")
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('filtres : au téléphone en français (sorts mineurs du magicien, petites créatures)', real=True)
def t_filtres_fr(b):
    cj, pj = new_page(b, w=390, h=844, real=True)
    login(pj, 'julien'); settle(pj, 800)
    first_campaign_dashboard(pj)
    cid = pj.evaluate("location.hash.split('/')[2]")
    go(pj, f'#/c/{cid}/regles'); pj.wait_for_selector('#ou-srd-q', timeout=8000); settle(pj, 600)
    chip(pj, 'sort')
    pick(pj, 'lvl', '0'); pick(pj, 'cls', 'wizard')
    s = subs(pj)
    assert s and all(x.startswith('Sort · Sort mineur') for x in s), s
    assert 'Niveau' in pj.inner_text('[data-key="flt-sort"]') and 'Rituels seulement' in pj.inner_text('[data-key="flt-sort"]')
    assert 'résultats' in pj.inner_text('[data-key="flt-n"]')
    no_overflow(pj, 'filtres au téléphone')
    shot(pj, 'filtres_sorts_fr_390')
    chip(pj, 'monstre')
    pick(pj, 'sz', 'small'); pick(pj, 'crMax', '1')
    s = subs(pj)
    assert s and all(re.match(r'^Monstre · FP (0|1/8|1/4|1/2|1) · ', x) for x in s), s
    no_overflow(pj, 'filtres des monstres au téléphone')
    shot(pj, 'filtres_monstres_fr_390')
    pj.click('[data-a="reg-flt-reset"]'); settle(pj, 300)
    clean(pj); assert_clean(pj, 'julien')
    cj.close()
