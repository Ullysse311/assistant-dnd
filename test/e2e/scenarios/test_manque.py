# -*- coding: utf-8 -*-
"""4.1 (contenu manquant à la création) contre le VRAI serveur (run.py --real).
Julien (joueur, français, téléphone 390) crée un personnage ; il lui manque des options d'un livre qu'il possède :
1. Espèce : « Il me manque une option » → chemin « Mon Claude prépare le fichier » : le texte pour Claude se copie (il
   demande de ne rien inventer et donne le format) ; la réponse de Claude (bloc de code) est collée, lue, une fiche à
   vérifier est signalée, l'autre refusée (monstre) ; « Ajouter » → l'espèce apparaît, déjà choisie.
2. Historique : chemin « Je le saisis moi-même » (formulaire avec son aide, sans case « Publiée ») → choisi aussitôt.
3. Création menée au bout : la fiche porte l'espèce maison.
4. Montée de niveau 2 → 3 : la sous-classe manquante se saisit à la main depuis l'étape des choix, choisie aussitôt. Noah (MJ, anglais) a reçu la notification, voit « added by »
   dans le contenu maison et le réglage pour couper. Tout est remis en état. Aucun débordement ; console propre."""
import json
import re
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, PASSWORD

S = 'dialog.sheet[open]'
TOP = 'dialog.sheet[open]:not(.out)'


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


def click(p, sel, ms=180):
    p.locator(f'{S} {sel}').last.click()
    settle(p, ms)


def pick_n(p, name, n):
    for _ in range(n):
        loc = p.locator(f'{S} label.g2-pick:has(input[name="{name}"]:not(:checked):not(:disabled))')
        if not loc.count():
            break
        loc.first.click()
        settle(p, 150)


def first_radio(p, name):
    if p.locator(f'{S} input[name="{name}"]:checked').count():
        return
    loc = p.locator(f'{S} label:has(input[name="{name}"])')
    if loc.count():
        loc.first.click()
        settle(p, 150)


def next_step(p):
    p.locator('dialog.sheet[open].g2-create [data-sa="next"]').click(); settle(p, 300)
    err = p.locator('dialog.sheet[open].g2-create [data-key="step-err"]')
    assert not err.count(), err.inner_text()


ANSWER = 'Voici ton fichier :\n```json\n' + json.dumps({'format': 'grimoire-homebrew', 'version': 1, 'items': [
    {'kind': 'espece', 'data': {'n': 'Emberkin', 'fr': 'Braiseux', 'sz': 'Small', 'spd': 30, 'd': 'Petites gens nés près des forges.',
                                'tr': [{'n': 'Ember Skin', 'fr': 'Peau de braise', 'd': 'Tu as la résistance aux dégâts de feu.'}]}},
    {'kind': 'monstre', 'data': {'n': 'Ash Moth'}},
]}, ensure_ascii=False, indent=1) + '\n```\nBon jeu !'


@test('contenu manquant : au téléphone, espèce par le fichier de Claude, historique à la main, fiche créée, sous-classe à la montée de niveau ; MJ prévenu', real=True)
def t_manque(b):
    cn, pn, cid = open_as(b, 'noah', lang='en')
    cj, pj, _ = open_as(b, 'julien', w=390, h=844)
    B = f'/api/campaigns/{cid}'
    hb0 = {x['id'] for x in api(pn, 'GET', f'{B}/homebrew')['body']['items']}
    chars0 = {c['id'] for c in api(pj, 'GET', f'{B}/characters?owner=me')['body']['items']}
    try:
        go(pj, f'#/c/{cid}/fiche')
        pj.wait_for_selector('.view-fiche', timeout=8000); settle(pj, 500)
        if pj.locator('[data-a="f-menu"]').count():
            pj.click('[data-a="f-menu"]')
            pj.wait_for_selector('dialog.sheet[open].fd-fiche-menu', timeout=5000)
            pj.click('dialog.sheet[open].fd-fiche-menu [data-a="esp-new-char"]')
        else:
            pj.click('[data-a="esp-new-char"] >> nth=0')
        pj.wait_for_selector(S); settle(pj, 300)
        pj.fill(f'{S} #f-name', 'Cendre')
        click(pj, '[data-sa="next"]', 600)
        pj.wait_for_selector('dialog.sheet[open].g2-create', timeout=8000); settle(pj, 500)
        # 1. espèce par le fichier de Claude
        box = pj.locator('dialog.sheet[open].g2-create [data-key="mq-espece"]')
        assert 'livre que la campagne n’a pas' in box.inner_text(), box.inner_text()
        no_overflow(pj, 'encart espèce 390')
        box.locator('[data-sa="missing"]').click(); settle(pj, 400)
        M = 'dialog.sheet[open].mq-sheet'
        pj.wait_for_selector(M, timeout=6000)
        m = pj.locator(M)
        assert 'livre que tu possèdes' in m.inner_text() and 'Étape 1 sur 4' in m.inner_text(), m.inner_text()
        assert m.locator('input[name="mq-kind"][value="espece"]').is_checked()
        m.locator('#mq-name').fill('Braiseux')
        shot(pj, 'manque_quoi_390')
        m.locator('[data-sa="go"][data-to="how"]').click(); settle(pj, 300)
        assert 'Je le saisis moi-même' in m.inner_text() and 'Mon Claude prépare le fichier' in m.inner_text()
        no_overflow(pj, 'deux chemins 390')
        shot(pj, 'manque_chemins_390')
        m.locator('[data-sa="go"][data-to="claude"]').click(); settle(pj, 300)
        m.locator('[data-key="mq-prompt"] summary').click(); settle(pj, 200)
        prompt = m.locator('#mq-prompt').input_value()
        assert 'N’invente rien' in prompt and '"format": "grimoire-homebrew"' in prompt and '"kind": "espece"' in prompt and 'Braiseux' in prompt, prompt[:400]
        m.locator('[data-sa="copy"]').click(); settle(pj, 300)
        no_overflow(pj, 'étapes Claude 390')
        shot(pj, 'manque_claude_390')
        m.locator('#mq-text').fill(ANSWER)
        m.locator('[data-sa="read"]').click(); settle(pj, 400)
        txt = m.inner_text()
        assert 'Fiches lues : 2. Prêtes à ajouter : 1.' in txt, txt
        assert 'Braiseux' in txt and 'Ne sera pas ajoutée' in txt, txt
        no_overflow(pj, 'aperçu 390')
        shot(pj, 'manque_apercu_390')
        m.locator('[data-sa="save"]').click()
        pj.wait_for_selector(M, state='detached', timeout=8000); settle(pj, 700)
        sp = pj.locator('dialog.sheet[open].g2-create input[name="species"][value="hb-emberkin"]')
        assert sp.count() and sp.is_checked(), 'espèce ajoutée et choisie'
        assert 'Peau de braise' in pj.inner_text('dialog.sheet[open].g2-create [data-key="sp-hb"]')
        next_step(pj)
        # 2. historique à la main
        pj.locator('dialog.sheet[open].g2-create [data-key="mq-historique"] [data-sa="missing"]').click(); settle(pj, 400)
        m = pj.locator(M)
        m.locator('#mq-name').fill('Forgeron des cendres')
        m.locator('[data-sa="go"][data-to="how"]').click(); settle(pj, 300)
        m.locator('[data-sa="go"][data-to="hand"]').click(); settle(pj, 500)
        f = pj.locator(TOP).last
        assert 'Un paragraphe par élément' in f.inner_text(), f.inner_text()[:300]
        assert not f.locator('[name="published"]').count(), 'pas de case « Publiée » pour un joueur'
        assert f.locator('#f-n').input_value() == 'Forgeron des cendres'
        f.locator('#f-tr').fill('Ability Scores. Force, Constitution, Sagesse\n\nFeat. Robuste')
        no_overflow(pj, 'formulaire à la main 390')
        shot(pj, 'manque_main_390')
        f.locator('[data-ok]').click()
        pj.wait_for_selector(M, state='detached', timeout=8000); settle(pj, 700)
        bg = pj.locator('dialog.sheet[open].g2-create input[name="bg"]:checked')
        assert bg.count() and bg.get_attribute('value').startswith('hb:'), 'historique ajouté et choisi'
        assert 'Forgeron des cendres' in pj.inner_text('dialog.sheet[open].g2-create [data-key="bg-hb"]')
        next_step(pj)
        # 3. la création va au bout
        click(pj, 'label:has(input[name="cls"][value="fighter"])', 300)
        n = int(re.search(r'(\d+)', pj.inner_text(f'{S} [data-key="cl-sk"] legend')).group(1))
        pick_n(pj, 'skills', n)
        if pj.locator(f'{S} input[name="fs"]').count():
            click(pj, 'label:has(input[name="fs"][value="defense"])')
        if pj.locator(f'{S} [data-key="cl-wm"]').count():
            pick_n(pj, 'masteries', int(re.search(r'(\d+)', pj.inner_text(f'{S} [data-key="cl-wm"] legend')).group(1)))
        next_step(pj)
        sel2 = pj.locator(f'{S} select[data-sc="b2"]')
        if sel2.count():
            vals = sel2.first.evaluate("(s) => Array.from(s.options).filter((o) => o.value).map((o) => o.value)")
            sel2.select_option(vals[0]); settle(pj, 150)
            pj.locator(f'{S} select[data-sc="b1"]').select_option(vals[1]); settle(pj, 150)
        next_step(pj)
        next_step(pj)
        pick_n(pj, 'languages', 2)
        click(pj, '[data-sa="create"]', 300)
        pj.wait_for_function("document.querySelector('.esp-fiche-h h1')?.textContent === 'Cendre'", timeout=10000)
        settle(pj, 800)
        c = next(x for x in api(pj, 'GET', f'{B}/characters?owner=me')['body']['items'] if x['name'] == 'Cendre')
        assert c['sheet']['species'] == 'hb-emberkin' and c['sheet']['size'] == 'Small', (c['sheet'].get('species'), c['sheet'].get('size'))
        # 4. montée de niveau (2 → 3) : sous-classe d'un livre, saisie à la main depuis l'étape « Choix », choisie aussitôt
        sh = c['sheet']
        sh['classes'][0]['level'] = 2
        r = api(pj, 'PUT', f"{B}/characters/{c['id']}/sheet", {'sheet': sh, 'label': 'niveau 2 (test)'})
        assert r['status'] == 200, r
        go(pj, f'#/c/{cid}/fiche'); pj.reload(); pj.wait_for_selector('[data-a="f-lvl"]', timeout=10000); settle(pj, 600)
        pj.click('[data-a="f-lvl"]'); pj.wait_for_selector(f'{S}.g2-sheet'); settle(pj, 600)
        for _ in range(5):
            if pj.locator(f'{S} [data-key="ch-sub"]').count():
                break
            pj.locator(f'{S}.g2-sheet [data-sa="next"]').click(); settle(pj, 300)
        sub = pj.locator(f'{S} [data-key="ch-sub"]')
        assert sub.count(), pj.inner_text(f'{S} .sheet-b')[:600]
        sub.locator('[data-sa="missing"]').click(); settle(pj, 400)
        m = pj.locator(M)
        assert m.locator('input[name="mq-kind"][value="sousclasse"]').is_checked()
        m.locator('#mq-name').fill('Chevalier des cendres')
        m.locator('[data-sa="go"][data-to="how"]').click(); settle(pj, 300)
        m.locator('[data-sa="go"][data-to="hand"]').click(); settle(pj, 500)
        f = pj.locator(TOP).last
        assert f.locator('#f-n').input_value() == 'Chevalier des cendres'
        assert not f.locator('[name="published"]').count()
        f.locator('[data-ok]').click()
        pj.wait_for_selector(M, state='detached', timeout=8000); settle(pj, 700)
        on = pj.locator(f'{S}.g2-sheet input[name="sub"]:checked')
        assert on.count() and on.get_attribute('value').startswith('hb-'), 'sous-classe ajoutée et choisie'
        assert 'Chevalier des cendres' in pj.inner_text(f'{S}.g2-sheet [data-key="ch-sub"]')
        no_overflow(pj, 'montée de niveau, sous-classe ajoutée 390')
        shot(pj, 'manque_niveau_390')
        pj.keyboard.press('Escape'); settle(pj, 300)
        clean(pj); assert_clean(pj, 'julien')
        # MJ : notification, auteur, réglage (en anglais)
        ns = api(pn, 'GET', f'/api/notifications?campaign={cid}&limit=50')['body']['items']
        assert any(x['kind'] == 'homebrew_player' and x['payload'].get('ref') == 'hb-emberkin' for x in ns), [x['kind'] for x in ns]
        go(pn, f'#/c/{cid}/settings/campagne')
        pn.wait_for_selector('[data-key="hb-players"]', timeout=10000); settle(pn, 500)
        assert 'Players can add what their character is missing' in pn.inner_text('[data-key="hb-players"]')
        assert 'added by julien' in pn.inner_text('#view').lower(), 'auteur montré au MJ'
        shot(pn, 'manque_mj_1366')
        clean(pn); assert_clean(pn, 'noah')
    finally:
        for x in api(pj, 'GET', f'{B}/characters?owner=me')['body']['items']:
            if x['id'] not in chars0:
                api(pj, 'DELETE', f"{B}/characters/{x['id']}")
        for x in api(pn, 'GET', f'{B}/homebrew')['body']['items']:
            if x['id'] not in hb0:
                api(pn, 'DELETE', f"{B}/homebrew/{x['id']}")
        cn.close(); cj.close()
