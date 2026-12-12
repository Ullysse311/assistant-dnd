# -*- coding: utf-8 -*-
"""Écran de table cinématique et régie du MJ (3.0, lot 4, chantier ecran-cinema ; vrai serveur : run.py --real).
1. Ouverture de la soirée (VP25) : le MJ lance la soirée ; l'écran de table (1920) et le téléphone d'un joueur (390)
   montrent « Précédemment… » (résumé publié de la soirée d'avant), passable ; puis le lieu de départ de la première
   scène ; jamais une note privée ; version fixe quand les animations sont réduites, phrase pour les lecteurs d'écran.
2. Combat (VP7, VP28) : intro du combat à l'écran (cartes d'initiative, jamais la créature cachée), bascule des écrans
   des joueurs (teinte, cadre, battement) ; bannière du tour ; fin du combat.
3. Régie (MJ1, VP37) : panneau de l'écran du MJ ; écran noir ; minuteur affiché ; PNJ qui parle (nom saisi, réplique
   tapée, portrait animé par le niveau de la voix, seulement si le MJ le partage) ; file : une fiche pas publiée reste
   en file (409), une fiche publiée se montre en grand, posée sur la table (4.0, immersion-scenes ; avant : en parchemin) ; miniature en direct (l'écran lui-même, dans un cadre).
4. Écran d'attente (VP7) et réglages d'ambiance (MJ11) : carte de région et citation du soir ; déclencheur d'une
   ambiance ; trois familles de thèmes à l'écran de table, sans débordement.
5. Ambiance qui suit la soirée (MJ11) : une ambiance rattachée à une scène (éditeur de scène) part toute seule, en
   fondu, quand la scène commence ; la régie le dit ; un geste du MJ reprend la main ; automatique coupé : rien ne part.
6. Générique de fin (VP7) : le bilan envoyé à l'écran est précédé du générique (titre de la soirée, distinctions), jamais
   un jet privé ; « Générique » de la régie le rejoue (un seul grand moment par minute : sinon la version courte)."""
import os, re, shutil
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD

CID = {}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'captures', 'apres')
os.makedirs(OUT, exist_ok=True)


def snap(p, name, full=False):
    path = shot(p, 'cin_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


ART_JS = """async ([kind, name]) => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 800; const g = c.getContext('2d');
  if (kind === 'region') {
    const bg = g.createLinearGradient(0, 0, 1280, 800); bg.addColorStop(0, '#c9b48a'); bg.addColorStop(1, '#8f7a52'); g.fillStyle = bg; g.fillRect(0, 0, 1280, 800);
    g.fillStyle = '#4f6b3a'; for (const [x, y, r] of [[300, 260, 160], [520, 520, 210], [980, 300, 190], [860, 640, 120]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.strokeStyle = '#2f5d7c'; g.lineWidth = 14; g.beginPath(); g.moveTo(0, 420); g.bezierCurveTo(400, 300, 700, 700, 1280, 520); g.stroke();
    g.fillStyle = '#6b5a3c'; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(700 + i * 50, 200); g.lineTo(725 + i * 50, 120); g.lineTo(750 + i * 50, 200); g.fill(); }
  } else {
    const sky = g.createLinearGradient(0, 0, 0, 800); sky.addColorStop(0, '#1d2a4a'); sky.addColorStop(1, '#c97a46'); g.fillStyle = sky; g.fillRect(0, 0, 1280, 800);
    g.fillStyle = '#141018'; g.fillRect(560, 220, 160, 580); g.beginPath(); g.moveTo(540, 230); g.lineTo(640, 90); g.lineTo(740, 230); g.fill(); g.fillRect(0, 700, 1280, 100);
    g.fillStyle = '#7fb2ff'; g.beginPath(); g.arc(640, 300, 26, 0, 7); g.fill();
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const fd = new FormData(); fd.append('file', blob, name + '.png'); fd.append('name', name); fd.append('visibility', 'group');
  const cid = location.hash.split('/')[2];
  const r = await fetch('/api/campaigns/' + cid + '/assets', { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd });
  return (await r.json()).id;
}"""


def art(p, kind, name):
    """Image dessinée dans le navigateur (carte de région ou lieu), envoyée comme fichier publié de la campagne."""
    return p.evaluate(ART_JS, [kind, name])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 409' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr', reduced=True):
    # ?cinema : l'ouverture de la soirée s'affiche aussi pendant les tests (coupée sinon avec ?e2e, core/cinema.js)
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, reduced=reduced, query='?cinema=1')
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
    settle(p, 600)


def reset(p):
    for s in api(p, 'GET', B() + '/sessions/live')['body']['items']:
        api(p, 'POST', f"{B()}/sessions/{s['id']}/end", {})
    cur = api(p, 'GET', B() + '/combat')['body']['current']
    if cur:
        api(p, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    api(p, 'POST', B() + '/regie', {'action': 'black', 'on': False})
    api(p, 'POST', B() + '/regie', {'action': 'quiet'})
    api(p, 'POST', B() + '/regie', {'action': 'hide'})
    api(p, 'POST', B() + '/regie', {'action': 'timer', 'minutes': 0})
    api(p, 'POST', B() + '/regie', {'action': 'queue', 'op': 'clear'})


def open_tv(b, token, w=1920, h=1080, lang='fr', reduced=False):
    ctx, tv = new_page(b, w=w, h=h, real=True, lang=lang, hash='#/tv/' + token, reduced=reduced)
    tv.wait_for_selector('.tv[data-key="tv"]', timeout=10000)
    settle(tv, 800)
    return ctx, tv


def moment(tv, kind, timeout=12000):
    tv.wait_for_selector(f'.cin-tv-m[data-cin-moment="{kind}"]:not(.cin-tv-out)', timeout=timeout)
    settle(tv, 200)


def no_secret(p, label):
    txt = p.evaluate("document.body.innerText + ' ' + (document.getElementById('cin-tv')?.innerText || '')")
    assert 'FUITE-CIN' not in txt and 'SECRET-' not in txt, f'{label} : {txt[:400]}'


# ------------------------------------------------------------------------------------------------ 1
@test('écran cinéma · ouverture de la soirée : « Précédemment… » à l’écran et chez les joueurs, passable, lieu de départ, rien de privé', real=True)
def t_opening(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien', reduced=False)
    cS, pS = open_as(b, 'sarah', w=1366, h=900, lang='en', reduced=False)
    reset(pN)
    tok = None
    ctxs = []
    try:
        s1 = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée du gué'})['body']
        api(pN, 'POST', f"{B()}/sessions/{s1['id']}/end", {'summary': 'Le groupe a **traversé** le gué des Brumes et rencontré la passeuse.\n\nUne lanterne bleue les attendait de l’autre côté.'})
        api(pJ, 'POST', B() + '/entries', {'type': 'note', 'title': 'FUITE-CIN note', 'body': 'FUITE-CIN privée', 'visibility': 'private'})
        place = api(pN, 'POST', B() + '/entries', {'type': 'place', 'title': 'Tour de la Lanterne', 'body': 'Une tour.', 'visibility': 'group', 'data': {'portrait': art(pN, 'place', 'tour')}})['body']
        plan = api(pN, 'POST', B() + '/scenes', {'title': 'Plan cinéma', 'scenes': [{'title': 'À la tour', 'place': place['id']}]})['body']
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Cinéma'})['body']
        ctx, tv = open_tv(b, tok['token'])
        ctxs.append(ctx)
        view(pJ, 'dashboard')
        view(pS, 'dashboard')
        s2 = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée de la tour'})['body']
        # écran de table : le prologue défile
        moment(tv, 'opening')
        txt = tv.inner_text('#cin-tv')
        assert 'Précédemment' in txt and 'Soirée de la tour' in txt, txt
        assert 'traversé le gué des Brumes' in txt and '**' not in txt, txt
        live = tv.inner_text('[data-cin-live]')
        assert 'Précédemment' in live, live
        tv.wait_for_timeout(1500)
        snap(tv, 'ouverture_tv_1920')
        # téléphone du joueur : même prologue, passable
        pJ.wait_for_selector('.cin-op', timeout=10000)
        settle(pJ, 1200)
        assert 'traversé le gué des Brumes' in pJ.inner_text('.cin-op')
        snap(pJ, 'ouverture_joueur_390')
        no_secret(pJ, 'joueur')
        pJ.click('[data-cin-op-skip]')
        pJ.wait_for_selector('.cin-op', state='detached', timeout=3000)
        # second joueur (PC, anglais) : le même prologue, passer chez l'un ne le coupe pas chez l'autre
        pS.wait_for_selector('.cin-op', timeout=10000)
        settle(pS, 600)
        assert 'traversé le gué des Brumes' in pS.inner_text('.cin-op')
        no_secret(pS, 'second joueur')
        pS.click('[data-cin-op-skip]')
        pS.wait_for_selector('.cin-op', state='detached', timeout=3000)
        # la première scène commence : son lieu publié devient le lieu de départ
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'next'})
        settle(tv, 800)
        tv.click('.cin-tv-m[data-cin-moment="opening"] [data-cin-skip]')
        moment(tv, 'place')
        assert 'Tour de la Lanterne' in tv.inner_text('#cin-tv')
        tv.wait_for_timeout(1600)
        snap(tv, 'ouverture_lieu_1920')
        no_secret(tv, 'écran')
        # version fixe : animations réduites, le texte ne défile pas
        ctx2, tv2 = open_tv(b, tok['token'], w=1366, h=768, reduced=True)
        ctxs.append(ctx2)
        assert api(pN, 'POST', B() + '/regie', {'action': 'opening'})['status'] == 200
        tv2.wait_for_selector('.cin-tv-m[data-cin-moment="opening"].cin-tv-fixed', timeout=10000)
        anim = tv2.evaluate("getComputedStyle(document.querySelector('.cin-tv-crawlin')).animationName")
        assert anim == 'none', anim
        snap(tv2, 'ouverture_fixe_1366')
        # échap passe le moment
        tv2.keyboard.press('Escape')
        tv2.wait_for_selector('.cin-tv-m[data-cin-moment="opening"]', state='detached', timeout=3000)
        api(pN, 'POST', f"{B()}/sessions/{s2['id']}/end", {})
        for p, label in ((tv, 'tv'), (tv2, 'tv2')):
            clean(p); assert_clean(p, label)
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        for c in ctxs:
            c.close()
        for c, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien'), (cS, pS, 'sarah')):
            clean(p); assert_clean(p, label)
            c.close()


# ------------------------------------------------------------------------------------------------ 2
@test('écran cinéma · combat : intro à l’écran sans la créature cachée, bascule des joueurs, bannière du tour', real=True)
def t_combat(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien', reduced=False)
    cS, pS = open_as(b, 'sarah', w=1366, h=900, lang='en', reduced=False)
    reset(pN)
    tok = None
    ctx = None
    try:
        api(pN, 'POST', B() + '/sessions', {'title': 'Soirée du pont'})
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Combat'})['body']
        ctx, tv = open_tv(b, tok['token'])
        # l'ouverture de la soirée passe d'abord (elle n'est pas le sujet ici)
        if tv.locator('.cin-tv-m').count():
            tv.keyboard.press('Escape'); settle(tv, 500)
        for p in (pJ, pS):
            if p.locator('.cin-op').count():
                p.click('[data-cin-op-skip]'); settle(p, 300)
        view(pJ, 'combat')
        view(pS, 'dashboard')
        c = api(pN, 'POST', B() + '/combats', {'name': 'Le pont de corde', 'combatants': [
            {'kind': 'npc', 'name': 'Goblin 1', 'init': 14, 'hp': 9173}, {'kind': 'npc', 'name': 'Goblin 2', 'init': 9, 'hp': 7},
            {'kind': 'npc', 'name': 'SECRET-LOUP', 'init': 30, 'hp': 11, 'hidden': True}]})['body']
        moment(tv, 'intro')
        cards = tv.locator('.cin-tv-card').all_inner_texts()
        assert any('Goblin 1' in x for x in cards) and not any('SECRET' in x for x in cards), cards
        tv.wait_for_timeout(1400)
        snap(tv, 'combat_intro_1920')
        no_secret(tv, 'intro')
        # PV cachés : ni à l'écran, ni dans ce que reçoit l'écran (seulement l'état « blessé », jamais un nombre)
        assert '9173' not in tv.inner_text('body')
        st = api(tv, 'GET', f"/api/display/{tok['token']}")['body']
        assert st['combat'] and all('hp' not in x and 'maxHp' not in x for x in st['combat']['order']), st['combat']['order']
        assert 'SECRET' not in str(st['combat']), st['combat']
        # écrans des joueurs : teinte et cadre de combat, battement
        pJ.wait_for_function("document.documentElement.classList.contains('cin-combat')", timeout=8000)
        pS.wait_for_function("document.documentElement.classList.contains('cin-combat')", timeout=8000)
        settle(pJ, 300)
        snap(pJ, 'combat_bascule_390')
        snap(pS, 'combat_bascule_1366')
        # le tour passe : bannière
        api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
        settle(tv, 300)
        api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
        moment(tv, 'turn', timeout=15000)
        assert 'Au tour de' in tv.inner_text('.cin-tv-banner')
        snap(tv, 'combat_tour_1920')
        assert tv.evaluate("document.querySelector('.tv').classList.contains('cin-tv-fight')")
        no_secret(tv, 'tour')
        api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'end', 'args': {}})
        pJ.wait_for_function("!document.documentElement.classList.contains('cin-combat')", timeout=8000)
        clean(tv); assert_clean(tv, 'tv')
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        if ctx:
            ctx.close()
        for c_, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien'), (cS, pS, 'sarah')):
            clean(p); assert_clean(p, label)
            c_.close()


# ------------------------------------------------------------------------------------------------ 3
@test('écran cinéma · régie du MJ : écran noir, minuteur, PNJ qui parle, file (non publiée : refusée), parchemin, miniature', real=True)
def t_regie(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='fr')
    reset(pN)
    tok = None
    ctx = None
    try:
        api(pN, 'POST', B() + '/sessions', {'title': 'Soirée de la régie'})
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Régie'})['body']
        ctx, tv = open_tv(b, tok['token'])
        if tv.locator('.cin-tv-m').count():
            tv.keyboard.press('Escape'); settle(tv, 500)
        if pN.locator('.cin-op').count():
            pN.click('[data-cin-op-skip]'); settle(pN, 300)
        view(pN, 'ecran-mj')
        pN.wait_for_selector('.mj-p-regie [data-a="rg-black"]', timeout=10000)
        no_overflow(pN, 'écran du MJ avec la régie 1366')
        pN.locator('.mj-p-regie').scroll_into_view_if_needed()
        # écran noir, d'un geste (annulable)
        pN.click('.mj-p-regie [data-a="rg-black"]')
        tv.wait_for_selector('.cin-tv-black:not([hidden])', timeout=8000)
        pN.click('.mj-p-regie [data-a="rg-black"]')
        tv.wait_for_selector('.cin-tv-black[hidden]', state='attached', timeout=8000)
        # minuteur affiché
        pN.fill('#rg-tmin', '2'); pN.fill('#rg-tlbl', 'Avant l’effondrement')
        pN.click('form[data-form="rg-timer"] button[type="submit"]')
        tv.wait_for_selector('.cin-tv-timer', timeout=8000)
        tv.wait_for_function("/[12]:[0-5][0-9]/.test(document.querySelector('.cin-tv-timer').innerText)", timeout=4000)
        assert 'effondrement' in tv.inner_text('.cin-tv-timer')
        # PNJ qui parle : nom saisi, réplique tapée
        pN.fill('form[data-form="rg-npc"] [name="name"]', 'La voix du puits')
        pN.fill('form[data-form="rg-npc"] [name="line"]', 'Qui ose troubler mon sommeil ?')
        pN.click('form[data-form="rg-npc"] button[value="say"]')
        tv.wait_for_selector('.cin-tv-npc', timeout=8000)
        tv.wait_for_function("document.querySelector('[data-cin-line]')?.textContent === 'Qui ose troubler mon sommeil ?'", timeout=6000)
        assert 'La voix du puits' in tv.inner_text('.cin-tv-npc')
        # niveau de la voix : refusé tant que le MJ ne le partage pas, puis le portrait s'anime
        assert api(pN, 'POST', B() + '/regie/voix', {'level': 0.8})['body']['ok'] is False
        pN.check('.mj-p-regie input[data-a="rg-auto"][data-k="voice"]')
        settle(pN, 600)
        tv.wait_for_selector('.cin-tv-npc.cin-tv-voiced', timeout=8000)
        api(pN, 'POST', B() + '/regie/voix', {'level': 0.8})
        tv.wait_for_function("parseFloat(document.querySelector('.cin-tv-npc').style.getPropertyValue('--cin-voix')) > 0.5", timeout=4000)
        snap(tv, 'regie_pnj_1920')
        pN.click('.mj-p-regie [data-a="rg-quiet"]')
        tv.wait_for_selector('.cin-tv-npc', state='detached', timeout=6000)
        # file : une fiche pas encore publiée reste en file (409), rien ne sort à l'écran
        sec = api(pN, 'POST', B() + '/entries', {'type': 'npc', 'title': 'SECRET-PNJ', 'body': 'SECRET-PNJ', 'visibility': 'gm'})['body']
        pub = api(pN, 'POST', B() + '/entries', {'type': 'npc', 'title': 'Maîtresse des clés', 'body': 'Elle garde la tour.', 'visibility': 'group'})['body']
        pN.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/entries')", CID['id'])
        settle(pN, 800)
        pN.select_option('#rg-qwhat', f"reveal:{sec['id']}")
        pN.click('form[data-form="rg-qadd"] button[type="submit"]')
        pN.wait_for_selector('.cin-rg-queue li', timeout=6000)
        pN.click('.cin-rg-queue li [data-a="rg-next"]')
        pN.wait_for_selector('.toast.warn', timeout=6000)
        assert pN.locator('.cin-rg-queue li').count() == 1
        no_secret(tv, 'file non publiée')
        pN.click('.cin-rg-queue li [data-a="rg-qdel"]')
        settle(pN, 500)
        pN.select_option('#rg-qwhat', f"reveal:{pub['id']}")
        pN.click('form[data-form="rg-qadd"] button[type="submit"]')
        pN.wait_for_selector('.cin-rg-queue li', timeout=6000)
        snap(pN, 'regie_panneau_1366')
        pN.click('.cin-rg-queue li [data-a="rg-next"]')
        # 4.0 (immersion-scenes) : un PNJ, un lieu ou un document montré arrive en grand, posé sur la table, à la place du
        # parchemin (une carte révélée garde le sien)
        tv.wait_for_selector('.tv-rev .dg-doc', timeout=12000)
        tv.wait_for_timeout(1100)
        assert 'Maîtresse des clés' in tv.inner_text('.tv-rev .dg-doc')
        assert tv.locator('.cin-tv-m[data-cin-moment="reveal"]').count() == 0
        snap(tv, 'regie_parchemin_1920')
        # miniature en direct : l'écran de table lui-même, dans un cadre
        pN.click('.mj-p-regie [data-a="rg-mini"]')
        pN.wait_for_selector('.cin-rg-mini iframe', timeout=6000)
        fr = pN.frame_locator('.cin-rg-mini iframe')
        fr.locator('.tv[data-key="tv"]').wait_for(timeout=15000)
        settle(pN, 1500)
        assert 'SECRET' not in fr.locator('body').inner_text()
        pN.locator('.mj-p-regie').scroll_into_view_if_needed()
        snap(pN, 'regie_miniature_1366')
        pN.click('.mj-p-regie [data-a="rg-mini"]')
        no_secret(tv, 'régie')
        clean(tv); assert_clean(tv, 'tv')
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        if ctx:
            ctx.close()
        clean(pN); assert_clean(pN, 'noah')
        cN.close()


# ------------------------------------------------------------------------------------------------ 4
@test('écran cinéma · écran d’attente (citation du soir, trois thèmes) et ambiance qui part toute seule', real=True)
def t_wait(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='fr')
    reset(pN)
    tok = None
    ctx = None
    try:
        # carte de région publiée avant la soirée (publiée pendant, elle serait « révélée » et prendrait l'écran)
        reg = api(pN, 'POST', B() + '/entries', {'type': 'map', 'title': 'Vallée des Brumes', 'visibility': 'group', 'data': {
            'image': art(pN, 'region', 'vallee'), 'width': 1280, 'height': 800,
            'grid': {'kind': 'hex', 'cols': 10, 'rows': 8, 'cell': 60, 'orient': 'flat', 'ox': 0, 'oy': 0, 'cells': 'p20f20h20m10s10', 'feat': 'a' * 80, 'pal': 'terrain'}}})['body']
        r = api(pN, 'POST', f"{B()}/entries/{reg['id']}/region", {'op': 'settings', 'on': True})
        assert r['status'] == 200, r
        api(pN, 'POST', B() + '/sessions', {'title': 'Soirée d’attente'})
        api(pN, 'POST', B() + '/entries', {'type': 'quote', 'title': 'Citation', 'body': 'On ne traverse pas deux fois le même gué.', 'visibility': 'group'})
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Attente'})['body']
        ctx, tv = open_tv(b, tok['token'])
        if tv.locator('.cin-tv-m').count():
            tv.keyboard.press('Escape'); settle(tv, 500)
        tv.wait_for_selector('.cin-tv-wait', timeout=8000)
        assert 'gué' in tv.inner_text('.cin-tv-wait') and 'Vallée des Brumes' in tv.inner_text('.cin-tv-wait')
        tv.wait_for_function("document.querySelector('.cin-tv-par1')?.complete && document.querySelector('.cin-tv-par1').naturalWidth > 0", timeout=6000)
        box = tv.evaluate("(() => { const r = document.querySelector('.cin-tv-wait').getBoundingClientRect(); return [r.width, innerWidth]; })()")
        assert box[0] > box[1] * 0.8, f'écran d’attente sur toute la largeur : {box}'
        for theme in ('registre', 'forge', 'feerique'):
            tv.evaluate("(t) => window.__GDG.theme.apply(t)", theme)
            settle(tv, 600)
            no_overflow(tv, f'attente {theme}')
            snap(tv, f'attente_{theme}_1920')
        # réglages de l'ambiance : déclencheur à l'ouverture ou au combat
        if pN.locator('.cin-op').count():
            pN.click('[data-cin-op-skip]'); settle(pN, 300)
        view(pN, 'ambiance')
        btn = pN.locator('[data-a="amb-new"], [data-a="amb-add"]').first
        if btn.count():
            btn.click()
            pN.wait_for_selector('#amb-trigger', timeout=6000)
            opts = pN.eval_on_selector_all('#amb-trigger option', '(o) => o.map((x) => x.value)')
            assert opts == ['', 'opening', 'combat'], opts
            snap(pN, 'ambiance_declencheur_1366')
            pN.keyboard.press('Escape')
        clean(tv); assert_clean(tv, 'tv')
    finally:
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        if ctx:
            ctx.close()
        clean(pN); assert_clean(pN, 'noah')
        cN.close()


WAV_JS = """async ([name]) => {
  const rate = 8000, n = rate * 2, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(6000 * Math.sin(2 * Math.PI * 220 * i / rate)), true);
  const fd = new FormData(); fd.append('file', new Blob([buf], { type: 'audio/wav' }), name + '.wav'); fd.append('name', name);
  const cid = location.hash.split('/')[2];
  const r = await fetch('/api/campaigns/' + cid + '/ambiance/files', { method: 'POST', credentials: 'same-origin', headers: { 'X-Grimoire': '1' }, body: fd });
  return { status: r.status, body: await r.json() };
}"""


def wav(p, name):
    """Petit fichier WAV (sinus) fabriqué dans le navigateur et envoyé comme fichier audio du MJ : aucun son téléchargé."""
    r = p.evaluate(WAV_JS, [name])
    assert r['status'] == 201, r
    return r['body']['id']


def live_amb(p):
    return api(p, 'GET', B() + '/ambiance/live')['body']


def wait_amb(p, pred, label, timeout=8.0):
    import time
    end = time.time() + timeout
    cur = live_amb(p)
    while time.time() < end:
        if pred(cur):
            return cur
        p.wait_for_timeout(250)
        cur = live_amb(p)
    raise AssertionError(f'{label} : {cur}')


# ------------------------------------------------------------------------------------------------ 5
@test('écran cinéma · ambiance rattachée à une scène : part toute seule en fondu au passage à la scène, le MJ garde la main', real=True)
def t_scene_ambiance(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='fr')
    reset(pN)
    tok = None
    ctx = None
    try:
        api(pN, 'POST', B() + '/ambiance/live', {'action': 'stop'})
        f = wav(pN, 'brume-du-gue')
        amb = api(pN, 'POST', B() + '/ambiance/items', {'name': 'Brume du gué', 'tracks': [{'asset': f, 'role': 'bed', 'vol': 60, 'loop': True, 'fadeIn': 0, 'fadeOut': 0}]})
        assert amb['status'] == 201, amb
        amb = amb['body']
        plan = api(pN, 'POST', B() + '/scenes', {'title': 'Plan du gué', 'scenes': [{'title': 'Sur la route'}, {'title': 'Au gué'}, {'title': 'Sur l’autre rive'}]})['body']
        # éditeur de scène : l'ambiance se choisit dans la deuxième et la troisième scène
        if pN.locator('.cin-op').count():
            pN.click('[data-cin-op-skip]'); settle(pN, 300)
        for n in (2, 3):
            view(pN, f"scenes/{plan['id']}")
            pN.wait_for_selector('.sc-list > [data-w]', timeout=8000); settle(pN, 300)
            pN.click(f'.sc-list > [data-w]:nth-child({n}) [data-a="sc-edit"]')
            pN.wait_for_selector('dialog[open] #sc-f-amb', timeout=6000); settle(pN, 300)
            pN.select_option('dialog[open] #sc-f-amb', amb['id'])
            if n == 2:
                pN.locator('dialog[open] #sc-f-amb').scroll_into_view_if_needed(); settle(pN, 200)
                no_overflow(pN, 'éditeur de scène')
                snap(pN, 'scene_ambiance_1366')
            pN.click('dialog[open] [data-ok]')
            pN.wait_for_selector('dialog[open]', state='detached', timeout=8000); settle(pN, 400)
        got = api(pN, 'GET', f"{B()}/scenes/{plan['id']}")['body']
        assert [(x['ambiance'] or {}).get('id') for x in got['scenes']] == [None, amb['id'], amb['id']], got['scenes']
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Ambiance'})['body']
        ctx, tv = open_tv(b, tok['token'])
        api(pN, 'POST', B() + '/sessions', {'title': 'Soirée du gué'})
        # l'ouverture de la soirée passe d'abord (elle n'est pas le sujet ici)
        try:
            pN.wait_for_selector('.cin-op', timeout=4000); pN.click('[data-cin-op-skip]'); settle(pN, 300)
        except Exception:  # noqa: BLE001
            pass
        if tv.locator('.cin-tv-m').count():
            tv.keyboard.press('Escape'); settle(tv, 500)
        # première scène : pas d'ambiance rattachée, rien ne part
        r = api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'next'})
        assert r['status'] == 200 and r['body']['current'] == got['scenes'][0]['id'], r
        settle(pN, 600)
        assert live_amb(pN)['current'] is None
        # scène suivante : son ambiance part toute seule, en fondu (jamais de coupure nette)
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'next'})
        cur = wait_amb(pN, lambda s: (s.get('current') or {}).get('id') == amb['id'], 'ambiance de la scène')
        assert (cur.get('auto') or {}).get('reason') == 'scene', cur
        audio = api(tv, 'GET', f"/api/display/{tok['token']}/audio")['body']
        assert audio['bed'] and all(t['fadeIn'] >= 2 and t['fadeOut'] >= 3 for t in audio['bed']['tracks']), audio
        # la régie le dit
        view(pN, 'ecran-mj')
        pN.wait_for_selector('.mj-p-regie [data-key="rg-amb"]', timeout=10000)
        assert 'Brume du gué' in pN.inner_text('.mj-p-regie [data-key="rg-amb"]')
        pN.locator('.mj-p-regie [data-key="rg-auto"]').scroll_into_view_if_needed()
        settle(pN, 300)
        snap(pN, 'regie_ambiance_1366')
        # le MJ reprend la main : un geste sur l'ambiance efface la marque de l'automatique
        api(pN, 'POST', B() + '/ambiance/live', {'action': 'stop'})
        wait_amb(pN, lambda s: s.get('current') is None and not s.get('auto'), 'ambiance arrêtée par le MJ')
        # automatique coupé dans la régie : la scène suivante ne lance rien
        pN.uncheck('.mj-p-regie input[data-a="rg-auto"][data-k="ambiance"]')
        pN.wait_for_function("() => window.__GDG.store.get('/api/campaigns/' + location.hash.split('/')[2] + '/regie')?.auto?.ambiance === false", timeout=6000)
        api(pN, 'POST', f"{B()}/scenes/{plan['id']}/ops", {'op': 'next'})
        settle(pN, 1000)
        assert live_amb(pN)['current'] is None
        pN.check('.mj-p-regie input[data-a="rg-auto"][data-k="ambiance"]')
        settle(pN, 500)
        clean(tv); assert_clean(tv, 'tv')
    finally:
        api(pN, 'POST', B() + '/ambiance/live', {'action': 'stop'})
        api(pN, 'POST', B() + '/regie', {'action': 'auto', 'ambiance': True})
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        if ctx:
            ctx.close()
        clean(pN); assert_clean(pN, 'noah')
        cN.close()


# ------------------------------------------------------------------------------------------------ 6
@test('écran cinéma · générique de fin : titre de la soirée et distinctions à l’écran, rien de privé ; rejoué depuis la régie', real=True)
def t_credits(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='fr')
    cJ, pJ = open_as(b, 'julien')
    reset(pN)
    tok = None
    ctxs = []
    sid = None
    tobin = None
    try:
        tobin = next(c for c in api(pJ, 'GET', B() + '/characters')['body']['items'] if c['mine'] and c['name'].startswith('Tobin'))
        share0 = tobin.get('shareGroup') or 'status'
        api(pJ, 'PATCH', f"{B()}/characters/{tobin['id']}", {'shareGroup': 'full'})
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Générique'})['body']
        sid = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée du pont de corde'})['body']['id']
        api(pJ, 'POST', f"{B()}/sessions/{sid}/join", {'characterId': tobin['id']})
        roll = lambda body: api(pJ, 'POST', B() + '/dice', {'visibility': 'group', 'characterId': tobin['id'], **body})  # noqa: E731
        roll({'expr': '1d20+7', 'given': [20], 'label': 'Attack: Dagger', 'kind': 'attack'})
        roll({'expr': '1d20+7', 'given': [1], 'label': 'Stealth'})
        roll({'expr': '2d6+4', 'dice': [6, 5], 'label': 'Damage: Dagger'})
        roll({'expr': '1d20', 'given': [20], 'label': 'SECRET-PRIVATE-ROLL', 'visibility': 'private'})
        api(pJ, 'POST', f"{B()}/sessions/{sid}/feed", {'body': 'On ne jette pas un gobelin du haut d’un pont !', 'kind': 'quote', 'data': {'author': 'Tobin'}})
        api(pJ, 'POST', f"{B()}/sessions/{sid}/feed", {'body': 'SECRET-QUOTE', 'kind': 'quote', 'visibility': 'private'})
        api(pN, 'POST', f"{B()}/sessions/{sid}/end", {})
        # écran ouvert après la soirée (le premier état vu ne joue rien), puis le MJ envoie le bilan à l'écran
        ctx, tv = open_tv(b, tok['token'])
        ctxs.append(ctx)
        r = api(pN, 'PUT', f"{B()}/sessions/{sid}/recap", {'tv': True})
        assert r['status'] == 200, r
        moment(tv, 'credits', timeout=15000)
        # les cartes des jets récents attendent sous le générique (elles le couvraient)
        vis = tv.evaluate("(() => { const l = document.querySelector('.tvd-layer'); return l ? getComputedStyle(l).visibility : 'absent'; })()")
        assert vis in ('hidden', 'absent'), vis
        txt = tv.inner_text('#cin-tv')
        assert 'Soirée du pont de corde' in txt, txt
        assert tv.locator('.cin-tv-roll li').count() >= 1, txt
        assert 'SECRET' not in txt, txt
        live = tv.inner_text('[data-cin-live]')
        assert 'Soirée du pont de corde' in live, live
        tv.wait_for_timeout(1800)
        snap(tv, 'generique_1920')
        no_secret(tv, 'générique')
        tv.keyboard.press('Escape')
        tv.wait_for_selector('.cin-tv-m[data-cin-moment="credits"]', state='detached', timeout=4000)
        # rejoué depuis la régie, moins d'une minute après : la version courte (un seul grand moment par minute)
        assert api(pN, 'POST', B() + '/regie', {'action': 'credits'})['status'] == 200
        tv.wait_for_selector('.cin-tv-m[data-cin-moment="credits"]', timeout=10000)
        assert tv.locator('.cin-tv-m[data-cin-moment="credits"] .cin-tv-roll li').count() == 0
        tv.wait_for_selector('.cin-tv-m[data-cin-moment="credits"]', state='detached', timeout=6000)
        clean(tv); assert_clean(tv, 'tv')
        api(pJ, 'PATCH', f"{B()}/characters/{tobin['id']}", {'shareGroup': share0})
    finally:
        if sid:
            api(pN, 'PUT', f"{B()}/sessions/{sid}/recap", {'tv': False})
        if tok:
            api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
        reset(pN)
        for c in ctxs:
            c.close()
        for c, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien')):
            clean(p); assert_clean(p, label)
            c.close()
