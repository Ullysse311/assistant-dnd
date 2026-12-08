# -*- coding: utf-8 -*-
"""Lot 4 (M9) « Plateau : vision et lumière », contre le VRAI serveur (run.py --real).
noah (MJ, anglais, PC 1366, puis téléphone 390) : crypte de deux salles reliées par une porte, brouillard sur la salle
de droite ; jetons : Tobin (personnage de julien), un Ogre dans la même salle, un Goblin derrière la porte, un piège
caché. Il active la vision, règle la lumière ambiante (ténèbres), donne une torche à Tobin reliée au temps qui passe
(nouveau suivi), lève le brouillard au passage, ouvre la porte (case choisie), règle la vision dans le noir de Tobin
(60 ft) : le Goblin apparaît aux joueurs. Une heure passe : la torche est finie (grisée côté MJ). « See as players » :
l'aperçu sans le piège, avec le voile des joueurs. julien (français, téléphone 390) : voile, ni Goblin ni piège (ni dans
la page, ni dans la réponse du serveur) tant que le groupe ne le voit pas, puis le Goblin. Écran de table 1280 × 720 :
voile, jetons vus seulement. Hexagones : un mur arrête la vue aussi. Pas de débordement à 390 et 1366 px, aucun mot
français chez noah, cibles de 44 px. Captures vision_* dans test/e2e/shots."""
import math
from lib import test, new_page, login, settle, go, shot, no_overflow, low_contrast

TOP = 'dialog.sheet[open]:not(.out)'
COLS, ROWS, S = 16, 7, 40
GRID = [
    '################',
    '#......#.......#',
    '#......#.......#',
    '#......+.......#',
    '#......#.......#',
    '#......#.......#',
    '################',
]
DOOR = 3 * COLS + 7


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


def at(c, r):
    return [c * S + S / 2, r * S + S / 2]


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 200)
    return p.locator(TOP).last


def tap(p, fx, fy):
    r = p.locator('.ct-pz .mj-pz-layer').bounding_box()
    p.mouse.click(r['x'] + r['width'] * fx, r['y'] + r['height'] * fy)
    settle(p, 400)


def french_left(p):
    """Textes français (vision et plateau) visibles sur la page d'un compte anglais (données des membres exclues)."""
    return p.evaluate(r"""() => {
      const { DICTS } = window.__GDG.i18n; const fr = DICTS.fr, en = DICTS.en;
      const root = document.getElementById('view');
      let txt = root.innerText + ' ' + Array.from(root.querySelectorAll('[aria-label],[title]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title')].filter(Boolean).join(' ')).join(' ');
      for (const u of ['Tobin', 'Goblin', 'Ogre', 'Trap', 'Crypt of Embers']) txt = txt.split(u).join(' ');
      const flat = (v) => (typeof v === 'object' && v ? Object.values(v).join(' ') : String(v ?? ''));
      const enAll = Object.values(en).map(flat).join('\n');
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const word = (x) => new RegExp('(^|[^\\wÀ-ÿ])' + esc(x) + '($|[^\\wÀ-ÿ])');
      const vals = new Set();
      for (const [k, v] of Object.entries(fr)) if (k.startsWith('vis.') || k.startsWith('plateau.')) for (const x of (typeof v === 'object' ? Object.values(v) : [v])) {
        if (typeof x !== 'string' || x.includes('{') || x.length < 4 || flat(en[k]).includes(x) || word(x).test(enAll)) continue;
        vals.add(x);
      }
      const accents = (txt.match(/[^\s]*[éèêàùçôîœ][^\s]*/g) || []).slice(0, 6);
      return Array.from(vals).filter((x) => word(x).test(txt)).slice(0, 12).concat(accents);
    }""")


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
  const small = Array.from(root.querySelectorAll('.ct-vis .btn, .ct-vis .iconbtn, .ct-vis summary, .ct-vis .seg span, .ct-visacts .btn')).filter((e) => e.offsetParent !== null)
    .map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 43.5 || r.width < 43.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


@test('vision et lumière : torche suivie, porte, vision dans le noir, brouillard levé ; les joueurs et la TV ne voient que ce que voit le groupe', real=True)
def t_vision(b):
    st = {'ctxs': []}
    try:
        _vision(b, st)
    finally:
        pn, cid = st.get('pn'), st.get('cid')
        if pn and cid:
            if st.get('mid'):
                api(pn, 'POST', f"/api/campaigns/{cid}/entries/{st['mid']}/board", {'op': 'settings', 'tv': False})
            if st.get('dt'):
                api(pn, 'DELETE', f"/api/campaigns/{cid}/display-tokens/{st['dt']['ref']}")
        for c in st['ctxs']:
            c.close()


def _vision(b, st):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    st['ctxs'].append(cn); st['pn'] = pn
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = st['cid'] = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    W, H = COLS * S, ROWS * S
    rev = ''.join(''.join('r' if c <= 7 else 'h' for c in range(COLS)) for _ in range(ROWS))
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Crypt of Embers', 'visibility': 'group', 'data': {
        'grid': {'kind': 'square', 'cols': COLS, 'rows': ROWS, 'cell': S, 'ox': 0, 'oy': 0, 'cells': rle(''.join(GRID))},
        'fog': {'on': True, 'rev': rle(rev)}, 'width': W, 'height': H}})
    assert m['status'] == 201, m
    mid = st['mid'] = m['body']['id']
    tob = next(c for c in api(pn, 'GET', f'{B}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')
    toks = [
        {'id': 'tobin', 'k': 'pc', 'name': 'Tobin', 'size': 'M', 'ctrl': tob['ownerId'], 'charId': tob['id'], 'x': at(1, 3)[0], 'y': at(1, 3)[1]},
        {'id': 'ogre', 'k': 'monster', 'name': 'Ogre', 'size': 'M', 'x': at(6, 1)[0], 'y': at(6, 1)[1]},
        {'id': 'gob', 'k': 'monster', 'name': 'Goblin', 'size': 'M', 'x': at(12, 3)[0], 'y': at(12, 3)[1]},
        {'id': 'trap', 'k': 'trap', 'name': 'Trap', 'size': 'M', 'hidden': True, 'x': at(3, 5)[0], 'y': at(3, 5)[1]},
    ]
    r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': toks})
    assert r['status'] == 200, r
    # temps qui passe lancé (20 h) : la torche sera suivie
    clock = {'minute': 20 * 60, 'day': 0, 'climate': '', 'season': 'auto', 'weather': None, 'trackers': []}
    assert api(pn, 'PATCH', B, {'settings': {'clock': clock}})['status'] == 200
    go(pn, f'#/c/{cid}/carte/{mid}')
    pn.wait_for_selector('.ct-board details.ct-vis', timeout=10000); settle(pn, 500)
    assert pn.locator('.ct-veil').count() == 0, 'rien de calculé ni dessiné tant que la vision est coupée'
    assert 'Off' in pn.inner_text('.ct-vis summary')

    # ---- activer la vision, lumière ambiante
    pn.click('.ct-vis summary'); settle(pn, 300)
    pn.click('label:has([data-a="vis-on"])')
    pn.wait_for_selector('.ct-vis .pill.ok', timeout=6000); settle(pn, 400)
    pn.click('label:has(input[data-a="vis-amb"][value="dim"])'); settle(pn, 600)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert bd['vision']['on'] is True and bd['vision']['ambient'] == 'dim', bd['vision']
    pn.click('label:has(input[data-a="vis-amb"][value="dark"])'); settle(pn, 600)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']
    assert bd['board']['vision']['ambient'] == 'dark' and bd['board']['amb'] == 'dark', bd['board']['vision']
    assert [e['id'] for e in bd['board']['eyes']] == ['tobin'], bd['board']['eyes']
    pn.wait_for_selector('.ct-board-svg .ct-veil', timeout=5000)

    # ---- une torche pour Tobin, reliée à un nouveau suivi du temps qui passe
    pn.click('.ct-tok.k-pc'); settle(pn, 400)
    pn.wait_for_selector('.ct-tokcard [data-a="vis-tlight"]', timeout=5000)
    pn.click('.ct-tokcard [data-a="vis-tlight"]')
    sh = top(pn)
    assert sh.locator('#vis-track').input_value() == 'new'
    txt = sh.inner_text()
    assert 'Torch' in txt and 'Hooded Lantern' in txt and 'Daylight' in txt and 'Darkness' in txt, txt
    no_overflow(pn, 'feuille Lumière 1366')
    sh.locator('[data-kind="torch"]').click()
    pn.wait_for_selector(TOP, state='detached', timeout=6000); settle(pn, 800)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    lights = bd['vision']['lights']
    assert len(lights) == 1 and lights[0]['kind'] == 'torch' and lights[0]['tok'] == 'tobin' and lights[0]['bright'] == 20 and lights[0]['dim'] == 20, lights
    trackers = api(pn, 'GET', B)['body']['settings']['clock']['trackers']
    assert any(t['id'] == lights[0].get('track') and t['kind'] == 'torch' and t['who'] == 'Tobin' for t in trackers), (lights, trackers)
    pn.wait_for_selector('.ct-tokcard .ct-vis-pill', timeout=5000)
    pill = pn.inner_text('.ct-tokcard .ct-vis-pill')
    assert 'Torch' in pill and 'left' in pill, pill
    # vue du MJ : le Goblin derrière la porte est atténué (hors de vue du groupe)
    pn.wait_for_selector('.ct-tok.unseen', timeout=5000)
    assert pn.locator('.ct-tok.unseen').count() == 1 and pn.locator('.ct-tok.unseen').get_attribute('data-tok') == 'gob', 'le Goblin seul (le piège, caché, est marqué comme tel)'
    assert pn.locator('.ct-board-svg .ct-vis-halo').count() == 1 and pn.locator('.ct-board-svg .ct-vis-edge').count() == 1

    # ---- julien (téléphone, français) : voile, ni Goblin ni piège
    cj, pj = new_page(b, w=390, h=844, real=True)
    st['ctxs'].append(cj)
    login(pj, 'julien'); settle(pj, 400)
    seen = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']
    s = str(seen)
    assert sorted(t['name'] for t in seen['board']['tokens']) == ['Ogre', 'Tobin'], seen['board']['tokens']
    assert 'Goblin' not in s and 'Trap' not in s and "'lit'" not in s and "'eyes'" not in s and "'track'" not in s and "'dv'" not in s, s
    assert seen['board']['vision'] == {'on': True, 'amb': 'dark', 'lights': [{'id': lights[0]['id'], 'kind': 'torch', 'bright': 20, 'dim': 20, 'tok': 'tobin'}]}, seen['board']['vision']
    assert seen['board']['sight'], 'vue du groupe transmise'
    go(pj, f'#/c/{cid}/carte/{mid}')
    pj.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pj, 600)
    assert pj.locator('.ct-tok').count() == 2
    assert 'Vision activée' in pj.inner_text('.ct-vis-pl')
    assert pj.locator('.ct-vis').count() == 0 and pj.locator('[data-a="vis-on"]').count() == 0
    no_overflow(pj, 'vision joueur 390')
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'vision_joueur_fr_390')
    clean(pj)
    assert not pj.errors, pj.errors

    # ---- brouillard levé au passage, porte ouverte (case choisie), vision dans le noir de Tobin
    pn.click('label:has([data-a="vis-reveal"])'); settle(pn, 800)
    assert api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']['vision']['reveal'] is True
    pn.click('[data-a="tok-close"]'); settle(pn, 300)
    tap(pn, (7.5 * S) / W, (3.5 * S) / H)
    pn.wait_for_selector(f'[data-key="cell-{DOOR}"] [data-a="vis-door"]', timeout=5000)
    assert 'Door closed' in pn.inner_text(f'[data-key="cell-{DOOR}"]')
    pn.click(f'[data-key="cell-{DOOR}"] [data-a="vis-door"]'); settle(pn, 900)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert bd['vision'].get('open') == [DOOR], bd['vision']
    # la torche (40 ft) éclaire l'entrée de la salle : le brouillard s'y lève ; le Goblin (55 ft, dans le noir) reste invisible
    fog = api(pn, 'GET', f'{B}/entries/{mid}')['body']['data']['fog']['rev']
    assert 'Goblin' not in str(api(pj, 'GET', f'{B}/entries/{mid}/board')['body'])
    pn.click('.ct-tok.k-pc'); settle(pn, 400)
    pn.click('.ct-tokcard [data-a="vis-dv"]')
    sh = top(pn)
    assert 'Darkvision' in sh.inner_text()
    sh.locator('#f-dv').fill('60')
    sh.locator('[data-ok]').click()
    pn.wait_for_selector(TOP, state='detached', timeout=6000); settle(pn, 900)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert bd['vision']['dv'] == {'tobin': 60} and bd['eyes'] == [{'id': 'tobin', 'dv': 60, 'src': 'token'}], (bd['vision'], bd['eyes'])
    assert pn.locator('.ct-tok.unseen').count() == 0, 'le Goblin est vu'
    pj.wait_for_function("() => document.querySelectorAll('.ct-tok').length === 3", timeout=8000)
    seen = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert sorted(t['name'] for t in seen['tokens']) == ['Goblin', 'Ogre', 'Tobin'], seen['tokens']
    fog2 = api(pj, 'GET', f'{B}/entries/{mid}')['body']['data']['fog']['rev']
    assert fog2 != fog, 'le brouillard s’est levé sur la case du Goblin'
    settle(pj, 500)
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'vision_joueur_porte_fr_390')
    no_overflow(pj, 'vision joueur 390, porte ouverte')
    # thème sombre : le voile reste lisible (carte explorée devinable, zone vue en clair)
    pj.emulate_media(color_scheme='dark'); settle(pj, 400)
    shot(pj, 'vision_joueur_porte_sombre_fr_390')
    pj.emulate_media(color_scheme='light'); settle(pj, 300)

    # ---- une heure passe : la torche est finie (grisée côté MJ) ; Tobin voit encore dans le noir
    cs = api(pn, 'GET', B)['body']['settings']['clock']
    assert api(pn, 'PATCH', B, {'settings': {'clock': {**cs, 'minute': cs['minute'] + 61}}})['status'] == 200
    pn.wait_for_selector('.ct-vis-lights li.off', timeout=8000); settle(pn, 600)
    assert 'burnt out' in pn.inner_text('.ct-vis-lights'), pn.inner_text('.ct-vis-lights')
    pn.wait_for_selector('.ct-board-svg .ct-vis-halo.off', timeout=8000)
    seen = api(pj, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    assert seen['vision']['lights'] == [] and 'Goblin' in str(seen['tokens']), seen
    pn.click('[data-a="tok-close"]'); settle(pn, 300)
    pn.evaluate('window.scrollTo(0, 0)'); settle(pn, 200)
    assert french_left(pn) == [], french_left(pn)
    bad = pn.evaluate(A11Y)
    assert not bad, bad
    assert not low_contrast(pn, '.ct-board'), low_contrast(pn, '.ct-board')
    no_overflow(pn, 'vision MJ 1366')
    shot(pn, 'vision_mj_en_1366')
    pn.locator('.ct-vis').scroll_into_view_if_needed(); settle(pn, 200)
    shot(pn, 'vision_mj_panneau_en_1366')
    # torche finie : « Light again » la rallume sans suivi
    pn.click('.ct-vis-lights [data-a="vis-ltoggle"]'); settle(pn, 800)
    l2 = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']['vision']['lights'][0]
    assert l2['kind'] == 'torch' and 'track' not in l2 and 'off' not in l2, l2
    pn.wait_for_selector('.ct-board-svg .ct-vis-halo:not(.off)', timeout=5000)

    # ---- « See as players » : l'aperçu sans le piège, voile des joueurs
    pn.click('label:has([data-a="vis-preview"])'); settle(pn, 800)
    assert pn.locator('.ct-tok').count() == 3 and pn.locator('.ct-tok.k-trap').count() == 0
    assert pn.locator('.ct-board-svg .ct-vis-edge').count() == 0 and pn.locator('.ct-board-svg .ct-veil').count() == 1
    pn.evaluate('window.scrollTo(0, 0)'); settle(pn, 200)
    shot(pn, 'vision_mj_apercu_en_1366')
    pn.click('label:has([data-a="vis-preview"])'); settle(pn, 600)
    assert pn.locator('.ct-tok').count() == 4

    # ---- MJ au téléphone : panneau, feuille « Light » sur une case
    pn.set_viewport_size({'width': 390, 'height': 844}); settle(pn, 600)
    no_overflow(pn, 'vision MJ 390')
    pn.locator('.ct-vis').scroll_into_view_if_needed(); settle(pn, 200)
    shot(pn, 'vision_mj_panneau_en_390')
    pn.locator('.ct-pz').scroll_into_view_if_needed(); settle(pn, 300)
    tap(pn, (3.5 * S) / W, (2.5 * S) / H)
    pn.wait_for_selector('.ct-cell [data-a="vis-place"]', timeout=5000)
    pn.click('.ct-cell [data-a="vis-place"]')
    sh = top(pn)
    no_overflow(pn, 'feuille Lumière 390')
    shot(pn, 'vision_feuille_lumiere_en_390')
    sh.locator('#vis-track').select_option('')
    sh.locator('[data-kind="continual"]').click()
    pn.wait_for_selector(TOP, state='detached', timeout=6000); settle(pn, 800)
    bd = api(pn, 'GET', f'{B}/entries/{mid}/board')['body']['board']
    posed = [l for l in bd['vision']['lights'] if l['kind'] == 'continual']
    assert len(posed) == 1 and 'tok' not in posed[0] and 'track' not in posed[0] and posed[0]['x'] == at(3, 2)[0], posed
    pn.set_viewport_size({'width': 1366, 'height': 900}); settle(pn, 400)
    clean(pn)
    assert not pn.errors, pn.errors

    # ---- écran de table : voile, jetons vus seulement
    api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': True})
    dt = st['dt'] = api(pn, 'POST', f'{B}/display-tokens', {'label': 'TV'})['body']
    ct, pt = new_page(b, w=1280, h=720, real=True, lang='en', hash=f"#/tv/{dt['token']}")
    st['ctxs'].append(ct)
    pt.wait_for_selector('.tv-board .tv-map svg .ct-veil', timeout=10000); settle(pt, 800)
    state = api(pt, 'GET', f"/api/display/{dt['token']}")['body']
    assert sorted(t['name'] for t in state['board']['board']['tokens']) == ['Goblin', 'Ogre', 'Tobin'], state['board']['board']['tokens']
    assert 'Trap' not in str(state['board']) and "'eyes'" not in str(state['board'])
    # jetons : enfants de la carte, ou du groupe de la caméra de l'écran de table (3.0, VP34) ; 3.1 (VP32) : chaque jeton
    # dans son groupe g.cv-jeton (pas à pas, éclair du coup reçu, jeton debout en relief)
    n_tok = pt.evaluate("() => document.querySelectorAll('.tv-board .tv-map > svg > svg, .tv-board .tv-map > svg > .cin-tv-cam > svg, .tv-board .tv-map g.cv-jeton[data-tok] > svg').length")
    assert n_tok == 3, n_tok
    no_overflow(pt, 'vision TV')
    shot(pt, 'vision_tv_1280')
    clean(pt)
    assert not pt.errors, pt.errors

    # ---- hexagones : un mur arrête la vue (même calcul côté serveur)
    HC, HR, HS = 12, 8, 30
    hw, hh = round(HS * (1.5 * HC + 0.5)), round(HS * math.sqrt(3) * (HR + 0.5))
    cells = ''.join('#' if c == 6 and r != 4 else '+' if c == 6 else '.' for r in range(HR) for c in range(HC))
    hm = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Hex Warren', 'visibility': 'group', 'data': {
        'grid': {'kind': 'hex', 'orient': 'flat', 'cols': HC, 'rows': HR, 'cell': HS, 'ox': 0, 'oy': 0, 'cells': rle(cells)}, 'width': hw, 'height': hh}})
    assert hm['status'] == 201, hm
    hid = hm['body']['id']

    def hc(c, r):
        return [round(HS * (1 + 1.5 * c), 1), round(HS * math.sqrt(3) * (r + 0.5 + 0.5 * (c & 1)), 1)]
    for o in ({'op': 'add', 'tokens': [{'id': 'tobin', 'k': 'pc', 'name': 'Tobin', 'size': 'M', 'ctrl': tob['ownerId'], 'charId': tob['id'], 'x': hc(2, 4)[0], 'y': hc(2, 4)[1]},
                                       {'id': 'gob', 'k': 'monster', 'name': 'Goblin', 'size': 'M', 'x': hc(9, 4)[0], 'y': hc(9, 4)[1]},
                                       {'id': 'wolf', 'k': 'monster', 'name': 'Wolf', 'size': 'M', 'x': hc(4, 2)[0], 'y': hc(4, 2)[1]}]},
              {'op': 'vision', 'on': True, 'ambient': 'bright'}):
        rr = api(pn, 'POST', f'{B}/entries/{hid}/board', o)
        assert rr['status'] == 200, rr
    seen = api(pj, 'GET', f'{B}/entries/{hid}/board')['body']['board']
    assert sorted(t['name'] for t in seen['tokens']) == ['Tobin', 'Wolf'], 'hexagones : le Goblin derrière le mur et la porte fermée'
    api(pn, 'POST', f'{B}/entries/{hid}/board', {'op': 'door', 'cells': [4 * HC + 6], 'open': True})
    seen = api(pj, 'GET', f'{B}/entries/{hid}/board')['body']['board']
    assert sorted(t['name'] for t in seen['tokens']) == ['Goblin', 'Tobin', 'Wolf'], 'porte ouverte : le Goblin en face'
    api(pn, 'POST', f'{B}/entries/{hid}/board', {'op': 'door', 'cells': [4 * HC + 6], 'open': False})
    api(pn, 'POST', f'{B}/entries/{hid}/board', {'op': 'vision', 'ambient': 'dark'})
    api(pn, 'POST', f'{B}/entries/{hid}/board', {'op': 'light', 'light': {'id': 'lt', 'tok': 'tobin', 'kind': 'torch'}})
    go(pn, f'#/c/{cid}/carte/{hid}')
    pn.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pn, 600)
    pn.evaluate('window.scrollTo(0, 0)'); settle(pn, 200)
    shot(pn, 'vision_hex_mj_en_1366')
    go(pj, f'#/c/{cid}/carte/{hid}')
    pj.wait_for_selector('.ct-board-svg .ct-veil', timeout=10000); settle(pj, 600)
    assert pj.locator('.ct-tok').count() == 2
    no_overflow(pj, 'vision hexagones joueur 390')
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'vision_hex_joueur_fr_390')
    clean(pn); clean(pj)
    assert not pn.errors and not pj.errors, (pn.errors, pj.errors)
