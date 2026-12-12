# -*- coding: utf-8 -*-
"""4.0 (chantier finitions-c) : défauts relevés après les apparences.
- Titre de page au téléphone (390 px) : un nom de 30 caractères passe à la ligne entre ses mots (ou à son trait d'union),
  aucun mot n'est coupé, dans les cinq apparences, de jour et de nuit (taille fluide selon la chasse de la police de titre).
- Portrait généré : son fond et son filet lisent la couleur du joueur (variables posées sur le portrait).
- Champ de recherche : le texte saisi commence après la loupe.
- --on-solid : l'encre des états pleins est celle du rôle --sur-etat (contrôlé), dans chaque apparence."""
from lib import test, new_page, login, settle, set_prefs, go, no_overflow, assert_clean, shot

APPS = ['topo', 'taille-douce', 'codex', 'enseigne', 'carnet']
NOM = 'Bartholomew Fizzlewick-Ombrage'


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


MESURE = """() => {
  const h = document.querySelector('.fd-fiche-h h1'); const t = h.firstChild; const coupes = []; let i = 0;
  // un « mot » s'arrête aux espaces et après un trait d'union (coupure permise) ; un mot sur deux lignes est coupé
  for (const w of t.data.split(/(\\s+|(?<=-))/)) {
    if (w && w.trim()) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length);
      if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) coupes.push(w); }
    i += (w || '').length;
  }
  const pt = document.querySelector('.fd-fiche-h .pt-gen'); const cs = getComputedStyle(pt);
  const root = getComputedStyle(document.documentElement);
  return { coupes, taille: parseFloat(getComputedStyle(h).fontSize), deborde: h.scrollWidth > h.clientWidth + 1,
    fond: cs.getPropertyValue('--portrait-fond').trim(), trait: cs.getPropertyValue('--portrait-trait').trim(), teinte: cs.getPropertyValue('--pt-teinte').trim(),
    peint: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none',
    onSolid: root.getPropertyValue('--on-solid').trim(), surEtat: root.getPropertyValue('--sur-etat').trim() };
}"""


@test('finitions-c : titre de page à 390 px avec un nom de 30 caractères, portrait à la couleur du joueur, dans les cinq apparences', real=True)
def t_titre_portrait(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.errors.clear()
    cid = p.evaluate("location.hash.split('/')[2]")
    chars = api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']
    lst = chars.get('items', chars) if isinstance(chars, dict) else chars
    ch = next(c for c in lst if c['name'].startswith('Tobin'))
    assert len(NOM) == 30
    assert api(p, 'PATCH', f"/api/campaigns/{cid}/characters/{ch['id']}", {'name': NOM})['status'] == 200
    vus = {}
    for app in APPS:
        for mode in ('jour', 'nuit'):
            set_prefs(p, look={'jour': app, 'nuit': app, 'mode': mode, 'matiere': 2})
            go(p, f"#/c/{cid}/perso/{ch['id']}")
            p.wait_for_selector('.fd-fiche-h h1')
            p.wait_for_function("(a) => document.documentElement.dataset.apparence === a && document.fonts.status === 'loaded'", arg=app, timeout=10000)
            # la feuille de personnalité de l'apparence est chargée (le portrait y lit ses variables)
            p.wait_for_function("(a) => [...document.styleSheets].some((s) => (s.href || '').includes('apparence-' + a + '-perso'))", arg=app, timeout=10000)
            settle(p, 400)
            m = p.evaluate(MESURE)
            vus[f'{app}@{mode}'] = m
            assert not m['coupes'], f"{app} {mode} : mot coupé {m['coupes']} ({m['taille']} px)"
            assert not m['deborde'], f'{app} {mode} : le titre déborde'
            assert m['taille'] >= 19, f"{app} {mode} : titre trop petit ({m['taille']} px)"
            # portrait : le fond (ou le filet) suit la teinte du joueur, valeur calculée et peinte
            assert m['teinte'] and m['fond'] and m['trait'], f'{app} {mode} : variables du portrait vides {m}'
            assert m['peint'], f'{app} {mode} : portrait sans fond'
            assert m['onSolid'] == m['surEtat'], f'{app} {mode} : --on-solid = --sur-etat ({m})'
            no_overflow(p, f'fiche {app} {mode}')
            if mode == 'jour':
                shot(p, f'finitions_c_titre_{app}')
    # Topo (par défaut) : le fond du portrait est bien la teinte du joueur mêlée à la surface (le défaut : vide)
    assert 'color-mix' in vus['topo@jour']['fond'] or vus['topo@jour']['fond'].startswith('oklab'), vus['topo@jour']
    api(p, 'PATCH', f"/api/campaigns/{cid}/characters/{ch['id']}", {'name': ch['name']})
    set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
    assert_clean(p, 'titres et portraits')
    ctx.close()


@test('finitions-c : le texte d\'un champ de recherche commence après sa loupe (wiki, règles, aide), dans chaque apparence', real=True)
def t_recherche(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.errors.clear()
    cid = p.evaluate("location.hash.split('/')[2]")
    for app in APPS:
        set_prefs(p, look={'jour': app, 'nuit': app, 'mode': 'jour'})
        for h, sel in ((f'#/c/{cid}/wiki', '#wk-q'), (f'#/c/{cid}/regles', '#ou-srd-q'), (f'#/c/{cid}/aide', '#aide-q')):
            go(p, h)
            p.wait_for_selector(sel, timeout=10000)
            p.fill(sel, 'Wagon')
            r = p.evaluate("""(s) => { const i = document.querySelector(s); const ic = i.parentElement.querySelector(':scope > .ic');
              const cs = getComputedStyle(i); const ir = i.getBoundingClientRect(), cr = ic.getBoundingClientRect();
              return { icone: cr.right, texte: ir.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) }; }""", sel)
            assert r['texte'] >= r['icone'] + 4, f"{app} {sel} : le texte ({r['texte']}) passe sous la loupe ({r['icone']})"
        if app == 'topo':
            p.locator('.aide-search').first.screenshot(path=__import__('lib').SHOTS + '/finitions_c_recherche.png')
    set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
    assert_clean(p, 'recherche')
    ctx.close()


@test('finitions-c : Taille-douce et Codex ont leurs propres crans de matière et aides dans les réglages, et chaque cran change la page', real=True)
def t_reglages_td_codex(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    p.errors.clear()
    cid = p.evaluate("location.hash.split('/')[2]")
    attendu = {'taille-douce': ('Hachures', 'Ombres gravées', 'capitales gravées'), 'codex': ('Rubriques', 'Lettrines', 'pied de mouche')}
    for app, (c1, c2, ecr) in attendu.items():
        set_prefs(p, look={'jour': app, 'nuit': app, 'mode': 'jour', 'matiere': 2})
        go(p, f'#/c/{cid}/settings/apparence')
        p.wait_for_selector('.ap-apercus', timeout=10000)
        settle(p, 300)
        assert p.inner_text('.seg label:has(> input[name="look-matiere"][value="1"])').strip() == c1
        assert p.inner_text('.seg label:has(> input[name="look-matiere"][value="2"])').strip() == c2
        textes = p.evaluate("() => [...document.querySelectorAll('.hint, label.check small')].map((h) => h.textContent).join(' ')")
        assert 'balisage' not in textes.lower() and 'courbes' not in textes.lower(), textes
        assert ecr in p.inner_text('label.check:has(input[data-k="ecritures"]) small')
        shot(p, f'finitions_c_reglages_{app}')
    # Taille-douce : l'ombre hachurée à partir de la matière 2, la bande hachurée de l'en-tête en matière 3 ; écritures sobres : capitales droites
    go(p, f'#/c/{cid}/wiki')
    p.wait_for_selector('.view-h h1')
    for m, ombre, bande in ((1, False, False), (2, True, False), (3, True, True)):
        set_prefs(p, look={'jour': 'taille-douce', 'nuit': 'taille-douce', 'mode': 'jour', 'matiere': m})
        p.wait_for_function("(m) => document.documentElement.dataset.matiere === String(m)", arg=m)
        settle(p, 300)
        r = p.evaluate("""() => ({ ombre: getComputedStyle(document.documentElement).getPropertyValue('--heros-ombre-motif').trim(),
          bande: getComputedStyle(document.querySelector('.view-h'), '::after').content })""")
        assert (r['ombre'] not in ('', 'none')) == ombre, (m, r)
        assert (r['bande'] not in ('none', 'normal')) == bande, (m, r)
    set_prefs(p, look={'jour': 'taille-douce', 'nuit': 'taille-douce', 'mode': 'jour', 'matiere': 2, 'ecritures': False})
    settle(p, 300)
    assert p.evaluate("getComputedStyle(document.querySelector('.view-h h1')).fontVariationSettings") == 'normal'
    # Codex : la réglure de l'en-tête en matière 3 seulement
    for m, bande in ((2, False), (3, True)):
        set_prefs(p, look={'jour': 'codex', 'nuit': 'codex', 'mode': 'jour', 'matiere': m})
        p.wait_for_function("(m) => document.documentElement.dataset.matiere === String(m) && document.documentElement.dataset.apparence === 'codex'", arg=m)
        settle(p, 300)
        c = p.evaluate("getComputedStyle(document.querySelector('.view-h'), '::after').content")
        assert (c not in ('none', 'normal')) == bande, (m, c)
    shot(p, 'finitions_c_codex_matiere3')
    set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
    assert_clean(p, 'réglages Taille-douce et Codex')
    ctx.close()


GESTE = """(sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el), ap = getComputedStyle(el, '::after');
  return { geste: el.dataset.geste || '', joue: el.classList.contains('geste-joue'), anim: cs.animationName, ruban: ap.content, rubanAnim: ap.animationName }; }"""


@test('finitions-c : créature découverte, le geste se joue quand le MJ révèle les statistiques (Règles, bestiaire du wiki), propre à chaque apparence, rien avec les animations réduites', real=True)
def t_creature_decouverte(b):
    cN, g = new_page(b, w=1366, h=900, real=True, reduced=False)
    login(g, 'noah')
    g.errors.clear()
    if not g.evaluate("location.hash.startsWith('#/c/')"):
        g.click('a.ccard >> text=Mages de Toulouse'); g.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    cid = g.evaluate("location.hash.split('/')[2]")
    cR, p = new_page(b, w=390, h=844, real=True, reduced=False)
    login(p, 'remy')
    p.errors.clear()
    savedN = g.evaluate("() => window.__GDG.prefs.userPrefs()")
    savedR = p.evaluate("() => window.__GDG.prefs.userPrefs()")
    B = f'/api/campaigns/{cid}'
    crees = []
    mode0 = api(g, 'GET', B)['body']['settings'].get('srdStats')
    try:
        if mode0 not in (None, 'revealed'):
            assert api(g, 'PATCH', B, {'settings': {'srdStats': 'revealed'}})['status'] < 300
        # trois créatures notées par le joueur (publiées au groupe), liées à des monstres que la table n'a pas encore vus
        for titre, mid in (('Ogre du gué', 'ogre'), ('Ours-hibou des ronces', 'owlbear'), ('Gobelours du moulin', 'bugbear-warrior')):
            r = api(p, 'POST', f'{B}/entries', {'type': 'creature', 'title': titre, 'visibility': 'group', 'data': {'srd': {'kind': 'monstre', 'id': mid}}})
            assert r['status'] == 201, r
            crees.append((r['body']['id'], mid))
        (e1, m1), (e2, m2), (e3, m3) = crees
        set_prefs(p, look={'jour': 'carnet', 'nuit': 'carnet', 'mode': 'jour', 'matiere': 2})
        p.wait_for_function("() => document.documentElement.dataset.apparence === 'carnet'", timeout=8000)
        set_prefs(g, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
        g.wait_for_function("() => document.documentElement.dataset.apparence === 'topo'", timeout=8000)

        def reveler(eid):
            g.evaluate(f"location.hash = '#/c/{cid}/wiki/{eid}'")
            g.wait_for_selector('.wk-srd [data-a="wk-srd-reveal"]', timeout=10000); settle(g, 300)
            if g.locator('.wk-srd [data-a="wk-srd-show"][aria-expanded="false"]').count():
                g.click('.wk-srd [data-a="wk-srd-show"]')
            g.wait_for_selector('.wk-srd-stats .ou-statblock', timeout=10000); settle(g, 300)
            avant = g.evaluate(GESTE, '.wk-srd-stats')
            assert avant['geste'] == 'decouverte' and not avant['joue'], f'MJ, fiche ouverte avant de révéler : {avant}'
            g.check('.wk-srd [data-a="wk-srd-reveal"]')
            g.wait_for_selector('.wk-srd-stats.geste-joue[data-geste="decouverte"]', timeout=3000)
            m = g.evaluate(GESTE, '.wk-srd-stats')
            assert m['anim'] == 'topo-decouverte', f'MJ (Topo) : geste de sa fiche ouverte : {m}'

        # 1. Règles : le joueur regarde la fiche de l'ogre, cachée (cadenas, pas de ruban) ; le MJ la révèle : elle paraît et s'épingle
        go(p, f'#/c/{cid}/regles/monstre/{m1}'); p.wait_for_selector('.ou-entry .wk-nostats', timeout=10000); settle(p, 500)
        m = p.evaluate(GESTE, '.card.ou-entry')
        assert m['geste'] == '' and not m['joue'] and m['ruban'] in ('none', 'normal'), f'cachée : ni geste ni ruban : {m}'
        reveler(e1)
        p.wait_for_selector('.card.ou-entry.geste-joue[data-geste="decouverte"] .ou-statblock', timeout=10000)
        m = p.evaluate(GESTE, '.card.ou-entry')
        assert m['anim'] == 'carnet-epingle' and m['rubanAnim'] == 'carnet-ruban' and m['ruban'] not in ('none', 'normal'), f'Règles (Carnet) : {m}'
        shot(p, 'finitions_c_decouverte_regles_390')
        # le geste ne se joue qu'une fois : passé son temps, un nouveau rendu ne le garde pas
        p.wait_for_timeout(3300); go(p, f'#/c/{cid}/regles'); go(p, f'#/c/{cid}/regles/monstre/{m1}')
        p.wait_for_selector('.card.ou-entry .ou-statblock', timeout=10000); settle(p, 300)
        m = p.evaluate(GESTE, '.card.ou-entry')
        assert m['geste'] == 'decouverte' and not m['joue'] and m['ruban'] not in ('none', 'normal'), f'déjà découverte : ruban sans geste : {m}'

        # 2. Bestiaire du wiki : la fiche de l'ours-hibou, cachée ; révélée, le joueur l'affiche : la fiche épinglée joue le geste
        go(p, f'#/c/{cid}/wiki/{e2}'); p.wait_for_selector('.wk-srd .wk-nostats', timeout=10000); settle(p, 500)
        reveler(e2)
        p.wait_for_selector('.wk-srd [data-a="wk-srd-show"]', timeout=10000)
        p.click('.wk-srd [data-a="wk-srd-show"]')
        p.wait_for_selector('.wk-srd-stats.geste-joue[data-geste="decouverte"] .ou-statblock', timeout=10000)
        m = p.evaluate(GESTE, '.wk-srd-stats')
        assert m['anim'] == 'carnet-epingle' and m['rubanAnim'] == 'carnet-ruban' and m['ruban'] not in ('none', 'normal'), f'bestiaire (Carnet) : {m}'
        p.evaluate("document.querySelector('.wk-srd-stats').scrollIntoView({ block: 'center' })")
        shot(p, 'finitions_c_decouverte_bestiaire_390')
        no_overflow(p, 'bestiaire, créature découverte 390')

        # 3. animations réduites : le crochet est posé, aucun geste ne bouge
        set_prefs(p, motion='reduced')
        p.wait_for_function("() => document.documentElement.dataset.motion === 'reduced'", timeout=8000)
        go(p, f'#/c/{cid}/regles/monstre/{m3}'); p.wait_for_selector('.ou-entry .wk-nostats', timeout=10000); settle(p, 500)
        reveler(e3)
        p.wait_for_selector('.card.ou-entry.geste-joue[data-geste="decouverte"] .ou-statblock', timeout=10000)
        m = p.evaluate(GESTE, '.card.ou-entry')
        assert m['anim'] == 'none' and m['rubanAnim'] == 'none', f'animations réduites : {m}'
        assert_clean(p, 'créature découverte (joueur)'); assert_clean(g, 'créature découverte (MJ)')
    finally:
        for eid, _ in crees:
            api(p, 'DELETE', f'{B}/entries/{eid}')
        if mode0 not in (None, 'revealed'):
            api(g, 'PATCH', B, {'settings': {'srdStats': mode0}})
        g.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", savedN)
        p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto', motion: s.motion || 'normal' })", savedR)
        p.wait_for_timeout(800)
        cN.close(); cR.close()


# ------------------------------------------------------------ passage : murs fins et portes arrêtent le jeton d'un joueur
PC, PR, PS = 12, 8, 40            # carte 12 × 8 cases de 40
PW, PH = PC * PS, PR * PS
PORTE = 'v%d' % (3 * (PC + 1) + 6)  # bord gauche de la case (6, 3) : mur est de la pièce
BARRE = 'Un mur ou une porte fermée barre le passage.'


def _rle(s):
    out, i = [], 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out.append(s[i] + (str(j - i) if j - i > 1 else ''))
        i = j
    return ''.join(out)


def _plan_piece():
    """Une pièce de (1, 1) à (5, 6) : murs fins sur son pourtour, une porte fermée sur le mur est (ligne 3)."""
    ev, eh = ['_'] * (PR * (PC + 1)), ['_'] * ((PR + 1) * PC)
    for r in range(1, 7):
        ev[r * (PC + 1) + 1] = 'w'
        ev[r * (PC + 1) + 6] = 'd' if r == 3 else 'w'
    for c in range(1, 6):
        eh[1 * PC + c] = 'w'
        eh[7 * PC + c] = 'w'
    return {'v': 1, 'eh': _rle(''.join(eh)), 'ev': _rle(''.join(ev))}


def _case(c, r):
    return [c * PS + PS / 2, r * PS + PS / 2]


def _ecran(p, c, r):
    """Point de l'écran du centre de la case (c, r), zoom et déplacement de la carte compris."""
    box = p.locator('.ct-pz .mj-pz-layer').bounding_box()
    return box['x'] + box['width'] * (c + .5) / PC, box['y'] + box['height'] * (r + .5) / PR


def _glisse(p, cases, steps=8, pause=0):
    """Glisse à la souris le long des cases données (la première : le jeton saisi)."""
    p.locator('.ct-pz').scroll_into_view_if_needed(); settle(p, 150)
    p.mouse.move(*_ecran(p, *cases[0]))
    p.mouse.down()
    for c in cases[1:]:
        p.mouse.move(*_ecran(p, *c), steps=steps)
        if pause:
            p.wait_for_timeout(pause)
    p.mouse.up()
    settle(p, 700)


def _cellule(p, B, mid):
    t = next(t for t in api(p, 'GET', f'{B}/entries/{mid}/board')['body']['board']['tokens'] if t['id'] == 'tobin')
    return [int(t['x'] // PS), int(t['y'] // PS)]


def _barre_vu(p):
    p.wait_for_function('(m) => [...document.querySelectorAll(".toast")].some((t) => t.textContent.includes(m))', arg=BARRE, timeout=5000)
    p.evaluate('() => document.querySelectorAll(".toast").forEach((t) => t.remove())')


@test('finitions-c : un joueur ne fait pas franchir à son jeton une porte fermée ni un mur fin (glisser, flèches, serveur) ; la porte ouverte, il passe ; le MJ passe outre', real=True)
def t_passage(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    pn.errors.clear()
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Corps de garde', 'visibility': 'group', 'data': {
        'grid': {'kind': 'square', 'cols': PC, 'rows': PR, 'cell': PS, 'ox': 0, 'oy': 0, 'cells': _rle('.' * (PC * PR))},
        'width': PW, 'height': PH, 'plan': _plan_piece()}})
    assert m['status'] == 201, m
    mid = m['body']['id']
    cj = None
    try:
        tob = next(c for c in api(pn, 'GET', f'{B}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')
        tok = {'id': 'tobin', 'k': 'pc', 'name': 'Tobin', 'size': 'M', 'ctrl': tob['ownerId'], 'charId': tob['id'], 'x': _case(5, 3)[0], 'y': _case(5, 3)[1]}
        assert api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': [tok]})['status'] == 200
        assert api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'settings', 'playersMove': True})['status'] == 200

        cj, pj = new_page(b, w=1366, h=900, real=True)
        login(pj, 'julien'); settle(pj, 400)
        pj.errors.clear()   # la page de connexion demande la session avant de se connecter (401 attendu)
        go(pj, f'#/c/{cid}/carte/{mid}')
        pj.wait_for_selector('.ct-tok.k-pc[data-grab]', timeout=10000); settle(pj, 600)
        assert pj.locator('.pl-door').count() == 1
        # ---- porte fermée : le glisser à travers la porte ramène le jeton, avec le message ; rien n'est enregistré
        _glisse(pj, [(5, 3), (8, 3)])
        _barre_vu(pj)
        assert _cellule(pj, B, mid) == [5, 3]
        shot(pj, 'finitions-c-passage-barre-1366')
        # au clavier : flèche droite vers la porte fermée, même refus (le jeton revenu reste choisi : sa carte est ouverte)
        if pj.locator('.ct-tokcard').count() == 0:
            pj.locator('.ct-tok.k-pc').click(); settle(pj, 300)
        pj.wait_for_selector('.ct-tokcard', timeout=4000)
        pj.locator('.ct-tok.k-pc').focus()
        pj.keyboard.press('ArrowRight'); settle(pj, 600)
        _barre_vu(pj)
        assert _cellule(pj, B, mid) == [5, 3]
        # le serveur refuse de lui-même (un client qui ne contrôlerait rien) : 409 « blocked »
        r = api(pj, 'POST', f'{B}/entries/{mid}/board', {'op': 'move', 'id': 'tobin', 'x': _case(8, 3)[0], 'y': _case(8, 3)[1]})
        assert r['status'] == 409 and r['body']['error']['code'] == 'blocked', r
        assert r['body']['error']['message'] == BARRE, r
        settle(pj, 200)
        pj.errors[:] = [e for e in pj.errors if 'status of 409' not in e]   # refus voulu ci-dessus
        # dans la pièce : libre (flèche bas)
        pj.locator('.ct-tok.k-pc').focus()
        pj.keyboard.press('ArrowDown'); settle(pj, 800)
        assert _cellule(pj, B, mid) == [5, 4]
        pj.keyboard.press('ArrowUp'); settle(pj, 800)
        assert _cellule(pj, B, mid) == [5, 3]

        # ---- le MJ ouvre la porte en direct : le joueur la franchit
        assert api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'door', 'edges': [PORTE], 'state': 'o'})['status'] == 200
        pj.wait_for_selector('.pl-leaf', state='attached', timeout=8000); settle(pj, 300)
        _glisse(pj, [(5, 3), (8, 3)])
        assert _cellule(pj, B, mid) == [8, 3], 'par la porte ouverte'
        # tout droit à travers le mur (pas par la porte) : refusé
        _glisse(pj, [(8, 3), (3, 5)])
        _barre_vu(pj)
        assert _cellule(pj, B, mid) == [8, 3]
        # le même but en passant par la porte : les cases du glisser sont envoyées, le serveur les vérifie une à une
        _glisse(pj, [(8, 3), (7, 3), (6, 3), (4, 3), (3, 5)])
        assert _cellule(pj, B, mid) == [3, 5], 'contourné par la porte ouverte'

        # ---- vision activée, porte refermée : le glisser envoie la case visée toutes les 250 ms ; il s'arrête devant la porte
        assert api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'vision', 'on': True, 'ambient': 'bright'})['status'] == 200
        assert api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'door', 'edges': [PORTE], 'state': None})['status'] == 200
        pj.wait_for_selector('.pl-leaf', state='detached', timeout=8000); settle(pj, 400)
        _glisse(pj, [(3, 5), (4, 4), (5, 3), (7, 3), (9, 3)], steps=6, pause=320)
        _barre_vu(pj)
        c, r = _cellule(pj, B, mid)
        assert 1 <= c <= 5 and 1 <= r <= 6, f'le jeton reste dans la pièce : {(c, r)}'
        shot(pj, 'finitions-c-passage-vision-1366')

        # ---- le MJ passe outre : il pose le jeton de l'autre côté de la porte fermée
        r = api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'move', 'id': 'tobin', 'x': _case(8, 3)[0], 'y': _case(8, 3)[1]})
        assert r['status'] == 200, r
        assert _cellule(pj, B, mid) == [8, 3]
        assert_clean(pj, 'passage joueur')
        assert_clean(pn, 'passage MJ')
    finally:
        api(pn, 'DELETE', f'{B}/entries/{mid}')
        if cj:
            cj.close()
        cn.close()


# ------------------------------------------------------------ éditeur : Mur fin et Porte/fenêtre au clavier
def _unrle(s):
    out, i = [], 0
    while i < len(s):
        ch = s[i]; i += 1
        j = i
        while j < len(s) and s[j].isdigit():
            j += 1
        out.append(ch * (int(s[i:j]) if j > i else 1))
        i = j
    return ''.join(out)


def _bords(p, B, mid):
    pl = api(p, 'GET', f'{B}/entries/{mid}')['body']['data'].get('plan') or {}
    return _unrle(pl.get('eh', '_%d' % ((PR + 1) * PC))), _unrle(pl.get('ev', '_%d' % (PR * (PC + 1))))


def _enregistre(p):
    settle(p, 1300)
    p.wait_for_function("() => { const s = document.querySelector('.ct-status'); return s && !/Saving|Enregistrement|pending|attente/.test(s.textContent); }", timeout=10000)
    settle(p, 300)


@test('finitions-c : outils Mur fin et Porte/fenêtre au clavier (flèches pour la case, Alt + flèche pour son bord, Entrée pour poser), annoncé, sans débordement au téléphone', real=True)
def t_bord_clavier(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    pn.errors.clear()
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Keyboard house', 'visibility': 'gm', 'data': {
        'grid': {'kind': 'square', 'cols': PC, 'rows': PR, 'cell': PS, 'ox': 0, 'oy': 0, 'cells': _rle('.' * (PC * PR))},
        'width': PW, 'height': PH}})
    assert m['status'] == 201, m
    mid = m['body']['id']
    ct = None
    try:
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('.view-carte .ct-pz', timeout=10000); settle(pn, 600)
        pn.click('[data-a="ct-mode"][data-m="draw"]'); settle(pn, 500)
        pn.click('label:has(input[name="ct-pal"][value="plan"])'); settle(pn, 400)
        pn.wait_for_selector('[data-a="ct-tool"][data-t="p-wall"][aria-pressed="true"]', timeout=4000)
        # le bord se choisit dans les options de l'outil (haut par défaut) ; l'aide le dit
        assert pn.locator('input[name="ct-bord"][value="n"]').is_checked()
        assert 'Alt + arrow' in pn.inner_text('.ct-kbd')
        # tout au clavier, la carte ayant le focus : la case visée part du centre (6, 4)
        pn.locator('.ct-pz').focus(); settle(pn, 200)
        pn.keyboard.press('Alt+ArrowRight'); settle(pn, 300)
        assert pn.locator('input[name="ct-bord"][value="e"]').is_checked()
        pn.wait_for_function("() => /Right: edge of cell/.test(document.getElementById('sr-live')?.textContent || '')", timeout=3000)
        assert pn.locator('.ct-kbord[data-o="v"]').count() == 1, 'le bord visé est dessiné'
        pn.keyboard.press('Enter'); _enregistre(pn)
        eh, ev = _bords(pn, B, mid)
        assert ev[4 * (PC + 1) + 7] == 'w' and ev.count('w') == 1 and eh.count('w') == 0, (ev, eh)
        # une case à gauche, bord du haut : un second mur ; Entrée encore : il s'en va (bascule, comme un toucher)
        pn.keyboard.press('ArrowLeft'); settle(pn, 150)
        pn.keyboard.press('Alt+ArrowUp'); settle(pn, 200)
        assert pn.locator('.ct-kbord[data-o="h"]').is_visible(), 'bord visé dessiné (carte au focus du clavier)'
        shot(pn, 'finitions-c-bord-clavier-1366')
        pn.keyboard.press('Enter'); _enregistre(pn)
        eh, ev = _bords(pn, B, mid)
        assert eh[4 * PC + 5] == 'w' and eh.count('w') == 1, eh
        pn.keyboard.press('Enter'); _enregistre(pn)
        assert _bords(pn, B, mid)[0].count('w') == 0, 'Entrée une seconde fois retire le mur'
        # outil Porte/fenêtre (touche 2), porte fermée par défaut : sur le mur est de la case (6, 4)
        pn.keyboard.press('2'); settle(pn, 300)
        pn.wait_for_selector('[data-a="ct-tool"][data-t="p-door"][aria-pressed="true"]', timeout=3000)
        assert pn.locator('input[data-a="pl-opening"][value="d"]').is_checked()
        pn.locator('.ct-pz').focus()
        pn.keyboard.press('ArrowRight'); settle(pn, 150)
        pn.keyboard.press('Alt+ArrowRight'); settle(pn, 200)
        pn.keyboard.press('Enter'); _enregistre(pn)
        ev = _bords(pn, B, mid)[1]
        assert ev[4 * (PC + 1) + 7] == 'd', ev[4 * (PC + 1):5 * (PC + 1)]
        # le bord choisi à la souris dans les options vaut aussi pour Entrée : une fenêtre en bas de la case
        pn.click('label:has(input[data-a="pl-opening"][value="n"])'); settle(pn, 200)
        pn.click('label:has(input[name="ct-bord"][value="s"])'); settle(pn, 200)
        pn.locator('.ct-pz').focus()
        pn.keyboard.press('Enter'); _enregistre(pn)
        eh = _bords(pn, B, mid)[0]
        assert eh[5 * PC + 6] == 'n', eh[5 * PC:6 * PC]
        # annuler (Ctrl+Z) retire la fenêtre
        pn.keyboard.press('Control+z'); _enregistre(pn)
        assert _bords(pn, B, mid)[0][5 * PC + 6] == '_'
        assert_clean(pn, 'éditeur au clavier')

        # téléphone (390) : les options de l'outil Porte/fenêtre, bord compris, tiennent sans débordement
        ct, pt = new_page(b, w=390, h=844, real=True, lang='en', touch=True)
        login(pt, 'noah'); settle(pt, 400)
        go(pt, f'#/c/{cid}/carte/{mid}')
        pt.wait_for_selector('.view-carte .ct-pz', timeout=10000); settle(pt, 600)
        pt.click('[data-a="ct-mode"][data-m="draw"]'); settle(pt, 500)
        pt.click('label:has(input[name="ct-pal"][value="plan"])'); settle(pt, 400)
        pt.click('[data-a="ct-tool"][data-t="p-door"]'); settle(pt, 300)
        pt.wait_for_selector('input[name="ct-bord"]', state='attached', timeout=3000)
        no_overflow(pt, 'options Porte/fenêtre 390')
        petits = pt.evaluate('''() => [...document.querySelectorAll('.ct-bordf label')].map((e) => e.getBoundingClientRect()).filter((r) => r.height < 43.5).length''')
        assert petits == 0, f'{petits} choix de bord de moins de 44 px'
        shot(pt, 'finitions-c-bord-options-390', full_page=True)
    finally:
        api(pn, 'DELETE', f'{B}/entries/{mid}')
        if ct:
            ct.close()
        cn.close()


# ------------------------------------------------------------ export PNG : mobilier et portraits dans l'image
def _png_uni(w, h, rgb):
    """Petite image PNG d'une seule couleur, écrite à la main."""
    import struct
    import zlib
    rows = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


ENVOI = """async ([url, name, b64]) => { const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const fd = new FormData(); fd.append('name', name); fd.append('visibility', 'group'); fd.append('file', new Blob([bin], { type: 'image/png' }), name);
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd }); return { status: r.status, body: await r.json().catch(() => null) }; }"""
CAPTURE = """() => { window.__svgs = []; const orig = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { if (b && b.type === 'image/svg+xml') b.text().then((t) => window.__svgs.push(t)); return orig(b); }; }"""


@test('finitions-c : export PNG de la carte : le mobilier du plan et le portrait d\'un jeton sont dans l\'image (aucune ressource laissée à une adresse)', real=True)
def t_export_png(b):
    import base64
    import io
    import os
    from PIL import Image
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    pn.errors.clear()
    cid = pn.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    plan = _plan_piece()
    plan['items'] = [{'id': 'o1', 't': 'table', 'c': 2, 'r': 2}, {'id': 'o2', 't': 'tonneau', 'c': 2, 'r': 5}]
    m = api(pn, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Corps de garde meublé', 'visibility': 'group', 'data': {
        'grid': {'kind': 'square', 'cols': PC, 'rows': PR, 'cell': PS, 'ox': 0, 'oy': 0, 'cells': _rle('.' * (PC * PR))},
        'width': PW, 'height': PH, 'plan': plan}})
    assert m['status'] == 201, m
    mid = m['body']['id']
    cj, tob = None, None
    try:
        tob = next(c for c in api(pn, 'GET', f'{B}/characters')['body']['items'] if c['name'].startswith('Tobin') and c.get('ownerName') == 'Julien')
        tok = {'id': 'tobin', 'k': 'pc', 'name': 'Tobin', 'size': 'M', 'ctrl': tob['ownerId'], 'charId': tob['id'], 'x': _case(8, 3)[0], 'y': _case(8, 3)[1]}
        assert api(pn, 'POST', f'{B}/entries/{mid}/board', {'op': 'add', 'tokens': [tok]})['status'] == 200
        # le joueur donne un portrait (magenta uni) à son personnage
        cj, pj = new_page(b, w=1366, h=900, real=True)
        login(pj, 'julien'); settle(pj, 300)
        r = pj.evaluate(ENVOI, [f'{B}/assets', 'portrait.png', base64.b64encode(_png_uni(64, 64, (255, 0, 255))).decode()])
        assert r['status'] in (200, 201), r
        aid = (r['body'].get('asset') or r['body'])['id']
        r = api(pj, 'PATCH', f"{B}/characters/{tob['id']}", {'portrait': aid})
        assert r['status'] == 200, r
        # le MJ ouvre la carte : le portrait est dans le jeton à l'écran ; il exporte en PNG
        go(pn, f'#/c/{cid}/carte/{mid}')
        pn.wait_for_selector('.view-carte .ct-tok', timeout=10000)
        pn.wait_for_selector('.ct-tok image', state='attached', timeout=8000); settle(pn, 500)
        pn.evaluate(CAPTURE)
        with pn.expect_download() as dl:
            pn.click('[data-a="ct-png"]:not([data-for])')
        pn.wait_for_function('() => window.__svgs.length >= 1', timeout=8000)
        settle(pn, 300)
        svg = pn.evaluate('window.__svgs[window.__svgs.length - 1]')
        assert svg.count('data-pl-item=') == 2, 'les deux meubles sont dessinés dans l\'image'
        import re
        ext = re.findall(r'\shref="(?!#|data:)([^"]+)"', svg)
        assert not ext, f'ressources laissées à une adresse : {ext[:3]}'
        assert 'href="data:image/png;base64,' in svg, 'portrait intégré'
        # dans le PNG : le centre du jeton est magenta (le portrait), les meubles sont tracés à l'encre sur le sol
        im = Image.open(io.BytesIO(open(dl.value.path(), 'rb').read())).convert('RGB')
        k = im.width / PW
        px = im.getpixel((int(_case(8, 3)[0] * k), int(_case(8, 3)[1] * k)))
        assert px[0] > 200 and px[1] < 80 and px[2] > 200, f'portrait absent du PNG : {px}'
        table = [im.getpixel((int((2 * PS + x) * k), int((2 * PS + PS / 2) * k))) for x in range(2, PS - 2)]
        assert min(sum(p) for p in table) < 200, 'le contour de la table est tracé'
        os.makedirs(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shots'), exist_ok=True)
        im.thumbnail((1200, 1200))
        im.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'shots', 'finitions-c-export-png.png'))
        assert_clean(pn, 'export PNG')
    finally:
        if cj and tob:
            api(pj, 'PATCH', f"{B}/characters/{tob['id']}", {'portrait': None})
        api(pn, 'DELETE', f'{B}/entries/{mid}')
        if cj:
            cj.close()
        cn.close()
