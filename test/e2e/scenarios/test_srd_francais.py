# -*- coding: utf-8 -*-
"""SRD 5.2.1 officiel en français (4.0, chantier srd-francais) contre le VRAI serveur (run.py --real) : Rémy (joueur,
français, PC 1366) lit « Métal brûlant » (nom officiel) dans les Règles avec son texte français et la mention française
de la licence, puis un objet, un monstre, un chapitre de règles et un don ; l'ancien nom « Chauffer le métal » écrit dans une note y mène encore, et l'aperçu au survol est en
français. Noah (MJ, anglais) lit la même fiche en anglais, sans un mot de français. Noah passé en français lance un
combat : bloc de statistiques et suivi du dragon (actions légendaires, Recharge) en français, feuille « Agir » du gobelin
avec « Cimeterre ». Captures « srd_fr_* » ; console propre."""
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD

POP = '#srd-peek'
FR_ATTR = 'Cette œuvre inclut du matériel issu du System Reference Document 5.2.1'
EN_ATTR = 'This work includes material from the System Reference Document 5.2.1'


def open_as(b, user, w=1366, h=900, lang='fr'):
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
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def detail(p, cid, kind, rid):
    go(p, f'#/c/{cid}/regles/{kind}/{rid}')
    p.wait_for_selector(f'[data-key="det-{kind}-{rid}"]', timeout=10000); settle(p, 600)
    return p.inner_text('#view')


@test('SRD français : Règles, ancien nom et aperçu en français pour Rémy ; rien de changé pour Noah en anglais', real=True)
def t_regles(b):
    cr, pr, cid = open_as(b, 'remy')
    cn, pn, _ = open_as(b, 'noah', lang='en')
    eid = None
    try:
        # sort : nom officiel, champs et texte français, mention française, attribut lang
        txt = detail(pr, cid, 'sort', 'heat-metal')
        assert 'Métal brûlant' in txt, txt[:600]
        assert 'Choisissez un objet manufacturé en métal' in txt, txt[:1500]
        assert FR_ATTR in txt and EN_ATTR not in txt, txt[-800:]
        assert 'Choose a manufactured metal object' not in txt, 'texte anglais remplacé'
        assert pr.locator('#view [lang="fr"]').count() >= 1, 'texte marqué lang="fr"'
        no_overflow(pr, 'sort FR 1366')
        shot(pr, 'srd_fr_sort_1366')
        # objet magique et monstre (statistiques montrées aux joueurs pour l'essai)
        txt = detail(pr, cid, 'objet', 'bag-of-holding')
        assert 'Sac sans fond' in txt and '250 kg' in txt, txt[:1200]
        assert api(pn, 'PATCH', f'/api/campaigns/{cid}', {'settings': {'srdStats': 'always'}})['status'] == 200
        txt = detail(pr, cid, 'monstre', 'goblin-warrior')
        assert 'Combattant gobelin' in txt and 'Cimeterre' in txt and 'Fuite agile' in txt, txt[:1500]
        assert 'Fée (Gobelinoïde) de taille P' in txt, txt[:600]
        no_overflow(pr, 'monstre FR 1366')
        shot(pr, 'srd_fr_monstre_1366')
        # chapitre de règles et don (textes du livre français)
        txt = detail(pr, cid, 'regle', 'r-advantage-disadvantage-disadvantage')
        assert 'Avantage et Désavantage' in txt and 'Il arrive qu’un Test d20 soit modifié' in txt, txt[:1200]
        txt = detail(pr, cid, 'don', 'grappler')
        assert 'Empoigneur' in txt and 'Don général (prérequis : niveau 4 ou supérieur' in txt and 'Vous recevez les bénéfices suivants' in txt, txt[:1200]
        # l'ancien nom (alias) et le nom officiel dans une note : liens vers la fiche, aperçu en français
        body = 'Le forgeron lance [[Chauffer le métal]] puis [[Boule de feu]].'
        r = api(pr, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Notes de forge', 'visibility': 'private', 'body': body})
        assert r['status'] == 201, r
        eid = r['body']['id']
        go(pr, f'#/c/{cid}/wiki/{eid}')
        pr.wait_for_selector('a.elink.srd[data-srd="sort:heat-metal"]', timeout=10000); settle(pr, 400)
        assert pr.locator('a.elink.srd[data-srd="sort:fireball"]').count() == 1
        pr.mouse.move(5, 5); settle(pr, 200)
        pr.hover('a.elink.srd[data-srd="sort:fireball"]')
        pr.wait_for_function(f"() => {{ const e = document.querySelector('{POP}'); return e && !e.hidden && !e.querySelector('.skel'); }}", timeout=6000)
        settle(pr, 200)
        peek = pr.locator(POP).text_content()
        assert 'Boule de feu' in peek and '45 m' in peek and 'Une zébrure éblouissante' in peek, peek
        assert 'A bright streak' not in peek, peek
        shot(pr, 'srd_fr_apercu_1366')
        pr.keyboard.press('Escape'); settle(pr, 200)
        # recherche des Règles : l'ancien nom retrouve la fiche
        go(pr, f'#/c/{cid}/regles')
        pr.wait_for_selector('#view input[type="search"]', timeout=10000)
        pr.fill('#view input[type="search"]', 'chauffer le metal'); settle(pr, 900)
        assert 'Métal brûlant' in pr.inner_text('#view'), pr.inner_text('#view')[:800]
        # Noah, en anglais : la même fiche telle qu'avant
        txt = detail(pn, cid, 'sort', 'heat-metal')
        assert 'Heat Metal' in txt and 'Choose a manufactured metal object' in txt, txt[:1200]
        assert EN_ATTR in txt and FR_ATTR not in txt, txt[-800:]
        assert not re.search(r'Métal brûlant|Choisissez un objet manufacturé', txt), 'aucun texte français pour un joueur en anglais'
        assert pn.evaluate("performance.getEntriesByType('resource').filter((e) => e.name.includes('/data/fr/')).length") == 0, 'fichiers français jamais chargés en anglais'
        shot(pn, 'srd_fr_sort_en_1366')
    finally:
        if eid:
            api(pr, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')
    clean(pr); assert_clean(pr, 'remy')
    clean(pn); assert_clean(pn, 'noah')
    cr.close(); cn.close()


@test('SRD français : combat du MJ en français (suivi du dragon, feuille « Agir » du gobelin)', real=True)
def t_combat(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    B = f'/api/campaigns/{cid}'
    try:
        assert api(pn, 'PATCH', '/api/me', {'lang': 'fr'})['status'] == 200
        pn.reload(); pn.wait_for_selector('body.ready', timeout=15000); settle(pn, 600)
        cur = api(pn, 'GET', f'{B}/combat')['body'].get('current')
        if cur:
            api(pn, 'POST', f"{B}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})
        cb = api(pn, 'POST', f'{B}/combats', {'name': 'Antre rouge', 'combatants': [
            {'kind': 'npc', 'name': 'Dragon rouge', 'init': 21, 'hp': 256, 'ac': 19, 'srd': 'adult-red-dragon'},
            {'kind': 'npc', 'name': 'Gobelin', 'init': 14, 'hp': 10, 'ac': 15, 'srd': 'goblin-warrior'},
            {'kind': 'npc', 'name': 'Bandit', 'init': 8, 'hp': 11, 'ac': 12}]})
        assert cb['status'] == 201, cb
        ids = {x['name']: x['id'] for x in cb['body']['order']}
        go(pn, f'#/c/{cid}/combat')
        drag = f'.so-cb:has([data-a="cb-init"][data-id="{ids["Dragon rouge"]}"])'
        pn.wait_for_selector(f'{drag} .so-mon', timeout=8000); settle(pn, 500)
        box = pn.inner_text(f'{drag} .so-mon')
        for w in ('Assaut incisif', 'Rayons ignés', 'Souffle de feu', 'Boule de feu'):
            assert w in box, (w, box)
        for w in ('Pounce', 'Fiery Rays', 'Fire Breath', 'Fireball'):
            assert w not in box, (w, box)
        # le moteur garde les noms anglais : le bouton porte toujours « Pounce »
        assert pn.locator(f'{drag} [data-act="la"][data-what="Pounce"]').count() == 1
        no_overflow(pn, 'combat FR 1366')
        shot(pn, 'srd_fr_combat_1366')
        pn.click(f'[data-a="cbm-tour"][data-id="{ids["Gobelin"]}"]')
        pn.wait_for_selector('dialog.sheet[open].cbm-sheet', timeout=5000); settle(pn, 300)
        sheet = pn.inner_text('dialog.sheet[open]')
        assert 'Cimeterre' in sheet and 'Arc court' in sheet, sheet
        assert 'Scimitar' not in sheet, sheet
        shot(pn, 'srd_fr_agir_1366')
        pn.keyboard.press('Escape'); settle(pn, 300)
    finally:
        api(pn, 'PATCH', '/api/me', {'lang': 'en'})
    clean(pn); assert_clean(pn, 'noah')
    cn.close()
