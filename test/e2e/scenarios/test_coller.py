# -*- coding: utf-8 -*-
"""Coller un bloc de texte (contenu maison) contre le VRAI serveur (run.py --real) : noah (MJ, anglais, PC) colle un
bloc de stats de monstre (2024, copie de PDF repliée) depuis « Paste a block » : le formulaire s'ouvre rempli et
marqué, il enregistre ; puis, en français au téléphone, il crée un sort et colle un sort en français dans la zone
« Coller un bloc de texte » du formulaire (un bloc de monstre y est refusé), vérifie les champs et enregistre. Les
deux fiches se retrouvent dans le compendium. Tout est remis en état à la fin (serveur partagé). Aucun débordement ;
console propre ; captures « coller_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]:not(.out)'

MONSTER = """Bog Goblin Chief
Small Fey (Goblinoid), Chaotic Neutral
AC 17 Initiative +2 (12)
HP 21 (6d6)
Speed 30 ft., swim 20 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 10 +0 +0 Dex 15 +2 +4 Con 10 +0 +0
Int 10 +0 +0 Wis 8 −1 −1 Cha 10 +0 +0
Skills Stealth +6
Senses Darkvision 60 ft.; Passive Perception 9
Languages Common, Goblin
CR 1 (XP 200; PB +2)
Actions
Multiattack. The goblin makes two attacks, using Scimitar or Shortbow in any combina-
tion.
Scimitar. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage, plus 2
(1d4) Slashing damage if the attack roll had Advantage.
Bonus Actions
Nimble Escape. The goblin takes the Disengage or Hide action."""

SPELL_FR = """Boule de vase
Évocation de niveau 3 (Druide, Magicien)
Temps d’incantation : action
Portée : 45 mètres
Composantes : V, S, M (une poignée de boue
du marais)
Durée : instantanée
Une gerbe de boue brûlante jaillit vers un point que vous choisissez. Chaque créature dans une sphère de
6 mètres de rayon fait un jet de sauvegarde de Dextérité.
Aux niveaux supérieurs. Les dégâts augmentent de 1d6 par niveau au-delà du 3."""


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


def val(d, sel):
    return d.locator(sel).input_value()


def search(p, cid, q):
    go(p, f'#/c/{cid}/regles'); p.wait_for_selector('#ou-srd-q', timeout=8000); settle(p, 600)
    p.fill('#ou-srd-q', q); settle(p, 800)
    return p.inner_text('[data-key="list"]')


@test('coller : le MJ colle un monstre puis un sort (français), vérifie le formulaire rempli et enregistre', real=True)
def t_coller(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='en')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    cid = pn.evaluate("location.hash.split('/')[2]")
    H = f'/api/campaigns/{cid}/homebrew'
    cs = None
    try:
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hb-actions"]', timeout=8000); settle(pn, 500)
        pn.locator('[data-key="hb-actions"]').scroll_into_view_if_needed()
        # 1. « Paste a block » : texte vide refusé, puis bloc de monstre reconnu
        pn.click('[data-a="hb-paste"]')
        d = top(pn)
        assert 'Paste a text block' in d.inner_text()
        d.locator('#f-text').fill('Hello, this is my shopping list.')
        d.locator('[data-ok]').click(); settle(pn, 400)
        assert "doesn’t look like" in d.locator('.form-err').inner_text(), d.locator('.form-err').inner_text()
        d.locator('#f-text').fill(MONSTER)
        ok(pn)
        d = top(pn)
        assert 'New entry: Monster' in d.inner_text() or 'Monster' in d.locator('h2').inner_text(), d.locator('h2').inner_text()
        rep = d.locator('[data-key="hbp-report"]').inner_text()
        assert 'Block read: Monster (in English)' in rep and 'fields filled in' in rep, rep
        assert val(d, '#f-n') == 'Bog Goblin Chief'
        assert (val(d, '#f-ac'), val(d, '#f-hp'), val(d, '#f-hd'), val(d, '#f-cr'), val(d, '#f-sz')) == ('17', '21', '6d6', '1', 'Small')
        assert val(d, '#f-spd') == '30 ft., Swim 20 ft.', val(d, '#f-spd')
        assert (val(d, '#f-str'), val(d, '#f-dex'), val(d, '#f-wis')) == ('10', '15', '8')
        assert val(d, '#f-sv') == 'DEX +4', val(d, '#f-sv')
        assert val(d, '#f-ac_').startswith('Multiattack. The goblin makes two attacks, using Scimitar or Shortbow in any combination.'), val(d, '#f-ac_')
        assert 'Nimble Escape.' in val(d, '#f-ba')
        assert d.locator('.hbp-filled').count() >= 15, d.locator('.hbp-filled').count()
        no_overflow(pn, 'formulaire rempli')
        shot(pn, 'coller_monstre_en_1366')
        ok(pn)
        items = api(pn, 'GET', H)['body']['items']
        mon = next(x for x in items if x['data']['n'] == 'Bog Goblin Chief')
        assert mon['kind'] == 'monstre' and mon['data']['ac'] == 17 and mon['data']['ab'] == [10, 15, 10, 10, 8, 10], mon
        assert [a[0] for a in mon['data']['ac_']] == ['Multiattack', 'Scimitar'] and mon['data']['cr'] == 1, mon['data']
        # 2. au téléphone en français : nouveau sort, collage dans le formulaire
        cs, ps = new_page(b, w=390, h=844, real=True, lang='fr')
        login(ps, 'noah')
        ps.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(ps, 400)
        ps.evaluate("window.__GDG.i18n.setLang('fr')"); settle(ps, 400)
        go(ps, f'#/c/{cid}/settings/campagne'); ps.wait_for_selector('[data-key="hb-actions"]', timeout=8000); settle(ps, 500)
        ps.locator('[data-key="hb-actions"]').scroll_into_view_if_needed()
        ps.click('[data-a="hb-paste"]')
        d = top(ps)
        assert 'Coller un bloc de texte' in d.inner_text() and 'Reconnaître' in d.inner_text()
        no_overflow(ps, 'feuille « Coller un bloc » au téléphone')
        shot(ps, 'coller_feuille_fr_390')
        d.locator('[data-close]').last.click(); settle(ps, 500)
        ps.click('[data-a="hb-new"]')
        top(ps).locator('#f-kind').select_option('sort'); ok(ps)
        d = top(ps)
        d.locator('[data-key="hbp-box"] summary').click(); settle(ps, 200)
        # un bloc de monstre dans un formulaire de sort : refusé, rien n'est rempli
        d.locator('#hbp-text').fill(MONSTER)
        d.locator('[data-hbp="fill"]').click(); settle(ps, 300)
        assert 'ressemble plutôt à : Monstre' in d.locator('[data-hbp="out"]').inner_text(), d.locator('[data-hbp="out"]').inner_text()
        assert val(d, '#f-n') == ''
        d.locator('#hbp-text').fill(SPELL_FR)
        d.locator('[data-hbp="fill"]').click(); settle(ps, 300)
        out = d.locator('[data-hbp="out"]').inner_text()
        assert 'Bloc lu : Sort (en français)' in out and 'Bloc en français' in out, out
        assert (val(d, '#f-n'), val(d, '#f-fr'), val(d, '#f-lvl'), val(d, '#f-sch')) == ('Boule de vase', 'Boule de vase', '3', 'Evocation')
        assert (val(d, '#f-ct'), val(d, '#f-rng'), val(d, '#f-cmp'), val(d, '#f-dur')) == ('Action', '150 feet', 'V S M', 'Instantaneous')
        assert val(d, '#f-mat') == 'une poignée de boue du marais', val(d, '#f-mat')
        assert val(d, '#f-cls') == 'Druid, Wizard'
        assert val(d, '#f-hl') == 'Les dégâts augmentent de 1d6 par niveau au-delà du 3.', val(d, '#f-hl')
        assert val(d, '#f-d').startswith('Une gerbe de boue brûlante jaillit') and '6 mètres de rayon' in val(d, '#f-d'), val(d, '#f-d')
        d.locator('[data-key="hbp-report"]').scroll_into_view_if_needed()
        no_overflow(ps, 'sort collé au téléphone')
        shot(ps, 'coller_sort_fr_390')
        ok(ps)
        items = api(ps, 'GET', H)['body']['items']
        sp = next(x for x in items if x['data']['n'] == 'Boule de vase')
        assert sp['kind'] == 'sort' and sp['data']['lvl'] == 3 and sp['data']['rng'] == '150 feet' and sp['data']['cls'] == ['Druid', 'Wizard'], sp
        # 3. les deux fiches dans le compendium
        assert 'Boule de vase' in search(ps, cid, 'boule de vase')
        assert 'Bog Goblin Chief' in search(ps, cid, 'bog goblin')
        clean(ps); assert_clean(ps, 'noah téléphone')
    finally:
        for x in api(pn, 'GET', H)['body']['items']:
            if x['data']['n'] in ('Bog Goblin Chief', 'Boule de vase'):
                api(pn, 'DELETE', f"{H}/{x['id']}")
        if cs:
            cs.close()
    assert not [x for x in api(pn, 'GET', H)['body']['items'] if x['data']['n'] in ('Bog Goblin Chief', 'Boule de vase')]
    clean(pn); assert_clean(pn, 'noah')
    cn.close()
