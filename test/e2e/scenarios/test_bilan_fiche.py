# -*- coding: utf-8 -*-
"""4.2 (bilan-fiche), contre le VRAI serveur (run.py --real) : la fiche du personnage.
1. « Bottes d'arme » (Weapon Mastery) : sarah (anglais, PC 1366) a une guerrière de niveau 4 importée avec 3 bottes sur 4,
   dont une arme maison. L'encart « To check » le dit ; « Fix » ouvre la section : armes permises, « N of M chosen »,
   règle du guerrier (un choix après un repos long, la table juge), plafond, arme maison décochable ; enregistrement (une
   révision), « Annuler » du bandeau ; après un repos long, le message propose de changer ses bottes. (La vue Fiche ne
   montre que ses propres personnages : un autre joueur n'y voit pas celui-ci.)
2. « À vérifier » : remy (français, téléphone 390) a un moine orc saisi avec une vitesse de base de 60 (l'orc : 30) et deux
   langues. L'encart montre « saisie : 18 m, espèce : 9 m » ; « Corriger » ouvre l'édition du combat ; une fois corrigée,
   la ligne disparaît tout de suite ; même chose pour les langues ; l'encart disparaît.
Chaque test supprime le personnage qu'il a créé. Aucun débordement, console propre, pas de français en anglais."""
import json
import os
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, ROOT

S = 'dialog.sheet[open]'
FIX = json.load(open(os.path.join(ROOT, 'test', 'shared', 'fixtures', 'niveau-5.json'), encoding='utf-8'))
FRENCH = ['Bottes d’arme', 'Corriger', 'À vérifier', 'choisie', 'Guerrier', 'repos long', 'Autres choix', 'hors liste', 'Changer']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def page_as(b, user, w, h, lang):
    c, p = new_page(b, w=w, h=h, real=True, lang=lang)
    login(p, user)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    return c, p


def create(p, name, sheet):
    r = api(p, 'POST', f'/api/campaigns/{cid(p)}/characters', {'name': name, 'sheet': dict(sheet, name=name), 'shareGroup': 'full'})
    assert r['status'] == 201, r
    return r['body']['id']


def sheet_of(p, c, id_):
    return api(p, 'GET', f'/api/campaigns/{c}/characters/{id_}')['body']['sheet']


def open_sheet(p, c, id_):
    go(p, f'#/c/{c}/fiche/{id_}')
    p.wait_for_selector('.view-fiche [data-key="atks"]', timeout=10000)
    settle(p, 600)


def toasts(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast-t')).map((e) => e.textContent).join(' | ')")


def count_text(p):
    return p.inner_text(f'{S} [data-wm-count]')


@test('bilan-fiche : bottes d’arme modifiables sur la fiche (encart, section, plafond, arme maison, annulation, repos long), en anglais, 1366', real=True)
def t_bottes(b):
    cs, ps = page_as(b, 'sarah', 1366, 900, 'en')
    c = cid(ps)
    # la guerrière de la fixture niveau-5, sans son contenu maison (sous-classe, dons) : seule l'arme maison reste
    sheet = {k: v for k, v in FIX['guerriere'].items() if k not in ('build', 'bonuses')}
    sheet.update(classes=[{'id': 'fighter', 'level': 4, 'subclass': 'champion'}], feats=['defense'], languages=['Common', 'Orc', 'Giant'],
                 masteries={'Maul': 'Topple', 'Sickle': 'Nick', 'Mistblade': 'Vex'})
    id_ = create(ps, 'Bramble', sheet)
    try:
        open_sheet(ps, c, id_)
        box = ps.inner_text('[data-key="a-verifier"]')
        assert 'To check' in box and '1 Weapon Mastery choice to make (3 of 4)' in box, box
        assert ps.locator('[data-key="a-verifier"] li').count() == 1, box
        line = ps.inner_text('[data-key="atks"] [data-key="wm"]')
        assert 'Maul, Sickle, Mistblade' in line and '3 of 4 chosen' in line, line
        assert ps.locator('[data-key="atks"] [data-a="f-edit"][data-s="masteries"]').count() == 1
        ps.locator('[data-key="a-verifier"]').scroll_into_view_if_needed(); settle(ps, 200)
        shot(ps, 'bilan_fiche_bottes_encart_1366')
        ps.locator('[data-key="atks"] [data-key="wm"]').scroll_into_view_if_needed(); settle(ps, 200)
        shot(ps, 'bilan_fiche_bottes_attaques_1366')
        # « Fix » ouvre la section des bottes d'arme
        ps.click('[data-key="a-verifier"] [data-a="f-edit"][data-s="masteries"]')
        ps.wait_for_selector(f'{S} [data-wm-count]', timeout=6000); settle(ps, 300)
        txt = ps.inner_text(S)
        assert 'Fighter: after a Long Rest, you can change one of these choices.' in txt, txt
        assert 'your table decides' in txt, txt
        assert '3 of 4 chosen' in count_text(ps), count_text(ps)
        assert ps.locator(f'{S} input[name="wm"]').count() == 39, 'les armes du guerrier (38) et l’arme maison'
        assert ps.locator(f'{S} [data-key="wm-g-other"] input:checked').count() == 1, 'arme maison listée et cochée'
        for w in FRENCH:
            assert w not in txt, f'français dans la version anglaise : {w}'
        # plafond : la 4e botte, puis les autres cases sont hors d'atteinte
        ps.check(f'{S} input[value="w:longsword"]'); settle(ps, 150)
        assert '4 of 4 chosen' in count_text(ps), count_text(ps)
        assert ps.is_disabled(f'{S} input[value="w:rapier"]') and not ps.is_disabled(f'{S} input[value="x:Mistblade"]')
        # l'arme maison se décoche ; un choix remplacé = un changement
        ps.uncheck(f'{S} input[value="x:Mistblade"]'); settle(ps, 150)
        assert not ps.is_disabled(f'{S} input[value="w:rapier"]')
        ps.check(f'{S} input[value="w:rapier"]'); settle(ps, 150)
        assert '4 of 4 chosen' in count_text(ps) and '1 choice changed' in count_text(ps), count_text(ps)
        # deux changements : indiqué (« usually only one »), jamais bloqué
        ps.uncheck(f'{S} input[value="w:sickle"]'); ps.check(f'{S} input[value="w:dagger"]'); settle(ps, 150)
        assert '2 choices changed' in count_text(ps) and 'usually only one after a Long Rest' in count_text(ps), count_text(ps)
        no_overflow(ps, 'bottes 1366')
        shot(ps, 'bilan_fiche_bottes_section_1366')
        ps.click(f'{S} [data-ok]'); settle(ps, 1200)
        assert sheet_of(ps, c, id_)['masteries'] == {'Maul': 'Topple', 'Longsword': 'Sap', 'Rapier': 'Vex', 'Dagger': 'Nick'}, sheet_of(ps, c, id_)['masteries']
        assert ps.locator('[data-key="a-verifier"]').count() == 0, 'point corrigé : l’encart disparaît tout de suite'
        assert '4 of 4 chosen' in ps.inner_text('[data-key="atks"] [data-key="wm"]')
        # une seule révision : « Annuler » rend les trois bottes d'avant (et l'encart revient)
        ps.click('#top [data-a="undo"]'); settle(ps, 1400)
        assert sheet_of(ps, c, id_)['masteries'] == sheet['masteries'], sheet_of(ps, c, id_)['masteries']
        ps.wait_for_selector('[data-key="a-verifier"]', timeout=5000)
        # repos long : le message propose de changer ses bottes ; le bouton ouvre la section
        ps.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")
        ps.click('[data-a="f-long"]'); ps.wait_for_selector(f'{S} [data-ok]', timeout=6000); settle(ps, 200)
        ps.click(f'{S} [data-ok]'); settle(ps, 1400)
        assert 'Long Rest: you can change your Weapon Mastery choices.' in toasts(ps), toasts(ps)
        ps.click('#toasts .toast:has-text("Weapon Mastery choices") .toast-a'); ps.wait_for_selector(f'{S} [data-wm-count]', timeout=6000)
        assert '3 of 4 chosen' in count_text(ps), count_text(ps)
        shot(ps, 'bilan_fiche_bottes_repos_1366')
        ps.click(f'{S} [data-close]'); settle(ps, 300)
        clean(ps)
        assert_clean(ps, 'bottes (sarah)')
    finally:
        api(ps, 'DELETE', f'/api/campaigns/{c}/characters/{id_}')
        cs.close()


@test('bilan-fiche : « À vérifier » sur la fiche (vitesse 60 d’un orc, langues), Corriger ouvre l’édition, le point disparaît, 390', real=True)
def t_a_verifier(b):
    cr, pr = page_as(b, 'remy', 390, 844, 'fr')
    c = cid(pr)
    sheet = dict(FIX['moine'], speed=60, languages=['Commun', 'Orc'])
    id_ = create(pr, 'Orme', sheet)
    try:
        open_sheet(pr, c, id_)
        pr.wait_for_selector('[data-key="a-verifier"]', timeout=6000)
        box = pr.inner_text('[data-key="a-verifier"]')
        assert 'À vérifier' in box, box
        assert re.search(r'Vitesse de base \(saisie : 18\s?m, espèce : 9\s?m\)', box), box
        assert 'Langues : 2 sur 3 au moins' in box, box
        assert 'Bottes' not in box, 'un moine n’a pas de bottes d’arme'
        assert pr.locator('[data-key="atks"] [data-key="wm"]').count() == 0
        no_overflow(pr, 'à vérifier 390')
        pr.locator('[data-key="a-verifier"]').scroll_into_view_if_needed(); settle(pr, 200)
        shot(pr, 'bilan_fiche_a_verifier_390')
        # Corriger (vitesse) : l'édition du combat ; base 30 → la ligne disparaît tout de suite
        pr.click('[data-key="av-speed"] [data-a="f-edit"]'); pr.wait_for_selector(f'{S} [name="speed"]', timeout=6000)
        assert pr.input_value(f'{S} [name="speed"]') == '60'
        pr.fill(f'{S} [name="speed"]', '30'); pr.click(f'{S} [data-ok]'); settle(pr, 1200)
        assert sheet_of(pr, c, id_)['speed'] == 30
        assert pr.locator('[data-key="av-speed"]').count() == 0
        assert pr.locator('[data-key="av-languages"]').count() == 1
        # Corriger (langues) : l'édition des maîtrises et langues ; trois langues → l'encart disparaît
        pr.click('[data-key="av-languages"] [data-a="f-edit"]'); pr.wait_for_selector(f'{S} [name="languages"]', timeout=6000)
        pr.fill(f'{S} [name="languages"]', 'Commun, Orc, Géant'); pr.click(f'{S} [data-ok]'); settle(pr, 1200)
        assert sheet_of(pr, c, id_)['languages'] == ['Commun', 'Orc', 'Géant']
        assert pr.locator('[data-key="a-verifier"]').count() == 0, 'tout est corrigé : plus d’encart'
        shot(pr, 'bilan_fiche_a_verifier_corrige_390')
        clean(pr)
        assert_clean(pr, 'à vérifier (remy)')
    finally:
        api(pr, 'DELETE', f'/api/campaigns/{c}/characters/{id_}')
        cr.close()
