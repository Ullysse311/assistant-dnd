# -*- coding: utf-8 -*-
"""4.0 « Plans de lieux », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366) : carte vierge à grille carrée ; dans l'éditeur, palette « Building » : une pièce tracée
d'un glisser (murs fins sur son pourtour), une porte posée sur le mur est, une table au milieu ; annuler / rétablir.
Plateau : Tobin (personnage de julien) dans la pièce, un Goblin dehors, dans l'axe de la porte ; vision activée.
julien (français, téléphone 390) : le plan (murs, porte) est dessiné, le Goblin n'est ni dans la page ni dans la
réponse du serveur tant que la porte est fermée. noah choisit la case devant la porte et l'ouvre en direct : le Goblin
apparaît chez julien ; refermée, il disparaît de nouveau. Téléphone tactile 390 pour le MJ : outils du plan sans
débordement, cibles de 44 px, une fenêtre posée au doigt puis annulée.
Second scénario : noah importe un fichier Universal VTT fabriqué pour les tests (taverne 8 × 6, cloison, porte, lumière),
ajoute un étage, passe de l'un à l'autre par la barre « Floors », relie un escalier à l'étage et prend le passage.
Captures plans_* dans test/e2e/shots."""
import os
from lib import test, new_page, login, settle, go, shot, no_overflow

TOP = 'dialog.sheet[open]:not(.out)'
COLS, ROWS, S = 12, 8, 40
W, H = COLS * S, ROWS * S
UVTT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'fixtures', 'uvtt', 'taverne.dd2vtt')
DOOR_KEY = 'v%d' % (3 * (COLS + 1) + 6)   # bord gauche de la case (6, 3) = mur est de la pièce
FRONT = 3 * COLS + 5                      # case (5, 3), devant la porte, dans la pièce


def rle(s):
    out, i = [], 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out.append(s[i] + (str(j - i) if j - i > 1 else ''))
        i = j
    return ''.join(out)


def unrle(s):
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


def at(c, r):
    return [c * S + S / 2, r * S + S / 2]


def stage(p):
    loc = p.locator('.ct-pz')
    loc.scroll_into_view_if_needed()
    settle(p, 120)
    return loc.bounding_box()


def click_xy(p, x, y):
    box = stage(p)
    p.mouse.click(box['x'] + box['width'] * x / W, box['y'] + box['height'] * y / H)
    settle(p, 300)


def drag_xy(p, a, b):
    box = stage(p)
    p.mouse.move(box['x'] + box['width'] * a[0] / W, box['y'] + box['height'] * a[1] / H)
    p.mouse.down()
    p.mouse.move(box['x'] + box['width'] * b[0] / W, box['y'] + box['height'] * b[1] / H, steps=10)
    p.mouse.up()
    settle(p, 300)


def tool(p, t):
    p.click(f'[data-a="ct-tool"][data-t="{t}"]')
    settle(p, 200)


def wait_saved(p):
    settle(p, 1300)
    p.wait_for_function("() => { const s = document.querySelector('.ct-status'); return s && !/Saving|Enregistrement|pending|attente/.test(s.textContent); }", timeout=10000)
    settle(p, 300)


def plan_of(p, B, mid):
    d = api(p, 'GET', f'{B}/entries/{mid}')['body']['data']
    return d.get('plan')


A11Y = r'''() => {
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  const root = document.getElementById('view');
  for (const e of root.querySelectorAll('button, a[href]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of root.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  return Array.from(new Set(bad));
}'''


@test('plans de lieux : le MJ trace une pièce, une porte et une table ; le joueur ne voit pas derrière la porte fermée ; le MJ l’ouvre en direct', real=True)
def t_plans_lieux(b):
    st = {'ctxs': []}
    try:
        _plans(b, st)
    finally:
        pn, cid = st.get('pn'), st.get('cid')
        if pn and cid and st.get('mid'):
            api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{st['mid']}")
        for c in st['ctxs']:
            c.close()


def _plans(b, st):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    st['ctxs'].append(cn); st['pn'] = pn
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = st['cid'] = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Watch House', 'visibility': 'group', 'data': {
        'grid': {'kind': 'square', 'cols': COLS, 'rows': ROWS, 'cell': S, 'ox': 0, 'oy': 0, 'cells': rle('.' * (COLS * ROWS))},
        'width': W, 'height': H}})
    assert m['status'] == 201, m
    mid = st['mid'] = m['body']['id']
    assert 'plan' not in m['body'].get('data', {}), 'une carte sans plan reste sans plan'

    # ---- éditeur : palette « Building »
    go(pn, f'#/c/{cid}/carte/{mid}')
    pn.wait_for_selector('.view-carte .ct-pz', timeout=10000); settle(pn, 600)
    pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 500)
    pn.click('label:has(input[name="ct-pal"][value="plan"])'); settle(pn, 400)
    assert pn.locator('input[name="ct-pal"][value="plan"]').is_checked()
    pn.wait_for_selector('[data-a="ct-tool"][data-t="p-wall"][aria-pressed="true"]', timeout=4000)
    for t in ('p-wall', 'p-door', 'p-room', 'p-item', 'p-sol', 'p-erase'):
        assert pn.locator(f'[data-a="ct-tool"][data-t="{t}"]').count() == 1, t
    # une pièce de (1, 1) à (5, 6) : murs fins sur le pourtour
    tool(pn, 'p-room')
    drag_xy(pn, at(1, 1), at(5, 6))
    wait_saved(pn)
    pl = plan_of(pn, B, mid)
    assert pl and pl['v'] == 1, pl
    ev, eh = unrle(pl['ev']), unrle(pl['eh'])
    assert len(ev) == ROWS * (COLS + 1) and len(eh) == (ROWS + 1) * COLS, (len(ev), len(eh))
    assert all(ev[r * (COLS + 1) + 1] == 'w' and ev[r * (COLS + 1) + 6] == 'w' for r in range(1, 7)), ev
    assert all(eh[1 * COLS + c] == 'w' and eh[7 * COLS + c] == 'w' for c in range(1, 6)), eh
    assert ev.count('w') == 12 and eh.count('w') == 10, (ev.count('w'), eh.count('w'))
    # une porte sur le mur est (outil « Door, window », porte fermée par défaut)
    tool(pn, 'p-door')
    assert pn.locator('input[data-a="pl-opening"][value="d"]').is_checked()
    click_xy(pn, 6 * S, 3.5 * S)
    # une table au milieu de la pièce
    tool(pn, 'p-item')
    assert pn.locator('#pl-furn').input_value() == 'table'
    click_xy(pn, *at(2, 5))
    wait_saved(pn)
    pl = plan_of(pn, B, mid)
    ev = unrle(pl['ev'])
    assert ev[int(DOOR_KEY[1:])] == 'd', ev
    assert [(it['t'], it['c'], it['r']) for it in pl['items']] == [('table', 2, 5)], pl['items']
    # annuler (la table s'en va), rétablir (elle revient)
    pn.click('[data-a="ct-undo"]'); wait_saved(pn)
    assert plan_of(pn, B, mid).get('items', []) == [], 'annuler retire la table'
    pn.click('[data-a="ct-redo"]'); wait_saved(pn)
    assert [it['t'] for it in plan_of(pn, B, mid)['items']] == ['table']
    svg = pn.locator('.ct-pz svg').first
    assert svg.locator('.pl-wall').count() >= 1 and svg.locator('.pl-door').count() == 1 and svg.locator('.pl-obj').count() == 1
    # 4.0 (cartes-v4) : le meuble est dessiné vu de dessus au trait de l'encre (plus d'icône posée dessus)
    assert svg.locator('.pl-obj use[href="/icones/table.svg#i"]').count() == 1 or svg.locator('.pl-ico').count() == 1 or svg.locator('.pl-obj .pl-mc').count() == 1
    issues = pn.evaluate(A11Y); assert not issues, issues
    no_overflow(pn, 'éditeur plan 1366')
    shot(pn, 'plans_editeur_en_1366')
    clean(pn)
    assert not pn.errors, pn.errors

    # ---- plateau : Tobin dans la pièce, un Goblin dehors dans l'axe de la porte, vision activée (plein jour)
    tob = next(c for c in api(pn, 'GET', f'{B}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')
    toks = [
        {'id': 'tobin', 'k': 'pc', 'name': 'Tobin', 'size': 'M', 'ctrl': tob['ownerId'], 'charId': tob['id'], 'x': at(2, 3)[0], 'y': at(2, 3)[1]},
        {'id': 'gob', 'k': 'monster', 'name': 'Goblin', 'size': 'M', 'x': at(9, 3)[0], 'y': at(9, 3)[1]},
    ]
    r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': toks})
    assert r['status'] == 200, r
    r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'vision', 'on': True, 'ambient': 'bright'})
    assert r['status'] == 200, r
    pn.click('[data-a="ct-mode"][data-m=""]'); settle(pn, 600)

    # ---- julien (téléphone, français) : le plan est dessiné, pas de Goblin derrière la porte fermée
    cj, pj = new_page(b, w=390, h=844, real=True)
    st['ctxs'].append(cj)
    login(pj, 'julien'); settle(pj, 400)
    seen = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']
    assert [t['name'] for t in seen['board']['tokens']] == ['Tobin'], seen['board']['tokens']
    assert 'Goblin' not in str(seen), seen
    # un joueur ne peut pas ouvrir la porte
    r = api(pj, 'POST', f'{B}/entries/{mid}/board', {'op': 'door', 'edges': [DOOR_KEY], 'state': 'o'})
    assert r['status'] == 403, r
    settle(pj, 200)
    pj.errors[:] = [e for e in pj.errors if 'status of 403' not in e]   # refus attendu ci-dessus
    go(pj, f'#/c/{cid}/carte/{mid}')
    pj.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pj, 600)
    assert pj.locator('.ct-tok').count() == 1
    assert pj.locator('.pl-wall').count() >= 1 and pj.locator('.pl-door').count() == 1
    assert pj.locator('[data-a="pl-door"]').count() == 0
    no_overflow(pj, 'plan joueur 390')
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'plans_joueur_ferme_fr_390')

    # ---- noah choisit la case devant la porte et l'ouvre en direct
    click_xy(pn, *at(5, 3))
    sel = f'[data-key="pl-doors-{FRONT}"] [data-a="pl-door"]'
    pn.wait_for_selector(sel, timeout=5000)
    txt = pn.inner_text(f'[data-key="pl-doors-{FRONT}"]')
    assert 'Open the door (east)' in txt and 'closed' in txt, txt
    shot(pn, 'plans_porte_mj_en_1366')
    pn.click(sel); settle(pn, 900)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert bd.get('doors') == {DOOR_KEY: 'o'}, bd.get('doors')
    pj.wait_for_function("() => document.querySelectorAll('.ct-tok').length === 2", timeout=8000)
    seen = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert sorted(t['name'] for t in seen['tokens']) == ['Goblin', 'Tobin'] and seen.get('doors') == {DOOR_KEY: 'o'}, seen
    pj.wait_for_selector('.pl-leaf', state='attached', timeout=4000)
    shot(pj, 'plans_joueur_ouvert_fr_390')
    # la carte n'a pas bougé : l'état de la porte vit sur le plateau
    assert unrle(plan_of(pn, B, mid)['ev'])[int(DOOR_KEY[1:])] == 'd'
    # refermée : le Goblin disparaît de nouveau
    pn.wait_for_selector(f'{sel}[aria-pressed="true"]', timeout=5000)
    assert 'Close the door (east)' in pn.inner_text(f'[data-key="pl-doors-{FRONT}"]')
    pn.click(sel); settle(pn, 900)
    pj.wait_for_function("() => document.querySelectorAll('.ct-tok').length === 1", timeout=8000)
    assert 'Goblin' not in str(api(pj, 'GET', f'{B}/entries/{mid}/board')['body'])
    clean(pj)
    assert not pj.errors, pj.errors
    clean(pn)
    assert not pn.errors, pn.errors

    # ---- MJ sur téléphone tactile : les outils du plan tiennent en 390 px, cibles de 44 px
    ct, pt = new_page(b, w=390, h=844, real=True, lang='en', touch=True)
    st['ctxs'].append(ct)
    login(pt, 'noah'); settle(pt, 400)
    go(pt, f'#/c/{cid}/carte/{mid}')
    pt.wait_for_selector('.view-carte .ct-pz', timeout=10000); settle(pt, 600)
    pt.click('[data-a="ct-mode"][data-m="draw"]'); settle(pt, 500)
    pt.click('label:has(input[name="ct-pal"][value="plan"])'); settle(pt, 400)
    pt.click('[data-a="ct-tool"][data-t="p-item"]'); settle(pt, 300)
    pt.wait_for_selector('#pl-furn', timeout=4000)
    no_overflow(pt, 'outils du plan 390')
    small = pt.evaluate('''() => Array.from(document.querySelectorAll('[data-a="ct-tool"]')).filter((e) => e.offsetParent !== null)
      .map((e) => e.getBoundingClientRect()).filter((r) => r.height < 43.5 || r.width < 43.5).length''')
    assert small == 0, f'{small} outils de moins de 44 px'
    issues = pt.evaluate(A11Y); assert not issues, issues
    shot(pt, 'plans_outils_en_390', full_page=True)
    # au doigt : une fenêtre posée sur le mur nord de la pièce, puis annulée
    pt.click('[data-a="ct-tool"][data-t="p-door"]'); settle(pt, 300)
    pt.click('label:has(input[data-a="pl-opening"][value="n"])'); settle(pt, 200)
    north = 1 * COLS + 3   # bord haut de la case (3, 1)
    assert unrle(plan_of(pt, B, mid)['eh'])[north] == 'w'
    box = stage(pt)
    pt.touchscreen.tap(box['x'] + box['width'] * 3.5 / COLS, box['y'] + box['height'] * 1 / ROWS)
    wait_saved(pt)
    assert unrle(plan_of(pt, B, mid)['eh'])[north] == 'n', 'fenêtre posée au doigt'
    pt.click('[data-a="ct-undo"]'); wait_saved(pt)
    assert unrle(plan_of(pt, B, mid)['eh'])[north] == 'w', 'annuler remet le mur'
    clean(pt)
    assert not pt.errors, pt.errors


@test('plans de lieux : import Universal VTT (image, murs, porte, lumière), étage ajouté, barre des étages, escalier relié', real=True)
def t_plans_uvtt(b):
    st = {'ctxs': [], 'mids': []}
    try:
        _uvtt(b, st)
    finally:
        pn, cid = st.get('pn'), st.get('cid')
        for mid in st['mids'] if pn and cid else []:
            api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{mid}")
        for c in st['ctxs']:
            c.close()


def maps_titled(p, B, prefix):
    return [m for m in api(p, 'GET', f'{B}/entries?type=map&full=1')['body']['items'] if m['title'].startswith(prefix)]


def _uvtt(b, st):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    st['ctxs'].append(cn); st['pn'] = pn
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = st['cid'] = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    go(pn, f'#/c/{cid}/carte')
    pn.wait_for_selector('.view-carte', timeout=8000); settle(pn, 600)

    # ---- un fichier qui n'est pas au format : message clair, rien de créé
    pn.click('.view-h [data-a="map-new"]')
    pn.wait_for_selector(TOP, timeout=6000); settle(pn, 200)
    pn.fill('#map-title', 'Old Tavern')
    pn.click(f'{TOP} label:has(input[name="src"][value="uvtt"])'); settle(pn, 300)
    assert pn.locator('#map-uvtt').is_visible()
    pn.set_input_files('#map-uvtt', {'name': 'broken.dd2vtt', 'mimeType': 'application/json', 'buffer': b'{"format": 0.3, "resolution": {}}'})
    pn.click(f'{TOP} label:has(input[name="vis"][value="private"])')
    box = pn.locator(f'{TOP} input[name="fog"]')
    if box.is_checked():
        pn.click(f'{TOP} label:has(input[name="fog"])')
    pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 600)
    assert 'Unreadable map resolution' in pn.inner_text(f'{TOP} .form-err'), pn.inner_text(f'{TOP} .form-err')
    assert not maps_titled(pn, B, 'Old Tavern')
    no_overflow(pn, 'import UVTT 1366')

    # ---- le fichier d'exemple : image, grille de 8 × 6 cases de 64 px, cloison, porte, lumière
    pn.set_input_files('#map-uvtt', UVTT)
    pn.locator(TOP).last.locator('[data-ok]').click()
    pn.wait_for_selector(TOP, state='detached', timeout=10000); settle(pn, 1200)
    assert 'Map imported (walls: 5, doors: 1, lights: 1).' in pn.inner_text('body')
    ms = maps_titled(pn, B, 'Old Tavern')
    assert len(ms) == 1, [m['title'] for m in ms]
    m0 = ms[0]; st['mids'].append(m0['id'])
    d = m0['data']
    assert d['grid']['kind'] == 'square' and (d['grid']['cols'], d['grid']['rows'], d['grid']['cell']) == (8, 6, 64), d['grid']
    assert d.get('image') and d['width'] == 512 and d['height'] == 384, (d.get('image'), d['width'], d['height'])
    ev = unrle(d['plan']['ev'])
    assert [i for i, ch in enumerate(ev) if ch != '_'] == [4, 13, 22, 31, 40, 49] and ev[22] == 'd', ev
    assert d['plan']['lights'] == [{'id': 'u1', 'x': 384, 'y': 64, 'bright': 10, 'dim': 10}], d['plan']['lights']
    # l'éditeur s'ouvre sur la palette « Building »
    pn.wait_for_selector('input[name="ct-pal"][value="plan"]:checked', timeout=5000)
    assert pn.locator('.ct-pz svg .pl-door').count() == 1 and pn.locator('.ct-pz svg .pl-lum').count() == 1
    shot(pn, 'plans_uvtt_en_1366')

    # ---- un étage de plus : nouvelle carte de même grille, rangée avec la première
    pn.click('[data-a="pl-etage-new"]')
    settle(pn, 1500)
    assert 'Floor added: Old Tavern · Floor 1' in pn.inner_text('body')
    ms = {m['title']: m for m in maps_titled(pn, B, 'Old Tavern')}
    assert sorted(ms) == ['Old Tavern', 'Old Tavern · Floor 1'], sorted(ms)
    up = ms['Old Tavern · Floor 1']; st['mids'].append(up['id'])
    e0, e1 = ms['Old Tavern']['data']['plan']['etage'], up['data']['plan']['etage']
    assert e0['n'] == 0 and e1['n'] == 1 and e0['b'] == e1['b'], (e0, e1)
    assert (up['data']['grid']['cols'], up['data']['grid']['rows']) == (8, 6)
    pn.wait_for_selector('.pl-floors a[aria-current="page"]', timeout=6000)
    assert pn.inner_text('.pl-floors a[aria-current="page"]').strip() == 'Floor 1'
    # retour au rez-de-chaussée par la barre des étages
    pn.click('.pl-floors a:has-text("Ground floor")'); settle(pn, 900)
    pn.wait_for_function("() => document.querySelector('.pl-floors a[aria-current=\"page\"]')?.textContent.trim() === 'Ground floor'", timeout=6000)

    # ---- un escalier relié à l'étage
    if pn.locator('[data-a="ct-mode"][data-m="draw"][aria-pressed="true"]').count() == 0:
        pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 500)
    if not pn.locator('input[name="ct-pal"][value="plan"]').is_checked():
        pn.click('label:has(input[name="ct-pal"][value="plan"])'); settle(pn, 400)
    pn.click('[data-a="ct-tool"][data-t="p-item"]'); settle(pn, 200)
    pn.select_option('#pl-furn', 'escalier'); settle(pn, 200)
    box = stage(pn)
    pn.mouse.click(box['x'] + box['width'] * 1.5 / 8, box['y'] + box['height'] * 4.5 / 6); settle(pn, 400)
    pn.wait_for_selector('.ct-selcard [data-a="ct-sel-edit"]', timeout=4000)
    pn.click('.ct-selcard [data-a="ct-sel-edit"]')
    pn.wait_for_selector(f'{TOP} #f-to', timeout=6000); settle(pn, 200)
    pn.select_option(f'{TOP} #f-to', up['id'])
    pn.locator(TOP).last.locator('[data-ok]').click()
    pn.wait_for_selector(TOP, state='detached', timeout=6000)
    wait_saved(pn)
    items = api(pn, 'GET', f"{B}/entries/{m0['id']}")['body']['data']['plan']['items']
    assert [(it['t'], it['c'], it['r'], it.get('to')) for it in items] == [('escalier', 1, 4, up['id'])], items
    # en mode « View » : la case de l'escalier propose de prendre le passage
    pn.click('[data-a="ct-mode"][data-m=""]'); settle(pn, 600)
    box = stage(pn)
    pn.mouse.click(box['x'] + box['width'] * 1.5 / 8, box['y'] + box['height'] * 4.5 / 6); settle(pn, 500)
    go_btn = pn.locator('[data-key^="pl-here-"] [data-a="pl-floor"]')
    go_btn.wait_for(timeout=5000)
    assert 'Take the passage: Old Tavern · Floor 1' in go_btn.inner_text()
    go_btn.click(); settle(pn, 900)
    pn.wait_for_function("() => document.querySelector('.pl-floors a[aria-current=\"page\"]')?.textContent.trim() === 'Floor 1'", timeout=6000)
    shot(pn, 'plans_etages_en_1366')
    clean(pn)
    assert not pn.errors, pn.errors
