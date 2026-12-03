# -*- coding: utf-8 -*-
"""Chantier J (2.0) contre le VRAI serveur : R23, commande inconnue dans la barre → Claude (IA dans l'appli) propose
une commande, appliquée seulement après « Appliquer ». La réponse de l'IA est simulée (interception de POST …/ai),
le reste est réel : statut de l'IA (clé du joueur), barre de commande, moteur, serveur, annulation.
Captures : test/e2e/shots/claude_j_*.png (390 px FR Registre, 1366 px EN Registre de nuit, Tobin)."""
import json
import re
from lib import test, new_page, login, settle, go, shot, no_overflow, assert_clean, set_prefs

KEY = 'sk-ant-api03-E2E-CHANTIER-J-ABCDEFGHIJKLMNOP'


def clean(p):
    p.errors[:] = [e for e in p.errors if 'fonts.g' not in e and 'Content Security Policy' not in e and 'status of 401' not in e]


def cid(p):
    return re.search(r'#/c/([^/?]+)', p.evaluate('location.hash')).group(1)


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, path, body]) => { const r = await fetch(path, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch (e) { return { status: r.status, body: t }; } }""", [method, path, body])


def toast_text(p):
    return p.evaluate("Array.from(document.querySelectorAll('#toasts .toast')).map((e) => e.textContent).join(' | ')")


def hp(p):
    return int(p.inner_text('.esp-hp-n'))


def fiche(p):
    go(p, f'#/c/{cid(p)}/fiche')
    p.wait_for_selector('.view-fiche #esp-cmd-fiche', timeout=8000)
    settle(p, 600)


def run_case(b, w, lang, theme, user, tag):
    ctx, p = new_page(b, w=w, h=844 if w < 800 else 900, real=True, lang=lang, scheme='dark' if 'nuit' in theme else 'light')
    login(p, user)
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=8000)
    set_prefs(p, theme=theme)
    me = api(p, 'GET', '/api/me')['body']['user']
    prev_lang = me.get('lang') or 'fr'
    if prev_lang != lang:
        api(p, 'PATCH', '/api/me', {'lang': lang})
        p.reload(); p.wait_for_selector('body.ready', timeout=15000); settle(p, 600)
    calls = []
    try:
        fiche(p)
        # 1) sans IA : le toast habituel (« En note »), aucune proposition
        p.fill('#esp-cmd-fiche', 'abracadabra'); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 900)
        t0 = toast_text(p)
        assert ('Garder en note' not in t0 and 'Demander à Claude' not in t0 and 'Ask Claude' not in t0), t0
        p.evaluate("document.querySelectorAll('#toasts .toast').forEach((e) => e.remove())")
        # 2) avec la clé du joueur : « Demander à Claude » ; la réponse de l'IA est simulée
        assert api(p, 'PUT', '/api/me/secrets/anthropic', {'value': KEY})['status'] == 200
        p.evaluate(f"window.__GDG && window.__GDG.store && window.__GDG.store.invalidate('/api/campaigns/{cid(p)}/ai', {{ exact: true }})")

        def on_ai(route):
            req = route.request
            if req.method != 'POST':
                return route.continue_()
            body = json.loads(req.post_data or '{}')
            calls.append(body)
            expl = 'Retire 3 PV (coup du rat).' if lang == 'fr' else 'Takes 3 HP off (rat bite).'
            route.fulfill(status=200, headers={'Content-Type': 'application/json'},
                          body=json.dumps({'mode': 'command', 'text': '', 'json': {'command': '-3 rat', 'explanation': expl, 'parsed': {'c': 'damage', 'args': {'amount': 3}}}}))
        # au niveau du contexte : les requêtes passent par le service worker de l'appli
        ctx.route(re.compile(r'.*/api/campaigns/[^/]+/ai$'), on_ai)
        hp0 = hp(p)
        typed = 'le rat me mord, trois points' if lang == 'fr' else 'the rat bites me for three'
        p.fill('#esp-cmd-fiche', typed); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 900)
        ask = 'Demander à Claude' if lang == 'fr' else 'Ask Claude'
        p.wait_for_selector(f'#toasts .toast-a:has-text("{ask}")', timeout=5000)
        assert p.input_value('#esp-cmd-fiche') == typed, 'la saisie reste dans la barre'
        p.click(f'#toasts .toast-a:has-text("{ask}")')
        p.wait_for_selector('dialog.sheet[open] [data-cmdia="apply"]:not([disabled])', timeout=8000)
        settle(p, 300)
        txt = p.inner_text('dialog.sheet[open]')
        assert '-3 rat' in txt, txt
        assert (('Commande proposée' in txt and 'Rien n’est appliqué' in txt) if lang == 'fr' else ('Suggested command' in txt and 'Nothing happens until' in txt)), txt
        assert '→' in txt, 'aperçu calculé par le moteur local'
        assert hp(p) == hp0, 'rien n’est appliqué avant « Appliquer »'
        assert calls and calls[-1]['mode'] == 'command' and calls[-1]['input'] == typed, calls
        # accessibilité : nom de la feuille, cibles de 44 px pour les boutons du pied
        sizes = p.evaluate("Array.from(document.querySelectorAll('dialog.sheet[open] .sheet-f .btn')).map((b) => b.getBoundingClientRect().height)")
        assert all(h >= 43 for h in sizes), sizes
        no_overflow(p, f'claude_j {tag}')
        shot(p, f'claude_j_{tag}')
        # Annuler : rien ne change ; puis Appliquer
        p.click('dialog.sheet[open] [data-close]'); settle(p, 500)
        assert hp(p) == hp0
        p.fill('#esp-cmd-fiche', typed); p.press('#esp-cmd-fiche', 'Enter'); settle(p, 900)
        p.click(f'#toasts .toast-a:has-text("{ask}")')
        p.wait_for_selector('dialog.sheet[open] [data-cmdia="apply"]:not([disabled])', timeout=8000)
        p.click('dialog.sheet[open] [data-cmdia="apply"]'); settle(p, 1200)
        assert hp(p) == hp0 - 3, (hp(p), hp0)
        # annulation par le bouton habituel
        p.click('#top [data-a="undo"]'); settle(p, 1200)
        assert hp(p) == hp0, (hp(p), hp0)
        clean(p)
        assert_clean(p, f'claude_j {tag}')
    finally:
        try:
            ctx.unroute(re.compile(r'.*/api/campaigns/[^/]+/ai$'))
        except Exception:
            pass
        api(p, 'DELETE', '/api/me/secrets/anthropic')
        if prev_lang != lang:
            api(p, 'PATCH', '/api/me', {'lang': prev_lang})
        ctx.close()


@test('chantier J · R23 : commande inconnue → Claude propose (FR, 390 px, Registre), appliquée seulement après confirmation', real=True)
def t_claude_j_fr(b):
    run_case(b, 390, 'fr', 'registre', 'julien', 'fr_390')


@test('chantier J · R23 : unknown command → Claude suggests (EN, 1366 px, Registre de nuit)', real=True)
def t_claude_j_en(b):
    run_case(b, 1366, 'en', 'registre-nuit', 'julien', 'en_1366')


@test('chantier J · R23 : thème de personnage (Tobin, 390 px)', real=True)
def t_claude_j_tobin(b):
    run_case(b, 390, 'fr', 'tobin', 'julien', 'tobin_390')
