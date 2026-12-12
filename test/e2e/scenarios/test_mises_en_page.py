# -*- coding: utf-8 -*-
"""Lot 3 (UX3, UX4) « Mises en page » contre le VRAI serveur : fiche en trois colonnes au PC (1366) et en deux à la
tablette (1024), wiki maître-détail (l'adresse suit la sélection, retour arrière, focus gardé dans la liste), écran du
MJ en grille libre (déplacer et redimensionner au clavier et à la souris, réglage gardé après rechargement, ordre de
lecture à la tablette et au téléphone, proposition « Scène en cours »), combat et carte à la tablette (1024 × 768) et au
téléphone tenu en paysage (844 × 390 : barre des espaces sur le côté, barre d'outils latérale, carte sur toute la
hauteur). Le téléphone en portrait (390) ne change pas. Aucun débordement."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

SHOTS = []
TOP = 'dialog.sheet[open]:not(.out)'


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def patch_prefs(p, path, body):
    """Écrit les préférences de campagne comme le client (core/prefs.js : copie locale, écriture regroupée) : une
    écriture en attente, envoyée en quittant la page, ne peut plus repasser devant ; puis attend qu'elle soit partie."""
    p.evaluate("([c, b]) => window.__GDG.prefs.setCampaignPrefs(c, b)", [path.split('/')[3], body])
    p.wait_for_timeout(450)
    p.wait_for_function("""([path, keys]) => { const d = window.__GDG.store.get(path) || {}; return keys.every((k) => k in d); }""", arg=[path, list(body)], timeout=4000)
    p.evaluate("() => new Promise((r) => setTimeout(r, 900))")


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


def open_as(b, user, w, h, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 800)
    return ctx, p


# premium-finitions : texte coupé par des points de suspension (ou une ligne serrée) dans la vue, hors texte pour lecteurs d'écran
TRONQUES = """() => Array.from(document.querySelectorAll('#view *')).filter((e) => {
  if ((!e.offsetParent && getComputedStyle(e).position !== 'fixed') || e.closest('.sr') || !(e.textContent || '').trim()) return false;
  const cs = getComputedStyle(e);
  if (cs.textOverflow !== 'ellipsis' && cs.webkitLineClamp === 'none') return false;
  return e.scrollWidth > e.clientWidth + 1 || (cs.webkitLineClamp !== 'none' && e.scrollHeight > e.clientHeight + 1);
}).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0] + ' « ' + e.textContent.trim().slice(0, 40) + ' »')"""


def resize(p, w, h, ms=700):
    p.set_viewport_size({'width': w, 'height': h})
    settle(p, ms)


def box(p, sel):
    return p.locator(sel).first.bounding_box()


def lefts(p, sel):
    return p.evaluate(f"Array.from(document.querySelectorAll('{sel}')).map((e) => Math.round(e.getBoundingClientRect().left))")


def side_tabs(p):
    """Téléphone en paysage : la barre des espaces est sur le bord gauche, de haut en bas."""
    t = box(p, '#tabs')
    assert t and t['x'] <= 1 and t['width'] < 120 and t['height'] > p.viewport_size['height'] - 4, t
    v = box(p, '#view')
    assert v['x'] >= t['width'] - 1, (v, t)


@test('mises en page : fiche au PC (1366) en rangée des vitaux, bande des caractéristiques et deux colonnes, deux colonnes à la tablette (1024), une au téléphone ; tout visible, rien de tronqué, sans débordement', real=True)
def t_fiche(b):
    ctx, p = open_as(b, 'julien', 390, 844)
    c = cid(p)
    go(p, f'#/c/{c}/fiche'); p.wait_for_selector('.esp-grid[data-key="grid-full"]', timeout=10000); settle(p, 600)
    phone = p.evaluate("Array.from(document.querySelectorAll('.esp-grid[data-mode=\"full\"] > section.esp-card')).map((s) => s.dataset.key).filter(Boolean)")
    assert len(phone) >= 8 and p.locator('.fd-cols').count() == 0, phone
    # PC (4.0 premium-finitions, prototype 02-fiche-atlas-jour) : vitaux en rangée, bande des six caractéristiques sur
    # toute la largeur, puis deux colonnes côte à côte (compétences et détail | actions, sorts et sac) ; mêmes sections
    resize(p, 1366, 900)
    p.wait_for_selector('.fd-cols.fd-pc[data-cols="2"]', timeout=6000); settle(p, 500)
    cols = p.evaluate("Array.from(document.querySelectorAll('.fd-cols > .fd-col')).map((c) => c.className)")
    assert [x.split()[-1] for x in cols] == ['fd-col-id', 'fd-col-combat'], cols
    assert len(set(lefts(p, '.fd-cols > .fd-col'))) == 2, lefts(p, '.fd-cols > .fd-col')
    pc = p.evaluate("Array.from(document.querySelectorAll('.fd-cols > .fd-col > section.esp-card, .fd-cols > .fd-bande > section.esp-card, .fd-cols > section.esp-card')).map((s) => s.dataset.key).filter(Boolean)")
    assert sorted(pc) == sorted(phone), (pc, phone)
    hidden = p.evaluate("Array.from(document.querySelectorAll('.fd-cols section.esp-card')).filter((s) => !s.offsetHeight || getComputedStyle(s).display === 'none').length")
    assert hidden == 0, hidden
    # caractéristiques dans la bande, sur toute la largeur de la fiche ; PV en tête, leurs tuiles à côté ; commandes gardées
    assert p.locator('.fd-bande > section[data-key="abil"]').count() == 1 and p.locator('.fd-cols > section.fd-vitaux[data-key="vitals"]').count() == 1
    g, band = box(p, '.fd-cols.fd-pc'), box(p, '.fd-bande .esp-abils')
    assert band['width'] >= g['width'] - 2, (band, g)
    pv, tiles = box(p, '.fd-vitaux > .fd-pv'), box(p, '.fd-vitaux > .fd-tuiles')
    assert tiles['x'] > pv['x'] + pv['width'] - 2 and abs(tiles['y'] - pv['y']) < 4, (pv, tiles)
    assert p.locator('.fd-vitaux .g1-kv[data-k="ac"]').count() == 1 and p.locator('.fd-vitaux .g1-acpill').count() == 1
    assert p.locator('#esp-cmd-fiche').count() == 1
    assert box(p, '.fd-bande')['y'] > pv['y'] and box(p, '.fd-col-id')['y'] > box(p, '.fd-bande')['y']
    no_overflow(p, 'fiche 1366')
    tronques = p.evaluate(TRONQUES)
    assert not tronques, tronques
    SHOTS.append(shot(p, 'mep_fiche_1366', full_page=True))
    # tablette : deux colonnes (combat puis sorts et sac, identité)
    resize(p, 1024, 768)
    p.wait_for_selector('.fd-cols[data-cols="2"]:not(.fd-pc)', timeout=6000); settle(p, 400)
    assert len(set(lefts(p, '.fd-cols > .fd-col'))) == 2
    tab = p.evaluate("Array.from(document.querySelectorAll('.fd-cols > .fd-col > section.esp-card')).map((s) => s.dataset.key).filter(Boolean)")
    assert sorted(tab) == sorted(phone), (tab, phone)
    no_overflow(p, 'fiche 1024')
    SHOTS.append(shot(p, 'mep_fiche_1024'))
    # téléphone en paysage : une colonne, barre des espaces sur le côté
    resize(p, 844, 390)
    p.wait_for_selector('.esp-grid[data-key="grid-full"]', timeout=6000)
    side_tabs(p)
    no_overflow(p, 'fiche 844x390')
    # retour au téléphone en portrait : comme avant
    resize(p, 390, 844)
    p.wait_for_selector('.esp-grid[data-key="grid-full"]', timeout=6000)
    assert p.locator('.fd-cols').count() == 0
    assert box(p, '#tabs')['width'] > 380, 'barre des espaces en bas en portrait'
    no_overflow(p, 'fiche 390')
    clean(p); assert_clean(p, 'fiche colonnes')
    ctx.close()


@test('mises en page : wiki maître-détail (PC et tablette) — liste à gauche, l’adresse suit la sélection, retour arrière, focus gardé', real=True)
def t_wiki(b):
    ctx, p = open_as(b, 'julien', 1366, 900)
    c = cid(p)
    go(p, f'#/c/{c}/wiki'); p.wait_for_selector('.wk-card', timeout=10000); settle(p, 500)
    p.locator('.wk-card').first.click()
    p.wait_for_selector('.wk-md .wk-master .wk-mitem', timeout=8000); settle(p, 600)
    first = p.locator('.wk-head h1').inner_text().strip()
    h1 = p.evaluate('location.hash')
    assert '/wiki/' in h1, h1
    cur = p.locator('.wk-mitem[aria-current="page"]')
    assert cur.count() == 1 and first in cur.inner_text(), (first, cur.count())
    mb, pb = box(p, '.wk-master'), box(p, '.wk-page')
    assert mb['x'] + mb['width'] <= pb['x'] + 1, (mb, pb)
    n = p.locator('.wk-mitem').count()
    assert n >= 2, n
    # au clavier : l'entrée suivante de la liste ; l'adresse suit, le focus reste dans la liste
    nxt = p.locator('.wk-mitem:not([aria-current])').first
    title2 = nxt.inner_text().strip().split('\n')[0]
    nxt.focus(); p.keyboard.press('Enter')
    p.wait_for_function(f"location.hash !== {repr(h1)}", timeout=6000); settle(p, 700)
    second = p.locator('.wk-head h1').inner_text().strip()
    assert second != first and (title2[:10] in second or second[:10] in title2), (title2, second)
    assert p.evaluate("!!document.activeElement?.closest('.wk-master')"), 'le focus reste dans la liste'
    assert second in p.locator('.wk-mitem[aria-current="page"]').inner_text()
    # recherche dans la liste
    p.fill('#wk-mq', second[:6]); settle(p, 600)
    assert p.locator('.wk-mitem').count() >= 1 and p.locator('.wk-mitem').count() <= n
    p.fill('#wk-mq', ''); settle(p, 500)
    no_overflow(p, 'wiki 1366')
    SHOTS.append(shot(p, 'mep_wiki_1366'))
    # retour arrière : l'entrée précédente, liste toujours là
    p.go_back(); p.wait_for_function(f"location.hash === {repr(h1)}", timeout=6000); settle(p, 700)
    assert p.locator('.wk-head h1').inner_text().strip() == first
    assert p.locator('.wk-md .wk-master').count() == 1
    # tablette : même maître-détail ; téléphone : la page seule, comme avant
    resize(p, 1024, 768)
    assert p.locator('.wk-md .wk-master').count() == 1
    no_overflow(p, 'wiki 1024')
    SHOTS.append(shot(p, 'mep_wiki_1024'))
    resize(p, 390, 844)
    p.wait_for_selector('.wk-head h1', timeout=6000)
    assert p.locator('.wk-master').count() == 0
    no_overflow(p, 'wiki 390')
    clean(p); assert_clean(p, 'wiki maître-détail')
    ctx.close()


def slot(p, kind):
    return p.evaluate(f"""(() => {{ const e = document.querySelector('#mj-screen > [data-lay-type="{kind}"]');
      return e ? {{ x: +e.dataset.x, y: +e.dataset.y, w: +e.dataset.wc, h: +e.dataset.hr }} : null; }})()""")


def overlaps(p):
    return p.evaluate("""(() => { const r = Array.from(document.querySelectorAll('#mj-screen > [data-w]:not(.wd-hidden)')).map((e) => [e.dataset.layType, e.getBoundingClientRect()]);
      const out = []; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i][1], b = r[j][1];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(r[i][0] + '/' + r[j][0]); } return out; })()""")


def saved_free(p, kind, pos):
    """Attend que le réglage parte au serveur (préférences de campagne, écriture regroupée)."""
    p.wait_for_function("""([k, pos]) => { const c = location.hash.split('/')[2]; const d = window.__GDG?.store.get(`/api/campaigns/${c}/prefs`)?.ecranMj;
      const pg = d?.pages?.find((x) => x.id === d.active) || d?.pages?.[0]; const w = pg?.widgets?.find((x) => x.type === k);
      return pg?.layout === 'free' && w && w.x === pos.x && w.y === pos.y && w.w === pos.w && w.h === pos.h; }""", arg=[kind, pos], timeout=6000)
    settle(p, 1200)


@test('mises en page : écran du MJ en grille libre — déplacer et agrandir au clavier et à la souris, gardé après rechargement, ordre de lecture plus étroit, « Scène en cours » proposée', real=True)
def t_mj_libre(b):
    ctx, p = open_as(b, 'noah', 1366, 900, lang='en')
    c = cid(p)
    P = f'/api/campaigns/{c}/prefs'
    saved = api(p, 'GET', P)['body'] or {}
    try:
        patch_prefs(p, P, {'ecranMj': None, 'gmLanded': True, 'layoutOffers': None})
        go(p, f'#/c/{c}/ecran-mj'); p.reload(); p.wait_for_selector('.view-ecran-mj #mj-screen', timeout=10000); settle(p, 900)
        assert p.locator('.lay-offer').count() == 0, 'vue jamais réglée : pas de proposition'
        p.click('[data-a="dash-edit"]'); settle(p, 500)
        p.click('.lay-bar label:has(input[value="free"])'); settle(p, 600)
        assert p.locator('#mj-screen.lay-free').count() == 1
        # l'ancienne vue convertie : chaque panneau a sa place, aucun ne chevauche un autre, même ordre de lecture
        assert p.locator('#mj-screen > [data-w]:not(.wd-hidden):not([data-x])').count() == 0
        assert overlaps(p) == [], overlaps(p)
        s0 = slot(p, 'init')
        assert s0 == {'x': 0, 'y': 0, 'w': 4, 'h': 4}, s0
        # clavier sur la poignée : flèche droite (déplacer), Maj + flèche droite et bas (agrandir) ; le focus reste
        p.focus('#mj-screen [data-lay-type="init"] .wd-grip'); p.keyboard.press('ArrowRight'); settle(p, 400)
        assert slot(p, 'init')['x'] == 1, slot(p, 'init')
        assert p.evaluate("document.activeElement?.closest('[data-lay-type]')?.dataset.layType") == 'init'
        assert 'column 2' in p.inner_text('#sr-live'), p.inner_text('#sr-live')
        p.keyboard.press('Shift+ArrowRight'); settle(p, 350)
        p.keyboard.press('Shift+ArrowDown'); settle(p, 400)
        s1 = slot(p, 'init')
        assert s1 == {'x': 1, 'y': 0, 'w': 5, 'h': 5}, s1
        assert p.evaluate("document.activeElement?.closest('[data-lay-type]')?.dataset.layType") == 'init'
        # poignée d'angle au clavier : plus étroit d'une colonne
        p.focus('#mj-screen [data-lay-type="init"] .lay-rs'); p.keyboard.press('ArrowLeft'); settle(p, 400)
        assert slot(p, 'init')['w'] == 4, slot(p, 'init')
        assert overlaps(p) == [], overlaps(p)
        # souris : « Personnages » glissé par sa poignée deux colonnes plus à droite
        before = slot(p, 'party')
        # 4.0 : l'en-tête de l'écran est plus haut, « Personnages » (poussé d'une ligne) est sous le bas de la fenêtre : on
        # l'amène à l'écran comme on le ferait à la souris (la poignée doit être sous le pointeur)
        p.locator('#mj-screen [data-lay-type="party"] .wd-grip').scroll_into_view_if_needed(); settle(p, 300)
        g = box(p, '#mj-screen [data-lay-type="party"] .wd-grip')
        assert 0 <= g['y'] and g['y'] + g['height'] <= 900, g
        col = box(p, '#mj-screen')['width'] / 12
        p.mouse.move(g['x'] + g['width'] / 2, g['y'] + g['height'] / 2); p.mouse.down()
        for i in range(1, 11):
            p.mouse.move(g['x'] + g['width'] / 2 + col * 2 * i / 10, g['y'] + g['height'] / 2); p.wait_for_timeout(20)
        p.mouse.up(); settle(p, 600)
        after = slot(p, 'party')
        assert after['x'] == min(before['x'] + 2, 12 - after['w']) and after['w'] == before['w'], (before, after)
        assert overlaps(p) == [], overlaps(p)
        SHOTS.append(shot(p, 'mep_mj_libre_1366_en'))
        no_overflow(p, 'GM free grid 1366')
        target = slot(p, 'init')
        saved_free(p, 'init', target)
        # gardé après rechargement
        p.reload(); p.wait_for_selector('.view-ecran-mj #mj-screen.lay-free', timeout=10000); settle(p, 900)
        assert slot(p, 'init') == target, (slot(p, 'init'), target)
        assert slot(p, 'party') == after
        # tablette : deux colonnes dans l'ordre de lecture des places ; téléphone : une
        resize(p, 1024, 768)
        assert p.locator('#mj-screen.lay-cols.lay-c2[data-flow="col"]').count() == 1
        no_overflow(p, 'GM free grid 1024')
        resize(p, 390, 844)
        assert p.locator('#mj-screen.lay-c1').count() == 1
        no_overflow(p, 'GM free grid 390')
        resize(p, 1366, 900)
        assert p.locator('#mj-screen.lay-free').count() == 1
        # « Scène en cours » : une vue réglée sans ce panneau le propose ; « Not now » ne le repropose plus
        patch_prefs(p, P, {'ecranMj': {'v': 2, 'active': 'pa', 'pages': [{'id': 'pa', 'name': '', 'def': True, 'layout': 'grid', 'widgets': [
            {'id': 'wa', 'type': 'init', 'size': 'm'}, {'id': 'wb', 'type': 'party', 'size': 'm'}]}]}, 'layoutOffers': None})
        p.reload(); p.wait_for_selector('.view-ecran-mj .lay-offer', timeout=10000); settle(p, 600)
        SHOTS.append(shot(p, 'mep_mj_offre_1366_en'))
        p.click('.lay-offer [data-a="lay-offer-no"]'); settle(p, 600)
        assert p.locator('.lay-offer').count() == 0
        p.wait_for_function(f"(window.__GDG.store.get('{P}')?.layoutOffers || []).includes('scene')", timeout=5000); settle(p, 900)
        p.reload(); p.wait_for_selector('.view-ecran-mj #mj-screen', timeout=10000); settle(p, 700)
        assert p.locator('.lay-offer').count() == 0
        # « Add at the top » : le panneau arrive en tête de la vue
        patch_prefs(p, P, {'layoutOffers': []})
        p.reload(); p.wait_for_selector('.view-ecran-mj .lay-offer', timeout=10000); settle(p, 600)
        p.click('.lay-offer [data-a="lay-offer-add"]'); settle(p, 800)
        order = p.evaluate("Array.from(document.querySelectorAll('#mj-screen > [data-w]')).map((e) => e.dataset.layType)")
        assert order[0] == 'scene' and order[1:] == ['init', 'party'], order
        assert p.locator('.lay-offer').count() == 0
        clean(p); assert_clean(p, 'GM free grid')
    finally:
        api(p, 'PUT', P, saved)
        ctx.close()


def end_combat(p, B):
    cur = api(p, 'GET', B + '/combat')['body'] or {}
    if cur.get('current'):
        api(p, 'POST', f"{B}/combats/{cur['current']['id']}/ops", {'action': 'end', 'args': {}})


@test('mises en page : combat et carte à la tablette (1024) et au téléphone en paysage (844 × 390) — barre des espaces et outils sur le côté', real=True)
def t_paysage(b):
    ctx, p = open_as(b, 'noah', 844, 390, lang='en')
    c = cid(p)
    B = f'/api/campaigns/{c}'
    try:
        end_combat(p, B)
        r = api(p, 'POST', B + '/combats', {'name': 'Landscape ambush', 'combatants': [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 20 - i, 'hp': 7} for i in range(1, 6)]})
        assert r['status'] == 201, r
        go(p, f'#/c/{c}/combat'); p.wait_for_selector('.view-combat .so-turn [data-a="cb-next"]', timeout=10000); settle(p, 700)
        side_tabs(p)
        # barre du tour : colonne de droite, Suivant visible sans défiler ; la liste à gauche
        t, o = box(p, '.view-combat .so-turn'), box(p, '.view-combat .so-ordercard')
        assert t['x'] > o['x'] + o['width'] - 1, (t, o)
        nb = box(p, '.so-turn [data-a="cb-next"]')
        assert nb['y'] + nb['height'] <= 390, nb
        # elle reste à portée en faisant défiler la liste
        p.evaluate('scrollTo(0, 600)'); settle(p, 300)
        t2 = box(p, '.view-combat .so-turn')
        assert 0 <= t2['y'] <= 24, t2
        name = p.inner_text('.so-turnname')
        p.click('.so-turn [data-a="cb-next"]'); settle(p, 900)
        assert p.inner_text('.so-turnname') != name
        no_overflow(p, 'combat 844x390')
        p.evaluate('scrollTo(0, 0)'); settle(p, 200)
        SHOTS.append(shot(p, 'mep_combat_844x390_en'))
        # tablette : la liste à gauche, ajouter des monstres et le journal à droite
        resize(p, 1024, 768)
        o, s = box(p, '.view-combat .so-ordercard'), box(p, '.view-combat .so-side')
        assert s['x'] > o['x'] + o['width'] - 1 and abs(s['y'] - o['y']) < 3, (o, s)
        assert box(p, '.view-combat .so-add')['x'] == s['x']
        no_overflow(p, 'combat 1024')
        SHOTS.append(shot(p, 'mep_combat_1024_en'))
        # un joueur : « Rejoindre » dans la colonne de droite, ses boutons entiers dans la carte (colonne étroite)
        cj, pj = open_as(b, 'julien', 1024, 768)
        try:
            go(pj, f'#/c/{c}/combat'); pj.wait_for_selector('.view-combat .so-side .so-joincb', timeout=10000); settle(pj, 600)
            card = box(pj, '.so-joincb')
            for el in pj.locator('.so-joincb button, .so-joincb input:not([type="hidden"])').all():
                e = el.bounding_box()
                assert card['x'] - 1 <= e['x'] and e['x'] + e['width'] <= card['x'] + card['width'] + 1, (e, card)
            no_overflow(pj, 'combat 1024 joueur')
            SHOTS.append(shot(pj, 'mep_combat_1024_joueur'))
        finally:
            cj.close()
        # téléphone en portrait : comme avant (une colonne, même ordre)
        resize(p, 390, 844)
        o, a = box(p, '.view-combat .so-ordercard'), box(p, '.view-combat .so-add')
        assert abs(o['x'] - a['x']) < 2 and a['y'] > o['y'] + o['height'] - 1, (o, a)
        no_overflow(p, 'combat 390')
        # carte : une carte en hexagones (créée au PC), puis au téléphone en paysage
        resize(p, 1366, 900)
        go(p, f'#/c/{c}/carte'); p.wait_for_selector('.view-carte', timeout=10000); settle(p, 700)
        if p.locator('.mj-map-stage').count() == 0:
            p.click('.view-h [data-a="map-new"]'); p.wait_for_selector(TOP); settle(p, 200)
            p.fill('#map-title', 'Landscape marches')
            p.click(f'{TOP} label:has(input[name="src"][value="hex"])'); settle(p, 400)
            p.wait_for_selector(f'{TOP} [data-ct-prev] svg', timeout=5000)
            p.click(f'{TOP} label:has(input[name="vis"][value="group"])')
            p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 600)
            if p.locator(f'{TOP} [data-ok]').count():
                p.locator(TOP).last.locator('[data-ok]').click()
            p.wait_for_selector('.mj-map-stage .ct-pz', timeout=10000); settle(p, 1500)
        resize(p, 844, 390, 900)
        side_tabs(p)
        st, modes = box(p, '.mj-map-stage .ct-pz'), box(p, '.ct-modes')
        assert modes['x'] + modes['width'] <= st['x'] + 1, (modes, st)
        assert st['height'] >= 330, st
        # une fois l'en-tête passé, la carte entière tient dans l'écran (pas de défilement pour la voir)
        p.evaluate("document.querySelector('.mj-map-stage').scrollIntoView({ block: 'start' })"); settle(p, 400)
        st = box(p, '.mj-map-stage .ct-pz')
        assert st['y'] >= -1 and st['y'] + st['height'] <= 391, st
        no_overflow(p, 'map 844x390')
        p.evaluate('scrollTo(0, 0)'); settle(p, 200)
        SHOTS.append(shot(p, 'mep_carte_844x390_en'))
        resize(p, 1024, 768)
        no_overflow(p, 'map 1024')
        clean(p); assert_clean(p, 'combat et carte')
    finally:
        end_combat(p, B)
        ctx.close()
