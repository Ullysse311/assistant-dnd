# -*- coding: utf-8 -*-
"""Passé du personnage en création guidée contre le VRAI serveur (run.py --real) : Julien (français, téléphone)
crée une barbare naine soldate ; à l'étape finale, il ouvre « Passé du personnage », tire tout, relance puis annule,
relance une ligne, réécrit la naissance, ajoute et retire des événements marquants, ajoute des notes libres ; un
nouveau rendu (alignement) ne perd rien ; la fiche créée porte le passé dans ses notes (titre, une puce par ligne).
Sarah (anglais, PC) tire un passé en anglais, sans un mot de français, et le retrouve dans ses notes.
Aucun débordement ; console propre ; captures « passe_* »."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, fiche_menu

S = 'dialog.sheet[open]'
ST = f'{S} [data-key="f-story"]'
PARTS = ['birth', 'family', 'siblings', 'childhood', 'vocation', 'bond', 'reason']


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def cid(p):
    return p.evaluate("location.hash.split('/')[2]")


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      let j = null; try { j = await r.json(); } catch (e) { /* vide */ } return { status: r.status, body: j }; }""", [method, path, body])


def chars(p):
    return api(p, 'GET', f'/api/campaigns/{cid(p)}/characters?owner=me')['body']['items']


def cleanup(p, keep):
    for c in chars(p):
        if c['id'] not in keep:
            api(p, 'DELETE', f'/api/campaigns/{cid(p)}/characters/{c["id"]}')


def click(p, sel, ms=200):
    p.click(f'{S} {sel}')
    settle(p, ms)


def pick_n(p, name, n):
    for _ in range(n):
        loc = p.locator(f'{S} label.g2-pick:has(input[name="{name}"]:not(:checked):not(:disabled))')
        if not loc.count():
            break
        loc.first.click()
        settle(p, 150)


def next_step(p):
    click(p, '[data-sa="next"]', 300)
    err = p.locator(f'{S} [data-key="step-err"]')
    assert not err.count(), err.inner_text()


def roll_abilities(p):
    """Méthode « Tirage » : six fois 4d6, puis répartition des résultats (échange, puis selon la classe)."""
    click(p, 'label:has(input[name="method"][value="random"])', 300)
    assert not p.locator(f'{S} .g2-abs select').count(), 'pas de liste avant le tirage'
    click(p, '[data-sa="roll"]', 300)
    sels = p.locator(f'{S} .g2-abs select[data-sc="std"]')
    assert sels.count() == 6, sels.count()
    rolls = [int(x.split(' ')[0]) for x in p.inner_text(f'{S} .g2-rolls').split(' · ')]
    assert len(rolls) == 6 and all(3 <= r <= 18 for r in rolls), rolls
    cur = lambda: [int(sels.nth(i).input_value()) for i in range(6)]
    assert sorted(cur()) == sorted(rolls), (cur(), rolls)
    # choisir pour CHA la valeur de FOR : les deux s'échangent, le total des six résultats ne change pas
    before = cur()
    sels.nth(5).select_option(str(before[0])); settle(p, 200)
    after = cur()
    assert sorted(after) == sorted(rolls) and after[5] == before[0], (before, after)
    click(p, '[data-sa="rollbyclass"]', 300)
    final = cur()
    assert sorted(final) == sorted(rolls) and final[0] == max(rolls), ('FOR en premier pour un barbare', final, rolls)


def to_finish(p, name, species, bg, cls, method=None):
    """Nouveau personnage → création guidée, jusqu'à l'étape finale (non-lanceur, choix valables)."""
    go(p, f'#/c/{cid(p)}/fiche')
    p.wait_for_selector('.view-fiche', timeout=8000); settle(p, 500)
    if p.locator('[data-a="f-menu"]').count():
        fiche_menu(p, 'esp-new-char')
    else:
        p.click('[data-a="esp-new-char"] >> nth=0')
    p.wait_for_selector(S)
    p.fill(f'{S} #f-name', name)
    click(p, '[data-sa="next"]', 600)
    p.wait_for_selector('dialog.sheet[open].g2-create', timeout=8000); settle(p, 300)
    click(p, f'label:has(input[name="species"][value="{species}"])', 300)
    next_step(p)
    click(p, f'label:has(input[name="bg"][value="{bg}"])', 300)
    if p.locator(f'{S} input[name="gs"]').count():
        p.locator(f'{S} label:has(input[name="gs"])').first.click(); settle(p, 150)
    next_step(p)
    click(p, f'label:has(input[name="cls"][value="{cls}"])', 300)
    pick_n(p, 'skills', 2)
    if p.locator(f'{S} [data-key="cl-wm"]').count():
        pick_n(p, 'masteries', int(re.search(r'(\d+)', p.inner_text(f'{S} [data-key="cl-wm"] legend')).group(1)))
    next_step(p)
    if method == 'random':
        roll_abilities(p)
    vals = p.locator(f'{S} select[data-sc="b2"]').first.evaluate("(s) => Array.from(s.options).filter((o) => o.value).map((o) => o.value)")
    p.locator(f'{S} select[data-sc="b2"]').select_option(vals[0]); settle(p, 150)
    p.locator(f'{S} select[data-sc="b1"]').select_option(vals[1]); settle(p, 150)
    next_step(p)
    next_step(p)  # équipement : option A
    pick_n(p, 'languages', 2)
    assert p.locator(f'{S} [data-key="preview"]').count() == 1, p.inner_text(f'{S} .sheet-b')[:600]


def values(p):
    return {k: p.input_value(f'{S} #ps-{k}') for k in PARTS}


def events(p):
    return [p.input_value(f'{S} #ps-ev-{i}') for i in range(p.locator(f'{S} [data-key^="ps-ev-"]').count())]


def create(p, name):
    click(p, '[data-sa="create"]', 300)
    p.wait_for_function(f"document.querySelector('.esp-fiche-h h1')?.textContent === {json.dumps(name)}", timeout=10000)
    settle(p, 700)
    return next(c for c in chars(p) if c['name'] == name)


@test('passé : création guidée, tirer, relancer, annuler, réécrire, événements, notes de la fiche (FR 390)', real=True)
def t_passe_fr(b):
    ctx, p = new_page(b, w=390, h=844, real=True)
    login(p, 'julien')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    keep = {c['id'] for c in chars(p)}
    try:
        to_finish(p, 'Brenna', 'dwarf', 'soldier', 'barbarian')
        # section repliée par défaut, facultative : la création reste possible sans passé
        assert p.locator(f'{ST}[open]').count() == 0
        assert p.locator(f'{S} [data-sa="create"]:not([disabled])').count() == 1
        p.click(f'{ST} > summary'); settle(p, 250)
        txt = p.inner_text(ST)
        assert 'Passé du personnage' in txt and 'facultatif' in txt and 'notes de la fiche' in txt, txt[:300]
        assert all(v == '' for v in values(p).values()) and events(p) == [], 'vide au départ'
        # tout tirer : chaque partie remplie, 1 à 3 événements, pas d'« Annuler » (rien n'était écrit)
        click(p, '[data-sa="psAll"]', 300)
        first = values(p)
        assert all(first.values()), first
        ev1 = events(p)
        assert 1 <= len(ev1) <= 3 and all(ev1), ev1
        assert p.locator(f'{S} [data-sa="psUndo"]').count() == 0
        assert re.search(r'\btu\b|\bton\b|\bta\b|\btes\b|\btoi\b|\.$', ' '.join(first.values())), first
        shot(p, 'passe_fr_390_tire')
        # tout relancer remplace ; « Annuler le tirage » rend le passé précédent
        click(p, '[data-sa="psAll"]', 300)
        assert p.locator(f'{S} [data-sa="psUndo"]').count() == 1
        assert values(p) != first or events(p) != ev1
        click(p, '[data-sa="psUndo"]', 300)
        assert values(p) == first and events(p) == ev1, (values(p), first)
        assert p.locator(f'{S} [data-sa="psUndo"]').count() == 0
        # relancer une ligne : une autre idée, le reste ne bouge pas
        click(p, '[data-sa="psRoll"][data-part="family"]', 250)
        after = values(p)
        assert after['family'] and after['family'] != first['family']
        assert {k: v for k, v in after.items() if k != 'family'} == {k: v for k, v in first.items() if k != 'family'}
        # réécrire la naissance, ajouter un événement (tiré, différent des autres), en retirer un
        p.fill(f'{S} #ps-birth', 'Sous un pont de pierre, un soir d’orage.'); settle(p, 150)
        n = len(events(p))
        click(p, '[data-sa="psAdd"]', 300)
        ev = events(p)
        assert len(ev) == n + 1 and ev[-1] and len(set(ev)) == len(ev), ev
        dropped = ev[0]
        click(p, '[data-sa="psDrop"][data-i="0"]', 300)
        ev = events(p)
        assert len(ev) == n and dropped not in ev, (dropped, ev)
        # jusqu'à 4 événements : le bouton d'ajout disparaît
        while p.locator(f'{S} [data-sa="psAdd"]').count():
            click(p, '[data-sa="psAdd"]', 250)
        assert len(events(p)) == 4
        click(p, '[data-sa="psDrop"][data-i="3"]', 250)
        p.fill(f'{S} #ps-ev-0', 'Un hiver entier dans la forge de mon oncle.'); settle(p, 150)
        p.fill(f'{S} #ps-extra', 'Une cicatrice au menton.\nParle peu, mange beaucoup.'); settle(p, 150)
        # un nouveau rendu (alignement) garde tout ce qui a été écrit
        p.locator(f'{S} #g2-al').select_option('Neutral Good'); settle(p, 300)
        assert p.input_value(f'{S} #ps-birth') == 'Sous un pont de pierre, un soir d’orage.'
        assert p.input_value(f'{S} #ps-ev-0') == 'Un hiver entier dans la forge de mon oncle.'
        assert p.locator(f'{ST}[open]').count() == 1
        final, evf = values(p), events(p)
        shot(p, 'passe_fr_390_final')
        no_overflow(p, 'passé 390')
        c = create(p, 'Brenna')
        notes = c['sheet'].get('notes') or ''
        lines = notes.split('\n')
        assert lines[0] == '## Passé du personnage', notes[:200]
        assert '- **Naissance.** Sous un pont de pierre, un soir d’orage.' in lines, notes
        assert f'- **Famille.** {final["family"]}' in lines and f'- **Vocation.** {final["vocation"]}' in lines, notes
        assert '- **Événement marquant.** Un hiver entier dans la forge de mon oncle.' in lines, notes
        assert sum(1 for x in lines if x.startswith('- **Événement marquant.**')) == len(evf) == 3, notes
        assert notes.endswith('Une cicatrice au menton.\nParle peu, mange beaucoup.'), notes[-120:]
        assert c['sheet'].get('alignment') == 'Neutral Good'
        # sur la fiche : titre, une puce par ligne, texte libre en paragraphes
        p.wait_for_selector('.esp-sheetnotes h4', timeout=6000)
        assert p.inner_text('.esp-sheetnotes h4') == 'Passé du personnage'
        assert p.locator('.esp-sheetnotes li').count() == 7 + len(evf)
        assert 'Sous un pont de pierre' in p.inner_text('.esp-sheetnotes') and 'Parle peu' in p.inner_text('.esp-sheetnotes')
        p.locator('.esp-sheetnotes').scroll_into_view_if_needed(); settle(p, 200)
        shot(p, 'passe_fr_390_fiche')
        no_overflow(p, 'fiche 390')
        clean(p)
        assert_clean(p, 'passé fr')
    finally:
        cleanup(p, keep)
    ctx.close()


@test('passé : création guidée en anglais, sans un mot de français, notes de la fiche (EN 1366)', real=True)
def t_passe_en(b):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang='en')
    login(p, 'sarah')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    keep = {c['id'] for c in chars(p)}
    try:
        to_finish(p, 'Wren', 'orc', 'criminal', 'barbarian', method='random')
        p.click(f'{ST} > summary'); settle(p, 250)
        click(p, '[data-sa="psAll"]', 300)
        txt = p.inner_text(ST) + ' ' + ' '.join(values(p).values()) + ' ' + ' '.join(events(p))
        assert 'Character backstory' in txt and 'Roll everything' in txt and 'Life events' in txt, txt[:300]
        for w in ['Passé', 'Naissance', 'Famille', 'Tout tirer', 'Événement', ' tu ', ' ton ', ' ta ', 'facultatif']:
            assert w not in txt, (w, txt[:400])
        labels = p.evaluate("Array.from(document.querySelectorAll('[data-key=\"f-story\"] [aria-label]')).map((e) => e.getAttribute('aria-label')).join(' | ')")
        assert 'Roll an idea: Birth' in labels and 'Tirer' not in labels, labels
        shot(p, 'passe_en_1366')
        p.locator(f'{S} [data-key="ps-events"]').scroll_into_view_if_needed(); settle(p, 200)
        shot(p, 'passe_en_1366_lignes')
        no_overflow(p, 'backstory 1366')
        v = values(p)
        c = create(p, 'Wren')
        notes = c['sheet'].get('notes') or ''
        assert notes.startswith('## Character backstory\n- **Birth.** '), notes[:200]
        assert f'- **Calling.** {v["vocation"]}' in notes and '- **Why adventure.** ' in notes, notes
        p.wait_for_selector('.esp-sheetnotes h4', timeout=6000)
        assert p.inner_text('.esp-sheetnotes h4') == 'Character backstory'
        clean(p)
        assert_clean(p, 'backstory en')
    finally:
        cleanup(p, keep)
    ctx.close()
