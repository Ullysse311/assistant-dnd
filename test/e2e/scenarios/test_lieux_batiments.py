# -*- coding: utf-8 -*-
"""4.0 « Lieux : bâtiments générés », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) : Carte → « Generate a place » : auberge moyenne avec cave, étage et cour, lumière vive,
aperçu des trois niveaux, puis « Open in play ». Trois cartes (passages reliés), publiées sous brouillard ; fiche du
lieu, PNJ, repère : privés ou cachés. Les jetons des personnages actifs sont dans la rue, devant l'entrée ; la vision
est allumée. Tobin est posé devant une porte intérieure fermée, un Goblin derrière : julien (français, téléphone 390)
ne le reçoit pas ; noah ouvre la porte depuis la case voisine : le Goblin apparaît chez julien.
Nouvelle génération : noah pose une table dans la rue (palette « Building »), génère de nouveau le bâtiment avec une
autre graine : la table et les liens des escaliers restent, les deux autres niveaux suivent.
Boutique : noah prépare une forge (tout privé) ; son stock est lisible par lui seul, pas par julien.
Téléphone 390 (MJ, tactile) : la feuille tient sans débordement, cibles de 44 px. Captures lieux_* dans test/e2e/shots."""
from lib import test, new_page, login, settle, go, shot, no_overflow

TOP = 'dialog.sheet[open]:not(.out)'
S = 32   # case d'un bâtiment (shared/lieux.js CELL_BATIMENT)


def rle_dec(s):
    out, i = [], 0
    while i < len(s):
        ch = s[i]; i += 1
        j = i
        while j < len(s) and s[j].isdigit():
            j += 1
        out.append(ch * (int(s[i:j]) if j > i else 1))
        i = j
    return ''.join(out)


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def confirm_if_asked(p):
    """Publier au groupe : la confirmation n'est demandée qu'une fois par compte et par appareil."""
    settle(p, 300)
    ok = p.locator(f'{TOP} [data-ok]')
    if ok.count() and p.locator('.lieu-new').count() and ok.last.is_visible():
        ok.last.click()


def stage_click(p, m, c, r):
    # 4.0 (poids-2) : le dessin (moteur chargé à la demande) doit être posé avant de viser une case
    p.wait_for_selector('.ct-pz:not([aria-busy="true"]) svg', timeout=10000)
    loc = p.locator('.ct-pz')
    loc.scroll_into_view_if_needed(); settle(p, 150)
    box = loc.bounding_box()
    p.mouse.click(box['x'] + box['width'] * (c + 0.5) * S / m['width'], box['y'] + box['height'] * (r + 0.5) * S / m['height'])
    settle(p, 350)


def wait_saved(p):
    settle(p, 1300)
    p.wait_for_function("() => { const s = document.querySelector('.ct-status'); return s && !/Saving|Enregistrement|pending|attente/.test(s.textContent); }", timeout=10000)
    settle(p, 300)


def maps_of(p, B, name):
    items = api(p, 'GET', f'{B}/entries?type=map&limit=50&full=1')['body']['items']
    return [m for m in items if m['title'] == name or m['title'].startswith(name + ' · ')]


def interior_doors(d):
    """Portes fermées (« d ») entre deux pièces : [(clé d'arête, case A, case B)]."""
    g = d['grid']; cols, rows = g['cols'], g['rows']
    pl = d['plan']; eh, ev = rle_dec(pl['eh']), rle_dec(pl['ev'])
    rooms = d.get('rooms') or []
    def room(c, r):
        return next((k for k, x in enumerate(rooms) if x['x'] <= c < x['x'] + x['w'] and x['y'] <= r < x['y'] + x['h']), None)
    out = []
    def add(key, a, z):
        # le personnage se tient une case en retrait de la porte (la case devant la porte reste libre pour la choisir)
        back = (2 * a[0] - z[0], 2 * a[1] - z[1])
        ra = room(*a)
        if ra is not None and room(*z) is not None and ra != room(*z) and room(*back) == ra:
            out.append((key, a, z, back))
    for k, ch in enumerate(eh):
        if ch != 'd':
            continue
        c, r = k % cols, k // cols
        if 0 < r < rows:
            add('h%d' % k, (c, r - 1), (c, r)); add('h%d' % k, (c, r), (c, r - 1))
    W = cols + 1
    for k, ch in enumerate(ev):
        if ch != 'd':
            continue
        c, r = k % W, k // W
        if 0 < c < cols:
            add('v%d' % k, (c - 1, r), (c, r)); add('v%d' % k, (c, r), (c - 1, r))
    return out


@test('lieux : le MJ génère une auberge (cave, étage), l’ouvre en jeu ; le joueur ne voit pas derrière une porte fermée ; nouvelle génération qui garde une retouche ; stock réservé au MJ', real=True)
def t_lieux_batiments(b):
    st = {'ctxs': []}
    try:
        _lieux(b, st)
    finally:
        pn, B = st.get('pn'), st.get('B')
        if pn and B:
            for eid in st.get('created', []):
                try:
                    api(pn, 'DELETE', f'{B}/entries/{eid}')
                except Exception:
                    pass
        for c in st['ctxs']:
            c.close()


def _lieux(b, st):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    st['ctxs'].append(cn); st['pn'] = pn
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = st['B'] = f'/api/campaigns/{cid}'
    st['created'] = []

    # ---- la feuille « Generate a place »
    go(pn, f'#/c/{cid}/carte')
    pn.wait_for_selector('[data-a="lieu-new"]', timeout=10000)
    pn.click('[data-a="lieu-new"]')
    pn.wait_for_selector(f'{TOP} .lieu-prev svg', timeout=8000); settle(pn, 300)
    pn.select_option('#lieu-var', 'auberge'); settle(pn, 400)
    pn.fill('#lieu-seed', 'auberge-e2e'); settle(pn, 600)
    for k in ('cave', 'etage', 'cour'):
        assert pn.locator(f'input[name="lo-{k}"]').is_checked(), k
    assert pn.locator('input[name="lniv"]').count() == 3, 'cave, rez-de-chaussée, étage'
    name = pn.input_value('#lieu-nom')
    assert name.startswith('The '), name
    assert 'Bill of fare: 7 items at SRD 5.2.1 prices' in pn.inner_text('[data-lieu-contenu]')
    pn.click('label:has(input[name="lniv"][value="-1"])'); settle(pn, 300)
    assert pn.locator(f'{TOP} .lieu-prev .bt-mur').count() >= 1
    pn.click('label:has(input[name="lamb"][value="bright"])'); settle(pn, 100)
    no_overflow(pn, 'feuille lieu 1366')
    shot(pn, 'lieux_feuille_en_1366')
    clean(pn); assert not pn.errors, pn.errors

    # ---- « Open in play »
    pn.click('[data-lieu-open]')
    confirm_if_asked(pn)
    pn.wait_for_function("() => !document.querySelector('.lieu-new')", timeout=20000)
    pn.wait_for_selector('.pl-floors', timeout=10000); settle(pn, 800)
    maps = maps_of(pn, B, name)
    assert len(maps) == 3, [m['title'] for m in maps]
    st['created'] += [m['id'] for m in maps]
    by_n = {m['data']['plan']['etage']['n']: m for m in maps}
    assert sorted(by_n) == [-1, 0, 1]
    for m in maps:
        assert m['visibility'] == 'group' and m['data']['fog']['on'], m['title']
        assert m['data']['plan']['etage']['bat'] == 'taverne'
        assert m['data']['gen']['type'] == 'building' and m['data']['gen']['seed'] == 'auberge-e2e'
    links = {it['id']: it.get('to') for it in by_n[0]['data']['plan']['items'] if it['id'].startswith('vers')}
    assert links == {'vers-1': by_n[-1]['id'], 'vers1': by_n[1]['id']}, links
    rdc = by_n[0]
    # fiche du lieu, PNJ : privés ; repère du lieu : caché aux joueurs
    places = [e for e in api(pn, 'GET', f'{B}/entries?type=place&limit=50&full=1')['body']['items'] if e['title'] == name]
    assert len(places) == 1 and places[0]['visibility'] == 'private', places
    place = places[0]; st['created'].append(place['id'])
    assert f"[[entry:{rdc['id']}|" in place['body'] and '4 CP' in place['body'] and 'Creative Commons' in place['body'], place['body'][:400]
    npcs = [e for e in api(pn, 'GET', f'{B}/entries?type=npc&limit=100&full=1')['body']['items'] if f"[[entry:{place['id']}|" in (e.get('body') or '')]
    assert len(npcs) == 3 and all(e['visibility'] == 'private' for e in npcs), [(e['title'], e['visibility']) for e in npcs]
    st['created'] += [e['id'] for e in npcs]
    pins = api(pn, 'GET', f"{B}/entries?type=pin&parent={rdc['id']}&limit=50&full=1")['body']['items']
    assert len(pins) == 1 and pins[0]['visibility'] == 'gm' and pins[0]['data']['entryId'] == place['id'], pins
    # plateau : jetons des personnages dans la rue, vision allumée en lumière vive
    bd = api(pn, 'GET', f"{B}/entries/{rdc['id']}/board")['body']['board']
    pcs = [t for t in bd['tokens'] if t['k'] == 'pc']
    assert len(pcs) >= 2 and any(t['name'].startswith('Tobin') for t in pcs), bd['tokens']
    assert bd['vision']['on'] and bd['vision']['reveal'] and bd['vision']['ambient'] == 'bright', bd['vision']
    shot(pn, 'lieux_jeu_mj_en_1366')
    clean(pn); assert not pn.errors, pn.errors

    # ---- une porte intérieure fermée : Tobin devant, un Goblin derrière
    cj, pj = new_page(b, w=390, h=844, real=True)
    st['ctxs'].append(cj)
    login(pj, 'julien'); settle(pj, 400)
    tob = next(t for t in pcs if t['name'].startswith('Tobin'))
    others = [t['id'] for t in pcs if t['id'] != tob['id']]
    if others:   # les autres personnages restent dans la rue : seul Tobin regarde
        api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'remove', 'ids': others})
    chosen = None
    for key, a, z, back in interior_doors(rdc['data']):
        r = api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'move', 'id': tob['id'], 'x': (back[0] + 0.5) * S, 'y': (back[1] + 0.5) * S})
        assert r['status'] == 200, r
        gob = {'id': 'gob', 'k': 'monster', 'name': 'Goblin', 'size': 'M', 'x': (z[0] + 0.5) * S, 'y': (z[1] + 0.5) * S}
        api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'remove', 'ids': ['gob']})
        api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'add', 'tokens': [gob]})
        seen = api(pj, 'GET', f"{B}/entries/{rdc['id']}/board")['body']
        if 'Goblin' not in str(seen):
            chosen = (key, a, z, back)
            break
    assert chosen, 'une porte intérieure fermée cache le Goblin'
    key, a, z, back = chosen
    go(pj, f"#/c/{cid}/carte/{rdc['id']}")
    pj.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pj, 700)
    assert pj.locator('.bt-mur').count() >= 1 and pj.locator('.ct-tok').count() == 1
    assert pj.locator('[data-a="pl-door"]').count() == 0
    no_overflow(pj, 'lieu joueur 390')
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'lieux_joueur_porte_fermee_fr_390')

    # ---- noah choisit la case devant la porte (entre Tobin et la porte) et l'ouvre en direct
    go(pn, f"#/c/{cid}/carte/{rdc['id']}")
    # 4.0 (poids-2) : le moteur de dessin arrive un instant après l'écran ; un clic sur le cadre vide ne vise aucune case
    pn.wait_for_selector('.ct-pz:not([aria-busy="true"])', timeout=10000); settle(pn, 600)
    # 4.0 (finitions-3) : « Ouvrir en jeu » a déjà mené à cette adresse (rien ne se recharge) : le plateau du MJ doit
    # montrer l'état posé plus haut par l'API (Tobin seul devant la porte, le Goblin derrière) avant que l'on vise la case
    pn.wait_for_function("(n) => document.querySelectorAll('#view .ct-tok').length === n", arg=2, timeout=10000); settle(pn, 300)
    front = a[1] * rdc['data']['grid']['cols'] + a[0]
    stage_click(pn, rdc['data'], *a)
    sel = f'[data-key="pl-doors-{front}"] [data-a="pl-door"]'
    pn.wait_for_selector(sel, timeout=5000)
    shot(pn, 'lieux_porte_mj_en_1366')
    pn.locator(sel).first.click(); settle(pn, 900)
    assert api(pn, 'GET', f"{B}/entries/{rdc['id']}/board")['body']['board'].get('doors', {}).get(key) == 'o'
    pj.wait_for_function("() => document.querySelectorAll('.ct-tok').length === 2", timeout=8000)
    assert 'Goblin' in str(api(pj, 'GET', f"{B}/entries/{rdc['id']}/board")['body'])
    shot(pj, 'lieux_joueur_porte_ouverte_fr_390')
    clean(pj); assert not pj.errors, pj.errors

    # ---- nouvelle génération qui garde une retouche (une table dans la rue)
    g = rdc['data']['grid']
    tc, tr = g['cols'] // 2, g['rows'] - 2
    pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 500)
    pn.click('label:has(input[name="ct-pal"][value="plan"])'); settle(pn, 400)
    pn.click('[data-a="ct-tool"][data-t="p-item"]'); settle(pn, 300)
    stage_click(pn, rdc['data'], tc, tr)
    wait_saved(pn)
    cur = api(pn, 'GET', f"{B}/entries/{rdc['id']}")['body']['data']['plan']
    mine = [it for it in cur['items'] if it['c'] == tc and it['r'] == tr and it['t'] == 'table']
    assert mine, [it for it in cur['items'] if it['r'] >= tr - 1]
    pn.click('[data-a="ct-regen"]')
    pn.wait_for_selector(f'{TOP} .lieu-prev svg', timeout=6000)
    assert '3 levels' in pn.inner_text(TOP) or 'levels are regenerated' in pn.inner_text(TOP)
    pn.fill(f'{TOP} [name="lseed"]', 'autre-graine'); settle(pn, 500)
    shot(pn, 'lieux_regen_en_1366')
    pn.click(f'{TOP} [data-ok]')
    pn.wait_for_selector('.toast', timeout=8000)
    wait_saved(pn)
    after = maps_of(pn, B, name)
    by_n2 = {m['data']['plan']['etage']['n']: m for m in after}
    assert all(m['data']['gen']['seed'] == 'autre-graine' for m in after), [(m['title'], m['data']['gen']['seed']) for m in after]
    items = by_n2[0]['data']['plan']['items']
    assert any(it['c'] == tc and it['r'] == tr and it['t'] == 'table' for it in items), 'la table posée à la main reste'
    assert {it['id']: it.get('to') for it in items if it['id'].startswith('vers')} == links, 'les escaliers mènent toujours aux mêmes cartes'
    assert by_n2[-1]['data']['plan']['items'] != by_n[-1]['data']['plan']['items'], 'la cave suit la nouvelle graine'
    pn.click('[data-a="ct-mode"][data-m=""]'); settle(pn, 400)
    clean(pn); assert not pn.errors, pn.errors

    # ---- une forge préparée : stock réservé au MJ
    pn.click('[data-a="lieu-new"]')
    pn.wait_for_selector(f'{TOP} .lieu-prev svg', timeout=8000)
    pn.click('label:has(input[name="ltype"][value="boutique"])'); settle(pn, 300)
    pn.select_option('#lieu-var', 'forge'); settle(pn, 400)
    assert 'Stock rolled on creation' in pn.inner_text('[data-lieu-contenu]')
    shop_name = pn.input_value('#lieu-nom')
    pn.click('[data-lieu-prep]')
    pn.wait_for_function("() => !document.querySelector('.lieu-new')", timeout=20000); settle(pn, 600)
    shops = [e for e in api(pn, 'GET', f'{B}/entries?type=shop&limit=100&full=1')['body']['items'] if e['title'] == shop_name]
    assert len(shops) == 1 and shops[0]['visibility'] == 'private' and len(shops[0]['data']['lines']) >= 3, shops
    shop = shops[0]; st['created'].append(shop['id'])
    assert shop['data']['kind'] == 'smith'
    forge = maps_of(pn, B, shop_name)
    assert forge and all(m['visibility'] == 'private' for m in forge)
    st['created'] += [m['id'] for m in forge]
    fplace = [e for e in api(pn, 'GET', f'{B}/entries?type=place&limit=50&full=1')['body']['items'] if e['title'] == shop_name][0]
    st['created'].append(fplace['id'])
    assert f"[[entry:{shop['id']}|" in fplace['body']
    assert shop_name not in str(api(pj, 'GET', f'{B}/entries?type=shop&limit=100')['body'])
    assert api(pj, 'GET', f"{B}/entries/{shop['id']}")['status'] in (403, 404)
    assert shop_name not in str(api(pj, 'GET', f'{B}/entries?type=map&limit=50')['body'])
    pj.errors[:] = [e for e in pj.errors if 'status of 403' not in e and 'status of 404' not in e]
    clean(pn); assert not pn.errors, pn.errors

    # ---- MJ sur téléphone tactile : la feuille tient en 390 px, cibles de 44 px
    ct, pt = new_page(b, w=390, h=844, real=True, lang='en', touch=True)
    st['ctxs'].append(ct)
    login(pt, 'noah'); settle(pt, 400)
    go(pt, f'#/c/{cid}/carte')
    pt.wait_for_selector('[data-a="lieu-new"]', timeout=10000)
    pt.click('[data-a="lieu-new"]')
    pt.wait_for_selector(f'{TOP} .lieu-prev svg', timeout=8000); settle(pt, 400)
    no_overflow(pt, 'feuille lieu 390')
    small = pt.evaluate('''(sel) => Array.from(document.querySelectorAll(sel + ' button, ' + sel + ' .seg label, ' + sel + ' select, ' + sel + ' input:not([type=radio]):not([type=checkbox])'))
      .filter((e) => e.offsetParent !== null).map((e) => e.getBoundingClientRect()).filter((r) => r.height < 43.5).length''', TOP)
    assert small == 0, f'{small} cibles de moins de 44 px'
    shot(pt, 'lieux_feuille_en_390')
    clean(pt); assert not pt.errors, pt.errors
