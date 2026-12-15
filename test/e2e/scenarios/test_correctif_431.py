# -*- coding: utf-8 -*-
"""4.3.1 contre le VRAI serveur : retours de la table après la session du 15 décembre.
- Fil de la session : quand l'avis temps réel d'une ligne arrive avant la réponse de l'envoi (réponse retardée ici),
  la ligne n'apparaît qu'une fois (avant : deux exemplaires jusqu'au rechargement).
- Réagir d'un emoji à une citation rattachée à la session (écrite depuis le wiki) : la réaction passe, sans
  « Ligne du fil introuvable ».
- Sac : les titres de section sont marqués (trait dessous, encre pleine, nombre en pastille).
- « Donner à… » un objet du sac à un PNJ du wiki : il quitte le sac et l'historique de la fiche dit à qui."""
from lib import test, new_page, settle, go, no_overflow, assert_clean, low_contrast, PASSWORD


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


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


def end_live(p, cid):
    for s in api(p, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']:
        api(p, 'POST', f'/api/campaigns/{cid}/sessions/{s["id"]}/end', {})


@test('correctif-431-fil : une ligne publiée n’apparaît qu’une fois, on réagit à une citation de la session', real=True)
def t_fil(b):
    cN, pN, cid = open_as(b, 'noah', w=1366, h=900, lang='en')
    cR, pR, _ = open_as(b, 'remy')
    B = f'/api/campaigns/{cid}'
    try:
        end_live(pN, cid)
        sid = api(pN, 'POST', f'{B}/sessions', {'title': 'Soirée du festival'})['body']['id']
        api(pR, 'POST', f'{B}/sessions/{sid}/join', {})
        pR.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", cid)
        go(pR, f'#/c/{cid}/session')
        pR.wait_for_selector('form[data-form="so-feed"]', timeout=10000); settle(pR, 500)

        # la réponse de l'envoi est retenue 1,5 s : l'avis temps réel de la ligne arrive avant elle
        def lent(route):
            r = route.fetch()
            pR.wait_for_timeout(1500)
            route.fulfill(response=r)
        pR.route(f'**/api/campaigns/{cid}/sessions/{sid}/feed', lambda route: lent(route) if route.request.method == 'POST' else route.continue_())
        texte = 'Buttercup et Joe trichent à la cloche'
        pR.fill('#so-feed-in', texte)
        pR.press('#so-feed-in', 'Enter')
        settle(pR, 300)
        if pR.locator('dialog.sheet[open] [data-ok]').count():
            pR.click('dialog.sheet[open] [data-ok]')
        pR.wait_for_selector(f'.so-feed .so-fi:has-text("{texte}"):not(.so-pending)', timeout=10000)
        settle(pR, 2200)
        n = pR.locator(f'.so-feed .so-fi:has-text("{texte}")').count()
        assert n == 1, f'la ligne publiée apparaît {n} fois'
        pR.unroute(f'**/api/campaigns/{cid}/sessions/{sid}/feed')

        # une citation écrite depuis le wiki pendant la session est une ligne du fil : on y réagit
        q = api(pN, 'POST', f'{B}/entries', {'type': 'quote', 'title': '« Ce n’est pas à moi. »', 'visibility': 'group', 'sessionId': sid, 'data': {'sessionId': sid}})
        assert q['status'] == 201, q
        qid = q['body']['id']
        pR.wait_for_selector(f'.so-feed [data-key="f-{qid}"]', timeout=10000); settle(pR, 300)
        pR.click(f'.so-feed [data-key="f-{qid}"] details.rf-add > summary')
        pR.click(f'.so-feed [data-key="f-{qid}"] .rf-pick [data-emoji="laugh"]')
        pR.wait_for_selector(f'.so-feed [data-key="f-{qid}"] .rf-chip.on[data-emoji="laugh"]', timeout=8000)
        toasts = pR.evaluate("[...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' ')")
        assert 'introuvable' not in toasts and 'not found' not in toasts, toasts
        no_overflow(pR, 'fil 390')
        clean(pR); clean(pN)
        assert_clean(pR, 'remy')
    finally:
        try:
            end_live(pN, cid)
        finally:
            cN.close(); cR.close()


@test('correctif-431-sac : sections du sac bien marquées ; un objet donné à un PNJ quitte le sac', real=True)
def t_sac(b):
    cJ, pJ, cid = open_as(b, 'julien')
    B = f'/api/campaigns/{cid}'
    try:
        chars = api(pJ, 'GET', f'{B}/characters')['body']['items']
        tobin = next(c for c in chars if c['name'].startswith('Tobin') and c['mine'])
        r = api(pJ, 'POST', f'{B}/characters/{tobin["id"]}/actions', {'action': 'itemAdd', 'args': {'id': 'botte-pnj', 'name': 'Botte gauche du marionnettiste', 'nameEn': 'Puppeteer’s left boot', 'qty': 1, 'cat': 'gear'}})
        assert r['status'] == 200, r
        npc = api(pJ, 'POST', f'{B}/entries', {'type': 'npc', 'title': 'Prescott le marionnettiste', 'visibility': 'group'})
        assert npc['status'] == 201, npc
        go(pJ, f'#/c/{cid}/sac/{tobin["id"]}')
        pJ.wait_for_selector('[data-key="inv"] h3.esp-cat', timeout=8000); settle(pJ, 300)
        st = pJ.evaluate("""() => { const h = document.querySelector('[data-key="inv"] h3.esp-cat'); const cs = getComputedStyle(h); const n = h.querySelector('.esp-cat-n');
          return { trait: parseFloat(cs.borderBottomWidth), taille: parseFloat(cs.fontSize), pastille: !!n && getComputedStyle(n).borderRadius !== '0px', lu: (n && n.querySelector('.sr') || {}).textContent || '' }; }""")
        assert st['trait'] >= 2 and st['taille'] >= 16 and st['pastille'], st
        assert 'objet' in st['lu'], f'le nombre se lit « N objets » ({st})'
        assert not low_contrast(pJ, '[data-key="inv"]'), low_contrast(pJ, '[data-key="inv"]')

        pJ.click('[data-a="gift-item"][data-id="botte-pnj"]')
        pJ.wait_for_selector('dialog[open] [data-pick="__npc"]', timeout=5000); settle(pJ, 200)
        pJ.click('dialog[open] [data-pick="__npc"]')
        pJ.wait_for_selector('dialog[open] [name="npc"]', timeout=5000); settle(pJ, 300)
        assert 'quitte ton sac' in pJ.inner_text('dialog[open]')
        pJ.select_option('dialog[open] [name="npc"]', npc['body']['id'])
        no_overflow(pJ, 'donner à un PNJ 390')
        pJ.click('dialog[open] [data-ok]')
        pJ.wait_for_function("() => /donné à Prescott le marionnettiste/.test([...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' '))", timeout=8000)
        settle(pJ, 500)
        sheet = api(pJ, 'GET', f'{B}/characters/{tobin["id"]}')['body']['sheet']
        assert not any(x['id'] == 'botte-pnj' for x in sheet['inventory']), 'la botte a quitté le sac'
        hist = api(pJ, 'GET', f'{B}/characters/{tobin["id"]}/history')
        assert hist['status'] == 200 and 'Prescott le marionnettiste' in str(hist['body']), hist
        clean(pJ)
        assert_clean(pJ, 'julien')
    finally:
        cJ.close()


@test('correctif-431-moine : la ligne d’attaque dit que la dague lance le dé des Arts martiaux, en français et en anglais', real=True)
def t_moine(b):
    for user, lang, attendu in (('remy', 'fr', 'Arts martiaux'), ('remy', 'en', 'Martial Arts: 1d6 instead of 1d4')):
        c, p, cid = open_as(b, user, w=1366, h=900, lang=lang)
        B = f'/api/campaigns/{cid}'
        try:
            api(p, 'PATCH', '/api/me', {'lang': lang})
            if lang == 'en':
                p.reload(); p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000); settle(p, 600)
            mass = next(x for x in api(p, 'GET', f'{B}/characters')['body']['items'] if x['mine'] and x['name'].startswith('Mass'))
            full = api(p, 'GET', f'{B}/characters/{mass["id"]}')['body']
            sheet = full['sheet']
            if not any(w.get('nameEn') == 'Dagger' for w in sheet.get('weapons') or []):
                sheet['weapons'] = (sheet.get('weapons') or []) + [{'id': 'dague-ma', 'name': 'Dague', 'nameEn': 'Dagger', 'die': '1d4', 'ability': 'finesse', 'addMod': True, 'type': 'Piercing', 'props': 'Finesse, Light, Thrown', 'range': '20/60'}]
                r = api(p, 'PUT', f'{B}/characters/{mass["id"]}/sheet', {'sheet': sheet, 'label': 'dague (test)'})
                assert r['status'] == 200, r
            p.evaluate("([c, id]) => window.__GDG.prefs.setCampaignPrefs(c, { activeCharacter: id })", [cid, mass['id']])
            p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/characters')", cid)
            go(p, f'#/c/{cid}/fiche'); settle(p, 900)
            p.wait_for_selector('[data-key="atks"] .esp-atk', timeout=10000)
            txt = p.inner_text('[data-key="atks"]')
            ligne = next((l for l in p.locator('[data-key="atks"] .esp-atk').all_inner_texts() if 'Dag' in l), '')
            assert '1d6' in ligne and attendu in ligne and '1d4' in ligne, f'{lang} : {ligne!r} ({txt!r})'
            if lang == 'en':
                assert 'au lieu' not in txt and 'Arts martiaux' not in txt, txt
            clean(p)
            assert_clean(p, user)
        finally:
            if lang == 'en':
                api(p, 'PATCH', '/api/me', {'lang': 'fr'})
            c.close()
