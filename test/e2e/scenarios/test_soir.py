# -*- coding: utf-8 -*-
"""Chantier F (2.0) « Soirée » (vrai serveur : run.py --real). julien (joueur, téléphone 390, français), noah (MJ, PC 1366,
anglais : aucun mot français du chantier à l'écran), remy (joueur) pour les notifications retenues.
1. Accueil selon le moment : « Avant la soirée » sans session ; pendant une session, le mode Soirée (fil commun, « Mon
   tour » replié hors combat, écran allumé, tableau de bord à un toucher) ; « Je suis là ».
2. Gestes du MJ : « Lancez l'initiative » → bandeau sur le téléphone, « J'ai lancé : __ » (dés physiques) → inscrit
   avec le bon total ; « Pause » → bandeau et notifications retenues ; « Reprise ».
3. « Mon tour » en combat : cases, actions du SRD avec la phrase à dire, action bonus de la fiche, « Fin de mon tour »,
   début du tour suivant (réaction rendue, effets qui avancent), attaque aux dés physiques (20 naturel : critique),
   bilan du joueur et du MJ (XP SRD des vaincus).
4. Écran de table : jeton du MJ, sans créature cachée, temps réel, ambiance de nuit, lien invalide.
5. Captures 390/1366, FR/EN, thèmes Registre, Registre de nuit et thème de personnage (/tmp/ws-f-shots aussi)."""
import json, os, re, shutil, subprocess, tempfile
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, ROOT, CFG, PASSWORD

CID = {}
OUT = os.path.join(tempfile.gettempdir(), 'ws-f-shots')
os.makedirs(OUT, exist_ok=True)
_WORDS = []


def snap(p, name, full=False):
    path = shot(p, 'soir_' + name, full_page=full)
    try:
        shutil.copy(path, os.path.join(OUT, 'soir_' + name + '.png'))
    except OSError:
        pass


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang)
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


def view(p, name):
    go(p, f"#/c/{CID['id']}/{name}")
    settle(p, 600)


def B():
    return f"/api/campaigns/{CID['id']}"


def tobin(p):
    return next(c for c in api(p, 'GET', B() + '/characters')['body']['items'] if c['mine'] and c['name'].startswith('Tobin'))


def reset(p):
    for s in api(p, 'GET', B() + '/sessions/live')['body']['items']:
        api(p, 'POST', f"{B()}/sessions/{s['id']}/end", {})
    cur = api(p, 'GET', B() + '/combat')['body']['current']
    if cur:
        api(p, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})


def reset_tobin(pJ):
    """Tobin à 35 PV, sans suivi de combat ni effet, dés de l'appli (préférence du compte)."""
    t = tobin(pJ)
    C = f"{B()}/characters/{t['id']}"
    s = t['sheet']
    if (s.get('combat') or {}).get('active'):
        api(pJ, 'POST', C + '/actions', {'action': 'combatEnd', 'args': {'recover': False}})
    for ef in s.get('effects') or []:
        api(pJ, 'POST', C + '/actions', {'action': 'effectRemove', 'args': {'id': ef['id']}})
    for c in s.get('conditions') or []:
        api(pJ, 'POST', C + '/actions', {'action': 'condition', 'args': {'id': c['id'], 'on': False}})
    api(pJ, 'POST', C + '/actions', {'action': 'setHp', 'args': {'value': 35}})
    pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': 'app'})
    pJ.evaluate("([c, id]) => window.__GDG.prefs.setCampaignPrefs(c, { activeCharacter: id })", [CID['id'], t['id']])
    pJ.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", CID['id'])
    settle(pJ, 500)
    return t['id']


def french_words():
    """Mots propres au dictionnaire français du chantier F (jamais dans l'anglais)."""
    if _WORDS:
        return _WORDS
    words = lambda s: set(w for w in re.findall(r"[A-Za-zÀ-ÿœ’']+", re.sub(r'\{\w+\}', ' ', s)) if len(w) >= 5)  # noqa: E731
    out = subprocess.run(['node', '-e', "import('./web/src/i18n/parts/soir.js').then((m) => console.log(JSON.stringify(m.default)))"], cwd=ROOT, capture_output=True, text=True, check=True)
    d = json.loads(out.stdout)
    # textes au pluriel ({ one, other }, QA joueur J-22) : tous leurs mots comptent
    flat = lambda v: ' '.join(v.values()) if isinstance(v, dict) else str(v)  # noqa: E731
    en = set(w.lower() for v in d['en'].values() for w in words(flat(v)))
    _WORDS.extend(sorted(w for w in set(w for v in d['fr'].values() for w in words(flat(v))) if w.lower() not in en and w.lower() not in ('round', 'rounds', 'combat')))
    return _WORDS


def french_left(p, scope='#view, #top'):
    # 4.0 premium : .couv-m, texte écrit par les membres sur l'accueil (titre de la session dans le panneau givré), une
    # donnée dans sa langue, comme .prose (convention de _couverture.js, déjà écartée par test_couverture_livre.py)
    txt = p.evaluate("""(scope) => { let out = ''; for (const r of document.querySelectorAll(scope)) { const b = r.cloneNode(true);
      b.querySelectorAll('.prose, textarea, input, .so-fi, .list .s, .hud-name, .couv-m').forEach((e) => e.remove()); out += ' ' + (b.innerText || b.textContent); } return out; }""", scope)
    return [w for w in french_words() if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


# ------------------------------------------------------------------------------------------------ 1
@test('soirée F · accueil selon le moment, mode Soirée (fil, « Mon tour » replié, écran allumé), tableau de bord à un toucher', real=True)
def t_mode(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset(pN)
    cJ, pJ = open_as(b, 'julien')
    try:
        reset_tobin(pJ)
        view(pJ, 'dashboard')
        pJ.wait_for_selector('[data-key="sv-moment"]', timeout=8000)
        txt = pJ.inner_text('[data-key="sv-moment"]')
        assert 'Après la session' in txt or 'Avant la session' in txt, txt  # 3.0 (UX12) : glossaire
        snap(pJ, 'moment_390_fr')
        # la soirée commence : le mode Soirée remplace le tableau de bord
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée F'})['body']
        pJ.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/sessions')", CID['id'])
        # pas encore présent (West Marches : tout le monde ne joue pas) : le tableau de bord annonce la soirée
        pJ.wait_for_selector('[data-key="sv-moment"] [data-a="sv-join"]', timeout=8000)
        assert pJ.locator('.sv-mode').count() == 0
        pJ.click('[data-key="sv-moment"] [data-a="sv-join"]')
        pJ.wait_for_selector('.sv-mode', timeout=8000)
        live = api(pJ, 'GET', B() + '/sessions/live')['body']['items'][0]
        assert pJ.evaluate("() => window.__GDG.app.ctx().me.id") in live['data']['present']
        # fil commun depuis le mode Soirée (publié au groupe ; confirmation commune la première fois)
        pJ.fill('#sv-feed-in', 'Le pont craque sous nos pas')
        pJ.press('#sv-feed-in', 'Enter')
        if pJ.locator('dialog[open] [data-ok]').count():
            pJ.click('dialog[open] [data-ok]')
        pJ.wait_for_function("document.querySelector('[data-key=\"sv-feed\"]')?.innerText.includes('Le pont craque')", timeout=8000)
        # « Mon tour » hors combat : replié, s'ouvre, la phrase à dire d'une action du SRD
        assert pJ.locator('details.sv-turn:not([open])').count() == 1
        pJ.click('details.sv-turn summary')
        pJ.wait_for_selector('details.sv-turn[open] [data-a="sv-act"][data-id="dodge"]', timeout=5000)
        assert len(pJ.locator('details.sv-turn [data-a="sv-act"]').all()) == 12, '12 actions du SRD'
        pJ.click('details.sv-turn [data-a="sv-act"][data-id="dodge"]')
        pJ.wait_for_selector('.sv-say', timeout=5000)
        say = pJ.inner_text('.sv-say')
        assert 'Dodge' in say and 'Esquive' in say, say
        assert 'Cunning Action' in pJ.inner_text('details.sv-turn'), 'action bonus tirée de la fiche du roublard'
        assert pJ.locator('[data-a="sv-wake"]').count() == 1
        no_overflow(pJ, 'mode Soirée 390')
        snap(pJ, 'mode_390_fr', full=True)
        # le tableau de bord reste à un toucher, et le retour au mode Soirée aussi
        pJ.click('[data-a="sv-mode"][data-to="dash"]')
        pJ.wait_for_selector('[data-a="sv-mode"][data-to="soir"]', timeout=5000)
        pJ.click('[data-a="sv-mode"][data-to="soir"]')
        pJ.wait_for_selector('.sv-mode', timeout=5000)
        # MJ (anglais) : ses gestes, les personnages à la table, aucun mot français du chantier
        view(pN, 'dashboard')
        # le MJ garde son tableau de bord, ses gestes en tête ; le mode Soirée à un toucher
        pN.wait_for_selector('[data-key="sv-moment"] [data-a="sv-callinit"]', timeout=8000)
        assert pN.locator('[data-key="sv-moment"] [data-a="sv-pause"]').count() == 1
        pN.click('[data-key="sv-moment"] [data-a="sv-mode"][data-to="soir"]')
        pN.wait_for_selector('[data-key="sv-gm"]', timeout=8000)
        assert 'Tobin' in pN.inner_text('[data-key="sv-gm"]')
        assert not french_left(pN), french_left(pN)
        snap(pN, 'mode_gm_1366_en')
        clean(pJ); clean(pN)
        assert_clean(pJ, 'julien'); assert_clean(pN, 'noah')
    finally:
        reset(pN)
        cJ.close(); cN.close()


# ------------------------------------------------------------------------------------------------ 2
@test('soirée F · gestes du MJ : « Lancez l’initiative » (J’ai lancé : __), « Pause » avec notifications retenues, « Reprise »', real=True)
def t_gestures(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset(pN)
    cJ, pJ = open_as(b, 'julien')
    cR, pR = open_as(b, 'remy', w=1366, h=900)
    try:
        tid = reset_tobin(pJ)
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée F2'})['body']
        api(pJ, 'POST', f"{B()}/sessions/{s['id']}/join", {'characterId': tid})
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': 'physical'})
        api(pN, 'POST', B() + '/combats', {'name': 'Pont', 'combatants': [{'kind': 'npc', 'name': 'Goblin Warrior 1', 'init': 12, 'hp': 10, 'ac': 15, 'srd': {'id': 'goblin-warrior'}}]})
        view(pN, 'combat')
        pN.click('[data-a="sv-callinit"]')
        pJ.wait_for_selector('#top .sv-initbar', timeout=10000)
        assert 'Lancez l’initiative' in pJ.inner_text('#top .sv-initbar')
        snap(pJ, 'initcall_390_fr')
        pJ.click('#top .sv-initbar [data-a="sv-init-roll"]')
        pJ.wait_for_selector('dialog.sheet[open].sv-given input[name="g0"]', timeout=5000)
        snap(pJ, 'given_390_fr')
        pJ.fill('dialog.sheet[open] input[name="g0"]', '25')
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_function("document.querySelector('dialog.sheet[open] [data-err]')?.textContent.length > 0", timeout=3000)
        # 2.0 (QA J-30) : un 1 saisi avec la Chance halfeline → relance proposée (pas imposée), puis nouvelle saisie
        pJ.fill('dialog.sheet[open] input[name="g0"]', '1')
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_function("[...document.querySelectorAll('dialog.sheet[open]')].some((d) => d.textContent.includes('Chance halfeline'))", timeout=5000)
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_selector('dialog.sheet[open].sv-given input[name="g0"]', timeout=5000)
        pJ.fill('dialog.sheet[open] input[name="g0"]', '14')
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_function("!document.querySelector('#top .sv-initbar')", timeout=8000)
        cur = api(pJ, 'GET', B() + '/combat')['body']['current']
        me = next(x for x in cur['order'] if x.get('characterId') == tid)
        assert me['init'] >= 14, me
        assert tobin(pJ)['sheet']['combat']['active'] is True, 'le combat est suivi sur la fiche'
        # notifications non urgentes retenues pendant le jeu : la cloche ne les compte pas (mention de Rémy)
        q = f"/api/notifications?campaign={CID['id']}&limit=30"
        api(pJ, 'POST', '/api/notifications/read', {'ids': 'all'})
        rem_ent = api(pR, 'POST', B() + '/entries', {'type': 'note', 'title': 'Note de Rémy', 'body': '@julien regarde ça', 'visibility': 'group'})
        assert rem_ent['status'] in (200, 201)
        n = api(pJ, 'GET', q)['body']
        assert n['unread'] >= 1 and any(x['kind'] == 'mention' and not x['readAt'] for x in n['items']), n
        pJ.evaluate("() => window.__GDG.store.invalidate('/api/notifications')")
        view(pJ, 'dashboard')
        settle(pJ, 600)
        assert pJ.locator('#top .so-bell .so-badge').count() == 0, 'en jeu : la mention attend la pause'
        # pause : bandeau, notifications montrées
        view(pN, 'dashboard')
        pN.click('[data-key="sv-moment"] [data-a="sv-pause"]')
        pJ.wait_for_selector('#top .sv-pausebar', timeout=10000)
        pJ.wait_for_selector('#top .sv-pausebar [data-a="so-notif-open"]', timeout=8000)
        pJ.wait_for_selector('#top .so-bell .so-badge', timeout=8000)
        snap(pJ, 'pause_390_fr')
        pJ.click('#top .sv-pausebar [data-a="so-notif-open"]')
        pJ.wait_for_selector('dialog.sheet[open] .so-notifs', timeout=8000)
        assert 'Rémy' in pJ.inner_text('dialog.sheet[open]') or 'Remy' in pJ.inner_text('dialog.sheet[open]'), pJ.inner_text('dialog.sheet[open]')
        pJ.keyboard.press('Escape')
        settle(pJ, 300)
        assert pN.locator('#top .sv-pausebar [data-a="sv-pause"][data-on="0"]').count() == 1, 'le MJ a « Reprise » dans le bandeau'
        assert not french_left(pN), french_left(pN)
        pN.click('#top .sv-pausebar [data-a="sv-pause"]')
        pJ.wait_for_function("!document.querySelector('#top .sv-pausebar')", timeout=10000)
        live = api(pJ, 'GET', B() + '/sessions/live')['body']['items'][0]
        assert live['data']['pause'] is None and len(live['data']['pauses']) == 1
        # journal : l'appel du MJ, traduit
        view(pJ, 'combat')
        assert pJ.locator('.so-log').count() == 1
        clean(pJ); clean(pN); clean(pR)
        assert_clean(pJ, 'julien'); assert_clean(pN, 'noah')
        _ = q
    finally:
        reset_tobin(pJ)
        reset(pN)
        cJ.close(); cN.close(); cR.close()


# ------------------------------------------------------------------------------------------------ 3
@test('soirée F · « Mon tour » en combat : cases, actions, action bonus, fin de tour, tour suivant, attaque aux dés physiques, bilans', real=True)
def t_turn(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset(pN)
    cJ, pJ = open_as(b, 'julien')
    try:
        tid = reset_tobin(pJ)
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée F3'})['body']
        api(pJ, 'POST', f"{B()}/sessions/{s['id']}/join", {'characterId': tid})
        c = api(pN, 'POST', B() + '/combats', {'name': 'Grotte', 'combatants': [
            {'kind': 'npc', 'name': 'Goblin Warrior 1', 'init': 5, 'hp': 10, 'ac': 15, 'srd': {'id': 'goblin-warrior'}},
            {'kind': 'npc', 'name': 'Goblin Warrior 2', 'init': 5, 'hp': 10, 'ac': 15, 'srd': {'id': 'goblin-warrior'}},
            {'kind': 'npc', 'name': 'Wolf', 'init': 3, 'hp': 11, 'ac': 13, 'hidden': True}]})['body']
        view(pJ, 'combat')
        pJ.wait_for_selector('.so-joincb [data-a="cb-roll-join"]', timeout=8000)
        pJ.click('.so-joincb [data-a="cb-roll-join"]')
        pJ.wait_for_selector('.tb-me .sv-turn', timeout=10000)
        # Tobin (initiative la plus haute) joue d'abord : « C'est à toi »
        pJ.wait_for_selector('.tb-me .sv-turn.sv-mine', timeout=8000)
        rem = pJ.inner_text('.tb-me .sv-rems')
        assert 'Action bonus encore disponible' in rem and 'Réaction prête' in rem, rem
        pJ.click('.tb-me [data-a="sv-act"][data-id="dash"]')
        pJ.wait_for_selector('.tb-me .sv-row-action.on', timeout=8000)
        assert 'Pointe' in pJ.inner_text('.tb-me .sv-row-move'), 'Dash : la vitesse encore une fois'
        pJ.click('.tb-me [data-a="sv-box"][data-k="move"]')
        pJ.wait_for_selector('.tb-me .sv-row-move.on', timeout=8000)
        pJ.click('.tb-me .sv-row-bonus [data-a="sv-feat"] >> text=Cunning Action')
        pJ.wait_for_selector('.tb-me .sv-row-bonus.on', timeout=8000)
        assert 'Cunning Action' in pJ.inner_text('.tb-me .sv-say')
        turn = tobin(pJ)['sheet']['combat']['turn']
        assert turn.get('act.dash') and turn.get('move') and turn.get('bonus'), turn
        # effet en cours : Bless (SRD : 1 minute = 10 rounds)
        pJ.click('.tb-me [data-a="sv-fx-add"]')
        pJ.wait_for_selector('dialog.sheet[open] [data-sugg="bless"]', timeout=8000)
        pJ.click('dialog.sheet[open] [data-sugg="bless"]')
        assert pJ.input_value('dialog.sheet[open] #sv-fx-rounds') == '10'
        pJ.click('dialog.sheet[open] [data-save]')
        pJ.wait_for_function("document.querySelector('.tb-me .sv-fxl')?.innerText.includes('10 round')", timeout=8000)
        snap(pJ, 'myturn_390_fr', full=True)
        # attaque aux dés physiques : 20 naturel → critique, l'action Attaque n'est pas recochée (Dash déjà choisi)
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': 'physical'})
        settle(pJ, 300)
        pJ.click('.tb-me .tb-hit >> nth=0')
        pJ.wait_for_selector('dialog.sheet[open].sv-given input[name="g0"]', timeout=5000)
        pJ.fill('dialog.sheet[open] input[name="g0"]', '20')
        pJ.click('dialog.sheet[open] [data-ok]')
        pJ.wait_for_selector('.tb-me .tb-rollzone .roll.crit', timeout=8000)
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'dice': 'app'})
        # Fin de mon tour : les cases du tour se décochent, la réaction reste suivie
        pJ.click('.tb-me .sv-endrow [data-a="tb-end"]')
        pJ.wait_for_function("!document.querySelector('.tb-me .sv-turn.sv-mine')", timeout=8000)
        assert pJ.locator('.tb-me .sv-row-action.on').count() == 0 and pJ.locator('.tb-me [data-a="sv-box"][data-k="move"][disabled]').count() == 1
        # le MJ fait jouer les gobelins (et le loup caché) : début du tour suivant de Tobin
        cur = api(pN, 'GET', B() + '/combat')['body']['current']
        for _ in range(6):
            cur = api(pN, 'GET', B() + '/combat')['body']['current']
            if cur['turnId'] and next(x for x in cur['order'] if x['id'] == cur['turnId']).get('characterId') == tid:
                break
            api(pN, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'next', 'args': {}})
        pJ.wait_for_selector('.tb-me .sv-turn.sv-mine', timeout=10000)
        pJ.wait_for_function("(id) => { const c = window.__GDG.store.get('/api/campaigns/' + window.__GDG.app.ctx().cid + '/characters').items.find((x) => x.id === id); return c && c.sheet.combat.round === 2 && (c.sheet.effects || []).some((e) => /Bless/.test(e.name) && e.rounds === 9); }", arg=tid, timeout=20000)
        t2 = tobin(pJ)['sheet']
        assert t2['combat']['turn'] == {}, t2['combat']['turn']
        assert next(e for e in t2['effects'] if 'Bless' in e['name'])['rounds'] == 9, 'la durée avance au début du tour'
        # le MJ voit l'ordre sans « Mon tour » ; « Lancez l'initiative » est sur la carte du tour
        view(pN, 'combat')
        assert pN.locator('[data-a="sv-callinit"]').count() >= 1
        snap(pN, 'combat_gm_1366_en')
        assert not french_left(pN), french_left(pN)
        # fin du combat : bilan du MJ (XP SRD des vaincus, pour information), puis celui du joueur
        g1 = next(x for x in cur['order'] if x['name'] == 'Goblin Warrior 1')
        api(pN, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'update', 'args': {'id': g1['id'], 'damage': 10}})
        settle(pN, 600)
        pN.click('[data-a="cb-end"]')
        pN.wait_for_selector('dialog[open] [data-ok]', timeout=5000)
        pN.click('dialog[open] [data-ok]')
        pN.wait_for_selector('dialog.sheet[open] .sv-xp', timeout=8000)
        settle(pN, 300)
        assert '50 XP' in pN.inner_text('dialog.sheet[open]:has(.sv-xp)'), pN.inner_text('dialog.sheet[open]:has(.sv-xp)')
        snap(pN, 'gm_bilan_1366_en')
        pN.click('dialog.sheet[open]:has(.sv-xp) [data-close]')
        view(pJ, 'dashboard')
        pJ.wait_for_selector('[data-a="sv-bilan"]', timeout=10000)
        pJ.click('[data-a="sv-bilan"]')
        pJ.wait_for_selector('dialog.sheet[open] .sv-bilan', timeout=8000)
        settle(pJ, 300)
        txt = pJ.inner_text('dialog.sheet[open] .sv-bilan')
        assert 'Tours joués' in txt and 'Pointe' in txt, txt
        snap(pJ, 'bilan_390_fr')
        assert tobin(pJ)['sheet']['combat']['active'] is False
        clean(pJ); clean(pN)
        assert_clean(pJ, 'julien'); assert_clean(pN, 'noah')
    finally:
        reset_tobin(pJ)
        reset(pN)
        cJ.close(); cN.close()


# ------------------------------------------------------------------------------------------------ 4
@test('soirée F · écran de table : jeton du MJ, sans créature cachée, temps réel, nuit, lien invalide (FR et EN)', real=True)
def t_tv(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset(pN)
    try:
        api(pN, 'POST', B() + '/sessions', {'title': 'Soirée TV'})
        c = api(pN, 'POST', B() + '/combats', {'name': 'Bridge', 'combatants': [
            {'kind': 'npc', 'name': 'Goblin 1', 'init': 12, 'hp': 7}, {'kind': 'npc', 'name': 'SECRET-LOUP', 'init': 30, 'hp': 11, 'hidden': True}]})['body']
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Salon'})['body']
        for lang, w, h in (('fr', 1366, 768), ('en', 1920, 1080)):
            ctx, tv = new_page(b, w=w, h=h, real=True, lang=lang, hash='#/tv/' + tok['token'])
            tv.wait_for_selector('.tv-turn', timeout=10000)
            txt = tv.inner_text('.tv')
            assert 'SECRET-LOUP' not in txt and 'Goblin 1' in txt, txt
            assert ('Au tour de' if lang == 'fr' else '’s turn') in txt or 'Lancez' in txt or 'Roll initiative' in txt or ('attente' in txt if lang == 'fr' else 'Waiting' in txt), txt
            fs = tv.evaluate("parseFloat(getComputedStyle(document.querySelector('.tv-big')).fontSize)")
            assert fs >= 40, f'lisible à 3 m : {fs}px'
            snap(tv, f'tv_{w}_{lang}')
            if lang == 'fr':
                # temps réel : le MJ ajoute un combattant visible
                api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'add', 'args': {'combatants': [{'kind': 'npc', 'name': 'Goblin 2', 'init': 8, 'hp': 7}]}})
                tv.wait_for_function("document.querySelector('.tv-order')?.innerText.includes('Goblin 2')", timeout=10000)
                tv.click('[data-a="ambient-toggle"]')
                settle(tv, 300)
                assert tv.evaluate("document.documentElement.dataset.ambient") == 'night'
                snap(tv, 'tv_night_1366_fr')
                tv.click('[data-a="ambient-toggle"]')
            clean(tv)
            assert_clean(tv, 'tv')
            ctx.close()
        ctx, tv = new_page(b, w=1366, h=768, real=True, hash='#/tv/' + 'x' * 32)
        # la page « chargement » porte aussi .tv : on attend la réponse du serveur (lien refusé)
        tv.wait_for_selector('.tv[data-key="tv-bad"]', timeout=8000)
        assert 'plus valable' in tv.inner_text('.tv')
        ctx.close()
        api(pN, 'DELETE', f"{B()}/display-tokens/{tok['ref']}")
    finally:
        reset(pN)
        cN.close()


# ------------------------------------------------------------------------------------------------ 5
@test('soirée F · captures 390/1366, FR/EN, thèmes Registre, Registre de nuit et thème de personnage', real=True)
def t_shots(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset(pN)
    try:
        s = api(pN, 'POST', B() + '/sessions', {'title': 'Soirée captures'})['body']
        api(pN, 'POST', B() + '/combats', {'name': 'Bridge', 'combatants': [{'kind': 'npc', 'name': 'Goblin Warrior 1', 'init': 12, 'hp': 10, 'srd': {'id': 'goblin-warrior'}}]})
        for user, lang in (('julien', 'fr'), ('remy', 'fr'), ('sarah', 'en'), ('noah', 'en')):
            for w, h in ((390, 844), (1366, 900)):
                ctx, p = open_as(b, user, w=w, h=h, lang=lang)
                me = p.evaluate("() => window.__GDG.app.ctx().me.id")
                ch = next((c for c in api(p, 'GET', B() + '/characters')['body']['items'] if c['mine']), None)
                if user != 'noah':
                    api(p, 'POST', f"{B()}/sessions/{s['id']}/join", {'characterId': ch['id']} if ch else {})
                themes = ('registre', 'registre-nuit', {'julien': 'tobin', 'remy': 'mass-baf', 'sarah': 'saz', 'noah': 'antre-mj'}[user])
                for th in themes:
                    p.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'theme': th})
                    view(p, 'dashboard')
                    if user == 'noah' and p.locator('.sv-mode').count() == 0:
                        p.click('[data-key="sv-moment"] [data-a="sv-mode"][data-to="soir"]')
                    p.wait_for_selector('.sv-mode', timeout=8000)
                    no_overflow(p, f'{user} {w} {th}')
                    snap(p, f'shot_{user}_{w}_{lang}_{th}')
                    if lang == 'en':
                        assert not french_left(p), french_left(p)
                view(p, 'combat')
                snap(p, f'shot_{user}_{w}_{lang}_combat')
                p.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'theme': 'auto'})
                clean(p)
                assert_clean(p, f'{user} {w}')
                _ = me
                ctx.close()
    finally:
        reset(pN)
        cN.close()
