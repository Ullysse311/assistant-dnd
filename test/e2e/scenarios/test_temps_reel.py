# -*- coding: utf-8 -*-
"""QA8 « Temps réel et concurrence » (vrai serveur : run.py --real) : une soirée à cinq navigateurs, contextes séparés
d'un même Chrome — le MJ (anglais, PC), trois joueurs (téléphones, français et anglais) et l'écran de table. Ce que l'un
fait apparaît chez ceux qui ont le droit, et pas chez les autres : fil de la soirée (ligne au groupe, ligne privée, ligne
au MJ), présence (point « en ligne », écran du MJ jamais montré), « … écrit » (aparté au MJ seulement pour les MJ), combat
avec un monstre caché (jamais chez les joueurs ni à l'écran de table), coupure du réseau puis reprise exacte (rien de
perdu, rien en double, rien de ce qui n'était pas pour lui). La version longue (niveau nuit) ajoute des tours de combat,
des jets publics et « au MJ », un sondage, un jeton glissé en direct et le curseur du MJ, et une coupure par joueur.
Mesure : relectures (GET /api) de chaque joueur pendant la soirée, écrites dans le journal."""
import json, time
from lib import test, new_page, settle, go, CFG, PASSWORD

CID = {}
COOKIES = {}
HIDDEN = 'Ombre tapie qa8'


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def B(p=''):
    return f"/api/campaigns/{CID['id']}{p}"


def login(p, user):
    for attempt in range(4):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user)
        p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            settle(p)
            return
        except Exception:  # noqa: BLE001
            if attempt == 3:
                raise
            p.wait_for_timeout(20000)


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
    if user in COOKIES and CID.get('id'):
        ctx.add_cookies(COOKIES[user])
        p.goto(f"{CFG['real']}/?e2e=1&again=1#/c/{CID['id']}/dashboard")
        p.wait_for_selector('body.ready', timeout=15000)
    else:
        login(p, user)
        if p.evaluate("location.hash.startsWith('#/campaigns')"):
            p.click('a.ccard >> text=Mages de Toulouse')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        CID['id'] = p.evaluate("location.hash.split('/')[2]")
        COOKIES[user] = ctx.cookies()
    settle(p, 300)
    # relectures (GET /api) comptées pour la mesure ; les gestes du scénario (en-tête X-Mesure) ne comptent pas
    p.gets = []
    p.on('request', lambda r: p.gets.append(r.url) if r.method == 'GET' and '/api/' in r.url and '/events' not in r.url and not r.headers.get('x-mesure') else None)
    return ctx, p


def view(p, name):
    go(p, f"#/c/{CID['id']}/{name}")
    p.wait_for_selector(f'.view-{name.split("/")[0]}', timeout=10000)
    settle(p, 400)


def reset_table(p):
    for s in api(p, 'GET', B('/sessions/live'))['body']['items']:
        api(p, 'POST', B(f'/sessions/{s["id"]}/end'), {})
    cur = api(p, 'GET', B('/combat'))['body']['current']
    if cur:
        api(p, 'POST', B(f'/combats/{cur["id"]}/ops'), {'action': 'end', 'args': {}})
    p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", CID['id'])


def presence(p):
    return p.evaluate("(c) => window.__GDG.store.get('rt:presence:' + c) || []", CID['id'])


def feed_count(p, text):
    return p.locator(f'.so-feed .so-fi:has-text("{text}")').count()


def wait_feed(p, text, timeout=8000):
    p.wait_for_selector(f'.so-feed .so-fi:has-text("{text}")', timeout=timeout)


def post_line(p, text, vis='group'):
    p.click(f'form[data-form="so-feed"] .so-vis label:has(input[value="{vis}"])')
    p.fill('#so-feed-in', text)
    p.press('#so-feed-in', 'Enter')
    settle(p, 300)
    if p.locator('dialog.sheet[open] [data-ok]').count():
        p.click('dialog.sheet[open] [data-ok]')
        settle(p, 300)
    p.wait_for_selector(f'.so-feed .so-fi:has-text("{text}"):not(.so-pending)', timeout=8000)


def store_dump(p):
    """Tout le cache du client (clés et valeurs) en texte : rien de ce qui n'est pas pour lui ne doit s'y trouver."""
    return p.evaluate("""() => { const s = window.__GDG.store; const out = [];
      for (const k of (s.keys ? s.keys() : [])) { try { out.push(k + ' ' + JSON.stringify(s.get(k))); } catch (e) { /* */ } }
      return out.join('\\n'); }""")


def cut_and_resume(ctxs, p, during, check, label):
    """Coupe le réseau d'une page (flux temps réel compris), fait `during()` ailleurs, rétablit, puis `check()`."""
    before = p.evaluate('() => window.__GDG.api.events.state()')
    ctxs[p.who].set_offline(True)
    assert p.evaluate('() => window.__GDG.api.events.drop()'), f'{label} : flux pas ouvert'
    during()
    p.wait_for_timeout(400)
    ctxs[p.who].set_offline(False)
    p.evaluate("() => window.dispatchEvent(new Event('online'))")
    p.wait_for_function("(n) => window.__GDG.api.events.state().hellos > n", arg=before['hellos'], timeout=15000)
    after = p.evaluate('() => window.__GDG.api.events.state()')
    assert after['resumes']['exact'] > before['resumes']['exact'], f'{label} : reprise non exacte {after}'
    check()
    return after


def soiree(b, long=False):
    t0 = time.time()
    ctxs = {}
    cN, pN = open_as(b, 'noah', 1366, 900, 'en')
    reset_table(pN)
    me = {u: None for u in ('noah', 'julien', 'remy', 'sarah')}
    sess = api(pN, 'POST', B('/sessions'), {'title': 'Soirée QA8'})['body']
    sid = sess.get('id') or sess.get('entry', {}).get('id')
    tok = api(pN, 'POST', B('/display-tokens'), {'label': 'Écran QA8'})['body']
    cJ, pJ = open_as(b, 'julien')
    cR, pR = open_as(b, 'remy')
    cS, pS = open_as(b, 'sarah', lang='en')
    for who, p in (('noah', pN), ('julien', pJ), ('remy', pR), ('sarah', pS)):
        p.who = who
        me[who] = api(p, 'GET', '/api/me')['body']['user']['id']
    ctxs.update({'noah': cN, 'julien': cJ, 'remy': cR, 'sarah': cS})
    for p in (pJ, pR, pS):
        assert api(p, 'POST', B(f'/sessions/{sid}/join'), {})['status'] == 200
    cT, tv = new_page(b, w=1280, h=720, real=True, hash=f"#/tv/{tok['token']}")
    tv.who = 'tv'
    tv.wait_for_selector('.view-tv, .tv', timeout=15000)
    players = [pJ, pR, pS]
    for p in [pN] + players:
        view(p, 'session')
        p.gets.clear()

    # ---- présence : chacun voit les trois autres « en ligne » (son propre nom sans point) ; l'écran de table : rien
    for p in [pN] + players:
        p.wait_for_function("() => document.querySelectorAll('.so-present .rt-dot.on').length >= 3", timeout=10000)
    assert tv.locator('.rt-dot').count() == 0
    # le MJ ouvre un écran du MJ : les joueurs le voient « là », sans écran ; puis sur la soirée : écran montré
    view(pN, 'preparation')
    pJ.wait_for_timeout(900)
    noah = next(u for u in presence(pJ) if u['id'] == me['noah'])
    assert noah['screens'] == [], noah
    assert 'preparation' not in store_dump(pJ) and 'preparation' not in store_dump(pS)
    view(pN, 'session')
    pJ.wait_for_function("([c, id]) => (window.__GDG.store.get('rt:presence:' + c) || []).some((u) => u.id === id && u.screens.some((s) => s.view === 'session'))", arg=[CID['id'], me['noah']], timeout=8000)

    # ---- « … écrit » : au groupe pour tous ; aparté au MJ pour les MJ seulement ; éteint quand le champ se vide
    pR.fill('#so-feed-in', 'Je fouille la')
    pJ.wait_for_selector('.rt-typing:has-text("Rémy")', timeout=8000)
    pS.wait_for_selector('.rt-typing:has-text("is typing")', timeout=8000)
    pR.click('form[data-form="so-feed"] .so-vis label:has(input[value="gm"])')
    pR.fill('#so-feed-in', 'Je fouille la cheminée en douce')
    pN.wait_for_function("() => document.querySelector('.rt-typing')?.textContent.includes('Rémy')", timeout=8000)
    pJ.wait_for_function("() => !document.querySelector('.rt-typing')?.textContent.trim()", timeout=8000)
    pR.fill('#so-feed-in', '')
    pN.wait_for_function("() => !document.querySelector('.rt-typing')?.textContent.trim()", timeout=8000)
    pR.click('form[data-form="so-feed"] .so-vis label:has(input[value="group"])')

    # ---- fil : au groupe chez tous ; privé chez personne ; au MJ chez le MJ seulement
    post_line(pJ, 'QA8 la porte grince')
    for p in [pN, pR, pS]:
        wait_feed(p, 'QA8 la porte grince')
    post_line(pJ, 'QA8 carnet secret', vis='private')
    post_line(pS, 'QA8 aparté pour le MJ', vis='gm')
    wait_feed(pN, 'QA8 aparté pour le MJ')
    pJ.wait_for_timeout(1200)
    for p in [pN, pR, pS]:
        assert 'QA8 carnet secret' not in p.inner_text('body') and 'QA8 carnet secret' not in store_dump(p), p.who
    for p in [pJ, pR]:
        assert 'QA8 aparté pour le MJ' not in p.inner_text('body') and 'QA8 aparté pour le MJ' not in store_dump(p), p.who
    assert 'QA8 carnet secret' not in tv.inner_text('body') and 'QA8 aparté' not in tv.inner_text('body')

    # ---- coupure du réseau de Rémy, puis reprise exacte : rien de perdu, rien en double, rien qui n'était pas pour lui
    def pendant():
        api(pJ, 'POST', B(f'/sessions/{sid}/feed'), {'body': 'QA8 pendant la coupure 1', 'kind': 'note', 'visibility': 'group'})
        api(pJ, 'POST', B(f'/sessions/{sid}/feed'), {'body': 'QA8 pendant la coupure 2', 'kind': 'note', 'visibility': 'group'})
        api(pN, 'POST', B(f'/sessions/{sid}/feed'), {'body': 'QA8 note du MJ pendant la coupure', 'kind': 'note', 'visibility': 'gm'})

    def verifie():
        wait_feed(pR, 'QA8 pendant la coupure 2', timeout=10000)
        settle(pR, 600)
        for t in ('QA8 pendant la coupure 1', 'QA8 pendant la coupure 2', 'QA8 la porte grince'):
            assert feed_count(pR, t) == 1, f'{t} : {feed_count(pR, t)} fois chez Rémy'
        assert 'QA8 note du MJ pendant la coupure' not in pR.inner_text('body')
    cut_and_resume(ctxs, pR, pendant, verifie, 'Rémy')

    # ---- combat avec un monstre caché : le tour avance chez tous sans relire ; jamais le caché chez les joueurs ni à l'écran
    tobin = next(c for c in api(pJ, 'GET', B('/characters'))['body']['items'] if c['mine'] and c.get('status') == 'active')
    fight = api(pN, 'POST', B('/combats'), {'name': 'Embuscade QA8', 'combatants': [
        {'kind': 'pc', 'characterId': tobin['id'], 'init': 14}, {'kind': 'npc', 'name': 'Gobelin QA8', 'init': 12, 'hp': 7},
        {'kind': 'npc', 'name': HIDDEN, 'init': 18, 'hidden': True, 'hp': 9}]})['body']
    assert fight.get('id'), fight
    tv.wait_for_selector('text=Gobelin QA8', timeout=12000)
    for p in players:
        p.wait_for_function("(c) => (window.__GDG.store.get('/api/campaigns/' + c + '/combat')?.current?.order || []).some((x) => x.name === 'Gobelin QA8')", arg=CID['id'], timeout=10000)
    rounds = 3 if long else 1
    for _ in range(rounds * 3):
        r = api(pN, 'POST', B(f"/combats/{fight['id']}/ops"), {'action': 'next', 'args': {}})
        assert r['status'] == 200, r
    cur = api(pN, 'GET', B('/combat'))['body']['current']
    for p in players:
        p.wait_for_function("([c, v]) => window.__GDG.store.get('/api/campaigns/' + c + '/combat')?.current?.version === v", arg=[CID['id'], cur['version']], timeout=10000)
    for p in players + [tv]:
        assert HIDDEN not in p.inner_text('body'), p.who
    for p in players:
        assert HIDDEN not in store_dump(p), p.who
    assert HIDDEN in store_dump(pN)

    if long:
        soiree_longue(b, ctxs, pN, players, tv, me, sid)

    api(pN, 'POST', B(f"/combats/{fight['id']}/ops"), {'action': 'end', 'args': {}})
    # mesure : relectures de chaque joueur depuis l'arrivée sur la soirée (journal du scénario)
    print('    mesure QA8 (GET /api par joueur pendant la soirée) :', {p.who: len(p.gets) for p in players}, f'en {round(time.time() - t0)} s')
    for p in [pN] + players + [tv]:
        errs = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e and 'net::ERR_INTERNET_DISCONNECTED' not in e and 'Failed to load resource' not in e]
        assert not errs, f'{p.who} : {errs[:3]}'
    api(pN, 'POST', B(f'/sessions/{sid}/end'), {})
    api(pN, 'DELETE', B(f"/display-tokens/{tok['ref']}"))
    for c in (cN, cJ, cR, cS, cT):
        c.close()


def soiree_longue(b, ctxs, pN, players, tv, me, sid):
    pJ, pR, pS = players
    # jets : public chez tous (objet appliqué), « au MJ » chez le MJ seulement
    d = api(pS, 'POST', B('/dice'), {'expr': '1d20+3', 'label': 'QA8 jet public', 'visibility': 'group'})['body']
    assert d.get('id'), d
    api(pN, 'POST', B('/dice'), {'expr': '1d20', 'label': 'QA8 jet secret du MJ', 'visibility': 'gm'})
    pJ.wait_for_timeout(1000)
    for p in players + [tv]:
        assert 'QA8 jet secret du MJ' not in p.inner_text('body'), p.who
    for p in players:
        assert 'QA8 jet secret du MJ' not in store_dump(p), p.who
    # sondage : trois votes presque en même temps, un vote par personne, le compte juste chez chacun
    poll = api(pN, 'POST', B('/polls'), {'question': 'QA8 pont ou forêt ?', 'options': ['Pont', 'Forêt'], 'duration': 0})['body']
    pid = poll['id']
    for p, choice in ((pJ, 1), (pR, 2), (pS, 1), (pJ, 2)):
        assert api(p, 'POST', B(f'/polls/{pid}/vote'), {'choice': choice})['status'] == 200
    cur = api(pN, 'GET', B('/polls/current'))['body']['poll']
    assert cur['total'] == 3 and [o['count'] for o in cur['options']] == [1, 2], f'un vote par personne, le dernier compte : {cur}'
    for p in players:
        # le cache du sondage a été périmé par l'avis (ou mis à jour) : relu, il donne trois voix
        p.wait_for_function("([c, id]) => { const v = window.__GDG.store.use('/api/campaigns/' + c + '/polls/current').data; return v?.poll?.id === id && v.poll.total === 3; }", arg=[CID['id'], pid], timeout=8000)
    api(pN, 'POST', B(f'/polls/{pid}/close'), {})
    # carte : jeton glissé en direct par le MJ (Julien le voit bouger sans relire) ; le jeton caché, jamais
    grid = {'kind': 'square', 'cols': 8, 'rows': 6, 'cell': 50, 'cells': '.48'}
    carte = api(pN, 'POST', B('/entries'), {'type': 'map', 'title': 'Carte QA8', 'visibility': 'group', 'data': {'width': 400, 'height': 300, 'grid': grid}})['body']
    api(pN, 'POST', B(f"/entries/{carte['id']}/board"), {'op': 'add', 'tokens': [{'id': 'loupqa8', 'k': 'npc', 'name': 'Loup QA8', 'x': 75, 'y': 75}, {'id': 'ombreqa8', 'k': 'npc', 'name': 'Ombre QA8', 'x': 175, 'y': 175, 'hidden': True}]})
    view(pJ, f"carte/{carte['id']}")
    key = B(f"/entries/{carte['id']}/board")
    pJ.wait_for_function("(k) => (window.__GDG.store.get(k)?.board?.tokens || []).some((t) => t.id === 'loupqa8')", arg=key, timeout=10000)
    view(pN, f"carte/{carte['id']}")
    for i, x in enumerate((90, 110, 130)):
        api(pN, 'POST', B(f"/entries/{carte['id']}/board/live"), {'token': {'id': 'loupqa8', 'x': x, 'y': 80}})
        pN.wait_for_timeout(150)
    pJ.wait_for_function("(k) => (window.__GDG.store.get(k)?.board?.tokens || []).find((t) => t.id === 'loupqa8')?.x === 130", arg=key, timeout=8000)
    api(pN, 'POST', B(f"/entries/{carte['id']}/board/live"), {'token': {'id': 'ombreqa8', 'x': 200, 'y': 200, 'end': True}})
    pJ.wait_for_timeout(600)
    assert 'ombreqa8' not in store_dump(pJ) and 'Ombre QA8' not in store_dump(pJ)
    # curseur du MJ : visible chez Julien sur la carte, puis effacé
    api(pN, 'POST', B(f"/entries/{carte['id']}/board/live"), {'cursor': {'x': 0.5, 'y': 0.5}})
    pJ.wait_for_selector('.rt-cursor', timeout=8000)
    api(pN, 'POST', B(f"/entries/{carte['id']}/board/live"), {'cursor': None})
    pJ.wait_for_selector('.rt-cursor', state='detached', timeout=8000)
    view(pJ, 'session')
    view(pN, 'session')

    # une coupure par joueur, avec des écritures de chacun pendant celle des autres
    for i, p in enumerate(players):
        others = [x for x in players if x is not p]
        tag = f'QA8 tour {i} de {p.who}'

        def pendant():
            for j, o in enumerate(others):
                api(o, 'POST', B(f'/sessions/{sid}/feed'), {'body': f'{tag} ligne {j}', 'kind': 'note', 'visibility': 'group'})
            api(others[0], 'POST', B(f'/sessions/{sid}/feed'), {'body': f'{tag} ligne privée', 'kind': 'note', 'visibility': 'private'})

        def verifie():
            for j in range(len(others)):
                wait_feed(p, f'{tag} ligne {j}', timeout=10000)
            settle(p, 500)
            for j in range(len(others)):
                assert feed_count(p, f'{tag} ligne {j}') == 1, f'{tag} ligne {j} en double'
            assert f'{tag} ligne privée' not in p.inner_text('body')
        cut_and_resume(ctxs, p, pendant, verifie, p.who)


@test('temps réel · soirée courte à cinq (MJ, trois joueurs, écran de table) : diffusion filtrée, présence, « … écrit », coupure et reprise sans perte ni doublon', real=True)
def t_court(b):
    soiree(b, long=False)


@test('temps réel · soirée longue (QA8 nuit) : tours de combat, jets, sondage, jeton glissé en direct et curseur du MJ, une coupure par joueur', real=True)
def t_long(b):
    soiree(b, long=True)
