# -*- coding: utf-8 -*-
"""Chantier G1 « Personnage » contre le VRAI serveur (run.py --real) : objets personnalisés complets (éditeur, SRD,
équiper, harmoniser, charges, effets déclarés), sac (poids porté, B-20), « Prendre » un objet maison de la campagne,
bonus et détail des calculs, réserves, aptitudes en un geste et propositions du moteur (gestionnaire commun d'act()),
en français (julien, remy) et en anglais (sarah : aucun mot français), au téléphone et sur PC.
Chaque test remet le joueur dans son état d'avant (fiches et entrées créées)."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

FRENCH = ['Ajouter', 'Modifier', 'Retirer', 'Utiliser', 'Propositions', 'Réserve', 'Équipement porté', 'Bonus et calculs', 'Accordé',
          'Sauvegarde', 'Poids porté', 'Harmonis', 'Prendre', 'Objet complet', 'Sans point', 'Détail des calculs', 'Effets déclarés', 'À dire']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def chars(p):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items']


def snap(p):
    return {'cid': cid(p), 'chars': {c['id']: c['sheet'] for c in chars(p)}}


def restore(p, s, entries=()):
    base = re.match(r'(https?://[^/]+)', p.url).group(1)
    p.goto('about:blank'); p.wait_for_timeout(500)
    req = p.context.request
    hdr = {'X-Grimoire': '1', 'Content-Type': 'application/json'}
    for cid_, sheet in s['chars'].items():
        req.fetch(f"{base}/api/campaigns/{s['cid']}/characters/{cid_}/sheet", method='PUT', headers=hdr, data=json.dumps({'sheet': sheet, 'label': 'restauration après test'}))
    for eid in entries:
        req.fetch(f"{base}/api/campaigns/{s['cid']}/entries/{eid}", method='DELETE', headers=hdr)


def toasts(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast-t')).map((e) => e.textContent).join(' | ')")


def close_toasts(p):
    p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")


def sheet_of(p, char_id):
    return next(c for c in chars(p) if c['id'] == char_id)['sheet']


def sopen(p, sel='dialog.sheet[open]'):
    p.wait_for_selector(sel, timeout=6000)
    settle(p, 250)


@test('chantier G1 (fr) : objet personnalisé complet (éditeur, modèle SRD, effets déclarés, équiper, harmoniser, charges), CA et attaque, B-20, 390 px', real=True)
def t_g1_objets(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    s0 = snap(p)
    try:
        tobin = next(c for c in chars(p) if c['name'].startswith('Tobin'))
        go(p, f"#/c/{cid(p)}/sac/{tobin['id']}"); p.wait_for_selector('.view-sac', timeout=8000); settle(p, 600)
        assert p.locator('.g1-carry').count() == 1, 'poids porté et capacité'
        assert '120 lb' in p.inner_text('.g1-carry'), p.inner_text('.g1-carry')
        # --- armure maison : CA 14 + Dex (max 3) = 17 au lieu de 16 (armure de cuir clouté 1.x)
        p.click('[data-a="g1-item-new"]'); sopen(p, 'dialog.sheet[open] .g1-itemform')
        p.fill('dialog.sheet[open] [name="name"]', 'Cuir de wyverne')
        p.check('dialog.sheet[open] [name="isArmor"]'); settle(p, 100)
        assert p.evaluate("document.querySelector('dialog.sheet[open] [name=\"cat\"]').value") == 'armor', 'catégorie suivie'
        p.select_option('dialog.sheet[open] [name="aType"]', 'medium')
        p.fill('dialog.sheet[open] [name="aBase"]', '14'); p.fill('dialog.sheet[open] [name="aMaxDex"]', '3')
        p.fill('dialog.sheet[open] [name="weight"]', '12')
        p.check('dialog.sheet[open] [name="equipped"]')
        assert p.is_hidden('dialog.sheet[open] #g1i-wblock') and p.is_visible('dialog.sheet[open] #g1i-ablock'), 'blocs repliés'
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        sh = sheet_of(p, tobin['id'])
        it = next(x for x in sh['inventory'] if x['name'] == 'Cuir de wyverne')
        assert it['armor'] == {'type': 'medium', 'base': 14, 'maxDex': 3} and it['equipped'] and it['weight'] == 12, it
        # --- arme maison d'après le modèle « Épée longue », +1, effet déclaré « harmonisé »
        p.click('[data-a="g1-item-new"]'); sopen(p, 'dialog.sheet[open] .g1-itemform')
        p.fill('dialog.sheet[open] [name="name"]', 'Épée de Valombre')
        p.fill('dialog.sheet[open] [name="desc"]', 'Forgée à **Valombre**.')
        p.select_option('dialog.sheet[open] [name="rarity"]', 'rare')
        p.check('dialog.sheet[open] [name="attunement"]')
        p.check('dialog.sheet[open] [name="isWeapon"]'); settle(p, 100)
        p.select_option('dialog.sheet[open] [name="wSrd"]', 'longsword'); settle(p, 200)
        assert p.input_value('dialog.sheet[open] [name="wDie"]') == '1d8' and p.input_value('dialog.sheet[open] [name="wVersatile"]') == '1d10'
        p.fill('dialog.sheet[open] [name="wMagic"]', '1')
        p.check('dialog.sheet[open] [name="chargesOn"]'); p.fill('dialog.sheet[open] [name="chargesMax"]', '3'); p.select_option('dialog.sheet[open] [name="chargesReset"]', 'long')
        p.click('dialog.sheet[open] [data-g1="addb"]'); settle(p, 100)
        p.select_option('dialog.sheet[open] .g1-brow [name="bTarget"]', 'save.wis')
        p.fill('dialog.sheet[open] .g1-brow [name="bValue"]', '+1'); p.fill('dialog.sheet[open] .g1-brow [name="bLabel"]', 'Lueur')
        p.select_option('dialog.sheet[open] .g1-brow [name="bWhen"]', 'attuned')
        p.check('dialog.sheet[open] [name="equipped"]')
        shot(p, 'g1_editeur_390')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1800)
        sh = sheet_of(p, tobin['id'])
        sword = next(x for x in sh['inventory'] if x['name'] == 'Épée de Valombre')
        assert sword['weapon']['magic'] == 1 and sword['weapon']['srd'] == 'longsword' and sword['charges'] == {'value': 3, 'max': 3, 'reset': 'long'}, sword
        eff = [x for x in sh['bonuses'] if x.get('itemId') == sword['id']]
        assert len(eff) == 1 and eff[0]['target'] == 'save.wis' and eff[0]['requires'] == {'attuned': True}, eff
        # --- sac : ligne de l'objet, description repliée, charges −1
        row = p.locator('.esp-item', has_text='Épée de Valombre')
        assert row.locator('details.g1-desc-d').count() == 1
        row.locator('[data-a="g1-item-charge"][data-op="use"]').click(); settle(p, 1000)
        assert 'Charges 2/3' in p.locator('.esp-item', has_text='Épée de Valombre').inner_text()
        # fiche de l'objet : harmoniser
        p.locator('.esp-item', has_text='Épée de Valombre').locator('[data-a="g1-item-open"]').click(); sopen(p, 'dialog.sheet[open] .g1-itemview')
        p.click('dialog.sheet[open] [data-g1i="attune"]'); settle(p, 1200)
        assert 'actif' in p.inner_text('dialog.sheet[open] .g1-effs'), p.inner_text('dialog.sheet[open] .g1-effs')
        shot(p, 'g1_objet_390')
        p.keyboard.press('Escape'); settle(p, 300)
        # --- B-20 : même nom, autre catégorie → deux lignes, et le message le dit
        close_toasts(p)
        p.fill('#sac-name', 'Fiole bleue'); p.fill('#sac-qty', '3'); p.select_option('#sac-cat', 'consumable'); p.press('#sac-name', 'Enter'); settle(p, 900)
        p.fill('#sac-name', 'Fiole bleue'); p.fill('#sac-qty', '2'); p.select_option('#sac-cat', 'gear'); p.press('#sac-name', 'Enter'); settle(p, 900)
        assert p.locator('.esp-item', has_text='Fiole bleue').count() == 2
        assert 'nouvelle ligne' in toasts(p), toasts(p)
        # --- ajout rapide reconnu dans le SRD : poids et prix
        p.fill('#sac-name', 'Grappin'); p.fill('#sac-qty', '1'); p.press('#sac-name', 'Enter'); settle(p, 1200)
        hook = next(x for x in sheet_of(p, tobin['id'])['inventory'] if x['name'] == 'Grappin')
        assert hook['weight'] == 4 and hook['value'] == 2 and hook['nameEn'] == 'Grappling Hook', hook
        # --- 2.0 (QA J-04) : un nom qui est aussi celui d'un objet magique du SRD → question ; « Mon objet » garde l'objet maison
        p.fill('#sac-name', 'Pierre porte-bonheur'); p.fill('#sac-qty', '1'); p.select_option('#sac-cat', 'personal'); p.press('#sac-name', 'Enter')
        p.wait_for_function("[...document.querySelectorAll('dialog.sheet[open]')].some((d) => d.textContent.includes('Stone of Good Luck'))", timeout=5000)
        p.click('dialog.sheet[open] [data-close]'); settle(p, 1200)
        stone = next(x for x in sheet_of(p, tobin['id'])['inventory'] if x['name'] == 'Pierre porte-bonheur')
        assert stone.get('cat') == 'personal' and not stone.get('attunement') and not stone.get('rarity'), stone
        # un objet déjà dans le sac (« Corde ») garde sa ligne : +1, pas de doublon
        n0 = sum(1 for x in sheet_of(p, tobin['id'])['inventory'] if x['name'] == 'Corde')
        p.fill('#sac-name', 'Corde'); p.press('#sac-name', 'Enter'); settle(p, 1000)
        assert sum(1 for x in sheet_of(p, tobin['id'])['inventory'] if x['name'] == 'Corde') == n0
        no_overflow(p, 'sac 390')
        shot(p, 'g1_sac_390', full_page=True)
        # --- fiche : CA 17, détail du calcul, attaque de l'épée, équipement porté
        go(p, f"#/c/{cid(p)}/fiche/{tobin['id']}"); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 700)
        assert 'CA 17' in p.inner_text('.esp-vitals .g1-acpill'), p.inner_text('.esp-vitals')
        assert p.locator('.esp-atk', has_text='Épée de Valombre').count() == 1
        assert 'Cuir de wyverne' in p.inner_text('.g1-equip')
        p.click('.esp-vitals .g1-acpill'); sopen(p, 'dialog.sheet[open].g1-exsheet')
        line = p.inner_text('dialog.sheet[open] #g1-ex-ac .g1-ex-line')
        assert line == '14 (Cuir de wyverne) + 3 (Dextérité) = 17', line
        assert 'Lueur' in p.inner_text('dialog.sheet[open] #g1-ex-save-wis'), 'effet harmonisé dans la sauvegarde de Sagesse'
        shot(p, 'g1_detail_calculs_390')
        p.keyboard.press('Escape'); settle(p, 300)
        # B-22 : « sauvegarde d’Intelligence » (élision) pour le lecteur d'écran
        assert 'sauvegarde d’Intelligence' in p.evaluate("Array.from(document.querySelectorAll('.esp-save .sr')).map((e) => e.textContent).join('|')")
        # B-07 : l'éditeur d'armes retire la bonne ligne, même si une autre ligne est vidée
        p.click('[data-a="f-edit"][data-s="weapons"]'); sopen(p, 'dialog.sheet[open] .esp-weapons')
        names = lambda: p.evaluate("Array.from(document.querySelectorAll('dialog.sheet[open] fieldset.esp-weapon [name=\"name\"]')).map((e) => e.value)")
        before = names()
        assert len(before) >= 4, before
        p.fill('dialog.sheet[open] fieldset.esp-weapon >> nth=0 >> [name="name"]', '')
        p.click('dialog.sheet[open] [data-rmw="2"]'); settle(p, 200)
        after = names()
        assert after == ['', before[1]] + before[3:], (before, after)
        p.keyboard.press('Escape'); settle(p, 300)
        # ôter l'armure depuis « Équipement porté » : CA 16 (armure 1.x)
        p.locator('.g1-equip [data-a="g1-item-equip"]').first.click(); settle(p, 1200)
        assert 'CA 16' in p.inner_text('.esp-vitals .g1-acpill'), p.inner_text('.esp-vitals')
        no_overflow(p, 'fiche 390')
        clean(p)
        assert_clean(p, 'objets')
    finally:
        restore(p, s0)
    ctx.close()


@test('chantier G1 (fr) : Mass Baf’ — aptitudes en un geste, réserve (jauge, humeur, ±), proposition Relentless Endurance (Oui), annulation', real=True)
def t_g1_massbaf(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'remy')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    s0 = snap(p)
    try:
        mb = next(c for c in chars(p) if c['name'].startswith('Mass'))
        go(p, f"#/c/{cid(p)}/fiche/{mb['id']}"); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 700)
        feats = p.evaluate("Array.from(document.querySelectorAll('.g1-feats [data-a=\"g1-feat\"]:not([data-nofocus])')).map((e) => e.dataset.id)")
        for f in ['flurry-of-blows', 'patient-defense', 'step-of-the-wind', 'uncanny-metabolism', 'adrenaline-rush', 'relentless-endurance']:
            assert f in feats, feats
        assert p.get_attribute('.g1-feats [data-a="g1-feat"][data-id="relentless-endurance"]', 'disabled') is not None, 'seulement à 0 PV'
        # réserve : création (plafond 6, 4 pains), jauge, humeur, −1
        p.click('.esp-card[data-key="res"] [data-a="g1-stock-add"]'); sopen(p)
        p.fill('dialog.sheet[open] #f-name', 'Pain'); p.fill('dialog.sheet[open] #f-icon', '🍞'); p.fill('dialog.sheet[open] #f-max', '6'); p.fill('dialog.sheet[open] #f-value', '1')
        p.fill('dialog.sheet[open] #f-one', 'Le dernier, on le garde.'); p.fill('dialog.sheet[open] #f-zero', 'Plus de pain : moral en berne.')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
        st = p.locator('.g1-stock', has_text='Pain')
        assert '1/6' in st.inner_text() and 'Le dernier' in st.inner_text(), st.inner_text()
        st.locator('[data-d="-1"]').click(); settle(p, 1000)
        assert 'moral en berne' in p.locator('.g1-stock', has_text='Pain').inner_text()
        # barre de commande : « pain +3 »
        p.fill('#esp-cmd-fiche', 'pain +3'); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 1000)
        assert '3/6' in p.locator('.g1-stock', has_text='Pain').inner_text(), p.locator('.g1-stock', has_text='Pain').inner_text()
        # aptitude : Adrenaline Rush (PV temporaires = maîtrise)
        close_toasts(p)
        p.click('.g1-feats [data-a="g1-feat"][data-id="adrenaline-rush"]'); settle(p, 1200)
        assert 'Adrenaline Rush' in toasts(p), toasts(p)
        assert '+2' in p.inner_text('.esp-hpblock'), p.inner_text('.esp-hpblock')
        # moine : Deflect Attacks cochée → dégâts réduits (1d10 + Dex + niveau ≥ 5), renvoi proposé à 0
        close_toasts(p)
        hp0 = int(p.inner_text('.esp-hp-n'))
        p.click('[data-a="g1-react"][data-k="deflect"]'); settle(p, 200)
        p.fill('#hp-amt', '5'); p.click('.esp-hpform .esp-dmg'); settle(p, 1500)
        assert int(p.inner_text('.esp-hp-n')) == hp0, 'dégâts entièrement parés'
        assert 'Deflect Attacks' in toasts(p), toasts(p)
        assert 'renvoyer' in p.inner_text('.g1-offers'), p.inner_text('.g1-offers')
        p.click('.g1-offers [data-a="g1-offer-no"]'); settle(p, 400)
        assert p.locator('.g1-offers').count() == 0, '« Non merci » : rien d’appliqué'
        assert p.get_attribute('[data-a="g1-react"][data-k="deflect"]', 'aria-pressed') == 'false', 'réaction décochée après usage'
        # à 0 PV : Relentless Endurance proposée (toast et carte), rien d'appliqué tant que le joueur n'a pas dit oui
        close_toasts(p)
        hp = int(p.inner_text('.esp-hp-n'))
        p.fill('#hp-amt', str(hp + 2)); p.click('.esp-hpform .esp-dmg'); settle(p, 1500)
        assert int(p.inner_text('.esp-hp-n')) == 0
        p.wait_for_selector('.g1-offers', timeout=5000)
        assert 'Relentless Endurance' in p.inner_text('.g1-offers')
        assert 'Relentless Endurance' in toasts(p), toasts(p)
        shot(p, 'g1_proposition_390')
        p.click('.g1-offers [data-a="g1-offer-ok"]'); settle(p, 1500)
        assert int(p.inner_text('.esp-hp-n')) == 1, p.inner_text('.esp-hp-n')
        assert p.locator('.g1-offers').count() == 0
        # annuler les deux gestes : de nouveau 0 PV, puis PV d'avant ; la proposition de l'action annulée disparaît
        p.click('#top [data-a="undo"]'); settle(p, 1200)
        assert int(p.inner_text('.esp-hp-n')) == 0
        p.click('#top [data-a="undo"]'); settle(p, 1200)
        assert int(p.inner_text('.esp-hp-n')) == hp, p.inner_text('.esp-hp-n')
        assert p.locator('.g1-offers').count() == 0
        # détail de la vitesse (mètres)
        p.click('.g1-kv[data-k="speed"]'); sopen(p, 'dialog.sheet[open].g1-exsheet')
        assert re.search(r'9 \(Orc\) \+ 3 \(Déplacement sans armure\).* m$', p.inner_text('dialog.sheet[open] #g1-ex-speed .g1-ex-line')), p.inner_text('dialog.sheet[open] #g1-ex-speed')
        p.keyboard.press('Escape'); settle(p, 300)
        # Mon espace : la réserve sur la carte du personnage
        go(p, f"#/c/{cid(p)}/moi"); p.wait_for_selector('.view-moi', timeout=8000); settle(p, 600)
        if p.locator('.esp-charcard').count():
            active = p.evaluate("document.querySelector('.esp-charcard h2')?.textContent || ''")
            if active.startswith('Mass'):
                assert p.locator('.esp-charcard .g1-stock', has_text='Pain').count() == 1
        no_overflow(p, 'moi 390')
        clean(p)
        assert_clean(p, 'mass baf')
    finally:
        restore(p, s0)
    ctx.close()


@test('chantier G1 (en) : sarah — no French left, bonus editor, breakdown, take a homebrew item from the campaign wiki, 1366 and 390', real=True)
def t_g1_en(b):
    # le MJ (noah) crée une fiche « objet » structurée (format convenu avec le chantier H : data.item)
    gctx, g = new_page(b, w=1366, h=900, real=True)
    login(g, 'noah')
    g.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    e = api(g, 'POST', f'/api/campaigns/{cid(g)}/entries', {'type': 'item', 'title': 'Shepherd’s Crook', 'body': 'A crook carved from a [[Valombre]] oak.', 'visibility': 'group',
        'data': {'magic': True, 'item': {'cat': 'magic', 'rarity': 'uncommon', 'attunement': True, 'weight': 4, 'value': 300, 'charges': {'max': 3, 'reset': 'long'},
                 'weapon': {'die': '1d6', 'dmgType': 'bludgeoning', 'props': ['versatile'], 'versatile': '1d8', 'category': 'simple', 'kind': 'melee'},
                 'bonuses': [{'target': 'spellDc', 'value': 1, 'label': 'Crook', 'requires': {'attuned': True}}]}}})['body']
    gctx.close()
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    s0 = snap(p)
    try:
        saz = chars(p)[0]
        go(p, f"#/c/{cid(p)}/sac/{saz['id']}"); p.wait_for_selector('.view-sac', timeout=8000); settle(p, 600)
        p.click('[data-a="g1-take-pick"]'); sopen(p, 'dialog.sheet[open] .g1-takelist')
        p.click(f'dialog.sheet[open] [data-a="item-take"][data-entry="{e["id"]}"]'); p.wait_for_selector('dialog.sheet[open] #f-qty', timeout=6000); settle(p, 300)
        assert 'Saz' in p.inner_text('dialog.sheet[open] >> nth=-1')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1500)
        p.keyboard.press('Escape'); settle(p, 300)
        if p.locator('dialog.sheet[open]').count():
            p.keyboard.press('Escape'); settle(p, 300)
        it = next(x for x in sheet_of(p, saz['id'])['inventory'] if x['name'] == 'Shepherd’s Crook')
        assert it['entryId'] == e['id'] and it['weapon']['die'] == '1d6' and it['charges']['max'] == 3, it
        assert 'Shepherd’s Crook' in p.inner_text('.esp-items')
        shot(p, 'g1_sac_en_1366', full_page=True)
        go(p, f"#/c/{cid(p)}/fiche/{saz['id']}"); p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 700)
        # bonus du joueur
        p.click('[data-a="g1-bonus-add"]'); sopen(p, 'dialog.sheet[open] .g1-bonusform')
        p.select_option('dialog.sheet[open] [name="target"]', 'init'); p.fill('dialog.sheet[open] [name="value"]', '1'); p.fill('dialog.sheet[open] [name="label"]', 'Lucky pebble')
        p.click('dialog.sheet[open] [data-ok]'); settle(p, 1200)
        assert 'Lucky pebble' in p.inner_text('.g1-bonuses'), p.inner_text('.g1-bonuses')
        p.click('.g1-kv[data-k="init"]'); sopen(p, 'dialog.sheet[open].g1-exsheet')
        assert 'Lucky pebble' in p.inner_text('dialog.sheet[open] #g1-ex-init'), p.inner_text('dialog.sheet[open] #g1-ex-init')
        shot(p, 'g1_breakdown_en_1366')
        p.keyboard.press('Escape'); settle(p, 300)
        txt = p.evaluate("document.body.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' ')")
        left = [w for w in FRENCH if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w), txt)]
        assert not left, f'français restant : {left}'
        shot(p, 'g1_fiche_en_1366', full_page=True)
        no_overflow(p, 'fiche en 1366')
        p.set_viewport_size({'width': 390, 'height': 844}); settle(p, 500)
        no_overflow(p, 'fiche en 390')
        shot(p, 'g1_fiche_en_390', full_page=True)
        clean(p)
        assert_clean(p, 'en')
    finally:
        restore(p, s0)
        gctx, g = new_page(b, w=390, h=844, real=True)
        login(g, 'noah')
        g.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
        api(g, 'DELETE', f"/api/campaigns/{cid(g)}/entries/{e['id']}")
        gctx.close()
    ctx.close()
