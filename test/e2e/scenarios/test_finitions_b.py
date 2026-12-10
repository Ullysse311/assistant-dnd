# -*- coding: utf-8 -*-
"""Finitions 4.0 (chantier finitions-b) contre le VRAI serveur (run.py --real).
1. SRD français, le reste : Rémy (joueur, français, PC) lit en français un paquetage, une classe et ses aptitudes, une
   espèce et ses traits ; le visuel du gobelin (ajouté par Noah, MJ, anglais) s'affiche dans l'ordre
   d'initiative du combat (Rémy et Noah), sur l'écran de table (route d'image propre au jeton) et dans la palette.
2. Création au téléphone : le titre de la feuille est traduit (jamais « g2.cr.title ») ; texte officiel français de
   l'historique choisi ; Julien choisit l'espèce maison
   de la campagne (taille et vitesse appliquées, traits en texte sur la fiche), puis prend un don maison (nom et texte
   sur la fiche, pastille « maison »). Tout est remis en état à la fin. Aucun débordement ; console propre."""
import re
import struct
import zlib
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD

S = 'dialog.sheet[open]'


def png(w=64, h=64, rgb=(40, 140, 60)):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


def open_as(b, user, w=1366, h=900, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def upload(p, cid):
    """Envoie une petite image PNG aux fichiers de la campagne (réservée au MJ) ; rend son identifiant."""
    r = p.evaluate('''async ([u, bytes]) => { const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'gobelin.png');
      fd.append('visibility', 'gm'); const r = await fetch(u, { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [f'/api/campaigns/{cid}/assets', list(png())])
    assert r['status'] == 201, r
    return r['body']['id']


def detail(p, cid, kind, rid):
    go(p, f'#/c/{cid}/regles/{kind}/{rid}')
    p.wait_for_selector(f'[data-key="det-{kind}-{rid}"]', timeout=10000); settle(p, 600)
    return p.inner_text('#view')


def end_combat(p, cid):
    cur = api(p, 'GET', f'/api/campaigns/{cid}/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"/api/campaigns/{cid}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})


@test('finitions-b : SRD français (paquetage, classe, espèce) ; visuel du gobelin au combat, à l’écran de table et dans la palette', real=True)
def t_srd_visuels(b):
    cr, pr, cid = open_as(b, 'remy')
    cn, pn, _ = open_as(b, 'noah', lang='en')
    B = f'/api/campaigns/{cid}'
    before = api(pn, 'GET', B)['body']['settings'].get('srdStats')
    vid = tok = None
    try:
        txt = detail(pr, cid, 'equipement', 'burglars-pack')
        assert 'Paquetage de cambrioleur' in txt and 'Le paquetage de cambrioleur contient' in txt, txt[:900]
        txt = detail(pr, cid, 'classe', 'barbarian')
        assert 'Barbare' in txt and 'Défense sans armure' in txt and 'Témérité' in txt, txt[:1500]
        no_overflow(pr, 'classe FR 1366')
        shot(pr, 'finitions_b_classe_fr_1366')
        txt = detail(pr, cid, 'espece', 'dwarf')
        assert 'Nain' in txt and 'Résistance naine' in txt and 'Vous bénéficiez de la Résistance aux dégâts de poison' in txt, txt[:1500]
        # visuel du gobelin (MJ), statistiques montrées aux joueurs, combat
        assert api(pn, 'PATCH', B, {'settings': {'srdStats': 'always'}})['status'] == 200
        r = api(pn, 'POST', f'{B}/visuels', {'kind': 'monstre', 'ref': 'goblin-warrior', 'assetId': upload(pn, cid), 'alt': 'A goblin', 'credit': 'Table', 'license': 'own'})
        assert r['status'] == 201, r
        vid = r['body']['id']
        end_combat(pn, cid)
        r = api(pn, 'POST', f'{B}/combats', {'name': 'Ambush', 'combatants': [
            {'kind': 'npc', 'name': 'Gobelin', 'init': 15, 'hp': 10, 'ac': 15, 'srd': 'goblin-warrior'},
            {'kind': 'npc', 'name': 'Ogre', 'init': 8, 'hp': 68, 'ac': 11, 'srd': 'ogre'}]})
        assert r['status'] == 201, r
        for p, who in ((pr, 'remy'), (pn, 'noah')):
            go(p, f'#/c/{cid}/combat')
            p.wait_for_selector('.view-combat', timeout=10000)
            p.wait_for_selector(f'.view-combat .so-kindic .so-vis img[src*="/visuels/{vid}/image"]', timeout=10000)
            settle(p, 500)
            no_overflow(p, f'combat {who}')
        assert pn.locator('.view-combat .so-kindic .so-vis').count() >= 2, 'le MJ voit aussi l’icône de l’ogre'
        shot(pr, 'finitions_b_combat_remy_1366')
        # écran de table : l'image passe par la route du jeton, sans session
        tok = api(pn, 'POST', f'{B}/display-tokens', {'label': 'TV'})['body']
        ct, tv = new_page(b, w=1280, h=720, real=True, hash='#/tv/' + tok['token'])
        tv.wait_for_selector('.tv', timeout=10000)
        tv.wait_for_selector(f'.tv-vis img[src*="/api/display/{tok["token"]}/visuels/{vid}/image"]', timeout=10000)
        settle(tv, 500)
        ok = tv.evaluate("() => Array.from(document.querySelectorAll('.tv-vis img')).every((i) => i.complete && i.naturalWidth > 0)")
        assert ok, 'image de l’écran chargée'
        shot(tv, 'finitions_b_tv_combat')
        clean(tv); assert_clean(tv, 'écran de table')
        ct.close()
        # palette de recherche : vignette du résultat des Règles
        pr.keyboard.press('Control+k')
        pr.wait_for_selector(f'{S} #pal-q', timeout=5000); settle(pr, 200)
        pr.type('#pal-q', 'Combattant gobelin', delay=15)
        pr.wait_for_selector(f'{S} .pal-vis', timeout=8000); settle(pr, 300)
        shot(pr, 'finitions_b_palette_1366')
        pr.keyboard.press('Escape'); settle(pr, 300)
        clean(pr); assert_clean(pr, 'rémy')
        clean(pn); assert_clean(pn, 'noah')
    finally:
        end_combat(pn, cid)
        if vid:
            api(pn, 'DELETE', f'{B}/visuels/{vid}')
        if tok:
            api(pn, 'DELETE', f"{B}/display-tokens/{tok['ref']}")
        api(pn, 'PATCH', B, {'settings': {'srdStats': before or 'gm'}})
        cr.close(); cn.close()


def click(p, sel, ms=180):
    p.click(f'{S} {sel}')
    settle(p, ms)


def pick_n(p, name, n):
    for _ in range(n):
        loc = p.locator(f'{S} label.g2-pick:has(input[name="{name}"]:not(:checked):not(:disabled))')
        if not loc.count():
            break
        loc.first.click()
        settle(p, 150)


def first_radio(p, name):
    if p.locator(f'{S} input[name="{name}"]:checked').count():
        return
    loc = p.locator(f'{S} label:has(input[name="{name}"])')
    if loc.count():
        loc.first.click()
        settle(p, 150)


def next_step(p):
    click(p, '[data-sa="next"]', 300)
    err = p.locator(f'{S} [data-key="step-err"]')
    assert not err.count(), err.inner_text()


LAMP = {'n': 'Lamplighter', 'fr': 'Allumeur', 'sz': 'Small', 'spd': 25, 'd': 'Small folk who tend the lanterns of the old roads.',
        'tr': [{'n': 'Lamp Sense', 'fr': 'Sens de la lampe', 'd': 'You always know where the nearest lit flame is within 60 feet.'}]}
FRIEND = {'n': 'Lantern Friend', 'fr': 'Ami des lanternes', 'ty': 'General', 'd': 'Once per Long Rest, a lantern you hold sheds light twice as far.'}


@test('finitions-b : création au téléphone — titre traduit, historique en français, espèce maison (taille, vitesse, traits) ; don maison sur la fiche', real=True)
def t_maison(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    B = f'/api/campaigns/{cid}'
    made = []
    chars0 = {c['id'] for c in api(pj, 'GET', f'{B}/characters?owner=me')['body']['items']}
    try:
        for kind, data in (('espece', LAMP), ('don', FRIEND)):
            r = api(pn, 'POST', f'{B}/homebrew', {'kind': kind, 'data': data})
            assert r['status'] == 201, r
            made.append(r['body']['id'])
        go(pj, f'#/c/{cid}/fiche')
        pj.wait_for_selector('.view-fiche', timeout=8000); settle(pj, 500)
        if pj.locator('[data-a="f-menu"]').count():
            pj.click('[data-a="f-menu"]')
            pj.wait_for_selector('dialog.sheet[open].fd-fiche-menu', timeout=5000)
            pj.click('dialog.sheet[open].fd-fiche-menu [data-a="esp-new-char"]')
        else:
            pj.click('[data-a="esp-new-char"] >> nth=0')
        pj.wait_for_selector(S); settle(pj, 300)
        pj.fill(f'{S} #f-name', 'Brin')
        click(pj, '[data-sa="next"]', 600)
        pj.wait_for_selector('dialog.sheet[open].g2-create', timeout=8000); settle(pj, 500)
        title = pj.inner_text('dialog.sheet[open].g2-create .sheet-h h2')
        assert 'Création guidée' in title and 'g2.' not in title, title
        # espèce maison : pastille, taille et vitesse, texte des traits
        click(pj, 'label:has(input[name="species"][value="hb-lamplighter"])', 400)
        more = pj.inner_text(f'{S} [data-key="sp-hb"]')
        assert 'Sens de la lampe' in more and 'taille et sa vitesse' in more, more
        no_overflow(pj, 'espèce maison 390')
        shot(pj, 'finitions_b_creation_espece_maison_390')
        next_step(pj)
        click(pj, 'label:has(input[name="bg"][value="soldier"])', 300)
        bgt = pj.locator(f'{S} [data-key="bg-vf"]').text_content()
        assert 'Soldat' in bgt and 'Sauvagerie martiale' in bgt, bgt
        first_radio(pj, 'gs')
        next_step(pj)
        click(pj, 'label:has(input[name="cls"][value="fighter"])', 300)
        n = int(re.search(r'(\d+)', pj.inner_text(f'{S} [data-key="cl-sk"] legend')).group(1))
        pick_n(pj, 'skills', n)
        if pj.locator(f'{S} input[name="fs"]').count():
            click(pj, 'label:has(input[name="fs"][value="defense"])')
        if pj.locator(f'{S} [data-key="cl-wm"]').count():
            pick_n(pj, 'masteries', int(re.search(r'(\d+)', pj.inner_text(f'{S} [data-key="cl-wm"] legend')).group(1)))
        next_step(pj)
        vals = pj.locator(f'{S} select[data-sc="b2"]').first.evaluate("(s) => Array.from(s.options).filter((o) => o.value).map((o) => o.value)")
        pj.locator(f'{S} select[data-sc="b2"]').select_option(vals[0]); settle(pj, 150)
        pj.locator(f'{S} select[data-sc="b1"]').select_option(vals[1]); settle(pj, 150)
        next_step(pj)
        next_step(pj)
        pick_n(pj, 'languages', 2)
        click(pj, '[data-sa="create"]', 300)
        pj.wait_for_function("document.querySelector('.esp-fiche-h h1')?.textContent === 'Brin'", timeout=10000)
        settle(pj, 800)
        c = next(x for x in api(pj, 'GET', f'{B}/characters?owner=me')['body']['items'] if x['name'] == 'Brin')
        assert c['sheet']['species'] == 'hb-lamplighter' and c['sheet']['size'] == 'Small' and c['sheet']['speed'] == 25, (c['sheet'].get('species'), c['sheet'].get('size'), c['sheet'].get('speed'))
        assert 'Allumeur' in pj.inner_text('.esp-fiche-h'), pj.inner_text('.esp-fiche-h')
        # don maison pris (« prendre un don ») : nom relu par le serveur, texte sur la fiche
        r = api(pj, 'POST', f"{B}/characters/{c['id']}/actions", {'action': 'featTake', 'args': {'feat': 'hb-lantern-friend'}})
        assert r['status'] == 200, r
        pj.reload(); pj.wait_for_selector('body.ready'); settle(pj, 400)
        go(pj, f"#/c/{cid}/fiche/{c['id']}")
        pj.wait_for_selector('[data-key="sp-hb"]', timeout=10000)
        pj.wait_for_selector('[data-key="ft-hbd-hb-lantern-friend"]', timeout=10000); settle(pj, 500)
        pj.click('[data-key="ft-hbd-hb-lantern-friend"] summary'); settle(pj, 300)
        feat = pj.inner_text('[data-key="ft-hbd-hb-lantern-friend"]')
        assert 'Ami des lanternes' in feat and 'a lantern you hold' in feat, feat
        assert 'Ami des lanternes' in pj.inner_text('[data-key="details"]')
        no_overflow(pj, 'fiche maison 390')
        shot(pj, 'finitions_b_fiche_maison_390', full_page=True)
        clean(pj); assert_clean(pj, 'julien')
        clean(pn); assert_clean(pn, 'noah')
    finally:
        for x in api(pj, 'GET', f'{B}/characters?owner=me')['body']['items']:
            if x['id'] not in chars0:
                api(pj, 'DELETE', f"{B}/characters/{x['id']}")
        for hid in made:
            api(pn, 'DELETE', f'{B}/homebrew/{hid}')
        cn.close(); cj.close()
