# -*- coding: utf-8 -*-
"""Souvenirs et saison (3.2, lot 9, chantier souvenirs-saison ; vrai serveur : run.py "souvenirs ·" --real --isolated).
1. La saison (VP14) : MJ (anglais) et joueur (français) au téléphone ; grille, récit plein écran, annonce du MJ reçue par
   le joueur ; QA5 : canaris du MJ (PNJ cité par ses notes, quête réservée, jet privé du joueur) jamais chez le joueur.
2. Carte souvenir d'un critique public (VP15) : bouton au bout du jet, aperçu, téléchargement d'un PNG 1080 × 1350 ;
   aucun bouton pour un 20 privé.
3. Quête accomplie (VP26) : grand moment (animations normales, compteur commun vidé), puis version fixe (animations
   réduites) chez un participant quand le MJ termine la quête.
4. Butin qui s'ouvre (VP27) : objets un à un avec leur rareté ; l'objet non identifié sort sans rareté ni lueur, et son
   secret n'est pas dans l'entrée lue par le joueur ; version fixe en animations réduites.
5. Images par seconde (QA9) pendant les deux grands moments (mesure rapportée ; seuil large sur la machine de test)."""
import os, json, shutil, struct, tempfile
from lib import test, new_page, settle, go, shot, no_overflow, PASSWORD

CID = {}
OUT = os.path.join(tempfile.gettempdir(), 'ws-souvenirs-saison-shots')
os.makedirs(OUT, exist_ok=True)
FPS = {}


def snap(p, name, full=False):
    path = shot(p, 'ss_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, 'ss_' + name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr', reduced=True, scheme='light'):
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


def view(p, name, ms=900):
    go(p, f"#/c/{CID['id']}/{name}")
    settle(p, ms)


def me(p):
    r = api(p, 'GET', '/api/me')['body'] or {}
    return (r.get('user') or r)['id']


def fps_pendant(p, ms):
    """Images par seconde mesurées par requestAnimationFrame pendant ms millisecondes."""
    return p.evaluate("""(ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = (t) => { n++; if (t - t0 < ms) requestAnimationFrame(f); else res(Math.round(n * 1000 / (t - t0))); }; requestAnimationFrame(f); })""", ms)


def png_size(path):
    with open(path, 'rb') as f:
        head = f.read(24)
    assert head[:8] == b'\x89PNG\r\n\x1a\n', 'fichier PNG'
    return struct.unpack('>II', head[16:24])


# ------------------------------------------------------------ 1. VP14 : la saison
@test('souvenirs · la saison : MJ (EN) et joueur (FR) au téléphone, récit, annonce reçue ; canaris du MJ jamais chez le joueur (QA5)', real=True)
def t_saison(b):
    cg, g = open_as(b, 'noah', lang='en')
    cj, j = open_as(b, 'julien')
    jid = me(j)
    # canaris du MJ : un PNJ réservé cité par trois notes réservées, une quête réservée terminée où julien est inscrit
    npc = api(g, 'POST', B() + '/entries', {'type': 'npc', 'title': 'CANARI-PNJ-MJ', 'visibility': 'gm'})['body']
    for i in range(3):
        api(g, 'POST', B() + '/entries', {'type': 'note', 'title': f'CANARI-NOTE-MJ-{i}', 'body': f"entry:{npc['id']} entry:{npc['id']}", 'visibility': 'gm'})
    api(g, 'POST', B() + '/entries', {'type': 'quest', 'title': 'CANARI-QUETE-MJ', 'visibility': 'gm', 'data': {'status': 'done', 'participants': [jid]}})
    # julien : un 20 public, un 20 privé (canari)
    api(j, 'POST', B() + '/dice', {'expr': '1d20', 'given': [20], 'visibility': 'group', 'label': 'Attaque'})
    api(j, 'POST', B() + '/dice', {'expr': '1d20', 'given': [20], 'visibility': 'private', 'label': 'CANARI-JET-PRIVE'})
    # côté serveur : la saison de julien ne contient aucun canari ; celle du MJ voit son PNJ
    sj = api(j, 'GET', B() + '/season')
    assert sj['status'] == 200, sj
    assert 'CANARI' not in json.dumps(sj['body'], ensure_ascii=False), 'aucun canari dans la saison du joueur'
    sg = api(g, 'GET', B() + '/season')['body']
    assert (sg.get('npc') or {}).get('title') == 'CANARI-PNJ-MJ', sg.get('npc')
    # joueur, français, téléphone
    view(j, 'saison', 1400)
    j.wait_for_selector('.ss-grille .ss-carte[data-ss-id="cover"]')
    assert j.locator('.ss-carte[data-ss-id="end"]').count() == 1
    assert j.locator('.ss-carte[data-ss-id^="p-"]').count() >= 1
    assert j.locator('.ss-carte.ss-moi').count() == 1, 'sa carte de joueur est marquée'
    assert j.locator('[data-a="ss-announce"]').count() == 0, 'pas d’annonce pour un joueur'
    txt = j.inner_text('#view')
    assert 'CANARI' not in txt and 'La saison' in txt
    no_overflow(j, 'saison joueur 390')
    snap(j, 'saison_joueur_fr_390', full=True)
    # récit plein écran : flèches, position annoncée, Échap
    j.click('[data-a="ss-recit"]')
    j.wait_for_selector('.ss-recit .ss-scene .ss-carte')
    n = j.locator('.ss-recit .ss-pt').count()
    assert n >= 3
    assert j.inner_text('.ss-recit .ss-pos').startswith('Carte 1 sur')
    j.keyboard.press('ArrowRight'); settle(j, 300)
    assert j.inner_text('.ss-recit .ss-pos').startswith('Carte 2 sur')
    no_overflow(j, 'récit 390')
    snap(j, 'saison_recit_fr_390')
    j.keyboard.press('Escape'); settle(j, 200)
    assert j.locator('.ss-recit').count() == 0
    # MJ, anglais, téléphone : annonce
    view(g, 'saison', 1400)
    g.wait_for_selector('.ss-grille .ss-carte[data-ss-id="cover"]')
    gt = g.inner_text('#view')
    assert 'The season' in gt and 'La saison' not in gt, 'écran anglais'
    assert g.locator('.ss-carte[data-ss-id="npc"]').inner_text().find('CANARI-PNJ-MJ') >= 0, 'le MJ lit ses propres entrées'
    no_overflow(g, 'saison MJ 390')
    snap(g, 'saison_mj_en_390', full=True)
    g.click('[data-a="ss-announce"]')
    g.wait_for_selector('dialog.sheet[open] [data-ok]')
    g.click('dialog.sheet[open] [data-ok]'); settle(g, 900)
    notes = api(j, 'GET', f"/api/notifications?campaign={CID['id']}")['body']['items']
    sn = [x for x in notes if x.get('kind') == 'season']
    assert sn, 'le joueur reçoit l’annonce'
    for p in (g, j):
        clean(p)
        assert not p.errors, p.errors[:3]
    cg.close(); cj.close()


# ------------------------------------------------------------ 2. VP15 : carte souvenir d'un critique public
@test('souvenirs · carte souvenir d’un critique public : aperçu, téléchargement d’un PNG 1080 × 1350 ; rien pour un 20 privé', real=True)
def t_carte_crit(b):
    cj, j = open_as(b, 'julien', w=1366, h=900, scheme='dark')
    j.evaluate("() => window.__GDG.prefs.setUserPrefs({ theme: 'forge' })")
    pub = api(j, 'POST', B() + '/dice', {'expr': '1d20+5', 'given': [20], 'visibility': 'group', 'label': 'Attaque à la rapière'})['body']
    priv = api(j, 'POST', B() + '/dice', {'expr': '1d20', 'given': [20], 'visibility': 'private', 'label': 'Secret'})['body']
    view(j, 'des', 1400)
    j.wait_for_selector(f'li[data-key="h-{pub["id"]}"]')
    assert j.locator(f'li[data-key="h-{priv["id"]}"] [data-a="ds-souvenir"]').count() == 0, 'aucune carte pour un jet privé'
    j.click(f'li[data-key="h-{pub["id"]}"] [data-a="ds-souvenir"]')
    j.wait_for_selector('dialog.sheet[open] img.ss-img')
    j.wait_for_selector('dialog.sheet[open] [data-ss-dl]:not([disabled])', timeout=10000)
    assert j.evaluate("() => document.querySelector('dialog.sheet[open] img.ss-img').naturalWidth") == 1080
    snap(j, 'carte_crit_apercu_1366_forge')
    with j.expect_download() as d:
        j.click('dialog.sheet[open] [data-ss-dl]')
    dl = d.value
    assert dl.suggested_filename.startswith('souvenir-crit-') and dl.suggested_filename.endswith('.png'), dl.suggested_filename
    path = os.path.join(OUT, dl.suggested_filename)
    dl.save_as(path)
    assert png_size(path) == (1080, 1350)
    assert os.path.getsize(path) > 20000, 'image dessinée (pas une page vide)'
    clean(j)
    assert not j.errors, j.errors[:3]
    cj.close()


# ------------------------------------------------------------ 3. VP26 : quête accomplie
@test('souvenirs · quête accomplie : grand moment (animations normales) puis version fixe chez un participant (animations réduites)', real=True)
def t_quete(b):
    cj, j = open_as(b, 'julien', reduced=False)
    jid = me(j)
    q1 = api(j, 'POST', B() + '/entries', {'type': 'quest', 'title': 'Le pont du gué', 'visibility': 'group', 'data': {'status': 'open', 'participants': [jid], 'reward': '150 po et une cape'}})['body']
    j.evaluate("() => localStorage.removeItem('gdg.moment.at')")
    view(j, 'quetes', 1200)
    sel = f'select[data-a="wk-q-status"][data-id="{q1["id"]}"]'
    j.wait_for_selector(sel)
    j.select_option(sel, 'done')
    j.wait_for_selector('.ssm.ssm-quete.ssm-big', timeout=5000)
    fps = fps_pendant(j, 1500)
    FPS['quete'] = fps
    j.wait_for_selector('.ssm.ssm-scelle', timeout=4000)
    assert j.locator('.ssm [data-ssm-souvenir]').count() == 1, 'carte souvenir pour une quête du groupe'
    j.wait_for_function("() => (document.querySelector('.ssm-count')?.textContent || '').includes('150')", timeout=5000)
    snap(j, 'quete_grand_moment')
    assert j.evaluate("() => localStorage.getItem('gdg.moment.at')"), 'compteur commun marqué'
    j.click('.ssm [data-ssm-close]'); settle(j, 500)
    assert j.locator('.ssm').count() == 0
    # un second grand moment dans la minute : un simple éclat (compteur commun)
    q2 = api(j, 'POST', B() + '/entries', {'type': 'quest', 'title': 'La tour', 'visibility': 'group', 'data': {'status': 'open', 'participants': [jid]}})['body']
    view(j, 'quetes', 1000)
    j.select_option(f'select[data-a="wk-q-status"][data-id="{q2["id"]}"]', 'done'); settle(j, 600)
    assert j.locator('.ssm.ssm-big').count() == 0, 'pas deux grands moments dans la minute'
    clean(j)
    assert not j.errors, j.errors[:3]
    cj.close()
    # animations réduites, chez un participant : le MJ termine la quête
    cg, g = open_as(b, 'noah', lang='en')
    cr, r = open_as(b, 'julien', reduced=True)
    q3 = api(r, 'POST', B() + '/entries', {'type': 'quest', 'title': 'Le phare', 'visibility': 'group', 'data': {'status': 'open', 'participants': [jid], 'reward': '40 po'}})['body']
    view(r, 'quetes', 1400)
    r.wait_for_selector(f'[data-qid="{q3["id"]}"]')
    e = api(g, 'GET', f"{B()}/entries/{q3['id']}")['body']
    res = api(g, 'PATCH', f"{B()}/entries/{q3['id']}", {'data': {**e['data'], 'status': 'done'}})
    assert res['status'] == 200, res
    r.wait_for_selector('.ssm.ssm-quete.ssm-fixed', timeout=12000)
    assert r.inner_text('.ssm-count').strip().startswith('40'), 'or posé d’emblée'
    assert r.inner_text('.ssm [data-ssm-close]').strip() == 'Continuer'
    snap(r, 'quete_version_fixe')
    r.click('.ssm [data-ssm-close]'); settle(r, 300)
    assert r.locator('.ssm').count() == 0
    for p in (g, r):
        clean(p)
        assert not p.errors, p.errors[:3]
    cg.close(); cr.close()


# ------------------------------------------------------------ 4. VP27 : butin qui s'ouvre
@test('souvenirs · butin qui s’ouvre : objets un à un avec leur rareté ; l’objet non identifié garde son secret ; version fixe', real=True)
def t_butin(b):
    cg, g = open_as(b, 'noah', lang='en')
    items = [{'name': 'Épée longue +1', 'qty': 1, 'rarity': 'uncommon', 'magic': True},
             {'name': 'Fiole trouble', 'qty': 1, 'unknown': True, 'rarity': 'legendary', 'srd': {'kind': 'item', 'id': 'potion-of-giant-strength'}},
             {'name': 'Corde', 'qty': 2}]
    loot = api(g, 'POST', B() + '/entries', {'type': 'loot', 'title': 'Coffre du gué', 'visibility': 'group', 'data': {'coins': {'gp': 30, 'sp': 5}, 'items': items}})['body']
    cg.close()
    cj, j = open_as(b, 'julien', reduced=False)
    lu = api(j, 'GET', f"{B()}/entries/{loot['id']}")['body']
    assert lu['data']['items'][1] == {'name': 'Fiole trouble', 'qty': 1, 'unknown': True}, lu['data']['items'][1]
    j.evaluate("() => localStorage.removeItem('gdg.moment.at')")
    view(j, 'butin', 1200)
    j.click(f'[data-a="ss-loot-open"][data-id="{loot["id"]}"]')
    j.wait_for_selector('.ssm.ssm-butin.ssm-big', timeout=5000)
    fps = fps_pendant(j, 1500)
    FPS['butin'] = fps
    j.wait_for_selector('.ssm-obj[data-i="2"].on', timeout=5000)
    assert j.get_attribute('.ssm-obj[data-i="0"]', 'data-rarity') == 'uncommon'
    inconnu = j.locator('.ssm-obj[data-i="1"]')
    assert 'ssm-inconnu' in inconnu.get_attribute('class') and inconnu.get_attribute('data-rarity') is None
    assert 'Non identifié' in inconnu.inner_text() and 'légendaire' not in inconnu.inner_text().lower()
    j.wait_for_function("() => (document.querySelector('.ssm-count')?.textContent || '').includes('30,5')", timeout=6000)
    snap(j, 'butin_grand_moment')
    j.click('.ssm [data-ssm-close]'); settle(j, 500)
    # sur la carte du butin : l'objet non identifié, sans lien vers les règles
    card = j.locator(f'[data-key="l-{loot["id"]}"]')
    assert 'Non identifié' in card.inner_text()
    clean(j)
    assert not j.errors, j.errors[:3]
    cj.close()
    cr, r = open_as(b, 'julien', reduced=True, w=1366, h=900)
    view(r, 'butin', 1200)
    r.click(f'[data-a="ss-loot-open"][data-id="{loot["id"]}"]')
    r.wait_for_selector('.ssm.ssm-butin.ssm-fixed')
    assert r.locator('.ssm-obj.on').count() == 3, 'tout est posé d’emblée'
    snap(r, 'butin_version_fixe_1366')
    r.keyboard.press('Escape'); settle(r, 200)
    assert r.locator('.ssm').count() == 0
    clean(r)
    assert not r.errors, r.errors[:3]
    cr.close()
    # QA9 : images par seconde pendant les grands moments (rapportées ; seuil large, la machine de test n'a pas de GPU)
    with open(os.path.join(OUT, 'fps.json'), 'w') as f:
        json.dump(FPS, f)
    print('  i/s pendant les grands moments :', FPS)
    for k, v in FPS.items():
        assert v >= 20, f'{k} : {v} i/s'
