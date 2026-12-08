# -*- coding: utf-8 -*-
"""Héros et prestige (3.1, lot 5, chantier heros-prestige ; vrai serveur : run.py "héros ·" --real --isolated).
1. Aux portes de la mort (VP24) : Tobin tombe à 0 PV ; la fiche se désature, le battement part, la case du jet qui
   s'allume brille ; stabilisé, la couleur revient ; trois échecs, il meurt ; au Panthéon, sa stèle gravée. Chez sarah,
   rien ne trahit son état. Animations réduites : la désaturation seule, sans battement.
2. Montée de niveau cinématique (VP22) : grand moment, puis version fixe (animations réduites).
3. Atelier de dés (VP38) : créer un jeu, l'activer, le voir chez un autre joueur.
4. Vitrine (VP39) : un titre débloqué, porté, vu dans la liste du groupe.
5. Carte de héros (VP40), mode débutant (JO6), tableau de bord personnel (JO7)."""
import os, re, shutil, tempfile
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


# ------------------------------------------------------------ JO6 : mode débutant
def wait_pref(p, key, value):
    for _ in range(30):
        if (api(p, 'GET', '/api/me')['body']['user'].get('prefs') or {}).get(key) == value:
            return
        p.wait_for_timeout(200)
    raise AssertionError(f'préférence {key} != {value}')


def end_combat(p):
    cur = api(p, 'GET', B() + '/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})


def quoi(p):
    p.click('.hr-db-fab')
    p.wait_for_selector('dialog.sheet[open].hr-db-sheet [data-db="quoi"]', timeout=5000); settle(p, 250)
    p.click('dialog.sheet[open] [data-db="quoi"]')
    p.wait_for_selector('dialog.sheet[open].hr-db-quoi', timeout=5000); settle(p, 400)
    return p.locator('dialog.sheet[open].hr-db-quoi')


def close_sheet(p):
    p.keyboard.press('Escape')
    p.wait_for_selector('dialog.sheet[open]', state='detached', timeout=5000); settle(p, 250)


@test('héros · mode débutant : un nombre expliqué (d’où vient ce +N), « que puis-je faire ? » hors combat, à mon tour et en réaction, glossaire au toucher, coupé d’un geste', real=True)
def t_debutant(b):
    ctx, p = open_as(b, 'julien')
    cn, n = open_as(b, 'noah', w=1366, h=900)
    ce = None
    try:
        set_prefs(p, beginner=False)
        wait_pref(p, 'beginner', False)
        tid = my_char(p)['id']
        view(p, f'fiche/{tid}')
        assert p.locator('.hr-db').count() == 0
        assert not p.evaluate("() => performance.getEntriesByType('resource').some((e) => /\\/debutant-[^/]*\\.js/.test(e.name))"), 'module chargé seulement avec le réglage'
        # Réglages › Apparence : le réglage du compte
        go(p, f"#/c/{CID['id']}/settings/apparence"); settle(p, 1500)
        p.locator('[data-key="a-beginner"] input[data-k="beginner"]').check(); settle(p, 900)
        wait_pref(p, 'beginner', True)
        p.wait_for_selector('.hr-db .hr-db-fab', timeout=8000)
        assert p.evaluate("document.documentElement.classList.contains('hr-debutant')")
        # « Explique-moi la fiche » : une compétence expliquée, rien ne se lance
        view(p, f'fiche/{tid}')
        p.click('.hr-db-fab')
        p.wait_for_selector('dialog.sheet[open].hr-db-sheet', timeout=5000); settle(p, 300)
        snap(p, 'debutant_menu_390')
        p.click('dialog.sheet[open] [data-db="explique"]')
        p.wait_for_selector('.hr-db-bandeau', timeout=5000); settle(p, 400)
        assert p.evaluate("document.documentElement.classList.contains('hr-db-explique')")
        sk = p.locator('[data-key="sk-mine"] .esp-skill').first
        bonus = sk.locator('b').inner_text().strip()
        sk.click(); p.wait_for_selector('.hr-db-bulle', timeout=4000); settle(p, 300)
        bulle = p.locator('.hr-db-bulle')
        assert 'Compétence' in bulle.locator('.hr-db-txt').inner_text()
        tot = bulle.locator('.hr-db-parts li').last.locator('b').inner_text().strip()
        assert tot == bonus, (tot, bonus)
        assert p.locator('[data-key="lastroll"]').count() == 0 and p.locator('dialog.sheet[open]').count() == 0, 'un toucher explique, il ne lance pas'
        no_overflow(p, 'bulle débutant 390')
        snap(p, 'debutant_explique_390')
        # la CA : explication + le détail de la fiche (explainFlow)
        p.click('.esp-kv .g1-kv[data-k="ac"]'); settle(p, 300)
        assert 'Classe d’armure' in bulle.inner_text() and 'armure' in bulle.locator('.hr-db-txt').inner_text()
        p.click('.hr-db-bulle .hr-db-detail')
        p.wait_for_selector('dialog.sheet[open]', timeout=5000); settle(p, 300)
        assert p.locator('.hr-db-bulle').count() == 0
        close_sheet(p)
        # un bouton sans explication : rien ne se passe, le bandeau le dit
        p.click('[data-a="f-menu"]'); settle(p, 300)
        assert p.locator('dialog.sheet[open]').count() == 0
        assert 'Rien à expliquer' in p.locator('.hr-db-bandeau').inner_text()
        p.click('.hr-db-bandeau .hr-db-fin'); settle(p, 300)
        assert p.locator('.hr-db-bandeau').count() == 0 and not p.evaluate("document.documentElement.classList.contains('hr-db-explique')")
        # glossaire au toucher : un terme du titre d'une carte, avec la règle de la version de règles
        p.locator('#sk-h .term').first.click(); p.wait_for_selector('.hr-db-bulle', timeout=4000); settle(p, 300)
        assert 'Compétence' in p.locator('.hr-db-bulle .hr-db-txt').inner_text()
        assert p.locator('.hr-db-bulle .srdref').count() == 1, 'lien vers la règle du glossaire'
        p.click('.hr-db-bulle .srdref')
        p.wait_for_selector('dialog.sheet[open].peek-sheet', timeout=6000); settle(p, 500)
        close_sheet(p)
        # « Que puis-je faire ? » hors combat
        end_combat(n)
        s = quoi(p)
        assert s.locator('.hr-db-sit[data-sit="hors"]').count() == 1
        assert s.locator('[data-key="g-explore"] .hr-db-sug').count() == 5 and s.locator('[data-key="g-rest"]').count() == 1
        assert s.locator('.hr-db-sug .srdref').count() >= 3, 'règles des actions (Observation, Étude…)'
        no_overflow(p, 'que puis-je faire 390')
        snap(p, 'debutant_quoi_390')
        close_sheet(p)
        # à mon tour : déplacement, action, action bonus
        cb = api(n, 'POST', B() + '/combats', {'name': 'Embuscade', 'combatants': [{'kind': 'npc', 'name': 'Gobelin', 'init': 5, 'hp': 7, 'ac': 15}]})
        assert cb['status'] == 201, cb
        j = api(p, 'POST', f"{B()}/combats/{cb['body']['id']}/ops", {'action': 'join', 'args': {'characterId': tid, 'init': 25}})
        assert j['status'] == 200, j
        me_c = next(x['id'] for x in j['body']['order'] if x.get('characterId') == tid)
        for _ in range(4):
            cur = api(n, 'GET', B() + '/combat')['body']['current']
            if cur.get('turnId') == me_c:
                break
            api(n, 'POST', f"{B()}/combats/{cb['body']['id']}/ops", {'action': 'next', 'args': {}})
        p.wait_for_function(f"() => (window.__GDG?.store?.get?.('/api/campaigns/{CID['id']}/combat')?.current?.turnId) === {me_c!r}", timeout=8000)
        s = quoi(p)
        assert s.locator('.hr-db-sit[data-sit="tour"]').count() == 1, s.inner_text()
        for g in ('move', 'action'):
            assert s.locator(f'[data-key="g-{g}"]').count() == 1, g
        assert 'jusqu’à' in s.locator('[data-key="g-move"]').inner_text()
        snap(p, 'debutant_tour_390')
        close_sheet(p)
        # le tour du gobelin : une réaction (attaque d'opportunité)
        api(n, 'POST', f"{B()}/combats/{cb['body']['id']}/ops", {'action': 'next', 'args': {}})
        p.wait_for_function(f"() => {{ const c = window.__GDG?.store?.get?.('/api/campaigns/{CID['id']}/combat')?.current; return c && c.turnId && c.turnId !== {me_c!r}; }}", timeout=8000)
        s = quoi(p)
        assert s.locator('.hr-db-sit[data-sit="attente"]').count() == 1
        assert s.locator('[data-key="sug-opportunity-attack"]').count() == 1
        close_sheet(p)
        end_combat(n)
        # en anglais, au PC, thème sombre : la bulle sous le nombre touché
        ce, e = open_as(b, 'sarah', w=1366, h=900, lang='en', scheme='dark')
        set_prefs(e, beginner=True)
        view(e, f"fiche/{my_char(e, 'Saz')['id']}")
        e.wait_for_selector('.hr-db .hr-db-fab', timeout=8000)
        e.click('.hr-db-fab'); e.wait_for_selector('dialog.sheet[open] [data-db="explique"]', timeout=5000); settle(e, 250)
        e.click('dialog.sheet[open] [data-db="explique"]'); e.wait_for_selector('.hr-db-bandeau', timeout=5000); settle(e, 400)
        e.locator('.esp-abil-b').nth(1).click(); e.wait_for_selector('.hr-db-bulle', timeout=4000); settle(e, 300)
        btxt = e.locator('.hr-db-bulle').inner_text()
        assert 'Ability' in btxt and 'rounded down' in btxt, btxt
        r1 = e.locator('.hr-db-bulle').bounding_box(); r2 = e.locator('.esp-abil-b').nth(1).bounding_box()
        assert abs((r1['y']) - (r2['y'] + r2['height'])) < 30 or abs((r1['y'] + r1['height']) - r2['y']) < 30, 'bulle collée au nombre touché'
        snap(e, 'debutant_1366_sombre_en')
        e.keyboard.press('Escape'); settle(e, 200)
        assert e.locator('.hr-db-bulle').count() == 0
        e.keyboard.press('Escape'); settle(e, 200)
        assert e.locator('.hr-db-bandeau').count() == 0
        set_prefs(e, beginner=False)
        # coupé d'un geste (avec « Rétablir »)
        p.click('.hr-db-fab'); p.wait_for_selector('dialog.sheet[open] [data-db="off"]', timeout=5000); settle(p, 250)
        p.click('dialog.sheet[open] [data-db="off"]')
        p.wait_for_selector('.hr-db', state='detached', timeout=5000)
        assert not p.evaluate("document.documentElement.classList.contains('hr-debutant')")
        wait_pref(p, 'beginner', False)
        p.locator('#toasts button:has-text("Rétablir")').click()
        p.wait_for_selector('.hr-db .hr-db-fab', timeout=5000)
        wait_pref(p, 'beginner', True)
        # la page du mode, depuis Mon espace : les mêmes gestes, et le mode rallumé d'un geste
        view(p, 'moi')
        p.wait_for_selector('[data-key="t-debutant"]', timeout=5000).click()
        p.wait_for_selector('[data-key="db-actions"]', timeout=8000); settle(p, 300)
        no_overflow(p, 'page du mode débutant 390')
        p.click('[data-a="hr-db-quoi"]')
        p.wait_for_selector('dialog.sheet[open].hr-db-quoi', timeout=5000); settle(p, 300)
        close_sheet(p)
        p.click('[data-a="hr-db-off"]')
        p.wait_for_selector('[data-key="db-off"] [data-a="hr-db-on"]', timeout=5000)
        p.wait_for_selector('.hr-db', state='detached', timeout=5000)
        wait_pref(p, 'beginner', False)
        p.click('[data-a="hr-db-on"]')
        p.wait_for_selector('[data-key="db-actions"]', timeout=5000)
        p.wait_for_selector('.hr-db .hr-db-fab', timeout=5000)
        wait_pref(p, 'beginner', True)
        set_prefs(p, beginner=False)
        p.wait_for_selector('.hr-db', state='detached', timeout=5000)
        wait_pref(p, 'beginner', False)
        clean(p); clean(n); clean(e)
        assert_clean(p, 'julien'); assert_clean(n, 'noah'); assert_clean(e, 'sarah')
    finally:
        try:
            end_combat(n); set_prefs(p, beginner=False)
        except Exception:  # noqa: BLE001
            pass
        ctx.close(); cn.close()
        if ce:
            ce.close()


# ------------------------------------------------------------ VP22 : montée de niveau cinématique
def level_up(p, tid, reduced_label):
    """Un premier avis temps réel donne le niveau connu, puis la montée de niveau (comme la montée guidée)."""
    act(p, tid, 'inspiration', {})
    settle(p, 1200)
    lvl0 = api(p, 'GET', f"{B()}/characters/{tid}")['body']['sheet']['level']
    act(p, tid, 'levelUp', {'hp': 'fixed'})
    return lvl0


@test('héros · montée de niveau : grand moment (portrait, cadre, niveau), puis version fixe avec les animations réduites', real=True)
def t_montee(b):
    ctx, p = open_as(b, 'julien')
    cr, r = open_as(b, 'julien', w=1366, h=900, reduced=True, scheme='dark')
    tid = my_char(p)['id']
    try:
        view(p, f'fiche/{tid}')
        view(r, f'fiche/{tid}')
        lvl0 = level_up(p, tid, '')
        p.wait_for_selector('.hr-lv.hr-lv-big', timeout=10000)
        assert p.locator('.hr-lv .hr-lv-num').inner_text().strip() == str(lvl0 + 1)
        assert 'Tobin' in p.locator('.hr-lv .hr-lv-name').inner_text()
        # le focus arrive 40 ms après l'affichage (_montee.js) : on l'attend, au lieu de le lire aussitôt (raté sous charge)
        p.wait_for_function("document.activeElement?.matches('[data-hr-lv-skip]')", timeout=3000)
        settle(p, 2900)  # le niveau gravé (1,5 s + 1,1 s), avant la fermeture (5 s)
        snap(p, 'montee_390')
        # animations réduites (même compte, autre appareil) : la version fixe, sans mouvement
        r.wait_for_selector('.hr-lv.hr-lv-fixed', timeout=10000)
        settle(r, 300)
        anim = r.evaluate("() => getComputedStyle(document.querySelector('.hr-lv .hr-lv-in')).animationName")
        assert anim in ('none', ''), anim
        snap(r, 'montee_1366_sombre_fixe')
        r.click('.hr-lv [data-hr-lv-skip]')
        r.wait_for_selector('.hr-lv', state='detached', timeout=4000)
        # « Passer » ferme le grand moment ; une seule fois par niveau (un nouvel avis ne le rejoue pas)
        p.keyboard.press('Escape')
        p.wait_for_selector('.hr-lv', state='detached', timeout=4000)
        act(p, tid, 'inspiration', {})
        settle(p, 1500)
        assert p.locator('.hr-lv').count() == 0
        clean(p); clean(r)
        assert_clean(p); assert_clean(r)
    finally:
        for _ in range(3):
            api(p, 'POST', f"{B()}/characters/{tid}/undo", {})
        ctx.close(); cr.close()


def open_tv(b, token, w=1920, h=1080):
    ctx, tv = new_page(b, w=w, h=h, real=True, lang='fr', hash='#/tv/' + token, reduced=False)
    tv.wait_for_selector('.tv[data-key="tv"]', timeout=10000)
    settle(tv, 800)
    return ctx, tv


@test('héros · montée de niveau à l’écran de table : bannière nommée si l’état est partagé, anonyme avec « nom seul »', real=True)
def t_montee_tv(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900)
    ctx, p = open_as(b, 'julien')
    tid = my_char(p)['id']
    share0 = api(p, 'GET', f"{B()}/characters/{tid}")['body'].get('shareGroup') or 'status'
    tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Héros'})['body']
    cT, tv = open_tv(b, tok['token'])
    ups = 0
    try:
        api(p, 'PATCH', f"{B()}/characters/{tid}", {'shareGroup': 'status'})
        lvl0 = level_up(p, tid, ''); ups += 1
        tv.wait_for_selector('.cin-tv-m[data-cin-moment="level"]', timeout=12000)
        settle(tv, 900)
        txt = tv.inner_text('.cin-tv-m[data-cin-moment="level"]')
        assert 'Tobin' in txt and str(lvl0 + 1) in txt, txt
        assert 'atteint le niveau' in tv.inner_text('[data-cin-live]')
        snap(tv, 'montee_tv_1920')
        tv.wait_for_selector('.cin-tv-m[data-cin-moment="level"]', state='detached', timeout=8000)
        # partage « nom seul » : la bannière reste anonyme (ni nom ni niveau)
        p.keyboard.press('Escape')
        api(p, 'PATCH', f"{B()}/characters/{tid}", {'shareGroup': 'name'})
        level_up(p, tid, ''); ups += 1
        tv.wait_for_selector('.cin-tv-m[data-cin-moment="level"]', timeout=12000)
        txt = tv.inner_text('.cin-tv-m[data-cin-moment="level"]')
        assert 'Un héros gagne un niveau' in txt and 'Tobin' not in txt and str(lvl0 + 2) not in txt, txt
        assert 'Tobin' not in tv.inner_text('[data-cin-live]')
        clean(p)
        assert_clean(p)
    finally:
        for _ in range(2 * ups):  # inspiration + montée de niveau, à chaque fois
            api(p, 'POST', f"{B()}/characters/{tid}/undo", {})
        api(p, 'PATCH', f"{B()}/characters/{tid}", {'shareGroup': share0})
        api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        ctx.close(); cN.close(); cT.close()

# ------------------------------------------------------------ VP38 : atelier de dés
@test('héros · atelier de dés : un jeu créé dans la boîte, gravé et marqué d’un symbole, activé, vu chez un autre joueur', real=True)
def t_atelier(b):
    ctx, p = open_as(b, 'julien')
    cr, r = open_as(b, 'remy', w=1366, h=900, scheme='dark')
    try:
        uid = api(p, 'GET', '/api/me')['body']['user']['id']
        before = api(p, 'GET', '/api/me')['body']['user'].get('prefs') or {}
        go(p, f"#/c/{CID['id']}/settings/des"); settle(p, 1500)
        p.wait_for_selector('[data-key="dz-box"]', timeout=8000)
        p.click('[data-a="dz-box-new"]')
        p.wait_for_selector('dialog.sheet[open] input[name="name"]', timeout=5000)
        p.fill('dialog.sheet[open] input[name="name"]', 'Nuit d’orage')
        p.click('dialog.sheet[open] [data-ok]')
        p.wait_for_selector('dialog.sheet[open]', state='detached', timeout=5000); settle(p, 600)
        assert 'Nuit d’orage' in p.locator('.dz-set-i.on').inner_text(), 'le nouveau jeu est actif'
        # l'atelier : verre, gravure en relief, symbole « lune » sur le 20, traînée d'étoiles, une couleur de la palette
        sw = p.locator('input[name="dz-color"]').nth(3)
        color = sw.get_attribute('value')
        p.locator('label.dz-sw').nth(3).click(); settle(p, 400)
        p.click('label[data-key="dzs-glass"]'); settle(p, 400)
        p.click('label:has(> input[data-a="dz-engrave"][value="raised"])'); settle(p, 400)
        p.click('label:has(> input[data-a="dz-symbol"][value="moon"])'); settle(p, 400)
        p.click('label:has(> input[data-a="dz-trail"][value="stars"])'); settle(p, 900)
        for _ in range(30):
            look = next((x['look'] for x in api(r, 'GET', B() + '/dice/looks')['body']['items'] if x['userId'] == uid), {})
            if look.get('symbol') == 'moon' and look.get('trail') == 'stars':
                break
            p.wait_for_timeout(200)
        assert look.get('style') == 'glass' and look.get('engrave') == 'raised' and look.get('color') == color, look
        no_overflow(p, 'atelier 390')
        snap(p, 'atelier_390', full=True)
        # un second jeu : le premier reste dans la boîte, on revient à lui d'un geste
        sets = p.locator('.dz-set-i').count()
        assert sets >= 2, sets
        first = p.locator('.dz-set-i:not(.on) [data-a="dz-box-use"]').first
        first.click(); settle(p, 800)
        assert 'Nuit d’orage' not in p.locator('.dz-set-i.on').inner_text()
        p.locator('.dz-set-i:has-text("Nuit d’orage") [data-a="dz-box-use"]').click(); settle(p, 800)
        assert 'Nuit d’orage' in p.locator('.dz-set-i.on').inner_text()
        # un jet public : remy le voit avec ces dés
        roll = api(p, 'POST', B() + '/dice', {'expr': '1d20', 'visibility': 'group', 'given': [17]})
        assert roll['status'] == 201, roll
        view(r, 'des')
        r.wait_for_selector(f"li[data-key=\"h-{roll['body']['id']}\"] .dz-chip", state='attached', timeout=10000)
        style = r.locator(f"li[data-key=\"h-{roll['body']['id']}\"] .dz-chip").get_attribute('style') or ''
        assert color.lower() in style.lower(), (color, style)
        snap(r, 'atelier_vu_remy_1366_sombre')
        clean(p); clean(r)
        assert_clean(p); assert_clean(r)
    finally:
        api(p, 'PATCH', '/api/me', {'prefs': {'diceBox': before.get('diceBox'), 'diceLook': before.get('diceLook')}})
        ctx.close(); cr.close()


# ------------------------------------------------------------ VP39 : vitrine
@test('héros · vitrine : un titre gagné en jouant, porté, vu sur la carte chez sarah ; titre maison du MJ ; rien à acheter', real=True)
def t_vitrine(b):
    ctx, p = open_as(b, 'julien')
    cn, n = open_as(b, 'noah', w=1366, h=900)
    cs, s = open_as(b, 'sarah', w=1366, h=900, lang='en', scheme='dark')
    sess = None
    tid = my_char(p)['id']
    try:
        st = api(p, 'GET', B() + '/prestige')['body']
        if not any(t['earned'] for t in st['catalogue']['titles']):
            sess = api(n, 'POST', B() + '/sessions', {'title': 'Première'})['body'].get('id')
            st = api(p, 'GET', B() + '/prestige')['body']
        won = next(t for t in st['catalogue']['titles'] if t['earned'])
        assert any(not t['earned'] for t in st['catalogue']['titles']), 'des titres restent à gagner'
        view(p, 'vitrine')
        card = p.locator(f'article.hr-vcard[data-key="c-{tid}"]')
        card.wait_for(timeout=10000)
        # ce qui n'est pas gagné : montré avec le succès qui le donne, jamais à acheter
        locked = card.locator('.hr-opt.locked').first
        assert locked.locator('input').is_disabled() and 'À gagner' in locked.inner_text() or 'gagn' in locked.inner_text(), locked.inner_text()
        assert p.locator('#view [data-a*="buy"], #view [data-a*="achat"], #view [data-a*="shop"]').count() == 0, 'rien ne s’achète'
        assert not re.search(r'\b\d+\s?(po|gp|pa|pc)\b', p.locator('#view').inner_text()), 'aucun prix'
        label = card.locator(f'label[data-key="o-title-{won["id"]}"]')
        name = label.locator('.hr-opt-t').inner_text().strip()
        label.click()
        p.wait_for_function(f"() => document.querySelector('article.hr-vcard[data-key=\"c-{tid}\"] .hr-title')?.textContent.includes({name!r})", timeout=8000)
        no_overflow(p, 'vitrine 390')
        snap(p, 'vitrine_390', full=True)
        # chez sarah (partage « état ») : le titre sur la carte de héros de Tobin
        go(s, f"#/c/{CID['id']}/heros/{tid}"); settle(s, 1200)
        s.wait_for_selector('.hr-carte', timeout=10000)
        assert api(s, 'GET', f"{B()}/characters/{tid}")['body']['vitrine']['title'] == won['id']
        # titre maison du MJ : créé, accordé à Tobin, proposé à julien
        view(n, 'vitrine')
        n.click('[data-a="hr-title-new"]')
        n.wait_for_selector('dialog.sheet[open] input[name="text"]', timeout=5000)
        n.fill('dialog.sheet[open] input[name="text"]', 'Pourfendeur de rats')
        n.check(f'dialog.sheet[open] input[name="c_{tid}"]')
        n.click('dialog.sheet[open] [data-ok]')
        n.wait_for_selector('dialog.sheet[open]', state='detached', timeout=5000); settle(n, 600)
        assert 'Pourfendeur de rats' in n.locator('[data-key="titres"]').inner_text()
        view(p, 'moi')
        view(p, 'vitrine')
        card = p.locator(f'article.hr-vcard[data-key="c-{tid}"]')
        card.locator('label:has-text("Pourfendeur de rats")').click()
        p.wait_for_function(f"() => document.querySelector('article.hr-vcard[data-key=\"c-{tid}\"] .hr-title')?.textContent.includes('Pourfendeur de rats')", timeout=8000)
        go(s, f"#/c/{CID['id']}/heros/{tid}"); settle(s, 1500)
        assert 'Pourfendeur de rats' in s.locator('.hr-carte').inner_text()
        snap(s, 'vitrine_carte_sarah_1366_sombre_en')
        clean(p); clean(n); clean(s)
        assert_clean(p); assert_clean(n); assert_clean(s)
    finally:
        api(p, 'PUT', f"{B()}/characters/{tid}/vitrine", {'title': ''})
        if sess:
            api(n, 'POST', f"{B()}/sessions/{sess}/end", {})
        ctx.close(); cn.close(); cs.close()
