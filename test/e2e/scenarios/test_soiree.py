# -*- coding: utf-8 -*-
"""Équipe « Soirée et combat » (vrai serveur : run.py --real) : session en cours, fil commun en temps réel, ligne privée,
fin de session sans IA (modèle pré-rempli), Slack confirmé (rien n'est envoyé sans confirmation), IA en flux simulée,
« Précédemment… », notifications, combat partagé (monstres du SRD dont un caché, « C'est à toi », fin de tour, PV des
monstres invisibles pour les joueurs, conflit 409), rencontre préparée (startEncounter), dés publics en temps réel,
statistiques avec consentement, voyage et calendrier. Français (julien, remy) et anglais (noah MJ, sarah) sans un mot
français à l'écran ; téléphone 390 px et PC 1366 px sans débordement ; captures dans quatre thèmes."""
import json, re, subprocess
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, ROOT, CFG, PASSWORD

CID = {}
COOKIES = {}  # une connexion par compte (le serveur limite à 10 connexions par minute)
_WORDS = []


def clean(p, extra=()):
    # CSP des polices (signalée au coordinateur), 401 au démarrage sans session, refus attendus du scénario
    p.errors[:] = [e for e in p.errors if 'fonts.googleapis.com' not in e and 'fonts.gstatic.com' not in e and 'Content Security Policy' not in e
                   and 'status of 401' not in e and not any(x in e for x in extra)]


def french_words():
    """Mots propres au dictionnaire français de l'équipe (jamais dans l'anglais), plus des restes possibles du serveur."""
    if _WORDS:
        return _WORDS
    out = subprocess.run(['node', '-e', "import('./web/src/i18n/parts/soiree.js').then((m) => console.log(JSON.stringify(m.default)))"], cwd=ROOT, capture_output=True, text=True, check=True)
    d = json.loads(out.stdout)
    flat = lambda v: ' '.join(v.values()) if isinstance(v, dict) else str(v)  # noqa: E731
    words = lambda s: set(w for w in re.findall(r"[A-Za-zÀ-ÿœ’']+", re.sub(r'\{\w+\}', ' ', s)) if len(w) >= 4)  # noqa: E731
    en = set(w.lower() for v in d['en'].values() for w in words(flat(v)))
    fr = set(w for v in d['fr'].values() for w in words(flat(v)))
    _WORDS.extend(sorted(w for w in fr if w.lower() not in en and w.lower() not in ('rémy', 'tobin')))
    _WORDS.extend(['commence', 'rejoint', 'Combat lancé', 'Tour de', 'PV', 'Gobelin', 'Présents', 'Réglages'])
    return _WORDS


def french_left(p):
    """Mots français dans l'interface (hors contenus écrits par les joueurs : .prose, .so-pre, champs de saisie ; 3.2 : textes
    des membres sur la couverture de l'accueil, .couv-m)."""
    txt = p.evaluate("""() => { const b = document.body.cloneNode(true); b.querySelectorAll('.prose, .so-pre, textarea, input, select, option, .so-fi, .so-hist .s, .so-hist .t, .list .s, .so-present, .pill .num, .couv-m').forEach((e) => e.remove());
      return b.innerText + ' ' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || '')).join(' '); }""")
    return [w for w in french_words() if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


# mêmes contrôles d'accessibilité que les écrans de base (test_base.py) : noms, étiquettes, id uniques, cibles ≥ 36 px,
# limités aux écrans de l'équipe (#view et feuilles ouvertes) : la coquille (rail, onglets, en-tête) relève du cœur
A11Y = r'''() => {
  const roots = [document.getElementById('view'), ...document.querySelectorAll('dialog.sheet[open]')].filter(Boolean);
  const all = (sel) => roots.flatMap((r) => Array.from(r.querySelectorAll(sel)));
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of all('button, a[href], [role="tab"]')) if (e.offsetParent !== null && !name(e)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of all('input:not([type="hidden"]), select, textarea')) {
    const ok = e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.closest('label');
    if (!ok) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  }
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  const small = all('button, a.btn, .chip, .seg label, .so-kind').filter((e) => e.offsetParent !== null && !e.closest('.tcard, .toast'))
    .map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.height < 35.5 || r.width < 35.5).map(([e, r]) => `cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  return Array.from(new Set(bad.concat(small)));
}'''


def a11y(p, label):
    issues = p.evaluate(A11Y)
    assert not issues, f'{label} : {issues}'


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def login_retry(p, user):
    """Connexion ; si le serveur limite les tentatives (10 par minute), on patiente puis on réessaie."""
    for attempt in range(4):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user)
        p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            settle(p)
            return
        except Exception:  # noqa: BLE001
            if attempt == 3:
                raise
            p.wait_for_timeout(20000)


def open_as(b, user, w=390, h=844, lang='fr', nosw=False):
    # nosw : sans service worker, pour que page.route intercepte les appels /api (IA, Slack simulés)
    q = '?nosw=1' if nosw else ''
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, query=q)
    if user in COOKIES and CID.get('id'):
        ctx.add_cookies(COOKIES[user])
        p.goto(f"{CFG['real']}/{q or '?'}{'&' if q else ''}e2e=1&again=1#/c/{CID['id']}/dashboard")
        p.wait_for_selector('body.ready', timeout=15000)
        # à sa première arrivée, le MJ est conduit sur l'écran du MJ
        p.wait_for_selector('.view-dashboard, .view-ecran-mj', timeout=10000)
    else:
        login_retry(p, user)
        if p.evaluate("location.hash.startsWith('#/campaigns')"):  # plusieurs campagnes (créées par d'autres scénarios)
            p.click('a.ccard >> text=Mages de Toulouse')
        p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
        CID['id'] = p.evaluate("location.hash.split('/')[2]")
        COOKIES[user] = ctx.cookies()
    settle(p, 400)
    if user == 'julien':
        ensure_tobin(p)
    return ctx, p


def ensure_tobin(p):
    """Tobin redevient le personnage actif de julien (d'autres scénarios lui créent d'autres personnages)."""
    chars = api(p, 'GET', f"/api/campaigns/{CID['id']}/characters")['body']['items']
    t = next(c for c in chars if c['mine'] and c['name'].startswith('Tobin'))
    if t.get('status') != 'active':
        api(p, 'PATCH', f"/api/campaigns/{CID['id']}/characters/{t['id']}", {'status': 'active'})
    p.evaluate("([c, id]) => window.__GDG.prefs.setCampaignPrefs(c, { activeCharacter: id })", [CID['id'], t['id']])
    p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/characters')", CID['id'])
    settle(p, 700)


def view(p, name, extra=''):
    go(p, f"#/c/{CID['id']}/{name}{extra}")
    p.wait_for_selector(f'.view-{name.split("/")[0]}', timeout=8000)
    settle(p, 500)


def reset_table(p):
    """Le MJ clôt les sessions ouvertes et le combat en cours (données de démonstration)."""
    cid = CID['id']
    for s in api(p, 'GET', f'/api/campaigns/{cid}/sessions/live')['body']['items']:
        api(p, 'POST', f'/api/campaigns/{cid}/sessions/{s["id"]}/end', {})
    cur = api(p, 'GET', f'/api/campaigns/{cid}/combat')['body']['current']
    if cur:
        api(p, 'POST', f'/api/campaigns/{cid}/combats/{cur["id"]}/ops', {'action': 'end', 'args': {}})
    # le cache du client (modules du tableau de bord) peut contenir l'état d'avant : on le périme
    p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c)", cid)
    settle(p, 300)


def accept_first_group(p):
    settle(p, 300)
    if p.locator('dialog.sheet[open] [data-ok]').count():
        p.click('dialog.sheet[open] [data-ok]')
        settle(p, 300)


def post_line(p, text, kind='note', vis='group'):
    p.click(f'.so-kinds label:has(input[value="{kind}"])')
    p.click(f'form[data-form="so-feed"] .so-vis label:has(input[value="{vis}"])')
    p.fill('#so-feed-in', text)
    p.press('#so-feed-in', 'Enter')
    if vis == 'group':
        accept_first_group(p)
    p.wait_for_selector(f'.so-feed .so-fi:has-text("{text}"):not(.so-pending)', timeout=8000)


def store_get(p, key):
    return p.evaluate('(k) => window.__GDG.store.get(k)', key)


# ------------------------------------------------------------------------------------------------ session
def ai_off(p):
    """IA indisponible pour cette page (d'autres scénarios peuvent avoir enregistré une clé Anthropic)."""
    p.route(re.compile(r'.*/api/campaigns/[^/]+/ai$'), lambda r: r.fulfill(status=200, content_type='application/json', body='{"available":false,"source":null,"model":"test"}') if r.request.method == 'GET' else r.fulfill(status=412, content_type='application/json', body='{"error":{"code":"ai_unavailable","message":"AI unavailable"}}'))
    forget_ai(p)


def forget_ai(p):
    # l'état de l'IA a pu être lu (et mis en cache) par un module du tableau de bord avant l'interception
    p.evaluate("(c) => window.__GDG.store.invalidate('/api/campaigns/' + c + '/ai')", CID['id'])


@test('soirée : session lancée par noah (anglais), julien et remy rejoignent, fil en temps réel, ligne privée, fin sans IA, Slack confirmé', real=True)
def t_session(b):
    cN, pN = open_as(b, 'noah', lang='en', nosw=True)
    ai_off(pN)
    reset_table(pN)
    view(pN, 'session')
    assert pN.locator('[data-a="so-start"]').count() == 1, pN.inner_text('#view')
    left = french_left(pN); assert not left, f'noah, aucune session : {left}'
    pN.click('[data-a="so-start"]')
    pN.wait_for_selector('.so-live', timeout=8000)
    assert 'Tonight' in pN.inner_text('.view-h h1')

    cJ, pJ = open_as(b, 'julien', nosw=True)
    ai_off(pJ)
    # la cloche : « Une session commence » (notification enregistrée), clic → écran Ce soir
    view(pJ, 'des')
    pJ.wait_for_selector('.so-bell .so-badge', timeout=8000)
    pJ.click('.so-bell')
    pJ.wait_for_selector('dialog.sheet[open] .so-notif', timeout=6000)
    assert 'Une session commence' in pJ.inner_text('dialog.sheet[open]'), pJ.inner_text('dialog.sheet[open]')
    pJ.click('dialog.sheet[open] .so-notif >> nth=0')
    pJ.wait_for_selector('.view-session .so-live', timeout=8000)
    settle(pJ, 400)
    pJ.click('[data-a="so-join"]')
    pJ.wait_for_selector('.so-join .pill.ok', timeout=8000)
    assert 'Tobin' in pJ.inner_text('.so-present'), pJ.inner_text('.so-present')

    cR, pR = open_as(b, 'remy', w=1366, h=900, nosw=True)
    view(pR, 'session')
    pR.click('[data-a="so-join"]')
    pR.wait_for_selector('.so-join .pill.ok', timeout=8000)

    # fil commun en temps réel (deux contextes) ; première publication au groupe confirmée
    post_line(pJ, 'Le portail runique s’ouvre', kind='clue')
    pR.wait_for_selector('.so-feed >> text=Le portail runique', timeout=8000)
    pN.wait_for_selector('.so-feed >> text=Le portail runique', timeout=8000)
    post_line(pR, 'Quarante po et une clé rouillée', kind='loot')
    pJ.wait_for_selector('.so-feed >> text=Quarante po', timeout=8000)
    # une ligne « Butin » propose d'ouvrir un butin pré-rempli (à tous les joueurs, pas aux invités)
    pJ.wait_for_selector('.so-fi:has-text("Quarante po") [data-a="tb-loot"]', timeout=8000)
    # ligne privée : visible de julien seul
    post_line(pJ, 'Je garde la clé en secret', vis='private')
    assert 'priv' in pJ.get_attribute('.so-fi:has-text("Je garde la clé")', 'class')
    post_line(pR, 'Mass Baf’ salue le gardien', kind='npc')
    pJ.wait_for_selector('.so-feed >> text=salue le gardien', timeout=8000)
    settle(pR, 800)
    assert 'Je garde la clé' not in pR.inner_text('.so-feed'), 'ligne privée invisible pour remy'
    assert 'Je garde la clé' not in pN.inner_text('.so-feed'), 'ligne privée invisible pour le MJ'
    a11y(pJ, 'session en cours (julien)'); a11y(pN, 'session en cours (noah)')
    shot(pJ, 'soiree_session_live_fr_mobile', full_page=True)
    shot(pR, 'soiree_session_live_fr_desktop', full_page=True)
    shot(pN, 'soiree_session_live_en_mobile', full_page=True)
    no_overflow(pJ, 'session 390'); no_overflow(pR, 'session 1366'); no_overflow(pN, 'session noah 390')
    left = french_left(pN); assert not left, f'noah, session en cours : {left}'

    # IA simulée chez remy (le serveur de test n'a pas de clé) : flux SSE intercepté
    ai_calls = []

    def ai_route(route):
        req = route.request
        if req.method == 'GET':
            route.fulfill(status=200, content_type='application/json', body='{"available":true,"source":"server","model":"test"}')
            return
        ai_calls.append({'url': req.url, 'body': json.loads(req.post_data or '{}')})
        chunks = ['# Résumé IA\n', '- Le portail s’ouvre.\n', '- Quarante po.'] if json.loads(req.post_data or '{}').get('mode') == 'recap' else ['## Précédemment (IA)\n', '- La compagnie a trouvé un portail.']
        body = ''.join(f'event: text\ndata: {json.dumps({"d": c})}\n\n' for c in chunks) + f'event: done\ndata: {json.dumps({"text": "".join(chunks)})}\n\n'
        route.fulfill(status=200, headers={'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache'}, body=body)
    pR.route(re.compile(r'.*/api/campaigns/[^/]+/ai(\?.*)?$'), ai_route)
    forget_ai(pR)
    pR.click('[data-a="so-end-start"]')
    pR.wait_for_selector('[data-a="so-ai-recap"]', timeout=8000)
    pR.click('[data-a="so-ai-recap"]')
    pR.wait_for_function("document.getElementById('so-sum')?.value.includes('Quarante po.') && !document.querySelector('[data-a=\"so-ai-recap\"]').disabled", timeout=8000)
    assert pR.input_value('#so-sum').startswith('# Résumé IA'), pR.input_value('#so-sum')
    assert ai_calls and ai_calls[0]['body']['mode'] == 'recap' and ai_calls[0]['body']['sessionId'] and 'stream=1' in ai_calls[0]['url'], ai_calls
    shot(pR, 'soiree_end_ai_stream_desktop')
    pR.click('[data-a="so-end-cancel"]'); settle(pR, 300)
    assert pR.locator('.so-live').count() == 1, 'annuler ne termine pas la session'

    # fin de session sans IA chez julien : modèle pré-rempli à partir du fil (lignes publiques seulement)
    slack_posts = []

    def slack_route(route):
        if route.request.method == 'GET':
            route.fulfill(status=200, content_type='application/json', body='{"configured":true}')
        else:
            slack_posts.append(json.loads(route.request.post_data or '{}'))
            route.fulfill(status=200, content_type='application/json', body='{"ok":true}')
    pJ.route(re.compile(r'.*/api/campaigns/[^/]+/slack$'), slack_route)
    pJ.click('[data-a="so-end-start"]')
    pJ.wait_for_selector('#so-sum', timeout=6000)
    pJ.wait_for_selector('.so-end [data-key="noai"]:has-text("IA indisponible")', timeout=8000)
    tpl = pJ.input_value('#so-sum')
    # le résumé est publié au groupe : rédigé dans la langue des contenus de la campagne (anglais ici), interface en français
    assert 'Le portail runique' in tpl and 'Quarante po' in tpl and '## Clues' in tpl and '## Loot' in tpl and 'Tobin' in tpl, tpl
    assert 'Je garde la clé' not in tpl, 'ligne privée absente du modèle'
    assert 'Résumé de la session' in pJ.inner_text('label[for="so-sum"]') and 'anglais' in pJ.inner_text('#so-sum-h'), pJ.inner_text('.so-end')
    assert 'Inspiration héroïque' in pJ.inner_text('.so-end .so-inspi'), pJ.inner_text('.so-end')
    pJ.fill('#so-sum', tpl.replace('## Open questions\n- ', '## Open questions\n- Qui a forgé le portail ?'))
    a11y(pJ, 'fin de session')
    shot(pJ, 'soiree_end_template_fr_mobile', full_page=True)
    no_overflow(pJ, 'fin de session 390')
    pJ.click('form[data-form="so-end"] button[type="submit"]')
    pJ.wait_for_selector('dialog.sheet[open] [data-ok]'); pJ.click('dialog.sheet[open] [data-ok]')
    pJ.wait_for_selector('.so-done', timeout=8000)
    assert 'Qui a forgé le portail' in pJ.inner_text('.so-recap')
    assert 'Publié au groupe' in pJ.inner_text('.so-done')
    # Slack : rien n'est envoyé sans confirmation explicite montrant le texte exact
    pJ.wait_for_selector('[data-a="so-slack"]', timeout=6000)
    pJ.click('[data-a="so-slack"]')
    pJ.wait_for_selector('dialog.sheet[open] [data-slack-text]')
    exact = pJ.inner_text('dialog.sheet[open] [data-slack-text]')
    assert 'Le portail runique' in exact and exact.startswith('*'), exact
    settle(pJ, 400)
    assert slack_posts == [], 'rien envoyé à l’ouverture'
    pJ.click('dialog.sheet[open] [data-close]'); settle(pJ, 400)
    assert slack_posts == [], 'rien envoyé après Annuler'
    pJ.click('[data-a="so-slack"]')
    pJ.wait_for_selector('dialog.sheet[open] [data-slack-send]')
    a11y(pJ, 'confirmation Slack')
    shot(pJ, 'soiree_slack_confirm_fr_mobile')
    exact = pJ.inner_text('dialog.sheet[open] [data-slack-text]')
    pJ.click('dialog.sheet[open] [data-slack-send]'); settle(pJ, 600)
    assert len(slack_posts) == 1 and slack_posts[0]['confirm'] is True and slack_posts[0]['text'].strip() == exact.strip(), slack_posts
    pJ.wait_for_selector('.so-done .pill:has-text("Envoyé sur Slack")')
    # Slack non configuré : bouton « Copier » à la place
    pJ.evaluate("(k) => window.__GDG.store.set(k, { configured: false })", f"/api/campaigns/{CID['id']}/slack")
    pJ.wait_for_selector('[data-a="so-copy"]', timeout=4000)
    assert pJ.locator('[data-a="so-slack"]').count() == 0
    shot(pJ, 'soiree_done_fr_mobile', full_page=True)

    # les autres voient la session se terminer en temps réel ; « Précédemment… » montre le résumé
    pR.wait_for_selector('.so-none', timeout=8000)
    view(pR, 'session', '/brief')
    pR.wait_for_selector('.so-brief >> text=Qui a forgé le portail', timeout=8000)
    pR.click('[data-a="so-brief-ai"]')
    pR.wait_for_selector('.so-briefai .prose >> text=La compagnie a trouvé un portail', timeout=8000)
    assert ai_calls[-1]['body']['mode'] == 'briefing', ai_calls
    a11y(pR, 'précédemment')
    shot(pR, 'soiree_brief_fr_desktop', full_page=True)
    no_overflow(pR, 'précédemment 1366')
    view(pN, 'session', '/brief')
    pN.wait_for_selector('.so-brief >> text=Qui a forgé le portail', timeout=8000)
    left = french_left(pN); assert not left, f'noah, précédemment : {left}'
    assert pN.locator('.so-briefai').count() == 0, 'pas de « version IA » quand l’IA est indisponible'
    shot(pN, 'soiree_brief_en_mobile', full_page=True)
    for c, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien'), (cR, pR, 'remy')):
        clean(p)
        assert_clean(p, label)
        c.close()


# ------------------------------------------------------------------------------------------------ combat
@test('soirée : combat partagé (monstres du SRD dont un caché, « C’est à toi », fin de tour, PV cachés, 409, rencontre préparée)', real=True)
def t_combat(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    reset_table(pN)
    view(pN, 'combat')
    left = french_left(pN); assert not left, f'noah, pas de combat : {left}'
    pN.click('[data-a="cb-start"]')
    pN.wait_for_selector('.so-add', timeout=8000)
    # trois gobelins visibles
    pN.fill('#cb-q', 'goblin'); pN.wait_for_selector('[data-a="cb-pick"][data-id="goblin-warrior"]', timeout=8000)
    pN.click('[data-a="cb-pick"][data-id="goblin-warrior"]')
    pN.wait_for_selector('form[data-form="cb-add"]')
    assert pN.input_value('#cb-hp') == '10' and pN.input_value('#cb-ac') == '15', 'PV et CA du SRD pré-remplis'
    pN.fill('#cb-count', '3')
    pN.click('form[data-form="cb-add"] button[type="submit"]')
    pN.wait_for_selector('.so-group:has-text("Goblin Warrior ×3")', timeout=8000)
    # un loup caché
    pN.fill('#cb-q', 'wolf'); pN.wait_for_selector('[data-a="cb-pick"][data-id="wolf"]', timeout=8000)
    pN.click('[data-a="cb-pick"][data-id="wolf"]')
    pN.wait_for_selector('form[data-form="cb-add"]')
    pN.check('form[data-form="cb-add"] input[name="hidden"]')
    pN.click('form[data-form="cb-add"] button[type="submit"]')
    pN.wait_for_selector('.so-cb.so-hidden:has-text("Wolf")', timeout=8000)
    assert '10/10' in pN.inner_text('.so-group'), 'le meneur voit les PV'

    cJ, pJ = open_as(b, 'julien')
    view(pJ, 'combat')
    pJ.wait_for_selector('.so-order', timeout=8000)
    txt = pJ.inner_text('.so-order')
    assert 'Goblin Warrior' in txt and 'Wolf' not in txt, txt
    assert '10/10' not in txt and pJ.locator('.so-order .so-hp').count() == 0, 'PV des monstres invisibles pour julien'
    cur = store_get(pJ, f"/api/campaigns/{CID['id']}/combat")['current']
    assert all('hp' not in c for c in cur['order'] if c['kind'] != 'pc') and not any(c['name'] == 'Wolf' for c in cur['order']), cur
    # rejoindre avec mon personnage et mon jet d'initiative (saisi)
    pJ.fill('#cb-init-in', '30')
    pJ.click('form[data-form="cb-join"] button[type="submit"]')
    pJ.wait_for_selector('.so-cb.so-mine:has-text("Tobin")', timeout=8000)
    assert pJ.inner_text('.so-cb.so-mine .so-init').strip() == '30'
    a11y(pJ, 'combat joueur')
    shot(pJ, 'soiree_combat_player_fr_mobile', full_page=True)
    no_overflow(pJ, 'combat joueur 390')

    # le meneur passe les tours jusqu'à Tobin ; julien est ailleurs : toast global « C'est à toi »
    view(pJ, 'des')
    key = f"/api/campaigns/{CID['id']}/combat"
    for _ in range(8):
        c = store_get(pN, key)['current']
        nxt = c['order'][(next(i for i, x in enumerate(c['order']) if x['id'] == c['turnId']) + 1) % len(c['order'])]
        pN.click('.so-turn [data-a="cb-next"]'); settle(pN, 500)
        if nxt['name'].startswith('Tobin'):
            break
    # le bandeau fixe sous l'en-tête remplace le toast (qui recouvrait le bouton « États »)
    pJ.wait_for_selector('#top .tb-now', timeout=8000)
    assert 'Voir le combat' in pJ.inner_text('#top .tb-now')
    view(pJ, 'combat')
    pJ.wait_for_selector('#top .tb-now', timeout=8000)
    assert 'C’est à toi' in pJ.inner_text('#top .tb-now')
    shot(pJ, 'soiree_combat_yourturn_fr_mobile')
    pJ.click('#top .tb-now [data-a="tb-end"]')
    pJ.wait_for_selector('#top .tb-now', state='detached', timeout=8000)
    pN.wait_for_function("(k) => { const c = window.__GDG.store.get(k)?.current; const t = c && c.order.find((x) => x.id === c.turnId); return t && !t.name.startsWith('Tobin'); }", arg=key, timeout=8000)

    # dégâts rapides sur un gobelin (meneur) ; invisibles en chiffres pour julien
    pN.click('.so-group .so-mchip >> nth=0')
    pN.wait_for_selector('dialog.sheet[open] [data-x="hp"]')
    assert 'Damage / healing' in pN.inner_text('dialog.sheet[open] [data-x="hp"]')
    pN.click('dialog.sheet[open] [data-x="hp"]')
    # pavé de PV commun : touche 4 puis « Take 4 damage »
    pN.wait_for_selector('dialog.sheet[open] .hp-k[data-hpk="4"]'); pN.click('dialog.sheet[open] .hp-k[data-hpk="4"]')
    assert 'Take 4 damage' in pN.inner_text('dialog.sheet[open] [data-ok]'), pN.inner_text('dialog.sheet[open] [data-ok]')
    pN.click('dialog.sheet[open] [data-ok]')
    pN.wait_for_selector('.so-group .so-mchip:has-text("6/10")', timeout=8000)
    settle(pJ, 800)
    assert '6/10' not in pJ.inner_text('.so-order')
    # révéler le loup
    pN.click('.so-cb:has-text("Wolf") [data-a="cb-hide"]')
    pJ.wait_for_selector('.so-order >> text=Wolf', timeout=8000)
    # conflit 409 : version périmée côté client → rechargement silencieux et reprise
    pN.evaluate("(k) => window.__GDG.store.patch(k, (d) => ({ current: { ...d.current, version: d.current.version - 1 } }))", key)
    before = store_get(pN, key)['current']['turnId']
    pN.click('.so-turn [data-a="cb-next"]'); settle(pN, 900)
    assert store_get(pN, key)['current']['turnId'] != before, 'opération réappliquée après 409'
    assert pN.locator('.toast.error').count() == 0, 'pas d’erreur affichée'
    left = french_left(pN); assert not left, f'noah, combat : {left}'
    a11y(pN, 'combat meneur')
    shot(pN, 'soiree_combat_lead_en_desktop', full_page=True)
    no_overflow(pN, 'combat meneur 1366')
    pN.set_viewport_size({'width': 390, 'height': 844}); settle(pN, 300)
    no_overflow(pN, 'combat meneur 390')
    shot(pN, 'soiree_combat_lead_en_mobile', full_page=True)
    # fin du combat
    pN.click('[data-a="cb-end"]'); pN.wait_for_selector('dialog.sheet[open] [data-ok]'); pN.click('dialog.sheet[open] [data-ok]')
    pN.wait_for_selector('[data-a="cb-start"]', timeout=8000)
    pJ.wait_for_selector('.view-combat .so-none', timeout=8000)

    # rencontre préparée par le MJ (entrée « encounter ») lancée par startEncounter(ctx, entry)
    enc = api(pN, 'POST', f"/api/campaigns/{CID['id']}/entries", {'type': 'encounter', 'title': 'Crypt ambush', 'visibility': 'gm', 'data': {'monsters': [{'srd': 'goblin-boss', 'count': 1}, {'srd': {'kind': 'monstre', 'id': 'goblin-minion'}, 'count': 2, 'hidden': True}, {'name': 'Cult fanatic', 'hp': 33, 'ac': 13, 'init': 12}]}})['body']
    res = pN.evaluate("async (e) => { const v = await window.__soiree.startEncounter(window.__GDG.app.ctx(), e); return v.order.map((c) => [c.name, c.hidden, c.hp && c.hp.max]); }", enc)
    names = sorted(r[0] for r in res)
    assert names == ['Cult fanatic', 'Goblin Boss', 'Goblin Minion 1', 'Goblin Minion 2'], res
    assert all(r[1] for r in res if r[0].startswith('Goblin Minion')) and dict((r[0], r[2]) for r in res)['Goblin Boss'] == 21, res
    pN.wait_for_selector('.view-combat .so-ordercard:has-text("Crypt ambush")', timeout=8000)
    pJ.wait_for_selector('.so-order >> text=Goblin Boss', timeout=8000)
    assert 'Goblin Minion' not in pJ.inner_text('.so-order'), 'monstres cachés de la rencontre invisibles'
    # une rencontre lancée pendant un combat : jamais de fusion silencieuse (confirmation ; Annuler n'ajoute rien)
    n0 = len(store_get(pN, key)['current']['order'])
    pN.evaluate("(e) => { window.__encP = window.__soiree.startEncounter(window.__GDG.app.ctx(), e, { navigate: false }).then(() => 'ok', (err) => (err.cancelled ? 'cancelled' : err.message)); }", enc)
    # (sous charge, la feuille précédente peut être encore en train de se fermer : on attend la bonne)
    conf = 'dialog.sheet[open]:has-text("Combat already in progress")'
    pN.wait_for_selector(conf + ' [data-ok]', timeout=8000)
    assert 'Crypt ambush' in pN.inner_text(conf), pN.inner_text(conf)
    pN.click(conf + ' .sheet-f [data-close]')
    assert pN.evaluate('() => window.__encP') == 'cancelled'
    settle(pN, 400)
    assert len(store_get(pN, key)['current']['order']) == n0, 'rien n’a été ajouté'
    reset_table(pN)
    for c, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien')):
        clean(p, ('status of 409',))
        assert_clean(p, label)
        c.close()


# ------------------------------------------------------------------------------------------------ dés
@test('soirée : dés publics en temps réel, jet privé, statistiques avec consentement, anglais (sarah)', real=True)
def t_dice(b):
    cJ, pJ = open_as(b, 'julien')
    cR, pR = open_as(b, 'remy', w=1366, h=900)
    view(pJ, 'des'); view(pR, 'des')
    # jet public de julien → visible chez remy en temps réel
    pJ.click('.so-roller .so-vis label:has(input[value="group"])')
    pJ.click('.so-roller [data-a="ds-roll"][data-e="1d20"]')
    accept_first_group(pJ)
    pJ.wait_for_selector('.so-result .so-total', timeout=8000)
    total = pJ.inner_text('.so-result .so-total').strip()
    pR.wait_for_selector('.so-hist li:has-text("Julien")', timeout=8000)
    assert total in pR.inner_text('.so-hist li:has-text("Julien") >> nth=0')
    # jet privé : invisible pour remy
    pJ.click('.so-roller .so-vis label:has(input[value="private"])')
    pJ.fill('#ds-expr', '1d6+100'); pJ.fill('#ds-label', 'Secret')
    pJ.press('#ds-expr', 'Enter'); settle(pJ, 800)
    assert 'Secret' in pJ.inner_text('.so-hist')
    settle(pR, 800)
    assert 'Secret' not in pR.inner_text('.so-hist'), 'jet privé invisible pour remy'
    # avantage
    pJ.click('.so-roller label:has(input[value="adv"])')
    pJ.click('.so-roller [data-a="ds-roll"][data-e="1d20"]'); settle(pJ, 800)
    assert pJ.locator('.so-result .pill:has-text("Avantage")').count() == 1
    # statistiques : sans consentement, remy ne voit pas julien
    assert 'Julien' not in pR.inner_text('.so-stats table'), pR.inner_text('.so-stats table')
    assert pJ.locator('.so-stats input[data-a="ds-consent"]').is_checked() is False
    assert 'jets privés' in pJ.inner_text('.so-consent'), 'consentement expliqué'
    pJ.click('.so-consent label.check'); settle(pJ, 800)
    pR.reload(); pR.wait_for_selector('.so-stats table', timeout=8000); settle(pR, 600)
    assert 'Julien' in pR.inner_text('.so-stats table'), pR.inner_text('.so-stats')
    a11y(pJ, 'dés'); a11y(pR, 'dés (PC)')
    shot(pJ, 'soiree_des_fr_mobile', full_page=True)
    shot(pR, 'soiree_des_fr_desktop', full_page=True)
    no_overflow(pJ, 'dés 390'); no_overflow(pR, 'dés 1366')
    # sarah (anglais) : jets publics des autres, pas de français
    cS, pS = open_as(b, 'sarah', lang='en')
    view(pS, 'des')
    pS.wait_for_selector('.so-hist li:has-text("Julien")', timeout=8000)
    assert 'Secret' not in pS.inner_text('.so-hist')
    left = french_left(pS); assert not left, f'sarah, dés : {left}'
    shot(pS, 'soiree_des_en_mobile', full_page=True)
    no_overflow(pS, 'dés sarah 390')
    # retrait du consentement
    pJ.click('.so-consent label.check'); settle(pJ, 800)
    pR.reload(); pR.wait_for_selector('.so-stats table', timeout=8000); settle(pR, 600)
    assert 'Julien' not in pR.inner_text('.so-stats table')
    for c, p, label in ((cJ, pJ, 'julien'), (cR, pR, 'remy'), (cS, pS, 'sarah')):
        clean(p)
        assert_clean(p, label)
        c.close()


# ------------------------------------------------------------------------------------------------ voyage
@test('soirée : voyage (jours, rations, manger en un geste, annulation) et calendrier en jeu (MJ)', real=True)
def t_travel(b):
    cJ, pJ = open_as(b, 'julien')
    view(pJ, 'voyage')
    pJ.fill('#tr-miles', '48')
    pJ.click('label:has(input[name="tr-pace"][value="slow"])'); settle(pJ, 400)
    assert pJ.inner_text('.so-kv4 > div >> nth=0').split()[-1] == '3', pJ.inner_text('.so-kv4')
    assert 'Avantage en Perception' in pJ.inner_text('.so-tres')
    pJ.fill('#tr-hours', '10'); settle(pJ, 400)
    assert 'DD 11' in pJ.inner_text('.so-tres') and 'DD 12' in pJ.inner_text('.so-tres'), pJ.inner_text('.so-tres')
    before = pJ.inner_text('.so-tres .hint')
    pJ.click('[data-a="tr-eat"][data-n="1"]')
    pJ.wait_for_selector('.toast:has-text("mange 1 ration")', timeout=8000)
    settle(pJ, 400)
    assert pJ.inner_text('.so-tres .hint') != before, (before, pJ.inner_text('.so-tres .hint'))
    pJ.click('#top [data-a="undo"]'); settle(pJ, 1000)
    assert pJ.inner_text('.so-tres .hint') == before, 'annulation : rations rendues'
    assert pJ.locator('[data-a="cal-add"]').count() == 0 and pJ.locator('[data-a="cal-set"]').count() == 0, 'calendrier : MJ seulement'
    a11y(pJ, 'voyage')
    shot(pJ, 'soiree_voyage_fr_mobile', full_page=True)
    no_overflow(pJ, 'voyage 390')
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    view(pN, 'voyage')
    if pN.locator('.so-cal [data-a="cal-set"]').count():
        pN.click('.so-cal [data-a="cal-set"] >> nth=0')
        pN.wait_for_selector('dialog.sheet[open] #f-year')
        pN.fill('#f-year', '1492'); pN.select_option('#f-month', '0'); pN.fill('#f-day', '1')
        pN.click('dialog.sheet[open] [data-ok]')
    pN.wait_for_selector('.so-caldate', timeout=8000)
    pJ.wait_for_selector('.so-caldate', timeout=8000)
    j0 = pJ.inner_text('.so-caldate b')
    d0 = pN.inner_text('.so-caldate b')
    pN.click('[data-a="cal-add"][data-n="1"]')
    pN.wait_for_function("(d) => document.querySelector('.so-caldate b').textContent !== d", arg=d0, timeout=8000)
    d1 = pN.inner_text('.so-caldate b')
    assert 'year' in d1, d1
    pJ.wait_for_function("(d) => (document.querySelector('.so-caldate b')?.textContent || '') !== d", arg=j0, timeout=8000)
    assert ' an ' in pJ.inner_text('.so-caldate b'), 'date en français chez julien, mise à jour en temps réel'
    left = french_left(pN); assert not left, f'noah, voyage : {left}'
    a11y(pN, 'voyage (MJ)')
    shot(pN, 'soiree_voyage_en_desktop', full_page=True)
    no_overflow(pN, 'voyage 1366')
    for c, p, label in ((cJ, pJ, 'julien'), (cN, pN, 'noah')):
        clean(p)
        assert_clean(p, label)
        c.close()


# ------------------------------------------------------------------------------------------------ modules et thèmes
@test('soirée : modules (session, initiative, groupe, synergies, voyage, calendrier, dés) et captures dans quatre thèmes', real=True)
def t_widgets_themes(b):
    cN, pN = open_as(b, 'noah', lang='en')
    reset_table(pN)
    api(pN, 'POST', f"/api/campaigns/{CID['id']}/sessions", {'title': 'Session test'})
    cur = api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats", {'name': 'Bridge', 'combatants': [{'kind': 'npc', 'name': 'Ogre', 'init': 8, 'hp': 59, 'ac': 11}]})['body']
    cJ, pJ = open_as(b, 'julien', w=1366, h=900)
    sid = api(pJ, 'GET', f"/api/campaigns/{CID['id']}/sessions/live")['body']['items'][0]['id']
    tobin = [c for c in api(pJ, 'GET', f"/api/campaigns/{CID['id']}/characters")['body']['items'] if c['mine'] and c['name'].startswith('Tobin')][0]
    api(pJ, 'POST', f"/api/campaigns/{CID['id']}/sessions/{sid}/join", {'characterId': tobin['id']})
    cR, pR = open_as(b, 'remy')
    mass = [c for c in api(pR, 'GET', f"/api/campaigns/{CID['id']}/characters")['body']['items'] if c['mine'] and c['status'] == 'active'][0]
    api(pR, 'POST', f"/api/campaigns/{CID['id']}/sessions/{sid}/join", {'characterId': mass['id']})
    cR.close()
    api(pJ, 'POST', f"/api/campaigns/{CID['id']}/combats/{cur['id']}/ops", {'action': 'join', 'args': {'characterId': tobin['id'], 'init': 15}})
    # tableau de bord avec tous les modules de l'équipe
    layout = {'v': 1, 'active': 'p1', 'pages': [{'id': 'p1', 'name': 'Soirée', 'widgets': [
        {'id': 'w1', 'type': 'session', 'size': 'm'}, {'id': 'w2', 'type': 'initiative', 'size': 'm'}, {'id': 'w3', 'type': 'groupe', 'size': 'm'},
        {'id': 'w4', 'type': 'synergies', 'size': 'm'}, {'id': 'w5', 'type': 'des', 'size': 'm'}, {'id': 'w6', 'type': 'voyage', 'size': 's'}, {'id': 'w7', 'type': 'calendrier', 'size': 's'}]}]}
    pJ.evaluate("(d) => window.__GDG.prefs.setCampaignPrefs(location.hash.split('/')[2], { dashboard: d })", layout)
    view(pJ, 'dashboard')
    # 2.0 (chantier F) : julien est présent à la soirée, « Ce soir » ouvre le mode Soirée ; le tableau de bord à un toucher
    if pJ.locator('[data-a="sv-mode"][data-to="dash"]').count():
        pJ.click('[data-a="sv-mode"][data-to="dash"]'); settle(pJ, 600)
    pJ.wait_for_selector('.wd[data-w-type="initiative"] .so-worder', timeout=8000)
    for wt in ('session', 'initiative', 'groupe', 'synergies', 'des', 'voyage', 'calendrier'):
        assert pJ.locator(f'.wd[data-w-type="{wt}"]').count() == 1, wt
    assert pJ.locator('.wd-err').count() == 0, pJ.inner_text('#view')
    # saisie rapide depuis le module « Ce soir »
    pJ.fill('.wd[data-w-type="session"] input[name="body"]', 'Ligne depuis le tableau de bord')
    pJ.press('.wd[data-w-type="session"] input[name="body"]', 'Enter'); accept_first_group(pJ)
    pJ.wait_for_selector('.wd[data-w-type="session"] .so-fi:has-text("Ligne depuis le tableau")', timeout=8000)
    assert 'Ce que tes alliés apportent à Tobin' in pJ.inner_text('.wd[data-w-type="synergies"]'), pJ.inner_text('.wd[data-w-type="synergies"]')
    # « Fin de mon tour » depuis le module initiative : le tour passe à Tobin (init 15 > 8)
    c = store_get(pJ, f"/api/campaigns/{CID['id']}/combat")['current']
    if not c['order'][0]['name'].startswith('Tobin') or c['turnId'] != c['order'][0]['id']:
        api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats/{cur['id']}/ops", {'action': 'next', 'args': {}})
    pJ.wait_for_selector('.wd[data-w-type="initiative"] .so-yourturn', timeout=8000)
    a11y(pJ, 'modules')
    shot(pJ, 'soiree_widgets_fr_desktop', full_page=True)
    no_overflow(pJ, 'modules 1366')
    pJ.click('.wd[data-w-type="initiative"] [data-a="wi-next"]')
    pJ.wait_for_selector('.wd[data-w-type="initiative"] .so-yourturn', state='detached', timeout=8000)
    pJ.set_viewport_size({'width': 390, 'height': 844}); settle(pJ, 400)
    no_overflow(pJ, 'modules 390')
    # captures dans quatre thèmes (écrans de l'équipe)
    for th in ('tobin', 'forge', 'antre-mj', 'sombre'):
        pJ.evaluate('(t) => window.__GDG.prefs.setUserPrefs({ theme: t })', th); settle(pJ, 300)
        for v in ('session', 'combat', 'des', 'voyage'):
            view(pJ, v)
            no_overflow(pJ, f'{v} {th}')
            shot(pJ, f'soiree_theme_{th}_{v}', full_page=True)
        view(pJ, 'dashboard'); shot(pJ, f'soiree_theme_{th}_dashboard', full_page=True)
    pJ.evaluate("() => window.__GDG.prefs.setUserPrefs({ theme: 'auto' })")
    # anglais : modules chez sarah
    cS, pS = open_as(b, 'sarah', lang='en')
    pS.evaluate("(d) => window.__GDG.prefs.setCampaignPrefs(location.hash.split('/')[2], { dashboard: d })", layout)
    view(pS, 'dashboard')
    pS.wait_for_selector('.wd[data-w-type="initiative"] .so-worder', timeout=8000)
    settle(pS, 600)
    left = french_left(pS); assert not left, f'sarah, modules : {left}'
    shot(pS, 'soiree_widgets_en_mobile', full_page=True)
    no_overflow(pS, 'modules sarah 390')
    reset_table(pN)
    for c, p, label in ((cN, pN, 'noah'), (cJ, pJ, 'julien'), (cS, pS, 'sarah')):
        clean(p)
        assert_clean(p, label)
        c.close()


# ------------------------------------------------------------------------------------------------ invité
@test('soirée : un invité suit la soirée sans aucun bouton d’écriture', real=True)
def t_guest(b):
    cN, pN = open_as(b, 'noah', lang='en')
    reset_table(pN)
    sid = api(pN, 'POST', f"/api/campaigns/{CID['id']}/sessions", {'title': 'Guest night'})['body']['id']
    api(pN, 'POST', f"/api/campaigns/{CID['id']}/sessions/{sid}/feed", {'body': 'The door creaks.', 'kind': 'note'})
    api(pN, 'POST', f"/api/campaigns/{CID['id']}/combats", {'name': 'Door', 'combatants': [{'kind': 'npc', 'name': 'Mimic', 'init': 12, 'hp': 58, 'ac': 12}]})
    cV, pV = open_as(b, 'visiteur')
    view(pV, 'session')
    pV.wait_for_selector('.so-feed >> text=The door creaks.', timeout=8000)
    for sel in ('[data-a="so-start"]', '[data-a="so-join"]', 'form[data-form="so-feed"]', '[data-a="so-end-start"]'):
        assert pV.locator(sel).count() == 0, sel
    view(pV, 'combat')
    pV.wait_for_selector('.so-order >> text=Mimic', timeout=8000)
    for sel in ('[data-a="cb-start"]', '[data-a="cb-next"]', '.so-joincb', '.so-add', '[data-a="cb-dmg"]', '[data-a="cb-end"]'):
        assert pV.locator(sel).count() == 0, sel
    assert '58' not in pV.inner_text('.so-order'), 'PV du monstre cachés'
    view(pV, 'des')
    assert pV.locator('[data-a="ds-roll"]').count() == 0 and pV.locator('[data-a="ds-consent"]').count() == 0
    view(pV, 'voyage')
    assert pV.locator('[data-a="tr-eat"]').count() == 0 and pV.locator('[data-a="cal-add"]').count() == 0
    a11y(pV, 'invité')
    shot(pV, 'soiree_guest_voyage_mobile', full_page=True)
    reset_table(pN)
    for c, p, label in ((cN, pN, 'noah'), (cV, pV, 'visiteur')):
        clean(p)
        assert_clean(p, label)
        c.close()
