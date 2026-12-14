# -*- coding: utf-8 -*-
"""Fiches imprimables contre le VRAI serveur (run.py --real). Julien (joueur, français, téléphone) crée un magicien de
test, imprime les cartes de ses sorts depuis « Mes sorts » (sorts prêts, puis tous les sorts de la fiche, puis une seule
carte par sort), son aide-mémoire depuis le menu de la fiche, puis une liste du compendium (cartes de sorts et bloc
d'un monstre ; les autres fiches sont signalées). Noah (MJ, anglais, PC) imprime le bloc de stats d'un dragon depuis
le compendium (deux colonnes, puis une) et les blocs d'une rencontre (créature du SRD × 3 et PNJ maison). À chaque
fois : l'aperçu, le rendu imprimé (barre d'outils et interface cachées) et, si pdfinfo est là, le nombre de pages du
PDF. Aucun débordement ; console propre ; captures « imprimer_* »."""
import os
import shutil
import subprocess
import tempfile
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, fiche_menu

WIZ = {
    'name': 'Ysolde (test impression)',
    'sheet': {
        'species': 'elf', 'classes': [{'id': 'wizard', 'level': 3}],
        'abilities': {'str': 8, 'dex': 14, 'con': 13, 'int': 16, 'wis': 12, 'cha': 10}, 'skills': {'arcana': 1, 'history': 2},
        'hp': {'max': 17, 'current': 17},
        'spells': [
            {'id': 'fire-bolt', 'n': 'Fire Bolt', 'fr': 'Trait de feu', 'lvl': 0, 'classId': 'wizard'},
            {'id': 'magic-missile', 'n': 'Magic Missile', 'fr': 'Projectile magique', 'lvl': 1, 'classId': 'wizard', 'prepared': True, 'book': True},
            {'id': 'shield', 'n': 'Shield', 'fr': 'Bouclier', 'lvl': 1, 'classId': 'wizard', 'prepared': True, 'book': True},
            {'id': 'detect-magic', 'n': 'Detect Magic', 'fr': 'Détection de la magie', 'lvl': 1, 'classId': 'wizard', 'book': True},
            {'id': 'misty-step', 'n': 'Misty Step', 'fr': 'Foulée brumeuse', 'lvl': 2, 'classId': 'wizard', 'prepared': True, 'book': True},
        ],
    },
}


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def wait_doc(p, sel):
    p.wait_for_selector(f'.view-imprimer {sel}', timeout=12000)
    p.evaluate('document.fonts.ready.then(() => 1)')
    settle(p, 400)


def pdf_pages(p, name):
    """Rendu imprimé : barre d'outils et interface cachées ; nombre de pages du PDF (None sans pdfinfo)."""
    p.emulate_media(media='print')
    try:
        assert not p.locator('.pr-tools').is_visible(), 'barre d’outils imprimée'
        assert not p.locator('#top').is_visible() and not p.locator('#rail').is_visible() and not p.locator('#tabs').is_visible(), 'interface imprimée'
        path = os.path.join(tempfile.gettempdir(), f'{name}.pdf')
        p.pdf(path=path, prefer_css_page_size=True, print_background=False)
    finally:
        p.emulate_media(media='screen')
    if not shutil.which('pdfinfo'):
        return None
    out = subprocess.run(['pdfinfo', path], capture_output=True, text=True).stdout
    size = [ln for ln in out.splitlines() if ln.startswith('Page size')]
    assert size and '(A4)' in size[0], f'format A4 attendu : {size}'
    return int([ln for ln in out.splitlines() if ln.startswith('Pages:')][0].split()[-1])


@test('imprimer : cartes de sorts (personnage, liste), aide-mémoire, blocs de stats du MJ (compendium, rencontre)', real=True)
def t_imprimer(b):
    cj, pj = new_page(b, real=True)
    login(pj, 'julien')
    pj.wait_for_selector('.view-dashboard, .view-accueil, .view-fiche', timeout=10000); settle(pj, 300)
    cid = pj.evaluate("location.hash.split('/')[2]")
    r = api(pj, 'POST', f'/api/campaigns/{cid}/characters', WIZ)
    assert r['status'] in (200, 201), r
    chid = r['body']['id']
    lst = api(pj, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'list', 'title': 'Soirée de jeudi', 'data': {'items': [
        {'k': 'sort', 'id': 'fireball', 'n': 'Fireball', 'fr': 'Boule de feu'}, {'k': 'sort', 'id': 'wish', 'n': 'Wish', 'fr': 'Souhait'},
        {'k': 'monstre', 'id': 'goblin-warrior', 'n': 'Goblin Warrior', 'fr': 'Gobelin combattant'}, {'k': 'equipement', 'id': 'rope', 'n': 'Rope', 'fr': 'Corde'}]}})
    assert lst['status'] in (200, 201), lst
    lid = lst['body']['id']
    try:
        # cartes des sorts prêts depuis « Mes sorts »
        go(pj, f'#/c/{cid}/sorts/{chid}')
        pj.wait_for_selector('.g2-sp-head a[href*="/imprimer/sorts/"]', timeout=10000)
        pj.click('.g2-sp-head a[href*="/imprimer/sorts/"]')
        wait_doc(pj, '.pr-card')
        names = pj.locator('.pr-card .pr-card-h h3').all_inner_texts()
        assert len(names) == 4, names
        assert any('Fire Bolt' in n for n in names) and any('Misty Step' in n for n in names) and not any('Detect Magic' in n for n in names), names
        card = pj.locator('.pr-card', has_text='Magic Missile').first
        assert 'Projectile magique' in card.inner_text() and 'Niveau 1' in card.inner_text() and 'Ysolde' in card.locator('.pr-card-f').inner_text()
        assert 'incantation' in card.inner_text().lower() and 'portée' in card.inner_text().lower()
        assert pj.locator('.pr-tk').count() == 14, 'repères de coupe autour de 4 cartes (2 rangées, 3 colonnes : 8 traits verticaux, 6 horizontaux)'
        assert pj.locator('.pr-cards .ou-attrib').count() == 1, 'attribution au pied de la page'
        assert '4 cartes · 1 page A4' in pj.inner_text('.pr-count')
        no_overflow(pj, 'cartes 390')
        shot(pj, 'imprimer_cartes_fr_390')
        assert pdf_pages(pj, 'imprimer-cartes') in (None, 1)
        # tous les sorts de la fiche (le grimoire compris), puis une seule carte par sort
        pj.click('label:has(input[name="pr-set"][value="all"])'); settle(pj, 600)
        wait_doc(pj, '.pr-card')
        assert 'set=all' in pj.evaluate('location.hash')
        assert pj.locator('.pr-card', has_text='Detect Magic').count() == 1
        assert pj.locator('.pr-card').count() == 5
        pj.click('label:has(input[data-k="cut"])'); settle(pj, 400)
        assert pj.locator('.pr-card').count() == 5
        # aide-mémoire depuis le menu de la fiche
        go(pj, f'#/c/{cid}/fiche/{chid}')
        pj.wait_for_selector('[data-a="f-menu"]', timeout=10000)
        fiche_menu(pj, 'pr-go')
        wait_doc(pj, '.pr-aide')
        t = pj.inner_text('.pr-aide').lower()
        for needle in ['Ysolde', 'Points de vie', 'Classe d’armure', 'Arcana (Arcanes)', 'Niveau 1', 'Magic Missile', 'Dash (Pointe)', 'Blinded (Aveuglé)', 'SRD 5.2.1']:
            assert needle.lower() in t, f'aide-mémoire : {needle!r} absent'
        assert '17' in pj.inner_text('.pr-vitals'), 'PV maximum de la fiche'
        assert pj.locator('.pr-aide-acts li').count() == 12, 'les 12 actions de la version 2024'
        assert '☐☐☐☐' in pj.inner_text('.pr-slots'), 'emplacements du niveau 1 à cocher'
        no_overflow(pj, 'aide 390')
        shot(pj, 'imprimer_aide_fr_390')
        # 4.2 : aperçu à l'échelle de la scène elle-même, même quand les données arrivent après la première mesure
        z = pj.evaluate("""() => { const st = document.querySelector('.view-imprimer .pr-stage'), a4 = 210 * 96 / 25.4;
          return [document.documentElement.style.getPropertyValue('--pr-zoom'), Math.min(1, Math.max(0.3, (st.clientWidth - 2) / a4)).toFixed(3)]; }""")
        assert z[0] == z[1], f'zoom de l’aperçu {z[0]} au lieu de {z[1]} (mesuré sur la scène)'
        assert pdf_pages(pj, 'imprimer-aide') in (None, 1), 'l’aide-mémoire tient sur une page'
        # liste du compendium : cartes des sorts ; la corde et le monstre aux statistiques cachées sont signalés
        go(pj, f'#/c/{cid}/imprimer/liste/{lid}')
        wait_doc(pj, '.pr-card')
        assert pj.locator('.pr-card', has_text='Fireball').count() == 1
        assert pj.locator('.pr-card', has_text='Wish').count() >= 1
        # statistiques du gobelin cachées par le MJ (règle du compendium) : signalé, pas imprimé
        assert pj.locator('.pr-sb').count() == 0, 'pas de bloc pour un monstre aux statistiques cachées'
        notes = pj.inner_text('[data-key="notes"]')
        assert '1 autre fiche' in notes and 'statistiques cachées' in notes, notes
        assert pdf_pages(pj, 'imprimer-liste') in (None, 1), 'une seule page de cartes'
        # le bouton de la liste mène ici
        go(pj, f'#/c/{cid}/regles?f=listes')
        clean(pj)
        assert_clean(pj, 'julien')
    finally:
        api(pj, 'DELETE', f'/api/campaigns/{cid}/characters/{chid}')
        api(pj, 'DELETE', f'/api/campaigns/{cid}/entries/{lid}')
        cj.close()

    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    enc = api(pn, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'encounter', 'title': 'Ambush at the ford', 'data': {'monsters': [
        {'srd': 'goblin-warrior', 'name': 'Goblin Warrior', 'count': 3, 'hp': 10, 'ac': 15}, {'srd': None, 'name': 'Bandit chief', 'count': 1, 'hp': 30, 'ac': 14, 'xp': 200}]}})
    assert enc['status'] in (200, 201), enc
    eid = enc['body']['id']
    try:
        # bloc de stats d'un dragon depuis le compendium : deux colonnes, puis une
        go(pn, f'#/c/{cid}/regles/monstre/adult-black-dragon')
        pn.wait_for_selector('.ou-det-tools a[href*="/imprimer/monstre/"]', timeout=10000)
        pn.click('.ou-det-tools a[href*="/imprimer/monstre/"]')
        wait_doc(pn, '.pr-sb')
        t = pn.inner_text('.pr-sb').lower()
        for needle in ['Adult Black Dragon', 'Legendary Actions', 'Mod', 'Save', 'CR']:
            assert needle.lower() in t, f'bloc : {needle!r} absent'
        assert 'dragon noir' not in t, 'zéro mot français en anglais'
        assert pn.locator('.pr-blocks.cols-2').count() == 1
        assert pn.locator('.pr-sb-ab tbody tr').first.locator('td').nth(2).inner_text().strip() in ('+6', '−6', '+5'), pn.inner_text('.pr-sb-ab')
        no_overflow(pn, 'bloc 1366')
        shot(pn, 'imprimer_bloc_en_1366')
        n2 = pdf_pages(pn, 'imprimer-bloc-2col')
        pn.click('label:has(input[name="pr-cols"][value="1"])'); settle(pn, 400)
        assert pn.locator('.pr-blocks.cols-1').count() == 1
        n1 = pdf_pages(pn, 'imprimer-bloc-1col')
        assert n2 is None or (n2 == 1 and n1 >= n2), (n1, n2)
        # rencontre : la créature du SRD × 3, le PNJ maison en petit bloc
        go(pn, f'#/c/{cid}/rencontres')
        pn.wait_for_selector(f'a[href*="/imprimer/rencontre/{eid}"]', timeout=10000)
        pn.click(f'a[href*="/imprimer/rencontre/{eid}"]')
        wait_doc(pn, '.pr-sb')
        assert pn.locator('.pr-sb').count() == 2
        assert '× 3' in pn.inner_text('.pr-sb:has-text("Goblin Warrior") h3')
        assert 'Bandit chief' in pn.inner_text('.pr-sb-mini')
        assert '2 stat blocks' in pn.inner_text('.pr-count')
        shot(pn, 'imprimer_rencontre_en_1366')
        clean(pn)
        assert_clean(pn, 'noah')
    finally:
        api(pn, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')
        cn.close()
