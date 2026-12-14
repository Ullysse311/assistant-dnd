# -*- coding: utf-8 -*-
"""4.2 (bilan-fiche), contre le VRAI serveur (run.py --real) : le bilan de session dans une campagne tenue par les
joueurs (personne n'est MJ sur le Grimoire).
1. Rémy (droit de créer donné par l'administrateur) crée une campagne entre joueurs et y invite Sarah (joueuse) et le
   visiteur (invité) ; une session est jouée par l'API (jets publics, un jet privé et un jet « au MJ » de Sarah).
2. Sarah (anglais, PC 1366) ouvre le bilan : brouillon calculé pour le groupe, textes « chaque joueur », pas de bouton
   d'écran de table (aucun écran), rien de privé ; elle retire la ligne des dés puis publie.
3. Rémy (français, téléphone 390) voit le bilan publié avec la ligne retirée, la remet : la note du journal suit.
4. Le visiteur (invité) lit le bilan publié, sans aucun geste.
Aucun débordement, pas d'erreur de console, pas de français dans la version anglaise du chantier."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

SECRET = re.compile(r'SECRET')
NAME = 'Les Veilleurs du Gué'


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def clean(p):  # 404 : bilan pas encore publié (attendu)
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (401|403|404)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def page_as(b, user, w, h, lang):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    return c, p


def join(p, inviter, cid, role='player'):
    inv = api(inviter, 'POST', f'/api/campaigns/{cid}/invites', {'role': role})
    assert inv['status'] == 201, inv
    r = api(p, 'POST', f"/api/invites/{inv['body']['token']}/accept", {})
    assert r['status'] == 201, r


@test('bilan-joueurs : campagne entre joueurs, une joueuse publie le bilan, un autre joueur le corrige, l’invité le lit', real=True)
def t_bilan_joueurs(b):
    ca, pa = page_as(b, 'julien', 1366, 900, 'fr')
    users = api(pa, 'GET', '/api/admin/users')['body']
    items = users['items'] if isinstance(users, dict) else users
    uid = {u['username']: u['id'] for u in items}
    assert api(pa, 'POST', f"/api/admin/campaign-rights/{uid['remy']}", {'confirm': True, 'maxCampaigns': 3})['status'] == 200
    cr, pr = page_as(b, 'remy', 390, 844, 'fr')
    cs, ps = page_as(b, 'sarah', 1366, 900, 'en')
    cv, pv = page_as(b, 'visiteur', 390, 844, 'fr')
    try:
        # ---- 1. la campagne entre joueurs et une session jouée par l'API
        r = api(pr, 'POST', '/api/campaigns/entre-joueurs', {'name': NAME, 'mjHors': 'Max'})
        assert r['status'] == 201, r
        cid = r['body']['id']
        B = f'/api/campaigns/{cid}'
        join(ps, pr, cid)
        join(pv, pr, cid, 'guest')
        api(ps, 'PATCH', '/api/me', {'prefs': {'diceStats': True}})
        sid = api(pr, 'POST', f'{B}/sessions', {'title': 'Night at the ford'})['body']['id']
        api(ps, 'POST', f'{B}/sessions/{sid}/join', {})
        roll = lambda p, body: api(p, 'POST', f'{B}/dice', {'visibility': 'group', **body})  # noqa: E731
        assert roll(ps, {'expr': '1d20+5', 'given': [20], 'label': 'Perception'})['status'] == 201
        roll(pr, {'expr': '1d20+3', 'given': [11], 'label': 'Athlétisme'})
        roll(ps, {'expr': '1d20', 'given': [1], 'label': 'SECRET-PRIVATE', 'visibility': 'private'})
        roll(ps, {'expr': '1d20', 'given': [1], 'label': 'SECRET-GM', 'visibility': 'gm'})
        api(ps, 'POST', f'{B}/sessions/{sid}/feed', {'body': 'The ford is never as shallow as it looks.', 'kind': 'quote', 'data': {'author': 'Sarah'}})
        assert api(pr, 'POST', f'{B}/sessions/{sid}/end', {})['status'] == 200

        # ---- 2. Sarah (anglais, 1366) : brouillon de la table, ligne retirée, publication
        go(ps, f'#/c/{cid}/bilan/{sid}'); settle(ps, 900)
        ps.wait_for_selector('.rc-recap.rc-gmview [data-a="rc-publish"]', timeout=10000)
        txt = ps.inner_text('#view')
        assert not SECRET.search(txt), txt
        assert 'Every player sees this draft' in txt, txt
        assert ps.locator('[data-a="rc-tv"]').count() == 0, 'pas d’écran de table entre joueurs : pas de bouton'
        assert ps.locator('.rc-noscreen').count() == 0, 'pas de lien vers l’écran du MJ'
        assert ps.inner_text('[data-key="t-nat20"] .rc-tval') == '1'
        assert ps.inner_text('[data-key="t-nat1"] .rc-tval') == '0', 'le 1 naturel privé ne compte pas'
        for w in ('chaque', 'joueur', 'publié', 'brouillon'):
            assert not re.search(r'\b' + w + r'\b', txt, re.I), f'français dans la version anglaise : {w}'
        no_overflow(ps, 'bilan entre joueurs 1366 (en)')
        ps.click('[data-key="l-dice"] [data-a="rc-line"]'); settle(ps, 700)
        ps.wait_for_selector('[data-key="l-dice"].rc-off', timeout=6000)
        ps.click('[data-a="rc-publish"]')
        ps.wait_for_selector('.rc-pills .pill.ok', timeout=8000); settle(ps, 400)
        assert 'Guests read the published version' in ps.inner_text('.rc-gm')
        shot(ps, 'bilan_joueurs_sarah_1366_en', full_page=True)
        rec = api(ps, 'GET', f'{B}/sessions/{sid}/recap')['body']
        eid = rec['published']['entryId']
        note = api(ps, 'GET', f'{B}/entries/{eid}')['body']
        assert note['collab'] is True and note['visibility'] == 'group', note
        assert note['data']['snapshot']['rolls']['total'] is None, 'ligne des dés retirée dans la note'

        # ---- 3. Rémy (français, téléphone) : la ligne retirée par Sarah, il la remet ; la note suit
        go(pr, f'#/c/{cid}/bilan/{sid}'); settle(pr, 900)
        pr.wait_for_selector('.rc-recap.rc-gmview [data-key="l-dice"].rc-off', timeout=10000)
        assert 'Publié dans le journal' in pr.inner_text('.rc-pills')
        assert 'Mettre à jour le journal' in pr.inner_text('[data-a="rc-publish"]')
        no_overflow(pr, 'bilan entre joueurs 390 (fr)')
        shot(pr, 'bilan_joueurs_remy_390_fr', full_page=True)
        pr.click('[data-key="l-dice"] [data-a="rc-line"]'); settle(pr, 800)
        pr.wait_for_selector('[data-key="l-dice"]:not(.rc-off)', timeout=6000)
        settle(pr, 500)
        note = api(pr, 'GET', f'{B}/entries/{eid}')['body']
        assert note['data']['snapshot']['rolls']['total'] == 2, note['data']['snapshot']['rolls']

        # ---- 4. le visiteur (invité) lit le bilan publié, sans aucun geste
        go(pv, f'#/c/{cid}/bilan/{sid}'); settle(pv, 900)
        pv.wait_for_selector('.rc-recap [data-key="tiles"]', timeout=10000)
        assert pv.locator('.rc-gmview, [data-a="rc-publish"], [data-a="rc-line"]').count() == 0
        assert not SECRET.search(pv.inner_text('#view'))
        no_overflow(pv, 'bilan publié, invité 390')
        shot(pv, 'bilan_joueurs_invite_390_fr', full_page=True)
        for p, label in ((ps, 'sarah'), (pr, 'remy'), (pv, 'visiteur')):
            clean(p); assert_clean(p, label)
    finally:
        for c in (ca, cr, cs, cv):
            c.close()
