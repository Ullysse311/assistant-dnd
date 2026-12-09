# -*- coding: utf-8 -*-
"""3.2 (lot 8, chantier administration-deleguee), contre le VRAI serveur (run.py --real).
1. Co-administrateur borné (AD4) : Julien donne à Rémy la portée « comptes » ; Rémy ne voit que les panneaux de cette
   portée, le serveur lui refuse les sauvegardes, les rôles, l'identité, et tout geste sur un administrateur complet.
2. Demande d'accès acceptée (AD7) : le visiteur demande à héberger sa campagne depuis l'écran des campagnes ; Julien
   l'accepte avec les quotas proposés en un geste ; le visiteur voit « Créer ma campagne ».
3. Restauration ciblée (AD3) : une entrée mise à la corbeille après une sauvegarde revient, après l'aperçu, et rien
   d'autre ne change.
4. Export du compte (AD8) : Rémy télécharge toutes ses données ; sa note privée y est, la note privée de Julien
   (canari) n'y est jamais, ni aucun secret.
5. Identité de l'instance (AD10) : Julien donne un nom, un emblème et allume la page d'accueil publique ; la page de
   connexion la montre en français et en anglais (sans mot français côté anglais).
6. Images allégées (SV8) : un portrait PNG de 1400 px part en WebP réduit, bien plus léger.
Pas de débordement à 390 px, captures regardées."""
import json
import os
import re
import tempfile
import base64
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, fiche_menu

TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = re.compile(r'[éèêàùçôîœ«»]|\b(le|la|les|des|une|est|pas|pour|avec|données|compte|campagne|Réglages)\b|\s[:;](\s|$)')
NOM = 'Les Archives du Lac'


def clean(p):
    keep = ('fonts.g', 'Content Security Policy', 'status of 401', 'status of 403', 'status of 404', 'status of 409', 'status of 429')
    p.errors[:] = [e for e in p.errors if not any(k in e for k in keep)]


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def cid_of(p):
    for c in api(p, 'GET', '/api/campaigns')['body']['items']:
        if c['name'] == 'Mages de Toulouse':
            return c['id']
    raise AssertionError('campagne de démonstration introuvable')


def uid_of(p, username):
    r = api(p, 'GET', f'/api/admin/users?q={username}')
    assert r['status'] == 200, r
    items = r['body'] if isinstance(r['body'], list) else r['body'].get('items', [])
    return next(u['id'] for u in items if u['username'] == username)


def admin_part(p, key):
    """Réglages → Administration, partie `key` mise en haut de l'écran."""
    go(p, '#/campaigns'); settle(p, 300)
    go(p, '#/settings/admin'); settle(p, 900)
    p.wait_for_selector(f'#ou-s-admin [data-key="{key}"]', timeout=10000)
    p.locator(f'#ou-s-admin [data-key="{key}"]').first.evaluate('(e) => e.scrollIntoView({ block: "start" })'); settle(p, 300)


def ok(p):
    p.wait_for_selector(f'{TOP} [data-ok]', timeout=8000); settle(p, 200)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 800)


def no_french(p, sel, allow=()):
    txt = p.evaluate("(s) => Array.from(document.querySelectorAll(s)).map((r) => r.innerText).join(' ')", sel)
    assert txt.strip(), f'{sel} : rien à lire'
    for a in allow:
        txt = txt.replace(a, '')
    left = sorted(set(txt[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(txt)))
    assert not left, left


@test('administration déléguée : co-administrateur borné à la portée « comptes »', real=True)
def t_coadmin(b):
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    remy = uid_of(pj, 'remy')
    julien = uid_of(pj, 'julien')
    r = api(pj, 'POST', f'/api/admin/roles/{remy}', {'confirm': True, 'portees': ['comptes']})
    assert r['status'] == 200 and r['body']['portees'] == ['comptes'], r
    admin_part(pj, 'ad-roles')
    assert 'Rémy' in pj.inner_text('#ou-s-admin [data-key="ad-roles"]')
    shot(pj, 'adr-roles-julien')
    clean(pj); assert_clean(pj, 'rôles (Julien)')
    cj.close()

    cr, pr = new_page(b, real=True)
    login(pr, 'remy')
    admin_part(pr, 'ad-users')
    for absent in ('ad-backups', 'ad-restore', 'ad-roles', 'ad-identity', 'ad-privacy', 'ad-requests'):
        assert pr.locator(f'#ou-s-admin [data-key="{absent}"]').count() == 0, absent
    shot(pr, 'adr-coadmin-remy-390')
    no_overflow(pr, 'co-administrateur 390')
    # le serveur refuse ce qui n'est pas de sa portée, et tout geste sur un administrateur complet
    assert api(pr, 'GET', '/api/admin/users')['status'] == 200
    for m, u, body in [('GET', '/api/admin/backups', None), ('GET', '/api/admin/roles', None), ('GET', '/api/admin/identity', None),
                       ('GET', '/api/admin/privacy', None), ('POST', f'/api/admin/users/{julien}/disable', {'confirm': True}),
                       ('POST', f'/api/admin/roles/{remy}', {'confirm': True, 'portees': ['comptes', 'sauvegardes']})]:
        s = api(pr, m, u, body)['status']
        assert s == 403, f'{m} {u} : {s}'
    clean(pr); assert_clean(pr, 'co-administrateur')
    cr.close()


@test('administration déléguée : demande d’accès d’un MJ acceptée avec quotas en un geste', real=True)
def t_demande(b):
    cv, pv = new_page(b, real=True)
    login(pv, 'visiteur')
    go(pv, '#/campaigns'); settle(pv, 800)
    pv.wait_for_selector('[data-a="adr-ask"]', timeout=8000)
    pv.click('[data-a="adr-ask"]'); settle(pv, 400)
    pv.fill('#f-campaignName', 'Les Brumes de Vire')
    pv.fill('#f-players', '4')
    pv.fill('#f-message', 'Une petite table du jeudi.')
    shot(pv, 'adr-demande-form-390')
    ok(pv)
    pv.wait_for_selector('[data-key="adr-mine"]', timeout=8000)
    assert 'Les Brumes de Vire' in pv.inner_text('[data-key="adr-mine"]')
    shot(pv, 'adr-demande-attente-390')

    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    admin_part(pj, 'ad-requests')
    sec = '#ou-s-admin [data-key="ad-requests"]'
    assert 'Les Brumes de Vire' in pj.inner_text(sec)
    shot(pj, 'adr-demandes-julien')
    pj.click(f'{sec} [data-a="adr-accept"]'); settle(pj, 400)
    ok(pj)
    settle(pj, 600)
    d = api(pj, 'GET', '/api/admin/access-requests')['body']
    assert not d['pending'] and d['done'][0]['status'] == 'accepted', d
    clean(pj); assert_clean(pj, 'demandes (Julien)')
    cj.close()

    go(pv, '#/c/x'); settle(pv, 200)
    go(pv, '#/campaigns'); settle(pv, 1000)
    pv.reload(); settle(pv, 1200)
    pv.wait_for_selector('[data-a="cv-create"]', timeout=8000)
    assert pv.locator('[data-a="adr-ask"]').count() == 0
    assert api(pv, 'GET', '/api/me/access-request')['body']['granted'] is True
    shot(pv, 'adr-demande-acceptee-390')
    clean(pv); assert_clean(pv, 'demande (visiteur)')
    cv.close()


@test('administration déléguée : restauration d’une entrée supprimée, aperçu d’abord', real=True)
def t_restauration(b):
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    cid = cid_of(pj)
    e = api(pj, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Carnet du gué perdu', 'body': 'Le gué est à l’est du moulin.', 'visibility': 'group'})
    assert e['status'] in (200, 201), e
    eid = e['body']['id']
    autre = api(pj, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Note qui ne bouge pas', 'body': 'Avant.', 'visibility': 'group'})['body']['id']
    bk = api(pj, 'POST', '/api/admin/backups', {'confirm': True})
    assert bk['status'] == 201, bk
    assert api(pj, 'DELETE', f'/api/campaigns/{cid}/entries/{eid}')['status'] in (200, 204)
    assert api(pj, 'PATCH', f'/api/campaigns/{cid}/entries/{autre}', {'body': 'Après la sauvegarde.'})['status'] == 200
    admin_part(pj, 'ad-restore')
    pj.click('#ou-s-admin [data-key="ad-restore"] [data-a="adr-rs-open"]'); settle(pj, 800)
    item = f'[data-key="adr-restore"] [data-key="rs-e-{eid}"]'
    pj.wait_for_selector(item, timeout=10000)
    shot(pj, 'adr-restauration-liste')
    pj.click(f'{item} [data-a="adr-rs-preview"]'); settle(pj, 600)
    pj.wait_for_selector(f'{TOP} [data-ok]', timeout=8000)
    assert 'Carnet du gué perdu' in pj.inner_text(TOP)
    shot(pj, 'adr-restauration-apercu')
    ok(pj)
    # l'archive est extraite puis une sauvegarde automatique est faite : quelques secondes
    for _ in range(40):
        r = api(pj, 'GET', f'/api/campaigns/{cid}/entries/{eid}')
        if r['status'] == 200 and not r['body'].get('deletedAt'):
            break
        settle(pj, 500)
    assert r['status'] == 200 and not r['body'].get('deletedAt'), r
    assert api(pj, 'GET', f'/api/campaigns/{cid}/entries/{autre}')['body']['body'] == 'Après la sauvegarde.', 'une autre entrée a changé'
    audit = api(pj, 'GET', '/api/admin/audit?limit=5')['body']
    assert any(x.get('action') == 'restore_entry' for x in (audit.get('items', audit) if isinstance(audit, dict) else audit)), audit
    clean(pj); assert_clean(pj, 'restauration')
    cj.close()


@test('administration déléguée : export complet du compte, jamais le privé des autres', real=True)
def t_export(b):
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    cid = cid_of(pj)
    assert api(pj, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'CANARI-JULIEN-PRIVE', 'body': 'canari-corps-julien', 'visibility': 'private'})['status'] in (200, 201)
    cj.close()

    cr, pr = new_page(b, real=True)
    login(pr, 'remy')
    assert api(pr, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Note privée de Rémy', 'body': 'À moi seul.', 'visibility': 'private'})['status'] in (200, 201)
    go(pr, '#/campaigns'); settle(pr, 200)
    go(pr, f'#/c/{cid}/settings/confidentialite')
    pr.wait_for_selector('[data-key="cpt-all"] a[href="/api/me/export"]', timeout=10000)
    pr.locator('[data-key="cpt-all"]').first.evaluate('(e) => e.scrollIntoView({ block: "center" })'); settle(pr, 300)
    shot(pr, 'adr-export-390')
    with pr.expect_download() as dl:
        pr.click('[data-key="cpt-all"] a[href="/api/me/export"]')
    d = dl.value
    assert re.match(r'grimoire-mes-donnees-remy-\d{4}-\d{2}-\d{2}\.json$', d.suggested_filename), d.suggested_filename
    txt = open(d.path(), encoding='utf-8').read()
    data = json.loads(txt)
    assert data['format'] == 'grimoire-account' and data['account']['username'] == 'remy', data.get('format')
    assert any(e['title'] == 'Note privée de Rémy' for e in data['entries'])
    for canari in ('CANARI-JULIEN-PRIVE', 'canari-corps-julien', 'pass_hash', 'passHash', '$scrypt', 'enc_secret', 'token_hash'):
        assert canari not in txt, canari
    no_overflow(pr, 'export 390')
    clean(pr); assert_clean(pr, 'export')
    cr.close()


@test('administration déléguée : identité de l’instance et page d’accueil publique, en français et en anglais', real=True)
def t_identite(b):
    cj, pj = new_page(b, w=1366, h=900, real=True)
    login(pj, 'julien')
    admin_part(pj, 'ad-identity')
    pj.fill('#adr-id-name', NOM)
    pj.locator('[name="adr-emb"][value="lune"]').check(); settle(pj, 300)
    pj.locator('#adr-id-pub').check()
    pj.fill('#adr-id-tfr', 'Bienvenue aux archives, voyageur.')
    pj.fill('#adr-id-ten', 'Welcome to the archives, traveller.')
    pj.click('[data-a="adr-id-save"]'); settle(pj, 400)
    if pj.locator(f'{TOP} [data-ok]').count():
        ok(pj)
    settle(pj, 800)
    i = api(pj, 'GET', '/api/instance')['body']
    assert i['name'] == NOM and i['emblem'] == {'kind': 'builtin', 'id': 'lune'} and i['publicPage'], i
    shot(pj, 'adr-identite-reglages')
    clean(pj); assert_clean(pj, 'identité (Julien)')
    cj.close()

    for lang, texte in (('fr', 'Bienvenue aux archives, voyageur.'), ('en', 'Welcome to the archives, traveller.')):
        c, p = new_page(b, real=True, lang=lang)
        p.wait_for_selector('header.adr-inst h1', timeout=10000); settle(p, 600)
        assert p.inner_text('header.adr-inst h1').strip() == NOM
        p.wait_for_selector('[data-key="adr-accueil"]', timeout=8000)
        assert texte in p.inner_text('[data-key="adr-accueil"]')
        if lang == 'en':
            no_french(p, 'header.adr-inst, [data-key="adr-accueil"]', allow=(NOM, 'Grimoire de la Guilde'))
        shot(p, f'adr-identite-connexion-{lang}-390')
        no_overflow(p, f'connexion {lang} 390')
        login(p, 'remy')
        settle(p, 600)
        assert NOM in p.title(), p.title()
        clean(p); assert_clean(p, f'connexion {lang}')
        c.close()


@test('administration déléguée : portrait envoyé en WebP allégé', real=True)
def t_portrait(b):
    c, p = new_page(b, real=True)
    login(p, 'remy')
    cid = cid_of(p)
    perso = next(x for x in api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']['items'] if x['name'].startswith('Mass Baf'))
    # une vraie photo lourde : 1400 × 1400, dégradé et bruit, en PNG
    data_url = p.evaluate('''() => { const c = document.createElement('canvas'); c.width = 1400; c.height = 1400; const g = c.getContext('2d');
      const d = g.createLinearGradient(0, 0, 1400, 1400); d.addColorStop(0, '#7a3b2e'); d.addColorStop(1, '#2e5a7a'); g.fillStyle = d; g.fillRect(0, 0, 1400, 1400);
      const im = g.getImageData(0, 0, 1400, 700); for (let i = 0; i < im.data.length; i += 4) { const n = (Math.random() * 60) | 0; im.data[i] += n; im.data[i + 1] += n; im.data[i + 2] += n; }
      g.putImageData(im, 0, 0); return c.toDataURL('image/png'); }''')
    dossier = tempfile.mkdtemp(prefix='gdg-portrait-')
    png = os.path.join(dossier, 'portrait.png')
    with open(png, 'wb') as f:
        f.write(base64.b64decode(data_url.split(',', 1)[1]))
    avant = os.path.getsize(png)
    assert avant > 500_000, avant
    go(p, f"#/c/{cid}/fiche/{perso['id']}"); p.wait_for_selector('.view-fiche', timeout=10000); settle(p, 800)
    with p.expect_file_chooser() as fc:
        fiche_menu(p, 'f-portrait')
    fc.value.set_files(png)
    p.wait_for_selector('[data-pt-save]', timeout=8000); settle(p, 600)
    shot(p, 'adr-portrait-recadrage-390')
    with p.expect_response(lambda r: r.request.method == 'POST' and re.search(r'/api/campaigns/[^/]+/assets$', r.url) is not None, timeout=20000) as rs:
        p.click('[data-pt-save]')
    a = rs.value.json()
    # le serveur reconnaît le format au contenu : c'est bien du WebP, bien plus léger que la photo choisie
    assert a['mime'] == 'image/webp', a
    assert a['size'] < avant / 5, (a['size'], avant)
    settle(p, 1200)
    perso2 = next(x for x in api(p, 'GET', f'/api/campaigns/{cid}/characters')['body']['items'] if x['id'] == perso['id'])
    assert perso2.get('portrait'), perso2
    shot(p, 'adr-portrait-fiche-390')
    clean(p); assert_clean(p, 'portrait')
    c.close()
