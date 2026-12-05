# -*- coding: utf-8 -*-
"""Trésor selon le FP contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) ouvre Générateurs → « Treasure by
CR », tire un magot FP 5–10 (pièces, objets magiques reliés au compendium) et l'ajoute au butin : un butin privé que
rémy (joueur, téléphone) ne voit pas ; noah le retrouve dans Butin, puis tire un trésor individuel FP 0–4. Un MJ
francophone au téléphone (julien, dans une campagne de test qu'on lui retire ensuite) voit l'écran en français.
Aucun débordement ; console propre ; captures « tresor_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

FRENCH = ['Trésor', 'Magot', 'Pièces', 'Objets magiques', 'Ajouter au butin', 'Facteur de puissance']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def no_french(p, label):
    txt = p.inner_text('#view')
    left = [w for w in FRENCH if w in txt]
    assert not left, f'{label} : français restant pour noah : {left}'


@test('trésor : le MJ tire un magot selon le FP et l’ajoute au butin (privé) ; le joueur ne le voit pas', real=True)
def t_tresor(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    loot_id = None
    try:
        go(pn, f'#/c/{cid}/generateurs'); pn.wait_for_selector('[data-key="tabs"]', timeout=8000); settle(pn, 400)
        pn.click('[data-a="gen-kind"][data-kind="hoard"]'); settle(pn, 600)
        pn.wait_for_selector('[data-key="panel-hoard"]', timeout=6000)
        assert pn.locator('[data-a="hoard-roll"]').is_enabled()
        pn.select_option('#hoard-band', '5-10'); settle(pn, 300)
        pn.locator('[data-key="tr-opts"] label:has(input[value="hoard"])').click(); settle(pn, 300)
        # quelques tirages jusqu'à obtenir au moins un objet magique (en moyenne 1,5 par magot à ce FP)
        for _ in range(8):
            pn.click('[data-a="hoard-roll"]'); settle(pn, 400)
            if pn.locator('[data-key="tr-result"] a[href*="/regles/objet/"]').count():
                break
        res = pn.inner_text('[data-key="tr-result"]')
        assert 'CR 5–10' in res and 'Hoard' in res and 'Coins' in res, res
        assert 'Value without magic items' in res
        assert pn.locator('[data-key="tr-result"] a[href*="/regles/objet/"]').count() >= 1, 'objet magique relié au compendium'
        no_french(pn, 'trésor')
        no_overflow(pn, 'trésor')
        shot(pn, 'tresor_magot_en_1366')
        magic = pn.locator('[data-key="tr-result"] a[href*="/regles/objet/"]').count()
        # ajout au butin : privé, avec pièces et objets magiques
        pn.click('[data-a="hoard-loot"]'); settle(pn, 1200)
        pn.wait_for_selector('[data-key="tr-open"]', timeout=6000)
        loots = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=loot')['body']['items'] if e['title'].startswith('Treasure, CR 5–10')]
        assert len(loots) == 1, loots
        loot = loots[0]; loot_id = loot['id']
        assert loot['visibility'] == 'private', loot
        assert loot['data']['coins'] and sum(loot['data']['coins'].values()) > 0, loot['data']
        assert len([i for i in loot['data']['items'] if i['magic']]) == magic, loot['data']['items']
        pn.click('[data-key="tr-open"]'); settle(pn, 1200)
        pn.wait_for_selector('.view-butin', timeout=8000)
        assert 'Treasure, CR 5–10 (hoard)' in pn.inner_text('#view')
        # un joueur ne voit pas ce butin privé
        cr, pr = new_page(b, w=390, h=844, real=True)
        login(pr, 'remy'); settle(pr, 800)
        mine = [e for e in api(pr, 'GET', f'/api/campaigns/{cid}/entries?type=loot')['body']['items'] if e['id'] == loot_id]
        assert mine == [], 'butin privé visible du joueur'
        assert api(pr, 'GET', f'/api/campaigns/{cid}/entries/{loot_id}')['status'] == 404
        pr.errors[:] = [e for e in pr.errors if 'status of 404' not in e]  # le 404 attendu juste au-dessus
        go(pr, f'#/c/{cid}/generateurs'); settle(pr, 800)
        assert pr.locator('[data-key="gm-only"]').count() == 1, 'générateurs réservés au MJ'
        clean(pr); assert_clean(pr, 'remy')
        cr.close()
        # trésor individuel FP 0–4 : des pièces, ni gemmes ni objets magiques
        go(pn, f'#/c/{cid}/generateurs'); pn.wait_for_selector('[data-key="panel-hoard"]', timeout=8000); settle(pn, 400)
        pn.select_option('#hoard-band', '0-4'); settle(pn, 300)
        pn.locator('[data-key="tr-opts"] label:has(input[value="individual"])').click(); settle(pn, 300)
        pn.click('[data-a="hoard-roll"]'); settle(pn, 400)
        res = pn.inner_text('[data-key="tr-result"]')
        assert 'CR 0–4' in res and 'Individual' in res and 'No coins' not in res, res
        assert pn.locator('[data-key="tr-result"] a[href*="/regles/objet/"]').count() == 0
        assert 'Gems' not in res and 'Magic items' not in res, res
    finally:
        if loot_id:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{loot_id}')
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('trésor : écran en français au téléphone pour un MJ francophone', real=True)
def t_tresor_fr(b):
    cj, pj = new_page(b, w=390, h=844, real=True)
    login(pj, 'julien'); settle(pj, 600)
    r = api(pj, 'POST', '/api/admin/campaigns', {'name': 'Table du trésor', 'settings': {}, 'confirm': True})
    assert r['status'] == 201, r
    cid = r['body']['id']
    try:
        go(pj, f'#/c/{cid}/generateurs'); pj.wait_for_selector('[data-key="tabs"]', timeout=8000); settle(pj, 400)
        pj.click('[data-a="gen-kind"][data-kind="hoard"]'); settle(pj, 600)
        pj.click('[data-a="hoard-roll"]'); settle(pj, 500)
        res = pj.inner_text('[data-key="tr-result"]')
        assert 'FP 0 à 4' in res and 'Magot' in res and 'Pièces' in res, res
        no_overflow(pj, 'trésor au téléphone')
        shot(pj, 'tresor_magot_fr_390')
    finally:
        leave(pj, cid)
    clean(pj); assert_clean(pj, 'julien')
    cj.close()


def leave(p, cid):
    """Rend la campagne de test à un autre MJ et en retire julien (les scénarios suivants comptent ses campagnes)."""
    inv = api(p, 'POST', '/api/admin/invites', {'campaignId': cid, 'role': 'gm'})
    assert inv['status'] == 201, inv
    acc = p.evaluate('''async (t) => { const r = await fetch(`/api/invites/${t}/accept`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
      body: JSON.stringify({ username: 'mj-tresor', password: 'motdepasse-solide', displayName: 'MJ trésor' }) }); return r.status; }''', inv['body']['token'])
    assert acc in (200, 201), acc
    me = api(p, 'GET', '/api/me')['body']
    uid = (me.get('user') or me)['id']
    out = api(p, 'POST', f'/api/admin/campaigns/{cid}/members/{uid}/remove', {'confirm': True})
    assert out['status'] == 200, out
