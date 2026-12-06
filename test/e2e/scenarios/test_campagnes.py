# -*- coding: utf-8 -*-
"""Campagnes : MJ autonomes, quotas et cycle de vie (2.6, lot 5, A13 + A8), contre le VRAI serveur (run.py --real).
L'administrateur (julien) donne à Rémy le droit de créer des campagnes ; Rémy crée la sienne depuis l'écran des
campagnes, voit sa place et son IA, la clone comme modèle, l'archive (bandeau, écriture refusée) puis la désarchive,
la transmet à Sarah (qui reçoit la notification et donne son accord pour l'export, en anglais), l'exporte ; julien
règle ses quotas et importe l'archive. Noah (MJ, anglais) voit le panneau du MJ sans un mot de français.
Téléphone 390 px d'abord, PC 1366 px ; sans débordement ; cibles de 44 px. Le scénario n'archive que les campagnes
qu'il crée (la campagne de démonstration reste intacte)."""
import os, re, tempfile
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, low_contrast

TOP = 'dialog.sheet[open]'
NAME = 'Les Brumes de Rémy'
FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec|campagne|joueur|réglages)\b', re.I)
PEOPLE = ['Rémy', 'Julien', 'Sarah', 'Visiteur', 'Noah', 'Mages de Toulouse', NAME]
A11Y = r'''(sel) => {
  const bad = [];
  for (const root of document.querySelectorAll(sel)) {
    for (const e of root.querySelectorAll('button, summary, select, a.btn, input[type="checkbox"]')) {
      if (e.offsetParent === null && e.type !== 'checkbox') continue;
      const box = e.type === 'checkbox' ? e.closest('label') : e;
      if (!box) continue;
      const r = box.getBoundingClientRect();
      if (r.height && r.height < 43.5) bad.push(`cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 80)}`);
    }
  }
  return bad;
}'''


def clean(p):
    p.errors[:] = [e for e in p.errors if not re.search(r'status of (401|403|404|409|413)', e) and 'fonts.g' not in e and 'Content Security Policy' not in e]


def ok(p, wait=900):
    p.wait_for_selector(TOP, timeout=6000); settle(p, 150)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, wait)


def api(p, method, path, body=None):
    return p.evaluate('''async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }''', [method, path, body])


def english_only(text, label):
    t = text
    for n in PEOPLE:
        t = t.replace(n, ' ')
    m = FRENCH.search(t)
    assert not m, f'{label} : français dans la version anglaise ({m.group(0)!r}) : {t[:400]}'


def targets(p, sel, label):
    bad = p.evaluate(A11Y, sel)
    assert not bad, f'{label} : {bad[:5]}'


@test('campagnes : droit donné par l’administrateur, campagne créée par un MJ autonome, consommation, clone, archive, transmission, export et import', real=True)
def t_campagnes(b):
    # ---- l'administrateur donne le droit (390 px)
    ca, pa = new_page(b, real=True)
    login(pa, 'julien')
    go(pa, '#/settings/admin'); settle(pa, 900)
    pa.wait_for_selector('#ou-s-admin [data-key="ad-creators"]', timeout=8000)
    assert 'Aucun compte n’a ce droit' in pa.inner_text('[data-key="ad-creators"]')
    pa.click('[data-key="ad-creators"] > .row [data-a="cv-adm-grant"]')
    pa.wait_for_selector(f'{TOP} #f-userId', timeout=6000)
    pa.select_option(f'{TOP} #f-userId', label='Rémy (@remy)')
    pa.fill(f'{TOP} #f-maxCampaigns', '2'); pa.fill(f'{TOP} #f-storageMb', '50'); pa.fill(f'{TOP} #f-aiCalls', '100')
    shot(pa, 'campagnes_admin_droit_form_390')
    no_overflow(pa, 'formulaire du droit (390)')
    ok(pa)
    pa.wait_for_selector('.cv-grants li:has-text("Rémy")', timeout=8000)
    line = pa.inner_text('.cv-grants li:has-text("Rémy")')
    assert '0 campagne(s) active(s) sur 2' in line and '50 Mo' in line and '100 requêtes IA par mois' in line, line
    pa.locator('[data-key="ad-creators"]').scroll_into_view_if_needed(); settle(pa, 200)
    shot(pa, 'campagnes_admin_droit_390')
    no_overflow(pa, 'MJ autonomes (390)')
    targets(pa, '[data-key="ad-creators"], [data-key="ad-camps"], [data-key="ad-cimport"]', 'administration (390)')

    # ---- Rémy crée sa campagne depuis l'écran des campagnes (390 px)
    cr, pr = new_page(b, real=True)
    login(pr, 'remy')
    go(pr, '#/campaigns'); settle(pr, 700)
    pr.wait_for_selector('[data-a="cv-create"]', timeout=8000)
    shot(pr, 'campagnes_liste_creer_390')
    pr.click('[data-a="cv-create"]')
    pr.wait_for_selector(f'{TOP} #f-name', timeout=6000)
    assert '50 Mo' in pr.inner_text(TOP), pr.inner_text(TOP)
    pr.fill(f'{TOP} #f-name', NAME)
    ok(pr, 1500)
    pr.wait_for_function("/#\\/c\\/[^/]+\\/settings\\/campagne/.test(location.hash)", timeout=10000)
    cid = re.search(r'#/c/([^/]+)/', pr.evaluate('location.hash')).group(1)
    pr.wait_for_selector('[data-key="k-usage"] .cv-meter', timeout=8000)
    usage = pr.inner_text('[data-key="k-usage"]')
    assert '0 Ko sur 50 Mo' in usage and 'sur 100 ce mois-ci' in usage, usage
    pr.locator('[data-key="k-usage"]').scroll_into_view_if_needed(); settle(pr, 200)
    shot(pr, 'campagnes_mj_place_ia_390')
    pr.locator('[data-key="k-vie"]').scroll_into_view_if_needed(); settle(pr, 200)
    shot(pr, 'campagnes_mj_cycle_390')
    no_overflow(pr, 'Réglages → Campagne du MJ autonome (390)')
    targets(pr, '[data-key="k-vie"]', 'cycle de vie (390)')
    lc = low_contrast(pr, '[data-key="k-usage"], [data-key="k-vie"]')
    assert not lc, f'contraste (390) : {lc}'

    # ---- clone comme modèle : la limite (2) est alors atteinte
    pr.click('[data-a="cv-clone"]')
    pr.wait_for_selector(f'{TOP} #f-name', timeout=6000)
    assert pr.input_value(f'{TOP} #f-name') == f'{NAME} (modèle)'
    ok(pr, 1500)
    r = api(pr, 'GET', '/api/me/campaign-rights')
    assert r['body']['active'] == 2 and r['body']['can'] is False, r
    pr.wait_for_selector('[data-a="cv-clone"][disabled]', timeout=8000)
    assert 'Limite atteinte' in pr.inner_text('[data-key="cv-clone"]')

    # ---- archiver : bandeau pour tous, écriture refusée ; désarchiver
    pr.click('[data-a="cv-archive"]')
    ok(pr, 1200)
    pr.wait_for_selector('#top .cv-archbar', timeout=8000)
    pr.wait_for_selector('[data-key="cv-archived"]', timeout=8000)
    assert 'Campagne archivée' in pr.inner_text('#top .cv-archbar')
    pr.evaluate('window.scrollTo(0, 0)'); settle(pr, 200)
    shot(pr, 'campagnes_archivee_390')
    no_overflow(pr, 'campagne archivée (390)')
    lc = low_contrast(pr, '#top .cv-archbar, [data-key="cv-archived"]')
    assert not lc, f'contraste du bandeau (390) : {lc}'
    w = api(pr, 'POST', f'/api/campaigns/{cid}/entries', {'type': 'note', 'title': 'Interdit'})
    assert w['status'] == 403 and w['body']['error']['code'] == 'campaign_archived', w
    go(pr, '#/campaigns'); settle(pr, 700)
    pr.wait_for_selector('.cv-archlist', timeout=8000)
    pr.click('.cv-archlist > summary'); settle(pr, 300)
    shot(pr, 'campagnes_liste_archivees_390')
    no_overflow(pr, 'liste des campagnes avec archivées (390)')
    go(pr, f'#/c/{cid}/settings/campagne'); settle(pr, 900)
    pr.click('[data-key="cv-archived"] [data-a="cv-unarchive"]'); settle(pr, 1200)
    pr.wait_for_selector('#top .cv-archbar', state='detached', timeout=8000)

    # ---- transmettre à Sarah (qui rejoint par une invitation), Rémy reste MJ
    inv = api(pr, 'POST', f'/api/campaigns/{cid}/invites', {'role': 'player'})
    assert inv['status'] == 201, inv
    cs, ps = new_page(b, real=True, lang='en')
    login(ps, 'sarah')
    j = api(ps, 'POST', f'/api/invites/{inv["body"]["token"]}/accept', {})
    assert j['status'] == 201, j
    pr.reload(); pr.wait_for_selector('body.ready', timeout=15000); settle(pr, 1500)
    pr.wait_for_selector('[data-a="cv-transfer"]', timeout=8000)
    pr.click('[data-a="cv-transfer"]')
    pr.wait_for_selector(f'{TOP} #f-userId', timeout=6000)
    pr.select_option(f'{TOP} #f-userId', label='Sarah · Joueur')
    assert pr.is_checked(f'{TOP} #f-keepGm')
    shot(pr, 'campagnes_transmettre_390')
    ok(pr, 700)
    ok(pr, 1200)  # confirmation
    roles = {m['displayName']: m['role'] for m in api(pr, 'GET', f'/api/campaigns/{cid}')['body']['members']}
    assert roles == {'Rémy': 'gm', 'Sarah': 'gm'}, roles
    notes = api(ps, 'GET', '/api/notifications')['body']['items']
    assert any(n['kind'] == 'campaign_transferred' for n in notes), notes[:3]

    # ---- Sarah (anglais) : accord pour l'export, sans un mot de français
    go(ps, f'#/c/{cid}/settings/confidentialite'); settle(ps, 1200)
    ps.wait_for_selector('[data-key="c-export"] input[data-a="cv-consent"]', timeout=8000)
    ps.click('[data-key="c-export"] label.check'); settle(ps, 900)
    assert api(ps, 'GET', f'/api/campaigns/{cid}/lifecycle/consent')['body']['consent'] is True
    ps.locator('[data-key="c-export"]').scroll_into_view_if_needed(); settle(ps, 200)
    english_only(ps.inner_text('[data-key="c-export"]'), 'accord pour l’export (EN)')
    shot(ps, 'campagnes_accord_en_390')
    no_overflow(ps, 'accord pour l’export (EN, 390)')

    # ---- export (mot de passe redemandé) : le fichier arrive
    go(pr, f'#/c/{cid}/settings/campagne'); settle(pr, 1200)
    pr.wait_for_selector('[data-key="cv-consents"]', timeout=8000)
    pr.click('[data-a="cv-export"]')
    pr.wait_for_selector(f'{TOP} #f-password', timeout=6000)
    pr.fill(f'{TOP} #f-password', 'grimoire-demo')
    with pr.expect_download() as dl:
        pr.locator(TOP).last.locator('[data-ok]').click()
    d = dl.value
    assert re.match(r'grimoire-campagne-les-brumes-de-remy-\d{4}-\d\d-\d\d\.tar\.gz$', d.suggested_filename), d.suggested_filename
    arch = os.path.join(tempfile.mkdtemp(prefix='gdg-cv-'), d.suggested_filename)
    d.save_as(arch)
    assert os.path.getsize(arch) > 100
    settle(pr, 500)

    # ---- PC (1366 px) : l'administrateur règle les quotas et importe l'archive
    ca.close()
    ca, pa = new_page(b, real=True, w=1366, h=900)
    login(pa, 'julien')
    go(pa, '#/settings/admin'); settle(pa, 1200)
    row = f'.cv-camps > li:has-text("{NAME}"):not(:has-text("modèle"))'
    pa.wait_for_selector(row, timeout=8000)
    pa.click(f'{row} summary'); settle(pa, 300)
    pa.click(f'{row} [data-a="cv-adm-quota"]')
    pa.wait_for_selector(f'{TOP} #f-storageMb', timeout=6000)
    assert pa.input_value(f'{TOP} #f-storageMb') == '50'
    pa.fill(f'{TOP} #f-storageMb', '80')
    ok(pa, 1200)
    q = api(pa, 'GET', '/api/admin/campaigns')['body']['items']
    assert next(c for c in q if c['id'] == cid)['usage']['storage']['maxMb'] == 80
    pa.locator(row).scroll_into_view_if_needed(); settle(pa, 300)
    shot(pa, 'campagnes_admin_campagnes_1366')
    no_overflow(pa, 'campagnes du serveur (1366)')
    lc = low_contrast(pa, '[data-key="ad-camps"], [data-key="ad-creators"]')
    assert not lc, f'contraste de l’administration (1366) : {lc}'
    pa.set_input_files('input[data-a="cv-imp-file"]', arch)
    pa.wait_for_selector('[data-key="cv-imp-prev"]', timeout=15000); settle(pa, 300)
    prev = pa.inner_text('[data-key="cv-imp-prev"]')
    assert NAME in prev and 'Rémy' in prev and 'Sarah' in prev, prev
    pa.locator('[data-key="cv-imp-prev"]').scroll_into_view_if_needed(); settle(pa, 200)
    shot(pa, 'campagnes_import_apercu_1366')
    pa.fill('#cv-imp-name', f'{NAME} (importée)')
    pa.click('[data-a="cv-imp-go"]')
    pa.wait_for_selector('[data-key="cv-imp-done"]', timeout=15000)
    assert 'importée' in pa.inner_text('[data-key="cv-imp-done"]')
    log = api(pa, 'GET', '/api/admin/audit?limit=50')['body']['items']
    acts = {a['action'] for a in log}
    for x in ['campaign_right_granted', 'campaign_cloned', 'campaign_archived', 'campaign_unarchived', 'campaign_transferred', 'campaign_exported', 'campaign_quota', 'campaign_imported']:
        assert x in acts, (x, acts)
    go(pa, '#/settings/admin'); settle(pa, 900)
    pa.locator('[data-key="ad-audit"]').scroll_into_view_if_needed(); settle(pa, 300)
    assert 'a importé la campagne' in pa.inner_text('[data-key="ad-audit"]')
    shot(pa, 'campagnes_journal_1366')

    # ---- Rémy au PC
    cr.close()
    cr, pr = new_page(b, real=True, w=1366, h=900)
    login(pr, 'remy')
    go(pr, f'#/c/{cid}/settings/campagne'); settle(pr, 1200)
    pr.wait_for_selector('[data-key="k-vie"]', timeout=8000)
    pr.locator('[data-key="k-usage"]').scroll_into_view_if_needed(); settle(pr, 200)
    shot(pr, 'campagnes_mj_cycle_1366')
    no_overflow(pr, 'Réglages → Campagne (1366)')

    for p, label in [(pa, 'administrateur'), (pr, 'Rémy'), (ps, 'Sarah')]:
        clean(p); assert_clean(p, label)
    for c in (ca, cr, cs):
        c.close()


@test('campagnes : panneau du MJ en anglais (thème sombre), sans un mot de français', real=True)
def t_campagnes_en(b):
    c, p = new_page(b, real=True, lang='en', scheme='dark')
    login(p, 'noah')
    m = re.search(r'#/c/([^/]+)', p.evaluate('location.hash'))
    if not m:
        p.click('a.ccard >> text=Mages de Toulouse'); settle(p, 600)
        m = re.search(r'#/c/([^/]+)', p.evaluate('location.hash'))
    cid = m.group(1)
    go(p, f'#/c/{cid}/settings/campagne'); settle(p, 1200)
    p.wait_for_selector('[data-key="k-vie"] [data-a="cv-export"]', timeout=8000)
    english_only(p.inner_text('[data-key="k-usage"]') + '\n' + p.inner_text('[data-key="k-vie"]'), 'panneau du MJ (EN)')
    p.locator('[data-key="k-vie"]').scroll_into_view_if_needed(); settle(p, 200)
    shot(p, 'campagnes_mj_en_sombre_390')
    no_overflow(p, 'panneau du MJ (EN, 390)')
    lc = low_contrast(p, '[data-key="k-usage"], [data-key="k-vie"]')
    assert not lc, f'contraste (sombre) : {lc}'
    targets(p, '[data-key="k-vie"]', 'panneau du MJ (EN)')
    # le clone est réservé à qui a le droit de créer des campagnes : le bouton le dit, le serveur refuse
    assert p.is_disabled('[data-a="cv-clone"]')
    assert 'right to create campaigns' in p.inner_text('[data-key="cv-clone"]')
    r = api(p, 'POST', f'/api/campaigns/{cid}/lifecycle/clone', {'name': 'x'})
    assert r['status'] == 403 and r['body']['error']['message'] == 'Only the administrator can create a campaign.', r
    clean(p); assert_clean(p, 'noah EN')
    c.close()
