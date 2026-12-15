# -*- coding: utf-8 -*-
"""4.2.2 contre le VRAI serveur : « À la table » (barre latérale du PC) avec plus de cinq personnages.
« et N de plus » est un bouton : au clavier (Entrée) comme à la souris, il déplie la suite de la liste, chaque
personnage menant à sa fiche, puis « Voir moins » la replie ; l'état ouvert tient d'un rendu à l'autre. En anglais :
« and N more » / « Show less »."""
from lib import test, new_page, settle, assert_clean, PASSWORD


def open_as(b, user, w, h, lang):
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


def clean(p):
    """La page de connexion demande /api/me avant de se connecter (401 attendu, comme dans les autres scénarios)."""
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])

ETAT = """() => { const vis = (e) => !!(e && e.offsetParent); const d = document.querySelector('#rail details.rail-reste');
  const s = d && d.querySelector('summary');
  return { existe: !!d, ouvert: !!(d && d.open), resume: s ? [...s.children].filter(vis).map((e) => e.textContent.trim()).join('') : null,
    principaux: [...document.querySelectorAll('#rail .rail-table > .rail-table-l > .rail-perso')].length,
    suite: d ? [...d.querySelectorAll('.rail-perso')].filter(vis).map((a) => a.getAttribute('href')) : [] }; }"""


@test('table-et-plus : « et N de plus » déplie toute la table, au clavier, en français et en anglais', real=True)
def t_table_et_plus(b):
    for lang, plus, moins in (('fr', 'et', 'Voir moins'), ('en', 'and', 'Show less')):
        user = 'remy' if lang == 'fr' else 'sarah'
        c, p, cid = open_as(b, user, w=1366, h=900, lang=lang)
        try:
            avant = len([x for x in api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']['items']])
            for i in range(8):
                r = api(p, 'POST', f'/api/campaigns/{cid}/characters', {'name': f'Renfort {lang} {i + 1}'})
                assert r['status'] == 201, f'{lang} : création du personnage ({r})'
            p.evaluate(f"location.hash = '#/c/{cid}/wiki'"); settle(p, 400)
            p.evaluate(f"location.hash = '#/c/{cid}'"); settle(p, 1500)
            e = p.evaluate(ETAT)
            assert e['existe'] and not e['ouvert'] and e['principaux'] == 5, f'{lang} : liste repliée ({e}, {avant} avant)'
            assert e['resume'].startswith(plus + ' ') and e['resume'].split()[1].isdigit(), f'{lang} : « {plus} N … » ({e})'
            n = int(e['resume'].split()[1])
            # au clavier : le résumé prend le focus et Entrée déplie la liste
            p.focus('#rail details.rail-reste > summary'); p.keyboard.press('Enter'); settle(p, 500)
            e = p.evaluate(ETAT)
            assert e['ouvert'] and len(e['suite']) == n and all(f'/c/{cid}/' in h for h in e['suite']), f'{lang} : suite dépliée ({e})'
            assert e['resume'] == moins, f'{lang} : « {moins} » ({e})'
            exp = p.evaluate("document.querySelector('#rail details.rail-reste > summary').matches(':focus-visible, :focus')")
            assert exp, f'{lang} : le focus reste sur le résumé'
            # un nouveau rendu (navigation) garde la liste ouverte
            p.evaluate(f"location.hash = '#/c/{cid}/wiki'"); settle(p, 1200)
            assert p.evaluate(ETAT)['ouvert'], f'{lang} : la liste reste ouverte après navigation'
            # à la souris : la replier
            p.click('#rail details.rail-reste > summary'); settle(p, 400)
            e = p.evaluate(ETAT)
            assert not e['ouvert'] and e['resume'].startswith(plus + ' '), f'{lang} : liste repliée ({e})'
            clean(p)
            assert_clean(p, user)
        finally:
            c.close()


@test('page-commune : l’auteur d’une note partagée la rend commune d’une case, l’autre joueur peut alors la modifier', real=True)
def t_page_commune(b):
    c, p, cid = open_as(b, 'remy', w=1366, h=900, lang='fr')
    c2 = None
    try:
        r = api(p, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Compte rendu partagé', 'body': 'Texte', 'visibility': 'group'})
        assert r['status'] == 201 and not r['body'].get('collab'), f'note partagée, pas commune ({r})'
        eid = r['body']['id']
        p.evaluate(f"location.hash = '#/c/{cid}/wiki/{eid}'"); p.wait_for_selector('[data-a="wk-vis"]', timeout=10000); settle(p, 600)
        p.click('[data-a="wk-vis"]')
        p.wait_for_selector('.wk-collab input[name="collab"]', state='visible', timeout=5000)
        assert not p.is_checked('.wk-collab input[name="collab"]')
        # la case n'est proposée que pour « Groupe »
        p.check('input[name="wkvis"][value="private"]'); settle(p, 200)
        assert not p.is_visible('.wk-collab'), 'case cachée hors « Groupe »'
        p.check('input[name="wkvis"][value="group"]'); settle(p, 200)
        p.check('.wk-collab input[name="collab"]'); p.click('[data-ok]'); settle(p, 1200)
        assert api(p, 'GET', f'/api/campaigns/{cid}/entries/{eid}')['body']['collab'] is True, 'page commune côté serveur'
        clean(p); assert_clean(p, 'remy')
        # l'autre joueur a maintenant le bouton Modifier
        c2, p2, cid2 = open_as(b, 'sarah', w=1366, h=900, lang='en')
        p2.evaluate(f"location.hash = '#/c/{cid}/wiki/{eid}'"); p2.wait_for_selector('.wk-toolbar', timeout=10000); settle(p2, 600)
        assert p2.is_visible('[data-a="wk-edit"]'), 'bouton Modifier pour l’autre joueur'
        clean(p2); assert_clean(p2, 'sarah')
    finally:
        c.close()
        if c2: c2.close()
