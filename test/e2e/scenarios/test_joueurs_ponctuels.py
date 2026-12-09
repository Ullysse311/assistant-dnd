# -*- coding: utf-8 -*-
"""3.2 (lot 9, chantier joueurs-ponctuels), contre le VRAI serveur (run.py --real).
1. Prétirés (JO8) : noah (MJ, anglais, PC 1366) propose un de ses personnages comme prétiré depuis l'accueil (carte
   « Pre-generated characters », phrase d'accroche) ; visiteur (invité, français, téléphone 390) le voit sur son
   accueil, le prend d'un geste, arrive sur la fiche qu'il peut jouer (PV), mais reste invité (le serveur lui refuse
   toujours une note) ; noah le reprend : il quitte l'accueil de l'invité.
2. Note vocale (JO9) : Chrome avec un faux micro ; julien (joueur, téléphone) enregistre une note pendant la session,
   l'écoute (le son arrive, lecteur du navigateur), la partage au MJ (noah la voit « from Julien »), la reprend, la
   supprime (corbeille) ; rémy ne la voit jamais.
3. Sondage entre deux sessions (JO10) : sans session en cours, julien pose « Où va-t-on la prochaine fois ? » avec une
   date de fin ; sarah (anglais) vote depuis son accueil ; julien le ferme : résultat sur l'accueil.
Aucun débordement à 390 px, pas d'erreur de console, aucun mot français chez noah (hors données)."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD, CHROME

FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|ton|tes|pour|avec|Prétiré|Reprendre|Donner|Note vocale|Partager)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse', 'Brenna la Rouge',
          'Naine guerrière, rancunière et loyale.', 'Où va-t-on la prochaine fois ?', 'Le marais', 'La tour']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; const b = r.cloneNode(true); b.querySelectorAll('.prose, input, textarea, code').forEach((e) => e.remove());
      return b.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    txt = re.sub(r'Note vocale du \d+ \S+ à \d\d:\d\d', ' ', txt)  # titre d'une note : donnée (langue de son auteur)
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e
                   and 'status of 409' not in e and 'status of 403' not in e and 'status of 404' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr', scheme='light'):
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
            p.wait_for_timeout(4000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


def end_live(p, cid):
    for s in api(p, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']:
        api(p, 'POST', f"/api/campaigns/{cid}/sessions/{s['id']}/end", {})


def home(p, cid, reload=False):
    go(p, f'#/c/{cid}/dashboard')
    if reload:  # données changées par l'API du scénario (hors de l'appli) : relues
        p.reload(); p.wait_for_function("location.hash.includes('/dashboard')", timeout=10000)
    settle(p, 500)


# ------------------------------------------------------------------------------------------------ 1. prétirés
@test('joueurs-ponctuels : prétiré proposé par le MJ, pris par l’invité, repris', real=True)
def pretires(b):
    cg, g, cid = open_as(b, 'noah', 1366, 900, lang='en')
    end_live(g, cid)
    made = api(g, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Brenna la Rouge', 'options': {'class': 'fighter', 'species': 'dwarf'}})
    assert made['status'] == 201, made
    pid = made['body']['id']
    home(g, cid, reload=True)
    g.wait_for_selector('.pt-card [data-a="pt-mark"]', timeout=10000)
    shot(g, 'jp-pretires-mj-avant-1366')
    g.click('.pt-card [data-a="pt-mark"]')
    g.wait_for_selector('dialog.sheet[open] select')
    g.select_option('dialog.sheet[open] select', pid)
    g.fill('dialog.sheet[open] input[maxlength="200"]', 'Naine guerrière, rancunière et loyale.')
    g.click('dialog.sheet[open] [data-ok]')
    g.wait_for_selector(f'.pt-card [data-key="pt-{pid}"]', timeout=10000)
    assert 'Naine guerrière' in g.inner_text('.pt-card')
    assert not french_left(g, '.pt-card'), french_left(g, '.pt-card')

    # l'invité le voit, le prend, arrive sur la fiche
    cv, v, _ = open_as(b, 'visiteur', 390, 844)
    home(v, cid)
    v.wait_for_selector(f'.pt-card [data-a="pt-take"][data-id="{pid}"]', timeout=10000)
    no_overflow(v, 'accueil invité (prétirés) 390')
    shot(v, 'jp-pretires-invite-390')
    v.click(f'.pt-card [data-a="pt-take"][data-id="{pid}"]')
    v.wait_for_function(f"location.hash.includes('/fiche/{pid}') || location.hash.includes('{pid}')", timeout=10000)
    settle(v, 800)
    assert 'Brenna la Rouge' in v.inner_text('#view')
    assert v.query_selector('#view .pill') is not None
    no_overflow(v, 'fiche du prétiré (invité) 390')
    shot(v, 'jp-pretires-fiche-invite-390')
    # il joue la fiche (le serveur accepte ses gestes) mais reste invité
    ch = api(v, 'GET', f'/api/campaigns/{cid}/characters/{pid}')
    assert ch['status'] == 200 and ch['body']['access'] == 'owner', ch
    hp = api(v, 'POST', f'/api/campaigns/{cid}/characters/{pid}/actions', {'action': 'damage', 'args': {'amount': 1}})
    assert hp['status'] in (200, 201), hp
    assert api(v, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Interdit'})['status'] == 403
    # le MJ voit qui le joue, puis le reprend
    home(g, cid)
    g.wait_for_selector(f'.pt-card [data-a="pt-release"][data-id="{pid}"]', timeout=10000)
    assert 'Visiteur' in g.inner_text('.pt-card')
    shot(g, 'jp-pretires-mj-pris-1366')
    g.click(f'.pt-card [data-a="pt-release"][data-id="{pid}"]')
    g.click('dialog.sheet[open] [data-ok]')
    g.wait_for_selector(f'.pt-card [data-a="pt-unmark"][data-id="{pid}"]', timeout=10000)
    assert api(v, 'GET', f'/api/campaigns/{cid}/characters/{pid}')['body'].get('access') != 'owner'
    home(v, cid)
    v.wait_for_selector(f'.pt-card [data-a="pt-take"][data-id="{pid}"]', timeout=10000)
    for p in (g, v):
        clean(p); assert_clean(p, 'prétirés')
    cg.close(); cv.close()


# ------------------------------------------------------------------------------------------------ 2. note vocale
@test('joueurs-ponctuels : note vocale enregistrée, écoutée, partagée au MJ, supprimée', real=True)
def note_vocale(b):
    # navigateur à part : faux micro de Chrome (son de test), autorisation donnée d'avance
    mic = b.browser_type.launch(executable_path=CHROME, headless=True, args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    try:
        cg, g, cid = open_as(b, 'noah', 1366, 900, lang='en', scheme='dark')
        end_live(g, cid)
        sess = api(g, 'POST', f'/api/campaigns/{cid}/sessions', {'title': 'Session des notes'})
        assert sess['status'] == 201, sess
        cj, j, _ = open_as(mic, 'julien', 390, 844)
        cj.grant_permissions(['microphone'])
        home(j, cid, reload=True)
        j.wait_for_selector('.vn-card [data-a="vn-rec"]', timeout=10000)
        assert 'Personne d’autre ne l’entend' in j.inner_text('.vn-card')
        shot(j, 'jp-vocale-avant-390')
        j.click('.vn-card [data-a="vn-rec"]')
        j.wait_for_selector('.vn-card [data-a="vn-stop"]', timeout=10000)
        j.wait_for_timeout(2600)
        assert re.search(r'0:0[1-9]', j.inner_text('.vn-card [data-vn-timer]'))
        shot(j, 'jp-vocale-enregistre-390')
        j.click('.vn-card [data-a="vn-stop"]')
        j.wait_for_selector('.vn-card .vn-row', timeout=15000)
        row = j.inner_text('.vn-card .vn-row')
        assert 'Privée' in row and 'Note vocale du' in row, row
        no_overflow(j, 'note vocale 390')
        shot(j, 'jp-vocale-liste-390')
        # le son arrive (fichier du serveur, lisible par le navigateur)
        src = j.get_attribute('.vn-card .vn-audio', 'src')
        heard = j.evaluate("""async (u) => { const r = await fetch(u, { credentials: 'same-origin' }); const b = await r.arrayBuffer(); return { s: r.status, n: b.byteLength, t: r.headers.get('content-type') }; }""", src)
        assert heard['s'] == 200 and heard['n'] > 500 and heard['t'].startswith('audio/'), heard
        can = j.evaluate("""(t) => document.createElement('audio').canPlayType(t)""", heard['t'])
        assert can in ('maybe', 'probably'), can
        nid = j.get_attribute('.vn-card .vn-row', 'data-key').replace('vn-', '')
        # privée : ni le MJ ni rémy
        assert all(x['id'] != nid for x in api(g, 'GET', f'/api/campaigns/{cid}/voice-notes')['body']['items'])
        cr, r, _ = open_as(b, 'remy', 390, 844)
        assert all(x['id'] != nid for x in api(r, 'GET', f'/api/campaigns/{cid}/voice-notes')['body']['items'])
        assert api(r, 'GET', src)['status'] == 404
        # partagée au MJ : noah la voit « from Julien » sur son accueil
        j.click(f'.vn-card [data-key="vn-{nid}"] [data-a="vn-share"][data-to="gm"]')
        j.wait_for_selector(f'.vn-card [data-key="vn-{nid}"] [data-to="private"]', timeout=10000)
        home(g, cid)
        g.wait_for_selector(f'.vn-card [data-key="vn-{nid}"]', timeout=10000)
        assert 'from Julien' in g.inner_text(f'.vn-card [data-key="vn-{nid}"]')
        assert g.query_selector(f'.vn-card [data-key="vn-{nid}"] [data-a="vn-del"]') is None
        assert not french_left(g, '.vn-card'), french_left(g, '.vn-card')
        shot(g, 'jp-vocale-mj-partagee-1366-sombre')
        assert api(r, 'GET', src)['status'] == 404
        # reprise puis supprimée (corbeille)
        j.click(f'.vn-card [data-key="vn-{nid}"] [data-a="vn-share"][data-to="private"]')
        j.wait_for_selector(f'.vn-card [data-key="vn-{nid}"] [data-to="gm"]', timeout=10000)
        assert all(x['id'] != nid for x in api(g, 'GET', f'/api/campaigns/{cid}/voice-notes')['body']['items'])
        j.click(f'.vn-card [data-key="vn-{nid}"] [data-a="vn-del"]')
        j.click('dialog.sheet[open] [data-ok]')
        j.wait_for_selector(f'.vn-card [data-key="vn-{nid}"]', state='detached', timeout=10000)
        assert any(x['id'] == nid for x in api(j, 'GET', f'/api/campaigns/{cid}/trash')['body']['items'])
        for p in (g, j, r):
            clean(p); assert_clean(p, 'note vocale')
        end_live(g, cid)
        cg.close(); cj.close(); cr.close()
    finally:
        mic.close()


# ------------------------------------------------------------------------------------------------ 3. sondage entre deux sessions
@test('joueurs-ponctuels : sondage entre deux sessions posé, voté, fermé', real=True)
def sondage_entre(b):
    cj, j, cid = open_as(b, 'julien', 390, 844)
    end_live(j, cid)
    home(j, cid, reload=True)
    j.wait_for_selector('[data-a="pl-ask-between"]', timeout=10000)
    j.click('[data-a="pl-ask-between"]')
    j.wait_for_selector('dialog.sheet[open] #pl-end')
    j.fill('dialog.sheet[open] #pl-q', 'Où va-t-on la prochaine fois ?')
    j.fill('dialog.sheet[open] #pl-o-0', 'Le marais')
    j.fill('dialog.sheet[open] #pl-o-1', 'La tour')
    shot(j, 'jp-sondage-pose-390')
    j.click('dialog.sheet[open] [data-ok]')
    j.wait_for_selector('.pl-between', timeout=10000)
    assert 'Où va-t-on la prochaine fois ?' in j.inner_text('.pl-between')
    no_overflow(j, 'sondage entre deux sessions 390')
    pid = api(j, 'GET', f'/api/campaigns/{cid}/polls?scope=between')['body']['items'][0]['id']
    cs, s, _ = open_as(b, 'sarah', 1366, 900, lang='en', scheme='dark')
    home(s, cid)
    s.wait_for_selector(f'.pl-between [data-a="pl-vote"][data-id="{pid}"]', timeout=10000)
    s.click(f'.pl-between [data-a="pl-vote"][data-id="{pid}"] >> nth=1')
    settle(s, 600)
    shot(s, 'jp-sondage-vote-1366-sombre')
    poll = next(x for x in api(s, 'GET', f'/api/campaigns/{cid}/polls?scope=between')['body']['items'] if x['id'] == pid)
    assert poll['total'] == 1 and poll['open'], poll
    # julien le ferme : le résultat reste sur l'accueil
    assert api(j, 'POST', f'/api/campaigns/{cid}/polls/{pid}/close', {})['status'] == 200
    home(j, cid)
    j.wait_for_selector(f'.pl-between [data-key="plb-{pid}"]', timeout=10000)
    assert 'La tour' in j.inner_text(f'.pl-between [data-key="plb-{pid}"]')
    shot(j, 'jp-sondage-ferme-390')
    for p in (j, s):
        clean(p); assert_clean(p, 'sondage entre deux sessions')
    cj.close(); cs.close()
