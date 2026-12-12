# -*- coding: utf-8 -*-
"""Apparence 4.0 (chantier socle-v4) : Réglages → Apparence.
- Seules les apparences actives sont proposées (Topo, et depuis apparences-a Taille-douce et Codex) ; les « à venir »
  n'apparaissent pas ; chaque vignette de choix montre déjà les couleurs de son apparence.
- Choisir Taille-douce puis Codex : attributs, polices, motifs de hachure, accents propres ; gardé après rechargement.
- Jour, nuit, appareil : data-mode sur <html> suit le choix, et le mode de l'appareil en « Comme l'appareil ».
- Couleur des actions, matière, densité, contraste : attributs de <html>, couleur d'action effectivement changée.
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
        assert {'topo', 'taille-douce', 'codex'} <= set(noms), noms
        assert set(noms) <= {'topo', 'enseigne', 'carnet', 'taille-douce', 'codex'}, noms
        assert noms.count('topo') == 2, 'une carte par apparence, pour le jour et pour la nuit'
        # les vignettes portent les couleurs de leur apparence (feuilles préchargées) : Codex n'a pas le fond de Topo
        p.wait_for_function("""() => { const f = (id) => getComputedStyle(document.querySelector(`.ap-vignette[data-apparence="${id}"][data-mode="jour"]`)).backgroundColor;
            return f('codex') !== f('topo') && f('taille-douce') !== f('topo'); }""", timeout=8000)
        modes = p.eval_on_selector_all('.ap-apercu', 'els => els.map((e) => e.dataset.mode)')
        assert modes == ['jour', 'nuit'], modes
        # l'aperçu de nuit a bien les couleurs de nuit (fond foncé), celui de jour les couleurs de jour
        fonds = p.eval_on_selector_all('.ap-apercu', "els => els.map((e) => getComputedStyle(e).backgroundColor)")
        lum = [sum(int(v) for v in f[f.index('(') + 1:f.index(')')].split(',')[:3]) for f in fonds]
        assert lum[0] > lum[1] + 300, fonds
        assert len(p.query_selector_all('.ap-accent input')) == 6
        assert not p.query_selector('.thpick, [data-a="set-theme"]'), 'plus de choix parmi les anciens thèmes'
        no_overflow(p, f'apparence {w}')
        shot(p, f'apparence_{w}')
        assert_clean(p, f'apparence {w}')
        ctx.close()


@test('apparence : jour, nuit, appareil, couleur des actions, matière, densité, contraste ; gardés après rechargement', real=True)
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
        p.click('.seg label:has(> input[name="look-matiere"][value="3"])'); settle(p, 300)
        assert attrs(p)['matiere'] == '3'
        assert p.evaluate("getComputedStyle(document.querySelector('.view-h'), '::after').content") != 'none', 'filigrane des en-têtes en matière 3'
        p.click('.seg label:has(> input[name="look-densite"][value="compacte"])'); settle(p, 300)
        assert attrs(p)['densite'] == 'compacte'
        p.click('label.check:has(input[data-k="contraste"])'); settle(p, 300)
        assert attrs(p)['contraste'] == 'fort'
        p.click('label.check:has(input[data-k="ecritures"])'); settle(p, 300)
        assert attrs(p)['ecritures'] == 'sobres'
        p.click('.seg label:has(> input[name="look-mode"][value="nuit"])'); settle(p, 400)
        assert attrs(p)['mode'] == 'nuit'
        p.wait_for_timeout(1200)  # enregistrement sur le compte (PATCH /api/me)
        look = p.evaluate("() => fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => (j.user || j).prefs.look)")
        assert look['mode'] == 'nuit' and look['accent'] == 'gentiane' and look['matiere'] == 3 and look['densite'] == 'compacte', look
        assert look['contraste'] == 'fort' and look['ecritures'] is False, look
        p.reload(); p.wait_for_selector('body.ready'); settle(p, 800)
        a = attrs(p)
        assert a['mode'] == 'nuit' and a['accent'] == 'gentiane' and a['matiere'] == '3' and a['densite'] == 'compacte' and a['contraste'] == 'fort', a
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
        assert a['mode'] == 'jour' and a['accent'] == 'glace', a
        # le serveur écarte les valeurs inconnues et les apparences à venir
        r = p.evaluate("""() => fetch('/api/me', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-grimoire': '1' },
            body: JSON.stringify({ prefs: { look: { jour: 'vaporwave', mode: 'midi', accent: 'fuchsia', matiere: 7, pirate: 1 } } }) }).then((r) => r.json())""")
        look = (r.get('user') or r)['prefs']['look']
        assert look['jour'] == 'topo' and look['mode'] == 'systeme' and look['accent'] == 'glace' and look['matiere'] == 2 and 'pirate' not in look, look
        # une apparence active est gardée, avec ses propres accents (un accent d'une autre apparence retombe sur le premier)
        r = p.evaluate("""() => fetch('/api/me', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-grimoire': '1' },
            body: JSON.stringify({ prefs: { look: { jour: 'codex', nuit: 'taille-douce', accent: 'glace' } } }) }).then((r) => r.json())""")
        look = (r.get('user') or r)['prefs']['look']
        assert look['jour'] == 'codex' and look['nuit'] == 'taille-douce' and look['accent'] == 'lapis', look
    finally:
        p.evaluate("(s) => window.__GDG.prefs.setUserPrefs({ look: s.look || null, theme: s.theme || 'auto' })", saved)
        p.wait_for_timeout(800)
        ctx.close()


@test('apparence : choisir Taille-douce puis Codex (polices, hachures, accents propres) ; gardé après rechargement', real=True)
def t_apparence_nouvelles(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    login(p, 'remy')
    p.errors.clear()  # le 401 attendu de /api/me avant la connexion
    saved = p.evaluate("() => window.__GDG.prefs.userPrefs()")
    police = "getComputedStyle(document.documentElement).getPropertyValue('--police-titre')"
    try:
        set_prefs(p, look={'jour': 'topo', 'nuit': 'topo', 'mode': 'jour'})
        ouvrir(p)
        for app, accent, fonte, accents in (('taille-douce', 'prusse', 'Commissioner', ('encre', 'prusse')), ('codex', 'pourpre', 'Texturina', ('lapis', 'pourpre'))):
            p.click(f'.ap-carte-choix:has(> input[name="look-jour"][value="{app}"])')
            p.wait_for_function(f"document.documentElement.dataset.apparence === '{app}'", timeout=8000)
            settle(p, 400)
            assert fonte in p.evaluate(police), (app, p.evaluate(police))
            p.wait_for_function(f"document.fonts.check('600 20px \"{fonte}\"')", timeout=10000)
            # six accents propres à l'apparence ; le premier est choisi d'office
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
        assert 'Texturina' in p.evaluate(police)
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
