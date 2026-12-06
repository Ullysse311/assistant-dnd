# -*- coding: utf-8 -*-
"""2.4 (lot 4, M6 + M8) salles de donjon et pièges du SRD, contre le VRAI serveur (run.py --real).
Noah (MJ) en français au téléphone (390 px) : carte « Salles et pièges » d'un donjon sous brouillard, fiche d'une
salle (nom, texte à lire, description, rencontre liée, trésor), jamais servie à julien ; « Poser un piège » (Collapsing Roof
du SRD 5.2.1, tranche selon le niveau du groupe, jeton caché), « Demander » (demande de jet M1, notée au journal
du piège) ; « Révéler » (brouillard levé, écran de table cadré sur la salle avec son texte à lire) ; « Lancer la
rencontre » (combat, jetons posés dans la salle) puis « Annuler le lancement » ; « Déclencher » hors combat (dégâts
tirés par le serveur, sauvegarde demandée, rien sur les fiches). Puis Noah en anglais sur PC (1366 px) : un piège
maison créé et posé depuis la case choisie, aucun mot français hors des noms saisis. Pas de débordement à 390 px."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Salle|Piège|Révéler|Lancer)\b')
TOP = 'dialog.sheet[open]:not(.out)'
COLS, ROWS, S = 14, 10, 40
LINES = ['##############', '#......#######', '#......#######', '#.............', '#......###...#',
         '##########...#', '##########...#', '##########...#', '##############', '##############']
ROOM_A = {'x': 1, 'y': 1, 'w': 6, 'h': 4}
ROOM_B = {'x': 10, 'y': 4, 'w': 3, 'h': 4}
READ = 'Une eau noire couvre les dalles. Au fond, trois sarcophages ouverts.'
NOTE = 'Les gobelins se cachent derrière les sarcophages.'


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
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click()
    settle(p, 400)


def in_room(t, r):
    """Jeton (centre en unités de carte) posé dans une salle (en cases)."""
    cx, cy = int(t['x'] // S), int(t['y'] // S)
    return r['x'] <= cx < r['x'] + r['w'] and r['y'] <= cy < r['y'] + r['h']


def tap_cell(p, i, sel):
    """Touche le centre d'une case (par le calque transformé) jusqu'à ce que son panneau s'ouvre."""
    for _ in range(4):
        if p.locator(sel).count():
            return
        box = p.locator('.mj-pz-layer').bounding_box()
        x, y = (i % COLS + 0.5) * S, (i // COLS + 0.5) * S
        p.mouse.click(box['x'] + x / (COLS * S) * box['width'], box['y'] + y / (ROWS * S) * box['height'])
        try:
            p.wait_for_selector(sel, timeout=2000)
            return
        except Exception:
            settle(p, 500)
    shot(p, 'donjons_debug')
    raise AssertionError(f'case {i} : panneau introuvable ' + str(p.evaluate("[...document.querySelectorAll('[data-key^=cell-], .ct-cell')].map(e => e.dataset.key + ':' + e.innerText.slice(0, 200))")))


@test('salles de donjon et pièges : fiche de salle, texte à lire sur l’écran de table, rencontre lancée dans la salle, pièges du SRD et maison', real=True)
def t_donjons(b):
    cn, pn = new_page(b, w=390, h=844, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    pn.evaluate("window.__GDG.i18n.setLang('fr')"); settle(pn, 500)
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
    login(pj, 'julien')
    pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(pj, 400)
    ce = ct = None
    try:
        enc = api(pn, 'POST', f'{B}/entries', {'type': 'encounter', 'title': 'Goblin guards', 'visibility': 'private', 'data': {'monsters': [{'srd': 'goblin-warrior', 'count': 2}], 'status': 'ready'}})['body']
        m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Crypt of Ash', 'visibility': 'group', 'data': {
            'grid': {'kind': 'square', 'cols': COLS, 'rows': ROWS, 'cell': S, 'ox': 0, 'oy': 0, 'cells': rle(''.join(LINES))},
            'fog': {'on': True, 'rev': f'h{COLS * ROWS}'}, 'rooms': [ROOM_A, ROOM_B], 'width': COLS * S, 'height': ROWS * S}})
        assert m['status'] == 201, m
        mid = m['body']['id']
        dt = api(pn, 'POST', f'{B}/display-tokens', {'label': 'TV'})['body']
        # ---------------------------------------------------------------- téléphone, MJ en français
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('[data-key="dj"] [data-key="dj-rooms"]', timeout=10000); settle(pn, 300)
        assert pn.locator('[data-key="dj-rooms"] [data-a="dj-room"]').count() == 2
        pn.click('[data-key="dj-rooms"] [data-a="dj-room"][data-k="0"]')
        pn.wait_for_selector('[data-key="djroom-0"]', timeout=5000)
        assert 'Fiche vide' in pn.inner_text('[data-key="djroom-0"]')
        pn.click('[data-key="djroom-0"] [data-a="dj-room-edit"]')
        sh = top(pn)
        sh.locator('[name="name"]').fill('Crypte inondée')
        sh.locator('[name="read"]').fill(READ)
        sh.locator('[name="note"]').fill(NOTE)
        sh.locator('[name="enc"]').select_option(enc['id'])
        sh.locator('[name="loot"]').fill('30 po et une dague en argent')
        no_overflow(pn, 'fiche de salle 390')
        shot(pn, 'donjons_fiche_390_fr')
        ok(pn)
        pn.wait_for_selector('[data-key="dj-read"]', timeout=5000)
        pn.wait_for_function(f"""async () => {{ const r = await fetch('{B}/entries/{mid}', {{ credentials: 'same-origin', headers: {{ 'X-Grimoire': '1' }} }}); const e = await r.json(); return (e.data.rooms || [])[0]?.read === {READ!r}; }}""", timeout=8000)
        room = api(pn, 'GET', f'{B}/entries/{mid}')['body']['data']['rooms'][0]
        assert room['name'] == 'Crypte inondée' and room['enc'] == enc['id'] and room.get('id'), room
        # julien : ni la fiche, ni les salles
        je = api(pj, 'GET', f'{B}/entries/{mid}')['body']
        assert 'rooms' not in je['data'] and 'sarcophages' not in str(je) and 'dungeon' not in je['data'], je['data'].keys()
        assert api(pj, 'GET', f'{B}/entries/{mid}/dungeon')['status'] == 403
        pj.errors[:] = [x for x in pj.errors if 'status of 403' not in x]  # le refus attendu ci-dessus
        # un piège du SRD dans la salle (tranche selon le niveau du groupe, jeton caché)
        pn.click('[data-key="djroom-0"] [data-a="dj-trap-new"]')
        sh = top(pn)
        sh.locator('[name="ref"]').select_option('srd:collapsing-roof')
        assert sh.locator('[name="token"]').is_checked()
        ok(pn)
        pn.wait_for_selector('[data-key^="djtrap-"]', timeout=6000); settle(pn, 300)
        card = pn.inner_text('[data-key^="djtrap-"]')
        assert 'Collapsing Roof (Plafond qui s’effondre)' in card and 'DD ' in card and 'Armé' in card, card
        bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
        traps = [t for t in bd['tokens'] if t['k'] == 'trap']
        assert len(traps) == 1 and traps[0]['hidden'] and in_room(traps[0], ROOM_A), traps
        jb = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']['board']
        assert not [t for t in jb['tokens'] if t['k'] == 'trap'], 'jeton de piège caché aux joueurs'
        # « Demander » : demande de jet préremplie (M1), notée au journal du piège
        n_req = len(api(pn, 'GET', f'{B}/roll-requests')['body']['items'])
        pn.locator('[data-key^="djtrap-"] [data-a="dj-ask"]').first.click()
        pn.wait_for_selector(f'{TOP} .rq-form', timeout=5000); settle(pn, 200)
        assert pn.locator(f'{TOP} #rq-dc').input_value() != ''
        pn.locator(TOP).last.locator('[data-ok]').click(); settle(pn, 800)
        assert len(api(pn, 'GET', f'{B}/roll-requests')['body']['items']) == n_req + 1
        pn.wait_for_selector('[data-key^="djlog-"]', timeout=5000)
        no_overflow(pn, 'piège 390')
        pn.locator('[data-key^="djtrap-"]').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'donjons_piege_390_fr')
        # retour à la salle, « Révéler » : brouillard levé, écran de table cadré sur la salle, texte à lire
        pn.click('[data-key^="djtrap-"] [data-a="dj-back"]')
        pn.wait_for_selector('[data-key="djroom-0"] [data-a="dj-reveal"]', timeout=5000); settle(pn, 200)
        no_overflow(pn, 'salle 390')
        pn.locator('[data-key="djroom-0"]').scroll_into_view_if_needed(); settle(pn, 200)
        shot(pn, 'donjons_salle_390_fr')
        pn.click('[data-key="djroom-0"] [data-a="dj-reveal"]')
        sh = top(pn)
        assert sh.locator('[name="tv"]').is_checked() and sh.locator('[name="text"]').is_checked()
        ok(pn)
        pn.wait_for_selector('[data-key="dj-tv"]', timeout=8000)
        e = api(pn, 'GET', f'{B}/entries/{mid}')['body']
        assert e['data']['fog']['rev'] != f'h{COLS * ROWS}', 'salle révélée'
        assert not pn.locator('[data-key="djroom-0"] [data-a="dj-reveal"]').count(), 'salle entièrement révélée'
        ce, pt = new_page(b, w=1280, h=720, real=True, lang='en', hash=f"#/tv/{dt['token']}")
        pt.wait_for_selector('.tv-read', timeout=10000); settle(pt, 500)
        assert 'sarcophages' in pt.inner_text('.tv-read') and pt.locator('.tv-board').count() == 1
        assert 'gobelins' not in pt.inner_text('.tv'), 'jamais la description du MJ'
        shot(pt, 'donjons_tv_1280')
        # « Lancer la rencontre » : combat, jetons dans la salle ; puis « Annuler le lancement »
        pn.click('[data-key="djroom-0"] [data-a="dj-launch"]')
        top(pn)
        ok(pn)
        pn.wait_for_selector('[data-key="dj-launch"]', timeout=8000); settle(pn, 300)
        bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
        mons = [t for t in bd['tokens'] if t['k'] == 'monster']
        assert len(mons) == 2 and all(in_room(t, ROOM_A) for t in mons), mons
        assert api(pn, 'GET', f'{B}/combat')['body'].get('current'), 'combat lancé'
        pn.click('[data-key="dj-launch"] [data-a="dj-launch-undo"]'); settle(pn, 800)
        pn.wait_for_selector('[data-key="dj-launch"]', state='detached', timeout=8000)
        bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
        assert not [t for t in bd['tokens'] if t['k'] == 'monster'], 'jetons retirés'
        assert not api(pn, 'GET', f'{B}/combat')['body'].get('current'), 'combat retiré'
        # « Déclencher » hors combat : dégâts tirés par le serveur, sauvegarde demandée
        pn.locator('[data-key="djroom-0"] [data-a="dj-trap"]').first.click()
        pn.wait_for_selector('[data-key^="djtrap-"] [data-a="dj-trigger"]', timeout=5000)
        n_req = len(api(pn, 'GET', f'{B}/roll-requests')['body']['items'])
        tobin = next(c['id'] for c in api(pj, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        hp0 = api(pj, 'GET', f'{B}/characters/{tobin}')['body']['sheet'].get('hp')
        pn.click('[data-key^="djtrap-"] [data-a="dj-trigger"]')
        sh = top(pn)
        assert sh.locator('[name="ab"]').input_value() == 'dex' and sh.locator('[name="expr"]').input_value(), 'plan du SRD prérempli'
        no_overflow(pn, 'déclencher 390')
        ok(pn)
        pn.wait_for_function("document.querySelector('#toasts')?.textContent.includes('Dégâts')", timeout=6000)
        assert len(api(pn, 'GET', f'{B}/roll-requests')['body']['items']) == n_req + 1
        dz = api(pn, 'GET', f'{B}/entries/{mid}/dungeon')['body']
        assert dz['traps'][0]['st'] == 'spent' and dz['traps'][0]['log'][-1]['k'] == 'trigger', dz['traps'][0]
        pn.wait_for_selector('[data-key^="djlog-"][open]', timeout=5000)
        assert 'À reporter sur les fiches' in pn.inner_text('[data-key^="djlog-"]')
        # aucune fiche touchée : les PV de Tobin n'ont pas bougé
        assert api(pj, 'GET', f'{B}/characters/{tobin}')['body']['sheet'].get('hp') == hp0, 'fiche inchangée'
        no_overflow(pn, 'journal 390')
        assert not low_contrast(pn, '[data-key="dj"]'), low_contrast(pn, '[data-key="dj"]')
        # ---------------------------------------------------------------- PC, MJ en anglais
        ct, pc = new_page(b, w=1366, h=900, real=True, lang='en')
        login(pc, 'noah')
        pc.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pc, 400)
        go(pc, f'#/c/{cid}/carte/{mid}')
        pc.wait_for_selector('[data-key="dj"] [data-a="dj-hb"]', timeout=10000)
        pc.click('[data-key="dj"] [data-a="dj-hb"]')
        ok(pc)
        sh = top(pc)
        sh.locator('[name="name"]').fill('Gas vent')
        sh.locator('[name="trigger"]').fill('Opening the lid of the chest')
        sh.locator('[name="ab"]').select_option('con')
        sh.locator('[name="dc"]').fill('13')
        sh.locator('[name="dice"]').fill('2d6')
        sh.locator('[name="type"]').select_option('poison')
        sh.locator('[name="cond"]').select_option('poisoned')
        shot(pc, 'donjons_maison_1366_en')
        ok(pc)
        pc.wait_for_function("document.querySelector('#toasts')?.textContent.includes('Homebrew trap saved')", timeout=6000)
        cat = api(pc, 'GET', f'{B}/traps')['body']
        hb = [t for t in cat['homebrew'] if t['name'] == 'Gas vent'][0]
        assert hb['tiers'][0]['dmg'][0] == {'dice': '2d6', 'type': 'poison', 'avg': 7} or hb['tiers'][0]['dmg'][0]['avg'] == 7, hb
        # posé depuis la case choisie, dans la petite salle
        cell = 5 * COLS + 11
        pc.click('[data-a="mj-pz"][data-op="reset"]'); settle(pc, 400)
        pc.locator('.mj-pz-layer').scroll_into_view_if_needed(); settle(pc, 200)
        tap_cell(pc, cell, f'[data-key="djc-{cell}"]')
        pc.click(f'[data-key="djc-{cell}"] [data-a="dj-trap-new"]')
        sh = top(pc)
        sh.locator('[name="ref"]').select_option(hb['ref'])
        ok(pc)
        pc.wait_for_selector('[data-key^="djtrap-"]', timeout=6000); settle(pc, 400)
        card = pc.inner_text('[data-key^="djtrap-"]')
        assert 'Gas vent' in card and 'homebrew' in card and 'DC 13' in card, card
        dz = api(pc, 'GET', f'{B}/entries/{mid}/dungeon')['body']
        gas = [p for p in dz['traps'] if p['ref'] == hb['ref']][0]
        assert (gas['x'], gas['y']) == (11, 5) and gas.get('room'), gas
        side = pc.inner_text('.mj-map-side')
        left = sorted(set(side[max(0, x.start() - 20):x.end() + 20] for x in FRENCH.finditer(side)))
        left = [x for x in left if not any(k in x for k in ('Crypte inondée', 'Mages de Toulouse'))]
        assert not left, left
        assert not low_contrast(pc, '[data-key="dj"]'), low_contrast(pc, '[data-key="dj"]')
        pc.locator('[data-key="dj"]').scroll_into_view_if_needed(); settle(pc, 200)
        shot(pc, 'donjons_piege_1366_en')
        pc.click('[data-key^="djtrap-"] [data-a="dj-back"]')
        pc.wait_for_selector('[data-key="dj-rooms"]', timeout=5000); settle(pc, 300)
        pc.evaluate('window.scrollTo(0, 0)'); settle(pc, 300)
        shot(pc, 'donjons_carte_1366_en')
        for p in (pn, pj, pc):
            clean(p)
        assert_clean(pn, 'noah 390'); assert_clean(pj, 'julien'); assert_clean(pc, 'noah 1366')
    finally:
        cn.close(); cj.close()
        if ce:
            ce.close()
        if ct:
            ct.close()
