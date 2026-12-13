# -*- coding: utf-8 -*-
"""4.0.2 (chantier niveau-5) : passage au niveau 5 par l'assistant de montée de niveau, contre le VRAI serveur
(run.py --real). Noah (MJ) importe le contenu maison d'une fixture inventée (sous-classe de guerrier, historique, dons) ;
une guerrière tieffelin de cette sous-classe maison (dons saisis en bonus, 3 bottes d'arme sur 4) monte au niveau 5 :
- julien, français, téléphone (390 px) ; sarah, anglais, ordinateur (1366 px) ;
- la botte d'arme qui manquait est demandée, les PV des bonus « par niveau » sont annoncés, rien d'impossible n'est
  réclamé pour la sous-classe maison ; récapitulatif juste (59 PV, 5d10) ;
- une seule révision (Ténèbres du legs infernal compris) et le bouton « Annuler » du message ramène au niveau 4 ;
- le formulaire d'objet règle un bonus de dégâts sur « × bonus de maîtrise » : +3 au niveau 5 (Maître d'armes lourdes).
Aucun débordement ; console propre ; captures « niveau5_* »."""
import json
import os
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, ROOT

S = 'dialog.sheet[open]'
FIX = json.load(open(os.path.join(ROOT, 'test', 'shared', 'fixtures', 'niveau-5.json'), encoding='utf-8'))
FRENCH = ['Suivant', 'Retour', 'Récapitulatif', 'Choix', 'Points de vie', 'Bottes d’arme', 'Niveau', 'Fixe', 'bonus de maîtrise', 'PV']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def import_homebrew(b):
    """Noah (MJ) importe le contenu maison de la fixture (une fois par fichier : données neuves)."""
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'noah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    c = cid(p)
    items = api(p, 'GET', f'/api/campaigns/{c}/homebrew')['body']['items']
    if not any(x.get('ref') == 'hb-garrison-blade' for x in items):
        r = api(p, 'POST', f'/api/campaigns/{c}/homebrew/import', FIX['homebrew'])
        assert r['status'] == 200, r
    ctx.close()


def new_fighter(p, name):
    sheet = dict(FIX['guerriere'], name=name)
    r = api(p, 'POST', f'/api/campaigns/{cid(p)}/characters', {'name': name, 'sheet': sheet})
    assert r['status'] == 201, r
    assert r['body']['sheet']['classes'][0]['subclass'] == 'hb-garrison-blade', r['body']['sheet']['classes']
    return r['body']['id']


def char(p, id_):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters/{id_}')['body']


def history(p, id_):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters/{id_}/history')['body']['items']


def open_sheet(p, id_):
    go(p, f'#/c/{cid(p)}/fiche/{id_}')
    p.wait_for_selector('.view-fiche [data-a="f-lvl"]', timeout=10000)
    settle(p, 600)


def step(p):
    return p.inner_text(f'{S} .g2-steph')


def next_step(p):
    p.click(f'{S} [data-sa="next"]'); settle(p, 450)
    err = p.locator(f'{S} [data-key="step-err"]')
    assert not err.count() or not err.inner_text().strip(), f'étape « {step(p)} » : {err.inner_text()}'


def level_up(p, label, lang):
    """Assistant de 4 à 5 ; renvoie le texte du récapitulatif. Vérifie chaque étape."""
    p.click('[data-a="f-lvl"]'); p.wait_for_selector(f'{S}.g2-sheet', timeout=8000); settle(p, 700)
    # étape « classe » : PV fixes 6 + 3 (Con), plus les 2 du don « par niveau », annoncés à part
    fixed = p.inner_text(f'{S} label:has(input[name="method"][value="fixed"])')
    assert '+9' in fixed, fixed
    hint = p.inner_text(f'{S} [data-key="hp-bonus"]')
    assert '+2' in hint and 'Sturdy Frame' in hint, hint
    assert ('more HP from your bonuses' in hint) if lang == 'en' else ('PV de plus' in hint), hint
    assert not p.locator(f'{S} [data-key="ch-subclass"]').count(), 'aucune sous-classe à choisir au niveau 5'
    no_overflow(p, f'{label} classe'); shot(p, f'niveau5_{label}_classe')
    next_step(p)
    # étape « choix » : la 4e botte d'arme, qui manquait déjà au niveau 4
    p.wait_for_selector(f'{S} [data-key="ch-wm"]', timeout=5000)
    miss = p.inner_text(f'{S} [data-key="wm-missing"]')
    assert '3' in miss and '4' in miss, miss
    assert ('Weapon Mastery' in miss) if lang == 'en' else ('bottes d’arme' in miss), miss
    # sans choix : on reste à l'étape, avec un message
    p.click(f'{S} [data-sa="next"]'); settle(p, 400)
    assert p.locator(f'{S} [data-key="ch-wm"]').count(), 'la botte manquante est obligatoire'
    p.click(f'{S} label.g2-pick:has(input[name="masteries"][value="greataxe"])'); settle(p, 250)
    no_overflow(p, f'{label} choix'); shot(p, f'niveau5_{label}_choix')
    for _ in range(3):
        if p.locator(f'{S} [data-sa="go"]').count():
            break
        next_step(p)
    assert p.locator(f'{S} [data-sa="go"]:not([disabled])').count() == 1, p.inner_text(f'{S} .sheet-b')[:800]
    recap = p.inner_text(f'{S} .sheet-b')
    assert '59' in recap and '5d10' in recap, recap[:800]
    no_overflow(p, f'{label} récapitulatif'); shot(p, f'niveau5_{label}_recap')
    return recap


def go_and_undo(p, id_, lang):
    h0 = len(history(p, id_))
    p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")
    p.click(f'{S} [data-sa="go"]')
    p.wait_for_function("document.querySelector('#toasts .toast-t')?.textContent.includes('59')", timeout=10000)
    settle(p, 1200)
    toast = p.inner_text('#toasts')
    assert ('Level 4 → 5' in toast and 'HP maximum 59 (+11 incl. +2 from bonuses)' in toast) if lang == 'en' else ('Niveau 4 → 5' in toast and 'PV max 59 (+11 dont +2 de bonus)' in toast), toast
    s = char(p, id_)['sheet']
    assert s['classes'][0]['level'] == 5 and s['hp'] == {'current': 59, 'max': 59, 'temp': 0}, (s['classes'], s['hp'])
    assert any(x['id'] == 'darkness' for x in s['spells']), [x['id'] for x in s['spells']]
    assert s['masteries'].get('Greataxe') == 'Cleave', s['masteries']
    assert len(history(p, id_)) == h0 + 1, history(p, id_)[:3]
    # « Annuler » du message : toute la montée d'un coup
    undo = p.locator('#toasts .toast:has(.toast-t:text-matches("(Level|Niveau) 4 → 5")) .toast-a')
    assert undo.count() == 1, p.inner_text('#toasts')
    # le moment « Niveau 5 » (plein écran) laisse le message et son bouton au-dessus de lui ; « Annuler » le ferme
    fete = p.locator('.hr-lv').count()
    shot(p, f'niveau5_{lang}_toast')
    undo.click(); settle(p, 1500)
    if fete:
        assert not p.locator('.hr-lv').count(), 'le moment de la montée reste affiché après « Annuler »'
    p.wait_for_function("document.querySelector('#toasts')?.innerText.match(/Undone|Annulé/)", timeout=8000)
    s = char(p, id_)['sheet']
    assert s['classes'][0]['level'] == 4 and s['hp'] == {'current': 48, 'max': 48, 'temp': 0}, (s['classes'], s['hp'])
    assert not any(x['id'] == 'darkness' for x in s['spells'])
    assert len(s['masteries']) == 3
    assert len(history(p, id_)) == h0


@test('niveau 5 (fr) : guerrière de sous-classe maison, assistant au téléphone, botte manquante, une seule annulation', real=True)
def t_niveau5_fr(b):
    import_homebrew(b)
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    id_ = new_fighter(p, 'Brindille')
    try:
        open_sheet(p, id_)
        level_up(p, '390_fr', 'fr')
        go_and_undo(p, id_, 'fr')
        clean(p); assert_clean(p, 'niveau 5 fr')
    finally:
        api(p, 'DELETE', f'/api/campaigns/{cid(p)}/characters/{id_}')
        ctx.close()


@test('niveau 5 (en) : same level up in English at 1366 px (no French word), one undo', real=True)
def t_niveau5_en(b):
    import_homebrew(b)
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    id_ = new_fighter(p, 'Brindille EN')
    try:
        open_sheet(p, id_)
        level_up(p, '1366_en', 'en')
        txt = p.inner_text(f'{S}')
        left = [w for w in FRENCH if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]
        assert not left, f'mots français dans l’assistant : {left}'
        go_and_undo(p, id_, 'en')
        clean(p); assert_clean(p, 'niveau 5 en')
    finally:
        api(p, 'DELETE', f'/api/campaigns/{cid(p)}/characters/{id_}')
        ctx.close()


@test('niveau 5 : bonus de dégâts d’un objet réglé sur « × bonus de maîtrise » (Maître d’armes lourdes), +3 au niveau 5', real=True)
def t_niveau5_bonus(b):
    import_homebrew(b)
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    id_ = new_fighter(p, 'Brindille PB')
    try:
        r = api(p, 'POST', f'/api/campaigns/{cid(p)}/characters/{id_}/actions', {'action': 'advance', 'args': {'classId': 'fighter', 'hp': 'fixed', 'masteries': ['greataxe']}})
        assert r['status'] == 200, r
        open_sheet(p, id_)
        p.wait_for_selector('[data-key="g1-bonuses"] [data-a="g1-item-edit"][data-id="itflame"]', timeout=8000)
        p.locator('[data-key="g1-bonuses"] [data-a="g1-item-edit"][data-id="itflame"]').scroll_into_view_if_needed()
        p.click('[data-key="g1-bonuses"] [data-a="g1-item-edit"][data-id="itflame"]')
        p.wait_for_selector(f'{S}.g1-itemsheet', timeout=8000); settle(p, 500)
        row = p.locator(f'{S}.g1-itemsheet .g1-brow[data-id="bswing1"]')
        assert row.count() == 1
        row.scroll_into_view_if_needed()
        assert row.locator('select[name="bScale"]').input_value() == 'fixed'
        row.locator('input[name="bValue"]').fill('1')
        row.locator('select[name="bScale"]').select_option('pb')
        row.locator('input[name="bLabel"]').fill('Woodcutter Swing')
        no_overflow(p, 'formulaire d’objet'); shot(p, 'niveau5_390_objet_bonus')
        p.click(f'{S}.g1-itemsheet [data-ok]'); settle(p, 1500)
        b1 = next(x for x in char(p, id_)['sheet']['bonuses'] if x['id'] == 'bswing1')
        assert b1.get('perPb') is True and b1['value'] == 1 and b1['source'] == 'feat' and b1['itemId'] == 'itflame', b1
        settle(p, 400)
        card = p.inner_text('[data-key="g1-bonuses"]')
        assert '× bonus de maîtrise (soit +3)' in card, card
        view = p.inner_text('#view')
        assert '2d6+7' in view or '2d6 + 7' in view, 'Arme ardente : 2d6+7 au niveau 5'
        shot(p, 'niveau5_390_bonus_carte')
        clean(p); assert_clean(p, 'niveau 5 bonus')
    finally:
        api(p, 'DELETE', f'/api/campaigns/{cid(p)}/characters/{id_}')
        ctx.close()
