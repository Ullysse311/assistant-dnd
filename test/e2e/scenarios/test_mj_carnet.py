# -*- coding: utf-8 -*-
"""Outils du MJ autour de la session (3.2, lot 10, chantier mj-carnet ; vrai serveur : run.py "mj-carnet ·" --real --isolated).
1. Bibliothèque du MJ (MJ6) : le MJ (anglais, téléphone) envoie un PNJ depuis sa fiche et un monstre maison depuis
   « Envoyer depuis cette campagne », puis les reprend d'un geste dans une autre de ses campagnes (autre version des
   règles : l'écran le dit avant de copier) ; QA5 : le canari de sa bibliothèque n'est jamais lisible d'un autre compte
   ni d'un joueur (API et écran).
2. Carnet de bord (MJ7) : pendant la session, chronomètre et marques rapides depuis l'écran du MJ (« À reprendre »,
   « Idée », promesse à un joueur) ; la session finie, les marques ouvertes sont reprises dans le plan de la suivante.
3. Projecteurs (MJ8) : un joueur resté dans l'ombre deux sessions de suite déclenche l'alerte douce chez le MJ ;
   rien chez les joueurs (ni écran, ni API).
4. Brouillon de session avec Claude (MJ3) sur le flux simulé, en français et en anglais : rien n'est créé avant
   « Garder » ; sans clé, le bouton est grisé avec sa raison."""
import os, json, shutil, tempfile
from lib import test, new_page, settle, go, shot, no_overflow, PASSWORD

CID = {}
OUT = os.path.join(tempfile.gettempdir(), 'ws-mj-carnet-shots')
os.makedirs(OUT, exist_ok=True)


def snap(p, name, full=False):
    path = shot(p, 'mjc_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, 'mjc_' + name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', scheme='light', campaign='Mages de Toulouse'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, scheme=scheme)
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
        p.click(f'a.ccard >> text={campaign}')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    if 'id' not in CID:
        CID['id'] = p.evaluate("location.hash.split('/')[2]")
    settle(p, 400)
    return ctx, p


def B(cid=None):
    return f"/api/campaigns/{cid or CID['id']}"


def view(p, name, ms=900, cid=None):
    go(p, f"#/c/{cid or CID['id']}/{name}")
    settle(p, ms)


def toast_text(p):
    p.wait_for_selector('.toast', timeout=8000)
    return p.inner_text('#toasts')


def second_campaign(admin, gm, name, ruleset='srd51'):
    """Deuxième campagne (créée par l'administrateur) où le MJ est invité comme MJ ; renvoie son identifiant."""
    c = api(admin, 'POST', '/api/campaigns', {'name': name, 'settings': {'ruleset': ruleset}})
    assert c['status'] == 201, c
    cid = c['body']['id']
    inv = api(admin, 'POST', B(cid) + '/invites', {'role': 'gm'})
    assert inv['status'] in (200, 201), inv
    acc = api(gm, 'POST', f"/api/invites/{inv['body']['token']}/accept", {})
    assert acc['status'] == 201, acc
    return cid


CANARY = 'canaribibliothequee2e7q'


# ------------------------------------------------------------ 1. MJ6 : bibliothèque du MJ
@test('mj-carnet · bibliothèque : envoyer un PNJ et un monstre, les reprendre dans une autre campagne ; canari jamais lu d’un autre compte (QA5)', real=True)
def t_bibliotheque(b):
    cg, g = open_as(b, 'noah', lang='en')
    cj, j = open_as(b, 'julien')
    cr, r = open_as(b, 'remy')
    # un monstre maison et un PNJ (réservé au MJ) avec le canari
    mon = api(g, 'POST', B() + '/homebrew', {'kind': 'monstre', 'published': True, 'data': {'n': 'Ash Wyrmling', 'fr': 'Dragonnet de cendre', 'cr': 2, 'ty': 'Dragon', 'sz': 'Small', 'ac': 15, 'hp': 30, 'd': 'Breathes hot ash.'}})
    assert mon['status'] == 201, mon
    npc = api(g, 'POST', B() + '/entries', {'type': 'npc', 'title': 'Veuve Grisaille', 'body': f'Tient la tour du phare. {CANARY}', 'visibility': 'gm', 'data': {'role': 'Gardienne du phare'}})
    assert npc['status'] == 201, npc
    npc_id = npc['body']['id']
    # depuis la fiche du PNJ : « Send to my library »
    view(g, f'wiki/{npc_id}', 1200)
    g.wait_for_selector('[data-a="lib-send"][data-kind="npc"]')
    g.click('[data-a="lib-send"][data-kind="npc"]')
    assert 'is in your library' in toast_text(g)
    # l'écran « My library » (espace MJ) : le PNJ, puis « Send from this campaign » pour le monstre
    view(g, 'bibliotheque', 1200)
    g.wait_for_selector('.lib-item[data-kind="npc"]')
    assert 'Veuve Grisaille' in g.inner_text('.lib-list')
    g.click('[data-a="lib-send-open"]')
    g.wait_for_selector('dialog.sheet[open] [data-a="lib-send"][data-kind="monstre"]')
    assert g.locator('dialog.sheet[open] [data-a="lib-send"][data-kind="npc"] >> text=Update').count() == 1, 'le PNJ est déjà dans la bibliothèque'
    g.click('dialog.sheet[open] [data-a="lib-send"][data-kind="monstre"]')
    g.wait_for_selector('dialog.sheet[open] [data-a="lib-send"][data-kind="monstre"] >> text=Update')
    snap(g, 'bibliotheque_envoyer_en_390')
    g.keyboard.press('Escape')
    settle(g, 500)
    g.wait_for_selector('.lib-item[data-kind="monstre"]')
    assert g.locator('.lib-item').count() == 2
    no_overflow(g, 'bibliothèque 390')
    snap(g, 'bibliotheque_en_390', full=True)
    lib = api(g, 'GET', '/api/me/library')['body']
    ids = {x['kind']: x['id'] for x in lib['items']}
    # QA5 : le canari n'est lisible que du propriétaire
    for who, p in (('julien (admin, joueur)', j), ('rémy (joueur)', r)):
        mine = api(p, 'GET', '/api/me/library')
        assert mine['status'] == 200 and mine['body']['items'] == [], (who, mine)
        for i in ids.values():
            one = api(p, 'GET', f'/api/me/library/{i}')
            assert one['status'] == 404 and CANARY not in json.dumps(one['body']), (who, one)
        take = api(p, 'POST', B() + f"/library/{ids['npc']}/take", {})
        assert take['status'] in (403, 404) and CANARY not in json.dumps(take['body']), (who, take)
        src = api(p, 'GET', B() + '/library')
        assert src['status'] == 403, (who, src)
    view(r, 'bibliotheque', 900)
    assert r.locator('.lib-item').count() == 0 and CANARY not in r.inner_text('#view')
    # une autre campagne de noah (règles 2014) : reprendre ici
    cid2 = second_campaign(j, g, 'Atelier des essais')
    view(g, 'bibliotheque', 1400, cid=cid2)
    g.wait_for_selector('.lib-item[data-kind="npc"]')
    g.click(f'.lib-item[data-kind="npc"] [data-a="lib-take"]')
    g.wait_for_selector('dialog.sheet[open] [data-ok]')
    assert 'SRD 5.1' in g.inner_text('dialog.sheet[open]'), 'la différence de règles est dite avant de copier'
    g.click('dialog.sheet[open] [data-ok]')
    assert 'visible to you only' in toast_text(g)
    copies = api(g, 'GET', B(cid2) + '/entries?type=npc')['body']['items']
    assert [c['title'] for c in copies] == ['Veuve Grisaille'] and copies[0]['visibility'] == 'private', copies
    g.click(f'.lib-item[data-kind="monstre"] [data-a="lib-take"]')
    g.wait_for_selector('dialog.sheet[open] [data-ok]')
    g.click('dialog.sheet[open] [data-ok]')
    settle(g, 600)
    hb = api(g, 'GET', B(cid2) + '/homebrew')['body']['items']
    assert any(h['data']['n'] == 'Ash Wyrmling' and not h['published'] for h in hb), hb
    # les autres membres de la campagne 2 ne voient pas la copie privée
    assert CANARY not in json.dumps(api(j, 'GET', B(cid2) + '/search?q=' + CANARY)['body'])
    for p in (g, j, r):
        assert not [e for e in p.errors if 'status of 4' not in e], p.errors
    for c in (cg, cj, cr):
        c.close()
