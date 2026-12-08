# -*- coding: utf-8 -*-
"""Lot 6 (3.1) « Carte vivante » (VP8, VP29, VP31, VP32, VP33), contre le VRAI serveur (run.py --real).
Crypte de démonstration (noah, MJ, anglais) : deux salles, un couloir, une mare, des éboulis, un escalier, une porte ;
brouillard sur la salle de droite (un canari « Gobelin secret » posé dessous) ; jetons : Tobin (personnage de julien),
un Ogre, un Goblin caché sous le brouillard ; une torche portée par Tobin. Captures CV_PHASE (avant/apres) : téléphone
390 et PC 1366 dans deux familles (Registre, claire ; Forge, sombre), écran de table 1920 × 1080."""
import json
import math
import os
from lib import test, new_page, login, settle, go, shot, no_overflow, set_prefs

PHASE = os.environ.get('CV_PHASE', 'apres')
COLS, ROWS, S = 20, 11, 40
GRID = [
    '####################',
    '#.......#..........#',
    '#.......#..........#',
    '#..~~...#....%%....#',
    '#..~~...+..........#',
    '#.......#..........#',
    '#.......#....>.....#',
    '###.#####..........#',
    '###.################',
    '###................#',
    '####################',
]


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


def crypte(pn, cid, title='Crypt of Embers', fog=True):
    """Crée la crypte (brouillard sur la salle de droite et le couloir du bas) ; rend l'identifiant de la carte."""
    B = f'/api/campaigns/{cid}'
    rev = ''.join(''.join('r' if (c <= 8 and r <= 7) else 'h' for c in range(COLS)) for r in range(ROWS))
    data = {'grid': {'kind': 'square', 'cols': COLS, 'rows': ROWS, 'cell': S, 'ox': 0, 'oy': 0, 'cells': rle(''.join(GRID))},
            'width': COLS * S, 'height': ROWS * S}
    if fog:
        data['fog'] = {'on': True, 'rev': rle(rev)}
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': title, 'visibility': 'group', 'data': data})
    assert m['status'] == 201, m
    return m['body']['id']


def region(pn, cid):
    """Petite région en hexagones (plaine, forêt, collines, montagnes, eau, marais)."""
    B = f'/api/campaigns/{cid}'
    HC, HR, HS = 12, 8, 34
    hw, hh = round(HS * (1.5 * HC + 0.5)), round(HS * math.sqrt(3) * (HR + 0.5))
    rows = ['ppppffffhhmm', 'pppfffffhhmm', 'ppwwffphhhmm', 'pwwwpppphhhm', 'ppwpppsshhhm', 'pppppsssshhh', 'ffpppssspphh', 'fffppppppphh']
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Vale of Reeds', 'visibility': 'group', 'data': {
        'grid': {'kind': 'hex', 'orient': 'flat', 'cols': HC, 'rows': HR, 'cell': HS, 'ox': 0, 'oy': 0, 'cells': rle(''.join(rows))}, 'width': hw, 'height': hh}})
    assert m['status'] == 201, m
    return m['body']['id']


def plateau(pn, cid, mid, tob):
    B = f'/api/campaigns/{cid}'
    toks = [
        {'id': 'tobin', 'k': 'pc', 'name': 'Tobin', 'size': 'M', 'ctrl': tob['ownerId'], 'charId': tob['id'], 'x': at(2, 4)[0], 'y': at(2, 4)[1]},
        {'id': 'ogre', 'k': 'monster', 'name': 'Ogre', 'size': 'L', 'x': at(5, 2)[0] + S / 2, 'y': at(5, 2)[1] + S / 2},
        {'id': 'canari', 'k': 'monster', 'name': 'Gobelin secret', 'size': 'M', 'x': at(15, 4)[0], 'y': at(15, 4)[1]},
    ]
    r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': toks})
    assert r['status'] == 200, r
    r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'tplAdd', 'tpl': {'id': 'boule', 'shape': 'sphere', 'x': at(5, 5)[0], 'y': at(5, 5)[1], 'dir': 0, 'size': 10}})
    assert r['status'] == 200, r


@test('carte vivante : captures (crypte et région, 390 et 1366, Registre et Forge, écran de table 1920)', real=True)
def t_captures(b):
    ctxs = []
    st = {}
    try:
        cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
        ctxs.append(cn)
        login(pn, 'noah')
        pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
        cid = st['cid'] = pn.evaluate("location.hash.split('/')[2]")
        B = f'/api/campaigns/{cid}'
        st['pn'] = pn
        mid = st['mid'] = crypte(pn, cid)
        hid = region(pn, cid)
        tob = next(c for c in api(pn, 'GET', f'{B}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')
        plateau(pn, cid, mid, tob)
        for theme in ('registre', 'forge'):
            set_prefs(pn, theme=theme)
            go(pn, f'#/c/{cid}/carte/{mid}')
            pn.wait_for_selector('.ct-tok', timeout=10000); settle(pn, 900)
            pn.locator('.ct-pz').scroll_into_view_if_needed(); settle(pn, 300)
            shot(pn, f'cv_{PHASE}_crypte_mj_{theme}_1366')
            if PHASE == 'apres':
                # sol texturé (motif dessiné dans le dépôt), murs épais avec ombre portée, eau qui ondule
                assert pn.locator('.ct-pz svg.ct-svg pattern[id$="-sol"]').count() == 1
                assert pn.locator('.ct-pz .ct-wall-sh').count() >= 1 and pn.locator('.ct-pz .cv-houle').count() >= 1
            go(pn, f'#/c/{cid}/carte/{hid}')
            pn.wait_for_selector('.ct-pz svg.ct-hex', timeout=10000); settle(pn, 700)
            pn.locator('.ct-pz').scroll_into_view_if_needed(); settle(pn, 300)
            shot(pn, f'cv_{PHASE}_region_mj_{theme}_1366')
            if PHASE == 'apres':
                assert pn.locator('.ct-pz .cv-clair, .ct-pz .cv-ombre').count() >= 1, 'relief ombré des hexagones'
        set_prefs(pn, theme='auto')
        cj, pj = new_page(b, w=390, h=844, real=True)
        ctxs.append(cj)
        login(pj, 'julien'); settle(pj, 400)
        for theme in ('registre', 'forge'):
            set_prefs(pj, theme=theme)
            go(pj, f'#/c/{cid}/carte/{mid}')
            pj.wait_for_selector('.ct-tok', timeout=10000); settle(pj, 900)
            pj.locator('.ct-pz').scroll_into_view_if_needed(); settle(pj, 300)
            shot(pj, f'cv_{PHASE}_crypte_joueur_{theme}_390')
            # QA5 : le canari sous le brouillard n'est jamais rendu (ni jeton, ni nom, ni case)
            assert pj.locator('[data-tok="canari"]').count() == 0 and 'Gobelin secret' not in pj.content()
            if PHASE == 'apres':
                assert pj.locator('.ct-pz .cv-volute').count() >= 1, 'volutes au bord du brouillard'
        set_prefs(pj, theme='auto')
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': True})
        dt = st['dt'] = api(pn, 'POST', f'{B}/display-tokens', {'label': 'TV'})['body']
        ct, pt = new_page(b, w=1920, h=1080, real=True, lang='en', hash=f"#/tv/{dt['token']}")
        ctxs.append(ct)
        pt.wait_for_selector('.tv-board .tv-map svg', timeout=10000); settle(pt, 1200)
        shot(pt, f'cv_{PHASE}_tv_1920')
        assert pt.locator('[data-tok="canari"]').count() == 0 and 'Gobelin secret' not in pt.content()
    finally:
        pn, cid = st.get('pn'), st.get('cid')
        if pn and cid:
            if st.get('mid'):
                api(pn, 'POST', f"/api/campaigns/{cid}/entries/{st['mid']}/board", {'op': 'settings', 'tv': False})
            if st.get('dt'):
                api(pn, 'DELETE', f"/api/campaigns/{cid}/display-tokens/{st['dt']['ref']}")
        for c in ctxs:
            c.close()


# ------------------------------------------------------------ outils des scénarios d'effets
JOURNAL = "() => (window.__carteVivante || { journal: [] }).journal"
IPS_GO = """(ms) => { window.__ips = []; const fin = performance.now() + ms; const f = (t) => { window.__ips.push(t); if (t < fin) requestAnimationFrame(f); }; requestAnimationFrame(f); }"""
IPS_LIRE = """() => { const t = window.__ips || []; return t.length > 2 ? Math.round(((t.length - 1) / ((t[t.length - 1] - t[0]) / 1000)) * 10) / 10 : null; }"""
# alpha le plus fort du canevas des effets dans un rectangle de la carte (unités de carte), rentré de 3 px (bords lissés)
ALPHA = """([x0, y0, x1, y1]) => { const c = document.querySelector('canvas.cv-fx-scene'); const svg = document.querySelector('.ct-pz svg.ct-svg');
  if (!c || !svg) return { max: 0, n: 0, cadre: !!c };
  const M = svg.getScreenCTM(); const k = c.width / innerWidth;
  const a = new DOMPoint(x0, y0).matrixTransform(M), b = new DOMPoint(x1, y1).matrixTransform(M);
  const sx = Math.max(0, Math.floor((Math.min(a.x, b.x) + 3) * k)), sy = Math.max(0, Math.floor((Math.min(a.y, b.y) + 3) * k));
  const ex = Math.min(c.width, Math.ceil((Math.max(a.x, b.x) - 3) * k)), ey = Math.min(c.height, Math.ceil((Math.max(a.y, b.y) - 3) * k));
  if (ex <= sx || ey <= sy) return { max: 0, n: 0, vide: true };
  const d = c.getContext('2d').getImageData(sx, sy, ex - sx, ey - sy).data; let max = 0, n = 0;
  for (let i = 3; i < d.length; i += 4) { if (d[i] > max) max = d[i]; if (d[i] > 6) n++; } return { max, n }; }"""


def entree(p, tid, mode=None, timeout=8000):
    """Attend l'entrée du journal des effets pour ce gabarit (mode facultatif) ; la rend."""
    p.wait_for_function("([id, mode]) => (window.__carteVivante || { journal: [] }).journal.some((j) => j.id === id && (!mode || j.mode === mode))", arg=[tid, mode], timeout=timeout)
    return [j for j in p.evaluate(JOURNAL) if j['id'] == tid][-1]


def tpl(pn, cid, mid, t):
    r = api(pn, 'POST', f'/api/campaigns/{cid}/entries/{mid}/board', {'op': 'tplAdd', 'tpl': t})
    assert r['status'] == 200, r


def ouvrir(p, cid, mid):
    go(p, f'#/c/{cid}/carte/{mid}')
    p.wait_for_selector('.ct-tok', timeout=10000); settle(p, 900)
    p.locator('.ct-pz').scroll_into_view_if_needed(); settle(p, 400)


def tobin(pn, cid):
    return next(c for c in api(pn, 'GET', f'/api/campaigns/{cid}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')


IPS = {}


@test('carte vivante : sorts (Boule de feu jouée sur sa zone, jamais hors de la vue du joueur, version fixe, projectiles, rien dans le noir, i/s)', real=True)
def t_sorts(b):
    ctxs = []
    st = {}
    try:
        cn, pn = new_page(b, w=1366, h=900, real=True, lang='en', reduced=False)
        ctxs.append(cn)
        login(pn, 'noah')
        pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
        cid = pn.evaluate("location.hash.split('/')[2]")
        mid = crypte(pn, cid, title='Crypt of Sparks')
        plateau(pn, cid, mid, tobin(pn, cid))
        # le MJ prépare son gabarit : le sort règle forme, taille, type (et les fléchettes de Projectile magique)
        ouvrir(pn, cid, mid)
        pn.click('[data-a="bt-tool"][data-t="tpl"]'); settle(pn, 400)
        pn.fill('#bt-sort', 'Fireball'); settle(pn, 500)
        assert pn.locator('input[name="bt-shape"][value="sphere"]').is_checked()
        assert pn.eval_on_selector('#bt-fx', 'e => e.value') == 'fire', pn.eval_on_selector('#bt-fx', 'e => e.outerHTML.slice(0, 600)')
        pn.fill('#bt-sort', 'Magic Missile'); settle(pn, 500)
        assert pn.locator('input[name="bt-shape"][value="line"]').is_checked()
        assert pn.eval_on_selector('#bt-fx', 'e => e.value') == 'force' and pn.eval_on_selector('#bt-ray', 'e => e.value') == '3'
        pn.click('[data-a="bt-tool"][data-t=""]'); settle(pn, 300)
        # julien, PC, thème sombre (Forge), animations normales ; processeur ralenti ×4 pour les i/s
        cj, pj = new_page(b, w=1366, h=900, real=True, reduced=False)
        ctxs.append(cj)
        login(pj, 'julien'); settle(pj, 400)
        set_prefs(pj, theme='forge')
        ouvrir(pj, cid, mid)
        cdp = cj.new_cdp_session(pj)
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
        settle(pj, 600)
        pj.evaluate(IPS_GO, 2500); pj.wait_for_timeout(2700)
        IPS['repos'] = pj.evaluate(IPS_LIRE)
        # ---- Boule de feu : sphère de 20 pieds au bord de la salle révélée (une partie de la zone est sous le brouillard)
        pj.evaluate(IPS_GO, 2200)
        fb = {'id': 'fb', 'shape': 'sphere', 'x': at(6, 3)[0], 'y': at(6, 3)[1], 'dir': 0, 'size': 20, 'fx': 'fire', 'sp': 'Fireball'}
        tpl(pn, cid, mid, fb)
        e = entree(pj, 'fb')
        assert e['mode'] == 'particules' and e['type'] == 'fire' and e['forme'] == 'sphere', e
        assert 0 < e['visibles'] < e['cases'], f'zone en partie cachée : {e}'
        hors = [9 * S, 0, COLS * S, ROWS * S]  # salle de droite, jamais révélée à julien
        dans = [1 * S, 1 * S, 8 * S, 7 * S]
        vus, caches = [], []
        for k in range(8):
            pj.wait_for_timeout(110)
            vus.append(pj.evaluate(ALPHA, dans)['max']); caches.append(pj.evaluate(ALPHA, hors)['max'])
            if k in (1, 3, 6):
                shot(pj, f'cv_fx_boule_feu_{k}_forge_1366')
        assert max(vus) > 40, f"l'effet est dessiné sur la zone vue : {vus}"
        assert max(caches) == 0, f'rien sous le brouillard : {caches}'
        pj.wait_for_timeout(2400)
        IPS['boule_de_feu'] = pj.evaluate(IPS_LIRE)
        fx = pj.evaluate('() => window.__carteFx')
        IPS['qualite'] = fx['qualite']; IPS['mesures_internes'] = fx['fps']
        assert any(j['forme'] == 'sphere' and j['particules'] > 0 for j in fx['journal']), fx
        # le MJ voit toute la zone (rien ne lui est caché), avec la secousse de l'explosion
        g = entree(pn, 'fb')
        assert g['visibles'] == g['cases'] and g['secousse'] is True, g
        # ---- Projectile magique : trois traits de lumière de Tobin vers l'Ogre
        pj.evaluate(IPS_GO, 2000)
        tpl(pn, cid, mid, {'id': 'mm', 'shape': 'line', 'x': at(2, 4)[0], 'y': at(2, 4)[1], 'dir': -35, 'size': 20, 'fx': 'force', 'sp': 'Magic Missile', 'ray': 3})
        e = entree(pj, 'mm')
        assert e['type'] == 'force' and e['forme'] == 'rayon' and e['secousse'] is False, e
        pj.wait_for_timeout(260); shot(pj, 'cv_fx_projectiles_forge_1366')
        pj.wait_for_timeout(1900)
        IPS['projectiles'] = pj.evaluate(IPS_LIRE)
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 1})
        # ---- dans le noir : le serveur ne transmet pas le gabarit ; ni effet, ni nom, ni lueur chez julien
        tpl(pn, cid, mid, {'id': 'noir', 'shape': 'sphere', 'x': at(15, 4)[0], 'y': at(15, 4)[1], 'dir': 0, 'size': 10, 'fx': 'fire', 'sp': 'Canari secret'})
        g = entree(pn, 'noir')
        assert g['mode'] == 'particules', g
        pj.wait_for_timeout(1500)
        seen = api(pj, 'GET', f'/api/campaigns/{cid}/entries/{mid}/board')['body']
        assert 'noir' not in str(seen) and 'Canari' not in str(seen) and 'Gobelin secret' not in str(seen), seen
        assert not [j for j in pj.evaluate(JOURNAL) if j['id'] == 'noir'], 'aucune trace chez julien'
        assert pj.locator('[data-tpl="noir"]').count() == 0 and 'Canari secret' not in pj.content() and 'Gobelin secret' not in pj.content()
        assert pj.evaluate(ALPHA, hors)['max'] == 0
        # ---- animations réduites : version fixe (fondu bref, sans particules ni secousse) ; « Aucune » : image fixe
        set_prefs(pj, motion='reduced')
        tpl(pn, cid, mid, {'id': 'fb2', 'shape': 'sphere', 'x': at(4, 2)[0], 'y': at(4, 2)[1], 'dir': 0, 'size': 10, 'fx': 'fire', 'sp': 'Fireball'})
        e = entree(pj, 'fb2')
        assert e['mode'] == 'fixe' and e['secousse'] is False, e
        pj.wait_for_timeout(500); shot(pj, 'cv_fx_boule_feu_fixe_forge_1366')
        last = [j for j in pj.evaluate('() => window.__carteFx.journal') if j['id'].endswith('|fb2')][-1]
        assert last['mode'] == 'reduit' and last['particules'] == 0, last
        set_prefs(pj, motion='none')
        tpl(pn, cid, mid, {'id': 'cold', 'shape': 'cone', 'x': at(2, 2)[0], 'y': at(2, 2)[1], 'dir': 0, 'size': 15, 'fx': 'cold', 'sp': 'Cone of Cold'})
        e = entree(pj, 'cold')
        assert e['mode'] == 'fixe', e
        last = [j for j in pj.evaluate('() => window.__carteFx.journal') if j['id'].endswith('|cold')][-1]
        assert last['mode'] == 'aucun' and last['particules'] == 0, last
        set_prefs(pj, motion='normal', theme='auto')
        for p in (pn, pj):
            clean(p)
        assert not pn.errors and not pj.errors, (pn.errors, pj.errors)
        os.makedirs(os.path.dirname(os.path.abspath(__file__)) + '/../shots', exist_ok=True)
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shots', f'cv_ips_{PHASE}.json'), 'w') as f:
            json.dump(IPS, f)
        print('  i/s (×4) :', IPS)
    finally:
        for c in ctxs:
            c.close()


@test('carte vivante : jetons vivants (poison, concentration, tour, coup reçu ; rien de ce que le MJ cache)', real=True)
def t_jetons(b):
    ctxs = []
    st = {}
    try:
        cn, pn = new_page(b, w=1366, h=900, real=True, lang='en', reduced=False)
        ctxs.append(cn)
        login(pn, 'noah')
        pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
        cid = st['cid'] = pn.evaluate("location.hash.split('/')[2]")
        B = f'/api/campaigns/{cid}'
        st['pn'] = pn
        cur = api(pn, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pn, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        mid = crypte(pn, cid, title='Crypt of Breath')
        tob = tobin(pn, cid)
        plateau(pn, cid, mid, tob)
        cb = api(pn, 'POST', f'{B}/combats', {'name': 'Crypt', 'combatants': [{'kind': 'pc', 'characterId': tob['id'], 'init': 18}, {'kind': 'npc', 'name': 'Ogre', 'init': 8, 'hp': 59, 'ac': 11}]})
        assert cb['status'] in (200, 201), cb
        cbid = st['cb'] = cb['body']['id']
        order = {('Tobin' if c['name'].startswith('Tobin') else c['name']): c['id'] for c in cb['body']['order']}
        r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'link', 'links': [{'id': 'tobin', 'combatantId': order['Tobin']}, {'id': 'ogre', 'combatantId': order['Ogre']}]})
        assert r['status'] == 200, r
        assert api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'conditions', 'args': {'id': order['Ogre'], 'conditions': ['poisoned']}})['status'] == 200
        cj, pj = new_page(b, w=390, h=844, real=True, reduced=False)
        ctxs.append(cj)
        login(pj, 'julien'); settle(pj, 400)
        A = f"{B}/characters/{tob['id']}/actions"
        st['A'], st['pj'] = A, pj
        r = api(pj, 'POST', A, {'action': 'concentration', 'args': {'spell': 'Bless', 'on': True}})
        assert r['status'] == 200, r
        ouvrir(pn, cid, mid)
        tk = lambda p, i: f'.ct-tok[data-tok="{i}"]'  # noqa: E731
        pn.wait_for_selector(f"{tk(pn, 'ogre')} .cv-et-poison", timeout=8000)
        pn.wait_for_selector(f"{tk(pn, 'tobin')} .cv-et-conc", timeout=8000)
        assert pn.locator(f"{tk(pn, 'tobin')} .cv-tour").count() == 1, 'anneau du tour (Tobin, initiative 18)'
        assert pn.locator(f"{tk(pn, 'ogre')} .cv-tour").count() == 0
        assert pn.locator('.ct-tok .cv-souffle').count() >= 2
        shot(pn, 'cv_jetons_mj_registre_1366')
        set_prefs(pj, theme='forge')
        ouvrir(pj, cid, mid)
        pj.wait_for_selector(f"{tk(pj, 'tobin')} .cv-et-conc", timeout=8000)
        pj.wait_for_selector(f"{tk(pj, 'ogre')} .cv-et-poison", timeout=8000)
        assert pj.locator(f"{tk(pj, 'tobin')} image, {tk(pj, 'tobin')} svg svg").count() >= 1, 'portrait de Tobin'
        shot(pj, 'cv_jetons_joueur_forge_390')
        # coup reçu par l'Ogre (PV cachés aux joueurs) : éclair et recul chez le MJ seulement
        assert api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'update', 'args': {'id': order['Ogre'], 'damage': 9}})['status'] == 200
        pn.wait_for_function("(id) => window.__carteVivante.journal.some((j) => j.type === 'touche' && j.id === id)", arg=order['Ogre'], timeout=8000)
        pn.wait_for_timeout(90); shot(pn, 'cv_touche_mj_registre_1366')
        pj.wait_for_timeout(1500)
        assert not [j for j in pj.evaluate(JOURNAL) if j.get('type') == 'touche' and j['id'] == order['Ogre']], 'les PV cachés ne se trahissent pas'
        # coup reçu par Tobin (julien voit ses PV) : éclair et recul chez lui
        assert api(pj, 'POST', A, {'action': 'damage', 'args': {'amount': 3}})['status'] == 200
        pj.wait_for_function("(id) => window.__carteVivante.journal.some((j) => j.type === 'touche' && j.id === id && j.mode === 'normal')", arg=order['Tobin'], timeout=8000)
        anims = pj.evaluate(f"""() => document.querySelector('{tk(pj, 'tobin')}').getAnimations().map((a) => a.effect.getKeyframes().map((k) => k.filter || '').join('|'))""")
        assert any('brightness' in a for a in anims), anims
        pj.wait_for_timeout(60); shot(pj, 'cv_touche_joueur_forge_390')
        # animations réduites : une lueur rouge brève, sans recul
        set_prefs(pj, motion='reduced')
        assert api(pj, 'POST', A, {'action': 'damage', 'args': {'amount': 1}})['status'] == 200
        pj.wait_for_function("(id) => window.__carteVivante.journal.some((j) => j.type === 'touche' && j.id === id && j.mode === 'reduit')", arg=order['Tobin'], timeout=8000)
        # le MJ cache l'état de l'Ogre (combattant caché) : son jeton et ses états disparaissent chez julien
        assert api(pn, 'POST', f'{B}/combats/{cbid}/ops', {'action': 'update', 'args': {'id': order['Ogre'], 'hidden': True}})['status'] == 200
        pj.wait_for_function("() => !document.querySelector('.ct-tok[data-tok=\"ogre\"]')", timeout=8000)
        assert pj.locator('.cv-et-poison').count() == 0
        set_prefs(pj, motion='normal', theme='auto')
        for p in (pn, pj):
            clean(p)
        assert not pn.errors and not pj.errors, (pn.errors, pj.errors)
    finally:
        pn, cid = st.get('pn'), st.get('cid')
        if st.get('pj') and st.get('A'):
            api(st['pj'], 'POST', st['A'], {'action': 'concentration', 'args': {'on': False}})
            api(st['pj'], 'POST', st['A'], {'action': 'heal', 'args': {'amount': 4}})
        if pn and st.get('cb'):
            api(pn, 'POST', f"/api/campaigns/{cid}/combats/{st['cb']}/ops", {'action': 'end', 'args': {}})
        for c in ctxs:
            c.close()


SCREEN = """([x, y]) => { const p = new DOMPoint(x, y).matrixTransform(document.querySelector('.ct-pz svg.ct-svg').getScreenCTM()); return [p.x, p.y]; }"""


@test('carte vivante : plateau en relief (bouton, Maj + souris, mesure exacte, retour à plat ; écran de table par la régie)', real=True)
def t_relief(b):
    ctxs = []
    st = {}
    try:
        cn, pn = new_page(b, w=1366, h=900, real=True, lang='en', reduced=False)
        ctxs.append(cn)
        login(pn, 'noah')
        pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
        cid = st['cid'] = pn.evaluate("location.hash.split('/')[2]")
        B = f'/api/campaigns/{cid}'
        st['pn'] = pn
        mid = st['mid'] = crypte(pn, cid, title='Crypt of Heights')
        plateau(pn, cid, mid, tobin(pn, cid))
        ouvrir(pn, cid, mid)
        assert pn.locator('.ct-pz[data-relief]').count() == 0, 'vue de dessus par défaut'
        pn.click('[data-a="ct-relief"]'); settle(pn, 700)
        assert pn.locator('.ct-pz[data-relief="1"]').count() == 1
        assert pn.locator('.ct-pz .cv-murs3d').count() == 1, 'murs en volume'
        assert pn.get_attribute('[data-a="ct-relief"]', 'aria-pressed') == 'true'
        tf = pn.eval_on_selector('.ct-pz > .mj-pz-layer', 'e => getComputedStyle(e).transform')
        assert tf.startswith('matrix(') and tf != 'none', tf
        # jeton debout : son pied sur le centre de sa case
        foot = pn.evaluate("""() => { const r = document.querySelector('.ct-tok[data-tok="tobin"]').getBoundingClientRect(); return [r.x + r.width / 2, r.bottom]; }""")
        cen = pn.evaluate(SCREEN, at(2, 4))
        assert abs(foot[0] - cen[0]) < 6 and abs(foot[1] - cen[1]) < 8, (foot, cen)
        shot(pn, 'cv_relief_mj_registre_1366')
        # Maj + souris : la vue tourne (gauche-droite) et s'incline (haut-bas)
        r0 = pn.eval_on_selector('.ct-pz > .mj-pz-layer', "e => e.style.getPropertyValue('--cv-r')")
        a = pn.evaluate(SCREEN, at(10, 8))
        pn.keyboard.down('Shift')
        pn.mouse.move(a[0], a[1]); pn.mouse.down(); pn.mouse.move(a[0] + 120, a[1] - 30, steps=8); pn.mouse.up()
        pn.keyboard.up('Shift'); settle(pn, 400)
        r1 = pn.eval_on_selector('.ct-pz > .mj-pz-layer', "e => e.style.getPropertyValue('--cv-r')")
        assert r1 and r1 != r0, (r0, r1)
        shot(pn, 'cv_relief_tourne_mj_registre_1366')
        # la règle reste exacte : de Tobin à trois cases à droite, dans la vue tournée et inclinée
        pn.click('[data-a="bt-tool"][data-t="ruler"]'); settle(pn, 300)
        p0, p1 = pn.evaluate(SCREEN, at(2, 4)), pn.evaluate(SCREEN, at(5, 4))
        pn.mouse.move(p0[0], p0[1]); pn.mouse.down(); pn.mouse.move(p1[0], p1[1], steps=10); pn.mouse.up(); settle(pn, 500)
        out = pn.locator('.ct-rulerout').inner_text()
        assert '3 squares' in out and '15 ft' in out, out
        pn.click('[data-a="bt-tool"][data-t=""]'); settle(pn, 300)
        # retour à plat d'un geste
        pn.click('[data-a="ct-relief"]'); settle(pn, 600)
        assert pn.locator('.ct-pz[data-relief]').count() == 0 and pn.locator('.ct-pz .cv-murs3d').count() == 0
        # au téléphone : vue de dessus par défaut
        cj, pj = new_page(b, w=390, h=844, real=True, reduced=False)
        ctxs.append(cj)
        login(pj, 'julien'); settle(pj, 400)
        ouvrir(pj, cid, mid)
        assert pj.locator('.ct-pz[data-relief]').count() == 0
        # ---- écran de table : la régie bascule le relief, puis revient à plat
        for s in api(pn, 'GET', f'{B}/sessions/live')['body']['items']:
            api(pn, 'POST', f"{B}/sessions/{s['id']}/end", {})
        api(pn, 'POST', f'{B}/sessions', {'title': 'Soirée en relief'})
        st['session'] = True
        api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'tv': True})
        dt = st['dt'] = api(pn, 'POST', f'{B}/display-tokens', {'label': 'TV relief'})['body']
        ct, pt = new_page(b, w=1920, h=1080, real=True, lang='en', reduced=False, hash=f"#/tv/{dt['token']}")
        ctxs.append(ct)
        pt.wait_for_selector('.tv-board .tv-map svg', timeout=10000); settle(pt, 800)
        if pt.locator('.cin-tv-m').count():
            pt.keyboard.press('Escape'); settle(pt, 500)
        assert pt.locator('g.cv-relief-tv').count() == 0
        go(pn, f'#/c/{cid}/ecran-mj'); settle(pn, 600)
        if pn.locator('.cin-op').count():
            pn.click('[data-cin-op-skip]'); settle(pn, 300)
        pn.wait_for_selector('.mj-p-regie [data-a="rg-relief"]', timeout=10000)
        pn.locator('.mj-p-regie').scroll_into_view_if_needed()
        pn.click('.mj-p-regie [data-a="rg-relief"]')
        pt.wait_for_selector('g.cv-relief-tv', timeout=8000); settle(pt, 900)
        assert pt.locator('.tv-map .cv-murs3d').count() == 1
        assert 'Gobelin secret' not in pt.content(), 'brouillard intact à l’écran de table'
        shot(pt, 'cv_relief_tv_1920')
        pn.wait_for_selector('.mj-p-regie [data-a="rg-relief"][aria-pressed="true"]', timeout=5000)
        pn.click('.mj-p-regie [data-a="rg-relief"]')
        pt.wait_for_selector('g.cv-relief-tv', state='detached', timeout=8000)
        assert api(pn, 'GET', f'{B}/regie')['body'].get('camera', {}).get('relief') is not True
        for p in (pn, pj, pt):
            clean(p)
        assert not pn.errors and not pj.errors and not pt.errors, (pn.errors, pj.errors, pt.errors)
    finally:
        pn, cid = st.get('pn'), st.get('cid')
        if pn and cid:
            B = f'/api/campaigns/{cid}'
            api(pn, 'POST', f'{B}/regie', {'action': 'camera', 'relief': False})
            if st.get('mid'):
                api(pn, 'POST', f"{B}/entries/{st['mid']}/board", {'op': 'settings', 'tv': False})
            if st.get('dt'):
                api(pn, 'DELETE', f"{B}/display-tokens/{st['dt']['ref']}")
            if st.get('session'):
                for s in api(pn, 'GET', f'{B}/sessions/live')['body'].get('items', []):
                    api(pn, 'POST', f"{B}/sessions/{s['id']}/end", {})
        for c in ctxs:
            c.close()
