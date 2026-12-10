# -*- coding: utf-8 -*-
"""Aperçus au survol partout, contre le VRAI serveur (run.py --real).
- Julien (joueur, français, téléphone tactile 390 px) : un appui long sur un objet du sac (« Dague » : fiche
  d'équipement de la version de règles) ouvre l'aperçu épinglé, sans ouvrir la fiche de l'objet ; un objet
  personnalisé montre sa propre carte ; un appui long sur un état du choix des états montre ses effets sans le cocher ;
  ✕ ferme. Quand le MJ masque la fiche « Dagger », l'objet du sac n'y mène plus et aucune requête n'est faite.
- Noah (MJ, anglais, PC 1366 px, souris) : survol d'un sort dans le compendium de l'écran du MJ (niveau, école,
  incantation, composantes, durée, début du texte, « Open entry »), l'aperçu ne couvre pas l'élément, reste ouvert sous
  la souris, s'épingle et ne se laisse pas remplacer, Échap le ferme ; survol d'un monstre d'une rencontre (CA, PV) ;
  clavier : le focus ouvre, Échap ferme, Entrée garde l'action du bouton. Aucun mot français en anglais.
Captures « apercus_* » ; console propre ; chaque test remet les données dans leur état d'avant."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, CFG, _block_fonts

POP = '#srd-peek'
TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = ['Ouvrir', 'Épingler', 'Fermer', 'Objet', 'Équipement', 'Sort', 'Portée', 'Durée', 'Niveau', 'Monstre']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def touch_page(b, w=390, h=844):
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, locale='fr-FR', reduced_motion='reduce', has_touch=True, is_mobile=True, bypass_csp=True)
    ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), _block_fonts)
    page = ctx.new_page()
    page.errors = []
    page.on('console', lambda m: page.errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    page.on('pageerror', lambda e: page.errors.append('PAGEERROR ' + str(e)))
    page.goto(f"{CFG['real']}/?e2e=1#/login")
    page.wait_for_selector('body.ready', timeout=15000)
    return ctx, page


def long_press(p, cdp, loc, ms=750):
    """Appui long tactile (événements touch de Chrome → pointerType « touch ») au centre de l'élément."""
    loc.scroll_into_view_if_needed()
    settle(p, 200)
    bb = loc.bounding_box()
    x, y = bb['x'] + min(bb['width'] / 2, 40), bb['y'] + bb['height'] / 2
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    p.wait_for_timeout(ms)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    settle(p, 300)


def neutral_point(p):
    """Un point de l'écran sans rien de touchable (ni lien, ni bouton, ni bandeau des PV, ni aperçu) : depuis la 3.0, la barre
    de présence d'une session en cours fait descendre le bandeau du personnage, un point fixe pourrait tomber dessus."""
    return p.evaluate("""() => {
      const busy = 'a,button,input,select,textarea,label,summary,[role=button],[tabindex],[data-a],[data-peek],[data-peek-local],dialog,#srd-peek,header,nav,.hp-banner,[onclick]';
      for (const [x, y] of [[4, 420], [4, 320], [4, 520], [386, 420], [195, 420], [20, 120]]) {
        const e = document.elementFromPoint(x, y);
        if (e && !e.closest(busy)) return [x, y];
      }
      return [4, 420];
    }""")


def tap_at(p, cdp, x, y):
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    settle(p, 300)


def peek_visible(p):
    return p.evaluate(f"() => {{ const e = document.querySelector('{POP}'); return !!e && !e.hidden && e.getBoundingClientRect().height > 0; }}")


def peek_ready(p, timeout=6000, has=''):
    try:
        p.wait_for_function(f"""() => {{ const e = document.querySelector('{POP}'); return e && !e.hidden && !e.querySelector('.skel') && e.textContent.includes({has!r}); }}""", timeout=timeout)
    except Exception as e:  # noqa: BLE001
        state = p.evaluate(f"() => {{ const e = document.querySelector('{POP}'); return e ? [e.hidden, e.textContent.slice(0, 200)] : null; }}")
        raise AssertionError(f'aperçu attendu ({has!r}) : {state}') from e
    settle(p, 150)
    return p.locator(POP).text_content()


def no_cover(p, sel):
    """L'aperçu ne recouvre pas l'élément survolé (au-dessous ou au-dessus) et reste dans l'écran."""
    r = p.evaluate(f"""() => {{ const a = document.querySelector({sel!r}).getBoundingClientRect(), b = document.querySelector('{POP}').getBoundingClientRect();
      return {{ a: [a.top, a.bottom], b: [b.top, b.bottom, b.left, b.right], w: innerWidth, h: innerHeight }}; }}""")
    (at, ab), (bt, bb, bl, br) = r['a'], r['b']
    assert bt >= ab - 0.5 or bb <= at + 0.5, f'aperçu sur l’élément : {r}'
    assert bl >= 0 and br <= r['w'] and bt >= 0 and bb <= r['h'] + 0.5, f'aperçu hors de l’écran : {r}'


@test('aperçus : au téléphone (julien, FR), appui long sur un objet du sac et sur un état ; fiche masquée sans requête', real=True)
def t_apercus_phone(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 300)
    cid = pn.evaluate("location.hash.split('/')[2]")
    cj, pj = touch_page(b)
    cdp = cj.new_cdp_session(pj)
    reqs = []
    pj.on('request', lambda r: reqs.append(r.url))
    custom_id = None
    tobin = None
    hidden = False
    try:
        login(pj, 'julien'); settle(pj, 600)
        tobin = next(c for c in api(pj, 'GET', f'/api/campaigns/{cid}/characters?owner=me')['body']['items'] if c['name'].startswith('Tobin'))
        conds_before = [x.get('id') for x in tobin['sheet'].get('conditions', [])]
        r = api(pj, 'POST', f"/api/campaigns/{cid}/characters/{tobin['id']}/actions", {'action': 'itemAdd', 'args': {'name': 'Galet de la Garonne', 'qty': 1, 'cat': 'personal', 'note': 'Porte-bonheur offert par la vieille Mère Grise.'}})
        assert r['status'] == 200, r
        inv = r['body'].get('sheet', {}).get('inventory') or api(pj, 'GET', f"/api/campaigns/{cid}/characters/{tobin['id']}")['body']['sheet']['inventory']
        custom_id = next(i['id'] for i in inv if i['name'] == 'Galet de la Garonne')
        go(pj, f"#/c/{cid}/sac/{tobin['id']}"); pj.wait_for_selector('.view-sac', timeout=8000); settle(pj, 900)
        dague = pj.locator('.g1-item-n[data-peek]', has_text='Dague').first
        assert dague.get_attribute('data-peek') == 'equipement:dagger', dague.get_attribute('data-peek')
        # appui long : aperçu épinglé de la fiche d'équipement ; la fiche de l'objet ne s'ouvre pas
        long_press(pj, cdp, dague)
        txt = peek_ready(pj, has='Dagger')
        assert 'Équipement' in txt and 'Dague' in txt and 'Dégâts' in txt and '1d4' in txt, txt
        assert 'Finesse' in txt and 'Prix' in txt and '2 po' in txt and 'Ouvrir la fiche' in txt, txt
        assert pj.get_attribute(POP, 'role') == 'dialog', 'appui long : aperçu épinglé'
        assert pj.locator(TOP).count() == 0, 'l’appui long n’ouvre pas la fiche de l’objet'
        assert pj.locator(f'{POP} [data-peek-close]').bounding_box()['height'] >= 44, 'bouton ✕ de 44 px'
        no_overflow(pj, 'aperçu au téléphone')
        no_cover(pj, '.g1-item-n[data-peek="equipement:dagger"]')
        shot(pj, 'apercus_sac_fr_390')
        # un appui ailleurs ferme l'aperçu épinglé
        tap_at(pj, cdp, *neutral_point(pj))
        assert not peek_visible(pj), 'appui ailleurs : fermé'
        assert pj.locator(TOP).count() == 0
        # objet personnalisé : sa propre carte (catégorie, note), sans requête
        galet = pj.locator('.g1-item-n[data-peek-local]', has_text='Galet de la Garonne').first
        n0 = len(reqs)
        long_press(pj, cdp, galet)
        txt = peek_ready(pj, has='Galet')
        assert 'Objet personnalisé' in txt and 'Mère Grise' in txt, txt
        assert not any('/srd/' in u for u in reqs[n0:]), reqs[n0:]
        pj.locator(f'{POP} [data-peek-close]').tap(); settle(pj, 300)
        assert not peek_visible(pj), '✕ ferme'
        # un appui court garde l'action de l'élément : la fiche de l'objet s'ouvre
        dague.tap(); settle(pj, 700)
        pj.wait_for_selector(TOP, timeout=6000)
        assert not peek_visible(pj), 'un appui court : pas d’aperçu'
        pj.locator(TOP).last.locator('.sheet-h [data-close]').tap(); settle(pj, 500)
        # état : appui long dans le choix des états → effets, sans cocher l'état
        go(pj, f"#/c/{cid}/fiche/{tobin['id']}"); pj.wait_for_selector('.view-fiche', timeout=8000); settle(pj, 800)
        pj.locator('[data-a="f-conds"]').first.tap(); settle(pj, 600)
        pj.wait_for_selector(f'{TOP} [data-sa="cond"][data-id="prone"]', timeout=6000)
        chip = pj.locator(f'{TOP} [data-sa="cond"][data-id="prone"]')
        assert chip.get_attribute('data-peek') == 'etat:g-prone-condition'
        long_press(pj, cdp, chip)
        txt = peek_ready(pj, has='Prone')
        # 4.0 (srd-francais) : texte officiel français de l'état pour un joueur en français
        assert 'État' in txt and 'À terre' in txt and 'Déplacement limité' in txt and 'Effet sur les attaques' in txt and 'Restricted Movement' not in txt, txt
        assert 'désavantage' in txt.lower(), 'résumé en français (CONDITIONS.brief)'
        assert chip.get_attribute('aria-pressed') == 'false', 'l’appui long ne coche pas l’état'
        assert pj.evaluate(f"document.querySelector('{POP}').closest('dialog') !== null"), 'aperçu dans la feuille (sinon inerte)'
        no_overflow(pj, 'aperçu d’un état')
        shot(pj, 'apercus_etat_fr_390')
        pj.locator(f'{POP} [data-peek-close]').tap(); settle(pj, 300)
        assert not peek_visible(pj), '✕ ferme (sans faux survol du doigt sur l’état d’en dessous)'
        assert pj.locator(TOP).count() == 1, 'la feuille des états reste ouverte'
        pj.locator(TOP).last.locator('.sheet-h [data-close]').tap(); settle(pj, 500)
        after = api(pj, 'GET', f"/api/campaigns/{cid}/characters/{tobin['id']}")['body']['sheet']
        assert [x.get('id') for x in after.get('conditions', [])] == conds_before, 'états inchangés'
        # fiche masquée par le MJ : l'objet du sac n'y mène plus, aucune requête pour elle
        assert api(pn, 'PUT', f'/api/campaigns/{cid}/reference/equipement/dagger/hidden', {'hidden': True})['status'] == 200
        hidden = True
        pj.reload(); pj.wait_for_selector('body.ready', timeout=15000)
        go(pj, f"#/c/{cid}/sac/{tobin['id']}"); pj.wait_for_selector('.view-sac', timeout=8000); settle(pj, 900)
        reqs.clear()
        dague = pj.locator('.g1-item-n', has_text='Dague').first
        assert dague.get_attribute('data-peek') is None, 'fiche masquée : pas de lien vers elle'
        long_press(pj, cdp, dague)
        txt = peek_ready(pj, has='Dague')
        assert 'Objet personnalisé' in txt and 'Ouvrir la fiche' not in txt, txt
        assert not any('dagger' in u for u in reqs), [u for u in reqs if 'dagger' in u]
        tap_at(pj, cdp, *neutral_point(pj))
    finally:
        if hidden:
            api(pn, 'PUT', f'/api/campaigns/{cid}/reference/equipement/dagger/hidden', {'hidden': False})
        if custom_id and tobin:
            api(pj, 'POST', f"/api/campaigns/{cid}/characters/{tobin['id']}/actions", {'action': 'itemRemove', 'args': {'id': custom_id}})
    clean(pj); assert_clean(pj, 'julien')
    clean(pn); assert_clean(pn, 'noah')
    cj.close(); cn.close()


@test('aperçus : au PC (noah, EN), survol d’un sort et d’un monstre de rencontre ; épingler ; clavier', real=True)
def t_apercus_pc(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 300)
    cid = pn.evaluate("location.hash.split('/')[2]")
    eid = None
    try:
        r = api(pn, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'encounter', 'title': 'Peek ambush', 'visibility': 'gm', 'data': {'monsters': [{'srd': 'ogre', 'name': 'Ogre', 'count': 2}]}})
        assert r['status'] == 201, r
        eid = r['body']['id']
        go(pn, f'#/c/{cid}/ecran-mj'); pn.wait_for_selector('.view-ecran-mj', timeout=8000); settle(pn, 800)
        pn.fill('#mj-srdq', 'Fireball'); settle(pn, 900)
        res = '[data-a="mj-srd-open"][data-peek="sort:fireball"]'
        pn.wait_for_selector(res, timeout=8000)
        # survol d'un sort : l'essentiel en un coup d'œil, sans couvrir l'élément
        pn.mouse.move(5, 5); settle(pn, 200)
        pn.hover(res)
        txt = peek_ready(pn, has='bright streak')
        for w in ['Spell', 'Level 3', 'Evocation', 'Fireball', 'Casting Time', 'Action', 'Range', '150 feet', 'Components', 'V, S, M', 'Duration', 'Instantaneous', 'Open entry']:
            assert w in txt, (w, txt)
        assert 'Click: full entry' not in txt, 'le bouton garde son action : pas d’indice de lien'
        assert not any(f in txt for f in FRENCH), txt
        assert pn.get_attribute(res, 'aria-describedby') == 'srd-peek'
        assert pn.get_attribute(POP, 'role') == 'tooltip'
        no_cover(pn, res)
        shot(pn, 'apercus_sort_en_1366')
        # la souris passe sur l'aperçu : il reste ouvert ; on l'épingle ; il ne se laisse plus remplacer ni fermer en sortant
        bb = pn.locator(POP).bounding_box()
        pn.mouse.move(bb['x'] + 30, bb['y'] + bb['height'] / 2, steps=6); settle(pn, 600)
        assert peek_visible(pn), 'reste ouvert sous la souris'
        pn.locator(f'{POP} [data-peek-pin]').click(); settle(pn, 200)
        assert pn.get_attribute(POP, 'role') == 'dialog'
        assert pn.locator(f'{POP} [data-peek-close]').count() == 1
        pn.mouse.move(1300, 880, steps=4); settle(pn, 700)
        assert peek_visible(pn) and 'Fireball' in pn.locator(POP).text_content(), 'épinglé : reste ouvert'
        pn.keyboard.press('Escape'); settle(pn, 200)
        assert not peek_visible(pn), 'Échap ferme l’aperçu épinglé'
        # monstre d'une rencontre (écran du MJ) : CA et PV pour le MJ
        mon = f'[data-key="e-{eid}"] .srdref[data-srd="monstre:ogre"]'
        pn.wait_for_selector(mon, timeout=8000)
        pn.mouse.move(5, 5); settle(pn, 200)
        pn.hover(mon)
        txt = peek_ready(pn, has='Ogre')
        assert 'Monster' in txt and 'AC' in txt and 'HP' in txt and 'Speed' in txt, txt
        assert not any(f in txt for f in FRENCH), txt
        no_cover(pn, mon)
        shot(pn, 'apercus_monstre_en_1366')
        pn.mouse.move(5, 880); settle(pn, 600)
        assert not peek_visible(pn), 'la souris s’en va : fermé'
        # Rencontres : même aperçu sur la carte de la rencontre
        go(pn, f'#/c/{cid}/rencontres'); pn.wait_for_selector('.view-rencontres', timeout=8000); settle(pn, 800)
        card = f'.srdref[data-srd="monstre:ogre"]'
        pn.wait_for_selector(card, timeout=8000)
        pn.hover(f'{card} >> nth=0')
        txt = peek_ready(pn, has='Ogre')
        assert 'Monster' in txt, txt
        pn.mouse.move(5, 880); settle(pn, 500)
        # clavier : le focus ouvre, Échap ferme, Entrée garde l'action du bouton (fiche du compendium)
        go(pn, f'#/c/{cid}/ecran-mj'); pn.wait_for_selector('.view-ecran-mj', timeout=8000); settle(pn, 800)
        pn.fill('#mj-srdq', 'Fireball'); settle(pn, 900)
        pn.wait_for_selector(res, timeout=8000)
        pn.focus('#mj-srdq')
        for _ in range(6):
            pn.keyboard.press('Tab'); settle(pn, 150)
            if pn.evaluate("!!document.activeElement?.matches('[data-peek]')"):
                break
        assert pn.evaluate("document.activeElement.dataset.peek") == 'sort:fireball'
        txt = peek_ready(pn, has='bright streak')
        assert 'Level 3' in txt, txt
        pn.keyboard.press('Escape'); settle(pn, 200)
        assert not peek_visible(pn), 'Échap ferme'
        assert pn.evaluate("document.activeElement.dataset.peek") == 'sort:fireball', 'le focus reste sur le bouton'
        pn.keyboard.press('Enter'); settle(pn, 900)
        pn.wait_for_selector(TOP, timeout=6000)
        assert 'Fireball' in pn.locator(TOP).last.inner_text()
        pn.keyboard.press('Escape'); settle(pn, 400)
    finally:
        if eid:
            api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')
    clean(pn); assert_clean(pn, 'noah')
    cn.close()


@test('aperçus : Mes sorts (sarah, EN, 1366) — survol d’un sort à ajouter, le clic déplie toujours la fiche', real=True)
def t_apercus_sorts(b):
    cs, ps = new_page(b, w=1366, h=900, real=True, lang='en')
    login(ps, 'sarah'); settle(ps, 600)
    cid = ps.evaluate("location.hash.split('/')[2]")
    saz = next(c for c in api(ps, 'GET', f'/api/campaigns/{cid}/characters?owner=me')['body']['items'] if c['name'] == 'Saz')
    go(ps, f"#/c/{cid}/sorts/{saz['id']}"); ps.wait_for_selector('.view-sorts', timeout=8000); settle(ps, 900)
    ps.click('label:has(input[name="g2tab"][value="add"])'); settle(ps, 900)
    name = '.g2-sp-name[data-peek^="sort:"]'
    ps.wait_for_selector(name, timeout=8000)
    first = ps.locator(name).first
    ref = first.get_attribute('data-peek')
    ps.mouse.move(5, 5); settle(ps, 200)
    first.hover()
    txt = peek_ready(ps, has='Casting Time')
    assert 'Spell' in txt and 'Range' in txt and 'Duration' in txt and 'Open entry' in txt, txt
    assert not any(f in txt for f in FRENCH), txt
    shot(ps, 'apercus_messorts_en_1366')
    # le clic garde son action : la fiche du sort se déplie dans la liste, l'aperçu se ferme
    first.click(); settle(ps, 500)
    assert not peek_visible(ps)
    assert ps.locator('.g2-sp.open .g2-sp-card').count() == 1, 'fiche dépliée'
    assert ps.locator(f'.g2-sp.open .g2-sp-name[data-peek="{ref}"]').count() == 0, 'fiche dépliée : plus d’aperçu en double'
    clean(ps); assert_clean(ps, 'sarah')
    cs.close()
