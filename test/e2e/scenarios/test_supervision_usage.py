# -*- coding: utf-8 -*-
"""3.2 (lot 8, supervision-usage) contre le VRAI serveur (run.py --real) : Réglages → Administration.
1. Julien (administrateur, PC 1366) : « Serveur en direct » (tuiles, six courbes sur 30 jours dessinées en SVG, un jour
   sans mesure qui coupe la ligne, « Voir en tableau »), « Mesures d'usage » (écrans, chargements, erreurs par version).
2. Sonde de production : éteinte par défaut, allumée (confirmé), « Passer maintenant » : six étapes réussies sur le vrai
   serveur, sans toucher aux données des joueurs.
3. Journal : filtre « Sonde de production » → la ligne « a allumé la sonde » ; export CSV des mêmes lignes (séparateur
   « ; », en-tête français) ; texte libre sans résultat.
4. Santé des comptes : filtre « Sans double authentification », Rémy et Sarah cochés, « Déconnecter » confirmé : la
   session ouverte de Rémy est coupée (401).
5. Rémy refuse les mesures d'usage (Réglages → Confidentialité) : ses lots ne sont plus comptés, ceux de Julien oui ;
   Rémy n'a aucune section ni route d'administration (403).
6. Téléphone 390 px en mode sombre : pas de débordement, courbes lisibles ; anglais natif sans mot français."""
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, CFG

TOP = 'dialog.sheet[open]:not(.out)'
FRENCH = re.compile(r'[éèêàùçôîœ]|\b(le|la|les|des|une|est|pas|pour|avec|jours|sonde|journal|comptes)\b')


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and not re.search(r'status of (400|401|403|409)', e)]


def ok(p):
    p.wait_for_selector(f'{TOP} [data-ok]', timeout=6000); settle(p, 200)
    p.locator(TOP).last.locator('[data-ok]').click(); settle(p, 600)


def admin_page(p, cid):
    go(p, f'#/c/{cid}/settings/admin'); settle(p, 600)
    p.wait_for_selector('[data-key="ad-live"] .sv-tiles', timeout=10000)
    p.wait_for_selector('[data-key="ad-live"] .sv-chart', timeout=10000)


@test('supervision et usage : tableau de bord, sonde, journal filtré et CSV, santé des comptes, refus des mesures', real=True)
def t_supervision_usage(b):
    ctx, p = new_page(b, w=1366, h=900, real=True)
    ctx_r, pr = new_page(b, w=390, h=844, real=True)
    try:
        login(p, 'julien')
        cid = p.evaluate("location.hash.split('/')[2]")
        # Rémy ouvre une session avant le geste groupé (elle sera coupée)
        login(pr, 'remy')
        assert pr.evaluate("window.__GDG.api.get('/api/me').then(() => 200, e => e.status)") == 200

        # ---- 1. serveur en direct
        admin_page(p, cid)
        live = p.locator('[data-key="ad-live"]')
        txt = live.inner_text()
        for w in ['Connectés en direct', 'Temps de réponse', 'Disque utilisé', 'Base de données', 'Sur 30 jours']:
            assert w in txt, (w, txt[:500])
        assert live.locator('.sv-tile').count() == 8
        assert live.locator('svg.sv-chart').count() == 6, live.locator('svg.sv-chart').count()
        # les données de démo ont 29 jours mesurés et un trou : la courbe des requêtes a deux morceaux
        d = live.locator('[data-key="svc-requests"] .sv-line').get_attribute('d')
        assert d.count('M') == 2, d
        assert live.locator('[data-key="svc-requests"] svg title').text_content() == 'Requêtes par jour'
        live.locator('[data-key="svc-db"] summary').click(); settle(p, 200)
        assert live.locator('[data-key="svc-db"] table tbody tr').count() >= 28
        usage = p.locator('[data-key="ad-usage"]')
        usage.scroll_into_view_if_needed(); settle(p, 200)
        ut = usage.inner_text()
        assert 'Écrans les plus ouverts' in ut and 'Ouverture de l’appli' in ut and '3.2.0' in ut, ut[:600]
        assert usage.locator('.sv-bars li').count() >= 5
        assert usage.locator('[data-a="sv-usage-toggle"]').is_checked()
        live.scroll_into_view_if_needed(); settle(p, 200)
        shot(p, 'supervision-direct-pc')

        # ---- 2. sonde de production : éteinte, allumée, passage réel
        probe = p.locator('[data-key="ad-probe"]')
        probe.scroll_into_view_if_needed(); settle(p, 200)
        assert 'Éteinte' in probe.locator('[data-key="sp-state"]').inner_text()
        probe.locator('[data-a="sv-probe"][data-on="1"]').click()
        ok(p)
        p.wait_for_selector('[data-key="ad-probe"] [data-a="sv-probe-run"]', timeout=8000)
        assert 'sonde-' in probe.inner_text()
        probe.locator('[data-a="sv-probe-run"]').click()
        p.wait_for_function("document.querySelector('[data-key=\"sp-state\"]')?.textContent.includes('réussi')", timeout=30000)
        assert probe.locator('[data-key="sp-steps"] li').count() == 6
        assert probe.locator('[data-key="sp-steps"] .pill.bad').count() == 0, probe.inner_text()
        probe.scroll_into_view_if_needed(); settle(p, 200)
        shot(p, 'supervision-sonde-pc')
        # la sonde n'a rien changé chez les joueurs : la campagne de démo garde ses personnages
        persos = p.evaluate(f"window.__GDG.api.get('/api/campaigns/{cid}/characters').then(d => d.items.map(c => c.name))")
        assert 'Sentinelle' not in persos, persos

        # ---- 3. journal filtré et exporté
        aud = p.locator('[data-key="ad-auditx"]')
        aud.scroll_into_view_if_needed(); settle(p, 200)
        p.select_option('#f-svAction', 'probe_')
        aud.locator('form[data-form="sv-audit"] button[type="submit"]').click()
        # attendre le résultat FILTRÉ : juste après le clic, l'ancienne liste (« N lignes », toutes actions) est encore là,
        # puis un squelette pendant la lecture ; le lien CSV porte le filtre dès le rendu qui suit l'envoi
        p.wait_for_function("""() => { const r = document.querySelector('[data-key="sv-audit-res"]');
            return (document.querySelector('[data-key="sv-csv"]')?.getAttribute('href') || '').includes('action=probe_')
                && !!r && !r.querySelector('.skel') && !!r.querySelector('[data-key="sv-audit-n"]'); }""", timeout=8000)
        rows = aud.locator('.sv-audit-r li')
        assert rows.count() == 1, aud.inner_text()
        assert 'a allumé la sonde de production' in rows.first.inner_text(), rows.first.inner_text()
        href = aud.locator('[data-key="sv-csv"]').get_attribute('href')
        assert href == '/api/admin/audit/csv?action=probe_', href
        csv = p.evaluate(f"fetch({href!r}, {{ credentials: 'same-origin' }}).then(r => r.text())")
        lines = csv.lstrip('﻿').strip().split('\r\n')
        assert lines[0].startswith('date;auteur;action'), lines[0]
        assert len(lines) == 2 and 'probe_enabled' in lines[1], lines
        p.fill('#f-svQ', 'zzz-introuvable')
        aud.locator('form[data-form="sv-audit"] button[type="submit"]').click()
        p.wait_for_function("document.querySelector('[data-key=\"sv-audit-n\"]')?.textContent.includes('Aucune')", timeout=8000)
        aud.locator('[data-a="sv-audit-clear"]').click(); settle(p, 400)
        assert p.input_value('#f-svQ') == ''

        # ---- 4. santé des comptes : déconnexion groupée confirmée
        acc = p.locator('[data-key="ad-accounts"]')
        acc.scroll_into_view_if_needed(); settle(p, 200)
        acc.locator('input[name="sv-flag"][value="no2fa"]').check(force=True); settle(p, 400)
        names = acc.locator('.sv-accounts li').all_inner_texts()
        assert any('@remy' in n for n in names) and any('@sarah' in n for n in names), names
        assert not any('sonde-' in n for n in names), 'le compte de la sonde n’est pas listé'
        for u in ['remy', 'sarah']:
            acc.locator('.sv-accounts li', has_text=f'@{u}').locator('input[data-a="sv-pick"]').check(); settle(p, 250)
        assert '2 comptes cochés' in acc.inner_text()
        acc.locator('[data-a="sv-bulk"][data-action="signout"]').click()
        p.wait_for_selector(f'{TOP}:has-text("2 comptes")', timeout=6000)
        ok(p)
        p.wait_for_selector('.toast:has-text("2 comptes déconnectés")', timeout=8000)
        shot(p, 'supervision-comptes-pc')
        assert pr.evaluate("window.__GDG.api.get('/api/notifications?limit=1', { noAuthRedirect: true }).then(() => 200, e => e.status)") == 401

        # ---- 5. Rémy refuse les mesures d'usage ; aucune administration pour lui
        pr.goto(f"{CFG['real']}/?e2e=1#/login"); pr.wait_for_selector('body.ready', timeout=15000)
        login(pr, 'remy')
        go(pr, f'#/c/{cid}/settings/confidentialite'); settle(pr, 600)
        box = pr.locator('[data-key="c-usage"] input[data-k="usageOptOut"]')
        box.wait_for(timeout=8000)
        assert not box.is_checked()
        box.check(); settle(pr, 800)
        pr.wait_for_function("window.__GDG.api.get('/api/me').then(d => d.user.prefs && d.user.prefs.usageOptOut === true)", timeout=8000)
        lot = "{ v: '3.2.0', screens: { fiche: 1 }, loads: [{ k: 'view', ms: 120 }] }"
        assert pr.evaluate(f"window.__GDG.api.post('/api/usage', {lot}, {{ queue: false }}).then(d => d.kept)") is False
        assert p.evaluate(f"window.__GDG.api.post('/api/usage', {lot}, {{ queue: false }}).then(d => d.kept)") is True
        for path in ['/api/admin/metrics', '/api/admin/usage', '/api/admin/audit/search', '/api/admin/accounts/health', '/api/admin/probe']:
            st = pr.evaluate(f"window.__GDG.api.get({path!r}).then(() => 200, e => e.status)")
            assert st == 403, (path, st)
        go(pr, f'#/c/{cid}/settings'); settle(pr, 600)
        assert pr.locator('[data-key="ad-live"], [data-key="ad-probe"], [data-key="ad-accounts"]').count() == 0
        clean(pr); assert_clean(pr, 'refus des mesures (joueur)')

        # la sonde est rééteinte (état de départ)
        probe.scroll_into_view_if_needed()
        probe.locator('[data-a="sv-probe"][data-on="0"]').click()
        ok(p)
        p.wait_for_function("document.querySelector('[data-key=\"sp-state\"]')?.textContent.includes('Éteinte')", timeout=8000)
        clean(p); assert_clean(p, 'supervision (administrateur)')
    finally:
        ctx_r.close()
        ctx.close()

    # ---- 6. téléphone, mode sombre ; anglais natif
    ctx3, p3 = new_page(b, w=390, h=844, real=True, scheme='dark')
    try:
        login(p3, 'julien')
        admin_page(p3, cid)
        assert 'theme-registre-nuit' in p3.evaluate('document.documentElement.className')
        no_overflow(p3, 'supervision 390 px sombre')
        box = p3.locator('[data-key="svc-requests"] svg').bounding_box()
        assert box and box['width'] >= 300, box
        p3.locator('[data-key="ad-live"]').scroll_into_view_if_needed(); settle(p3, 200)
        shot(p3, 'supervision-tel-sombre')
        p3.locator('[data-key="ad-accounts"]').scroll_into_view_if_needed(); settle(p3, 200)
        no_overflow(p3, 'santé des comptes 390 px')
        shot(p3, 'supervision-comptes-tel-sombre')
        # anglais natif
        p3.evaluate("window.__GDG.api.patch('/api/me', {lang:'en'})"); settle(p3, 300)
        p3.evaluate("window.__GDG.i18n.setLang('en')"); settle(p3, 400)
        admin_page(p3, cid)
        # textes de l'interface seulement : noms des comptes, lignes du journal et compte de la sonde (des données) retirés
        t = p3.evaluate("""() => ['ad-live', 'ad-usage', 'ad-auditx', 'ad-accounts', 'ad-limits', 'ad-probe'].map((k) => {
            const c = document.querySelector(`[data-key="${k}"]`).cloneNode(true);
            c.querySelectorAll('.sv-accounts, .sv-audit-r, .sv-probe-acct, .sv-bars, .sv-table, .sv-tmini tbody').forEach((e) => e.remove());
            return c.innerText; }).join('\\n')""")
        assert 'Server live' in t and 'Usage metrics' in t and 'Production probe' in t and 'Account health' in t, t[:400]
        left = sorted(set(t[max(0, m.start() - 20):m.end() + 20] for m in FRENCH.finditer(t)))
        assert not left, left
        no_overflow(p3, 'supervision 390 px anglais')
        shot(p3, 'supervision-tel-en')
        p3.evaluate("window.__GDG.api.patch('/api/me', {lang:'fr'})"); settle(p3, 300)
        clean(p3); assert_clean(p3, 'supervision téléphone')
    finally:
        ctx3.close()
