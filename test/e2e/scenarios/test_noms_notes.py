# -*- coding: utf-8 -*-
"""4.3.2 contre le VRAI serveur : un nom par sorte de note (retour de la table du 15 décembre).
Mon carnet (Personnage) pour les notes d'un joueur, « Aussi dans le wiki » sur celles partagées au groupe ; dans le
wiki, le type « Pages libres » et « Du carnet de … · lue par tout le groupe » ; au fil de la session, « Moment ».
En français (remy) et en anglais (sarah), sans un mot de l'autre langue."""
from lib import test, new_page, settle, go, assert_clean, PASSWORD


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def open_as(b, user, lang):
    ctx, p = new_page(b, w=1366, h=900, real=True, lang=lang)
    p.wait_for_selector('form[data-form="login"]')
    p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
    p.click('form[data-form="login"] button[type="submit"]')
    p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=10000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    settle(p, 400)
    return ctx, p, p.evaluate("location.hash.split('/')[2]")


CAS = (
    ('remy', 'fr', {'carnet': 'Mon carnet', 'wiki': 'Aussi dans le wiki', 'from': 'Du carnet de', 'lue': 'lue par tout le groupe', 'moment': 'Moment'}),
    ('sarah', 'en', {'carnet': 'My notebook', 'wiki': 'Also in the wiki', 'from': 'notebook', 'lue': 'read by the whole group', 'moment': 'Moment'}),
)


@test('noms-notes : Mon carnet, Pages libres (du carnet de …, lue par …) et Moment au fil, en français et en anglais', real=True)
def t_noms(b):
    for user, lang, w in CAS:
        c, p, cid = open_as(b, user, lang)
        B = f'/api/campaigns/{cid}'
        try:
            n = api(p, 'POST', f'{B}/entries', {'type': 'note', 'title': f'Partagée {lang}', 'body': f'Partagée {lang}', 'visibility': 'group'})
            assert n['status'] == 201, n
            go(p, f'#/c/{cid}/carnet')
            p.wait_for_selector(f'[data-note="{n["body"]["id"]}"]', timeout=10000); settle(p, 300)
            assert w['carnet'] in p.inner_text('body'), f'{lang} : titre « {w["carnet"]} »'
            assert w['wiki'] in p.inner_text(f'[data-note="{n["body"]["id"]}"]'), f'{lang} : « {w["wiki"]} » sur la note partagée'
            go(p, f'#/c/{cid}/wiki/{n["body"]["id"]}'); settle(p, 900)
            t = p.inner_text('#view')
            assert w['from'] in t and w['lue'] in t, f'{lang} : provenance et lecteurs ({t[:400]!r})'
            # le fil de la session : le genre libre s'appelle « Moment »
            r = api(p, 'POST', f'{B}/sessions', {'title': f'Session {lang}'})
            assert r['status'] in (200, 201), r
            sid = r['body']['id']
            api(p, 'POST', f'{B}/sessions/{sid}/join', {})
            p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", cid)
            go(p, f'#/c/{cid}/session')
            p.wait_for_selector('form[data-form="so-feed"] .so-kinds', timeout=10000); settle(p, 300)
            kinds = p.inner_text('form[data-form="so-feed"] .so-kinds')
            assert w['moment'] in kinds and 'Note' not in kinds, f'{lang} : {kinds!r}'
            e = api(p, 'POST', f'{B}/sessions/{sid}/end', {})
            assert e['status'] == 200, e
            if lang == 'en':
                assert 'carnet' not in p.inner_text('body').lower()
            clean(p)
            assert_clean(p, user)
        finally:
            c.close()
