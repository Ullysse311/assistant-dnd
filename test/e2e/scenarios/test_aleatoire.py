# -*- coding: utf-8 -*-
"""Rencontres aléatoires contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) ouvre Rencontres → « Random
encounter », choisit Forêt et Élevée, relance, prépare la rencontre : le composeur s'ouvre pré-rempli (titre, créatures,
groupe), l'enregistrement crée une rencontre privée prête à lancer. Au téléphone, un MJ francophone (julien, campagne
de test qu'on lui retire ensuite) voit la feuille en français. Aucun débordement ; console propre ; captures « aleatoire_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = ['Rencontre aléatoire', 'Milieu', 'Forêt', 'Relancer', 'Préparer cette rencontre', 'Difficulté']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 250)
    return p.locator(TOP).last


@test('aléatoire : le MJ tire une rencontre par milieu et difficulté, la prépare dans le composeur et l’enregistre', real=True)
def t_random(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    created = None
    try:
        go(pn, f'#/c/{cid}/rencontres'); pn.wait_for_selector('[data-a="enc-random"]:not([disabled])', timeout=10000); settle(pn, 400)
        pn.click('[data-a="enc-random"]')
        d = top(pn)
        assert 'Random encounter' in d.inner_text()
        d.locator('#rnd-env').select_option('forest'); settle(pn, 400)
        d.locator('label:has(input[name="diff"][value="high"])').click(); settle(pn, 400)
        d.locator('[data-roll]').click(); settle(pn, 400)
        d.locator('[data-key="rnd-result"]').wait_for(timeout=4000)
        res = d.locator('[data-key="rnd-result"]').inner_text()
        assert 'XP' in res and 'High' in res, res
        txt = d.inner_text()
        left = [w for w in FRENCH if w in txt]
        assert not left, f'français restant pour noah : {left}'
        names = d.locator('[data-key="rnd-result"] li').count()
        assert names >= 1
        no_overflow(pn, 'rencontre aléatoire')
        shot(pn, 'aleatoire_feuille_en_1366')
        d.locator('[data-ok]').click(); settle(pn, 700)
        c = top(pn)
        assert c.locator('#enc-title').input_value() == 'Random encounter: forest'
        assert c.locator('.mj-lines li').count() == names
        c.locator('[data-ok]').click(); settle(pn, 1200)
        encs = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=encounter&owner=me&limit=100&full=1')['body']['items'] if e['title'] == 'Random encounter: forest']
        assert len(encs) == 1, encs
        created = encs[0]['id']
        assert encs[0]['visibility'] == 'private' and len(encs[0]['data']['monsters']) == names
        assert encs[0]['data']['party']['size'] >= 1
        pn.wait_for_selector(f'[data-key="e-{created}"]', timeout=6000)
    finally:
        if created:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{created}')
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('aléatoire : feuille en français au téléphone pour un MJ francophone', real=True)
def t_random_fr(b):
    cj, pj = new_page(b, w=390, h=844, real=True)
    login(pj, 'julien'); settle(pj, 600)
    r = api(pj, 'POST', '/api/admin/campaigns', {'name': 'Table des rencontres', 'settings': {}, 'confirm': True})
    assert r['status'] == 201, r
    cid = r['body']['id']
    try:
        go(pj, f'#/c/{cid}/rencontres'); pj.wait_for_selector('[data-a="enc-random"]:not([disabled])', timeout=10000); settle(pj, 400)
        pj.click('[data-a="enc-random"]')
        d = top(pj)
        txt = d.inner_text()
        assert 'Rencontre aléatoire' in txt and 'Tous milieux' in txt and 'Préparer cette rencontre' in txt, txt
        assert d.locator('[data-key="rnd-result"]').count() == 1, 'un tirage dès l’ouverture'
        no_overflow(pj, 'rencontre aléatoire au téléphone')
        shot(pj, 'aleatoire_feuille_fr_390')
        pj.keyboard.press('Escape'); settle(pj, 400)
    finally:
        leave(pj, cid)
    clean(pj); assert_clean(pj, 'julien')
    cj.close()


def leave(p, cid):
    """Rend la campagne de test à un autre MJ et en retire julien (les scénarios suivants comptent ses campagnes)."""
    inv = api(p, 'POST', '/api/admin/invites', {'campaignId': cid, 'role': 'gm'})
    assert inv['status'] == 201, inv
    acc = p.evaluate('''async (t) => { const r = await fetch(`/api/invites/${t}/accept`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
      body: JSON.stringify({ username: 'mj-rencontres', password: 'motdepasse-solide', displayName: 'MJ rencontres' }) }); return r.status; }''', inv['body']['token'])
    assert acc in (200, 201), acc
    me = api(p, 'GET', '/api/me')['body']
    uid = (me.get('user') or me)['id']
    out = api(p, 'POST', f'/api/admin/campaigns/{cid}/members/{uid}/remove', {'confirm': True})
    assert out['status'] == 200, out
