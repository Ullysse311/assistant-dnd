# -*- coding: utf-8 -*-
"""Mise à l'échelle d'un monstre contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) ouvre l'Ogre dans les
Règles, « Adapt to another CR » → FP 5 : l'avant/après se met à jour, le nom suit le FP ; « Create the homebrew
monster » crée un monstre maison en brouillon et ouvre sa fiche, qui montre le FP estimé par le Grimoire. Rémy (joueur)
n'a pas le bouton et ne voit pas le brouillon. Un MJ francophone au téléphone (julien, dans une campagne de test qu'on lui
retire ensuite) voit la feuille en français. Aucun débordement ; console propre ; captures « echelle_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


@test('échelle : le MJ adapte l’Ogre au FP 5 (monstre maison en brouillon, FP estimé) ; le joueur ne voit rien', real=True)
def t_echelle(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    hb_id = None
    try:
        go(pn, f'#/c/{cid}/regles/monstre/ogre'); pn.wait_for_selector('[data-key="det-monstre-ogre"]', timeout=8000); settle(pn, 600)
        pn.wait_for_selector('[data-a="reg-scale"]:not([disabled])', timeout=8000)
        assert pn.locator('[data-key="sc-est"]').count() == 0, 'pas de FP estimé pour un monstre de la version de règles'
        pn.click('[data-a="reg-scale"]'); settle(pn, 500)
        d = pn.locator(TOP).last
        assert 'Adapt Ogre' in d.inner_text()
        assert d.locator('#sc-n').input_value() == 'Ogre (CR 5)', d.locator('#sc-n').input_value()
        d.locator('#sc-cr').select_option(label='CR 5 · 1,800 XP'); settle(pn, 300)
        cmp = d.locator('[data-key="sc-compare"]').inner_text()
        assert '2 · 450 XP' in cmp and '5 · 1,800 XP' in cmp and 'Armor Class' in cmp and 'Hit Points' in cmp and 'Attack Bonus' in cmp, cmp
        assert d.locator('#sc-n').input_value() == 'Ogre (CR 5)'
        # FP 8 puis retour au FP 5 : le nom suit tant qu'on ne l'a pas modifié
        d.locator('#sc-cr').select_option(label='CR 8 · 3,900 XP'); settle(pn, 200)
        assert d.locator('#sc-n').input_value() == 'Ogre (CR 8)'
        d.locator('#sc-cr').select_option(label='CR 5 · 1,800 XP'); settle(pn, 200)
        no_overflow(pn, 'feuille d’adaptation')
        shot(pn, 'echelle_feuille_en_1366')
        d.locator('[data-ok]').click(); settle(pn, 1500)
        pn.wait_for_function("location.hash.includes('/regles/monstre/hb-')", timeout=8000); settle(pn, 800)
        ref = pn.evaluate("location.hash.split('/').pop()")
        pn.wait_for_selector(f'[data-key="det-monstre-{ref}"]', timeout=8000)
        txt = pn.inner_text('#view')
        assert 'Ogre (CR 5)' in txt and 'Campaign homebrew content.' in txt, txt[:600]
        pn.wait_for_selector('[data-key="sc-est"]', timeout=6000)
        est = pn.inner_text('[data-key="sc-est"]')
        assert 'CR estimated by the Grimoire:' in est, est
        items = [x for x in api(pn, 'GET', f'/api/campaigns/{cid}/homebrew')['body']['items'] if x['ref'] == ref]
        assert len(items) == 1 and not items[0]['published'] and items[0]['data']['cr'] == 5 and items[0]['data']['xp'] == 1800, items
        hb_id = items[0]['id']
        assert items[0]['data']['hp'] > 68, items[0]['data']
        shot(pn, 'echelle_fiche_en_1366')
        # rémy (joueur) : pas de bouton, pas de brouillon
        cr, pr = new_page(b, w=390, h=844, real=True)
        login(pr, 'remy'); settle(pr, 800)
        go(pr, f'#/c/{cid}/regles/monstre/ogre'); pr.wait_for_selector('[data-key="det-monstre-ogre"]', timeout=8000); settle(pr, 600)
        assert pr.locator('[data-a="reg-scale"]').count() == 0
        assert api(pr, 'GET', f'/api/campaigns/{cid}/reference/monstre/{ref}')['status'] == 404
        pr.errors[:] = [e for e in pr.errors if 'status of 404' not in e]  # le 404 attendu juste au-dessus
        clean(pr); assert_clean(pr, 'remy')
        cr.close()
    finally:
        if hb_id:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/homebrew/{hb_id}')
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('échelle : feuille en français au téléphone pour un MJ francophone', real=True)
def t_echelle_fr(b):
    cj, pj = new_page(b, w=390, h=844, real=True)
    login(pj, 'julien'); settle(pj, 600)
    r = api(pj, 'POST', '/api/admin/campaigns', {'name': 'Table de l’échelle', 'settings': {}, 'confirm': True})
    assert r['status'] == 201, r
    cid = r['body']['id']
    try:
        go(pj, f'#/c/{cid}/regles/monstre/ogre'); pj.wait_for_selector('[data-key="det-monstre-ogre"]', timeout=8000); settle(pj, 600)
        pj.wait_for_selector('[data-a="reg-scale"]:not([disabled])', timeout=8000)
        assert 'Adapter à un autre FP' in pj.inner_text('[data-key="sc-tools"]')
        pj.click('[data-a="reg-scale"]'); settle(pj, 500)
        d = pj.locator(TOP).last
        txt = d.inner_text()
        assert 'FP visé' in txt and 'Avant' in txt and 'Après' in txt and 'Créer le monstre maison' in txt, txt
        assert d.locator('#sc-fr').input_value() == 'Ogre (FP 5)', d.locator('#sc-fr').input_value()
        no_overflow(pj, 'feuille au téléphone')
        shot(pj, 'echelle_feuille_fr_390')
        d.locator('[data-close]').last.click(); settle(pj, 400)
    finally:
        leave(pj, cid)
    clean(pj); assert_clean(pj, 'julien')
    cj.close()


def leave(p, cid):
    """Rend la campagne de test à un autre MJ et en retire julien (les scénarios suivants comptent ses campagnes)."""
    inv = api(p, 'POST', '/api/admin/invites', {'campaignId': cid, 'role': 'gm'})
    assert inv['status'] == 201, inv
    acc = p.evaluate('''async (t) => { const r = await fetch(`/api/invites/${t}/accept`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
      body: JSON.stringify({ username: 'mj-echelle', password: 'motdepasse-solide', displayName: 'MJ échelle' }) }); return r.status; }''', inv['body']['token'])
    assert acc in (200, 201), acc
    me = api(p, 'GET', '/api/me')['body']
    uid = (me.get('user') or me)['id']
    out = api(p, 'POST', f'/api/admin/campaigns/{cid}/members/{uid}/remove', {'confirm': True})
    assert out['status'] == 200, out
