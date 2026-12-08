# -*- coding: utf-8 -*-
"""Plateau de jeu des cartes 2.2 contre le VRAI serveur (run.py --real) : le MJ pose des jetons et lance le combat ;
julien voit et déplace son jeton ; l'écran de table montre la carte avec ses jetons, jamais les cachés.
noah (MJ, anglais, PC 1366) : donjon publié, jeton du personnage de julien posé depuis une case, deux Goblin Warrior,
un Ogre caché (Grand : 2 × 2 cases), un piège caché ; « les joueurs déplacent leur jeton », carte sur l'écran de table ;
combat lancé depuis la carte (jetons reliés, tour en cours cerclé) ; règle de mesure ; gabarit de cône montré à la table.
julien (français, téléphone 390) : ni l'Ogre ni le piège (ni dans la page, ni dans la réponse du serveur), glisse son
jeton (le MJ le voit bouger en temps réel), ne peut pas saisir un gobelin ; l'Ogre montré par le MJ apparaît (le
combattant suit). Écran de table 1280 × 720 : carte cadrée avec jetons, sans les cachés. Captures plateau_* dans
test/e2e/shots."""
import os
from lib import test, new_page, login, settle, go, shot, no_overflow

ST = {}
TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000)
    settle(p, 150)
    return p.locator(TOP).last


def carte(p, map_id=None):
    go(p, f"#/c/{ST['cid']}/carte{'/' + map_id if map_id else ''}")
    p.wait_for_selector('.view-carte', timeout=8000)
    settle(p, 700)


def stage_box(p):
    loc = p.locator('.ct-pz')
    loc.scroll_into_view_if_needed()
    settle(p, 120)
    return loc.bounding_box()


def frac(m, i):
    g = m['data']['grid']
    c, r = i % g['cols'], i // g['cols']
    return ((c + .5) * g['cell']) / m['data']['width'], ((r + .5) * g['cell']) / m['data']['height']


def click_frac(p, fx, fy):
    box = stage_box(p)
    p.mouse.click(box['x'] + box['width'] * fx, box['y'] + box['height'] * fy)
    settle(p, 300)


def drag_frac(p, a, b, steps=10):
    box = stage_box(p)
    p.mouse.move(box['x'] + box['width'] * a[0], box['y'] + box['height'] * a[1])
    p.mouse.down()
    p.mouse.move(box['x'] + box['width'] * b[0], box['y'] + box['height'] * b[1], steps=steps)
    p.mouse.up()
    settle(p, 500)


def layer_xy(p, fx, fy):
    """Point de l'écran d'une fraction de la carte, zoom et déplacement compris."""
    r = p.locator('.ct-pz .mj-pz-layer').bounding_box()
    return r['x'] + r['width'] * fx, r['y'] + r['height'] * fy


def drag_xy(p, a, b, steps=10):
    p.mouse.move(*a)
    p.mouse.down()
    p.mouse.move(*b, steps=steps)
    p.mouse.up()
    settle(p, 500)


CAPTURE_SVG = """() => { window.__svgs = window.__svgs || []; if (window.__capSvg) return; window.__capSvg = true;
  const orig = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { if (b && b.type === 'image/svg+xml') b.text().then((t) => window.__svgs.push(t)); return orig(b); }; }"""


def export_svg(p, sel):
    """Exporte la carte en PNG (téléchargement vérifié) et renvoie le SVG composé pour l'image (carte, jetons, repères)."""
    p.evaluate(CAPTURE_SVG)
    n0 = p.evaluate('window.__svgs.length')
    with p.expect_download() as dl:
        p.click(sel)
    assert dl.value.suggested_filename.endswith('.png') and os.path.getsize(dl.value.path()) > 5000, dl.value.suggested_filename
    p.wait_for_function('(n) => window.__svgs.length > n', arg=n0, timeout=5000)
    return p.evaluate('window.__svgs[window.__svgs.length - 1]')


def board(p, mid):
    return api(p, 'GET', f"/api/campaigns/{ST['cid']}/entries/{mid}/board")['body']


def maybe_confirm(p):
    settle(p, 400)
    loc = p.locator(TOP)
    if loc.count() and loc.last.get_attribute('aria-label') in ('Share with the group', 'Publier au groupe', 'Publier au groupe ?', 'Publish to the group?'):
        loc.last.locator('[data-ok]').click()
        settle(p, 600)


def new_map(p, title):
    p.click('.view-h [data-a="map-new"]')
    top(p)
    p.fill('#map-title', title)
    p.click(f'{TOP} label:has(input[name="src"][value="dungeon"])'); settle(p, 400)
    p.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=5000)
    p.fill(f'{TOP} #ct-seed', 'e2e-plateau'); settle(p, 400)
    box = p.locator(f'{TOP} input[name="fog"]')
    if box.is_checked():
        p.click(f'{TOP} label:has(input[name="fog"])')
    p.click(f'{TOP} label:has(input[name="vis"][value="group"])')
    p.locator(TOP).last.locator('[data-ok]').click()
    maybe_confirm(p)
    settle(p, 1200)
    items = api(p, 'GET', f"/api/campaigns/{ST['cid']}/entries?type=map&full=1")['body']['items']
    return [m for m in items if m['title'] == title][0]


def french_left(p):
    """Mots français de l'interface visibles sur la page d'un compte anglais (données des membres exclues)."""
    return p.evaluate(r"""() => {
      const { DICTS } = window.__GDG.i18n; const fr = DICTS.fr, en = DICTS.en;
      const root = document.getElementById('view');
      let txt = root.innerText + ' ' + Array.from(root.querySelectorAll('[aria-label],[title]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title')].filter(Boolean).join(' ')).join(' ');
      for (const u of ['Tobin', 'Goblin Warrior', 'Ogre', 'Trap', 'Crypt of Ash']) txt = txt.split(u).join(' ');
      const flat = (v) => (typeof v === 'object' && v ? Object.values(v).join(' ') : String(v ?? ''));
      const enAll = Object.values(en).map(flat).join('\n');
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const word = (x) => new RegExp('(^|[^\\wÀ-ÿ])' + esc(x) + '($|[^\\wÀ-ÿ])');
      const vals = new Set();
      for (const [k, v] of Object.entries(fr)) if (k.startsWith('plateau.')) for (const x of (typeof v === 'object' ? Object.values(v) : [v])) {
        if (typeof x !== 'string' || x.includes('{') || x.length < 4 || flat(en[k]).includes(x) || word(x).test(enAll)) continue;
        vals.add(x);
      }
      return Array.from(vals).filter((x) => word(x).test(txt)).slice(0, 12);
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
  const small = Array.from(root.querySelectorAll('.ct-btools .btn, .ct-board .btn, .ct-board summary')).filter((e) => e.offsetParent !== null)
    .map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 35.5 || r.width < 35.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


def tok_frac(m, t):
    return t['x'] / m['data']['width'], t['y'] / m['data']['height']


# ---------------------------------------------------------------------------------------------------------------
@test('plateau : le MJ pose des jetons et lance le combat ; julien voit et déplace son jeton ; la TV sans les cachés', real=True)
def t_board(b):
    st = {}
    try:
        _board(b, st)
    finally:
        # ménage, même après un échec : combat terminé, carte retirée de l'écran de table, lien de la TV supprimé (les
        # scénarios suivants partent d'un écran de table sans plateau)
        pn, cid = st.get('pn'), st.get('cid')
        if pn and cid:
            cur = api(pn, 'GET', f'/api/campaigns/{cid}/combat')['body'].get('current')
            if cur:
                api(pn, 'POST', f"/api/campaigns/{cid}/combats/{cur['id']}/ops", {'action': 'end'})
            if st.get('mid'):
                api(pn, 'POST', f"/api/campaigns/{cid}/entries/{st['mid']}/board", {'op': 'settings', 'tv': False})
            if st.get('dt'):
                api(pn, 'DELETE', f"/api/campaigns/{cid}/display-tokens/{st['dt']['ref']}")
            if st.get('quote'):
                api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{st['quote']}")
        for c in st.get('ctxs', []):
            c.close()


def _board(b, st):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    st['ctxs'] = [cn]; st['pn'] = pn
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    settle(pn, 400)
    ST['cid'] = pn.evaluate("location.hash.split('/')[2]")
    cid = st['cid'] = ST['cid']
    carte(pn)
    m = new_map(pn, 'Crypt of Ash')
    mid = st['mid'] = m['id']
    carte(pn, mid)
    pn.wait_for_selector('.ct-btools [data-a="bt-tool"][data-t="ruler"]', timeout=8000)
    room = max(m['data']['rooms'], key=lambda r: r['w'] * r['h'])
    cols = m['data']['grid']['cols']
    a = (room['y'] + 1) * cols + room['x'] + 1
    # une case choisie : « Poser un jeton ici », personnage de julien d'un toucher
    click_frac(pn, *frac(m, a))
    pn.click('[data-a="ct-cell-tok"]')
    sh = top(pn)
    # le Tobin de julien (un autre compte a pu importer son propre Tobin dans la campagne)
    tob = next(c for c in api(pn, 'GET', f'/api/campaigns/{cid}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')
    sh.locator(f'[data-pc="{tob["id"]}"]').click()
    settle(pn, 800)
    bd = board(pn, mid)['board']
    tobin = [t for t in bd['tokens'] if t['k'] == 'pc'][0]
    assert tobin['ctrl'] and tobin['charId'] == tob['id'] and tobin['color'], tobin
    # deux Goblin Warrior visibles (taille du SRD : Petite), un Ogre caché (Grand), un piège caché
    pn.click('[data-a="tok-add"]')
    sh = top(pn)
    sh.locator('#tok-name').fill('Goblin Warrior')
    sh.locator('#tok-count').fill('2')
    sh.locator('label:has(input[name="hidden"])').click()
    sh.locator('button[type="submit"]').click()
    settle(pn, 800)
    pn.click('[data-a="tok-add"]')
    sh = top(pn)
    sh.locator('#tok-name').fill('Ogre')
    sh.locator('button[type="submit"]').click()
    settle(pn, 800)
    pn.click('[data-a="tok-add"]')
    top(pn).locator('[data-thing="trap"]').click()
    settle(pn, 800)
    bd = board(pn, mid)['board']
    names = sorted(t['name'] for t in bd['tokens'])
    assert [n.split(' ')[0] if n.startswith('Tobin') else n for n in names] == ['Goblin Warrior 1', 'Goblin Warrior 2', 'Ogre', 'Tobin', 'Trap'], names
    by = {('Tobin' if t['name'].startswith('Tobin') else t['name']): t for t in bd['tokens']}
    assert by['Goblin Warrior 1']['size'] == 'S' and by['Ogre']['size'] == 'L' and by['Ogre'].get('hidden') and by['Trap'].get('hidden'), by
    assert by['Ogre'].get('srd') == 'ogre'
    assert pn.locator('.ct-tok').count() == 5 and pn.locator('.ct-tok.hid').count() == 2
    # réglages : les joueurs déplacent leur jeton, carte sur l'écran de table
    pn.click('.ct-bset summary'); settle(pn, 300)
    pn.click('label:has([data-a="bt-pmove"])'); settle(pn, 600)
    pn.click('label:has([data-a="bt-tv"])'); settle(pn, 600)
    bd = board(pn, mid)['board']
    assert bd['playersMove'] is True and bd.get('tv') is True, bd
    # combat lancé depuis la carte : jetons reliés aux combattants, tour en cours cerclé
    pn.click('[data-a="bt-fight"]')
    top(pn).locator('[data-ok]').click()
    settle(pn, 1500)
    cur = api(pn, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']
    assert cur and sorted(c['name'].split(' ')[0] if c['name'].startswith('Tobin') else c['name'] for c in cur['order']) == ['Goblin Warrior 1', 'Goblin Warrior 2', 'Ogre', 'Tobin'], cur
    assert [c for c in cur['order'] if c['name'] == 'Ogre'][0]['hidden'] is True
    bd = board(pn, mid)['board']
    linked = {('Tobin' if t['name'].startswith('Tobin') else t['name']): t.get('combatantId') for t in bd['tokens']}
    assert all(linked[n] for n in ['Goblin Warrior 1', 'Goblin Warrior 2', 'Ogre', 'Tobin']) and not linked['Trap'], linked
    pn.wait_for_selector('.ct-tok.turn', timeout=5000)
    # règle de mesure : de Tobin à trois cases à droite
    pn.click('[data-a="bt-tool"][data-t="ruler"]'); settle(pn, 300)
    drag_frac(pn, frac(m, a), frac(m, a + 3))
    out = pn.locator('.ct-rulerout').inner_text()
    assert '3 squares' in out and '15 ft' in out, out
    # gabarit : cône de 15 pieds vers la droite, montré à la table
    pn.click('[data-a="bt-tool"][data-t="tpl"]'); settle(pn, 300)
    pn.click('label:has(input[name="bt-shape"][value="cone"])'); settle(pn, 300)
    drag_frac(pn, frac(m, a + cols), frac(m, a + cols + 3))
    assert pn.locator('.ct-board-svg .ct-tpl.draft').count() == 1
    pn.click('[data-a="tpl-share"]'); settle(pn, 600)
    bd = board(pn, mid)['board']
    assert len(bd['templates']) == 1 and bd['templates'][0]['shape'] == 'cone' and bd['templates'][0]['size'] == 15, bd['templates']
    pn.click('[data-a="bt-tool"][data-t=""]'); settle(pn, 300)
    pn.click('[data-a="tok-fit"]'); settle(pn, 500)
    pn.evaluate('window.scrollTo(0, 0)'); settle(pn, 200)
    assert french_left(pn) == [], french_left(pn)
    bad = pn.evaluate(A11Y)
    assert not bad, bad
    no_overflow(pn, 'plateau MJ EN')
    shot(pn, 'plateau_mj_en_1366')
    clean(pn)
    assert not pn.errors, pn.errors

    # ---- julien, téléphone, français : ni l'Ogre ni le piège ; il glisse son jeton, pas un gobelin
    cj, pj = new_page(b, w=390, h=844, real=True)
    st['ctxs'].append(cj)
    login(pj, 'julien')
    settle(pj, 400)
    seen = board(pj, mid)
    s = str(seen)
    assert 'Ogre' not in s and 'Trap' not in s and "'srd'" not in s and 'note' not in s, seen
    assert sorted(t['name'][:5] for t in seen['board']['tokens']) == ['Gobli', 'Gobli', 'Tobin']
    assert seen['canEdit'] is False and seen['canMove'] is True
    carte(pj, mid)
    pj.wait_for_selector('.ct-tok', timeout=8000)
    assert pj.locator('.ct-tok').count() == 3 and pj.locator('.ct-tok.k-trap').count() == 0
    assert pj.locator('.ct-tok.k-pc[data-grab]').count() == 1 and pj.locator('.ct-tok.k-monster[data-grab]').count() == 0
    assert pj.locator('[data-a="tok-add"]').count() == 0 and pj.locator('.ct-bset').count() == 0
    assert pj.locator('.ct-board-svg .ct-tpl').count() == 1, 'gabarit montré à la table'
    # tour en cours : cerclé pour julien aussi, sauf si c'est celui d'un combattant caché (l'Ogre)
    assert pj.locator('.ct-tok.turn').count() <= 1
    POS = "() => { const e = document.querySelector('.ct-tok.k-pc'); return e.style.left + ' ' + e.style.top; }"
    pos0 = pn.evaluate(POS)
    target = a + cols if room['h'] >= 3 else a + 1
    # « Mon jeton » : centré et grossi (grande carte au téléphone), puis glissé d'une case
    pj.click('[data-a="tok-mine"]'); settle(pj, 500)
    pj.wait_for_selector('.ct-tokcard', timeout=4000)
    tb = pj.locator('.ct-tok.k-pc').bounding_box()
    assert tb['width'] >= 16, tb
    drag_xy(pj, (tb['x'] + tb['width'] / 2, tb['y'] + tb['height'] / 2), layer_xy(pj, *frac(m, target)))
    settle(pj, 600)
    moved = [t for t in board(pj, mid)['board']['tokens'] if t['k'] == 'pc'][0]
    tx, ty = frac(m, target)
    assert abs(moved['x'] / m['data']['width'] - tx) < 0.02 and abs(moved['y'] / m['data']['height'] - ty) < 0.02, (moved, tx, ty)
    # le MJ le voit bouger (temps réel)
    pn.wait_for_function(f"(p0) => ({POS})() !== p0", arg=pos0, timeout=6000)
    # un gobelin ne se saisit pas : glisser déplace la carte, pas le jeton
    gob = [t for t in board(pj, mid)['board']['tokens'] if t['name'] == 'Goblin Warrior 1'][0]
    drag_xy(pj, layer_xy(pj, *tok_frac(m, gob)), layer_xy(pj, *frac(m, a + 2)))
    gob2 = [t for t in board(pj, mid)['board']['tokens'] if t['name'] == 'Goblin Warrior 1'][0]
    assert (gob2['x'], gob2['y']) == (gob['x'], gob['y'])
    # son jeton choisi : la carte du jeton ; flèche droite = une case
    pj.click('[data-a="tok-mine"]'); settle(pj, 500)
    pj.wait_for_selector('.ct-tokcard', timeout=4000)
    before = [t for t in board(pj, mid)['board']['tokens'] if t['k'] == 'pc'][0]
    pj.locator('.ct-tok.k-pc').focus()
    pj.keyboard.press('ArrowRight'); settle(pj, 800)
    after = [t for t in board(pj, mid)['board']['tokens'] if t['k'] == 'pc'][0]
    assert after['x'] == before['x'] + m['data']['grid']['cell'] and after['y'] == before['y'], (before, after)
    card = pj.locator('.ct-tokcard').inner_text()
    assert 'Tobin' in card and 'Personnage' in card, card
    bad = pj.evaluate(A11Y)
    assert not bad, bad
    no_overflow(pj, 'plateau joueur FR')
    pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 200)
    shot(pj, 'plateau_joueur_fr_390')
    shot(pj, 'plateau_joueur_fr_390_page', full_page=True)

    # ---- le MJ montre l'Ogre : le combattant suit, julien le voit apparaître
    pn.click('.ct-toklist summary'); settle(pn, 300)
    pn.locator('.ct-toklist [data-a="tok-focus"]', has_text='Ogre').click(); settle(pn, 400)
    pn.click('[data-a="tok-hide"]'); settle(pn, 1200)
    pj.wait_for_function("() => document.querySelectorAll('.ct-tok').length === 4", timeout=8000)
    cur = api(pn, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']
    assert [c for c in cur['order'] if c['name'] == 'Ogre'][0]['hidden'] is False
    clean(pj)
    assert not pj.errors, pj.errors

    # ---- export PNG avec les jetons : le MJ a le piège caché (marqué) ; « PNG for players » et julien, jamais
    eye_off = 'M5 86q9-9 18 0q-9 9-18 0zM6 78l16 16'
    n_toks = lambda svg: svg.count('viewBox="0 0 100 100" overflow="visible"')
    n_j = len(board(pj, mid)['board']['tokens'])
    gm_svg = export_svg(pn, '[data-a="ct-png"]:not([data-for])')
    assert n_toks(gm_svg) == 5 and eye_off in gm_svg, n_toks(gm_svg)
    pn.wait_for_function("document.querySelector('#toasts')?.textContent.includes('1 hidden token included')", timeout=5000)
    for_players = export_svg(pn, '[data-a="ct-png"][data-for="players"]')
    assert n_toks(for_players) == n_j and eye_off not in for_players and 'Trap' not in for_players, (n_toks(for_players), n_j)
    assert pj.locator('[data-a="ct-png"][data-for="players"]').count() == 0, 'pas de « PNG pour les joueurs » pour un joueur'
    mine = export_svg(pj, '[data-a="ct-png"]')
    assert n_toks(mine) == n_j and eye_off not in mine, (n_toks(mine), n_j)

    # ---- retour du combat vers la carte : « Battle map » (noah) et « Carte du combat » (julien) dans la vue Combat
    go(pn, f'#/c/{cid}/combat')
    pn.wait_for_selector('.view-combat .so-tomap', timeout=8000)
    assert pn.locator('.so-tomap').count() == 1 and 'Battle map' in pn.inner_text('.so-tomap'), pn.inner_text('.so-ordercard .card-h')
    assert pn.get_attribute('.so-tomap', 'href').endswith('/carte/' + mid) and 'Crypt of Ash' in pn.get_attribute('.so-tomap', 'title')
    no_overflow(pn, 'combat MJ EN avec lien vers la carte')
    pn.click('.so-tomap')
    pn.wait_for_selector('.view-carte .ct-tok', timeout=8000)
    assert pn.evaluate('location.hash').endswith('/carte/' + mid)
    go(pj, f'#/c/{cid}/combat')
    pj.wait_for_selector('.view-combat .so-tomap', timeout=8000)
    assert 'Carte du combat' in pj.inner_text('.so-tomap')
    no_overflow(pj, 'combat joueur FR avec lien vers la carte')
    shot(pj, 'plateau_combat_lien_carte_fr_390')
    clean(pn); clean(pj)
    assert not pn.errors and not pj.errors, (pn.errors, pj.errors)

    # ---- écran de table : la carte cadrée, ses jetons visibles, jamais le piège caché
    dt = st['dt'] = api(pn, 'POST', f'/api/campaigns/{cid}/display-tokens', {'label': 'TV'})['body']
    tok = dt['token']
    ct, pt = new_page(b, w=1280, h=720, real=True, lang='en', hash=f'#/tv/{tok}')
    st['ctxs'].append(ct)
    pt.wait_for_selector('.tv-board .tv-map svg', timeout=10000)
    settle(pt, 800)
    state = api(pt, 'GET', f'/api/display/{tok}')['body']
    assert sorted(t['name'][:5] for t in state['board']['board']['tokens']) == ['Gobli', 'Gobli', 'Ogre', 'Tobin']
    assert 'Trap' not in str(state['board'])
    # jetons : enfants de la carte, ou du groupe de la caméra de l'écran de table (3.0, VP34) ; 3.1 (VP32) : chaque jeton
    # dans son groupe g.cv-jeton (pas à pas, éclair du coup reçu, jeton debout en relief)
    n_tok = pt.evaluate("() => document.querySelectorAll('.tv-board .tv-map > svg > svg, .tv-board .tv-map > svg > .cin-tv-cam > svg, .tv-board .tv-map g.cv-jeton[data-tok] > svg').length")
    assert n_tok == 4, n_tok
    txt = pt.locator('.tv-board').inner_text()
    assert 'Crypt of Ash' in txt
    assert pt.locator('.tv-turn').count() == 1 and pt.locator('.tv-order').count() == 1
    # le tour reste lisible à 3 m à côté du plateau
    fs = pt.evaluate("parseFloat(getComputedStyle(document.querySelector('.tv-turn .tv-big')).fontSize)")
    assert fs >= 40, f'lisible à 3 m : {fs}px'
    shot(pt, 'plateau_tv_1280')
    # ---- hors combat, la carte reste à l'écran et la citation du soir se met à côté (2.2.1, recette de la 2.2)
    cur = api(pn, 'GET', f'/api/campaigns/{cid}/combat')['body'].get('current')
    if cur:
        api(pn, 'POST', f"/api/campaigns/{cid}/combats/{cur['id']}/ops", {'action': 'end'})
    q = api(pn, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'quote', 'title': 'Board quote', 'body': 'Nobody touches the ogre.', 'visibility': 'group', 'data': {'author': 'Noah'}})['body']
    st['quote'] = q['id']
    pt.wait_for_function("!document.querySelector('.tv-turn') && !!document.querySelector('.tv-board .tv-map svg')", timeout=10000)
    settle(pt, 500)
    if q.get('id'):
        pt.wait_for_selector('.tv.tv-hasquote .tv-quote blockquote', timeout=8000)
        assert 'Nobody touches the ogre.' in pt.inner_text('.tv-quote')
        bb, bq = pt.locator('.tv-board').bounding_box(), pt.locator('.tv-quote').bounding_box()
        assert bq['x'] >= bb['x'] + bb['width'] - 2, f'citation à droite de la carte : {bb} {bq}'
        fq = pt.evaluate("parseFloat(getComputedStyle(document.querySelector('.tv-quote blockquote')).fontSize)")
        assert fq >= 40, f'citation lisible à 3 m : {fq}px'
        no_overflow(pt, 'écran de table : carte et citation')
        shot(pt, 'plateau_tv_citation_1280')
    clean(pt)
    assert not pt.errors, pt.errors
