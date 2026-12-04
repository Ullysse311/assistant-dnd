# -*- coding: utf-8 -*-
"""Chantier C (2.0) contre le VRAI serveur (run.py --real) : Réglages → Administration (julien, administrateur).
Invitation « compte seul » (textes justes, QA B-15), liste des comptes et recherche, lien de réinitialisation affiché
une fois puis utilisé (nouvel appareil connecté, anciens coupés), blocage puis déblocage, journal d'administration,
invitations en attente ; téléphone 390 px et PC 1366 px, thèmes clair, sombre et « Mass Baf' », sans débordement.
Le scénario n'agit que sur un compte qu'il crée lui-même (serveur partagé avec les autres scénarios)."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean

TOP = 'dialog.sheet[open]'
A11Y = r'''() => {
  const root = document.getElementById('ou-s-admin');
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of root.querySelectorAll('button, a[href], summary')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of root.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
    if (e.offsetParent === null) continue;
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of root.querySelectorAll('button, summary, select, a.btn')) {
    if (e.offsetParent === null) continue;
    const r = e.getBoundingClientRect();
    if (r.height < 43.5) bad.push(`cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  }
  return bad;
}'''


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 404' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def ok(p):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 150)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 900)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def admin_section(p):
    # en revenant sur la page, les listes sont relues (invitation utilisée entre-temps, etc.)
    go(p, '#/campaigns'); settle(p, 300)
    go(p, '#/settings/admin'); settle(p, 900)
    p.wait_for_selector('#ou-s-admin .adm-users li', timeout=8000)


@test('admin : invitation « compte seul », comptes, lien de réinitialisation affiché une fois, blocage, journal', real=True)
def t_admin(b):
    ctx, p = new_page(b, real=True)
    login(p, 'julien')
    admin_section(p)
    # invitation sans campagne → page d'inscription aux textes propres (QA B-15)
    p.click('form[data-form="ou-adm-invite"] button[type="submit"]')
    p.wait_for_selector('#ou-adm-url', timeout=8000)
    url = p.inner_text('#ou-adm-url').strip()
    token = url.split('#/invite/')[1]
    p.wait_for_selector('.adm-pending li', timeout=8000)
    assert 'Compte seul' in p.inner_text('.adm-pending'), p.inner_text('.adm-pending')
    c2, q = new_page(b, real=True, hash='#/invite/' + token)
    q.wait_for_selector('form[data-form="register"]')
    head = q.inner_text('.auth')
    assert 'Bienvenue sur Grimoire de la Guilde' in head and 'Ton MJ t’invitera ensuite' in head, head
    assert 'joueur' not in head.split('Créer ton compte')[0], head
    assert 'liste de tes campagnes' in head, head
    shot(q, 'admin_invite_compte_seul_390')
    q.fill('#f-displayName', 'Testeur Admin'); q.fill('#f-username', 'testeur'); q.fill('#f-password', 'mot de passe du testeur')
    q.click('form[data-form="register"] button[type="submit"]')
    q.wait_for_function("location.hash.startsWith('#/campaigns')", timeout=10000); settle(q, 500)
    # l'invitation utilisée n'est plus en attente
    admin_section(p)
    assert p.locator('.adm-pending li').count() == 0 or 'Compte seul' not in p.inner_text('.adm-pending')

    # liste et recherche
    p.fill('#adm-q', 'testeur'); settle(p, 600)
    assert p.locator('.adm-users > li').count() == 1, p.inner_text('.adm-users')
    row = '.adm-users > li:has-text("Testeur Admin")'
    assert 'Aucune campagne' in p.inner_text(row) and 'Claude : non connecté' in p.inner_text(row)
    p.click(f'{row} summary'); settle(p, 300)
    issues = p.evaluate(A11Y); assert not issues, issues[:6]
    no_overflow(p, 'admin 390')
    shot(p, 'admin_comptes_390')

    # lien de réinitialisation : confirmé, affiché une fois
    p.click(f'{row} [data-a="adm-reset"]'); ok(p)
    p.wait_for_selector(f'{row} [data-key^="adm-reset-"] code', timeout=8000)
    link = p.inner_text(f'{row} [data-key^="adm-reset-"] code').strip()
    assert '#/reset/' in link, link
    assert 'Affiché une seule fois' in p.inner_text(f'{row} [data-key^="adm-reset-"]')
    assert 'Lien de réinitialisation en attente' in p.inner_text(row)
    shot(p, 'admin_lien_reinit_390')
    assert link not in str(api(p, 'GET', '/api/admin/users')['body']), 'jamais relu depuis le serveur'
    p.click(f'{row} [data-a="adm-reset-hide"]'); settle(p, 300)
    assert p.locator(f'{row} [data-key^="adm-reset-"]').count() == 0
    # la page publique du lien : nouveau mot de passe, connexion, ancienne session coupée
    c3, r = new_page(b, real=True, hash='#/reset/' + link.split('#/reset/')[1])
    r.wait_for_selector('form[data-form="reset-pw"]', timeout=8000)
    assert 'Testeur Admin' in r.inner_text('.auth') and '@testeur' in r.inner_text('.auth')
    no_overflow(r, 'réinitialisation 390')
    shot(r, 'admin_page_reinit_390')
    r.fill('#f-resetPw', 'nouveau mot de passe'); r.fill('#f-resetPw2', 'pas le même')
    r.click('form[data-form="reset-pw"] button[type="submit"]'); settle(r, 300)
    assert 'ne correspondent pas' in r.inner_text('.form-err') or r.inner_text('.form-err').strip(), r.inner_text('.form-err')
    r.fill('#f-resetPw2', 'nouveau mot de passe')
    r.click('form[data-form="reset-pw"] button[type="submit"]')
    r.wait_for_function("location.hash.startsWith('#/campaigns')", timeout=10000); settle(r, 500)
    assert api(r, 'GET', '/api/me')['status'] == 200
    assert api(q, 'GET', '/api/me')['status'] == 401, 'l’ancien appareil est déconnecté'
    # usage unique
    c4, s = new_page(b, real=True, hash='#/reset/' + link.split('#/reset/')[1])
    s.wait_for_selector('[data-key="reset-bad"]', timeout=8000)
    clean(s); assert_clean(s, 'lien déjà utilisé'); c4.close()

    # blocage puis déblocage (confirmés)
    admin_section(p); p.fill('#adm-q', 'testeur'); settle(p, 600)
    p.click(f'{row} summary'); settle(p, 200)
    p.click(f'{row} [data-a="adm-block"]'); ok(p)
    p.wait_for_selector(f'{row} .pill.bad', timeout=8000)
    assert api(r, 'GET', '/api/me')['status'] == 401, 'bloqué : déconnecté'
    p.click(f'{row} [data-a="adm-unblock"]'); ok(p)
    p.wait_for_function("!document.querySelector('.adm-users > li .pill.bad')", timeout=8000)
    # julien ne peut pas se bloquer lui-même (pas de bouton) ; se retirer l'administration demande son identifiant
    p.fill('#adm-q', 'julien'); settle(p, 600)
    me = '.adm-users > li:has-text("@julien")'
    p.click(f'{me} summary'); settle(p, 200)
    assert p.locator(f'{me} [data-a="adm-block"]').count() == 0
    # dernier administrateur actif : le bouton est grisé, avec l'explication (QA MJ-25) ; on nomme un second
    # administrateur (le compte du test) pour vérifier la confirmation forte, puis on le rétrograde
    if p.locator(f'{me} [data-a="adm-unadmin"]').is_disabled():
        assert 'dernier administrateur actif' in p.inner_text(me), p.inner_text(me)
        tid = [u for u in api(p, 'GET', '/api/admin/users?q=testeur')['body']['items'] if u['username'] == 'testeur'][0]['id']
        assert api(p, 'POST', f'/api/admin/users/{tid}/admin', {'confirm': True, 'isAdmin': True})['status'] == 200
        admin_section(p); p.fill('#adm-q', 'julien'); settle(p, 600)
        p.click(f'{me} summary'); settle(p, 200)
        ST_TID = tid
    else:
        ST_TID = None
    assert not p.locator(f'{me} [data-a="adm-unadmin"]').is_disabled()
    p.click(f'{me} [data-a="adm-unadmin"]')
    p.wait_for_selector(f'{TOP} #f-confirmUsername', timeout=6000)
    p.fill(f'{TOP} #f-confirmUsername', 'pas-moi')
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 300)
    assert 'ne correspond pas' in p.inner_text(f'{TOP} .form-err')
    p.locator(TOP).last.locator('[data-close]').first.click(); settle(p, 400)
    assert api(p, 'GET', '/api/admin/users')['status'] == 200, 'toujours administrateur'
    if ST_TID:
        assert api(p, 'POST', f'/api/admin/users/{ST_TID}/admin', {'confirm': True, 'isAdmin': False})['status'] == 200

    # journal d'administration
    p.fill('#adm-q', ''); settle(p, 400)
    p.wait_for_selector('.adm-audit li', timeout=8000)
    log = p.inner_text('.adm-audit')
    for frag in ['a créé un lien de réinitialisation pour Testeur Admin', 'a choisi un nouveau mot de passe', 'a bloqué Testeur Admin', 'a débloqué Testeur Admin', 'a créé une invitation']:
        assert frag in log, (frag, log[:600])
    p.evaluate("document.getElementById('ou-s-admin').scrollIntoView()"); settle(p, 300)
    shot(p, 'admin_journal_390', full_page=True)
    # PC 1366, thèmes
    p.set_viewport_size({'width': 1366, 'height': 900}); settle(p, 500)
    no_overflow(p, 'admin 1366')
    for theme in ['clair', 'sombre', 'mass-baf']:
        p.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', theme); settle(p, 500)
        p.evaluate("document.getElementById('ou-s-admin').scrollIntoView()"); settle(p, 200)
        shot(p, f'admin_1366_{theme}')
    p.evaluate("(t) => window.__GDG.prefs.setUserPrefs({ theme: t })", 'auto'); settle(p, 700)
    clean(p); assert_clean(p, 'julien admin')
    for c in (c2, c3):
        c.close()
    ctx.close()


@test('admin : version anglaise sans français (compte anglais promu administrateur le temps du test)', real=True)
def t_admin_en(b):
    ctx, p = new_page(b, real=True, lang='en')
    login(p, 'julien')
    # sarah (anglaise) devient administratrice, puis le redevient pas
    users = api(p, 'GET', '/api/admin/users')['body']['items']
    sarah = [u for u in users if u['username'] == 'sarah'][0]
    assert api(p, 'POST', f"/api/admin/users/{sarah['id']}/admin", {'confirm': True, 'isAdmin': True})['status'] == 200
    c2, q = new_page(b, real=True, lang='en', w=1366, h=900)
    login(q, 'sarah')
    go(q, '#/settings/admin'); settle(q, 1200)
    q.wait_for_selector('#ou-s-admin .adm-users li', timeout=8000)
    txt = q.inner_text('#ou-s-admin')
    data = ' '.join([u['displayName'] for u in users] + [c['name'] for u in users for c in u['campaigns']])
    for w in ['Comptes', 'Rechercher', 'Bloquer', 'Journal', 'Invitations en attente', 'Aucune', 'administrateur']:
        assert w not in txt, (w, txt[:400])
    leftover = [m for m in re.findall(r"[\wÀ-ÿ’']*[éèêàùçôîœ][\wÀ-ÿ’']*", txt) if m not in data and m not in ('Rémy', 'Français')]  # noms propres ; « Français » : nom de la langue
    assert not leftover, leftover[:8]
    assert 'Accounts' in txt and 'Administration log' in txt
    shot(q, 'admin_en_1366')
    clean(q); assert_clean(q, 'sarah admin')
    c2.close()
    assert api(p, 'POST', f"/api/admin/users/{sarah['id']}/admin", {'confirm': True, 'isAdmin': False})['status'] == 200
    ctx.close()


@test('admin et import : campagne créée pour un autre MJ, import Mass Baf’ HQ (aperçu, thème du personnage, tout en privé)', real=True)
def t_admin_import(b):
    import os
    from lib import ROOT
    ctx, p = new_page(b, real=True)
    login(p, 'julien')
    inv = api(p, 'POST', '/api/admin/invites', {'makeAdmin': False})['body']
    c2, q = new_page(b, real=True, hash='#/invite/' + inv['token'])
    q.wait_for_selector('form[data-form="register"]')
    q.fill('#f-displayName', 'Rémy bis'); q.fill('#f-username', 'importeur'); q.fill('#f-password', 'mot de passe importeur')
    q.click('form[data-form="register"] button[type="submit"]')
    q.wait_for_function("location.hash.startsWith('#/campaigns')", timeout=10000); settle(q, 400)
    uid = [u for u in api(p, 'GET', '/api/admin/users?q=importeur')['body']['items']][0]['id']
    # campagne créée depuis l'interface pour un autre MJ (confirmée)
    admin_section(p)
    p.fill('#f-admCampName', 'Table d’essai')
    p.select_option('#f-admCampGm', uid)
    p.click('form[data-form="ou-adm-camp"] button[type="submit"]'); ok(p)
    p.wait_for_selector('[data-key="adm-camp"]', timeout=8000)
    assert 'Rémy bis en est le MJ' in p.inner_text('[data-key="adm-camp"]'), p.inner_text('[data-key="adm-camp"]')
    camp = [c for c in api(p, 'GET', '/api/admin/campaigns')['body']['items'] if c['name'] == 'Table d’essai'][0]
    assert camp['gms'] == 1
    clean(p); assert_clean(p, 'julien campagne')
    ctx.close()
    # l'importeur importe sa sauvegarde Mass Baf' HQ
    q.reload(); q.wait_for_selector('body.ready'); settle(q, 800)
    go(q, f"#/c/{camp['id']}/settings/donnees"); settle(q, 1200)
    q.set_input_files('input[data-a="ou-imp-file"]', os.path.join(ROOT, 'test', 'fixtures', 'massbafhq-backup.json')); settle(q, 1500)
    q.wait_for_selector('[data-key="imp-prev"]', timeout=8000)
    prev = q.inner_text('[data-key="imp-prev"]')
    for frag in ['Sauvegarde de Mass Baf HQ', 'Mass Baf', 'Thème du personnage', 'résumés de session', 'carnet des boulangeries', 'pain donné', 'Réserve de pain : 5 sur 6']:
        assert frag in prev, (frag, prev)
    no_overflow(q, 'aperçu import 390')
    shot(q, 'admin_import_apercu_390')
    q.click('[data-a="ou-imp-go"]')
    q.wait_for_selector('[data-key="imp-done"]', timeout=15000)
    done = q.inner_text('[data-key="imp-done"]')
    assert 'Personnage créé' in done and 'illustration importée' in done, done
    q.wait_for_selector('[data-a="adm-follow-theme"]')
    q.click('[data-a="adm-follow-theme"]'); settle(q, 800)
    assert q.evaluate('window.__GDG.prefs.userPrefs().themeFollowsCharacter') is True
    shot(q, 'admin_import_fait_390')
    ent = api(q, 'GET', f"/api/campaigns/{camp['id']}/entries?owner=me&withChildren=1&limit=500")['body']['items']
    assert ent and all(e['visibility'] == 'private' for e in ent)
    clean(q); assert_clean(q, 'importeur')
    c2.close()
