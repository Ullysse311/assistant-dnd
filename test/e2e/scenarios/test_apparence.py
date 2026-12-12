# -*- coding: utf-8 -*-
"""Apparence 4.0 (chantier socle-v4, puis premium-socle) : Réglages → Apparence.
- Seules les apparences actives sont proposées (Atlas, Veillée, Sylve, Arcanes, Estampe ; identifiants topo, enseigne,
  carnet, codex, taille-douce) ; chaque vignette de choix montre déjà les couleurs de son apparence.
- premium-socle (étape 0 de la charte haut de gamme) : une seule police d'outil (Instrument Sans) et une serif par apparence
  pour les titres de page ; plus de réglage de matière ni d'écritures (la valeur enregistrée est lue et ignorée :
  data-matiere="0", data-ecritures="sobres") ; accents du prototype, un accent disparu reprend son voisin (glace → prusse,
  laiton → cuivre, lapis → améthyste). Les tests des costumes (cadre de bois, ardoises à la craie, titres à la main) sont
  adaptés : ils vérifient maintenant que ces costumes, liés à la matière et aux écritures, ne s'affichent plus, et que les
  gestes (horloges, dés, créature découverte), eux, restent.
- Jour, nuit, appareil : data-mode sur <html> suit le choix, et le mode de l'appareil en « Comme l'appareil ».
- Couleur des actions, densité, contraste : attributs de <html>, couleur d'action effectivement changée.
- Aperçu vivant : un extrait de fiche et de carte de jour et de nuit, avec les choix.
- Persistance : la préférence (prefs.look) est relue après rechargement, nettoyée par le serveur.
- Anciens thèmes : un thème 3.x enregistré est traduit (mode, accent) sans rien perdre."""
from lib import test, new_page, login, settle, set_prefs, go, no_overflow, assert_clean, shot


def attrs(p):
    return p.evaluate("""() => { const d = document.documentElement.dataset; return { apparence: d.apparence, mode: d.mode, accent: d.accent,
      matiere: d.matiere, densite: d.densite, contraste: d.contraste, ecritures: d.ecritures || '' }; }""")


def action(p):
    return p.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--action').trim()")


def ouvrir(p):
    cid = p.evaluate("location.hash.split('/')[2]")
    go(p, f'#/c/{cid}/settings/apparence')
    p.wait_for_selector('.ap-apercus', timeout=10000)
    settle(p, 300)
    return cid


@test('apparence : seules les apparences actives sont proposées ; aperçu de jour et de nuit', real=True)
def t_apparence_choix(b):
    for w in (390, 1366):
        ctx, p = new_page(b, w=w, h=844 if w < 900 else 900, real=True)
        login(p, 'remy')
        p.errors.clear()  # le 401 attendu de /api/me avant la connexion
        ouvrir(p)
        noms = p.eval_on_selector_all('.ap-carte-choix input', 'els => els.map((e) => e.value)')
        assert {'topo', 'taille-douce', 'codex', 'enseigne', 'carnet'} <= set(noms), noms
        assert set(noms) <= {'topo', 'enseigne', 'carnet', 'taille-douce', 'codex'}, noms
        assert noms.count('topo') == 2, 'une carte par apparence, pour le jour et pour la nuit'
        # les vignettes portent les couleurs de leur apparence (feuilles préchargées) : Codex n'a pas le fond de Topo
        p.wait_for_function("""() => { const f = (id) => getComputedStyle(document.querySelector(`.ap-vignette[data-apparence="${id}"][data-mode="jour"]`)).backgroundColor;
            return f('codex') !== f('topo') && f('taille-douce') !== f('topo'); }""", timeout=8000)
        modes = p.eval_on_selector_all('.ap-apercu', 'els => els.map((e) => e.dataset.mode)')
        assert modes == ['jour', 'nuit'], modes
        # l'aperçu de nuit a bien les couleurs de nuit (fond foncé), celui de jour les couleurs de jour
        fonds = p.eval_on_selector_all('.ap-apercu', "els => els.map((e) => getComputedStyle(e).backgroundColor)")
        clartes = [lum(f) for f in fonds]
        assert clartes[0] > clartes[1] + 300, fonds
        assert len(p.query_selector_all('.ap-accent input')) == 6
        assert not p.query_selector('.thpick, [data-a="set-theme"]'), 'plus de choix parmi les anciens thèmes'
        no_overflow(p, f'apparence {w}')
        shot(p, f'apparence_{w}')
        assert_clean(p, f'apparence {w}')
        ctx.close()


@test('apparence : jour, nuit, appareil, couleur des actions, densité, contraste ; plus de matière ni d’écritures ; gardés après rechargement', real=True)
def t_apparence_reglages(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, scheme='dark')
    login(p, 'remy')
    p.errors.clear()  # le 401 attendu de /api/me avant la connexion
    saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
    try:
        set_prefs(p, look=None, theme='auto')
        ouvrir(p)
        assert attrs(p)['mode'] == 'nuit', 'appareil sombre : nuit'
        p.click('.seg label:has(> input[name="look-mode"][value="jour"])'); settle(p, 400)
        assert attrs(p)['mode'] == 'jour'
        avant = action(p)
        p.click('.ap-accent:has(input[value="gentiane"])'); settle(p, 400)
        assert attrs(p)['accent'] == 'gentiane'
        assert action(p) != avant, 'la couleur des actions a changé'
        # premium-socle : la matière et les écritures ne se règlent plus ; toujours aucune matière, écritures sobres
        assert not p.query_selector('input[name="look-matiere"], input[data-k="ecritures"]'), 'plus de réglage de matière ni d’écritures'
        assert attrs(p)['matiere'] == '0' and attrs(p)['ecritures'] == 'sobres', attrs(p)
        p.click('.seg label:has(> input[name="look-densite"][value="compacte"])'); settle(p, 300)
        assert attrs(p)['densite'] == 'compacte'
        p.click('label.check:has(input[data-k="contraste"])'); settle(p, 300)
        assert attrs(p)['contraste'] == 'fort'
        p.click('.seg label:has(> input[name="look-mode"][value="nuit"])'); settle(p, 400)
        assert attrs(p)['mode'] == 'nuit'
        p.wait_for_timeout(1200)  # enregistrement sur le compte (PATCH /api/me)
        look = p.evaluate("() => fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => (j.user || j).prefs.look)")
        assert look['mode'] == 'nuit' and look['accent'] == 'gentiane' and look['densite'] == 'compacte' and look['contraste'] == 'fort', look
        # une matière enregistrée (avant la charte haut de gamme) est lue et ignorée
        set_prefs(p, look={**look, 'matiere': 3, 'ecritures': False}); settle(p, 300)
        assert attrs(p)['matiere'] == '0' and attrs(p)['ecritures'] == 'sobres', attrs(p)
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 800)
        a = attrs(p)
        assert a['mode'] == 'nuit' and a['accent'] == 'gentiane' and a['matiere'] == '0' and a['densite'] == 'compacte' and a['contraste'] == 'fort', a
        # comme l'appareil : l'appareil est sombre, puis clair
        ouvrir(p)
        p.click('.seg label:has(> input[name="look-mode"][value="systeme"])'); settle(p, 400)
        assert attrs(p)['mode'] == 'nuit'
        p.emulate_media(color_scheme='light'); settle(p, 400)
        assert attrs(p)['mode'] == 'jour'
        assert_clean(p, 'réglages apparence')
    finally:
        p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto', density: s.density || 'comfy' })", saved)
        p.wait_for_timeout(800)
        ctx.close()


@test('apparence : un ancien thème enregistré est traduit (mode, accent), la préférence nettoyée par le serveur', real=True)
def t_apparence_anciens(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    p.errors.clear()  # le 401 attendu de /api/me avant la connexion
    saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
    try:
        set_prefs(p, look=None, theme='forge'); settle(p, 400)
        a = attrs(p)
        assert a['apparence'] == 'topo' and a['mode'] == 'nuit' and a['accent'] == 'cuivre', a
        assert 'theme-forge' in p.evaluate('document.documentElement.className'), 'la classe de l’ancien thème reste posée'
        set_prefs(p, theme='atlas'); settle(p, 400)
        a = attrs(p)
        assert a['mode'] == 'jour' and a['accent'] == 'prusse', a
        # le serveur écarte les valeurs inconnues et les apparences à venir
        r = p.evaluate("""() => fetch('/api/me', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-grimoire': '1' },
            body: JSON.stringify({ prefs: { look: { jour: 'vaporwave', mode: 'midi', accent: 'fuchsia', matiere: 7, pirate: 1 } } }) }).then((r) => r.json())""")
        look = (r.get('user') or r)['prefs']['look']
        assert look['jour'] == 'topo' and look['mode'] == 'systeme' and look['accent'] == 'prusse' and look['matiere'] == 0 and 'pirate' not in look, look
        # une apparence active est gardée, avec ses propres accents (un accent d'une autre apparence retombe sur le premier)
        r = p.evaluate("""() => fetch('/api/me', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-grimoire': '1' },
            body: JSON.stringify({ prefs: { look: { jour: 'codex', nuit: 'taille-douce', accent: 'glace' } } }) }).then((r) => r.json())""")
        look = (r.get('user') or r)['prefs']['look']
        assert look['jour'] == 'codex' and look['nuit'] == 'taille-douce' and look['accent'] == 'amethyste', look
        # premium-socle : un accent qui a disparu prend son voisin (table de report), un accent gardé reste
        for app, ancien, nouveau in (('topo', 'glace', 'prusse'), ('enseigne', 'laiton', 'cuivre'), ('codex', 'lapis', 'amethyste'), ('carnet', 'riviere', 'riviere')):
            r = p.evaluate("""([a, x]) => fetch('/api/me', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-grimoire': '1' },
                body: JSON.stringify({ prefs: { look: { jour: a, nuit: a, accent: x, matiere: 3 } } }) }).then((r) => r.json())""", [app, ancien])
            look = (r.get('user') or r)['prefs']['look']
            assert look['accent'] == nouveau, (app, ancien, look)
    finally:
        p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
        p.wait_for_timeout(800)
        ctx.close()


@test('apparence : choisir Estampe puis Arcanes (serif des titres, Instrument Sans, accents propres) ; gardé après rechargement', real=True)
def t_apparence_nouvelles(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'remy')
    p.errors.clear()  # le 401 attendu de /api/me avant la connexion
    saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
    police = "getComputedStyle(document.documentElement).getPropertyValue('--serif')"
    try:
        set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
        ouvrir(p)
        # l'accent d'Atlas (Bleu de Prusse) existe aussi dans Estampe : il est gardé ; Arcanes n'a pas « encre » : son premier
        for app, accent, fonte, accents in (('taille-douce', 'encre', 'Libre Caslon Text', ('prusse', 'encre')), ('codex', 'pourpre', 'Brygada 1918', ('amethyste', 'pourpre'))):
            p.click(f'.ap-carte-choix:has(> input[name="look-jour"][value="{app}"])')
            p.wait_for_function(f"document.documentElement.dataset.apparence === '{app}'", timeout=8000)
            settle(p, 400)
            assert fonte in p.evaluate(police), (app, p.evaluate(police))
            # le titre de la page est dans la serif de l'apparence, le texte et les boutons en Instrument Sans
            assert fonte in couleur(p, '.view-h h1', 'fontFamily'), (app, couleur(p, '.view-h h1', 'fontFamily'))
            assert couleur(p, 'body', 'fontFamily').startswith('"Instrument Sans"'), couleur(p, 'body', 'fontFamily')
            assert fonte not in couleur(p, '.btn', 'fontFamily'), 'jamais la serif sur un bouton'
            p.wait_for_function(CHARGEES, arg=[fonte, 'Instrument Sans'], timeout=10000)
            # six accents propres à l'apparence ; l'accent gardé s'il existe, sinon le premier
            vals = p.eval_on_selector_all('.ap-accent input', 'els => els.map((e) => e.value)')
            assert len(vals) == 6 and all(x in vals for x in accents), vals
            assert attrs(p)['accent'] == accents[0], attrs(p)
            avant = action(p)
            p.click(f'.ap-accent:has(input[value="{accent}"])'); settle(p, 400)
            assert attrs(p)['accent'] == accent and action(p) != avant, (app, attrs(p))
            if app == 'taille-douce':
                assert p.query_selector('#gdg-motifs pattern#gdg-hachure'), 'motifs de hachure posés dans la page'
            # l'aperçu vivant prend l'apparence choisie (de jour ; la nuit garde la sienne)
            assert p.eval_on_selector_all('.ap-apercu', 'els => els.map((e) => e.dataset.apparence)') == [app, 'topo']
        p.wait_for_timeout(1200)  # enregistrement sur le compte (PATCH /api/me)
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 800)
        a = attrs(p)
        assert a['apparence'] == 'codex' and a['accent'] == 'pourpre', a
        assert 'Brygada 1918' in p.evaluate(police)
        # la fiche : portrait généré (initiales) au cadre de l'apparence, rubriques de section
        cid = p.evaluate("location.hash.split('/')[2]")
        go(p, f'#/c/{cid}/fiche'); p.wait_for_selector('#view .esp-vitals', timeout=10000); settle(p, 400)
        assert p.query_selector('#view .pt-genere .pt-ini'), 'portrait généré sur la fiche sans image'
        no_overflow(p, 'fiche codex')
        shot(p, 'apparence_codex_fiche')
        assert_clean(p, 'apparences nouvelles')
    finally:
        p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
        p.wait_for_timeout(800)
        ctx.close()


def couleur(p, sel, prop='backgroundColor', pseudo=None):
    return p.evaluate("([s, k, ps]) => { const e = document.querySelector(s); return e ? getComputedStyle(e, ps)[k] : null; }", [sel, prop, pseudo])


# une police est servie et chargée (une de ses faces suffit)
CHARGEES = "(fams) => fams.every((f) => [...document.fonts].some((x) => x.family.replace(/[\"']/g, '') === f && x.status === 'loaded'))"


def _oklch_srgb(l, c, h):
    """OKLCH → sRGB (0 à 255), bornée."""
    import math
    a, b = c * math.cos(math.radians(h)), c * math.sin(math.radians(h))
    l_, m_, s_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    lin = (4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
           -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_)
    return [255 * min(1, max(0, 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055)) for x in lin]


def lum(c):
    """Somme des trois composantes (0 à 765) d'une couleur calculée : rgb(r, g, b), color(srgb r g b) (0 à 1) ou, depuis
    premium-socle (rôles en OKLCH), oklch(l c h)."""
    if c.startswith('oklch('):
        v = c[len('oklch('):c.index(')')].split('/')[0].split()
        return sum(_oklch_srgb(float(v[0].rstrip('%')) / (100 if v[0].endswith('%') else 1), float(v[1]), float(v[2]) if v[2] != 'none' else 0))
    if c.startswith('color(srgb'):
        return sum(float(x) * 255 for x in c[len('color(srgb'):c.index(')')].replace('/', ' ').split()[:3])
    v = [float(x) for x in c[c.index('(') + 1:c.index(')')].replace('/', ',').split(',')[:3]]
    return sum(v)


@test('apparence : Veillée (ex-L’Enseigne), jour et nuit : serif Piazzolla des titres, accent Cuivre et chandelle, plus de bois ni de craie (matière et écritures retirées)', real=True)
def t_apparence_enseigne(b):
    for w in (390, 1366):
        ctx, p = new_page(b, w=w, h=844 if w < 900 else 900, real=True)
        login(p, 'remy')
        p.errors.clear()  # le 401 attendu de /api/me avant la connexion
        saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
        try:
            cid = ouvrir(p)
            # aperçus : les jetons de chaque apparence sont chargés (vignettes colorées, pas transparentes)
            p.wait_for_function("() => getComputedStyle(document.querySelector('.ap-vignette[data-apparence=\"enseigne\"]')).backgroundColor !== 'rgba(0, 0, 0, 0)'", timeout=8000)
            # la marque d'Atlas ne déteint pas sur les vignettes des autres apparences
            bal = p.evaluate("(a) => getComputedStyle(document.querySelector(`.ap-vignette[data-apparence=\"${a}\"] i:first-child`)).backgroundColor", 'topo')
            for a in ('enseigne', 'carnet'):
                assert p.evaluate("(a) => getComputedStyle(document.querySelector(`.ap-vignette[data-apparence=\"${a}\"] i:first-child`)).backgroundColor", a) != bal, a
            noms = p.evaluate("() => [...document.querySelectorAll('.ap-carte-choix')].map((c) => c.textContent).join(' ')")
            assert all(n in noms for n in ('Atlas', 'Veillée', 'Sylve', 'Arcanes', 'Estampe')), noms
            p.click('.ap-carte-choix[data-key="ap-jour-enseigne"]'); settle(p, 300)
            p.click('.ap-carte-choix[data-key="ap-nuit-enseigne"]'); settle(p, 300)
            p.click('.seg label:has(> input[name="look-mode"][value="jour"])'); settle(p, 500)
            p.wait_for_function("() => document.documentElement.dataset.apparence === 'enseigne'", timeout=8000)
            a = attrs(p)
            assert a['apparence'] == 'enseigne' and a['mode'] == 'jour' and a['accent'] == 'cuivre' and a['matiere'] == '0', a
            vals = p.eval_on_selector_all('.ap-accent input', 'els => els.map((e) => e.value)')
            assert vals == ['cuivre', 'etain', 'vert-de-gris', 'bouteille', 'olive', 'prunelle'], vals
            assert 'Cuivre et chandelle' in p.inner_text('.ap-accent:has(input[value="cuivre"])')
            assert not p.query_selector('input[name="look-matiere"], input[data-k="ecritures"]'), 'plus de matière ni d’écritures'
            p.wait_for_function(CHARGEES, arg=['Instrument Sans', 'Piazzolla'], timeout=8000); settle(p, 300)
            shot(p, f'apparence_enseigne_reglages_{w}')
            # de jour, page claire et en-tête clair (le cadre de bois tenait à la matière)
            assert lum(couleur(p, 'body', 'color')) < 200, 'texte de jour foncé'
            assert lum(couleur(p, '.top')) > 500, 'en-tête clair de jour (plus de cadre de bois)'
            assert couleur(p, 'body', 'fontFamily').startswith('"Instrument Sans"')
            # quêtes : les colonnes sont des surfaces de la charte (plus d'ardoise sombre encadrée de bois, plus de craie)
            go(p, f'#/c/{cid}/quetes'); p.wait_for_selector('.wk-col', timeout=10000); settle(p, 400)
            # premium-composants : au téléphone la colonne n'est plus une surface (une colonne à la fois, posée sur la page) ;
            # au PC elle est l'aplat --surface-2 de la charte (test adapté : il demandait une surface claire aux deux largeurs)
            fond_col = couleur(p, '.wk-col')
            assert fond_col == 'rgba(0, 0, 0, 0)' or lum(fond_col) > 500, f'colonne claire de jour ({fond_col})'
            assert couleur(p, '.wk-col', 'borderTopWidth') in ('0px', '1px'), 'plus de cadre de bois'
            assert 'Piazzolla' not in couleur(p, '.wk-colh', 'fontFamily') and 'Shantell' not in couleur(p, '.wk-colh', 'fontFamily'), 'titre de colonne sobre'
            assert 'Piazzolla' in couleur(p, '.view-h h1', 'fontFamily'), 'titre de page dans la serif de Veillée'
            assert 'Piazzolla' not in couleur(p, '.btn', 'fontFamily'), 'jamais sur les boutons'
            no_overflow(p, f'veillée quêtes {w}')
            shot(p, f'apparence_enseigne_quetes_{w}')
            # la nuit : charbon chaud, texte clair
            set_prefs(p, look={**p.evaluate("() => window.__GDG.prefs.userPrefs().look"), 'mode': 'nuit'}); settle(p, 500)
            go(p, f'#/c/{cid}/quetes'); p.wait_for_selector('.wk-col', timeout=10000); settle(p, 300)
            assert attrs(p)['mode'] == 'nuit' and attrs(p)['ecritures'] == 'sobres', attrs(p)
            assert lum(couleur(p, 'body', 'color')) > 500, 'texte de nuit clair'
            assert lum(couleur(p, '.wk-col')) < 200, 'colonne sombre la nuit'
            no_overflow(p, f'veillée nuit {w}')
            shot(p, f'apparence_enseigne_nuit_{w}')
            assert_clean(p, f'veillée {w}')
        finally:
            p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
            p.wait_for_timeout(800)
            ctx.close()


@test('apparence : Sylve (ex-Carnet de rôdeur), jour et nuit : serif Alegreya des titres, Instrument Sans, plus de titres à la main ; fiche sans débordement', real=True)
def t_apparence_carnet(b):
    for w in (390, 1366):
        ctx, p = new_page(b, w=w, h=844 if w < 900 else 900, real=True)
        login(p, 'remy')
        p.errors.clear()  # le 401 attendu de /api/me avant la connexion
        saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
        try:
            cid = ouvrir(p)
            p.click('.ap-carte-choix[data-key="ap-jour-carnet"]'); settle(p, 300)
            p.click('.seg label:has(> input[name="look-mode"][value="jour"])'); settle(p, 500)
            p.wait_for_function("() => document.documentElement.dataset.apparence === 'carnet'", timeout=8000)
            a = attrs(p)
            assert a['apparence'] == 'carnet' and a['mode'] == 'jour' and a['accent'] == 'mousse', a
            p.wait_for_function(CHARGEES, arg=['Instrument Sans', 'Alegreya'], timeout=8000)
            assert len(p.query_selector_all('.ap-accent input')) == 6
            assert not p.query_selector('input[name="look-matiere"], input[data-k="ecritures"]'), 'plus de matière ni d’écritures'
            settle(p, 300); shot(p, f'apparence_carnet_reglages_{w}')
            go(p, f'#/c/{cid}/fiche'); p.wait_for_selector('.perso-h h1', timeout=10000); settle(p, 400)
            assert 'Alegreya' in couleur(p, '.view-h h1', 'fontFamily'), 'titre de page dans la serif de Sylve'
            assert 'Shantell' not in couleur(p, '.view-h h1', 'fontFamily'), 'plus de titre à la main'
            assert couleur(p, 'body', 'fontFamily').startswith('"Instrument Sans"')
            assert lum(couleur(p, 'body')) > 600 or lum(couleur(p, 'html')) > 600, 'sauge claire de jour'
            no_overflow(p, f'sylve fiche {w}')
            shot(p, f'apparence_carnet_fiche_{w}')
            set_prefs(p, look={**p.evaluate("() => window.__GDG.prefs.userPrefs().look"), 'mode': 'nuit', 'nuit': 'carnet'}); settle(p, 500)
            assert attrs(p)['mode'] == 'nuit' and attrs(p)['ecritures'] == 'sobres', attrs(p)
            assert lum(couleur(p, 'body', 'color')) > 500, 'texte de nuit clair'
            no_overflow(p, f'sylve nuit {w}')
            shot(p, f'apparence_carnet_nuit_{w}')
            assert_clean(p, f'sylve {w}')
        finally:
            p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
            p.wait_for_timeout(800)
            ctx.close()


@test('apparence : Sylve (ex-Carnet de rôdeur), la fiche d’une créature découverte porte le crochet du geste, plus de ruban (matière retirée) ; cachée, rien', real=True)
def t_apparence_carnet_creature(b):
    cN, pN = new_page(b, w=1366, h=900, real=True)
    login(pN, 'noah')
    pN.errors.clear()
    cid = pN.evaluate("location.hash.split('/')[2]") if pN.evaluate("location.hash.startsWith('#/c/')") else None
    if not cid:
        pN.click('a.ccard >> text=Mages de Toulouse'); pN.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        cid = pN.evaluate("location.hash.split('/')[2]")
    savedN = pN.evaluate("() => window.__GDG.prefs.userPrefs()")
    cR, pR = new_page(b, w=390, h=844, real=True)
    login(pR, 'remy')
    pR.errors.clear()
    savedR = pR.evaluate("() => window.__GDG.prefs.userPrefs()")
    look = {'jour': 'carnet', 'nuit': 'carnet', 'mode': 'jour', 'matiere': 2}
    try:
        # le MJ voit les statistiques : la fiche porte le crochet du geste ; premium-socle : le bout de ruban tenait à la
        # matière (2 et 3, retirée avec la charte haut de gamme), il n'est plus posé même avec une matière enregistrée
        set_prefs(pN, look=look)
        pN.wait_for_function("() => document.documentElement.dataset.apparence === 'carnet'", timeout=8000)
        go(pN, f'#/c/{cid}/regles/monstre/goblin-warrior'); pN.wait_for_selector('.ou-entry .ou-statblock', timeout=10000); settle(pN, 900)
        assert pN.evaluate("document.querySelector('.card.ou-entry').dataset.geste") == 'decouverte', 'crochet du geste posé'
        assert couleur(pN, '.card.ou-entry', 'content', '::after') in (None, 'none', 'normal'), 'plus de ruban (matière retirée)'
        no_overflow(pN, 'créature épinglée 1366')
        pN.evaluate('scrollTo(0, 0)'); shot(pN, 'apparence_carnet_creature_1366')
        # le joueur : statistiques cachées (après révélation) : pas de ruban
        set_prefs(pR, look=look)
        pR.wait_for_function("() => document.documentElement.dataset.apparence === 'carnet'", timeout=8000)
        go(pR, f'#/c/{cid}/regles/monstre/goblin-boss'); pR.wait_for_selector('.ou-entry .wk-nostats', timeout=10000); settle(pR, 600)
        assert couleur(pR, '.card.ou-entry', 'content', '::after') in (None, 'none', 'normal'), 'créature cachée : pas de ruban'
        no_overflow(pR, 'créature cachée 390')
        assert_clean(pN, 'créature MJ'); assert_clean(pR, 'créature joueur')
    finally:
        pN.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", savedN)
        pR.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", savedR)
        pN.wait_for_timeout(800)
        cN.close(); cR.close()


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


@test('apparence : Veillée (ex-L’Enseigne), l’initiative (tour souligné), la nuit et le jour, lisible ; écran de table sans cadre de bois', real=True)
def t_apparence_enseigne_initiative(b):
    cN, pN = new_page(b, w=1366, h=900, real=True)
    login(pN, 'noah')
    pN.errors.clear()
    cid = pN.evaluate("location.hash.split('/')[2]") if pN.evaluate("location.hash.startsWith('#/c/')") else None
    if not cid:
        pN.click('a.ccard >> text=Mages de Toulouse'); pN.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        cid = pN.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    cb = None
    try:
        cur = api(pN, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pN, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Rixe au comptoir', 'combatants': [
            {'kind': 'npc', 'name': 'Goblin', 'init': 15, 'hp': 10, 'ac': 15, 'srd': 'goblin-warrior'},
            {'kind': 'npc', 'name': 'Bandit', 'init': 11, 'hp': 11, 'ac': 12},
            {'kind': 'npc', 'name': 'Ivrogne', 'init': 6, 'hp': 4, 'ac': 10}]})
        assert cb['status'] == 201, cb
        for w in (390, 1366):
            for mode in ('nuit', 'jour'):
                ctx, p = new_page(b, w=w, h=844 if w < 900 else 900, real=True)
                login(p, 'remy')
                p.errors.clear()
                saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
                try:
                    set_prefs(p, look={'jour': 'enseigne', 'nuit': 'enseigne', 'mode': mode}); settle(p, 600)
                    p.wait_for_function("() => document.documentElement.dataset.apparence === 'enseigne'", timeout=8000)
                    go(p, f'#/c/{cid}/combat'); p.wait_for_selector('.so-ordercard .so-cb', timeout=10000); settle(p, 600)
                    # premium-socle : plus d'ardoise sombre (matière) ; la carte suit le mode et reste lisible
                    fond, encre = lum(couleur(p, '.so-ordercard')), lum(couleur(p, '.so-ordercard', 'color'))
                    assert (fond > 500 and encre < 200) if mode == 'jour' else (fond < 200 and encre > 500), (mode, fond, encre)
                    assert 'Shantell' not in couleur(p, '.so-ordercard .card-h h2', 'fontFamily'), 'plus de craie'
                    assert couleur(p, '.so-cur .so-cb-n b', 'content', '::after') not in (None, 'none', 'normal'), 'tour souligné à la craie'
                    no_overflow(p, f'initiative {mode} {w}')
                    shot(p, f'apparence_enseigne_initiative_{mode}_{w}')
                    assert_clean(p, f'initiative {mode} {w}')
                finally:
                    p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
                    p.wait_for_timeout(600)
                    ctx.close()
        # écran de table (ouvert sur l'appareil de Rémy, qui a choisi L'Enseigne) : bord de bois, ordre d'initiative sur l'ardoise
        tok = api(pN, 'POST', f'{B}/display-tokens', {'label': 'Comptoir'})['body']
        ctx, p = new_page(b, w=1280, h=720, real=True)
        login(p, 'remy')
        p.errors.clear()
        saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
        try:
            set_prefs(p, look={'jour': 'enseigne', 'nuit': 'enseigne', 'mode': 'nuit'}); settle(p, 600)
            go(p, f"#/tv/{tok['token']}"); p.wait_for_selector('.tv .tv-order .tv-row', timeout=12000); settle(p, 800)
            assert attrs(p)['apparence'] == 'enseigne', attrs(p)
            assert couleur(p, '.tv', 'borderTopWidth', '::before') != '8px', 'plus de bord de bois (matière retirée)'
            assert lum(couleur(p, '.tv-order')) < 200 and 'Shantell' not in couleur(p, '.tv-order > h2', 'fontFamily'), 'ordre de l’écran de table, sobre, de nuit'
            shot(p, 'apparence_enseigne_ecran_table_1280')
            assert_clean(p, 'écran de table')
        finally:
            p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
            p.wait_for_timeout(600)
            ctx.close()
            api(pN, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
    finally:
        if cb and cb.get('status') == 201:
            api(pN, 'POST', f"{B}/combats/{cb['body']['id']}/ops", {'action': 'end', 'args': {}})
        cN.close()


@test('apparence : horloge montrée à la table, son dernier palier vacille comme une chandelle (Veillée) ou se déroule comme une fougère (Sylve) ; rien avec les animations réduites', real=True)
def t_apparence_horloge(b):
    cN, pN = new_page(b, w=1366, h=900, real=True)
    login(pN, 'noah')
    pN.errors.clear()
    cid = pN.evaluate("location.hash.split('/')[2]") if pN.evaluate("location.hash.startsWith('#/c/')") else None
    if not cid:
        pN.click('a.ccard >> text=Mages de Toulouse'); pN.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        cid = pN.evaluate("location.hash.split('/')[2]")
    B = f'/api/campaigns/{cid}'
    r = api(pN, 'POST', f'{B}/entries', {'type': 'clock', 'title': 'La garde fait sa ronde', 'body': '', 'data': {'segments': 6, 'filled': 3}, 'visibility': 'group'})
    assert r['status'] in (200, 201), r
    eid = (r['body'].get('data') or r['body']).get('id') or r['body'].get('id')
    try:
        for app, mode in (('enseigne', 'nuit'), ('carnet', 'jour')):
            for reduit in (False, True):
                ctx, p = new_page(b, w=1366, h=900, real=True, reduced=reduit)
                login(p, 'remy')
                p.errors.clear()
                saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
                try:
                    set_prefs(p, look={'jour': app, 'nuit': app, 'mode': mode}); settle(p, 400)
                    p.wait_for_function("(a) => document.documentElement.dataset.apparence === a", arg=app, timeout=8000)
                    go(p, f'#/c/{cid}'); p.wait_for_selector('.clk-card .clk-li', timeout=10000); settle(p, 300)
                    anims = p.evaluate("() => [...document.querySelectorAll('.clk-card .clk .clk-on')].map((e) => getComputedStyle(e).animationName)")
                    assert len(anims) == 3, anims
                    attendu = {'enseigne': 'enseigne-flamme', 'carnet': 'carnet-crosse'}[app]
                    if reduit:
                        assert all(a == 'none' for a in anims), anims
                    else:
                        assert attendu in anims[-1] and all(attendu not in a for a in anims[:-1]), anims
                        p.evaluate("document.querySelector('.clk-card')?.scrollIntoView({ block: 'center' })"); settle(p, 1800)
                        shot(p, f'apparence_{app}_horloge_1366')
                    assert_clean(p, f'horloge {app}')
                finally:
                    p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
                    p.wait_for_timeout(600)
                    ctx.close()
    finally:
        if eid:
            api(pN, 'DELETE', f'{B}/entries/{eid}')
        cN.close()


def geste(p, nom, animation, reduit):
    """Contrat des gestes (mécanisme commun, chantier apparences-a) : quand le résultat porte le geste, son chiffre joue
    l'animation de l'apparence, et aucune avec les animations réduites. Sans le contrat (ce chantier seul), rien à vérifier."""
    if not p.query_selector(f'.so-result[data-geste="{nom}"]'):
        return
    p.wait_for_selector(f'.so-result[data-geste="{nom}"].geste-joue .geste-chiffre', state='attached', timeout=8000)
    anim = p.evaluate(f"""getComputedStyle(document.querySelector('.so-result[data-geste="{nom}"].geste-joue .geste-chiffre')).animationName""")
    assert (anim == 'none') if reduit else (animation in anim), f'geste {nom} : {anim}'


@test('apparence : jet de dés dans Veillée et Sylve (critique marqué, échec critique, rien ne déborde)', real=True)
def t_apparence_des(b):
    for app, mode in (('enseigne', 'nuit'), ('carnet', 'jour')):
        for w in (390, 1366):
            # au téléphone, animations réduites (aucun geste) ; à l'ordinateur, les gestes se jouent
            reduit = w < 900
            ctx, p = new_page(b, w=w, h=844 if w < 900 else 900, real=True, reduced=reduit)
            login(p, 'remy')
            p.errors.clear()
            saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
            try:
                cid = p.evaluate("location.hash.split('/')[2]")
                set_prefs(p, look={'jour': app, 'nuit': app, 'mode': mode}, dice='physical'); settle(p, 500)
                p.wait_for_function("(a) => document.documentElement.dataset.apparence === a", arg=app, timeout=8000)
                go(p, f'#/c/{cid}/des'); p.wait_for_selector('.so-roller', timeout=10000); settle(p, 300)
                p.click('.so-roller label:has(input[name="ds-vis"][value="private"])'); settle(p, 200)

                def donne(n):
                    p.wait_for_selector('dialog.sheet[open].sv-given input[name="g0"]', timeout=5000)
                    p.fill('dialog.sheet[open] input[name="g0"]', str(n))
                    p.click('dialog.sheet[open] [data-ok]')

                # 20 naturel d'une attaque : critique, marqué par l'apparence (anneau de laiton et lueur ; tache qui a fleuri)
                p.fill('#ds-label', 'Coup de chope')
                p.click('.so-roller [data-a="ds-roll"][data-e="1d20"]'); donne(20)
                p.wait_for_selector('.so-result.crit', timeout=8000)
                geste(p, 'critique', {'enseigne': 'enseigne-eclat-chiffre', 'carnet': 'carnet-encre-fleurit'}[app], reduit)
                settle(p, 3200)  # le grand moment (titre en surimpression) est passé
                if app == 'enseigne':
                    assert couleur(p, '.so-result.crit .so-total', 'textShadow') != 'none', 'lueur du critique'
                else:
                    assert couleur(p, '.so-result.crit .so-total', 'content', '::before') not in (None, 'none', 'normal'), 'tache du critique'
                no_overflow(p, f'dés {app} {w}')
                p.evaluate("document.querySelector('.so-result')?.scrollIntoView({ block: 'center' })"); settle(p, 200)
                shot(p, f'apparence_{app}_des_critique_{w}')
                # 1 naturel : échec critique ; le chiffre reste lisible (traînée d'éponge ou encre qui bave)
                p.fill('#ds-label', 'Esquive')
                p.click('.so-roller [data-a="ds-roll"][data-e="1d20"]'); donne(1)
                p.wait_for_selector('.so-result.fumble', timeout=8000)
                geste(p, 'echec', {'enseigne': 'enseigne-eponge', 'carnet': 'carnet-bave'}[app], reduit)
                settle(p, 900)
                assert couleur(p, '.so-result.fumble .so-total', 'textShadow') != 'none', 'trace de l’échec'
                no_overflow(p, f'dés échec {app} {w}')
                assert_clean(p, f'dés {app} {w}')
            finally:
                p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto', dice: s.dice || 'app' })", saved)
                p.wait_for_timeout(800)
                ctx.close()
