# -*- coding: utf-8 -*-
"""Fiches masquées contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) masque le sort Boule de feu
(Fireball) depuis sa page du compendium (bandeau, pastille « Hidden » dans la recherche, liste des fiches masquées
dans Réglages → Campagne) ; julien (joueur, français, téléphone) ne le trouve plus dans la recherche, son lien direct
affiche l'explication du MJ (sans requête refusée), un « [[Boule de feu]] » d'une note ne mène plus à rien et un lien
précis « [[srd:sort:fireball|…]] » mène à l'explication ; noah le
ré-affiche depuis les réglages et julien le retrouve. Remis en état à la fin (serveur partagé). Aucun débordement ;
console propre ; captures « masquer_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

DET = '[data-key^="det-sort-fireball"]'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def search(p, cid, q):
    go(p, f'#/c/{cid}/regles'); p.wait_for_selector('#ou-srd-q', timeout=8000); settle(p, 600)
    p.fill('#ou-srd-q', q); settle(p, 800)
    return p.locator('[data-key="list"]')


def toast_text(p, needle, timeout=6000):
    p.wait_for_selector(f'.toast:has-text("{needle}")', timeout=timeout)
    return p.locator(f'.toast:has-text("{needle}")').last.inner_text()


@test('masquer : le MJ masque une fiche précise ; le joueur ne la voit plus ; le MJ la ré-affiche', real=True)
def t_masquer(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    before = api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings'].get('hiddenRefs') or {}
    api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'hiddenRefs': {}}})
    cj = None
    eid = None
    try:
        # Noah masque Fireball depuis sa page
        go(pn, f'#/c/{cid}/regles/sort/fireball'); pn.wait_for_selector(DET, timeout=10000); settle(pn, 500)
        btn = pn.locator(f'{DET} [data-a="hid-toggle"]')
        assert btn.inner_text().strip() == 'Hide for this campaign', btn.inner_text()
        btn.click(); settle(pn, 800)
        assert '“Fireball” is hidden from players.' in toast_text(pn, 'hidden from players')
        pn.wait_for_selector(f'{DET} [data-key="hid-banner"]', timeout=6000)
        assert pn.locator(f'{DET} [data-a="hid-toggle"]').inner_text().strip() == 'Show again'
        assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings']['hiddenRefs'] == {'sort': ['fireball']}
        # « Annuler » dans le message, puis de nouveau masquée
        pn.locator('.toast:has-text("hidden from players") .toast-a').click(); settle(pn, 900)
        assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings'].get('hiddenRefs') == {}
        assert pn.locator(f'{DET} [data-key="hid-banner"]').count() == 0
        pn.locator(f'{DET} [data-a="hid-toggle"]').click(); settle(pn, 900)
        pn.wait_for_selector(f'{DET} [data-key="hid-banner"]', timeout=6000)
        no_overflow(pn, 'fiche masquée au PC')
        shot(pn, 'masquer_fiche_mj_en_1366')
        # recherche du MJ : la fiche reste, marquée
        lst = search(pn, cid, 'fireball')
        row = lst.locator('[data-key="r-sort-fireball"]')
        assert row.count() == 1 and row.locator('.hid-pill').count() == 1, lst.inner_text()
        # Réglages → Campagne : la liste des fiches masquées
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hid-set"]', timeout=8000); settle(pn, 600)
        hs = pn.locator('[data-key="hid-set"]')
        hs.scroll_into_view_if_needed(); settle(pn, 300)
        assert 'Fireball' in hs.inner_text() and hs.locator('[data-a="hid-show"]').count() == 1, hs.inner_text()
        shot(pn, 'masquer_reglages_en_1366')
        clean(pn); assert_clean(pn, 'noah masque')

        # Julien, joueur francophone au téléphone
        cj, pj = new_page(b, w=390, h=844, real=True)
        login(pj, 'julien'); settle(pj, 800)
        lst = search(pj, cid, 'boule de feu')
        assert lst.locator('[data-key="r-sort-fireball"]').count() == 0, lst.inner_text()
        lst = search(pj, cid, 'bouclier')
        assert lst.locator('[data-key="r-sort-shield"]').count() == 1, 'les autres sorts restent'
        go(pj, f'#/c/{cid}/regles/sort/fireball'); pj.wait_for_selector('[data-key="det-hidden"]', timeout=8000); settle(pj, 400)
        assert 'Le MJ a masqué cette fiche pour la campagne.' in pj.inner_text('[data-key="det-hidden"]')
        no_overflow(pj, 'fiche masquée au téléphone')
        shot(pj, 'masquer_joueur_fr_390')
        # dans une note : « [[Boule de feu]] » ne mène plus à la règle, « [[Bouclier]] » si ; le lien précis
        # « [[srd:sort:fireball|…]] » reste un lien, qui mène à l'explication du MJ
        r = api(pj, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Notes de sorts', 'visibility': 'private', 'body': 'Le mage lance [[Boule de feu]] puis [[Bouclier]] ; voir [[srd:sort:fireball|le sort]].'})
        assert r['status'] == 201, r
        eid = r['body']['id']
        go(pj, f'#/c/{cid}/wiki/{eid}')
        pj.wait_for_selector('a.elink.srd[data-srd="sort:shield"]', timeout=10000); settle(pj, 400)
        assert pj.locator('.elink.missing', has_text='Boule de feu').count() == 1
        pj.click('a.elink.srd[data-srd="sort:fireball"]'); settle(pj, 700)
        pj.wait_for_selector('[data-key="det-hidden"]', timeout=6000)
        assert 'Le MJ a masqué cette fiche' in pj.inner_text('[data-key="det-hidden"]')
        clean(pj); assert_clean(pj, 'julien (fiche masquée)')
        # (un joueur resté sur la page d'une fiche que le MJ masque à ce moment-là voit l'explication après un 404
        # « ref_hidden » : la console le note, d'où ce retour à la liste avant les gestes suivants du MJ)
        go(pj, f'#/c/{cid}/regles'); settle(pj, 500)

        # Noah ré-affiche depuis les réglages
        pn.locator('[data-key="hid-set"] [data-a="hid-show"]').click(); settle(pn, 900)
        assert '“Fireball” is visible again.' in toast_text(pn, 'visible again')
        pn.wait_for_selector('[data-key="hid-none"]', timeout=6000)
        assert api(pn, 'GET', f'/api/campaigns/{cid}')['body']['settings'].get('hiddenRefs') == {}
        # deux fiches masquées : « Tout ré-afficher » (avec confirmation)
        api(pn, 'PUT', f'/api/campaigns/{cid}/reference/sort/fireball/hidden', {'hidden': True})
        api(pn, 'PUT', f'/api/campaigns/{cid}/reference/monstre/goblin-warrior/hidden', {'hidden': True})
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hid-set"] [data-a="hid-clear"]', timeout=8000); settle(pn, 400)
        assert pn.locator('[data-key="hid-set"] [data-a="hid-show"]').count() == 2
        pn.click('[data-key="hid-set"] [data-a="hid-clear"]')
        pn.wait_for_selector('dialog.sheet[open]:not(.out) [data-ok]', timeout=6000); settle(pn, 200)
        pn.locator('dialog.sheet[open]:not(.out) [data-ok]').last.click(); settle(pn, 900)
        assert 'All 2 entries are visible again.' in toast_text(pn, 'visible again.')
        pn.wait_for_selector('[data-key="hid-none"]', timeout=6000)
        # Julien la retrouve
        lst = search(pj, cid, 'boule de feu')
        pj.wait_for_selector('[data-key="r-sort-fireball"]', timeout=8000)
        clean(pj); assert_clean(pj, 'julien (fiche ré-affichée)')
        clean(pn); assert_clean(pn, 'noah ré-affiche')
    finally:
        api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'hiddenRefs': before}})
        if eid and cj:
            api(pj, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')
        if cj:
            cj.close()
        cn.close()
