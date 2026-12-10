# -*- coding: utf-8 -*-
"""Atelier d'import (4.0, chantier atelier-import) contre le VRAI serveur (run.py --real). Toutes les fiches sont
INVENTÉES (aucun texte d'un livre) : noah (MJ, français, PC) ouvre l'atelier depuis Réglages → Campagne → Contenu
maison, lit l'avertissement d'usage privé, colle une sous-classe imaginaire (anglais) et un don imaginaire (français)
en un seul collage ; l'aperçu montre deux fiches, la classe, les aptitudes par niveau, les ressources et la table de
sorts ; le sort introuvable de la table se crée en un geste ; il écarte le don, puis enregistre. julien (joueur,
téléphone) monte son druide de niveau 2 au niveau 3 : la sous-classe maison est proposée, choisie ; la fiche montre
ses aptitudes du niveau 3 (pastille « maison », texte), sa ressource et ses sorts toujours préparés. Tout est remis en
état à la fin (serveur partagé). Aucun débordement ; console propre ; captures « atelier_import_* »."""
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

S = 'dialog.sheet[open]'
TOP = 'dialog.sheet[open]:not(.out)'

FOG = """Circle of Whispering Fog
Druid Subclass
Listen to the Grey
Druids of this imaginary circle listen to fog banks and learn their quiet secrets.

Level 3: Circle of Whispering Fog Spells
When you reach a Druid level listed below, you always have these spells prepared.
Druid Level Spells
3 Fog Cloud, Lantern of Nowhere
5 Gaseous Form
Level 3: Veil Step
As a Bonus Action, you step into a nearby patch of fog. You can use this feature a number of times equal to your Wisdom modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.
Level 6: Mist Ward
When you take damage, you can reduce it by 1d10. Once you use this feature, you can't use it again until you finish a Short or Long Rest.
---
Trèfle chanceux
Don d'origine
Une fois par jour, vous trouvez un trèfle à quatre feuilles imaginaire."""

NAMES = ('Circle of Whispering Fog', 'Lantern of Nowhere', 'Trèfle chanceux')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) }; }''', [method, path, body])


def top(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 200)
    return p.locator(TOP).last


def click(p, sel, ms=250):
    p.click(f'{S} {sel}')
    settle(p, ms)


def toast(p):
    p.wait_for_selector('.toast', timeout=6000)
    return ' '.join(p.locator('.toast').all_inner_texts())


@test('atelier d’import : le MJ colle une sous-classe inventée, le joueur la choisit au niveau 3 et voit ses aptitudes et ses sorts', real=True)
def t_atelier_import(b):
    cn, pn = new_page(b, w=1366, h=900, real=True, lang='fr')
    login(pn, 'noah')
    pn.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000); settle(pn, 400)
    pn.evaluate("window.__GDG.i18n.setLang('fr')"); settle(pn, 300)
    cid = pn.evaluate("location.hash.split('/')[2]")
    H = f'/api/campaigns/{cid}/homebrew'
    cj = pj = None
    druid = None
    try:
        # 1. MJ : atelier, avertissement, collage de deux fiches
        go(pn, f'#/c/{cid}/settings/campagne'); pn.wait_for_selector('[data-key="hb-actions"]', timeout=8000); settle(pn, 500)
        pn.locator('[data-key="hb-actions"]').scroll_into_view_if_needed()
        pn.click('[data-a="ai-open"]')
        d = top(pn)
        assert 'Atelier d’import' in d.inner_text()
        notice = d.locator('[data-key="ai-notice"]').inner_text()
        assert 'Contenu privé de ta campagne' in notice and 'jamais dans un export public' in notice, notice
        d.locator('#ai-text').fill(FOG)
        click(pn, '[data-sa="read"]', 500)
        d = top(pn)
        assert '2 fiches lues, 2 prêtes à enregistrer.' in d.locator('[data-key="ai-sum"]').inner_text(), d.locator('[data-key="ai-sum"]').inner_text()
        sub = d.locator('[data-key="ai-0"]').inner_text()
        assert 'Circle of Whispering Fog' in sub and 'Classe : Druid' in sub, sub
        assert '3 aptitudes' in sub and '3 · Veil Step' in sub and '6 · Mist Ward' in sub, sub
        assert 'Veil Step (wis, repos long)' in sub and 'Mist Ward (1, repos court)' in sub, sub
        assert 'Sorts toujours préparés : 3 : Fog Cloud, Lantern of Nowhere · 5 : Gaseous Form' in sub, sub
        assert 'À vérifier' in sub, 'un sort introuvable : fiche à vérifier'
        feat = d.locator('[data-key="ai-1"]').inner_text()
        assert 'Trèfle chanceux' in feat and 'Don' in feat, feat
        no_overflow(pn, 'aperçu de l’atelier')
        shot(pn, 'atelier_import_apercu_1366')
        # 2. le sort introuvable se crée en un geste (formulaire pré-rempli), il rejoint le lot
        miss = d.locator('[data-key="ai-miss-0"]')
        assert 'Créer « Lantern of Nowhere »' in miss.inner_text(), miss.inner_text()
        miss.locator('[data-sa="newspell"]').click(); settle(pn, 500)
        f = top(pn)
        assert f.locator('#f-n').input_value() == 'Lantern of Nowhere'
        f.locator('#f-lvl').select_option('1')
        f.locator('#f-d').fill('Une lanterne pâle et imaginaire flotte à côté de vous.')
        f.locator('[data-ok]').click(); settle(pn, 700)
        d = top(pn)
        assert '3 fiches lues, 3 prêtes à enregistrer.' in d.locator('[data-key="ai-sum"]').inner_text(), d.locator('[data-key="ai-sum"]').inner_text()
        assert not d.locator('[data-key="ai-miss-0"]').count(), 'le sort créé n’est plus introuvable'
        # 3. le don est écarté ; enregistrement du lot
        d.locator('[data-key="ai-1"] [data-sa="skip"]').click(); settle(pn, 300)
        d = top(pn)
        assert 'Écartée' in d.locator('[data-key="ai-1"]').inner_text()
        assert '2 prêtes' in d.locator('[data-key="ai-sum"]').inner_text()
        assert 'Enregistrer 2 fiches' in d.locator('[data-sa="save"]').inner_text()
        click(pn, '[data-sa="save"]', 1200)
        assert 'Import terminé : 2 créée(s), 0 remplacée(s).' in toast(pn), toast(pn)
        items = api(pn, 'GET', H)['body']['items']
        sc = next(x for x in items if x['kind'] == 'sousclasse' and x['data']['n'] == 'Circle of Whispering Fog')
        assert sc['published'] and sc['data']['cls'] == 'Druid', sc
        assert [r['n'] for r in sc['data']['res']] == ['Veil Step', 'Mist Ward'], sc['data']
        assert any(x['kind'] == 'sort' and x['data']['n'] == 'Lantern of Nowhere' for x in items)
        assert not any(x['data']['n'] == 'Trèfle chanceux' for x in items), 'le don écarté n’est pas importé'
        hb = 'hb-' + sc['slug']
        # 4. joueur au téléphone : druide de niveau 2 monté au niveau 3, sous-classe maison proposée
        cj, pj = new_page(b, w=390, h=844, real=True, lang='fr')
        login(pj, 'julien')
        pj.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000); settle(pj, 300)
        assert pj.evaluate("location.hash.split('/')[2]") == cid, 'même campagne que le MJ'
        r = api(pj, 'POST', f'/api/campaigns/{cid}/characters', {'name': 'Brumelin', 'options': {'class': 'druid', 'level': 2, 'species': 'human'}})
        assert r['status'] == 201, r
        druid = r['body']['id']
        go(pj, f'#/c/{cid}/fiche/{druid}'); pj.wait_for_selector('.view-fiche', timeout=10000); settle(pj, 800)
        pj.click('[data-a="f-lvl"]'); pj.wait_for_selector(f'{S} .g2-steph'); settle(pj, 600)
        seen = False
        for _ in range(6):
            opt = pj.locator(f'{S} [data-key="sub-{hb}"]')
            if opt.count():
                seen = True
                txt = opt.inner_text()
                assert 'Circle of Whispering Fog' in txt and 'Contenu maison de la campagne' in txt, txt
                opt.locator('input').check(); settle(pj, 300)
                no_overflow(pj, 'choix de la sous-classe maison')
                shot(pj, 'atelier_import_niveau_390')
            for n in ('cantrips', 'spells', 'prepare'):
                loc = pj.locator(f'{S} label.g2-pick:has(input[name="{n}"]:not(:checked):not(:disabled))')
                if loc.count():
                    loc.first.click(); settle(pj, 150)
            if pj.locator(f'{S} [data-sa="go"]').count():
                break
            click(pj, '[data-sa="next"]', 400)
        assert seen, 'la sous-classe maison est proposée au niveau 3'
        recap = pj.inner_text(f'{S} .sheet-b')
        assert 'Veil Step' in recap, recap[:800]
        click(pj, '[data-sa="go"]', 1800)
        pj.keyboard.press('Escape'); settle(pj, 600)
        ch = api(pj, 'GET', f'/api/campaigns/{cid}/characters/{druid}')['body']
        s = ch['sheet']
        assert s['classes'][0]['subclass'] == hb and s['level'] == 3, s['classes']
        assert hb in s['maison']['sousclasses'], s.get('maison')
        always = sorted(x['id'] for x in s['spells'] if x.get('always'))
        assert 'fog-cloud' in always and 'hb-' + next(x for x in api(pj, 'GET', H)['body']['items'] if x['data']['n'] == 'Lantern of Nowhere')['slug'] in always, always
        # 5. la fiche : aptitudes maison du niveau 3 avec leur texte, ressource suivie
        go(pj, f'#/c/{cid}/fiche/{druid}'); pj.wait_for_selector('.view-fiche', timeout=10000); settle(pj, 1200)
        feats = pj.locator('[data-key="feats"]')
        feats.scroll_into_view_if_needed(); settle(pj, 400)
        ft = feats.inner_text()
        assert 'Circle of Whispering Fog' in ft and 'maison' in ft, ft[:600]
        step = pj.locator('[data-key="ft-hb-Veil Step-3"]')
        assert step.count() == 1, ft[:800]
        step.locator('summary').click(); settle(pj, 300)
        assert 'patch of fog' in step.inner_text(), step.inner_text()
        assert not pj.locator('[data-key="ft-hb-Mist Ward-6"]').count(), 'aptitude de niveau 6 absente au niveau 3'
        assert 'Veil Step' in pj.inner_text('.view-fiche'), 'ressource de la sous-classe sur la fiche'
        no_overflow(pj, 'fiche avec la sous-classe maison')
        shot(pj, 'atelier_import_fiche_390')
        clean(pj); assert_clean(pj, 'julien')
    finally:
        if druid and pj:
            api(pj, 'DELETE', f'/api/campaigns/{cid}/characters/{druid}')
        for x in api(pn, 'GET', H)['body']['items']:
            if x['data']['n'] in NAMES:
                api(pn, 'DELETE', f"{H}/{x['id']}")
        if cj:
            cj.close()
    assert not [x for x in api(pn, 'GET', H)['body']['items'] if x['data']['n'] in NAMES]
    clean(pn); assert_clean(pn, 'noah')
    cn.close()
