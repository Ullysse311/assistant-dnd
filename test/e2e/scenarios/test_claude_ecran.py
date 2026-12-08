# -*- coding: utf-8 -*-
"""3.1 (lot 7, IA6) Claude qui voit l'écran, contre le VRAI serveur (run.py --real). La réponse de Claude est simulée
(interception de POST …/ai, comme le scénario du chantier J : aucun appel payant) ; le reste est réel : bouton Claude,
résumé de l'écran projeté par le serveur (GET …/ai/screen) avec les droits du membre, moteur, serveur, annulation.
1. Rémy (joueur, français, téléphone 390) ouvre Claude depuis sa fiche (menu de l'en-tête) : « Claude voit ta fiche »,
   le résumé exact se déplie ; la requête envoyée ne porte que { view, id } ; la proposition arrive en carte
   « Appliquer » qui attend le geste (PV inchangés), puis s'applique, puis s'annule. Depuis le combat : le combattant
   caché par le MJ n'est pas dans le résumé.
2. Sarah (joueuse, anglais, PC 1366) ouvre Claude depuis le combat (bouton de l'en-tête) : « Claude sees the combat »,
   rien de caché, carte « Apply » et « Dismiss », écran en anglais sans mot français ; depuis sa fiche, même chose.
Pas de débordement à 390 px ni à 1366 px, captures regardées."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

KEY = 'sk-ant-api03-E2E-IA6-ECRAN-ABCDEFGHIJKLMNOP'
AI = re.compile(r'.*/api/campaigns/[^/]+/ai(\?.*)?$')
FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|fiche|combat en cours|Appliquer|Ignorer)\b')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def cid(p):
    return re.search(r'#/c/([^/?]+)', p.evaluate('location.hash')).group(1)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch (e) { return { status: r.status, body: t }; } }""", [method, path, body])


def my_char(p):
    items = api(p, 'GET', f'/api/campaigns/{cid(p)}/characters')['body']['items']
    return next(c for c in items if c.get('mine') and c.get('status') == 'active')


def hp(p, char_id):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters/{char_id}')['body']['sheet']['hp']['current']


def sse(text, proposals):
    """Réponse en flux comme le serveur : le bloc de propositions passe dans le texte, retiré dans l'événement de fin."""
    block = '\n\n```grimoire-apply\n' + json.dumps([x['command'] for x in proposals]) + '\n```'
    parts = [text[: len(text) // 2], text[len(text) // 2:], block]
    out = ''.join(f"event: text\ndata: {json.dumps({'d': d})}\n\n" for d in parts)
    out += f"event: done\ndata: {json.dumps({'mode': 'ask', 'text': text, 'proposals': proposals, 'usage': {}, 'stop': 'end_turn'})}\n\n"
    return out


def intercept(ctx, calls, reply):
    def on_ai(route):
        req = route.request
        if req.method != 'POST':
            return route.continue_()
        body = json.loads(req.post_data or '{}')
        calls.append(body)
        text, proposals = reply(body)
        route.fulfill(status=200, headers={'Content-Type': 'text/event-stream; charset=utf-8'}, body=sse(text, proposals))
    # au niveau du contexte : les requêtes passent par le service worker de l'appli
    ctx.route(AI, on_ai)


def open_claude(p, phone):
    if phone:
        p.click('#top [data-a="menu-open"]')
        p.wait_for_selector('dialog.sheet[open] [data-a="claude"]', timeout=5000)
        settle(p, 250)
        p.click('dialog.sheet[open] [data-a="claude"]')
    else:
        p.click('#top [data-key="claude"]')
    p.wait_for_function("location.hash.includes('/claude')", timeout=8000)
    p.wait_for_selector('[data-key="ia6-screen"] .ia6-what', timeout=10000)
    settle(p, 400)


def show_summary(p):
    p.click('[data-key="ia6-what"] summary')
    settle(p, 200)
    return p.inner_text('[data-key="ia6-text"]')


def send(p, text):
    p.fill('#ou-ai-input', text)
    p.click('form[data-form="ou-ai-send"] button[type="submit"]')
    p.wait_for_selector('.ia6-card [data-a="ia6-apply"]', timeout=10000)
    settle(p, 400)


def setup(b, w, lang, user):
    ctx, p = new_page(b, w=w, h=844 if w < 800 else 900, real=True, lang=lang)
    login(p, user)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    assert api(p, 'PUT', '/api/me/secrets/anthropic', {'value': KEY})['status'] == 200
    p.evaluate(f"window.__GDG && window.__GDG.store && window.__GDG.store.invalidate('/api/campaigns/{cid(p)}/ai', {{ exact: true }})")
    return ctx, p


def start_combat(b, char_ids):
    """Le MJ (Noah) lance un combat : les personnages, un PNJ caché aux joueurs, un PNJ visible."""
    cg, pg = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pg, 'noah')
    pg.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    c = cid(pg)
    cur = api(pg, 'GET', f'/api/campaigns/{c}/combat')['body'].get('current')
    if cur:
        api(pg, 'POST', f"/api/campaigns/{c}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}, 'ifVersion': cur['version']})
    combatants = [{'kind': 'pc', 'characterId': i, 'init': 15 - n} for n, i in enumerate(char_ids)]
    combatants += [{'kind': 'npc', 'name': 'Ombre tapie', 'init': 19, 'hidden': True, 'hp': {'current': 9, 'max': 9}}, {'kind': 'npc', 'name': 'Crabe géant', 'init': 8, 'hp': {'current': 20, 'max': 20}}]
    r = api(pg, 'POST', f'/api/campaigns/{c}/combats', {'name': 'La plage', 'combatants': combatants})
    assert r['status'] == 201, r
    cg.close()


@test('IA6 · Claude qui voit l’écran : depuis la fiche (téléphone, français), carte « Appliquer » qui attend le geste, puis le combat sans rien de caché', real=True)
def t_ecran_fr(b):
    ctx, p = setup(b, 390, 'fr', 'remy')
    calls = []
    try:
        me = my_char(p)
        intercept(ctx, calls, lambda body: ('Le crabe t’a pincé : retire 4 PV.', [{'command': '-4 crabe', 'parsed': {'c': 'damage', 'args': {'amount': 4}}, 'preview': None, 'characterId': me['id']}]))
        go(p, f"#/c/{cid(p)}/fiche/{me['id']}")
        p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 500)
        open_claude(p, phone=True)
        assert f"ecran=fiche" in p.evaluate('location.hash') and me['id'] in p.evaluate('location.hash')
        banner = p.inner_text('[data-key="ia6-screen"]')
        assert 'Claude voit ta fiche' in banner and me['name'] in banner and '« Appliquer »' in banner, banner
        summary = show_summary(p)
        assert '<character_sheet' in summary and '<computed_values' in summary and me['name'] in summary, summary[:300]
        no_overflow(p, 'claude écran fiche 390')
        shot(p, 'ia6_fiche_resume_390_fr')
        hp0 = hp(p, me['id'])
        send(p, 'Le crabe m’a pincé, que faire ?')
        # la requête ne porte que l'écran (vue et identifiant), jamais son contenu
        assert calls[-1]['screen'] == {'view': 'fiche', 'id': me['id']}, calls[-1]
        assert set(calls[-1]) <= {'mode', 'input', 'history', 'lang', 'screen', 'characterId', 'entryId'}, calls[-1].keys()
        log = p.inner_text('.ou-log')
        assert 'retire 4 PV' in log and 'grimoire-apply' not in log, log
        card = p.inner_text('.ia6-card')
        assert '-4 crabe' in card and 'Appliquer' in card and 'Ignorer' in card and '→' in card, card
        assert 'rien n’est appliqué sans ton geste' in p.inner_text('.ia6-props')
        settle(p, 800)
        assert hp(p, me['id']) == hp0, 'la carte attend le geste'
        no_overflow(p, 'claude carte 390')
        shot(p, 'ia6_fiche_carte_390_fr')
        p.click('.ia6-card [data-a="ia6-apply"]')
        p.wait_for_selector('.ia6-card[data-state="applied"]', timeout=8000)
        settle(p, 600)
        assert hp(p, me['id']) == hp0 - 4, (hp(p, me['id']), hp0)
        shot(p, 'ia6_fiche_applique_390_fr')
        p.click('#top [data-a="undo"]'); settle(p, 1200)
        assert hp(p, me['id']) == hp0

        # depuis le combat : le PNJ caché par le MJ n'est pas dans ce que Claude reçoit
        start_combat(b, [me['id']])
        go(p, f'#/c/{cid(p)}/combat')
        p.wait_for_selector('.view-combat', timeout=8000); settle(p, 600)
        open_claude(p, phone=True)
        assert 'ecran=combat' in p.evaluate('location.hash')
        banner = p.inner_text('[data-key="ia6-screen"]')
        assert 'Claude voit le combat « La plage »' in banner, banner
        summary = show_summary(p)
        assert 'Crabe géant' in summary and me['name'] in summary and 'Ombre tapie' not in summary, summary[:400]
        assert '"hp":{"current":20' not in summary, 'PV du PNJ cachés au joueur'
        no_overflow(p, 'claude écran combat 390')
        shot(p, 'ia6_combat_resume_390_fr')
        # retirer l'écran : la question part sans lui
        p.click('[data-a="ia6-screen-off"]'); settle(p, 300)
        assert not p.query_selector('[data-key="ia6-screen"]')
        send(p, 'Et maintenant ?')
        assert 'screen' not in calls[-1], calls[-1]
        clean(p)
        assert_clean(p, 'ia6 fr')
    finally:
        try:
            ctx.unroute(AI)
        except Exception:
            pass
        api(p, 'DELETE', '/api/me/secrets/anthropic')
        ctx.close()


@test('IA6 · Claude sees the screen: from combat (PC, English), “Apply” card waits for the tap, then from the sheet', real=True)
def t_ecran_en(b):
    ctx, p = setup(b, 1366, 'en', 'sarah')
    calls = []
    try:
        me = my_char(p)
        start_combat(b, [me['id']])
        intercept(ctx, calls, lambda body: ('The crab is next to you: take 3 damage, or drink a potion.', [
            {'command': '-3 crab', 'parsed': {'c': 'damage', 'args': {'amount': 3}}, 'preview': None, 'characterId': me['id']},
            {'command': '+2', 'parsed': {'c': 'heal', 'args': {'amount': 2}}, 'preview': None, 'characterId': me['id']}]))
        go(p, f'#/c/{cid(p)}/combat')
        p.wait_for_selector('.view-combat', timeout=8000); settle(p, 600)
        open_claude(p, phone=False)
        banner = p.inner_text('[data-key="ia6-screen"]')
        assert 'Claude sees the combat “La plage”' in banner and '“Apply”' in banner, banner
        summary = show_summary(p)
        assert 'Ombre tapie' not in summary and me['name'] in summary, summary[:400]
        hp0 = hp(p, me['id'])
        send(p, 'What should I do on my turn?')
        assert calls[-1]['screen'] == {'view': 'combat', 'id': None} or calls[-1]['screen'] == {'view': 'combat'}, calls[-1]
        assert len(p.query_selector_all('.ia6-card')) == 2
        # l'interface en anglais (le résumé replié est une donnée : la fiche porte ses libellés dans les deux langues)
        for sel in ['[data-key="ia6-screen"]', '.ia6-props']:
            txt = p.evaluate("(s) => { const n = document.querySelector(s).cloneNode(true); n.querySelectorAll('pre').forEach((x) => x.remove()); return n.innerText; }", sel).replace('La plage', '').replace('Crabe géant', '')
            left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
            assert not left, (sel, left)
        assert hp(p, me['id']) == hp0, 'nothing applied before the tap'
        no_overflow(p, 'claude combat 1366')
        shot(p, 'ia6_combat_cartes_1366_en')
        p.locator('.ia6-card').nth(1).locator('[data-a="ia6-skip"]').click()
        p.wait_for_selector('.ia6-card[data-state="skipped"]', timeout=5000)
        p.locator('.ia6-card').nth(0).locator('[data-a="ia6-apply"]').click()
        p.wait_for_selector('.ia6-card[data-state="applied"]', timeout=8000)
        settle(p, 600)
        assert hp(p, me['id']) == hp0 - 3, (hp(p, me['id']), hp0)
        shot(p, 'ia6_combat_applique_1366_en')
        p.click('#top [data-a="undo"]'); settle(p, 1200)
        assert hp(p, me['id']) == hp0

        # from the sheet
        go(p, f"#/c/{cid(p)}/fiche/{me['id']}")
        p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 500)
        open_claude(p, phone=False)
        banner = p.inner_text('[data-key="ia6-screen"]')
        assert 'Claude sees your sheet' in banner and me['name'] in banner, banner
        summary = show_summary(p)
        assert '<computed_values' in summary
        shot(p, 'ia6_fiche_1366_en')
        clean(p)
        assert_clean(p, 'ia6 en')
    finally:
        try:
            ctx.unroute(AI)
        except Exception:
            pass
        api(p, 'DELETE', '/api/me/secrets/anthropic')
        ctx.close()
