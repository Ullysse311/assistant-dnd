# -*- coding: utf-8 -*-
"""4.0 (chantier lieux-chateau) « Lieux : château », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) : Carte → « Generate a place » : château moyen (souterrains, étage et sommet du donjon,
douves), aperçu des quatre niveaux, contenu (garnison, salles notables), puis « Open in play ». Quatre cartes reliées
(escaliers du donjon, des tours, du corps de garde ; trappe cachée du passage secret), publiées sous brouillard ; fiche
du château (garnison, salles notables liées à leur niveau, attribution du SRD 5.2.1), seigneur, capitaine et intendant
(profil suggéré), suggestions dans la fiche des salles : tout privé au MJ. Les jetons du groupe attendent devant la
porte, vision allumée. julien (français, téléphone 390) : Tobin devant une porte fermée, un Goblin derrière : il ne le
reçoit pas ; dans les souterrains, Tobin au pied du passage secret, un Goblin derrière la porte secrète : il ne le
reçoit pas et la porte secrète n'est pas dessinée chez lui (elle l'est chez le MJ). Écran de table 1920 × 1080.
Captures chateau_* dans test/e2e/shots. Filtre : « lieux-chateau »."""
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


def maps_of(p, B, name):
    items = api(p, 'GET', f'{B}/entries?type=map&limit=50&full=1')['body']['items']
    return [m for m in items if m['title'] == name or m['title'].startswith(name + ' · ')]


def doors(d, codes, cells_ok=None):
    """Portes (codes) entre deux cases de pièces : [(clé, case côté A, case côté B, case en retrait côté A)]."""
    g = d['grid']; cols, rows = g['cols'], g['rows']
    pl = d['plan']; eh, ev = rle_dec(pl['eh']), rle_dec(pl['ev'])
    cells = rle_dec(g['cells'])
    rooms = d.get('rooms') or []

    def room(c, r):
        if not (0 <= c < cols and 0 <= r < rows) or cells[r * cols + c] == '#':
            return None
        return next((k for k, x in enumerate(rooms) if x['x'] <= c < x['x'] + x['w'] and x['y'] <= r < x['y'] + x['h']), None)
    out = []

    def add(key, a, z):
        back = (2 * a[0] - z[0], 2 * a[1] - z[1])
        ra = room(*a)
        if ra is not None and room(*z) is not None and ra != room(*z) and room(*back) == ra and (not cells_ok or cells_ok(a, z)):
            out.append((key, a, z, back))
    for k, ch in enumerate(eh):
        if ch in codes:
            c, r = k % cols, k // cols
            if 0 < r < rows:
                add('h%d' % k, (c, r - 1), (c, r)); add('h%d' % k, (c, r), (c, r - 1))
    W = cols + 1
    for k, ch in enumerate(ev):
        if ch in codes:
            c, r = k % W, k // W
            if 0 < c < cols:
                add('v%d' % k, (c - 1, r), (c, r)); add('v%d' % k, (c, r), (c - 1, r))
    return out


def goblin_cache(pn, pj, B, mid, tob, cands):
    """Tobin en retrait d'une porte, un Goblin juste derrière : la première porte qui le cache au joueur."""
    for key, a, z, back in cands:
        r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'move', 'id': tob, 'x': (back[0] + 0.5) * S, 'y': (back[1] + 0.5) * S})
        assert r['status'] == 200, r
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'remove', 'ids': ['gob']})
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': [{'id': 'gob', 'k': 'monster', 'name': 'Goblin', 'size': 'M', 'x': (z[0] + 0.5) * S, 'y': (z[1] + 0.5) * S}]})
        if 'Goblin' not in str(api(pj, 'GET', f'{B}/entries/{mid}/board')['body']):
            return (key, a, z, back)
    return None


@test('lieux-chateau : le MJ génère un château (souterrains, étage, sommet), l’ouvre en jeu ; le joueur ne voit ni derrière une porte fermée ni le passage secret ; tout le brouillon reste au MJ', real=True)
def t_lieux_chateau(b):
    st = {'ctxs': []}
    try:
        _chateau(b, st)
    finally:
        pn, B = st.get('pn'), st.get('B')
        if pn and B:
            if st.get('tv'):
                api(pn, 'DELETE', f"{B}/display-tokens/{st['tv']}")
            for eid in st.get('created', []):
                try:
                    api(pn, 'DELETE', f'{B}/entries/{eid}')
                except Exception:
                    pass
        for c in st['ctxs']:
            c.close()


def _chateau(b, st):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    st['ctxs'].append(cn); st['pn'] = pn
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = st['B'] = f'/api/campaigns/{cid}'
    st['created'] = []

    # ---- la feuille « Generate a place » : un château moyen, tous ses niveaux
    go(pn, f'#/c/{cid}/carte')
    pn.wait_for_selector('[data-a="lieu-new"]', timeout=10000)
    pn.click('[data-a="lieu-new"]')
    pn.wait_for_selector(f'{TOP} .lieu-prev svg', timeout=8000); settle(pn, 300)
    pn.click('label:has(input[name="ltype"][value="chateau"])'); settle(pn, 500)
    pn.select_option('#lieu-var', 'chateau'); settle(pn, 500)
    pn.fill('#lieu-seed', 'chateau-e2e'); settle(pn, 800)
    for k in ('cave', 'etage', 'cour'):
        assert pn.locator(f'input[name="lo-{k}"]').is_checked(), k
    assert 'Undercroft' in pn.inner_text('.lieu-opts') and 'Moat and drawbridge' in pn.inner_text('.lieu-opts')
    assert pn.locator('input[name="lniv"]').count() == 4, 'souterrains, rez-de-chaussée, étage, sommet du donjon'
    name = pn.input_value('#lieu-nom')
    assert 'Castle' in name, name
    contenu = pn.inner_text('[data-lieu-contenu]')
    assert 'Garrison: 20 SRD 5.2.1 creatures' in contenu and 'notable rooms' in contenu, contenu
    assert pn.locator(f'{TOP} .lieu-prev .bt-merlon').count() >= 1, 'créneaux dans l’aperçu'
    pn.click('label:has(input[name="lniv"][value="1"])'); settle(pn, 400)
    assert pn.locator(f'{TOP} .lieu-prev .bt-toit').count() >= 1, 'toits vus d’en haut à l’étage'
    pn.click('label:has(input[name="lniv"][value="0"])'); settle(pn, 400)
    pn.click('label:has(input[name="lamb"][value="bright"])'); settle(pn, 100)
    no_overflow(pn, 'feuille château 1366')
    shot(pn, 'chateau_feuille_en_1366')
    clean(pn); assert not pn.errors, pn.errors

    # ---- « Open in play »
    pn.click('[data-lieu-open]')
    confirm_if_asked(pn)
    pn.wait_for_function("() => !document.querySelector('.lieu-new')", timeout=30000)
    pn.wait_for_selector('.pl-floors', timeout=10000); settle(pn, 900)
    maps = maps_of(pn, B, name)
    st['created'] += [m['id'] for m in maps]
    by_n = {m['data']['plan']['etage']['n']: m for m in maps}
    assert sorted(by_n) == [-1, 0, 1, 2], [m['title'] for m in maps]
    for m in maps:
        assert m['visibility'] == 'group' and m['data']['fog']['on'], m['title']
        assert m['data']['plan']['etage']['bat'] == 'chateau' and len(m['data']['plan']['etage']['enc']) == 4
        assert m['data']['gen']['type'] == 'building' and m['data']['gen']['bt'] == 'chateau' and m['data']['gen']['seed'] == 'chateau-e2e'
    # chaque escalier, échelle ou trappe mène à la carte de son niveau
    for n, m in by_n.items():
        for it in m['data']['plan']['items']:
            if it['id'].startswith('vers'):
                cible = int(it['id'][4:].rstrip('abcdefg'))
                assert it.get('to') == by_n[cible]['id'], (n, it['id'], it.get('to'))
    rdc = by_n[0]
    assert any(it['t'] == 'herse' for it in rdc['data']['plan']['items'])
    # suggestions dans la fiche des salles (données du MJ, jamais projetées aux joueurs)
    notes = [r['note'] for m in maps for r in (m['data'].get('rooms') or []) if r.get('note')]
    assert notes and all(('Encounter:' in x or 'Trap:' in x) for x in notes), notes[:3]
    # fiche du château, PNJ : privés ; repère : caché
    places = [e for e in api(pn, 'GET', f'{B}/entries?type=place&limit=50&full=1')['body']['items'] if e['title'] == name]
    assert len(places) == 1 and places[0]['visibility'] == 'private', places
    place = places[0]; st['created'].append(place['id'])
    body = place['body']
    assert '## Garrison' in body and '## Notable rooms' in body and 'Creative Commons' in body, body[:600]
    assert f"[[entry:{by_n[-1]['id']}|" in body, 'une salle notable des souterrains liée à sa carte'
    npcs = [e for e in api(pn, 'GET', f'{B}/entries?type=npc&limit=100&full=1')['body']['items'] if f"[[entry:{place['id']}|" in (e.get('body') or '')]
    assert len(npcs) == 3 and all(e['visibility'] == 'private' for e in npcs), [(e['title'], e['visibility']) for e in npcs]
    assert all('Suggested profile:' in e['body'] for e in npcs)
    st['created'] += [e['id'] for e in npcs]
    pins = api(pn, 'GET', f"{B}/entries?type=pin&parent={rdc['id']}&limit=50&full=1")['body']['items']
    assert len(pins) == 1 and pins[0]['visibility'] == 'gm' and pins[0]['data']['entryId'] == place['id'], pins
    st['created'].append(pins[0]['id'])
    bd = api(pn, 'GET', f"{B}/entries/{rdc['id']}/board")['body']['board']
    pcs = [t for t in bd['tokens'] if t['k'] == 'pc']
    assert len(pcs) >= 2 and any(t['name'].startswith('Tobin') for t in pcs), bd['tokens']
    assert bd['vision']['on'] and bd['vision']['ambient'] == 'bright', bd['vision']
    # les jetons attendent devant la porte, sous le château (au sud de l'enceinte)
    enc = rdc['data']['plan']['etage']['enc']
    assert all(t['y'] > (enc[1] + enc[3]) * S for t in pcs), [(t['name'], t['y']) for t in pcs]
    pn.locator('.ct-pz').scroll_into_view_if_needed(); settle(pn, 300)
    shot(pn, 'chateau_jeu_mj_en_1366')
    clean(pn); assert not pn.errors, pn.errors

    # ---- julien (téléphone) : rien du brouillon du MJ
    cj, pj = new_page(b, w=390, h=844, real=True)
    st['ctxs'].append(cj)
    login(pj, 'julien'); settle(pj, 400)
    vu = str(api(pj, 'GET', f"{B}/entries/{rdc['id']}")['body'])
    assert not any(x in vu for x in ('Encounter:', 'Trap:', 'chateau-e2e')), 'ni salles, ni graine chez le joueur'
    assert api(pj, 'GET', f"{B}/entries/{place['id']}")['status'] in (403, 404)
    pj.errors[:] = [e for e in pj.errors if 'status of 403' not in e and 'status of 404' not in e]

    # ---- une porte fermée du rez-de-chaussée : Tobin devant, un Goblin derrière
    tob = next(t for t in pcs if t['name'].startswith('Tobin'))
    others = [t['id'] for t in pcs if t['id'] != tob['id']]
    if others:   # les autres restent dehors : seul Tobin regarde
        api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'remove', 'ids': others})
    chosen = goblin_cache(pn, pj, B, rdc['id'], tob['id'], doors(rdc['data'], 'd'))
    assert chosen, 'une porte fermée cache le Goblin'
    go(pj, f"#/c/{cid}/carte/{rdc['id']}")
    pj.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pj, 800)
    assert pj.locator('.bt-mur').count() >= 1 and pj.locator('.ct-tok').count() == 1
    assert pj.locator('[data-a="pl-door"]').count() == 0
    no_overflow(pj, 'château joueur 390')
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'chateau_joueur_porte_fermee_fr_390')
    api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'remove', 'ids': ['gob']})

    # ---- souterrains : Tobin au pied du passage secret, un Goblin derrière la porte secrète
    sous = by_n[-1]
    assert 's' in rle_dec(sous['data']['plan']['eh']) + rle_dec(sous['data']['plan']['ev']), 'une porte secrète aux souterrains'
    sb = f"{B}/entries/{sous['id']}/board"
    r = api(pn, 'POST', sb, {'op': 'add', 'tokens': [{k: tob[k] for k in ('id', 'k', 'name', 'size', 'ctrl', 'charId', 'color') if k in tob} | {'x': S / 2, 'y': S / 2}]})
    assert r['status'] == 200, r
    r = api(pn, 'POST', sb, {'op': 'vision', 'on': True, 'reveal': True, 'ambient': 'bright'})
    assert r['status'] == 200, r
    chosen = goblin_cache(pn, pj, B, sous['id'], tob['id'], doors(sous['data'], 's'))
    assert chosen, 'la porte secrète cache le Goblin'
    go(pj, f"#/c/{cid}/carte/{sous['id']}")
    pj.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pj, 800)
    assert pj.locator('.ct-tok').count() == 1
    assert pj.locator('.bt-sec').count() == 0, 'la porte secrète n’est pas dessinée pour le joueur'
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'chateau_joueur_souterrains_fr_390')
    go(pn, f"#/c/{cid}/carte/{sous['id']}")
    pn.wait_for_selector('.ct-pz svg', timeout=10000); settle(pn, 800)
    assert pn.locator('.bt-sec').count() >= 1, 'le MJ voit la porte secrète'
    shot(pn, 'chateau_souterrains_mj_en_1366')
    clean(pj); assert not pj.errors, pj.errors
    clean(pn); assert not pn.errors, pn.errors

    # ---- écran de table : le groupe entre dans la cour (lumière vive : la cour et les façades, pas l'intérieur des salles)
    cour = next(l for l in rdc['data']['labels'] if l.get('k') == 'p' and l['text'] == 'Bailey')
    bx, by = int(cour['x'] // S), int(cour['y'] // S) + 2
    rb = f"{B}/entries/{rdc['id']}/board"
    api(pn, 'POST', rb, {'op': 'move', 'id': tob['id'], 'x': (bx + 0.5) * S, 'y': (by + 0.5) * S})
    retour = [dict({k: t[k] for k in ('id', 'k', 'name', 'size', 'ctrl', 'charId', 'color') if k in t}, x=(bx + 2 * (j + 1) + 0.5) * S, y=(by + 0.5) * S) for j, t in enumerate(pc for pc in pcs if pc['id'] != tob['id'])]
    if retour:
        assert api(pn, 'POST', rb, {'op': 'add', 'tokens': retour})['status'] == 200
    api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'settings', 'tv': True})
    tok = api(pn, 'POST', B + '/display-tokens', {'label': 'Château e2e'})['body']
    st['tv'] = tok['ref']
    ct, tv = new_page(b, w=1920, h=1080, real=True, lang='en', hash='#/tv/' + tok['token'])
    st['ctxs'].append(ct)
    tv.wait_for_selector('.tv.tv-hasboard .tv-map svg', state='attached', timeout=10000); settle(tv, 1500)
    assert 'Encounter:' not in tv.content() and 'Trap:' not in tv.content(), 'rien du brouillon du MJ à la table'
    shot(tv, 'chateau_table_1920_en')
    api(pn, 'POST', f"{B}/entries/{rdc['id']}/board", {'op': 'settings', 'tv': False})
    clean(tv); assert not tv.errors, tv.errors
