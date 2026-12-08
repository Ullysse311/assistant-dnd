# -*- coding: utf-8 -*-
"""Héros et prestige (3.1, lot 5, chantier heros-prestige ; vrai serveur : run.py "héros ·" --real --isolated).
1. Aux portes de la mort (VP24) : Tobin tombe à 0 PV ; la fiche se désature, le battement part, la case du jet qui
   s'allume brille ; stabilisé, la couleur revient ; trois échecs, il meurt ; au Panthéon, sa stèle gravée. Chez sarah,
   rien ne trahit son état. Animations réduites : la désaturation seule, sans battement.
2. Montée de niveau cinématique (VP22) : grand moment, puis version fixe (animations réduites).
3. Atelier de dés (VP38) : créer un jeu, l'activer, le voir chez un autre joueur.
4. Vitrine (VP39) : un titre débloqué, porté, vu dans la liste du groupe.
5. Carte de héros (VP40), mode débutant (JO6), tableau de bord personnel (JO7)."""
import os, shutil, tempfile
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, set_prefs, PASSWORD

CID = {}
OUT = os.path.join(tempfile.gettempdir(), 'ws-heros-prestige-shots')
os.makedirs(OUT, exist_ok=True)


def snap(p, name, full=False):
    path = shot(p, 'hp_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, 'hp_' + name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr', reduced=False, scheme='light'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, reduced=reduced, scheme=scheme)
    for attempt in range(3):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            break
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
            p.wait_for_timeout(5000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    CID['id'] = p.evaluate("location.hash.split('/')[2]")
    settle(p, 400)
    return ctx, p


def B():
    return f"/api/campaigns/{CID['id']}"


def view(p, name):
    go(p, f"#/c/{CID['id']}/{name}")
    settle(p, 700)


def my_char(p, name='Tobin'):
    items = api(p, 'GET', B() + '/characters?owner=me')['body']['items']
    return next(c for c in items if c['name'].startswith(name))


def act(p, cid, action, args=None):
    r = api(p, 'POST', f"{B()}/characters/{cid}/actions", {'action': action, 'args': args or {}})
    assert r['status'] == 200, r
    return r['body']


# ------------------------------------------------------------ 1. VP24 : aux portes de la mort
@test('héros · portes de la mort : 0 PV, jets, stabilisation, mort et stèle au Panthéon ; rien chez les autres', real=True)
def t_portes(b):
    ctx, p = open_as(b, 'julien')
    cs, s = open_as(b, 'sarah', lang='en')
    try:
        tobin = my_char(p)
        tid = tobin['id']
        hp = tobin['sheet']['hp']
        view(p, f'fiche/{tid}')
        assert p.locator('.view-fiche.hr-portes').count() == 0, 'debout : rien'
        # à 0 PV par le pavé de la fiche : désaturée, battement, carte des jets en couleur
        p.fill('#hp-amt', str(hp['current'] + (hp.get('temp') or 0)))
        p.click('form[data-form="f-hp"] button[value="damage"]')
        p.wait_for_selector('.view-fiche.hr-portes-dying .esp-death', timeout=8000)
        p.wait_for_selector('.hr-pouls.hr-pouls-dying.hr-pouls-on', state='attached', timeout=3000)
        settle(p, 1400)
        f = p.evaluate("[getComputedStyle(document.querySelector('.view-fiche .esp-vitals')).filter, getComputedStyle(document.querySelector('.view-fiche .esp-death')).filter]")
        assert 'grayscale' in f[0] and f[1] == 'none', f
        snap(p, 'portes_0pv_390')
        # un échec puis un succès : la case qui s'allume brille ; le cœur s'emballe
        p.click('.esp-death [data-a="f-ds"][data-k="failure"]')
        p.wait_for_selector('.esp-death i.esp-pip.bad.on.hr-pip-new', timeout=5000)
        pouls = p.evaluate("getComputedStyle(document.querySelector('.view-fiche')).getPropertyValue('--hr-pouls')")
        assert pouls.strip() == '940ms', pouls
        p.click('.esp-death [data-a="f-ds"][data-k="success"]')
        p.wait_for_selector('.esp-death i.esp-pip.ok.on.hr-pip-new', timeout=5000)
        snap(p, 'portes_jets_390')
        # chez sarah (Tobin partagé « état » au plus) : ni désaturation, ni battement, ni jets
        s.reload(); s.wait_for_selector('body.ready', timeout=15000); settle(s, 600)
        theirs = next(c for c in api(s, 'GET', B() + '/characters')['body']['items'] if c['id'] == tid)
        assert 'sheet' not in theirs, 'pas de fiche complète chez sarah'
        view(s, 'compagnie')
        assert s.locator('.hr-portes, .hr-pouls-dying, .hr-pouls-on').count() == 0
        # stabilisé : la couleur revient, le battement s'arrête
        p.click('.esp-death [data-a="f-ds"][data-k="stable"]')
        p.wait_for_selector('.view-fiche.hr-portes-stable', timeout=5000)
        settle(p, 1600)
        f = p.evaluate("getComputedStyle(document.querySelector('.view-fiche .esp-vitals')).filter")
        assert f == 'none', f
        assert p.locator('.hr-pouls.hr-pouls-dying').count() == 0
        snap(p, 'portes_stable_390')
        # de nouveau à 0 PV et trois échecs : mort, fiche en gris
        act(p, tid, 'heal', {'amount': 1})
        act(p, tid, 'damage', {'amount': 1})
        for _ in range(3):
            act(p, tid, 'deathSave', {'result': 'failure'})
        view(p, f'fiche/{tid}')
        p.wait_for_selector('.view-fiche.hr-portes-dead #q1-dead', timeout=8000)
        assert p.locator('.hr-pouls.hr-pouls-dying').count() == 0
        # au Panthéon : la stèle gravée (Ci-gît, portrait au gris, épitaphe)
        r = api(p, 'PATCH', f"{B()}/characters/{tid}", {'status': 'dead', 'epitaph': 'Il a parié sur un 20, la mort a relancé.'})
        assert r['status'] == 200, r
        view(p, 'pantheon')
        st = p.locator(f'article.hr-stele[data-key="c-{tid}"]')
        st.wait_for(timeout=8000)
        assert 'Ci-gît' in st.inner_text() and 'Tobin' in st.inner_text()
        assert 'grayscale' in p.evaluate(f"getComputedStyle(document.querySelector('article.hr-stele[data-key=\"c-{tid}\"] .hr-stele-vit')).filter")
        st.scroll_into_view_if_needed(); settle(p, 300)
        no_overflow(p, 'stèle 390')
        snap(p, 'stele_390')
        view(s, 'pantheon')
        s.locator(f'article.hr-stele[data-key="c-{tid}"]').wait_for(timeout=8000)
        assert 'Here lies' in s.locator(f'article.hr-stele[data-key="c-{tid}"]').inner_text()
        snap(s, 'stele_en_390')
        clean(p); clean(s)
        assert_clean(p); assert_clean(s)
    finally:
        try:
            tid = my_char(p)['id']
            api(p, 'PATCH', f"{B()}/characters/{tid}", {'status': 'active'})
            act(p, tid, 'revive', {'hp': 10})
            act(p, tid, 'heal', {'amount': 999})
        except Exception:  # noqa: BLE001
            pass
        ctx.close(); cs.close()


@test('héros · portes de la mort, animations réduites : la désaturation seule, sans battement', real=True)
def t_portes_reduit(b):
    ctx, p = open_as(b, 'julien', w=1366, h=900, reduced=True, scheme='dark')
    try:
        tobin = my_char(p)
        tid = tobin['id']
        view(p, f'fiche/{tid}')
        act(p, tid, 'damage', {'amount': tobin['sheet']['hp']['current'] + (tobin['sheet']['hp'].get('temp') or 0)})
        p.reload(); p.wait_for_selector('body.ready', timeout=15000)
        p.wait_for_selector('.view-fiche.hr-portes-dying .esp-death', timeout=8000)
        settle(p, 600)
        assert p.locator('.hr-pouls.hr-pouls-on').count() == 0, 'aucune salve'
        f = p.evaluate("getComputedStyle(document.querySelector('.view-fiche .esp-vitals')).filter")
        assert 'grayscale' in f, f
        snap(p, 'portes_reduit_1366_sombre')
        clean(p)
        assert_clean(p)
    finally:
        try:
            act(p, my_char(p)['id'], 'heal', {'amount': 999})
        except Exception:  # noqa: BLE001
            pass
        ctx.close()


# ------------------------------------------------------------ 5. VP40 : carte de héros
@test('héros · carte de héros : reflets, retournée d’un geste, PNG téléchargé, impression ; rien de masqué chez sarah', real=True)
def t_carte(b):
    import struct
    ctx, p = open_as(b, 'julien', w=1366, h=900)
    cs, s = open_as(b, 'sarah', lang='en', scheme='dark')
    try:
        tid = my_char(p)['id']
        view(p, f'heros/{tid}')
        card = p.locator('.view-heros .hr-carte')
        card.wait_for(timeout=10000)
        assert card.get_attribute('data-face') == 'recto'
        assert 'Tobin' in p.locator('.hr-carte-recto .hr-carte-nom').inner_text()
        # reflets selon l'angle : la souris déplace la lumière et penche la carte
        box = card.bounding_box()
        p.mouse.move(box['x'] + box['width'] * 0.85, box['y'] + box['height'] * 0.2)
        settle(p, 200)
        lx = p.evaluate("getComputedStyle(document.querySelector('.view-heros .hr-carte')).getPropertyValue('--hr-lx')")
        assert lx.strip().startswith('0.8'), lx
        snap(p, 'carte_recto_1366')
        # un toucher : le verso, les statistiques (rien du moment : ni PV actuels, ni états)
        p.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        p.wait_for_selector('.view-heros .hr-carte[data-face="verso"]', timeout=4000)
        settle(p, 900)
        back = p.locator('.hr-carte-verso').inner_text()
        assert 'Initiative' in back and 'PV max' in back, back
        assert p.locator('.hr-carte-verso [aria-hidden="true"]').count() == 0 and p.locator('.hr-carte-recto[aria-hidden="true"]').count() == 1
        snap(p, 'carte_verso_1366')
        p.click('[data-a="hr-carte-flip"]')
        p.wait_for_selector('.view-heros .hr-carte[data-face="recto"]', timeout=4000)
        # PNG dessiné dans un canvas : recto et verso côte à côte, en double résolution
        with p.expect_download(timeout=15000) as dl:
            p.click('[data-a="hr-carte-png"]')
        d = dl.value
        assert d.suggested_filename == 'carte-tobin-lefty-sinistrel.png', d.suggested_filename
        path = os.path.join(OUT, 'hp_carte.png')
        d.save_as(path)
        with open(path, 'rb') as f:
            head = f.read(24)
        assert head[:8] == b'\x89PNG\r\n\x1a\n'
        assert struct.unpack('>II', head[16:24]) == (2600, 1760)
        # impression : les deux faces à leur vraie taille, sans l'appli autour
        p.evaluate("() => { window.__printed = 0; window.print = () => { window.__printed += 1; }; return typeof window.print; }")
        settle(p, 400)
        p.click('[data-a="hr-carte-print"]')
        p.wait_for_function("window.__printed === 1", timeout=4000)
        p.emulate_media(media='print')
        settle(p, 300)
        r = p.evaluate("""[...document.querySelectorAll('.hr-carte-f')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.width), Math.round(b.height)]; })""")
        assert len(r) == 2 and r[0][0] < r[1][0] and abs(r[0][1] - 238) <= 3 and abs(r[0][2] - 333) <= 3, r
        assert not p.locator('.rail').is_visible()
        snap(p, 'carte_impression')
        p.emulate_media(media='screen')
        # chez sarah (Tobin partagé « état ») : le recto, un verso sans statistiques
        view(s, f'heros/{tid}')
        s.locator('.view-heros .hr-carte').wait_for(timeout=10000)
        s.click('[data-a="hr-carte-flip"]')
        s.wait_for_selector('.hr-carte[data-face="verso"]', timeout=4000)
        settle(s, 900)
        assert s.locator('.hr-carte-stats').count() == 0
        assert 'only shares' in s.locator('.hr-carte-verso').inner_text()
        no_overflow(s, 'carte 390 sombre')
        snap(s, 'carte_verso_status_390_sombre')
        clean(p); clean(s)
        assert_clean(p); assert_clean(s)
    finally:
        ctx.close(); cs.close()


# ------------------------------------------------------------ 7. JO7 : tableau de bord personnel
@test('héros · tableau de bord personnel : mes jets (secrets compris), moyenne attendue par dé, jamais ceux des autres', real=True)
def t_tableau(b):
    ctx, p = open_as(b, 'julien')
    cs, s = open_as(b, 'sarah', w=1366, h=900, lang='en', scheme='dark')
    try:
        tid = my_char(p)['id']
        for vis, given in (('private', 20), ('gm', 20), ('group', 1), ('group', 12)):
            r = api(p, 'POST', B() + '/dice', {'expr': '1d20', 'visibility': vis, 'given': [given], 'characterId': tid})
            assert r['status'] == 201, r
        r = api(p, 'POST', B() + '/dice', {'expr': '2d6+2', 'visibility': 'group', 'dice': [5, 6], 'kind': 'damage', 'characterId': tid})
        assert r['status'] == 201, r
        sarah0 = api(s, 'GET', B() + '/me/stats')['body']
        # depuis « Mon espace » : la tuile du tableau de bord
        view(p, 'moi')
        p.click('a.esp-tile[data-key="t-tableau"]')
        p.wait_for_selector('.view-tableau .hr-tb-tiles', timeout=10000)
        settle(p, 400)
        tiles = p.locator('.hr-tb-tiles').inner_text()
        assert '20 naturels' in tiles and 'Dégâts infligés' in tiles, tiles
        assert p.locator('.hr-tb-tile[data-key="tile-nat20"] b').inner_text().strip() == '2', 'les deux 20 secrets comptent'
        assert p.locator('.hr-tb-tile[data-key="tile-dealt"] b').inner_text().strip() == '13'
        assert p.locator('.hr-tb-row[data-die="20"]').count() == 1 and p.locator('.hr-tb-row[data-die="6"]').count() == 1
        tip = p.locator('.hr-tb-row[data-die="20"] title').text_content()
        assert '10,5 attendu' in tip, tip
        # la table du graphique
        p.click('.hr-tb-table summary')
        assert 'd20' in p.locator('.hr-tb-table table').inner_text()
        no_overflow(p, 'tableau 390')
        snap(p, 'tableau_390', full=True)
        # une autre période : la donnée relue
        p.click('label:has(input[name="hr-tb-days"][value="30"])')
        p.wait_for_selector('input[name="hr-tb-days"][value="30"]:checked', timeout=4000)
        settle(p, 500)
        assert p.locator('.hr-tb-tile[data-key="tile-nat20"] b').inner_text().strip() == '2'
        # chez sarah : ses jets à elle, rien de julien (même ses jets publics)
        view(s, 'tableau')
        s.wait_for_selector('.view-tableau .hr-tb-tiles', timeout=10000)
        settle(s, 400)
        assert s.locator('.hr-tb-tile[data-key="tile-nat20"] b').inner_text().strip() == str(sarah0['crits']['nat20'])
        assert s.locator('.hr-tb-tile[data-key="tile-dealt"] b').inner_text().strip() == str(sarah0['degats']['inflige'])
        assert 'Only your data' in s.locator('[data-key="mine"]').inner_text()
        snap(s, 'tableau_1366_sombre_en', full=True)
        clean(p); clean(s)
        assert_clean(p); assert_clean(s)
    finally:
        ctx.close(); cs.close()
