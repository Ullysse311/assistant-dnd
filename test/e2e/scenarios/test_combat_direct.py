# -*- coding: utf-8 -*-
"""3.0 (lot 4 « En direct », chantier combat-direct), contre le VRAI serveur (run.py --real).
- JO3 : un gobelin attaque Aria (magicienne de julien, Bouclier préparé) ; julien (téléphone 390, français) reçoit le coup
  à subir et la proposition « Bouclier » avec son délai ; il la refuse et subit le coup, puis l'accepte au coup suivant :
  l'attaque rate, l'emplacement est dépensé. Rien n'est écrit sur sa fiche sans son geste ; rémy ne voit rien.
- MJ2 : noah (MJ, anglais, PC 1366) fait agir un gobelin en un geste (action du bloc, cible, vrai dé) : le serveur lance
  et applique ; annulation par la pile commune. Grille du groupe de gobelins : deux choisis, dégâts une fois pour les
  deux, annulés.
- MJ9 : carte « Live difficulty » du MJ (dragon contre un seul personnage : au-delà), suggestion « affaiblir » appliquée
  par son geste et annulée ; rien chez le joueur (403).
- JO4 : chuchotement entre julien et rémy pendant la session ; sarah et le MJ non participant n'en voient rien (404) ;
  réactions emoji nommées et comptées sur une ligne du fil.
- VP43 : portraits de la table, halo quand rémy écrit puis lance les dés, son curseur coloré sur la carte chez julien.
Aucun mot français chez noah, contraste AA, rien ne déborde à 390."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, low_contrast, set_prefs, PASSWORD

FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|Dégâts|Agir|Annuler|Difficulté|Chuchot\w*|subir)\b')
EXEMPT = ['Mages de Toulouse', 'Rémy', 'Mass Baf’', "Mass Baf'", 'Grimoire de la Guilde', 'Toulouse']


def french_left(p, sel='#view'):
    txt = p.evaluate("""(s) => { const r = document.querySelector(s) || document.body; return r.innerText + ' ' + Array.from(r.querySelectorAll('[aria-label],[title]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).join(' ') }""", sel)
    for w in EXEMPT:
        txt = txt.replace(w, ' ')
    return sorted(set(txt[max(0, m.start() - 30):m.end() + 30].replace('\n', ' ') for m in FRENCH.finditer(txt)))


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e
                   and 'status of 404' not in e and 'status of 403' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, w=390, h=844, lang='fr'):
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


def store_dump(p):
    """Tout le cache du client (clés et valeurs) en texte : rien de ce qui n'est pas pour lui ne doit s'y trouver."""
    return p.evaluate("""() => { const s = window.__GDG.store; const out = [];
      for (const k of (s.keys ? s.keys() : [])) { try { out.push(k + ' ' + JSON.stringify(s.get(k))); } catch (e) { /* */ } }
      return out.join('\\n'); }""")


def me(p):
    return api(p, 'GET', '/api/me')['body']['user']['id']


def end_all(p, cid):
    """Le MJ clôt le combat en cours et les sessions ouvertes (chaque scénario repart d'une table vide)."""
    B = f'/api/campaigns/{cid}'
    cur = api(p, 'GET', f'{B}/combat')['body'].get('current')
    if cur:
        api(p, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
    for s in api(p, 'GET', f'{B}/sessions/live')['body'].get('items', []):
        api(p, 'POST', f"{B}/sessions/{s['id']}/end", {})


def current(p, cid):
    return api(p, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']


def hp_of(p, cid, name):
    return next(c for c in current(p, cid)['order'] if c['name'] == name)['hp']['current']


@test('en direct · combat : réactions hors tour (JO3) : Bouclier proposé à la magicienne touchée, refusé puis accepté ; rien sur la fiche sans son geste', real=True)
def t_reactions(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    cR, pR, _ = open_as(b, 'remy')
    B = f'/api/campaigns/{cid}'
    try:
        end_all(pN, cid)
        # Aria : magicienne niveau 5 (Dex 14, CA 12), Bouclier préparé
        aria = api(pJ, 'POST', f'{B}/characters', {'name': 'Aria', 'shareGroup': 'full', 'options': {'species': 'human', 'classes': [{'id': 'wizard', 'level': 5}],
                                                                                                     'abilities': {'str': 8, 'dex': 14, 'con': 14, 'int': 16, 'wis': 12, 'cha': 10}}})
        assert aria['status'] == 201, aria
        aid = aria['body']['id']
        r = api(pJ, 'POST', f'{B}/characters/{aid}/actions', {'action': 'spellAdd', 'args': {'spell': {'id': 'shield', 'n': 'Shield', 'fr': 'Bouclier', 'lvl': 1}, 'classId': 'wizard', 'prepared': True}})
        assert r['status'] == 200, r
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Ambush', 'combatants': [{'kind': 'npc', 'name': 'Goblin', 'init': 15, 'hp': 10, 'ac': 15, 'srd': 'goblin-warrior'}]})
        assert cb['status'] == 201, cb
        j = api(pJ, 'POST', f"{B}/combats/{cb['body']['id']}/ops", {'action': 'join', 'args': {'characterId': aid, 'init': 12}})
        assert j['status'] == 200, j
        ids = {x['name']: x['id'] for x in j['body']['order']}
        sheet0 = api(pJ, 'GET', f'{B}/characters/{aid}')['body']['sheet']
        hp0, used0 = sheet0['hp']['current'], int((sheet0.get('slots') or {}).get('1', {}).get('used') or 0)
        go(pJ, f'#/c/{cid}/fiche'); settle(pJ, 500)

        def attack(d20):
            go(pN, f'#/c/{cid}/combat')
            pN.wait_for_selector(f'[data-a="cbm-tour"][data-id="{ids["Goblin"]}"]', timeout=8000); settle(pN, 300)
            pN.click(f'[data-a="cbm-tour"][data-id="{ids["Goblin"]}"]')
            pN.wait_for_selector('dialog.sheet[open].cbm-sheet', timeout=5000); settle(pN, 300)
            pN.check('dialog.sheet[open] input[name="cbm-a"][value="ac_:scimitar"]')
            pN.check(f'dialog.sheet[open] input[name="cbm-t"][value="{ids["Aria"]}"]')
            pN.fill('#cbm-d20', str(d20))
            pN.click('dialog.sheet[open] [data-ok]')
            pN.wait_for_selector('dialog.sheet[open].cbm-sheet', state='detached', timeout=8000)

        # 1) coup de 14 contre CA 12 : touché ; rien sur la fiche ; Bouclier proposé à julien seul
        attack(10)
        pJ.wait_for_selector('.cd-hit [data-a="cd-react"][data-option="shield"]', timeout=8000); settle(pJ, 300)
        bar = pJ.inner_text('.cd-hit')
        assert 'Goblin touche Aria' in bar and '14 contre CA 12' in bar and 'Bouclier' in bar and 'Non' in bar, bar
        assert pJ.locator('.cd-hit .cd-timer[role="timer"]').count() == 1
        assert api(pJ, 'GET', f'{B}/characters/{aid}')['body']['sheet']['hp']['current'] == hp0, 'fiche intacte avant le geste'
        assert pR.locator('.cd-hit, .cd-offer').count() == 0
        v = current(pR, cid)
        assert v.get('hits', []) == [] and v.get('offers', []) == [], 'rémy ne voit ni le coup ni la proposition'
        no_overflow(pJ, 'bandeau réaction 390')
        # le libellé de la réaction tient sur sa ligne, sans mot coupé (bouton au moins aussi large que son plus long mot)
        assert pJ.evaluate("""() => { const b = document.querySelector('.cd-hit [data-a="cd-react"]'); const r = b.getBoundingClientRect();
          const t = document.querySelector('.cd-hit .cd-take').getBoundingClientRect(); return r.width > 300 && Math.abs(t.top - r.top) > 20; }"""), 'réaction sur sa propre ligne au téléphone'
        assert not low_contrast(pJ, '.cd-hit'), low_contrast(pJ, '.cd-hit')
        shot(pJ, 'cd_bouclier_390_fr')
        # chez le MJ : le coup attend le joueur (carte « Recent moves »), sans la proposition
        pN.wait_for_selector('.cbm-recent .cbm-hits li', timeout=8000)
        assert 'waiting' in pN.inner_text('.cbm-recent').lower(), pN.inner_text('.cbm-recent')
        # refus : la proposition part, le coup reste à subir ; « Subir N dégâts » l'applique une fois
        pJ.click('.cd-hit [data-a="cd-decline"]')
        pJ.wait_for_selector('.cd-hit [data-a="cd-react"]', state='detached', timeout=8000)
        take = pJ.inner_text('.cd-hit [data-a="cd-take"]')
        n = int(re.search(r'Subir (\d+) dégâts', take).group(1))
        pJ.click('.cd-hit [data-a="cd-take"]')
        pJ.wait_for_selector('.cd-hit', state='detached', timeout=8000)
        assert api(pJ, 'GET', f'{B}/characters/{aid}')['body']['sheet']['hp']['current'] == hp0 - n
        # 2) coup suivant (15 contre 12) : Bouclier accepté, l'attaque rate, emplacement de niveau 1 dépensé
        attack(11)
        pJ.wait_for_selector('.cd-hit [data-a="cd-react"][data-option="shield"]', timeout=8000); settle(pJ, 300)
        pJ.click('.cd-hit [data-a="cd-react"][data-option="shield"]')
        pJ.wait_for_selector('.cd-hit', state='detached', timeout=8000)
        pJ.wait_for_selector('.toast:has-text("Bouclier")', timeout=5000)
        sheet1 = api(pJ, 'GET', f'{B}/characters/{aid}')['body']['sheet']
        assert sheet1['hp']['current'] == hp0 - n, 'le coup a raté'
        assert int(sheet1['slots']['1']['used']) == used0 + 1
        assert any(e.get('feature') == 'shield-spell' for e in sheet1.get('effects', []))
        log = ' '.join(l.get('q', '') for l in current(pN, cid)['log'])
        assert 'Shield (reaction), the attack misses' in log, log
        pN.wait_for_function("() => !document.querySelector('.cbm-recent .cbm-hits li')", timeout=8000)
        left = french_left(pN); assert not left, f'combat EN : {left}'
        for p in (pN, pJ, pR):
            clean(p)
        assert not pN.errors and not pJ.errors and not pR.errors, (pN.errors, pJ.errors, pR.errors)
    finally:
        try:
            end_all(pN, cid)
        except Exception:  # noqa: BLE001
            pass
        cN.close(); cJ.close(); cR.close()


@test('en direct · combat : tour de monstre en un geste (MJ2) avec annulation, grille du groupe de gobelins, difficulté en direct (MJ9) au MJ seul', real=True)
def t_tour_monstre(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    try:
        end_all(pN, cid)
        tobin = next(c['id'] for c in api(pJ, 'GET', f'{B}/characters')['body']['items'] if c.get('mine'))
        gobs = [{'kind': 'npc', 'name': f'Goblin {i}', 'init': 13, 'hp': 10, 'ac': 15, 'srd': 'goblin-warrior'} for i in range(1, 5)]
        cb = api(pN, 'POST', f'{B}/combats', {'name': 'Red lair', 'combatants': [
            {'kind': 'npc', 'name': 'Red Dragon', 'init': 21, 'hp': 256, 'ac': 19, 'srd': 'adult-red-dragon'}, *gobs,
            {'kind': 'npc', 'name': 'Bandit', 'init': 8, 'hp': 30, 'ac': 12}]})
        assert cb['status'] == 201, cb
        j = api(pJ, 'POST', f"{B}/combats/{cb['body']['id']}/ops", {'action': 'join', 'args': {'characterId': tobin, 'init': 15}})
        assert j['status'] == 200, j
        ids = {x['name']: x['id'] for x in j['body']['order']}
        go(pN, f'#/c/{cid}/combat')
        pN.wait_for_selector('.so-group .cbm-grid', timeout=8000); settle(pN, 500)
        # ---- MJ9 : carte du MJ dans la colonne du combat ; au-delà de la méthode ; suggestions jamais appliquées seules
        pN.wait_for_selector('.so-side .cdf-card .cdf-now .pill', timeout=8000)
        card = pN.inner_text('.cdf-card')
        assert 'Live difficulty' in card and 'Beyond high' in card and 'Retreat' in card and 'Weaken Red Dragon' in card, card
        assert pN.locator('.cdf-card [data-a="cdf-weaken"]').count() == 1, card
        assert not low_contrast(pN, '.cdf-card'), low_contrast(pN, '.cdf-card')
        left = french_left(pN, '.cdf-card'); assert not left, f'difficulté EN : {left}'
        shot(pN, 'cd_combat_mj_1366_en')
        weak = pN.get_attribute('.cdf-card [data-a="cdf-weaken"]', 'data-id')
        wn = int(pN.get_attribute('.cdf-card [data-a="cdf-weaken"]', 'data-n'))
        wname = next(c['name'] for c in current(pN, cid)['order'] if c['id'] == weak)
        before = hp_of(pN, cid, wname)
        pN.click('.cdf-card [data-a="cdf-weaken"]'); settle(pN, 900)
        assert hp_of(pN, cid, wname) == max(0, before - wn), (before, wn)
        pN.click('#top [data-a="undo"]'); settle(pN, 1200)
        assert hp_of(pN, cid, wname) == before, 'affaiblir annulé'
        # le joueur ne voit ni la carte ni l'estimation
        assert api(pJ, 'GET', f"{B}/combats/{cb['body']['id']}/difficulty")['status'] == 403
        go(pJ, f'#/c/{cid}/combat')
        pJ.wait_for_selector('.so-order', timeout=8000); settle(pJ, 500)
        assert pJ.locator('.cdf-card, .cbm-recent, [data-a="cbm-tour"], [data-a="cbm-selmode"]').count() == 0
        # ---- MJ2 : « Act » d'un gobelin (bouton du groupe) : Cimeterre sur le bandit, vrai dé 15 (19 contre CA 12)
        pN.click(f'.so-group [data-a="cbm-tour"]')
        pN.wait_for_selector('dialog.sheet[open].cbm-sheet', timeout=5000); settle(pN, 300)
        body = pN.inner_text('dialog.sheet[open]')
        assert 'Scimitar' in body and 'Targets' in body, body
        left = french_left(pN, 'dialog.sheet[open]'); assert not left, f'feuille EN : {left}'
        assert not low_contrast(pN), low_contrast(pN)
        pN.check('dialog.sheet[open] input[name="cbm-a"][value="ac_:scimitar"]')
        pN.check(f'dialog.sheet[open] input[name="cbm-t"][value="{ids["Bandit"]}"]')
        pN.fill('#cbm-d20', '15')
        pN.evaluate("() => { for (const e of document.querySelectorAll('dialog.sheet[open] *')) if (e.scrollTop) e.scrollTop = 0; }")
        shot(pN, 'cd_tour_feuille_1366_en')
        pN.click('dialog.sheet[open] [data-ok]')
        pN.wait_for_selector('dialog.sheet[open].cbm-sheet', state='detached', timeout=8000)
        pN.wait_for_selector('.toast:has-text("Bandit")', timeout=5000)
        hpB = hp_of(pN, cid, 'Bandit')
        assert hpB < 30, hpB
        log = ' '.join(l.get('q', '') for l in current(pN, cid)['log'])
        assert re.search(r'Goblin \d → Bandit \(Scimitar\): 19 vs AC 12, hit, −\d+ HP', log), log
        pN.wait_for_selector('.cbm-recent .cbm-acts-l [data-a="cbm-undo"]', state='attached', timeout=5000)
        # annulation par la pile commune : PV rendus
        pN.click('#top [data-a="undo"]'); settle(pN, 1200)
        assert hp_of(pN, cid, 'Bandit') == 30, 'geste annulé'
        assert 'undone' in ' '.join(l.get('q', '') for l in current(pN, cid)['log'])
        # ---- grille du groupe : mode « choisir », deux gobelins, dégâts une fois pour les deux, puis annulés
        grp = f'.so-group:has([data-id="{ids["Goblin 1"]}"])'
        assert pN.locator(f'{grp} .so-mchip').count() == 4 and pN.locator(f'{grp} .cbm-bar').count() == 4
        pN.click(f'{grp} [data-a="cbm-selmode"]'); settle(pN, 300)
        pN.click(f'{grp} [data-a="cbm-pick"][data-id="{ids["Goblin 1"]}"]'); settle(pN, 200)
        pN.click(f'{grp} [data-a="cbm-pick"][data-id="{ids["Goblin 2"]}"]'); settle(pN, 200)
        assert pN.locator(f'{grp} .so-mchip.cbm-picked').count() == 2
        shot(pN, 'cd_grille_1366_en')
        pN.click(f'{grp} .so-cb-a [data-a="cbm-glisse-dmg"]')
        pN.wait_for_selector('dialog.sheet[open].hp-sheet', timeout=5000)
        pN.fill('#f-amount', '3')
        pN.click('dialog.sheet[open] [data-ok]'); settle(pN, 1000)
        hp = {c['name']: c['hp']['current'] for c in current(pN, cid)['order'] if c.get('hp')}
        assert hp['Goblin 1'] == 7 and hp['Goblin 2'] == 7 and hp['Goblin 3'] == 10 and hp['Goblin 4'] == 10, hp
        pN.wait_for_selector(f'{grp} .so-mchip[data-id="{ids["Goblin 1"]}"] .num:has-text("7/10")', timeout=5000)
        pN.click('#top [data-a="undo"]'); settle(pN, 1200)
        hp = {c['name']: c['hp']['current'] for c in current(pN, cid)['order'] if c.get('hp')}
        assert hp['Goblin 1'] == 10 and hp['Goblin 2'] == 10, hp
        pN.click(f'{grp} [data-a="cbm-selmode"]'); settle(pN, 300)
        assert pN.locator(f'{grp} [data-a="cbm-pick"]').count() == 0
        left = french_left(pN); assert not left, f'combat EN : {left}'
        # le MJ au téléphone : rien ne déborde
        pN.set_viewport_size({'width': 390, 'height': 844}); settle(pN, 600)
        no_overflow(pN, 'combat MJ 390')
        shot(pN, 'cd_combat_mj_390_en')
        pN.set_viewport_size({'width': 1366, 'height': 900}); settle(pN, 400)
        for p in (pN, pJ):
            clean(p)
        assert not pN.errors and not pJ.errors, (pN.errors, pJ.errors)
    finally:
        try:
            end_all(pN, cid)
        except Exception:  # noqa: BLE001
            pass
        cN.close(); cJ.close()


@test('en direct · soirée : chuchotement entre deux joueurs invisible d’un troisième et du MJ non participant ; réactions emoji nommées sur le fil (JO4)', real=True)
def t_chuchotements(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    cR, pR, _ = open_as(b, 'remy')
    cS, pS, _ = open_as(b, 'sarah', lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        end_all(pN, cid)
        uid = {n: me(p) for n, p in (('noah', pN), ('julien', pJ), ('remy', pR), ('sarah', pS))}
        sid = api(pN, 'POST', f'{B}/sessions', {'title': 'Whisper night'})['body']['id']
        for p in (pJ, pR, pS):
            assert api(p, 'POST', f'{B}/sessions/{sid}/join', {})['status'] == 200
        for p in (pN, pJ, pR, pS):
            go(p, f'#/c/{cid}/session')
        pJ.wait_for_selector('.ch-card [data-a="ch-new"]', timeout=8000); settle(pJ, 400)
        # julien chuchote à rémy
        pJ.click('.ch-card [data-a="ch-new"]')
        pJ.wait_for_selector('dialog.sheet[open].ch-sheet form[data-ch="new"]', timeout=5000)
        assert pJ.locator(f'dialog.sheet[open] input[name="with"][value="{uid["remy"]}"]').count() == 1
        pJ.check(f'dialog.sheet[open] input[name="with"][value="{uid["remy"]}"]')
        pJ.fill('dialog.sheet[open] input[name="body"]', 'On vole la clé pendant que le MJ parle ?')
        pJ.click('dialog.sheet[open] form[data-ch="new"] button[type="submit"]')
        pJ.wait_for_selector('dialog.sheet[open].ch-sheet .ch-msgs .ch-msg.mine', timeout=8000); settle(pJ, 300)
        no_overflow(pJ, 'chuchotement 390')
        assert not low_contrast(pJ), low_contrast(pJ)
        # rémy : avis, conversation « nouvelle », il répond ; julien voit la réponse en direct
        pR.wait_for_selector('.ch-card .ch-item.unread', timeout=8000)
        assert 'Julien' in pR.inner_text('.ch-card') and 'On vole la clé' in pR.inner_text('.ch-card')
        pR.click('.ch-card [data-a="ch-open"]')
        pR.wait_for_selector('dialog.sheet[open].ch-sheet #ch-say', timeout=5000)
        pR.fill('#ch-say', 'Oui, je fais diversion.')
        pR.click('dialog.sheet[open] form[data-ch="say"] button[type="submit"]')
        pJ.wait_for_selector('dialog.sheet[open] .ch-msg:not(.mine):has-text("je fais diversion")', timeout=8000)
        shot(pJ, 'cd_chuchotement_390_fr')
        for p in (pJ, pR):
            p.keyboard.press('Escape')
            p.wait_for_selector('dialog.sheet[open].ch-sheet', state='detached', timeout=5000)
        pJ.wait_for_selector('.ch-card .ch-item:has-text("Rémy")', timeout=5000)
        wid = api(pJ, 'GET', f'{B}/whispers')['body']['items'][0]['id']
        # sarah et le MJ non participant : rien, ni à l'écran, ni dans le cache, ni par l'API (404)
        pS.wait_for_timeout(800)
        for p in (pS, pN):
            assert api(p, 'GET', f'{B}/whispers')['body']['items'] == []
            assert api(p, 'POST', f'{B}/whispers/{wid}/messages', {'body': 'coucou'})['status'] == 404
            assert 'vole la clé' not in p.inner_text('body') and 'diversion' not in p.inner_text('body')
            assert 'vole la clé' not in store_dump(p) and 'diversion' not in store_dump(p)
        assert 'No whispers' in pN.inner_text('.ch-card') or pN.locator('.ch-card .ch-item').count() == 0
        # réactions du fil : une ligne du MJ ; julien y réagit, rémy voit le compte et le nom, ajoute la sienne
        api(pN, 'POST', f'{B}/sessions/{sid}/feed', {'body': 'La porte du donjon grince.', 'kind': 'note', 'visibility': 'group'})
        line = '.so-fi:has-text("La porte du donjon grince")'
        pJ.wait_for_selector(f'{line} .rf-add summary', timeout=8000)
        pJ.click(f'{line} .rf-add summary')
        pJ.click(f'{line} .rf-em[data-emoji="fire"]')
        pJ.wait_for_selector(f'{line} .rf-chip[data-emoji="fire"][aria-pressed="true"]', timeout=5000)
        pR.wait_for_selector(f'{line} .rf-chip[data-emoji="fire"]', timeout=8000)
        assert pR.inner_text(f'{line} .rf-chip[data-emoji="fire"] b') == '1'
        assert 'Julien' in pR.get_attribute(f'{line} .rf-chip[data-emoji="fire"]', 'title')
        pR.click(f'{line} .rf-chip[data-emoji="fire"]')
        pR.wait_for_selector(f'{line} .rf-chip[data-emoji="fire"] b:text-is("2")', timeout=5000)
        pN.wait_for_selector(f'{line} .rf-chip[data-emoji="fire"] b:text-is("2")', timeout=8000)
        title = pN.get_attribute(f'{line} .rf-chip[data-emoji="fire"]', 'title')
        assert 'Julien' in title and 'Rémy' in title and 'Epic' in title, title
        shot(pJ, 'cd_reactions_fil_390_fr')
        # julien retire la sienne : la bascule est son propre « annuler »
        pJ.wait_for_selector(f'{line} .rf-chip[data-emoji="fire"] b:text-is("2")', timeout=8000)
        pJ.click(f'{line} .rf-chip[data-emoji="fire"]')
        pR.wait_for_selector(f'{line} .rf-chip[data-emoji="fire"] b:text-is("1")', timeout=8000)
        assert not low_contrast(pJ, '.so-fi'), low_contrast(pJ, '.so-fi')
        left = french_left(pN, '.ch-card'); assert not left, f'chuchotements EN : {left}'
        # fin de la session : la liste se vide chez les participants
        api(pN, 'POST', f'{B}/sessions/{sid}/end', {})
        assert api(pJ, 'GET', f'{B}/whispers')['body']['items'] == []
        for p in (pN, pJ, pR, pS):
            clean(p)
        assert not pN.errors and not pJ.errors and not pR.errors and not pS.errors, (pN.errors, pJ.errors, pR.errors, pS.errors)
    finally:
        try:
            end_all(pN, cid)
        except Exception:  # noqa: BLE001
            pass
        cN.close(); cJ.close(); cR.close(); cS.close()


@test('en direct · présence vivante (VP43) : portraits de la table, halo quand un joueur écrit puis lance les dés, son curseur coloré sur la carte chez l’autre', real=True)
def t_presence(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ, _ = open_as(b, 'julien')
    cR, pR, _ = open_as(b, 'remy', w=1366, h=900)
    B = f'/api/campaigns/{cid}'
    try:
        end_all(pN, cid)
        uid = {n: me(p) for n, p in (('noah', pN), ('julien', pJ), ('remy', pR))}
        sid = api(pN, 'POST', f'{B}/sessions', {'title': 'Presence night'})['body']['id']
        for p in (pJ, pR):
            assert api(p, 'POST', f'{B}/sessions/{sid}/join', {})['status'] == 200
        for p in (pN, pJ, pR):
            go(p, f'#/c/{cid}/session')
        # portraits : julien voit rémy et le MJ
        rem = f'.pb-bar .pb-p[data-key="pb-{uid["remy"]}"]'
        pJ.wait_for_selector(rem, timeout=10000)
        pJ.wait_for_selector(f'.pb-bar .pb-p[data-key="pb-{uid["noah"]}"]', timeout=10000)
        no_overflow(pJ, 'barre de présence 390')
        # halo « écrit » : rémy tape dans le fil
        pR.fill('#so-feed-in', 'Je regarde sous le tapis')
        pJ.wait_for_selector(f'{rem}.typing', timeout=8000)
        assert 'écrit' in pJ.get_attribute(f'{rem} .pb-face', 'aria-label')
        shot(pJ, 'cd_presence_ecrit_390_fr')
        pR.fill('#so-feed-in', '')
        pJ.wait_for_selector(f'{rem}:not(.typing)', timeout=8000)
        # halo « lance les dés » : un jet public de rémy
        assert api(pR, 'POST', f'{B}/dice', {'expr': '1d20+2', 'label': 'Perception', 'visibility': 'group'})['status'] in (200, 201)
        pJ.wait_for_selector(f'{rem}.rolling', timeout=8000)
        assert 'lance les dés' in pJ.get_attribute(f'{rem} .pb-face', 'aria-label')
        # un jet secret du MJ : aucun halo chez julien
        api(pN, 'POST', f'{B}/dice', {'expr': '1d20', 'label': 'secret', 'visibility': 'gm'})
        pJ.wait_for_timeout(900)
        assert pJ.locator(f'.pb-bar .pb-p[data-key="pb-{uid["noah"]}"].rolling').count() == 0
        # la carte d'un portrait : ce qu'il regarde, « Chuchoter »
        pJ.click(f'{rem} .pb-face')
        pJ.wait_for_selector('.pb-card [data-a="ch-new"]', timeout=5000)
        assert 'Rémy' in pJ.inner_text('.pb-card')
        assert not low_contrast(pJ, '.pb-bar'), low_contrast(pJ, '.pb-bar')
        pJ.click(f'{rem} .pb-face'); settle(pJ, 200)
        # le MJ sur un écran à lui : julien ne voit pas lequel
        go(pN, f'#/c/{cid}/preparation'); pJ.wait_for_timeout(900)
        assert 'preparation' not in (pJ.get_attribute(f'.pb-bar .pb-p[data-key="pb-{uid["noah"]}"] .pb-face', 'aria-label') or '').lower()
        # curseurs : carte du groupe, julien et rémy dessus ; rémy bouge la souris, julien voit son curseur à sa couleur
        grid = {'kind': 'square', 'cols': 8, 'rows': 6, 'cell': 50, 'cells': '.48'}
        carte = api(pN, 'POST', f'{B}/entries', {'type': 'map', 'title': 'Crypt', 'visibility': 'group', 'data': {'width': 400, 'height': 300, 'grid': grid}})['body']
        go(pJ, f"#/c/{cid}/carte/{carte['id']}")
        go(pR, f"#/c/{cid}/carte/{carte['id']}")
        pR.wait_for_selector('.ct-pz:not([aria-busy="true"])', timeout=10000); pJ.wait_for_selector('.ct-pz:not([aria-busy="true"])', timeout=10000); settle(pR, 600)
        box = pR.locator('.ct-pz').first.bounding_box()
        for i in range(6):
            pR.mouse.move(box['x'] + box['width'] * (0.3 + 0.05 * i), box['y'] + box['height'] * 0.5)
            pR.wait_for_timeout(180)
        pJ.wait_for_selector(f'.rt-cursor[data-key="rt-cursor-{uid["remy"]}"]', timeout=8000)
        assert 'Rémy' in pJ.inner_text(f'.rt-cursor[data-key="rt-cursor-{uid["remy"]}"]')
        assert pJ.evaluate(f"""() => getComputedStyle(document.querySelector('.rt-cursor[data-key="rt-cursor-{uid["remy"]}"]')).getPropertyValue('--rt-c').trim() !== ''""")
        shot(pJ, 'cd_presence_curseur_390_fr')
        # rémy cache son curseur : il disparaît chez julien
        pR.evaluate("() => { const d = document.querySelector('.ct-bset'); if (d) d.open = true; }")
        if pR.locator('[data-a="bt-cursor"]').count():
            pR.uncheck('[data-a="bt-cursor"]')
            pJ.wait_for_selector(f'.rt-cursor[data-key="rt-cursor-{uid["remy"]}"]', state='detached', timeout=8000)
        for p in (pN, pJ, pR):
            clean(p)
        assert not pN.errors and not pJ.errors and not pR.errors, (pN.errors, pJ.errors, pR.errors)
    finally:
        try:
            end_all(pN, cid)
        except Exception:  # noqa: BLE001
            pass
        cN.close(); cJ.close(); cR.close()
