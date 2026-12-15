# -*- coding: utf-8 -*-
"""4.3 (plans-peuples) : les plans qui se remplissent seuls, contre le VRAI serveur (run.py --real).
Noah (MJ) en français au téléphone (390 px) : depuis « Salles et pièges » d'un donjon sous brouillard, « Peupler ce
donjon » (crypte, graine fixée, textes en français), brouillon relu (monstres changés, salle retirée), « Ouvrir en jeu »
(fiches, rencontres privées, pièges à jeton caché) ; julien ne voit ni le brouillon ni les fiches. Zone d'une salle
réglée (brouillard, rencontre) : le jeton de Tobin y entre, la salle se révèle et la rencontre part, une fois. Puis Noah
en anglais sur PC (1366 px) : « Remplir les Marches » sur une carte de région, trois lieux posés en repères cachés (rumeur,
secret) ; aucun mot français hors des noms saisis. Débordement, contraste AA et cibles de 44 px vérifiés."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Salle|Peupler|Tirer|Rencontre)\b')
TOP = 'dialog.sheet[open]:not(.out)'
COLS, ROWS, S = 20, 12, 40
ROOMS = [{'x': 1, 'y': 1, 'w': 4, 'h': 3}, {'x': 8, 'y': 1, 'w': 4, 'h': 3}, {'x': 15, 'y': 1, 'w': 4, 'h': 4},
         {'x': 1, 'y': 7, 'w': 5, 'h': 4}, {'x': 9, 'y': 7, 'w': 4, 'h': 4}]
HALLS = [(5, 2), (6, 2), (7, 2), (12, 2), (13, 2), (14, 2), (2, 4), (2, 5), (2, 6), (6, 8), (7, 8), (8, 8)]


def plan():
    g = [['#'] * COLS for _ in range(ROWS)]
    for r in ROOMS:
        for y in range(r['y'], r['y'] + r['h']):
            for x in range(r['x'], r['x'] + r['w']):
                g[y][x] = '.'
    for x, y in HALLS:
        g[y][x] = '.'
    g[2][2] = '>'
    return ''.join(''.join(row) for row in g)


def rle(s):
    out, i = [], 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out.append(s[i] + (str(j - i) if j - i > 1 else ''))
        i = j
    return ''.join(out)


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'status of 403' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click()
    settle(p, 500)


def small_targets(p, sel):
    """Boutons, liens-boutons et cases à cocher visibles de moins de 44 px de haut."""
    return p.evaluate('''(sel) => [...document.querySelectorAll(sel + ' .btn, ' + sel + ' label.check, ' + sel + ' select, ' + sel + ' input[type=text]')]
      .filter((e) => e.offsetParent !== null).map((e) => [e.textContent.trim().slice(0, 30) || e.id, Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44)''', sel)


def at(i):
    return {'x': (i % COLS + 0.5) * S, 'y': (i // COLS + 0.5) * S}


@test('plans peuplés : peupler un donjon, relire, ouvrir en jeu ; zone qui réagit ; remplir les Marches (MJ seulement)', real=True)
def t_peuplement(b):
    cn, pn = new_page(b, w=390, h=844, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    pn.evaluate("window.__GDG.i18n.setLang('fr')"); settle(pn, 500)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    ct = None
    try:
        m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Crypte des essais', 'visibility': 'group', 'data': {
            'grid': {'kind': 'square', 'cols': COLS, 'rows': ROWS, 'cell': S, 'ox': 0, 'oy': 0, 'cells': rle(plan())},
            'fog': {'on': True, 'rev': f'h{COLS * ROWS}'}, 'rooms': ROOMS, 'width': COLS * S, 'height': ROWS * S}})
        assert m['status'] == 201, m
        mid = m['body']['id']
        # ---------------------------------------------------------------- téléphone, MJ en français
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('[data-key="dj"] a[href*="/peuplement/"]', timeout=10000); settle(pn, 300)
        pn.click('[data-key="dj"] a[href*="/peuplement/"]')
        pn.wait_for_selector('.view-peuplement [data-key="pp-draw"]', timeout=10000); settle(pn, 300)
        assert 'Aucun brouillon' in pn.inner_text('#view')
        pn.select_option('#pp-milieu', 'crypte')
        pn.select_option('#pp-lang', 'fr')
        pn.fill('#pp-seed', 'essai1')
        pn.click('[data-a="pp-draw"]')
        pn.wait_for_selector('[data-key="pp-rooms"] [data-key="pps-4"]', timeout=10000); settle(pn, 400)
        d = api(pn, 'GET', f'{B}/entries/{mid}/peuplement')['body']
        br = d['brouillon']
        assert br['graine'] == 'essai1' and br['milieu'] == 'crypte' and len(br['salles']) == 5, br
        assert br['salles'][0]['role'] == 'entree' and any(s.get('rencontre') for s in br['salles']), br['salles']
        view = pn.inner_text('#view')
        assert br['nom'] in view and br['salles'][1]['nom'] in view and br['salles'][1]['lire'][:30] in view
        no_overflow(pn, 'brouillon 390')
        assert not low_contrast(pn, '.view-peuplement'), low_contrast(pn, '.view-peuplement')
        assert not small_targets(pn, '.view-peuplement'), small_targets(pn, '.view-peuplement')
        shot(pn, 'peuplement_brouillon_390_fr')
        # julien : ni le brouillon, ni l'écran
        assert api(pj, 'GET', f'{B}/entries/{mid}/peuplement')['status'] == 403
        je = api(pj, 'GET', f'{B}/entries/{mid}')['body']
        assert 'dungeon' not in je['data'] and 'rooms' not in je['data'] and br['salles'][1]['nom'] not in str(je), je['data'].keys()
        # changer les monstres de la deuxième salle (premier monstre de la liste du milieu, deux fois)
        pn.locator('[data-key="pps-1"] [data-a="pp-change"]').click()
        sh = top(pn)
        choix = d['pool'][0]['id']
        sh.locator('[name="m0"]').select_option(choix)
        sh.locator('[name="c0"]').fill('2')
        sh.locator('[name="m1"]').select_option('')
        no_overflow(pn, 'monstres 390')
        shot(pn, 'peuplement_monstres_390_fr')
        ok(pn)
        pn.wait_for_function("document.querySelector('#toasts')?.textContent.includes('Salle mise à jour')", timeout=6000)
        s1 = api(pn, 'GET', f'{B}/entries/{mid}/peuplement')['body']['brouillon']['salles'][1]
        assert [(x['srd'], x['count']) for x in s1['rencontre']['lignes']] == [(choix, 2)], s1['rencontre']
        # retirer la troisième salle : nouveau tour, mêmes textes
        nom2 = br['salles'][2]['nom']
        pn.locator('[data-key="pps-2"] [data-a="pp-reroll"]').click(); settle(pn, 600)
        s2 = api(pn, 'GET', f'{B}/entries/{mid}/peuplement')['body']['brouillon']['salles'][2]
        assert s2['tour'] == 1 and s2['nom'] == nom2, s2
        # ouvrir en jeu
        pn.locator('[data-a="pp-commit"]').click()
        ok(pn)
        pn.wait_for_function("document.querySelector('#toasts')?.textContent.includes('Ouvert en jeu')", timeout=8000); settle(pn, 400)
        e = api(pn, 'GET', f'{B}/entries/{mid}')['body']
        rooms = e['data']['rooms']
        assert all(r.get('id') and r.get('name') and r.get('read') for r in rooms), rooms
        assert rooms[1]['enc'], rooms[1]
        enc = api(pn, 'GET', f'{B}/entries/{rooms[1]["enc"]}')['body']
        assert enc['visibility'] == 'private' and enc['data']['monsters'][0]['srd'] == choix, enc
        assert api(pj, 'GET', f'{B}/entries/{rooms[1]["enc"]}')['status'] == 404
        pj.errors[:] = [x for x in pj.errors if 'status of 404' not in x]  # le refus attendu ci-dessus
        je = api(pj, 'GET', f'{B}/entries/{mid}')['body']
        assert 'rooms' not in je['data'] and rooms[1]['name'] not in str(je)
        jb = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']['board']
        assert not [t for t in jb['tokens'] if t['k'] == 'trap'], 'pièges cachés aux joueurs'
        # zone de la deuxième salle : brouillard et rencontre
        pn.wait_for_selector(f'[data-key="ppz-{rooms[1]["id"]}"] [data-a="pp-zone"]', timeout=8000)
        pn.locator(f'[data-key="ppz-{rooms[1]["id"]}"] [data-a="pp-zone"]').click()
        sh = top(pn)
        assert sh.locator('[name="rev"]').is_checked() and sh.locator('[name="enc"]').is_checked()
        no_overflow(pn, 'zone 390')
        shot(pn, 'peuplement_zone_390_fr')
        ok(pn)
        pn.wait_for_selector(f'[data-key="ppz-{rooms[1]["id"]}"] .pill', timeout=6000)
        assert 'Armée' in pn.inner_text(f'[data-key="ppz-{rooms[1]["id"]}"]')
        # le jeton de Tobin entre dans la salle : brouillard levé, rencontre lancée
        tobin = next(c['id'] for c in api(pj, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': [{'id': 'ttob', 'k': 'pc', 'name': 'Tobin', 'charId': tobin, **at(2 * COLS + 2), 'size': 'M'}]})
        mv = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'move', 'id': 'ttob', **at(2 * COLS + 9)})
        assert mv['status'] == 200, mv
        pn.wait_for_function(f"""async () => {{ const r = await fetch('{B}/combat', {{ credentials: 'same-origin', headers: {{ 'X-Grimoire': '1' }} }}); return !!(await r.json()).current; }}""", timeout=8000)
        e = api(pn, 'GET', f'{B}/entries/{mid}')['body']
        assert e['data']['fog']['rev'] != f'h{COLS * ROWS}', 'salle révélée'
        go(pn, f'#/c/{cid}/carte/{mid}'); settle(pn, 300)
        go(pn, f'#/c/{cid}/peuplement/{mid}')
        pn.wait_for_selector(f'[data-key="ppz-{rooms[1]["id"]}"] [data-a="pp-zone-rearm"]', timeout=8000); settle(pn, 300)
        assert 'Déclenchée' in pn.inner_text(f'[data-key="ppz-{rooms[1]["id"]}"]')
        pn.locator('[data-key="pp-zones"]').scroll_into_view_if_needed(); settle(pn, 200)
        no_overflow(pn, 'zones 390')
        assert not low_contrast(pn, '.view-peuplement'), low_contrast(pn, '.view-peuplement')
        shot(pn, 'peuplement_zones_390_fr')
        cur = api(pn, 'GET', f'{B}/combat')['body']['current']
        assert api(pn, 'POST', f'{B}/combats/{cur["id"]}/ops', {'action': 'end', 'args': {}})['status'] == 200
        # ---------------------------------------------------------------- PC, MJ en anglais : remplir les Marches
        r = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Western Marches', 'visibility': 'group', 'data': {
            'grid': {'kind': 'hex', 'cols': 10, 'rows': 8, 'cell': 40, 'orient': 'flat', 'ox': 0, 'oy': 0, 'cells': 'p20f20h20m10s10', 'feat': 'a80'},
            'fog': {'on': True, 'rev': 'h80'}, 'width': 640, 'height': 560}})
        assert r['status'] == 201, r
        rid = r['body']['id']
        ct, pc = new_page(b, w=1366, h=900, real=True, lang='en')
        login(pc, 'noah')
        pc.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pc, 400)
        pc.evaluate("window.__GDG.i18n.setLang('en')"); settle(pc, 400)
        go(pc, f'#/c/{cid}/carte/{rid}')
        pc.wait_for_selector('a[href*="/peuplement/"]', timeout=10000); settle(pc, 300)
        pc.click('a[href*="/peuplement/"]')
        pc.wait_for_selector('.view-peuplement [data-key="pp-mform"]', timeout=10000); settle(pc, 300)
        pc.select_option('#pp-nombre', '4')
        pc.select_option('#pp-lang', 'en')
        pc.fill('#pp-seed', 'marches1')
        pc.click('[data-a="pp-propose"]')
        pc.wait_for_selector('[data-key="pp-mlist"] [data-a="pp-pick"]', timeout=10000); settle(pc, 300)
        assert pc.locator('[data-a="pp-pick"]').count() == 4
        pc.locator('[data-a="pp-pick"]').nth(3).uncheck(); settle(pc, 300)
        assert '3' in pc.inner_text('[data-a="pp-accept"]')
        text = pc.inner_text('#view')
        left = sorted(set(text[max(0, x.start() - 20):x.end() + 20] for x in FRENCH.finditer(text)))
        left = [x for x in left if not any(k in x for k in ('Mages de Toulouse',))]
        assert not left, left
        no_overflow(pc, 'marches 1366')
        assert not low_contrast(pc, '.view-peuplement'), low_contrast(pc, '.view-peuplement')
        assert not small_targets(pc, '.view-peuplement'), small_targets(pc, '.view-peuplement')
        shot(pc, 'peuplement_marches_1366_en')
        pc.click('[data-a="pp-accept"]')
        pc.wait_for_function("document.querySelector('#toasts')?.textContent.includes('hidden from players')", timeout=8000)
        pins = api(pc, 'GET', f'{B}/entries?type=pin&parent={rid}')['body']['items']
        assert len(pins) == 3 and all(x['visibility'] == 'gm' for x in pins), pins
        assert not api(pj, 'GET', f'{B}/entries?type=pin&parent={rid}')['body']['items'], 'repères cachés aux joueurs'
        poses = {x['id'] for x in pins}
        rumeurs = {x['id'] for x in api(pc, 'GET', f'{B}/entries?type=rumor,note,encounter&withChildren=1&limit=200')['body']['items'] if x.get('parent_id', x.get('parentId')) in poses}
        assert len(rumeurs) >= 6, rumeurs  # par lieu : note secrète et rumeur (et rencontre s'il y a des habitants)
        vues = {x['id'] for x in api(pj, 'GET', f'{B}/entries?type=rumor,note,encounter&withChildren=1&limit=200')['body']['items']}
        assert not (rumeurs & vues), 'secrets, rumeurs et rencontres des lieux gardés par le MJ'
        # le brouillon en anglais au PC : textes anglais
        go(pc, f'#/c/{cid}/peuplement/{mid}')
        pc.wait_for_selector('.view-peuplement [data-key="pp-zones"]', timeout=10000); settle(pc, 300)
        pc.select_option('#pp-lang', 'en')
        pc.fill('#pp-seed', 'essai2')
        pc.click('[data-a="pp-draw"]')
        pc.wait_for_selector('[data-key="pp-rooms"] [data-key="pps-4"]', timeout=10000); settle(pc, 300)
        # les salles déjà remplies sont gardées : leurs noms (français, saisis par le tirage d'avant) restent à l'écart
        text = pc.inner_text('[data-key="pp-draw"]') + pc.inner_text('[data-key="pp-draft"] .row')
        left = [x.group(0) for x in FRENCH.finditer(text)]
        assert not left, left
        no_overflow(pc, 'brouillon 1366')
        shot(pc, 'peuplement_brouillon_1366_en')
        api(pc, 'POST', f'{B}/entries/{mid}/peuplement', {'op': 'abandonner'})
        for p in (pn, pj, pc):
            clean(p)
        assert_clean(pn, 'noah 390'); assert_clean(pj, 'julien'); assert_clean(pc, 'noah 1366')
    finally:
        cn.close(); cj.close()
        if ct:
            ct.close()
