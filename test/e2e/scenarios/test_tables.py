# -*- coding: utf-8 -*-
"""Tables aléatoires du MJ contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) ouvre Générateurs → « My
tables », écrit deux tables (plages, dés dans le texte, renvoi « [[Weather]] » vers l'autre table), les lance, garde un
résultat en fiche privée, exporte, importe un fichier, modifie et supprime une table ; rémy (joueur) ne voit aucune de
ces tables privées. Un MJ francophone au téléphone (julien, dans une campagne de test qu'on lui retire ensuite) lance
une table pendant une soirée et annonce le résultat dans le fil commun.
Aucun débordement ; console propre ; captures « tables_* »."""
import json
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = ['Mes tables', 'Nouvelle table', 'Lancer', 'résultats', 'Importer', 'Exporter']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click(); settle(p, 900)


def new_table(p, title, rows):
    p.click('[data-a="tbl-new"]')
    d = top(p)
    d.locator('#f-title').fill(title)
    d.locator('#f-rows').fill(rows)
    ok(p)


def card_of(p, title):
    """La carte d'une table, par son titre (le titre est dans l'en-tête de la carte)."""
    for i in range(p.locator('.tbl-card').count()):
        c = p.locator('.tbl-card').nth(i)
        if c.locator('[id^="tbh-"]').inner_text().strip() == title:
            return c
    raise AssertionError(f'table « {title} » absente : {p.inner_text("[data-key=panel-tables]")}')


def tables(p, cid):
    return api(p, 'GET', f'/api/campaigns/{cid}/entries?type=table&owner=me&limit=200&full=1')['body']['items']


@test('tables : le MJ écrit, lance, garde, exporte, importe et supprime ses tables aléatoires (privées)', real=True)
def t_tables(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    note_ids = []
    try:
        go(pn, f'#/c/{cid}/generateurs'); pn.wait_for_selector('[data-key="tabs"]', timeout=8000); settle(pn, 400)
        pn.click('[data-a="gen-kind"][data-kind="tables"]'); settle(pn, 600)
        pn.wait_for_selector('[data-key="panel-tables"]', timeout=6000)
        assert pn.locator('[data-key="tbl-none"]').count() == 1, pn.inner_text('[data-key="panel-tables"]')
        assert 'My tables' in pn.inner_text('[data-key="panel-tables"]')
        new_table(pn, 'Weather', 'Rain\nFog\nClear skies')
        new_table(pn, 'Road events', '1-3 | A patrol of 2d4 guards\n4-5 | [[Weather]] all day\n6 | Nothing happens')
        pn.wait_for_selector('.tbl-card >> nth=1', timeout=6000)
        road = card_of(pn, 'Road events')
        assert 'd6 · 3 results' in road.inner_text(), road.inner_text()
        assert 'd3 · 3 results' in card_of(pn, 'Weather').inner_text()
        saved = tables(pn, cid)
        assert sorted(t['title'] for t in saved) == ['Road events', 'Weather'], saved
        assert all(t['visibility'] == 'private' for t in saved), saved
        rd = next(t for t in saved if t['title'] == 'Road events')
        assert rd['data']['rows'] == [{'text': 'A patrol of 2d4 guards', 'w': 3}, {'text': '[[Weather]] all day', 'w': 2}, {'text': 'Nothing happens', 'w': 1}], rd['data']
        # lancers : dés résolus dans le texte, renvoi vers la table « Weather »
        seen_dice = seen_nested = False
        for _ in range(40):
            card_of(pn, 'Road events').locator('[data-a="tbl-roll"]').click(); settle(pn, 150)
            res = card_of(pn, 'Road events').locator('.tbl-result').inner_text()
            assert 'Roll:' in res and 'on d6' in res, res
            if 'guards' in res:
                assert '(2d4)' in res and '2d4 guards' not in res, res
                seen_dice = True
            if 'all day' in res:
                assert '[[' not in res and any(w in res for w in ('Rain', 'Fog', 'Clear skies')), res
                seen_nested = True
            if seen_dice and seen_nested:
                break
        assert seen_dice and seen_nested, 'dés et table imbriquée tirés en 40 lancers'
        for w in FRENCH:
            assert w not in pn.inner_text('#view'), f'français restant pour noah : {w}'
        no_overflow(pn, 'tables')
        shot(pn, 'tables_mj_en_1366')
        # garder le résultat en fiche privée
        card_of(pn, 'Road events').locator('[data-a="tbl-note"]').click(); settle(pn, 900)
        assert card_of(pn, 'Road events').locator('[data-a="tbl-note"]').is_disabled()
        notes = [e for e in api(pn, 'GET', f'/api/campaigns/{cid}/entries?type=note&owner=me&limit=50&full=1')['body']['items'] if e['title'].startswith('Road events : ')]
        assert len(notes) == 1 and notes[0]['visibility'] == 'private' and 'table' in notes[0]['data']['tags'], notes
        note_ids = [n['id'] for n in notes]
        # export (fichier JSON au format « grimoire-tables »)
        with pn.expect_download() as dl:
            pn.click('[data-a="tbl-export"]')
        exp = json.loads(open(dl.value.path(), encoding='utf-8').read())
        assert exp['format'] == 'grimoire-tables' and sorted(t['title'] for t in exp['tables']) == ['Road events', 'Weather'], exp
        # import d'un fichier
        data = {'format': 'grimoire-tables', 'version': 1, 'tables': [{'title': 'Tavern mood', 'rows': ['Cheerful', 'Tense', {'text': 'A brawl breaks out', 'w': 2}]}]}
        pn.locator('input[data-a="tbl-import"]').set_input_files(files=[{'name': 'tables.json', 'mimeType': 'application/json', 'buffer': json.dumps(data).encode()}])
        settle(pn, 1200)
        assert 'd4 · 3 results' in card_of(pn, 'Tavern mood').inner_text()
        # fichier illisible : message clair, rien de créé
        pn.locator('input[data-a="tbl-import"]').set_input_files(files=[{'name': 'bad.json', 'mimeType': 'application/json', 'buffer': b'{"hello": 1}'}])
        settle(pn, 600)
        assert 'expected format' in pn.inner_text('body'), 'message d’erreur d’import'
        assert len(tables(pn, cid)) == 3
        # modifier « Weather » (une ligne de plus)
        card_of(pn, 'Weather').locator('[data-a="tbl-edit"]').click()
        d = top(pn)
        assert d.locator('#f-rows').input_value() == 'Rain\nFog\nClear skies'
        d.locator('#f-rows').fill('Rain\nFog\nClear skies\nSnow')
        ok(pn)
        assert 'd4 · 4 results' in card_of(pn, 'Weather').inner_text()
        # supprimer « Tavern mood » (confirmation)
        card_of(pn, 'Tavern mood').locator('[data-a="tbl-del"]').click()
        ok(pn)
        assert sorted(t['title'] for t in tables(pn, cid)) == ['Road events', 'Weather']
        assert pn.locator('.tbl-card').count() == 2
        # un joueur ne voit aucune de ces tables privées
        cr, pr = new_page(b, w=390, h=844, real=True)
        login(pr, 'remy'); settle(pr, 800)
        ids = {t['id'] for t in tables(pn, cid)}
        seen = [e for e in api(pr, 'GET', f'/api/campaigns/{cid}/entries?type=table&limit=200')['body']['items'] if e['id'] in ids]
        assert seen == [], 'tables privées visibles du joueur'
        clean(pr); assert_clean(pr, 'remy')
        cr.close()
    finally:
        for t in tables(pn, cid):
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{t["id"]}')
        for i in note_ids:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{i}')
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('tables : un MJ francophone au téléphone lance une table pendant la soirée et l’annonce au fil commun', real=True)
def t_tables_fr(b):
    cj, pj = new_page(b, w=390, h=844, real=True)
    login(pj, 'julien'); settle(pj, 600)
    r = api(pj, 'POST', '/api/admin/campaigns', {'name': 'Table des tables', 'settings': {}, 'confirm': True})
    assert r['status'] == 201, r
    cid = r['body']['id']
    sid = None
    try:
        sid = api(pj, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Soirée test'})['body']['id']
        go(pj, f'#/c/{cid}/generateurs'); pj.wait_for_selector('[data-key="tabs"]', timeout=8000); settle(pj, 400)
        pj.click('[data-a="gen-kind"][data-kind="tables"]'); settle(pj, 600)
        pj.wait_for_selector('[data-key="panel-tables"]', timeout=6000)
        assert 'Mes tables' in pj.inner_text('[data-key="panel-tables"]')
        new_table(pj, 'Météo', 'Pluie fine\nBrouillard épais')
        c = card_of(pj, 'Météo')
        assert 'd2 · 2 résultats' in c.inner_text(), c.inner_text()
        c.locator('[data-a="tbl-roll"]').click(); settle(pj, 300)
        res = card_of(pj, 'Météo').locator('.tbl-result').inner_text()
        assert 'Jet : ' in res and 'sur d2' in res, res
        card_of(pj, 'Météo').locator('[data-a="tbl-feed"]').click(); settle(pj, 600)
        if pj.locator(TOP).count():
            ok(pj)  # confirmation « visible par le groupe », une seule fois par compte
        settle(pj, 600)
        assert card_of(pj, 'Météo').locator('[data-a="tbl-feed"]').is_disabled()
        feed = api(pj, 'GET', f'/api/campaigns/{cid}/sessions/{sid}/feed')['body']['items']
        assert any(str(f.get('body', '')).startswith('Météo : ') for f in feed), feed
        no_overflow(pj, 'tables au téléphone')
        shot(pj, 'tables_mj_fr_390')
    finally:
        if sid:
            api(pj, 'POST', f'/api/campaigns/{cid}/sessions/{sid}/end', {})
        leave(pj, cid)
    clean(pj); assert_clean(pj, 'julien')
    cj.close()


def leave(p, cid):
    """Rend la campagne de test à un autre MJ et en retire julien (les scénarios suivants comptent ses campagnes)."""
    inv = api(p, 'POST', '/api/admin/invites', {'campaignId': cid, 'role': 'gm'})
    assert inv['status'] == 201, inv
    acc = p.evaluate('''async (t) => { const r = await fetch(`/api/invites/${t}/accept`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' },
      body: JSON.stringify({ username: 'mj-tables', password: 'motdepasse-solide', displayName: 'MJ tables' }) }); return r.status; }''', inv['body']['token'])
    assert acc in (200, 201), acc
    me = api(p, 'GET', '/api/me')['body']
    uid = (me.get('user') or me)['id']
    out = api(p, 'POST', f'/api/admin/campaigns/{cid}/members/{uid}/remove', {'confirm': True})
    assert out['status'] == 200, out
