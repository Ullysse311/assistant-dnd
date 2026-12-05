# -*- coding: utf-8 -*-
"""Versions de règles par campagne contre le VRAI serveur (run.py --real) : julien (administrateur, français, PC)
crée une campagne en « Règles 2014 (SRD 5.1) » depuis l'administration et y trouve le compendium de 2014 ; noah (MJ,
anglais, PC, sans un mot de français) change la version de sa campagne dans ses réglages de jeu (confirmation), voit
le compendium et l'attribution de la version choisie, puis revient au SRD 5.2.1 ; julien au téléphone voit la
version de la table. Aucun débordement ; console propre ; captures « versions_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = ['Version de règles', 'Règles 2014', 'Rechercher', 'Contenu de règles', 'Campagne']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def ok(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 150)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 900)


def search_rules(p, cid, q):
    go(p, f'#/c/{cid}/regles'); p.wait_for_selector('#ou-srd-q', timeout=8000); settle(p, 600)
    p.fill('#ou-srd-q', q); settle(p, 700)
    return p.inner_text('[data-key="list"]')


def no_french(p, label):
    txt = p.evaluate("() => [document.getElementById('view'), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean).map((r) => r.innerText).join(' ')")
    left = [w for w in FRENCH if w in txt]
    assert not left, f'{label} : français restant pour noah : {left}'


@test('versions : campagne créée en SRD 5.1 (administration), compendium de 2014 et son attribution', real=True)
def t_create(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'julien')
    go(p, '#/campaigns'); settle(p, 300)
    go(p, '#/settings/admin'); settle(p, 900)
    p.wait_for_selector('#f-admCampName', timeout=8000)
    form = p.locator('form[data-form="ou-adm-camp"]')
    form.scroll_into_view_if_needed()
    assert 'Règles 2014 (SRD 5.1)' in form.inner_text() and 'Règles 2024 (SRD 5.2.1)' in form.inner_text()
    assert form.locator('input[name="admCampRules"][value="srd52"]').is_checked(), 'SRD 5.2.1 par défaut'
    p.fill('#f-admCampName', 'Table de 2014')
    form.locator('label:has(input[value="srd51"])').click()
    shot(p, 'versions_creation_fr_1366')
    form.locator('button[type="submit"]').click(); ok(p)
    p.wait_for_selector('[data-key="adm-camp"]', timeout=8000)
    camp = next(c for c in api(p, 'GET', '/api/campaigns')['body']['items'] if c['name'] == 'Table de 2014')
    assert camp['settings']['ruleset'] == 'srd51', camp
    txt = search_rules(p, camp['id'], 'goblin')
    assert 'Version de règles de la campagne : Règles 2014 (SRD 5.1)' in txt, txt
    assert 'Goblin' in txt and 'Guerrier gobelin' not in txt, txt
    assert 'System Reference Document 5.1' in p.inner_text('.ou-srd'), 'attribution du SRD 5.1'
    p.locator('.ou-results a', has_text='Goblin').first.click()
    p.wait_for_selector('#ou-det-h', timeout=8000); settle(p, 600)
    det = p.inner_text('.ou-entry')
    assert 'Melee Weapon Attack' in det and 'Nimble Escape' in det, det
    no_overflow(p, 'compendium 2014')
    shot(p, 'versions_compendium_fr_1366')
    clean(p); assert_clean(p, 'julien 2014')
    leave(p, camp['id'])
    ctx.close()


def leave(p, cid):
    """Remet julien à une seule campagne (les scénarios suivants, sur le même serveur, en dépendent) : un autre compte
    devient MJ de la campagne créée (invitation de l'administration), puis julien en est retiré."""
    inv = api(p, 'POST', '/api/admin/invites', {'campaignId': cid, 'role': 'gm'})
    assert inv['status'] == 201, inv
    token = inv['body']['token']
    acc = p.evaluate('''async (t) => { const r = await fetch(`/api/invites/${t}/accept`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
      body: JSON.stringify({ username: 'mj-2014', password: 'motdepasse-solide', displayName: 'MJ 2014' }) }); return r.status; }''', token)
    assert acc in (200, 201), acc
    me = api(p, 'GET', '/api/me')['body']
    uid = (me.get('user') or me)['id']
    out = api(p, 'POST', f'/api/admin/campaigns/{cid}/members/{uid}/remove', {'confirm': True})
    assert out['status'] == 200, out
    assert len(api(p, 'GET', '/api/campaigns')['body']['items']) == 1


@test('versions : le MJ change la version de sa campagne (anglais), la table suit, retour au SRD 5.2.1', real=True)
def t_switch(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="mh-rules"]', timeout=8000); settle(pn, 500)
    pn.locator('[data-key="mh-rules"]').scroll_into_view_if_needed()
    no_french(pn, 'réglages')
    assert pn.locator('[data-key="mh-rules"] input[value="srd52"]').is_checked()
    # refus de la confirmation : rien ne change
    pn.click('[data-key="mh-rules"] label:has(input[value="srd51"])')
    pn.wait_for_selector(TOP, timeout=6000); settle(pn, 200)
    assert '2014 rules (SRD 5.1)' in pn.locator(TOP).last.inner_text()
    pn.keyboard.press('Escape'); settle(pn, 500)
    assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings'].get('ruleset', 'srd52') == 'srd52'
    assert pn.locator('[data-key="mh-rules"] input[value="srd52"]').is_checked(), 'choix remis'
    # confirmation : la campagne passe en 2014
    pn.click('[data-key="mh-rules"] label:has(input[value="srd51"])'); ok(pn)
    assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['ruleset'] == 'srd51'
    shot(pn, 'versions_reglages_en_1366')
    try:
        txt = search_rules(pn, cid, 'goblin')
        assert 'Campaign rules version: 2014 rules (SRD 5.1)' in txt, txt
        assert 'Goblin' in txt and 'Goblin Warrior' not in txt, txt
        no_french(pn, 'compendium')
        # julien au téléphone : la version de la table
        cj, pj = new_page(b, w=390, h=844, real=True)
        login(pj, 'julien')
        settle(pj, 1200)
        tj = search_rules(pj, cid, 'gobelin')
        assert 'Règles 2014 (SRD 5.1)' in tj, tj
        no_overflow(pj, 'compendium 2014 au téléphone')
        shot(pj, 'versions_compendium_fr_390')
        clean(pj); assert_clean(pj, 'julien téléphone')
        cj.close()
    finally:
        # retour au SRD 5.2.1 (le serveur est partagé avec les autres scénarios)
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="mh-rules"]', timeout=8000); settle(pn, 500)
        pn.click('[data-key="mh-rules"] label:has(input[value="srd52"])'); ok(pn)
    assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['ruleset'] == 'srd52'
    txt = search_rules(pn, cid, 'goblin')
    assert 'Goblin Warrior' in txt and 'Campaign rules version' not in txt, txt
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('versions : jeux ouverts — le MJ choisit Level Up A5E, compendium et attributions jointes, puis Black Flag', real=True)
def t_open(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="mh-rules"]', timeout=8000); settle(pn, 500)
    picker = pn.locator('[data-key="mh-rules"]')
    picker.scroll_into_view_if_needed()
    for name in ['Level Up A5E', 'Black Flag BFRD 0.2']:
        assert name in picker.inner_text(), name
    try:
        pn.click('[data-key="mh-rules"] label:has(input[value="a5e"])'); ok(pn)
        assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['ruleset'] == 'a5e'
        txt = search_rules(pn, cid, 'accelerando')
        assert 'Accelerando' in txt, txt
        attrib = pn.inner_text('.ou-srd')
        assert 'A5E System Reference Document' in attrib and 'System Reference Document 5.1' in attrib, attrib
        no_french(pn, 'compendium A5E')
        no_overflow(pn, 'compendium A5E')
        shot(pn, 'versions_a5e_en_1366')
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="mh-rules"]', timeout=8000); settle(pn, 500)
        pn.click('[data-key="mh-rules"] label:has(input[value="bfrd"])'); ok(pn)
        txt = search_rules(pn, cid, 'mechanist')
        assert 'Mechanist' in txt, txt
        assert 'ORC NOTICE' in pn.inner_text('.ou-srd')
    finally:
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="mh-rules"]', timeout=8000); settle(pn, 500)
        pn.click('[data-key="mh-rules"] label:has(input[value="srd52"])'); ok(pn)
    assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['ruleset'] == 'srd52'
    clean(pn); assert_clean(pn, 'noah')
    cn.close()
