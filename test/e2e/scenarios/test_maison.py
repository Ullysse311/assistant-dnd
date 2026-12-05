# -*- coding: utf-8 -*-
"""Contenu maison (version personnalisée) contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) crée un
sort maison publié et un brouillon depuis Réglages → Campagne, importe un fichier de contenu maison, coche « contenu
maison seulement » pour les sorts ; rémy (joueur, français, téléphone) voit le sort publié dans le compendium avec la
pastille « Maison », pas le brouillon, puis plus aucun sort du SRD. Tout est remis en état à la fin (serveur partagé).
Aucun débordement ; console propre ; captures « maison_* »."""
import json
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'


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


def search(p, cid, q):
    go(p, f'#/c/{cid}/regles'); p.wait_for_selector('#ou-srd-q', timeout=8000); settle(p, 600)
    p.fill('#ou-srd-q', q); settle(p, 800)
    return p.inner_text('[data-key="list"]')


def new_spell(p, name, fr, level, desc, published=True):
    p.click('[data-a="hb-new"]')
    top(p).locator('#f-kind').select_option('sort'); ok(p)
    d = top(p)
    d.locator('#f-n').fill(name); d.locator('#f-fr').fill(fr)
    d.locator('#f-lvl').select_option(str(level))
    d.locator('#f-d').fill(desc)
    if not published:
        d.locator('#f-published').uncheck()
    ok(p)


@test('maison : le MJ crée, importe et réserve les sorts au contenu maison ; le joueur le voit (et pas les brouillons)', real=True)
def t_maison(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    H = f'/api/campaigns/{cid}/homebrew'
    try:
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hb-actions"]', timeout=8000); settle(pn, 500)
        pn.locator('[data-key="hb-actions"]').scroll_into_view_if_needed()
        assert 'Homebrew content (custom version)' in pn.inner_text('#view')
        new_spell(pn, 'Frost Lance', 'Lance de givre', 2, 'A lance of **ice** strikes one creature: 3d8 cold damage.')
        pn.wait_for_selector('[data-key="hbk-sort"]', timeout=6000)
        new_spell(pn, 'Secret Hex', 'Maléfice secret', 1, 'Not ready yet.', published=False)
        lst = pn.inner_text('[data-key="hbk-sort"] + ul')
        assert 'Frost Lance' in lst and 'Secret Hex' in lst and 'Draft' in lst, lst
        no_overflow(pn, 'panneau maison')
        shot(pn, 'maison_reglages_en_1366')
        # import d'un fichier (ajout)
        data = {'format': 'grimoire-homebrew', 'items': [{'kind': 'don', 'data': {'n': 'Swamp Born', 'fr': 'Né des marais', 'd': 'You ignore difficult terrain in swamps.'}},
                                                         {'kind': 'monstre', 'data': {'n': 'Bog Lurker', 'sz': 'Medium', 'ty': 'Monstrosity', 'ac': 13, 'hp': 30, 'cr': '2',
                                                                                     'ab': [14, 12, 14, 6, 10, 6], 'ac_': [['Bite', 'Melee Attack Roll: +4, reach 5 ft. Hit: 7 (1d10 + 2) Piercing damage.']]}}]}
        pn.locator('input[data-a="hb-import"]').set_input_files(files=[{'name': 'maison.json', 'mimeType': 'application/json', 'buffer': json.dumps(data).encode()}])
        d = top(pn)
        assert '2' in d.inner_text()
        ok(pn)
        items = api(pn, 'GET', H)['body']['items']
        assert sorted(x['data']['n'] for x in items) == ['Bog Lurker', 'Frost Lance', 'Secret Hex', 'Swamp Born'], items
        exp = api(pn, 'GET', f'{H}/export')['body']
        assert exp['format'] == 'grimoire-homebrew' and len(exp['items']) == 4, exp
        # rémy (joueur, téléphone) : le sort publié avec la pastille, pas le brouillon
        cs, ps = new_page(b, w=390, h=844, real=True)
        login(ps, 'remy'); settle(ps, 1000)
        txt = search(ps, cid, 'givre')
        assert 'Lance de givre' in txt and 'Maison' in txt, txt
        assert 'Maléfice secret' not in search(ps, cid, 'maléfice')
        search(ps, cid, 'givre')
        ps.locator('.ou-results a', has_text='Lance de givre').first.click()
        ps.wait_for_selector('#ou-det-h', timeout=8000); settle(ps, 600)
        det = ps.inner_text('.ou-entry')
        assert '3d8' in det, det
        no_overflow(ps, 'fiche maison au téléphone')
        shot(ps, 'maison_fiche_fr_390')
        # le MJ réserve les sorts au contenu maison : plus de Boule de feu du SRD
        assert 'Boule de feu' in search(ps, cid, 'boule de feu')
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hb-only"]', timeout=8000); settle(pn, 500)
        pn.locator('[data-key="hb-only"] label:has(input[value="sort"])').click(); settle(pn, 1200)
        assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['homebrewOnly'] == ['sort']
        settle(ps, 800)
        txt = search(ps, cid, 'boule de feu')
        assert 'Boule de feu' not in txt, txt
        assert 'Lance de givre' in search(ps, cid, 'givre')
        clean(ps); assert_clean(ps, 'remy')
        cs.close()
    finally:
        api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'homebrewOnly': []}})
        for x in api(pn, 'GET', H)['body']['items']:
            api(pn, 'DELETE', f"{H}/{x['id']}")
    assert api(pn, 'GET', H)['body']['items'] == []
    clean(pn); assert_clean(pn, 'noah')
    cn.close()
