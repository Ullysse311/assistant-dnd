# -*- coding: utf-8 -*-
"""4.3 (table-joueurs-complete), contre le VRAI serveur (run.py --real). Une campagne tenue par les joueurs, sans MJ :
1. Rémy (organisateur, français, téléphone 390 tactile) ouvre « Mener la table » depuis la session du jour (jets
   annoncés, écran de table, régie, son), crée un lien d'écran de table et annonce « Perception, DD 15 » à toute la
   table (ni « secret » ni « montrer le DD » : le DD est connu de tous).
2. Sarah (anglais, PC 1366) voit le bandeau « Called roll » et lance depuis sa fiche ; Julien et Rémy répondent (vrais
   dés, 1 et 20) ; l'écran de table (PC 1366) affiche « N sur 3 ont réussi », N lu sur le serveur, sans aucun nom.
3. Rémy montre un lieu publié au groupe depuis la régie : l'écran de table l'affiche ; il rallume le module Ambiance
   sonore et ouvre l'écran Ambiance (les sons de la table).
4. Sarah devient organisatrice (« Run the table », PC 1366), puis retire Rémy : l'écran de table qu'il avait lancé
   s'éteint et ses gestes sont refusés. Le visiteur (invité) ne trouve qu'une explication ; l'API lui refuse tout.
Aucun débordement, contraste AA, cibles d'au moins 44 px au doigt, pas d'erreur de console, pas de français dans
l'anglais du chantier."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, low_contrast, assert_clean

TOP = 'dialog.sheet[open]'
NAME = 'La Table du Gué'
PLACE = 'Gué des Saules'
FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|pour|avec|joueurs|campagne|jet|annoncé|réglages)\b', re.I)
DATA = [NAME, PLACE, 'Rémy', 'Julien', 'Sarah', 'Elwen', 'Ysolde', 'Brom', 'Salon', 'Max']

# boutons, liens-boutons, choix segmentés, résumés et cases à cocher (leur libellé) : 44 px au doigt (acces-2.css)
SMALL = """(sel) => Array.from(document.querySelectorAll(`${sel} :is(button, a.btn, .seg span, summary, label.check)`))
  .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility === 'visible'
    && !e.closest('.sr, [hidden]') && (r.height < 43.5 || (e.matches('.iconbtn') && r.width < 43.5)); })
  .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\\s+/g, '.')} « ${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24)} » ${Math.round(e.getBoundingClientRect().height)} px`).slice(0, 10)"""


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def clean(p):  # 401/403/404 : refus voulus (invité, organisateur retiré, écran éteint)
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (401|403|404|409)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def page_as(b, user, w, h, lang, touch=False):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang, touch=touch)
    login(p, user)
    return c, p


def join(p, inviter, cid, role='player'):
    inv = api(inviter, 'POST', f'/api/campaigns/{cid}/invites', {'role': role})
    assert inv['status'] == 201, inv
    r = api(p, 'POST', f"/api/invites/{inv['body']['token']}/accept", {})
    assert r['status'] == 201, r


def english_only(text, label):
    t = text
    for n in DATA:
        t = t.replace(n, ' ')
    m = FRENCH.search(t)
    assert not m, f'{label} : français dans la version anglaise ({m.group(0)!r}) : {t[:400]}'


def checks(p, label, sel='#view, dialog.sheet[open]', targets=None):
    no_overflow(p, label)
    lc = low_contrast(p, sel)
    assert not lc, f'{label} : contraste insuffisant {lc}'
    if targets:
        small = p.evaluate(SMALL, targets)
        assert not small, f'{label} : cibles de moins de 44 px {small}'


@test('table-joueurs-complete : un organisateur mène la table (écran de table, jet annoncé compté à l’écran, régie, son) ; l’écran s’éteint quand il cesse d’organiser', real=True)
def t_table_joueurs_complete(b):
    ca, pa = page_as(b, 'julien', 1366, 900, 'fr')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    uid = {u['username']: u['id'] for u in items}
    assert api(pa, 'POST', f"/api/admin/campaign-rights/{uid['remy']}", {'confirm': True, 'maxCampaigns': 3})['status'] == 200
    cr, pr = page_as(b, 'remy', 390, 844, 'fr', touch=True)
    cs, ps = page_as(b, 'sarah', 1366, 900, 'en')
    cv, pv = page_as(b, 'visiteur', 390, 844, 'fr')
    ct = None
    try:
        # ---- la campagne entre joueurs, ses personnages, la session du jour, un lieu publié au groupe
        r = api(pr, 'POST', '/api/campaigns/entre-joueurs', {'name': NAME, 'mjHors': 'Max', 'settings': {'lang': 'fr'}})
        assert r['status'] == 201, r
        cid = r['body']['id']
        B = f'/api/campaigns/{cid}'
        join(ps, pr, cid)
        join(pa, pr, cid)
        join(pv, pr, cid, 'guest')
        chars = {}
        for p, name, cls in ((pr, 'Elwen', 'wizard'), (ps, 'Ysolde', 'cleric'), (pa, 'Brom', 'fighter')):
            c = api(p, 'POST', f'{B}/characters', {'name': name, 'shareGroup': 'full', 'options': {'class': cls, 'level': 1}})
            assert c['status'] == 201, c
            chars[name] = c['body']['id']
        assert api(pr, 'POST', f'{B}/sessions', {'title': 'Ford night'})['status'] == 201
        e = api(pr, 'POST', f'{B}/entries', {'type': 'place', 'title': PLACE, 'body': 'Brume sur la rivière.', 'visibility': 'group'})
        assert e['status'] == 201, e
        place = e['body']['id']

        # ---- 1. Rémy : la session du jour → « Mener la table »
        go(pr, f'#/c/{cid}/session'); settle(pr, 1200)
        pr.wait_for_selector('[data-key="gmgest"] [data-key="tjc-mener"]', timeout=10000)
        assert pr.locator('[data-key="gmgest"] [data-a="rq-ask"]').count() == 1, 'annoncer un jet depuis la session'
        checks(pr, 'session entre joueurs, gestes de l’organisateur (390)', targets='[data-key="gmgest"]')
        shot(pr, 'table_joueurs_complete_session_390')
        pr.click('[data-key="gmgest"] [data-key="tjc-mener"]')
        pr.wait_for_function("location.hash.includes('/mener')", timeout=8000)
        pr.wait_for_selector('[data-key="tjc-page"] [data-key="tjc-regie"] [data-key="rg-q"]', timeout=10000)
        for k in ('tjc-jets', 'tjc-ecran', 'tjc-regie', 'tjc-son'):
            assert pr.locator(f'[data-key="{k}"]').count() == 1, k
        assert pr.locator('[data-key="gm-only"], [data-key="tjc-only"]').count() == 0
        assert 'Mener la table' in pr.inner_text('.view-h')
        # un lien d'écran de table, créé par l'organisateur
        pr.fill('#mh-tv-label', 'Salon')
        pr.click('[data-form="mh-tv-new"] button[type="submit"]')
        pr.wait_for_selector('.mh-tvnew .mh-tvurl', timeout=8000)
        token = pr.inner_text('.mh-tvnew .mh-tvurl').split('#/tv/')[1].strip()
        settle(pr, 500)
        checks(pr, 'Mener la table (390)', targets='[data-key="tjc-page"]')
        shot(pr, 'table_joueurs_complete_mener_390', full_page=True)
        ct, tv = new_page(b, w=1366, h=768, real=True, lang='fr', hash='#/tv/' + token)
        tv.wait_for_selector('.tv [data-key="tv-top"]', timeout=10000)
        settle(tv, 600)

        # annoncer « Perception, DD 15 » à toute la table
        pr.click('[data-key="tjc-jets"] .rq-gmh [data-a="rq-ask"]')
        pr.wait_for_selector(f'{TOP} #rq-check', timeout=8000)
        settle(pr, 300)
        assert pr.locator(f'{TOP} [name="secret"], {TOP} [name="showDc"]').count() == 0, 'ni secret ni DD caché'
        sheet = pr.inner_text(TOP)
        assert 'Annoncer un jet' in sheet and 'DD est connu de toute la table' in sheet, sheet
        pr.select_option(f'{TOP} #rq-check', 'skill:perception')
        pr.fill(f'{TOP} #rq-dc', '15')
        pr.evaluate("() => document.querySelectorAll('dialog.sheet[open] details.rq-more').forEach((d) => { d.open = true; })")
        settle(pr, 200)
        for box in pr.locator(f'{TOP} input[name="rq-pc"]').all():
            if not box.is_checked():
                box.check()
        checks(pr, 'Annoncer un jet (390)', sel=TOP, targets=TOP)
        shot(pr, 'table_joueurs_complete_annonce_390')
        pr.locator(f'{TOP} [data-ok]').click()
        pr.wait_for_function("!document.querySelector('dialog.sheet[open]')", timeout=8000)
        settle(pr, 600)
        req = next(x for x in api(pr, 'GET', f'{B}/roll-requests')['body']['items'] if x['open'])
        assert req['dc'] == 15 and req['showDc'] is True and req['secret'] is False and req.get('annonce') is True, req
        assert len(req['targets']) == 3, req['targets']
        tv.wait_for_selector(f'[data-key="tjtv-{req["id"]}"]', timeout=10000)

        # ---- 2. Sarah lance depuis sa fiche (bandeau « Called roll ») ; Julien et Rémy répondent avec de vrais dés
        go(ps, f'#/c/{cid}/dashboard'); settle(ps, 1200)
        bar_sel = f'[data-key="rq-bar-{req["id"]}"]'
        ps.wait_for_selector(bar_sel, timeout=10000)
        bar = ps.inner_text(bar_sel)
        assert 'Called roll' in bar and 'DC 15' in bar, bar
        english_only(bar, 'bandeau du jet annoncé')
        checks(ps, 'bandeau du jet annoncé (1366, en)', sel=bar_sel)
        shot(ps, 'table_joueurs_complete_bandeau_1366')
        ps.click(f'{bar_sel} [data-a="rq-answer"]')
        mine = None
        for _ in range(40):
            mine = next((x for x in api(ps, 'GET', f'{B}/roll-requests')['body']['items'] if x['id'] == req['id']), None)
            if mine and mine['answers']:
                break
            settle(ps, 250)
        assert mine and len(mine['answers']) == 1, mine
        a = api(pa, 'POST', f'{B}/dice', {'expr': '1d20', 'requestId': req['id'], 'characterId': chars['Brom'], 'given': [1]})
        assert a['status'] == 201, a
        a = api(pr, 'POST', f'{B}/dice', {'expr': '1d20', 'requestId': req['id'], 'characterId': chars['Elwen'], 'given': [20]})
        assert a['status'] == 201, a
        full = next(x for x in api(pr, 'GET', f'{B}/roll-requests')['body']['items'] if x['id'] == req['id'])
        assert len(full['answers']) == 3, full['answers']
        ok = sum(1 for x in full['answers'] if x['success'] is True)
        assert 1 <= ok <= 2, full['answers']
        tv.wait_for_function("(n) => { const e = document.querySelector('.tjtv-big'); return !!e && e.textContent.trim().startsWith(n + ' sur 3'); }", arg=str(ok), timeout=10000)
        settle(tv, 400)
        txt = tv.inner_text('.tjtv-jets')
        assert re.search(rf'{ok} sur 3 (a|ont) réussi', txt) and 'DD 15' in txt and 'Tout le monde a lancé' in txt, txt
        for n in ('Elwen', 'Ysolde', 'Brom', 'Rémy', 'Sarah', 'Julien'):
            assert n not in txt, f'aucun nom à l’écran : {n}'
        assert tv.locator('.tjtv-pip.tjtv-ok').count() == ok and tv.locator('.tjtv-pip').count() == 3

        # ---- 3. la régie : un lieu publié montré à l'écran ; le son de la table
        pr.select_option('#rg-qwhat', f'reveal:{place}')
        pr.click('[data-form="rg-qadd"] button[type="submit"]')
        pr.wait_for_selector('[data-key="tjc-regie"] .cin-rg-queue [data-a="rg-next"]', timeout=8000)
        pr.click('[data-key="tjc-regie"] .cin-rg-queue [data-a="rg-next"]')
        pr.wait_for_selector('[data-key="rg-shown"]', timeout=8000)
        tv.wait_for_function("(t) => (document.querySelector('.tv')?.textContent || '').includes(t)", arg=PLACE, timeout=10000)
        # les cartes animées des jets publics (6 s) s'effacent : la capture montre le décompte et le lieu
        tv.wait_for_function("!document.querySelector('.tvd-grid > :not(.tvd-out)')", timeout=20000)
        settle(tv, 800)
        checks(tv, 'écran de table : jet annoncé et lieu montré (1366)', sel='.tjtv-jets')
        shot(tv, 'table_joueurs_complete_tv_1366')
        off = [m for m in api(pr, 'GET', B)['body']['settings']['modules']['off'] if m != 'ambiance']
        assert api(pr, 'PATCH', B, {'settings': {'modules': {'off': off}}})['status'] == 200
        pr.reload()
        pr.wait_for_selector('[data-key="tjc-son"] [data-key="tjc-amb"]', timeout=12000)
        pr.click('[data-key="tjc-amb"]')
        pr.wait_for_function("location.hash.includes('/ambiance')", timeout=8000)
        pr.wait_for_selector('[data-key="amb-files"]', timeout=10000)
        settle(pr, 500)
        assert pr.locator('[data-key="gm-only"]').count() == 0
        assert 'publiés au groupe' in pr.inner_text('.view-h'), pr.inner_text('.view-h')
        checks(pr, 'Ambiance sonore de la table (390)')
        shot(pr, 'table_joueurs_complete_ambiance_390')

        # ---- 4. Sarah organise aussi (anglais, PC), puis retire Rémy : son écran de table s'éteint
        assert api(pr, 'PATCH', f'{B}/organisateurs', {'ajouter': uid['sarah']})['status'] == 200
        go(ps, f'#/c/{cid}/mener')
        ps.reload()
        ps.wait_for_selector('[data-key="tjc-page"] [data-key="tjc-jets"] [data-key="rq-gm"]', timeout=12000)
        settle(ps, 800)
        own = ps.evaluate("""() => Array.from(document.querySelectorAll('.view-h, .tjc-h, .tjc-bloc > .hint, .rq-gmh, [data-key="tjc-amb"], [data-key="tjc-sonoff"]'))
          .map((e) => e.innerText).join(' | ')""")
        assert 'Run the table' in own and 'Called rolls' in own and 'Call a roll' in own, own
        english_only(own, 'Run the table (anglais)')
        checks(ps, 'Run the table (1366, en)')
        shot(ps, 'table_joueurs_complete_mener_1366', full_page=True)
        # l'aide de l'écran (bouton « ? ») : la section « Running the table between players »
        go(ps, f'#/c/{cid}/aide/joueur/mener'); settle(ps, 1200)
        ps.wait_for_function("document.querySelector('#view')?.innerText.includes('Running the table between players')", timeout=10000)
        assert api(ps, 'PATCH', f'{B}/organisateurs', {'retirer': uid['remy']})['status'] == 200
        try:
            tv.wait_for_selector('[data-key="tv-bad"]', timeout=12000)
        except Exception:  # noqa: BLE001 — relecture de secours de l'écran (30 s) : on la provoque
            tv.reload()
            tv.wait_for_selector('[data-key="tv-bad"]', timeout=12000)
        assert api(pr, 'GET', f'{B}/display-tokens')['status'] == 403
        assert api(pr, 'POST', f'{B}/roll-requests', {'check': {'type': 'skill', 'id': 'stealth'}, 'targets': [chars['Ysolde']]})['status'] == 403
        pr.reload()
        go(pr, f'#/c/{cid}/mener')
        pr.wait_for_selector('[data-key="tjc-only"]', timeout=10000)

        # ---- le visiteur (invité) : une explication, et l'API refuse tout
        go(pv, f'#/c/{cid}/mener'); settle(pv, 900)
        pv.wait_for_selector('[data-key="tjc-only"]', timeout=10000)
        assert 'Réservé aux organisateurs' in pv.inner_text('[data-key="tjc-only"]')
        checks(pv, 'Mener la table, invité (390)')
        assert api(pv, 'POST', f'{B}/display-tokens', {'label': 'x'})['status'] == 403
        assert api(pv, 'POST', f'{B}/roll-requests', {'check': {'type': 'skill', 'id': 'perception'}, 'targets': [chars['Elwen']]})['status'] == 403
        assert api(pv, 'GET', f'{B}/regie')['status'] == 403
        assert api(pv, 'GET', f'{B}/ambiance')['status'] == 403

        for p, label in ((pr, 'remy'), (ps, 'sarah'), (pv, 'visiteur'), (pa, 'julien'), (tv, 'écran de table')):
            clean(p)
            assert_clean(p, label)
    finally:
        for c in (ca, cr, cs, cv, ct):
            if c:
                c.close()
