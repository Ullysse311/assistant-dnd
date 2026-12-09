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


def start_session(g, players, title):
    s = api(g, 'POST', B() + '/sessions', {'title': title})
    assert s['status'] == 201, s
    sid = s['body']['id']
    for p in players:
        r = api(p, 'POST', B() + f'/sessions/{sid}/join', {})
        assert r['status'] == 200, r
    return sid


def end_session(g, sid):
    r = api(g, 'POST', B() + f'/sessions/{sid}/end', {})
    assert r['status'] == 200, r


SECRET = 'canaricarnetbordE2E4k'


# ------------------------------------------------------------ 2. MJ7 : carnet de bord
@test('mj-carnet · carnet de bord : chronomètre et marques rapides pendant la session, reprises dans le plan de la suivante', real=True)
def t_carnet(b):
    cg, g = open_as(b, 'noah', w=1366, h=900, lang='en')
    cj, j = open_as(b, 'julien')
    cr, r = open_as(b, 'remy')
    jid = api(j, 'GET', '/api/me')['body']
    jid = (jid.get('user') or jid)['id']
    sid = start_session(g, [j, r], 'Session of the ferry')
    view(g, 'ecran-mj', 1500)
    panel = '#mj-screen [data-lay-type="log"]'
    g.wait_for_selector(panel + ' .lgb-time')
    g.locator(panel).scroll_into_view_if_needed()
    assert g.locator(panel + ' [data-lgb-running="1"]').count() == 1, 'chronomètre en marche'
    t0 = g.inner_text(panel + ' .lgb-time')
    g.wait_for_timeout(2200)
    assert g.inner_text(panel + ' .lgb-time') != t0, 'le chronomètre avance'
    # « Follow up » : sans texte, refusé avec un message ; avec texte, noté
    g.click(panel + ' [data-a="lgb-add"][data-kind="resume"]')
    assert 'Write a few words first' in toast_text(g)
    g.fill(panel + ' input[name="lgb-text"]', f'The ferryman lies {SECRET}')
    g.click(panel + ' [data-a="lgb-add"][data-kind="resume"]')
    g.wait_for_selector(panel + ' .lgb-item.lgb-resume')
    assert g.input_value(panel + ' input[name="lgb-text"]') == '', 'champ vidé'
    # promesse à julien, « a brillé » pour rémy
    g.fill(panel + ' input[name="lgb-text"]', 'A scene for his sister')
    g.select_option(panel + ' select[name="lgb-who"]', f'u:{jid}')
    g.click(panel + ' [data-a="lgb-add"][data-kind="promise"]')
    g.wait_for_selector(panel + ' .lgb-item.lgb-promise')
    rid = api(r, 'GET', '/api/me')['body']
    rid = (rid.get('user') or rid)['id']
    g.select_option(panel + ' select[name="lgb-who"]', f'u:{rid}')
    g.click(panel + ' [data-a="lgb-add"][data-kind="shine"]')
    g.wait_for_selector(panel + ' .lgb-item.lgb-shine')
    assert g.locator(panel + ' .lgb-item').count() == 3
    assert 'for Julien' in g.inner_text(panel + ' .lgb-promise')
    snap(g, 'carnet_ecran_mj_en_1366')
    # thème sombre : rien ne déborde
    g.emulate_media(color_scheme='dark'); settle(g, 400)
    no_overflow(g, 'écran du MJ sombre 1366')
    g.locator(panel).scroll_into_view_if_needed()
    snap(g, 'carnet_ecran_mj_sombre_1366')
    g.emulate_media(color_scheme='light'); settle(g, 300)
    # QA5 : aucun joueur ne lit le carnet (API, écran du MJ, recherche)
    for p in (j, r):
        assert api(p, 'GET', B() + '/logbook')['status'] == 403
        assert SECRET not in json.dumps(api(p, 'GET', B() + '/search?q=' + SECRET)['body'])
        view(p, 'ecran-mj', 900)
        assert p.locator('.lgb').count() == 0 and SECRET not in p.inner_text('body')
    end_session(g, sid)
    # la session suivante : un plan, où les marques ouvertes sont reprises
    nxt = api(g, 'POST', B() + '/entries', {'type': 'session', 'title': 'Next session', 'visibility': 'group', 'data': {'status': 'planned'}})
    assert nxt['status'] == 201, nxt
    plan = api(g, 'POST', B() + '/scenes', {'title': 'Plan for next time', 'scenes': [{'title': 'Opening'}]})
    assert plan['status'] == 201, plan
    view(g, 'scenes/' + plan['body']['id'], 1400)
    g.wait_for_selector('[data-key="lgb-carried"] .lgb-item')
    block = g.inner_text('[data-key="lgb-carried"]')
    assert 'The ferryman lies' in block and 'A scene for his sister' in block and 'Session of the ferry' in block, block
    assert g.locator('[data-key="lgb-carried"] .lgb-shine').count() == 0, '« a brillé » n’est pas reprise'
    g.click('[data-key="lgb-carried"] .lgb-promise [data-a="lgb-to-plan"]')
    g.wait_for_selector('[data-key="lgb-carried"] .lgb-promise .pill.ok')
    assert g.locator('.sc-list > li').count() == 2
    assert 'A scene for his sister' in g.inner_text('.sc-list')
    # « Fait » : la marque sort du plan
    g.click('[data-key="lgb-carried"] .lgb-resume [data-a="lgb-done"]')
    g.wait_for_function("!document.querySelector('[data-key=\"lgb-carried\"] .lgb-resume')")
    g.set_viewport_size({'width': 390, 'height': 844}); settle(g, 500)
    no_overflow(g, 'plan 390')
    snap(g, 'carnet_plan_en_390', full=True)
    for p in (g, j, r):
        assert not [e for e in p.errors if 'status of 4' not in e], p.errors
    for c in (cg, cj, cr):
        c.close()


# ------------------------------------------------------------ 3. MJ8 : projecteurs
@test('mj-carnet · projecteurs : un joueur dans l’ombre deux sessions de suite → alerte douce au MJ ; rien chez les joueurs', real=True)
def t_projecteurs(b):
    cg, g = open_as(b, 'noah', lang='en')
    cj, j = open_as(b, 'julien')
    cr, r = open_as(b, 'remy')
    jid = api(j, 'GET', '/api/me')['body']
    jid = (jid.get('user') or jid)['id']
    for n in (1, 2):
        sid = start_session(g, [j, r], f'Spotlight session {n}')
        api(j, 'POST', B() + f'/sessions/{sid}/feed', {'body': f'Julien acts {n}'})
        mk = api(g, 'POST', B() + '/logbook', {'kind': 'shine', 'userId': jid})
        assert mk['status'] == 201, mk
        end_session(g, sid)
    sp = api(g, 'GET', B() + '/spotlight?sessions=2')['body']
    assert [a['name'] for a in sp['alerts']] == ['Rémy'], sp['alerts']
    view(g, 'projecteurs', 1400)
    g.wait_for_selector('.spot-alerts')
    assert 'Rémy got little spotlight 2 sessions in a row' in g.inner_text('.spot-alerts')
    names = g.eval_on_selector_all('.spot-p .spot-n', 'els => els.map((e) => e.textContent.trim())')
    assert names == sorted(names, key=str.lower), names
    assert g.locator('.spot-p.spot-alerted').count() == 1
    assert g.locator('.spot-p').first.locator('.spot-s').count() == 4, 'quatre dernières sessions jouées (la session prévue est écartée)'
    g.click('.spot-count label:has(input[value="2"])')
    g.wait_for_function("document.querySelector('.spot-p')?.querySelectorAll('.spot-s').length === 2")
    assert 'Spotlight session 2' in g.inner_text('.spot-p') and 'Next session' not in g.inner_text('main')
    no_overflow(g, 'projecteurs 390')
    snap(g, 'projecteurs_en_390', full=True)
    g.emulate_media(color_scheme='dark'); settle(g, 400)
    no_overflow(g, 'projecteurs sombre 390')
    snap(g, 'projecteurs_sombre_en_390', full=True)
    g.emulate_media(color_scheme='light'); settle(g, 300)
    # l'alerte douce aussi dans le carnet de bord de l'écran du MJ
    view(g, 'ecran-mj', 1400)
    g.wait_for_selector('#mj-screen [data-lay-type="log"] .lgb-spot')
    # jamais chez les joueurs : ni l'API, ni l'écran, ni l'onglet
    for p in (j, r):
        assert api(p, 'GET', B() + '/spotlight')['status'] == 403
        view(p, 'projecteurs', 900)
        txt = p.inner_text('body')
        assert 'Rémy' not in txt or 'spotlight' not in txt.lower()
        assert p.locator('.spot-p').count() == 0 and p.locator('.lgb-spot').count() == 0
        assert p.locator('a[href$="/projecteurs"]').count() == 0, 'pas d’onglet pour un joueur'
    for p in (g, j, r):
        assert not [e for e in p.errors if 'status of 4' not in e], p.errors
    for c in (cg, cj, cr):
        c.close()


# ------------------------------------------------------------ 4. MJ3 : brouillon de session avec Claude (flux simulé)
AI_KEY = 'sk-ant-api03-E2E-MJ3-BROUILLON-ABCDEFGHIJ'
AI_RE = __import__('re').compile(r'.*/api/campaigns/[^/]+/ai(\?.*)?$')


def ai_intercept(ctx, calls, make):
    """Réponse de Claude simulée (comme les scénarios IA existants : aucun appel réel, rien de payant). Seul POST …/ai
    est intercepté : l'état de l'IA (GET …/ai) et « Claude lira… » (GET …/plan-draft) viennent du vrai serveur."""
    def on_ai(route):
        req = route.request
        if req.method != 'POST':
            return route.continue_()
        body = json.loads(req.post_data or '{}')
        calls.append(body)
        route.fulfill(status=200, headers={'Content-Type': 'application/json; charset=utf-8'}, body=json.dumps(make(body, len(calls))))
    ctx.route(AI_RE, on_ai)


def first_id(p, typ):
    items = api(p, 'GET', B() + f'/entries?type={typ}&limit=5')['body']['items']
    return (items[0]['id'], items[0]['title']) if items else (None, None)


def draft_reply(lang, n, place, npc):
    """Ce que renverrait le serveur après vérification (services/brouillon.js valider)."""
    fr = lang == 'fr'
    refs = {}
    if place[0]:
        refs[place[0]] = {'type': 'place', 'title': place[1]}
    if npc[0]:
        refs[npc[0]] = {'type': 'npc', 'title': npc[1]}
    scenes = [
        {'title': ('Retour au port' if fr else 'Back to the harbour') + ('' if n == 1 else f' ({n})'), 'hook': 'La brume cache un navire.' if fr else 'The fog hides a ship.',
         'notes': 'Lâcher la lettre ici.\nSi les joueurs hésitent : une cloche sonne.' if fr else 'Drop the letter here.\nIf the players stall: a bell rings.', 'minutes': 40,
         'place': place[0], 'npcs': [npc[0]] if npc[0] else [], 'clues': []},
        {'title': 'Le phare' if fr else 'The lighthouse', 'hook': 'La lanterne est froide.' if fr else 'The lantern is cold.', 'notes': '', 'minutes': 50, 'place': None, 'npcs': [], 'clues': []},
        {'title': 'Une promesse tenue' if fr else 'A promise kept', 'hook': 'La sœur de Brom réapparaît.' if fr else 'Brom’s sister shows up.', 'notes': '', 'minutes': 30, 'place': None, 'npcs': [], 'clues': []},
    ]
    title = ('Plan des brumes' if fr else 'Plan of the mists') + ('' if n == 1 else f' {n}')
    return {'mode': 'plan', 'text': json.dumps({'title': title}), 'json': {'title': title, 'scenes': scenes, 'clues': [], 'refs': refs}, 'proposals': []}


def plans_count(p):
    return len(api(p, 'GET', B() + '/scenes?all=1')['body']['items'])


def set_key(p):
    assert api(p, 'PUT', '/api/me/secrets/anthropic', {'value': AI_KEY})['status'] == 200
    p.evaluate("(c) => window.__GDG && window.__GDG.store && window.__GDG.store.invalidate('/api/campaigns/' + c + '/ai', { exact: true })", CID['id'])


def open_draft(p):
    p.wait_for_selector('[data-a="brd-open"]:not([disabled])', timeout=10000)
    p.click('[data-a="brd-open"]')
    p.wait_for_selector('dialog.sheet[open] .brd-reads', timeout=10000)
    settle(p, 300)


@test('mj-carnet · brouillon avec Claude (flux simulé, FR et EN) : grisé sans clé, rien de créé avant « Garder »', real=True)
def t_brouillon(b):
    # --- en français (Noah passe son compte en français le temps du scénario)
    cg, g = open_as(b, 'noah', w=390, h=844, lang='fr')
    me = api(g, 'PATCH', '/api/me', {'lang': 'fr'})
    assert me['status'] == 200, me
    g.reload(); g.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(g, 600)
    assert api(g, 'GET', B() + '/ai')['body']['available'] is False, 'pas de clé IA dans la démo'
    view(g, 'scenes', 1200)
    g.wait_for_selector('[data-a="brd-open"][disabled]')
    assert 'aucune clé IA' in g.inner_text('.brd-why')
    assert g.get_attribute('[data-a="brd-open"]', 'aria-describedby') == 'brd-why'
    snap(g, 'brouillon_grise_fr_390')
    place, npc = first_id(g, 'place'), first_id(g, 'npc')
    calls = []
    ai_intercept(cg, calls, lambda body, n: draft_reply(body.get('lang'), n, place, npc))
    set_key(g)
    open_draft(g)
    reads = g.inner_text('dialog.sheet[open] .brd-reads')
    assert 'quête' in reads and 'indice' in reads and 'carnet de bord' in reads, reads
    n0 = plans_count(g)
    g.fill('dialog.sheet[open] textarea[name="brd-brief"]', 'Une session courte, centrée sur le port')
    g.click('dialog.sheet[open] [data-a="brd-go"]')
    g.wait_for_selector('dialog.sheet[open] .brd-scene')
    assert calls[-1] == {'mode': 'plan', 'input': 'Une session courte, centrée sur le port', 'lang': 'fr'}, calls[-1]
    assert g.locator('dialog.sheet[open] .brd-scene').count() == 3
    assert '3 scènes proposées' in g.inner_text('dialog.sheet[open]')
    assert 'Rien n’est créé' in g.inner_text('dialog.sheet[open]')
    if place[0]:
        assert place[1] in g.inner_text('dialog.sheet[open] .brd-scene >> nth=0')
    assert plans_count(g) == n0, 'rien de créé avant « Garder »'
    no_overflow(g, 'brouillon 390')
    snap(g, 'brouillon_apercu_fr_390', full=True)
    # « Autre proposition » : nouvelle demande, toujours rien de créé
    g.click('dialog.sheet[open] [data-a="brd-again"]')
    g.wait_for_function("document.querySelector('dialog.sheet[open] input[name=\"brd-title\"]')?.value === 'Plan des brumes 2'")
    assert len(calls) == 2 and plans_count(g) == n0
    # « Annuler » : la feuille se ferme, rien de gardé
    g.click('dialog.sheet[open] [data-a="brd-cancel"]')
    g.wait_for_function("!document.querySelector('dialog.sheet[open]')")
    assert plans_count(g) == n0
    # « Garder » : le plan est créé (moi seul) et s'ouvre
    open_draft(g)
    g.click('dialog.sheet[open] [data-a="brd-go"]')
    g.wait_for_selector('dialog.sheet[open] [data-a="brd-keep"]')
    g.fill('dialog.sheet[open] input[name="brd-title"]', 'Plan gardé du port')
    g.click('dialog.sheet[open] [data-a="brd-keep"]')
    g.wait_for_function("/\\/scenes\\/[A-Za-z0-9]{12}/.test(location.hash)", timeout=10000)
    g.wait_for_selector('.sc-list > li')
    assert plans_count(g) == n0 + 1
    assert 'Plan gardé du port' in g.inner_text('h1')
    assert g.locator('.sc-list > li').count() == 3
    assert 'Retour au port' in g.inner_text('.sc-list')
    # --- en anglais, sur PC, thème sombre
    assert api(g, 'PATCH', '/api/me', {'lang': 'en'})['status'] == 200
    cg.close()
    ce, e = open_as(b, 'noah', w=1366, h=900, lang='en', scheme='dark')
    calls_en = []
    ai_intercept(ce, calls_en, lambda body, n: draft_reply(body.get('lang'), n, place, npc))
    view(e, 'scenes', 1200)
    open_draft(e)
    assert 'Claude will read, with your GM rights' in e.inner_text('dialog.sheet[open]')
    e.click('dialog.sheet[open] [data-a="brd-go"]')
    e.wait_for_selector('dialog.sheet[open] .brd-scene')
    assert calls_en[-1] == {'mode': 'plan', 'input': '', 'lang': 'en'}, calls_en[-1]
    txt = e.inner_text('dialog.sheet[open]')
    assert '3 scenes suggested' in txt and 'Nothing is created until you choose “Keep”.' in txt and 'Another suggestion' in txt
    no_overflow(e, 'brouillon sombre 1366')
    snap(e, 'brouillon_apercu_sombre_en_1366')
    e.click('dialog.sheet[open] [data-a="brd-cancel"]')
    # QA4 côté écran : ni bouton ni matière pour un joueur
    cr, r = open_as(b, 'remy')
    assert api(r, 'GET', B() + '/plan-draft')['status'] == 403
    assert api(r, 'POST', B() + '/ai', {'mode': 'plan', 'input': ''})['status'] in (403, 412)
    view(r, 'scenes', 900)
    assert r.locator('[data-a="brd-open"]').count() == 0
    for p in (e, r):
        assert not [x for x in p.errors if 'status of 4' not in x], p.errors
    for c in (ce, cr):
        c.close()
