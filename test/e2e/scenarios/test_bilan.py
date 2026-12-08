# -*- coding: utf-8 -*-
"""Bilan de la soirée et statistiques de la compagnie (vrai serveur : run.py --real).
1. Une soirée jouée par l'API (jets publics et privés de julien, combat avec une créature cachée, dégâts, soins, butin,
   citation, note privée), puis le bilan du MJ (noah, anglais, PC 1366 : aucun mot français du chantier) : tuiles,
   distinctions, rien de caché ni de privé ; une ligne retirée d'un toucher ; avant publication, julien n'a rien.
2. L'écran de table (1280×720 en français, 1920×1080 en anglais) : la page « Bilan de la soirée » sans la ligne
   retirée ni rien de privé, lisible à 3 m ; elle s'en va quand le MJ la retire.
3. Publication dans le journal ; julien (français, téléphone 390, clair et sombre) est prévenu et relit le bilan depuis
   la séance (« Précédemment… »), sans aucun geste du MJ.
4. Statistiques de la compagnie : graphiques SVG faits main (nom accessible, tableau des chiffres), tuiles, cartes par
   joueur ; téléphone et PC, clair et sombre, sans débordement."""
import json, re, subprocess
from lib import test, new_page, settle, go, shot, no_overflow, assert_clean, ROOT, PASSWORD

CID = {}
_WORDS = []
SECRET = re.compile(r'SECRET')


def api(p, method, path, body=None):
    return p.evaluate("""async ([m, u, b]) => { const r = await fetch(u, { method: m, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Grimoire': '1' }, body: b == null ? undefined : JSON.stringify(b) });
      let j = null; try { j = await r.json(); } catch (e) { /* */ } return { status: r.status, body: j }; }""", [method, path, body])


def clean(p):
    p.errors[:] = [e for e in p.errors if 'status of 401' not in e and 'status of 404' not in e and 'fonts.g' not in e and 'Content Security Policy' not in e]


def open_as(b, user, w=390, h=844, lang='fr', scheme='light'):
    ctx, p = new_page(b, w=w, h=h, real=True, lang=lang, scheme=scheme)
    for attempt in range(3):
        p.wait_for_selector('form[data-form="login"]')
        p.fill('#f-username', user); p.fill('#f-password', PASSWORD)
        p.click('form[data-form="login"] button[type="submit"]')
        try:
            p.wait_for_function("location.hash.startsWith('#/c/') || location.hash.startsWith('#/campaigns')", timeout=8000)
            break
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
            p.wait_for_timeout(5000)
    if p.evaluate("location.hash.startsWith('#/campaigns')"):
        p.click('a.ccard >> text=Mages de Toulouse')
    p.wait_for_function("location.hash.startsWith('#/c/')", timeout=10000)
    CID['id'] = p.evaluate("location.hash.split('/')[2]")
    if user == 'noah':
        p.wait_for_selector('.view-dashboard, .view-ecran-mj, .view-accueil', timeout=10000)
    settle(p, 400)
    return ctx, p


def B():
    return f"/api/campaigns/{CID['id']}"


def view(p, path):
    go(p, f"#/c/{CID['id']}/{path}")
    settle(p, 600)


def reset(p):
    for s in api(p, 'GET', B() + '/sessions/live')['body']['items']:
        api(p, 'POST', f"{B()}/sessions/{s['id']}/end", {})
    cur = api(p, 'GET', B() + '/combat')['body']['current']
    if cur:
        api(p, 'POST', f"{B()}/combats/{cur['id']}/ops", {'action': 'end', 'args': {}})


def french_words():
    """Mots propres au dictionnaire français du bilan (jamais dans l'anglais)."""
    if _WORDS:
        return _WORDS
    out = subprocess.run(['node', '-e', "import('./web/src/i18n/parts/recap.js').then((m) => console.log(JSON.stringify(m.default)))"], cwd=ROOT, capture_output=True, text=True, check=True)
    d = json.loads(out.stdout)
    flat = lambda v: ' '.join(v.values()) if isinstance(v, dict) else str(v)  # noqa: E731
    words = lambda s: set(w for w in re.findall(r"[A-Za-zÀ-ÿœ’']+", re.sub(r'\{\w+\}', ' ', s)) if len(w) >= 5)  # noqa: E731
    en = set(w.lower() for v in d['en'].values() for w in words(flat(v)))
    _WORDS.extend(sorted(w for w in set(w for v in d['fr'].values() for w in words(flat(v))) if w.lower() not in en))
    return _WORDS


def french_left(p, scope='#view'):
    txt = p.evaluate("""(scope) => { let out = ''; for (const r of document.querySelectorAll(scope)) { const b = r.cloneNode(true);
      b.querySelectorAll('.rc-quote, .rc-title, .rc-tvtitle, select, option').forEach((e) => e.remove()); out += ' ' + (b.innerText || b.textContent); }
      out += ' ' + Array.from(document.querySelectorAll(scope + ' [aria-label], ' + scope + ' [title]')).map((e) => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).join(' ');
      return out + ' ' + Array.from(document.querySelectorAll(scope + ' svg title')).map((e) => e.textContent).join(' '); }""", scope)
    return [w for w in french_words() if re.search(r'(?<![\wÀ-ÿ])' + re.escape(w) + r'(?![\wÀ-ÿ])', txt)]


# contrôles d'accessibilité du chantier (#view) : noms, étiquettes, id uniques, cibles d'au moins 44 px
A11Y = r'''() => {
  const root = document.getElementById('view');
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').trim();
  const bad = [];
  for (const e of root.querySelectorAll('button, a[href], select, summary')) if (e.offsetParent !== null && !name(e) && !(e.labels && e.labels.length)) bad.push('sans nom : ' + e.outerHTML.slice(0, 90));
  for (const e of root.querySelectorAll('input:not([type="hidden"]), select')) if (!(e.labels?.length || e.getAttribute('aria-label') || e.closest('label'))) bad.push('champ sans étiquette : ' + e.outerHTML.slice(0, 90));
  for (const e of document.querySelectorAll('[id]')) if (document.querySelectorAll('#' + CSS.escape(e.id)).length > 1) bad.push('id en double : ' + e.id);
  for (const e of root.querySelectorAll('.rc-page button, .rc-page a.btn, .rc-tabs .chip, .rc-page summary, .rc-page select')) {
    const r = e.getBoundingClientRect();
    if (e.offsetParent !== null && (r.height < 43.5 || r.width < 43.5)) bad.push(`cible ${Math.round(r.width)}×${Math.round(r.height)} : ${e.outerHTML.slice(0, 70)}`);
  }
  for (const s of root.querySelectorAll('svg.rc-chart')) if (!s.getAttribute('aria-labelledby') || !document.getElementById(s.getAttribute('aria-labelledby'))?.textContent) bad.push('graphique sans nom');
  return bad;
}'''


def a11y(p, label):
    issues = p.evaluate(A11Y)
    assert not issues, f'{label} : {issues}'


def play_session(pN, pJ, title):
    """Une soirée jouée par l'API : noah (MJ) lance, julien (Tobin) rejoint, jets, combat, dégâts, soins, butin, citation."""
    reset(pN)
    tobin = next(c for c in api(pJ, 'GET', B() + '/characters')['body']['items'] if c['mine'] and c['name'].startswith('Tobin'))
    hp0 = (tobin['sheet'].get('hp') or {}).get('current')
    # Tobin partagé « en entier » le temps du scénario (en « état » seul, ses dégâts subis et soins restent privés)
    api(pJ, 'PATCH', f"{B()}/characters/{tobin['id']}", {'shareGroup': 'full'})
    sid = api(pN, 'POST', B() + '/sessions', {'title': title})['body']['id']
    api(pJ, 'POST', f"{B()}/sessions/{sid}/join", {'characterId': tobin['id']})
    roll = lambda body: api(pJ, 'POST', B() + '/dice', {'visibility': 'group', 'characterId': tobin['id'], **body})  # noqa: E731
    roll({'expr': '1d20+7', 'given': [20], 'label': 'Attack: Dagger', 'kind': 'attack'})
    roll({'expr': '1d20+7', 'given': [1], 'label': 'Stealth'})
    roll({'expr': '1d20+7', 'given': [15], 'label': 'Perception'})
    roll({'expr': '2d6+4', 'dice': [6, 5], 'label': 'Damage: Dagger'})
    roll({'expr': '1d20', 'given': [20], 'label': 'SECRET-PRIVATE-ROLL', 'visibility': 'private'})
    c = api(pN, 'POST', B() + '/combats', {'name': 'Stonebridge ambush', 'combatants': [
        {'kind': 'npc', 'name': 'Goblin 1', 'init': 12, 'hp': 7}, {'kind': 'npc', 'name': 'Goblin 2', 'init': 9, 'hp': 7},
        {'kind': 'npc', 'name': 'SECRET-WOLF', 'init': 30, 'hp': 11, 'hidden': True}]})['body']
    for x in c['order']:
        api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'update', 'args': {'id': x['id'], 'damage': 20}})
    api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'next', 'args': {}})
    api(pN, 'POST', f"{B()}/combats/{c['id']}/ops", {'action': 'end', 'args': {}})
    A = f"{B()}/characters/{tobin['id']}/actions"
    api(pJ, 'POST', A, {'action': 'damage', 'args': {'amount': 9}})
    api(pJ, 'POST', A, {'action': 'heal', 'args': {'amount': 4}})
    loot = api(pN, 'POST', B() + '/entries', {'type': 'loot', 'title': 'Goblin chest', 'visibility': 'group', 'sessionId': sid, 'data': {'coins': {'gp': 40, 'sp': 5}, 'items': [{'name': 'Potion of Healing', 'qty': 2}]}})['body']
    api(pJ, 'POST', f"{B()}/sessions/{sid}/feed", {'body': 'Never throw a goblin off a bridge!', 'kind': 'quote', 'data': {'author': 'Tobin'}})
    api(pJ, 'POST', f"{B()}/sessions/{sid}/feed", {'body': 'SECRET-QUOTE', 'kind': 'quote', 'visibility': 'private'})
    note = api(pJ, 'POST', B() + '/entries', {'type': 'note', 'title': 'SECRET-NOTE', 'body': 'SECRET-NOTE', 'visibility': 'private', 'sessionId': sid})['body']
    api(pN, 'POST', f"{B()}/sessions/{sid}/end", {})
    return {'sid': sid, 'tobin': tobin['id'], 'share0': tobin.get('shareGroup') or 'status', 'hp0': hp0, 'loot': loot['id'], 'note': note['id']}


def cleanup(pN, pJ, S, extra=()):
    try:
        if S.get('sid'):
            api(pN, 'PUT', f"{B()}/sessions/{S['sid']}/recap", {'tv': False})
        for path in extra:
            api(pN, 'DELETE', path)
        if S.get('note'):
            api(pJ, 'DELETE', f"{B()}/entries/{S['note']}")
        if S.get('hp0') is not None:
            api(pJ, 'POST', f"{B()}/characters/{S['tobin']}/actions", {'action': 'setHp', 'args': {'value': S['hp0']}})
        if S.get('share0'):
            api(pJ, 'PATCH', f"{B()}/characters/{S['tobin']}", {'shareGroup': S['share0']})
        api(pJ, 'PATCH', '/api/me', {'prefs': {'diceStats': False}})
        # la soirée jouée par le scénario s'efface aussi : sinon elle devient « la dernière soirée terminée »
        # des scénarios suivants (Précédemment… de l'accueil des nouveaux comptes)
        if S.get('sid'):
            api(pN, 'DELETE', f"{B()}/entries/{S['sid']}")
    finally:
        reset(pN)


# ------------------------------------------------------------------------------------------------ 1 à 3
@test('bilan de la soirée : MJ (noah, anglais) prépare et retire une ligne, écran de table, publication, julien (français, téléphone) relit depuis la séance', real=True)
def t_bilan(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien', w=390, h=844, lang='fr')
    S, extra = {}, []
    try:
        # julien partage ses statistiques de dés (sans cela, ses jets ne comptent que dans les totaux de la table)
        api(pJ, 'PATCH', '/api/me', {'prefs': {'diceStats': True}})
        S.update(play_session(pN, pJ, 'Stonebridge'))
        sid = S['sid']
        extra.append(f"{B()}/entries/{S['loot']}")
        # ---- avant publication : rien pour julien
        view(pJ, f'bilan/{sid}')
        pJ.wait_for_selector('[data-key="rc-none"], [data-key="rc-unpub"]', timeout=8000)
        assert pJ.locator('.rc-recap').count() == 0, 'pas de bilan avant publication'
        # ---- le MJ : brouillon calculé pour le groupe
        view(pN, f'bilan/{sid}')
        pN.wait_for_selector('.rc-recap.rc-gmview .rc-dists', timeout=10000)
        txt = pN.inner_text('#view')
        assert not SECRET.search(txt), txt
        tiles = pN.evaluate("Array.from(document.querySelectorAll('.rc-recap .rc-tile')).map((e) => e.dataset.key)")
        for k in ('t-played', 't-nat20', 't-nat1', 't-dealt', 't-defeated', 't-gold', 't-taken', 't-healed'):
            assert k in tiles, tiles
        assert pN.inner_text('[data-key="t-defeated"] .rc-tval') == '2', 'deux gobelins vaincus, jamais le loup caché'
        assert pN.inner_text('[data-key="t-healed"] .rc-tval') == '4', pN.inner_text('.rc-tiles') + ' | ' + pN.inner_text('[data-key="s-party"]')
        dists = pN.evaluate("Array.from(document.querySelectorAll('.rc-recap .rc-dist')).map((e) => e.dataset.key)")
        for k in ('d-dist:thunder', 'd-dist:stars', 'd-dist:mischief', 'd-dist:mend', 'd-dist:voice'):
            assert k in dists, dists
        assert 'Natural 20s' in txt and 'Never throw a goblin off a bridge!' in txt and 'Goblin chest' in txt, txt
        assert not french_left(pN), french_left(pN)
        assert pN.locator('[data-a="rc-publish"]').count() == 1 and pN.locator('[data-a="rc-tv"]').count() == 1
        no_overflow(pN, 'bilan MJ 1366')
        a11y(pN, 'bilan MJ')
        shot(pN, 'bilan_gm_1366_en', full_page=True)
        # une ligne retirée d'un toucher (la citation) : grisée pour le MJ, comptée dans la barre
        q = pN.locator('.rc-recap [data-a="rc-line"][data-k^="quote:"]')
        q.click()
        pN.wait_for_selector('.rc-line.rc-off [data-k^="quote:"]', timeout=8000)
        pN.wait_for_selector('.rc-hiddenbar', timeout=8000)
        assert 'removed' in pN.inner_text('.rc-hiddenbar').lower()
        card = api(pN, 'GET', f"{B()}/sessions/{sid}/recap")['body']
        assert any(k.startswith('quote:') for k in card['hidden']), card['hidden']
        # ---- écran de table
        tok = api(pN, 'POST', B() + '/display-tokens', {'label': 'Recap'})['body']
        extra.append(f"{B()}/display-tokens/{tok['ref']}")
        pN.click('[data-a="rc-tv"]')
        pN.wait_for_selector('.rc-head .pill.warn', timeout=8000)
        for lang, w, h in (('fr', 1280, 720), ('en', 1920, 1080)):
            ctx, tv = new_page(b, w=w, h=h, real=True, lang=lang, hash='#/tv/' + tok['token'])
            tv.wait_for_selector('.rc-tv .rc-dist', timeout=10000)
            t = tv.inner_text('.tv')
            assert 'Stonebridge' in t and not SECRET.search(t), t
            assert 'Never throw a goblin' not in t, 'la ligne retirée ne va pas à l’écran'
            assert ('bilan de la session' if lang == 'fr' else 'session recap') in t.lower(), t
            assert tv.evaluate("parseFloat(getComputedStyle(document.querySelector('.rc-tvtiles .rc-tval')).fontSize)") >= 40, 'lisible à 3 m'
            assert tv.evaluate('document.documentElement.scrollHeight') <= h + 1, 'la page tient dans l’écran'
            if lang == 'en':
                assert not french_left(tv, '.tv'), french_left(tv, '.tv')
            shot(tv, f'bilan_tv_{w}_{lang}')
            if lang == 'fr':
                # le MJ la retire : l'écran revient à la soirée (temps réel)
                api(pN, 'PUT', f"{B()}/sessions/{sid}/recap", {'tv': False})
                tv.wait_for_function("!document.querySelector('.rc-tv')", timeout=10000)
                api(pN, 'PUT', f"{B()}/sessions/{sid}/recap", {'tv': True})
            clean(tv)
            assert_clean(tv, 'écran de table')
            ctx.close()
        # l'écran de table ouvert sur un téléphone : rien ne déborde
        ctx, tv = new_page(b, w=390, h=844, real=True, lang='fr', hash='#/tv/' + tok['token'])
        tv.wait_for_selector('.rc-tv .rc-dist', timeout=10000)
        no_overflow(tv, 'écran de table 390')
        shot(tv, 'bilan_tv_390_fr', full_page=True)
        clean(tv)
        assert_clean(tv, 'écran de table 390')
        ctx.close()
        # ---- publication ; julien est prévenu
        pN.click('[data-a="rc-publish"]')
        pN.wait_for_selector('.rc-head .pill.ok', timeout=8000)
        pub = api(pN, 'GET', f"{B()}/sessions/{sid}/recap")['body']['published']
        assert pub and pub['entryId'], pub
        extra.insert(0, f"{B()}/entries/{pub['entryId']}")
        pJ.wait_for_selector('.toast >> text=Bilan de la session publié', timeout=10000)
        # ---- julien relit depuis la séance (« Précédemment… »)
        view(pJ, 'session/brief')
        pJ.wait_for_selector('[data-key="rc-link"] a', timeout=10000)
        pJ.click('[data-key="rc-link"] a')
        pJ.wait_for_selector('.rc-recap .rc-dists', timeout=10000)
        assert pJ.locator('[data-a="rc-line"], [data-a="rc-publish"], [data-a="rc-tv"], .rc-gm').count() == 0, 'aucun geste du MJ'
        tj = pJ.inner_text('#view')
        assert not SECRET.search(tj) and 'Never throw a goblin' not in tj, tj
        assert 'Faveur des étoiles' in tj and 'Entre de bonnes mains' in tj and 'Publié le' in tj, tj
        no_overflow(pJ, 'bilan joueur 390')
        a11y(pJ, 'bilan joueur')
        shot(pJ, 'bilan_player_390_fr', full_page=True)
        pJ.emulate_media(color_scheme='dark'); settle(pJ, 300)
        no_overflow(pJ, 'bilan joueur 390 sombre')
        shot(pJ, 'bilan_player_390_fr_dark')
        pJ.emulate_media(color_scheme='light')
        # le MJ sur téléphone : même bilan, sans débordement
        pN.set_viewport_size({'width': 390, 'height': 844}); settle(pN, 400)
        no_overflow(pN, 'bilan MJ 390')
        a11y(pN, 'bilan MJ 390')
        shot(pN, 'bilan_gm_390_en')
        # la note du journal : publiée au groupe, sans rien de privé
        e = api(pJ, 'GET', f"{B()}/entries/{pub['entryId']}")['body']
        assert e['visibility'] == 'group' and not SECRET.search(e['body']) and 'Never throw' not in e['body'], e['body']
        for p in (pN, pJ):
            clean(p)
            assert_clean(p, 'bilan')
    finally:
        cleanup(pN, pJ, S, extra)
        cJ.close()
        cN.close()


# ------------------------------------------------------------------------------------------------ 4
@test('bilan de la soirée : statistiques de la compagnie (graphiques SVG, par joueur), téléphone et PC, clair et sombre', real=True)
def t_stats(b):
    cN, pN = open_as(b, 'noah', w=1366, h=900, lang='en')
    cJ, pJ = open_as(b, 'julien', w=390, h=844, lang='fr')
    S = {}
    try:
        api(pJ, 'PATCH', '/api/me', {'prefs': {'diceStats': True}})
        pJ.evaluate("(p) => window.__GDG.prefs.setUserPrefs(p)", {'diceStats': True})
        S.update(play_session(pN, pJ, 'Stonebridge II'))
        # MJ, anglais, PC : graphiques et tableau des chiffres
        view(pN, 'bilan/stats')
        pN.wait_for_selector('.rc-fig svg.rc-chart', timeout=10000)
        assert pN.locator('svg.rc-chart').count() >= 3, pN.locator('svg.rc-chart').count()
        assert pN.locator('.rc-chart .rc-bar').count() >= 1
        assert pN.locator('[data-key="t-sessions"]').count() == 1
        assert not french_left(pN), french_left(pN)
        no_overflow(pN, 'statistiques 1366')
        a11y(pN, 'statistiques MJ')
        pN.locator('.rc-figs summary').first.click(); settle(pN, 200)
        assert pN.locator('.rc-figs[open] table tbody tr').count() >= 1, 'les chiffres existent aussi en tableau'
        shot(pN, 'bilan_stats_1366_en', full_page=True)
        pN.emulate_media(color_scheme='dark'); settle(pN, 300)
        shot(pN, 'bilan_stats_1366_en_dark')
        # julien, français, téléphone : sa carte, avec le partage de ses statistiques de dés
        view(pJ, 'bilan/stats')
        pJ.wait_for_selector('.rc-player', timeout=10000)
        me = pJ.locator('.rc-player:has(.pill)')
        assert me.locator('input[data-a="rc-share-dice"]').is_checked(), 'partage coché'
        assert 'Moy. d20' in me.inner_text() or 'Jets' in me.inner_text(), me.inner_text()
        no_overflow(pJ, 'statistiques 390')
        a11y(pJ, 'statistiques joueur')
        shot(pJ, 'bilan_stats_390_fr', full_page=True)
        pJ.emulate_media(color_scheme='dark'); settle(pJ, 300)
        no_overflow(pJ, 'statistiques 390 sombre')
        shot(pJ, 'bilan_stats_390_fr_dark')
        # retirer le partage : la carte le dit
        me.locator('label.rc-share').click(); settle(pJ, 900)
        pJ.wait_for_function("document.querySelector('.rc-player .pill') && !document.querySelector('input[data-a=\"rc-share-dice\"]').checked", timeout=8000)
        for p in (pN, pJ):
            clean(p)
            assert_clean(p, 'statistiques')
    finally:
        cleanup(pN, pJ, S, [f"{B()}/entries/{S['loot']}"] if S.get('loot') else [])
        cJ.close()
        cN.close()
