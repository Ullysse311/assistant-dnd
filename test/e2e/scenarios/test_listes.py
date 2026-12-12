# -*- coding: utf-8 -*-
"""Listes de fiches de règles contre le VRAI serveur (run.py --real) : Julien (joueur francophone, PC) ajoute Boule de feu
à une nouvelle liste depuis sa fiche, crée « Achats prévus » dans Règles → Listes, y met la Corde, note un sort, exporte
en Markdown et en CSV, partage « Achats prévus » avec la table et la lui ouvre ; Rémy (joueur, téléphone) la voit dans
« Partagées avec moi » et y ajoute le Sac sans fond ; Julien retire une fiche puis annule, ouvre la liste depuis sa page
générique, la renomme et la supprime. Noah (MJ, anglais, téléphone) fait sa liste de monstres et l'exporte en CSV.
Aucun débordement ; console propre ; captures « listes_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, first_campaign_dashboard, cocher

TOP = 'dialog.sheet[open]:not(.out)'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def ok(p):
    top(p).locator('[data-ok]').click(); settle(p, 900)


def entry(p, cid, kind, rid):
    go(p, f'#/c/{cid}/regles/{kind}/{rid}'); p.wait_for_selector(f'[data-key="det-{kind}-{rid}"] [data-a="ls-add"]', timeout=8000); settle(p, 500)


def lists_chip(p, cid):
    go(p, f'#/c/{cid}/regles'); p.wait_for_selector('#ou-srd-q', timeout=8000); settle(p, 500)
    p.click('[data-a="ou-srd-filter"][data-f="lists"]'); settle(p, 300)
    p.wait_for_selector('[data-key="ls"]', timeout=8000); settle(p, 300)


def my_lists(p, cid):
    return [x for x in api(p, 'GET', f'/api/campaigns/{cid}/entries?type=list&limit=200')['body']['items'] if x['mine']]


@test('listes : ajout depuis une fiche, notes, export Markdown et CSV, partage à la table qui la complète ; annuler, renommer, supprimer', real=True)
def t_listes(b):
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien'); settle(pj, 600)
    first_campaign_dashboard(pj)
    cid = pj.evaluate("location.hash.split('/')[2]")
    for l in my_lists(pj, cid):
        api(pj, 'DELETE', f"/api/campaigns/{cid}/entries/{l['id']}")
    try:
        # Boule de feu → nouvelle liste « Sorts préparés » depuis sa fiche
        entry(pj, cid, 'sort', 'fireball')
        assert 'Ajouter à une liste' in pj.inner_text('[data-a="ls-add"]')
        pj.click('[data-a="ls-add"]')
        d = top(pj)
        assert 'Tu n’as encore aucune liste.' in d.inner_text()
        d.locator('#ls-newname').fill('Sorts préparés'); ok(pj)
        pj.wait_for_selector('[data-a="ls-add"]:has-text("Dans 1 liste")', timeout=6000)
        # « Achats prévus » créée dans Règles → Listes, puis la Corde depuis sa fiche (case à cocher)
        lists_chip(pj, cid)
        pj.click('[data-a="ls-new"]')
        top(pj).locator('#f-title').fill('Achats prévus'); ok(pj)
        pj.wait_for_selector('#ls-title:has-text("Achats prévus")', timeout=6000)
        assert 'Liste vide' in pj.inner_text('[data-key="ls-noitems"]')
        entry(pj, cid, 'equipement', 'rope')
        pj.click('[data-a="ls-add"]')
        d = top(pj)
        cocher(d.locator('label.check:has-text("Achats prévus") input'))
        assert not d.locator('label.check:has-text("Sorts préparés") input').is_checked()
        ok(pj)
        pj.wait_for_selector('[data-a="ls-add"]:has-text("Dans 1 liste")', timeout=6000)
        # vue d'ensemble, puis « Sorts préparés » : sous-titre traduit, note
        lists_chip(pj, cid)
        txt = pj.inner_text('[data-key="lsl-mine"]')
        assert 'Achats prévus' in txt and 'Sorts préparés' in txt and '1 fiche' in txt, txt
        pj.locator('[data-a="ls-open"]', has_text='Sorts préparés').click(); settle(pj, 400)
        it = pj.locator('[data-key="lsi-sort-fireball"]')
        assert 'Sort · Niveau 3 · Évocation' in it.inner_text(), it.inner_text()
        it.locator('[data-a="ls-note"]').click()
        top(pj).locator('#f-note').fill('Préparé pour la séance 12'); ok(pj)
        assert 'Préparé pour la séance 12' in pj.inner_text('[data-key="lsi-sort-fireball"]')
        # export Markdown et CSV
        with pj.expect_download() as dl:
            pj.click('[data-a="ls-md"]')
        assert dl.value.suggested_filename == 'sorts-prepares.md'
        md = open(dl.value.path(), encoding='utf-8').read()
        assert md.startswith('# Sorts préparés\n') and '## Sorts' in md and '- **Boule de feu (Fireball)** · Niveau 3 · Évocation · Préparé pour la séance 12' in md, md
        with pj.expect_download() as dl:
            pj.click('[data-a="ls-csv"]')
        csv = open(dl.value.path(), encoding='utf-8').read()
        assert csv.startswith('﻿Genre;Nom;Nom anglais;Nom français;Détails;Note') and 'Sort;Boule de feu;Fireball;Boule de feu;Niveau 3 · Évocation;Préparé pour la séance 12' in csv, csv
        no_overflow(pj, 'liste au PC')
        shot(pj, 'listes_detail_fr_1366')
        # « Achats prévus » partagée avec la table, ouverte à ses modifications
        pj.click('[data-a="ls-back"]'); settle(pj, 300)
        pj.locator('[data-a="ls-open"]', has_text='Achats prévus').click(); settle(pj, 400)
        assert pj.locator('[data-key="ls-collab"]').count() == 0, 'pas d’ouverture à la table pour une liste privée'
        pj.locator('[data-key^="lsd-"] [data-a="wk-vis"]').click()
        top(pj).locator('label.wk-visopt:has(input[value="group"])').click(); ok(pj)
        if pj.locator(TOP).count():
            ok(pj)  # confirmation « visible par le groupe », une seule fois par compte
        pj.wait_for_selector('[data-key="ls-collab"] input', timeout=6000)
        cocher(pj, '[data-key="ls-collab"] input'); settle(pj, 900)
        achats = next(l for l in my_lists(pj, cid) if l['title'] == 'Achats prévus')
        assert achats['visibility'] == 'group' and achats['collab'], achats
        # rémy (téléphone) : la liste partagée, il y ajoute le Sac sans fond
        cr, pr = new_page(b, w=390, h=844, real=True)
        login(pr, 'remy'); settle(pr, 800)
        lists_chip(pr, cid)
        txt = pr.inner_text('[data-key="lsl-shared"]')
        assert 'Achats prévus' in txt and 'liste de' in txt, txt
        assert pr.locator('[data-a="ls-open"]', has_text='Sorts préparés').count() == 0, 'liste privée de Julien invisible'
        entry(pr, cid, 'objet', 'bag-of-holding')
        pr.click('[data-a="ls-add"]')
        cocher(top(pr).locator('label.check:has-text("Achats prévus") input')); ok(pr)
        lists_chip(pr, cid)
        pr.locator('[data-a="ls-open"]', has_text='Achats prévus').click(); settle(pr, 400)
        assert pr.locator('.ls-items .ls-item').count() == 2
        assert pr.locator('[data-a="ls-rm"]').count() == 2 and pr.locator('[data-a="ls-rename"]').count() == 0
        no_overflow(pr, 'liste partagée au téléphone')
        shot(pr, 'listes_partagee_fr_390')
        clean(pr); assert_clean(pr, 'remy')
        cr.close()
        # julien : retirer la Corde puis annuler
        lists_chip(pj, cid)
        pj.locator('[data-a="ls-open"]', has_text='Achats prévus').click(); settle(pj, 400)
        assert pj.locator('.ls-items .ls-item').count() == 2
        pj.locator('[data-key="lsi-equipement-rope"] [data-a="ls-rm"]').click(); settle(pj, 900)
        assert pj.locator('[data-key="lsi-equipement-rope"]').count() == 0
        pj.locator('.toast button', has_text='Annuler').first.click(); settle(pj, 1200)
        pj.wait_for_selector('[data-key="lsi-equipement-rope"]', timeout=6000)
        # page générique de la liste (recherche) → « Ouvrir dans les Règles »
        go(pj, f"#/c/{cid}/e/{achats['id']}"); pj.wait_for_selector('[data-key="ls-entry"]', timeout=8000); settle(pj, 500)
        assert pj.locator('[data-key="ls-entry"] .srdref').count() == 2
        pj.locator('[data-key="ls-entry"] a.btn', has_text='Ouvrir dans les Règles').click(); settle(pj, 800)
        pj.wait_for_selector('#ls-title:has-text("Achats prévus")', timeout=8000)
        # renommer, puis supprimer « Sorts préparés »
        pj.click('[data-a="ls-rename"]')
        top(pj).locator('#f-title').fill('Courses à Port-Sable'); ok(pj)
        pj.wait_for_selector('#ls-title:has-text("Courses à Port-Sable")', timeout=6000)
        pj.click('[data-a="ls-back"]'); settle(pj, 300)
        pj.locator('[data-a="ls-open"]', has_text='Sorts préparés').click(); settle(pj, 400)
        pj.click('[data-a="ls-del"]'); ok(pj)
        pj.wait_for_selector('[data-key="lsl-mine"]', timeout=6000)
        assert pj.locator('[data-a="ls-open"]', has_text='Sorts préparés').count() == 0
    finally:
        for l in my_lists(pj, cid):
            api(pj, 'DELETE', f"/api/campaigns/{cid}/entries/{l['id']}")
    clean(pj); assert_clean(pj, 'julien')
    cj.close()


@test('listes : le MJ en anglais au téléphone (monstres de la soirée, export CSV)', real=True)
def t_listes_en(b):
    cn, pn = new_page(b, w=390, h=844, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    try:
        lists_chip(pn, cid)
        assert 'A list is private' in pn.inner_text('[data-key="ls"]')
        pn.click('[data-a="ls-new"]')
        top(pn).locator('#f-title').fill('Tonight’s monsters'); ok(pn)
        pn.wait_for_selector('#ls-title', timeout=6000)
        for rid in ('ogre', 'goblin-warrior'):
            entry(pn, cid, 'monstre', rid)
            pn.click('[data-a="ls-add"]')
            cocher(top(pn).locator('label.check:has-text("Tonight’s monsters") input')); ok(pn)
        lists_chip(pn, cid)
        pn.locator('[data-a="ls-open"]', has_text='Tonight’s monsters').click(); settle(pn, 400)
        assert 'Monster · CR 2 · giant' in pn.inner_text('[data-key="lsi-monstre-ogre"]')
        with pn.expect_download() as dl:
            pn.click('[data-a="ls-csv"]')
        csv = open(dl.value.path(), encoding='utf-8').read()
        assert csv.startswith('﻿Kind,Name,English name,French name,Details,Note') and 'Monster,Ogre,Ogre,' in csv, csv
        no_overflow(pn, 'liste en anglais')
        shot(pn, 'listes_detail_en_390')
    finally:
        for l in my_lists(pn, cid):
            api(pn, 'DELETE', f"/api/campaigns/{cid}/entries/{l['id']}")
    clean(pn); assert_clean(pn, 'noah')
    cn.close()
